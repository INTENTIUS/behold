// behold#1308: GET /api/policy/check, on a terragucci repo, with a fake chant that prints a verdict.
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./server.ts";
import { Broadcaster } from "./events.ts";
import { FrameBuffer } from "./frames.ts";
import { OpRunner } from "./op-runner.ts";

const FIXTURE = join(import.meta.dirname, "__fixtures__", "plan-policy");
const SECRET = "hunter2-s3cr3t";

const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
afterEach(() => {
  delete process.env.BEHOLD_CHANT_BIN;
});

/** A terragucci repo holding the fixture plan and policy. */
function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-policy-route-"));
  made.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  mkdirSync(join(dir, ".git"));
  writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(dir, "terragucci.yml"), "binary: tofu\n");
  return dir;
}

/** A fake chant 0.124.129 that answers `plan policy` with a verdict quoting the secret, after reading the plan on stdin. */
function fakeChant(script?: string): string {
  const root = mkdtempSync(join(tmpdir(), "behold-policy-route-chant-"));
  made.push(root);
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@intentius/chant", version: "0.124.129" }));
  const verdict = JSON.stringify({ denials: [{ rule: "no-plain-password", resource: "local_sensitive_file.db", message: `local_sensitive_file.db writes password=${SECRET}` }], warnings: [] });
  writeFileSync(join(root, "chant.js"), script ?? `let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{if(!s.includes("format_version"))process.exit(5);process.stdout.write(${JSON.stringify(verdict)});});`);
  return join(root, "chant.js");
}

function tree(dir: string): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p.slice(dir.length)] = statSync(p).mtimeMs + readFileSync(p).length;
    }
  };
  walk(dir);
  return out;
}

function app(projectDir: string) {
  const broadcaster = new Broadcaster();
  return createApp({ projectDir, port: 0 }, broadcaster, new FrameBuffer(), new OpRunner({ projectDir, broadcaster, onDone: () => {} }));
}

describe("GET /api/policy/check (behold#1308)", () => {
  it("answers on a terragucci repo with a view whose message has the secret replaced, and writes no file", async () => {
    const dir = repo();
    process.env.BEHOLD_CHANT_BIN = fakeChant();
    const before = tree(dir);
    const res = await app(dir).request("/api/policy/check?plan=plans/dev.json&policy=policy");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { view: Record<string, any> };
    expect(body.view).toMatchObject({
      root: "plans/dev.json",
      engine: "chant",
      result: "denied",
      source: { kind: "local", plan: "plans/dev.json", policy: "policy" },
      denials: [{ rule: "no-plain-password", resource: "local_sensitive_file.db", message: "local_sensitive_file.db writes (sensitive value)" }],
      override: { state: "local", line: "Checked by behold, not by a pipeline: nothing records this denial, so there is nothing to override." },
    });
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(tree(dir)).toEqual(before);
  });

  it("carries the configuration's resource addresses for the page to find the root, and no value from the plan (behold#1311)", async () => {
    const dir = repo();
    process.env.BEHOLD_CHANT_BIN = fakeChant();
    const res = await app(dir).request("/api/policy/check?plan=plans/dev.json&policy=policy");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { view: Record<string, any> };
    expect(body.view.source.declared).toEqual(["local_file.readme", "local_sensitive_file.db", "random_pet.name"]);
    const text = JSON.stringify(body);
    // The plan's values and expressions stay out: the secret default, a constant, the configuration's other keys.
    for (const v of [SECRET, "hello", "constant_value", "expressions", "planned_values", "configuration", "provider_config"]) expect(text).not.toContain(v);
  });

  it("gives the refusal shape {error, code, remedy} with 422, and writes no file", async () => {
    const dir = repo();
    process.env.BEHOLD_CHANT_BIN = fakeChant();
    const before = tree(dir);
    const a = app(dir);
    for (const [q, code] of [
      ["plan=", "plan-missing"],
      ["plan=plans/none.json", "plan-missing"],
      ["plan=../x.json", "plan-outside"],
      ["plan=plans/dev.json&policy=../policy", "policy-outside"],
      ["plan=plans/dev.json&policy=policies", "policy-missing"],
      ["plan=main.tf", "plan-unreadable"],
    ] as const) {
      const res = await a.request(`/api/policy/check?${q}`);
      expect(res.status, q).toBe(422);
      const body = (await res.json()) as Record<string, unknown>;
      expect(Object.keys(body).sort(), q).toEqual(["code", "error", "remedy"]);
      expect(body.code, q).toBe(code);
    }
    expect(tree(dir)).toEqual(before);
  });

  it("refuses an old chant, and a chant that cannot run the policies", async () => {
    const dir = repo();
    const old = fakeChant();
    writeFileSync(join(old, "..", "package.json"), JSON.stringify({ name: "@intentius/chant", version: "0.124.128" }));
    process.env.BEHOLD_CHANT_BIN = old;
    const tooOld = await app(dir).request("/api/policy/check?plan=plans/dev.json");
    expect(((await tooOld.json()) as Record<string, unknown>).code).toBe("chant-too-old");

    process.env.BEHOLD_CHANT_BIN = fakeChant(`process.stdin.resume();process.stderr.write("chant plan policy: boom ${SECRET}\\n");process.exit(1);`);
    const failed = await app(dir).request("/api/policy/check?plan=plans/dev.json");
    const body = (await failed.json()) as Record<string, string>;
    expect(failed.status).toBe(422);
    expect(body.code).toBe("plan-policy-failed");
    expect(body.error).toContain("boom (sensitive value)");
    expect(body.error).not.toContain(SECRET);
  });

  it("is listed in GET /api", async () => {
    const res = await app(repo()).request("/api");
    const routes = ((await res.json()) as { routes: { method: string; path: string }[] }).routes;
    expect(routes).toContainEqual(expect.objectContaining({ method: "GET", path: "/api/policy/check" }));
  });
});

describe("a public view refuses the check (behold#1308)", () => {
  it("names why: it runs the project's policies on this machine", async () => {
    const { publicReadRefusal } = await import("./public-mode.ts");
    expect(publicReadRefusal("/api/policy/check", new URLSearchParams("plan=plans/dev.json"))).toBe("it runs the project's policies with chant on this machine");
  });
});
