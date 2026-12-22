/**
 * The folder page's demos: folders of this repository copied into the bundle,
 * which `?demo=<name>` draws with no folder picked (web/folder-mode.js).
 *
 * scripts/folder-page/demos.json lists them:
 *
 *   { "demos": [ { "name": "shop", "title": "...", "description": "...",
 *                  "dir": "example-...",
 *                  "check": { "plan": "plans/prod.json", "policy": "policy" } } ] }
 *
 * `fixed` names the demo that is this one repaired, and that one names this in
 * `broken`. The page links each to the other, and lists only the first on its
 * first screen.
 *
 * `check` is optional: the saved plan and the policy path the page's Policy
 * tab runs once the demo is drawn, relative to `dir`.
 *
 * A demo goes to demos/<name>/ with the files a pick of the folder would keep
 * (src/folder-page/snapshot.ts `keepFile`) and, for its check, the plan and
 * the policy path's code and JSON. index.json lists them:
 *
 *   { "folder": "example-...", "files": [ { "path": "main.tf", "bytes": 120 } ] }
 *
 * A file the page keeps by its name alone is listed with `"nameOnly": true`
 * and not copied. `folder` is the picked folder's name, which the drawn ids
 * start with, so a demo draws the cards a pick of it draws.
 *
 * A demo of which the page reads no file yet is left out of the bundle and of
 * the first screen, and the build says so.
 *
 * The build is refused when a demo holds a file that looks like it carries a
 * secret, copied or not, or is over the ceilings below.
 */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { entersDir, keepContext, keepFile } from "../../src/folder-page/snapshot.ts";

export const DEMOS_DIR = "demos";
export const DEMOS_FILE = "scripts/folder-page/demos.json";
/** The most one demo may hold, copied. */
export const DEMO_MAX_FILES = 300;
export const DEMO_MAX_BYTES = 1000 * 1000;

export interface Demo {
  name: string;
  title: string;
  description: string;
  dir: string;
  check?: { plan: string; policy: string };
  /** The same demo repaired, and the one a repaired demo was made from. Each names the other. */
  fixed?: string;
  broken?: string;
}
export interface DemoFile {
  path: string;
  bytes: number;
  nameOnly?: true;
}
export interface ReadDemo extends Demo {
  /** The folder on disk, and its name. */
  root: string;
  folder: string;
  files: DemoFile[];
}

export class DemoRefusal extends Error {}

/** File names that hold credentials or state. */
const SECRET_NAME = /^(\.env(\..+)?|\.netrc|\.npmrc|\.pypirc|credentials(\..+)?|kubeconfig(\..+)?|id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key|p12|pfx|jks|kdbx|tfstate|tfstate\.backup))$/i;
/** Text that is a credential whatever file it is in. AWS's documented example key id is not one. */
const SECRET_TEXT: ReadonlyArray<[string, RegExp]> = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["an AWS access key id", /\b(?:AKIA|ASIA)(?![A-Z0-9]*EXAMPLE)[A-Z0-9]{16}\b/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40})/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10}/],
  ["a Stripe live key", /\b[rs]k_live_[A-Za-z0-9]{16}/],
  ["a Google API key", /\bAIza[A-Za-z0-9_-]{35}\b/],
];
/** Why a file looks like it carries a secret, or undefined. */
export function secretLooking(path: string, text?: string): string | undefined {
  if (SECRET_NAME.test(basename(path))) return "its name is one credentials or state are kept under";
  const hit = text === undefined ? undefined : SECRET_TEXT.find(([, r]) => r.test(text));
  return hit ? `it holds what looks like ${hit[0]}` : undefined;
}

const CODE_OR_JSON = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx|json)$/i;
const inside = (p: string) => !p.startsWith("/") && !p.split("/").includes("..");
const under = (p: string, dir: string) => p === dir || p.startsWith(`${dir}/`);

/** Every file under `dir`, relative and POSIX, with links and the directories the page skips left out. Dot files are listed. */
function filesOf(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      const s = lstatSync(p);
      if (s.isDirectory()) {
        const at = relative(dir, p).split("\\").join("/").split("/");
        if (at[0] !== ".git" && entersDir(at)) walk(p);
      } else if (s.isFile()) out.push(relative(dir, p).split("\\").join("/"));
    }
  };
  walk(dir);
  return out;
}

