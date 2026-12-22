/**
 * behold#1345: bundle a chant project's TypeScript, with the parts of chant it
 * imports, into one script that answers the project's graph.
 *
 * The page runs this in a worker of its own (project-build.js) with
 * esbuild-wasm; the tests run it with Node's esbuild. Nothing here runs the
 * project: the script is run in the sandboxed frame
 * (src/folder-page/sandbox-frame.ts).
 *
 * chant's side is `@intentius/chant/browser-project`: `projectGraph` over the
 * evaluated modules gives the graph `chant graph --format ir` prints. It asks
 * that the project's sources, the config, the lexicons and itself come from
 * one bundle, evaluated once, with the config first and its build parameters
 * applied before any source loads; {@link projectDriverSource} is that order.
 *
 * What the page carries of chant is split into files (scripts/folder-page/
 * project-lib.ts): each entry a project may import, and the chunks they share.
 * A bundle reads the ones its imports reach, so a project that names one
 * lexicon fetches one lexicon.
 *
 * What a project may import:
 *
 *  - A file of the picked folder, code or JSON.
 *  - An entry of chant the page carries. A project's bare `@intentius/chant`
 *    and `@intentius/chant-lexicon-<x>` are put on their `authoring` entries.
 *  - Nothing else: another package, a Node built-in, or a name an entry lacks
 *    is refused, naming the import.
 *
 * Pure apart from the esbuild handle it is given and the reads of the carried
 * files.
 */
import { unavailableImports } from "@intentius/chant/browser-project";
import { LOADERS, WORKER_GUARD, candidates, dirOf, extOf, normalizePath } from "./own-policy-build.ts";
import { PROJECT_LIB_DIR } from "./project-names.ts";

/** The carried entries, by the specifier they answer: the file of each, under {@link PROJECT_LIB_DIR}. */
export interface ProjectLibIndex {
  specifiers: Record<string, string>;
}

export interface ProjectBuildInput {
  /** The code and JSON of the picked folder, by absolute path in it. */
  files: Record<string, string>;
  /** The config module, absolute, when it is TypeScript; `config` when it was read as data. */
  configFile?: string;
  config?: Record<string, unknown>;
  /** The directory `chant graph` would be given, absolute: the paths in the graph are relative to it. */
  projectRoot: string;
  /** The modules to evaluate, absolute, in chant's order. Undefined to answer the config alone. */
  sources?: string[];
  ops?: string[];
  lexicons?: string[];
  detail?: number;
  /** The project's directory: a lint finding's file is relative to it. */
  projectDir?: string;
}

export type ProjectBuildAnswer = { ok: true; code: string } | { ok: false; error: string };

export interface ProjectEsbuild {
  build(options: Record<string, unknown>): Promise<{ outputFiles?: Array<{ path: string; text: string }>; warnings?: BuildMessage[] }>;
}
interface BuildMessage {
  text: string;
  location?: { file: string; line: number } | null;
}

const FOLDER = "/folder";
const LIB = `/${PROJECT_LIB_DIR}`;
const DRIVER = "/behold-driver/driver.js";
const GLOBALS = "/behold-driver/globals.js";

/** The carried entry that stands for a specifier project source imports. Any other subpath stands for itself. */
export function authoringSpecifier(specifier: string): string {
  if (/^@intentius\/chant(?:\/(?:op|components))?$/.test(specifier)) return `${specifier}/authoring`;
  if (/^@intentius\/chant-lexicon-[a-z0-9-]+$/.test(specifier)) return `${specifier}/authoring`;
  if (/^@intentius\/chant-lexicon-[a-z0-9-]+\/components$/.test(specifier)) return `${specifier}/builders`;
  if (/^@intentius\/chant-lexicon-sql\/(?:postgres|clickhouse)$/.test(specifier)) return `${specifier}-authoring`;
  return specifier;
}

/** Whether the page carries a lexicon of this name. */
export const carriesLexicon = (lib: ProjectLibIndex, name: string): boolean => `@intentius/chant-lexicon-${name}/graph-hooks` in lib.specifiers;

/** The specifier of a lexicon's checks, and the name they are exported under. */
const checksOf = (name: string): { from: string; as: string } => ({ from: `@intentius/chant-lexicon-${name}/lint/browser`, as: `${name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}AuditLexicon` });

/** Whether the page carries a lexicon's checks. */
export const carriesChecks = (lib: ProjectLibIndex, name: string): boolean => "@intentius/chant/audit/browser" in lib.specifiers && checksOf(name).from in lib.specifiers;

/** The path of `file` relative to the directory `from`, both absolute. */
export function relativeTo(from: string, file: string): string {
  const a = from.split("/").filter(Boolean);
  const b = file.split("/").filter(Boolean);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}

