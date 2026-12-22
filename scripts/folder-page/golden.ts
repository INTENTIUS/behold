/**
 * behold#1319: the goldens the folder page's graph is held to, from `behold
 * serve` with a real chant.
 *
 *   npx tsx scripts/folder-page/golden.ts            rewrite src/__fixtures__/folder-page/golden-*.json
 *   npx tsx scripts/folder-page/golden.ts --check    exit 1 when serve's answer differs from a golden
 *
 * For each fixture folder it serves a temp copy (named as the fixture, since
 * the folder's name is the member the ids are under), reads `GET
 * /api/graph?detail=2`, and keeps the node ids and the edges as `from -> to`,
 * sorted and without lint fields. src/folder-page.test.ts compares what the
 * page draws with these, and, with BEHOLD_TEST_CHANT_BIN set, these with a
 * live serve.
 *
 * behold#1323: and the Policy tab's golden, golden-policy-folder-policy.json:
 * serve's `GET /api/policy/check` over src/__fixtures__/folder-policy's
 * plans/dev.json with policy/aws.ts (`export * from` the lexicon's
 * `plan-rules/aws`), its findings after masking. Serve reads that fixture in
 * place, so the policy's import resolves to behold's own lexicon; serve
 * writes nothing there.
 *
 * behold#1324: and the own-policy golden, golden-own-policy-folder-own-policy.json:
 * serve's `GET /api/policy/check` over src/__fixtures__/folder-own-policy for
 * each pair in OWN_POLICY_GOLDEN.cases, chant's own fixtures among them. A
 * verdict keeps its findings after masking; a refusal keeps its code and
 * chant's words, with serve's lead-in and the fixture's absolute path taken
 * out, so the page's words for the same failure can be compared.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { linkChantPackages, localChant, localChantBin, repin } from "./local-chant.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const GOLDEN_DIR = join(ROOT, "src", "__fixtures__", "folder-page");

/** The folders a golden is kept for: the issue's fixture (a loose folder), and the example estate (a declared Terraform workspace, with edges). */
export const GOLDEN_FIXTURES = [
  { name: "terraform-estate", dir: join(ROOT, "src", "__fixtures__", "terraform-estate") },
  { name: "example-terraform-estate", dir: join(ROOT, "example-terraform-estate") },
  { name: "folder-policy", dir: join(ROOT, "src", "__fixtures__", "folder-policy") },
] as const;

const source = (name: string) => ({ name, dir: join(ROOT, "src", "__fixtures__", "folder-sources", name) });
/**
 * behold#1345: a folder of each kind the page draws, with its golden from `behold serve`. Written and read only with a
 * chant that reads them in a browser: `BEHOLD_LOCAL_CHANT=<checkout> npx tsx scripts/folder-page/golden.ts --sources`.
 */
export const SOURCE_FIXTURES = [
  ...["manifests", "argo", "flux", "cloudformation", "cdk", "pulumi", "mixed"].map(source),
  { name: "kustomize", dir: join(ROOT, "wasm", "kustomize", "testdata") },
  { name: "chart", dir: join(ROOT, "wasm", "helm", "testdata", "demo") },
  ...["example-shop-terraform", "example-shop-chant", "example-three-cloud", "example-argo-estate", "example-flux-estate"].map((name) => ({ name, dir: join(ROOT, name) })),
];

/** behold#1323: the plan and policy the Policy tab's golden checks, in src/__fixtures__/folder-policy. */
export const POLICY_GOLDEN = { fixture: "folder-policy", dir: join(ROOT, "src", "__fixtures__", "folder-policy"), plan: "plans/dev.json", policy: "policy/aws.ts" } as const;

export interface Finding {
  rule: string | null;
  resource: string | null;
  message: string;
}

export interface PolicyGolden {
  fixture: string;
  plan: string;
  policy: string;
  denials: Finding[];
  warnings: Finding[];
}

export const policyGoldenPath = () => join(GOLDEN_DIR, `golden-policy-${POLICY_GOLDEN.fixture}.json`);

export function readPolicyGolden(): PolicyGolden {
  return JSON.parse(readFileSync(policyGoldenPath(), "utf8")) as PolicyGolden;
}

/** A check's view as the golden keeps it: the findings, nothing else. */
export function policyGoldenOf(plan: string, policy: string, view: { denials: Finding[]; warnings: Finding[] }): PolicyGolden {
  const f = (x: Finding): Finding => ({ rule: x.rule, resource: x.resource, message: x.message });
  return { fixture: POLICY_GOLDEN.fixture, plan, policy, denials: view.denials.map(f), warnings: view.warnings.map(f) };
}

