/**
 * behold#1319: a folder of Terraform or OpenTofu files into the graph
 * `behold serve` draws for it, with no server and no chant process.
 *
 *     readFolderGraph(root, opts?) => Promise<FolderGraphAnswer>
 *
 * The folder page (scripts/folder-page/) bundles this module for the browser,
 * where `root` is the picked folder held in memory: it is handed chant's
 * read-only `memoryFs` over the picked files (src/folder-page/main.ts),
 * `@intentius/chant/posix-path` and the
 * browser parser (src/folder-page/hcl2json-browser.ts) as its {@link FolderHost}.
 * It imports no Node module. src/folder-read.ts binds it to a real directory,
 * which is how the tests hold it to serve's answer.
 *
 * It does what serve does for a folder served alone, in serve's order:
 *
 *  1. Discover the roots (src/terraform-roots.ts, the probe serve runs).
 *  2. Read them with the reader `chant graph` uses for `terraform.roots`
 *     (chant's `renderTerraformRoots`), build the graph IR with chant's
 *     `buildGraphIr` and `withInstanceNodes`, and apply the detail tier as
 *     `chant graph --detail` does.
 *  3. The member's own steps (src/terraform-member.ts `readTerraformMember`):
 *     a card for a root that did not parse, and every sensitive variable's
 *     default masked.
 *  4. Compose the folder as a one-member estate under its name, and run the
 *     estate's edge passes and the terraform render pass
 *     (src/read-graph.ts `readComposed`).
 *  5. Stack alike cards and draw the catalog marks, then paint, as
 *     `/api/graph` does for an estate.
 *
 * The roots are read by chant's browser entry
 * (`@intentius/chant-lexicon-terraform/browser`, `readTerraformGraph`), which
 * gives the entities, the warnings and the graph IR `chant graph` builds.
 * Calling chant's library here, rather than a read-contract command, is the
 * point: no command runs in a browser. serve still reads through
 * src/workspace-reader.ts. The passes `readComposed` runs for Kubernetes and
 * choudoufu members (member edges, cross-estate references, cluster
 * anchoring) have nothing to join on a Terraform folder and are not run.
 *
 * Lint marks come from `chant graph`'s lint report, which runs through the
 * lexicon's plugin and is not read here; the note says so.
 */
import type { GraphIR } from "@intentius/chant";
import { readTerraformGraph, type Hcl2Json } from "@intentius/chant-lexicon-terraform/browser";
import { TERRAFORM_REFERENCE_CATALOG } from "@intentius/chant-lexicon-terraform/behaviour/reference-catalog";
import { catalogLegend, drawCatalog } from "./catalog-draw.ts";
import { deriveGraphEdges, type EdgeLexicon } from "./chant-edges.ts";
import { boxBadges } from "./collapse-lens.ts";
import { composeMembers } from "./compose-members.ts";
import { addK8sDeclaredEdges } from "./k8s-edges.ts";
import { markOperatorHome } from "./operator.ts";
import { renderGraph } from "./render.ts";
import { redactSensitiveSources } from "./terraform-redact.ts";
import { applyTerraformRender, terraformRenderNote } from "./terraform-render-pass.ts";
import { bareFolderMemberName, estateRootsOfIn, noTerraformRootError, scanTerraformRootsIn, skipsDir, type RootsHost, type TerraformRootScan } from "./terraform-roots.ts";
import { addUnparsedRootCards, parseUnparsedRoots } from "./terraform-unparsed.ts";
import { shapeEstate, viewNote } from "./view-shape.ts";
import { danglingNote, unchangedZoomNote, type Zoom } from "./zoom-notes.ts";

/** The files that make a folder a chant project, which `behold serve` reads as one. */
export const CHANT_PROJECT_FILES = ["chant.config.ts", "chant.config.json", "chant.workspace.json"] as const;

/** The clause every folder-page note carries: lint is read by serve only. */
export const NO_LINT_NOTE = "lint marks are not drawn in this view; `behold serve` draws them";

export interface FolderGraphOptions {
  /** The zoom, as `/api/graph?detail=` takes it. Default 2. */
  detail?: number;
  /** Stack alike cards (`?alike=0` turns it off). Default true. */
  alike?: boolean;
  /** Draw a box over the limit as one card (`?collapse=1`). */
  collapse?: boolean;
}

/** What the reader reads through: the file system and path of {@link RootsHost}, and the HCL parser. */
export interface FolderHost extends RootsHost {
  hcl2json: Hcl2Json;
}

/** A refusal in the shape serve's routes answer one: what is wrong, a code to branch on, and what to do. */
export interface FolderRefusal {
  error: string;
  code: "chant-project" | "terraform-lexicon";
  remedy: string;
}

/** What the page says about the folder beside the graph, each a sentence or a list. */
export interface FolderNotes {
  /** The modules a root calls that were not read, each with why. */
  unread: string[];
  /** Terragrunt units and choudoufu estate roots: there, and not drawn here. */
  notDrawn: string[];
  /** The roots that did not parse. */
  unparsed: string[];
  lint: string;
}

