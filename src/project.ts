/**
 * Project autodetection (#17). behold reads the served project so the SPA can
 * offer pickers — chiefly the environment.
 *
 * Authoritative path: import the project's `chant.config.ts` and read the real
 * config object (behold runs under tsx, so `.ts` transpiles). That handles every
 * shape — `export default { … }`, `defineConfig(…)`, `satisfies ChantConfig`,
 * values built from constants. If the import can't run (odd deps, side effects),
 * fall back to a text parse of the literal fields it can (the two string arrays,
 * plus `sourceDir` — see below), then to empty (the SPA shows just `(source)`).
 *
 * `sourceDir`/`stacks` (#71): also read here, alongside `environments`/
 * `lexicons`, so `chant.ts`'s `graphPath()` can honor the project's declared
 * infra source dir instead of guessing a literal `src/` convention.
 *
 * The tier axis (#470): read from `buildParams` here too, so the tier picker
 * shows what chant knows the project varies on. `.behold.json`'s `tiers` is no
 * longer read.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isMemberKind, memberKindOf, memberKindSpec, registeredMemberKinds, type MemberKind } from "./member-kind.ts";
import { CONFIG_NAMES, infoSaysSomething, projectInfoOfText, readInfo, type ProjectInfo } from "./project-info.ts";
import { estateRootsIn } from "./terraform-member.ts";

export { readTierParam, type ProjectInfo, type StackInfo, type TierConfig } from "./project-info.ts";

/**
 * One declared estate member (#368): a directory relative to the root that
 * declares it, and what kind of member it is. `.behold.json` accepts a bare
 * string (`"app"`, which is `{ "dir": "app", "kind": "chant" }` — every file
 * written before kinds existed keeps meaning what it meant) or the object
 * form (`{ "dir": "estates/network", "kind": "choudoufu" }`). A kind behold
 * does not know is kept with the reason, like an executor designation it
 * cannot honour: dropping it would silently read a non-chant member as chant,
 * which is the failure kinds exist to end.
 */
export type MemberDecl = { dir: string; kind: MemberKind } | { dir: string; invalid: string };

/** What behold still reads from a project's `.behold.json`: the deprecated
 * `members` list, which `chant.workspace.json` replaces. `tiers` moved to
 * `chant.config.ts` `buildParams`, `approver`/`behaviour` to the per-user
 * settings (src/user-settings.ts) and `executor` to the member's environment
 * entries read through chant (src/executor.ts), all in #470. */
export interface BeholdConfig {
  /** Estate members (#236, #368): the member directories, relative to the
   * root that declares them, each with its kind. An estate root is not itself
   * a chant project — it's the directory you'd run `behold serve a b c` from —
   * so this is how a root says which projects compose it without behold
   * guessing. Absent when the file declares none (see `detectProjectShape`,
   * which then falls back to npm `workspaces`). */
  members?: MemberDecl[];
}

/** Parse one `members[]` entry; undefined for an entry that is not a member
 * declaration at all (a number, an object with no `dir`) — those are dropped
 * as they always were. A recognisable declaration with a bad kind is kept as
 * invalid, with the words `behold doctor` prints. */
function readMember(v: unknown): MemberDecl | undefined {
  if (typeof v === "string") return v ? { dir: v, kind: "chant" } : undefined;
  if (!v || typeof v !== "object") return undefined;
  const { dir, kind } = v as { dir?: unknown; kind?: unknown };
  if (typeof dir !== "string" || !dir) return undefined;
  if (kind === undefined) return { dir, kind: "chant" };
  const known = registeredMemberKinds();
  if (!isMemberKind(kind)) return { dir, invalid: `unknown member kind ${JSON.stringify(kind)} (kinds are: ${known.join(", ")})` };
  if (!memberKindSpec(kind)) return { dir, invalid: `member kind "${kind}" is declared, but this behold has no reader for it (kinds are: ${known.join(", ")})` };
  return { dir, kind };
}

const BEHOLD_CONFIG_NAME = ".behold.json";

/** The project's chant config file, or undefined when the directory has none —
 * the single "is this a chant project" test, shared by `detectProject`,
 * `detectProjectShape` and the CLI's startup warning so all three agree. */
