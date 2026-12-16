/**
 * Keel's home folder and settings, and the self-initialization step.
 *
 * Keel keeps everything in one folder, KEEL_HOME (default: a folder named
 * ".keel" in the user's home directory). The first time Keel starts, it creates
 * the folder, a settings file, a random signing key and the SQLite database by
 * itself, so a person installing Keel never runs a setup command.
 *
 * Keel never calls a language model. There is no model, provider or API-key
 * setting anywhere in this file, by design: all reasoning happens in the AI
 * assistant of the conversation that calls Keel's tool.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** Which knowledge graph backend stores the conversation memory. */
export type GraphConfig =
  | { backend: "builtin" }
  | { backend: "neo4j"; url: string; user: string; passwordEnv: string; database?: string }
  | { backend: "module"; path: string; options?: Record<string, unknown> };

export interface KeelSettings {
  graph: GraphConfig;
  limits: {
    /** Tool calls allowed per minute before Keel refuses (rate limiting, required by the MCP specification). */
    callsPerMinute: number;
    /** Largest output, in characters, Keel accepts for checking. */
    maxContentChars: number;
    /** Failed checks in a row before Keel tells the assistant to stop and ask the user. */
    maxRepairAttempts: number;
    /** Most memory items returned per kind by `start` and `recall`. */
    recallLimit: number;
    /** Most decisions turned into review questions for one check. */
    maxDecisionReviews: number;
  };
  claudeCode: {
    /** Stop hook: require a Keel receipt for every final reply. */
    requireReceiptForReplies: boolean;
    /** File patterns (relative to the project) whose Write needs a receipt for its exact content. */
    governedFiles: string[];
  };
}

export interface KeelConfig extends KeelSettings {
  home: string;
  settingsPath: string;
  dbPath: string;
  secretPath: string;
}

export const DEFAULT_SETTINGS: KeelSettings = {
  graph: { backend: "builtin" },
  limits: { callsPerMinute: 240, maxContentChars: 400_000, maxRepairAttempts: 3, recallLimit: 25, maxDecisionReviews: 5 },
  claudeCode: { requireReceiptForReplies: true, governedFiles: [] },
};

export function keelHome(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.KEEL_HOME ?? join(homedir(), ".keel"));
}

function paths(home: string) {
  return {
    home,
    settingsPath: join(home, "settings.json"),
    dbPath: join(home, "keel.db"),
    secretPath: join(home, "secret.key"),
  };
}

/** Read settings, filling anything missing from the defaults. Does not create files. */
export function loadConfig(home = keelHome()): KeelConfig {
  const p = paths(home);
  let raw: Partial<KeelSettings> = {};
  if (existsSync(p.settingsPath)) raw = JSON.parse(readFileSync(p.settingsPath, "utf8")) as Partial<KeelSettings>;
  return {
    ...p,
    graph: raw.graph ?? DEFAULT_SETTINGS.graph,
    limits: { ...DEFAULT_SETTINGS.limits, ...(raw.limits ?? {}) },
    claudeCode: { ...DEFAULT_SETTINGS.claudeCode, ...(raw.claudeCode ?? {}) },
  };
}

/**
 * Self-initialization: create KEEL_HOME, the settings file and the signing key
 * if they are missing. Safe to call on every start. The database and graph
 * tables are created by the ledger and the graph backend when they open.
 */
export function initHome(home = keelHome()): KeelConfig {
  const p = paths(home);
  mkdirSync(home, { recursive: true });
  if (!existsSync(p.settingsPath)) writeFileSync(p.settingsPath, JSON.stringify(DEFAULT_SETTINGS, null, 2) + "\n");
  if (!existsSync(p.secretPath)) {
    writeFileSync(p.secretPath, randomBytes(32));
    try {
      chmodSync(p.secretPath, 0o600);
    } catch {
      /* Windows ignores POSIX modes */
    }
  }
  return loadConfig(home);
}

export function readSecret(cfg: KeelConfig): Buffer {
  return readFileSync(cfg.secretPath);
}
