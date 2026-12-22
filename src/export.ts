/**
 * Static export (interactive, hostable, no backend). Captures every read
 * endpoint's response for the whole lens matrix (envs × tiers × zooms × radial)
 * into a self-contained folder a static host can serve. The frontend (web/app.js
 * in static mode) replays the snapshots so pan/zoom, the zoom dial, radial, the
 * inspect pane, and the env/tier pickers all work with no live server.
 *
 * Capture is IN-PROCESS via `createApp` + Hono `app.request(url)` — the exact
 * same handlers the live server runs, so a snapshot is byte-identical to live
 * (reclassify / prune / value-match / composite-deps / radial all included), no
 * logic duplicated.
 */
import { secretIdsUnder } from "./cold-start-values.ts";
import { mkdirSync, writeFileSync, copyFileSync, cpSync, readFileSync, readdirSync, existsSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname, basename, relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { S3Error, S3Object } from "./s3-object.ts";
import { fileURLToPath } from "node:url";
import { beholdVersion, createApp, graphSessionOf, type ServerOptions } from "./server.ts";
import { COLD_START_PAGE_FILE, coldStartPage } from "../web/cold-start-page.js";
// @ts-expect-error plain browser ESM, shared with the page
import { diffRequests, mergeDiffs } from "../web/cold-start-steps.js";
// @ts-expect-error plain browser ESM: the URL of the comparison of two listings
import { diffUrl } from "../web/index-diff.js";
import { readColdStartFacts } from "./cold-start-run.ts";
import { GRAPHDB_FILE, GRAPHDB_MODULE_FILE, LBUG_MODULE_FILE, LBUG_WORKER_FILE } from "./graph-db/graphdb-file.ts";
import { GraphDbExportRefusal, WASM_LICENSE_FILE, WASM_PACKAGE, browserModule, checkAssetSize, findWasmCore, graphDbFile, staticGraphHtml, type GraphBundle, type WasmCore } from "./graph-db/export-graphdb.ts";
import { documentOptions } from "./graph-document-context.ts";
import { toDocument, type GraphSnapshot } from "./to-document.ts";
import type { GraphDocument } from "./graph-document.ts";
import { loadSingleFileViewer, SINGLE_FILE_NAME, type SingleFileViewer } from "./single-file.ts";
import { checkCountBy, checkQuery } from "../web/view-url.js";

/** The only query params that select a distinct snapshot — a stable whitelist so
 * matching a request to a captured key is robust to any extra params the
 * frontend appends (target/lens/etc. don't vary a static bundle). Sorted, so
 * capture and replay agree regardless of param order. MUST stay identical to the
 * copy in web/app.js (`canonicalKey`). */
// behold#913: `q` and `snapshot` pick a distinct /api/search answer; no other route reads them.
// behold#922: `countBy` and `plan` pick a distinct /api/search answer, and `plan` a distinct source graph.
const LENS_PARAMS = ["alike", "collapse", "components", "countBy", "detail", "env", "logical", "ops", "plan", "q", "radial", "snapshot", "stacks", "tier"];
export function canonicalKey(path: string, params: URLSearchParams): string {
  // The component-DAG, logical and ops views ignore detail/radial (they're
  // entity-graph knobs), but the frontend still appends the current detail —
  // drop them here so the request matches the single captured snapshot.
  const flat =
    params.get("components") === "1" ||
    params.get("logical") === "1" ||
    params.get("ops") === "1" ||
    params.get("stacks") === "1";
  // behold#922: `plan` picks a snapshot of /api/graph (the cards' plan facts) and /api/search only; #404's one-shot plan on an overlay replays the overlay as captured.
  const planned = path === "/api/graph" || path === "/api/search";
  const q = LENS_PARAMS.filter((k) => params.has(k) && !(flat && (k === "detail" || k === "radial")) && !(k === "plan" && !planned))
    .map((k) => `${k}=${params.get(k)}`)
    .join("&");
  return q ? `${path}?${q}` : path;
}

/**
 * A readable, filesystem-safe snapshot filename from a canonical key, with
 * the first 16 hex digits of the body's SHA-256 before `.json` (#500). The
 * name changes whenever the bytes do, so a published snapshot can be cached
 * for good, and a new manifest never points at an old body under the same name.
 */
function slug(key: string, body: string): string {
  const base = key.replace(/^\//, "").replace(/[^a-zA-Z0-9=_.-]+/g, "_").slice(0, 120);
  return `${base}.${createHash("sha256").update(body).digest("hex").slice(0, 16)}.json`;
}

/** A snapshot file whose name carries its content hash (slug above). */
export const CONTENT_ADDRESSED = /^snapshots\/[A-Za-z0-9=_.-]+\.[0-9a-f]{16}\.json$/;

export interface ExportAxes {
  environments: string[];
  tiers?: string[];
  /** How many Ops the estate has emitted (#284) — the ops lens stop exists only
   * when this is non-zero, exactly as the SPA gates it on `/api/project`'s
   * `ops`. Absent/0 means no stop, so nothing to capture. */
  ops?: number;
  /** #491: the export was given `--terragucci`, so the marks are one more snapshot. */
  terragucci?: boolean;
  /** #525: the project reads a release ledger, so its Releases strip is one more snapshot. */
  releases?: boolean;
  /** #537: the export was given `--yodel-report`, so SQL Yodeler's report and drift are one more snapshot. */
  yodelReport?: boolean;
  /** #537: the project is a SQL Yodeler repo, so its Pipeline lane (#524) is one more snapshot. */
  sqlYodeler?: boolean;
  /** #877: the project is an estate of several, so the resource zooms are captured stacked as well. */
  estate?: boolean;
  /** #900: the run ids chant's run index lists, when a report URL is declared: the index and each run are captured. */
  ciRuns?: string[];
  /** behold#913: `--q`, the queries captured: each one's /api/search answer, for the source graph and every environment. */
  queries?: string[];
  /** behold#922: `--count-by`, the grouping each `--q` is captured with too (and alone, over the whole graph). */
  countBy?: string;
  /** behold#922: `--plan`, the plan read captured: the source graph's cards with their plan facts, and each `--q` at the plan depth. */
  plan?: boolean;
  /** behold#1068: a `history.json` sits beside this bundle's folder (`--publish` writes one), so the page may ask for it. */
  history?: boolean;
}

/** #900: the run ids the served run index lists, or nothing when no report URL is declared or the index can't be read. */
async function exportedRunIds(app: { request: (path: string) => Response | Promise<Response> }): Promise<{ ciRuns?: string[] }> {
  try {
    const res = await app.request("/api/chant/ci/runs");
    if (!res.ok) return {};
    const body = (await res.json()) as { doc?: { runs?: Array<{ id?: unknown }> } | null };
    const ids = (body.doc?.runs ?? []).map((r) => r.id).filter((id): id is string => typeof id === "string");
    return { ciRuns: ids };
  } catch {
    return {};
  }
}

/** The read URLs to capture for the given axes. */
export function captureKeys(axes: ExportAxes): string[] {
  const keys = new Set<string>();
  const add = (path: string, p: Record<string, string>) => keys.add(canonicalKey(path, new URLSearchParams(p)));

  add("/api/project", {});
  add("/api/substrates", {});
  add("/api/ops", {});
  // The ops lens (#284): ONE snapshot, outside the env/tier loops — the view
  // reads no live state and no tier, so every lens combination would capture
  // the same bytes. Only when the estate has emitted Ops, so a bundle never
  // offers a stop it has nothing behind (the SPA gates the stop on the same
  // number, out of the captured /api/project).
  // `entities=1` (chant#2022) is what the SPA sends, so the snapshot carries
  // the step→estate links; the canonical key ignores it, so the SPA's lookup
  // still matches.
  if (axes.ops) add("/api/graph", { ops: "1", entities: "1" });
  // #491: the terragucci marks: one read, whatever the lens, as the SPA asks it.
  if (axes.terragucci) add("/api/terragucci", {});
  // #506: and the audit record's timeline, the SPA's one unfiltered ask (it filters by root itself).
  if (axes.terragucci) add("/api/terragucci/timeline", {});
  // #525: the Releases strip, as of the export: one read, whatever the lens.
  if (axes.releases) add("/api/lifecycle/releases", {});
  // #900: chant's run index and each run it lists, as the runs pane asks for them.
  if (axes.ciRuns) {
    add("/api/chant/ci/runs", {});
    for (const id of axes.ciRuns) add(`/api/chant/ci/runs/${encodeURIComponent(id)}`, {});
  }
  // #522: and the gate ledgers' history on chant/lifecycle, as the SPA asks it.
  if (axes.terragucci || axes.sqlYodeler) add("/api/lifecycle/history", {});
  // #537: SQL Yodeler's report and drift, and its Pipeline lane, each one read as the SPA asks it.
  if (axes.yodelReport) add("/api/yodel-report", {});
  if (axes.sqlYodeler) add("/api/sql-yodeler/lifecycle", {});

  // #825: runtime health and rotation, one read per environment whatever the
  // tier or zoom, as the SPA asks it, so a bundle draws the health marks and
  // the records out of rotation as they were when it was exported.
  for (const env of axes.environments) add("/api/health", { env });

  // behold#913: each `--q` query's answer, as web/search-view.js searchUrl asks it, for the source graph and each env.
  // behold#922: and with `--count-by`, grouped (a grouping with no `--q` counts the whole graph), and with `--plan`, at the plan depth.
  const asked = axes.queries ?? [];
  const searches = [...asked, ...(axes.countBy && !asked.length ? [""] : [])];
  for (const q of searches) {
    const groupings: Array<Record<string, string>> = [...(q ? [{}] : []), ...(axes.countBy ? [{ countBy: axes.countBy }] : [])];
    for (const g of groupings) {
      add("/api/search", { ...g, q });
      for (const env of axes.environments) add("/api/search", { ...g, env, q });
      if (axes.plan) add("/api/search", { ...g, plan: "1", q });
    }
  }
  // behold#922: the plan read's cards, on the source graph at each detail, as a view with plan=1 asks for them.
  if (axes.plan) {
    for (const tier of axes.tiers && axes.tiers.length ? axes.tiers : [""]) {
      for (const detail of ["1", "2", "3"]) {
        const p: Record<string, string> = { detail, plan: "1", ...(tier ? { tier } : {}) };
        add("/api/graph", p);
        add("/api/graph", { ...p, radial: "1" });
        if (axes.estate) add("/api/graph", { ...p, alike: "0" });
      }
    }
  }

  const tiers = axes.tiers && axes.tiers.length ? axes.tiers : [""];
  const envs = ["", ...axes.environments]; // "" = the declared-source view
  for (const env of envs) {
    for (const tier of tiers) {
      const lens = (extra: Record<string, string>) => {
        const p: Record<string, string> = { ...extra };
        if (env) p.env = env;
        if (tier) p.tier = tier;
        return p;
      };
      add("/api/graph", lens({ components: "1" })); // components / waves view
      add(env ? "/api/overlay" : "/api/graph", lens({ logical: "1" })); // logical/architecture lens (#63)
      add("/api/ci", lens({})); // CI facet — the frontend requests it without `components`
      if (env) {
        add("/api/reconcile", lens({}));
        add("/api/resources", lens({}));
        add("/api/diff", lens({})); // bulk per-node live state → inspect shows observed state offline
      }
      // Infra graph at each detail tier × radial on/off (overlay when an env is
      // picked, source graph otherwise).
      for (const detail of ["1", "2", "3"]) {
        for (const radial of ["0", "1"]) {
          const p = lens({ detail });
          if (radial === "1") p.radial = "1";
          add(env ? "/api/overlay" : "/api/graph", p);
        }
        // #877: an estate stacks alike cards by default, so its every-card
        // view is the one with `alike=0`. Not radial: an estate isn't laid
        // out radially.
        if (axes.estate) add(env ? "/api/overlay" : "/api/graph", lens({ detail, alike: "0" }));
      }
    }
  }
  return [...keys];
}

function webDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "web");
}

