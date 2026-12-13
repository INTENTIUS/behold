// Two processes on one cache: `behold cold-start` in a terminal drives, a behold serve shows.
// Each "process" is a runner with its own owner token over the same cache directory.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { TERMINAL_DRIVES, coldStartRunner, mountColdStartRuns, ownerLive, readGuideKept, type ResolveTool, type RunnerDeps, type SpawnRun } from "./cold-start-run.ts";
import { layoutKey } from "./layout.ts";

const resolveOk: ResolveTool = (tool) => (tool === "behold" ? { cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" } : { cmd: "/usr/local/bin/choudoufu", pre: [], from: "/usr/local/bin/choudoufu" });

function fakeChild() {
  const ee = new EventEmitter() as EventEmitter & { pid: number; stdout: PassThrough; stderr: PassThrough; kill: (s?: string) => boolean };
  ee.pid = 0;
  ee.stdout = new PassThrough();
  ee.stderr = new PassThrough();
  ee.kill = () => {
    throw new Error("a run was stopped");
  };
  return ee;
}

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-cs-procs-"));
  for (const r of ["net", "app"]) {
    mkdirSync(join(dir, r), { recursive: true });
    writeFileSync(join(dir, r, "main.tf"), `provider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n`);
  }
  return dir;
}

/** One process: a runner and its app over the shared cache. */
function proc(dir: string, cache: string, over: Partial<RunnerDeps> = {}) {
  const children: ReturnType<typeof fakeChild>[] = [];
  const spawn: SpawnRun = () => {
    const c = fakeChild();
    children.push(c);
    return c as unknown as ReturnType<SpawnRun>;
  };
  const deps: RunnerDeps = { projectDir: () => dir, env: { PATH: "", XDG_DATA_HOME: join(cache, "data") }, resolve: resolveOk, identity: async () => ({ account: "123456789012", how: "test" }), spawn, cacheRoot: () => cache, ...over };
  const runner = coldStartRunner(deps);
  const app = new Hono();
  mountColdStartRuns(app, runner, deps);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const get = async (path: string) => (await app.request(path)).json() as Promise<Record<string, unknown>>;
  return { runner, app, post, get, children };
}

const tick = () => new Promise((r) => setImmediate(r));
type Runs = { runs: Record<string, { state: string; elsewhere?: string; owner?: { by: string } }>; actives: string[] };

async function terminalWithRun() {
  const dir = project();
  const cache = mkdtempSync(join(tmpdir(), "behold-cs-procs-cache-"));
  const term = proc(dir, cache, { who: "terminal" });
  expect((await term.post("/api/cold-start/estate-file", { root: "net", inputs: { estate: "acme-net", bucket: "acme-records", bucketRegion: "us-east-1" } })).status).toBe(200);
  expect((await term.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} })).status).toBe(202);
  return { dir, cache, term, runFile: join(cache, "cold-start", layoutKey(dir)) };
}

const onDisk = (runDir: string) => readdirSync(runDir).filter((n) => n.startsWith("check--") && n.endsWith(".json")).map((n) => JSON.parse(readFileSync(join(runDir, n), "utf8")) as { state: string; owner?: { by: string } })[0]!;

