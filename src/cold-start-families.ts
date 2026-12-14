/**
 * `behold cold-start`'s List and Match for folders whose code uses another
 * provider family than AWS (src/cold-start-providers.ts): each family's scope
 * said on the first screen, its listing run with that scope, and a plain stop
 * where a scope, a sign-in, a package or the engine is missing.
 *
 * An estate whose code is all AWS goes through none of this: every function
 * here answers nothing for it, so its List and Match are what they were.
 */
import { join, relative } from "node:path";
import { findEngine, type RunnerDeps } from "./cold-start-run.ts";
import { ENGINE_AWS_ONLY, FAMILY_WORDS, engineTakesIndexScope, estateFamilies, folderFamilies, folderScopes, type FamilyScope, type ScopeStop, type Upstream } from "./cold-start-providers.ts";

/** What the command needs of its session: the same names src/cold-start-cli.ts's Session has. */
export interface FamilySession {
  project: string;
  io: { env: NodeJS.ProcessEnv; stderr(t: string): void; pollMs?: number; coldStartRun?: Partial<Pick<RunnerDeps, "resolve" | "engineScopes">> };
  o: { status: boolean };
  memory: Record<string, string>;
  F: { runs?: { runs?: Record<string, Record<string, unknown>> }; roots?: { roots?: { dir: string; reads?: { address?: string; upstream?: string }[]; outputs?: { values?: Record<string, string> } | null }[] } };
  forceReread: boolean;
  units(): { dir: string; deployment?: string; label: string; key: string }[];
  get(path: string): Promise<any>;
  post(path: string, body: unknown): Promise<{ status: number; body: any }>;
  refresh(reread?: boolean): Promise<void>;
  /** The families whose listing could not read a kind a matched folder declares. */
  cannotTell?(): Set<string>;
}

/** A stop the command prints: the shapes of its own Action. */
export type FamilyStop = { kind: "usage" | "fix" | "failed"; text: string[]; lines?: string[]; tail?: string[]; need?: VarNeed | EnvNeed };

/** A value a folder's provider block needs before its scope is known: the variable and what it holds ("kubeconfig file"). */
export type VarNeed = { what: "var"; name: string; holds: string; initial?: string; choices?: { value: string; source: string }[] };

/** A setting in this shell a provider's scope comes from (ARM_SUBSCRIPTION_ID): asked for this session only. */
export type EnvNeed = { what: "env"; name: string; holds: string; initial?: string; source?: string };

/** The environment variable a usage stop's own `NAME=<what> behold cold-start .` line asks for, if it asks for one. */
export function envNeedOf(lines: readonly string[] | undefined): EnvNeed | undefined {
  const m = /^([A-Z][A-Z0-9_]*)=<([^>]+)> behold cold-start\b/.exec(lines?.[0] ?? "");
  return m ? { what: "env", name: m[1]!, holds: m[2]! } : undefined;
}

/** The variable a usage stop's own `--var name=<what>` line asks for, if it asks for one. */
export function varNeedOf(lines: readonly string[] | undefined): VarNeed | undefined {
  const m = /^--var ([A-Za-z_][A-Za-z0-9_-]*)=<([^>]+)>$/.exec(lines?.[0] ?? "");
  return m ? { what: "var", name: m[1]!, holds: m[2]! } : undefined;
}

function folders(s: FamilySession): { dir: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const u of s.units()) if (!seen.has(u.dir)) seen.set(u.dir, u.dir === "." ? "The repository's root folder" : u.dir);
  return [...seen].map(([dir, label]) => ({ dir, label }));
}

/** Whether the estate's code uses AWS (or names no family at all, as before). */
export function usesAws(s: FamilySession): boolean {
  return estateFamilies(folders(s).map((f) => join(s.project, f.dir))).includes("aws");
}

/**
 * The folder a read of another folder's outputs names, from the Open step's
 * reads: a remote state read, or a read of the estate outputs that folder
 * publishes. With the plain values it has published, once the engine read
 * them back (the outputs run of the new-backend ending).
 */
