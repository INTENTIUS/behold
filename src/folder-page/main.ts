/// <reference lib="dom" />
/**
 * behold#1319: folder.js, the folder page's reader. web/folder-mode.js loads
 * it when a folder is picked and asks it two things:
 *
 *  - `takeSnapshot(files)`: the picked `FileList` into memory. Only the files
 *    src/folder-page/snapshot.ts keeps are read, each once with `File.text()`.
 *  - `answer(path, search)`: the `GET /api/project` or `GET /api/graph`
 *    answer for the snapshot, computed in the page by src/folder-read-core.ts.
 *
 *  - `takeTexts(name, files)`: the same snapshot from texts already in the
 *    page, for a demo folder the page was served with (web/folder-mode.js).
 *  - `graphSource()`: the folder's graph for the graph pane
 *    (src/folder-page/graph.ts), with what the policy checks found.
 *
 * What a folder needs beyond Terraform is loaded when a folder needs it: the
 * renderers when it holds a kustomization or a chart (./render.ts), and the
 * runner of a chant project when it holds one (./project.ts).
 *
 * Nothing is sent anywhere: the snapshot lives in this module until the next
 * pick replaces it, and no storage is written.
 */
import * as posixPath from "@intentius/chant/posix-path";
import { memoryFs, type ReadOnlyFs } from "@intentius/chant-lexicon-terraform/browser";
import type { GraphIR } from "@intentius/chant";
import { folderProject, readFolderGraphIn, type FolderFacts, type FolderGraphAnswer, type FolderGraphOptions, type FolderRefusal } from "../folder-read-core.ts";
import { posixBasename } from "../terraform-roots.ts";
import { heldChecks, policyAnswer, policyInputs, policyWatches, takePolicyFiles, type PolicyFile } from "./policy.ts";
import type { ChantReaders, ProjectReader } from "./chant-readers.ts";
import { chantReaders } from "./chant-workspace.ts";
import * as hcl2json from "./hcl2json-browser.ts";
import { FOLLOW_MAX, followFolder, isPlan, lastHandle, rememberHandle, scanFolder, type Following, type FollowEvent, type Scan } from "./folder-source.ts";
import { runAudit } from "./audit.ts";
import type { AuditReport } from "./audit-core.ts";
import { CHANT_RELEASE } from "../chant-release.ts";
import type { LintRead } from "../graph-db/finding-rows.ts";
import type { GraphSource } from "./graph.ts";
import { PROJECT_JS } from "./project-names.ts";
import { pageRenderers } from "./render.ts";
import { FILE_MAX_BYTES, SNAPSHOT_MAX_BYTES, SNAPSHOT_MAX_FILES, folderNameOf, holdsSecret, keepContext, keepFile, remotesOnly, type Keep } from "./snapshot.ts";
import type { WasmFiles } from "./wasm-loader.ts";

export interface Snapshot {
  name: string;
  /** Files read, and names kept without their text. */
  read: number;
  named: number;
  /** Files in the pick the page left alone. */
  left: number;
  bytes: number;
}

let current: Snapshot | undefined;
/** The picked files as the reader's read-only file system (chant's `memoryFs`). */
let fs: ReadOnlyFs = memoryFs({});
/** The same files as the renderers take them: a chart archive as its bytes. */
let rendered: WasmFiles = {};
/** The files too large to read, each a sentence for the page. */
let tooLarge: string[] = [];
/** What the last read found the folder to be, by which `/api/project` answers. */
let facts: Promise<FolderFacts | undefined> | undefined;
/** The audit of the snapshot, once the Audit tab asked for it. */
interface HeldAudit {
  asked: Promise<{ status: number; body: unknown }>;
  report?: AuditReport;
  at?: string;
}
let audit: HeldAudit | undefined;
const answers = new Map<string, Promise<{ status: number; body: unknown }>>();
/** Counts the snapshots held, so a read that ends after a new pick is known to be of the old one. */
let picks = 0;
/** The composed graph of the snapshot, before the lenses, once a read at serve's own detail made it. */
let composed: { ir: GraphIR; members: string[]; lint: LintRead[]; readAt: string } | undefined;

