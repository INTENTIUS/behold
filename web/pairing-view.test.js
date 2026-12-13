// behold#1269: the pairing section and a card's candidates, over the contract's example report.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cardPairing, candidatesFor, isPaired, pairingCounts, pairingGroups, pairingHtml, pairingReader, pairingText } from "./pairing-view.js";

const raw = JSON.parse(readFileSync(new URL("../src/graph-db/__fixtures__/pairing/pairs.jsonl.report.json", import.meta.url), "utf8"));
// The section /api/graphdb answers: the report read by src/graph-db/pairing.ts (camelCase), here written out.
const report = {
  pairing: "v1",
  index: { scope: raw.index.scope, version: raw.index.version },
  paired: [{ address: "aws_s3_bucket.assets", type: "aws_s3_bucket", id: "acme-assets-prod", node: "n1", listedType: "AWS::S3::Bucket", nativeId: "acme-assets-prod", on: raw.paired[0].on }],
  ambiguous: [
    {
      address: "aws_vpc.main",
      type: "aws_vpc",
      reason: raw.ambiguous[0].reason,
      candidates: [
        { node: "n2", listedType: "AWS::EC2::VPC", nativeId: "vpc-0abc", id: "vpc-0abc", name: "main", owner: "", line: raw.ambiguous[0].candidates[0].line },
        { node: "n3", listedType: "AWS::EC2::VPC", nativeId: "vpc-0def", id: "", name: "main", owner: "other-estate", line: "", reason: "no import id for this type" },
      ],
    },
  ],
  unmatched: [{ address: "aws_kms_key.data", type: "aws_kms_key", reason: raw.unmatched[0].reason, candidates: [] }],
  unclaimed: [{ node: "n4", listedType: "AWS::SQS::Queue", nativeId: "https://sqs...", id: "https://sqs...", name: "orders", owner: "", reason: "no declared instance matches" }],
  notListed: [{ type: "aws_cloudwatch_log_group", addresses: ["aws_cloudwatch_log_group.app"], reason: raw.not_listed[0].reason }],
  counts: { declared: 10, paired: 6, ambiguous: 1, unmatched: 1, unclaimed: 3, notListed: 1 },
};
const section = { file: "pairs.jsonl", rule: "pairs:pairs.jsonl", root: ".", reportFile: "pairs.jsonl.report.json", report, pairs: { lines: 2, edges: 1, notInListing: [{ address: "module.net.aws_vpc.main", id: "vpc-0abc", reason: "no listed node" }], noDeclared: [] } };

