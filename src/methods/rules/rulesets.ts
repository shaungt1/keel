/**
 * Rule sets: named groups of rules, and the approval life cycle of a rule.
 *
 * Every space (a project or topic that conversations share) uses the "core"
 * rule set that ships with Keel, plus a rule set with the space's own name for
 * the rules the user sets in conversation. A space can also use other existing
 * rule sets (for example a "house-style" set shared by several projects).
 *
 * Life cycle of a rule the assistant proposes:
 *   pending  -> approved   (the user approves, in a form in the chat or in a terminal)
 *   pending  -> rejected   (the user rejects)
 *   approved -> retire-pending -> retired   (removal also needs the user)
 *
 * Only approved rules are enforced. A rule waiting for retirement stays
 * enforced until the user confirms. Adding a rule set to a space only adds
 * checks, so the assistant may do it; removing protection always needs the user.
 */
import type { DB } from "../../core/ledger.js";
import { now } from "../../core/util.js";
import { validateRule } from "../schema/validate.js";
import type { Rule } from "./catalogue.js";

export interface StoredRule {
  rule: Rule;
  ruleSet: string;
  status: "pending" | "approved" | "rejected" | "retired" | "retire-pending";
  origin: "package" | "proposed";
  decidedBy: string | null;
}

/** The generic rules that ship with Keel, used by every space. */
export const CORE_RULES: Rule[] = [
  {
    id: "core-no-placeholders",
    description: "Artifacts must not contain placeholder text such as TODO, TBD, lorem ipsum or [insert ...].",
    check: "forbidden-pattern",
    params: { pattern: "\\b(TODO|TBD|FIXME)\\b|lorem ipsum|\\[(insert|placeholder)[^\\]]*\\]", flags: "i" },
    applies_to: { kinds: ["artifact"] },
    severity: "warning",
  },
  {
    id: "core-internal-links-resolve",
    description: "In markdown artifacts, every link to a heading in the same artifact must point at a heading that exists.",
    check: "internal-links-resolve",
    params: {},
    applies_to: { kinds: ["artifact"], formats: ["markdown"] },
    severity: "error",
  },
  {
    id: "core-no-empty-sections",
    description: "In markdown artifacts, no heading is left without content.",
    check: "no-empty-sections",
    params: {},
    applies_to: { kinds: ["artifact"], formats: ["markdown"] },
    severity: "warning",
  },
];

/** Write the core rules into the ledger (keeping a retirement the user made). */
export function seedCoreRules(db: DB): void {
  const get = db.prepare("SELECT status FROM rules WHERE rule_set = 'core' AND id = ?");
  const ins = db.prepare(
    "INSERT INTO rules (id, rule_set, json, status, origin, decided_by, created_at, decided_at) VALUES (?, 'core', ?, 'approved', 'package', 'package', ?, ?)",
  );
  const upd = db.prepare("UPDATE rules SET json = ? WHERE rule_set = 'core' AND id = ?");
  for (const r of CORE_RULES) {
    const row = get.get(r.id) as { status: string } | undefined;
    if (!row) ins.run(r.id, JSON.stringify(r), now(), now());
    else upd.run(JSON.stringify(r), r.id);
  }
}

function rowToStored(row: { json: string; rule_set: string; status: string; origin: string; decided_by: string | null }): StoredRule {
  return { rule: JSON.parse(row.json) as Rule, ruleSet: row.rule_set, status: row.status as StoredRule["status"], origin: row.origin as StoredRule["origin"], decidedBy: row.decided_by };
}

export function listRules(db: DB, sets: string[], statuses?: StoredRule["status"][]): StoredRule[] {
  if (sets.length === 0) return [];
  const rows = db
    .prepare(`SELECT json, rule_set, status, origin, decided_by FROM rules WHERE rule_set IN (${sets.map(() => "?").join(",")}) ORDER BY rule_set, created_at, id`)
    .all(...sets) as Array<{ json: string; rule_set: string; status: string; origin: string; decided_by: string | null }>;
  const out = rows.map(rowToStored);
  return statuses ? out.filter((r) => statuses.includes(r.status)) : out;
}

/** Rules that are enforced for a space right now. */
export function activeRules(db: DB, sets: string[]): StoredRule[] {
  return listRules(db, sets, ["approved", "retire-pending"]);
}

export function ruleSetExists(db: DB, name: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM rules WHERE rule_set = ? LIMIT 1").get(name));
}

/**
 * Store proposed rules as pending. All-or-nothing: if any rule is invalid or
 * clashes with an existing rule id, nothing is stored and every problem is returned.
 */
