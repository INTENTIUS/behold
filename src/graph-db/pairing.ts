/**
 * behold#1269: the pairing between declared Terraform blocks and the listing.
 *
 * Two files, both written by the engine and read here, never written:
 *
 *  - a root's pairs file (`pairs v1`, JSON Lines): the first line is
 *    `{"pairs":"v1"}`, then one resource per line,
 *    `{"address":"aws_vpc.main","id":"vpc-0abc","from":"index:<node id>"}`.
 *    `from` is optional (`log:<file>:<line>`, `show-json:<file>`,
 *    `index:<node id>`, `config`, `hand`).
 *  - the pairing's JSON report, `<pairs file>.report.json`: which declared
 *    instances were paired, which have several candidates, which have none,
 *    which listed objects no block claims, and which declared types the index
 *    version did not list.
 *
 * behold matches nothing itself. This module is the one place that knows the
 * two shapes. The report is another program's output and is read defensively:
 * a missing optional field is empty, an unknown field is dropped, and a group
 * that is not a list is an empty group.
 *
 * Pure: text in, typed values out. Finding the files is ./pairing-files.ts;
 * drawing the edges is ./pairing-rows.ts.
 */

/** One line of a pairs file. */
export interface PairsLine {
  address: string;
  id: string;
  from?: string;
}

export interface ParsedPairs {
  pairs: PairsLine[];
  notes: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === "string");

/**
 * A pairs file's text. A line that is not JSON, or has no address or no id, is
 * a note and skipped; a header that is not `pairs v1` is a note too, and the
 * lines are still read. An address or id twice is the engine's refusal, so
 * here it is a note and the later line is skipped.
 */
export function parsePairs(text: string, file: string): ParsedPairs {
  const out: ParsedPairs = { pairs: [], notes: [] };
  const addresses = new Set<string>();
  const ids = new Set<string>();
  const lines = text.split(/\r?\n/);
  let sawHeader = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!.trim();
    if (!raw) continue;
    let v: unknown;
    try {
      v = JSON.parse(raw);
    } catch {
      out.notes.push(`${file}:${i + 1} is not JSON; skipped`);
      continue;
    }
    if (!isRecord(v)) {
      out.notes.push(`${file}:${i + 1} is not an object; skipped`);
      continue;
    }
    if (!sawHeader && "pairs" in v && !("address" in v)) {
      sawHeader = true;
      if (v.pairs !== "v1") out.notes.push(`${file} says pairs ${JSON.stringify(v.pairs)}, not v1; its lines are read as v1`);
      continue;
    }
    sawHeader = true;
    const address = str(v.address);
    const id = str(v.id);
    if (!address || !id) {
      out.notes.push(`${file}:${i + 1} has no address or no id; skipped`);
      continue;
    }
    if (addresses.has(address) || ids.has(id)) {
      out.notes.push(`${file}:${i + 1} repeats ${addresses.has(address) ? `the address ${address}` : `the id ${id}`}; skipped`);
      continue;
    }
    addresses.add(address);
    ids.add(id);
    out.pairs.push({ address, id, ...(str(v.from) ? { from: str(v.from) } : {}) });
  }
  return out;
}

/** The `pairs v1` line that settles `address` with `id`, by hand. */
export function pairsLine(address: string, id: string, from = "hand"): string {
  return JSON.stringify({ address, id, from });
}

/** A listed object the report names: a candidate for a declared instance, or an unclaimed one. */
export interface PairingListed {
  node: string;
  listedType: string;
  nativeId: string;
  /** The id the engine would import by; empty when the type has no translation. */
  id: string;
  name: string;
  tags: Record<string, string>;
  /** The estate (or other owner) its marker tags name; empty when unmarked. */
  owner: string;
  /** The reason, on an unclaimed entry. */
  reason: string;
  /** Why `id` is empty (the type has no translation to an import id); empty when it is not. */
  idReason: string;
  /** The declared type the engine names, when it does. */
  type: string;
  /** The pairs line that settles it; empty when `id` is empty, in which case `idReason` says why. */
  line: string;
}

export interface PairingPaired {
  address: string;
  type: string;
  id: string;
  node: string;
  listedType: string;
  nativeId: string;
  on: string;
}

