/**
 * behold#1319: check the folder page bundle, and the page it serves.
 *
 *   just folder-page-check                       dist-folder-page/, served by scripts/serve-static.mjs
 *   just folder-page-check --offline             the bundle's files only, no server and no browser
 *   just folder-page-check --serve wrangler      served by `wrangler dev`, as the Worker will be
 *   just folder-page-check --url https://behold.intentius.workers.dev
 *                                                the deployed Worker (its files compared with dist-folder-page/ when that is here)
 *   npx tsx scripts/folder-page/check.ts [<dir>] [--offline] [--serve static|wrangler] [--url <url>] [--port <n>]
 *
 * Three parts, each printing a verdict line per check:
 *
 *  1. The bundle (needs the folder): folder.js's size minified and gzipped,
 *     main.wasm.gz byte-identical to the pinned parser's, the folder's size
 *     and every file under Cloudflare's 25 MiB, no Node built-in left in
 *     folder.js (rebundled, naming the chain), and no file-writing API in it.
 *  2. The files as served: each answers 200 with its type, the deploy config
 *     is not served, and every answer carries the content security policy,
 *     `nosniff` and `no-referrer`.
 *  3. The page: headless Chrome (the shot launcher's) picks a temp copy of
 *     src/__fixtures__/terraform-estate and the drawn cards and edges are
 *     compared with the golden from `behold serve`. Every request must be a
 *     GET for a file of the bundle, with no query and no body, answered 200;
 *     none may go to /api/. A page error or a policy violation fails it.
 *  4. The Policy tab (behold#1323): a copy of src/__fixtures__/folder-policy
 *     is picked, policy-sets.js is not requested until the saved plan
 *     plans/dev.json is checked, and the check rings the denied card and
 *     lists the findings serve's Policy tab gives (its golden).
 *  5. A person's own policy (behold#1324): a copy of
 *     src/__fixtures__/folder-own-policy is picked, and its saved plan is
 *     checked with policies/deny, a TypeScript policy. own-policy.js,
 *     policy-build.js and esbuild.wasm.gz are not requested before, the
 *     policy runs in the sandboxed frame, and the findings are serve's (the
 *     golden). The bundle part holds sandbox.html's own policy, its script's
 *     hash, and the page's rule unchanged.
 *  6. The graph database pane and a demo link: `?demo=<name>` draws the first
 *     demo of the bundle with no pick, none of the pane's files is requested
 *     until the pane opens, and a question and a typed Cypher query answer
 *     rows. The bundle part holds the engine to the installed package's bytes
 *     and its worker to its own policy.
 *
 * Exits 0 when every line passed, 1 when one failed, 2 when it could not run.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { findWasmCore } from "../../src/graph-db/export-graphdb.ts";
import { launchShotBrowser } from "../../src/shot.ts";
import { resolvedPackage } from "../../src/terraform-member.ts";
import { gunzipSync } from "node:zlib";
import { AUDIT_JS } from "../../src/folder-page/audit.ts";
import { PROJECT_BUILD_JS, PROJECT_JS, PROJECT_LIB_DIR } from "../../src/folder-page/project-names.ts";
import { HELM_WASM_GZ, KUSTOMIZE_WASM_GZ, RENDER_JS } from "../../src/folder-page/render.ts";
import {
  DEFAULT_OUT,
  ESBUILD_WASM,
  DEMOS_DIR,
  ESBUILD_WASM_GZ,
  FOLDER_GRAPH_JS,
  GRAPH_ONLY_FILES,
  GRAPH_PANE_JS,
  GRAPH_WORKER_CSP,
  LBUG_MODULE_FILE,
  LBUG_WORKER_FILE,
  FOLDER_JS,
  FOLDER_PAGE_CSP,
  HCL_PARSER,
  FLAG_JS,
  LIMITS,
  OWN_POLICY_JS,
  POLICY_BUILD_JS,
  POLICY_SETS_JS,
  SANDBOX_HTML,
  SANDBOX_PATH,
  WASM_GZ,
  WRANGLER_VERSION,
  WRITE_APIS,
  bundleFolderJs,
  bundleGraphPaneJs,
  bundlePolicySetsJs,
  headersFile,
  sandboxCsp,
} from "./bundle.ts";
import { OWN_POLICY_GOLDEN, POLICY_GOLDEN, readGolden, readOwnPolicyGolden, readPolicyGolden, type Finding } from "./golden.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const FIXTURE = { name: "terraform-estate", dir: join(ROOT, "src", "__fixtures__", "terraform-estate") };

/** In the bundle folder for the deploy, never served. */
export const NOT_SERVED = ["wrangler.jsonc", ".assetsignore", "_headers"] as const;

export interface Verdict {
  ok: boolean;
  line: string;
}
const pass = (line: string): Verdict => ({ ok: true, line });
const fail = (line: string): Verdict => ({ ok: false, line });
export const verdictText = (v: Verdict) => `${v.ok ? "ok  " : "FAIL"}  ${v.line}`;

const kb = (n: number) => `${(n / 1000).toFixed(1)} KB`;
const mb = (n: number) => `${(n / 1000 / 1000).toFixed(2)} MB`;

/** The type a served file must carry, by its extension; undefined where any type will do. */
export function expectedType(path: string): RegExp | undefined {
  const types: Record<string, RegExp> = { ".html": /^text\/html/, ".js": /javascript/, ".css": /^text\/css/, ".json": /json/, ".svg": /^image\/svg\+xml/, ".png": /^image\/png/, ".gz": /gzip/ };
  return types[extname(path)];
}

/** Every file of the bundle a visitor can be served, relative and POSIX. */
export function servedFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split("\\").join("/"));
    }
  };
  walk(dir);
  return out.filter((f) => !(NOT_SERVED as readonly string[]).includes(f.split("/")[0]!)).sort();
}

/** The policy's directives as a map, to compare two policies whatever their order or spacing. */
export function cspDirectives(csp: string): Map<string, string> {
  return new Map(
    csp
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...v]) => [name!.toLowerCase(), v.join(" ")]),
  );
}
export function sameCsp(a: string | null, b: string): boolean {
  if (!a) return false;
  const x = cspDirectives(a);
  const y = cspDirectives(b);
  return x.size === y.size && [...y].every(([k, v]) => x.get(k) === v);
}

