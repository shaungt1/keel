# Design Decisions

This document records every significant design decision behind Keel. For each decision it states what the decision is, what it does in the system, why it was made, and what it replaced. Several decisions reversed an earlier design. Keeping the replaced design visible explains why the code looks the way it does, and it gives future contributors the reasoning they need before changing it.

---

## 1. Keel is an MCP tool, not a separate application

**Decision.** Keel is an MCP server whose capabilities the model in the user's conversation calls as a tool, in the same way it calls a weather or search tool.

**What it does.** Keel runs wherever the host starts it, and its results return into the same conversation through the host's ordinary tool loop. It works in any host that speaks MCP.

**Why.** The guardrail must act where the work happens, inside the conversation, and MCP is the standard way to add capabilities to AI applications across vendors.

**What it replaced.** An earlier framing treated Keel as a document pipeline that the assistant fed documents into and that delivered finished files.

---

## 2. No language model is ever called outside the conversation

**Decision.** Keel never calls a language model. Every task that needs language understanding is done by the model the user is already talking to.

**What it does.** Review questions, the translation of wishes into rules, and repairs all go back to the conversation's model. Keel only validates, stores, scores, signs and records. There is no model, provider or API-key setting, and the test suite fails if a model SDK or a sampling request appears in the code.

**Why.** A second model adds cost, adds a new source of error, needs keys, and sends the conversation somewhere else. MCP itself has deprecated sampling, its mechanism for a server to request generation from the host's model, in the 2026-07-28 revision.

**What it replaced.** The earlier build shipped an "LLM-as-a-judge" step and a rule-compiling step. Both called an outside model provider by default, and both were removed.

---

## 3. One tool with an action flag

**Decision.** Keel exposes exactly one tool, `keel`, whose `action` field selects `start`, `check`, `record`, `recall`, `rules` or `status`.

**What it does.** The model learns one tool, described once, with one procedure. Every answer has the same structured shape, including the exact next step.

**Why.** One tool that acts as a suite keeps the model's choice simple and keeps the whole procedure in one description, instead of scattering it across many similar tools.

**What it replaced.** Ten separate tools built around opening, validating, reviewing and delivering documents.

---

## 4. Outputs are text replies and artifacts of any modality

**Decision.** Keel checks *outputs*: what the model is about to say in the chat (`kind: "text"`) or deliver as a separate piece of work (`kind: "artifact"`), in any format.

**What it does.** The same check applies to a one-word chat reply, a markdown report, a JSON file or an SVG drawing. Formats and tags let rules target situations.

**Why.** Most of what a user experiences in chat is text replies, not documents. A guardrail that only sees documents misses most of the conversation.

**What it replaced.** A model in which every output was a structured "document" with sections, fields and records.

---

## 5. The conversation knowledge graph is the core of memory

**Decision.** Each space keeps a knowledge graph of corrections, decisions, terms, open questions and claims, linked by replaces, answers, corrects and about.

**What it does.** The graph lets recall find what was settled, so the user stops repeating themselves. It also lets checks block outputs that repeat corrected mistakes and raise related decisions for review.

**Why.** The most costly failure in long-running work with an assistant is having to say the same thing again. A graph keeps the connections between settled facts, and validation keeps the facts trustworthy.

**What it replaced.** A graph of a single document's sections, which held nothing across conversations.

---

## 6. Built-in storage, Neo4j, or any graph system

**Decision.** The graph is stored by a backend chosen in settings: built-in SQLite tables, Neo4j, or an adapter module for any other system. Validation runs inside Keel on an export from the backend.

**What it does.** Users start with zero setup and can move to Neo4j or another graph system without any change in behaviour, because every backend is held to the same SHACL shapes.

**Why.** Users need a graph that works immediately, and the freedom to use the graph systems they already run.

**What it replaced.** A design that ran the document graph through SQLite, SHACL and Neo4j as three alternative checkers with different capabilities.

---

## 7. SHACL validates the graphs

**Decision.** Memory and the structure of markdown outputs are converted to RDF and validated with SHACL shapes. Constraints SHACL Core cannot express are checked in code beside it.

**What it does.** No invalid memory item is ever stored. Broken internal links in a markdown output are found exactly.

**Why.** SHACL is the W3C standard for graph constraints. Using it makes the constraints readable, portable and publishable; Keel serves its shapes as a resource.

**What it replaced.** Hand-written graph queries that differed between stores.

---

## 8. Rules come from a fixed catalogue, the model drafts them, the user approves them

**Decision.** Rules are declarations using eleven check types. The model proposes rules, and only the user approves, rejects or retires them, through a form in the chat (MCP elicitation) or a terminal command.

**What it does.** The user's wishes become exact checks. The model cannot switch a rule on or off, because the decision never arrives as a tool argument.

**Why.** The user must stay in control of the rules that govern the assistant, and the assistant is the natural author of the formal rule.

**What it replaced.** Rule "profiles" drafted by an outside model and approved only in a terminal.

---

## 9. Grounded review by the same model

