/**
 * behold#1270: what `behold index aws` takes from the repository it is run in,
 * and what `behold doctor` says about the packages a real account needs.
 *
 * Types. With no `--types`, chant lists a fixed default set. A repository's
 * own declared types are the better question, so each `resource "aws_*"` the
 * Terraform roots declare is mapped to the type chant lists for it, through the
 * table chant keeps for carving (`awsCarveType`, one `aws_*` type to one
 * CloudFormation type). A declared type with no entry there has no listed
 * counterpart: it is named in a note and reads as not observed.
 *
 * Regions. The literal `region = "..."` of each `provider "aws"` block, and
 * a `region = var.<name>` resolved to the value the root gives that variable:
 * its terraform.tfvars or *.auto.tfvars, else its default. Any other
 * expression is not guessed at.
 *
 * Modules. A root's resources are often declared in the modules it calls, so
 * the `.tf` files of every module a root reaches are read too: a call whose
 * `source` is a local path (`./x`, `../x`), followed from module to module,
 * and every module `init` installed (`.terraform/modules/modules.json`).
 *
 * All of it is read with a regex over the `.tf` files, as the terraform
 * member's root scan is: no HCL is parsed and no code runs. Flags still win.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { awsCarveType } from "@intentius/chant/terraform/aws-resources";
import { discoverTerraformRoots, resolvedVersion } from "./terraform-member.ts";

/** chant's optional credential peer: the provider chain behind a profile or SSO. */
export const CREDENTIAL_PEER = "@aws-sdk/credential-providers";
export const AWS_LEXICON_PEER = "@intentius/chant-lexicon-aws";

/** What the repository declares for an AWS listing. */
export interface DeclaredAws {
  /** The directory read, absolute. */
  dir: string;
  /** Listed types the declared resources map to, in first-declared order. */
  types: string[];
  /** Declared `aws_*` types with no listed counterpart. */
  unmapped: string[];
  /** Literal provider regions, first-declared order. */
  regions: string[];
  /** Roots read, relative to `dir`. */
  roots: string[];
}

export function tfFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".tf")).sort().map((f) => join(dir, f));
  } catch {
    return [];
  }
}

/** The text of the `{ ... }` body starting at `open` (the index of its `{`), strings skipped. */
function blockBody(src: string, open: number): string {
  let depth = 0;
  let inString = false;
  for (let i = open; i < src.length; i++) {
    const c = src[i]!;
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return src.slice(open + 1, i);
  }
  return src.slice(open + 1);
}

/** Literal `region` of every `provider "aws"` block in `src`. */
export function providerRegions(src: string): string[] {
  const out: string[] = [];
  const re = /^\s*provider\s+"aws"\s*\{/gm;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const body = blockBody(src, m.index + m[0].length - 1);
    // Only the block's own attributes: a nested block (assume_role, default_tags) is blanked first.
    let flat = "";
    let depth = 0;
    for (const ch of body) {
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (depth === 0) flat += ch;
    }
    const r = /^\s*region\s*=\s*"([^"$%{}\s]+)"/m.exec(flat);
    if (r) out.push(r[1]!);
  }
  return out;
}

/** The variable names `provider "aws"` blocks in `src` take their region from (`region = var.<name>`). */
export function providerRegionVars(src: string): string[] {
  const out: string[] = [];
  const re = /^\s*provider\s+"aws"\s*\{/gm;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const body = blockBody(src, m.index + m[0].length - 1);
    let flat = "";
    let depth = 0;
    for (const ch of body) {
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (depth === 0) flat += ch;
    }
    const r = /^\s*region\s*=\s*var\.([A-Za-z_][A-Za-z0-9_-]*)\s*$/m.exec(flat);
    if (r) out.push(r[1]!);
  }
  return out;
}

/**
 * The value a root gives variable `name`, when it is a literal string: the
 * root's terraform.tfvars and *.auto.tfvars (later files win, as terraform
 * reads them), else the variable's default. `extra` holds values typed in the
 * guide, which win over both.
 */
export function rootVariableValue(rootDir: string, name: string, extra: Readonly<Record<string, string>> = {}): string | undefined {
  if (typeof extra[name] === "string" && extra[name]) return extra[name];
  const esc = name.replace(/[-]/g, "\\-");
  let files: string[] = [];
  try {
    files = readdirSync(rootDir).filter((f) => f === "terraform.tfvars" || f.endsWith(".auto.tfvars")).sort((a, b) => (a === "terraform.tfvars" ? -1 : b === "terraform.tfvars" ? 1 : a.localeCompare(b)));
  } catch {
    files = [];
  }
  let found: string | undefined;
  for (const f of files) {
    try {
      const m = new RegExp(`^\\s*${esc}\\s*=\\s*"([^"$%{}]*)"`, "m").exec(readFileSync(join(rootDir, f), "utf8"));
      if (m) found = m[1]!;
    } catch {
      // next file
    }
  }
  if (found !== undefined) return found;
  for (const file of tfFiles(rootDir)) {
    let src: string;
    try {
      src = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const re = new RegExp(`^\\s*variable\\s+"${esc}"\\s*\\{`, "m");
    const m = re.exec(src);
    if (!m) continue;
    const d = /^\s*default\s*=\s*"([^"$%{}]*)"/m.exec(blockBody(src, m.index + m[0].length - 1));
    return d ? d[1]! : undefined;
  }
  return undefined;
}

