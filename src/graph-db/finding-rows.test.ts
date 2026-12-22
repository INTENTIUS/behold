// Policy findings in the graph database: the rows a check becomes, behold's questions over them on
// the real engine, and the serve and the export carrying them.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GraphIR } from "@intentius/chant";
import { ExportRefusal, runExport } from "../export.ts";
import type { ReadyMadeResult } from "../folder-page/policy-run.ts";
import { checkPlanPolicy, type PolicyCheckResult } from "../policy-check.ts";
import { fromLocalCheck } from "../policy-view.ts";
import { createApp } from "../server.ts";
import { GraphDb } from "./db.ts";
import { realLadybug } from "./fake-lbug.ts";
import { findingRows } from "./finding-rows.ts";
import { FINDING_TEMPLATES, withFindingTemplates } from "./finding-templates.ts";
import { rowsFromFile, type GraphDbFile } from "./graphdb-file.ts";
import type { LbugModule } from "./peer.ts";
import { PolicyChecks } from "./policy-checks.ts";
import { finishRows, rowsFromChantIr, type LoadedRows } from "./rows.ts";
import { chantCatalog, expandTemplate } from "./templates.ts";

const FIXTURE = join(import.meta.dirname, "..", "__fixtures__", "plan-policy");
const SECRET = "hunter2-s3cr3t";
const readAt = "2026-12-21T12:00:00.000Z";

const made: string[] = [];
const temp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "behold-findings-"));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
afterEach(() => {
  delete process.env.BEHOLD_CHANT_BIN;
});

/** A chant IR over Terraform roots: `[root, block path]` nodes, and edges between their `root/path` names. */
function ir(nodes: Array<[string, string, string?]>, edges: Array<[string, string]> = []): { ir: GraphIR; members: string[] } {
  const id = (s: string) => `${s.slice(0, s.indexOf("/"))}/${s}`;
  return {
    ir: {
      version: 1,
      nodes: nodes.map(([root, path, kind]) => ({ id: `${root}/${root}/${path}`, kind: kind ?? "Terraform::Resource", lexicon: "terraform", attrs: { root, address: path.split("/").pop()! } })),
      edges: edges.map(([from, to]) => ({ from: id(from), to: id(to), kind: "ref" })),
      groups: {},
    } as GraphIR,
    members: [...new Set(nodes.map((n) => n[0]))],
  };
}
const rowsOf = (g: ReturnType<typeof ir>): LoadedRows => finishRows(rowsFromChantIr(g.ir, { members: g.members, readAt, from: "x" }));

const result = (over: Partial<PolicyCheckResult> = {}): PolicyCheckResult => ({ plan: "plans/dev.json", policy: "policy", checkedAt: readAt, denials: [], warnings: [], declared: [], ...over });
const f = (rule: string, resource: string, message = `${resource} breaks ${rule}`) => ({ rule, resource, message });

const PP = () => ir([["pp", "local_sensitive_file.db"], ["pp", "local_file.readme"], ["pp", "random_pet.name"], ["pp", "var.password", "Terraform::Variable"]], [["pp/local_sensitive_file.db", "pp/var.password"]]);
const VERDICT = {
  denials: [f("no-plain-password", "local_sensitive_file.db", `local_sensitive_file.db writes password=${SECRET}`), f("gone", "local_file.elsewhere")],
  warnings: [f("file-mode", "local_file.readme")],
};

