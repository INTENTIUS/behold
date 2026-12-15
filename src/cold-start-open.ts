/**
 * When `behold cold-start` opens behold in the browser, and where.
 *
 * The command is the front door. At a stop that needs judgment, and at the
 * end, it opens the page on the same recovery at the step and folder in
 * question. `openAt` decides (pure); `serveFor` finds or starts the serve of
 * the directory; `openUrl` hands the address to the system's opener.
 *
 * Judgment means something to look at:
 *   - a match with more than one candidate,
 *   - an edit whose diff is over about 20 lines,
 *   - a plan with changes to read,
 *   - a generated-code diff,
 *   - the end: the recovered estate, with the report.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { relative } from "node:path";
import { findServe, type ServeEntry } from "./serve-registry.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { coldStartHash } from "../web/cold-start-handoff.js";

/** The lines of a diff past which an edit is worth reading in the page. */
export const LONG_DIFF = 20;

/** A stop, as the command reached it. */
export interface Stop {
  kind: "recovered" | "failed" | "usage" | "apply" | "hold" | "fix" | "pending";
  /** The step it is at: a COLD_START_STEPS id. */
  step: string;
  unit?: string;
  holds?: { code: string; unit?: string; detail?: string[]; choices?: { value: string }[] }[];
}

/** Where the command runs. */
export interface Face {
  /** stdout is a terminal. */
  tty: boolean;
  json: boolean;
  status: boolean;
  noOpen: boolean;
}

export type OpenDecision =
  /** Nothing to look at. */
  | { show: false }
  /** Something to look at: open the page at `hash` when `open`, else print the line that serves it. */
  | { show: true; open: boolean; step: string; unit: string; hash: string };

/** The diff lines of a hold's detail: the added and removed lines. */
export function diffLines(detail: string[] = []): number {
  return detail.filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)( |$)/.test(l)).length;
}

/** Whether a hold asks for a reading in the page. */
export function needsJudgment(h: NonNullable<Stop["holds"]>[number]): boolean {
  if (/^match\./.test(h.code)) return (h.choices ?? []).filter((c) => /^\d+$/.test(c.value)).length > 1;
  if (/^(changes|new)\./.test(h.code)) return true;
  if (/^(generate[.-]|generated-code\.)/.test(h.code)) return true;
  return diffLines(h.detail) > LONG_DIFF;
}

/** Open or not, and where. Pure. */
export function openAt(stop: Stop, face: Face): OpenDecision {
  let step = stop.step;
  let unit = stop.unit ?? "";
  if (stop.kind === "recovered") {
    step = "done";
    unit = "";
  } else if (stop.kind === "hold") {
    const h = (stop.holds ?? []).find(needsJudgment);
    if (!h) return { show: false };
    unit = h.unit ?? unit;
  } else return { show: false };
  const hash = coldStartHash(step, unit) as string;
  return { show: true, open: face.tty && !face.json && !face.status && !face.noOpen, step, unit, hash };
}

/** The line printed when the page is not opened. */
export function serveHint(projectDir: string, cwd = process.cwd(), invoked = "npx @intentius/behold"): string {
  const rel = relative(cwd, projectDir);
  return `See it in behold: ${invoked} serve ${rel === "" ? "." : rel.startsWith("..") ? projectDir : rel}`;
}

/** The same line for behold's image, where a command of the host is no help: serve goes after the image name. */
export const IMAGE_SERVE_HINT = "See it in behold: put serve . after the image name in the docker run line, then open http://127.0.0.1:4600 while the container runs.";

/** The system's opener, as `POST /api/project/reveal` picks it. */
export function opener(platform: NodeJS.Platform = process.platform): string {
  return platform === "darwin" ? "open" : platform === "win32" ? "explorer" : "xdg-open";
}

/** Hand a URL to the system's opener. Never waits on it and never fails the command. */
export function openUrl(url: string): void {
  try {
    const p = spawn(opener(), [url], { detached: true, stdio: "ignore" });
    p.on("error", () => undefined);
    p.unref();
  } catch {
    // no opener: the printed address still works
  }
}

/** Whether a port on the loopback is free. */
function portFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const s = createServer();
    s.once("error", () => done(false));
    s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
  });
}