/** The package root: where LICENSE, THIRD_PARTY.md and licenses/ sit, one
 * level above web/ and dist/ alike. */
function pkgRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

/** The notice files an export carries (#394): behold's own LICENSE, the
 * third-party summary, and every vendored licence under licenses/. Exported
 * for the test; a missing file is skipped rather than fatal, because a
 * checkout mid-edit must still export. */
export const NOTICE_FILES = ["LICENSE", "THIRD_PARTY.md"] as const;
export function copyNotices(outDir: string, root: string = pkgRoot()): string[] {
  const copied: string[] = [];
  for (const f of NOTICE_FILES) {
    if (!existsSync(join(root, f))) continue;
    copyFileSync(join(root, f), join(outDir, f));
    copied.push(f);
  }
  const lic = join(root, "licenses");
  if (existsSync(lic)) {
    mkdirSync(join(outDir, "licenses"), { recursive: true });
    for (const f of readdirSync(lic)) {
      copyFileSync(join(lic, f), join(outDir, "licenses", f));
      copied.push(`licenses/${f}`);
    }
  }
  return copied;
}

/** A Cloudflare Worker name: lowercase, alnum + hyphens, ≤ 63 chars. */
export function workerName(project: string, override?: string): string {
  const raw = override ?? `behold-${project}`;
  const name = raw.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);
  return name || "behold-export";
}

/**
 * #827: what a bundle is called. A declared workspace is named after itself
 * (its declared name for the Worker, its root directory for `projectDir`),
 * never after its first member, which is what `cfg.projectDir` holds for one.
 * Anything else is named after the directory, as before.
 */
export function bundleIdentity(cfg: Pick<ServerOptions, "projectDir" | "workspace">): { projectDir: string; worker: string; workspace?: string } {
  if (cfg.workspace) return { projectDir: basename(cfg.workspace.root), worker: cfg.workspace.name, workspace: cfg.workspace.name };
  return { projectDir: basename(cfg.projectDir), worker: basename(cfg.projectDir) };
}

