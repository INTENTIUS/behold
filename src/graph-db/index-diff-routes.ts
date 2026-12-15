/**
 * behold#1028: behold's half of the index diff. It loads two versions of one
 * index scope, calls chant's pure diff (chant#4533), and hands the graph
 * pane what to draw as an overlay.
 *
 * Where versions are read from, the same three stores the graph pane loads
 * (./sources.ts), every read a read:
 *
 *  - the project's `local` store, `.chant/store/index/`;
 *  - chant's `git-ref` store, `_index/` on `refs/chant/snapshots`
 *    (`git ls-tree` and `git show`, nothing else);
 *  - behold's per-user store (behold#1025 Q4), where `behold index` writes
 *    with no project.
 *
 * behold#1034: the project's configured chant store (`resolveSnapshotStore`,
 * so `snapshots.store` in chant.config, s3 included) is read through chant's
 * `readIndexVersionRef` / `diffIndexVersionRefs` (chant#4519, #4533) first,
 * and its versions are listed under the store name `chant-store`. Nothing in
 * behold walks that store's layout, so an s3 store diffs the same way a local
 * one does. chant's store is never fetched or published here: a pane read
 * writes nothing, not even a local ref. A project whose store cannot be
 * opened (a misconfigured s3 store, say) gets the local reads only. Tests
 * pass a fake store as {@link VersionReaders.chantStore}.
 *
 * A version's path relative to its store's `index/` is
 * `<scopeKey>/<observedAt>-<digest12>.json` (chant#4519), so two versions of
 * one scope sit in one directory, and a pair from two directories is refused
 * by scope before either is read. The diff then compares the two stamps'
 * `scopeKey` again and refuses a mismatch by name.
 *
 * The diff itself is chant's (chant#4533, `diffIndexVersions` in
 * `@intentius/chant/lifecycle/index-diff`; ruling on behold#1024: behold is a
 * control plane and every model lives in chant), a static import since
 * behold#1005 flipped src/chant-release.ts. behold keeps no copy of it.
 *
 * Routes, both GET and neither acts:
 *
 *   GET /api/graphdb/index-versions   every scope key with its versions, oldest first, and the store each is in
 *   GET /api/graphdb/index-diff       ?scope=&from=&to=: the diff of two versions and the overlay to draw.
 *                                     `from` and `to` are version names under `scope`, or full
 *                                     `<scopeKey>/<version>` refs. Defaults: the only scope there is, and
 *                                     its last two versions.
 *
 * The maintainer's emulator run (behold#1028 done-when 1; never run by an
 * agent): two `behold index aws` reads of one scope on the pinned floci with
 * a change between them (see the issue comment for the commands), then
 * `GET /api/graphdb/index-diff` shows one changed property.
 *
 * behold#1271: the answer also carries `tagChanges`, each changed node's tags
 * added, removed and changed by name (`tofu-estate`, `tofu-address` and the
 * rest of an adoption's markers), and the overlay draws a node whose only
 * change is its tags as `tags-changed`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import type { Context, Hono } from "hono";
import {
  diffIndexVersionRefs,
  diffIndexVersions,
  IndexScopeMismatch,
  readIndexVersionRef,
  type IndexDiff,
  type IndexDiffDocument,
  type IndexDiffNode,
  type IndexVersionRef as ChantVersionRef,
} from "@intentius/chant/lifecycle/index-diff";
import { resolveSnapshotStore, type SnapshotStore } from "@intentius/chant/lifecycle/snapshot-store";
import { GIT_INDEX_DIR, LOCAL_INDEX_DIR, SNAPSHOT_REF, userIndexDir, type Git } from "./sources.ts";

const VERSION_NAME = /^\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/;

export type IndexStoreName = "project-local" | "git-ref" | "user" | "chant-store";

export interface IndexVersionRef {
  scopeKey: string;
  version: string;
  store: IndexStoreName;
  /** A file path, `refs/chant/snapshots:_index/...`, or `<where>:<scopeKey>/<version>` in chant's store. */
  from: string;
}

/** An index version as the diff reads it: chant's `IndexDiffDocument` (an `IndexDocument` is one). */
export type DiffDocument = IndexDiffDocument;

/** The slice of chant's `SnapshotStore` (chant#4519) an index diff reads. */
export type ChantIndexStore = Pick<SnapshotStore, "kind" | "listIndex" | "readIndexAt"> & { readonly where?: string };

export type { ChantVersionRef };

