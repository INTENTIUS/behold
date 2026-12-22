/**
 * BEHOLD_LOCAL_CHANT=<path to a chant checkout>: build and test the folder
 * page against that checkout's sources, with nothing released, packed or
 * installed.
 *
 *   BEHOLD_LOCAL_CHANT=../chant npx tsx scripts/folder-page/bundle.ts
 *   BEHOLD_LOCAL_CHANT=../chant npx tsx scripts/folder-page/golden.ts --check
 *   BEHOLD_LOCAL_CHANT=../chant npx vitest run src/folder-page.test.ts
 *
 * Every import of `@intentius/chant` and `@intentius/chant-lexicon-*` resolves
 * to the checkout's workspace package, by that package's export map and its
 * `@intentius/chant-source` condition, so to its TypeScript source. `behold
 * serve` under the golden script runs the checkout's own CLI ({@link localChantBin}).
 * The page says its reader is a local build of the checkout's commit, never a
 * release. Unset, nothing here changes anything: every import resolves to the
 * pinned install.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Plugin } from "esbuild";
import { CHANT_RELEASE } from "../../src/chant-release.ts";

export const LOCAL_CHANT_ENV = "BEHOLD_LOCAL_CHANT";
/** The export condition chant's packages name their sources under. */
export const SOURCE_CONDITION = "@intentius/chant-source";
const CHANT_IMPORT = /^@intentius\/chant(?:-lexicon-[a-z0-9-]+)?(?:\/|$)/;

export interface LocalChant {
  /** The checkout, absolute. */
  root: string;
  /** Its commit, short, with `-dirty` when the tree has changes. */
  sha: string;
}

let held: { from: string; local: LocalChant } | undefined;

/** The checkout BEHOLD_LOCAL_CHANT names, or undefined when it is unset. Throws when it names something else. */
export function localChant(env: NodeJS.ProcessEnv = process.env): LocalChant | undefined {
  const from = env[LOCAL_CHANT_ENV]?.trim();
  if (!from) return undefined;
  if (held?.from === from) return held.local;
  const root = resolve(from);
  if (!existsSync(join(root, "packages", "core", "package.json"))) throw new Error(`${LOCAL_CHANT_ENV}=${from} is not a chant checkout: it has no packages/core/package.json`);
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  let sha = "unknown";
  try {
    sha = `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain") ? "-dirty" : ""}`;
  } catch {
    // not a git checkout: say so in the name rather than fail
  }
  held = { from, local: { root, sha } };
  return held.local;
}

/** The workspace package a specifier names, and the subpath. */
export function localPackage(root: string, specifier: string): { name: string; dir: string; subpath: string } | undefined {
  if (!CHANT_IMPORT.test(specifier)) return undefined;
  const [scope, base, ...rest] = specifier.split("/");
  const dir = base === "chant" ? join(root, "packages", "core") : join(root, "lexicons", base!.slice("chant-lexicon-".length));
  return { name: `${scope}/${base}`, dir, subpath: rest.length ? `./${rest.join("/")}` : "." };
}

type Target = string | { [condition: string]: Target } | null;
const exportMaps = new Map<string, Record<string, Target>>();

/** The file one export target gives under the source condition. */
function targetOf(t: Target | undefined): string | undefined {
  if (typeof t === "string") return t;
  if (!t) return undefined;
  for (const c of [SOURCE_CONDITION, "import", "default"]) if (c in t) return targetOf(t[c]);
  return undefined;
}

/** The checkout's file for a chant import, or undefined for any other import. Throws when the package or the subpath is not there. */
export function localChantFile(root: string, specifier: string): string | undefined {
  const p = localPackage(root, specifier);
  if (!p) return undefined;
  let map = exportMaps.get(p.dir);
  if (!map) {
    const manifest = join(p.dir, "package.json");
    if (!existsSync(manifest)) throw new Error(`${specifier}: the chant checkout has no ${p.name}`);
    map = (JSON.parse(readFileSync(manifest, "utf8")) as { exports: Record<string, Target> }).exports;
    exportMaps.set(p.dir, map);
  }
  let file = targetOf(map[p.subpath]);
  if (!file) {
    const best = Object.keys(map)
      .filter((k) => k.includes("*"))
      .map((k) => ({ k, pre: k.slice(0, k.indexOf("*")), post: k.slice(k.indexOf("*") + 1) }))
      .filter((x) => p.subpath.startsWith(x.pre) && p.subpath.endsWith(x.post) && p.subpath.length > x.pre.length + x.post.length)
      .sort((a, b) => b.pre.length - a.pre.length)[0];
    const t = best && targetOf(map[best.k]);
    if (best && t) file = t.split("*").join(p.subpath.slice(best.pre.length, p.subpath.length - best.post.length));
  }
  if (!file) throw new Error(`${specifier}: ${p.name} exports no ${p.subpath}`);
  const abs = join(p.dir, file);
  if (existsSync(abs)) return abs;
  // `./*` maps to `./src/*.ts`; a directory module is written there as its index.
  const index = abs.replace(/\.ts$/, "/index.ts");
  if (existsSync(index)) return index;
  throw new Error(`${specifier}: ${abs} is not in the chant checkout`);
}

