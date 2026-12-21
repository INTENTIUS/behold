/**
 * behold#1319: `node:fs` for the folder page, over the picked folder held in
 * memory. scripts/folder-page/bundle.ts aliases `fs`, `node:fs`, `fs-extra`
 * and `node:fs/promises` to this module, so chant's Terraform reader and
 * behold's root probe read the snapshot as they read a disk.
 *
 * Read-only. The snapshot is a map of absolute POSIX path to text; a
 * directory is any prefix of a path in it. Every name that would change a
 * file is exported only so the importing modules link, and throws.
 */

let files: ReadonlyMap<string, string> = new Map();
let dirs: ReadonlySet<string> = new Set(["/"]);

/** Hold `snapshot` (absolute path to text) as the file system every read sees. */
export function setSnapshot(snapshot: ReadonlyMap<string, string>): void {
  files = snapshot;
  const d = new Set<string>(["/"]);
  for (const p of snapshot.keys()) {
    for (let i = p.indexOf("/", 1); i > 0; i = p.indexOf("/", i + 1)) d.add(p.slice(0, i));
  }
  dirs = d;
}

const norm = (p: unknown): string => {
  const s = String(p instanceof URL ? p.pathname : p);
  const parts: string[] = [];
  for (const seg of s.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return `/${parts.join("/")}`;
};

function noEntry(p: string, op: string): Error {
  return Object.assign(new Error(`ENOENT: no such file or directory, ${op} '${p}'`), { code: "ENOENT", errno: -2, syscall: op, path: p });
}

function readOnly(op: string): never {
  throw Object.assign(new Error(`EROFS: the picked folder is read-only, ${op}`), { code: "EROFS" });
}

const isFile = (p: string) => files.has(p);
const isDir = (p: string) => dirs.has(p);

export function existsSync(p: unknown): boolean {
  const n = norm(p);
  return isFile(n) || isDir(n);
}

export function readFileSync(p: unknown, enc?: unknown): string | Uint8Array {
  const n = norm(p);
  const text = files.get(n);
  if (text === undefined) throw noEntry(n, isDir(n) ? "read" : "open");
  const encoding = typeof enc === "string" ? enc : (enc as { encoding?: string } | undefined)?.encoding;
  return encoding ? text : new TextEncoder().encode(text);
}

class Stats {
  constructor(
    private readonly file: boolean,
    readonly size: number,
  ) {}
  readonly mtimeMs = 0;
  readonly mtime = new Date(0);
  isFile(): boolean {
    return this.file;
  }
  isDirectory(): boolean {
    return !this.file;
  }
  isSymbolicLink(): boolean {
    return false;
  }
}

export function statSync(p: unknown, opts?: { throwIfNoEntry?: boolean }): Stats | undefined {
  const n = norm(p);
  if (isFile(n)) return new Stats(true, files.get(n)!.length);
  if (isDir(n)) return new Stats(false, 0);
  if (opts && opts.throwIfNoEntry === false) return undefined;
  throw noEntry(n, "stat");
}
export const lstatSync = statSync;

export function realpathSync(p: unknown): string {
  const n = norm(p);
  if (!existsSync(n)) throw noEntry(n, "realpath");
  return n;
}
realpathSync.native = realpathSync;

class Dirent {
  constructor(
    readonly name: string,
    private readonly dir: boolean,
    readonly parentPath: string,
  ) {}
  isFile(): boolean {
    return !this.dir;
  }
  isDirectory(): boolean {
    return this.dir;
  }
  isSymbolicLink(): boolean {
    return false;
  }
}

export function readdirSync(p: unknown, opts?: { withFileTypes?: boolean } | string): string[] | Dirent[] {
  const n = norm(p);
  if (!isDir(n)) throw noEntry(n, "scandir");
  const pre = n === "/" ? "/" : `${n}/`;
  const names = new Map<string, boolean>();
  for (const d of dirs) if (d.startsWith(pre) && d.length > pre.length && !d.slice(pre.length).includes("/")) names.set(d.slice(pre.length), true);
  for (const f of files.keys()) if (f.startsWith(pre) && !f.slice(pre.length).includes("/")) names.set(f.slice(pre.length), false);
  const sorted = [...names.keys()].sort();
  return typeof opts === "object" && opts?.withFileTypes ? sorted.map((name) => new Dirent(name, names.get(name)!, n)) : sorted;
}

export async function readFile(p: unknown, enc?: unknown): Promise<string | Uint8Array> {
  return readFileSync(p, enc);
}

export const promises = {
  readFile,
  async stat(p: unknown) {
    return statSync(p);
  },
  async readdir(p: unknown, opts?: { withFileTypes?: boolean }) {
    return readdirSync(p, opts);
  },
};

export function appendFileSync(): never {
  return readOnly("appendFileSync");
}
export function writeFileSync(): never {
  return readOnly("writeFileSync");
}
export function mkdirSync(): never {
  return readOnly("mkdirSync");
}

export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 };

export default { existsSync, readFileSync, statSync, lstatSync, realpathSync, readdirSync, readFile, promises, appendFileSync, writeFileSync, mkdirSync, constants };
