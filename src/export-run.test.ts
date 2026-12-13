import { describe, it, expect, vi, afterAll } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { GraphIR } from "@intentius/chant";

// #489: `behold export` died on web/icons (a directory) while export.test.ts
// only ever tested the pieces. This runs the whole export, in-process through
// the same handlers serve uses, with chant's read as the one seam mocked.
vi.mock("./chant.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./chant.ts")>()),
  graphIr: vi.fn(),
}));
import { graphIr } from "./chant.ts";
import { ExportRefusal, bundleFiles, captureKeys, openingGraphKey, runExport, runSingleFile } from "./export.ts";
import { awsIconFor, gcpIconFor } from "./cloud-icons.ts";
import { k8sIconFor } from "./icon-packs.ts";
import { Ajv2020 } from "ajv/dist/2020.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const fixture = (): GraphIR => JSON.parse(readFileSync(join(HERE, "__fixtures__", "terraform-ir-two-roots.json"), "utf8")) as GraphIR;

const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

describe("runExport, end to end (#489)", () => {
  it("writes a bundle that carries the SPA, its icon directories, the snapshots and the notices", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const out = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    made.push(project, dirname(out));
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, out);
    } finally {
      write.mockRestore();
    }

    for (const f of ["index.html", "app.js", "manifest.json", "README.md", "wrangler.jsonc", "LICENSE"]) expect(existsSync(join(out, f))).toBe(true);
    // behold#1068: the flag is a file the page loads, so a policy that blocks inline scripts leaves it alone.
    expect(readFileSync(join(out, "static.js"), "utf8")).toContain("window.__BEHOLD_STATIC__ = true");
    const index = readFileSync(join(out, "index.html"), "utf8");
    expect(index).toContain('<script src="./static.js"></script>');
    expect(index.match(/<script( type="module")?>/g) ?? []).toEqual([]);
    expect(index.indexOf("./static.js")).toBeLessThan(index.indexOf("./app.js"));
    expect(index.indexOf("./theme-paint.js")).toBeLessThan(index.indexOf("</head>"));
    expect(existsSync(join(out, "theme-paint.js"))).toBe(true);
    expect(existsSync(join(out, "boot-motion.js"))).toBe(true);
    // The directory that broke it, copied whole.
    expect(statSync(join(out, "icons")).isDirectory()).toBe(true);
    expect(readdirSync(join(out, "icons"), { recursive: true }).length).toBeGreaterThan(10);
    // The SPA's own tests are not part of a bundle.
    expect(readdirSync(out).filter((f) => f.endsWith(".test.js"))).toEqual([]);

    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as { keyToFile: Record<string, string> };
    const graph = JSON.parse(readFileSync(join(out, manifest.keyToFile["/api/graph?detail=2"]!), "utf8")) as { ir: GraphIR };
    expect(graph.ir.nodes.length).toBeGreaterThan(0);
  });

  // behold#1273: the cold-start closing step is a page on request, and a plain export carries none.
  it("writes cold-start.html only with --cold-start, and names it in the manifest", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const plain = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    const cold = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    made.push(project, dirname(plain), dirname(cold));
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, plain);
      await runExport({ projectDir: project, port: 0 }, cold, { coldStart: true });
    } finally {
      write.mockRestore();
    }
    expect(existsSync(join(plain, "cold-start.html"))).toBe(false);
    expect(JSON.parse(readFileSync(join(plain, "manifest.json"), "utf8")).coldStart).toBeUndefined();
    const page = readFileSync(join(cold, "cold-start.html"), "utf8");
    expect(page).toContain("Terraform state recovery</title>");
    // The report names no product but its own maker, in the provenance line.
    expect(page.toLowerCase()).not.toContain("terragucci");
    // The mocked chant read declares two resource blocks (and variables, outputs and the like, which are not counted). The guide has run nothing, so nothing is proven.
    expect(page).toContain("<span>Not proven. No import is on record.</span>");
    expect(page).toMatch(/data-row="resources">Resources<\/div><div class="b"><span class="big">0 of 2<\/span>/);
    expect(page).toContain('<code>aws_iam_policy.boundary</code></td><td data-h="Folder">baseline</td><td data-h="Why">No match is on record.</td>');
    expect(page).not.toContain("<code>var.owner</code>");
    const manifest = JSON.parse(readFileSync(join(cold, "manifest.json"), "utf8")) as { coldStart: string; files: string[] };
    expect(manifest.coldStart).toBe("cold-start.html");
    expect(manifest.files).toContain("cold-start.html");
    // --cold-start=stateless names the ending over the one the guide kept.
    const write3 = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, cold, { coldStart: true, coldStartEnding: "stateless" });
    } finally {
      write3.mockRestore();
    }
    expect(readFileSync(join(cold, "cold-start.html"), "utf8")).toContain('<span class="big">New backend</span>');
    // The same folder exported again without the flag drops the page.
    const write2 = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, cold);
    } finally {
      write2.mockRestore();
    }
    expect(existsSync(join(cold, "cold-start.html"))).toBe(false);
  });

  // #827: a single project is still named after its directory, and the view
  // it opens on rides in the manifest only when the export chose one.
  it("names a single project's bundle after its directory, and writes the opening view it was given", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const parent = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const project = join(parent, "my-estate");
    mkdirSync(project);
    const out = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    const plain = join(dirname(out), "plain");
    made.push(parent, dirname(out));
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, plain);
      await runExport({ projectDir: project, port: 0 }, out, { open: { zoom: "composites" }, note: " Run this yourself: `npx @intentius/behold demo three-cloud` " });
    } finally {
      write.mockRestore();
    }
    const read = (dir: string, f: string) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Record<string, unknown>;
    expect(read(plain, "wrangler.jsonc").name).toBe("behold-my-estate");
    expect(read(plain, "manifest.json").projectDir).toBe("my-estate");
    expect(read(plain, "manifest.json")).not.toHaveProperty("workspace");
    expect(read(plain, "manifest.json")).not.toHaveProperty("opening");
    expect(read(out, "manifest.json").opening).toEqual({ zoom: "composites" });
    // #824: the note rides in the manifest, trimmed, only when one was given.
    expect(read(plain, "manifest.json")).not.toHaveProperty("note");
    expect(read(out, "manifest.json").note).toBe("Run this yourself: `npx @intentius/behold demo three-cloud`");
    expect(readFileSync(join(out, "index.html"), "utf8")).toContain('id="export-note"');
    expect(existsSync(join(out, "export-note.js"))).toBe(true);
  });

  it("refuses a note of more than one line, before it writes anything (#824)", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const out = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    made.push(project, dirname(out));
    await expect(runExport({ projectDir: project, port: 0 }, out, { note: "one\ntwo" })).rejects.toThrow("--note takes one line");
    expect(existsSync(out)).toBe(false);
  });

  it("refuses an opening env the export doesn't capture, before it writes anything", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const out = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    made.push(project, dirname(out));
    await expect(runExport({ projectDir: project, port: 0 }, out, { open: { env: "prod" } })).rejects.toThrow(ExportRefusal);
    expect(existsSync(out)).toBe(false);
  });
});

