import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, type KeelSettings } from "../src/core/config.js";
import { Keel } from "../src/keel.js";

export function tempHome(settings?: Partial<KeelSettings>): string {
  const home = mkdtempSync(join(tmpdir(), "keel-test-"));
  if (settings) {
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, "settings.json"), JSON.stringify({ ...DEFAULT_SETTINGS, ...settings, limits: { ...DEFAULT_SETTINGS.limits, ...(settings.limits ?? {}) } }));
  }
  return home;
}

export async function openKeel(settings?: Partial<KeelSettings>): Promise<{ keel: Keel; home: string }> {
  const home = tempHome(settings);
  return { keel: await Keel.open(home), home };
}

export async function startSession(keel: Keel, space = "test-space"): Promise<string> {
  const r = await keel.start({ space });
  return r.session!;
}

/** Propose rules and approve them as the user would from the terminal. */
export async function addRules(keel: Keel, session: string, rules: unknown[]): Promise<void> {
  const p = await keel.rules({ session, op: "propose", rules });
  if (!p.ok) throw new Error(p.summary);
  const { session: s, waiting } = keel.awaiting(session);
  keel.decide(s, waiting, "approve", "terminal");
}

export const text = (content: string, tags?: string[]) => ({ kind: "text" as const, format: "plain", content, tags });
export const mdArtifact = (content: string, tags?: string[]) => ({ kind: "artifact" as const, format: "markdown", content, tags });
