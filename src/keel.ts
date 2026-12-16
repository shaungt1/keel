/**
 * The Keel engine: the actions behind the single `keel` tool.
 *
 * Every action returns a KeelResult, which the server turns into an MCP tool
 * result: plain text for the assistant to read, plus the same data as
 * structured content that matches the tool's output schema.
 *
 * The engine never calls a language model. The assistant in the conversation
 * does every piece of writing and judgement; the engine validates, stores,
 * recalls and enforces.
 */
import { initHome, readSecret, type KeelConfig } from "./core/config.js";
import { ensureSpace, getSession, logEvent, openLedger, recordCheck, setSpaceRuleSets, spaceRuleSets, type DB, type SessionRow } from "./core/ledger.js";
import type { Finding, Output, ReviewAnswer, ReviewItem } from "./core/types.js";
import { contentHash, newId, now, SPACE_NAME } from "./core/util.js";
import { applies, runMechanicalRule } from "./methods/extraction/checks.js";
import { parseMarkdown, type MarkdownStructure } from "./methods/extraction/markdown.js";
import { auditSpace, briefing, consistencyWithMemory, recall, recordItems, view, type ItemInput } from "./methods/graph/memory.js";
import { brokenInternalLinks, memoryToTurtle } from "./methods/graph/shacl.js";
import { openGraphStore, type GraphStore } from "./methods/graph/store.js";
import { nextStateAfterCheck, verifyTrace, type SessionState } from "./methods/lifecycle/fsm.js";
import { dedupe, findingsText } from "./methods/repair/repair.js";
import { gradeReview } from "./methods/review/review.js";
import { CATALOGUE, catalogueText } from "./methods/rules/catalogue.js";
import {
  activeRules,
  applyDecision,
  awaitingDecision,
  describeRule,
  listRules,
  proposeRules,
  requestRetirement,
  ruleSetExists,
  seedCoreRules,
  type StoredRule,
} from "./methods/rules/rulesets.js";
import { issueReceipt } from "./methods/shield/receipts.js";

export interface KeelResult {
  action: string;
  ok: boolean;
  /** A one-word state: ready, passed, failed, needs-review, escalated, recorded, refused, awaiting-user, ... */
  status: string;
  summary: string;
  /** Exactly what the assistant must do next. */
  next: string;
  session?: string;
  receipt?: string;
  findings?: Finding[];
  review?: ReviewItem[];
  data?: Record<string, unknown>;
  /** Report this result to the host as a tool execution error. */
  isError?: boolean;
}

export class KeelError extends Error {
  constructor(
    message: string,
    readonly next: string,
  ) {
    super(message);
  }
}