export function rootUpstream(s: Pick<FamilySession, "project" | "F">): Upstream {
  return (dir, name, kind = "terraform_remote_state") => {
    const roots = s.F.roots?.roots ?? [];
    const root = roots.find((r) => join(s.project, r.dir) === dir);
    const up = root?.reads?.find((x) => x.address === `data.${kind}.${name}`)?.upstream;
    if (!up) return undefined;
    const values = roots.find((r) => r.dir === up)?.outputs?.values;
    return { dir: join(s.project, up), label: up === "." ? "the root folder" : up, ...(values ? { published: values } : {}) };
  };
}

/** Every other family's scope across the folders, each once, and every stop. */
export function estateScopes(s: FamilySession): { scopes: FamilyScope[]; stops: ScopeStop[] } {
  const scopes: FamilyScope[] = [];
  const stops: ScopeStop[] = [];
  // A remote state read names a folder of this repository: the Open step's reads say which.
  const upstream = rootUpstream(s);
  for (const f of folders(s)) {
    const r = folderScopes(join(s.project, f.dir), f.label, { env: s.io.env, vars: s.memory, upstream });
    for (const x of r.scopes) if (!scopes.some((y) => y.family === x.family && y.scopeId === x.scopeId && y.context === x.context)) scopes.push(x);
    stops.push(...r.stops);
  }
  return { scopes, stops };
}

/**
 * The folders held back: one whose provider behold cannot connect yet (a
 * stop to fix in that folder), and every folder that reads its state, at any
 * depth. Only when another folder can go on: else the stop is the estate's.
 */
export function heldFolders(s: FamilySession): { dir: string; label: string; text: string[] }[] {
  const { stops } = estateScopes(s);
  const fix = stops.filter((x) => x.kind === "fix");
  if (!fix.length) return [];
  const roots = s.F.roots?.roots ?? [];
  const held = new Map<string, string[]>();
  for (const x of fix) {
    const dir = relative(s.project, x.dir) || ".";
    held.set(dir, [...(held.get(dir) ?? []), ...x.text]);
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of roots) {
      if (held.has(r.dir)) continue;
      const up = (r.reads ?? []).map((x) => x.upstream).find((u) => u !== undefined && held.has(u));
      if (up === undefined) continue;
      held.set(r.dir, [`${r.dir === "." ? "The root folder" : r.dir} reads the state of ${up === "." ? "the root folder" : up}, which is held back.`]);
      grew = true;
    }
  }
  const all = folders(s);
  if (all.every((f) => held.has(f.dir))) return [];
  return all.filter((f) => held.has(f.dir)).map((f) => ({ dir: f.dir, label: f.label, text: held.get(f.dir)! }));
}

/** The first screen's line for each other family's scope: "Cluster kind-qfl (context kind-qfl, your code)." */
export function familyScopeLines(s: FamilySession): string[] {
  return estateScopes(s).scopes.map((x) => x.words);
}

/** The providers a listing covers, as the first screen's outside line says them. */
export function listedFamilyNames(dir: string): string[] {
  const f = folderFamilies(dir).map((x) => x.family);
  return f.length ? f : ["aws"];
}

const tried = new WeakMap<FamilySession, Map<string, number>>();
const keyOf = (x: FamilyScope) => `${x.family}/${x.scopeId}/${x.context ?? ""}`;

/** Whether the kept listing run of this family is of this scope and finished. */
function listed(s: FamilySession, x: FamilyScope): Record<string, unknown> | undefined {
  const r = s.F.runs?.runs?.[`list:${x.family}`];
  if (!r || r.scopeId !== x.scopeId) return undefined;
  if (x.context && !String(r.line ?? "").includes(`--context ${x.context}`)) return undefined;
  return r;
}

