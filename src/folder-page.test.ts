/// <reference lib="dom" />
// behold#1319: the folder page, built by scripts/folder-page/bundle.ts and driven end to end in
// a real headless Chrome (the shot launcher's, as src/ask-demo-page.test.ts does).
//
// The bundle is served under its own _headers (scripts/serve-static.mjs applies them as
// Cloudflare does), and the page's folder input is set to a temp copy of
// src/__fixtures__/terraform-estate. What it draws is compared with a golden from `behold
// serve` (scripts/folder-page/golden.ts). Every request, the storage and the copy's listing are
// read back, and each of the page's set messages is asserted. The browser cases skip, saying
// so, where no browser launches. Nothing here reads or writes the repository's own folders.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHANT_RELEASE } from "./chant-release.ts";
import { NO_LINT_NOTE, readFolderGraph, unreadModules } from "./folder-read.ts";
import { FOLLOW_MAX } from "./folder-page/folder-source.ts";
import { keepContext, keepFile, remotesOnly } from "./folder-page/snapshot.ts";
import { ALL_SETS, policyFilesAt, readyMadeFile, setsNamed } from "./folder-page/policy-files.ts";
import { OWN_POLICY_JS, policyAnswer, policyInputs, policyWatches, setOwnPolicyRunner, setPolicyRunner, takePolicyFiles, type PickedFile } from "./folder-page/policy.ts";
import { POLICY_BUILD_JS } from "./folder-page/own-policy.ts";
import { nodeOwnPolicyRunner } from "../scripts/folder-page/own-policy-node.ts";
import { runReadyMade } from "./folder-page/policy-run.ts";
import { PLAN_FILE_CAP } from "./policy-plan.ts";
import { SENSITIVE_MASK } from "./sensitive-names.ts";
import { ENGINES, engineOrSkip, type Engine } from "./folder-page-engines.ts";
import { BundleRefusal, FOLDER_PAGE_CSP, POLICY_SETS_JS, WORKER_NAME, WRITE_APIS, buildFolderPageBundle, headersFile, readerVersions } from "../scripts/folder-page/bundle.ts";
import { CARDS, DENIED_CARD, EDGES, RINGED, TAB_FINDINGS, checkBundle, checkSavedPlan, requestProblems, serveBundle, servedFiles, until, type Seen } from "../scripts/folder-page/check.ts";
import { localChant } from "../scripts/folder-page/local-chant.ts";
import { GOLDEN_FIXTURES, OWN_POLICY_GOLDEN, POLICY_GOLDEN, goldenOf, readGolden, readOwnPolicyGolden, readPolicyGolden, serveGolden, servePolicyGolden } from "../scripts/folder-page/golden.ts";

const ROOT = join(import.meta.dirname, "..");
const FIXTURE = join(ROOT, "src", "__fixtures__", "terraform-estate");
const TERRAFORM = "@intentius/chant-lexicon-terraform";

/** The policy #1319 names, word for word. */
const ISSUE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const made: string[] = [];
const temp = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

/** A temp copy of `dir`, under a folder named `name` (the folder's name is its member's). */
function copyOf(dir: string, name: string): string {
  const copy = join(temp("behold-folder-pick-"), name);
  cpSync(dir, copy, { recursive: true });
  return copy;
}

/** Each file and directory under `dir` with its size and mtime, as src/shot-browser.test.ts lists a served project. */
function listing(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      out.push(`${p} ${s.size} ${s.mtimeMs}`);
    }
  };
  walk(dir);
  return out.sort();
}

/** A folder made of `files` (path to text), under a folder named `name`. */
function folderOf(name: string, files: Record<string, string>): string {
  const root = join(temp("behold-folder-case-"), name);
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  return root;
}

const TF_ROOT = 'terraform {\n  required_providers {\n    aws = { source = "hashicorp/aws" }\n  }\n}\n';

describe("the folder page's reader, in Node (behold#1319)", () => {
  for (const f of GOLDEN_FIXTURES) {
    it(`reads ${f.name} into the golden behold serve draws`, { timeout: 60_000 }, async () => {
      const a = await readFolderGraph(copyOf(f.dir, f.name), { detail: 2 });
      expect(a.ok).toBe(true);
      if (!a.ok) return;
      const g = goldenOf(f.name, a.graph.ir);
      const want = readGolden(f.name);
      expect(g.nodes).toEqual(want.nodes);
      expect(g.edges).toEqual(want.edges);
    });
  }

  it("carries a file's source on its cards, with a sensitive default left out", { timeout: 60_000 }, async () => {
    const copy = copyOf(FIXTURE, "terraform-estate");
    const secret = "behold-node-sentinel-default";
    writeFileSync(join(copy, "baseline", "planted.tf"), `# behold-node-sentinel-comment\nvariable "planted" {\n  sensitive = true\n  default   = "${secret}"\n}\n`);
    const a = await readFolderGraph(copy, { detail: 3 });
    expect(a.ok).toBe(true);
    const text = JSON.stringify(a);
    expect(text).toContain("behold-node-sentinel-comment");
    expect(text).not.toContain(secret);
  });

  it("keeps configuration by kind of file, and never a file whose name says it holds credentials or state (behold#1345)", () => {
    for (const read of ["main.tf", "envs/prod/x.tf.json", "a.tofu", "a.tofu.json", "envs/prod/terraform.tfvars", "envs/prod/x.auto.tfvars.json", "chant.workspace.json", "live/terragrunt.hcl", "k8s/web.yaml", "template.json", "Pulumi.yaml", "stack-export.json", "cdk.out/App.template.json", "migrations/1.sql", "Dockerfile", ".github/workflows/ci.yml", ".git/config"]) expect(keepFile(`estate/${read}`), read).toBe("read");
    for (const never of [".env", ".env.local", "prod.env", "server.pem", "id_rsa", "terraform.tfstate", "terraform.tfstate.backup", "credentials.json", "kubeconfig", ".npmrc", "chart/.env"]) expect(keepFile(`estate/${never}`, { whole: new Set(["", "chart"]), code: true }), never).toBeNull();
    for (const skipped of [".terraform", "node_modules", "dist", ".hidden", "cdk.out/asset.1234", ".git/objects"]) expect(keepFile(`estate/${skipped}/main.tf`), skipped).toBeNull();
    expect(keepFile("estate/README.md")).toBeNull();
    expect(keepFile("estate/flyway.conf")).toBe("name");
  });

  it("keeps a chart's and a kustomization's every text file, and code only beside a chant project", () => {
    const ctx = keepContext(["estate/chart/Chart.yaml", "estate/chart/files/motd.txt", "estate/app/index.ts"]);
    expect(keepFile("estate/chart/files/motd.txt", ctx)).toBe("read");
    expect(keepFile("estate/chart/charts/cache-1.0.0.tgz", ctx)).toBe("bytes");
    expect(keepFile("estate/chart/logo.png", ctx)).toBeNull();
    expect(keepFile("estate/other/motd.txt", ctx)).toBeNull();
    expect(keepFile("estate/app/index.ts", ctx)).toBeNull();
    expect(keepFile("estate/src/web.ts", keepContext(["estate/chant.config.ts"]))).toBe("read");
  });

  it("holds a remote's address from .git/config with no user or password, and nothing else of it", () => {
    const kept = remotesOnly('[core]\n\tbare = false\n[remote "origin"]\n\turl = https://me:token@example.com/shop.git\n\tfetch = +refs/heads/*\n[user]\n\temail = me@example.com\n');
    expect(kept).toContain("https://example.com/shop.git");
    expect(kept).not.toMatch(/token|fetch|email|core/);
  });

  it("names each module it could not read, from the reader's warnings", () => {
    expect(
      unreadModules([
        'terraform.roots.app: module.outside sources "../outside", which resolves outside the project root (/x/outside). chant does not read modules from outside the project it was pointed at, so that module is not parsed and any finding in it is not reported.',
        "terraform.roots.app: not descending into module.vpc (terraform-aws-modules/vpc/aws), module.git (git::https://example.com/m.git). The source is a registry or git module and chant fetches nothing, so the module's own contents are unchecked and every finding about it is reported against the module block at the call site.",
      ]),
    ).toEqual(["module.outside (../outside): outside the picked folder", "module.vpc (terraform-aws-modules/vpc/aws): a registry or git source, not fetched", "module.git (git::https://example.com/m.git): a registry or git source, not fetched"]);
  });
});

// --- behold#1323: the Policy tab, in Node ---------------------------------------

/** The sentinel src/__fixtures__/folder-policy holds as its sensitive value (the plan's password, the variable's default). */
const FIXTURE_SECRET = "behold-folder-policy-sentinel-5e1c";

