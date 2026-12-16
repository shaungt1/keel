/**
 * The knowledge graph storage interface, and the loader that picks a backend.
 *
 * Keel's conversation memory is a graph: memory items are nodes, and the
 * relationships between them (this decision replaces that one, this claim
 * answers that question, this item is about that term) are links. Keel's own
 * logic (recording, validation, recall, consistency checks) talks only to the
 * small interface below, so the storage system can be swapped:
 *
 *   builtin  SQLite tables in Keel's own database file. Created automatically.
 *   neo4j    A Neo4j graph database the user runs separately.
 *   module   Any other graph system, through an adapter module the user writes.
 *
 * Validation does not depend on the backend: Keel exports a space's graph from
 * whichever backend is in use, converts it to RDF and checks it with SHACL
 * itself, so every backend is held to exactly the same constraints.
 */
import { pathToFileURL } from "node:url";
import { isAbsolute, resolve } from "node:path";
import type { GraphConfig } from "../../core/config.js";
import type { DB } from "../../core/ledger.js";

export interface GraphNode {
  id: string;
  space: string;
  kind: string;
  status: string;
  /** Everything else about the item (text, stated_by, topic, ...). */
  props: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface GraphEdge {
  space: string;
  from: string;
  type: string;
  to: string;
  created_at: string;
}

export interface GraphStore {
  /** A short name shown in status: "builtin", "neo4j", or the adapter's own name. */
  readonly name: string;
  /** Create tables, indexes or constraints if missing. Called once at start. */
  init(): Promise<void>;
  close(): Promise<void>;
  /** Insert or replace a node. */
  putNode(node: GraphNode): Promise<void>;
  /** Insert a link if it does not already exist. */
  putEdge(edge: GraphEdge): Promise<void>;
  setStatus(id: string, status: string, updatedAt: string): Promise<void>;
  getNode(id: string): Promise<GraphNode | undefined>;
  listNodes(space: string, filter?: { kinds?: string[]; statuses?: string[] }): Promise<GraphNode[]>;
  /** Every link in a space. */
  listEdges(space: string): Promise<GraphEdge[]>;
  /** Can the backend be reached and used? */
  health(): Promise<{ ok: boolean; detail: string }>;
}

/** Create the configured backend. */
export async function openGraphStore(cfg: GraphConfig, db: DB, home: string): Promise<GraphStore> {
  if (cfg.backend === "builtin") {
    const { BuiltinGraphStore } = await import("./builtin.js");
    return new BuiltinGraphStore(db);
  }
  if (cfg.backend === "neo4j") {
    const { Neo4jGraphStore } = await import("./neo4j.js");
    return new Neo4jGraphStore(cfg);
  }
  if (cfg.backend === "module") {
    const path = isAbsolute(cfg.path) ? cfg.path : resolve(home, cfg.path);
    const mod = (await import(pathToFileURL(path).href)) as { createGraphStore?: (o?: Record<string, unknown>) => GraphStore | Promise<GraphStore>; default?: unknown };
    const factory = mod.createGraphStore ?? (mod.default as typeof mod.createGraphStore);
    if (typeof factory !== "function") throw new Error(`The graph adapter module ${path} must export a function named createGraphStore.`);
    return await factory(cfg.options);
  }
  throw new Error(`Unknown graph backend in settings: ${JSON.stringify(cfg)}`);
}
