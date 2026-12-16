/**
 * The MCP server: what a host (Claude Code, Claude Desktop, VS Code, Cursor,
 * ChatGPT or any other MCP client) sees when it connects to Keel.
 *
 *   - Instructions: standing guidance for the model (the discovery answer's
 *     "instructions" field).
 *   - One tool, "keel", with an action field. Its input and output are fixed
 *     by JSON Schemas.
 *   - Resources (read-only views for the user and the host): status, rules, the
 *     rule catalogue, the memory SHACL shapes, and each space's memory as RDF
 *     Turtle and as JSON.
 *   - One prompt, "keel_setup", that the user starts to define rules with the assistant.
 *   - The Keel skill, served through the official Skills extension for hosts
 *     that support it (the same files ship in the package for manual install).
 *
 * The factory below is called by the SDK once per connection; every instance
 * shares the same Keel engine.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer, ResourceTemplate, acceptedContent, inputRequired, inputResponse, type ServerContext } from "@modelcontextprotocol/server";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";
import * as z from "zod/v4";
import { SERVER_INSTRUCTIONS, TOOL_DESCRIPTION } from "./instructions.js";
import { Keel, KeelError, type KeelResult } from "./keel.js";
import { MEMORY_SHAPES } from "./methods/graph/shacl.js";
import { catalogueText } from "./methods/rules/catalogue.js";
import { describeRule, listRules } from "./methods/rules/rulesets.js";
import { inputSchema, outputSchema, type KeelInput } from "./tool/schema.js";

export const SERVER_NAME = "keel";
/** The version comes from package.json, so a release changes it in one place (plus server.json). */
export const SERVER_VERSION: string = (JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as { version: string }).version;

/** Where the bundled skill folder is (one level above dist/ or src/). */
export const SKILLS_DIR = fileURLToPath(new URL("../skills", import.meta.url));

/** Turn an engine result into an MCP tool result. */
export function toToolResult(r: KeelResult) {
  const { isError, ...structured } = r;
  const lines = [`Keel ${r.action}: ${r.status}`, r.summary];
  if (r.receipt) lines.push(`Receipt: ${r.receipt}`);
  if (r.session) lines.push(`Session: ${r.session}`);
  lines.push(`Next: ${r.next}`);
  if (r.data && r.action !== "check") lines.push(`Data: ${JSON.stringify(r.data)}`);
  return { content: [{ type: "text" as const, text: lines.join("\n") }], structuredContent: structured, isError: Boolean(isError) };
}

function errorResult(action: string, e: unknown) {
  const ke = e instanceof KeelError ? e : undefined;
  return toToolResult({
    action,
    ok: false,
    status: "refused",
    summary: ke ? ke.message : `Keel hit an internal error: ${(e as Error).message}`,
    next: ke ? ke.next : "Tell the user Keel failed on this call, with the message above. Do not present unchecked output as checked.",
    isError: true,
  });
}

/** Does the connected client accept elicitation (forms shown to the user)? */
function clientCanAskUser(ctx: ServerContext, mcp: McpServer): boolean {
  const env = (ctx.mcpReq.envelope ?? {}) as Record<string, unknown>;
  const modern = env["io.modelcontextprotocol/clientCapabilities"] as { elicitation?: unknown } | undefined;
  const legacy = mcp.server.getClientCapabilities() as { elicitation?: unknown } | undefined;
  return Boolean(modern?.elicitation ?? legacy?.elicitation);
}

const decisionSchema = z.object({
  decision: z.enum(["approve", "reject", "later"]).describe("approve: turn these changes on. reject: discard them. later: decide another time."),
});

/** Integrity protection for the approval form's round-trip state (required by the MCP spec for state that affects business logic). */
function signState(secret: Buffer, digest: string): string {
  return `${digest}.${createHmac("sha256", secret).update(digest).digest("hex")}`;
}
function verifyState(secret: Buffer, state: unknown, digest: string): boolean {
  if (typeof state !== "string") return false;
  const expected = signState(secret, digest);
  return state.length === expected.length && timingSafeEqual(Buffer.from(state), Buffer.from(expected));
}

