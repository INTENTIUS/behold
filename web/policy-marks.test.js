// behold#1308: a policy verdict's findings placed on the graph's cards, and the marks drawn from them.
import { describe, expect, it } from "vitest";
import { cardIdsFor, markLegend, markTag, markTitle, OFF_GRAPH, parseAddress, placeFinding, policyMarks, rootPrefixes, viewPrefix } from "./policy-marks.js";
import { fromLocalCheck, fromReportRoot } from "../src/policy-view.ts";

const tf = (id, root) => ({ id, attrs: root ? { root } : {} });
// A one-root project as behold draws it: member `demo`, root `demo`, a module, a counted block and its instance cards.
const ONE_ROOT = [
  tf("demo/demo/aws_vpc.main", "demo"),
  tf("demo/demo/aws_subnet.public", "demo"),
  tf("demo/demo/aws_subnet.public[0]"),
  tf("demo/demo/aws_subnet.public[1]"),
  tf("demo/demo/module.a/aws_s3_bucket.b", "demo"),
  tf("demo/demo/module.a/aws_s3_bucket.b[0]"),
  tf("demo/demo/module.a/module.c/aws_iam_role.r", "demo"),
  tf("demo/demo/data.aws_caller_identity.me", "demo"),
];
const ids = (nodes) => new Set(nodes.map((n) => n.id));
const check = (denials, warnings = []) => fromLocalCheck({ plan: "plans/dev.json", policy: "policy", checkedAt: "2026-12-18T14:02:00.000Z", denials, warnings });
const at = (resource) => ({ rule: "r", resource, message: `${resource} is wrong` });
const run = { project: "p", commit: "c".repeat(40), stage: "tf-apply", wave: 1, finished: "2026-12-18T11:00:00.000Z" };
const report = (path, denials, warnings = []) => fromReportRoot({ path, status: "failed", changes: [], policy: { result: "denied", denials, warnings, rules: ["r"] } }, { run, policy: { engine: "conftest", denied: [path], warnings: warnings.length } }, "k/report.html");

describe("parseAddress", () => {
  it("splits module calls from the resource and keeps instance keys", () => {
    expect(parseAddress("aws_s3_bucket.b")).toEqual({ modules: [], resource: "aws_s3_bucket.b" });
    expect(parseAddress("module.a.aws_s3_bucket.b[0]")).toEqual({ modules: ["module.a"], resource: "aws_s3_bucket.b[0]" });
    expect(parseAddress('module.a["x.y"].module.c.aws_iam_role.r["k"]')).toEqual({ modules: ['module.a["x.y"]', "module.c"], resource: 'aws_iam_role.r["k"]' });
    expect(parseAddress("data.aws_caller_identity.me")).toEqual({ modules: [], resource: "data.aws_caller_identity.me" });
  });

  it("is null for anything that is not one resource's address", () => {
    for (const bad of ["", "aws_s3_bucket", "module.a", "aws_s3_bucket.b.c", "not an address", "aws_s3_bucket[0].b", "aws_s3_bucket.b[", "module.a.aws_s3_bucket"]) expect(parseAddress(bad)).toBeNull();
    expect(parseAddress(null)).toBeNull();
  });
});

describe("cardIdsFor", () => {
  it("tries the instance card, then the block card", () => {
    expect(cardIdsFor("m/r/", "aws_vpc.main")).toEqual(["m/r/aws_vpc.main"]);
    expect(cardIdsFor("m/r/", "module.a.aws_s3_bucket.b[0]")).toEqual(["m/r/module.a/aws_s3_bucket.b[0]", "m/r/module.a/aws_s3_bucket.b"]);
    expect(cardIdsFor("m/r/", "module.a[2].aws_eip.pool[1]")).toEqual(["m/r/module.a[2]/aws_eip.pool[1]", "m/r/module.a/aws_eip.pool"]);
    expect(cardIdsFor("m/r/", "nonsense")).toEqual([]);
  });
});

