/**
 * The policy checks a serve has run, for the graph pane's rows
 * (./finding-rows.ts). `GET /api/policy/check` records each verdict here, in
 * memory only.
 *
 * One verdict is held per plan and policy: the last one. Running the check
 * again replaces it (the page does so itself when the plan or the policy
 * changes on disk), a check that is refused drops it, because its verdict no
 * longer stands, and a switch of the served project drops them all. At most
 * {@link POLICY_WATCH_MAX} are held, as many as are watched; the oldest goes.
 */
import { isAbsolute, relative, sep } from "node:path";
import { DEFAULT_POLICY_PATH } from "../policy-plan.ts";
import type { PolicyCheckResult } from "../policy-check.ts";
import { POLICY_WATCH_MAX } from "../policy-watch.ts";

export interface HeldChecks {
  /** Changes whenever `results` does. */
  revision: number;
  /** Oldest first. */
  results: readonly PolicyCheckResult[];
}

const NONE: HeldChecks = { revision: 0, results: [] };

export class PolicyChecks {
  private dir?: string;
  private revision = 0;
  private results = new Map<string, PolicyCheckResult>();

  constructor(private readonly max: number = POLICY_WATCH_MAX) {}

  /** A path as a check was asked it, relative to the project. */
  private static rel(dir: string, path: string): string {
    const p = path.trim();
    return (isAbsolute(p) ? relative(dir, p).split(sep).join("/") : p).replace(/^(\.\/+)+/, "");
  }

  private static key(dir: string, plan: string, policy: string): string {
    return `${PolicyChecks.rel(dir, plan)}\u0000${PolicyChecks.rel(dir, policy) || DEFAULT_POLICY_PATH}`;
  }

  /** Hold a check's verdict over the project at `dir`, in place of an earlier one of the same plan and policy. */
  record(dir: string, result: PolicyCheckResult): void {
    if (this.dir !== dir) this.results.clear();
    this.dir = dir;
    const key = PolicyChecks.key(dir, result.plan, result.policy);
    this.results.delete(key);
    this.results.set(key, { ...result, plan: PolicyChecks.rel(dir, result.plan), policy: PolicyChecks.rel(dir, result.policy) });
    while (this.results.size > this.max) this.results.delete(this.results.keys().next().value!);
    this.revision++;
  }

  /** The check was asked again and refused: what it said before no longer stands. */
  drop(dir: string, plan: string, policy: string): void {
    if (this.dir === dir && this.results.delete(PolicyChecks.key(dir, plan, policy))) this.revision++;
  }

  /** The verdicts held for the project at `dir`. */
  for(dir: string): HeldChecks {
    return this.dir === dir && this.results.size ? { revision: this.revision, results: [...this.results.values()] } : NONE;
  }
}