describe("a check as rows", () => {
  it("flags the resource, keeps an address that matches none without an edge, and holds no sensitive value", async () => {
    // The real check over the fixture's plan, with only chant's answer stubbed, and that answer quoting the secret.
    const a = await checkPlanPolicy(FIXTURE, { plan: "plans/dev.json", policy: "policy" }, { chantVersion: () => "0.124.129", transport: { run: async () => ({ status: 0, stdout: JSON.stringify(VERDICT), stderr: "" }) } as never, now: () => new Date(readAt) });
    if (!a.ok) throw new Error(a.refusal.error);
    const before = rowsOf(PP());
    const rows = findingRows(a.result, before);
    expect(rows.findings).toEqual([
      {
        id: "plans/dev.json|policy|deny|no-plain-password|local_sensitive_file.db",
        rule: "no-plain-password",
        ruleFile: "policy/no-plain-password.ts",
        outcome: "deny",
        message: "local_sensitive_file.db writes (sensitive value)",
        address: "local_sensitive_file.db",
        plan: "plans/dev.json",
        policy: "policy",
        root: "pp/pp/",
        matched: true,
        unmatchedWhy: "",
        checkedAt: readAt,
      },
      expect.objectContaining({ rule: "gone", outcome: "deny", address: "local_file.elsewhere", matched: false, unmatchedWhy: "no card on the graph is this resource" }),
      expect.objectContaining({ rule: "file-mode", outcome: "warn", matched: true }),
    ]);
    expect(rows.flags!.map((x) => x.resource)).toEqual(["pp/pp/local_sensitive_file.db", "pp/pp/local_file.readme"]);
    expect(JSON.stringify(rows)).not.toContain(SECRET);
    expect(rows.sources.at(-1)).toMatchObject({ source: "policy", nodes: 3, edges: 2, readAt, from: "plans/dev.json against policy" });
    expect(before.findings).toBeUndefined();
  });

  it("goes to the instance's node when the graph holds it, else to its block's, by module path, never by the bare address", () => {
    const rows = rowsOf(ir([["prod", "aws_eip.pool"], ["prod", "module.app/aws_eip.pool"], ["prod", "module.app[0]/aws_eip.pool[1]"]]));
    const got = findingRows(result({ denials: [f("r", "module.app[0].aws_eip.pool[1]"), f("r", "module.app[0].aws_eip.pool[2]"), f("r", "aws_eip.pool[0]")] }), rows);
    expect(got.flags!.map((x) => x.resource)).toEqual(["prod/prod/module.app[0]/aws_eip.pool[1]", "prod/prod/module.app/aws_eip.pool", "prod/prod/aws_eip.pool"]);
  });

  it("with several roots, uses the one that holds what the plan declares, and says so when none can be told", () => {
    const rows = rowsOf(ir([["dev", "aws_vpc.main"], ["prod", "aws_vpc.main"], ["prod", "aws_eip.nat"]]));
    expect(findingRows(result({ denials: [f("r", "aws_vpc.main")], declared: ["aws_eip.nat", "aws_vpc.main"] }), rows).flags).toEqual([expect.objectContaining({ resource: "prod/prod/aws_vpc.main" })]);
    const unclear = findingRows(result({ denials: [f("r", "aws_vpc.main")], declared: ["aws_vpc.main"] }), rows);
    expect(unclear.flags).toEqual([]);
    expect(unclear.findings![0]).toMatchObject({ matched: false, root: "", unmatchedWhy: "the plan's root could not be told from the roots on the graph" });
  });

  it("a check that ran again replaces its own findings and no other check's, and one that passes still shows as a source", () => {
    const other = result({ plan: "./plans/other.json", warnings: [f("w", "random_pet.name")] });
    let rows = findingRows(other, findingRows(result({ denials: [f("r", "random_pet.name", "one"), f("r", "random_pet.name", "two")] }), rowsOf(PP())));
    expect(rows.findings!.map((x) => x.id)).toEqual(["plans/dev.json|policy|deny|r|random_pet.name", "plans/dev.json|policy|deny|r|random_pet.name#2", "plans/other.json|policy|warn|w|random_pet.name"]);
    rows = findingRows(result(), rows);
    expect(rows.findings!.map((x) => x.plan)).toEqual(["plans/other.json"]);
    expect(rows.flags).toHaveLength(1);
    expect(rows.sources.filter((s) => s.source === "policy").map((s) => [s.from, s.nodes])).toEqual([["plans/other.json against policy", 1], ["plans/dev.json against policy", 0]]);
  });

  it("takes the folder page's result as it is", () => {
    const page: ReadyMadeResult = { denials: [f("r", "random_pet.name")], warnings: [], declared: ["random_pet.name"], changes: {} };
    expect(findingRows({ plan: "p.json", policy: "aws", checkedAt: readAt, ...page }, rowsOf(PP())).flags).toHaveLength(1);
  });

  it("takes the view the check's route answers, to the same rows", () => {
    const check = result({ denials: [f("r", "random_pet.name")], ruleFiles: { r: "policy/r.ts" } });
    expect(findingRows(fromLocalCheck(check), rowsOf(PP()))).toEqual(findingRows(check, rowsOf(PP())));
  });
});

