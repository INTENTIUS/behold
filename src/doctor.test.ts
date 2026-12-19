import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { diagnose, formatReport, indexPeerChecks, tiersRetiredCheck, executorRetiredCheck, type DoctorProbes, type DoctorReport, type DoctorCheck } from "./doctor.ts";
import type { Kubeconfig } from "./k8s-target.ts";
import type { Substrate } from "./substrates.ts";
import { discoverTerraformRoots as realRoots } from "./terraform-member.ts";
import { chantFloor } from "./chant.ts";
import { CHANT_FLOORS, floorMet } from "./chant-floors.ts";
import { WHY_CHANT_FLOOR } from "./workspace-why.ts";

// Fixtures are built in the OS tmpdir rather than pointed at the bundled
// examples: example-writes' node_modules is intentionally absent in a fresh
// checkout and intentionally present after `just example-install`, so a test
// keyed on either state passes only half the time. A tmp fixture states which
// case it is.
const made: string[] = [];
afterEach(() => {
  while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
});

/** A fixture directory: `{ "rel/path": contents }`, parents created. */
function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-doctor-"));
  made.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return dir;
}

/** A fake installed package under the fixture's own node_modules — enough for
 * Node's resolver to find it (an entry point that exists) and for the manifest
 * walk to read its version. */
function installed(name: string, version: string, bin?: string): Record<string, string> {
  const root = `node_modules/${name}`;
  return {
    [`${root}/package.json`]: JSON.stringify({ name, version, main: "index.js", ...(bin ? { bin: { chant: bin } } : {}) }),
    [`${root}/index.js`]: "",
    ...(bin ? { [`${root}/${bin}`]: "#!/usr/bin/env node\n" } : {}),
  };
}

/**
 * A chant install at behold's own declared floor, so these fixtures describe a
 * healthy project rather than a stale one.
 *
 * Read from behold's `package.json` rather than written as a literal: the floor
 * moves with every chant bump, and a literal here silently reclassifies every
 * fixture below it — which is how three of these tests came to be the only
 * coverage the below-floor branch had (chant 0.61 -> 0.75). The below-floor
 * report has its own test now, with its own version, so it stays put.
 */
const AT_FLOOR = chantFloor() ?? "0.61.0";
const CHANT = installed("@intentius/chant", AT_FLOOR, "bin/chant");

const kubeconfig = (over: Partial<Kubeconfig> = {}): Kubeconfig => ({
  contexts: new Map(),
  servers: new Map(),
  ...over,
});

/** Probes for a machine with nothing running and nothing installed — the
 * default for these tests, so no result depends on the host's Docker or
 * kubeconfig. */
const probes = (over: DoctorProbes = {}): DoctorProbes => ({
  loadKubeconfig: async () => kubeconfig(),
  detectSubstrates: async () => [],
  indexPeers: async () => undefined,
  ...over,
});

const up: Substrate[] = [{ name: "docker", label: "Docker", status: "up", detail: "daemon running" }];

const by = (report: DoctorReport, name: DoctorCheck["name"]): DoctorCheck => report.checks.find((c) => c.name === name)!;