/** behold#1324: the own-policy fixture and the plan and policy pairs its golden holds. */
export const OWN_POLICY_GOLDEN = {
  fixture: "folder-own-policy",
  dir: join(ROOT, "src", "__fixtures__", "folder-own-policy"),
  cases: [
    { plan: "plans/dev.json", policy: "policies/deny" },
    { plan: "plans/dev.json", policy: "policies/empty" },
    { plan: "plans/dev.json", policy: "policies/unknown" },
    { plan: "plans/password.json", policy: "policies/password" },
    { plan: "plans/dev.json", policy: "policies/sizes" },
  ],
} as const;

/** One pair's answer: a verdict, or a refusal with chant's words. */
export type OwnPolicyCase = { plan: string; policy: string } & ({ denials: Finding[]; warnings: Finding[] } | { code: string; said: string });

export interface OwnPolicyGolden {
  fixture: string;
  cases: OwnPolicyCase[];
}

export const ownPolicyGoldenPath = () => join(GOLDEN_DIR, `golden-own-policy-${OWN_POLICY_GOLDEN.fixture}.json`);

export function readOwnPolicyGolden(): OwnPolicyGolden {
  return JSON.parse(readFileSync(ownPolicyGoldenPath(), "utf8")) as OwnPolicyGolden;
}

/** What serve's refusal says chant said: its lead-in and the project's path taken out. */
export function serveSaid(error: string, root: string): string {
  return error.replace(/^chant plan policy could not run the policies\.\n/, "").replace(/^chant plan policy: /, "").split(`${root}/`).join("");
}

/** What the page's refusal says the policies said: its lead-in taken out. */
export function pageSaid(error: string): string {
  return error.replace(/^The policies could not be run\.\n/, "");
}

export interface Golden {
  fixture: string;
  detail: 2;
  nodes: string[];
  edges: string[];
}

export const goldenPath = (name: string) => join(GOLDEN_DIR, `golden-${name}.json`);

/** A graph answer as a golden: its node ids and its edges, sorted, nothing else. */
export function goldenOf(fixture: string, ir: { nodes: Array<{ id: string }>; edges: Array<{ from: string; to: string }> }): Golden {
  return {
    fixture,
    detail: 2,
    nodes: [...new Set(ir.nodes.map((n) => n.id))].sort(),
    edges: [...new Set(ir.edges.map((e) => `${e.from} -> ${e.to}`))].sort(),
  };
}

export function readGolden(name: string): Golden {
  return JSON.parse(readFileSync(goldenPath(name), "utf8")) as Golden;
}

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

