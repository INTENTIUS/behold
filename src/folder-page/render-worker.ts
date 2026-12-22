/// <reference lib="dom" />
/**
 * behold#1345: render.js, the worker the folder page builds kustomizations and
 * templates charts in, so a large chart does not freeze the page. It is sent
 * the picked files once, then a render at a time (./render.ts). It loads Go's
 * glue, `wasm_exec.js`, and each renderer's `.wasm.gz` at the first render that
 * needs it, from the page's own origin, and requests nothing else.
 */
import { HELM_WASM_GZ, KUSTOMIZE_WASM_GZ, type RenderAsk } from "./render.ts";
import { helmTemplate, kustomizeBuild, loadGoWasm, type GoConstructor, type WasmFiles } from "./wasm-loader.ts";

declare function importScripts(...urls: string[]): void;
const scope = self as unknown as { onmessage: ((e: MessageEvent<{ files: WasmFiles } | { id: number; what: RenderAsk }>) => void) | null; postMessage(data: unknown): void; Go?: GoConstructor };

let files: WasmFiles = {};
const load = (gz: string): Promise<void> => {
  if (!scope.Go) importScripts("./wasm_exec.js");
  return loadGoWasm(`./${gz}`, scope.Go!);
};

scope.onmessage = async (e) => {
  if ("files" in e.data) {
    files = e.data.files;
    return;
  }
  const { id, what } = e.data;
  try {
    await load(what.tool === "helm" ? HELM_WASM_GZ : KUSTOMIZE_WASM_GZ);
    scope.postMessage({ id, text: what.tool === "helm" ? helmTemplate(files, what.dir, { name: what.name }) : kustomizeBuild(files, what.dir, { enableHelm: what.enableHelm }) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
