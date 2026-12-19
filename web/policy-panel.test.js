// behold#1308: the Policy tab's views and the Check query. The DOM is app.js's; these are the pure parts.
import { describe, expect, it } from "vitest";
import { blockId, checkUrl, ledgerDenials, policyViews } from "./policy-panel.js";
import { fromLocalCheck, fromReportRoot } from "../src/policy-view.ts";

const run = { project: "p", commit: "c".repeat(40), stage: "tf-apply", wave: 1, finished: "2026-12-18T11:00:00.000Z" };
const view = (policy, engine = "conftest") => fromReportRoot({ path: "envs/prod/vpc", status: "failed", changes: [], policy }, { run, policy: { engine, denied: [], warnings: 0 } }, "k/report.html");
const lane = (denials) => ({ found: true, gates: [{ wave: 1, state: "refused-by-policy", denials }] });
const CMD = 'npx terragucci override envs/prod/vpc --rule s3.public --reason "<why>"';

describe("policyViews", () => {
  it("draws the checks first, then each root's newest verdict from the reports", () => {
    const check = fromLocalCheck({ plan: "plans/dev.json", policy: "policy", checkedAt: "2026-12-18T14:02:00.000Z", denials: [], warnings: [] });
    const reported = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"] });
    expect(policyViews({ policies: [reported] }, null, [check]).map((v) => v.root)).toEqual(["plans/dev.json", "envs/prod/vpc"]);
    expect(policyViews({ error: "unread" }, null, [check])).toEqual([check]);
  });

  it("gives an overridable denial the ledger line's command when it names the root and the rules", () => {
    const reported = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"] });
    const [v] = policyViews({ policies: [reported] }, lane([{ member: "envs/prod/vpc", rules: ["s3.public"], command: CMD }]));
    expect(v.override).toMatchObject({ state: "can", command: CMD });
  });

  it("gives a hard-mandatory denial no command, whatever the ledger holds", () => {
    const hard = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"], hard_mandatory: ["s3.public"] }, "chant");
    const [v] = policyViews({ policies: [hard] }, lane([{ member: "envs/prod/vpc", rules: ["s3.public"], command: CMD }]));
    expect(v.override.state).toBe("cannot");
    expect(v.override.command).toBeUndefined();
  });

  it("reads no ledger from a lane that was not found", () => {
    expect(ledgerDenials({ found: false, gates: [{ denials: [{ member: "x" }] }] })).toEqual([]);
    expect(ledgerDenials(null)).toEqual([]);
  });
});

describe("checkUrl and blockId", () => {
  it("sends the plan and the policy path as query values", () => {
    expect(checkUrl(" plans/dev.json ", "policy")).toBe("/api/policy/check?plan=plans%2Fdev.json&policy=policy");
    expect(checkUrl("p.json", "")).toBe("/api/policy/check?plan=p.json");
  });

  it("makes an anchor id from a root path", () => {
    expect(blockId("envs/prod/vpc")).toBe("policy-root-envs_prod_vpc");
  });
});