/** Every file under `dir` as the page's pick gives it: a `File` with its path under the folder's name. */
function pickOf(dir: string, name: string): Array<{ path: string; file: PickedFile }> {
  const out: Array<{ path: string; file: PickedFile }> = [];
  const walk = (d: string, rel: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), `${rel}/${e.name}`);
      else out.push({ path: `${rel}/${e.name}`, file: new File([readFileSync(join(d, e.name))], e.name, { lastModified: statSync(join(d, e.name)).mtimeMs }) });
    }
  };
  walk(dir, name);
  return out;
}

async function ask(path: string, q: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const a = policyAnswer(path, `?${new URLSearchParams(q)}`);
  if (!a) throw new Error(`no answer for ${path}`);
  return (await a) as { status: number; body: any };
}

describe("the folder page's Policy tab, in Node (behold#1323)", () => {
  beforeAll(() => {
    setPolicyRunner((plan, planRel, files) => plan.text().then((t) => runReadyMade(planRel, t, files)));
    setOwnPolicyRunner(nodeOwnPolicyRunner(ROOT)); // behold#1324
  });
  afterAll(() => {
    setPolicyRunner(undefined);
    setOwnPolicyRunner(undefined);
  });

  it("reads a ready-made file by its statements alone: sets.ts's forms, comments and blank lines", () => {
    const sets = '// A policy file that turns on the aws and gcp rule sets over a plan (#5679).\nexport * from "@intentius/chant-lexicon-terraform/plan-rules/aws";\nexport * from "@intentius/chant-lexicon-terraform/plan-rules/gcp";\nexport { TF036 } from "@intentius/chant-lexicon-terraform/plan-rules";\n';
    expect(readyMadeFile("policy/sets.ts", sets)).toEqual({ file: "policy/sets.ts", stars: ["aws", "gcp"], names: [{ from: "base", ids: ["TF036"] }] });
    expect(readyMadeFile("p.ts", "/* checkov */\n\nexport {\n  CKV2_AWS_34,\n  CKV2_GCP_3,\n} from '@intentius/chant-lexicon-terraform/plan-rules/checkov'\n")).toEqual({ file: "p.ts", stars: [], names: [{ from: "checkov", ids: ["CKV2_AWS_34", "CKV2_GCP_3"] }] });
    for (const own of [
      'import { policy, deny } from "@intentius/chant-lexicon-terraform/plan-policy";\nexport default policy((p) => deny("no"));\n',
      'export * from "@intentius/chant-lexicon-terraform/plan-rules/aws";\nconsole.log(1);\n',
      'export * from "@intentius/chant-lexicon-terraform/plan-rules";\n',
      'export * from "@intentius/chant-lexicon-terraform/plan-rules/alibaba";\n',
      'export { TF200 as X } from "@intentius/chant-lexicon-terraform/plan-rules/aws";\n',
      'export * from "./plan-rules/aws";\n',
      "// nothing\n",
      "/* unclosed\n",
    ])
      expect(readyMadeFile("p.ts", own), own).toBeUndefined();
    expect(setsNamed(ALL_SETS)).toEqual(["aws", "azure", "gcp", "checkov"]);
    expect(setsNamed("gcp aws,gcp")).toEqual(["gcp", "aws"]);
    expect(setsNamed("policy")).toBeUndefined();
    expect(policyFilesAt("policy", ["policy/b.ts", "policy/a.mjs", "policy/a.test.ts", "policy/x.d.ts", "policy/lib/h.ts", "policy/README.md"])).toEqual({ files: ["policy/a.mjs", "policy/b.ts"] });
    expect(policyFilesAt("policy", ["policy/a.cjs"])).toEqual({ error: expect.stringContaining("a CommonJS file") });
    expect(policyFilesAt("policy", ["policy/lib/h.ts"])).toEqual({ error: "policy holds no policy files (.ts, .mts, .js or .mjs)" });
  });

  it("lists the fixture's saved plans by serve's rules, leaves a .json that is not a plan out, and offers policy", async () => {
    takePolicyFiles(pickOf(POLICY_GOLDEN.dir, "folder-policy"));
    const { status, body } = await ask("/api/policy/plans");
    expect(status).toBe(200);
    expect(body.plans.map((p: { path: string }) => p.path).sort()).toEqual(["plans/dev.json", "plans/ok.json"]);
    expect(body.policy).toBe("policy");
    expect(body.capped).toBe(false);
  });

  it("gives the verdict serve's Policy tab gives for plans/dev.json (the golden), with the sensitive value replaced", async () => {
    takePolicyFiles(pickOf(POLICY_GOLDEN.dir, "folder-policy"));
    const golden = readPolicyGolden();
    for (const policy of ["policy", "policy/aws.ts", "aws"]) {
      const { status, body } = await ask("/api/policy/check", { plan: "plans/dev.json", policy });
      expect(status, policy).toBe(200);
      const f = (x: { rule: string | null; resource: string | null; message: string }) => ({ rule: x.rule, resource: x.resource, message: x.message });
      expect(body.view.denials.map(f), policy).toEqual(golden.denials);
      expect(body.view.warnings.map(f), policy).toEqual(golden.warnings);
      expect(body.view.result).toBe("denied");
      expect(body.view.source).toMatchObject({ kind: "local", plan: "plans/dev.json", policy, declared: ["aws_db_instance.private", "aws_db_instance.public"] });
      expect(body.view.source.changes[DENIED_CARD.split("/").pop()!].attrs).toContainEqual({ name: "password", after: SENSITIVE_MASK });
      expect(JSON.stringify(body)).not.toContain(FIXTURE_SECRET);
    }
    const passed = await ask("/api/policy/check", { plan: "plans/ok.json", policy: "policy" });
    expect(passed.body.view).toMatchObject({ result: "passed", denials: [], warnings: [] });
    // All four sets: the same denial, and each set's own findings beside it.
    const all = await ask("/api/policy/check", { plan: "plans/dev.json", policy: ALL_SETS });
    expect(all.body.view.denials).toContainEqual(expect.objectContaining(golden.denials[0]));
    expect(policyInputs()).toEqual(expect.arrayContaining(["plans/dev.json", "policy", "plans/ok.json", ALL_SETS]));
  });

  it("says what serve says for a plan that is not one, too large, missing or outside, and that an own policy runs with behold serve", async () => {
    const pick = pickOf(POLICY_GOLDEN.dir, "folder-policy");
    // A sparse stub over the cap: its size is all that is read.
    const huge: PickedFile = { size: PLAN_FILE_CAP + 1, lastModified: 0, slice: () => new Blob([]), text: () => Promise.reject(new Error("read")) };
    pick.push({ path: "folder-policy/plans/huge.json", file: huge });
    // behold#1324: an own policy runs in the page unless it imports what the page does not carry, such as an npm package.
    pick.push({ path: "folder-policy/policy-own/no-public.ts", file: new File(['import { policy, deny } from "@intentius/chant-lexicon-terraform/plan-policy";\nimport _ from "lodash";\nexport default policy((p) => deny(String(_)));\n'], "no-public.ts") });
    takePolicyFiles(pick);
    expect((await ask("/api/policy/plans")).body.plans.map((p: { path: string }) => p.path)).not.toContain("plans/huge.json");
    const r = async (q: Record<string, string>) => (await ask("/api/policy/check", q)).body;
    expect(await r({ plan: "plans/notes.json", policy: "policy" })).toEqual({ error: "plans/notes.json has no format_version or planned_values, so it is not a show -json plan.", code: "plan-unreadable", remedy: expect.any(String) });
    expect(await r({ plan: "plans/huge.json", policy: "policy" })).toEqual({ error: "plans/huge.json is over 64 MiB.", code: "plan-too-large", remedy: "Check a smaller plan, such as one root's." });
    expect(await r({ plan: "plans/gone.json", policy: "policy" })).toMatchObject({ code: "plan-missing", error: "plans/gone.json does not exist." });
    expect(await r({ plan: "../x.json", policy: "policy" })).toMatchObject({ code: "plan-outside" });
    expect(await r({ plan: "plans/dev.json", policy: "nowhere" })).toMatchObject({ code: "policy-missing", error: "nowhere does not exist." });
    const own = await r({ plan: "plans/dev.json", policy: "policy-own" });
    expect(own.code).toBe("policy-runs-with-serve");
    expect(own.error).toContain("policy-own/no-public.ts runs with `behold serve`");
    expect(policyAnswer("/api/policy/other", "")).toBeUndefined();
  });

  it("reads a followed folder's files through their handles, each when a route names it (behold#1322)", async () => {
    // A directory handle's files: `getFile()` gives the file as it is now, so a file saved again is read as saved.
    const reads: string[] = [];
    const handles = pickOf(POLICY_GOLDEN.dir, "folder-policy").map(({ path, file }) => ({
      path,
      file: {
        getFile: () => {
          reads.push(path);
          return Promise.resolve(path.endsWith("plans/dev.json") ? (pickOf(POLICY_GOLDEN.dir, "folder-policy").find((f) => f.path.endsWith("plans/ok.json"))!.file as File) : (file as File));
        },
      },
    }));
    takePolicyFiles(handles);
    expect(reads).toEqual([]);
    expect((await ask("/api/policy/plans")).body.plans.map((p: { path: string }) => p.path).sort()).toEqual(["plans/dev.json", "plans/ok.json"]);
    expect(reads.every((r) => r.endsWith(".json"))).toBe(true);
    expect((await ask("/api/policy/check", { plan: "plans/dev.json", policy: "policy" })).body.view.result).toBe("passed");
    // A file gone since the scan is a missing plan.
    takePolicyFiles([{ path: "folder-policy/plans/gone.json", file: { getFile: () => Promise.reject(Object.assign(new Error("gone"), { name: "NotFoundError" })) } }]);
    expect((await ask("/api/policy/check", { plan: "plans/gone.json", policy: "aws" })).body).toMatchObject({ code: "plan-missing" });
  });

  it("watches the saved plans the listing reaches and the policy paths, and no other file", () => {
    expect(policyWatches("plans/dev.json")).toBe(true);
    expect(policyWatches("a/b/c/d/plan.json")).toBe(true);
    expect(policyWatches("a/b/c/d/e/plan.json")).toBe(false); // deeper than the listing walks
    expect(policyWatches("node_modules/x/plan.json")).toBe(false);
    expect(policyWatches(".terraform/plan.json")).toBe(false);
    expect(policyWatches("policy/aws.ts")).toBe(true);
    expect(policyWatches("policy")).toBe(true);
    expect(policyWatches("README.md")).toBe(false);
    expect(policyWatches("src/index.ts")).toBe(false);
    // A path checked earlier is watched too: here, plans/dev.json and policy from the cases above, and a policy asked by name.
    expect(policyWatches("policy-own/no-public.ts")).toBe(true);
  });

  it("offers the four sets as the policy when the folder holds no policy path", async () => {
    takePolicyFiles(pickOf(POLICY_GOLDEN.dir, "folder-policy").filter((f) => !f.path.includes("/policy/")));
    expect((await ask("/api/policy/plans")).body.policy).toBe(ALL_SETS);
    const { body } = await ask("/api/policy/check", { plan: "plans/dev.json", policy: "" });
    expect(body.view.source.policy).toBe(ALL_SETS);
    expect(body.view.result).toBe("denied");
  });
});

