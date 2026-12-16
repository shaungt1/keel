/**
 * Engine tests: every action and every neuro-symbolic method, through the
 * same Keel engine the MCP tool uses.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Keel } from "../src/keel.js";
import { verifyTrace } from "../src/methods/lifecycle/fsm.js";
import { addRules, mdArtifact, openKeel, startSession, tempHome, text } from "./helpers.js";

test("self-initialization creates home, settings, key and database, with no model settings", async () => {
  const { keel, home } = await openKeel();
  for (const f of ["settings.json", "secret.key", "keel.db"]) assert.ok(existsSync(join(home, f)), f);
  const settings = readFileSync(join(home, "settings.json"), "utf8");
  assert.doesNotMatch(settings, /model|provider|apiKey|anthropic|openai/i);
  assert.equal(keel.graph.name, "builtin");
  await keel.close();
});

test("start validates the space and returns the core rules and an empty memory", async () => {
  const { keel } = await openKeel();
  await assert.rejects(() => keel.start({ space: "bad space!" }), /not a valid space name/);
  const r = await keel.start({ space: "proj" });
  assert.equal(r.status, "ready");
  assert.match(r.session!, /^ses_/);
  const rules = r.data!.rules as Array<{ id: string }>;
  assert.ok(rules.some((x) => x.id === "core/core-internal-links-resolve"));
  await keel.close();
});

test("runtime verification: nothing can be checked before start", async () => {
  const { keel } = await openKeel();
  await assert.rejects(() => keel.check({ session: "ses_nope", output: text("hi") }), /unknown/);
  await assert.rejects(() => keel.check({ output: text("hi") }), /No session/);
  await keel.close();
});

test("a clean text reply passes and gets a receipt", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const r = await keel.check({ session, output: text("Hello there.") });
  assert.equal(r.status, "passed");
  assert.match(r.receipt!, /^keel-[0-9a-f]{32}$/);
  await keel.close();
});

test("extraction checks: every mechanical check type", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  await addRules(keel, session, [
    { id: "no-filler", description: "No filler openers.", check: "forbidden-phrases", params: { phrases: ["great question"] } },
    { id: "no-files", description: "No file names.", check: "forbidden-pattern", params: { pattern: "\\b\\w+\\.ts\\b" }, applies_to: { tags: ["plain"] } },
    { id: "must-upgrade", description: "Say how to upgrade.", check: "required-phrases", params: { phrases: ["How to upgrade"] }, applies_to: { tags: ["release"] } },
    { id: "yes-no", description: "Yes or no only.", check: "allowed-replies", params: { replies: ["Yes", "No"] }, applies_to: { tags: ["yes-no-answer"] } },
    { id: "short", description: "Stay short.", check: "max-length", params: { words: 5 }, applies_to: { tags: ["casual"] } },
    { id: "sections", description: "Has Summary.", check: "required-sections", params: { headings: ["Summary"] }, applies_to: { tags: ["report"] } },
    { id: "intro-lists", description: "Introduce lists.", check: "lists-introduced", params: {}, applies_to: { formats: ["markdown"] } },
    { id: "shape", description: "Has a title.", check: "json-schema", params: { schema: { type: "object", required: ["title"] } }, applies_to: { formats: ["json"] } },
  ]);
  const fails = async (output: object, re: RegExp) => {
    const r = await keel.check({ session, output: output as never });
    assert.equal(r.status === "failed" || r.status === "escalated", true, JSON.stringify(r));
    assert.match(r.summary, re);
  };
  await fails(text("That is a Great Question."), /great question/i);
  await fails(text("See keel.ts for details.", ["plain"]), /keel\.ts/);
  await fails(text("Version 2 is out.", ["release"]), /How to upgrade/);
  await keel.check({ session, output: text("Yes") }); // reset the failure streak
  await fails(text("Yes, it is.", ["yes-no-answer"]), /exactly one of/);
  await fails(text("one two three four five six", ["casual"]), /6 words/);
  await keel.check({ session, output: text("Yes") });
  await fails(mdArtifact("# Report\n\nBody.", ["report"]), /Summary/);
  await fails(mdArtifact("# Notes\n\n- a\n- b\n"), /not introduced/);
  await keel.check({ session, output: text("Yes") });
  await fails({ kind: "artifact", format: "json", content: '{"x":1}' }, /title/);
  await fails({ kind: "artifact", format: "json", content: "{nope" }, /does not parse/);
  const ok = await keel.check({ session, output: text("No.", ["yes-no-answer"]) });
  assert.equal(ok.status, "passed");
  await keel.close();
});

test("knowledge graph: internal links are checked with SHACL, empty sections and placeholders warn", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const bad = await keel.check({ session, output: mdArtifact("# Guide\n\nSee [setup](#setup) and [usage](#usage).\n\n## Usage\n\nRun it.\n") });
  assert.equal(bad.status, "failed");
  assert.match(bad.summary, /#setup/);
  assert.ok(bad.findings!.some((f) => f.method === "knowledge-graph"));
  assert.doesNotMatch(bad.summary, /#usage/);
  const warn = await keel.check({ session, output: mdArtifact("# Guide\n\nIntro TODO.\n\n## Empty\n\n## Usage\n\nRun it.\n") });
  assert.equal(warn.status, "passed");
  assert.ok(warn.findings!.some((f) => f.source.includes("core-no-placeholders") && f.severity === "warning"));
  assert.ok(warn.findings!.some((f) => f.source.includes("core-no-empty-sections")));
  await keel.close();
});

test("grounded review: unanswered, wrong quote, then a verified quote", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  await addRules(keel, session, [{ id: "define-terms", description: "Define terms.", check: "review", params: { question: "Is every technical term defined on first use?" }, applies_to: { kinds: ["artifact"] } }]);
  const content = "# SHACL\n\nSHACL (Shapes Constraint Language) checks graphs.\n";
  const r1 = await keel.check({ session, output: mdArtifact(content) });
  assert.equal(r1.status, "needs-review");
  const id = r1.review![0]!.id;
  const r2 = await keel.check({ session, output: mdArtifact(content), review: [{ id, verdict: "pass", quote: "SHACL is a W3C standard" }] });
  assert.equal(r2.status, "failed");
  assert.match(r2.summary, /does not appear/);
  const r3 = await keel.check({ session, output: mdArtifact(content), review: [{ id, verdict: "pass", quote: "SHACL (Shapes Constraint Language)" }] });
  assert.equal(r3.status, "passed");
  const r4 = await keel.check({ session, output: mdArtifact(content), review: [{ id, verdict: "fail", note: "no" }] });
  assert.equal(r4.status, "failed");
  await keel.close();
});

test("repair loop escalates after the configured number of failures", async () => {
  const { keel } = await openKeel({ limits: { maxRepairAttempts: 2 } as never });
  const session = await startSession(keel);
  await addRules(keel, session, [{ id: "no-x", description: "Never say xyzzy.", check: "forbidden-phrases", params: { phrases: ["xyzzy"] } }]);
  assert.equal((await keel.check({ session, output: text("xyzzy") })).status, "failed");
  const r = await keel.check({ session, output: text("xyzzy again") });
  assert.equal(r.status, "escalated");
  assert.match(r.next, /ask how to proceed/);
  assert.equal((await keel.check({ session, output: text("still xyzzy") })).status, "escalated");
  assert.equal((await keel.check({ session, output: text("fine now") })).status, "passed");
  await keel.close();
});

test("rules: invalid proposals are refused, pending rules are not enforced, retirement needs the user", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const bad = await keel.rules({ session, op: "propose", rules: [{ id: "bad-regex", description: "Bad regex.", check: "forbidden-pattern", params: { pattern: "(" } }, { id: "Bad Id", description: "no", check: "nope", params: {} }] });
  assert.equal(bad.ok, false);
  assert.match(bad.summary, /regular expression/);
  assert.match(bad.summary, /Bad Id/);
  await assert.rejects(() => keel.rules({ session, op: "propose", rule_set: "core", rules: [] }), /core/);

  const p = await keel.rules({ session, op: "propose", rules: [{ id: "no-foo", description: "Never say foo.", check: "forbidden-phrases", params: { phrases: ["foo"] } }] });
  assert.equal(p.status, "awaiting-user");
  assert.equal((await keel.check({ session, output: text("foo") })).status, "passed", "pending rules are not enforced");
  const { session: s, waiting } = keel.awaiting(session);
  keel.decide(s, waiting, "approve", "terminal");
  assert.equal((await keel.check({ session, output: text("foo") })).status, "failed");

  const ret = await keel.rules({ session, op: "retire", ids: ["no-foo"] });
  assert.equal(ret.status, "awaiting-user");
  assert.equal((await keel.check({ session, output: text("foo") })).status, "failed", "still enforced until the user confirms");
  const w2 = keel.awaiting(session);
  keel.decide(w2.session, w2.waiting, "approve", "terminal");
  assert.equal((await keel.check({ session, output: text("foo") })).status, "passed");
  await keel.close();
});

test("memory: validation refuses bad items and stores nothing", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const r = await keel.record({
    session,
    items: [
      { kind: "decision", text: "One tool with flags.", stated_by: "user" }, // missing topic (SHACL)
      { kind: "correction", text: "Do not say document.", stated_by: "user" }, // missing avoid (SHACL)
      { kind: "claim", text: "About an unknown term.", stated_by: "user", about: ["Nothing"] }, // dangling about (SHACL)
    ],
  });
  assert.equal(r.status, "refused");
  assert.match(r.summary, /topic/);
  assert.match(r.summary, /avoid/);
  assert.match(r.summary, /Nothing/);
  const all = await keel.recall({ session });
  const mem = (all.data!.memory as Record<string, unknown[]>);
  assert.equal(Object.values(mem).flat().length, 0);
  await keel.close();
});

test("memory: one active decision per topic, history kept when replaced", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const a = await keel.record({ session, items: [{ kind: "decision", text: "Use only built-in storage.", stated_by: "user", topic: "graph storage" }] });
  const oldId = (a.data!.ids as string[])[0]!;
  const clash = await keel.record({ session, items: [{ kind: "decision", text: "Support Neo4j too.", stated_by: "user", topic: "Graph Storage" }] });
  assert.equal(clash.status, "refused");
  assert.match(clash.summary, new RegExp(oldId));
  const b = await keel.record({ session, items: [{ kind: "decision", text: "Support built-in storage, Neo4j and pluggable backends.", stated_by: "user", topic: "graph storage", replaces: oldId }] });
  assert.equal(b.status, "recorded");
  const rec = await keel.recall({ session, query: "what did we decide about graph storage", include_history: true });
  const matches = rec.data!.matches as Array<{ text: string }>;
  assert.match(matches[0]!.text, /Neo4j/);
  const history = rec.data!.history as Array<{ id: string; status: string }>;
  assert.equal(history[0]!.id, oldId);
  assert.equal(history[0]!.status, "superseded");
  const wrongKind = await keel.record({ session, items: [{ kind: "claim", text: "x replaces y", stated_by: "user", replaces: (b.data!.ids as string[])[0] }] });
  assert.equal(wrongKind.status, "refused");
  await keel.close();
});

test("memory: terms with aliases, about links, questions answered, recall follows links", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const t = await keel.record({
    session,
    items: [
      { kind: "term", text: "The project name.", stated_by: "user", name: "Keel", definition: "The neuro-symbolic guardrail MCP server.", aliases: ["Kill", "Kuehl"] },
      { kind: "decision", text: "Keel exposes exactly one tool.", stated_by: "user", topic: "tool shape", about: ["Keel"] },
      { kind: "question", text: "Which license?", stated_by: "user" },
    ],
  });
  assert.equal(t.status, "recorded", t.summary);
  const [, , q] = t.data!.ids as string[];
  const dup = await keel.record({ session, items: [{ kind: "term", text: "dup", stated_by: "user", name: "kill", definition: "something else" }] });
  assert.equal(dup.status, "refused");
  const ans = await keel.record({ session, items: [{ kind: "decision", text: "MIT license.", stated_by: "user", topic: "license", answers: q }] });
  assert.equal(ans.status, "recorded");
  const again = await keel.record({ session, items: [{ kind: "claim", text: "answer again", stated_by: "user", answers: q }] });
  assert.equal(again.status, "refused");
  const rec = await keel.recall({ session, query: "tell me about Kuehl" });
  const ids = (rec.data!.matches as Array<{ kind: string }>).map((m) => m.kind);
  assert.ok(ids.includes("term"));
  assert.ok(ids.includes("decision"), "the decision about the term is found through the about link");
  await keel.close();
});

test("consistency with memory: corrections block, exceptions and decisions become review items", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  await keel.record({
    session,
    items: [
      { kind: "correction", text: "Never say kill when meaning Keel.", stated_by: "user", avoid: ["wrongword"], use: "rightword" },
      { kind: "correction", text: "Say output, not document, unless it is an artifact.", stated_by: "user", avoid: ["document"], use: "output", unless: "the thing is a document artifact" },
      { kind: "term", text: "Name.", stated_by: "user", name: "Shaun-like", definition: "A name with a fixed spelling.", avoid: ["Sean-like"] },
      { kind: "decision", text: "Keel has exactly one tool with an action flag.", stated_by: "user", topic: "tool shape" },
    ],
  });
  const r1 = await keel.check({ session, output: text("The wrongword is here.") });
  assert.equal(r1.status, "failed");
  assert.match(r1.summary, /rightword/);
  const r2 = await keel.check({ session, output: text("Sean-like spelling.") });
  assert.match(r2.summary, /Shaun-like/);
  await keel.check({ session, output: text("ok") });
  const r3 = await keel.check({ session, output: text("This document explains the tool shape: one tool.") });
  assert.equal(r3.status, "needs-review");
  const ids = r3.review!.map((x) => x.id);
  assert.ok(ids.some((i) => i.startsWith("memory:cor_")));
  assert.ok(ids.some((i) => i.startsWith("memory:dec_")));
  const r4 = await keel.check({
    session,
    output: text("This document explains the tool shape: one tool."),
    review: r3.review!.map((x) => ({ id: x.id, verdict: "pass" as const, quote: x.id.includes("cor_") ? "This document explains" : "one tool" })),
  });
  assert.equal(r4.status, "passed");
  await keel.close();
});

test("audit: a delivered reply without a receipt is recorded", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const passed = await keel.check({ session, output: text("Checked reply.") });
  assert.equal(passed.status, "passed");
  const r = await keel.check({ session, output: text("Next."), previous_delivered: "Checked reply.  \n" });
  assert.ok(!r.findings!.some((f) => f.source === "audit"), "whitespace differences do not count");
  const r2 = await keel.check({ session, output: text("Next."), previous_delivered: "A reply that was never checked." });
  assert.ok(r2.findings!.some((f) => f.source === "audit"));
  const trace = verifyTrace(keel.db, "test-space");
  assert.equal(trace.unreceiptedDeliveries, 1);
  assert.equal(trace.receiptsWithoutPassingCheck, 0);
  await keel.close();
});

test("rate limiting refuses calls above the limit", async () => {
  const { keel } = await openKeel({ limits: { callsPerMinute: 2 } as never });
  keel.admit();
  keel.admit();
  assert.throws(() => keel.admit(), /calls a minute/);
  await keel.close();
});

test("pluggable backends: an adapter module works exactly like the built-in store", async () => {
  const home = tempHome({ graph: { backend: "module", path: resolve("examples/in-memory-graph-adapter.mjs"), options: { name: "test-adapter" } } });
  const keel = await Keel.open(home);
  assert.equal(keel.graph.name, "test-adapter");
  const session = await startSession(keel);
  const r = await keel.record({ session, items: [{ kind: "decision", text: "Use the adapter.", stated_by: "user", topic: "adapter" }] });
  assert.equal(r.status, "recorded");
  const clash = await keel.record({ session, items: [{ kind: "decision", text: "Other.", stated_by: "user", topic: "adapter" }] });
  assert.equal(clash.status, "refused");
  const ttl = await keel.exportTurtle("test-space");
  assert.match(ttl, /urn:keel:class:Decision/);
  await keel.close();
});

test("the memory export is valid RDF Turtle", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  await keel.record({ session, items: [{ kind: "claim", text: 'A "quoted" claim\nwith a newline.', stated_by: "assistant", source: "test" }] });
  const ttl = await keel.exportTurtle("test-space");
  const { Parser } = await import("n3");
  const quads = new Parser().parse(ttl);
  assert.ok(quads.length >= 5);
  await keel.close();
});

test("markdown with YAML frontmatter is parsed without treating the frontmatter as a heading", async () => {
  const { keel } = await openKeel();
  const session = await startSession(keel);
  const r = await keel.check({ session, output: mdArtifact("---\nname: x\ndescription: y\n---\n\n# Title\n\nBody.\n") });
  assert.equal(r.status, "passed");
  assert.equal(r.findings!.length, 0, JSON.stringify(r.findings));
  await keel.close();
});
