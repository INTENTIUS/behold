// behold#1273: the cold-start guide's result as a short deck of pages, for
// `behold export --cold-start`. Pure: facts in, HTML out.
//
// The facts are what the stepper reads (web/cold-start-steps.js): GET
// /api/cold-start (`files`), GET /api/graphdb (`graph`), GET
// /api/graphdb/index-diff (`diff`), the guide's own record of each run
// (`run`, the shape of readColdStartFacts in src/cold-start-run.ts), the
// files the guide wrote (`written`, `git`), and the ending the person chose
// (`ending`) when the caller overrides it.
//
// Page 1 is for a reader who was not in the room: a status sentence, before
// and after in three rows, the account in one or two sentences. Each later
// page adds detail. Every number comes from deckView, once, so no two pages
// can disagree. The report names no product but its own maker, in the small
// provenance line on page 1. The page has no script and loads nothing: its
// style is inline and its pictures are inline SVG.
import { MARKER_TAGS, pairedTypes, addressTable, appliedNames, closingCount, indexSources, ownershipLine, ownershipReasons, OWNERSHIP_RUNGS, shellWord, someoneElses, goneAtFirstRead, uncomparedLine, appliedQuietLine, stampWords, copiedLine, followedLine, settledLine, stampedKeys, diffOwners, markerChanges, noImportWords, bucketWords, putBackFlag, unitKeyOf, SECRET_UPDATED, secretRanLine, planSettled, everyRunLine, everyRunRanLine, plansShowWords, planShowsText, exitCodeLine, planFact, listingsReading, pairedAddressOf, DECIDED_CELL, newFilesLeft, IMPORTS_FILE, IMPORTS_APPLIED, EVERY_RUN_ONLY, keptLiveArgs, LOCK_REWRITTEN_BY } from "./cold-start-steps.js";

/**
 * The nouns the page says the estate's cloud with: the run's own (one
 * family's words, or neutral ones for several), as the terminal says them.
 * Set from each view's facts before anything is said.
 */
let PN = { scope: "account", place: "region" };
/** The page's word for what the estate holds: cluster objects for a cluster, resources elsewhere. */
const pageThings = () => (PN.scope === "cluster" ? "cluster objects" : "resources");
/** One live thing a resource block stands for, in the estate's nouns: a cluster object, else a live resource. */
const liveThing = () => (PN.scope === "cluster" ? "cluster object" : "live resource");
/** An update said apart that keeps every value while the provider's update still runs (older records say no kind: read as this one). */
const keptValues = (x) => x.kind === "quiet" && x.quietKind !== "state";
/** An update said apart that changes only how state marks a value's sensitivity: recorded in state, no provider called. */
const stateMark = (x) => x.kind === "quiet" && x.quietKind === "state";
const capWord = (w) => w.charAt(0).toUpperCase() + w.slice(1);
function setPageNouns(run) {
  const n = run && run.nouns;
  PN = n && typeof n.scope === "string" && typeof n.place === "string" ? { scope: n.scope, place: n.place, ...(typeof n.name === "string" && n.name ? { name: n.name } : {}) } : { scope: "account", place: "region" };
}

/** Escaped text whose dates and region names never break at their hyphens. */
const keep = (s) => esc(s).replace(/\b(\d{4}-\d{2}-\d{2}|[a-z]{2}(?:-[a-z]+)+-\d+)\b/g, '<span class="nb">$1</span>');
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const list = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" ? v : "");
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
/** "a", "a or b", "a, b or c". */
const orList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);
// A missing list is an empty list: the page is written from whatever facts a folder has.
const andList = (xs) => {
  const a = Array.isArray(xs) ? xs : [];
  return a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
};

/** The file name an export writes this page under. */
export const COLD_START_PAGE_FILE = "cold-start.html";

/** Where the panel's Done step sends the reader: terragucci's getting-started page. The report itself carries no link. */
export const TERRAGUCCI_LINK = "https://intentius.io/terragucci/getting-started/";

/**
 * The product band, for the panel's Done step. The exported report never
 * carries it. Every claim is checked against terragucci's own docs.
 */
export const NEXT_TOOL = Object.freeze({
  kicker: "Next",
  title: "Hand the next change to terragucci",
  paragraphs: Object.freeze([
    "behold leaves every change in a terragucci repository to its pipeline. terragucci plans and applies in the CI you already run. It works with GitHub, GitLab and Forgejo.",
    "There is no service and no database to set up. Your state, plans and approvals stay in your git and your bucket.",
  ]),
  linkText: "Set up terragucci",
  link: TERRAGUCCI_LINK,
});

/** NEXT_TOOL as HTML, for a caller that draws it (the panel). */
export function nextToolBand() {
  return `<div data-closing="trailer"><p class="kick">${esc(NEXT_TOOL.kicker)}</p><p class="head">${esc(NEXT_TOOL.title)}</p>${NEXT_TOOL.paragraphs.map((p) => `<p class="body">${esc(p)}</p>`).join("")}<a class="button" href="${esc(NEXT_TOOL.link)}">${esc(NEXT_TOOL.linkText)}</a></div>`;
}

/** The two endings, by the id the stepper stores. */
export const ENDINGS = { state: "Get my state back", stateless: "Move to a new backend" };

/** A changed property path that is the tags themselves (as src/graph-db/index-diff-routes.ts reads it). */
const TAG_PATH = /(^|\.)(tags|Tags)(\.|\[|$)/;

/** An attribute whose value the report never prints. */
const SECRET_NAME = /pass(word|wd|phrase)?|secret|token|private|credential|key|auth|cert|signature|connection.?string|session/i;

/** Each resource that gained a tag of the guide's own between the two listings, with the tags it gained. */
export function gainedMarkers(diff) {
  const out = [];
  for (const c of (diff && diff.tagChanges) || []) {
    const tags = [...(c.added || []), ...(c.changed || [])].filter((t) => MARKER_TAGS.test(t.tag));
    if (tags.length) out.push({ key: c.key, tags: tags.map((t) => ({ tag: t.tag, value: t.after === undefined ? "" : String(t.after) })) });
  }
  return out.sort(byKey);
}

/**
 * What changed in the account between the two listings, apart from the guide's
 * own tags: each resource added, removed, or changed in anything else.
 * `how` is added, removed or changed.
 */
export function otherChanges(diff) {
  const nodes = (diff && diff.diff && diff.diff.nodes) || {};
  const tags = new Map(((diff && diff.tagChanges) || []).map((c) => [c.key, c]));
  const out = [];
  for (const n of nodes.added || []) out.push({ key: n.key, how: "added", what: `new in the ${PN.scope}` });
  for (const n of nodes.removed || []) out.push({ key: n.key, how: "removed", what: `gone from the ${PN.scope}` });
  for (const n of nodes.changed || []) {
    const t = tags.get(n.key);
    const tagNames = t ? [...(t.added || []), ...(t.changed || []), ...(t.removed || [])].map((x) => x.tag).filter((x) => !MARKER_TAGS.test(x)) : [];
    const paths = (n.properties || []).map((p) => p.path).filter((p) => !TAG_PATH.test(p));
    const onlyOurTags = !!t && !tagNames.length && !paths.length;
    if (onlyOurTags) continue;
    const named = [...tagNames.map((x) => `tag ${x}`), ...paths];
    out.push({ key: n.key, how: "changed", what: named.length ? `changed: ${named.slice(0, 4).join(", ")}${named.length > 4 ? ` and ${named.length - 4} more` : ""}` : "changed" });
  }
  return out.sort(byKey);
}

/** A listing key (`cloud/aws/<account>/<region>/AWS::SQS::Queue/jobs-dlq`) as words: `SQS Queue jobs-dlq`. */
export function resourceWords(key) {
  const parts = String(key || "").split("/");
  if (parts[0] !== "cloud" || parts.length < 6) return String(key || "");
  const type = parts[4].split("::").filter((x, i) => !(i === 0 && /^(aws|azure|gcp|google)$/i.test(x))).join(" ");
  return `${type} ${parts.slice(5).join("/")}`.trim();
}

/** A value fit to print: short, scalar, and not under a secret-looking name. Else null. */
function shownValue(attr, v) {
  if (SECRET_NAME.test(attr)) return null;
  if (!(typeof v === "string" || typeof v === "number" || typeof v === "boolean")) return null;
  const s = String(v);
  return s.length && s.length <= 80 && !/[\r\n]/.test(s) ? s : null;
}

/** One changed attribute in plain words: `VisibilityTimeout: 30 to 300`, else `VisibilityTimeout changed`. */
function changeWords(attr, before, after, isTag = false) {
  const name = isTag ? `Tag ${attr}` : attr;
  if (before === undefined && after !== undefined) {
    const a = shownValue(attr, after);
    return a === null ? `${name} added` : `${name} added: ${a}`;
  }
  if (after === undefined && before !== undefined) return `${name} removed`;
  const b = shownValue(attr, before);
  const a = shownValue(attr, after);
  return b !== null && a !== null ? `${name}: ${b} to ${a}` : `${name} changed`;
}

/** An attribute name with case and separators dropped, to compare `redrive_allow_policy` with `RedriveAllowPolicy`. */
const flat = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

function accountOf(src) {
  const parts = String((src && src.scopeKey) || "").split("/");
  // AWS's account keeps its cloud's name; another family's scope is said with its own noun.
  // As Done names it: the family's name and its scope noun ("Cloudflare account <id>").
  return parts[0] === "cloud" && parts[2] ? `${parts[1] === "aws" ? "AWS" : PN.name ? `${PN.name} ${PN.scope}` : capWord(PN.scope)} ${parts[2]}` : "";
}

/** The run's account id, named with its cloud as the listing's scope names it; else the listing's own. */
function accountText(id, src) {
  const listed = accountOf(src);
  if (!id) return listed;
  if (listed.endsWith(` ${id}`)) return listed;
  return /^\d{12}$/.test(id) ? `AWS ${id}` : id;
}

function regionsOf(graph, files) {
  const seen = new Set();
  for (const s of (graph && graph.pairing) || []) for (const r of (s.report && s.report.index && s.report.index.regions) || []) seen.add(r);
  if (!seen.size) for (const r of (files && files.declared && files.declared.regions) || []) seen.add(r);
  return [...seen].sort();
}

/** `2026-12-12T10:00:00Z` as `2026-12-12 10:00 UTC`; anything else as given. */
export function whenText(when) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(when || ""));
  if (!m) return String(when || "");
  const d = new Date(when);
  if (Number.isNaN(d.getTime())) return `${m[1]} ${m[2]}`;
  const iso = d.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** The clock time of `when`, as `09:40`, or "". */
function clockOf(when) {
  const m = /\d{4}-\d{2}-\d{2} (\d{2}:\d{2})/.exec(whenText(when));
  return m ? m[1] : "";
}

/** The day of `when`, as `2026-12-12`, or "". */
function dayOf(when) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(whenText(when));
  return m ? m[1] : "";
}

const ms = (when) => {
  const t = Date.parse(str(when));
  return Number.isNaN(t) ? null : t;
};

