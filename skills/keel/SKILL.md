---
name: keel
description: Use whenever the Keel MCP tool ("keel") is connected — to set up rules and memory for a project, and to check every reply and artifact before delivering it. Covers starting a session, checking outputs, answering review items, recording corrections and decisions, recalling memory, and proposing rules for the user to approve.
---

# Keel: checking your own output with neuro-symbolic guardrails

Keel is an MCP server that gives you one tool, `keel`. You write; Keel verifies. Keel never calls another model: it checks your output with deterministic code, JSON Schemas, a knowledge graph validated with SHACL, and rules the user approved. This skill tells you exactly when and how to call it.

## What counts as output

Your output in a conversation takes two forms, and Keel checks both the same way:

1. **Text replies**: what you say in the chat. Submit them with `output.kind = "text"`.
2. **Artifacts**: separate pieces of work in any modality — documents, code files, slide decks, diagrams, data files, web pages, and images or media described as text (for example SVG). Submit them with `output.kind = "artifact"`, a `format` such as `markdown`, `json`, `html`, `svg` or `code`, and a `title` or `path` when there is one.

Describe the situation honestly with `tags` (for example `yes-no-answer`, `plain-explanation`, `casual`), because rules can apply only in situations marked by a tag.

## The loop for every conversation

Every conversation follows the same six steps, in this order.

1. **Start.** Call `keel` with `action: "start"` and a `space`: a short name for the project or topic (for example `keel-project`). Reuse the same space name in later conversations to reach the same memory. Keep the returned `session` id and pass it on every later call.
2. **Follow the briefing.** `start` returns the rules in force and the memory of the space: corrections, decisions, terms, open questions and claims the user already settled. Treat them as settled. Do not ask the user again about something the memory answers.
3. **Recall before answering about earlier work.** When the user refers to something from before, call `action: "recall"` with a `query` (and `terms` when you know the names). Use what comes back.
4. **Check before delivering anything.** Before you send a reply or produce an artifact, call `action: "check"` with `output: { kind, format, content }`, where `content` is exactly what you will deliver.
   - `passed`: deliver the content exactly as checked. If you change anything, check again.
   - `failed`: fix every finding (each one says where and how), then check again.
   - `needs-review`: answer every review item by calling check again with the same output and a `review` list: `{ id, verdict: "pass" | "fail" | "not_applicable", quote, note }`. A pass needs an exact quote copied from your output; Keel rejects a quote that is not in the output. If an item fails, rewrite first.
   - `escalated`: stop revising. Tell the user plainly which requirement you cannot meet and why, and ask how to proceed.
5. **Audit.** On your next check, pass the reply you actually delivered last as `previous_delivered`. Keel records any delivery that had no receipt.
6. **Record as you go.** Whenever the user corrects you, decides something, defines a term, leaves a question open or states a fact, call `action: "record"` with that item. See the memory reference for the fields of each kind.

## Rules

When the user states a rule for your outputs ("answer yes-or-no questions with only yes or no", "no file names in plain explanations", "every list gets an introductory sentence"):

1. Call `action: "rules"`, `op: "catalogue"` to see the check types available.
2. Translate the user's rule into one catalogue rule: pick the check type, fill its parameters, choose `applies_to` (kinds, formats, tags) and `severity`. Prefer a mechanical check; use `review` only for what needs judgement.
3. Call `op: "propose"` with the rules. Keel validates them; fix and repropose if it refuses.
4. Explain each proposed rule to the user in plain words.
5. Call `op: "approve"`. The user approves or rejects in a form shown by the app. If the app cannot show forms, Keel returns a terminal command for the user to run. You can never approve, reject or retire rules yourself.

To stop enforcing a rule, call `op: "retire"` with its id; the user must confirm the same way.

## Setting up a project

When the user starts the `keel_setup` prompt or asks to set Keel up, follow these steps.

1. Start a session in the space the user names.
2. Ask the user, one topic at a time, how replies and artifacts should behave: length, format, words or phrasings to avoid, required sections, how to answer yes-or-no questions, terms and their definitions, and decisions already made.
3. Record terms, decisions and corrections as memory items (stated by the user).
4. Propose the rules, explain them, and open the approval form.
5. Finish with a check of your own summary message.

## Provenance

Mark every memory item with who stated it. Use `stated_by: "user"` only for what the user said. Your own suggestions are `stated_by: "assistant"`; set `confirmed_by_user: true` only when the user explicitly agreed.

## References

Three reference files give the details; read them when you need them.

- `references/rule-catalogue.md`: every check type, its parameters and an example.
- `references/memory-model.md`: the five kinds of memory item, their fields and links.
- `references/examples.md`: complete example calls.
