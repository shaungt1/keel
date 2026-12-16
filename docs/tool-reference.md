# The Keel Tool Reference

This document is the complete reference for everything an MCP host and its model see from Keel. It covers the server's instructions, the single `keel` tool with every action, field and result, the resources, the prompt and the skill. It also says where each piece of text the model reads is kept in the source, so that anyone changing Keel's behaviour knows exactly what to edit.

---

## Where the model's guidance lives

Four texts make up everything a model reads about Keel, and each has one home in the repository:

1. **Server instructions**: `SERVER_INSTRUCTIONS` in `src/instructions.ts`. Sent in the `instructions` field of the discovery answer, this is the standing procedure for the model.
2. **Tool description**: `TOOL_DESCRIPTION` in `src/instructions.ts`. Shown with the tool, it lists every action and the fields each one uses.
3. **Field descriptions**: in `src/tool/schema.ts`. Each input field carries a description in the published input schema.
4. **Skill**: `skills/keel/SKILL.md` with `references/rule-catalogue.md` (generated from the code by `npm run catalogue`), `references/memory-model.md` and `references/examples.md`.

These texts are the contract with the model. Changing them changes Keel's behaviour as much as changing code does.

---

## The tool: `keel`

There is one tool. The field `action` chooses what it does, and the other fields are used by the actions listed under each heading below. Every answer has the same structured shape:

1. `action`, `ok`, `status`, `summary` and `next` (exactly what the model must do next) are always present;
2. `session`, `receipt`, `findings`, `review` and `data` are present when relevant.

A result with `isError: true` is a tool execution error, which the model is expected to correct.

### start

The `start` action opens a session in a space and returns what the model must follow.

1. **Fields:** `space` (required; letters, digits, dot, hyphen or underscore, up to 64 characters), `label` (optional), `rule_sets` (optional: existing rule sets to add to the space).
2. **Returns:** status `ready`, the `session` id, and `data` with the rule sets in use, every enforced rule, the memory in force (corrections, decisions, terms, open questions, claims), rule changes awaiting the user, the audit summary, memory validation problems if any, and the graph backend's name.

### check

The `check` action checks a draft output before delivery.

1. **Fields:** `session`; `output` with `kind` (`text` or `artifact`), `format`, `content`, and optional `title`, `path` and `tags`; `review` (answers to review items: `id`, `verdict` of `pass`, `fail` or `not_applicable`, `quote` required for pass, `note` required otherwise); `previous_delivered` (the last reply actually sent, for the audit).
2. **Returns** one of four statuses:
   - `passed`: a `receipt` of the form `keel-` followed by 32 hexadecimal characters, and any warnings. Deliver the content unchanged.
   - `needs-review`: `review` lists the items to answer. Call check again with the same output and the answers.
   - `failed` (tool execution error): `findings` lists each problem with `source`, `severity`, `method`, `where`, `problem` and `fix`. Fix and check again.
   - `escalated` (tool execution error): too many failures in a row. Stop and ask the user.

### record

The `record` action stores memory items, all or nothing.

1. **Fields:** `session`; `items`, a list of up to 50 items, each with `kind`, `text` and `stated_by`, and the fields its kind needs (`topic`, `name`, `definition`, `aliases`, `avoid`, `use`, `unless`, `keywords`, `source`, `replaces`, `answers`, `corrects`, `about`, `confirmed_by_user`).
2. **Returns:** `recorded` with the new ids, or `refused` (tool execution error) listing each problem, the item and field it concerns, and the fix. Nothing is stored when refused.

### recall

The `recall` action looks up what the space already settled.

1. **Fields:** `session`; `query` and/or `terms`; optional `kinds`; optional `include_history`.
2. **Returns:** `recalled`. With a query, `data` holds `matches` (with scores), `linked` items and, on request, `history`. Without a query, `data.memory` holds everything in force.

### rules

The `rules` action lists, proposes and changes rules through the operation named in `op`.

1. **Fields:** `session`; `op`; and, by operation, `rules`, `ids` or `rule_set`.
2. **Operations:**
   - `list`: every rule the space uses, with its status and who decided it.
   - `catalogue`: the check types, with parameters and examples.
   - `propose`: validate `rules` and store them as pending in `rule_set` (default: the space's own set). Returns `awaiting-user`, or `refused` with every problem.
   - `approve`: show the user a form to approve, reject or postpone the waiting changes (optionally only `ids`). Where the host cannot show forms, returns the terminal command instead.
   - `retire`: request retirement of approved rules by `ids`. The user confirms with `approve`.
   - `use`: add the existing rule set `rule_set` to the space.

### status

The `status` action reports on Keel and on a space.

1. **Fields:** `session` or `space`.
2. **Returns:** `healthy` or `degraded`, with the home folder, the graph backend and its health, the audit and the limits. For a space it adds the rule sets, enforced rules, waiting changes, recent checks, check counts and memory validation problems.

### Annotations

The tool declares `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false` and `openWorldHint: false`. The specification says hosts must treat annotations from untrusted servers as hints only.

---

## Resources

Keel publishes read-only resources so that a host or a person can inspect its state without calling the tool. The resources and their formats are listed below:

1. `keel://status` (JSON): storage, graph health, audit and limits.
2. `keel://rules/catalogue` (Markdown): the rule catalogue.
3. `keel://shapes/memory` (Turtle): the SHACL shapes for memory.
4. `keel://spaces/{space}/memory.ttl` (Turtle): a space's memory graph. Listed for every space.
5. `keel://spaces/{space}/memory.json` (JSON): the same memory as JSON.
6. `keel://spaces/{space}/rules` (JSON): every rule a space uses, with status and decision channel.
7. `skill://keel/SKILL.md` and `skill://keel/references/...`: the skill files, served through the Skills extension with digests and sizes.

---

## Prompt

The prompt `keel_setup`, with an optional `space` argument, starts a guided setup conversation. It asks the model to start a session, read the catalogue, ask the user one topic at a time how outputs should behave, record memory items, explain and propose rules, and open the approval form without approving anything itself.

---

## Skill

The skill named `keel` is the model's full usage guide. It states that the model's outputs are text replies and artifacts of different modalities, and gives the turn loop, the review procedure, rule proposal, project setup and provenance rules. It is served over the official Skills extension (`io.modelcontextprotocol/skills`) for hosts that support it. It also ships in the package under `skills/keel`, so it can be copied into a host's skills folder by hand.

---

## Terminal commands

The `keel-ai` command with a subcommand is for the user, not the model. Its subcommands are listed below:

1. `keel-ai` with no subcommand starts the MCP server on stdio.
2. `keel-ai http [--port N] [--host H]` serves Streamable HTTP at `/mcp` with a bearer token.
3. `keel-ai init` creates the home folder, settings, key and database, and prints their locations.
4. `keel-ai doctor` checks storage and the graph backend.
5. `keel-ai status [--space S]` prints the status.
6. `keel-ai spaces` lists spaces.
7. `keel-ai rules --space S` lists a space's rules.
8. `keel-ai approve --space S [ids]` and `keel-ai reject --space S [ids]` decide waiting changes.
9. `keel-ai retire --space S ids` retires approved rules immediately.
10. `keel-ai drop --space S SET` stops using a rule set in a space.
11. `keel-ai memory S [--json]` prints a space's memory.
12. `keel-ai hooks` prints the Claude Code hook settings.

---

## Conclusion

The whole surface Keel presents to a host is one tool, seven kinds of resource, one prompt and one skill, all described by schemas and by texts that each have a single home in the source. Keeping the surface this small is deliberate. The model has one place to learn the procedure and one tool to follow it with, and the user has plain views of everything Keel stores.
