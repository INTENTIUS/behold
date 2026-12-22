/// <reference lib="dom" />
/**
 * graph-pane.js, the folder page's graph database: Cypher and the question
 * templates over the picked folder, in LadybugDB's WebAssembly build.
 * web/folder-mode.js loads it the first time a person opens the pane, and
 * until then neither it, the engine nor the engine's worker is requested.
 *
 * The rows are the ones `behold serve` makes for the same folder
 * (src/graph-db/pane.ts `load`): the composed estate before any edge pass or
 * lens, one member per name, then the findings of the checks run on the page.
 * What serve adds from beside the project is not here: engine documents, index
 * versions, cloud listings, pairs files and the project's own
 * `.chant/templates.json`.
 *
 * `createGraphPane(folder)` answers the `/api/graphdb` reads the pane makes
 * (web/graph-query.js), over whatever the folder holds when asked: when
 * `version()` has changed since the database was built, a new one is built
 * from the rows as they are and the old one closed.
 */
import type { GraphIR } from "@intentius/chant";
import { countsOf, type Answer } from "../graph-db/answers.ts";
import type { BrowserGraphDb } from "../graph-db/browser.ts";
import { openGraphDbRows } from "../graph-db/browser-rows.ts";
import { findingRows, auditRows, lintRows, type LintRead } from "../graph-db/finding-rows.ts";
import type { AuditPlaceFinding } from "../../web/audit-place.js";
import { GRAPHDB_FORMAT, LBUG_MODULE_FILE, LBUG_WORKER_FILE, type GraphDbFile } from "../graph-db/graphdb-file.ts";
import type { GraphLayout } from "../graph-db/layout-gen.ts";
import { GRAPH_LAYOUT } from "../graph-db/layout.generated.ts";
import { finishRows, rowsFromChantIr, type LoadedRows } from "../graph-db/rows.ts";
import type { PolicyView } from "../policy-view.ts";

/** This module as the bundle serves it. */
export const GRAPH_PANE_JS = "graph-pane.js";

/** chant's question templates and the engine's version, embedded by scripts/folder-page/bundle.ts: chant reads its catalog with Node's file system. */
declare const __BEHOLD_GRAPH__: { catalog: GraphDbFile["catalog"]; engine: { package: string; version: string } };

/** The folder's graph as src/folder-page/main.ts gives it. */
export interface GraphSource {
  ir: GraphIR;
  members: string[];
  readAt: string;
  from: string;
  checks: readonly PolicyView[];
  /** What chant's checks said of each project or member they ran over. */
  lint: readonly LintRead[];
  /** The folder's audit, once the Audit tab ran it. */
  audit?: { report: { findings: readonly AuditPlaceFinding[] }; at: string };
}

export interface GraphFolder {
  version(): string;
  source(): Promise<GraphSource | { refusal: { error: string; code: string; remedy: string } }>;
}

/** The rows for a folder: serve's, then the lint findings, then each check's. */
export function rowsOf(src: GraphSource): LoadedRows {
  const rows = finishRows(rowsFromChantIr(src.ir, { members: src.members, readAt: src.readAt, from: src.from }));
  const linted = src.lint.length ? lintRows(src.lint, rows, src.readAt) : rows;
  const audited = src.audit ? auditRows(src.audit.report, src.ir.nodes, linted, src.audit.at) : linted;
  return src.checks.reduce((r, view) => findingRows(view, r), audited);
}

/** The rows as `openGraphDb` takes them. The layout is the one behold ships, as serve's is without a newer chant beside it. */
export function graphFile(src: GraphSource, o: typeof __BEHOLD_GRAPH__): GraphDbFile {
  const rows = rowsOf(src);
  const layout = GRAPH_LAYOUT as unknown as GraphLayout;
  return {
    graphdb: GRAPHDB_FORMAT,
    behold: "",
    ladybug: { ...o.engine, module: LBUG_MODULE_FILE, worker: LBUG_WORKER_FILE },
    status: { builtAt: new Date().toISOString(), counts: countsOf(rows), tables: layout.tables.map((t) => t.name), layout: { from: "behold", schemaSha256: layout.source.sha256 } },
    layout,
    rows,
    catalog: o.catalog,
  };
}

