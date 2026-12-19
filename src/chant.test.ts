import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import { spawn as spawnMock } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  graphFlags,
  graphArgs,
  graphPath,
  componentGraphPath,
  componentStatusArgs,
  ciPipelineArgs,
  ciForgeFor,
  parseCiPipeline,
  ciWorkflowName,
  pipelineEnvFromYaml,
  envOverridesFor,
  lifecyclePlanArgs,
  applyArgs,
  runChantRaw,
  stripAnsi,
  classifyChantFailure,
  ChantCliError,
  graphIr,
  meetsFloor,
  chantFloor,
  resolveChant,
  resolveLexicons,
  helmRendersArgs,
  helmRenderDiffArgs,
} from "./chant.ts";
import { overlayStatus } from "./overlay.ts";

// Mocked so `runChantRaw`'s env-override plumbing (M2, #54) can be verified
// against the actual spawn call, without shelling a real chant binary.
vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

/** A minimal fake ChildProcess: emits `data` on stdout/stderr, then `close`,
 * on the next microtask — enough for `runChantRaw`'s listeners. */
function fakeProc(code: number, stdout = "", stderr = ""): ReturnType<typeof spawnMock> {
  const proc = new EventEmitter() as unknown as ReturnType<typeof spawnMock>;
  const out = new EventEmitter();
  const err = new EventEmitter();
  Object.assign(proc, { stdout: out, stderr: err });
  // Emit once the consumer attaches its `close` listener — not on a
  // construction-time microtask — so the fake is robust to any async work the
  // caller does before spawning (e.g. graphPath → detectProject, #71).
  let fired = false;
  proc.on("newListener", (event) => {
    if (event !== "close" || fired) return;
    fired = true;
    queueMicrotask(() => {
      if (stdout) out.emit("data", Buffer.from(stdout));
      if (stderr) err.emit("data", Buffer.from(stderr));
      proc.emit("close", code);
    });
  });
  return proc;
}

describe("graphFlags", () => {
  it("is empty for no options", () => {
    expect(graphFlags({})).toEqual([]);
  });

  it("passes the traffic level verbatim, as one argument (#402)", () => {
    expect(graphFlags({ traffic: "100 rps, p50" })).toEqual(["--traffic", "100 rps, p50"]);
    expect(graphFlags({ traffic: "" })).toEqual([]);
  });

  it("passes a picked tier as the tier parameter's --param (#470)", () => {
    expect(graphFlags({ tier: "production", tierParam: "tier" })).toEqual(["--param", "tier=production"]);
    expect(graphFlags({ tier: "big", tierParam: "size", tierEnv: "DEPLOY_TIER" })).toEqual(["--param", "size=big"]);
    // No tier axis: nothing to set.
    expect(graphFlags({ tier: "production" })).toEqual([]);
    expect(graphFlags({ tierParam: "tier" })).toEqual([]);
  });

  it("maps detail, lens, direction, env", () => {
    expect(graphFlags({ detail: 1, lens: "blast:vpc", down: true, env: "prod" })).toEqual([
      "--detail",
      "1",
      "--lens",
      "blast:vpc",
      "--down",
      "--env",
      "prod",
    ]);
  });

  it("adds live/overlay when set", () => {
    expect(graphFlags({ live: true, overlay: true, env: "prod" })).toEqual([
      "--env",
      "prod",
      "--live",
      "--overlay",
    ]);
  });

  it("never emits --tier/--target — the M2 lenses are env overrides, not chant CLI flags (#54)", () => {
    expect(graphFlags({ tier: "full", target: "http://localhost:4566" })).toEqual([]);
  });

  it("adds --namespace for the estate's GitOps namespace join (#221, chant#1629)", () => {
    expect(graphFlags({ live: true, overlay: true, env: "local", namespace: "app-b" })).toEqual([
      "--env",
      "local",
      "--live",
      "--overlay",
      "--namespace",
      "app-b",
    ]);
  });
});

// M2 (#54): the tier/target lenses as env overrides for the shell-out (see
// envOverridesFor + runChantRaw's envOverride param). #470: the tier is a
// build-time parameter; it reaches the env only through the parameter's own
// `env` mapping (`tierEnv`), and `graphFlags` passes it as `--param`.
describe("envOverridesFor", () => {
  it("carries a read's own spawn env, under a picked target (#402)", () => {
    expect(envOverridesFor({ spawnEnv: { AWS_ENDPOINT_URL: "http://emulator", AWS_REGION: "us-east-1" } })).toEqual({
      AWS_ENDPOINT_URL: "http://emulator",
      AWS_REGION: "us-east-1",
    });
    expect(envOverridesFor({ spawnEnv: { AWS_ENDPOINT_URL: "http://emulator" }, target: "http://picked" })).toEqual({
      AWS_ENDPOINT_URL: "http://picked",
    });
  });

  it("is undefined for no tier/target — no spawn env override needed", () => {
    expect(envOverridesFor({})).toBeUndefined();
    expect(envOverridesFor({ env: "prod", live: true })).toBeUndefined();
  });

  it("maps tier -> the parameter's declared env mapping (loomster convention: LOOM_TIER)", () => {
    expect(envOverridesFor({ tier: "full", tierParam: "tier", tierEnv: "LOOM_TIER" })).toEqual({ LOOM_TIER: "full" });
    expect(envOverridesFor({ tier: "full", tierParam: "size", tierEnv: "DEPLOY_TIER" })).toEqual({ DEPLOY_TIER: "full" });
  });

  it("sets no env for a parameter with no env mapping, or a project with no tier axis", () => {
    expect(envOverridesFor({ tier: "full", tierParam: "tier" })).toBeUndefined();
    expect(envOverridesFor({ tier: "full" })).toBeUndefined();
    expect(envOverridesFor({ tier: "full", tierEnv: "LOOM_TIER" })).toBeUndefined();
  });

  it("maps target -> AWS_ENDPOINT_URL", () => {
    expect(envOverridesFor({ target: "http://localhost:4566" })).toEqual({
      AWS_ENDPOINT_URL: "http://localhost:4566",
    });
  });

  it("maps both together", () => {
    expect(envOverridesFor({ tier: "light", tierParam: "tier", tierEnv: "LOOM_TIER", target: "http://localhost:4566" })).toEqual({
      LOOM_TIER: "light",
      AWS_ENDPOINT_URL: "http://localhost:4566",
    });
  });
});

