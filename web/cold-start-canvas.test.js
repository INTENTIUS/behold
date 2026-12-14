// behold#1273: the unit graph while Cold Start is on, from the guide's own facts.
import { describe, expect, it } from "vitest";
import { canvasView, capped, codeOf, coldGraph, FATES, framesLayout, layoutGraph, layoutLayers, LIMIT, liveIds, NODE, parentOf, resourceGraph, typeOf, underCard, unitFates } from "./cold-start-canvas.js";
import { initialColdStartState, resourceCount, resourceWords } from "./cold-start-steps.js";
import { coldColumn, layerSummary, unitDrill } from "./cold-start-layers.js";

const root = (dir, over = {}) => ({
  dir,
  blocks: 2,
  cloud: true,
  state: false,
  estateFile: null,
  initialized: false,
  cloudBlock: "main.tf",
  importsFile: false,
  plan: null,
  written: [],
  pairsFile: null,
  findings: [],
  dryRun: null,
  ...over,
});
const report = (over = {}) => ({
  paired: [],
  ambiguous: [],
  unmatched: [],
  undetermined: [],
  kept: [],
  ...over,
});
const section = (dir, r, file = "pairs.jsonl") => ({
  file: `${dir}/${file}`,
  root: dir,
  report: r,
});
const noChanges = {
  noChanges: true,
  import: 0,
  add: 0,
  change: 0,
  destroy: 0,
  creates: [],
  destroys: [],
  replaces: [],
};

const facts = (over = {}) => ({
  roots: {
    roots: [
      root("network", { pairsFile: { lines: 2 }, ...(over.network || {}) }),
      root("app", {
        pairsFile: { lines: 1 },
        reads: [
          {
            kind: "terraform_remote_state",
            address: "data.terraform_remote_state.network",
            name: "network",
            file: "r.tf",
            line: 1,
            backend: "remote",
            key: "",
            outputs: ["x"],
            upstream: "network",
          },
        ],
      }),
      root("data"),
    ],
  },
  graph: {
    pairing: [
      section(
        "network",
        report({
          paired: [
            { address: "aws_vpc.main" },
            { address: 'aws_subnet.this["a"]' },
          ],
          unmatched: [{ address: 'aws_subnet.this["b"]' }],
        }),
      ),
      section(
        "app",
        report({ paired: [{ address: "aws_s3_bucket.uploads" }] }),
      ),
    ],
  },
});
const st = (over = {}) => ({ ...initialColdStartState(), ...over });

describe("one count, resource instances as the match reports hold them (audit 2, identity at its apply stop)", () => {
  // identity's code: 2 blocks with count, 7 instances; the code reader lists blocks; the match report holds instances.
  const inst = ["aws_iam_role.this[0]", "aws_iam_role.this[1]", "aws_iam_role.this[2]", "aws_iam_role_policy_attachment.this[0]", "aws_iam_role_policy_attachment.this[1]", "aws_iam_role_policy_attachment.this[2]", "aws_iam_role_policy_attachment.this[3]"];
  const f = () => ({
    roots: { roots: [root("identity", { blocks: 2, pairsFile: { lines: 7 } }), root("app", { blocks: 2, pairsFile: { lines: 1 } })] },
    files: { name: "estate", roots: [{ dir: "identity", blocks: 2 }, { dir: "app", blocks: 2 }], nodes: [{ root: "identity", address: "aws_iam_role.this" }, { root: "identity", address: "aws_iam_role_policy_attachment.this" }, { root: "app", address: "aws_s3_bucket.b" }, { root: "app", address: "random_id.suffix" }], declared: { blocks: 4 } },
    graph: {
      pairing: [
        section("identity", report({ paired: inst.map((address) => ({ address })) })),
        section("app", { ...report({ paired: [{ address: "aws_s3_bucket.b" }, { address: "random_id.suffix" }] }), notListed: [{ type: "random_password", addresses: ["random_password.p"] }] }),
      ],
    },
    runs: { runs: { "pair@identity": { state: "done" } } },
  });

  it("gives the same number on the box, its bar, the drill, Open and Match", () => {
    const facts = f();
    const id = coldGraph(st(), facts).nodes.find((n) => n.key === "identity");
    expect(id.total).toBe(7);
    expect(id.counts).toBe("7 matched");
    expect(unitDrill(id, null).rows).toEqual([expect.objectContaining({ fate: "matched", count: 7 })]);
    const col = coldColumn(st(), facts, null);
    expect(col.layers.find((l) => l.id === "open").summary).toBe("2 folders, 8 resources and 2 generated values");
    expect(layerSummary("pair", st(), facts)).toBe("8 of 8 resources matched");
    expect(resourceWords(resourceCount(st(), facts))).toBe("8 resources and 2 generated values");
  });

  it("counts a block set aside by a leave-out as declared, the same before and after its folder is matched again without it, and says it is set aside", () => {
    const before = f();
    before.graph.pairing[1].report.unmatched = [{ address: "aws_sqs_queue.gone" }];
    before.roots.roots[1].outside = [{ address: "aws_sqs_queue.gone", course: "set-aside", file: "app/main.tf" }];
    const after = f();
    after.roots.roots[1].outside = [{ address: "aws_sqs_queue.gone", course: "set-aside", file: "app/main.tf" }];
    for (const facts of [before, after]) expect(resourceWords(resourceCount(st(), facts))).toBe("9 resources, 1 of them set aside, and 2 generated values");
  });

  it("says the code's blocks until every unit is matched", () => {
    const facts = f();
    facts.graph.pairing.pop();
    expect(resourceWords(resourceCount(st(), facts))).toBe("4 resource blocks");
  });
});

