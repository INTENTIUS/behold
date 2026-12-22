/**
 * What a chant workspace document says, with no Node import: the member and
 * workspace shapes, which members draw a box, the box an unreadable one gets,
 * and one member's IR out of `chant workspace graph`'s document.
 *
 * src/workspace.ts reads the documents by running chant and re-exports all of
 * this; the folder page (src/folder-workspace.ts) reads the same documents
 * from chant's browser entry and takes them apart with the same functions.
 */
import type { GraphIR } from "@intentius/chant";
import { attachDeployedStacks } from "./aws-stacks.ts";
import { attachLintFindings } from "./terraform-lint.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export const DECLARATION_FILES = ["chant.workspace.json", "chant.workspace.jsonc"] as const;

/** A member's reason code and chant's own words for it. */
export interface WorkspaceReason {
  code: string;
  message: string;
}

/** One member, as `chant workspace ls --json` lists it. */
export interface WorkspaceMember {
  name: string;
  /** Relative to the workspace root, `/`-separated; `"."` is the root member. */
  dir: string;
  kind: string;
  /** Absolute. */
  abs: string;
  /** Why chant can't read the member, or null when it can. */
  reason: WorkspaceReason | null;
  because: string | null;
  /** behold#931: for a member of kind `repo`, the other repository's workspace it names. Its `dir` is chant's `@repo/<name>` marker, which names no directory, so `abs` is empty. */
  repo?: { url: string; rev: string; workspace: string };
}

export interface Workspace {
  name: string;
  /** Absolute workspace root. */
  root: string;
  /** The declaration file, relative to the root. */
  file: string;
  /** The chant version that wrote the listing. */
  chant: string;
  members: WorkspaceMember[];
  /** #818: the declaration's `ci.reportUrl` (chant#4160), s3:// or file://, from a chant at or above its floor. */
  ciReportUrl?: string;
  /** behold#931: the redacted origin URL of the repository the document came from (`workspace.repo`, chant 0.124.47), or null. */
  repo?: string | null;
  /** behold#1079: set when no declaration names the members and chant found them by the kinds' probes (`workspace graph <dir> --discover`): every directory a kind claims and what became of it. Such a workspace has no declaration file, so `file` is empty. */
  discovered?: DiscoveredDir[];
}

/** One entry of chant's `discovered[]` (chant#5095): a directory some kind claims, and what became of it. */
export interface DiscoveredDir {
  /** Relative to the discovered directory, `.` for itself. */
  dir: string;
  /** The member's name when `outcome` is `member`. */
  member: string | null;
  /** The kind the precedence order picked, null for a tie. */
  kind: string | null;
  outcome: "member" | "tie" | "module" | "inside-member" | (string & {});
  /** Every kind whose probe claims the directory, highest precedence first. */
  claims: { kind: string; precedence: number; source: string }[];
  /** Why a directory is not a member, in one line. */
  note: string | null;
}

/**
 * Kinds whose members draw a box. `other` is a directory chant does not read
 * and a nested `workspace` is opaque to this one: both are listed, and draw
 * nothing. So is a `repo` member (behold#931): it names another repository,
 * shown in the Repos tab from the nested members chant reads for it.
 */
const UNDRAWN_KINDS = new Set(["other", "workspace", "repo"]);

/** The members behold reads: readable, and of a kind that draws a box. */
export function drawnMembers(ws: Workspace): WorkspaceMember[] {
  return ws.members.filter((m) => m.reason === null && !UNDRAWN_KINDS.has(m.kind));
}

/** The members chant says it cannot read, drawn as an unreadable box with the code's message. */
export function unreadableMembers(ws: Workspace): WorkspaceMember[] {
  return ws.members.filter((m) => m.reason !== null && !UNDRAWN_KINDS.has(m.kind));
}

/** The members listed and never drawn, with why. */
export function undrawnMembers(ws: Workspace): WorkspaceMember[] {
  return ws.members.filter((m) => UNDRAWN_KINDS.has(m.kind));
}

