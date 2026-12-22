/// <reference lib="dom" />
// The folder page's graph database pane and its demo links, driven in a real headless Chromium under the
// bundle's own _headers, as src/folder-page.test.ts drives the rest of the page. The browser cases skip,
// saying so, where no browser launches. Nothing here writes outside a temp folder.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineOrSkip } from "./folder-page-engines.ts";
import { plain } from "./graph-db/browser-rows.ts";
import { FOLDER_PAGE_CSP, GRAPH_ONLY_FILES, GRAPH_WORKER_CSP, LBUG_WORKER_FILE, buildFolderPageBundle, headersFile, type BundleResult } from "../scripts/folder-page/bundle.ts";
import { CARDS, EDGES, GRAPH_PANE, askCypher, checkFiles, checkGraphFiles, graphReady, requestProblems, serveBundle, servedFiles, until, type GraphPaneSeen, type Seen } from "../scripts/folder-page/check.ts";
import { DEMO_MAX_BYTES, DemoRefusal, readDemos, secretLooking } from "../scripts/folder-page/demos.ts";
import { readGolden } from "../scripts/folder-page/golden.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = join(import.meta.dirname, "..");
const FIXTURE = join(ROOT, "src", "__fixtures__", "terraform-estate");

const ESTATE = join(ROOT, "example-terraform-estate");

/** The page's policy as #1319 names it, and the graph database worker's, word for word. */
const PAGE_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const WORKER_CSP = "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const made: string[] = [];
const temp = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
/** A demo list of these tests' own: this file does not depend on which demos the repository ships. */
function demoList(demos: object[]): string {
  const f = join(temp("behold-demo-list-"), "demos.json");
  writeFileSync(f, JSON.stringify({ demos }));
  return f;
}
const DEMOS = [
  { name: "estate", title: "An estate", description: "Two roots.", dir: "example-terraform-estate" },
  { name: "checked", title: "A checked folder", description: "With a plan.", dir: "src/__fixtures__/folder-policy", check: { plan: "plans/dev.json", policy: "policy/aws.ts" } },
];

let built: BundleResult;
let out = "";
beforeAll(async () => {
  out = join(temp("behold-folder-graph-"), "site");
  built = await buildFolderPageBundle({ out, demos: demoList(DEMOS) });
}, 180_000);

