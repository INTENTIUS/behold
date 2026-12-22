// behold#1273: the cold-start wizard's runner. The table is pinned here: a new
// entry, or a flag that approves, applies or forces, fails these tests. Every
// child process is a fake; nothing here runs a tool or reads a cloud.
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  readGuideKeptFrom,
  mergeAccepted,
  dropTypedSecrets,
  splitTypedVars,
  ACCOUNT,
  BUCKET,
  COLD_START_RUN_ROUTES,
  COLD_START_RUN_TABLE,
  ESTATE,
  REGION,
  RUN_IDS,
  checkRun,
  checksumFor,
  coldStartRunner,
  displayLine,
  engineAsset,
  jsonOf,
  noteWritten,
  otherImports,
  parseGitStatus,
  parseVars,
  restoreLock,
  snapshotLock,
  stateTarget,
  statePlace,
  importsLeftOut,
  backendFileText,
  matchHow,
  localStateMeta,
  oldServiceFacts,
  keepImportsCopy,
  auditAdvice,
  secretMasker,
  withoutImports,
  maskFileInPlace,
  listedScopes,
  outsideOf,
  redactPlanJson,
  keptPlanJson,
  keptReadOut,
  stateAddresses,
  planTags,
  maskSecrets,
  RECORD_DIR,
  importsDoc,
  newestImportsRun,
  findEngine,
  engineInstallDir,
  ENGINE_VERSION,
  initializedForOther,
  defaultResolve,
  unitEnv,
  engineArgs,
  engineHome,
  PREPARE_ARGV,
  unitCacheDir,
  IMPORTS_HEADER,
  noteRemoved,
  removeWrittenImports,
  unitFiles,
  unitKey,
  type S3Reads,
  type Written,
  estateFileText,
  estateOfFile,
  isPairsLine,
  listingResult,
  mergePairs,
  mountColdStartRuns,
  pairedAddresses,
  parseInputs,
  suggestedEstate,
  tailLines,
  type ReadIdentity,
  type ResolveTool,
  type RunInputs,
  type SpawnRun,
  PAIR_PARALLEL,
  busyWith,
  finishedListing,
  handImportBlocks,
  codeEditedAfter,
  planError,
  readColdStartFacts,
  folderSignals,
  filterUnclaimed,
  ownerOf,
  stateIds,
  unclaimedObjects,
  notInCodeByScope,
  listedBases,
  pairsReportAt,
  codePrint,
  noteValueSources,
  planInputPrint,
  answersHandedTo,
  planAnswers,
  planStale,
  planInputFiles,
  resourceName,
  objectName,
  generatedImportsEdit,
  freshCodeFile,
  readGeneration,
  importBlocksOf,
  GENERATED_SHOWN_CAP,
  type UnclaimedObject,
  identityWith,
  initTurn,
  initFileLock,
  INIT_LOCK_FILE,
  heldPlanFile,
  heldPlansDir,
  dropHeldPlans,
  dropHeldPlan,
  dropCachedPlans,
  keptLiveNotHeld,
} from "./cold-start-run.ts";
import { layoutKey } from "./layout.ts";
import { findSecrets } from "./secret-scan.ts";
import { ignoreChangesEdit, meetsConstraint, unfinishedOps, valuesEdit, writeFileEdit, planSecrets, outsideResources, setAsideEdit, putBackEdit } from "./cold-start-backend.ts";
import { spawnSync } from "node:child_process";
import { applyEstateOutputsEdit, enginePlanRead, estateOutputsEdit, outputsPlanView, publishedOutputs } from "./cold-start-outputs.ts";
import { applyBackendEdit, applyRemoteStateEdit, backendBlock, backendEdit, findBackendBlock, hostedJsonFile, cloudBlockIn, folderOrder, lineDiff, planSummary, readPlanJson, remoteReads, remoteStateEdit, stateKey, supportsLockfile, updatesFromText, upstreamCandidates, upstreamOf, valueProvider } from "./cold-start-backend.ts";
// @ts-expect-error the stepper's decisions are plain browser ESM
import { COLD_START_PATTERNS, planView } from "../web/cold-start-steps.js";
import { createApp } from "./server.ts";
import { Broadcaster } from "./events.ts";
import { FrameBuffer } from "./frames.ts";
import { OpRunner } from "./op-runner.ts";

const V: RunInputs = { account: "123456789012", regions: ["us-east-1", "eu-west-1"], bucket: "acme-records", bucketRegion: "us-east-1", estate: "acme-net", log: "/logs/apply.log", stateWhere: "s3", stateBucket: "acme-state", statePrefix: "infra", stateRegion: "us-east-1", deployment: "", varFile: "", vars: "", stateLayout: "", secrets: {} };
const CTX = { store: "/home/u/.local/share/behold" };

describe("the run table", () => {
  it("holds exactly these runs, each with this argv", () => {
    expect(RUN_IDS).toEqual(["list", "check", "logpairs", "pair", "imports", "pairimports", "tfinit", "tfplan", "tfshow", "generate", "install", "bucket", "init", "dryrun", "releasedry", "outputs", "outputsplan", "relist", "audit", "auditreport"]);
    const argv = Object.fromEntries(RUN_IDS.map((id) => [id, [COLD_START_RUN_TABLE[id].tool, ...COLD_START_RUN_TABLE[id].argv(V, CTX)]]));
    expect(argv).toEqual({
      list: ["behold", "index", "aws", "--account", "123456789012", "--regions", "us-east-1,eu-west-1"],
      check: ["engine", "live-check", "-json", "."],
      logpairs: ["engine", "live-import", "-pairs-from=/logs/apply.log"],
      pair: ["engine", "live-import", "-no-color", "-pair-out=pairs.jsonl", "-index-store=/home/u/.local/share/behold", "-json"],
      imports: ["engine", "live-import", "-no-color", "-ids=pairs.jsonl", "-imports-out=imports.tf", "-json"],
      pairimports: ["engine", "live-import", "-no-color", "-pair-out=pairs.jsonl", "-index-store=/home/u/.local/share/behold", "-imports-out=imports.tf", "-json"],
      tfinit: ["terraform", "init", "-input=false", "-no-color", "-reconfigure"],
      tfplan: ["terraform", "plan", "-input=false", "-no-color", "-lock=false", "-out=<cache>/plan.tfplan"],
      tfshow: ["terraform", "show", "-json", "-no-color", "<cache>/plan.tfplan"],
      install: ["fetch", "fetch", "choudoufu 0.39.0"],
      bucket: ["engine", "live-bucket", "-bucket=acme-records", "-region=us-east-1", "-bucket-owner=123456789012", "-json"],
      init: ["engine", "init", "-input=false", "-no-color"],
      dryrun: ["engine", "live-import", "-no-color", "-ids=pairs.jsonl", "-json"],
      releasedry: ["engine", "live-release", "-json"],
      outputs: ["engine", "output", "-json", "-no-color"],
      outputsplan: ["engine", "plan", "-input=false", "-no-color", "-lock=false", "-out=<cache>/plan.tfplan"],
      relist: ["behold", "index", "aws", "--account", "123456789012", "--regions", "us-east-1,eu-west-1"],
      audit: ["chant", "audit", ".", "--fail-on", "none", "--format", "json"],
      auditreport: ["chant", "audit", ".", "--fail-on", "none", "--format", "html", "-o", "audit.html"],
      generate: ["terraform", "plan", "-input=false", "-no-color", "-lock=false", "-generate-config-out=<cache>/generated.tf"],
    });
    expect(Object.fromEntries(RUN_IDS.map((id) => [id, COLD_START_RUN_TABLE[id].perRoot]))).toEqual({ list: false, check: true, logpairs: true, pair: true, imports: true, pairimports: true, tfinit: true, tfplan: true, tfshow: true, install: false, bucket: false, init: true, dryrun: true, releasedry: true, outputs: true, outputsplan: true, relist: false, audit: false, auditreport: false, generate: true });
  });

  it("keeps every run of the 'get my state back' ending free of the tool's marker writes, and every engine-only run in the other ending", () => {
    const state = RUN_IDS.filter((id) => COLD_START_RUN_TABLE[id].ending === "state");
    const stateless = RUN_IDS.filter((id) => COLD_START_RUN_TABLE[id].ending === "stateless");
    expect(state).toEqual(["imports", "pairimports", "tfinit", "tfplan", "tfshow", "generate"]);
    expect(stateless).toEqual(["install", "bucket", "init", "dryrun", "releasedry", "outputs", "outputsplan"]);
    // Neither a records bucket nor permission to tag is asked of someone who gets the state back.
    for (const id of [...state, "list", "check", "pair", "logpairs", "relist"] as const) expect(COLD_START_RUN_TABLE[id].needs, id).not.toContain("bucket");
  });

  it("has nothing that approves, applies, plans to apply or forces, and cannot be changed at run time", () => {
    const forbidden = /^-{0,2}(approve|auto-approve|apply|destroy|force|commit|push|state|adopt|import|refresh-only|lock=true)(=.*)?$/;
    for (const id of RUN_IDS) {
      for (const a of COLD_START_RUN_TABLE[id].argv(V, CTX)) expect(a, `${id}: ${a}`).not.toMatch(forbidden);
      expect(["behold", "engine", "terraform", "fetch", "chant"]).toContain(COLD_START_RUN_TABLE[id].tool);
      expect(["read", "none"]).toContain(COLD_START_RUN_TABLE[id].cloud);
    }
    expect(RUN_IDS.flatMap((id) => COLD_START_RUN_TABLE[id].argv(V, CTX)).join(" ")).not.toContain("-approve");
    expect(Object.isFrozen(COLD_START_RUN_TABLE)).toBe(true);
    for (const id of RUN_IDS) expect(Object.isFrozen(COLD_START_RUN_TABLE[id])).toBe(true);
    expect(() => {
      (COLD_START_RUN_TABLE as unknown as Record<string, unknown>).approve = {};
    }).toThrow();
  });

  it("says before each run what it touches, and that it writes nothing to the cloud but the record store's one file", () => {
    for (const id of RUN_IDS) {
      const e = COLD_START_RUN_TABLE[id];
      // The engine writes the records bucket's sentinel file when it first opens the store, a dry run included.
      if (id === "dryrun" || id === "releasedry") expect(e.effect, id).toMatch(/The first run puts one small file in the records bucket\..*Your resources and their tags stay as they are\./);
      else expect(e.effect, id).toMatch(/The cloud stays as it is\./);
      expect(e.again.length, id).toBeGreaterThan(0);
    }
    expect(COLD_START_RUN_TABLE.pair.again).toMatch(/keeps every line you added/);
  });

  it("checks values with the same patterns as the stepper", () => {
    expect(COLD_START_PATTERNS.ACCOUNT.source).toBe(ACCOUNT.source);
    expect(COLD_START_PATTERNS.REGION.source).toBe(REGION.source);
    expect(COLD_START_PATTERNS.BUCKET.source).toBe(BUCKET.source);
    expect(COLD_START_PATTERNS.ESTATE.source).toBe(ESTATE.source);
  });

  it("prints the line a person would type, with the tool's real name", () => {
    expect(displayLine("list", V, CTX)).toBe("npx @intentius/behold index aws --account 123456789012 --regions us-east-1,eu-west-1");
    expect(displayLine("dryrun", V, CTX)).toBe("choudoufu live-import -no-color -ids=pairs.jsonl -json");
    expect(displayLine("dryrun", V, CTX, "/data/engine/choudoufu")).toBe("/data/engine/choudoufu live-import -no-color -ids=pairs.jsonl -json");
  });
});

describe("the values", () => {
  it("keeps only values of their shape, and names each one that is not", () => {
    const { inputs, problems } = parseInputs({ account: "12345", regions: "us-east-1, eu-west-1", bucket: "s3://acme-records", bucketRegion: "Mars", estate: "Bad Name; rm -rf /" });
    expect(inputs).toMatchObject({ account: "", regions: ["us-east-1", "eu-west-1"], bucket: "acme-records", bucketRegion: "", estate: "" });
    expect(problems.map((p) => p.field).sort()).toEqual(["account", "bucketRegion", "estate"]);
  });

  it("refuses a value that would smuggle a flag, and a log that is not a file", () => {
    expect(parseInputs({ estate: "-approve" }).inputs.estate).toBe("");
    expect(parseInputs({ regions: "us-east-1,--profile=x" }).inputs.regions).toEqual([]);
    expect(parseInputs({ account: ["123456789012"] }).inputs.account).toBe("");
    expect(parseInputs({ log: "/no/such/file.log" }).problems[0]).toMatchObject({ field: "log" });
  });

  it("takes a log path relative to the project, and answers it absolute", () => {
    const dir = mkdtempSync(join(tmpdir(), "behold-cs-log-"));
    writeFileSync(join(dir, "apply.log"), "");
    expect(parseInputs({ log: "apply.log" }, dir).inputs.log).toBe(join(dir, "apply.log"));
  });
});

describe("files behold writes", () => {
  it("suggests one name per folder, in the marker grammar", () => {
    expect(suggestedEstate("/work/Acme Infra", ".")).toBe("acme-infra");
    expect(suggestedEstate("/work/acme", "envs/prod/network")).toBe("acme-envs-prod-network");
    expect(suggestedEstate("/work/2024", "x")).toMatch(ESTATE);
  });

  it("writes the estate file the engine reads, and reads its name back", () => {
    const t = estateFileText("acme-net", "acme-records", "us-east-2");
    expect(t).toContain('estate = "acme-net"');
    expect(t).toContain('record_store "s3" {\n  bucket = "acme-records"\n  region = "us-east-2"\n}');
    expect(estateOfFile(t)).toBe("acme-net");
  });

  it("adds log pairs only for addresses the file does not have, and never picks between two ids", () => {
    const existing = '{"pairs":"v1"}\n{"address":"aws_vpc.main","id":"vpc-1","from":"hand"}\n';
    const m = mergePairs(existing, [
      '{"address":"aws_vpc.main","id":"vpc-2","from":"log:a.log:3"}',
      '{"address":"aws_s3_bucket.a","id":"a","from":"log:a.log:4"}',
      '{"address":"aws_iam_role.r","id":"r1","from":"log:a.log:5"}',
      '{"address":"aws_iam_role.r","id":"r2","from":"log:b.log:5"}',
      "not a line",
    ]);
    expect(m.add).toEqual(['{"address":"aws_s3_bucket.a","id":"a","from":"log:a.log:4"}']);
    expect(m.skipped.map((s) => s.why)).toEqual([expect.stringContaining("already has"), expect.stringContaining("more than one id")]);
  });

  it("knows a pairs v1 line", () => {
    expect(isPairsLine('{"address":"a.b","id":"x","from":"hand"}')).toBe(true);
    expect(isPairsLine('{"address":"a.b","id":"x","from":"elsewhere"}')).toBe(false);
    expect(isPairsLine('{"address":"a.b","id":"x","from":"config"}')).toBe(true);
  });

  it("counts an address a config line pairs as paired, so no hand or log line repeats it", () => {
    const existing = '{"pairs":"v1"}\n{"address":"aws_route_table_association.a","id":"subnet-1/rtb-1","from":"config"}\n';
    expect(pairedAddresses(existing).has("aws_route_table_association.a")).toBe(true);
    expect(mergePairs(existing, ['{"address":"aws_route_table_association.a","id":"rtbassoc-1","from":"hand"}']).add).toEqual([]);
    expect(isPairsLine('{"address":"a.b"}')).toBe(false);
    // A line may name its id by reference in place of the id: the holder, or an environment variable. Never both, never another source.
    expect(isPairsLine('{"address":"a.b","value_from":"holder","from":"hand"}')).toBe(true);
    expect(isPairsLine('{"address":"a.b","value_from":"env:BEHOLD_PAIR_A_B","from":"hand"}')).toBe(true);
    expect(isPairsLine('{"address":"a.b","id":"x","value_from":"holder"}')).toBe(false);
    expect(isPairsLine('{"address":"a.b","value_from":"file:/etc/passwd"}')).toBe(false);
    expect(isPairsLine('{"address":"a.b","value_from":"env:1BAD"}')).toBe(false);
  });
});

describe("fetching the tool", () => {
  it("names the release file for this machine as the release page publishes it", () => {
    expect(engineAsset("0.35.0", "darwin", "arm64")).toEqual({
      asset: "choudoufu_v0.35.0_darwin_arm64.tar.gz",
      url: "https://github.com/INTENTIUS/choudoufu/releases/download/v0.35.0/choudoufu_v0.35.0_darwin_arm64.tar.gz",
      checksumsUrl: "https://github.com/INTENTIUS/choudoufu/releases/download/v0.35.0/SHA256SUMS",
    });
    expect(engineAsset("0.35.0", "linux", "x64")).toMatchObject({ asset: "choudoufu_v0.35.0_linux_amd64.tar.gz" });
    expect(engineAsset("0.35.0", "win32", "x64")).toHaveProperty("refused");
  });

  it("reads the checksum for one file out of SHA256SUMS", () => {
    const sum = "a".repeat(64);
    expect(checksumFor(`${"b".repeat(64)}  other.tar.gz\n${sum}  choudoufu_v1_darwin_arm64.tar.gz\n`, "choudoufu_v1_darwin_arm64.tar.gz")).toBe(sum);
    expect(checksumFor("", "x")).toBeUndefined();
  });
});

