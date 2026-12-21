/// <reference lib="dom" />
/**
 * behold#1323: policy-sets.js, the folder page's policy worker. The page starts it
 * at its first check (src/folder-page/policy.ts) and posts each check:
 * `{id, plan: File, planRel, files}`. The worker refuses a plan over the cap
 * before reading it, reads it with `File.text()`, runs the ready-made sets
 * (src/folder-page/policy-run.ts) and answers `{id, answer}` with every
 * sensitive value already replaced. It sends nothing anywhere else and
 * keeps nothing between checks.
 */
import { PLAN_FILE_CAP, planTooLarge } from "../policy-plan.ts";
import type { ReadyMadeFile } from "./policy-files.ts";
import { runReadyMade, type ReadyMadeAnswer } from "./policy-run.ts";

interface Ask {
  id: number;
  plan: File;
  planRel: string;
  files: ReadyMadeFile[];
}

/** The worker's global, typed with the page's lib: the two parts this file uses. */
const scope = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage(data: unknown): void };

scope.onmessage = async (e: MessageEvent<Ask>) => {
  const { id, plan, planRel, files } = e.data;
  let answer: ReadyMadeAnswer;
  try {
    answer = plan.size > PLAN_FILE_CAP ? { ok: false, refusal: planTooLarge(planRel) } : await runReadyMade(planRel, await plan.text(), files);
  } catch (err) {
    answer = { ok: false, refusal: { error: `${planRel} could not be read: ${err instanceof Error ? err.message : String(err)}.`, code: "plan-unreadable", remedy: "Pick the folder again." } };
  }
  scope.postMessage({ id, answer });
};