// behold#1068: the manifest says whether a history.json was published beside the view.
describe("runExport and history.json (#1068)", () => {
  it("writes `history` to the manifest only when the export was told one is published", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const root = mkdtempSync(join(tmpdir(), "behold-export-out-"));
    made.push(project, root);
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, join(root, "plain"));
      await runExport({ projectDir: project, port: 0 }, join(root, "published"), { history: true });
    } finally {
      write.mockRestore();
    }
    const read = (d: string) => JSON.parse(readFileSync(join(root, d, "manifest.json"), "utf8")) as Record<string, unknown>;
    expect(read("plain")).not.toHaveProperty("history");
    expect(read("published").history).toBe(true);
  });
});

// behold#1069: the painter takes its icons from src/icons.generated.ts now, not
// from web/icons on disk. An export's snapshots are painted by the same
// renderGraph, so each card of each vendor still wears its vendored icon there.
describe("runExport paints the vendored icons (#1069)", () => {
  const threeVendors = (): GraphIR => ({
    nodes: [
      { id: "bucket", kind: "AWS::S3::Bucket", lexicon: "aws", attrs: {} },
      { id: "run", kind: "GCP::Run::Service", lexicon: "gcp", attrs: {} },
      { id: "web", kind: "K8s::Apps::Deployment", lexicon: "k8s", attrs: {} },
    ],
    edges: [],
    groups: {},
  } as unknown as GraphIR);

  it("draws the AWS, Google Cloud and Kubernetes icons on their cards", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => threeVendors()) as never);
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const out = join(mkdtempSync(join(tmpdir(), "behold-export-out-")), "bundle");
    made.push(project, dirname(out));
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      await runExport({ projectDir: project, port: 0 }, out);
    } finally {
      write.mockRestore();
    }
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as { keyToFile: Record<string, string> };
    const { svg } = JSON.parse(readFileSync(join(out, manifest.keyToFile["/api/graph?detail=2"]!), "utf8")) as { svg: string };
    for (const id of ["bucket", "run", "web"]) expect(svg).toContain(`data-node-id="${id}"`);
    const icons = {
      aws: awsIconFor("AWS::S3::Bucket"),
      gcp: gcpIconFor("GCP::Run::Service"),
      k8s: k8sIconFor("K8s::Apps::Deployment"),
    };
    for (const [vendor, glyph] of Object.entries(icons)) {
      expect(glyph, vendor).toBeDefined();
      expect(svg, vendor).toContain(glyph!.body);
    }
  });
});