/** The demos `file` lists, each checked and with the files it copies. Throws {@link DemoRefusal}. */
export function readDemos(root: string, file = join(root, DEMOS_FILE)): ReadDemo[] {
  let listed: unknown;
  try {
    listed = (JSON.parse(readFileSync(file, "utf8")) as { demos?: unknown }).demos;
  } catch (e) {
    throw new DemoRefusal(`the demo list could not be read (${file}): ${(e as Error).message}`);
  }
  if (!Array.isArray(listed)) throw new DemoRefusal(`${file} has no "demos" list`);
  const seen = new Set<string>();
  for (const d of listed as Demo[])
    for (const [to, back] of [["fixed", "broken"], ["broken", "fixed"]] as const)
      if (d?.[to] !== undefined && !(listed as Demo[]).some((o) => o?.name === d[to] && o[back] === d.name))
        throw new DemoRefusal(`the demo ${JSON.stringify(d.name)} is not usable: its "${to}" is not a listed demo that names it as "${back}"`);
  return listed.map((d: Demo): ReadDemo => {
    const refuse = (why: string): never => {
      throw new DemoRefusal(`the demo ${JSON.stringify(d?.name)} is not usable: ${why}`);
    };
    if (typeof d?.name !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(d.name)) refuse("its name is lower-case letters, digits and -");
    if (seen.has(d.name)) refuse("another has its name");
    seen.add(d.name);
    for (const k of ["title", "description", "dir"] as const) if (typeof d[k] !== "string" || !d[k]) refuse(`it has no ${k}`);
    const dir = resolve(root, d.dir);
    if (!inside(d.dir) || !existsSync(dir)) refuse(`${d.dir} is not a folder of this repository`);
    const plan = d.check?.plan;
    const policy = d.check?.policy.replace(/\/+$/, "");
    if (d.check && (!plan || !policy || !inside(plan) || !inside(policy))) refuse("its check names a plan and a policy inside the folder");
    const folder = basename(dir);
    const files: DemoFile[] = [];
    const all = filesOf(dir);
    const ctx = keepContext(all.map((p) => `${folder}/${p}`));
    for (const path of all) {
      const how = keepFile(`${folder}/${path}`, ctx);
      const checked = path === plan || (!!policy && under(path, policy) && CODE_OR_JSON.test(path));
      const copied = how === "read" || checked;
      const text = readFileSync(join(dir, path));
      const why = secretLooking(path, copied ? text.toString("utf8") : undefined);
      if (why) refuse(`${path} looks like it carries a secret (${why})`);
      if (copied) files.push({ path, bytes: text.length });
      else if (how) files.push({ path, bytes: text.length, nameOnly: true });
    }
    if (d.check && !all.includes(plan!)) refuse(`it has no ${plan}`);
    if (d.check && !all.some((p) => under(p, policy!))) refuse(`it has no ${policy}`);
    const bytes = files.reduce((n, f) => n + (f.nameOnly ? 0 : f.bytes), 0);
    if (files.length > DEMO_MAX_FILES || bytes > DEMO_MAX_BYTES) refuse(`it is ${files.length} files and ${bytes} bytes, over ${DEMO_MAX_FILES} or ${DEMO_MAX_BYTES}`);
    return { ...d, root: dir, folder, files };
  });
}

/** Copy each demo to `out`/<name>/ with its index.json. */
export function writeDemos(demos: readonly ReadDemo[], out: string): Array<{ name: string; files: number; bytes: number }> {
  return demos.map((d) => {
    const to = join(out, d.name);
    mkdirSync(to, { recursive: true });
    const copied = d.files.filter((f) => !f.nameOnly);
    for (const f of copied) {
      mkdirSync(dirname(join(to, f.path)), { recursive: true });
      copyFileSync(join(d.root, f.path), join(to, f.path));
    }
    if (copied.some((f) => f.path === "index.json")) throw new DemoRefusal(`the demo ${d.name} holds an index.json of its own at its top`);
    writeFileSync(join(to, "index.json"), `${JSON.stringify({ folder: d.folder, files: d.files }, null, 1)}\n`);
    return { name: d.name, files: copied.length, bytes: copied.reduce((n, f) => n + f.bytes, 0) };
  });
}