/** #827: the zooms an export can open on. The ops stop only when the estate
 * emitted Ops (its one snapshot is captured then); `runtime` and `stacks`
 * are left out, since an export captures no snapshot of its own for either. */
export const OPENING_ZOOMS = ["components", "logical", "composites", "resources", "attributes"] as const;

/** The view a bundle opens on (#827), written to the manifest as `opening`. */
export interface Opening {
  env?: string;
  zoom?: string;
}

/** Raised for an export that cannot be made as asked; the CLI says it and exits 2. */
export class ExportRefusal extends Error {}

/**
 * #827: check `--open-env` and `--open-zoom` against what the export
 * captures. The env must be one of the captured environments (the declared
 * ones; the source graph is what a bundle opens on without the flag), and the
 * zoom a stop the bundle holds a snapshot for.
 */
export function settleOpening(want: Opening, axes: Pick<ExportAxes, "environments" | "ops">): { opening: Opening } | { error: string } {
  const opening: Opening = {};
  if (want.env !== undefined) {
    if (!axes.environments.includes(want.env)) {
      const has = axes.environments.length ? `it captures ${axes.environments.join(", ")}` : "it captures no environment, only the source graph";
      return { error: `--open-env ${want.env} isn't an environment this export captures: ${has}` };
    }
    opening.env = want.env;
  }
  if (want.zoom !== undefined) {
    const zooms: string[] = [...OPENING_ZOOMS, ...(axes.ops ? ["ops"] : [])];
    if (!zooms.includes(want.zoom)) return { error: `--open-zoom ${want.zoom} isn't a zoom this export captures: it takes ${zooms.join(", ")}` };
    opening.zoom = want.zoom;
  }
  return { opening };
}

/** Capture the estate `cfg` observes into a static bundle at `outDir`. */
export interface ExportOptions {
  name?: string;
  /** `--no-source`: leave each card's source text (a Terraform root's whole file, in `attrs.source`, and every attribute value that is source text) out of the bundle. */
  noSource?: boolean;
  /** Where a terragucci report key opens from the bundle (#491): relative to it, `../../` by default, since the estate job uploads it to `<prefix>/views/behold/`. */
  reportsBase?: string;
  /** #827: `--open-env` / `--open-zoom`, the view the bundle opens on. Checked by `settleOpening` before anything is captured. */
  open?: Opening;
  /** #824: `--note`, one line the page shows at its foot. Checked by `settleNote` before anything is captured. */
  note?: string;
  /** behold#913: `--q`, repeatable: the queries the bundle answers. Checked by `settleQueries` before anything is captured. */
  queries?: string[];
  /** behold#922: `--count-by`: the grouping the queries are captured with too. Checked by `settleCountBy`. */
  countBy?: string;
  /** behold#922: `--plan`: capture the plan read as well. */
  plan?: boolean;
  /** behold#1068: a `history.json` sits beside this bundle's folder (`--publish` writes one), so the page may ask for it. */
  history?: boolean;
  /** behold#1071: the revision the export was read at (the commit `--publish` files it under), written to `graph.json` as `origin.rev`. */
  rev?: string;
  /** behold#1071: the single-file viewer, for a test; by default the one this build carries, if it carries one (src/single-file.ts). */
  viewer?: SingleFileViewer;
  /** behold#1162: `--graphdb`: carry the graph pane's rows and LadybugDB's WebAssembly build, so the bundle's /graph page answers Cypher. */
  graphdb?: boolean;
  /** `--check <plan>`, repeatable: check each saved plan, relative to the project, and carry the findings in the `--graphdb` rows. */
  checks?: string[];
  /** `--policy <path>`: the policy the checks run, `policy` by default. */
  policy?: string;
  /** behold#1273: `--cold-start`: write the cold-start result as a deck of pages (`cold-start.html`): before and after first, then each folder, the account's two listings, what is left, and the detail. */
  coldStart?: boolean;
  /** behold#1273: `--cold-start=state|stateless`: the ending the deck reports, over the one the guide kept. */
  coldStartEnding?: "state" | "stateless";
  /** Each variable's value and where it came from, from the cold-start command; sensitive ones carry no value. */
  coldStartValues?: { name: string; value?: string; source: string; sensitive?: boolean }[];
  /** Per folder label, the lines the cold-start command prints before that folder's plan line (a secret to set first): the report's re-check says them too. */
  coldStartCheckFirst?: Record<string, string[]>;
}

/** behold#1162: the web files only a `--graphdb` bundle carries. */
export const GRAPHDB_WEB_FILES = ["graph-static.js"] as const;

/** behold#1162: every file `--graphdb` adds, removed before each export so a plain one carries none of them. */
export const GRAPHDB_FILES = [GRAPHDB_FILE, GRAPHDB_MODULE_FILE, LBUG_MODULE_FILE, LBUG_WORKER_FILE, WASM_LICENSE_FILE, ...GRAPHDB_WEB_FILES] as const;

/** The graph document a bundle carries at its root (behold#1071). */
export const GRAPH_FILE = "graph.json";

/**
 * behold#1071: the snapshot `graph.json` is made from: the opening view at
 * detail 2 (the resource cards), over the opening environment's overlay when
 * the bundle opens on one, and, in an estate, with every card drawn rather
 * than the alike ones stacked. The key is one `captureKeys` captures.
 */
export function openingGraphKey(axes: Pick<ExportAxes, "tiers" | "estate">, opening: Opening): string {
  const p: Record<string, string> = { detail: "2" };
  if (opening.env) p.env = opening.env;
  const tier = axes.tiers?.[0];
  if (tier) p.tier = tier;
  if (axes.estate) p.alike = "0";
  return canonicalKey(opening.env ? "/api/overlay" : "/api/graph", new URLSearchParams(p));
}

/**
 * behold#1071: a captured graph body as a `behold-graph/1` document. It takes
 * the body as the route answered it (after `--no-source`, before the
 * bundle's scrubber, which rewrites paths to directory names and would break
 * the repository-relative files), and keeps `attrs.source` only when the
 * export does. A body that is not a graph (an error) gives `undefined`.
 */