describe("the checks a serve holds", () => {
  it("one verdict per plan and policy; a refusal drops it, another project drops all, the oldest goes past the cap", () => {
    const held = new PolicyChecks(2);
    held.record("/p", result({ plan: "/p/plans/dev.json" }));
    held.record("/p", result());
    expect(held.for("/p").results.map((r) => r.plan)).toEqual(["plans/dev.json"]);
    const at = held.for("/p").revision;
    held.drop("/p", "plans/dev.json", "");
    expect(held.for("/p").results).toEqual([]);
    for (const plan of ["a", "b", "c"]) held.record("/p", result({ plan }));
    expect(held.for("/p").results.map((r) => r.plan)).toEqual(["b", "c"]);
    expect(held.for("/p").revision).toBeGreaterThan(at);
    expect(held.for("/other").results).toEqual([]);
    held.record("/other", result());
    expect(held.for("/p").results).toEqual([]);
  });
});

const peer = await realLadybug();

/**
 * One estate, by hand. In prod: dns -> lb -> web -> sg (denied) and web -> role (denied); bucket (warned) <- job;
 * a cycle x <-> y; lone alone. A denial on no node. In dev, never checked: aws_vpc.main.
 */
function estate(): LoadedRows {
  const p = (n: string): [string, string] => ["prod", `aws_x.${n}`];
  const e = (a: string, b: string): [string, string] => [`prod/aws_x.${a}`, `prod/aws_x.${b}`];
  const rows = rowsOf(
    ir([...["dns", "lb", "web", "sg", "role", "bucket", "job", "x", "y", "lone"].map(p), ["prod", "var.n", "Terraform::Variable"], ["dev", "aws_vpc.main"]], [e("dns", "lb"), e("dns", "web"), e("lb", "web"), e("web", "sg"), e("web", "role"), e("job", "bucket"), e("x", "y"), e("y", "x")]),
  );
  return findingRows(
    result({
      declared: ["aws_x.sg"],
      denials: [f("open-ssh", "aws_x.sg"), f("wide-role", "aws_x.role"), f("open-ssh", "aws_x.gone"), f("cyclic", "aws_x.x")],
      warnings: [f("no-tags", "aws_x.bucket"), f("no-tags", "aws_x.sg")],
    }),
    rows,
  );
}
const k = (n: string) => `prod/prod/aws_x.${n}`;

