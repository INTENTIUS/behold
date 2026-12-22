/// <reference lib="dom" />
/**
 * behold#1323: the Policy tab's two routes on the folder page, answered in the
 * page from the picked folder:
 *
 *  - `GET /api/policy/plans`: the saved `show -json` plans in the folder, by
 *    serve's rules (src/policy-plans.ts): only each `.json` file's head is
 *    read, with `File.slice`; the walk's depth, caps and skipped directories
 *    are serve's. `policy` is `policy` when the folder holds that path, else
 *    the four ready-made sets, which the tab's Policies field then offers.
 *  - `GET /api/policy/check?plan=&policy=`: the check, answered as serve
 *    answers it, `{view}` (src/policy-view.ts `fromLocalCheck`) or a refusal
 *    with serve's code and words. The policy is read as ready-made
 *    re-exports or set names (src/folder-page/policy-files.ts); the plan goes,
 *    as a `File`, to the policy worker (policy-sets.js), which reads it, runs
 *    the sets and answers with every sensitive value replaced. A policy path
 *    holding any other file is the person's own TypeScript: behold#1324 runs
 *    it in a sandboxed frame (src/folder-page/own-policy.ts, loaded then).
 *
 * The pick's files are kept as `File` handles only, or, for a folder opened
 * with `showDirectoryPicker` (behold#1322), as the directory's file handles,
 * whose `getFile()` gives the file as it is now; a file is read when a route
 * needs it. Nothing is sent, stored or written. `policyWatches` names the
 * files whose change, while the page follows the folder, rechecks.
 */
import { fromLocalCheck, type PolicyView } from "../policy-view.ts";
import {
  DEFAULT_POLICY_PATH,
  PLAN_FILE_CAP,
  PLAN_HEAD_BYTES,
  PLAN_SCAN_DEPTH,
  PLAN_SCAN_DIRS,
  PLAN_SCAN_FILES,
  PLAN_SCAN_MAX,
  PLAN_SKIP_DIRS,
  SAVE_PLAN_REMEDY,
  looksLikePlan,
  planTooLarge,
  type PolicyCheckRefusal,
} from "../policy-plan.ts";
import { ALL_SETS, isScriptFile, policyFilesAt, readyMadeFile, setFiles, setsNamed, type ReadyMadeFile } from "./policy-files.ts";
import type { ReadyMadeAnswer } from "./policy-run.ts";

/** The worker file the bundle writes: the sets, chant's evaluator and the redaction, loaded at the first check. */
export const POLICY_WORKER_JS = "policy-sets.js";
/** The longest a check may run before the worker is stopped: chant's `PLAN_POLICY_TIMEOUT_MS`. */
export const POLICY_CHECK_TIMEOUT_MS = 60_000;
/** The largest policy file read to tell whether it is ready-made. A ready-made file is a few lines. */
export const POLICY_FILE_READ_MAX = 64 * 1024;

/** A picked file as this module uses it: a `File`, or a stub with the same reads. */
export type PickedFile = Pick<File, "size" | "lastModified" | "slice" | "text">;

/** A file of the folder: a `File` from the input, or a directory's file handle, read through `getFile()`. */
export type PolicyFile = PickedFile | { getFile(): Promise<PickedFile> };

const fileOf = (f: PolicyFile): Promise<PickedFile> => ("getFile" in f ? f.getFile() : Promise.resolve(f));

/** Runs one ready-made check: in the page, the worker; in a test, src/folder-page/policy-run.ts directly. */
export type PolicyRunner = (plan: PickedFile, planRel: string, files: ReadyMadeFile[]) => Promise<ReadyMadeAnswer>;
/** behold#1324: runs one check with own policies: in the page, own-policy.js; in a test, what the test gives. */
export type OwnPolicyRunner = (picked: ReadonlyMap<string, PolicyFile>, plan: PickedFile, planRel: string, root: string, entries: string[]) => Promise<ReadyMadeAnswer>;
/** behold#1324: the module that runs own policies, a file of the bundle requested at the first own check. */
export const OWN_POLICY_JS = "own-policy.js";

type Answer = { status: number; body: unknown };