describe("rootPrefixes and viewPrefix", () => {
  it("finds each drawn root as <member>/<root>/", () => {
    expect(rootPrefixes(ONE_ROOT)).toEqual(["demo/demo/"]);
    expect(rootPrefixes([...ONE_ROOT, tf("estate/vpc/aws_vpc.x", "vpc"), tf("k8s/Deployment/x")])).toEqual(["demo/demo/", "estate/vpc/"]);
  });

  it("places a local check under the graph's one root, and under none when there are several or none", () => {
    expect(viewPrefix(check([]), { nodes: ONE_ROOT })).toEqual({ prefix: "demo/demo/" });
    expect(viewPrefix(check([]), { nodes: [...ONE_ROOT, tf("estate/vpc/aws_vpc.x", "vpc")] })).toEqual({ prefix: null, why: OFF_GRAPH.rootUnknown });
    expect(viewPrefix(check([]), { nodes: [] })).toEqual({ prefix: null, why: OFF_GRAPH.rootNotDrawn });
  });

  it("places a report's root by the terragucci answer's roots, and not when that root is not drawn", () => {
    const nodes = [...ONE_ROOT, tf("estate/vpc/aws_vpc.x", "vpc")];
    const tgRoots = [{ member: "estate", name: "vpc", path: "envs/prod/vpc" }];
    expect(viewPrefix(report("envs/prod/vpc", []), { nodes, tgRoots })).toEqual({ prefix: "estate/vpc/" });
    expect(viewPrefix(report("envs/dev/vpc", []), { nodes, tgRoots })).toEqual({ prefix: null, why: OFF_GRAPH.rootNotDrawn });
    expect(viewPrefix(report("envs/prod/vpc", []), { nodes: ONE_ROOT, tgRoots })).toEqual({ prefix: null, why: OFF_GRAPH.rootNotDrawn });
  });
});

describe("placeFinding", () => {
  const place = { prefix: "demo/demo/" };
  const drawn = ids(ONE_ROOT);
  it("goes to the instance card when it is drawn, else to the block card", () => {
    expect(placeFinding(at("aws_subnet.public[1]"), place, drawn)).toEqual({ node: "demo/demo/aws_subnet.public[1]" });
    expect(placeFinding(at("module.a.aws_s3_bucket.b[0]"), place, drawn)).toEqual({ node: "demo/demo/module.a/aws_s3_bucket.b[0]" });
    expect(placeFinding(at("aws_subnet.public[7]"), place, drawn)).toEqual({ node: "demo/demo/aws_subnet.public" });
    expect(placeFinding(at("module.a.module.c.aws_iam_role.r"), place, drawn)).toEqual({ node: "demo/demo/module.a/module.c/aws_iam_role.r" });
    expect(placeFinding(at("data.aws_caller_identity.me"), place, drawn)).toEqual({ node: "demo/demo/data.aws_caller_identity.me" });
  });

  it("never lands on a card of the same name in another module or root", () => {
    // aws_s3_bucket.b is drawn only inside module.a: the root-level address is not that card.
    expect(placeFinding(at("aws_s3_bucket.b"), place, drawn)).toEqual({ why: OFF_GRAPH.notCard });
    // module.c is drawn only under module.a.
    expect(placeFinding(at("module.c.aws_iam_role.r"), place, drawn)).toEqual({ why: OFF_GRAPH.notCard });
    expect(placeFinding(at("module.z.aws_s3_bucket.b[0]"), place, drawn)).toEqual({ why: OFF_GRAPH.notCard });
  });

  it("says why a finding marks nothing", () => {
    expect(placeFinding(at("aws_vpc.gone"), place, drawn)).toEqual({ why: OFF_GRAPH.notCard });
    expect(placeFinding(at("not an address"), place, drawn)).toEqual({ why: OFF_GRAPH.notCard });
    expect(placeFinding({ rule: "r", resource: null, message: "m" }, place, drawn)).toEqual({ why: OFF_GRAPH.noResource });
    expect(placeFinding(at("aws_vpc.main"), { prefix: null, why: OFF_GRAPH.rootUnknown }, drawn)).toEqual({ why: OFF_GRAPH.rootUnknown });
  });
});

