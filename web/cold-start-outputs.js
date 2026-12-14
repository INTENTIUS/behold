// Cold Start, "Move to a new backend": what a tagged folder's own plan asks
// before its apply, and a folder that reads another folder's state. Once the
// folder it reads is tagged and has published its outputs to the records
// bucket, the read moves onto the engine's `data "terraform_estate_outputs"`
// with an edit the person accepts. The outputs are published by an apply of
// the tool: the wizard runs its saved plan on a typed yes, and without a
// terminal the line is the person's. The guide plans the folder first. A
// plan that adds, destroys or replaces stops. Each in-place change is read and
// accepted the way the first ending reads a stock plan (planView): a live
// secret it overwrites has its own stop. Then the guide hands over the line
// and says what the apply changes. src/cold-start-outputs.ts makes the edit.

import { bucketWords, nouns, engineApplyLine, engineCommand, engineEnv, engineGenerated, engineQuiet, notRunOf, planView, quietLine, readVariables, shellWord } from "./cold-start-steps.js";

const joinAnd = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The one line that applies a tagged folder's plan with the tool, with the
 * data home behold's runs used: the terminal's course and --status --json's
 * are both this. With `planFile`, the plan the guide read and the engine
 * classified: under live markers the engine takes a saved plan as the
 * approval of what it may do and plans the live system again before it
 * writes, with the variables a plain apply collects. So a deployment's own
 * variables file is named on the line, and the folder's other answers come
 * in the environment; the plan names its estate. It takes no input: a value
 * it lacks is an error that names it, never a prompt. Without `planFile` the
 * person's own apply, which plans, shows the plan and asks.
 */
export function taggedApplyLine(root, runs, unit = null, estate = "", planFile = "") {
  const dep = unit && unit.dep;
  const line = planFile
    ? `${engineEnv(unit)}${engineCommand(runs)} apply -input=false${dep && dep.varFile ? ` ${shellWord(`-var-file=${dep.varFile}`)}` : ""} ${shellWord(planFile)}`
    : `${engineEnv(unit)}${engineApplyLine("", runs, unit, estate)}`;
  return root === "." || !root ? line : `cd ${shellWord(root)} && ${line}`;
}

/** The person's apply of a tagged folder's plan ({@link taggedApplyLine} without a saved plan). */
export function publishLine(root, runs, unit = null, estate = "") {
  return taggedApplyLine(root, runs, unit, estate);
}

/** The wizard's apply of a tagged folder's saved plan ({@link taggedApplyLine} with it). */
export function savedPlanLine(root, runs, unit, planFile) {
  return taggedApplyLine(root, runs, unit, "", planFile);
}

/**
 * The engine's classification of a tagged unit's newest plan, when it gave one
 * for that very plan: kept beside the plan by the server (outputsPlanClass),
 * else asked in this session (state.planClass). Null otherwise.
 */
export function taggedPlanClass(row, state, plan) {
  const when = plan && (plan.endedAt || plan.at);
  if (!when) return null;
  const data = (row.unit && row.unit.data) || {};
  for (const c of [data.outputsPlanClass, state && state.planClass && state.planClass[row.key]]) if (c && c.at === when && c.doc && c.doc.plan) return c;
  return null;
}

/** The words that go with the apply line: what to answer yes to, by the resources its plan lists. */
export function publishNote(inPlace = [], publishes = true) {
  const yes = inPlace.length ? `Answer yes only when the plan changes ${inPlace.length === 1 ? "this resource" : "these resources"} in place and no other: ${joinAnd(inPlace)}.` : "Answer yes only when the plan changes outputs and no resource.";
  return `It shows its plan and asks before it writes. ${yes} Then run behold cold-start again: ${publishes ? "behold reads the outputs back." : "behold plans the folder again."}`;
}

/** Kept for callers that name no resources. */
export const PUBLISH_NOTE = publishNote();

/** The ticks and secret choices the person gave for one unit's engine plan, by when it was planned. */
function chosen(state, key, at) {
  const t = state && state.ticks && state.ticks[key];
  const o = state && state.overwrites && state.overwrites[key];
  return { ticked: new Set(t && t.at === at ? t.keys : []), overwrite: new Set(o && o.at === at ? o.keys : []) };
}

