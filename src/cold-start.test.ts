// behold#1273: the cold-start stepper's read side: roots counted from the files, the declared
// instances with their owners, each root's platform needs behind one function, and the route.
// The stepper's decisions are web/cold-start-steps.test.js; its DOM is the smoke test's.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { COLD_START_ROUTES, NEEDS_ROOT_LIMIT, coldStartAnswer, hostedFindings, mountColdStart, nodesOf, readNeeds, rootsOf } from "./cold-start.ts";
import type { ResourceRow } from "./graph-db/rows.ts";

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-cold-start-"));
  const root = (name: string, tf: string) => {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, "main.tf"), tf);
  };
  root("net", `terraform {}\nprovider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\nresource "aws_s3_bucket" "assets" {}\n`);
  root("app", `terraform {}\nprovider "aws" {\n  region = "eu-west-1"\n}\nresource "aws_instance" "web" {}\nresource "random_pet" "name" {}\n`);
  return dir;
}

const row = (over: Partial<ResourceRow>): ResourceRow => ({
  key: "k", source: "engine", scopeKey: "engine/choudoufu/acme@net", version: "", id: "i", kind: "aws_vpc", lexicon: "choudoufu", listedType: "", location: "", nativeId: "", name: "", address: "aws_vpc.main", ownership: "", engineOwnership: "bound", attrs: "", tags: "", facts: "", observedAt: "", ...over,
});

describe("the files' half", () => {
  it("counts each root's resource blocks, and the aws ones, from the .tf files", () => {
    expect(rootsOf(repo()).sort((a, b) => (a.dir < b.dir ? -1 : 1))).toEqual([
      { dir: "app", blocks: 2, aws: 1, cloud: false, state: false },
      { dir: "net", blocks: 2, aws: 2, cloud: false, state: false },
    ]);
  });

  it("answers the roots, the types and regions the repository declares, and whether terragucci is configured", async () => {
    const dir = repo();
    const a = await coldStartAnswer(dir, async () => ({ resources: [] }));
    expect(a.declared).toMatchObject({ blocks: 4, aws: 3, regions: expect.arrayContaining(["us-east-1", "eu-west-1"]), types: expect.arrayContaining(["AWS::EC2::VPC", "AWS::S3::Bucket"]) });
    expect(a.declared.unmapped).toEqual([]);
    expect(a.terragucci).toEqual({ configured: false });
    expect(a.name).toBe(dir.split("/").pop());
    writeFileSync(join(dir, "terragucci.yml"), "binary: choudoufu\n");
    expect((await coldStartAnswer(dir, async () => ({ resources: [] }))).terragucci).toEqual({ configured: true, file: "terragucci.yml" });
  });

  it("says when a root names the hosted platform as its state backend and has no state file, and what a re-read finds", async () => {
    const dir = repo();
    writeFileSync(join(dir, "net", "main.tf"), `terraform {\n  cloud {\n    organization = "acme"\n  }\n}\nresource "aws_vpc" "main" {}\n`);
    const a = await coldStartAnswer(dir, async () => ({ resources: [] }));
    expect(a).toMatchObject({ cloud: true, state: false });
    expect(a.engine).toBeUndefined();
    writeFileSync(join(dir, "terragucci.yml"), "binary: choudoufu\n");
    const again = await coldStartAnswer(dir, async () => ({ resources: [] }), () => ({ added: [join(dir, "net")], engine: false }));
    expect(again.engine).toEqual({ found: false, restart: true, added: [join(dir, "net")] });
    expect((await coldStartAnswer(dir, async () => ({ resources: [] }), () => ({ added: [], engine: true }))).engine).toMatchObject({ found: true, restart: false });
    writeFileSync(join(dir, "net", "terraform.tfstate"), "{}");
    expect((await coldStartAnswer(dir, async () => ({ resources: [] }))).state).toBe(true);
  });

  it("lists the declared instances with their owner: the engine's nodes where choudoufu read a root, chant's otherwise", () => {
    const engine = row({});
    const chant = row({ source: "chant", scopeKey: "chant/net", kind: "Terraform::Resource", lexicon: "terraform", address: "aws_vpc.main", engineOwnership: "", ownership: "owned", attrs: JSON.stringify({ root: "net" }) });
    expect(nodesOf({ resources: [engine, chant] })).toEqual([{ address: "aws_vpc.main", root: "net", source: "engine", ownership: "bound" }]);
    expect(nodesOf({ resources: [chant] })).toEqual([{ address: "aws_vpc.main", root: "net", source: "chant", ownership: "owned" }]);
    // A variable, an output or a data block in chant's read is not an instance a marker can own.
    const blocks = ["Terraform::Variable", "Terraform::Output", "Terraform::Locals", "Terraform::Data", "Terraform::Module", "Terraform::Provider", "Terraform::Terraform"].map((kind) => row({ ...chant, kind, address: kind }));
    expect(nodesOf({ resources: [chant, ...blocks] })).toEqual([{ address: "aws_vpc.main", root: "net", source: "chant", ownership: "owned" }]);
    expect(nodesOf({ resources: [row({ source: "index", lexicon: "aws" })] })).toEqual([]);
  });
});

