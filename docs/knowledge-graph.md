# The Conversation Knowledge Graph

Keel gives each project a memory that outlives any single conversation. That memory is a knowledge graph, validated before anything is stored and consulted before anything is delivered. This document explains why a graph is the right structure for conversational memory, states the tenets Keel's graph follows, and describes the memory model, the SHACL shapes, recall, the consistency checks on outputs, and the storage backends, including how to write an adapter for a new graph system.

---

## Why a graph

A conversation settles things that are connected to each other. A correction replaces an earlier wording, a decision answers an open question, a decision is about a named term, and a term has several names. A flat list of notes loses those connections, so it cannot say which of two notes is current, or which decision a term's alias refers to. A graph keeps them as data. Recall can then follow a connection instead of guessing at relevance, and validation can check that every connection points at something real and of the right kind.

---

## The tenets

Keel's graph follows eight tenets, each enforced by code rather than by convention:

1. **Facts are connected statements.** Every fact is a node or a link. The link "decision B replaces decision A" is stored, not inferred later.
2. **A fixed vocabulary.** There are five kinds of node (correction, decision, term, question, claim) and four kinds of link (replaces, answers, corrects, about). Anything outside the vocabulary cannot be stored. This vocabulary is the graph's schema, sometimes called its ontology.
3. **Shapes are checked by code.** SHACL shapes state what every kind of node must have, and Keel checks them, together with a few constraints SHACL Core cannot express, before storing anything.
4. **Provenance.** Every item records who stated it (the user or the assistant), the session, and when. An assistant's suggestion stays marked as such unless the user confirmed it.
5. **History, not overwrite.** Replacing an item marks the old one superseded and links the two. Nothing is deleted, so recall can show how a decision changed.
6. **One identity per thing.** A term's aliases resolve to the same node, so "Keel", "Kill" and "Kuehl" all reach one term.
7. **Recall follows links.** Recall finds the items that match a question, then brings the items linked to them.
8. **Split of labour.** The model proposes items from what the user said, and Keel validates, stores and enforces them.

---

## The memory model

Every item has a kind, a text of at least three characters, `stated_by` (`user` or `assistant`), a status, the session that recorded it, and its creation time. The five kinds add the fields below.

1. **Correction**: something the user corrected. It must list at least one phrase to `avoid`, so that outputs can be checked against it. It may give `use` (what to say instead), `unless` (when the phrase is acceptable after all), and `corrects` (the id of the item it corrects).
2. **Decision**: something decided. It must name a `topic` in a few words. A space has at most one active decision per topic; a change of mind is a new decision that `replaces` the old one.
3. **Term**: a `name` and a `definition`, with optional `aliases` and optional wrong spellings to `avoid`. A space has at most one active term per name or alias.
4. **Question**: something still open. It stays `open` until a decision or claim with `answers` set to its id is recorded, and then it becomes `answered`.
5. **Claim**: a statement of fact, with an optional `source`.

Any item may also carry `keywords` that help recall, and `about`: the names of recorded terms it concerns.

The statuses are `active` for corrections, decisions, terms and claims; `open` or `answered` for questions; `superseded` for replaced items; and `retired`.

---

## The SHACL shapes

Keel converts a space's graph to RDF using its own namespace, with classes such as `urn:keel:class:Decision` and properties such as `urn:keel:prop:topic`. It then validates the graph against the shapes summarized below. The complete shapes are published as the resource `keel://shapes/memory`.

1. Every item has exactly one text of at least three characters, exactly one `statedBy` of `user` or `assistant`, and exactly one status from the allowed list.
2. Every `replaces` and `corrects` link points at an existing item, every `answers` link at an existing question, and every `about` link at an existing term.
3. Every decision has exactly one topic.
4. Every term has exactly one name and exactly one definition.
5. Every correction has at least one phrase to avoid.
6. A question is open, answered or retired.

Some constraints cannot be written in SHACL Core without its SPARQL extension, so Keel checks them in code alongside the shapes:

1. A space has one active decision per topic.
2. A space has one active term per name or alias.
3. A replacement must be of the same kind as the item it replaces, and that item must still be active.
4. An answered question must have been open.

A dangling reference, such as `about` naming a term that was never recorded, becomes a node with no class in the RDF graph, so the class constraint reports it with the name that was given. Validation is all or nothing. If any new item fails, Keel stores nothing and returns every problem with the field it concerns and the fix.

