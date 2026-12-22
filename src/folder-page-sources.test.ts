// behold#1345: the folder page's reader over a folder of each kind it draws, against goldens from
// `behold serve` (scripts/folder-page/golden.ts --sources).
// The chant these need is unreleased: the file runs with BEHOLD_LOCAL_CHANT set and skips without
// it. The browser has no test here for these folders; src/folder-page.test.ts drives the page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { localChant, repin } from "../scripts/folder-page/local-chant.ts";
import { SOURCE_FIXTURES, goldenOf, goldenPath, readGolden } from "../scripts/folder-page/golden.ts";
import { nodeRenderers } from "../scripts/folder-page/render-node.ts";
import { readFolderGraph } from "./folder-read.ts";

const ROOT = join(import.meta.dirname, "..");
const local = localChant();
const parent = mkdtempSync(join(tmpdir(), "behold-folder-sources-"));
afterAll(() => rmSync(parent, { recursive: true, force: true }));

describe.skipIf(!local)("a folder of each kind draws serve's graph (behold#1345)", () => {
  let chantReaders: typeof import("./folder-page/chant-workspace.ts").chantReaders;
  let nodeProjectReader: typeof import("../scripts/folder-page/project-node.ts").nodeProjectReader;
  beforeAll(async () => {
    // Imported here: with the pinned chant the packages they name have no such entry.
    ({ nodeProjectReader } = await import("../scripts/folder-page/project-node.ts"));
    ({ chantReaders } = await import("./folder-page/chant-workspace.ts"));
  });
  for (const f of SOURCE_FIXTURES) {
    it(f.name, { timeout: 120_000 }, async (ctx) => {
      const copy = join(parent, f.name);
      cpSync(f.dir, copy, { recursive: true, filter: (p) => basename(p) !== "node_modules" });
      repin(copy);
      const render = nodeRenderers(ROOT, copy);
      if (!render && (f.name === "kustomize" || f.name === "chart")) return ctx.skip();
      const a = await readFolderGraph(copy, { detail: 2, chant: (hcl2json) => chantReaders({ hcl2json, project: nodeProjectReader(ROOT, copy), ...(render ? { render } : {}) }) });
      if (!a.ok) throw new Error(a.refusal.error);
      expect(existsSync(goldenPath(f.name))).toBe(true);
      const g = goldenOf(f.name, a.graph.ir);
      expect(g.nodes).toEqual(readGolden(f.name).nodes);
      expect(g.edges).toEqual(readGolden(f.name).edges);
    });
  }
});
