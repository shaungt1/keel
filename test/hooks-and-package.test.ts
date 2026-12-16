/**
 * Claude Code hooks, the human-only terminal commands, and package hygiene
 * (no model calls anywhere, the skill in sync with the code).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_SETTINGS } from "../src/core/config.js";
import { decidePreTool, globMatch } from "../src/hooks/pretool-hook.js";
import { decideStop } from "../src/hooks/stop-hook.js";
import { catalogueText } from "../src/methods/rules/catalogue.js";
import { openKeel, startSession, text } from "./helpers.js";

test("Stop hook: blocks a reply without a receipt once, then records it", async () => {
  const { keel, home } = await openKeel();
  const session = await startSession(keel);
  await keel.check({ session, output: text("Checked reply.") });
  await keel.close();
  assert.equal(decideStop({ last_assistant_message: "Checked reply.\n" }, home), null);
  const blocked = decideStop({ last_assistant_message: "Unchecked reply." }, home);
  assert.equal(blocked?.decision, "block");
  assert.equal(decideStop({ last_assistant_message: "Unchecked reply.", stop_hook_active: true }, home), null);
  const out = execFileSync(process.execPath, ["dist/index.js", "status"], { env: { ...process.env, KEEL_HOME: home } }).toString();
  assert.match(out, /"unreceiptedDeliveries": 1/);
});

test("PreToolUse hook: governed files need a receipt; Keel's home and human-only commands are protected", async () => {
  const { keel, home } = await openKeel();
  writeFileSync(join(home, "settings.json"), JSON.stringify({ ...DEFAULT_SETTINGS, claudeCode: { requireReceiptForReplies: true, governedFiles: ["docs/**/*.md"] } }));
  const session = await startSession(keel);
  await keel.check({ session, output: { kind: "artifact", format: "markdown", content: "# Guide\n\nChecked.\n" } });
  await keel.close();
  const env = { ...process.env, CLAUDE_PROJECT_DIR: "/proj" };
  const write = (content: string, file = "/proj/docs/a/guide.md") => decidePreTool({ tool_name: "Write", tool_input: { file_path: file, content } }, env, home);
  assert.equal(write("# Guide\n\nChecked.\n"), null);
  assert.match(write("# Guide\n\nNot checked.\n")!, /no Keel receipt/);
  assert.equal(write("anything", "/proj/src/a.ts"), null, "files outside the governed patterns are not gated");
  assert.match(decidePreTool({ tool_name: "Edit", tool_input: { file_path: "/proj/docs/x.md" } }, env, home)!, /governed file/);
  assert.match(decidePreTool({ tool_name: "Write", tool_input: { file_path: join(home, "settings.json"), content: "{}" } }, env, home)!, /Keel's home/);
  assert.match(decidePreTool({ tool_name: "Bash", tool_input: { command: "npx -y keel-ai approve --space demo" } }, env, home)!, /user only/);
  assert.equal(decidePreTool({ tool_name: "Bash", tool_input: { command: "npx -y keel-ai status --space demo" } }, env, home), null);
  assert.ok(globMatch("docs/**/*.md", "docs/a/b/c.md"));
  assert.ok(!globMatch("docs/*.md", "docs/a/c.md"));
  assert.ok(globMatch("docs/**/*.md", "docs/c.md"));
  assert.ok(globMatch("**/*.md", "a.md"));
});

test("terminal: approve applies waiting rules", async () => {
  const { keel, home } = await openKeel();
  const session = await startSession(keel, "demo");
  await keel.rules({ session, op: "propose", rules: [{ id: "no-foo", description: "Never say foo.", check: "forbidden-phrases", params: { phrases: ["foo"] } }] });
  await keel.close();
  const run = (...a: string[]) => execFileSync(process.execPath, ["dist/index.js", ...a], { env: { ...process.env, KEEL_HOME: home } }).toString();
  assert.match(run("approve", "--space", "demo"), /demo\/no-foo -> approved/);
  assert.match(run("rules", "--space", "demo"), /\[APPROVED\] demo\/no-foo/);
  assert.match(run("help"), /keel-ai approve/);
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
}

test("no outside model: no model SDKs, no sampling requests, no model settings", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
  for (const dep of Object.keys(pkg.dependencies)) assert.doesNotMatch(dep, /anthropic|openai|langchain|ollama|cohere|mistral|google-genai/);
  for (const f of files("src")) {
    const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /createMessage|requestSampling|sampling\/|fetch\(|https?:\/\/api\./, f);
  }
});

test("the skill matches the code: catalogue reference generated, frontmatter name matches the folder", () => {
  const ref = readFileSync("skills/keel/references/rule-catalogue.md", "utf8").replace(/\r\n/g, "\n");
  assert.ok(ref.includes(catalogueText()), "run npm run catalogue");
  const skill = readFileSync("skills/keel/SKILL.md", "utf8");
  assert.match(skill, /^---\nname: keel\ndescription: .+\n---/);
});

test("registry metadata: server.json and package.json agree", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { name: string; version: string; mcpName: string };
  const server = JSON.parse(readFileSync("server.json", "utf8")) as { name: string; version: string; description: string; packages: Array<{ identifier: string; version: string }> };
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages[0]!.identifier, pkg.name);
  assert.equal(server.packages[0]!.version, pkg.version);
  assert.ok(server.description.length <= 100, "the registry limits description to 100 characters");
});

test("examples: the example rule set is valid and every host configuration parses", async () => {
  const { validateRule } = await import("../src/methods/schema/validate.js");
  const rules = JSON.parse(readFileSync("examples/house-style-rules.json", "utf8")) as unknown[];
  for (const r of rules) assert.deepEqual(validateRule(r), [], JSON.stringify(r));
  for (const f of readdirSync("examples/hosts")) JSON.parse(readFileSync(join("examples/hosts", f), "utf8"));
});

test("Keel checks its own documentation: every document passes the example house-style rules", async () => {
  const { openKeel: open, startSession: start } = await import("./helpers.js");
  const { keel } = await open();
  const session = await start(keel, "keel-docs");
  const rules = (JSON.parse(readFileSync("examples/house-style-rules.json", "utf8")) as Array<{ check: string }>).filter((r) => r.check !== "review");
  await keel.rules({ session, op: "propose", rules });
  const w = keel.awaiting(session);
  keel.decide(w.session, w.waiting, "approve", "terminal");
  const docs = ["README.md", "CONTRIBUTING.md", "CHANGELOG.md", ...readdirSync("docs").map((f) => join("docs", f)), "skills/keel/SKILL.md", "skills/keel/references/memory-model.md", "skills/keel/references/examples.md"];
  for (const f of docs) {
    const r = await keel.check({ session, output: { kind: "artifact", format: "markdown", title: f, content: readFileSync(f, "utf8") } });
    assert.equal(r.status, "passed", `${f}: ${r.summary}`);
    await keel.check({ session, output: { kind: "text", format: "plain", content: "next" } });
  }
  await keel.close();
});
