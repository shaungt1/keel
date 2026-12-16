/**
 * The ledger: Keel's own SQLite database in KEEL_HOME.
 *
 * The ledger holds everything that must be trustworthy and must survive a
 * restart, whatever knowledge graph backend is chosen: spaces (a named project
 * or topic that conversations share), sessions (one conversation's use of a
 * space), rules and their approval status, every check with its findings,
 * receipts for outputs that passed, and the event trace that runtime
 * verification reads.
 *
 * The built-in knowledge graph backend stores its nodes and links in the same
 * file, in separate tables (see the built-in graph backend).
 */
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Finding } from "./types.js";
import { now } from "./util.js";

export type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS spaces (
  name TEXT PRIMARY KEY,
  rule_sets TEXT NOT NULL,          -- JSON array of rule-set names in use
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  space TEXT NOT NULL,
  label TEXT,
  state TEXT NOT NULL,              -- runtime-verification state
  failed_in_a_row INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rules (
  id TEXT NOT NULL,
  rule_set TEXT NOT NULL,
  json TEXT NOT NULL,               -- the rule definition
  status TEXT NOT NULL,             -- pending | approved | rejected | retired | retire-pending
  origin TEXT NOT NULL,             -- package | proposed
  proposed_in TEXT,                 -- session id
  decided_by TEXT,                  -- package | form | terminal
  created_at TEXT NOT NULL,
  decided_at TEXT,
  PRIMARY KEY (rule_set, id)
);
CREATE TABLE IF NOT EXISTS checks (
  id TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  space TEXT NOT NULL,
  hash TEXT NOT NULL,
  kind TEXT NOT NULL,
  format TEXT NOT NULL,
  title TEXT,
  status TEXT NOT NULL,             -- passed | failed | needs-review | escalated
  findings TEXT NOT NULL,           -- JSON array of Finding
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
  token TEXT PRIMARY KEY,
  session TEXT NOT NULL,
  space TEXT NOT NULL,
  hash TEXT NOT NULL,
  check_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS receipts_hash ON receipts (hash);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session TEXT,
  space TEXT,
  type TEXT NOT NULL,
  data TEXT,
  created_at TEXT NOT NULL
);
`;

export function openLedger(path: string): DB {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(SCHEMA);
  return db;
}

export function logEvent(db: DB, type: string, opts: { session?: string; space?: string; data?: unknown } = {}): void {
  db.prepare("INSERT INTO events (session, space, type, data, created_at) VALUES (?, ?, ?, ?, ?)").run(
    opts.session ?? null,
    opts.space ?? null,
    type,
    opts.data === undefined ? null : JSON.stringify(opts.data),
    now(),
  );
}

export interface SessionRow {
  id: string;
  space: string;
  label: string | null;
  state: string;
  failed_in_a_row: number;
  created_at: string;
  last_seen: string;
}

export function getSession(db: DB, id: string): SessionRow | undefined {
  return db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
}

export function ensureSpace(db: DB, name: string): string[] {
  const row = db.prepare("SELECT rule_sets FROM spaces WHERE name = ?").get(name) as { rule_sets: string } | undefined;
  if (row) return JSON.parse(row.rule_sets) as string[];
  const sets = ["core", name];
  db.prepare("INSERT INTO spaces (name, rule_sets, created_at) VALUES (?, ?, ?)").run(name, JSON.stringify(sets), now());
  return sets;
}

export function spaceRuleSets(db: DB, name: string): string[] {
  return ensureSpace(db, name);
}

export function setSpaceRuleSets(db: DB, name: string, sets: string[]): void {
  db.prepare("UPDATE spaces SET rule_sets = ? WHERE name = ?").run(JSON.stringify([...new Set(sets)]), name);
}

export interface CheckRow {
  id: string;
  session: string;
  space: string;
  hash: string;
  kind: string;
  format: string;
  title: string | null;
  status: string;
  findings: string;
  created_at: string;
}

export function recordCheck(db: DB, row: Omit<CheckRow, "findings" | "created_at"> & { findings: Finding[] }): void {
  db.prepare("INSERT INTO checks (id, session, space, hash, kind, format, title, status, findings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    row.id,
    row.session,
    row.space,
    row.hash,
    row.kind,
    row.format,
    row.title,
    row.status,
    JSON.stringify(row.findings),
    now(),
  );
}

export function hasReceiptForHash(db: DB, hash: string, space?: string): boolean {
  const row = space
    ? db.prepare("SELECT 1 FROM receipts WHERE hash = ? AND space = ? LIMIT 1").get(hash, space)
    : db.prepare("SELECT 1 FROM receipts WHERE hash = ? LIMIT 1").get(hash);
  return Boolean(row);
}
