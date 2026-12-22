/**
 * Cross-member estate edges (#166) over the disk. The join and its rules are
 * src/estate-edges-core.ts, which the folder page runs over the picked files.
 */
import { statSync } from "node:fs";
import type { GraphIR } from "@intentius/chant";
import { pathAlignment } from "./estate.ts";
import { addEstateMemberEdges as addEdges, deriveEstateMemberEdges as deriveEdges, type EstateMember, type EstateMemberEdge } from "./estate-edges-core.ts";

export { declaredDeliveries, type Delivery, type EstateMember, type EstateMemberEdge } from "./estate-edges-core.ts";

const realIsDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

export function deriveEstateMemberEdges(ir: GraphIR, members: readonly EstateMember[], isDir: (p: string) => boolean = realIsDir): EstateMemberEdge[] {
  return deriveEdges(ir, members, (path, dir) => pathAlignment(path, dir, isDir));
}

export function addEstateMemberEdges(ir: GraphIR, members: readonly EstateMember[], isDir: (p: string) => boolean = realIsDir): GraphIR {
  return addEdges(ir, members, (path, dir) => pathAlignment(path, dir, isDir));
}
