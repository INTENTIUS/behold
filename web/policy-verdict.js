// behold#1308: the words a policy verdict is shown in. Pure.
//
// src/policy-view.ts builds a PolicyView from a terragucci report's root or
// from behold's own check, with the override line from here, so the server's
// document and the page's blocks and cards say the same thing.

/** The plan engines: their verdict carries no enforcement level, so every denial from one is hard-mandatory. */
export const PLAN_ENGINES = ["chant", "choudoufu"];

export const OVERRIDE_LINES = {
  planEngine: (engine) => `No override: every denial from engine ${engine} is hard-mandatory, since its verdict carries no enforcement level. Change the plan or the policy, then plan again.`,
  hardRules: (rules) => `No override: ${rules.join(", ")} ${rules.length === 1 ? "is" : "are"} hard-mandatory. Change the plan or the policy, then plan again.`,
  unrecorded: "No override is recorded for this denial, and the report does not say who may write one. Change the plan or the policy, then plan again.",
  local: "Checked by behold, not by a pipeline: nothing records this denial, so there is nothing to override.",
  can: "An override is a person's git record with a reason, bound to this plan and these rules: run the line at your shell. behold does not override.",
  overridden: (by) => `Overridden by ${by}. The override is bound to this plan and these rules.`,
};

/** The line for a denial that cannot be overridden: by the engine when it is a plan engine, else by the hard-mandatory rules. */
export function cannotLine(engine, hardMandatory) {
  return engine && PLAN_ENGINES.includes(engine) ? OVERRIDE_LINES.planEngine(engine) : OVERRIDE_LINES.hardRules(hardMandatory);
}

const sortedSet = (xs) => [...new Set(xs || [])].sort();

/**
 * A denial a ledger line records for the view's root (a lane card's denial row: member, rules, command). When the
 * view's override is `unknown` and the line names the same rules, its command counts. Anything else leaves the view.
 */
export function withLedgerDenial(view, denial) {
  if (!denial || view.override.state !== "unknown" || view.result !== "denied" || denial.member !== view.root || !denial.command) return view;
  if (!view.rules.length || sortedSet(denial.rules).join("\n") !== view.rules.join("\n")) return view;
  return { ...view, override: { state: "can", line: OVERRIDE_LINES.can, command: denial.command } };
}

/** The most characters of a message a block shows. */
export const MESSAGE_CAP = 2000;

export const WARNINGS_HEADING = "Warnings (these do not refuse the plan)";

export const LOCAL_FOOTNOTE = "Values the plan marks sensitive are replaced. A value a policy derived from one, such as a substring or a hash, is shown as the policy wrote it.";

/** A message cut at {@link MESSAGE_CAP} characters, the cut saying how many were left out. */
export function cutMessage(text, cap = MESSAGE_CAP) {
  return text.length > cap ? `${text.slice(0, cap)}… (${text.length - cap} more characters)` : text;
}

/**
 * A rule id as a person reads it, and as it was recorded. A plan engine's id escapes each character outside
 * letters, digits and `_ . : / -` as `%` and hex (`f.policy.hcl:%20resource_policy%20%22t%22%20%22l%22`); it is
 * shown decoded, with the id as recorded in `title`. An id that does not decode is shown as it is.
 */
