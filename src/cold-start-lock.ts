/**
 * One terminal per recovery. A session that runs anything holds the
 * recovery's lock file under behold's working files: its pid, its host and
 * the process's own start time. The file is never deleted. A holder whose
 * process is gone, or whose pid now belongs to another process, is stale and
 * taken over. The read-only view never takes it.
 */
import { readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { hostname } from "node:os";

export interface Holder {
  pid: number;
  host: string;
  /** When the session took the recovery, ISO. */
  startedAt: string;
  /** The process's start time as the system reports it: a pid reused by another process differs. */
  proc?: string;
  face: "wizard" | "plain";
}

export interface LockDeps {
  pid?: number;
  host?: string;
  now?: () => number;
  alive?: (pid: number) => boolean;
  procStart?: (pid: number) => string | undefined;
}

/** Whether a process with this pid is there. */
export function pidThere(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A process's start time from ps, or undefined where ps cannot say. */
export function psStart(pid: number): string | undefined {
  const r = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 3000 });
  const t = r.status === 0 ? String(r.stdout || "").trim() : "";
  return t || undefined;
}

export function readHolder(file: string): Holder | undefined {
  try {
    const h = JSON.parse(readFileSync(file, "utf8")) as Partial<Holder>;
    if (typeof h.pid !== "number" || typeof h.host !== "string" || typeof h.startedAt !== "string") return undefined;
    return { pid: h.pid, host: h.host, startedAt: h.startedAt, ...(typeof h.proc === "string" ? { proc: h.proc } : {}), face: h.face === "wizard" ? "wizard" : "plain" };
  } catch {
    return undefined;
  }
}

/** A holder that is another live session on this machine. */
export function liveHolder(h: Holder | undefined, d: LockDeps = {}): h is Holder {
  if (!h) return false;
  const me = d.pid ?? process.pid;
  if (h.pid === me || h.host !== (d.host ?? hostname())) return false;
  if (!(d.alive ?? pidThere)(h.pid)) return false;
  if (!h.proc) return true;
  const now = (d.procStart ?? psStart)(h.pid);
  return now === undefined || now === h.proc;
}

function write(file: string, h: Holder | { released: string }, pid: number): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(h)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
}

/** Take the recovery, or name the live session that has it. */
export function claim(file: string, face: Holder["face"], d: LockDeps = {}): { ok: true } | { held: Holder } {
  const pid = d.pid ?? process.pid;
  const had = readHolder(file);
  if (liveHolder(had, d)) return { held: had };
  const proc = (d.procStart ?? psStart)(pid);
  write(file, { pid, host: d.host ?? hostname(), startedAt: new Date((d.now ?? Date.now)()).toISOString(), ...(proc ? { proc } : {}), face }, pid);
  // Two sessions that started at once: the last write wins, and the other stops here.
  const now = readHolder(file);
  if (now && now.pid !== pid && liveHolder(now, d)) return { held: now };
  return { ok: true };
}

/** Give the recovery back, only when this session still holds it. */
export function release(file: string, d: LockDeps = {}): void {
  const pid = d.pid ?? process.pid;
  const h = readHolder(file);
  if (!h || h.pid !== pid) return;
  try {
    write(file, { released: new Date((d.now ?? Date.now)()).toISOString() }, pid);
  } catch {
    // the next session finds this pid gone and takes over
  }
}

/** The stop's words. */
export function heldWords(h: Holder): string {
  const t = new Date(h.startedAt);
  const hhmm = Number.isNaN(t.getTime()) ? "earlier" : `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  return `Another terminal has this recovery open (pid ${h.pid}, started ${hhmm}). Finish or stop it there.`;
}