---

## Recall

Recall answers "what do we already know about this?" Given a query and optional term names, Keel scores each active item using the factors below:

1. a term whose name or alias appears in the query: five points;
2. a decision whose topic appears in the query: four points;
3. an item linked by `about` to a term the query mentions: three points;
4. each content word shared between the query and the item's text, topic or keywords: one point, at most five.

Keel returns the highest-scoring items, up to the recall limit, together with every item linked to them in either direction. On request it also returns the chain of earlier versions each match replaced. With no query, recall returns everything currently in force, grouped by kind, which is also the briefing that `start` gives.

---

## Consistency of outputs with memory

Memory becomes enforcement during every check. Each kind of item acts on an output in a specific way:

1. A correction's phrases to avoid, found in the output, are errors. If the correction has an exception (`unless`), the match becomes a review question instead, and the model must quote the passage showing the exception applies.
2. A term's wrong spellings, found in the output with exact case, are errors.
3. Active decisions related to the output become review questions. A decision is related when its topic appears in the output, when it is about a term the output mentions, or when it shares at least three content words with the output. Questions go to the most related decisions first, up to a configurable number (five by default).
4. Open questions related to the output produce warnings that remind the model to record the answer if the user settles it.

---

## Storage backends

The graph is stored by a backend chosen in `settings.json`. All backends implement one small interface, and Keel validates the graph itself on an export from the backend, so every backend is held to the same shapes and constraints. The ledger, which holds rules, sessions, checks and receipts, always stays in Keel's SQLite file, whichever backend holds the graph.

### Built-in

The default backend stores nodes and links in two tables inside Keel's own database file. It needs no installation and is created on first start.

```json
{ "graph": { "backend": "builtin" } }
```

### Neo4j

Neo4j is a separate graph database program. The user runs it, whether installed locally, in a container or as a hosted service, and points Keel at it:

```json
{ "graph": { "backend": "neo4j", "url": "neo4j://localhost:7687", "user": "neo4j", "passwordEnv": "KEEL_NEO4J_PASSWORD", "database": "neo4j" } }
```

The password is read from the named environment variable and is never stored in the settings file, so the variable must be set in the environment of the host that starts Keel. Keel creates a uniqueness constraint and an index on first start. It uses one node label (`KeelItem`) and one relationship type (`KEEL_LINK`, with the link kind as a property), and passes every value as a query parameter, so no content can inject a label or a query. This backend is written against the official Neo4j JavaScript driver but has not yet been tested against a live Neo4j server.

### Your own adapter

Any other graph system can be connected through an adapter module:

```json
{ "graph": { "backend": "module", "path": "/absolute/path/to/adapter.mjs", "options": { } } }
```

A relative path is resolved from Keel's home folder. The module must export a function named `createGraphStore(options)` that returns, or resolves to, an object with the members listed below:

1. `name`: a short label shown in status.
2. `init()`: create tables, indexes or constraints if missing.
3. `close()`: release connections.
4. `putNode(node)`: insert or replace a node with `id`, `space`, `kind`, `status`, `props`, `created_at` and `updated_at`.
5. `putEdge(edge)`: insert a link with `space`, `from`, `type`, `to` and `created_at` if it does not exist.
6. `setStatus(id, status, updatedAt)`.
7. `getNode(id)`.
8. `listNodes(space, { kinds, statuses })`: newest first.
9. `listEdges(space)`.
10. `health()`: return `{ ok, detail }`.

A complete in-memory adapter is provided in `examples/in-memory-graph-adapter.mjs`. The test suite runs Keel's memory tests through it, which proves the interface is sufficient, and contributors can copy it as a starting point.

---

## Reading the graph

The graph is open to the user, not hidden inside Keel. The resources `keel://spaces/{space}/memory.ttl` and `keel://spaces/{space}/memory.json` return a space's memory as RDF Turtle and as JSON. The terminal command `keel-ai memory <space>` prints the Turtle, and with `--json` prints the JSON. Turtle output can be loaded into any RDF tool.

---

## Conclusion

The conversation knowledge graph is what turns a correction into something the assistant cannot quietly forget. The vocabulary keeps it simple, the shapes keep it valid, provenance keeps it honest about who said what, history keeps it explainable, and the consistency checks turn it from a record into a guardrail.
