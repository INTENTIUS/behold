/**
 * behold#1319, behold#1345: any folder into the graph `behold serve` draws for
 * it, over a real directory.
 *
 *     readFolderGraph(root, opts?) => Promise<FolderGraphAnswer>
 *
 * The reader itself is src/folder-read-core.ts, which imports no Node module
 * and is what the folder page bundles, handing it the picked folder held in
 * memory. This module binds it to `node:fs` and `node:path` and to chant's
 * HCL parser loader, which is how the tests hold the reader to serve's answer.
 * `chant` is what reads every folder that is not Terraform; a caller passes
 * src/folder-page/chant-workspace.ts's. Everything the core exports is
 * exported here too.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { loadHcl2json, type Hcl2Json } from "@intentius/chant/terraform/hcl2json";
import type { ChantReaders } from "./folder-page/chant-readers.ts";
import { readFolderGraphIn, type FolderGraphAnswer, type FolderGraphOptions } from "./folder-read-core.ts";

export * from "./folder-read-core.ts";

/** {@link FolderGraphOptions}, and the HCL parser: left out, chant's loader imports `@cdktn/hcl2json`. */
export interface NodeFolderGraphOptions extends FolderGraphOptions {
  hcl2json?: Hcl2Json;
  /** chant's readers for the rest, given the parser. */
  chant?: (hcl2json: Hcl2Json) => ChantReaders | undefined;
}

/** Read the folder at `root` into the graph `/api/graph` answers for it. */
export async function readFolderGraph(root: string, opts: NodeFolderGraphOptions = {}): Promise<FolderGraphAnswer> {
  const { hcl2json, chant, ...rest } = opts;
  const parser = hcl2json ?? (await loadHcl2json());
  const readers = chant?.(parser);
  return readFolderGraphIn({ fs: fs as never, path, hcl2json: parser, ...(readers ? { chant: readers } : {}) }, root, rest);
}