describe("diagnose", () => {
  it("passes every line for a healthy project — installed chant + lexicon, an env, committed Ops", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"], sourceDir: "src" };`,
      "package.json": JSON.stringify({ name: "healthy", dependencies: { "@intentius/chant": "^0.54.0" } }),
      "src/main.ts": "",
      "ops/deploy.op.ts": `export const op = { name: "prod-apply", kind: ApplyOp };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-aws", "0.61.0"),
    });

    const report = await diagnose(dir, probes({ detectSubstrates: async () => up }));

    expect(report.ok).toBe(true);
    expect(report.kind).toBe("project");
    // A read whose floor is above behold's own chant floor warns until behold's
    // dependency reaches it: the trunk lane (#680), the change set (#681) and
    // the run events (#679) reads are new in 0.124.28.
    const floorStatus = CHANT_FLOORS.map((f) => (floorMet(f, AT_FLOOR) ? "pass" : "warn"));
    expect(report.checks.map((c) => c.status)).toEqual(["pass", "pass", ...floorStatus, ...Array(6).fill("pass")]);
    expect(by(report, "chant").detail).toContain(`chant ${AT_FLOOR}`);
    expect(by(report, "lexicons").detail).toContain("aws 0.61.0");
    expect(by(report, "envs").detail).toContain("prod");
    expect(by(report, "ops").detail).toContain("prod-apply (apply)");
    expect(report.checks.every((c) => c.status === "warn" || c.fix === undefined)).toBe(true);
  });

  // Until the 0.61 -> 0.75 bump this branch had no test of its own: three
  // fixtures pinned below the floor were covering it by accident, and bumping
  // them would have taken the only coverage with them.
  it("warns when the project's chant is below behold's floor, naming both versions", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"], sourceDir: "src" };`,
      "package.json": JSON.stringify({ name: "stale", dependencies: { "@intentius/chant": "^0.1.0" } }),
      "src/main.ts": "",
      // 0.1.0 is below any floor behold will ever declare, so this test does
      // not go stale the way the fixtures it replaced did.
      ...installed("@intentius/chant", "0.1.0", "bin/chant"),
    });

    const report = await diagnose(dir, probes({ detectSubstrates: async () => up }));
    const chant = by(report, "chant");

    expect(chant.status).not.toBe("pass");
    // Both numbers, because "upgrade chant" without saying to what is not a fix.
    expect(chant.detail).toContain("0.1.0");
    expect(chant.detail).toContain(`below behold's floor ${chantFloor()}`);
  });

  it("lists each chant read with the project's chant version and whether its floor is met (#691)", async () => {
    const stale = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"], sourceDir: "src" };`,
      "package.json": JSON.stringify({ name: "stale", dependencies: { "@intentius/chant": "^0.95.0" } }),
      "src/main.ts": "",
      ...installed("@intentius/chant", "0.95.0", "bin/chant"),
    });
    const report = await diagnose(stale, probes({ detectSubstrates: async () => up }));
    const floors = report.checks.filter((c) => c.name === "floor");
    expect(floors).toHaveLength(CHANT_FLOORS.length);
    const why = floors.find((c) => c.detail.startsWith("why:"))!;
    // 0.95.0 is below WHY_CHANT_FLOOR (0.102.0): named, with the project's version.
    expect(why.status).toBe("warn");
    expect(why.detail).toContain(`needs chant ${WHY_CHANT_FLOOR}`);
    expect(why.detail).toContain("chant 0.95.0");
    expect(why.detail).toContain("not met");
    expect(why.fix).toContain(WHY_CHANT_FLOOR);
    // The workspace contract floor (0.81.0) is met by the same chant.
    const contract = floors.find((c) => c.detail.startsWith("workspace read contract:"))!;
    expect(contract.status).toBe("pass");
    expect(contract.detail).toMatch(/, met$/);
    expect(formatReport(report)).toContain("why: needs chant");

    const current = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"], sourceDir: "src" };`,
      "package.json": JSON.stringify({ name: "fresh", dependencies: { "@intentius/chant": "^99.0.0" } }),
      "src/main.ts": "",
      ...installed("@intentius/chant", "99.0.0", "bin/chant"),
    });
    const ok = await diagnose(current, probes({ detectSubstrates: async () => up }));
    expect(ok.checks.filter((c) => c.name === "floor").every((c) => c.status === "pass")).toBe(true);
  });

  // behold#1308: the policy check's row. 0.124.128 has no sandboxed `plan policy`; 0.124.129 does.
  it("lists the policy check over a saved plan, met at 0.124.129 and not at 0.124.128", async () => {
    const at = async (version: string) => {
      const dir = fixture({
        "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"], sourceDir: "src" };`,
        "package.json": JSON.stringify({ name: "p", dependencies: { "@intentius/chant": version } }),
        "src/main.ts": "",
        ...installed("@intentius/chant", version, "bin/chant"),
      });
      const report = await diagnose(dir, probes({ detectSubstrates: async () => up }));
      return report.checks.find((c) => c.name === "floor" && c.detail.startsWith("a policy check over a saved plan:"))!;
    };
    const old = await at("0.124.128");
    expect(old.status).toBe("warn");
    expect(old.detail).toContain("needs chant 0.124.129 (chant plan policy in its sandbox (chant#5659, chant#5660))");
    expect(old.detail).toMatch(/not met$/);
    expect((await at("0.124.129")).status).toBe("pass");
  });

  it("fails with one line, and the fix, for a directory that is no project at all (#193's dead end)", async () => {
    const report = await diagnose(fixture({ "notes.txt": "hello" }), probes());

    expect(report.ok).toBe(false);
    expect(report.kind).toBe("none");
    expect(report.checks).toHaveLength(1);
    expect(by(report, "project").status).toBe("fail");
    expect(by(report, "project").fix).toContain("behold demo");
  });

  it("fails, naming npm install, when the project's own chant and lexicons aren't installed", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"] };`,
      "package.json": JSON.stringify({ name: "uninstalled", dependencies: { "@intentius/chant": "^0.54.0" } }),
    });

    const report = await diagnose(dir, probes());

    expect(report.ok).toBe(false);
    expect(by(report, "chant").status).toBe("fail");
    expect(by(report, "chant").detail).toContain("no chant installed");
    expect(by(report, "chant").fix).toContain("npm install");
    expect(by(report, "lexicons").status).toBe("fail");
    expect(by(report, "lexicons").fix).toContain("npm install");
    // The act loop goes with it — chant's MCP is served by the project's chant.
    expect(by(report, "ops").detail).toContain("chant MCP unavailable");
  });

  it("warns rather than fails for a k8s project with no kube context — the declared graph still serves", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["k8s"], k8s: { profiles: { local: { context: "k3d-demo" } } } };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-k8s", "0.61.0"),
    });

    const report = await diagnose(dir, probes());

    expect(report.ok).toBe(true);
    expect(by(report, "kube").status).toBe("warn");
    expect(by(report, "kube").detail).toContain("no kubeconfig readable");
    // Since #231 the fix names the kubeconfig, not kubectl — behold reads the
    // file itself now, so "install kubectl" was advice for a problem it no
    // longer has.
    expect(by(report, "kube").fix).toContain("KUBECONFIG");
    expect(by(report, "kube").fix).not.toContain("kubectl");
  });

  it("reports the bound context and its apiserver when the kubeconfig carries it", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["k8s"], k8s: { profiles: { local: { context: "k3d-demo" } } } };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-k8s", "0.61.0"),
    });
    const kc = kubeconfig({
      contexts: new Map([["k3d-demo", "k3d-demo-cluster"]]),
      servers: new Map([["k3d-demo-cluster", "https://127.0.0.1:6443"]]),
      currentContext: "k3d-demo",
    });

    const report = await diagnose(dir, probes({ loadKubeconfig: async () => kc }));

    expect(by(report, "kube").status).toBe("pass");
    expect(by(report, "kube").detail).toBe("bound local: k3d-demo at https://127.0.0.1:6443");
    // The env picker infers k8s.profiles keys when no environments array is
    // declared (#191) — the same inference the server's picker makes.
    expect(by(report, "envs").detail).toContain("local");
  });

  it("warns when the ambient current-context differs from the declared binding — chant refuses the live read", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["k8s"], k8s: { profiles: { local: { context: "k3d-demo" } } } };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-k8s", "0.61.0"),
    });
    const kc = kubeconfig({
      contexts: new Map([
        ["k3d-demo", "k3d-demo-cluster"],
        ["prod-eks", "prod"],
      ]),
      servers: new Map([
        ["k3d-demo-cluster", "https://127.0.0.1:6443"],
        ["prod", "https://prod.example"],
      ]),
      currentContext: "prod-eks",
    });

    const report = await diagnose(dir, probes({ loadKubeconfig: async () => kc }));

    expect(report.ok).toBe(true);
    expect(by(report, "kube").status).toBe("warn");
    expect(by(report, "kube").detail).toContain("ambient current-context is prod-eks");
    expect(by(report, "kube").fix).toBe("Run `kubectl config use-context k3d-demo` before the live overlay.");
  });

  it("warns, never fails, on a down substrate — and names its bring-up", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"] };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-aws", "0.61.0"),
    });
    const down: Substrate[] = [
      { name: "docker", label: "Docker", status: "up", detail: "daemon running" },
      { name: "floci", label: "Floci", status: "down", detail: "not running", bringUp: { label: "local-up", cmd: "bash", args: ["scripts/local/local-up.sh"] } },
    ];

    const report = await diagnose(dir, probes({ detectSubstrates: async () => down }));

    expect(report.ok).toBe(true);
    expect(by(report, "substrates").status).toBe("warn");
    expect(by(report, "substrates").detail).toBe("Docker up, Floci down");
    expect(by(report, "substrates").fix).toContain("bash scripts/local/local-up.sh");
  });

  it("says plainly that no declared envs means no live overlay", async () => {
    const dir = fixture({ "chant.config.ts": `export default { lexicons: [] };`, ...CHANT });

    const report = await diagnose(dir, probes());

    expect(report.ok).toBe(true);
    expect(by(report, "envs").status).toBe("warn");
    expect(by(report, "envs").detail).toContain("no live overlay");
  });

  it("warns when the project ships no committed Ops — drift visible, nothing to trigger", async () => {
    const dir = fixture({ "chant.config.ts": `export default { lexicons: [], environments: ["prod"] };`, ...CHANT });

    const report = await diagnose(dir, probes());

    expect(by(report, "ops").status).toBe("warn");
    expect(by(report, "ops").fix).toContain("ApplyOp");
  });

  it("diagnoses an estate root across its members, and points serve at them rather than the root", async () => {
    const dir = fixture({
      ".behold.json": JSON.stringify({ members: ["a", "b"] }),
      "a/chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"] };`,
      "a/ops/apply.op.ts": `export const op = { name: "a-apply", kind: ApplyOp };`,
      "b/chant.config.ts": `export default { lexicons: ["aws"], environments: ["staging"] };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-aws", "0.61.0"),
    });

    const report = await diagnose(dir, probes({ detectSubstrates: async () => up }));

    expect(report.kind).toBe("estate");
    expect(by(report, "project").detail).toContain(".behold.json members): a (chant), b (chant)");
    expect(by(report, "chant").detail).toBe(`a: chant ${AT_FLOOR}, b: chant ${AT_FLOOR} (behold's floor ${AT_FLOOR})`);
    expect(by(report, "envs").detail).toContain(`behold serve ${dir}/a ${dir}/b --env prod`);
    expect(by(report, "ops").detail).toContain("a: a-apply (apply)");
  });

  it("detects an estate from npm workspaces when no .behold.json declares members", async () => {
    const dir = fixture({
      "package.json": JSON.stringify({ name: "estate", workspaces: ["control-plane", "not-a-project"] }),
      "control-plane/chant.config.ts": `export default { lexicons: [], environments: ["local"] };`,
      "not-a-project/package.json": "{}",
      ...CHANT,
    });

    const report = await diagnose(dir, probes());

    expect(report.kind).toBe("estate");
    // A workspace that isn't a chant project is not a member.
    expect(by(report, "project").detail).toBe("estate of 1 members (npm workspaces): control-plane (chant)");
  });

  // #368: a declared member behold cannot serve fails the project line with
  // the reason and the kinds this behold reads — the one place a typo in
  // `.behold.json` is said out loud before the estate serves without it.
  it("fails the project line on a declared member with an unknown kind, naming the kinds it reads", async () => {
    const dir = fixture({
      ".behold.json": JSON.stringify({ members: ["a", { dir: "b", kind: "cloudformation" }] }),
      "a/chant.config.ts": `export default { lexicons: [], environments: ["local"] };`,
      "b/main.tf": "",
      ...CHANT,
    });

    const report = await diagnose(dir, probes());

    expect(report.kind).toBe("estate");
    expect(report.ok).toBe(false);
    const project = by(report, "project");
    expect(project.status).toBe("fail");
    expect(project.detail).toContain("a (chant); invalid: b — unknown member kind \"cloudformation\"");
    expect(project.fix).toContain("Member kinds this behold reads: chant, choudoufu");
    // The chant line asks only the chant members.
    expect(by(report, "chant").detail).toBe(`a: chant ${AT_FLOOR} (behold's floor ${AT_FLOOR})`);
  });

  // #994: pulumi is a kind behold knows but reads only through
  // chant.workspace.json, so in .behold.json it is "declared, no reader".
  it("fails the project line on a declared pulumi member, which behold reads only as a chant workspace member", async () => {
    const dir = fixture({
      ".behold.json": JSON.stringify({ members: ["a", { dir: "b", kind: "pulumi" }] }),
      "a/chant.config.ts": `export default { lexicons: [], environments: ["local"] };`,
      "b/Pulumi.yaml": "name: b\nruntime: nodejs\n",
      ...CHANT,
    });

    const report = await diagnose(dir, probes());

    expect(report.ok).toBe(false);
    const project = by(report, "project");
    expect(project.status).toBe("fail");
    expect(project.detail).toContain("invalid: b — member kind \"pulumi\" is declared, but this behold has no reader for it");
    expect(project.fix).not.toMatch(/reads:.*pulumi/);
  });

  // #369: the choudoufu line, only on an estate with a choudoufu member.
  describe("the choudoufu line", () => {
    const estate = () =>
      fixture({
        ".behold.json": JSON.stringify({ members: ["a", { dir: "net", kind: "choudoufu" }] }),
        "a/chant.config.ts": `export default { lexicons: [], environments: ["local"] };`,
        "net/main.tf": 'terraform {\n  live {\n    estate = "net"\n  }\n}\n',
        ...CHANT,
      });
    const document = (schemas: "provider" | "builtin") => ({
      ok: true as const,
      doc: { dir: ".", estate: "net", blocked: false, exit_code: 0, schemas, instances: [], references: [], checked: [] },
    });
    const current = { bin: "/usr/local/bin/choudoufu", version: "v0.16.0", forkField: true, upstream: "1.13.0" };

    it("is absent from a plain chant project and a chant-only estate", async () => {
      const plain = fixture({ "chant.config.ts": `export default { lexicons: [], environments: ["local"] };`, ...CHANT });
      expect((await diagnose(plain, probes())).checks.some((c) => c.name === "choudoufu")).toBe(false);
    });

    it("passes when the binary meets the floor and every member has provider schemas", async () => {
      const report = await diagnose(estate(), probes({ choudoufu: { version: () => current, liveCheck: async () => document("provider") } }));
      expect(report.ok).toBe(true);
      // #388: the line names the binary that answered — `choudoufu` from PATH
      // or whatever CHOUDOUFU_BIN pointed at.
      expect(by(report, "choudoufu")).toEqual({ name: "choudoufu", status: "pass", detail: "choudoufu v0.16.0 (on OpenTofu 1.13.0) at /usr/local/bin/choudoufu; net: schemas provider" });
    });

    it("fails with no choudoufu to spawn, and with one too old to carry choudoufu_version", async () => {
      const none = await diagnose(estate(), probes({ choudoufu: { version: () => undefined, liveCheck: async () => document("provider") } }));
      // The detail names the binary that did not answer, and the fix names
      // both ways to give it one (#388).
      expect(by(none, "choudoufu")).toMatchObject({
        status: "fail",
        detail: expect.stringContaining("no choudoufu: `choudoufu` does not answer"),
        fix: expect.stringContaining("CHOUDOUFU_BIN"),
      });
      const old = await diagnose(estate(), probes({ choudoufu: { version: () => ({ bin: "/x/choudoufu", version: "", forkField: false }), liveCheck: async () => document("provider") } }));
      expect(by(old, "choudoufu")).toMatchObject({ status: "fail", detail: expect.stringContaining("v0.15.0 or older") });
      expect(old.ok).toBe(false);
    });

    it("warns, with the init remedy, for a member whose rungs came from the built-in table — and does not run init", async () => {
      const report = await diagnose(estate(), probes({ choudoufu: { version: () => current, liveCheck: async () => document("builtin") } }));
      expect(report.ok).toBe(true);
      expect(by(report, "choudoufu")).toMatchObject({ status: "warn", detail: expect.stringContaining("net: schemas builtin"), fix: "Run `choudoufu init -input=false` in net (behold does not run it for you)." });
    });

    it("fails on a member choudoufu could not read, with its refusal", async () => {
      const report = await diagnose(
        estate(),
        probes({ choudoufu: { version: () => current, liveCheck: async () => ({ ok: false, refusal: { error: "choudoufu could not read net: Error: Unclosed configuration block", code: "choudoufu-live-check", remedy: "Fix it." } }) } }),
      );
      expect(by(report, "choudoufu")).toMatchObject({ status: "fail", detail: expect.stringContaining("Unclosed configuration block"), fix: "Fix it." });
    });
  });

  // #384: the terraform line, on the estate that is a directory of `.tf` files
  // and nothing else. The reader is two packages behold installs as
  // dependencies (#909); an install that pruned them fails with the one
  // install line.
  describe("the terraform line", () => {
    const estate = () =>
      fixture({
        "envs/prod/versions.tf": "terraform {\n  required_providers {\n    aws = {}\n  }\n}\n",
        "envs/prod/main.tf": 'resource "aws_s3_bucket" "artifacts" {}\n',
        "modules/persona/versions.tf": "terraform {\n  required_providers {\n    aws = {}\n  }\n}\n",
        "modules/persona/main.tf": 'resource "aws_iam_role" "this" {}\n',
      });
    const present = {
      lexicon: { pkg: "@intentius/chant-lexicon-terraform", range: "^0.77.0", version: "0.77.0" },
      parser: { pkg: "@cdktn/hcl2json", range: "^0.24.0", version: "0.24.0" },
      from: "/opt/behold/dist",
    };
    const absent = {
      ...present,
      lexicon: { pkg: "@intentius/chant-lexicon-terraform", range: "^0.77.0" },
      parser: { pkg: "@cdktn/hcl2json", range: "^0.24.0" },
      refusal: {
        error: "Reading a Terraform estate needs chant's terraform lexicon and its HCL parser, which behold installs as dependencies: … are not resolvable from /opt/behold/dist, so this install skipped or pruned them.",
        code: "terraform-lexicon" as const,
        remedy: "Install @intentius/chant-lexicon-terraform@^0.77.0 @cdktn/hcl2json@^0.24.0 beside behold, then reload.",
      },
    };

    it("is absent from a plain chant project", async () => {
      const plain = fixture({ "chant.config.ts": `export default { lexicons: [], environments: ["local"] };`, ...CHANT });
      expect((await diagnose(plain, probes())).checks.some((c) => c.name === "terraform")).toBe(false);
    });

    it("passes with the reader's versions and what discovery found, skips included", async () => {
      const report = await diagnose(estate(), probes({ terraform: { reader: () => present, roots: (d) => realRoots(d) } }));
      expect(report.kind).toBe("estate");
      expect(by(report, "project").detail).toBe("a terraform member — the directory itself, no member list");
      expect(by(report, "terraform")).toEqual({
        name: "terraform",
        status: "pass",
        detail: "@intentius/chant-lexicon-terraform 0.77.0 (@cdktn/hcl2json 0.24.0); .: 1 root (prod), 1 skipped (modules/persona)",
      });
      // The chant line asks the chant members, and there are none.
      expect(by(report, "chant").status).toBe("pass");
    });

    it("fails with the one install line when the reader is not there, and still says what it would draw", async () => {
      const report = await diagnose(estate(), probes({ terraform: { reader: () => absent, roots: (d) => realRoots(d) } }));
      expect(report.ok).toBe(false);
      expect(by(report, "terraform")).toMatchObject({
        status: "fail",
        detail: expect.stringContaining("skipped or pruned"),
        fix: absent.refusal.remedy,
      });
      expect(by(report, "terraform").detail).toContain("1 root (prod)");
    });
  });

  it("is none, and says why, when the only declared member fails its kind's probe", async () => {
    const dir = fixture({ ".behold.json": JSON.stringify({ members: [{ dir: "b", kind: "chant" }] }), "b/README.md": "" });
    const report = await diagnose(dir, probes());
    expect(report.kind).toBe("none");
    expect(by(report, "project").detail).toContain("every declared member is invalid: b — declared as chant");
  });
});

