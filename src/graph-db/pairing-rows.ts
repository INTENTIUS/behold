/**
 * behold#1269: the fifth graph-pane source. Each pair of a root's pairs file
 * becomes a `REF` from the declared node for its address to a listed node,
 * `origin: "derived"`, `rule: "pairs:<file name>"`, drawn solid (other
 * derived edges are dashed). The listed node is found, in this order:
 *
 *  1. the pair's `"from":"index:<node id>"`;
 *  2. the report's node for that address;
 *  3. a listed node whose native id or a cloud id equals the pair's id.
 *
 * A pair that finds none is listed as "not in the listing" and draws no edge.
 * The declared node is the one for the address (the engine's, else chant's),
 * or the block's when the address carries an instance key and no node does.
 * An address with no declared node is a note.
 *
 * behold matches nothing of its own: the id equality in step 3 compares the
 * pair's id with values the listing already holds. A translated id (one the
 * engine imports by that is not the listed native id) joins only through
 * steps 1 and 2, which is why the report matters.
 */
import { relative, resolve } from "node:path";
import { extraColumns, fillExtras, type LoadedRows, type RefRow, type ResourceRow } from "./rows.ts";
import type { PairingSection } from "./pairing.ts";
import { pairsRule, type PairsSource } from "./pairing-files.ts";

export interface PairingContext {
  projectDir: string;
  members: ReadonlyArray<{ name: string; dir: string }>;
  /** When behold read the files; stamps the source line. */
  readAt?: string;
}

const isListed = (r: ResourceRow): boolean => r.source === "index" || r.source === "cloud";
const isDeclared = (r: ResourceRow): boolean => r.source === "chant" || r.source === "engine";

/**
 * Whether a report was made against the index version that is loaded. Both
 * name the version the way chant's index store does and choudoufu's reader
 * reads it back (`IndexRef.Version`, pkg/adoption/index.go): the version's file
 * name, `<observedAt>-<digest12>.json` as in `20261026T120000Z-e2f92b265a4d.json`.
 * Two versions are one when those names are equal; no shorter or reshaped
 * spelling is taken for a match.
 */
export function sameVersion(a: string, b: string): boolean {
  return a === b;
}

/** `module.a[0].aws_x.y["k"]` as its block, `module.a.aws_x.y`. */
export function blockAddress(address: string): string {
  return address.replace(/\[[^\]]*\]/g, "");
}

function rootOf(r: ResourceRow): string {
  if (!r.attrs) return "";
  try {
    const a = JSON.parse(r.attrs) as { root?: unknown };
    return typeof a.root === "string" ? a.root : "";
  } catch {
    return "";
  }
}

/** A node that names a root other than the project's own belongs to that root's pairs file, never the project's. */
const rootedElsewhere = (r: ResourceRow): boolean => {
  const root = rootOf(r);
  return root !== "" && root !== ".";
};

const addressMatches = (r: ResourceRow, a: string): boolean => r.address === a || r.id === a || r.id.endsWith(`/${a}`);

/**
 * Pairs files into rows: edges, one section per file, and notes. Call after
 * `finishRows`, so the resources are the ones the database holds.
 */