/** Part 1: the bundle on disk. */
export async function checkBundle(dir: string): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const js = readFileSync(join(dir, FOLDER_JS));
  const gz = gzipSync(js, { level: 9 }).length;
  const every = readFileSync(join(dir, FLAG_JS), "utf8").includes('"every":true');
  const [jsMost, gzMost] = every ? [LIMITS.folderJsEveryMinified, LIMITS.folderJsEveryGzipped] : [LIMITS.folderJsMinified, LIMITS.folderJsGzipped];
  out.push(
    js.length <= jsMost && gz <= gzMost
      ? pass(`${FOLDER_JS} is ${kb(js.length)} minified and ${kb(gz)} gzipped (at most ${kb(jsMost)} and ${kb(gzMost)})`)
      : fail(`${FOLDER_JS} is ${kb(js.length)} minified and ${kb(gz)} gzipped, over ${kb(jsMost)} or ${kb(gzMost)}`),
  );
  const parser = resolvedPackage(HCL_PARSER, join(ROOT, "src"));
  const wasm = readFileSync(join(dir, WASM_GZ));
  const pinned = parser ? readFileSync(join(parser.dir, WASM_GZ)) : undefined;
  out.push(
    pinned && wasm.equals(pinned) && wasm.length <= LIMITS.wasm
      ? pass(`${WASM_GZ} is ${HCL_PARSER} ${parser!.version}'s, byte for byte, ${mb(wasm.length)} (at most ${mb(LIMITS.wasm)})`)
      : fail(`${WASM_GZ} is ${mb(wasm.length)}${pinned && !wasm.equals(pinned) ? `, not the bytes of ${HCL_PARSER} ${parser!.version}'s` : !pinned ? `; ${HCL_PARSER} is not installed to compare with` : ""}`),
  );
  const all = [...servedFiles(dir), ...NOT_SERVED.filter((f) => existsSync(join(dir, f)))];
  const sizes = all.map((f) => ({ f, bytes: statSync(join(dir, f)).size }));
  // The graph database's files and the demos have ceilings of their own (checkGraphFiles).
  const onDemand = (f: string) => f.startsWith(`${PROJECT_LIB_DIR}/`) || [PROJECT_JS, PROJECT_BUILD_JS, AUDIT_JS, RENDER_JS, HELM_WASM_GZ, KUSTOMIZE_WASM_GZ].includes(f);
  const later = sizes.filter((x) => onDemand(x.f)).reduce((s, x) => s + x.bytes, 0);
  if (every) out.push(later <= LIMITS.onDemand ? pass(`what a chart, a kustomization, a chant project or an audit loads is ${mb(later)} (at most ${mb(LIMITS.onDemand)})`) : fail(`what a chart, a kustomization, a chant project or an audit loads is ${mb(later)}, over ${mb(LIMITS.onDemand)}`));
  const apart = (f: string) => onDemand(f) || (GRAPH_ONLY_FILES as readonly string[]).includes(f) || f.startsWith(`${DEMOS_DIR}/`);
  const rest = sizes.filter((x) => !apart(x.f));
  const total = rest.reduce((s, x) => s + x.bytes, 0);
  const ownFiles: string[] = [OWN_POLICY_JS, POLICY_BUILD_JS, ESBUILD_WASM_GZ, SANDBOX_HTML];
  const withoutOwn = rest.filter((x) => !ownFiles.includes(x.f)).reduce((s, x) => s + x.bytes, 0);
  const largest = [...sizes].sort((a, b) => b.bytes - a.bytes)[0]!;
  // A reader of every folder is a larger folder.js, by as much as its own ceiling is higher.
  const [ownMost, most] = [LIMITS.directoryWithOwnPolicies, LIMITS.directory].map((n) => n + jsMost - LIMITS.folderJsMinified) as [number, number];
  const over = sizes.filter((x) => x.bytes >= LIMITS.asset);
  out.push(
    withoutOwn <= most && total <= ownMost && !over.length
      ? pass(`the folder, the graph database and the demos left out, is ${mb(total)} in ${rest.length} files, ${mb(withoutOwn)} without the own-policy files (at most ${mb(ownMost)} and ${mb(most)}); the largest, ${largest.f}, is ${mb(largest.bytes)}, under Cloudflare's 25 MiB`)
      : fail(`the folder is ${mb(total)}, ${mb(withoutOwn)} without the own-policy files${over.length ? `; over 25 MiB: ${over.map((x) => x.f).join(", ")}` : `, over ${mb(ownMost)} or ${mb(most)}`}`),
  );
  const rebuilt = await bundleFolderJs(ROOT);
  out.push(rebuilt.nodeImports.length ? fail(`${FOLDER_JS} imports Node built-ins:\n      ${rebuilt.nodeImports.join("\n      ")}`) : pass(`no Node built-in is left in ${FOLDER_JS} (rebundled from src/folder-page/main.ts)`));
  const text = js.toString("utf8");
  const writes = WRITE_APIS.filter((w) => text.includes(w));
  out.push(writes.length ? fail(`${FOLDER_JS} names a file-writing API: ${writes.join(", ")}`) : pass(`${FOLDER_JS} names none of ${WRITE_APIS.join(", ")}`));
  // behold#1323: the policy worker, a file of its own.
  const sets = readFileSync(join(dir, POLICY_SETS_JS));
  const setsGz = gzipSync(sets, { level: 9 }).length;
  out.push(
    sets.length <= LIMITS.policySetsMinified && setsGz <= LIMITS.policySetsGzipped
      ? pass(`${POLICY_SETS_JS} is ${kb(sets.length)} minified and ${kb(setsGz)} gzipped (at most ${kb(LIMITS.policySetsMinified)} and ${kb(LIMITS.policySetsGzipped)})`)
      : fail(`${POLICY_SETS_JS} is ${kb(sets.length)} minified and ${kb(setsGz)} gzipped, over ${kb(LIMITS.policySetsMinified)} or ${kb(LIMITS.policySetsGzipped)}`),
  );
  const setsRebuilt = await bundlePolicySetsJs(ROOT);
  out.push(setsRebuilt.nodeImports.length ? fail(`${POLICY_SETS_JS} imports Node built-ins:\n      ${setsRebuilt.nodeImports.join("\n      ")}`) : pass(`no Node built-in is left in ${POLICY_SETS_JS} (rebundled from src/folder-page/policy-worker.ts)`));
  const setsText = sets.toString("utf8");
  const setsWrites = [...WRITE_APIS, "eval(", "new Function"].filter((w) => setsText.includes(w));
  out.push(setsWrites.length ? fail(`${POLICY_SETS_JS} names ${setsWrites.join(", ")}`) : pass(`${POLICY_SETS_JS} names no file-writing API, no eval( and no new Function`));
  out.push(...checkOwnPolicyFiles(dir));
  out.push(...(await checkGraphFiles(dir)));
  return out;
}

