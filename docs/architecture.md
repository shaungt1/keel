# Keel Architecture

Keel is a Model Context Protocol server that holds an AI assistant to rules its user approved and to the facts its conversations have already settled. It does so without calling any language model of its own. This document argues that the right shape for such a guardrail is a single MCP tool that the conversation's own model calls, backed by deterministic checks and a validated knowledge graph. It first explains the protocol Keel is built on, then describes each part of Keel, and closes with the boundaries of what this architecture can enforce.

---

## The problem Keel solves

People who work with an AI assistant over many conversations meet two recurring failures. The first is drift: the assistant gradually stops following the instructions it was given, such as a required format, a phrase to avoid, or a way of answering a yes-or-no question. The second is forgetting: the user corrects a term, settles a decision or defines a name, and a later conversation repeats the old mistake, so the user has to say the same thing again.

Prompt instructions alone do not solve either failure, because a language model follows instructions probabilistically and has no memory between conversations. A second model acting as a judge adds cost and a new source of error, and it means sending the conversation somewhere else. Keel takes a third path. The model in the conversation keeps doing all of the writing and judgement, and a program checks that work against explicit rules and explicit memory, exactly and every time.

---

## Background: how the Model Context Protocol works

The Model Context Protocol (MCP) is an open standard for connecting AI applications to tools and data. Keel is an MCP server, so its design follows the protocol's roles and message types. This section introduces those roles and messages, because every later part of the architecture rests on them.

### Participants

MCP has three participants, and it helps to keep their roles distinct:

1. The **host** is the AI application the person uses, such as Claude Code, Claude Desktop, VS Code or Cursor.
2. A **client** is the connector the host creates for each server it connects to. One client holds one connection.
3. A **server** is a program that offers capabilities to clients. Keel is a server.

In practice, a person installs Keel once and every MCP-capable host they use can then reach it.

### Transports

MCP messages are JSON-RPC 2.0, a standard text format for requests, responses and notifications. They travel over one of two transports. With **stdio**, the host starts the server as a program on the same computer and exchanges messages through the program's standard input and output. With **Streamable HTTP**, the server listens at a URL and the host sends HTTP requests. Keel supports both: stdio by default, and HTTP through the command `keel-ai http`.

### Protocol versions

The current protocol revision, dated 2026-07-28, is stateless: every request carries the protocol version and the client's capabilities, and a server must not rely on remembering earlier requests on a connection. Older hosts use the 2025-era handshake, in which a connection opens with an `initialize` request. Keel is built on version 2 of the official TypeScript SDK, whose `serveStdio` and `createMcpHandler` entry points serve both eras from the same server definition. The test suite exercises both eras.

### Discovery and instructions

A client can ask a server to describe itself with the `server/discover` request. The answer lists the protocol versions the server supports, its capabilities, its name and version, and an optional `instructions` field that carries plain-language guidance for the model on how to use the server. Keel puts its standing instructions there. Hosts that pass these instructions to their model therefore tell the model, before any tool is called, that every output must be checked.

### What a server can offer

Servers offer three kinds of capability, and each has a different controller:

1. **Tools** are actions the model decides to call. Each tool has a name, a description, an input schema that defines exactly which arguments are accepted, an optional output schema that defines the shape of the structured result, and optional behaviour hints called annotations.
2. **Resources** are read-only data identified by URIs, which the host application can show to the user or add to the conversation.
3. **Prompts** are templates the user starts deliberately, often from a menu or as a slash command.

Keel offers one tool, a set of resources and one prompt. It also serves a skill through the official Skills extension, which delivers skill files as resources.

### How a tool call flows

The host sends the conversation and the list of tools to the model. When the model replies with a tool call, the host sends `tools/call` to the server, appends the result to the conversation and calls the model again. The loop ends when the model replies without a tool call. A tool reports failures in two ways. A **protocol error** means the request itself was malformed. A **tool execution error** is a normal result marked `isError: true` whose content explains what went wrong, and the specification says hosts should give these to the model so it can correct itself. Keel's repair loop is built on tool execution errors.

### Asking the user

Elicitation lets a server pause a tool call and ask the person a question through the host, either as a small form or as a link to open. In the 2026-07-28 revision, the server answers the tool call with an "input required" result that carries the form. The host shows the form, collects the answer and repeats the tool call with the answer attached. The answer comes from the person, not from the model. Keel uses elicitation for the one decision only the user may make: turning rules on or off.

### What the protocol retired

Sampling, in which a server asks the host's model to generate text, is deprecated in the 2026-07-28 revision, and the specification directs new servers to call model providers directly instead. Keel does neither. It needs no generation of its own, because the model that writes the output is also the model that revises it.

---

## Keel's parts

Keel is one program, published as the npm package `@shaungt1/keel-ai`, with the parts described below. Every part runs on the user's computer, except that the optional Neo4j backend runs wherever the user operates their Neo4j database.

### The server

The server is the program a host starts. It opens Keel's engine once and gives the MCP SDK a factory that builds the server's surface for each connection: the instructions, the tool, the resources, the prompt and the skill. On stdio it is served with `serveStdio`. On HTTP it is served with `createMcpHandler` behind a small Node.js HTTP listener that requires a bearer token and, on a loopback address, a loopback `Host` header.

### The single tool

Keel exposes exactly one tool, `keel`, and an `action` field selects what it does. The actions are `start`, `check`, `record`, `recall`, `rules` and `status`. One tool keeps the model's choice simple: it never has to pick between similar tools, and the tool's description can describe the whole procedure in one place. The input schema lists every field with a description, and the output schema fixes the shape of every answer: an action, a success flag, a status word, a summary, the next step the model must take, and optionally a session, a receipt, findings, review items and data. Annotations mark the tool as not read-only, not destructive and closed-world, because Keel writes only to its own storage and touches nothing outside it.