describe("the unit graph while Cold Start is on", () => {
  it("is empty before the guide read the folders", () => {
    expect(coldGraph(st(), { graph: facts().graph })).toEqual({ nodes: [], edges: [] });
  });

  it("has one node per folder in the order to recover them, and an edge from a folder to each that reads it", () => {
    const g = coldGraph(st(), facts());
    expect(g.nodes.map((n) => [n.key, n.label, n.row])).toEqual([
      ["network", "network", 0],
      ["data", "data", 0],
      ["app", "app", 1],
    ]);
    expect(g.edges).toEqual([{ from: "network", to: "app" }]);
  });

  it("counts each folder's resources by fate, with the wizard's word", () => {
    // The terminal asks network's question now: its open match needs you.
    const asked = { at: "t", doc: JSON.stringify({ face: "plain", holds: [{ code: "match.network.aws_subnet.b", unit: "network", text: "q", choices: [] }], next: { kind: "answer" } }) };
    const g = coldGraph(st(), { ...facts(), guide: { stop: asked } });
    const net = g.nodes.find((n) => n.key === "network");
    expect(net).toMatchObject({ total: 3, counts: "2 matched, 1 needs you", word: "needs you" });
    expect(net.bar.map((b) => [b.fate, b.tone, b.pattern, b.count])).toEqual([
      ["matched", "pending", "dots", 2],
      ["needs", "degraded", "cross", 1],
    ]);
    expect(net.fates.needs).toEqual(['aws_subnet.this["b"]']);
    // Before its match, a folder's declared resources are all not matched yet.
    expect(g.nodes.find((n) => n.key === "data")).toMatchObject({ total: 2, counts: "2 not matched yet", word: "not matched" });
  });

  it("counts what was left out knowingly as left out", () => {
    const net = coldGraph(st({ leftOut: { network: true } }), facts()).nodes.find((n) => n.key === "network");
    expect(net.counts).toBe("2 matched, 1 left out");
  });

  it("counts in state once the folder's state is back, and tagged for the new backend", () => {
    const fates = unitFates({ section: { report: report({ paired: [{ address: "aws_vpc.main" }] }) }, outside: [] }, { done: true }, 1);
    expect(fates.done).toEqual(["aws_vpc.main"]);
  });

  it("counts the report's resources: one per instance, the rest not matched yet", () => {
    const p = { section: { report: report({ paired: [{ address: "aws_vpc.main" }, { address: "aws_vpc.gone" }] }) }, outside: [] };
    const fates = unitFates(p, { done: true }, 0, ["aws_vpc.main", 'aws_subnet.a["x"]']);
    expect(fates.done).toEqual(["aws_vpc.main"]);
    expect(fates.unmatched).toEqual(['aws_subnet.a["x"]']);
  });

  it("puts a resource the plan would make again under blocks the plan, and one waiting on a tick under needs you", () => {
    const p = { section: { report: report({ paired: [{ address: "aws_vpc.main" }, { address: "aws_iam_role.app" }] }) }, outside: [] };
    const plan = { todo: ["aws_iam_role.app would be replaced. Change the code to match the live resource. Then plan again."], importReplaces: [], real: [{ address: "aws_vpc.main" }], ticked: { "aws_vpc.main": false }, overwrites: [], generated: [] };
    const f = unitFates(p, { plan });
    expect([f.blocked, f.needs, f.matched]).toEqual([["aws_iam_role.app"], ["aws_vpc.main"], []]);
  });

  it("marks a folder busy while a run is going there", () => {
    const f = facts();
    f.runs = { runs: { "tfplan@network": { state: "running" } } };
    expect(coldGraph(st(), f).nodes.filter((n) => n.busy).map((n) => n.key)).toEqual(["network"]);
  });

  it("has seven fates, each with a theme colour and a pattern", () => {
    expect(FATES.map((x) => [x.id, x.tone, x.pattern])).toEqual([
      ["done", "managed", "solid"],
      ["matched", "pending", "dots"],
      ["left", "foreign", "hatch"],
      ["needs", "degraded", "cross"],
      ["queued", "neutral", "cross"],
      ["blocked", "degraded", "bang"],
      ["unmatched", "neutral", "hollow"],
    ]);
  });

  it("lays rows out top to bottom, wrapping a wide row", () => {
    const nodes = Array.from({ length: NODE.perRow + 1 }, (_, i) => ({ key: `u${i}`, dir: `u${i}`, row: 0 })).concat([{ key: "down", dir: "down", row: 1 }]);
    const l = layoutGraph({ nodes, edges: [] });
    expect(l.at.u0).toEqual({ x: 0, y: 0 });
    expect(l.at[`u${NODE.perRow}`]).toEqual({ x: 0, y: NODE.h + NODE.gy });
    expect(l.at.down.y).toBe(2 * (NODE.h + NODE.gy));
  });

  it("keeps a folder's deployments side by side, a wrap falling between folders", () => {
    const nodes = [
      { key: "identity", dir: "identity", row: 0 },
      { key: "network", dir: "network", row: 0 },
      { key: "n#prod", dir: "n", row: 0 },
      { key: "n#stage", dir: "n", row: 0 },
    ];
    const l = layoutGraph({ nodes, edges: [] }, 3);
    expect(l.at["n#prod"].y).toBe(l.at["n#stage"].y);
    expect(l.at["n#stage"].x - l.at["n#prod"].x).toBe(NODE.w + NODE.gx);
  });

  it("orders a row by where what it reads sits, and runs no edge under a node", () => {
    const nodes = [
      { key: "a", dir: "a", row: 0 },
      { key: "b", dir: "b", row: 0 },
      { key: "c", dir: "c", row: 0 },
      { key: "x", dir: "x", row: 1 },
      { key: "y", dir: "y", row: 1 },
      { key: "z", dir: "z", row: 2 },
    ];
    const edges = [
      { from: "c", to: "x" },
      { from: "a", to: "y" },
      { from: "a", to: "z" },
      { from: "b", to: "z" },
      { from: "x", to: "z" },
    ];
    const l = layoutGraph({ nodes, edges }, 6);
    expect(l.at.y.x).toBeLessThan(l.at.x.x);
    // Every segment stays out of every node's box (its own ends touch its edge only).
    for (const p of l.paths)
      for (let i = 1; i < p.points.length; i++) {
        const [[x1, y1], [x2, y2]] = [p.points[i - 1], p.points[i]];
        for (const [k, q] of Object.entries(l.at)) {
          // Segments are level or upright: one under a box overlaps it on both axes, past its edges.
          const overX = Math.max(x1, x2) > q.x && Math.min(x1, x2) < q.x + NODE.w;
          const overY = Math.max(y1, y2) > q.y && Math.min(y1, y2) < q.y + NODE.h;
          expect(overX && overY, `${p.from}>${p.to} under ${k}`).toBe(false);
        }
      }
  });

  it("caps a fate's addresses at 20, with how many more", () => {
    const list = Array.from({ length: 25 }, (_, i) => `aws_s3_bucket.b${i}`);
    expect(capped(list)).toMatchObject({ more: 5 });
    expect(capped(list).shown).toHaveLength(20);
  });
});