/** The graph database pane's files and the demos: sizes, the engine's bytes, and that no demo file is unlisted. */
export async function checkGraphFiles(dir: string): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const js = readFileSync(join(dir, GRAPH_PANE_JS));
  const gz = gzipSync(js, { level: 9 }).length;
  const size = `${GRAPH_PANE_JS} is ${kb(js.length)} minified and ${kb(gz)} gzipped`;
  out.push(js.length <= LIMITS.graphPaneMinified && gz <= LIMITS.graphPaneGzipped ? pass(`${size} (at most ${kb(LIMITS.graphPaneMinified)} and ${kb(LIMITS.graphPaneGzipped)})`) : fail(`${size}, over ${kb(LIMITS.graphPaneMinified)} or ${kb(LIMITS.graphPaneGzipped)}`));
  const rebuilt = await bundleGraphPaneJs(ROOT);
  const text = js.toString("utf8");
  const writes = WRITE_APIS.filter((w) => text.includes(w));
  out.push(
    rebuilt.nodeImports.length || writes.length
      ? fail(`${GRAPH_PANE_JS} ${[...rebuilt.nodeImports.map((n) => `imports ${n}`), ...writes.map((w) => `names ${w}`)].join("; ")}`)
      : pass(`no Node built-in is left in ${GRAPH_PANE_JS} (rebundled from src/folder-page/graph.ts), and it names no file-writing API`),
  );
  const core = findWasmCore();
  for (const [f, from, most] of [[LBUG_MODULE_FILE, core.module, LIMITS.lbugModule], [LBUG_WORKER_FILE, core.worker, LIMITS.lbugWorker]] as const) {
    const bytes = readFileSync(join(dir, f));
    const same = bytes.equals(readFileSync(from));
    out.push(same && bytes.length <= most ? pass(`${f} is LadybugDB ${core.version}'s, byte for byte, ${mb(bytes.length)} (at most ${mb(most)})`) : fail(`${f} is ${mb(bytes.length)}${same ? `, over ${mb(most)}` : `, not the bytes of LadybugDB ${core.version}'s`}`));
  }
  const demos = demoNames(dir);
  const files = servedFiles(dir).filter((f) => f.startsWith(`${DEMOS_DIR}/`));
  const total = files.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
  const listed = new Set(demos.flatMap((d) => [`${DEMOS_DIR}/${d}/index.json`, ...demoIndex(dir, d).files.filter((f) => !f.nameOnly).map((f) => `${DEMOS_DIR}/${d}/${f.path}`)]));
  const loose = files.filter((f) => !listed.has(f));
  out.push(
    !loose.length && listed.size === files.length && total <= LIMITS.demos
      ? pass(`${demos.length} demo(s) (${demos.join(", ")}) are ${kb(total)} in ${files.length} files (at most ${mb(LIMITS.demos)}), each named in its index.json`)
      : fail(`the demos are ${kb(total)} (at most ${mb(LIMITS.demos)})${loose.length ? `, with files no index.json names: ${loose.slice(0, 5).join(", ")}` : listed.size !== files.length ? ", and an index.json names a file that is not there" : ""}`),
  );
  return out;
}

/** The demos a bundle holds, in the order its page lists them. */
export function demoNames(dir: string): string[] {
  const m = /__BEHOLD_FOLDER__ = (\{.*\});/.exec(readFileSync(join(dir, "folder-flag.js"), "utf8"));
  return ((JSON.parse(m![1]!) as { demos?: Array<{ name: string }> }).demos ?? []).map((d) => d.name);
}
const demoIndex = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, DEMOS_DIR, name, "index.json"), "utf8")) as { folder: string; files: Array<{ path: string; bytes: number; nameOnly?: boolean }> };

/** The inline script of sandbox.html and its sha256, as its policy names it. */
export function sandboxScriptHash(html: string): string | undefined {
  const m = /<script>([\s\S]*)<\/script>/.exec(html);
  return m ? createHash("sha256").update(m[1]!, "utf8").digest("base64") : undefined;
}

