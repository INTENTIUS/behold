/** The cross-estate edges of choudoufu members, with no Node import: src/choudoufu-member.ts re-exports this, and the folder page runs it. */
import type { GraphIR } from "@intentius/chant";
import { CHOUDOUFU_LEXICON } from "./choudoufu-card.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The cross-member edge (#366's open join, closed here): a reference names a
 * producer ESTATE, and the estate compose knows which member box carries which
 * estate name — every choudoufu node carries `attrs.estate`. For each data
 * source whose producer is a member of this estate, an edge to the producing
 * instance's composed id; one whose producer is not a member keeps the fact as
 * an inspect row (`unresolved`) and gets no dangling edge. Joins on attribute
 * values, never ids, so `composeStacks`' prefixes pass through, and runs after
 * `addEstateMemberEdges` in both estate routes (`/api/graph`, `/api/overlay`),
 * which must stay identical. Additive: an estate with no choudoufu member gets
 * the same IR back.
 */
export function addChoudoufuReferenceEdges(ir: GraphIR): GraphIR {
  const byId = new Map(ir.nodes.map((n) => [n.id, n] as const));
  const memberOfEstate = new Map<string, string>();
  for (const [member, ids] of Object.entries(ir.groups.byStack ?? {})) {
    for (const id of ids) {
      const n = byId.get(id);
      const estate = n?.lexicon === CHOUDOUFU_LEXICON ? n.attrs.estate : undefined;
      if (typeof estate === "string" && !memberOfEstate.has(estate)) memberOfEstate.set(estate, member);
    }
  }
  const have = new Set(ir.edges.map((e) => `${e.from}|${e.to}`));
  const link = (from: string, to: string, viaAttr: string): void => {
    if (have.has(`${from}|${to}`)) return;
    have.add(`${from}|${to}`);
    ir.edges.push({ from, to, kind: "ref", viaAttr, inferred: true, join: "choudoufu-estate" } as never);
  };
  for (const n of ir.nodes) {
    if (n.lexicon !== CHOUDOUFU_LEXICON) continue;
    // #370: a live object at this address is owned by ANOTHER estate
    // (`unowned[].tofu_estate`). When that estate is a sibling member that
    // declares the same address, the card the object really belongs to is on
    // the picture — a dashed edge says so; the moved-but-block-not-yet-removed
    // state after a `live-mv` split looks exactly like this.
    const ownedBy = n.attrs.ownedBy;
    if (typeof ownedBy === "string") {
      const member = memberOfEstate.get(ownedBy);
      const address = n.id.slice(n.id.indexOf("/") + 1);
      const target = member ? `${member}/${address}` : undefined;
      if (target && target !== n.id && byId.has(target)) link(n.id, target, "owned-by");
    }
    const producer = n.attrs.producer as { estate?: unknown; address?: unknown } | undefined;
    if (!isRecord(producer) || typeof producer.estate !== "string") continue;
    const member = memberOfEstate.get(producer.estate);
    const target = member && typeof producer.address === "string" ? `${member}/${producer.address}` : undefined;
    if (target && byId.has(target)) {
      n.attrs = { ...n.attrs, reads: target };
      link(n.id, target, "tofu-estate");
      continue;
    }
    n.attrs = {
      ...n.attrs,
      unresolved: member
        ? typeof producer.address === "string"
          ? `${producer.address} is not declared by the ${member} member`
          : `reads the ${member} member's estate as a whole (no tag:tofu-address filter)`
        : `estate "${producer.estate}" is not a member of this estate`,
    };
  }
  return ir;
}