/** The project's chant store and chant's two readers over it (behold#1034). Tests pass fakes. */
export interface ChantIndexStoreApi {
  store: ChantIndexStore;
  readIndexVersionRef: (store: ChantIndexStore, ref: ChantVersionRef) => Promise<{ scopeKey: string; version: string; doc: DiffDocument }>;
  diffIndexVersionRefs: (store: ChantIndexStore, from: ChantVersionRef, to?: ChantVersionRef) => Promise<IndexDiff>;
}

export interface VersionReaders {
  projectDir: string;
  git?: Git;
  env?: NodeJS.ProcessEnv;
  home?: string;
  /** The project's chant store, or undefined when it cannot be opened. Tests pass a fake. Default {@link chantIndexStore}. */
  chantStore?: (projectDir: string) => Promise<ChantIndexStoreApi | undefined>;
}

const realGit: Git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", timeout: 20_000, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });

function walk(root: string, rel = ""): string[] {
  const out: string[] = [];
  let names: string[];
  try {
    names = readdirSync(join(root, rel));
  } catch {
    return out;
  }
  for (const n of names.sort()) {
    const r = rel ? `${rel}/${n}` : n;
    try {
      if (statSync(join(root, r)).isDirectory()) out.push(...walk(root, r));
      else out.push(r);
    } catch {
      continue;
    }
  }
  return out;
}

function fromDir(root: string, store: IndexStoreName): IndexVersionRef[] {
  if (!existsSync(root)) return [];
  return walk(root)
    .filter((r) => VERSION_NAME.test(basename(r)))
    .map((r) => ({ scopeKey: dirname(r), version: basename(r), store, from: join(root, r) }));
}

