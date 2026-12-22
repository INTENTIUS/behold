// Types for src/graph-db/finding-rows.ts, which places a finding by the page's own rules.
import type { PolicyFinding, PolicyView } from "../src/policy-view.ts";

export interface CardNode {
  id: string;
  attrs?: { root?: unknown };
}
export interface OffGraph {
  label: string;
  why: string;
  fix?: string;
}
export type Place = { prefix: string } | { prefix: null; why: OffGraph };
export interface MarkContext {
  nodes: readonly CardNode[];
  tgRoots?: readonly { member: string; name: string; path: string }[];
  drawn: ReadonlySet<string> | readonly string[];
}
export function viewPrefix(view: PolicyView, ctx: MarkContext): Place;
export function placeFinding(finding: PolicyFinding, place: Place, drawn: ReadonlySet<string>): { node: string; why?: undefined } | { node?: undefined; why: OffGraph };
