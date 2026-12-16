# Keel rule catalogue

Every rule names one check type below and gives its parameters. `applies_to` (optional) limits a rule to output kinds (`text`, `artifact`), formats (`markdown`, `json`, ...) and tags (all listed tags must be on the output). `severity` is `error` (blocks) or `warning` (reported only); the default is `error`.

This file is generated from the code by `npm run catalogue`.

### forbidden-phrases
The output must not contain any of these phrases (case-insensitive, whole words, unless case_sensitive is true).
Parameters (JSON Schema): {"type":"object","required":["phrases"],"additionalProperties":false,"properties":{"phrases":{"type":"array","minItems":1,"items":{"type":"string","minLength":1}},"case_sensitive":{"type":"boolean"}}}
Example rule: {"id":"no-hedging-openers","description":"Do not open with filler such as 'Great question'.","check":"forbidden-phrases","params":{"phrases":["great question","I hope this helps"]}}

### forbidden-pattern
The output must not match this regular expression. flags may contain i, m, s or u.
Parameters (JSON Schema): {"type":"object","required":["pattern"],"additionalProperties":false,"properties":{"pattern":{"type":"string","minLength":1},"flags":{"type":"string","pattern":"^[imsu]*$"}}}
Example rule: {"id":"no-file-names-in-plain-explanations","description":"Plain explanations must not mention file names.","check":"forbidden-pattern","params":{"pattern":"\\b[\\w-]+\\.(ts|js|json|md|py|sql)\\b","flags":"i"},"applies_to":{"kinds":["text"],"tags":["plain-explanation"]}}

### required-phrases
Every one of these phrases must appear in the output.
Parameters (JSON Schema): {"type":"object","required":["phrases"],"additionalProperties":false,"properties":{"phrases":{"type":"array","minItems":1,"items":{"type":"string","minLength":1}},"case_sensitive":{"type":"boolean"}}}
Example rule: {"id":"release-notes-have-upgrade-line","description":"Release notes say how to upgrade.","check":"required-phrases","params":{"phrases":["How to upgrade"]},"applies_to":{"tags":["release-notes"]}}

### allowed-replies
The whole output, ignoring surrounding spaces and a final full stop, must be exactly one of these replies (case-insensitive).
Parameters (JSON Schema): {"type":"object","required":["replies"],"additionalProperties":false,"properties":{"replies":{"type":"array","minItems":1,"items":{"type":"string","minLength":1}}}}
Example rule: {"id":"yes-no-questions-get-yes-or-no","description":"When the user asks a yes-or-no question, answer only Yes or No.","check":"allowed-replies","params":{"replies":["Yes","No"]},"applies_to":{"kinds":["text"],"tags":["yes-no-answer"]}}

### max-length
The output must not exceed the given number of words, characters or lines (give at least one).
Parameters (JSON Schema): {"type":"object","minProperties":1,"additionalProperties":false,"properties":{"words":{"type":"integer","minimum":1},"characters":{"type":"integer","minimum":1},"lines":{"type":"integer","minimum":1}}}
Example rule: {"id":"short-chat-replies","description":"Casual replies stay under 150 words.","check":"max-length","params":{"words":150},"applies_to":{"kinds":["text"],"tags":["casual"]}}

### required-sections
A markdown output must contain a heading with each of these titles (case-insensitive).
Parameters (JSON Schema): {"type":"object","required":["headings"],"additionalProperties":false,"properties":{"headings":{"type":"array","minItems":1,"items":{"type":"string","minLength":1}}}}
Example rule: {"id":"postmortem-sections","description":"Postmortems have Timeline, Cause and Actions sections.","check":"required-sections","params":{"headings":["Timeline","Cause","Actions"]},"applies_to":{"formats":["markdown"],"tags":["postmortem"]}}

### no-empty-sections
In a markdown output, every heading must be followed by some content before the next heading of the same or higher level.
Parameters (JSON Schema): {"type":"object","additionalProperties":false,"properties":{}}
Example rule: {"id":"no-empty-sections","description":"No heading is left empty.","check":"no-empty-sections","params":{},"applies_to":{"formats":["markdown"]}}

### lists-introduced
In a markdown output, every list and table must be directly preceded by a paragraph that introduces it.
Parameters (JSON Schema): {"type":"object","additionalProperties":false,"properties":{}}
Example rule: {"id":"introduce-lists-and-tables","description":"Never drop a list or table without describing it in prose first.","check":"lists-introduced","params":{},"applies_to":{"formats":["markdown"]}}

### internal-links-resolve
In a markdown output, every link to a heading in the same output (#anchor) must point at a heading that exists. Checked as a graph with SHACL.
Parameters (JSON Schema): {"type":"object","additionalProperties":false,"properties":{}}
Example rule: {"id":"internal-links-resolve","description":"Links inside a document point at real headings.","check":"internal-links-resolve","params":{},"applies_to":{"formats":["markdown"]}}

### json-schema
A JSON output must be valid against this JSON Schema (draft 2020-12).
Parameters (JSON Schema): {"type":"object","required":["schema"],"additionalProperties":false,"properties":{"schema":{"type":"object"}}}
Example rule: {"id":"task-list-shape","description":"Task lists exported as JSON have a title and a list of tasks.","check":"json-schema","params":{"schema":{"type":"object","required":["title","tasks"],"properties":{"title":{"type":"string"},"tasks":{"type":"array"}}}},"applies_to":{"formats":["json"],"tags":["task-list"]}}

### review
A question only judgement can answer. The assistant answers it for each output with pass, fail or not_applicable; a pass must quote the exact passage that satisfies it, and Keel verifies the quote exists.
Parameters (JSON Schema): {"type":"object","required":["question"],"additionalProperties":false,"properties":{"question":{"type":"string","minLength":10}}}
Example rule: {"id":"terms-defined-on-first-use","description":"Define every technical term in plain words the first time it is used.","check":"review","params":{"question":"Is every technical term defined in plain words the first time it appears? Quote the first definition."},"applies_to":{"kinds":["artifact"]}}
