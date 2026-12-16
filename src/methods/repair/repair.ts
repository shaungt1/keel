/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 7 OF 8: VERIFIER-IN-THE-LOOP REPAIR
 * ============================================================================
 *
 * What it is: a loop in which a generator (the language model) produces a
 * candidate, a verifier (symbolic code) checks it and returns precise,
 * actionable feedback, and the generator repairs the candidate and resubmits,
 * until the verifier accepts or a limit is reached.
 *
 * In Keel the loop runs inside the host's ordinary tool loop: a failed check
 * comes back as an MCP "tool execution error" (isError: true) whose content
 * lists each problem, where it is and how to fix it, which the MCP
 * specification says hosts should give to the model so it can self-correct.
 * After `maxRepairAttempts` failures in a row the session escalates: the
 * assistant is told to stop and ask the user, instead of looping forever.
 */
import type { Finding } from "../../core/types.js";

/** Remove duplicate findings and put errors first. */
export function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of findings) {
    const key = `${f.source}|${f.where ?? ""}|${f.problem}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
}

/** Findings as numbered plain text for the tool result. */
export function findingsText(findings: Finding[]): string {
  return findings
    .map((f, i) => `${i + 1}. [${f.severity}] ${f.problem}${f.where ? `\n   Where: ${f.where}` : ""}\n   Fix: ${f.fix}\n   Source: ${f.source} (method: ${f.method})`)
    .join("\n");
}
