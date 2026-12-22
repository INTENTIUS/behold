/**
 * What a chant config offers behold, from the config object or from its text.
 * The pure half of src/project.ts, which finds and imports the file; the
 * folder page answers `/api/project` with it.
 */

/** A `chant.config.ts` `stacks[]` entry: a multi-stack project's independently-
 * deployed CloudFormation stack, built from its own source directory. */
export interface StackInfo {
  /** The deployed CloudFormation stack name. */
  name: string;
  /** Source directory for this stack, relative to the project root. */
  src: string;
}

/** The deploy-tier axis a project declares (#70, #470) — a dimension
 * orthogonal to `environment`. Since #470 it is a chant build-time parameter:
 * a `chant.config.ts` `buildParams` entry with a string `enum` (one named
 * `tier` first, else the first such entry). `param` is that entry's name,
 * which behold passes to `chant graph` as `--param <param>=<value>`; `values`
 * is its `enum`, the tier picker's options; `env` is the parameter's own `env`
 * mapping when it declares one (chant reads it below `--param`), which is also
 * where `deployAxes` reads the current tier from. */
export interface TierConfig {
  param: string;
  values: string[];
  env?: string;
}

export interface ProjectInfo {
  /** Declared environments (drives the env picker → live overlay per env). */
  environments: string[];
  /** Declared lexicons (the substrates in play — shown, no picker yet). */
  lexicons: string[];
  /** `k8s.profiles` — environment → bound kubeconfig context (#106). chant's
   * k8s reader binds `--env <env>` to this and resolves the apiserver from the
   * kubeconfig; behold reads it only to report which cluster that is, never to
   * override it (see src/k8s-target.ts). */
  k8sProfiles?: Record<string, { context?: string }>;
  /** `sourceDir` (#71): the directory (relative to the project root) that holds
   * the chant infra source, honored by `chant.ts`'s `graphPath()` instead of the
   * hardcoded `src/`-then-root guess. Undefined when the config doesn't declare
   * one (chant itself defaults unset `sourceDir` to the project root). */
  sourceDir?: string;
  /** `stacks[]` (#71): a multi-stack project's per-stack source dirs. Only
   * populated when the authoritative config import succeeds — the text-parse
   * fallback doesn't attempt to parse this array of objects (see
   * `parseStringArray`, which only handles flat string arrays). Undefined for a
   * single-stack project. Graph resolution doesn't render every stack yet
   * (#76, follow-up to #71) — `graphPath()` warns rather than silently picking
   * one when this is set. */
  stacks?: StackInfo[];
  /** The tier axis (#470): a `buildParams` entry with a string `enum`. Only
   * populated when the authoritative config import succeeds. */
  tiers?: TierConfig;
}

// behold#697: chant also reads a `chant.config.json` (core/src/config.ts loadChantConfig), after the .ts.
export const CONFIG_NAMES = ["chant.config.ts", "chant.config.mts", "chant.config.js", "chant.config.mjs", "chant.config.json"];

/** Pull a `stacks[]` array's well-formed `{name, src}` entries, dropping any
 * malformed one rather than throwing — a config typo shouldn't crash graph
 * resolution. */
function readStacks(v: unknown): StackInfo[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const stacks = v.filter(
    (s): s is StackInfo =>
      !!s && typeof s === "object" && typeof (s as StackInfo).name === "string" && typeof (s as StackInfo).src === "string",
  );
  return stacks.length ? stacks : undefined;
}

/** Pull `k8s.profiles` — `{ <env>: { context } }` — keeping only entries with a
 * string context. Absent (not `{}`) when the project declares none, so a caller
 * can tell "no binding declared" from "declared and empty" (#106). */
function readK8sProfiles(k8s: unknown): Record<string, { context?: string }> | undefined {
  const profiles = (k8s as { profiles?: unknown } | undefined)?.profiles;
  if (!profiles || typeof profiles !== "object" || Array.isArray(profiles)) return undefined;
  const out: Record<string, { context?: string }> = {};
  for (const [env, value] of Object.entries(profiles as Record<string, unknown>)) {
    const context = (value as { context?: unknown } | undefined)?.context;
    if (typeof context === "string" && context.length > 0) out[env] = { context };
  }
  return Object.keys(out).length ? out : undefined;
}

/** Pull a config object's `environments`/`lexicons`/`sourceDir`/`stacks`,
 * keeping only well-formed entries (string arrays, a string, `{name,src}[]`). */
export function readInfo(cfg: Record<string, unknown> | undefined): ProjectInfo {
  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  // An environments entry is a bare name OR chant's `{ name, endpoint }` form
  // (the emulator binding — see chant's Config File docs). The object form was
  // dropped here, so a project like cc-aws-canonical served with an empty env
  // picker despite declaring `local`.
  const envNames = (v: unknown): string[] =>
    Array.isArray(v)
      ? v
          .map((x) => (typeof x === "string" ? x : typeof (x as { name?: unknown })?.name === "string" ? (x as { name: string }).name : undefined))
          .filter((x): x is string => !!x)
      : [];
  const stacks = readStacks(cfg?.stacks);
  const k8sProfiles = readK8sProfiles(cfg?.k8s);
  // #191: a pure-k8s project binds its clusters through `k8s.profiles`, not a
  // top-level `environments` array — the profile keys ARE the environment
  // names (the same list `--env` validates against downstream). Inferred only
  // when `environments` is absent/empty, so an explicit list always wins.
  const environments = envNames(cfg?.environments);
  const tiers = readTierParam(cfg?.buildParams);
  return {
    environments: environments.length ? environments : Object.keys(k8sProfiles ?? {}),
    lexicons: arr(cfg?.lexicons),
    ...(k8sProfiles ? { k8sProfiles } : {}),
    ...(typeof cfg?.sourceDir === "string" ? { sourceDir: cfg.sourceDir } : {}),
    ...(stacks ? { stacks } : {}),
    ...(tiers ? { tiers } : {}),
  };
}

