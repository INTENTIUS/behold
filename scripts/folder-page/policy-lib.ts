/**
 * behold#1324: the chant modules a person's own policy may import on the
 * folder page, gathered at build time into the policy build worker
 * (policy-build.js).
 *
 * `behold serve` bundles a policy with chant's own packages from disk. The
 * page has no disk, so it carries copies: every file reachable from the
 * entries below, as the installed packages hold it, at a virtual path
 * `/node_modules/<package>/<file>`, and the bare specifiers those files and a
 * policy may use, each mapped to the file it resolves to. In the page,
 * esbuild-wasm resolves a policy's imports against this map and nothing else
 * (src/folder-page/own-policy-build.ts), so a policy gets the same module
 * graph serve gives it, from the release src/chant-release.ts names.
 *
 * Refused when the closure leaves chant's two packages or reaches a Node
 * built-in, so what the page carries runs in a browser as it is.
 */
import { readFileSync, realpathSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { build, type Plugin } from "esbuild";
import { resolvedPackage } from "../../src/terraform-member.ts";
import { localChant, localChantConditions, localChantPlugins, localPackage } from "./local-chant.ts";
import { CHANT_DRIVER_INTEROP, type PolicyLib } from "../../src/folder-page/own-policy-build.ts";

/** The packages whose files the page carries. */
export const LIB_PACKAGES = ["@intentius/chant", "@intentius/chant-lexicon-terraform"] as const;

/** What a policy imports to write a plan policy, and the ready-made sets: the entries of the closure. */
export const LIB_ENTRIES = [
  "@intentius/chant/plan-policy",
  "@intentius/chant-lexicon-terraform/plan-policy",
  "@intentius/chant-lexicon-terraform/plan-rules",
  "@intentius/chant-lexicon-terraform/plan-rules/aws",
  "@intentius/chant-lexicon-terraform/plan-rules/azure",
  "@intentius/chant-lexicon-terraform/plan-rules/gcp",
  "@intentius/chant-lexicon-terraform/plan-rules/checkov",
] as const;

const BUILTIN = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

export class PolicyLibRefusal extends Error {}

/** The carried files and specifiers, read from the packages installed beside `root`. */
export async function policyLib(root: string): Promise<PolicyLib> {
  const from = join(root, "src");
  const local = localChant();
  const pkgs = LIB_PACKAGES.map((name) => {
    if (local) return { name, dir: realpathSync(localPackage(local.root, name)!.dir) };
    const p = resolvedPackage(name, from);
    if (!p) throw new PolicyLibRefusal(`${name} is not installed; run npm ci`);
    return { name, dir: realpathSync(p.dir) };
  });
  // A checkout's sources are TypeScript: the driver's import of the built file is answered by one that re-exports the source.
  const interopFile = local ? "src/module-interop.ts" : CHANT_DRIVER_INTEROP;
  const virtualOf = (real: string): string | undefined => {
    for (const p of pkgs) {
      const rel = relative(p.dir, real);
      if (rel && !rel.startsWith("..") && !rel.startsWith(sep)) return `/node_modules/${p.name}/${rel.split(sep).join("/")}`;
    }
    return undefined;
  };
  const specifiers: Record<string, string> = {};
  const files: Record<string, string> = {};
  const outside: string[] = [];
  const plugin: Plugin = {
    name: "folder-page-policy-lib",
    setup(b) {
      b.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData?.libResolved) return undefined;
        if (args.path === "policy-lib-entry") return { path: "policy-lib-entry", namespace: "policy-lib" };
        if (BUILTIN.has(args.path)) {
          outside.push(`${args.path} (a Node built-in, from ${args.importer})`);
          return { path: args.path, external: true };
        }
        if (args.path.startsWith(".") || args.path.startsWith("/")) return undefined;
        const r = await b.resolve(args.path, { kind: args.kind, importer: args.importer, resolveDir: args.resolveDir || from, pluginData: { libResolved: true } });
        if (r.errors.length) return { errors: r.errors };
        const v = virtualOf(realpathSync(r.path));
        if (!v) outside.push(`${args.path} (from ${args.importer || "the entries"}) resolves to ${r.path}`);
        else specifiers[args.path] = v;
        return { path: r.path };
      });
      b.onLoad({ filter: /.*/, namespace: "policy-lib" }, () => ({
        contents: [...LIB_ENTRIES.map((s) => `export * as m${LIB_ENTRIES.indexOf(s)} from ${JSON.stringify(s)};`), `export * as interop from ${JSON.stringify(join(pkgs[0]!.dir, interopFile))};`].join("\n"),
        resolveDir: from,
        loader: "js",
      }));
    },
  };
  const r = await build({ entryPoints: ["policy-lib-entry"], absWorkingDir: root, bundle: true, write: false, metafile: true, platform: "browser", format: "esm", logLevel: "silent", plugins: [plugin, ...localChantPlugins(local)], ...localChantConditions(local) });
  if (outside.length) throw new PolicyLibRefusal(`the chant modules a policy may import reach outside chant's packages:\n  ${outside.join("\n  ")}`);
  for (const input of Object.keys(r.metafile.inputs)) {
    if (input.startsWith("policy-lib:")) continue;
    const real = realpathSync(resolve(root, input));
    const v = virtualOf(real);
    if (!v) throw new PolicyLibRefusal(`${input} is not in chant's packages`);
    files[v] = readFileSync(real, "utf8");
  }
  const interop = `/node_modules/@intentius/chant/${CHANT_DRIVER_INTEROP}`;
  if (local) files[interop] = `export * from "/node_modules/@intentius/chant/${interopFile}";`;
  if (!(interop in files)) throw new PolicyLibRefusal(`${interop} is not in the carried files`);
  return { specifiers: Object.fromEntries(Object.entries(specifiers).sort()), files: Object.fromEntries(Object.entries(files).sort()), packages: pkgs.map((p) => `/node_modules/${p.name}`) };
}