### The engine

The engine holds the logic behind every action. It owns the ledger, the knowledge graph backend, the signing key and the rate limiter, and it never calls a model. Each action returns a result object that the server turns into an MCP tool result containing plain text for the model and the same data as structured content.

### The ledger

The ledger is a SQLite database file in Keel's home folder. It holds what must be trustworthy whatever graph backend is chosen: spaces, sessions and their state, rules and their approval status, every check and its findings, receipts, and the event trace. A **space** is a named project or topic, such as `keel-project`, whose rules and memory are shared by every conversation that uses the name. A **session** is one conversation's use of a space; `start` creates it and every other action names it.

### The conversation knowledge graph

Each space has a graph of memory items: corrections, decisions, terms, open questions and claims, linked by relationships such as "replaces" and "answers". The engine validates every new item, together with the whole existing graph, against SHACL shapes before storing anything. The graph is stored by a backend chosen in the settings: the built-in backend (tables in the ledger's file), Neo4j, or an adapter module for any other graph system. Validation runs inside Keel on an export of the graph, so every backend is held to the same constraints. The document **The Conversation Knowledge Graph** covers this part in full.

### The rule base

Rules are declarations drawn from a fixed catalogue of check types, such as forbidden phrases, allowed replies, maximum length, required sections, JSON Schema validity and review questions. Rules belong to rule sets. Every space uses the built-in `core` set and a set named after the space, and it can use other sets. A rule proposed by the model is stored as pending and enforced only after the user approves it. The document **Rules, Rule Sets and Approval** covers this part in full.

### The checks

A `check` call runs the output through every applicable method in a fixed order: format parsing and JSON Schema, the mechanical extraction rules, the SHACL check of a markdown output's internal links, the consistency of the output with the space's memory, and grounded review. The result is passed, needs-review, failed or escalated.

### Receipts, audit and hooks

When an output passes, Keel issues a receipt: an HMAC, which is a keyed hash, computed with the secret key in Keel's home folder over the session and the normalized content. On the next check the model passes the reply it actually delivered, and Keel records an "unreceipted delivery" if no receipt matches. In Claude Code, two hooks turn receipts into gates. The Stop hook makes the assistant check a final reply that has no receipt, and the PreToolUse hook blocks writing governed files without a receipt for their exact content. The same PreToolUse hook also protects Keel's home folder and the human-only terminal commands.

### Resources, prompt and skill

Keel publishes read-only resources so that hosts and people can inspect its state:

1. `keel://status`: storage, graph health and the audit summary.
2. `keel://rules/catalogue`: the rule catalogue.
3. `keel://shapes/memory`: the SHACL shapes for memory.
4. `keel://spaces/{space}/memory.ttl` and `keel://spaces/{space}/memory.json`: each space's memory, as RDF Turtle and as JSON.
5. `keel://spaces/{space}/rules`: every rule a space uses, with its status.

Alongside these resources, the prompt `keel_setup` starts a guided setup conversation. The skill (`skills/keel/SKILL.md` with three reference files) is the full usage guide for the model. It is served over the Skills extension for hosts that support that extension, and it ships in the package so it can be installed by hand elsewhere.

### The terminal commands

The `keel-ai` command with a subcommand is the user's side of Keel. It covers initializing, checking health, listing spaces and rules, approving, rejecting and retiring rules, dropping a rule set from a space, printing memory, printing the Claude Code hook settings, and running the HTTP server.

### Self-initialization

On first start Keel creates its home folder (the environment variable `KEEL_HOME`, by default `.keel` in the user's home folder). Inside it Keel writes `settings.json` with defaults, a random 32-byte signing key, the ledger database, the built-in graph tables and the core rule set. No setup command is required. The settings file contains no model, provider or API-key setting, because Keel has no use for one.

---

## How the parts fit together

The model reaches the engine only through the tool, and the engine reaches storage only through the ledger and the graph backend interface. The user reaches Keel through approval forms, resources and terminal commands. The trust boundaries follow from this arrangement, and they are what the architecture argues for. Content the model controls (outputs, memory items, proposed rules) is always validated before it has any effect. Decisions that remove or add protection (approving, rejecting or retiring rules) can only come from the user, through a form the host shows or a terminal the user runs. A model cannot pass a check by asserting that it passed, because every pass requires the checks to run, and every review pass requires a quote that Keel finds in the output.

---

## The boundary of enforcement

A fair objection to this architecture is that the model can simply ignore the tool. This is true in any host that gives the model the final word on what reaches the user, and Keel does not pretend otherwise. What Keel adds in those hosts is evidence: each delivered reply either has a receipt or is recorded as unchecked, and the audit appears in `status` and in the session briefing. Where the host offers enforcement points, Keel uses them. Claude Code's Stop hook ensures every turn ends with a checked reply, and its PreToolUse hook prevents unchecked content from being written to governed files. The design therefore enforces as strongly as each host allows and records everything it cannot enforce.

A second objection is that Keel's review relies on the same model that wrote the output. Keel's answer is grounding rather than trust. A review pass must cite the exact passage, which Keel verifies, so the judgement becomes inspectable and cannot rest on assertion alone. It remains a judgement, and the document **The Eight Neuro-Symbolic Methods in Keel** states that limit plainly.

---

## Conclusion

Keel is built on the observation that a guardrail for conversational AI does not need a second AI. The model in the conversation already has every capability required to write, translate wishes into rules and answer review questions. What it lacks is exactness and memory, and a program can supply both: a declarative rule base, schemas, a SHACL-validated knowledge graph, runtime verification and receipts. MCP is the natural carrier for that program, because one tool, described once, reaches every host that speaks the protocol.