export function graphDocumentOf(body: string, cfg: ServerOptions, opts: Pick<ExportOptions, "noSource" | "rev">): GraphDocument | undefined {
  let snap: unknown;
  try {
    snap = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (!isRecord(snap) || !isRecord(snap.ir) || !Array.isArray(snap.ir.nodes) || !Array.isArray(snap.ir.edges)) return undefined;
  const ctx = documentOptions({
    projectDir: cfg.projectDir,
    ...(cfg.projectDirs ? { projectDirs: cfg.projectDirs } : {}),
    ...(cfg.workspace ? { workspace: cfg.workspace } : {}),
    behold: beholdVersion(),
    ...(opts.rev ? { rev: opts.rev } : {}),
  });
  return toDocument(snap as unknown as GraphSnapshot, { ...ctx, source: !opts.noSource });
}

/** behold#922: check `--count-by`: kind, module or attr:<name>, as a link's countBy is checked. */
export function settleCountBy(countBy: string | undefined): { countBy?: string } | { error: string } {
  if (countBy === undefined) return {};
  const c = checkCountBy(countBy);
  if (!c.ok) return { error: `--count-by ${JSON.stringify(countBy.slice(0, 80))} was refused: ${c.reason}` };
  if (!c.value) return { error: "--count-by needs a grouping: kind, module or attr:<name>" };
  return { countBy: c.value };
}

/** behold#913: check `--q`: each one a query `checkQuery` takes, and no two the same. */
export function settleQueries(queries: string[] | undefined): { queries?: string[] } | { error: string } {
  if (!queries?.length) return {};
  const out: string[] = [];
  for (const raw of queries) {
    const c = checkQuery(raw);
    if (!c.ok) return { error: `--q ${JSON.stringify(raw.slice(0, 80))} was refused: ${c.reason}` };
    if (!c.value) return { error: "--q needs a query in chant's search grammar" };
    if (!out.includes(c.value)) out.push(c.value);
  }
  return { queries: out };
}

/** The longest `--note` an export takes: a line under the graph, not a page of prose. */
export const NOTE_MAX = 200;

/**
 * #824: check `--note`. It is one line of plain text, where a span in
 * backticks is drawn as code (web/export-note.js), at most NOTE_MAX
 * characters once trimmed.
 */
export function settleNote(note: string | undefined): { note?: string } | { error: string } {
  if (note === undefined) return {};
  const text = note.trim();
  if (!text) return { error: "--note needs the line the page shows at its foot" };
  if (/[\r\n]/.test(text)) return { error: "--note takes one line" };
  if (text.length > NOTE_MAX) return { error: `--note takes at most ${NOTE_MAX} characters, not ${text.length}` };
  return { note: text };
}

/** Export's default for a report key's base: the bundle sits at `<prefix>/views/behold/`, so `../../` is the prefix. */
export const VIEWS_REPORTS_BASE = "../../";

/** The file `static.js` holds: it flips the page into static mode (behold#1068). */
export const STATIC_FLAG_JS = "window.__BEHOLD_STATIC__ = true;\n";

/** What the project says an export can capture: its environments, tiers and the optional reads. */
async function readAxes(app: { request: (path: string) => Response | Promise<Response> }, cfg: ServerOptions): Promise<ExportAxes> {
  const proj = (await (await app.request("/api/project")).json()) as { environments?: string[]; tiers?: string[]; ops?: number; terragucciReports?: unknown; releaseLedger?: boolean; yodelReport?: unknown; sqlYodeler?: unknown };
  return {
    environments: proj.environments ?? [],
    tiers: proj.tiers ?? [],
    ...(proj.ops ? { ops: proj.ops } : {}),
    ...(proj.terragucciReports ? { terragucci: true } : {}),
    ...(proj.releaseLedger ? { releases: true } : {}),
    ...(proj.yodelReport ? { yodelReport: true } : {}),
    ...(proj.sqlYodeler ? { sqlYodeler: true } : {}),
    ...((cfg.projectDirs?.length ?? 0) > 1 ? { estate: true } : {}),
    ...(await exportedRunIds(app)),
  };
}

export async function runExport(cfg: ServerOptions, outDir: string, opts: ExportOptions = {}): Promise<void> {
  // A capture reads the project; it never writes to it (#228). The layout
  // sidecar is the one thing behold can write, and an export is exactly the
  // wrong moment for it — so the app built here refuses that write outright
  // rather than relying on nothing happening to call it.
  const app = createApp({ ...cfg, layoutWrites: false });

  const axes = await readAxes(app, cfg);
  // behold#913: refused before anything is captured, like the opening view.
  const settledQueries = settleQueries(opts.queries);
  if ("error" in settledQueries) throw new ExportRefusal(settledQueries.error);
  if (settledQueries.queries) axes.queries = settledQueries.queries;
  const settledCountBy = settleCountBy(opts.countBy);
  if ("error" in settledCountBy) throw new ExportRefusal(settledCountBy.error);
  if (settledCountBy.countBy) axes.countBy = settledCountBy.countBy;
  if (opts.plan) axes.plan = true;
  // #827: refused before anything is captured, so a wrong env or zoom costs nothing.
  const settled = settleOpening(opts.open ?? {}, axes);
  if ("error" in settled) throw new ExportRefusal(settled.error);
  const opening = settled.opening;
  const settledNote = settleNote(opts.note);
  if ("error" in settledNote) throw new ExportRefusal(settledNote.error);
  const scrub = exportScrubber(cfg);
  // behold#1162: refused before anything is captured: the engine is missing, or its worker is too big to host.
  let wasm: WasmCore | undefined;
  let wasmModule: string | undefined;
  if (opts.graphdb) {
    if (cfg.public) throw new ExportRefusal("--graphdb carries the graph pane's rows, which hold engine documents and cloud ids, and a public view shows the declared source only");
    try {
      wasm = findWasmCore();
      checkAssetSize(LBUG_WORKER_FILE, wasm.workerBytes, wasm.version);
      wasmModule = await browserModule();
    } catch (e) {
      if (e instanceof GraphDbExportRefusal) throw new ExportRefusal(`--graphdb: ${e.message}`);
      throw e;
    }
  }
  // Each check runs through the serve's own route, whose session keeps the findings for the graph pane's rows. A refused one
  // is a refused export: a bundle that quietly left the findings out would read as a pass.
  if (opts.checks?.length && !opts.graphdb) throw new ExportRefusal("--check carries a policy check's findings in the graph pane's rows, so it needs --graphdb");
  for (const plan of opts.checks ?? []) {
    const res = await app.request(`/api/policy/check?${new URLSearchParams({ plan, ...(opts.policy ? { policy: opts.policy } : {}) })}`);
    if (res.ok) continue;
    const said = (await res.json().catch(() => ({}))) as { error?: string; remedy?: string };
    throw new ExportRefusal(`--check ${plan}: ${said.error ?? `the check answered ${res.status}`}${said.remedy ? ` ${said.remedy}` : ""}`);
  }
  for (const f of GRAPHDB_FILES) rmSync(join(outDir, f), { force: true });
  rmSync(join(outDir, COLD_START_PAGE_FILE), { force: true });
  if (opts.coldStart && cfg.public) throw new ExportRefusal("--cold-start reads the listing and the engine's verdicts, and a public view shows the declared source only");

  // A snapshot's name is its body's hash, so a re-export into the same folder
  // would leave every body that changed beside its replacement. Start clean.
  const snapDir = join(outDir, "snapshots");
  rmSync(snapDir, { recursive: true, force: true });
  mkdirSync(snapDir, { recursive: true });

  // behold#1071: the opening view's body, as the route answered it, for graph.json.
  const graphKey = openingGraphKey(axes, opening);
  let graphBody: string | undefined;
  rmSync(join(outDir, GRAPH_FILE), { force: true });
  rmSync(join(outDir, SINGLE_FILE_NAME), { force: true });

  const keyToFile: Record<string, string> = {};
  let ok = 0;
  let failed = 0;
  for (const key of captureKeys(axes)) {
    // `layout=1` asks the graph/overlay routes to bake the hand layout's
    // deltas into the SVG (#228), so a bundle shows the estate arranged the way
    // it was arranged by hand. It is NOT a lens param — `canonicalKey` whitelists
    // the six that select a distinct snapshot and drops everything else — so the
    // captured key stays exactly what the frontend will ask for.
    const res = await app.request(`${key}${key.includes("?") ? "&" : "?"}layout=1`); // key is already `path?sortedLensParams`
    const shaped = shapeSnapshot(key, await res.text(), opts);
    if (key === graphKey && res.ok) graphBody = shaped;
    const body = scrub(shaped);
    const file = slug(key, body);
    writeFileSync(join(snapDir, file), body);
    keyToFile[key] = `snapshots/${file}`;
    if (res.ok) ok++;
    else failed++;
    // #491: a view asked to carry terragucci's marks and could not read them is
    // no view: the estate job's step fails, rather than publishing a picture
    // with no marks that looks like an estate with nothing to say.
    if (key === "/api/terragucci" && !res.ok) {
      const refusal = JSON.parse(body) as { error?: string; remedy?: string };
      throw new Error(`terragucci reports not read: ${refusal.error ?? res.status}${refusal.remedy ? `\n  ${refusal.remedy}` : ""}`);
    }
    // #537: the same for `--yodel-report`: files the export was pointed at and could not read fail it.
    if (key === "/api/yodel-report" && !res.ok) {
      const refusal = JSON.parse(body) as { error?: string; remedy?: string };
      throw new Error(`SQL Yodeler report not read: ${refusal.error ?? res.status}${refusal.remedy ? `\n  ${refusal.remedy}` : ""}`);
    }
  }

  // behold#1071: the graph at a fixed path, from the body as the route answered
  // it: the bundle's scrubber would have rewritten paths to directory names,
  // and a card's repository-relative file is made from the whole path.
  const graph = graphBody === undefined ? undefined : graphDocumentOf(graphBody, cfg, opts);
  if (graph) writeFileSync(join(outDir, GRAPH_FILE), JSON.stringify(graph, null, 2) + "\n");
  const viewer = opts.viewer ?? loadSingleFileViewer();
  if (graph && viewer) writeFileSync(join(outDir, SINGLE_FILE_NAME), viewer.render({ document: graph, opening, ...(settledNote.note ? { note: settledNote.note } : {}) }));

  const identity = bundleIdentity(cfg);
  const manifest = {
    static: true,
    capturedAt: new Date().toISOString(),
    projectDir: identity.projectDir,
    ...(identity.workspace ? { workspace: identity.workspace } : {}),
    ...(Object.keys(opening).length ? { opening } : {}),
    ...(settledNote.note ? { note: settledNote.note } : {}),
    // behold#913: the queries this bundle answers; any other `q` is named as not captured and lights nothing.
    ...(axes.queries ? { queries: axes.queries } : {}),
    // behold#922: the grouping and the plan read this bundle answers.
    ...(axes.countBy ? { countBy: axes.countBy } : {}),
    ...(axes.plan ? { plan: true } : {}),
    // behold#1068: the page asks for ../history.json only when this says one was published.
    ...(opts.history ? { history: true } : {}),
    // behold#1071: the graph document at the bundle root, and the one-file viewer when this build has one.
    ...(graph ? { graph: GRAPH_FILE } : {}),
    ...(graph && viewer ? { viewer: SINGLE_FILE_NAME } : {}),
    // behold#1162: the graph pane's rows, which the /graph page answers Cypher over.
    ...(opts.graphdb ? { graphdb: GRAPHDB_FILE } : {}),
    // behold#1273: the cold-start closing step, as a page.
    ...(opts.coldStart ? { coldStart: COLD_START_PAGE_FILE } : {}),
    axes,
    keyToFile,
  };
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));

  // Copy the SPA, flipping it into static mode.
  // behold#1068: the flag is a file the page loads, not an inline script, so a
  // webview's content security policy (script-src 'self') lets it run. It is a
  // classic script ahead of the app's module, which reads it on load.
  const html = readFileSync(join(webDir(), "index.html"), "utf8").replace(
    /<\/head>/i,
    `  <script src="./static.js"></script>\n  </head>`,
  );
  writeFileSync(join(outDir, "index.html"), html);
  writeFileSync(join(outDir, "static.js"), STATIC_FLAG_JS);
  // Copy every sibling web asset, not just app.js: the SPA is unbundled ES modules, so app.js
  // imports theme.js which imports themes.js. Copying app.js alone 404s the rest of the module
  // graph and the whole bundle fails to boot. index.html is templated above, so skip it here.
  // #489: web/icons is a directory (the icon corpus), so each entry is copied
  // recursively; copyFileSync on it died with ENOTSUP mid-export.
  for (const f of readdirSync(webDir())) {
    if (f === "index.html" || f.endsWith(".test.js")) continue;
    if (!opts.graphdb && (GRAPHDB_WEB_FILES as readonly string[]).includes(f)) continue;
    cpSync(join(webDir(), f), join(outDir, f), { recursive: true });
  }
  // behold#1162: the graph pane's rows and the engine that answers them in the page.
  let graphdbLine = "";
  if (opts.graphdb && wasm && wasmModule !== undefined) {
    const status = await app.request("/api/graphdb");
    const session = graphSessionOf(app);
    if (!status.ok || !session) throw new ExportRefusal(`--graphdb: the graph pane did not load (${status.status}): ${(await status.text()).slice(0, 300)}`);
    const file = await graphDbFile(session, (await status.json()) as Record<string, unknown>, {
      behold: beholdVersion(),
      wasm,
      ...(opts.noSource
        ? {
            dropSource: (attrs) => {
              const holder = { attrs };
              dropSource(holder);
              return holder.attrs;
            },
          }
        : {}),
    });
    const text = scrub(JSON.stringify(file)) + "\n";
    try {
      checkAssetSize(GRAPHDB_FILE, Buffer.byteLength(text), wasm.version);
    } catch (e) {
      if (e instanceof GraphDbExportRefusal) throw new ExportRefusal(`--graphdb: ${e.message}`);
      throw e;
    }
    writeFileSync(join(outDir, GRAPHDB_FILE), text);
    writeFileSync(join(outDir, GRAPHDB_MODULE_FILE), wasmModule);
    copyFileSync(wasm.module, join(outDir, LBUG_MODULE_FILE));
    copyFileSync(wasm.worker, join(outDir, LBUG_WORKER_FILE));
    if (wasm.license) {
      mkdirSync(join(outDir, "licenses"), { recursive: true });
      copyFileSync(wasm.license, join(outDir, WASM_LICENSE_FILE));
    }
    // behold#1180: its estate view is this folder's index.html, which answers only the queries --q captured.
    const bundle: GraphBundle = { estate: { href: "./" }, back: { href: "./", label: "Back to the estate" }, searches: axes.queries ?? [], indexVersions: false };
    writeFileSync(join(outDir, "graph.html"), staticGraphHtml(readFileSync(join(webDir(), "graph.html"), "utf8"), bundle));
    graphdbLine = `  Graph DB: ${join(outDir, GRAPHDB_FILE)} (${file.rows.resources.length} resources, ${file.rows.refs.length} edges${file.rows.findings?.length ? `, ${file.rows.findings.length} policy findings` : ""}; ${LBUG_WORKER_FILE} ${(wasm.workerBytes / 1024 / 1024).toFixed(1)} MiB, ${WASM_PACKAGE} ${wasm.version})\n`;
  }
  // behold#1273: the closing step as a page, from the same reads the stepper makes.
  let coldStartLine = "";
  if (opts.coldStart) {
    const get = async (url: string): Promise<unknown> => {
      const r = await app.request(url);
      return r.ok ? await r.json() : null;
    };
    const files = await get("/api/cold-start");
    const graph = (await get("/api/graphdb")) as { sources?: { source?: string; scopeKey?: string; indexVersion?: string }[] } | null;
    if (!files || !graph) throw new ExportRefusal("--cold-start: the repository's files or the graph pane did not load");
    // Every listed scope's comparison (each family's listings), as one: the report's changes cover them all.
    // Each scope from the recovery's first listing to its newest, as Done compares them: a later listing adds to the comparison, never replaces it with its own last step.
    const scopes = [...new Set((graph.sources ?? []).filter((x) => x.source === "index" && x.scopeKey).map((x) => String(x.scopeKey)))];
    const runs = await get("/api/cold-start/runs");
    const wants = (diffRequests(runs, graph) as { scope: string; from: string; to: string }[]).filter((w) => w.scope);
    for (const scope of scopes) if (!wants.some((w) => w.scope === scope)) wants.push({ scope, from: "", to: "" });
    const diff = mergeDiffs(await Promise.all(wants.map((w) => get(diffUrl(w.scope, w.from, w.to)))));
    // What the guide's runs proved, and the files it wrote for the undo line. Each may be absent: the deck then says only what the listings prove.
    const run = await readColdStartFacts(cfg.projectDir).catch(() => null);
    const roots = (await get("/api/cold-start/roots")) as { written?: unknown } | null;
    const git = roots ? await get("/api/cold-start/git") : null;
    const facts = { files, graph, diff, run, ...(roots && roots.written ? { written: roots.written, git } : {}), ...(opts.coldStartEnding ? { ending: opts.coldStartEnding } : {}), ...(opts.coldStartValues && opts.coldStartValues.length ? { values: opts.coldStartValues } : {}), ...(opts.coldStartCheckFirst && Object.keys(opts.coldStartCheckFirst).length ? { checkFirst: opts.coldStartCheckFirst } : {}) };
    writeFileSync(join(outDir, COLD_START_PAGE_FILE), scrub(coldStartPage(facts, new Date().toISOString())));
    coldStartLine = `  Cold Start: ${join(outDir, COLD_START_PAGE_FILE)}\n`;
  }
  writeFileSync(join(outDir, "README.md"), BUNDLE_README);
  // #394: the bundle redistributes what the SPA vendors — the iTerm2 colour
  // schemes in themes.js, the CNCF artwork and Kubernetes icons under
  // web/icons — so the notices travel with it. Whoever serves an export is
  // the redistributor, and the notices left behind in this repo would not
  // reach them. behold's own grant rides along for the same reason.
  copyNotices(outDir);

  // Deploy-ready: an assets-only Cloudflare Worker config (no server code — the
  // bundle is pure static), so `cd <out> && wrangler deploy` hosts it on
  // <name>.workers.dev. Matches the blacklight Worker + Static Assets setup.
  const name = workerName(identity.worker, opts.name);
  writeFileSync(
    join(outDir, "wrangler.jsonc"),
    JSON.stringify(
      { $schema: "node_modules/wrangler/config-schema.json", name, compatibility_date: "2025-06-01", assets: { directory: "." } },
      null,
      2,
    ) + "\n",
  );
  // `wrangler dev` and `wrangler deploy` keep a cache in `.wrangler/` beside
  // the config, with paths from this machine in it. The assets directory is
  // the whole folder, so without this the next deploy publishes it.
  writeFileSync(join(outDir, ".assetsignore"), ".wrangler\n.assetsignore\nwrangler.jsonc\n");
  // #510: the manifest names every file of the bundle, so a published commit
  // can be removed file by file later without a list call.
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify({ ...manifest, files: bundleFiles(outDir).filter((f) => f !== "manifest.json") }, null, 2));

  if (!graph) process.stderr.write(`  warning: ${GRAPH_FILE} not written: the opening view (${graphKey}) could not be read as a graph\n`);
  process.stdout.write(
    `behold export → ${outDir}\n  ${ok} snapshots${failed ? ` (${failed} endpoint error(s) captured as-is)` : ""}\n` +
      (graph ? `  Graph:  ${join(outDir, GRAPH_FILE)} (${graph.nodes.length} nodes, ${graph.edges.length} edges)\n` : "") +
      (graph && viewer ? `  Viewer: ${join(outDir, SINGLE_FILE_NAME)}\n` : "") +
      graphdbLine +
      coldStartLine +
      `  View:   npx serve ${outDir}\n` +
      `  Deploy: cd ${outDir} && npx wrangler deploy   → https://${name}.<your-account>.workers.dev\n`,
  );
}

