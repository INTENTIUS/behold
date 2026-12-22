/**
 * The folder page's renderers (wasm/, scripts/folder-page/wasm-build.ts):
 * kustomize and Helm compiled to WebAssembly answer what the binaries print,
 * and refuse, with a reason, what needs a process or the network.
 *
 * Skipped without `go` unless dist-wasm/ is already built. Builds it when it is
 * absent or older than its sources, which downloads the Go toolchain and
 * modules the first time.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { helmTemplate, kustomizeBuild, loadGoWasm, type GoConstructor, type WasmFiles } from "./folder-page/wasm-loader.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist-wasm");
const script = join(root, "scripts/folder-page/wasm-build.ts");
const outputs = ["kustomize.wasm.gz", "helm.wasm.gz", "wasm_exec.js", "versions.json"].map((f) => join(dist, f));
const sources = [script, ...["kustomize", "helm"].flatMap((t) => ["main.go", "go.mod", "go.sum", ...(t === "kustomize" ? ["fs.go"] : [])].map((f) => join(root, "wasm", t, f)))];

const has = (bin: string, ...args: string[]): boolean => {
  try {
    execFileSync(bin, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const built = outputs.every((f) => existsSync(f));
const go = has("go", "version");
const skip = !built && !go ? "`go` is not installed and dist-wasm/ is not built" : undefined;

const kustomizeCli: [string, string[]] | undefined = has("kustomize", "version")
  ? ["kustomize", ["build"]]
  : has("kubectl", "version", "--client")
    ? ["kubectl", ["kustomize"]]
    : undefined;
const helmCli = has("helm", "version");

/** Every file under `dir`, as the page holds a picked folder. */
function read(dir: string, into: Record<string, string> = {}): Record<string, string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) read(p, into);
    else into[p] = readFileSync(p, "utf8");
  }
  return into;
}