describe("a large estate", () => {
  // 300 folders in 10 parent directories; each reads the one before it in its directory.
  const big = () => {
    const roots = [];
    const pairing = [];
    for (let d = 0; d < 10; d++)
      for (let i = 0; i < 30; i++) {
        const dir = `team${d}/svc${i}`;
        roots.push(root(dir, { pairsFile: { lines: 1 }, reads: i ? [{ kind: "terraform_remote_state", address: `data.terraform_remote_state.up`, name: "up", file: "r.tf", line: 1, backend: "remote", key: "", outputs: ["x"], upstream: `team${d}/svc${i - 1}` }] : [] }));
        pairing.push(section(dir, report({ paired: [{ address: "aws_vpc.main" }, { address: "aws_subnet.a" }] })));
      }
    return { roots: { roots }, graph: { pairing } };
  };

  it("folds each parent directory into one count node above the limit, with its edges", () => {
    const g = coldGraph(st(), big());
    expect(LIMIT).toBeLessThan(300);
    expect(g.nodes).toHaveLength(10);
    expect(g.nodes[0]).toMatchObject({ key: "group:team0", group: true, label: "team0/ (30 folders)", total: 60, counts: "60 matched" });
    expect(g.edges).toEqual([]);
    expect(parentOf("team3/svc1")).toBe("team3");
  });

  it("opens one directory into its folders when expanded", () => {
    const g = coldGraph(st(), big(), new Set(["team2"]));
    expect(g.nodes).toHaveLength(9 + 30);
    expect(g.edges.filter((e) => e.to.startsWith("team2/"))).toHaveLength(29);
    const l = layoutGraph(g);
    expect(Object.keys(l.at)).toHaveLength(39);
  });
});

