/**
 * behold#1345: the chant project reader in Node, for the tests and the
 * goldens: the bundle the page builds, built with Node's esbuild from the same
 * carried files, and run in a `node:vm` context that holds the few web globals
 * the page's sandbox has.
 */
import { isBuiltin } from "node:module";
import vm from "node:vm";
import * as esbuild from "esbuild";
import type { ProjectReader } from "../../src/folder-page/chant-readers.ts";
import { projectReader } from "../../src/folder-page/project.ts";
import { bundleProject } from "../../src/folder-page/project-build.ts";
import type { FileAnswer } from "../../src/folder-page/sandbox-frame.ts";
import { projectLib, type ProjectLib } from "./project-lib.ts";

/** Run one bundle as the sandbox's worker does: post the request, take the one answer. */
export async function runInContext(file: string, code: string): Promise<FileAnswer[]> {
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  const g: Record<string, unknown> = {
    addEventListener: (k: string, f: (e: unknown) => void) => void (listeners.get(k) ?? listeners.set(k, new Set()).get(k)!).add(f),
    removeEventListener: (k: string, f: (e: unknown) => void) => void listeners.get(k)?.delete(f),
    MessagePort: class {
      postMessage(m: unknown): void {
        (this as unknown as { answer: (m: unknown) => void }).answer(m);
      }
    },
    setTimeout, clearTimeout, structuredClone, btoa, atob, TextEncoder, TextDecoder, URL, URLSearchParams, console,
  };
  g.self = g;
  vm.createContext(g);
  vm.runInContext(code, g, { filename: `${file}.bundle.js` });
  const answer = await new Promise<{ ok: boolean; verdict?: unknown; error?: unknown }>((ok) => {
    const port = Object.assign(new (g.MessagePort as new () => object)(), { answer: ok });
    for (const f of [...(listeners.get("message") ?? [])]) f({ data: { kind: "behold-policy-request", plan: null }, ports: [port] });
  });
  return [answer.ok ? { file, ok: true, verdict: answer.verdict } : { file, ok: false, error: String(answer.error) }];
}

let held: Promise<ProjectLib> | undefined;

/** The reader over the directory `folder`, with chant's parts built from `root`'s install or the local checkout. */
export function nodeProjectReader(root: string, folder: string): ProjectReader {
  const lib = (): Promise<ProjectLib> => (held ??= projectLib(root));
  return projectReader(folder, {
    lexicons: async () => new Set(Object.keys((await lib()).index.specifiers).flatMap((s) => /^@intentius\/chant-lexicon-([a-z0-9-]+)\/graph-hooks$/.exec(s)?.[1] ?? [])),
    build: async (input) => {
      const l = await lib();
      return bundleProject(esbuild as never, l.index, async (f) => l.files.get(f) ?? "", input, isBuiltin);
    },
    run: runInContext,
  });
}
