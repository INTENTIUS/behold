/**
 * behold#1319, behold#1345: any folder into the graph `behold serve <dir>`
 * draws for it, with no server and no chant process.
 *
 *     readFolderGraph(root, opts?) => Promise<FolderGraphAnswer>
 *
 * The folder page (scripts/folder-page/) bundles this module for the browser,
 * where `root` is the picked folder held in memory: it is handed chant's
 * read-only `memoryFs` over the picked files (src/folder-page/main.ts),
 * `@intentius/chant/posix-path`, the browser's HCL parser, and chant's readers
 * for every other kind of folder (src/folder-page/chant-workspace.ts) as its
 * {@link FolderHost}. It imports no Node module. src/folder-read.ts binds it to
 * a real directory, which is how the tests hold it to serve's answer.
 *
 * It takes the path serve takes for a folder, by the same rules and, where
 * they are pure, the same code (src/cli.ts `serveTarget`, src/read-graph.ts
 * `resolveDirs`, src/discover-read.ts `discoverApplies`):
 *
 *  1. A `chant.workspace.json` with members: a declared workspace.
 *  2. A `chant.config.*`: a chant project, drawn alone and unboxed.
 *  3. A Terraform folder with no Kubernetes or Helm file in it: a loose
 *     folder of roots, read by {@link readLoose}.
 *  4. Anything else chant's kinds find members in: a discovered workspace.
 *
 * A workspace, declared or discovered, comes as the document `chant workspace
 * graph` prints, built by chant's browser entry. Each member's part of it is
 * taken as serve takes it (src/workspace-shape.ts), composed, and run through
 * the passes src/read-graph.ts `readComposed` runs, in its order. Then the
 * route's lenses, its note and its paint, as `/api/graph` does.
 *
 * What a browser tab cannot read is said on the page: see {@link FolderNotes}.
 */
import type { GraphIR } from "@intentius/chant";
import { readTerraformGraph, type Hcl2Json } from "@intentius/chant-lexicon-terraform/browser";
import { TERRAFORM_REFERENCE_CATALOG } from "@intentius/chant-lexicon-terraform/behaviour/reference-catalog";
import { shortStackNames } from "@intentius/pinhole";
import { catalogLegend, drawCatalog } from "./catalog-draw.ts";
import { deriveGraphEdges, type EdgeLexicon } from "./chant-edges.ts";
import { addChoudoufuReferenceEdges } from "./choudoufu-edges.ts";
import { addClusterAnchorEdges } from "./cluster-anchor.ts";
import { boxBadges } from "./collapse-lens.ts";
import { composeMembers } from "./compose-members.ts";
import { discoveredNote, hasKubernetesFilesIn, workspaceOfDiscoveryIn } from "./discover-shape.ts";
import { addEstateMemberEdges } from "./estate-edges-core.ts";
import type { ChantReaders, Detail } from "./folder-page/chant-readers.ts";
import { addK8sDeclaredEdges } from "./k8s-edges.ts";
import { projectTopology } from "./logical.ts";
import { lintReportOf } from "./terraform-lint.ts";
import type { LintRead } from "./graph-db/finding-rows.ts";
import { markOperatorHome, operatorHomeBoxBadges, operatorHomeBoxMarks } from "./operator.ts";
import { pruneImports } from "./overlay.ts";
import { pathAlignmentIn } from "./path-alignment.ts";
import { CONFIG_NAMES, projectInfoOfText, readInfo, type ProjectInfo } from "./project-info.ts";
import { applyReferenceCatalog, referenceCatalogOf } from "./reference-catalog-apply.ts";
import type { CatalogIr, ReferenceCatalog } from "./reference-catalog-shape.ts";
import { renderArchitecture, renderGraph } from "./render.ts";
import { cardPrefixesOf, simplifiedEstateNesting } from "./route-shape.ts";
import { redactSensitiveSources } from "./terraform-redact.ts";
import { applyTerraformRender, terraformRenderNote, type TerraformRenderRun } from "./terraform-render-pass.ts";
import { bareFolderMemberName, estateRootsOfIn, isChoudoufuEstateIn, noTerraformRootError, scanTerraformRootsIn, type RootsHost, type TerraformRootScan } from "./terraform-roots.ts";
import { addUnparsedRootCards, parseUnparsedRoots } from "./terraform-unparsed.ts";
import { TERRAGUCCI_COMPONENTS_FILE, declaredRootScan, terragucciComponentsOf, type TerragucciComponents } from "./terragucci-components-shape.ts";
import { addTerragruntUnits, discoverTerragruntUnitsIn, terragruntNote, terragruntPictureIn, type TerragruntPicture } from "./terragrunt-units-core.ts";
import { joinNotes, shapeEstate, viewNote } from "./view-shape.ts";
import { danglingNote, notesFor, unchangedZoomNote, type Zoom } from "./zoom-notes.ts";
import { DECLARATION_FILES, WorkspaceMemberError, drawnMembers, isOrgWorkspace, memberIrOfDocument, undrawnMembers, unreadableMemberIr, unreadableMembers, type Workspace, type WorkspaceMember } from "./workspace-shape.ts";

/** The note's clause where no member's checks ran here. */
export const NO_LINT_NOTE = "lint marks are not drawn in this view; `behold serve` draws them";
/** The clause where the lexicons' checks ran: what chant's lint has besides them needs the TypeScript compiler. */
export const LINT_SOURCE_NOTE = "lint: the lexicons' checks ran in this page; the rules over TypeScript source (COR, EVL, COMP, OPS) run in `behold serve`";

