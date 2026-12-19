// behold#1313: what the plan changes on a finding's resource, redacted as messages are.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { actionOf, CHANGE_ATTRS_MAX, CHANGE_VALUE_MAX, resourceChanges, UNKNOWN_VALUE } from "./policy-change.ts";
import { sensitiveTexts } from "./plan-redact.ts";

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, "__fixtures__", "plan-policy", "plans", "dev.json"), "utf8"));
const SECRET = "hunter2-s3cr3t";
const rc = (address: string, change: Record<string, unknown>) => ({ address, mode: "managed", type: "t", name: "n", change });
const plan = (...changes: unknown[]) => ({ format_version: "1.2", planned_values: {}, resource_changes: changes });

describe("actionOf", () => {
  it("names Terraform's action lists, a replace either way round, and nothing else", () => {
    expect(actionOf(["create"])).toBe("create");
    expect(actionOf(["update"])).toBe("update");
    expect(actionOf(["delete"])).toBe("delete");
    expect(actionOf(["delete", "create"])).toBe("replace");
    expect(actionOf(["create", "delete"])).toBe("replace");
    expect(actionOf(["no-op"])).toBe("no-op");
    expect(actionOf(["forget"])).toBeNull();
    expect(actionOf("create")).toBeNull();
  });
});

describe("resourceChanges", () => {
  it("shows a sensitive value as (sensitive value) and an unknown one as (known after apply), with no secret anywhere", () => {
    const texts = sensitiveTexts(FIXTURE);
    const out = resourceChanges(FIXTURE, ["local_sensitive_file.db"], texts);
    expect(Object.keys(out)).toEqual(["local_sensitive_file.db"]);
    const c = out["local_sensitive_file.db"]!;
    expect(c.action).toBe("create");
    expect(c.attrs[0]).toEqual({ name: "content", after: "(sensitive value)" });
    expect(c.attrs.filter((a) => a.after === UNKNOWN_VALUE).length).toBeGreaterThan(0);
    // Known values come before what the plan learns at apply.
    const firstUnknown = c.attrs.findIndex((a) => a.after === UNKNOWN_VALUE);
    expect(c.attrs.slice(firstUnknown).every((a) => a.after === UNKNOWN_VALUE)).toBe(true);
    expect(c.attrs.length + c.more).toBe(11);
    expect(c.attrs).toHaveLength(CHANGE_ATTRS_MAX);
    expect(JSON.stringify(out)).not.toContain(SECRET);
  });

  it("answers only the addresses asked for, by exact address", () => {
    const out = resourceChanges(FIXTURE, ["local_file.readme", "random_pet", "local_file.readme[0]"], sensitiveTexts(FIXTURE));
    expect(Object.keys(out)).toEqual(["local_file.readme"]);
    expect(resourceChanges(FIXTURE, [], [])).toEqual({});
  });

  it("shows an update's changed attributes before and after, and a sensitive one the plan changes though both sides are masked", () => {
    const doc = plan(
      rc("aws_db_instance.db", {
        actions: ["update"],
        before: { size: 10, name: "db", password: "old-secret-1" },
        after: { size: 20, name: "db", password: "new-secret-2" },
        after_unknown: {},
        before_sensitive: { password: true },
        after_sensitive: { password: true },
      }),
    );
    const out = resourceChanges(doc, ["aws_db_instance.db"], sensitiveTexts(doc));
    expect(out["aws_db_instance.db"]).toEqual({
      action: "update",
      attrs: [
        { name: "password", before: "(sensitive value)", after: "(sensitive value)" },
        { name: "size", before: "10", after: "20" },
      ],
      more: 0,
    });
    expect(JSON.stringify(out)).not.toMatch(/secret-[12]/);
  });

  it("shows a delete's values before, a replace's changes, and redacts a secret a plain attribute quotes", () => {
    const doc = plan(
      rc("a.gone", { actions: ["delete"], before: { id: "i-1", tags: [] }, after: null, before_sensitive: {}, after_sensitive: false }),
      rc("a.swap", { actions: ["delete", "create"], before: { ami: "ami-1", note: "x" }, after: { ami: "ami-2", note: "uses tok-SECRET" }, after_unknown: {}, before_sensitive: {}, after_sensitive: {} }),
      rc("a.tok", { actions: ["create"], before: null, after: { token: "tok-SECRET" }, after_unknown: {}, before_sensitive: false, after_sensitive: { token: true } }),
    );
    const out = resourceChanges(doc, ["a.gone", "a.swap"], sensitiveTexts(doc));
    expect(out["a.gone"]).toEqual({ action: "delete", attrs: [{ name: "id", before: "i-1" }], more: 0 });
    expect(out["a.swap"]!.action).toBe("replace");
    expect(out["a.swap"]!.attrs).toContainEqual({ name: "note", before: "x", after: "uses (sensitive value)" });
    expect(JSON.stringify(out)).not.toContain("tok-SECRET");
  });

  it("cuts a long value, and nests unknown parts inside an object", () => {
    const doc = plan(rc("a.b", { actions: ["create"], before: null, after: { long: "y".repeat(500), obj: { k: "v" } }, after_unknown: { obj: { u: true } }, before_sensitive: false, after_sensitive: {} }));
    const c = resourceChanges(doc, ["a.b"], [])["a.b"]!;
    expect(c.attrs.find((a) => a.name === "long")!.after).toBe(`${"y".repeat(CHANGE_VALUE_MAX)}…`);
    expect(c.attrs.find((a) => a.name === "obj")!.after).toBe(`{"k":"v","u":"${UNKNOWN_VALUE}"}`);
  });
});
