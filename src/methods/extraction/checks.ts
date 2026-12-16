/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 3 OF 8: RULE-BASED INFORMATION EXTRACTION
 * ============================================================================
 *
 * What it is: deterministic code pulls facts out of free text (phrases,
 * patterns, word counts, headings, lists, tables, links) and compares them with
 * what a rule requires. No model reads the text here: a regular expression or a
 * markdown parser does, so the result is the same on every run and every
 * finding points at an exact place.
 *
 * This file runs the mechanical check types of the rule catalogue. The two
 * others are handled elsewhere: "internal-links-resolve" by the knowledge-graph
 * method (it builds a graph of the output and checks it with SHACL), and
 * "review" by grounded review.
 */
import type { Finding, Output } from "../../core/types.js";
import { findPhrase, fold, lineOf } from "../../core/util.js";
import type { Rule } from "../rules/catalogue.js";
import { validateAgainst } from "../schema/validate.js";
import type { MarkdownStructure } from "./markdown.js";

/** Does a rule apply to this output? */
export function applies(rule: Rule, out: Output): boolean {
  const a = rule.applies_to;
  if (!a) return true;
  if (a.kinds && !a.kinds.includes(out.kind)) return false;
  if (a.formats && !a.formats.map((f) => f.toLowerCase()).includes(out.format.toLowerCase())) return false;
  if (a.tags && !a.tags.every((t) => (out.tags ?? []).includes(t))) return false;
  return true;
}

const finding = (rule: Rule, ruleSet: string, f: Omit<Finding, "source" | "severity" | "method">, method: Finding["method"] = "extraction"): Finding => ({
  source: `rule ${ruleSet}/${rule.id}`,
  severity: rule.severity ?? "error",
  method,
  ...f,
});

/**
 * Run one mechanical rule. `md` is the parsed markdown when the output is
 * markdown; `json` is the parsed value when the output is JSON.
 */
export function runMechanicalRule(rule: Rule, ruleSet: string, out: Output, md?: MarkdownStructure, json?: { value?: unknown; error?: string }): Finding[] {
  const text = out.content;
  const p = rule.params;
  const res: Finding[] = [];
  switch (rule.check) {
    case "forbidden-phrases": {
      for (const ph of p.phrases as string[]) {
        const hit = findPhrase(text, ph, Boolean(p.case_sensitive));
        if (hit)
          res.push(
            finding(rule, ruleSet, {
              where: `line ${lineOf(text, hit.index)}: "${hit.match}"`,
              problem: `${rule.description} The output contains "${hit.match}".`,
              fix: `Remove or reword "${hit.match}".`,
            }),
          );
      }
      break;
    }
    case "forbidden-pattern": {
      const re = new RegExp(String(p.pattern), String(p.flags ?? "") + "g");
      const seen = new Set<string>();
      for (const m of text.matchAll(re)) {
        if (seen.has(m[0]) || seen.size >= 10) continue;
        seen.add(m[0]);
        res.push(
          finding(rule, ruleSet, {
            where: `line ${lineOf(text, m.index ?? 0)}: "${m[0]}"`,
            problem: `${rule.description} The output contains "${m[0]}".`,
            fix: `Remove or reword "${m[0]}".`,
          }),
        );
      }
      break;
    }
    case "required-phrases": {
      for (const ph of p.phrases as string[])
        if (!findPhrase(text, ph, Boolean(p.case_sensitive)))
          res.push(finding(rule, ruleSet, { problem: `${rule.description} The phrase "${ph}" is missing.`, fix: `Include "${ph}" where it belongs.` }));
      break;
    }
    case "allowed-replies": {
      const got = fold(text).replace(/[.!]+$/, "");
      const ok = (p.replies as string[]).some((r) => fold(r).replace(/[.!]+$/, "") === got);
      if (!ok)
        res.push(
          finding(rule, ruleSet, {
            problem: `${rule.description} The reply must be exactly one of: ${(p.replies as string[]).join(" / ")}.`,
            fix: `Reply with only one of: ${(p.replies as string[]).join(" / ")}. Nothing else.`,
          }),
        );
      break;
    }
    case "max-length": {
      const words = text.split(/\s+/).filter(Boolean).length;
      const lines = text.split("\n").length;
      if (typeof p.words === "number" && words > p.words)
        res.push(finding(rule, ruleSet, { problem: `${rule.description} The output has ${words} words; the limit is ${p.words}.`, fix: `Cut it to ${p.words} words or fewer.` }));
      if (typeof p.characters === "number" && text.length > p.characters)
        res.push(finding(rule, ruleSet, { problem: `${rule.description} The output has ${text.length} characters; the limit is ${p.characters}.`, fix: `Cut it to ${p.characters} characters or fewer.` }));
      if (typeof p.lines === "number" && lines > p.lines)
        res.push(finding(rule, ruleSet, { problem: `${rule.description} The output has ${lines} lines; the limit is ${p.lines}.`, fix: `Cut it to ${p.lines} lines or fewer.` }));
      break;
    }
    case "required-sections": {
      if (!md) {
        res.push(finding(rule, ruleSet, { problem: `${rule.description} This check needs a markdown output.`, fix: `Write the output as markdown with the required headings.` }));
        break;
      }
      const have = new Set(md.headings.map((h) => fold(h.text)));
      for (const h of p.headings as string[])
        if (!have.has(fold(h))) res.push(finding(rule, ruleSet, { problem: `${rule.description} The heading "${h}" is missing.`, fix: `Add a section headed "${h}".` }));
      break;
    }
    case "no-empty-sections": {
      if (!md) break;
      md.headings.forEach((h, i) => {
        const next = md.headings.slice(i + 1).find((n) => n.depth <= h.depth);
        const end = next ? next.index : md.blocks.length;
        const body = md.blocks.slice(h.index + 1, end).filter((b) => b.type !== "heading");
        if (body.length === 0)
          res.push(finding(rule, ruleSet, { where: `line ${h.line}: heading "${h.text}"`, problem: `${rule.description} The section "${h.text}" has no content.`, fix: `Write the content of "${h.text}", or remove the heading.` }));
      });
      break;
    }
    case "lists-introduced": {
      if (!md) break;
      md.blocks.forEach((b, i) => {
        if (b.type !== "list" && b.type !== "table") return;
        const prev = md.blocks[i - 1];
        if (!prev || prev.type !== "paragraph")
          res.push(
            finding(rule, ruleSet, {
              where: `line ${b.line}: ${b.type}`,
              problem: `${rule.description} The ${b.type} at line ${b.line} is not introduced by a paragraph.`,
              fix: `Add a sentence directly before the ${b.type} that says what it contains.`,
            }),
          );
      });
      break;
    }
    case "json-schema": {
      if (json?.error !== undefined || json === undefined) {
        res.push(finding(rule, ruleSet, { problem: `${rule.description} The output is not valid JSON${json?.error ? `: ${json.error}` : ""}.`, fix: "Write valid JSON." }, "schema"));
        break;
      }
      for (const e of validateAgainst(p.schema as Record<string, unknown>, json.value))
        res.push(finding(rule, ruleSet, { where: e.split(" ")[0], problem: `${rule.description} JSON Schema: ${e}.`, fix: "Change the JSON so it matches the schema." }, "schema"));
      break;
    }
    default:
      break;
  }
  return res;
}
