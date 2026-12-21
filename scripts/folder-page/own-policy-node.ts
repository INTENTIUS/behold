/**
 * behold#1324: the own-policy check's bundling step in Node, for tests that
 * drive src/folder-page/policy.ts without a browser. It bundles with Node's
 * esbuild and the chant modules the page carries, as policy-build.js does
 * with esbuild-wasm, and answers the same refusals. A policy that bundles is
 * not run: running needs the browser's sandboxed frame, which
 * src/folder-page-own-policy.test.ts drives.
 */
import { isBuiltin } from "node:module";
import * as esbuild from "esbuild";
import { runOwnPolicyCheck } from "../../src/folder-page/own-policy.ts";
import { bundleOwnPolicies, type PolicyLib } from "../../src/folder-page/own-policy-build.ts";
import type { OwnPolicyRunner } from "../../src/folder-page/policy.ts";
import { policyLib } from "./policy-lib.ts";

/** The runner: bundling as the page bundles; a bundle that builds answers that it was not run here. */
export function nodeOwnPolicyRunner(root: string): OwnPolicyRunner {
  let lib: Promise<PolicyLib> | undefined;
  return async (picked, plan, planRel, policyRoot, entries) =>
    runOwnPolicyCheck(picked, plan, planRel, policyRoot, entries, {
      build: async (input) => bundleOwnPolicies(esbuild, await (lib ??= policyLib(root)), input, isBuiltin),
      run: async () => ({ error: "an own policy is run in the browser's sandboxed frame, not in Node" }),
    });
}
