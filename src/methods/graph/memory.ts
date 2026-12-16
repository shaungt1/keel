/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 4 OF 8: KNOWLEDGE GRAPH CONSTRAINT VALIDATION (part 2)
 * The conversation knowledge graph: record, recall, and consistency checks.
 * ============================================================================
 *
 * The conversation memory of a space is a graph of five kinds of item:
 *
 *   correction  Something the user corrected: phrases to avoid, what to use
 *               instead, and any exception.
 *   decision    Something decided, under a short topic. One active decision per topic.
 *   term        A name and its definition, with aliases and wrong spellings to avoid.
 *   question    Something still open.
 *   claim       A statement of fact, with its source when there is one.
 *
 * Items are linked: replaces (a newer item supersedes an older one of the same
 * kind), answers (a decision or claim answers a question), about (an item is
 * about a term), corrects (a correction targets an earlier item).
 *
 * Tenets this module implements:
 *   - Provenance: every item records who stated it (user or assistant), in which
 *     session, and when. An assistant suggestion stays marked as such unless the
 *     user confirmed it.
 *   - History, not overwrite: replacing an item marks the old one superseded and
 *     links the two; nothing is deleted.
 *   - One identity per thing: a term's aliases resolve to the same node.
 *   - Validation before storage: the graph WITH the new items is checked with
 *     SHACL and with the code constraints below; if anything fails, nothing is stored.
 *   - Recall by following links: recall finds items that match the question and
 *     brings their linked items with them.
 *   - Split of labour: the assistant proposes items (neural), Keel validates,
 *     stores and checks outputs against them (symbolic).
 */
import type { Finding, ItemKind, Output, ReviewItem, StatedBy } from "../../core/types.js";
import { findPhrase, fold, keywords, lineOf, newId, now } from "../../core/util.js";
import { validateMemory } from "./shacl.js";
import type { GraphEdge, GraphNode, GraphStore } from "./store.js";

/** A memory item as the assistant submits it. */
export interface ItemInput {
  kind: ItemKind;
  text: string;
  stated_by: StatedBy;
  confirmed_by_user?: boolean;
  topic?: string;
  name?: string;
  definition?: string;
  aliases?: string[];
  avoid?: string[];
  use?: string;
  unless?: string;
  keywords?: string[];
  source?: string;
  replaces?: string;
  answers?: string;
  corrects?: string;
  about?: string[];
}

const PREFIX: Record<ItemKind, string> = { correction: "cor", decision: "dec", term: "term", question: "q", claim: "claim" };
const LINK_FIELDS = ["replaces", "answers", "corrects", "about"] as const;
const ACTIVE = ["active", "open"];

export interface MemoryView {
  id: string;
  kind: string;
  status: string;
  text: string;
  stated_by: string;
  confirmed_by_user?: boolean;
  topic?: string;
  name?: string;
  definition?: string;
  aliases?: string[];
  avoid?: string[];
  use?: string;
  unless?: string;
  source?: string;
  links?: Array<{ type: string; to: string }>;
  linked_from?: Array<{ type: string; from: string }>;
  created_at: string;
}

export function view(n: GraphNode, edges: GraphEdge[] = []): MemoryView {
  const p = n.props;
  const v: MemoryView = { id: n.id, kind: n.kind, status: n.status, text: String(p.text ?? ""), stated_by: String(p.stated_by ?? ""), created_at: n.created_at };
  for (const k of ["topic", "name", "definition", "use", "unless", "source"] as const) if (typeof p[k] === "string") v[k] = p[k] as string;
  for (const k of ["aliases", "avoid"] as const) if (Array.isArray(p[k]) && (p[k] as unknown[]).length) v[k] = p[k] as string[];
  if (typeof p.confirmed_by_user === "boolean") v.confirmed_by_user = p.confirmed_by_user;
  const out = edges.filter((e) => e.from === n.id).map((e) => ({ type: e.type, to: e.to }));
  const inn = edges.filter((e) => e.to === n.id).map((e) => ({ type: e.type, from: e.from }));
  if (out.length) v.links = out;
  if (inn.length) v.linked_from = inn;
  return v;
}

/** All names a term goes by, folded. */
const termNames = (n: GraphNode) => [n.props.name, ...((n.props.aliases as string[] | undefined) ?? [])].filter((x): x is string => typeof x === "string").map(fold);

