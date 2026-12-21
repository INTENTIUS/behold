// behold#1308: the policy check over a saved plan, with a stub transport. Nothing here runs chant.
import { afterEach, describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { checkPlanPolicy, declaredResources, PLAN_FILE_CAP, type PolicyCheckDeps } from "./policy-check.ts";
import type { ChantTransport, TransportRun } from "./workspace-reader.ts";

const FIXTURE = join(import.meta.dirname, "__fixtures__", "plan-policy");
const SECRET = "hunter2-s3cr3t";

const made: string[] = [];
afterEach(() => {
  while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
});

/** A copy of the fixture project in a temp directory. */
function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-policy-check-"));
  made.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

/** Every file under `dir` with its digest, so a test can say the tree did not change. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isSymbolicLink()) out[p.slice(dir.length)] = "link";
      else out[p.slice(dir.length)] = createHash("sha256").update(readFileSync(p)).digest("hex") + statSync(p).mtimeMs;
    }
  };
  walk(dir);
  return out;
}

interface Call {
  argv: string[];
  options?: { dir?: string; input?: string };
}

function stub(answer: TransportRun | (() => Promise<TransportRun>)): { transport: ChantTransport; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    transport: {
      run: async (argv, options) => {
        calls.push({ argv, options });
        return typeof answer === "function" ? answer() : answer;
      },
    },
  };
}

const VERDICT = JSON.stringify({
  denials: [{ rule: "no-plain-password", resource: "local_sensitive_file.db", message: `local_sensitive_file.db writes password=${SECRET}` }],
  warnings: [{ rule: "file-mode", resource: "local_file.readme", message: "local_file.readme is world-readable" }],
});

const deps = (transport: ChantTransport, version = "0.124.129"): PolicyCheckDeps => ({ transport, chantVersion: () => version, now: () => new Date("2026-12-18T14:02:00Z") });

describe("--resolve-from (behold#1328)", () => {
  const run = async (version: string | undefined, installDir: () => string | undefined): Promise<string[]> => {
    const s = stub({ status: 0, stdout: VERDICT, stderr: "" });
    await checkPlanPolicy(project(), { plan: "plans/dev.json" }, { ...deps(s.transport, version), chantVersion: () => version, installDir });
    return s.calls[0]!.argv;
  };

  it("passes behold's install to a chant that takes the flag", async () => {
    const argv = await run("0.124.136", () => "/opt/behold");
    expect(argv.slice(0, 4)).toEqual(["plan", "policy", "--resolve-from", "/opt/behold"]);
    expect(argv).toHaveLength(5);
  });

  it("leaves the flag out for an older chant, which would refuse it", async () => {
    const argv = await run("0.124.135", () => "/opt/behold");
    expect(argv).toHaveLength(3);
    expect(argv).not.toContain("--resolve-from");
  });

  it("leaves the flag out when behold has no install of its own to offer", async () => {
    expect(await run("0.124.136", () => undefined)).not.toContain("--resolve-from");
  });
});

describe("declaredResources (behold#1311)", () => {
  it("lists the managed resources of the root module and every child module, by module path, unkeyed", () => {
    const doc = {
      configuration: {
        root_module: {
          resources: [
            { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", name: "main", expressions: { cidr_block: { constant_value: "10.0.0.0/16" } } },
            { address: "data.aws_caller_identity.me", mode: "data", type: "aws_caller_identity", name: "me" },
          ],
          module_calls: {
            app: {
              count_expression: { constant_value: 2 },
              module: {
                resources: [{ address: "aws_eip.pool", mode: "managed", type: "aws_eip", name: "pool" }],
                module_calls: { inner: { module: { resources: [{ address: "aws_iam_role.r", mode: "managed", type: "aws_iam_role", name: "r" }] } } },
              },
            },
          },
        },
      },
    };
    expect(declaredResources(doc)).toEqual(["aws_vpc.main", "module.app.aws_eip.pool", "module.app.module.inner.aws_iam_role.r"]);
  });

  it("is empty for a plan with no configuration", () => {
    expect(declaredResources({ format_version: "1.2", planned_values: {} })).toEqual([]);
    expect(declaredResources(null)).toEqual([]);
  });
});

describe("checkPlanPolicy", () => {
  it("runs chant plan policy with the plan on stdin, never in argv, and replaces each sensitive value in the verdict", async () => {
    const dir = project();
    const before = tree(dir);
    const s = stub({ status: 0, stdout: VERDICT, stderr: "" });
    const answer = await checkPlanPolicy(dir, { plan: "plans/dev.json" }, deps(s.transport));
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.result).toEqual({
      plan: "plans/dev.json",
      policy: "policy",
      checkedAt: "2026-12-18T14:02:00.000Z",
      denials: [{ rule: "no-plain-password", resource: "local_sensitive_file.db", message: "local_sensitive_file.db writes (sensitive value)" }],
      warnings: [{ rule: "file-mode", resource: "local_file.readme", message: "local_file.readme is world-readable" }],
      declared: ["local_file.readme", "local_sensitive_file.db", "random_pet.name"],
      changes: expect.any(Object),
      ruleFiles: { "no-plain-password": "policy/no-plain-password.ts" },
    });
    expect(Object.keys(answer.result.changes!).sort()).toEqual(["local_file.readme", "local_sensitive_file.db"]);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.argv.slice(0, 2)).toEqual(["plan", "policy"]);
    expect(s.calls[0]!.argv[2]).toMatch(/\/policy$/);
    expect(JSON.stringify(s.calls[0]!.argv)).not.toContain(SECRET);
    expect(JSON.stringify(s.calls[0]!.argv)).not.toContain("dev.json");
    expect(s.calls[0]!.options?.input).toBe(readFileSync(join(dir, "plans/dev.json"), "utf8"));
    expect(JSON.stringify(answer)).not.toContain(SECRET);
    expect(tree(dir)).toEqual(before);
  });

  it("gives exit 1 as plan-policy-failed, with the secret replaced in chant's stderr", async () => {
    const dir = project();
    const s = stub({ status: 1, stdout: "", stderr: `chant plan policy: q (policy/q.ts): boom ${SECRET}\n` });
    const answer = await checkPlanPolicy(dir, { plan: "plans/dev.json" }, deps(s.transport));
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.refusal.code).toBe("plan-policy-failed");
    expect(answer.refusal.error).toContain("boom (sensitive value)");
    expect(answer.refusal.error).not.toContain(SECRET);
  });

  it("reads an empty stdout on exit 0 as plan-policy-unreadable", async () => {
    const s = stub({ status: 0, stdout: "", stderr: "" });
    const answer = await checkPlanPolicy(project(), { plan: "plans/dev.json" }, deps(s.transport));
    expect(!answer.ok && answer.refusal.code).toBe("plan-policy-unreadable");
  });

  describe("refuses before anything runs", () => {
    const refusals: [string, (dir: string) => { plan?: string; policy?: string }, string?][] = [
      ["plan-missing", () => ({ plan: "" })],
      ["plan-missing", () => ({ plan: "plans/none.json" })],
      ["plan-outside", () => ({ plan: "../outside.json" })],
      ["plan-outside", () => ({ plan: "/etc/hosts" })],
      ["plan-outside", (dir) => {
        const out = mkdtempSync(join(tmpdir(), "behold-policy-outside-"));
        made.push(out);
        writeFileSync(join(out, "p.json"), readFileSync(join(dir, "plans/dev.json")));
        symlinkSync(join(out, "p.json"), join(dir, "plans/link.json"));
        return { plan: "plans/link.json" };
      }],
      ["policy-outside", () => ({ plan: "plans/dev.json", policy: "../policy" })],
      ["policy-outside", (dir) => {
        const out = mkdtempSync(join(tmpdir(), "behold-policy-outside-"));
        made.push(out);
        symlinkSync(out, join(dir, "linked-policy"));
        return { plan: "plans/dev.json", policy: "linked-policy" };
      }],
      ["policy-missing", () => ({ plan: "plans/dev.json", policy: "policies" })],
      ["plan-too-large", (dir) => {
        // A sparse file: the size is what is checked, before a byte is read.
        writeFileSync(join(dir, "plans/big.json"), "");
        truncateSync(join(dir, "plans/big.json"), PLAN_FILE_CAP + 1);
        return { plan: "plans/big.json" };
      }],
      ["plan-unreadable", (dir) => {
        writeFileSync(join(dir, "plans/binary.tfplan"), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]));
        return { plan: "plans/binary.tfplan" };
      }],
      ["plan-unreadable", (dir) => {
        writeFileSync(join(dir, "plans/array.json"), "[]");
        return { plan: "plans/array.json" };
      }],
      ["plan-unreadable", (dir) => {
        writeFileSync(join(dir, "plans/state.json"), JSON.stringify({ format_version: "1.0", values: {} }));
        return { plan: "plans/state.json" };
      }],
      ["plan-unreadable", (dir) => {
        writeFileSync(join(dir, "plans/errored.json"), JSON.stringify({ format_version: "1.2", planned_values: {}, errored: true }));
        return { plan: "plans/errored.json" };
      }],
      ["plan-unreadable", (dir) => {
        writeFileSync(join(dir, "plans/stored.json"), JSON.stringify({ format_version: "1.2", planned_values: { outputs: { t: { sensitive: true, value: "(sensitive, redacted by terragucci)" } } } }));
        return { plan: "plans/stored.json" };
      }],
      ["plan-unreadable", () => ({ plan: "plans" })],
    ];
    for (const [code, ask] of refusals) {
      it(`${code}: ${ask.toString().slice(0, 80)}`, async () => {
        const dir = project();
        const a = ask(dir);
        const before = tree(dir);
        const s = stub({ status: 0, stdout: VERDICT, stderr: "" });
        const answer = await checkPlanPolicy(dir, a, deps(s.transport));
        expect(answer.ok).toBe(false);
        if (answer.ok) return;
        expect(answer.refusal.code).toBe(code);
        expect(answer.refusal.error).toBeTruthy();
        expect(answer.refusal.remedy).toBeTruthy();
        expect(s.calls).toEqual([]);
        expect(tree(dir)).toEqual(before);
      });
    }

    it("chant-too-old: 0.124.128, and an unknown version", async () => {
      for (const version of ["0.124.128", ""]) {
        const s = stub({ status: 0, stdout: VERDICT, stderr: "" });
        const answer = await checkPlanPolicy(project(), { plan: "plans/dev.json" }, { transport: s.transport, chantVersion: () => version || undefined });
        expect(!answer.ok && answer.refusal.code, version).toBe("chant-too-old");
        expect(!answer.ok && answer.refusal.remedy).toBe("Install @intentius/chant 0.124.129 or newer in the project.");
        expect(s.calls).toEqual([]);
      }
    });

    it("chant-missing: the spawn fails with ENOENT", async () => {
      const s = stub(() => Promise.reject(Object.assign(new Error("spawn chant ENOENT"), { code: "ENOENT" })));
      const answer = await checkPlanPolicy(project(), { plan: "plans/dev.json" }, deps(s.transport));
      expect(!answer.ok && answer.refusal).toEqual({ code: "chant-missing", error: "chant could not be started.", remedy: "Install @intentius/chant 0.124.129 or newer in the project." });
    });
  });

  it("takes policy as the default policy path, and a file as well as a directory", async () => {
    const dir = project();
    const s = stub({ status: 0, stdout: '{"denials":[],"warnings":[]}', stderr: "" });
    const a = await checkPlanPolicy(dir, { plan: "plans/dev.json", policy: "policy/no-plain-password.ts" }, deps(s.transport));
    expect(a.ok && a.result.policy).toBe("policy/no-plain-password.ts");
    expect(s.calls[0]!.argv[2]).toMatch(/policy\/no-plain-password\.ts$/);
  });
});

// behold#1313: the policy file a rule came from, and the root behold skipped.
describe("ruleFilesOf", () => {
  it("maps a rule to the one file chant runs that has its base name and a default export", async () => {
    const { ruleFilesOf } = await import("./policy-check.ts");
    const dir = project();
    const pol = join(dir, "policy");
    writeFileSync(join(pol, "named.ts"), "export const other = policy(() => []);\n");
    writeFileSync(join(pol, "twin.ts"), "export default policy(() => []);\n");
    writeFileSync(join(pol, "twin.mjs"), "export default policy(() => []);\n");
    writeFileSync(join(pol, "t.test.ts"), "export default 1;\n");
    expect(ruleFilesOf(dir, pol, ["no-plain-password", "file-mode", "named", "twin", "t.test", "t", ""])).toEqual({ "no-plain-password": "policy/no-plain-password.ts" });
    // A file named as the policy path itself.
    expect(ruleFilesOf(dir, join(pol, "no-plain-password.ts"), ["no-plain-password"])).toEqual({ "no-plain-password": "policy/no-plain-password.ts" });
    expect(ruleFilesOf(dir, join(dir, "missing"), ["x"])).toEqual({});
  });
});

describe("skippedRootOf", () => {
  it("names the directory nearest the plan that the root scan skipped, with the scan's reason", async () => {
    const { skippedRootOf } = await import("./policy-check.ts");
    const dir = project();
    expect(skippedRootOf(dir, join(dir, "plans", "dev.json"))).toBeUndefined(); // the fixture's root has a terraform block
    writeFileSync(join(dir, "main.tf"), 'resource "local_file" "x" {}\n');
    expect(skippedRootOf(dir, join(dir, "plans", "dev.json"))).toEqual({ dir: ".", why: "no `terraform` or `provider` block — a root states the providers it needs" });
  });
});
