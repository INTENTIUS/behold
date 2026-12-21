/// <reference lib="dom" />
/**
 * behold#1319: folder.js, the folder page's reader. web/folder-mode.js loads
 * it when a folder is picked and asks it two things:
 *
 *  - `takeSnapshot(files)`: the picked `FileList` into memory. Only the files
 *    src/folder-page/snapshot.ts keeps are read, each once with `File.text()`.
 *  - `answer(path, search)`: the `GET /api/project` or `GET /api/graph`
 *    answer for the snapshot, computed in the page by src/folder-read.ts.
 *
 * Nothing is sent anywhere: the snapshot lives in this module until the next
 * pick replaces it, and no storage is written.
 */
import { folderProject, readFolderGraph } from "../folder-read.ts";
import { setSnapshot } from "./fs-shim.ts";
import { policyAnswer, policyInputs, takePolicyFiles } from "./policy.ts";
import * as hcl2json from "./hcl2json-browser.ts";
import { SNAPSHOT_MAX_BYTES, SNAPSHOT_MAX_FILES, folderNameOf, keepFile } from "./snapshot.ts";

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
const answers = new Map<string, Promise<{ status: number; body: unknown }>>();

/** Read the kept files of a pick into memory. Throws, saying why, when the pick is too large. */
export async function takeSnapshot(files: ArrayLike<File>): Promise<Snapshot> {
  const list = Array.from(files);
  const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const name = folderNameOf(list.map(rel));
  if (!name) throw new Error("the pick holds no folder");
  const kept = list.map((f) => ({ f, path: rel(f), how: keepFile(rel(f)) })).filter((k) => k.how);
  if (kept.length > SNAPSHOT_MAX_FILES) throw new Error(`the folder holds ${kept.length} Terraform files, more than this page reads (${SNAPSHOT_MAX_FILES}); pick a smaller folder`);
  const bytes = kept.filter((k) => k.how === "read").reduce((n, k) => n + k.f.size, 0);
  if (bytes > SNAPSHOT_MAX_BYTES) throw new Error(`the folder's Terraform files are ${Math.round(bytes / 1024 / 1024)} MiB, more than this page reads (${SNAPSHOT_MAX_BYTES / 1024 / 1024} MiB); pick a smaller folder`);
  const map = new Map<string, string>();
  for (const k of kept) map.set(`/${k.path}`, k.how === "read" ? await k.f.text() : "");
  setSnapshot(map);
  takePolicyFiles(list.map((f) => ({ path: rel(f), file: f }))); // behold#1323: handles only, read when the Policy tab asks
  answers.clear();
  current = { name, read: kept.filter((k) => k.how === "read").length, named: kept.filter((k) => k.how === "name").length, left: list.length - kept.length, bytes };
  return current;
}

/** The query keys `/api/graph` answers here; anything else on the graph route is not in this view. */
const GRAPH_PARAMS = new Set(["detail", "alike", "collapse", "radial"]);

/** The answer for a read route, or undefined when this view has none for it. */
export function answer(path: string, search: string): Promise<{ status: number; body: unknown }> | undefined {
  if (!current) return undefined;
  const q = new URLSearchParams(search);
  if (path === "/api/project") return Promise.resolve({ status: 200, body: folderProject(current.name) });
  if (path.startsWith("/api/policy/")) return policyAnswer(path, search);
  if (path !== "/api/graph") return undefined;
  if ([...q.keys()].some((k) => !GRAPH_PARAMS.has(k))) return undefined;
  const detail = q.has("detail") ? Number(q.get("detail")) : undefined;
  const key = `${detail ?? ""}|${q.get("alike") ?? ""}|${q.get("collapse") ?? ""}`;
  let a = answers.get(key);
  if (!a) {
    a = readFolderGraph(`/${current.name}`, {
      ...(detail !== undefined && Number.isInteger(detail) && detail >= 0 && detail <= 3 ? { detail } : {}),
      alike: q.get("alike") !== "0",
      collapse: q.get("collapse") === "1",
      hcl2json,
    }).then(
      (r) => (r.ok ? { status: 200, body: { ...r.graph, folder: r.notes } } : { status: 422, body: r.refusal }),
      (e: unknown) => ({ status: 500, body: { error: `The folder could not be read: ${e instanceof Error ? e.message : String(e)}`, code: "folder-read", remedy: "Pick the folder again." } }),
    );
    answers.set(key, a);
  }
  return a;
}

/** behold#1323: the plan and policy paths checked so far, which the page rechecks after a new pick. */
export { policyInputs };

/** The picked folder's name, or undefined before a pick. */
export function picked(): Snapshot | undefined {
  return current;
}
