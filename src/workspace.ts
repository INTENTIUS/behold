/**
 * A declared chant workspace (#464, INTENTIUS/chant#2524 D11, D15).
 *
 * chant 0.81.0 gave a directory of many members a declaration of its own,
 * `chant.workspace.json`, and a versioned read contract over it: `chant
 * workspace ls --json` lists the members, `chant workspace graph` composes
 * them. ws-015 retires the member list behold kept in `.behold.json` in favour
 * of that declaration, and ws-019 keeps what behold did before for a
 * directory with no declaration: `behold serve a b c` is a loose, read-only
 * view composed by behold itself.
 *
 * This module is the declared half. It finds the declaration in the served
 * directory, asks the workspace's own chant for the member list, refuses a
 * document written to a contract it does not know, and records which member
 * each served directory is, so the estate code (src/estate.ts) can name a
 * member the way the declaration does and read it the way its kind says.
 *
 * Which chant answers (ws-021): the one the workspace root resolves, found by
 * `runChantRaw` from the root exactly as a project's own chant is. A root that
 * pins another chant has chant hand the command line to it. behold never
 * guesses a member list: an unreadable declaration is a refusal naming chant's
 * own code, not a fallback to probing directories.
 *
 * Only the served directory itself is checked for a declaration. Serving a
 * member directory serves that member, not the workspace around it; walking up
 * would turn `behold serve services/api` into something much larger than what
 * was asked for.
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { GraphIR } from "@intentius/chant";
import { envOverridesFor, resolveChant, type GraphOptions } from "./chant.ts";
import { CI_REPORT_URL_CHANT_FLOOR, WORKSPACE_DETAIL_CHANT_FLOOR } from "./chant-floors.ts";
import type { MemberVia } from "./member-ir.ts";
import { meetsFloor } from "./floor.ts";
import {
  CONTRACT_READ_KINDS,
  DECLARATION_FILES,
  memberIrOfDocument,
  type DiscoveredDir,
  type Workspace,
  type WorkspaceMember,
} from "./workspace-shape.ts";
import { setStampExclusions } from "./member-source.ts";
import {
  contractRefusal,
  rootReader,
  WORKSPACE_CHANT_FLOOR,
  WorkspaceReadError,
  type WorkspaceDocument,
  type WorkspaceReader,
  type WorkspaceRefusal,
} from "./workspace-reader.ts";

export {
  CONTRACT_READ_KINDS,
  DECLARATION_FILES,
  WorkspaceMemberError,
  drawnMembers,
  isOrgWorkspace,
  undrawnMembers,
  unreadableMemberIr,
  unreadableMembers,
  type DiscoveredDir,
  type Workspace,
  type WorkspaceMember,
  type WorkspaceReason,
} from "./workspace-shape.ts";
export { contractRefusal, WORKSPACE_CHANT_FLOOR, WORKSPACE_CONTRACT, type WorkspaceRefusal } from "./workspace-reader.ts";
export const LS_SCHEMA_ID = "https://intentius.io/chant/schemas/workspace/ls/v1/ls.schema.json";
export const GRAPH_SCHEMA_ID = "https://intentius.io/chant/schemas/workspace/graph/v1/graph.schema.json";

export type WorkspaceRead = { ok: true; workspace: Workspace } | { ok: false; refusal: WorkspaceRefusal };

/** The declaration file in `dir`, or a refusal when both spellings exist. `undefined` when there is none. */
export function findDeclaration(dir: string): { file: string } | { ambiguous: true } | undefined {
  const found = DECLARATION_FILES.filter((f) => existsSync(join(dir, f)));
  if (found.length > 1) return { ambiguous: true };
  return found.length === 1 ? { file: found[0] } : undefined;
}

/** Whether `dir` holds a workspace declaration (either spelling, ambiguous included). */
export function hasDeclaration(dir: string): boolean {
  return findDeclaration(dir) !== undefined;
}

const refuse = (error: string, code: string, remedy: string): WorkspaceRead => ({ ok: false, refusal: { error, code, remedy } });

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Validate a `chant workspace ls --json` document. Shallow, like every chant
 * document behold reads: the fields it uses, and the contract version, which
 * is the one check that must never be skipped. Fields it does not know are
 * ignored, as the contract asks of a reader.
 */
export function parseWorkspaceLs(text: string, root: string): WorkspaceRead {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return refuse(`chant workspace ls printed something that is not JSON for ${root}.`, "workspace-ls", "Run `chant workspace ls --json` in the workspace root to see what it says.");
  }
  if (!isRecord(doc)) return refuse("chant workspace ls printed JSON that is not an object.", "workspace-ls", "Run `chant workspace ls --json` in the workspace root.");
  return workspaceFromLs(doc, root);
}