/** behold#1324: the files a person's own policies need: sizes, esbuild's bytes, the frame's policy and the page's unchanged. */
export function checkOwnPolicyFiles(dir: string): Verdict[] {
  const out: Verdict[] = [];
  const own = readFileSync(join(dir, OWN_POLICY_JS));
  out.push(own.length <= LIMITS.ownPolicyJsMinified ? pass(`${OWN_POLICY_JS} is ${kb(own.length)} minified (at most ${kb(LIMITS.ownPolicyJsMinified)})`) : fail(`${OWN_POLICY_JS} is ${kb(own.length)} minified, over ${kb(LIMITS.ownPolicyJsMinified)}`));
  const builder = readFileSync(join(dir, POLICY_BUILD_JS));
  const builderGz = gzipSync(builder, { level: 9 }).length;
  out.push(
    builder.length <= LIMITS.policyBuildMinified && builderGz <= LIMITS.policyBuildGzipped
      ? pass(`${POLICY_BUILD_JS} is ${kb(builder.length)} minified and ${kb(builderGz)} gzipped (at most ${kb(LIMITS.policyBuildMinified)} and ${kb(LIMITS.policyBuildGzipped)})`)
      : fail(`${POLICY_BUILD_JS} is ${kb(builder.length)} minified and ${kb(builderGz)} gzipped, over ${kb(LIMITS.policyBuildMinified)} or ${kb(LIMITS.policyBuildGzipped)}`),
  );
  const pkg = resolvedPackage(ESBUILD_WASM, join(ROOT, "src"));
  const gz = readFileSync(join(dir, ESBUILD_WASM_GZ));
  const same = pkg ? gunzipSync(gz).equals(readFileSync(join(pkg.dir, "esbuild.wasm"))) : false;
  out.push(
    same && gz.length <= LIMITS.esbuildWasmGz
      ? pass(`${ESBUILD_WASM_GZ} inflates to ${ESBUILD_WASM} ${pkg!.version}'s esbuild.wasm, byte for byte, and is ${mb(gz.length)} (at most ${mb(LIMITS.esbuildWasmGz)})`)
      : fail(`${ESBUILD_WASM_GZ} is ${mb(gz.length)}${same ? `, over ${mb(LIMITS.esbuildWasmGz)}` : `, and does not inflate to the installed ${ESBUILD_WASM}'s esbuild.wasm`}`),
  );
  const hash = sandboxScriptHash(readFileSync(join(dir, SANDBOX_HTML), "utf8"));
  const headers = readFileSync(join(dir, "_headers"), "utf8");
  const pageRule = headers.split(`\n/${SANDBOX_PATH}\n`)[0]!;
  const loosened = ["'unsafe-eval'", "blob:"].filter((w) => pageRule.includes(w));
  out.push(
    hash && headers === headersFile(hash) && !loosened.length
      ? pass(`_headers gives /${SANDBOX_PATH} its own policy (${sandboxCsp(hash).split("; ").slice(1, 4).join("; ")}, and the rest), allowing ${SANDBOX_HTML}'s one script by its hash; the page's rule is unchanged, with no 'unsafe-eval' and no blob:`)
      : fail(`_headers is not the page's rule with /${SANDBOX_PATH}'s own after it${loosened.length ? `; the page's rule names ${loosened.join(", ")}` : ""}${hash ? "" : `; ${SANDBOX_HTML} holds no inline script`}`),
  );
  const builderText = builder.toString("utf8");
  const writes = WRITE_APIS.filter((w) => builderText.includes(w) || own.toString("utf8").includes(w));
  out.push(writes.length ? fail(`${POLICY_BUILD_JS} or ${OWN_POLICY_JS} names a file-writing API: ${writes.join(", ")}`) : pass(`${POLICY_BUILD_JS} and ${OWN_POLICY_JS} name no file-writing API`));
  return out;
}

/** Part 2: every file as served. With `dir`, the list and the bytes are the bundle's. */
export async function checkFiles(base: string, dir: string | null): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const list = dir ? servedFiles(dir) : ["index.html", FOLDER_JS, POLICY_SETS_JS, OWN_POLICY_JS, POLICY_BUILD_JS, ESBUILD_WASM_GZ, SANDBOX_HTML, FOLDER_GRAPH_JS, GRAPH_PANE_JS, LBUG_MODULE_FILE, LBUG_WORKER_FILE, "folder-flag.js", "folder-mode.js", "app.js", "wasm_exec.js", WASM_GZ];
  // behold#1324: the frame is served at /sandbox, under its own policy; sandbox.html redirects there.
  let frameHash: string | undefined;
  let frameHeaded = false;
  let workerHeaded = false;
  const bad: string[] = [];
  let headed = 0;
  for (const f of list) {
    // behold#1324: the frame is asked for where the page asks for it; Cloudflare redirects sandbox.html there.
    const url = new URL(f === "index.html" ? "" : f === SANDBOX_HTML ? SANDBOX_PATH : f, base).href;
    const res = await fetch(url, { headers: { "accept-encoding": "identity" } }).catch((e: Error) => e);
    if (res instanceof Error) {
      bad.push(`${f}: ${res.message}`);
      continue;
    }
    const body = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get("content-type") ?? "";
    const want = expectedType(f);
    if (res.status !== 200) bad.push(`${f} answered ${res.status}`);
    else if (want && !want.test(type)) bad.push(`${f} is served as "${type}"`);
    else if (dir && !body.equals(readFileSync(join(dir, f)))) bad.push(`${f}: ${body.length} bytes served, not the bundle's`);
    if (f === SANDBOX_HTML) {
      frameHash = sandboxScriptHash(body.toString("utf8"));
      frameHeaded = !!frameHash && sameCsp(res.headers.get("content-security-policy"), sandboxCsp(frameHash)) && res.headers.get("x-content-type-options") === "nosniff";
      if (frameHeaded) headed++;
      continue;
    }
    if (f === LBUG_WORKER_FILE) {
      workerHeaded = sameCsp(res.headers.get("content-security-policy"), GRAPH_WORKER_CSP) && res.headers.get("x-content-type-options") === "nosniff";
      if (workerHeaded) headed++;
      continue;
    }
    if (sameCsp(res.headers.get("content-security-policy"), FOLDER_PAGE_CSP) && res.headers.get("x-content-type-options") === "nosniff" && res.headers.get("referrer-policy") === "no-referrer") headed++;
  }
  out.push(
    frameHeaded
      ? pass(`GET /${SANDBOX_PATH} answers ${SANDBOX_HTML} with its own policy (${sandboxCsp(frameHash!).split("; ").slice(1, 4).join("; ")}, and the rest), and nosniff`)
      : fail(`GET /${SANDBOX_PATH} did not answer ${SANDBOX_HTML} with the frame's own policy`),
  );
  out.push(workerHeaded ? pass(`GET /${LBUG_WORKER_FILE} answers with its own policy (${GRAPH_WORKER_CSP}), and nosniff`) : fail(`GET /${LBUG_WORKER_FILE} did not answer with the graph database worker's own policy`));
  out.push(bad.length ? fail(`${bad.length} of ${list.length} files did not answer 200 with their type: ${bad.slice(0, 5).join("; ")}`) : pass(`${list.length} files answer 200 with their type${dir ? ", the bundle's bytes" : ""}`));
  for (const p of NOT_SERVED) {
    const res = await fetch(new URL(p, base)).catch(() => null);
    if (res) await res.arrayBuffer();
    out.push(res && res.status === 404 ? pass(`GET ${p} 404, not served`) : fail(`GET ${p} answered ${res ? res.status : "nothing"}; it should not be served`));
  }
  out.push(
    headed === list.length
      ? pass(`every answer carries its content security policy (the page's, ${FOLDER_PAGE_CSP.split(";")[1]!.trim()} and the rest, on every file but the frame's and the graph database worker's), nosniff and no-referrer`)
      : fail(`${list.length - headed} of ${list.length} answers came without the policy, nosniff or no-referrer; is _headers in the bundle?`),
  );
  return out;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = any;

export const CARDS = `[...new Set([...document.querySelectorAll("#graph [data-node-id]")].map((g) => g.getAttribute("data-node-id")))].sort()`;
export const EDGES = `[...new Set([...document.querySelectorAll("#graph [data-edge-from]")].map((g) => g.getAttribute("data-edge-from") + " -> " + g.getAttribute("data-edge-to")))].sort()`;

/** Poll `expr` in the page until `test` holds. waitForFunction compiles its predicate in the page, which the policy refuses. */
export async function until<T>(page: Page, expr: string, test: (v: T) => boolean, ms: number, what: string): Promise<T> {
  let last: T | undefined;
  for (const end = Date.now() + ms; Date.now() < end; ) {
    last = (await page.evaluate(expr)) as T;
    if (test(last)) return last;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`waited ${Math.round(ms / 1000)} s for ${what}; last saw ${JSON.stringify(last)?.slice(0, 300)}`);
}

/** One request the page made, as the checks read it. */
export interface Seen {
  method: string;
  url: string;
  body: string | null;
  /** The request's headers, as JSON, when recorded. */
  headers?: string;
  status?: number;
}

/** The keys the page's own address may carry: what a link to a demo, a check or a question says. No other request has a query. */
const ADDRESS_KEYS = new Set(["demo", "check", "ask", "node"]);

/** What is wrong with the page's requests: not a GET, a query (but {@link ADDRESS_KEYS} on the page's own address) or a body, not a file of the bundle, not 200, or an /api/ read. */
export function requestProblems(seen: readonly Seen[], origin: string, files: ReadonlySet<string> | null): string[] {
  const out: string[] = [];
  for (const r of seen) {
    if (r.url.startsWith("data:") || r.url.startsWith("blob:")) continue;
    const u = new URL(r.url);
    const path = u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname.slice(1));
    if (u.origin !== origin) out.push(`${r.url} leaves the page's origin`);
    else if (u.pathname.startsWith("/api/")) out.push(`${r.method} ${u.pathname} is a read of an API this page has none of`);
    else if (r.method !== "GET") out.push(`${r.method} ${u.pathname}`);
    else if (u.search && !(u.pathname === "/" && [...u.searchParams.keys()].every((k) => ADDRESS_KEYS.has(k)))) out.push(`GET ${u.pathname}${u.search} carries a query`);
    else if (r.body) out.push(`GET ${u.pathname} carries a body`);
    else if (files && !files.has(path) && !files.has(`${path}.html`)) out.push(`GET ${u.pathname} is not a file of the bundle`);
    else if (r.status !== undefined && r.status !== 200) out.push(`GET ${u.pathname} answered ${r.status}`);
  }
  return out;
}

/** Part 3: pick a copy of the fixture in headless Chrome and compare what is drawn with the golden. */
export async function checkPage(base: string, files: ReadonlySet<string> | null): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const golden = readGolden(FIXTURE.name);
  const parent = mkdtempSync(join(tmpdir(), "behold-folder-check-"));
  const copy = join(parent, FIXTURE.name);
  cpSync(FIXTURE.dir, copy, { recursive: true });
  const launched = await launchShotBrowser();
  const browser = launched.browser as unknown as { newContext(o?: object): Promise<any>; close(): Promise<void> };
  const origin = new URL(base).origin;
  const seen: Seen[] = [];
  const errors: string[] = [];
  const violations: string[] = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    context.on("request", (r: any) => seen.push({ method: r.method(), url: r.url(), body: r.postData() }));
    context.on("response", (r: any) => {
      const s = seen.find((x) => x.url === r.url() && x.status === undefined);
      if (s) s.status = r.status();
    });
    const page = await context.newPage();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    page.on("console", (m: { text(): string }) => {
      if (/content security policy/i.test(m.text())) violations.push(m.text());
    });
    // This check drives the phase 1 input; the directory picker is driven in src/folder-page.test.ts.
    await page.addInitScript(() => delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker);
    await page.addInitScript(() => {
      const v: string[] = [];
      (window as unknown as { __csp: string[] }).__csp = v;
      addEventListener("securitypolicyviolation", (e) => v.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#folder-input", { state: "attached", timeout: 30_000 });
    const t0 = Date.now();
    await page.setInputFiles("#folder-input", copy);
    const cards = await until<string[]>(page, CARDS, (c) => c.length > 0, 60_000, "the picked folder's cards");
    await new Promise((r) => setTimeout(r, 500));
    const drawn = (await page.evaluate(CARDS)) as string[];
    const edges = (await page.evaluate(EDGES)) as string[];
    const same = JSON.stringify(drawn) === JSON.stringify(golden.nodes) && JSON.stringify(edges) === JSON.stringify(golden.edges);
    out.push(
      same
        ? pass(`picking ${FIXTURE.name} drew its ${drawn.length} cards and ${edges.length} edges in ${((Date.now() - t0) / 1000).toFixed(1)} s, the golden from behold serve`)
        : fail(`picking ${FIXTURE.name} drew ${drawn.length} cards and ${edges.length} edges, not the golden's ${golden.nodes.length} and ${golden.edges.length}: ${JSON.stringify({ drawn, edges }).slice(0, 400)}`),
    );
    void cards;
    violations.push(...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])) as string[]));
    await context.close();
  } catch (e) {
    out.push(fail((e as Error).message));
  } finally {
    await browser.close();
    rmSync(parent, { recursive: true, force: true });
  }
  const problems = requestProblems(seen, origin, files);
  out.push(problems.length ? fail(`${problems.length} of ${seen.length} requests were not a plain GET of a bundle file: ${[...new Set(problems)].slice(0, 5).join("; ")}`) : pass(`${seen.length} requests, each a GET of a bundle file with no query and no body, answered 200; none to /api/`));
  out.push(errors.length ? fail(`${errors.length} page error(s): ${errors.slice(0, 3).join(" | ")}`) : pass("no page errors"));
  out.push(violations.length ? fail(`${violations.length} content security policy violation(s): ${[...new Set(violations)].slice(0, 3).join(" | ")}`) : pass("no content security policy violations"));
  return out;
}

