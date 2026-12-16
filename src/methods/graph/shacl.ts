/**
 * ============================================================================
 * NEURO-SYMBOLIC METHOD 4 OF 8: KNOWLEDGE GRAPH CONSTRAINT VALIDATION (part 1)
 * ============================================================================
 *
 * RDF (Resource Description Framework) is the W3C standard for graphs written
 * as subject-predicate-object statements ("triples"). SHACL (Shapes Constraint
 * Language) is the W3C standard for constraints over RDF graphs, written as
 * "shapes": every decision must have a topic, every "answers" link must point
 * at a question, and so on.
 *
 * This file converts graphs to RDF and checks them with SHACL, using the
 * rdf-validate-shacl validator. It is used for two graphs:
 *
 *   1. The conversation memory of a space. Before any new memory item is
 *      stored, Keel builds the space's graph WITH the new items and validates
 *      it; nothing is stored if a shape is violated. The shapes are fixed in
 *      MEMORY_SHAPES below and are the same whatever backend stores the graph.
 *   2. The structure of a markdown output: its sections and the internal links
 *      between them, checked so that every link points at a section that exists.
 *
 * Constraints SHACL Core cannot express (at most one active decision per topic,
 * "replaces" must point at an item of the same kind that is still active) are
 * checked in code in the memory module, next to this.
 */
import rdf from "@zazuko/env/web.js";
import { Parser } from "n3";
import SHACLValidator from "rdf-validate-shacl";
import type { MarkdownStructure } from "../extraction/markdown.js";
import type { GraphEdge, GraphNode } from "./store.js";

const NS = "urn:keel:";
const C = (name: string) => `${NS}class:${name}`;
const P = (name: string) => `${NS}prop:${name}`;
const I = (id: string) => `${NS}item:${encodeURIComponent(id)}`;
const lit = (v: unknown) => JSON.stringify(String(v));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The SHACL shapes for conversation memory, in Turtle. Published as a resource too. */
export const MEMORY_SHAPES = `@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix k: <${NS}class:> .
@prefix p: <${NS}prop:> .
@prefix s: <${NS}shape:> .

s:Item a sh:NodeShape ; sh:targetClass k:Item ;
  sh:property [ sh:path p:text ; sh:minCount 1 ; sh:maxCount 1 ; sh:datatype xsd:string ; sh:minLength 3 ;
                sh:message "item|every memory item needs one text of at least 3 characters" ] ;
  sh:property [ sh:path p:statedBy ; sh:minCount 1 ; sh:maxCount 1 ; sh:in ( "user" "assistant" ) ;
                sh:message "item|stated_by must be user or assistant" ] ;
  sh:property [ sh:path p:status ; sh:minCount 1 ; sh:maxCount 1 ;
                sh:in ( "active" "superseded" "retired" "open" "answered" ) ;
                sh:message "item|status must be active, superseded, retired, open or answered" ] ;
  sh:property [ sh:path p:replaces ; sh:class k:Item ;
                sh:message "replaces|replaces must point at an existing memory item" ] ;
  sh:property [ sh:path p:corrects ; sh:class k:Item ;
                sh:message "corrects|corrects must point at an existing memory item" ] ;
  sh:property [ sh:path p:answers ; sh:class k:Question ;
                sh:message "answers|answers must point at an existing question" ] ;
  sh:property [ sh:path p:about ; sh:class k:Term ;
                sh:message "about|about must name a term that has been recorded" ] .

s:Decision a sh:NodeShape ; sh:targetClass k:Decision ;
  sh:property [ sh:path p:topic ; sh:minCount 1 ; sh:maxCount 1 ; sh:minLength 2 ;
                sh:message "topic|a decision needs a short topic (what it decides)" ] .

s:Term a sh:NodeShape ; sh:targetClass k:Term ;
  sh:property [ sh:path p:name ; sh:minCount 1 ; sh:maxCount 1 ; sh:minLength 1 ;
                sh:message "name|a term needs a name" ] ;
  sh:property [ sh:path p:definition ; sh:minCount 1 ; sh:maxCount 1 ; sh:minLength 3 ;
                sh:message "definition|a term needs a definition" ] .

s:Correction a sh:NodeShape ; sh:targetClass k:Correction ;
  sh:property [ sh:path p:avoid ; sh:minCount 1 ;
                sh:message "avoid|a correction needs at least one phrase to avoid, so outputs can be checked against it" ] .

s:Question a sh:NodeShape ; sh:targetClass k:Question ;
  sh:property [ sh:path p:status ; sh:in ( "open" "answered" "retired" ) ;
                sh:message "status|a question is open, answered or retired" ] .
`;