describe.runIf(peer.ok)("behold's questions, on the real engine", () => {
  let db: GraphDb;
  beforeAll(async () => {
    db = await GraphDb.build((peer as { lbug: LbugModule }).lbug, estate(), temp());
  });
  afterAll(async () => db?.close());
  const run = (name: string, inputs: Record<string, string> = {}) => {
    const x = expandTemplate(withFindingTemplates(chantCatalog(), estate()).templates, name, undefined, inputs);
    return db.query(x.query, x.params);
  };

  it("each is read-only and binds, and is listed only while a finding is loaded", async () => {
    for (const t of FINDING_TEMPLATES) expect(await db.refusal(t.query), t.name).toBeUndefined();
    expect(withFindingTemplates(chantCatalog(), {}).templates).toEqual(chantCatalog().templates);
    expect(withFindingTemplates(chantCatalog(), { findings: [] }).templates).toEqual(chantCatalog().templates);
    // A check that found nothing leaves the one question whose answer is that nothing is denied.
    const clean = withFindingTemplates(chantCatalog(), { findings: [], sources: [{ scopeKey: "policy/policy/plans/prod.json" }] as never });
    expect(clean.templates.slice(chantCatalog().templates.length).map((t) => t.name)).toEqual(["findings-denied"]);
  });

  it("findings-denied: the denial most depend on first, one off the graph last", async () => {
    const a = await run("findings-denied");
    expect(a.rows.map((r) => [r.key, r.rule, r.address, r.dependents])).toEqual([
      [k("sg"), "open-ssh", "aws_x.sg", 3],
      [k("role"), "wide-role", "aws_x.role", 3],
      [k("x"), "cyclic", "aws_x.x", 1],
      [null, "open-ssh", "aws_x.gone", 0],
    ]);
    expect(a.rows[3]).toMatchObject({ notOnGraph: "no card on the graph is this resource", finding: "plans/dev.json|policy|deny|open-ssh|aws_x.gone" });
    expect(a.keys).toEqual([k("sg"), k("role"), k("x")]);
  });

  it("finding-affects: the flagged resource and what refers to it, nearest first", async () => {
    const a = await run("finding-affects", { finding: "plans/dev.json|policy|deny|open-ssh|aws_x.sg" });
    expect(a.rows.map((r) => [r.key, r.hops])).toEqual([[k("sg"), 0], [k("web"), 1], [k("dns"), 2], [k("lb"), 2]]);
    // A value is a parameter: text that would close the string finds nothing.
    expect((await run("finding-affects", { finding: "x'}) MATCH (n) RETURN n //" })).rows).toEqual([]);
  });

  it("denied-dependents: every pair of a dependent and the denied resource, both as graph keys", async () => {
    const a = await run("denied-dependents");
    expect(a.rows.map((r) => [r.key, r["denied.key"], r.hops, r.rules])).toEqual([
      [k("web"), k("role"), 1, ["wide-role"]],
      [k("web"), k("sg"), 1, ["open-ssh"]],
      [k("y"), k("x"), 1, ["cyclic"]],
      [k("dns"), k("role"), 2, ["wide-role"]],
      [k("dns"), k("sg"), 2, ["open-ssh"]],
      [k("lb"), k("role"), 2, ["wide-role"]],
      [k("lb"), k("sg"), 2, ["open-ssh"]],
    ]);
    expect([...a.keys].sort()).toEqual(["dns", "lb", "role", "sg", "web", "x", "y"].map(k));
  });

  it("no-findings: only resources of the checked root with nothing on them or under them", async () => {
    expect((await run("no-findings")).rows.map((r) => r.key)).toEqual([k("lone")]);
  });

  it("findings-by-rule: a count per rule and outcome, with the resources", async () => {
    const a = await run("findings-by-rule");
    expect(a.rows.map((r) => [r.rule, r.outcome, r.findings, [...(r["resource.key"] as string[])].sort()])).toEqual([
      ["open-ssh", "deny", 2, [k("sg")]],
      ["cyclic", "deny", 1, [k("x")]],
      ["wide-role", "deny", 1, [k("role")]],
      ["no-tags", "warn", 2, [k("bucket"), k("sg")]],
    ]);
  });
});

/** A copy of the fixture project, and a fake chant that prints whatever `verdict.json` holds, or fails without it. */
function served(): { dir: string; verdict: (v: unknown) => void; cfg: Parameters<typeof createApp>[0] } {
  const dir = temp();
  cpSync(FIXTURE, dir, { recursive: true });
  const chant = temp();
  writeFileSync(join(chant, "package.json"), JSON.stringify({ name: "@intentius/chant", version: "0.124.129" }));
  writeFileSync(join(chant, "chant.js"), `process.stdin.resume().on("end",()=>process.stdout.write(require("fs").readFileSync(${JSON.stringify(join(chant, "verdict.json"))},"utf8")));`);
  process.env.BEHOLD_CHANT_BIN = join(chant, "chant.js");
  const graph = { readChant: async () => ({ ...PP(), from: "x" }), members: () => [], env: { BEHOLD_INDEX_DIR: join(dir, "none") }, dbDir: temp(), git: () => { throw new Error("not a git repository"); } };
  return { dir, verdict: (v) => writeFileSync(join(chant, "verdict.json"), JSON.stringify(v)), cfg: { projectDir: dir, port: 0, graph } };
}

