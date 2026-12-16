/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 2 OF 8: SCHEMA VALIDATION
 * ============================================================================
 *
 * What it is: a schema is a formal description of the shape data must have
 * (which fields exist, their types, which are required). Keel uses JSON Schema
 * (draft 2020-12), checked by the Ajv validator, in three places:
 *
 *   1. Every rule the assistant proposes must match the rule schema and the
 *      parameter schema of its check type, so a malformed rule can never be
 *      stored or enforced.
 *   2. A JSON output is parsed, and when a "json-schema" rule applies, the
 *      parsed value must validate against that rule's schema.
 *   3. The `keel` tool itself has an input schema and an output schema
 *      (declared to the host through MCP), so every call and every answer has
 *      a fixed shape. That part is enforced by the MCP SDK.
 *
 * The language model produces the content; the schema decides, mechanically,
 * whether its shape is acceptable.
 */
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { CATALOGUE_BY_CHECK, RULE_SCHEMA, type Rule } from "../rules/catalogue.js";

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateRuleShape = ajv.compile(RULE_SCHEMA);
const paramValidators = new Map([...CATALOGUE_BY_CHECK].map(([k, v]) => [k, ajv.compile(v.params)]));

export function describeErrors(errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((e) => `${e.instancePath || "(top level)"} ${e.message ?? "is invalid"}${e.params && "allowedValues" in e.params ? `: ${JSON.stringify(e.params.allowedValues)}` : ""}`);
}

/** Validate one proposed rule. Returns plain-language problems; empty means valid. */
export function validateRule(rule: unknown): string[] {
  if (!validateRuleShape(rule)) return describeErrors(validateRuleShape.errors);
  const r = rule as Rule;
  const pv = paramValidators.get(r.check);
  if (pv && !pv(r.params)) return describeErrors(pv.errors).map((m) => `params: ${m}`);
  if (r.check === "forbidden-pattern") {
    try {
      new RegExp(String(r.params.pattern), String(r.params.flags ?? ""));
    } catch (e) {
      return [`params.pattern is not a valid regular expression: ${(e as Error).message}`];
    }
  }
  if (r.check === "json-schema") {
    try {
      const s = { ...(r.params.schema as Record<string, unknown>) };
      delete s.$id;
      ajv.compile(s);
    } catch (e) {
      return [`params.schema is not a valid JSON Schema: ${(e as Error).message}`];
    }
  }
  return [];
}

/** Validate data against a JSON Schema supplied by a rule. */
export function validateAgainst(schema: Record<string, unknown>, data: unknown): string[] {
  const s = { ...schema };
  delete s.$id; // two rules with the same $id must not collide in the shared validator
  const v = ajv.compile(s);
  return v(data) ? [] : describeErrors(v.errors);
}