const resolveOk: ResolveTool = (tool) => (tool === "behold" ? { cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" } : { cmd: "/usr/local/bin/choudoufu", pre: [], from: "/usr/local/bin/choudoufu" });
const idOf =
  (account?: string): ReadIdentity =>
  async () =>
    account ? { account, how: "test" } : { why: "no answer" };

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-cs-proj-"));
  for (const r of ["net", "app"]) {
    mkdirSync(join(dir, r), { recursive: true });
    writeFileSync(join(dir, r, "main.tf"), `terraform {\n  cloud {\n    organization = "acme"\n  }\n}\nprovider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n`);
  }
  return dir;
}

describe("the check before a run", () => {
  const deps = (over: Partial<Parameters<typeof checkRun>[3]> = {}) => ({ projectDir: "/p", env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net", "app"], ...over });

  it("is ready when every value is there, the tool resolves and the account matches", async () => {
    const c = await checkRun("list", undefined, { account: "123456789012", regions: "us-east-1" }, deps());
    expect(c.ready).toBe(true);
    expect(c.checks.find((x) => x.key === "account")).toMatchObject({ status: "pass" });
  });

  it("refuses to list a different account from the one typed, and says which the credentials are for", async () => {
    const c = await checkRun("list", undefined, { account: "999999999999", regions: "us-east-1" }, deps());
    expect(c.ready).toBe(false);
    expect(c.checks.find((x) => x.key === "account")).toMatchObject({ status: "fail", field: "account", fix: expect.stringContaining("123456789012") });
  });

  it("warns, and still lets the person run, when the account cannot be confirmed", async () => {
    const c = await checkRun("list", undefined, { account: "123456789012", regions: "us-east-1" }, deps({ identity: idOf() }));
    expect(c.ready).toBe(true);
    expect(c.checks.find((x) => x.key === "account")).toMatchObject({ status: "warn" });
  });

  it("refuses a folder behold did not find", async () => {
    const c = await checkRun("check", "../elsewhere", {}, deps());
    expect(c.checks.find((x) => x.key === "root")).toMatchObject({ status: "fail" });
  });

  it("asks for the estate file and a pairs file before the dry run, and the backend edit before terraform runs", async () => {
    const dir = project();
    const c = await checkRun("dryrun", "net", {}, deps({ projectDir: dir }));
    expect(c.checks.map((x) => x.key)).toEqual(expect.arrayContaining(["estate-file", "pairs-file"]));
    expect(c.checks.find((x) => x.key === "pairs-file")).toMatchObject({ run: "pair" });
    const tf = await checkRun("tfplan", "net", {}, deps({ projectDir: dir }));
    expect(tf.checks.map((x) => x.key)).toEqual(expect.arrayContaining(["cloud-block", "imports-file"]));
    const pairing = await checkRun("check", "net", {}, deps({ projectDir: dir }));
    expect(pairing.checks.some((x) => x.key === "estate-file")).toBe(false);
  });

  it("points at the install run when the tool is not on this computer", async () => {
    const c = await checkRun("check", "net", {}, deps({ resolve: (t) => (t === "engine" ? { missing: "not here", fix: "put it in place", run: "install" } : resolveOk(t, {})) }));
    expect(c.checks.find((x) => x.key === "tool")).toMatchObject({ status: "fail", run: "install" });
  });

  it("names each missing value with the field to fill", async () => {
    const c = await checkRun("bucket", undefined, {}, deps());
    expect(c.checks.filter((x) => x.status === "fail").map((x) => x.field).sort()).toEqual(["bucket", "bucketRegion"]);
  });

  it("refuses while another run is going", async () => {
    const c = await checkRun("bucket", undefined, { bucket: "acme-records", bucketRegion: "us-east-1" }, deps({ active: "list" }));
    expect(c.checks.find((x) => x.key === "busy")).toMatchObject({ status: "fail" });
  });
});

/** A child that the test ends by hand. */
function fakeChild() {
  const ee = new EventEmitter() as EventEmitter & { pid: number; stdout: PassThrough; stderr: PassThrough; stdin: PassThrough; input: () => string; kill: (s?: string) => boolean };
  ee.pid = 0;
  ee.stdout = new PassThrough();
  ee.stderr = new PassThrough();
  ee.stdin = new PassThrough();
  let text = "";
  ee.stdin.on("data", (d) => (text += String(d)));
  ee.input = () => text;
  ee.kill = (s?: string) => {
    setImmediate(() => ee.emit("close", null, s ?? "SIGTERM"));
    return true;
  };
  return ee;
}

function harness(over: { identity?: ReadIdentity; s3?: S3Reads; env?: NodeJS.ProcessEnv } = {}) {
  const cache = mkdtempSync(join(tmpdir(), "behold-cs-cache-"));
  const dir = project();
  const calls: { cmd: string; args: string[]; opts: { cwd: string } }[] = [];
  const children: ReturnType<typeof fakeChild>[] = [];
  const spawn: SpawnRun = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const c = fakeChild();
    children.push(c);
    return c as unknown as ReturnType<SpawnRun>;
  };
  const deps = { projectDir: () => dir, env: { PATH: "", XDG_DATA_HOME: join(cache, "data"), ...over.env }, resolve: resolveOk, identity: over.identity ?? idOf("123456789012"), spawn, cacheRoot: () => cache, ...(over.s3 ? { s3: over.s3 } : {}) };
  const runner = coldStartRunner(deps);
  const app = new Hono();
  mountColdStartRuns(app, runner, deps);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const get = async (path: string) => (await app.request(path)).json() as Promise<Record<string, unknown>>;
  return { cache, dir, calls, children, runner, app, post, get };
}

const tick = () => new Promise((r) => setImmediate(r));
const estate = (h: ReturnType<typeof harness>, root: string) => h.post("/api/cold-start/estate-file", { root, inputs: { estate: `acme-${root}`, bucket: "acme-records", bucketRegion: "us-east-1" } });

describe("the routes", () => {
  it("lists every route in the API index", () => {
    expect(COLD_START_RUN_ROUTES.map((r) => `${r.method} ${r.path}`)).toEqual([
      "GET /api/cold-start/runs",
      "GET /api/cold-start/roots",
      "GET /api/cold-start/check",
      "GET /api/cold-start/log",
      "POST /api/cold-start/run",
      "POST /api/cold-start/cancel",
      "POST /api/cold-start/estate-file",
      "GET /api/cold-start/backend-edit",
      "POST /api/cold-start/backend-edit",
      "GET /api/cold-start/backend-file",
      "POST /api/cold-start/backend-file",
      "POST /api/cold-start/pair-line",
      "GET /api/cold-start/old-service",
      "GET /api/cold-start/guide",
      "POST /api/cold-start/guide",
      "GET /api/cold-start/facts",
      "GET /api/cold-start/value-site",
      "GET /api/cold-start/keep-value",
      "POST /api/cold-start/keep-value",
      "POST /api/cold-start/value-import",
      "POST /api/cold-start/classify-plan",
      "POST /api/cold-start/read-value",
      "POST /api/cold-start/values-edit",
      "GET /api/cold-start/set-aside",
      "POST /api/cold-start/set-aside",
      "GET /api/cold-start/keep-readers",
      "POST /api/cold-start/keep-readers",
      "GET /api/cold-start/lifecycle-edit",
      "POST /api/cold-start/lifecycle-edit",
      "GET /api/cold-start/argument-edit",
      "POST /api/cold-start/argument-edit",
      "GET /api/cold-start/module-edit",
      "POST /api/cold-start/module-edit",
      "GET /api/cold-start/git",
      "GET /api/cold-start/state-target",
      "GET /api/cold-start/remote-edit",
      "POST /api/cold-start/remote-edit",
      "GET /api/cold-start/outputs-edit",
      "POST /api/cold-start/outputs-edit",
      "GET /api/cold-start/unclaimed",
      "POST /api/cold-start/generate-imports",
      "GET /api/cold-start/generated-code",
      "POST /api/cold-start/generated-code",
    ]);
  });

  it("refuses a command, an argv or any key besides run, root and inputs", async () => {
    const h = harness();
    for (const extra of [{ command: "choudoufu live-import -approve" }, { argv: ["-approve"] }, { cwd: "/" }]) {
      expect((await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {}, ...extra })).status).toBe(400);
    }
    expect(h.calls).toEqual([]);
  });

  it("refuses a run id the table does not have, approve included", async () => {
    const h = harness();
    for (const run of ["approve", "apply", "plan", "__proto__", "toString"]) expect((await h.post("/api/cold-start/run", { run, inputs: {} })).status, run).toBe(400);
    expect(h.calls).toEqual([]);
  });

  it("refuses a body that is not JSON", async () => {
    const h = harness();
    const res = await h.app.request("/api/cold-start/run", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "run=list" });
    expect(res.status).toBe(415);
  });

  it("answers 422 with the failing check and starts nothing", async () => {
    const h = harness();
    const res = await h.post("/api/cold-start/run", { run: "dryrun", root: "net", inputs: {} });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { check: { checks: { key: string }[] } };
    expect(body.check.checks.some((c) => c.key === "estate-file")).toBe(true);
    expect(h.calls).toEqual([]);
  });

  it("writes an estate file once, and never a second name two folders share", async () => {
    const h = harness();
    expect((await estate(h, "net")).status).toBe(200);
    expect(readFileSync(join(h.dir, "net", "estate.chdf.hcl"), "utf8")).toContain('estate = "acme-net"');
    expect((await estate(h, "net")).status).toBe(409);
    const twin = await h.post("/api/cold-start/estate-file", { root: "app", inputs: { estate: "acme-net", bucket: "acme-records", bucketRegion: "us-east-1" } });
    expect(twin.status).toBe(409);
    expect(existsSync(join(h.dir, "app", "estate.chdf.hcl"))).toBe(false);
    expect((await h.post("/api/cold-start/estate-file", { root: "../x", inputs: { estate: "x", bucket: "acme-records", bucketRegion: "us-east-1" } })).status).toBe(400);
  });

  it("starts a folder's run with an argv array in that folder, and reads its JSON back", async () => {
    const h = harness();
    await estate(h, "net");
    const res = await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} });
    expect(res.status).toBe(202);
    expect(h.calls[0]).toMatchObject({ cmd: "/usr/local/bin/choudoufu", args: [`-chdir=${join(h.dir, "net")}`, "live-check", "-json", "."], opts: { cwd: join(h.dir, "net") } });
    h.children[0]!.stdout.write('{"hosted_service":{"findings":[{"kind":"remote_state","file":"main.tf","line":3,"message":"reads another workspace"}]}}');
    await tick();
    h.children[0]!.emit("close", 1, null);
    await tick();
    const runs = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string }> };
    expect(runs.runs["check@net"]!.state).toBe("succeeded");
    const roots = (await h.get("/api/cold-start/roots")) as { roots: { dir: string; findings: unknown[] | null; estateFile: unknown }[] };
    const net = roots.roots.find((r) => r.dir === "net")!;
    expect(net.findings).toEqual([{ kind: "remote_state", file: "main.tf", line: 3, message: "reads another workspace" }]);
    expect(net.estateFile).toMatchObject({ estate: "acme-net" });
  });

  it("streams a listing's output and keeps its verdict", async () => {
    const h = harness();
    expect((await h.post("/api/cold-start/run", { run: "list", inputs: { account: "123456789012", regions: "us-east-1" } })).status).toBe(202);
    expect(h.calls[0]!.args).toEqual(["/behold/cli.js", "index", "aws", "--account", "123456789012", "--regions", "us-east-1"]);
    expect(h.calls[0]!.opts.cwd).toBe(h.dir);
    h.children[0]!.stdout.write("aws 123456789012: 12 nodes\n");
    await tick();
    const mid = (await h.get("/api/cold-start/log?run=list&from=0")) as { record: { state: string }; text: string; next: number };
    expect(mid.record.state).toBe("running");
    expect(mid.text).toContain("12 nodes");
    h.children[0]!.stdout.write("behold index: wrote 20261212T100000Z-abcdefabcdef.json under cloud/aws/123456789012/abc in /store\n");
    await tick();
    h.children[0]!.emit("close", 0, null);
    await tick();
    const end = (await h.get(`/api/cold-start/log?run=list&from=${mid.next}`)) as { record: { state: string; result: unknown }; text: string };
    expect(end.record).toMatchObject({ state: "succeeded", result: { version: "20261212T100000Z-abcdefabcdef.json", scopeKey: "cloud/aws/123456789012/abc" } });
    expect(end.text).not.toContain("12 nodes");
  });

  it("prepares a folder the engine has not read before it matches it, in the same run, and keeps the init's output out of the document", async () => {
    const h = harness();
    mkdirSync(join(h.cache, "data", "behold", "index"), { recursive: true });
    const check = (await h.get("/api/cold-start/check?run=pair&root=net")) as { ready: boolean; line: string };
    expect(check.ready).toBe(true);
    expect(check.line).toMatch(/^\S*choudoufu init -backend=false -input=false -no-color && \S*choudoufu live-import /);
    expect((await h.post("/api/cold-start/run", { run: "pair", root: "net", inputs: {} })).status).toBe(202);
    expect(h.calls[0]!.args).toEqual([`-chdir=${join(h.dir, "net")}`, ...PREPARE_ARGV]);
    h.children[0]!.stdout.write("Initializing modules...\n");
    await tick();
    h.children[0]!.emit("close", 0, null);
    await tick();
    expect(h.calls[1]!.args).toEqual([`-chdir=${join(h.dir, "net")}`, "live-import", "-no-color", "-pair-out=pairs.jsonl", `-index-store=${join(h.cache, "data", "behold")}`, "-json"]);
    h.children[1]!.stdout.write('{"pairing":"v1","paired":[]}');
    await tick();
    h.children[1]!.emit("close", 0, null);
    await tick();
    const runs = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string }> };
    expect(runs.runs["pair@net"]!.state).toBe("succeeded");
    expect(h.runner.stdout(h.dir, "pair", "net")).toBe('{"pairing":"v1","paired":[]}');
    const log = (await h.get("/api/cold-start/log?run=pair&root=net&from=0")) as { text: string };
    expect(log.text).toContain("Initializing modules...");
  });

  it("stops a match whose preparing failed, and starts nothing more", async () => {
    const h = harness();
    mkdirSync(join(h.cache, "data", "behold", "index"), { recursive: true });
    expect((await h.post("/api/cold-start/run", { run: "pair", root: "net", inputs: {} })).status).toBe(202);
    h.children[0]!.stderr.write("Error: Module not found\n");
    await tick();
    h.children[0]!.emit("close", 1, null);
    await tick();
    expect(h.calls).toHaveLength(1);
    const runs = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string; exit: number }> };
    expect(runs.runs["pair@net"]).toMatchObject({ state: "failed", exit: 1 });
  });

  it("matches a folder the engine has read already without preparing it again", async () => {
    const h = harness();
    mkdirSync(join(h.cache, "data", "behold", "index"), { recursive: true });
    const home = engineHome(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net"));
    mkdirSync(join(home, "net-0"), { recursive: true });
    const check = (await h.get("/api/cold-start/check?run=pair&root=net")) as { line: string };
    expect(check.line).not.toContain("init -backend=false");
    expect((await h.post("/api/cold-start/run", { run: "pair", root: "net", inputs: {} })).status).toBe(202);
    expect(h.calls[0]!.args[1]).toBe("live-import");
  });

  it("installs a folder's modules before it reads a log, in the same run, and keeps the init's output out of the pairs", async () => {
    const h = harness();
    const log = join(h.dir, "apply.log");
    writeFileSync(log, "");
    const check = (await h.get("/api/cold-start/check?run=logpairs&root=net&log=apply.log")) as { line: string };
    expect(check.line).toMatch(/^\S*choudoufu init -backend=false -input=false -no-color && \S*choudoufu live-import -pairs-from=/);
    expect((await h.post("/api/cold-start/run", { run: "logpairs", root: "net", inputs: { log: "apply.log" } })).status).toBe(202);
    expect(h.calls[0]!.args).toEqual([`-chdir=${join(h.dir, "net")}`, ...PREPARE_ARGV]);
    h.children[0]!.stdout.write("Initializing modules...\n");
    await tick();
    h.children[0]!.emit("close", 0, null);
    await tick();
    expect(h.calls[1]!.args).toEqual([`-chdir=${join(h.dir, "net")}`, "live-import", "-pairs-from=../apply.log"]);
    h.children[1]!.stdout.write('{"address":"aws_s3_bucket.a","id":"a","from":"log:apply.log:2"}\n');
    await tick();
    h.children[1]!.emit("close", 0, null);
    await tick();
    const text = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8");
    expect(text).toContain("aws_s3_bucket.a");
    expect(text).not.toContain("Initializing");
  });

  it("adds a log's pairs to the folder's pairs file and names what it left out", async () => {
    const h = harness();
    mkdirSync(join(engineHome(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net")), "net-0"), { recursive: true });
    const log = join(h.dir, "apply.log");
    writeFileSync(log, "");
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"aws_vpc.main","id":"vpc-1","from":"hand"}\n');
    await h.post("/api/cold-start/run", { run: "logpairs", root: "net", inputs: { log: "apply.log" } });
    expect(h.calls[0]!.args).toEqual([`-chdir=${join(h.dir, "net")}`, "live-import", "-pairs-from=../apply.log"]);
    h.children[0]!.stdout.write('{"address":"aws_vpc.main","id":"vpc-9","from":"log:apply.log:1"}\n{"address":"aws_s3_bucket.a","id":"a","from":"log:apply.log:2"}\n');
    await tick();
    h.children[0]!.emit("close", 0, null);
    await tick();
    const text = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8");
    expect(text).toContain('"id":"vpc-1"');
    expect(text).not.toContain("vpc-9");
    expect(text).toContain("aws_s3_bucket.a");
    const r = (await h.get("/api/cold-start/log?run=logpairs&root=net")) as { record: { merged: { added: number; skipped: unknown[] } } };
    expect(r.record.merged).toMatchObject({ added: 1, skipped: [expect.anything()] });
  });

  it("adds a hand line once, as a hand line", async () => {
    const h = harness();
    const line = '{"address":"aws_vpc.main","id":"vpc-0abc","from":"index:n1"}';
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line })).status).toBe(200);
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).toBe('{"pairs":"v1"}\n{"address":"aws_vpc.main","id":"vpc-0abc","from":"hand"}\n');
    // The same match again is taken as given (D12); another id for the address is refused.
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line })).status).toBe(200);
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8").match(/aws_vpc\.main/g)).toHaveLength(1);
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line: '{"address":"aws_vpc.main","id":"vpc-9"}' })).status).toBe(409);
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line: "rm -rf /" })).status).toBe(400);
  });

  it("adds a line that names its id by reference, and on replace takes the place of a line that held the id itself", async () => {
    const h = harness();
    const literal = '{"address":"random_password.w","id":"planted-0000","from":"hand"}';
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line: literal })).status).toBe(200);
    const byRef = '{"address":"random_password.w","value_from":"env:BEHOLD_PAIR_RANDOM_PASSWORD_W","from":"hand"}';
    // Without replace, a line for the address is there already.
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line: byRef })).status).toBe(409);
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line: byRef, replace: true })).status).toBe(200);
    const text = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8");
    expect(text).not.toContain("planted-0000");
    expect(text.match(/random_password\.w/g)).toHaveLength(1);
    expect(text).toContain(byRef);
    // The same line again is taken as given.
    expect((await h.post("/api/cold-start/pair-line", { root: "net", line: byRef })).status).toBe(200);
  });

  it("runs one at a time, and a cancel stops the run and says so", async () => {
    const h = harness();
    await estate(h, "net");
    await estate(h, "app");
    expect((await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} })).status).toBe(202);
    expect((await h.post("/api/cold-start/run", { run: "check", root: "app", inputs: {} })).status).toBe(422);
    expect((await h.post("/api/cold-start/cancel", { run: "check", root: "app" })).status).toBe(409);
    expect((await h.post("/api/cold-start/cancel", { run: "check", root: "net" })).status).toBe(200);
    await tick();
    await tick();
    const r = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string }>; active: string | null };
    expect(r.runs["check@net"]!.state).toBe("cancelled");
    expect(r.active).toBeNull();
  });

  it("keeps a failure's exit code and the tool's own last lines", async () => {
    const h = harness();
    await estate(h, "net");
    await h.post("/api/cold-start/run", { run: "init", root: "net", inputs: {} });
    h.children[0]!.stderr.write("Error: Failed to query available provider packages\n");
    await tick();
    h.children[0]!.emit("close", 1, null);
    await tick();
    const r = (await h.get("/api/cold-start/log?run=init&root=net")) as { record: { state: string; exit: number; tail: string[] } };
    expect(r.record).toMatchObject({ state: "failed", exit: 1 });
    expect(r.record.tail.join("\n")).toContain("provider packages");
  });

  it("records a tool that could not start as a failure with its reason", async () => {
    const h = harness();
    await estate(h, "net");
    await h.post("/api/cold-start/run", { run: "init", root: "net", inputs: {} });
    h.children[0]!.emit("error", new Error("spawn choudoufu ENOENT"));
    await tick();
    const r = (await h.get("/api/cold-start/log?run=init&root=net")) as { record: { state: string; startError: string } };
    expect(r.record).toMatchObject({ state: "failed", startError: "spawn choudoufu ENOENT" });
  });

  it("marks a run that a restarted serve finds still running as interrupted", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "list.json"), JSON.stringify({ run: "list", runId: "x", line: "l", cwd: h.dir, startedAt: new Date(0).toISOString(), state: "running", bytes: 0 }));
    const r = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string }> };
    expect(r.runs.list!.state).toBe("interrupted");
  });

  it("refuses on a public serve and in a preview", async () => {
    const runner = coldStartRunner({ projectDir: () => "/p" });
    const app = new Hono();
    mountColdStartRuns(app, runner, { projectDir: () => "/p", public: true });
    expect((await app.request("/api/cold-start/runs")).status).toBe(403);
    const app2 = new Hono();
    mountColdStartRuns(app2, runner, { projectDir: () => "/p", preview: () => true });
    expect((await app2.request("/api/cold-start/run", { method: "POST", headers: { "content-type": "application/json" }, body: '{"run":"list"}' })).status).toBe(403);
  });

  it("is behind behold's request guard: a cross-site page cannot start a run or write a file", async () => {
    const dir = project();
    const broadcaster = new Broadcaster();
    const calls: string[] = [];
    const app = createApp(
      { projectDir: dir, port: 0, coldStartRun: { spawn: (cmd) => (calls.push(cmd), fakeChild() as unknown as ReturnType<SpawnRun>), resolve: resolveOk, identity: idOf("123456789012"), cacheRoot: () => dir } },
      broadcaster,
      new FrameBuffer(),
      new OpRunner({ projectDir: dir, broadcaster, onDone: () => {} }),
    );
    for (const [path, body] of [
      ["/api/cold-start/run", { run: "check", root: "net", inputs: {} }],
      ["/api/cold-start/estate-file", { root: "net", inputs: { estate: "x", bucket: "acme-records", bucketRegion: "us-east-1" } }],
    ] as const) {
      const cross = await app.request(`http://127.0.0.1${path}`, { method: "POST", headers: { host: "127.0.0.1:4600", "content-type": "application/json", "sec-fetch-site": "cross-site" }, body: JSON.stringify(body) });
      expect(cross.status).toBe(403);
      const foreign = await app.request(`http://127.0.0.1${path}`, { method: "POST", headers: { host: "127.0.0.1:4600", "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify(body) });
      expect(foreign.status).toBe(403);
    }
    expect(calls).toEqual([]);
    expect(existsSync(join(dir, "net", "estate.chdf.hcl"))).toBe(false);
  });
});

describe("reading the output", () => {
  it("reads the listing's verdict line", () => {
    expect(listingResult("x\nbehold index: wrote v1 under cloud/aws/1/d in /s\n")).toEqual({ version: "v1", scopeKey: "cloud/aws/1/d" });
    expect(listingResult("behold index: wrote nothing to /s: unchanged")).toBeUndefined();
  });

  it("keeps the last lines without colour codes or blanks", () => {
    expect(tailLines("a\n\n\u001b[31mb\u001b[0m\n", 5)).toEqual(["a", "b"]);
  });
});

describe("getting the state back", () => {
  it("finds the cloud block inside the terraform block, past strings and comments that hold braces", () => {
    const src = 'terraform {\n  # a } in a comment\n  required_version = ">= 1.5 }"\n  cloud {\n    organization = "acme"\n    workspaces { name = "net" }\n  }\n}\nresource "aws_vpc" "main" {}\n';
    const b = cloudBlockIn(src)!;
    expect(src.slice(b.start, b.end)).toBe('  cloud {\n    organization = "acme"\n    workspaces { name = "net" }\n  }');
    expect(b.indent).toBe("  ");
    expect(cloudBlockIn('cloud {\n}\n')).toBeUndefined();
  });

  it("puts each folder's state under its own key", () => {
    expect(stateKey("infra", "envs/prod")).toBe("infra/envs/prod/terraform.tfstate");
    expect(stateKey("", ".")).toBe("terraform.tfstate");
    // A deployment's key never equals a folder's: the root folder's prod and a folder named prod, folder a's b and folder a/b.
    expect(stateKey("p", ".", "prod")).not.toBe(stateKey("p", "prod"));
    expect(stateKey("p", "a", "b")).not.toBe(stateKey("p", "a/b"));
    expect(stateKey("infra", "net", "prod")).toBe("infra/net/terraform.prod.tfstate");
  });

  it("shows the edit as a diff, and writes it only from the file it was shown", () => {
    const dir = project();
    const e = backendEdit(dir, "net", { kind: "s3", bucket: "acme-state", prefix: "infra", region: "us-east-1" });
    if ("none" in e) throw new Error(e.none);
    expect(e.file).toBe("net/main.tf");
    expect(e.diff).toContain('-   cloud {');
    expect(e.diff).toContain('+   backend "s3" {');
    expect(e.diff).toContain('+     key    = "infra/net/terraform.tfstate"');
    expect(applyBackendEdit(dir, "net", { kind: "s3", bucket: "acme-state", prefix: "infra", region: "us-east-1" }, "0".repeat(64))).toMatchObject({ ok: false, status: 409 });
    expect(applyBackendEdit(dir, "net", { kind: "s3", bucket: "acme-state", prefix: "infra", region: "us-east-1" }, e.sha)).toEqual({ ok: true, file: "net/main.tf" });
    const after = readFileSync(join(dir, "net", "main.tf"), "utf8");
    expect(after).toContain('backend "s3" {');
    expect(after).not.toContain("cloud {");
    expect("none" in backendEdit(dir, "net", { kind: "local" })).toBe(true);
  });

  it("replaces a legacy backend \"remote\" as it does a cloud block, and says what it cannot edit or must ask", () => {
    const place = { kind: "s3" as const, bucket: "acme-state", prefix: "infra", region: "us-east-1" };
    const dir = project();
    writeFileSync(join(dir, "net", "main.tf"), 'terraform {\n  backend "remote" {\n    organization = "acme"\n    workspaces {\n      name = "net"\n    }\n  }\n}\nresource "aws_vpc" "main" {}\n');
    const remote = backendEdit(dir, "net", place);
    if ("none" in remote) throw new Error(remote.none);
    expect(remote.diff).toContain('-   backend "remote" {');
    expect(remote.diff).toContain('+   backend "s3" {');
    // A cloud block in a .tf.json file: no edit, and the exact block to write by hand.
    writeFileSync(join(dir, "net", "main.tf"), 'resource "aws_vpc" "main" {}\n');
    writeFileSync(join(dir, "net", "backend.tf.json"), JSON.stringify({ terraform: { cloud: { organization: "acme", workspaces: { name: "net" } } } }));
    const json = backendEdit(dir, "net", place);
    expect(json).toEqual({ none: `net/backend.tf.json sends the state to the hosted platform. behold does not edit .tf.json files. In its "terraform" object, replace "cloud" with this:\n"backend": {\n  "s3": {\n    "bucket": "acme-state",\n    "key": "infra/net/terraform.tfstate",\n    "region": "us-east-1"\n  }\n}` });
    expect(hostedJsonFile(join(dir, "net"))).toBe("backend.tf.json");
    // A folder already on its own s3 bucket: named, and replaced only when asked.
    writeFileSync(join(dir, "net", "backend.tf.json"), "{}");
    writeFileSync(join(dir, "net", "main.tf"), 'terraform {\n  backend "s3" {\n    bucket = "old-state"\n    key    = "net.tfstate"\n  }\n}\n');
    expect(findBackendBlock(join(dir, "net"))).toMatchObject({ file: "main.tf", type: "s3", settings: { bucket: "old-state", key: "net.tfstate" } });
    expect(backendEdit(dir, "net", place)).toEqual({ none: 'net/main.tf keeps its state with backend "s3" (bucket old-state, key net.tfstate).' });
    const replace = backendEdit(dir, "net", place, false, true);
    if ("none" in replace) throw new Error(replace.none);
    expect(replace.diff).toContain('-     bucket = "old-state"');
    expect(replace.diff).toContain('+     key    = "infra/net/terraform.tfstate"');
  });

  it("writes only the edit that was shown: a confirmation for other inputs is refused though the file is the same", () => {
    const dir = project();
    const shown = backendEdit(dir, "net", { kind: "s3", bucket: "acme-state", prefix: "infra", region: "us-east-1" });
    if ("none" in shown) throw new Error(shown.none);
    expect(applyBackendEdit(dir, "net", { kind: "s3", bucket: "acme-state", prefix: "other", region: "us-east-1" }, shown.sha)).toMatchObject({ ok: false, status: 409 });
    // A file edit made from other values than the ones shown is refused the same way.
    const v1 = valuesEdit(dir, "net", "terraform.tfvars", { env: "dev" }, new Set());
    const v2 = valuesEdit(dir, "net", "terraform.tfvars", { env: "prod" }, new Set());
    expect(writeFileEdit(dir, v2, v1.sha)).toMatchObject({ ok: false, status: 409 });
    expect(writeFileEdit(dir, v1, v1.sha)).toMatchObject({ ok: true });
  });

  it("serves the edit and refuses a stale confirmation", async () => {
    const h = harness();
    const inputs = { stateWhere: "local" };
    const shown = (await h.get(`/api/cold-start/backend-edit?root=net&stateWhere=local`)) as { edit: { sha: string; diff: string[] } };
    expect(shown.edit.diff).toContain('+   backend "local" {}');
    writeFileSync(join(h.dir, "net", "main.tf"), readFileSync(join(h.dir, "net", "main.tf"), "utf8") + "\n# changed\n");
    expect((await h.post("/api/cold-start/backend-edit", { root: "net", inputs, sha: shown.edit.sha })).status).toBe(409);
    const again = (await h.get(`/api/cold-start/backend-edit?root=net&stateWhere=local`)) as { edit: { sha: string } };
    expect((await h.post("/api/cold-start/backend-edit", { root: "net", inputs, sha: again.edit.sha })).status).toBe(200);
  });

  it("reads plan's summary: imports with nothing to add, an unpaired create, and no changes", () => {
    expect(planSummary("Plan: 4 to import, 0 to add, 0 to change, 0 to destroy.")).toMatchObject({ noChanges: false, import: 4, add: 0, change: 0, destroy: 0 });
    expect(planSummary("  # aws_s3_bucket.site will be created\nPlan: 3 to import, 1 to add, 0 to change, 0 to destroy.")).toMatchObject({ add: 1, creates: ["aws_s3_bucket.site"] });
    expect(planSummary("No changes. Your infrastructure matches the configuration.")).toMatchObject({ noChanges: true });
    expect(planSummary("Error: Failed to load plugin schemas")).toBeUndefined();
  });
});

describe("the way back, deployments and the engine's own data", () => {
  const dev: RunInputs = { ...V, deployment: "dev", varFile: "dev.tfvars", estate: "acme-net-dev", stateLayout: "keys" };
  const files = unitFiles("net", dev, "/c/units/net/dev");

  it("runs the release only as a dry run, with or without a deployment", () => {
    for (const ctx of [CTX, { ...CTX, unit: files }]) {
      const argv = COLD_START_RUN_TABLE.releasedry.argv(dev, ctx);
      expect(argv[0]).toBe("live-release");
      expect(argv).not.toContain("-approve");
      expect(argv.some((a) => /approve/.test(a))).toBe(false);
    }
    expect(COLD_START_RUN_TABLE.releasedry.cloud).toBe("read");
  });

  it("gives each deployment its own pairs file, imports file, plan, variables, marker name and state key", () => {
    expect(files).toEqual({
      pairs: "dev.pairs.jsonl",
      imports: "imports.dev.tf",
      planFile: heldPlanFile("/c/units/net/dev"),
      vars: ["-var-file=dev.tfvars"],
      estate: ["-estate=acme-net-dev"],
      backendConfig: ["-reconfigure", "-backend-config=dev.tfbackend"],
      backendFile: { name: "dev.tfbackend", settings: { key: "infra/net/terraform.dev.tfstate" } },
    });
    // The file names the deployment it selects; a plain terraform init in a terminal names the file.
    expect(backendFileText("dev", { key: "infra/net/dev/terraform.tfstate" })).toBe('# Selects the dev deployment\'s state: terraform init -reconfigure -backend-config=dev.tfbackend\nkey = "infra/net/dev/terraform.tfstate"\n');
    const ctx = { ...CTX, unit: files };
    expect(COLD_START_RUN_TABLE.pair.argv(dev, ctx)).toEqual(["live-import", "-no-color", "-pair-out=dev.pairs.jsonl", `-index-store=${CTX.store}`, "-estate=acme-net-dev", "-var-file=dev.tfvars", "-json"]);
    expect(COLD_START_RUN_TABLE.imports.argv(dev, ctx)).toEqual(["live-import", "-no-color", "-ids=dev.pairs.jsonl", "-imports-out=imports.dev.tf", "-estate=acme-net-dev", "-var-file=dev.tfvars", "-json"]);
    expect(COLD_START_RUN_TABLE.check.argv(dev, ctx)).toEqual(["live-check", "-json", "-estate=acme-net-dev", "-var-file=dev.tfvars", "."]);
    expect(COLD_START_RUN_TABLE.releasedry.argv(dev, ctx)).toEqual(["live-release", "-estate=acme-net-dev", "-var-file=dev.tfvars", "-json"]);
    expect(COLD_START_RUN_TABLE.dryrun.argv(dev, ctx)).toEqual(["live-import", "-no-color", "-ids=dev.pairs.jsonl", "-estate=acme-net-dev", "-var-file=dev.tfvars", "-json"]);
    expect(COLD_START_RUN_TABLE.tfinit.argv(dev, ctx)).toEqual(["init", "-input=false", "-no-color", "-reconfigure", "-backend-config=dev.tfbackend"]);
    expect(COLD_START_RUN_TABLE.tfplan.argv(dev, ctx)).toContain("-var-file=dev.tfvars");
    expect(unitKey("net", "dev")).toBe("net#dev");
    expect(unitFiles("net", { ...dev, stateLayout: "workspaces" }, "/c").backendConfig).toEqual([]);
    expect(unitFiles("net", { ...dev, vars: "env = dev" }, "/c").vars).toEqual(["-var-file=dev.tfvars", "-var-file=/c/typed.tfvars.json"]);
    expect(parseVars('env = "dev"\n# x\nsize=3')).toEqual({ vars: { env: "dev", size: "3" } });
    expect(parseVars("not a pair")).toHaveProperty("problem");
    expect(parseInputs({ deployment: "../x", varFile: "../../etc/passwd" }).problems.map((p) => p.field).sort()).toEqual(["deployment", "varFile"]);
  });

  it("names a deployment's estate only once its folder has an estate file: the engine refuses -estate without one", () => {
    const bare = unitFiles("net", dev, "/c/units/net/dev", false);
    expect(bare.estate).toEqual([]);
    const ctx = { ...CTX, unit: bare };
    for (const id of ["check", "pair", "imports"] as const) expect(COLD_START_RUN_TABLE[id].argv(dev, ctx).some((a) => a.startsWith("-estate"))).toBe(false);
    expect(COLD_START_RUN_TABLE.check.argv(dev, ctx)).toEqual(["live-check", "-json", "-var-file=dev.tfvars", "."]);
  });

  it("checks and starts a deployment without -estate in a folder that has no estate file", async () => {
    const project = mkdtempSync(join(tmpdir(), "cs-noestate-"));
    mkdirSync(join(project, "notify"));
    writeFileSync(join(project, "notify", "main.tf"), 'resource "aws_sqs_queue" "q" {}\n');
    writeFileSync(join(project, "notify", "stage.tfvars"), 'env = "stage"\n');
    const c = await checkRun("check", "notify", { deployment: "stage", varFile: "stage.tfvars", estate: "acme-notify-stage" }, { projectDir: project, env: {}, resolve: () => ({ cmd: "/bin/true", pre: [], from: "test" }), identity: async () => ({ account: "123456789012", how: "test" }), roots: () => ["notify"], cacheDir: join(project, ".cache") });
    expect(c.line).not.toContain("-estate");
    expect(c.line).toContain("-var-file=stage.tfvars");
    writeFileSync(join(project, "notify", "estate.chdf.hcl"), 'record_store "s3" {\n  bucket = "b"\n  region = "us-east-1"\n}\n');
    const d = await checkRun("check", "notify", { deployment: "stage", varFile: "stage.tfvars", estate: "acme-notify-stage" }, { projectDir: project, env: {}, resolve: () => ({ cmd: "/bin/true", pre: [], from: "test" }), identity: async () => ({ account: "123456789012", how: "test" }), roots: () => ["notify"], cacheDir: join(project, ".cache") });
    expect(d.line).toContain("-estate=acme-notify-stage");
  });

  it("gives the engine a data home of its own, and terraform a deployment's workspace when they share a key", () => {
    expect(unitEnv("engine", { A: "1", TF_DATA_DIR: "/x" }, "/c/u", V)).toEqual({ A: "1", CHOUDOUFU_DATA_HOME: "/c/u/engine-home", CHOUDOUFU_STATE_CACHE: "off" });
    expect(engineHome("/c/u")).toBe("/c/u/engine-home");
    expect(engineArgs("/p/net", ["live-check", "-json", "."])).toEqual(["-chdir=/p/net", "live-check", "-json", "."]);
    expect(unitEnv("terraform", {}, "/c/u", V)).toEqual({});
    expect(unitEnv("terraform", {}, "/c/u", { ...dev, stateLayout: "workspaces" })).toEqual({ TF_WORKSPACE: "dev" });
  });

  it("hands a secret id named by value_from env:<NAME> to the engine alone, with every provider log setting dropped", () => {
    const v = { ...V, pairValues: { BEHOLD_PAIR_RANDOM_PASSWORD_W: "planted-0000" } };
    const base = { TF_LOG: "debug", TF_LOG_PATH: "/tmp/x.log", TF_LOG_PROVIDER: "trace", A: "1" };
    const e = unitEnv("engine", base, "/c/u", v);
    expect(e.BEHOLD_PAIR_RANDOM_PASSWORD_W).toBe("planted-0000");
    for (const k of ["TF_LOG", "TF_LOG_PATH", "TF_LOG_PROVIDER", "TF_LOG_CORE"]) expect(e[k]).toBeUndefined();
    const t = unitEnv("terraform", base, "/c/u", v);
    expect(t.BEHOLD_PAIR_RANDOM_PASSWORD_W).toBeUndefined();
    expect(t.TF_LOG).toBe("debug");
  });

  it("refuses one deployment's terraform while another's import blocks are in the folder", async () => {
    const dir = project();
    writeFileSync(join(dir, "net", "imports.prod.tf"), "");
    const c = await checkRun("tfplan", "net", { deployment: "dev" }, { projectDir: dir, env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net", "app"] });
    expect(c.checks.find((x) => x.key === "other-imports")).toMatchObject({ status: "fail", text: expect.stringMatching(/^imports\.prod\.tf is still in net/) });
    expect(otherImports(join(dir, "net"), "imports.prod.tf")).toEqual([]);
  });

  it("never runs terraform in a deployment's workspace that is not in the bucket yet: the s3 backend would write an empty state for it", async () => {
    const dir = project();
    const asked: string[] = [];
    const s3 = (has: boolean) => ({ hasObject: async (_b: string, key: string) => (asked.push(key), has), versioning: async () => "Enabled" });
    const ws = { deployment: "dev", stateWhere: "s3", stateBucket: "acme-state", statePrefix: "infra", stateRegion: "us-east-1", stateLayout: "workspaces" };
    for (const run of ["tfinit", "tfplan", "generate"] as const) {
      const c = await checkRun(run, "net", ws, { projectDir: dir, env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net"], s3: s3(false) });
      expect(c.checks.find((x) => x.key === "workspace")).toEqual({
        key: "workspace",
        status: "fail",
        text: "The dev workspace is not in the bucket yet (s3://acme-state/env:/dev/infra/net/terraform.tfstate). terraform makes it on first use by writing an empty state there. behold writes nothing to the bucket, so you make it.",
        fix: "Run this yourself in your terminal, then check again: cd net && terraform init -reconfigure && terraform workspace new dev",
      });
      expect(c.ready).toBe(false);
    }
    expect(asked).toEqual(["env:/dev/infra/net/terraform.tfstate", "env:/dev/infra/net/terraform.tfstate", "env:/dev/infra/net/terraform.tfstate"]);
    // Through the runner: the run is refused and nothing is started.
    const h = harness({ s3: s3(false) });
    for (const run of ["tfinit", "tfplan"]) {
      const r = await h.post("/api/cold-start/run", { run, root: "net", inputs: ws });
      expect(r.status).toBe(422);
      expect(((await r.json()) as { check: { checks: { key: string; status: string }[] } }).check.checks.find((x) => x.key === "workspace")?.status).toBe("fail");
    }
    expect(h.calls).toEqual([]);
    const ok = await checkRun("tfplan", "net", ws, { projectDir: dir, env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net"], s3: s3(true) });
    expect(ok.checks.find((x) => x.key === "workspace")).toMatchObject({ status: "pass" });
  });

  it("reads the state bucket's own region and uses it when it is not the one given", async () => {
    const dir = project();
    const regions: string[] = [];
    const s3: S3Reads = { hasObject: async (_b, _k, region) => (regions.push(region), false), versioning: async () => "Enabled", bucketRegion: async (b) => (b === "far-state" ? "eu-west-1" : "us-east-1") };
    const inputs = { stateWhere: "s3", stateBucket: "far-state", statePrefix: "infra", stateRegion: "us-east-1" };
    const c = await checkRun("tfinit", "net", inputs, { projectDir: dir, env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net"], s3 });
    expect(c.checks.find((x) => x.key === "state-region")).toEqual({ key: "state-region", status: "pass", text: "The bucket far-state is in eu-west-1, so the state's backend names eu-west-1." });
    expect(regions.every((r) => r === "eu-west-1")).toBe(true);
    const h = harness({ s3 });
    const shown = (await h.get("/api/cold-start/backend-edit?root=net&stateWhere=s3&stateBucket=far-state&statePrefix=infra&stateRegion=us-east-1")) as { edit: { diff: string[] } };
    expect(shown.edit.diff).toContain('+     region = "eu-west-1"');
  });

  it("checks each deployment's own key before its init names it: something there is refused unless it is this deployment's state", async () => {
    const dir = project();
    const keys = { deployment: "prod", stateWhere: "s3", stateBucket: "acme-state", statePrefix: "infra", stateRegion: "us-east-1" };
    const s3 = (has: boolean) => ({ hasObject: async () => has, versioning: async () => "Enabled" });
    const base = { projectDir: dir, env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net"] };
    const taken = await checkRun("tfinit", "net", keys, { ...base, s3: s3(true) });
    expect(taken.checks.find((x) => x.key === "state-empty")).toMatchObject({ status: "fail", text: "Something is already at s3://acme-state/infra/net/terraform.prod.tfstate. behold will not point net (prod) at it: it may be a state you need, and a new one written over it would lose it." });
    // Its own state, once its apply wrote it there, is no reason to stop.
    const own = await checkRun("tfinit", "net", keys, { ...base, s3: s3(true), targets: { "net#prod": "s3://acme-state/infra/net/terraform.prod.tfstate" } });
    expect(own.checks.find((x) => x.key === "state-empty")).toMatchObject({ status: "pass" });
    expect((await checkRun("tfinit", "net", keys, { ...base, s3: s3(false) })).checks.find((x) => x.key === "state-empty")).toMatchObject({ status: "pass", text: "Nothing is at s3://acme-state/infra/net/terraform.prod.tfstate yet." });
  });

  it("checks a deployment's reads against that deployment's account", async () => {
    const c = await checkRun("tfplan", "net", { deployment: "prod", account: "999999999999" }, { projectDir: project(), env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net"] });
    expect(c.checks.find((x) => x.key === "account")).toMatchObject({ status: "fail", text: expect.stringContaining("prod deployment is in account 999999999999") });
  });

  it("leaves the folder's lock file byte for byte as it was after an engine call that rewrote it", async () => {
    const h = harness();
    const lock = join(h.dir, "net", ".terraform.lock.hcl");
    const original = '# This file is maintained automatically by "terraform init".\nprovider "registry.terraform.io/hashicorp/aws" {\n  version = "6.63.0"\n}\n';
    writeFileSync(lock, original);
    await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} });
    expect(h.calls[0]!.opts).toMatchObject({ cwd: join(h.dir, "net") });
    const env = (h.calls[0]!.opts as unknown as { env: Record<string, string> }).env;
    expect(env.CHOUDOUFU_DATA_HOME).toMatch(/units\/net\/_\/engine-home$/);
    expect(env.TF_DATA_DIR).toBeUndefined();
    expect(h.calls[0]!.args[0]).toBe(`-chdir=${join(h.dir, "net")}`);
    writeFileSync(lock, 'provider "registry.opentofu.org/hashicorp/aws" {}\n');
    h.children[0]!.stdout.write("{}");
    h.children[0]!.emit("close", 0, null);
    await tick();
    expect(readFileSync(lock, "utf8")).toBe(original);
  });

  it("removes a lock file an engine call made where there was none, and nothing else", async () => {
    const h = harness();
    const lock = join(h.dir, "app", ".terraform.lock.hcl");
    await h.post("/api/cold-start/run", { run: "check", root: "app", inputs: {} });
    writeFileSync(lock, "made by the engine\n");
    h.children[0]!.emit("close", 0, null);
    await tick();
    expect(existsSync(lock)).toBe(false);
    expect(existsSync(join(h.dir, "app", "main.tf"))).toBe(true);
    expect(restoreLock(join(h.dir, "app"), snapshotLock(join(h.dir, "app"), join(h.cache, "u")))).toBeUndefined();
  });

  it("keeps a deployment's run under its own key and lists it", async () => {
    const h = harness();
    await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: { deployment: "dev" } });
    h.children[0]!.stdout.write("{}");
    h.children[0]!.emit("close", 0, null);
    await tick();
    const r = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string; deployment: string }> };
    expect(r.runs["check@net#dev"]).toMatchObject({ state: "succeeded", deployment: "dev" });
    const roots = (await h.get("/api/cold-start/roots?units=net%23prod")) as { roots: { dir: string; units: Record<string, unknown> }[] };
    expect(Object.keys(roots.roots.find((x) => x.dir === "net")!.units)).toEqual(["dev", "prod"]);
  });

  it("removes a deployment's imports file once its plan says no changes, and lists it as removed", async () => {
    const h = harness();
    const main = join(h.dir, "net", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
    const imports = join(h.dir, "net", "imports.dev.tf");
    writeFileSync(imports, `${IMPORTS_HEADER} from dev.pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n`);
    const res = await h.post("/api/cold-start/run", { run: "tfplan", root: "net", inputs: { deployment: "dev" } });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(202);
    h.children[0]!.stdout.write("No changes. Your infrastructure matches the configuration.\n");
    h.children[0]!.emit("close", 0, null);
    await tick();
    expect(existsSync(imports)).toBe(false);
    const roots = (await h.get("/api/cold-start/roots")) as { written: Written[] };
    expect(roots.written).toContainEqual({ file: "net/imports.dev.tf", how: "removed", by: "the plan that said no changes" });
  });

  it("takes the import blocks that read a variable out once the plan says no changes, and keeps no secret in the record", async () => {
    const h = harness();
    const main = join(h.dir, "net", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
    const pw = "Lit3ral-Pa55word";
    writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n\nimport {\n  to = random_password.hook\n  id = var.import_random_password_hook\n}\n\nvariable "import_random_password_hook" {\n  type = string\n}\n\nimport {\n  to = random_password.db\n  id = "${pw}"\n}\n`);
    // The block behold writes for a secret: through the route, never with the value.
    const w = await h.post("/api/cold-start/value-import", { root: "net", address: "random_password.web" });
    expect(await w.json()).toEqual({ ok: true, file: "net/imports-by-value.tf", variable: "import_random_password_web" });
    expect((await h.post("/api/cold-start/value-import", { root: "net", address: "random_password.db" })).status).toBe(409);
    const res = await h.post("/api/cold-start/run", { run: "tfplan", root: "net" });
    expect(res.status).toBe(202);
    h.children[0]!.stdout.write("No changes. Your infrastructure matches the configuration.\n");
    h.children[0]!.emit("close", 0, null);
    await tick();
    expect(existsSync(join(h.dir, "net", "imports-by-value.tf"))).toBe(false);
    const left = readFileSync(join(h.dir, "net", "imports.tf"), "utf8");
    expect(left).not.toContain("import_random_password");
    expect(left).toContain("to = aws_vpc.main");
    for (const f of ["imports.tf", "imports-by-value.tf"]) {
      const kept = readFileSync(join(h.dir, RECORD_DIR, "net", f), "utf8");
      expect(kept).not.toContain(pw);
    }
    expect(readFileSync(join(h.dir, RECORD_DIR, "net", "imports-by-value.tf"), "utf8")).toContain("var.import_random_password_web");
    // The ledger names what is there: the by-value file made and taken out again is gone from it, and the record's copies are named.
    const written = ((await h.get("/api/cold-start/roots")) as { written: { file: string; how: string; missing?: boolean }[] }).written;
    expect(written.some((w) => w.file === "net/imports-by-value.tf")).toBe(false);
    expect(written).toContainEqual(expect.objectContaining({ file: `${RECORD_DIR}/net/imports-by-value.tf`, how: "created" }));
    expect(written).toContainEqual(expect.objectContaining({ file: `${RECORD_DIR}/net/imports.tf`, how: "created" }));
    expect(written).toContainEqual(expect.objectContaining({ file: "net/imports.tf", how: "edited" }));
    expect(written.some((w) => w.missing)).toBe(false);
  });

  it("says above a generated value's import block which resource held its id, once", () => {
    const text = `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_sqs_queue.callbacks\n  id = "q"\n}\n\nimport {\n  to = random_id.callback_token\n  id = "_7L"\n}\n`;
    const rec = [
      { address: "random_id.callback_token", found_in: { address: "aws_sqs_queue.callbacks", attribute: "name" }, import_id: "_7L" },
      { address: "random_password.db", found_in: null, error: "No matched resource has an argument that holds it." },
      { address: "random_password.hook", found_in: { address: "aws_ssm_parameter.h", attribute: "value" }, secret: true, import_id_variable: "import_random_password_hook" },
    ];
    const out = noteValueSources(text, rec);
    expect(out).toContain("import {\n  to = random_id.callback_token\n  # id read from aws_sqs_queue.callbacks.name\n  id = \"_7L\"\n}");
    expect(noteValueSources(out, rec)).toBe(out);
    expect(out.match(/id read from/g)).toHaveLength(1);
  });

  it("counts a plan's read as going from the moment the plan ends: no caller sees the plan ended and nothing going", async () => {
    const h = harness();
    const main = join(h.dir, "net", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
    writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n`);
    const res = await h.post("/api/cold-start/run", { run: "tfplan", root: "net" });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(202);
    h.children[0]!.stdout.write("Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
    h.children[0]!.emit("close", 0, null);
    // Before the read has started (it starts on the next turn of the loop), it is already counted.
    const runs = (await h.get("/api/cold-start/runs")) as { actives: string[] };
    expect(runs.actives.some((k) => k.startsWith("tfshow"))).toBe(true);
    await tick();
  });

  it("removes only an imports file the engine wrote", () => {
    const dir = project();
    writeFileSync(join(dir, "net", "imports.prod.tf"), "import {\n  to = aws_vpc.main\n  id = \"vpc-1\"\n}\n");
    expect(removeWrittenImports(join(dir, "net"), "imports.prod.tf")).toBe(false);
    expect(existsSync(join(dir, "net", "imports.prod.tf"))).toBe(true);
    expect(removeWrittenImports(join(dir, "net"), "imports.none.tf")).toBe(false);
    // A file the guide made and took out again leaves the folder as it was: nothing to undo.
    expect(noteRemoved([{ file: "a", how: "created", by: "x" }], ["a"], "y")).toEqual([]);
    expect(noteRemoved([{ file: "a", how: "edited", by: "x" }], ["a"], "y")).toEqual([{ file: "a", how: "removed", by: "y" }]);
    expect(noteRemoved([], ["a"], "y")).toEqual([{ file: "a", how: "removed", by: "y" }]);
  });

  it("reads the first JSON document, past a warning printed after it", () => {
    expect(jsonOf('{"a":{"b":"}"}}\nWarning: No estate declared {x}\n')).toEqual({ a: { b: "}" } });
    expect(jsonOf("no json")).toBeUndefined();
  });
});

describe("git, before the guide writes", () => {
  it("reads the branch and each uncommitted file", () => {
    expect(parseGitStatus("## main...origin/main [ahead 1]\n M net/main.tf\n?? notes.txt\n")).toEqual({ branch: "main", changes: [{ status: "M", file: "net/main.tf" }, { status: "??", file: "notes.txt" }] });
    expect(parseGitStatus("## No commits yet on main\n").branch).toBe("main");
  });

  it("answers the route from the reader, and lists what the guide wrote, made or changed", async () => {
    const h = harness();
    const runner = coldStartRunner({ projectDir: () => h.dir, cacheRoot: () => h.cache, git: () => ({ repo: true, branch: "main", changes: [] }) });
    const app = new Hono();
    mountColdStartRuns(app, runner, { projectDir: () => h.dir });
    expect(await (await app.request("/api/cold-start/git")).json()).toEqual({ repo: true, branch: "main", changes: [] });
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), '{"pairs":"v1"}\n');
    await app.request("/api/cold-start/pair-line", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ root: "net", line: '{"address":"aws_vpc.main","id":"vpc-1"}' }) });
    await app.request("/api/cold-start/estate-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ root: "app", inputs: { estate: "acme-app", bucket: "acme-records", bucketRegion: "us-east-1" } }) });
    const roots = (await (await app.request("/api/cold-start/roots")).json()) as { written: Written[] };
    expect(roots.written).toEqual([
      { file: "net/pairs.jsonl", how: "edited", by: "a pair by hand" },
      { file: "app/estate.chdf.hcl", how: "created", by: "the estate file" },
    ]);
    expect(noteWritten([{ file: "a", how: "created", by: "x" }], [{ file: "a", how: "edited", by: "y" }])).toEqual([{ file: "a", how: "created", by: "x" }]);
  });
});

describe("where the state will live, before the edit", () => {
  const s3 = (has: boolean | { why: string; missingBucket?: boolean }, versioning: string | { why: string } = "Enabled"): S3Reads => ({ hasObject: async () => has, versioning: async () => versioning });
  const place = { kind: "s3" as const, bucket: "acme-state", prefix: "infra", region: "us-east-1" };

  it("refuses a key that already holds something, and says why in plain words", async () => {
    const t = await stateTarget(project(), "net", V, place, { env: {}, s3: s3(true), tfVersion: () => "1.9.8" });
    expect(t).toMatchObject({ empty: false, where: "s3://acme-state/infra/net/terraform.tfstate", lockfile: false });
    expect(t.checks.find((c) => c.key === "state-empty")).toMatchObject({ status: "fail", text: expect.stringMatching(/^Something is already at s3:\/\/acme-state\/infra\/net\/terraform\.tfstate/) });
    expect(t.checks.find((c) => c.key === "locking")).toMatchObject({ status: "warn" });
  });

  it("reads the bucket's encryption, and warns without holding when it is off", async () => {
    const on = await stateTarget(project(), "net", V, place, { env: {}, s3: { ...s3(false), encryption: async () => "AES256" }, tfVersion: () => "1.15.8" });
    expect(on.checks.find((c) => c.key === "encryption")).toMatchObject({ status: "pass", text: "The bucket encrypts each object at rest (AES256). The state holds secrets in plain text, so this matters." });
    const off = await stateTarget(project(), "net", V, place, { env: {}, s3: { ...s3(false), encryption: async () => "" }, tfVersion: () => "1.15.8" });
    expect(off.checks.find((c) => c.key === "encryption")).toMatchObject({ status: "warn", text: "The bucket does not encrypt objects at rest. The state holds secrets in plain text.", fix: expect.stringContaining("aws s3api get-bucket-encryption --bucket acme-state") });
    expect(off.empty).toBe(true);
    const local = await stateTarget(project(), "net", V, { kind: "local" }, { env: {}, s3: s3(false), tfVersion: () => "1.15.8" });
    expect(local.checks.find((c) => c.key === "local-safety")).toMatchObject({ status: "warn", text: "A state file in the folder keeps no old versions and takes no lock. It holds secrets in plain text." });
  });

  it("passes an empty key, and recommends versioning with the line to check it", async () => {
    const t = await stateTarget(project(), "net", V, place, { env: {}, s3: s3(false, "Suspended"), tfVersion: () => "1.15.8" });
    expect(t).toMatchObject({ empty: true, lockfile: true });
    expect(t.checks.find((c) => c.key === "versioning")).toMatchObject({ status: "warn", fix: expect.stringContaining("aws s3api get-bucket-versioning --bucket acme-state") });
  });

  it("says a missing bucket once, with the line that makes it, and reads no versioning of it", async () => {
    let asked = false;
    const reads: S3Reads = { hasObject: async () => ({ why: "NoSuchBucket", missingBucket: true }), versioning: async () => ((asked = true), { why: "NoSuchBucket" }) };
    const t = await stateTarget(project(), "net", V, { ...place, region: "us-east-2" }, { env: {}, s3: reads, tfVersion: () => "1.15.8" });
    expect(asked).toBe(false);
    expect(t.checks.find((c) => c.key === "versioning")).toBeUndefined();
    expect(t.checks.find((c) => c.key === "state-bucket")).toMatchObject({ status: "fail", fix: expect.stringContaining("aws s3api create-bucket --bucket acme-state --region us-east-2 --create-bucket-configuration LocationConstraint=us-east-2") });
    expect(statePlace({ ...V, stateWhere: "s3", stateBucket: "" })).toEqual({ problem: { field: "stateBucket", text: "Name the S3 bucket the state will live in." } });
  });

  it("checks a deployment's own key, and a local file", async () => {
    const dir = project();
    const t = await stateTarget(dir, "net", { ...V, deployment: "prod" }, place, { env: {}, s3: s3(false), tfVersion: () => "1.15.8" });
    expect(t.key).toBe("infra/net/terraform.prod.tfstate");
    writeFileSync(join(dir, "net", "terraform.tfstate"), "{}");
    const local = await stateTarget(dir, "net", V, { kind: "local" }, { env: {}, s3: s3(false), tfVersion: () => "" });
    expect(local).toMatchObject({ empty: false, where: "net/terraform.tfstate" });
  });

  it("will not write the backend edit onto a key that holds something", async () => {
    const dir = project();
    const runner = coldStartRunner({ projectDir: () => dir, cacheRoot: () => dir, s3: s3(true), tfVersion: () => "1.15.8" });
    const inputs = { stateWhere: "s3", stateBucket: "acme-state", statePrefix: "infra", stateRegion: "us-east-1" };
    const shown = runner.backendEditFor(dir, "net", inputs) as { edit: { sha: string; diff: string[] } };
    expect(shown.edit.diff).toContain("+     use_lockfile = true");
    const r = await runner.writeBackendEdit(dir, "net", inputs, shown.edit.sha);
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(readFileSync(join(dir, "net", "main.tf"), "utf8")).toContain("cloud {");
    expect(supportsLockfile("1.10.0")).toBe(true);
    expect(supportsLockfile("1.9.9")).toBe(false);
  });

  it("leaves the key out of a block shared by deployments with a key each", () => {
    expect(backendBlock({ ...place, layout: "keys" }, "net", "  ", true)).not.toContain("key    =");
    expect(backendBlock({ ...place, layout: "workspaces" }, "net", "  ", true)).toContain('key    = "infra/net/terraform.tfstate"');
  });
});

describe("reads of another folder's state", () => {
  function estate(): string {
    const dir = mkdtempSync(join(tmpdir(), "behold-cs-reads-"));
    const tf = (root: string, ws: string, extra = "") => {
      mkdirSync(join(dir, root), { recursive: true });
      writeFileSync(join(dir, root, "main.tf"), `terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "${ws}"\n    }\n  }\n}\nresource "aws_vpc" "main" {}\n${extra}`);
    };
    tf("network", "network-prod");
    tf("app", "app-prod", 'locals {\n  net = data.terraform_remote_state.network.outputs\n}\nresource "aws_instance" "a" {\n  subnet_id = local.net.subnet_id\n  vpc_security_group_ids = [data.terraform_remote_state.network.outputs.sg_id]\n}\n');
    writeFileSync(join(dir, "app", "remote.tf"), 'data "terraform_remote_state" "network" {\n  backend = "remote"\n\n  config = {\n    organization = "acme"\n    workspaces = {\n      name = "network-${var.env}"\n    }\n  }\n}\n\ndata "terraform_remote_state" "other" {\n  backend = "remote"\n  config = {}\n}\n');
    return dir;
  }

  it("finds each read with its file, line and the outputs the code reads from it, and the folder it names", () => {
    const dir = estate();
    const reads = remoteReads(join(dir, "app"));
    expect(reads.map((r) => [r.address, r.file, r.line, r.backend, r.workspace, r.outputs])).toEqual([
      ["data.terraform_remote_state.network", "remote.tf", 1, "remote", "network-${var.env}", ["sg_id", "subnet_id"]],
      ["data.terraform_remote_state.other", "remote.tf", 12, "remote", "", []],
    ]);
    const roots = [{ dir: "network", workspace: "network-prod" }, { dir: "app", workspace: "app-prod" }];
    expect(upstreamOf(reads[0]!, roots, "app")).toBe("network");
    expect(upstreamOf(reads[1]!, roots, "app")).toBe("");
    // Two environments with a folder of the same name: prod's app reads prod's network, by its own former workspace or by the nearer folder.
    const envs = [{ dir: "envs/dev/network", workspace: "network-dev" }, { dir: "envs/prod/network", workspace: "network-prod" }, { dir: "envs/prod/app", workspace: "app-prod" }];
    expect(upstreamOf({ name: "network", workspace: "network-${var.env}", key: "" }, envs, "envs/prod/app")).toBe("envs/prod/network");
    expect(upstreamOf({ name: "network", workspace: "network-prod", key: "" }, envs, "envs/prod/app")).toBe("envs/prod/network");
    expect(upstreamOf({ name: "network", workspace: "", key: "" }, [{ dir: "envs/dev/network" }, { dir: "envs/prod/network" }, { dir: "envs/prod/app" }], "envs/prod/app")).toBe("envs/prod/network");
    // No way to tell them apart: no folder is named, and the candidates are given for the person to choose.
    const twins = [{ dir: "a/network" }, { dir: "b/network" }, { dir: "app" }];
    expect(upstreamOf({ name: "network", workspace: "", key: "" }, twins, "app")).toBe("");
    expect(upstreamCandidates({ name: "network", workspace: "", key: "" }, twins, "app")).toEqual(["a/network", "b/network"]);
    expect(folderOrder(["app", "network"], { app: ["network"] })).toEqual(["network", "app"]);
    expect(folderOrder(["a", "b"], { a: ["b"], b: ["a"] })).toHaveLength(2);
    // Folders that read nothing first, in found order; then each tier after the folders it reads.
    expect(folderOrder(["app", "data", "identity", "network", "observability"], { app: ["network", "data"], data: ["identity"], observability: ["network"] })).toEqual(["identity", "network", "data", "observability", "app"]);
  });

  it("points one read at the upstream's new state: a diff, a sha guard, and only that data source changes", () => {
    const dir = estate();
    const place = { kind: "s3" as const, bucket: "acme-state", prefix: "infra", region: "us-east-1" };
    const before = readFileSync(join(dir, "app", "remote.tf"), "utf8");
    const e = remoteStateEdit(dir, "app", "network", place, "network");
    if ("none" in e) throw new Error(e.none);
    expect(e.file).toBe("app/remote.tf");
    expect(e.diff).toContain('-   backend = "remote"');
    expect(e.diff).toContain('+   backend = "s3"');
    expect(e.diff).toContain('+     key    = "infra/network/terraform.tfstate"');
    expect(applyRemoteStateEdit(dir, "app", "network", place, "network", "0".repeat(64))).toMatchObject({ ok: false, status: 409 });
    expect(readFileSync(join(dir, "app", "remote.tf"), "utf8")).toBe(before);
    expect(applyRemoteStateEdit(dir, "app", "network", place, "network", e.sha)).toEqual({ ok: true, file: "app/remote.tf" });
    const after = readFileSync(join(dir, "app", "remote.tf"), "utf8");
    // The other read, and everything outside the one block, is untouched.
    expect(after.slice(after.indexOf('data "terraform_remote_state" "other"'))).toBe(before.slice(before.indexOf('data "terraform_remote_state" "other"')));
    expect(after.startsWith('data "terraform_remote_state" "network" {\n')).toBe(true);
    expect(after).not.toContain("platform");
    expect(remoteReads(join(dir, "app"))[0]).toMatchObject({ backend: "s3", key: "infra/network/terraform.tfstate" });
    const local = remoteStateEdit(dir, "app", "other", { kind: "local" }, "network");
    if ("none" in local) throw new Error(local.none);
    expect(local.diff).toContain('+     path = "../network/terraform.tfstate"');
    expect(lineDiff("a\nb\nc", "a\nx\nc")).toEqual(["- b", "+ x"]);
  });

  it("moves one read onto the engine's published outputs: the block, every reference, a sha guard over each file", () => {
    const dir = estate();
    const e = estateOutputsEdit(dir, "app", "network", "acme-network");
    if ("none" in e) throw new Error(e.none);
    expect(e.files.map((f) => f.file)).toEqual(["app/main.tf", "app/remote.tf"]);
    expect(e.names).toEqual(["sg_id", "subnet_id"]);
    expect(e.diff).toEqual([
      "app/main.tf",
      "-   net = data.terraform_remote_state.network.outputs",
      "- }",
      "- resource \"aws_instance\" \"a\" {",
      "-   subnet_id = local.net.subnet_id",
      "-   vpc_security_group_ids = [data.terraform_remote_state.network.outputs.sg_id]",
      "+   net = data.terraform_estate_outputs.network.values",
      "+ }",
      "+ resource \"aws_instance\" \"a\" {",
      "+   subnet_id = local.net.subnet_id",
      "+   vpc_security_group_ids = [data.terraform_estate_outputs.network.values.sg_id]",
      "app/remote.tf",
      '- data "terraform_remote_state" "network" {',
      '-   backend = "remote"',
      "- ",
      "-   config = {",
      '-     organization = "acme"',
      "-     workspaces = {",
      '-       name = "network-${var.env}"',
      "-     }",
      "-   }",
      '+ data "terraform_estate_outputs" "network" {',
      '+   estate = "acme-network"',
      '+   names  = ["sg_id", "subnet_id"]',
    ]);
    const before = readFileSync(join(dir, "app", "remote.tf"), "utf8");
    expect(applyEstateOutputsEdit(dir, "app", "network", "acme-network", "0".repeat(64))).toMatchObject({ ok: false, status: 409 });
    expect(readFileSync(join(dir, "app", "remote.tf"), "utf8")).toBe(before);
    expect(applyEstateOutputsEdit(dir, "app", "network", "acme-network", e.sha)).toEqual({ ok: true, files: ["app/main.tf", "app/remote.tf"] });
    // The other read stays as it was, and the moved one is no longer a state read.
    expect(readFileSync(join(dir, "app", "remote.tf"), "utf8")).toContain('data "terraform_remote_state" "other" {\n  backend = "remote"\n  config = {}\n}\n');
    expect(remoteReads(join(dir, "app")).map((r) => r.address)).toEqual(["data.terraform_remote_state.other"]);
    // A read whose outputs behold cannot name has no edit by text, and says where.
    expect(estateOutputsEdit(dir, "app", "other", "acme-network")).toEqual({ none: "app/remote.tf:6: behold found no output read by name from data.terraform_remote_state.other." });
  });

  it("reads the engine's answers for publishing: the outputs an estate has published, and a plan that changes outputs only", () => {
    expect(publishedOutputs({ vpc_id: { sensitive: false, type: "string", value: "vpc-1" }, b: {} })).toEqual(["b", "vpc_id"]);
    expect(publishedOutputs({})).toEqual([]);
    expect(publishedOutputs(undefined)).toEqual([]);
    const outputsOnly = 'Changes to Outputs:\n  + app_instance_profile_name = "qfl-prod-app"\n  + role_arns                 = {\n      + app-instance   = "arn:aws:iam::1:role/a"\n      + flow_logs      = "arn:aws:iam::1:role/b"\n    }\n\nYou can apply this plan to save these new output values to the OpenTofu\nstate, without changing any real infrastructure.\n';
    expect(outputsPlanView(outputsOnly)).toEqual({ noChanges: false, resources: [], outputs: ["app_instance_profile_name", "role_arns"] });
    expect(outputsPlanView(`  # aws_vpc.main will be updated in-place\nPlan: 0 to add, 1 to change, 0 to destroy.\n\n${outputsOnly}`).resources).toEqual(["aws_vpc.main"]);
    expect(outputsPlanView("No changes. Your infrastructure matches the configuration.\n")).toEqual({ noChanges: true, resources: [], outputs: [] });
    // The live walk's messaging plan: two subscriptions gain the provider's defaults in place, and outputs.
    const sub = (k: string) => `  # aws_sns_topic_subscription.to_queue["${k}"] will be updated in-place\n  ~ resource "aws_sns_topic_subscription" "to_queue" {\n      + confirmation_timeout_in_minutes = 1\n      + endpoint_auto_confirms          = false\n        id                              = "arn:aws:sns:us-east-2:1:${k}:x"\n        # (9 unchanged attributes hidden)\n    }\n\n`;
    const messaging = `${sub("order-events")}${sub("shipment-events")}Plan: 0 to add, 2 to change, 0 to destroy.\n\nChanges to Outputs:\n  + orders_queue_url = "https://sqs"\n  + topic_arns       = {\n      + order-events    = "arn:1"\n    }\n`;
    const read = enginePlanRead(messaging);
    expect(read.summary).toMatchObject({ add: 0, change: 2, destroy: 0 });
    expect(read.updates).toEqual(["order-events", "shipment-events"].map((k) => ({ address: `aws_sns_topic_subscription.to_queue["${k}"]`, attrs: ["confirmation_timeout_in_minutes", "endpoint_auto_confirms"] })));
    expect(read.outputs).toEqual(["orders_queue_url", "topic_arns"]);
    // The same changes planned again keep one key; other changes another.
    expect(enginePlanRead(messaging).sig).toBe(read.sig);
    expect(enginePlanRead(sub("order-events") + "Plan: 0 to add, 1 to change, 0 to destroy.\n").sig).not.toBe(read.sig);
  });

  it("serves the read edit only for a read the folder has and a folder behold found", async () => {
    const dir = estate();
    const runner = coldStartRunner({ projectDir: () => dir, cacheRoot: () => dir, roots: () => ["network", "app"] });
    const app = new Hono();
    mountColdStartRuns(app, runner, { projectDir: () => dir });
    expect((await app.request("/api/cold-start/remote-edit?root=app&name=network&upstream=../x&stateWhere=local")).status).toBe(400);
    expect((await app.request("/api/cold-start/remote-edit?root=app&name=nope&upstream=network&stateWhere=local")).status).toBe(400);
    const shown = (await (await app.request("/api/cold-start/remote-edit?root=app&name=network&upstream=network&stateWhere=local")).json()) as { edit: { sha: string; read: string } };
    expect(shown.edit.read).toBe("data.terraform_remote_state.network");
    const post = await app.request("/api/cold-start/remote-edit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ root: "app", name: "network", upstream: "network", inputs: { stateWhere: "local" }, sha: shown.edit.sha }) });
    expect(post.status).toBe(200);
  });

  it("points a deployment's read at the key of the upstream folder, which is deployed once", async () => {
    const dir = estate();
    const runner = coldStartRunner({ projectDir: () => dir, cacheRoot: () => dir, roots: () => ["network", "app"] });
    const app = new Hono();
    mountColdStartRuns(app, runner, { projectDir: () => dir });
    const q = "root=app&name=network&upstream=network&stateWhere=s3&stateBucket=acme-state&stateRegion=us-east-1&statePrefix=infra&deployment=dev";
    const shown = (await (await app.request(`/api/cold-start/remote-edit?${q}`)).json()) as { edit: { diff: string[] } };
    expect(shown.edit.diff.join("\n")).toContain('key    = "infra/network/terraform.tfstate"');
    expect(shown.edit.diff.join("\n")).not.toContain("network/dev/");
  });
});

describe("a folder deployed twice, set up for one deployment at a time", () => {
  it("names the other deployment's backend setting, and nothing when it is this one's", () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-dep-"));
    mkdirSync(join(dir, ".terraform"));
    writeFileSync(join(dir, ".terraform", "terraform.tfstate"), JSON.stringify({ backend: { type: "local", config: { path: "terraform.prod.tfstate" } } }));
    expect(initializedForOther(dir, ["-reconfigure", "-backend-config=path=terraform.stage.tfstate"])).toBe("path = terraform.prod.tfstate");
    expect(initializedForOther(dir, ["-reconfigure", "-backend-config=path=terraform.prod.tfstate"])).toBeUndefined();
    expect(initializedForOther(join(dir, "none"), ["-backend-config=path=x"])).toBeUndefined();
  });
});

describe("a CHOUDOUFU_BIN that names no file", () => {
  it("finds no engine and says what to fix, never another engine on PATH", () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-bin-"));
    const onPath = join(dir, "choudoufu");
    writeFileSync(onPath, "#!/bin/sh\n", { mode: 0o755 });
    const env = { PATH: dir, CHOUDOUFU_BIN: join(dir, "gone") };
    expect(findEngine(env)).toBeUndefined();
    expect(defaultResolve("engine", env)).toMatchObject({ missing: `CHOUDOUFU_BIN is set to ${join(dir, "gone")}, and there is no file there.` });
    expect(findEngine({ PATH: dir })).toMatchObject({ path: onPath, from: "path" });
  });
});

describe("an engine on PATH older than the pinned version", () => {
  it("gives way to behold's installed engine; CHOUDOUFU_BIN still wins", () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-old-"));
    const bin = (d: string, v: string) => {
      mkdirSync(d, { recursive: true });
      const f = join(d, "choudoufu");
      writeFileSync(f, `#!/bin/sh\necho '{"choudoufu_version":"${v}"}'\n`, { mode: 0o755 });
      return f;
    };
    const old = bin(join(dir, "bin"), "0.1.0");
    const env = { PATH: join(dir, "bin"), XDG_DATA_HOME: join(dir, "data") };
    expect(findEngine(env)).toMatchObject({ path: old, from: "path" });
    const mine = bin(engineInstallDir(env), ENGINE_VERSION);
    expect(findEngine(env)).toMatchObject({ path: mine, from: "installed" });
    expect(findEngine({ ...env, CHOUDOUFU_BIN: old })).toMatchObject({ path: old, from: "CHOUDOUFU_BIN" });
  });
});

