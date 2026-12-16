# Testing Keel

This document explains what Keel's test suite proves, how to run it, how to check the server independently with the MCP Inspector, and what has not yet been tested. Its purpose is to let a contributor know exactly how much confidence each part of Keel has earned.

---

## Running the tests

From the repository, install the dependencies and run the suite:

```bash
npm install
npm test
```

`npm test` builds the server first, because the server tests start the real built program, and then runs every file in the `test` folder with Node's built-in test runner.

---

## What the suite proves

The suite has three files, each covering one layer of Keel.

### The engine

The engine tests in `test/engine.test.ts` drive every action through the same engine the tool uses, and they prove the behaviours listed below:

1. Self-initialization creates the home folder, settings, key and database, and the settings contain no model setting.
2. `start` validates space names and returns the core rules and the memory.
3. Runtime verification refuses checks before a session exists.
4. Every mechanical check type finds its violations: forbidden phrases, forbidden patterns, required phrases, allowed replies, maximum length, required sections, unintroduced lists, JSON Schema, and JSON that does not parse.
5. SHACL finds a broken internal link in a markdown output, and the core rules warn about placeholders and empty sections.
6. Grounded review asks for answers, rejects a quote that is not in the output, accepts an exact quote, and fails on a "fail" verdict.
7. The repair loop escalates after the configured number of failures and recovers when an output passes.
8. Invalid rules are refused with every problem, pending rules are not enforced, approved rules are, and retirement takes effect only after the user's decision.
9. Memory validation refuses items that break the SHACL shapes and stores nothing when any item fails.
10. One active decision per topic is enforced, replacement keeps history, and replacement across kinds is refused.
11. Terms resolve through aliases, `about` links connect decisions to terms, questions become answered and cannot be answered twice, and recall follows links.
12. Corrections block repeated phrases, exceptions become review items, wrong spellings are blocked, and related decisions become review items.
13. The audit records a delivered reply without a receipt and ignores whitespace differences.
14. Rate limiting refuses calls above the limit.
15. An adapter module behaves exactly like the built-in backend.
16. The memory export parses as valid RDF Turtle.
17. Markdown with YAML frontmatter is parsed without mistaking the frontmatter for a heading.

### The server

The server tests in `test/server.test.ts` start the built server and connect with the official MCP client SDK. Each test runs twice: once in the 2026-07-28 protocol revision and once in the 2025-era handshake. Together they prove the behaviours listed below:

1. Discovery returns the instructions, exactly one tool with input and output schemas and annotations, the resources, the prompt, and the skill.
2. A user approves rules through an elicitation form. Rules are not enforced before approval and are enforced after it.
3. Rejecting the form discards the rules, and closing it leaves them pending.
4. A host that cannot show forms receives the terminal command instead.
5. Errors are tool execution errors with a next step, and the memory resources and the skill read back.
6. Over Streamable HTTP, a request without the bearer token is refused, and the same tool, including the approval form, works with it.

### Hooks and package hygiene

The tests in `test/hooks-and-package.test.ts` prove the behaviours listed below:

1. The Stop hook blocks a reply without a receipt once, then records it.
2. The PreToolUse hook gates governed files on receipts, protects Keel's home folder, and blocks the human-only commands.
3. The terminal `approve` command applies waiting rules.
4. No model SDK, sampling request or outbound API call exists in the source.
5. The skill's rule catalogue reference matches the code.
6. `server.json` and `package.json` agree, and the registry description fits its 100-character limit.
7. The example rule set is valid, and every example host configuration parses.
8. Keel checks its own documentation: every document passes the mechanical rules of the example house-style rule set.

---

## Checking with the MCP Inspector

The MCP Inspector is the official tool for testing MCP servers. Its command-line mode checks Keel independently of the test suite:

```bash
npx -y @modelcontextprotocol/inspector --cli node dist/index.js --method tools/list
npx -y @modelcontextprotocol/inspector --cli node dist/index.js --method tools/call --tool-name keel --tool-arg action=start space=demo
npx -y @modelcontextprotocol/inspector --cli node dist/index.js --method skills/list --verify
```

The last command verifies the skill against the Skills extension's conformance rules and digests. All three commands succeeded for version 0.2.0 with Inspector 2.18.0, both from the repository and from the installed npm package.

---

## What has not yet been tested

The suite does not yet cover the items below, and each is a good first contribution:

1. **The Neo4j backend against a live Neo4j server.** The adapter interface is proven through the in-memory adapter, but the Cypher queries have not run against Neo4j.
2. **Each host application.** The server is tested with the official client SDK and the Inspector, not inside Claude Code, Claude Desktop, VS Code or Cursor. How each host presents instructions, forms and skills to its model depends on the host.
3. **The Claude Code hooks inside Claude Code.** The hooks' decisions are tested directly with the documented inputs, not through a running Claude Code session.
4. **Windows and macOS.** The suite has run on Linux only.

---

## Conclusion

The engine, the protocol surface in both eras, the HTTP transport, the hooks' decisions and the package's hygiene are all covered by automated tests against the real built program. What remains untested is integration with specific external systems, and the list above names each such gap so that confidence is never overstated.