let picked = new Map<string, PolicyFile>();
let plansListed: Promise<Answer> | undefined;
let runner: PolicyRunner | undefined;
let ownRunner: OwnPolicyRunner | undefined;
/** The plan and policy paths of every check asked since the page loaded: a new pick rechecks them. */
const asked = new Set<string>();
/** The last verdict of each check on the folder held now, by plan and policy path: the graph pane loads their findings. */
const views = new Map<string, PolicyView>();
/** Which folder's files `picked` holds: a check that ends after a new pick leaves no result. */
let taken = 0;
/** behold#1324: the bundle roots of own-policy checks asked so far. A file a policy may import from is under one. */
const ownRoots = new Set<string>();
const OWN_CODE_OR_JSON = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx|json)$/i;

const skipped = (dir: string) => dir.startsWith(".") || PLAN_SKIP_DIRS.has(dir);

/** Keep a handle to each picked file outside a skipped directory, by its path inside the folder. No file is read. */
export function takePolicyFiles(files: ReadonlyArray<{ path: string; file: PolicyFile }>): void {
  const next = new Map<string, PolicyFile>();
  for (const { path, file } of files) {
    const parts = path.split("/").filter(Boolean).slice(1);
    if (!parts.length || parts.slice(0, -1).some(skipped)) continue;
    next.set(parts.join("/"), file);
  }
  picked = next;
  plansListed = undefined;
  taken++;
  if (views.size) {
    views.clear();
    revision++;
  }
}

let revision = 0;
/** The verdicts of the checks that answered on the folder held now, and a number that changes when they do, as serve keeps them (src/graph-db/policy-checks.ts). */
export function heldChecks(): { revision: number; views: readonly PolicyView[] } {
  return { revision, views: [...views.values()] };
}
/** Hold a check's verdict in place of its earlier one; a refused check drops it, because what it said no longer stands. */
function hold(key: string, a: Answer): Answer {
  const had = views.delete(key);
  const view = a.status === 200 ? (a.body as { view?: PolicyView }).view : undefined;
  if (view) views.set(key, view);
  if (view || had) revision++;
  return a;
}

/** Use `run` for checks instead of the worker (tests). */
export function setPolicyRunner(run: PolicyRunner | undefined): void {
  runner = run;
}

/** Use `run` for checks with own policies instead of own-policy.js (tests). */
export function setOwnPolicyRunner(run: OwnPolicyRunner | undefined): void {
  ownRunner = run;
}

/** own-policy.js's runner, loaded at the first own check. The name is built so no bundler or type check follows it. */
const pageOwnRunner: OwnPolicyRunner = async (...args) => {
  const url = `./${OWN_POLICY_JS}`;
  const m = (await import(/* @vite-ignore */ url)) as { runOwnPolicyCheck: OwnPolicyRunner };
  return m.runOwnPolicyCheck(...args);
};

/** The plan and policy paths of the checks asked so far, which a new pick may have changed. */
export function policyInputs(): string[] {
  return [...asked];
}

/**
 * Whether a change to the file at `rel` (inside the folder) should recheck the policy while the page follows the
 * folder: a `.json` file the plan listing reaches (`PLAN_SCAN_DEPTH`), the `policy` path, and each plan or policy
 * path checked so far, or a file under one, and, behold#1324, a code or JSON file under the bundle root of an own
 * policy checked so far (a named file's siblings it may import).
 */
export function policyWatches(rel: string): boolean {
  const parts = rel.split("/");
  if (parts.slice(0, -1).some(skipped)) return false;
  if (rel.endsWith(".json") && parts.length <= PLAN_SCAN_DEPTH + 1) return true;
  for (const given of [DEFAULT_POLICY_PATH, ...asked]) {
    const p = relPath(given);
    if (p && (rel === p || rel.startsWith(`${p}/`))) return true;
  }
  if (OWN_CODE_OR_JSON.test(rel)) for (const root of ownRoots) if (root === "" || rel.startsWith(`${root}/`)) return true;
  return false;
}

const json = (status: number, body: unknown): Answer => ({ status, body });
const refusal = (r: PolicyCheckRefusal): Answer => json(422, r);

/** Does the folder hold `rel`, as a file or a directory? */
function holds(rel: string): boolean {
  if (picked.has(rel)) return true;
  const prefix = `${rel}/`;
  for (const k of picked.keys()) if (k.startsWith(prefix)) return true;
  return false;
}

