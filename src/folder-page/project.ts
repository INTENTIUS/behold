/// <reference lib="dom" />
/**
 * behold#1345: chant-project.js, which runs a chant project's TypeScript in
 * the page and answers its graph. src/folder-page/main.ts imports it, by its
 * served name, the first time a picked folder holds a chant project.
 *
 * One read of a project:
 *
 *  1. The config. `chant.config.json` is read as data; `chant.config.ts` is
 *     bundled and evaluated on its own, for its lexicons, its source directory
 *     and the files it leaves out.
 *  2. The source files `chant graph` would load, picked by chant's own walk
 *     (`sourceFilesOf`, `opFilesOf`) over the picked files.
 *  3. One bundle of the config, the sources and the parts of chant they import
 *     (src/folder-page/project-build.ts), built in a worker.
 *  4. One run of it in a new sandboxed frame, which has no network, no storage
 *     and no way to the page, and answers the graph as JSON.
 */
import { opFilesOf, sourceFilesOf } from "@intentius/chant/browser-project";
import type { ReadOnlyFs } from "@intentius/chant-lexicon-terraform/browser";
import { CONFIG_NAMES, readInfo } from "../project-info.ts";
import type { ProjectRead, ProjectReader, ProjectRequest } from "./chant-readers.ts";
import { runInFrame } from "./own-policy.ts";
import { normalizePath } from "./own-policy-build.ts";
import type { ProjectBuildAnswer, ProjectBuildInput } from "./project-build.ts";
import { PROJECT_BUILD_JS } from "./project-names.ts";
import type { FileAnswer } from "./sandbox-frame.ts";

/** One project's run, and its build with esbuild's start and the chant files fetched. */
export const PROJECT_TIMEOUT_MS = 60_000;
export const PROJECT_BUILD_TIMEOUT_MS = 120_000;

const CODE_OR_JSON = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx|json)$/i;
const SKIP = new Set(["node_modules", "dist", "cdk.out"]);

/** The steps a read takes, swappable in a test. */
export interface ProjectSteps {
  /** The lexicons the page carries. */
  lexicons(): Promise<ReadonlySet<string>>;
  build(input: ProjectBuildInput): Promise<ProjectBuildAnswer>;
  run(name: string, code: string): Promise<FileAnswer[] | { error: string }>;
}

/** The code and JSON under `root`, by path. */
export function codeUnder(fs: ReadOnlyFs, root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const n of fs.readdirSync(dir)) {
      const p = `${dir === "/" ? "" : dir}/${n}`;
      let isDir: boolean;
      try {
        isDir = fs.statSync(p).isDirectory();
      } catch {
        continue;
      }
      if (isDir) {
        if (!SKIP.has(n) && !n.startsWith(".")) walk(p);
      } else if (CODE_OR_JSON.test(n)) out[p] = fs.readFileSync(p, "utf-8");
    }
  };
  walk(root);
  return out;
}