/** behold#1323: the card the policy fixture's denial rings, and what the ring is. */
export const DENIED_CARD = `${POLICY_GOLDEN.fixture}/${POLICY_GOLDEN.fixture}/aws_db_instance.public`;
export const RINGED = `[...document.querySelectorAll('#graph [data-node-id][data-policy-mark="failed"]')].map((g) => g.getAttribute("data-node-id")).sort()`;
/** The Policy tab's findings, as the golden keeps them: a message's headline and its rest, code between backticks again. */
export const TAB_FINDINGS = `(() => {
  const words = (e) => [...e.childNodes].map((n) => (n.nodeName === "CODE" ? "\\u0060" + n.textContent + "\\u0060" : n.textContent)).join("");
  const rows = (kind) => [...document.querySelectorAll("#tab-policy .policy-block .policy-" + kind)].map((r) => ({
    rule: r.querySelector(".policy-rule") ? r.querySelector(".policy-rule").textContent : null,
    resource: r.querySelector(".policy-resource") ? r.querySelector(".policy-resource").textContent : null,
    message: [...r.querySelectorAll(".policy-message")].map(words).join(" "),
  }));
  return { denials: rows("denial"), warnings: rows("warning") };
})()`;

/** Open the Policy tab and click the saved plan `plan` among its picks. Waits for the pick to be offered. */
export async function checkSavedPlan(page: Page, plan: string): Promise<void> {
  const pick = `[...document.querySelectorAll("#tab-policy .policy-pick")].find((b) => b.textContent === ${JSON.stringify(plan)})`;
  await until<boolean>(page, `!!(${pick})`, (x) => x, 30_000, `the saved plan ${plan} in the Policy tab`);
  await page.evaluate(`(() => { const t = document.querySelector('#panel-tabs button[data-tab="policy"]'); if (t) t.click(); (${pick}).click(); })()`);
}

