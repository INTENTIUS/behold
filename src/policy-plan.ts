/**
 * behold#1323: what the policy check knows about a saved plan without a file
 * system: the caps, whether a head looks like a `show -json` plan, the
 * plan's own checks before any policy runs, and the managed resources its
 * configuration declares.
 *
 * Moved out of src/policy-check.ts and src/policy-plans.ts, which import it
 * back, so the folder page (src/folder-page/policy.ts and its worker) checks a
 * plan with the same rules and words as `behold serve`. Pure: no file, no
 * process, no network.
 */

/** The largest plan file behold reads: 64 MiB. */
export const PLAN_FILE_CAP = 64 * 1024 * 1024;

/** The policy path when none is named: the directory chant's guide uses. */
export const DEFAULT_POLICY_PATH = "policy";

/** How deep below the project the plan listing goes. */
export const PLAN_SCAN_DEPTH = 4;
/** The most directories the listing opens. */
export const PLAN_SCAN_DIRS = 400;
/** The most `.json` files whose head is read. */
export const PLAN_SCAN_FILES = 200;
/** The most candidates answered. */
export const PLAN_SCAN_MAX = 20;
/** How much of a file is read to tell whether it is a plan. */
export const PLAN_HEAD_BYTES = 64 * 1024;
/** The directories the listing skips, besides every dot directory. */
export const PLAN_SKIP_DIRS: ReadonlySet<string> = new Set(["node_modules", ".terraform", ".terragrunt-cache", ".git", "dist", "cdk.out"]);

/** The mask terragucci writes in the plans it stores beside a report. A plan holding it was redacted before behold saw it. */
const TERRAGUCCI_REDACTED = "(sensitive, redacted by terragucci)";

export interface PolicyCheckRefusal {
  error: string;
  /** `policy-runs-with-serve` is the folder page's own: a policy it does not run (behold#1323). */
  code: "plan-outside" | "policy-outside" | "plan-missing" | "plan-too-large" | "plan-unreadable" | "policy-missing" | "chant-too-old" | "chant-missing" | "plan-policy-failed" | "plan-policy-unreadable" | "policy-runs-with-serve";
  remedy: string;
}

/** What to do when no plan can be read. */
export const SAVE_PLAN_REMEDY = "Save the plan inside the project with `terraform show -json p > plans/dev.json` (or `tofu show -json`), and name that path.";

/**
 * Does this head start like a `show -json` plan? An object whose text holds the keys `format_version` and
 * `planned_values`. `terraform show -json` writes `format_version` first and `planned_values` after the variables,
 * so a plan with very large variables may not be told from its head: it can still be typed.
 */
export function looksLikePlan(text: string): boolean {
  return /^\uFEFF?\s*\{/.test(text) && /"format_version"\s*:/.test(text) && /"planned_values"\s*:/.test(text);
}

/** The refusal for a plan over {@link PLAN_FILE_CAP}. */
export function planTooLarge(planRel: string): PolicyCheckRefusal {
  return { error: `${planRel} is over 64 MiB.`, code: "plan-too-large", remedy: "Check a smaller plan, such as one root's." };
}

/** A plan file's text read as a `show -json` plan, or the `plan-unreadable` refusal that says why it is not one. */
export function readPlanText(planRel: string, text: string): { ok: true; doc: Record<string, unknown> } | { ok: false; refusal: PolicyCheckRefusal } {
  const unreadable = (why: string) => ({ ok: false as const, refusal: { error: `${planRel} ${why}.`, code: "plan-unreadable" as const, remedy: SAVE_PLAN_REMEDY } });
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return unreadable("is not JSON. A binary plan is not read");
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return unreadable("is not one JSON object");
  const d = doc as Record<string, unknown>;
  if (!("format_version" in d) || !("planned_values" in d)) return unreadable("has no format_version or planned_values, so it is not a show -json plan");
  if (d.errored === true) return unreadable("is a plan that errored");
  if (text.includes(TERRAGUCCI_REDACTED)) return unreadable("was redacted by terragucci. A policy judging redacted values could pass a plan it should deny");
  return { ok: true, doc: d };
}

type ConfigModule = { resources?: { mode?: unknown; type?: unknown; name?: unknown }[]; module_calls?: Record<string, { module?: ConfigModule }> };

/**
 * behold#1311: the managed resources a `show -json` plan's configuration declares, root module and child modules, as
 * unkeyed addresses (`module.app.aws_eip.pool`), sorted. Empty when the plan carries no configuration.
 */
export function declaredResources(doc: unknown): string[] {
  const out = new Set<string>();
  const walk = (m: ConfigModule | undefined, path: string, depth: number): void => {
    if (!m || typeof m !== "object" || depth > 64) return;
    for (const r of Array.isArray(m.resources) ? m.resources : []) {
      if (r && r.mode === "managed" && typeof r.type === "string" && typeof r.name === "string") out.add(`${path}${r.type}.${r.name}`);
    }
    const calls = m.module_calls && typeof m.module_calls === "object" ? m.module_calls : {};
    for (const [name, call] of Object.entries(calls)) walk(call?.module, `${path}module.${name}.`, depth + 1);
  };
  const config = (doc as { configuration?: { root_module?: ConfigModule } } | null)?.configuration;
  walk(config?.root_module, "", 0);
  return [...out].sort();
}
