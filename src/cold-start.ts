/**
 * behold#1273: what the cold-start stepper (web/cold-start-steps.js) reads
 * from the repository that no other route already answers. A cold start is a
 * repository of Terraform roots, live resources and no readable state, and the
 * stepper walks it from "open" to "every resource owned". The stepper runs no
 * command and writes no file: it shows lines to copy. This module is its read
 * side, and every read here is a read.
 *
 *  - The roots and how many resource blocks each declares, counted from the
 *    `.tf` files with the regex-depth read the rest of behold uses for Terraform
 *    (no HCL is parsed, no code runs), and the types and regions the listing
 *    should cover (`declaredAws`, behold#1270).
 *  - The declared instances and who owns each, from the graph pane's rows: the
 *    engine's nodes where choudoufu read a root (`engineOwnership`), chant's
 *    where it did not.
 *  - Each root's open platform needs, from `choudoufu live-check -json`'s
 *    hosted-platform section ({@link hostedFindings}). live-check reads no
 *    cloud and no state. It runs only when the caller asks (`?needs=1`).
 *
 * Routes, both a GET, neither acts:
 *
 *   GET /api/cold-start             the files' half; `?needs=1` adds each root's platform needs
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Context, Hono } from "hono";
import type { EngineRunner } from "./graph-db/sources.ts";
import type { LoadedRows } from "./graph-db/rows.ts";
import { callerRegion, declaredAws, tfFiles } from "./index-defaults.ts";
import { TERRAGUCCI_CONFIG_NAMES } from "./terragucci-repo.ts";
import { discoverTerraformRoots } from "./terraform-member.ts";
import { folderFamilies, folderProviders, type Family } from "./cold-start-providers.ts";

export interface ColdStartRoot {
  /** Relative to the project, `.` for the project itself. */
  dir: string;
  /** `resource` blocks in the root's own `.tf` files. */
  blocks: number;
  /** Of those, `aws_*`. */
  aws: number;
  /** The root's `terraform` block has a `cloud` block: its state lives on the hosted platform. */
  cloud: boolean;
  /** A `terraform.tfstate` sits in the root: there is state to read. */
  state: boolean;
}

/** One declared instance and what is known of its owner. */
export interface ColdStartNode {
  address: string;
  root: string;
  /** `engine` when choudoufu read the root, else `chant`. */
  source: "engine" | "chant";
  /** The engine's verdict (bound, unowned, pending, foreign) or chant's, or "". */
  ownership: string;
}

/** A hosted-platform finding, as live-check reports it. Only these fields are read. */
export interface HostedFinding {
  kind: string;
  file: string;
  line?: number;
  address?: string;
  message: string;
  replacement?: string;
}

export interface RootNeeds {
  root: string;
  findings: HostedFinding[];
  /** Why there are none to show: the command failed, or choudoufu is missing. */
  note?: string;
}

export interface ColdStartAnswer {
  dir: string;
  /** A default for the migration's name: the project directory's name. */
  name: string;
  roots: ColdStartRoot[];
  declared: { blocks: number; aws: number; types: string[]; unmapped: string[]; regions: string[]; /** The region the person's own AWS setup names, for a hint when the code names none. */ callerRegion: string };
  /** Whether a terragucci config sits in the project: `terragucci init` has run, or its file was written by hand. */
  terragucci: { configured: boolean; file?: string };
  /** Some root names the hosted platform as its state backend (a `cloud` block). */
  cloud: boolean;
  /** Some root has a state file next to it. */
  state: boolean;
  /**
   * Set when the page asked to read again (`?reread=1`): the estate roots
   * `terragucci init` wrote are expanded again and the engine binary is probed
   * again, so no restart is needed. `restart` is true only when init has run
   * and the engine still cannot be found by this serve (a binary outside the
   * PATH this process started with), which a restart is the one fix for.
   */
  engine?: { found: boolean; restart: boolean; added: string[] };
  nodes: ColdStartNode[];
  truncated: boolean;
  needs?: RootNeeds[];
  /**
   * Per root, the provider families its code uses (src/cold-start-providers.ts):
   * from its required_providers and provider blocks, by source address. A
   * family is a listing: an AWS account, a Kubernetes cluster, an Azure
   * subscription, a Google project. `other` names the providers no listing holds.
   */
  providers: RootProviders[];
}

export interface RootProviders {
  root: string;
  families: { family: Family; providers: string[] }[];
  other: { local: string; source: string }[];
}

