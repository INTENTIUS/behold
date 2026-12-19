import { describe, it, expect, afterAll } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTerragucci, terragucciValidator, TerragucciReadError, MAX_RUNS_PER_STAGE, attributeValues, VALUE_CAP } from "./terragucci-reports.ts";
import { deniedWords, TerragucciDenied, terragucciSource } from "./terragucci-source.ts";

// #490: the bundled bucket was written by terragucci's own code for its own
// example estate (example-terragucci-reports/README.md says how).
const REPO = join(import.meta.dirname, "..");
const BUCKET = join(REPO, "example-terragucci-reports");
const SCHEMAS = join(import.meta.dirname, "__fixtures__", "terragucci-schemas");
const ROOTS = ["dev", "staging", "prod"].flatMap((e) => ["platform", "email", "orders", "payments", "search"].map((s) => `envs/${e}/${s}`));

const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const scratch = (): string => {
  const d = mkdtempSync(join(tmpdir(), "behold-tg-reports-"));
  made.push(d);
  return d;
};
/** A copy of the bucket to break. */
const copy = (): string => {
  const d = join(scratch(), "bucket");
  cpSync(BUCKET, d, { recursive: true });
  return d;
};
/** A directory with @intentius/terragucci installed, carrying the schemas 0.4.4 ships. */
function withTerragucci(): string {
  const d = scratch();
  const pkg = join(d, "node_modules", "@intentius", "terragucci");
  mkdirSync(join(pkg, "dist"), { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@intentius/terragucci", version: "0.4.4", exports: { "./report.schema.json": "./dist/report.schema.json" } }));
  for (const f of ["report.schema.json", "report-index.schema.json", "estate.schema.json"]) cpSync(join(SCHEMAS, f), join(pkg, "dist", f));
  return d;
}
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof TerragucciReadError) return e.refusal;
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("readTerragucci over terragucci's example bucket (#490)", () => {
  it("takes each root's newest drift, plan and apply run, and terragucci's own waiting wave and counts", async () => {
    const r = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS, validator: terragucciValidator([withTerragucci()]) });
    expect(r.project).toBe("github.com/acme/shop");
    expect(r.validation).toEqual({ by: "schema", terragucci: "0.4.4" });

    // The newer of the two drift checks wins, for every root.
    const drift = r.roots["envs/staging/orders"]!.drift!;
    expect(drift.finished).toBe("2026-10-08T06:04:12.000Z");
    expect(drift.changes).toEqual([{ address: "module.service.aws_sqs_queue.jobs", action: "delete", type: "aws_sqs_queue", module: "module.service", attributes: [] }]);
    expect(r.roots["envs/prod/payments"]!.drift).toMatchObject({ status: "failed", error: expect.stringContaining("AccessDenied") });
    expect(r.roots["envs/dev/email"]!.drift!.changes).toEqual([]);

    // A plan holds only the roots its pull request changed.
    expect(r.roots["envs/dev/orders"]!.plan).toMatchObject({ pull_request: "12", changes: [{ action: "update", attributes: [{ path: "message_retention_seconds" }] }] });
    expect(r.roots["envs/prod/search"]!.plan).toMatchObject({ pull_request: "11", changes: [{ address: "module.service.aws_dynamodb_table.records[0]", action: "replace" }] });
    expect(r.roots["envs/prod/email"]!.plan).toBeUndefined();

    expect(r.roots["envs/staging/email"]!.apply).toMatchObject({ wave: 2, approval: "waiting" });
    expect(r.roots["envs/dev/email"]!.apply).toMatchObject({ wave: 1, approval: "not-required" });

    expect(r.waiting).toHaveLength(1);
    expect(r.waiting[0]).toMatchObject({
      wave: 2,
      from: "estate",
      since: "2026-10-08T09:31:00.000Z",
      destroys: ["envs/staging/email: module.service.aws_dynamodb_table.records[0] (delete)"],
    });
    expect(r.waiting[0]!.command).toBe(`npx terragucci approve wave-2 --plan ${r.waiting[0]!.set_digest}`);
    expect(r.estate).toEqual({ generated: "2026-10-08T10:00:00.000Z", html: "estate.html", drifted: 1, failed: 1, waiting: 1, status: "ok" });
    // One GET per run read. The older drift check is never opened: the newer
    // one holds every root. Both plans and both waves are, since prod's roots
    // have neither and the read looks a little further for them.
    expect(r.reports).toBe(5);
  });

  it("checks structurally when terragucci is not installed, and says so", async () => {
    const r = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS, validator: terragucciValidator([scratch()]) });
    expect(r.validation).toEqual({ by: "structural" });
  });

  it("reads a project directory too, and finds the waiting wave from the index without an estate.json", async () => {
    const r = await readTerragucci(terragucciSource(join(BUCKET, "github.com/acme/shop")), { roots: ROOTS });
    expect(r.estate).toBeUndefined();
    expect(r.waiting.map((w) => [w.wave, w.from])).toEqual([[2, "index"]]);
    expect(r.roots["envs/staging/orders"]!.drift!.report).toBe("2026/10/5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f/tf-drift/report.html");
  });

  it("takes the waiting waves from the index when estate.json is older than the newest run (behold#571)", async () => {
    // The demo loop runs terragucci estate once a cycle: the page it wrote
    // said nothing waits, and a wave of a later run waits now.
    const d = copy();
    const estate = JSON.parse(readFileSync(join(d, "estate.json"), "utf8"));
    estate.generated = "2026-10-08T05:00:00.000Z";
    for (const p of estate.projects) p.waiting = [];
    writeFileSync(join(d, "estate.json"), JSON.stringify(estate));
    const r = await readTerragucci(terragucciSource(d), { roots: ROOTS });
    expect(r.waiting.map((w) => [w.wave, w.from])).toEqual([[2, "index"]]);
    expect(r.estate).toMatchObject({ generated: "2026-10-08T05:00:00.000Z", waiting: 0, behind: true });
  });

  it("reads through the operator's aws CLI for an s3:// source, one cp per object", async () => {
    const asked: string[] = [];
    const aws = async (args: string[]) => {
      asked.push(args[2]!);
      const key = args[2]!.replace("s3://acme-reports/shop/", "");
      try {
        return { code: 0, stdout: readFileSync(join(BUCKET, key), "utf8"), stderr: "" };
      } catch {
        return { code: 1, stdout: "", stderr: "An error occurred (404) when calling the HeadObject operation: Not Found" };
      }
    };
    const r = await readTerragucci(terragucciSource("s3://acme-reports/shop", { aws }), { roots: ROOTS });
    expect(r.source).toBe("s3://acme-reports/shop");
    expect(asked[0]).toBe("s3://acme-reports/shop/index.json");
    expect(asked).toContain("s3://acme-reports/shop/estate.json");
    expect(asked.every((a) => /\/(index|report|estate)\.json$/.test(a))).toBe(true);
  });

  it("refuses with the aws CLI's words when the bucket can't be read", async () => {
    const aws = async () => ({ code: 1, stdout: "", stderr: "An error occurred (AccessDenied) when calling the GetObject operation: Access Denied" });
    const r = await refusal(readTerragucci(terragucciSource("s3://acme-reports", { aws })));
    expect(r.code).toBe("terragucci-report");
    expect(r.error).toContain("AccessDenied");
    expect(r.remedy).toContain("GetObject");
  });

  it("refuses a directory with no index.json", async () => {
    const r = await refusal(readTerragucci(terragucciSource(scratch())));
    expect(r.error).toContain("has no index.json");
  });

  it("refuses an index written to another schema, by name", async () => {
    const d = copy();
    writeFileSync(join(d, "index.json"), JSON.stringify({ schema: "terragucci.report-index/v2", reports: [] }));
    const r = await refusal(readTerragucci(terragucciSource(d)));
    expect(r.error).toContain('its schema is "terragucci.report-index/v2", not terragucci.report-index/v1');
  });

  it("refuses a report the schema rejects, naming the schema and the field", async () => {
    const d = copy();
    const key = join(d, "github.com/acme/shop/2026/10/c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1/tf-plan/report.json");
    const doc = JSON.parse(readFileSync(key, "utf8"));
    doc.roots[0].status = "exploded";
    writeFileSync(key, JSON.stringify(doc));
    const schema = await refusal(readTerragucci(terragucciSource(d), { roots: ROOTS, validator: terragucciValidator([withTerragucci()]) }));
    expect(schema.error).toContain("report.schema.json rejects it: /roots/0/status");
    const plain = await refusal(readTerragucci(terragucciSource(d), { roots: ROOTS, validator: terragucciValidator([scratch()]) }));
    expect(plain.error).toContain("root 0 lacks path, status or changes");
    expect(plain.remedy).toContain("Install @intentius/terragucci");
  });

  it("asks which project when the index holds several and none is the checkout's", async () => {
    const d = copy();
    const index = JSON.parse(readFileSync(join(d, "index.json"), "utf8"));
    index.reports.push({ ...index.reports[0], project: "github.com/acme/other", path: "github.com/acme/other/x" });
    writeFileSync(join(d, "index.json"), JSON.stringify(index));
    const r = await refusal(readTerragucci(terragucciSource(d)));
    expect(r.remedy).toBe("Name one with --terragucci-project: github.com/acme/other, github.com/acme/shop.");
    const picked = await readTerragucci(terragucciSource(d), { checkoutProject: "github.com/acme/shop", roots: ROOTS });
    expect(picked.project).toBe("github.com/acme/shop");
  });

  it("stops looking for a root's newest plan after a bounded number of runs", async () => {
    const d = copy();
    const index = JSON.parse(readFileSync(join(d, "index.json"), "utf8"));
    const plan = index.reports.find((r: { stage: string }) => r.stage === "tf-plan");
    for (let i = 0; i < 40; i++) index.reports.push({ ...plan, finished: `2026-09-${String(1 + (i % 28)).padStart(2, "0")}T00:00:00.000Z`, path: `${plan.path}-old-${i}` });
    writeFileSync(join(d, "index.json"), JSON.stringify(index));
    const reads: string[] = [];
    const src = terragucciSource(d);
    const counting = { ...src, read: (k: string) => (reads.push(k), src.read(k)) };
    await readTerragucci(counting, { roots: ROOTS });
    expect(reads.filter((k) => k.includes("tf-plan")).length).toBe(MAX_RUNS_PER_STAGE);
  });
});