/**
 * The workspace an `ls` document lists, or why behold can't use it. The
 * reader (src/workspace-reader.ts) has checked the contract already; this
 * checks it again for a document handed over straight, as a test does.
 */
export function workspaceFromLs(doc: WorkspaceDocument, root: string): WorkspaceRead {
  const contract = contractRefusal(doc, "ls");
  if (contract) return { ok: false, refusal: contract };
  if (isRecord(doc.error)) {
    const code = String(doc.error.code ?? "unknown");
    return refuse(`chant could not read the workspace declaration in ${root}: ${code}: ${String(doc.error.message ?? "")}`, code, "`chant workspace check` names the problem and where it is.");
  }
  const ws = doc.workspace;
  if (!isRecord(ws) || typeof ws.name !== "string" || !Array.isArray(doc.members)) {
    return refuse("That is not a workspace ls document: it has no `workspace` and `members`.", "workspace-ls", "Run `chant workspace ls --json` in the workspace root.");
  }
  const members: WorkspaceMember[] = [];
  for (const m of doc.members) {
    if (!isRecord(m) || typeof m.name !== "string" || typeof m.dir !== "string" || typeof m.kind !== "string") {
      return refuse("A member in the workspace ls document has no name, dir or kind.", "workspace-ls", "Run `chant workspace ls --json` in the workspace root.");
    }
    const reason = isRecord(m.reason) ? { code: String(m.reason.code), message: String(m.reason.message ?? "") } : null;
    const ref = m.kind === "repo" ? repoRefOf(m.repo) : undefined;
    members.push({
      name: m.name,
      dir: m.dir,
      kind: m.kind,
      // A repo member's dir is a marker, not a path: nothing is resolved, watched or written there.
      abs: m.kind === "repo" ? "" : m.dir === "." ? resolve(root) : resolve(root, m.dir),
      ...(ref ? { repo: ref } : {}),
      reason,
      because: typeof m.because === "string" ? m.because : null,
    });
  }
  const ciReportUrl = declaredReportUrl(doc);
  return {
    ok: true,
    workspace: {
      name: ws.name,
      root: resolve(root),
      file: typeof ws.file === "string" ? ws.file : "chant.workspace.json",
      chant: String(doc.chant ?? ""),
      members,
      ...(ciReportUrl ? { ciReportUrl } : {}),
      ...(typeof ws.repo === "string" || ws.repo === null ? { repo: ws.repo } : {}),
    },
  };
}

/** behold#931: a repo member's `repo` object, when it has the three strings. */
function repoRefOf(v: unknown): { url: string; rev: string; workspace: string } | undefined {
  if (!isRecord(v) || typeof v.url !== "string" || typeof v.rev !== "string") return undefined;
  return { url: v.url, rev: v.rev, workspace: typeof v.workspace === "string" ? v.workspace : "." };
}

/**
 * #818: the declaration's CI report URL, `ci.reportUrl` in the ls document
 * (chant#4160), when the chant that wrote it is at {@link CI_REPORT_URL_CHANT_FLOOR}
 * or newer and the URL is s3:// or file://, the two chant takes there.
 */
export function declaredReportUrl(doc: WorkspaceDocument): string | undefined {
  if (!isRecord(doc.ci) || typeof doc.ci.reportUrl !== "string") return undefined;
  if (!meetsFloor(typeof doc.chant === "string" ? doc.chant : undefined, CI_REPORT_URL_CHANT_FLOOR)) return undefined;
  return /^(?:s3|file):\/\/./.test(doc.ci.reportUrl) ? doc.ci.reportUrl : undefined;
}

/** Ask the workspace's own chant for its member list. */
export async function readWorkspace(root: string, reader: WorkspaceReader = rootReader(resolve(root))): Promise<WorkspaceRead> {
  const dir = resolve(root);
  const found = findDeclaration(dir);
  if (!found) return refuse(`${dir} has no chant.workspace.json.`, "declaration-missing", "`chant workspace init` proposes one.");
  if ("ambiguous" in found) {
    return refuse(`${dir} has both chant.workspace.json and chant.workspace.jsonc.`, "declaration-ambiguous", "Keep one of the two files.");
  }
  const chant = resolveChant(dir);
  if (chant.version && !meetsFloor(chant.version, WORKSPACE_CHANT_FLOOR)) {
    return refuse(
      `${dir} declares a chant workspace, and the chant behold would read it with is ${chant.version}; workspaces need ${WORKSPACE_CHANT_FLOOR} or newer.`,
      "workspace-chant-too-old",
      `Install @intentius/chant ${WORKSPACE_CHANT_FLOOR} or newer in the workspace root.`,
    );
  }
  try {
    return workspaceFromLs(await reader.read("ls", [dir]), dir);
  } catch (e) {
    if (e instanceof WorkspaceReadError) return { ok: false, refusal: e.refusal };
    throw e;
  }
}

