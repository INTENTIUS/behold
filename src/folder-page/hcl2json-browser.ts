/// <reference lib="dom" />
/**
 * behold#1319: `@cdktn/hcl2json` for the folder page. The package's own
 * bridge loads its WebAssembly parser with `fs-extra`, `zlib` and Node's Go
 * glue; this one runs the same `main.wasm.gz` in the page.
 *
 * src/folder-page/main.ts hands this module to chant's browser entry as the
 * reader's parser; the bundle never loads the package's own bridge. The parser's two halves are files of the bundle,
 * fetched from the page's own origin when the first file is parsed:
 * `wasm_exec.js`, Go's browser glue from the package, and `main.wasm.gz`,
 * the package's parser, inflated with `DecompressionStream`. Nothing else is
 * requested, and the folder's text never leaves the page: it goes into the
 * parser as a string.
 *
 * `parse`, `getReferencesInExpression` and `getExpressionAst` answer as the
 * package's do; the reference walk is the package's own code.
 */
import { findAllReferencesInAst } from "@cdktn/hcl2json/build/references.js";
import { wrapTerraformExpression } from "@cdktn/hcl2json/build/util.js";

/** Where the two files are, relative to the page. */
export const WASM_EXEC_FILE = "wasm_exec.js";
export const WASM_FILE = "main.wasm.gz";

type Callback = (err: unknown, ...out: unknown[]) => void;
type Bridge = Record<string, (...args: unknown[]) => void>;

interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

let started: Promise<Bridge> | undefined;

/** Load Go's glue as a classic script of the bundle, once. */
function loadGlue(base: string): Promise<void> {
  const g = globalThis as unknown as { Go?: unknown; document?: Document };
  if (g.Go) return Promise.resolve();
  const worker = globalThis as unknown as { importScripts?: (...urls: string[]) => void };
  if (!g.document && worker.importScripts) {
    worker.importScripts(new URL(WASM_EXEC_FILE, base).href);
    return Promise.resolve();
  }
  return new Promise((ok, no) => {
    const s = g.document!.createElement("script");
    s.src = new URL(WASM_EXEC_FILE, base).href;
    s.onload = () => ok();
    s.onerror = () => no(new Error(`the HCL parser's glue (${WASM_EXEC_FILE}) did not load`));
    g.document!.head.appendChild(s);
  });
}

/** The parser's bytes: `main.wasm.gz` inflated in the page (a host that already inflated it is taken as it is). */
async function wasmBytes(base: string): Promise<ArrayBuffer> {
  const res = await fetch(new URL(WASM_FILE, base).href);
  if (!res.ok) throw new Error(`the HCL parser (${WASM_FILE}) answered ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw.buffer as ArrayBuffer;
  const inflated = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(inflated).arrayBuffer();
}

function bridge(): Promise<Bridge> {
  if (!started) {
    started = (async () => {
      const base = (globalThis as unknown as { document?: Document }).document?.baseURI ?? String(globalThis.location);
      const [, bytes] = await Promise.all([loadGlue(base), wasmBytes(base)]);
      const Go = (globalThis as unknown as { Go: new () => GoRuntime }).Go;
      const go = new Go();
      const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
      const root: Bridge = {};
      // The Go side reads its exports' holder off Node's `global`, which a page names `globalThis`.
      const g = globalThis as unknown as { global?: unknown; __parse_terraform_config_wasm__: Bridge };
      if (g.global === undefined) g.global = globalThis;
      g.__parse_terraform_config_wasm__ = root;
      void go.run(instance);
      // The Go side fills `root` as it starts; wait for its first export.
      for (let i = 0; !root.parse && i < 200; i++) await new Promise((r) => setTimeout(r, 5));
      if (!root.parse) throw new Error("the HCL parser started but exported nothing");
      return root;
    })();
    started.catch(() => {
      started = undefined;
    });
  }
  return started;
}

async function call(name: string, ...args: unknown[]): Promise<string> {
  const root = await bridge();
  const fn = root[name];
  if (typeof fn !== "function") throw new Error(`There is nothing defined with the name "${name}"`);
  return new Promise((ok, no) => {
    const cb: Callback = (err, ...out) => (err ? no(new Error(String(err))) : ok(out[0] as string));
    fn.apply(undefined, [...args, cb]);
  });
}

/** The HCL of one file as hcl2json's JSON tree. */
export async function parse(filename: string, contents: string): Promise<Record<string, unknown>> {
  return JSON.parse(await call("parse", filename, contents));
}

/** An expression's syntax tree, or null. */
export async function getExpressionAst(filename: string, expression: string): Promise<unknown> {
  const ast = JSON.parse(await call("getExpressionAst", filename, expression));
  return ast || null;
}

/** The references in an expression, positioned in the expression as given (the package's own walk). */
export async function getReferencesInExpression(filename: string, expression: string): Promise<Array<{ value: string; startPosition: number; endPosition: number }>> {
  let offset = 0;
  let quoted = expression;
  if (!expression.startsWith('"')) {
    quoted = `"${expression}"`;
    offset = 1;
  }
  const { wrap, wrapOffset } = wrapTerraformExpression(quoted);
  offset += wrapOffset;
  const ast = await getExpressionAst(filename, wrap);
  if (!ast) return [];
  const refs = findAllReferencesInAst(expression, ast as never) as Array<{ value: string; startPosition: number; endPosition: number }>;
  if (wrap === expression) return refs;
  return refs.map((r) => ({ ...r, startPosition: r.startPosition - offset, endPosition: r.endPosition - offset }));
}
