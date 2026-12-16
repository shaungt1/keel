# Rules, Rule Sets and Approval

A rule is how a user's wish about the assistant's output ("answer yes-or-no questions with only yes or no") becomes something a program enforces. This document explains what a rule is made of, the catalogue of check types, how rules are grouped into rule sets, and the approval life cycle that keeps the user, not the assistant, in control of which rules apply.

---

## What a rule is made of

A rule is a small JSON object with the fields listed below:

1. `id`: a short identifier in lower case with hyphens, unique within its rule set.
2. `description`: what the rule means, in plain words, as the user would say it. Findings quote it.
3. `check`: one check type from the catalogue.
4. `params`: the check type's parameters, validated against that check type's schema.
5. `applies_to` (optional): conditions on the output. `kinds` lists `text` or `artifact`, `formats` lists formats such as `markdown` or `json`, and `tags` lists tags the output must carry, all of them. An omitted condition means "any".
6. `severity` (optional): `error`, which blocks the output and is the default, or `warning`, which is reported without blocking.

Tags are how rules target situations. The model labels each output with tags that describe the situation, such as `yes-no-answer`, `plain-explanation` or `casual`, and a rule with `tags` applies only when they are present. The model is instructed to tag honestly. Tagging is the one place where the rule's reach depends on the model's own description of the situation.

---

## The catalogue

Keel has eleven check types. Each is either fully mechanical or a review question that is grounded with a quote. They are described below, and the generated file `skills/keel/references/rule-catalogue.md` gives each one's exact parameter schema and an example.

1. **forbidden-phrases**: none of the listed phrases may appear. Matching ignores case unless `case_sensitive` is true, and respects word boundaries.
2. **forbidden-pattern**: the output must not match a regular expression. Flags may include `i`, `m`, `s` and `u`.
3. **required-phrases**: every listed phrase must appear.
4. **allowed-replies**: the whole output, ignoring surrounding spaces and a final full stop, must equal one of the listed replies, ignoring case. This is the yes-or-no rule.
5. **max-length**: limits on words, characters or lines.
6. **required-sections**: a markdown output must contain each listed heading.
7. **no-empty-sections**: every markdown heading must have content before the next heading of the same or higher level.
8. **lists-introduced**: every markdown list and table must be directly preceded by a paragraph.
9. **internal-links-resolve**: every `#anchor` link in a markdown output must point at a heading in it. This is checked as an RDF graph with SHACL.
10. **json-schema**: a JSON output must validate against the given JSON Schema.
11. **review**: a question only judgement can answer. The model answers it for each output, and a pass must quote the passage that satisfies it.

Some example rules, written in plain words and shown with the check type each would use, illustrate the translation from a wish to a declaration:

1. "Never open with 'Great question'": forbidden-phrases with `["great question"]`.
2. "No file names in plain explanations": forbidden-pattern, applying to the tag `plain-explanation`.
3. "Yes-or-no questions get only Yes or No": allowed-replies with `["Yes", "No"]`, applying to the tag `yes-no-answer`.
4. "Every list and table gets an introductory sentence": lists-introduced, applying to the format `markdown`.
5. "Define every term on first use": review, with a question asking for the first definition to be quoted.

---

## Rule sets

Rules belong to named rule sets, and a space uses a list of rule sets. Every new space uses two:

1. **core**, which ships with Keel and holds generic rules for artifacts. It warns about placeholder text such as TODO or lorem ipsum, warns about empty markdown sections, and blocks broken internal links. The package keeps these rules up to date. The user can retire them with the terminal, and Keel remembers a retirement across upgrades.
2. **the space's own set**, named after the space, which receives the rules the user sets in conversation.

A space can also use any existing rule set, for example a `house-style` set shared by several projects. The model can add a rule set to a space with `rules` and `op: "use"`, or name it in `start` with `rule_sets`, because adding rules only adds checks. Removing a rule set from a space removes protection, so only the user can do it, with `keel-ai drop --space <space> <set>`.

---

## The approval life cycle

The model can propose rules, but only the user can switch them on or off. Each rule moves through the statuses below:

1. **pending**: proposed by the model, validated, stored, not enforced.
2. **approved**: enforced.
3. **rejected**: discarded. Its id can be reused by a new proposal.
4. **retire-pending**: the model asked to retire an approved rule. It stays enforced until the user decides.
5. **retired**: no longer enforced. Its id can be reused.

The user decides in one of two ways. Where the host can show forms (MCP elicitation), the model calls `rules` with `op: "approve"`. Keel then answers with a form listing every waiting change in plain words, and the user chooses approve, reject or later. Where the host cannot show forms, Keel returns the terminal command the user can run instead: `keel-ai approve --space <space>` or `keel-ai reject --space <space>`, optionally followed by rule ids. In Claude Code, the PreToolUse hook blocks the assistant from running those commands itself.

The model never supplies the decision as an argument, so no tool call it writes can approve or reject anything. Every decision records its channel (`form` or `terminal`) and time in the ledger. The form's round-trip state is signed with Keel's secret key, and if the waiting list changed while the form was open, Keel shows the form again.

---

## Proposal validation

Before a rule is stored, Keel checks it thoroughly. A proposal is all or nothing, and Keel refuses it when any of the following holds:

1. any rule does not match the rule schema;
2. any parameters do not match the check type's parameter schema;
3. a regular expression does not compile;
4. an embedded JSON Schema does not compile;
5. an id is used twice in one proposal;
6. an id clashes with an existing rule in the set that is not rejected or retired.

The refusal lists every problem, so the model can fix all of them at once. Rules cannot be proposed into the `core` set.

---

## Conclusion

Rules give the user's wishes a form a program can enforce, and the approval life cycle keeps the user in charge of them. The model does the translating and Keel does the validating and enforcing, while the user alone decides which rules apply.
