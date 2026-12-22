/**
 * Terragrunt units (behold#571) over the disk. What a unit is and how its
 * cards are drawn is src/terragrunt-units-core.ts, which the folder page runs
 * over the picked files.
 */
import { NODE_ROOTS_HOST } from "./terraform-roots-node.ts";
import type { TerragucciComponents } from "./terragucci-components-shape.ts";
import { discoverTerragruntUnitsIn, resolveSourceIn, terragruntPictureIn, type TerragruntPicture, type TerragruntUnit } from "./terragrunt-units-core.ts";

export { TERRAGRUNT_FILE, UNIT_SCAN_DEPTH, type TerragruntDependency, type TerragruntUnit, stripHclComments, parseTerragrunt, type TerragruntPicture, addTerragruntUnits, terragruntNote } from "./terragrunt-units-core.ts";

export function resolveSource(repo: string, unitDir: string, source: string | undefined, stated: boolean): { module: string } | { why: string } {
  return resolveSourceIn(NODE_ROOTS_HOST, repo, unitDir, source, stated);
}

/** Every unit under `repo`: each directory holding a terragrunt.hcl, read. Sorted by directory. */
export function discoverTerragruntUnits(repo: string): TerragruntUnit[] {
  return discoverTerragruntUnitsIn(NODE_ROOTS_HOST, repo);
}

/** Does `dir` hold at least one Terragrunt unit? */
export function hasTerragruntUnits(dir: string): boolean {
  return discoverTerragruntUnits(dir).length > 0;
}

export function terragruntPicture(repo: string, units: TerragruntUnit[], decl?: TerragucciComponents): TerragruntPicture {
  return terragruntPictureIn(NODE_ROOTS_HOST, repo, units, decl);
}
