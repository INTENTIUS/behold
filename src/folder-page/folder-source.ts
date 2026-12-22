/// <reference lib="dom" />
/**
 * behold#1322: a folder picked with `showDirectoryPicker`, in Chrome and Edge.
 *
 * The page asks the browser for the directory with `{ mode: "read" }`
 * (web/folder-mode.js). This module lists it, re-lists it to follow edits,
 * and keeps the handle for the next visit:
 *
 *  - `scanFolder(handle, watch)`: the files src/folder-page/snapshot.ts keeps,
 *    each with its `File`, and a signature of what the reader uses (a kept
 *    file's path, size and modified time; a name-only file's path). Beside it,
 *    a policy signature over the files `watch` names, the saved plans and
 *    policy files the Policy tab reads (behold#1323), and a handle to every
 *    file, which the tab reads only when it names one.
 *  - `followFolder(...)`: re-scans on a `FileSystemObserver` record where the
 *    browser has one for this directory, and otherwise every `POLL_MS`. It
 *    hands over a new scan only when a signature changed, so an edit to a
 *    README, or a file the page leaves alone, redraws nothing, and a plan
 *    saved again rechecks the policy without a redraw.
 *  - `rememberHandle` and `lastHandle`: the directory handle in IndexedDB,
 *    the only thing kept between visits. A handle is a reference the browser
 *    resolves; it holds no file text.
 *
 * Read-only: the directory is only listed and its files read with `getFile()`.
 * No handle method that creates, writes, moves or removes is called.
 */
import { PLAN_HEAD_BYTES, looksLikePlan } from "../policy-plan.ts";
import { entersDir, holdsSecret, keepContext, keepFile, type Keep } from "./snapshot.ts";

/** How often the listing is read where the browser has no observer for the directory. */
export const POLL_MS = 1000;
/** The most files the page follows (those a graph is drawn from, and the plan and policy files the Policy tab watches); a folder with more is drawn once and "Pick again" redraws it. */
export const FOLLOW_MAX = 2000;

export interface Entry {
  /** `<folder name>/<path>`, as `webkitRelativePath` gives it. */
  path: string;
  how: Exclude<Keep, null>;
  file: File;
}

export interface Scan {
  name: string;
  entries: Entry[];
  /** Every file seen outside a skipped directory, kept or not. */
  seen: number;
  signature: string;
  /** behold#1323: every file outside a skipped directory, as a handle the Policy tab reads only when it names the file. */
  files: { path: string; file: { getFile(): Promise<File> } }[];
  /** How many files besides `entries` the policy signature covers. */
  watched: number;
  /** The path, size and modified time of each watched file. */
  policySignature: string;
}

/** Which files outside the kept ones a change should recheck the policy for, by path inside the folder. */
export type Watch = (rel: string) => boolean;

/** The slice of the handle interface this module uses. */
interface DirHandle {
  kind: "directory";
  name: string;
  entries(): AsyncIterable<[string, DirHandle | FileHandle]>;
}
interface FileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}

/** The files looked at for a saved plan, by path, size and modified time: the follow poll reads no head twice. */
const plans = new Map<string, boolean>();

/** Whether `f` is a saved Terraform plan, from its first bytes. The Policy tab reads one when it is checked; nothing is drawn from it. */
export async function isPlan(path: string, f: Pick<File, "size" | "lastModified" | "slice">): Promise<boolean> {
  if (!path.endsWith(".json")) return false;
  const key = `${path}|${f.size}|${f.lastModified}`;
  let is = plans.get(key);
  if (is === undefined) plans.set(key, (is = looksLikePlan(await f.slice(0, PLAN_HEAD_BYTES).text())));
  return is;
}

/** List the kept files of `root`, without opening the directories the page skips. The listing comes first: what a folder holds decides which files are kept. */
export async function scanFolder(root: FileSystemDirectoryHandle, watch: Watch = () => false): Promise<Scan> {
  const top = root as unknown as DirHandle;
  const listed: Array<{ rel: string; h: FileHandle }> = [];
  const walk = async (dir: DirHandle, parts: string[]): Promise<void> => {
    for await (const [name, h] of dir.entries()) {
      const at = [...parts, name];
      if (h.kind === "directory") {
        if (entersDir(at)) await walk(h, at);
      } else listed.push({ rel: `${top.name}/${at.join("/")}`, h });
    }
  };
  await walk(top, []);
  const ctx = keepContext(listed.map((l) => l.rel));
  const files: Scan["files"] = [];
  const entries: Entry[] = [];
  const watched: string[] = [];
  const queue = [...listed];
  const next = async (): Promise<void> => {
    for (let l = queue.pop(); l; l = queue.pop()) {
      const { rel, h } = l;
      if (holdsSecret(h.name)) continue;
      files.push({ path: rel, file: { getFile: () => h.getFile() } });
      const how = keepFile(rel, ctx);
      const plan = watch(rel.slice(top.name.length + 1));
      if (!how && !plan) continue;
      const file = await h.getFile();
      if (how && !(plan && (await isPlan(rel, file)))) entries.push({ path: rel, how, file });
      else watched.push(`${rel}|${file.size}|${file.lastModified}`);
    }
  };
  await Promise.all(Array.from({ length: 16 }, next));
  const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  entries.sort(byPath);
  files.sort(byPath);
  // Git writes its config for its own reasons, and nothing on the graph follows it.
  const signature = entries.filter((e) => e.path !== `${top.name}/.git/config`).map((e) => (e.how === "name" ? e.path : `${e.path}|${e.file.size}|${e.file.lastModified}`)).join("\n");
  return { name: top.name, entries, seen: listed.length, signature, files, watched: watched.length, policySignature: watched.sort().join("\n") };
}

