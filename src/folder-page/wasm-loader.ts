/// <reference lib="dom" />
/**
 * Loads behold's renderers (kustomize.wasm.gz, helm.wasm.gz) and calls them.
 * It imports nothing and runs in a page and in Node.
 *
 * The caller loads Go's `wasm_exec.js` first and hands over its `Go`
 * constructor. The .wasm.gz is fetched from the URL given, which the page
 * resolves against its own origin, and inflated with `DecompressionStream`.
 */

export interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}
export type GoConstructor = new () => GoRuntime;

/** The files of the picked folder: absolute POSIX path to text, or bytes for a binary file (a chart archive). */
export type WasmFiles = Record<string, string | Uint8Array>;

export interface KustomizeOptions {
  /** `kustomize build --enable-helm`. A page inflates no chart, so a kustomization with `helmCharts` is refused either way. */
  enableHelm?: boolean;
}

export interface HelmOptions {
  /** The release name; the chart directory's name when unset. */
  name?: string;
  /** `default` when unset. */
  namespace?: string;
}

type Answer = { error?: string; yaml?: string; manifest?: string };
type Entry = (files: WasmFiles, dir: string, options: object) => Answer | undefined;

const loading = new Map<string, Promise<void>>();

async function wasmBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const raw = new Uint8Array(await res.arrayBuffer());
  // A host that already inflated it is taken as it is.
  if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw.buffer as ArrayBuffer;
  return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** Fetch, instantiate and start one renderer. A second call for the same URL answers with the first. */
export function loadGoWasm(url: string, exec: GoConstructor): Promise<void> {
  let started = loading.get(url);
  if (!started) {
    started = (async () => {
      const go = new exec();
      const { instance } = await WebAssembly.instantiate(await wasmBytes(url), go.importObject);
      // main() defines its function and then blocks in `select {}`, which keeps the instance.
      // The promise settles only if the program stops, and then the next load starts it again.
      const stopped = () => void loading.delete(url);
      go.run(instance).then(stopped, stopped);
    })();
    loading.set(url, started);
    started.catch(() => loading.delete(url));
  }
  return started;
}

function call(name: string, tool: string, files: WasmFiles, dir: string, options: object): Answer {
  const fn = (globalThis as unknown as Record<string, Entry | undefined>)[name];
  if (!fn) throw new Error(`the ${tool} renderer is not loaded`);
  let answer: Answer | undefined;
  try {
    answer = fn(files, dir, options);
  } catch (err) {
    throw new Error(`the ${tool} renderer stopped: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!answer) throw new Error(`the ${tool} renderer stopped`);
  if (answer.error !== undefined) throw new Error(answer.error);
  return answer;
}

/** What `kustomize build <dir>` prints. Load kustomize.wasm.gz first. */
export function kustomizeBuild(files: WasmFiles, dir: string, options: KustomizeOptions = {}): string {
  return call("beholdKustomizeBuild", "kustomize", files, dir, options).yaml!;
}

/** What `helm template <name> <chartDir>` prints. Load helm.wasm.gz first. */
export function helmTemplate(files: WasmFiles, chartDir: string, options: HelmOptions = {}): string {
  return call("beholdHelmTemplate", "helm", files, chartDir, options).manifest!;
}
