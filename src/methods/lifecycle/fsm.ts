/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 5 OF 8: RUNTIME VERIFICATION WITH A FINITE-STATE MACHINE
 * ============================================================================
 *
 * What it is: a finite-state machine (FSM) lists the states a process can be in
 * and the only transitions allowed between them. Runtime verification checks,
 * while the system runs and afterwards from its event trace, that it never
 * took a transition the machine forbids.
 *
 * Keel's machine is per session (one conversation's use of a space):
 *
 *   (none) --start--> ready
 *   ready | passed | failed | needs-review --check--> passed | failed | needs-review | escalated
 *   escalated --check--> passed | needs-review | escalated   (a failure stays escalated)
 *
 * Guards:
 *   - nothing can be checked, recorded or recalled before `start`;
 *   - a receipt is issued only on the transition into "passed", which requires
 *     no error findings and every review item answered and verified;
 *   - after maxRepairAttempts failures in a row the session is "escalated":
 *     the assistant is told to stop and ask the user (repair, method 7).
 *
 * The trace verifier reads the ledger's events and reports any receipt without
 * a passing check for the same content, and every reply that reached the user
 * without a receipt (reported by the audit or by the Claude Code Stop hook).
 */
import type { DB } from "../../core/ledger.js";

export type SessionState = "ready" | "passed" | "failed" | "needs-review" | "escalated";

const ALLOWED: Record<SessionState, SessionState[]> = {
  ready: ["passed", "failed", "needs-review", "escalated"],
  passed: ["passed", "failed", "needs-review", "escalated"],
  failed: ["passed", "failed", "needs-review", "escalated"],
  "needs-review": ["passed", "failed", "needs-review", "escalated"],
  escalated: ["passed", "needs-review", "escalated"],
};

/** Decide the next state after a check, applying the escalation rule. */
export function nextStateAfterCheck(current: SessionState, outcome: "passed" | "failed" | "needs-review", failedInARow: number, maxAttempts: number): SessionState {
  let target: SessionState = outcome;
  if (outcome === "failed" && (failedInARow >= maxAttempts || current === "escalated")) target = "escalated";
  if (!ALLOWED[current].includes(target)) throw new Error(`Runtime verification: the transition ${current} -> ${target} is not allowed.`);
  return target;
}

export interface TraceReport {
  ok: boolean;
  receiptsWithoutPassingCheck: number;
  unreceiptedDeliveries: number;
  details: string[];
}

/** Verify the event trace of a space (or of everything). */
export function verifyTrace(db: DB, space?: string): TraceReport {
  const rows = (
    space
      ? db.prepare("SELECT type, session, data FROM events WHERE space = ? ORDER BY id").all(space)
      : db.prepare("SELECT type, session, data FROM events ORDER BY id").all()
  ) as Array<{ type: string; session: string | null; data: string | null }>;
  const passed = new Set<string>();
  let receiptsWithoutPassingCheck = 0;
  let unreceiptedDeliveries = 0;
  const details: string[] = [];
  for (const r of rows) {
    const d = r.data ? (JSON.parse(r.data) as { hash?: string }) : {};
    if (r.type === "check-passed" && d.hash) passed.add(`${r.session}:${d.hash}`);
    if (r.type === "receipt-issued" && d.hash && !passed.has(`${r.session}:${d.hash}`)) {
      receiptsWithoutPassingCheck++;
      details.push(`session ${r.session}: a receipt was issued for content ${d.hash.slice(0, 12)} without a passing check`);
    }
    if (r.type === "unreceipted-delivery") {
      unreceiptedDeliveries++;
      details.push(`session ${r.session ?? "(Claude Code)"}: a reply reached the user without a Keel receipt`);
    }
  }
  return { ok: receiptsWithoutPassingCheck === 0 && unreceiptedDeliveries === 0, receiptsWithoutPassingCheck, unreceiptedDeliveries, details };
}
