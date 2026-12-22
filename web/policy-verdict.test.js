// behold#1308: one renderer for every policy verdict.
import { describe, expect, it } from "vitest";
import { blockTitle, cutMessage, decodeRule, policyBlock, sourceLine, waveDenialRows, withLedgerDenial, WARNINGS_HEADING } from "./policy-verdict.js";
import { fromLocalCheck, fromReportRoot } from "../src/policy-view.ts";

const NOW = new Date("2026-12-18T14:00:00Z");
const run = (over = {}) => ({ project: "forge.example/demo", commit: "1a2b3c4d5e6f7a8b9c0d", stage: "tf-apply", wave: 2, finished: "2026-12-18T11:00:00.000Z", ...over });
const KEY = "p/2026/12/1a2b/tf-apply-wave-2/report.html";

/** A report root's view: `policy` is roots[].policy, `engine` the run's. */
const fromReport = (policy, engine = "conftest", over = {}) => fromReportRoot({ path: "envs/prod/vpc", status: "failed", changes: [], policy }, { run: run(over), ...(engine ? { policy: { engine, denied: [], warnings: 0 } } : {}) }, KEY);

describe("the override lines, word for word (answer 3)", () => {
  it("engine chant, hard-mandatory", () => {
    const b = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["r"], hard_mandatory: ["r"] }, "chant"), NOW);
    expect(b.overrideLine).toBe("No override: every denial from engine chant is hard-mandatory, since its verdict carries no enforcement level. Change the plan or the policy, then plan again.");
    expect(b.title).toBe("envs/prod/vpc: denied by policy, cannot be overridden");
    expect(b.tone).toBe("failed");
    expect(b.command).toBeUndefined();
  });

  it("engine choudoufu names choudoufu in place of chant", () => {
    const b = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["r"], hard_mandatory: ["r"] }, "choudoufu"), NOW);
    expect(b.overrideLine).toBe("No override: every denial from engine choudoufu is hard-mandatory, since its verdict carries no enforcement level. Change the plan or the policy, then plan again.");
  });

  it("a Rego engine with one hard-mandatory rule, and with two", () => {
    const one = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["no-public-subnets"], hard_mandatory: ["no-public-subnets"] }, "opa"), NOW);
    expect(one.overrideLine).toBe("No override: no-public-subnets is hard-mandatory. Change the plan or the policy, then plan again.");
    expect(one.title).toBe("envs/prod/vpc: denied by policy, cannot be overridden");
    const two = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["a", "b"], hard_mandatory: ["a", "b"] }, "conftest"), NOW);
    expect(two.overrideLine).toBe("No override: a, b are hard-mandatory. Change the plan or the policy, then plan again.");
  });

  it("refused for policy, with no hard rule and no ledger line", () => {
    const b = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["r"] }, "conftest"), NOW);
    expect(b.overrideLine).toBe("No override is recorded for this denial, and the report does not say who may write one. Change the plan or the policy, then plan again.");
    expect(b.title).toBe("envs/prod/vpc: denied by policy");
    expect(b.tone).toBe("failed");
    expect(b.command).toBeUndefined();
  });

  it("checked by behold", () => {
    const view = fromLocalCheck({ plan: "plans/dev.json", policy: "policy", checkedAt: "2026-12-18T14:02:00.000Z", denials: [{ rule: "r", resource: "a.b", message: "no" }], warnings: [] });
    const b = policyBlock(view, NOW);
    expect(b.overrideLine).toBe("Checked by behold, not by a pipeline: nothing records this denial, so there is nothing to override.");
    expect(b.title).toBe("plans/dev.json: denied by policy");
    expect(b.tone).toBe("failed");
    expect(b.command).toBeUndefined();
    expect(b.source).toBe("checked by behold at 14:02 UTC over plans/dev.json with the policies in policy/");
    expect(b.footnote).toBe("Values the plan marks sensitive are replaced. A value a policy derived from one, such as a substring or a hash, is shown as the policy wrote it.");
  });

  it("a ledger line with the same rules gives the command; one with other rules, or a hard denial, does not", () => {
    const view = fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["r"] }, "conftest");
    const cmd = 'npx terragucci override envs/prod/vpc --rule r --reason "<why>"';
    const can = policyBlock(withLedgerDenial(view, { member: "envs/prod/vpc", rules: ["r"], command: cmd }), NOW);
    expect(can.command).toBe(cmd);
    expect(withLedgerDenial(view, { member: "envs/prod/vpc", rules: ["r", "s"], command: cmd })).toBe(view);
    expect(withLedgerDenial(view, { member: "envs/dev/vpc", rules: ["r"], command: cmd })).toBe(view);
    const hard = fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["r"], hard_mandatory: ["r"] }, "chant");
    expect(withLedgerDenial(hard, { member: "envs/prod/vpc", rules: ["r"], command: cmd })).toBe(hard);
  });
});

