/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 6 OF 8: GROUNDED REVIEW BY THE SAME ASSISTANT
 * ============================================================================
 *
 * What it is: some requirements need judgement ("is every term defined on
 * first use?", "does this agree with the decision on storage?"). A common
 * pattern, "LLM-as-a-judge", sends the output to a second model. Keel never
 * calls a model. Instead it gives the review questions to the assistant that
 * wrote the output (the language model already in the conversation), and
 * grounds every answer symbolically:
 *
 *   - a "pass" must quote the exact passage of the output that satisfies the
 *     question, and Keel checks that the quote really appears in the output
 *     (ignoring case and spacing differences);
 *   - "not_applicable" needs a reason;
 *   - "fail" becomes an error finding, so the output cannot pass until it is
 *     rewritten and checked again.
 *
 * A quote the output does not contain is rejected, so the assistant cannot
 * pass an item by assertion alone. What this cannot prove is that the quoted
 * passage really satisfies the question; that judgement stays with the model,
 * and the quote makes it inspectable by the user.
 */
import type { Finding, ReviewAnswer, ReviewItem } from "../../core/types.js";
import { fold } from "../../core/util.js";

export interface ReviewOutcome {
  /** Items with no answer yet: the assistant must answer them. */
  unanswered: ReviewItem[];
  findings: Finding[];
  /** Items answered and verified. */
  verified: Array<{ id: string; verdict: string; quote?: string; note?: string }>;
}

export function gradeReview(items: ReviewItem[], answers: ReviewAnswer[] | undefined, content: string): ReviewOutcome {
  const byId = new Map((answers ?? []).map((a) => [a.id, a]));
  const text = fold(content);
  const out: ReviewOutcome = { unanswered: [], findings: [], verified: [] };
  for (const item of items) {
    const a = byId.get(item.id);
    if (!a) {
      out.unanswered.push(item);
      continue;
    }
    if (a.verdict === "pass") {
      const q = fold(a.quote ?? "");
      if (q.length < 3) {
        out.findings.push({ source: item.source, severity: "error", method: "grounded-review", problem: `Review item ${item.id} was passed without a quote.`, fix: "Answer pass only with an exact quote from the output." });
      } else if (!text.includes(q)) {
        out.findings.push({
          source: item.source,
          severity: "error",
          method: "grounded-review",
          problem: `The quote given for review item ${item.id} does not appear in the output: "${a.quote}".`,
          fix: "Quote the output exactly (copy the passage), or answer fail and rewrite the output.",
        });
      } else out.verified.push({ id: item.id, verdict: "pass", quote: a.quote });
    } else if (a.verdict === "not_applicable") {
      if (!a.note || a.note.trim().length < 5)
        out.findings.push({ source: item.source, severity: "error", method: "grounded-review", problem: `Review item ${item.id} was marked not applicable without a reason.`, fix: "Give a short reason in note." });
      else out.verified.push({ id: item.id, verdict: "not_applicable", note: a.note });
    } else {
      out.findings.push({
        source: item.source,
        severity: "error",
        method: "grounded-review",
        problem: `Review item ${item.id} failed: ${item.question}${a.note ? ` (your note: ${a.note})` : ""}`,
        fix: "Rewrite the output so it satisfies this item, then check again.",
      });
    }
  }
  return out;
}