describe("graphArgs", () => {
  it("builds the base view-format command for the entity graph", () => {
    expect(graphArgs("proj/src", "ir", {}, false)).toEqual(["graph", "proj/src", "--format", "ir"]);
  });

  it("inserts --components ahead of --format for the component-DAG projection (M1.0)", () => {
    expect(graphArgs("proj/src", "ir", {}, true)).toEqual(["graph", "proj/src", "--components", "--format", "ir"]);
  });

  it("still appends graphFlags after --format for either projection", () => {
    expect(graphArgs("proj/src", "layout", { env: "local" }, true)).toEqual([
      "graph",
      "proj/src",
      "--components",
      "--format",
      "layout",
      "--env",
      "local",
    ]);
    expect(graphArgs("proj/src", "layout", { env: "local" }, false)).toEqual([
      "graph",
      "proj/src",
      "--format",
      "layout",
      "--env",
      "local",
    ]);
  });
});

// #71: graphPath() honors chant.config.ts's sourceDir/stacks instead of the
// hardcoded literal `src/` check. Real temp-dir fixtures (not mocks) — same
// style as project.test.ts's detectProject tests — since graphPath's whole
// job is reading the filesystem + delegating to detectProject.
describe("graphPath", () => {
  let dirs: string[] = [];
  const make = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), "behold-graphpath-"));
    dirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      const p = join(dir, rel);
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, content);
    }
    return dir;
  };
  afterEach(() => {
    dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
    dirs = [];
  });

  it("resolves a configured non-src sourceDir (the positive case, #71)", async () => {
    const dir = make({ "chant.config.ts": `export default { lexicons: ["aws"], sourceDir: "infra" };` });
    expect(await graphPath(dir)).toBe(join(dir, "infra"));
  });

  it("resolves sourceDir even when that dir doesn't exist yet — config is authoritative, not an existsSync guess", async () => {
    const dir = make({ "chant.config.ts": `export default { lexicons: ["aws"], sourceDir: "not-yet-created" };` });
    expect(await graphPath(dir)).toBe(join(dir, "not-yet-created"));
  });

  it("no-regression: a project with sourceDir: \"src\" (loomster's shape) resolves identically to before (src/)", async () => {
    const dir = make({
      "chant.config.ts": `export default { lexicons: ["aws"], sourceDir: "src" };`,
      "src/network.ts": "export {};",
    });
    expect(await graphPath(dir)).toBe(join(dir, "src"));
  });

  it("no-regression: no sourceDir declared, src/ present — falls back to the legacy src/-then-root heuristic", async () => {
    const dir = make({
      "chant.config.ts": `export default { lexicons: ["aws"] };`,
      "src/network.ts": "export {};",
    });
    expect(await graphPath(dir)).toBe(join(dir, "src"));
  });

  it("no-regression: no config at all, src/ present — legacy heuristic unaffected", async () => {
    const dir = make({ "src/network.ts": "export {};" });
    expect(await graphPath(dir)).toBe(join(dir, "src"));
  });

  it("no-regression: no config, no src/ — falls back to the project root", async () => {
    const dir = make({});
    expect(await graphPath(dir)).toBe(dir);
  });

  // #76 (follow-up to #71): real per-stack rendering — the warn-only path
  // above is retired. A multi-stack project's `stacks[]` is resolved via a
  // 2nd `opts` arg (`opts.stack`), NOT `sourceDir` — a declared `stacks[]`
  // always wins over `sourceDir` when both are set (the design: a multi-stack
  // project's whole point is its independently-deployed stacks).
  describe("stacks[] (#76): the stack picker's resolution", () => {
    it("defaults to the FIRST declared stack when no stack is selected (opts omitted entirely — the one-arg call #71's tests rely on keeps working)", async () => {
      const dir = make({
        "chant.config.ts":
          `export default { lexicons: ["aws"], ` +
          `stacks: [{ name: "api", src: "stacks/api" }, { name: "web", src: "stacks/web" }] };`,
      });
      expect(await graphPath(dir)).toBe(join(dir, "stacks/api"));
    });

    it("defaults to the FIRST declared stack when opts is given but opts.stack is unset", async () => {
      const dir = make({
        "chant.config.ts":
          `export default { lexicons: ["aws"], ` +
          `stacks: [{ name: "api", src: "stacks/api" }, { name: "web", src: "stacks/web" }] };`,
      });
      expect(await graphPath(dir, {})).toBe(join(dir, "stacks/api"));
    });

    it("resolves a selected stack's src when opts.stack names a declared stack", async () => {
      const dir = make({
        "chant.config.ts":
          `export default { lexicons: ["aws"], ` +
          `stacks: [{ name: "api", src: "stacks/api" }, { name: "web", src: "stacks/web" }] };`,
      });
      expect(await graphPath(dir, { stack: "web" })).toBe(join(dir, "stacks/web"));
      expect(await graphPath(dir, { stack: "api" })).toBe(join(dir, "stacks/api"));
    });

    it("falls back to the first stack when opts.stack names no declared stack — never throws, never picks nothing", async () => {
      const dir = make({
        "chant.config.ts":
          `export default { lexicons: ["aws"], ` +
          `stacks: [{ name: "api", src: "stacks/api" }, { name: "web", src: "stacks/web" }] };`,
      });
      expect(await graphPath(dir, { stack: "nonexistent" })).toBe(join(dir, "stacks/api"));
    });

    it("a declared stacks[] wins over sourceDir even when both are set — sourceDir is not consulted", async () => {
      const dir = make({
        "chant.config.ts":
          `export default { lexicons: ["aws"], sourceDir: "infra", ` +
          `stacks: [{ name: "api", src: "stacks/api" }, { name: "web", src: "stacks/web" }] };`,
      });
      expect(await graphPath(dir)).toBe(join(dir, "stacks/api"));
      expect(await graphPath(dir, { stack: "web" })).toBe(join(dir, "stacks/web"));
    });

    it("no stderr warning is emitted anymore — the #71 warn-only path is retired, not just silenced", async () => {
      const dir = make({
        "chant.config.ts": `export default { lexicons: ["aws"], stacks: [{ name: "api", src: "stacks/api" }] };`,
      });
      const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      try {
        await graphPath(dir);
        await graphPath(dir, { stack: "api" });
        expect(stderrSpy).not.toHaveBeenCalled();
      } finally {
        stderrSpy.mockRestore();
      }
    });

    it("no-regression: a single-stack/sourceDir project ignores opts.stack entirely — completely unaffected", async () => {
      const dir = make({ "chant.config.ts": `export default { lexicons: ["aws"], sourceDir: "infra" };` });
      expect(await graphPath(dir, { stack: "anything" })).toBe(join(dir, "infra"));
    });

    it("no-regression: a legacy project (no config) ignores opts.stack entirely", async () => {
      const dir = make({ "src/network.ts": "export {};" });
      expect(await graphPath(dir, { stack: "anything" })).toBe(join(dir, "src"));
    });

    // The committed fixture (e2e/fixtures/multi-stack, #76) — a real on-disk
    // two-stack project, so this feature has one durable, reviewable example
    // outside the temp-dir unit tests above (which cover every resolution
    // branch in isolation).
    it("resolves both of the committed e2e/fixtures/multi-stack fixture's stacks", async () => {
      const fixture = join(dirname(fileURLToPath(import.meta.url)), "..", "e2e", "fixtures", "multi-stack");
      expect(await graphPath(fixture)).toBe(join(fixture, "stacks/api"));
      expect(await graphPath(fixture, { stack: "api" })).toBe(join(fixture, "stacks/api"));
      expect(await graphPath(fixture, { stack: "web" })).toBe(join(fixture, "stacks/web"));
    });
  });
});