/** What a plan would add, destroy or replace, in words; "" when nothing. */
function stopWords(s) {
  const parts = [];
  const adds = (s.creates || []).length ? s.creates : [];
  const gone = (s.destroys || []).length ? s.destroys : [];
  const reps = s.replaces || [];
  const add = s.add - reps.length;
  const destroy = s.destroy - reps.length;
  if (add > 0) parts.push(`add ${add}${adds.length ? ` (${joinAnd(adds)})` : ""}`);
  if (destroy > 0) parts.push(`destroy ${destroy}${gone.length ? ` (${joinAnd(gone)})` : ""}`);
  if (reps.length) parts.push(`replace ${joinAnd(reps)}`);
  return joinAnd(parts);
}

/**
 * A tagged unit's engine plan, read before its apply. `need` names the outputs
 * another folder waits for. Statuses: "plan" (behold plans it), "changes" (it
 * adds, destroys or replaces: a stop), "accept" (each in-place change waits
 * for the person, the plan's own view in `view`), "unpublishable" (a needed
 * output the apply would not publish), "apply" (the person's line, `line`),
 * "clean" (nothing for the person to apply).
 */
export function taggedPlan(row, state, runs, need = [], after = "") {
  const label = row.label || row.dir;
  const data = (row.unit && row.unit.data) || {};
  const plan = data.outputsPlan || null;
  if (!plan || (after && Date.parse(plan.at) < Date.parse(after))) return { status: "plan", text: need.length ? `${label} has not published ${joinAnd(need)} yet. behold plans ${label} to show what the apply that publishes ${need.length === 1 ? "it" : "them"} would change.` : `${label} is tagged. behold plans it to see what its apply would change.` };
  const s = plan.summary;
  // The ticks are kept by what the plan changes: the same plan made again keeps them.
  const planAt = plan.sig || plan.at;
  const out = (o) => ({ planAt, ...o });
  let view = null;
  if (s && !s.noChanges) {
    const c = chosen(state, row.key, planAt);
    // The engine's word on each update of this very plan: an update that changes no value is said, never asked.
    const cls = taggedPlanClass(row, state, plan);
    // A generated value the person chose to take anew is an add the plan may make: the engine's dry run named it, and the choice is kept per unit.
    const choices = (state && state.generated && state.generated[row.key]) || {};
    const engine = Object.values(choices).includes("accept") ? engineGenerated(data.dryRun) : [];
    view = planView(s, { updates: plan.updates || [], ticked: c.ticked, overwrite: c.overwrite, choices, engine, ...(cls ? { quiet: engineQuiet(cls.doc), applied: cls, notRun: notRunOf(cls) } : {}) });
    if (view.status === "blocked") return out({ status: "changes", view, text: `${label}'s plan would ${stopWords(s)}. Its apply would do that too. Bring it to 0 to add and 0 to destroy first.` });
  }
  // The values taken anew are writes too: the apply makes them, and rewrites what reads them.
  const fresh = view ? (view.generated || []).filter((g) => g.choice === "accept").map((g) => g.address) : [];
  const inPlace = view ? view.updates.map((u) => u.address).concat(view.overwrites.map((o) => o.address), fresh) : [];
  if (view && (view.status === "secret" || view.status === "read-changes")) return out({ status: "accept", view, inPlace, text: `${label}'s plan changes ${plural(inPlace.length, "resource", "resources")} in place: ${joinAnd(inPlace)}. Read each change below: accept it, or keep the live value. Then behold hands over the apply.` });
  // A plan with nothing to publish, made after the last read of what the folder published: the outputs were published since, so they are read again.
  if (need.length && s && s.noChanges && after && Date.parse(after) < Date.parse(plan.at)) return { status: "read", text: `${label} is tagged. behold reads the outputs it has published.` };
  const unpublishable = need.filter((n) => !(plan.outputs || []).includes(n));
  if (need.length && unpublishable.length) return out({ status: "unpublishable", view, unpublishable, text: `${label} publishes no value for ${joinAnd(unpublishable)}: a sensitive output stays in its folder.` });
  // Outputs the plan would change, needed by another folder or not: the apply publishes them, so the next plan is empty.
  const pending = (plan.outputs || []).filter((n) => !need.includes(n));
  if (!need.length && !inPlace.length && !pending.length) return out({ status: "clean", view, text: "" });
  if (!need.length && !inPlace.length) return out({ status: "apply", view, inPlace, writes: [], quiet: [], line: publishLine(row.dir, runs, row.unit, row.name || ""), note: publishNote([], false), text: `${label} is tagged. Its plan changes outputs only: ${joinAnd(pending)}. The line below publishes ${pending.length === 1 ? "it" : "them"} to the records bucket. You run it yourself.` });
  // The updates that change no value, said apart by kind: the apply records them, and the next plan has none.
  const quiet = view ? view.quiet || [] : [];
  const quietNames = new Set(quiet.map((q) => q.address));
  const writes = inPlace.filter((a) => !quietNames.has(a));
  const kept = quiet.length ? ` ${quietLine(quiet)} The apply records ${quiet.length === 1 ? "its setting" : "their settings"}, so the next plan has no change for ${quiet.length === 1 ? "it" : "them"}.` : "";
  const changes = inPlace.length ? (writes.length ? `It changes ${plural(writes.length, "resource", "resources")} in place${need.length ? " and publishes outputs" : ""}.` : `Its plan updates ${plural(inPlace.length, "resource", "resources")} in place${need.length ? " and publishes outputs" : ""}.`) : "Its plan changes outputs only.";
  const tagged = writes.length ? `${label} is tagged. Its plan changes ${plural(writes.length, "resource", "resources")} in place: ${joinAnd(writes)}.` : `${label} is tagged. Its plan updates ${plural(inPlace.length, "resource", "resources")} in place: ${joinAnd(inPlace)}.`;
  const what = need.length ? `${label} has not published ${joinAnd(need)} yet. ${changes}${kept} The line below ${inPlace.length ? "applies that plan" : "publishes them to the records bucket"}. You run it yourself.` : `${tagged}${kept} The line below applies that plan. You run it yourself.`;
  return out({ status: "apply", view, inPlace, writes, quiet: quiet.map((q) => q.address), quietSaid: quietLine(quiet), line: publishLine(row.dir, runs, row.unit, row.name || ""), note: publishNote(inPlace, need.length > 0), text: what });
}