describe("an imports run's left-out pairs", () => {
  it("lists each refused or missing entry with its reason, and nothing else", () => {
    const doc = { entries: [{ address: "a.b", status: "REFUSED", reason: "no" }, { address: "c.d", status: "WOULD_WRITE" }, { address: "e.f", status: "MISSING" }, "junk"] };
    expect(importsLeftOut(doc)).toEqual([{ address: "a.b", reason: "no" }, { address: "e.f", reason: "" }]);
    expect(importsLeftOut(undefined)).toEqual([]);
  });

  it("reads a pairimports run's -ids report from under imports_out", () => {
    const ids = { entries: [{ address: "a.b", status: "REFUSED", reason: "no" }] };
    expect(importsLeftOut(importsDoc("pairimports", { counts: {}, imports_out: ids }))).toEqual([{ address: "a.b", reason: "no" }]);
    expect(importsDoc("imports", ids)).toBe(ids);
    expect(importsDoc("pairimports", undefined)).toBeUndefined();
  });

  it("takes the imports run that ended last as the one behind the imports file", () => {
    const at = (t: string) => ({ startedAt: t, endedAt: t });
    expect(newestImportsRun(at("2026-12-12T10:00:00Z"), at("2026-12-12T11:00:00Z"))).toBe("pairimports");
    expect(newestImportsRun(at("2026-12-12T12:00:00Z"), at("2026-12-12T11:00:00Z"))).toBe("imports");
    expect(newestImportsRun(undefined, at("2026-12-12T11:00:00Z"))).toBe("pairimports");
    expect(newestImportsRun(at("2026-12-12T11:00:00Z"), undefined)).toBe("imports");
    expect(newestImportsRun(undefined, undefined)).toBeUndefined();
  });
});

