/**
 * The input and output schemas of the single `keel` tool (method 2: schema
 * validation of every call and every answer). The MCP SDK publishes them to
 * the host as JSON Schema, validates every call against the input schema
 * before Keel sees it, and validates Keel's structured answers against the
 * output schema.
 */
import * as z from "zod/v4";
import { ITEM_KINDS } from "../core/types.js";

export const ACTIONS = ["start", "check", "record", "recall", "rules", "status"] as const;
export const RULE_OPS = ["list", "catalogue", "propose", "approve", "retire", "use"] as const;

const output = z
  .object({
    kind: z.enum(["text", "artifact"]).describe('"text" for a chat reply, "artifact" for any separate piece of work (document, code, slides, diagram, data, web page).'),
    format: z.string().min(1).max(40).describe('How the content is written: "plain", "markdown", "json", "html", "svg", "code", or another short label.'),
    content: z.string().describe("The exact text you intend to deliver."),
    title: z.string().max(200).optional().describe("For artifacts: the title."),
    path: z.string().max(1000).optional().describe("For artifacts written to a file: the intended path."),
    tags: z.array(z.string().min(1).max(60)).max(20).optional().describe('Labels describing the situation, e.g. "yes-no-answer", "plain-explanation", "casual". Rules can target them.'),
  })
  .describe("The draft output to check.");

const reviewAnswer = z.object({
  id: z.string().describe("The review item id, as given by check."),
  verdict: z.enum(["pass", "fail", "not_applicable"]),
  quote: z.string().optional().describe("Required for pass: the exact passage of the output that satisfies the item."),
  note: z.string().optional().describe("Required for fail and not_applicable: why."),
});

const item = z.object({
  kind: z.enum(ITEM_KINDS).describe("correction | decision | term | question | claim"),
  text: z.string().min(3).describe("The item in plain words."),
  stated_by: z.enum(["user", "assistant"]).describe("Who said it. Use assistant for your own suggestions."),
  confirmed_by_user: z.boolean().optional().describe("For items stated by the assistant: the user explicitly agreed."),
  topic: z.string().optional().describe("decision: what it decides, in a few words (one active decision per topic)."),
  name: z.string().optional().describe("term: the term."),
  definition: z.string().optional().describe("term: its definition."),
  aliases: z.array(z.string()).optional().describe("term: other names for the same thing."),
  avoid: z.array(z.string()).optional().describe("correction: phrases that must not appear again. term: wrong spellings."),
  use: z.string().optional().describe("correction: what to say instead."),
  unless: z.string().optional().describe("correction: when the avoided phrase is acceptable after all."),
  keywords: z.array(z.string()).optional().describe("Extra words that help recall find this item."),
  source: z.string().optional().describe("claim: where the fact comes from."),
  replaces: z.string().optional().describe("Id of an active item of the same kind that this one supersedes."),
  answers: z.string().optional().describe("Id of an open question this answers."),
  corrects: z.string().optional().describe("correction: id of the item it corrects."),
  about: z.array(z.string()).optional().describe("Names of recorded terms this item is about."),
});

export const inputSchema = z.object({
  action: z.enum(ACTIONS).describe("What to do: start | check | record | recall | rules | status."),
  space: z.string().optional().describe("start, status: the project or topic name whose rules and memory to use."),
  label: z.string().max(200).optional().describe("start: a label for this conversation."),
  rule_sets: z.array(z.string()).optional().describe("start: extra existing rule sets this space should use."),
  session: z.string().optional().describe("Every action except start: the session id returned by start."),
  output: output.optional(),
  review: z.array(reviewAnswer).optional().describe("check: your answers to the review items of a previous check of this output."),
  previous_delivered: z.string().optional().describe("check: the last reply you actually delivered, for the audit."),
  items: z.array(item).max(50).optional().describe("record: memory items to store."),
  query: z.string().optional().describe("recall: what you need to know about."),
  terms: z.array(z.string()).optional().describe("recall: term names to look up."),
  kinds: z.array(z.enum(ITEM_KINDS)).optional().describe("recall: limit to these kinds."),
  include_history: z.boolean().optional().describe("recall: also return earlier versions that matches replaced."),
  op: z.enum(RULE_OPS).optional().describe("rules: list | catalogue | propose | approve | retire | use."),
  rules: z.array(z.record(z.string(), z.unknown())).max(50).optional().describe("rules/propose: rule definitions (see op catalogue)."),
  ids: z.array(z.string()).optional().describe("rules/approve or retire: rule ids; leave out to approve everything waiting."),
  rule_set: z.string().optional().describe("rules/propose: target rule set (default: the space's own); rules/use: a rule set to add to the space."),
});

const finding = z.object({
  source: z.string(),
  severity: z.enum(["error", "warning"]),
  method: z.string(),
  where: z.string().optional(),
  problem: z.string(),
  fix: z.string(),
});

export const outputSchema = z.object({
  action: z.string(),
  ok: z.boolean(),
  status: z.string(),
  summary: z.string(),
  next: z.string(),
  session: z.string().optional(),
  receipt: z.string().optional(),
  findings: z.array(finding).optional(),
  review: z.array(z.object({ id: z.string(), source: z.string(), question: z.string() })).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

export type KeelInput = z.infer<typeof inputSchema>;
