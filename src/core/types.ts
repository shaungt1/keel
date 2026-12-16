/**
 * Shared types for Keel.
 *
 * Keel works on the OUTPUT of an AI assistant inside an ordinary conversation.
 * An output is either a text reply (what the assistant is about to say in the
 * chat) or an artifact (a separate piece of work such as a document, a code
 * file, a diagram, a data file or a web page). The assistant hands its draft
 * output to Keel through the single `keel` tool; Keel checks it and answers
 * with findings, a review checklist, or a receipt.
 */

/** The two kinds of output an assistant produces. */
export type OutputKind = "text" | "artifact";

/** A draft output submitted for checking. */
export interface Output {
  kind: OutputKind;
  /**
   * How the content is written: "plain", "markdown", "json", "html", "svg",
   * "code" or any other short label. Rules can target formats.
   */
  format: string;
  /** The exact text the assistant intends to deliver. */
  content: string;
  /** For artifacts: a human title. */
  title?: string;
  /** For artifacts written to disk: the intended file path. */
  path?: string;
  /**
   * Free labels the assistant attaches to describe the situation, such as
   * "yes-no-answer" or "plain-explanation". Rules can target tags.
   */
  tags?: string[];
}

export type Severity = "error" | "warning";

/** One problem Keel found, always with the fix the assistant should make. */
export interface Finding {
  /** Which rule or memory item produced it. */
  source: string;
  severity: Severity;
  /** The neuro-symbolic method that found it. */
  method: MethodName;
  /** Where in the output (a heading, a line, a quoted phrase) when known. */
  where?: string;
  problem: string;
  fix: string;
}

/** One item the assistant must review itself and answer with a quotation. */
export interface ReviewItem {
  id: string;
  source: string;
  question: string;
}

/** The assistant's answer to one review item. */
export interface ReviewAnswer {
  id: string;
  verdict: "pass" | "fail" | "not_applicable";
  /** For "pass": the exact passage of the output that satisfies the item. */
  quote?: string;
  /** For "fail" or "not_applicable": why. */
  note?: string;
}

/** Names of the eight neuro-symbolic methods, used to label findings. */
export type MethodName =
  | "rule-base"
  | "schema"
  | "extraction"
  | "knowledge-graph"
  | "runtime-verification"
  | "grounded-review"
  | "repair"
  | "shield";

/** Kinds of memory item in the conversation knowledge graph. */
export const ITEM_KINDS = ["correction", "decision", "term", "question", "claim"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Who stated a memory item. */
export type StatedBy = "user" | "assistant";

export type ItemStatus = "active" | "superseded" | "retired" | "open" | "answered";