describe("the drawn cards", () => {
  it("counts an instance or a module's resource as under its card", () => {
    expect(underCard('aws_subnet.this["a"]', "aws_subnet.this")).toBe(true);
    expect(underCard("module.q.aws_sqs_queue.main", "module.q")).toBe(true);
    expect(underCard("aws_subnet.thisone", "aws_subnet.this")).toBe(false);
  });
});

describe("the resources drawn when few enough are in view", () => {
  // One folder, the repository's own: four resources; the policy reads the bucket through a data source.
  const ir = {
    nodes: [
      { id: "small/small/aws_s3_bucket.data", kind: "aws_s3_bucket", attrs: { root: "small", address: "aws_s3_bucket.data" } },
      { id: "small/small/aws_s3_bucket_versioning.data", kind: "aws_s3_bucket_versioning", attrs: { root: "small", address: "aws_s3_bucket_versioning.data" } },
      { id: "small/small/aws_iam_role.worker", kind: "aws_iam_role", attrs: { root: "small", address: "aws_iam_role.worker" } },
      { id: "small/small/aws_iam_role_policy.worker", kind: "aws_iam_role_policy", attrs: { root: "small", address: "aws_iam_role_policy.worker" } },
      { id: "small/small/data.aws_iam_policy_document.p", kind: "aws_iam_policy_document", attrs: { root: "small", address: "data.aws_iam_policy_document.p" } },
      { id: "small/Import ×4", kind: "Terraform::Import", attrs: {} },
    ],
    edges: [
      { from: "small/small/aws_s3_bucket_versioning.data", to: "small/small/aws_s3_bucket.data", kind: "ref" },
      { from: "small/small/aws_iam_role_policy.worker", to: "small/small/aws_iam_role.worker", kind: "ref" },
      { from: "small/small/aws_iam_role_policy.worker", to: "small/small/data.aws_iam_policy_document.p", kind: "ref" },
      { from: "small/small/data.aws_iam_policy_document.p", to: "small/small/aws_s3_bucket.data", kind: "ref" },
    ],
  };
  const all = ["aws_s3_bucket.data", "aws_s3_bucket_versioning.data", "aws_iam_role.worker", "aws_iam_role_policy.worker"];
  const small = (moment) => ({
    roots: { roots: [root(".", { blocks: 4, ...(moment !== "open" ? { pairsFile: { lines: 4 } } : {}), ...(moment === "applied" ? { plan: noChanges } : {}) })] },
    files: { name: "small", roots: [{ dir: ".", blocks: 4 }], declared: { blocks: 4 } },
    graph: moment === "open" ? {} : { pairing: [section(".", report({ paired: all.map((address) => ({ address, id: `id-${address.split(".")[1]}` })) }))] },
  });
  const edgesOf = (g) => g.edges.map((e) => `${e.from.split("|")[1]} > ${e.to.split("|")[1]}`).sort();
  const draw = (moment, state = st()) => {
    const g = coldGraph(state, small(moment));
    const v = canvasView(g);
    const code = codeOf(ir);
    return { g, v, frames: v.mode === "resources" ? framesLayout(g, v.units, code, { files: small(moment).files }) : null };
  };

  it("reads the code's resources and references from the main view's graph answer, a data source joined through", () => {
    const code = codeOf(ir);
    expect(code.small.addresses).toEqual(all);
    expect(typeOf('module.q.aws_sqs_queue.main["x"]')).toBe("aws_sqs_queue");
    expect(typeOf("module.q")).toBe("module");
  });

  it("after Open: every resource from the code, not matched yet, with the edges the code declares", () => {
    const { v, frames } = draw("open");
    expect(v).toEqual({ mode: "resources", units: ["."], back: false });
    const g = frames.frames[0].graph;
    expect(g.nodes.map((n) => [n.address, n.fate])).toEqual(expect.arrayContaining(all.map((a) => [a, "unmatched"])));
    expect(g.nodes).toHaveLength(4);
    expect(edgesOf(g)).toEqual(["aws_iam_role.worker > aws_iam_role_policy.worker", "aws_s3_bucket.data > aws_iam_role_policy.worker", "aws_s3_bucket.data > aws_s3_bucket_versioning.data"]);
    // A resource below what it reads.
    const row = Object.fromEntries(g.nodes.map((n) => [n.address, n.row]));
    expect(row["aws_iam_role_policy.worker"]).toBeGreaterThan(row["aws_s3_bucket.data"]);
  });

  it("after Match: matched, each with its live id", () => {
    const { frames } = draw("matched");
    const g = frames.frames[0].graph;
    expect(g.nodes.every((n) => n.fate === "matched")).toBe(true);
    expect(g.nodes.find((n) => n.address === "aws_s3_bucket.data").id).toBe("id-data");
    expect(edgesOf(g)).toHaveLength(3);
    expect(liveIds({ section: { report: report({ paired: [{ address: "a.b", id: "x" }] }) } })).toEqual({ "a.b": "x" });
  });

  it("after the apply: in state, and the drill names the live ids", () => {
    const { g, frames } = draw("applied", st({ choice: "state" }));
    expect(frames.frames[0].graph.nodes.every((n) => n.fate === "done")).toBe(true);
    const d = unitDrill(g.nodes[0], null, frames.frames[0].graph.nodes[0]);
    expect(d.rows[0].items).toContainEqual({ address: "aws_s3_bucket.data", id: "id-data" });
    expect(d.resource.line).toMatch(/: in state\. Live id: id-/);
  });

  it("fits the frame round its resources, under its head", () => {
    const { frames } = draw("open");
    const f = frames.frames[0];
    expect(f.h).toBeGreaterThan(f.inner.height);
    expect(f.w).toBeGreaterThanOrEqual(f.inner.width);
  });

  // 8 folders of 12 resources each: 96 in view, above the limit.
  const eight = () => {
    const dirs = ["network", "identity", "data", "app", "messaging", "observability", "notifications", "edge"];
    return {
      roots: { roots: dirs.map((d) => root(d, { blocks: 12, pairsFile: { lines: 12 } })) },
      graph: { pairing: dirs.map((d) => section(d, report({ paired: Array.from({ length: 12 }, (_, i) => ({ address: `aws_ssm_parameter.p${i}`, id: `/${d}/${i}` })) }))) },
    };
  };

  it("8 folders: the folder graph; a folder opened shows its resources in place with a way back", () => {
    const g = coldGraph(st(), eight());
    expect(canvasView(g)).toEqual({ mode: "folders" });
    expect(canvasView(g, "app")).toEqual({ mode: "resources", units: ["app"], back: true });
    const l = framesLayout(g, ["app"], {});
    expect(l.frames).toHaveLength(1);
    expect(l.frames[0].graph.nodes).toHaveLength(12);
    expect(l.frames[0].graph.nodes[0]).toMatchObject({ fate: "matched", id: "/app/0", type: "aws_ssm_parameter" });
  });

  it("300 folders: the folder graph as before, a group never opens to resources", () => {
    const roots = [];
    const pairing = [];
    for (let d = 0; d < 10; d++)
      for (let i = 0; i < 30; i++) {
        roots.push(root(`team${d}/svc${i}`, { pairsFile: { lines: 1 } }));
        pairing.push(section(`team${d}/svc${i}`, report({ paired: [{ address: "aws_vpc.main" }] })));
      }
    const g = coldGraph(st(), { roots: { roots }, graph: { pairing } });
    expect(g.nodes).toHaveLength(10);
    expect(canvasView(g)).toEqual({ mode: "folders" });
    expect(canvasView(g, "group:team0")).toEqual({ mode: "folders" });
  });

  it("draws a resource graph without the code's graph: the unit's own addresses, no edges", () => {
    const g = coldGraph(st(), small("matched"));
    const r = resourceGraph(g.nodes[0], null);
    expect(r.nodes).toHaveLength(4);
    expect(r.edges).toEqual([]);
  });
});