export interface RecordProblem {
  index: number;
  field: string;
  problem: string;
  fix: string;
}

/**
 * Validate and store memory items, all or nothing.
 * Returns the new ids, or the problems (nothing stored).
 */
export async function recordItems(store: GraphStore, space: string, session: string, items: ItemInput[]): Promise<{ ok: true; ids: string[] } | { ok: false; problems: RecordProblem[] }> {
  const existing = await store.listNodes(space);
  const edges = await store.listEdges(space);
  const byId = new Map(existing.map((n) => [n.id, n]));
  const activeTerms = existing.filter((n) => n.kind === "term" && n.status === "active");
  const problems: RecordProblem[] = [];
  const ts = now();
  const newNodes: GraphNode[] = [];
  const newEdges: GraphEdge[] = [];

  items.forEach((it, index) => {
    const id = newId(PREFIX[it.kind]);
    const props: Record<string, unknown> = { text: it.text.trim(), stated_by: it.stated_by, session };
    if (it.stated_by === "assistant") props.confirmed_by_user = Boolean(it.confirmed_by_user);
    for (const k of ["topic", "name", "definition", "use", "unless", "source"] as const) if (it[k]?.trim()) props[k] = it[k]!.trim();
    for (const k of ["aliases", "avoid", "keywords"] as const) if (it[k]?.length) props[k] = [...new Set(it[k]!.map((s) => s.trim()).filter(Boolean))];
    const node: GraphNode = { id, space, kind: it.kind, status: it.kind === "question" ? "open" : "active", props, created_at: ts, updated_at: ts };
    newNodes.push(node);

    const link = (type: string, to: string) => newEdges.push({ space, from: id, type, to, created_at: ts });
    if (it.replaces) link("replaces", it.replaces);
    if (it.answers) link("answers", it.answers);
    if (it.corrects) link("corrects", it.corrects);
    for (const name of it.about ?? []) {
      const term = [...activeTerms, ...newNodes.filter((n) => n.kind === "term")].find((t) => termNames(t).includes(fold(name)));
      link("about", term ? term.id : `unknown-term:${name}`);
    }

    // Code constraints that SHACL Core cannot express.
    if (it.replaces) {
      const old = byId.get(it.replaces);
      if (old && old.kind !== it.kind)
        problems.push({ index, field: "replaces", problem: `item ${it.replaces} is a ${old.kind}, not a ${it.kind}`, fix: "An item can only replace an item of the same kind." });
      else if (old && !ACTIVE.includes(old.status))
        problems.push({ index, field: "replaces", problem: `item ${it.replaces} is already ${old.status}`, fix: "Replace the current item instead; recall the topic to find it." });
    }
    if (it.kind === "decision" && it.topic) {
      const clash = existing.find((n) => n.kind === "decision" && n.status === "active" && fold(String(n.props.topic ?? "")) === fold(it.topic!) && n.id !== it.replaces);
      if (clash)
        problems.push({
          index,
          field: "topic",
          problem: `there is already an active decision on "${it.topic}" (${clash.id}: ${String(clash.props.text)})`,
          fix: `If this changes that decision, set replaces to "${clash.id}". If it is a different matter, use a different topic.`,
        });
    }
    if (it.kind === "term" && it.name) {
      const names = [it.name, ...(it.aliases ?? [])].map(fold);
      const clash = activeTerms.find((t) => t.id !== it.replaces && termNames(t).some((n) => names.includes(n)));
      if (clash)
        problems.push({
          index,
          field: "name",
          problem: `the term "${it.name}" (or an alias) is already defined as ${clash.id}: ${String(clash.props.name)}`,
          fix: `To change its definition or aliases, set replaces to "${clash.id}".`,
        });
    }
    if (it.answers) {
      const q = byId.get(it.answers);
      if (q && q.status !== "open") problems.push({ index, field: "answers", problem: `question ${it.answers} is ${q.status}`, fix: "Answer an open question." });
    }
  });

  // SHACL over the whole space graph plus the new items (method 4).
  const replacedIds = new Set(items.map((i) => i.replaces).filter(Boolean) as string[]);
  const candidateNodes = [...existing.map((n) => (replacedIds.has(n.id) ? { ...n, status: "superseded" } : n)), ...newNodes];
  const violations = await validateMemory(candidateNodes, [...edges, ...newEdges]);
  const newIndex = new Map(newNodes.map((n, i) => [n.id, i]));
  for (const v of violations) {
    const index = newIndex.get(v.item);
    if (index === undefined) continue; // pre-existing data is reported by status, not blamed on this call
    const value = v.value?.startsWith("unknown-term:") ? v.value.slice("unknown-term:".length) : v.value;
    problems.push({
      index,
      field: v.field,
      problem: value ? `${v.message} (got "${value}")` : v.message,
      fix:
        v.field === "about"
          ? `Record the term "${value}" first (kind "term", with name and definition), or remove it from about.`
          : v.field === "answers" || v.field === "replaces" || v.field === "corrects"
            ? `Use an id returned by recall or start.`
            : `Fill in ${v.field}.`,
    });
  }
  if (problems.length) return { ok: false, problems };

  for (const n of newNodes) await store.putNode(n);
  for (const e of newEdges) await store.putEdge(e);
  for (const it of items) {
    if (it.replaces) await store.setStatus(it.replaces, "superseded", ts);
    if (it.answers) await store.setStatus(it.answers, "answered", ts);
  }
  return { ok: true, ids: newNodes.map((n) => n.id) };
}

