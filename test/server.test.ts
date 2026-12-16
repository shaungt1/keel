/**
 * Server tests: the real built server (dist/index.js) over stdio, driven by
 * the official MCP client SDK, in both protocol eras: the current revision
 * (2026-07-28) and the 2025-era handshake older hosts use.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { tempHome } from "./helpers.js";

type Era = "modern" | "legacy";

async function connect(era: Era, opts: { elicitation?: "approve" | "reject" | "decline" } = {}) {
  const home = tempHome();
  const capabilities = opts.elicitation ? { elicitation: { form: {} } } : {};
  const client = new Client(
    { name: "keel-test", version: "1.0.0" },
    { capabilities, ...(era === "modern" ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {}) },
  );
  const asked: string[] = [];
  if (opts.elicitation) {
    client.setRequestHandler("elicitation/create", async (req) => {
      asked.push(String((req.params as { message?: string }).message));
      return opts.elicitation === "decline" ? { action: "decline" as const } : { action: "accept" as const, content: { decision: opts.elicitation! } };
    });
  }
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env: { ...(process.env as Record<string, string>), KEEL_HOME: home }, stderr: "ignore" }));
  const call = async (args: Record<string, unknown>) => {
    const r = await client.callTool({ name: "keel", arguments: args });
    return { r, s: r.structuredContent as Record<string, unknown> & { status: string; session?: string } };
  };
  return { client, call, asked, home };
}

const RULE = { id: "yes-no", description: "Yes-or-no questions get only Yes or No.", check: "allowed-replies", params: { replies: ["Yes", "No"] }, applies_to: { tags: ["yes-no-answer"] } };

for (const era of ["modern", "legacy"] as Era[]) {
  test(`${era} era: discovery exposes instructions, one tool with schemas and annotations, resources, prompt and skill`, async () => {
    const { client } = await connect(era);
    assert.match(client.getInstructions() ?? "", /neuro-symbolic/);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), ["keel"]);
    const tool = tools[0]!;
    assert.equal((tool.inputSchema as { type: string }).type, "object");
    assert.ok(tool.outputSchema);
    assert.equal(tool.annotations?.openWorldHint, false);
    const { resources } = await client.listResources();
    const uris = resources.map((r) => r.uri);
    for (const u of ["keel://status", "keel://rules/catalogue", "keel://shapes/memory"]) assert.ok(uris.includes(u), u);
    assert.ok(uris.some((u) => u.startsWith("skill://keel/")), "the skill is served");
    const { prompts } = await client.listPrompts();
    assert.deepEqual(prompts.map((p) => p.name), ["keel_setup"]);
    const p = await client.getPrompt({ name: "keel_setup", arguments: { space: "demo" } });
    assert.match(JSON.stringify(p.messages), /demo/);
    await client.close();
  });

  test(`${era} era: the user approves rules in a form; the assistant cannot approve by argument`, async () => {
    const { client, call, asked } = await connect(era, { elicitation: "approve" });
    const { s: start } = await call({ action: "start", space: "demo" });
    const session = start.session!;
    const { s: prop } = await call({ action: "rules", session, op: "propose", rules: [RULE] });
    assert.equal(prop.status, "awaiting-user");
    // Not enforced yet.
    assert.equal((await call({ action: "check", session, output: { kind: "text", format: "plain", content: "Yes, it is.", tags: ["yes-no-answer"] } })).s.status, "passed");
    const { s: appr } = await call({ action: "rules", session, op: "approve" });
    assert.equal(appr.status, "approved");
    assert.equal(asked.length, 1);
    assert.match(asked[0]!, /yes-no/);
    const bad = await call({ action: "check", session, output: { kind: "text", format: "plain", content: "Yes, it is.", tags: ["yes-no-answer"] } });
    assert.equal(bad.r.isError, true);
    assert.equal(bad.s.status, "failed");
    const good = await call({ action: "check", session, output: { kind: "text", format: "plain", content: "Yes", tags: ["yes-no-answer"] } });
    assert.equal(good.s.status, "passed");
    assert.match(String(good.s.receipt), /^keel-/);
    await client.close();
  });

  test(`${era} era: rejecting or closing the form leaves rules off or pending`, async () => {
    const rej = await connect(era, { elicitation: "reject" });
    let session = (await rej.call({ action: "start", space: "demo" })).s.session!;
    await rej.call({ action: "rules", session, op: "propose", rules: [RULE] });
    assert.equal((await rej.call({ action: "rules", session, op: "approve" })).s.status, "rejected");
    await rej.client.close();

    const dec = await connect(era, { elicitation: "decline" });
    session = (await dec.call({ action: "start", space: "demo" })).s.session!;
    await dec.call({ action: "rules", session, op: "propose", rules: [RULE] });
    assert.equal((await dec.call({ action: "rules", session, op: "approve" })).s.status, "awaiting-user");
    await dec.client.close();
  });

  test(`${era} era: a host without forms gets the terminal command instead`, async () => {
    const { client, call } = await connect(era);
    const session = (await call({ action: "start", space: "demo" })).s.session!;
    await call({ action: "rules", session, op: "propose", rules: [RULE] });
    const { s, r } = await call({ action: "rules", session, op: "approve" });
    assert.equal(s.status, "awaiting-user");
    assert.match(JSON.stringify(r.content), /keel-ai approve --space demo/);
    await client.close();
  });

  test(`${era} era: errors are tool execution errors with a next step; memory resources read back`, async () => {
    const { client, call } = await connect(era);
    const bad = await call({ action: "check", session: "ses_unknown", output: { kind: "text", format: "plain", content: "x" } });
    assert.equal(bad.r.isError, true);
    assert.match(String(bad.s.next), /start/);
    const session = (await call({ action: "start", space: "demo" })).s.session!;
    const rec = await call({ action: "record", session, items: [{ kind: "term", text: "Name.", stated_by: "user", name: "Keel", definition: "The guardrail server." }] });
    assert.equal(rec.s.status, "recorded");
    const ttl = await client.readResource({ uri: "keel://spaces/demo/memory.ttl" });
    assert.match(JSON.stringify(ttl.contents), /urn:keel:class:Term/);
    const json = await client.readResource({ uri: "keel://spaces/demo/memory.json" });
    assert.match(JSON.stringify(json.contents), /guardrail server/);
    const skill = await client.readResource({ uri: "skill://keel/SKILL.md" });
    assert.match(JSON.stringify(skill.contents), /name: keel/);
    await client.close();
  });
}

test("Streamable HTTP: bearer token required; the same tool works over HTTP with forms", async () => {
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/client");
  const { startHttp } = await import("../src/http.js");
  const home = tempHome();
  const h = await startHttp({ port: 0, host: "127.0.0.1", home });
  try {
    const noAuth = await fetch(h.url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(noAuth.status, 401);
    const client = new Client({ name: "keel-http-test", version: "1.0.0" }, { capabilities: { elicitation: { form: {} } }, versionNegotiation: { mode: { pin: "2026-07-28" } } });
    client.setRequestHandler("elicitation/create", async () => ({ action: "accept" as const, content: { decision: "approve" } }));
    await client.connect(new StreamableHTTPClientTransport(new URL(h.url), { requestInit: { headers: { Authorization: `Bearer ${h.token}` } } }));
    const call = async (args: Record<string, unknown>) => (await client.callTool({ name: "keel", arguments: args })).structuredContent as { status: string; session?: string };
    const session = (await call({ action: "start", space: "http-demo" })).session!;
    await call({ action: "rules", session, op: "propose", rules: [RULE] });
    assert.equal((await call({ action: "rules", session, op: "approve" })).status, "approved");
    assert.equal((await call({ action: "check", session, output: { kind: "text", format: "plain", content: "Maybe.", tags: ["yes-no-answer"] } })).status, "failed");
    await client.close();
  } finally {
    await h.close();
  }
});
