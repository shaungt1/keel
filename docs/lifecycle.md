# Keel Lifecycle: Every Step Mapped

This document follows Keel from installation to a delivered, receipted reply, one numbered step at a time. Each stage begins with what triggers it and ends with the state it leaves behind, so that a reader can trace any behaviour back to the step that causes it. The stages are installation and first start, connection and discovery, setup of a project, the loop that runs on every turn, the approval of rules, the recording and recall of memory, the enforcement hooks in Claude Code, and the audit.

---

## Stage one: installation and first start

This stage is triggered when a person registers Keel with a host, for example with `claude mcp add --transport stdio keel -- npx -y @shaungt1/keel-ai`.

1. The host saves a server entry naming the command that starts Keel.
2. When the host next starts, it runs that command. `npx` downloads the `@shaungt1/keel-ai` package if needed and runs `keel-ai` with no arguments, which starts the MCP server on stdio.
3. Keel resolves its home folder: the `KEEL_HOME` environment variable, or `.keel` in the user's home folder.
4. Self-initialization creates the folder if it is missing and writes `settings.json` with defaults. It also writes `secret.key`, 32 random bytes readable only by the user where the operating system supports file permissions.
5. Keel opens the ledger, `keel.db`, a SQLite database, and creates its tables if they are missing.
6. Keel writes the built-in `core` rule set into the ledger, updating rule text when the package changes but keeping any retirement the user made.
7. Keel opens the knowledge graph backend named in the settings and asks it to create its own tables, indexes or constraints.
8. Keel hands its server factory to the MCP SDK and waits for messages on standard input. Its diagnostic messages go to standard error, because standard output carries the protocol.

The diagram below shows these steps as one sequence.

```mermaid
sequenceDiagram
    participant Host
    participant Keel as keel-ai process
    participant Home as KEEL_HOME folder
    Host->>Keel: start "npx -y @shaungt1/keel-ai"
    Keel->>Home: create folder, settings.json, secret.key (if missing)
    Keel->>Home: open keel.db, create tables, seed core rules
    Keel->>Home: open graph backend, create its tables or constraints
    Keel-->>Host: ready on stdio
```

This stage leaves a running server and a complete home folder, with no command run by the person.

---

## Stage two: connection and discovery

This stage is triggered when the host's client connects to the server.

1. The client either sends `server/discover` (current revision) or `initialize` (2025-era hosts). The SDK detects which and pins one server instance from Keel's factory for the connection.
2. The factory builds that instance. It sets the server name, version and instructions, registers the `keel` tool with its input schema, output schema and annotations, registers the resources and the `keel_setup` prompt, and attaches the skill catalogue.
3. The server answers discovery with its capabilities (tools, resources, prompts, and the Skills extension) and its instructions.
4. The client lists tools, and the host adds `keel`, with its description and input schema, to the set of tools it offers the model. Hosts that support it pass the instructions to the model as standing guidance.
5. Hosts that support the Skills extension list Keel's skill, verify each file's size and SHA-256 digest against the published manifest, and load it when the model or the user selects it.

This stage leaves a model that knows the tool exists, what each action does and when to call it.

---

## Stage three: setting up a project

This stage is triggered when the user starts the `keel_setup` prompt or asks the assistant to set Keel up.

1. The model calls `keel` with `action: "start"` and a space name. Keel validates the name, creates the space if it is new (using the `core` set and a set named after the space), creates a session, and returns the session id, the rules in force, the memory in force, any rule changes awaiting the user, and the audit summary.
2. The model calls `action: "rules"`, `op: "catalogue"` to learn the available check types.
3. The model asks the user, one topic at a time, how outputs should behave: length, format, words to avoid, required sections, yes-or-no answers, terms and definitions, and decisions already made.
4. For each settled fact, the model calls `action: "record"`. Keel validates the items with SHACL and its own constraints and stores them, or stores nothing and explains what to fix.
5. For each rule, the model writes a catalogue rule and calls `op: "propose"`. Keel validates every rule against the rule schema and its check type's parameter schema, compiles any regular expression or JSON Schema it contains, and stores the rules as pending. Pending rules are not enforced.
6. The model explains each proposed rule to the user in plain words, then calls `op: "approve"`. Keel shows the user a form, or returns a terminal command when the host cannot show forms, and the user's choice alone decides whether the rules are enforced.