/** Report SHACL violations already present in a space (for status). */
export async function auditSpace(store: GraphStore, space: string): Promise<string[]> {
  const v = await validateMemory(await store.listNodes(space), await store.listEdges(space));
  return v.map((x) => `${x.item}: ${x.message}`);
}

/** What a session should know before replying: everything currently in force, newest first. */
export async function briefing(store: GraphStore, space: string, limit: number): Promise<Record<string, MemoryView[]>> {
  const nodes = await store.listNodes(space, { statuses: ACTIVE });
  const edges = await store.listEdges(space);
  const pick = (kind: string) => nodes.filter((n) => n.kind === kind).slice(0, limit).map((n) => view(n, edges));
  return { corrections: pick("correction"), decisions: pick("decision"), terms: pick("term"), open_questions: pick("question"), claims: pick("claim") };
}

/** Score how strongly an item relates to a piece of text. */
function relevance(n: GraphNode, textFolded: string, words: Set<string>, termIdsMentioned: Set<string>, edges: GraphEdge[]): number {
  let score = 0;
  if (n.kind === "term" && termNames(n).some((name) => findPhrase(textFolded, name))) score += 5;
  const topic = typeof n.props.topic === "string" ? fold(n.props.topic) : "";
  if (topic && findPhrase(textFolded, topic)) score += 4;
  if (edges.some((e) => e.from === n.id && e.type === "about" && termIdsMentioned.has(e.to))) score += 3;
  const own = new Set([...keywords(String(n.props.text ?? "")), ...keywords(topic), ...((n.props.keywords as string[] | undefined) ?? []).map(fold)]);
  let overlap = 0;
  for (const w of own) if (words.has(w)) overlap++;
  return score + Math.min(overlap, 5);
}