/** Every index version in the three stores. The same version in two stores is listed once (the first store wins). */
export function listIndexVersions(o: VersionReaders): IndexVersionRef[] {
  const git = o.git ?? realGit;
  const all: IndexVersionRef[] = [...fromDir(join(o.projectDir, LOCAL_INDEX_DIR), "project-local")];
  try {
    const listing = git(["ls-tree", "-r", "--name-only", SNAPSHOT_REF, "--", GIT_INDEX_DIR], o.projectDir);
    for (const p of listing.split("\n").filter(Boolean)) {
      if (!VERSION_NAME.test(basename(p))) continue;
      all.push({ scopeKey: dirname(p).slice(GIT_INDEX_DIR.length + 1), version: basename(p), store: "git-ref", from: `${SNAPSHOT_REF}:${p}` });
    }
  } catch {
    // no repository, or no ref: nothing indexed there
  }
  all.push(...fromDir(userIndexDir(o.env, o.home), "user"));
  const seen = new Set<string>();
  return all
    .filter((v) => {
      const id = `${v.scopeKey}/${v.version}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .sort((a, b) => (a.scopeKey === b.scopeKey ? (a.version < b.version ? -1 : 1) : a.scopeKey < b.scopeKey ? -1 : 1));
}

/**
 * The project's chant store with chant's readers (behold#1034). Undefined
 * when the project's store cannot be opened (a misconfigured s3 store, say),
 * and the caller reads locally.
 */
export async function chantIndexStore(projectDir: string): Promise<ChantIndexStoreApi | undefined> {
  let store: ChantIndexStore;
  try {
    store = await resolveSnapshotStore({ cwd: projectDir });
  } catch {
    return undefined;
  }
  return { store, readIndexVersionRef, diffIndexVersionRefs };
}

const storeWhere = (api: ChantIndexStoreApi): string => api.store.where ?? api.store.kind;

/**
 * {@link listIndexVersions}, with the versions chant's store holds under each
 * scope already known locally or named by the caller listed first (as
 * `chant-store`), so a version in both is read through chant. chant's store
 * API lists versions per scope and has no scope listing, so a scope only that
 * store holds shows up once it is named.
 */
export async function listAllIndexVersions(o: VersionReaders, named: ReadonlyArray<string | undefined> = []): Promise<{ versions: IndexVersionRef[]; chant?: ChantIndexStoreApi }> {
  const local = listIndexVersions(o);
  const chant = await (o.chantStore ?? chantIndexStore)(o.projectDir);
  if (!chant) return { versions: local };
  const scopes = [...new Set([...named.filter((x): x is string => !!x), ...local.map((v) => v.scopeKey)])];
  const fromChant: IndexVersionRef[] = [];
  for (const scopeKey of scopes) {
    let names: string[];
    try {
      names = await chant.store.listIndex(scopeKey);
    } catch {
      continue;
    }
    for (const version of names) if (VERSION_NAME.test(version)) fromChant.push({ scopeKey, version, store: "chant-store", from: `${storeWhere(chant)}:${scopeKey}/${version}` });
  }
  const seen = new Set<string>();
  const versions = [...fromChant, ...local]
    .filter((v) => {
      const id = `${v.scopeKey}/${v.version}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .sort((a, b) => (a.scopeKey === b.scopeKey ? (a.version < b.version ? -1 : 1) : a.scopeKey < b.scopeKey ? -1 : 1));
  return { versions, chant };
}

/** A store whose reads are kept, so chant's diff and the overlay read each version once. */
function memoStore(store: ChantIndexStore): ChantIndexStore {
  const reads = new Map<string, ReturnType<ChantIndexStore["readIndexAt"]>>();
  return {
    kind: store.kind,
    ...(store.where ? { where: store.where } : {}),
    listIndex: (scopeKey) => store.listIndex(scopeKey),
    readIndexAt: (scopeKey, version) => {
      const k = `${scopeKey}/${version}`;
      let r = reads.get(k);
      if (!r) {
        r = store.readIndexAt(scopeKey, version);
        reads.set(k, r);
      }
      return r;
    },
  };
}

/** One version's document. */
export function readIndexVersion(ref: IndexVersionRef, o: VersionReaders): DiffDocument {
  if (ref.store === "chant-store") throw new Error(`${ref.from} is in chant's store; read it through chant's readIndexVersionRef`);
  const text = ref.store === "git-ref" ? (o.git ?? realGit)(["show", ref.from], o.projectDir) : readFileSync(ref.from, "utf8");
  return JSON.parse(text) as DiffDocument;
}

/** A refusal from chant's diff or a store reader, by its `code` (a fake store's readers throw plain errors that carry one). */
function diffRefusal(e: unknown): IndexDiffRefused | undefined {
  const x = e as { code?: unknown; message?: string; fromScopeKey?: string; toScopeKey?: string };
  if (x?.code === "index-scope-mismatch") return new IndexDiffRefused(x.message ?? "index-scope-mismatch", "index-scope-mismatch", 409, { fromScopeKey: x.fromScopeKey, toScopeKey: x.toScopeKey });
  if (x?.code === "not-an-index-version") return new IndexDiffRefused(x.message ?? "not-an-index-version", "not-an-index-version", 400);
  return undefined;
}

/**
 * A node's tags between two reads, as their own kind of change (behold#1271).
 * chant's diff compares `tags` only for a node whose `attrs` show no change
 * (a lister's tags are a projection of the listed properties), so a tag the
 * adoption wrote shows there as one changed `attrs` path, or not by name.
 * This reads the two nodes' `tags` itself, for every node chant reports as
 * changed, and names each tag.
 */
export interface TagChange {
  key: string;
  kind: string;
  listedType: string;
  location: string;
  added: Array<{ tag: string; after: string }>;
  removed: Array<{ tag: string; before: string }>;
  changed: Array<{ tag: string; before: string; after: string }>;
}

export type OverlayChange = "added" | "removed" | "changed" | "tags-changed" | "not-observed" | "same";

/** The tag changes of each node chant reports as changed between `fromDoc` and `toDoc`, sorted by node key. */
export function tagChangesOf(diff: IndexDiff, fromDoc: DiffDocument, toDoc: DiffDocument): TagChange[] {
  const before = new Map(fromDoc.graph.nodes.map((n) => [n.id, n.tags ?? {}] as const));
  const after = new Map(toDoc.graph.nodes.map((n) => [n.id, n.tags ?? {}] as const));
  const out: TagChange[] = [];
  for (const n of diff.nodes.changed) {
    const b = before.get(n.key);
    const a = after.get(n.key);
    if (!b || !a) continue;
    const added = Object.keys(a).filter((t) => !(t in b)).sort().map((tag) => ({ tag, after: a[tag]! }));
    const removed = Object.keys(b).filter((t) => !(t in a)).sort().map((tag) => ({ tag, before: b[tag]! }));
    const changed = Object.keys(a).filter((t) => t in b && b[t] !== a[t]).sort().map((tag) => ({ tag, before: b[tag]!, after: a[tag]! }));
    if (added.length || removed.length || changed.length) out.push({ key: n.key, kind: n.kind, listedType: n.listedType, location: n.location, added, removed, changed });
  }
  return out.sort((x, y) => (x.key < y.key ? -1 : 1));
}

/**
 * The owners of each changed node, and of their owners in turn, from the
 * later read's ownerReferences edges: a controller's copy of its owner's
 * marker is said as the owner's.
 */
export function ownersOf(diff: IndexDiff, toDoc: DiffDocument): Record<string, string[]> {
  const by = new Map<string, string[]>();
  for (const e of toDoc.graph.edges ?? []) {
    const rule = String((e as { rule?: string }).rule ?? "");
    if (!/ownerReferences/.test(rule)) continue;
    by.set(e.from, [...(by.get(e.from) ?? []), e.to]);
  }
  const out: Record<string, string[]> = {};
  const want = [...diff.nodes.changed.map((n) => n.key)];
  for (let i = 0; i < want.length && i < 10_000; i++) {
    const k = want[i]!;
    const o = by.get(k);
    if (!o || out[k]) continue;
    out[k] = o;
    for (const x of o) if (!(x in out)) want.push(x);
  }
  return out;
}

/** An attribute that names an object's parent by its full name or id: `parentFullResourceName`, `parentId`, `parent`. */
const PARENT_ATTR = /^parent(FullResourceName|ResourceName|Name|Id|Resource)?$/i;

/** The names a listed object goes by: its id, its physical and native ids, its name attribute, and the last segment of each. */
function namesOf(n: IndexDiffNode & { physicalId?: string; nativeId?: string }): { full: string[]; short: string[] } {
  const a = (n.attrs ?? {}) as Record<string, unknown>;
  const full = [n.id, n.physicalId, n.nativeId, typeof a.name === "string" ? a.name : undefined].filter((x): x is string => typeof x === "string" && x.length > 0);
  const short = [...new Set(full.map((x) => x.split("/").pop() ?? "").filter((x) => x.length > 0))];
  return { full: [...new Set(full)], short };
}

/**
 * The objects each added or changed object was made by, and theirs in turn,
 * from the later read alone: an ownerReferences edge, an attribute naming its
 * parent (by full name or id), or a label the platform set to its maker's
 * name (a tag whose value is another listed object's name, under a key that
 * object does not carry itself). Done counts an object made by a resource an
 * apply of this recovery wrote to as following from that apply.
 */
export function madeByOf(diff: IndexDiff, toDoc: DiffDocument): Record<string, string[]> {
  const nodes = toDoc.graph.nodes as Array<IndexDiffNode & { physicalId?: string; nativeId?: string; tags?: Record<string, string> }>;
  const byFull = new Map<string, string>();
  const byShort = new Map<string, string[]>();
  const node = new Map(nodes.map((n) => [n.id, n] as const));
  for (const n of nodes) {
    const ns = namesOf(n);
    for (const f of ns.full) byFull.set(f, n.id);
    for (const x of ns.short) byShort.set(x, [...(byShort.get(x) ?? []), n.id]);
  }
  const edges = new Map<string, string[]>();
  for (const e of toDoc.graph.edges ?? []) if (/ownerReferences/.test(String((e as { rule?: string }).rule ?? ""))) edges.set(e.from, [...(edges.get(e.from) ?? []), e.to]);
  const makers = (id: string): string[] => {
    const n = node.get(id);
    if (!n) return [];
    const out = new Set(edges.get(id) ?? []);
    for (const [k, v] of Object.entries((n.attrs ?? {}) as Record<string, unknown>)) {
      if (!PARENT_ATTR.test(k) || typeof v !== "string") continue;
      const to = byFull.get(v);
      if (to && to !== id) out.add(to);
    }
    for (const [k, v] of Object.entries(n.tags ?? {})) {
      if (typeof v !== "string" || v.length < 3) continue;
      for (const to of byShort.get(v) ?? []) {
        if (to === id) continue;
        // A label both carry is one the code or the platform copies alike: no pointer.
        if (k in (node.get(to)?.tags ?? {})) continue;
        out.add(to);
      }
    }
    return [...out];
  };
  const out: Record<string, string[]> = {};
  const want = [...diff.nodes.added.map((n) => n.key), ...diff.nodes.changed.map((n) => n.key)];
  for (let i = 0; i < want.length && i < 10_000; i++) {
    const k = want[i]!;
    if (k in out) continue;
    const m = makers(k);
    if (!m.length) continue;
    out[k] = m;
    for (const x of m) if (!(x in out)) want.push(x);
  }
  return out;
}

/**
 * Per family (a listing key's first segment), the field managers that are the
 * platform's own control plane: an object whose content only they write, with
 * no owner outside the platform, is one the platform keeps itself. Data:
 * control flow names no manager and no object.
 */
export const PLATFORM_MANAGERS: Readonly<Record<string, ReadonlySet<string>>> = {
  kubernetes: new Set([
    "kube-apiserver",
    "kube-controller-manager",
    "kube-scheduler",
    "api-priority-and-fairness-config-producer-v1",
    "clusterrole-aggregation-controller",
    "service-cidr-controller",
    "kubernetes-service-cidr-controller",
    "eks",
    "eks-internal",
    "eks-certificates-controller",
  ]),
};

type ListedNode = { id?: string; attrs?: { metadata?: { ownerReferences?: unknown } }; listedFacts?: { platformMade?: unknown; fieldManagers?: unknown } };

/**
 * One read's objects the platform made or keeps itself, with the reason: the
 * listing's own `listedFacts.platformMade`, else (for a family with
 * {@link PLATFORM_MANAGERS}) an object whose content only the control plane's
 * managers write (`listedFacts.fieldManagers`) and whose owners, if any, are
 * such objects too.
 */
export function platformMadeIn(doc: DiffDocument): Map<string, string> {
  const out = new Map<string, string>();
  const nodes = (doc.graph.nodes ?? []) as ReadonlyArray<ListedNode>;
  const byUid = new Map<string, string>();
  for (const n of nodes) {
    const uid = n && n.attrs && n.attrs.metadata && (n.attrs.metadata as { uid?: unknown }).uid;
    if (n && typeof n.id === "string" && typeof uid === "string") byUid.set(uid, n.id);
  }
  const managedOnly = new Map<string, string[]>();
  const owners = new Map<string, unknown[]>();
  for (const n of nodes) {
    if (!n || typeof n.id !== "string") continue;
    const facts = n.listedFacts && typeof n.listedFacts === "object" ? n.listedFacts : {};
    if (typeof facts.platformMade === "string" && facts.platformMade) {
      out.set(n.id, facts.platformMade);
      continue;
    }
    const plane = PLATFORM_MANAGERS[n.id.split("/")[0] ?? ""];
    const writers = (Array.isArray(facts.fieldManagers) ? facts.fieldManagers : []).filter((m: unknown) => m && typeof m === "object" && (m as { writesContent?: unknown }).writesContent === true).map((m: unknown) => String((m as { manager?: unknown }).manager ?? ""));
    if (!plane || !writers.length || !writers.every((w) => plane.has(w))) continue;
    managedOnly.set(n.id, [...new Set(writers)]);
    const refs = n.attrs && n.attrs.metadata ? n.attrs.metadata.ownerReferences : undefined;
    owners.set(n.id, Array.isArray(refs) ? refs : []);
  }
  // An owner outside the platform takes the object out: settled until nothing more drops.
  let left = new Set(managedOnly.keys());
  for (let moved = true; moved; ) {
    moved = false;
    for (const id of [...left]) {
      const ok = (owners.get(id) ?? []).every((r) => {
        const uid = r && typeof r === "object" ? (r as { uid?: unknown }).uid : undefined;
        const to = typeof uid === "string" ? byUid.get(uid) : undefined;
        return !!to && (out.has(to) || left.has(to));
      });
      if (!ok) {
        left.delete(id);
        moved = true;
      }
    }
  }
  for (const id of left) out.set(id, `only the platform's control plane writes it (${managedOnly.get(id)!.join(", ")})`);
  return out;
}

/**
 * The listed objects either read marks as made or kept by the platform itself
 * ({@link platformMadeIn}), with the reason, by node key. A created object is
 * in the later read only and a deleted one in the earlier only, so both reads
 * are asked; the later read's reason wins.
 */
export function platformMadeOf(fromDoc: DiffDocument, toDoc: DiffDocument): Record<string, string> {
  const out: Record<string, string> = {};
  for (const doc of [fromDoc, toDoc]) for (const [id, why] of platformMadeIn(doc)) out[id] = why;
  return out;
}

/** A changed property path that is the tags themselves: `tags.<key>`, or an `attrs` path through a `Tags`/`tags` segment. */
const TAG_PATH = /(^|\.)(tags|Tags)(\.|\[|$)/;

export interface OverlayDraw {
  nodes: Array<{ key: string; kind: string; name: string; change: OverlayChange; detail?: string }>;
  edges: Array<{ from: string; to: string; viaAttr?: string; change: Exclude<OverlayChange, "changed" | "same"> | "same" }>;
  /** Unchanged nodes left out of the drawing (only changed nodes and their neighbours are drawn). */
  omitted: number;
}

function nameOf(n: IndexDiffNode): string {
  const a = n.attrs ?? {};
  for (const k of ["name", "Name", "BucketName", "QueueName", "RoleName", "FunctionName"]) if (typeof a[k] === "string") return a[k] as string;
  return n.nativeId || n.id.split("/").slice(4).join("/") || n.id;
}

/** What the pane draws: every node and edge the diff names, the unchanged neighbours of changed ones, each with its change. */
export function overlayFor(diff: IndexDiff, fromDoc: DiffDocument, toDoc: DiffDocument, tagChanges: readonly TagChange[] = tagChangesOf(diff, fromDoc, toDoc)): OverlayDraw {
  const nodes = new Map<string, IndexDiffNode>();
  for (const n of fromDoc.graph.nodes) nodes.set(n.id, n);
  for (const n of toDoc.graph.nodes) nodes.set(n.id, n);
  const change = new Map<string, { change: OverlayChange; detail?: string }>();
  for (const n of diff.nodes.added) change.set(n.key, { change: "added" });
  for (const n of diff.nodes.removed) change.set(n.key, { change: "removed" });
  const tagged = new Map(tagChanges.map((t) => [t.key, t] as const));
  for (const n of diff.nodes.changed) {
    const t = tagged.get(n.key);
    // Only the tags moved: every changed path is the tags or their projection into attrs.
    const onlyTags = !!t && n.properties.every((p) => TAG_PATH.test(p.path));
    const tagText = t ? [...t.added.map((x) => `+${x.tag}`), ...t.removed.map((x) => `-${x.tag}`), ...t.changed.map((x) => `~${x.tag}`)].join(" ") : "";
    change.set(n.key, onlyTags ? { change: "tags-changed", detail: `tags ${tagText}` } : { change: "changed", detail: [n.properties.map((p) => p.path).join(", "), ...(t ? [`tags ${tagText}`] : [])].join("; ") });
  }
  for (const n of diff.nodes.notObserved)
    change.set(n.key, { change: "not-observed", detail: `${n.side === "to" ? "not observed in the later read" : "not observed in the earlier read"}: ${n.listedType} in ${n.location} (${n.verdict})` });
  const edges: OverlayDraw["edges"] = [
    ...diff.edges.added.map((e) => ({ from: e.from, to: e.to, ...(e.viaAttr ? { viaAttr: e.viaAttr } : {}), change: "added" as const })),
    ...diff.edges.removed.map((e) => ({ from: e.from, to: e.to, ...(e.viaAttr ? { viaAttr: e.viaAttr } : {}), change: "removed" as const })),
    ...diff.edges.notObserved.map((e) => ({ from: e.from, to: e.to, ...(e.viaAttr ? { viaAttr: e.viaAttr } : {}), change: "not-observed" as const })),
  ];
  const drawn = new Set([...change.keys(), ...edges.flatMap((e) => [e.from, e.to])]);
  for (const e of toDoc.graph.edges) {
    if (change.has(e.from) || change.has(e.to)) {
      drawn.add(e.from);
      drawn.add(e.to);
      if (!edges.some((x) => x.from === e.from && x.to === e.to)) edges.push({ from: e.from, to: e.to, ...(e.viaAttr ? { viaAttr: e.viaAttr } : {}), change: "same" });
    }
  }
  const out: OverlayDraw["nodes"] = [];
  for (const key of [...drawn].sort()) {
    const n = nodes.get(key) ?? { id: key, kind: "" };
    const c = change.get(key) ?? { change: "same" as const };
    out.push({ key, kind: n.kind, name: nameOf(n), change: c.change, ...(c.detail ? { detail: c.detail } : {}) });
  }
  return { nodes: out, edges, omitted: nodes.size - out.length };
}

/** Why a pair could not be diffed. */
export class IndexDiffRefused extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: 400 | 404 | 409,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Splits `<scopeKey>/<version>` or takes a bare version under `scope`. */
function refFor(arg: string, scope: string | undefined): { scopeKey: string | undefined; version: string } {
  const at = arg.lastIndexOf("/");
  if (at > 0 && VERSION_NAME.test(arg.slice(at + 1))) return { scopeKey: arg.slice(0, at), version: arg.slice(at + 1) };
  return { scopeKey: scope, version: arg };
}

export interface DiffAnswer {
  diff: IndexDiff;
  draw: OverlayDraw;
  /** behold#1271: each changed node's tag changes, by tag. */
  tagChanges: TagChange[];
  /** Each changed node's owners in the later read (a cluster object's ownerReferences), by node key. */
  owners?: Record<string, string[]>;
  /** Each added or changed node's makers in the later read, and theirs in turn ({@link madeByOf}), by node key. */
  madeBy?: Record<string, string[]>;
  /** The objects either read marks as the platform's own ({@link platformMadeOf}): never someone else's change. */
  platformMade?: Record<string, string>;
  stores: { from: IndexStoreName; to: IndexStoreName };
  /** behold#1034: set when a version was read through chant's store: its kind (`s3`, `local`, `git-ref`, ...) and where it is. */
  chantStore?: { kind: string; where: string };
}

/** Load the two versions the query names, diff them, and build the overlay. Throws {@link IndexDiffRefused}. */
export async function diffFromStores(q: { scope?: string; from?: string; to?: string }, o: VersionReaders): Promise<DiffAnswer> {
  const named = [q.scope, q.from ? refFor(q.from, q.scope).scopeKey : undefined, q.to ? refFor(q.to, q.scope).scopeKey : undefined];
  const { versions: all, chant } = await listAllIndexVersions(o, named);
  const scopes = [...new Set(all.map((v) => v.scopeKey))];
  const a = q.from ? refFor(q.from, q.scope) : undefined;
  const b = q.to ? refFor(q.to, q.scope) : undefined;
  if (a?.scopeKey && b?.scopeKey && a.scopeKey !== b.scopeKey) {
    const m = new IndexScopeMismatch(a.scopeKey, b.scopeKey);
    throw new IndexDiffRefused(m.message, m.code, 409, { fromScopeKey: a.scopeKey, toScopeKey: b.scopeKey });
  }
  const scope = q.scope ?? a?.scopeKey ?? b?.scopeKey ?? (scopes.length === 1 ? scopes[0] : undefined);
  if (!scope) {
    throw new IndexDiffRefused(
      scopes.length === 0 ? "no index versions in the project's store, chant's git-ref store or behold's per-user store; run `behold index <substrate>` twice" : "name a scope: there is more than one indexed scope",
      scopes.length === 0 ? "index-none" : "index-scope-needed",
      scopes.length === 0 ? 404 : 400,
      { scopes },
    );
  }
  if ((a?.scopeKey && a.scopeKey !== scope) || (b?.scopeKey && b.scopeKey !== scope)) {
    const other = a?.scopeKey && a.scopeKey !== scope ? a.scopeKey : b!.scopeKey!;
    const m = new IndexScopeMismatch(scope, other);
    throw new IndexDiffRefused(m.message, m.code, 409, { fromScopeKey: scope, toScopeKey: other });
  }
  const versions = all.filter((v) => v.scopeKey === scope);
  if (versions.length === 0) throw new IndexDiffRefused(`no index versions under ${scope}`, "index-scope-unknown", 404, { scopes });
  const pick = (name: string) => {
    const v = versions.find((x) => x.version === name);
    if (!v) throw new IndexDiffRefused(`no version ${name} under ${scope}`, "index-version-unknown", 404, { versions: versions.map((x) => x.version) });
    return v;
  };
  const toRef = b ? pick(b.version) : versions[versions.length - 1]!;
  let fromRef: IndexVersionRef;
  if (a) fromRef = pick(a.version);
  else {
    const earlier = versions.filter((v) => v.version < toRef.version);
    if (earlier.length === 0) throw new IndexDiffRefused(`${scope} has one version before ${toRef.version}; a diff needs two reads`, "index-one-version", 400, { versions: versions.map((x) => x.version) });
    fromRef = earlier[earlier.length - 1]!;
  }
  if (toRef.version === fromRef.version) throw new IndexDiffRefused(`from and to are the same version, ${toRef.version}; a diff needs two reads`, "index-same-version", 400, { versions: versions.map((x) => x.version) });
  if (chant && fromRef.store === "chant-store" && toRef.store === "chant-store") {
    // behold#1034: both versions in chant's store; chant reads and diffs them.
    const store = memoStore(chant.store);
    let fromDoc: DiffDocument;
    let toDoc: DiffDocument;
    let diff: IndexDiff;
    try {
      fromDoc = (await chant.readIndexVersionRef(store, { scopeKey: scope, version: fromRef.version })).doc;
      toDoc = (await chant.readIndexVersionRef(store, { scopeKey: scope, version: toRef.version })).doc;
      diff = await chant.diffIndexVersionRefs(store, { scopeKey: scope, version: fromRef.version }, { scopeKey: scope, version: toRef.version });
    } catch (e) {
      throw diffRefusal(e) ?? new IndexDiffRefused(`an index version could not be read from chant's ${chant.store.kind} store: ${(e as Error).message}`, "index-read-failed", 404);
    }
    const tagChanges = tagChangesOf(diff, fromDoc, toDoc);
    return {
      diff,
      draw: overlayFor(diff, fromDoc, toDoc, tagChanges),
      tagChanges,
      owners: ownersOf(diff, toDoc),
      madeBy: madeByOf(diff, toDoc),
      platformMade: platformMadeOf(fromDoc, toDoc),
      stores: { from: "chant-store", to: "chant-store" },
      chantStore: { kind: chant.store.kind, where: storeWhere(chant) },
    };
  }
  let fromDoc: DiffDocument;
  let toDoc: DiffDocument;
  try {
    const read = async (ref: IndexVersionRef): Promise<DiffDocument> =>
      ref.store === "chant-store" && chant ? (await chant.readIndexVersionRef(chant.store, { scopeKey: ref.scopeKey, version: ref.version })).doc : readIndexVersion(ref, o);
    fromDoc = await read(fromRef);
    toDoc = await read(toRef);
  } catch (e) {
    throw new IndexDiffRefused(`an index version could not be read: ${(e as Error).message}`, "index-read-failed", 404);
  }
  const mixed = chant && (fromRef.store === "chant-store" || toRef.store === "chant-store") ? { chantStore: { kind: chant.store.kind, where: storeWhere(chant) } } : {};
  let diff: IndexDiff;
  try {
    diff = diffIndexVersions(fromDoc, toDoc, { fromVersion: fromRef.version, toVersion: toRef.version });
  } catch (e) {
    throw diffRefusal(e) ?? e;
  }
  const tagChanges = tagChangesOf(diff, fromDoc, toDoc);
  return { diff, draw: overlayFor(diff, fromDoc, toDoc, tagChanges), tagChanges, owners: ownersOf(diff, toDoc), madeBy: madeByOf(diff, toDoc), platformMade: platformMadeOf(fromDoc, toDoc), stores: { from: fromRef.store, to: toRef.store }, ...mixed };
}

export const INDEX_DIFF_ROUTES = [
  { method: "GET", path: "/api/graphdb/index-versions", desc: "behold#1028: every indexed scope key with its versions (oldest first) and the store each is in; ?scope= also lists a scope only chant's store holds (behold#1034)" },
  {
    method: "GET",
    path: "/api/graphdb/index-diff",
    desc: "behold#1028: what changed between two reads of one index scope (nodes, properties, edges; unobserved types are never removed) and the overlay to draw: ?scope=&from=&to=; a scope mismatch is refused by name (409)",
  },
] as const;

export interface IndexDiffDeps {
  projectDir: () => string;
  git?: Git;
  env?: NodeJS.ProcessEnv;
  home?: string;
  public?: boolean;
  /** The project's chant store; tests pass a fake. Default {@link chantIndexStore}. */
  chantStore?: (projectDir: string) => Promise<ChantIndexStoreApi | undefined>;
}

/** Mount the two routes. Both GET; neither acts. */
export function mountIndexDiff(app: Hono, deps: IndexDiffDeps): void {
  const readers = (): VersionReaders => ({
    projectDir: deps.projectDir(),
    ...(deps.git ? { git: deps.git } : {}),
    ...(deps.env ? { env: deps.env } : {}),
    ...(deps.home ? { home: deps.home } : {}),
    ...(deps.chantStore ? { chantStore: deps.chantStore } : {}),
  });
  const refusePublic = (c: Context) =>
    deps.public ? c.json({ error: "a public view shows the declared source only, and index versions hold cloud ids", code: "public", remedy: "Serve without --public to diff index versions." }, 403) : undefined;

  app.get("/api/graphdb/index-versions", async (c) => {
    const pub = refusePublic(c);
    if (pub) return pub;
    const by = new Map<string, Array<{ version: string; store: IndexStoreName }>>();
    const { versions } = await listAllIndexVersions(readers(), [c.req.query("scope") || undefined]);
    for (const v of versions) by.set(v.scopeKey, [...(by.get(v.scopeKey) ?? []), { version: v.version, store: v.store }]);
    return c.json({ scopes: [...by].map(([scopeKey, versions]) => ({ scopeKey, versions })) });
  });

  app.get("/api/graphdb/index-diff", async (c) => {
    const pub = refusePublic(c);
    if (pub) return pub;
    const q = { scope: c.req.query("scope") || undefined, from: c.req.query("from") || undefined, to: c.req.query("to") || undefined };
    try {
      return c.json(await diffFromStores(q, readers()));
    } catch (e) {
      if (e instanceof IndexDiffRefused) return c.json({ error: e.message, code: e.code, ...e.extra }, e.status);
      throw e;
    }
  });
}