/** The reads a folder's outputs serve once published: a remote state read (moved by an edit), and a read of the estate's outputs (moved already). */
const MOVABLE = ["terraform_remote_state", "terraform_estate_outputs"];

/**
 * A tagged unit before its own apply: the outputs other folders wait for
 * (read first when they have not been), then its plan (taggedPlan). `rows`
 * carry each folder's reads (`reads`, with upstream and outputs).
 */
export function afterTag(row, rows, state, runs) {
  const wanted = [...new Set(rows.filter((o) => o.dir !== row.dir && !row.deployment).flatMap((o) => (o.reads || []).filter((x) => MOVABLE.includes(x.kind) && x.upstream === row.dir).flatMap((x) => x.outputs)))].sort();
  const data = (row.unit && row.unit.data) || {};
  // A folder with nothing to tag whose outputs no folder reads has nothing left to do.
  if (row.empty && !wanted.length) return null;
  if (wanted.length && !data.outputs) return { status: "read", text: `${row.label || row.dir} is tagged. behold reads the outputs it has published.` };
  const need = data.outputs ? wanted.filter((n) => !data.outputs.names.includes(n)) : [];
  return taggedPlan(row, state, runs, need, need.length ? data.outputs.at : "");
}

/**
 * Per read of a reading folder, in this ending: what stands between it and
 * the edit, and the edit once nothing does. `rows` are the ending's rows (each
 * with dir, unit, done, deployment); `edits` the shown edits by
 * `<dir>|<address>`.
 *
 * Statuses: "variables" (a read the engine cannot serve: pass the values),
 * "wait" (the folder it reads is not tagged yet), "read" (behold reads what
 * that folder has published), "plan" (behold plans that folder), "changes"
 * (that folder's plan adds, destroys or replaces), "accept" (its in-place
 * changes wait for the person), "publish" (the person's apply publishes the
 * outputs), "repoint" (the edit is ready), "moved" (the read is of the
 * published outputs already, and they are there).
 */
