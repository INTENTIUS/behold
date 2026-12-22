/// <reference lib="dom" />
/**
 * behold#1345: project-build.js, the worker that bundles a chant project on
 * the folder page. The page starts it the first time a folder holds one
 * (src/folder-page/project.ts); until then neither it, nor esbuild's
 * WebAssembly, nor any file of chant-lib/ is requested.
 *
 * It runs no code from the folder: it reads the project's files as text and
 * bundles them (src/folder-page/project-build.ts). It fetches from the page's
 * own origin alone: esbuild.wasm.gz, chant-lib/index.json, and the files of
 * chant-lib/ the project's imports reach, each once.
 */
import * as esbuild from "esbuild-wasm";
import { ESBUILD_WASM_GZ } from "./own-policy-build.ts";
import { PROJECT_LIB_DIR, PROJECT_LIB_INDEX } from "./project-names.ts";
import { bundleProject, type ProjectBuildInput, type ProjectLibIndex } from "./project-build.ts";

declare const __NODE_BUILTINS__: string[];
const builtins = new Set(__NODE_BUILTINS__);

async function got(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res;
}

let started: Promise<void> | undefined;
async function start(): Promise<void> {
  const res = await got(`./${ESBUILD_WASM_GZ}`);
  const bytes = await new Response(res.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  await esbuild.initialize({ wasmModule: await WebAssembly.compile(bytes), worker: false });
}

let index: Promise<ProjectLibIndex> | undefined;
const files = new Map<string, Promise<string>>();
const libFile = (file: string): Promise<string> => {
  let f = files.get(file);
  if (!f) {
    files.set(file, (f = got(`./${PROJECT_LIB_DIR}/${file}`).then((r) => r.text())));
    f.catch(() => files.delete(file));
  }
  return f;
};

type Ask = { id: number; kind: "lexicons" } | { id: number; kind: "build"; input: ProjectBuildInput };
const scope = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage(data: unknown): void };

scope.onmessage = async (e) => {
  const m = e.data;
  try {
    index ??= got(`./${PROJECT_LIB_DIR}/${PROJECT_LIB_INDEX}`).then((r) => r.json() as Promise<ProjectLibIndex>);
    const lib = await index;
    if (m.kind === "lexicons") {
      const names = Object.keys(lib.specifiers).flatMap((s) => /^@intentius\/chant-lexicon-([a-z0-9-]+)\/graph-hooks$/.exec(s)?.[1] ?? []);
      return scope.postMessage({ id: m.id, answer: names });
    }
    started ??= start();
    await started;
    scope.postMessage({ id: m.id, answer: await bundleProject(esbuild as never, lib, libFile, m.input, (name) => builtins.has(name)) });
  } catch (err) {
    index = undefined;
    started = undefined;
    const error = `the project could not be bundled: ${err instanceof Error ? err.message : String(err)}`;
    scope.postMessage({ id: m.id, answer: { ok: false, error } });
  }
};
