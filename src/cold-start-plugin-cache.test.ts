// One provider plugin cache for every engine and terraform run. Every child
// process here is a fake; nothing runs a tool or reads a cloud.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { coldStartRunner, mountColdStartRuns, pluginCacheDir, unitEnv, type ResolveTool, type RunInputs, type SpawnRun } from "./cold-start-run.ts";

const V: RunInputs = { account: "", regions: [], bucket: "", bucketRegion: "", estate: "", log: "", stateWhere: "", stateBucket: "", statePrefix: "", stateRegion: "", deployment: "", varFile: "", vars: "", stateLayout: "", secrets: {} };

describe("the shared provider plugin cache", () => {
  it("goes to every engine and terraform run, and to no other tool", () => {
    expect(unitEnv("engine", {}, "/c/u", V, "/cache/plugin-cache")).toMatchObject({ TF_PLUGIN_CACHE_DIR: "/cache/plugin-cache", CHOUDOUFU_DATA_HOME: "/c/u/engine-home" });
    expect(unitEnv("terraform", {}, "/c/u", V, "/cache/plugin-cache")).toEqual({ TF_PLUGIN_CACHE_DIR: "/cache/plugin-cache" });
    expect(unitEnv("behold", {}, "/c/u", V, "/cache/plugin-cache")).toEqual({});
    expect(unitEnv("chant", {}, "/c/u", V, "/cache/plugin-cache")).toEqual({});
  });

  it("keeps a TF_PLUGIN_CACHE_DIR the person set", () => {
    expect(unitEnv("engine", { TF_PLUGIN_CACHE_DIR: "/mine" }, "/c/u", V, "/cache/plugin-cache").TF_PLUGIN_CACHE_DIR).toBe("/mine");
    expect(pluginCacheDir("/cache", { TF_PLUGIN_CACHE_DIR: "/mine" })).toBe("/mine");
    expect(pluginCacheDir("/cache", {})).toBe("/cache/plugin-cache");
  });

  it("is one directory under behold's cache, made before the first run, the same for every folder", async () => {
    const cache = mkdtempSync(join(tmpdir(), "behold-pc-cache-"));
    const dir = mkdtempSync(join(tmpdir(), "behold-pc-proj-"));
    for (const r of ["net", "app"]) {
      mkdirSync(join(dir, r), { recursive: true });
      writeFileSync(join(dir, r, "main.tf"), `provider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n`);
    }
    mkdirSync(join(cache, "data", "behold", "index"), { recursive: true });
    const envs: NodeJS.ProcessEnv[] = [];
    const children: (EventEmitter & { pid: number; stdout: PassThrough; stderr: PassThrough })[] = [];
    const spawn: SpawnRun = (_cmd, _args, opts) => {
      envs.push(opts.env);
      const c = Object.assign(new EventEmitter(), { pid: 0, stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
      children.push(c);
      return c as unknown as ReturnType<SpawnRun>;
    };
    const resolve: ResolveTool = (tool) => (tool === "behold" ? { cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" } : { cmd: "/usr/local/bin/choudoufu", pre: [], from: "/usr/local/bin/choudoufu" });
    const deps = { projectDir: () => dir, env: { PATH: "", XDG_DATA_HOME: join(cache, "data") }, resolve, identity: async () => ({ account: "123456789012", how: "test" }), spawn, cacheRoot: () => cache };
    const runner = coldStartRunner(deps);
    const app = new Hono();
    mountColdStartRuns(app, runner, deps);
    const post = (body: unknown) => app.request("/api/cold-start/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ run: "pair", root: "net", inputs: {} })).status).toBe(202);
    expect((await post({ run: "pair", root: "app", inputs: {} })).status).toBe(202);
    const want = join(cache, "plugin-cache");
    expect(existsSync(want)).toBe(true);
    // The folders' engine inits take turns at the cache (initTurn): app's starts once net's has closed.
    expect(envs).toHaveLength(1);
    for (let i = 0; i < 50 && new Set(envs.map((e) => e.CHOUDOUFU_DATA_HOME)).size < 2; i++) {
      for (const c of children.splice(0)) c.emit("close", 0, null);
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(new Set(envs.map((e) => e.TF_PLUGIN_CACHE_DIR))).toEqual(new Set([want]));
    // Each folder keeps its own data home: only the providers are shared.
    expect(new Set(envs.map((e) => e.CHOUDOUFU_DATA_HOME)).size).toBe(2);
    for (const c of children) c.emit("close", 0, null);
  });
});