/** The region the person's own AWS setup names: AWS_REGION, AWS_DEFAULT_REGION, else the profile's region in ~/.aws/config; "" when none does. */
export function callerRegion(env: Readonly<Record<string, string | undefined>> = process.env, home: string = homedir()): string {
  const r = env.AWS_REGION || env.AWS_DEFAULT_REGION;
  if (r) return r;
  const profile = env.AWS_PROFILE || "default";
  try {
    const text = readFileSync(env.AWS_CONFIG_FILE || join(home, ".aws", "config"), "utf8");
    const head = profile === "default" ? /^\[\s*default\s*\]\s*$/m : new RegExp(`^\\[\\s*profile\\s+${profile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\]\\s*$`, "m");
    const m = head.exec(text);
    if (!m) return "";
    const rest = text.slice(m.index + m[0].length);
    const section = rest.split(/^\[/m)[0] ?? "";
    return /^\s*region\s*=\s*(\S+)/m.exec(section)?.[1] ?? "";
  } catch {
    return "";
  }
}

/** `aws_*` resource types declared in `src`, in order. */
export function declaredAwsResourceTypes(src: string): string[] {
  const out: string[] = [];
  const re = /^\s*resource\s+"(aws_[A-Za-z0-9_]+)"\s+"/gm;
  for (let m = re.exec(src); m; m = re.exec(src)) out.push(m[1]!);
  return out;
}

/** Local `source` paths of the `module` blocks in `src`: `./x` and `../x`, as written. */
export function localModuleSources(src: string): string[] {
  const out: string[] = [];
  const re = /^\s*module\s+"[^"]+"\s*\{/gm;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const body = blockBody(src, m.index + m[0].length - 1);
    const s = /^\s*source\s*=\s*"(\.\.?\/[^"]*)"/m.exec(body);
    if (s) out.push(s[1]!);
  }
  return out;
}

/** The directories `init` installed modules into for the root at `rootDir`, from `.terraform/modules/modules.json`. */
export function installedModuleDirs(rootDir: string): string[] {
  try {
    const raw = JSON.parse(readFileSync(join(rootDir, ".terraform", "modules", "modules.json"), "utf8")) as { Modules?: { Key?: string; Dir?: string }[] };
    return (raw.Modules ?? []).filter((m) => m.Key && m.Dir).map((m) => resolve(rootDir, m.Dir!));
  } catch {
    return [];
  }
}

/**
 * The directories whose `.tf` files declare a root's resources: the root
 * itself, every local module source it reaches (followed from module to
 * module), and every module `init` installed for it. Absolute, root first.
 */
export function rootModuleDirs(rootDir: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const visit = (dir: string): void => {
    const abs = resolve(dir);
    if (seen.has(abs) || !existsSync(abs)) return;
    seen.add(abs);
    out.push(abs);
    for (const file of tfFiles(abs)) {
      let src: string;
      try {
        src = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const source of localModuleSources(src)) visit(join(abs, source));
    }
  };
  visit(rootDir);
  for (const dir of installedModuleDirs(rootDir)) visit(dir);
  return out;
}

/** The AWS types and regions the Terraform roots under `dir` declare, or undefined when `dir` holds no root. */
export function declaredAws(dir: string): DeclaredAws | undefined {
  const abs = resolve(dir);
  const scan = discoverTerraformRoots(abs);
  if (!scan.roots.length) return undefined;
  const types: string[] = [];
  const unmapped: string[] = [];
  const regions: string[] = [];
  const add = (xs: string[], x: string): void => {
    if (!xs.includes(x)) xs.push(x);
  };
  const read = new Set<string>();
  for (const root of scan.roots) {
    const files = rootModuleDirs(join(abs, root.dir)).flatMap((d) => tfFiles(d)).filter((f) => !read.has(f));
    for (const file of files) {
      read.add(file);
      let src: string;
      try {
        src = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const t of declaredAwsResourceTypes(src)) {
        const native = awsCarveType(t)?.nativeType;
        if (native) add(types, native);
        else add(unmapped, t);
      }
      for (const r of providerRegions(src)) add(regions, r);
      for (const v of providerRegionVars(src)) {
        const r = rootVariableValue(join(abs, root.dir), v);
        if (r && /^[a-z]{2}(?:-[a-z]+)+-\d$/.test(r)) add(regions, r);
      }
    }
  }
  return { dir: abs, types, unmapped, regions, roots: scan.roots.map((r) => r.dir) };
}

const TYPE_FLAGS = ["--types"];
const REGION_FLAGS = ["--regions", "--locations", "--namespaces"];
const DIR_FLAG = "--dir";