describe("componentStatusArgs", () => {
  it("builds `components status <env> --live --json` (M1.1 spike Q2)", () => {
    expect(componentStatusArgs("local")).toEqual(["components", "status", "local", "--live", "--json"]);
  });

  it("threads the env through verbatim", () => {
    expect(componentStatusArgs("prod")).toEqual(["components", "status", "prod", "--live", "--json"]);
  });
});

describe("the helm render-diff argv (#146's deferred half, chant#1249/#1250)", () => {
  it("builds `helm renders --json` — the declared renders, digests included", () => {
    expect(helmRendersArgs()).toEqual(["helm", "renders", "--json"]);
  });

  it("builds `helm diff <content-digest> <env> --live --json`", () => {
    // The digest positional is a render's `contentDigest`, and `--live` is
    // what selects the render-to-live verb over the two-digest offline one —
    // chant's `diffHandler` dispatches on exactly that flag.
    expect(helmRenderDiffArgs("sha256:abc", "prod")).toEqual([
      "helm",
      "diff",
      "sha256:abc",
      "prod",
      "--live",
      "--json",
    ]);
  });
});

describe("overlayStatus", () => {
  it("maps chant _status tags to drift semantics", () => {
    expect(overlayStatus({ attrs: { _status: "good" } })).toBe("managed");
    expect(overlayStatus({ attrs: { _status: "warn" } })).toBe("foreign");
    expect(overlayStatus({ attrs: { _status: "accent" } })).toBe("pending");
    expect(overlayStatus({ attrs: {} })).toBeUndefined();
  });

  it("maps `neutral` to `unobserved` (chant#1168, #1089)", () => {
    expect(overlayStatus({ attrs: { _status: "neutral" } })).toBe("unobserved");
  });

  it("maps `runtime` to `runtime` (chant#1180, #1077)", () => {
    expect(overlayStatus({ attrs: { _status: "runtime" } })).toBe("runtime");
  });

  it("M4: the retired sourceAnchoredOverlay placeholder is gone — nothing in the live path can throw", async () => {
    // chant #821 shipped (chant 0.18.31): behold's `/api/overlay` just passes
    // `--live --overlay` through to chant (see chant.ts's graphIr/graphFlags)
    // and reads chant's own `_status` tag (overlayStatus, above). The old
    // placeholder that threw "not implemented — tracked as chant #821" is
    // retired, not just unused — assert it's not even exported anymore, so a
    // stray import of it can't reintroduce a throw into a live route.
    const mod = await import("./overlay.ts");
    expect((mod as Record<string, unknown>).sourceAnchoredOverlay).toBeUndefined();
  });
});

describe("ciPipelineArgs", () => {
  it("is the generate-mode build command with the structured JSON format", () => {
    expect(ciPipelineArgs()).toEqual(["build", "--components", "--generate", "gitlab", "--format", "json"]);
  });

  it("appends --env when set", () => {
    expect(ciPipelineArgs({ env: "local" })).toEqual([
      "build",
      "--components",
      "--generate",
      "gitlab",
      "--format",
      "json",
      "--env",
      "local",
    ]);
  });

  it("generates for the forge it is given, not always gitlab", () => {
    expect(ciPipelineArgs({}, "github")).toContain("github");
    expect(ciPipelineArgs({}, "forgejo")).toEqual([
      "build",
      "--components",
      "--generate",
      "forgejo",
      "--format",
      "json",
    ]);
  });
});

// behold asked chant for a `gitlab` pipeline whatever the project declared.
// For a project with no forge lexicon that is a 500 per lens about a facet
// that does not apply — and `errorResponse` re-attributes it to the picked
// tier, so a KubeMicroVM estate reported "chant couldn't evaluate the prod-ha
// tier" about a CI pipeline it never had. For a GitHub project it is the same
// bug where a pipeline does exist.
describe("ciForgeFor", () => {
  it("finds the forge a project declares", () => {
    expect(ciForgeFor(["aws", "gitlab"])).toBe("gitlab");
    expect(ciForgeFor(["github", "docker"])).toBe("github");
    expect(ciForgeFor(["forgejo"])).toBe("forgejo");
  });

  it("is undefined for a project that declares none", () => {
    // kubemicrovm-ops — two planes and an executor, no forge.
    expect(ciForgeFor(["aws", "k8s", "temporal"])).toBeUndefined();
    expect(ciForgeFor([])).toBeUndefined();
  });

  it("picks one deterministically when a project declares several", () => {
    expect(ciForgeFor(["github", "gitlab"])).toBe(ciForgeFor(["gitlab", "github"]));
  });
});