/** Token bucket for rate limiting. */
class RateLimiter {
  private tokens: number;
  private last = Date.now();
  constructor(private readonly perMinute: number) {
    this.tokens = perMinute;
  }
  take(): boolean {
    const t = Date.now();
    this.tokens = Math.min(this.perMinute, this.tokens + ((t - this.last) / 60_000) * this.perMinute);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export class Keel {
  private constructor(
    readonly cfg: KeelConfig,
    readonly db: DB,
    readonly graph: GraphStore,
    private readonly secret: Buffer,
    private readonly limiter: RateLimiter,
  ) {}

  /**
   * Open Keel: self-initialization of KEEL_HOME, the ledger, the core rule set
   * and the configured knowledge graph backend.
   */
  static async open(home?: string): Promise<Keel> {
    const cfg = initHome(home);
    const db = openLedger(cfg.dbPath);
    seedCoreRules(db);
    const graph = await openGraphStore(cfg.graph, db, cfg.home);
    await graph.init();
    return new Keel(cfg, db, graph, readSecret(cfg), new RateLimiter(cfg.limits.callsPerMinute));
  }

  async close(): Promise<void> {
    await this.graph.close();
    this.db.close();
  }

  /** Rate limiting, required of servers by the MCP specification. */
  admit(): void {
    if (!this.limiter.take())
      throw new KeelError(
        `Keel is receiving more than ${this.cfg.limits.callsPerMinute} calls a minute.`,
        "Wait a moment and call again. If this happens in normal use, the user can raise limits.callsPerMinute in Keel's settings.",
      );
  }

  /* ----------------------------------------------------------------- */
  /* Sessions                                                          */
  /* ----------------------------------------------------------------- */

  private requireSession(id: string | undefined): SessionRow {
    if (!id) throw new KeelError("No session was given.", 'Call keel with action "start" and a space name first, then pass the returned session id on every call.');
    const s = getSession(this.db, id);
    if (!s)
      throw new KeelError(
        `Session ${id} is unknown (runtime verification: nothing can happen before start).`,
        'Call keel with action "start" to open a session, then use the session id it returns.',
      );
    this.db.prepare("UPDATE sessions SET last_seen = ? WHERE id = ?").run(now(), id);
    return s;
  }

  private rulesSummary(sets: string[]) {
    return activeRules(this.db, sets).map((r) => ({ id: `${r.ruleSet}/${r.rule.id}`, description: r.rule.description, check: r.rule.check, applies_to: r.rule.applies_to ?? "all outputs", severity: r.rule.severity ?? "error" }));
  }

  async start(args: { space?: string; label?: string; rule_sets?: string[] }): Promise<KeelResult> {
    const space = args.space?.trim();
    if (!space || !SPACE_NAME.test(space))
      throw new KeelError(
        `"${args.space ?? ""}" is not a valid space name.`,
        "Give a space: a short name for the project or topic (letters, digits, dot, hyphen, underscore; up to 64 characters), for example \"keel-project\". Use the same name in later conversations to reach the same memory.",
      );
    let sets = ensureSpace(this.db, space);
    const unknown = (args.rule_sets ?? []).filter((s) => s !== space && s !== "core" && !ruleSetExists(this.db, s));
    if (unknown.length) throw new KeelError(`Unknown rule set(s): ${unknown.join(", ")}.`, 'Call keel with action "rules", op "list" to see rule sets, or leave rule_sets out.');
    if (args.rule_sets?.length) {
      sets = [...new Set([...sets, ...args.rule_sets])];
      setSpaceRuleSets(this.db, space, sets);
    }
    const id = newId("ses");
    this.db.prepare("INSERT INTO sessions (id, space, label, state, failed_in_a_row, created_at, last_seen) VALUES (?, ?, ?, 'ready', 0, ?, ?)").run(id, space, args.label ?? null, now(), now());
    logEvent(this.db, "session-started", { session: id, space, data: { label: args.label } });

    const memory = await briefing(this.graph, space, this.cfg.limits.recallLimit);
    const waiting = awaitingDecision(this.db, sets).map(describeRule);
    const trace = verifyTrace(this.db, space);
    const memoryProblems = await auditSpace(this.graph, space);
    const counts = Object.fromEntries(Object.entries(memory).map(([k, v]) => [k, v.length]));
    return {
      action: "start",
      ok: true,
      status: "ready",
      session: id,
      summary:
        `Session ${id} is open in space "${space}". Rule sets in use: ${sets.join(", ")}. ` +
        `Memory in force: ${counts.corrections} corrections, ${counts.decisions} decisions, ${counts.terms} terms, ${counts.open_questions} open questions, ${counts.claims} claims.` +
        (waiting.length ? ` ${waiting.length} rule change(s) await the user's decision.` : "") +
        (trace.unreceiptedDeliveries ? ` The audit has recorded ${trace.unreceiptedDeliveries} reply/replies delivered without a receipt in this space.` : ""),
      next:
        "Read the memory below and follow it: these are things the user already settled. Before each reply or artifact, call keel with action \"check\" " +
        "and deliver only content that passed, exactly as passed. Record every correction, decision, term, open question or claim the user makes with action \"record\". " +
        (waiting.length ? 'Rule changes are waiting: tell the user, then call keel with action "rules", op "approve".' : ""),
      data: { space, rule_sets: sets, rules: this.rulesSummary(sets), memory, awaiting_user: waiting, audit: trace, memory_problems: memoryProblems, graph_backend: this.graph.name },
    };
  }

  /* ----------------------------------------------------------------- */
  /* Check                                                             */
  /* ----------------------------------------------------------------- */

  async check(args: { session?: string; output?: Output; review?: ReviewAnswer[]; previous_delivered?: string }): Promise<KeelResult> {
    const s = this.requireSession(args.session);
    const out = args.output;
    if (!out || typeof out.content !== "string")
      throw new KeelError("No output was given.", 'Pass output: { kind: "text" | "artifact", format, content } with the exact text you intend to deliver.');
    if (out.content.length > this.cfg.limits.maxContentChars)
      throw new KeelError(`The output is ${out.content.length} characters; Keel accepts up to ${this.cfg.limits.maxContentChars}.`, "Check the output in parts, or ask the user to raise limits.maxContentChars.");
    const findings: Finding[] = [];

    // Shield, part 2: audit of the previous delivery.
    if (args.previous_delivered !== undefined && args.previous_delivered.trim()) {
      const prevHash = contentHash(args.previous_delivered);
      const known = this.db.prepare("SELECT 1 FROM receipts WHERE hash = ? AND space = ? LIMIT 1").get(prevHash, s.space);
      if (!known) {
        logEvent(this.db, "unreceipted-delivery", { session: s.id, space: s.space, data: { hash: prevHash } });
        findings.push({
          source: "audit",
          severity: "warning",
          method: "shield",
          problem: "Your previous reply reached the user without a Keel receipt (it was not checked, or was changed after passing). This is recorded in the audit trail.",
          fix: "Check every reply before sending it, and send it exactly as it passed.",
        });
      }
    }

    const hash = contentHash(out.content);
    const format = (out.format || "plain").toLowerCase();
    let md: MarkdownStructure | undefined;
    let json: { value?: unknown; error?: string } | undefined;
    if (format === "markdown" || format === "md") md = parseMarkdown(out.content);
    if (format === "json") {
      try {
        json = { value: JSON.parse(out.content) };
      } catch (e) {
        json = { error: (e as Error).message };
        findings.push({ source: "format", severity: "error", method: "schema", problem: `The output is declared as JSON but does not parse: ${(e as Error).message}.`, fix: "Write valid JSON, or declare the right format." });
      }
    }

    // Rules (methods 1, 2, 3, 4).
    const sets = spaceRuleSets(this.db, s.space);
    const rules = activeRules(this.db, sets).filter((r) => applies(r.rule, { ...out, format }));
    const reviewItems: ReviewItem[] = [];
    for (const r of rules) {
      if (r.rule.check === "review") {
        reviewItems.push({ id: `rule:${r.ruleSet}/${r.rule.id}`, source: `rule ${r.ruleSet}/${r.rule.id}`, question: String(r.rule.params.question) });
      } else if (r.rule.check === "internal-links-resolve") {
        if (!md) continue;
        for (const b of await brokenInternalLinks(md))
          findings.push({
            source: `rule ${r.ruleSet}/${r.rule.id}`,
            severity: r.rule.severity ?? "error",
            method: "knowledge-graph",
            where: `line ${b.line}: link to #${b.anchor}`,
            problem: `${r.rule.description} The link to "#${b.anchor}" points at no heading.`,
            fix: `Point the link at an existing heading's anchor, or add the heading.`,
          });
      } else findings.push(...runMechanicalRule(r.rule, r.ruleSet, { ...out, format }, md, json));
    }

    // Conversation knowledge graph (method 4).
    const memory = await consistencyWithMemory(this.graph, s.space, out, this.cfg.limits.maxDecisionReviews);
    findings.push(...memory.findings);
    reviewItems.push(...memory.review);

    // Grounded review by the same assistant (method 6).
    const graded = gradeReview(reviewItems, args.review, out.content);
    findings.push(...graded.findings);

    // Repair loop and runtime verification (methods 7 and 5).
    const all = dedupe(findings);
    const errors = all.filter((f) => f.severity === "error");
    const outcome: "passed" | "failed" | "needs-review" = errors.length ? "failed" : graded.unanswered.length ? "needs-review" : "passed";
    const failedInARow = outcome === "failed" ? s.failed_in_a_row + 1 : outcome === "passed" ? 0 : s.failed_in_a_row;
    const state = nextStateAfterCheck(s.state as SessionState, outcome, failedInARow, this.cfg.limits.maxRepairAttempts);
    this.db.prepare("UPDATE sessions SET state = ?, failed_in_a_row = ? WHERE id = ?").run(state, failedInARow, s.id);
    const checkId = newId("chk");
    recordCheck(this.db, { id: checkId, session: s.id, space: s.space, hash, kind: out.kind, format, title: out.title ?? null, status: state, findings: all });
    logEvent(this.db, `check-${outcome}`, { session: s.id, space: s.space, data: { hash, check: checkId } });

    const base = { action: "check", session: s.id, findings: all, data: { check: checkId, hash, rules_applied: rules.map((r) => `${r.ruleSet}/${r.rule.id}`), review_verified: graded.verified } };
    if (state === "passed") {
      const receipt = issueReceipt(this.db, this.secret, { session: s.id, space: s.space, hash, checkId });
      const warnings = all.length ? `\nWarnings (not blocking):\n${findingsText(all)}` : "";
      return {
        ...base,
        ok: true,
        status: "passed",
        receipt,
        summary: `Passed: ${rules.length} rule(s) and the conversation memory applied, ${graded.verified.length} review item(s) verified.${warnings}`,
        next: "Deliver this output exactly as checked, with no changes. If you change anything, check it again first.",
      };
    }
    if (state === "needs-review") {
      return {
        ...base,
        ok: false,
        status: "needs-review",
        review: graded.unanswered,
        summary: `No mechanical problems${all.length ? " that block delivery" : ""}, but ${graded.unanswered.length} review item(s) need your answer.${all.length ? `\n${findingsText(all)}` : ""}\nReview items:\n${graded.unanswered.map((r, i) => `${i + 1}. [${r.id}] ${r.question}`).join("\n")}`,
        next:
          'Call check again with the same output and a review list: one entry per item, { id, verdict: "pass" | "fail" | "not_applicable", quote (exact passage, required for pass), note (required otherwise) }. If any item fails, rewrite the output first.',
      };
    }
    if (state === "escalated") {
      return {
        ...base,
        ok: false,
        status: "escalated",
        isError: true,
        summary: `Failed ${failedInARow} times in a row.\n${findingsText(all)}`,
        next: "Stop revising. Tell the user plainly which requirement(s) you cannot meet and why, and ask how to proceed. Do not present this output as checked.",
      };
    }
    return {
      ...base,
      ok: false,
      status: "failed",
      isError: true,
      review: graded.unanswered.length ? graded.unanswered : undefined,
      summary: `Not passed: ${errors.length} error(s).\n${findingsText(all)}`,
      next: `Fix every error, then call check again with the revised output (attempt ${failedInARow} of ${this.cfg.limits.maxRepairAttempts}).`,
    };
  }

  /* ----------------------------------------------------------------- */
  /* Memory                                                            */
  /* ----------------------------------------------------------------- */

  async record(args: { session?: string; items?: ItemInput[] }): Promise<KeelResult> {
    const s = this.requireSession(args.session);
    if (!args.items?.length) throw new KeelError("No items were given.", "Pass items: a list of memory items (kind, text, stated_by, and the fields that kind needs).");
    const res = await recordItems(this.graph, s.space, s.id, args.items);
    if (!res.ok) {
      const lines = res.problems.map((p, i) => `${i + 1}. item ${p.index + 1}, ${p.field}: ${p.problem}\n   Fix: ${p.fix}`);
      return {
        action: "record",
        ok: false,
        status: "refused",
        session: s.id,
        isError: true,
        summary: `Nothing was stored. ${res.problems.length} problem(s):\n${lines.join("\n")}`,
        next: "Fix the items and call record again with all of them.",
        findings: res.problems.map((p) => ({ source: `item ${p.index + 1}`, severity: "error", method: "knowledge-graph", where: p.field, problem: p.problem, fix: p.fix })),
      };
    }
    logEvent(this.db, "memory-recorded", { session: s.id, space: s.space, data: { ids: res.ids } });
    return {
      action: "record",
      ok: true,
      status: "recorded",
      session: s.id,
      summary: `Stored ${res.ids.length} item(s): ${res.ids.join(", ")}.`,
      next: "Continue. Outputs are now checked against these items.",
      data: { ids: res.ids },
    };
  }

  async recall(args: { session?: string; query?: string; terms?: string[]; kinds?: string[]; include_history?: boolean }): Promise<KeelResult> {
    const s = this.requireSession(args.session);
    if (!args.query?.trim() && !args.terms?.length) {
      const memory = await briefing(this.graph, s.space, this.cfg.limits.recallLimit);
      return { action: "recall", ok: true, status: "recalled", session: s.id, summary: "Everything currently in force in this space.", next: "Use this memory in your reply.", data: { memory } };
    }
    const r = await recall(this.graph, s.space, { query: args.query, terms: args.terms, kinds: args.kinds, includeHistory: args.include_history, limit: this.cfg.limits.recallLimit });
    return {
      action: "recall",
      ok: true,
      status: "recalled",
      session: s.id,
      summary: r.matches.length ? `${r.matches.length} matching item(s), ${r.linked.length} linked item(s)${args.include_history ? `, ${r.history.length} earlier version(s)` : ""}.` : "Nothing in memory matches.",
      next: r.matches.length ? "Use these items; they are what the user already settled." : "Nothing recorded on this; ask the user if it matters.",
      data: r as unknown as Record<string, unknown>,
    };
  }

  /* ----------------------------------------------------------------- */
  /* Rules                                                             */
  /* ----------------------------------------------------------------- */

  /** Rules awaiting the user in a session's space (for the approval form). */
  awaiting(sessionId: string | undefined, ids?: string[]): { session: SessionRow; waiting: StoredRule[] } {
    const s = this.requireSession(sessionId);
    return { session: s, waiting: awaitingDecision(this.db, spaceRuleSets(this.db, s.space), ids) };
  }

  decide(session: SessionRow, waiting: StoredRule[], decision: "approve" | "reject", by: "form" | "terminal"): string[] {
    const done = applyDecision(this.db, waiting, decision, by);
    logEvent(this.db, `rules-${decision}d`, { session: session.id, space: session.space, data: { done, by } });
    return done;
  }

  async rules(args: { session?: string; op?: string; rules?: unknown[]; ids?: string[]; rule_set?: string }): Promise<KeelResult> {
    const s = this.requireSession(args.session);
    const sets = spaceRuleSets(this.db, s.space);
    const base = { action: "rules", session: s.id };
    switch (args.op) {
      case "list": {
        const all = listRules(this.db, sets);
        return {
          ...base,
          ok: true,
          status: "listed",
          summary: all.length ? all.map(describeRule).join("\n") : "No rules.",
          next: "Use these rules when writing; check enforces the approved ones.",
          data: { rule_sets: sets, rules: all.map((r) => ({ id: `${r.ruleSet}/${r.rule.id}`, status: r.status, rule: r.rule, decided_by: r.decidedBy })) },
        };
      }
      case "catalogue":
        return { ...base, ok: true, status: "listed", summary: catalogueText(), next: "Write proposed rules with these check types, then call rules with op propose.", data: { catalogue: CATALOGUE } };
      case "propose": {
        const set = args.rule_set ?? s.space;
        if (set === "core") throw new KeelError('The "core" rule set ships with Keel and cannot be changed through the tool.', "Propose the rule into the space's own rule set (leave rule_set out).");
        const res = proposeRules(this.db, set, s.id, args.rules ?? []);
        if (!res.ok)
          return { ...base, ok: false, status: "refused", isError: true, summary: `Nothing was stored. Problems:\n${res.problems.map((p, i) => `${i + 1}. ${p}`).join("\n")}`, next: 'Fix the rules (see op "catalogue" for the check types) and propose them again.' };
        if (!sets.includes(set)) setSpaceRuleSets(this.db, s.space, [...sets, set]);
        logEvent(this.db, "rules-proposed", { session: s.id, space: s.space, data: { set, ids: res.ids } });
        return {
          ...base,
          ok: true,
          status: "awaiting-user",
          summary: `Stored ${res.ids.length} rule(s) as pending in rule set "${set}": ${res.ids.join(", ")}. They are not enforced until the user approves them.`,
          next: 'Show the user each rule in plain words. Then call keel with action "rules", op "approve" so the user can approve or reject them in a form.',
          data: { pending: res.ids, rule_set: set },
        };
      }
      case "retire": {
        if (!args.ids?.length) throw new KeelError("No rule ids were given.", 'Pass ids: the rule ids to retire (from op "list").');
        const r = requestRetirement(this.db, sets, args.ids);
        return {
          ...base,
          ok: r.changed.length > 0,
          status: r.changed.length ? "awaiting-user" : "refused",
          isError: r.changed.length === 0,
          summary: `Retirement requested: ${r.changed.join(", ") || "none"}.${r.unknown.length ? ` Not found or not approved: ${r.unknown.join(", ")}.` : ""} Rules stay enforced until the user confirms.`,
          next: 'Call keel with action "rules", op "approve" so the user can confirm or refuse the retirement in a form.',
        };
      }
      case "use": {
        const set = args.rule_set;
        if (!set || !ruleSetExists(this.db, set)) throw new KeelError(`Unknown rule set "${set ?? ""}".`, "Give the name of an existing rule set as rule_set.");
        setSpaceRuleSets(this.db, s.space, [...sets, set]);
        logEvent(this.db, "rule-set-used", { session: s.id, space: s.space, data: { set } });
        return { ...base, ok: true, status: "updated", summary: `Space "${s.space}" now also uses rule set "${set}".`, next: "Continue; its approved rules are now enforced here." };
      }
      default:
        throw new KeelError(`Unknown rules op "${args.op ?? ""}".`, 'Use op "list", "catalogue", "propose", "approve", "retire" or "use".');
    }
  }

  /* ----------------------------------------------------------------- */
  /* Status and exports                                                */
  /* ----------------------------------------------------------------- */

  async status(args: { session?: string; space?: string }): Promise<KeelResult> {
    const space = args.session ? this.requireSession(args.session).space : args.space;
    const health = await this.graph.health();
    const trace = verifyTrace(this.db, space);
    const data: Record<string, unknown> = {
      keel_home: this.cfg.home,
      graph_backend: this.graph.name,
      graph_health: health,
      audit: trace,
      limits: this.cfg.limits,
    };
    let summary = `Keel home: ${this.cfg.home}. Knowledge graph: ${health.detail}.`;
    if (space) {
      const sets = spaceRuleSets(this.db, space);
      const recent = this.db.prepare("SELECT id, status, kind, format, title, created_at FROM checks WHERE space = ? ORDER BY created_at DESC LIMIT 10").all(space);
      const counts = this.db.prepare("SELECT status, count(*) AS n FROM checks WHERE space = ? GROUP BY status").all(space);
      Object.assign(data, {
        space,
        rule_sets: sets,
        rules: this.rulesSummary(sets),
        awaiting_user: awaitingDecision(this.db, sets).map(describeRule),
        recent_checks: recent,
        check_counts: counts,
        memory_problems: await auditSpace(this.graph, space),
      });
      summary += ` Space "${space}": ${(data.rules as unknown[]).length} rules enforced, ${(data.awaiting_user as unknown[]).length} awaiting the user, ${trace.unreceiptedDeliveries} unreceipted deliveries recorded.`;
    }
    return { action: "status", ok: true, status: health.ok ? "healthy" : "degraded", session: args.session, summary, next: health.ok ? "Continue." : "Tell the user the knowledge graph backend is unavailable.", data };
  }

  /** The memory of a space as RDF Turtle (for the memory resource and the terminal). */
  async exportTurtle(space: string): Promise<string> {
    const nodes = await this.graph.listNodes(space);
    const edges = await this.graph.listEdges(space);
    return `# Keel conversation memory for space "${space}" (RDF Turtle)\n` + memoryToTurtle(nodes, edges) + "\n";
  }

  async exportJson(space: string): Promise<unknown> {
    const nodes = await this.graph.listNodes(space);
    const edges = await this.graph.listEdges(space);
    return nodes.map((n) => view(n, edges));
  }

  spaces(): string[] {
    return (this.db.prepare("SELECT name FROM spaces ORDER BY name").all() as Array<{ name: string }>).map((r) => r.name);
  }
}
