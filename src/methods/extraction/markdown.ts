/**
 * Markdown structure extraction, used by the extraction checks and by the
 * output-structure graph. It turns markdown text into a flat list of blocks
 * (headings, paragraphs, lists, tables, code) with their line numbers, plus
 * the internal links (#anchor) each block contains.
 */
import type { Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

export interface Block {
  type: "heading" | "paragraph" | "list" | "table" | "code" | "other";
  depth?: number;
  text: string;
  line: number;
  anchors: string[];
}

export interface Heading {
  text: string;
  depth: number;
  slug: string;
  line: number;
  /** Index of the heading in the block list. */
  index: number;
}

export interface MarkdownStructure {
  blocks: Block[];
  headings: Heading[];
}

function textOf(node: unknown): string {
  const n = node as { value?: string; children?: unknown[] };
  if (typeof n.value === "string") return n.value;
  return (n.children ?? []).map(textOf).join("");
}

function anchorsOf(node: unknown, out: string[] = []): string[] {
  const n = node as { type?: string; url?: string; children?: unknown[] };
  if (n.type === "link" && typeof n.url === "string" && n.url.startsWith("#")) out.push(decodeURIComponent(n.url.slice(1)));
  for (const c of n.children ?? []) anchorsOf(c, out);
  return out;
}

/** GitHub-style heading slug: lower case, punctuation removed, spaces to hyphens, repeats numbered. */
export function slugger() {
  const counts = new Map<string, number>();
  return (text: string) => {
    const base = text
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/\s/g, "-");
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };
}

/** Blank out leading YAML frontmatter (kept as empty lines so line numbers stay right). */
function stripFrontmatter(text: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  return m ? m[0].replace(/[^\n]/g, "") + text.slice(m[0].length) : text;
}

export function parseMarkdown(text: string): MarkdownStructure {
  const tree = fromMarkdown(stripFrontmatter(text), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }) as Root;
  const slug = slugger();
  const blocks: Block[] = [];
  const headings: Heading[] = [];
  const kind = (n: RootContent): Block["type"] =>
    n.type === "heading" ? "heading" : n.type === "paragraph" ? "paragraph" : n.type === "list" ? "list" : n.type === "table" ? "table" : n.type === "code" ? "code" : "other";
  for (const n of tree.children) {
    const b: Block = { type: kind(n), text: textOf(n), line: n.position?.start.line ?? 0, anchors: anchorsOf(n) };
    if (n.type === "heading") {
      b.depth = n.depth;
      headings.push({ text: b.text, depth: n.depth, slug: slug(b.text), line: b.line, index: blocks.length });
    }
    blocks.push(b);
  }
  return { blocks, headings };
}
