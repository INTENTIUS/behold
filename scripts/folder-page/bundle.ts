/**
 * behold#1319: the folder page as a static bundle, ready for
 * `npx wrangler deploy` as the assets-only Worker `behold-folder`.
 *
 *   just folder-page-bundle                   into dist-folder-page/
 *   npx tsx scripts/folder-page/bundle.ts [--out <dir>]
 *
 * A person opens the page, picks a folder of Terraform or OpenTofu files
 * with the browser's folder picker, and the page draws the graph `behold
 * serve` draws for that folder, read in the page. The Worker serves files
 * and runs no code; no request carries a file.
 *
 * The bundle:
 *
 *   index.html, *.js, icons/, ...   the SPA (web/), as `behold export` copies it,
 *                                   with folder-flag.js loaded ahead of the app
 *   folder-flag.js                  turns on folder mode (web/folder-mode.js) and
 *                                   names the chant release the reader is from
 *   folder.js                       src/folder-page/main.ts and what it imports,
 *                                   bundled: chant's Terraform reader and graph IR,
 *                                   behold's root probe, passes and painter
 *   policy-sets.js                  the Policy tab's worker (src/folder-page/policy-worker.ts):
 *                                   the terraform lexicon's four ready-made rule sets,
 *                                   chant's plan-policy evaluator and behold's redaction,
 *                                   requested at the first check (behold#1323)
 *   own-policy.js                   behold#1324: a person's own TypeScript policies
 *                                   (src/folder-page/own-policy.ts), loaded by folder.js
 *                                   the first time a policy path holds one
 *   policy-build.js, esbuild.wasm.gz
 *                                   the worker that bundles them with esbuild-wasm and
 *                                   chant's admission rules, with the chant modules a
 *                                   policy may import (scripts/folder-page/policy-lib.ts),
 *                                   requested at the first own check
 *   sandbox.html                    the sandboxed frame they run in, its one script
 *                                   inline (src/folder-page/sandbox-frame.ts) and allowed
 *                                   by its hash in the frame's own policy (SANDBOX_CSP)
 *   wasm_exec.js, main.wasm.gz      the HCL parser, as @cdktn/hcl2json ships it
 *   LICENSE, THIRD_PARTY.md, licenses/, wrangler.jsonc, .assetsignore
 *   _headers                        the content security policy every file is
 *                                   served with (FOLDER_PAGE_CSP), and sandbox.html's
 *                                   own in its place
 *
 * folder.js is built from chant's browser entry,
 * `@intentius/chant-lexicon-terraform/browser`, and chant's other modules by
 * subpath. None imports a Node built-in, so the build has no alias for one:
 * the page hands the entry its own file system (chant's `memoryFs` over the
 * picked folder) and its own HCL parser, a browser parser over the same
 * WebAssembly (src/folder-page/hcl2json-browser.ts). Any Node built-in in
 * the bundle fails the build, naming the import chain.
 *
 * Refused when the installed chant or terraform lexicon is not the release
 * src/chant-release.ts names, so the footer's versions are the reader's.
 */
import { createHash } from "node:crypto";
import { builtinModules } from "node:module";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { build, type Metafile, type Plugin } from "esbuild";
import { CHANT_RELEASE } from "../../src/chant-release.ts";
import { POLICY_BUILD_JS, SANDBOX_HTML, SANDBOX_PATH } from "../../src/folder-page/own-policy.ts";
import { OWN_POLICY_JS } from "../../src/folder-page/policy.ts";
import { ESBUILD_WASM_GZ } from "../../src/folder-page/own-policy-build.ts";
import { policyLib } from "./policy-lib.ts";
import { GRAPHDB_WEB_FILES, copyNotices } from "../../src/export.ts";
import { resolvedPackage } from "../../src/terraform-member.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const WEB = join(ROOT, "web");
const ENTRY = "src/folder-page/main.ts";
const POLICY_ENTRY = "src/folder-page/policy-worker.ts";
const OWN_ENTRY = "src/folder-page/own-policy.ts";
const BUILD_ENTRY = "src/folder-page/policy-build-worker.ts";
const FRAME_ENTRY = "src/folder-page/sandbox-frame.ts";

