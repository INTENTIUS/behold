/**
 * behold#1345: the page's renderers in Node, for the tests and the goldens:
 * the same kustomize.wasm.gz and helm.wasm.gz (dist-wasm/), called through the
 * same adapter (src/folder-page/render.ts).
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import type { Renderers } from "../../src/folder-page/chant-readers.ts";
import { HELM_WASM_GZ, KUSTOMIZE_WASM_GZ, renderersOver } from "../../src/folder-page/render.ts";
import { helmTemplate, kustomizeBuild, type GoConstructor, type WasmFiles } from "../../src/folder-page/wasm-loader.ts";

function filesUnder(dir: string, into: WasmFiles = {}): WasmFiles {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== ".git") filesUnder(p, into);
    } else if (e.isFile()) into[p] = p.endsWith(".tgz") ? new Uint8Array(readFileSync(p)) : readFileSync(p, "utf8");
  }
  return into;
}

const started = new Map<string, Promise<void>>();
/** Start one renderer from dist-wasm/, once a process. */
function start(dist: string, gz: string): Promise<void> {
  let s = started.get(gz);
  if (!s) {
    s = (async () => {
      const g = globalThis as unknown as { Go?: GoConstructor };
      if (!g.Go) runInThisContext(readFileSync(join(dist, "wasm_exec.js"), "utf8"));
      const go = new g.Go!();
      const { instance } = await WebAssembly.instantiate(gunzipSync(readFileSync(join(dist, gz))), go.importObject);
      void go.run(instance);
    })();
    started.set(gz, s);
  }
  return s;
}

/** The renderers over the directory `folder`, or undefined when dist-wasm/ is not built. */
export function nodeRenderers(root: string, folder: string): Renderers | undefined {
  const dist = join(root, "dist-wasm");
  if (!existsSync(join(dist, KUSTOMIZE_WASM_GZ)) || !existsSync(join(dist, HELM_WASM_GZ))) return undefined;
  let files: WasmFiles | undefined;
  return renderersOver(async (what) => {
    await start(dist, what.tool === "helm" ? HELM_WASM_GZ : KUSTOMIZE_WASM_GZ);
    files ??= filesUnder(folder);
    return what.tool === "helm" ? helmTemplate(files, what.dir, { name: what.name }) : kustomizeBuild(files, what.dir, { enableHelm: what.enableHelm });
  });
}