describe("reading a saved plan", () => {
  const plan = {
    resource_changes: [
      { address: "aws_db_instance.main", mode: "managed", type: "aws_db_instance", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "db-1" }, before: { password: null, engine: "pg", tags_all: {} }, after: { engine: "pg" }, after_unknown: { password: true, tags_all: true } } },
      { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "vpc-1" }, before: {}, after: {} } },
      { address: "random_password.db", mode: "managed", type: "random_password", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["create"], before: null, after: { length: 24 } } },
      { address: "random_pet.suffix", mode: "managed", type: "random_pet", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["create"] } },
      { address: "aws_s3_bucket.logs", mode: "managed", type: "aws_s3_bucket", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["delete", "create"], before: { bucket: "logs-old" }, after: {}, after_unknown: { bucket: true } } },
      { address: "data.aws_caller_identity.me", mode: "data", type: "aws_caller_identity", change: { actions: ["read"] } },
    ],
    configuration: {
      root_module: {
        resources: [
          { address: "aws_db_instance.main", expressions: { password: { references: ["random_password.db.result", "random_password.db"] } } },
          { address: "aws_s3_bucket.logs", expressions: { bucket: { references: ["random_pet.suffix.id", "random_pet.suffix"] } } },
          { address: "aws_vpc.main", expressions: {} },
        ],
      },
    },
  };

  it("lists in-place changes with their attribute names, and the creates, replaces and imports", () => {
    const r = readPlanJson(plan)!;
    // The import read no password: the plan cannot tell the live one from the code's.
    expect(r.updates).toEqual([{ address: "aws_db_instance.main", attrs: ["password"], unread: ["password"] }]);
    expect(r.creates).toEqual(["random_password.db", "random_pet.suffix"]);
    expect(r.replaces).toEqual(["aws_s3_bucket.logs"]);
    expect(r.imports).toBe(2);
    expect(readPlanJson({})).toBeUndefined();
  });

  it("names an import's replace by the attributes that force it, not every computed one that changes", () => {
    const doc = {
      resource_changes: [
        {
          address: "x_topic.t",
          mode: "managed",
          type: "x_topic",
          change: { actions: ["delete", "create"], importing: { id: "t" }, before: { name: "old", arn: "a1", id: "t", tags_all: {} }, after: { name: "new", tags_all: { a: "b" } }, after_unknown: { arn: true, id: true }, replace_paths: [["name"]] },
        },
      ],
    };
    expect(readPlanJson(doc)!.importReplaces).toEqual([{ address: "x_topic.t", type: "x_topic", attrs: ["name"], generated: false, forced: true, read: { name: "old" }, forcingPaths: ['["name"]'] }]);
  });

  it("keeps each in-place change's old and new value, and only \"(secret)\" for a sensitive one, through to the kept guide", () => {
    const r = readPlanJson({ resource_changes: [{ address: "aws_lambda_function.f", mode: "managed", type: "aws_lambda_function", change: { actions: ["update"], before: { publish: false, environment: [{ a: 1 }], token: "old-tok" }, after: { publish: true, environment: [{ a: 2 }], token: "new-tok", last_modified: "x" }, after_unknown: { last_modified: true }, before_sensitive: { token: true }, after_sensitive: { token: true } } }] })!;
    // A list has no short text and an unknown value has none yet: only scalars show.
    expect(r.updates[0].values).toEqual({ publish: { before: "false", after: "true" }, token: { before: "(secret)", after: "(secret)" } });
    expect(JSON.stringify(r)).not.toMatch(/old-tok|new-tok/);
    const kept = readGuideKeptFrom({ accepted: { app: { at: "t", changes: [{ address: "aws_lambda_function.f", attributes: ["publish"], kind: "real", values: { publish: { before: "false", after: "true" }, other: { before: "x" } } }] } } });
    expect(kept.accepted.app.changes[0].values).toEqual({ publish: { before: "false", after: "true" } });
  });

  it("finds the values that lived only in the state, what uses each, and what the plan does to those", () => {
    const r = readPlanJson(plan)!;
    const withId = readPlanJson({ resource_changes: [{ address: "random_id.s", mode: "managed", type: "random_id", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["create"] } }] })!;
    expect(withId.generated[0].importHint).toContain("xxd -r -p | base64");
    const code = readPlanJson({ resource_changes: [{ address: "aws_lambda_function.f", mode: "managed", type: "aws_lambda_function", change: { actions: ["update"], importing: { id: "f" }, before: { source_code_hash: "", memory_size: 128 }, after: { source_code_hash: "abc", memory_size: 256 } } }] })!;
    expect(code.updates).toEqual([{ address: "aws_lambda_function.f", attrs: ["memory_size", "source_code_hash"], unread: ["source_code_hash"], values: { memory_size: { before: "128", after: "256" }, source_code_hash: { before: "", after: "abc" } } }]);
    expect(r.generated).toEqual([
      { address: "random_password.db", type: "random_password", provider: "registry.terraform.io/hashicorp/random", importId: "the password itself", importHint: expect.stringContaining("lifecycle ignore_changes"), consumers: [{ address: "aws_db_instance.main", action: "update", attrs: ["password"] }] },
      { address: "random_pet.suffix", type: "random_pet", provider: "registry.terraform.io/hashicorp/random", importId: "", consumers: [{ address: "aws_s3_bucket.logs", action: "replace", attrs: ["bucket"], id: "logs-old" }] },
    ]);
    // An import whose arguments differ from the code is replaced: not a lost value, and not a plain replace.
    const imported = readPlanJson({ resource_changes: [{ address: "random_password.w", mode: "managed", type: "random_password", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["delete", "create"], importing: { id: "x" }, before: { special: true }, after: { special: false } } }] })!;
    expect(imported.generated).toEqual([]);
    expect(imported.replaces).toEqual([]);
    expect(imported.importReplaces).toEqual([{ address: "random_password.w", type: "random_password", attrs: ["special"], generated: true }]);
    expect(valueProvider("aws_vpc", "registry.terraform.io/hashicorp/aws")).toBeUndefined();
    expect(valueProvider("terraform_data", "terraform.io/builtin/terraform")?.prefix).toBe("terraform_data");
  });

  it("reads in-place changes off plan text when no saved plan could be read", () => {
    const text = '  # aws_db_instance.main will be updated in-place\n  ~ resource "aws_db_instance" "main" {\n      ~ instance_class = "db.t3.micro" -> "db.t3.small"\n        id = "db-1"\n      ~ tags = {\n          + "x" = "y"\n        }\n    }\n\nPlan: 1 to import, 0 to add, 1 to change, 0 to destroy.\n';
    expect(updatesFromText(text)).toEqual([{ address: "aws_db_instance.main", attrs: ["instance_class", "tags"] }]);
  });
});