/** What a family's sign-in needs to read every kind: said when the listing was refused. Data. */
export const READ_PERMISSION: Readonly<Record<string, string>> = Object.freeze({
  aws: "read access to every service the code uses (the ReadOnlyAccess policy covers them)",
  kubernetes: "get and list on every kind the code uses (the view cluster role, plus secrets if the code holds any)",
  azure: "the Reader role on the subscription",
  gcp: "the Viewer role on the project",
  cloudflare: "an API token with read permission for each product the code uses (Account and Zone read)",
});

/** The family a resource type belongs to, by its provider prefix: aws when none is known. */
export function familyOfType(type: string): string {
  if (/^(azurerm|azapi|azuread)_/.test(type)) return "azure";
  if (/^google(-beta)?_/.test(type)) return "gcp";
  if (/^kubernetes_/.test(type)) return "kubernetes";
  if (/^cloudflare_/.test(type)) return "cloudflare";
  return "aws";
}

/**
 * A listing that could not observe every kind it was asked to list, because
 * the sign-in was refused: the stop at List, with what could not be read and
 * the permission it lacks. Undefined when it observed what it was asked.
 */
export function unreadStop(family: string, what: string, rec: Record<string, unknown> | undefined): FamilyStop | undefined {
  const u = (rec?.result as { unread?: { listed: number; notObserved: number; denied: string[]; status?: string } } | undefined)?.unread;
  if (!u || !u.status) return undefined;
  return {
    kind: "fix",
    text: [
      `The listing of ${what} could not read ${u.notObserved} of the kinds it was asked for: the sign-in was refused (HTTP ${u.status}). Without them behold cannot tell which resources exist.`,
      ...u.denied.map((d) => `  ${d}`),
      `Give the sign-in ${READ_PERMISSION[family] ?? "read access to every kind the code uses"}. Then run behold cold-start again: it lists again.`,
    ],
  };
}

/**
 * List every other family's scope the code reaches, after AWS's own listing.
 * Answers a stop, or undefined when each is listed. `first` is asked before
 * any listing: the question of where the state goes, for an estate with no
 * AWS listing to ask it before.
 */
export async function decideFamilyLists<A = FamilyStop>(s: FamilySession, first?: () => A | undefined): Promise<FamilyStop | A | undefined> {
  const { scopes, stops } = estateScopes(s);
  if (!scopes.length && !stops.length) return undefined;
  if (stops.length) {
    const kind = stops.some((x) => x.kind === "fix") ? "fix" : "usage";
    // A missing variable is asked on its own: the first stop's, typed on a screen or given with --var.
    const need = kind === "usage" ? (varNeedOf(stops[0]!.lines) ?? envNeedOf(stops[0]!.lines)) : undefined;
    return { kind, text: stops.flatMap((x) => x.text), ...(stops.some((x) => x.lines) ? { lines: [...new Set(stops.flatMap((x) => x.lines ?? []))] } : {}), ...(need ? { need } : {}) };
  }
  const ask = first?.();
  if (ask) return ask;
  const mine = tried.get(s) ?? new Map<string, number>();
  tried.set(s, mine);
  for (const x of scopes) {
    const rec = listed(s, x);
    const what = `${FAMILY_WORDS[x.family].name} ${FAMILY_WORDS[x.family].scope} ${x.scopeId}`;
    // A listing the sign-in was refused for lists again once per run; refused again, it stops here.
    const refused = rec && rec.state === "succeeded" ? unreadStop(x.family, what, rec) : undefined;
    if (refused && (mine.get(keyOf(x)) ?? 0) > 0) return refused;
    // A kind a matched folder declares that the listing could not read: listed again once per run.
    const again = !!s.cannotTell?.().has(x.family) && !mine.has(keyOf(x));
    if (rec && rec.state === "succeeded" && !refused && !again) continue;
    if (rec && rec.state === "running") {
      if (rec.elsewhere) return { kind: "fix", text: [`The listing of ${what} is running in another command. Run behold cold-start again when it ends.`] };
    }
    if (s.o.status) return { kind: "fix", text: [`Next: list ${what}. Run behold cold-start without --status.`] };
    if ((mine.get(keyOf(x)) ?? 0) > 0 && rec && rec.state !== "succeeded") {
      return { kind: "failed", text: [`Listing ${what} stopped (${String(rec.state)}${rec.exit !== undefined && rec.exit !== null ? `, exit ${String(rec.exit)}` : ""}).`, "Its last lines are below. Fix what they name, then run behold cold-start again."], tail: Array.isArray(rec.tail) ? (rec.tail as string[]) : [] };
    }
    mine.set(keyOf(x), (mine.get(keyOf(x)) ?? 0) + 1);
    const done = await listOne(s, x, what);
    if (done) return done;
  }
  return undefined;
}