/**
 * behold#1071: `--single-file <path>`: the opening view as the one-file
 * viewer, and nothing else. It reads only the opening view's snapshot (the
 * lens matrix is the slow part of an export), so it is the cheap way to
 * leave one file for a CI artifact. Refused, before anything is read, by a
 * build that has no viewer.
 */
export async function runSingleFile(cfg: ServerOptions, file: string, opts: ExportOptions = {}): Promise<{ bytes: number; nodes: number }> {
  const viewer = opts.viewer ?? loadSingleFileViewer();
  if (!viewer) throw new ExportRefusal("--single-file needs the single-file viewer, which this build of behold does not carry yet (behold#1070); `behold export --out <dir>` writes graph.json beside the bundle");
  const app = createApp({ ...cfg, layoutWrites: false });
  const axes = await readAxes(app, cfg);
  const settled = settleOpening(opts.open ?? {}, axes);
  if ("error" in settled) throw new ExportRefusal(settled.error);
  const settledNote = settleNote(opts.note);
  if ("error" in settledNote) throw new ExportRefusal(settledNote.error);
  const key = openingGraphKey(axes, settled.opening);
  const res = await app.request(`${key}${key.includes("?") ? "&" : "?"}layout=1`);
  const graph = res.ok ? graphDocumentOf(shapeSnapshot(key, await res.text(), opts), cfg, opts) : undefined;
  if (!graph) throw new Error(`the opening view (${key}) could not be read as a graph: ${res.ok ? "the answer is not a graph" : `status ${res.status}`}`);
  const html = viewer.render({ document: graph, opening: settled.opening, ...(settledNote.note ? { note: settledNote.note } : {}) });
  mkdirSync(dirname(resolve(file)), { recursive: true });
  writeFileSync(file, html);
  return { bytes: Buffer.byteLength(html), nodes: graph.nodes.length };
}

