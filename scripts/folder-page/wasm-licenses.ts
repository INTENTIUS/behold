/**
 * behold#1345: licenses/kustomize-helm-wasm-LICENSES.txt: the licence and
 * notice files of every Go module compiled into kustomize.wasm.gz and
 * helm.wasm.gz, and of Go itself, whose runtime they hold. Read from the module
 * cache the build filled.
 *
 *   npx tsx scripts/folder-page/wasm-licenses.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const env = { ...process.env, GOOS: "js", GOARCH: "wasm", GOPROXY: "off", GOFLAGS: "-mod=readonly" };
const modules = new Map<string, string>();
for (const tool of ["kustomize", "helm"]) {
  const out = execFileSync("go", ["list", "-deps", "-f", "{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}}\t{{.Dir}}{{end}}{{end}}", "."], { cwd: join(ROOT, "wasm", tool), env, encoding: "utf8" });
  for (const line of new Set(out.split("\n").filter(Boolean))) {
    const [name, dir] = line.split("\t") as [string, string];
    modules.set(name, dir);
  }
}
// Some installs keep Go's LICENSE in the directory above GOROOT.
const goroot = execFileSync("go", ["env", "GOROOT"], { encoding: "utf8" }).trim();
modules.set("The Go programming language", existsSync(join(goroot, "LICENSE")) ? goroot : dirname(goroot));
const texts = new Map<string, string[]>();
const none: string[] = [];
for (const [name, dir] of [...modules].sort(([a], [b]) => (a < b ? -1 : 1))) {
  // A module of a larger repository can keep its licence in the module's own root only.
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice|patents)/i.test(f) && !/\.go$/.test(f)).sort() : [];
  if (!files.some((f) => /^(licen[cs]e|copying)/i.test(f))) none.push(name);
  for (const f of files) {
    const text = readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim();
    texts.set(text, [...(texts.get(text) ?? []), `${name} (${f})`]);
  }
}
const rule = "=".repeat(78);
const head = `The kustomize and Helm renderers of the folder page (kustomize.wasm.gz, helm.wasm.gz)\nhold compiled code of the ${modules.size} projects below. Each licence or notice text\nfollows the projects it is of.\n`;
writeFileSync(join(ROOT, "licenses", "kustomize-helm-wasm-LICENSES.txt"), `${head}\n${[...texts].map(([t, of]) => `${rule}\n${of.join("\n")}\n${rule}\n\n${t}\n`).join("\n")}`);
process.stdout.write(`${modules.size} modules, ${texts.size} texts${none.length ? `; with no licence file: ${none.join(", ")}` : ""}\n`);
