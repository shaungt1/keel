#!/usr/bin/env node
/**
 * NEURO-SYMBOLIC METHOD 8 OF 8: SHIELDING — the Claude Code PreToolUse hook.
 *
 * Claude Code runs this script before the tools it is configured for. It denies:
 *
 *   1. Writing a governed file (a path matching settings.claudeCode.governedFiles)
 *      with the Write tool unless Keel issued a receipt for exactly that content.
 *      Partial edits (Edit, MultiEdit, NotebookEdit) of a governed file are denied:
 *      the assistant checks the full new content and writes it with Write.
 *   2. Any file tool writing inside KEEL_HOME (rules, database, signing key).
 *   3. Shell commands that run the human-only Keel commands (approve, reject,
 *      retire, drop, init) or that write into KEEL_HOME.
 *
 * The shell check is a heuristic: a determined command can hide a path. The
 * complete boundary is an operating-system account that owns KEEL_HOME, with
 * the assistant's account given no access to it.
 *
 * Denial uses Claude Code's documented PreToolUse output:
 *   {"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": "..."}}
 */
import { existsSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { keelHome, loadConfig } from "../core/config.js";
import { hasReceiptForHash, openLedger } from "../core/ledger.js";
import { contentHash } from "../core/util.js";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const inside = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** Minimal glob: ** matches across folders, * within a folder name, ? one character. */
export function globMatch(glob: string, path: string): boolean {
  const esc = (part: string) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  // "**/" matches zero or more whole folders; a remaining "**" matches anything.
  const re = glob
    .split("**/")
    .map((seg) => seg.split("**").map(esc).join(".*"))
    .join("(?:.*/)?");
  return new RegExp(`^${re}$`).test(path);
}

export function decidePreTool(input: { tool_name?: string; tool_input?: Record<string, unknown>; cwd?: string }, env = process.env, home = keelHome(env)): string | null {
  const cfg = loadConfig(home);
  const project = resolve(env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd());
  const tool = input.tool_name ?? "";
  const ti = input.tool_input ?? {};

  if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool)) {
    const p = String(ti.file_path ?? ti.notebook_path ?? "");
    if (!p) return null;
    const abs = isAbsolute(p) ? resolve(p) : resolve(input.cwd ?? project, p);
    if (inside(abs, cfg.home)) return `Keel blocked ${tool} on ${p}: it is inside Keel's home (${cfg.home}), which holds the approved rules, the memory and the signing key.`;
    const rel = relative(project, abs).split(sep).join("/");
    const governed = !rel.startsWith("..") && cfg.claudeCode.governedFiles.some((g) => globMatch(g, rel));
    if (!governed) return null;
    if (tool !== "Write") return `Keel blocked ${tool} on ${p}: it is a governed file. Check the full new content with the keel tool (action "check", output kind "artifact"), then write it with Write exactly as it passed.`;
    const content = String(ti.content ?? "");
    if (!existsSync(cfg.dbPath)) return `Keel blocked Write on ${p}: Keel has no database yet, so the content cannot have been checked. Start Keel and check the content first.`;
    const db = openLedger(cfg.dbPath);
    try {
      if (hasReceiptForHash(db, contentHash(content))) return null;
    } finally {
      db.close();
    }
    return `Keel blocked Write on ${p}: this exact content has no Keel receipt. Check it with the keel tool (action "check", output kind "artifact", path "${p}"), fix what it reports, then write exactly the version that passed.`;
  }

  if (tool === "Bash" || tool === "PowerShell") {
    const cmd = String(ti.command ?? "");
    const human = cmd.match(/\bkeel-ai(?:\.js)?\b[^;&|]*?\b(approve|reject|retire|drop|init)\b/);
    if (human) return `Keel blocked "keel-ai ${human[1]}": that command is for the user only. Ask the user to run it.`;
    const writes = /(>|\btee\b|\bcp\b|\bmv\b|\brm\b|\bsed\s+-i|\btouch\b|\btruncate\b|\bdd\b|\bsqlite3\b|Set-Content|Out-File|Remove-Item|Copy-Item|Move-Item|writeFile)/i.test(cmd);
    if (writes && (cmd.includes(cfg.home) || /\.keel\b|keel\.db|secret\.key/.test(cmd))) return "Keel blocked a shell command that writes into Keel's home folder.";
  }
  return null;
}

async function main() {
  const input = JSON.parse((await readStdin()) || "{}");
  const reason = decidePreTool(input);
  if (!reason) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
}

if (process.argv[1]?.includes("pretool-hook")) {
  main().catch((e) => process.stderr.write(`keel pretool hook error: ${(e as Error).message}\n`));
}