/** The tier axis from `buildParams` (#470): the entry named `tier` when it has
 * a string `enum`, else the first entry that does. An entry qualifies when its
 * `type` is `"string"` or absent and its `enum` has at least one string; the
 * non-string members of an `enum` are dropped. A non-string `env` mapping is
 * ignored. Pure; exported for testing. */
export function readTierParam(buildParams: unknown): TierConfig | undefined {
  if (!buildParams || typeof buildParams !== "object" || Array.isArray(buildParams)) return undefined;
  const of = (name: string, decl: unknown): TierConfig | undefined => {
    if (!name || !decl || typeof decl !== "object" || Array.isArray(decl)) return undefined;
    const d = decl as { type?: unknown; enum?: unknown; env?: unknown };
    if (d.type !== undefined && d.type !== "string") return undefined;
    const values = Array.isArray(d.enum) ? d.enum.filter((v): v is string => typeof v === "string") : [];
    if (!values.length) return undefined;
    return { param: name, values, ...(typeof d.env === "string" && d.env ? { env: d.env } : {}) };
  };
  const entries = Object.entries(buildParams as Record<string, unknown>);
  const named = entries.find(([name]) => name === "tier");
  return (named && of(...named)) ?? entries.map(([name, decl]) => of(name, decl)).find((t) => !!t);
}

/** Extract the string literals from a `key: [ "a", "b" ]` array in config source.
 * Only matches a literal array — a computed value yields []. Pure. */
function parseStringArray(content: string, key: string): string[] {
  const arr = content.match(new RegExp(`\\b${key}\\s*:\\s*\\[([^\\]]*)\\]`));
  if (!arr) return [];
  return [...arr[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
}

/** Extract environment NAMES from a literal `environments: [...]` array in
 * config source — entries are bare strings or chant's `{ name, endpoint }`
 * objects, and the generic string scan would happily return an endpoint URL as
 * an environment. Pure. */
function parseEnvironmentNames(content: string): string[] {
  const arr = content.match(/\benvironments\s*:\s*\[([^\]]*)\]/);
  if (!arr) return [];
  const body = arr[1];
  if (body.includes("{")) {
    return [...body.matchAll(/\bname\s*:\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
  }
  return [...body.matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
}

/** #191: environment names from a literal `k8s: { profiles: { <env>: {…} } }`
 * block in config source — the text-parse counterpart of `readInfo`'s
 * profile-key inference, for a config that can't be imported (a `satisfies
 * ChantConfig` on a project whose deps aren't installed is the common case).
 * Brace-balanced scan of the profiles object; the keys at its top level are
 * the env names. Pure. */
function parseK8sProfileNames(content: string): string[] {
  const m = content.match(/\bprofiles\s*:\s*\{/);
  if (!m || m.index === undefined) return [];
  const start = m.index + m[0].length;
  let depth = 1;
  let end = start;
  for (; end < content.length && depth > 0; end++) {
    if (content[end] === "{") depth++;
    else if (content[end] === "}") depth--;
  }
  const body = content.slice(start, end - 1);
  const names: string[] = [];
  let d = 0;
  let segment = "";
  for (const ch of body) {
    if (ch === "{") {
      if (d === 0) {
        const key = segment.match(/(["'`]?)([\w.-]+)\1\s*:\s*$/);
        if (key) names.push(key[2]);
        segment = "";
      }
      d++;
    } else if (ch === "}") {
      d--;
    } else if (d === 0) {
      segment += ch;
    }
  }
  return names;
}

/** Extract a `key: "value"` string literal from config source. Only matches a
 * literal string — a computed value (e.g. `process.env.X`) yields undefined.
 * Pure. Used for `sourceDir` (#71) in the text-parse fallback; `stacks[]` (an
 * array of objects, not strings) isn't attempted here — see `ProjectInfo`. */
function parseStringLiteral(content: string, key: string): string | undefined {
  const m = content.match(new RegExp(`\\b${key}\\s*:\\s*["'\`]([^"'\`]+)["'\`]`));
  return m?.[1];
}

/** Does an imported config say enough to be used instead of the text parse? */
export function infoSaysSomething(info: ProjectInfo): boolean {
  return !!(info.environments.length || info.lexicons.length || info.sourceDir || info.stacks?.length || info.tiers);
}

/** What the text of a config says when it was not run: the literal fields a parse can find. */
export function projectInfoOfText(content: string): ProjectInfo {
  const sourceDir = parseStringLiteral(content, "sourceDir");
  // #191: same inference as readInfo — profile keys stand in for an
  // absent/empty environments array.
  const environments = parseEnvironmentNames(content);
  return {
    environments: environments.length ? environments : parseK8sProfileNames(content),
    lexicons: parseStringArray(content, "lexicons"),
    ...(sourceDir ? { sourceDir } : {}),
  };
}
