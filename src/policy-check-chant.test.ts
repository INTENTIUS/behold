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
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPlanPolicy } from "./policy-check.ts";
import { POLICY_GOLDEN, policyGoldenOf, readPolicyGolden } from "../scripts/folder-page/golden.ts";
import { fromLocalCheck } from "./policy-view.ts";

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

const TEMPS: string[] = [];

/**
 * behold#1328: a bare folder in the system temp directory: `main.tf`, the fixture's plan and a policy that imports the
 * terraform lexicon's `plan-policy`. No `node_modules` sits at or above it, so only chant's `--resolve-from` can find the lexicon.
 */
function bareFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-policy-bare-"));
  TEMPS.push(dir);
  cpSync(join(FIXTURE, "main.tf"), join(dir, "main.tf"));
  cpSync(join(FIXTURE, "plans"), join(dir, "plans"), { recursive: true });
  mkdirSync(join(dir, "policy"));
  writeFileSync(
    join(dir, "policy", "x.ts"),
    [
      'import { deny, policy } from "@intentius/chant-lexicon-terraform/plan-policy";',
      'export default policy("x", (plan) => plan.resources("local_sensitive_file").map((r) => deny(`${r.address} is written`, r.address)));',
      "",
    ].join("\n"),
  );
  return dir;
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

  it("gives the folder page's Policy tab golden for src/__fixtures__/folder-policy (behold#1323)", async () => {
    const before = tree(POLICY_GOLDEN.dir);
    const answer = await checkPlanPolicy(POLICY_GOLDEN.dir, { plan: POLICY_GOLDEN.plan, policy: POLICY_GOLDEN.policy });
    expect(answer.ok ? undefined : answer.refusal).toBeUndefined();
    if (!answer.ok) return;
    expect(policyGoldenOf(POLICY_GOLDEN.plan, POLICY_GOLDEN.policy, fromLocalCheck(answer.result))).toEqual(readPolicyGolden());
    expect(JSON.stringify(answer)).not.toContain("behold-folder-policy-sentinel-5e1c");
    expect(tree(POLICY_GOLDEN.dir)).toEqual(before);
  }, 120_000);

  it("gives exit 1 as plan-policy-failed when the policy directory is not there for chant", async () => {
    // The guard refuses a missing path before chant runs, so chant is handed an empty directory of policies instead.
    const answer = await checkPlanPolicy(FIXTURE, { plan: "plans/dev.json", policy: "plans" });
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal.code).toBe("plan-policy-failed");
    expect(answer.refusal.error.startsWith("chant plan policy could not run the policies.")).toBe(true);
  }, 120_000);

  it("checks a bare folder with behold's own install, and leaves the folder as it was (behold#1328)", async () => {
    const dir = bareFolder();
    const before = tree(dir);
    const answer = await checkPlanPolicy(dir, { plan: "plans/dev.json", policy: "policy" });
    expect(answer.ok ? undefined : answer.refusal).toBeUndefined();
    if (!answer.ok) return;
    expect(answer.result.denials.map((d) => d.resource)).toEqual(["local_sensitive_file.db"]);
    expect(tree(dir)).toEqual(before);
  }, 120_000);

  it("uses the project's own copy of a package when it has one (behold#1328)", async () => {
    const dir = bareFolder();
    const pkg = join(dir, "node_modules", "@intentius", "chant-lexicon-terraform");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@intentius/chant-lexicon-terraform", version: "0.0.0", type: "module", exports: { "./plan-policy": "./plan-policy.js" } }));
    writeFileSync(join(pkg, "plan-policy.js"), 'throw new Error("the project\'s own copy ran");\n');
    const answer = await checkPlanPolicy(dir, { plan: "plans/dev.json", policy: "policy" });
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal.code).toBe("plan-policy-failed");
    expect(answer.refusal.error).toContain("the project's own copy ran");
  }, 120_000);
});
