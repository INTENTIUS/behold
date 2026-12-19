// behold#1308: the policy check's read, `chant plan policy <path>` with the plan on stdin.
import { describe, expect, it } from "vitest";
import { cutText, hasDuplicateKeys, planPolicyArgv, planPolicyVerdictOf, workspaceReader, WorkspaceReadError, type TransportRun } from "./workspace-reader.ts";

const run = (status: number | null, stdout = "", stderr = ""): TransportRun => ({ status, stdout, stderr });

/** The refusal a run gets, or undefined when it is a verdict. */
function refusal(r: TransportRun, sensitive: string[] = []): { code: string; error: string } | undefined {
  try {
    planPolicyVerdictOf(r, sensitive);
    return undefined;
  } catch (e) {
    if (!(e instanceof WorkspaceReadError)) throw e;
    return { code: e.refusal.code, error: e.refusal.error };
  }
}

describe("planPolicyVerdictOf", () => {
  it("reads a verdict: exit 0 with denials and warnings", () => {
    const v = planPolicyVerdictOf(run(0, '{"denials":[{"rule":"r","resource":"a.b","message":"no"}],"warnings":[]}\n'));
    expect(v).toEqual({ denials: [{ rule: "r", resource: "a.b", message: "no" }], warnings: [] });
  });

  it("refuses every malformed verdict as plan-policy-unreadable, never as a pass", () => {
    const bad: [string, TransportRun][] = [
      ["empty stdout on exit 0", run(0, "")],
      ["whitespace on exit 0", run(0, "  \n")],
      ["not JSON", run(0, "denied")],
      ["an array", run(0, "[]")],
      ["no warnings", run(0, '{"denials":[]}')],
      ["no denials", run(0, '{"warnings":[]}')],
      ["an extra key", run(0, '{"denials":[],"warnings":[],"passed":true}')],
      ["denials not an array", run(0, '{"denials":{},"warnings":[]}')],
      ["a finding that is a string", run(0, '{"denials":["no"],"warnings":[]}')],
      ["a finding with no message", run(0, '{"denials":[{"rule":"r","resource":"a"}],"warnings":[]}')],
      ["a finding with an extra key", run(0, '{"denials":[{"rule":"r","resource":"a","message":"m","level":"deny"}],"warnings":[]}')],
      ["a finding whose message is a number", run(0, '{"denials":[{"rule":"r","resource":"a","message":5}],"warnings":[]}')],
      ["a finding whose resource is null", run(0, '{"denials":[],"warnings":[{"rule":"r","resource":null,"message":"m"}]}')],
      ["a key twice at the top", run(0, '{"denials":[{"rule":"r","resource":"a","message":"m"}],"warnings":[],"denials":[]}')],
      ["a key twice in a finding", run(0, '{"denials":[{"rule":"r","resource":"a","message":"m","message":"n"}],"warnings":[]}')],
      ["exit 2", run(2, '{"denials":[],"warnings":[]}')],
      ["killed", run(null, '{"denials":[],"warnings":[]}')],
    ];
    for (const [why, r] of bad) expect(refusal(r)?.code, why).toBe("plan-policy-unreadable");
  });

  it("reads exit 1 as could not run, with stderr's colour stripped, every sensitive text replaced, and cut", () => {
    const stderr = `\u001b[31mchant plan policy: quote (policy/quote.ts): boom hunter2-s3cr3t\u001b[0m\n${"x".repeat(2500)}`;
    const r = refusal(run(1, "", stderr), ["hunter2-s3cr3t"])!;
    expect(r.code).toBe("plan-policy-failed");
    expect(r.error.startsWith("chant plan policy could not run the policies.\nchant plan policy: quote (policy/quote.ts): boom (sensitive value)\n")).toBe(true);
    expect(r.error).not.toContain("hunter2");
    expect(r.error).not.toContain("\u001b");
    expect(r.error).toMatch(/… \(\d+ more characters\)$/);
  });

  it("reads exit 1 as could not run even when something was printed", () => {
    expect(refusal(run(1, '{"denials":[],"warnings":[]}', "no"))?.code).toBe("plan-policy-failed");
  });
});

describe("hasDuplicateKeys", () => {
  it("finds a key named twice in one object, and not the same key in two objects", () => {
    expect(hasDuplicateKeys('{"a":1,"a":2}')).toBe(true);
    expect(hasDuplicateKeys('{"a":{"b":1},"c":{"b":2}}')).toBe(false);
    expect(hasDuplicateKeys('{"a":"\\"a\\":","b":["a","a"]}')).toBe(false);
    expect(hasDuplicateKeys('{"a\\u0062":1,"ab":2}')).toBe(true);
  });
});

describe("cutText", () => {
  it("keeps 2,000 characters and says how many were left out", () => {
    expect(cutText("a".repeat(2000))).toBe("a".repeat(2000));
    expect(cutText("a".repeat(2003))).toBe(`${"a".repeat(2000)}… (3 more characters)`);
  });
});

describe("readPlanPolicy", () => {
  it("is one chant call of `plan policy <path>`, with the plan on stdin and never in the argv", async () => {
    const calls: { argv: string[]; options?: { dir?: string; input?: string } }[] = [];
    const reader = workspaceReader({
      run: async (argv, options) => {
        calls.push({ argv, options });
        return run(0, '{"denials":[],"warnings":[]}');
      },
    });
    const plan = '{"format_version":"1.2","planned_values":{},"variables":{"pw":{"value":"hunter2-s3cr3t"}}}';
    expect(await reader.readPlanPolicy("/proj/policy", plan)).toEqual({ denials: [], warnings: [] });
    expect(calls).toEqual([{ argv: planPolicyArgv("/proj/policy"), options: { input: plan } }]);
    expect(calls[0]!.argv).toEqual(["plan", "policy", "/proj/policy"]);
    expect(JSON.stringify(calls[0]!.argv)).not.toContain("hunter2");
  });
});