/**
 * Step 6's second listing of every other family's scope, newer than `since`
 * (the last plan): the comparison reads it. Answers a stop, or undefined when
 * each is listed again.
 */
export async function decideFamilyRelists(s: FamilySession, since: number): Promise<FamilyStop | undefined> {
  const { scopes } = estateScopes(s);
  const mine = tried.get(s) ?? new Map<string, number>();
  tried.set(s, mine);
  for (const x of scopes) {
    const rec = s.F.runs?.runs?.[`relist:${x.family}`];
    const at = Date.parse(String(rec?.startedAt ?? "")) || 0;
    if (rec && rec.state === "succeeded" && at >= since && rec.scopeId === x.scopeId) continue;
    const what = `${FAMILY_WORDS[x.family].name} ${FAMILY_WORDS[x.family].scope} ${x.scopeId}`;
    if (s.o.status) return { kind: "fix", text: [`Next: list ${what} again. Run behold cold-start without --status.`] };
    const key = `relist/${keyOf(x)}`;
    if ((mine.get(key) ?? 0) > 0) return { kind: "failed", text: [`Listing ${what} again stopped.`, "Its last lines are below. Fix what they name, then run behold cold-start again."], tail: Array.isArray(rec?.tail) ? (rec!.tail as string[]) : [] };
    mine.set(key, 1);
    const done = await listOne(s, x, what, "relist");
    if (done) return done;
  }
  return undefined;
}

/** Start one family's listing through the run route, and wait for it. A refusal is a stop. */
async function listOne(s: FamilySession, x: FamilyScope, what: string, run: "list" | "relist" = "list"): Promise<FamilyStop | undefined> {
  s.io.stderr(`Listing ${what}${run === "relist" ? " again" : ""}...\n`);
  const inputs = { family: x.family, scopeId: x.scopeId, ...(x.kubeconfig ? { kubeconfig: x.kubeconfig } : {}), ...(x.context ? { context: x.context } : {}) };
  const res = await s.post("/api/cold-start/run", { run, inputs });
  if (res.status === 422 && res.body.check) {
    const fail = (res.body.check.checks || []).find((c: { status?: string }) => c.status === "fail");
    return { kind: "fix", text: [fail ? `${fail.text}${fail.fix ? ` ${fail.fix}` : ""}` : `behold refused to list ${what}.`] };
  }
  if (res.status !== 202) return { kind: "failed", text: [res.body.error || `behold refused to list ${what} (${res.status}).`] };
  let record = res.body.record;
  const started = Date.now();
  while (record && record.state === "running") {
    await new Promise((d) => setTimeout(d, s.io.pollMs ?? 250));
    const r = await s.get(`/api/cold-start/log?run=${run}&family=${encodeURIComponent(x.family)}&from=0`);
    if (r && r.record) record = r.record;
  }
  const secs = Math.round((Date.now() - started) / 1000);
  s.io.stderr(`Listing ${what}: ${record && record.state === "succeeded" ? "done" : record ? record.state : "gone"} in ${secs}s\n`);
  s.forceReread = true;
  await s.refresh(true);
  if (!record || record.state !== "succeeded") {
    return { kind: "failed", text: [`Listing ${what} stopped${record && record.exit !== undefined && record.exit !== null ? ` with exit ${record.exit}` : ""}.`, "Its last lines are below. Fix what they name, then run behold cold-start again."], tail: (record && record.tail) || [] };
  }
  return undefined;
}