describe("the terminal drives, behold shows (D1)", () => {
  it("a serve reading the terminal's run shows it running in the terminal and leaves it be", async () => {
    const { dir, cache, term, runFile } = await terminalWithRun();
    const serve = proc(dir, cache, { who: "behold" });
    // The page refreshes on focus: read the runs twice.
    for (let i = 0; i < 2; i++) {
      const r = (await serve.get("/api/cold-start/runs")) as Runs;
      expect(r.runs["check@net"]).toMatchObject({ state: "running", elsewhere: "terminal", owner: { by: "terminal" } });
      expect(r.actives).toContain("check@net");
    }
    expect(onDisk(runFile).state).toBe("running");
    // The terminal's run ends as its own.
    term.children[0]!.emit("close", 0, null);
    await tick();
    expect(((await serve.get("/api/cold-start/runs")) as Runs).runs["check@net"]!.state).toBe("succeeded");
  });

  it("a serve refuses every Cold Start write with 405", async () => {
    const { dir, cache } = await terminalWithRun();
    const serve = proc(dir, cache, { who: "behold" });
    for (const [path, body] of [
      ["/api/cold-start/run", { run: "check", root: "net", inputs: {} }],
      ["/api/cold-start/cancel", { run: "check", root: "net" }],
      ["/api/cold-start/guide", { ending: "state" }],
      ["/api/cold-start/pair-line", { root: "net", line: '{"address":"aws_vpc.main","id":"vpc-1"}' }],
    ] as const) {
      const res = await serve.post(path, body);
      expect(res.status).toBe(405);
      expect(((await res.json()) as { error: string }).error).toBe(TERMINAL_DRIVES);
    }
    expect(serve.children).toHaveLength(0);
    expect(existsSync(join(dir, "net", "pairs.jsonl"))).toBe(false);
  });

  it("a serve leaves a run whose owner is gone as it is: only a command reaps it", async () => {
    const { dir, cache, runFile } = await terminalWithRun();
    const serve = proc(dir, cache, { who: "behold", alive: () => false });
    expect(((await serve.get("/api/cold-start/runs")) as Runs).runs["check@net"]!.state).toBe("running");
    expect(onDisk(runFile).state).toBe("running");
    const next = proc(dir, cache, { who: "terminal", alive: () => false });
    expect(((await next.get("/api/cold-start/runs")) as Runs).runs["check@net"]!.state).toBe("interrupted");
    expect(onDisk(runFile).state).toBe("interrupted");
  });

  it("a second command waits for the first one's run of the same unit, and never stops it", async () => {
    const { dir, cache, runFile } = await terminalWithRun();
    const second = proc(dir, cache, { who: "terminal" });
    expect(((await second.get("/api/cold-start/runs")) as Runs).runs["check@net"]).toMatchObject({ state: "running", elsewhere: "terminal" });
    const res = await second.post("/api/cold-start/run", { run: "check", root: "net", inputs: {} });
    expect(res.status).toBe(422);
    const busy = ((await res.json()) as { check: { checks: { key: string; text: string }[] } }).check.checks.find((c) => c.key === "busy");
    expect(busy?.text).toBe("Another run is going now (check@net, running in the terminal).");
    expect(second.children).toHaveLength(0);
    expect(onDisk(runFile).state).toBe("running");
  });

  it("an owner is live on this host while its process is there, and elsewhere while its stamp is fresh", () => {
    const at = Date.parse("2026-12-12T10:00:00Z");
    const r = { startedAt: "2026-12-12T09:00:00Z", beat: "2026-12-12T09:59:30Z", owner: { pid: 42, token: "t", host: "h", by: "terminal" as const } };
    expect(ownerLive(r, at, "h", () => true)).toBe(true);
    expect(ownerLive(r, at, "h", () => false)).toBe(false);
    expect(ownerLive(r, at, "other", () => false)).toBe(true);
    expect(ownerLive({ ...r, beat: "2026-12-12T09:50:00Z" }, at, "other", () => true)).toBe(false);
    expect(ownerLive({ startedAt: r.startedAt }, at, "h", () => true)).toBe(false);
  });
});

describe("the guide record has one writer (D2)", () => {
  it("is written whole, one version higher each time, and a serve cannot write it", async () => {
    const dir = project();
    const cache = mkdtempSync(join(tmpdir(), "behold-cs-procs-cache-"));
    const term = proc(dir, cache, { who: "terminal" });
    const serve = proc(dir, cache, { who: "behold" });
    expect((await term.post("/api/cold-start/guide", { ending: "state" })).status).toBe(200);
    expect((await term.post("/api/cold-start/guide", { unit: "net", target: "net/terraform.tfstate" })).status).toBe(200);
    expect((await serve.post("/api/cold-start/guide", { ending: "stateless" })).status).toBe(405);
    const runDir = join(cache, "cold-start", layoutKey(dir));
    expect(readGuideKept(join(runDir, "_guide.json"))).toMatchObject({ ending: "state", version: 2, targets: { net: "net/terraform.tfstate" } });
    expect(await serve.get("/api/cold-start/guide")).toMatchObject({ ending: "state", version: 2 });
    // No temp file or lock is left beside it.
    expect(readdirSync(runDir).filter((n) => n.startsWith("_guide"))).toEqual(["_guide.json"]);
  });
});

describe("a hand match given again (D12)", () => {
  it("takes the same line again, so the folder is matched again; a different id is still refused", async () => {
    const dir = project();
    const cache = mkdtempSync(join(tmpdir(), "behold-cs-procs-cache-"));
    const first = proc(dir, cache, { who: "terminal" });
    const line = '{"address":"aws_vpc.main","id":"vpc-0abc"}';
    expect((await first.post("/api/cold-start/pair-line", { root: "net", line })).status).toBe(200);
    // Stopped here, before the folder was matched again. The next command asks the same question and gets the same answer.
    const next = proc(dir, cache, { who: "terminal" });
    expect((await next.post("/api/cold-start/pair-line", { root: "net", line })).status).toBe(200);
    expect(readFileSync(join(dir, "net", "pairs.jsonl"), "utf8").match(/aws_vpc\.main/g)).toHaveLength(1);
    expect((await next.post("/api/cold-start/pair-line", { root: "net", line: '{"address":"aws_vpc.main","id":"vpc-9"}' })).status).toBe(409);
  });
});