describe("the folder page bundle (behold#1319)", () => {
  let out = "";
  beforeAll(async () => {
    out = join(temp("behold-folder-bundle-"), "site");
    await buildFolderPageBundle({ out });
  }, 120_000);

  it("writes the files work item 5 lists, an assets-only Worker named behold, and nothing it should not serve", () => {
    for (const f of ["index.html", "app.js", "folder-mode.js", "folder.js", POLICY_SETS_JS, "folder-flag.js", "wasm_exec.js", "main.wasm.gz", "_headers", "wrangler.jsonc", ".assetsignore", "LICENSE"]) expect(existsSync(join(out, f)), f).toBe(true);
    const w = JSON.parse(readFileSync(join(out, "wrangler.jsonc"), "utf8"));
    expect(w.name).toBe(WORKER_NAME);
    expect(WORKER_NAME).toBe("behold");
    expect(w.assets).toEqual({ directory: "." });
    expect(w.main).toBeUndefined();
    expect(readFileSync(join(out, ".assetsignore"), "utf8").split("\n")).toEqual(expect.arrayContaining(["wrangler.jsonc", ".assetsignore"]));
    expect(servedFiles(out).filter((f) => f.endsWith(".test.js") || f.startsWith("__fixtures__"))).toEqual([]);
    expect(readFileSync(join(out, "index.html"), "utf8")).toContain('<script src="./folder-flag.js"></script>');
  });

  it("serves every path with the policy #1319 names, nosniff and no-referrer (_headers read back)", () => {
    expect(FOLDER_PAGE_CSP).toBe(ISSUE_CSP);
    // behold#1324: the sandboxed frame's own rule follows the page's (src/folder-page-own-policy.test.ts holds it); the page's is as #1319 names it.
    const headers = readFileSync(join(out, "_headers"), "utf8").split("\n/sandbox\n")[0]!;
    expect(`${headers}\n`).toBe(headersFile());
    expect(headers.split("\n")).toEqual(["/*", `  Content-Security-Policy: ${ISSUE_CSP}`, "  X-Content-Type-Options: nosniff", "  Referrer-Policy: no-referrer"]);
    expect(headers).not.toMatch(/\s'unsafe-eval'|blob:/);
  });

  it("holds folder.js to its ceilings, the parser to the pinned bytes, and no Node built-in or file-writing API", { timeout: 60_000 }, async () => {
    const verdicts = await checkBundle(out);
    expect(verdicts.filter((v) => !v.ok).map((v) => v.line)).toEqual([]);
    const js = readFileSync(join(out, "folder.js"), "utf8");
    for (const w of WRITE_APIS) expect(js.includes(w), w).toBe(false);
    // The page's own script, which calls the directory picker, and every other script it serves, name none either, and none reads a test hook.
    for (const f of [...servedFiles(out)].filter((f) => f.endsWith(".js"))) {
      const text = readFileSync(join(out, f), "utf8");
      for (const w of WRITE_APIS) expect(text.includes(w), `${f}: ${w}`).toBe(false);
      for (const hook of ["__seed", "__put", "__calls", "__picks"]) expect(text.includes(hook), `${f}: ${hook}`).toBe(false);
    }
    expect(readFileSync(join(out, "folder-mode.js"), "utf8")).toContain('showDirectoryPicker({ mode: "read" })');
  });

  it("is built from chant's browser entry with no alias for fs, path, zlib or @cdktn/hcl2json (behold#1327)", async () => {
    const bundle = await import("../scripts/folder-page/bundle.ts");
    expect("aliases" in bundle).toBe(false);
    // The script runs in Node and imports Node's modules itself (behold#1324 gzips esbuild's WebAssembly with node:zlib); those imports are not aliases.
    const code = readFileSync(new URL("../scripts/folder-page/bundle.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
      .replace(/^import [^\n]* from "node:[a-z/]+";$/gm, "");
    expect(code).not.toMatch(/fs-shim|pathe|zlib|fs-extra|"process\.env"/);
    expect(code).not.toMatch(/filter:\s*\/[^/\n]*(\^\(node:\)\?(fs|path)|hcl2json\$)/);
    const js = readFileSync(join(out, "folder.js"), "utf8");
    expect(js).not.toContain("bridge_wasm_exec");
  });

  it("names the chant release the reader is from, and refuses a reader that is not it", () => {
    const flag = readFileSync(join(out, "folder-flag.js"), "utf8");
    const local = localChant();
    expect(flag).toContain(`"chant":"${local ? `local ${local.sha}` : CHANT_RELEASE.version}"`);
    expect(flag).toContain(`"terraform":"${local ? `local ${local.sha}` : CHANT_RELEASE.lexicons[TERRAFORM]}"`);
    expect(flag).toContain("window.__BEHOLD_PUBLIC__ = true;");
    expect(() => readerVersions(temp("behold-folder-noreader-"))).toThrow(BundleRefusal);
  });
});

describe.skipIf(!process.env.BEHOLD_TEST_CHANT_BIN || !existsSync(process.env.BEHOLD_TEST_CHANT_BIN))("the folder page's goldens against a live behold serve (behold#1319)", () => {
  for (const f of GOLDEN_FIXTURES) {
    it(`${f.name}: the committed golden is what serve draws`, { timeout: 180_000 }, async () => {
      const live = await serveGolden(f.name, f.dir, { ...process.env, BEHOLD_CHANT_BIN: process.env.BEHOLD_TEST_CHANT_BIN });
      expect(live).toEqual(readGolden(f.name));
    });
  }
  it("folder-policy: the committed Policy tab golden is what serve's Policy tab answers (behold#1323)", { timeout: 180_000 }, async () => {
    // The link node_modules/.bin/chant is followed, so serve reads the version from the package the bin sits in.
    expect(await servePolicyGolden({ ...process.env, BEHOLD_CHANT_BIN: realpathSync(process.env.BEHOLD_TEST_CHANT_BIN!) })).toEqual(readPolicyGolden());
  });
});

// --- In a browser ------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = any;
type Browser = { newContext(o?: object): Promise<any>; close(): Promise<void> };

const SENTINEL = `behold-sentinel-${process.pid}-7f3a91`;
const SECRET = `${SENTINEL}-sensitive-default`;
const NOTE = `document.getElementById("folder-note") ? document.getElementById("folder-note").textContent : ""`;

/** Everything the page keeps: local and session storage, and every IndexedDB store's values. */
const STORAGE = `(async () => {
  const out = [];
  for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) out.push(s.key(i) + "=" + s.getItem(s.key(i)));
  const dbs = indexedDB.databases ? await indexedDB.databases() : [];
  for (const d of dbs) {
    const db = await new Promise((ok, no) => { const r = indexedDB.open(d.name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    for (const name of db.objectStoreNames) {
      const all = await new Promise((ok) => { const q = db.transaction(name).objectStore(name).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => ok([]); });
      out.push(d.name + "/" + name + "=" + JSON.stringify(all));
    }
    db.close();
  }
  return out.join("\\n");
})()`;

/**
 * The test's own setup for the directory picker (behold#1322); nothing in the shipped bundle reads it.
 *
 * Page scripts run after an init script, so this replaces `showDirectoryPicker` before the page can see
 * the browser's. The replacement records its options and returns a directory of the Origin Private File
 * System that `__seed` filled. Every call of a handle method that creates, writes, moves or removes is
 * recorded on the prototypes, so the page's calls show; the setup's own writes use the methods saved
 * here, which the recorders do not wrap. `__changed` counts the `changed` events the page raises.
 */
const OPFS_PICKER = () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const w = window as any;
  const D = (window as any).FileSystemDirectoryHandle.prototype;
  const F = (window as any).FileSystemFileHandle.prototype;
  const H = (window as any).FileSystemHandle.prototype;
  const own = { gfh: D.getFileHandle, gdh: D.getDirectoryHandle, cw: F.createWritable };
  w.__calls = [];
  w.__picks = [];
  w.__permissions = [];
  w.__changed = 0;
  const record = (proto: any, name: string) => {
    const orig = proto[name];
    if (typeof orig !== "function") return;
    proto[name] = function (this: unknown, ...a: unknown[]) {
      w.__calls.push(`${name} ${JSON.stringify(a[a.length - 1] ?? null)}`);
      return orig.apply(this, a);
    };
  };
  record(D, "removeEntry");
  record(F, "createWritable");
  record(F, "createSyncAccessHandle");
  record(H, "move");
  for (const name of ["getFileHandle", "getDirectoryHandle"]) {
    const orig = D[name];
    D[name] = function (this: unknown, n: string, o?: { create?: boolean }) {
      w.__calls.push(`${name} ${JSON.stringify(o ?? null)}`);
      return orig.call(this, n, o);
    };
  }
  const rp = H.requestPermission;
  H.requestPermission = function (this: unknown, o: unknown) {
    w.__permissions.push(JSON.stringify(o ?? null));
    return rp.call(this, o);
  };
  w.showDirectoryPicker = async (o: unknown) => {
    w.__picks.push(JSON.stringify(o ?? null));
    return own.gdh.call(await navigator.storage.getDirectory(), w.__project);
  };
  const dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (this: EventTarget, e: Event) {
    if (e.type === "changed") w.__changed++;
    return dispatch.call(this, e);
  };
  w.__put = async (path: string, text: string) => {
    let d = await navigator.storage.getDirectory();
    const parts = `${w.__project}/${path}`.split("/");
    for (const p of parts.slice(0, -1)) d = await own.gdh.call(d, p, { create: true });
    const f = await own.gfh.call(d, parts[parts.length - 1], { create: true });
    const s = await own.cw.call(f);
    await s.write(text);
    await s.close();
  };
  w.__seed = async (name: string, files: Record<string, string>) => {
    w.__project = name;
    for (const [p, t] of Object.entries(files)) await w.__put(p, t);
  };
  /** Every file under the project with its size and modified time. */
  w.__list = async () => {
    const out: string[] = [];
    const walk = async (d: any, prefix: string) => {
      for await (const [n, h] of d.entries()) {
        if (h.kind === "directory") {
          out.push(`${prefix}${n}/`);
          await walk(h, `${prefix}${n}/`);
        } else {
          const f = await h.getFile();
          out.push(`${prefix}${n} ${f.size} ${f.lastModified}`);
        }
      }
    };
    await walk(await own.gdh.call(await navigator.storage.getDirectory(), w.__project), "");
    return out.sort();
  };
};

/** Every file of `dir` as path to text, for the page to seed its Origin Private File System copy with. */
function filesOf(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string, prefix: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, `${prefix}${n}/`);
      else out[`${prefix}${n}`] = readFileSync(p, "utf8");
    }
  };
  walk(dir, "");
  return out;
}