This stage leaves a space with recorded memory and with approved, rejected or still-pending rules.

---

## Stage four: the loop on every turn

This stage is triggered by each user message, and it is the heart of Keel.

1. **Start, once per conversation.** If the conversation has no session yet, the model calls `start` with the space name and follows the briefing it returns.
2. **Recall.** When the message refers to earlier work, the model calls `recall` with a query and, where known, term names. Keel scores the active items of the space against the query. Term names and aliases score highest, then decision topics, then links to mentioned terms, then shared keywords. Keel returns the best matches, the items linked to them, and on request the earlier versions they replaced.
3. **Draft.** The model writes its reply or artifact.
4. **Check.** The model calls `check` with `output: { kind, format, content }`, the exact content it intends to deliver, and with `previous_delivered` set to the reply it actually sent last.
5. **Audit of the previous reply.** Keel normalizes and hashes `previous_delivered`. If no receipt in the space matches, Keel records an "unreceipted delivery" event and adds a warning.
6. **Format.** A `json` output must parse; a `markdown` output is parsed into headings, paragraphs, lists, tables and internal links.
7. **Rules.** Keel collects the approved rules of every rule set the space uses and keeps those whose `applies_to` matches the output's kind, format and tags. Mechanical rules run now and produce findings. Review rules become review items. The internal-links rule builds an RDF graph of the output's sections and links and validates it with SHACL.
8. **Memory.** Keel compares the output with the space's active memory. A correction's phrases to avoid produce errors, or review items when the correction has an exception. A term's wrong spellings produce errors. Decisions related to the output become review items. Related open questions produce warnings.
9. **Grounded review.** Keel matches the model's review answers to the review items. A pass needs a quote that appears in the output, ignoring case and spacing. Not applicable needs a reason. A fail becomes an error.
10. **Outcome.** Any error means `failed`. Otherwise, any unanswered review item means `needs-review`. Otherwise the check has `passed`.
11. **Runtime verification.** The session's state machine moves to the outcome state. A failure increments the failure count, and after the configured number of failures in a row (three by default) the state becomes `escalated`. A pass resets the count.
12. **Record.** Keel stores the check with its findings, and an event for the outcome.
13. **Receipt.** On a pass, Keel computes the HMAC receipt, stores it and records a "receipt issued" event.
14. **Answer.** Keel returns the result. A failure or escalation is a tool execution error, so the host gives it to the model as a problem to fix. Every result says exactly what to do next.
15. **Repair or deliver.** On `failed`, the model fixes every finding and returns to step four. On `needs-review`, it answers every item and returns to step four with the same output. On `escalated`, it stops and asks the user. On `passed`, it delivers the content exactly as checked.
16. **Record what the user settled.** When the user corrects, decides, defines, leaves something open or states a fact, the model calls `record`.

The diagram below shows the turn loop's decision structure.

```mermaid
flowchart TD
    M[User message] --> S{Session open?}
    S -- no --> ST[start: briefing]
    S -- yes --> RC
    ST --> RC[recall if the message refers to earlier work]
    RC --> DR[draft reply or artifact]
    DR --> CK[check with previous_delivered]
    CK --> O{result}
    O -- failed --> FX[fix every finding] --> CK
    O -- needs-review --> RV[answer each item with exact quotes] --> CK
    O -- escalated --> ASK[stop and ask the user]
    O -- passed --> DL[deliver exactly as checked]
    DL --> REC[record corrections, decisions, terms, questions, claims]
```

This stage leaves a delivered output with a receipt, or a clear escalation to the user, and a ledger entry for every attempt.

---

## Stage five: approving, rejecting and retiring rules

This stage is triggered when the model calls `rules` with `op: "approve"` while rule changes are waiting.