const isPolicySets = (url: string) => new URL(url).pathname === `/${POLICY_SETS_JS}`;

/** Part 4: the Policy tab over a copy of the policy fixture. */
export async function checkPolicyPage(base: string, files: ReadonlySet<string> | null): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const golden = readPolicyGolden();
  const parent = mkdtempSync(join(tmpdir(), "behold-folder-policy-check-"));
  const copy = join(parent, POLICY_GOLDEN.fixture);
  cpSync(POLICY_GOLDEN.dir, copy, { recursive: true });
  const launched = await launchShotBrowser();
  const browser = launched.browser as unknown as { newContext(o?: object): Promise<any>; close(): Promise<void> };
  const origin = new URL(base).origin;
  const seen: Seen[] = [];
  const errors: string[] = [];
  const violations: string[] = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    context.on("request", (r: any) => seen.push({ method: r.method(), url: r.url(), body: r.postData() }));
    context.on("response", (r: any) => {
      const s = seen.find((x) => x.url === r.url() && x.status === undefined);
      if (s) s.status = r.status();
    });
    const page = await context.newPage();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    // Part 4 drives the phase 1 input too; the directory picker's Policy path is driven in src/folder-page.test.ts.
    await page.addInitScript(() => delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker);
    await page.addInitScript(() => {
      const v: string[] = [];
      (window as unknown as { __csp: string[] }).__csp = v;
      addEventListener("securitypolicyviolation", (e) => v.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#folder-input", { state: "attached", timeout: 30_000 });
    await page.setInputFiles("#folder-input", copy);
    await until<string[]>(page, CARDS, (c) => c.includes(DENIED_CARD), 60_000, "the policy fixture's cards");
    const early = seen.filter((r) => isPolicySets(r.url)).length;
    const t0 = Date.now();
    await checkSavedPlan(page, POLICY_GOLDEN.plan);
    const ringed = await until<string[]>(page, RINGED, (c) => c.length > 0, 60_000, "a ringed card");
    const found = (await page.evaluate(TAB_FINDINGS)) as { denials: Finding[]; warnings: Finding[] };
    const same = JSON.stringify(ringed) === JSON.stringify([DENIED_CARD]) && JSON.stringify(found) === JSON.stringify({ denials: golden.denials, warnings: golden.warnings });
    out.push(
      same
        ? pass(`checking ${POLICY_GOLDEN.plan} rang ${DENIED_CARD} in ${((Date.now() - t0) / 1000).toFixed(1)} s, with the ${golden.denials.length} denial and ${golden.warnings.length} warnings serve's Policy tab gives`)
        : fail(`checking ${POLICY_GOLDEN.plan} rang ${JSON.stringify(ringed)} and listed ${JSON.stringify(found).slice(0, 400)}, not serve's ${JSON.stringify({ denials: golden.denials, warnings: golden.warnings }).slice(0, 300)}`),
    );
    const after = seen.filter((r) => isPolicySets(r.url)).length;
    out.push(early === 0 && after === 1 ? pass(`${POLICY_SETS_JS} was requested once, at the first check, not before`) : fail(`${POLICY_SETS_JS} was requested ${early} time(s) before the first check and ${after} in all`));
    violations.push(...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])) as string[]));
    await context.close();
  } catch (e) {
    out.push(fail((e as Error).message));
  } finally {
    await browser.close();
    rmSync(parent, { recursive: true, force: true });
  }
  const problems = requestProblems(seen, origin, files);
  out.push(problems.length ? fail(`with a plan checked, ${problems.length} of ${seen.length} requests were not a plain GET of a bundle file: ${[...new Set(problems)].slice(0, 5).join("; ")}`) : pass(`with a plan checked, ${seen.length} requests, each a GET of a bundle file with no query and no body; none to /api/`));
  out.push(errors.length || violations.length ? fail(`with a plan checked: ${errors.length} page error(s), ${violations.length} policy violation(s): ${[...errors, ...violations].slice(0, 3).join(" | ")}`) : pass("with a plan checked, no page errors and no content security policy violations"));
  return out;
}

/** behold#1324: the own-policy pair part 5 checks, and the files only an own check requests. */
export const OWN_CHECK = { plan: "plans/dev.json", policy: "policies/sizes" } as const;
export const OWN_ONLY_FILES = [OWN_POLICY_JS, POLICY_BUILD_JS, ESBUILD_WASM_GZ, SANDBOX_PATH] as const;
const isOwnOnly = (url: string) => (OWN_ONLY_FILES as readonly string[]).includes(new URL(url).pathname.slice(1));