export function outputReads(row, rows, runs, edits = {}, state = {}) {
  return (row.reads || []).map((x) => {
    const up = x.upstream;
    const mine = up ? rows.filter((o) => o.dir === up) : [];
    const base = { ...x, publish: "", edit: edits[`${row.dir}|${x.address}`] || null };
    if (!MOVABLE.includes(x.kind) || !up || !mine.length) return { ...base, status: "variables", text: x.text };
    const moved = x.kind === "terraform_estate_outputs";
    if (mine.some((o) => o.deployment)) return { ...base, status: "variables", text: `${up} has several deployments. ${readVariables(x)}` };
    const upRow = mine[0];
    if (!upRow.done) return { ...base, status: "wait", text: `Move ${up} first. Then this read takes ${up}'s outputs from the records bucket.` };
    const data = (upRow.unit && upRow.unit.data) || {};
    const published = data.outputs || null;
    if (!published) return { ...base, status: "read", text: `${up} is tagged. behold reads the outputs it has published.` };
    const missing = x.outputs.filter((n) => !published.names.includes(n));
    if (!missing.length && moved) return { ...base, status: "moved", text: `${x.address} reads ${joinAnd(x.outputs)} from the outputs ${up} has published.` };
    if (!missing.length) return { ...base, status: "repoint", text: `${up} has published ${joinAnd(x.outputs)}. Read ${x.outputs.length === 1 ? "it" : "them"} from the records bucket with the edit below.` };
    const t = taggedPlan(upRow, state, runs, missing, published.at);
    if (t.status === "unpublishable") return { ...base, status: "variables", text: `${t.text} ${readVariables(x)}` };
    if (t.status === "apply") return { ...base, status: "publish", publish: t.line, note: t.note, inPlace: t.inPlace, writes: t.writes, quiet: t.quiet, quietSaid: t.quietSaid, text: t.text };
    return { ...base, status: t.status, plan: t, text: t.text };
  });
}

/** The hold on a reading unit's dry run, in this ending: the first read not moved yet, in words; null when none holds it. */
export function outputsHold(label, reads) {
  const open = (reads || []).filter((x) => x.status !== "variables" && x.status !== "moved");
  if (!open.length) return null;
  const wait = open.filter((x) => x.status === "wait").map((x) => x.upstream);
  if (wait.length) {
    const ups = [...new Set(wait)];
    return { kind: "upstream", on: ups, runs: ["dryrun"], line: `${label} reads the outputs of ${joinAnd(ups)}. Move ${joinAnd(ups)} first.` };
  }
  const x = open.find((r) => r.status === "publish") || open.find((r) => r.status === "changes") || open.find((r) => r.status === "accept") || open.find((r) => r.status === "repoint") || open[0];
  return { kind: "outputs", on: [], runs: ["dryrun"], reads: open.map((r) => r.address), line: x.text };
}

/** An address as its tofu-address tag spells it: an instance key after a colon (`this["a"]` and `this[0]` are `this:a` and `this:0`). */
const tagAddress = (a) => String(a).replace(/\["([^"]*)"\]/g, ":$1").replace(/\[(\d+)\]/g, ":$1");

/**
 * The end of this ending, from the tool's own reads of each folder: its
 * release dry run (the tags and records it reads now) and its plan (nothing
 * to add, destroy or replace). The second listing is a check beside it: it
 * reads no tags for some types, so its count is said apart.
 */