export async function recall(
  store: GraphStore,
  space: string,
  opts: { query?: string; terms?: string[]; kinds?: string[]; includeHistory?: boolean; limit: number },
): Promise<{ matches: Array<MemoryView & { score: number }>; linked: MemoryView[]; history: MemoryView[] }> {
  const all = await store.listNodes(space);
  const edges = await store.listEdges(space);
  const text = fold([opts.query ?? "", ...(opts.terms ?? [])].join(" "));
  const words = new Set(keywords(text));
  const mentionedTerms = new Set(all.filter((n) => n.kind === "term" && n.status === "active" && termNames(n).some((name) => findPhrase(text, name))).map((n) => n.id));
  const candidates = all.filter((n) => ACTIVE.includes(n.status) && (!opts.kinds?.length || opts.kinds.includes(n.kind)));
  const scored = candidates
    .map((n) => ({ n, score: relevance(n, text, words, mentionedTerms, edges) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit);
  const matchIds = new Set(scored.map((s) => s.n.id));
  const byId = new Map(all.map((n) => [n.id, n]));
  // Follow links one step, both directions.
  const linkedIds = new Set<string>();
  for (const e of edges) {
    if (matchIds.has(e.from) && !matchIds.has(e.to)) linkedIds.add(e.to);
    if (matchIds.has(e.to) && !matchIds.has(e.from)) linkedIds.add(e.from);
  }
  const linked = [...linkedIds].map((id) => byId.get(id)).filter((n): n is GraphNode => Boolean(n) && ACTIVE.includes(n!.status)).map((n) => view(n, edges));
  // History: the chain of items each match replaced.
  const history: MemoryView[] = [];
  if (opts.includeHistory) {
    for (const id of matchIds) {
      let cur = edges.find((e) => e.from === id && e.type === "replaces");
      const guard = new Set<string>();
      while (cur && !guard.has(cur.to)) {
        guard.add(cur.to);
        const old = byId.get(cur.to);
        if (old) history.push(view(old, edges));
        cur = edges.find((e) => e.from === cur!.to && e.type === "replaces");
      }
    }
  }
  return { matches: scored.map((s) => ({ ...view(s.n, edges), score: s.score })), linked, history };
}

/**
 * Consistency of an output with the memory (method 4 applied to outputs):
 *   - a correction's phrases to avoid appear in the output: an error, or a
 *     review question when the correction has an exception ("unless");
 *   - a term's wrong spellings appear: an error;
 *   - decisions related to the output: review questions (grounded review);
 *   - open questions the output touches: a warning to record the answer.
 */
export async function consistencyWithMemory(store: GraphStore, space: string, out: Output, maxDecisionReviews: number): Promise<{ findings: Finding[]; review: ReviewItem[] }> {
  const nodes = await store.listNodes(space, { statuses: ACTIVE });
  const edges = await store.listEdges(space);
  const text = out.content;
  const folded = fold(text);
  const words = new Set(keywords(text));
  const findings: Finding[] = [];
  const review: ReviewItem[] = [];

  for (const c of nodes.filter((n) => n.kind === "correction")) {
    for (const phrase of (c.props.avoid as string[] | undefined) ?? []) {
      const hit = findPhrase(text, phrase);
      if (!hit) continue;
      const use = c.props.use ? ` Use "${String(c.props.use)}" instead.` : "";
      if (c.props.unless) {
        review.push({
          id: `memory:${c.id}:${fold(phrase)}`,
          source: `correction ${c.id}`,
          question: `The user corrected this: "${String(c.props.text)}". The output says "${hit.match}" (line ${lineOf(text, hit.index)}), which is allowed only when: ${String(c.props.unless)}. Does that exception apply here? Pass only with a quote showing it applies; otherwise answer fail and rewrite.${use}`,
        });
      } else {
        findings.push({
          source: `correction ${c.id}`,
          severity: "error",
          method: "knowledge-graph",
          where: `line ${lineOf(text, hit.index)}: "${hit.match}"`,
          problem: `This repeats something the user corrected: "${String(c.props.text)}".`,
          fix: `Remove "${hit.match}".${use}`,
        });
      }
    }
  }

  for (const t of nodes.filter((n) => n.kind === "term")) {
    for (const wrong of (t.props.avoid as string[] | undefined) ?? []) {
      const hit = findPhrase(text, wrong, true);
      if (hit)
        findings.push({
          source: `term ${t.id}`,
          severity: "error",
          method: "knowledge-graph",
          where: `line ${lineOf(text, hit.index)}: "${hit.match}"`,
          problem: `"${hit.match}" is a wrong form of the term "${String(t.props.name)}".`,
          fix: `Write "${String(t.props.name)}".`,
        });
    }
  }

  const mentionedTerms = new Set(nodes.filter((n) => n.kind === "term" && termNames(n).some((name) => findPhrase(folded, name))).map((n) => n.id));
  const related = nodes
    .filter((n) => n.kind === "decision")
    .map((n) => ({ n, score: relevance(n, folded, words, mentionedTerms, edges) }))
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxDecisionReviews);
  for (const { n } of related)
    review.push({
      id: `memory:${n.id}`,
      source: `decision ${n.id}`,
      question: `Decision on "${String(n.props.topic)}": ${String(n.props.text)}. Does the output agree with it? Pass with a quote of the passage that follows the decision; not_applicable with a note if the output does not touch it; fail if it contradicts it, then rewrite.`,
    });

  for (const q of nodes.filter((n) => n.kind === "question")) {
    if (relevance(q, folded, words, mentionedTerms, edges) >= 3)
      findings.push({
        source: `question ${q.id}`,
        severity: "warning",
        method: "knowledge-graph",
        problem: `The output touches an open question: "${String(q.props.text)}".`,
        fix: `If the user settles it, record the answer as a decision or claim with answers set to "${q.id}".`,
      });
  }
  return { findings, review };
}

export { LINK_FIELDS };