describe("--json", () => {
  it("is a stable shape: behold/dir/kind/ok plus a check per line, keyed by name", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ["aws"], environments: ["prod"] };`,
      "ops/apply.op.ts": `export const op = { name: "prod-apply", kind: ApplyOp };`,
      ...CHANT,
      ...installed("@intentius/chant-lexicon-aws", "0.61.0"),
    });

    const report = await diagnose(dir, probes({ detectSubstrates: async () => up }));
    const round = JSON.parse(JSON.stringify(report)) as DoctorReport;

    expect(Object.keys(round)).toEqual(["behold", "dir", "kind", "ok", "checks"]);
    expect(round.dir).toBe(dir);
    expect(round.kind).toBe("project");
    expect(round.ok).toBe(true);
    expect(round.checks.map((c) => c.name)).toEqual(["project", "chant", ...CHANT_FLOORS.map(() => "floor"), "lexicons", "targets", "envs", "kube", "substrates", "ops"]);
    for (const c of round.checks) {
      expect(Object.keys(c).filter((k) => k !== "fix")).toEqual(["name", "status", "detail"]);
      expect(["pass", "warn", "fail"]).toContain(c.status);
      expect(typeof c.detail).toBe("string");
    }
    // Every non-pass line carries its one-line fix; a pass never does.
    for (const c of round.checks) expect(c.fix === undefined).toBe(c.status === "pass");
  });
});

describe("formatReport", () => {
  const report: DoctorReport = {
    behold: "0.7.0",
    dir: "/tmp/project",
    kind: "project",
    ok: false,
    checks: [
      { name: "project", status: "pass", detail: "chant project (chant.config.ts)" },
      { name: "chant", status: "fail", detail: "no chant installed — behold shells the project's own chant", fix: "Run `npm install` in /tmp/project" },
      { name: "lexicons", status: "pass", detail: "none declared" },
      { name: "targets", status: "pass", detail: "no lexicon declared — nothing to aim" },
      { name: "envs", status: "pass", detail: "prod — `behold serve . --env prod` for the live overlay" },
      { name: "kube", status: "pass", detail: "no k8s or helm lexicon — no cluster binding to check" },
      { name: "substrates", status: "warn", detail: "Docker down", fix: "Bring up: Docker (open -a Docker)" },
      { name: "ops", status: "pass", detail: "1 committed: prod-apply (apply); chant MCP unavailable until the project's chant is installed" },
    ],
  };

  it("renders the console report", () => {
    expect(formatReport(report)).toMatchInlineSnapshot(`
      "behold doctor 0.7.0 — /tmp/project

        pass  project     chant project (chant.config.ts)
        fail  chant       no chant installed — behold shells the project's own chant
              fix         Run \`npm install\` in /tmp/project
        pass  lexicons    none declared
        pass  targets     no lexicon declared — nothing to aim
        pass  envs        prod — \`behold serve . --env prod\` for the live overlay
        pass  kube        no k8s or helm lexicon — no cluster binding to check
        warn  substrates  Docker down
              fix         Bring up: Docker (open -a Docker)
        pass  ops         1 committed: prod-apply (apply); chant MCP unavailable until the project's chant is installed

        6 pass, 1 warn, 1 fail
      "
    `);
  });
});