export function proposeRules(db: DB, ruleSet: string, session: string, rules: unknown[]): { ok: true; ids: string[] } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const seen = new Set<string>();
  const existing = db.prepare("SELECT status FROM rules WHERE rule_set = ? AND id = ?");
  rules.forEach((raw, i) => {
    const label = typeof raw === "object" && raw && "id" in raw ? `rule "${String((raw as { id: unknown }).id)}"` : `rule ${i + 1}`;
    for (const p of validateRule(raw)) problems.push(`${label}: ${p}`);
    const id = (raw as Rule)?.id;
    if (typeof id === "string") {
      if (seen.has(id)) problems.push(`${label}: the id is used twice in this proposal`);
      seen.add(id);
      const row = existing.get(ruleSet, id) as { status: string } | undefined;
      if (row && row.status !== "rejected" && row.status !== "retired")
        problems.push(`${label}: rule set "${ruleSet}" already has a rule with this id (status ${row.status}); choose a new id, or retire the old rule first`);
    }
  });
  if (rules.length === 0) problems.push("no rules were given");
  if (problems.length) return { ok: false, problems };
  const up = db.prepare(
    `INSERT INTO rules (id, rule_set, json, status, origin, proposed_in, created_at) VALUES (?, ?, ?, 'pending', 'proposed', ?, ?)
     ON CONFLICT (rule_set, id) DO UPDATE SET json = excluded.json, status = 'pending', origin = 'proposed', proposed_in = excluded.proposed_in, decided_by = NULL, decided_at = NULL, created_at = excluded.created_at`,
  );
  const tx = db.transaction(() => {
    for (const r of rules as Rule[]) up.run(r.id, ruleSet, JSON.stringify(r), session, now());
  });
  tx();
  return { ok: true, ids: (rules as Rule[]).map((r) => r.id) };
}

/** Rules waiting for the user: new proposals and retirement requests. */
export function awaitingDecision(db: DB, sets: string[], ids?: string[]): StoredRule[] {
  return listRules(db, sets, ["pending", "retire-pending"]).filter((r) => !ids || ids.length === 0 || ids.includes(r.rule.id));
}

/** Ask to retire approved rules; the user must confirm. */
export function requestRetirement(db: DB, sets: string[], ids: string[]): { changed: string[]; unknown: string[] } {
  const changed: string[] = [];
  const unknown: string[] = [];
  for (const id of ids) {
    const hit = listRules(db, sets, ["approved"]).find((r) => r.rule.id === id);
    if (!hit) {
      unknown.push(id);
      continue;
    }
    db.prepare("UPDATE rules SET status = 'retire-pending' WHERE rule_set = ? AND id = ?").run(hit.ruleSet, id);
    changed.push(`${hit.ruleSet}/${id}`);
  }
  return { changed, unknown };
}

/**
 * Apply the user's decision to rules awaiting it. This is the only function
 * that turns a rule on or off, and it is reached only from a user-answered
 * form (MCP elicitation) or from the terminal command, never from a plain
 * tool argument the assistant controls.
 */
export function applyDecision(db: DB, waiting: StoredRule[], decision: "approve" | "reject", by: "form" | "terminal"): string[] {
  const done: string[] = [];
  const set = db.prepare("UPDATE rules SET status = ?, decided_by = ?, decided_at = ? WHERE rule_set = ? AND id = ?");
  const tx = db.transaction(() => {
    for (const r of waiting) {
      let next: StoredRule["status"];
      if (r.status === "pending") next = decision === "approve" ? "approved" : "rejected";
      else if (r.status === "retire-pending") next = decision === "approve" ? "retired" : "approved";
      else continue;
      set.run(next, by, now(), r.ruleSet, r.rule.id);
      done.push(`${r.ruleSet}/${r.rule.id} -> ${next}`);
    }
  });
  tx();
  return done;
}

/** One line per rule, in plain words, for forms, briefings and the terminal. */
export function describeRule(r: StoredRule): string {
  const where = r.rule.applies_to
    ? [
        r.rule.applies_to.kinds && `kinds: ${r.rule.applies_to.kinds.join(", ")}`,
        r.rule.applies_to.formats && `formats: ${r.rule.applies_to.formats.join(", ")}`,
        r.rule.applies_to.tags && `tags: ${r.rule.applies_to.tags.join(", ")}`,
      ]
        .filter(Boolean)
        .join("; ")
    : "all outputs";
  const what = r.status === "retire-pending" ? "RETIRE" : r.status === "pending" ? "ADD" : r.status.toUpperCase();
  return `[${what}] ${r.ruleSet}/${r.rule.id}: ${r.rule.description} (check: ${r.rule.check}; applies to ${where}; severity: ${r.rule.severity ?? "error"})`;
}