// Fixture: the real `chant build --components --generate gitlab --format json`
// output for loomster's 7-component set (M1.2 spike, #58), captured against
// `~/checkouts/intentius/loomster`. `jobs` carries stage/needs directly;
// `yaml` is the generated `.gitlab-ci.yml` text — matches the committed
// `.gitlab/components.yml` — that parseCiPipeline reads each job's `script`
// out of (chant's own YAML parser, not a regex scrape).
const LOOMSTER_CI_JSON = JSON.stringify({
  stages: ["wave-1", "wave-2", "wave-3", "wave-4"],
  jobs: [
    { jobName: "loom-cognito", component: "loom-cognito", stage: "wave-1", needs: [] },
    { jobName: "shared-foundation", component: "shared-foundation", stage: "wave-1", needs: [] },
    { jobName: "downstream-stub", component: "downstream-stub", stage: "wave-2", needs: ["shared-foundation"] },
    { jobName: "loom-db", component: "loom-db", stage: "wave-2", needs: ["shared-foundation"] },
    { jobName: "loom-frontend", component: "loom-frontend", stage: "wave-2", needs: ["shared-foundation"] },
    {
      jobName: "loom-backend",
      component: "loom-backend",
      stage: "wave-3",
      needs: ["loom-cognito", "loom-db", "shared-foundation"],
    },
    {
      jobName: "loom-agents",
      component: "loom-agents",
      stage: "wave-4",
      needs: ["loom-backend", "loom-cognito", "shared-foundation"],
    },
  ],
  yaml:
    "stages:\n  - wave-1\n  - wave-2\n  - wave-3\n  - wave-4\n\n" +
    "loom-cognito:\n  stage: wave-1\n  image: node:22-slim\n  script:\n    - chant run --components loom-cognito --env production --dump-outputs loom-cognito.outputs.json\n  artifacts:\n    paths:\n      - loom-cognito.outputs.json\n\n" +
    "shared-foundation:\n  stage: wave-1\n  image: node:22-slim\n  script:\n    - chant run --components shared-foundation --env production --dump-outputs shared-foundation.outputs.json\n  artifacts:\n    paths:\n      - shared-foundation.outputs.json\n\n" +
    "downstream-stub:\n  stage: wave-2\n  image: node:22-slim\n  script:\n    - chant run --components downstream-stub --env production --seed-outputs shared-foundation.outputs.json\n  needs:\n    - shared-foundation\n\n" +
    "loom-db:\n  stage: wave-2\n  image: node:22-slim\n  script:\n    - chant run --components loom-db --env production --seed-outputs shared-foundation.outputs.json --dump-outputs loom-db.outputs.json\n  needs:\n    - shared-foundation\n  artifacts:\n    paths:\n      - loom-db.outputs.json\n\n" +
    "loom-frontend:\n  stage: wave-2\n  image: node:22-slim\n  script:\n    - chant run --components loom-frontend --env production --seed-outputs shared-foundation.outputs.json\n  needs:\n    - shared-foundation\n\n" +
    "loom-backend:\n  stage: wave-3\n  image: node:22-slim\n  script:\n    - chant run --components loom-backend --env production --seed-outputs shared-foundation.outputs.json --seed-outputs loom-db.outputs.json --seed-outputs loom-cognito.outputs.json --dump-outputs loom-backend.outputs.json\n  needs:\n    - loom-cognito\n    - loom-db\n    - shared-foundation\n  artifacts:\n    paths:\n      - loom-backend.outputs.json\n\n" +
    "loom-agents:\n  stage: wave-4\n  image: node:22-slim\n  script:\n    - chant run --components loom-agents --env production --seed-outputs shared-foundation.outputs.json --seed-outputs loom-cognito.outputs.json --seed-outputs loom-backend.outputs.json\n  needs:\n    - loom-backend\n    - loom-cognito\n    - shared-foundation\n",
});

describe("parseCiPipeline", () => {
  it("carries the env chant 0.54.0 puts on the generated pipeline (chant#2046), and nothing for an older emit", () => {
    const older = JSON.parse(LOOMSTER_CI_JSON) as Record<string, unknown>;
    expect(parseCiPipeline(LOOMSTER_CI_JSON).env).toBeUndefined();
    expect(parseCiPipeline(JSON.stringify({ ...older, env: "production" })).env).toBe("production");
  });

  it("reads the env off the YAML when the JSON has none — chant's --format json printer drops the generator's env", () => {
    const older = JSON.parse(LOOMSTER_CI_JSON) as { yaml: string };
    const named = { ...older, yaml: "name: chant-components-prod\n" + older.yaml };
    expect(parseCiPipeline(JSON.stringify(named)).env).toBe("prod");
    const viaEnv = { ...older, yaml: "env:\n  CHANT_ENV: staging\n" + older.yaml };
    expect(parseCiPipeline(JSON.stringify(viaEnv)).env).toBe("staging");
    expect(pipelineEnvFromYaml({ name: "deploy" })).toBeUndefined();
    expect(pipelineEnvFromYaml(undefined)).toBeUndefined();
  });

  it("carries stages and one job per component straight from the structured JSON", () => {
    const { stages, jobs } = parseCiPipeline(LOOMSTER_CI_JSON);
    expect(stages).toEqual(["wave-1", "wave-2", "wave-3", "wave-4"]);
    expect(jobs.map((j) => j.component).sort()).toEqual(
      [
        "downstream-stub",
        "loom-agents",
        "loom-backend",
        "loom-cognito",
        "loom-db",
        "loom-frontend",
        "shared-foundation",
      ].sort(),
    );
  });

  it("matches the epic's worked example — loom-backend: wave-3, needs [loom-cognito, loom-db, shared-foundation]", () => {
    const { jobs } = parseCiPipeline(LOOMSTER_CI_JSON);
    const backend = jobs.find((j) => j.component === "loom-backend")!;
    expect(backend.stage).toBe("wave-3");
    expect(backend.needs.slice().sort()).toEqual(["loom-cognito", "loom-db", "shared-foundation"]);
    expect(backend.script).toHaveLength(1);
    expect(backend.script[0]).toContain("chant run --components loom-backend");
    expect(backend.script[0]).toContain("--seed-outputs shared-foundation.outputs.json");
    expect(backend.script[0]).toContain("--seed-outputs loom-db.outputs.json");
    expect(backend.script[0]).toContain("--seed-outputs loom-cognito.outputs.json");
  });

  it("matches the issue's acceptance example — loom-db: stage wave-2, needs [shared-foundation], runs chant run --components loom-db", () => {
    const { jobs } = parseCiPipeline(LOOMSTER_CI_JSON);
    const db = jobs.find((j) => j.component === "loom-db")!;
    expect(db.stage).toBe("wave-2");
    expect(db.needs).toEqual(["shared-foundation"]);
    expect(db.script[0]).toContain("chant run --components loom-db");
  });

  it("parses script for a job with no needs and no dependents (loom-frontend has needs but nothing depends on it)", () => {
    const { jobs } = parseCiPipeline(LOOMSTER_CI_JSON);
    const frontend = jobs.find((j) => j.component === "loom-frontend")!;
    expect(frontend.needs).toEqual(["shared-foundation"]);
    // No downstream consumer of loom-frontend's outputs, so no --dump-outputs.
    expect(frontend.script[0]).not.toContain("--dump-outputs");
  });
});

