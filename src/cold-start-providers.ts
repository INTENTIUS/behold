/**
 * Which provider families a folder's code uses, and the scope each is listed
 * and paired in.
 *
 * A family is the kind of listing that holds a provider's objects: one AWS
 * account, one Kubernetes cluster, one Azure subscription, one Google
 * project. A folder's families come from its provider source addresses
 * (required_providers, else the implied `hashicorp/<name>`), never from a
 * resource type: {@link FAMILY_OF_SOURCE} is the one table, by address.
 *
 * Each family's scope comes from the folder's provider blocks first, then the
 * person's own setup, and behold says which:
 *
 *   aws         the account the credentials are for, the regions the code names (the existing path)
 *   kubernetes  config_path (default KUBE_CONFIG_PATH, KUBECONFIG, ~/.kube/config) and
 *               config_context (default: that kubeconfig's current context); the scope id
 *               is the kubeconfig's name for the context's cluster, as `behold index
 *               kubernetes` names it with no --cluster
 *   azure       subscription_id, else ARM_SUBSCRIPTION_ID
 *   gcp         project, else GOOGLE_PROJECT, GOOGLE_CLOUD_PROJECT, CLOUDSDK_CORE_PROJECT
 *   cloudflare  the account_id its resources name ({@link ACCOUNT_SCOPED}), else CLOUDFLARE_ACCOUNT_ID
 *
 * A scope behold cannot settle (a value only a plan knows, a kubeconfig user
 * that signs in through a command, a token it cannot get) is a stop that says
 * what to run or pass. Nothing here reads a cloud; the kubeconfig is read as a
 * file.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { parseYAML } from "@intentius/chant/yaml";
import { closingBrace, requiredProviders } from "./cold-start-backend.ts";
import { localModuleSources, rootVariableValue, tfFiles } from "./index-defaults.ts";

export type Family = "aws" | "kubernetes" | "azure" | "gcp" | "cloudflare";

/** The families a lister exists for, in the order a folder's are listed and paired. */
export const FAMILIES: readonly Family[] = Object.freeze(["aws", "kubernetes", "azure", "gcp", "cloudflare"]);

/** A provider source address (no registry host) to the family whose listing holds its objects. */
export const FAMILY_OF_SOURCE: Readonly<Record<string, Family>> = Object.freeze({
  "hashicorp/aws": "aws",
  "hashicorp/kubernetes": "kubernetes",
  "hashicorp/azurerm": "azure",
  "hashicorp/google": "gcp",
  "hashicorp/google-beta": "gcp",
  "cloudflare/cloudflare": "cloudflare",
});

/** What a family's listing is called, and its scope, in the guide's words. */
export const FAMILY_WORDS: Readonly<Record<Family, { name: string; scope: string; place: string }>> = Object.freeze({
  aws: { name: "AWS", scope: "account", place: "region" },
  kubernetes: { name: "Kubernetes", scope: "cluster", place: "namespace" },
  azure: { name: "Azure", scope: "subscription", place: "location" },
  gcp: { name: "Google Cloud", scope: "project", place: "location" },
  cloudflare: { name: "Cloudflare", scope: "account", place: "zone" },
});

/** The environment variables that hold a family's listing token: one set is a sign-in. */
export const FAMILY_TOKENS: Readonly<Partial<Record<Family, readonly string[]>>> = Object.freeze({
  azure: ["BEHOLD_AZURE_TOKEN", "CHANT_AZURE_TOKEN"],
  gcp: ["BEHOLD_GCP_TOKEN", "CHANT_GCP_TOKEN"],
  cloudflare: ["CLOUDFLARE_API_TOKEN"],
});

/**
 * Families whose provider block names no scope: each resource names its
 * account in one argument, and the provider reads its token from one
 * variable, which is the listing's sign-in too.
 */
export const ACCOUNT_SCOPED: Readonly<Partial<Record<Family, { arg: string; env: readonly string[]; token: string }>>> = Object.freeze({
  cloudflare: { arg: "account_id", env: ["CLOUDFLARE_ACCOUNT_ID"], token: "CLOUDFLARE_API_TOKEN" },
});

/** The nouns the guide says an estate's cloud with: its one family's, else AWS's where AWS is among them, else the first family's. */
export function estateNouns(families: readonly Family[]): { scope: string; place: string; family: Family } {
  const f: Family = families.length === 1 ? families[0]! : families.includes("aws") || !families.length ? "aws" : families[0]!;
  // Several families: the neutral words the report says too, so terminal and report agree.
  return { ...(families.length > 1 ? reportNouns(families) : { scope: FAMILY_WORDS[f].scope, place: FAMILY_WORDS[f].place }), family: f };
}

/** The words a report says an estate's clouds with: one family's own, else neutral ones naming no cloud. */
export function reportNouns(families: readonly Family[]): { scope: string; place: string; name?: string } {
  if (families.length === 1) return { scope: FAMILY_WORDS[families[0]!].scope, place: FAMILY_WORDS[families[0]!].place, name: FAMILY_WORDS[families[0]!].name };
  return { scope: "cloud", place: "location" };
}

/**
 * What public text says of each family. `named` families appear in --help
 * and the docs: their sign-in line, their records schemes and their nouns.
 * The others keep working and go unnamed. Naming a family whose run passes
 * is this one change.
 */
export const PUBLIC_FAMILIES: Readonly<Record<Family, { named: boolean; signIn: string; records: string[] }>> = Object.freeze({
  aws: { named: true, signIn: "AWS: your credentials in this shell (a profile, or AWS_* variables).", records: ["s3://bucket[/prefix]"] },
  kubernetes: { named: true, signIn: "Kubernetes: the kubeconfig context the code names, else the current one. An EKS cluster the code reads: your AWS credentials.", records: [] },
  azure: { named: true, signIn: "Azure: your az login. behold asks az for a token and takes the subscription from az.", records: ["azblob://account/container[/prefix]?resource_group=<group>"] },
  gcp: { named: true, signIn: "Google Cloud: your gcloud login. behold asks gcloud for a fresh token for each run and takes the project from gcloud.", records: ["gs://bucket[/prefix]"] },
  cloudflare: { named: true, signIn: "Cloudflare: an API token in CLOUDFLARE_API_TOKEN. CLOUDFLARE_ACCOUNT_ID names the account when the code takes it from a variable.", records: [] },
});

/** The families public text names, in FAMILIES order. */
export const namedFamilies = (): Family[] => FAMILIES.filter((f) => PUBLIC_FAMILIES[f].named);

export const isFamily = (v: unknown): v is Family => typeof v === "string" && (FAMILIES as readonly string[]).includes(v);

/** The provider type names (a source's last part) whose objects a family's listing holds. */
export const providersOfFamily = (family: string): string[] => Object.entries(FAMILY_OF_SOURCE).filter(([, f]) => f === family).map(([src]) => src.split("/").pop()!);

