// behold#1269: the two templates a project adds beside the pairing, as a project's
// .chant/templates.json (the same file the docs show): listed resources with no
// ownership marker, and declared blocks with no edge to a listed node. Accepted by
// chant's catalog everywhere; answered as worked out by hand where the real engine is installed.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GraphIR } from "@intentius/chant";
import { GraphDb } from "./db.ts";
import { realLadybug } from "./fake-lbug.ts";
import type { ListingResult } from "./listing.ts";
import { applyPairs } from "./pairing-rows.ts";
import type { LbugModule } from "./peer.ts";
import { cloudScopeKey, emptyRows, finishRows, rowsFromChantIr, rowsFromListing } from "./rows.ts";
import { catalogFor, expandTemplate } from "./templates.ts";

const readAt = "2026-12-12T12:00:00.000Z";
const TEMPLATES = join(import.meta.dirname, "__fixtures__", "pairing", "templates.json");

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-pairing-templates-"));
  mkdirSync(join(dir, ".chant"));
  copyFileSync(TEMPLATES, join(dir, ".chant", "templates.json"));
  return dir;
}

const listing = (tags: Record<string, string>): ListingResult => ({
  listing: "v1",
  source: { name: "chant-lister", version: "0.30.2" },
  scope: { substrate: "aws", scopeId: "000000000000", locations: ["us-east-1"], types: ["AWS::S3::Bucket"] },
  startedAt: "2026-12-12T11:00:00Z",
  completedAt: "2026-12-12T11:00:02Z",
  resources: [
    {
      id: "aws/000000000000/us-east-1/AWS::S3::Bucket/acme-assets-prod",
      listedType: "AWS::S3::Bucket",
      location: "us-east-1",
      nativeId: "acme-assets-prod",
      cloudIds: [{ kind: "import-id", value: "acme-assets-prod" }],
      tags,
      properties: {},
      observedAt: "2026-12-12T11:00:01Z",
      facts: { cloudIds: [{ kind: "import-id", value: "acme-assets-prod" }], observedAt: "2026-12-12T11:00:01Z" },
    },
  ],
  coverage: [{ listedType: "AWS::S3::Bucket", location: "us-east-1", verdict: "listed" }],
  notes: [],
});

const declared: GraphIR = {
  version: 1,
  nodes: [
    { id: "aws_s3_bucket.assets", kind: "aws_s3_bucket", lexicon: "terraform", attrs: { address: "aws_s3_bucket.assets" } },
    { id: "aws_vpc.main", kind: "aws_vpc", lexicon: "terraform", attrs: { address: "aws_vpc.main" } },
  ],
  edges: [],
  groups: {},
};

function rowsWith(tags: Record<string, string>) {
  const rows = emptyRows();
  rowsFromChantIr(declared, { readAt, from: "x" }, rows);
  rowsFromListing(listing(tags), { readAt, from: "x" }, rows);
  finishRows(rows);
  applyPairs(rows, [{ path: "/p/pairs.jsonl", from: "pairs.jsonl", rootDir: "/p", pairs: [{ address: "aws_s3_bucket.assets", id: "acme-assets-prod" }], reportFile: "" }], { projectDir: "/p", members: [] });
  return rows;
}

describe("the project's two pairing templates", () => {
  it("chant's catalog accepts both, and each is offered on the nodes of its sources", () => {
    const cat = catalogFor(project());
    expect(cat.refused).toEqual([]);
    expect(cat.templates.filter((t) => t.origin === "project").map((t) => t.name)).toEqual(["unmarked-listed", "unpaired-declared"]);
    const listed = `${cloudScopeKey(listing({}).scope)}/aws/000000000000/us-east-1/AWS::S3::Bucket/acme-assets-prod`;
    expect(expandTemplate(cat.templates, "unmarked-listed", { key: listed, source: "cloud", kind: "AWS::S3::Bucket" }).params).toEqual({ key: listed });
    expect(() => expandTemplate(cat.templates, "unmarked-listed", { key: "aws_vpc.main", source: "chant", kind: "aws_vpc" })).toThrow();
    expect(expandTemplate(cat.templates, "unpaired-declared", { key: "aws_vpc.main", source: "chant", kind: "aws_vpc" }).params).toEqual({ key: "aws_vpc.main" });
  });

  it("the docs show the file as it is", () => {
    const docs = readFileSync(join(import.meta.dirname, "..", "..", "docs", "src", "content", "docs", "using", "graph-database.mdx"), "utf8");
    const file = JSON.parse(readFileSync(TEMPLATES, "utf8")) as { templates: Array<{ id: string; query: { text: string } }> };
    for (const t of file.templates) {
      expect(docs).toContain(`"id": "${t.id}"`);
      expect(docs).toContain(JSON.stringify(t.query.text).slice(1, -1));
    }
  });
});

const peer = await realLadybug();

describe.runIf(peer.ok)("the two templates on the real engine", () => {
  const run = async (tags: Record<string, string>, name: string, key: string, source: string) => {
    const db = await GraphDb.build((peer as { lbug: LbugModule }).lbug, rowsWith(tags), mkdtempSync(join(tmpdir(), "behold-graph-")));
    try {
      const x = expandTemplate(catalogFor(project()).templates, name, { key, source: source as "chant" });
      return (await db.query(x.query, x.params)).rows.map((r) => r.key);
    } finally {
      await db.close();
    }
  };
  const listed = `${cloudScopeKey(listing({}).scope)}/aws/000000000000/us-east-1/AWS::S3::Bucket/acme-assets-prod`;

  it("lists the listed resources with no marker, and none once the marker is there", async () => {
    expect(await run({ Name: "assets" }, "unmarked-listed", listed, "cloud")).toEqual([listed]);
    expect(await run({ "tofu-estate": "acme", "tofu-address": "aws_s3_bucket.assets" }, "unmarked-listed", listed, "cloud")).toEqual([]);
  });

  it("lists the declared blocks with no edge to a listed node: the paired bucket is not among them", async () => {
    expect(await run({}, "unpaired-declared", "aws_vpc.main", "chant")).toEqual(["aws_vpc.main"]);
  });
});