describe("the hosted-platform findings, behind one function", () => {
  const finding = { kind: "remote_state", file: "main.tf", line: 4, address: "data.terraform_remote_state.net", message: "reads a hosted workspace's state", replacement: "read the bucket", extra: "dropped" };

  it("reads the section choudoufu's live-check -json writes, an array of findings, and the section's own findings", () => {
    const want = [{ kind: "remote_state", file: "main.tf", line: 4, address: "data.terraform_remote_state.net", message: "reads a hosted workspace's state", replacement: "read the bucket" }];
    expect(hostedFindings({ hosted_service: { host: "app.example", findings: [finding] } })).toEqual(want);
    expect(hostedFindings([finding])).toEqual(want);
    expect(hostedFindings({ hostedService: { findings: [finding] } })).toEqual(want);
    expect(hostedFindings({ findings: [finding] })).toEqual(want);
  });

  it("reads what is missing as empty, and drops a finding with no message", () => {
    expect(hostedFindings({ instances: 3 })).toEqual([]);
    expect(hostedFindings(null)).toEqual([]);
    expect(hostedFindings("x")).toEqual([]);
    expect(hostedFindings({ hosted_service: { findings: [{ kind: "a" }, { message: "only a message" }, 7] } })).toEqual([{ kind: "", file: "", message: "only a message" }]);
  });
});

describe("each root's platform needs", () => {
  const roots = [{ dir: "net", blocks: 1, aws: 1, cloud: false, state: false }, { dir: "app", blocks: 1, aws: 1, cloud: false, state: false }];

  it("runs live-check -json . in each root and reads the document even when it exits non-zero", async () => {
    const asked: Array<[string[], string]> = [];
    const out = await readNeeds("/work/acme", roots, async (args, cwd) => {
      asked.push([args, cwd]);
      return { code: 1, stdout: JSON.stringify({ hosted_service: { findings: [{ kind: "module", file: "m.tf", message: "pulls a hosted module" }] } }), stderr: "" };
    });
    expect(asked).toEqual([[["live-check", "-json", "."], "/work/acme/net"], [["live-check", "-json", "."], "/work/acme/app"]]);
    expect(out[0]).toEqual({ root: "net", findings: [{ kind: "module", file: "m.tf", message: "pulls a hosted module" }] });
  });

  it("notes a root it could not read: no JSON, a choudoufu that is not there, a command that failed", async () => {
    const out = await readNeeds("/work/acme", [...roots, { dir: "x", blocks: 0, aws: 0, cloud: false, state: false }], async (_a, cwd) => {
      if (cwd.endsWith("net")) return { code: 2, stdout: "", stderr: "unknown command live-check\nusage" };
      if (cwd.endsWith("app")) throw new Error("spawn choudoufu ENOENT");
      return { code: 0, stdout: "not json", stderr: "" };
    });
    expect(out.map((o) => [o.root, o.findings.length, o.note])).toEqual([
      ["net", 0, "live-check exited 2: unknown command live-check"],
      ["app", 0, "choudoufu could not be run: spawn choudoufu ENOENT"],
      ["x", 0, "live-check printed no JSON"],
    ]);
  });

  it("asks at most the first roots, and says so", async () => {
    const many = Array.from({ length: NEEDS_ROOT_LIMIT + 3 }, (_, i) => ({ dir: `r${i}`, blocks: 1, aws: 1, cloud: false, state: false }));
    const out = await readNeeds("/w", many, async () => ({ code: 0, stdout: "{}", stderr: "" }));
    expect(out).toHaveLength(NEEDS_ROOT_LIMIT + 1);
    expect(out.at(-1)).toMatchObject({ root: "", note: expect.stringContaining("3 roots past") });
  });
});

describe("GET /api/cold-start", () => {
  const app = (over: Partial<Parameters<typeof mountColdStart>[1]> = {}) => {
    const dir = repo();
    const a = new Hono();
    mountColdStart(a, {
      projectDir: () => dir,
      rows: async () => ({ resources: [row({})] }),
      choudoufu: async () => ({ code: 0, stdout: JSON.stringify({ hosted_service: { findings: [{ message: "a hosted need" }] } }), stderr: "" }),
      ...over,
    });
    return a;
  };
  const get = async (a: Hono, path: string) => {
    const r = await a.request(path);
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };

  it("answers the files' half without running anything, and the needs only when asked", async () => {
    let ran = 0;
    const a = app({ choudoufu: async () => (ran++, { code: 0, stdout: "{}", stderr: "" }) });
    const plain = await get(a, "/api/cold-start");
    expect(plain.status).toBe(200);
    expect(plain.body.nodes).toEqual([{ address: "aws_vpc.main", root: "net", source: "engine", ownership: "bound" }]);
    expect(plain.body.needs).toBeUndefined();
    expect(ran).toBe(0);
    const asked = await get(a, "/api/cold-start?needs=1");
    expect(asked.body.needs).toHaveLength(2);
    expect(ran).toBe(2);
  });

  it("expands the roots and probes the engine again only when the page asks to read again", async () => {
    let calls = 0;
    const a = app({ reread: () => (calls++, { added: ["/work/acme/net"], engine: true }) });
    expect((await get(a, "/api/cold-start")).body.engine).toBeUndefined();
    expect(calls).toBe(0);
    const again = await get(a, "/api/cold-start?reread=1");
    expect(again.body.engine).toEqual({ found: true, restart: false, added: ["/work/acme/net"] });
    expect(calls).toBe(1);
  });

  it("says choudoufu is not available when the serve has no runner", async () => {
    const a = new Hono();
    const dir = repo();
    mountColdStart(a, { projectDir: () => dir, rows: async () => ({ resources: [] }) });
    const r = await get(a, "/api/cold-start?needs=1");
    expect(r.body.needs.every((n: { note: string }) => n.note === "choudoufu is not available to this serve")).toBe(true);
  });

  it("is refused on a public serve, and is a GET that acts nowhere", async () => {
    expect((await get(app({ public: true }), "/api/cold-start")).status).toBe(403);
    const a = app();
    expect(a.routes.every((r) => r.method === "GET")).toBe(true);
    expect(COLD_START_ROUTES.every((r) => r.method === "GET")).toBe(true);
    expect((await a.request("/api/cold-start", { method: "POST" })).status).toBe(404);
  });
});