/** Read the kept files of a pick into memory. Throws, saying why, when the pick is too large. */
export async function takeSnapshot(files: ArrayLike<File>): Promise<Snapshot> {
  const list = Array.from(files);
  const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const name = folderNameOf(list.map(rel));
  if (!name) throw new Error("the pick holds no folder");
  return choose(name, list.map((f) => ({ path: rel(f), file: f })));
}

/** Hold a folder given as texts, `path` inside the folder: the same snapshot a pick of that folder gives. A file with no text is kept by name only. */
export async function takeTexts(name: string, files: ReadonlyArray<{ path: string; text?: string }>): Promise<Snapshot> {
  const lastModified = Date.now();
  const list = files.map((f) => ({ path: `${name}/${f.path}`, file: new File([f.text ?? ""], posixBasename(f.path), { lastModified }) }));
  return choose(name, list);
}

/** The files of a listing the page keeps, held. A credentials file is not even handed to the Policy tab. */
async function choose(name: string, all: ReadonlyArray<{ path: string; file: File }>): Promise<Snapshot> {
  const list = all.filter((x) => !holdsSecret(x.path.slice(x.path.lastIndexOf("/") + 1)));
  const ctx = keepContext(list.map((x) => x.path));
  const chosen: { f: File; path: string; how: Keep }[] = [];
  for (const { path, file } of list) {
    const how = keepFile(path, ctx);
    chosen.push({ f: file, path, how: how && (await isPlan(path, file)) ? null : how });
  }
  return keep(name, chosen, all.length, list);
}

/**
 * Hold the kept files of `all` (`seen` files were listed) as the snapshot every read sees, and hand the Policy tab
 * `files`, every file of the folder as a `File` or a handle, read only when the tab names one (behold#1323).
 */
async function keep(name: string, all: { f: File; path: string; how: Keep }[], seen: number, files: ReadonlyArray<{ path: string; file: PolicyFile }>): Promise<Snapshot> {
  const kept = all.filter((k) => k.how);
  if (kept.length > SNAPSHOT_MAX_FILES) throw new Error(`the folder holds ${kept.length} files a graph could be drawn from, more than this page reads (${SNAPSHOT_MAX_FILES}); pick a smaller folder`);
  const large = kept.filter((k) => k.how !== "name" && k.f.size > FILE_MAX_BYTES);
  const read = kept.filter((k) => k.how !== "name" && !large.includes(k));
  const bytes = read.reduce((n, k) => n + k.f.size, 0);
  const mib = (n: number) => Math.round(n / 1024 / 1024);
  if (bytes > SNAPSHOT_MAX_BYTES) throw new Error(`the folder's files are ${mib(bytes)} MiB, more than this page reads (${mib(SNAPSHOT_MAX_BYTES)} MiB); pick a smaller folder`);
  const map = new Map<string, string>(kept.map((k) => [`/${k.path}`, ""]));
  const binary: WasmFiles = {};
  for (const k of read) {
    if (k.how === "bytes") binary[`/${k.path}`] = new Uint8Array(await k.f.arrayBuffer());
    else map.set(`/${k.path}`, k.path === `${name}/.git/config` ? remotesOnly(await k.f.text()) : await k.f.text());
  }
  fs = memoryFs(map);
  rendered = { ...Object.fromEntries(map), ...binary };
  tooLarge = large.map((k) => `${k.path.slice(name.length + 1)} is ${mib(k.f.size)} MiB and was not read: this page reads files up to ${mib(FILE_MAX_BYTES)} MiB`);
  takePolicyFiles(files); // behold#1323: handles only, read when the Policy tab asks
  answers.clear();
  picks++;
  composed = undefined;
  audit = undefined;
  facts = undefined;
  chant = undefined;
  current = { name, read: read.length, named: kept.length - read.length, left: seen - kept.length, bytes };
  return current;
}