export const DEFAULT_OUT = "dist-folder-page";
export const WORKER_NAME = "behold-folder";
/** The wrangler the check serves the bundle with and the deploy recipe runs, pinned (the ask demo's). */
export const WRANGLER_VERSION = "4.156.2";
export const FOLDER_JS = "folder.js";
/** behold#1323: the policy worker, a file of its own (src/folder-page/policy.ts names it too). */
export const POLICY_SETS_JS = "policy-sets.js";
/** behold#1324: the files a person's own policies need, requested at the first own check. */
export { OWN_POLICY_JS, POLICY_BUILD_JS, SANDBOX_HTML, SANDBOX_PATH, ESBUILD_WASM_GZ };
export const ESBUILD_WASM = "esbuild-wasm";
export const FLAG_JS = "folder-flag.js";
export const WASM_EXEC_JS = "wasm_exec.js";
export const WASM_GZ = "main.wasm.gz";
export const TERRAFORM_LEXICON = "@intentius/chant-lexicon-terraform";
export const HCL_PARSER = "@cdktn/hcl2json";
/**
 * Ceilings `just folder-page-check` holds the bundle to: each is the size measured on chant 0.124.136, terraform
 * lexicon 0.124.111 and esbuild-wasm 0.28.2 (behold#1319, all four phases), with about a tenth of headroom.
 */
export const LIMITS = {
  /** Measured 879.2 KB minified and 256.9 KB gzipped. */
  folderJsMinified: 970 * 1000,
  folderJsGzipped: 285 * 1000,
  /** behold#1323: the four sets with the evaluator and the redaction, measured 197.1 KB minified and 46.4 KB gzipped; #1319 caps the file at 60 KB gzipped. */
  policySetsMinified: 220 * 1000,
  policySetsGzipped: 52 * 1000,
  /** @cdktn/hcl2json 0.24.0's parser, byte for byte: 1.92 MB. */
  wasm: 2.1 * 1000 * 1000,
  /** behold#1324: the page's half of an own check (10.7 KB), the build worker with esbuild's JavaScript and the chant modules a policy may import (521.7 KB, 111.2 KB gzipped), and esbuild's WebAssembly gzipped (0.28.2: 3.75 MB). */
  ownPolicyJsMinified: 13 * 1000,
  policyBuildMinified: 575 * 1000,
  policyBuildGzipped: 125 * 1000,
  esbuildWasmGz: 4.1 * 1000 * 1000,
  /** The folder without the own-policy files above (7.25 MB), and with them (11.54 MB). */
  directory: 8 * 1000 * 1000,
  directoryWithOwnPolicies: 12.7 * 1000 * 1000,
  /** Cloudflare's limit on one static asset. */
  asset: 25 * 1024 * 1024,
} as const;

/** Names that would let the page write a file. folder.js holds none of them. */
export const WRITE_APIS = ["showSaveFilePicker", "createWritable", "removeEntry", "createSyncAccessHandle", '"readwrite"'] as const;

/**
 * The policy every file is served with. Nothing loads from outside the
 * bundle; the HCL parser compiles WebAssembly ('wasm-unsafe-eval') and needs
 * no eval; every script is a file of the bundle. Inline styles stay: the
 * painter's SVG carries them.
 */
export const FOLDER_PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** Cloudflare's `_headers` file: every path gets the policy. Wrangler reads it and does not serve it. */
/**
 * behold#1324: the policy sandbox.html is served with instead of the page's. The frame runs a person's own policy
 * code, so it may load nothing and connect nowhere: its one script is the inline one, by hash, with no 'self' (a
 * script or module load from the host could carry data in its address); a worker only from a `blob:` address, which
 * inherits this policy; no eval. `sandbox allow-scripts` keeps its origin opaque even when the file is opened on its
 * own, and only the page may frame it. The hash is of the script bundle.ts inlines.
 */
export function sandboxCsp(scriptHash: string): string {
  return [
    "default-src 'none'",
    `script-src 'sha256-${scriptHash}'`,
    "worker-src blob:",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    "sandbox allow-scripts",
  ].join("; ");
}

/**
 * Cloudflare's `_headers` file: every path gets the page's policy, and the frame's path (`/sandbox`, where Cloudflare
 * serves sandbox.html) its own in place of it: `/*` sorts first, and `!` detaches the header it set. Wrangler reads
 * it and does not serve it.
 */
export function headersFile(scriptHash?: string): string {
  const all = `/*\n  Content-Security-Policy: ${FOLDER_PAGE_CSP}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n`;
  return scriptHash === undefined ? all : `${all}/${SANDBOX_PATH}\n  ! Content-Security-Policy\n  Content-Security-Policy: ${sandboxCsp(scriptHash)}\n`;
}

/** The frame's script, its sha256 in base64, and the document that carries it. */
export function sandboxDocument(script: string): { html: string; hash: string } {
  const hash = createHash("sha256").update(script, "utf8").digest("base64");
  return { html: `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>policy sandbox</title></head><body><script>${script}</script></body></html>\n`, hash };
}