// ---------------------------------------------------------------------------
// What a bundle carries (#491). A bundle is meant to be put where other people
// open it (a bucket, a Worker), so it carries the picture and nothing about
// the machine that captured it: no list of the operator's other projects, no
// user name, no absolute path, and, on request, no source text.
// ---------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** What a card shows where `--no-source` left a value out, so the gap reads as a choice and not a blank. */
export const VALUE_LEFT_OUT = "value left out (--no-source)";

/** A string longer than this is not a short scalar: it is prose or a script, and `--no-source` leaves it out. */
const SHORT_SCALAR_MAX = 120;

/** Keys whose strings name something in the graph (an address, a file, a rule), however long. */
const STRUCTURAL_KEYS = new Set([
  "address", "type", "name", "file", "root", "block", "mode", "kind", "lexicon", "id", "scope", "expansion", "code", "argument",
  "callers", "instanceKeys", "_stackOf", "_placeholder", "_rule", "rule", "via",
]);

/** Keys whose string is an expression, and the ones that hold the expressions chant could not evaluate. */
const EXPRESSION_KEYS = new Set(["expression", "for_each", "count"]);
const STOPPED_KEY = "stopped";

/** A reference: `aws_vpc.main.id`, `module.x["k"].arn`, `local.groups`, `each.value`. It names something; it is not a computation. */
const REFERENCE = /^[A-Za-z_][\w-]*(?:\.[\w-]+|\.\*|\[[^\]\n]{0,80}\])*$/;
const INTERPOLATED_REFERENCE = /\$\{\s*([A-Za-z_][\w-]*(?:\.[\w-]+|\.\*|\[[^\]\n]{0,80}\])*)\s*\}/g;

