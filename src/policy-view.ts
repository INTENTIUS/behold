/**
 * behold#1308: one document for a policy verdict, whatever recorded it.
 *
 * Two sources fill it: a terragucci report's root (`roots[].policy`, with the
 * run's `policy.engine`), and a check behold ran over a saved plan
 * (src/policy-check.ts). web/policy-verdict.js draws every block and card
 * from it, so each says the same thing the same way.
 *
 * The report does not pair a message with its rule. When the root names one
 * rule, every denial is that rule's; with more than one, each denial's rule is
 * left out, and the block lists the root's rules. A warning's rule is never
 * named: `rules` are the rules that denied.
 *
 * The words are web/policy-verdict.js's. A ledger line that records a denial
 * is joined in the page (`withLedgerDenial` there), which reads the lane.
 *
 * Pure: no file, no process.
 */
import type { Report, ReportRoot, Stage } from "./terragucci-reports.ts";
import type { PolicyCheckResult } from "./policy-check.ts";
import type { ResourceChangeView } from "./policy-change.ts";
import { cannotLine, OVERRIDE_LINES, PLAN_ENGINES } from "../web/policy-verdict.js";

export { OVERRIDE_LINES };

export interface PolicyFinding {
  /** The rule id as recorded; null when the source does not say. */
  rule: string | null;
  /** The resource address; null when the source does not say. */
  resource: string | null;
  message: string;
}

/**
 * `can`: a ledger line records the denial and an override command counts. `cannot`: the denial is hard-mandatory.
 * `overridden`: an override stands. `unknown`: nothing says whether an override would count. `local`: behold's own
 * check, which nothing records.
 */
export type OverrideState = "can" | "cannot" | "overridden" | "unknown" | "local";

export type PolicySource =
  | { kind: "report"; stage: Stage; wave?: number; commit: string; finished: string; report: string }
  | {
      kind: "local";
      plan: string;
      policy: string;
      checkedAt: string;
      declared: string[];
      /** behold#1313: what the plan changes on each resource a finding names, redacted. */
      changes?: Record<string, ResourceChangeView>;
      /** behold#1313: the policy file each rule came from, where certain. */
      ruleFiles?: Record<string, string>;
      /** behold#1313: the directory nearest the plan that behold's scan skipped as a root, and why. */
      skippedRoot?: { dir: string; why: string };
    };

export interface PolicyView {
  /** The root's path, or the plan's path for a local check. */
  root: string;
  /** The engine that judged the plan; null when the source does not record it. */
  engine: string | null;
  source: PolicySource;
  result: "passed" | "denied" | "error";
  denials: PolicyFinding[];
  warnings: PolicyFinding[];
  /** The ids of the rules that denied, sorted. */
  rules: string[];
  /** The ids among `rules` that no override can pass. */
  hardMandatory: string[];
  /** What the block says in place of, or beside, an override command. `line` is empty when there is nothing to override. */
  override: { state: OverrideState; line: string; command?: string };
  /** The policy check's own failure, when it could not judge the plan. */
  error?: string;
}

/**
 * `"<resource>: <message>"`, terragucci's form, split at the first `": "` when what comes before it has no space, as
 * an address has none. Otherwise the whole text is the message and the resource is not known.
 */
export function splitReportMessage(text: string): { resource: string | null; message: string } {
  const at = text.indexOf(": ");
  return at > 0 && !/\s/.test(text.slice(0, at)) ? { resource: text.slice(0, at), message: text.slice(at + 2) } : { resource: null, message: text };
}

const sorted = (xs: readonly string[] | undefined): string[] => [...new Set(xs ?? [])].sort();

/** A report root's policy as a {@link PolicyView}, or undefined when the root carries no policy. */
export function fromReportRoot(root: ReportRoot, report: Pick<Report, "run" | "policy">, reportKey: string): PolicyView | undefined {
  const p = root.policy;
  if (!p) return undefined;
  const rules = sorted(p.rules);
  const hardMandatory = sorted(p.hard_mandatory).filter((r) => rules.length === 0 || rules.includes(r));
  const engine = report.policy?.engine ?? null;
  const one = rules.length === 1 ? rules[0]! : null;
  const denials = (p.denials ?? []).map((d) => ({ rule: one, ...splitReportMessage(d) }));
  const warnings = (p.warnings ?? []).map((w) => ({ rule: null, ...splitReportMessage(w) }));
  const result = p.result === "denied" || p.result === "error" ? p.result : denials.length ? "denied" : "passed";
  let override: PolicyView["override"];
  if (result !== "denied") override = { state: "unknown", line: "" };
  else if (p.override) override = { state: "overridden", line: OVERRIDE_LINES.overridden(p.override.by) };
  else if (hardMandatory.length || (engine && PLAN_ENGINES.includes(engine))) override = { state: "cannot", line: cannotLine(engine, hardMandatory) };
  else override = { state: "unknown", line: OVERRIDE_LINES.unrecorded };
  return {
    root: root.path,
    engine,
    source: {
      kind: "report",
      stage: report.run.stage,
      ...(report.run.wave !== undefined ? { wave: report.run.wave } : {}),
      commit: report.run.commit,
      finished: report.run.finished,
      report: reportKey,
    },
    result,
    denials,
    warnings,
    rules,
    hardMandatory,
    override,
    ...(p.error ? { error: p.error } : {}),
  };
}

/** A check behold ran over a saved plan, as a {@link PolicyView}. Nothing records it, so nothing can override it. */
export function fromLocalCheck(r: PolicyCheckResult): PolicyView {
  const finding = (f: { rule: string; resource: string; message: string }): PolicyFinding => ({ rule: f.rule || null, resource: f.resource || null, message: f.message });
  const denials = r.denials.map(finding);
  return {
    root: r.plan,
    engine: "chant",
    source: {
      kind: "local",
      plan: r.plan,
      policy: r.policy,
      checkedAt: r.checkedAt,
      declared: r.declared ?? [],
      ...(r.changes ? { changes: r.changes } : {}),
      ...(r.ruleFiles ? { ruleFiles: r.ruleFiles } : {}),
      ...(r.skippedRoot ? { skippedRoot: r.skippedRoot } : {}),
    },
    result: denials.length ? "denied" : "passed",
    denials,
    warnings: r.warnings.map(finding),
    rules: sorted(r.denials.map((d) => d.rule).filter(Boolean)),
    hardMandatory: [],
    override: { state: "local", line: denials.length ? OVERRIDE_LINES.local : "" },
  };
}