export function statelessDone(rows, markers = null) {
  const open = [];
  const notes = [];
  // tagged: the engine's own count of its tagging write where it was kept, else the release dry run's reading. read: that reading.
  let tagged = 0;
  let read = 0;
  let records = 0;
  let outputs = 0;
  const counted = [];
  const unlisted = new Map();
  const gained = new Set();
  for (const g of (markers && markers.gainedKeys) || []) {
    const t = Object.fromEntries(g.tags.map((x) => [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=") + 1)]));
    if (t["tofu-estate"] && t["tofu-address"]) gained.add(`${t["tofu-estate"]}|${tagAddress(t["tofu-address"])}`);
  }
  for (const r of rows) {
    const doc = (r.unit && r.unit.data && r.unit.data.release) || null;
    const plan = (r.unit && r.unit.data && r.unit.data.outputsPlan) || null;
    if (!r.done && r.partial) {
      open.push(`${r.label}: ${r.partial.line}.${r.partial.failedAddresses.length ? ` Untagged: ${r.partial.failedAddresses.join(", ")}.` : ""}`);
      continue;
    }
    if (!r.done) {
      open.push(`${r.label}: not tagged yet. ${r.dry ? r.dry.line : "Dry run it first."}`);
      continue;
    }
    if (!r.empty && (!r.found || !doc)) {
      open.push(`${r.label}: behold reads its tags with the release dry run. Run behold cold-start again.`);
      continue;
    }
    // Every deployment's own count: what it recovered, how many of those a record or its configuration carries, and what was left out of it.
    counted.push(recoveredLine(r));
    const wrote = r.tagWrite && Number.isInteger(r.tagWrite.tagged) ? r.tagWrite : null;
    if (r.found) {
      records += r.found.records;
      outputs += Number(r.found.outputs) || 0;
    }
    if (!r.empty) {
      tagged += wrote ? Math.max(wrote.tagged, r.found.resources) : r.found.resources;
      read += r.found.resources;
      for (const x of doc.resources || []) if (!gained.has(`${r.name}|${tagAddress(x.address)}`)) unlisted.set(x.type, (unlisted.get(x.type) || 0) + 1);
    }
    // An object the tag write stamped is said as stamped: the release dry run reads tags by identity, and settles none for it.
    for (const u of (doc && doc.unread) || []) notes.push(wrote && (wrote.addresses || []).includes(u.address) ? `${r.label}: the tag write stamped ${u.address}, and the release dry run settles no identity for it.${u.reason ? ` The tool says: ${u.reason}` : ""} Before any release, take its tofu-* tags off with the ${nouns().scope}'s own tools.` : `${r.label}: ${u.address}: the way back could not read its tags.${u.reason ? ` The tool says: ${u.reason}` : ""}`);
    const t = r.afterTag;
    if (r.empty && !t) continue;
    if (!plan || !t || t.status === "plan" || t.status === "read") {
      open.push(`${r.label}: behold plans it once more after its apply. Run behold cold-start again.`);
      continue;
    }
    const s = plan.summary;
    if (s && !s.noChanges) {
      for (const a of s.creates || []) open.push(`${r.label}: ${a}: the plan would create it. No tag or record carries it. Match it, then dry run the folder again.`);
      for (const a of s.destroys || []) open.push(`${r.label}: ${a}: the plan would destroy it. Find out why before any apply.`);
      for (const a of s.replaces || []) open.push(`${r.label}: ${a}: the plan would replace it. Change the code to match the live resource.`);
    }
    if (t.status === "changes" && !(s && (s.creates || []).length + (s.destroys || []).length + (s.replaces || []).length)) open.push(`${r.label}: ${t.text}`);
    if (t.status === "accept" || t.status === "apply") open.push(`${r.label}: ${t.text}`);
  }
  const ready = rows.length > 0 && !open.length;
  const folders = rows.length;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  // A row is a deployment once any folder is deployed more than once: the count says what it counts.
  const unit = rows.some((r) => r.deployment) ? "deployment" : "folder";
  const where = `in ${plural(folders, unit)}, with ${bucketWords(records, outputs)} in the records bucket.`;
  // Each count as what it is: the engine's tagging write, the release dry run's reading, and (below) the second listing.
  const line = `The engine tagged ${plural(tagged, "resource")} ${where} The release dry run reads the tags on ${read} of them.${ready ? " Each folder's plan adds and destroys nothing." : ""}`;
  const missed = [...unlisted.values()].reduce((a, b) => a + b, 0);
  const types = [...unlisted.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([t, n]) => `${t} ${n}`);
  const listing = markers && markers.line && /gained/.test(markers.line) ? `The second listing shows the tags on ${read - missed} of ${read < tagged ? "those" : "them"}.${missed ? ` It shows none on the other ${missed} (${types.join(", ")}): the listing holds no tags for ${plural(unlisted.size, "kind")}, so the tool's own reading is the count.` : ""}` : "";
  return { ready, line, listing, open, notes: [...counted, ...notes], count: { tagged, read, records, outputs, folders } };
}

/**
 * One deployment's count on Done: "orders: 12 recovered, 1 of them by record.",
 * "observability: 3 recovered, 1 left out.". The recovered count is the dry
 * run's entries each carrier holds (tags, a record, the configuration), else
 * the release dry run's reading.
 */
export function recoveredLine(r) {
  const c = (r.dry && r.dry.carriers) || null;
  const byRecord = c ? Number(c.records) || 0 : 0;
  const byConfig = c ? Number(c.configuration) || 0 : 0;
  const fromDry = c ? (Number(c.tags) || 0) + byRecord + byConfig : 0;
  const n = c && (fromDry || r.empty) ? fromDry : r.found ? r.found.resources : 0;
  const left = r.leftOut ? r.leftOut.length : 0;
  const by = [byRecord ? [byRecord, "by record"] : null, byConfig ? [byConfig, "by configuration"] : null].filter(Boolean);
  // All of them by one carrier: "2 recovered by record". Some: "12 recovered, 1 of them by record".
  const whole = by.length === 1 && by[0][0] === n;
  const carried = whole ? ` ${by[0][1]}` : by.length ? `, ${by.map(([k, w], i) => `${k}${i ? "" : " of them"} ${w}`).join(" and ")}` : "";
  return `${r.label}: ${n} recovered${carried}${left ? `, ${left} left out` : ""}.`;
}