/** The saved plans, as `GET /api/policy/plans` answers: serve's walk order, depth and caps. */
async function listPlans(): Promise<Answer> {
  // The tree of directories and `.json` files, walked as serve walks the disk: each directory's files by name, then its directories.
  type Dir = { files: string[]; dirs: Map<string, Dir> };
  const tree: Dir = { files: [], dirs: new Map() };
  for (const path of picked.keys()) {
    if (!path.endsWith(".json")) continue;
    const parts = path.split("/");
    let at = tree;
    for (const d of parts.slice(0, -1)) {
      let next = at.dirs.get(d);
      if (!next) at.dirs.set(d, (next = { files: [], dirs: new Map() }));
      at = next;
    }
    at.files.push(path);
  }
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const found: { path: string; mtime: number }[] = [];
  let dirs = 0;
  let heads = 0;
  let capped = false;
  const walk = async (d: Dir, depth: number): Promise<void> => {
    if (dirs >= PLAN_SCAN_DIRS) {
      capped = true;
      return;
    }
    dirs++;
    for (const path of [...d.files].sort(byName)) {
      if (heads >= PLAN_SCAN_FILES) {
        capped = true;
        continue;
      }
      heads++;
      const f = await fileOf(picked.get(path)!).catch(() => undefined);
      if (!f || f.size === 0 || f.size > PLAN_FILE_CAP) continue;
      const head = await f.slice(0, PLAN_HEAD_BYTES).text().catch(() => "");
      if (looksLikePlan(head)) found.push({ path, mtime: f.lastModified });
    }
    for (const name of [...d.dirs.keys()].sort(byName)) {
      if (depth >= PLAN_SCAN_DEPTH) {
        capped = true;
        continue;
      }
      await walk(d.dirs.get(name)!, depth + 1);
    }
  };
  await walk(tree, 0);
  found.sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : 1));
  if (found.length > PLAN_SCAN_MAX) capped = true;
  return json(200, {
    plans: found.slice(0, PLAN_SCAN_MAX).map((f) => ({ path: f.path, modified: new Date(f.mtime).toISOString() })),
    policy: holds(DEFAULT_POLICY_PATH) ? DEFAULT_POLICY_PATH : ALL_SETS,
    capped,
  });
}

/** A path as the person typed it, relative to the folder; undefined when it leaves the folder. */
function relPath(raw: string): string | undefined {
  const p = raw.trim().replace(/^(\.\/)+/, "").replace(/\/+$/, "");
  if (p.startsWith("/") || p.split("/").includes("..")) return undefined;
  return p;
}

const SERVE_ONLY = "Name the ready-made sets (aws, azure, gcp, checkov) in Policies, or check this policy with `behold serve`.";

/**
 * The ready-made files a policy path or set list runs, or, behold#1324, the bundle root and files of a path that holds
 * any other policy file, or the refusal that says why the page cannot run it.
 */
async function policyOf(policyRel: string): Promise<{ files: ReadyMadeFile[] } | { own: { root: string; entries: string[] } } | { refusal: PolicyCheckRefusal }> {
  if (holds(policyRel)) {
    const at = policyFilesAt(policyRel, [...picked.keys()].filter(isScriptFile));
    if ("error" in at) return { refusal: { error: `The policies could not be run.\n${at.error}`, code: "plan-policy-failed", remedy: SERVE_ONLY } };
    const files: ReadyMadeFile[] = [];
    for (const rel of at.files) {
      const f = await fileOf(picked.get(rel)!);
      const made = f.size <= POLICY_FILE_READ_MAX ? readyMadeFile(rel, await f.text()) : undefined;
      // A file the person wrote: the path's files run as their own policies, in the sandboxed frame. The bundle root is chant's: the directory named, or a named file's own.
      if (!made) return { own: { root: picked.has(policyRel) ? policyRel.split("/").slice(0, -1).join("/") : policyRel, entries: at.files } };
      files.push(made);
    }
    return { files };
  }
  const sets = setsNamed(policyRel);
  if (sets) return { files: setFiles(sets) };
  return { refusal: { error: `${policyRel} does not exist.`, code: "policy-missing", remedy: `Name a policy file or directory in the folder, or the ready-made sets: ${ALL_SETS}.` } };
}

