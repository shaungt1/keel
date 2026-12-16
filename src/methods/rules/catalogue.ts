/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 1 OF 8: DECLARATIVE RULE BASE
 * ============================================================================
 *
 * What it is: rules are written as data (a declaration of WHAT must hold), not
 * as code or as prose instructions to a model. Each rule names one check type
 * from a fixed catalogue and gives that check's parameters. Keel's code runs
 * the check, so the same rule gives the same answer every time.
 *
 * How rules get written: the AI assistant in the conversation turns what the
 * user says ("never use bullet points when declining") into a rule from this
 * catalogue and proposes it through the `keel` tool. That is the neural half:
 * the language model translates intent into a formal rule. Keel then validates
 * the rule against the catalogue's schemas (method 2) and the user approves it
 * (method 8) before it is enforced. No second model is involved: the drafting
 * is done by the same assistant the user is talking to.
 *
 * The catalogue is deliberately small. Every check type below is either fully
 * mechanical, or ("review") a question the assistant must answer with an exact
 * quotation that Keel verifies (method 6).
 */
import type { OutputKind, Severity } from "../../core/types.js";

export const CHECK_TYPES = [
  "forbidden-phrases",
  "forbidden-pattern",
  "required-phrases",
  "allowed-replies",
  "max-length",
  "required-sections",
  "no-empty-sections",
  "lists-introduced",
  "internal-links-resolve",
  "json-schema",
  "review",
] as const;
export type CheckType = (typeof CHECK_TYPES)[number];

/** A rule, exactly as stored and as proposed by the assistant. */
export interface Rule {
  /** Short identifier in lower case with hyphens, unique within its rule set. */
  id: string;
  /** What the rule means, in plain words, as the user would say it. */
  description: string;
  check: CheckType;
  params: Record<string, unknown>;
  /** When the rule applies. Omitted fields mean "any". */
  applies_to?: {
    kinds?: OutputKind[];
    formats?: string[];
    /** The rule applies only when the output carries ALL of these tags. */
    tags?: string[];
  };
  severity?: Severity;
}

export interface CatalogueEntry {
  check: CheckType;
  method: "extraction" | "schema" | "knowledge-graph" | "grounded-review";
  summary: string;
  params: Record<string, unknown>;
  example: Rule;
}

const strings = { type: "array", minItems: 1, items: { type: "string", minLength: 1 } };

