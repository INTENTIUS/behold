/// <reference lib="dom" />
/**
 * behold#1324: policy-build.js, the worker that bundles a person's own
 * policies on the folder page. The page starts it the first time an own
 * policy is checked (src/folder-page/own-policy.ts); until then neither it
 * nor esbuild's WebAssembly is requested.
 *
 * It runs at the page's own origin under the page's content security policy
 * and runs no code from the folder: it reads the policy files as text and
 * bundles them with esbuild-wasm (src/folder-page/own-policy-build.ts). It
 * fetches one file, esbuild.wasm.gz, from the page's origin, inflates it and
 * starts esbuild in this worker (`worker: false`, so esbuild starts no worker
 * of its own). The bundles go back to the page, which runs them in the
 * sandboxed frame.
 */
import * as esbuild from "esbuild-wasm";
import { ESBUILD_WASM_GZ, bundleOwnPolicies, type OwnBuildAnswer, type OwnPolicyInput, type PolicyLib } from "./own-policy-build.ts";

declare const __BEHOLD_POLICY_LIB__: PolicyLib;
declare const __NODE_BUILTINS__: string[];

const builtins = new Set(__NODE_BUILTINS__);
let started: Promise<void> | undefined;

async function start(): Promise<void> {
  const res = await fetch(`./${ESBUILD_WASM_GZ}`);
  if (!res.ok || !res.body) throw new Error(`${ESBUILD_WASM_GZ} answered ${res.status}`);
  const bytes = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  await esbuild.initialize({ wasmModule: await WebAssembly.compile(bytes), worker: false });
}

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; input: OwnPolicyInput }>) => void) | null; postMessage(data: unknown): void };

scope.onmessage = async (e) => {
  const { id, input } = e.data;
  let answer: OwnBuildAnswer;
  try {
    started ??= start();
    await started;
    answer = await bundleOwnPolicies(esbuild as never, __BEHOLD_POLICY_LIB__, input, (name) => builtins.has(name));
  } catch (err) {
    started = undefined;
    answer = { ok: false, serve: false, error: `the policies could not be bundled: ${err instanceof Error ? err.message : String(err)}` };
  }
  scope.postMessage({ id, answer });
};
