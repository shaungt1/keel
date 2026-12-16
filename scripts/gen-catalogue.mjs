// Regenerates skills/keel/references/rule-catalogue.md from the rule catalogue in the code,
// so the skill can never describe check types the code does not have.
import { writeFileSync } from "node:fs";
import { catalogueText } from "../dist/methods/rules/catalogue.js";
export const header = "# Keel rule catalogue\n\nEvery rule names one check type below and gives its parameters. `applies_to` (optional) limits a rule to output kinds (`text`, `artifact`), formats (`markdown`, `json`, ...) and tags (all listed tags must be on the output). `severity` is `error` (blocks) or `warning` (reported only); the default is `error`.\n\nThis file is generated from the code by `npm run catalogue`.\n\n";
writeFileSync(new URL("../skills/keel/references/rule-catalogue.md", import.meta.url), header + catalogueText() + "\n");
console.log("rule-catalogue.md written");