export type FolderGraphAnswer =
  | { ok: true; graph: { ir: GraphIR; svg: string; meta: Record<string, unknown> }; notes: FolderNotes; roots: TerraformRootScan[] }
  | { ok: false; refusal: FolderRefusal };

/** The terraform lexicon's reference catalog, which serve's edge pass loads through the lexicon's plugin. */
const TERRAFORM_EDGES: EdgeLexicon = { name: "terraform", referenceCatalog: TERRAFORM_REFERENCE_CATALOG } as unknown as EdgeLexicon;

/** The zoom a source read at `detail` is, as the route names it. */
function zoomOf(detail: number | undefined): Zoom {
  return detail === 1 ? "composites" : detail === 3 ? "attributes" : "resources";
}

/** Every directory under `root` holding a file named `name`, relative, as the folder walk sees them (skipped directories left out). */
function dirsHolding({ fs, path: { join } }: RootsHost, root: string, name: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string): void => {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return;
    }
    for (const n of names) {
      if (fs.statSync(join(dir, n)).isDirectory()) {
        if (!skipsDir(n)) walk(join(dir, n), rel ? `${rel}/${n}` : n);
      } else if (n === name) out.push(rel || ".");
    }
  };
  walk(root, "");
  return out.sort();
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

/** The refusal a folder that is a chant project gets: `behold serve` draws it. */
function chantProject(name: string, found: string, why = ""): FolderRefusal {
  return {
    error: `${name} is a chant project (it holds ${found}${why}). This page draws a folder of Terraform or OpenTofu files; \`behold serve\` draws a chant project.`,
    code: "chant-project",
    remedy: `Run \`npx @intentius/behold serve ${name}\` in the folder above it, or pick a folder of .tf files.`,
  };
}

/** One member the page reads: the reader config `chant graph` would get for it, and the directory its note scans. */
interface FolderMember {
  name: string;
  roots: Record<string, { dir: string }>;
  moduleRoot?: string;
  /** Relative to the folder. */
  scanDir: string;
}

/**
 * A `chant.workspace.json` whose members are all Terraform roots is a declared
 * Terraform estate, and serve reads each member as chant's workspace contract
 * does (the lexicon's workspace-kinds.json): one root named for the member at
 * its directory, modules readable anywhere in the workspace. Any other member
 * kind makes the folder a chant project.
 */
function declaredMembers({ fs, path: { join } }: RootsHost, root: string, name: string): { members: FolderMember[]; notDrawn: string[]; unread: string[] } | FolderRefusal | undefined {
  const file = join(root, "chant.workspace.json");
  if (!fs.existsSync(file)) return undefined;
  let decl: { members?: Array<{ name?: unknown; dir?: unknown; kind?: unknown }> };
  try {
    decl = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return chantProject(name, "chant.workspace.json");
  }
  const listed = Array.isArray(decl.members) ? decl.members : [];
  const other = listed.find((m) => m.kind !== "terraform" && m.kind !== "choudoufu");
  if (!listed.length || other) return chantProject(name, "chant.workspace.json", other ? `, with a ${String(other.kind ?? "chant")} member` : "");
  const members: FolderMember[] = [];
  const notDrawn: string[] = [];
  const unread: string[] = [];
  for (const m of listed) {
    const mName = String(m.name ?? "");
    const dir = String(m.dir ?? "").replace(/^\.\/+/, "").replace(/\/+$/, "") || ".";
    if (m.kind === "choudoufu") {
      notDrawn.push(`choudoufu member ${mName} not drawn in this view`);
      continue;
    }
    if (dir.split("/").includes("..") || dir.startsWith("/") || !fs.existsSync(join(root, dir))) {
      unread.push(`member ${mName} (${dir}): not in the picked folder`);
      continue;
    }
    members.push({ name: mName, roots: { [mName]: { dir } }, moduleRoot: root, scanDir: dir });
  }
  return { members, notDrawn, unread };
}

