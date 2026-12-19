/**
 * behold#1313: tell the page when a check's inputs change, so it can run the
 * check again.
 *
 * A check that ran adds its plan file and its policy path here. Each is
 * watched where it lives: the plan file, and a policy file, through their own
 * directory (not recursive, filtered to the one name, so a file saved by
 * replacing it, or deleted and written again, is still seen); a policy
 * directory recursively. A change sends one `policy-input` event on
 * /api/events, debounced, naming the paths as the check was given them: paths
 * the page sent, nothing else. The page decides what to run again.
 *
 * At most {@link POLICY_WATCH_MAX} paths are watched; adding past that drops
 * the oldest. Only a path whose real place is inside the project is watched.
 * Nothing is read or written; a watcher that errors is closed and forgotten.
 */
import { existsSync, realpathSync, statSync, watch as fsWatch, type FSWatcher } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";

/** The most paths watched at once. */
export const POLICY_WATCH_MAX = 16;

type Watcher = Pick<FSWatcher, "close" | "on"> & { unref?: () => unknown };
type WatchFn = (path: string, opts: { recursive: boolean }, listener: (event: string, file: string | Buffer | null) => void) => Watcher;

export interface PolicyWatchOptions {
  debounceMs?: number;
  max?: number;
  watch?: WatchFn;
}

export interface PolicyWatch {
  /** Watch a check's plan file and policy path, both relative to the project. */
  add(plan: string, policy: string): void;
  /** The relative paths watched now, oldest first. */
  watched(): string[];
  close(): void;
}

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** Where to watch `rel`, or undefined when it is not inside the project. */
function placeToWatch(root: string, rel: string): { dir: string; name: string | null } | undefined {
  if (!rel || rel.includes("\0")) return undefined;
  const lexical = resolve(root, rel);
  if (!inside(root, lexical)) return undefined;
  try {
    if (existsSync(lexical)) {
      const real = realpathSync(lexical);
      if (!inside(root, real)) return undefined;
      if (statSync(real).isDirectory()) return { dir: real, name: null };
      return { dir: dirname(real), name: basename(real) };
    }
    // Not there now (deleted, or not saved yet): its directory, when that is inside.
    const parent = dirname(lexical);
    if (!existsSync(parent)) return undefined;
    const realParent = realpathSync(parent);
    return inside(root, realParent) ? { dir: realParent, name: basename(lexical) } : undefined;
  } catch {
    return undefined;
  }
}

/** Watch policy checks' inputs under `projectDir`; `emit` gets the changed paths, as the checks named them. */
export function createPolicyWatch(projectDir: string, emit: (paths: string[]) => void, opts: PolicyWatchOptions = {}): PolicyWatch {
  const root = realpathSync(projectDir);
  const debounceMs = opts.debounceMs ?? 250;
  const max = opts.max ?? POLICY_WATCH_MAX;
  const watchFn: WatchFn = opts.watch ?? ((p, o, l) => fsWatch(p, o, l));
  const watchers = new Map<string, Watcher>();
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const fire = (rel: string): void => {
    pending.add(rel);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const paths = [...pending].sort();
      pending.clear();
      if (!closed && paths.length) emit(paths);
    }, debounceMs);
  };
  const drop = (rel: string): void => {
    const w = watchers.get(rel);
    watchers.delete(rel);
    try {
      w?.close();
    } catch {
      /* already closed */
    }
  };
  const watchOne = (rel: string): void => {
    if (closed || !rel) return;
    if (watchers.has(rel)) {
      // Most recently used goes last, so the oldest is dropped first.
      const w = watchers.get(rel)!;
      watchers.delete(rel);
      watchers.set(rel, w);
      return;
    }
    const place = placeToWatch(root, rel);
    if (!place) return;
    let w: Watcher;
    try {
      w = watchFn(place.dir, { recursive: place.name === null }, (_event, file) => {
        if (place.name === null) return fire(rel);
        const name = typeof file === "string" ? file : file ? file.toString() : "";
        if (!name || name === place.name) fire(rel);
      });
    } catch {
      return;
    }
    w.on("error", () => drop(rel));
    // A watch never keeps the process up on its own.
    w.unref?.();
    watchers.set(rel, w);
    while (watchers.size > max) drop(watchers.keys().next().value!);
  };

  return {
    add(plan, policy) {
      watchOne(plan.trim());
      watchOne(policy.trim());
    },
    watched: () => [...watchers.keys()],
    close() {
      closed = true;
      clearTimeout(timer);
      for (const rel of [...watchers.keys()]) drop(rel);
    },
  };
}