/**
 * The folders the engine can match now, and the stop for the rest: a folder
 * whose code uses another family than AWS needs an engine that pairs that
 * family's listing (`-index-scope`). Every folder is kept when the engine
 * takes it, or when its answer is unknown (the run then says).
 */
export function familyPairs<U extends { dir: string; label: string }>(s: Pick<FamilySession, "project" | "io">, units: U[]): { units: U[]; stop?: FamilyStop } {
  const needs = units.filter((u) => folderFamilies(join(s.project, u.dir)).some((f) => f.family !== "aws"));
  if (!needs.length) return { units };
  const engine = s.io.coldStartRun?.resolve ? s.io.coldStartRun.resolve("engine", s.io.env) : findEngine(s.io.env);
  const tool = engine && "cmd" in engine ? { cmd: engine.cmd, pre: engine.pre } : engine && "path" in engine ? { cmd: engine.path, pre: [] as string[] } : undefined;
  const answer = !tool ? undefined : s.io.coldStartRun?.engineScopes ? s.io.coldStartRun.engineScopes(tool as never, s.io.env) : engineTakesIndexScope(tool.cmd, tool.pre, s.io.env);
  if (answer !== false) return { units };
  const names = [...new Set(needs.flatMap((u) => folderFamilies(join(s.project, u.dir)).filter((f) => f.family !== "aws").map((f) => FAMILY_WORDS[f.family].name)))];
  return {
    units: units.filter((u) => !needs.includes(u)),
    stop: {
      kind: "fix",
      text: [`${ENGINE_AWS_ONLY} ${needs.map((u) => u.label).join(", ")} use${needs.length === 1 ? "s" : ""} ${names.join(" and ")}: those resources cannot be matched with it yet. The listing is on this computer.`, `Put an engine that pairs ${names.join(" and ")} listings in place (CHOUDOUFU_BIN names one), then run behold cold-start again.`],
    },
  };
}

type Listed = { node?: unknown; owner?: unknown; id?: unknown; native_id?: unknown };
type PairReport = { paired?: Listed[]; kept?: Listed[] } | null | undefined;

/** The scope a listed node sits in: an AWS region, a Kubernetes namespace ("cluster" for cluster-wide), a resource group. */
export const scopeOfNode = (node: unknown): string => String(node ?? "").split("/")[2] ?? "";

/**
 * Which listed resources a folder may be offered as a match by hand: none the
 * engine marks as another owner's, and only those in a scope where this
 * folder's code already matched something (else where the estate's did). A
 * resource in a scope the code never reaches (a system namespace, a region
 * the code does not use) is no candidate, and with no scope matched yet none
 * is. An object any folder of the estate matched is taken.
 */
export function candidateFilter(own: PairReport, estate: readonly PairReport[]): (c: Listed) => boolean {
  const scopesOf = (rs: readonly PairReport[]) => new Set(rs.flatMap((r) => (r?.paired ?? []).map((p) => scopeOfNode(p.node))).filter(Boolean));
  const mine = scopesOf([own]);
  const scopes = mine.size ? mine : scopesOf(estate);
  const free = untakenFilter(own, estate);
  return (c) => !String(c.owner ?? "") && scopes.has(scopeOfNode(c.node)) && free(c);
}

const listedKeys = (x: Listed) => [x.node, x.id, x.native_id].filter((k) => k !== undefined && k !== null && k !== "").map(String);

/**
 * Whether a listed object is still free: no folder of the estate (this one
 * included) matched it, by the listing or by a kept line. The engine's own
 * candidates for an open match are narrowed by it, as the hand-pick list is.
 */
export function untakenFilter(own: PairReport, estate: readonly PairReport[]): (c: Listed) => boolean {
  const taken = new Set([own, ...estate].flatMap((r) => [...(r?.paired ?? []), ...(r?.kept ?? [])]).flatMap(listedKeys));
  return (c) => !listedKeys(c).some((k) => taken.has(k));
}
