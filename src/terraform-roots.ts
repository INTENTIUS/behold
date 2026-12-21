/**
 * behold#1319: the Terraform root probe on its own, with sync `node:fs`
 * reads and `node:path` only, so the folder page can run the same discovery
 * `behold serve` runs over a picked folder held in memory (the page aliases
 * both modules to a read-only map). src/terraform-member.ts re-exports all of
 * it; its header explains why roots are discovered and what counts as one.
 *
 * Nothing here writes, spawns or parses HCL: a regex per directory, as the
 * member kind probe contract asks (AGENTS.md, "Adding a member kind").
 */
import type { ReadOnlyFs } from "@intentius/chant-lexicon-terraform/browser";

/** The path operations the probe makes: `node:path`'s on a disk, chant's `posix-path` plus {@link posixBasename} in the page. */
export interface RootsPath {
  join(...paths: string[]): string;
  relative(from: string, to: string): string;
  resolve(...paths: string[]): string;
  basename(path: string): string;
  sep: string;
}

/** What the probe reads through: a read-only file system and the path operations. Src/terraform-roots-node.ts binds Node's; the folder page binds its snapshot's. */
export interface RootsHost {
  fs: ReadOnlyFs;
  path: RootsPath;
}

/** `basename` of a POSIX path. */
export function posixBasename(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

/** How far below the served directory a root may sit. water park's roots are
 * two levels down (`envs/prod`, `satellites/waterpark-runner`); three is one
 * more than the estate this was measured against needs, and it bounds the walk
 * on a repository that is mostly not Terraform. */
export const ROOT_SCAN_DEPTH = 3;

/** Directories the walk never enters: build output, installed packages, and
 * Terraform's own working directory (`.terraform` holds a copy of every module
 * it fetched, which would read as a tree of roots). Every dot directory is
 * skipped too. */
export const SKIP_DIRS: ReadonlySet<string> = new Set([".terraform", "node_modules", ".git", "dist", ".chant", "cdk.out"]);

/** Whether the walk skips a directory of this name. */
export function skipsDir(name: string): boolean {
  return SKIP_DIRS.has(name) || name.startsWith(".");
}

/** What a root states about itself: the providers it requires, its backend, or
 * a provider configuration. Line-anchored, like the choudoufu probe's `live {`
 * — a regex over the file, never a parse. */
const ROOT_BLOCK = /^(terraform\s*\{|provider\s+")/m;

/** Something to draw: #382's estate tier, in HCL. A directory of backend
 * fragments has none. */
const ESTATE_BLOCK = /^(resource|data|module)\s+"/m;

/** Terraform's standard module structure puts called modules here. */
const MODULES_SEGMENT = "modules";

/** One discovered root: the name it is keyed and boxed under, and its path
 * relative to the served directory (`.` when the served directory is itself a
 * root). */
export interface TerraformRoot {
  name: string;
  /** Relative to the estate, POSIX-separated. `.` for the estate itself. */
  dir: string;
  /** behold#571: a Terragrunt unit's own directory, when `dir` is the module
   * its source names (the directory chant reads its resources from). */
  unit?: string;
}

/** A directory holding `.tf` files that is not a root, and why — so a missing
 * root is visible rather than silently absent (#384). */
export interface TerraformSkip {
  dir: string;
  why: string;
}

export interface TerraformRootScan {
  roots: TerraformRoot[];
  skipped: TerraformSkip[];
}

/** Why this directory of `.tf` files is not a root, or undefined when it is. */
function notARoot(rel: string, sources: string[]): string | undefined {
  if (rel.split("/").slice(0, -1).includes(MODULES_SEGMENT)) return "called as a module, never applied on its own";
  if (!sources.some((s) => ROOT_BLOCK.test(s))) return "no `terraform` or `provider` block — a root states the providers it needs";
  if (!sources.some((s) => ESTATE_BLOCK.test(s))) return "no resource, data or module block — nothing to draw";
  return undefined;
}

/** A directory's own `*.tf` files, read whole. Unreadable files are not
 * evidence either way, exactly as `hasLiveBlock` treats them. */
function tfSources({ fs, path: { join } }: RootsHost, dir: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((f) => f.endsWith(".tf")).sort();
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of names) {
    try {
      out.push(fs.readFileSync(join(dir, name), "utf-8"));
    } catch {
      // unreadable: skip it
    }
  }
  return out;
}

/**
 * The roots under `estate`, and every other directory of `.tf` files with the
 * reason it is not one. Sync, read-only, no HCL parsed and no code run.
 *
 * Names are the root directory's own basename (`envs/prod` → `prod`), which is
 * what an operator calls it and what the box is titled. Two roots whose
 * basenames collide both take their full relative path with `/` → `-`, so a
 * name is never quietly given to one of them.
 *
 * `claimed` names the roots (relative, as found) that are read as another
 * member and are left out here: src/terraform-member.ts passes the roots that
 * carry a choudoufu estate (behold#1272).
 */
export function scanTerraformRootsIn(host: RootsHost, estate: string, claimed: (root: string, found: readonly string[]) => ReadonlySet<string> = () => new Set()): TerraformRootScan {
  const { fs, path: { basename, join, relative, resolve, sep } } = host;
  const root = resolve(estate);
  const found: { rel: string; skip?: string }[] = [];
  const walk = (dir: string, depth: number): void => {
    const rel = relative(root, dir).split(sep).join("/") || ".";
    const sources = tfSources(host, dir);
    if (sources.length) found.push({ rel, skip: notARoot(rel, sources) });
    let entries;
    try {
      entries = fs
        .readdirSync(dir)
        .sort()
        .map((name) => ({ name, isDirectory: () => fs.statSync(join(dir, name)).isDirectory() }));
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || skipsDir(e.name)) continue;
      if (depth >= ROOT_SCAN_DEPTH) {
        // behold#1272: not entered, and said so when it holds Terraform of its own (a module directory is never a root, so it is not named).
        const childRel = rel === "." ? e.name : `${rel}/${e.name}`;
        if (!childRel.split("/").includes(MODULES_SEGMENT) && tfSources(host, join(dir, e.name)).length) found.push({ rel: childRel, skip: `not entered: more than ${ROOT_SCAN_DEPTH} levels below the served directory; serve it by name to read it` });
        continue;
      }
      walk(join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);

  const candidates = found.filter((f) => !f.skip).map((f) => f.rel);
  const taken = claimed(root, candidates);
  const rootRels = candidates.filter((rel) => !taken.has(rel));
  const shortOf = (rel: string): string => (rel === "." ? basename(root) : rel.slice(rel.lastIndexOf("/") + 1));
  const counts = new Map<string, number>();
  for (const rel of rootRels) counts.set(shortOf(rel), (counts.get(shortOf(rel)) ?? 0) + 1);
  return {
    roots: rootRels.map((rel) => ({ name: counts.get(shortOf(rel))! > 1 ? rel.split("/").join("-") : shortOf(rel), dir: rel })),
    skipped: found.filter((f) => !!f.skip).map((f) => ({ dir: f.rel, why: f.skip! })),
  };
}

/** choudoufu's leading estate declaration (#387): a sidecar beside the root
 * `*.tf` files carrying `estate = "…"` and the record store. */
export const ESTATE_SIDECAR = "estate.chdf.hcl";

const LIVE_BLOCK = /^\s*live\s*\{/m;

/** Does `dir` look like a choudoufu estate: the `estate.chdf.hcl` sidecar in
 * the directory, or a root `*.tf` with a `live { … }` block. The sidecar half
 * is the file's presence, nothing read; the `live` half is a regex, not a
 * parse. src/choudoufu-member.ts says more. */
export function isChoudoufuEstateIn({ fs, path: { join } }: RootsHost, dir: string): boolean {
  if (fs.existsSync(join(dir, ESTATE_SIDECAR))) return true;
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((f) => f.endsWith(".tf"));
  } catch {
    return false;
  }
  for (const f of names) {
    try {
      if (LIVE_BLOCK.test(fs.readFileSync(join(dir, f), "utf-8"))) return true;
    } catch {
      // unreadable file: not evidence either way
    }
  }
  return false;
}

/** The found roots of `root` (relative) that carry a choudoufu estate, the served directory itself never among them. */
export function estateRootsOfIn(host: RootsHost, root: string, found: readonly string[]): Set<string> {
  return new Set(found.filter((rel) => rel !== "." && isChoudoufuEstateIn(host, host.path.join(root, rel))));
}

/**
 * What discovery found, as one clause for the graph's note — the roots drawn
 * and the directories that hold `.tf` and are not roots, the way
 * `terraformElisionNote` says what a zoom left out. At most three skips are
 * named; the rest are counted, because a note is a line and not a report.
 */
export function terraformRootsNote(scan: TerraformRootScan): string | undefined {
  if (!scan.roots.length) return undefined;
  const roots = `${scan.roots.length} root${scan.roots.length === 1 ? "" : "s"} — ${scan.roots.map((r) => r.name).join(", ")}`;
  if (!scan.skipped.length) return roots;
  const named = scan.skipped.slice(0, 3).map((s) => `${s.dir} (${s.why})`);
  const more = scan.skipped.length > 3 ? `, +${scan.skipped.length - 3} more` : "";
  return `${roots}; skipped ${named.join(", ")}${more}`;
}

/** The same scan as a chip (#393) — `5 roots · 2 skipped`. The statusbar note
 * sits in a 260px panel and the sentence above is ~60 words of it, repeated at
 * every zoom; the full text stays on the strip's tooltip and in the Model tab,
 * and this is what the strip itself carries. */
export function terraformRootsNoteShort(scan: TerraformRootScan): string | undefined {
  if (!scan.roots.length) return undefined;
  const roots = `${scan.roots.length} root${scan.roots.length === 1 ? "" : "s"}`;
  return scan.skipped.length ? `${roots} · ${scan.skipped.length} skipped` : roots;
}

/** `2 roots read through the engine, 1 from files alone`: what a served repository's note says of its estate roots. */
export function estateRootsNote(engine: number, files: number): string {
  return `${engine} root${engine === 1 ? "" : "s"} read through the engine, ${files} from files alone`;
}

/** The sentence a folder with no Terraform root gets, on serve and in the folder page. */
export function noTerraformRootError(dir: string): string {
  return `${dir} holds no Terraform root — no directory under it declares a \`terraform\` or \`provider\` block beside a resource, data or module block.`;
}

/** The name grammar chant's declaration gives a workspace and its members. */
export const WORKSPACE_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A declaration name: lowercase letters, digits and hyphens, starting with one of the first two, 40 at most. */
export function declarationName(raw: string): string {
  const folded = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return folded || "member";
}

/**
 * behold#927: the name a bare Terraform folder served alone is drawn under.
 * It is also the member of the scratch workspace it is searched at (#925),
 * so it has to be one chant's declaration accepts. A folder name that already
 * is one is kept as it is, so its ids and saved links do not move; any other
 * is folded once by {@link declarationName} (`MyInfra` -> `myinfra`,
 * `terraform_ec2` -> `terraform-ec2`, cut to 40).
 */
export function bareFolderMemberName(folder: string): string {
  return WORKSPACE_NAME.test(folder) ? folder : declarationName(folder);
}
