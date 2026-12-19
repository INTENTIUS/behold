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