// #430 (M2 of #428): behold draws nine lexicons and can aim four. The list is
// deliberately short and src/targets.ts names the cost of that discipline — a
// landed chant change leaves a stale omission "until someone notices", which
// happened once (#125). This is the line someone reads instead.
describe("the targets line (#430)", () => {
  const targetsFor = async (lexicons: string[]): Promise<DoctorCheck> => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: ${JSON.stringify(lexicons)}, environments: ["prod"] };`,
      "package.json": JSON.stringify({ name: "t", dependencies: { "@intentius/chant": "^0.61.0" } }),
      ...CHANT,
    });
    return by(await diagnose(dir, probes()), "targets");
  };

  it("passes when every declared lexicon can be aimed", async () => {
    const c = await targetsFor(["aws"]);
    expect(c.status).toBe("pass");
    expect(c.detail).toContain("aws can be aimed at an emulator");
  });

  it("does not warn about a lexicon that binds from chant.config by design", async () => {
    // k8s and temporal are not withheld, they are finished: they resolve their
    // target from chant.config, so there is nothing to override and nothing to
    // put in a picker. Warning about them would be noise on every project.
    const c = await targetsFor(["k8s", "temporal"]);
    expect(c.status).toBe("pass");
    expect(c.detail).toContain("bind from chant.config by design");
  });

  it("warns about a lexicon with neither a target nor a stated reason", async () => {
    const c = await targetsFor(["aws", "fictional"]);
    expect(c.status).toBe("warn");
    expect(c.detail).toContain("fictional");
    // And says it may be over-reporting: behold cannot ask whether chant can
    // route a lexicon, so a stale omission and a deliberate one look alike.
    expect(c.detail).toContain("correct if chant cannot route it either");
    expect(c.fix).toContain("SUBSTRATE_TARGET_VARS");
  });

  it("says so plainly when nothing is declared", async () => {
    const c = await targetsFor([]);
    expect(c.status).toBe("pass");
    expect(c.detail).toContain("nothing to aim");
  });
});

// #464: a root with chant.workspace.json is diagnosed from chant's own member
// list, and says what the picture will and won't draw.
describe("diagnose — a declared workspace", () => {
  const listing = (members: object[]): (() => Promise<import("./workspace.ts").WorkspaceRead>) => async () => ({
    ok: true,
    workspace: { name: "acme", root: "/w", file: "chant.workspace.json", chant: "0.95.0", members: members as never },
  });

  it("names the declaration, the drawn members, the unreadable ones and the ones never drawn", async () => {
    const dir = fixture({
      "chant.workspace.json": "{}",
      "api/chant.config.ts": "export default {};",
      "docs/README.md": "",
    });
    const members = [
      { name: "api", dir: "api", kind: "chant", abs: join(dir, "api"), reason: null, because: null },
      { name: "gone", dir: "gone", kind: "terraform", abs: join(dir, "gone"), reason: { code: "dir-missing", message: "no such directory" }, because: null },
      { name: "docs", dir: "docs", kind: "other", abs: join(dir, "docs"), reason: null, because: "prose" },
    ];
    const report = await diagnose(dir, probes({ readWorkspace: listing(members) }));
    const line = by(report, "project");
    expect(line.status).toBe("warn");
    expect(line.detail).toContain("chant workspace acme");
    expect(line.detail).toContain("1 of 3 members drawn: api (chant)");
    expect(line.detail).toContain("gone dir-missing: no such directory");
    expect(line.detail).toContain("listed, not drawn: docs (other)");
  });

  it("warns when .behold.json still lists members beside the declaration", async () => {
    const dir = fixture({
      "chant.workspace.json": "{}",
      ".behold.json": JSON.stringify({ members: [{ dir: "api", kind: "chant" }] }),
      "api/chant.config.ts": "export default {};",
    });
    const members = [{ name: "api", dir: "api", kind: "chant", abs: join(dir, "api"), reason: null, because: null }];
    const report = await diagnose(dir, probes({ readWorkspace: listing(members) }));
    expect(by(report, "project").status).toBe("warn");
    expect(by(report, "project").fix).toContain("Delete `members` from .behold.json");
  });

  // #489: terragucci ships a declaration with `members: []` for its gates. It
  // declares nothing to draw, so the directory is diagnosed as serve reads it.
  it("reads a declaration with no members as the directory it sits in, and does not crash", async () => {
    const dir = fixture({ "chant.workspace.json": "{}", "chant.config.ts": "export default {};" });
    const report = await diagnose(dir, probes({ readWorkspace: listing([]) }));
    const line = by(report, "project");
    expect(line.status).toBe("pass");
    expect(line.detail).toContain("chant.workspace.json (workspace acme) declares no members");
    expect(line.detail).toContain("chant project (chant.config.ts)");
  });

  it("reads a Terraform directory behind an empty declaration as Terraform", async () => {
    const dir = fixture({
      "chant.workspace.json": "{}",
      "envs/dev/main.tf": 'terraform {\n  required_version = ">= 1.6"\n}\nresource "aws_s3_bucket" "b" {\n  bucket = "b"\n}\n',
    });
    const report = await diagnose(dir, probes({ readWorkspace: listing([]) }));
    const line = by(report, "project");
    expect(line.detail).toContain("declares no members");
    expect(line.detail).toContain("a terraform member");
  });

  it("does not crash on a workspace whose members are all listed and never drawn", async () => {
    const dir = fixture({ "chant.workspace.json": "{}", "docs/README.md": "" });
    const members = [{ name: "docs", dir: "docs", kind: "other", abs: join(dir, "docs"), reason: null, because: "prose" }];
    const report = await diagnose(dir, probes({ readWorkspace: listing(members) }));
    expect(by(report, "project").detail).toContain("0 of 1 members drawn");
  });

  it("says a terragucci repo is applied by its pipeline, not that it lacks Ops", async () => {
    const dir = fixture({ "chant.workspace.json": "{}", "terragucci.yml": "binary: tofu\n", "chant.config.ts": "export default {};" });
    const report = await diagnose(dir, probes({ readWorkspace: listing([]) }));
    expect(by(report, "ops").status).toBe("pass");
    expect(by(report, "ops").detail).toContain("applied by its pipeline only");
  });

  it("fails with chant's reason when the declaration can't be listed", async () => {
    const dir = fixture({ "chant.workspace.json": "{}" });
    const report = await diagnose(
      dir,
      probes({ readWorkspace: async () => ({ ok: false, refusal: { error: "chant could not read the declaration: declaration-invalid", code: "declaration-invalid", remedy: "run chant workspace check" } }) }),
    );
    expect(report.ok).toBe(false);
    expect(report.checks).toHaveLength(1);
    expect(by(report, "project").detail).toContain("declaration-invalid");
  });
});

describe("tiersRetiredCheck (#470)", () => {
  it("warns where a .behold.json still carries tiers, and says what to declare instead", () => {
    const root = mkdtempSync(join(tmpdir(), "behold-doctor-tiers-"));
    try {
      expect(tiersRetiredCheck(root, [root])).toBeUndefined();
      mkdirSync(join(root, "app"));
      writeFileSync(join(root, "app", ".behold.json"), JSON.stringify({ tiers: { envVar: "T", values: ["a"] } }));
      const check = tiersRetiredCheck(root, [join(root, "app")]);
      expect(check).toMatchObject({ name: "tiers", status: "warn" });
      expect(check!.detail).toContain("app");
      expect(check!.fix).toContain("buildParams");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("executorRetiredCheck (#470)", () => {
  it("warns where a .behold.json still carries executor, and prints the chant.config.ts declaration", () => {
    const root = mkdtempSync(join(tmpdir(), "behold-doctor-executor-"));
    try {
      expect(executorRetiredCheck(root, [root])).toBeUndefined();
      mkdirSync(join(root, "app"));
      writeFileSync(join(root, "app", ".behold.json"), JSON.stringify({ executor: { prod: { forge: "github", workflow: "deploy-prod.yml" } } }));
      const check = executorRetiredCheck(root, [join(root, "app")]);
      expect(check).toMatchObject({ name: "executor", status: "warn" });
      expect(check!.detail).toContain("app (prod)");
      expect(check!.fix).toContain('{ name: "prod", executor: {"forge":"github","workflow":"deploy-prod.yml"} }');
      expect(check!.fix).toContain("0.124.47");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("the peers a real account needs (behold#1270)", () => {
  const present = { peers: [{ pkg: "@aws-sdk/credential-providers", version: "3.1189.0" }, { pkg: "@intentius/chant-lexicon-aws", version: "0.124.108" }], graph: { ok: true }, credentialSource: "profile dev (AWS_PROFILE), through the provider chain" };

  it("reports the three peers and the credential source, calling nothing", () => {
    const checks = indexPeerChecks(present);
    expect(checks.map((c) => [c.name, c.status])).toEqual([["credentials", "pass"], ["aws-lexicon", "pass"], ["graph-db", "pass"], ["credential-source", "pass"]]);
    expect(checks[3]!.detail).toContain("profile dev");
  });

  it("a missing peer gives one line naming it and the install command", () => {
    const checks = indexPeerChecks({ ...present, peers: [{ pkg: "@intentius/chant-lexicon-aws", version: "1" }] });
    const missing = checks.filter((c) => c.status !== "pass");
    expect(missing).toHaveLength(1);
    expect(missing[0]!.name).toBe("credentials");
    expect(missing[0]!.detail).toContain("@aws-sdk/credential-providers");
    expect(missing[0]!.fix).toBe("Run `npm i @aws-sdk/credential-providers` beside behold.");
  });

  it("diagnose carries the lines, after the member lines", async () => {
    const dir = fixture({
      "chant.config.ts": `export default { lexicons: [], environments: [] };`,
      ...CHANT,
    });
    const report = await diagnose(dir, probes({ indexPeers: async () => ({ ...present, graph: { ok: false } }) }));
    expect(by(report, "graph-db").status).toBe("warn");
    expect(by(report, "graph-db").fix).toContain("npm i -g @ladybugdb/core");
    expect(report.ok).toBe(true);
  });
});

describe("a repository served whole with estate roots (behold#1272)", () => {
  const ROOT = `terraform {}\nprovider "aws" {}\nresource "aws_s3_bucket" "b" {}\n`;
  const repoWithRoots = () =>
    fixture({
      "roots/a/main.tf": ROOT,
      "roots/a/estate.chdf.hcl": `estate = "a"\n`,
      "roots/b/main.tf": ROOT,
      "roots/b/estate.chdf.hcl": `estate = "b"\n`,
      "roots/c/main.tf": ROOT,
    });

  it("with no choudoufu on the path gives one line naming it", async () => {
    const report = await diagnose(repoWithRoots(), probes({ choudoufu: { version: () => undefined, liveCheck: async () => ({ ok: false, refusal: { error: "x", code: "x", remedy: "x" } } as never) } }));
    const lines = report.checks.filter((c) => c.name === "choudoufu");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ status: "warn", detail: expect.stringContaining("roots/a, roots/b") });
    expect(lines[0]!.detail).toContain("choudoufu");
    expect(lines[0]!.fix).toContain("Install choudoufu");
    expect(report.ok).toBe(true);
  });

  it("the terraform line counts only the roots read from files", async () => {
    const present = { lexicon: { pkg: "l", version: "1" }, parser: { pkg: "p", version: "1" }, from: "/x" };
    const report = await diagnose(repoWithRoots(), probes({ choudoufu: { version: () => undefined, liveCheck: async () => ({ ok: false } as never) }, terraform: { reader: () => present, roots: (d) => realRoots(d, { withoutEstateRoots: true }) } }));
    expect(by(report, "terraform").detail).toContain(".: 1 root (c)");
    expect(by(report, "project").detail).toContain("2 estate roots (roots/a, roots/b) are read as choudoufu members");
  });
});