describe("lifecyclePlanArgs", () => {
  it("builds `lifecycle plan <env> --live --json` (M2 reconcile facet, #54)", () => {
    expect(lifecyclePlanArgs("local")).toEqual(["lifecycle", "plan", "local", "--live", "--json"]);
  });

  it("threads the env through verbatim", () => {
    expect(lifecyclePlanArgs("prod")).toEqual(["lifecycle", "plan", "prod", "--live", "--json"]);
  });
});

describe("applyArgs", () => {
  it("builds `run <target> --components --env <env> --events-json` (M3, #54, #679)", () => {
    expect(applyArgs("all", "local")).toEqual(["run", "all", "--components", "--env", "local", "--events-json"]);
  });

  it("asks for the older --progress-json below the run-events floor (degraded mode, #679)", () => {
    expect(applyArgs("all", "local", "progress")).toEqual(["run", "all", "--components", "--env", "local", "--progress-json"]);
  });

  it("threads a single component name through as the target, verbatim", () => {
    expect(applyArgs("shared-foundation", "prod")).toEqual([
      "run",
      "shared-foundation",
      "--components",
      "--env",
      "prod",
      "--events-json",
    ]);
  });
});

// M2 (#54): the tier/target lenses must reach the actual spawned chant
// process — not just build a correct `envOverridesFor()` map (tested above).
// This verifies `runChantRaw` merges that map into the spawn's `env`.
describe("runChantRaw — env override reaches the spawn", () => {
  beforeEach(() => vi.mocked(spawnMock).mockReset());

  it("snapshots the inherited environment before a read can queue", async () => {
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, "{}"));
    await runChantRaw(["graph", "src", "--format", "ir"], "/proj");
    const opts = vi.mocked(spawnMock).mock.calls[0]![2] as { env?: unknown } | undefined;
    // Everything inherited, plus behold's node_modules on NODE_PATH for tsx and esbuild.
    const { NODE_PATH: added, ...rest } = (opts?.env ?? {}) as NodeJS.ProcessEnv;
    const { NODE_PATH: own, ...inherited } = process.env;
    expect(rest).toEqual(inherited);
    expect(added?.split(delimiter)).toContain(join(process.cwd(), "node_modules"));
    expect((added ?? "").startsWith(own ?? "")).toBe(true);
  });

  it("merges the env override over process.env for exactly this spawn (M2 tier/target lenses)", async () => {
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, "{}"));
    await runChantRaw(["components", "status", "local", "--live", "--json"], "/proj", { LOOM_TIER: "full" });
    const opts = vi.mocked(spawnMock).mock.calls[0]![2] as { env?: NodeJS.ProcessEnv } | undefined;
    expect(opts?.env?.LOOM_TIER).toBe("full");
    // process.env's own vars are still the base — merged over, not replaced.
    expect(opts?.env?.PATH).toBe(process.env.PATH);
  });

  it("merges both tier and target overrides", async () => {
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, "{}"));
    await runChantRaw(["graph", "src", "--format", "ir"], "/proj", {
      LOOM_TIER: "light",
      AWS_ENDPOINT_URL: "http://localhost:4566",
    });
    const opts = vi.mocked(spawnMock).mock.calls[0]![2] as { env?: NodeJS.ProcessEnv } | undefined;
    expect(opts?.env?.LOOM_TIER).toBe("light");
    expect(opts?.env?.AWS_ENDPOINT_URL).toBe("http://localhost:4566");
  });
});

