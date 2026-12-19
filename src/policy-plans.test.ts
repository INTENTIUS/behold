// behold#1313: the saved plans the Policy tab offers. Reads heads of files, sends paths and times only.
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findSavedPlans, looksLikePlan, PLAN_HEAD_BYTES, PLAN_SCAN_DEPTH, PLAN_SCAN_MAX } from "./policy-plans.ts";

const made: string[] = [];
afterEach(() => {
  while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "behold-policy-plans-"));
  made.push(d);
  return d;
};
const PLAN = JSON.stringify({ format_version: "1.2", terraform_version: "1.9.0", planned_values: { root_module: {} }, variables: { pw: { value: "hunter2" } } });
const put = (dir: string, rel: string, text: string, at?: number): void => {
  mkdirSync(join(dir, rel, ".."), { recursive: true });
  writeFileSync(join(dir, rel), text);
  if (at) utimesSync(join(dir, rel), at, at);
};

describe("looksLikePlan", () => {
  it("takes an object holding format_version and planned_values, and nothing else", () => {
    expect(looksLikePlan(PLAN)).toBe(true);
    expect(looksLikePlan(`  \n${PLAN}`)).toBe(true);
    expect(looksLikePlan(JSON.stringify({ format_version: "1.0", values: {} }))).toBe(false); // a state
    expect(looksLikePlan(JSON.stringify([{ format_version: 1, planned_values: 2 }]))).toBe(false);
    expect(looksLikePlan('{"name":"x"}')).toBe(false);
  });
});

describe("findSavedPlans", () => {
  it("answers relative paths and times, newest first, and fills policy only when policy/ exists", () => {
    const dir = tmp();
    put(dir, "plans/old.json", PLAN, 1_700_000_000);
    put(dir, "plan-new.json", PLAN, 1_800_000_000);
    put(dir, "package.json", '{"name":"x"}');
    const a = findSavedPlans(dir);
    expect(a.plans).toEqual([
      { path: "plan-new.json", modified: new Date(1_800_000_000_000).toISOString() },
      { path: "plans/old.json", modified: new Date(1_700_000_000_000).toISOString() },
    ]);
    expect(a.policy).toBeNull();
    expect(JSON.stringify(a)).not.toContain("hunter2");
    mkdirSync(join(dir, "policy"));
    expect(findSavedPlans(dir).policy).toBe("policy");
  });

  it("skips node_modules, .terraform, .git, dist and dot directories, links, and directories past the depth cap", () => {
    const dir = tmp();
    for (const d of ["node_modules/x", ".terraform", ".git", "dist", ".cache", "a/b/c/d/e"]) put(dir, `${d}/p.json`, PLAN);
    put(dir, "a/b/c/d/ok.json", PLAN);
    const out = tmp();
    put(out, "outside.json", PLAN);
    symlinkSync(join(out, "outside.json"), join(dir, "link.json"));
    symlinkSync(out, join(dir, "linked-dir"));
    const a = findSavedPlans(dir);
    expect(PLAN_SCAN_DEPTH).toBe(4);
    expect(a.plans.map((p) => p.path)).toEqual(["a/b/c/d/ok.json"]);
    expect(a.capped).toBe(true); // a/b/c/d/e was not entered
  });

  it("reads only a file's head: a plan whose planned_values come after it is not offered", () => {
    const dir = tmp();
    put(dir, "big.json", `{"format_version":"1.2","variables":{"v":{"value":"${"x".repeat(PLAN_HEAD_BYTES)}"}},"planned_values":{}}`);
    expect(findSavedPlans(dir).plans).toEqual([]);
  });

  it("offers at most PLAN_SCAN_MAX plans and says it capped them", () => {
    const dir = tmp();
    for (let i = 0; i < PLAN_SCAN_MAX + 3; i++) put(dir, `p${String(i).padStart(2, "0")}.json`, PLAN, 1_700_000_000 + i);
    const a = findSavedPlans(dir);
    expect(a.plans).toHaveLength(PLAN_SCAN_MAX);
    expect(a.plans[0]!.path).toBe(`p${PLAN_SCAN_MAX + 2}.json`);
    expect(a.capped).toBe(true);
  });

  it("writes nothing", () => {
    const dir = tmp();
    put(dir, "p.json", PLAN);
    const before = readdirSync(dir).map((f) => [f, statSync(join(dir, f)).mtimeMs]);
    findSavedPlans(dir);
    expect(readdirSync(dir).map((f) => [f, statSync(join(dir, f)).mtimeMs])).toEqual(before);
  });
});
