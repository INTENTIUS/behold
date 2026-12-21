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
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHANT_RELEASE } from "./chant-release.ts";
import { NO_LINT_NOTE, readFolderGraph, unreadModules } from "./folder-read.ts";
import { FOLLOW_MAX } from "./folder-page/folder-source.ts";
import { keepFile } from "./folder-page/snapshot.ts";
import { launchShotBrowser } from "./shot.ts";
import { BundleRefusal, FOLDER_PAGE_CSP, WORKER_NAME, WRITE_APIS, buildFolderPageBundle, headersFile, readerVersions } from "../scripts/folder-page/bundle.ts";
import { CARDS, EDGES, checkBundle, requestProblems, serveBundle, servedFiles, until, type Seen } from "../scripts/folder-page/check.ts";
import { GOLDEN_FIXTURES, goldenOf, readGolden, serveGolden } from "../scripts/folder-page/golden.ts";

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

  it("keeps only what serve's reader reads, and skips the directories serve's walk skips", () => {
    expect(keepFile("estate/main.tf")).toBe("read");
    expect(keepFile("estate/envs/prod/x.tf.json")).toBe("read");
    expect(keepFile("estate/a.tofu")).toBe("read");
    expect(keepFile("estate/a.tofu.json")).toBe("read");
    expect(keepFile("estate/envs/prod/terraform.tfvars")).toBe("read");
    expect(keepFile("estate/envs/prod/x.auto.tfvars.json")).toBe("read");
    expect(keepFile("estate/chant.workspace.json")).toBe("read");
    expect(keepFile("estate/chant.config.ts")).toBe("name");
    expect(keepFile("estate/live/terragrunt.hcl")).toBe("name");
    expect(keepFile("estate/README.md")).toBeNull();
    expect(keepFile("estate/plans/dev.json")).toBeNull();
    expect(keepFile("estate/sub/chant.workspace.json")).toBeNull();
    for (const skipped of [".terraform", "node_modules", ".git", "dist", ".chant", "cdk.out", ".hidden"]) expect(keepFile(`estate/${skipped}/main.tf`)).toBeNull();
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

describe("the folder page bundle (behold#1319)", () => {
  let out = "";
  beforeAll(async () => {
    out = join(temp("behold-folder-bundle-"), "site");
    await buildFolderPageBundle({ out });
  }, 120_000);

  it("writes the files work item 5 lists, an assets-only Worker named behold-folder, and nothing it should not serve", () => {
    for (const f of ["index.html", "app.js", "folder-mode.js", "folder.js", "folder-flag.js", "wasm_exec.js", "main.wasm.gz", "_headers", "wrangler.jsonc", ".assetsignore", "LICENSE"]) expect(existsSync(join(out, f)), f).toBe(true);
    const w = JSON.parse(readFileSync(join(out, "wrangler.jsonc"), "utf8"));
    expect(w.name).toBe(WORKER_NAME);
    expect(WORKER_NAME).toBe("behold-folder");
    expect(w.assets).toEqual({ directory: "." });
    expect(w.main).toBeUndefined();
    expect(readFileSync(join(out, ".assetsignore"), "utf8").split("\n")).toEqual(expect.arrayContaining(["wrangler.jsonc", ".assetsignore"]));
    expect(servedFiles(out).filter((f) => f.endsWith(".test.js") || f.startsWith("__fixtures__"))).toEqual([]);
    expect(readFileSync(join(out, "index.html"), "utf8")).toContain('<script src="./folder-flag.js"></script>');
  });

  it("serves every path with the policy #1319 names, nosniff and no-referrer (_headers read back)", () => {
    expect(FOLDER_PAGE_CSP).toBe(ISSUE_CSP);
    const headers = readFileSync(join(out, "_headers"), "utf8");
    expect(headers).toBe(headersFile());
    expect(headers.split("\n")).toEqual(["/*", `  Content-Security-Policy: ${ISSUE_CSP}`, "  X-Content-Type-Options: nosniff", "  Referrer-Policy: no-referrer", ""]);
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

  it("names the chant release the reader is from, and refuses a reader that is not it", () => {
    const flag = readFileSync(join(out, "folder-flag.js"), "utf8");
    expect(flag).toContain(`"chant":"${CHANT_RELEASE.version}"`);
    expect(flag).toContain(`"terraform":"${CHANT_RELEASE.lexicons[TERRAFORM]}"`);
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
});

// --- In a browser ------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = any;
type Browser = { newContext(o?: object): Promise<any>; close(): Promise<void> };

const SENTINEL = `behold-sentinel-${process.pid}-7f3a91`;
const SECRET = `${SENTINEL}-sensitive-default`;
const NOTE = `document.getElementById("folder-note") ? document.getElementById("folder-note").innerText : ""`;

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

async function open(opts: { noPicker?: boolean; directoryPicker?: boolean; noObserver?: boolean } = {}): Promise<{ page: Page; seen: Seen[]; errors: string[]; violations: () => Promise<string[]>; close(): Promise<void> }> {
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
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#folder-page", { state: "attached", timeout: 30_000 });
  return { page, seen, errors, violations: async () => (await page.evaluate("window.__csp || []")) as string[], close: () => context.close() };
}

async function pick(page: Page, dir: string): Promise<void> {
  await page.setInputFiles("#folder-input", dir);
}

/** Wait until the page has answered the pick: cards drawn, or a refusal in the note. The notes can show before the cards are drawn. */
async function settled(page: Page): Promise<{ cards: string[]; note: string }> {
  const refused = `!!document.querySelector("#folder-note .refusal")`;
  const s = await until<{ cards: string[]; note: string; refused: boolean }>(page, `({ cards: ${CARDS}, note: ${NOTE}, refused: ${refused} })`, (x) => x.cards.length > 0 || x.refused, 60_000, "the pick to draw or refuse");
  return { cards: s.cards, note: s.note };
}

describe("the folder page in a real browser (behold#1319)", () => {
  beforeAll(async () => {
    try {
      browser = (await launchShotBrowser()).browser as unknown as Browser;
    } catch {
      console.warn("folder-page: no browser launches here, so the page was not driven");
      return;
    }
    const out = join(temp("behold-folder-site-"), "site");
    await buildFolderPageBundle({ out });
    files = new Set(servedFiles(out));
    const served = await serveBundle(out, "static");
    base = served.base;
    stop = served.stop;
  }, 180_000);
  afterAll(async () => {
    stop?.();
    await browser?.close();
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
      expect(await p.page.evaluate(`document.getElementById("folder-versions").innerText`)).toContain(`chant ${CHANT_RELEASE.version}`);
      expect(await p.page.evaluate(`document.getElementById("folder-versions").innerText`)).toContain(`terraform lexicon ${CHANT_RELEASE.lexicons[TERRAFORM]}`);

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
      expect(s.note).toContain("docs-only holds no Terraform root — no directory under it declares a `terraform` or `provider` block beside a resource, data or module block.");
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("says a chant project is drawn by behold serve, and draws nothing", { timeout: 120_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open();
    try {
      await pick(p.page, folderOf("chant-app", { "chant.config.ts": "export default {};\n", "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "b" {}\n` }));
      const s = await settled(p.page);
      expect(s.cards).toEqual([]);
      expect(s.note).toContain("chant-app is a chant project");
      expect(s.note).toContain("`behold serve` draws a chant project");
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

  /** Seed the page's Origin Private File System with a copy of `dir` named `name`, and pick it with the page's own button. */
  async function pickHandle(page: Page, name: string, files: Record<string, string>): Promise<void> {
    await page.evaluate(([n, f]: [string, Record<string, string>]) => (window as any).__seed(n, f), [name, files]);
    await page.click("#folder-pick");
  }
  const HAS_OBSERVER = `typeof FileSystemObserver === "function"`;
  const FOLLOW = `document.getElementById("folder-follow") ? document.getElementById("folder-follow").innerText : ""`;
  const WRITES = `(window.__calls || []).filter((c) => !/^get(File|Directory)Handle null$/.test(c))`;

  for (const mode of ["observer", "poll"] as const) {
    it(`follows an edit in the folder with no pick, through ${mode === "observer" ? "FileSystemObserver" : "the poll of the listing"}, and leaves the folder as it was`, { timeout: 180_000 }, async (ctx) => {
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

        // Changes the reader does not use redraw nothing: a README, a plan file, a Terraform file under a skipped directory.
        await new Promise((r) => setTimeout(r, 1_500));
        const settledAt = (await p.page.evaluate("window.__changed")) as number;
        await p.page.evaluate(() => (window as any).__put("README.md", "# edited\n"));
        await p.page.evaluate(() => (window as any).__put("plans/dev.json", "{}"));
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

  it("offers to open the last folder again after a reload, draws nothing until the click, and keeps a handle and no file text", { timeout: 180_000 }, async (ctx) => {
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

  it("draws a folder over the cap once, says it is not following, and offers Pick again", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ directoryPicker: true });
    try {
      const many: Record<string, string> = { "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "b" {}\n` };
      for (let i = 0; i < FOLLOW_MAX; i++) many[`extra/f${i}.tf`] = `# ${i}\n`;
      await pickHandle(p.page, "big", many);
      await until<string>(p.page, FOLLOW, (t) => t.length > 0, 120_000, "the follow note");
      expect(await p.page.evaluate(FOLLOW)).toBe(`Not following edits: the folder holds more than ${FOLLOW_MAX} Terraform files. Pick again to redraw.`);
      expect(await p.page.evaluate(`document.getElementById("folder-follow").dataset.mode`)).toBe("capped");
      expect(await p.page.evaluate(`document.getElementById("folder-pick").innerText`)).toBe("Pick again");
      expect(await p.page.evaluate("window.__picks")).toEqual(['{"mode":"read"}']);
      expect(await p.page.evaluate(WRITES)).toEqual([]);
      expect(p.errors).toEqual([]);
    } finally {
      await p.close();
    }
  });

  it("stops following, and says so, when a folder grows past the cap", { timeout: 180_000 }, async (ctx) => {
    if (!browser) return ctx.skip();
    const p = await open({ directoryPicker: true, noObserver: true });
    try {
      await pickHandle(p.page, "grows", { "main.tf": `${TF_ROOT}resource "aws_s3_bucket" "b" {}\n` });
      await until<string>(p.page, FOLLOW, (t) => t === "Following edits.", 30_000, "following");
      await p.page.evaluate(async (n: number) => {
        for (let i = 0; i <= n; i++) await (window as any).__put(`more/f${i}.tf`, `# ${i}\n`);
      }, FOLLOW_MAX);
      await until<string>(p.page, FOLLOW, (t) => t.startsWith("Not following edits"), 30_000, "the follow to stop");
      expect(await p.page.evaluate(FOLLOW)).toBe(`Not following edits: the folder now holds more than ${FOLLOW_MAX} Terraform files. Pick again to redraw.`);
    } finally {
      await p.close();
    }
  });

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