const fromScan = (scan: Scan): Promise<Snapshot> => keep(scan.name, scan.entries.map((e) => ({ f: e.file, path: e.path, how: e.how })), scan.seen, scan.files);

/** A change only the Policy tab reads: its files are taken again, and the snapshot drawn stays. */
const policyOnly = async (scan: Scan): Promise<Snapshot | undefined> => {
  takePolicyFiles(scan.files);
  return current;
};

interface Opened {
  signature: string;
  policySignature: string;
  /** The files followed: the kept ones and the plan and policy files watched. */
  files: number;
}

/** Read a directory handle (`showDirectoryPicker`'s) into the snapshot. Read-only: it is listed and each kept file read once. */
export async function openHandle(handle: FileSystemDirectoryHandle): Promise<Snapshot & Opened> {
  const scan = await scanFolder(handle, policyWatches);
  const snap = await fromScan(scan);
  return { ...snap, signature: scan.signature, policySignature: scan.policySignature, files: scan.entries.length + scan.watched };
}

export interface FollowState {
  /** "observer" or "poll" while following, "capped" for a folder past the cap, undefined when it could not be watched. */
  mode: Following["mode"] | "capped";
  stop(): void;
}

/** Follow `handle` after `openHandle` drew it: `on` hears each re-read snapshot and the end of following. */
export async function follow(handle: FileSystemDirectoryHandle, opened: Opened, on: (e: FollowEvent) => void): Promise<FollowState> {
  if (opened.files > FOLLOW_MAX) return { mode: "capped", stop() {} };
  return followFolder(handle, opened, (scan, graph) => (graph ? fromScan(scan) : policyOnly(scan)), on, { watch: policyWatches });
}

export { FOLLOW_MAX, lastHandle, rememberHandle };

/** The query keys `/api/graph` answers here; anything else on the graph route is not in this view. */
const GRAPH_PARAMS = new Set(["detail", "alike", "collapse", "radial", "logical"]);

/** The answer for a read route, or undefined when this view has none for it. */
export function answer(path: string, search: string): Promise<{ status: number; body: unknown }> | undefined {
  if (!current) return undefined;
  const q = new URLSearchParams(search);
  if (path === "/api/project") return projectAnswer(current.name);
  if (path.startsWith("/api/policy/")) return policyAnswer(path, search);
  if (path === "/api/audit") return auditAnswer(current.name);
  if (path !== "/api/graph") return undefined;
  if ([...q.keys()].some((k) => !GRAPH_PARAMS.has(k))) return undefined;
  const detail = q.has("detail") ? Number(q.get("detail")) : undefined;
  const key = `${detail ?? ""}|${q.get("alike") ?? ""}|${q.get("collapse") ?? ""}|${q.get("logical") ?? ""}|${q.get("radial") ?? ""}`;
  let a = answers.get(key);
  if (!a) {
    a = read(current.name, {
      ...(detail !== undefined && Number.isInteger(detail) && detail >= 0 && detail <= 3 ? { detail } : {}),
      alike: q.get("alike") !== "0",
      collapse: q.get("collapse") === "1",
      logical: q.get("logical") === "1",
      radial: q.get("radial") === "1",
    }).then(
      (r) => (r.ok ? { status: 200, body: { ...r.graph, folder: { ...r.notes, limits: [...r.notes.limits, ...tooLarge] } } } : { status: 422, body: r.refusal }),
      (e: unknown) => ({ status: 500, body: { error: `The folder could not be read: ${e instanceof Error ? e.message : String(e)}`, code: "folder-read", remedy: "Pick the folder again." } }),
    );
    answers.set(key, a);
  }
  return a;
}

