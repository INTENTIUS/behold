/// <reference lib="dom" />
/**
 * behold#1345: the renderers chant's readers are handed on the page. A
 * kustomization is built and a chart is templated by kustomize's and Helm's
 * own libraries, compiled to WebAssembly (wasm/), in a worker
 * (src/folder-page/render-worker.ts).
 *
 * chant asks for a render as it would run the binary: the command `kustomize
 * build '<dir>'`, with `--enable-helm` when the config asks for it, or helm's
 * arguments. The worker, and each renderer's file, are requested at the first
 * render: a folder with no kustomization and no chart loads neither.
 *
 * Nothing is fetched for a render. A remote base, a chart to download and a
 * plugin fail it, and the member says why.
 */
import type { Renderers } from "./chant-readers.ts";
import type { WasmFiles } from "./wasm-loader.ts";

/** The worker, a file of the bundle. */
export const RENDER_JS = "render.js";
/** The renderers, gzipped. */
export const KUSTOMIZE_WASM_GZ = "kustomize.wasm.gz";
export const HELM_WASM_GZ = "helm.wasm.gz";

export type RenderAsk = { tool: "kustomize"; dir: string; enableHelm: boolean } | { tool: "helm"; name: string; dir: string };

/** The kustomize command chant would run, taken apart. The directory is quoted for a shell. */
export function kustomizeAsk(command: string): RenderAsk | undefined {
  const m = /^(?:kustomize build|kubectl kustomize)\s+(?:(--enable-helm)\s+)?('(?:[^']|'\\'')*'|\S+)((?:\s+--[\w-]+(?:=\S+)?)*)\s*$/.exec(command);
  if (!m) return undefined;
  const dir = m[2]!.startsWith("'") ? m[2]!.slice(1, -1).split(`'\\''`).join("'") : m[2]!;
  return { tool: "kustomize", dir, enableHelm: !!m[1] || /--enable-helm\b/.test(m[3] ?? "") };
}

/** helm's arguments, taken apart: `template <name> <dir>`. */
export function helmAsk(args: readonly string[]): RenderAsk | undefined {
  return args[0] === "template" && args.length === 3 ? { tool: "helm", name: args[1]!, dir: args[2]! } : undefined;
}

/** A renderer's message as chant may read it: chant takes "not found", "ENOENT" and "127" for a machine without the binary. A 127 in an address keeps its look, with an invisible break in it. */
export function renderFailure(text: string): string {
  return text.replace(/\bENOENT\b/g, "no such file").replace(/\bnot found\b/gi, "missing").replace(/127/g, "1\u200B27");
}

/** The renderers over an `ask` that answers a manifest or throws. */
export function renderersOver(ask: (what: RenderAsk) => Promise<string>): Renderers {
  const run = async (what: RenderAsk | undefined, asked: string): Promise<{ stdout: string }> => {
    if (!what) throw new Error(`this page does not run \`${asked}\``);
    try {
      return { stdout: await ask(what) };
    } catch (e) {
      throw new Error(renderFailure(e instanceof Error ? e.message : String(e)));
    }
  };
  return {
    kustomize: (command) => run(kustomizeAsk(command), command),
    helm: (args) => run(helmAsk(args), `helm ${args.join(" ")}`),
  };
}

let worker: Worker | undefined;
let sent: WasmFiles | undefined;
let nextId = 0;

/** The renderers over the picked files, or undefined in a page built without them. */
export function pageRenderers(files: WasmFiles): Renderers | undefined {
  const flag = (globalThis as { __BEHOLD_FOLDER__?: { renderers?: boolean } }).__BEHOLD_FOLDER__;
  if (!flag?.renderers) return undefined;
  return renderersOver(
    (what) =>
      new Promise((ok, no) => {
        if (!worker) {
          worker = new Worker(`./${RENDER_JS}`);
          sent = undefined;
        }
        const w = worker;
        if (sent !== files) w.postMessage({ files });
        sent = files;
        const id = ++nextId;
        const end = () => {
          w.removeEventListener("message", onMessage);
          w.removeEventListener("error", onError);
        };
        const onMessage = (e: MessageEvent<{ id: number; text?: string; error?: string }>) => {
          if (e.data?.id !== id) return;
          end();
          if (e.data.text !== undefined) ok(e.data.text);
          else no(new Error(e.data.error ?? "the renderer gave no answer"));
        };
        const onError = (e: ErrorEvent) => {
          e.preventDefault();
          end();
          w.terminate();
          if (worker === w) worker = undefined;
          no(new Error(`the render worker failed: ${e.message || "no reason given"}`));
        };
        w.addEventListener("message", onMessage);
        w.addEventListener("error", onError);
        w.postMessage({ id, what });
      }),
  );
}
