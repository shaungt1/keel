# The Eight Neuro-Symbolic Methods in Keel

Neuro-symbolic AI is the combination of a neural component, which learns patterns and handles open-ended language, with symbolic components: explicit rules, schemas, logic and graphs that a program evaluates exactly. In Keel, the neural component is the language model already present in the user's conversation, and every symbolic component is Keel's own code. This document explains the eight methods Keel implements. For each method it gives a plain definition, where the method lives in Keel, how Keel applies it, why it is there, and what it cannot do. Each method is also labelled with a banner comment in the source file that implements it.

---

## How the neural and symbolic halves divide the work

Before the methods themselves, it helps to see the division of labour as a whole. The model does everything that needs language understanding:

1. writing outputs;
2. translating a user's wish into a formal rule;
3. turning a correction into a structured memory item;
4. answering review questions;
5. repairing an output from Keel's findings.

Keel does everything that must be exact: parsing, matching, validating, storing, scoring, signing and recording. No step requires a second model, and no step lets the model's own claim stand in for a check.

---

## Method one: declarative rule base

**What it is.** A declarative rule states *what* must hold, as data, rather than *how* to check it, as code, or as an instruction to a model. A rule engine evaluates the declarations.

**Where it lives.** The rule catalogue and the rule sets (`src/methods/rules/`).

**How Keel applies it.** Every rule names one of eleven check types and gives its parameters, plus optional conditions (`applies_to`: output kinds, formats and tags) and a severity. The model drafts rules from the user's words, which is the neural part of rule compilation. Keel validates them, stores them as pending, and enforces them only after the user approves them.

**Why.** Rules written as data give the same answer every time, can be read and audited by the user, and can be proposed by a model without letting the model enforce or waive them.

**Limits.** A rule can only express what its check type supports. A wish that no check type can express becomes a review rule, which relies on grounded review.

---

## Method two: schema validation

**What it is.** A schema is a formal description of the shape data must have. Keel uses JSON Schema (draft 2020-12), checked by the Ajv validator.

**Where it lives.** `src/methods/schema/validate.ts`, and the tool schemas in `src/tool/schema.ts`.

**How Keel applies it.** Keel uses schemas at three levels:

1. Every proposed rule must match the rule schema and its check type's parameter schema. Regular expressions and embedded JSON Schemas are also compiled before a rule is accepted.
2. A JSON output must parse, and must validate against any applicable `json-schema` rule.
3. The tool's input and output schemas are published to the host and enforced by the MCP SDK on every call and every answer.

**Why.** Shape errors are the cheapest errors to catch exactly, and catching them early keeps malformed rules and outputs out of every later step.

**Limits.** A schema says nothing about meaning. A JSON value can match its schema and still be wrong.

---

## Method three: rule-based information extraction

**What it is.** Deterministic code extracts facts from free text, such as phrases, pattern matches, word counts, headings, lists, tables and links, and compares them with what a rule requires.

**Where it lives.** `src/methods/extraction/`.

**How Keel applies it.** Mechanical check types run here: forbidden phrases, forbidden patterns, required phrases, allowed replies, maximum length, required sections, no empty sections, and lists or tables introduced by a paragraph. Markdown is parsed with the mdast parser and its GitHub Flavored Markdown extension, so structure is read exactly, not guessed. Each finding states where in the output the problem is and how to fix it.

**Why.** Most of the rules people actually give an assistant ("never say X", "answer only yes or no", "every list needs an introduction") are mechanical. A program checks them with certainty.

**Limits.** Phrase and pattern matching sees words, not intent. A paraphrase of a forbidden phrase passes a phrase rule.

---

## Method four: knowledge graph constraint validation

**What it is.** A knowledge graph stores facts as connected statements: things, and named relationships between them. RDF is the W3C standard for such graphs, written as subject-predicate-object statements called triples. SHACL, the Shapes Constraint Language, is the W3C standard for constraints over RDF graphs.

**Where it lives.** `src/methods/graph/`.

**How Keel applies it.** Keel validates two kinds of graph:

1. **Conversation memory.** Each space's memory is a graph of corrections, decisions, terms, questions and claims. Before storing new items, Keel validates the whole graph with the new items included against fixed SHACL shapes. For example, every decision needs a topic, every term needs a definition, and every `answers` link must point at a question. Keel also checks constraints SHACL Core cannot express, such as one active decision per topic. Nothing is stored unless everything passes.
2. **Output structure.** A markdown output's sections and internal links are converted to an RDF graph, and SHACL checks that every link points at a section that exists.

Keel also checks the consistency of each output with memory. Repeating a corrected phrase is an error, a wrong spelling of a recorded term is an error, and related decisions become review questions.