/** behold#931: an org workspace holds only repo members (chant WSP013), so a declaration of nothing else is one. */
export function isOrgWorkspace(ws: Workspace): boolean {
  return ws.members.length > 0 && ws.members.every((m) => m.kind === "repo");
}

/**
 * The placeholder an unreadable member composes as: one node, so the member
 * has a box and the box says why it is empty. Not `_unobserved` — behold did
 * not look and fail, chant says the member cannot be read at all — and not
 * absent, which is the lie #464 asks behold not to tell.
 */
export function unreadableMemberIr(m: WorkspaceMember): GraphIR {
  return {
    nodes: [
      {
        id: "unreadable",
        kind: "UnreadableMember",
        lexicon: "workspace",
        attrs: {
          _status: "neutral",
          _unreadable: { code: m.reason?.code ?? "unknown", message: m.reason?.message ?? "" },
          dir: m.dir,
          kind: m.kind,
        },
      },
    ],
    edges: [],
    groups: {},
  } as unknown as GraphIR;
}

/** A member chant says it could not read, carried as an error the estate code reports per member. */
export class WorkspaceMemberError extends Error {
  constructor(
    readonly member: string,
    readonly reason: WorkspaceReason,
  ) {
    super(`chant workspace graph could not read ${member}: ${reason.code}: ${reason.message}`);
  }
}

type Json = unknown;

function stripRefs(value: Json, prefix: string): Json {
  if (Array.isArray(value)) return value.map((v) => stripRefs(v, prefix));
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = k === "$ref" && typeof v === "string" && v.startsWith(prefix) ? v.slice(prefix.length) : stripRefs(v, prefix);
  }
  return out;
}