/** A source address without its registry host, as `ns/type`. */
export function bareSource(source: string): string {
  const parts = source.split("/");
  return parts.length >= 3 ? parts.slice(-2).join("/") : source;
}

/** The family of a source address, or undefined for a provider no listing holds. */
export const familyOf = (source: string): Family | undefined => FAMILY_OF_SOURCE[bareSource(source).toLowerCase()];

/** One `provider` block: its alias and the literal text of its arguments, nested blocks' included. */
export interface ProviderConfig {
  alias: string;
  attrs: Record<string, string>;
  file: string;
}

/** One provider a folder uses: its local name, source and family, and its configurations. */
export interface ProviderUse {
  local: string;
  source: string;
  family?: Family;
  configs: ProviderConfig[];
}

/** A folder's families: each with the providers that belong to it and their configurations. */
export interface FolderFamily {
  family: Family;
  providers: string[];
  configs: ProviderConfig[];
}

function read(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** The directories whose code a folder runs: the folder and its local modules, followed from module to module. */
function codeDirs(dir: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const visit = (d: string) => {
    const abs = resolve(d);
    if (seen.has(abs) || !existsSync(abs)) return;
    seen.add(abs);
    out.push(abs);
    for (const f of tfFiles(abs)) for (const s of localModuleSources(read(f))) visit(join(abs, s));
  };
  visit(dir);
  return out;
}

/** The `provider "<name>"` blocks in `src`, with every `name = value` line in them, nested blocks included. */
function providerBlocks(src: string, file: string): { name: string; config: ProviderConfig }[] {
  const out: { name: string; config: ProviderConfig }[] = [];
  for (const m of src.matchAll(/^[ \t]*provider\s+"([^"]+)"\s*\{/gm)) {
    const open = m.index! + m[0].length - 1;
    const close = closingBrace(src, open);
    if (close < 0) continue;
    const attrs: Record<string, string> = {};
    for (const a of src.slice(open + 1, close).matchAll(/^[ \t]*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.+?)\s*$/gm)) {
      if (!(a[1]! in attrs)) attrs[a[1]!] = a[2]!.replace(/\s+#.*$|\s+\/\/.*$/, "");
    }
    out.push({ name: m[1]!, config: { alias: literal(attrs.alias ?? "") ?? "", attrs, file } });
  }
  return out;
}

/**
 * The providers a folder uses: those its required_providers name, those its
 * provider blocks configure, and those its resources and data sources imply
 * (the type's first word), in the folder and its local modules.
 */
export function folderProviders(dir: string): ProviderUse[] {
  const uses = new Map<string, ProviderUse>();
  const use = (local: string, source?: string): ProviderUse => {
    let u = uses.get(local);
    if (!u) uses.set(local, (u = { local, source: `hashicorp/${local}`, configs: [] }));
    if (source) u.source = bareSource(source);
    return u;
  };
  const dirs = codeDirs(dir);
  for (const d of dirs) for (const p of requiredProviders(d)) use(p.name, p.source);
  for (const d of dirs) {
    for (const f of tfFiles(d)) {
      const src = read(f);
      for (const b of providerBlocks(src, f)) if (d === resolve(dir)) use(b.name).configs.push(b.config);
      for (const m of src.matchAll(/^[ \t]*(?:resource|data)\s+"([A-Za-z0-9]+)_[^"]*"\s+"[^"]+"\s*\{/gm)) {
        const open = m.index! + m[0].length - 1;
        const close = closingBrace(src, open);
        const body = close > open ? src.slice(open + 1, close) : "";
        const named = /^[ \t]*provider\s*=\s*([A-Za-z0-9_-]+)/m.exec(body)?.[1];
        use(named ?? m[1]!);
      }
    }
  }
  for (const u of uses.values()) {
    const f = familyOf(u.source);
    if (f) u.family = f;
  }
  return [...uses.values()].filter((u) => u.local !== "terraform").sort((a, b) => a.local.localeCompare(b.local));
}

/** A folder's families, in {@link FAMILIES} order. */
export function folderFamilies(dir: string): FolderFamily[] {
  const by = new Map<Family, FolderFamily>();
  for (const u of folderProviders(dir)) {
    if (!u.family) continue;
    let f = by.get(u.family);
    if (!f) by.set(u.family, (f = { family: u.family, providers: [], configs: [] }));
    f.providers.push(u.local);
    f.configs.push(...u.configs);
  }
  return FAMILIES.filter((f) => by.has(f)).map((f) => by.get(f)!);
}

/** The families of every folder, together. An estate whose folders name none counts as AWS, as before. */
export function estateFamilies(dirs: readonly string[]): Family[] {
  const all = new Set<Family>();
  for (const d of dirs) for (const f of folderFamilies(d)) all.add(f.family);
  return all.size ? FAMILIES.filter((f) => all.has(f)) : ["aws"];
}

// ---------------------------------------------------------------------------
// Values in provider blocks.
// ---------------------------------------------------------------------------

/** A quoted literal's text, or undefined for anything else. */
export function literal(expr: string): string | undefined {
  const m = /^"((?:[^"\\$%]|\\.)*)"$/.exec(expr.trim());
  return m ? m[1]!.replace(/\\(.)/g, "$1") : undefined;
}

/** What a provider argument holds: a value, a variable with none yet, or an expression only a plan knows. */
/** A variable with no value; `via` names the other folder's output it is read through, and `at` that folder. */
export type ArgValue = { value: string; from: string; defaultOf?: string } | { variable: string; via?: string; at?: string } | { expression: string } | undefined;

/** Where an argument with no value comes from, in a person's words: `var.x`, or `platform's output x (var.x in platform)`. */
export const varWords = (v: { variable: string; via?: string; at?: string }): string => (v.via ? `${v.via} (var.${v.variable} in ${v.at})` : `var.${v.variable}`);

/**
 * An argument's value: a literal, or `var.<name>` from the values given (a
 * --var, a TF_VAR_ in the environment), the folder's tfvars or the variable's
 * default. Anything else is an expression behold does not evaluate.
 */
