/**
 * behold#1323: the folder page's policy check over one saved plan, with the
 * terraform lexicon's ready-made rule sets. It runs in a worker
 * (src/folder-page/policy-worker.ts), bundled with the sets into a file of its
 * own that the page loads at its first check.
 *
 * What `behold serve`'s check does after chant has answered, done here:
 * read the plan with serve's own checks (src/policy-plan.ts), run the sets
 * with chant's evaluator (`evaluatePlanPolicies`, `planPoliciesOf`), and
 * replace every value the plan marks sensitive in each finding and change
 * (src/plan-redact.ts, src/policy-change.ts). The plan's text stays in the
 * worker: what it answers has every sensitive value replaced.
 *
 * No code from the folder runs: a policy file is read as a list of
 * re-exports (src/folder-page/policy-files.ts) and the sets are the
 * lexicon's own, bundled at build time.
 */
import { evaluatePlanPolicies, planPoliciesOf, PlanPolicyError, type LoadedPlanPolicy } from "@intentius/chant/plan-policy";
import * as base from "@intentius/chant-lexicon-terraform/plan-rules";
import * as aws from "@intentius/chant-lexicon-terraform/plan-rules/aws";
import * as azure from "@intentius/chant-lexicon-terraform/plan-rules/azure";
import * as gcp from "@intentius/chant-lexicon-terraform/plan-rules/gcp";
import * as checkov from "@intentius/chant-lexicon-terraform/plan-rules/checkov";
import { redactText, sensitiveTexts } from "../plan-redact.ts";
import { resourceChanges, type ResourceChangeView } from "../policy-change.ts";
import { declaredResources, readPlanText, type PolicyCheckRefusal } from "../policy-plan.ts";
import type { ReadyMadeFile, RuleSource } from "./policy-files.ts";

const MODULES: Record<RuleSource, Record<string, unknown>> = { base, aws, azure, gcp, checkov };
const SPECIFIER = (s: RuleSource) => `@intentius/chant-lexicon-terraform/plan-rules${s === "base" ? "" : `/${s}`}`;

export interface Finding {
  rule: string;
  resource: string;
  message: string;
}

/** What one check found, every text redacted: the fields src/policy-check.ts's result has that the page can know. */
export interface ReadyMadeResult {
  denials: Finding[];
  warnings: Finding[];
  declared: string[];
  changes: Record<string, ResourceChangeView>;
}

export type ReadyMadeAnswer = { ok: true; result: ReadyMadeResult } | { ok: false; refusal: PolicyCheckRefusal };

const failed = (error: string): ReadyMadeAnswer => ({
  ok: false,
  refusal: { error: `The policies could not be run.\n${error}`, code: "plan-policy-failed", remedy: "Check this plan with `behold serve` to see what chant says." },
});

/**
 * A file's module namespace as ES modules build it: each `export *` adds its module's names, a name two of them
 * export differently is left out, and an `export { id }` wins over both. Sorted by name, as a namespace's keys are.
 */
export function namespaceOf(f: ReadyMadeFile): Record<string, unknown> | { missing: string } {
  const out = new Map<string, unknown>();
  const ambiguous = new Set<string>();
  for (const s of f.stars) {
    for (const [k, v] of Object.entries(MODULES[s])) {
      if (k === "default") continue;
      if (out.has(k) && out.get(k) !== v) ambiguous.add(k);
      else out.set(k, v);
    }
  }
  for (const k of ambiguous) out.delete(k);
  for (const n of f.names) {
    for (const id of n.ids) {
      if (!(id in MODULES[n.from])) return { missing: `${f.file}: ${SPECIFIER(n.from)} has no export ${id}` };
      out.set(id, MODULES[n.from][id]);
    }
  }
  return Object.fromEntries([...out.keys()].sort().map((k) => [k, out.get(k)]));
}

/** Run the ready-made files over the plan's text. `planRel` names the plan in a refusal. */
export async function runReadyMade(planRel: string, text: string, files: readonly ReadyMadeFile[]): Promise<ReadyMadeAnswer> {
  const read = readPlanText(planRel, text);
  if (!read.ok) return read;
  const doc = read.doc;
  const texts = sensitiveTexts(doc);
  const denials: Finding[] = [];
  const warnings: Finding[] = [];
  for (const f of files) {
    const ns = namespaceOf(f);
    if ("missing" in ns && typeof ns.missing === "string") return failed(redactText(ns.missing, texts));
    const found: LoadedPlanPolicy[] = planPoliciesOf(ns, f.file);
    if (!found.length) return failed(`loading ${f.file}: the file exports no plan policy`);
    try {
      const v = await evaluatePlanPolicies(found, doc);
      denials.push(...v.denials);
      warnings.push(...v.warnings);
    } catch (e) {
      const said = e instanceof PlanPolicyError ? e.message : e instanceof Error ? e.message : String(e);
      return failed(redactText(said, texts));
    }
  }
  const clean = (x: Finding): Finding => ({ rule: redactText(String(x.rule), texts), resource: redactText(String(x.resource), texts), message: redactText(String(x.message), texts) });
  return {
    ok: true,
    result: {
      denials: denials.map(clean),
      warnings: warnings.map(clean),
      declared: declaredResources(doc).map((a) => redactText(a, texts)),
      changes: resourceChanges(doc, [...denials, ...warnings].map((x) => x.resource), texts),
    },
  };
}