describe("policyMarks", () => {
  it("marks a card with a denial in the failed tone and one with only warnings in the warning tone", () => {
    const v = check([at("aws_vpc.main"), at("aws_subnet.public[0]")], [{ rule: "w", resource: "aws_vpc.main", message: "careful" }, { rule: "w", resource: "module.a.aws_s3_bucket.b[0]", message: "open" }]);
    const m = policyMarks([v], { nodes: ONE_ROOT, drawn: ids(ONE_ROOT) });
    expect(Object.keys(m.nodes).sort()).toEqual(["demo/demo/aws_subnet.public[0]", "demo/demo/aws_vpc.main", "demo/demo/module.a/aws_s3_bucket.b[0]"]);
    expect(m.nodes["demo/demo/aws_vpc.main"].tone).toBe("failed");
    expect(m.nodes["demo/demo/aws_vpc.main"].warnings).toHaveLength(1);
    expect(m.nodes["demo/demo/module.a/aws_s3_bucket.b[0]"].tone).toBe("warning");
    expect(m.nodes["demo/demo/aws_vpc.main"].denials[0]).toEqual({ message: "aws_vpc.main is wrong", rule: "r", resource: "aws_vpc.main", engine: "chant", root: "plans/dev.json" });
    expect(m.places[0].denials).toEqual([{ node: "demo/demo/aws_vpc.main" }, { node: "demo/demo/aws_subnet.public[0]" }]);
    expect(markTag(m.nodes["demo/demo/aws_vpc.main"])).toBe("1 denial · 1 warning");
    expect(markTitle(m.nodes["demo/demo/aws_vpc.main"])).toBe("denied: aws_vpc.main is wrong\nwarning: careful");
    expect(markLegend(m)).toEqual([
      { tone: "failed", label: "denied" },
      { tone: "warning", label: "warnings only" },
    ]);
  });

  it("marks nothing on a graph with several roots for a local check, and reports every finding off the graph", () => {
    const nodes = [...ONE_ROOT, tf("estate/vpc/aws_vpc.main", "vpc")];
    const m = policyMarks([check([at("aws_vpc.main")])], { nodes, drawn: ids(nodes) });
    expect(m.nodes).toEqual({});
    expect(m.places[0].denials).toEqual([{ why: OFF_GRAPH.rootUnknown }]);
    expect(markLegend(m)).toEqual([]);
  });

  it("places a report's findings in its own root only", () => {
    const nodes = [...ONE_ROOT, tf("estate/vpc/aws_vpc.main", "vpc")];
    const tgRoots = [{ member: "estate", name: "vpc", path: "envs/prod/vpc" }];
    const m = policyMarks([report("envs/prod/vpc", ["aws_vpc.main: no flow logs", "aws_subnet.edge: public"])], { nodes, tgRoots, drawn: ids(nodes) });
    expect(Object.keys(m.nodes)).toEqual(["estate/vpc/aws_vpc.main"]);
    expect(m.nodes["estate/vpc/aws_vpc.main"].denials[0].engine).toBe("conftest");
    expect(m.places[0].denials[1]).toEqual({ why: OFF_GRAPH.notCard });
  });

  it("holds no mark once the verdict is gone: the marks are the views' and nothing else", () => {
    const v = check([at("aws_vpc.main")]);
    const ctx = { nodes: ONE_ROOT, drawn: ids(ONE_ROOT) };
    expect(Object.keys(policyMarks([v], ctx).nodes)).toEqual(["demo/demo/aws_vpc.main"]);
    expect(policyMarks([], ctx)).toEqual({ nodes: {}, places: [] });
    // A rerun that finds nothing clears the card it marked.
    expect(policyMarks([check([])], ctx).nodes).toEqual({});
  });

  it("marks a card only when it is drawn", () => {
    const m = policyMarks([check([at("aws_vpc.main")])], { nodes: ONE_ROOT, drawn: new Set(["demo/demo/aws_subnet.public"]) });
    expect(m.nodes).toEqual({});
    expect(m.places[0].denials).toEqual([{ why: OFF_GRAPH.notCard }]);
  });
});