describe("walk 2's findings", () => {
  const SECRET = "s3cr3t-VALUE-never-written-9f2c";
  const allFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) out.push(...allFiles(p));
      else out.push(p);
    }
    return out;
  };

  it("passes a secret value to the run as TF_VAR_<name> only: no record, log, output or cache file holds it", async () => {
    const h = harness();
    const res = await h.post("/api/cold-start/run", { run: "check", root: "app", inputs: { secrets: { partner_api_token: SECRET } } });
    expect(res.status).toBe(202);
    const env = (h.calls[0]!.opts as unknown as { env: NodeJS.ProcessEnv }).env;
    expect(env.TF_VAR_partner_api_token).toBe(SECRET);
    expect(h.calls[0]!.args.join(" ")).not.toContain(SECRET);
    h.children[0]!.stdout.write('{"hosted_service":{"findings":[]}}');
    await tick();
    h.children[0]!.emit("close", 0, null);
    await tick();
    const runs = JSON.stringify(await h.get("/api/cold-start/runs"));
    expect(runs).not.toContain(SECRET);
    expect(JSON.stringify(await h.get("/api/cold-start/log?run=check&root=app"))).not.toContain(SECRET);
    for (const f of [...allFiles(h.cache), ...allFiles(h.dir)]) expect(readFileSync(f, "utf8"), f).not.toContain(SECRET);
  });

  it("reads a value back into the answer only: the engine's stdout is in no record, log or file", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"aws_ssm_parameter.t","id":"/t"}\n');
    const answer = h.post("/api/cold-start/read-value", { root: "app", variable: "partner_api_token", inputs: {} });
    await tick();
    await tick();
    expect(h.calls[0]!.args).toContain("-read-variable=partner_api_token");
    expect(h.calls[0]!.args.some((a) => a.startsWith("-imports-out"))).toBe(false);
    h.children[0]!.stdout.write(JSON.stringify({ variable: "partner_api_token", address: "aws_ssm_parameter.t", attribute: "value", value: SECRET }));
    h.children[0]!.emit("close", 0, null);
    const res = await answer;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ variable: "partner_api_token", address: "aws_ssm_parameter.t", value: SECRET });
    for (const f of [...allFiles(h.cache), ...allFiles(h.dir)]) expect(readFileSync(f, "utf8"), f).not.toContain(SECRET);
    expect(JSON.stringify(await h.get("/api/cold-start/runs"))).not.toContain(SECRET);
    expect((await h.post("/api/cold-start/read-value", { root: "net", variable: "x", inputs: {} })).status).toBe(409);
  });

  // The Cloudflare walk: a tunnel secret no read returns. The dry run's live_values say the read gave it no value.
  it("says a read back that gave the argument no value, from the engine's live_values", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"aws_ssm_parameter.t","id":"/t"}\n');
    const answer = h.post("/api/cold-start/read-value", { root: "app", variable: "tunnel_secret", inputs: {} });
    await tick();
    await tick();
    h.children[0]!.stdout.write(JSON.stringify({ variable: "tunnel_secret", address: "aws_ssm_parameter.t", attribute: "value", error: "The provider's read gave this argument no value, so the live object does not show it.", value_present: false }));
    h.children[0]!.emit("close", 1, null);
    await tick();
    await tick();
    h.children[1]!.stdout.write(JSON.stringify({ live_import_ids: "v1", entries: [], live_values: [{ variable: "tunnel_secret", address: "aws_ssm_parameter.t", attribute: "value", read: "empty" }] }));
    h.children[1]!.emit("close", 0, null);
    const res = await answer;
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "The provider's read gave this argument no value, so the live object does not show it.", code: "cold-start-read-value", address: "aws_ssm_parameter.t", attribute: "value", noValue: true });
  });

  /** A Google Cloud folder (net), and a stand-in gcloud on PATH that counts its calls and prints a token. */
  const TOKEN = "ya29.PLACEHOLDER-TOKEN-0000";
  const gcpHarness = (env: NodeJS.ProcessEnv = {}) => {
    const bin = mkdtempSync(join(tmpdir(), "behold-gcloud-"));
    writeFileSync(join(bin, "gcloud"), `#!/bin/sh\necho "$*" >> "${join(bin, "calls")}"\necho ${TOKEN}\n`);
    chmodSync(join(bin, "gcloud"), 0o755);
    const h = harness({ env: { PATH: bin, ...env } });
    writeFileSync(join(h.dir, "net", "main.tf"), 'provider "google" {\n  project = "example-project"\n}\nresource "google_pubsub_topic" "t" {\n  name = "t"\n}\n');
    const calls = () => readFileSafeTest(join(bin, "calls")).split("\n").filter(Boolean);
    return { ...h, calls: h.calls, gcloudCalls: calls };
  };
  const readFileSafeTest = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  const envOf = (h: ReturnType<typeof harness>, i: number) => (h.calls[i]!.opts as unknown as { env: NodeJS.ProcessEnv }).env;

  it("signs a Google Cloud folder's engine and terraform runs in with a fresh gcloud token, held for the child only", async () => {
    const h = gcpHarness();
    // The engine: the folder's check.
    expect((await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} })).status).toBe(202);
    expect(envOf(h, 0).GOOGLE_OAUTH_ACCESS_TOKEN).toBe(TOKEN);
    h.children[0]!.stdout.write(`{"hosted_service":{"findings":[]},"echo":"${TOKEN}"}`);
    h.children[0]!.stderr.write(`token ${TOKEN}\n`);
    h.children[0]!.emit("close", 0, null);
    await tick();
    // terraform: the plan.
    writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = google_pubsub_topic.t\n  id = "projects/example-project/topics/t"\n}\n`);
    const plan = await h.post("/api/cold-start/run", { run: "tfplan", root: "net" });
    expect(plan.status, JSON.stringify(await plan.clone().json())).toBe(202);
    expect(h.calls[1]!.args).toContain("plan");
    expect(envOf(h, 1).GOOGLE_OAUTH_ACCESS_TOKEN).toBe(TOKEN);
    h.children[1]!.stdout.write(`Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n${TOKEN}\n`);
    h.children[1]!.emit("close", 0, null);
    await tick();
    // Asked fresh for each run.
    expect(h.gcloudCalls()).toEqual(["auth print-access-token", "auth print-access-token"]);
    // The token is in no record, log, cache file or project file, and the plan's print was made without it.
    expect(JSON.stringify(await h.get("/api/cold-start/runs"))).not.toContain(TOKEN);
    expect(JSON.stringify(await h.get("/api/cold-start/log?run=check&root=net"))).not.toContain(TOKEN);
    for (const f of [...allFiles(h.cache), ...allFiles(h.dir)]) expect(readFileSync(f, "utf8"), f).not.toContain(TOKEN);
    const rec = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { inputSha?: string }> };
    expect(rec.runs["tfplan@net"]!.inputSha).toBe(planInputPrint(join(h.dir, "net"), "", {}));
    expect(Object.values(planAnswers({ PATH: "", GOOGLE_OAUTH_ACCESS_TOKEN: TOKEN }, join(h.dir, "net"), { vars: "" } as Parameters<typeof planAnswers>[2]))).not.toContain(TOKEN);
    // An AWS folder's run gets none.
    const n = h.calls.length;
    await h.post("/api/cold-start/run", { run: "check", root: "app", inputs: {} });
    expect(envOf(h, n).GOOGLE_OAUTH_ACCESS_TOKEN).toBeUndefined();
  });

  it("adds nothing when the person signed the provider in themselves, and takes BEHOLD_GCP_TOKEN over gcloud", async () => {
    for (const own of [{ GOOGLE_OAUTH_ACCESS_TOKEN: "mine" }, { GOOGLE_APPLICATION_CREDENTIALS: "/keys/example.json" }, { GOOGLE_CREDENTIALS: "{}" }]) {
      const h = gcpHarness(own);
      await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} });
      const env = envOf(h, 0);
      expect(env.GOOGLE_OAUTH_ACCESS_TOKEN).toBe((own as NodeJS.ProcessEnv).GOOGLE_OAUTH_ACCESS_TOKEN);
      expect(h.gcloudCalls()).toEqual([]);
    }
    const h = gcpHarness({ BEHOLD_GCP_TOKEN: "given-token" });
    await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} });
    expect(envOf(h, 0).GOOGLE_OAUTH_ACCESS_TOKEN).toBe("given-token");
    expect(h.gcloudCalls()).toEqual([]);
  });

  it("says why a read back failed: the engine's reason for the pair from the same -ids run, signed in as every engine run is", async () => {
    const h = gcpHarness();
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"google_secret_manager_secret_version.v","id":"projects/example-project/secrets/s/versions/1"}\n');
    const answer = h.post("/api/cold-start/read-value", { root: "net", variable: "api_token", inputs: {} });
    await tick();
    await tick();
    expect(h.calls[0]!.args).toContain("-read-variable=api_token");
    expect(envOf(h, 0).GOOGLE_OAUTH_ACCESS_TOKEN).toBe(TOKEN);
    h.children[0]!.stdout.write(JSON.stringify({ variable: "api_token", address: "google_secret_manager_secret_version.v", attribute: "secret_data", error: "The object its pair names could not be read; the report of the same -ids run without -read-variable says why.", value_present: false }));
    h.children[0]!.emit("close", 1, null);
    await tick();
    await tick();
    // The same run as a dry run: no imports file, no -read-variable.
    expect(h.calls[1]!.args.some((a) => a.startsWith("-ids="))).toBe(true);
    expect(h.calls[1]!.args.some((a) => a.startsWith("-imports-out=") || a.startsWith("-read-variable="))).toBe(false);
    const why = "Provider provider[\"registry.opentofu.org/hashicorp/google\"] could not be used, so the object could not be read: cannot configure provider: no credentials loaded.";
    h.children[1]!.stdout.write(JSON.stringify({ live_import_ids: "v1", entries: [{ address: "google_secret_manager_secret_version.v", status: "REFUSED", reason: why }] }));
    h.children[1]!.emit("close", 0, null);
    const res = await answer;
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ address: "google_secret_manager_secret_version.v", reason: why });
    expect(existsSync(join(h.dir, "net", "imports.tf"))).toBe(false);
  });

  it("classifies the saved plan with the engine on stdin, writes no file, and keeps no secret", async () => {
    const h = harness();
    expect((await h.post("/api/cold-start/classify-plan", { root: "app", inputs: {} })).status).toBe(409);
    const unit = unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "app");
    mkdirSync(join(heldPlanFile(unit), ".."), { recursive: true });
    writeFileSync(heldPlanFile(unit), "binary plan");
    const answer = h.post("/api/cold-start/classify-plan", { root: "app", inputs: {} });
    await tick();
    await tick();
    // No plan read held in this process: terraform shows the saved plan first, into memory.
    expect(h.calls[0]!.args).toEqual(["show", "-json", "-no-color", heldPlanFile(unit)]);
    h.children[0]!.stdout.write(JSON.stringify({ format_version: "1.2", resource_changes: [{ address: "aws_ssm_parameter.k", change: { actions: ["update"], before: { value: SECRET } } }] }));
    h.children[0]!.emit("close", 0, null);
    await tick();
    await tick();
    expect(h.calls[1]!.args.slice(1)).toEqual(["live-import", "-classify-plan=-"]);
    expect(h.children[1]!.input()).toContain(SECRET);
    const plan = { ran: true, update: 1, quiet_updates: [], writing_updates: [{ address: "aws_ssm_parameter.k", attributes: ["value"] }] };
    h.children[1]!.stdout.write(JSON.stringify({ format: "live-import-classify/v1", plan_file: "-", plan }));
    h.children[1]!.emit("close", 0, null);
    const res = await answer;
    expect(res.status).toBe(200);
    // Kept and answered: addresses, attribute names and why, nothing else of the plan.
    expect(await res.json()).toEqual({ plan: { ran: true, quiet_updates: [], writing_updates: plan.writing_updates } });
    expect(h.calls.length).toBe(2);
    for (const f of [...allFiles(h.cache), ...allFiles(h.dir)]) expect(readFileSync(f, "utf8"), f).not.toContain(SECRET);
  });

  it("falls back to a 0600 file it empties and removes for an engine that does not read stdin, and answers none when that fails too", async () => {
    const h = harness();
    const unit = unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "app");
    mkdirSync(join(heldPlanFile(unit), ".."), { recursive: true });
    writeFileSync(heldPlanFile(unit), "binary plan");
    const answer = h.post("/api/cold-start/classify-plan", { root: "app", inputs: {} });
    await tick();
    await tick();
    h.children[0]!.stdout.write(JSON.stringify({ resource_changes: [{ address: "a.b", change: { before: { v: SECRET } } }] }));
    h.children[0]!.emit("close", 0, null);
    await tick();
    await tick();
    h.children[1]!.stderr.write("Error: Cannot read the plan\n");
    h.children[1]!.emit("close", 1, null);
    await tick();
    await tick();
    const args = h.calls[2]!.args;
    expect(args.slice(1)).toEqual(["live-import", expect.stringMatching(/^-classify-plan=.*classify-[0-9a-f]{12}\.json$/)]);
    const file = args[2]!.slice("-classify-plan=".length);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    h.children[2]!.emit("close", 1, null);
    const res = await answer;
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/could not classify/);
    expect(existsSync(file)).toBe(false);
    for (const f of [...allFiles(h.cache), ...allFiles(h.dir)]) expect(readFileSync(f, "utf8"), f).not.toContain(SECRET);
  });

  it("takes a plan older than an edit of the folder's code as no plan, so Done never reads it", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-cs-edited-"));
    writeFileSync(join(d, "main.tf"), "resource \"a\" \"b\" {}\n");
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(d, "main.tf"), old, old);
    const planAt = new Date(Date.now() - 30_000).toISOString();
    expect(codeEditedAfter(d, planAt)).toBe(false);
    // A put-back writes the block again after the plan.
    writeFileSync(join(d, "main.tf"), "resource \"a\" \"b\" {}\nresource \"c\" \"d\" {}\n");
    expect(codeEditedAfter(d, planAt)).toBe(true);
    expect(codeEditedAfter(d, undefined)).toBe(false);
  });

  it("reads the first error of a plan that stopped", () => {
    expect(planError("Plan: 10 to import, 0 to add, 0 to change, 0 to destroy.\n\u2577\n\u2502 Error: Failed to request discovery document: no such host\n\u2502 \n\u2502   with data.terraform_remote_state.identity,\n")).toBe("Failed to request discovery document: no such host");
    expect(planError("nothing")).toBe("terraform plan stopped on an error.");
  });

  it("refuses a secret that is not a name and a text, and never echoes it", async () => {
    const { problems, inputs } = parseInputs({ secrets: { "bad name": SECRET } });
    expect(problems.map((p) => p.field)).toEqual(["secrets"]);
    expect(JSON.stringify(problems)).not.toContain(SECRET);
    expect(inputs.secrets).toEqual({});
  });

  it("recognises a listing that finished while behold was stopped, from the version it wrote", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const started = "2026-12-12T19:33:43.115Z";
    writeFileSync(join(dir, "list.json"), JSON.stringify({ run: "list", runId: "x", line: "npx @intentius/behold index aws --account 123456789012 --regions us-east-2", cwd: h.dir, startedAt: started, state: "running", bytes: 0 }));
    const scope = join(h.cache, "data", "behold", "index", "cloud", "aws", "123456789012", "16fbbdf0e0cb");
    mkdirSync(scope, { recursive: true });
    writeFileSync(join(scope, "20261212T193312Z-526ac2803a43.json"), "{}");
    writeFileSync(join(scope, "20261212T193343Z-dad4f7348b7a.json"), "{}");
    expect(finishedListing(join(h.cache, "data", "behold"), "index aws --account 123456789012", started)).toMatchObject({ version: "20261212T193343Z-dad4f7348b7a.json", scopeKey: "cloud/aws/123456789012/16fbbdf0e0cb" });
    const r = (await h.get("/api/cold-start/runs")) as { runs: Record<string, { state: string; result: unknown }> };
    expect(r.runs.list).toMatchObject({ state: "succeeded", result: { version: "20261212T193343Z-dad4f7348b7a.json" } });
  });

  it("runs up to four matches at once, and anything else alone", () => {
    expect(PAIR_PARALLEL).toBe(4);
    expect(busyWith("pair", "pair@a", [])).toBeUndefined();
    expect(busyWith("pair", "pair@d", ["pair@a", "pair@b", "pair@c"])).toBeUndefined();
    expect(busyWith("pair", "pair@e", ["pair@a", "pair@b", "pair@c", "pair@d"])).toBe("pair@a");
    expect(busyWith("pair", "pair@a", ["pair@a"])).toBe("pair@a");
    expect(busyWith("check", "check@a", ["pair@a"])).toBe("pair@a");
    expect(busyWith("pair", "pair@b", ["check@a"])).toBe("check@a");
    expect(busyWith("pair", "pair@n#prod", ["pair@n#stage"])).toBe("pair@n#stage");
  });

  it("starts matches of two folders side by side, and refuses a check while they run", async () => {
    const h = harness();
    mkdirSync(join(h.cache, "data", "behold", "index"), { recursive: true });
    expect((await h.post("/api/cold-start/run", { run: "pair", root: "net", inputs: {} })).status).toBe(202);
    expect((await h.post("/api/cold-start/run", { run: "pair", root: "app", inputs: {} })).status).toBe(202);
    expect((await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} })).status).toBe(422);
    const r = (await h.get("/api/cold-start/runs")) as { actives: string[] };
    expect(r.actives.sort()).toEqual(["pair@app", "pair@net"]);
  });

  it("keeps the chosen ending, the ticked changes and the state's place across a restart", async () => {
    const h = harness();
    expect((await h.post("/api/cold-start/guide", { ending: "state" })).status).toBe(200);
    expect((await h.post("/api/cold-start/guide", { unit: "net", accepted: { at: "t1", changes: [{ address: "aws_x.a", attributes: ["filename"], kind: "unread" }] } })).status).toBe(200);
    expect((await h.post("/api/cold-start/guide", { unit: "net", target: "net/terraform.tfstate" })).status).toBe(200);
    expect((await h.post("/api/cold-start/guide", { ending: "other" })).status).toBe(400);
    const again = coldStartRunner({ projectDir: () => h.dir, cacheRoot: () => h.cache });
    expect(again.guide(h.dir)).toEqual({ ending: "state", accepted: { net: { at: "t1", changes: [{ address: "aws_x.a", attributes: ["filename"], kind: "unread" }] } }, targets: { net: "net/terraform.tfstate" }, version: 3 });
  });

  it("moving to a new backend, a later engine plan's accept adds to the recovery's earlier ones and never drops them; a new accept of the same plan keeps them too", async () => {
    const h = harness();
    expect((await h.post("/api/cold-start/guide", { ending: "stateless" })).status).toBe(200);
    const first = { address: "kubernetes_config_map_v1.settings", attributes: ["metadata"], kind: "real" };
    const quiet = { address: "kubernetes_service_v1.this", attributes: ["wait_for_load_balancer"], kind: "quiet", quietKind: "novalue" };
    const later = { address: "kubernetes_deployment_v1.this", attributes: ["wait_for_rollout"], kind: "quiet", quietKind: "novalue" };
    await h.post("/api/cold-start/guide", { unit: "orders", accepted: { at: "engine-plan:2026-12-14T20:26:00.000Z", changes: [first, quiet] } });
    await h.post("/api/cold-start/guide", { unit: "orders", accepted: { at: "engine-plan:2026-12-14T20:30:00.000Z", changes: [later] } });
    const kept = coldStartRunner({ projectDir: () => h.dir, cacheRoot: () => h.cache }).guide(h.dir).accepted.orders;
    expect(kept.at).toBe("engine-plan:2026-12-14T20:30:00.000Z");
    expect(kept.changes).toEqual([later]);
    expect(kept.earlier).toEqual([first, quiet]);
    // The same plan accepted again keeps the earlier ones.
    await h.post("/api/cold-start/guide", { unit: "orders", accepted: { at: "engine-plan:2026-12-14T20:30:00.000Z", changes: [later] } });
    expect(coldStartRunner({ projectDir: () => h.dir, cacheRoot: () => h.cache }).guide(h.dir).accepted.orders.earlier).toEqual([first, quiet]);
    // The state ending's ticks are the newest plan's alone.
    expect(mergeAccepted({ at: "t1", changes: [first as never] }, { at: "t2", changes: [later as never] })).toEqual({ at: "t2", changes: [later] });
  });

  it("never replaces a deployment's backend file it did not write unread: the edit is shown, and written only from that diff", async () => {
    const h = harness();
    const mine = 'bucket         = "acme-state"\nkey            = "net/prod.tfstate"\ndynamodb_table = "locks"\n';
    writeFileSync(join(h.dir, "net", "prod.tfbackend"), mine);
    writeFileSync(join(h.dir, "net", "main.tf"), 'terraform {\n  backend "local" {}\n}\nresource "aws_vpc" "main" {}\n');
    writeFileSync(join(h.dir, "net", "imports.prod.tf"), "");
    const inputs = { deployment: "prod", stateWhere: "local" };
    const started = await h.post("/api/cold-start/run", { run: "tfinit", root: "net", inputs });
    expect(started.status, JSON.stringify(await started.clone().json())).toBe(202);
    expect(readFileSync(join(h.dir, "net", "prod.tfbackend"), "utf8")).toBe(mine);
    const shown = (await h.get(`/api/cold-start/backend-file?root=net&deployment=prod&stateWhere=local`)) as { edit: { file: string; sha: string; diff: string[] } };
    expect(shown.edit.file).toBe("net/prod.tfbackend");
    expect(shown.edit.diff).toContain('- dynamodb_table = "locks"');
    expect(shown.edit.diff).toContain('+ path = "terraform.prod.tfstate"');
    expect((await h.post("/api/cold-start/backend-file", { root: "net", inputs, sha: "0".repeat(64) })).status).toBe(409);
    expect((await h.post("/api/cold-start/backend-file", { root: "net", inputs, sha: shown.edit.sha })).status).toBe(200);
    expect(readFileSync(join(h.dir, "net", "prod.tfbackend"), "utf8")).toContain('path = "terraform.prod.tfstate"');
    expect(await h.get(`/api/cold-start/backend-file?root=net&deployment=prod&stateWhere=local`)).toMatchObject({ none: expect.any(String) });
  });

  it("keeps where the terminal command stopped, for the page to show", async () => {
    const h = harness();
    const doc = JSON.stringify({ status: "hold", next: { kind: "answer", line: "behold cold-start . --answer backend.net=write" } });
    expect((await h.post("/api/cold-start/guide", { stop: doc })).status).toBe(200);
    expect((await h.post("/api/cold-start/guide", { stop: "not json" })).status).toBe(400);
    const g = (await h.get("/api/cold-start/guide")) as { stop: { at: string; doc: string } };
    expect(g.stop.doc).toBe(doc);
    expect(typeof g.stop.at).toBe("string");
  });

  it("reads a later deployment's state place from its backend file, keeps accepted changes after the apply, and counts lock files once", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const key = (id: string, root: string, d = "") => `${id}--${createHash("sha256").update(d ? `${root}#${d}` : root).digest("hex").slice(0, 16)}`;
    const put = (id: string, root: string, d: string, rec: object, out = "") => {
      writeFileSync(join(dir, `${key(id, root, d)}.json`), JSON.stringify(rec));
      writeFileSync(join(dir, `${key(id, root, d)}.out`), out);
    };
    for (const d of ["prod", "stage"]) {
      writeFileSync(join(h.dir, "net", `${d}.pairs.jsonl`), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', ""].join("\n"));
      writeFileSync(join(h.dir, "net", `${d}.tfbackend`), `path = "terraform.${d}.tfstate"\n`);
      writeFileSync(join(h.dir, "net", `terraform.${d}.tfstate`), JSON.stringify({ version: 4, serial: 1, lineage: d, resources: [] }));
      put("tfplan", "net", d, { run: "tfplan", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:00.000Z", endedAt: "2026-12-12T10:05:04.000Z" }, "No changes. Your infrastructure matches the configuration.\n");
    }
    for (const r of ["net", "app"]) writeFileSync(join(h.dir, r, ".terraform.lock.hcl"), 'provider "registry.terraform.io/hashicorp/aws" {\n  version = "6.0.0"\n}\n');
    // Only the first deployment's place is kept: its backend edit was the folder's one edit.
    await h.post("/api/cold-start/guide", { unit: "net#prod", target: "net/terraform.prod.tfstate" });
    // A change accepted for the plan the person applied, before the plan that said no changes.
    await h.post("/api/cold-start/guide", { unit: "net#stage", accepted: { at: "2026-12-12T10:01:00.000Z", changes: [{ address: "aws_vpc.main", attributes: ["tags"], kind: "real" }] } });
    const f = await readColdStartFacts(h.dir, { ...process.env, BEHOLD_CACHE_DIR: h.cache });
    const stage = f.units.find((u) => u.deployment === "stage")!;
    expect(stage.stateTarget).toBe("net/terraform.stage.tfstate");
    expect(stage.state).toMatchObject({ backend: "local", lineage: "stage" });
    expect(stage.acceptedChanges).toEqual([{ address: "aws_vpc.main", attributes: ["tags"], kind: "real" }]);
    const locks = (f.advice ?? []).filter((a) => a.code === "lock-file-not-committed");
    expect(locks).toEqual([{ code: "lock-file-not-committed", count: 2, where: "app/.terraform.lock.hcl, net/.terraform.lock.hcl", found: "Git holds no copy of the lock file in 2 folders.", do: "Commit each .terraform.lock.hcl so every run uses the same provider builds." }]);
  });

  it("counts a state kept in a bucket from the clean plan's own read of it: one table, as for a local file", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const key = (id: string, root: string) => `${id}--${createHash("sha256").update(root).digest("hex").slice(0, 16)}`;
    const put = (id: string, root: string, rec: object, out = "") => {
      writeFileSync(join(dir, `${key(id, root)}.json`), JSON.stringify(rec));
      writeFileSync(join(dir, `${key(id, root)}.out`), out);
    };
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', '{"address":"module.q.aws_sqs_queue.this[\\"a\\"]","id":"q","from":"index:x"}', ""].join("\n"));
    put("tfplan", "net", { run: "tfplan", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:00.000Z", endedAt: "2026-12-12T10:05:04.000Z" }, "No changes. Your infrastructure matches the configuration.\n");
    const prior = { prior_state: { values: { root_module: { resources: [{ address: "aws_vpc.main", mode: "managed" }, { address: "data.aws_region.r", mode: "data" }], child_modules: [{ resources: [{ address: 'module.q.aws_sqs_queue.this["a"]', mode: "managed" }] }] } } } };
    put("tfshow", "net", { run: "tfshow", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:05.000Z", endedAt: "2026-12-12T10:05:06.000Z" }, JSON.stringify(prior));
    await h.post("/api/cold-start/guide", { ending: "state" });
    await h.post("/api/cold-start/guide", { unit: "net", target: "s3://acme-state/infra/net/terraform.tfstate" });
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    const net = f.units.find((u) => u.root === "net")!;
    expect(net.state).toMatchObject({ backend: "s3", resources: 2, addresses: ["aws_vpc.main", 'module.q.aws_sqs_queue.this["a"]'] });
  });

  it("reads what the runs proved for the report, and nothing it cannot prove", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const key = (id: string, root?: string) => (root === undefined ? id : `${id}--${createHash("sha256").update(root).digest("hex").slice(0, 16)}`);
    const put = (id: string, root: string | undefined, rec: object, out = "") => {
      writeFileSync(join(dir, `${key(id, root)}.json`), JSON.stringify(rec));
      writeFileSync(join(dir, `${key(id, root)}.out`), out);
    };
    put("list", undefined, { run: "list", line: "npx @intentius/behold index aws --account 123456789012 --regions us-east-2", state: "succeeded", startedAt: "2026-12-12T10:00:00.000Z", endedAt: "2026-12-12T10:00:10.000Z", tail: ["aws 123456789012: 42 nodes (42 typed)"] });
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', '{"address":"aws_s3_bucket.b","id":"b","from":"hand"}', ""].join("\n"));
    writeFileSync(join(h.dir, "net", "pairs.jsonl.report.json"), JSON.stringify({ counts: { declared: 3 }, unmatched: [{ address: "aws_sqs_queue.q", reason: "no counterpart" }] }));
    put("imports", "net", { run: "imports", root: "net", state: "succeeded", startedAt: "2026-12-12T10:01:00.000Z", endedAt: "2026-12-12T10:01:05.000Z" }, '{"plan":{"generated":[{"address":"random_id.s"}]}}');
    put("tfplan", "net", { run: "tfplan", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:00.000Z", endedAt: "2026-12-12T10:05:04.000Z" }, "No changes. Your infrastructure matches the configuration.\n");
    await h.post("/api/cold-start/guide", { ending: "state" });
    await h.post("/api/cold-start/guide", { unit: "net", target: "net/terraform.tfstate" });
    await h.post("/api/cold-start/guide", { unit: "net", accepted: { at: "2026-12-12T10:05:04.000Z", changes: [{ address: "aws_lambda_function.f", attributes: ["filename"], kind: "unread" }] } });
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    expect(await h.get("/api/cold-start/facts")).toEqual(JSON.parse(JSON.stringify(f)));
    expect(f).toMatchObject({ ending: "state", account: "123456789012", regions: ["us-east-2"], firstListing: { at: "2026-12-12T10:00:10.000Z", resources: 42 } });
    expect(f.secondListing).toBeUndefined();
    const net = f.units.find((u) => u.root === "net")!;
    expect(net).toMatchObject({ declared: 3, matched: 2, handMatched: 1, stateTarget: "net/terraform.tfstate", generated: [{ address: "random_id.s", course: "left-out" }], left: [{ address: "aws_sqs_queue.q", why: "no counterpart" }] });
    expect(net.plan).toMatchObject({ noChanges: true, imports: 0, afterImport: true });
    expect(net.acceptedChanges).toEqual([{ address: "aws_lambda_function.f", attributes: ["filename"], kind: "unread" }]);
    const app = f.units.find((u) => u.root === "app")!;
    expect(app).toMatchObject({ matched: 0, generated: [], acceptedChanges: [], left: [] });
    expect(app.plan).toBeUndefined();
  });

  it("counts a generated value imported by hand as a generated value, never a resource", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const key = (id: string, root: string) => `${id}--${createHash("sha256").update(root).digest("hex").slice(0, 16)}`;
    const put = (id: string, rec: object, out = "") => {
      writeFileSync(join(dir, `${key(id, "net")}.json`), JSON.stringify(rec));
      writeFileSync(join(dir, `${key(id, "net")}.out`), out);
    };
    writeFileSync(join(h.dir, "net", "db.tf"), 'resource "random_password" "db" {\n  length = 20\n}\n');
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', ""].join("\n"));
    writeFileSync(join(h.dir, "net", "pairs.jsonl.report.json"), JSON.stringify({ counts: { declared: 2 } }));
    put("tfplan", { run: "tfplan", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:00.000Z", endedAt: "2026-12-12T10:05:04.000Z" }, "No changes. Your infrastructure matches the configuration.\n");
    const show = { resource_changes: [{ address: "aws_vpc.main", type: "aws_vpc", change: { actions: ["no-op"], before: {}, after: {} } }, { address: "random_password.db", type: "random_password", change: { actions: ["no-op"], before: {}, after: {} } }] };
    put("tfshow", { run: "tfshow", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:05.000Z", endedAt: "2026-12-12T10:05:06.000Z" }, JSON.stringify(show));
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    expect(f.units.find((u) => u.root === "net")!.generated).toEqual([{ address: "random_password.db", course: "import" }]);
  });

  it("refuses to write the imports file over import blocks added by hand, and offers them as matches", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"aws_vpc.main","id":"vpc-1"}\n');
    writeFileSync(join(h.dir, "app", "imports.tf"), `${IMPORTS_HEADER} -ids=pairs.jsonl\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n\nimport {\n  to = random_id.suffix\n  id = "OnqO9Q"\n}\n`);
    const c = (await h.get("/api/cold-start/check?run=imports&root=app")) as { ready: boolean; checks: { key: string; text: string; pairs?: { address: string; id: string; line: string }[] }[] };
    expect(c.ready).toBe(false);
    const hand = c.checks.find((x) => x.key === "hand-imports")!;
    expect(hand.text).toContain("random_id.suffix");
    expect(hand.pairs).toEqual([{ address: "random_id.suffix", id: "OnqO9Q", line: '{"address":"random_id.suffix","id":"OnqO9Q","from":"hand"}' }]);
    expect(handImportBlocks("import {\n  to = a.b\n  id = \"x\"\n}\n", "")).toEqual([]);
    // A generated value the engine read back and wrote a block for is the engine's own, not the person's.
    const file = `${IMPORTS_HEADER} -ids=pairs.jsonl\nimport {\n  to = random_id.suffix\n  id = "OnqO9Q"\n}\n`;
    expect(handImportBlocks(file, "", new Set(["random_id.suffix"]))).toEqual([]);
    expect(handImportBlocks(file, "").map((x) => x.address)).toEqual(["random_id.suffix"]);
  });

  it("holds the chain's match-and-imports run over hand blocks too, and needs no pairs file before it", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"aws_vpc.main","id":"vpc-1"}\n');
    writeFileSync(join(h.dir, "app", "imports.tf"), `${IMPORTS_HEADER} -ids=pairs.jsonl\nimport {\n  to = random_id.suffix\n  id = "OnqO9Q"\n}\n`);
    const c = (await h.get("/api/cold-start/check?run=pairimports&root=app")) as { checks: { key: string }[] };
    expect(c.checks.map((x) => x.key)).toContain("hand-imports");
    const net = (await h.get("/api/cold-start/check?run=pairimports&root=net")) as { checks: { key: string }[] };
    expect(net.checks.map((x) => x.key)).not.toContain("pairs-file");
  });

  it("says what terraform version the code asks for before init, and holds only what terraform would refuse", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "net", "versions.tf"), 'terraform {\n  required_version = ">= 1.6.0"\n  required_providers {\n    aws = {\n      source  = "hashicorp/aws"\n      version = "~> 5.0"\n    }\n  }\n}\n');
    const deps = { projectDir: h.dir, env: {}, resolve: resolveOk, identity: idOf("123456789012"), roots: () => ["net", "app"], cacheDir: h.cache };
    let c = await checkRun("tfinit", "net", {}, { ...deps, tfVersion: () => "1.14.0" });
    expect(c.checks.find((x) => x.key === "versions")).toMatchObject({ status: "warn", text: "This computer has terraform 1.14.0. The code asks for >= 1.6.0. A newer version can show changes that are only upgrades." });
    c = await checkRun("tfinit", "net", {}, { ...deps, tfVersion: () => "1.5.7" });
    expect(c.checks.find((x) => x.key === "versions")).toMatchObject({ status: "fail" });
    writeFileSync(join(h.dir, "net", ".terraform.lock.hcl"), 'provider "registry.terraform.io/hashicorp/aws" {\n  version     = "6.1.0"\n  constraints = "~> 6.0"\n}\n');
    c = await checkRun("tfinit", "net", {}, { ...deps, tfVersion: () => "1.14.0" });
    expect(c.checks.filter((x) => x.key === "versions").map((x) => x.status)).toEqual(["warn", "fail"]);
    c = await checkRun("tfinit", "app", {}, { ...deps, tfVersion: () => "1.14.0" });
    expect(c.checks.some((x) => x.key === "versions")).toBe(false);
    expect(meetsConstraint("1.5.7", "~> 1.5.0")).toBe(true);
    expect(meetsConstraint("1.6.0", "~> 1.5.0")).toBe(false);
    expect(meetsConstraint("1.9.0", "~> 1.5")).toBe(true);
    expect(meetsConstraint("2.0.0", ">= 1.6, < 2.0")).toBe(false);
  });

  it("shows the values a folder needs as a file edit, writes it once confirmed, and keeps a secret out of a file git does not ignore", async () => {
    const h = harness();
    const shown = await (await h.post("/api/cold-start/values-edit", { root: "net", file: "terraform.tfvars", values: { env: "prod", count: "3" } })).json();
    expect(shown.edit).toMatchObject({ file: "net/terraform.tfvars", created: true, diff: ['+ env = "prod"', '+ count = "3"'] });
    expect(existsSync(join(h.dir, "net", "terraform.tfvars"))).toBe(false);
    expect((await h.post("/api/cold-start/values-edit", { root: "net", file: "terraform.tfvars", values: { env: "prod", count: "3" }, sha: shown.edit.sha })).status).toBe(200);
    expect(readFileSync(join(h.dir, "net", "terraform.tfvars"), "utf8")).toBe('env = "prod"\ncount = "3"\n');
    const again = await (await h.post("/api/cold-start/values-edit", { root: "net", file: "terraform.tfvars", values: { env: "stage" } })).json();
    expect(again.edit.diff).toEqual(['- env = "prod"', '+ env = "stage"']);
    const secret = await h.post("/api/cold-start/values-edit", { root: "net", file: "secret.tfvars", values: { token: SECRET }, secret: true });
    expect(secret.status).toBe(409);
    expect(JSON.stringify(await secret.json())).not.toContain(SECRET);
    expect((await h.post("/api/cold-start/values-edit", { root: "net", file: "main.tf", values: { env: "x" } })).status).toBe(400);
    const written = (await h.get("/api/cold-start/roots")) as { written: { file: string; by: string }[] };
    expect(written.written).toContainEqual({ file: "net/terraform.tfvars", how: "created", by: "the values you typed" });
  });

  it("masks a secret in the diff of a variables file", () => {
    const dir = project();
    const e = valuesEdit(dir, "net", "secret.auto.tfvars", { token: SECRET }, new Set(["token"]));
    expect(e.diff.join("\n")).not.toContain(SECRET);
    expect(e.diff[0]).toBe('+ token = "********"');
    expect(e.after).toContain(SECRET);
  });

  it("adds arguments to a resource's lifecycle ignore_changes: a new block, a new line, or into the list", () => {
    const dir = project();
    const write = (src: string) => writeFileSync(join(dir, "app", "main.tf"), src);
    write('resource "aws_lambda_function" "f" {\n  filename = "x.zip"\n}\n');
    let e = ignoreChangesEdit(dir, "app", "aws_lambda_function.f", ["filename", "source_code_hash"]);
    expect("after" in e && e.after).toBe('resource "aws_lambda_function" "f" {\n  filename = "x.zip"\n\n  lifecycle {\n    ignore_changes = [filename, source_code_hash]\n  }\n}\n');
    write('resource "aws_sns_topic_subscription" "s" {\n  for_each = toset(["a"])\n  lifecycle {\n    create_before_destroy = true\n  }\n}\n');
    e = ignoreChangesEdit(dir, "app", 'aws_sns_topic_subscription.s["a"]', ["endpoint_auto_confirms"]);
    expect("after" in e && e.after).toContain("  lifecycle {\n    ignore_changes = [endpoint_auto_confirms]\n    create_before_destroy = true");
    write('resource "random_password" "p" {\n  special = false\n  lifecycle {\n    ignore_changes = [length]\n  }\n}\n');
    e = ignoreChangesEdit(dir, "app", "random_password.p", ["special", "length"]);
    expect("after" in e && e.after).toContain("ignore_changes = [length, special]");
    expect(ignoreChangesEdit(dir, "app", "module.q.aws_sqs_queue.this", ["name"])).toMatchObject({ none: expect.stringContaining("module") });
  });

  it("points a module whose source is a registry outside the repository at its copy in the repository", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "queue.tf"), 'module "orders_queue" {\n  source  = "platform.example.com/acme/queue/aws"\n  version = "1.2.0"\n\n  name = "q"\n}\n');
    mkdirSync(join(h.dir, "modules", "queue"), { recursive: true });
    writeFileSync(join(h.dir, "modules", "queue", "main.tf"), 'variable "name" {}\n');
    const roots = (await h.get("/api/cold-start/roots")) as { roots: { dir: string; modules: { name: string; copies: string[] }[] }[] };
    expect(roots.roots.find((r) => r.dir === "app")!.modules).toEqual([{ name: "orders_queue", source: "platform.example.com/acme/queue/aws", file: "queue.tf", copies: ["modules/queue"] }]);
    const shown = (await h.get("/api/cold-start/module-edit?root=app&name=orders_queue")) as { edit: { sha: string; diff: string[] }; copy: string };
    expect(shown.copy).toBe("modules/queue");
    expect(shown.edit.diff).toEqual(['-   source  = "platform.example.com/acme/queue/aws"', '-   version = "1.2.0"', '+   source  = "../modules/queue"']);
    expect((await h.post("/api/cold-start/module-edit", { root: "app", name: "orders_queue", sha: shown.edit.sha })).status).toBe(200);
    expect(readFileSync(join(h.dir, "app", "queue.tf"), "utf8")).toBe('module "orders_queue" {\n  source  = "../modules/queue"\n\n  name = "q"\n}\n');
  });
});

describe("what the recovery leaves for an expert to check", () => {
  it("says how each match was made", () => {
    expect(matchHow("hand", "", false)).toBe("hand");
    expect(matchHow("config", "anything", true)).toBe("generated");
    expect(matchHow("index:x", "tags Name = a, env = prod", false)).toBe("tag");
    expect(matchHow("index:x", "name = qfl-prod-orders-api; tags Name = x", false)).toBe("attributes");
    expect(matchHow("index:x", "security_group_id = sg-1 (a paired parent's); protocol = tcp", false)).toBe("parent");
    expect(matchHow("index:x", "import id built from paired parents aws_s3_bucket.u", false)).toBe("parent");
    expect(matchHow("config", "import id rendered from configuration", false)).toBe("config");
    expect(matchHow("pairs-from:/logs/apply.log", "", false)).toBe("log");
    expect(matchHow("config", "import id read from aws_s3_bucket.uploads's id \"qfl-prod-orders-uploads-3a7a8ef5\"", false)).toBe("generated");
  });

  it("reads a local state's own fields and its hash, never a value inside it", () => {
    const dir = mkdtempSync(join(tmpdir(), "behold-cs-state-"));
    const file = join(dir, "terraform.tfstate");
    writeFileSync(file, JSON.stringify({ version: 4, lineage: "abc", serial: 3, resources: [{ mode: "managed", instances: [{}, {}] }, { mode: "data", instances: [{}] }, { mode: "managed", instances: [{}] }] }));
    const m = localStateMeta(file);
    expect(m).toMatchObject({ lineage: "abc", serial: 3, resources: 3 });
    expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(localStateMeta(join(dir, "none"))).toEqual({});
  });

  it("sets an argument given as a literal to the value an import read, and leaves an expression or an unset argument to the person", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "vpc.tf"), 'resource "aws_vpc" "v" {\n  instance_tenancy = "dedicated" # chosen\n  cidr_block       = var.cidr\n  enable_dns       = false\n}\n');
    const q = (attr: string, value: unknown) => `/api/cold-start/argument-edit?root=app&address=aws_vpc.v&attr=${attr}&value=${encodeURIComponent(JSON.stringify(value))}`;
    const shown = (await h.get(q("instance_tenancy", "default"))) as { edit: { sha: string; diff: string[] } };
    expect(shown.edit.diff).toEqual(['-   instance_tenancy = "dedicated" # chosen', '+   instance_tenancy = "default" # chosen']);
    expect((await h.post("/api/cold-start/argument-edit", { root: "app", address: "aws_vpc.v", attr: "instance_tenancy", value: "default", sha: shown.edit.sha })).status).toBe(200);
    const bool = (await h.get(q("enable_dns", true))) as { edit: { sha: string } };
    expect((await h.post("/api/cold-start/argument-edit", { root: "app", address: "aws_vpc.v", attr: "enable_dns", value: true, sha: bool.edit.sha })).status).toBe(200);
    expect(readFileSync(join(h.dir, "app", "vpc.tf"), "utf8")).toBe('resource "aws_vpc" "v" {\n  instance_tenancy = "default" # chosen\n  cidr_block       = var.cidr\n  enable_dns       = true\n}\n');
    expect(await h.get(q("cidr_block", "10.0.0.0/16"))).toEqual({ none: "aws_vpc.v sets cidr_block from an expression in the code. Change it there yourself." });
    expect(await h.get(q("tenancy", "x"))).toEqual({ none: "aws_vpc.v leaves tenancy to the provider in the code. Set it there yourself." });
    expect((await h.post("/api/cold-start/argument-edit", { root: "app", address: "aws_vpc.v", attr: "instance_tenancy", value: { a: 1 }, sha: shown.edit.sha })).status).toBe(400);
  });

  it("keeps an ignore of a secret kept live as such, for Done and the report", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "fn.tf"), 'resource "aws_lambda_function" "f" {\n  function_name = "x"\n}\n');
    const shown = (await h.get("/api/cold-start/lifecycle-edit?root=app&address=aws_lambda_function.f&attrs=environment")) as { edit: { sha: string } };
    expect((await h.post("/api/cold-start/lifecycle-edit", { root: "app", address: "aws_lambda_function.f", attrs: ["environment"], sha: shown.edit.sha, secret: true })).status).toBe(200);
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    expect(f.codeEdits).toEqual([{ kind: "ignore_changes", file: "app/fn.tf", address: "aws_lambda_function.f", attributes: ["environment"], secret: true }]);
  });

  // The Cloudflare walk: the D1 database planned an update on every run, and the service token's secret was updated at apply.
  it("reads a plan of only every-run updates as recovered, and keeps the recovery's own updates", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const key = (id: string, root: string) => `${id}--${createHash("sha256").update(root).digest("hex").slice(0, 16)}`;
    const put = (id: string, root: string, rec: object, out = "") => {
      writeFileSync(join(dir, `${key(id, root)}.json`), JSON.stringify(rec));
      writeFileSync(join(dir, `${key(id, root)}.out`), out);
    };
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', ""].join("\n"));
    const endedAt = "2026-12-12T10:05:04.000Z";
    put("tfplan", "net", { run: "tfplan", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:00.000Z", endedAt }, "Plan: 0 to add, 1 to change, 0 to destroy.\n");
    const unitDir = unitCacheDir(dir, "net");
    mkdirSync(unitDir, { recursive: true });
    const cls = (at: string) => writeFileSync(join(unitDir, "plan-class.json"), JSON.stringify({ at, plan: { computed_unknown_updates: [{ address: "aws_vpc.main" }] } }));
    cls(endedAt);
    await h.post("/api/cold-start/guide", { ending: "state" });
    await h.post("/api/cold-start/guide", { unit: "net", accepted: { at: endedAt, changes: [{ address: "aws_vpc.main", attributes: ["dhcp_options_id"], kind: "computed" }, { address: "aws_vpc.main", attributes: ["secret"], kind: "overwrite", unknown: true }] } });
    let net = (await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache })).units.find((u) => u.root === "net")!;
    expect(net.plan).toMatchObject({ noChanges: false, change: 1, everyRun: ["aws_vpc.main"] });
    expect(net.acceptedChanges).toEqual([
      { address: "aws_vpc.main", attributes: ["dhcp_options_id"], kind: "computed" },
      { address: "aws_vpc.main", attributes: ["secret"], kind: "overwrite", unknown: true },
    ]);
    // A classification of another plan says nothing of this one.
    cls("2026-12-12T09:00:00.000Z");
    net = (await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache })).units.find((u) => u.root === "net")!;
    expect(net.plan!.everyRun).toBeUndefined();
  });

  it("keeps the ignores, the reads and the backend it wrote as code edits, and takes an ignore back out with its own edit", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "fn.tf"), 'resource "aws_lambda_function" "f" {\n  function_name = "x"\n}\n');
    const shown = (await h.get("/api/cold-start/lifecycle-edit?root=app&address=aws_lambda_function.f&attrs=filename,source_code_hash")) as { edit: { sha: string } };
    expect((await h.post("/api/cold-start/lifecycle-edit", { root: "app", address: "aws_lambda_function.f", attrs: ["filename", "source_code_hash"], sha: shown.edit.sha })).status).toBe(200);
    expect(readFileSync(join(h.dir, "app", "fn.tf"), "utf8")).toContain("ignore_changes = [filename, source_code_hash]");
    const back = (await h.get("/api/cold-start/lifecycle-edit?root=app&address=aws_lambda_function.f&attrs=filename,source_code_hash&remove=1")) as { edit: { sha: string; diff: string[] } };
    expect(back.edit.diff).toEqual(expect.arrayContaining(["-   lifecycle {", "-     ignore_changes = [filename, source_code_hash]"]));
    expect((await h.post("/api/cold-start/lifecycle-edit", { root: "app", address: "aws_lambda_function.f", attrs: ["filename", "source_code_hash"], sha: back.edit.sha, remove: true })).status).toBe(200);
    expect(readFileSync(join(h.dir, "app", "fn.tf"), "utf8")).toBe('resource "aws_lambda_function" "f" {\n  function_name = "x"\n}\n');
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    expect(f.units.find((u) => u.root === "app")!.codeEdits).toHaveLength(2);
    expect(f.units.find((u) => u.root === "net")!.codeEdits).toBeUndefined();
    expect(f.codeEdits).toEqual([
      { kind: "ignore_changes", file: "app/fn.tf", address: "aws_lambda_function.f", attributes: ["filename", "source_code_hash"] },
      { kind: "ignore_changes", file: "app/fn.tf", address: "aws_lambda_function.f", attributes: ["filename", "source_code_hash"], removed: true },
    ]);
  });

  it("keeps the old service's ticks and its host, and the report lists the follow-ups unticked", async () => {
    const h = harness();
    await h.post("/api/cold-start/guide", { oldService: { checks: [{ text: "a", done: true }, { text: "b", done: false }] } });
    let g = (await h.get("/api/cold-start/guide")) as { oldService: { cutOff: boolean; at?: string } };
    expect(g.oldService).toEqual({ cutOff: false, checks: [{ text: "a", done: true }, { text: "b", done: false }] });
    await h.post("/api/cold-start/guide", { oldService: { checks: [{ text: "a", done: true }, { text: "b", done: true }] } });
    g = (await h.get("/api/cold-start/guide")) as { oldService: { cutOff: boolean; at?: string } };
    expect(g.oldService.cutOff).toBe(true);
    expect(g.oldService.at).toMatch(/^\d{4}-/);
    // The report never takes a tick as proof: it lists the follow-ups, named by the host the code named.
    await h.post("/api/cold-start/guide", { oldService: { checks: [], host: "platform.example.com (organisation quillfield)" } });
    const o = (await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache })).oldService!;
    expect(o).toMatchObject({ cutOff: false, host: "platform.example.com (organisation quillfield)" });
    expect(o.checks.map((c) => c.text)).toEqual(["Lock or delete these folders' workspaces on platform.example.com (organisation quillfield).", "Remove its webhook from this repository.", "Remove the cloud role or keys it used.", "Stop CI from planning or applying through it."]);
    expect(Array.isArray(o.remaining) && Array.isArray(o.outputs)).toBe(true);
  });

  it("finds where the repository still names the old service, and what other repositories would search for", () => {
    const dir = project();
    writeFileSync(join(dir, "net", "outputs.tf"), 'output "vpc_id" {\n  value = aws_vpc.main.id\n}\n');
    mkdirSync(join(dir, ".github", "workflows"), { recursive: true });
    writeFileSync(join(dir, ".github", "workflows", "plan.yml"), "env:\n  TF_TOKEN_app_terraform_io: ${{ secrets.T }}\n");
    spawnSync("git", ["init", "-q"], { cwd: dir });
    const f = oldServiceFacts(dir);
    expect(f.hits.map((x) => `${x.file}:${x.line} ${x.kind}`)).toEqual(expect.arrayContaining(["app/main.tf:2 cloud", "net/main.tf:2 cloud", ".github/workflows/plan.yml:2 cloud"]));
    expect(f.folders.find((x) => x.dir === "net")).toMatchObject({ outputs: ["vpc_id"] });
  });

  it("outside a git work tree names no file, as git would, and still reads each folder's outputs", () => {
    const dir = project();
    writeFileSync(join(dir, "net", "outputs.tf"), 'output "vpc_id" {\n  value = aws_vpc.main.id\n}\n');
    const f = oldServiceFacts(dir);
    expect(f.hits).toEqual([]);
    expect(f.folders.find((x) => x.dir === "net")).toMatchObject({ outputs: ["vpc_id"] });
  });

  it("lists the operations an old log started and did not finish before an error", () => {
    const log = ["aws_s3_bucket.a: Creating...", "aws_s3_bucket.a: Creation complete after 2s [id=a]", "aws_sqs_queue.q: Modifying... [id=q]", "aws_iam_role.r: Destroying... [id=r]", "aws_iam_role.r: Destruction complete after 1s", "Error: updating SQS Queue (q): AccessDenied"].join("\n");
    expect(unfinishedOps(log)).toEqual(["aws_sqs_queue.q"]);
    expect(unfinishedOps("aws_sqs_queue.q: Modifying... [id=q]\n")).toEqual([]);
  });

  it("keeps a copy of an imports file under the record folder, once", () => {
    const dir = project();
    writeFileSync(join(dir, "net", "imports.tf"), "import {}\n");
    expect(keepImportsCopy(dir, "net", "imports.tf")).toBe(`${RECORD_DIR}/net/imports.tf`);
    expect(readFileSync(join(dir, RECORD_DIR, "net", "imports.tf"), "utf8")).toBe("import {}\n");
    expect(keepImportsCopy(dir, "net", "imports.tf")).toBe("");
  });
});

describe("advice, each resting on what the guide read", () => {
  const SECRET = "AKIAzQ7r9vWm2LpXn4Ts8bYc1dKe";
  const auditDoc = {
    schemaVersion: "1.0",
    findings: [
      { checkId: "SEC010", severity: "warning", tier: "merge-worthy", file: "app/main.tf", line: 19, message: `Likely secret detected: high-entropy string at app/main.tf:19 (value redacted, 35 chars, fingerprint 5e445a2a732ad170). Remove it from source and rotate the credential.`, title: "High-entropy string", remediation: "Confirm whether this is a live credential; if so, remove it from source and rotate it." },
      { checkId: "TF022", severity: "warning", tier: "merge-worthy", file: "app", line: null, message: `"aws_db_instance.db" sets password to "${SECRET}".`, title: "Credential-named attribute holds a literal" },
      { checkId: "TF001", severity: "error", tier: "merge-worthy", file: "app", line: null, message: "Root module \"app\" declares no remote backend.", title: "Root module declares no remote backend", remediation: "Add a backend block." },
      { checkId: "TF011", severity: "info", tier: "report-only", file: "app", message: "Variable \"env\" declares no description." },
      { checkId: "SEC010", severity: "warning", tier: "merge-worthy", file: "app/pairs.jsonl.report.json", line: 65, message: "Likely secret detected at app/pairs.jsonl.report.json:65 (value redacted)." },
      { checkId: "SEC010", severity: "warning", tier: "merge-worthy", file: "app/imports.tf", line: 3, message: "Likely secret detected at app/imports.tf:3 (value redacted)." },
    ],
  };

  it("runs chant's audit read-only: the dependency's own chant, the repository root, no fail on a finding", () => {
    const e = COLD_START_RUN_TABLE.audit;
    expect(e).toMatchObject({ tool: "chant", perRoot: false, cloud: "none", projectFiles: "", json: true });
    expect(e.argv({} as never, { store: "" })).toEqual(["audit", ".", "--fail-on", "none", "--format", "json"]);
    expect(COLD_START_RUN_TABLE.auditreport.argv({} as never, { store: "" })).toEqual(["audit", ".", "--fail-on", "none", "--format", "html", "-o", "audit.html"]);
    // audit reads files; none of these would run the project's code.
    for (const id of ["audit", "auditreport"] as const) expect(COLD_START_RUN_TABLE[id].argv({} as never, { store: "" }).some((a) => /^(build|deploy|run|apply|plan|init|exec)$/.test(a))).toBe(false);
    expect(defaultResolve("chant", process.env)).toMatchObject({ cmd: process.execPath, pre: [expect.stringMatching(/node_modules\/@intentius\/chant\/bin\/chant$/)] });
  });

  it("maps the audit's merge-worthy findings to advice in its own words, leaves out the files the guide wrote, and never shows a secret", () => {
    const r = auditAdvice(auditDoc)!;
    expect(r).toMatchObject({ total: 6, guideFiles: 2, bySeverity: { error: 1, warning: 2 }, more: 0 });
    expect(r.shown.map((a) => a.code)).toEqual(["TF001", "SEC010", "TF022"]);
    expect(r.shown[1]).toEqual({ code: "SEC010", where: "app/main.tf:19", found: auditDoc.findings[0]!.message, do: "Confirm whether this is a live credential; if so, remove it from source and rotate it." });
    expect(r.shown[2]).toMatchObject({ where: "app", do: "Credential-named attribute holds a literal" });
    expect(JSON.stringify(r)).not.toContain(SECRET);
    expect(maskSecrets("fingerprint 5e445a2a732ad170 at arn:aws:iam::123456789012:role/qfl-prod-app")).toBe("fingerprint 5e445a2a732ad170 at arn:aws:iam::123456789012:role/qfl-prod-app");
  });

  it("keeps a plan read on disk with every sensitive value masked", () => {
    const SECRETV = "Zx9-very-secret-value-48chars";
    const doc = {
      variables: { import_random_password_webhook_signing: { value: SECRETV }, env: { value: "prod" }, db: { value: SECRETV } },
      configuration: { root_module: { variables: { db: { sensitive: true } } } },
      resource_changes: [{ address: "random_password.p", mode: "managed", change: { before: null, after: { result: SECRETV, length: 48, keepers: null }, after_sensitive: { result: true } } }],
      planned_values: { root_module: { resources: [{ address: "random_password.p", values: { result: SECRETV, length: 48 }, sensitive_values: { result: true } }] }, outputs: { o: { sensitive: true, value: SECRETV } } },
    };
    const out = JSON.stringify(redactPlanJson(doc, ["import_random_password_webhook_signing"]));
    expect(out).not.toContain(SECRETV);
    expect(out).toContain('"env":{"value":"prod"}');
    expect(out).toContain('"length":48');
  });

  describe("the plan read kept on disk", () => {
    const S = { out: "Endpoint=sb://planted-output-0001;SharedAccessKey=k", attr: "planted-attribute-0002", id: "planted-import-id-0003", lit: "planted-literal-0004", drift: "planted-drift-0005", plain: "planted-plain-arg-0006", varv: "planted-variable-0007" };
    // The shape of the walk's notifications plan: a sensitive map output in the prior state, planned values and output changes, a sensitive resource argument, and an import whose id is a secret.
    const doc = {
      format_version: "1.2",
      terraform_version: "1.9.0",
      variables: { env: { value: S.varv } },
      configuration: { root_module: { variables: { env: {} }, resources: [{ address: "azurerm_key_vault_secret.s", mode: "managed", type: "azurerm_key_vault_secret", name: "s", expressions: { value: { constant_value: S.lit }, key_vault_id: { references: ["azurerm_key_vault.v.id", "azurerm_key_vault.v"] } } }], module_calls: { m: { source: "./m", module: { resources: [{ address: "random_password.p", expressions: { length: { constant_value: 16 } } }] } } } } },
      resource_drift: [{ address: "azurerm_key_vault_secret.s", change: { actions: ["update"], before: { value: S.drift }, after: { value: S.drift } } }],
      resource_changes: [
        { address: "azurerm_key_vault_secret.s", mode: "managed", type: "azurerm_key_vault_secret", name: "s", provider_name: "registry.terraform.io/hashicorp/azurerm", change: { actions: ["no-op"], importing: { id: S.id }, before: { id: "https://v/secrets/s", name: "s", value: S.attr, content_type: S.plain }, after: { id: "https://v/secrets/s", name: "s", value: S.attr, content_type: S.plain }, before_sensitive: { value: true }, after_sensitive: { value: true } } },
        { address: "azurerm_key_vault_secret.t", mode: "managed", type: "azurerm_key_vault_secret", name: "t", change: { actions: ["update"], before: { name: "t", value: S.attr, tags: { a: "1" } }, after: { name: "t", value: S.attr, tags: { a: "2" } }, after_unknown: {}, before_sensitive: { value: true }, after_sensitive: { value: true } } },
      ],
      planned_values: { outputs: { conn: { sensitive: true, value: { email: S.out } }, ids: { sensitive: false, value: ["a"] } }, root_module: { resources: [{ address: "azurerm_key_vault_secret.s", mode: "managed", type: "azurerm_key_vault_secret", values: { id: "https://v/secrets/s", value: S.attr, content_type: S.plain, tags: { team: "a" } }, sensitive_values: { value: true } }] } },
      prior_state: { format_version: "1.0", values: { outputs: { conn: { sensitive: true, type: ["object", {}], value: { email: S.out, sms: S.out } } }, root_module: { resources: [{ address: "azurerm_key_vault_secret.s", mode: "managed", type: "azurerm_key_vault_secret", values: { id: "https://v/secrets/s", value: S.attr, tags: { team: "a" } }, sensitive_values: { value: true } }] } } },
      output_changes: { conn: { actions: ["no-op"], before: { email: S.out }, after: { email: S.out }, before_sensitive: true, after_sensitive: true } },
    };

    it("masks the prior state's sensitive outputs, the hole the walk found", () => {
      const masked = JSON.stringify(redactPlanJson(doc));
      expect(masked).not.toContain(S.out);
      expect(masked).not.toContain(S.attr);
    });

    it("keeps only the parts later steps read: no planted value, no import id, no literal, no drift, no variable value", () => {
      const kept = JSON.stringify(keptPlanJson(doc));
      for (const [k, v] of Object.entries(S)) expect(kept.includes(v), k).toBe(false);
      const d = JSON.parse(kept);
      expect(d.resource_changes[0].change).toEqual({ actions: ["no-op"], importing: {}, before: { id: "https://v/secrets/s", name: "s" }, after: { id: "https://v/secrets/s", name: "s" }, before_sensitive: { value: true }, after_sensitive: { value: true }, behold_sensitive_changed: [] });
      expect(d.prior_state.values.outputs).toEqual({ conn: { sensitive: true } });
      expect(d.planned_values.outputs).toEqual({ conn: { sensitive: true }, ids: { sensitive: false } });
      expect(d.output_changes).toEqual({ conn: { actions: ["no-op"], sensitive: true } });
      expect(d.configuration.root_module.resources[0].expressions).toEqual({ value: {}, key_vault_id: { references: ["azurerm_key_vault.v.id", "azurerm_key_vault.v"] } });
      expect(d.prior_state.values.root_module.resources[0].values).toEqual({ id: "https://v/secrets/s", tags: { team: "a" } });
      expect(d.variables).toBeUndefined();
      expect(d.resource_drift).toBeUndefined();
    });

    it("reads the same from the kept document as from the plan masked whole, and keeping it again changes nothing", () => {
      const kept = keptPlanJson(doc);
      expect(readPlanJson(kept)).toEqual(readPlanJson(redactPlanJson(doc)));
      expect(stateAddresses(kept)).toEqual(stateAddresses(doc));
      expect(stateIds(kept)).toEqual(stateIds(doc));
      expect(planTags(kept)).toEqual(planTags(doc));
      expect(planSecrets(kept)).toEqual(planSecrets(doc));
      expect(keptPlanJson(kept)).toEqual(kept);
    });

    it("keeps an output read's value only where it says sensitive: false, and never an inner object of a cut read", () => {
      const whole = keptReadOut("outputs", `note: a line first\n${JSON.stringify({ conn: { sensitive: true, type: "map", value: { email: S.out } }, name: { sensitive: false, type: "string", value: "plain" }, odd: { value: S.attr } })}`, []);
      expect(whole).not.toContain(S.out);
      expect(whole).not.toContain(S.attr);
      expect(JSON.parse(whole).name).toEqual({ sensitive: false, type: "string", value: "plain" });
      const cut = `{"conn":{"sensitive":true,"type":"map","value":{"email":"${S.out}"}},"name":{"sensi`;
      expect(keptReadOut("outputs", cut, [])).toBe("");
      expect(keptReadOut("tfshow", JSON.stringify(doc).slice(0, 400), [])).toBe("");
    });
  });

  it("masks a value marked on one side only on both sides, so a sensitivity-only update claims no change", () => {
    const KEY = "k".repeat(88);
    const doc = { resource_changes: [{ address: "azurerm_function_app_flex_consumption.h", mode: "managed", type: "azurerm_function_app_flex_consumption", change: { actions: ["update"], importing: { id: "/x" }, before: { name: "h", storage_access_key: KEY }, after: { name: "h", storage_access_key: KEY }, after_unknown: {}, before_sensitive: {}, after_sensitive: { storage_access_key: true } } }] };
    const masked = redactPlanJson(doc);
    expect(JSON.stringify(masked)).not.toContain(KEY);
    const r = readPlanJson(masked)!;
    expect(r.updates.find((u) => u.address === "azurerm_function_app_flex_consumption.h")?.attrs ?? []).toEqual([]);
  });

  it("reads secrets from a plan's sensitivity marks, never a value", () => {
    const doc = {
      resource_changes: [
        { address: "aws_db_instance.db", mode: "managed", change: { actions: ["no-op"], importing: { id: "db" }, after_sensitive: { password: true, tags: {} } } },
        { address: "random_password.p", mode: "managed", change: { actions: ["no-op"], importing: { id: "x" }, after_sensitive: { result: true, bcrypt_hash: true } } },
        { address: "aws_s3_bucket.b", mode: "managed", change: { actions: ["no-op"], after_sensitive: {} } },
      ],
    };
    expect(planSecrets(doc)).toEqual({ importedSensitive: ["aws_db_instance.db", "random_password.p"], sensitiveCount: 3 });
  });

  it("puts the audit's findings first in the run facts, with its counts, then the guide's own", async () => {
    const h = harness();
    spawnSync("git", ["init", "-q"], { cwd: h.dir });
    const cache = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, "audit.json"), JSON.stringify({ run: "audit", state: "succeeded", startedAt: "2026-12-12T10:00:00Z", endedAt: "2026-12-12T10:00:05Z" }));
    writeFileSync(join(cache, "audit.out"), JSON.stringify(auditDoc));
    const f = await readColdStartFacts(h.dir, { ...process.env, BEHOLD_CACHE_DIR: h.cache });
    expect(f.audit).toMatchObject({ findings: 4, mergeWorthy: 3, shown: 3, more: 0 });
    expect(f.advice!.map((a) => a.code)).toEqual(["TF001", "SEC010", "TF022", "old-service-named"]);
    const old = f.advice!.find((a) => a.code === "old-service-named")!;
    expect(old).toMatchObject({ count: 2, found: "This repository names the old service in 2 places.", do: "Remove each one before the first apply." });
  });
});