1. Keel lists the waiting changes in the session's space: new rules (pending) and retirements (retire-pending). It computes a digest of that list.
2. If the request carries no form answer yet, Keel checks whether the client can show forms. Modern requests declare this in their per-request capabilities; 2025-era connections declared it when they opened.
3. If the client can show forms, Keel answers with "input required", carrying a form that lists every change in plain words and asks for one choice: approve, reject or later. The form's round-trip state is the digest signed with Keel's secret key, as the specification requires for state that affects what a server does.
4. The host shows the form to the user and repeats the tool call with the user's answer.
5. Keel verifies the signed state. If the waiting list changed in the meantime, it shows the form again with the current list.
6. If the user closed the form, the changes stay waiting. "Later" leaves them waiting. "Approve" turns new rules on and retirements into retired rules. "Reject" discards new rules and keeps retiring rules enforced.
7. If the client cannot show forms, Keel returns the terminal command for the user to run: `npx -y @shaungt1/keel-ai approve --space <space>`, or `reject`.

The diagram below shows the form path.

```mermaid
sequenceDiagram
    actor User
    participant Host
    participant Model
    participant Keel
    Model->>Host: keel {action: rules, op: approve}
    Host->>Keel: tools/call
    Keel-->>Host: input required: form listing the changes (signed state)
    Host->>User: form: approve / reject / later
    User-->>Host: approve
    Host->>Keel: tools/call again, with the answer and the state
    Keel-->>Host: approved: these rules are now enforced
    Host->>Model: result
```

The model never supplies the decision as an argument, so no tool call it writes can approve a rule. This stage leaves the rules in the state the user chose, with the decision and its channel (form or terminal) recorded.

---

## Stage six: recording and recalling memory

This stage is triggered by `record` and `recall` calls.

1. For `record`, Keel builds a node for each item, with a fresh id, its status (open for questions, active otherwise) and its properties. Provenance comes with it: who stated it, the session, and whether the user confirmed an assistant suggestion.
2. Keel builds a link for each `replaces`, `answers`, `corrects` and `about`, resolving `about` names through term names and aliases.
3. Keel checks the constraints SHACL Core cannot express. A replacement must be the same kind and still active. A space has one active decision per topic and one active term per name or alias. An answered question must be open.
4. Keel exports the space's graph, adds the new items and links, converts the result to RDF and validates it with the memory SHACL shapes.
5. If any problem was found, Keel stores nothing and returns every problem with its fix. Otherwise it stores the nodes and links, marks replaced items superseded and answered questions answered.
6. For `recall`, Keel scores the active items against the query: term names and aliases score highest, then decision topics, then links to mentioned terms, then shared keywords. It returns the best matches, follows links one step in both directions to bring their linked items, and on request adds the earlier versions each match replaced.

This stage leaves a graph that always satisfies its shapes, with full history.

---

## Stage seven: enforcement hooks in Claude Code

This stage applies only when the user installs the hooks printed by `keel-ai hooks` into Claude Code's settings.

1. **Before a tool runs,** Claude Code passes the tool call to the PreToolUse hook. The hook denies any file write inside Keel's home folder. It denies Edit, MultiEdit and NotebookEdit on governed files. It denies Write on a governed file unless a receipt exists for exactly that content. It also denies shell commands that run the human-only commands or write into Keel's home.
2. **When a turn ends,** Claude Code passes the final reply to the Stop hook. The hook hashes the reply. If a receipt matches, the turn ends. If none matches, the hook blocks the stop and tells the assistant to check the reply and send the version that passed. If the assistant is already continuing because of this hook, the hook lets the turn end and records an "unreceipted delivery".

This stage turns receipts into gates for files, and into a guaranteed final check for chat replies.

---

## Stage eight: the audit

This stage runs whenever `start` or `status` is called, or `keel-ai status` is run.

1. Keel reads the event trace of the space.
2. It reports any receipt issued without a passing check for the same content in the same session. This should never happen, and a non-zero count would indicate tampering or a defect.
3. It reports every unreceipted delivery, whether found by the next-turn audit or by the Claude Code Stop hook.
4. It validates the stored memory graph against the SHACL shapes and reports any violation.

This stage leaves a visible record of everything Keel could not prevent, which is how Keel keeps its promises honest in hosts that cannot enforce them.

---

## Conclusion

Every behaviour of Keel traces back to one of these eight stages. The model's only entry point is the tool, the user's entry points are the form, the resources and the terminal, and the ledger records each step. A reader who wants to change Keel can find the stage that governs a behaviour here, then the code that implements it in the source file named after the corresponding method.