export interface FolderGraphOptions {
  /** The zoom, as `/api/graph?detail=` takes it. Default 2. */
  detail?: number;
  /** Stack alike cards (`?alike=0` turns it off). Default true. */
  alike?: boolean;
  /** Draw a box over the limit as one card (`?collapse=1`). */
  collapse?: boolean;
  /** The logical lens (`?logical=1`): the same graph in the boxes its substrate nests in. */
  logical?: boolean;
  /** Radial layout (`?radial=1`), for a graph with no boxes. */
  radial?: boolean;
  /**
   * Handed the composed estate before any edge pass or lens runs, with its member names: what `behold serve` loads its
   * graph pane from (src/estate.ts `composeEstate`). Later steps may change the nodes, so a caller that keeps it copies it.
   */
  onComposed?: (ir: GraphIR, members: readonly string[], lint: readonly LintRead[]) => void;
}

/** What the reader reads through: the file system and path of {@link RootsHost}, the HCL parser, and chant's readers for the rest. */
export interface FolderHost extends RootsHost {
  hcl2json: Hcl2Json;
  /** Undefined when the chant this was built from has no reader for a folder other than a Terraform one. */
  chant?: ChantReaders;
}

/** A refusal in the shape serve's routes answer one: what is wrong, a code to branch on, and what to do. */
export interface FolderRefusal {
  error: string;
  code: string;
  remedy: string;
}

/** What the page says about the folder beside the graph, each a sentence or a list. */
export interface FolderNotes {
  /** The modules a root calls that were not read, each with why. */
  unread: string[];
  /** Members and units that are in the folder and not drawn here. */
  notDrawn: string[];
  /** The roots that did not parse. */
  unparsed: string[];
  /** What this folder has that only `behold serve` reads, one sentence each. */
  limits: string[];
  /** What chant's readers said of the members, as `chant graph` prints it. */
  said: string[];
  lint: string;
}

/** What the read found the folder to be: `/api/project`'s side of the answer. */
export interface FolderFacts {
  /** The directories serve would serve, absolute. */
  dirs: string[];
  /** Each one's member kind. */
  kinds: string[];
  /** Drawn as an estate (boxes) or as one chant project (none). */
  estate: boolean;
  workspace?: Workspace;
  /** What the project's config offers: the served directory's own, as serve reads it. */
  info: ProjectInfo;
}

export type FolderGraphAnswer =
  | { ok: true; graph: { ir: GraphIR; svg: string; byContainer?: Record<string, string[]>; meta: Record<string, unknown> }; notes: FolderNotes; roots: TerraformRootScan[]; facts: FolderFacts }
  | { ok: false; refusal: FolderRefusal; facts?: FolderFacts };

/** The terraform lexicon's reference catalog, which serve's edge pass loads through the lexicon's plugin. */
const TERRAFORM_EDGES: EdgeLexicon = { name: "terraform", referenceCatalog: TERRAFORM_REFERENCE_CATALOG } as unknown as EdgeLexicon;

/** The zoom a source read at `detail` is, as the route names it. */
function zoomOf(detail: number | undefined): Zoom {
  return detail === 1 ? "composites" : detail === 3 ? "attributes" : "resources";
}

/** The note's lint clause: which of the graph's members chant's checks ran over here. */
function lintClause(members: readonly { name: string; kind: string }[], lint: readonly LintRead[]): string {
  if (!lint.length) return NO_LINT_NOTE;
  const ran = new Set(lint.map((l) => l.member));
  const without = members.filter((m) => !ran.has(m.name)).map((m) => m.name);
  const source = members.length === 0 || members.some((m) => m.kind === "chant" && ran.has(m.name));
  return [...(source ? [LINT_SOURCE_NOTE] : []), ...(without.length ? [`lint marks are not drawn for ${without.join(", ")}; \`behold serve\` draws them`] : [])].join("; ");
}

/**
 * The modules the reader did not follow, from its warnings, one line each:
 * the call, its source, and why (outside the folder, a registry or git
 * source, no directory there, a cycle, too deep, or a parse failure).
 */
