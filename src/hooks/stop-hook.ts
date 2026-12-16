#!/usr/bin/env node
/**
 * NEURO-SYMBOLIC METHOD 8 OF 8: SHIELDING — the Claude Code Stop hook.
 *
 * Claude Code runs this script when the assistant finishes a turn, passing the
 * turn's final reply as `last_assistant_message`. The hook hashes the reply
 * exactly as Keel hashes checked content. If no Keel receipt matches, it
 * answers {"decision": "block", "reason": ...}: Claude Code then makes the
 * assistant continue, with the reason as its instruction, so the assistant
 * checks its reply and sends the version that passed.
 *
 * Honest limit: the reply has already been shown when a Stop hook runs. The
 * hook guarantees every turn ENDS with a checked reply and that unchecked
 * replies are recorded; it cannot hide text that was already displayed.
 *
 * To avoid an endless loop, when Claude Code says the assistant is already
 * continuing because of this hook (stop_hook_active), the hook does not block
 * again; it records an "unreceipted-delivery" event that `keel-ai status` shows.
 */
import { existsSync } from "node:fs";
import { keelHome, loadConfig } from "../core/config.js";
import { hasReceiptForHash, logEvent, openLedger } from "../core/ledger.js";
import { contentHash } from "../core/util.js";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export function decideStop(input: { last_assistant_message?: string; stop_hook_active?: boolean; session_id?: string }, home = keelHome()): { decision: "block"; reason: string } | null {
  const cfg = loadConfig(home);
  if (!cfg.claudeCode.requireReceiptForReplies || !existsSync(cfg.dbPath)) return null;
  const reply = input.last_assistant_message ?? "";
  if (!reply.trim()) return null;
  const db = openLedger(cfg.dbPath);
  try {
    const hash = contentHash(reply);
    if (hasReceiptForHash(db, hash)) return null;
    if (input.stop_hook_active) {
      logEvent(db, "unreceipted-delivery", { data: { hash, via: "claude-code-stop-hook", claude_session: input.session_id } });
      return null;
    }
    return {
      decision: "block",
      reason:
        'Keel: your last reply has no Keel receipt. Call the keel tool with action "check" on the reply you want to send (output kind "text"), fix anything it reports, then send exactly the version that passed. ' +
        "If Keel is not connected in this session, tell the user.",
    };
  } finally {
    db.close();
  }
}

async function main() {
  const input = JSON.parse((await readStdin()) || "{}");
  const out = decideStop(input);
  if (out) process.stdout.write(JSON.stringify(out));
}

if (process.argv[1]?.includes("stop-hook")) {
  main().catch((e) => process.stderr.write(`keel stop hook error: ${(e as Error).message}\n`));
}