// ---------------------------------------------------------------------------
// The served workspace. One per process, set when a declared root is served
// and cleared when the served project switches: the estate code asks it which
// member a directory is.
// ---------------------------------------------------------------------------

let served: Workspace | undefined;
let byDir = new Map<string, WorkspaceMember>();

/** Each member's checkout to the member, for every member but a `repo` one, which names another repository rather than a directory here. */
const membersByDir = (ws: Workspace | undefined): Map<string, WorkspaceMember> =>
  new Map((ws?.members ?? []).filter((m) => m.kind !== "repo").map((m) => [m.abs, m]));

export function setServedWorkspace(ws: Workspace | undefined): void {
  served = ws;
  byDir = membersByDir(ws);
  // A root member's source is the root minus every other member's directory.
  const root = ws?.members.find((m) => m.dir === ".");
  setStampExclusions(root && ws ? new Map([[root.abs, ws.members.filter((m) => m !== root && m.kind !== "repo").map((m) => m.abs)]]) : new Map());
}

export function servedWorkspace(): Workspace | undefined {
  return served;
}

/** The declared member `dir` is, when a workspace is served and declares it. */
export function workspaceMemberOf(dir: string): WorkspaceMember | undefined {
  return byDir.get(resolve(dir));
}

/**
 * A workspace, and the question the estate code asks of it: which declared
 * member is this directory? behold#1057: the estate read takes one of these
 * as an argument, so a caller that serves nothing (`readGraph`, a CLI) names
 * its workspace, or none, and two reads in one process can name two.
 */
export interface MemberLookup {
  ws: Workspace | undefined;
  memberOf(dir: string): WorkspaceMember | undefined;
}

/** The lookup over `ws`, or over no workspace at all when it is undefined. */
export function workspaceLookup(ws: Workspace | undefined): MemberLookup {
  const members = membersByDir(ws);
  return { ws, memberOf: (dir) => members.get(resolve(dir)) };
}

/** The lookup over the served workspace, which is what an estate function reads when its caller names none. */
export function servedLookup(): MemberLookup {
  return { ws: served, memberOf: workspaceMemberOf };
}

/** Graph options the workspace read carries today; anything else goes to the member's own `chant graph`. A detail tier is carried (behold#1056) when the chant passes it on to its members: {@link workspaceVia} checks that. */
export function workspaceGraphTakes(opts: GraphOptions): boolean {
  return !opts.lens && !opts.up && !opts.down && !opts.namespace;
}

// ---------------------------------------------------------------------------
// Reading a declared member through the contract (#464, ws-018).
//
// `chant workspace graph --member <name>` composes that one member, read by
// its own toolchain, with ids `<member>/<id>` (ws-022). The estate code
// composes members itself (`composeStacks` over the member IRs, with behold's
// cache, pool and live fallbacks per member), so this takes the member's part
// back out of the document with the `<member>/` prefix removed:
// `composeStacks` puts the same prefix back under the same name, which is why
// a declared member is named what the declaration names it (see
// `estateMemberNames` in src/estate.ts).
// ---------------------------------------------------------------------------

/**
 * One member's IR out of a composed workspace graph document, ids back in the
 * member's own terms. Throws {@link WorkspaceMemberError} for a member the
 * document lists as failed or skipped, and an Error for a document behold
 * can't read at all.
 */
export function memberIrFromWorkspaceGraph(text: string, member: string): GraphIR {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error("chant workspace graph printed something that is not JSON");
  }
  if (!isRecord(doc)) throw new Error("chant workspace graph printed JSON that is not an object");
  return memberIrFromGraphDocument(doc, member);
}

/** One member's IR out of a `workspace graph` document (src/workspace-shape.ts), refused when the document is written to another contract. */
export function memberIrFromGraphDocument(doc: WorkspaceDocument, member: string): GraphIR {
  const contract = contractRefusal(doc, "graph");
  if (contract) throw new Error(`${contract.error} ${contract.remedy}`);
  return memberIrOfDocument(doc, member);
}