// #1072: a host with no `node` on PATH (the VS Code extension) names a chant
// script, and the spawn runs it with this process's own runtime.
describe("BEHOLD_CHANT_BIN", () => {
  beforeEach(() => vi.mocked(spawnMock).mockReset());
  afterEach(() => {
    delete process.env.BEHOLD_CHANT_BIN;
  });
  const chantRoot = (): string => {
    const root = mkdtempSync(join(tmpdir(), "behold-chant-bin-"));
    mkdirSync(join(root, "dist", "cli"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@intentius/chant", version: "9.8.7" }));
    writeFileSync(join(root, "dist", "cli", "main.js"), "");
    return join(root, "dist", "cli", "main.js");
  };

  it("resolves to the named file, with the version of the chant package around it", () => {
    const bin = chantRoot();
    process.env.BEHOLD_CHANT_BIN = bin;
    const res = resolveChant("/proj");
    expect(res.bin).toBe(bin);
    expect(res.version).toBe("9.8.7");
    expect(res.source).toBe("path");
  });

  it("runs a .js file as `<this runtime> <file> <args>` with ELECTRON_RUN_AS_NODE, leaving the rest of the environment", async () => {
    const bin = chantRoot();
    process.env.BEHOLD_CHANT_BIN = bin;
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, "{}"));
    await runChantRaw(["graph", "src", "--format", "ir"], "/proj");
    const [cmd, args, opts] = vi.mocked(spawnMock).mock.calls[0]! as unknown as [string, string[], { env?: NodeJS.ProcessEnv }];
    expect(cmd).toBe(process.execPath);
    expect(args).toEqual([bin, "graph", "src", "--format", "ir"]);
    expect(opts.env?.ELECTRON_RUN_AS_NODE).toBe("1");
    expect(opts.env?.PATH).toBe(process.env.PATH);
  });

  it("spawns anything else as before", async () => {
    process.env.BEHOLD_CHANT_BIN = "/opt/chant/bin/chant";
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, "{}"));
    await runChantRaw(["graph", "src"], "/proj");
    const [cmd, args, opts] = vi.mocked(spawnMock).mock.calls[0]! as unknown as [string, string[], { env?: NodeJS.ProcessEnv }];
    expect(cmd).toBe("/opt/chant/bin/chant");
    expect(args).toEqual(["graph", "src"]);
    expect(opts.env?.ELECTRON_RUN_AS_NODE).toBeUndefined();
  });
});

describe("stripAnsi", () => {
  it("removes ANSI colour escapes", () => {
    expect(stripAnsi("\x1b[31merror\x1b[0m: broken")).toBe("error: broken");
  });

  it("is a no-op on plain text", () => {
    expect(stripAnsi("plain text, no escapes")).toBe("plain text, no escapes");
  });
});

// #72: classify chant's own stderr into the precondition failures the "open
// your own project" goal routinely hits — lint gate, not-installed/no-
// typegen, and a generic eval failure (e.g. a tier that needs credentials).
// Fixtures below are chant's ACTUAL stderr, captured by shelling
// `graphIr()`/`chant graph --format ir` (0.18.x) against `example/` — the
// lint-gate and not-installed strings straight off chant's own
// cli/handlers/graph.ts ("Refusing to emit graph…") and Node's module
// resolution ("Cannot find package…"); the generic-failure fixture is chant
// surfacing a thrown Error from evaluated source the same way.
describe("classifyChantFailure", () => {
  it("classifies the lint gate — chant graph.ts's own 'Refusing to emit graph' message", () => {
    const stderr =
      "\x1b[31merror\x1b[0m: Refusing to emit graph: source has lint errors. Run `chant lint` and fix them first.";
    const failure = classifyChantFailure(stderr);
    expect(failure.code).toBe("lint");
    expect(failure.message).toBe("error: Refusing to emit graph: source has lint errors. Run `chant lint` and fix them first.");
    expect(failure.remedy).toMatch(/chant lint/);
  });

  it("classifies a missing package — Node's ESM resolution error on an unresolvable import", () => {
    const stderr =
      "\x1b[31merror\x1b[0m: Cannot find package '@intentius/chant-lexicon-aws' imported from " +
      "/private/tmp/behold-72/node_modules/@intentius/chant/src/cli/plugins.ts";
    const failure = classifyChantFailure(stderr);
    expect(failure.code).toBe("not-installed");
    expect(failure.message).toContain("Cannot find package '@intentius/chant-lexicon-aws'");
    expect(failure.remedy).toMatch(/npm install/);
    expect(failure.remedy).toMatch(/chant typegen/);
  });

  it("classifies a missing module the same way — 'Cannot find module' (CJS-style resolution errors)", () => {
    const failure = classifyChantFailure("error: Cannot find module '@intentius/chant'\nRequire stack:\n- /x.js");
    expect(failure.code).toBe("not-installed");
  });

  it("falls back to a generic eval failure for anything else — e.g. a thrown Error from evaluated source", () => {
    const stderr = "\x1b[31merror\x1b[0m: simulated tier eval failure: missing required parameter";
    const failure = classifyChantFailure(stderr);
    expect(failure.code).toBe("eval");
    expect(failure.message).toBe("error: simulated tier eval failure: missing required parameter");
    expect(failure.remedy).toBeTruthy();
  });

  it("never throws on empty stderr — falls back to a generic message", () => {
    const failure = classifyChantFailure("");
    expect(failure.code).toBe("eval");
    expect(failure.message).toBeTruthy();
  });

  it("is case-insensitive on chant's own wording (defensive — matches today's exact casing too)", () => {
    expect(classifyChantFailure("REFUSING TO EMIT GRAPH: source has lint errors.").code).toBe("lint");
    expect(classifyChantFailure("cannot find package 'x'").code).toBe("not-installed");
  });
});

describe("ChantCliError", () => {
  it("carries the plain 'chant <args> exited <code>: <stderr>' message unchanged, for callers that just stringify it", () => {
    const err = new ChantCliError(["graph", "src", "--format", "ir"], 1, "boom");
    expect(err.message).toBe("chant graph src --format ir exited 1: boom");
    expect(err).toBeInstanceOf(Error);
  });

  it("also carries the classified failure alongside the message", () => {
    const err = new ChantCliError(
      ["graph", "src", "--format", "ir"],
      1,
      "error: Refusing to emit graph: source has lint errors. Run `chant lint` and fix them first.",
    );
    expect(err.failure.code).toBe("lint");
    expect(err.failure.remedy).toMatch(/chant lint/);
  });
});

// End-to-end: runChantJson (private, exercised via graphIr) wraps a non-zero
// exit in a ChantCliError rather than a plain Error — the real signal
// server.ts's errorResponse (#72) reads off a caught graph/facet failure.
describe("runChantJson — wraps a non-zero exit in a classified ChantCliError", () => {
  beforeEach(() => vi.mocked(spawnMock).mockReset());

  it("rejects with a ChantCliError carrying the classified failure", async () => {
    vi.mocked(spawnMock).mockReturnValue(
      fakeProc(1, "", "error: Cannot find package '@intentius/chant-lexicon-aws' imported from x.ts"),
    );
    await expect(graphIr("/proj")).rejects.toMatchObject({
      name: "ChantCliError",
      failure: { code: "not-installed" },
    });
  });

  it("still parses stdout as JSON on a zero exit — the happy path is unaffected", async () => {
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, JSON.stringify({ nodes: [], edges: [] })));
    await expect(graphIr("/proj")).resolves.toEqual({ nodes: [], edges: [] });
  });
});

