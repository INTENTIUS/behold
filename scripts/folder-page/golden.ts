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
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const GOLDEN_DIR = join(ROOT, "src", "__fixtures__", "folder-page");

/** The folders a golden is kept for: the issue's fixture (a loose folder), and the example estate (a declared Terraform workspace, with edges). */
export const GOLDEN_FIXTURES = [
  { name: "terraform-estate", dir: join(ROOT, "src", "__fixtures__", "terraform-estate") },
  { name: "example-terraform-estate", dir: join(ROOT, "example-terraform-estate") },
] as const;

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

/** `behold serve` on a temp copy of `dir`, and its `GET /api/graph?detail=2` as a golden. `env` reaches the server (BEHOLD_CHANT_BIN and the like). */
export async function serveGolden(name: string, dir: string, env: NodeJS.ProcessEnv = process.env): Promise<Golden> {
  const parent = mkdtempSync(join(tmpdir(), "behold-folder-golden-"));
  const copy = join(parent, name);
  cpSync(dir, copy, { recursive: true });
  const port = await freePort();
  let log = "";
  const child = spawn(process.execPath, ["--import", "tsx", join(ROOT, "src", "cli.ts"), "serve", copy, "--port", String(port)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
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
    const res = await fetch(`${base}/api/graph?detail=2`);
    const body = (await res.json()) as { ir?: { nodes: Array<{ id: string }>; edges: Array<{ from: string; to: string }> }; error?: string };
    if (!res.ok || !body.ir) throw new Error(`GET /api/graph answered ${res.status}: ${body.error ?? "no ir"}`);
    return goldenOf(name, body.ir);
  } finally {
    child.kill("SIGTERM");
    rmSync(parent, { recursive: true, force: true });
  }
}

async function main(argv: string[]): Promise<number> {
  const check = argv.includes("--check");
  let failed = 0;
  for (const f of GOLDEN_FIXTURES) {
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