/** The script's entry: chant's order for one read, and the answer on the sandbox worker's port. */
export function projectDriverSource(input: ProjectBuildInput, checks: (lexicon: string) => boolean = () => false): string {
  const lit = JSON.stringify;
  const lexicons = input.lexicons ?? [];
  const checked = input.sources ? lexicons.filter(checks) : [];
  // The checks look for files by name; the one text they read is a config that is data.
  const listing = checked.length ? Object.fromEntries(Object.entries(input.files).map(([p, t]) => [p, /\/chant\.config\.json$/.test(p) ? t : ""])) : {};
  const load = (f: string) => `() => import(${lit(FOLDER + f)})`;
  const module = (f: string, op: boolean) => `    { file: ${lit(relativeTo(input.projectRoot, f))}, load: ${load(f)}${op ? ", op: true" : ""} },`;
  return [
    `import ${lit(GLOBALS)};`,
    ...(input.sources ? [`import { applyBuildParams, projectGraph } from "@intentius/chant/browser-project";`] : []),
    ...lexicons.map((l, i) => `import { graphHooks as hooks${i} } from "@intentius/chant-lexicon-${l}/graph-hooks";`),
    ...(checked.length ? [`import { lintEntities, memoryFs } from "@intentius/chant/audit/browser";`] : []),
    ...checked.map((l, i) => `import { ${checksOf(l).as} as checks${i} } from ${lit(checksOf(l).from)};`),
    ...WORKER_GUARD,
    `const lost = (err) => {`,
    `  const text = String(err instanceof Error ? err.message : err);`,
    `  // A name chant's entry lacks that the project re-exports through a file of its own is found only here.`,
    `  const name = err instanceof ReferenceError && /^(?:Can't find variable: )?([A-Za-z_$][\\w$]*)(?: is not defined)?$/.exec(text);`,
    `  return name ? name[1] + " is not available in a page: it needs Node, or no such name is exported" : text;`,
    `};`,
    `async function config() {`,
    input.configFile ? `  const mod = await import(${lit(FOLDER + input.configFile)});\n  return mod.default ?? mod.config ?? {};` : `  return ${lit(input.config ?? {})};`,
    `}`,
    `async function read() {`,
    `  let at = ${lit(input.configFile ? relativeTo(input.projectRoot, input.configFile) : "the config")};`,
    `  try {`,
    `    const cfg = await config();`,
    ...(input.sources
      ? [
          `    applyBuildParams(cfg);`,
          `    const found = [`,
          ...input.sources.map((f) => module(f, false)),
          ...(input.ops ?? []).map((f) => module(f, true)),
          `    ];`,
          `    const modules = [];`,
          `    for (const m of found) {`,
          `      at = m.file;`,
          `      modules.push({ file: m.file, exports: await m.load(), ...(m.op ? { op: true } : {}) });`,
          `    }`,
          `    at = "";`,
          `    const graph = projectGraph({ modules, projectRoot: ${lit(input.projectRoot)}, config: cfg, lexicons: [${lexicons.map((_, i) => `hooks${i}`).join(", ")}], detail: ${lit(input.detail ?? 2)}${
            checked.length ? `, lint: (entities) => lintEntities({ entities, lexicons: [${checked.map((_, i) => `checks${i}`).join(", ")}], projectRoot: ${lit(input.projectDir ?? input.projectRoot)}, config: cfg, fs: memoryFs(${lit(listing)}) })` : ""
          } });`,
          `    return { ok: true, verdict: JSON.stringify(graph) };`,
        ]
      : [`    return { ok: true, verdict: JSON.stringify(cfg) };`]),
    `  } catch (err) {`,
    `    return { ok: false, error: (at ? at + ": " : "") + lost(err) };`,
    `  }`,
    `}`,
    `listen.call(self, "message", function once(e) {`,
    `  if (!e.data || e.data.kind !== "behold-policy-request" || !e.ports[0]) return;`,
    `  unlisten.call(self, "message", once);`,
    `  const port = e.ports[0];`,
    `  later(async () => {`,
    `    const result = await read();`,
    `    // A blocked request is reported as a task of its own: give it one.`,
    `    await new Promise((r) => later(r, 20));`,
    `    send.call(port, { kind: "behold-policy-answer", ...result, blocked: [...blocked] });`,
    `  }, 0);`,
    `});`,
  ].join("\n");
}

const packageOf = (specifier: string): string => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