export function chantConfigPath(projectDir: string): string | undefined {
  for (const name of CONFIG_NAMES) {
    const p = join(projectDir, name);
    if (existsSync(p)) return p;
  }
  return undefined;
}

/** Detect what the project offers. Async: it may import the project's config. */
export async function detectProject(projectDir: string): Promise<ProjectInfo> {
  const path = chantConfigPath(projectDir);
  if (!path) return { environments: [], lexicons: [] };

  // Authoritative: run the real config, or parse it when it is chant.config.json (behold#697).
  try {
    const cfg = path.endsWith(".json")
      ? (JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>)
      : (((m) => (m.default ?? m.config ?? m) as Record<string, unknown>)((await import(pathToFileURL(path).href)) as Record<string, unknown>));
    const info = readInfo(cfg);
    if (infoSaysSomething(info)) return info;
  } catch {
    // Import wouldn't run — fall through to a text parse.
  }

  const content = readFileSync(path, "utf8");
  return projectInfoOfText(content);
}

/** Read `.behold.json` from the project root: what is left of behold's own
 * project config (#70), its `members` list. No file,
 * unparseable JSON, or malformed blocks all degrade to `{}` rather than
 * throwing. Sync: a plain JSON read, no code to run. `tiers`, `approver` and
 * `behaviour` are not read here any more (#470, see {@link BeholdConfig}). */
export function loadBeholdConfig(projectDir: string): BeholdConfig {
  const path = join(projectDir, BEHOLD_CONFIG_NAME);
  if (!existsSync(path)) return {};
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const members = Array.isArray(raw.members) ? raw.members.map(readMember).filter((m): m is MemberDecl => !!m) : [];
    return {
      ...(members.length ? { members } : {}),
    };
  } catch {
    return {};
  }
}

/** Whether `.behold.json` still carries a `tiers` block, which behold no
 * longer reads (#470): `behold doctor` warns so the tier picker does not go
 * missing without a word. */
export function hasRetiredTiers(projectDir: string): boolean {
  try {
    const raw = JSON.parse(readFileSync(join(projectDir, BEHOLD_CONFIG_NAME), "utf8")) as Record<string, unknown>;
    return !!raw && typeof raw === "object" && raw.tiers !== undefined;
  } catch {
    return false;
  }
}

/** The `executor` block a `.behold.json` still carries, which behold no
 * longer reads (#470): the executor is declared on the member's
 * `chant.config.ts` environment entry and read through chant. Raw, so
 * `behold doctor` can print the declaration to move. Undefined when none. */
