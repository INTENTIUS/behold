/**
 * behold#1319: the estate's composition step on its own (no member reads), so
 * the folder page composes a picked folder as `behold serve` composes a served
 * one. src/estate.ts re-exports it.
 */
import { composeStacks, type GraphIR } from "@intentius/pinhole";

/**
 * `composeStacks`, with each node's `component` (chant#5403, the Pulumi
 * component that registered it) put under its member's name too: pinhole
 * namespaces ids and `compositeInstance`, and `component` passes through its
 * spread as the member's own id. Only an id the composed estate has is
 * rewritten. Composition builds new nodes, so the members' cached IRs are
 * untouched (behold#1227).
 */
export function composeMembers(stacks: Parameters<typeof composeStacks>[0]): GraphIR {
  const ir = composeStacks(stacks);
  const ids = new Set(ir.nodes.map((n) => n.id));
  const names = stacks.map((s) => s.name);
  for (const n of ir.nodes as Array<{ id: string; component?: string }>) {
    if (typeof n.component !== "string") continue;
    const name = names.find((m) => n.id.startsWith(`${m}/`));
    if (name && ids.has(`${name}/${n.component}`)) n.component = `${name}/${n.component}`;
  }
  return ir;
}
