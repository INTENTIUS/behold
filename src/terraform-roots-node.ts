/**
 * The Terraform root probe (src/terraform-roots.ts) over a real directory,
 * with `node:fs` and `node:path`. `behold serve` and the tests use these; the
 * folder page binds the same probe to its in-memory snapshot instead and
 * never imports this module.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ESTATE_SIDECAR, estateRootsOfIn, isChoudoufuEstateIn, scanTerraformRootsIn, type RootsHost, type TerraformRootScan } from "./terraform-roots.ts";

export { ESTATE_SIDECAR };

/** Node's file system and path. */
export const NODE_ROOTS_HOST: RootsHost = { fs: fs as unknown as RootsHost["fs"], path };

export function scanTerraformRoots(estate: string, claimed?: (root: string, found: readonly string[]) => ReadonlySet<string>): TerraformRootScan {
  return scanTerraformRootsIn(NODE_ROOTS_HOST, estate, claimed);
}

export function isChoudoufuEstate(dir: string): boolean {
  return isChoudoufuEstateIn(NODE_ROOTS_HOST, dir);
}

export function estateRootsOf(root: string, found: readonly string[]): Set<string> {
  return estateRootsOfIn(NODE_ROOTS_HOST, root, found);
}
