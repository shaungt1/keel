/**
 * Built-in knowledge graph backend: two tables in Keel's own SQLite file.
 * Nothing to install or run; the tables are created on first start.
 */
import type { DB } from "../../core/ledger.js";
import type { GraphEdge, GraphNode, GraphStore } from "./store.js";

export class BuiltinGraphStore implements GraphStore {
  readonly name = "builtin";
  constructor(private readonly db: DB) {}

  async init(): Promise<void> {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS graph_nodes (
        id TEXT PRIMARY KEY,
        space TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        props TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS graph_nodes_space ON graph_nodes (space, kind, status);
      CREATE TABLE IF NOT EXISTS graph_edges (
        space TEXT NOT NULL,
        from_id TEXT NOT NULL,
        type TEXT NOT NULL,
        to_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (from_id, type, to_id)
      );
      CREATE INDEX IF NOT EXISTS graph_edges_space ON graph_edges (space);
    `);
  }

  async close(): Promise<void> {
    /* the ledger owns the database connection */
  }

  async putNode(n: GraphNode): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO graph_nodes (id, space, kind, status, props, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET status = excluded.status, props = excluded.props, updated_at = excluded.updated_at`,
      )
      .run(n.id, n.space, n.kind, n.status, JSON.stringify(n.props), n.created_at, n.updated_at);
  }

  async putEdge(e: GraphEdge): Promise<void> {
    this.db.prepare("INSERT OR IGNORE INTO graph_edges (space, from_id, type, to_id, created_at) VALUES (?, ?, ?, ?, ?)").run(e.space, e.from, e.type, e.to, e.created_at);
  }

  async setStatus(id: string, status: string, updatedAt: string): Promise<void> {
    this.db.prepare("UPDATE graph_nodes SET status = ?, updated_at = ? WHERE id = ?").run(status, updatedAt, id);
  }

  private row(r: { id: string; space: string; kind: string; status: string; props: string; created_at: string; updated_at: string }): GraphNode {
    return { ...r, props: JSON.parse(r.props) as Record<string, unknown> };
  }

  async getNode(id: string): Promise<GraphNode | undefined> {
    const r = this.db.prepare("SELECT * FROM graph_nodes WHERE id = ?").get(id) as Parameters<BuiltinGraphStore["row"]>[0] | undefined;
    return r ? this.row(r) : undefined;
  }

  async listNodes(space: string, filter: { kinds?: string[]; statuses?: string[] } = {}): Promise<GraphNode[]> {
    const where = ["space = ?"];
    const args: unknown[] = [space];
    if (filter.kinds?.length) {
      where.push(`kind IN (${filter.kinds.map(() => "?").join(",")})`);
      args.push(...filter.kinds);
    }
    if (filter.statuses?.length) {
      where.push(`status IN (${filter.statuses.map(() => "?").join(",")})`);
      args.push(...filter.statuses);
    }
    const rows = this.db.prepare(`SELECT * FROM graph_nodes WHERE ${where.join(" AND ")} ORDER BY created_at DESC`).all(...args) as Parameters<BuiltinGraphStore["row"]>[0][];
    return rows.map((r) => this.row(r));
  }

  async listEdges(space: string): Promise<GraphEdge[]> {
    const rows = this.db.prepare("SELECT space, from_id, type, to_id, created_at FROM graph_edges WHERE space = ?").all(space) as Array<{ space: string; from_id: string; type: string; to_id: string; created_at: string }>;
    return rows.map((r) => ({ space: r.space, from: r.from_id, type: r.type, to: r.to_id, created_at: r.created_at }));
  }

  async health(): Promise<{ ok: boolean; detail: string }> {
    const n = (this.db.prepare("SELECT count(*) AS c FROM graph_nodes").get() as { c: number }).c;
    return { ok: true, detail: `SQLite tables in Keel's database, ${n} memory items` };
  }
}