export function decodeRule(id) {
  if (!id.includes("%")) return { text: id, title: id };
  try {
    return { text: decodeURIComponent(id), title: id };
  } catch {
    return { text: id, title: id };
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const hhmm = (iso) => {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
};
const agoWords = (iso, now) => {
  const s = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};
const isPolicyFile = (p) => /\.[cm]?[jt]s$/.test(p);

/** Where the verdict came from, in one line. */
export function sourceLine(source, now = new Date()) {
  if (source.kind === "local") {
    // A list of names is the page's ready-made sets (src/folder-page/policy-files.ts), not a folder.
    const names = String(source.policy).split(",").map((n) => n.trim()).filter(Boolean);
    const where = names.length > 1 ? `the ready-made sets ${names.join(", ")}` : isPolicyFile(source.policy) ? `the policy in ${source.policy}` : `the policies in ${source.policy.replace(/\/*$/, "")}/`;
    return `checked by behold at ${hhmm(source.checkedAt)} over ${source.plan} with ${where}`;
  }
  const wave = source.wave !== undefined ? ` of wave ${source.wave}` : "";
  return `from the ${source.stage} report${wave} at commit ${String(source.commit).slice(0, 12)}, ${agoWords(source.finished, now)}`;
}

/** behold#1313: what a local check adds to a finding: the plan's change to its resource, and its rule's file. */
export function findingExtras(view, f) {
  const src = view && view.source;
  if (!src || src.kind !== "local") return {};
  const change = f.resource && src.changes && Object.prototype.hasOwnProperty.call(src.changes, f.resource) ? src.changes[f.resource] : null;
  const ruleFile = f.rule && src.ruleFiles && Object.prototype.hasOwnProperty.call(src.ruleFiles, f.rule) ? src.ruleFiles[f.rule] : null;
  return { ...(change ? { change } : {}), ...(ruleFile ? { ruleFile } : {}) };
}

/**
 * One finding as a block shows it: the message as the policy wrote it, cut, with its rule and resource above when
 * known, and (behold#1313) a local check's change to its resource and its rule's file.
 */
function findingRow(f, view = null) {
  const rule = f.rule ? decodeRule(f.rule) : null;
  return {
    message: cutMessage(f.message),
    ...(rule ? { rule: rule.text, ...(rule.title !== rule.text ? { ruleTitle: rule.title } : {}) } : {}),
    ...(f.resource ? { resource: f.resource } : {}),
    ...(view ? findingExtras(view, f) : {}),
  };
}

/** The block's title, picked from the result and the override state. */
export function blockTitle(view) {
  if (view.result === "error") return `${view.root}: the policy check could not run`;
  if (view.result === "denied") return view.override.state === "cannot" ? `${view.root}: denied by policy, cannot be overridden` : `${view.root}: denied by policy`;
  return view.warnings.length ? `${view.root}: passed, ${plural(view.warnings.length, "warning")}` : `${view.root}: passed`;
}

/** The status a block's title starts with. */
export const STATUS_WORDS = { denied: "denied", passed: "passed", error: "could not run" };

/**
 * One root's block: everything the verdict says, drawn once. Engine and override state are said once for the block,
 * never per finding. Warnings are their own list, in the neutral tone. A command shows only where an override counts.
 */
export function policyBlock(view, now = new Date()) {
  const unpaired = view.source.kind === "report" && view.rules.length > 1;
  return {
    title: blockTitle(view),
    // The title's parts, for a block drawn as a status, a name and counts.
    status: STATUS_WORDS[view.result] || view.result,
    root: view.root,
    engine: view.engine || null,
    counts: { denials: view.denials.length, warnings: view.warnings.length },
    tone: view.result === "passed" ? "neutral" : "failed",
    header: `${view.root} · ${view.engine ? `engine ${view.engine}` : "engine not recorded"} · ${plural(view.denials.length, "denial")} · ${plural(view.warnings.length, "warning")}`,
    source: sourceLine(view.source, now),
    ...(unpaired ? { rules: view.rules.map(decodeRule), rulesLine: "The report does not say which rule gave which message." } : {}),
    denials: view.denials.map((f) => findingRow(f, view)),
    warnings: view.warnings.map((f) => findingRow(f, view)),
    warningsHeading: WARNINGS_HEADING,
    ...(view.error ? { error: cutMessage(view.error) } : {}),
    overrideLine: view.override.line || null,
    ...(view.override.state === "can" && view.override.command ? { command: view.override.command } : {}),
    footnote: view.source.kind === "local" ? LOCAL_FOOTNOTE : null,
  };
}

/**
 * A root's denials on a wave card: at most `max` messages, then "and N more on the root" as a link to the root's
 * block, and the count of warnings, never their text.
 */
export function waveDenialRows(view, max = 3) {
  const rows = view.denials.slice(0, max).map((f) => findingRow(f));
  const rest = view.denials.length - rows.length;
  return {
    root: view.root,
    rows,
    more: rest > 0 ? { text: `and ${rest} more on the root`, root: view.root } : null,
    warnings: view.warnings.length ? `${plural(view.warnings.length, "warning")} on ${view.root}` : null,
  };
}
