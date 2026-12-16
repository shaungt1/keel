/**
 * Terminal commands for the user. These are the human side of Keel: approving
 * and rejecting rule changes when the host cannot show a form, retiring rules,
 * inspecting memory and checking that storage works.
 *
 * The approval commands are human-only. In Claude Code the PreToolUse hook
 * blocks the assistant from running them; elsewhere they are human-only
 * because the assistant has no terminal unless the user gives it one.
 */
import { join } from "node:path";
import { DEFAULT_SETTINGS, keelHome } from "./core/config.js";
import { setSpaceRuleSets, spaceRuleSets } from "./core/ledger.js";
import { Keel } from "./keel.js";
import { verifyTrace } from "./methods/lifecycle/fsm.js";
import { applyDecision, awaitingDecision, describeRule, listRules, requestRetirement } from "./methods/rules/rulesets.js";

export const COMMANDS = ["help", "http", "init", "doctor", "status", "spaces", "rules", "approve", "reject", "retire", "drop", "memory", "hooks"] as const;

const HELP = `keel-ai: neuro-symbolic guardrails for AI chat (MCP server and terminal commands)

  keel-ai                         start the MCP server on stdio (hosts run this)
  keel-ai http [--port N] [--host H]  serve MCP over Streamable HTTP at /mcp (bearer token in KEEL_HOME/http-token)
  keel-ai init                    create Keel's home folder, settings, key and database
  keel-ai doctor                  check storage and the knowledge graph backend
  keel-ai status [--space S]      rules, checks, audit and storage
  keel-ai spaces                  list spaces
  keel-ai rules --space S         every rule the space uses, with its status
  keel-ai approve --space S [ids] approve waiting rule changes (all, or the listed rule ids)
  keel-ai reject --space S [ids]  reject waiting rule changes
  keel-ai retire --space S ids    retire approved rules now
  keel-ai drop --space S SET      stop using a rule set in a space
  keel-ai memory S [--json]       print a space's memory (RDF Turtle, or JSON)
  keel-ai hooks                   print the Claude Code hook settings to paste

Keel's home folder is KEEL_HOME (default: .keel in your home folder).`;

function opt(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function positional(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 1; i < args.length; i++) {
    if (args[i]!.startsWith("--")) {
      if (args[i] !== "--json") i++;
      continue;
    }
    out.push(args[i]!);
  }
  return out;
}

export async function runCli(args: string[]): Promise<number> {
  const cmd = args[0];
  const say = (s: string) => process.stdout.write(s + "\n");
  if (cmd === "help") {
    say(HELP);
    return 0;
  }
  if (cmd === "http") {
    const { startHttp } = await import("./http.js");
    const port = Number(opt(args, "--port") ?? 8787);
    const host = opt(args, "--host") ?? "127.0.0.1";
    const h = await startHttp({ port, host });
    say(`Keel MCP endpoint: ${h.url}\nSend the header  Authorization: Bearer <token>  with the token stored in ${join(keelHome(), "http-token")}.\nPress Ctrl+C to stop.`);
    await new Promise<void>((resolve) => {
      const stop = () => void h.close().then(resolve);
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
    return 0;
  }
  if (cmd === "hooks") {
    say(
      JSON.stringify(
        {
          hooks: {
            PreToolUse: [{ matcher: "Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell", hooks: [{ type: "command", command: "npx -y -p @shaungt1/keel-ai keel-ai-pretool-hook" }] }],
            Stop: [{ hooks: [{ type: "command", command: "npx -y -p @shaungt1/keel-ai keel-ai-stop-hook" }] }],
          },
        },
        null,
        2,
      ),
    );
    say("\nPaste the \"hooks\" object into .claude/settings.json in your project (or ~/.claude/settings.json for every project).");
    return 0;
  }

  const keel = await Keel.open();
  try {
    const space = opt(args, "--space");
    const needSpace = () => {
      if (!space) throw new Error(`"${cmd}" needs --space NAME. Run "keel-ai spaces" to list spaces.`);
      return space;
    };
    switch (cmd) {
      case "init":
        say(`Keel is ready.\n  home: ${keel.cfg.home}\n  settings: ${keel.cfg.settingsPath}\n  database: ${keel.cfg.dbPath}\n  knowledge graph: ${keel.graph.name}`);
        say(`Default settings: ${JSON.stringify(DEFAULT_SETTINGS)}`);
        return 0;
      case "doctor": {
        const h = await keel.graph.health();
        say(`Node ${process.version}\nhome: ${keel.cfg.home}\ndatabase: ${keel.cfg.dbPath}\nknowledge graph: ${h.ok ? "OK" : "NOT OK"}: ${h.detail}`);
        return h.ok ? 0 : 1;
      }
      case "status": {
        const r = await keel.status({ space });
        say(r.summary);
        say(JSON.stringify(r.data, null, 2));
        return 0;
      }
      case "spaces":
        say(keel.spaces().join("\n") || "(no spaces yet)");
        return 0;
      case "rules": {
        const sets = spaceRuleSets(keel.db, needSpace());
        say(`Rule sets: ${sets.join(", ")}`);
        say(listRules(keel.db, sets).map(describeRule).join("\n") || "(no rules)");
        return 0;
      }
      case "approve":
      case "reject": {
        const s = needSpace();
        const ids = positional(args);
        const waiting = awaitingDecision(keel.db, spaceRuleSets(keel.db, s), ids);
        if (!waiting.length) {
          say("Nothing is waiting for a decision.");
          return 0;
        }
        say(`${cmd === "approve" ? "Approving" : "Rejecting"}:\n${waiting.map(describeRule).join("\n")}`);
        const done = applyDecision(keel.db, waiting, cmd, "terminal");
        say(done.join("\n"));
        return 0;
      }
      case "retire": {
        const s = needSpace();
        const ids = positional(args);
        if (!ids.length) throw new Error("Give the rule ids to retire.");
        const sets = spaceRuleSets(keel.db, s);
        const r = requestRetirement(keel.db, sets, ids);
        const waiting = awaitingDecision(keel.db, sets).filter((w) => w.status === "retire-pending" && ids.includes(w.rule.id));
        say(applyDecision(keel.db, waiting, "approve", "terminal").join("\n") || "Nothing retired.");
        if (r.unknown.length) say(`Not found or not approved: ${r.unknown.join(", ")}`);
        return 0;
      }
      case "drop": {
        const s = needSpace();
        const set = positional(args)[0];
        if (!set) throw new Error("Give the rule set to stop using.");
        const sets = spaceRuleSets(keel.db, s);
        setSpaceRuleSets(keel.db, s, sets.filter((x) => x !== set));
        say(`Space "${s}" no longer uses rule set "${set}".`);
        return 0;
      }
      case "memory": {
        const s = positional(args)[0] ?? space;
        if (!s) throw new Error("Give a space name.");
        say(args.includes("--json") ? JSON.stringify(await keel.exportJson(s), null, 2) : await keel.exportTurtle(s));
        return 0;
      }
      default:
        say(HELP);
        return 2;
    }
  } catch (e) {
    process.stderr.write(`keel-ai ${cmd}: ${(e as Error).message}\n`);
    return 1;
  } finally {
    const trace = verifyTrace(keel.db);
    if (!trace.ok && cmd === "status") process.stderr.write(`Audit: ${trace.details.join("; ")}\n`);
    await keel.close();
  }
}
