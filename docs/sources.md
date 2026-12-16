# Sources

This document lists the specifications and documentation Keel's design relies on. Each source was read while Keel was designed and built. For each one, the entry gives its publisher, its title, its address, and the part of Keel it informed. The references follow the IEEE style, numbered in the order the topics appear in the architecture.

---

## Model Context Protocol

These sources define the protocol Keel implements: its participants, transports and discovery, its tools, resources and prompts, elicitation, the deprecation of sampling, and the Skills extension.

[1] Model Context Protocol, "Architecture overview," protocol revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture. Informed: participants, the two layers, statelessness, discovery, primitives, and the deprecation of sampling and roots.

[2] Model Context Protocol, "Understanding MCP servers," protocol revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/docs/2026-07-28/learn/server-concepts. Informed: tools, resources and prompts, and who controls each.

[3] Model Context Protocol, "Understanding MCP clients," protocol revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/docs/2026-07-28/learn/client-concepts. Informed: elicitation through the multi round-trip pattern, the form and URL modes, and the deprecations.

[4] Model Context Protocol, "Tools," specification, revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/specification/2026-07-28/server/tools. Informed: tool definitions, output schemas, structured content, annotations, tool execution errors, stateful tools through explicit handles, and the security requirements (validating inputs, rate limiting, sanitizing outputs).

[5] Model Context Protocol, "Discovery," specification, revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/specification/2026-07-28/server/discover. Informed: the `instructions` field for standing guidance to the model.

[6] Model Context Protocol, "Skills," extension documentation. [Online]. Available: https://modelcontextprotocol.io/extensions/skills/overview. Informed: serving the skill with manifests, digests and `resources/read`.

[7] Model Context Protocol, "Extension Support Matrix." [Online]. Available: https://modelcontextprotocol.io/extensions/client-matrix. Informed: which hosts support the Skills extension, and therefore the decision to ship the skill for manual installation as well.

[8] Model Context Protocol, "Build with Agent Skills," protocol revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/docs/2026-07-28/develop/build-with-agent-skills. Informed: deployment paths, including local stdio and MCPB bundles.

[9] Model Context Protocol, "Connect to local MCP servers," protocol revision 2026-07-28. [Online]. Available: https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers. Informed: the Claude Desktop configuration, log locations and troubleshooting.

[10] Model Context Protocol, "Documentation index (llms.txt)." [Online]. Available: https://modelcontextprotocol.io/llms.txt. Informed: the map of the documentation used for this research.

---

## MCP Registry

These sources define how Keel is listed in the public catalogue of MCP servers.

[11] Model Context Protocol, "Quickstart: Publish an MCP Server to the MCP Registry." [Online]. Available: https://modelcontextprotocol.io/registry/quickstart. Informed: `mcpName`, `server.json`, the 100-character description limit, the `mcp-publisher` commands and namespace verification.

[12] Model Context Protocol, "MCP Registry Supported Package Types." [Online]. Available: https://modelcontextprotocol.io/registry/package-types. Informed: npm ownership verification and MCPB packages.

---

## MCP TypeScript SDK

This source documents the library Keel is built on.

[13] Model Context Protocol, "Tools," TypeScript SDK version 2 documentation. [Online]. Available: https://ts.sdk.modelcontextprotocol.io/v2/servers/tools. Informed: `registerTool` with input and output schemas and annotations. The remaining SDK details (`serveStdio`, `createMcpHandler`, `inputRequired`, `acceptedContent`, `loadSkills`) were taken from the type declarations published in the `@modelcontextprotocol/server` package, version 2.5.0, and `@modelcontextprotocol/node`, version 2.1.2.

---

## Hosts

These sources document how particular hosts connect to MCP servers and extend them.

[14] Anthropic, "MCP," Claude Code documentation. [Online]. Available: https://code.claude.com/docs/en/mcp.md. Informed: `claude mcp add`, its scopes, `.mcp.json`, and elicitation support.

[15] Anthropic, "Hooks," Claude Code reference documentation. [Online]. Available: https://code.claude.com/docs/en/hooks.md. Informed: the Stop hook's `last_assistant_message` input and blocking output, and the PreToolUse deny output.

[16] Anthropic, "Skills," Claude Code documentation. [Online]. Available: https://code.claude.com/docs/en/skills. Informed: the personal and project skill locations.

[17] Microsoft, "MCP configuration reference," Visual Studio Code documentation. [Online]. Available: https://code.visualstudio.com/docs/copilot/reference/mcp-configuration. Informed: the `.vscode/mcp.json` format for stdio and HTTP servers.

[18] OpenAI, "ChatGPT Developer mode," OpenAI API documentation. [Online]. Available: https://developers.openai.com/api/docs/guides/developer-mode.md. Informed: ChatGPT's support for remote servers only, and its authentication options.

The Cursor configuration format (`mcpServers` in `.cursor/mcp.json` or `~/.cursor/mcp.json`) was confirmed from several consistent search results. Cursor's own documentation address redirected to another site when it was fetched, so it is not listed here as a verified source.

---

## Standards

These sources define the standards behind Keel's symbolic checks.

[19] W3C, "Shapes Constraint Language (SHACL)," W3C Recommendation, 20 July 2017. [Online]. Available: https://www.w3.org/TR/shacl/. Informed: the memory and output-structure shapes, and the distinction between SHACL Core (used by Keel) and SHACL-SPARQL (not used).

[20] JSON Schema, "Specification," current version 2020-12. [Online]. Available: https://json-schema.org/specification. Informed: the rule schema, the parameter schemas and the `json-schema` check type.

---

## Conclusion

Every protocol behaviour in Keel traces to the MCP sources above, every host configuration to its host's documentation, and every symbolic check to a published standard. Where a source could not be verified, this document says so instead of listing it.