// behold#1071: graph.json at the bundle root, and the seam for the one-file viewer (behold#1070).
describe("runExport and graph.json (#1071)", () => {
  const marked = (): GraphIR => {
    const ir = fixture();
    for (const n of ir.nodes) (n.attrs as Record<string, unknown>).source = "# BEHOLD-MARKER-1071\nresource \"x\" \"y\" {}\n";
    return ir;
  };
  const scratch = () => {
    const project = mkdtempSync(join(tmpdir(), "behold-export-src-"));
    const root = mkdtempSync(join(tmpdir(), "behold-export-out-"));
    made.push(project, root);
    return { project, root };
  };
  const quiet = async <T>(f: () => Promise<T>): Promise<T> => {
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      return await f();
    } finally {
      write.mockRestore();
    }
  };
  const validate = new Ajv2020({ allErrors: true, strict: false }).compile(JSON.parse(readFileSync(join(HERE, "..", "schemas", "graph", "v1", "graph.schema.json"), "utf8")));

  it("writes graph.json, valid against behold-graph/1, with as many nodes as the opening view's snapshot", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const { project, root } = scratch();
    const out = join(root, "bundle");
    await quiet(() => runExport({ projectDir: project, port: 0 }, out, { rev: "abc1234" }));

    const doc = JSON.parse(readFileSync(join(out, "graph.json"), "utf8")) as { schema: string; nodes: unknown[]; origin: { rev?: string } };
    expect(validate(doc), JSON.stringify(validate.errors)).toBe(true);
    expect(doc.schema).toBe("behold-graph/1");
    expect(doc.origin.rev).toBe("abc1234");
    const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")) as { graph?: string; files: string[]; keyToFile: Record<string, string> };
    const snap = JSON.parse(readFileSync(join(out, manifest.keyToFile["/api/graph?detail=2"]!), "utf8")) as { ir: GraphIR };
    expect(doc.nodes.length).toBe(snap.ir.nodes.length);
    expect(doc.nodes.length).toBeGreaterThan(0);
    expect(manifest.graph).toBe("graph.json");
    expect(manifest.files).toContain("graph.json");
    expect(bundleFiles(out)).toContain("graph.json");
    // The machine's paths do not ride along.
    expect(readFileSync(join(out, "graph.json"), "utf8")).not.toContain(project);
  });

  it("keeps source text by default and leaves it out with --no-source", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => marked()) as never);
    const { project, root } = scratch();
    await quiet(() => runExport({ projectDir: project, port: 0 }, join(root, "with")));
    await quiet(() => runExport({ projectDir: project, port: 0 }, join(root, "without"), { noSource: true }));
    expect(readFileSync(join(root, "with", "graph.json"), "utf8")).toContain("BEHOLD-MARKER-1071");
    const without = readFileSync(join(root, "without", "graph.json"), "utf8");
    expect(without).not.toContain("BEHOLD-MARKER-1071");
    expect(validate(JSON.parse(without))).toBe(true);
  });

  it("writes no behold.html while this build has no viewer, and does when one is given", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const { project, root } = scratch();
    await quiet(() => runExport({ projectDir: project, port: 0 }, join(root, "none")));
    expect(existsSync(join(root, "none", "behold.html"))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, "none", "manifest.json"), "utf8"))).not.toHaveProperty("viewer");

    const render = vi.fn(({ document, opening, note }: { document: { nodes: unknown[] }; opening: object; note?: string }) => `<!doctype html><title>v</title>${document.nodes.length} ${JSON.stringify(opening)} ${note ?? ""}`);
    await quiet(() => runExport({ projectDir: project, port: 0 }, join(root, "some"), { viewer: { render }, note: "a line", open: { zoom: "composites" } }));
    const html = readFileSync(join(root, "some", "behold.html"), "utf8");
    expect(html).toContain('{"zoom":"composites"}');
    expect(html).toContain("a line");
    const manifest = JSON.parse(readFileSync(join(root, "some", "manifest.json"), "utf8")) as { viewer?: string; files: string[] };
    expect(manifest.viewer).toBe("behold.html");
    expect(manifest.files).toContain("behold.html");
  });

  it("--single-file writes the one file and nothing beside it", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const { project, root } = scratch();
    const file = join(root, "sub", "estate.html");
    const viewer = { render: ({ document }: { document: { nodes: unknown[] } }) => `<!doctype html><title>v</title><script type="application/json">${JSON.stringify(document)}</script>` };
    const done = await runSingleFile({ projectDir: project, port: 0 }, file, { viewer });
    expect(done.nodes).toBeGreaterThan(0);
    expect(done.bytes).toBe(statSync(file).size);
    expect(readdirSync(join(root, "sub"))).toEqual(["estate.html"]);
  });

  it("--single-file says so, and writes nothing, while there is no viewer", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const { project, root } = scratch();
    await expect(runSingleFile({ projectDir: project, port: 0 }, join(root, "x.html"))).rejects.toThrow(/behold#1070/);
    expect(existsSync(join(root, "x.html"))).toBe(false);
  });

  it("--single-file refuses an opening env the export does not capture", { timeout: 60_000 }, async () => {
    vi.mocked(graphIr).mockImplementation((async () => fixture()) as never);
    const { project, root } = scratch();
    const viewer = { render: () => "<!doctype html>" };
    await expect(runSingleFile({ projectDir: project, port: 0 }, join(root, "x.html"), { viewer, open: { env: "prod" } })).rejects.toThrow(ExportRefusal);
    expect(existsSync(join(root, "x.html"))).toBe(false);
  });
});

describe("openingGraphKey (#1071)", () => {
  it("is a key the export captures, for the source graph, an environment, a tier and an estate", () => {
    const axes = { environments: ["prod"], tiers: ["a", "b"] };
    expect(openingGraphKey({ tiers: [] }, {})).toBe("/api/graph?detail=2");
    expect(openingGraphKey({ tiers: [] }, { env: "prod" })).toBe("/api/overlay?detail=2&env=prod");
    expect(captureKeys(axes)).toContain(openingGraphKey(axes, { env: "prod" }));
    expect(captureKeys({ ...axes, estate: true })).toContain(openingGraphKey({ ...axes, estate: true }, {}));
  });
});
