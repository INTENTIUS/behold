// behold#1273: the Cold Start column. The terminal command (`behold
// cold-start`) drives the recovery; the page shows it. Pure: the guide's facts
// and the terminal's last stop (its --json document, kept in the guide record)
// in, six layers out, one per step, and the lines to paste in the terminal.
// The DOM is web/cold-start-column.js.
import {
  BEHOLD,
  NEED_WORDS,
  waitWords,
  COLD_START_STEPS,
  RUN_LABELS,
  checkFacts,
  checkWord,
  doneIds,
  folderLabel,
  indexSources,
  listFacts,
  listRegions,
  openFacts,
  pairFacts,
  unprovenLine,
  pairWord,
  regionsHint,
  resourceCount,
  stateCountLine,
  stateFacts,
  stateWord,
  statelessFacts,
  statelessWord,
  unitsOf,
} from "./cold-start-steps.js";
import { FATES, capped } from "./cold-start-canvas.js";
import { deckView } from "./cold-start-page.js";

/** The line that starts a recovery, from the repository's folder. */
export const START_LINE = `${BEHOLD} cold-start .`;

/** A line of the terminal's text that says what the person's line writes: shown apart, never hidden. */
export const WRITES = /^This line writes|cloud write/;

/** The terminal's last stop from the guide record, or null. */
export function readStop(guide) {
  try {
    const doc = guide && guide.stop && JSON.parse(guide.stop.doc);
    return doc && typeof doc === "object" ? { ...doc, at: guide.stop.at } : null;
  } catch {
    return null;
  }
}

/** The line the terminal printed to go on from this stop: every question's answer at once, the apply, or the command again. */
export function copyLine(doc) {
  const n = (doc && doc.next) || {};
  if (n.kind === "answer") return n.line || n.then || START_LINE;
  if (n.kind === "apply") return n.command || "";
  if (n.kind === "run") return n.command || START_LINE;
  if (n.kind === "usage") return n.line || n.then || START_LINE;
  if (n.kind === "done") return "";
  return n.then || START_LINE;
}

/** The line that answers one question: the command again with that answer, as the terminal's "Answer:" line says. */
export function questionLine(doc, hold) {
  const then = (doc && doc.next && doc.next.then) || START_LINE;
  return hold && hold.answer ? `${then} ${hold.answer}` : then;
}