export function argValue(dir: string, expr: string | undefined, vars: Readonly<Record<string, string>>, env: NodeJS.ProcessEnv, upstream?: Upstream, depth = 0): ArgValue {
  if (expr === undefined) return undefined;
  const lit = literal(expr);
  if (lit !== undefined) return { value: lit, from: "your code" };
  const r = outputRead(expr);
  if (r && upstream && depth < 4) {
    // Another folder's output: the value that folder has published, else read in that folder, when its value is a literal or one of its variables.
    const name = r.output;
    const up = upstream(dir, r.read, r.kind);
    const published = up?.published?.[name];
    if (up && published !== undefined) return { value: published, from: `${up.label}'s published output ${name}` };
    const out = up ? outputExpression(up.dir, name) : undefined;
    const got = up && out !== undefined ? argValue(up.dir, out, vars, env, upstream, depth + 1) : undefined;
    if (got && !("expression" in got)) return "value" in got ? { value: got.value, from: `${up!.label}'s output ${name}` } : { variable: got.variable, via: `${up!.label}'s output ${name}`, at: got.at ?? up!.label };
  }
  // A local, or another resource's argument in the same folder: followed to its own expression.
  const loc = /^local\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(expr.trim())?.[1];
  const res = /^([a-z][a-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_-]*)\.([a-z_][a-z0-9_]*)$/.exec(expr.trim());
  const next = depth < 6 ? (loc ? localExpression(dir, loc) : res && res[1] !== "var" && res[1] !== "data" ? blockArg(dir, "resource", res[1]!, res[2]!, res[3]!) : undefined) : undefined;
  if (next !== undefined) {
    const got = argValue(dir, next, vars, env, upstream, depth + 1);
    if (got && !("expression" in got)) return got;
  }
  const v = /^var\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(expr.trim())?.[1];
  if (!v) return { expression: expr.trim() };
  const given = vars[v] ?? env[`TF_VAR_${v}`];
  if (given) return { value: given, from: `var.${v}` };
  const found = rootVariableValue(dir, v);
  return found ? { value: found, from: "your code", defaultOf: v } : { variable: v };
}

/** An expression that reads one output of another folder: the data source, its name, and the output. */
export function outputRead(expr: string): { kind: UpstreamKind; read: string; output: string } | undefined {
  const r =
    /^data\.(terraform_remote_state)\.([A-Za-z_][A-Za-z0-9_-]*)\.outputs(?:\.([A-Za-z_][A-Za-z0-9_-]*)|\[\s*"([^"]+)"\s*\])$/.exec(expr.trim()) ??
    /^data\.(terraform_estate_outputs)\.([A-Za-z_][A-Za-z0-9_-]*)\.values(?:\.([A-Za-z_][A-Za-z0-9_-]*)|\[\s*"([^"]+)"\s*\])$/.exec(expr.trim());
  return r ? { kind: r[1] as UpstreamKind, read: r[2]!, output: (r[3] ?? r[4])! } : undefined;
}

/** The data source a read of another folder's outputs goes through. */
export type UpstreamKind = "terraform_remote_state" | "terraform_estate_outputs";

/**
 * The folder a `data.terraform_remote_state.<name>` or
 * `data.terraform_estate_outputs.<name>` read in `dir` names, in this
 * repository, if it names one: with the plain values that folder has
 * published, once the engine read them back.
 */
export type Upstream = (dir: string, read: string, kind?: UpstreamKind) => { dir: string; label: string; published?: Readonly<Record<string, string>> } | undefined;