/** Read the folder at `root` into the graph `/api/graph` answers for it. The module header says how. */
export async function readFolderGraphIn(host: FolderHost, root: string, opts: FolderGraphOptions = {}): Promise<FolderGraphAnswer> {
  const { fs, path: { basename, join } } = host;
  const name = basename(root);
  const config = CHANT_PROJECT_FILES.find((f) => f !== "chant.workspace.json" && fs.existsSync(join(root, f)));
  if (config) return { ok: false, refusal: chantProject(name, config) };
  const declared = declaredMembers(host, root, name);
  if (declared && "code" in declared) return { ok: false, refusal: declared };

  // 1. The members and their roots. behold#1272: a root that carries a choudoufu estate is its own member on serve; not drawn here.
  const estateRoots: string[] = [];
  const scanOf = (dir: string): { scan: TerraformRootScan; engine: number } => {
    let engine = 0;
    const scan = scanTerraformRootsIn(host, join(root, dir), (r, found) => {
      const taken = estateRootsOfIn(host, r, found);
      engine += taken.size;
      estateRoots.push(...[...taken].map((t) => (dir === "." ? t : `${dir}/${t}`)));
      return taken;
    });
    return { scan, engine };
  };
  const loose = declared ? undefined : scanOf(".");
  const members: FolderMember[] = declared
    ? declared.members
    : [{ name: bareFolderMemberName(name), roots: Object.fromEntries([...loose!.scan.roots].sort((a, b) => (a.name < b.name ? -1 : 1)).map((r) => [r.name, { dir: r.dir }])), scanDir: "." }];
  const scans = declared ? members.map((m) => scanOf(m.scanDir)) : [loose!];
  const terragrunt = dirsHolding(host, root, "terragrunt.hcl");
  const notDrawn = [
    ...(terragrunt.length ? [`${terragrunt.length} Terragrunt unit${terragrunt.length === 1 ? "" : "s"} (${terragrunt.slice(0, 3).join(", ")}${terragrunt.length > 3 ? ", …" : ""}) not drawn in this view`] : []),
    ...(estateRoots.length ? [`${estateRoots.length} choudoufu estate root${estateRoots.length === 1 ? "" : "s"} (${estateRoots.slice(0, 3).join(", ")}${estateRoots.length > 3 ? ", …" : ""}) not drawn in this view`] : []),
    ...(declared?.notDrawn ?? []),
  ];
  if (!members.some((m) => Object.keys(m.roots).length)) {
    return {
      ok: false,
      refusal: {
        error: [noTerraformRootError(name), ...notDrawn.map((n) => `${n[0]!.toUpperCase()}${n.slice(1)}.`)].join(" "),
        code: "terraform-lexicon",
        remedy: "Pick the folder that holds the roots, or one root.",
      },
    };
  }

  // 2. The read `chant graph` makes for each member's config, then 3. the member's own steps.
  const detail = opts.detail;
  // A loose folder is read at 2 at least (src/terraform-member.ts `terraformReadDetail`); a declared member at the zoom asked, as chant's workspace read is.
  const readDetail = (declared ? (detail ?? 2) : Math.max(detail ?? 2, 2)) as 0 | 1 | 2 | 3;
  const warnings: string[] = [];
  const unparsedRoots: string[] = [];
  const stacks: { name: string; ir: GraphIR }[] = [];
  for (const m of members) {
    if (!Object.keys(m.roots).length) continue;
    const rendered = await readTerraformGraph({ fs, hcl2json: host.hcl2json, projectRoot: root, roots: m.roots, detail: readDetail, ...(m.moduleRoot ? { moduleRoot: m.moduleRoot } : {}) });
    warnings.push(...rendered.warnings);
    let member = rendered.ir as GraphIR;
    const unparsed = parseUnparsedRoots(rendered.warnings.join("\n"));
    unparsedRoots.push(...unparsed.map((u) => u.root));
    addUnparsedRootCards(member, unparsed, (r) => m.roots[r]?.dir);
    member = redactSensitiveSources(member);
    stacks.push({ name: m.name, ir: member });
  }

  // 4. The estate, and the passes over it.
  let ir = composeMembers(stacks);
  ir = addK8sDeclaredEdges(ir);
  ir = await deriveGraphEdges(ir, { lexicon: async (l) => (l === "terraform" ? TERRAFORM_EDGES : undefined) });
  ir = markOperatorHome(ir);
  const run = applyTerraformRender(ir, detail);
  const pass = terraformRenderNote(run, scans);

  // 5. The route's lenses, its note and its paint.
  const expanded = ir;
  const dangling = danglingNote(expanded);
  const shaped = shapeEstate(expanded, { collapse: opts.collapse === true, alike: opts.alike !== false });
  ir = drawCatalog(shaped.ir);
  const view = viewNote({ pass, sameZoom: unchangedZoomNote(zoomOf(detail), ["terraform"]), dangling, shaped: shaped.note });
  const unread = [...unreadModules(warnings), ...(declared?.unread ?? [])];
  const extra = [...(unread.length ? [`not read: ${unread.join(", ")}`] : []), ...notDrawn, NO_LINT_NOTE];
  const note = [view.note, ...extra].filter(Boolean).join(" · ");
  const noteShort = view.noteShort ? [view.noteShort, unread.length ? `${unread.length} module${unread.length === 1 ? "" : "s"} not read` : undefined, "no lint"].filter(Boolean).join(" · ") : undefined;
  const { svg } = renderGraph(ir, { boxes: "byStack", groupBadges: boxBadges(ir), attributes: detail === 3 });
  const legend = catalogLegend(ir);
  return {
    ok: true,
    graph: {
      ir,
      svg,
      meta: {
        projectDir: name,
        env: null,
        note,
        ...(noteShort && noteShort !== note ? { noteShort } : {}),
        tier: null,
        target: null,
        estate: stacks.length,
        ...(legend.length ? { catalogLegend: legend } : {}),
      },
    },
    notes: { unread, notDrawn, unparsed: unparsedRoots, lint: NO_LINT_NOTE },
    roots: scans.map((s) => s.scan),
  };
}

/** The `GET /api/project` answer for a picked folder: one terraform member, no environments, no targets, nothing that writes. */
export function folderProject(name: string): Record<string, unknown> {
  return { projectDir: name, recents: [], environments: [], lexicons: [], currentEnv: null, memberKinds: ["terraform"], targets: [], publicMode: true, folderPage: true };
}