describe.skipIf(skip)(`folder page renderers${skip ? ` (skipped: ${skip})` : ""}`, () => {
  beforeAll(async () => {
    const stale = !built || (go && Math.max(...sources.map((f) => statSync(f).mtimeMs)) > statSync(join(dist, "versions.json")).mtimeMs);
    if (stale) execFileSync(process.execPath, ["--import", "tsx", script], { cwd: root, stdio: "inherit" });
    runInThisContext(readFileSync(join(dist, "wasm_exec.js"), "utf8"));
    const Go = (globalThis as unknown as { Go: GoConstructor }).Go;
    // The page fetches from its own origin; here the same names are read from dist-wasm/.
    vi.stubGlobal("fetch", async (url: string) => new Response(readFileSync(join(dist, basename(url)))));
    await Promise.all([loadGoWasm("kustomize.wasm.gz", Go), loadGoWasm("helm.wasm.gz", Go)]);
    await loadGoWasm("helm.wasm.gz", Go);
  }, 600_000);
  afterAll(() => vi.unstubAllGlobals());

  describe("kustomize", () => {
    for (const rel of ["example-k8s/overlays/dev", "wasm/kustomize/testdata/overlay"]) {
      it.skipIf(!kustomizeCli)(`prints what ${kustomizeCli?.[0] ?? "kustomize (not installed)"} prints for ${rel}`, () => {
        const dir = join(root, rel);
        const [bin, args] = kustomizeCli!;
        const files = read(join(root, rel.startsWith("example-k8s") ? "example-k8s" : "wasm/kustomize/testdata"));
        expect(kustomizeBuild(files, dir)).toBe(execFileSync(bin, [...args, dir], { encoding: "utf8" }));
      });
    }

    const build = (files: WasmFiles, enableHelm = false) => () => kustomizeBuild(files, "/w", { enableHelm });
    const kustomization = (body: string, more: WasmFiles = {}): WasmFiles => ({ "/w/kustomization.yaml": body, ...more });

    it("refuses remote bases and resources", () => {
      const git = "https://github.com/kubernetes-sigs/kustomize//examples/helloWorld?ref=v1.0.6";
      expect(build(kustomization(`resources:\n- ${git}\n`))).toThrow(`remote base ${git} is not fetched in a page`);
      expect(build(kustomization("components:\n- git@example.com:org/repo.git//c\n"))).toThrow("remote base git@example.com:org/repo.git//c is not fetched");
      expect(build(kustomization("resources:\n- https://example.com/a.yaml\n"))).toThrow("remote resource https://example.com/a.yaml is not fetched in a page");
      expect(build(kustomization("patches:\n- path: https://example.com/p.yaml\n"))).toThrow("remote resource https://example.com/p.yaml is not fetched in a page");
      const nested = kustomization("resources:\n- base\n", { "/w/base/kustomization.yaml": "resources:\n- https://example.com/b.yaml\n" });
      expect(build(nested)).toThrow("remote resource https://example.com/b.yaml");
    });

    it("refuses plugins and KRM functions", () => {
      const generator = (meta: string) => kustomization("generators:\n- g.yaml\n", { "/w/g.yaml": `apiVersion: example.com/v1\nkind: Gen\nmetadata:\n  name: g\n${meta}` });
      const refusal = "exec and containerized plugins and KRM functions are not run in a page";
      expect(build(generator(""))).toThrow(refusal);
      expect(build(generator("  annotations:\n    config.kubernetes.io/function: |\n      container:\n        image: example/fn:1\n"))).toThrow(refusal);
      expect(build(generator("  annotations:\n    config.kubernetes.io/function: |\n      exec:\n        path: ./fn.sh\n"))).toThrow(refusal);
    });

    it("refuses Helm chart inflation", () => {
      const files = kustomization("helmCharts:\n- name: redis\n  repo: https://example.com/charts\n  version: 1.0.0\n");
      expect(build(files, true)).toThrow("helmCharts in /w/kustomization.yaml (redis) is not inflated in a page");
      // Without the flag kustomize says so itself, in the words chant's reader looks for.
      expect(build(files)).toThrow("must specify --enable-helm");
    });

    it("builds a folder whose names have spaces and quotes", () => {
      const files = {
        "/my folder (2)/notes @ home.md": "x",
        "/my folder (2)/a'b/kustomization.yaml": "resources: [n s.yaml]\n",
        "/my folder (2)/a'b/n s.yaml": "apiVersion: v1\nkind: Namespace\nmetadata:\n  name: a\n",
      };
      expect(kustomizeBuild(files, "/my folder (2)/a'b")).toContain("name: a");
    });

    it("answers a broken folder with an error and keeps working", () => {
      expect(build({})).toThrow();
      expect(build(kustomization("resources: [missing.yaml]\n"))).toThrow(/missing\.yaml/);
      expect(build(kustomization("resources: [a.yaml]\n", { "/w/a.yaml": "apiVersion: v1\nkind: Namespace\nmetadata:\n  name: a\n" }))()).toContain("name: a");
    });
  });

  describe("helm", () => {
    const chart = join(root, "wasm/helm/testdata/demo");
    const files = (): Record<string, string> => read(chart);

    it.skipIf(!helmCli)(`prints what helm template prints${helmCli ? "" : " (skipped: `helm` is not installed)"}`, () => {
      expect(helmTemplate(files(), chart)).toBe(execFileSync("helm", ["template", "demo", chart], { encoding: "utf8" }));
    });

    // The fixture above names neither version, so a `helm` of another release compares equal.
    it("answers .Capabilities as a release build of the Helm it is compiled from does", () => {
      const { helm, kubernetes } = JSON.parse(readFileSync(join(dist, "versions.json"), "utf8")) as { helm: string; kubernetes: string };
      const probe = "v: {{ .Capabilities.HelmVersion.Version }} {{ .Capabilities.KubeVersion.Version }}\n";
      expect(helmTemplate({ ...files(), [`${chart}/templates/v.yaml`]: probe }, chart)).toContain(`v: ${helm} ${kubernetes}.0`);
    });

    it("renders the subchart, helpers, values and hooks, and no NOTES or ignored file", () => {
      const out = helmTemplate(files(), chart, { name: "rel", namespace: "ns" });
      expect(out).toContain("# Source: demo/charts/cache/templates/pvc.yaml");
      expect(out).toContain("storage: 64Mi");
      expect(out).toContain("name: rel-demo");
      expect(out).toContain("namespace: ns");
      expect(out).toContain("# Source: demo/templates/tests/ping.yaml");
      expect(out).not.toContain("Installed rel");
    });

    it("renders a subchart archive handed over as bytes", () => {
      const tgz = join(mkdtempSync(join(tmpdir(), "behold-wasm-chart-")), "cache-0.1.0.tgz");
      execFileSync("tar", ["-czf", tgz, "-C", join(chart, "charts"), "cache"], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
      const archived: WasmFiles = Object.fromEntries(Object.entries(files()).filter(([p]) => !p.startsWith(`${chart}/charts/`)));
      archived[`${chart}/charts/cache-0.1.0.tgz`] = new Uint8Array(readFileSync(tgz));
      expect(helmTemplate(archived, chart)).toBe(helmTemplate(files(), chart));
      archived[`${chart}/charts/cache-0.1.0.tgz`] = "text";
      expect(() => helmTemplate(archived, chart)).toThrow("pass its bytes as a Uint8Array");
    });

    it("refuses a dependency that is not vendored", () => {
      const without = Object.fromEntries(Object.entries(files()).filter(([p]) => !p.startsWith(`${chart}/charts/`)));
      expect(() => helmTemplate(without, chart)).toThrow("chart dependencies are not fetched in a page: cache");
    });

    it("answers a broken chart with an error and keeps working", () => {
      expect(() => helmTemplate({}, "/nowhere")).toThrow("there are no files in the chart directory /nowhere");
      expect(() => helmTemplate({ ...files(), [`${chart}/templates/bad.yaml`]: "{{ fail \"boom\" }}" }, chart)).toThrow("boom");
      const schema = '{"$ref": "https://example.com/schema.json"}';
      expect(() => helmTemplate({ ...files(), [`${chart}/values.schema.json`]: schema }, chart)).toThrow("external schema $ref resolution is not supported");
      expect(helmTemplate(files(), chart)).toContain("kind: Deployment");
    });
  });
});
