/** Small helpers shared across Keel. */
import { createHash, randomBytes } from "node:crypto";

export const now = () => new Date().toISOString();

/** A short random identifier with a readable prefix, for example "dec_4f1c9a2b". */
export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(4).toString("hex")}`;
}

/**
 * Normalize output text before hashing, so the hash matches what a host shows:
 * line endings become "\n", trailing spaces on each line are removed, and
 * leading and trailing blank space is trimmed.
 */
export function normalizeContent(text: string): string {
  return text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/[ \t]+$/, "")).join("\n").trim();
}

export function contentHash(text: string): string {
  return createHash("sha256").update(normalizeContent(text)).digest("hex");
}

/** Lower-case, collapse whitespace: used to compare names, topics and quotes. */
export function fold(text: string): string {
  return text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Find a phrase in text: case-insensitive, and whole-word when the phrase starts and ends with word characters. */
export function findPhrase(text: string, phrase: string, caseSensitive = false): { index: number; match: string } | undefined {
  const p = phrase.trim();
  if (!p) return undefined;
  const left = /^\w/.test(p) ? "\\b" : "";
  const right = /\w$/.test(p) ? "\\b" : "";
  const re = new RegExp(`${left}${escapeRegex(p).replace(/\s+/g, "\\s+")}${right}`, caseSensitive ? "" : "i");
  const m = re.exec(text);
  return m ? { index: m.index, match: m[0] } : undefined;
}

/** The line number (from 1) of a character index, for "where" in findings. */
export function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

const STOP = new Set(
  "the a an and or but of to in on at for with by from as is are was were be been it this that these those we you i he she they them our your their my not no yes do does did can could should would will just so if then than into about over under what which who how when where why there here have has had more most some any all each other also only very".split(
    " ",
  ),
);

/** Content words of a text, for matching memory items. */
export function keywords(text: string): string[] {
  return [...new Set(fold(text).split(/[^a-z0-9\-']+/).filter((w) => w.length >= 3 && !STOP.has(w)))];
}

export const SPACE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