export interface PairingOpen {
  address: string;
  type: string;
  reason: string;
  candidates: PairingListed[];
}

export interface PairingNotListed {
  type: string;
  addresses: string[];
  reason: string;
}

export interface PairingKept {
  address: string;
  id: string;
  from: string;
  conflict: string;
  /** The line of the pairs file it came from, when the engine says. */
  line?: number;
  /** How the logged id was proven: "proven", "refused" or "none" (taken as the import id, no format check). Absent from an older engine. */
  idProof?: string;
}

/** A declared instance whose expansion (count, for_each, enabled) the engine could not evaluate. */
export interface PairingUndetermined {
  address: string;
  reason: string;
}

export interface PairingProvider {
  provider: string;
  file: string;
  line?: number;
  account: string;
  region: string;
  reason: string;
}

export interface PairingReport {
  /** The report's own version word, "v1" in the contract. */
  pairing: string;
  pairsFile: string;
  estate: string;
  index: { scope: string; version: string; account: string; regions: string[]; store: string; chosen: string };
  paired: PairingPaired[];
  /** Several candidates, or one node two instances could claim. */
  ambiguous: PairingOpen[];
  /** No counterpart. */
  unmatched: PairingOpen[];
  /** Listed, and claimed by no block. */
  unclaimed: PairingListed[];
  /** Declared types the index version did not list. */
  notListed: PairingNotListed[];
  /** One listed object picked by its tags alone: never paired until a person confirms it. */
  needsConfirmation: PairingConfirm[];
  kept: PairingKept[];
  /** Log lines the listing's own pairing replaced. Absent from an older engine. */
  overruled?: PairingKept[];
  /** Already owned by this estate: marked, so they need no pair. */
  owned: PairingPaired[];
  undetermined: PairingUndetermined[];
  notes: string[];
  /** The engine's own next step, in its words. */
  next: string;
  uncoveredProviders: PairingProvider[];
  /** The report's own counts, when it gave them. */
  counts: Partial<Record<"declared" | "paired" | "ambiguous" | "unmatched" | "unclaimed" | "notListed" | "needsConfirmation" | "kept" | "owned" | "undetermined", number>>;
}

/** A tag-only match: the one object the tags pick, with its id and name. */
export interface PairingConfirm {
  address: string;
  type: string;
  reason: string;
  tags: Record<string, string>;
  candidate: { id: string; name: string; nativeId: string; listedType: string; line: string };
}

function tagsOf(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isRecord(v)) for (const [k, x] of Object.entries(v)) if (typeof x === "string") out[k] = x;
  return out;
}

function listedOf(v: unknown, address: string): PairingListed | undefined {
  if (!isRecord(v)) return undefined;
  const id = str(v.id);
  const line = id ? str(v.line) || (address ? pairsLine(address, id) : "") : "";
  return { node: str(v.node), listedType: str(v.listed_type), nativeId: str(v.native_id), id, name: str(v.name), tags: tagsOf(v.tags), owner: str(v.owner), reason: str(v.reason), idReason: str(v.id_reason), type: str(v.type), line };
}

function pairedOf(v: unknown): PairingPaired | undefined {
  if (!isRecord(v) || !str(v.address)) return undefined;
  return { address: str(v.address), type: str(v.type), id: str(v.id), node: str(v.node), listedType: str(v.listed_type), nativeId: str(v.native_id), on: str(v.on) };
}

function openOf(v: unknown): PairingOpen | undefined {
  if (!isRecord(v) || !str(v.address)) return undefined;
  const address = str(v.address);
  return { address, type: str(v.type), reason: str(v.reason), candidates: list(v.candidates).map((c) => listedOf(c, address)).filter((c): c is PairingListed => !!c) };
}

/**
 * The pairing's JSON report (choudoufu's `live-import -pair-out` writes it
 * beside the pairs file). Returns undefined when the value is not an object
 * that says `"pairing"` or carries any of the groups; every other shape is
 * read as far as it goes.
 */