describe("resources of providers the listing does not cover", () => {
  const MIXED = `terraform {
  required_providers {
    aws        = { source = "hashicorp/aws", version = "6.63.0" }
    kubernetes = { source = "hashicorp/kubernetes", version = "2.38.0" }
    github     = { source = "integrations/github", version = "6.6.0" }
    helm       = { source = "hashicorp/helm", version = "3.0.2" }
  }
}
provider "aws" { region = "us-east-2" }
provider "kubernetes" {
  host = "https://127.0.0.1:1"
}
resource "aws_cloudwatch_log_group" "mig" {
  name = "/aws/lambda/chant-e2e-mig"
}
resource "kubernetes_namespace" "app" {
  metadata { name = "app" }
}
resource "kubernetes_manifest" "cm" {
  manifest = {
    metadata = { namespace = kubernetes_namespace.app.metadata[0].name }
  }
}
resource "helm_release" "x" {
  name      = "x"
  namespace = "default"
}
resource "github_repository" "infra" {
  name = "infra"
}
`;
  const mixed = () => {
    const dir = mkdtempSync(join(tmpdir(), "behold-cs-mixed-"));
    mkdirSync(join(dir, "mixed"));
    writeFileSync(join(dir, "mixed", "main.tf"), MIXED);
    return dir;
  };

  it("reads the listed scopes from the listing's own line", () => {
    expect(listedScopes(["npx @intentius/behold index aws --account 1 --regions us-east-2", undefined])).toEqual(["aws"]);
    expect(listedScopes([])).toEqual([]);
  });

  it("finds each resource whose provider no listed scope belongs to, and what reads it", () => {
    const dir = mixed();
    const o = outsideResources(join(dir, "mixed"), ["aws"]);
    expect(o.map((x) => [x.address, x.provider, x.referencedBy])).toEqual([
      ["kubernetes_namespace.app", "kubernetes", ["kubernetes_manifest.cm"]],
      ["kubernetes_manifest.cm", "kubernetes", []],
      ["helm_release.x", "helm", []],
      ["github_repository.infra", "github", []],
    ]);
    expect(outsideResources(join(dir, "mixed"), [])).toEqual([]);
  });

  it("sets a resource aside as a commented block it can put back, byte for byte, and says so in its course", () => {
    const dir = mixed();
    const e = setAsideEdit(dir, "mixed", "github_repository.infra");
    if ("none" in e) throw new Error(e.none);
    writeFileSync(join(dir, "mixed", "main.tf"), e.after);
    expect(e.after).toContain('# Set aside by the cold-start guide until after the import: github_repository.infra\n# resource "github_repository" "infra" {\n#   name = "infra"\n# }');
    const o = outsideOf(join(dir, "mixed"), ["aws"], '{"address":"helm_release.x","id":"default/x","from":"hand"}\n', { outside_listing: [{ address: "kubernetes_manifest.cm", provider: "kubernetes", import_id: "apiVersion=v1,kind=ConfigMap,namespace=app,name=cm" }] });
    expect(o.map((x) => [x.address, x.course])).toEqual([
      ["github_repository.infra", "set-aside"],
      ["helm_release.x", "hand"],
      ["kubernetes_manifest.cm", "open"],
      ["kubernetes_namespace.app", "open"],
    ]);
    expect(o.find((x) => x.address === "kubernetes_manifest.cm")!.importId).toBe("apiVersion=v1,kind=ConfigMap,namespace=app,name=cm");
    const back = putBackEdit(dir, "mixed", "github_repository.infra");
    if ("none" in back) throw new Error(back.none);
    expect(back.after).toBe(MIXED);
  });

  it("keeps a generated value the engine settled out of the outside group", () => {
    const dir = mixed();
    const all = outsideOf(join(dir, "mixed"), ["aws"], "", undefined).map((x) => x.address);
    expect(all).toContain("helm_release.x");
    // A value found in a matched resource has a pairs line that is not a hand line. One with no cloud object sits under not_listed.
    const o = outsideOf(join(dir, "mixed"), ["aws"], '{"address":"helm_release.x","id":"x","from":"config"}\n', { not_listed: [{ addresses: ["github_repository.infra"] }] });
    expect(o.map((x) => x.address)).toEqual(all.filter((a) => a !== "helm_release.x" && a !== "github_repository.infra"));
  });

  it("refuses to set aside a resource a kept one reads, and records a set-aside as a code edit", async () => {
    const h = harness();
    mkdirSync(join(h.dir, "mixed"));
    writeFileSync(join(h.dir, "mixed", "main.tf"), MIXED);
    const cache = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(cache, { recursive: true });
    writeFileSync(join(cache, "list.json"), JSON.stringify({ run: "list", line: "npx @intentius/behold index aws --account 123456789012 --regions us-east-2", state: "succeeded", startedAt: "2026-12-12T10:00:00Z" }));
    const held = (await h.get("/api/cold-start/set-aside?root=mixed&address=kubernetes_namespace.app")) as { error: string };
    expect(held.error).toBe("kubernetes_manifest.cm reads kubernetes_namespace.app. Match it by hand instead.");
    const shown = (await h.get("/api/cold-start/set-aside?root=mixed&address=github_repository.infra")) as { edit: { sha: string } };
    expect((await h.post("/api/cold-start/set-aside", { root: "mixed", address: "github_repository.infra", sha: shown.edit.sha })).status).toBe(200);
    const kept = JSON.parse(readFileSync(join(cache, "_guide.json"), "utf8")) as { codeEdits?: Array<{ kind: string; address?: string; file: string }> };
    expect(kept.codeEdits).toEqual([expect.objectContaining({ kind: "set_aside", address: "github_repository.infra", file: "mixed/main.tf" })]);
    const f = await readColdStartFacts(h.dir, { ...process.env, BEHOLD_CACHE_DIR: h.cache });
    expect(f.units.find((u) => u.root === "mixed")!.outside).toEqual([
      { address: "github_repository.infra", provider: "github", course: "set-aside", file: "mixed/main.tf" },
      { address: "helm_release.x", provider: "helm", course: "open" },
      { address: "kubernetes_manifest.cm", provider: "kubernetes", course: "open" },
      { address: "kubernetes_namespace.app", provider: "kubernetes", course: "open" },
    ]);
    expect(f.codeEdits).toBeUndefined();
  });

  it("holds a folder whose provider reads another folder's state until that state is back", () => {
    const dir = mkdtempSync(join(tmpdir(), "behold-cs-k8s-remote-"));
    mkdirSync(join(dir, "cluster"));
    mkdirSync(join(dir, "apps"));
    writeFileSync(join(dir, "cluster", "main.tf"), 'resource "aws_eks_cluster" "c" {\n  name = "c"\n}\noutput "endpoint" {\n  value = aws_eks_cluster.c.endpoint\n}\n');
    writeFileSync(join(dir, "apps", "main.tf"), 'data "terraform_remote_state" "cluster" {\n  backend = "local"\n  config  = { path = "../cluster/terraform.tfstate" }\n}\nprovider "kubernetes" {\n  host = data.terraform_remote_state.cluster.outputs.endpoint\n}\nresource "kubernetes_namespace" "app" {\n  metadata { name = "app" }\n}\n');
    const reads = remoteReads(join(dir, "apps"));
    expect(reads.map((r) => [r.address, r.outputs])).toEqual([["data.terraform_remote_state.cluster", ["endpoint"]]]);
    expect(upstreamOf(reads[0]!, [{ dir: "cluster", workspace: undefined }, { dir: "apps", workspace: undefined }], "apps")).toBe("cluster");
    expect(folderOrder(["apps", "cluster"], { apps: ["cluster"] })).toEqual(["cluster", "apps"]);
  });
});

describe("a secret held in memory never reaches disk", () => {
  const SECRET = "Zq8-w4!nT0p$ecret-value-of-48-characters-long-xx";
  const filesUnder = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(d, e.name)) : [join(d, e.name)]));

  it("masks a value split across chunks, and lets the rest through on flush", () => {
    const m = secretMasker([SECRET, "short"]);
    expect(m("random_password.p: Preparing import... [id=" + SECRET.slice(0, 10))).toBe("");
    expect(m(SECRET.slice(10) + "]\nnext")).toBe("random_password.p: Preparing import... [id=(sensitive value)]\n");
    expect(m(" line short", true)).toBe("next line short");
  });

  it("keeps no copy of a filled value in the cache after a run that prints it", async () => {
    const h = harness();
    const res = await h.post("/api/cold-start/run", { run: "check", root: "net", inputs: { secrets: { import_random_password_p: SECRET } } });
    expect(res.status).toBe(202);
    await tick();
    h.children[0]!.stdout.write('{"hosted_service":{"findings":[]},"note":"id=' + SECRET.slice(0, 20));
    h.children[0]!.stdout.write(SECRET.slice(20) + '"}');
    h.children[0]!.stderr.write("random_password.p: Preparing import... [id=" + SECRET + "]\n");
    await tick();
    h.children[0]!.emit("close", 0, null);
    await tick();
    const all = filesUnder(h.cache).map((f) => readFileSync(f, "utf8")).join("\n");
    expect(all).toContain("(sensitive value)");
    expect(all).not.toContain(SECRET);
    const log = (await h.get("/api/cold-start/log?run=check&root=net&from=0")) as { text: string };
    expect(log.text).not.toContain(SECRET);
  });

  it("masks a file already on disk in place", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-cs-mask-"));
    writeFileSync(join(d, "a.log"), `x [id=${SECRET}]\n`);
    expect(maskFileInPlace(join(d, "a.log"), [SECRET])).toBe(true);
    expect(readFileSync(join(d, "a.log"), "utf8")).toBe("x [id=(sensitive value)]\n");
    expect(maskFileInPlace(join(d, "a.log"), [SECRET])).toBe(false);
  });
});

describe("a generated secret left out of state", () => {
  it("takes its import block and the variable it reads out of the imports file, and nothing else", () => {
    const text = [
      'variable "import_random_password_w" {',
      "  type      = string",
      "  sensitive = true",
      "}",
      "",
      "import {",
      "  to = random_password.w",
      "  id = var.import_random_password_w",
      "}",
      "",
      "import {",
      "  to = aws_sqs_queue.q",
      '  id = "https://sqs/q"',
      "}",
      "",
    ].join("\n");
    const out = withoutImports(text, ["random_password.w"]);
    expect(out).not.toContain("random_password.w");
    expect(out).not.toContain("import_random_password_w");
    expect(out).toContain("to = aws_sqs_queue.q");
    expect(withoutImports(text, ["random_id.none"])).toBe(text);
  });
});

describe("a replace counts as one add and one destroy", () => {
  const doc = (actions: string[], importing: boolean) => ({
    resource_changes: [
      { address: "aws_sqs_queue.q", mode: "managed", type: "aws_sqs_queue", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "q" }, before: {}, after: {} } },
      { address: "random_password.w", mode: "managed", type: "random_password", provider_name: "registry.terraform.io/hashicorp/random", change: { actions, ...(importing ? { importing: { id: "x" } } : {}), before: { special: true }, after: { special: false }, after_unknown: {} } },
    ],
  });
  it("reads terraform's own counts from a plan with an import that is replaced, and never says ready", () => {
    const read = readPlanJson(doc(["delete", "create"], true))!;
    const v = planView({ noChanges: false, import: 2, add: 1, change: 0, destroy: 1 }, { read, readChanges: true });
    expect(v.line).toBe("2 to import, 1 to add, 0 to change, 1 to destroy");
    expect(v.ready).toBe(false);
    expect(v.status).toBe("blocked");
  });
  it("and from a plain replace", () => {
    const read = readPlanJson(doc(["create", "delete"], false))!;
    const v = planView({ noChanges: false, import: 1, add: 1, change: 0, destroy: 1 }, { read, readChanges: true });
    expect(v.line).toBe("1 to import, 1 to add, 0 to change, 1 to destroy");
    expect(v.ready).toBe(false);
  });
});

describe("code for live resources that have none", () => {
  const obj = (type: string, id: string, name = "", tags: Record<string, string> = {}): UnclaimedObject => ({ type, id, name, tags, node: `aws/123456789012/us-east-1/X/${id}` });
  // terraform 1.15's own output for one import it refused and one generated resource that does not plan.
  const TF_ERRORS = ["  # (config will be generated)", "Plan: 2 to import, 0 to add, 0 to change, 0 to destroy.", "", "Warning: Config generation is experimental", "", "Generating configuration during import is currently experimental, and the", "generated configuration format may change in future versions.", "", "Error: use the `aws_default_network_acl` resource instead", "", "", 'Error: "" is not a valid CIDR block: invalid CIDR address: ', "", "  with aws_route_table.rtb_ec9a4b87,", "  on gen-err.tf line 3:", "  (source code not available)", ""].join("\n");

  /** A folder whose state is back (no cloud block, terraform init done), with a pairs report naming objects no code claims. */
  function genProject(h: ReturnType<typeof harness>) {
    writeFileSync(join(h.dir, "net", "main.tf"), 'provider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\nresource "aws_sqs_queue" "qfl_prod_alerts" {}\n');
    mkdirSync(join(h.dir, "net", ".terraform"), { recursive: true });
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), '{"pairs":"v1"}\n{"address":"aws_vpc.main","id":"vpc-1"}\n');
    const report = {
      paired: [
        { address: "aws_vpc.main", id: "vpc-1", native_id: "arn:aws:sqs:us-east-1:123456789012:qfl-prod-orders" },
        { address: "aws_sns_topic.a", id: "arn:aws:sns:us-east-1:123456789012:qfl-prod-a", native_id: "arn:aws:sns:us-east-1:123456789012:qfl-prod-a" },
      ],
      unclaimed: [
        { node: "n1", type: "aws_cloudwatch_event_rule", id: "qfl-prod-health-events", name: "", tags: {} },
        { node: "n2", type: "aws_cloudwatch_log_group", id: "/aws/lambda/other", name: "/aws/lambda/other", tags: {} },
        { node: "n3", type: "aws_s3_bucket", id: "claimed-by-app", name: "claimed-by-app", tags: {} },
      ],
    };
    writeFileSync(join(h.dir, "net", "pairs.jsonl.report.json"), JSON.stringify(report));
    writeFileSync(join(h.dir, "app", "pairs.jsonl.report.json"), JSON.stringify({ paired: [{ address: "aws_s3_bucket.b", id: "claimed-by-app", native_id: "claimed-by-app" }], unclaimed: [] }));
  }

  it("shows by default only the objects that share the folder's name stem or tags, and counts the rest", () => {
    const s = folderSignals(["arn:aws:sns:us-east-1:1:qfl-prod-a", "https://sqs.us-east-1.amazonaws.com/1/qfl-prod-b", "arn:aws:sns:us-east-1:1:qfl-prod-a:0f3c5a1e-9b1d-4c2e-8a7f-1234567890ab"], [{ demo: "qfl", env: "prod" }, { demo: "qfl", team: "a" }, { demo: "qfl" }]);
    expect(s).toEqual({ stem: "qfl-prod-", tags: ["demo=qfl"] });
    const all = [obj("aws_ssm_parameter", "/qfl-prod/notify/limit", "/qfl-prod/notify/limit"), obj("aws_iam_policy", "arn:aws:iam::aws:policy/ReadOnly"), obj("aws_s3_bucket", "logs", "logs", { demo: "qfl" }), obj("aws_s3_bucket", "other", "other", { demo: "x" })];
    const f = filterUnclaimed(all, s);
    expect(f.shown.map((o) => [o.id, o.why])).toEqual([
      ["/qfl-prod/notify/limit", "its name starts with the folder's prefix qfl-prod-"],
      ["logs", "it carries the tag demo=qfl"],
    ]);
    expect(f).toMatchObject({ related: 2, total: 4 });
    // A search reaches every object, by type, id or name.
    expect(filterUnclaimed(all, s, "IAM").shown.map((o) => o.id)).toEqual(["arn:aws:iam::aws:policy/ReadOnly"]);
    const many = Array.from({ length: 80 }, (_, i) => obj("aws_s3_bucket", `qfl-prod-${i}`));
    expect(filterUnclaimed(many, s).shown.length).toBe(GENERATED_SHOWN_CAP);
    expect(filterUnclaimed(many, { stem: "", tags: [] }).shown).toEqual([]);
  });

  it("gives an object to the one folder it looks like, and to none when two claim it alike", () => {
    const o = obj("aws_sqs_queue", "qfl-prod-orders-dlq", "qfl-prod-orders-dlq");
    const two = new Map([["data", { stem: "qfl-prod-", tags: [] }], ["messaging", { stem: "qfl-prod-orders", tags: [] }]]);
    expect(ownerOf(o, two)).toEqual({ root: "messaging", why: "its name starts with the folder's prefix qfl-prod-orders" });
    const tie = new Map([["data", { stem: "qfl-prod-", tags: [] }], ["messaging", { stem: "qfl-prod-", tags: [] }]]);
    expect(ownerOf(o, tie)).toBeUndefined();
    // A tag the folder's resources carry outweighs a name prefix.
    const tagged = { ...o, tags: { team: "obs" } };
    expect(ownerOf(tagged, new Map([...two, ["observability", { stem: "", tags: ["team=obs"] }]]))).toEqual({ root: "observability", why: "it carries the tag team=obs" });
  });

  it("does not offer an object the state holds under another id form", () => {
    const h = harness();
    genProject(h);
    // The pairs line names the rule as default/qfl-prod-health-events; the listing and the state name it qfl-prod-health-events.
    expect(unclaimedObjects(h.dir).all.map((o) => o.id)).toContain("qfl-prod-health-events");
    expect(unclaimedObjects(h.dir, (root) => (root === "net" ? ["qfl-prod-health-events", "arn:aws:events:us-east-1:123456789012:rule/qfl-prod-health-events"] : [])).all.map((o) => o.id)).not.toContain("qfl-prod-health-events");
    expect(stateIds({ prior_state: { values: { root_module: { resources: [{ mode: "managed", values: { id: "qfl-prod-health-events", arn: "arn:aws:events:us-east-1:1:rule/qfl-prod-health-events" } }, { mode: "data", values: { id: "x" } }], child_modules: [{ resources: [{ mode: "managed", values: { id: "q-1" } }] }] } } } })).toEqual(["qfl-prod-health-events", "arn:aws:events:us-east-1:1:rule/qfl-prod-health-events", "q-1"]);
  });

  it("names each resource from the live name, a valid identifier unique in the folder", () => {
    expect(objectName({ name: "", id: "arn:aws:sns:us-east-1:1:qfl-prod-a:0f3c5a1e-9b1d-4c2e-8a7f-1234567890ab" })).toBe("qfl-prod-a");
    expect(objectName({ name: "/aws/lambda/x", id: "/aws/lambda/x" })).toBe("/aws/lambda/x");
    expect(resourceName("aws_cloudwatch_log_group", "/aws/lambda/chant-e2e-mig", new Set())).toBe("aws_lambda_chant_e2e_mig");
    expect(resourceName("aws_s3_bucket", "123-logs", new Set())).toBe("r_123_logs");
    expect(resourceName("aws_s3_bucket", "logs", new Set(["aws_s3_bucket.logs", "aws_s3_bucket.logs_2"]))).toBe("logs_3");
    const h = harness();
    genProject(h);
    const e = generatedImportsEdit(h.dir, "net", [obj("aws_sqs_queue", "https://sqs/1/qfl-prod-alerts", "qfl-prod-alerts"), obj("aws_sqs_queue", "https://sqs/1/qfl.prod.alerts", "qfl.prod.alerts")]);
    // The code has aws_sqs_queue.qfl_prod_alerts already: the new ones take the next free names.
    expect(e.blocks.map((b) => b.address)).toEqual(["aws_sqs_queue.qfl_prod_alerts_2", "aws_sqs_queue.qfl_prod_alerts_3"]);
    expect(e.created).toBe(true);
    expect(importBlocksOf(e.after)).toEqual(e.blocks);
  });

  it("lists objects no folder claims, writes the import blocks from the diff shown, and refuses one another folder claims", async () => {
    const h = harness();
    genProject(h);
    const list = (await h.get("/api/cold-start/unclaimed?root=net")) as { shown: { id: string; why: string }[]; related: number; total: number; stem: string };
    expect(list.stem).toBe("qfl-prod-");
    expect(list.shown.map((o) => o.id)).toEqual(["qfl-prod-health-events"]);
    expect(list.total).toBe(2);
    expect((await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["claimed-by-app"] })).status).toBe(409);
    const shown = (await (await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["qfl-prod-health-events"] })).json()) as { edit: { sha: string; diff: string[] } };
    expect(shown.edit.diff).toContain("+   to = aws_cloudwatch_event_rule.qfl_prod_health_events");
    expect(existsSync(join(h.dir, "net", "generated-imports.tf"))).toBe(false);
    expect((await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["qfl-prod-health-events"], sha: shown.edit.sha })).status).toBe(200);
    expect(readFileSync(join(h.dir, "net", "generated-imports.tf"), "utf8")).toContain('id = "qfl-prod-health-events"');
    // Once in net's batch, another folder is not offered it.
    expect(((await h.get("/api/cold-start/unclaimed?root=app&q=qfl")) as { shown: unknown[] }).shown).toEqual([]);
  });

  it("runs the generator into behold's cache, shows the code as a diff, and keeps it under a fresh name only when accepted", async () => {
    const h = harness();
    genProject(h);
    const shown = (await (await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["qfl-prod-health-events"] })).json()) as { edit: { sha: string } };
    await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["qfl-prod-health-events"], sha: shown.edit.sha });
    expect((await h.post("/api/cold-start/run", { run: "generate", root: "net", inputs: {} })).status).toBe(202);
    const call = h.calls.at(-1)!;
    const out = call.args.find((a) => a.startsWith("-generate-config-out="))!.slice("-generate-config-out=".length);
    expect(out.startsWith(h.cache)).toBe(true);
    writeFileSync(out, '# __generated__ by Terraform\nresource "aws_cloudwatch_event_rule" "qfl_prod_health_events" {\n  name = "qfl-prod-health-events"\n}\n');
    h.children.at(-1)!.stdout.end("Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
    h.children.at(-1)!.emit("close", 0, null);
    await tick();
    // terraform refuses a file that is there: the next run gets another name.
    await h.post("/api/cold-start/run", { run: "generate", root: "net", inputs: {} });
    const again = h.calls.at(-1)!.args.find((a) => a.startsWith("-generate-config-out="))!;
    expect(again).not.toBe(`-generate-config-out=${out}`);
    writeFileSync(again.slice("-generate-config-out=".length), readFileSync(out, "utf8"));
    h.children.at(-1)!.emit("close", 0, null);
    await tick();
    expect(readdirSync(join(h.dir, "net")).filter((f) => f.startsWith("generated."))).toEqual([]);
    const code = (await h.get("/api/cold-start/generated-code?root=net")) as { edit: { file: string; sha: string; diff: string[] }; addresses: string[] };
    expect(code.edit.file).toBe("net/generated.tf");
    expect(code.addresses).toEqual(["aws_cloudwatch_event_rule.qfl_prod_health_events"]);
    // A generated.tf made since: never written over, and the next edit names a fresh file.
    writeFileSync(join(h.dir, "net", "generated.tf"), "# mine\n");
    expect((await h.post("/api/cold-start/generated-code", { root: "net", sha: code.edit.sha })).status).toBe(409);
    expect(readFileSync(join(h.dir, "net", "generated.tf"), "utf8")).toBe("# mine\n");
    expect(freshCodeFile(join(h.dir, "net"))).toBe("generated-2.tf");
    const fresh = (await h.get("/api/cold-start/generated-code?root=net")) as { edit: { file: string; sha: string } };
    expect(fresh.edit.file).toBe("net/generated-2.tf");
    expect(await (await h.post("/api/cold-start/generated-code", { root: "net", sha: fresh.edit.sha })).json()).toMatchObject({ ok: true, file: "net/generated-2.tf" });
    expect(h.runner.guide(h.dir).codeEdits).toEqual([expect.objectContaining({ kind: "generated_code", file: "net/generated-2.tf", address: "aws_cloudwatch_event_rule.qfl_prod_health_events" })]);
    expect(h.runner.written(h.dir).map((w) => w.file)).toEqual(expect.arrayContaining(["net/generated-imports.tf", "net/generated-2.tf"]));
  });

  it("keeps what terraform wrote when it errors on one resource, names it to drop, and offers no code to keep", async () => {
    const g = readGeneration('resource "aws_s3_bucket" "b" {}\nresource "aws_route_table" "rtb_ec9a4b87" {}\n', TF_ERRORS, ["aws_s3_bucket.b", "aws_route_table.rtb_ec9a4b87", "aws_network_acl.acl_967e8afd"]);
    expect(g.written).toEqual(["aws_s3_bucket.b", "aws_route_table.rtb_ec9a4b87"]);
    expect(g.failed).toEqual(["aws_route_table.rtb_ec9a4b87"]);
    expect(g.missing).toEqual(["aws_network_acl.acl_967e8afd"]);
    expect(g.errors).toContain("Error: use the `aws_default_network_acl` resource instead");
    expect(g.errors).toContain("with aws_route_table.rtb_ec9a4b87,");
    expect(g.errors.join("\n")).not.toMatch(/Warning|Plan:/);
    const h = harness();
    genProject(h);
    const shown = (await (await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["qfl-prod-health-events"] })).json()) as { edit: { sha: string } };
    await h.post("/api/cold-start/generate-imports", { root: "net", ids: ["qfl-prod-health-events"], sha: shown.edit.sha });
    await h.post("/api/cold-start/run", { run: "generate", root: "net", inputs: {} });
    h.children.at(-1)!.stderr.end("Error: Invalid combination of arguments\n\n  with aws_cloudwatch_event_rule.qfl_prod_health_events,\n");
    h.children.at(-1)!.emit("close", 1, null);
    await tick();
    const rec = h.runner.record(h.dir, "generate", "net")!;
    expect(rec.generation).toMatchObject({ failed: ["aws_cloudwatch_event_rule.qfl_prod_health_events"] });
    const none = await h.get("/api/cold-start/generated-code?root=net");
    expect(none).toEqual({ none: "Drop each resource terraform's error names. Then run the generator again." });
    // Code written that its own plan rejects is offered to keep, with the errors to fix.
    rec.generation!.file = h.calls.at(-1)!.args.find((a) => a.startsWith("-generate-config-out="))!.slice("-generate-config-out=".length);
    writeFileSync(rec.generation!.file, 'resource "aws_cloudwatch_event_rule" "qfl_prod_health_events" {\n  name        = "qfl-prod-health-events"\n  name_prefix = ""\n}\n');
    rec.generation!.written = ["aws_cloudwatch_event_rule.qfl_prod_health_events"];
    rec.generation!.missing = [];
    const k = createHash("sha256").update("net").digest("hex").slice(0, 16);
    writeFileSync(join(h.cache, "cold-start", layoutKey(h.dir), `generate--${k}.json`), JSON.stringify(rec));
    const fixable = (await h.get("/api/cold-start/generated-code?root=net")) as { edit: { diff: string[] }; errors: string[]; failed: string[] };
    expect(fixable.failed).toEqual(["aws_cloudwatch_event_rule.qfl_prod_health_events"]);
    expect(fixable.errors).toContain("Error: Invalid combination of arguments");
    expect(fixable.edit.diff).toContain('+   name_prefix = ""');
    // Dropping it empties the batch: nothing is left to generate.
    const drop = (await (await h.post("/api/cold-start/generate-imports", { root: "net", ids: [] })).json()) as { edit: { sha: string; diff: string[] } };
    expect(drop.edit.diff.some((l) => l.startsWith("- ") && l.includes("qfl_prod_health_events"))).toBe(true);
  });

  it("refuses the generator in a folder deployed more than once, and before the folder is set up", async () => {
    const h = harness();
    genProject(h);
    const c1 = await h.runner.check(h.dir, "generate", "net", {});
    expect(c1.checks.find((c) => c.key === "generated-imports")).toMatchObject({ status: "fail" });
    expect(c1.checks.find((c) => c.key === "cloud-block")).toBeUndefined();
    writeFileSync(join(h.dir, "net", "prod.pairs.jsonl"), '{"pairs":"v1"}\n');
    expect((await h.runner.check(h.dir, "generate", "net", {})).checks.find((c) => c.key === "deployments")).toMatchObject({ status: "fail" });
    expect((await h.post("/api/cold-start/generate-imports", { root: "net", ids: [] })).status).toBe(409);
    expect((await h.runner.check(h.dir, "generate", "app", {})).checks.find((c) => c.key === "cloud-block")).toMatchObject({ status: "fail" });
  });

  it("never calls a plan that creates, replaces or destroys a generated resource ready", () => {
    const create = planView({ noChanges: false, import: 1, add: 1, change: 0, destroy: 0, creates: ["aws_cloudwatch_event_rule.x"], destroys: [], replaces: [] });
    expect(create.ready).toBe(false);
    const replace = planView({ noChanges: false, import: 1, add: 1, change: 0, destroy: 1, creates: [], destroys: [], replaces: ["aws_cloudwatch_event_rule.x"] });
    expect(replace.ready).toBe(false);
    expect(planView({ noChanges: false, import: 2, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] }).ready).toBe(true);
  });

  it("records each kept resource, in the state only once a plan after it says no changes", async () => {
    const h = harness();
    genProject(h);
    h.runner.setGuide(h.dir, { codeEdit: { kind: "generated_code", file: "net/generated.tf", address: "aws_s3_bucket.b", at: "2026-12-12T10:00:00.000Z" } });
    const facts1 = await h.runner.facts(h.dir);
    expect(facts1.generatedCode).toEqual([{ root: "net", address: "aws_s3_bucket.b", file: "net/generated.tf", inState: false }]);
    expect(facts1.codeEdits).toEqual([expect.objectContaining({ kind: "generated_code", file: "net/generated.tf", address: "aws_s3_bucket.b" })]);
    const key = createHash("sha256").update("net").digest("hex").slice(0, 16);
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `tfplan--${key}.json`), JSON.stringify({ run: "tfplan", root: "net", runId: "x", line: "terraform plan", cwd: "", startedAt: "2026-12-12T11:00:00.000Z", endedAt: "2026-12-12T11:01:00.000Z", state: "succeeded", bytes: 0 }));
    writeFileSync(join(dir, `tfplan--${key}.out`), "No changes. Your infrastructure matches the configuration.\n");
    expect((await h.runner.facts(h.dir)).generatedCode).toEqual([{ root: "net", address: "aws_s3_bucket.b", file: "net/generated.tf", inState: true }]);
  });
});