describe("an s3:// source in a job, with credentials in the environment (#491)", () => {
  it("signs its own GETs and needs no aws CLI", async () => {
    const asked: string[] = [];
    const fetchFn = async (url: string, init: { headers: Record<string, string> }) => {
      asked.push(url);
      expect(init.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIATEST\//);
      const key = url.replace("http://floci:4566/acme-reports/shop/", "");
      try {
        return { ok: true, status: 200, text: async () => readFileSync(join(BUCKET, key), "utf8") };
      } catch {
        return { ok: false, status: 404, text: async () => "" };
      }
    };
    const env = { AWS_ACCESS_KEY_ID: "AKIATEST", AWS_SECRET_ACCESS_KEY: "s", AWS_ENDPOINT_URL: "http://floci:4566" };
    const r = await readTerragucci(terragucciSource("s3://acme-reports/shop", { env, fetch: fetchFn as never }), { roots: ROOTS });
    expect(r.project).toBe("github.com/acme/shop");
    expect(asked[0]).toBe("http://floci:4566/acme-reports/shop/index.json");
  });
});

describe("an http(s) source that answers 403 (#537)", () => {
  const src = (status: number) =>
    terragucciSource("https://reports.example.com/shop", { fetch: (async () => ({ ok: status === 200, status, text: async () => "" })) as never });

  it("throws the permission error, as an s3:// source does (#523)", async () => {
    const e = await src(403).read("audit.jsonl").catch((x) => x);
    expect(e).toBeInstanceOf(TerragucciDenied);
    expect(e.url).toBe("https://reports.example.com/shop/audit.jsonl");
    expect(e.message).toContain("not readable with these credentials (403)");
    expect(deniedWords(e, "the audit timeline")).toMatch(/not readable with these credentials, so the audit timeline is not shown/);
  });

  it("still reads a 404 as absent", async () => {
    expect(await src(404).read("audit.jsonl")).toBeUndefined();
  });
});

describe("terragucciValidator is looked up per read (#500)", () => {
  /** Install `@intentius/terragucci` into `d` at `version`, with the fixture schemas. */
  const install = (d: string, version: string) => {
    const pkg = join(d, "node_modules", "@intentius", "terragucci");
    mkdirSync(join(pkg, "dist"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@intentius/terragucci", version, exports: { "./report.schema.json": "./dist/report.schema.json" } }));
    for (const f of ["report.schema.json", "report-index.schema.json", "estate.schema.json"]) cpSync(join(SCHEMAS, f), join(pkg, "dist", f));
    return pkg;
  };

  it("picks up an install between two reads, and an upgrade after it", async () => {
    const d = scratch();
    const first = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS, validator: terragucciValidator([d]) });
    expect(first.validation).toEqual({ by: "structural" });

    const pkg = install(d, "0.4.4");
    const second = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS, validator: terragucciValidator([d]) });
    expect(second.validation).toEqual({ by: "schema", terragucci: "0.4.4" });

    // An upgrade in place: same path, new files. The mtime is moved on
    // explicitly, since a rewrite can land inside the same millisecond.
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@intentius/terragucci", version: "0.5.0", exports: { "./report.schema.json": "./dist/report.schema.json" } }));
    const later = new Date(Date.now() + 5_000);
    utimesSync(join(pkg, "package.json"), later, later);
    const third = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS, validator: terragucciValidator([d]) });
    expect(third.validation).toEqual({ by: "schema", terragucci: "0.5.0" });
  });

  it("reuses the compiled schemas while the package is unchanged", () => {
    const d = scratch();
    install(d, "0.4.4");
    expect(terragucciValidator([d])).toBe(terragucciValidator([d]));
  });
});

