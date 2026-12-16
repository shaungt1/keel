# Keel example calls

These are complete arguments for the `keel` tool. Replace the session id with the one `start` returned.

## Start a session

```json
{ "action": "start", "space": "keel-project", "label": "design review" }
```

## Check a chat reply

```json
{ "action": "check", "session": "ses_1a2b3c4d",
  "output": { "kind": "text", "format": "plain", "content": "Yes", "tags": ["yes-no-answer"] } }
```

## Check an artifact

```json
{ "action": "check", "session": "ses_1a2b3c4d",
  "output": { "kind": "artifact", "format": "markdown", "title": "Architecture", "content": "# Architecture\n\nKeel has one tool...\n" } }
```

## Answer review items

```json
{ "action": "check", "session": "ses_1a2b3c4d",
  "output": { "kind": "artifact", "format": "markdown", "content": "...the same content..." },
  "review": [
    { "id": "memory:dec_4f1c9a2b", "verdict": "pass", "quote": "Keel has one tool" },
    { "id": "rule:keel-project/terms-defined-on-first-use", "verdict": "not_applicable", "note": "The output uses no technical terms." }
  ] }
```

## Record what the user settled

```json
{ "action": "record", "session": "ses_1a2b3c4d", "items": [
  { "kind": "decision", "text": "Support built-in storage, Neo4j and pluggable graph backends.", "stated_by": "user", "topic": "graph storage" },
  { "kind": "correction", "text": "Do not give verdicts like approved or not approved; the user decides.", "stated_by": "user", "avoid": ["approved", "not approved"], "unless": "quoting a rule's approval status" }
] }
```

## Recall

```json
{ "action": "recall", "session": "ses_1a2b3c4d", "query": "what did we decide about storage", "include_history": true }
```

## Propose and approve a rule

```json
{ "action": "rules", "session": "ses_1a2b3c4d", "op": "propose", "rules": [
  { "id": "yes-no-questions-get-yes-or-no", "description": "When the user asks a yes-or-no question, answer only Yes or No.",
    "check": "allowed-replies", "params": { "replies": ["Yes", "No"] },
    "applies_to": { "kinds": ["text"], "tags": ["yes-no-answer"] } }
] }
```

```json
{ "action": "rules", "session": "ses_1a2b3c4d", "op": "approve" }
```