/** The run going now, from the run records the terminal's runs leave: its words, or null. */
export function runningNow(state, facts) {
  const runs = (facts && facts.runs && facts.runs.runs) || {};
  const label = (unit) => (unitsOf(state, facts).find((u) => u.key === unit) || {}).label || folderLabel(String(unit).split("#")[0], facts);
  for (const [key, r] of Object.entries(runs)) {
    if (!r || r.state !== "running") continue;
    const [run, unit] = key.split("@");
    const what = String(RUN_LABELS[run] || run);
    return { run, unit: unit || "", text: `The terminal is working: ${/^terraform/.test(what) ? what : what[0].toLowerCase() + what.slice(1)}${unit ? ` for ${label(unit)}` : ""}.` };
  }
  return null;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where the state lives, in a few words. */
function endingLine(state) {
  const i = state.inputs || {};
  if (state.choice === "stateless") return "a new backend";
  if (state.choice !== "state") return "";
  if (i.stateWhere === "s3" && i.stateBucket) return `state in s3://${i.stateBucket}/${i.statePrefix || "terraform"}`;
  return "state in a local file";
}

/** How many of `units`' resources (resourceCount's) the match paired, by hand too. */
function matchedOf(state, facts, units) {
  let n = 0;
  for (const p of pairFacts(state, facts).rows) {
    const r = p.section && p.section.report;
    if (!r || !units[p.key]) continue;
    const paired = new Set([...(r.paired || []), ...(r.kept || []), ...(r.owned || [])].map((x) => String((x && x.address) || x || "")));
    for (const o of p.outside || []) if (o.course === "hand") paired.add(o.address);
    n += units[p.key].resources.filter((a) => paired.has(a)).length;
  }
  return n;
}

/**
 * Every number the column says, from resourceCount (the terminal's): resource
 * instances as the match reports hold them, generated values apart. Once the
 * reports are gone, the report's own count. `exact` false: before every unit
 * is matched, the code's blocks.
 */
export function countsOf(state, facts) {
  let deck = null;
  try {
    deck = facts.files ? deckView({ files: facts.files, graph: facts.graph || {}, run: facts.run || null, diff: facts.diff || null, ...(state.choice === "state" || state.choice === "stateless" ? { ending: state.choice } : {}) }) : null;
  } catch {
    deck = null;
  }
  const rc = resourceCount(state, facts);
  const units = unitsOf(state, facts);
  const folders = new Set(units.map((u) => u.dir)).size;
  const fromDeck = !rc.exact && deck && facts.run;
  return {
    folders,
    units: units.length,
    exact: rc.exact || !!fromDeck,
    blocks: rc.blocks,
    total: rc.exact ? rc.resources : fromDeck ? deck.total : 0,
    found: rc.exact ? matchedOf(state, facts, rc.units) : fromDeck ? deck.found : 0,
    generated: rc.exact ? rc.generated : fromDeck ? deck.units.reduce((n, u) => n + u.generated.length, 0) : 0,
    // Folders, or deployments when a folder is deployed more than once: said as what they are.
    noun: (n) => (units.length === folders ? plural(n, "folder") : plural(n, "deployment")),
  };
}

/** A layer's one line: what the step found or did. */
export function layerSummary(id, state, facts, counts = countsOf(state, facts)) {
  const k = counts;
  if (id === "open") {
    const where = `${plural(k.folders, "folder")}${k.units !== k.folders ? `, ${plural(k.units, "deployment")}` : ""}`;
    if (!k.exact) return k.blocks ? `${where}, ${plural(k.blocks, "resource block")}` : openFacts(facts.files).line;
    return `${where}, ${plural(k.total, "resource")}${k.generated ? ` and ${plural(k.generated, "generated value")}` : ""}`;
  }
  if (id === "list") {
    const srcs = indexSources(facts.graph);
    const regions = listRegions(state.inputs || {}, facts.files);
    const where = regions.length ? regions.join(", ") : regionsHint(state.inputs || {}, facts.files);
    // The whole listing's count, said as that: the kinds-of-this-code count needs the stored listing, which only the terminal reads.
    const n = srcs.reduce((a, x) => a + (Number(x.nodes) || 0), 0);
    return srcs.length ? `${plural(n, "resource")} listed${where ? ` in ${where}` : ""}` : "not listed yet";
  }
  if (id === "check") {
    const f = checkFacts(state, facts);
    return `${f.readyRoots} of ${k.noun(f.rows.length)} clear`;
  }
  if (id === "pair") {
    if (k.exact) return `${k.found} of ${plural(k.total, "resource")} matched`;
    let paired = 0;
    let all = 0;
    for (const r of pairFacts(state, facts).rows) {
      if (!r.counts) continue;
      paired += r.counts.paired;
      all += r.counts.paired + r.counts.ambiguous + r.counts.unmatched + r.counts.undetermined;
    }
    return all ? `${paired} of ${all}` : "not matched yet";
  }
  if (id === "choose") {
    const rows = state.choice === "state" ? stateFacts(state, facts).rows : state.choice === "stateless" ? statelessFacts(state, facts).rows : [];
    const back = rows.filter((r) => r.done).length;
    const ending = endingLine(state);
    if (!ending) return "not chosen yet";
    return back === rows.length ? ending : `${ending}, ${back} of ${k.noun(rows.length)} back`;
  }
  return "Recovered.";
}

/** Under a folder's Match line: the pairs taken from a log with no format check, a count line when several and each row marked. */
function unprovenRows(r) {
  const list = r.unproven || [];
  if (!list.length) return [];
  return list.length === 1 ? [unprovenLine(list)] : [unprovenLine(list), ...list.map((x) => `${x.address}: ${x.id} (${x.from}), no check against the import format`)];
}

/** A layer's detail once opened: its words per folder. */
export function layerDetail(id, state, facts) {
  if (id === "open") return openFacts(facts.files).rows.map((r) => `${folderLabel(r.dir, facts)}: ${plural(r.blocks, "resource")}`);
  if (id === "list") {
    const f = listFacts(state.inputs || {}, facts.files, facts.graph, pairFacts(state, facts).rows.some((r) => r.counts));
    return [f.line, ...f.open];
  }
  if (id === "check") {
    const f = checkFacts(state, facts);
    return f.folders.map((x) => `${folderLabel(x.dir, facts)}: ${checkWord(f.rows.filter((r) => r.dir === x.dir), x.deployments.open)}`);
  }
  if (id === "pair") return pairFacts(state, facts).rows.flatMap((r) => [`${r.label}: ${pairWord(r)}`, ...unprovenRows(r)]);
  if (id === "choose") {
    if (state.choice === "state") return stateFacts(state, facts).rows.map((r) => `${r.label}: ${stateWord(r)}`);
    if (state.choice === "stateless") return statelessFacts(state, facts).rows.map((r) => `${r.label}: ${statelessWord(r)}`);
  }
  return [];
}

/** A question's one-sentence title: the wizard's own words when the terminal gave them, else the first sentence. */
export function askOf(h) {
  if (h && h.ask) return String(h.ask);
  const t = String((h && h.text) || "");
  const m = /^(.+?[.?!])\s+(?=[A-Z0-9"'(])/.exec(t);
  return m ? m[1] : t;
}

/** The terminal's questions as the column shows them: each its one-sentence title, never the plain text's paragraph. A tick is a box to tick, one choice is no choice to list. */
function questionsOf(doc, holds) {
  return holds.map((h) => {
    const choices = h.choices || [];
    const tick = !!h.tick || (choices.length === 1 && choices[0].value === "done");
    return { code: h.code, unit: h.unit || "", text: askOf(h), detail: [], choices: choices.length > 1 ? choices : [], tick, line: questionLine(doc, h) };
  });
}

/**
 * The questions in the terminal's order, each run of ticks one checklist with
 * its reason once: [{kind: "question", q}] or [{kind: "checklist", detail,
 * items: [text]}].
 */
export function questionGroups(questions) {
  const out = [];
  for (const q of questions) {
    const last = out[out.length - 1];
    if (q.tick && last && last.kind === "checklist") last.items.push(q.text);
    else if (q.tick) out.push({ kind: "checklist", detail: q.detail, items: [q.text] });
    else out.push({ kind: "question", q });
  }
  return out;
}

/** A sentence that tells the person to run a command again, or says whose turn it is: the wizard's face has none. */
const RERUN = /\b(again|run (?:it|this) yourself|your turn|restart behold)\b/i;

/** Lines with every re-run sentence taken out. */
export function withoutRerun(lines) {
  return (lines || [])
    .map((l) => (String(l).match(/.+?(?:[.?!](?=\s|$)|$)\s*/g) || [String(l)]).filter((x) => !RERUN.test(x)).join("").trim())
    .filter(Boolean);
}

/** The face of the terminal at this stop: the wizard's screens, or the printed (plain) path. */
export const faceOf = (doc) => (doc && (doc.face || (doc.next && doc.next.face))) || "plain";

/**
 * What the open layer shows, from the run going now and where the terminal
 * stopped: {kind, action (the one thing to do, the strongest line), title
 * (the question in one sentence), facts (its essential lines), diff (an
 * edit's lines), groups (the plain path's questions), line (a line to
 * paste, the plain path only), then (the plain path's line after it),
 * muted (the terminal is working), unit}.
 */
function current(state, facts, doc) {
  const running = runningNow(state, facts);
  if (running) return { kind: "running", muted: true, title: running.run === "list" ? "The terminal is working: list the account." : running.text, unit: running.unit };
  const n = (doc && doc.next) || null;
  if (!n) return { kind: "next", action: "Start in your terminal:", line: START_LINE };
  const wizard = faceOf(doc) === "wizard";
  const holds = (doc && doc.holds) || [];
  const unit = n.unit || (holds[0] && holds[0].unit) || "";
  const text = n.text || [];
  if (n.kind === "done") return { kind: "done", title: "Recovered." };
  if (wizard) {
    // The wizard has gone: the resume line, to start it in a terminal.
    if (facts && facts.guide && facts.guide.stop && facts.guide.stop.live === false) return { kind: "next", action: "Start again in your terminal:", line: n.then || START_LINE, unit };
    if (n.kind === "run") return { kind: "running", muted: true, title: "The terminal is working.", unit };
    const act = waitWords(doc.action);
    const base = { kind: n.kind === "answer" ? "waiting" : n.kind, action: `In your terminal: ${act || "answer the screen"}.`, line: "", unit };
    if (n.kind === "answer") {
      const h = holds[0] || {};
      const d = (h.detail || []).map(String);
      const diff = d.length && d.filter((l) => /^[+-]/.test(l)).length >= Math.ceil(d.length / 2);
      return { ...base, title: askOf(h), facts: withoutRerun(diff ? [] : d), diff: diff ? d : [], more: holds.length > 1 ? `${holds.length - 1} more question${holds.length === 2 ? "" : "s"} after this one.` : "" };
    }
    if (n.kind === "apply") {
      const effect = n.effect || text.find((t) => /^This writes the state/.test(t)) || "";
      return { ...base, title: text[0] || "", facts: [effect, n.oldBackend || ""].filter(Boolean) };
    }
    if (n.kind === "usage") return { ...base, title: n.ask || withoutRerun(text)[0] || "" };
    const lines = withoutRerun([...text, ...(n.lines || [])]);
    return { ...base, title: lines[0] || (n.kind === "retry" ? "A run failed." : "Something to fix first."), facts: lines.slice(1), tail: n.tail || [] };
  }
  // The printed path: the line to paste, its question and its facts.
  const paste = "Paste this line in your terminal:";
  if (n.kind === "answer") return { kind: "waiting", action: paste, groups: questionGroups(questionsOf(doc, holds)), questions: questionsOf(doc, holds), line: copyLine(doc), unit };
  if (n.kind === "apply")
    // What the line writes, as the terminal says it, kept apart so it reads first; the old backend's steps stay behind `?` in the terminal.
    return { kind: "apply", action: paste, title: text[0] || "", facts: withoutRerun(text.slice(1).filter((t) => !WRITES.test(t) && !/^To switch it off: /.test(t))), cloud: text.filter((t) => WRITES.test(t)).join(" "), line: n.command || "", then: n.then || START_LINE, unit };
  if (n.kind === "run") return { kind: "next", action: paste, title: "behold has runs to do.", line: copyLine(doc) };
  if (n.kind === "usage" && n.need) return { kind: "waiting", action: paste, title: `The terminal waits on ${NEED_WORDS[n.need] || n.ask || "your answer"}.`, line: copyLine(doc), unit: "" };
  const lines = withoutRerun([...text, ...(n.lines || [])]);
  return { kind: n.kind, action: paste, title: n.kind === "retry" ? "A run failed." : "Something to fix first.", facts: lines, tail: n.tail || [], line: copyLine(doc), unit };
}

/**
 * The column: `empty` with the start line when no recovery was started here;
 * else the six layers, each {id, label, status: done|current|todo, summary,
 * detail, help}, what the open layer shows, and `recovered`.
 */
export function coldColumn(state, facts, doc) {
  const records = Object.keys((facts && facts.runs && facts.runs.runs) || {}).length;
  const started = !!(doc || records || (facts && facts.guide && facts.guide.shared));
  if (!started) return { empty: true, title: "Start in your terminal:", line: START_LINE, layers: [] };
  const done = facts.roots ? doneIds(state, facts) : [];
  // Every step before Done is done: the recovery is over, as the terminal's own Done says.
  const recovered = (doc && doc.status === "recovered") || COLD_START_STEPS.filter((s) => s.id !== "done").every((s) => done.includes(s.id));
  const at = recovered ? -1 : COLD_START_STEPS.findIndex((s) => !done.includes(s.id));
  const counts = facts.roots ? countsOf(state, facts) : null;
  const layers = COLD_START_STEPS.map((s, i) => {
    const status = recovered || done.includes(s.id) ? "done" : i === at ? "current" : "todo";
    return { id: s.id, label: s.label, status, summary: status === "todo" ? "" : facts.roots ? layerSummary(s.id, state, facts, counts) : "", detail: facts.roots ? layerDetail(s.id, state, facts) : [], help: s.blurb };
  });
  // At Done, the line the terminal prints: how many resources the states hold, and each one set aside.
  const result = recovered ? stateCountLine(facts.run) : "";
  return { empty: false, recovered, result, layers, current: recovered ? { kind: "done", title: "Recovered." } : current(state, facts, doc) };
}

/** Why a resource of each exception fate is one, in one sentence. */
const WHY = {
  needs: "is the question in the terminal now: match it, or leave it out.",
  queued: "is asked after the question in the terminal now.",
  blocked: "would be made anew by the plan. Change the code to match the live resource.",
  left: "is left out. It stays out of the state.",
};

/**
 * One unit opened from the canvas: its fate table (each fate's count and up
 * to 20 addresses) and only its exceptions, each with its sentence and the
 * line to paste in the terminal.
 */
export function unitDrill(node, doc, pick = null) {
  // One resource a line, a matched one with its live id.
  const ids = node.ids || {};
  const rows = FATES.filter((f) => node.fates[f.id].length).map((f) => {
    const c = capped(node.fates[f.id], 500);
    return { fate: f.id, word: (node.bar.find((b) => b.fate === f.id) || {}).word || f.word, count: node.fates[f.id].length, items: c.shown.map((a) => ({ address: a, id: f.id === "unmatched" ? "" : ids[a] || "" })), more: c.more };
  });
  const holds = ((doc && doc.holds) || []).filter((h) => h.unit === node.key || (node.units || []).includes(h.unit));
  const wizard = faceOf(doc) === "wizard";
  const exceptions = [];
  for (const fate of ["blocked", "needs", "queued", "left"])
    for (const address of node.fates[fate].filter(Boolean)) {
      const hold = holds.find((h) => String(h.text).includes(address) || String(h.code).includes(address)) || null;
      // The wizard asks on its own screens: a line to paste is the printed path's only.
      exceptions.push({ fate, address, text: `${address} ${WHY[fate]}`, question: hold ? hold.text : "", line: fate === "left" || fate === "queued" || wizard ? "" : hold ? questionLine(doc, hold) : copyLine(doc) || START_LINE });
    }
  // The terminal waits on this unit: its questions, the ones for every folder (the old service's) too, and the line that answers them all.
  const asked = doc && doc.next && doc.next.kind === "answer" ? doc.holds || [] : [];
  const waiting = holds.length > 0 && asked.length > 0;
  const questions = waiting ? questionsOf(doc, asked.filter((h) => !h.unit || holds.includes(h))) : [];
  // The resource clicked on the canvas: its address, type, fate and live id.
  const resource = pick ? { address: pick.address, fate: pick.fate, line: `${pick.address} (${pick.type}): ${pick.word}.${pick.id ? ` Live id: ${pick.id}` : ""}` } : null;
  return { label: node.label, word: node.word, total: node.total, rows, resource, exceptions: exceptions.slice(0, 20), more: Math.max(0, exceptions.length - 20), groups: questionGroups(questions), action: waiting ? (wizard ? `In your terminal: ${waitWords(doc.action) || "answer the screen"}.` : "Paste this line in your terminal:") : "", line: waiting && !wizard ? copyLine(doc) : "" };
}
