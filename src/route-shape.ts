/** Small parts of `/api/graph`'s answer with no server in them, which the folder page's answer uses too. */
import type { GraphIR } from "@intentius/chant";
import { memberPrefixes, simplifyNesting } from "./logical-simplify.ts";

/** #193: the first-contact dead end. `behold preview` in a directory that
 * isn't a chant project at all used to serve a blank graph with zero
 * explanation — chant happily emits an empty graph for an empty directory.
 * When the base entity graph comes back with no nodes AND the project has no
 * chant.config.ts, say what's actually wrong instead of drawing nothing.
 * A chant.config.ts project whose graph is legitimately empty is NOT an
 * error — it renders (with the #131 note), same as always. */
export function noProjectError(projectDir: string): { code: string; error: string; remedy: string } {
  return {
    code: "no-project",
    error: `${projectDir} doesn't look like a chant project — no chant.config.ts here, and the graph came back empty.`,
    remedy:
      "Run behold from inside a chant project (or pass its path: behold preview <dir>). " +
      "No project yet? `behold demo` serves a bundled working example against a local emulator (needs Docker).",
  };
}

/** The groups a logical card's title may drop the name of (#396 finding 1):
 * the estate's member/root boxes, off the IR the projection was handed. The
 * lens draws containers of its own (`estate terralith-4`, `root prod`) while
 * the ids stay `<member>/<address>`, so without this a choudoufu or Terraform
 * card reads its whole composed id at `logical` and its address everywhere
 * else. Undefined on a graph that carries no such grouping, where it is the
 * no-op it has always been. */
export function cardPrefixesOf(ir: GraphIR): Record<string, string[]> | undefined {
  const byStack = (ir.groups as { byStack?: Record<string, string[]> }).byStack;
  return byStack && Object.keys(byStack).length ? byStack : undefined;
}

/** The logical nesting a multi-member estate draws, with the boxes that only
 * repeat a member or wrap a single box taken away (src/logical-simplify.ts).
 * A single project's nesting is left as its lens made it. */
export function simplifiedEstateNesting(byContainer: Record<string, string[]>, ir: GraphIR, namespaceBoxes: Record<string, string> | undefined): Record<string, string[]> {
  const members = memberPrefixes(ir.nodes);
  if (members.size < 2) return byContainer;
  return simplifyNesting(byContainer, members, new Set(Object.values(namespaceBoxes ?? {})));
}