/** A `locals` entry's expression in a folder's own files. */
export function localExpression(dir: string, name: string): string | undefined {
  for (const f of tfFiles(resolve(dir))) {
    const src = read(f);
    for (const m of src.matchAll(/^[ \t]*locals\s*\{/gm)) {
      const open = m.index! + m[0].length - 1;
      const close = closingBrace(src, open);
      const v = close > open ? new RegExp(`^[ \\t]*${name}\\s*=\\s*(.+?)\\s*$`, "m").exec(src.slice(open + 1, close))?.[1] : undefined;
      if (v !== undefined) return v.replace(/\s+#.*$|\s+\/\/.*$/, "");
    }
  }
  return undefined;
}

/** One top-level argument's expression in a `resource` or `data` block of a folder. */
export function blockArg(dir: string, kind: "resource" | "data", type: string, name: string, arg: string): string | undefined {
  for (const f of tfFiles(resolve(dir))) {
    const src = read(f);
    for (const m of src.matchAll(new RegExp(`^[ \\t]*${kind}\\s+"${type}"\\s+"${name}"\\s*\\{`, "gm"))) {
      const open = m.index! + m[0].length - 1;
      const close = closingBrace(src, open);
      const v = close > open ? new RegExp(`^[ \\t]*${arg}\\s*=\\s*(.+?)\\s*$`, "m").exec(src.slice(open + 1, close))?.[1] : undefined;
      if (v !== undefined) return v.replace(/\s+#.*$|\s+\/\/.*$/, "");
    }
  }
  return undefined;
}

/** The kubeconfig path behold index reads an EKS cluster's connection from, built in memory: never a file. */
export const eksKubeconfig = (region: string, name: string): string => `eks://${region}/${name}`;

/** The value expression of `output "<name>"` in a folder's own files. */
export function outputExpression(dir: string, name: string): string | undefined {
  for (const f of tfFiles(resolve(dir))) {
    const src = read(f);
    for (const m of src.matchAll(/^[ \t]*output\s+"([^"]+)"\s*\{/gm)) {
      if (m[1] !== name) continue;
      const open = m.index! + m[0].length - 1;
      const close = closingBrace(src, open);
      const v = close > open ? /^[ \t]*value\s*=\s*(.+?)\s*$/m.exec(src.slice(open + 1, close))?.[1] : undefined;
      if (v !== undefined) return v.replace(/\s+#.*$|\s+\/\/.*$/, "");
    }
  }
  return undefined;
}

const tilde = (p: string, home: string) => (p === "~" ? home : p.startsWith("~/") ? join(home, p.slice(2)) : p);

// ---------------------------------------------------------------------------
// Scopes.
// ---------------------------------------------------------------------------

/** A family's scope in one folder, settled. */
export interface FamilyScope {
  family: Family;
  /** The scope id the listing is stored under and pairing reads: the account, cluster name, subscription or project. */
  scopeId: string;
  /** Kubernetes: the kubeconfig file and context the listing reads. */
  kubeconfig?: string;
  context?: string;
  /** The scope as said on the first screen: "Cluster kind-qfl (your kubeconfig)." */
  words: string;
}

/** A scope behold cannot settle: what to fix, and the lines that fix it. */
export interface ScopeStop {
  family: Family;
  dir: string;
  /** "usage" when a value is missing (a --var answers it), "fix" when a sign-in or a package is. */
  kind: "usage" | "fix";
  text: string[];
  lines?: string[];
}

export interface ScopeContext {
  env: NodeJS.ProcessEnv;
  home?: string;
  /** Values given for variables: --var, typed, or read back. */
  vars?: Readonly<Record<string, string>>;
  /** The folder a remote state read names, so a provider argument read from its output is read there. */
  upstream?: Upstream;
  /** Whether a package resolves beside chant (tests stand in). */
  hasPackage?: (name: string) => boolean;
  /** Whether a sign-in tool (az, gcloud) is on PATH: tests stand in. */
  hasTool?: (name: string) => boolean;
}

/** Whether `name` resolves where chant's lister loads its optional credential packages from. */
export function chantPeerInstalled(name: string): boolean {
  try {
    const req = createRequire(createRequire(import.meta.url).resolve("@intentius/chant"));
    req.resolve(name);
    return true;
  } catch {
    return false;
  }
}

type Rec = Record<string, unknown>;
const named = (list: unknown, name: string, field: string): Rec | undefined => {
  for (const e of Array.isArray(list) ? list : []) {
    const o = e as Rec;
    if (o && o.name === name) return (o[field] ?? {}) as Rec;
  }
  return undefined;
};

/** The kubeconfig a Kubernetes provider reads when its block names none. */
export function defaultKubeconfig(env: NodeJS.ProcessEnv, home: string): { path: string; from: string } {
  const own = (env.KUBE_CONFIG_PATH || env.KUBE_CONFIG_PATHS || "").split(delimiter).find(Boolean);
  if (own) return { path: resolve(tilde(own, home)), from: "KUBE_CONFIG_PATH" };
  const first = (env.KUBECONFIG ?? "").split(delimiter).find(Boolean);
  if (first) return { path: resolve(tilde(first, home)), from: "KUBECONFIG" };
  return { path: join(home, ".kube", "config"), from: "your kubeconfig" };
}

/** The contexts of a kubeconfig, and its current one. */
export interface KubeContexts {
  path: string;
  current: string;
  contexts: string[];
}

/**
 * For each kubernetes provider of a folder that names its context with
 * var.<name>, the contexts of the kubeconfig that provider reads (its
 * config_path, else KUBE_CONFIG_PATH): read, never written. A provider whose
 * kubeconfig is unknown before a plan, or unreadable, gives none.
 */
export function kubeContextsFor(dir: string, name: string, ctx: ScopeContext): KubeContexts[] {
  const home = ctx.home ?? homedir();
  const vars = ctx.vars ?? {};
  const out: KubeContexts[] = [];
  for (const f of folderFamilies(dir)) {
    if (f.family !== "kubernetes") continue;
    for (const cfg of f.configs) {
      const c = argValue(dir, cfg.attrs.config_context, vars, ctx.env, ctx.upstream);
      if (!c || !("variable" in c) || c.variable !== name) continue;
      // With no config_path the provider reads KUBE_CONFIG_PATH(S) only, as kubernetesScope says.
      if (cfg.attrs.config_path === undefined && !ctx.env.KUBE_CONFIG_PATH && !ctx.env.KUBE_CONFIG_PATHS) continue;
      const p = argValue(dir, cfg.attrs.config_path, vars, ctx.env, ctx.upstream);
      if (p && !("value" in p)) continue;
      const path = p && "value" in p ? resolve(dir, tilde(p.value, home)) : defaultKubeconfig(ctx.env, home).path;
      if (out.some((x) => x.path === path)) continue;
      let doc: Rec;
      try {
        doc = (parseYAML(readFileSync(path, "utf8")) ?? {}) as Rec;
      } catch {
        continue;
      }
      const contexts = (Array.isArray(doc.contexts) ? doc.contexts : []).map((e) => (e as Rec)?.name).filter((n): n is string => typeof n === "string" && n !== "");
      const cur = typeof doc["current-context"] === "string" ? (doc["current-context"] as string) : "";
      if (contexts.length) out.push({ path, current: contexts.includes(cur) ? cur : "", contexts });
    }
  }
  return out;
}

function kubernetesScope(dir: string, label: string, cfg: ProviderConfig | undefined, ctx: ScopeContext): FamilyScope | ScopeStop {
  const home = ctx.home ?? homedir();
  const vars = ctx.vars ?? {};
  const stop = (kind: ScopeStop["kind"], text: string[], lines?: string[]): ScopeStop => ({ family: "kubernetes", dir, kind, text, ...(lines ? { lines } : {}) });
  const attrs = cfg?.attrs ?? {};
  // The cluster's address from an EKS data source: behold reads it with a describe, and a token from aws eks get-token, in memory.
  const eks = attrs.host !== undefined ? /^data\.aws_eks_cluster\.([A-Za-z_][A-Za-z0-9_-]*)\.endpoint$/.exec(attrs.host.trim())?.[1] : undefined;
  if (eks) {
    const n = argValue(dir, blockArg(dir, "data", "aws_eks_cluster", eks, "name"), vars, ctx.env, ctx.upstream);
    const awsRegion = folderProviders(dir).find((u) => u.local === "aws")?.configs.find((c) => !c.alias)?.attrs.region;
    const r = argValue(dir, awsRegion, vars, ctx.env, ctx.upstream);
    const region = r && "value" in r ? r.value : ctx.env.AWS_REGION || ctx.env.AWS_DEFAULT_REGION || "";
    if (n && "variable" in n) return stop("usage", [`${label}: its kubernetes provider reaches EKS cluster data.aws_eks_cluster.${eks}, whose name is ${varWords(n)}, which has no value.`], [`--var ${n.variable}=<cluster name>`]);
    if (!n || !("value" in n) || !region) {
      return stop("fix", [`${label}: its kubernetes provider reaches the EKS cluster data.aws_eks_cluster.${eks}. behold cannot read its ${!region ? "region" : "name"} before the folder is planned.`, !region ? "Set region in the aws provider block, or AWS_REGION. Then run behold cold-start again." : "Set its name to a value, a variable, or another folder's output of one. Then run behold cold-start again."]);
    }
    return { family: "kubernetes", scopeId: n.value, kubeconfig: eksKubeconfig(region, n.value), context: n.value, words: `Cluster ${n.value} (EKS in ${region}, ${n.from}). behold reads its address and a token from your AWS sign-in for each listing, in memory.` };
  }
  if (attrs.host !== undefined && attrs.config_path === undefined) {
    return stop("fix", [`${label}: its kubernetes provider connects with host and credentials in its code. behold lists a cluster through a kubeconfig context.`, "Add config_path and config_context to the provider block, naming a context that reaches the same cluster. Then run behold cold-start again."]);
  }
  const p = argValue(dir, attrs.config_path, vars, ctx.env, ctx.upstream);
  // With no config_path the provider reads KUBE_CONFIG_PATH(S) only: never KUBECONFIG or ~/.kube/config.
  if (attrs.config_path === undefined && !ctx.env.KUBE_CONFIG_PATH && !ctx.env.KUBE_CONFIG_PATHS) {
    const like = defaultKubeconfig(ctx.env, home).path;
    return stop("usage", [`${label}: its kubernetes provider names no config_path, and KUBE_CONFIG_PATH is not set. The provider reads no other kubeconfig, so terraform could not reach the cluster.`, "Set KUBE_CONFIG_PATH in this shell to the kubeconfig that reaches it. Then run behold cold-start again."], [`export KUBE_CONFIG_PATH=${like}`]);
  }
  if (p && "variable" in p) return stop("usage", [`${label}: its kubernetes provider takes its kubeconfig from ${varWords(p)}, which has no value.`], [`--var ${p.variable}=<kubeconfig file>`]);
  if (p && "expression" in p) return stop("fix", [`${label}: its kubernetes provider takes its kubeconfig from ${p.expression}. behold cannot read that before the folder is planned.`, "Set config_path to a file or a variable. Then run behold cold-start again."]);
  // A path that is only a variable's default can be given another value with --var.
  const pathVar = p && "value" in p ? p.defaultOf : undefined;
  const file = p && "value" in p ? { path: resolve(dir, tilde(p.value, home)), from: p.from === "your code" ? "your code" : p.from } : defaultKubeconfig(ctx.env, home);
  const c = argValue(dir, attrs.config_context, vars, ctx.env, ctx.upstream);
  if (c && "variable" in c) return stop("usage", [`${label}: its kubernetes provider names its context with ${varWords(c)}, which has no value. behold lists no context the code does not name.`], [`--var ${c.variable}=<context>`]);
  if (c && "expression" in c) {
    // Another folder's output this repository holds: the folder waits until that folder has published it, and asks nothing of the code.
    const o = outputRead(c.expression);
    const up = o && ctx.upstream ? ctx.upstream(dir, o.read, o.kind) : undefined;
    if (o && up && !up.published) return stop("fix", [`${label}: its kubernetes provider names its context with ${up.label}'s output ${o.output}. behold reads it once ${up.label} has published it, and lists the cluster then.`]);
    return stop("fix", [`${label}: its kubernetes provider names its context with ${c.expression}. behold cannot read that before the folder is planned, and lists no context the code does not name.`, "Set config_context to a name or a variable. Then run behold cold-start again."]);
  }
  let doc: Rec;
  try {
    doc = (parseYAML(readFileSync(file.path, "utf8")) ?? {}) as Rec;
  } catch {
    if (pathVar) return stop("usage", [`${label}: there is no kubeconfig behold can read at ${file.path}, the default of var.${pathVar}.`, `Give var.${pathVar} the kubeconfig that reaches the cluster.`], [`--var ${pathVar}=<kubeconfig file>`]);
    return stop("fix", [`${label}: there is no kubeconfig behold can read at ${file.path}.`, "Sign in to the cluster so the kubeconfig holds its context, or set config_path to the file that does. Then run behold cold-start again."]);
  }
  const current = typeof doc["current-context"] === "string" ? (doc["current-context"] as string) : "";
  const context = c && "value" in c ? c.value : current;
  if (!context) return stop("fix", [`${label}: its kubernetes provider names no context, and the kubeconfig ${file.path} has no current context.`, "Set config_context in the provider block. Then run behold cold-start again."]);
  const kctx = named(doc.contexts, context, "context");
  if (!kctx && pathVar) return stop("usage", [`${label}: the kubeconfig ${file.path}, the default of var.${pathVar}, has no context ${context}.`, `Give var.${pathVar} the kubeconfig that holds ${context}.`], [`--var ${pathVar}=<kubeconfig file>`]);
  if (!kctx) return stop("fix", [`${label}: the kubeconfig ${file.path} has no context ${context}.`, `Sign in to the cluster so the kubeconfig holds ${context}, or name the context that reaches it. Then run behold cold-start again.`]);
  const cluster = String(kctx.cluster ?? "");
  const userName = String(kctx.user ?? "");
  if (!cluster || !named(doc.clusters, cluster, "cluster")) return stop("fix", [`${label}: the kubeconfig ${file.path} names no cluster for context ${context}.`]);
  const user = named(doc.users, userName, "user") ?? {};
  if (user["auth-provider"]) {
    return stop("fix", [
      `${label}: the kubeconfig user ${userName} of context ${context} signs in through an auth provider, which kubectl no longer runs.`,
      "Sign in to the cluster again so the kubeconfig holds a token or an exec command for it. Then run behold cold-start again.",
    ]);
  }
  const whose = c && "value" in c ? (c.from === "your code" ? "your code" : c.from) : `${file.from === "your code" ? "the kubeconfig's" : `${file.from}'s`} current context`;
  // An exec user (aws eks get-token, gke-gcloud-auth-plugin, kubelogin): behold runs it for each listing, as kubectl does.
  const exec = user.exec && typeof (user.exec as Rec).command === "string" ? String((user.exec as Rec).command) : "";
  return { family: "kubernetes", scopeId: cluster, kubeconfig: file.path, context, words: `Cluster ${cluster} (context ${context}, ${whose}).${exec ? ` behold runs ${exec} for a token for each listing, and keeps it in memory.` : ""}` };
}

function idScope(family: "azure" | "gcp", dir: string, label: string, cfg: ProviderConfig | undefined, ctx: ScopeContext): FamilyScope | ScopeStop {
  const vars = ctx.vars ?? {};
  const has = ctx.hasPackage ?? chantPeerInstalled;
  const stop = (kind: ScopeStop["kind"], text: string[], lines?: string[]): ScopeStop => ({ family, dir, kind, text, ...(lines ? { lines } : {}) });
  const arg = family === "azure" ? "subscription_id" : "project";
  const envNames = family === "azure" ? ["ARM_SUBSCRIPTION_ID"] : ["GOOGLE_PROJECT", "GOOGLE_CLOUD_PROJECT", "CLOUDSDK_CORE_PROJECT"];
  const what = FAMILY_WORDS[family].scope;
  const v = argValue(dir, cfg?.attrs[arg], vars, ctx.env, ctx.upstream);
  if (v && "variable" in v) return stop("usage", [`${label}: its ${family === "azure" ? "azurerm" : "google"} provider takes its ${what} from ${varWords(v)}, which has no value.`], [`--var ${v.variable}=<${what} id>`]);
  if (v && "expression" in v) return stop("fix", [`${label}: its provider takes its ${what} from ${v.expression}. behold cannot read that before the folder is planned.`, `Set ${arg} to an id or a variable, or set ${envNames[0]}. Then run behold cold-start again.`]);
  const fromEnv = envNames.find((n) => ctx.env[n]);
  const id = v && "value" in v ? v.value : fromEnv ? ctx.env[fromEnv]! : "";
  if (!id) return stop("usage", [`${label}: its code names no ${FAMILY_WORDS[family].name} ${what}, and ${envNames.join(" or ")} is not set.`], [`${envNames[0]}=<${what} id> behold cold-start .`]);
  const whose = v && "value" in v ? v.from : fromEnv!;
  // chant's lister takes a token behold passes, else the optional credential package beside it.
  const tokenVar = family === "azure" ? "BEHOLD_AZURE_TOKEN" : "BEHOLD_GCP_TOKEN";
  const chantVar = family === "azure" ? "CHANT_AZURE_TOKEN" : "CHANT_GCP_TOKEN";
  const pkg = family === "azure" ? "@azure/identity" : "google-auth-library";
  // With az or gcloud on PATH, behold asks it for a token itself when the listing runs.
  const tool = TOKEN_COMMANDS[family].tool;
  const hasTool = ctx.hasTool ?? ((n: string) => !!toolOnPath(n, ctx.env));
  if (!ctx.env[tokenVar] && !ctx.env[chantVar] && !has(pkg) && !hasTool(tool)) {
    const fetch = family === "azure" ? `export ${tokenVar}=$(az account get-access-token --subscription ${id} --resource https://management.azure.com --query accessToken -o tsv)` : `export ${tokenVar}=$(gcloud auth print-access-token)`;
    return stop("fix", [`${label}: listing ${FAMILY_WORDS[family].name} ${what} ${id} needs a token. behold cannot read the ${family === "azure" ? "az" : "gcloud"} login itself, and the package that would (${pkg}) is not installed beside it.`, `Run this in the terminal, then run behold cold-start again in the same shell. Or install ${pkg} beside behold.`], [fetch]);
  }
  return { family, scopeId: id, words: `${family === "azure" ? "Subscription" : "Project"} ${id} (${whose}).` };
}

/** How behold asks a family's own sign-in tool for a listing token. Data. */
export const TOKEN_COMMANDS: Readonly<Record<"azure" | "gcp", { tool: string; args: (scopeId: string) => string[]; variable: string; login: string }>> = Object.freeze({
  azure: { tool: "az", args: (id: string) => ["account", "get-access-token", "--subscription", id, "--resource", "https://management.azure.com", "--query", "accessToken", "-o", "tsv"], variable: "BEHOLD_AZURE_TOKEN", login: "az login" },
  gcp: { tool: "gcloud", args: () => ["auth", "print-access-token"], variable: "BEHOLD_GCP_TOKEN", login: "gcloud auth login" },
});

/** A tool's path on PATH, or undefined. The image's stand-in directory (BEHOLD_AWS_STANDIN) is passed over. */
export function toolOnPath(name: string, env: NodeJS.ProcessEnv): string | undefined {
  for (const d of (env.PATH ?? "").split(delimiter)) {
    if (!d || d === env.BEHOLD_AWS_STANDIN) continue;
    const p = join(d, name);
    try {
      if (statSync(p).isFile()) return p;
    } catch {
      // not here
    }
  }
  return undefined;
}

export type TokenRead = (cmd: string, args: string[], env: NodeJS.ProcessEnv) => { ok: boolean; out: string; err: string };
const readToken: TokenRead = (cmd, args, env) => {
  const r = spawnSync(cmd, args, { env, encoding: "utf8", shell: false, timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });
  return { ok: r.status === 0, out: String(r.stdout ?? ""), err: String(r.stderr ?? "") };
};

/**
 * The environment a listing child needs to sign in: the family's token from
 * its own tool, when none is set and the tool is on PATH. The token is kept
 * in memory and handed to the child only: never printed, never written. A
 * fresh one is asked for each listing, so an expired token is never reused.
 */
export function listingTokenEnv(family: string, scopeId: string, env: NodeJS.ProcessEnv, read: TokenRead = readToken): { env: NodeJS.ProcessEnv; why?: string } {
  if (family !== "azure" && family !== "gcp") return { env: {} };
  if ((FAMILY_TOKENS[family] ?? []).some((n) => env[n])) return { env: {} };
  const t = toolToken(family, scopeId, env, read);
  return "token" in t ? { env: { [TOKEN_COMMANDS[family].variable]: t.token } } : { env: {}, ...(t.why ? { why: t.why } : {}) };
}

/** A fresh token from a family's own sign-in tool on PATH, or why there is none ("" when the tool is not there). */
function toolToken(family: "azure" | "gcp", scopeId: string, env: NodeJS.ProcessEnv, read: TokenRead): { token: string } | { why: string } {
  const c = TOKEN_COMMANDS[family];
  const cmd = toolOnPath(c.tool, env);
  if (!cmd) return { why: "" };
  const r = read(cmd, c.args(scopeId), env);
  const token = r.out.trim();
  if (!r.ok || !token || /\s/.test(token)) return { why: `${c.tool} gave no token: ${(r.err.trim().split("\n").pop() ?? "").slice(0, 200).replace(/\.$/, "") || "it printed nothing"}. Sign in with ${c.login}, then run behold cold-start again.` };
  return { token };
}

/**
 * How a family's provider signs in under the engine and terraform when the
 * person's shell holds only the family's own login. `variable` is the
 * setting the provider reads a token from; behold sets it from the listing's
 * token source (the family's token variable, else its sign-in tool). `own`
 * are the settings a person signs the provider in with: any one set, and
 * behold adds nothing. `code` are the provider block arguments that sign it
 * in from the code: a folder whose block sets one gets nothing either.
 *
 * Families not here sign in with nothing behold adds: AWS from the shell's
 * credentials, Kubernetes from the kubeconfig (an exec user runs its own
 * command), Cloudflare from CLOUDFLARE_API_TOKEN, which its listing reads
 * too, and Azure from the az login, which the azurerm provider reads itself.
 * The azurerm provider takes no access token from a variable, so
 * BEHOLD_AZURE_TOKEN signs in the listing alone.
 */
export const PROVIDER_SIGN_IN: Readonly<Partial<Record<Family, { variable: string; own: readonly string[]; code: readonly string[]; tool: "gcp" }>>> = Object.freeze({
  gcp: { variable: "GOOGLE_OAUTH_ACCESS_TOKEN", own: ["GOOGLE_OAUTH_ACCESS_TOKEN", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CREDENTIALS", "GOOGLE_CLOUD_KEYFILE_JSON", "GCLOUD_KEYFILE_JSON"], code: ["credentials", "access_token"], tool: "gcp" },
});

/** The families of a folder whose provider behold signs in for its engine and terraform runs: each with the setting it would set. */
export function providerSignIns(dir: string, env: NodeJS.ProcessEnv): { family: Family; variable: string }[] {
  const out: { family: Family; variable: string }[] = [];
  for (const f of folderFamilies(dir)) {
    const p = PROVIDER_SIGN_IN[f.family];
    if (!p || p.own.some((n) => env[n])) continue;
    if (f.configs.some((c) => p.code.some((a) => a in c.attrs))) continue;
    out.push({ family: f.family, variable: p.variable });
  }
  return out;
}

/** The shell lines that sign a folder's providers in for a terraform or engine line the person runs: one per family behold signs in for. */
export function providerSignInLines(dir: string, env: NodeJS.ProcessEnv): { family: Family; variable: string; line: string }[] {
  return providerSignIns(dir, env).map(({ family, variable }) => {
    const c = TOKEN_COMMANDS[PROVIDER_SIGN_IN[family]!.tool];
    return { family, variable, line: `export ${variable}=$(${[c.tool, ...c.args("")].join(" ")})` };
  });
}

/**
 * The environment an engine or terraform run of a folder needs to sign in,
 * beside the person's own: for each family in {@link PROVIDER_SIGN_IN} the
 * folder uses, its provider's token variable, from the family's token
 * variable when set, else a fresh token from its sign-in tool. Asked for each
 * run (a token lasts about an hour), held in memory and handed to the child
 * only: never printed, written or part of a plan's answers.
 */
export function providerSignInEnv(dir: string, env: NodeJS.ProcessEnv, read: TokenRead = readToken): { env: NodeJS.ProcessEnv; why?: string } {
  const out: NodeJS.ProcessEnv = {};
  const why: string[] = [];
  for (const { family, variable } of providerSignIns(dir, env)) {
    const tool = PROVIDER_SIGN_IN[family]!.tool;
    const given = (FAMILY_TOKENS[family] ?? []).map((n) => env[n]).find((v): v is string => !!v);
    if (given) {
      out[variable] = given;
      continue;
    }
    const t = toolToken(tool, "", env, read);
    if ("token" in t) out[variable] = t.token;
    else if (t.why) why.push(t.why);
  }
  return { env: out, ...(why.length ? { why: why.join(" ") } : {}) };
}

/** The expressions a folder's own resources and data sources of these providers give `arg`, each once. */
function resourceArgs(dir: string, providers: readonly string[], arg: string): string[] {
  const out = new Set<string>();
  for (const f of tfFiles(resolve(dir))) {
    const src = read(f);
    for (const m of src.matchAll(/^[ \t]*(?:resource|data)\s+"([A-Za-z0-9]+)_[^"]*"\s+"[^"]+"\s*\{/gm)) {
      if (!providers.includes(m[1]!)) continue;
      const open = m.index! + m[0].length - 1;
      const close = closingBrace(src, open);
      if (close < open) continue;
      for (const a of src.slice(open + 1, close).matchAll(new RegExp(`^[ \\t]*${arg}\\s*=\\s*(.+?)\\s*$`, "gm"))) out.add(a[1]!.replace(/\s+#.*$|\s+\/\/.*$/, ""));
    }
  }
  return [...out];
}

/** An {@link ACCOUNT_SCOPED} family's accounts in one folder: each its resources name, else the environment's; and its token. */
function accountScopes(family: Family, dir: string, label: string, providers: readonly string[], ctx: ScopeContext): (FamilyScope | ScopeStop)[] {
  const how = ACCOUNT_SCOPED[family]!;
  const words = FAMILY_WORDS[family];
  const stop = (kind: ScopeStop["kind"], text: string[], lines?: string[]): ScopeStop => ({ family, dir, kind, text, ...(lines ? { lines } : {}) });
  const fromEnv = how.env.find((n) => ctx.env[n]);
  const found = new Map<string, string>();
  for (const expr of resourceArgs(dir, providers, how.arg)) {
    const v = argValue(dir, expr, ctx.vars ?? {}, ctx.env, ctx.upstream);
    if (v && "variable" in v) return [stop("usage", [`${label}: its ${words.name} resources take their ${words.scope} from ${varWords(v)}, which has no value.`], [`--var ${v.variable}=<${words.scope} id>`])];
    // A variable the shell's own setting gave (src/cold-start-cli.ts takeScopeVar): said with where it came from.
    const name = /^var\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(expr.trim())?.[1];
    const viaEnv = v && "value" in v && name && v.from === `var.${name}` && fromEnv && ctx.env[fromEnv] === v.value && ctx.env[`TF_VAR_${name}`] === undefined;
    if (v && "value" in v) found.set(v.value, viaEnv ? `var.${name}, from ${fromEnv} in this shell` : v.from);
    else if (v && !fromEnv) return [stop("fix", [`${label}: its ${words.name} resources take their ${words.scope} from ${v.expression}. behold cannot read that before the folder is planned.`, `Set ${how.env[0]}. Then run behold cold-start again.`])];
  }
  if (!found.size && fromEnv) found.set(ctx.env[fromEnv]!, fromEnv);
  if (!found.size) return [stop("usage", [`${label}: its code names no ${words.name} ${words.scope}, and ${how.env.join(" or ")} is not set.`], [`${how.env[0]}=<${words.scope} id> behold cold-start .`])];
  return [...found].map(([id, from]): FamilyScope | ScopeStop =>
    ctx.env[how.token]
      ? { family, scopeId: id, words: `${words.name} ${words.scope} ${id} (${from}).` }
      : stop("fix", [`${label}: listing ${words.name} ${words.scope} ${id} needs an API token in ${how.token}, the variable the provider reads too.`, "Set it in this shell, then run behold cold-start again in the same shell."], [`export ${how.token}=<API token>`]),
  );
}

/**
 * A folder's scopes for every family but AWS (whose account and regions keep
 * their own path), one per distinct scope, or the stop that says what is
 * missing. `label` names the folder in a stop.
 */
export function folderScopes(dir: string, label: string, ctx: ScopeContext): { scopes: FamilyScope[]; stops: ScopeStop[] } {
  const scopes: FamilyScope[] = [];
  const stops: ScopeStop[] = [];
  for (const f of folderFamilies(dir)) {
    if (f.family === "aws") continue;
    if (ACCOUNT_SCOPED[f.family]) {
      for (const s of accountScopes(f.family, dir, label, f.providers, ctx)) {
        if ("text" in s) {
          if (!stops.some((x) => x.text.join() === s.text.join())) stops.push(s);
        } else if (!scopes.some((x) => x.family === s.family && x.scopeId === s.scopeId)) scopes.push(s);
      }
      continue;
    }
    const configs = f.configs.length ? f.configs : [undefined];
    for (const cfg of configs) {
      const s = f.family === "kubernetes" ? kubernetesScope(dir, label, cfg, ctx) : idScope(f.family as "azure" | "gcp", dir, label, cfg, ctx);
      if ("text" in s) {
        if (!stops.some((x) => x.text.join() === s.text.join())) stops.push(s);
      } else if (!scopes.some((x) => x.family === s.family && x.scopeId === s.scopeId)) scopes.push(s);
    }
  }
  return { scopes, stops };
}

/** The `behold index` argv for a family's scope. AWS keeps its own (account and regions). */
export function familyListArgv(s: Pick<FamilyScope, "family" | "scopeId" | "kubeconfig" | "context">): string[] {
  switch (s.family) {
    case "kubernetes":
      return ["index", "kubernetes", "--kubeconfig", s.kubeconfig ?? "", "--context", s.context ?? ""];
    case "azure":
      return ["index", "azure", "--subscription", s.scopeId];
    case "gcp":
      return ["index", "gcp", "--project", s.scopeId];
    case "cloudflare":
      return ["index", "cloudflare", "--account", s.scopeId];
    default:
      return [];
  }
}

/** The engine's pairing flag for one listing: the family and the scope id it is stored under. */
export const indexScopeFlag = (s: Pick<FamilyScope, "family" | "scopeId">): string => `-index-scope=${s.family}/${s.scopeId}`;

// ---------------------------------------------------------------------------
// Whether the engine pairs other families' listings.
// ---------------------------------------------------------------------------

/** What behold says when the engine takes no -index-scope. */
export const ENGINE_AWS_ONLY = "This engine pairs only AWS listings.";

/** The engine's refusal of -index-scope, read from its output. */
export const lacksIndexScope = (text: string): boolean => /flag provided but not defined: -index-scope\b/.test(text);

const probed = new Map<string, boolean | undefined>();

/**
 * Whether the engine at `bin` takes `-index-scope`: its flag parser answers
 * before anything runs, naming the first flag it does not know. Undefined
 * when the answer names neither (the run then says). Kept per binary and its
 * modification time.
 */
export function engineTakesIndexScope(bin: string, pre: readonly string[] = [], env: NodeJS.ProcessEnv = process.env): boolean | undefined {
  let key = bin;
  try {
    key = `${bin}\0${statSync(bin).mtimeMs}`;
  } catch {
    // not a file: ask anyway
  }
  if (probed.has(key)) return probed.get(key);
  // The flag parser answers before the engine reads anything, so any directory will do.
  const r = spawnSync(bin, [...pre, "live-import", "-index-scope=aws/000000000000", "-behold-probe-no-such-flag"], { cwd: tmpdir(), env, encoding: "utf8", shell: false, timeout: 20_000 });
  const text = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const answer = lacksIndexScope(text) ? false : /-behold-probe-no-such-flag/.test(text) ? true : undefined;
  probed.set(key, answer);
  return answer;
}

// ---------------------------------------------------------------------------
// A folder with several families: one pairing per listing, put together.
// ---------------------------------------------------------------------------

type Line = { address?: unknown };
const addressOf = (x: unknown): string => (x && typeof x === "object" && typeof (x as Line).address === "string" ? ((x as Line).address as string) : "");

/**
 * Two pairing reports of one folder, against two listings, as one. An address
 * either listing paired is paired, and leaves every other group (unmatched,
 * ambiguous, not listed, outside the listing); the rest of each group is
 * kept once per address. The first report's other fields stand; counts follow
 * the groups.
 */
export function mergePairingReports(a: unknown, b: unknown): unknown {
  if (!a || typeof a !== "object") return b;
  if (!b || typeof b !== "object") return a;
  const A = a as Record<string, unknown>;
  const B = b as Record<string, unknown>;
  const arr = (r: Record<string, unknown>, k: string): unknown[] => (Array.isArray(r[k]) ? (r[k] as unknown[]) : []);
  const paired = new Set([...arr(A, "paired"), ...arr(B, "paired")].map(addressOf).filter(Boolean));
  const out: Record<string, unknown> = { ...B, ...A };
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
    if (!Array.isArray(A[k]) && !Array.isArray(B[k])) continue;
    const seen = new Set<string>();
    const kept: unknown[] = [];
    for (const x of [...arr(A, k), ...arr(B, k)]) {
      const ad = addressOf(x);
      if (ad) {
        if (seen.has(ad) || (k !== "paired" && paired.has(ad))) continue;
        seen.add(ad);
        kept.push(x);
        continue;
      }
      // A group entry naming several addresses (not_listed): those either listing paired go.
      const o = x as { addresses?: unknown };
      if (x && typeof x === "object" && Array.isArray(o.addresses)) {
        const left = (o.addresses as unknown[]).filter((y) => typeof y !== "string" || !paired.has(y));
        if (left.length) kept.push({ ...(x as object), addresses: left });
        continue;
      }
      if (!kept.some((y) => JSON.stringify(y) === JSON.stringify(x))) kept.push(x);
    }
    out[k] = kept;
  }
  const counts = A.counts && typeof A.counts === "object" ? { ...(A.counts as Record<string, unknown>) } : undefined;
  if (counts) {
    for (const k of Object.keys(counts)) if (Array.isArray(out[k])) counts[k] = (out[k] as unknown[]).length;
    out.counts = counts;
  }
  return out;
}

/** Whether a file name is a path a family's own pairs file may have. */
export const sidePairsFile = (pairs: string, s: Pick<FamilyScope, "family" | "scopeId">): string => `${pairs.replace(/\.jsonl$/, "")}.${s.family}-${s.scopeId.replace(/[^A-Za-z0-9._-]/g, "_")}.jsonl`;

/** One more engine run of a folder's match, after its first: another family's pairing, or the import blocks from the merged pairs file. */
export interface PairStage {
  kind: "side" | "imports";
  argv: string[];
  /** A side run's pairs file, in behold's cache. */
  pairs?: string;
}

/**
 * A folder's match as engine runs, one per listing its code reaches. A folder
 * whose code is AWS only gets `undefined`: its run is as before. Otherwise the
 * first run pairs AWS (with no flag, as before) or, with no AWS, the first
 * other family with -index-scope; each other family pairs into its own file
 * in `sideDir`; and a match that also writes import blocks writes them last,
 * from the merged pairs file. `scopes` is the scope id each family's listing
 * is stored under; a family not listed is left out (the check names it).
 */
export function pairStages(argv: readonly string[], families: readonly Family[], scopes: Readonly<Partial<Record<Family, string>>>, sideDir: string): { main: string[]; after: PairStage[] } | undefined {
  const others = families.filter((f) => f !== "aws" && scopes[f]);
  if (!others.length) return undefined;
  const pairOut = argv.find((a) => a.startsWith("-pair-out="));
  if (!pairOut) return undefined;
  const pairs = pairOut.slice("-pair-out=".length);
  const importsOut = argv.find((a) => a.startsWith("-imports-out="));
  const flagAt = (list: string[]) => {
    const i = list.findIndex((a) => a.startsWith("-index-store="));
    return i < 0 ? list.length - 1 : i + 1;
  };
  const withScope = (list: string[], f: Family) => {
    const out = [...list];
    out.splice(flagAt(out), 0, indexScopeFlag({ family: f, scopeId: scopes[f]! }));
    return out;
  };
  const sides = families.includes("aws") ? others : others.slice(1);
  const base = argv.filter((a) => a !== importsOut);
  const main = families.includes("aws") ? (sides.length && importsOut ? base : [...argv]) : withScope(sides.length && importsOut ? base : [...argv], others[0]!);
  if (!sides.length) return { main, after: [] };
  const after: PairStage[] = sides.map((f) => {
    const side = join(sideDir, sidePairsFile(pairs.split("/").pop()!, { family: f, scopeId: scopes[f]! }));
    return { kind: "side", pairs: side, argv: withScope(base.map((a) => (a === pairOut ? `-pair-out=${side}` : a)), f) };
  });
  if (importsOut) after.push({ kind: "imports", argv: base.filter((a) => !a.startsWith("-index-store=")).map((a) => (a === pairOut ? `-ids=${pairs}` : a)).flatMap((a) => (a.startsWith("-ids=") ? [a, importsOut] : [a])) });
  return { main, after };
}