**Why.** The graph is what stops the user from repeating themselves. Validating it before storage keeps it trustworthy, and holding outputs against it turns memory into enforcement.

**Limits.** Keel finds related decisions by names, topics and keywords. A decision that an output contradicts without sharing any of its words is not raised.

---

## Method five: runtime verification with a finite-state machine

**What it is.** A finite-state machine lists the states a process can be in and the transitions allowed between them. Runtime verification checks, while the system runs and afterwards from its event trace, that no forbidden transition happened.

**Where it lives.** `src/methods/lifecycle/fsm.ts`.

**How Keel applies it.** Each session moves through the states ready, passed, failed, needs-review and escalated. The machine enforces three guards:

1. Nothing can be checked, recorded or recalled before a session starts.
2. A receipt is issued only on entering the passed state.
3. A failure while escalated stays escalated.

The trace verifier reads the ledger's events. It reports any receipt without a passing check for the same content, and every reply delivered without a receipt.

**Why.** The order of steps matters as much as each step. The machine makes illegal orders impossible, and the trace makes the history checkable.

**Limits.** The trace records what Keel saw. In a host without hooks, a reply the model never mentions to Keel is visible only if the model reports it as `previous_delivered` on its next check.

---

## Method six: grounded review by the same model

**What it is.** A pattern often called "LLM-as-a-judge" asks a model to judge qualities a program cannot check, such as whether terms are defined or whether an output agrees with a decision. Keel's variant asks the model that wrote the output, and grounds every answer.

**Where it lives.** `src/methods/review/review.ts`.

**How Keel applies it.** Review rules and memory-derived questions become review items. The model answers each one with pass, fail or not applicable. A pass must quote the exact passage that satisfies the item, and Keel verifies that the quote appears in the output, ignoring case and spacing. Not applicable needs a reason. A fail is an error. Keel never sends the output to another model.

**Why.** A second model would add cost and a new source of error, and would send the conversation outside the user's chosen host. Grounding keeps the judgement inspectable: the user can read the quote and see what the model relied on.

**Limits.** Keel proves the quote exists. It cannot prove the quote satisfies the question. That remains the model's judgement, now visible.

---

## Method seven: verifier-in-the-loop repair

**What it is.** A generator produces a candidate, a verifier checks it and returns precise feedback, and the generator repairs the candidate and resubmits. The loop ends when the verifier accepts or a limit is reached.

**Where it lives.** `src/methods/repair/repair.ts` and the check action in the engine.

**How Keel applies it.** A failed check returns as an MCP tool execution error. Its content lists each problem, where it is, the fix and the source, with duplicates removed and errors first. The MCP specification tells hosts to give such errors to the model so it can correct itself. After the configured number of failures in a row (three by default), the session escalates: the model is told to stop revising and to ask the user.

**Why.** Precise feedback makes the model's repair targeted, and the limit prevents an endless loop when a requirement cannot be met.

**Limits.** The loop improves an output only as far as the findings describe the problem. A requirement no rule expresses is never fed back.

---

## Method eight: shielding

**What it is.** A shield is a deterministic gate between a system that acts and the world. Whatever does not satisfy the specification is stopped at the gate.

**Where it lives.** `src/methods/shield/receipts.ts`, `src/hooks/`, and the approval path in the server.

**How Keel applies it.** The shield has four parts:

1. **Receipts.** A passed output receives an HMAC over the session and its normalized content, computed with Keel's secret key.
2. **Audit.** The next check compares the reply actually delivered with the receipts, and records any delivery that has none.
3. **Claude Code hooks.** The Stop hook makes every turn end with a checked reply. The PreToolUse hook blocks unchecked writes to governed files, writes into Keel's home, and the human-only commands.
4. **Human-only approval.** Rules change only through a form the user answers or a terminal command the user runs.

**Why.** Without a shield, every other method is advice. The shield makes the result binding where a host allows it and visible where it does not.

**Limits.** In hosts without hooks, Keel cannot stop text reaching the user. The Stop hook runs after a reply has been displayed: it guarantees a checked final reply, not a hidden first draft. The shell checks in the PreToolUse hook are heuristics. The complete boundary is an operating-system account that owns Keel's home folder and that the assistant's account cannot access.

---

## Conclusion

The eight methods form one pipeline. The rule base and schemas define what must hold. Extraction and the knowledge graph check it. Grounded review covers what only judgement can decide. Repair feeds every failure back. Runtime verification and shielding make the process ordered, recorded and, where the host allows, binding. The model contributes language, and Keel contributes exactness.