function hasFlag(argv: readonly string[], flags: readonly string[]): boolean {
  return argv.some((a) => flags.some((f) => a === f || a.startsWith(`${f}=`)));
}

/** `--dir <path>` (or `--dir=<path>`), and argv without it: chant does not know the flag. */
export function takeDirFlag(argv: readonly string[]): { dir?: string; argv: string[] } {
  const rest: string[] = [];
  let dir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === DIR_FLAG) {
      dir = argv[++i];
    } else if (a.startsWith(`${DIR_FLAG}=`)) {
      dir = a.slice(DIR_FLAG.length + 1);
    } else rest.push(a);
  }
  return { ...(dir !== undefined ? { dir } : {}), argv: rest };
}

export interface AppliedDefaults {
  argv: string[];
  /** Lines for stderr: what was taken from the repository, and what has no listed counterpart. */
  notes: string[];
  /** The declaration read, when there was one. */
  declared?: DeclaredAws;
  /** The listed types the repository maps to (the default `--types`), even when a flag overrode them. */
  defaultedTypes?: string[];
  defaultedRegions?: string[];
  /** Declared types with no listed counterpart and why, for chant's `declaredUnlisted` (written into the version's coverage). */
  declaredUnlisted?: { type: string; reason: string }[];
}

/** The reason recorded in the version's coverage for a declared type behold maps to no listed type. */
export const NO_LISTED_COUNTERPART = "no listed type in behold's AWS map covers it";

/**
 * `behold index aws` with `--types` and `--regions` filled from the repository.
 * `cwd` is read when no `--dir` names a directory. Other substrates, and a
 * directory with no Terraform root, pass through untouched.
 */
export function applyDeclaredDefaults(argvIn: readonly string[], cwd: string): AppliedDefaults {
  const { dir, argv } = takeDirFlag(argvIn);
  const substrate = argv.find((a) => !a.startsWith("-"));
  if (substrate !== "aws") return { argv, notes: [] };
  const target = resolve(cwd, dir ?? ".");
  const declared = declaredAws(target);
  if (!declared) {
    return { argv, notes: dir !== undefined ? [`behold index: no Terraform root under ${target}; the default types and regions apply.`] : [] };
  }
  const notes: string[] = [];
  const out = [...argv];
  const typesGiven = hasFlag(argv, TYPE_FLAGS);
  const regionsGiven = hasFlag(argv, REGION_FLAGS);
  if (!typesGiven && declared.types.length) {
    out.push("--types", declared.types.join(","));
    notes.push(`behold index: --types from the Terraform under ${target}: ${declared.types.join(",")}`);
  }
  if (!regionsGiven && declared.regions.length) {
    out.push("--regions", declared.regions.join(","));
    notes.push(`behold index: --regions from the provider blocks under ${target}: ${declared.regions.join(",")}`);
  }
  if (declared.unmapped.length) {
    notes.push(`behold index: no listed counterpart for ${declared.unmapped.join(", ")}; ${declared.unmapped.length === 1 ? "it reads" : "they read"} as not observed.`);
  }
  const declaredUnlisted = declared.unmapped.map((type) => ({ type, reason: NO_LISTED_COUNTERPART }));
  return { argv: out, notes, declared, ...(declaredUnlisted.length ? { declaredUnlisted } : {}), defaultedTypes: declared.types, defaultedRegions: declared.regions };
}

// ---------------------------------------------------------------------------
// Peers and credential source, for `behold doctor`. No call leaves the machine.
// ---------------------------------------------------------------------------

export interface PeerState {
  pkg: string;
  /** Version resolved beside behold, undefined when missing. */
  version?: string;
}

/** Where `behold index` would take AWS credentials from, said from the environment and the shared files without reading a secret or calling AWS. */
export function awsCredentialSource(env: Readonly<Record<string, string | undefined>> = process.env, home: string = homedir()): string {
  if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    return `AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY from the environment${env.AWS_SESSION_TOKEN ? " (with a session token)" : ""}`;
  }
  if (env.AWS_PROFILE) return `profile ${env.AWS_PROFILE} (AWS_PROFILE), through the provider chain`;
  if (env.AWS_WEB_IDENTITY_TOKEN_FILE) return "a web identity token (AWS_WEB_IDENTITY_TOKEN_FILE), through the provider chain";
  if (env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || env.AWS_CONTAINER_CREDENTIALS_FULL_URI) return "container credentials, through the provider chain";
  const files = ["credentials", "config"].filter((f) => existsSync(join(home, ".aws", f)));
  return files.length
    ? `the default provider chain (profile default, SSO or instance role); ~/.aws/${files.join(" and ~/.aws/")} present`
    : "the default provider chain (profile default, SSO or instance role); no ~/.aws/credentials or ~/.aws/config found";
}

export function indexPeers(from?: string): PeerState[] {
  return [CREDENTIAL_PEER, AWS_LEXICON_PEER].map((pkg) => {
    const version = from ? resolvedVersion(pkg, from) : resolvedVersion(pkg);
    return { pkg, ...(version !== undefined ? { version } : {}) };
  });
}