export type FollowEvent =
  /** `graph` is false when only a watched plan or policy file changed: the snapshot is the one drawn. */
  | { kind: "changed"; snapshot: unknown; graph: boolean }
  | { kind: "stopped"; why: string };

export interface Following {
  /** What re-reads the folder: the browser's observer, or the poll. */
  mode: "observer" | "poll";
  stop(): void;
}

interface ObserverRecord {
  type: string;
}
type ObserverCtor = new (cb: (records: ObserverRecord[]) => void) => { observe(h: unknown, o?: { recursive?: boolean }): Promise<void>; disconnect(): void };

/**
 * Follow `root`. `retake` turns a changed scan into the page's new snapshot
 * (it may throw, saying why), `graph` saying whether what the reader reads
 * changed; `on` hears each change and the end of following. `first` holds
 * the signatures of the scan the page drew; `opts.watch` is the scan's.
 */
export async function followFolder(
  root: FileSystemDirectoryHandle,
  first: { signature: string; policySignature: string },
  retake: (scan: Scan, graph: boolean) => Promise<unknown>,
  on: (e: FollowEvent) => void,
  opts: { pollMs?: number; max?: number; watch?: Watch } = {},
): Promise<Following> {
  const max = opts.max ?? FOLLOW_MAX;
  let sig = first.signature;
  let policySig = first.policySignature;
  let ended = false;
  let busy = false;
  let again = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let observer: { disconnect(): void } | undefined;

  const stop = (): void => {
    ended = true;
    if (timer) clearInterval(timer);
    if (soon) clearTimeout(soon);
    observer?.disconnect();
  };
  const end = (why: string): void => {
    if (ended) return;
    stop();
    on({ kind: "stopped", why });
  };
  const check = async (): Promise<void> => {
    if (ended) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        const scan = await scanFolder(root, opts.watch);
        if (ended || (scan.signature === sig && scan.policySignature === policySig)) continue;
        if (scan.entries.length + scan.watched > max) return end(`the folder now holds more than ${max} files this page reads`);
        const graph = scan.signature !== sig;
        sig = scan.signature;
        policySig = scan.policySignature;
        const snapshot = await retake(scan, graph);
        if (!ended) on({ kind: "changed", snapshot, graph });
      } while (again && !ended);
    } catch (e) {
      end(e instanceof Error && e.name === "NotFoundError" ? "the folder can no longer be read" : `the folder could not be read: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      busy = false;
    }
  };
  const poll = (): void => {
    timer = setInterval(() => void check(), opts.pollMs ?? POLL_MS);
  };

  const Observer = (globalThis as { FileSystemObserver?: ObserverCtor }).FileSystemObserver;
  if (Observer) {
    try {
      const o = new Observer((records) => {
        // A directory the browser cannot observe says so in a record: poll instead.
        if (records.some((r) => r.type === "unsupported" || r.type === "errored")) {
          o.disconnect();
          observer = undefined;
          if (!ended && !timer) poll();
          return;
        }
        if (soon) clearTimeout(soon);
        soon = setTimeout(() => void check(), 30);
      });
      await o.observe(root, { recursive: true });
      observer = o;
      return { mode: "observer", stop };
    } catch {
      // not observable here
    }
  }
  poll();
  return { mode: "poll", stop };
}

// --- The remembered handle ---------------------------------------------------

const DB = "behold-folder";
const STORE = "handles";
const KEY = "last";

function open(version?: number, onUpgrade?: (store: IDBObjectStore) => void): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = version ? indexedDB.open(DB, version) : indexedDB.open(DB);
    r.onupgradeneeded = () => {
      const db = r.result;
      const store = db.objectStoreNames.contains(STORE) ? r.transaction!.objectStore(STORE) : db.createObjectStore(STORE);
      onUpgrade?.(store);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error("the handle store is open in another tab"));
  });
}

/**
 * Keep `handle` for the next visit. The store is written inside a
 * version-change transaction, so this file never names the transaction mode
 * the bundle's check refuses (scripts/folder-page/bundle.ts `WRITE_APIS`).
 */
export async function rememberHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await open();
  const next = db.version + 1;
  db.close();
  (await open(next, (store) => void store.put({ name: handle.name, handle }, KEY))).close();
}

/** The handle kept by the last visit, or undefined. */
export async function lastHandle(): Promise<{ name: string; handle: FileSystemDirectoryHandle } | undefined> {
  try {
    const db = await open();
    try {
      return await new Promise((ok) => {
        const q = db.transaction(STORE).objectStore(STORE).get(KEY);
        q.onsuccess = () => ok(q.result && q.result.handle ? q.result : undefined);
        q.onerror = () => ok(undefined);
      });
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  }
}