/** {@link memberIrFromWorkspaceGraph} over a document the reader returned. */
export function memberIrOfDocument(doc: Record<string, unknown>, member: string): GraphIR {
  if (isRecord(doc.error)) throw new Error(`chant workspace graph: ${String(doc.error.code)}: ${String(doc.error.message ?? "")}`);
  const entry = Array.isArray(doc.members) ? doc.members.find((m) => isRecord(m) && m.name === member) : undefined;
  if (!isRecord(entry)) throw new Error(`chant workspace graph did not list member ${member}`);
  if (entry.status !== "composed") {
    const r = isRecord(entry.reason) ? entry.reason : {};
    throw new WorkspaceMemberError(member, { code: String(r.code ?? entry.status), message: String(r.message ?? "") });
  }
  const p = `${member}/`;
  const un = (id: unknown): string => (typeof id === "string" && id.startsWith(p) ? id.slice(p.length) : String(id));
  const mine = (x: unknown): x is Record<string, unknown> => isRecord(x) && x.member === member;

  const nodes = (Array.isArray(doc.nodes) ? doc.nodes : []).filter(mine).map((n) => {
    const { member: _m, ...rest } = n;
    const out: Record<string, unknown> = { ...rest, id: un(n.id), attrs: stripRefs(n.attrs ?? {}, p) };
    if (typeof n.compositeInstance === "string") out.compositeInstance = un(n.compositeInstance);
    if (typeof n.runtimeOwner === "string") out.runtimeOwner = un(n.runtimeOwner);
    // behold#1227: the Pulumi component that registered the node (chant#5403), in the member's own ids.
    if (typeof n.component === "string") out.component = un(n.component);
    return out;
  });
  const own = new Set(nodes.map((n) => n.id as string));
  // behold#1227: an edge of this member's that lands in another member (a
  // StackReference read, chant#5331) names a node this IR does not hold, and
  // composeStacks would prefix its far end with this member's name. The whole
  // workspace's read carries it instead (src/reference-catalog.ts).
  const edges = (Array.isArray(doc.edges) ? doc.edges : [])
    .filter(mine)
    .map((e) => {
      const { member: _m, ...rest } = e;
      return { ...rest, from: un(e.from), to: un(e.to) };
    })
    .filter((e) => own.has(e.from) && own.has(e.to));
  const groups: Record<string, Record<string, string[]>> = {};
  if (isRecord(doc.groups)) {
    for (const [key, table] of Object.entries(doc.groups)) {
      if (key === "byMember" || !isRecord(table)) continue;
      // byStack, byContainer, byWave and byPipeline keys name things inside one
      // member and carry its prefix; byLexicon and byComposite keys are shared.
      const scoped = key === "byStack" || key === "byContainer" || key === "byWave" || key === "byPipeline";
      for (const [k, ids] of Object.entries(table)) {
        if (scoped && !k.startsWith(p)) continue;
        const members = (Array.isArray(ids) ? ids : []).map(un).filter((id) => own.has(id));
        if (members.length) (groups[key] ??= {})[scoped ? k.slice(p.length) : k] = members;
      }
    }
  }
  const exports = (Array.isArray(doc.exports) ? doc.exports : []).filter(mine).map((e) => {
    const { member: _m, ...rest } = e;
    return typeof e.node === "string" ? { ...rest, node: un(e.node) } : rest;
  });
  const imports = (Array.isArray(doc.imports) ? doc.imports : []).filter(mine).map((i) => {
    const { member: _m, ...rest } = i;
    return { ...rest, node: un(i.node) };
  });
  // chant#3912's dangling references, the member's own by `member` or by the
  // prefix on `from` (chant#3922 asks workspace graph to compose them).
  const dangling = (Array.isArray(doc.dangling) ? doc.dangling : [])
    .filter((d): d is Record<string, unknown> => isRecord(d) && (d.member === member || (d.member === undefined && typeof d.from === "string" && d.from.startsWith(p))))
    .map((d) => {
      const { member: _m, ...rest } = d;
      return { ...rest, from: un(d.from) };
    })
    .filter((d) => own.has(d.from));
  const ir: Record<string, unknown> = { version: 1, nodes, edges, groups, exports, imports };
  if (dangling.length) ir.dangling = dangling;
  if (isRecord(entry.meta)) ir.meta = entry.meta;
  // behold#1227: a live read says on the member which read answered it (`pulumi.members.<member>` at the preview depth, chant#5332).
  if (isRecord(entry.rootReads)) ir.rootReads = entry.rootReads;
  if (entry.pipeline !== undefined) ir.pipeline = entry.pipeline;
  if (isRecord(doc.derivedAttrs)) ir.derivedAttrs = doc.derivedAttrs;
  // #919: a terraform or choudoufu member that lint finds errors in is composed
  // since chant 0.124.46, its findings on the member's meta.lint. Put them on
  // the cards now, while the ids are the member's own: estate composition
  // keeps the nodes and drops meta, and the bare-folder read does the same.
  attachLintFindings(ir as unknown as GraphIR);
  // behold#1245: a cloudformation member that names deployed stacks (chant#5455) says on its meta what each stack read; keep that on the cards for the same reason.
  attachDeployedStacks(ir as unknown as GraphIR, member);
  return ir as unknown as GraphIR;
}

/** Kinds chant reads through `workspace graph`. The kustomize, argo-app, flux-kustomization, helm-chart and cloudformation kinds are the k8s, helm and aws lexicons' (behold#1056): their nodes carry only `apiVersion` and `kind` until a detail tier is passed, and the path edges of src/estate-edges.ts need `spec`, which comes at detail 3. A kustomize member needs `kustomize` or `kubectl` on PATH and a helm-chart member needs `helm`; chant says on the member's meta when it could not render. A choudoufu member's roster, rungs and cross-estate references still come from choudoufu: src/choudoufu-workspace.ts says why (#465). A pulumi member is read through it and nothing else, and has no live read of its own; the overlay paints its cards from `chant workspace drift`: {@link pulumiWorkspaceVia} (behold#994). */
export const CONTRACT_READ_KINDS = new Set(["chant", "terraform", "choudoufu", "pulumi", "kustomize", "argo-app", "flux-kustomization", "helm-chart", "cloudformation"]);