/** Part 5: a person's own policy over a copy of the own-policy fixture, linked as `?check=plan|policy`. */
export async function checkOwnPolicyPage(base: string, files: ReadonlySet<string> | null): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const golden = readOwnPolicyGolden().cases.find((c) => c.plan === OWN_CHECK.plan && c.policy === OWN_CHECK.policy);
  if (!golden || !("denials" in golden)) return [fail(`the own-policy golden has no verdict for ${OWN_CHECK.policy}`)];
  const parent = mkdtempSync(join(tmpdir(), "behold-folder-own-check-"));
  const copy = join(parent, OWN_POLICY_GOLDEN.fixture);
  cpSync(OWN_POLICY_GOLDEN.dir, copy, { recursive: true });
  const launched = await launchShotBrowser();
  const browser = launched.browser as unknown as { newContext(o?: object): Promise<any>; close(): Promise<void> };
  const origin = new URL(base).origin;
  const seen: Seen[] = [];
  const errors: string[] = [];
  const violations: string[] = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    context.on("request", (r: any) => seen.push({ method: r.method(), url: r.url(), body: r.postData() }));
    context.on("response", (r: any) => {
      const s = seen.find((x) => x.url === r.url() && x.status === undefined);
      if (s) s.status = r.status();
    });
    const page = await context.newPage();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    // The own-policy part drives the phase 1 input too; the directory picker's own-policy path is driven in src/folder-page.test.ts.
    await page.addInitScript(() => delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker);
    await page.addInitScript(() => {
      const v: string[] = [];
      (window as unknown as { __csp: string[] }).__csp = v;
      addEventListener("securitypolicyviolation", (e) => v.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#folder-input", { state: "attached", timeout: 30_000 });
    await page.setInputFiles("#folder-input", copy);
    await until<string[]>(page, CARDS, (c) => c.length > 0, 60_000, "the own-policy fixture's cards");
    const early = seen.filter((r) => isOwnOnly(r.url)).length;
    const t0 = Date.now();
    const r = (await page.evaluate(`fetch("/api/policy/check?" + new URLSearchParams(${JSON.stringify(OWN_CHECK)})).then((r) => r.json())`)) as { view?: { denials: Finding[]; warnings: Finding[] }; error?: string };
    const f = (x: Finding) => ({ rule: x.rule, resource: x.resource, message: x.message });
    const got = r.view ? { denials: r.view.denials.map(f), warnings: r.view.warnings.map(f) } : r;
    out.push(
      JSON.stringify(got) === JSON.stringify({ denials: golden.denials, warnings: golden.warnings })
        ? pass(`checking ${OWN_CHECK.plan} with ${OWN_CHECK.policy}, a TypeScript policy, in the sandboxed frame took ${((Date.now() - t0) / 1000).toFixed(1)} s and gave serve's ${golden.denials.length} denial and ${golden.warnings.length} warnings`)
        : fail(`checking ${OWN_CHECK.plan} with ${OWN_CHECK.policy} gave ${JSON.stringify(got).slice(0, 400)}, not serve's ${JSON.stringify({ denials: golden.denials, warnings: golden.warnings }).slice(0, 300)}`),
    );
    const after = OWN_ONLY_FILES.map((n) => seen.filter((x) => new URL(x.url).pathname === `/${n}`).length);
    out.push(
      early === 0 && after.every((n) => n === 1)
        ? pass(`${OWN_ONLY_FILES.join(", ")} were each requested once, at the own check, not before`)
        : fail(`before the own check ${early} request(s) for ${OWN_ONLY_FILES.join(", ")}; after it ${after.join(", ")}`),
    );
    violations.push(...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])) as string[]));
    await context.close();
  } catch (e) {
    out.push(fail((e as Error).message));
  } finally {
    await browser.close();
    rmSync(parent, { recursive: true, force: true });
  }
  const problems = requestProblems(seen, origin, files);
  out.push(problems.length ? fail(`with an own policy checked, ${problems.length} of ${seen.length} requests were not a plain GET of a bundle file: ${[...new Set(problems)].slice(0, 5).join("; ")}`) : pass(`with an own policy checked, ${seen.length} requests, each a GET of a bundle file with no query and no body; none to /api/`));
  out.push(errors.length || violations.length ? fail(`with an own policy checked: ${errors.length} page error(s), ${violations.length} policy violation(s): ${[...errors, ...violations].slice(0, 3).join(" | ")}`) : pass("with an own policy checked, no page errors and no content security policy violations"));
  return out;
}

const isGraphOnly = (url: string) => (GRAPH_ONLY_FILES as readonly string[]).includes(new URL(url).pathname.slice(1));
/** The pane as the checks read it: what it says it is doing, its error, its answer's rows and its question buttons. */
export const GRAPH_PANE = `(() => {
  const t = (id) => (document.getElementById(id) || { textContent: "" }).textContent.trim();
  const table = document.querySelector("#g-rows table");
  return { open: !!document.querySelector("#folder-graph:not([hidden])"), loading: t("folder-graph-loading"), engine: t("g-peer"), counts: t("g-counts"), asked: t("g-asked"), error: t("g-error"),
    questions: [...document.querySelectorAll("#folder-graph [data-question]")].map((b) => b.dataset.question),
    rows: table ? [...table.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.title)) : [] };
})()`;
export interface GraphPaneSeen {
  open: boolean;
  loading: string;
  engine: string;
  counts: string;
  asked: string;
  error: string;
  questions: string[];
  rows: string[][];
}
/** Wait until the pane is open and the engine holds the folder. */
export const graphReady = (page: Page): Promise<GraphPaneSeen> => until<GraphPaneSeen>(page, GRAPH_PANE, (g) => g.open && !g.loading && (!!g.error || (!!g.engine && g.questions.length > 0)), 90_000, "the graph database pane");
/** Type `cypher` in the pane and ask it. */
export async function askCypher(page: Page, cypher: string): Promise<GraphPaneSeen> {
  await page.evaluate(`(() => { document.getElementById("g-rows").textContent = ""; document.getElementById("g-error").textContent = ""; document.getElementById("g-cypher").value = ${JSON.stringify(cypher)}; document.getElementById("g-cypher-form").requestSubmit(); })()`);
  return until<GraphPaneSeen>(page, GRAPH_PANE, (g) => !!g.error || g.rows.length > 0, 30_000, "an answer to the typed query");
}