/** The check, as `GET /api/policy/check` answers it. */
async function check(planRaw: string, policyRaw: string): Promise<Answer> {
  const planGiven = planRaw.trim();
  const policyGiven = policyRaw.trim() || (holds(DEFAULT_POLICY_PATH) ? DEFAULT_POLICY_PATH : ALL_SETS);
  if (!planGiven) return refusal({ error: "No plan file was named.", code: "plan-missing", remedy: SAVE_PLAN_REMEDY });
  asked.add(planGiven);
  asked.add(policyGiven);
  const planRel = relPath(planGiven);
  if (planRel === undefined) return refusal({ error: `${planGiven} is not inside the project.`, code: "plan-outside", remedy: SAVE_PLAN_REMEDY });
  const held = picked.get(planRel);
  if (!held) return refusal({ error: `${planGiven} does not exist.`, code: "plan-missing", remedy: SAVE_PLAN_REMEDY });
  const plan = await fileOf(held).catch(() => undefined); // a followed folder's file may have gone since the scan
  if (!plan) return refusal({ error: `${planGiven} does not exist.`, code: "plan-missing", remedy: SAVE_PLAN_REMEDY });
  const policyRel = relPath(policyGiven);
  if (policyRel === undefined) return refusal({ error: `${policyGiven} is not inside the project.`, code: "policy-outside", remedy: "Name a policy file or directory inside the project." });
  if (plan.size > PLAN_FILE_CAP) return refusal(planTooLarge(planGiven));
  const policy = await policyOf(policyRel);
  if ("refusal" in policy) return refusal(policy.refusal);
  if ("own" in policy) ownRoots.add(policy.own.root);
  const answer = "own" in policy ? await (ownRunner ?? pageOwnRunner)(picked, plan, planGiven, policy.own.root, policy.own.entries) : await (runner ?? workerRunner())(plan, planGiven, policy.files);
  if (!answer.ok) return refusal(answer.refusal);
  return json(200, {
    view: fromLocalCheck({ plan: planGiven, policy: policyGiven, checkedAt: new Date().toISOString(), ...answer.result, ruleFiles: {} }),
  });
}

/** The answer for a policy route, or undefined when this view has none for it. */
export function policyAnswer(path: string, search: string): Promise<Answer> | undefined {
  if (path === "/api/policy/plans") return (plansListed ??= listPlans());
  if (path !== "/api/policy/check") return undefined;
  const q = new URLSearchParams(search);
  const at = taken;
  const key = `${(q.get("plan") ?? "").trim()}\n${(q.get("policy") ?? "").trim()}`;
  return check(q.get("plan") ?? "", q.get("policy") ?? "").then((a) => (at === taken ? hold(key, a) : a)).catch((e: unknown) => json(500, { error: `The check could not run: ${e instanceof Error ? e.message : String(e)}`, code: "folder-policy", remedy: "Pick the folder again." }));
}

let worker: Worker | undefined;
let nextId = 0;

/** The policy worker, started at the first check: until then policy-sets.js is not requested. */
function workerRunner(): PolicyRunner {
  return (plan, planRel, files) =>
    new Promise<ReadyMadeAnswer>((resolve) => {
      worker ??= new Worker(`./${POLICY_WORKER_JS}`);
      const w = worker;
      const id = ++nextId;
      const done = (a: ReadyMadeAnswer) => {
        clearTimeout(timer);
        w.removeEventListener("message", onMessage);
        w.removeEventListener("error", onError);
        resolve(a);
      };
      const onMessage = (e: MessageEvent<{ id: number; answer: ReadyMadeAnswer }>) => {
        if (e.data && e.data.id === id) done(e.data.answer);
      };
      const onError = (e: ErrorEvent) => {
        e.preventDefault();
        if (worker === w) worker = undefined;
        done({ ok: false, refusal: { error: `The policies could not be run.\nthe policy worker failed: ${e.message || "no reason given"}`, code: "plan-policy-failed", remedy: "Reload the page and pick the folder again." } });
      };
      const timer = setTimeout(() => {
        w.terminate();
        if (worker === w) worker = undefined;
        done({ ok: false, refusal: { error: `The policies could not be run.\nthe check was stopped after ${POLICY_CHECK_TIMEOUT_MS / 1000} s`, code: "plan-policy-failed", remedy: "Check a smaller plan, such as one root's." } });
      }, POLICY_CHECK_TIMEOUT_MS);
      w.addEventListener("message", onMessage);
      w.addEventListener("error", onError);
      w.postMessage({ id, plan, planRel, files });
    });
}