describe("the graph database and the demos in the folder page's bundle", () => {
  it("leaves the page's policy as it was and gives the engine's worker, alone, 'unsafe-eval'", () => {
    expect(FOLDER_PAGE_CSP).toBe(PAGE_CSP);
    expect(GRAPH_WORKER_CSP).toBe(WORKER_CSP);
    const headers = readFileSync(join(out, "_headers"), "utf8");
    expect(headers.startsWith(headersFile() + "/sandbox\n")).toBe(true);
    const [before, worker] = headers.split(`/${LBUG_WORKER_FILE}\n`);
    expect(worker).toBe(`  ! Content-Security-Policy\n  Content-Security-Policy: ${WORKER_CSP}\n`);
    expect(before).not.toContain("'unsafe-eval'");
  });

  it("holds the engine to the package's bytes, every file to its ceiling, and the demos to their indexes", { timeout: 60_000 }, async () => {
    expect((await checkGraphFiles(out)).filter((v) => !v.ok).map((v) => v.line)).toEqual([]);
  });

  it("answers every file of the bundle with the policy its path is given", { timeout: 60_000 }, async () => {
    const s = await serveBundle(out, "static");
    try {
      expect((await checkFiles(s.base, out)).filter((v) => !v.ok).map((v) => v.line)).toEqual([]);
    } finally {
      s.stop();
    }
  });

  it("copies a demo's files as a pick keeps them, and its check's plan and policy", () => {
    expect(built.demos.map((d) => d.name)).toEqual(["estate", "checked"]);
    const at = (d: string) => JSON.parse(readFileSync(join(out, "demos", d, "index.json"), "utf8")) as { folder: string; files: Array<{ path: string; bytes: number; nameOnly?: boolean }> };
    expect(at("estate").folder).toBe("example-terraform-estate");
    expect(at("checked").files.map((f) => f.path)).toEqual(expect.arrayContaining(["plans/dev.json", "policy/aws.ts"]));
    for (const d of ["estate", "checked"]) for (const f of at(d).files) expect(existsSync(join(out, "demos", d, f.path)), `${d}/${f.path}`).toBe(!f.nameOnly);
  });

  it("refuses a demo that holds a secret-looking file, is too large, or has no such plan, and leaves out one the page reads nothing of", async () => {
    const root = temp("behold-demo-root-");
    const demo = (name: string, files: Record<string, string>, more: object = {}) => {
      for (const [p, text] of Object.entries({ "main.tf": 'resource "aws_sns_topic" "a" {}\n', ...files })) {
        mkdirSync(join(root, name, p, ".."), { recursive: true });
        writeFileSync(join(root, name, p), text);
      }
      return () => readDemos(root, demoList([{ name, title: "t", description: "d", dir: name, ...more }]));
    };
    expect(demo("plain", {})()[0]!.files.map((f) => f.path)).toEqual(["main.tf"]);
    expect(demo("env", { ".env": "A=1" })).toThrow(DemoRefusal);
    expect(demo("env", { ".env": "A=1" })).toThrow(/\.env looks like it carries a secret/);
    expect(demo("state", { "terraform.tfstate": "{}" })).toThrow(/looks like it carries a secret/);
    expect(demo("key", { "k.tf": `# -----BEGIN RSA ${"PRIVATE"} KEY-----\n` })).toThrow(/a private key/);
    expect(demo("large", { "big.tf": `# ${"x".repeat(DEMO_MAX_BYTES)}\n` })).toThrow(/over/);
    expect(demo("plan", {}, { check: { plan: "plans/none.json", policy: "main.tf" } })).toThrow(/it has no plans\/none\.json/);
    expect(demo("outside", {}, { dir: "../x" })).toThrow(/not a folder of this repository/);
    expect(secretLooking("a.tf", "AKIAIOSFODNN7EXAMPLE")).toBeUndefined();
  });

  it("writes a demo's check into the address the Policy tab reads, and leaves a person's own", async () => {
    const { demoAddress } = (await import(join(ROOT, "web", "folder-mode.js"))) as { demoAddress(s: string, d: object[]): { name: string | null; demo: { name: string } | null; ask: object | null; search: string } };
    expect(new URLSearchParams(demoAddress("?demo=checked&check=1", DEMOS).search).getAll("check")).toEqual(["plans/dev.json|policy/aws.ts"]);
    expect(new URLSearchParams(demoAddress("?demo=checked&check=plans/x.json", DEMOS).search).getAll("check")).toEqual(["plans/x.json"]);
    // The plain link draws the demo unchecked.
    expect(new URLSearchParams(demoAddress("?demo=checked", DEMOS).search).getAll("check")).toEqual([]);
    // A question in the address is asked of the checked demo.
    expect(new URLSearchParams(demoAddress("?demo=checked&ask=findings-denied", DEMOS).search).getAll("check")).toEqual(["plans/dev.json|policy/aws.ts"]);
    expect(new URLSearchParams(demoAddress("?demo=estate&check=1", DEMOS).search).getAll("check")).toEqual([]);
    expect(demoAddress("?demo=nope&ask=dependents-all&node=a", DEMOS)).toMatchObject({ name: "nope", demo: null, ask: { id: "dependents-all", node: "a" } });
    expect(demoAddress("?check=plans/x.json", DEMOS)).toEqual({ name: null, demo: null, ask: null, search: "?check=plans/x.json" });
  });

  it("links a demo and its repaired twin, and takes the check and the question along", async () => {
    const { twinLink } = (await import(join(ROOT, "web", "folder-mode.js"))) as { twinLink(d: object | null, all: object[], s: string, ask?: object | null): { href: string; words: string } | null };
    const all = [{ name: "a", fixed: "b" }, { name: "b", broken: "a" }, { name: "c" }];
    expect(twinLink(all[0]!, all, "?demo=a")).toEqual({ href: "./?demo=b", words: "See it repaired" });
    expect(twinLink(all[0]!, all, "?demo=a&check=plans%2Fprod.json")!.href).toBe("./?demo=b&check=1");
    expect(twinLink(all[1]!, all, "?demo=b&check=1", { id: "findings-denied", node: "" })).toEqual({ href: "./?demo=a&check=1&ask=findings-denied", words: "See it with the faults" });
    expect(twinLink(all[2]!, all, "")).toBeNull();
    expect(twinLink(null, all, "")).toBeNull();
    const root = temp("behold-demo-twins-");
    for (const d of ["a", "b"]) {
      mkdirSync(join(root, d), { recursive: true });
      writeFileSync(join(root, d, "main.tf"), "");
    }
    const row = (name: string, more: object) => ({ name, title: "t", description: "d", dir: name, ...more });
    expect(readDemos(root, demoList([row("a", { fixed: "b" }), row("b", { broken: "a" })])).map((d) => d.fixed ?? d.broken)).toEqual(["b", "a"]);
    expect(() => readDemos(root, demoList([row("a", { fixed: "b" }), row("b", {})]))).toThrow(/names it as "broken"/);
  });

  it("holds each repaired demo to the policy files of the one it repairs", () => {
    const demos = readDemos(ROOT);
    for (const d of demos.filter((x) => x.broken)) {
      const from = demos.find((x) => x.name === d.broken)!;
      for (const f of from.files.filter((x) => x.path.startsWith("policy/"))) expect(readFileSync(join(d.root, f.path), "utf8"), f.path).toBe(readFileSync(join(from.root, f.path), "utf8"));
    }
  });

  it("makes an engine's boxed and big numbers plain", () => {
    expect(plain({ a: Object(3), b: 5n, c: [Object(1), "x", null], d: 2n ** 70n })).toEqual({ a: 3, b: 5, c: [1, "x", null], d: String(2n ** 70n) });
  });
});

