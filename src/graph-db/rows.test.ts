// behold#1027: the loaders, over chant#4527's fixture documents
// (packages/core/src/graph-schema/fixtures on chant's integration/consolidation-graph,
// copied to ./__fixtures__), a small chant IR, a composed estate and a cloud listing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GraphIR } from "@intentius/chant";
import type { ListingResult } from "./listing.ts";
import {
  cloudScopeKey,
  emptyRows,
  engineScopeKey,
  finishRows,
  IDENTITY_MIN_LENGTH,
  rowsFromChantIr,
  rowsFromEngineGraph,
  rowsFromIndex,
  rowsFromListing,
} from "./rows.ts";
import { applyPairs, sameVersion } from "./pairing-rows.ts";
import { parsePairs, parseReport, pairsLine } from "./pairing.ts";
import { PAIRS_FILE, pairsRule, type PairsSource } from "./pairing-files.ts";
import { GraphDb } from "./db.ts";
import { realLadybug } from "./fake-lbug.ts";
import type { LbugModule } from "./peer.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { isEngineGraphDocument, isIndexDocument, isListingResult, type EngineGraphDocument, type IndexDocument } from "./types.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, "__fixtures__", name), "utf8"));
const choudoufu = fixture("choudoufu.engine-graph.json") as EngineGraphDocument;
const plunge = fixture("plunge.engine-graph.json") as EngineGraphDocument;
const index = fixture("index.json") as IndexDocument;
const readAt = "2026-10-26T13:00:00.000Z";

const chantIr: GraphIR = {
  version: 1,
  nodes: [
    { id: "aws_s3_bucket.logs", kind: "aws_s3_bucket", lexicon: "terraform", attrs: { name: "logs", bucket: "web-logs", password: "hunter2" }, physicalId: "web-logs" },
    { id: "aws_instance.web", kind: "aws_instance", lexicon: "terraform", attrs: { name: "web", logs_bucket: "arn:aws:s3:::web-logs" } },
  ],
  edges: [
    { from: "aws_instance.web", to: "aws_s3_bucket.logs", kind: "ref", viaAttr: "logs_bucket" },
    { from: "aws_instance.web", to: "aws_vpc.gone", kind: "ref" },
  ],
  groups: {},
};

const listing: ListingResult = {
  listing: "v1",
  source: { name: "chant-lister", version: "0.30.2" },
  scope: { substrate: "aws", scopeId: "000000000000", locations: ["us-east-1"], types: ["AWS::S3::Bucket"] },
  startedAt: "2026-10-26T11:00:00Z",
  completedAt: "2026-10-26T11:00:02Z",
  resources: [
    {
      id: "aws/000000000000/us-east-1/AWS::S3::Bucket/assets-4f1c2e9",
      listedType: "AWS::S3::Bucket",
      location: "us-east-1",
      nativeId: "assets-4f1c2e9",
      cloudIds: [{ kind: "arn", value: "arn:aws:s3:::assets-4f1c2e9" }, { kind: "import-id", value: "assets-4f1c2e9" }],
      tags: { Name: "assets" },
      properties: { BucketName: "assets-4f1c2e9" },
      observedAt: "2026-10-26T11:00:01Z",
      facts: { cloudIds: [{ kind: "arn", value: "arn:aws:s3:::assets-4f1c2e9" }], observedAt: "2026-10-26T11:00:01Z" },
    },
  ],
  coverage: [{ listedType: "AWS::S3::Bucket", location: "us-east-1", verdict: "listed" }],
  notes: [],
};

describe("the fixtures are the shapes the loaders take", () => {
  it("classifies chant#4527's documents", () => {
    expect(isEngineGraphDocument(choudoufu)).toBe(true);
    expect(isEngineGraphDocument(plunge)).toBe(true);
    expect(isIndexDocument(index)).toBe(true);
    expect(isListingResult(listing)).toBe(true);
    expect(isEngineGraphDocument(index)).toBe(false);
    expect(isIndexDocument(choudoufu)).toBe(false);
  });
});

