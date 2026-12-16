# Keel memory model

Each space has a conversation knowledge graph. Its nodes are memory items and its links connect them. Keel validates every new item against SHACL shapes and a few extra constraints before storing it; if anything fails, nothing is stored and Keel says what to fix.

## Fields every item has

Every item, whatever its kind, carries these fields.

- `kind`: `correction`, `decision`, `term`, `question` or `claim`.
- `text`: the item in plain words (at least 3 characters).
- `stated_by`: `user` or `assistant`. Use `user` only for what the user said.
- `confirmed_by_user`: for assistant items, `true` only if the user explicitly agreed.
- `keywords` (optional): extra words that help recall find the item.

## The five kinds

Each kind adds its own required and optional fields.

1. **correction**: something the user corrected.
   - Required: `avoid`, a list of phrases that must not appear again. Keel blocks outputs containing them.
   - Optional: `use` (what to say instead), `unless` (when the phrase is acceptable after all; Keel then asks you a review question instead of blocking), `corrects` (id of the item it corrects).
2. **decision**: something decided.
   - Required: `topic`, a few words naming what it decides. Only one active decision per topic: to change a decision, record a new one with `replaces` set to the old one's id.
   - Keel turns related decisions into review questions when you check an output that touches them.
3. **term**: a name and what it means.
   - Required: `name` and `definition`.
   - Optional: `aliases` (other names for the same thing; recall finds the term under any of them) and `avoid` (wrong spellings, matched case-sensitively; Keel blocks them).
4. **question**: something still open. It stays `open` until a decision or claim with `answers` set to its id is recorded.
5. **claim**: a statement of fact. Optional `source`.

## Links

Links connect an item to earlier items or to terms.

- `replaces`: id of an active item of the same kind. The old item becomes `superseded`; it is kept as history and returned by recall with `include_history`.
- `answers`: id of an open question. The question becomes `answered`.
- `corrects`: (corrections) id of the item being corrected.
- `about`: names of recorded terms the item is about. A term must be recorded before (or earlier in the same call than) an item that is about it.

## Statuses

`active` (corrections, decisions, terms, claims), `open` / `answered` (questions), `superseded` (replaced), `retired`.

## Examples

```json
{ "kind": "correction", "text": "Say output or response, not document, unless it is an artifact.", "stated_by": "user",
  "avoid": ["document"], "use": "output or response", "unless": "the thing is an artifact that is a document" }

{ "kind": "decision", "text": "Keel exposes exactly one tool; a flag chooses the action.", "stated_by": "user", "topic": "tool shape" }

{ "kind": "term", "text": "The project's name.", "stated_by": "user", "name": "Keel", "definition": "The neuro-symbolic guardrail MCP server.", "aliases": ["Kill", "Kuehl"] }
```