describe("an attribute's values, for the kiosk's popover (behold#571)", () => {
  it("keeps the path, the before and after, and whether the after is known only after apply", () => {
    expect(attributeValues({ path: "input", before: 8080, after: 9090 })).toEqual({ path: "input", before: 8080, after: 9090 });
    expect(attributeValues({ path: "input", before: "a", unknown: true })).toEqual({ path: "input", before: "a", unknown: true });
    expect(attributeValues({ path: "tags", after: null })).toEqual({ path: "tags", after: null });
  });

  it("leaves out a value too long to carry, and says so", () => {
    const big = "x".repeat(VALUE_CAP + 1);
    expect(attributeValues({ path: "policy", before: big, after: "short" })).toEqual({ path: "policy", after: "short", long: true });
  });

  it("serves the values of terragucci's example plan, never a sensitive one", async () => {
    const r = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS });
    expect(r.roots["envs/prod/search"]!.plan!.changes[0]!.attributes).toEqual([{ path: "hash_key", before: "id", after: "sku" }]);
    for (const root of Object.values(r.roots)) for (const run of Object.values(root)) for (const c of run!.changes) for (const a of c.attributes ?? []) expect(a).not.toHaveProperty("sensitive");
  });
});

// behold#1308: each root's policy, and the waves terragucci refused for policy, as one PolicyView each.
describe("policy in terragucci 0.4.67's reports (behold#1308)", () => {
  const POLICY = join(import.meta.dirname, "__fixtures__", "terragucci-policy");
  /** @intentius/terragucci 0.4.67 installed, with its report schema (minor 53). */
  function with0467(): string {
    const d = scratch();
    const pkg = join(d, "node_modules", "@intentius", "terragucci");
    mkdirSync(join(pkg, "dist"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@intentius/terragucci", version: "0.4.67", exports: { "./report.schema.json": "./dist/report.schema.json" } }));
    for (const f of ["report.schema.json", "report-index.schema.json", "estate.schema.json"]) cpSync(join(SCHEMAS, f), join(pkg, "dist", f));
    return d;
  }
  const read = (project: string) => readTerragucci(terragucciSource(POLICY), { project, roots: ["envs/prod/vpc"], validator: terragucciValidator([with0467()]) });

  it("engine chant: the wave refused, every denial hard-mandatory, no override, one rule paired with its messages", async () => {
    const r = await read("forge.example/demo/chant-hard");
    expect(r.validation).toEqual({ by: "schema", terragucci: "0.4.67" });
    const apply = r.roots["envs/prod/vpc"]!.apply!;
    expect(apply.planDigest).toBe(`jcs1-sha256:${"2".repeat(64)}`);
    expect(apply.policy).toMatchObject({
      root: "envs/prod/vpc",
      engine: "chant",
      result: "denied",
      rules: ["no-public-subnets"],
      hardMandatory: ["no-public-subnets"],
      source: { kind: "report", stage: "tf-apply", wave: 1, commit: "c".repeat(40) },
      override: { state: "cannot" },
    });
    expect(apply.policy!.override.command).toBeUndefined();
    // One rule: every denial is that rule's.
    expect(apply.policy!.denials).toEqual([
      { rule: "no-public-subnets", resource: "aws_subnet.public", message: "subnet aws_subnet.public maps public IPs" },
      { rule: "no-public-subnets", resource: "aws_subnet.edge", message: "subnet aws_subnet.edge maps public IPs" },
    ]);
    // A warning's rule is never named: the report's rules are the ones that denied.
    expect(apply.policy!.warnings).toEqual([{ rule: null, resource: "aws_vpc.main", message: "flow logs are off" }]);
    expect(r.refusedByPolicy).toEqual([
      expect.objectContaining({ wave: 1, commit: "c".repeat(40), roots: ["envs/prod/vpc"], hardMandatory: ["no-public-subnets"], report: expect.stringMatching(/tf-apply-wave-1\/report\.html$/) }),
    ]);
    expect(r.refusedByPolicy![0]!.policies["envs/prod/vpc"]).toEqual(apply.policy);
  });

  it("engine conftest: the wave refused, overridable, and two rules left unpaired", async () => {
    const r = await read("forge.example/demo/conftest-override");
    const policy = r.roots["envs/prod/vpc"]!.apply!.policy!;
    expect(policy).toMatchObject({ engine: "conftest", result: "denied", rules: ["s3.public", "s3.versioning"], hardMandatory: [], override: { state: "unknown" } });
    // Two rules: the report does not say which message is whose, so no denial names one.
    expect(policy.denials).toEqual([
      { rule: null, resource: "aws_s3_bucket.logs", message: "bucket aws_s3_bucket.logs is public" },
      { rule: null, resource: "aws_s3_bucket.logs", message: "bucket aws_s3_bucket.logs has no versioning" },
    ]);
    expect(r.refusedByPolicy).toEqual([expect.objectContaining({ wave: 1, hardMandatory: [] })]);
  });

  it("engine opa: an override stands, and no wave was refused", async () => {
    const r = await read("forge.example/demo/opa-overridden");
    const policy = r.roots["envs/prod/vpc"]!.apply!.policy!;
    expect(policy).toMatchObject({ engine: "opa", result: "denied", rules: ["sg.ssh"], override: { state: "overridden", line: "Overridden by dana. The override is bound to this plan and these rules." } });
    expect(r.refusedByPolicy).toBeUndefined();
  });

  it("/api/terragucci's policies: each root's newest verdict, and the refused waves", async () => {
    const { policyAnswer } = await import("./terragucci-view.ts");
    const r = await read("forge.example/demo/chant-hard");
    const a = policyAnswer(r);
    expect(a.policies).toEqual([r.roots["envs/prod/vpc"]!.apply!.policy]);
    expect(a.refusedByPolicy).toEqual(r.refusedByPolicy);
    expect(policyAnswer({ roots: {} })).toEqual({});
  });

  it("a report with no policy gives a root no policy", async () => {
    const r = await readTerragucci(terragucciSource(BUCKET), { roots: ROOTS, validator: terragucciValidator([withTerragucci()]) });
    expect(Object.values(r.roots).some((x) => x.plan?.policy || x.apply?.policy || x.drift?.policy)).toBe(false);
    expect(r.refusedByPolicy).toBeUndefined();
  });
});