/** Bundle the project. `lib` reads a carried file by its path under {@link PROJECT_LIB_DIR}. */
export async function bundleProject(esbuild: ProjectEsbuild, index: ProjectLibIndex, lib: (file: string) => Promise<string>, input: ProjectBuildInput, isBuiltin: (name: string) => boolean): Promise<ProjectBuildAnswer> {
  const shown = (p: string) => (p.startsWith(`${FOLDER}/`) ? relativeTo(input.projectRoot, p.slice(FOLDER.length)) : p);
  const refuse = (importer: string, what: string) => ({ errors: [{ text: `${shown(importer)} imports ${what}` }] });
  const textOf = (p: string): string | undefined => (p.startsWith(`${FOLDER}/`) ? input.files[p.slice(FOLDER.length)] : undefined);
  const plugin = {
    name: "behold-project",
    setup(b: { onResolve: (o: { filter: RegExp }, f: (a: { path: string; importer: string; resolveDir: string; kind: string }) => unknown) => void; onLoad: (o: { filter: RegExp }, f: (a: { path: string; with?: Record<string, string> }) => unknown) => void }) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (a.kind === "entry-point" || a.path === GLOBALS) return { path: a.path, namespace: "file" };
        if (/^[a-z][a-z0-9+.-]*:/i.test(a.path) && !a.path.startsWith("node:")) return refuse(a.importer, `${a.path}, an address, which this page does not load`);
        if (a.path.startsWith(".") || a.path.startsWith("/")) {
          const at = normalizePath(a.path.startsWith("/") ? a.path : `${a.resolveDir || dirOf(a.importer)}/${a.path}`);
          if (at.startsWith(`${LIB}/`)) return { path: at, namespace: "file" };
          const found = at.startsWith(`${FOLDER}/`) ? candidates(at).find((c) => textOf(c) !== undefined) : undefined;
          if (!found) return refuse(a.importer, `${a.path}, which is not a code or JSON file in the picked folder`);
          return { path: found, namespace: "file" };
        }
        const file = index.specifiers[authoringSpecifier(a.path)];
        if (file) return { path: `${LIB}/${file}`, namespace: "file", sideEffects: true };
        if (isBuiltin(a.path)) return refuse(a.importer, `${a.path}, a Node built-in, which a page does not have`);
        if (/^@intentius\/chant(?:-lexicon-[a-z0-9-]+)?$/.test(packageOf(a.path))) return refuse(a.importer, `${a.path}, a part of chant this page does not carry`);
        return refuse(a.importer, `${a.path}, a package this page does not carry: it reads the picked folder and chant's own packages`);
      });
      b.onLoad({ filter: /.*/ }, async (a) => {
        if (a.path === DRIVER) return { contents: projectDriverSource(input, (l) => carriesChecks(index, l)), loader: "js", resolveDir: "/behold-driver" };
        // Example projects read process.env as they load, and a browser has no `process`.
        if (a.path === GLOBALS) return { contents: "globalThis.process ??= { env: {} };\nglobalThis.global ??= globalThis;", loader: "js" };
        if (a.path.startsWith(`${LIB}/`)) return { contents: await lib(a.path.slice(LIB.length + 1)), loader: "js", resolveDir: dirOf(a.path) };
        const text = textOf(a.path);
        if (text === undefined) return { errors: [{ text: `${shown(a.path)} was not read from the picked folder` }] };
        return { contents: text, loader: a.with?.type === "text" ? "text" : (LOADERS[extOf(a.path)] ?? "js"), resolveDir: dirOf(a.path) };
      });
    },
  };
  const placed = (m: BuildMessage): string => (m.location && !m.text.includes(" imports ") ? `${shown(`/${m.location.file.replace(/^\/+/, "")}`)}:${m.location.line}: ${m.text}` : m.text);
  const where = (ms: readonly BuildMessage[]): BuildMessage[] => ms.map((m) => ({ text: m.text, location: m.location ? { file: shown(`/${m.location.file.replace(/^\/+/, "")}`), line: m.location.line } : null }));
  const unavailable = (ms: readonly BuildMessage[]): string[] => unavailableImports(where(ms));
  try {
    const r = await esbuild.build({
      entryPoints: { project: DRIVER },
      absWorkingDir: "/",
      bundle: true,
      write: false,
      outdir: "/out",
      format: "iife",
      platform: "browser",
      target: "es2022",
      logLevel: "silent",
      tsconfigRaw: {},
      plugins: [plugin],
    });
    const lacks = unavailable(r.warnings ?? []);
    if (lacks.length) return { ok: false, error: lacks.join("\n") };
    const code = r.outputFiles?.[0]?.text;
    return code ? { ok: true, code } : { ok: false, error: "esbuild wrote no script for the project" };
  } catch (e) {
    const errors = (e as { errors?: BuildMessage[] }).errors;
    if (!Array.isArray(errors) || !errors.length) return { ok: false, error: e instanceof Error ? e.message : String(e) };
    const lacks = unavailable(errors);
    const said = lacks.length ? lacks : errors.map(placed);
    return { ok: false, error: `${said.slice(0, 5).join("\n")}${said.length > 5 ? `\nand ${said.length - 5} more` : ""}` };
  }
}
