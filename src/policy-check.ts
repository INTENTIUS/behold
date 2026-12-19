/**
 * behold#1308: the policy check behold runs over a saved plan.
 *
 * The person saves a `show -json` plan inside the served project
 * (`terraform show -json p > plans/dev.json`, or the same with `tofu`) and
 * names it, with a policy file or directory (`policy` by default), by paths
 * relative to the project. behold checks both paths, the plan's size and
 * shape and the project's chant, and only then runs `chant plan policy
 * <policy>` through src/workspace-reader.ts with the plan's bytes on stdin.
 * Each message, rule and resource in the verdict has every value the plan
 * marks sensitive replaced (src/plan-redact.ts).
 *
 * Nothing is kept: the plan and the verdict live for the one call. behold
 * writes nothing in the project or its cache and logs nothing of the plan.
 * It does not run `terraform plan` or `show`, and does not read a binary plan.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { resolveChant } from "./chant.ts";
import { PLAN_POLICY_CHANT_FLOOR } from "./chant-floors.ts";
import { meetsFloor } from "./floor.ts";
import { redactText, sensitiveTexts } from "./plan-redact.ts";
import { rootTransport, workspaceReader, WorkspaceReadError, type ChantTransport, type PlanPolicyFinding } from "./workspace-reader.ts";

/** The largest plan file behold reads: 64 MiB. */
export const PLAN_FILE_CAP = 64 * 1024 * 1024;

/** The policy path when none is named: the directory chant's guide uses. */
export const DEFAULT_POLICY_PATH = "policy";

/** The mask terragucci writes in the plans it stores beside a report. A plan holding it was redacted before behold saw it. */
const TERRAGUCCI_REDACTED = "(sensitive, redacted by terragucci)";

export interface PolicyCheckRefusal {
  error: string;
  code: "plan-outside" | "policy-outside" | "plan-missing" | "plan-too-large" | "plan-unreadable" | "policy-missing" | "chant-too-old" | "chant-missing" | "plan-policy-failed" | "plan-policy-unreadable";
  remedy: string;
}

export interface PolicyCheckAsk {
  /** The plan file, relative to the project. */
  plan?: string;
  /** The policy file or directory, relative to the project. Defaults to `policy`. */
  policy?: string;
}

/** What one check found. Every text in it has the plan's sensitive values replaced. */
export interface PolicyCheckResult {
  /** The plan and policy paths as given, relative to the project. */
  plan: string;
  policy: string;
  /** When the check ran, ISO 8601. */
  checkedAt: string;
  denials: PlanPolicyFinding[];
  warnings: PlanPolicyFinding[];
  /**
   * behold#1311: the managed resources the plan's configuration declares, as unkeyed addresses with module calls
   * (`module.app.aws_eip.pool`), sorted. The page places the findings on the one root that draws them all. Addresses
   * only, no values.
   */
  declared: string[];
}

export type PolicyCheckAnswer = { ok: true; result: PolicyCheckResult } | { ok: false; refusal: PolicyCheckRefusal };

export interface PolicyCheckDeps {
  /** The project's chant version, as `resolveChant` finds it. */
  chantVersion?: () => string | undefined;
  /** How chant is run. Defaults to the project's own chant from the project root. */
  transport?: ChantTransport;
  now?: () => Date;
}

const refuse = (code: PolicyCheckRefusal["code"], error: string, remedy: string): PolicyCheckAnswer => ({ ok: false, refusal: { error, code, remedy } });

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** Where `rel` is inside `root` once links are followed, or why it is not. `missing` when nothing is there. */
function placeOf(root: string, rel: string): { at: string } | { outside: true } | { missing: true } {
  const lexical = resolve(root, rel);
  if (!existsSync(lexical)) return inside(root, lexical) ? { missing: true } : { outside: true };
  const real = realpathSync(lexical);
  return inside(root, real) ? { at: real } : { outside: true };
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

/** Run the policy check over the plan file and the policy path the person named in `projectDir`. */
export async function checkPlanPolicy(projectDir: string, ask: PolicyCheckAsk, deps: PolicyCheckDeps = {}): Promise<PolicyCheckAnswer> {
  const root = realpathSync(projectDir);
  const planRel = (ask.plan ?? "").trim();
  const policyRel = (ask.policy ?? "").trim() || DEFAULT_POLICY_PATH;
  const saveIt = "Save the plan inside the project with `terraform show -json p > plans/dev.json` (or `tofu show -json`), and name that path.";

  if (!planRel) return refuse("plan-missing", "No plan file was named.", saveIt);
  const plan = placeOf(root, planRel);
  if ("outside" in plan) return refuse("plan-outside", `${planRel} is not inside the project.`, saveIt);
  if ("missing" in plan) return refuse("plan-missing", `${planRel} does not exist.`, saveIt);
  const policy = placeOf(root, policyRel);
  if ("outside" in policy) return refuse("policy-outside", `${policyRel} is not inside the project.`, "Name a policy file or directory inside the project.");
  if ("missing" in policy) return refuse("policy-missing", `${policyRel} does not exist.`, "Name a policy file or directory inside the project. The default is policy.");

  const stat = statSync(plan.at);
  if (!stat.isFile()) return refuse("plan-unreadable", `${planRel} is not a file.`, saveIt);
  if (stat.size > PLAN_FILE_CAP) return refuse("plan-too-large", `${planRel} is over 64 MiB.`, "Check a smaller plan, such as one root's.");

  const text = readFileSync(plan.at, "utf8");
  const unreadable = (why: string): PolicyCheckAnswer => refuse("plan-unreadable", `${planRel} ${why}.`, saveIt);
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

  const version = (deps.chantVersion ?? (() => resolveChant(root).version))();
  if (!version || !meetsFloor(version, PLAN_POLICY_CHANT_FLOOR)) {
    return refuse("chant-too-old", `A policy check over a saved plan needs chant ${PLAN_POLICY_CHANT_FLOOR} or newer. This project has chant ${version ?? "(unknown version)"}.`, `Install @intentius/chant ${PLAN_POLICY_CHANT_FLOOR} or newer in the project.`);
  }

  const texts = sensitiveTexts(doc);
  const reader = workspaceReader(deps.transport ?? rootTransport(root));
  let verdict;
  try {
    verdict = await reader.readPlanPolicy(policy.at, text, texts);
  } catch (e) {
    if (e instanceof WorkspaceReadError) return { ok: false, refusal: e.refusal as PolicyCheckRefusal };
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") return refuse("chant-missing", "chant could not be started.", `Install @intentius/chant ${PLAN_POLICY_CHANT_FLOOR} or newer in the project.`);
    throw e;
  }
  const clean = (f: PlanPolicyFinding): PlanPolicyFinding => ({ rule: redactText(f.rule, texts), resource: redactText(f.resource, texts), message: redactText(f.message, texts) });
  return {
    ok: true,
    result: {
      plan: planRel,
      policy: policyRel,
      checkedAt: (deps.now ?? (() => new Date()))().toISOString(),
      denials: verdict.denials.map(clean),
      warnings: verdict.warnings.map(clean),
      declared: declaredResources(doc).map((a) => redactText(a, texts)),
    },
  };
}