/** `behold serve` on `dir`, answering `fn` with its base address. `env` reaches the server (BEHOLD_CHANT_BIN and the like). */
async function withServe<T>(dir: string, env: NodeJS.ProcessEnv, fn: (base: string) => Promise<T>): Promise<T> {
  const port = await freePort();
  let log = "";
  const child = spawn(process.execPath, ["--import", "tsx", join(ROOT, "src", "cli.ts"), "serve", dir, "--port", String(port)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  try {
    const base = `http://127.0.0.1:${port}`;
    for (const end = Date.now() + 120_000; ; ) {
      if (child.exitCode !== null) throw new Error(`behold serve exited ${child.exitCode}:\n${log.slice(-2000)}`);
      const r = await fetch(`${base}/api/project`).catch(() => null);
      if (r) {
        await r.arrayBuffer();
        break;
      }
      if (Date.now() > end) throw new Error(`behold serve did not answer:\n${log.slice(-2000)}`);
      await new Promise((ok) => setTimeout(ok, 250));
    }
    return await fn(base);
  } finally {
    child.kill("SIGTERM");
  }
}

/** `behold serve` on a temp copy of `dir`, and its `GET /api/graph?detail=2` as a golden. `env` reaches the server (BEHOLD_CHANT_BIN and the like). */
export async function serveGolden(name: string, dir: string, env: NodeJS.ProcessEnv = process.env): Promise<Golden> {
  const parent = mkdtempSync(join(tmpdir(), "behold-folder-golden-"));
  const copy = join(parent, name);
  // Installed packages are not copied: a chant project's imports resolve to the linked ones beside the copy.
  cpSync(dir, copy, { recursive: true, filter: (p) => basename(p) !== "node_modules" });
  linkChantPackages(parent, ROOT);
  repin(copy);
  const local = localChant();
  try {
    return await withServe(copy, local ? { BEHOLD_CHANT_BIN: localChantBin(local), ...env } : env, async (base) => {
      const res = await fetch(`${base}/api/graph?detail=2`);
      const body = (await res.json()) as { ir?: { nodes: Array<{ id: string }>; edges: Array<{ from: string; to: string }> }; error?: string };
      if (!res.ok || !body.ir) throw new Error(`GET /api/graph answered ${res.status}: ${body.error ?? "no ir"}`);
      return goldenOf(name, body.ir);
    });
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
}

/** behold#1323: `behold serve`'s Policy tab check over the policy fixture, read in place, as a golden. */
export async function servePolicyGolden(env: NodeJS.ProcessEnv = process.env): Promise<PolicyGolden> {
  const g = POLICY_GOLDEN;
  return withServe(g.dir, env, async (base) => {
    const res = await fetch(`${base}/api/policy/check?${new URLSearchParams({ plan: g.plan, policy: g.policy })}`);
    const body = (await res.json()) as { view?: { denials: Finding[]; warnings: Finding[] }; error?: string };
    if (!res.ok || !body.view) throw new Error(`GET /api/policy/check answered ${res.status}: ${body.error ?? "no view"}`);
    return policyGoldenOf(g.plan, g.policy, body.view);
  });
}

/** behold#1324: `behold serve`'s check of each own-policy pair, read in place, as a golden. */
export async function serveOwnPolicyGolden(env: NodeJS.ProcessEnv = process.env): Promise<OwnPolicyGolden> {
  const g = OWN_POLICY_GOLDEN;
  const root = realpathSync(g.dir);
  return withServe(g.dir, env, async (base) => {
    const cases: OwnPolicyCase[] = [];
    for (const c of g.cases) {
      const res = await fetch(`${base}/api/policy/check?${new URLSearchParams({ plan: c.plan, policy: c.policy })}`);
      const body = (await res.json()) as { view?: { denials: Finding[]; warnings: Finding[] }; error?: string; code?: string };
      if (body.view) cases.push({ ...policyGoldenOf(c.plan, c.policy, body.view), plan: c.plan, policy: c.policy });
      else if (body.code && body.error) cases.push({ plan: c.plan, policy: c.policy, code: body.code, said: serveSaid(body.error, root) });
      else throw new Error(`GET /api/policy/check for ${c.policy} answered ${res.status} with neither a view nor a refusal`);
    }
    return { fixture: g.fixture, cases: cases.map((c) => ("said" in c ? c : { plan: c.plan, policy: c.policy, denials: c.denials, warnings: c.warnings })) };
  });
}

async function main(argv: string[]): Promise<number> {
  const check = argv.includes("--check");
  let failed = 0;
  const sources = argv.includes("--sources");
  for (const f of sources ? SOURCE_FIXTURES : GOLDEN_FIXTURES) {
    const g = await serveGolden(f.name, f.dir);
    const text = `${JSON.stringify(g, null, 2)}\n`;
    if (check) {
      const same = existsSync(goldenPath(f.name)) && readFileSync(goldenPath(f.name), "utf8") === text;
      process.stdout.write(`${same ? "ok  " : "FAIL"}  ${basename(goldenPath(f.name))}: ${g.nodes.length} nodes, ${g.edges.length} edges${same ? "" : ", not what serve draws"}\n`);
      if (!same) failed++;
    } else {
      writeFileSync(goldenPath(f.name), text);
      process.stdout.write(`wrote ${goldenPath(f.name)}: ${g.nodes.length} nodes, ${g.edges.length} edges\n`);
    }
  }
  if (sources) return failed ? 1 : 0;
  const pg = await servePolicyGolden();
  const ptext = `${JSON.stringify(pg, null, 2)}\n`;
  if (check) {
    const same = existsSync(policyGoldenPath()) && readFileSync(policyGoldenPath(), "utf8") === ptext;
    process.stdout.write(`${same ? "ok  " : "FAIL"}  ${basename(policyGoldenPath())}: ${pg.denials.length} denials, ${pg.warnings.length} warnings${same ? "" : ", not what serve's Policy tab answers"}\n`);
    if (!same) failed++;
  } else {
    writeFileSync(policyGoldenPath(), ptext);
    process.stdout.write(`wrote ${policyGoldenPath()}: ${pg.denials.length} denials, ${pg.warnings.length} warnings\n`);
  }
  const og = await serveOwnPolicyGolden();
  const otext = `${JSON.stringify(og, null, 2)}\n`;
  if (check) {
    const same = existsSync(ownPolicyGoldenPath()) && readFileSync(ownPolicyGoldenPath(), "utf8") === otext;
    process.stdout.write(`${same ? "ok  " : "FAIL"}  ${basename(ownPolicyGoldenPath())}: ${og.cases.length} pairs${same ? "" : ", not what serve's Policy tab answers"}\n`);
    if (!same) failed++;
  } else {
    writeFileSync(ownPolicyGoldenPath(), otext);
    process.stdout.write(`wrote ${ownPolicyGoldenPath()}: ${og.cases.length} pairs\n`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`folder-page golden: ${(e as Error).message}\n`);
      process.exit(2);
    },
  );
}