describe("chant IR", () => {
  it("one project: keys are the ids chant search prints, the source is declared (no observedAt), and a dangling edge is dropped", () => {
    const rows = rowsFromChantIr(chantIr, { readAt, from: "chant graph --format ir" });
    expect(rows.resources.map((r) => r.key)).toEqual(["aws_s3_bucket.logs", "aws_instance.web"]);
    expect(rows.refs).toEqual([expect.objectContaining({ from: "aws_instance.web", to: "aws_s3_bucket.logs", origin: "declared", viaAttr: "logs_bucket" })]);
    expect(rows.sources).toEqual([expect.objectContaining({ scopeKey: "chant/.", source: "chant", observedAt: null, readAt, nodes: 2, edges: 1 })]);
  });

  it("masks every attribute the lister's key list names, whatever the source", () => {
    const rows = rowsFromChantIr(chantIr, { readAt, from: "x" });
    const attrs = JSON.parse(rows.resources[0]!.attrs) as Record<string, unknown>;
    expect(attrs.password).not.toBe("hunter2");
    expect(attrs.bucket).toBe("web-logs");
  });

  it("one member: keys are <member>/<id>, as chant workspace search prints them", () => {
    const rows = rowsFromChantIr(chantIr, { member: "web", readAt, from: "x" });
    expect(rows.resources.map((r) => r.key)).toEqual(["web/aws_s3_bucket.logs", "web/aws_instance.web"]);
    expect(rows.sources[0]).toMatchObject({ scopeKey: "chant/web", member: "web" });
  });

  it("a composed estate: one source line per member, and edges that cross members load once", () => {
    const composed: GraphIR = {
      version: 1,
      nodes: [
        { id: "net/aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: {} },
        { id: "app/aws_instance.web", kind: "aws_instance", lexicon: "terraform", attrs: {} },
      ],
      edges: [{ from: "app/aws_instance.web", to: "net/aws_vpc.main", kind: "ref", viaAttr: "vpc_id" }],
      groups: {},
    };
    const rows = rowsFromChantIr(composed, { members: ["net", "app"], readAt, from: "estate" });
    expect(rows.sources.map((s) => [s.scopeKey, s.nodes, s.edges])).toEqual([
      ["chant/app", 1, 1],
      ["chant/net", 1, 0],
    ]);
    expect(rows.refs).toHaveLength(1);
  });
});

describe("engine graph documents (chant#4520 section 3)", () => {
  it("choudoufu: keyed under its estate, facts nested in facts, and the read time from meta.engineGraph.observedAt", () => {
    const rows = rowsFromEngineGraph(choudoufu, { readAt, from: "engine-graph.json" });
    expect(engineScopeKey(choudoufu)).toBe("engine/choudoufu/web");
    const eip = rows.resources.find((r) => r.id === "module.app[0].aws_eip.pool[1]")!;
    expect(eip.key).toBe("engine/choudoufu/web/module.app[0].aws_eip.pool[1]");
    // behold#906 Q4: the engine's verdict has its own column; chant's (IRNode.ownership) is absent on an engine node.
    expect(eip.engineOwnership).toBe("bound");
    expect(eip.ownership).toBe("");
    expect(eip.address).toBe("module.app[0].aws_eip.pool[1]");
    expect(JSON.parse(eip.facts)).toMatchObject({ ownedBy: "marker", markers: { source: "live" } });
    expect(rows.sources[0]).toMatchObject({ source: "engine", name: "choudoufu", version: "0.33.0", observedAt: "2026-10-26T12:00:00Z", readAt });
    expect(rows.refs.every((e) => e.grain === "block" && e.origin === "observed")).toBe(true);
    // A gap the engine reported is a note, never a node.
    expect(rows.notes.some((n) => n.includes("aws_iam_role.legacy"))).toBe(true);
  });

  it("choudoufu: each cloud id is a CloudId the node is KNOWN_AS", () => {
    const rows = rowsFromEngineGraph(choudoufu, { readAt, from: "x" });
    const key = "engine/choudoufu/web/aws_s3_bucket.logs";
    expect(rows.knownAs.filter((k) => k.key === key).map((k) => k.value).sort()).toEqual(["arn:aws:s3:::web-logs", "web-logs"]);
  });

  it("plunge: keyed under project/stack, URN ids kept, instance and property edges both kept", () => {
    const rows = rowsFromEngineGraph(plunge, { readAt, from: "x" });
    expect(engineScopeKey(plunge)).toBe("engine/plunge/app/dev");
    expect(rows.resources.every((r) => r.id.startsWith("urn:pulumi:"))).toBe(true);
    const policy = rows.refs.filter((e) => e.from.endsWith("assets-policy"));
    expect(policy.map((e) => e.grain).sort()).toEqual(["instance", "property"]);
    expect(rows.sources[0]).toMatchObject({ name: "plunge", observedAt: "2026-10-26T12:00:00Z" });
  });

  it("a document beside a member takes the member's name", () => {
    const rows = rowsFromEngineGraph(choudoufu, { member: "web", readAt, from: "web/engine-graph.json" });
    expect(rows.resources[0]!.key.startsWith("web/choudoufu/")).toBe(true);
    expect(rows.sources[0]).toMatchObject({ member: "web" });
  });
});

describe("index versions (chant#4519, behold#1025)", () => {
  it("keyed <stamp.scopeKey>/<id>, versioned by the store's name, observed at the stamp", () => {
    const rows = rowsFromIndex(index, { version: "20261026T120000Z-e2f92b265a4d.json", readAt, from: "_index/..." });
    const key = `${index.stamp.scopeKey}/aws/000000000000/us-east-1/AWS::S3::Bucket/web-logs`;
    expect(rows.resources.map((r) => r.key)).toEqual([key]);
    expect(rows.resources[0]).toMatchObject({ source: "index", version: "20261026T120000Z-e2f92b265a4d.json", observedAt: "2026-10-26T12:00:00Z" });
    expect(rows.sources[0]).toMatchObject({ scopeKey: index.stamp.scopeKey, name: "behold-lister", observedAt: "2026-10-26T12:00:00Z" });
  });

  it("a (type, location) that was not listed is a note: absent there means not observed", () => {
    const rows = rowsFromIndex(index, { version: "v", readAt, from: "x" });
    expect(rows.notes.some((n) => n.includes("AWS::SQS::Queue") && n.includes("read-failed"))).toBe(true);
  });

  it("a declared type the listing does not cover is declared and not covered, not a not-observed pair (behold#1270)", () => {
    const doc = { ...index, coverage: [...index.coverage, { listedType: "aws_made_up_thing", location: "*", verdict: "unsupported-kind", detail: "no listed type covers it", declaredType: "aws_made_up_thing" }] };
    const rows = rowsFromIndex(doc as never, { version: "v", readAt, from: "x" });
    expect(rows.sources[0]!.coverage!.declaredUnlisted).toEqual(["aws_made_up_thing"]);
    expect(rows.sources[0]!.coverage!.notObserved).toBe(index.coverage.filter((c) => c.verdict !== "listed").length);
    expect(rows.notes).toContain(`${index.stamp.scopeKey}: aws_made_up_thing is declared and not covered by the listing (no listed type covers it)`);
    expect(rows.notes.some((n) => n.includes("aws_made_up_thing in *"))).toBe(false);
  });
});

describe("cloud listings (behold#1029)", () => {
  it("load before chant types them: kind is the listed type, lexicon the substrate, under the scope key chant's store would give", () => {
    const rows = rowsFromListing(listing, { readAt, from: "x" });
    const scopeKey = cloudScopeKey(listing.scope);
    expect(scopeKey).toMatch(/^cloud\/aws\/000000000000\/[0-9a-f]{12}$/);
    expect(rows.resources[0]).toMatchObject({ key: `${scopeKey}/${listing.resources[0]!.id}`, kind: "AWS::S3::Bucket", lexicon: "aws", nativeId: "assets-4f1c2e9", location: "us-east-1", name: "assets", source: "cloud" });
    expect(rows.sources[0]).toMatchObject({ source: "cloud", observedAt: "2026-10-26T11:00:00Z" });
  });

  it("gives the same scope key as chant#4519's fixture for the fixture's scope", () => {
    const s = index.stamp.scope as unknown as { substrate: "aws"; scopeId: string; locations: string[]; types: string[] };
    expect(cloudScopeKey({ substrate: s.substrate, scopeId: s.scopeId, locations: s.locations, types: s.types })).toBe(index.stamp.scopeKey);
  });
});

describe("mixed substrate", () => {
  const all = () => {
    const rows = emptyRows();
    rowsFromChantIr(chantIr, { member: "web", readAt, from: "x" }, rows);
    rowsFromEngineGraph(choudoufu, { readAt, from: "x" }, rows);
    rowsFromEngineGraph(plunge, { readAt, from: "x" }, rows);
    rowsFromIndex(index, { version: "v", readAt, from: "x" }, rows);
    rowsFromListing(listing, { readAt, from: "x" }, rows);
    return finishRows(rows);
  };

  it("one CloudId per value, so the same bucket in chant, choudoufu and the index is one value three nodes are known as", () => {
    const rows = all();
    expect(rows.cloudIds.filter((c) => c.value === "web-logs")).toHaveLength(1);
    expect(rows.knownAs.filter((k) => k.value === "web-logs").map((k) => k.key).sort()).toEqual(
      ["engine/choudoufu/web/aws_s3_bucket.logs", `${index.stamp.scopeKey}/aws/000000000000/us-east-1/AWS::S3::Bucket/web-logs`, "web/aws_s3_bucket.logs"].sort(),
    );
  });

  it("derives identity edges across sources only, labelled derived with their rule", () => {
    const rows = all();
    const derived = rows.refs.filter((e) => e.origin === "derived");
    expect(derived.length).toBeGreaterThan(0);
    for (const e of derived) {
      expect(e.rule).toMatch(/^identity:/);
      expect(e.grain).toBe("property");
      const from = rows.resources.find((r) => r.key === e.from)!;
      const to = rows.resources.find((r) => r.key === e.to)!;
      expect(from.scopeKey).not.toBe(to.scopeKey);
    }
    // The chant instance's attribute names the bucket's ARN, which choudoufu's bucket is known as.
    expect(derived).toContainEqual(expect.objectContaining({ from: "web/aws_instance.web", to: "engine/choudoufu/web/aws_s3_bucket.logs", viaAttr: "logs_bucket", rule: "identity:arn" }));
  });

  it("never matches a value shorter than the floor", () => {
    const rows = emptyRows();
    rowsFromChantIr({ version: 1, nodes: [{ id: "a", kind: "k", lexicon: "x", attrs: { ref: "short" } }], edges: [], groups: {} }, { member: "m1", readAt, from: "x" }, rows);
    rowsFromChantIr({ version: 1, nodes: [{ id: "b", kind: "k", lexicon: "x", attrs: {}, physicalId: "short" }], edges: [], groups: {} }, { member: "m2", readAt, from: "x" }, rows);
    expect("short".length).toBeLessThan(IDENTITY_MIN_LENGTH);
    expect(finishRows(rows).refs).toEqual([]);
  });
});

// behold#1269: the pairing as the fifth source.
describe("the pairs file and the pairing's report", () => {
  const listingNode = "aws/000000000000/us-east-1/AWS::S3::Bucket/assets-4f1c2e9";
  const indexNode = "aws/000000000000/us-east-1/AWS::S3::Bucket/web-logs";
  const declared: GraphIR = {
    version: 1,
    nodes: [
      { id: "aws_s3_bucket.assets", kind: "aws_s3_bucket", lexicon: "terraform", attrs: { address: "aws_s3_bucket.assets" } },
      { id: "aws_s3_bucket.logs", kind: "aws_s3_bucket", lexicon: "terraform", attrs: { address: "aws_s3_bucket.logs" } },
      { id: "aws_instance.web", kind: "aws_instance", lexicon: "terraform", attrs: { address: "aws_instance.web" } },
      { id: "aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: { address: "aws_vpc.main" } },
    ],
    edges: [],
    groups: {},
  };
  const pairsText = [
    '{"pairs":"v1"}',
    // joined by the pair's own source
    JSON.stringify({ address: "aws_s3_bucket.assets", id: "assets-4f1c2e9", from: `index:${listingNode}` }),
    // joined by the report: the id is a translation no listed node holds
    JSON.stringify({ address: "aws_s3_bucket.logs", id: "translated-logs-id" }),
    // joined by id equality: web-logs is the index node's physical id
    JSON.stringify({ address: "aws_instance.web", id: "web-logs", from: "hand" }),
    // a translated id, no source, no report entry
    JSON.stringify({ address: "aws_vpc.main", id: "vpc-translated-0abc" }),
    // an address no declared node has
    JSON.stringify({ address: "aws_ghost.nobody", id: "ghost-12345678", from: `index:${listingNode}` }),
  ].join("\n");
  const report = (version: string) => ({
    pairing: "v1",
    pairs_file: PAIRS_FILE,
    index: { scope: index.stamp.scopeKey, version },
    paired: [{ address: "aws_s3_bucket.logs", type: "aws_s3_bucket", id: "translated-logs-id", node: indexNode, listed_type: "AWS::S3::Bucket", native_id: "web-logs" }],
  });
  const source = (version: string): PairsSource => ({
    path: `/proj/${PAIRS_FILE}`,
    from: PAIRS_FILE,
    rootDir: "/proj",
    pairs: parsePairs(pairsText, PAIRS_FILE).pairs,
    reportFile: `${PAIRS_FILE}.report.json`,
    report: parseReport(report(version))!,
  });
  const load = (version: string) => {
    const rows = emptyRows();
    rowsFromChantIr(declared, { readAt, from: "x" }, rows);
    rowsFromIndex(index, { version: "20261026T120000Z-e2f92b265a4d.json", readAt, from: "x" }, rows);
    rowsFromListing(listing, { readAt, from: "x" }, rows);
    finishRows(rows);
    applyPairs(rows, [source(version)], { projectDir: "/proj", members: [{ name: "web", dir: "/proj" }], readAt });
    return rows;
  };
  const same = "20261026T120000Z-e2f92b265a4d.json";

  it("one derived edge per joined pair, with the rule pairs:<file name>", () => {
    const rows = load(same);
    const edges = rows.refs.filter((e) => e.rule === pairsRule(PAIRS_FILE));
    expect(pairsRule("/a/b/pairs.jsonl")).toBe("pairs:pairs.jsonl");
    expect(edges.map((e) => [e.from, e.to])).toEqual([
      ["aws_s3_bucket.assets", `${cloudScopeKey(listing.scope)}/${listingNode}`],
      ["aws_s3_bucket.logs", `${index.stamp.scopeKey}/${indexNode}`],
      ["aws_instance.web", `${index.stamp.scopeKey}/${indexNode}`],
    ]);
    expect(edges.every((e) => e.origin === "derived" && e.relation === "reference")).toBe(true);
    expect(rows.sources.find((s) => s.source === "pairs")).toMatchObject({ scopeKey: `pairs/${PAIRS_FILE}`, edges: 3, nodes: 5 });
  });

  it("a pair joined by its source, one by the report and one by id equality each give an edge; a translated id with neither is not in the listing", () => {
    const sec = load(same).pairing![0]!;
    expect(sec.pairs.edges).toBe(3);
    expect(sec.pairs.notInListing.map((p) => p.address)).toEqual(["aws_vpc.main"]);
    expect(sec.pairs.notInListing[0]!.id).toBe("vpc-translated-0abc");
  });

  it("an address with no declared node adds one note and no edge", () => {
    const rows = load(same);
    expect(rows.notes.filter((n) => n.includes("no declared node"))).toEqual([expect.stringContaining("aws_ghost.nobody")]);
    expect(rows.refs.some((e) => e.rule.startsWith("pairs:") && e.from.includes("ghost"))).toBe(false);
  });

  it("a version is the loaded one only by its exact file name, the way the store and the engine's reader name it (behold#1269)", () => {
    expect(sameVersion("20261026T120000Z-e2f92b265a4d.json", "20261026T120000Z-e2f92b265a4d.json")).toBe(true);
    expect(sameVersion("20261026T120000Z-e2f92b265a4d.json", "20261026T120000Z-e2f92b265a4d")).toBe(false);
    expect(sameVersion("20261026T120000Z-e2f92b265a4d.json", "20261026T120000Z-e2f9")).toBe(false);
  });

  it("a report made against another index version adds one note, and none when the version is the loaded one", () => {
    const other = load("20261101T000000Z-aaaaaaaaaaaa.json");
    expect(other.notes.filter((n) => n.includes("index version"))).toEqual([expect.stringContaining("20261101T000000Z-aaaaaaaaaaaa.json")]);
    expect(load(same).notes.filter((n) => n.includes("index version"))).toEqual([]);
  });

  it("an address with an instance key takes the block's node when no node holds the instance", () => {
    const rows = emptyRows();
    rowsFromChantIr(declared, { readAt, from: "x" }, rows);
    rowsFromListing(listing, { readAt, from: "x" }, rows);
    finishRows(rows);
    const src: PairsSource = { ...source(same), pairs: [{ address: 'aws_s3_bucket.assets["a"]', id: "assets-4f1c2e9" }], report: undefined as never };
    applyPairs(rows, [src], { projectDir: "/proj", members: [{ name: "web", dir: "/proj" }] });
    expect(rows.refs.filter((e) => e.rule.startsWith("pairs:")).map((e) => e.from)).toEqual(["aws_s3_bucket.assets"]);
  });

  it("a root with its own member name keeps another root's nodes out of its pairs", () => {
    const composed: GraphIR = { version: 1, nodes: [{ id: "a/aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: { address: "aws_vpc.main" } }, { id: "b/aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: { address: "aws_vpc.main" } }], edges: [], groups: {} };
    const rows = emptyRows();
    rowsFromChantIr(composed, { members: ["a", "b"], readAt, from: "x" }, rows);
    rowsFromListing(listing, { readAt, from: "x" }, rows);
    finishRows(rows);
    const src: PairsSource = { path: "/proj/b/pairs.jsonl", from: "b/pairs.jsonl", rootDir: "/proj/b", pairs: [{ address: "aws_vpc.main", id: "assets-4f1c2e9" }], reportFile: "" };
    applyPairs(rows, [src], { projectDir: "/proj", members: [{ name: "a", dir: "/proj/a" }, { name: "b", dir: "/proj/b" }] });
    expect(rows.refs.filter((e) => e.rule.startsWith("pairs:")).map((e) => e.from)).toEqual(["b/aws_vpc.main"]);
  });

  it("two roots' pairs files with the same address each take their own root's node, and a node rooted elsewhere is never the project's (behold#1269)", () => {
    const ir: GraphIR = { version: 1, nodes: [{ id: "net/aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: { address: "aws_vpc.main", root: "net" } }, { id: "app/aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: { address: "aws_vpc.main", root: "app" } }], edges: [], groups: {} };
    const rows = emptyRows();
    rowsFromChantIr(ir, { readAt, from: "x" }, rows);
    rowsFromListing(listing, { readAt, from: "x" }, rows);
    finishRows(rows);
    const pair = (root: string, id: string): PairsSource => ({ path: `/proj/${root}/pairs.jsonl`, from: `${root}/pairs.jsonl`, rootDir: `/proj/${root}`, pairs: [{ address: "aws_vpc.main", id }], reportFile: "" });
    const top: PairsSource = { path: "/proj/pairs.jsonl", from: "pairs.jsonl", rootDir: "/proj", pairs: [{ address: "aws_vpc.main", id: "assets-4f1c2e9" }], reportFile: "" };
    applyPairs(rows, [pair("net", "assets-4f1c2e9"), pair("app", "assets-4f1c2e9"), top], { projectDir: "/proj", members: [] });
    const edges = rows.refs.filter((e) => e.rule.startsWith("pairs:"));
    expect(edges.map((e) => e.from).sort()).toEqual(["app/aws_vpc.main", "net/aws_vpc.main"]);
    expect(rows.pairing!.map((p) => [p.root, p.pairs.edges, p.pairs.noDeclared.length])).toEqual([["net", 1, 0], ["app", 1, 0], [".", 0, 1]]);
  });

  it("parses the contract's example file and report, reading what is missing as empty and dropping what it does not know", () => {
    const fixtures = join(import.meta.dirname, "__fixtures__", "pairing");
    const parsed = parsePairs(readFileSync(join(fixtures, "pairs.jsonl"), "utf8"), "pairs.jsonl");
    expect(parsed.notes).toEqual([]);
    expect(parsed.pairs).toEqual([
      { address: "aws_s3_bucket.assets", id: "acme-assets-prod", from: "index:aws/123456789012/us-east-1/AWS::S3::Bucket/acme-assets-prod" },
      { address: "module.net.aws_vpc.main", id: "vpc-0abc", from: "hand" },
    ]);
    const r = parseReport(JSON.parse(readFileSync(join(fixtures, "pairs.jsonl.report.json"), "utf8")))!;
    expect(r).toMatchObject({ pairing: "v1", estate: "acme-network", index: { version: "20261212T100000Z-ab12cd34ef56.json", regions: ["us-east-1"] }, counts: { declared: 10, paired: 6, notListed: 1, unclaimed: 3 } });
    expect(r.ambiguous[0]!.candidates[0]).toMatchObject({ id: "vpc-0abc", line: pairsLine("aws_vpc.main", "vpc-0abc") });
    expect(r.unmatched[0]).toMatchObject({ address: "aws_kms_key.data", candidates: [] });
    expect(r.notListed[0]).toMatchObject({ type: "aws_cloudwatch_log_group", addresses: ["aws_cloudwatch_log_group.app"] });
    expect(r.uncoveredProviders[0]).toMatchObject({ provider: "aws.replica", line: 12 });
    // Missing optional fields, a field the reader does not know, and a group that is not a list.
    const lean = parseReport({ pairing: "v1", paired: "no", ambiguous: [{ address: "a.b", candidates: [{ node: "n", id: "i-1", extra: 1 }] }], future: { x: 1 } })!;
    expect(lean.paired).toEqual([]);
    expect(lean.ambiguous[0]!.candidates[0]!.line).toBe(pairsLine("a.b", "i-1"));
    expect(parseReport({ nothing: true })).toBeUndefined();
    expect(parseReport("x")).toBeUndefined();
  });

  it("reads the engine's own report: owned, undetermined, notes, the store, an empty id with its reason", () => {
    const r = parseReport(JSON.parse(readFileSync(join(import.meta.dirname, "__fixtures__", "pairing", "engine-report.json"), "utf8")))!;
    expect(r.index).toMatchObject({ version: "20261212T100000Z-5d1e0c93a7f2.json", store: "/home/dev/.local/share/behold" });
    expect(r.index.chosen).toMatch(/^Read 20261212T100000Z/);
    expect(r.counts).toMatchObject({ declared: 17, owned: 1, undetermined: 1 });
    expect(r.owned.map((o) => o.address)).toEqual(["aws_s3_bucket.mine"]);
    expect(r.undetermined).toEqual([{ address: "aws_s3_bucket.derived", reason: expect.stringContaining("count reads") }]);
    expect(r.notes).toHaveLength(1);
    expect(r.next).toMatch(/live-import -ids=pairs\.jsonl/);
    expect(r.kept[0]).toMatchObject({ address: "aws_vpc.main", line: 2 });
    const noId = r.unmatched[0]!.candidates[0]!;
    expect(noId).toMatchObject({ id: "", line: "", type: "aws_iam_role_policy" });
    expect(noId.idReason).toMatch(/no translation/i);
    expect(r.unclaimed[0]!.idReason).toMatch(/no translation/i);
    expect(r.ambiguous[0]!.candidates[0]).toMatchObject({ id: "sg-0aaa", type: "aws_security_group" });
  });

  it("refuses an address or id twice, and skips a line that is not a pair, each as a note", () => {
    const p = parsePairs('{"pairs":"v1"}\n{"address":"a.b","id":"x"}\n{"address":"a.b","id":"y"}\n{"address":"c.d","id":"x"}\nnot json\n{"address":"e.f"}\n', "p.jsonl");
    expect(p.pairs).toEqual([{ address: "a.b", id: "x" }]);
    expect(p.notes).toHaveLength(4);
  });

  it("a declared bucket with a literal name of eight characters or more derives a REF when chant writes its arguments under attrs.body, and not from the source text", () => {
    const bucket = (attrs: Record<string, unknown>): GraphIR => ({ version: 1, nodes: [{ id: "aws_s3_bucket.assets", kind: "aws_s3_bucket", lexicon: "terraform", attrs }], edges: [], groups: {} });
    const withIndex = (ir: GraphIR) => {
      const rows = emptyRows();
      rowsFromChantIr(ir, { readAt, from: "x" }, rows);
      rowsFromListing({ ...listing, resources: [{ ...listing.resources[0]!, cloudIds: [{ kind: "import-id", value: "acme-assets-prod" }], nativeId: "acme-assets-prod", id: "aws/000000000000/us-east-1/AWS::S3::Bucket/acme-assets-prod", facts: { cloudIds: [{ kind: "import-id", value: "acme-assets-prod" }], observedAt: "2026-10-26T11:00:01Z" } }] }, { readAt, from: "x" }, rows);
      return finishRows(rows).refs.filter((e) => e.origin === "derived");
    };
    expect(withIndex(bucket({ body: { bucket: "acme-assets-prod" } }))).toEqual([expect.objectContaining({ from: "aws_s3_bucket.assets", rule: "identity:import-id", viaAttr: "body.bucket" })]);
    // The fixture shape (terraform-ir-tf-root.json) keeps the block's text under attrs.source: no value equals a cloud id, so nothing derives.
    expect(withIndex(bucket({ source: 'resource "aws_s3_bucket" "assets" {\n  bucket = "acme-assets-prod"\n}\n' }))).toEqual([]);
  });
});

const realPeer = await realLadybug();

describe.runIf(realPeer.ok)("the pairing's edges, queried in Cypher on the real engine", () => {
  it("a query on the pairs: rule returns one edge per pair", async () => {
    const rows = emptyRows();
    rowsFromChantIr({ version: 1, nodes: [{ id: "aws_s3_bucket.assets", kind: "aws_s3_bucket", lexicon: "terraform", attrs: { address: "aws_s3_bucket.assets" } }], edges: [], groups: {} }, { readAt, from: "x" }, rows);
    rowsFromListing(listing, { readAt, from: "x" }, rows);
    finishRows(rows);
    applyPairs(rows, [{ path: "/proj/pairs.jsonl", from: "pairs.jsonl", rootDir: "/proj", pairs: [{ address: "aws_s3_bucket.assets", id: "assets-4f1c2e9" }], reportFile: "" }], { projectDir: "/proj", members: [] });
    const db = await GraphDb.build((realPeer as { lbug: LbugModule }).lbug, rows, mkdtempSync(join(tmpdir(), "behold-graph-")));
    try {
      const a = await db.query("MATCH (a:Resource)-[e:REF]->(b:Resource) WHERE e.rule = 'pairs:pairs.jsonl' RETURN a.key AS a, b.key AS b, e.origin AS origin");
      expect(a.rows).toEqual([{ a: "aws_s3_bucket.assets", b: `${cloudScopeKey(listing.scope)}/aws/000000000000/us-east-1/AWS::S3::Bucket/assets-4f1c2e9`, origin: "derived" }]);
    } finally {
      await db.close();
    }
  });
});