describe("the pairing section", () => {
  it("lists each group of the report: paired, several candidates, no counterpart, unclaimed, types not listed, with the reason", () => {
    expect(pairingGroups(section).map((g) => [g.key, g.count])).toEqual([
      ["paired", 6],
      ["ambiguous", 1],
      ["unmatched", 1],
      ["unclaimed", 3],
      ["notListed", 1],
      ["notInListing", 1],
    ]);
    const by = Object.fromEntries(pairingGroups(section).map((g) => [g.key, g]));
    expect(by.unmatched.items[0]).toMatchObject({ text: "aws_kms_key.data", reason: "no rule tells one listed key from another" });
    expect(by.notListed.items[0].text).toBe("aws_cloudwatch_log_group (aws_cloudwatch_log_group.app)");
    expect(by.unclaimed.items[0].text).toContain("AWS::SQS::Queue");
    expect(pairingCounts(section)).toEqual({ paired: 6, ambiguous: 1, unmatched: 1, unclaimed: 3, notListed: 1, owned: 0, undetermined: 0 });
  });

  it("shows owned and undetermined groups, and an empty id's reason in place of a line", () => {
    const rep = { ...report, owned: [{ address: "aws_s3_bucket.mine", listedType: "AWS::S3::Bucket", nativeId: "acme-mine", id: "acme-mine" }], undetermined: [{ address: "aws_s3_bucket.derived", reason: "count is not known" }], counts: { ...report.counts, owned: 1, undetermined: 1 }, unmatched: [{ address: "aws_iam_role_policy.inline", reason: "pair by hand", candidates: [{ listedType: "AWS::IAM::RolePolicy", nativeId: "inline|app", id: "", idReason: "no translation to an import id", line: "" }] }] };
    const by = Object.fromEntries(pairingGroups({ ...section, report: rep }).map((g) => [g.key, g]));
    expect(by.owned.count).toBe(1);
    expect(by.undetermined.items[0]).toMatchObject({ text: "aws_s3_bucket.derived", reason: "count is not known" });
    expect(by.unmatched.items[0].candidates[0]).toEqual({ text: expect.any(String), reason: "no translation to an import id" });
  });

  it("counts from the lists when the report gave no counts, and says so when there is no report", () => {
    expect(pairingCounts({ ...section, report: { ...report, counts: {} } })).toEqual({ paired: 1, ambiguous: 1, unmatched: 1, unclaimed: 1, notListed: 1, owned: 0, undetermined: 0 });
    expect(pairingText({ ...section, report: undefined, reportFile: "" })).toContain("no pairing report beside it");
    expect(pairingGroups({ ...section, report: undefined }).map((g) => g.key)).toEqual(["notInListing"]);
    expect(pairingHtml([])).toBe("");
  });

  it("draws one block per file with every group, escaped", () => {
    const html = pairingHtml([section]);
    for (const t of ["Paired: 6", "Several candidates: 1", "No counterpart: 1", "Listed, claimed by no block: 3", "Types the listing did not cover: 1"]) expect(html).toContain(t);
    expect(html).toContain("&quot;from&quot;:&quot;hand&quot;");
    expect(html).not.toContain('"from":"hand"');
  });
});

describe("a card's candidates", () => {
  it("an unpaired card shows its candidates, each with the pairs line that settles it", () => {
    const c = candidatesFor([section], "aws_vpc.main");
    expect(c.map((x) => x.nativeId)).toEqual(["vpc-0abc", "vpc-0def"]);
    expect(c[0].line).toBe('{"address":"aws_vpc.main","id":"vpc-0abc","from":"hand"}');
    expect(JSON.parse(c[0].line)).toEqual({ address: "aws_vpc.main", id: "vpc-0abc", from: "hand" });
    // A candidate whose type has no import id carries no line and says why.
    expect(c[1].line).toBe("");
    expect(cardPairing([section], "aws_vpc.main")).toMatchObject({ state: "open", reason: raw.ambiguous[0].reason });
    expect(cardPairing([section], "aws_kms_key.data")).toMatchObject({ state: "open", candidates: [] });
  });

  it("a paired card shows no candidates, and one the report does not name shows nothing", () => {
    expect(isPaired([section], "aws_s3_bucket.assets")).toBe(true);
    expect(cardPairing([section], "aws_s3_bucket.assets")).toEqual({ state: "paired", candidates: [] });
    expect(cardPairing([section], "aws_unknown.x")).toEqual({ state: "unknown", candidates: [] });
    expect(cardPairing([], "aws_vpc.main")).toEqual({ state: "unknown", candidates: [] });
  });
});

describe("the reader", () => {
  it("asks once within its window and reads no section when the status is not an answer", async () => {
    let asked = 0;
    let t = 0;
    const read = pairingReader(async () => (asked++, { status: 200, body: { pairing: [section] } }), 1000, () => t);
    expect(await read()).toHaveLength(1);
    t = 500;
    await read();
    expect(asked).toBe(1);
    t = 2000;
    await read();
    expect(asked).toBe(2);
    expect(await pairingReader(async () => ({ status: 403, body: {} }))()).toEqual([]);
    expect(await pairingReader(async () => { throw new Error("down"); })()).toEqual([]);
  });
});
