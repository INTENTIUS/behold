/**
 * behold#1345: the parts of chant a project's source imports, as the files the
 * folder page serves under chant-lib/ and its build worker bundles a project
 * with (src/folder-page/project-build.ts).
 *
 * One esbuild run over every entry with code splitting: an entry's file holds
 * what it alone reaches, and what several share is in a chunk of its own under
 * c/. A module is in one file, so the lexicons, the project's imports and
 * `@intentius/chant/browser-project` share the instances chant's entity checks
 * compare. Names are kept: a class name can reach an answer.
 *
 * An entry the chant build has no export for is left out. One that reaches a
 * Node built-in fails the build, naming it.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";
import { build, type Plugin } from "esbuild";
import type { ProjectLibIndex } from "../../src/folder-page/project-build.ts";
import { PROJECT_LIB_DIR } from "../../src/folder-page/project-names.ts";
import { localChant, localChantConditions, localChantFile, localChantPlugins, localLexicons } from "./local-chant.ts";

const CORE = ["browser-project", "authoring", "op/authoring", "components/authoring", "params", "runtime", "stack-output", "lexicon-output", "child-project", "components/component", "declarable", "composite", "lexicon", "audit/browser"];
const LEXICON = ["authoring", "graph-hooks", "components/builders", "op/builders", "effect-receipt-row", "postgres-authoring", "clickhouse-authoring", "lint/browser", "config"];
/** Entries that reach a Node built-in: a project that imports one is told so. */
const NEEDS_NODE = new Set(["helm/config", "cedar/config", "sql/config"]);
const BUILTIN = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

export class ProjectLibRefusal extends Error {}

export interface ProjectLib {
  index: ProjectLibIndex;
  /** Every file by its path under chant-lib/. */
  files: Map<string, string>;
  /** The files each entry's file reaches, itself included. */
  reach(file: string): string[];
}

/** The lexicons there are to carry: the checkout's, or the installed ones. */
function lexicons(root: string): string[] {
  const local = localChant();
  if (local) return localLexicons(local.root);
  const dir = join(root, "node_modules", "@intentius");
  return readdirSync(dir).flatMap((n) => /^chant-lexicon-([a-z0-9-]+)$/.exec(n)?.[1] ?? []).sort();
}

/** Does the package this specifier names export it? */
function exported(root: string, specifier: string): boolean {
  const local = localChant();
  if (local) {
    try {
      return localChantFile(local.root, specifier) !== undefined;
    } catch {
      return false;
    }
  }
  const [scope, base, ...rest] = specifier.split("/");
  const manifest = join(root, "node_modules", scope!, base!, "package.json");
  if (!existsSync(manifest)) return false;
  return `./${rest.join("/")}` in (JSON.parse(readFileSync(manifest, "utf8")) as { exports: Record<string, unknown> }).exports;
}

/** Build the carried files. */
export async function projectLib(root: string): Promise<ProjectLib> {
  const entries: Record<string, string> = {};
  const specifiers: Record<string, string> = {};
  const add = (pkg: string, sub: string, as: string): void => {
    const s = `${pkg}/${sub}`;
    if (!exported(root, s)) return;
    entries[`${as}/${sub}`] = s;
    specifiers[s] = `${as}/${sub}.js`;
  };
  for (const c of CORE) add("@intentius/chant", c, "chant");
  // A lexicon with no graph hooks or no authoring entry cannot be read in a page.
  for (const l of lexicons(root)) if (["authoring", "graph-hooks"].every((e) => exported(root, `@intentius/chant-lexicon-${l}/${e}`))) for (const e of LEXICON) if (!NEEDS_NODE.has(`${l}/${e}`)) add(`@intentius/chant-lexicon-${l}`, e, l);
  const node: string[] = [];
  const noNode: Plugin = {
    name: "folder-page-no-node",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => {
        if (!BUILTIN.has(a.path)) return undefined;
        node.push(`${a.path}, from ${a.importer}`);
        return { path: a.path, external: true };
      });
    },
  };
  const r = await build({
    entryPoints: entries,
    absWorkingDir: root,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minifyWhitespace: true,
    minifySyntax: true,
    legalComments: "none",
    write: false,
    metafile: true,
    outdir: join(root, PROJECT_LIB_DIR),
    chunkNames: "c/[hash]",
    logLevel: "error",
    plugins: [...localChantPlugins(), noNode],
    ...localChantConditions(),
  });
  if (node.length) throw new ProjectLibRefusal(`the parts of chant a project imports reach Node built-ins (${node.length}):\n  ${[...new Set(node)].join("\n  ")}`);
  const files = new Map(r.outputFiles.map((f) => [f.path.slice(join(root, PROJECT_LIB_DIR).length + 1), f.text]));
  const outs = r.metafile.outputs;
  return {
    index: { specifiers: Object.fromEntries(Object.entries(specifiers).sort()) },
    files,
    reach(file) {
      const seen = new Set<string>();
      const walk = (o: string): void => {
        if (seen.has(o)) return;
        seen.add(o);
        for (const i of outs[o]?.imports ?? []) if (outs[i.path]) walk(i.path);
      };
      walk(`${PROJECT_LIB_DIR}/${file}`);
      return [...seen].map((o) => o.slice(PROJECT_LIB_DIR.length + 1));
    },
  };
}