export class BundleRefusal extends Error {}

/** The versions the reader is built from, read from the installed packages. */
export interface ReaderVersions {
  chant: string;
  terraform: string;
  parser: string;
}

/** The installed chant and terraform lexicon, refused unless they are the release src/chant-release.ts names. */
export function readerVersions(from = join(ROOT, "src")): ReaderVersions {
  const chant = resolvedPackage("@intentius/chant", from)?.version;
  const terraform = resolvedPackage(TERRAFORM_LEXICON, from)?.version;
  const parser = resolvedPackage(HCL_PARSER, from)?.version;
  const want = { chant: CHANT_RELEASE.version, terraform: CHANT_RELEASE.lexicons[TERRAFORM_LEXICON] };
  const wrong = [
    chant !== want.chant ? `@intentius/chant is ${chant ?? "not installed"}, not ${want.chant}` : undefined,
    terraform !== want.terraform ? `${TERRAFORM_LEXICON} is ${terraform ?? "not installed"}, not ${want.terraform}` : undefined,
    parser === undefined ? `${HCL_PARSER} is not installed` : undefined,
  ].filter(Boolean);
  if (wrong.length) throw new BundleRefusal(`the installed reader is not the release src/chant-release.ts names (${wrong.join("; ")}); run npm ci`);
  return { chant: chant!, terraform: terraform!, parser: parser! };
}

/** The flag script: folder mode on, the page read-only, and the versions the footer names. */
export function flagScript(v: ReaderVersions): string {
  return `window.__BEHOLD_FOLDER__ = ${JSON.stringify({ chant: v.chant, terraform: v.terraform, parser: v.parser })};\nwindow.__BEHOLD_PUBLIC__ = true;\n`;
}

const BUILTIN = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

/** The import chain from the entry to `file`, through the metafile's inputs. */
export function chainTo(meta: Metafile, entry: string, file: string): string[] {
  const parent = new Map<string, string>();
  const queue = [entry];
  const seen = new Set(queue);
  while (queue.length) {
    const f = queue.shift()!;
    for (const i of meta.inputs[f]?.imports ?? []) {
      if (seen.has(i.path)) continue;
      seen.add(i.path);
      parent.set(i.path, f);
      queue.push(i.path);
    }
  }
  const chain = [file];
  while (parent.has(chain[0]!)) chain.unshift(parent.get(chain[0]!)!);
  return chain;
}

/** Bundle one entry for the browser. Returns the code, the metafile, and every Node built-in left in it with its chain. */
async function bundleEntry(root: string, entry: string, outfile: string, format: "esm" | "iife", define: Record<string, string> = {}): Promise<{ code: string; meta: Metafile; nodeImports: string[] }> {
  const found: Array<{ path: string; importer: string }> = [];
  const plugin: Plugin = {
    name: "folder-page-no-node",
    setup(b) {
      // The one redirect left. The terraform lexicon's reference catalog (behaviour/reference-catalog.js) imports
      // `RESOURCE_TYPE` from hcl/parse.js, the Node reader's module, which loads `node:fs`. The browser reader's
      // module (hcl/portable/parse.js) exports the same constant and loads nothing from Node.
      b.onResolve({ filter: /^\.\.\/hcl\/parse\.js$/ }, (args) =>
        /chant-lexicon-terraform\/dist\/behaviour\//.test(args.importer) ? { path: join(dirname(args.importer), "..", "hcl", "portable", "parse.js") } : undefined,
      );
      b.onResolve({ filter: /.*/ }, (args) => {
        if (!BUILTIN.has(args.path)) return undefined;
        found.push({ path: args.path, importer: args.importer });
        return { path: args.path, external: true };
      });
    },
  };
  const r = await build({
    entryPoints: [join(root, entry)],
    absWorkingDir: root,
    bundle: true,
    format,
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
    metafile: true,
    legalComments: "none",
    logLevel: "error",
    outfile,
    plugins: [plugin],
    define,
  });
  const cwd = `${root}/`;
  const rel = (p: string) => (p.startsWith(cwd) ? p.slice(cwd.length) : p);
  const nodeImports = found.map((f) => `${f.path}  via  ${chainTo(r.metafile, entry, rel(f.importer)).join(" > ")}`);
  return { code: r.outputFiles[0]!.text, meta: r.metafile, nodeImports };
}

/** Bundle folder.js. Returns the code, the metafile, and every Node built-in left in it with its chain. */
export async function bundleFolderJs(root = ROOT): Promise<{ code: string; meta: Metafile; nodeImports: string[] }> {
  return bundleEntry(root, ENTRY, FOLDER_JS, "esm");
}