/** esbuild: chant's packages from the checkout. No plugin when the switch is unset. */
export function localChantPlugins(local = localChant()): Plugin[] {
  if (!local) return [];
  return [
    {
      name: "behold-local-chant",
      setup(b) {
        b.onResolve({ filter: /^@intentius\/chant/ }, (args) => {
          try {
            const path = localChantFile(local.root, args.path);
            return path ? { path } : undefined;
          } catch (e) {
            return { errors: [{ text: (e as Error).message }] };
          }
        });
      },
    },
  ];
}

/** The build conditions that go with {@link localChantPlugins}; none when the switch is unset. */
export function localChantConditions(local = localChant()): { conditions?: string[] } {
  return local ? { conditions: [SOURCE_CONDITION, "module"] } : {};
}

/** Whether the page's readers for every kind of folder are there: the checkout's, or the pinned release's when it has them. */
export function hasWorkspaceReaders(root: string): boolean {
  if (localChant()) return true;
  try {
    const exports = (JSON.parse(readFileSync(join(root, "node_modules", "@intentius", "chant", "package.json"), "utf8")) as { exports: Record<string, unknown> }).exports;
    return "./workspace/browser" in exports && "./browser-project" in exports;
  } catch {
    return false;
  }
}

/** The first path segment names of the checkout's lexicons. */
export function localLexicons(root: string): string[] {
  return readdirSync(join(root, "lexicons")).filter((n) => existsSync(join(root, "lexicons", n, "package.json"))).sort();
}

/**
 * A `BEHOLD_CHANT_BIN` that runs the checkout's CLI from source. A checkout's
 * packages carry a placeholder version, below the floors behold checks, so the
 * command sits in a small package that states the version behold pins, and the
 * `chant` a document says wrote it is that version too. Written to a temp
 * directory, once a process.
 */
export function localChantBin(local: LocalChant): string {
  if (bin) return bin;
  const dir = mkdtempSync(join(tmpdir(), "behold-local-chant-"));
  const placeholder = (JSON.parse(readFileSync(join(local.root, "packages", "core", "package.json"), "utf8")) as { version: string }).version;
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "@intentius/chant", version: CHANT_RELEASE.version, type: "module", private: true }));
  writeFileSync(
    join(dir, "chant.js"),
    `import { spawn } from "node:child_process";
const child = spawn(${JSON.stringify(join(local.root, "packages", "core", "bin", "chant"))}, process.argv.slice(2), { stdio: ["inherit", "pipe", "inherit"] });
const out = [];
child.stdout.on("data", (d) => out.push(d));
child.on("error", (e) => { process.stderr.write(String(e) + "\\n"); process.exitCode = 1; });
child.on("close", (code) => {
  const text = Buffer.concat(out).toString("utf8").split(${JSON.stringify(`"chant": "${placeholder}"`)}).join(${JSON.stringify(`"chant": "${CHANT_RELEASE.version}"`)});
  process.stdout.write(text, () => { process.exitCode = code ?? 1; });
});
`,
  );
  bin = join(dir, "chant.js");
  return bin;
}
let bin: string | undefined;

/** Put chant's packages where a copied project's imports find them: a `node_modules` beside the copy, linked to the checkout's (or behold's own). */
export function linkChantPackages(parent: string, beholdRoot: string): void {
  const from = localChant()?.root ?? beholdRoot;
  mkdirSync(join(parent, "node_modules"), { recursive: true });
  symlinkSync(join(from, "node_modules", "@intentius"), join(parent, "node_modules", "@intentius"), "dir");
}

/**
 * A copied workspace's pins of chant's packages, put on the checkout's own versions. An unreleased checkout's lexicon
 * is older by its number than a published pin, and chant leaves such a member unread. Only ever run on a temp copy.
 */
export function repin(dir: string, local: LocalChant | undefined = localChant()): void {
  const at = join(dir, "chant.workspace.json");
  if (!local || !existsSync(at)) return;
  const doc = JSON.parse(readFileSync(at, "utf8")) as { pins?: { package: string; version: string }[] };
  if (!doc.pins) return;
  const kept = doc.pins.filter((p) => p.package !== "@intentius/chant");
  for (const p of kept) {
    const lexicon = /^@intentius\/chant-lexicon-(.+)$/.exec(p.package)?.[1];
    if (lexicon) p.version = (JSON.parse(readFileSync(join(local.root, "lexicons", lexicon, "package.json"), "utf8")) as { version: string }).version;
  }
  if (kept.length) doc.pins = kept;
  else delete doc.pins;
  writeFileSync(at, `${JSON.stringify(doc, null, 2)}\n`);
}
