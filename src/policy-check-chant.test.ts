// behold#1308: the policy check through a real chant.
//
// Runs only when BEHOLD_TEST_CHANT_BIN names a chant 0.124.129 or newer (an
// installed @intentius/chant's node_modules/.bin/chant). The project is
// src/__fixtures__/plan-policy: a real `tofu show -json` plan with a sensitive
// `password`, and a policy that quotes it. The policy imports
// @intentius/chant/plan-policy, which resolves to behold's own chant from
// there, so the project is read in place, and the test says its files did not
// change.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { checkPlanPolicy } from "./policy-check.ts";

const CHANT = process.env.BEHOLD_TEST_CHANT_BIN;
const FIXTURE = join(import.meta.dirname, "__fixtures__", "plan-policy");
const SECRET = "hunter2-s3cr3t";

function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p.slice(dir.length)] = createHash("sha256").update(readFileSync(p)).digest("hex");
    }
  };
  walk(dir);
  return out;
}

let saved: string | undefined;
beforeAll(() => {
  saved = process.env.BEHOLD_CHANT_BIN;
  // The link node_modules/.bin/chant is followed, so the version is read from the package the bin sits in.
  if (CHANT && existsSync(CHANT)) process.env.BEHOLD_CHANT_BIN = realpathSync(CHANT);
});
afterAll(() => {
  if (saved === undefined) delete process.env.BEHOLD_CHANT_BIN;
  else process.env.BEHOLD_CHANT_BIN = saved;
});

describe.skipIf(!CHANT || !existsSync(CHANT))("the policy check, through chant plan policy (behold#1308)", () => {
  it("shows (sensitive value) where the policy quoted the password", async () => {
    const before = tree(FIXTURE);
    const answer = await checkPlanPolicy(FIXTURE, { plan: "plans/dev.json", policy: "policy" });
    expect(answer.ok ? undefined : answer.refusal).toBeUndefined();
    if (!answer.ok) return;
    expect(answer.result.denials).toEqual([{ rule: "no-plain-password", resource: "local_sensitive_file.db", message: "local_sensitive_file.db writes (sensitive value)" }]);
    expect(answer.result.warnings).toEqual([{ rule: "file-mode", resource: "local_file.readme", message: "local_file.readme is world-readable" }]);
    expect(JSON.stringify(answer)).not.toContain(SECRET);
    expect(tree(FIXTURE)).toEqual(before);
  }, 120_000);

  it("gives exit 1 as plan-policy-failed when the policy directory is not there for chant", async () => {
    // The guard refuses a missing path before chant runs, so chant is handed an empty directory of policies instead.
    const answer = await checkPlanPolicy(FIXTURE, { plan: "plans/dev.json", policy: "plans" });
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal.code).toBe("plan-policy-failed");
    expect(answer.refusal.error.startsWith("chant plan policy could not run the policies.")).toBe(true);
  }, 120_000);
});