describe("the resources in dependency layers", () => {
  // network's code: everything reads the VPC; the associations read a subnet and a route table.
  const refs = [
    ["aws_internet_gateway.main", "aws_vpc.main"],
    ["aws_security_group.internal", "aws_vpc.main"],
    ["aws_network_acl.private", "aws_vpc.main"],
    ["aws_network_acl.private", "module.private_subnets.aws_subnet.this"],
    ["aws_vpc_endpoint.s3", "aws_vpc.main"],
    ["aws_vpc_endpoint.s3", "module.private_subnets.aws_route_table.this"],
    ["aws_route.public_internet", "module.public_subnets.aws_route_table.this"],
    ["aws_route.public_internet", "aws_internet_gateway.main"],
    ["aws_vpc_security_group_egress_rule.internal_out", "aws_security_group.internal"],
    ["aws_vpc_security_group_ingress_rule.internal_from_vpc", "aws_security_group.internal"],
    ["aws_vpc_security_group_ingress_rule.internal_from_vpc", "aws_vpc.main"],
    ...["private", "public"].flatMap((m) => [
      [`module.${m}_subnets.aws_subnet.this`, "aws_vpc.main"],
      [`module.${m}_subnets.aws_route_table.this`, "aws_vpc.main"],
      [`module.${m}_subnets.aws_route_table_association.this`, `module.${m}_subnets.aws_subnet.this`],
      [`module.${m}_subnets.aws_route_table_association.this`, `module.${m}_subnets.aws_route_table.this`],
    ]),
  ];
  const addresses = [...new Set(refs.flat())];
  const ir = {
    nodes: addresses.map((a) => ({ id: `q/network/${a.replace(/^(module\.[^.]+)\./, "$1/")}`, kind: "x", attrs: { root: "network" } })),
    edges: refs.map(([f, t]) => ({ from: `q/network/${f.replace(/^(module\.[^.]+)\./, "$1/")}`, to: `q/network/${t.replace(/^(module\.[^.]+)\./, "$1/")}`, kind: "ref" })),
  };
  const unit = { key: "network", dir: "network", total: addresses.length, fates: Object.fromEntries(FATES.map((f) => [f.id, []])), ids: {} };
  unit.fates.matched = addresses;

  it("puts a resource that others read in a row above every one of them, the VPC at the top", () => {
    const g = resourceGraph(unit, codeOf(ir));
    expect(g.edges.length).toBe(refs.length);
    const l = layoutLayers(g, 4);
    for (const e of g.edges) expect(l.lines[e.from]).toBeLessThan(l.lines[e.to]);
    expect(l.lines["network|aws_vpc.main"]).toBe(0);
    // No row wider than the grid.
    const perLine = {};
    for (const k of Object.keys(l.lines)) perLine[l.lines[k]] = (perLine[l.lines[k]] || 0) + 1;
    expect(Math.max(...Object.values(perLine))).toBeLessThanOrEqual(4);
    expect(l.width).toBeLessThanOrEqual(4 * 272);
    // Edges of one source leave from one point.
    const starts = l.paths.filter((p) => p.from === "network|aws_vpc.main").map((p) => p.points[0].join(","));
    expect(new Set(starts).size).toBe(1);
  });

  it("draws resources with no reference as a plain grid", () => {
    const loose = { nodes: ["a.a", "b.b", "c.c", "d.d", "e.e"].map((a) => ({ key: a, row: 0 })), edges: [] };
    const l = layoutLayers(loose, 3);
    expect(Object.values(l.lines)).toEqual([0, 0, 0, 1, 1]);
    expect(l.at["a.a"].x).toBe(0);
    expect(l.paths).toEqual([]);
  });
});