type Page = any;
interface Opened {
  page: Page;
  seen: Seen[];
  /** Everything the page has done is a GET of a bundle file, with no page error and no policy violation. */
  clean(): Promise<void>;
  close(): Promise<void>;
}

describe("the graph database pane and the demo links in Chromium", () => {
  let browser: Awaited<ReturnType<typeof engineOrSkip>> = null;
  let base = "";
  let stop: (() => void) | null = null;
  let files: Set<string>;
  beforeAll(async () => {
    browser = await engineOrSkip("folder-page-graph", "chromium");
    files = new Set(servedFiles(out));
    const s = await serveBundle(out, "static");
    base = s.base;
    stop = s.stop;
  }, 60_000);
  afterAll(async () => {
    stop?.();
    await browser?.close();
  });

  /** `handle`: `showDirectoryPicker` gives the origin's private directory `picked`, which `__put` writes; else the page has the file input. */
  async function open(query = "", handle = false): Promise<Opened> {
    const context = await browser!.newContext({ viewport: { width: 1400, height: 900 } });
    const seen: Seen[] = [];
    const errors: string[] = [];
    context.on("request", (r: any) => seen.push({ method: r.method(), url: r.url(), body: r.postData() }));
    context.on("response", (r: any) => {
      const s = seen.find((x) => x.url === r.url() && x.status === undefined);
      if (s) s.status = r.status();
    });
    const page = await context.newPage();
    page.on("pageerror", (e: Error) => errors.push(e.message));
    await page.addInitScript((h: boolean) => {
      const w = window as any;
      w.__csp = [];
      addEventListener("securitypolicyviolation", (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
      if (!h) return void delete w.showDirectoryPicker;
      const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("picked", { create: true });
      w.showDirectoryPicker = folder;
      w.__put = async (path: string, text: string) => {
        let d = await folder();
        const parts = path.split("/");
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
        const f = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await f.write(text);
        await f.close();
      };
    }, handle);
    await page.goto(base + query, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#folder-page", { state: "attached", timeout: 30_000 });
    return {
      page,
      seen,
      clean: async () => {
        expect(requestProblems(seen, new URL(base).origin, files)).toEqual([]);
        expect(await page.evaluate("window.__csp")).toEqual([]);
        expect(errors).toEqual([]);
      },
      close: () => context.close(),
    };
  }
  async function pick(page: Page, dir: string): Promise<void> {
    await page.evaluate(`document.getElementById("folder-input").value = ""`);
    await page.setInputFiles("#folder-input", dir);
  }
  const copyOf = (dir: string, name: string) => {
    const copy = join(temp("behold-graph-pick-"), name);
    cpSync(dir, copy, { recursive: true });
    return copy;
  };
  const drawn = (page: Page, n = 1) => until<string[]>(page, CARDS, (c) => c.length >= n, 60_000, "cards");
  const engineRequests = (seen: Seen[]) => seen.map((r) => new URL(r.url).pathname.slice(1)).filter((f) => (GRAPH_ONLY_FILES as readonly string[]).includes(f));
  const counts = (page: Page, test: (g: GraphPaneSeen) => boolean, what: string) => until<GraphPaneSeen>(page, GRAPH_PANE, (g) => !g.loading && test(g), 60_000, what);

  it("opens the pane on a picked folder, answers a question and typed Cypher, and requests the engine only then", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      const res = await p.page.request.get(base);
      expect(res.headers()["content-security-policy"]).toBe(PAGE_CSP);
      await pick(p.page, copyOf(ESTATE, "example-terraform-estate"));
      await drawn(p.page);
      await new Promise((r) => setTimeout(r, 1000));
      expect(engineRequests(p.seen)).toEqual([]);

      await p.page.click("#folder-ask");
      const pane = await graphReady(p.page);
      expect(pane.error).toBe("");
      expect(pane.engine).toContain("LadybugDB 0.22.3");
      expect([...new Set(engineRequests(p.seen))].sort()).toEqual([...GRAPH_ONLY_FILES].sort());

      const edge = await askCypher(p.page, "MATCH (a:Resource)-[:REF]->(b:Resource {kind: 'Terraform::Resource'}) RETURN b.key AS key, count(DISTINCT a.key) AS n ORDER BY n DESC, key LIMIT 1");
      expect(edge.error).toBe("");
      expect(Number(edge.rows[0]![1])).toBeGreaterThan(0);
      await p.page.evaluate(`(() => { document.getElementById("g-rows").textContent = ""; const s = document.getElementById("folder-graph-node"); s.value = ${JSON.stringify(edge.rows[0]![0])}; s.dispatchEvent(new Event("change")); })()`);
      await p.page.click('#folder-graph [data-question="dependents-all"]');
      const answer = await until<GraphPaneSeen>(p.page, GRAPH_PANE, (g) => !!g.error || g.rows.length > 0, 30_000, "the question's answer");
      expect(answer.error).toBe("");
      expect(answer.rows.length).toBeGreaterThanOrEqual(Number(edge.rows[0]![1]));

      // The engine refuses a write.
      expect((await askCypher(p.page, "CREATE (:Resource {key: 'x'})")).error).not.toBe("");
      await p.clean();
    } finally {
      await p.close();
    }
  });

  it("builds the rows again when another folder is picked", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      await pick(p.page, copyOf(FIXTURE, "terraform-estate"));
      await drawn(p.page);
      await p.page.click("#folder-ask");
      const first = await graphReady(p.page);
      await pick(p.page, copyOf(ESTATE, "example-terraform-estate"));
      const second = await counts(p.page, (g) => g.counts !== "" && g.counts !== first.counts, "the second folder's rows");
      expect(second.error).toBe("");
      const roots = await askCypher(p.page, "MATCH (r:Resource) WHERE r.key STARTS WITH 'prod/' RETURN count(r) AS n");
      expect(Number(roots.rows[0]![0])).toBeGreaterThan(0);
      await p.clean();
    } finally {
      await p.close();
    }
  });

  it("builds the rows again when an edit in the folder is followed", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open("", true);
    try {
      const put = (path: string, text: string) => p.page.evaluate(([f, t]: [string, string]) => (window as any).__put(f, t), [path, text]);
      await put("main.tf", 'provider "aws" {}\nresource "aws_sns_topic" "a" {\n  name = "a"\n}\n');
      await p.page.click("#folder-pick");
      await drawn(p.page);
      await p.page.click("#folder-ask");
      const first = await graphReady(p.page);
      expect(first.counts).toMatch(/^2 resources/);
      await put("more.tf", 'resource "aws_sns_topic" "b" {\n  name = aws_sns_topic.a.name\n}\n');
      const second = await counts(p.page, (g) => /^3 resources/.test(g.counts), "the edit's rows");
      expect(second.error).toBe("");
      await p.clean();
    } finally {
      await p.close();
    }
  });

  it("draws ?demo= as a pick of the same folder is drawn, and gives way to a pick", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const golden = readGolden("example-terraform-estate");
    const p = await open();
    const d = await open("?demo=estate");
    try {
      // The first screen lists the demos, each a link.
      expect(await p.page.evaluate(`[...document.querySelectorAll("#folder-demos a")].map((a) => [a.textContent, a.getAttribute("href")])`)).toEqual([["An estate", "./?demo=estate"], ["A checked folder", "./?demo=checked"]]);
      await pick(p.page, copyOf(ESTATE, "example-terraform-estate"));
      await drawn(p.page, golden.nodes.length);
      await drawn(d.page, golden.nodes.length);
      await new Promise((r) => setTimeout(r, 500));
      const [cards, edges] = [await p.page.evaluate(CARDS), await p.page.evaluate(EDGES)];
      expect(cards).toEqual(golden.nodes);
      expect(await d.page.evaluate(CARDS)).toEqual(cards);
      expect(await d.page.evaluate(EDGES)).toEqual(edges);
      expect(d.seen.some((r) => new URL(r.url).pathname === "/demos/estate/index.json")).toBe(true);
      expect(engineRequests(d.seen)).toEqual([]);

      await pick(d.page, copyOf(FIXTURE, "terraform-estate"));
      await until<string[]>(d.page, CARDS, (c) => c.some((x) => x.startsWith("terraform-estate/")), 60_000, "the picked folder in place of the demo");
      expect(await d.page.evaluate("new URLSearchParams(location.search).has('demo')")).toBe(false);
      await p.clean();
      await d.clean();
    } finally {
      await p.close();
      await d.close();
    }
  });

  it("runs a demo's check, and opens the pane on the question ?ask= names with the findings loaded", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open("?demo=checked&ask=findings-denied");
    try {
      const answer = await until<GraphPaneSeen>(p.page, GRAPH_PANE, (g) => !g.loading && !g.error && g.rows.length > 0, 90_000, "the findings");
      expect(answer.counts).toMatch(/\d+ policy findings/);
      expect(await p.page.evaluate(`document.getElementById("folder-graph-from").textContent`)).toBe("The link you followed asked this question of the demo “A checked folder”, after checking plans/dev.json against policy/aws.ts. Close this to see the graph.");
      expect(answer.questions).toEqual(expect.arrayContaining(["dependents-all", "findings-denied", "findings-by-rule"]));
      expect(await p.page.evaluate("new URLSearchParams(location.search).getAll('check')")).toEqual(["plans/dev.json|policy/aws.ts"]);
      await p.clean();
    } finally {
      await p.close();
    }
  });

  it("says a demo it does not have is not here, on the ordinary first screen", { timeout: 60_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open("?demo=nope");
    try {
      expect(await until<string>(p.page, `document.getElementById("folder-note").innerText`, (t) => t !== "", 10_000, "the line")).toBe("There is no demo named “nope” here.");
      expect(await p.page.evaluate(`!!document.getElementById("folder-input") && document.getElementById("folder-page").classList.contains("empty")`)).toBe(true);
      expect(await p.page.evaluate(CARDS)).toEqual([]);
      await p.clean();
    } finally {
      await p.close();
    }
  });
});