/** behold#1323: bundle policy-sets.js, the policy worker, as a classic worker script. */
export async function bundlePolicySetsJs(root = ROOT): Promise<{ code: string; meta: Metafile; nodeImports: string[] }> {
  return bundleEntry(root, POLICY_ENTRY, POLICY_SETS_JS, "iife");
}

/** behold#1324: own-policy.js, the page's half of an own check, loaded by folder.js. */
export async function bundleOwnPolicyJs(root = ROOT): Promise<{ code: string; meta: Metafile; nodeImports: string[] }> {
  return bundleEntry(root, OWN_ENTRY, OWN_POLICY_JS, "esm");
}

/** behold#1324: policy-build.js, the build worker, with the chant modules a policy may import and the names of Node's built-ins. */
export async function bundlePolicyBuildJs(root = ROOT): Promise<{ code: string; meta: Metafile; nodeImports: string[] }> {
  const lib = await policyLib(root);
  return bundleEntry(root, BUILD_ENTRY, POLICY_BUILD_JS, "iife", { __BEHOLD_POLICY_LIB__: JSON.stringify(lib), __NODE_BUILTINS__: JSON.stringify(builtinModules.flatMap((m) => [m, `node:${m}`])) });
}

/** behold#1324: the sandboxed frame's script, minified, to inline in sandbox.html. */
export async function bundleSandboxScript(root = ROOT): Promise<{ code: string; meta: Metafile; nodeImports: string[] }> {
  const r = await bundleEntry(root, FRAME_ENTRY, "sandbox-frame.js", "iife");
  return { ...r, code: r.code.trim() };
}

/** behold#1324: esbuild's WebAssembly, gzipped. */
export function esbuildWasmGz(root = ROOT): { bytes: Buffer; version: string } {
  const pkg = resolvedPackage(ESBUILD_WASM, join(root, "src"));
  if (!pkg) throw new BundleRefusal(`${ESBUILD_WASM} is not installed; run npm ci`);
  return { bytes: gzipSync(readFileSync(join(pkg.dir, "esbuild.wasm")), { level: 9 }), version: pkg.version };
}

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p));
    }
  };
  walk(dir);
  return out.sort();
}

/** Whether a web/ entry is part of the page: no tests, no type declarations, no fixtures, no graph-database pane. */
export function servesWebFile(name: string): boolean {
  if (name === "index.html" || name === "__fixtures__") return false;
  if (name.endsWith(".test.js") || name.endsWith(".d.ts")) return false;
  return !(GRAPHDB_WEB_FILES as readonly string[]).includes(name);
}

export interface BundleResult {
  out: string;
  files: Array<{ path: string; bytes: number }>;
  versions: ReaderVersions;
  folderJs: { bytes: number };
  policySetsJs: { bytes: number };
  policyBuildJs: { bytes: number };
  sandboxHash: string;
}