/** Each root's provider families, read from its code. */
export function providersOf(dir: string, roots: readonly ColdStartRoot[]): RootProviders[] {
  return roots.map((r) => {
    const d = join(dir, r.dir);
    return { root: r.dir, families: folderFamilies(d).map((f) => ({ family: f.family, providers: f.providers })), other: folderProviders(d).filter((p) => !p.family).map((p) => ({ local: p.local, source: p.source })) };
  });
}

const RESOURCE = /^\s*resource\s+"([^"]+)"\s+"[^"]+"/gm;
const CLOUD_BLOCK = /^\s*cloud\s*\{/m;
/** The kind chant's terraform lexicon gives a `resource` block; variables, outputs, locals, data, module calls and the like are other kinds. */
const CHANT_RESOURCE_KIND = "Terraform::Resource";
/** Most nodes one answer lists. */
export const NODE_LIMIT = 5000;
/** Most roots `?needs=1` asks live-check about. */
export const NEEDS_ROOT_LIMIT = 40;

function countBlocks(dir: string): { blocks: number; aws: number; cloud: boolean; state: boolean } {
  let blocks = 0;
  let aws = 0;
  let cloud = false;
  for (const file of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    if (CLOUD_BLOCK.test(src)) cloud = true;
    for (let m = RESOURCE.exec(src); m; m = RESOURCE.exec(src)) {
      blocks++;
      if (m[1]!.startsWith("aws_")) aws++;
    }
  }
  return { blocks, aws, cloud, state: existsSync(join(dir, "terraform.tfstate")) };
}

/** The roots under `dir` and how many resource blocks each declares. */
export function rootsOf(dir: string): ColdStartRoot[] {
  const abs = resolve(dir);
  return discoverTerraformRoots(abs).roots.map((r) => ({ dir: r.dir, ...countBlocks(join(abs, r.dir)) }));
}

/** The declared instances in the pane's rows, each with its owner as the source that read it says. */
export function nodesOf(rows: Pick<LoadedRows, "resources">): ColdStartNode[] {
  const engine = rows.resources.filter((r) => r.source === "engine" && r.kind !== "" && (r.address || r.id));
  // chant's read carries every block of a root; only a `resource` block is an instance a marker can own.
  const chosen = engine.length ? engine : rows.resources.filter((r) => r.source === "chant" && r.lexicon === "terraform" && r.kind === CHANT_RESOURCE_KIND);
  return chosen.map((r) => {
    let root = ".";
    if (r.source === "engine") {
      const at = r.scopeKey.indexOf("@");
      if (at >= 0) root = r.scopeKey.slice(at + 1);
    } else {
      try {
        const a = JSON.parse(r.attrs || "{}") as { root?: unknown };
        if (typeof a.root === "string" && a.root) root = a.root;
      } catch {
        // No attrs: the project itself.
      }
    }
    return { address: r.address || r.id, root, source: r.source as "engine" | "chant", ownership: (r.source === "engine" ? r.engineOwnership : r.ownership) || "" };
  });
}

/**
 * The hosted-platform findings in one `choudoufu live-check -json` document.
 * This is the one place that knows the shape, because that section is being
 * built beside this code (choudoufu: `"hosted_service": {"host", "findings":
 * [{"kind", "file", "line", "address", "message", "replacement"}]}`, left out
 * when there is none). Read defensively: the findings may be the document
 * itself (an array), the section's `findings`, or under `hostedService` or
 * `hosted`; a finding without a message is dropped, any other field may be
 * missing, and a field it does not know is ignored.
 *
 * Only this section is read. The check runs before the folder's init, so
 * the engine has no provider schema then and may refuse types as
 * `unadmitted-type` under `refusals`; those rows rest on schemas, and no
 * question is built from them. Type admission is read from the dry run and
 * the match, which run after the init.
 */
export function hostedFindings(doc: unknown): HostedFinding[] {
  const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  let list: unknown = doc;
  if (isRec(doc)) {
    const section = doc.hosted_service ?? doc.hostedService ?? doc.hosted;
    list = isRec(section) ? section.findings : Array.isArray(section) ? section : doc.findings;
  }
  if (!Array.isArray(list)) return [];
  const out: HostedFinding[] = [];
  for (const f of list) {
    if (!isRec(f) || typeof f.message !== "string" || !f.message) continue;
    out.push({
      kind: typeof f.kind === "string" ? f.kind : "",
      file: typeof f.file === "string" ? f.file : "",
      ...(typeof f.line === "number" && Number.isFinite(f.line) ? { line: f.line } : {}),
      ...(typeof f.address === "string" && f.address ? { address: f.address } : {}),
      message: f.message,
      ...(typeof f.replacement === "string" && f.replacement ? { replacement: f.replacement } : {}),
    });
  }
  return out;
}

/**
 * Each root's platform needs: `choudoufu live-check -json .` in the root. It
 * exits non-zero when the configuration cannot move, with the document still
 * on stdout, so the exit code is not read as a failure. A choudoufu that is
 * missing, or that printed no JSON, is a note on the root and nothing else.
 */
export async function readNeeds(projectDir: string, roots: readonly ColdStartRoot[], run: EngineRunner): Promise<RootNeeds[]> {
  const out: RootNeeds[] = [];
  for (const r of roots.slice(0, NEEDS_ROOT_LIMIT)) {
    const cwd = join(resolve(projectDir), r.dir);
    try {
      const res = await run(["live-check", "-json", "."], cwd);
      let doc: unknown;
      try {
        doc = JSON.parse(res.stdout) as unknown;
      } catch {
        out.push({ root: r.dir, findings: [], note: res.code === 0 ? "live-check printed no JSON" : `live-check exited ${res.code}: ${res.stderr.trim().split("\n")[0] ?? ""}` });
        continue;
      }
      out.push({ root: r.dir, findings: hostedFindings(doc) });
    } catch (e) {
      out.push({ root: r.dir, findings: [], note: `choudoufu could not be run: ${(e as Error).message.split("\n")[0]}` });
    }
  }
  if (roots.length > NEEDS_ROOT_LIMIT) out.push({ root: "", findings: [], note: `${roots.length - NEEDS_ROOT_LIMIT} roots past the first ${NEEDS_ROOT_LIMIT} were not asked` });
  return out;
}

export interface ColdStartDeps {
  projectDir: () => string;
  /**
   * Called when the page asks to read again: expand the estate roots and probe
   * the engine binary anew. Absent in a test that does not need it.
   */
  reread?: () => { added: string[]; engine: boolean };
  /** The graph pane's rows. */
  rows: () => Promise<Pick<LoadedRows, "resources">>;
  choudoufu?: EngineRunner;
  public?: boolean;
}

export const COLD_START_ROUTES = [
  {
    method: "GET",
    path: "/api/cold-start",
    desc: "behold#1273: what the cold-start stepper reads from the repository: its Terraform roots with their resource-block counts, the types and regions it declares, whether terragucci is configured, the declared instances with their owners; ?needs=1 adds each root's platform needs from choudoufu live-check -json; ?reread=1 expands the estate roots and probes the engine binary again first. Read only",
  },
] as const;

/** The answer for `dir`, without the needs. */
export async function coldStartAnswer(dir: string, rows: ColdStartDeps["rows"], reread?: ColdStartDeps["reread"]): Promise<ColdStartAnswer> {
  const again = reread?.();
  const abs = resolve(dir);
  const roots = rootsOf(abs);
  const aws = declaredAws(abs);
  const config = TERRAGUCCI_CONFIG_NAMES.find((n) => existsSync(join(abs, n)));
  const all = nodesOf(await rows());
  return {
    dir: abs,
    name: basename(abs),
    roots,
    declared: {
      blocks: roots.reduce((n, r) => n + r.blocks, 0),
      aws: roots.reduce((n, r) => n + r.aws, 0),
      types: aws?.types ?? [],
      unmapped: aws?.unmapped ?? [],
      regions: aws?.regions ?? [],
      callerRegion: callerRegion(),
    },
    terragucci: { configured: !!config, ...(config ? { file: config } : {}) },
    cloud: roots.some((r) => r.cloud),
    state: roots.some((r) => r.state),
    ...(again ? { engine: { found: again.engine, restart: !!config && !again.engine, added: again.added } } : {}),
    nodes: all.slice(0, NODE_LIMIT),
    truncated: all.length > NODE_LIMIT,
    providers: providersOf(abs, roots),
  };
}

/** Mount the route. A public serve refuses it: the rows hold cloud ids. */
export function mountColdStart(app: Hono, deps: ColdStartDeps): void {
  app.get("/api/cold-start", async (c: Context) => {
    if (deps.public) return c.json({ error: "a public view shows the declared source only, and the cold-start stepper reads the listing", code: "public", remedy: "Serve without --public to use the cold-start stepper." }, 403);
    const answer = await coldStartAnswer(deps.projectDir(), deps.rows, c.req.query("reread") === "1" ? deps.reread : undefined);
    if (c.req.query("needs") === "1") {
      answer.needs = deps.choudoufu ? await readNeeds(deps.projectDir(), answer.roots, deps.choudoufu) : answer.roots.map((r) => ({ root: r.dir, findings: [], note: "choudoufu is not available to this serve" }));
    }
    return c.json(answer, 200, { "cache-control": "no-store" });
  });
}
