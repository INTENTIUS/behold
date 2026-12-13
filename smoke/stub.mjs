// #199: a stub behold backend for the UI smoke — serves web/ verbatim plus
// canned JSON for every read endpoint the SPA touches, so the whole SPA boots
// and can be driven in a browser with no chant, no Docker, no estate. The
// canned graph is pinhole-shaped enough for app.js's post-passes to run:
// g[data-node-id] groups, var(--pin-*) fills, a status-bar rect per node.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
// #246: the REAL Helm mark, straight out of the pack behold registers with
// pinhole — plate and all. Everything else in this file is a hand-cut stand-in;
// this one is not, because the check it feeds is about that exact artwork.
// (`npm run smoke:ui` runs under tsx, which is what lets a .mjs reach a .ts.)
import { helmIconFor } from "../src/icon-packs.ts";
// #254: the carve lens itself, so carve mode's stub graph is the real
// conversion of the real committed report — see the carve block below.
import { carveReportToIr } from "../src/carve-lens.ts";
// #230 M3: the same reader the server uses, so the stub's carve state is the
// real shape rather than a hand-cut echo of it.
import { carveStateOf, carveStatePayload } from "../src/carve-manifest.ts";
// #914: POST /api/view is answered by the server's own decision (src/view-move.ts), so the
// smoke drives the route's real settle, refusals and event, end to end with the real SPA.
import { moveView } from "../src/view-move.ts";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "web");

// #227: a lexicon-native mark, shaped exactly as pinhole 0.3.0 emits a pack's
// `colored` glyph — a bare transform group whose children carry their own
// paint and ride no `--pin-*` token. Both authoring styles the vendored corpus
// uses are here: the Kubernetes set fills via `style`, the CNCF marks via the
// `fill` attribute. recolorNodesByCategory must classify neither, which is what
// ui-smoke.mjs asserts across a theme flip.
const coloredMark = `
    <g transform="translate(120 20) scale(0.9)">
      <path data-mark="badge" style="fill:#326ce5;fill-opacity:1;stroke:none" d="M12 1 3 6v11l9 5 9-5V6z"/>
      <path data-mark="detail" fill="#ffffff" d="M9 8h6v8H9z"/>
    </g>`;

// #246: the Helm wheel in a 22px card slot, placed the way pinhole's own
// `glyphMarkup` places a pack glyph — viewBox scaled into the slot by
// `size / max(vbW, vbH)`, then translated. The plate is the body's first child,
// so `[data-mark="helm"] > rect` is the ground and the `<path>`s are the ink.
const helm = helmIconFor("Helm::Release");
const helmSlot = 22;
const helmScale = helmSlot / Math.max(...helm.viewBox.trim().split(/[\s,]+/).slice(2).map(Number));
const helmMark = `
    <g data-mark="helm" transform="translate(116 20) scale(${helmScale})">${helm.body}</g>`;

const nodeSvg = (id, x, tone, label, mark = "") => `
  <g data-node-id="${id}" transform="translate(${x}, 80)">
    <rect x="0" y="0" width="150" height="64" rx="8" fill="var(--pin-${tone}Fill, #1c2431)" stroke="var(--pin-${tone}Stroke, #345)"/>
    <rect x="0" y="0" width="4" height="64" fill="var(--pin-${tone}Bar, #3fb950)"/>
    <text x="16" y="30" font-size="13" fill="var(--pin-text, #e6edf3)">${label}</text>
    <text x="16" y="50" font-size="10" fill="var(--pin-textMuted, #8b949e)">Component</text>${mark}
  </g>`;

// #228: an edge shaped the way pinhole's `Canvas.edge` emits one — a bezier
// between the two card centres plus a fat transparent hit-path, both in a
// `g[data-edge-*]`. It is what the layout drag re-anchors when either end moves.
const EDGE_A = [115, 112];
const EDGE_Z = [305, 112];
const EDGE_D = `M ${EDGE_A[0]} ${EDGE_A[1]} C ${EDGE_A[0]} ${EDGE_A[1]}, ${EDGE_Z[0]} ${EDGE_Z[1]}, ${EDGE_Z[0]} ${EDGE_Z[1]}`;

// #267: and the chip pinhole paints on a LABELLED edge — reproduced to the
// digit from `Canvas.edgeLabel`, pinhole 0.3.5 shape (pinhole#110): the chip
// group carries its edge's own `data-edge-from`/`data-edge-to`/`data-edge-via`
// and holds no path, which is exactly how behold's attribute-based pairing
// finds it. Its rect is centred on the edge's midpoint, which is what the
// smoke measures.
export const EDGE_VIA = "project";
const LX = (EDGE_A[0] + EDGE_Z[0]) / 2;
const LY = (EDGE_A[1] + EDGE_Z[1]) / 2;
const LW = EDGE_VIA.length * 5.7 + 14;
const edgeLabel = `<g data-edge-from="api" data-edge-to="worker" data-edge-via="${EDGE_VIA}"><rect x="${(LX - LW / 2).toFixed(1)}" y="${LY - 9}" width="${LW.toFixed(1)}" height="18" rx="9" fill="var(--pin-bg0, #0d1117)" stroke="var(--pin-neutralStroke, #345)" stroke-width="1"/><text x="${LX.toFixed(1)}" y="${LY + 3.5}" text-anchor="middle" fill="var(--pin-textMuted, #8b949e)" font-size="10.5">${EDGE_VIA}</text></g>`;

