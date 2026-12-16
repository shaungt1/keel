/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 8 OF 8: SHIELDING (RUNTIME ENFORCEMENT)
 * ============================================================================
 *
 * What it is: a shield is a deterministic gate between a system that acts (the
 * assistant) and the world. The other methods decide whether an output is
 * good; the shield is what makes the decision binding where a host allows it,
 * and visible where it does not.
 *
 * Keel's shield has four parts:
 *
 *   1. Receipts. When an output passes, Keel issues a receipt: an HMAC (a keyed
 *      hash, using the secret key in KEEL_HOME) over the session and the
 *      normalized content. The receipt proves Keel passed exactly that content.
 *   2. Audit. On the next check, the assistant passes the reply it actually
 *      delivered last; Keel hashes it and records an "unreceipted delivery" if
 *      no receipt matches. These are counted in status, for the user to see.
 *   3. Claude Code hooks (where the host supports them): the Stop hook makes the
 *      assistant check a final reply that has no receipt, and the PreToolUse
 *      hook blocks writing governed files without a receipt for their exact
 *      content, blocks writes into KEEL_HOME, and blocks the human-only terminal
 *      commands (approve, reject, retire, drop).
 *   4. Human-only approval. Rules are switched on or off only from a form the
 *      user answers in the chat (MCP elicitation) or from the terminal; no tool
 *      argument the assistant controls can approve a rule.
 *
 * Limit: in chat hosts without hooks, Keel cannot stop text reaching the user;
 * there the shield is the receipt plus the audit trail, not a gate.
 */
import { createHmac } from "node:crypto";
import type { DB } from "../../core/ledger.js";
import { logEvent } from "../../core/ledger.js";
import { now } from "../../core/util.js";

export function issueReceipt(db: DB, secret: Buffer, opts: { session: string; space: string; hash: string; checkId: string }): string {
  const token = createHmac("sha256", secret).update(`${opts.session}\u0000${opts.hash}`).digest("hex").slice(0, 32);
  db.prepare("INSERT OR IGNORE INTO receipts (token, session, space, hash, check_id, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(token, opts.session, opts.space, opts.hash, opts.checkId, now());
  logEvent(db, "receipt-issued", { session: opts.session, space: opts.space, data: { hash: opts.hash, token } });
  return `keel-${token}`;
}