/** Memory graph as Turtle. Links whose target is unknown keep the target IRI, so SHACL sees a node without a class. */
export function memoryToTurtle(nodes: GraphNode[], edges: Array<Pick<GraphEdge, "from" | "type" | "to">>): string {
  const out: string[] = [];
  for (const n of nodes) {
    const parts = [`a <${C("Item")}>`, `a <${C(cap(n.kind))}>`, `<${P("status")}> ${lit(n.status)}`];
    for (const [k, v] of Object.entries(n.props)) {
      const prop = k === "stated_by" ? "statedBy" : k;
      if (Array.isArray(v)) for (const x of v) parts.push(`<${P(prop)}> ${lit(x)}`);
      else if (v !== undefined && v !== null && typeof v !== "object") parts.push(`<${P(prop)}> ${lit(v)}`);
    }
    out.push(`<${I(n.id)}> ${parts.join(" ;\n  ")} .`);
  }
  for (const e of edges) out.push(`<${I(e.from)}> <${P(e.type)}> <${I(e.to)}> .`);
  return out.join("\n");
}

function dataset(turtle: string) {
  const ds = rdf.dataset();
  for (const q of new Parser().parse(turtle)) ds.add(q as never);
  return ds;
}

const memoryShapes = dataset(MEMORY_SHAPES);

export interface ShapeViolation {
  /** Item id the violation is about. */
  item: string;
  /** Which property ("topic", "answers", ...). */
  field: string;
  message: string;
  /** The offending value, when there is one (for example a missing target id). */
  value?: string;
}

const itemIdOf = (iri: string) => (iri.startsWith(`${NS}item:`) ? decodeURIComponent(iri.slice(`${NS}item:`.length)) : iri);

/** Validate a memory graph with SHACL. */
export async function validateMemory(nodes: GraphNode[], edges: Array<Pick<GraphEdge, "from" | "type" | "to">>): Promise<ShapeViolation[]> {
  const report = await new SHACLValidator(memoryShapes, { factory: rdf }).validate(dataset(memoryToTurtle(nodes, edges)));
  return report.results.map((r) => {
    const msg = r.message.map((m) => m.value).join(" ");
    const [field, message] = msg.includes("|") ? (msg.split("|", 2) as [string, string]) : ["item", msg || "violates a memory shape"];
    const value = r.value?.value;
    return { item: itemIdOf(r.focusNode?.value ?? ""), field, message, value: value ? itemIdOf(value) : undefined };
  });
}

/* ------------------------------------------------------------------------ */
/* Output structure: sections of a markdown output and internal links.       */
/* ------------------------------------------------------------------------ */

const S = (slug: string) => `${NS}section:${encodeURIComponent(slug)}`;
const OUTPUT_SHAPES = dataset(`@prefix sh: <http://www.w3.org/ns/shacl#> .
<${NS}shape:Link> a sh:NodeShape ; sh:targetSubjectsOf <${P("linksTo")}> ;
  sh:property [ sh:path <${P("linksTo")}> ; sh:class <${C("Section")}> ; sh:message "a link points at a heading that does not exist" ] .`);

/** Check that every #anchor link in a markdown output points at a heading in it. Returns the broken links. */
export async function brokenInternalLinks(md: MarkdownStructure): Promise<Array<{ from: string; anchor: string; line: number }>> {
  const lines: string[] = [];
  const topSlug = "(top)";
  lines.push(`<${S(topSlug)}> a <${C("Section")}> .`);
  for (const h of md.headings) lines.push(`<${S(h.slug)}> a <${C("Section")}> ; <${P("title")}> ${lit(h.text)} .`);
  // Which section each block belongs to.
  let current = topSlug;
  const lineOfLink = new Map<string, number>();
  md.blocks.forEach((b, i) => {
    const h = md.headings.find((x) => x.index === i);
    if (h) current = h.slug;
    for (const a of b.anchors) {
      lines.push(`<${S(current)}> <${P("linksTo")}> <${S(a)}> .`);
      lineOfLink.set(`${current}#${a}`, b.line);
    }
  });
  const report = await new SHACLValidator(OUTPUT_SHAPES, { factory: rdf }).validate(dataset(lines.join("\n")));
  return report.results.map((r) => {
    const from = decodeURIComponent((r.focusNode?.value ?? "").slice(`${NS}section:`.length));
    const anchor = decodeURIComponent((r.value?.value ?? "").slice(`${NS}section:`.length));
    return { from, anchor, line: lineOfLink.get(`${from}#${anchor}`) ?? 0 };
  });
}
