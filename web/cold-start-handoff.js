/**
 * The handoff between `behold cold-start` in a terminal and the Cold Start
 * tab in the page. Plain browser ESM: the page imports it, and so does the
 * command (src/cold-start-cli.ts, src/cold-start-open.ts).
 *
 * Two pieces, both pure:
 *
 *   - the link the command opens: `#cold-start=<step id>&unit=<unit key>`.
 *     The page reads it, turns Cold Start on, selects the step and opens the
 *     folder's section. The link wins over the step kept in localStorage.
 *   - the choices both sides keep. The page keeps them in localStorage and
 *     the command in its `_cli.json`; each also sends them to the server's
 *     guide record (`shared` on /api/cold-start/guide), and each takes the
 *     record's copy when it is newer than its own. Only the choices travel:
 *     the page keeps its own switch, its dismissal and the step on screen.
 */
import { COLD_START_STEPS, restoreColdStart, serializeColdStart } from "./cold-start-steps.js";

const STEP_IDS = COLD_START_STEPS.map((s) => s.id);
/** A unit key: a folder, or `<folder>#<deployment>`. */
const UNIT = /^[A-Za-z0-9._/@ -]{1,300}(#[A-Za-z0-9._-]{1,100})?$/;

/** The hash that opens the Cold Start tab at a step and a unit. */
export function coldStartHash(step, unit) {
  if (!STEP_IDS.includes(step)) return "";
  const q = new URLSearchParams({ "cold-start": step });
  if (unit && UNIT.test(unit) && !unit.includes("..")) q.set("unit", unit);
  return `#${q.toString()}`;
}

/**
 * The step and unit a link names: `{ step, index, unit }`, or null when the
 * hash or query names none. Reads `#cold-start=<id>&unit=<key>`, and the same
 * pair in a query. An unknown step is null; an unsafe unit is dropped.
 */
export function readColdStartLink(hash, search = "") {
  for (const part of [hash, search]) {
    const text = String(part || "").replace(/^[#?]/, "");
    if (!text) continue;
    const q = new URLSearchParams(text);
    if (!q.has("cold-start")) continue;
    const step = q.get("cold-start") || "";
    const index = STEP_IDS.indexOf(step);
    if (index < 0) return null;
    const unit = q.get("unit") || "";
    return { step, index, unit: unit && UNIT.test(unit) && !unit.includes("..") ? unit : "" };
  }
  return null;
}

/** The hash and query with the link's keys taken out, for history.replaceState once it is applied. */
export function withoutColdStartLink(hash, search = "") {
  const strip = (part, mark) => {
    const q = new URLSearchParams(String(part || "").replace(/^[#?]/, ""));
    q.delete("cold-start");
    q.delete("unit");
    const s = q.toString();
    return s ? `${mark}${s}` : "";
  };
  return { hash: strip(hash, "#"), search: strip(search, "?") };
}

/** The choices to send to the guide record: the stored form, less what only the page keeps. */
export function sharedForm(state) {
  const v = JSON.parse(serializeColdStart(true, state));
  delete v.on;
  delete v.dismissed;
  delete v.step;
  return JSON.stringify(v);
}

/** `state` with the choices of a shared form taken in; the step stays as `state` had it. */
export function takeShared(state, form) {
  let v;
  try {
    v = JSON.parse(form);
  } catch {
    return state;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return state;
  const got = restoreColdStart(JSON.stringify({ ...v, step: state.step })).state;
  // Fields the stored form does not carry stay as they were.
  return { ...state, ...got, step: state.step };
}

/** Whether the record's copy is newer than the one this side last sent or took. */
export function sharedIsNewer(shared, seenAt) {
  if (!shared || typeof shared.form !== "string" || typeof shared.at !== "string") return false;
  return !seenAt || Date.parse(shared.at) > Date.parse(seenAt);
}