/** The arguments one member's contract read passes `workspace graph`. */
export function workspaceGraphArgs(root: string, member: string, opts: GraphOptions): string[] {
  const args = [root, "--member", member];
  if (opts.env) args.push("--env", opts.env);
  if (opts.live) args.push("--live");
  if (opts.overlay) args.push("--overlay");
  if (opts.traffic) args.push("--traffic", opts.traffic);
  if (opts.detail !== undefined) args.push("--detail", String(opts.detail));
  return args;
}

/** Why a pulumi member has no live read of its own, as the overlay's `_unobserved` says it on a card the drift record does not place. */
export const PULUMI_NO_LIVE_READ =
  "chant reads a pulumi member from the stack export checked in beside its Pulumi.yaml and has no live read for one, so nothing was observed";

/**
 * How a declared member of a kind chant reads is read: through the contract,
 * by the workspace root's chant. `fallback` answers the reads the contract
 * does not carry (a lens, a detail level, a namespace-scoped live read), which
 * go to the member's own `chant graph` as they did before.
 */
export function workspaceVia(member: WorkspaceMember, root: string, fallback: MemberVia): MemberVia {
  return {
    tool: (dir) => {
      const chant = resolveChant(root);
      return `workspace\0${chant.bin}\0${chant.version ?? ""}\0${fallback.tool(dir)}`;
    },
    read: async (dir, opts) => {
      if (!workspaceGraphTakes(opts)) return fallback.read(dir, opts);
      // A chant below the floor rejects --detail, so that read stays on the member's own chant graph.
      if (opts.detail !== undefined && !meetsFloor(resolveChant(root).version, WORKSPACE_DETAIL_CHANT_FLOOR)) return fallback.read(dir, opts);
      const doc = await rootReader(root, envOverridesFor(opts)).read("graph", workspaceGraphArgs(root, member.name, opts));
      return memberIrFromGraphDocument(doc, member.name);
    },
  };
}

/**
 * How a declared `pulumi` member is read (behold#994): `chant workspace graph
 * --member <name>`, which reads the member's checked-in `pulumi stack export`
 * (stack-export.json) and never runs the program or calls `pulumi`. The nodes
 * are the export's resources, `kind` the Pulumi type token
 * (`aws:s3/bucket:Bucket`), and the edges its `parent` and `dependencies`.
 * The kind comes from @intentius/chant-lexicon-pulumi (chant#4453; it was the
 * terraform lexicon's before), and the stack root draws no node (chant#4456);
 * behold keys on the kind string only.
 *
 * There is no fallback. A pulumi directory has no chant.config and no `.tf`,
 * so the member's own `chant graph` cannot read it, and the options the
 * contract does not carry (a lens, up/down, a namespace, traffic) are
 * dropped rather than sent there to fail: every node is a resource already,
 * and none of them has a lens. The zoom is carried (behold#1227), so chant
 * draws a Pulumi member at each detail tier as it draws a Terraform root:
 * the member as one card at 0, its resources from 1.
 *
 * Nor is there a live read of its own. chant has none for this kind, so a
 * live or overlay read throws {@link PULUMI_NO_LIVE_READ} and the estate
 * overlay draws the member's source with every card neutral and
 * `_unobserved` saying why, the path any member takes when its live read
 * fails. The colour then comes from the drift record, not from this read:
 * on every overlay of a declared workspace whose chant answers
 * `chant workspace drift --member <name>` (DRIFT_RECORD_CHANT_FLOOR),
 * src/drift-overlay.ts paints each card the record places, through the
 * (status, read) table. Cards the record does not place, and every card when
 * the workspace or the chant floor is missing, stay neutral with
 * {@link PULUMI_NO_LIVE_READ}. behold chooses no colour of its own.
 */
export function pulumiWorkspaceVia(member: WorkspaceMember, root: string): MemberVia {
  return {
    tool: () => {
      const chant = resolveChant(root);
      return `workspace\0${chant.bin}\0${chant.version ?? ""}\0pulumi`;
    },
    read: async (_dir, opts) => {
      if (opts.live || opts.overlay) throw new Error(PULUMI_NO_LIVE_READ);
      const { detail, lens: _lens, up: _up, down: _down, namespace: _namespace, traffic: _traffic, ...rest } = opts;
      // behold#1227: the zoom goes to chant, as a Terraform root's does, on a chant that takes it.
      const source = detail !== undefined && meetsFloor(resolveChant(root).version, WORKSPACE_DETAIL_CHANT_FLOOR) ? { ...rest, detail } : rest;
      const doc = await rootReader(root, envOverridesFor(source)).read("graph", workspaceGraphArgs(root, member.name, source));
      return memberIrFromGraphDocument(doc, member.name);
    },
  };
}
