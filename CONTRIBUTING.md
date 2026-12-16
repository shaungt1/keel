# Contributing to Keel

Keel is open source under the MIT License, and contributions are welcome. This guide explains how the repository is laid out, the principles every change must respect, how to make and test a change, and where help is most needed.

---

## The principles a change must respect

Keel's design rests on a few commitments. A change that breaks one of them changes what Keel is, so it needs discussion before code:

1. **Keel never calls a language model.** All language work is done by the model in the user's conversation. The test suite fails if a model SDK, a sampling request or an outbound API call appears in the source.
2. **One tool.** New capabilities become actions or operations of the `keel` tool, not new tools.
3. **The user decides the rules.** No argument the model writes may approve, reject or retire a rule. Decisions come only from a form the user answers or a terminal the user runs.
4. **Validate before storing.** Nothing enters the ledger or the knowledge graph without passing its schema or shapes.
5. **Every finding states the fix.** A check that reports a problem must say where it is and how to fix it.
6. **Honest limits.** Documentation states what Keel cannot enforce and what has not been tested.

---

## How the repository is laid out

The repository's top-level folders and files divide as follows:

1. `src/index.ts`: the entry point. With no arguments it runs the stdio server, and with a subcommand it runs the terminal commands in `src/cli.ts`.
2. `src/server.ts`: the MCP surface, meaning the instructions, the tool, the resources, the prompt, the skill and the approval form.
3. `src/http.ts`: the optional Streamable HTTP transport.
4. `src/instructions.ts` and `src/tool/schema.ts`: the texts and schemas the model reads.
5. `src/keel.ts`: the engine behind every action.
6. `src/core/`: settings and self-initialization, the ledger, shared types and helpers.
7. `src/methods/`: one folder per neuro-symbolic method (rules, schema, extraction, graph, lifecycle, review, repair, shield). Each file begins with a banner explaining its method.
8. `src/hooks/`: the Claude Code hooks.
9. `skills/keel/`: the skill served to hosts.
10. `docs/`: the documentation.
11. `examples/`: host configurations, an example rule set and the in-memory graph adapter.
12. `test/`: the test suite.

---

## Making a change

The workflow for a change is the same each time:

1. Install dependencies with `npm install`.
2. Make the change, with a comment explaining any new mechanism, in the same style as the existing banners.
3. Add or update tests. A new check type needs a test that finds its violation and one that passes. A new action needs a server test in both protocol eras.
4. If you added or changed a check type, run `npm run catalogue` to regenerate the skill's catalogue reference.
5. Run `npm test`.
6. Update the documentation the change affects, and `CHANGELOG.md`.

---

## Where help is most needed

The open items below are where contributions would help most:

1. **Testing the Neo4j backend** against a live Neo4j server, and reporting or fixing what fails.
2. **Adapters for other graph systems**, starting from `examples/in-memory-graph-adapter.mjs`.
3. **Host reports**: how Claude Code, Claude Desktop, VS Code, Cursor and other hosts present Keel's instructions, approval form and skill to their models.
4. **New check types** that cover common user rules mechanically, so fewer rules need review.
5. **Windows testing.**
6. **An authenticating proxy pattern** that would let hosts such as ChatGPT, which require OAuth or no authentication, reach Keel's HTTP mode safely.
7. **MCPB bundles** for each operating system.

---

## Conclusion

Keel stays useful by staying small and exact. A contribution that keeps the model doing the language work, keeps Keel doing the checking and remembering, and keeps the user in charge of the rules will fit.
