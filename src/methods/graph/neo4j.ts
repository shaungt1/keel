/**
 * Neo4j knowledge graph backend.
 *
 * Neo4j is a separate graph database program; the user runs it (installed
 * locally, in a container, or as a hosted service) and points Keel at it in
 * settings.json:
 *
 *   "graph": { "backend": "neo4j", "url": "neo4j://localhost:7687",
 *              "user": "neo4j", "passwordEnv": "KEEL_NEO4J_PASSWORD", "database": "neo4j" }
 *
 * The password is read from the named environment variable, never stored in
 * the settings file. Keel uses one node label (KeelItem) and one relationship
 * type (KEEL_LINK, with the link kind as a property), so no content can inject
 * a label or relationship name into a query; every value is a query parameter.
 */
import neo4j, { type Driver } from "neo4j-driver";
import type { GraphEdge, GraphNode, GraphStore } from "./store.js";

export interface Neo4jSettings {
  url: string;
  user: string;
  passwordEnv: string;
  database?: string;
}

export class Neo4jGraphStore implements GraphStore {
  readonly name = "neo4j";
  private driver?: Driver;
  constructor(private readonly cfg: Neo4jSettings) {}

  private getDriver(): Driver {
    const password = process.env[this.cfg.passwordEnv];
    if (password === undefined) throw new Error(`Neo4j password missing: set the environment variable ${this.cfg.passwordEnv}.`);
    this.driver ??= neo4j.driver(this.cfg.url, neo4j.auth.basic(this.cfg.user, password));
    return this.driver;
  }

  private async run<T = Record<string, unknown>>(query: string, params: Record<string, unknown> = {}): Promise<T[]> {
    const session = this.getDriver().session({ database: this.cfg.database });
    try {
      const r = await session.run(query, params);
      return r.records.map((rec) => rec.toObject() as T);
    } finally {
      await session.close();
    }
  }

  async init(): Promise<void> {
    await this.run("CREATE CONSTRAINT keel_item_id IF NOT EXISTS FOR (n:KeelItem) REQUIRE n.id IS UNIQUE");
    await this.run("CREATE INDEX keel_item_space IF NOT EXISTS FOR (n:KeelItem) ON (n.space)");
  }

  async close(): Promise<void> {
    await this.driver?.close();
  }

  async putNode(n: GraphNode): Promise<void> {
    await this.run(
      `MERGE (x:KeelItem {id: $id})
       ON CREATE SET x.space = $space, x.kind = $kind, x.created_at = $created_at
       SET x.status = $status, x.props = $props, x.updated_at = $updated_at`,
      { ...n, props: JSON.stringify(n.props) },
    );
  }

  async putEdge(e: GraphEdge): Promise<void> {
    // The target may not exist (a dangling reference); validation reports it, so
    // the link is only created when both ends exist.
    await this.run(
      `MATCH (a:KeelItem {id: $from}), (b:KeelItem {id: $to})
       MERGE (a)-[l:KEEL_LINK {type: $type}]->(b)
       ON CREATE SET l.space = $space, l.created_at = $created_at`,
      { ...e },
    );
  }

  async setStatus(id: string, status: string, updatedAt: string): Promise<void> {
    await this.run("MATCH (x:KeelItem {id: $id}) SET x.status = $status, x.updated_at = $updatedAt", { id, status, updatedAt });
  }

  private toNode(r: Record<string, unknown>): GraphNode {
    return {
      id: String(r.id),
      space: String(r.space),
      kind: String(r.kind),
      status: String(r.status),
      props: JSON.parse(String(r.props ?? "{}")) as Record<string, unknown>,
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    };
  }

  async getNode(id: string): Promise<GraphNode | undefined> {
    const rows = await this.run<{ x: { properties: Record<string, unknown> } }>("MATCH (x:KeelItem {id: $id}) RETURN x", { id });
    return rows[0] ? this.toNode(rows[0].x.properties) : undefined;
  }

  async listNodes(space: string, filter: { kinds?: string[]; statuses?: string[] } = {}): Promise<GraphNode[]> {
    const rows = await this.run<{ x: { properties: Record<string, unknown> } }>(
      `MATCH (x:KeelItem {space: $space})
       WHERE ($kinds IS NULL OR x.kind IN $kinds) AND ($statuses IS NULL OR x.status IN $statuses)
       RETURN x ORDER BY x.created_at DESC`,
      { space, kinds: filter.kinds?.length ? filter.kinds : null, statuses: filter.statuses?.length ? filter.statuses : null },
    );
    return rows.map((r) => this.toNode(r.x.properties));
  }

  async listEdges(space: string): Promise<GraphEdge[]> {
    const rows = await this.run<{ from: string; to: string; type: string; created_at: string }>(
      "MATCH (a:KeelItem {space: $space})-[l:KEEL_LINK]->(b:KeelItem) RETURN a.id AS from, b.id AS to, l.type AS type, l.created_at AS created_at",
      { space },
    );
    return rows.map((r) => ({ space, from: r.from, to: r.to, type: r.type, created_at: r.created_at }));
  }

  async health(): Promise<{ ok: boolean; detail: string }> {
    try {
      const rows = await this.run<{ c: unknown }>("MATCH (x:KeelItem) RETURN count(x) AS c");
      return { ok: true, detail: `Neo4j at ${this.cfg.url}, ${String(rows[0]?.c ?? 0)} memory items` };
    } catch (e) {
      return { ok: false, detail: `Neo4j at ${this.cfg.url} cannot be used: ${(e as Error).message}` };
    }
  }
}