**Decision.** Questions that need judgement go to the conversation's model, and every pass must quote the output exactly. Keel verifies the quote.

**What it does.** Judgement stays available without a second model, and it becomes inspectable.

**Why.** It is the only way to cover judgement-based rules while respecting the decision that no outside model is called.

**What it replaced.** An independent judge model whose findings Keel verified.

---

## 10. Shielding as receipts and audit, with gates where hosts allow

**Decision.** A passed output receives an HMAC receipt. The next check audits the reply actually delivered. In Claude Code, a Stop hook and a PreToolUse hook turn receipts into gates.

**What it does.** Every delivered output either has a receipt or is recorded as unchecked. Governed files cannot be written in Claude Code without a receipt for their exact content.

**Why.** Keel cannot intercept text that a host shows directly, so it enforces where the host provides a gate and records everywhere else.

**What it replaced.** Delivery through Keel only, in which Keel itself wrote finished documents to an output folder.

---

## 11. Self-initialization

**Decision.** Keel creates its home folder, settings, signing key, database, graph tables and core rule set on first start.

**What it does.** Installing Keel is one entry in a host's configuration, with no setup command to run.

**Why.** Every manual step is a step a user can miss.

**What it replaced.** A required `keel init` command, which also wrote outside-model settings.

---

## 12. The current MCP SDK, serving both protocol eras

**Decision.** Keel uses version 2 of the official TypeScript SDK (`@modelcontextprotocol/server`), served with `serveStdio` and `createMcpHandler`.

**What it does.** The same server definition serves hosts on the 2026-07-28 revision and hosts on the 2025-era handshake.

**Why.** The older pattern served only 2025-era clients.

**What it replaced.** Version 1 of the SDK, connected with `server.connect(new StdioServerTransport())`.

---

## 13. Standing instructions, a skill and a setup prompt

**Decision.** Keel's procedure is stated in three places with distinct roles. The server instructions are standing guidance sent at discovery. The skill is the full usage guide, served over the Skills extension and shipped in the package. The prompt `keel_setup` is something the user starts.

**What it does.** The model learns when and how to call Keel before its first call. The skill states that the model's outputs are text replies and artifacts of different modalities.

**Why.** Tool descriptions alone do not tell a model to call a tool *every* time. Standing guidance does.

**What it replaced.** Tool descriptions as the only guidance.

---

## 14. Spaces and sessions as explicit handles

**Decision.** A space is a named project or topic whose rules and memory persist. A session is one conversation's use of a space, opened by `start` and named on every later call.

**What it does.** Memory persists across conversations by reusing the space name. Runtime verification has a session to attach its state to.

**Why.** The 2026-07-28 protocol is stateless, and its guidance for state across calls is an explicit handle carried by the model.

**What it replaced.** Per-document identifiers.

---

## 15. Tags describe situations

**Decision.** The model labels each output with tags such as `yes-no-answer` or `plain-explanation`, and rules can apply only when tags are present.

**What it does.** Rules that depend on the situation, such as answering a yes-or-no question with only yes or no, become enforceable.

**Why.** Many of a user's rules are about situations a program cannot detect from the output alone.

**What it replaced.** Rules that applied by document type only.

---

## 16. Escalation after repeated failure

**Decision.** After a configurable number of failed checks in a row (three by default), the session escalates and the model is told to stop and ask the user.

**What it does.** It prevents an endless repair loop when a requirement cannot be met.

**Why.** Some rules conflict with a request, and only the user can resolve the conflict.

**What it replaced.** An escalation state that only a terminal command could clear.

---

## 17. HTTP mode with a bearer token

**Decision.** Keel can also serve Streamable HTTP, with a required bearer token and a loopback `Host` check by default.

**What it does.** It lets hosts that connect by URL use Keel.

**Why.** Supporting more hosts, without ever exposing memory and rule proposals without authentication.

**What it replaced.** Stdio only.

---

## 18. Rate limiting

**Decision.** Keel limits tool calls per minute (240 by default).

**What it does.** It refuses calls above the limit with a clear next step.

**Why.** The MCP specification requires servers to rate-limit tool invocations.

**What it replaced.** No limit.

---

## 19. Open source under the MIT License, published as `keel-ai`

**Decision.** Keel is released under the MIT License. The npm package is `keel-ai`, because `keel` and `keel-mcp` were already taken. The registry name uses the GitHub-based namespace `io.github.<username>/keel`, left as a placeholder for the publisher to fill in.

**What it does.** Anyone can use, change and redistribute Keel with attribution, and install it with `npx -y keel-ai`.

**Why.** An open licence invites contributions. A package name that was free on npm, with the neuro-symbolic purpose stated in the description and keywords, makes Keel findable.

**What it replaced.** An unlicensed package named `keel-validator`.

---

## Conclusion

Taken together, these decisions describe a small system with a firm boundary. The model writes and judges, and Keel checks and remembers. The user decides the rules, and every host gets as much enforcement as it allows, with a record of the rest.