/**
 * rules / op "approve": show the user a form listing the waiting rule changes.
 * Human-only by construction: the decision arrives as the user's answer to an
 * elicitation form the host displays, never as an argument the model writes.
 */
async function approveRules(keel: Keel, secret: Buffer, args: KeelInput, ctx: ServerContext, mcp: McpServer) {
  const { session, waiting } = keel.awaiting(args.session, args.ids);
  if (waiting.length === 0)
    return toToolResult({ action: "rules", ok: true, status: "nothing-waiting", session: session.id, summary: "No rule changes are waiting for the user.", next: "Continue." });
  const listing = waiting.map(describeRule).join("\n");
  const digest = createHash("sha256").update(listing).digest("hex");

  const view = inputResponse(ctx.mcpReq.inputResponses, "keel_rules");
  if (view.kind === "elicit") {
    const stateOk = verifyState(secret, ctx.mcpReq.requestState(), digest);
    if (!stateOk) {
      // The waiting list changed since the form was shown: ask again with the current list.
    } else if (view.action !== "accept") {
      return toToolResult({ action: "rules", ok: true, status: "awaiting-user", session: session.id, summary: "The user closed the form without deciding. The rule changes stay pending.", next: "Continue without them; offer the form again later if the user wants." });
    } else {
      const answer = acceptedContent(ctx.mcpReq.inputResponses, "keel_rules", decisionSchema);
      if (answer?.decision === "approve" || answer?.decision === "reject") {
        const done = keel.decide(session, waiting, answer.decision, "form");
        return toToolResult({
          action: "rules",
          ok: true,
          status: answer.decision === "approve" ? "approved" : "rejected",
          session: session.id,
          summary: `The user chose to ${answer.decision}:\n${done.join("\n")}`,
          next: answer.decision === "approve" ? "These rules are now enforced by check." : "These changes were discarded.",
        });
      }
      return toToolResult({ action: "rules", ok: true, status: "awaiting-user", session: session.id, summary: "The user chose to decide later. The rule changes stay pending.", next: "Continue." });
    }
  }

  if (!clientCanAskUser(ctx, mcp)) {
    return toToolResult({
      action: "rules",
      ok: true,
      status: "awaiting-user",
      session: session.id,
      summary: `This app cannot show Keel's approval form. Waiting for the user:\n${listing}`,
      next: `Show the user these changes in plain words and ask them to run this in a terminal: npx -y @shaungt1/keel-ai approve --space ${session.space}   (or: npx -y @shaungt1/keel-ai reject --space ${session.space}). You cannot approve rules yourself.`,
    });
  }

  return inputRequired({
    inputRequests: {
      keel_rules: inputRequired.elicit({
        message: `Keel: the assistant asks you to change the rules it must follow in "${session.space}".\n\n${listing}\n\nApprove turns these changes on; reject discards them.`,
        requestedSchema: decisionSchema,
      }),
    },
    requestState: signState(secret, digest),
  });
}

