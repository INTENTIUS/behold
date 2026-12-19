// behold#1308: the sensitive values of a plan, as text a policy's message can quote.
import { describe, expect, it } from "vitest";
import { redactPlanJson, redactText, sensitiveTexts } from "./plan-redact.ts";
import { redactPlanJson as fromColdStart } from "./cold-start-run.ts";

const M = "(sensitive value)";

describe("sensitiveTexts: one test per source the plan marks", () => {
  it("before_sensitive in resource_changes", () => {
    const plan = { resource_changes: [{ address: "a.b", change: { before: { pw: "before-secret" }, after: { pw: null }, before_sensitive: { pw: true }, after_sensitive: {} } }] };
    expect(sensitiveTexts(plan)).toContain("before-secret");
  });

  it("after_sensitive in resource_changes", () => {
    const plan = { resource_changes: [{ address: "a.b", change: { before: null, after: { pw: "after-secret", name: "plain" }, after_sensitive: { pw: true } } }] };
    expect(sensitiveTexts(plan)).toEqual(["after-secret"]);
  });

  it("before_sensitive and after_sensitive in resource_drift", () => {
    const plan = { resource_drift: [{ address: "a.b", change: { before: { pw: "drift-before" }, after: { pw: "drift-after" }, before_sensitive: { pw: true }, after_sensitive: { pw: true } } }] };
    expect(sensitiveTexts(plan).sort()).toEqual(["drift-after", "drift-before"]);
  });

  it("before_sensitive and after_sensitive in output_changes", () => {
    const plan = { output_changes: { conn: { actions: ["update"], before: "out-before", after: "out-after", before_sensitive: true, after_sensitive: true }, open: { actions: ["create"], before: null, after: "out-open", before_sensitive: false, after_sensitive: false } } };
    expect(sensitiveTexts(plan).sort()).toEqual(["out-after", "out-before"]);
  });

  it("sensitive_values in planned_values, child modules included", () => {
    const plan = { planned_values: { root_module: { resources: [{ address: "a.b", values: { pw: "planned-secret", n: "x" }, sensitive_values: { pw: true } }], child_modules: [{ resources: [{ address: "module.m.a.c", values: { key: "child-secret" }, sensitive_values: { key: true } }] }] } } };
    expect(sensitiveTexts(plan).sort()).toEqual(["child-secret", "planned-secret"]);
  });

  it("sensitive_values in prior_state", () => {
    const plan = { prior_state: { values: { root_module: { resources: [{ address: "a.b", values: { pw: "prior-secret" }, sensitive_values: { pw: true } }] } } } };
    expect(sensitiveTexts(plan)).toEqual(["prior-secret"]);
  });

  it("sensitive outputs, in planned values and in the prior state", () => {
    const plan = {
      planned_values: { outputs: { token: { sensitive: true, value: "planned-output" }, open: { sensitive: false, value: "plain-output" } } },
      prior_state: { values: { outputs: { token: { sensitive: true, value: "prior-output" } } } },
    };
    expect(sensitiveTexts(plan).sort()).toEqual(["planned-output", "prior-output"]);
  });

  it("variables declared sensitive in configuration", () => {
    const plan = {
      variables: { password: { value: "hunter2-s3cr3t" }, env: { value: "prod" } },
      configuration: { root_module: { variables: { password: { sensitive: true }, env: {} } } },
    };
    expect(sensitiveTexts(plan)).toEqual(["hunter2-s3cr3t"]);
  });
});

describe("sensitiveTexts: the forms a value takes", () => {
  it("adds a string's JSON-escaped form, so a secret inside quoted JSON is found", () => {
    const secret = 'pa"ss\\word\n';
    const plan = { resource_changes: [{ change: { after: { pw: secret }, after_sensitive: { pw: true } } }] };
    const texts = sensitiveTexts(plan);
    expect(texts).toContain(secret);
    expect(texts).toContain('pa\\"ss\\\\word\\n');
    const message = `bad value: ${JSON.stringify({ pw: secret })}`;
    expect(redactText(message, texts)).toBe(`bad value: {"pw":"${M}"}`);
  });

  it("orders the texts longest first, and the replacement takes the longest match", () => {
    const plan = {
      variables: { short: { value: "abc" }, long: { value: "abcdef" } },
      configuration: { root_module: { variables: { short: { sensitive: true }, long: { sensitive: true } } } },
    };
    const texts = sensitiveTexts(plan);
    expect(texts).toEqual(["abcdef", "abc"]);
    expect(redactText("x abcdef y abc z", texts)).toBe(`x ${M} y ${M} z`);
    // The order handed in does not matter.
    expect(redactText("x abcdef y", ["abc", "abcdef"])).toBe(`x ${M} y`);
  });

  it("collects a number as its text", () => {
    const plan = { resource_changes: [{ change: { after: { pin: 482913 }, after_sensitive: { pin: true } } }] };
    expect(sensitiveTexts(plan)).toEqual(["482913"]);
    expect(redactText("pin 482913 is set", sensitiveTexts(plan))).toBe(`pin ${M} is set`);
  });

  it("leaves a boolean as it is", () => {
    const plan = { resource_changes: [{ change: { after: { enabled: true, pw: "s3cret-x" }, after_sensitive: { enabled: true, pw: true } } }] };
    expect(sensitiveTexts(plan)).toEqual(["s3cret-x"]);
    expect(redactText("enabled is true", sensitiveTexts(plan))).toBe("enabled is true");
  });

  it("collects an object as its JSON and each value inside it", () => {
    const plan = { resource_changes: [{ change: { after: { conn: { user: "admin-name", pass: "inner-secret" } }, after_sensitive: { conn: true } } }] };
    const texts = sensitiveTexts(plan);
    expect(texts).toContain('{"user":"admin-name","pass":"inner-secret"}');
    expect(texts).toContain("inner-secret");
  });

  it("leaves a value derived from a secret as the policy wrote it", () => {
    const plan = { resource_changes: [{ change: { after: { pw: "hunter2-s3cr3t" }, after_sensitive: { pw: true } } }] };
    expect(redactText("starts with hunt, ends with 3t", sensitiveTexts(plan))).toBe("starts with hunt, ends with 3t");
  });

  it("finds nothing in a plan that marks nothing", () => {
    expect(sensitiveTexts({ resource_changes: [{ change: { after: { name: "x" } } }] })).toEqual([]);
    expect(redactText("no change", [])).toBe("no change");
  });
});

describe("redactPlanJson moved out of cold-start-run.ts", () => {
  it("is the same function cold-start-run.ts exports", () => {
    expect(fromColdStart).toBe(redactPlanJson);
  });
});
