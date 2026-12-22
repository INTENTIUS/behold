// The browser engines the folder page's real-browser suites drive: Chromium as the shot launcher finds it, and
// Playwright's Firefox and WebKit. An engine that does not launch is skipped, saying which and why, unless
// BEHOLD_REQUIRE_ENGINES (CI sets it) names it: then the suite fails instead of skipping silently (behold#1326).
import { createRequire } from "node:module";
import { join } from "node:path";
import { launchShotBrowser } from "./shot.ts";

export const ENGINES = ["chromium", "firefox", "webkit"] as const;
export type Engine = (typeof ENGINES)[number];

/* eslint-disable @typescript-eslint/no-explicit-any */
export type EngineBrowser = { newContext(o?: object): Promise<any>; close(): Promise<void>; version(): string };

/** The engines this run must drive: a comma list in BEHOLD_REQUIRE_ENGINES, or `all`. */
export function requiredEngines(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const v = (env.BEHOLD_REQUIRE_ENGINES ?? "").trim();
  return new Set(v === "all" ? ENGINES : v.split(",").map((s) => s.trim()).filter(Boolean));
}

/** A launched engine, or the first line of why it did not launch. */
export async function launchEngine(name: Engine): Promise<EngineBrowser | string> {
  try {
    if (name === "chromium") return (await launchShotBrowser()).browser as unknown as EngineBrowser;
    const root = join(import.meta.dirname, "..");
    const pw = createRequire(join(root, "package.json"))("playwright-core") as Record<string, { launch(): Promise<EngineBrowser> }>;
    return await pw[name]!.launch();
  } catch (e) {
    return String((e as Error).message).split("\n").find((l) => l.trim()) ?? "failed";
  }
}

/**
 * Launch `name` for a suite. Returns null, after saying which engine was not driven, when it does not launch and is
 * not required; throws when it is required.
 */
export async function engineOrSkip(suite: string, name: Engine): Promise<EngineBrowser | null> {
  const b = await launchEngine(name);
  if (typeof b !== "string") return b;
  if (requiredEngines().has(name)) throw new Error(`${suite}: ${name} is required (BEHOLD_REQUIRE_ENGINES) and does not launch here: ${b}`);
  console.warn(`${suite}: ${name} does not launch here (${b}), so it was not driven`);
  return null;
}