export async function buildFolderPageBundle(o: { out: string; root?: string }): Promise<BundleResult> {
  const root = o.root ?? ROOT;
  const versions = readerVersions(join(root, "src"));
  const js = await bundleFolderJs(root);
  if (js.nodeImports.length) throw new BundleRefusal(`${ENTRY} imports Node built-ins (${js.nodeImports.length}):\n  ${js.nodeImports.join("\n  ")}`);
  const writes = WRITE_APIS.filter((w) => js.code.includes(w));
  if (writes.length) throw new BundleRefusal(`${FOLDER_JS} names a file-writing API: ${writes.join(", ")}`);
  const sets = await bundlePolicySetsJs(root);
  if (sets.nodeImports.length) throw new BundleRefusal(`${POLICY_ENTRY} imports Node built-ins (${sets.nodeImports.length}):\n  ${sets.nodeImports.join("\n  ")}`);
  const setWrites = WRITE_APIS.filter((w) => sets.code.includes(w));
  if (setWrites.length) throw new BundleRefusal(`${POLICY_SETS_JS} names a file-writing API: ${setWrites.join(", ")}`);
  // behold#1324: a person's own policies.
  const own = await bundleOwnPolicyJs(root);
  const builder = await bundlePolicyBuildJs(root);
  const frame = await bundleSandboxScript(root);
  for (const [name, b] of [[OWN_POLICY_JS, own], [POLICY_BUILD_JS, builder], [SANDBOX_HTML, frame]] as const) {
    if (b.nodeImports.length) throw new BundleRefusal(`${name} imports Node built-ins (${b.nodeImports.length}):\n  ${b.nodeImports.join("\n  ")}`);
    const w = WRITE_APIS.filter((x) => b.code.includes(x));
    if (w.length) throw new BundleRefusal(`${name} names a file-writing API: ${w.join(", ")}`);
  }
  const sandbox = sandboxDocument(frame.code);
  const wasm = esbuildWasmGz(root);

  const out = resolve(o.out);
  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(WEB)) {
    if (servesWebFile(f)) cpSync(join(WEB, f), join(out, f), { recursive: true });
  }
  // The flag is a file the page loads ahead of the app's module, as `behold export`'s static.js is: script-src 'self' runs it.
  const html = readFileSync(join(WEB, "index.html"), "utf8").replace(/<\/head>/i, `  <script src="./${FLAG_JS}"></script>\n  </head>`);
  writeFileSync(join(out, "index.html"), html);
  writeFileSync(join(out, FLAG_JS), flagScript(versions));
  writeFileSync(join(out, FOLDER_JS), js.code);
  writeFileSync(join(out, POLICY_SETS_JS), sets.code);
  writeFileSync(join(out, OWN_POLICY_JS), own.code);
  writeFileSync(join(out, POLICY_BUILD_JS), builder.code);
  writeFileSync(join(out, ESBUILD_WASM_GZ), wasm.bytes);
  writeFileSync(join(out, SANDBOX_HTML), sandbox.html);
  const parser = resolvedPackage(HCL_PARSER, join(root, "src"))!;
  copyFileSync(join(parser.dir, "wasm", "wasm_exec.js"), join(out, WASM_EXEC_JS));
  copyFileSync(join(parser.dir, WASM_GZ), join(out, WASM_GZ));
  copyNotices(out, root);
  // esbuild-wasm ships in policy-build.js and esbuild.wasm.gz: its licence goes with it.
  copyFileSync(join(resolvedPackage(ESBUILD_WASM, join(root, "src"))!.dir, "LICENSE.md"), join(out, "licenses", "esbuild-wasm-LICENSE.md"));
  writeFileSync(join(out, "wrangler.jsonc"), `${JSON.stringify({ $schema: "node_modules/wrangler/config-schema.json", name: WORKER_NAME, compatibility_date: "2025-06-01", assets: { directory: "." } }, null, 2)}\n`);
  writeFileSync(join(out, ".assetsignore"), ".wrangler\n.assetsignore\nwrangler.jsonc\n");
  writeFileSync(join(out, "_headers"), headersFile(sandbox.hash));

  const files = filesUnder(out).map((path) => ({ path, bytes: statSync(join(out, path)).size }));
  const big = files.filter((f) => f.bytes > LIMITS.asset);
  if (big.length) throw new BundleRefusal(`over Cloudflare's 25 MiB for one asset: ${big.map((f) => `${f.path} (${f.bytes} bytes)`).join(", ")}`);
  return { out, files, versions, folderJs: { bytes: Buffer.byteLength(js.code) }, policySetsJs: { bytes: Buffer.byteLength(sets.code) }, policyBuildJs: { bytes: Buffer.byteLength(builder.code) }, sandboxHash: sandbox.hash };
}

async function main(argv: string[]): Promise<number> {
  const i = argv.indexOf("--out");
  const out = resolve(i >= 0 && argv[i + 1] ? argv[i + 1]! : join(ROOT, DEFAULT_OUT));
  const r = await buildFolderPageBundle({ out });
  const mib = (n: number) => `${(n / 1024 / 1024).toFixed(2)} MiB`;
  const total = r.files.reduce((s, f) => s + f.bytes, 0);
  const near = relative(process.cwd(), out);
  const at = near && !near.startsWith("..") ? near : out;
  process.stdout.write(
    `folder-page bundle → ${out}\n  ${r.files.length} files, ${mib(total)}; ${FOLDER_JS} ${(r.folderJs.bytes / 1024).toFixed(1)} KiB minified, ${POLICY_SETS_JS} ${(r.policySetsJs.bytes / 1024).toFixed(1)} KiB, ${POLICY_BUILD_JS} ${(r.policyBuildJs.bytes / 1024).toFixed(1)} KiB\n` +
      `  reader: @intentius/chant ${r.versions.chant}, ${TERRAFORM_LEXICON} ${r.versions.terraform}, ${HCL_PARSER} ${r.versions.parser}\n` +
      `  Check:  just folder-page-check ${at}\n` +
      `  Serve:  node scripts/serve-static.mjs ${at} 4714\n`,
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`folder-page bundle: ${e instanceof BundleRefusal ? e.message : ((e as Error).stack ?? String(e))}\n`);
      process.exit(e instanceof BundleRefusal ? 2 : 1);
    },
  );
}
