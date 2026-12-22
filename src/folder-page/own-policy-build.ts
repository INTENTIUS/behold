/**
 * behold#1324: bundle a person's own TypeScript policies for the folder page,
 * as `chant plan policy` bundles them for its sandbox, with chant's own
 * admission rules (`@intentius/chant/plan-policy/admission`).
 *
 * The page runs this in its policy build worker (policy-build.js) with
 * esbuild-wasm; the tests run it with Node's esbuild. Nothing here runs the
 * policy: each bundle is run later in the sandboxed frame
 * (src/folder-page/sandbox-frame.ts).
 *
 * The inputs are the files of the policy path's bundle root (the named
 * directory, or a named file's own directory, as chant's `plan-policy/files.ts`
 * has it), read from the picked folder and nothing else, and the chant
 * modules the page carries (scripts/folder-page/policy-lib.ts). The
 * build sees them at virtual paths: the folder's files under `/folder/`, the
 * carried packages under `/node_modules/`, the generated drivers under
 * `/chant-driver/`.
 *
 * What a policy may import, as serve's guard admits it (bundle-guard.ts):
 *
 *  - A file inside the bundle root, code or JSON; anything else, or a file
 *    outside it, is refused by `admitFile` with chant's words.
 *  - A URL, or an import attribute other than `type: "json"`: refused by
 *    `admitImport` with chant's words.
 *  - A chant module the page carries: resolved to its copy.
 *  - Another package, another chant module, or a Node built-in: the page
 *    has none of them, and says such a policy runs with `behold serve`.
 *
 * Pure apart from the esbuild handle it is given: no file, no network.
 */
import { admitFile, admitImport, refusalText } from "@intentius/chant/plan-policy/admission";

/** The gzipped esbuild WebAssembly the bundle ships beside the build worker. */
export const ESBUILD_WASM_GZ = "esbuild.wasm.gz";

/** The file of chant's package the generated driver imports, as chant's driver does (`esModuleNamespace`). */
export const CHANT_DRIVER_INTEROP = "dist/module-interop.js";

/** The chant modules the page carries: each bare specifier's file, and each file's text, at virtual paths. */
export interface PolicyLib {
  specifiers: Record<string, string>;
  files: Record<string, string>;
  /** The carried packages' directories: places a bundle may read, as chant's package is. */
  packages: string[];
}

/** One check's own policies: the bundle root, the files that run, and the root's files, all relative to the picked folder. */
export interface OwnPolicyInput {
  /** The bundle root, relative to the folder; "" for the folder itself. */
  root: string;
  /** The policy files that run, in chant's order. */
  entries: string[];
  /** The code and JSON files under the root, by path, with their text. */
  files: Record<string, string>;
}

export type OwnBuildAnswer = { ok: true; bundles: Array<{ file: string; code: string }> } | { ok: false; serve: boolean; error: string };

/** The part of esbuild's API this module uses: Node's esbuild and esbuild-wasm both have it. */
export interface EsbuildLike {
  build(options: Record<string, unknown>): Promise<{ outputFiles?: Array<{ path: string; text: string }> }>;
}

const FOLDER = "/folder";
const DRIVERS = "/chant-driver";
const WHAT = "a plan policy";
/** The marker an import refusal carries when the page, not the guard, refuses: such a policy runs with serve. */
const SERVE_MARK = "\u0000serve\u0000";

/** A virtual path as a person reads it: the folder's files by their path in it. */
export function shownPath(text: string): string {
  return text.split(`${FOLDER}/`).join("").split(SERVE_MARK).join("");
}