describe("a live secret the plan overwrites in place", () => {
  // run10: an import gave random_password.webhook_signing a wrong value; the plan then wrote it over the live secret.
  const incident = {
    resource_changes: [
      { address: "random_password.webhook_signing", mode: "managed", type: "random_password", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["no-op"], importing: { id: "x" }, before: { result: "WRONG" }, after: { result: "WRONG" }, before_sensitive: { result: true }, after_sensitive: { result: true } } },
      { address: "aws_ssm_parameter.webhook_signing_secret", mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], before: { name: "/s", value: "LIVE-SECRET", version: 1 }, after: { name: "/s", value: "WRONG" }, after_unknown: { version: true }, before_sensitive: { value: true }, after_sensitive: { value: true } } },
      { address: "aws_ssm_parameter.same", mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], before: { name: "/q", value: "KEPT", description: "a" }, after: { name: "/q", value: "KEPT", description: "b" }, before_sensitive: { value: true }, after_sensitive: { value: true } } },
    ],
    configuration: { root_module: { resources: [{ address: "aws_ssm_parameter.webhook_signing_secret", expressions: { value: { references: ["random_password.webhook_signing.result", "random_password.webhook_signing"] } } }] } },
  };

  it("names the sensitive attribute the apply changes, from the plan's marks, and the generated value it reads", () => {
    const r = readPlanJson(incident)!;
    expect(JSON.stringify(r.updates.map((u) => u.values))).not.toMatch(/LIVE-SECRET|WRONG|KEPT/);
    expect(r.updates[0].values!.value).toEqual({ before: "(secret)", after: "(secret)" });
    expect(r.updates.map(({ values: _v, ...u }) => u)).toEqual([
      // version only goes unknown: the provider sets it after the apply, so ignoring value takes the whole update.
      { address: "aws_ssm_parameter.webhook_signing_secret", attrs: ["value", "version"], unknownOnly: ["version"], sensitive: ["value"], sensitiveRefs: { value: ["random_password.webhook_signing", "random_password.webhook_signing.result"] } },
      { address: "aws_ssm_parameter.same", attrs: ["description"] },
    ]);
    expect(r.importedValues).toEqual(["random_password.webhook_signing"]);
  });

  it("keeps which secrets change through the masking, and no value", () => {
    const masked = redactPlanJson(incident) as typeof incident;
    expect(JSON.stringify(masked)).not.toMatch(/LIVE-SECRET|WRONG|KEPT/);
    // Masked on both sides, the values could no longer tell the change apart: the names kept before masking do.
    expect(readPlanJson(masked)!.updates.map((u) => [u.address, u.sensitive])).toEqual([
      ["aws_ssm_parameter.webhook_signing_secret", ["value"]],
      ["aws_ssm_parameter.same", undefined],
    ]);
    // A masked plan without the names is taken to change the secret.
    const bare = JSON.parse(JSON.stringify(masked));
    for (const rc of bare.resource_changes) delete rc.change.behold_sensitive_changed;
    expect(readPlanJson(bare)!.updates.find((u) => u.address === "aws_ssm_parameter.same")!.sensitive).toEqual(["value"]);
  });

  it("reads a secret terraform prints as (sensitive value) off the plan text", () => {
    const text = `  # aws_ssm_parameter.k will be updated in-place\n  ~ resource "aws_ssm_parameter" "k" {\n      ~ value       = (sensitive value)\n      ~ version     = 1 -> (known after apply)\n    }\n\nPlan: 0 to add, 1 to change, 0 to destroy.\n`;
    expect(updatesFromText(text)).toEqual([{ address: "aws_ssm_parameter.k", attrs: ["value", "version"], sensitive: ["value"] }]);
  });
});

describe("a secret in a recovery never reaches behold's cache", () => {
  /** Every file under `dir`, read as text. */
  const allText = (dir: string): string =>
    readdirSync(dir, { withFileTypes: true, recursive: true })
      .filter((e) => e.isFile())
      .map((e) => readFileSync(join(e.parentPath, e.name), "utf8"))
      .join("\n");
  const run = async (h: ReturnType<typeof harness>, id: string, inputs: Record<string, unknown>, stdout: string) => {
    const at = h.children.length;
    const res = await h.post("/api/cold-start/run", { run: id, root: "net", inputs });
    expect(res.status, `${id}: ${JSON.stringify(await res.clone().json())}`).toBe(202);
    const c = h.children[at]!;
    for (let i = 0; i < stdout.length; i += 1 << 20) c.stdout.write(stdout.slice(i, i + (1 << 20)));
    await tick();
    c.emit("close", 0, null);
    await tick();
    await tick();
  };

  it("reads a password back from the plan read's sensitive, URL-encoded connection string, in memory, and keeps it off disk", async () => {
    const h = harness();
    const PWD = "aB3$x:y@z/Q%9+r";
    writeFileSync(join(h.dir, "net", "db.tf"), 'resource "random_password" "orders_db" {\n  length = 15\n}\n\nresource "aws_ssm_parameter" "dsn" {\n  name  = "/orders/dsn"\n  type  = "SecureString"\n  value = "postgres://orders:${urlencode(random_password.orders_db.result)}@db.internal:5432/orders"\n}\n');
    const unitDir = unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net");
    mkdirSync(unitDir, { recursive: true });
    mkdirSync(join(heldPlanFile(unitDir), ".."), { recursive: true });
    writeFileSync(heldPlanFile(unitDir), "x");
    const live = `postgres://orders:${encodeURIComponent(PWD)}@db.internal:5432/orders`;
    const show = { format_version: "1.2", resource_changes: [{ address: "aws_ssm_parameter.dsn", change: { actions: ["no-op"], importing: { id: "/orders/dsn" }, before: { name: "/orders/dsn", value: live }, after: { name: "/orders/dsn", value: live }, before_sensitive: { value: true }, after_sensitive: { value: true } } }, { address: "random_password.orders_db", change: { actions: ["create"], before: null, after: { length: 15 }, after_sensitive: { result: true } } }] };
    await run(h, "tfshow", {}, JSON.stringify(show));
    // On disk, the plan read holds the marks and the names, never the value.
    expect(allText(h.cache)).not.toContain(encodeURIComponent(PWD));
    expect(allText(h.cache)).toContain('"after_sensitive":{"value":true}');
    const site = (await h.get("/api/cold-start/value-site?root=net&address=random_password.orders_db&deployment=")) as { solved?: { address: string; argument: string; value: string } };
    expect(site.solved).toEqual({ address: "aws_ssm_parameter.dsn", argument: "value", value: PWD });
    expect(allText(h.cache)).not.toContain(encodeURIComponent(PWD));
  });

  it("solves nothing from a masked value: the mask is no password", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "net", "db.tf"), 'resource "random_password" "w" {\n  length = 15\n}\n\nresource "aws_ssm_parameter" "p" {\n  name  = "/w"\n  type  = "SecureString"\n  value = random_password.w.result\n}\n');
    const unitDir = unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net");
    mkdirSync(unitDir, { recursive: true });
    mkdirSync(join(heldPlanFile(unitDir), ".."), { recursive: true });
    writeFileSync(heldPlanFile(unitDir), "x");
    await run(h, "tfshow", {}, JSON.stringify({ format_version: "1.2", resource_changes: [{ address: "aws_ssm_parameter.p", change: { actions: ["no-op"], before: { value: "(sensitive value)" }, after: { value: "(sensitive value)" } } }] }));
    const site = (await h.get("/api/cold-start/value-site?root=net&address=random_password.w&deployment=")) as { solved?: unknown; sites: unknown[] };
    expect(site.sites).toHaveLength(1);
    expect(site.solved).toBeUndefined();
  });

  it("walks a fake recovery with a typed secret, a sensitive output, drift on a secret and a plan over 5 MiB, and finds none of them on disk", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "net", "vars.tf"), 'variable "db_password" {\n  type      = string\n  sensitive = true\n}\n');
    const unitDir = unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net");
    mkdirSync(join(engineHome(unitDir), "prepared"), { recursive: true });
    // D11: the deployment values, handed to the server as the shared form, and to a run.
    const typed = 'db_password = "S3CRET-typed"\nregion_name = "plain-typed"';
    const form = JSON.stringify({ choice: "stateless", deployments: { net: { asked: true, several: true, list: [{ name: "dev", vars: typed }] } } });
    expect((await h.post("/api/cold-start/guide", { shared: form })).status).toBe(200);
    // D20: a sensitive output, printed in clear by output -json.
    await run(h, "outputs", { vars: typed }, JSON.stringify({ api_key: { sensitive: true, type: "string", value: "S3CRET-output" }, name: { sensitive: false, type: "string", value: "plain-out" } }));
    // D22: drift on a secret attribute.
    mkdirSync(join(heldPlanFile(unitDir), ".."), { recursive: true });
    writeFileSync(heldPlanFile(unitDir), "x");
    const drift = { format_version: "1.2", resource_drift: [{ address: "aws_db_instance.main", change: { actions: ["update"], before: { password: "S3CRET-drift-old" }, after: { password: "S3CRET-drift" }, before_sensitive: { password: true }, after_sensitive: { password: true } } }], resource_changes: [] };
    await run(h, "tfshow", { vars: typed }, JSON.stringify(drift));
    // The next plan read takes the same file: what this one kept is read now.
    expect(allText(h.cache)).not.toContain("S3CRET-drift");
    // D21: a plan read over 5 MiB, cut before its end.
    const big = `{"format_version":"1.2","resource_changes":[{"address":"aws_db_instance.main","change":{"actions":["update"],"before":{"password":"S3CRET-big"},"after":{"password":"S3CRET-big"},"before_sensitive":{"password":true},"after_sensitive":{"password":true}}}],"padding":"${"x".repeat(6 * 1024 * 1024)}"}`;
    await run(h, "tfshow", { vars: typed }, big);
    const disk = allText(h.cache);
    const where = (secret: string) =>
      readdirSync(h.cache, { withFileTypes: true, recursive: true })
        .filter((e) => e.isFile() && readFileSync(join(e.parentPath, e.name), "utf8").includes(secret))
        .map((e) => join(e.parentPath, e.name).slice(h.cache.length));
    expect(Object.fromEntries(["S3CRET-typed", "S3CRET-output", "S3CRET-big"].map((x) => [x, where(x)]))).toEqual({ "S3CRET-typed": [], "S3CRET-output": [], "S3CRET-big": [] });
    expect(disk).not.toMatch(/S3CRET/);
    // What is not secret is kept: the run still has its plain values.
    expect(disk).toContain("plain-out");
    expect(disk).toContain("plain-typed");
    // What the page reads of the guide shows the secret's name with (secret) in place of its value.
    const shown = (await h.get("/api/cold-start/guide")) as { shared: { form: string } };
    expect(JSON.parse(shown.shared.form).deployments.net.list[0].vars).toBe('db_password = "(secret)"\nregion_name = "plain-typed"');
  });
});

describe("the report's facts: every named deployment, and a value kept out of state", () => {
  const setup = () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const put = (id: string, root: string, d: string, rec: object, out = "") => {
      const k = `${id}--${createHash("sha256").update(d ? `${root}#${d}` : root).digest("hex").slice(0, 16)}`;
      writeFileSync(join(dir, `${k}.json`), JSON.stringify(rec));
      writeFileSync(join(dir, `${k}.out`), out);
    };
    return { h, put };
  };

  it("D8: a deployment named in the guide and never matched is a unit that says so", async () => {
    const { h } = setup();
    writeFileSync(join(h.dir, "net", "dev.pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', ""].join("\n"));
    const form = JSON.stringify({ deployments: { net: { asked: true, several: true, list: [{ name: "dev" }, { name: "prod" }] } } });
    await h.post("/api/cold-start/guide", { shared: form });
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    const net = f.units.filter((u) => u.root === "net").map((u) => [u.deployment, u.matched, !!u.unmatched]);
    expect(net).toEqual([
      ["dev", 1, false],
      ["prod", 0, true],
    ]);
  });

  it("D9: a generated secret kept out of state is said as such, with no advice that it lives in the state", async () => {
    const { h, put } = setup();
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_ssm_parameter.s","id":"/s","from":"config"}', ""].join("\n"));
    put("imports", "net", "", { run: "imports", root: "net", state: "succeeded", startedAt: "2026-12-12T10:01:00.000Z", endedAt: "2026-12-12T10:01:05.000Z" }, JSON.stringify({ plan: { generated: [{ address: "random_password.p" }] }, recovered: [{ address: "random_password.p", secret: true, found_in: { address: "aws_ssm_parameter.s" } }] }));
    expect((await h.post("/api/cold-start/guide", { unit: "net", outOfState: { address: "random_password.p", out: true } })).status).toBe(200);
    const f = await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache });
    const net = f.units.find((u) => u.root === "net")!;
    expect(net.generated).toEqual([{ address: "random_password.p", course: "out", foundIn: "aws_ssm_parameter.s" }]);
    expect((f.advice ?? []).filter((a) => a.code === "secret-recovered")).toEqual([]);
  });

  it("D11: a typed value of a sensitive variable is stored and shown as (secret), and a run never takes that for a value", () => {
    const dir = project();
    writeFileSync(join(dir, "net", "vars.tf"), 'variable "db_password" {\n  sensitive = true\n}\n');
    const form = JSON.stringify({ deployments: { net: { several: true, list: [{ name: "dev", vars: 'db_password = "S3CRET"\nsize = "2"' }] } } });
    const kept = JSON.parse(dropTypedSecrets(form, dir)).deployments.net.list[0].vars;
    expect(kept).toBe('db_password = "(secret)"\nsize = "2"');
    // Taken back by the terminal, the shown line leaves the variable unset, so the run asks for it again.
    expect(splitTypedVars(kept, new Set(["db_password"]))).toEqual({ vars: 'size = "2"', secrets: {} });
    expect(splitTypedVars('db_password = "S3CRET"\nsize = "2"', new Set(["db_password"]))).toEqual({ vars: 'size = "2"', secrets: { db_password: "S3CRET" } });
  });
});

describe("Done after the cache lost the match's run records", () => {
  it("proves a folder by its own state and a clean plan when no imports run is on record", async () => {
    const h = harness();
    const dir = join(h.cache, "cold-start", layoutKey(h.dir));
    mkdirSync(dir, { recursive: true });
    const k = `tfplan--${createHash("sha256").update("net").digest("hex").slice(0, 16)}`;
    writeFileSync(join(dir, `${k}.json`), JSON.stringify({ run: "tfplan", root: "net", state: "succeeded", startedAt: "2026-12-12T10:05:00.000Z", endedAt: "2026-12-12T10:05:04.000Z" }));
    writeFileSync(join(dir, `${k}.out`), "No changes. Your infrastructure matches the configuration.\n");
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), ['{"pairs":"v1"}', '{"address":"aws_vpc.main","id":"vpc-1","from":"index:x"}', ""].join("\n"));
    const st = (n: number) => JSON.stringify({ version: 4, serial: 1, lineage: "l", resources: Array.from({ length: n }, (_, i) => ({ mode: "managed", type: "aws_vpc", name: `m${i}`, instances: [{}] })) });
    await h.post("/api/cold-start/guide", { unit: "net", target: "net/terraform.tfstate" });
    // No state yet: the plan alone proves nothing.
    expect((await readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache })).units.find((u) => u.root === "net")!.plan!.afterImport).toBe(false);
    writeFileSync(join(h.dir, "net", "terraform.tfstate"), st(1));
    const net = () => readColdStartFacts(h.dir, { BEHOLD_CACHE_DIR: h.cache }).then((f) => f.units.find((u) => u.root === "net")!);
    expect((await net()).plan!.afterImport).toBe(true);
    // Who ran the apply: the person, unless the command's answers record the wizard running it.
    expect((await net()).appliedBy).toBe("you");
    writeFileSync(join(dir, "_cli-answers.jsonl"), `${JSON.stringify({ at: "t", code: "apply.net", choice: "ran by the wizard at the person's keypress", how: "wizard" })}\n`);
    expect((await net()).appliedBy).toBe("behold");
  });
});

describe("which account the credentials are for", () => {
  const creds = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret", sessionToken: "tok" };
  const chain = (c: object) => async () => async () => c as never;
  const noAws = { PATH: "/nonexistent" };
  it("AWS_ACCOUNT_ID wins, then the credentials' own account, then STS", async () => {
    const caller = vi.fn(async () => "222222222222");
    expect(await identityWith(chain(creds), caller)({ ...noAws, AWS_ACCOUNT_ID: "111111111111" })).toEqual({ account: "111111111111", how: "AWS_ACCOUNT_ID says so" });
    expect(await identityWith(chain({ ...creds, accountId: "333333333333" }), caller)(noAws)).toEqual({ account: "333333333333", how: "the credentials say so" });
    expect(caller).not.toHaveBeenCalled();
    expect(await identityWith(chain(creds), caller)(noAws)).toEqual({ account: "222222222222", how: "STS GetCallerIdentity" });
    expect(caller).toHaveBeenCalledWith(creds, noAws);
  });
  it("says why when STS refuses and the aws tool is absent", async () => {
    const r = await identityWith(chain(creds), async () => { throw new Error("STS answered 403: The security token included in the request is invalid."); })(noAws);
    expect(r).toEqual({ why: "the credentials do not name their account, and STS did not say: STS answered 403: The security token included in the request is invalid." });
  });

});

describe("keeping a generated value where the cloud holds it", () => {
  it("shows the edit, writes it on the sha shown, keeps each old file, and records the edits", async () => {
    const h = harness();
    mkdirSync(join(h.dir, "kv"));
    const MAIN = 'terraform {\n  required_providers {\n    aws = { source = "hashicorp/aws", version = "6.63.0" }\n  }\n}\n\nresource "random_password" "db" {\n  length = 20\n}\n\nresource "aws_ssm_parameter" "p" {\n  name  = "/app/db"\n  type  = "SecureString"\n  value = random_password.db.result\n}\n';
    writeFileSync(join(h.dir, "kv", "main.tf"), MAIN);
    const shown = (await h.get("/api/cold-start/keep-value?root=kv&address=random_password.db")) as { sha: string; variables: string[]; ignores: unknown; edits: { file: string; created: boolean }[] };
    expect(shown.variables).toEqual(["kept_random_password_db_result"]);
    expect(shown.ignores).toEqual([{ address: "aws_ssm_parameter.p", arguments: ["value"] }]);
    expect(shown.edits.map((e) => [e.file, e.created])).toEqual([["kv/kept-values.tf", true], ["kv/main.tf", false]]);
    expect((await h.post("/api/cold-start/keep-value", { root: "kv", address: "random_password.db", sha: "0".repeat(64) })).status).toBe(409);
    expect((await h.post("/api/cold-start/keep-value", { root: "kv", address: "random_password.db", sha: shown.sha })).status).toBe(200);
    const main = readFileSync(join(h.dir, "kv", "main.tf"), "utf8");
    expect(main).toContain("value = var.kept_random_password_db_result");
    expect(main).toContain("ignore_changes = [value]");
    expect(main).toContain("# resource \"random_password\" \"db\" {");
    expect(readFileSync(join(h.dir, RECORD_DIR, "kv", "kept-value", "main.tf"), "utf8")).toBe(MAIN);
    const kept = JSON.parse(readFileSync(join(h.cache, "cold-start", layoutKey(h.dir), "_guide.json"), "utf8")) as { codeEdits?: Array<{ kind: string; address?: string; file: string; attributes?: string[] }> };
    expect(kept.codeEdits).toEqual([expect.objectContaining({ kind: "set_aside", address: "random_password.db", file: "kv/main.tf" }), expect.objectContaining({ kind: "ignore_changes", address: "aws_ssm_parameter.p", file: "kv/main.tf", attributes: ["value"] })]);
    // Written once: asked again, nothing reads it any more.
    expect(await h.get("/api/cold-start/keep-value?root=kv&address=random_password.db")).toEqual({ ok: true, none: "Nothing in kv reads random_password.db. Set it aside instead." });
  });
});

describe("folders prepared at once take turns at the plugin cache", () => {
  it("lets one init run per cache, in order, and another cache run alongside", async () => {
    const order: string[] = [];
    const a = await initTurn("/c");
    const b = initTurn("/c").then((r) => (order.push("b"), r));
    const c = initTurn("/c").then((r) => (order.push("c"), r));
    const other = await initTurn("/other");
    order.push("other");
    await tick();
    expect(order).toEqual(["other"]);
    a();
    (await b)();
    (await c)();
    other();
    expect(order).toEqual(["other", "b", "c"]);
  });

  it("waits for another behold process's init through the cache's lock file, and takes over a dead holder's", async () => {
    const cache = mkdtempSync(join(tmpdir(), "behold-initlock-"));
    const lock = join(cache, INIT_LOCK_FILE);
    // Another process on this host holds it: the parent of this test runs.
    writeFileSync(lock, JSON.stringify({ pid: process.ppid, host: hostname(), at: "x" }));
    let got = false;
    const turn = initFileLock(cache, 5).then((r) => ((got = true), r));
    await new Promise((r) => setTimeout(r, 40));
    expect(got).toBe(false);
    // Its init ends: the lock file goes, and this one takes it, under its own pid.
    writeFileSync(join(cache, "x"), "");
    renameSync(lock, join(cache, "x"));
    const release = await turn;
    expect(JSON.parse(readFileSync(lock, "utf8")).pid).toBe(process.pid);
    release();
    expect(existsSync(lock)).toBe(false);
    // A holder that no longer runs: taken over at once.
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    writeFileSync(lock, JSON.stringify({ pid: dead, host: hostname(), at: "x" }));
    const again = await initFileLock(cache, 5);
    expect(JSON.parse(readFileSync(lock, "utf8")).pid).toBe(process.pid);
    again();
    // A cache behold cannot write in is not locked.
    (await initFileLock(join(cache, "x", "no")))();
  });
});

describe("an update the plan shows live already", () => {
  it("names the effective_* attribute that reads back the new value, and nothing when it differs", () => {
    const rc = (eff: Record<string, string>) => ({
      address: "google_pubsub_topic.dead",
      type: "google_pubsub_topic",
      mode: "managed",
      change: {
        actions: ["update"],
        importing: { id: "projects/p/topics/dead" },
        before: { labels: {}, terraform_labels: {}, effective_labels: eff, name: "dead" },
        after: { labels: {}, terraform_labels: { demo: "cs1", "goog-terraform-provisioned": "true" }, effective_labels: eff, name: "dead" },
        after_unknown: {},
      },
    });
    const live = readPlanJson({ resource_changes: [rc({ demo: "cs1", "goog-terraform-provisioned": "true" })] })!;
    expect(live.updates[0]).toMatchObject({ address: "google_pubsub_topic.dead", attrs: ["terraform_labels"], liveEqual: { terraform_labels: "effective_labels" } });
    const differs = readPlanJson({ resource_changes: [rc({ demo: "old" })] })!;
    expect(differs.updates[0]!.liveEqual).toBeUndefined();
  });
});

