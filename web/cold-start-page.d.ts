// Types for web/cold-start-page.js, for the TypeScript that wraps it (src/export.ts, behold#1273).
export const COLD_START_PAGE_FILE: string;
export const TERRAGUCCI_LINK: string;
/** The product band for the panel's Done step; the exported report never carries it. */
export const NEXT_TOOL: { readonly kicker: string; readonly title: string; readonly paragraphs: readonly string[]; readonly linkText: string; readonly link: string };
export function nextToolBand(): string;
/** The codes of the follow-up lines: advice with one of these codes replaces that line. */
export const FOLLOW_UP_CODES: { readonly ignored: "ignored-settings"; readonly updated: "setting-updated"; readonly old: "old-service"; readonly hand: "hand-match"; readonly types: "types-outside-scan"; readonly unmanaged: "unmanaged"; readonly versioning: "state-versioning"; readonly encryption: "state-encryption"; readonly locking: "state-locking"; readonly stock: "stock-terraform-removes-tags"; readonly setAside: "set-aside"; readonly outsideOpen: "outside-open"; readonly local: "state-local" };
export const ADVICE_ON_PAGE_TWO: number;
export const ENDINGS: { state: string; stateless: string };

/** The guide's own record of each run, as readColdStartFacts (src/cold-start-run.ts) returns it. Declared here so web/ imports nothing from src/. */
export interface ColdStartRunFacts {
  ending?: "state" | "stateless";
  account?: string;
  regions?: string[];
  firstListing?: { at: string; resources: number };
  secondListing?: { at: string; resources: number };
  /** What the scans covered. Types the code declares that no scan reads are named. */
  coverage?: { regions: string[]; accounts: string[]; typesNotListed: string[] };
  /** Each resource whose code terraform's generator wrote and the person kept: its folder, file, and whether a plan after the apply said no changes. */
  generatedCode?: Array<{ root: string; address: string; file: string; inState: boolean }>;
  /** Objects of the code's types in the account that nothing in the code claims. */
  unmanaged?: Array<{ type: string; id: string; why: string }>;
  /** The service that held the state before. `remaining` and `outputs` are optional: blocks in this repository that still name it, and outputs other repositories may read. */
  oldService?: { cutOff: boolean; at?: string; checks: Array<{ text: string; done: boolean }>; remaining?: string[]; outputs?: string[] };
  /** For each generated value, the resources that read it and what the apply did to each. */
  generatedReaders?: Array<{ address: string; readers: Array<{ address: string; effect: "replace" | "update" | "none" }> }>;
  /** Whether the scans bracket every write, as the run proved it. Wins over appliedAt. */
  listingOrder?: { firstBeforeFirstWrite: boolean; secondAfterLastWrite: boolean };
  /** Advice tied to what the recovery found, written by the tool that found it. Page 2 lists it under "What to do next". An item replaces the follow-up line of the same code (FOLLOW_UP_CODES); more than ten spill to a page of their own. */
  advice?: Array<{ code: string; found: string; do: string; where?: string; count?: number }>;
  /** chant's audit of the repository: page 2 names the report file when there are more findings than the advice shows. */
  audit?: { at: string; findings: number; mergeWorthy: number; bySeverity: Record<string, number>; shown: number; more: number; report?: string };
  units: Array<{
    root: string;
    deployment?: string;
    declared: number;
    matched: number;
    handMatched: number;
    generated: Array<{ address: string; course: "import" | "new" | "left-out" | "out" | "record"; foundIn?: string }>;
    unmatched?: boolean;
    plan?: { at: string; imports: number; add: number; change: number; destroy: number; noChanges: boolean; afterImport: boolean };
    /** A plan recorded before the import, when the guide kept one: what applying the code would have created. Page 1 shows it as the plan's Before when every unit has it. */
    planBefore?: { add: number };
    /** When the apply that wrote this unit ran. With it on every unit, the report can prove that the two listings bracket every write. */
    appliedAt?: string;
    appliedBy?: "behold" | "you";
    /** How many resources were matched each way. */
    how?: Partial<Record<"tag" | "attributes" | "parent" | "log" | "config" | "hand" | "generated", number>>;
    /** Edits to the code made to reach a clean plan. */
    codeEdits?: Array<{ kind: "ignore_changes" | "remote_state" | "estate_outputs" | "estate_file" | "backend" | "module_source" | "variable_file" | "set_aside" | "generated_code" | "other"; file: string; address?: string; attributes?: string[]; commit?: string }>;
    /** Moving to a new backend: the tool's own reads of the unit (its release dry run, its plan and its published outputs). */
    engine?: { estate?: string; bucket?: string; tagged: number; records: number; outputs?: number; unread: Array<{ address: string; why: string }>; plan?: { at: string; noChanges: boolean; add: number; change: number; destroy: number; outputsOnly: boolean }; published: string[] };
    /** Resources of providers the guide does not list, and what became of each: "hand" is matched by a person, "set-aside" is commented out until after the import, "open" is not matched. */
    outside?: Array<{ address: string; provider: string; course: "hand" | "set-aside" | "open"; file?: string }>;
    versions?: { terraform?: string; providers?: Array<{ source: string; version: string }>; lockFileCommitted?: boolean };
    /** The state file written (or, in the tags ending, the records bucket's object). */
    state?: { backend: string; lineage?: string; serial?: number; sha256?: string; resources?: number; versioning?: string; encryption?: string; locking?: string };
    /** The lines that re-check this unit. */
    commands?: { init: string; plan: string };
    /** terraform's own counts for the plan the person applied, read once a later plan said no changes. */
    applied?: { import: number; add: number; change: number; destroy: number };
    acceptedChanges: Array<{ address: string; attributes: string[]; kind: "unread" | "real" | "overwrite" | "quiet" | "computed"; why?: string; unknown?: boolean; values?: Record<string, { before?: unknown; after?: unknown }> }>;
    stateTarget?: string;
    left: Array<{ address: string; why: string }>;
  }>;
}