export function unreadModules(warnings: readonly string[]): string[] {
  const out: string[] = [];
  for (const w of warnings) {
    let m = w.match(/^[^:]+: (\S+) sources ("(?:[^"\\]|\\.)*"), which resolves outside the project/);
    if (m) {
      out.push(`${m[1]} (${JSON.parse(m[2]!)}): outside the picked folder`);
      continue;
    }
    m = w.match(/^[^:]+: (\S+) sources ("(?:[^"\\]|\\.)*"), but no directory exists/);
    if (m) {
      out.push(`${m[1]} (${JSON.parse(m[2]!)}): no such directory in the picked folder`);
      continue;
    }
    m = w.match(/^[^:]+: (\S+) sources ("(?:[^"\\]|\\.)*"), which is already on this call chain/);
    if (m) {
      out.push(`${m[1]} (${JSON.parse(m[2]!)}): a cycle`);
      continue;
    }
    m = w.match(/^[^:]+: (\S+) is more than \d+ module calls deep/);
    if (m) {
      out.push(`${m[1]}: too many module calls deep`);
      continue;
    }
    m = w.match(/^[^:]+: could not parse (\S+) at /);
    if (m) {
      out.push(`${m[1]}: did not parse`);
      continue;
    }
    m = w.match(/^[^:]+: not descending into (.*)\. The source is a registry or git module/);
    if (m) {
      for (const call of m[1]!.split(/, (?=module\.)/)) out.push(`${call}: a registry or git source, not fetched`);
    }
  }
  return out;
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Is `path` a directory here? */
function isDirIn({ fs }: RootsHost): (path: string) => boolean {
  return (path) => {
    try {
      return fs.statSync(path).isDirectory();
    } catch {
      return false;
    }
  };
}

function textAt({ fs }: RootsHost, path: string): string | undefined {
  try {
    return fs.existsSync(path) ? fs.readFileSync(path, "utf-8") : undefined;
  } catch {
    return undefined;
  }
}

/** The project's chant config file, in chant's order (src/project.ts `chantConfigPath`). */
function chantConfigIn(host: RootsHost, dir: string): string | undefined {
  return CONFIG_NAMES.find((n) => host.fs.existsSync(host.path.join(dir, n)));
}

/** What a Terraform folder is read from: its roots, or a Terragrunt repo's units, or the roots terragucci.components.json names (src/terraform-member.ts `terraformMemberScan`). */
interface TerraformScan {
  scan: TerraformRootScan;
  /** The roots that are choudoufu members of their own, relative to the folder. */
  engine: string[];
  terragrunt?: TerragruntPicture;
}

function terraformScanIn(host: RootsHost, dir: string): TerraformScan {
  const { path: { join, resolve } } = host;
  let engine: string[] = [];
  const own = scanTerraformRootsIn(host, dir, (r, found) => {
    const taken = estateRootsOfIn(host, r, found);
    engine = [...taken];
    return taken;
  });
  const text = textAt(host, join(dir, TERRAGUCCI_COMPONENTS_FILE));
  const components: TerragucciComponents | undefined = text === undefined ? undefined : terragucciComponentsOf(text);
  const units = discoverTerragruntUnitsIn(host, dir);
  if (units.length || (components && !own.roots.length && !engine.length)) {
    const picture = terragruntPictureIn(host, dir, units, components);
    if (picture.units.length || picture.declaredOnly.length) {
      return { scan: { roots: picture.units.filter((u) => u.module).map((u) => ({ name: u.dir, dir: u.module!, unit: u.dir })) as TerraformRootScan["roots"], skipped: [] }, engine, terragrunt: picture };
    }
  }
  if (components) {
    const claimed = new Set(engine.map((r) => resolve(dir, r)));
    const scan = declaredRootScan(components);
    return { scan: { ...scan, roots: scan.roots.filter((r) => !claimed.has(resolve(dir, r.dir))) }, engine };
  }
  return { scan: own, engine };
}

/** The first member kind that claims `dir`, in serve's registry order (src/member-kind.ts): chant, choudoufu, terraform. */
function memberKindIn(host: RootsHost, dir: string): "chant" | "choudoufu" | "terraform" | undefined {
  if (chantConfigIn(host, dir)) return "chant";
  if (isChoudoufuEstateIn(host, dir)) return "choudoufu";
  const t = terraformScanIn(host, dir);
  return t.scan.roots.length || t.engine.length || t.terragrunt ? "terraform" : undefined;
}

function hasKubernetes(host: RootsHost, root: string): boolean {
  const { fs, path: { join } } = host;
  return hasKubernetesFilesIn(
    {
      list(at) {
        try {
          return fs.readdirSync(at).map((name) => {
            const isDir = fs.statSync(join(at, name)).isDirectory();
            return { name, isDir, isFile: !isDir };
          });
        } catch {
          return undefined;
        }
      },
      head: (path) => (textAt(host, path) ?? "").slice(0, 4096),
    },
    root,
  );
}

/** A folder only `behold serve` draws, as this page was built: what was found, and the command. */
function needsServe(name: string, what: string, why: string): FolderRefusal {
  return { error: `${name} ${what}. ${why}`, code: "needs-serve", remedy: `\`npx @intentius/behold serve ${name}\`, run in the folder above it, draws it.` };
}

const NO_CHANT_READER = "The chant this page is built from reads Terraform and OpenTofu folders in a browser, and no other kind.";

/** The composed estate and all the route needs to answer with it. */
interface Composed {
  ir: GraphIR;
  members: Array<{ name: string; dir: string; kind: string }>;
  /** The reference catalog, for a workspace. */
  catalog?: ReferenceCatalog;
  /** The discovery's own line. */
  discovered?: Workspace["discovered"];
  terraformDirs: TerraformScan[];
  /** What chant's checks said, for each member they ran over. */
  lint: LintRead[];
  notes: Omit<FolderNotes, "lint">;
  facts: FolderFacts;
}

/** The graph's detail tier, as each path reads it. */
const readDetailOf = (opts: FolderGraphOptions): Detail => (opts.logical ? 3 : ((opts.detail ?? 2) as Detail));

const emptyNotes = (): Omit<FolderNotes, "lint"> => ({ unread: [], notDrawn: [], unparsed: [], limits: [], said: [] });

/** The words a member's reader used, sorted into the modules it did not follow and the rest. `who` is a workspace member's prefix, taken off. */
function sortWarnings(notes: Omit<FolderNotes, "lint">, warnings: readonly string[], members: readonly string[] = []): void {
  for (const w of warnings) {
    const who = members.find((m) => w.startsWith(`${m}: `));
    const own = who ? w.slice(who.length + 2) : w;
    const modules = unreadModules([own]);
    if (modules.length) notes.unread.push(...modules);
    else if (who !== undefined && !notes.said.includes(w)) notes.said.push(w);
  }
}

const ENGINE_LIMIT = (names: readonly string[]): string =>
  `${names.join(", ")}: drawn from the Terraform files; the roster of a choudoufu estate, its ownership rungs and its reads of other estates come from the engine, which \`behold serve\` runs`;

/** Ids without the root chant reads a lone root under: serve names a choudoufu card by its address. The `live` block's own node goes: it declares the estate, and the engine's roster, which serve draws, has no such object. */
function withoutRoot(ir: GraphIR, root: string): GraphIR {
  const live = new Set(ir.nodes.filter((n) => n.kind === "Terraform::Live").map((n) => n.id));
  ir.nodes = ir.nodes.filter((n) => !live.has(n.id));
  ir.edges = ir.edges.filter((e) => !live.has(e.from) && !live.has(e.to));
  const cut = (id: string): string => (id.startsWith(`${root}/`) ? id.slice(root.length + 1) : id);
  for (const n of ir.nodes) {
    n.id = cut(n.id);
    if (typeof n.compositeInstance === "string") n.compositeInstance = cut(n.compositeInstance);
  }
  for (const e of ir.edges) {
    e.from = cut(e.from);
    e.to = cut(e.to);
  }
  for (const table of Object.values(ir.groups ?? {})) if (isRecord(table)) for (const [k, ids] of Object.entries(table)) if (Array.isArray(ids)) table[k] = ids.map((id) => (typeof id === "string" ? cut(id) : id));
  return ir;
}

/** A folder of Terraform or OpenTofu roots with no declaration, each choudoufu estate root in it a member of its own (src/member-kind.ts `expandEstateRoots`). */
async function readLoose(host: FolderHost, root: string, name: string, opts: FolderGraphOptions): Promise<Composed | FolderRefusal> {
  const { fs, path: { basename, join } } = host;
  const notes = emptyNotes();
  const alone = isChoudoufuEstateIn(host, root);
  const own = terraformScanIn(host, root);
  const dirs = [root, ...(alone ? [] : own.engine.map((r) => join(root, r)))];
  const names = dirs.length === 1 && !alone ? [bareFolderMemberName(name)] : shortStackNames(dirs);
  // Never below 2: a card's address and root are its name (src/terraform-member.ts `terraformReadDetail`).
  const detail = Math.max(readDetailOf(opts), 2) as Detail;
  const stacks: { name: string; ir: GraphIR }[] = [];
  const kinds: string[] = [];
  const read = async (projectRoot: string, roots: Record<string, { dir: string }>, more: Json = {}): Promise<GraphIR> => {
    const r = await readTerraformGraph({ fs, hcl2json: host.hcl2json, projectRoot, roots, detail, ...more });
    sortWarnings(notes, r.warnings);
    const ir = r.ir as GraphIR;
    const unparsed = parseUnparsedRoots(r.warnings.join("\n"));
    notes.unparsed.push(...unparsed.map((u) => u.root));
    addUnparsedRootCards(ir, unparsed, (x) => roots[x]?.dir);
    return redactSensitiveSources(ir);
  };
  for (const [i, dir] of dirs.entries()) {
    if (i > 0 || alone) {
      const r = basename(dir);
      stacks.push({ name: names[i]!, ir: withoutRoot(await read(dir, { [r]: { dir: "." } }, { binary: "choudoufu", moduleRoot: root }), r) });
      kinds.push("choudoufu");
      continue;
    }
    kinds.push("terraform");
    const roots = Object.fromEntries([...own.scan.roots].sort((a, b) => (a.name < b.name ? -1 : 1)).map((r) => [r.name, { dir: r.dir }]));
    if (!Object.keys(roots).length && !own.terragrunt && !own.engine.length) return { error: noTerraformRootError(name), code: "terraform-lexicon", remedy: "Pick the folder that holds the roots, or one root." };
    let ir: GraphIR = Object.keys(roots).length ? await read(root, roots) : ({ version: 1, nodes: [], edges: [], groups: {} } as unknown as GraphIR);
    if (own.terragrunt) ir = addTerragruntUnits(ir, own.terragrunt);
    stacks.push({ name: names[i]!, ir });
  }
  const engine = names.filter((_, i) => kinds[i] === "choudoufu");
  if (engine.length) notes.limits.push(ENGINE_LIMIT(engine));
  if (fs.existsSync(join(root, TERRAGUCCI_COMPONENTS_FILE))) notes.limits.push("the components of terragucci.components.json, by wave, are `behold serve`'s; this page draws the roots");
  return {
    ir: composeMembers(stacks),
    members: dirs.map((dir, i) => ({ name: names[i]!, dir, kind: kinds[i]! })),
    terraformDirs: alone ? [] : [own],
    lint: lintReadsOf(stacks),
    notes,
    facts: { dirs, kinds, estate: true, info: { environments: [], lexicons: [] } },
  };
}

/** The lint report each member's read carries. Composition keeps nodes and nothing above them, so it is taken first. */
const lintReadsOf = (stacks: readonly { name: string; ir: GraphIR }[]): LintRead[] =>
  stacks.flatMap((s) => {
    const report = lintReportOf(s.ir);
    return report ? [{ member: s.name, report }] : [];
  });

/** What a config object or its text offers (src/project.ts `detectProject`), with no config run: a JSON one is read, any other's text is. */
function infoIn(host: RootsHost, dir: string): ProjectInfo {
  const file = chantConfigIn(host, dir);
  const text = file && textAt(host, host.path.join(dir, file));
  if (!text) return { environments: [], lexicons: [] };
  if (file!.endsWith(".json")) {
    try {
      return readInfo(JSON.parse(text) as Json);
    } catch {
      return { environments: [], lexicons: [] };
    }
  }
  return projectInfoOfText(text);
}

/** The refusal for a folder with nothing to draw. serve's own (src/route-shape.ts `noProjectError`) speaks of a chant project alone, and names commands this page has not got. */
function nothingHere(name: string, every: boolean): FolderRefusal {
  return {
    code: "no-project",
    error: every
      ? `${name} holds nothing this page draws: no Terraform root, Kubernetes manifest, kustomization, chart, CloudFormation template, Pulumi export or chant project was found in it.`
      : `${name} holds no Terraform root — no directory under it declares a \`terraform\` or \`provider\` block beside a resource, data or module block.`,
    remedy: "Pick the folder that holds them.",
  };
}

/** The refusal for a document chant could not write, in serve's words (src/workspace.ts `workspaceFromLs`, src/discover-read.ts). */
function documentRefusal(name: string, doc: Json, discover: boolean): FolderRefusal | undefined {
  if (!isRecord(doc.error)) return undefined;
  const code = String(doc.error.code ?? "unknown");
  const message = String(doc.error.message ?? "");
  return discover
    ? { error: `chant workspace graph --discover: ${code}: ${message}`, code, remedy: "Run the same command in the folder to see chant's own output." }
    : { error: `chant could not read the workspace declaration in ${name}: ${code}: ${message}`, code, remedy: "`chant workspace check` names the problem and where it is." };
}

/** A workspace, declared or discovered, from the document `chant workspace graph` prints. Undefined when a discovery found no member. */
async function readWorkspaceFolder(host: FolderHost, root: string, name: string, discover: boolean, opts: FolderGraphOptions): Promise<Composed | FolderRefusal | undefined> {
  const { path: { join, resolve } } = host;
  const doc = await host.chant!.workspace({ fs: host.fs, root, detail: readDetailOf(opts), discover });
  const refused = documentRefusal(name, doc, discover);
  if (refused) return refused;
  const found = workspaceOfDiscoveryIn(resolve, root, doc);
  if (!found.members.length) return undefined;
  const ws: Workspace = discover ? found : withoutDiscovery(found, host, root);
  const notes = emptyNotes();
  const byName = new Map(ws.members.map((m) => [m.name, m]));
  sortWarnings(notes, doc.warnings, ws.members.map((m) => m.name));

  // The members serve reads, each its part of the document. One whose read failed is a box that says why, in its place; one chant never planned to read comes after them (src/estate.ts).
  const failed = (m: WorkspaceMember): boolean => m.reason?.code === "command-failed";
  const read = ws.members.filter((m) => !unread(m) && (m.reason === null || failed(m)));
  const boxes = unreadableMembers(ws).filter((m) => !failed(m));
  const stacks = read.map((m) => {
    let ir: GraphIR;
    try {
      ir = memberIrOfDocument(doc, m.name);
      if (m.kind === "choudoufu") ir = withoutRoot(ir, m.name);
      if (m.kind === "terraform") {
        const unparsed = parseUnparsedRoots(doc.warnings.filter((w) => w.startsWith(`${m.name}: `)).map((w) => w.slice(m.name.length + 2)).join("\n"));
        notes.unparsed.push(...unparsed.map((u) => u.root));
        addUnparsedRootCards(ir, unparsed, () => m.dir);
      }
    } catch (e) {
      if (!(e instanceof WorkspaceMemberError)) throw e;
      ir = unreadableMemberIr({ ...m, reason: e.reason });
      notes.said.push(`${m.name}: ${e.reason.message}`);
    }
    return { name: m.name, ir };
  });
  for (const m of boxes) {
    stacks.push({ name: m.name, ir: unreadableMemberIr(m) });
    notes.said.push(`${m.name}: ${m.reason!.message}`);
  }
  for (const m of undrawnMembers(ws)) {
    if (m.kind === "repo") notes.notDrawn.push(`${m.name} is another repository, which this page does not fetch; \`behold serve\` lists it`);
    else if (m.kind === "workspace") notes.notDrawn.push(`${m.name} is a workspace of its own; pick ${m.dir} to draw it`);
    else notes.notDrawn.push(`${m.name} (${m.dir}) is a member chant does not read${m.because ? `: ${m.because}` : ""}`);
  }
  const engine = read.filter((m) => m.kind === "choudoufu").map((m) => m.name);
  if (engine.length) notes.limits.push(ENGINE_LIMIT(engine));
  const members = read.map((m) => ({ name: m.name, dir: m.abs, kind: m.kind }));
  const terraform = members.filter((m) => memberKindIn(host, m.dir) === "terraform").map((m) => terraformScanIn(host, m.dir));
  const dirs = drawnMembers(ws).map((m) => m.abs);
  const primary = discover ? root : (dirs[0] ?? root);
  if (byName.size && members.some((m) => m.kind === "chant" && declaresComponentsIn(host, m.dir))) notes.limits.push("the components zoom, which runs chant's component graph, is `behold serve`'s");
  const catalog = referenceCatalogOf(doc);
  return {
    ir: composeMembers(stacks),
    members,
    ...(catalog ? { catalog } : {}),
    ...(discover ? { discovered: ws.discovered } : {}),
    terraformDirs: terraform,
    lint: lintReadsOf(stacks),
    notes,
    facts: { dirs: discover ? [root] : dirs, kinds: discover ? [memberKindIn(host, root) ?? "chant"] : members.map((m) => m.kind), estate: true, workspace: ws, info: infoIn(host, primary) },
  };
}

const NOT_READ = new Set(["other", "workspace", "repo"]);
const unread = (m: WorkspaceMember): boolean => NOT_READ.has(m.kind);

/** The declared workspace as serve lists it: its declaration file, and no discovery. */
function withoutDiscovery(found: Workspace, { fs, path: { join } }: RootsHost, root: string): Workspace {
  const { discovered: _, ...ws } = found;
  return { ...ws, file: DECLARATION_FILES.find((f) => fs.existsSync(join(root, f))) ?? DECLARATION_FILES[0], repo: null };
}

/** Does `dir` hold a `*.component.ts`, a few levels down (src/estate-components.ts `declaresComponents`)? */
function declaresComponentsIn(host: RootsHost, dir: string, depth = 4): boolean {
  let names: string[];
  try {
    names = host.fs.readdirSync(dir);
  } catch {
    return false;
  }
  if (names.some((n) => n.endsWith(".component.ts"))) return true;
  return depth > 0 && names.some((n) => !["node_modules", "dist", ".git", "export"].includes(n) && !n.startsWith(".") && isDirIn(host)(host.path.join(dir, n)) && declaresComponentsIn(host, host.path.join(dir, n), depth - 1));
}

/** The passes src/read-graph.ts `readComposed` runs over a composed estate, in its order, with no kube context. */
async function estatePasses(host: FolderHost, c: Composed, detail: number | undefined): Promise<{ ir: GraphIR; run: TerraformRenderRun; pass: { note?: string; noteShort?: string }; catalogNote?: string }> {
  let ir = addK8sDeclaredEdges(c.ir);
  ir = await deriveGraphEdges(ir, { lexicon: edgeLexicons(host) });
  const isDir = isDirIn(host);
  ir = addEstateMemberEdges(ir, c.members, (declared, dir) => pathAlignmentIn(host.path, declared, dir, isDir));
  ir = addChoudoufuReferenceEdges(ir);
  if (c.catalog) applyReferenceCatalog(ir, c.catalog);
  ir = markOperatorHome(ir);
  ir = addClusterAnchorEdges(ir, undefined);
  const run = applyTerraformRender(ir, detail);
  const units = c.terraformDirs.flatMap((t) => (t.terragrunt ? [{ note: terragruntNote(t.terragrunt), short: plural(t.terragrunt.units.length, "unit") }] : []));
  // A Terragrunt repo's note names its units; the scan of its own roots is what serve's note reads.
  const own = terraformRenderNote(run, c.terraformDirs.map((t) => ({ scan: t.terragrunt ? { roots: [], skipped: [] } : t.scan, engine: t.engine.length })), units);
  const pass = c.discovered ? joinNotes(own, discoveredNote(c.discovered)) : own;
  const clauses = (ir as CatalogIr).anchorNotes ?? [];
  return { ir, run, pass, ...(clauses.length ? { catalogNote: clauses.join(" · ") } : {}) };
}

/** The plugins serve's edge pass loads: chant's readers have them, and a Terraform folder needs its own only. */
function edgeLexicons(host: FolderHost): (name: string) => Promise<EdgeLexicon | undefined> {
  return async (name) => (name === "terraform" ? TERRAFORM_EDGES : host.chant?.edges(name));
}

/** The checks ran over every member and none has an error. */
const lintIsClean = (members: readonly { name: string }[], lint: readonly LintRead[]): boolean =>
  lint.length > 0 && lint.every((l) => !l.report.findings.some((f) => f.severity === "error")) && members.every((m) => lint.some((l) => l.member === m.name));

/** The note's clauses this page adds after serve's own. `clean` is {@link lintIsClean}. */
function pageClauses(notes: Omit<FolderNotes, "lint">, lint: string, clean = false): { long: string[]; short: string[] } {
  return {
    long: [...(notes.unread.length ? [`not read: ${notes.unread.join(", ")}`] : []), ...notes.notDrawn, ...notes.limits, ...(clean ? ["no lint errors"] : []), lint],
    short: [...(notes.unread.length ? [`${plural(notes.unread.length, "module")} not read`] : []), ...(lint === NO_LINT_NOTE ? ["no lint"] : []), ...(clean ? ["no lint errors"] : [])],
  };
}

/** The estate's answer: the passes, then `/api/graph`'s lenses, note and paint for an estate. */
async function answerEstate(host: FolderHost, root: string, name: string, c: Composed, opts: FolderGraphOptions): Promise<FolderGraphAnswer> {
  const { detail } = opts;
  opts.onComposed?.(c.ir, c.members.map((m) => m.name), c.lint);
  const { ir: passed, pass, catalogNote } = await estatePasses(host, c, detail);
  const lint = lintClause(c.members, c.lint);
  const page = pageClauses(c.notes, lint, lintIsClean(c.members, c.lint));
  const base = { projectDir: c.facts.dirs.length > 1 || c.facts.workspace ? shownDir(name, root, c.facts.dirs[0] ?? root) : name, env: null };
  const notes: FolderNotes = { ...c.notes, lint };
  const roots = c.terraformDirs.map((t) => t.scan);
  if (opts.logical) {
    const before = passed.nodes.length;
    const { ir, byContainer: joined, namespaceBoxes } = projectTopology(passed, undefined, undefined, c.facts.dirs.flatMap((d) => [sourceRootIn(host, d), d]), (p) => host.fs.existsSync(p));
    const byContainer = simplifiedEstateNesting(joined, passed, namespaceBoxes);
    const { svg } = renderArchitecture(ir, byContainer, { groupMarks: operatorHomeBoxMarks(passed, namespaceBoxes ?? {}), groupBadges: operatorHomeBoxBadges(passed, namespaceBoxes ?? {}), ...(cardPrefixesOf(passed) ? { cardPrefixes: cardPrefixesOf(passed)! } : {}) });
    const lens = notesFor("logical", ir, undefined, before);
    const note = [pass.note, lens, ...page.long].filter(Boolean).join(" · ");
    return { ok: true, graph: { ir, svg, byContainer, meta: { ...base, note, tier: null, target: null, mode: "logical", estate: c.facts.dirs.length } }, notes, roots, facts: c.facts };
  }
  const dangling = danglingNote(passed);
  const shaped = shapeEstate(passed, { collapse: opts.collapse === true, alike: opts.alike !== false });
  const ir = drawCatalog(shaped.ir);
  const view = viewNote({ pass, sameZoom: unchangedZoomNote(zoomOf(detail), c.facts.kinds), plan: catalogNote, dangling, shaped: shaped.note });
  const note = [view.note, ...page.long].filter(Boolean).join(" · ");
  const noteShort = view.noteShort ? [view.noteShort, ...page.short].filter(Boolean).join(" · ") : undefined;
  const { svg } = renderGraph(ir, { boxes: "byStack", groupBadges: boxBadges(ir), attributes: detail === 3 });
  const legend = catalogLegend(ir);
  return {
    ok: true,
    graph: { ir, svg, meta: { ...base, note, ...(noteShort && noteShort !== note ? { noteShort } : {}), tier: null, target: null, estate: c.facts.dirs.length, ...(legend.length ? { catalogLegend: legend } : {}) } },
    notes,
    roots,
    facts: c.facts,
  };
}

/** `dir` as the page names it: the picked folder's name, and the path in it. */
function shownDir(name: string, root: string, dir: string): string {
  return dir === root ? name : `${name}${dir.slice(root.length)}`;
}

/** The directory serve graphs for a project (src/chant.ts `graphPath`): its first stack's, its `sourceDir`, `src/`, or its own. */
function sourceRootIn(host: RootsHost, dir: string, info: ProjectInfo = infoIn(host, dir)): string {
  const { path: { join, resolve } } = host;
  if (info.stacks?.length) return resolve(dir, info.stacks[0]!.src);
  if (info.sourceDir) return resolve(dir, info.sourceDir);
  return isDirIn(host)(join(dir, "src")) ? join(dir, "src") : dir;
}

/** A chant project served alone: the route's single-project branch, one graph with no box around it. */
async function answerProject(host: FolderHost, root: string, name: string, opts: FolderGraphOptions): Promise<FolderGraphAnswer> {
  const { fs, path: { join } } = host;
  const { detail } = opts;
  const facts: FolderFacts = { dirs: [root], kinds: ["chant"], estate: false, info: infoIn(host, root) };
  const read = host.chant?.project;
  if (!read) {
    return { ok: false, facts, refusal: needsServe(name, `is a chant project (it holds ${chantConfigIn(host, root)})`, host.chant ? "This page has no runner for its TypeScript." : NO_CHANT_READER) };
  }
  const level = readDetailOf(opts);
  let project;
  try {
    project = await read({ fs, projectDir: root, detail: level });
  } catch (e) {
    return { ok: false, facts, refusal: needsServe(name, `is a chant project (it holds ${chantConfigIn(host, root)}) that did not run in this page`, e instanceof Error ? e.message : String(e)) };
  }
  facts.info = readInfo(project.config);
  const notes = emptyNotes();
  notes.said.push(...project.warnings);
  if (declaresComponentsIn(host, root)) notes.limits.push("the components zoom, which runs chant's component graph, is `behold serve`'s");
  let ir = project.ir;
  // The `cluster/` build root, merged as src/cluster-root.ts merges it. A project whose cluster root does not read is drawn without it, as on serve.
  if (isDirIn(host)(join(root, "cluster"))) {
    const cluster = await read({ fs, projectDir: root, sourceRoot: join(root, "cluster"), detail: level }).then((r) => r.ir, () => undefined);
    if (cluster) ir = mergeRoot(ir, cluster);
  }
  const report = lintReportOf(ir);
  const reads: LintRead[] = report ? [{ report }] : [];
  opts.onComposed?.(ir, [], reads);
  const lintOfRead = lintClause([], reads);
  const page = pageClauses(notes, lintOfRead, lintIsClean([], reads));
  const answerNotes: FolderNotes = { ...notes, lint: lintOfRead };
  const meta = { projectDir: name, env: null, tier: null, target: null };
  if (opts.logical) {
    const base = addClusterAnchorEdges(await deriveGraphEdges(addK8sDeclaredEdges(ir), { lexicon: edgeLexicons(host) }), undefined);
    const run = applyTerraformRender(base, detail);
    const pass = terraformRenderNote(run, []);
    const { ir: projected, byContainer, namespaceBoxes } = projectTopology(base, undefined, undefined, [sourceRootIn(host, root, facts.info), root], (p) => fs.existsSync(p));
    const { svg } = renderArchitecture(projected, byContainer, { groupMarks: operatorHomeBoxMarks(base, namespaceBoxes ?? {}), groupBadges: operatorHomeBoxBadges(base, namespaceBoxes ?? {}), ...(cardPrefixesOf(base) ? { cardPrefixes: cardPrefixesOf(base)! } : {}) });
    const note = [pass.note, notesFor("logical", projected, undefined, base.nodes.length), ...page.long].filter(Boolean).join(" · ");
    return { ok: true, graph: { ir: projected, svg, byContainer, meta: { ...meta, mode: "logical", note } }, notes: answerNotes, roots: [], facts };
  }
  if ((detail ?? 2) < 3) ir = pruneImports(ir as never) as unknown as GraphIR;
  ir = addK8sDeclaredEdges(ir);
  ir = await deriveGraphEdges(ir, { lexicon: edgeLexicons(host) });
  ir = markOperatorHome(ir);
  ir = addClusterAnchorEdges(ir, undefined);
  const run = applyTerraformRender(ir, detail);
  const pass = terraformRenderNote(run, []);
  if (!ir.nodes.length && !fs.existsSync(join(root, "chant.config.ts"))) return { ok: false, facts, refusal: nothingHere(name, !!host.chant) };
  const view = viewNote({ pass, sameZoom: unchangedZoomNote(zoomOf(detail), ["chant"]), fallback: () => notesFor(zoomOf(detail), ir, undefined, undefined, detail ?? 2) });
  const note = [view.note, ...page.long].filter(Boolean).join(" · ");
  const { svg } = renderGraph(ir, { radial: opts.radial === true, attributes: detail === 3 });
  return { ok: true, graph: { ir, svg, meta: { ...meta, note, ...(view.noteShort ? { noteShort: [view.noteShort, ...page.short].join(" · ") } : {}) } }, notes: answerNotes, roots: [], facts };
}

/** `cluster`'s nodes and edges that `ir` lacks, added (src/cluster-root.ts `mergeClusterRoot`, with no running cluster asked). */
function mergeRoot(ir: GraphIR, cluster: GraphIR): GraphIR {
  const have = new Set(ir.nodes.map((n) => n.id));
  for (const n of cluster.nodes) if (!have.has(n.id)) (have.add(n.id), ir.nodes.push(n));
  const edges = new Set(ir.edges.map((e) => `${e.from}\0${e.to}`));
  for (const e of cluster.edges) if (!edges.has(`${e.from}\0${e.to}`)) (edges.add(`${e.from}\0${e.to}`), ir.edges.push(e));
  return ir;
}

/** Read the folder at `root` into the graph `/api/graph` answers for it. The module header says how. */
export async function readFolderGraphIn(host: FolderHost, root: string, opts: FolderGraphOptions = {}): Promise<FolderGraphAnswer> {
  const { fs, path: { basename, join } } = host;
  const name = basename(root);
  const answer = async (c: Composed | FolderRefusal): Promise<FolderGraphAnswer> => ("code" in c ? { ok: false, refusal: c } : answerEstate(host, root, name, c, opts));

  // 1. A declaration that names members. One that names none (terragucci writes it for its gates) declares nothing to draw.
  const declaration = DECLARATION_FILES.filter((f) => fs.existsSync(join(root, f)));
  if (declaration.length) {
    if (!host.chant) return answerDeclaredTerraform(host, root, name, opts);
    const c = await readWorkspaceFolder(host, root, name, false, opts);
    if (c) return answer(c);
  }
  const own = memberKindIn(host, root);
  // 2. A chant project.
  if (own === "chant") return answerProject(host, root, name, opts);
  // 4 before 3, as serve asks: a folder no kind claims, or one that holds Kubernetes files beside its Terraform, is discovered.
  if (!declaration.length && (own === undefined || hasKubernetes(host, root))) {
    if (host.chant) {
      const c = await readWorkspaceFolder(host, root, name, true, opts);
      if (c) return answer(c);
    } else if (own === undefined && hasKubernetes(host, root)) return { ok: false, refusal: needsServe(name, "holds Kubernetes or Helm files", NO_CHANT_READER) };
  }
  if (own === undefined) return { ok: false, refusal: nothingHere(name, !!host.chant) };
  // 3. Loose Terraform.
  return answer(await readLoose(host, root, name, opts));
}

/** A declared workspace read with no chant workspace reader: one whose members are all Terraform roots is drawn, each member as chant's kinds file reads it. */
async function answerDeclaredTerraform(host: FolderHost, root: string, name: string, opts: FolderGraphOptions): Promise<FolderGraphAnswer> {
  const { fs, path: { join } } = host;
  const text = textAt(host, join(root, "chant.workspace.json"));
  let listed: Array<{ name?: unknown; dir?: unknown; kind?: unknown }> = [];
  try {
    const doc = JSON.parse(text ?? "") as { members?: unknown };
    if (Array.isArray(doc.members)) listed = doc.members as typeof listed;
  } catch {
    // refused below
  }
  const other = listed.find((m) => m.kind !== "terraform");
  if (!listed.length || other) return { ok: false, refusal: needsServe(name, `declares a workspace${other ? ` with a ${String(other.kind ?? "chant")} member` : ""}`, NO_CHANT_READER) };
  const notes = emptyNotes();
  const stacks: { name: string; ir: GraphIR }[] = [];
  const members: Composed["members"] = [];
  const scans: TerraformScan[] = [];
  for (const m of listed) {
    const mName = String(m.name ?? "");
    const dir = String(m.dir ?? "").replace(/^\.\/+/, "").replace(/\/+$/, "") || ".";
    if (dir.split("/").includes("..") || dir.startsWith("/") || !fs.existsSync(join(root, dir))) {
      notes.unread.push(`member ${mName} (${dir}): not in the picked folder`);
      continue;
    }
    const r = await readTerraformGraph({ fs, hcl2json: host.hcl2json, projectRoot: root, roots: { [mName]: { dir } }, moduleRoot: root, detail: readDetailOf(opts) });
    sortWarnings(notes, r.warnings);
    const unparsed = parseUnparsedRoots(r.warnings.join("\n"));
    notes.unparsed.push(...unparsed.map((u) => u.root));
    addUnparsedRootCards(r.ir as GraphIR, unparsed, () => dir);
    stacks.push({ name: mName, ir: redactSensitiveSources(r.ir as GraphIR) });
    members.push({ name: mName, dir: join(root, dir), kind: "terraform" });
    scans.push(terraformScanIn(host, join(root, dir)));
  }
  const dirs = members.map((m) => m.dir);
  return answerEstate(host, root, name, { ir: composeMembers(stacks), members, terraformDirs: scans, lint: lintReadsOf(stacks), notes, facts: { dirs, kinds: members.map(() => "terraform"), estate: true, info: { environments: [], lexicons: [] } } }, opts);
}

/**
 * The `GET /api/project` answer for a picked folder, the fields serve gives
 * for it as a public view gives them (src/server.ts): no environment, no
 * target, nothing that writes. `componentsDeclared` is false even where a
 * member declares a component: the zoom it offers is serve's, and the graph's
 * note says so.
 */
export function folderProject(name: string, facts?: FolderFacts, root = `/${name}`): Record<string, unknown> {
  const dirs = facts?.dirs ?? [root];
  const ws = facts?.workspace;
  const { lexicons = [], stacks, tiers } = facts?.info ?? {};
  return {
    projectDir: shownDir(name, root, facts?.estate && ws && !ws.discovered ? (dirs[0] ?? root) : root),
    ...(dirs.length > 1 ? { projectDirs: dirs.map((d) => shownDir(name, root, d)) } : {}),
    recents: [],
    environments: [],
    lexicons,
    currentEnv: null,
    publicMode: true,
    approver: null,
    ...(ws && !ws.discovered
      ? { workspace: { name: ws.name, members: ws.members.map((m) => ({ name: m.name, dir: m.dir, kind: m.kind, ...(m.repo ? { repo: m.repo } : {}) })), repo: null, org: isOrgWorkspace(ws), hud: false } }
      : {}),
    ...(tiers ? { tiers: tiers.values } : {}),
    ...(stacks?.length ? { stacks: stacks.map((s) => s.name) } : {}),
    memberKinds: [...new Set(facts?.kinds ?? ["terraform"])],
    componentsDeclared: false,
    targets: [],
    folderPage: true,
  };
}