/** The project reader over `folder`, the directory whose files a project may import. */
export function projectReader(folder: string, steps: ProjectSteps): ProjectReader {
  let code: { fs: ReadOnlyFs; files: Record<string, string> } | undefined;
  return async (request: ProjectRequest): Promise<ProjectRead> => {
    const { fs, projectDir, exclude, detail } = request;
    if (code?.fs !== fs) code = { fs, files: codeUnder(fs, folder) };
    const files = code.files;
    const run = async (input: ProjectBuildInput): Promise<unknown> => {
      const built = await steps.build(input);
      if (!built.ok) throw new Error(built.error);
      const ran = await steps.run(projectDir.slice(projectDir.lastIndexOf("/") + 1), built.code);
      if (!Array.isArray(ran)) throw new Error(ran.error);
      const a = ran[0];
      if (!a) throw new Error("the sandbox gave no answer for the project");
      if (!a.ok) throw new Error(a.error);
      if (typeof a.verdict !== "string") throw new Error("the project's answer is not a graph");
      return JSON.parse(a.verdict);
    };

    const name = CONFIG_NAMES.find((n) => fs.existsSync(`${projectDir}/${n}`));
    const configPath = name && `${projectDir}/${name}`;
    const asData = configPath?.endsWith(".json");
    const config = (asData ? JSON.parse(fs.readFileSync(configPath!, "utf-8")) : configPath ? await run({ files, configFile: configPath, projectRoot: projectDir }) : {}) as Record<string, unknown>;

    const projectRoot = request.sourceRoot ?? graphedDir(fs, projectDir, config);
    const of = { projectRoot, config, ...(exclude ? { excludeDirs: exclude } : {}) };
    const sources = sourceFilesOf(fs, of);
    const ops = opFilesOf(fs, of);
    const lexicons = Array.isArray(config.lexicons) ? config.lexicons.filter((l): l is string => typeof l === "string") : lexiconsImported([...sources, ...ops].map((f) => files[f] ?? ""));
    const carried = await steps.lexicons();
    const missing = lexicons.filter((l) => !carried.has(l));
    if (missing.length) throw new Error(`the project's lexicon${missing.length === 1 ? "" : "s"} ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not one this page carries`);
    const read = (await run({ files, ...(configPath && !asData ? { configFile: configPath } : { config }), projectRoot, projectDir, sources, ops, lexicons, detail })) as { ir: ProjectRead["ir"]; warnings: string[] };
    return { ir: read.ir, warnings: read.warnings, config };
  };
}

/** The directory serve graphs a project from (src/chant.ts `graphPath`). */
function graphedDir(fs: ReadOnlyFs, dir: string, config: Record<string, unknown>): string {
  const info = readInfo(config);
  const at = (p: string) => normalizePath(p.startsWith("/") ? p : `${dir}/${p}`);
  if (info.stacks?.length) return at(info.stacks[0]!.src);
  if (info.sourceDir) return at(info.sourceDir);
  return fs.existsSync(`${dir}/src`) && fs.statSync(`${dir}/src`).isDirectory() ? `${dir}/src` : dir;
}

/** The lexicons source imports, for a config that lists none, as chant detects them. */
function lexiconsImported(texts: readonly string[]): string[] {
  return [...new Set(texts.flatMap((t) => [...t.matchAll(/["']@intentius\/chant-lexicon-([a-z0-9-]+)(?:\/[^"']*)?["']/g)].map((m) => m[1]!)))].sort();
}

let builder: Worker | undefined;
let nextId = 0;

/** Ask the build worker, started at the first read. */
function ask<T>(message: Record<string, unknown>, failed: (why: string) => T): Promise<T> {
  return new Promise((resolve) => {
    const w = (builder ??= new Worker(`./${PROJECT_BUILD_JS}`));
    const id = ++nextId;
    const done = (a: T) => {
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", onError);
      resolve(a);
    };
    const drop = (why: string) => {
      w.terminate();
      if (builder === w) builder = undefined;
      done(failed(why));
    };
    const onMessage = (e: MessageEvent<{ id: number; answer: T }>) => {
      if (e.data?.id === id) done(e.data.answer);
    };
    const onError = (e: ErrorEvent) => {
      e.preventDefault();
      drop(`the project's build worker failed: ${e.message || "no reason given"}`);
    };
    const timer = setTimeout(() => drop(`bundling the project was stopped after ${PROJECT_BUILD_TIMEOUT_MS / 1000} s`), PROJECT_BUILD_TIMEOUT_MS);
    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);
    w.postMessage({ id, ...message });
  });
}

/** The page's steps: the build worker, and a new sandboxed frame for each run. */
export const pageSteps: ProjectSteps = {
  lexicons: async () => {
    const names = await ask<string[] | { error: string }>({ kind: "lexicons" }, (error) => ({ error }));
    if (!Array.isArray(names)) throw new Error(names.error);
    return new Set(names);
  },
  build: (input) => ask<ProjectBuildAnswer>({ kind: "build", input }, (error) => ({ ok: false, error })),
  run: (name, code) => runInFrame([{ file: name, code }], null, PROJECT_TIMEOUT_MS, "chant project"),
};