// #76: the stack lens must reach the ACTUAL spawned `chant graph <src>` call,
// not just graphPath()'s own return value (tested against real temp
// directories above) — this verifies graphIr end-to-end, the same way
// "runChantRaw — env override reaches the spawn" verifies the tier/target
// lenses reach the spawn's `env`. Real temp-dir project + mocked spawn: the
// project directory must actually exist on disk (with a real chant.config.ts
// declaring stacks[]) for graphPath's detectProject to resolve anything —
// only the chant BINARY itself is faked.
describe("graphIr — the stack lens (#76) reaches the actual chant graph invocation", () => {
  let dirs: string[] = [];
  const make = (config: string): string => {
    const dir = mkdtempSync(join(tmpdir(), "behold-graphir-stack-"));
    dirs.push(dir);
    writeFileSync(join(dir, "chant.config.ts"), config);
    return dir;
  };
  // Reset BEFORE each test too, not just after — a prior describe block's
  // last test can leave calls recorded on the shared module-level mock, which
  // would otherwise make `mock.calls[0]` here read a stale call.
  beforeEach(() => vi.mocked(spawnMock).mockReset());
  afterEach(() => {
    dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
    dirs = [];
  });

  const STACKS_CONFIG =
    `export default { lexicons: ["aws"], ` +
    `stacks: [{ name: "api", src: "stacks/api" }, { name: "web", src: "stacks/web" }] };`;

  it("shells `chant graph <selected stack's src> --format ir` when opts.stack picks a declared stack", async () => {
    const dir = make(STACKS_CONFIG);
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, JSON.stringify({ nodes: [], edges: [] })));
    await graphIr(dir, { stack: "web" });
    const args = vi.mocked(spawnMock).mock.calls[0]![1] as string[];
    expect(args).toEqual(["graph", join(dir, "stacks/web"), "--format", "ir"]);
  });

  it("shells `chant graph <first stack's src> --format ir` when no stack is selected — the picker's default", async () => {
    const dir = make(STACKS_CONFIG);
    vi.mocked(spawnMock).mockReturnValue(fakeProc(0, JSON.stringify({ nodes: [], edges: [] })));
    await graphIr(dir);
    const args = vi.mocked(spawnMock).mock.calls[0]![1] as string[];
    expect(args).toEqual(["graph", join(dir, "stacks/api"), "--format", "ir"]);
  });
});

// #236: the chant install behold will actually shell for a project, its
// version against behold's own floor, and the project's lexicon installs —
// what `behold doctor` reports and what the graph routes act on.
describe("meetsFloor", () => {
  it("compares dotted versions numerically, not lexically (0.9.0 beats 0.38.0 only if you compare strings)", () => {
    expect(meetsFloor("0.44.2", "0.38.0")).toBe(true);
    expect(meetsFloor("0.9.0", "0.38.0")).toBe(false);
    expect(meetsFloor("0.38.0", "0.38.0")).toBe(true);
    expect(meetsFloor("1.0.0", "0.38.0")).toBe(true);
  });

  it("treats a prerelease of the floor as meeting it", () => {
    expect(meetsFloor("0.38.0-rc.1", "0.38.0")).toBe(true);
  });

  it("never claims a version is stale on missing or unparseable input — unknown is not old", () => {
    expect(meetsFloor(undefined, "0.38.0")).toBe(true);
    expect(meetsFloor("0.44.2", undefined)).toBe(true);
    expect(meetsFloor("workspace:*", "0.38.0")).toBe(true);
  });

  it("reads behold's own declared floor as a bare version", () => {
    expect(chantFloor()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("resolveChant / resolveLexicons", () => {
  let dirs: string[] = [];
  afterEach(() => {
    dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
    dirs = [];
  });
  const make = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), "behold-resolve-"));
    dirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    return dir;
  };
  const pkg = (name: string, version: string): Record<string, string> => ({
    [`node_modules/${name}/package.json`]: JSON.stringify({ name, version, main: "index.js", bin: { chant: "bin/chant" } }),
    [`node_modules/${name}/index.js`]: "",
  });

  it("prefers the project's own chant, and reports its version", () => {
    const dir = make(pkg("@intentius/chant", "0.44.2"));
    const res = resolveChant(dir);
    expect(res.source).toBe("project");
    expect(res.version).toBe("0.44.2");
    // endsWith, not equality: the resolver returns a realpath, and macOS's
    // tmpdir is a symlink (/var/folders -> /private/var/folders).
    expect(res.bin.endsWith(join("node_modules/@intentius/chant/bin/chant"))).toBe(true);
  });

  it("reports behold's own install as the fallback, not as the project's — a tmp dir has no chant of its own", () => {
    expect(resolveChant(make({ "chant.config.ts": "export default {};" })).source).toBe("behold");
  });

  it("resolves each declared lexicon to its package, installed or not", () => {
    const dir = make(pkg("@intentius/chant-lexicon-aws", "0.44.2"));
    expect(resolveLexicons(dir, ["aws", "k8s"])).toEqual([
      { lexicon: "aws", pkg: "@intentius/chant-lexicon-aws", installed: true, version: "0.44.2" },
      { lexicon: "k8s", pkg: "@intentius/chant-lexicon-k8s", installed: false },
    ]);
  });
});

describe("ciWorkflowName", () => {
  it("is chant's own naming — chant-components-<env>", () => {
    expect(ciWorkflowName("prod")).toBe("chant-components-prod");
  });
});

// A multi-stack project declares its components at the root, beside
// chant.config.ts; each stack's src holds only that stack's resources
// (chant's examples/fan-out-estate). The component DAG reads the root.
describe("componentGraphPath", () => {
  const made: string[] = [];
  const make = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), "behold-componentpath-"));
    made.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      const p = join(dir, rel);
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, content);
    }
    return dir;
  };
  afterEach(() => {
    made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
  });

  it("reads a multi-stack project's components from its root, not the first stack's src", async () => {
    const dir = make({
      "chant.config.ts": `export default { lexicons: ["aws"], stacks: [{ name: "network", src: "src/network" }, { name: "app-01", src: "src/app-01" }] };`,
      "network.component.ts": "export {};",
    });
    expect(await componentGraphPath(dir)).toBe(dir);
    expect(await componentGraphPath(dir, { stack: "app-01" })).toBe(dir);
  });

  it("no-regression: a single-stack project reads the same path as the resource graph", async () => {
    const dir = make({ "chant.config.ts": `export default { lexicons: ["aws"], sourceDir: "infra" };` });
    expect(await componentGraphPath(dir)).toBe(await graphPath(dir));
  });
});