export function applyPairs(rows: LoadedRows, sources: readonly PairsSource[], ctx: PairingContext): void {
  if (!sources.length) return;
  const edgeExtras = extraColumns(rows.layout, "REF");
  const listed = rows.resources.filter(isListed);
  const declared = rows.resources.filter(isDeclared);
  const byKey = new Map(rows.resources.map((r) => [r.key, r]));
  const byValue = new Map<string, Set<string>>();
  const hold = (value: string, key: string) => {
    if (!value) return;
    const s = byValue.get(value) ?? new Set<string>();
    s.add(key);
    byValue.set(value, s);
  };
  for (const r of listed) hold(r.nativeId, r.key);
  for (const k of rows.knownAs) if (byKey.get(k.key) && isListed(byKey.get(k.key)!)) hold(k.value, k.key);
  const loadedVersion = new Map(rows.sources.filter((s) => s.source === "index").map((s) => [s.scopeKey, s.indexVersion ?? s.version ?? ""]));
  const have = new Set<string>();
  const sections: PairingSection[] = [...(rows.pairing ?? [])];

  for (const src of sources) {
    const rule = pairsRule(src.path);
    const rootRel = relative(resolve(ctx.projectDir), resolve(src.rootDir)) || ".";
    const names = ctx.members.filter((m) => resolve(m.dir) === resolve(src.rootDir)).map((m) => m.name);
    const belongs = (r: ResourceRow): boolean =>
      names.some((n) => r.scopeKey === `chant/${n}` || r.scopeKey.endsWith(`@${n}`)) || rootOf(r) === rootRel || (rootRel === "." && !rootedElsewhere(r) && (r.scopeKey === "chant/." || (r.source === "engine" && !r.scopeKey.includes("@"))));
    const mine = declared.filter(belongs);
    const declaredFor = (address: string): ResourceRow | undefined => {
      for (const a of address === blockAddress(address) ? [address] : [address, blockAddress(address)]) {
        const hits = mine.filter((r) => addressMatches(r, a));
        const best = hits.find((r) => r.source === "engine") ?? hits[0];
        if (best) return best;
      }
      return undefined;
    };
    const reportNode = new Map((src.report?.paired ?? []).map((p) => [p.address, p.node]));
    const scope = src.report?.index.scope ?? "";
    const reportVersion = src.report?.index.version ?? "";
    const loaded = scope ? loadedVersion.get(scope) : undefined;
    const otherVersion = !!reportVersion && loaded !== undefined && loaded !== "" && !sameVersion(loaded, reportVersion);
    const listedByNodeId = (id: string): ResourceRow[] => {
      const hits = listed.filter((r) => r.id === id);
      return scope && hits.some((r) => r.scopeKey === scope) ? hits.filter((r) => r.scopeKey === scope) : hits;
    };

    const section: PairingSection = {
      file: src.from,
      rule,
      root: rootRel,
      reportFile: src.reportFile,
      ...(src.report ? { report: src.report } : {}),
      pairs: { lines: src.pairs.length, edges: 0, notInListing: [], noDeclared: [] },
    };
    let namedOtherVersion = 0;
    for (const pair of src.pairs) {
      let targets: ResourceRow[] = [];
      let named = false;
      if (pair.from?.startsWith("index:")) {
        named = true;
        targets = listedByNodeId(pair.from.slice("index:".length));
      }
      const viaReport = reportNode.get(pair.address);
      if (!targets.length && viaReport) {
        named = true;
        targets = listedByNodeId(viaReport);
      }
      if (!targets.length) {
        const keys = byValue.get(pair.id);
        if (keys?.size) targets = [...keys].map((k) => byKey.get(k)!).filter(Boolean);
      }
      if (named && otherVersion) namedOtherVersion++;
      const from = declaredFor(pair.address);
      if (!from) {
        section.pairs.noDeclared.push(pair);
        rows.notes.push(`${src.from}: no declared node for the address ${pair.address}; its pair draws no edge`);
      }
      if (!targets.length) {
        section.pairs.notInListing.push({ ...pair, reason: "no listed node in the loaded index version has this id, and neither the pair's source nor the report names one" });
        continue;
      }
      if (!from) continue;
      for (const to of targets) {
        const id = `${src.rootDir}\u0000${from.key}\u0000${to.key}\u0000${src.path}`;
        if (have.has(id)) continue;
        have.add(id);
        const ref: RefRow = { from: from.key, to: to.key, kind: "ref", viaAttr: "", toAttr: "", grain: "resource", origin: "derived", rule, relation: "reference", ambiguous: targets.length > 1 };
        fillExtras(ref, {}, edgeExtras);
        rows.refs.push(ref);
        section.pairs.edges++;
      }
    }
    if (namedOtherVersion) {
      rows.notes.push(`${src.from}: ${namedOtherVersion} pair${namedOtherVersion === 1 ? "" : "s"} name nodes of index version ${reportVersion}, and ${loaded} is loaded for ${scope}`);
    }
    sections.push(section);
    rows.sources.push({ scopeKey: `pairs/${src.from}`, source: "pairs", name: "pairs v1", observedAt: null, readAt: ctx.readAt ?? "", from: src.from, nodes: section.pairs.lines, edges: section.pairs.edges });
  }
  rows.pairing = sections;
}