/** Part 6: the bundle's first demo by its link, then the graph database pane over it. */
export async function checkGraphPage(base: string, files: ReadonlySet<string> | null, demo: string): Promise<Verdict[]> {
  const out: Verdict[] = [];
  const launched = await launchShotBrowser();
  const browser = launched.browser as unknown as { newContext(o?: object): Promise<any>; close(): Promise<void> };
  const origin = new URL(base).origin;
  const seen: Seen[] = [];
  const errors: string[] = [];
  const violations: string[] = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    context.on("request", (r: any) => seen.push({ method: r.method(), url: r.url(), body: r.postData() }));
    context.on("response", (r: any) => {
      const s = seen.find((x) => x.url === r.url() && x.status === undefined);
      if (s) s.status = r.status();
    });
    const page = await context.newPage();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.addInitScript(() => {
      const v: string[] = [];
      (window as unknown as { __csp: string[] }).__csp = v;
      addEventListener("securitypolicyviolation", (e) => v.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    // The demo's check runs only when the address asks for it.
    await page.goto(`${base}?demo=${demo}&check=1`, { waitUntil: "domcontentloaded" });
    const cards = await until<string[]>(page, CARDS, (c) => c.length > 0, 60_000, `the demo ${demo}'s cards`);
    out.push(pass(`?demo=${demo}&check=1 drew ${cards.length} cards with no pick`));
    await new Promise((r) => setTimeout(r, 1000));
    const early = seen.filter((r) => isGraphOnly(r.url)).map((r) => new URL(r.url).pathname);
    out.push(early.length ? fail(`the graph database was requested before its pane was opened: ${early.join(", ")}`) : pass(`none of ${GRAPH_ONLY_FILES.join(", ")} was requested before the pane was opened`));
    const t0 = Date.now();
    await page.click("#folder-ask");
    const pane = await graphReady(page);
    out.push(pane.error ? fail(`the graph database pane said: ${pane.error}`) : pass(`the pane opened in ${((Date.now() - t0) / 1000).toFixed(1)} s with ${pane.engine} over ${pane.counts}`));
    // The questions about a resource wait for one to be picked: a VPC, which others depend on.
    await page.evaluate(`(() => { const s = document.getElementById("folder-graph-node"); s.selectedIndex = Math.max(1, [...s.options].findIndex((o) => /aws_vpc\\./.test(o.value))); s.dispatchEvent(new Event("change")); })()`);
    await page.click('#folder-graph [data-question="dependents-all"]');
    const answer = await until<GraphPaneSeen>(page, GRAPH_PANE, (g) => !!g.error || g.rows.length > 0, 30_000, "the question's answer");
    out.push(answer.rows.length ? pass(`"${answer.asked}" answered ${answer.rows.length} rows`) : fail(`the question answered no rows: ${answer.error}`));
    const typed = await askCypher(page, "MATCH (r:Resource) RETURN count(r) AS resources");
    out.push(typed.rows.length === 1 && Number(typed.rows[0]![0]) > 0 ? pass(`a typed Cypher query counted ${typed.rows[0]![0]} resources`) : fail(`a typed Cypher query answered ${JSON.stringify(typed.rows)} ${typed.error}`));
    violations.push(...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])) as string[]));
    await context.close();
  } catch (e) {
    out.push(fail((e as Error).message));
  } finally {
    await browser.close();
  }
  const problems = requestProblems(seen, origin, files);
  out.push(problems.length ? fail(`with a demo and the graph database, ${problems.length} of ${seen.length} requests were not a plain GET of a bundle file: ${[...new Set(problems)].slice(0, 5).join("; ")}`) : pass(`with a demo and the graph database, ${seen.length} requests, each a GET of a bundle file with no body; none to /api/`));
  out.push(errors.length || violations.length ? fail(`with a demo and the graph database: ${errors.length} page error(s), ${violations.length} policy violation(s): ${[...errors, ...violations].slice(0, 3).join(" | ")}`) : pass("with a demo and the graph database, no page errors and no content security policy violations"));
  return out;
}

// --- Serving ---------------------------------------------------------------

function freePort(): Promise<number> {
  return new Promise((ok, no) => {
    const s = createServer();
    s.once("error", no);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => ok(port));
    });
  });
}

async function waitUp(base: string, child: ChildProcess, log: () => string, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error(`the server exited (${child.exitCode}) before it answered:\n${log().slice(-2000)}`);
    const r = await fetch(base).catch(() => null);
    if (r) {
      await r.arrayBuffer();
      return;
    }
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`nothing answered on ${base} within ${ms / 1000} s:\n${log().slice(-2000)}`);
}

/** Serve `dir` with scripts/serve-static.mjs (which applies `_headers` as Cloudflare does) or `wrangler dev`. */
export async function serveBundle(dir: string, how: "wrangler" | "static", port?: number): Promise<{ base: string; stop(): void }> {
  const p = port ?? (await freePort());
  const cmd =
    how === "wrangler"
      ? { bin: "npx", args: ["--yes", `wrangler@${WRANGLER_VERSION}`, "dev", "--ip", "127.0.0.1", "--port", String(p), "--show-interactive-dev-session=false"], cwd: dir }
      : { bin: process.execPath, args: [join(ROOT, "scripts", "serve-static.mjs"), dir, String(p)], cwd: ROOT };
  let log = "";
  const child = spawn(cmd.bin, cmd.args, { cwd: cmd.cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  child.stdout!.on("data", (d) => (log += d));
  child.stderr!.on("data", (d) => (log += d));
  const stop = () => {
    try {
      process.kill(-child.pid!, "SIGTERM");
    } catch {
      /* gone */
    }
  };
  const base = `http://127.0.0.1:${p}/`;
  try {
    await waitUp(base, child, () => log, 120_000);
  } catch (e) {
    stop();
    throw e;
  }
  return { base, stop };
}

// --- The command -----------------------------------------------------------

async function main(argv: string[]): Promise<number> {
  const arg = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const flagged = new Set(["--serve", "--url", "--port"].flatMap((f) => (argv.includes(f) ? [argv.indexOf(f), argv.indexOf(f) + 1] : [])));
  const positional = argv.find((a, i) => !a.startsWith("--") && !flagged.has(i));
  const url = arg("--url");
  const offline = argv.includes("--offline");
  const how = (arg("--serve") ?? "static") as "wrangler" | "static";
  if (how !== "wrangler" && how !== "static") throw new Error(`--serve is static or wrangler, not ${how}`);
  const dirArg = positional ?? DEFAULT_OUT;
  const dir = existsSync(join(resolve(dirArg), "index.html")) ? resolve(dirArg) : null;
  if (!dir && !url) throw new Error(`${resolve(dirArg)} holds no bundle; build it with \`just folder-page-bundle\``);

  const verdicts: Verdict[] = [];
  const say = (vs: Verdict[]) => {
    for (const v of vs) process.stdout.write(`${verdictText(v)}\n`);
    verdicts.push(...vs);
  };
  if (dir) {
    process.stdout.write(`folder-page check: the bundle in ${dir}\n`);
    say(await checkBundle(dir));
  }
  if (!offline) {
    let served: { base: string; stop(): void } | null = null;
    let base: string;
    if (url) base = new URL(url).href.replace(/\/?$/, "/");
    else {
      process.stdout.write(`folder-page check: serving it with ${how === "wrangler" ? `wrangler@${WRANGLER_VERSION} dev` : "scripts/serve-static.mjs"}\n`);
      served = await serveBundle(dir!, how, arg("--port") ? Number(arg("--port")) : undefined);
      base = served.base;
    }
    process.stdout.write(`folder-page check: ${base}\n`);
    try {
      say(await checkFiles(base, dir));
      say(await checkPage(base, dir ? new Set(servedFiles(dir)) : null));
      say(await checkPolicyPage(base, dir ? new Set(servedFiles(dir)) : null));
      say(await checkOwnPolicyPage(base, dir ? new Set(servedFiles(dir)) : null));
      const demo = dir ? demoNames(dir)[0] : undefined;
      if (demo) say(await checkGraphPage(base, new Set(servedFiles(dir!)), demo));
    } finally {
      served?.stop();
    }
  }
  const failed = verdicts.filter((v) => !v.ok).length;
  process.stdout.write(`\nfolder-page check: ${failed ? `FAIL, ${failed} of ${verdicts.length} checks failed` : `PASS, ${verdicts.length} checks`}${offline ? " (offline)" : ""}\n`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`folder-page check: ${(e as Error).message}\n`);
      process.exit(2);
    },
  );
}
