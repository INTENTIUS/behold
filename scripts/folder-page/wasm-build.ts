/**
 * Build the folder page's renderers: kustomize's and Helm's own libraries
 * compiled to WebAssembly (wasm/kustomize, wasm/helm).
 *
 *   npx tsx scripts/folder-page/wasm-build.ts [--out <dir>]    default dist-wasm/
 *
 * Writes kustomize.wasm.gz, helm.wasm.gz, wasm_exec.js (Go's browser glue,
 * from the toolchain that built them) and versions.json. Needs `go`; the
 * go.mod files name the toolchain, which `go` downloads when it is older.
 * Exits 2 without `go`.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const at = process.argv.indexOf("--out");
const out = resolve(at > 0 ? process.argv[at + 1]! : join(root, "dist-wasm"));
const env = { ...process.env, GOOS: "js", GOARCH: "wasm", CGO_ENABLED: "0", GOFLAGS: "", GOWORK: "off" };

function go(cwd: string, ...args: string[]): string {
  return execFileSync("go", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
}

try {
  execFileSync("go", ["version"], { stdio: "ignore" });
} catch {
  console.error("wasm-build: `go` is not installed (or not on PATH). Install Go 1.25 or later and run it again.");
  process.exit(2);
}

/** The version go.mod pins for a module. */
const pinned = (dir: string, mod: string): string => go(dir, "list", "-m", "-f", "{{.Version}}", mod);

const kustomizeDir = join(root, "wasm/kustomize");
const helmDir = join(root, "wasm/helm");
const api = pinned(kustomizeDir, "sigs.k8s.io/kustomize/api");
const helm = pinned(helmDir, "helm.sh/helm/v3");
// What Helm's and kustomize's release builds stamp with -ldflags, so that
// .Capabilities and the managed-by label read as theirs do. The kustomize CLI
// that carries api v0.21.N is v5.8.N.
const [, clientMajor, clientMinor] = /^v(\d+)\.(\d+)\./.exec(pinned(helmDir, "k8s.io/client-go"))!;
const caps = "helm.sh/helm/v3/pkg/chartutil";
const ldflags = {
  kustomize: ["-X", `sigs.k8s.io/kustomize/api/provenance.version=kustomize/v5.8.${api.split(".")[2]}`],
  helm: [
    "-X", `helm.sh/helm/v3/internal/version.version=${helm}`,
    "-X", `${caps}.k8sVersionMajor=${Number(clientMajor) + 1}`,
    "-X", `${caps}.k8sVersionMinor=${clientMinor}`,
  ],
};

mkdirSync(out, { recursive: true });
// The uncompressed builds, which the page does not serve.
const work = join(root, "node_modules/.cache/folder-page-wasm");
mkdirSync(work, { recursive: true });
const sha256: Record<string, string> = {};
// -gcflags=all=-l (no inlining) takes a fifth off the gzipped Helm build.
for (const [tool, dir] of [["kustomize", kustomizeDir], ["helm", helmDir]] as const) {
  const wasm = join(work, `${tool}.wasm`);
  go(dir, "build", "-trimpath", "-buildvcs=false", "-mod=readonly", "-gcflags=all=-l", `-ldflags=-s -w ${ldflags[tool].join(" ")}`, "-o", wasm, ".");
  const gz = gzipSync(readFileSync(wasm), { level: 9 });
  writeFileSync(join(out, `${tool}.wasm.gz`), gz);
  sha256[`${tool}.wasm.gz`] = createHash("sha256").update(gz).digest("hex");
  console.log(`${tool}.wasm  ${statSync(wasm).size} bytes, gzipped ${gz.length}`);
}

// Read and write rather than copy: a downloaded toolchain's files are read-only, and a copy would keep that.
writeFileSync(join(out, "wasm_exec.js"), readFileSync(join(go(helmDir, "env", "GOROOT"), "lib/wasm/wasm_exec.js")));
const versions = {
  go: go(helmDir, "env", "GOVERSION"),
  kustomizeApi: api,
  helm,
  kubernetes: `v${Number(clientMajor) + 1}.${clientMinor}`,
  sha256,
};
writeFileSync(join(out, "versions.json"), `${JSON.stringify(versions, null, 2)}\n`);
console.log(`go ${versions.go}, kustomize api ${api}, helm ${helm} -> ${out}`);