/** The handle store as the page keeps it: each record's key, name and the kind of handle it holds. */
const HANDLE_STORE = `(async () => {
  const db = await new Promise((ok, no) => { const r = indexedDB.open("behold-folder"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const all = await new Promise((ok) => { const q = db.transaction("handles").objectStore("handles").getAll(); q.onsuccess = () => ok(q.result); });
  db.close();
  return all.map((r) => ({ keys: Object.keys(r).sort(), name: r.name, kind: r.handle && r.handle.kind, holdsText: typeof r.handle === "string" }));
})()`;

/** Visible buttons and links whose words would change something. */
const WRITE_CONTROLS = `[...document.querySelectorAll("button, a, input[type=submit], [role=button]")]
  .filter((e) => e.offsetParent !== null || e.getClientRects().length)
  .map((e) => (e.textContent || e.value || "").trim())
  .filter((t) => /\\b(apply|approve|deploy|bring up|reset|run|reveal|emit|signal|commit|push|merge|delete|write|save to|open a pull request|import)\\b/i.test(t))`;

let browser: Browser | null = null;
let base = "";
let files: Set<string> = new Set();
let stop: (() => void) | null = null;

async function open(opts: { noPicker?: boolean; query?: string; directoryPicker?: boolean; noObserver?: boolean } = {}): Promise<{ page: Page; seen: Seen[]; errors: string[]; violations: () => Promise<string[]>; close(): Promise<void> }> {
  const context = await browser!.newContext({ viewport: { width: 1400, height: 900 } });
  const seen: Seen[] = [];
  context.on("request", (r: any) => seen.push({ method: r.method(), url: r.url(), body: r.postData(), headers: JSON.stringify(r.headers()) }));
  context.on("response", (r: any) => {
    const s = seen.find((x) => x.url === r.url() && x.status === undefined);
    if (s) s.status = r.status();
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(e.message));
  await page.addInitScript(() => {
    const v: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = v;
    addEventListener("securitypolicyviolation", (e) => v.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  // Phase 1's cases pick with the folder input, as Firefox and Safari do: the directory picker is deleted unless a case asks for it.
  if (!opts.directoryPicker) await page.addInitScript(() => delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker);
  else await page.addInitScript(OPFS_PICKER);
  if (opts.noObserver) await page.addInitScript(() => delete (window as unknown as { FileSystemObserver?: unknown }).FileSystemObserver);
  if (opts.noPicker) await page.addInitScript(() => delete (HTMLInputElement.prototype as unknown as { webkitdirectory?: boolean }).webkitdirectory);
  await page.goto(base + (opts.query ?? ""), { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#folder-page", { state: "attached", timeout: 30_000 });
  return { page, seen, errors, violations: async () => (await page.evaluate("window.__csp || []")) as string[], close: () => context.close() };
}

async function pick(page: Page, dir: string): Promise<void> {
  // A person's click on the input clears it first (the page does so on "click", web/folder-mode.js); setInputFiles does not
  // click, and WebKit waits forever on a second pick of the same folder unless the value was cleared.
  await page.evaluate(`document.getElementById("folder-input").value = ""`);
  await page.setInputFiles("#folder-input", dir);
}

/** Wait until the page has answered the pick: cards drawn, or a refusal in the note. The notes can show before the cards are drawn. */
async function settled(page: Page): Promise<{ cards: string[]; note: string }> {
  const refused = `!!document.querySelector("#folder-note .refusal")`;
  const s = await until<{ cards: string[]; note: string; refused: boolean }>(page, `({ cards: ${CARDS}, note: ${NOTE}, refused: ${refused} })`, (x) => x.cards.length > 0 || x.refused, 60_000, "the pick to draw or refuse");
  return { cards: s.cards, note: s.note };
}

describe.each(ENGINES)("the folder page in a real browser: %s (behold#1319, behold#1326)", (engine: Engine) => {
  // Firefox and WebKit have no showDirectoryPicker: the cases that need it (the handle, following) run in Chromium only.
  const itDir = (name: string, opts: { timeout: number }, fn: (ctx: any) => Promise<void> | void) =>
    (engine === "chromium" ? it : it.skip)(`${name} [Chromium only: showDirectoryPicker]`, opts, fn);
  beforeAll(async () => {
    browser = await engineOrSkip("folder-page", engine);
    if (!browser) return;
    const out = join(temp("behold-folder-site-"), "site");
    await buildFolderPageBundle({ out });
    files = new Set(servedFiles(out));
    const served = await serveBundle(out, "static");
    base = served.base;
    stop = served.stop;
  }, 180_000);
  afterAll(async () => {
    stop?.();
    stop = null;
    await browser?.close();
    browser = null;
  });

  it("draws the golden from a picked copy of the fixture, sends no byte of it, stores none, writes nothing, and draws an edit after Pick again", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const copy = copyOf(FIXTURE, "terraform-estate");
    // The sentinel, twice: in a comment, and as a sensitive variable's default.
    writeFileSync(join(copy, "baseline", "planted.tf"), `# ${SENTINEL}\nvariable "planted" {\n  type      = string\n  sensitive = true\n  default   = "${SECRET}"\n}\n`);
    const before = listing(copy);
    const p = await open();
    try {
      await pick(p.page, copy);
      await settled(p.page);
      await new Promise((r) => setTimeout(r, 500));
      const golden = readGolden("terraform-estate");
      expect(await p.page.evaluate(CARDS)).toEqual(golden.nodes);
      expect(await p.page.evaluate(EDGES)).toEqual(golden.edges);
      expect((await p.page.evaluate(NOTE)).toLowerCase()).toContain(NO_LINT_NOTE.toLowerCase());
      expect(await p.page.evaluate(`document.getElementById("folder-versions").textContent`)).toContain(localChant() ? `local build of chant (${localChant()!.sha})` : `chant ${CHANT_RELEASE.version}`);
      if (!localChant()) expect(await p.page.evaluate(`document.getElementById("folder-versions").textContent`)).toContain(`terraform lexicon ${CHANT_RELEASE.lexicons[TERRAFORM]}`);

      // Open the planted file's card, so its source is on the page too.
      await p.page.click(`#graph [data-node-id="terraform-estate/baseline/aws_iam_policy.boundary"]`).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 500));
      const dom: string = await p.page.evaluate(`document.body.innerText + "\\n" + document.documentElement.outerHTML`);
      expect(dom.includes(SECRET)).toBe(false);
      expect(await p.page.evaluate(`(document.querySelector("#graph svg") || {}).outerHTML || ""`)).not.toContain(SECRET);
      expect(await p.page.evaluate(WRITE_CONTROLS)).toEqual([]);

      // The page's own gate: a write and a route it has none of are answered in the page.
      expect(await p.page.evaluate(`fetch("/api/layout", { method: "POST", body: "x" }).then((r) => r.status)`)).toBe(405);
      expect(await p.page.evaluate(`fetch("/api/history").then((r) => r.status)`)).toBe(404);

      // Pick again after an edit: the new card is drawn.
      appendFileSync(join(copy, "envs", "prod", "s3_bucket.artifacts.tf"), '\nresource "aws_sns_topic" "added" {\n  name = "added"\n}\n');
      const edited = listing(copy);
      await pick(p.page, copy);
      await until<string[]>(p.page, CARDS, (c) => c.includes("terraform-estate/prod/aws_sns_topic.added"), 60_000, "the added card");
      expect(await p.page.evaluate(CARDS)).toEqual([...golden.nodes, "terraform-estate/prod/aws_sns_topic.added"].sort());

      const stored: string = await p.page.evaluate(STORAGE);
      expect(stored.includes(SENTINEL)).toBe(false);
      expect(p.seen.filter((r) => r.url.includes(SENTINEL) || (r.body ?? "").includes(SENTINEL) || (r.headers ?? "").includes(SENTINEL))).toEqual([]);
      expect(requestProblems(p.seen, new URL(base).origin, files)).toEqual([]);
      expect(p.seen.filter((r) => new URL(r.url).pathname.startsWith("/api/"))).toEqual([]);
      expect(p.seen.length).toBeGreaterThan(0);
      expect(await p.violations()).toEqual([]);
      expect(p.errors).toEqual([]);
      // Nothing written: the copy is as it was, apart from the edit this test made.
      expect(edited.filter((l) => !l.includes("s3_bucket.artifacts.tf"))).toEqual(before.filter((l) => !l.includes("s3_bucket.artifacts.tf")));
      expect(listing(copy)).toEqual(edited);
    } finally {
      await p.close();
    }
    expect(listing(copy).length).toBe(before.length);
  });

  it("draws the example estate's golden, edges and all, as behold serve does", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const golden = readGolden("example-terraform-estate");
    const p = await open();
    try {
      await pick(p.page, copyOf(join(ROOT, "example-terraform-estate"), "example-terraform-estate"));
      await until<string[]>(p.page, CARDS, (c) => c.length >= golden.nodes.length, 60_000, "the example estate's cards");
      await new Promise((r) => setTimeout(r, 500));
      expect(await p.page.evaluate(CARDS)).toEqual(golden.nodes);
      expect(await p.page.evaluate(EDGES)).toEqual(golden.edges);
      expect(golden.edges.length).toBeGreaterThan(0);
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("leaves the picked folder exactly as it was", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const copy = copyOf(FIXTURE, "terraform-estate");
    const before = listing(copy);
    const p = await open();
    try {
      await pick(p.page, copy);
      await settled(p.page);
      await pick(p.page, copy);
      await settled(p.page);
    } finally {
      await p.close();
    }
    expect(listing(copy)).toEqual(before);
  });

  it("says a folder with no Terraform holds no root, in serve's words, and draws nothing", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      await pick(p.page, folderOf("docs-only", { "README.md": "# not terraform\n" }));
      const s = await settled(p.page);
      expect(s.cards).toEqual([]);
      expect(s.note).toContain(localChant() ? "docs-only holds nothing this page draws" : "docs-only holds no Terraform root — no directory under it declares a `terraform` or `provider` block beside a resource, data or module block.");
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("without a chant that reads a project in a browser, says behold serve draws a chant project", { timeout: 120_000 }, async (ctx) => {
    if (!browser || localChant()) return ctx.skip();
    const p = await open();
    try {
      await pick(p.page, folderOf("chant-app", { "chant.config.ts": "export default {};\n", "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "b" {}\n` }));
      const s = await settled(p.page);
      expect(s.cards).toEqual([]);
      expect(s.note).toContain("chant-app is a chant project");
    } finally {
      await p.close();
    }
  });

  it("draws a root whose modules are out of reach, and names each one it could not read", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      const dir = folderOf("reach", {
        "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "kept" {}\nmodule "outside" {\n  source = "../outside"\n}\nmodule "remote" {\n  source = "git::https://example.com/modules/net.git"\n}\n`,
      });
      await pick(p.page, dir);
      const s = await settled(p.page);
      expect(s.cards).toContain("reach/reach/aws_s3_bucket.kept");
      expect(s.note).toContain("module.outside (../outside): outside the picked folder");
      expect(s.note).toContain("module.remote (git::https://example.com/modules/net.git): a registry or git source, not fetched");
      expect(requestProblems(p.seen, new URL(base).origin, files)).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("gives a root that does not parse a card that says so, as serve does", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      const dir = folderOf("broken", {
        "good/main.tf": `${TF_ROOT}resource "aws_s3_bucket" "ok" {}\n`,
        "bad/main.tf": `${TF_ROOT}resource "aws_s3_bucket" "bad" {\n  bucket = \n`,
      });
      await pick(p.page, dir);
      await settled(p.page);
      const cards: string[] = await until<string[]>(p.page, CARDS, (c) => c.includes("broken/bad/unreadable"), 60_000, "the unreadable root's card");
      expect(cards).toContain("broken/good/aws_s3_bucket.ok");
      const text: string = await p.page.evaluate(`document.querySelector('#graph [data-node-id="broken/bad/unreadable"]').textContent`);
      expect(text.length).toBeGreaterThan(0);
      expect(await p.page.evaluate(NOTE)).toContain("Did not parse: bad");
    } finally {
      await p.close();
    }
  });

  // --- behold#1323: the Policy tab ---------------------------------------------

  /** A temp copy of the policy fixture with this run's sentinel in place of the fixture's, and once more as a comment. */
  function policyCopy(): string {
    const copy = copyOf(POLICY_GOLDEN.dir, POLICY_GOLDEN.fixture);
    for (const f of ["main.tf", "plans/dev.json", "plans/ok.json"]) writeFileSync(join(copy, f), readFileSync(join(copy, f), "utf8").split("behold-folder-policy-sentinel-5e1c").join(SECRET));
    appendFileSync(join(copy, "main.tf"), `\n# ${SENTINEL}\n`);
    return copy;
  }
  const REFUSAL = `[...document.querySelectorAll("#tab-policy .policy-refusal")].map((e) => e.innerText).join("\\n")`;

  it("checks a saved plan with the ready-made sets: rings the denied card with serve's findings, shows the sensitive value replaced, and sends, stores and writes nothing", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const copy = policyCopy();
    const before = listing(copy);
    const golden = readPolicyGolden();
    const p = await open();
    try {
      await pick(p.page, copy);
      await until<string[]>(p.page, CARDS, (c) => c.includes(DENIED_CARD), 60_000, "the policy fixture's cards");
      // The folder's listing is as phase 1 draws it: the policy files and plans add no card.
      expect(await p.page.evaluate(CARDS)).toEqual(readGolden(POLICY_GOLDEN.fixture).nodes);
      await until<boolean>(p.page, `!!document.querySelector("#tab-policy .policy-pick")`, (x) => x, 30_000, "the saved plans");
      const offered: string[] = await p.page.evaluate(`[...document.querySelectorAll("#tab-policy .policy-pick")].map((b) => b.textContent).sort()`);
      expect(offered).toEqual(["plans/dev.json", "plans/ok.json"]);
      expect(await p.page.evaluate(`document.getElementById("policy-policy").value`)).toBe("policy");
      expect(p.seen.filter((r) => r.url.endsWith(`/${POLICY_SETS_JS}`))).toEqual([]);

      await checkSavedPlan(p.page, POLICY_GOLDEN.plan);
      expect(await until<string[]>(p.page, RINGED, (c) => c.length > 0, 60_000, "the ring")).toEqual([DENIED_CARD]);
      expect(await p.page.evaluate(TAB_FINDINGS)).toEqual({ denials: golden.denials, warnings: golden.warnings });
      expect(p.seen.filter((r) => r.url.endsWith(`/${POLICY_SETS_JS}`)).length).toBe(1);
      // What the plan changes on it, the password replaced.
      await p.page.evaluate(`document.querySelector("#tab-policy .policy-denial > summary").click()`);
      expect(await p.page.evaluate(`document.querySelector("#tab-policy .policy-change").innerText`)).toContain(SENSITIVE_MASK);
      // The card's own findings in the Inspect pane.
      await p.page.click(`#graph [data-node-id="${DENIED_CARD}"]`).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 500));

      const search: string = await p.page.evaluate("location.search");
      expect(new URLSearchParams(search).getAll("check")).toEqual(["plans/dev.json"]);
      const dom: string = await p.page.evaluate(`document.body.innerText + "\\n" + document.documentElement.outerHTML + "\\n" + location.href`);
      // The comment's sentinel is source the card may show; the sensitive one is nowhere.
      expect(dom.includes(SECRET)).toBe(false);
      expect(((await p.page.evaluate(STORAGE)) as string).includes(SENTINEL)).toBe(false);
      expect(p.seen.filter((r) => r.url.includes(SENTINEL) || (r.body ?? "").includes(SENTINEL) || (r.headers ?? "").includes(SENTINEL))).toEqual([]);
      expect(requestProblems(p.seen, new URL(base).origin, files)).toEqual([]);
      expect(p.seen.filter((r) => new URL(r.url).pathname.startsWith("/api/"))).toEqual([]);
      expect(await p.violations()).toEqual([]);
      expect(p.errors).toEqual([]);

      // Pick again checks again: the ring holds.
      await pick(p.page, copy);
      await new Promise((r) => setTimeout(r, 1000));
      expect(await until<string[]>(p.page, RINGED, (c) => c.length > 0, 60_000, "the ring after Pick again")).toEqual([DENIED_CARD]);
      expect(p.seen.filter((r) => r.url.endsWith(`/${POLICY_SETS_JS}`)).length).toBe(1);
    } finally {
      await p.close();
    }
    expect(listing(copy)).toEqual(before);
  });

  it("passes the plan with nothing to deny, and rings nothing", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ query: "?check=plans/ok.json" });
    try {
      await pick(p.page, policyCopy());
      await until<boolean>(p.page, `!!document.querySelector("#tab-policy .policy-status-passed")`, (x) => x, 60_000, "the passed block");
      expect(await p.page.evaluate(RINGED)).toEqual([]);
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("gives a plan named by link that is not a plan serve's plan-unreadable words", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ query: "?check=plans/notes.json" });
    try {
      await pick(p.page, policyCopy());
      const said = await until<string>(p.page, REFUSAL, (t) => t.length > 0, 60_000, "the refusal");
      expect(said).toContain("plans/notes.json has no format_version or planned_values, so it is not a show -json plan.");
      expect(await p.page.evaluate(RINGED)).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("says a policy of the person's own runs with behold serve, and runs none of it", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const copy = policyCopy();
    mkdirSync(join(copy, "policy-own"));
    // behold#1324: one that imports an npm package; any other own policy runs in the sandboxed frame.
    writeFileSync(join(copy, "policy-own", "no-public.ts"), 'import { policy, deny } from "@intentius/chant-lexicon-terraform/plan-policy";\nimport _ from "lodash";\nexport default policy((p) => { document.title = "ran"; return deny(String(_)); });\n');
    const p = await open({ query: `?${new URLSearchParams({ check: "plans/dev.json|policy-own" })}` });
    try {
      await pick(p.page, copy);
      const said = await until<string>(p.page, REFUSAL, (t) => t.length > 0, 60_000, "the refusal");
      expect(said).toContain("policy-own/no-public.ts runs with `behold serve`");
      expect(await p.page.evaluate(RINGED)).toEqual([]);
      expect(await p.page.evaluate("document.title")).not.toBe("ran");
      expect(p.seen.filter((r) => r.url.endsWith(`/${POLICY_SETS_JS}`))).toEqual([]);
    } finally {
      await p.close();
    }
  });

  /** Seed the page's Origin Private File System with a copy of `dir` named `name`, and pick it with the page's own button. */
  async function pickHandle(page: Page, name: string, files: Record<string, string>): Promise<void> {
    await page.evaluate(([n, f]: [string, Record<string, string>]) => (window as any).__seed(n, f), [name, files]);
    await page.click("#folder-pick");
  }
  const HAS_OBSERVER = `typeof FileSystemObserver === "function"`;
  const FOLLOW = `document.getElementById("folder-follow") ? document.getElementById("folder-follow").innerText : ""`;
  const WRITES = `(window.__calls || []).filter((c) => !/^get(File|Directory)Handle null$/.test(c))`;

  for (const mode of ["observer", "poll"] as const) {
    itDir(`follows an edit in the folder with no pick, through ${mode === "observer" ? "FileSystemObserver" : "the poll of the listing"}, and leaves the folder as it was`, { timeout: 180_000 }, async (ctx) => {
      if (!browser) return ctx.skip();
      const p = await open({ directoryPicker: true, noObserver: mode === "poll" });
      try {
        if (mode === "observer" && !(await p.page.evaluate(HAS_OBSERVER))) {
          console.warn("folder-page: this browser has no FileSystemObserver, so the observer path was not driven");
          return ctx.skip();
        }
        const planted = { ...filesOf(FIXTURE), "baseline/planted.tf": `# ${SENTINEL}\nvariable "planted" {\n  type      = string\n  sensitive = true\n  default   = "${SECRET}"\n}\n` };
        await pickHandle(p.page, "terraform-estate", planted);
        await settled(p.page);
        await new Promise((r) => setTimeout(r, 500));
        const golden = readGolden("terraform-estate");
        expect(await p.page.evaluate(CARDS)).toEqual(golden.nodes);
        expect(await p.page.evaluate(EDGES)).toEqual(golden.edges);
        expect(await p.page.evaluate(FOLLOW)).toBe("Following edits.");
        expect(await p.page.evaluate(`document.getElementById("folder-follow").dataset.mode`)).toBe(mode);
        expect(await p.page.evaluate(`document.getElementById("folder-pick").innerText`)).toBe("Pick again");
        const listed = (await p.page.evaluate("window.__list()")) as string[];

        // An edit in the editor: a new resource in a Terraform file, drawn within 2 s, with no pick.
        const edited = readFileSync(join(FIXTURE, "envs", "prod", "s3_bucket.artifacts.tf"), "utf8") + '\nresource "aws_sns_topic" "added" {\n  name = "added"\n}\n';
        const changed0 = (await p.page.evaluate("window.__changed")) as number;
        const t0 = Date.now();
        await p.page.evaluate(([f, t]: [string, string]) => (window as any).__put(f, t), ["envs/prod/s3_bucket.artifacts.tf", edited]);
        await until<string[]>(p.page, CARDS, (c) => c.includes("terraform-estate/prod/aws_sns_topic.added"), 2_000, "the added card within 2 s");
        console.log(`folder-page: ${mode} drew the edit in ${Date.now() - t0} ms`);
        expect(await p.page.evaluate(CARDS)).toEqual([...golden.nodes, "terraform-estate/prod/aws_sns_topic.added"].sort());
        expect(await p.page.evaluate("window.__changed")).toBeGreaterThan(changed0);

        // Changes the reader does not use redraw nothing: a README, a saved plan, git's config, a Terraform file under a skipped directory.
        await new Promise((r) => setTimeout(r, 1_500));
        const settledAt = (await p.page.evaluate("window.__changed")) as number;
        await p.page.evaluate(() => (window as any).__put("README.md", "# edited\n"));
        await p.page.evaluate(() => (window as any).__put("plans/dev.json", '{"format_version":"1.2","terraform_version":"1.9.0","planned_values":{}}'));
        await p.page.evaluate(() => (window as any).__put("node_modules/m/main.tf", 'resource "aws_sns_topic" "ignored" {}\n'));
        await p.page.evaluate(() => (window as any).__put(".git/config", "x"));
        await new Promise((r) => setTimeout(r, 3_000));
        expect(await p.page.evaluate("window.__changed")).toBe(settledAt);
        expect(await p.page.evaluate(CARDS)).toEqual([...golden.nodes, "terraform-estate/prod/aws_sns_topic.added"].sort());

        // Read-only: the picker was asked for `read`, and no call created, wrote, moved or removed.
        expect(await p.page.evaluate("window.__picks")).toEqual(['{"mode":"read"}']);
        expect(await p.page.evaluate(WRITES)).toEqual([]);
        expect(await p.page.evaluate(`window.__calls.filter((c) => /create/.test(c))`)).toEqual([]);
        // The folder holds what the test put there and nothing more: the listing of the first draw, plus the test's own writes.
        const after = (await p.page.evaluate("window.__list()")) as string[];
        const own = ["README.md", "plans/", "plans/dev.json", "node_modules/", "node_modules/m/", "node_modules/m/main.tf", ".git/", ".git/config", "envs/prod/s3_bucket.artifacts.tf"];
        const strip = (l: string[]) => l.filter((x) => !own.some((o) => x === o || x.startsWith(`${o} `)));
        expect(strip(after)).toEqual(strip(listed));
        expect(after.length).toBe(listed.length + own.length - 1);

        const stored: string = await p.page.evaluate(STORAGE);
        expect(stored.includes(SENTINEL)).toBe(false);
        expect(p.seen.filter((r) => r.url.includes(SENTINEL) || (r.body ?? "").includes(SENTINEL) || (r.headers ?? "").includes(SENTINEL))).toEqual([]);
        expect(requestProblems(p.seen, new URL(base).origin, files)).toEqual([]);
        expect(p.seen.filter((r) => new URL(r.url).pathname.startsWith("/api/"))).toEqual([]);
        expect(await p.violations()).toEqual([]);
        expect(p.errors).toEqual([]);
      } finally {
        await p.close();
      }
    });
  }

  itDir("offers to open the last folder again after a reload, draws nothing until the click, and keeps a handle and no file text", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ directoryPicker: true });
    try {
      const planted = { ...filesOf(FIXTURE), "baseline/planted.tf": `# ${SENTINEL}\nvariable "planted" {\n  type      = string\n  sensitive = true\n  default   = "${SECRET}"\n}\n` };
      expect(await p.page.evaluate(`document.getElementById("folder-reopen")`)).toBeNull();
      await pickHandle(p.page, "terraform-estate", planted);
      await settled(p.page);
      await new Promise((r) => setTimeout(r, 500));
      const golden = readGolden("terraform-estate");
      const first = (await p.page.evaluate(CARDS)) as string[];
      expect(first).toEqual(golden.nodes);
      // The handle is stored once the page drew; wait for it, then reload.
      await until<unknown[]>(p.page, HANDLE_STORE, (r) => r.length === 1, 10_000, "the handle in IndexedDB");

      await p.page.goto(base, { waitUntil: "domcontentloaded" }); // a reload, to the address the page was opened at
      await p.page.waitForSelector("#folder-reopen", { state: "visible", timeout: 30_000 });
      expect(await p.page.evaluate(`document.getElementById("folder-reopen").innerText`)).toBe("Open terraform-estate again");
      // Offered, not done: no permission asked, no card drawn.
      await new Promise((r) => setTimeout(r, 1_000));
      expect(await p.page.evaluate("window.__permissions")).toEqual([]);
      expect(await p.page.evaluate(CARDS)).toEqual([]);

      await p.page.click("#folder-reopen");
      await until<string[]>(p.page, CARDS, (c) => c.length >= first.length, 30_000, "the reopened folder's cards");
      await new Promise((r) => setTimeout(r, 500));
      expect(await p.page.evaluate(CARDS)).toEqual(first);
      expect(await p.page.evaluate(EDGES)).toEqual(golden.edges);
      expect(await p.page.evaluate("window.__permissions")).toEqual(['{"mode":"read"}']);
      expect(await p.page.evaluate(`document.getElementById("folder-follow").innerText`)).toBe("Following edits.");
      expect(await p.page.evaluate(`document.getElementById("folder-reopen").hidden`)).toBe(true);

      // What is kept: one handle, with its name and nothing else, and no file text anywhere.
      expect(await p.page.evaluate(HANDLE_STORE)).toEqual([{ keys: ["handle", "name"], name: "terraform-estate", kind: "directory", holdsText: false }]);
      const stored: string = await p.page.evaluate(STORAGE);
      expect(stored.includes(SENTINEL)).toBe(false);
      expect(stored).toContain("behold-folder/handles=");
      expect(await p.page.evaluate(WRITES)).toEqual([]);
      expect(requestProblems(p.seen, new URL(base).origin, files)).toEqual([]);
      expect(await p.violations()).toEqual([]);
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  itDir("draws a folder over the cap once, says it is not following, and offers Pick again", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ directoryPicker: true });
    try {
      const many: Record<string, string> = { "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "b" {}\n` };
      for (let i = 0; i < FOLLOW_MAX; i++) many[`extra/f${i}.tf`] = `# ${i}\n`;
      await pickHandle(p.page, "big", many);
      await until<string>(p.page, FOLLOW, (t) => t.length > 0, 120_000, "the follow note");
      expect(await p.page.evaluate(FOLLOW)).toBe(`Not following edits: the folder holds more than ${FOLLOW_MAX} files this page reads. Pick again to redraw.`);
      expect(await p.page.evaluate(`document.getElementById("folder-follow").dataset.mode`)).toBe("capped");
      expect(await p.page.evaluate(`document.getElementById("folder-pick").innerText`)).toBe("Pick again");
      expect(await p.page.evaluate("window.__picks")).toEqual(['{"mode":"read"}']);
      expect(await p.page.evaluate(WRITES)).toEqual([]);
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  itDir("stops following, and says so, when a folder grows past the cap", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ directoryPicker: true, noObserver: true });
    try {
      await pickHandle(p.page, "grows", { "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "b" {}\n` });
      await until<string>(p.page, FOLLOW, (t) => t === "Following edits.", 30_000, "following");
      await p.page.evaluate(async (n: number) => {
        for (let i = 0; i <= n; i++) await (window as any).__put(`more/f${i}.tf`, `# ${i}\n`);
      }, FOLLOW_MAX);
      await until<string>(p.page, FOLLOW, (t) => t.startsWith("Not following edits"), 30_000, "the follow to stop");
      expect(await p.page.evaluate(FOLLOW)).toBe(`Not following edits: the folder now holds more than ${FOLLOW_MAX} files this page reads. Pick again to redraw.`);
    } finally {
      await p.close();
    }
  });

  // --- behold#1322 with behold#1323: the Policy tab follows the folder --------

  const OFFERED = `[...document.querySelectorAll("#tab-policy .policy-pick")].map((b) => b.textContent).sort()`;
  /** The saved plans the Plan field offers once a check is shown. */
  const LISTED = `[...document.querySelectorAll("#tab-policy #policy-plans option")].map((o) => o.value).sort()`;

  for (const mode of ["observer", "poll"] as const) {
    itDir(`rechecks a saved plan when it is saved again, and lists a new plan, with no pick, through ${mode === "observer" ? "FileSystemObserver" : "the poll of the listing"}`, { timeout: 180_000 }, async (ctx) => {
      if (!browser) return ctx.skip();
      const p = await open({ directoryPicker: true, noObserver: mode === "poll" });
      try {
        if (mode === "observer" && !(await p.page.evaluate(HAS_OBSERVER))) {
          console.warn("folder-page: this browser has no FileSystemObserver, so the observer path was not driven");
          return ctx.skip();
        }
        const seeded = filesOf(policyCopy());
        await pickHandle(p.page, POLICY_GOLDEN.fixture, seeded);
        await until<string[]>(p.page, CARDS, (c) => c.includes(DENIED_CARD), 60_000, "the policy fixture's cards");
        expect(await p.page.evaluate(CARDS)).toEqual(readGolden(POLICY_GOLDEN.fixture).nodes);
        expect(await p.page.evaluate(FOLLOW)).toBe("Following edits.");
        expect(await until<string[]>(p.page, OFFERED, (o) => o.length > 0, 30_000, "the saved plans")).toEqual(["plans/dev.json", "plans/ok.json"]);
        expect(p.seen.filter((r) => r.url.endsWith(`/${POLICY_SETS_JS}`))).toEqual([]);

        // The check, through the directory's file handles.
        await checkSavedPlan(p.page, POLICY_GOLDEN.plan);
        expect(await until<string[]>(p.page, RINGED, (c) => c.length > 0, 60_000, "the ring")).toEqual([DENIED_CARD]);
        const golden = readPolicyGolden();
        expect(await p.page.evaluate(TAB_FINDINGS)).toEqual({ denials: golden.denials, warnings: golden.warnings });
        await new Promise((r) => setTimeout(r, 1_500));
        const changed0 = (await p.page.evaluate("window.__changed")) as number;

        // (a) The plan saved again, now one that passes: the ring clears with no pick, and the graph is not redrawn.
        await p.page.evaluate(([f, t]: [string, string]) => (window as any).__put(f, t), ["plans/dev.json", seeded["plans/ok.json"]!]);
        await until<string[]>(p.page, RINGED, (c) => c.length === 0, 10_000, "the ring to clear");
        await until<boolean>(p.page, `!!document.querySelector("#tab-policy .policy-status-passed")`, (x) => x, 10_000, "the passed block");
        expect(await p.page.evaluate("window.__changed")).toBe(changed0);

        // (b) A new plan saved beside it: listed with no pick.
        await p.page.evaluate(([f, t]: [string, string]) => (window as any).__put(f, t), ["plans/staging.json", seeded["plans/dev.json"]!]);
        expect(await until<string[]>(p.page, LISTED, (o) => o.includes("plans/staging.json"), 10_000, "the new plan in the list")).toEqual(["plans/dev.json", "plans/ok.json", "plans/staging.json"]);
        expect(await p.page.evaluate("window.__changed")).toBe(changed0);

        // One pick, read-only; the sets were loaded once; nothing sent, stored or shown of the sensitive value.
        expect(await p.page.evaluate("window.__picks")).toEqual(['{"mode":"read"}']);
        expect(await p.page.evaluate(WRITES)).toEqual([]);
        expect(await p.page.evaluate(`window.__calls.filter((c) => /create/.test(c))`)).toEqual([]);
        expect(p.seen.filter((r) => r.url.endsWith(`/${POLICY_SETS_JS}`)).length).toBe(1);
        const dom: string = await p.page.evaluate(`document.body.innerText + "\\n" + document.documentElement.outerHTML + "\\n" + location.href`);
        expect(dom.includes(SECRET)).toBe(false);
        expect(((await p.page.evaluate(STORAGE)) as string).includes(SENTINEL)).toBe(false);
        expect(p.seen.filter((r) => r.url.includes(SENTINEL) || (r.body ?? "").includes(SENTINEL) || (r.headers ?? "").includes(SENTINEL))).toEqual([]);
        expect(requestProblems(p.seen, new URL(base).origin, files)).toEqual([]);
        expect(p.seen.filter((r) => new URL(r.url).pathname.startsWith("/api/"))).toEqual([]);
        expect(await p.violations()).toEqual([]);
        expect(p.errors).toEqual([]);
      } finally {
        await p.close();
      }
    });
  }

  // --- behold#1322 with behold#1324: a person's own policy, read through the directory's handles -------

  for (const mode of ["observer", "poll"] as const) {
    itDir(`runs a person's own policy from a followed folder, and rechecks when a file it imports is saved again, through ${mode === "observer" ? "FileSystemObserver" : "the poll of the listing"}`, { timeout: 180_000 }, async (ctx) => {
      if (!browser) return ctx.skip();
      // A named file: its bundle root is its directory, so the helper beside it is watched though the check never named it.
      const policy = "policies/sizes/instance-size.ts";
      const p = await open({ directoryPicker: true, noObserver: mode === "poll", query: `?${new URLSearchParams({ check: `plans/dev.json|${policy}` })}` });
      try {
        if (mode === "observer" && !(await p.page.evaluate(HAS_OBSERVER))) {
          console.warn("folder-page: this browser has no FileSystemObserver, so the observer path was not driven");
          return ctx.skip();
        }
        const seeded = filesOf(OWN_POLICY_GOLDEN.dir);
        await pickHandle(p.page, OWN_POLICY_GOLDEN.fixture, seeded);
        const ringed = await until<string[]>(p.page, RINGED, (c) => c.length > 0, 90_000, "the ring");
        expect(ringed.some((id) => id.includes("aws_instance.big"))).toBe(true);
        const sizes = readOwnPolicyGolden().cases.find((c) => c.policy === "policies/sizes")! as { denials: unknown[]; warnings: unknown[] };
        expect(await p.page.evaluate(TAB_FINDINGS)).toEqual({ denials: sizes.denials, warnings: sizes.warnings });
        expect(await p.page.evaluate(FOLLOW)).toBe("Following edits.");
        await new Promise((r) => setTimeout(r, 1_500));
        const changed0 = (await p.page.evaluate("window.__changed")) as number;

        // The helper saved again, allowing the size: the ring clears with no pick, and the graph is not redrawn.
        const helper = "policies/sizes/lib/sizes.ts";
        await p.page.evaluate(([f, t]: [string, string]) => (window as any).__put(f, t), [helper, 'export const ALLOWED_SIZES: readonly string[] = ["t3.micro", "t3.small", "m5.large"];\n']);
        await until<string[]>(p.page, RINGED, (c) => c.length === 0, 15_000, "the ring to clear");
        await until<boolean>(p.page, `!!document.querySelector("#tab-policy .policy-status-passed")`, (x) => x, 15_000, "the passed block");
        // And saved back: the denial returns.
        await p.page.evaluate(([f, t]: [string, string]) => (window as any).__put(f, t), [helper, seeded[helper]!]);
        expect((await until<string[]>(p.page, RINGED, (c) => c.length > 0, 15_000, "the ring again")).some((id) => id.includes("aws_instance.big"))).toBe(true);
        expect(await p.page.evaluate("window.__changed")).toBe(changed0);

        // One pick, read-only; the build and the frame were loaded once; only the bundle's files were requested.
        expect(await p.page.evaluate("window.__picks")).toEqual(['{"mode":"read"}']);
        expect(await p.page.evaluate(WRITES)).toEqual([]);
        expect(await p.page.evaluate(`window.__calls.filter((c) => /create/.test(c))`)).toEqual([]);
        for (const f of [OWN_POLICY_JS, POLICY_BUILD_JS]) expect(p.seen.filter((r) => r.url.endsWith(`/${f}`)).length).toBe(1);
        // The page's own address carries the check named by link; every other request is a bundle file with no query.
        expect(p.seen[0]!.url).toBe(`${base}?${new URLSearchParams({ check: `plans/dev.json|${policy}` })}`);
        expect(requestProblems(p.seen.slice(1), new URL(base).origin, files)).toEqual([]);
        expect(p.seen.filter((r) => new URL(r.url).pathname.startsWith("/api/"))).toEqual([]);
        expect(await p.violations()).toEqual([]);
        expect(p.errors).toEqual([]);
      } finally {
        await p.close();
      }
    });
  }

  it("keeps the phase 1 page where there is no directory picker: the input, Pick again, no handle store", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      expect(await p.page.evaluate(`typeof showDirectoryPicker`)).toBe("undefined");
      expect(await p.page.evaluate(`document.getElementById("folder-pick").tagName`)).toBe("LABEL");
      expect(await p.page.evaluate(`document.getElementById("folder-reopen")`)).toBeNull();
      await pick(p.page, copyOf(FIXTURE, "terraform-estate"));
      await settled(p.page);
      expect(await p.page.evaluate(`document.getElementById("folder-pick").innerText`)).toBe("Pick again");
      expect(await p.page.evaluate(FOLLOW)).toBe("Pick again to see edits.");
      expect(await p.page.evaluate(`indexedDB.databases().then((d) => d.map((x) => x.name))`)).toEqual([]);
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("names the browsers it needs, and shows no picker, where the input cannot pick a folder", { timeout: 60_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ noPicker: true });
    try {
      expect(await p.page.evaluate(`document.getElementById("folder-no-picker").innerText`)).toBe("This page needs a browser that can open a folder: Chrome, Edge, Firefox or Safari.");
      expect(await p.page.evaluate(`document.querySelectorAll("#folder-input, input[type=file]").length`)).toBe(0);
    } finally {
      await p.close();
    }
  });
});