describe("on a serve", () => {
  it.runIf(peer.ok)("the pane answers about a check once it has run, follows a re-run, and lets a refused one go", async () => {
    const s = served();
    s.verdict(VERDICT);
    const app = createApp(s.cfg);
    const get = async (path: string, q: Record<string, string> = {}) => {
      const res = await app.request(`${path}?${new URLSearchParams(q)}`);
      return { status: res.status, body: (await res.json()) as Record<string, any> };
    };
    const names = async () => (await get("/api/graphdb/templates")).body.templates.filter((t: { origin: string }) => t.origin === "behold").map((t: { name: string }) => t.name);
    const check = () => get("/api/policy/check", { plan: "plans/dev.json" });

    expect(await names()).toEqual([]);
    expect((await get("/api/graphdb/template", { name: "findings-denied" })).body.code).toBe("template-no-findings");

    expect((await check()).status).toBe(200);
    expect((await get("/api/graphdb")).body).toMatchObject({ counts: { findings: 3 }, tables: ["Resource", "CloudId", "KNOWN_AS", "REF", "Finding", "FLAGS"] });
    expect(await names()).toEqual(FINDING_TEMPLATES.map((t) => t.name));
    const denied = await get("/api/graphdb/template", { name: "findings-denied" });
    expect(denied.body.rows.map((r: { rule: string }) => r.rule)).toEqual(["gone", "no-plain-password"]);
    expect(denied.body.draw.nodes.map((n: { key: string }) => n.key)).toEqual(["pp/pp/local_sensitive_file.db"]);
    expect(JSON.stringify(denied.body)).not.toContain(SECRET);
    // Not offered on a resource, and a resource's template still needs one.
    expect((await get("/api/graphdb/resolve", { ref: "local_file.readme" })).body.templates.some((t: { origin: string }) => t.origin === "behold")).toBe(false);
    expect((await get("/api/graphdb/template", { name: "dependents-all" })).status).toBe(404);

    s.verdict({ denials: [], warnings: VERDICT.warnings });
    await check();
    const q = () => get("/api/graphdb/query", { cypher: "MATCH (f:Finding) RETURN f.rule AS rule" });
    expect((await q()).body.rows).toEqual([{ rule: "file-mode" }]);

    writeFileSync(join(s.dir, "plans", "dev.json"), "not a plan");
    expect((await check()).status).toBe(422);
    expect((await q()).body.rows).toEqual([]);
    expect(await names()).toEqual([]);
  }, 60_000);
});

describe("behold export --graphdb --check", () => {
  it("carries the findings in graphdb.json, and refuses a check that cannot run or has no --graphdb", async () => {
    const s = served();
    s.verdict(VERDICT);
    const out = join(temp(), "bundle");
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await expect(runExport(s.cfg, out, { checks: ["plans/dev.json"] })).rejects.toThrow(ExportRefusal);
      await expect(runExport(s.cfg, out, { graphdb: true, checks: ["plans/none.json"] })).rejects.toThrow(/--check plans\/none\.json: plans\/none\.json does not exist/);
      await runExport(s.cfg, out, { graphdb: true, checks: ["plans/dev.json"], policy: "policy" });
    } finally {
      write.mockRestore();
    }
    const text = readFileSync(join(out, "graphdb.json"), "utf8");
    expect(text).not.toContain(SECRET);
    const rows = rowsFromFile(JSON.parse(text) as GraphDbFile);
    expect(rows.findings).toHaveLength(3);
    expect(rows.flags).toHaveLength(2);
  }, 120_000);
});