/**
 * Is this string source text? A line break (a heredoc body, a multi-line
 * string or expression, a comment inside one), a heredoc opener, an
 * interpolation that computes something, or length past a short scalar all
 * say yes. A reference, alone or inside `${}`, and a short single-line
 * literal say no. Under an expression key (`for_each`, `count`, an
 * `expression`, a `stopped` entry) only a reference stays.
 */
export function isSourceText(v: string, expression: boolean): boolean {
  if (/[\r\n]/.test(v) || v.includes("<<")) return true;
  const bare = v.replace(INTERPOLATED_REFERENCE, "ref");
  if (bare.includes("${") || bare.includes("%{")) return true;
  if (expression) return !REFERENCE.test(v.trim()) && !/^\$\{[^}]*\}$/.test(v.trim());
  return v.length > SHORT_SCALAR_MAX;
}

function scrubValue(v: unknown, key: string, structural: boolean, expression: boolean): unknown {
  if (typeof v === "string") return structural || !isSourceText(v, expression) ? v : VALUE_LEFT_OUT;
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, key, structural, false));
  if (!isRecord(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    const stopped = key === STOPPED_KEY;
    out[k] = scrubValue(x, k, structural || STRUCTURAL_KEYS.has(k), stopped || (EXPRESSION_KEYS.has(k) && typeof x === "string"));
  }
  return out;
}

/**
 * `--no-source`: leave the text a card carries out of everything the bundle
 * writes. `attrs.source` (a Terraform root's file) goes whole. Every other
 * attribute value that is source text is replaced by {@link VALUE_LEFT_OUT}:
 * heredoc bodies, multi-line strings, expression text and long strings, at
 * any depth of `attrs` (the body, the evaluated arguments, a stack's
 * instances). Names, types, addresses, references, numbers, booleans and
 * short single-line literals stay, as do the graph's edges and groups.
 */
function dropSource(v: unknown): void {
  if (Array.isArray(v)) return v.forEach(dropSource);
  if (!isRecord(v)) return;
  if (isRecord(v.attrs)) {
    delete v.attrs.source;
    v.attrs = scrubValue(v.attrs, "attrs", false, false);
  }
  for (const [k, x] of Object.entries(v)) if (k !== "attrs") dropSource(x);
}

/** One snapshot as the bundle keeps it. Bodies that are not JSON pass through. */
export function shapeSnapshot(key: string, body: string, opts: ExportOptions = {}): string {
  let doc: unknown;
  try {
    doc = JSON.parse(body);
  } catch {
    return body;
  }
  if (!isRecord(doc)) return body;
  if (key === "/api/project") {
    // The switcher's recents are the operator's other projects; the approver
    // is their login. Neither is part of the picture.
    delete doc.recents;
    delete doc.approver;
  }
  if (key === "/api/terragucci" || key === "/api/terragucci/timeline") doc.files = opts.reportsBase ?? VIEWS_REPORTS_BASE;
  if (opts.noSource) dropSource(doc);
  return JSON.stringify(doc);
}

/**
 * Replace the capturing machine's paths with names: each served directory
 * (and a local reports directory) by its basename, then the home directory by
 * `~`. Longest first, so a member inside the root keeps its own name.
 */
