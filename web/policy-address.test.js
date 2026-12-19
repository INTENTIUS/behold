// behold#1313: the checks in the page's address, and running a check again when its inputs change.
import { describe, expect, it } from "vitest";
import { CHECKS_MAX, checkKey, checksOf, createRechecker, inputPaths, readCheckQuery, refusedView, touchedChecks, writeCheckQuery } from "./policy-address.js";
import { fromLocalCheck } from "../src/policy-view.ts";
import { policyMarks } from "./policy-marks.js";

const local = (plan, policy = "policy", denials = []) => fromLocalCheck({ plan, policy, checkedAt: "2026-12-18T14:02:00.000Z", denials, warnings: [], declared: [] });

describe("the address", () => {
  it("round-trips the checks shown, by path only, keeping the view's own keys", () => {
    const views = [local("plan-0644.json"), local("plans/dev.json", "policy/strict.ts")];
    const search = writeCheckQuery("?zoom=resources&env=prod", checksOf(views));
    expect(search).toBe("?zoom=resources&env=prod&check=plan-0644.json&check=plans%2Fdev.json%7Cpolicy%2Fstrict.ts");
    expect(readCheckQuery(search)).toEqual([
      { plan: "plan-0644.json", policy: "policy" },
      { plan: "plans/dev.json", policy: "policy/strict.ts" },
    ]);
    expect(new URLSearchParams(writeCheckQuery(search, [])).has("check")).toBe(false);
    expect(writeCheckQuery(search, [])).toBe("?zoom=resources&env=prod");
  });

  it("carries nothing of a verdict: a report's block, findings and messages stay out", () => {
    const denied = local("p.json", "policy", [{ rule: "r", resource: "a.b", message: "secret-ish message" }]);
    const reported = { ...denied, root: "envs/prod", source: { kind: "report", report: "k" } };
    const search = writeCheckQuery("", checksOf([denied, reported]));
    expect(search).toBe("?check=p.json");
  });

  it("drops what is not a plain path pair, and reads at most CHECKS_MAX, each once", () => {
    const q = new URLSearchParams();
    for (const v of ["", "|policy", "a.json|b|c", "x\u0001.json", "y".repeat(600), "ok.json", "ok.json|policy", " spaced.json | pol "]) q.append("check", v);
    expect(readCheckQuery(`?${q}`)).toEqual([
      { plan: "ok.json", policy: "policy" },
      { plan: "spaced.json", policy: "pol" },
    ]);
    const many = new URLSearchParams();
    for (let i = 0; i < 9; i++) many.append("check", `p${i}.json`);
    expect(readCheckQuery(`?${many}`)).toHaveLength(CHECKS_MAX);
    expect(writeCheckQuery("", [{ plan: "a|b.json", policy: "policy" }])).toBe("");
  });
});

describe("rechecking", () => {
  it("finds the checks a policy-input event's paths touch, by plan file or policy path", () => {
    const views = [local("a.json"), local("b.json", "policy/b.ts")];
    expect(touchedChecks(views, inputPaths(JSON.stringify({ paths: ["a.json"] })))).toEqual([{ plan: "a.json", policy: "policy" }]);
    expect(touchedChecks(views, ["policy/b.ts"])).toEqual([{ plan: "b.json", policy: "policy/b.ts" }]);
    expect(touchedChecks(views, ["policy"])).toEqual([{ plan: "a.json", policy: "policy" }]);
    expect(inputPaths("not json")).toEqual([]);
    expect(inputPaths(JSON.stringify({ paths: [1, "x"] }))).toEqual(["x"]);
  });

  it("debounces requests and runs one check at a time, once more after a request made while it ran", async () => {
    const timers = [];
    const setTimer = (fn) => (timers.push(fn), timers.length);
    const clearTimer = (id) => (timers[id - 1] = null);
    const flush = () => timers.splice(0).forEach((fn) => fn && fn());
    const runs = [];
    let release;
    const r = createRechecker({ run: (key) => (runs.push(key), new Promise((res) => (release = res))), setTimer, clearTimer });
    const k = checkKey("a.json", "policy");
    r.request(k);
    r.request(k);
    r.request(k);
    flush();
    expect(runs).toEqual([k]);
    expect(r.running(k)).toBe(true);
    r.request(k);
    r.request(k);
    flush(); // a request while it runs waits for it
    expect(runs).toEqual([k]);
    release();
    await new Promise((res) => setTimeout(res, 0));
    expect(runs).toEqual([k, k]);
    release();
    await new Promise((res) => setTimeout(res, 0));
    expect(runs).toEqual([k, k]);
    expect(r.running(k)).toBe(false);
  });

  it("forgets a cleared check's pending run", () => {
    const timers = [];
    const runs = [];
    const r = createRechecker({ run: (k) => runs.push(k), setTimer: (fn) => (timers.push(fn), timers.length), clearTimer: (id) => (timers[id - 1] = null) });
    r.request("x");
    r.forget("x");
    timers.forEach((fn) => fn && fn());
    expect(runs).toEqual([]);
  });

  it("turns a check that cannot run now into a block that says so and marks nothing", () => {
    const was = local("plan.json", "policy", [{ rule: "r", resource: "a.b", message: "no" }]);
    const v = refusedView(was, { error: "plan.json does not exist.", code: "plan-missing" }, new Date("2026-12-18T15:00:00Z"));
    expect(v).toMatchObject({ root: "plan.json", result: "error", error: "plan.json does not exist.", denials: [], warnings: [] });
    expect(v.source).toMatchObject({ kind: "local", plan: "plan.json", policy: "policy", checkedAt: "2026-12-18T15:00:00.000Z" });
    const nodes = [{ id: "m/r/a.b", attrs: { root: "r" } }];
    expect(policyMarks([was], { nodes, drawn: ["m/r/a.b"] }).nodes).not.toEqual({});
    expect(policyMarks([v], { nodes, drawn: ["m/r/a.b"] }).nodes).toEqual({});
  });
});
