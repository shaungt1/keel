# Changelog

This file records each release of Keel, newest first.

---

## 0.2.2

This release changes the npm package to the scoped name `@shaungt1/keel-ai` after npm rejected the unscoped name as too similar to an existing package. The MCP Registry identity remains `io.github.shaungt1/keel`, and the command-line program remains `keel-ai`.

---

## 0.2.1

This release adds the verified publication pipeline described below.

1. Add tested GitHub Actions CI for the minimum and release Node.js versions.
2. Add an OIDC release workflow for npm, the MCP Registry and GitHub Releases.
3. Validate tag, package, Registry and changelog versions before publishing.
4. Verify the signed `mcp-publisher` release before execution.
5. Make release reruns idempotent and normalize repository line endings for clean Windows checkouts.
6. Declare Node.js 22 as the minimum supported runtime, matching the native database dependency.

---

## 0.2.0

This release rebuilt Keel as a neuro-symbolic MCP server for everyday chat. The changes are listed below, and the reasons for each are in `docs/decisions.md`.

1. One tool, `keel`, with the actions start, check, record, recall, rules and status, replacing ten document-centred tools.
2. Outputs are text replies and artifacts of any format, replacing structured documents.
3. A conversation knowledge graph of corrections, decisions, terms, questions and claims, validated with SHACL, with built-in, Neo4j and adapter backends.
4. No outside model calls. Review is grounded review by the conversation's own model, and rule drafting is done by that model, replacing the outside judge and the outside rule compiler.
5. Rule approval by the user through an MCP elicitation form, with a terminal fallback.
6. Version 2 of the MCP TypeScript SDK, serving the 2026-07-28 protocol revision and 2025-era hosts.
7. Server instructions, a skill served over the Skills extension, and the `keel_setup` prompt.
8. Self-initialization of the home folder, settings, key, database and graph.
9. Receipts, a next-turn audit, and Claude Code Stop and PreToolUse hooks.
10. Optional Streamable HTTP transport with a bearer token.
11. Rate limiting.
12. MIT License, the npm name `@shaungt1/keel-ai`, and a registry listing in `server.json`.
