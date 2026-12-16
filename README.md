<p align="center">
  <img src="design/keel-ai-logo-2.jpeg" alt="Keel AI" width="520" />
</p>

<p align="center">
  <b>Rules your AI actually follows.</b>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg" /></a>
  <img alt="Version 0.2.0" src="https://img.shields.io/badge/version-0.2.0-informational.svg" />
  <img alt="Node 22 or newer" src="https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg" />
  <a href="https://modelcontextprotocol.io"><img alt="MCP server" src="https://img.shields.io/badge/MCP-server-8A2BE2.svg" /></a>
</p>

<p align="center">
  <a href="#at-a-glance">At a glance</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works-the-tool-loop">How it works</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

# Keel

**Neuro-symbolic guardrails for everyday AI chat.** Keel is an open-source [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that checks what an AI assistant is about to say or deliver against rules the user approved and against a knowledge graph of what the conversation has already settled. The assistant writes; Keel verifies with deterministic code, JSON Schemas and SHACL-validated graphs. Keel never calls a language model of its own.

A keel is the spine along the bottom of a boat that keeps it upright and on course. Keel does the same job for an AI conversation. It keeps the assistant from drifting away from the user's rules and from repeating mistakes the user already corrected.

---

## At a glance

AI models drift from the rules they are given, assume instead of asking, lose context and repeat mistakes already corrected. Keel turns your rules into checks that run in code on every output, instead of hints in a prompt that the model may or may not follow.

```
 You ── "rule" ──▶ AI model ── proposes ──▶ ┌──────────────────────────┐
                      ▲                     │     KEEL (MCP server)    │
                      │                     │                          │
                      │                     │  Rules ───▶ Schemas      │
                      │                     │  Memory ──▶ Graph (SHACL)│
                      │                     └────────────┬─────────────┘
                      │                                  │
 You ◀── approve ─────┼──────────────────────────────────┘  (only you can
                      │                                      turn rules on)
                      │
   draft output ──────┴──▶ keel check ──┬── passed ──▶ receipt ──▶ delivered
                                        ├── failed ──▶ exact fix ──▶ revise ─┐
                                        ├── review ──▶ quote proof ──────────┤
                                        └── stuck  ──▶ ask the user          │
                                              ▲                              │
                                              └──────────────────────────────┘
```

---

## What Keel does

An AI assistant produces two kinds of output: text replies in the chat, and artifacts such as documents, code, slides, diagrams, data files and web pages. Keel gives the assistant one MCP tool, named `keel`, and the assistant calls it in five situations:

1. **Before replying**, it recalls what the user already decided, corrected or defined, so the user does not have to repeat themselves.
2. **Before delivering any output**, it submits the exact draft. Keel checks it against the approved rules and against the conversation memory, then answers with one of four results: passed (with a receipt), a list of problems with the exact fix for each, review questions the assistant must answer by quoting its own output, or an instruction to stop and ask the user.
3. **When the user corrects or decides something**, it records that in the conversation knowledge graph. Keel validates every item before storing it.
4. **When the user states a rule**, it turns the rule into a formal check and proposes it. The rule is enforced only after the user approves it in a form shown by the host app, or with a terminal command.
5. **Every turn** produces an audit trail of what was checked and what was delivered without a check.

Everything Keel stores (rules, memory, receipts) lives in one folder on the user's computer, which Keel creates by itself on first start.

---

## How it works: the tool loop

Keel is an ordinary MCP tool, in the same way a weather tool is. The host app (Claude Code, Claude Desktop, VS Code, Cursor or another MCP client) starts Keel and lists its tool for the model. When the model calls the tool, the host runs the call, adds the result to the conversation and calls the model again. The diagram below traces one reply through that loop.

<p align="center">
  <img src="design/keel-sequence-dia.png" alt="Sequence diagram: the user, the host app, the AI model and Keel exchange a message, a recall, a failed check, a revised check that passes with a receipt, and the final reply" width="760" />
</p>

<details>
<summary>Same diagram as Mermaid source (editable, renders on GitHub)</summary>

```mermaid
sequenceDiagram
    actor User
    participant Host as Host app (MCP client)
    participant Model as AI model in the conversation
    participant Keel as Keel MCP server

    Note over Host,Keel: When the host starts: it launches Keel and reads its instructions and its one tool
    User->>Host: message
    Host->>Model: conversation + tool list + Keel's instructions
    Model->>Host: tool call keel {action: "recall", query}
    Host->>Keel: tools/call
    Keel-->>Host: matching corrections, decisions, terms
    Host->>Model: result added to the conversation
    Model->>Host: tool call keel {action: "check", output: draft}
    Host->>Keel: tools/call
    Keel-->>Host: failed: each problem, where it is, and the fix
    Host->>Model: result added (a tool execution error)
    Model->>Host: tool call keel {action: "check", output: revised draft}
    Host->>Keel: tools/call
    Keel-->>Host: passed, receipt keel-3f…
    Host->>Model: result added
    Model->>Host: final reply, exactly the passed draft
    Host->>User: reply
```

</details>

The diagram shows that the same model drafts, reads Keel's findings, and revises. The symbolic side (rules, schemas, graph constraints, quote verification, receipts) is Keel's code, and the neural side (writing, translating a user's wish into a rule, answering review questions) is the model the user is already talking to. That division is what makes Keel neuro-symbolic without a second model.

The second diagram follows a single `check` call through Keel's eight methods.

```mermaid
flowchart LR
    D[Draft output] --> S[Schema validation\nformat and JSON Schema rules]
    S --> X[Rule-based extraction\nphrases, patterns, length, sections, lists]
    X --> G[Knowledge graph\nSHACL on output structure\nconsistency with memory]
    G --> R{Review items?}
    R -- unanswered --> NR[needs-review:\nanswer with exact quotes]
    R -- answered --> V[Grounded review\nquotes verified in the output]
    V --> E{Errors?}
    E -- yes --> F[failed: findings with fixes\nrepair loop, escalate after N]
    E -- no --> P[passed: HMAC receipt]
    P --> A[Audit and runtime verification\nevent trace, unreceipted deliveries]
```

Each box in the second diagram is one of the methods named in the table further down this page, and the path ends in exactly one of the four results the assistant can receive.

---

## Quick start

Keel needs Node.js 22 or newer. The npm package is `@shaungt1/keel-ai`, and running `keel-ai` with no arguments starts the MCP server on stdio. The snippets below register it with common hosts; each uses `npx`, which downloads and runs the package.

**Claude Code** (from a terminal in your project):

```bash
claude mcp add --transport stdio keel -- npx -y @shaungt1/keel-ai
```

**Claude Desktop** (Settings, Developer, Edit Config; the file is `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "keel": { "command": "npx", "args": ["-y", "@shaungt1/keel-ai"] }
  }
}
```

**VS Code** (`.vscode/mcp.json` in your workspace):

```json
{
  "servers": {
    "keel": { "type": "stdio", "command": "npx", "args": ["-y", "@shaungt1/keel-ai"] }
  }
}
```

**Cursor** (`.cursor/mcp.json` in your project, or `~/.cursor/mcp.json` for every project):

```json
{
  "mcpServers": {
    "keel": { "command": "npx", "args": ["-y", "@shaungt1/keel-ai"] }
  }
}
```

**Hosts that connect by URL** can use Keel's Streamable HTTP mode. Run `npx -y @shaungt1/keel-ai http` and point the host at `http://127.0.0.1:8787/mcp`, sending the header `Authorization: Bearer <token>`, where the token is in the file `http-token` in Keel's home folder.

Once Keel is connected, start the prompt `keel_setup` from your host's prompt or command menu where it offers one, or simply ask the assistant to set Keel up for your project. Installation, every setting, the Claude Code hooks and troubleshooting are covered in the document **Installing and Configuring Keel** (`docs/installation.md`).

---

## The eight neuro-symbolic methods

Neuro-symbolic AI combines a neural component, here the language model in the conversation, with symbolic components: explicit rules, schemas, logic and graphs that a program checks exactly. Keel implements the eight methods below, and each one is labelled in the source code where it lives.

| Method | What it does in Keel |
| --- | --- |
| Declarative rule base | Rules are data drawn from a fixed catalogue of check types; the model translates the user's wishes into rules, and the user approves them |
| Schema validation | JSON Schema for every rule, for JSON outputs, and for the tool's own input and output |
| Rule-based information extraction | Deterministic checks for phrases, patterns, length, exact replies, sections, empty sections and unintroduced lists or tables |
| Knowledge graph constraint validation | The conversation memory and the structure of markdown outputs are RDF graphs checked with SHACL, plus constraints SHACL Core cannot express |
| Runtime verification with a finite-state machine | Each session follows a state machine; the event trace is verified for receipts without passing checks and for unchecked deliveries |
| Grounded review | Questions that need judgement go back to the same model, and every "pass" must quote the output exactly; Keel verifies the quote |
| Verifier-in-the-loop repair | Failures return as MCP tool execution errors listing each problem and its fix; repeated failure escalates to the user |
| Shielding | HMAC receipts, a next-turn audit, Claude Code hooks, and approval of rules only by the user |

The table summarizes each method in one line; the document **The Eight Neuro-Symbolic Methods in Keel** explains each one in full, with its limits.

---

## Documentation

The `docs` folder explains Keel completely, for users and for contributors. Each document stands on its own.

1. **Keel Architecture** (`docs/architecture.md`): how MCP works, and every part of Keel and how the parts fit together.
2. **Keel Lifecycle: Every Step Mapped** (`docs/lifecycle.md`): every step from installation to a delivered, receipted reply, with diagrams.
3. **The Eight Neuro-Symbolic Methods in Keel** (`docs/neuro-symbolic-methods.md`): each method, where it lives in the code and what it cannot do.
4. **The Conversation Knowledge Graph** (`docs/knowledge-graph.md`): the tenets, the memory model, SHACL shapes, recall, and the storage backends (built-in, Neo4j, or your own adapter).
5. **Rules, Rule Sets and Approval** (`docs/rules.md`): the rule catalogue, rule sets, and the approval life cycle.
6. **The Keel Tool Reference** (`docs/tool-reference.md`): every action, field and result of the `keel` tool, the resources, the prompt, the skill, and where the text the model reads is kept.
7. **Installing and Configuring Keel** (`docs/installation.md`): setup for each host, settings, hooks, Neo4j, HTTP mode and troubleshooting.
8. **Design Decisions** (`docs/decisions.md`): every design decision, what it does, why, and what it replaced.
9. **Testing Keel** (`docs/testing.md`): what the test suite proves, how to run it, and what is not yet tested.
10. **Publishing Keel** (`docs/publishing.md`): releasing the npm package and listing Keel in the MCP Registry.
11. **Sources** (`docs/sources.md`): every specification and document Keel's design relies on.

Contributors should start with **Contributing to Keel** (`CONTRIBUTING.md`).

---

## Contributing

Keel is open source and welcomes contributors. Read [CONTRIBUTING.md](CONTRIBUTING.md), then open an issue or a pull request. Good places to start are the rule catalogue (`src/methods/rules/catalogue.ts`), the extraction checks (`src/methods/extraction/checks.ts`) and the tests in `test/`.

### Directions we want to explore

These are research ideas, not shipped features:

1. Small decision models (for example Fastino) to help Keel make decisions.
2. Small internal knowledge graphs that carry context between sessions.
3. Hardening for browser chat models and local models, beyond coding agents.

---

## Status and limits

Keel is at version 0.2.0. Its test suite runs the real server over stdio and over HTTP, in both the current MCP protocol revision (2026-07-28) and the 2025-era handshake, and the MCP Inspector verifies its tool list and its skill. The following limits are known and documented:

1. In chat apps without hooks, Keel cannot stop text from reaching the user. There, enforcement is the receipt plus the audit trail. Claude Code's hooks add a real gate for governed files and make every turn end with a checked reply.
2. The Neo4j backend is written against the official driver but has not yet been tested against a live Neo4j server. The built-in backend and the adapter interface are tested.
3. ChatGPT connects only to remote MCP servers using OAuth or no authentication. Keel's HTTP mode requires a bearer token, so ChatGPT needs an authenticating proxy in front of Keel, which this project does not provide.
4. Grounded review verifies that a quoted passage exists in the output. Whether that passage really satisfies the question is still the model's judgement, made visible by the quote.

---

## License

Keel is released under the MIT License; see `LICENSE`.
