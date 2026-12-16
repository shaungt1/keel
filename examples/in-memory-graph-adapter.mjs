/**
 * A complete knowledge graph adapter that keeps everything in memory.
 *
 * It exists for two reasons: Keel's tests use it to prove that any backend
 * implementing the GraphStore interface works, and contributors can copy it as
 * the starting point for an adapter to another graph system.
 *
 * To use an adapter, set Keel's settings.json:
 *   "graph": { "backend": "module", "path": "/absolute/path/to/adapter.mjs", "options": { } }
 *
 * The module must export createGraphStore(options), returning (or resolving to)
 * an object with the methods below. Nothing is persisted here: memory is lost
 * when the server stops, so do not use this adapter for real work.
 */
export function createGraphStore(options = {}) {
  const nodes = new Map();
  const edges = [];
  return {
    name: options.name ?? "in-memory",
    async init() {},
    async close() {},
    async putNode(n) {
      nodes.set(n.id, structuredClone(n));
    },
    async putEdge(e) {
      if (!edges.some((x) => x.from === e.from && x.type === e.type && x.to === e.to)) edges.push({ ...e });
    },
    async setStatus(id, status, updatedAt) {
      const n = nodes.get(id);
      if (n) Object.assign(n, { status, updated_at: updatedAt });
    },
    async getNode(id) {
      return nodes.has(id) ? structuredClone(nodes.get(id)) : undefined;
    },
    async listNodes(space, filter = {}) {
      return [...nodes.values()]
        .filter((n) => n.space === space && (!filter.kinds?.length || filter.kinds.includes(n.kind)) && (!filter.statuses?.length || filter.statuses.includes(n.status)))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .map((n) => structuredClone(n));
    },
    async listEdges(space) {
      return edges.filter((e) => e.space === space).map((e) => ({ ...e }));
    },
    async health() {
      return { ok: true, detail: `in-memory adapter, ${nodes.size} memory items (not persisted)` };
    },
  };
}