/** What the pane's list of resources shows. */
export interface PaneNode {
  key: string;
  kind: string;
  source: string;
  /** How many references point at it. */
  dependents: number;
}

export interface GraphPane {
  /** One `/api/graphdb` read, by its address. */
  fetchJson(url: string): Promise<Answer>;
  /** Settles when the engine holds the folder as it is now; rejects saying why it does not. */
  ready(): Promise<void>;
  nodes(): Promise<PaneNode[]>;
}

/** Read the worker once before the engine asks for it, telling `on` how far it is: the engine gives its worker a minute to start, download included. */
async function warm(on: (done: number) => void): Promise<void> {
  const r = await fetch(`./${LBUG_WORKER_FILE}`);
  const body = r.ok ? r.body?.getReader() : undefined;
  if (!body) throw new Error(`${LBUG_WORKER_FILE} answered ${r.status}`);
  for (let done = 0; ; on(done)) {
    const part = await body.read();
    if (part.done) return;
    done += part.value.length;
  }
}

/** The HCL parser's Go glue (wasm_exec.js) puts a `process` with no `env` on the page, and the engine's worker library reads `process.env` wherever it finds a `process`. */
function givePageEnv(): void {
  const p = (globalThis as { process?: { env?: object } }).process;
  if (p && !p.env) p.env = {};
}

type Opened = { version: string; db: Promise<BrowserGraphDb | { refusal: { error: string; code: string; remedy: string } }> };

export function createGraphPane(folder: GraphFolder, onLoad: (bytes: number) => void = () => {}): GraphPane {
  let warmed: Promise<void> | undefined;
  let at: Opened | undefined;

  const open = async (): Promise<Awaited<Opened["db"]>> => {
    const src = await folder.source();
    if ("refusal" in src) return src;
    await (warmed ??= warm(onLoad).catch((e: unknown) => {
      warmed = undefined;
      throw e;
    }));
    givePageEnv();
    return openGraphDbRows(graphFile(src, __BEHOLD_GRAPH__), { moduleUrl: new URL(`./${LBUG_MODULE_FILE}`, import.meta.url).href, workerUrl: `./${LBUG_WORKER_FILE}`, origin: "." });
  };
  const current = (): Opened["db"] => {
    const version = folder.version();
    if (at?.version === version) return at.db;
    const old = at;
    const db = open();
    at = { version, db };
    db.catch(() => {
      if (at?.db === db) at = undefined; // asked again, it is tried again
    });
    // The old database goes once the new one stands, or has failed to.
    void db.then((d) => ("ready" in d ? d.ready : undefined)).catch(() => undefined).then(() => old?.db).then((d) => (d && "close" in d ? d.close() : undefined)).catch(() => undefined);
    return db;
  };

  return {
    async fetchJson(url) {
      try {
        const db = await current();
        return "refusal" in db ? { status: 422, body: db.refusal } : await db.fetchJson(url);
      } catch (e) {
        return { status: 503, body: { error: `The graph database did not load: ${e instanceof Error ? e.message : String(e)}`, code: "graph-wasm-unavailable", remedy: "Reload the page and open the folder again." } };
      }
    },
    async ready() {
      const db = await current();
      if ("refusal" in db) throw new Error(db.refusal.error);
      await db.ready;
    },
    async nodes() {
      const db = await current();
      if ("refusal" in db) return [];
      const { rows } = await db.file;
      const into = new Map<string, number>();
      for (const r of rows.refs) into.set(r.to, (into.get(r.to) ?? 0) + 1);
      return rows.resources.map((r) => ({ key: r.key, kind: r.kind, source: r.source, dependents: into.get(r.key) ?? 0 }));
    },
  };
}