/** The first free port from behold's default, 4600. */
export async function freePort(from = 4600, tries = 50): Promise<number> {
  for (let p = from; p < from + tries; p++) if (await portFree(p)) return p;
  return 0;
}

/**
 * The serve of `projectDir`: the one running (the per-user registry), or a new
 * `behold serve` started detached, so it outlives the command. `started` says
 * which; a new one is found through the registry once it listens.
 */
export async function serveFor(projectDir: string, opts: { waitMs?: number; argv1?: string } = {}): Promise<{ entry: ServeEntry; started: boolean } | { error: string }> {
  const running = findServe(projectDir);
  if (running) return { entry: running, started: false };
  const port = await freePort();
  if (!port) return { error: "No free port from 4600 up." };
  const entry = opts.argv1 ?? process.argv[1];
  if (!entry) return { error: "behold's own entry point is not known." };
  const child = spawn(process.execPath, [...process.execArgv, entry, "serve", projectDir, "--port", String(port)], { detached: true, stdio: "ignore", env: process.env });
  child.on("error", () => undefined);
  child.unref();
  const until = Date.now() + (opts.waitMs ?? 30_000);
  while (Date.now() < until) {
    const e = findServe(projectDir);
    if (e && e.pid === child.pid) return { entry: e, started: true };
    if (child.exitCode !== null) return { error: `behold serve stopped with status ${child.exitCode}.` };
    await new Promise((d) => setTimeout(d, 200));
  }
  return { error: "behold serve did not start in time." };
}

/** Serve the project and open the page at `hash`: the address opened, the serve's pid and whether this call started it. */
export type PageOpener = (projectDir: string, hash: string, opts?: { open?: boolean }) => Promise<{ url: string; pid: number; started: boolean } | { error: string }>;

/** The default opener: the running serve or a new one, then the system's opener unless `open: false`. */
export const openPage: PageOpener = async (projectDir, hash, opts = {}) => {
  const s = await serveFor(projectDir);
  if ("error" in s) return s;
  const url = `${s.entry.url}/${hash}`;
  if (opts.open !== false) openUrl(url);
  return { url, pid: s.entry.pid, started: s.started };
};

/**
 * Whether a browser can open here: a Linux box with no display cannot, nor an
 * SSH session with no display to forward to. Then the address is printed.
 */
export function canOpenBrowser(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): boolean {
  const display = !!(env.DISPLAY || env.WAYLAND_DISPLAY);
  if (platform !== "darwin" && platform !== "win32" && !display) return false;
  if (env.SSH_CONNECTION && !display) return false;
  return true;
}

/**
 * At a stop: open the page when the decision says so, else print the line
 * that serves it. Each place once per run (`opened` holds the hashes). The
 * hint goes to stderr under --json, so stdout stays one document.
 */
export async function offerPage(projectDir: string, stop: Stop, face: Face, io: { stdout: (t: string) => void; stderr: (t: string) => void; openPage?: PageOpener; invoked?: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; alive?: (pid: number) => boolean }, opened: Set<string>): Promise<void> {
  const d = openAt(stop, face);
  if (!d.show || opened.has(d.hash)) return;
  opened.add(d.hash);
  const say = face.json ? io.stderr : io.stdout;
  const hint = (io.env ?? process.env).BEHOLD_IMAGE ? IMAGE_SERVE_HINT : serveHint(projectDir, process.cwd(), io.invoked);
  if (!d.open) return say(`${hint}\n`);
  // No display here (SSH, a container): behold serves the page and prints its address; nothing is opened.
  const browser = canOpenBrowser(io.env ?? process.env, io.platform ?? process.platform);
  const r = await (io.openPage ?? openPage)(projectDir, d.hash, { open: browser });
  if ("error" in r) return say(`${r.error} ${hint}\n`);
  const url = outsideUrl(r.url);
  say(browser ? `Opened behold at ${url}: it shows this step.\n` : `behold shows this step at ${url}. No browser here, so it was not opened.\n`);
  if (r.started && (io.alive ?? pidAlive)(r.pid)) say(`behold keeps serving after this command. To stop it: kill ${r.pid}\n`);
}

/** The address a person outside a container uses: a serve bound to every address answers on localhost. */
export function outsideUrl(url: string): string {
  return url.replace(/^(https?:\/\/)(0\.0\.0\.0|\[::\])(?=[:/]|$)/, "$1localhost");
}

/** Whether a process still runs. */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