describe("needs you is only the question on screen now", () => {
  const dirs = ["identity", "network", "data", "app"];
  const four = (stop) => ({
    roots: { roots: dirs.map((d) => root(d, { blocks: 2, pairsFile: { lines: 2 } })) },
    graph: { pairing: dirs.map((d) => section(d, report({ paired: [{ address: "aws_vpc.main" }], ambiguous: [{ address: "aws_subnet.a" }] }))) },
    guide: stop ? { stop } : undefined,
  });
  const holds = dirs.map((d) => ({ code: `match.${d}.aws_subnet.a`, unit: d, text: "aws_subnet.a matches 2 live ones.", choices: [], answer: `match.${d}.aws_subnet.a=<n>` }));
  const stopDoc = (face) => JSON.stringify({ status: "hold", face, holds, next: { kind: "answer", then: "behold cold-start .", line: "x" } });

  it("four folders with questions and the wizard on one: 1 needs you, 3 queued after it", () => {
    const g = coldGraph(st(), four({ at: "t", doc: stopDoc("wizard"), live: true }));
    const needs = g.nodes.filter((n) => n.fates.needs.length);
    const queued = g.nodes.filter((n) => n.fates.queued.length);
    expect(needs.map((n) => [n.key, n.word])).toEqual([["identity", "needs you"]]);
    expect(queued.map((n) => n.key).sort()).toEqual(["app", "data", "network"]);
    expect(queued.every((n) => n.word === "queued after identity")).toBe(true);
    expect(queued.every((n) => !/needs you/.test(n.counts) && /1 queued/.test(n.counts))).toBe(true);
    // The drill of a queued folder says so, with no line to paste.
    const d = unitDrill(queued[0], JSON.parse(stopDoc("wizard")));
    expect(d.exceptions).toEqual([expect.objectContaining({ fate: "queued", text: "aws_subnet.a is asked after the question in the terminal now.", line: "" })]);
    expect(FATES.find((f) => f.id === "needs").means).not.toMatch(/waits on your answer/);
  });

  it("with no terminal open, none is now: every question is queued", () => {
    const g = coldGraph(st(), four({ at: "t", doc: stopDoc("wizard"), live: false }));
    expect(g.nodes.filter((n) => n.fates.needs.length)).toEqual([]);
    expect(g.nodes.every((n) => n.word === "queued")).toBe(true);
  });

  it("the printed path lists every question at once: each is now", () => {
    const g = coldGraph(st(), four({ at: "t", doc: stopDoc("plain") }));
    expect(g.nodes.filter((n) => n.fates.needs.length)).toHaveLength(4);
  });
});