/** Where a state lives, in a word or two. */
export function placeWord(target) {
  const t = str(target);
  if (/^s3:\/\//i.test(t)) return "S3";
  if (/^gs:\/\//i.test(t)) return "Cloud Storage";
  if (/^(azurerm:|https:\/\/[^/]+\.blob\.core\.windows\.net)/i.test(t)) return "Azure Storage";
  if (t) return "local files";
  return "";
}

/** One unit's plan, in terraform's words. */
function planText(p, proven) {
  if (!p) return "Not run";
  if (p.noChanges) return proven ? "No changes" : "No changes before the import";
  // Only the provider's every-run updates: said with the addresses, as Done says them.
  if (proven && Array.isArray(p.everyRun) && p.everyRun.length) return `${num(p.change)} to change: ${p.everyRun.join(", ")}, on every run`;
  const parts = [[p.imports, "to import"], [p.add, "to add"], [p.change, "to change"], [p.destroy, "to destroy"]].filter(([n]) => num(n) > 0).map(([n, w]) => `${num(n)} ${w}`);
  return parts.length ? parts.join(", ") : "Not run";
}

const COURSES = { import: "Read back", new: "Generated new", "left-out": "Left out", out: "Kept out of state", record: "Recovered by record" };

const obj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** How a resource was matched, in plain words, by the kind the run record counts. */
const HOW = {
  config: "From the code's own identifiers",
  tag: "From tags",
  attributes: "From matching settings",
  parent: "From a parent resource",
  log: "From a CI log",
  hand: "By a person",
  generated: "Generated value",
};
const HOW_SHORT = { config: "code identifiers", tag: "tags", attributes: "settings", parent: "parent resource", log: "CI log", hand: "a person", generated: "generated" };

/** A pairing's `on` or `from`, as one of HOW's kinds, in short words; "" when it names none. */
function howWord(on) {
  const o = String(on || "").toLowerCase();
  if (!o) return "";
  if (/^hand|person/.test(o)) return HOW_SHORT.hand;
  if (/^log:|ci.?log|\blog\b/.test(o)) return HOW_SHORT.log;
  if (/tag|marker/.test(o)) return HOW_SHORT.tag;
  if (/parent/.test(o)) return HOW_SHORT.parent;
  if (/config|render|built|template|import.?id/.test(o)) return HOW_SHORT.config;
  if (/attr|name|content|setting/.test(o)) return HOW_SHORT.attributes;
  return "";
}

/** The kinds of code edit, in plain words. */
const EDITS = {
  ignore_changes: "Settings ignored",
  remote_state: "Reads another folder's state",
  estate_outputs: "Reads another folder's published outputs",
  estate_file: "Estate file: the folder's name and its records bucket",
  backend: "Backend",
  module_source: "Module source",
  variable_file: "Variables file",
  set_aside: "Set aside",
  generated_code: "Code written by terraform's generator",
  other: "Other",
};

/** What an outside resource's course says to do next. */
const OTHER_TODO = { open: "Match it by hand." };
/** What the report says of cold-start-record/ where it first names it. */
const RECORD_SAY = "cold-start-record/ holds the import blocks each folder used, as a record of how each resource was matched. Commit it as a record, or delete it.";
/** What a person does with a resource set aside on purpose. */
const ASIDE_TODO = "Delete its block once you are sure it is gone. Or put it back and match it.";
/** A set-aside resource's to-do, true to why it was set aside: one seen live is put back or imported; any other may be gone. */
export function asideTodo(why, address = "") {
  // A kind that takes no import: matching it is no course, and its apply is said as it is.
  const patch = noImportWords(address);
  if (patch) return `${patch} Put its block back when terraform is to keep those values.`;
  // Set aside for a reason that says the resource was seen: for_each keys behold could not settle, an id that did not line up, a refusal.
  if (/not statically known|undetermined|does not line up|ambiguous|refus|log names|listed/i.test(String(why || "")) && !/found nothing|no object|not found|does not exist|listed nowhere/i.test(String(why || ""))) return "It is still live and out of the state only. Put it back and match it, or import it by hand.";
  return ASIDE_TODO;
}
/** The file name of a path, for a report named in a line: never a folder, never a home directory. */
const baseName = (p) => str(p).split(/[\\/]/).filter(Boolean).pop() || "";
/** The most rows the "Left to do" page holds for other providers; more go to a page of their own. */
const OTHER_ON_NEXT_PAGE = 8;

/** What the state or records bucket lacks, from the units' state facts: versioning, encryption, locking. */
function bucketGaps(units) {
  // A local state file has no bucket: it has its own follow-up.
  const states = units.map((u) => u.state).filter((x) => x && x.backend !== "local");
  if (!states.length) return [];
  const gaps = [];
  if (states.some((x) => !/^(enabled|on|true)$/i.test(x.versioning))) gaps.push("versioning");
  if (states.some((x) => !x.encryption || /^(none|off|false|disabled)$/i.test(x.encryption))) gaps.push("encryption");
  if (states.some((x) => !x.locking || /^(none|off|false|disabled)$/i.test(x.locking))) gaps.push("locking");
  return gaps;
}

/** Per unit, the resources terraform's applied plan changed beyond the settings on record: so no report says nothing changed when an apply changed something. */
function unrecordedChanges(units) {
  return units
    .map((u) => ({ folder: u.label, n: u.applied ? Math.max(0, u.applied.change - new Set(u.accepted.map((a) => a.address)).size) : 0 }))
    .filter((x) => x.n > 0);
}

/** The deployment a pairs file names: `notifications/stage.pairs.jsonl` is `stage`, `pairs.jsonl` none. */
function deploymentOfFile(file) {
  const m = /(?:^|\/)([a-z0-9][a-z0-9_-]*)\.pairs\.jsonl$/.exec(str(file));
  return m ? m[1] : "";
}

/**
 * Every fact the deck shows, before it is drawn. Each unit is one folder, or
 * one deployment of a folder deployed more than once. Every count on every
 * page is read from here.
 *
 * Resources count cloud resources, per deployment: a folder deployed twice
 * counts its resources twice. Regenerated values (the generated list of each
 * unit) are listed apart and never counted. A unit's count is its code's
 * resources when the code was read, else the run record's.
 *
 * Tracked, per unit: in the state ending, every resource of a unit whose
 * latest plan after the import says no changes, less what is left; in the
 * tags ending, every resource of a unit once a second listing exists, less
 * what is left. Without the run record the state ending tracks nothing it can
 * prove, and the tags ending counts the resources whose tags the latest
 * listing shows.
 */
export function deckView(facts) {
  const f = facts || {};
  setPageNouns(f.run);
  const files = f.files || {};
  const graph = f.graph || {};
  // A record with no unit has proved nothing: the deck then reads the listings alone.
  const run = f.run && typeof f.run === "object" && list(f.run.units).length ? f.run : null;
  const nodes = list(files.nodes);
  const pairing = list(graph.pairing);
  const count = closingCount(nodes, pairing);
  const ending = f.ending === "state" || f.ending === "stateless" ? f.ending : run && (run.ending === "state" || run.ending === "stateless") ? run.ending : count.owned > 0 ? "stateless" : "state";
  const stateless = ending === "stateless";
  const hasDiff = !!(f.diff && f.diff.diff);
  const secondListed = hasDiff || !!(run && run.secondListing);

  const name = str(files.name);
  const folderName = (dir) => (dir === "." ? name || "." : dir);
  const nodesIn = (dir) => nodes.filter((n) => (n.root || ".") === dir);

  // The pairing, per folder, deployment and address: the listing's id and node.
  const paired = new Map();
  for (const s of pairing) {
    const dep = deploymentOfFile(s.file);
    for (const p of [...((s.report && s.report.paired) || []), ...((s.report && s.report.owned) || [])]) {
      const k = `${s.root || "."}|${dep}|${p.address}`;
      const id = str(p.nativeId) || str(p.native_id) || str(p.id);
      // The engine's own note of what it matched on, kept as given when a value in it was read from another paired resource.
      if (!paired.has(k)) paired.set(k, { ids: [], node: str(p.node), how: howWord(p.from === "hand" || /^hand/.test(str(p.from)) ? "hand" : str(p.from) || str(p.on)), ...(/\(read from paired /.test(str(p.on)) ? { on: str(p.on) } : {}) });
      const e = paired.get(k);
      if (id && !e.ids.includes(id)) e.ids.push(id);
    }
  }

  let units;
  if (run) {
    const perRoot = new Map();
    for (const u of list(run.units)) perRoot.set(str(u.root) || ".", (perRoot.get(str(u.root) || ".") || 0) + 1);
    units = list(run.units).map((u) => {
      const root = str(u.root) || ".";
      const deployment = str(u.deployment);
      const generated = list(u.generated).map((g) => ({ address: str(g.address), course: COURSES[g.course] ? g.course : "", foundIn: str(g.foundIn) })).filter((g) => g.course);
      const gen = new Set(generated.map((g) => g.address));
      // The run record names each resource it matched, one address per instance, and how. It is
      // the list the state holds, so it comes before the code, whose blocks a count or a module repeats.
      const recorded = list(u.resources).filter(obj).map((r) => ({ address: str(r.address), how: HOW[r.how] ? r.how : "" })).filter((r) => r.address && r.how !== "generated" && !gen.has(r.address));
      const recordedLeft = list(u.left).filter(obj).map((l) => str(l.address)).filter((a) => a && !gen.has(a) && !recorded.some((r) => r.address === a));
      const byRecord = new Map(recorded.map((r) => [r.address, r.how]));
      const code = recorded.length ? [...recorded.map((r) => ({ address: r.address })), ...recordedLeft.map((a) => ({ address: a }))] : nodesIn(root).filter((n) => !gen.has(n.address));
      // Resources of providers the guide does not list. A set-aside one is commented out, so the code no longer declares it; it still counts here.
      const others = list(u.outside).filter(obj).map((o) => ({ address: str(o.address), provider: str(o.provider), course: o.course === "hand" || o.course === "set-aside" || o.course === "open" ? o.course : "open", file: str(o.file) })).filter((o) => o.address);
      const asideEdits = list(u.codeEdits).filter((e) => obj(e) && e.kind === "set_aside" && str(e.address)).map((e) => str(e.address));
      // The state's own addresses, when read: every count below comes from that one table.
      const tbl = addressTable(u);
      const aside = [...new Set([...others.filter((o) => o.course === "set-aside").map((o) => o.address), ...asideEdits])].filter((a) => !tbl || tbl.aside.includes(a));
      for (const a of aside) if (!others.some((o) => o.address === a)) others.push({ address: a, provider: str(a).split("_")[0], course: "set-aside", file: list(u.codeEdits).find((e) => obj(e) && e.kind === "set_aside" && str(e.address) === a)?.file || "" });
      // A resource set aside on purpose is not work left: it counts in no total, and is listed apart with the reason.
      const asideSet = new Set(aside);
      const whyOf = new Map(list(u.left).filter(obj).map((l) => [str(l.address), str(l.why)]));
      // Why each was left out, as the question that left it out said it at the answer: its line, then the engine's words on a line of their own.
      const keptWhy = obj(u.leftWhy) ? u.leftWhy : {};
      const outsideGuide = new Set(list(u.outside).filter(obj).map((o) => str(o.address)));
      const asideRows = aside.map((a) => {
        const o = others.find((x) => x.address === a);
        const said = list(keptWhy[a]).map(str).filter(Boolean);
        const file = o ? o.file : "";
        // A block set aside in a file is put back by the line Done and --status print, run from the repository root.
        return { address: a, file, why: said.length ? said.join("\n") : whyOf.get(a) || (o && outsideGuide.has(a) && o.provider && o.provider !== "aws" ? `provider ${o.provider} is outside this guide` : ""), ...(file ? { back: `behold cold-start . ${putBackFlag(unitKeyOf(root, deployment), a)}` } : {}) };
      });
      const inCode = new Set(code.map((n) => str(n.address)));
      const extra = code.length ? others.filter((o) => o.course !== "set-aside" && !inCode.has(o.address)).map((o) => o.address) : [];
      // The record's own count covers the code's regenerated values too; they are listed apart.
      // Moving to a new backend, a folder whose run named no resource (every one left out) declares none: a left-out resource counts as left out, never as managed.
      const named = stateless && Array.isArray(u.resources);
      const declared = (code.length ? code.filter((n) => !asideSet.has(str(n.address))).length : named ? 0 : Math.max(0, num(u.declared) - generated.length - aside.filter((a) => whyOf.has(a)).length)) + extra.length;
      const leftBase = list(u.left).map((l) => ({ address: str(l.address), why: str(l.why) })).filter((l) => !asideSet.has(l.address));
      const open = others.filter((o) => o.course === "open");
      const left = tbl
        ? tbl.left.map((a) => ({ address: a, why: whyOf.get(a) || (open.some((o) => o.address === a) ? "its provider is outside this guide" : "it is not in the state") }))
        : [...leftBase.filter((l) => !open.some((o) => o.address === l.address)), ...open.map((o) => ({ address: o.address, why: `provider ${o.provider} is outside this guide` }))];
      // Moving to a new backend: the tool's own plan of the folder, after its last apply.
      const engine = stateless && obj(u.engine) ? u.engine : null;
      const ep = engine && obj(engine.plan) ? engine.plan : null;
      const plan = ep ? { at: str(ep.at), imports: 0, add: num(ep.add), change: num(ep.change), destroy: num(ep.destroy), noChanges: ep.noChanges === true || ep.outputsOnly === true, afterImport: true } : u.plan && typeof u.plan === "object" ? u.plan : null;
      // Moving to a new backend, a unit is proven by its own reading: the release dry run finds its tags or records, and the tool's plan after the last apply changes nothing.
      // A folder with nothing left to manage (every resource left out) is proven by its clean plan alone.
      const proven = stateless ? !!(engine && (num(engine.tagged) + num(engine.records) > 0 || declared === 0) && ep && (ep.noChanges === true || ep.outputsOnly === true)) : !!(plan && plan.afterImport && planSettled(plan));
      const folder = folderName(root);
      const pb = u.planBefore && typeof u.planBefore === "object" && typeof u.planBefore.add === "number" ? { add: num(u.planBefore.add) } : null;
      // Ids by deployment; a folder deployed once may read its folder-wide pairs file.
      const listedPair = (address) => paired.get(`${root}|${deployment}|${address}`) || (perRoot.get(root) === 1 ? paired.get(`${root}||${address}`) : undefined);
      // A resource in state shows the id state holds; the listing may spell it otherwise.
      const held = obj(u.stateIds) ? u.stateIds : {};
      const pairOf = (address) => {
        const p = listedPair(address);
        return p && typeof held[address] === "string" && held[address] ? { ...p, ids: [held[address]] } : p;
      };
      return {
        root,
        folder,
        deployment,
        label: deployment ? `${folder} (${deployment})` : folder,
        declared: tbl ? tbl.inState.length + tbl.left.length : declared,
        code: tbl ? [...tbl.inState, ...tbl.left] : code.map((n) => str(n.address)).filter((a) => !asideSet.has(a)),
        found: Math.min(declared, num(u.matched)),
        handMatched: Math.max(num(u.handMatched), obj(u.how) ? num(u.how.hand) : 0, others.filter((o) => o.course === "hand").length),
        tracked: proven ? (tbl ? tbl.inState.length : Math.max(0, declared - left.length)) : 0,
        aside,
        asideRows,
        others,
        extra,
        proven,
        left,
        plan: u.unmatched === true && !plan ? "Not matched yet" : planText(plan, !!(plan && plan.afterImport)),
        planRaw: plan,
        planRun: !!plan,
        planClean: !!(plan && plan.afterImport && planSettled(plan)),
        // The updates the provider plans on every run, all that the folder's plan still shows.
        everyRun: plan && plan.afterImport && Array.isArray(plan.everyRun) ? plan.everyRun.map(str) : [],
        planBefore: pb,
        appliedAt: str(u.appliedAt),
        appliedBy: u.appliedBy === "behold" || u.appliedBy === "you" ? u.appliedBy : "",
        stateTarget: str(u.stateTarget),
        generated,
        applied: obj(u.applied) ? { add: num(u.applied.add), change: num(u.applied.change), destroy: num(u.applied.destroy) } : null,
        // The engine's ownership rung of each resource, when it gave one.
        ownership: list(u.ownership).filter((o) => obj(o) && OWNERSHIP_RUNGS.includes(o.rung)).map((o) => ({ address: str(o.address), rung: o.rung, reason: str(o.reason) })),
        accepted: list(u.acceptedChanges).map((a) => ({ address: str(a.address), attributes: list(a.attributes).map(str).filter(Boolean), kind: a.kind === "real" || a.kind === "overwrite" || a.kind === "quiet" || a.kind === "computed" ? a.kind : "unread", ...(a.kind === "quiet" ? { quietKind: a.quietKind === "state" ? "state" : "novalue" } : {}), ...(a.kind === "overwrite" && a.unknown === true ? { unknown: true, decided: list(a.decided).map(str).filter(Boolean) } : {}), why: str(a.why), values: obj(a.values) ? a.values : {} })),
        // How each cloud resource was matched; regenerated values are listed apart, so they have no row here.
        how: recorded.length ? Object.fromEntries(Object.keys(HOW).map((k) => [k, k === "generated" ? 0 : recorded.filter((r) => r.how === k).length])) : obj(u.how) ? Object.fromEntries(Object.keys(HOW).map((k) => [k, k === "generated" ? 0 : num(u.how[k])])) : null,
        byRecord,
        // The secret arguments an ignore keeps live: no read returns them, so the state holds none.
        // The run's own reading (edits and the state read) when it gave one; else the secret ignores of the edits.
        keptLive: Array.isArray(u.keptLive) ? list(u.keptLive).map(str).filter(Boolean) : keptLiveArgs(list(u.codeEdits).filter(obj)),
        codeEdits: [
          ...list(u.codeEdits).filter(obj).map((e) => ({ kind: EDITS[e.kind] ? e.kind : "other", file: str(e.file), address: str(e.address), attributes: list(e.attributes).map(str).filter(Boolean), commit: str(e.commit) })),
          // A set-aside that arrives only as an outside resource is still an edit of the code.
          ...aside.filter((a) => !list(u.codeEdits).some((e) => obj(e) && e.kind === "set_aside" && str(e.address) === a)).map((a) => ({ kind: "set_aside", file: "", address: a, attributes: [], commit: "" })),
        ],
        versions: obj(u.versions) ? { terraform: str(u.versions.terraform), providers: list(u.versions.providers).filter(obj).map((x) => ({ source: str(x.source), version: str(x.version) })), lockFileCommitted: typeof u.versions.lockFileCommitted === "boolean" ? u.versions.lockFileCommitted : null } : null,
        state: obj(u.state) && str(u.state.backend) ? { backend: str(u.state.backend), lineage: str(u.state.lineage), serial: typeof u.state.serial === "number" ? num(u.state.serial) : null, sha256: str(u.state.sha256), resources: typeof u.state.resources === "number" ? num(u.state.resources) : null, versioning: str(u.state.versioning), encryption: str(u.state.encryption), locking: str(u.state.locking) } : null,
        // The lines Done prints before the folder's plan line (a secret to set first, named by where its value lives): the report's re-check says them too.
        commands: obj(u.commands) && str(u.commands.init) && str(u.commands.plan) ? { init: str(u.commands.init), plan: str(u.commands.plan), first: list(obj(f.checkFirst) ? f.checkFirst[deployment ? `${folder} (${deployment})` : folder] : []).map(str).filter(Boolean) } : null,
        engine: engine ? { tagged: num(engine.tagged), addresses: list(engine.addresses).map(str).filter(Boolean), ...(Number.isInteger(engine.stamped) ? { stamped: num(engine.stamped) } : {}), records: num(engine.records), outputs: num(engine.outputs), bucket: str(engine.bucket), estate: str(engine.estate), published: list(engine.published).map(str).filter(Boolean), unread: list(engine.unread).filter(obj).map((x) => ({ address: str(x.address), why: str(x.why), ...(x.stamped === true ? { stamped: true } : {}) })) } : null,
        pairOf,
      };
    });
  } else {
    const order = list(files.roots).map((r) => r.dir);
    for (const n of nodes) if (!order.includes(n.root || ".")) order.push(n.root || ".");
    units = order
      .map((dir) => {
        const mine = nodesIn(dir);
        const left = count.leftOut.filter((l) => l.root === dir).map((l) => ({ address: l.address, why: l.reason }));
        const declared = mine.length;
        const proven = stateless && hasDiff;
        const pairOf = (address) => paired.get(`${dir}||${address}`);
        return {
          root: dir,
          folder: folderName(dir),
          deployment: "",
          label: folderName(dir),
          declared,
          code: mine.map((n) => str(n.address)),
          found: mine.filter((n) => pairOf(n.address) || n.ownership === "bound").length,
          handMatched: 0,
          aside: [],
          asideRows: [],
          others: [],
          extra: [],
          tracked: proven ? declared - left.length : 0,
          proven,
          // In the state ending a tag verdict says nothing: what is left is what has no match.
          left: stateless ? left : left.filter((l) => !pairOf(l.address)).map((l) => (/\btags?\b/.test(l.why) ? { ...l, why: "No match is on record." } : l)),
          plan: "Not recorded",
          planRaw: null,
          planRun: false,
          planClean: false,
          planBefore: null,
          appliedAt: "",
          stateTarget: "",
          generated: [],
          applied: null,
          accepted: [],
          how: null,
          codeEdits: [],
          versions: null,
          state: null,
          commands: null,
          engine: null,
          byRecord: new Map(),
          pairOf,
        };
      })
      .filter((u) => u.declared > 0);
  }

  const sum = (k) => units.reduce((a, u) => a + (typeof k === "function" ? k(u) : u[k]), 0);
  const engineRead = stateless && units.some((u) => u.engine);
  const total = sum("declared");
  const tracked = sum("tracked");
  const found = sum("found");

  const sources = indexSources(graph);
  const src = sources[0];
  const notCovered = src && src.coverage && src.coverage.declaredUnlisted ? src.coverage.declaredUnlisted : (files.declared && files.declared.unmapped) || [];
  // The types every resource of which is matched: from each folder's run record where it has one, and from the pairing reports.
  const recoveredTypes = pairedTypes(graph, units.flatMap((u) => (u.byRecord && u.byRecord.size ? u.code.map((a) => ({ address: str(a), paired: u.byRecord.has(str(a)) })) : [])));
  const regions = run && list(run.regions).length ? list(run.regions).map(str).sort() : regionsOf(graph, files);
  const codeRegions = list(files.declared && files.declared.regions).map(str);
  const unlistedRegions = regions.length ? codeRegions.filter((r) => !regions.includes(r)) : [];

  // What this recovery wrote to the account: tags (the tags ending) and the settings terraform wrote from the code.
  const gained = gainedMarkers(f.diff);
  // A value shows only when the plan kept it and its name is not a secret's: else "".
  const valueOf = (a, attr, side) => {
    const x = obj(a.values) && obj(a.values[attr]) ? a.values[attr] : null;
    if (!x || !(side in x) || a.kind === "overwrite") return "";
    // The plan reader marks a sensitive value "(secret)" on both sides: that word is all the report prints.
    if (x[side] === "(secret)") return "(secret)";
    const s = shownValue(attr, x[side]);
    return s === null ? "" : s;
  };
  const settings = units.flatMap((u) => u.accepted.flatMap((a) => a.attributes.map((attr) => ({ address: a.address, folder: u.label, attribute: attr, kind: a.kind, ...(a.quietKind ? { quietKind: a.quietKind } : {}), ...(a.unknown ? { unknown: true, decided: a.decided || [] } : {}), why: a.why || "", before: valueOf(a, attr, "before"), after: valueOf(a, attr, "after"), node: (u.pairOf(a.address) || {}).node || "", ids: (u.pairOf(a.address) || {}).ids || [] }))));
  // A write whose settings include a content hash or a local file path is the code uploaded again from this repository.
  const uploads = new Set(settings.filter((s) => s.kind === "real" && UPLOAD_SETTING.test(s.attribute)).map((s) => `${s.folder}|${s.address}`));
  for (const s of settings) if (s.kind === "real" && uploads.has(`${s.folder}|${s.address}`)) s.kind = "upload";
  const tagNames = [...new Set(gained.flatMap((g) => g.tags.map((t) => t.tag)))].sort();
  // Resources a regenerated value changed: the recovery's own writes too.
  const readersOf = new Map(list(run && run.generatedReaders).filter(obj).map((g) => [str(g.address), list(g.readers).filter(obj).map((r) => ({ address: str(r.address), effect: ["replace", "update", "none"].includes(r.effect) ? r.effect : "" })).filter((r) => r.address && r.effect)]));
  const readerWrites = units.flatMap((u) => u.generated.filter((g) => g.course === "new").flatMap((g) => (readersOf.get(g.address) || []).filter((r) => r.effect !== "none").map((r) => ({ address: r.address, value: g.address, effect: r.effect, folder: u.label, node: (u.pairOf(r.address) || {}).node || "" }))));
  const cov = run && obj(run.coverage) ? { regions: list(run.coverage.regions).map(str).filter(Boolean), accounts: list(run.coverage.accounts).map(str).filter(Boolean), typesNotListed: list(run.coverage.typesNotListed).map(str).filter(Boolean) } : null;
  const unmanaged = list(run && run.unmanaged).filter(obj).map((x) => ({ type: str(x.type), id: str(x.id), why: str(x.why) }));
  const old = run && obj(run.oldService) && typeof run.oldService.cutOff === "boolean" ? { cutOff: run.oldService.cutOff, at: str(run.oldService.at), host: str(run.oldService.host), checks: list(run.oldService.checks).filter(obj).map((c) => ({ text: str(c.text), done: c.done === true })).filter((c) => c.text), remaining: list(run.oldService.remaining).map(str).filter(Boolean), outputs: list(run.oldService.outputs).map(str).filter(Boolean) } : null;
  // Each code edit once: a folder deployed twice carries the same edit on each deployment.
  const edits = [];
  for (const u of units) for (const e of u.codeEdits) if (!edits.some((x) => x.kind === e.kind && (e.kind === "set_aside" ? x.address === e.address && x.folder === u.folder : x.file === e.file && x.address === e.address))) edits.push({ ...e, folder: u.folder });
  const ignored = edits.filter((e) => e.kind === "ignore_changes").reduce((a, e) => a + Math.max(1, e.attributes.length), 0);

  // What changed in the account that this recovery does not explain: one row per resource.
  // Every object an apply of an update or a tag write of this recovery touched is its own; a time that moved alone is no change.
  const outside = [];
  let uncompared = 0;
  let copied = 0;
  let settled = 0;
  let followed = 0;
  // The objects whose listing changed only in what the platform reports: Done's line, said the same here (listingsReading).
  let platform = "";
  // The objects a listing marks as made by the platform itself: Done's line, said the same here, never counted as not made by this recovery.
  let platformMade = "";
  // Whether a change nobody here explains is left: Done's and --status's answer, from the same reading.
  let differ = false;
  if (hasDiff) {
    const ownNames = appliedNames(units.flatMap((u) => u.accepted.map((a) => a.address)), graph && graph.pairing);
    // A tag write is the new backend's: in the state ending a marker tag is no write of this recovery.
    // Stamped: an address marker gained (a label copied alone is a controller's, counted apart).
    const touchedKeys = new Set([...(stateless ? stampedKeys(markerChanges(f.diff).gainedKeys) : []), ...readerWrites.map((r) => r.node).filter(Boolean)]);
    const touchedIds = [];
    // The resources an apply wrote to (an update that keeps every value writes nothing): what follows from them is this recovery's.
    const wroteKeys = new Set();
    const wroteIds = [];
    for (const u of units)
      for (const a of u.accepted) {
        const p = u.pairOf(a.address) || u.pairOf(String(a.address).replace(/\[[^\]]*\]$/, ""));
        if (!p) continue;
        if (p.node) touchedKeys.add(p.node);
        touchedIds.push(...p.ids);
        if (a.kind === "quiet") continue;
        if (p.node) wroteKeys.add(p.node);
        wroteIds.push(...p.ids);
      }
    const touched = (key) => touchedKeys.has(str(key)) || touchedIds.some((id) => str(key) === id || str(key).endsWith(`/${id}`));
    const wrote = (key) => wroteKeys.has(str(key)) || wroteIds.some((id) => str(key) === id || str(key).endsWith(`/${id}`));
    const d = someoneElses(f.diff, touched, ownNames, diffOwners(f.diff), wrote, goneAtFirstRead(graph));
    uncompared = d.uncompared;
    copied = d.own.copied;
    settled = d.own.settled;
    followed = d.own.followed;
    const reading = listingsReading(d, pairedAddressOf(graph && graph.pairing));
    platform = reading.platformLine;
    platformMade = reading.platformMadeLine;
    differ = reading.differ;
    for (const n of d.added) outside.push({ key: str(n.key), name: resourceWords(n.key), what: ["Created"] });
    for (const n of d.removed) outside.push({ key: str(n.key), name: resourceWords(n.key), what: ["Deleted"] });
    for (const c of d.changed) {
      const key = str(c.node.key);
      const t = c.tags;
      const what = [];
      if (t) {
        for (const x of list(t.added)) what.push(changeWords(x.tag, undefined, x.after, true));
        for (const x of list(t.changed)) what.push(changeWords(x.tag, x.before, x.after, true));
        for (const x of list(t.removed)) what.push(changeWords(x.tag, x.before, undefined, true));
      }
      for (const p of c.properties) {
        const path = str(p.path);
        if (TAG_PATH.test(path)) {
          // A tag path the tag reading did not name is still a change.
          if (!t) what.push("Tags changed");
          continue;
        }
        what.push(changeWords(path.replace(/^attrs\./, ""), p.before, p.after));
      }
      if (!what.length) what.push("Changed");
      outside.push({ key, name: resourceWords(key), what: [...new Set(what)] });
    }
    outside.sort(byKey);
  }

  // The settings terraform apply set, one row per resource, with what the second scan saw of it.
  const changedKeys = hasDiff ? list(f.diff.diff.nodes && f.diff.diff.nodes.changed).map((n) => str(n.key)) : [];
  const listedKeys = hasDiff ? [...changedKeys, ...list(f.diff.diff.nodes && f.diff.diff.nodes.added).map((n) => str(n.key))] : [];
  const touched = [];
  for (const s of settings) {
    let t = touched.find((x) => x.address === s.address && x.folder === s.folder);
    if (!t) {
      const keyOf = s.node || (s.ids.length ? changedKeys.find((k) => s.ids.some((id) => k.endsWith(`/${id}`))) || "" : "");
      // "same": the second scan shows no difference on it; "changed": it does; "": the report cannot tell which listed resource it is.
      const scan = !hasDiff || !keyOf ? "" : listedKeys.includes(keyOf) ? "changed" : "same";
      t = { address: s.address, folder: s.folder, scan, settings: [] };
      touched.push(t);
    }
    t.settings.push(s);
  }

  // When the account was listed, and whether that brackets every write. Each
  // write is an apply; it lies after the apply's own start and before the plan
  // that followed it. The order is proven only when every unit carries the
  // time of its apply.
  const listing = (l) => (l && typeof l === "object" && ms(l.at) !== null ? { at: str(l.at), resources: num(l.resources) } : null);
  const first = listing(run && run.firstListing);
  const second = listing(run && run.secondListing);
  const applied = units.map((u) => ms(u.appliedAt));
  const order = run && obj(run.listingOrder) ? run.listingOrder : null;
  const byTimes = !!(first && second && units.length && applied.every((t) => t !== null) && ms(first.at) < Math.min(...applied) && ms(second.at) > Math.max(...applied));
  const before = order ? order.firstBeforeFirstWrite === true && !!first : byTimes;
  const after = order ? order.secondAfterLastWrite === true && !!second : byTimes;
  const bracketed = before && after;

  // Resources in the account that this code does not declare: the first listing, less what was found for the code.

  // The resource list: one row per deployed resource, then each regenerated value, labelled.
  const resources = [];
  for (const u of units) {
    const leftSet = new Set(u.left.map((l) => l.address));
    const asideSet = new Set(u.aside);
    for (const address of [...u.code, ...u.extra]) {
      const p = u.pairOf(address);
      resources.push({ address, folder: u.folder, deployment: u.deployment, id: leftSet.has(address) || asideSet.has(address) ? "" : p && p.ids.length ? p.ids.join(" ") : "", state: asideSet.has(address) ? "set aside" : leftSet.has(address) ? "no match" : p && p.ids.length ? "" : "id not in this export", how: leftSet.has(address) || asideSet.has(address) ? "" : u.byRecord.has(address) ? HOW_SHORT[u.byRecord.get(address)] || "" : p ? p.how : "", ...(p && p.on && !leftSet.has(address) && !asideSet.has(address) ? { on: p.on } : {}) });
    }
  }
  const generated = units.flatMap((u) => u.generated.map((g) => ({ ...g, folder: u.label, clean: u.planClean, shows: u.planClean ? planShowsText(u.planRaw) : "", ignoredIn: g.course === "out" && !!g.foundIn && u.codeEdits.some((e) => e.kind === "ignore_changes" && e.address === g.foundIn) })));
  // A found resource of a type the scan does not read is not in the scan's count.
  const unscanned = new Set(cov ? cov.typesNotListed : []);
  // Resources whose code terraform's generator wrote are in this code once their state is back.
  const generatedIn = list(run && run.generatedCode).filter((g) => obj(g) && g.inState === true && !unscanned.has(str(g.address).split(".")[0])).length;
  const foundScanned = found + generatedIn - resources.filter((r) => r.id && unscanned.has(r.address.split(".")[0])).length;
  // Per listed scope, the count Done says: live resources of the code's kinds that no code claims.
  const notInCodeScopes = list(run && run.notInCode).filter((x) => obj(x) && typeof x.where === "string" && num(x.count) > 0).map((x) => ({ where: str(x.where), count: num(x.count), ...(typeof x.listed === "number" && typeof x.platform === "number" ? { listed: num(x.listed), platform: num(x.platform) } : {}) }));
  const notInCode = notInCodeScopes.length ? null : first && run && foundScanned <= first.resources ? first.resources - foundScanned : null;
  const unread = units.filter((u) => !u.code.length && u.declared > 0).map((u) => u.label);

  // Folders where terraform apply would create what may already exist.
  const unsafe = units.filter((u) => u.planRaw && num(u.planRaw.add) > 0).map((u) => ({ label: u.label, add: num(u.planRaw.add) }));

  const stateFiles = stateless ? [] : units.filter((u) => u.proven && u.stateTarget).map((u) => ({ folder: u.label, where: u.stateTarget }));

  return {
    name,
    ending,
    run: !!run,
    advice: adviceOf(run),
    account: accountText(str(run && run.account), src),
    regions,
    unlistedRegions,
    partial: unlistedRegions.length > 0,
    version: src ? str(src.indexVersion) : "",
    units,
    total,
    tracked,
    found,
    leftCount: sum((u) => u.left.length),
    unconfirmed: sum((u) => (u.proven ? 0 : Math.max(0, u.declared - u.left.length))),
    asideCount: sum((u) => u.aside.length),
    asideRows: units.flatMap((u) => (u.asideRows || []).map((x) => ({ ...x, folder: u.label }))),
    openCount: sum((u) => u.others.filter((o) => o.course === "open").length),
    otherRows: units.flatMap((u) => u.others.filter((o) => o.course === "open").map((o) => ({ address: o.address, folder: u.label, provider: o.provider, course: o.course }))),
    audit: auditOf(run),
    folders: new Set(units.map((u) => u.folder)).size,
    plansRun: units.filter((u) => u.planRun).length,
    plansClean: units.filter((u) => u.planClean).length,
    planBefore: units.length && units.every((u) => u.planBefore) ? sum((u) => u.planBefore.add) : null,
    stateFiles,
    platform,
    platformMade,
    differ,
    stateWord: (() => {
      const words = [...new Set(stateFiles.map((s) => placeWord(s.where)))];
      return words.length === 1 ? words[0] : "";
    })(),
    listings: { first, second, latest: src && typeof src.nodes === "number" ? src.nodes : null, hasDiff, secondListed, bracketed, before, after },
    // Tags: the engine's own count of its tagging write where it was kept, else the release dry run's reading. tagsRead: that reading, said beside it.
    made: { tags: stateless && engineRead ? sum((u) => (u.engine ? (u.engine.stamped ?? u.engine.tagged) : 0)) : stateless && hasDiff ? gained.length : 0, tagsRead: stateless && engineRead ? sum((u) => (u.engine ? u.engine.tagged : 0)) : 0, tagsListed: stateless && hasDiff ? gained.length : 0, tagNames: stateless ? tagNames : [], taggedAt: stateless ? units.flatMap((u) => (u.engine ? u.engine.addresses.map((x) => `${u.label}|${x}`) : [])) : [], settings: settings.map(({ node: _n, ids: _i, ...s }) => s), touched: touched.map((t) => ({ ...t, settings: t.settings.map(({ node: _n, ids: _i, ...s }) => s) })), readers: readerWrites.map(({ node: _n, ...r }) => r), unrecorded: unrecordedChanges(units) },
    localStates: stateless ? 0 : units.filter((u) => u.proven && u.state && u.state.backend === "local").length,
    records: stateless && engineRead ? 0 : stateless ? units.reduce((a, u) => a + (u.state && u.state.resources !== null ? u.state.resources : 0), 0) : 0,
    // The tool's own reading of each folder, when it ran: its tags, its records and the outputs it published.
    engine: engineRead
      ? {
          records: sum((u) => (u.engine ? u.engine.records : 0)),
          outputs: sum((u) => (u.engine ? u.engine.outputs : 0)),
          buckets: [...new Set(units.map((u) => (u.engine ? u.engine.bucket : "")).filter(Boolean))].sort(),
          published: units.filter((u) => u.engine && u.engine.published.length).map((u) => ({ folder: u.label, estate: u.engine.estate, names: u.engine.published })),
          unread: units.flatMap((u) => (u.engine ? u.engine.unread.map((x) => ({ ...x, folder: u.label })) : [])),
        }
      : null,
    coverage: cov,
    scope: cov && cov.regions.length ? cov.regions : regions,
    // A scan of every place ("*"): the places the matched resources sit in, by the listing's own key (provider/scope/place/...), less the scope itself.
    matchedPlaces: [...new Set(list(graph && graph.pairing).flatMap((sec) => list(sec && sec.report && sec.report.paired).map((p) => String((p && p.node) || "").split("/")[2] || "")).map((x) => { try { return decodeURIComponent(x); } catch { return x; } }).filter((x) => x && x !== "*" && x !== PN.scope && x !== "global"))].sort(),
    unmanaged,
    // Read in behold's image: each line goes after the image name in the docker run line.
    image: !!(run && run.image === true),
    oldService: old,
    readersOf,
    edits,
    ignored,
    ignoredBlocks: edits.filter((e) => e.kind === "ignore_changes").length,
    how: units.some((u) => u.how) ? Object.fromEntries(Object.keys(HOW).map((k) => [k, units.reduce((a, u) => a + (u.how ? u.how[k] : 0), 0)])) : null,
    bucketGaps: bucketGaps(units),
    outside,
    uncompared,
    copied,
    followed,
    settled,
    notInCode,
    notInCodeScopes,
    scopeListings: list(run && run.scopeListings).filter((x) => obj(x) && typeof x.where === "string").map((x) => ({ where: str(x.where), first: listing(x.first), second: listing(x.second) })),
    unsafe,
    // A type outside the listing whose resources were paired all the same (by configuration, say) is recovered: in no list of work left.
    left: [...units.flatMap((u) => u.left.map((l) => ({ ...l, folder: u.label }))), ...notCovered.filter((t) => !recoveredTypes.has(str(t))).map((t) => ({ address: str(t), folder: "", why: "Its type is outside the listing. Match its resources by hand." }))],
    generated,
    handMatched: units.filter((u) => u.handMatched > 0).map((u) => ({ folder: u.label, n: u.handMatched })),
    undo: undoView(f.written, f.git, units, folderName),
    resources,
    unread,
    // Each variable's value and its source. A sensitive one never carries its value here.
    values: list(f.values)
      .filter((x) => x && typeof x.name === "string")
      .map((x) => ({ name: x.name, value: x.sensitive || typeof x.value !== "string" ? "" : x.value, source: str(x.source), sensitive: !!x.sensitive })),
  };
}

/** The audit's counts, when the guide ran it and saved its report. */
function auditOf(run) {
  const a = run && obj(run.audit) ? run.audit : null;
  if (!a || !baseName(a.report)) return null;
  return { findings: num(a.findings), shown: num(a.shown), report: baseName(a.report) };
}

/**
 * Per folder, what puts back each file this recovery wrote: a git line for the
 * files git tracks, and by name the files the recovery made, to delete. Never a
 * deleting command: the reader deletes by hand, knowing which.
 */
function undoView(written, git, units, folderName) {
  // A file the ledger says was made and that is no longer there is not left: no list names it.
  const files = list(written).filter((w) => w && str(w.file) && !(w.how === "created" && w.missing === true));
  if (!files.length) return null;
  const repo = !!(git && git.repo);
  const changes = git && Array.isArray(git.changes) ? git.changes : null;
  const statusOf = (file) => (changes ? (changes.find((c) => c && c.file === file) || {}).status : undefined);
  // git can put back a file it tracks: one git shows changed or deleted. A file git shows as untracked, or does not show, it cannot.
  // Without git's list of changes, an edited file is taken as one git tracks, as it was there before the recovery.
  const tracked = (file) => repo && (!changes || (/[MDR]/.test(String(statusOf(file) || "")) && !/\?/.test(String(statusOf(file)))));
  const roots = [...new Set(units.map((u) => u.root))].filter((r) => r !== ".").sort((a, b) => b.length - a.length);
  const rootOf = (file) => roots.find((r) => file === r || file.startsWith(`${r}/`)) || ".";
  const groups = new Map();
  for (const w of files) {
    const r = rootOf(w.file);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(w);
  }
  const hasRootUnit = units.some((u) => u.root === ".");
  const order = [...new Set([...units.map((u) => u.root), ...groups.keys()])].filter((r) => groups.has(r));
  return order.map((r) => {
    const ws = groups.get(r);
    const back = ws.filter((w) => (w.how === "edited" || (w.how === "removed" && changes)) && tracked(w.file)).map((w) => w.file);
    // A file the recovery made and took out again is gone, as before. One it edited that git does not track was new to git: it is listed to delete too.
    const created = ws.filter((w) => w.how === "created" || (w.how === "edited" && repo && changes && !tracked(w.file))).map((w) => w.file);
    // Done's list of new files left (newFilesLeft): a lock file or variables file terraform made here, untracked, is one to delete too.
    if (changes) for (const f of newFilesLeft(changes, files).files) if (rootOf(f) === r && !created.includes(f) && !ws.some((w) => w.file === f && w.how === "edited" && tracked(f))) created.push(f);
    const byHand = !repo ? ws.filter((w) => w.how === "edited").map((w) => w.file) : [];
    // A provider lock file terraform's init rewrote: its own row, with the line that puts the committed one back.
    const lock = ws.filter((w) => w.how === "edited" && w.by === LOCK_REWRITTEN_BY).map((w) => ({ file: w.file, git: repo && tracked(w.file) }));
    return { folder: r === "." && !hasRootUnit ? "Other files" : folderName(r), line: back.length ? `git checkout -- ${back.map(shellWord).join(" ")}` : "", back, created, byHand, lock };
  });
}

/** The scanned places in words: `us-east-1 and global services`. */
const placesText = (regions) => andList(regions.map((r) => (r === "global" ? "global services" : r)));

/**
 * The scope's places for the page's account line, as Done names them: the
 * scanned regions; for a scan of every place ("*"), the places the matched
 * resources sit in, with the family's noun ("zone example.com"); "" when
 * neither names one.
 */
function scopePlaces(v) {
  const named = (v.scope || []).filter((r) => r && r !== "*");
  if (named.length) return placesText(named);
  const at = v.matchedPlaces || [];
  return at.length ? `${PN.place}${at.length === 1 ? "" : "s"} ${andList(at)}` : "";
}

/** A setting that holds a content hash or a local file path: by its name, never by the resource's type. */
const UPLOAD_SETTING = /(_hash|^filename|^source_code_\w+)$/;

/** What the report says of code uploaded again: the resources named, and how to tell whether it changed. */
const uploadSay = (names) => `uploaded the code of ${andList(names)} again from this repository. The code is the same if the repository has not changed since the last deploy: compare the hash.`;

/**
 * The resources of some settings, one per deployment and address: a folder
 * deployed twice has two resources of one address. Every count and table of
 * the report's settings goes through this, so page 1, the account page and
 * the changes page give one number.
 */
export function settingResources(settings) {
  const by = new Map();
  for (const s of settings) if (!by.has(`${s.folder}\0${s.address}`)) by.set(`${s.folder}\0${s.address}`, s);
  return [...by.values()];
}

/** The resources of some settings: each address when three or fewer, else their count. */
function resourcesNamed(settings) {
  const rs = settingResources(settings);
  const twice = new Set(rs.map((s) => s.address).filter((a, i, all) => all.indexOf(a) !== i));
  return rs.length <= 3 ? andList(rs.map((s) => (twice.has(s.address) ? `${s.address} (${s.folder})` : s.address))) : plural(rs.length, "resource");
}

/**
 * One scope's count of live resources no code claims: the sentence Done and
 * --status say too. With the listing's bases (listed, platform) it says how
 * the listed count adds up: the code's own, the platform's, and these.
 */
export function noCodeLine(x) {
  const res = (n) => (n === 1 ? "1 resource" : `${n} resources`);
  const none = `${x.count === 1 ? "has" : "have"} no code in this repository.`;
  if (typeof x.listed !== "number" || typeof x.platform !== "number" || x.listed < x.platform + x.count) return `${res(x.count)} of the kinds this code uses in ${x.where} ${none}`;
  const own = x.listed - x.platform - x.count;
  const parts = [`${own} ${own === 1 ? "is" : "are"} the code's own`, ...(x.platform ? [`${x.platform} the platform made itself`] : []), `${x.count} ${none}`];
  return `Of the ${res(x.listed)} of the kinds this code uses in ${x.where}, ${parts.slice(0, -1).join(", ")}${parts.length > 2 ? "," : ""} and ${parts[parts.length - 1]}`;
}

/** The resources terraform apply set settings on that the second scan shows unchanged. */
const unchangedInScan = (v) => v.made.touched.filter((t) => t.scan === "same");

/** One setting the apply set: `publish: false to true` when the plan kept both values, else its name. */
const settingWords = (s) => (s.before && s.after ? `${s.attribute}: ${s.before} to ${s.after}` : s.attribute);

/** The attributes the plan left for the provider to decide on one resource's secret update, each once. */
const decidedOf = (settings, address) => [...new Set(settings.filter((s) => s.address === address).flatMap((s) => s.decided || []))];

/** The secrets the provider's update ran on, the plan showing no value: one secretRanLine per resource, as Done says them. */
function ranSay(v) {
  const ran = v.made.settings.filter((s) => s.kind === "overwrite" && s.unknown);
  if (!ran.length) return "";
  const notHeld = new Set(v.units.flatMap((u) => u.keptLive || []));
  const by = new Map();
  for (const s of ran) by.set(s.address, [...new Set([...(by.get(s.address) || []), s.attribute])]);
  return [...by].map(([a, attrs]) => secretRanLine(a, attrs, attrs.every((x) => notHeld.has(`${a}.${x}`)), decidedOf(ran, a))).join(" ");
}

/**
 * Each setting an apply of this recovery wrote to the account, once, by
 * address and argument: a code value the plan showed (real, an upload) or a
 * known new secret value. A provider-decided update and a secret whose value
 * the plan did not show are not in it. Page 2's follow-up and the Undo page
 * count this one list.
 */
export function writtenSettings(v) {
  const seen = new Set();
  const out = [];
  for (const s of (v && v.made && v.made.settings) || []) {
    if (!(s.kind === "real" || s.kind === "upload" || (s.kind === "overwrite" && !s.unknown))) continue;
    const k = `${s.folder}\0${s.address}\0${s.attribute}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/**
 * The settings an apply of this recovery set, in two: those the code's value
 * was written for (a known planned value: written to the account, an upload,
 * a known secret overwrite, or recorded in state only), and the provider's own
 * updates (a secret whose value the plan did not show, an every-run update, an
 * update that keeps every value). Every page that counts them uses this split.
 */
export function settingSides(v) {
  const all = (v && v.made && v.made.settings) || [];
  const provider = (s) => (s.kind === "overwrite" && !!s.unknown) || s.kind === "computed" || keptValues(s);
  return { fromCode: all.filter((s) => !provider(s)), fromProvider: all.filter(provider) };
}

/** How many resources a list of settings names, each folder and address once. */
const resourceCount = (settings) => new Set(settings.map((s) => `${s.folder}\0${s.address}`)).size;

/** What this recovery wrote to the account, as a clause list: "added tags to 68 resources", "updated 1 setting in place". */
function madeClauses(v) {
  const out = [];
  // Overwrote: only where the plan showed a known new value over a sensitive argument. A secret whose value the plan did not show is said by secretRanLine.
  const over = new Set(v.made.settings.filter((x) => x.kind === "overwrite" && !x.unknown).map((x) => x.address)).size;
  if (over) out.push(`overwrote ${plural(over, "live secret value")}`);
  if (v.made.tags) out.push(`added tags to ${plural(v.made.tags, "resource")}`);
  const up = [...new Set(v.made.settings.filter((x) => x.kind === "upload").map((x) => x.address))];
  if (up.length) out.push(`uploaded the code of ${andList(up)} again from this repository`);
  const more = (v.made.unrecorded || []).reduce((a, x) => a + x.n, 0);
  if (more) out.push(`updated ${plural(more, "more resource")} in place`);
  const replaced = v.made.readers.filter((r) => r.effect === "replace").length;
  const updated = v.made.readers.filter((r) => r.effect === "update").length;
  if (updated) out.push(`updated ${plural(updated, "resource")} that ${updated === 1 ? "reads" : "read"} a new generated value`);
  if (replaced) out.push(`replaced ${plural(replaced, "resource")} that ${replaced === 1 ? "reads" : "read"} a new generated value`);
  return out;
}

/** The account in one or two sentences, for page 1. */
function accountSentence(v, complete) {
  const L = v.listings;
  if (!L.hasDiff) return { text: `The ${PN.scope} was not scanned a second time.`, tone: "none" };
  const made = madeClauses(v);
  const real = v.made.settings.filter((x) => x.kind === "real");
  // The provider's every-run updates are said once, in the Resources row (everyRunRanLine), never as recorded in state only.
  const unread = v.made.settings.filter((x) => x.kind === "unread" || stateMark(x));
  const kept = v.made.settings.filter(keptValues);
  const settingsSay = [ranSay(v), real.length ? `${plural(real.length, "setting")} of ${resourcesNamed(real)} ${real.length === 1 ? "was" : "were"} written to the ${PN.scope}.` : "", unread.length ? `${plural(unread.length, "setting")} of ${resourcesNamed(unread)} ${unread.length === 1 ? "was" : "were"} recorded in state only.` : "", kept.length ? `${plural(kept.length, "setting")} of ${resourcesNamed(kept)} kept every value the live ${pageThings()} report; the provider still ran ${kept.length === 1 ? "its update" : "their updates"}, so ${stampWords(true, PN.scope)}.` : ""].filter(Boolean);
  const madeSay = [made.length ? `This recovery ${andList(made)}.` : "", ...settingsSay].filter(Boolean).join(" ");
  if (v.differ && v.outside.length) return { text: [madeSay, `${madeSay ? "It" : "This recovery"} did not make the other ${plural(v.outside.length, "change")}. Page 4 lists ${v.outside.length === 1 ? "it" : "them"}.`].filter(Boolean).join(" "), tone: "bad" };
  const when = L.bracketed ? "Scans before and after" : L.first && L.second ? `Scans at ${clockOf(L.first.at)} and ${clockOf(L.second.at)} UTC` : "Two scans";
  // A scan of every place ("*") names no place.
  const named = v.scope.filter((r) => r && r !== "*");
  const where = named.length ? ` in ${placesText(named)}` : "";
  // A setting the apply wrote that the scan does not show: say so here, so page 1 never reads as two claims at odds.
  const same = unchangedInScan(v);
  const sameSay = same.length ? `The second scan shows no difference on ${same.length === v.made.touched.length ? (same.length === 1 ? "that resource" : "those resources") : resourcesNamed(same)} either. Page 4 says why.` : "";
  // A resource changed only in what the platform reports is said as Done says it; "nothing else changed" only with none.
  // What the platform made of itself comes first, so "nothing else" covers it.
  const pm = v.platformMade ? `${v.platformMade} ` : "";
  const other = madeSay || pm ? "else " : "";
  const scans = v.platform ? `${pm}${when} show nothing ${other}created or deleted${where}. ${v.platform}` : `${pm}${when} show nothing ${other}created, changed or deleted${where}.`;
  return { text: [madeSay, scans, sameSay].filter(Boolean).join(" "), tone: complete && L.secondListed ? "ok" : "none" };
}

/** The word for a resource Terraform owns again: "in state", or "managed" in the tags ending. */
const inWord = (v) => (v.ending === "stateless" ? "managed" : "in state");

const outsideSentence = (n) => `${plural(n, "change")} in the ${PN.scope} ${n === 1 ? "was" : "were"} not made by this recovery.`;

/** The line that keeps a teammate from applying where a plan would create what may exist, or "". */
function safetyLine(v) {
  const parts = [];
  if (v.unsafe.length) {
    const n = v.unsafe.reduce((a, u) => a + u.add, 0);
    parts.push(`Do not run terraform apply in ${orList(v.unsafe.map((u) => u.label))} yet. A plan there would create ${plural(n, "resource")} that may already exist.`);
  }
  return parts.join(" ");
}

/**
 * The codes of the follow-ups below. A piece of advice that carries one of
 * these replaces the follow-up line of the same topic.
 */
export const FOLLOW_UP_CODES = {
  ignored: "ignored-settings",
  updated: "setting-updated",
  old: "old-service",
  hand: "hand-match",
  types: "types-outside-scan",
  unmanaged: "unmanaged",
  versioning: "state-versioning",
  encryption: "state-encryption",
  locking: "state-locking",
  stock: "stock-terraform-removes-tags",
  setAside: "set-aside",
  outsideOpen: "outside-open",
  local: "state-local",
};

/** The most advice items page 2 shows; the rest go to the page "What to do next (all)". */
export const ADVICE_ON_PAGE_TWO = 10;

/** Advice from the run record, cleaned: each needs a code, what was found and what to do; the first of a code wins. */
function adviceOf(run) {
  const seen = new Set();
  const out = [];
  for (const a of list(run && run.advice)) {
    if (!a || typeof a !== "object") continue;
    const code = str(a.code).trim();
    const found = str(a.found).trim();
    const to = str(a.do).trim();
    if (!code || !found || !to) continue;
    // A code found in several places is one row: its places listed, its count said.
    if (seen.has(code)) {
      const first = out.find((x) => x.code === code);
      const where = str(a.where).trim();
      if (first && where && !first.places.includes(where)) first.places.push(where);
      continue;
    }
    seen.add(code);
    out.push({ code, found, do: to, where: str(a.where).trim(), places: str(a.where).trim() ? [str(a.where).trim()] : [] });
  }
  for (const x of out) {
    if (x.places.length > 1) {
      x.found = `${x.found} The same in ${plural(x.places.length - 1, "more place")}.`;
      x.where = x.places.join(", ");
    }
    delete x.places;
  }
  return out;
}

/**
 * The follow-ups before anyone relies on this recovery, each with the page
 * that has its detail. `pageOf` names a page's number by its key.
 */
export function followUps(facts, pageOf = () => 0) {
  const v = facts && facts.units ? facts : deckView(facts);
  const at = (key) => (pageOf(key) ? ` Page ${pageOf(key)}.` : "");
  const out = [];
  const has = new Set((v.advice || []).map((a) => a.code));
  const C = FOLLOW_UP_CODES;
  // A live secret the apply overwrote comes first: whatever read the old value fails until it gets the new one.
  const over = v.made.settings.filter((s) => s.kind === "overwrite" && !s.unknown);
  if (over.length) out.push({ key: "overwritten", text: `${SECRET_OVERWRITTEN}: ${andList([...new Set(over.map((s) => s.address))])}. The live ${over.length === 1 ? "one is" : "ones are"} lost. Give whatever read ${over.length === 1 ? "it" : "them"} the new value.${at("accepted")}` });
  // A secret the plan showed no new value for: the provider's update ran. Said as the plan said it.
  const ran = v.made.settings.filter((s) => s.kind === "overwrite" && s.unknown);
  if (ran.length) {
    const notHeld = new Set(v.units.flatMap((u) => u.keptLive || []));
    const by = new Map();
    for (const s of ran) by.set(s.address, [...(by.get(s.address) || []), s.attribute]);
    const said = [...by].map(([a, attrs]) => secretRanLine(a, attrs, attrs.every((x) => notHeld.has(`${a}.${x}`)), decidedOf(ran, a)));
    out.push({ key: "overwritten", text: `${said.join(" ")} Check whatever reads ${ran.length === 1 ? "it" : "them"} still works.${at("accepted")}` });
  }
  for (const g of v.generated.filter((x) => x.course === "out")) out.push({ key: "out", text: `${g.address} is kept out of state.${g.foundIn ? ` Its value lives only in ${g.foundIn}. Change it there by hand when it needs to change.` : " Terraform no longer manages its value."}${at("generated")}` });
  if (v.ignored && !has.has(C.ignored))
    for (const e of v.edits.filter((x) => x.kind === "ignore_changes" && x.attributes.length))
      out.push({ key: "ignored", text: `${e.file} sets ${e.address} to ignore ${andList(e.attributes)}. Changes to ${e.attributes.length === 1 ? "it" : "them"} in the code have no effect. Remove ${e.attributes.length === 1 ? "it" : "them"} from ignore_changes once the code holds the value the ${PN.scope} holds; terraform plan then shows ${planShowsText((v.units.find((u) => u.folder === e.folder) || {}).planRaw || { noChanges: true })}.${at("accepted")}` });
  const up = [...new Set(v.made.settings.filter((s) => s.kind === "upload").map((s) => s.address))];
  if (up.length) out.push({ key: "upload", text: `${v.engine ? "The applies" : "terraform apply"} ${uploadSay(up)}${at("accepted")}` });
  // The settings written come from one list (writtenSettings), the one the Undo page names; an upload and a known secret overwrite have their own follow-up above.
  const real = writtenSettings(v).filter((s) => s.kind === "real");
  const set = [...real, ...v.made.settings.filter((s) => s.kind === "unread" || stateMark(s))];
  if (set.length && !has.has(C.updated)) {
    const unkept = real.filter((s) => !s.before).length;
    const parts = [real.length ? `${real.length} written to the ${PN.scope}` : "", set.length - real.length ? `${set.length - real.length} recorded in state only` : ""].filter(Boolean);
    const lead = parts.length === 1 ? `${plural(set.length, "setting")} from the code ${set.length === 1 ? "was" : "were"} ${real.length ? `written to the ${PN.scope}` : "recorded in state only"}.` : `${v.engine ? "The applies" : "terraform apply"} set ${plural(set.length, "setting")} from the code: ${andList(parts)}.`;
    out.push({ key: "updated", text: `${lead}${unkept ? ` The old ${unkept === 1 ? "value of 1 setting was" : `values of ${unkept} settings were`} not kept.` : ""} Check each against what the ${PN.scope} should hold.${at("accepted")}` });
  }
  // behold cannot see the old service: cutting it off is the reader's to do, whatever was ticked in the guide.
  if (v.oldService && !has.has(C.old)) out.push({ key: "old", text: `Switch off ${v.oldService.host || "the old backend"}: ${v.oldService.checks.length} follow-ups.${at("old")}` });
  const hand = v.handMatched.reduce((a, h) => a + h.n, 0);
  if (hand && !has.has(C.hand)) out.push({ key: "hand", text: `${hand === 1 ? "1 match was" : `${hand} matches were`} confirmed by a person.${at("hand")}` });
  if (v.coverage && v.coverage.typesNotListed.length && !has.has(C.types)) out.push({ key: "types", text: `${plural(v.coverage.typesNotListed.length, "resource type")} ${v.coverage.typesNotListed.length === 1 ? "is" : "are"} outside the scan.${at("account")}` });
  if (v.unmanaged.length && !has.has(C.unmanaged)) out.push({ key: "unmanaged", text: `${v.unmanaged.length === 1 ? "1 similar object" : `${v.unmanaged.length} similar objects`} in the ${PN.scope} ${v.unmanaged.length === 1 ? "is" : "are"} not managed.${at("account")}` });
  if (v.localStates && !has.has(C.local)) out.push({ key: "local", text: `${v.localStates === v.stateFiles.length ? (v.localStates === 1 ? "The state file is a" : "The state files are") : `${plural(v.localStates, "state file")} ${v.localStates === 1 ? "is a" : "are"}`} local ${v.localStates === 1 ? "file" : "files"} in the repository folder. Move ${v.localStates === 1 ? "it" : "them"} to a backend with versioning and locking.${at("where")}` });
  const gaps = v.bucketGaps.filter((g) => !has.has(C[g]));
  if (gaps.length) out.push({ key: "bucket", text: `The ${v.ending === "stateless" ? "records" : "state"} bucket has no ${orList(gaps)}.${at(v.ending === "stateless" ? "" : "where")}` });
  const otherAt = at(pageOf("other") ? "other" : "next");
  if (v.asideCount && !has.has(C.setAside)) {
    const one = v.asideRows.length === 1 ? v.asideRows[0] : null;
    out.push({ key: "set-aside", text: `${one ? `${one.address} is set aside${one.file ? ` in ${one.file}` : ""}.` : `${plural(v.asideCount, "resource")} are set aside. Their code is commented out.`} ${one ? asideTodo(one.why, one.address) : v.asideRows.every((x) => asideTodo(x.why, x.address) === ASIDE_TODO) ? "Delete each block once you are sure the resource is gone. Or put it back and match it." : v.asideRows.some((x) => asideTodo(x.why, x.address) === ASIDE_TODO) ? "Some may be gone and some are still live: the table says which." : "They are still live and out of the state only. Put each back and match it, or import it by hand."}${at("next")}` });
  }
  if (v.openCount && !has.has(C.outsideOpen)) out.push({ key: "outside-open", text: `${plural(v.openCount, "resource")} of other providers ${v.openCount === 1 ? "is" : "are"} not matched.${otherAt}` });
  // A resource the way back could not read: it may carry tags no release line takes off.
  // One the engine stamped in this recovery is said as stamped: the release line reads tags by identity, and settles none for it.
  if (v.engine) for (const u of v.engine.unread) out.push({ key: "unread", text: u.stamped ? `${u.folder}: the tag write stamped ${u.address}, and the release line settles no identity for it. Before any release, take its tofu- tags off with the ${PN.scope}'s own tools.` : `${u.folder}: the release line could not read ${u.address}. Check it for tofu- tags with the ${PN.scope}'s own tools before any release.` });
  if (v.ending === "stateless" && !has.has(C.stock)) out.push({ key: "stock", text: "Any run of stock terraform apply in these folders removes the tags." });
  return out;
}

/**
 * Page 1, as data: the status sentence, the three before-and-after rows, the
 * account sentence and the safety line. The panel's Done step shows the same
 * thing from the same facts.
 */
export function reportView(facts) {
  const v = facts && facts.units ? facts : deckView(facts);
  const L = v.listings;
  const stateless = v.ending === "stateless";
  const complete = v.total > 0 && v.tracked === v.total && v.leftCount === 0 && v.units.every((u) => u.proven);
  const done = complete && L.secondListed;

  let status;
  // A done recovery is "Recovered." in either ending, as the exit status (0) and --status --json ("recovered") say it; a change it did not make follows.
  if (v.outside.length) status = { word: `${!v.run && !stateless ? "Not proven." : done ? "Recovered." : "Not finished."} ${outsideSentence(v.outside.length)}`, tone: "bad" };
  else if (!v.run && !stateless) status = { word: "Not proven. No import is on record.", tone: "warn" };
  else if (done) status = { word: "Recovered.", tone: "ok" };
  else if (complete) status = { word: `Not finished. The ${PN.scope} was not listed a second time.`, tone: "warn" };
  else if (stateless && v.run && v.units.some((u) => !u.proven)) {
    const open = v.units.filter((u) => !u.proven).map((u) => u.label);
    status = { word: `Not finished: ${open.length} of ${plural(v.units.length, "folder")} ${open.length === 1 ? "is" : "are"} open: ${andList(open)}.`, tone: "warn" };
  } else status = { word: `Not finished. ${v.total - v.tracked} of ${plural(v.total, "resource")} ${v.total - v.tracked === 1 ? "is" : "are"} not ${inWord(v)} yet.`, tone: "warn" };
  if (done) status.note = v.engine ? "Each resource now carries its owner in its tags. The records bucket holds the rest." : stateless ? "Terraform's records were rebuilt from the live resources." : `Terraform's state was rebuilt from the live ${PN.scope}.`;

  const notes = [];
  // A folder whose plan shows only the provider's every-run updates is recovered: the updates said in one line, as Done and --status say them.
  // The applies ran them: said as Done says it, with the attributes; else as the plan shows them.
  const ranEvery = v.made.settings.filter((x) => x.kind === "computed").map((x) => ({ address: x.address, attributes: [x.attribute] }));
  const planEvery = v.units.flatMap((u) => u.everyRun || []);
  const everyRun = ranEvery.length ? [everyRunRanLine(ranEvery), everyRunLine(planEvery.filter((a) => !ranEvery.some((x) => x.address === a)))].filter(Boolean).join(" ") : everyRunLine(planEvery);
  if (everyRun) notes.push(everyRun);
  const kept = [...new Set(v.units.flatMap((u) => u.keptLive || []))];
  if (kept.length) notes.push(`Kept live, not in state: ${kept.join(", ")}.`);
  if (v.leftCount) notes.push(`${v.leftCount} ${v.leftCount === 1 ? "is" : "are"} not linked to a ${liveThing()} yet.`);
  // Counted on the table Done counts: the resources in state, the generated values apart.
  const owned = ownershipLine(v.units.flatMap((u) => u.ownership || []), { res: v.tracked, genIn: v.generated.filter((g) => g.course === "import" || g.course === "new" || g.course === "record").length });
  if (owned) notes.push(owned);
  // The engine's own words for each one with no marker: quoted after the count, never inside its sentence.
  const why = ownershipReasons(v.units.flatMap((u) => u.ownership || []));
  // Each line of its own on the page: the lead, the resources, and the engine's words quoted under them.
  if (v.asideRows.length) notes.push(`${v.asideRows.length} set aside: ${v.asideRows.map((x) => `${x.address}${x.file ? ` (${x.file})` : ""}`).join(", ")}.`);
  if (v.unconfirmed) {
    if (stateless) notes.push(v.run ? `${v.unconfirmed} wait for their folder's release dry run and a plan with no changes.` : `${v.unconfirmed} wait for a second listing.`);
    else if (v.run) {
      const toApply = v.units.filter((u) => !u.proven && u.planRaw && !u.planRaw.afterImport && num(u.planRaw.imports) > 0).reduce((a, u) => a + Math.max(0, u.declared - u.left.length), 0);
      if (toApply) notes.push(`${toApply} wait for terraform apply.`);
      if (v.unconfirmed - toApply) notes.push(`${v.unconfirmed - toApply} wait for a terraform plan that confirms the state.`);
    } else notes.push(`${v.found} of ${v.total} found in the ${PN.scope}.`);
  }

  const rows = [];
  rows.push({
    key: "state",
    label: stateless ? "State" : "State file",
    before: { big: "None", small: "" },
    after: stateless
      ? { big: "New backend", small: v.engine ? `Tags on ${v.made.tags} resources. ${capWord(bucketWords(v.engine.records, v.engine.outputs))} in the records bucket. No state lock.` : v.records ? `Tags on ${v.total - v.records} resources. Records for ${v.records}. No state lock.` : "Tags on each resource. No state lock." }
      : v.run
        ? { big: `${v.stateFiles.length} of ${v.units.length}`, small: `state files${v.stateWord && v.stateFiles.length ? ` in ${v.stateWord}` : ""}` }
        : { big: "No record", small: "of a new state" },
    tone: stateless ? "ok" : v.run && v.stateFiles.length === v.units.length && v.units.length > 0 ? "ok" : "warn",
  });
  rows.push({
    key: "resources",
    label: "Resources",
    // Moving to a new backend, the total is the resources recovered plus those left out, each with its noun.
    before: { big: `0 of ${v.total + (stateless ? v.asideCount : 0)}`, small: inWord(v) },
    after: { big: `${v.tracked} of ${v.total + (stateless ? v.asideCount : 0)}`, small: stateless && v.asideCount ? `${inWord(v)}, ${v.asideCount} left out` : inWord(v) },
    note: notes.join(" "),
    ...(why.length ? { quotes: why.map((l) => l.trim()) } : {}),
    tone: complete ? "ok" : "warn",
  });
  let planAfter;
  let planTone = "warn";
  if (!v.run) planAfter = { big: "No record", small: "of a plan" };
  else if (v.plansClean === v.units.length && v.units.length > 0 && v.units.every((u) => u.proven)) {
    const ignoredSay = v.ignored ? `after ${plural(v.ignored, "setting")} ${v.ignored === 1 ? "was" : "were"} set to be ignored` : "";
    // "No changes" only where every plan has zero changes; a plan of the provider's every-run updates is said so (plansShowWords).
    if (v.units.every((u) => u.planRaw && u.planRaw.noChanges === true)) planAfter = { big: "No changes", small: ignoredSay };
    else {
      const w = plansShowWords(v.units.map((u) => u.planRaw));
      const m = /^(\d+ of \d+) (.*)$/.exec(w);
      planAfter = { big: m ? m[1] : w, small: [m ? m[2] : "", ignoredSay].filter(Boolean).join(", ") };
    }
    planTone = "ok";
  } else if (!v.plansRun) planAfter = { big: "Not run", small: "" };
  else {
    const w = plansShowWords(v.units.map((u) => (u.planRaw && u.planRaw.afterImport ? u.planRaw : {})));
    const m = /^(\d+ of \d+) (.*)$/.exec(w);
    planAfter = { big: m ? m[1] : w, small: m ? m[2] : "" };
  }
  const planBefore = v.planBefore !== null ? { big: `Would create ${v.planBefore}`, small: "if applied" } : { big: "No state", small: "nothing to compare with" };
  rows.push({ key: "plan", label: v.engine ? "Plan" : "terraform plan", before: planBefore, after: planAfter, tone: planTone });

  // The words match page 2's own: its list of follow-ups, then the rows under "What to do next".
  const n = followUps(v).length;
  const a = (v.advice || []).length;
  const said = [n ? `${plural(n, "follow-up")} before you rely on this` : "", a ? `${plural(a, "item")} under What to do next` : ""].filter(Boolean);
  return { name: v.name, account: v.account, ending: v.ending, status, rows, line: accountSentence(v, complete), safety: safetyLine(v), followUps: said.length ? `${said.join(" and ")}. See page 2.`.replace(/^./, (c) => c.toUpperCase()) : "" };
}

// The marks differ by shape as well as colour: a tick for ok, a clock for
// waiting, an exclamation in a triangle for a problem, a dash for neutral.
function mark(tone) {
  if (tone === "bad") return `<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8L22.2 20.5H1.8Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 9v5.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17.4" r="1.4" fill="currentColor"/></svg>`;
  const inner =
    tone === "ok"
      ? `<path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`
      : tone === "warn"
        ? `<path d="M12 6.8V12l3.6 2.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<path d="M7.5 12h9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`;
  return `<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="2"/>${inner}</svg>`;
}

/** A string for a CSS `content`, safe inside a style element. */
const cssString = (s) => `"${String(s).replace(/[^A-Za-z0-9 _.,:()-]/g, (c) => `\\${c.codePointAt(0).toString(16)} `)}"`;

const STYLE = `
:root{color-scheme:light dark;
--bg:#e9ebef;--sheet:#ffffff;--ink:#1d2433;--muted:#5d6577;--faint:#8a92a3;--rule:#dfe3ea;--ok:#17703f;--warn:#9a5b00;--bad:#b3261e;--none:#5d6577;
--sans:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{
--bg:#101217;--sheet:#1a1d24;--ink:#e8ebf2;--muted:#a3abbb;--faint:#79819a;--rule:#2d323d;--ok:#5fd08e;--warn:#f0b35a;--bad:#ff8a80;--none:#a3abbb}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 var(--sans)}
code{font-family:var(--mono);font-size:.9em;overflow-wrap:anywhere}
.page{position:relative;display:flex;flex-direction:column;min-height:100vh;background:var(--sheet);padding:clamp(1.5rem,5vw,5.5rem) clamp(1.25rem,6vw,7.5rem) 3.5rem;margin:0 0 1.25rem}
.page:last-child{margin-bottom:0}
.page h2{margin:0 0 .4rem;font-size:clamp(1.6rem,3vw,2.6rem);font-weight:650;letter-spacing:-.02em;line-height:1.15}
.page .lede{margin:0 0 2rem;color:var(--muted);font-size:clamp(1rem,1.4vw,1.25rem)}
.foot{position:absolute;left:clamp(1.25rem,6vw,7.5rem);right:clamp(1.25rem,6vw,7.5rem);bottom:1.25rem;display:flex;justify-content:space-between;color:var(--faint);font-size:.8rem}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}.none{color:var(--none)}
/* Page 1 */
.p1 h1{margin:0 0 .4rem;font-size:clamp(2rem,4vw,3.6rem);line-height:1.05;letter-spacing:-.03em;font-weight:700;overflow-wrap:anywhere}
.p1 .meta{margin:0;color:var(--muted);font-size:clamp(1rem,1.4vw,1.3rem);font-variant-numeric:tabular-nums}
.p1 .meta span+span::before{content:"";display:inline-block;width:.3em;height:.3em;margin:0 .7em .2em;border-radius:50%;background:var(--faint)}
.status{display:flex;align-items:flex-start;gap:.45em;margin:clamp(1rem,3vh,2rem) 0 0;font-size:clamp(1.4rem,2.8vw,2.6rem);font-weight:700;letter-spacing:-.02em;line-height:1.15}
.status .mark,.line .mark{width:1.1em;height:1.1em;flex:none;margin-top:.03em}
.safety{display:flex;align-items:flex-start;gap:.6em;margin:.9rem 0 0;font-size:clamp(1.05rem,1.7vw,1.6rem);font-weight:650;line-height:1.3}
.safety .mark{width:1.1em;height:1.1em;flex:none}
.ba{margin:auto 0;padding:clamp(1.25rem,3.5vh,2.5rem) 0}
.ba .row{display:grid;grid-template-columns:minmax(9rem,.8fr) 1fr 1.25fr;column-gap:clamp(1rem,4vw,5rem);align-items:baseline;padding:clamp(.7rem,1.8vh,1.4rem) 0;border-bottom:1px solid var(--rule)}
.ba .row.head{padding:0 0 .6rem;border-bottom:2px solid var(--rule)}
.ba .h{color:var(--faint);font-size:clamp(.85rem,1.1vw,1.05rem);font-weight:600;letter-spacing:.12em;text-transform:uppercase}
.ba .h.after{color:var(--muted)}
.ba .l{font-size:clamp(1rem,1.5vw,1.45rem);color:var(--muted);font-weight:550}
.ba .big{display:block;font-variant-numeric:tabular-nums;line-height:1.05;letter-spacing:-.03em}
.ba .b .big{font-size:clamp(1.4rem,min(2.8vw,5vh),3.2rem);color:var(--faint);font-weight:550}
.ba .a .big{font-size:clamp(1.8rem,min(4vw,6.4vh),4.8rem);font-weight:750}
.ba .small{display:block;margin-top:.35rem;font-size:clamp(.9rem,1.2vw,1.2rem);color:var(--muted)}
.ba .b .small{color:var(--faint)}
.ba .note{display:block;margin-top:.35rem;font-size:clamp(.95rem,1.3vw,1.3rem);font-weight:650}
.ba .a.ok .big{color:var(--ink)}
.ba .a.warn .big{color:var(--warn)}
.line{margin:0;font-size:clamp(1.1rem,1.9vw,1.9rem);font-weight:600;letter-spacing:-.01em;display:flex;gap:.6em;align-items:flex-start;line-height:1.3}
.status-note{margin:.35rem 0 0;color:var(--muted);font-size:clamp(.9rem,1.2vw,1.15rem)}
.follow{margin:.8rem 0 0;color:var(--muted);font-size:clamp(1rem,1.4vw,1.35rem);font-weight:600}
.nb{white-space:nowrap}
.prov{margin:1.5rem 0 0;color:var(--faint);font-size:.8rem}
.sign{display:grid;grid-template-columns:repeat(auto-fit,minmax(14rem,1fr));gap:1.25rem 2.5rem;margin:2.5rem 0 0}
.sign div{display:flex;flex-direction:column;gap:.3rem}
.sign .k{color:var(--muted);font-size:.85rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase}
.sign .blank{display:block;height:2rem;border-bottom:1px solid var(--ink)}
.prov code{font-size:.95em}
/* Tables */
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{text-align:left;font-size:.8rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:0 1rem .6rem 0;border-bottom:2px solid var(--rule);vertical-align:bottom}
th.grp{border-bottom:1px solid var(--rule);text-align:center;padding-bottom:.3rem}
td{padding:.75rem 1rem .75rem 0;border-bottom:1px solid var(--rule);vertical-align:top;font-size:clamp(.95rem,1.2vw,1.15rem)}
th.n,td.n{text-align:right;white-space:nowrap}
td.n.after{font-weight:700}
td.dim{color:var(--faint)}
td.name{font-weight:600}
.sub{display:block;font-weight:400;color:var(--muted);font-size:.9em}
.sub.warn{color:var(--warn);font-weight:600}
th.gap,td.gap{padding-left:2rem}
tfoot td{border-bottom:0;border-top:2px solid var(--rule);font-weight:700}
td code,li code{font-size:.88em}
.big-pair{display:flex;flex-wrap:wrap;gap:2rem 5rem;margin:0 0 1.5rem}
.big-pair div{min-width:12rem}
.big-pair .n{display:block;font-size:clamp(2.2rem,4.4vw,3.8rem);font-weight:750;line-height:1;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.big-pair .k{display:block;margin-top:.4rem;color:var(--muted);font-size:clamp(.95rem,1.2vw,1.15rem)}
h3{margin:1.75rem 0 .5rem;font-size:1.15rem}
h3 .c{font-variant-numeric:tabular-nums}
p.say{margin:0 0 1rem;font-size:clamp(1rem,1.3vw,1.2rem)}
p.say.strong{font-weight:650}
ul.steps{margin:0 0 1.5rem;padding-left:1.25rem;font-size:clamp(1rem,1.3vw,1.2rem)}
ul.steps li{margin:0 0 .5rem}
table.compact td{padding:.3rem .9rem .3rem 0;font-size:.85rem}
table.compact td:first-child{font-family:var(--mono);font-size:.82rem;overflow-wrap:anywhere}
table.compact.plain td:first-child{font-family:var(--sans)}
table.compact td.id{font-family:var(--mono);font-size:.8rem;color:var(--muted);overflow-wrap:anywhere}
table.advice td{padding:.5rem 1rem .5rem 0;font-size:.95rem}
table.advice td:first-child{width:50%}
.advice-block{margin:0 0 1.5rem}.advice-block h3{margin-top:0}
.advice-block p.more{margin:.75rem 0 0}
td.cmd{font-family:var(--mono);font-size:.85rem;overflow-wrap:anywhere}
.box{display:inline-block;width:1.1em;height:1.1em;border:2px solid var(--ink);border-radius:.15em;vertical-align:middle}
@media (max-width:44rem){
.page{min-height:auto;padding-bottom:3.5rem}
.p1{min-height:100svh}
.ba .row{grid-template-columns:1fr 1.2fr;column-gap:1.25rem;row-gap:.4rem}
.ba .h.lab{display:none}
.ba .l{grid-column:1 / -1;font-size:.85rem;letter-spacing:.06em;text-transform:uppercase}
.wide table,.wide tbody,.wide tfoot,.wide tr,.wide td{display:block;width:100%}
.wide thead{display:none}
.wide tr{padding:.6rem 0;border-bottom:1px solid var(--rule)}
.wide td{border:0;padding:.1rem 0;text-align:left!important;white-space:normal!important}
.wide td.gap{padding-left:0}
.wide td[data-h]:not([data-h=""]){display:grid;grid-template-columns:minmax(6.5rem,38%) 1fr;column-gap:.75rem;align-items:baseline}
.wide td[data-h]:not([data-h=""])::before{content:attr(data-h);color:var(--muted);font:600 .72rem/1.4 var(--sans);letter-spacing:.06em;text-transform:uppercase}
.wide td[data-h] .sub,.wide td[data-h] br+*{grid-column:2}
.wide tfoot tr{border-top:2px solid var(--rule)}}
@media print{
:root{--bg:#f2f3f5;--sheet:#fff;--ink:#000;--muted:#333;--faint:#555;--rule:#bbb;--ok:#000;--warn:#000;--bad:#000;--none:#000}
@page{size:A4 landscape;margin:12mm 12mm 16mm}
body{background:#fff;font-size:11pt}
.page{min-height:auto;margin:0;padding:0}.page+.page{margin-top:8mm}
.p1,.p-rely,.p-folders,.p-account{break-before:page}.p1,.p-rely{break-after:page}
.p1{break-before:auto}
.p1 h1{font-size:26pt}.p1 .meta{font-size:11pt}
.status{font-size:20pt;margin-top:4mm}.status-note,.follow{font-size:11pt}.safety{font-size:13pt}
.ba{margin:0;padding:6mm 0}.ba .row{padding:3mm 0}.ba .a .big{font-size:30pt}.ba .b .big{font-size:20pt}.ba .small,.ba .note{font-size:10pt}.ba .l{font-size:12pt}
.line{font-size:14pt}
.page h2{font-size:18pt}.page .lede{margin:0 0 4mm;font-size:11pt}
h3{margin:5mm 0 2mm;font-size:12pt}p.say,ul.steps{font-size:10.5pt;margin-bottom:3mm}
th{font-size:7.5pt;padding:0 3mm 1.5mm 0}td{padding:1mm 3mm 1mm 0;font-size:9.5pt}table.compact td{padding:.6mm 3mm .6mm 0;font-size:8.5pt}td .sub{display:inline;margin-left:1.5mm}
.big-pair{margin:0 0 4mm}.big-pair .n{font-size:24pt}
.sign .blank{height:10mm}
.foot{display:none}
tr,li{break-inside:avoid}
.advice-block h3,.advice-block .wide{break-after:avoid}.advice-block{break-inside:auto}
table.advice td{font-size:9.5pt}
h2,h3{break-after:avoid}
thead{display:table-header-group}
.ba .a.warn .big{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.15em}}
`;

/** The print rules that carry the repository's name on every sheet, with the sheet's number. */
function printFooter(name) {
  return `@media print{@page{@bottom-left{content:${cssString(`${name}. Terraform state recovery`)};font:9pt sans-serif;color:#444}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:9pt sans-serif;color:#444}}}`;
}

/** A page of the deck, with its footer on screen; in print each sheet carries its own. */
function page(cls, data, body, n, of, name) {
  return `<section class="page ${cls}" data-page="${data}">\n${body}\n<footer class="foot"><span>${esc(name)}</span> <span>Page ${n} of ${of}</span></footer>\n</section>`;
}

function pageOne(r, v, day, stamp) {
  const meta = [r.name ? `Repository ${r.name}` : "", day, r.account, scopePlaces(v)].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("");
  const cell = (c, side, tone) => `<div class="${side}${side === "a" ? ` ${tone}` : ""}"><span class="big">${esc(c.big)}</span>${c.small ? `<span class="small">${esc(c.small)}</span>` : ""}`;
  const rows = r.rows
    .map((row) => `<div class="row"><div class="l" data-row="${row.key}">${esc(row.label)}</div>${cell(row.before, "b")}</div>${cell(row.after, "a", row.tone)}${row.note ? `<span class="note warn" data-note="${row.key}">${esc(row.note)}</span>` : ""}${(row.quotes || []).map((q) => `<span class="note quote" data-quote="${row.key}">${esc(q)}</span>`).join("")}</div></div>`)
    .join("\n");
  const prov = `Written${stamp ? ` ${esc(stamp)}` : ""} by <code>behold export --cold-start</code>${v.version ? ` from listing <code>${esc(v.version)}</code>` : ""}. This report is a snapshot.`;
  return `<div class="top">
<h1>Terraform state recovery</h1>${meta ? `<p class="meta">${meta}</p>` : ""}
<p class="status ${r.status.tone}" data-status="${r.status.tone}">${mark(r.status.tone)}<span>${esc(r.status.word)}</span></p>
${r.status.note ? `<p class="status-note" data-closing="status-note">${esc(r.status.note)}</p>` : ""}
${r.safety ? `<p class="safety bad" data-closing="safety">${mark("bad")}<span>${esc(r.safety)}</span></p>` : ""}
</div>
<div class="ba" data-closing="before-after">
<div class="row head"><div class="h lab"></div><div class="h before">Before</div><div class="h after">After</div></div>
${rows}
</div>
<p class="line ${r.line.tone}" data-closing="account-line">${mark(r.line.tone)}<span>${keep(r.line.text)}</span></p>
${r.followUps ? `<p class="follow" data-closing="follow-ups">${esc(r.followUps)}</p>` : ""}
<p class="prov" data-closing="footer">${prov}</p>`;
}

/** Page 2: what this record is, each follow-up with its page, and the lines a team signs. */
function adviceTable(items) {
  const rows = items.map((a) => `<tr data-advice="${esc(a.code)}"><td>${esc(a.found)}${a.where ? ` <span class="sub"><code>${esc(a.where)}</code></span>` : ""}</td><td>${esc(a.do)}</td></tr>`);
  return table(["Found", "Do"], rows, "advice");
}

function pageRely(v, pageOf) {
  const items = followUps(v, pageOf);
  const advice = v.advice || [];
  const more = advice.length - ADVICE_ON_PAGE_TWO;
  const A = v.audit && v.audit.findings > v.audit.shown ? v.audit : null;
  const auditLine = A ? `<p class="say more" data-closing="audit">${esc(`The full audit has ${plural(A.findings, "finding")}. See ${A.report}.`)}</p>` : "";
  const next = advice.length || A
    ? `<div class="advice-block" data-closing="advice"><h3>What to do next</h3>${advice.length ? adviceTable(advice.slice(0, ADVICE_ON_PAGE_TWO)) : ""}${more > 0 ? `<p class="say more" data-closing="advice-more">${more} more on page ${pageOf("advice")}.</p>` : ""}${auditLine}</div>` : "";
  const sign = ["Recovered by", "Reviewed by", "Date", "Downtime"].map((k) => `<div><span class="k">${k}</span><span class="blank"></span></div>`).join("");
  return `<h2>Before you rely on this</h2>
<p class="say" data-closing="record">${v.ending === "stateless" ? `This is a new record built from the live ${PN.scope}.` : `These are new state files built from the live ${PN.scope}.`} They hold none of the old history and no half-finished work from the last run.</p>
${items.length ? `<ul class="steps" data-closing="follow-ups">${items.map((x) => `<li data-follow="${x.key}">${esc(x.text)}</li>`).join("")}</ul>` : ""}
${next}
<div class="sign" data-closing="sign-off">${sign}</div>`;
}

/** The note on what the counts count, said where counts appear. */
function countNote(v) {
  return v.generated.length ? ` Counts cover ${PN.scope === "cluster" ? "cluster objects" : "live resources"}. Generated values are listed apart and not counted.` : "";
}

function pageFolders(v) {
  const times = (n) => (n === 2 ? "twice" : `${n} times`);
  const twice = [...new Set(v.units.filter((u) => u.deployment).map((u) => u.folder))].filter((fo) => v.units.filter((u) => u.folder === fo).length > 1).map((fo) => `${fo} is deployed ${times(v.units.filter((u) => u.folder === fo).length)}: ${andList(v.units.filter((u) => u.folder === fo).map((u) => u.deployment))}.`);
  const word = v.ending === "stateless" ? "Managed" : "In state";
  const rows = v.units
    .map((u) => {
      const flag = u.left.length || !u.proven;
      const before = u.planBefore ? `Would create ${u.planBefore.add}` : "No state";
      return `<tr data-unit="${esc(u.label)}"><td class="name" data-h="Folder">${esc(u.folder)}${u.deployment ? ` <span class="sub">${esc(u.deployment)}</span>` : ""}</td><td class="n" data-h="Resources">${u.declared + (v.ending === "stateless" ? u.aside.length : 0)}</td><td class="n dim" data-h="${word} before">0</td><td class="n after" data-h="${word} after">${u.tracked}${flag ? ` <span class="sub warn">not done</span>` : ""}</td><td class="dim gap" data-h="Plan before">${esc(before)}</td><td data-h="Plan after">${esc(u.plan)}${u.left.length ? ` <span class="sub warn">${u.left.length} left</span>` : ""}${u.aside.length ? ` <span class="sub warn">${u.aside.length} ${v.ending === "stateless" ? "left out" : "set aside"}</span>` : ""}</td></tr>`;
    })
    .join("\n");
  // Each cloud resource in one row: matched one way, not matched, or set aside. The rows sum to the total, or the table is left out.
  const howRows = v.how ? [...Object.keys(HOW).filter((k) => k !== "generated" && v.how[k]).map((k) => [HOW[k], v.how[k]]), ...(v.leftCount ? [["Not matched yet", v.leftCount]] : [])] : [];
  const howSum = howRows.reduce((a, [, n]) => a + n, 0);
  const how = howRows.length && howSum === v.total
    ? `<h3>How each resource was matched</h3>${table(
        ["How", "Resources"],
        [...howRows.map(([k, n]) => `<tr><td>${esc(k)}</td><td>${n}</td></tr>`), `<tr data-how="all"><td>All</td><td>${howSum}</td></tr>`],
        "compact plain",
      )}`
    : "";
  // Who ran each apply: behold at the person's keypress in the terminal wizard, or the person.
  const ran = v.units.filter((u) => u.appliedBy);
  const applies = ran.length ? `<h3 data-closing="applies">The applies</h3>${table(["Folder", "Run by"], ran.map((u) => `<tr><td class="name">${esc(u.label)}</td><td>${u.appliedBy === "behold" ? "run by behold at your keypress" : "run by you"}</td></tr>`), "compact plain")}` : "";
  return `<h2>By folder</h2>
<p class="lede">${esc(`One row per ${v.units.some((u) => u.deployment) ? "deployment" : "folder"}. ${twice.join(" ")}${countNote(v)}`.replace(/ +/g, " ").trim())}</p>
<div class="wide"><table>
<thead><tr><th rowspan="2">Folder</th><th rowspan="2" class="n">Resources</th><th colspan="2" class="grp">${word}</th><th colspan="2" class="grp gap">terraform plan</th></tr>
<tr><th class="n">Before</th><th class="n">After</th><th class="gap">Before</th><th>After</th></tr></thead>
<tbody>
${rows}
</tbody>
<tfoot><tr><td data-h="">All</td><td class="n" data-h="Resources">${v.total + (v.ending === "stateless" ? v.asideCount : 0)}</td><td class="n" data-h="${word} before">0</td><td class="n" data-h="${word} after">${v.tracked}</td><td class="gap" data-h="">${v.planBefore !== null ? `Would create ${v.planBefore}` : ""}</td><td data-h="Plan after">${esc(plansShowWords(v.units.map((u) => (u.planRaw && u.planRaw.afterImport ? u.planRaw : {}))))}${v.ignored ? `, with ${plural(v.ignored, "setting")} ignored` : ""}</td></tr></tfoot>
</table></div>
${applies}
${how}`;
}

/** What the account claim rests on: when it was scanned, and whether that brackets every write. */
function evidence(v) {
  const L = v.listings;
  if (L.first && L.second) {
    const a = `Scanned at ${clockOf(L.first.at)} UTC${L.before ? ", before the first write" : ""}.`;
    const b = `Scanned again at ${clockOf(L.second.at)} UTC${L.after ? ", after the last write" : ""}.`;
    return L.before || L.after ? `${a} ${b}` : `Scanned at ${clockOf(L.first.at)} and ${clockOf(L.second.at)} UTC.`;
  }
  const one = L.first || L.second;
  return one ? `Scanned at ${clockOf(one.at)} UTC.` : "";
}

function pageAccount(v) {
  const L = v.listings;
  const C = v.coverage;
  const accounts = C && C.accounts.length ? `${PN.name ? `${PN.name} ${PN.scope}` : capWord(PN.scope)}${C.accounts.length === 1 ? "" : "s"} ${andList(C.accounts)}` : v.account;
  const scope = [
    `${accounts ? `${accounts}` : `The ${PN.scope}`}${scopePlaces(v) ? `, ${scopePlaces(v)}` : ""}.`,
    v.partial ? `The code also uses ${andList(v.unlistedRegions)}. ${v.unlistedRegions.length === 1 ? "It was" : "They were"} not scanned.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const pair = [];
  // Several scopes listed: each scope's own numbers, named, never one sum.
  for (const x of v.scopeListings)
    for (const l of [x.first, x.second].filter(Boolean)) pair.push(`<div><span class="n">${l.resources}</span><span class="k">resources in ${esc(x.where)} at ${esc(clockOf(l.at))} UTC</span></div>`);
  if (!v.scopeListings.length && L.first) pair.push(`<div><span class="n">${L.first.resources}</span><span class="k">resources at ${esc(clockOf(L.first.at))} UTC</span></div>`);
  if (!v.scopeListings.length && L.second) pair.push(`<div><span class="n">${L.second.resources}</span><span class="k">resources at ${esc(clockOf(L.second.at))} UTC</span></div>`);
  if (!L.first && !L.second && L.latest !== null) pair.push(`<div><span class="n">${L.latest}</span><span class="k">resources of every kind in the latest scan</span></div>`);
  const ev = evidence(v);
  const types = C && C.typesNotListed.length ? `<p class="say" data-closing="types">${plural(C.typesNotListed.length, "resource type")} ${C.typesNotListed.length === 1 ? "is" : "are"} outside the scan: ${esc(andList(C.typesNotListed))}. Changes to ${C.typesNotListed.length === 1 ? "it are" : "them are"} not seen here.</p>` : "";
  const unmanaged = v.unmanaged.length
    ? `<h3 data-closing="unmanaged">Not managed: <span class="c">${v.unmanaged.length}</span></h3><p class="say">${v.unmanaged.length === 1 ? "1 object" : `${v.unmanaged.length} objects`} in the ${PN.scope} ${v.unmanaged.length === 1 ? "looks" : "look"} like this code's resources. Not managed, left untouched.</p>${table(["Type", "ID", "Why"], v.unmanaged.map((x) => `<tr><td>${esc(x.type)}</td><td><code>${esc(x.id)}</code></td><td>${esc(x.why)}</td></tr>`), "compact")}`
    : v.notInCodeScopes.length
      ? v.notInCodeScopes.map((x) => `<p class="say" data-closing="not-in-code">${esc(noCodeLine(x))} Left untouched.</p>`).join("")
    : v.notInCode
      ? `<p class="say" data-closing="not-in-code">${plural(v.notInCode, "resource")} in the ${PN.scope} ${v.notInCode === 1 ? "is" : "are"} not in this code. Left untouched.</p>`
      : "";
  let body;
  if (!L.hasDiff) body = `<p class="say warn" data-closing="diff">The ${PN.scope} was not scanned a second time. There is nothing to compare yet.</p>`;
  else {
    const M = v.made;
    // One row per resource, counted as resources: the count above the table is its row count.
    // A resource whose every setting changes no value is counted apart from the ones written.
    const quietOnly = (t) => t.settings.length > 0 && t.settings.every((x) => x.kind === "quiet");
    const wrote = M.touched.filter((t) => !quietOnly(t));
    const stillN = M.touched.length - wrote.length;
    // Each resource of quiet updates only, by its kind: state's sensitivity marks only, or every value kept while the provider's update ran.
    const stillState = M.touched.filter((t) => quietOnly(t) && t.settings.every((x) => x.quietKind === "state")).length;
    // A resource the tag write stamped and an apply wrote to is one resource changed.
    const tagged = new Set(M.taggedAt || []);
    const madeN = M.tags + wrote.filter((t) => !tagged.has(`${t.folder}|${t.address}`)).length + M.readers.length + M.unrecorded.reduce((a, x) => a + x.n, 0);
    const scanCell = (t) => (t === "same" ? "No difference" : t === "changed" ? "Changed" : "Not compared");
    const scanCol = M.touched.length > 0;
    const row = (cls, res, what, scan) => `<tr${cls}><td data-h="Resource">${res}</td><td data-h="What this recovery did">${what}</td>${scanCol ? `<td data-h="Second scan">${scan}</td>` : ""}</tr>`;
    const madeRows = [];
    // Each count as what it is: the engine's write, the release dry run's reading, the second scan.
    // The engine's count and the release dry run's reading, in Done's words, whenever the dry run read them.
    const fewer = !!M.tagsRead && M.tagsRead < M.tags;
    const read = M.tagsRead ? ` The engine tagged ${plural(M.tags, "resource")}. The release dry run reads the tags on ${M.tagsRead} of them.` : "";
    const scan = M.tagsListed < (fewer ? M.tagsRead : M.tags) ? ` The second scan shows them on ${M.tagsListed}. A scan does not read the tags of every type.` : "";
    const seen = `${read}${scan}${scan && !read ? ` The tool's own reading of each folder counts all ${M.tags}.` : ""}`;
    if (M.tags) madeRows.push(row("", plural(M.tags, "resource"), `Tags added${M.tagNames.length ? `: ${esc(M.tagNames.join(", "))}` : ""}.${esc(seen)}`, ""));
    const over = (t) => t.settings.some((x) => x.kind === "overwrite");
    for (const t of [...wrote.filter(over), ...wrote.filter((x) => !over(x))]) {
      const lines = [];
      const o = t.settings.filter((x) => x.kind === "overwrite" && !x.unknown);
      if (o.length) lines.push(`${SECRET_OVERWRITTEN}: ${esc(o.map((x) => x.attribute).join(", "))}. The live one is lost.`);
      const ou = t.settings.filter((x) => x.kind === "overwrite" && x.unknown);
      if (ou.length) lines.push(esc(secretRanLine(ou[0].address, ou.map((x) => x.attribute), ou.every((x) => (v.units.find((u) => u.label === x.folder) || {}).keptLive?.includes(`${x.address}.${x.attribute}`)), decidedOf(ou, ou[0].address))));
      const up = t.settings.filter((x) => x.kind === "upload");
      if (up.length) lines.push(`Its code uploaded again from this repository, written to the ${PN.scope}: ${esc(up.map(settingWords).join(", "))}.${up.some((x) => !x.before) ? " Old value not kept." : ""}`);
      const r = t.settings.filter((x) => x.kind === "real");
      if (r.length) lines.push(`Written to the ${PN.scope}: ${esc(r.map(settingWords).join(", "))}.${r.some((x) => !x.before) ? " Old value not kept." : ""}`);
      const u = t.settings.filter((x) => x.kind === "unread");
      if (u.length) lines.push(`Recorded in state only: ${esc(u.map((x) => x.attribute).join(", "))}. The import could not read ${u.length === 1 ? "it" : "them"} back.`);
      const q = t.settings.filter(stateMark);
      if (q.length) lines.push(`Recorded in state only, no provider called: ${esc(q[0].why || q.map((x) => x.attribute).join(", "))}.`);
      const kv = t.settings.filter(keptValues);
      if (kv.length) lines.push(`Every value it reports kept; the provider still ran its update, so ${stampWords(true, PN.scope)}: ${esc(kv[0].why || kv.map((x) => x.attribute).join(", "))}.`);
      const scan = up.length && t.scan === "same" ? "No difference: the scan does not read uploaded code" : scanCell(t.scan);
      madeRows.push(row(o.length ? ' class="bad" data-overwrite="1"' : "", `<code>${esc(t.address)}</code> <span class="sub">${esc(t.folder)}</span>`, lines.join("<br>"), scan));
    }
    for (const x of M.unrecorded) madeRows.push(row("", `${plural(x.n, "resource")} <span class="sub">${esc(x.folder)}</span>`, "Updated in place by terraform apply. The settings were not recorded.", ""));
    for (const r of M.readers) madeRows.push(row("", `<code>${esc(r.address)}</code> <span class="sub">${esc(r.folder)}</span>`, `${r.effect === "replace" ? "Replaced" : "Updated in place"}: it reads ${esc(r.value)}, which is new.`, ""));
    const same = unchangedInScan(v);
    const why = same.length
      ? `<p class="say" data-closing="scan-same">${esc(`The second scan shows no difference on ${same.length <= 3 ? andList(same.map((t) => t.address)) : `${same.length} of these resources`}. The scan reads only what the ${PN.scope} reports for each ${PN.scope === "cluster" ? "object" : "resource"}. The ${PN.scope} does not report ${same.length === 1 ? "this setting" : "these settings"}, or reports the same value as before.${same.some((t) => t.settings.some((x) => x.kind === "upload")) ? " The scan does not read uploaded code." : ""}`)}</p>`
      : "";
    const records = v.engine && (v.engine.records || v.engine.outputs) ? `<p class="say" data-closing="records">The records bucket${v.engine.buckets.length ? ` ${esc(andList(v.engine.buckets))}` : ""} holds ${bucketWords(v.engine.records, v.engine.outputs)}.${v.engine.records ? " The records hold what the tags cannot carry." : ""}</p>` : v.records ? `<p class="say" data-closing="records">${plural(v.records, "resource")} that cannot carry tags ${v.records === 1 ? "is" : "are"} recorded in the records bucket.</p>` : "";
    const created = v.units.reduce((a, u) => a + (u.applied ? u.applied.add : 0), 0) || M.readers.filter((r) => r.effect === "replace").length;
    const deleted = v.units.reduce((a, u) => a + (u.applied ? u.applied.destroy : 0), 0) || M.readers.filter((r) => r.effect === "replace").length;
    const cd = `${created ? `${created} created.` : "None created."} ${deleted ? `${deleted} deleted.` : "None deleted."}`;
    const still = stillN ? `<p class="say" data-closing="quiet-updates">${esc(appliedQuietLine(stillState, stillN - stillState, pageThings(), PN.scope))}</p>` : "";
    const copies = `${v.copied ? `<p class="say" data-closing="copied">${esc(copiedLine(v.copied))}</p>` : ""}${v.followed ? `<p class="say" data-closing="followed">${esc(followedLine(v.followed))}</p>` : ""}${v.settled ? `<p class="say" data-closing="settled">${esc(settledLine(v.settled))}</p>` : ""}`;
    const made = `<h3 data-closing="made">Changed by this recovery's applies: <span class="c">${plural(madeN, "resource")}</span>. ${cd}</h3>${madeN ? table(["Resource", "What this recovery did", ...(scanCol ? ["Second scan"] : [])], madeRows) : `<p class="say">None.</p>`}${copies}${still}${why}${records}`;
    const out = v.outside.length
      ? `<h3 class="bad" data-closing="outside">Not made by this recovery: <span class="c">${v.outside.length}</span></h3><p class="say bad strong">${esc(outsideSentence(v.outside.length))}</p>${table(
          ["Resource", "What changed"],
          v.outside.map((x) => `<tr><td data-h="Resource">${esc(x.name)}</td><td data-h="What changed">${x.what.map(esc).join("<br>")}</td></tr>`),
        )}`
      : `<h3 data-closing="outside">Not made by this recovery: <span class="c">0</span></h3>`;
    const unc = v.uncompared ? `<p class="say warn" data-closing="uncompared">${esc(uncomparedLine(v.uncompared))}</p>` : "";
    const plat = `${v.platformMade ? `<p class="say" data-closing="platform-made">${esc(v.platformMade)}</p>` : ""}${v.platform ? `<p class="say" data-closing="platform">${esc(v.platform)}</p>` : ""}`;
    // "Nothing else changed" only when every change is accounted for above: none uncompared, none the platform made or reports.
    body = `${made}\n${out}\n${unc}${plat}${v.uncompared || v.platform || v.platformMade ? "" : `<p class="say strong" data-closing="diff">Nothing else changed.</p>`}`;
  }
  return `<h2>${esc(capWord(PN.scope))} changes</h2>
<p class="lede">${esc([scope, ev].filter(Boolean).join(" "))}</p>
${pair.length ? `<div class="big-pair" data-closing="listings">${pair.join("")}</div>` : ""}
${L.hasDiff ? `<p class="say" data-closing="compares">Each scan reads the settings and tags of every resource it covers. The two scans are compared resource by resource.</p>` : ""}
${types}
${body}
${unmanaged}`;
}

/** A table that stacks on a phone: each cell carries its column's name. */
function table(head, rows, cls = "") {
  const labelled = rows.map((r) => (r.includes("data-h=") ? r : r.replace(/<td(?=[ >])/g, (() => {
    let i = 0;
    return () => `<td data-h="${esc(head[i++] || "")}"`;
  })())));
  return `<div class="wide"><table${cls ? ` class="${cls}"` : ""}><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>\n${labelled.join("\n")}\n</tbody></table></div>`;
}

/** What the report calls a live secret the apply overwrote. */
export const SECRET_OVERWRITTEN = "Secret value overwritten";

function pageAccepted(v) {
  const group = (kind, say, unknown = false) => {
    const rows = v.made.settings.filter((s) => s.kind === kind && (kind !== "overwrite" || !!s.unknown === unknown));
    const kept = (x) => (x ? esc(x) : "not kept");
    // A secret the plan left to the provider: one cell says so, with no old and new value that would read as a change.
    if (kind === "overwrite" && unknown) return rows.length ? `<p class="say">${say}</p>${table(["Resource", "Folder", "Setting", "Value"], rows.map((s) => `<tr><td><code>${esc(s.address)}</code></td><td>${esc(s.folder)}</td><td><code>${esc(s.attribute)}</code></td><td>${esc(DECIDED_CELL)}</td></tr>`))}` : "";
    return rows.length ? `<p class="say">${say}</p>${table(["Resource", "Folder", "Setting", "Old value", "New value"], rows.map((s) => `<tr><td><code>${esc(s.address)}</code></td><td>${esc(s.folder)}</td><td><code>${esc(s.attribute)}</code></td><td>${kind === "unread" ? "not read" : kept(s.before)}</td><td>${kind === "overwrite" ? "secret, not shown" : kept(s.after)}</td></tr>`))}` : "";
  };
  const edits = v.edits.length
    ? `<h3 data-closing="code-edits">Code changed by this recovery: <span class="c">${v.edits.length}</span></h3>${v.ignored ? `<p class="say">${plural(v.ignored, "setting")} in ${plural(v.ignoredBlocks, "block")} ${v.ignored === 1 ? "is" : "are"} set to be ignored. Terraform no longer updates these from the code.</p>` : ""}${table(
        ["What", "File", "Resource", "Settings", "Commit"],
        v.edits.map((e) => `<tr><td>${esc(EDITS[e.kind])}</td><td><code>${esc(e.file)}</code></td><td>${e.address ? `<code>${esc(e.address)}</code>` : ""}</td><td>${esc(e.attributes.join(", "))}</td><td><code>${esc(e.commit)}</code></td></tr>`),
      )}`
    : "";
  // The settings the code's value was written for, apart from the provider's own updates (settingSides): only the first are "from the code".
  const { fromCode, fromProvider } = settingSides(v);
  const pub = v.engine && v.engine.published.length
    ? `<h3 data-closing="published">Outputs published: <span class="c">${v.engine.published.reduce((a, p) => a + p.names.length, 0)}</span></h3><p class="say">Each folder below published its outputs to the records bucket. A folder that reads them now reads them there.</p>${table(["Folder", "Outputs"], v.engine.published.map((p) => `<tr><td class="name">${esc(p.folder)}</td><td>${p.names.map((x) => `<code>${esc(x)}</code>`).join(", ")}</td></tr>`))}`
    : "";
  const costLine = v.edits.some((e) => e.kind === "set_aside") ? `<p class="say" data-closing="set-aside-cost">This code is commented out. Terraform does not manage these resources.</p>` : "";
  return `<h2>Changes in this recovery</h2>
${fromCode.length ? `<p class="lede">${v.engine ? "The applies" : "terraform apply"} set ${plural(fromCode.length, "setting")} on ${plural(resourceCount(fromCode), "resource")} from the code. Each was written to the ${PN.scope} or recorded in state only. Old and new values show where the plan kept them and they are not secret.</p>` : ""}
${fromProvider.length ? `<p class="lede" data-closing="provider-updates">${esc(`${SECRET_UPDATED} on ${plural(resourceCount(fromProvider), "resource")}.`)}</p>` : ""}
${group("overwrite", `${SECRET_OVERWRITTEN}. The apply wrote the code's value over the live secret. The live one is lost.`).replace("<p class=\"say\">", "<h3 class=\"bad\" data-closing=\"overwritten\">" + SECRET_OVERWRITTEN + "</h3><p class=\"say bad\">")}
${group("overwrite", `${SECRET_UPDATED} on these secrets. The provider decided each value at apply; the plan did not show it.`, true)}
${group("upload", `Written to the ${PN.scope}: code uploaded again from this repository. The code is the same if the repository has not changed since the last deploy: compare the hash.`)}
${group("real", `Written to the ${PN.scope}. The ${PN.scope} held a different value.`)}
${group("unread", "Recorded in state only. The import could not read these back, so their old values are unknown.")}
${quietGroup(v)}
${pub}
${edits}
${costLine}`;
}

/** The updates the engine said apart from the writing ones, one line for each kind, then each with its reason. */
function quietGroup(v) {
  const rows = v.made.settings.filter((s) => s.kind === "quiet");
  const by = settingResources(rows);
  const st = by.filter(stateMark).length;
  const nv = by.length - st;
  const said = [st ? `${plural(st, "update")} ${st === 1 ? "changes" : "change"} how state marks a value's sensitivity; the apply records ${st === 1 ? "it" : "them"} in state and calls no provider.` : "", nv ? `${plural(nv, "update")} ${nv === 1 ? "keeps" : "keep"} every value your live ${pageThings()} report; the provider still runs its update, so ${stampWords(false, PN.scope)}.` : ""].filter(Boolean).join(" ");
  const quiet = by.length ? `<p class="say" data-closing="quiet">${esc(said)}</p>${table(["Resource", "Folder", "Why"], by.map((s) => `<tr><td><code>${esc(s.address)}</code></td><td>${esc(s.folder)}</td><td>${esc(s.why)}</td></tr>`))}` : "";
  // The engine's computed-only updates: planned on every run, never quiet, never counted against a clean plan.
  // Each settings row is one attribute: a resource's attributes are its rows' attributes.
  const compRows = v.made.settings.filter((s) => s.kind === "computed");
  const comp = settingResources(compRows);
  const attrsOf = (s) => [...new Set(compRows.filter((x) => x.folder === s.folder && x.address === s.address).map((x) => x.attribute).filter(Boolean))];
  const computed = comp.length ? `<p class="say" data-closing="computed">${plural(comp.length, "update")} the provider ran, as it does on every run; your code asks for no change.</p>${table(["Resource", "Folder", "Attributes"], comp.map((s) => `<tr><td><code>${esc(s.address)}</code></td><td>${esc(s.folder)}</td><td>${esc(attrsOf(s).join(", "))}</td></tr>`))}` : "";
  return quiet + computed;
}

function pageGenerated(v) {
  const effect = { replace: "replaced", update: "updated", none: "no change" };
  // Whether the live value changed comes first: a live secret the apply overwrote, or a reader of a new value it updated.
  const overwritten = new Set(v.made.settings.filter((s) => s.kind === "overwrite").map((s) => s.address));
  const live = (g) => ((g.foundIn && overwritten.has(g.foundIn)) || (v.readersOf.get(g.address) || []).some((r) => overwritten.has(r.address) || (g.course === "new" && r.effect !== "none")) ? "The live value changed." : "The live value did not change.");
  const what = (g) => `${live(g)} ${held(g)}`;
  // Moving to a new backend, a record holds each value: no sentence names a state.
  const keeper = v.ending === "stateless" ? "Its record" : "State";
  const held = (g) => {
    if (g.course === "record") return `Recovered by record, read back from ${g.foundIn}.`;
    if (g.course === "import") return `${keeper} holds the old value, imported.`;
    if (g.course === "out") return `Left out of ${v.ending === "stateless" ? "the records" : "state"}.${g.foundIn ? ` ${g.foundIn} ${g.ignoredIn ? "ignores changes to it in the code" : "holds it"}.` : ""}`;
    if (g.course === "new") return v.readersOf.has(g.address) || !g.clean ? `${keeper} holds a new value.` : `${keeper} holds a new value. terraform plan shows ${g.shows}, so nothing that uses it changed.`;
    return v.ending === "stateless" ? "Left out. No record carries it yet." : "Left out. It is not in the state yet.";
  };
  const readers = (g) => (v.readersOf.get(g.address) || []).map((r) => `${r.address} (${effect[r.effect]})`).join(", ");
  const any = v.generated.some((g) => v.readersOf.has(g.address));
  return `<h2>Generated values</h2>
<p class="lede">These values lived only in the lost state. They are not counted as resources.</p>
${table(["Resource", "Folder", "What happened", ...(any ? ["Read by"] : [])], v.generated.map((g) => `<tr><td><code>${esc(g.address)}</code></td><td>${esc(g.folder)}</td><td>${esc(what(g))}</td>${any ? `<td>${esc(readers(g))}</td>` : ""}</tr>`))}`;
}

function pageHand(v) {
  const n = v.handMatched.reduce((a, h) => a + h.n, 0);
  return `<h2>Manual matches</h2>
<p class="lede">A person chose the ${liveThing()} for ${plural(n, "resource")}.</p>
<p class="say">The plan after the import confirms each object fits the code. It cannot tell apart objects the code describes identically.</p>
${table(["Folder", "Resources"], v.handMatched.map((h) => `<tr><td class="name">${esc(h.folder)}</td><td>${h.n}</td></tr>`))}`;
}

function pageValues(v) {
  return `<h2>Values behold found</h2>
${table(["Variable", "Value", "Source"], v.values.map((x) => `<tr><td><code>${esc(x.name)}</code></td><td>${x.sensitive ? "sensitive, not shown" : x.value ? `<code>${esc(x.value)}</code>` : ""}</td><td>${esc(x.source)}</td></tr>`))}`;
}

/** Addresses whose state holds a secret in clear text: generated passwords and keys, and secret-holding resources of the code. */
const SECRET_TYPE = /^(random_password|tls_private_key|aws_ssm_parameter|aws_secretsmanager_secret_version|aws_db_instance|aws_rds_cluster|aws_iam_access_key)\./;

/** A state's resource count, split into cloud resources and regenerated values when it holds both. */
function inStateWords(n, u) {
  const gen = u.generated.filter((g) => g.course !== "left-out").length;
  // Split only when the parts add up to the state's own count.
  if (!gen || n !== u.declared + gen) return plural(n, "resource");
  return `${plural(n, "resource")}: ${plural(n - gen, liveThing())} and ${plural(gen, "generated value")}`;
}

function pageWhere(v) {
  // Every deployment has a row, so the count on page 1 is a count of these rows.
  const proven = v.units.filter((u) => u.proven && u.stateTarget);
  const some = v.stateFiles.length < v.units.length ? `<p class="lede">${esc(`${v.stateFiles.length} of ${plural(v.units.length, "state file")} are proven by a terraform plan that shows ${planShowsText(proven.map((u) => u.planRaw))}.`)}</p>` : "";
  const placeRows = v.units.map((u) => `<tr><td class="name">${esc(u.label)}</td><td>${u.stateTarget ? `<code>${esc(u.stateTarget)}</code>` : "No state written"}</td><td>${u.proven && u.stateTarget ? esc(`terraform plan shows ${planShowsText(u.planRaw)}`) : `<span class="warn">${u.stateTarget ? (u.planRaw && u.planRaw.afterImport ? "terraform plan shows changes" : "Waiting for terraform plan after the import") : "Not written"}</span>`}</td></tr>`);
  const rec = proven.filter((u) => u.state || u.versions || u.commands);
  const short = (s, n) => (s.length > n ? s.slice(0, n) : s);
  const recRows = rec.map((u) => {
    const st = u.state;
    const state = st ? [st.serial !== null ? `serial ${st.serial}` : "", st.lineage ? `lineage ${short(st.lineage, 8)}` : "", st.sha256 ? `sha256 ${short(st.sha256, 12)}` : "", st.resources !== null ? inStateWords(st.resources, u) : ""].filter(Boolean).join(", ") : "";
    const bucket = st ? (st.backend === "local" ? "a local file" : [`versioning ${st.versioning || "unknown"}`, `encryption ${st.encryption || "none"}`, `locking ${st.locking || "none"}`].join(", ")) : "";
    const V = u.versions;
    const versions = V ? [V.terraform ? `Terraform ${V.terraform}` : "", ...V.providers.map((p) => `${p.source} ${p.version}`), V.lockFileCommitted === false ? "lock file not committed" : ""].filter(Boolean).join(", ") : "";
    const check = u.commands ? `${u.commands.first.map((l) => (/^\s/.test(l) ? `<code>${esc(l.trim())}</code><br>` : `${esc(l)}<br>`)).join("")}<code>${esc(u.commands.init)}</code><br><code>${esc(u.commands.plan)}</code>` : "";
    return `<tr><td class="name">${esc(u.label)}</td><td>${esc(state)}</td><td>${esc(bucket)}</td><td>${esc(versions)}</td><td>${check}</td></tr>`;
  });
  const secrets = proven
    .map((u) => ({ u, a: [...u.code, ...u.generated.map((g) => g.address)].filter((x) => SECRET_TYPE.test(x)) }))
    .filter((x) => x.a.length);
  // Who to limit: the bucket, the local files, or both, by where the secret-holding states are.
  const isLocal = (u) => placeWord(u.stateTarget) === "local files";
  const limit = secrets.every((x) => isLocal(x.u)) ? "Limit who can read these files." : secrets.some((x) => isLocal(x.u)) ? "Limit who can read the bucket and the local files." : "Limit who can read the bucket.";
  return `<h2>State file locations</h2>
${some}
${table(["Folder", "Location", "Proven by"], placeRows)}
${recRows.length ? `<h3 data-closing="record">Each state file</h3><p class="say">These are new state files with a new lineage. Do not push an old state file over them. ${v.image ? "To re-check a folder, put each of its terraform lines after the image name in the docker run line." : "To re-check a folder, run its lines there."} ${esc(exitCodeLine(rec.map((u) => u.planRaw)))}</p>${table(["Folder", "State", rec.every((u) => u.state && u.state.backend === "local") ? "Kind" : rec.some((u) => u.state && u.state.backend === "local") ? "Storage" : "Bucket", "Versions", "Re-check"], recRows)}` : ""}
${secrets.length ? `<h3 data-closing="secrets">Secrets in the state</h3><p class="say">These state files hold secret values in clear text. ${limit}</p><ul class="steps">${secrets.map((x) => `<li>${esc(x.u.label)}: ${esc(andList(x.a))}</li>`).join("")}</ul>` : ""}`;
}

/** The old backend: its follow-ups, and what may still point at it. Never ticked: behold cannot see it (web/cold-start-steps.js oldBackendLine says why). */
function pageOld(v) {
  const o = v.oldService;
  // behold cannot see the old service, so every box is empty: the reader ticks it. What behold did is only its own edits of the code.
  const files = (kind) => [...new Set(v.edits.filter((e) => e.kind === kind && e.file).map((e) => e.file))];
  const backends = files("backend");
  const reads = files("remote_state");
  const did = [
    backends.length ? `This recovery pointed the backend in ${andList(backends)} at the new state.` : "",
    reads.length ? `This recovery pointed the reads of other folders' state in ${andList(reads)} at their new state.` : "",
  ].filter(Boolean);
  const host = o.host || "the old backend";
  return `<h2>Follow-ups: switch off ${esc(host)}</h2>
<p class="lede">${esc(capWord(host))} may still hold a state for these folders. Switch it off there before you change anything with this state.</p>
${o.checks.length ? `<ul class="steps" data-closing="old-steps">${o.checks.map((c) => `<li>${esc(c.text)}</li>`).join("")}</ul>` : ""}
${did.length ? `<h3>What this recovery changed</h3><ul class="steps" data-closing="old-did">${did.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}
${o.remaining.length ? `<h3>Still in this repository</h3><p class="say">These places still name ${esc(host)}:</p><ul class="steps">${o.remaining.map((x) => `<li><code>${esc(x)}</code></li>`).join("")}</ul>` : ""}
${o.outputs.length ? `<h3>Outputs other repositories may read</h3><p class="say">Search other repositories for these names. Readers there still point at ${esc(host)}.</p><ul class="steps">${o.outputs.map((x) => `<li><code>${esc(x)}</code></li>`).join("")}</ul>` : ""}`;
}

function pageUndo(v) {
  const keeps = [];
  const written = v.ending === "state" ? v.units.filter((u) => u.stateTarget && u.planRaw && u.planRaw.afterImport) : [];
  // The state files in one sentence, each by its place: a local file by its path from the repository's top folder, as the target says it.
  let stateSay = "";
  if (written.length) {
    const n = written.length;
    const paths = [...new Set(written.map((u) => u.stateTarget))];
    const which = n === v.stateFiles.length ? (n === 1 ? "the state file" : `the ${n} state files`) : "the state files written";
    stateSay = `The undo leaves ${which} where ${n === 1 ? "it is" : "they are"}: ${andList(paths)}.`;
  }
  const wrote = writtenSettings(v);
  if (wrote.length) {
    const by = new Map();
    for (const w of wrote) by.set(w.address, [...new Set([...(by.get(w.address) || []), w.attribute])]);
    keeps.push(`The ${wrote.length === 1 ? "setting" : "settings"} written to the ${PN.scope}: ${andList([...by].map(([a, attrs]) => `${a} (${attrs.join(", ")})`))}. ${capWord(PN.scope)} changes lists ${wrote.length === 1 ? "it" : "them"}.`);
  }
  if (v.made.tags) keeps.push(`The tags on ${plural(v.made.tags, "resource")}.`);
  const byHand = v.undo.filter((u) => u.byHand.length);
  const rows = v.undo.filter((u) => u.line || u.created.length).map((u) => `<tr><td class="name">${esc(u.folder)}</td><td class="cmd" data-closing="undo">${u.line ? esc(u.line) : ""}</td><td data-closing="undo-new">${u.created.map((x) => `<code>${esc(x)}</code>`).join("<br>")}</td></tr>`);
  return `<h2>Undo</h2>
<p class="lede">To put a folder back as it was, run its git line from the repository's top folder. Then delete each new file it lists.</p>
${table(["Folder", "Put back with git", "New files to delete"], rows)}
${v.undo.some((u) => u.created.some((f) => /(^|\/)cold-start-record\//.test(f))) ? `<p class="say" data-closing="record">${esc(RECORD_SAY)}</p>` : ""}
${v.undo.flatMap((u) => u.lock.map((l) => `<p class="say" data-closing="undo-lock">${esc(`${u.folder}: ${LOCK_REWRITTEN_BY}.${l.git ? ` git checkout -- ${shellWord(l.file)} puts the committed one back.` : ""}`)}</p>`)).join("\n")}
${byHand.map((u) => `<p class="say">Put back ${esc(andList(u.byHand))} by hand. This repository is not in git.</p>`).join("\n")}
${stateSay || keeps.length ? `<h3>Left as it is</h3>${stateSay ? `<p class="say" data-closing="undo-state">${esc(stateSay)}</p>` : ""}${keeps.length ? `<p class="say">The undo ${stateSay ? "also " : ""}leaves:</p><ul class="steps" data-closing="undo-leaves">${keeps.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>` : ""}` : ""}
${written.length ? `<p class="say">After the undo, Terraform loses track of these resources again.</p>` : ""}`;
}

function pageResources(v) {
  const deps = v.units.some((u) => u.deployment);
  const how = v.resources.some((r) => r.how || r.on);
  const head = ["Address", "Folder", ...(deps ? ["Deployment"] : []), "ID", ...(how ? ["Matched by"] : [])];
  const rows = [
    ...v.resources.map((r) => `<tr><td>${esc(r.address)}</td><td>${esc(r.folder)}</td>${deps ? `<td>${esc(r.deployment)}</td>` : ""}<td class="id">${r.id ? esc(r.id) : `<span class="${r.state === "no match" ? "warn" : ""}">${esc(r.state)}</span>`}</td>${how ? `<td>${esc(r.on ? `${r.how ? `${r.how}: ` : ""}${r.on}` : r.how)}</td>` : ""}</tr>`),
    ...v.generated.map((g) => {
      const u = v.units.find((x) => x.label === g.folder) || { folder: g.folder, deployment: "" };
      return `<tr><td>${esc(g.address)}</td><td>${esc(u.folder)}</td>${deps ? `<td>${esc(u.deployment)}</td>` : ""}<td class="id">Generated value, not counted</td>${how ? `<td>${esc(HOW_SHORT.generated)}</td>` : ""}</tr>`;
    }),
  ];
  const missing = v.unread.length ? ` The record of ${andList(v.unread)} holds counts only, so ${v.unread.length === 1 ? "its" : "their"} resources are not listed.` : "";
  return `<h2>Resource list</h2>
<p class="lede">${plural(v.total, "resource")} in ${plural(v.units.length, v.units.some((u) => u.deployment) ? "deployment" : "folder")}. One row per deployed resource.${countNote(v)}${missing}</p>
${table(head, rows, "compact")}`;
}

/** Resources of other providers that are set aside or not matched: where, and what to do. */
function otherBlock(v) {
  const rows = v.otherRows.map((o) => `<tr><td><code>${esc(o.address)}</code></td><td>${esc(o.folder)}</td><td>${esc(o.provider)}</td><td>${esc(OTHER_TODO[o.course])}</td></tr>`);
  return table(["Resource", "Folder", "Provider", "To do"], rows);
}

/** Resources set aside on purpose: where their code is, why, and what to do. */
function asideBlock(v) {
  if (!v.asideRows.length) return "";
  const rows = v.asideRows.map((x) => `<tr><td><code>${esc(x.address)}</code></td><td>${esc(x.folder)}</td><td>${x.file ? `<code>${esc(x.file)}</code>` : ""}</td><td>${esc(x.why).replace(/\n/g, "<br>")}</td><td>${esc(asideTodo(x.why, x.address))}${x.back ? `<br>To put it back: <code>${esc(x.back)}</code>` : ""}</td></tr>`);
  return `<h3 data-closing="set-aside">Set aside: <span class="c">${rows.length}</span></h3>${table(["Resource", "Folder", "File", "Why", "To do"], rows)}`;
}

function pageOther(v) {
  return `<h2>Other providers</h2>
<div data-closing="other">${otherBlock(v)}</div>`;
}

/** The last page: the real next steps for this report, and nothing else. */
function pageAdvice(v) {
  return `<h2>What to do next (all)</h2>
<div data-closing="advice-all">${adviceTable(v.advice)}</div>`;
}

/** The files this recovery left, by what to do with each: commit, delete, keep as a record, check, or never commit. */
function commitView(v) {
  const back = (v.undo || []).flatMap((u) => u.back || []);
  const created = (v.undo || []).flatMap((u) => u.created);
  const out = { commit: [], remove: [], record: [], check: [], never: [], secrets: [], lives: [] };
  for (const f of [...back, ...created]) {
    if (/(^|\/)cold-start-record\//.test(f) || /(^|\/)([a-z0-9_-]+\.)?pairs\.jsonl(\.report\.json)?$/.test(f)) out.record.push(f);
    else if (created.includes(f) && IMPORTS_FILE.test(f)) out.remove.push(f);
    else if (/\.tfvars(\.json)?$/.test(f)) out.check.push(f);
    else out.commit.push(f);
  }
  for (const u of v.units) if (u.versions && u.versions.lockFileCommitted === false) out.commit.push(`${u.root === "." ? "" : `${u.root}/`}.terraform.lock.hcl`);
  out.commit = [...new Set(out.commit)].sort();
  for (const u of v.units) {
    if (!u.stateTarget) continue;
    out.lives.push({ label: u.label, where: u.stateTarget });
    if (placeWord(u.stateTarget) === "local files") {
      out.never.push(u.stateTarget);
      if ([...u.code, ...u.generated.map((g) => g.address)].some((x) => SECRET_TYPE.test(x))) out.secrets.push(u.stateTarget);
    }
  }
  return out;
}

/** The Next page's file lists: each file named, by what to do with it. */
function commitBlock(v) {
  const c = commitView(v);
  const files = (xs) => `<ul class="steps">${xs.map((x) => `<li><code>${esc(x)}</code></li>`).join("")}</ul>`;
  const parts = [];
  if (c.commit.length) parts.push(`<h3 data-closing="commit">Commit these files</h3>${files(c.commit)}`);
  if (c.check.length) parts.push(`<h3 data-closing="check">Read before you commit</h3><p class="say">A variables file can hold values you keep out of git.</p>${files(c.check)}`);
  if (c.remove.length) parts.push(`<h3 data-closing="remove">Delete these files</h3><p class="say">${esc(`They hold the import blocks terraform has applied, and ${IMPORTS_APPLIED}. Each file's first lines ask for it to be deleted after the apply.`)}</p>${files(c.remove)}`);
  if (c.record.length) parts.push(`<h3 data-closing="record-files">The recovery's own record</h3><p class="say">These files record how each resource was matched. terraform does not read them. Commit them to keep that record, or delete them.</p>${files(c.record)}`);
  if (c.never.length) {
    const secret = c.secrets.length === c.never.length ? ` ${c.never.length === 1 ? "It holds" : "They hold"} secret values in clear text.` : c.secrets.length ? ` ${andList(c.secrets)} ${c.secrets.length === 1 ? "holds" : "hold"} secret values in clear text.` : "";
    parts.push(`<h3 data-closing="never">Never commit these files</h3><p class="say">${esc(`${c.never.length === 1 ? "This is a state file" : "These are the state files"}.${secret} Check that git ignores *.tfstate.`)}</p>${files(c.never)}`);
  }
  if (c.lives.length) {
    const local = c.lives.every((l) => placeWord(l.where) === "local files");
    parts.push(`<h3 data-closing="lives">Where the state lives now</h3><p class="say">${local ? "In these files on the machine that ran the recovery. Move them to a backend with versioning and locking." : "In these places."}</p>${table(["Folder", "State"], c.lives.map((l) => `<tr><td class="name">${esc(l.label)}</td><td><code>${esc(l.where)}</code></td></tr>`), "compact plain")}`);
  }
  return parts.join("\n");
}

function pageNext(v, r) {
  const L = v.listings;
  const complete = r.status.tone === "ok";
  if (complete) {
    return `<h2>Next</h2>
${asideBlock(v)}
${commitBlock(v)}
<ul class="steps" data-closing="next"><li>${v.engine ? "Plan and apply each folder with the tool from now on." : "Run terraform plan in each folder as usual."}</li></ul>`;
  }
  const steps = [];
  if (v.outside.length) steps.push(`Find out who made the ${plural(v.outside.length, "change")} listed under ${capWord(PN.scope)} changes.`);
  for (const u of v.units) {
    if (u.proven && !u.left.length) continue;
    const p = u.planRaw;
    if (u.left.length) steps.push(`${u.label}: ${plural(u.left.length, "resource")} ${u.left.length === 1 ? "is" : "are"} not linked to a ${liveThing()}. Each is listed below.`);
    else if (v.ending === "stateless") steps.push(`${u.label}: scan the ${PN.scope} a second time.`);
    else if (!p) steps.push(`${u.label}: run terraform plan.`);
    else if (!p.afterImport && num(p.imports) > 0) steps.push(`${u.label}: run terraform apply to import ${plural(num(p.imports), "resource")}. Then run terraform plan.`);
    else if (!p.noChanges) steps.push(`${u.label}: terraform plan shows ${planText(p, true)}. Review it before you apply.${u.commands ? ` To plan it yourself: ${u.commands.init} then ${u.commands.plan}` : ""}`);
    else steps.push(`${u.label}: run terraform plan again after the import.`);
  }
  if (!L.hasDiff && !steps.some((s) => s.includes("second time"))) steps.push(`Scan the ${PN.scope} a second time, to see what changed.`);
  const leftRows = v.left.map((l) => `<tr><td><code>${esc(l.address)}</code></td><td>${esc(l.folder)}</td><td>${esc(l.why)}</td></tr>`);
  const here = v.otherRows.length && v.otherRows.length <= OTHER_ON_NEXT_PAGE;
  return `<h2>Next</h2>
${r.safety ? `<p class="say bad strong" data-closing="safety">${esc(r.safety)}</p>` : ""}
${steps.length ? `<ul class="steps" data-closing="next">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
${leftRows.length ? `<h3>Left to do: <span class="c">${leftRows.length}</span></h3>${table(["Resource", "Folder", "Why"], leftRows)}` : ""}
${asideBlock(v)}
${here ? `<h3 data-closing="other">Other providers: <span class="c">${v.otherRows.length}</span></h3>${otherBlock(v)}` : ""}`;
}

const stateless = (v) => v.ending === "stateless";

/** The deck as one HTML document. `when` is the time the export read the facts. */
/** The lines that plan each recovered unit, as the guide ran them: its init and its plan, each plan said no changes. The page's Re-check column and Done print the same. */
export function planYourselfLines(v) {
  return list(v && v.units)
    .filter((u) => u.proven && u.stateTarget && u.commands)
    .map((u) => ({ label: u.label, init: u.commands.init, plan: u.commands.plan, ...(u.everyRun && u.everyRun.length ? { everyRun: u.everyRun } : {}) }));
}

/** What those plans show, for the line before them: No changes, or the provider's every-run updates by address. */
export function planShowsWords(lines) {
  // Each line is of a recovered folder: its plan has zero changes, or only the provider's every-run updates (planShowsText).
  const plans = list(lines).map((x) => (x.everyRun && x.everyRun.length ? { everyRun: x.everyRun } : { noChanges: true }));
  // The addresses are said once, in the line about the provider's update; here only what the plan shows.
  return plans.every((p) => planFact(p) === "none") ? "terraform plan says No changes" : `terraform plan shows ${planShowsText(plans)}`;
}

export function coldStartPage(facts, when) {
  const v = deckView(facts);
  const stamp = whenText(when);
  const r = reportView(v);

  const keys = [
    ["before-after", "p1"],
    ["rely", "p-rely"],
    ["folders", "p-folders"],
    ["account", "p-account"],
    ...[
      v.made.settings.length || v.edits.length ? "accepted" : "",
      v.generated.length ? "generated" : "",
      v.handMatched.length ? "hand" : "",
      v.values.length ? "values" : "",
      !stateless(v) && v.units.some((u) => u.stateTarget) ? "where" : "",
      v.oldService ? "old" : "",
      v.undo ? "undo" : "",
      v.resources.length ? "resources" : "",
    ]
      .filter(Boolean)
      .map((k) => [k, `p-${k}`]),
    ...(v.otherRows.length > OTHER_ON_NEXT_PAGE ? [["other", "p-other"]] : []),
    ["next", "p-next"],
    ...(v.advice.length > ADVICE_ON_PAGE_TWO ? [["advice", "p-advice"]] : []),
  ];
  const pageOf = (key) => keys.findIndex(([k]) => k === key) + 1;
  const draw = {
    "before-after": () => pageOne(r, v, dayOf(when), stamp),
    rely: () => pageRely(v, pageOf),
    folders: () => pageFolders(v),
    account: () => pageAccount(v),
    accepted: () => pageAccepted(v),
    generated: () => pageGenerated(v),
    hand: () => pageHand(v),
    values: () => pageValues(v),
    where: () => pageWhere(v),
    old: () => pageOld(v),
    undo: () => pageUndo(v),
    resources: () => pageResources(v),
    other: () => pageOther(v),
    next: () => pageNext(v, r),
    advice: () => pageAdvice(v),
  };
  const name = v.name || "This project";
  const pages = keys.map(([key, cls], i) => page(cls, key, draw[key](), i + 1, keys.length, name));

  const title = `${v.name ? `${v.name}: ` : ""}Terraform state recovery`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>${STYLE}${printFooter(name)}</style>
</head>
<body>
${pages.join("\n")}
</body>
</html>
`;
}