describe("policyBlock", () => {
  it("keeps warnings apart from denials, under their own heading, in a block that says the counts once", () => {
    const b = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: ["c.d: careful", "e.f: careful too"], rules: ["r"] }), NOW);
    expect(b.denials).toEqual([{ rule: "r", resource: "a.b", message: "no" }]);
    expect(b.warnings).toEqual([{ resource: "c.d", message: "careful" }, { resource: "e.f", message: "careful too" }]);
    expect(b.warningsHeading).toBe(WARNINGS_HEADING);
    expect(WARNINGS_HEADING).toBe("Warnings (these do not refuse the plan)");
    expect(b.header).toBe("envs/prod/vpc · engine conftest · 1 denial · 2 warnings");
    expect(b).toMatchObject({ status: "denied", root: "envs/prod/vpc", engine: "conftest", counts: { denials: 1, warnings: 2 } });
    expect(b.source).toBe("from the tf-apply report of wave 2 at commit 1a2b3c4d5e6f, 3h ago");
  });

  it("cuts a message at 2,000 characters and says how many were left out", () => {
    const long = "x".repeat(2500);
    const b = policyBlock(fromReport({ result: "denied", denials: [`a.b: ${long}`], warnings: [], rules: ["r"] }), NOW);
    expect(b.denials[0].message).toBe(`${"x".repeat(2000)}… (500 more characters)`);
    expect(cutMessage("short")).toBe("short");
  });

  it("shows a plan engine's rule id decoded, with the id as recorded in the tooltip", () => {
    const id = "f.policy.hcl:%20resource_policy%20%22t%22%20%22l%22";
    const b = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: [id], hard_mandatory: [id] }, "choudoufu"), NOW);
    expect(b.denials[0]).toEqual({ rule: 'f.policy.hcl: resource_policy "t" "l"', ruleTitle: id, resource: "a.b", message: "no" });
    expect(decodeRule("plain-rule")).toEqual({ text: "plain-rule", title: "plain-rule" });
    expect(decodeRule("bad%zz")).toEqual({ text: "bad%zz", title: "bad%zz" });
  });

  it("leaves out a rule or a resource the source does not give, and lists the rules it cannot pair", () => {
    const b = policyBlock(fromReport({ result: "denied", denials: ["no resource named here", "a.b: no"], warnings: [], rules: ["r", "s"] }), NOW);
    expect(b.denials).toEqual([{ message: "no resource named here" }, { resource: "a.b", message: "no" }]);
    expect(b.rules.map((r) => r.text)).toEqual(["r", "s"]);
    expect(b.rulesLine).toBe("The report does not say which rule gave which message.");
  });

  it("says engine not recorded when the source does not name one", () => {
    const b = policyBlock(fromReport({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["r"] }, null), NOW);
    expect(b.header).toBe("envs/prod/vpc · engine not recorded · 1 denial · 0 warnings");
    expect(b.engine).toBeNull();
  });

  it("gives a root that passed with warnings its own block, in the neutral tone, with no override line", () => {
    const view = fromReport({ result: "passed", denials: [], warnings: ["c.d: careful", "e.f: careful"] });
    const b = policyBlock(view, NOW);
    expect(b.title).toBe("envs/prod/vpc: passed, 2 warnings");
    expect(blockTitle(view)).toBe(b.title);
    expect(b.tone).toBe("neutral");
    expect(b.status).toBe("passed");
    expect(b.overrideLine).toBeNull();
    expect(b.denials).toEqual([]);
  });

  it("names a single policy file in a local check's source line", () => {
    expect(sourceLine({ kind: "local", plan: "p.json", policy: "policy/x.ts", checkedAt: "2026-12-18T09:05:00Z" })).toBe("checked by behold at 09:05 UTC over p.json with the policy in policy/x.ts");
    expect(sourceLine({ kind: "local", plan: "p.json", policy: "aws, azure, gcp, checkov", checkedAt: "2026-12-18T09:05:00Z" })).toBe("checked by behold at 09:05 UTC over p.json with the ready-made sets aws, azure, gcp, checkov");
  });
});

describe("waveDenialRows", () => {
  it("shows at most three messages, then and N more on the root, and only the count of warnings", () => {
    const view = fromReport({ result: "denied", denials: ["a: 1", "b: 2", "c: 3", "d: 4", "e: 5"], warnings: ["w: secret-ish text"], rules: ["r"] });
    const w = waveDenialRows(view);
    expect(w.rows.map((r) => r.message)).toEqual(["1", "2", "3"]);
    expect(w.more).toEqual({ text: "and 2 more on the root", root: "envs/prod/vpc" });
    expect(w.warnings).toBe("1 warning on envs/prod/vpc");
    expect(JSON.stringify(w)).not.toContain("secret-ish");
    expect(waveDenialRows(view, 5).more).toBeNull();
  });
});