/** chant's readers over the snapshot, made at its first read. */
let chant: ChantReaders | undefined;

/** chant-project.js's reader, loaded the first time a chant project is read. The name is built so no bundler or type check follows it. */
const projectOf = (folder: string): ProjectReader => {
  let reader: Promise<ProjectReader> | undefined;
  return async (request) => {
    const url = `./${PROJECT_JS}`;
    reader ??= import(/* @vite-ignore */ url).then((m: typeof import("./project.ts")) => m.projectReader(folder, m.pageSteps));
    return (await reader)(request);
  };
};

/** Read the snapshot. At serve's own detail it keeps a copy of the composed graph for the graph pane: the passes after it change the nodes. */
function read(name: string, opts: FolderGraphOptions): Promise<FolderGraphAnswer> {
  const at = picks;
  const readAt = new Date().toISOString();
  chant ??= chantReaders({ hcl2json, render: pageRenderers(rendered), project: projectOf(`/${name}`) });
  const r = readFolderGraphIn({ fs, path: { ...posixPath, basename: posixBasename, sep: "/" }, hcl2json, ...(chant ? { chant } : {}) }, `/${name}`, {
    ...opts,
    ...(!opts.logical && (opts.detail === undefined || opts.detail === 2) ? { onComposed: (ir: GraphIR, members: readonly string[], lint: readonly LintRead[]) => void (at === picks && (composed = { ir: structuredClone(ir), members: [...members], lint: structuredClone([...lint]), readAt })) } : {}),
  });
  if (at === picks) facts ??= r.then((x) => x.facts, () => undefined);
  return r;
}

/** `/api/project` for the snapshot: what the folder is comes from reading it, so the first ask starts the graph the page asks for next. */
async function projectAnswer(name: string): Promise<{ status: number; body: unknown }> {
  if (!facts) void answer("/api/graph", "");
  return { status: 200, body: folderProject(name, await facts, `/${name}`) };
}

/** `/api/audit`: chant's audit of the snapshot, run in its worker the first time it is asked for. */
function auditAnswer(name: string): Promise<{ status: number; body: unknown }> {
  if (!audit) {
    const files = Object.fromEntries(Object.entries(rendered).filter((e): e is [string, string] => typeof e[1] === "string"));
    const mine: HeldAudit = {
      asked: runAudit(files, `/${name}`, CHANT_RELEASE.version).then(
        (report) => {
          mine.report = report;
          mine.at = new Date().toISOString();
          return { status: 200, body: { report } };
        },
        (e: unknown) => ({ status: 500, body: { error: `The folder could not be audited: ${e instanceof Error ? e.message : String(e)}`, code: "folder-audit", remedy: "" } }),
      ),
    };
    audit = mine;
  }
  return audit.asked;
}

/** Changes when the graph pane's rows would: a new snapshot, or a check that answered or was refused. */
export function graphVersion(): string {
  return `${picks}.${heldChecks().revision}.${audit?.at ?? ""}`;
}

/** The snapshot's graph as serve's graph pane reads it, with each check's findings, or why the folder has none. */
export async function graphSource(): Promise<GraphSource | { refusal: FolderRefusal | { error: string; code: string; remedy: string } }> {
  if (!current) return { refusal: { error: "No folder is open.", code: "folder-none", remedy: "Open a folder first." } };
  const name = current.name;
  if (!composed) {
    const r = await read(name, {});
    if (!r.ok) return { refusal: r.refusal };
  }
  if (!composed) return graphSource(); // picked again while it was read
  return { ...composed, from: `the folder ${name}, read in this page`, checks: heldChecks().views, ...(audit?.report ? { audit: { report: audit.report, at: audit.at! } } : {}) };
}

/** behold#1323: the plan and policy paths checked so far, which the page rechecks after a new pick. */
export { policyInputs };

/** The picked folder's name, or undefined before a pick. */
export function picked(): Snapshot | undefined {
  return current;
}