describe("withLoaderPath", () => {
  it("appends behold's node_modules to NODE_PATH so a project's chant finds tsx and esbuild", async () => {
    const { withLoaderPath } = await import("./chant.ts");
    const env = withLoaderPath({ PATH: "/bin", NODE_PATH: "/project/node_modules" });
    const parts = (env?.NODE_PATH ?? "").split(delimiter);
    expect(parts[0]).toBe("/project/node_modules");
    expect(parts).toHaveLength(2);
    expect(existsSync(join(parts[1], "tsx", "package.json"))).toBe(true);
    expect(env?.PATH).toBe("/bin");
  });

  it("is idempotent and starts from process.env when given none", async () => {
    const { withLoaderPath } = await import("./chant.ts");
    const once = withLoaderPath(undefined);
    expect(once?.NODE_PATH).toBeTruthy();
    expect(withLoaderPath(once)).toBe(once);
  });
});

// behold#1308: the policy check sends the plan on stdin. These run a real process (a fake chant script), so the
// mocked spawn hands through to the real one.
describe("runChantRaw with input (plan policy)", () => {
  let realSpawn: typeof spawnMock;
  beforeEach(async () => {
    realSpawn = (await vi.importActual<typeof import("node:child_process")>("node:child_process")).spawn;
    vi.mocked(spawnMock).mockReset();
    vi.mocked(spawnMock).mockImplementation(((...a: Parameters<typeof spawnMock>) => realSpawn(...a)) as typeof spawnMock);
  });
  afterEach(() => {
    delete process.env.BEHOLD_CHANT_BIN;
    delete process.env.BEHOLD_READ_TIMEOUT_MS;
  });
  const fakeChant = (body: string): string => {
    const root = mkdtempSync(join(tmpdir(), "behold-chant-stdin-"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@intentius/chant", version: "0.124.129" }));
    writeFileSync(join(root, "chant.js"), body);
    return join(root, "chant.js");
  };

  it("is a scheduled read, and two at once are two processes", async () => {
    const { isScheduledRead } = await import("./chant.ts");
    expect(isScheduledRead(["plan", "policy", "/p/policy"])).toBe(true);
    process.env.BEHOLD_CHANT_BIN = fakeChant(`let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(process.pid)+":"+s));`);
    const [a, b] = await Promise.all([
      runChantRaw(["plan", "policy", "policy"], tmpdir(), undefined, { input: "same" }),
      runChantRaw(["plan", "policy", "policy"], tmpdir(), undefined, { input: "same" }),
    ]);
    expect(a.stdout.split(":")[1]).toBe("same");
    expect(a.stdout.split(":")[0]).not.toBe(b.stdout.split(":")[0]);
  });

  it("writes the input to the fake chant's stdin, which echoes it", async () => {
    process.env.BEHOLD_CHANT_BIN = fakeChant(`let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write(JSON.stringify({argv:process.argv.slice(2),stdin:s}));});`);
    const plan = JSON.stringify({ format_version: "1.2", planned_values: {}, big: "x".repeat(300_000) });
    const r = await runChantRaw(["plan", "policy", "/p/policy"], tmpdir(), undefined, { input: plan });
    expect(r.code).toBe(0);
    const echoed = JSON.parse(r.stdout) as { argv: string[]; stdin: string };
    expect(echoed.argv).toEqual(["plan", "policy", "/p/policy"]);
    expect(echoed.stdin).toBe(plan);
  });

  it("closes stdin when no input is given, as before", async () => {
    process.env.BEHOLD_CHANT_BIN = fakeChant(`let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write("["+s+"]"));`);
    const r = await runChantRaw(["graph", "src"], tmpdir());
    expect(r.stdout).toBe("[]");
  });

  it("kills a chant that prints past maxStdout and marks the run", async () => {
    process.env.BEHOLD_CHANT_BIN = fakeChant(`process.stdin.resume();setInterval(()=>process.stdout.write("x".repeat(65536)),1);`);
    const r = await runChantRaw(["plan", "policy", "p"], tmpdir(), undefined, { input: "{}", maxStdout: 1024 * 1024 });
    expect(r.overflow).toBe(true);
    expect(r.stdout).toBe("");
  });

  it("kills a hung chant at the read deadline", async () => {
    process.env.BEHOLD_READ_TIMEOUT_MS = "300";
    const marker = join(mkdtempSync(join(tmpdir(), "behold-chant-hung-")), "alive");
    // Never reads stdin to its end and never exits; a child it starts writes a marker unless the group is killed.
    process.env.BEHOLD_CHANT_BIN = fakeChant(`const {spawn}=require("node:child_process");spawn(process.execPath,["-e","setTimeout(()=>require('node:fs').writeFileSync('${marker}','x'),1500)"],{stdio:"ignore"});setInterval(()=>{},1000);`);
    const started = Date.now();
    await expect(runChantRaw(["plan", "policy", "p"], tmpdir(), undefined, { input: "{}" })).rejects.toThrow(/Chant read exceeded 300ms/);
    expect(Date.now() - started).toBeLessThan(5000);
    await new Promise((r) => setTimeout(r, 2000));
    expect(existsSync(marker)).toBe(false);
  }, 10_000);
});