export function parseReport(v: unknown): PairingReport | undefined {
  if (!isRecord(v)) return undefined;
  const groups = ["paired", "ambiguous", "unmatched", "unclaimed", "not_listed"];
  if (!("pairing" in v) && !groups.some((g) => g in v)) return undefined;
  const index = isRecord(v.index) ? v.index : {};
  const counts: PairingReport["counts"] = {};
  if (isRecord(v.counts)) {
    for (const [from, to] of [["declared", "declared"], ["paired", "paired"], ["ambiguous", "ambiguous"], ["unmatched", "unmatched"], ["unclaimed", "unclaimed"], ["not_listed", "notListed"], ["needs_confirmation", "needsConfirmation"], ["kept", "kept"], ["owned", "owned"], ["undetermined", "undetermined"]] as const) {
      const n = num(v.counts[from]);
      if (n !== undefined) counts[to] = n;
    }
  }
  return {
    pairing: str(v.pairing),
    pairsFile: str(v.pairs_file),
    estate: str(v.estate),
    index: { scope: str(index.scope), version: str(index.version), account: str(index.account), regions: strings(index.regions), store: str(index.store), chosen: str(index.chosen) },
    paired: list(v.paired).map(pairedOf).filter((x): x is PairingPaired => !!x),
    owned: list(v.owned).map(pairedOf).filter((x): x is PairingPaired => !!x),
    undetermined: list(v.undetermined)
      .filter(isRecord)
      .filter((u) => str(u.address))
      .map((u) => ({ address: str(u.address), reason: str(u.reason) })),
    notes: strings(v.notes),
    next: str(v.next),
    ambiguous: list(v.ambiguous).map(openOf).filter((x): x is PairingOpen => !!x),
    unmatched: list(v.unmatched).map(openOf).filter((x): x is PairingOpen => !!x),
    unclaimed: list(v.unclaimed).map((u) => listedOf(u, "")).filter((x): x is PairingListed => !!x),
    notListed: list(v.not_listed)
      .filter(isRecord)
      .map((n) => ({ type: str(n.type), addresses: strings(n.addresses), reason: str(n.reason) })),
    needsConfirmation: list(v.needs_confirmation)
      .filter(isRecord)
      .filter((n) => str(n.address) && isRecord(n.candidate))
      .map((n) => {
        const c = n.candidate as Record<string, unknown>;
        const tags = isRecord(n.tags) ? Object.fromEntries(Object.entries(n.tags).map(([k, x]) => [k, String(x)])) : {};
        return { address: str(n.address), type: str(n.type), reason: str(n.reason), tags, candidate: { id: str(c.id), name: str(c.name), nativeId: str(c.native_id), listedType: str(c.listed_type), line: str(c.line) } };
      }),
    kept: list(v.kept).filter(isRecord).filter((k) => str(k.address)).map(keptOf),
    ...(list(v.overruled).length ? { overruled: list(v.overruled).filter(isRecord).filter((k) => str(k.address)).map(keptOf) } : {}),
    uncoveredProviders: list(v.uncovered_providers)
      .filter(isRecord)
      .map((p) => ({ provider: str(p.provider), file: str(p.file), ...(num(p.line) !== undefined ? { line: num(p.line)! } : {}), account: str(p.account), region: str(p.region), reason: str(p.reason) })),
    counts,
  };
}

function keptOf(k: Record<string, unknown>): PairingKept {
  return { address: str(k.address), id: str(k.id), from: str(k.from), conflict: str(k.conflict), ...(num(k.line) !== undefined ? { line: num(k.line)! } : {}), ...(str(k.id_proof) ? { idProof: str(k.id_proof) } : {}) };
}

/** One pairs file's place in the pane: what the pairing found, and what became of each pair. */
export interface PairingSection {
  /** The pairs file's path as shown (project-relative when inside the project). */
  file: string;
  /** `pairs:<file name>`, the rule on the file's edges. */
  rule: string;
  /** The root the file sits beside, project-relative. */
  root: string;
  /** The report beside it, or "" when there is none. */
  reportFile: string;
  /** The pairing's own report: absent when there is none or it could not be read. */
  report?: PairingReport;
  /** Lines in the pairs file, edges drawn from them, and the pairs that joined no listed node. */
  pairs: { lines: number; edges: number; notInListing: Array<PairsLine & { reason: string }>; noDeclared: PairsLine[] };
}