// The containment box. Deliberately roomier than the cards need (#267): the
// clamp only earns its keep if the smoke can drag INTO a wall on purpose, and
// every drag that isn't about the wall has to stay clear of one.
//
// #250: shaped the way pinhole 0.3.3 emits an ARCHITECTURE group box — a
// `data-group-id` carrying the container key, and a title `<text>` that is
// NOT that key (`layoutArchitecture` titles a box `<id>  ·  <kind>`). The two
// disagreeing on purpose is the assertion: a delta stored under `box:wave-1`
// proves the key came off the attribute, and not off the title text the old
// structural matcher had to read.
export const BOX = { x: 20, y: 40, w: 580, h: 220 };
export const BOX_ID = "wave-1";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 300" width="620" height="300">
  <style>:root{--pin-bg0:#0d1117;--pin-text:#e6edf3}</style>
  <rect x="0" y="0" width="620" height="300" fill="var(--pin-bg0, #0d1117)"/>
  <rect data-group-id="${BOX_ID}" x="${BOX.x}" y="${BOX.y}" width="${BOX.w}" height="${BOX.h}" rx="10" fill="none" stroke="var(--pin-edge, #444)"/>
  <text x="30" y="30" font-size="12" fill="var(--pin-textMuted, #999)">${BOX_ID}  ·  Wave</text>
  <g data-edge-from="api" data-edge-to="worker" data-edge-via="${EDGE_VIA}"><path class="pin-edge-line" d="${EDGE_D}" fill="none" stroke="var(--pin-edge, #444)" stroke-width="1.4"/><path d="${EDGE_D}" fill="none" stroke="transparent" stroke-width="14" pointer-events="stroke"/></g>
  ${edgeLabel}
  ${nodeSvg("api", 40, "good", "api", coloredMark)}
  ${nodeSvg("worker", 230, "accent", "worker", helmMark)}
  ${nodeSvg("frontend", 420, "neutral", "frontend")}
</svg>`;

// #259: `api` carries a DECLARED object attribute, so the inspect pane's
// "declared" section has a real nested value to render as a tree (it used to be
// one flat JSON.stringify line). Present in the source graph and the overlay
// alike, so the check doesn't depend on which lens the smoke is on.
const declaredSpec = {
  image: "ghcr.io/acme/api:1.4.2",
  ports: [80, 443],
  resources: { limits: { cpu: "500m", memory: "512Mi" } },
};

const ir = {
  nodes: [
    { id: "api", kind: "Component", lexicon: "aws", attrs: { _status: "good", spec: declaredSpec } },
    { id: "worker", kind: "Component", lexicon: "aws", attrs: { _status: "accent" } },
    { id: "frontend", kind: "Component", lexicon: "aws", attrs: { _status: "neutral" } },
  ],
  edges: [{ from: "api", to: "worker" }],
};

// #259: the observed/drift payload the inspect pane renders for `api` — the
// shape `/api/diff` really returns, with the three things the JSON view exists
// for: a subtree deep enough to start collapsed (`spec.template.metadata`), a
// string long enough to truncate, and a drift pair whose sides are objects
// rather than scalars. `smoke/ui-smoke.mjs` asserts against these exact values.
const DEEP_LABELS = { app: "api", tier: "web", "app.kubernetes.io/managed-by": "chant" };
const LONG_STRING = "kubectl.kubernetes.io/last-applied-configuration=" + "x".repeat(400);
const observedSpec = {
  replicas: 3,
  lastApplied: LONG_STRING,
  template: { metadata: { labels: DEEP_LABELS, annotations: { "chant.dev/owner": "estate" } } },
};
const diffNodes = {
  api: {
    observed: {
      type: "k8s::Deployment",
      status: "Running",
      physicalId: "deploy/api",
      attributes: { spec: observedSpec, endpoints: ["10.0.0.4:8080", "10.0.0.5:8080"] },
    },
    health: "healthy",
    diff: {
      category: "drifted",
      changes: [
        { path: "spec.replicas", oldValue: 3, newValue: 5 },
        { path: "spec.resources", oldValue: { cpu: "500m" }, newValue: { cpu: "1", memory: "1Gi" } },
      ],
    },
    fieldDrift: {
      drifted: [{ path: "spec.replicas", kind: "changed", owner: "hpa-controller", declared: 3, live: 5 }],
      accepted: [],
    },
  },
};

// #229: the live overlay reports `worker` as deployed — same node ids, one
// changed `_status`. That's exactly the input the render-diff pulse keys on, so
// picking an env in the smoke drives the motion signature end to end.
const irFor = (env) =>
  env ? { ...ir, nodes: ir.nodes.map((n) => (n.id === "worker" ? { ...n, attrs: { ...n.attrs, _status: "good" } } : n)) } : ir;

// #234 joins 3 + 1: the operating loop's state, exactly as src/operator.ts
// builds it. Every value traces to chant's own operator tests via the committed
// fixture (src/__fixtures__/operator-status/chant-test-values.status.json) — the
// tick's log line verbatim, its instant, the gated outcome naming
// `fountain-apply`/`rollout-gate`. A fresh object per call so the re-poll after
// an approve can hand back a version with the gate resolved.
const operatorState = (gated = true) => ({
  declared: [{ name: "staging-converge", env: "staging", dial: "apply" }],
  strip: {
    rows: [
      {
        op: "staging-converge",
        env: "staging",
        log: "converge(staging): drifted=1 remediated=0 reported=0 skipped-budget=0 skipped-flap=0 gated=1 unobserved=0 adopted=0",
        at: "2026-01-01T00:00:00.000Z",
        lease: "held",
        leaseHolder: "op-a",
        leaseExpiresAt: "2099-01-01T00:00:00.000Z",
        pendingGates: gated ? 1 : 0,
      },
    ],
    pendingGates: gated ? 1 : 0,
  },
  gates: gated
    ? [
        {
          loop: "converge",
          rule: "drift-apply",
          op: "fountain-apply",
          gate: "rollout-gate",
          convergeOp: "staging-converge",
          env: "staging",
          since: "2026-01-01T00:00:00.000Z",
          semantics:
            "Approving records a fact in the gate ledger; it does not unblock the dispatch. The next tick reads it.",
          approve: {
            method: "POST",
            path: "/api/operator/approve/fountain-apply/rollout-gate",
            command: "chant approve fountain-apply rollout-gate",
          },
          // chant#2028: where approval happens, as the gated tick recorded it.
          // chant's own #2043 test uses this address.
          url: "https://github.com/INTENTIUS/chant/pull/2028",
        },
      ]
    : [],
  note: null,
  code: null,
  readAt: "2026-01-01T00:02:00.000Z",
});

// #234, chant#2029: the converge timeline `/api/operator/log` answers with —
// src/operator.ts's OperatorHistory, from the same committed fixture the unit
// tests read (src/__fixtures__/operator-status/timeline.log.json, itself chant's
// own `operator log` test values). A bounded window, stated: the smoke has to be
// able to see that behold asked for the newest n rather than the whole ledger.
const operatorHistory = () => ({
  entries: [
    {
      kind: "tick",
      at: "2026-01-01T00:00:00.000Z",
      op: "staging-converge",
      env: "staging",
      id: "t1",
      log: "converge(staging): drifted=0",
      gated: [{ rule: "drift-apply", op: "fountain-apply", gate: "rollout-gate", url: "https://pr.example/1" }],
    },
    {
      kind: "gate-resolution",
      at: "2026-01-02T00:00:00.000Z",
      op: "fountain-apply",
      gate: "rollout-gate",
      resolvedBy: "alex",
      note: null,
      url: "https://pr.example/1",
    },
    {
      kind: "tick",
      at: "2026-01-03T00:00:00.000Z",
      op: "staging-converge",
      env: "staging",
      id: "t2",
      log: "converge(staging): drifted=0",
      gated: [],
    },
  ],
  malformed: { converge: 0, gates: 0 },
  window: { limit: 50, since: null },
  more: false,
  readAt: "2026-01-04T00:00:00.000Z",
});

// #421: a diagnosis plus #420's read ledger. The numbers are the ones from
// #367's own report — an 11-member estate, the slowest member at 147s — so the
// smoke run renders the line a real slow estate would produce.
export const DOCTOR = {
  behold: "0.18.0",
  dir: "/estates/stub-estate",
  kind: "project",
  ok: true,
  checks: [{ name: "project", status: "pass", detail: "a chant project" }],
  reads: {
    runs: 3,
    shared: 1,
    refused: 0,
    source: { runs: 1, queuedMs: 2, runningMs: 900 },
    live: { runs: 2, queuedMs: 40, runningMs: 150_000 },
    byOutcome: { completed: 3, failed: 0, cancelled: 0, deadline: 0 },
    recent: [
      { dir: ".", what: "graph", live: false, queuedMs: 2, runningMs: 900, outcome: "completed" },
      { dir: "team-a", what: "graph --live", live: true, queuedMs: 40, runningMs: 147_000, outcome: "completed" },
    ],
  },
  cache: { hits: 4, misses: 2, entries: 2 },
};

const JSON_ROUTES = {
  "/api/project": {
    projectDir: "/estates/stub-estate",
    recents: ["/estates/older-estate"],
    environments: ["local", "prod"],
    k8sContexts: { local: "stub-cluster" },
    lexicons: ["aws", "k8s"],
    currentEnv: "local",
    tiers: ["dev", "prod"],
    targets: [{ endpoint: "http://localhost:4566" }],
    tier: "dev",
    target: "http://localhost:4566",
    // #393 item 2: the runtime stop exists here — this estate declares `k8s`,
    // whose live read is the only one with an owner-reference chain to descend.
    // `nonChant` below is the estate that does not, and must not be offered it.
    runtimeCapable: true,
    memberKinds: ["chant"],
    // #284: the ops zoom stop only exists once the estate has emitted Ops. The
    // count is what opens it — and it is also what the operator strip (#234)
    // needs on screen, since the strip lives on that lens.
    ops: 2,
  },
  "/api/substrates": {
    substrates: [
      { name: "docker", label: "Docker", status: "up", detail: "Docker daemon running" },
      { name: "floci", label: "Floci", status: "up", detail: "emulator @ localhost:4566" },
      { name: "k3d", label: "k3d", status: "on-demand", detail: "cluster not created yet", bringUp: { cmd: "k3d", args: ["cluster", "create", "demo"] } },
      { name: "github", label: "GitHub Actions", status: "unknown", detail: "gh CLI available" },
    ],
  },
  // #268: the demo catalog the switcher renders — one runnable entry, one
  // blocked by a missing prerequisite (which must render disabled with its
  // reason, not vanish), and one that clones from the network (which must say
  // so on the button before it is clicked).
  "/api/demos": {
    demos: [
      { name: "argo-estate", description: "Declared-only Argo CD estate.", requires: [], source: "bundled", fetches: false, target: "/tmp/behold-demos/argo-estate", loaded: false, satisfiable: true },
      { name: "k8s", description: "nginx on a throwaway k3d cluster.", requires: ["docker", "k3d"], source: "bundled", fetches: false, target: "/tmp/behold-demos/k8s", loaded: false, satisfiable: false, reason: "needs k3d on PATH" },
      { name: "fountain", description: "The mature estate, cloned.", requires: [], source: "git", repo: "https://github.com/INTENTIUS/fountain-ops", fetches: true, target: "/tmp/behold-demos/fountain", loaded: false, satisfiable: true },
    ],
  },
  // #284 item 2: a run playhead the SPA hydrates on load. `status: "idle"` with
  // an Op named is the real "behold restarted while a gate was still pending"
  // case — the gate query answered, no per-step records were streamed to THIS
  // session — so the smoke drives the pending card without needing a live
  // Temporal run. The two steps are the shape src/run-events.ts folds chant's
  // run events into (#679).
  "/api/ops": {
    ops: [],
    adoptLexicons: [],
    autoSync: "off",
    runState: {
      op: "prod-promote",
      mode: "local",
      status: "idle",
      steps: [
        { component: null, phase: "Plan", step: "lifecycleDiff", state: "ok", durationMs: 1400 },
        { component: null, phase: "Build", step: "chantBuild", state: "ok", durationMs: 900 },
      ],
      gate: { signalName: "approve-promote", description: "Approve the prod promotion", since: "2026-08-29T18:00:12.000Z" },
      gateNote: null,
      point: null,
      startedAt: null,
      endedAt: null,
      lost: null,
      source: "events",
      sourceNote: null,
      runId: null,
      runtime: null,
      following: false,
    },
  },
  "/api/ci": { jobs: [], forge: "github" },
  "/api/resources": { byComponent: {} },
  // #284 / chant#1665: two pending changes in `worker`, one of which replaces
  // the resource — so the smoke can assert the badge and the row say WHICH,
  // not just how many.
  "/api/reconcile": {
    total: 2,
    byComponent: { worker: 2 },
    uncorrelated: 0,
    disruption: { "in-place": 1, rolling: 0, replace: 1, destroy: 0, unknown: 0 },
    disruptionByComponent: { worker: "replace" },
  },
  "/api/diff": { env: "local", nodes: diffNodes },
};

// What the smoke expects to find inside the rendered trees / copied payloads.
export const JSON_FIXTURE = { declaredSpec, observedSpec, deepLabels: DEEP_LABELS, longString: LONG_STRING };

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };

// ---------------------------------------------------------------------------
// #254: carve mode, for the walkthrough half of the smoke.
//
// The report is the REAL committed one (example-carve/carve-report.json) run
// through the REAL lens (src/carve-lens.ts) — so the smoke drives the same IR a
// `behold demo carve` serves, bands and all, rather than a hand-cut stand-in.
// The two POST steps answer canned results shaped exactly like
// src/carve-actions.ts's, which is what makes the six-step walk deterministic:
// no chant, no @cdktf/hcl2json, no npm install in CI.
// ---------------------------------------------------------------------------
const CARVE_REPORT = JSON.parse(readFileSync(join(WEB, "..", "example-carve", "carve-report.json"), "utf8"));
const carveIr = carveReportToIr(CARVE_REPORT);
const carveSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 ${80 + carveIr.nodes.length * 70}" width="900" height="${80 + carveIr.nodes.length * 70}">
  <rect x="0" y="0" width="900" height="${80 + carveIr.nodes.length * 70}" fill="var(--pin-bg0, #0d1117)"/>
  ${carveIr.nodes
    .map((n, i) => {
      const tone = { good: "good", warn: "warn", neutral: "neutral" }[n.attrs._status] || "neutral";
      return `<g data-node-id="${n.id}" transform="translate(40, ${40 + i * 70})">
    <rect x="0" y="0" width="360" height="56" rx="8" fill="var(--pin-${tone}Fill, #1c2431)" stroke="var(--pin-${tone}Stroke, #345)"/>
    <rect x="0" y="0" width="4" height="56" fill="var(--pin-${tone}Bar, #3fb950)"/>
    <text x="16" y="24" font-size="13" fill="var(--pin-text, #e6edf3)">${n.id}</text>
    <text x="16" y="44" font-size="10" fill="var(--pin-textMuted, #8b949e)">score: ${n.attrs.score} · ${n.attrs.carve}</text>
  </g>`;
    })
    .join("\n  ")}
</svg>`;

const CARVE_DEMO = {
  root: "/demos/carve",
  from: "/demos/carve/tf-root",
  state: "/demos/carve/tf-root/terraform.tfstate",
  project: "/demos/carve/app",
  out: "/demos/carve/app/carveout",
  outLabel: "app/carveout",
  fromLabel: "tf-root",
  runnable: true,
  buildCaveat: "The gate shown is `chant lint`, not `chant build` — `build` fails only WAW042 now, real drift the Terraform never declared (chant#1637).",
};

/** What POST /api/carve/emit answers — src/carve-actions.ts's CarveEmitResult. */
export const CARVE_EMIT = {
  ok: true,
  select: "aws_s3_bucket.assets",
  command:
    "chant carve emit --from tf-root --state tf-root/terraform.tfstate --select aws_s3_bucket.assets --output app/carveout",
  output: "Carved aws_s3_bucket.assets (peelability 84) — observe position, reversible.\n  Emitted: app/carveout/src/assets.ts",
  artifacts: [
    {
      path: "app/carveout/src/assets.ts",
      kind: "ts",
      bytes: 142,
      truncated: false,
      text: 'import { Bucket } from "@intentius/chant-lexicon-aws";\n\nexport const assets = new Bucket({\n  BucketName: "acme-platform-assets-prod",\n});\n',
    },
  ],
  boundary: {
    target: "aws_s3_bucket.assets",
    inbound: [
      { direction: "inbound", survivor: "aws_lambda_function.api", carved: "aws_s3_bucket.assets", attrs: ["bucket"], bridge: "tf-data-source" },
    ],
    outbound: [],
  },
  lint: { ok: true, code: 0, command: "chant lint carveout/src", output: "  5:1  warning  never referenced  COR004\n\n⚠ 3 warnings" },
  buildCaveat: CARVE_DEMO.buildCaveat,
};

/** What POST /api/carve/bridge answers — CarveBridgeResult. */
export const CARVE_BRIDGE = {
  ok: true,
  select: "aws_s3_bucket.assets",
  command: "chant carve bridge --from tf-root --select aws_s3_bucket.assets --output app/carveout",
  output: "Wrote proposals to app/carveout/ — review, then apply. Nothing in your Terraform changed.",
  runbook: {
    path: "app/carveout/aws_s3_bucket-assets-runbook.md",
    kind: "md",
    bytes: 210,
    truncated: false,
    text:
      "# Carve-out: aws_s3_bucket.assets → chant\n\n" +
      "## 2. Stop Terraform managing the resource (does NOT destroy it)\n" +
      "    terraform state rm aws_s3_bucket.assets\n\n" +
      "## 3. Confirm no destroy, then patch the survivors\n" +
      "    terraform plan   # expect 0 to destroy\n" +
      "    terraform apply\n",
  },
  proposals: [
    {
      path: "app/carveout/aws_s3_bucket-assets-datasources.tf",
      kind: "tf",
      bytes: 64,
      truncated: false,
      text: 'data "aws_s3_bucket" "assets" {\n  bucket = "acme-platform-assets-prod"\n}\n',
    },
  ],
};

/**
 * Start the stub on `port`; resolves to the http.Server (close() to stop).
 *
 * `{ carve: true }` serves the #254 walkthrough instead of the project estate:
 * the carve graph, `/api/carve`, and the two POST steps. `server.carvePosts`
 * records what the page sent, so the smoke can assert the wire contract
 * (a JSON body carrying the picked address) and not just the pixels.
 */
/**
 * #393 — a served estate whose members are NOT chant projects (a choudoufu
 * estate, a bare Terraform directory). Three things about it differ from every
 * other project the SPA has seen, and all three were audit findings:
 *
 *  - it has no components to project, so the boot zoom must be `resources`
 *    rather than a first screen that apologises;
 *  - it declares an env (`live`) but no substrate with an owner chain, so the
 *    `runtime` stop must not be offered even though an env is picked;
 *  - its note is a paragraph, so the strip gets `noteShort` and the long form
 *    stays on the tooltip and the Model tab.
 *
 * The note is water park's own, verbatim from `/api/graph` over
 * `../waterpark/access`.
 */
const NON_CHANT_NOTE =
  "5 roots — baseline, prod, github, identity, waterpark-runner; skipped backends (no resource, data or module block — nothing to draw), " +
  "modules/persona (called as a module, never applied on its own); showing the estate — 108 variables, 53 outputs, 14 terraform blocks, " +
  "10 locals blocks, 4 providers not drawn (outputs and variables appear at detail 3 — ⌘K → attributes)";
const NON_CHANT_NOTE_SHORT = "5 roots · 2 skipped · 189 blocks not drawn";
/** #396 item 7a, verbatim from `/api/graph?components=1` over a served estate
 * of one member (`estateLensNote`, src/server.ts). */
export const NON_CHANT_COMPONENTS_NOTE = "the components lens doesn't apply to this estate yet — showing its entity graph";
const NON_CHANT_PROJECT = {
  projectDir: "/estates/waterpark/access",
  recents: [],
  environments: ["live"],
  lexicons: [],
  currentEnv: "live",
  targets: [],
  memberKinds: ["terraform"],
};

/**
 * #393 items 8 and 10 — an estate whose members are choudoufu, which is where
 * the legend's words and the UNOWNED inspect's first row have to be right.
 *
 * Three cards, one per state a reader has to be able to name: bound (and bound
 * by DERIVED identity, so no marker is on the object yet), unowned with the two
 * tags that adopt it, and one the tool did not answer for. The meta carries the
 * `vocabulary` the real server derives from the member kinds
 * (src/status-vocabulary.ts) — the SPA renders the legend, the statusbar counts
 * and the inspect status row from it, and this is what proves it reaches all
 * three.
 */
export const CHOUDOUFU_ADOPT = "tofu-estate=terralith-4 tofu-address=aws_cloudwatch_log_group.extra";
const CHOUDOUFU_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 300" width="620" height="300">
  <style>:root{--pin-bg0:#0d1117;--pin-text:#e6edf3}</style>
  <rect x="0" y="0" width="620" height="300" fill="var(--pin-bg0, #0d1117)"/>
  <rect data-group-id="terralith-4" x="20" y="40" width="580" height="220" rx="10" fill="none" stroke="var(--pin-edge, #444)"/>
  <text x="30" y="30" font-size="12" fill="var(--pin-textMuted, #999)">terralith-4</text>
  ${nodeSvg("terralith-4/aws_ecs_cluster.main", 40, "good", "aws_ecs_cluster.main")}
  ${nodeSvg("terralith-4/aws_cloudwatch_log_group.extra", 230, "warn", "aws_cloudwatch_log_group.extra")}
  ${nodeSvg("terralith-4/aws_iam_role.quiet", 420, "neutral", "aws_iam_role.quiet")}
</svg>`;
const CHOUDOUFU_IR = {
  nodes: [
    {
      id: "terralith-4/aws_ecs_cluster.main",
      kind: "aws_ecs_cluster",
      lexicon: "choudoufu",
      // #396 item 5: `paintChoudoufu` writes chant's `owned` / `foreign` into
      // the IR node's `ownership` field (chant's own contract for it,
      // src/choudoufu-live.ts) — so the pane's LIVE section is where a
      // choudoufu card said `foreign` under a status of `unowned`. Served here
      // exactly as the server serves it, because the fix is in the render.
      physicalId: "terralith-4-main",
      ownership: "owned",
      attrs: { estate: "terralith-4", bound: "by derived identity (the name the configuration states) — no marker on the object yet", _status: "good" },
    },
    {
      id: "terralith-4/aws_cloudwatch_log_group.extra",
      kind: "aws_cloudwatch_log_group",
      lexicon: "choudoufu",
      physicalId: "/terralith-4/extra",
      ownership: "foreign",
      attrs: {
        estate: "terralith-4",
        adopt: CHOUDOUFU_ADOPT,
        omission: "UNOWNED",
        detail: "a live object stands at this identity and carries no marker of ours; adopt it by writing the two tags, or let the plan create a second one",
        _status: "warn",
      },
    },
    { id: "terralith-4/aws_iam_role.quiet", kind: "aws_iam_role", lexicon: "choudoufu", attrs: { estate: "terralith-4", _status: "neutral", _unobserved: "not mentioned by live-plan or live-ls" } },
  ],
  edges: [],
};
const CHOUDOUFU_VOCABULARY = { of: "choudoufu", labels: { good: "bound", warn: "unowned", accent: "pending", neutral: "not observed", runtime: "runtime child" } };
// #404: the attribute drift a plan would revert, on the BOUND card — the case
// the ownership half cannot see, because both markers are intact on either
// side of the change. Served only for `?plan=1`, so the stub reproduces the
// opt-in: an ordinary overlay read gets `{read: false}` and no mark at all.
const CHOUDOUFU_PLAN_DRIFT = { actions: ["update"], attributes: ["tags"] };
const CHOUDOUFU_PLAN_CHANGES = [
  { path: "tags", oldValue: { drifted: "out-of-band", "tofu-estate": "terralith-4" }, newValue: { "tofu-estate": "terralith-4" } },
  { path: "image_tag_mutability", oldValue: "IMMUTABLE", newValue: "MUTABLE" },
];
const CHOUDOUFU_PROJECT = {
  projectDir: "/estates/terralith-4",
  recents: [],
  environments: ["live"],
  lexicons: [],
  currentEnv: "live",
  targets: [],
  memberKinds: ["choudoufu"],
};

// #471: the why estate. The answers are /api/workspace/why's shape, written
// from what chant 0.102.0 printed for the conformance fixture (a decided and a
// proposed decision constraining the member, one agent run, one commit).
export const WHY_DELAY_MS = 1500;
const WHY_WORKSPACE = { name: "terralith", members: [{ name: "terralith-4", dir: "terralith-4", kind: "choudoufu" }], hud: true };
export const WHY_PROPOSED = "fix-002";
export const WHY_HUD = "http://hud.test/decisions#fix-002";
function whyAnswer(q) {
  const node = q.get("node");
  const commit = { sha: "6b3865dd9936437b58ca8bf84db0ec5264d85f7b", subject: "the reader conformance workspace", date: "2026-10-07T23:45:37-06:00", author: "chant", pullRequest: null, run: "conformance-run" };
  return {
    workspace: true,
    member: "terralith-4",
    ms: WHY_DELAY_MS,
    hud: true,
    region: node ? "region:terralith-4/main.tf" : "region:terralith-4",
    path: node ? "terralith-4/main.tf" : "terralith-4",
    type: node ? "file" : "dir",
    chant: "0.102.0",
    answered: true,
    explained: true,
    decisions: [
      { id: "fix-001", title: "How the app is deployed", state: "decided", relevance: "member", current: true, closed: false, lines: 0, decidedBy: "lex00", decidedOn: "2026-09-24", review: null },
      { id: WHY_PROPOSED, title: "Where kept records wait", state: "proposed", relevance: "member", current: true, closed: false, lines: 0, decidedBy: null, decidedOn: null, review: WHY_HUD },
    ],
    runs: [{ id: "conformance-run", lines: node ? 4 : 0, commits: [commit.sha], unit: null, by: "conformance", harness: "conformance", model: "none", outcome: "done", startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:01:00Z", decisions: [] }],
    commits: [commit],
    commitsTotal: 1,
    uncommittedLines: 0,
    gaps: [],
  };
}

// #393 item 4 (⌘K takes an address): an estate at the scale that made the audit
// ask for it — composed ids (`<member>/<address>`), one card per team, on a
// canvas far wider than the pane. The last card sits in the far corner of an
// 8000 x 3000 viewBox, so a palette pick that only SELECTED it would leave it a
// pixel at the edge of the fit: the assertion is that the viewBox moves.
//
// Addresses are the terralith's own shape, and there are two members declaring
// the same address on purpose — `aws_iam_role.shared` — because that pair is
// the reason a node row needs a second line at all.
export const PAL_MEMBER = "terralith-4";
export const PAL_FAR = { id: `${PAL_MEMBER}/aws_iam_role.team_0007_role`, x: 7200, y: 2600 };
const palCards = [
  ...Array.from({ length: 8 }, (_, i) => ({
    id: `${PAL_MEMBER}/aws_iam_role.team_000${i}_role`,
    kind: "aws_iam_role",
    x: i === 7 ? PAL_FAR.x : 120 + i * 420,
    y: i === 7 ? PAL_FAR.y : 900,
  })),
  { id: `${PAL_MEMBER}/aws_iam_role.shared`, kind: "aws_iam_role", x: 120, y: 1500 },
  { id: "cohort-iam-ecr/aws_iam_role.shared", kind: "aws_iam_role", x: 620, y: 1500 },
];
const palCardSvg = (c) => `
  <g data-node-id="${c.id}">
    <rect x="${c.x}" y="${c.y}" width="312" height="84" rx="12" fill="var(--pin-goodFill, #1c2431)" stroke="var(--pin-goodStroke, #345)"/>
    <text x="${c.x + 16}" y="${c.y + 30}" font-size="13" fill="var(--pin-text, #e6edf3)">${c.id}</text>
    <text x="${c.x + 16}" y="${c.y + 50}" font-size="10" fill="var(--pin-textMuted, #8b949e)">${c.kind}</text>
  </g>`;
// #396 item 7b: the box's title and its count badge, drawn where pinhole draws
// them (`groupBox`, @intentius/pinhole) — `x + 18` / the right gutter, both on
// the `y + 23` title row, at a flat 12 and 11 SVG units. On a box 7500 units
// wide that is the whole of the finding: the two labels that say which member
// 301 cards belong to and how many of them are bound render at about 7px at
// fit. They are here so the smoke can measure them on screen.
export const NON_CHANT_BOX = { id: PAL_MEMBER, x: 60, y: 820, w: 7500, h: 1900 };
export const NON_CHANT_BADGE = "301 resources · all bound";
const NON_CHANT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8000 3000" width="8000" height="3000">
  <rect x="0" y="0" width="8000" height="3000" fill="var(--pin-bg0, #0d1117)"/>
  <rect data-group-id="${NON_CHANT_BOX.id}" x="${NON_CHANT_BOX.x}" y="${NON_CHANT_BOX.y}" width="${NON_CHANT_BOX.w}" height="${NON_CHANT_BOX.h}" rx="10" fill="none" stroke="var(--pin-edge, #444)"/>
  <text x="${NON_CHANT_BOX.x + 18}" y="${NON_CHANT_BOX.y + 23}" fill="var(--pin-textMuted, #8b949e)" font-size="12" font-weight="700" letter-spacing=".5">${PAL_MEMBER}</text>
  <text x="${NON_CHANT_BOX.x + NON_CHANT_BOX.w - 16}" y="${NON_CHANT_BOX.y + 23}" text-anchor="end" fill="var(--pin-textMuted, #8b949e)" font-size="11" font-weight="600">${NON_CHANT_BADGE}</text>
${palCards.map(palCardSvg).join("\n")}
</svg>`;
const NON_CHANT_IR = {
  nodes: palCards.map((c) => ({ id: c.id, kind: c.kind, lexicon: "choudoufu", attrs: { _status: "good", rung: "tag-governable", estate: "behold-terralith-4" } })),
  edges: [],
};

// ---------------------------------------------------------------------------
// #399 M2 / #401 M4 of #397: an estate carrying the behaviour block.
//
// Two boxes, five cards, four of them priced and one deliberately not — the
// unpriced card is the whole of #399's own acceptance test ("a node with no
// behaviour block draws in a neutral colour … never a zero that could be
// misread as free or empty"), and it has to be a card the smoke can point at.
// Field names are #398's, exactly, and the figures are the ones the checks in
// ui-smoke.mjs assert to the digit:
//
//   monolith/api   0.0416/h   headroom min 0.41
//   monolith/db    0.2000/h   headroom min 0.10   (the estate's tightest)
//   monolith/quiet  — no block at all —
//   team-a/queue   0.0100/h   headroom min 0.95   (latency only: a missing
//                                                  axis is ABSENT, not 0)
//   team-a/edge    0.5000/h   headroom min 0.55
//
// `meta.behaviour` is what src/behaviour.ts's `attachBehaviour` really emits
// for that set: the sum, the same per box, and one diagnostic. Three variants
// — priced, refused, absent — because #401's refusal and M1's absence are two
// different states with two different UIs and both have to be drivable.
// ---------------------------------------------------------------------------
const BEH_PROV = { engine: "acme-sim", version: "1.4.2", tolerance: "±15%", basis: "modeled" };
export const BEH_BADGE = "acme-sim 1.4.2 · ±15% · modeled";
export const BEH_AT = { traffic: "100 rps, p50" };
const behBlock = (perHour, headroom) => ({
  at: BEH_AT,
  cost: { perHour, currency: "USD" },
  headroom,
  errorRate: 0.001,
  resilience: { failure: "one zone lost", verdict: "survives", note: "two of three zones carry the load" },
  rightSize: { suggestion: "t3.small", reason: "cpu never clears 40% at this level" },
  provenance: BEH_PROV,
});
export const BEH_CARDS = [
  { id: "monolith/api", box: "monolith", kind: "aws_ecs_service", status: "good", block: behBlock(0.0416, { cpu: 0.62, latency: 0.41 }) },
  { id: "monolith/db", box: "monolith", kind: "aws_rds_instance", status: "good", block: behBlock(0.2, { cpu: 0.1, latency: 0.8 }) },
  { id: "monolith/quiet", box: "monolith", kind: "aws_iam_role", status: "neutral", block: null },
  { id: "team-a/queue", box: "team-a", kind: "aws_sqs_queue", status: "good", block: behBlock(0.01, { latency: 0.95 }) },
  { id: "team-a/edge", box: "team-a", kind: "aws_cloudfront_distribution", status: "warn", block: behBlock(0.5, { cpu: 0.55, latency: 0.6 }) },
];
export const BEH_REFUSAL = {
  reason: "the behavioural engine acme-sim is configured for this lexicon but did not answer.",
  remedy: "Set CHANT_BEHAVIOUR_ENGINE_URL, or unset CHANT_BEHAVIOUR_ENGINE to render drift alone.",
};
export const BEH_ABSENT =
  "no behaviour block: no node carries attrs._behaviour (what `chant graph --live --overlay` would paint from the lexicon's engine), and no report document at monolith/behaviour.live.json, team-a/behaviour.live.json";
export const BEH_DIAGNOSTIC = "dropped the behaviour block on monolith/legacy: cost.perHour is not a finite number";
const BEH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 320" width="1100" height="320">
  <style>:root{--pin-bg0:#0d1117;--pin-text:#e6edf3}</style>
  <rect x="0" y="0" width="1100" height="320" fill="var(--pin-bg0, #0d1117)"/>
  <rect data-group-id="monolith" x="20" y="40" width="600" height="220" rx="10" fill="none" stroke="var(--pin-edge, #444)"/>
  <text x="30" y="30" font-size="12" fill="var(--pin-textMuted, #999)">monolith</text>
  <rect data-group-id="team-a" x="640" y="40" width="430" height="220" rx="10" fill="none" stroke="var(--pin-edge, #444)"/>
  <text x="650" y="30" font-size="12" fill="var(--pin-textMuted, #999)">team-a</text>
${BEH_CARDS.map((c, i) => nodeSvg(c.id, i < 3 ? 40 + i * 190 : 100 + i * 190, c.status, c.id.split("/")[1])).join("")}
</svg>`;
const BEH_VOCABULARY = { of: "choudoufu", labels: { good: "bound", warn: "unowned", accent: "pending", neutral: "not observed", runtime: "runtime child" } };
const BEH_PROJECT = {
  projectDir: "/estates/behaviour-estate",
  projectDirs: ["/estates/behaviour-estate/monolith", "/estates/behaviour-estate/team-a"],
  recents: [],
  environments: ["live"],
  lexicons: [],
  currentEnv: "live",
  targets: [],
  memberKinds: ["choudoufu", "choudoufu"],
};
/** The overlay meta for one of the three behaviour states. Exported so the
 * smoke asserts against the same numbers the stub serves rather than a second
 * copy of them that can drift. */
export function behaviourMeta(variant) {
  if (variant === "refused") return { refusal: BEH_REFUSAL };
  if (variant === "absent") return { absent: BEH_ABSENT };
  return {
    engine: BEH_PROV.engine,
    version: BEH_PROV.version,
    at: BEH_AT,
    sum: { perHour: 0.7516, currency: "USD", priced: 4, unpriced: 1 },
    boxes: {
      monolith: { perHour: 0.2416, currency: "USD", priced: 2, unpriced: 1 },
      "team-a": { perHour: 0.51, currency: "USD", priced: 2, unpriced: 0 },
    },
    diagnostics: [BEH_DIAGNOSTIC],
  };
}
function behaviourIr(variant) {
  return {
    nodes: BEH_CARDS.map((c) => ({
      id: c.id,
      kind: c.kind,
      lexicon: "choudoufu",
      attrs: {
        _status: c.status,
        estate: c.box,
        // A refusal emits no entity block at all and strips any that arrived
        // (src/behaviour.ts); an absence never had one. Either way the node the
        // SPA sees carries nothing, which is what makes the modes undrawable.
        ...(c.block && variant === "priced" ? { _behaviour: c.block } : {}),
      },
    })),
    edges: [],
    groups: { byStack: { monolith: BEH_CARDS.filter((c) => c.box === "monolith").map((c) => c.id), "team-a": BEH_CARDS.filter((c) => c.box === "team-a").map((c) => c.id) } },
  };
}

/**
 * The warm-cache race (#422's progressive overlay): with the overlay cache
 * warm, the server's live pass settles before its answer reaches the page, so
 * the `member` frame is on the stream BEFORE the pending picture is drawn. The
 * `warmFrames` stub answers in exactly that order.
 */
export const WARM_FRAME = {
  member: "terralith-4",
  statuses: { "terralith-4/aws_ecs_cluster.main": "good", "terralith-4/aws_cloudwatch_log_group.extra": "warn", "terralith-4/aws_iam_role.quiet": "neutral" },
  identities: { "terralith-4/aws_ecs_cluster.main": { source: "derived", marked: true } },
};
export const WARM_ANSWER_DELAY_MS = 400;

export function startStub(port, { carve = false, nonChant = false, choudoufu = false, behaviour = null, why = false, warmFrames = false } = {}) {
  if (warmFrames) choudoufu = true;
  /** The open /api/events streams: warmFrames writes a frame to them, and #914's POST /api/view a `view` event. */
  const streams = [];
  /** #914: every POST /api/view and what it answered. */
  const viewPosts = [];
  // #471: the why estate is the choudoufu estate served as a declared
  // workspace, whose member is terralith-4.
  if (why) choudoufu = true;
  /** #471: every why read the page made, so the smoke can say none happened at boot. */
  const whyGets = [];
  // #228: the hand layout, in memory instead of the per-user layout cache
  // (#469) — the SAME wire contract src/server.ts serves (lens-keyed deltas, a
  // `writable` flag on the read), so the smoke drives the client's whole sync
  // layer without a project on disk. `server.layout` lets the test read and
  // seed it as if it were the file.
  const layout = new Map();
  // #404: the server's plan cache, modelled. `?plan=1` reads a plan and stores
  // it under the member's source stamp; every read AFTER that one is served
  // from the store without re-planning, which is why the SPA's `/api/diff`
  // fetch carries no `plan=1` of its own and still gets the attributes. A stub
  // that only answered the flagged request would make the client look broken
  // where the server is doing exactly what it was asked to.
  let choudoufuPlanned = false;
  const carvePosts = [];
  /** #284 item 2: what the pending gate card's Approve button actually sent —
   * so the smoke asserts the wire contract (the EXISTING op-signal route), not
   * just that a button existed. */
  const signalPosts = [];
  /** #234 join 1: what the converge gate card's "Record approval" button sent —
   * a DIFFERENT route and a different act from the op-signal above, which is
   * exactly what the smoke has to be able to tell apart. */
  const approvePosts = [];
  /** #234, chant#2029: every `/api/operator/log` read, with its query — the
   * history is pull-on-demand, so "how many times was this asked for, and with
   * what window" is exactly what the smoke needs to be able to check. */
  const logGets = [];
  const doctorGets = [];
  /** behold#1271: the search of every GET /api/graphdb. */
  const graphdbGets = [];
  /** #234 join 3: the operator strip's state, mutable so the re-poll after an
   * approve can answer with the gate gone — chant would drop it from
   * `pendingGates` once a resolution newer than the gated tick exists. */
  let operator = operatorState();
  // #230 M3: the carve state manifests, in memory instead of on disk — the
  // stub records what a step WOULD have written the way chant's `carve emit`
  // and `carve bridge` write their sections, and `/api/project` reads them back
  // through the real `carveStatePayload`. So the smoke exercises the actual
  // reader, and the panel updating mid-walkthrough is the same code path a demo
  // copy takes. Nothing here fakes an `apply`: that stage only ever arrives
  // from a person running the command.
  const carveManifests = new Map();
  const readBody = (req) =>
    new Promise((r) => {
      let s = "";
      req.on("data", (c) => (s += c));
      req.on("end", () => r(s || "{}"));
    });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const path = url.pathname;
    // #421: answered in every mode. The SPA asks after each load settles, so a
    // mode that did not answer it would turn every load in that mode into a 404
    // in the console — which is exactly how this smoke run caught it.
    // behold#1271: the graph pane's status, answered in every mode; the smoke clicks "Read again" and reads what was asked.
    if (path === "/api/graphdb") {
      graphdbGets.push(url.search);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ peer: { available: false, refusal: { error: "stub", code: "graph-peer-missing" } }, builtAt: new Date().toISOString(), builtBecause: url.searchParams.get("rebuild") === "1" ? "rebuild" : "first", indexVersions: [], counts: { resources: 0, refs: 0, derived: 0, cloudIds: 0, knownAs: 0 }, tables: [], sources: [], notes: [] }));
    }
    if (path === "/api/doctor") {
      // `?reads=1` is the cheap half (#421): the bare route also runs the full
      // diagnosis, whose substrate probes spawn docker/gh/helm/k3d with no
      // timeout. Recording the search here is what proves the SPA asks for the
      // half it can afford to ask for after every load.
      doctorGets.push({ at: Date.now(), search: url.search });
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(DOCTOR));
    }
    if (carve) {
      const json = (body, code = 200) => {
        res.writeHead(code, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (path === "/api/carve") return json(CARVE_REPORT);
      if (path === "/api/carve/emit" || path === "/api/carve/bridge") {
        const body = JSON.parse(await readBody(req));
        carvePosts.push({ path, method: req.method, contentType: req.headers["content-type"], body });
        // Same refusal shape src/server.ts sends for a select the report
        // doesn't rank, so the client's error path is exercisable too.
        if (!CARVE_REPORT.resources.some((r) => r.address === body.select)) {
          return json({ error: `\`select\` must name a resource this report ranks — ${JSON.stringify(body.select)} isn't one.`, code: "carve-select", remedy: "Pick a card in the graph." }, 400);
        }
        const held = carveManifests.get(body.select) ?? {
          version: 1,
          target: body.select,
          from: CARVE_DEMO.from,
          boundary: {},
        };
        if (path.endsWith("emit")) held.emit = { source: "tfstate", files: [`${CARVE_DEMO.out}/src/assets.ts`], at: new Date().toISOString() };
        else held.bridge = { written: [], appliedInPlace: false, excised: [body.select], at: new Date().toISOString() };
        carveManifests.set(body.select, held);
        return json(path.endsWith("emit") ? CARVE_EMIT : CARVE_BRIDGE);
      }
      if (path === "/api/project") {
        return json({
          projectDir: "/demos/carve/carve-report.json",
          recents: [],
          environments: [],
          lexicons: ["terraform"],
          currentEnv: null,
          targets: [],
          carve: {
            report: "/demos/carve/carve-report.json",
            from: CARVE_REPORT.from,
            count: CARVE_REPORT.count,
            bands: CARVE_REPORT.bands,
            advisory: CARVE_REPORT.advisory,
            demo: CARVE_DEMO,
            state: carveStatePayload(
              new Map(
                [...carveManifests].map(([target, m]) => [
                  target,
                  carveStateOf(m, `${CARVE_DEMO.out}/${target.replace(/[^A-Za-z0-9_]+/g, "-")}.carve.json`),
                ]),
              ),
              CARVE_REPORT.count,
              () => ({ from: CARVE_DEMO.fromLabel, out: CARVE_DEMO.outLabel }),
            ),
          },
        });
      }
      if (path === "/api/graph") {
        return json({
          ir: carveIr,
          svg: carveSvg,
          meta: { projectDir: "/demos/carve/carve-report.json", env: null, tier: null, target: null, carve: true, note: "chant carve advisory for tf-root" },
        });
      }
      if (path === "/api/substrates") return json({ substrates: [] });
      if (path === "/api/history") return json({ commits: [] });
      if (path === "/api/resources") return json({ byComponent: {} });
      if (path === "/api/ci") return json({ stages: [], jobs: [], forge: null });
      if (path === "/api/ops") return json({ ops: [], adoptLexicons: [], autoSync: "off" });
      if (path === "/api/layout") return json({ lens: url.searchParams.get("lens"), writable: false, reason: "a carve report isn't a project", deltas: {} });
    }
    if (behaviour) {
      const json = (body) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (path === "/api/project") return json(BEH_PROJECT);
      // The block rides the OVERLAY only — src/behaviour.ts is explicit that a
      // prediction about a live account has no business on the source graph —
      // so `/api/graph` answers the same cards with no `meta.behaviour` at all,
      // and the modes have to disable themselves there too.
      if (path === "/api/graph") {
        return json({
          ir: behaviourIr("absent"),
          svg: BEH_SVG,
          meta: { projectDir: BEH_PROJECT.projectDir, env: null, tier: null, target: null, estate: 2, mode: "graph" },
        });
      }
      if (path === "/api/overlay") {
        return json({
          ir: behaviourIr(behaviour),
          svg: BEH_SVG,
          meta: {
            projectDir: BEH_PROJECT.projectDir,
            env: "live",
            tier: null,
            target: null,
            estate: 2,
            mode: "overlay",
            vocabulary: BEH_VOCABULARY,
            behaviour: behaviourMeta(behaviour),
          },
        });
      }
      if (path === "/api/diff") return json({ env: "live", nodes: {} });
      if (path === "/api/substrates") return json({ substrates: [] });
      if (path === "/api/resources") return json({ byComponent: {} });
      if (path === "/api/ci") return json({ stages: [], jobs: [], forge: null });
      if (path === "/api/ops") return json({ ops: [], adoptLexicons: [], autoSync: "off" });
      if (path === "/api/history") return json({ commits: [] });
      if (path === "/api/demos") return json({ demos: [] });
      if (path === "/api/layout") return json({ lens: url.searchParams.get("lens"), writable: false, reason: "a stub", deltas: {} });
    }
    if (why && path === "/api/workspace/why") {
      // Slow on purpose, as chant is on a real repository: the page has to say
      // it is reading, keep going, and paint the answer when it lands.
      whyGets.push(url.search);
      await new Promise((r) => setTimeout(r, WHY_DELAY_MS));
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(whyAnswer(url.searchParams)));
    }
    if (choudoufu) {
      const json = (body) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (path === "/api/project") return json(why ? { ...CHOUDOUFU_PROJECT, workspace: WHY_WORKSPACE } : CHOUDOUFU_PROJECT);
      if (warmFrames && path === "/api/overlay" && url.searchParams.get("progressive") === "1") {
        // The frame first, on every open stream; the pending answer after it.
        for (const stream of streams) stream.write(`event: member\ndata: ${JSON.stringify(WARM_FRAME)}\n\n`);
        await new Promise((r) => setTimeout(r, WARM_ANSWER_DELAY_MS));
        const pending = { ...CHOUDOUFU_IR, nodes: CHOUDOUFU_IR.nodes.map((n) => ({ ...n, attrs: { estate: n.attrs.estate, _pendingRead: true } })) };
        return json({
          ir: pending,
          svg: CHOUDOUFU_SVG,
          meta: { projectDir: CHOUDOUFU_PROJECT.projectDir, env: "live", tier: null, target: null, estate: 1, mode: "progressive", pending: ["terralith-4"], vocabulary: CHOUDOUFU_VOCABULARY },
        });
      }
      if (path === "/api/graph" || path === "/api/overlay") {
        // #404: the plan read is opt-in, so the mark and the count exist only
        // on the request that asked for them.
        if (url.searchParams.get("plan") === "1") choudoufuPlanned = true;
        const planned = choudoufuPlanned;
        const ir = {
          ...CHOUDOUFU_IR,
          nodes: CHOUDOUFU_IR.nodes.map((n) =>
            planned && n.id === "terralith-4/aws_ecs_cluster.main" ? { ...n, attrs: { ...n.attrs, _planDrift: CHOUDOUFU_PLAN_DRIFT } } : n,
          ),
        };
        return json({
          ir,
          svg: CHOUDOUFU_SVG,
          meta: {
            projectDir: CHOUDOUFU_PROJECT.projectDir,
            env: "live",
            tier: null,
            target: null,
            estate: 1,
            mode: "overlay",
            vocabulary: CHOUDOUFU_VOCABULARY,
            drift: planned ? { read: true, drifted: 1 } : { read: false },
          },
        });
      }
      if (path === "/api/diff") {
        if (url.searchParams.get("plan") === "1") choudoufuPlanned = true;
        const planned = choudoufuPlanned;
        return json({
          env: "live",
          nodes: {
            "terralith-4/aws_ecs_cluster.main": {
              observed: { type: "aws_ecs_cluster", physicalId: "terralith-4-main", ownership: "owned", attributes: { bound: CHOUDOUFU_IR.nodes[0].attrs.bound } },
              // The ownership verdict is unchanged by the drift — `healthy`
              // either way, which is the whole of #404's second bullet.
              diff: planned ? { category: "planned", changes: CHOUDOUFU_PLAN_CHANGES } : null,
              health: "healthy",
              healthDetail: CHOUDOUFU_IR.nodes[0].attrs.bound,
              fieldDrift: null,
            },
            "terralith-4/aws_cloudwatch_log_group.extra": {
              observed: {
                type: "aws_cloudwatch_log_group",
                physicalId: "/terralith-4/extra",
                ownership: "foreign",
                attributes: { adopt: CHOUDOUFU_ADOPT, omission: "UNOWNED", detail: CHOUDOUFU_IR.nodes[1].attrs.detail, rung: "tag-governable" },
              },
              diff: null,
              health: "degraded",
              healthDetail: "UNOWNED: a live object stands at this identity and carries no marker of ours",
              fieldDrift: null,
            },
          },
        });
      }
      if (path === "/api/substrates") return json({ substrates: [] });
      if (path === "/api/resources") return json({ byComponent: {} });
      if (path === "/api/ci") return json({ stages: [], jobs: [], forge: null });
      if (path === "/api/ops") return json({ ops: [], adoptLexicons: [], autoSync: "off" });
      if (path === "/api/history") return json({ commits: [] });
      if (path === "/api/demos") return json({ demos: [] });
      if (path === "/api/layout") return json({ lens: url.searchParams.get("lens"), writable: false, reason: "a stub", deltas: {} });
    }
    if (nonChant) {
      const json = (body) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (path === "/api/project") return json(NON_CHANT_PROJECT);
      // The same cards the ordinary stub paints — what differs is the meta,
      // which is the whole point here: one member, a long note, a short one.
      if (path === "/api/graph" || path === "/api/overlay") {
        // #396 item 7a: picking `components` on this estate is the one screen
        // that has to explain itself, and the server's sentence for an estate
        // of ONE member does not call it composed (src/server.ts).
        const components = url.searchParams.get("components") === "1";
        return json({
          ir: NON_CHANT_IR,
          svg: NON_CHANT_SVG,
          meta: {
            projectDir: NON_CHANT_PROJECT.projectDir,
            env: "live",
            tier: null,
            target: null,
            estate: 1,
            note: components ? NON_CHANT_COMPONENTS_NOTE : NON_CHANT_NOTE,
            ...(components ? {} : { noteShort: NON_CHANT_NOTE_SHORT }),
          },
        });
      }
      if (path === "/api/substrates") return json({ substrates: [] });
      if (path === "/api/resources") return json({ byComponent: {} });
      if (path === "/api/ci") return json({ stages: [], jobs: [], forge: null });
      if (path === "/api/ops") return json({ ops: [], adoptLexicons: [], autoSync: "off" });
      if (path === "/api/history") return json({ commits: [] });
      if (path === "/api/demos") return json({ demos: [] });
    }
    if (path === "/api/layout") {
      res.writeHead(200, { "content-type": "application/json" });
      if (req.method === "POST") {
        const body = JSON.parse(await readBody(req));
        if (Object.keys(body.deltas || {}).length) layout.set(body.lens, body.deltas);
        else layout.delete(body.lens);
        return res.end(JSON.stringify({ ok: true, lens: body.lens, deltas: body.deltas || {} }));
      }
      const lens = url.searchParams.get("lens");
      return res.end(JSON.stringify({ lens, writable: true, deltas: layout.get(lens) || {} }));
    }
    if (path === "/api/events") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": open\n\n");
      streams.push(res);
      req.on("close", () => {
        const i = streams.indexOf(res);
        if (i >= 0) streams.splice(i, 1);
      });
      return; // held open — the SPA's EventSource stays quiet, except for a warmFrames stub
    }
    // #914: an agent moves every open tab. The default estate's envs are the offer, as /api/project lists them.
    if (path === "/api/view" && req.method === "POST") {
      let body = null;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        body = null;
      }
      const answer = moveView(body, {
        public: false,
        preview: false,
        offer: { envs: JSON_ROUTES["/api/project"].environments },
        tabs: streams.length,
        origin: `http://${req.headers.host}`,
        defaultEnv: JSON_ROUTES["/api/project"].currentEnv,
        userAgent: req.headers["user-agent"] ?? null,
      });
      if (answer.event) for (const stream of streams) stream.write(`event: view\ndata: ${JSON.stringify(answer.event)}\n\n`);
      viewPosts.push({ body, status: answer.status, answer: answer.body });
      res.writeHead(answer.status, { "content-type": "application/json" });
      return res.end(JSON.stringify(answer.body));
    }
    // #284 item 2 — the delegated gate signal the pending card's Approve button
    // performs, and the gateState re-read it does straight after. The re-read
    // answers "no gate pending", which is what makes the card disappear: a
    // signalled gate must not linger as if a human were still owed.
    if (path.startsWith("/api/ops/") && path.includes("/signal/")) {
      signalPosts.push({ path, method: req.method });
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ signalled: true }));
    }
    if (path.startsWith("/api/ops/") && path.endsWith("/status")) {
      // The gate stays pending until it has actually been signalled — chant's
      // `gateState` query answers "still waiting" for as long as the workflow
      // is. Answering `null` unconditionally would have made the card vanish on
      // any status read at all, including the one the ops lens does on load,
      // which is not what a gate query does (#234 needs both gate cards on
      // screen together, and that only happens if this one is honest).
      const gate = signalPosts.length ? null : JSON_ROUTES["/api/ops"].runState.gate;
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          op: "prod-promote",
          status: "RUNNING",
          gate,
          runState: { ...JSON_ROUTES["/api/ops"].runState, gate, gateNote: null },
        }),
      );
    }
    // #234 join 3 — the operator strip's read. `operator` is the whole state the
    // real route answers with (src/operator.ts's OperatorState), and it mutates
    // when the approve below lands, so the re-poll shows the gate gone.
    // #477: none of the stub's estates is a declared workspace, which the real
    // route answers with an empty list.
    if (path === "/api/workspace/gates") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ workspace: false, env: "local", gates: [], approver: "smoke" }));
    }
    // #472: the open decision points ride with the gates, and answer the same way off a workspace.
    if (path === "/api/workspace/points") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ workspace: false, points: [] }));
    }
    // #825: runtime health. None of the stub's estates declares a health check
    // or a service with a health read, which the real route answers with no nodes.
    if (path === "/api/health") {
      res.writeHead(200, { "content-type": "application/json" });
      const env = url.searchParams.get("env") || "local";
      return res.end(JSON.stringify({ env, nodes: {}, rotation: {}, members: [], counts: { healthy: 0, unhealthy: 0, unknown: 0, unobserved: 0, absent: 0, outOfRotation: 0 }, readAt: "2026-10-21T00:00:00.000Z" }));
    }
    if (path === "/api/operator/status") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ...operator, operator }));
    }
    // #234, chant#2029 — the converge history. Every request is recorded, so the
    // smoke can assert the one thing this surface promises about cost: it is
    // read when a human opens it, and never before.
    if (path === "/api/operator/log") {
      logGets.push(url.search || "");
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ history: operatorHistory() }));
    }
    // #234 join 1 — the delegated `chant approve`. A DIFFERENT route and a
    // different act from the op-signal above: this records a fact, and the next
    // tick is what acts on it. The stub drops the gate from `pendingGates` the
    // way chant would once a resolution newer than the gated tick exists.
    if (path.startsWith("/api/operator/approve/")) {
      approvePosts.push({ path, method: req.method });
      operator = operatorState(false);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          recorded: true,
          semantics:
            "Approving records a fact in the gate ledger; it does not unblock the dispatch. The next tick reads it.",
        }),
      );
    }
    if (path === "/api/graph" && url.searchParams.get("ops") === "1") {
      res.writeHead(200, { "content-type": "application/json" });
      // The graph itself is the canned one every other lens serves — the ops
      // stop's own checks here are about the operator strip beside the track,
      // not about the phase boxes (src/ops-route.test.ts covers those).
      return res.end(
        JSON.stringify({
          ir,
          svg,
          meta: {
            projectDir: "/estates/stub-estate",
            env: null,
            tier: null,
            target: null,
            mode: "ops",
            ops: 2,
            note: "The declared Ops, read from each emitted op.json.",
            run: null,
            gate: null,
            operator,
          },
        }),
      );
    }
    if (path === "/api/graph" || path === "/api/overlay") {
      const components = url.searchParams.get("components") === "1";
      const meta = {
        mode: components ? "component-status" : url.searchParams.get("env") ? "overlay" : "graph",
        env: url.searchParams.get("env") || null,
        projectDir: "/estates/stub-estate",
        components,
        tier: "dev",
        target: "http://localhost:4566",
      };
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ir: irFor(meta.env), svg, meta }));
    }
    if (JSON_ROUTES[path]) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(JSON_ROUTES[path]));
    }
    if (path === "/favicon.ico") {
      res.writeHead(204);
      return res.end();
    }
    const file = path === "/" ? "index.html" : path.slice(1);
    try {
      const body = await readFile(join(WEB, file));
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("not found: " + path);
    }
  });
  server.layout = layout; // the sidecar, for the smoke to read and seed (#228)
  server.carvePosts = carvePosts; // what the stepper actually sent (#254)
  server.signalPosts = signalPosts; // what the pending gate card sent (#284 item 2)
  server.approvePosts = approvePosts; // what the converge gate card sent (#234 join 1)
  server.logGets = logGets; // when the converge history was read (#234, chant#2029)
  server.graphdbGets = graphdbGets; // behold#1271: the graph pane's "Read again"
  server.doctorGets = doctorGets; // that the SPA asks what the last read cost (#421)
  server.whyGets = whyGets; // when a why was read (#471)
  server.viewPosts = viewPosts; // what POST /api/view answered (#914)
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}