export function createServerFactory(keel: Keel, secret: Buffer) {
  const skillsPromise = existsSync(SKILLS_DIR) ? loadSkills(SKILLS_DIR).catch((e) => (process.stderr.write(`keel: skills not served: ${(e as Error).message}\n`), undefined)) : Promise.resolve(undefined);

  return async () => {
    const mcp = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION, title: "Keel: neuro-symbolic guardrails" }, { instructions: SERVER_INSTRUCTIONS });

    mcp.registerTool(
      "keel",
      {
        title: "Keel",
        description: TOOL_DESCRIPTION,
        inputSchema,
        outputSchema,
        annotations: { title: "Keel", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      async (args: KeelInput, ctx: ServerContext) => {
        try {
          keel.admit();
          switch (args.action) {
            case "start":
              return toToolResult(await keel.start(args));
            case "check":
              return toToolResult(await keel.check(args));
            case "record":
              return toToolResult(await keel.record(args as Parameters<Keel["record"]>[0]));
            case "recall":
              return toToolResult(await keel.recall(args));
            case "rules":
              if (args.op === "approve") return await approveRules(keel, secret, args, ctx, mcp);
              return toToolResult(await keel.rules(args));
            case "status":
              return toToolResult(await keel.status(args));
          }
        } catch (e) {
          return errorResult(args.action, e);
        }
      },
    );

    // Resources: read-only views.
    const md = (uri: string, text: string, mimeType = "text/markdown") => ({ contents: [{ uri, mimeType, text }] });
    mcp.registerResource("status", "keel://status", { title: "Keel status", description: "Storage, knowledge graph health and audit summary.", mimeType: "application/json" }, async (uri) =>
      md(uri.href, JSON.stringify((await keel.status({})).data, null, 2), "application/json"),
    );
    mcp.registerResource("catalogue", "keel://rules/catalogue", { title: "Rule catalogue", description: "The check types rules can use, with parameters and examples.", mimeType: "text/markdown" }, async (uri) =>
      md(uri.href, `# Keel rule catalogue\n\n${catalogueText()}\n`),
    );
    mcp.registerResource("memory-shapes", "keel://shapes/memory", { title: "Memory SHACL shapes", description: "The SHACL shapes every space's knowledge graph must satisfy.", mimeType: "text/turtle" }, async (uri) =>
      md(uri.href, MEMORY_SHAPES, "text/turtle"),
    );
    const spaceList = async () => ({ resources: keel.spaces().map((s) => ({ uri: `keel://spaces/${encodeURIComponent(s)}/memory.ttl`, name: `${s} memory (Turtle)`, mimeType: "text/turtle" })) });
    mcp.registerResource(
      "space-memory-turtle",
      new ResourceTemplate("keel://spaces/{space}/memory.ttl", { list: spaceList }),
      { title: "Space memory (RDF Turtle)", description: "A space's conversation knowledge graph as RDF Turtle.", mimeType: "text/turtle" },
      async (uri, vars) => md(uri.href, await keel.exportTurtle(decodeURIComponent(String(vars.space))), "text/turtle"),
    );
    mcp.registerResource(
      "space-memory-json",
      new ResourceTemplate("keel://spaces/{space}/memory.json", { list: undefined }),
      { title: "Space memory (JSON)", description: "A space's conversation knowledge graph as JSON.", mimeType: "application/json" },
      async (uri, vars) => md(uri.href, JSON.stringify(await keel.exportJson(decodeURIComponent(String(vars.space))), null, 2), "application/json"),
    );
    mcp.registerResource(
      "space-rules",
      new ResourceTemplate("keel://spaces/{space}/rules", { list: undefined }),
      { title: "Space rules", description: "Every rule a space uses, with its status.", mimeType: "application/json" },
      async (uri, vars) => {
        const space = decodeURIComponent(String(vars.space));
        const rows = keel.db.prepare("SELECT rule_sets FROM spaces WHERE name = ?").get(space) as { rule_sets: string } | undefined;
        const sets = rows ? (JSON.parse(rows.rule_sets) as string[]) : [];
        return md(uri.href, JSON.stringify(listRules(keel.db, sets).map((r) => ({ id: `${r.ruleSet}/${r.rule.id}`, status: r.status, decided_by: r.decidedBy, rule: r.rule })), null, 2), "application/json");
      },
    );

    // Prompt: the user starts rule setup.
    mcp.registerPrompt(
      "keel_setup",
      {
        title: "Set up Keel rules",
        description: "Walk through defining the rules and memory Keel should enforce for a project.",
        argsSchema: z.object({ space: z.string().optional().describe("Project or topic name (optional).") }),
      },
      ({ space }) => ({
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text:
                `Set up Keel for ${space ? `the space "${space}"` : "this project (ask me for a short space name)"}. ` +
                "Follow the Keel skill: start a session; read the rule catalogue; ask me, one topic at a time, how I want your replies and artifacts to behave " +
                "(length, format, words to avoid, required sections, yes/no answers, terms and their definitions, decisions already made); " +
                "turn each answer into a catalogue rule or a memory item; explain each proposed rule to me in plain words; " +
                "record the memory items; propose the rules; then open the approval form. Do not approve anything yourself.",
            },
          },
        ],
      }),
    );

    const skills = await skillsPromise;
    skills?.attach(mcp);
    return mcp;
  };
}