export const CATALOGUE: CatalogueEntry[] = [
  {
    check: "forbidden-phrases",
    method: "extraction",
    summary: "The output must not contain any of these phrases (case-insensitive, whole words, unless case_sensitive is true).",
    params: { type: "object", required: ["phrases"], additionalProperties: false, properties: { phrases: strings, case_sensitive: { type: "boolean" } } },
    example: { id: "no-hedging-openers", description: "Do not open with filler such as 'Great question'.", check: "forbidden-phrases", params: { phrases: ["great question", "I hope this helps"] } },
  },
  {
    check: "forbidden-pattern",
    method: "extraction",
    summary: "The output must not match this regular expression. flags may contain i, m, s or u.",
    params: {
      type: "object",
      required: ["pattern"],
      additionalProperties: false,
      properties: { pattern: { type: "string", minLength: 1 }, flags: { type: "string", pattern: "^[imsu]*$" } },
    },
    example: {
      id: "no-file-names-in-plain-explanations",
      description: "Plain explanations must not mention file names.",
      check: "forbidden-pattern",
      params: { pattern: "\\b[\\w-]+\\.(ts|js|json|md|py|sql)\\b", flags: "i" },
      applies_to: { kinds: ["text"], tags: ["plain-explanation"] },
    },
  },
  {
    check: "required-phrases",
    method: "extraction",
    summary: "Every one of these phrases must appear in the output.",
    params: { type: "object", required: ["phrases"], additionalProperties: false, properties: { phrases: strings, case_sensitive: { type: "boolean" } } },
    example: { id: "release-notes-have-upgrade-line", description: "Release notes say how to upgrade.", check: "required-phrases", params: { phrases: ["How to upgrade"] }, applies_to: { tags: ["release-notes"] } },
  },
  {
    check: "allowed-replies",
    method: "extraction",
    summary: "The whole output, ignoring surrounding spaces and a final full stop, must be exactly one of these replies (case-insensitive).",
    params: { type: "object", required: ["replies"], additionalProperties: false, properties: { replies: strings } },
    example: {
      id: "yes-no-questions-get-yes-or-no",
      description: "When the user asks a yes-or-no question, answer only Yes or No.",
      check: "allowed-replies",
      params: { replies: ["Yes", "No"] },
      applies_to: { kinds: ["text"], tags: ["yes-no-answer"] },
    },
  },
  {
    check: "max-length",
    method: "extraction",
    summary: "The output must not exceed the given number of words, characters or lines (give at least one).",
    params: {
      type: "object",
      minProperties: 1,
      additionalProperties: false,
      properties: { words: { type: "integer", minimum: 1 }, characters: { type: "integer", minimum: 1 }, lines: { type: "integer", minimum: 1 } },
    },
    example: { id: "short-chat-replies", description: "Casual replies stay under 150 words.", check: "max-length", params: { words: 150 }, applies_to: { kinds: ["text"], tags: ["casual"] } },
  },
  {
    check: "required-sections",
    method: "extraction",
    summary: "A markdown output must contain a heading with each of these titles (case-insensitive).",
    params: { type: "object", required: ["headings"], additionalProperties: false, properties: { headings: strings } },
    example: { id: "postmortem-sections", description: "Postmortems have Timeline, Cause and Actions sections.", check: "required-sections", params: { headings: ["Timeline", "Cause", "Actions"] }, applies_to: { formats: ["markdown"], tags: ["postmortem"] } },
  },
  {
    check: "no-empty-sections",
    method: "extraction",
    summary: "In a markdown output, every heading must be followed by some content before the next heading of the same or higher level.",
    params: { type: "object", additionalProperties: false, properties: {} },
    example: { id: "no-empty-sections", description: "No heading is left empty.", check: "no-empty-sections", params: {}, applies_to: { formats: ["markdown"] } },
  },
  {
    check: "lists-introduced",
    method: "extraction",
    summary: "In a markdown output, every list and table must be directly preceded by a paragraph that introduces it.",
    params: { type: "object", additionalProperties: false, properties: {} },
    example: { id: "introduce-lists-and-tables", description: "Never drop a list or table without describing it in prose first.", check: "lists-introduced", params: {}, applies_to: { formats: ["markdown"] } },
  },
  {
    check: "internal-links-resolve",
    method: "knowledge-graph",
    summary: "In a markdown output, every link to a heading in the same output (#anchor) must point at a heading that exists. Checked as a graph with SHACL.",
    params: { type: "object", additionalProperties: false, properties: {} },
    example: { id: "internal-links-resolve", description: "Links inside a document point at real headings.", check: "internal-links-resolve", params: {}, applies_to: { formats: ["markdown"] } },
  },
  {
    check: "json-schema",
    method: "schema",
    summary: "A JSON output must be valid against this JSON Schema (draft 2020-12).",
    params: { type: "object", required: ["schema"], additionalProperties: false, properties: { schema: { type: "object" } } },
    example: {
      id: "task-list-shape",
      description: "Task lists exported as JSON have a title and a list of tasks.",
      check: "json-schema",
      params: { schema: { type: "object", required: ["title", "tasks"], properties: { title: { type: "string" }, tasks: { type: "array" } } } },
      applies_to: { formats: ["json"], tags: ["task-list"] },
    },
  },
  {
    check: "review",
    method: "grounded-review",
    summary:
      "A question only judgement can answer. The assistant answers it for each output with pass, fail or not_applicable; a pass must quote the exact passage that satisfies it, and Keel verifies the quote exists.",
    params: { type: "object", required: ["question"], additionalProperties: false, properties: { question: { type: "string", minLength: 10 } } },
    example: {
      id: "terms-defined-on-first-use",
      description: "Define every technical term in plain words the first time it is used.",
      check: "review",
      params: { question: "Is every technical term defined in plain words the first time it appears? Quote the first definition." },
      applies_to: { kinds: ["artifact"] },
    },
  },
];

export const CATALOGUE_BY_CHECK = new Map(CATALOGUE.map((c) => [c.check, c]));

/** The JSON Schema every rule must satisfy (method 2 applied to the rules themselves). */
export const RULE_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  required: ["id", "description", "check", "params"],
  additionalProperties: false,
  properties: {
    id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{1,63}$" },
    description: { type: "string", minLength: 5, maxLength: 500 },
    check: { enum: [...CHECK_TYPES] },
    params: { type: "object" },
    severity: { enum: ["error", "warning"] },
    applies_to: {
      type: "object",
      additionalProperties: false,
      properties: {
        kinds: { type: "array", items: { enum: ["text", "artifact"] }, minItems: 1 },
        formats: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1 },
        tags: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1 },
      },
    },
  },
} as const;

/** The catalogue as plain text, for the assistant and for people. */
export function catalogueText(): string {
  return CATALOGUE.map(
    (c) =>
      `### ${c.check}\n${c.summary}\nParameters (JSON Schema): ${JSON.stringify(c.params)}\nExample rule: ${JSON.stringify(c.example)}`,
  ).join("\n\n");
}
