#!/usr/bin/env node
/**
 * Entry point of the keel-ai package.
 *
 *   keel-ai               starts the MCP server on stdio (what a host runs)
 *   keel-ai <command>     runs a terminal command for the user (see cli.ts)
 *
 * The server is served with the SDK's serveStdio, which negotiates both the
 * current protocol revision (2026-07-28) and 2025-era hosts from the same
 * server factory. Logs go to stderr, never stdout, because stdout carries the
 * protocol messages.
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { COMMANDS, runCli } from "./cli.js";
import { readSecret } from "./core/config.js";
import { Keel } from "./keel.js";
import { createServerFactory } from "./server.js";

async function main(): Promise<void> {
  const cmd = process.argv[2];
  if (cmd && (COMMANDS as readonly string[]).includes(cmd)) {
    process.exitCode = await runCli(process.argv.slice(2));
    return;
  }
  if (cmd) {
    process.stderr.write(`keel-ai: unknown command "${cmd}". Run "keel-ai help".\n`);
    process.exitCode = 2;
    return;
  }
  const keel = await Keel.open();
  const factory = createServerFactory(keel, readSecret(keel.cfg));
  const handle = serveStdio(factory, { onerror: (e) => process.stderr.write(`keel: ${e.message}\n`) });
  const shutdown = async () => {
    await handle.close().catch(() => undefined);
    await keel.close().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("end", () => void keel.close().catch(() => undefined));
}

main().catch((e) => {
  process.stderr.write(`keel: failed to start: ${(e as Error).stack ?? String(e)}\n`);
  process.exit(1);
});