describe("an import an EKS setting would replace, and what follows it", () => {
  it("names the one setting that forces the cluster's replace, and marks the OIDC provider's as a knock-on", () => {
    const r = readPlanJson({
      resource_changes: [
        {
          address: "aws_eks_cluster.main",
          type: "aws_eks_cluster",
          mode: "managed",
          change: {
            actions: ["delete", "create"],
            importing: { id: "demo" },
            replace_paths: [["access_config", 0, "bootstrap_cluster_creator_admin_permissions"]],
            before: { name: "demo", arn: "arn:1", endpoint: "https://x", access_config: [{ bootstrap_cluster_creator_admin_permissions: true }] },
            after: { name: "demo", access_config: [{ bootstrap_cluster_creator_admin_permissions: false }] },
            after_unknown: { arn: true, endpoint: true, id: true },
          },
        },
        {
          address: "aws_iam_openid_connect_provider.cluster",
          type: "aws_iam_openid_connect_provider",
          mode: "managed",
          change: { actions: ["delete", "create"], importing: { id: "arn:oidc" }, replace_paths: [["url"]], before: { url: "oidc.example/id/1", arn: "arn:oidc" }, after: {}, after_unknown: { url: true, arn: true } },
        },
      ],
    })!;
    expect(r.importReplaces).toEqual([
      { address: "aws_eks_cluster.main", type: "aws_eks_cluster", attrs: ["access_config"], generated: false, forced: true, forcingPaths: ['["access_config",0,"bootstrap_cluster_creator_admin_permissions"]'] },
      { address: "aws_iam_openid_connect_provider.cluster", type: "aws_iam_openid_connect_provider", attrs: ["url"], generated: false, knockOn: true, forced: true, forcingPaths: ['["url"]'] },
    ]);
  });
});

describe("the live resources no code claims, per listed scope", () => {
  it("counts each family's scope apart and names it", () => {
    const o = (node: string) => ({ type: "t", id: node.split("/").pop()!, name: "", tags: {}, node });
    const all = [o("aws/123456789012/us-east-2/AWS::SQS::Queue/a"), o("aws/123456789012/us-west-2/AWS::SQS::Queue/b"), o("kubernetes/qfl/default/apps/v1/Deployment/c"), o("bare")];
    expect(notInCodeByScope(all)).toEqual([
      { where: "AWS account 123456789012", count: 2 },
      { where: "the listing", count: 1 },
      { where: "Kubernetes cluster qfl", count: 1 },
    ]);
  });
});

describe("the bases of the count of resources with no code", () => {
  // The Cloudflare walk: 59 listed objects of the code's kinds, 30 matched, 9 the platform made, 20 with no code.
  it("counts the listing's objects of the matched kinds and those the platform made itself, per scope, so the three numbers add up", () => {
    const Z = "00000000000000000000000000000000";
    const d = mkdtempSync(join(tmpdir(), "behold-bases-"));
    const store = mkdtempSync(join(tmpdir(), "behold-store-"));
    writeFileSync(join(d, "main.tf"), 'terraform {}\nprovider "cloudflare" {}\nresource "cloudflare_dns_record" "a" {}\n');
    const n = (kind: string, id: string, made = "") => ({ id: `cloudflare/${Z}/zone/${encodeURIComponent(kind)}/${id}`, listedType: kind, ...(made ? { listedFacts: { platformMade: made } } : {}) });
    const nodes = [n("zones/dns_records", "r1"), n("zones/dns_records", "r2"), n("zones/dns_records", "r3", "the host of a custom domain"), n("zones/rulesets", "s1", "its kind is managed"), n("zones/rulesets", "s2"), n("zones", "z1")];
    mkdirSync(join(store, "index", `cloud/cloudflare/${Z}/x`), { recursive: true });
    writeFileSync(join(store, "index", `cloud/cloudflare/${Z}/x`, "v1.json"), JSON.stringify({ graph: { nodes } }));
    writeFileSync(join(d, "pairs.jsonl.report.json"), JSON.stringify({ index: { scope: `cloud/cloudflare/${Z}/x`, version: "v1.json" }, paired: [{ address: "cloudflare_dns_record.a", listed_type: "zones/dns_records", node: nodes[0]!.id }, { address: "cloudflare_ruleset.s", listed_type: "zones/rulesets", node: nodes[4]!.id }], unclaimed: [] }));
    const bases = listedBases(d, "", store);
    expect(bases.get(`cloudflare/${Z}`)).toEqual({ listed: 5, platform: 2, matched: 2 });
    const o = (id: string) => ({ type: "t", id, name: "", tags: {}, node: `cloudflare/${Z}/zone/zones%2Fdns_records/${id}` });
    expect(notInCodeByScope([o("r2")], bases)).toEqual([{ where: `Cloudflare account ${Z}`, count: 1, listed: 5, platform: 2 }]);
    // Bases that do not add up are left out: the count stands alone.
    expect(notInCodeByScope([o("r2")], new Map([[`cloudflare/${Z}`, { listed: 2, platform: 2 }]]))).toEqual([{ where: `Cloudflare account ${Z}`, count: 1 }]);
    // A listing that is not there gives no bases.
    expect(listedBases(d, "", mkdtempSync(join(tmpdir(), "behold-store-"))).size).toBe(0);
  });

  // The EKS walk: one folder's report is indexed to the account but carries the cluster's matches; the unclaimed objects hold kinds no match names.
  it("counts each scope against its own listing, over the kinds of the matches and of the unclaimed objects, and says no bases where the code's own would fall below its matches", () => {
    const A = "aws/123456789012";
    const C = "kubernetes/example-cluster";
    const d = mkdtempSync(join(tmpdir(), "behold-bases-"));
    const cache = mkdtempSync(join(tmpdir(), "behold-cache-"));
    const store = mkdtempSync(join(tmpdir(), "behold-store-"));
    writeFileSync(join(d, "main.tf"), 'terraform {}\nprovider "aws" {}\nresource "aws_iam_role" "r" {}\n');
    const node = (scope: string, kind: string, id: string) => ({ id: `${scope}/x/${encodeURIComponent(kind)}/${id}`, listedType: kind });
    const aws = [node(A, "AWS::IAM::Role", "mine"), node(A, "AWS::IAM::Role", "other"), node(A, "AWS::EC2::RouteTable", "rt-mine"), node(A, "AWS::EC2::RouteTable", "rt-other"), node(A, "AWS::SQS::Queue", "q")];
    const k8s = [node(C, "v1/ConfigMap", "app"), node(C, "v1/ConfigMap", "other"), node(C, "v1/Secret", "s")];
    for (const [scope, nodes] of [["cloud/aws/123456789012/a", aws], ["cloud/kubernetes/example-cluster/k", k8s]] as const) {
      mkdirSync(join(store, "index", scope), { recursive: true });
      writeFileSync(join(store, "index", scope, "v1.json"), JSON.stringify({ graph: { nodes } }));
    }
    const at = dirname(pairsReportAt(cache, "."));
    mkdirSync(at, { recursive: true });
    const paired = (n: { id: string; listedType: string }) => ({ address: "a.b", listed_type: n.listedType, node: n.id });
    const unclaimed = (n: { id: string; listedType: string }) => ({ node: n.id, listed_type: n.listedType, id: n.id, type: "t" });
    // The route table is matched by configuration: no listed object, so its kind comes from the unclaimed one.
    writeFileSync(pairsReportAt(cache, "."), JSON.stringify({ index: { scope: "cloud/aws/123456789012/a", version: "v1.json" }, paired: [paired(aws[0]!), { address: "aws_route_table.r" }, paired(k8s[0]!)], unclaimed: [unclaimed(aws[1]!), unclaimed(aws[3]!), unclaimed(k8s[1]!)] }));
    writeFileSync(join(at, "pairs.kubernetes-example-cluster.jsonl.report.json"), JSON.stringify({ index: { scope: "cloud/kubernetes/example-cluster/k", version: "v1.json" }, paired: [paired(k8s[0]!)], unclaimed: [unclaimed(k8s[1]!)] }));
    const bases = listedBases(d, cache, store);
    expect(bases.get(A)).toEqual({ listed: 4, platform: 0, matched: 1 });
    expect(bases.get(C)).toEqual({ listed: 2, platform: 0, matched: 1 });
    const o = (n: { id: string }) => ({ type: "t", id: n.id, name: "", tags: {}, node: n.id });
    expect(notInCodeByScope([o(aws[1]!), o(aws[3]!), o(k8s[1]!)], bases)).toEqual([
      { where: "AWS account 123456789012", count: 2, listed: 4, platform: 0 },
      { where: "Kubernetes cluster example-cluster", count: 1, listed: 2, platform: 0 },
    ]);
    // Bases whose code's own would hold fewer than its matches are left out.
    expect(notInCodeByScope([o(aws[1]!), o(aws[3]!)], new Map([[A, { listed: 3, platform: 0, matched: 2 }]]))).toEqual([{ where: "AWS account 123456789012", count: 2 }]);
  });
});

describe("whether a plan is of the inputs its folder holds now", () => {
  it("counts behold's own writes for this deployment, and never another deployment's imports", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-inputs-"));
    writeFileSync(join(d, "main.tf"), 'resource "aws_vpc" "main" {}\n');
    writeFileSync(join(d, "imports.prod.tf"), "import {}\n");
    const rec = { inputSha: planInputPrint(d, "prod") };
    expect(planStale(d, "prod", rec)).toBe(false);
    // Another deployment's imports: not an input of prod's plan.
    writeFileSync(join(d, "imports.stage.tf"), "import {}\n");
    writeFileSync(join(d, "imports-by-value.stage.tf"), "import {}\n");
    expect(planStale(d, "prod", rec)).toBe(false);
    // behold's by-value imports for prod: an input, so the plan is of other inputs now.
    writeFileSync(join(d, "imports-by-value.prod.tf"), "import {}\n");
    expect(planStale(d, "prod", rec)).toBe(true);
    // A folder with one deployment: its plain by-value file counts.
    const one = { inputSha: planInputPrint(d, "") };
    writeFileSync(join(d, "imports-by-value.tf"), "import {}\n");
    expect(planStale(d, "", one)).toBe(true);
    // A record without the hash falls back to the person's edits.
    expect(planStale(d, "prod", { codeSha: codePrint(d) })).toBe(false);
  });

  it("reads every local module the folder calls, transitively, the one outside the repository too; never a registry module", () => {
    const base = mkdtempSync(join(tmpdir(), "behold-inputs-mod-"));
    const repo = join(base, "repo");
    const d = join(repo, "orders");
    for (const x of [d, join(repo, "modules", "service"), join(base, "shared")]) mkdirSync(x, { recursive: true });
    writeFileSync(join(d, "main.tf"), 'module "api" {\n  source = "../modules/service"\n}\nmodule "reg" {\n  source  = "example/thing/aws"\n  version = "1.0.0"\n}\n# module "old" { source = "./gone" }\n');
    writeFileSync(join(repo, "modules", "service", "main.tf"), 'module "common" {\n  source = "../../../shared"\n}\n');
    writeFileSync(join(base, "shared", "main.tf"), "locals {}\n");
    expect(planInputFiles(d)).toEqual(["main.tf", join("..", "modules", "service", "main.tf"), join("..", "..", "shared", "main.tf")]);
    const plan = { inputSha: planInputPrint(d), codeSha: codePrint(d) };
    writeFileSync(join(repo, "modules", "service", "main.tf"), 'module "common" {\n  source = "../../../shared"\n}\n# wait_for_rollout = false\n');
    expect(planStale(d, "", plan)).toBe(true);
    expect(codePrint(d)).not.toBe(plan.codeSha);
    const again = { inputSha: planInputPrint(d) };
    writeFileSync(join(base, "shared", "main.tf"), "locals {\n  x = 1\n}\n");
    expect(planStale(d, "", again)).toBe(true);
  });
});

describe("answers held in memory as part of a plan's inputs", () => {
  const SECRET = "s3cr3t-VALUE-never-written-9f2c";
  const unkeyed = (v: string) => [createHash("sha256").update(v).digest("hex"), createHash("sha256").update(`TF_VAR_db_password\0${v}`).digest("hex"), createHash("md5").update(v).digest("hex")];
  const allFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : [join(dir, e.name)]));
  const plan = async (h: ReturnType<typeof harness>, n: number, secrets: Record<string, string>) => {
    const main = join(h.dir, "net", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
    writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n`);
    const res = await h.post("/api/cold-start/run", { run: "tfplan", root: "net", inputs: { secrets } });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(202);
    h.children[n]!.stdout.write("Plan: 1 to add, 0 to change, 0 to destroy.\n");
    h.children[n]!.emit("close", 0, null);
    await tick();
    await tick();
  };
  const planAt = async (h: ReturnType<typeof harness>) => ((await h.get("/api/cold-start/roots")) as { roots: { dir: string; planAt: string | null }[] }).roots.find((r) => r.dir === "net")!.planAt;

  it("covers what is handed to terraform: each TF_VAR_ and typed value, by name", () => {
    expect(answersHandedTo({ PATH: "/bin", TF_VAR_a: "1", TF_VAR_b: "2" }, "size = 2")).toEqual({ TF_VAR_a: "1", TF_VAR_b: "2", "typed:size": "2" });
  });

  it("gives a plan's answers as the runner hands them: a typed value of a sensitive variable as its TF_VAR_, and the same once split", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-answers-"));
    writeFileSync(join(d, "vars.tf"), 'variable "db_password" {\n  sensitive = true\n}\nvariable "size" {}\n');
    const { inputs } = parseInputs({ vars: `db_password = "${SECRET}"\nsize = 2`, secrets: { token: "t" } });
    const a = planAnswers({ PATH: "/bin", TF_VAR_region: "us-east-1" }, d, inputs);
    expect(a).toEqual({ TF_VAR_region: "us-east-1", TF_VAR_token: "t", TF_VAR_db_password: SECRET, "typed:size": "2" });
    const split = parseInputs({ vars: "size = 2", secrets: { token: "t", db_password: SECRET } }).inputs;
    expect(planAnswers({ PATH: "/bin", TF_VAR_region: "us-east-1" }, d, split)).toEqual(a);
  });

  it("reads its own plan as fresh in this process, whatever answers a later run of init is handed", async () => {
    const h = harness();
    await plan(h, 0, { db_password: SECRET });
    expect(await planAt(h)).not.toBeNull();
    // A run without the answers, as a status read or the page starts none with them: the plan stays.
    await h.post("/api/cold-start/run", { run: "tfinit", root: "net", inputs: {} });
    h.children[h.children.length - 1]!.emit("close", 0, null);
    await tick();
    expect(await planAt(h)).not.toBeNull();
    // Only a plan sets the answers a plan is checked against: init handed another answer leaves it as it was.
    const next = await h.post("/api/cold-start/run", { run: "tfinit", root: "net", inputs: { secrets: { db_password: `${SECRET}-changed` } } });
    expect(next.status, JSON.stringify(await next.clone().json())).toBe(202);
    expect(await planAt(h)).not.toBeNull();
    // The folder's own files still count.
    writeFileSync(join(h.dir, "net", "extra.tf"), "locals {}\n");
    expect(await planAt(h)).toBeNull();
  });

  it("holds the print and every file free of the answer and of its unkeyed hash", async () => {
    const h = harness();
    await plan(h, 0, { db_password: SECRET });
    const recs = JSON.stringify(await h.get("/api/cold-start/runs"));
    expect(recs).toContain("inputSha");
    expect(recs).not.toContain(SECRET);
    for (const u of unkeyed(SECRET)) expect(recs).not.toContain(u);
    for (const f of [...allFiles(h.cache), ...allFiles(h.dir)]) {
      const t = readFileSync(f, "utf8");
      expect(t, f).not.toContain(SECRET);
      for (const u of unkeyed(SECRET)) expect(t, f).not.toContain(u);
    }
  });

  it("gives a print that answers took part in to this process only: a later process reads the plan as stale", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-answers-"));
    writeFileSync(join(d, "main.tf"), 'resource "aws_vpc" "main" {}\n');
    const a = { TF_VAR_db_password: SECRET };
    const sha = planInputPrint(d, "", a);
    expect(sha).not.toBe(planInputPrint(d, ""));
    expect(planStale(d, "", { inputSha: sha }, new Set(), a)).toBe(false);
    expect(planStale(d, "", { inputSha: sha }, new Set(), { TF_VAR_db_password: "other" })).toBe(true);
    // A restarted process has a key of its own and holds no answers yet: the plan is planned again.
    expect(planStale(d, "", { inputSha: sha })).toBe(true);
    // A plan that no answer took part in is unchanged by that.
    expect(planStale(d, "", { inputSha: planInputPrint(d, "") })).toBe(false);
  });
});

describe("whether a person edited a folder's code since a plan", () => {
  it("compares the person's files by content: behold's own imports files, for any deployment, and a touch never count", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-edited-"));
    writeFileSync(join(d, "main.tf"), 'resource "aws_vpc" "main" {}\n');
    writeFileSync(join(d, "prod.tfvars"), 'env = "prod"\n');
    writeFileSync(join(d, "imports.prod.tf"), "import {}\n");
    const print = codePrint(d);
    const at = new Date(Date.now() - 60_000).toISOString();
    // behold writes the other deployment's imports file, and its own value imports: not an edit.
    writeFileSync(join(d, "imports.stage.tf"), "import {}\n");
    writeFileSync(join(d, "imports-by-value.stage.tf"), "import {}\n");
    expect(codeEditedAfter(d, at, print)).toBe(false);
    // A touch, or a checkout of the same bytes: not an edit.
    const later = new Date(Date.now() + 5000);
    utimesSync(join(d, "main.tf"), later, later);
    expect(codeEditedAfter(d, at, print)).toBe(false);
    // A file behold's ledger says it created: not an edit.
    writeFileSync(join(d, "terraform.tfvars"), 'env = "prod"\n');
    expect(codeEditedAfter(d, at, print, new Set(["terraform.tfvars"]))).toBe(false);
    // The person's change of the code: an edit.
    writeFileSync(join(d, "main.tf"), 'resource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n}\n');
    expect(codeEditedAfter(d, at, print, new Set(["terraform.tfvars"]))).toBe(true);
    // A plan from before hashes were kept: the person files' times, behold's files left out.
    expect(codeEditedAfter(d, at)).toBe(true);
  });
});

describe("saved plans are held outside the cache", () => {
  it("holds them in a 0700 folder of this process, drops one once applied, drops all at the end, and removes those an earlier behold left in the cache", () => {
    const cache = mkdtempSync(join(tmpdir(), "behold-cs-held-"));
    const unit = unitCacheDir(join(cache, "cold-start", "p"), "net");
    const f = heldPlanFile(unit);
    expect(f.startsWith(cache)).toBe(false);
    expect(f.startsWith(heldPlansDir())).toBe(true);
    expect(statSync(heldPlansDir()).mode & 0o777).toBe(0o700);
    expect(heldPlanFile(unit)).toBe(f);
    expect(heldPlanFile(unitCacheDir(join(cache, "cold-start", "p"), "app"))).not.toBe(f);
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, "plan");
    // A file outside the folder is never removed by it.
    const outside = join(cache, "keep.tfplan");
    writeFileSync(outside, "x");
    dropHeldPlan(outside);
    expect(existsSync(outside)).toBe(true);
    dropHeldPlan(f);
    expect(existsSync(f)).toBe(false);
    writeFileSync(f, "plan");
    const root = heldPlansDir();
    dropHeldPlans();
    expect(existsSync(root)).toBe(false);
    // An earlier behold's plan in the cache goes; the unit's other files stay.
    mkdirSync(unit, { recursive: true });
    writeFileSync(join(unit, "plan.tfplan"), "old plan");
    writeFileSync(join(unit, "typed.tfvars.json"), "{}");
    expect(dropCachedPlans(join(cache, "cold-start", "p"))).toBe(1);
    expect(existsSync(join(unit, "plan.tfplan"))).toBe(false);
    expect(existsSync(join(unit, "typed.tfvars.json"))).toBe(true);
  });

  it("a plan that says no changes goes once it is read, and a new plan of the folder drops the one it supersedes before it runs", async () => {
    const PLANT = "pw-0000-planted-in-plan";
    const h = harness();
    const main = join(h.dir, "net", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
    writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n`);
    const plan = heldPlanFile(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net"));
    // terraform's -out: the plan archive, with the run's variable values in clear.
    const wrote = () => {
      mkdirSync(join(plan, ".."), { recursive: true });
      writeFileSync(plan, `variables db_password=${PLANT}`);
    };
    const held = () => readdirSync(tmpdir()).filter((n) => n.startsWith(`behold-plans-${process.pid}-`)).flatMap((n) => findSecrets(join(tmpdir(), n), [PLANT]).map((x) => x.file));
    // An earlier plan of the folder: a new plan drops it before it runs, so a plan that stops leaves none.
    wrote();
    expect((await h.post("/api/cold-start/run", { run: "tfplan", root: "net" })).status).toBe(202);
    expect(existsSync(plan)).toBe(false);
    wrote();
    h.children[0]!.stdout.write("Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
    h.children[0]!.emit("close", 0, null);
    await tick();
    await tick();
    // Its read: the plan stays, for the apply the person is offered.
    expect(h.calls[1]!.args).toContain("show");
    h.children[1]!.stdout.write(JSON.stringify({ format_version: "1.2", resource_changes: [] }));
    h.children[1]!.emit("close", 0, null);
    await tick();
    expect(held()).toEqual([plan]);
    // After the apply: the plan that says no changes, and its read. Then no plan holds the value.
    expect((await h.post("/api/cold-start/run", { run: "tfplan", root: "net" })).status).toBe(202);
    wrote();
    h.children[2]!.stdout.write("No changes. Your infrastructure matches the configuration.\n");
    h.children[2]!.emit("close", 0, null);
    await tick();
    await tick();
    expect(h.calls[3]!.args).toContain("show");
    expect(existsSync(plan)).toBe(true);
    h.children[3]!.stdout.write(JSON.stringify({ format_version: "1.2", resource_changes: [] }));
    h.children[3]!.emit("close", 0, null);
    await tick();
    expect(existsSync(plan)).toBe(false);
    expect(held()).toEqual([]);
    expect(findSecrets(h.cache, [PLANT])).toEqual([]);
  });

  it("a plan whose only change is the provider's every-run update goes once it is read and classified; a plan with a writing update stays for its apply", async () => {
    const PLANT = "pw-0000-planted-every-run";
    const h = harness();
    const main = join(h.dir, "net", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
    writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n`);
    const plan = heldPlanFile(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net"));
    const held = () => readdirSync(tmpdir()).filter((n) => n.startsWith(`behold-plans-${process.pid}-`)).flatMap((n) => findSecrets(join(tmpdir(), n), [PLANT]).map((x) => x.file));
    // The check after an apply: terraform's -out writes the archive, the variable's value in clear, and its read shows the value as sensitive.
    const planAndRead = async (k: number) => {
      expect((await h.post("/api/cold-start/run", { run: "tfplan", root: "net" })).status).toBe(202);
      mkdirSync(join(plan, ".."), { recursive: true });
      writeFileSync(plan, `variables db_password=${PLANT}`);
      h.children[k]!.stdout.write("  # aws_vpc.main will be updated in-place\nPlan: 0 to add, 1 to change, 0 to destroy.\n");
      h.children[k]!.emit("close", 0, null);
      await tick();
      await tick();
      expect(h.calls[k + 1]!.args).toContain("show");
      h.children[k + 1]!.stdout.write(JSON.stringify({ format_version: "1.2", variables: { db_password: { value: PLANT } }, configuration: { root_module: { variables: { db_password: { sensitive: true } } } }, resource_changes: [{ address: "aws_vpc.main", mode: "managed", type: "aws_vpc", change: { actions: ["update"], before: { password: PLANT, version: 1 }, after: { password: PLANT }, after_unknown: { version: true }, before_sensitive: { password: true }, after_sensitive: { password: true } } }] }));
      h.children[k + 1]!.emit("close", 0, null);
      await tick();
      await tick();
      // Read: the saved plan is still there, for the classification.
      expect(held()).toEqual([plan]);
    };
    const classify = async (k: number, doc: Record<string, unknown>) => {
      const answer = h.post("/api/cold-start/classify-plan", { root: "net", inputs: {} });
      await tick();
      await tick();
      expect(h.calls[k]!.args.slice(1)).toEqual(["live-import", "-classify-plan=-"]);
      h.children[k]!.stdout.write(JSON.stringify({ format: "live-import-classify/v1", plan_file: "-", plan: doc }));
      h.children[k]!.emit("close", 0, null);
      expect((await answer).status).toBe(200);
    };
    await planAndRead(0);
    await classify(2, { ran: true, update: 1, quiet_updates: [], writing_updates: [], computed_unknown_updates: [{ address: "aws_vpc.main", attributes: ["version"] }] });
    expect(existsSync(plan)).toBe(false);
    expect(held()).toEqual([]);
    // The same plan with an update that writes: offered for an apply, so its file stays.
    await planAndRead(3);
    await classify(5, { ran: true, update: 1, quiet_updates: [], writing_updates: [{ address: "aws_vpc.main", attributes: ["password"] }] });
    expect(held()).toEqual([plan]);
    // The kept reads (the plan's JSON and its classification) hold no value.
    expect(findSecrets(h.cache, [PLANT])).toEqual([]);
  });

  // The end of a recovery is one plan fact (planFact none or every-run): a final plan of the provider's every-run update alone ends it as a plan of no changes does.
  describe("a final plan of only the provider's every-run update ends the recovery", () => {
    const setUp = async () => {
      const h = harness();
      const main = join(h.dir, "net", "main.tf");
      writeFileSync(main, readFileSync(main, "utf8").replace(/\n\s*cloud\s*\{[\s\S]*?\n  \}\n/, "\n"));
      writeFileSync(join(h.dir, "net", "imports.tf"), `${IMPORTS_HEADER} from pairs.jsonl.\nimport {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n`);
      expect((await h.post("/api/cold-start/value-import", { root: "net", address: "random_password.web" })).status).toBe(200);
      const plan = heldPlanFile(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net"));
      // Each plan: terraform's text, then the read behold starts once it ends.
      const planAndRead = async (k: number, text: string) => {
        expect((await h.post("/api/cold-start/run", { run: "tfplan", root: "net" })).status).toBe(202);
        mkdirSync(join(plan, ".."), { recursive: true });
        writeFileSync(plan, "plan");
        h.children[k]!.stdout.write(text);
        h.children[k]!.emit("close", 0, null);
        await tick();
        await tick();
        expect(h.calls[k + 1]!.args).toContain("show");
        h.children[k + 1]!.stdout.write(JSON.stringify({ format_version: "1.2", resource_changes: [{ address: "aws_vpc.main", mode: "managed", type: "aws_vpc", change: { actions: ["update"], before: { version: 1 }, after: {}, after_unknown: { version: true } } }] }));
        h.children[k + 1]!.emit("close", 0, null);
        await tick();
        await tick();
      };
      const classify = async (k: number, doc: Record<string, unknown>) => {
        const answer = h.post("/api/cold-start/classify-plan", { root: "net", inputs: {} });
        await tick();
        await tick();
        h.children[k]!.stdout.write(JSON.stringify({ format: "live-import-classify/v1", plan_file: "-", plan: doc }));
        h.children[k]!.emit("close", 0, null);
        expect((await answer).status).toBe(200);
      };
      // The import plan the person applies.
      await planAndRead(0, "Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
      // The plan after the apply: one change in place.
      await planAndRead(2, "  # aws_vpc.main will be updated in-place\nPlan: 0 to add, 1 to change, 0 to destroy.\n");
      const guide = async () => (await h.get("/api/cold-start/guide")) as { planned?: Record<string, { import: number; change: number }>; applied?: Record<string, { import: number; change: number }> };
      const written = async () => ((await h.get("/api/cold-start/roots")) as { written: { file: string; how: string }[] }).written;
      return { h, classify, guide, written };
    };

    it("keeps the imports copy, retires the by-value blocks and records the applied plan once the engine reads the update as every-run", async () => {
      const { h, classify, guide, written } = await setUp();
      // Before the classification: nothing of the end yet.
      expect(existsSync(join(h.dir, RECORD_DIR, "net", "imports.tf"))).toBe(false);
      expect((await guide()).applied).toBeUndefined();
      await classify(4, { ran: true, update: 1, quiet_updates: [], writing_updates: [], computed_unknown_updates: [{ address: "aws_vpc.main", attributes: ["version"] }] });
      expect(existsSync(join(h.dir, RECORD_DIR, "net", "imports.tf"))).toBe(true);
      expect(existsSync(join(h.dir, "net", "imports-by-value.tf"))).toBe(false);
      expect(existsSync(join(h.dir, RECORD_DIR, "net", "imports-by-value.tf"))).toBe(true);
      // The apply the person ran is the import plan; the every-run plan is no plan of theirs.
      const g = await guide();
      expect(g.applied?.net).toMatchObject({ import: 1, change: 0 });
      expect(g.planned?.net).toMatchObject({ import: 1, change: 0 });
      expect(await written()).toContainEqual(expect.objectContaining({ file: `${RECORD_DIR}/net/imports.tf`, how: "created" }));
      // The plan record's prints follow behold's own clean-up: the plan is still of the folder as it is.
      const facts = (await h.get("/api/cold-start/facts")) as { units: { root: string; plan?: { everyRun?: string[] }; applied?: unknown }[] };
      const net = facts.units.find((u) => u.root === "net")!;
      expect(net.plan?.everyRun).toEqual(["aws_vpc.main"]);
      expect(net.applied).toMatchObject({ import: 1 });
    });

    it("a change in place that writes is the plan to apply: none of the end's actions, and it is the planned one", async () => {
      const { h, classify, guide } = await setUp();
      await classify(4, { ran: true, update: 1, quiet_updates: [], writing_updates: [{ address: "aws_vpc.main", attributes: ["cidr_block"] }] });
      expect(existsSync(join(h.dir, RECORD_DIR, "net", "imports.tf"))).toBe(false);
      expect(existsSync(join(h.dir, "net", "imports-by-value.tf"))).toBe(true);
      const g = await guide();
      expect(g.applied).toBeUndefined();
      expect(g.planned?.net).toMatchObject({ import: 0, change: 1 });
    });
  });

  it("removes a plan folder whose process is gone when it makes its own", () => {
    dropHeldPlans();
    const left = mkdtempSync(join(tmpdir(), "behold-plans-999999-"));
    writeFileSync(join(left, "plan.tfplan"), "plan");
    heldPlansDir();
    expect(existsSync(left)).toBe(false);
  });
});

// The Cloudflare walk: keep marked on a writing update ignores a plain argument the state holds a value for. It is kept by the ignore, never listed as kept live, not in state.
describe("keptLiveNotHeld: arguments kept live that the state holds no value for", () => {
  const APP = "cloudflare_zero_trust_access_application.portal";
  const TUNNEL = "cloudflare_zero_trust_tunnel_cloudflared.origin";
  it("lists a secret ignore and a null the state read gave, never a plain ignore the state holds", () => {
    const edits = [
      { kind: "ignore_changes", address: APP, attributes: ["policies"] },
      { kind: "ignore_changes", address: TUNNEL, attributes: ["tunnel_secret"], secret: true },
    ];
    expect(keptLiveNotHeld(edits, [], new Set())).toEqual([`${TUNNEL}.tunnel_secret`]);
    expect(keptLiveNotHeld(edits, [], new Set([`${APP}.policies`]))).toEqual([`${APP}.policies`, `${TUNNEL}.tunnel_secret`]);
  });
});