export function retiredExecutorBlock(projectDir: string): Record<string, unknown> | undefined {
  try {
    const raw = JSON.parse(readFileSync(join(projectDir, BEHOLD_CONFIG_NAME), "utf8")) as Record<string, unknown>;
    const x = raw?.executor;
    return x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length ? (x as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** What kind of thing a directory is, as far as behold is concerned (#236):
 *  - `project` — a chant project: it has a `chant.config.*`.
 *  - `estate`  — not itself a project, but it names member projects that are:
 *                `.behold.json`'s `members`, else npm `workspaces`. This is the
 *                `behold serve a b c` shape (#31) with the member list written
 *                down — `behold demo flux-estate` is one. Also a directory
 *                that IS a member of some non-chant kind (#387): a choudoufu
 *                estate is a bare directory with a sidecar in it, `behold
 *                serve <that dir>` already accepts one, and reporting it as
 *                an estate of one is what lets doctor run the kind's own
 *                line over it instead of "no chant.config.ts here".
 *  - `none`    — neither, which is #193's structured dead end. */
export type ProjectKind = "project" | "estate" | "none";

export interface ProjectShape {
  kind: ProjectKind;
  /** The `chant.config.*` path, for `kind: "project"`. */
  configFile?: string;
  /** Members relative to `dir`, for `kind: "estate"` — only those whose
   * kind's probe accepts them, in declared order, each with its kind (#368). */
  members?: { dir: string; kind: MemberKind }[];
  /** Where the member list came from, so a report never implies behold chose
   * it. `itself` is the one-member case above: nothing named it, the
   * directory's own kind probe claimed it (#387). */
  membersFrom?: "behold-config" | "workspaces" | "itself";
  /** Declared members behold cannot serve, with the reason (#368): a kind it
   * does not know, or a directory that fails its declared kind's probe. Set
   * only for `.behold.json` declarations — a workspaces entry that is not a
   * member was never a declaration, so it is skipped, not reported. Present
   * on a `none` shape too, so doctor can say why a root with only invalid
   * members is not an estate. */
  invalidMembers?: { dir: string; invalid: string }[];
  /** behold#1272: members added because the served directory is a terraform member whose roots carry an estate file or a `live` block; each is a choudoufu member of its own, relative dir. */
  estateRoots?: string[];
}

/** Read npm `workspaces` from a root package.json — the array form only (the
 * `{ packages: [...] }` object form too). Globs are not expanded: a member
 * entry has to name a directory, which is what an estate root writes. */
function readWorkspaces(projectDir: string): string[] {
  try {
    const raw = JSON.parse(readFileSync(join(projectDir, "package.json"), "utf8")) as {
      workspaces?: unknown;
    };
    const ws = Array.isArray(raw.workspaces) ? raw.workspaces : (raw.workspaces as { packages?: unknown })?.packages;
    return Array.isArray(ws) ? ws.filter((w): w is string => typeof w === "string") : [];
  } catch {
    return [];
  }
}

/** Classify a directory (#236's first doctor line, and the CLI's startup
 * warning): a chant project, an estate root naming member projects, or
 * neither. Sync and read-only — `existsSync` plus two JSON reads, no config
 * import (that's `detectProject`, which needs the members resolved first). */
export function detectProjectShape(projectDir: string): ProjectShape {
  const configFile = chantConfigPath(projectDir);
  if (configFile) return { kind: "project", configFile };
  const declared = loadBeholdConfig(projectDir).members;
  const from: ProjectShape["membersFrom"] = declared ? "behold-config" : "workspaces";
  const members: { dir: string; kind: MemberKind }[] = [];
  const invalid: { dir: string; invalid: string }[] = [];
  if (declared) {
    // A declaration is a claim behold checks: the named kind's own probe, and
    // nothing else, decides. Failing it is reported, not silently dropped —
    // a `.behold.json` that names a member is the one place "this directory
    // is an estate member" was written down.
    for (const m of declared) {
      if ("invalid" in m) {
        invalid.push(m);
        continue;
      }
      const spec = memberKindSpec(m.kind);
      if (!spec) {
        invalid.push({ dir: m.dir, invalid: `member kind "${m.kind}" has no reader in this behold` });
        continue;
      }
      if (spec.probe(join(projectDir, m.dir))) members.push(m);
      else invalid.push({ dir: m.dir, invalid: `declared as ${m.kind}, but ${m.dir} has no ${spec.expects}` });
    }
  } else {
    // npm workspaces name packages, not members; the ones some kind claims
    // are members, the rest (a tooling package) are simply not.
    for (const dir of readWorkspaces(projectDir)) {
      const kind = memberKindOf(join(projectDir, dir));
      if (kind) members.push({ dir, kind });
    }
  }
  const invalidMembers = invalid.length ? { invalidMembers: invalid } : {};
  if (members.length) return { kind: "estate", members, membersFrom: from, ...invalidMembers };
  // #387: nothing named a member, but the directory may BE one — a choudoufu
  // estate is a bare directory with `estate.chdf.hcl` (or a `live` block) in
  // it, and `behold serve <that dir>` has accepted one since #369
  // (`memberKindOf(dirs[0])`, src/server.ts). Only when no declaration failed:
  // a `.behold.json` that named members and got them all wrong is a report
  // about that, not a directory to re-probe.
  if (!invalid.length) {
    const own = memberKindOf(projectDir);
    if (own === "terraform") {
      const estateRoots = estateRootsIn(projectDir);
      if (estateRoots.length) return { kind: "estate", members: [{ dir: ".", kind: own }, ...estateRoots.map((dir) => ({ dir, kind: "choudoufu" as MemberKind }))], membersFrom: "itself", estateRoots };
    }
    if (own && own !== "chant") return { kind: "estate", members: [{ dir: ".", kind: own }], membersFrom: "itself" };
  }
  return { kind: "none", ...invalidMembers };
}