export interface ColdStartFacts {
  files?: unknown;
  graph?: unknown;
  diff?: unknown;
  /** The guide's run record, when the caller could read it. Without it the deck speaks only of what the listings prove. */
  run?: ColdStartRunFacts | null;
  /** The files the guide wrote (GET /api/cold-start/roots `written`) and git's state, for the undo line. */
  written?: unknown;
  git?: unknown;
  /** An override of the ending the run record names. */
  ending?: "state" | "stateless" | "";
  /** Each variable's value and its source; a sensitive one carries no value. */
  values?: { name: string; value?: string; source: string; sensitive?: boolean }[];
}

export interface ReportCell {
  big: string;
  small: string;
}

/** Page 1 as data: what the panel's Done step shows too. */
export interface ReportView {
  name: string;
  account: string;
  ending: "state" | "stateless";
  /** `word` is a short sentence: "Recovered.", "Not finished. 28 of 98 resources are not tracked yet." */
  status: { word: string; tone: "ok" | "warn" | "bad"; note?: string };
  rows: Array<{ key: "state" | "resources" | "plan"; label: string; before: ReportCell; after: ReportCell; note?: string; tone: "ok" | "warn" }>;
  /** The account in one or two sentences. `none` is neutral: the report is not finished. */
  line: { text: string; tone: "ok" | "none" | "bad" };
  /** The folders not safe to apply in yet, and why; "" when there are none. */
  safety: string;
  /** "N follow-ups before you rely on this and M items under What to do next. See page 2.", either part alone, or "". */
  followUps: string;
}

export function followUps(facts: ColdStartFacts, pageOf?: (key: string) => number): Array<{ key: string; text: string }>;

export function reportView(facts: ColdStartFacts): ReportView;
export function coldStartPage(facts: ColdStartFacts, when?: string): string;
