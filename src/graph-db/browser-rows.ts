/**
 * The graph pane's database over rows already in the page, for the folder page
 * (src/folder-page/graph.ts). ./browser.ts `openGraphDb` reads a graphdb.json
 * from a URL and opens it once; here the same file object is handed over, and
 * a page opens a new one each time its rows change.
 *
 *   const db = await openGraphDbRows(file, { moduleUrl, workerUrl });
 *
 * The answer is `openGraphDb`'s own (`ready`, `query`, `template`,
 * `fetchJson`, ...), from its code. What this adds:
 *
 *  - No request for the rows. `openGraphDb` calls `fetch` before it first
 *    yields, so `fetch` is replaced for that one synchronous call and put
 *    back; no other caller can meet the replacement.
 *  - One engine. wasm-core keeps one worker for the module, and a closed one
 *    cannot be opened again, so each database gets a path of its own in the
 *    worker's memory file system, and `close()` closes that database and
 *    removes its file, leaving the worker up for the next.
 *
 *  - Plain numbers. This engine answers an INT64 as a `Number` object and a
 *    sum as a BigInt; the answers' masking walks an object's own keys, which
 *    turns the first into `{}`, and JSON refuses the second. Rows leave here
 *    with numbers in them.
 *
 * Give `workerUrl` as a relative path. wasm-core's worker library starts an
 * absolute address through a `blob:` worker that imports it, which a page's
 * `worker-src 'self'` refuses, and a relative one directly.
 *
 * Nothing here imports Node.
 */
import { openGraphDb, type BrowserGraphDb, type OpenOptions, type WasmLbug } from "./browser.ts";
import type { GraphDbFile } from "./graphdb-file.ts";

type Closable = { close(): Promise<void> };
type Engine = WasmLbug & { FS?: { unlink(path: string): unknown } };

let engine: Promise<Engine> | undefined;
let opened = 0;

async function importEngine(moduleUrl: string): Promise<Engine> {
  const m = (await import(/* @vite-ignore */ moduleUrl)) as { default?: Engine } & Engine;
  return m.default ?? m;
}

/** A value of an answer with its numbers plain: a BigInt too large for one is its digits. */
export function plain(v: unknown): unknown {
  if (typeof v === "bigint") return Number.isSafeInteger(Number(v)) ? Number(v) : String(v);
  if (v instanceof Number) return v.valueOf();
  if (Array.isArray(v)) return v.map(plain);
  if (v && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}
type Conn = InstanceType<WasmLbug["Connection"]>;
/** `conn` with the rows of what it executes made {@link plain}. */
function plainRows(conn: Conn): Conn {
  const execute = conn.execute.bind(conn);
  conn.execute = async (...a: Parameters<Conn["execute"]>) => {
    const r = await execute(...a);
    const parts = typeof r.toArray === "function" ? r.toArray() : [r];
    for (const x of [r, ...parts]) {
      const all = x.getAllObjects.bind(x);
      x.getAllObjects = async () => (await all()).map((o) => plain(o) as Record<string, unknown>);
    }
    return r;
  };
  return conn;
}

/** `lbug` for one database: every `Database` it makes is at `path`, and `close` ends what was opened through it and not the engine. */
function sessionOf(lbug: Engine, path: string): WasmLbug {
  const open = new Set<Closable>();
  const track = <T extends Closable>(x: T): T => {
    const close = x.close.bind(x);
    x.close = () => {
      open.delete(x);
      return close();
    };
    open.add(x);
    return x;
  };
  return {
    setWorkerPath: (p) => lbug.setWorkerPath(p),
    getVersion: () => lbug.getVersion(),
    Database: function (_path?: string, ...rest: unknown[]) {
      return track(new lbug.Database(path, ...(rest as [])));
    } as unknown as WasmLbug["Database"],
    Connection: function (db: never, threads?: number) {
      return track(plainRows(new lbug.Connection(db, threads)));
    } as unknown as WasmLbug["Connection"],
    close: async () => {
      // The connections first: they were opened on the databases before them.
      for (const x of [...open].reverse()) await x.close().catch(() => undefined);
      for (const f of [path, `${path}.wal`]) {
        try {
          await lbug.FS?.unlink(f);
        } catch {
          // not there
        }
      }
    },
  };
}

/** Open the database over `file`'s rows. `opts.lbug` is a test's engine. */
export async function openGraphDbRows(file: GraphDbFile, opts: OpenOptions & { moduleUrl: string }): Promise<BrowserGraphDb> {
  const lbug = opts.lbug ?? (await (engine ??= importEngine(opts.moduleUrl).catch((e: unknown) => {
    engine = undefined; // the next open asks for it again
    throw e;
  })));
  const session = sessionOf(lbug, `/behold-graph-${++opened}.lbdb`);
  const own = globalThis.fetch;
  globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => file })) as unknown as typeof fetch;
  try {
    return openGraphDb("graphdb.json", { ...opts, lbug: session });
  } finally {
    globalThis.fetch = own;
  }
}