/** `/a/b/../c` to `/a/c`. Paths are POSIX and absolute. */
export function normalizePath(path: string): string {
  const out: string[] = [];
  for (const s of path.split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return `/${out.join("/")}`;
}

export const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
export const extOf = (path: string) => {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
};

/** The candidates a relative import tries, in esbuild's order for TypeScript: as written, a `.js` written for a `.ts`, each extension, an index file. */
export function candidates(path: string): string[] {
  const exts = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
  const out = [path];
  const ts: Record<string, string[]> = { ".js": [".ts", ".tsx"], ".mjs": [".mts"], ".cjs": [".cts"], ".jsx": [".tsx"] };
  const e = extOf(path);
  for (const alt of ts[e] ?? []) out.push(path.slice(0, -e.length) + alt);
  for (const x of exts) out.push(path + x);
  for (const x of exts) out.push(`${path}/index${x}`);
  return out;
}

export const LOADERS: Record<string, string> = { ".ts": "ts", ".mts": "ts", ".cts": "ts", ".tsx": "tsx", ".jsx": "jsx", ".json": "json" };

/**
 * The start of every driver a sandbox worker runs (a policy's here, a chant project's in ./project-build.ts): what it
 * answers through, taken before any of the folder's code runs, and a note of every way that code asks for something
 * outside the page. Code made from text (`eval`, `Function`) asks for nothing: the frame's policy blocks it and the
 * caller gets the error. A library may try it once to see whether it may, and go on without.
 */
export const WORKER_GUARD: readonly string[] = [
  `// Taken before any of the folder's code runs.`,
  `const send = MessagePort.prototype.postMessage;`,
  `const listen = addEventListener;`,
  `const unlisten = removeEventListener;`,
  `const later = setTimeout;`,
  `const blocked = new Set();`,
  `listen.call(self, "securitypolicyviolation", (e) => { if (e.blockedURI !== "eval") blocked.add(String(e.effectiveDirective || e.violatedDirective)); });`,
  `// The frame's policy blocks every request; not every browser reports a blocked one to a worker, so each way to ask`,
  `// for one is noted here too, where it is defined, before that code loads.`,
  `{`,
  `  const owner = (o, name) => { while (o && !Object.prototype.hasOwnProperty.call(o, name)) o = Object.getPrototypeOf(o); return o; };`,
  `  const note = (o, name, directive) => {`,
  `    const at = owner(o, name);`,
  `    const was = at && at[name];`,
  `    if (typeof was !== "function") return;`,
  `    const noted = new Proxy(was, {`,
  `      apply(t, self_, args) { blocked.add(directive); return Reflect.apply(t, self_, args); },`,
  `      construct(t, args, nt) { blocked.add(directive); return Reflect.construct(t, args, nt); },`,
  `    });`,
  `    Object.defineProperty(at, name, { value: noted, writable: true, configurable: true, enumerable: false });`,
  `  };`,
  `  note(self, "fetch", "connect-src");`,
  `  note(self, "WebSocket", "connect-src");`,
  `  note(self, "EventSource", "connect-src");`,
  `  note(self, "WebTransport", "connect-src");`,
  `  note(self, "importScripts", "script-src");`,
  `  if (self.XMLHttpRequest) note(self.XMLHttpRequest.prototype, "send", "connect-src");`,
  `}`,
  ``,
];

/** The generated driver for one policy file: chant's driver (`plan-policy/sandbox.ts`), with a worker's message port for its IPC channel. */
export function ownPolicyDriverSource(file: string): string {
  const lit = JSON.stringify;
  return [
    `import { planPoliciesOf, evaluatePlanPolicies, PlanPolicyError } from "@intentius/chant/plan-policy";`,
    `import { esModuleNamespace } from ${lit(`/node_modules/@intentius/chant/${CHANT_DRIVER_INTEROP}`)};`,
    ``,
    ...WORKER_GUARD,
    `const FILE = ${lit(file)};`,
    ``,
    `let port;`,
    `let plan;`,
    ``,
    `function describe(err) {`,
    `  try {`,
    `    if (err instanceof PlanPolicyError) return String(err.message);`,
    `    return "loading " + FILE + ": " + String(err instanceof Error ? err.message : err);`,
    `  } catch {`,
    `    return "the policy threw something that cannot be shown";`,
    `  }`,
    `}`,
    ``,
    `async function run() {`,
    `  let result;`,
    `  try {`,
    `    const found = planPoliciesOf(esModuleNamespace(await import(${lit(`${FOLDER}/${file}`)})), FILE);`,
    `    if (found.length === 0) throw new Error("the file exports no plan policy; export one made with policy(), or move a helper into a subdirectory");`,
    `    const doc = plan;`,
    `    plan = undefined;`,
    `    const verdict = await evaluatePlanPolicies(found, doc);`,
    `    const copy = (xs) => xs.map((e) => ({ rule: String(e.rule), resource: String(e.resource), message: String(e.message) }));`,
    `    result = { ok: true, verdict: { denials: copy(verdict.denials), warnings: copy(verdict.warnings) } };`,
    `  } catch (err) {`,
    `    result = { ok: false, error: describe(err) };`,
    `  }`,
    `  // A blocked request is reported as a task of its own: give it one.`,
    `  await new Promise((r) => later(r, 20));`,
    `  send.call(port, { kind: "behold-policy-answer", ...result, blocked: [...blocked] });`,
    `}`,
    ``,
    `function onRequest(e) {`,
    `  unlisten.call(self, "message", onRequest);`,
    `  const request = e.data;`,
    `  if (!request || request.kind !== "behold-policy-request" || !e.ports[0]) return;`,
    `  port = e.ports[0];`,
    `  plan = request.plan;`,
    `  request.plan = undefined;`,
    `  later(run, 0);`,
    `}`,
    `listen.call(self, "message", onRequest);`,
  ].join("\n");
}

/** Bundle each entry of `input` with its driver, one self-contained classic worker script per policy file, in order. */
export async function bundleOwnPolicies(esbuild: EsbuildLike, lib: PolicyLib, input: OwnPolicyInput, isBuiltin: (name: string) => boolean): Promise<OwnBuildAnswer> {
  const root = normalizePath(`${FOLDER}/${input.root}`);
  const folderFiles = new Map(Object.entries(input.files).map(([p, t]) => [normalizePath(`${FOLDER}/${p}`), t]));
  const drivers = new Map(input.entries.map((f, i) => [`${DRIVERS}/${i}.js`, ownPolicyDriverSource(f)]));
  const libFiles = new Map(Object.entries(lib.files));
  const places = [root, ...lib.packages, DRIVERS];
  const textOf = (p: string) => drivers.get(p) ?? folderFiles.get(p) ?? libFiles.get(p);
  const shown = (p: string | undefined) => (p ? shownPath(p) : p);
  const serve = (importer: string | undefined, what: string) => ({
    errors: [{ text: `${SERVE_MARK}${shown(importer) ?? "the policy"} runs with \`behold serve\`: it imports ${what}, which this page does not carry` }],
  });

  const plugin = {
    name: "behold-own-policy-guard",
    setup(b: { onResolve: (o: { filter: RegExp }, f: (a: ResolveArgs) => unknown) => void; onLoad: (o: { filter: RegExp }, f: (a: LoadArgs) => unknown) => void }) {
      b.onResolve({ filter: /.*/ }, (args) => {
        const importer = args.importer || undefined;
        const verdict = admitImport(args.path, importer, { kind: args.kind, attributes: args.with, isBuiltin });
        if (!verdict.admitted) return { errors: [{ text: refusalText(WHAT, shownPath(args.path), shown(importer), verdict.reason) }] };
        if (verdict.kind === "entry") return { path: args.path, namespace: "file" };
        if (verdict.kind === "builtin") return serve(importer, `${args.path}, a Node built-in`);
        if (verdict.kind === "package") {
          const at = lib.specifiers[args.path];
          if (at) return { path: at, namespace: "file" };
          const chant = /^@intentius\/chant(-[a-z0-9-]+)?$/.test(verdict.packageName ?? "");
          return serve(importer, chant ? args.path : `${args.path}, a package other than chant's`);
        }
        const at = normalizePath(args.path.startsWith("/") ? args.path : `${args.resolveDir || dirOf(importer ?? "/")}/${args.path}`);
        const found = candidates(at).find((c) => textOf(c) !== undefined);
        return { path: found ?? at, namespace: "file" };
      });
      b.onLoad({ filter: /.*/ }, (args) => {
        const verdict = admitFile(args.path, { namespace: args.namespace, importType: args.with?.type, places });
        if (!verdict.admitted) return { errors: [{ text: refusalText(WHAT, shownPath(args.path), undefined, verdict.reason) }] };
        const text = textOf(args.path);
        if (text === undefined) return { errors: [{ text: `${shownPath(args.path)} could not be read: the page did not read it from the picked folder` }] };
        const json = args.with?.type === "json";
        return { contents: text, loader: json ? "json" : (LOADERS[extOf(args.path)] ?? "js"), resolveDir: dirOf(args.path) };
      });
    },
  };

  try {
    const r = await esbuild.build({
      entryPoints: Object.fromEntries([...drivers.keys()].map((p, i) => [`p${i}`, p])),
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
    const out = r.outputFiles ?? [];
    const bundles = input.entries.map((file, i) => ({ file, code: out.find((o) => o.path.endsWith(`/p${i}.js`))?.text ?? "" }));
    const missing = bundles.find((x) => !x.code);
    if (missing) return { ok: false, serve: false, error: `${missing.file} could not be bundled: esbuild wrote no file for it` };
    return { ok: true, bundles };
  } catch (e) {
    const errors = (e as { errors?: Array<{ text?: string }> }).errors;
    const texts = Array.isArray(errors) && errors.length ? errors.map((x) => x.text ?? "the policy could not be bundled") : [e instanceof Error ? e.message : String(e)];
    const servable = texts.filter((t) => t.startsWith(SERVE_MARK));
    if (servable.length) return { ok: false, serve: true, error: shownPath(servable[0]!) };
    return { ok: false, serve: false, error: texts.map(shownPath).join("\n") };
  }
}

interface ResolveArgs {
  path: string;
  importer: string;
  kind: string;
  resolveDir: string;
  with?: Record<string, string>;
}
interface LoadArgs {
  path: string;
  namespace: string;
  with?: Record<string, string>;
}