export function exportScrubber(
  cfg: Pick<ServerOptions, "projectDir" | "projectDirs" | "workspace" | "terragucci" | "yodelReport" | "ciReportUrl" | "ciReportUrlDeclared">,
  home: string = homedir(),
): (text: string) => string {
  const dirs = [cfg.projectDir, ...(cfg.projectDirs ?? []), ...(cfg.workspace ? [cfg.workspace.root] : [])];
  const tg = cfg.terragucci?.source;
  if (tg && !/^[a-z0-9]+:\/\//i.test(tg)) dirs.push(resolve(tg));
  // #537: the yodel report's files are local; name them by their directory's basename.
  if (cfg.yodelReport) dirs.push(resolve(cfg.yodelReport));
  // #900: a run index on this machine (a file:// report URL, or a bare directory) is named by its basename too.
  for (const u of [cfg.ciReportUrl, cfg.ciReportUrlDeclared]) {
    if (!u) continue;
    if (u.startsWith("file://")) dirs.push(fileURLToPath(u));
    else if (!/^[a-z0-9]+:\/\//i.test(u)) dirs.push(resolve(u));
  }
  const pairs = new Map<string, string>();
  for (const d of dirs) {
    for (const p of [resolve(d), safeRealpath(d)]) if (p && p !== "/") pairs.set(p, basename(p));
  }
  const ordered = [...pairs].sort((a, b) => b[0].length - a[0].length);
  // A secret written as a literal import id (a password) is masked wherever the export would carry it.
  const secrets = [cfg.projectDir, ...(cfg.projectDirs ?? [])].filter((d): d is string => !!d).flatMap((d) => secretIdsUnder(d)).flatMap((v) => [JSON.stringify(v).slice(1, -1), v]);
  return (text) => {
    let out = text;
    for (const v of secrets) out = out.split(v).join("(sensitive value)");
    for (const [from, to] of ordered) out = out.split(from).join(to);
    if (home && home !== "/") out = out.split(home).join("~");
    return out;
  };
}

function safeRealpath(p: string): string | undefined {
  try {
    return realpathSync(p);
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Publishing a bundle to a bucket (#491): the one cloud write behold makes,
// and only when an export is asked for it.
// ---------------------------------------------------------------------------

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  jsonc: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};
export const contentType = (file: string): string => {
  const ext = file.includes(".") ? file.slice(file.lastIndexOf(".") + 1).toLowerCase() : "";
  return CONTENT_TYPES[ext] ?? (ext ? "application/octet-stream" : "text/plain; charset=utf-8");
};

/**
 * Where `--publish` may write: `s3://<bucket>/<…>/views/<name>`. A bundle has
 * an `index.html` and a `manifest.json` at its top, and a reports prefix has
 * an `index.html` of its own, so a destination outside a `views/` directory
 * (terragucci's reserved prefix, which it never writes) could overwrite a
 * page behold did not make. Refused rather than guessed at.
 */
export function publishTarget(spec: string): { bucket: string; prefix: string } | { error: string } {
  const m = /^s3:\/\/([^/]+)\/(.+?)\/?$/.exec(spec);
  if (!m) return { error: `--publish takes s3://<bucket>/<prefix>/views/<name>, not ${spec}` };
  const prefix = m[2]!;
  const parts = prefix.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return { error: `--publish ${spec}: the prefix has an empty, . or .. segment` };
  const at = parts.lastIndexOf("views");
  if (at < 0 || at !== parts.length - 2) {
    return { error: `--publish writes only to a views/<name> directory, such as s3://${m[1]}/${parts.filter((p) => p !== "views").join("/")}/views/behold: a bundle's index.html would overwrite the prefix's own pages anywhere else` };
  }
  return { bucket: m[1]!, prefix };
}

/** Cache-Control for a file whose name changes with its bytes. */
export const IMMUTABLE = "public, max-age=31536000, immutable";
/** Cache-Control for every other file: the reader asks the bucket again each time. */
export const NO_CACHE = "no-cache";

/** What a publish did. */
export interface Published {
  /** How many files were uploaded. */
  files: number;
  /** Keys of the previous export's snapshots this one removed. */
  removed: string[];
  /** Why the sweep of the previous export's files stopped short, when it did. The publish still succeeded. */
  warnings: string[];
}

/** The snapshot files a manifest names, each a plain `snapshots/<name>` so a delete can only land under the prefix. */
function manifestFiles(text: string): string[] {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return [];
  }
  const map = isRecord(doc) && isRecord(doc.keyToFile) ? doc.keyToFile : {};
  return Object.values(map).filter((f): f is string => typeof f === "string" && /^snapshots\/[A-Za-z0-9=_.-]+$/.test(f) && !f.includes(".."));
}

/** Every file under `outDir`, as sorted `/`-separated paths relative to it. */
export function bundleFiles(outDir: string): string[] {
  return (readdirSync(outDir, { recursive: true, withFileTypes: true }) as import("node:fs").Dirent[])
    .filter((d) => d.isFile())
    .map((d) => relative(outDir, join(d.parentPath, d.name)).split(sep).join("/"))
    .filter((f) => !f.startsWith(".wrangler/") && f !== ".assetsignore")
    .sort();
}

/**
 * Upload every file under `outDir` to `<prefix>/<path>` (#491), in the order
 * that keeps a reader from seeing a half-written view (#500): every file but
 * `manifest.json` and `index.html`, then `manifest.json`, then `index.html`.
 * A content-addressed snapshot is uploaded with IMMUTABLE, every other file
 * with NO_CACHE.
 *
 * Before uploading, it reads the previous `manifest.json` under the prefix
 * (one GET, no list call); after the new `index.html`, it deletes the
 * snapshots that manifest named and this export did not write, only under the
 * prefix. The sweep is best effort: a delete S3 refuses stops it with a
 * warning naming `s3:DeleteObject`, and the publish still succeeds.
 */
export async function publishBundle(outDir: string, target: { bucket: string; prefix: string }, client: Pick<S3Object, "put" | "get" | "delete">): Promise<Published> {
  const files = bundleFiles(outDir);
  const warnings: string[] = [];
  const at = (f: string) => `${target.prefix}/${f}`;

  let previous: string[] = [];
  try {
    const text = await client.get(at("manifest.json"));
    if (text !== undefined) previous = manifestFiles(text);
  } catch (e) {
    const note = e instanceof S3Error && e.status === 403 ? " (S3 answers 403 for a missing object too when the credentials lack s3:ListBucket)" : "";
    warnings.push(`the previous manifest.json could not be read, so its files are left in place: ${e instanceof Error ? e.message : String(e)}${note}`);
  }

  const last = ["manifest.json", "index.html"];
  const order = [...files.filter((f) => !last.includes(f)), ...last.filter((f) => files.includes(f))];
  for (const f of order) await client.put(at(f), readFileSync(join(outDir, f)), contentType(f), CONTENT_ADDRESSED.test(f) ? IMMUTABLE : NO_CACHE);

  const wrote = new Set(files);
  const removed: string[] = [];
  for (const f of previous) {
    if (wrote.has(f)) continue;
    try {
      await client.delete(at(f));
      removed.push(at(f));
    } catch (e) {
      const denied = e instanceof S3Error && (e.status === 403 || e.code === "AccessDenied");
      warnings.push(
        denied
          ? `the previous export's files were left in s3://${target.bucket}/${target.prefix}/: deleting them needs s3:DeleteObject on that prefix, which these credentials lack`
          : `the previous export's files were left in s3://${target.bucket}/${target.prefix}/: ${e instanceof Error ? e.message : String(e)}`,
      );
      break;
    }
  }
  return { files: files.length, removed, warnings };
}

const BUNDLE_README = `# behold — static export

An interactive, read-only snapshot of an estate captured by \`behold export\`.
No server or backend — everything runs client-side from the bundled snapshots.
Pan/zoom, the zoom dial, radial layout, the inspect pane, and the env/tier
pickers all work; there's no live observe or deploy.

## View it locally
It must be served over http (not opened as a \`file://\` — browsers block the
snapshot fetches on that protocol):
\`\`\`sh
npx serve .
# or
python3 -m http.server 8000
\`\`\`

## Deploy to Cloudflare (Workers Static Assets)
This folder is deploy-ready — an assets-only \`wrangler.jsonc\` is included (no
server code; the bundle is pure static). With [wrangler](https://developers.cloudflare.com/workers/wrangler/)
installed and Cloudflare auth set:
\`\`\`sh
npx wrangler deploy
# → https://<name>.<your-account>.workers.dev
\`\`\`
Auth: run \`npx wrangler login\`, or set \`CLOUDFLARE_API_TOKEN\` +
\`CLOUDFLARE_ACCOUNT_ID\`. Rename by editing \`"name"\` in \`wrangler.jsonc\`.

## Other static hosts
It's just files — GitHub Pages, S3, nginx, or Cloudflare Pages
(\`wrangler pages deploy .\`) all work.
`;
