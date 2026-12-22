/**
 * Painter — behold reuses pinhole's mature SVG painter as a library (pinhole #82).
 * pinhole lays the IR out (dagre, no native dep) and paints it; its `_status`
 * colouring already speaks the overlay vocabulary (managed/foreign/pending) —
 * chant #821 (source-anchored overlay, shipped 0.18.31) feeds it, see
 * src/overlay.ts. behold owns the live data + the server + (later) the
 * temporal/action layers around this.
 */
import { stampCatalogSvg } from "./catalog-draw.ts";
import { ATTRS_ZOOM, attributeFields } from "./attribute-fields.ts";
import {
  layoutIr,
  layoutArchitecture,
  renderSvg as pinholeRenderSvg,
  defaultFields,
  renderMorphHtml,
  cardSizes,
  registerPack,
  type GlyphSpec,
  type GroupBox,
  type MorphView,
  type Status,
  type NodeOverride,
} from "@intentius/pinhole";
import type { GraphIR, IRGroups, IRNode, Layout } from "@intentius/chant";
import type { ByContainer } from "./logical.ts";
import { CARD_IN, CARD_WITH, MEMBER_RUNS_LEXICON, OUTSIDE_LEXICON } from "./card-marks.ts";
import { k8sIconFor, helmIconFor } from "./icon-packs.ts";
import { awsIconFor, azureIconFor, gcpIconFor, terraformIconFor } from "./cloud-icons.ts";
import { SQL_LEXICON, sqlCardFields, sqlIconFor } from "./sql-kinds.ts";
import { carveCardFields } from "./carve-lens.ts";
import { cardFaces } from "./card-face.ts";
import { CHOUDOUFU_LEXICON, choudoufuCardFields, moduleInstanceOf } from "./choudoufu-card.ts";
import { terraformCardFields } from "./terraform-lens.ts";
import { PULUMI_LEXICON, pulumiCardFields, pulumiComponentBoxes, pulumiIconFor } from "./pulumi-card.ts";
import { carveProgress, splitCarveState, type CarveState } from "./carve-state.ts";
import { opCardFields } from "./ops-lens.ts";
import { ROW_ASPECT, ROW_MIN_CARDS, rowColumns, withRowChains, type RowBand, type RowGrid } from "./edgeless.ts";
import { SUMMARY_LEXICON, summaryCardFields } from "./collapse-lens.ts";
import { STACK_OF, stackFields } from "./stack-lens.ts";
import { STACK_LEXICON } from "./stack-order.ts";
import { orderColumns } from "./column-order.ts";
import { routeEdges } from "./edge-route.ts";
import { applicationFields, outsideFields, workloadFields } from "./operator-cards.ts";

// Lexicon-native icons (#227), step 2 of 2. pinhole resolves a node's glyph
// through a chain — per-node override → lexicon pack → keyword heuristic →
// generic — and 0.3.0 lets a pack answer with its own geometry (`{ body,
// colored, viewBox }`) instead of naming one of the 21 built-in line glyphs.
// src/icon-packs.ts holds the kind → vendored-mark mapping; this is where it
// meets the painter. Every SVG behold emits goes through this module, so
// registering here covers the graph, the architecture view, the overlay,
// `behold export` and the static snapshots in one move.
//
// The registry is process-global and keyed by lexicon, so this runs ONCE at
// module load, before any renderSvg call. A kind neither pack answers for
// returns undefined and falls through pinhole's chain untouched — the keyword
// heuristic is a better answer than a wrong picture.
/** The cards {@link packBoxComponents} laid out left to right, by the id the SVG spells, each with its component. Remembered per layout for the router. */
const sidewaysCards = new WeakMap<object, Map<string, string>>();
const svgId = (id: string): string => id.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** pinhole's painter with behold's edge routing over it (#571): pinhole draws
 * an edge centre to centre, so a column of cards gets a line through every
 * card's text; src/edge-route.ts moves each end to the card's border and
 * routes around whatever is in between. Every picture this module paints goes
 * through here. */
function renderSvg(...args: Parameters<typeof pinholeRenderSvg>): string {
  const sideways = sidewaysCards.get(args[1]);
  return routeEdges(pinholeRenderSvg(...args), sideways);
}

/**
 * A card's usual lines, plus what the logical zoom adds to it (#873, #874):
 * the resources it absorbs ("with") and the traffic its security groups let
 * in ("in"). Cards without either keep pinhole's default.
 */
function logicalCardFields(node: { attrs: Record<string, unknown> }): Array<{ label: string; value: string }> | undefined {
  const w = node.attrs[CARD_WITH];
  const i = node.attrs[CARD_IN];
  // #877: a stack says how many it holds, a crowded card who refers to it.
  const stack = stackFields(node.attrs);
  // The attributes zoom: what the card's structured attributes hold, too.
  if (node.attrs[ATTRS_ZOOM] && !node.attrs[STACK_OF]) {
    return [...(typeof i === "string" ? [{ label: "in", value: i }] : []), ...attributeFields(node)];
  }
  if (typeof w !== "string" && typeof i !== "string" && !stack.length) return undefined;
  const base = node.attrs[STACK_OF] ? [] : defaultFields(node as never).filter((f) => !f.label.startsWith("_")).slice(0, 2);
  return [...base, ...stack, ...(typeof i === "string" ? [{ label: "in", value: i }] : []), ...(typeof w === "string" ? [{ label: "with", value: w }] : [])];
}

// behold#1132: a workload of a cluster read says its health, image and restarts; any other k8s card keeps pinhole's default.
registerPack({ lexicon: "k8s", iconFor: k8sIconFor, fields: (node) => workloadFields(node.attrs as Record<string, unknown>) });
registerPack({ lexicon: "helm", iconFor: helmIconFor });
// #872: the cloud vendors' own architecture icons, by kind then by service.
registerPack({ lexicon: "aws", iconFor: awsIconFor, fields: logicalCardFields });
registerPack({ lexicon: "azure", iconFor: azureIconFor, fields: logicalCardFields });
registerPack({ lexicon: "gcp", iconFor: gcpIconFor, fields: logicalCardFields });
// #524: a SQL Yodeler project's schema (chant-lexicon-sql): a line glyph per
// Postgres and ClickHouse kind, and cards that lead with the kind in words and
// the qualified name instead of two alphabetical attrs.
registerPack({ lexicon: SQL_LEXICON, iconFor: sqlIconFor, fields: sqlCardFields });

// The carve lens (#252) registers a pack for its `terraform` lexicon to pin the
// two fields a peelability card shows — the score and the verdict. Without it
// pinhole's default template picks the first two short scalar attrs in
// ALPHABETICAL order, which on a carve node is "band" then "dynamic": true, and
// the number the whole report exists to communicate never reaches the card.
// Icons (#872): a resource type with a vendor icon wears it (aws_s3_bucket
// takes the S3 bucket icon); any other keeps pinhole's keyword glyph.
// Two producers share the `terraform` lexicon and must not disagree about what
// lexicon they are: the carve report's scored resources (#252) and the blocks
// chant's terraform lexicon reads out of an estate's own HCL (#379). One pack,
// dispatching on what the node carries — a carve node has a `score`, a read
// block has an `attrs.block` — so a card is titled by its resource type either
// way and wears the same icon for both. `normalizeTerraformNodes` (src/terraform-lens.ts) is what
// puts the type in `kind` for the second producer; the first has always had it.
registerPack({
  lexicon: "terraform",
  iconFor: terraformIconFor, // #872: a resource type's vendor icon, else the keyword glyph
  fields: (node) => carveCardFields(node) ?? terraformCardFields(node),
});

// The ops lens (#284) registers its own `op` lexicon for the same reason: a step
// card must lead with the phase it sits in and the retry profile it runs under,
// and alphabetical order would lead with `args`. No `iconFor` opinion either —
// a step's kind IS the activity's function name (`awsApply`, `httpCheck`,
// `chantBuild`), which pinhole's keyword heuristic already reads better than a
// per-activity table behold would have to keep in step with every lexicon.
registerPack({ lexicon: "op", iconFor: () => undefined, fields: opCardFields });

// The choudoufu member (#369) registers its lexicon so a card leads with the
// rung and the estate (an instance) or the producer it reads (a data source),
// rather than the alphabetically first two short attrs. A node's kind is the
// Terraform type (`aws_subnet`, `aws_iam_role`), so it takes the same vendor
// icons the terraform lexicon does (#872).
registerPack({ lexicon: CHOUDOUFU_LEXICON, iconFor: terraformIconFor, fields: choudoufuCardFields });

// behold#1227: a Pulumi member's resource wears the icon its Terraform type
// wears, by its provider token, and its card leads with what the preview says
// the next update does and chant's ownership word (src/pulumi-card.ts).
registerPack({ lexicon: PULUMI_LEXICON, iconFor: pulumiIconFor, fields: pulumiCardFields });

// The apply-order lens (#426) registers behold's own lexicon for the same
// reason the ops lens does: a stack card must lead with the wave it applies in
// and its position in the order, and the default template picks the first two
// short scalar attrs ALPHABETICALLY — which on these nodes is `cycle` then
// `position`, burying the one thing the lens exists to say. No `iconFor`: a
// card's kind IS the lexicon name (`aws`, `k8s`, `helm`), which pinhole's
// keyword heuristic already resolves better than a table behold would have to
// keep in step with every lexicon chant adds.
registerPack({
  lexicon: STACK_LEXICON,
  iconFor: () => undefined,
  fields: (node) => {
    const attrs = (node.attrs ?? {}) as { wave?: string; position?: number; cycle?: boolean };
    return [
      { label: "wave", value: attrs.cycle ? "in a cycle" : (attrs.wave ?? "unordered") },
      ...(attrs.position ? [{ label: "position", value: `${attrs.position} of the order` }] : []),
    ];
  },
});

// The collapse lens (#393) registers behold's own lexicon for the one card
// that is not the estate's: the summary standing in for a shut box. Its whole
// content is the sentence the box was badged with, and the default template
// would spend both its rows on `box` and `cards` — the two attrs the title
// already says — because it picks them alphabetically.
registerPack({ lexicon: SUMMARY_LEXICON, iconFor: () => undefined, fields: summaryCardFields });

// #899: a component card leads with its archetype and its last release.
registerPack({
  lexicon: "chant",
  iconFor: () => undefined,
  fields: (node) =>
    applicationFields(node.attrs as Record<string, unknown>) ??
    (typeof node.attrs.release === "string"
      ? [
          ...(typeof node.attrs.archetype === "string" ? [{ label: "archetype", value: node.attrs.archetype }] : []),
          { label: "release", value: node.attrs.release },
          ...(typeof node.attrs.since === "string" ? [{ label: "since", value: node.attrs.since }] : []),
        ]
      : undefined),
});

// #997: a member chant records no component release for (choudoufu,
// terraform) is one card leading with its engine and its last apply, from the
// run index, or the words saying the index holds none. behold#1010 adds its
// last local apply from chant's Op run ledger.
registerPack({
  lexicon: MEMBER_RUNS_LEXICON,
  iconFor: () => undefined,
  fields: (node) => {
    const a = node.attrs as Record<string, unknown>;
    const str = (k: string): string | undefined => (typeof a[k] === "string" ? (a[k] as string) : undefined);
    return [
      ...(str("engine") ? [{ label: "engine", value: str("engine")! }] : []),
      ...(str("apply") ? [{ label: "last apply", value: str("apply")! }] : []),
      ...(str("since") ? [{ label: "since", value: str("since")! }] : []),
      ...(str("runs") ? [{ label: "runs", value: str("runs")! }] : []),
      // behold#1010: the newest local TerraformApplyOp run of the member's root that passed, from chant's Op run ledger.
      ...(str("local") ? [{ label: "local apply", value: str("local")! }] : []),
    ];
  },
});

// behold#876: the card for everyone outside the estate. Its words say what it
// is and how many ways in it has; pinhole's keyword glyph for "Internet" is
// the picture. behold#1132: a card for what a cluster object names outside
// the cluster shares the lexicon, and its rows hold the whole ARN or address.
registerPack({
  lexicon: OUTSIDE_LEXICON,
  iconFor: () => undefined,
  fields: (node) =>
    outsideFields(node.kind, (node.attrs ?? {}) as Record<string, unknown>) ?? [
      { label: "the public internet", value: String((node.attrs as { reaches?: unknown } | undefined)?.reaches ?? "") },
    ],
});

export interface RenderResult {
  svg: string;
}

/**
 * The passes both renderers run over an estate, in one place (#396 finding 1).
 *
 * `renderGraph` grew them one at a time — the card faces, the edgeless wrap,
 * the component pack, the module bands, the badges — and `renderArchitecture`
 * got the wrap alone. So `?logical=1` on the estates the passes exist for came
 * back as the strip they exist to prevent: 165:1 on `terralith-4`, 24:1 on
 * waterpark, 29:1 on the workbench, against 1.6:1 and 0.7:1 and 0.9:1 for the
 * same estates one zoom away. The two renderers differ in exactly one thing —
 * which layout call sits between the before-passes and the after-passes
 * (`layoutIr` with flat groups, `layoutArchitecture` with nested containers) —
 * so this is that shape: {@link estateFace} is everything before, and
 * {@link packEstateBoxes} is everything after.
 *
 * Both are no-ops on a graph with no boxes and no choudoufu or Terraform card,
 * which is what keeps every chant and k8s picture in the suite byte-identical.
 */
interface EstateFace {
  /** The IR to lay out and paint — `cardFaces`'s display IR. */
  ir: GraphIR;
  /** Painted field overrides, keyed by display id. */
  overrides: Record<string, NodeOverride>;
  /** The drawn boxes, with the display ids in them. */
  boxes: Record<string, string[]> | undefined;
  /** The boxes drawn inside them (pinhole's `subgroups`, #564), display ids
   * too. Absent when nothing nests. */
  subgroups: Record<string, string[]> | undefined;
  /** Real id → display id, for a structure the display IR does not carry —
   * the architecture lens's `byContainer`. Only ids that moved are in it. */
  display: ReadonlyMap<string, string>;
  /** A card's module band, resolved through the display ids. */
  bandOf: ((id: string) => string | undefined) | undefined;
  /** The chained IR for the layout call, and what the wrap did per box. */
  chains: { ir: GraphIR; grids: Map<string, RowGrid> };
  /** Put the real ids back on the finished SVG. */
  restore(svg: string): string;
}

function estateFace(
  irIn: GraphIR,
  boxesIn: Record<string, string[]> | undefined,
  opts: { prefixes?: Record<string, string[]>; nodesep?: number; ranksep?: number; subgroups?: Record<string, string[]> } = {},
): EstateFace {
  // #393 item 9: a choudoufu or Terraform card is painted with the address
  // alone and the rows the box does not already carry. The ids are unchanged —
  // `cardFaces` hands back a display IR to paint from and puts the real ids
  // back on the finished SVG (src/card-face.ts) — and every other estate gets
  // the same object it passed in.
  const face = cardFaces(irIn, boxesIn, opts.prefixes ? { prefixes: opts.prefixes } : {});
  const ir = face.ir;
  if (Object.keys(face.overrides).length) faceOverrides.set(ir, face.overrides);
  const toDisplay = (record: Record<string, string[]> | undefined): Record<string, string[]> | undefined =>
    record ? Object.fromEntries(Object.entries(record).map(([key, ids]) => [key, ids.map((id) => face.display.get(id) ?? id)])) : undefined;
  const boxes = toDisplay(boxesIn);
  const subgroups = boxes ? toDisplay(opts.subgroups) : undefined;
  // The band is read off the REAL ids: the display IR blanks a choudoufu card's
  // lexicon (that is how the paint drops the word) and shortens its id, so
  // `moduleBandOf` over it would find no choudoufu card at all. `cardFaces`
  // maps nodes one to one and in order, which is the id translation.
  const realBand = moduleBandOf(irIn);
  const toReal = new Map(ir.nodes.map((n, i) => [n.id, irIn.nodes[i]!.id]));
  const bandOf = realBand ? (id: string): string | undefined => realBand(toReal.get(id) ?? id) : undefined;
  // #393 A/B: an edgeless box lays out as one dagre rank — see src/edgeless.ts.
  // The chained IR is for the layout call and nothing else; `renderSvg` and
  // every caller below keep the IR that came in. The chains run over the
  // display IR, so the row grid and the painted cards agree on every id.
  const chains = boxes
    ? withRowChains(ir, boxes, {
        sizes: footprints(ir, face.overrides),
        ...(bandOf ? { bandOf } : {}),
        ...(opts.nodesep !== undefined ? { nodesep: opts.nodesep } : {}),
        ...(opts.ranksep !== undefined ? { ranksep: opts.ranksep } : {}),
      })
    : { ir, grids: new Map<string, RowGrid>() };
  return { ir, overrides: face.overrides, boxes, subgroups, display: face.display, bandOf, chains, restore: face.restore };
}

/** The after-passes: the component pack inside each box, the member shelves,
 * the module sub-boxes and the badges — in that order, because each one reads
 * the sizes the one before it produced. */
function packEstateBoxes(
  layout: RadialLayout & { groups?: GroupBox[]; height: number },
  face: EstateFace,
  opts: { members?: boolean; badges?: Readonly<Record<string, string>>; marks?: Readonly<Record<string, string | GlyphSpec>> } = {},
): void {
  const boxes = face.boxes;
  if (!boxes) return;
  // #393 item 1: a box that HAS edges is never wrapped, and dagre lays its
  // components out side by side — the strip comes back the moment the estate's
  // own references arrive. Pack them first, so the member shelves below see the
  // sizes the boxes really need.
  const boxGrids = packBoxComponents(layout, face.ir, boxes, face.bandOf, face.subgroups);
  // A composed estate's member boxes get the same treatment (#296): dagre lays
  // the member clusters out along one horizontal band, so an 11-member estate
  // rendered ~45k units wide and 316 tall. Wrap the boxes into rows instead.
  // A pipeline box with no member box to sit in is a top-level box holding its
  // own cards (#564), so it packs as a block like a member does.
  if (opts.members) packMemberBoxes(layout, face.ir, { ...topLevelSubgroups(layout.groups, face.subgroups), ...boxes });
  // Both passes above move cards, and the first re-lays some of them, so each
  // box nested inside a member is drawn again around its cards (#564).
  if (face.subgroups) fitNestedBoxes(layout, face.ir, boxes, face.subgroups);
  // The module sub-boxes (#393 B) and the count badges (#393 C), both over the
  // boxes dagre just produced. A box's bands come from whichever pass shaped it
  // — the wrap when it is edgeless, the component pack when it is not.
  addBandBoxes(layout, new Map([...boxGrids, ...face.chains.grids]), footprints(face.ir, face.overrides));
  applyBadges(layout.groups, opts.badges, opts.marks);
}

/** Paint the logical/architecture view (#63) — pinhole's `layoutArchitecture`
 * (chant#74) nests the resource cards inside their container boxes (VPC ⊃ subnet
 * ⊃ component ⊃ resource, per `byContainer`) and routes the surviving edges
 * between them; `renderSvg` paints the nested boundary boxes. behold's own title
 * band is suppressed (the SPA header owns it). */
export function renderArchitecture(
  ir: GraphIR,
  byContainer: ByContainer,
  opts: {
    theme?: string;
    /** The groups whose names a card's title may drop — the estate's member
     * boxes (#396 finding 1). The containers this lens draws are its own
     * (`estate terralith-4`, `root prod`) while the ids are still
     * `<member>/<address>`, so the projection hands the members over and the
     * cards read here exactly as they do at `resources`. Absent = the drawn
     * containers are the only prefix rule, which is what a chant estate has
     * always had (and where it changes nothing at all). */
    cardPrefixes?: Record<string, string[]>;
    /** Box KEY → mark (pinhole#119's `GroupBox.mark`, #331's structural keys)
     * — e.g. `operatorHomeBoxMarks` (src/operator.ts). Applied after layout,
     * matched on `GroupBox.id` (the same `byContainer` key, pinhole#103), so a
     * caller never has to know a box's rendered title. Absent = every box
     * renders exactly as before this option existed. */
    groupMarks?: Readonly<Record<string, string | GlyphSpec>>;
    /** Text badges for boxes, keyed the same way `groupMarks` is (pinhole#122,
     * behold#357). A mark says what KIND of box this is; a badge says a name
     * the box asserts — the identity an operating loop runs as. Absent = no box
     * carries one, and the SVG is byte-identical to before this existed. */
    groupBadges?: Readonly<Record<string, string>>;
  } = {},
): RenderResult {
  // Spacing nudge by edge density: the projected graph can be nearly complete
  // (every workload wired to the gateway/each other), so a dense edge set bundles
  // into overlapping corridors. Spread nodes further apart the tighter the graph
  // is — `spread` runs 0 (a tree) → 1.5 (very dense) — giving the edges more room
  // to fan out, rather than a blunt uniform bump. Sparse graphs keep pinhole's
  // compact defaults (nodesep 48 / ranksep 60).
  const spread = Math.min(1.5, ir.edges.length / Math.max(ir.nodes.length, 1));
  const nodesep = Math.round(48 + spread * 48);
  const ranksep = Math.round(60 + spread * 56);
  // #393 A: the same edgeless wrap the estate view gets, over the containers
  // that hold only cards. A container of containers is nesting the layout is
  // already good at, and its members are boxes rather than the uniform cards a
  // grid is a grid of. The chained IR reaches `layoutArchitecture` and nothing
  // else — see src/edgeless.ts.
  const containers = new Set(Object.keys(byContainer));
  const leafBoxes = Object.fromEntries(
    Object.entries(byContainer).filter(([, members]) => members.every((m) => !containers.has(m))),
  );
  // #396 finding 1: the after-passes reposition a box's cards and resize the
  // box around them, and a box drawn INSIDE another box would then be moving
  // inside a rect nothing re-measured. So they run on a FLAT projection only —
  // one level of containers, which is what the choudoufu lens (one box per
  // estate) and the Terraform lens (one per root) produce, and never on the
  // k8s topology's region ⊃ VPC ⊃ subnet nesting, whose pictures are unchanged
  // to the byte.
  const flat = Object.keys(leafBoxes).length === Object.keys(byContainer).length;
  const face = estateFace(ir, leafBoxes, { ...(opts.cardPrefixes ? { prefixes: opts.cardPrefixes } : {}), nodesep, ranksep });
  // `byContainer` is an argument beside the IR, so nothing in `cardFaces` can
  // rewrite it: a member that is a NODE takes its display id, and a member that
  // is another container key is not in the map and passes through untouched.
  const display = Object.fromEntries(Object.entries(byContainer).map(([key, members]) => [key, members.map((m) => face.display.get(m) ?? m)]));
  const layout = layoutArchitecture(face.chains.ir, display, { fit: true, nodesep, ranksep, overrides: face.overrides });
  if (flat) packEstateBoxes(layout as unknown as RadialLayout & { groups?: GroupBox[]; height: number }, face, { members: true, badges: opts.groupBadges, marks: opts.groupMarks });
  else {
    addBandBoxes(layout, face.chains.grids, footprints(face.ir, face.overrides));
    applyBadges(layout.groups, opts.groupBadges, opts.groupMarks);
  }
  const svg = renderSvg(face.ir, layout, {
    fit: true,
    hideTitle: true,
    overrides: face.overrides,
    groups: layout.groups,
    ...(opts.theme ? { theme: opts.theme as never } : {}),
  });
  return { svg: face.restore(svg) };
}

/** `groups.byWave` (component DAG, M1.0 spike) and `groups.byStack` (multi-
 * estate composition, #31/M4 — pinhole's `composeStacks` per-project grouping):
 * name → member node ids. Declared locally because behold's pinned
 * `@intentius/chant` predates `byWave`; a served project's own (newer) chant
 * still emits it on the IR JSON, this just types the read. Drop `byWave` once
 * behold's chant dependency ships it (spike note: chant 0.18.27+). */
type ExtraGroups = IRGroups & { byWave?: Record<string, string[]>; byStack?: Record<string, string[]> };

/** Paint a graph IR into an SVG document. Title is behold's job (the SPA header),
 * so pinhole's own title band is suppressed.
 *
 * Boundary boxes, via pinhole's existing grouped/compound layout: when the IR
 * carries `groups.byWave` (chant's component-DAG projection) each wave draws as
 * a titled box, auto-detected — no caller opt-in needed. The multi-estate view
 * (#31/M4, `composeEstate`) wants `groups.byStack` boxed instead (one box per
 * composed project) — deliberately NOT auto-detected the same way, because a
 * single (non-composed) project's own `chant graph` IR also carries a
 * `groups.byStack` field, but there it's a lexicon partition (see
 * src/resources.ts), not a project boundary — auto-boxing it would surprise
 * every M1–M3 view with an unrequested box. A caller that knows it's rendering
 * a composed estate opts in explicitly via `opts.boxes: "byStack"`.
 *
 * `opts.boxes: "byContainer"` (#86) is the runtime tier's opt-in, same shape:
 * `src/overlay.ts`'s `attachRuntimeContainment` populates `groups.byContainer`
 * (owner entity id → its live, undeclared runtime children, chant#1180/#1077)
 * on the live-overlay render path, which passes this explicitly — same
 * "caller knows" discipline as `byStack`, since a source-only or component-DAG
 * graph never carries a meaningful `byContainer` to box.
 *
 * `groups.byPipeline` (chant#3912: pipeline key -> the workflow node and its
 * jobs) is auto-boxed too (#555), titled by {@link pipelineTitles}. Only when
 * nothing else is boxed:
 * - `byWave` wins when both are present. pinhole's `layoutIr` parents a node
 *   to one cluster, so the two cannot both be drawn, and the wave lanes are
 *   what the component view is for. The component DAG carries no pipelines
 *   today, so this is a tie-break, not a case seen in practice.
 * - An explicit `opts.boxes` wins as well. For the runtime tier's
 *   `byContainer` that means no pipeline boxes, for the same one-cluster
 *   reason. The estate view's `byStack` keeps its member boxes and draws the
 *   pipelines inside them (#564): pinhole 0.5.0's `subgroups` (pinhole#125)
 *   nests each pipeline box in the member box holding most of its cards, and
 *   {@link fitNestedBoxes} draws them again after the member boxes are packed.
 * At detail 1 chant drops `byPipeline` (INTENTIUS/chant#3921), so that level
 * draws no pipeline boxes until chant keeps them. */
export function renderGraph(
  irIn: GraphIR,
  opts: {
    theme?: string;
    boxes?: "byStack" | "byContainer";
    radial?: boolean;
    /** Text badges for the boxes, keyed by box key — the same seam
     * `renderArchitecture` has carried since #357, brought to the estate view
     * because that is where the counts #393 asks for belong. */
    groupBadges?: Readonly<Record<string, string>>;
    /** #571: a `byWave` box's painted title, by wave key (`wave-1`) — a
     * terragucci repo titles each wave with the job that applies it. The
     * box keeps its key as `id`, as a pipeline box does. */
    waveTitles?: Readonly<Record<string, string>>;
    /** behold#631: lay a wave's cards out as one block per parent in the
     * wave before it, when each depends on exactly one ({@link alignChildBlocks}).
     * A chant repo's pull-request loop asks for it; nothing else does. */
    childBlocks?: boolean;
    /** The ranks' direction (dagre's `rankdir`): the kiosk's held small stage lays a terragucci repo's waves in a row. Top to bottom unless told. */
    rankdir?: "TB" | "BT" | "LR" | "RL";
    /** The attributes zoom: each card prints what its structured attributes hold (src/attribute-fields.ts). */
    attributes?: boolean;
    /** behold#1132: the picture's heading, painted in pinhole's title band. Absent, the band is left out. */
    caption?: { title: string; subtitle: string };
  } = {},
): RenderResult {
  if (opts.attributes) irIn = { ...irIn, nodes: irIn.nodes.map((n) => ({ ...n, attrs: { ...n.attrs, [ATTRS_ZOOM]: true } })) };
  const groupsIn = irIn.groups as ExtraGroups;
  const pipelines = groupsIn.byPipeline && Object.keys(groupsIn.byPipeline).length ? groupsIn.byPipeline : undefined;
  const boxKey = groupsIn.byWave ? "byWave" : (opts.boxes ?? (pipelines ? "byPipeline" : undefined));
  // The before-passes: the card faces and the edgeless wrap — see `estateFace`,
  // which the logical lens runs too (#396 finding 1).
  // behold#1227: a Pulumi component's resources sit in a box of their own
  // inside the member's, as a pipeline's jobs do (chant#5403's `component`).
  const components = boxKey === "byStack" ? pulumiComponentBoxes(irIn) : undefined;
  const nested = boxKey === "byStack" && (pipelines || components) ? { ...(pipelines ?? {}), ...(components ?? {}) } : undefined;
  const face = estateFace(irIn, boxKey ? groupsIn[boxKey] : undefined, nested ? { subgroups: nested } : {});
  const ir = face.ir;
  const boxes = face.boxes;
  const chains = face.chains;
  const layout = layoutIr(chains.ir, {
    fit: true,
    ...(opts.rankdir ? { rankdir: opts.rankdir } : {}),
    overrides: face.overrides,
    ...(boxes ? { groups: boxes } : {}),
    ...(face.subgroups ? { subgroups: face.subgroups } : {}),
  });
  // Radial layout (opt-in): dagre lays a wide DAG out in horizontal ranks that
  // sprawl off-screen. Re-place the same nodes on concentric rings — one ring
  // per rank — so the graph curls around a centre and far more fits in view. Only
  // for ungrouped graphs (the entity/infra view); the wave-boxed component graph
  // keeps its lanes.
  if (opts.radial && !boxes) radializeLayout(layout as unknown as RadialLayout, groupKeyByNode(ir), footprints(ir, face.overrides));
  // Otherwise, pull disconnected islands in: dagre strings each connected
  // component out along a row, so a few unconnected composites sprawl far to the
  // right of the action. Pack the components into compact shelves instead (a
  // no-op when the graph is a single connected component).
  else if (!boxes) packComponents(layout as unknown as RadialLayout, ir);
  // The after-passes, the same ones the logical lens runs (#396 finding 1).
  packEstateBoxes(layout, face, { members: boxKey === "byStack", ...(opts.groupBadges ? { badges: opts.groupBadges } : {}) });
  if (boxKey === "byWave" && opts.childBlocks && boxes) alignChildBlocks(layout as unknown as RadialLayout & { groups?: GroupBox[] }, ir, boxes, footprints(ir, face.overrides));
  // A pipeline box keeps its key as `id` (the SPA stores a hand-set box size
  // under `data-group-id`) and only its painted title changes. Nested in a
  // member box (#564), a key with no named workflow drops the member prefix
  // the box around it already shows.
  if ((boxKey === "byPipeline" || nested) && pipelines) {
    const titles = pipelineTitles(irIn, pipelines);
    for (const box of layout.groups ?? []) {
      if (box.id === undefined || titles[box.id] === undefined) continue;
      const title = titles[box.id]!;
      box.title = title === box.id && box.parent !== undefined && title.startsWith(`${box.parent}/`) ? title.slice(box.parent.length + 1) : title;
    }
  }
  if (boxKey === "byWave" && opts.waveTitles) {
    for (const box of layout.groups ?? []) {
      const title = box.id === undefined ? undefined : opts.waveTitles[box.id];
      if (title !== undefined) box.title = title;
    }
  }
  // behold#1132: a box the IR titles itself (`boxTitles`, beside `groups`), such as an application's box with its health. The box keeps its key as `id`.
  const boxTitles = (irIn as { boxTitles?: Record<string, string> }).boxTitles;
  if (boxTitles) {
    for (const box of layout.groups ?? []) {
      const title = box.id === undefined ? undefined : boxTitles[box.id];
      if (title !== undefined) box.title = title;
    }
  }
  const svg = renderSvg(ir, layout, {
    fit: true,
    hideTitle: !opts.caption,
    ...(opts.caption ? { title: opts.caption.title, subtitle: opts.caption.subtitle } : {}),
    overrides: face.overrides,
    ...(boxes ? { groups: layout.groups } : {}),
    ...(opts.theme ? { theme: opts.theme as never } : {}),
  });
  // behold#1080: the catalog's joined edges, placeholder cards and dotted edges, marked, and their key.
  return { svg: stampCatalogSvg(face.restore(svg), irIn) };
}

/** A pipeline box's title (#555), per `byPipeline` key: the `name` attribute
 * of the Workflow node the key names (a GitHub or Forgejo Workflow's `name:`,
 * "CI Pipeline"), or the key itself when that node has no name or the key
 * names no node (a GitLab pipeline).
 *
 * In an estate the key is member-prefixed (`web/ci`, #564). chant's GitHub
 * lexicon keys a pipeline by its Workflow node's id, and composition prefixes
 * both the same way, so the lookup by key still finds the node. When it does
 * not, the Workflow node among the pipeline's own members gives the name. */
export function pipelineTitles(ir: GraphIR, byPipeline: Record<string, string[]>): Record<string, string> {
  const nodes = new Map(ir.nodes.map((n) => [n.id, n]));
  const workflowOf = (ids: readonly string[]): IRNode | undefined => {
    const workflows = ids.flatMap((id) => {
      const n = nodes.get(id);
      return n && /::Workflow$/.test(n.kind) ? [n] : [];
    });
    return workflows.length === 1 ? workflows[0] : undefined;
  };
  return Object.fromEntries(
    Object.entries(byPipeline).map(([key, ids]) => {
      const name = (nodes.get(key) ?? workflowOf(ids))?.attrs?.["name"];
      return [key, typeof name === "string" && name.trim() ? name : key];
    }),
  );
}

/** Box marks and badges, applied after layout on `GroupBox.id` — the box key
 * the caller already knows (`byContainer`/`byStack`), never a rendered title.
 * Absent options leave every box exactly as it laid out. */
function applyBadges(
  boxes: GroupBox[] | undefined,
  badges?: Readonly<Record<string, string>>,
  marks?: Readonly<Record<string, string | GlyphSpec>>,
): void {
  if (!badges && !marks) return;
  for (const box of boxes ?? []) {
    if (box.id === undefined) continue;
    const mark = marks?.[box.id];
    if (mark !== undefined) box.mark = mark;
    const badge = badges?.[box.id];
    if (badge !== undefined) box.badge = badge;
  }
}

/**
 * The module sub-boxes (#393 B): one box per `module.<name>[...]` instance
 * inside its member's box, drawn from where the cards actually landed.
 *
 * pinhole's `layoutIr` parents a node to ONE cluster (dist/concept.d.ts), so a
 * box inside a box is not something the layout can be asked for. It does not
 * have to be: {@link withRowChains} gave each band its own whole rows, so a
 * band's cards are a contiguous rectangle of the grid and the box is that
 * rectangle. Drawn at `depth: 1` so pinhole paints it after (on top of) the
 * member box, and clamped inside it so an inflated rect can never poke out of
 * the box it claims to be inside. Ids are `<member>/<module instance>` — the
 * SPA addresses a box by `data-group-id` and stores its hand-set size under
 * it, so they have to be stable and unique; the TITLE drops the member, which
 * the enclosing box already says.
 */
function addBandBoxes(layout: { groups?: GroupBox[]; height: number }, grids: Map<string, RowGrid>, sizes: Map<string, { w: number; h: number }>): void {
  const boxes = layout.groups;
  if (!boxes || grids.size === 0) return;
  const at = new Map(((layout as unknown as RadialLayout).nodes ?? []).map((n) => [n.id, n]));
  const added: GroupBox[] = [];
  for (const box of boxes) {
    const grid = box.id !== undefined ? grids.get(box.id) : undefined;
    if (!grid) continue;
    for (const band of grid.bands) {
      if (band.key === undefined) continue;
      const cards = band.ids.flatMap((id) => {
        const p = at.get(id);
        const s = sizes.get(id) ?? { w: NODE_W, h: NODE_H };
        return p ? [{ x: p.x, y: p.y, w: s.w, h: s.h }] : [];
      });
      if (cards.length === 0) continue;
      // y is up here (renderSvg flips), so the title band inflates the TOP,
      // which is the larger y.
      const x0 = Math.min(...cards.map((c) => c.x - c.w / 2)) - BAND_PAD;
      const x1 = Math.max(...cards.map((c) => c.x + c.w / 2)) + BAND_PAD;
      const y0 = Math.min(...cards.map((c) => c.y - c.h / 2)) - BAND_PAD;
      const y1 = Math.max(...cards.map((c) => c.y + c.h / 2)) + TITLE;
      const clamped = clampInside({ x0, x1, y0, y1 }, box);
      added.push({
        title: band.key,
        id: `${box.id}/${band.key}`,
        depth: (box.depth ?? 0) + 1,
        x: (clamped.x0 + clamped.x1) / 2,
        y: (clamped.y0 + clamped.y1) / 2,
        w: clamped.x1 - clamped.x0,
        h: clamped.y1 - clamped.y0,
      });
    }
  }
  boxes.push(...added);
}

/** Padding between a band's cards and the box drawn around them. */
const BAND_PAD = 14;

/** Padding round a nested box's cards (#564): dagre's cluster margins as
 * pinhole 0.5.0 lays a subgroup out, measured on a GitHub Actions estate. The
 * top one holds the box's title. Using pinhole's own numbers means a nested box
 * that nothing moved is drawn again exactly where pinhole put it. */
const NEST_PAD_X = 50;
const NEST_PAD_Y = 36;
/** Between a member box's edge and a box nested in it, as pinhole leaves it;
 * the top one holds the member's own title. */
const NEST_OUTER = 36;

/** The subgroups pinhole drew as top-level boxes because none of their cards
 * sits in a member box (pinhole#125's fallback). */
function topLevelSubgroups(boxes: GroupBox[] | undefined, subgroups: Record<string, string[]> | undefined): Record<string, string[]> {
  if (!subgroups) return {};
  return Object.fromEntries(
    (boxes ?? []).flatMap((b) => (b.parent === undefined && b.id !== undefined && subgroups[b.id] ? [[b.id, subgroups[b.id]!] as const] : [])),
  );
}

/**
 * Draw each nested box (pinhole 0.5.0's `GroupBox.parent`, #564) again around
 * where its cards are now.
 *
 * `packBoxComponents` re-lays a member's cards and `packMemberBoxes` moves a
 * member's block, and both leave the nested boxes where dagre put them. The
 * other way to keep them would be to move each nested box by its parent's
 * offset, which holds for the rigid move and fails for the re-lay, where the
 * cards inside one member move by different amounts. Rebuilding from the cards
 * holds for both, and with pinhole's own padding it gives back pinhole's rect
 * for a box nothing moved.
 *
 * A nested box's cards are its subgroup's members that its parent box owns
 * (the last box to list a card owns it, as pinhole's `setParent` does).
 * `only` limits the pass to the boxes inside one member. The padding is the
 * same on every side, so this works in either the y-up or the y-down frame.
 */
function fitNestedBoxes(
  layout: RadialLayout & { groups?: GroupBox[] },
  ir: GraphIR,
  boxes: Readonly<Record<string, readonly string[]>>,
  subgroups: Readonly<Record<string, readonly string[]>>,
  only?: string,
): void {
  const at = new Map(layout.nodes.map((n) => [n.id, n]));
  const ownerOf = new Map<string, string>();
  for (const [key, ids] of Object.entries(boxes)) for (const id of ids) if (at.has(id)) ownerOf.set(id, key);
  const sizes = footprints(ir);
  for (const box of layout.groups ?? []) {
    if (box.parent === undefined || box.id === undefined || (only !== undefined && box.parent !== only)) continue;
    const cards = (subgroups[box.id] ?? []).flatMap((id) => {
      const p = at.get(id);
      if (!p || ownerOf.get(id) !== box.parent) return [];
      const s = sizes.get(id) ?? { w: NODE_W, h: NODE_H };
      return [{ x: p.x, y: p.y, w: s.w, h: s.h }];
    });
    if (!cards.length) continue;
    const x0 = Math.min(...cards.map((c) => c.x - c.w / 2)) - NEST_PAD_X;
    const x1 = Math.max(...cards.map((c) => c.x + c.w / 2)) + NEST_PAD_X;
    const y0 = Math.min(...cards.map((c) => c.y - c.h / 2)) - NEST_PAD_Y;
    const y1 = Math.max(...cards.map((c) => c.y + c.h / 2)) + NEST_PAD_Y;
    box.x = (x0 + x1) / 2;
    box.y = (y0 + y1) / 2;
    box.w = x1 - x0;
    box.h = y1 - y0;
  }
}

/** A rect pulled inside its parent box, leaving the parent's own title row
 * clear. Never grows the rect, so a band that already fits is untouched. */
function clampInside(r: { x0: number; x1: number; y0: number; y1: number }, box: GroupBox): { x0: number; x1: number; y0: number; y1: number } {
  const inset = 6;
  const left = box.x - box.w / 2 + inset;
  const right = box.x + box.w / 2 - inset;
  const bottom = box.y - box.h / 2 + inset;
  const top = box.y + box.h / 2 - TITLE; // the member's own title row
  return {
    x0: Math.max(r.x0, left),
    x1: Math.min(r.x1, right),
    y0: Math.max(r.y0, bottom),
    y1: Math.min(r.y1, top),
  };
}

/**
 * Paint a BANDED graph — a ranking, not a topology — as stacked, titled panels
 * with their members in a grid. The carve lens (#252) is the case: a peelability
 * report is a ranked list in three bands, and (until chant#1636 publishes the
 * boundary edge lists) it arrives with no edges at all.
 *
 * It needs its own layout because dagre has nothing to work with here. Every
 * node is its own connected component, so they all land in rank 0 and stretch
 * out along a single row: the eight-resource sample estate laid out 2433px wide
 * and 316 tall, and a 150-resource estate 40680 x 316 — a picture no viewport
 * can show. Grid-wrapping inside each band keeps the whole thing near a screen's
 * aspect at any size, and stacking the bands top-to-bottom makes the graph read
 * in the same order the report's own console output does.
 *
 * Groups come from `ir.groups.byStack` in insertion order, so the caller decides
 * the band order. Each panel is tinted with its members' shared `attrs._status`
 * when they agree, which is how the band colour reaches the panel border and its
 * title as well as the cards. Any node no group claims lands in a trailing
 * panel rather than vanishing.
 */
export function renderBanded(ir: GraphIR, opts: { theme?: string } = {}): RenderResult {
  const plan = bandedPlan(ir, (ir.groups.byStack ?? {}) as Record<string, string[]>);
  const height = plan.height;
  const layout: Layout = {
    width: plan.width,
    height,
    nodes: plan.placed.map((p) => ({ id: p.id, x: p.x, y: height - p.y })),
  };
  const svg = renderSvg(ir, layout, {
    fit: true,
    hideTitle: true,
    groups: plan.boxes.map((b) => ({ ...b, y: height - b.y })),
    ...(opts.theme ? { theme: opts.theme as never } : {}),
  });
  return { svg };
}

/**
 * The dots preview's card view (#712): every card in one titled box, in the
 * order given (unit order, so a team's cards sit together), wrapped into a
 * landscape grid. The browser seeds each dot from where its card is painted
 * here, so the order is what makes the card-to-dot morph read.
 */
export function renderGrid(irIn: GraphIR, order: readonly string[], title: string, opts: { theme?: string } = {}): RenderResult {
  // The cards say their address and what the box does not, as every member box's cards do (#393 item 9).
  const face = cardFaces(irIn, { [title]: [...order] });
  const ir = face.ir;
  const shown = (id: string) => face.display.get(id) ?? id;
  const size = footprints(ir, face.overrides);
  const ids = order.map(shown).filter((id) => size.has(id));
  const cellW = Math.max(NODE_W, ...ids.map((id) => size.get(id)!.w));
  const cellH = Math.max(NODE_H, ...ids.map((id) => size.get(id)!.h));
  const cols = Math.max(1, Math.round(Math.sqrt((ids.length * (cellH + GAP) * 1.7) / (cellW + GAP))));
  const rows = Math.ceil(ids.length / cols);
  const boxW = cols * cellW + (cols - 1) * GAP + PAD * 2;
  const boxH = TITLE + PAD + rows * cellH + (rows - 1) * GAP + PAD;
  const height = boxH;
  const nodes = ids.map((id, i) => ({
    id,
    x: PAD + (i % cols) * (cellW + GAP) + cellW / 2,
    y: height - (TITLE + PAD + Math.floor(i / cols) * (cellH + GAP) + cellH / 2),
  }));
  const svg = renderSvg(ir, { width: boxW, height, nodes } as Layout, {
    fit: true,
    hideTitle: true,
    overrides: face.overrides,
    groups: [{ id: title, title, x: boxW / 2, y: height - boxH / 2, w: boxW, h: boxH }],
    ...(opts.theme ? { theme: opts.theme as never } : {}),
  });
  return { svg: face.restore(svg) };
}

// Shared metrics for the banded grid and the estate frame that wraps it.
const GAP = 28; // between cards
const PAD = 24; // panel inner padding
const TITLE = 34; // panel title band (pinhole draws its title at y + 23)
const BAND_GAP = 26; // between panels
const MEMBER_GAP = 48; // between the estate's member boxes

/** The banded grid, before it becomes a picture: positions and panel boxes in
 * y-DOWN coordinates (first band on top, the way the ranking reads) with a
 * local (0,0) origin, so a caller can either flip and paint it as-is
 * (`renderBanded`) or offset it into a larger composition first
 * (`renderCarveEstate`). */
interface BandedPlan {
  placed: Array<{ id: string; x: number; y: number }>;
  boxes: GroupBox[];
  width: number;
  height: number;
}

function bandedPlan(ir: GraphIR, bands: Record<string, string[]>): BandedPlan {
  const size = footprints(ir);
  const dims = (id: string) => size.get(id) ?? { w: NODE_W, h: NODE_H };

  // A uniform cell keeps the grid a grid (cards centre in their cell), and a
  // uniform panel width stacks the bands as an aligned column.
  const ids = ir.nodes.map((n) => n.id);
  const cellW = Math.max(NODE_W, ...ids.map((id) => dims(id).w));
  const cellH = Math.max(NODE_H, ...ids.map((id) => dims(id).h));
  // Aim at a landscape picture rather than a square one — the graph pane is
  // wider than it is tall once the side panel takes its share.
  const cols = Math.max(1, Math.round(Math.sqrt((ids.length * (cellH + GAP) * 2) / (cellW + GAP))));
  const contentW = cols * cellW + (cols - 1) * GAP;
  const panelW = contentW + PAD * 2;

  // Nodes no band claims still get drawn — a renderer that silently drops a node
  // is worse than one that shows an unlabelled panel.
  const claimed = new Set(Object.values(bands).flat());
  const orphans = ids.filter((id) => !claimed.has(id));
  const panels: Array<[string, string[]]> = [
    ...Object.entries(bands).map(([title, members]) => [title, members.filter((id) => size.has(id))] as [string, string[]]),
    ...(orphans.length ? ([["unbanded", orphans]] as Array<[string, string[]]>) : []),
  ].filter(([, members]) => members.length > 0);

  const statusOf = new Map(ir.nodes.map((n) => [n.id, n.attrs?._status as Status | undefined]));
  const placed: Array<{ id: string; x: number; y: number }> = [];
  const boxes: GroupBox[] = [];
  let top = 0;
  for (const [title, members] of panels) {
    const rows = Math.ceil(members.length / cols);
    const panelH = TITLE + PAD + rows * cellH + (rows - 1) * GAP + PAD;
    members.forEach((id, i) => {
      placed.push({
        id,
        x: PAD + (i % cols) * (cellW + GAP) + cellW / 2,
        y: top + TITLE + PAD + Math.floor(i / cols) * (cellH + GAP) + cellH / 2,
      });
    });
    // Tint only when the band speaks with one voice — a mixed panel gets the
    // plain border rather than one member's colour standing for all of them.
    const statuses = new Set(members.map((id) => statusOf.get(id)));
    const status = statuses.size === 1 ? [...statuses][0] : undefined;
    boxes.push({ title, x: panelW / 2, y: top + panelH / 2, w: panelW, h: panelH, ...(status ? { status } : {}) });
    top += panelH + BAND_GAP;
  }
  return { placed, boxes, width: panelW, height: Math.max(1, top - BAND_GAP) };
}

/** The carve estate frame (#254): the banded peelability ranking inside a
 * titled Terraform member box, with the served demo's chant project in its own
 * box beside it — the estate view opens on a migration already half-done, and
 * the morph at the end of the walkthrough has somewhere to land.
 *
 * The composed IR is returned alongside the SVG because the caller serves it
 * to the SPA: app-side node ids are namespaced `<member>/<id>` (composeStacks'
 * convention) so they can never collide with a Terraform address, while the
 * ranked TF addresses keep their ids untouched — the morph's identity
 * continuity (#230 M2b) depends on the carved card keeping its id across
 * views. `groups.byStack` on the composed IR carries the bands plus the app
 * member, so the client's box matcher sees every box it is shown.
 *
 * `carved` (#230 M3) is the carve state manifests chant persisted — the
 * strangler-fig's memory. It decides which side of the estate a ranked address
 * draws on, so the picture is the same after a restart as it was before one;
 * see src/carve-manifest.ts. Absent (or empty) it is a no-op and this renders
 * exactly the #254 frame. */
export function renderCarveEstate(
  tfIr: GraphIR,
  appIr: GraphIR,
  opts: {
    tfTitle: string;
    appTitle: string;
    theme?: string;
    carved?: Map<string, CarveState>;
    shorten?: (path: string) => string;
    /** chant#2040: the real chant node each carve emitted, by Terraform address. */
    emitted?: Map<string, IRNode>;
  },
): RenderResult & { ir: GraphIR } {
  const staged = withCarveState(tfIr, appIr, opts);
  const comp = composeCarveEstate(staged.tf, staged.appNs, { ...opts, carvedTitle: staged.carvedTitle });
  const svg = renderSvg(comp.ir, comp.layout, {
    fit: true,
    hideTitle: true,
    groups: comp.boxes,
    ...(opts.theme ? { theme: opts.theme as never } : {}),
  });
  return { svg, ir: comp.ir };
}

/**
 * The manifest overlay, applied to both halves of the estate at once (#230 M3).
 *
 * Graduated addresses come out of the TF ranking and go into the chant box
 * keeping their Terraform address as their id — the same identity continuity
 * the morph relies on, which is what makes a restart show the card ALREADY in
 * the chant box rather than a different card in a similar place. Partial
 * carves stay in their band, repainted (src/carve-manifest.ts `splitCarveState`).
 *
 * The chant panel's title carries the progress read, because the panel is where
 * the estate already summarizes this member's contents. The denominator is the
 * ranking's own size BEFORE the split: a graduated resource left the ranking,
 * and counting it out of both halves would make the progress bar shrink as it
 * filled.
 */
function withCarveState(
  tfIr: GraphIR,
  appIr: GraphIR,
  opts: { appTitle: string; carved?: Map<string, CarveState>; shorten?: (path: string) => string; emitted?: Map<string, IRNode> },
): { tf: GraphIR; appNs: GraphIR; carvedTitle: string } {
  const states = opts.carved ?? new Map<string, CarveState>();
  const { tf, graduated } = splitCarveState(tfIr, states, {
    ...(opts.shorten ? { shorten: opts.shorten } : {}),
    ...(opts.emitted ? { emitted: opts.emitted } : {}),
  });
  const ns = namespaceAppIr(appIr, opts.appTitle);
  const progress = carveProgress(states.values(), tfIr.nodes.length);
  return {
    tf,
    appNs: { ...ns, nodes: [...ns.nodes, ...graduated] },
    carvedTitle: states.size ? `carved so far — ${progress.label}` : "carved so far",
  };
}

/** App-side node ids get the member prefix (`app/<id>`, composeStacks'
 * convention) so they can never collide with a Terraform address. The carved
 * nodes the morph moves INTO the app box deliberately skip this — they keep
 * their TF address, which is what makes the card glide instead of swap. */
function namespaceAppIr(appIr: GraphIR, appTitle: string): GraphIR {
  const prefix = `${appTitle.split(" ")[0]}/`;
  const appId = (id: string) => `${prefix}${id}`;
  return {
    ...appIr,
    nodes: appIr.nodes.map((n) => ({ ...n, id: appId(n.id) })),
    edges: appIr.edges.map((e) => ({ ...e, from: appId(e.from), to: appId(e.to) })),
    groups: {},
  };
}

/** One composed estate frame, render-ready: layout and boxes in renderSvg's
 * y-up plane — the same plane pinhole's `MorphView` reads, so a composition
 * serves both the static SVG and one morph view. */
interface EstateComposition {
  ir: GraphIR;
  layout: Layout;
  boxes: GroupBox[];
}

function composeCarveEstate(
  tfIr: GraphIR,
  appNs: GraphIR,
  opts: { tfTitle: string; appTitle: string; carvedTitle?: string },
): EstateComposition {
  const tfPlan = bandedPlan(tfIr, (tfIr.groups.byStack ?? {}) as Record<string, string[]>);
  // The app side reuses the banded grid as a single panel: same cell metrics
  // discipline, and the panel title says what these cards have in common —
  // plus the manifest-backed progress read when there is one (#230 M3).
  const appPlan = bandedPlan(appNs, { [opts.carvedTitle ?? "carved so far"]: appNs.nodes.map((n) => n.id) });

  // Two member boxes, top-aligned, TF on the left where the ranking's weight
  // is. Content sits inside each member at (PAD, TITLE + PAD).
  const memberH = (plan: BandedPlan) => TITLE + PAD + plan.height + PAD;
  const memberW = (plan: BandedPlan) => plan.width + PAD * 2;
  const appX0 = memberW(tfPlan) + MEMBER_GAP;
  const width = appX0 + memberW(appPlan);
  const height = Math.max(memberH(tfPlan), memberH(appPlan));

  const offset = (plan: BandedPlan, x0: number) => ({
    placed: plan.placed.map((p) => ({ id: p.id, x: x0 + PAD + p.x, y: TITLE + PAD + p.y })),
    boxes: plan.boxes.map((b) => ({ ...b, x: x0 + PAD + b.x, y: TITLE + PAD + b.y })),
  });
  const tf = offset(tfPlan, 0);
  const app = offset(appPlan, appX0);

  // Member boxes first so the inner band panels draw on top of them.
  const boxes: GroupBox[] = [
    { title: opts.tfTitle, x: memberW(tfPlan) / 2, y: memberH(tfPlan) / 2, w: memberW(tfPlan), h: memberH(tfPlan) },
    { title: opts.appTitle, x: appX0 + memberW(appPlan) / 2, y: memberH(appPlan) / 2, w: memberW(appPlan), h: memberH(appPlan) },
    ...tf.boxes,
    ...app.boxes,
  ];

  const ir: GraphIR = {
    nodes: [...tfIr.nodes, ...appNs.nodes],
    edges: [...tfIr.edges, ...appNs.edges],
    groups: {
      byStack: {
        ...((tfIr.groups.byStack ?? {}) as Record<string, string[]>),
        [opts.appTitle]: appNs.nodes.map((n) => n.id),
      },
    },
  };
  return {
    ir,
    layout: {
      width,
      height,
      nodes: [...tf.placed, ...app.placed].map((p) => ({ id: p.id, x: p.x, y: height - p.y })),
    },
    boxes: boxes.map((b) => ({ ...b, y: height - b.y })),
  };
}

/** The carve morph (#230 M2b): two estate frames — Terraform owns the carved
 * resource / chant owns it — as one self-contained morph artifact. The carved
 * card keeps its TF address in both views, so pinhole's FLIP glides it out of
 * its band and into the chant box while the boxes resize around it; the band
 * panels and both member boxes share titles across views, so they morph too.
 * (Morph badges are pinhole's neutral fill by design (#107), so the after view
 * marks ownership in the carved node's attrs — the inspector shows
 * `carved → chant` — rather than in the badge colour.) */
export function renderCarveMorph(
  tfIr: GraphIR,
  appIr: GraphIR,
  carved: string[],
  opts: {
    tfTitle: string;
    appTitle: string;
    title?: string;
    carved?: Map<string, CarveState>;
    shorten?: (path: string) => string;
  },
): string {
  // The BEFORE frame is the estate as it stands, manifests included (#230 M3):
  // a resource that graduated in a previous session is already in the chant box
  // when the morph opens, so the one card that moves is the one this morph is
  // about. Selecting an address that has already graduated is therefore a
  // no-movement morph — which is the truth, not a bug.
  const staged = withCarveState(tfIr, appIr, opts);
  const appNs = staged.appNs;
  // Both views keep the PLAIN panel title, not the progress one the estate
  // frame uses: a box morphs to the box with the same title, and a title that
  // counted the cards would read "N of M" in a frame showing N+1 of them and
  // break the FLIP into a swap. The progress read lives on the estate view.
  const morphOpts = { ...opts, carvedTitle: "carved so far" };
  const before = composeCarveEstate(staged.tf, appNs, morphOpts);

  const gone = new Set(carved);
  const bands = (staged.tf.groups.byStack ?? {}) as Record<string, string[]>;
  const bandsAfter: Record<string, string[]> = {};
  for (const [band, members] of Object.entries(bands)) {
    const left = members.filter((id) => !gone.has(id));
    if (left.length) bandsAfter[band] = left;
  }
  const tfAfter: GraphIR = {
    nodes: staged.tf.nodes.filter((n) => !gone.has(n.id)),
    edges: staged.tf.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)),
    groups: { byStack: bandsAfter },
  };
  const carvedNodes = staged.tf.nodes
    .filter((n) => gone.has(n.id))
    .map((n) => ({ ...n, attrs: { ...n.attrs, _status: "good", carve: "carved → chant" } }));
  const appAfter: GraphIR = { ...appNs, nodes: [...appNs.nodes, ...carvedNodes] };
  const after = composeCarveEstate(tfAfter, appAfter, morphOpts);

  const view = (name: string, comp: EstateComposition): MorphView => ({
    name,
    ir: comp.ir,
    layout: comp.layout,
    groups: comp.boxes,
  });
  return renderMorphHtml([view("Terraform owns it", before), view("chant owns it", after)], {
    title: opts.title ?? `carve morph — ${carved.join(", ")}`,
  });
}

/** One member of a move morph (#371): the box it draws as, and the graph in
 * it. `ir` node ids are the member's own (un-prefixed); the composition
 * prefixes them `<name>/<id>` the way composeStacks does, EXCEPT the moved
 * cards, which keep the id they had in their source member across both
 * frames — identity continuity is what makes the card glide. */
export interface MoveMorphMember {
  name: string;
  title: string;
  /** The panel title inside the box — the estate name, for a choudoufu member. */
  panel: string;
  ir: GraphIR;
}

export interface MoveMorphMove {
  address: string;
  from: string;
  to: string;
  newAddress?: string;
  /** The untaggable children that ride the parent's tag (`live-mv`'s
   * `followers[]`), drawn gliding with it. */
  followers?: string[];
}

/** N member boxes side by side, each holding one panel, in renderSvg's y-up
 * plane — the carve estate's two-box composition generalised (#371). */
function composeMembersEstate(members: Array<{ title: string; panel: string; ir: GraphIR }>): EstateComposition {
  const plans = members.map((m) => bandedPlan(m.ir, m.ir.nodes.length ? { [m.panel]: m.ir.nodes.map((n) => n.id) } : {}));
  const memberH = (plan: BandedPlan) => TITLE + PAD + Math.max(plan.height, NODE_H) + PAD;
  const memberW = (plan: BandedPlan) => Math.max(plan.width, NODE_W + PAD * 2) + PAD * 2;
  const x0s: number[] = [];
  let x = 0;
  for (const plan of plans) {
    x0s.push(x);
    x += memberW(plan) + MEMBER_GAP;
  }
  const width = Math.max(1, x - MEMBER_GAP);
  const height = Math.max(1, ...plans.map(memberH));
  const boxes: GroupBox[] = [];
  const placed: Array<{ id: string; x: number; y: number }> = [];
  members.forEach((m, i) => {
    const plan = plans[i]!;
    const x0 = x0s[i]!;
    boxes.push({ title: m.title, x: x0 + memberW(plan) / 2, y: memberH(plan) / 2, w: memberW(plan), h: memberH(plan) });
    for (const b of plan.boxes) boxes.push({ ...b, x: x0 + PAD + b.x, y: TITLE + PAD + b.y });
    for (const p of plan.placed) placed.push({ id: p.id, x: x0 + PAD + p.x, y: TITLE + PAD + p.y });
  });
  const ir: GraphIR = {
    nodes: members.flatMap((m) => m.ir.nodes),
    edges: members.flatMap((m) => m.ir.edges),
    groups: { byStack: Object.fromEntries(members.map((m) => [m.title, m.ir.nodes.map((n) => n.id)])) },
  };
  return {
    ir,
    layout: { width, height, nodes: placed.map((p) => ({ id: p.id, x: p.x, y: height - p.y })) },
    boxes: boxes.map((b) => ({ ...b, y: height - b.y })),
  };
}

/**
 * The move morph (#371): every member of the estate as a box, and the frame
 * after the plan's moves — each moved card (and its followers) in its
 * destination box, keeping the id it had, so pinhole's FLIP glides it across
 * while the boxes resize.
 *
 * A destination the plan names that no member serves is a box the split
 * spawns: it is absent from the first frame and present in the second, so
 * pinhole fades it in while the cards glide into it (a box keyed by title
 * that only one view holds fades in place). Its title says it is new; it
 * holds only the cards the plan moves into it, since nothing else about that
 * estate is on the picture. A move whose SOURCE is not served moves nothing:
 * there is no card to glide.
 */
/** The title of a box the split spawns, for an estate no member serves yet. */
export const spawnedBoxTitle = (estate: string): string => `${estate} — new estate`;

export function renderMoveMorph(members: MoveMorphMember[], moves: MoveMorphMove[], opts: { title?: string; estateOf?: (member: MoveMorphMember) => string } = {}): string {
  const estateOf = opts.estateOf ?? ((m: MoveMorphMember) => m.panel);
  const prefixed = members.map((m) => {
    const ns = (id: string) => `${m.name}/${id}`;
    return {
      ...m,
      ir: {
        ...m.ir,
        nodes: m.ir.nodes.map((n) => ({ ...n, id: ns(n.id) })),
        edges: m.ir.edges.map((e) => ({ ...e, from: ns(e.from), to: ns(e.to) })),
        groups: {},
      },
    };
  });
  const before = composeMembersEstate(prefixed);

  // After: lift each moved card (and followers) out of its source member and
  // drop it into the destination, same id, ownership repainted.
  const after = prefixed.map((m) => ({ ...m, ir: { ...m.ir, nodes: [...m.ir.nodes], edges: [...m.ir.edges] } }));
  type Box = (typeof after)[number];
  const spawned = new Map<string, Box>();
  const servedBox = (estate: string): Box | undefined => after.find((m) => ![...spawned.values()].includes(m) && estateOf(m) === estate);
  const destination = (estate: string): Box => {
    const served = servedBox(estate);
    if (served) return served;
    let box = spawned.get(estate);
    if (!box) {
      box = { name: `new:${estate}`, title: spawnedBoxTitle(estate), panel: `estate ${estate}`, ir: { nodes: [], edges: [], groups: {} } };
      spawned.set(estate, box);
      after.push(box);
    }
    return box;
  };
  for (const mv of moves) {
    const src = servedBox(mv.from);
    if (!src || !src.ir.nodes.some((n) => n.id === `${src.name}/${mv.address}`)) continue;
    const dst = destination(mv.to);
    if (src === dst) continue;
    const ids = new Set([mv.address, ...(mv.followers ?? [])].map((a) => `${src.name}/${a}`));
    const moving = src.ir.nodes.filter((n) => ids.has(n.id));
    if (!moving.length) continue;
    src.ir.nodes = src.ir.nodes.filter((n) => !ids.has(n.id));
    dst.ir.nodes.push(
      ...moving.map((n) => ({
        ...n,
        attrs: { ...n.attrs, _status: "good", moved: `${mv.from} → ${mv.to}${mv.newAddress ? ` as ${mv.newAddress}` : ""}` },
      })),
    );
  }
  const afterComp = composeMembersEstate(after);
  const view = (name: string, comp: EstateComposition): MorphView => ({ name, ir: comp.ir, layout: comp.layout, groups: comp.boxes });
  return renderMorphHtml([view("as the account stands", before), view("after the plan's moves", afterComp)], {
    title: opts.title ?? `move morph — ${moves.map((m) => m.address).join(", ")}`,
  });
}

/** Re-place a laid-out graph's nodes on concentric rings by dagre rank (the
 * layout's discrete Y levels), so a wide horizontal DAG becomes a compact radial
 * one. Each ring's radius grows enough to seat its nodes without crowding
 * (circumference ≥ total node width), and rank 0 sits at/near the centre.
 * Mutates `layout.X`/`layout.Y` in place; edges re-anchor to the new centres. */
interface RadialLayout {
  nodes: Array<{ id: string; x: number; y: number }>;
  width: number;
  height: number;
}

/** Typical card width/height — fallbacks when a node has no computed footprint
 * (radial arc capacity still uses the typical width as its packing unit). */
const NODE_W = 175;
const NODE_H = 104;

/** Per-node painted footprints for the fit layout — pinhole's own `cardSizes`,
 * the same source `layoutIr`/`renderSvg` size cards from. The packing passes
 * used to assume every card was NODE_W wide; with `fit: true` a long-titled
 * card grows to ~420px (a synthesized `release/<ns>/<name>` card, exactly the
 * nodes that arrive edgeless and get packed), so islands were shelved by a
 * width half their painted size and landed on their neighbours. */
/** The field overrides a display IR is painted with (#393 item 9's card
 * faces), remembered per IR object so every layout pass that measures a card
 * measures the card that will be painted — a card with fewer rows is shorter,
 * and a footprint taken without the overrides inflates every box past the
 * cards it holds. Set once by `renderGraph`; absent for every other IR. */
const faceOverrides = new WeakMap<GraphIR, Record<string, NodeOverride>>();

function footprints(ir: GraphIR, overrides: Record<string, NodeOverride> | undefined = faceOverrides.get(ir)): Map<string, { w: number; h: number }> {
  const sizes = cardSizes(ir, { fit: true, ...(overrides ? { overrides } : {}) });
  return new Map(Object.entries(sizes));
}

/** Pack a laid-out graph's disconnected components into compact shelves, so a few
 * unconnected islands don't string out far to the right of the main cluster
 * (dagre lays each connected component along its own row). Connected components
 * are found by union-find over the IR edges; each keeps its internal dagre layout
 * and is translated as a rigid block. Components are shelf-packed biggest-first
 * into a roughly square target width, so the main cluster anchors top-left and
 * the islands tuck in beside/below it. No-op for a single-component graph.
 * Mutates node x/y and the layout bounds; edges re-anchor to the new centres. */
function packComponents(layout: RadialLayout, ir: GraphIR): void {
  const nodes = layout.nodes;
  if (!Array.isArray(nodes) || nodes.length < 2) return;
  const idxOf = new Map(nodes.map((n, i) => [n.id, i]));
  const parent = nodes.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (const e of ir.edges) {
    const a = idxOf.get(e.from);
    const b = idxOf.get(e.to);
    if (a != null && b != null) parent[find(a)] = find(b);
  }
  const comps = new Map<number, RadialLayout["nodes"]>();
  nodes.forEach((n, i) => (comps.get(find(i)) ?? comps.set(find(i), []).get(find(i))!).push(n));
  if (comps.size < 2) return; // a single connected component — dagre is already compact

  // Bounding box per component — each card centre padded by half its own
  // PAINTED footprint, not a one-size constant (see `footprints`).
  const size = footprints(ir);
  const halfW = (n: { id: string }) => (size.get(n.id)?.w ?? NODE_W) / 2;
  const halfH = (n: { id: string }) => (size.get(n.id)?.h ?? NODE_H) / 2;
  const boxes = [...comps.values()].map((ns) => {
    const minX = Math.min(...ns.map((n) => n.x - halfW(n)));
    const minY = Math.min(...ns.map((n) => n.y - halfH(n)));
    return {
      ns,
      minX,
      minY,
      w: Math.max(...ns.map((n) => n.x + halfW(n))) - minX,
      h: Math.max(...ns.map((n) => n.y + halfH(n))) - minY,
    };
  });
  boxes.sort((a, b) => b.w * b.h - a.w * a.h); // biggest cluster first (anchors top-left)

  const gap = 56;
  const totalArea = boxes.reduce((s, b) => s + (b.w + gap) * (b.h + gap), 0);
  const targetW = Math.max(boxes[0].w, Math.sqrt(totalArea) * 1.3); // roughly square
  let shelfX = 0;
  let shelfY = 0;
  let shelfH = 0;
  for (const b of boxes) {
    if (shelfX > 0 && shelfX + b.w > targetW) {
      shelfX = 0;
      shelfY += shelfH + gap;
      shelfH = 0;
    }
    const dx = shelfX - b.minX;
    const dy = shelfY - b.minY;
    for (const n of b.ns) {
      n.x += dx;
      n.y += dy;
    }
    shelfX += b.w + gap;
    shelfH = Math.max(shelfH, b.h);
  }

  // Shift to positive coords + reset bounds so renderSvg's viewBox wraps it —
  // card EDGES, not centres, so a wide fitted card doesn't clip at the border.
  const minX = Math.min(...nodes.map((n) => n.x - halfW(n)));
  const minY = Math.min(...nodes.map((n) => n.y - halfH(n)));
  const pad = 60;
  for (const n of nodes) {
    n.x = n.x - minX + pad;
    n.y = n.y - minY + pad;
  }
  layout.width = Math.max(...nodes.map((n) => n.x + halfW(n))) + pad;
  layout.height = Math.max(...nodes.map((n) => n.y + halfH(n))) + pad;
}

/** Wrap a composed estate's member boxes into rows (#296). Dagre's compound
 * layout strings the (mostly disjoint) member clusters out along one horizontal
 * band, so an 11-member estate came back `viewBox="0 0 45631 316"` — an
 * unreadable ribbon. Each member box plus its nodes moves as a rigid block:
 * blocks keep the composed order (composeStacks' insertion order, the order the
 * caller chose) and wrap into shelves aimed at a roughly square canvas — the
 * same target-width idiom as `packComponents`, minus its biggest-first sort,
 * because here the reading order IS the order. Nodes no member claims
 * (estate.ts's unjoined runtime nodes) pack after the members, one block per
 * connected component. Fewer than four members stay one band: a pair of boxes
 * side by side is already readable, and the pre-#296 pictures shouldn't move.
 * Mutates node/box x/y and the layout bounds; renderSvg routes edges from node
 * centres, so cross-member edges re-anchor on their own. */
function packMemberBoxes(layout: RadialLayout & { groups?: GroupBox[] }, ir: GraphIR, members: Record<string, string[]>): void {
  // A nested box (`parent`, #564) is not a block: it rides inside its member's
  // block, and `fitNestedBoxes` draws it again once the blocks have moved.
  const allBoxes = layout.groups ?? [];
  const boxes = allBoxes.filter((b) => b.parent === undefined);
  if (boxes.length < 4) return;
  const nodes = layout.nodes;
  const size = footprints(ir);
  const halfW = (n: { id: string }) => (size.get(n.id)?.w ?? NODE_W) / 2;
  const halfH = (n: { id: string }) => (size.get(n.id)?.h ?? NODE_H) / 2;

  // Work in screen space (y-down) so the shelves read top-to-bottom once
  // renderSvg flips y; flipped back against the NEW height at the end.
  for (const n of nodes) n.y = layout.height - n.y;
  for (const b of boxes) b.y = layout.height - b.y;

  // One rigid block per member box: the box rect unioned with its members'
  // painted card rects (they should already sit inside, but a card that leaks
  // must not land on a neighbour).
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // Same ownership rule the layout used: a node listed by two boxes belongs to
  // the LAST that claims it (pinhole's `setParent`, see src/edgeless.ts). A
  // served Terraform directory lists its cards twice — once as the member, once
  // under the root that really holds them — so without this the member's BLOCK
  // was the union of every card in the picture, every other box nested inside
  // it, and the shelf packing had one block to place and nothing to do. That
  // is waterpark's 15833 x 1164 at detail 2.
  const ownerOf = new Map<string, string>();
  for (const [key, ids] of Object.entries(members)) for (const id of ids) if (byId.has(id)) ownerOf.set(id, key);
  const claimed = new Set<string>();
  interface Block {
    ns: RadialLayout["nodes"];
    box?: GroupBox;
    minX: number;
    minY: number;
    w: number;
    h: number;
  }
  const blocks: Block[] = boxes.map((box) => {
    const key = box.id ?? box.title;
    const ns = (members[key] ?? members[box.title] ?? []).filter((id) => ownerOf.get(id) === key || ownerOf.get(id) === undefined).flatMap((id) => byId.get(id) ?? []);
    for (const n of ns) claimed.add(n.id);
    let minX = box.x - box.w / 2;
    let maxX = box.x + box.w / 2;
    let minY = box.y - box.h / 2;
    let maxY = box.y + box.h / 2;
    for (const n of ns) {
      minX = Math.min(minX, n.x - halfW(n));
      maxX = Math.max(maxX, n.x + halfW(n));
      minY = Math.min(minY, n.y - halfH(n));
      maxY = Math.max(maxY, n.y + halfH(n));
    }
    return { ns, box, minX, minY, w: maxX - minX, h: maxY - minY };
  });

  // Unjoined nodes: connected components among themselves (same union-find as
  // packComponents), appended after the members in first-appearance order.
  const rest = nodes.filter((n) => !claimed.has(n.id));
  if (rest.length) {
    const idxOf = new Map(rest.map((n, i) => [n.id, i]));
    const parent = rest.map((_, i) => i);
    const find = (x: number): number => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    for (const e of ir.edges) {
      const a = idxOf.get(e.from);
      const b = idxOf.get(e.to);
      if (a != null && b != null) parent[find(a)] = find(b);
    }
    const comps = new Map<number, RadialLayout["nodes"]>();
    rest.forEach((n, i) => (comps.get(find(i)) ?? comps.set(find(i), []).get(find(i))!).push(n));
    for (const ns of comps.values()) {
      const minX = Math.min(...ns.map((n) => n.x - halfW(n)));
      const minY = Math.min(...ns.map((n) => n.y - halfH(n)));
      blocks.push({
        ns,
        minX,
        minY,
        w: Math.max(...ns.map((n) => n.x + halfW(n))) - minX,
        h: Math.max(...ns.map((n) => n.y + halfH(n))) - minY,
      });
    }
  }

  // Shelf-pack in order, wrapping at a roughly square target width (never
  // narrower than the widest member — a single box can't wrap).
  const totalArea = blocks.reduce((s, b) => s + (b.w + MEMBER_GAP) * (b.h + MEMBER_GAP), 0);
  const targetW = Math.max(Math.max(...blocks.map((b) => b.w)), Math.sqrt(totalArea) * 1.3);
  let shelfX = 0;
  let shelfY = 0;
  let shelfH = 0;
  let maxX = 0;
  let maxY = 0;
  for (const b of blocks) {
    if (shelfX > 0 && shelfX + b.w > targetW) {
      shelfX = 0;
      shelfY += shelfH + MEMBER_GAP;
      shelfH = 0;
    }
    const dx = shelfX - b.minX;
    const dy = shelfY - b.minY;
    for (const n of b.ns) {
      n.x += dx;
      n.y += dy;
    }
    if (b.box) {
      b.box.x += dx;
      b.box.y += dy;
    }
    maxX = Math.max(maxX, shelfX + b.w);
    maxY = Math.max(maxY, shelfY + b.h);
    shelfX += b.w + MEMBER_GAP;
    shelfH = Math.max(shelfH, b.h);
  }

  // The packed bounds become the canvas, and everything flips back to the
  // y-up plane renderSvg expects.
  layout.width = maxX;
  layout.height = maxY;
  for (const n of nodes) n.y = maxY - n.y;
  for (const b of boxes) b.y = maxY - b.y;
}

/** The widest a box may lie before {@link packBoxComponents} takes it apart —
 * #393's own ceiling for the whole picture, applied per box. A box already
 * under it is left exactly as dagre laid it, which is what keeps every small
 * estate in the suite byte-identical. */
const BOX_ASPECT_MAX = 4;

/** Between two of a box's connected components, and between two of its bands. */
const COMPONENT_GAP = 56;

/** How far from {@link ROW_ASPECT} a laid-out block reads, as a ratio in both
 * directions — 40:1 and 1:40 are the same distance from 2.4:1. */
function offAspect(l: { width: number; height: number }): number {
  const a = l.width / Math.max(l.height, 1);
  return a > ROW_ASPECT ? a / ROW_ASPECT : ROW_ASPECT / Math.max(a, 1e-6);
}

/** Past this much off-aspect — either way — a component's ranks have stopped
 * paying for the width they cost, and it wraps into a grid instead. Three is a
 * shape a person still reads as a picture; a 40-way fan is 8 times worse than
 * that in both orientations. */
const GRID_COMPONENT = 3;

/**
 * A component's cards in a grid, in the order its ranks put them — the same
 * answer {@link withRowChains} gives a box whose cards no rank orders, one
 * level down. Returns y-DOWN local coordinates and the block's size.
 *
 * Reading order is rank then position within it, so the hub of a fan lands in
 * the run of its own leaves rather than a screen away from them, and the
 * component's edges are drawn over the grid rather than deciding it.
 */
function gridComponent(
  one: RadialLayout,
  sizes: ReadonlyMap<string, { w: number; h: number }>,
): { local: Map<string, { x: number; y: number }>; w: number; h: number } {
  const order = [...one.nodes].sort((a, b) => b.y - a.y || a.x - b.x); // y is up here: the top rank first
  const cell = order.reduce(
    (m, n) => {
      const s = sizes.get(n.id) ?? { w: NODE_W, h: NODE_H };
      return { w: Math.max(m.w, s.w), h: Math.max(m.h, s.h) };
    },
    { w: NODE_W, h: NODE_H },
  );
  const sep = { x: 48, y: 60 };
  const cols = rowColumns(order.length, cell, sep);
  const local = new Map<string, { x: number; y: number }>();
  order.forEach((n, i) => {
    local.set(n.id, {
      x: (i % cols) * (cell.w + sep.x) + cell.w / 2,
      y: Math.floor(i / cols) * (cell.h + sep.y) + cell.h / 2,
    });
  });
  const rows = Math.ceil(order.length / cols);
  return { local, w: Math.min(cols, order.length) * (cell.w + sep.x) - sep.x, h: rows * (cell.h + sep.y) - sep.y };
}

/**
 * Pack a BOX's connected components into shelves, and resize the box around
 * them (#393 item 1's layout half).
 *
 * src/edgeless.ts wraps a box whose cards reference nothing; this is the case
 * its header named and did not answer — a box with plenty of real edges whose
 * components dagre then lays side by side on a handful of ranks. `terralith-4`
 * became exactly that the moment its 266 intra-estate edges arrived: 47
 * clusters (a role, its inline policy, its managed and custom attachments, its
 * instance profile) strung out along three ranks, 110996 x 628. waterpark's
 * `prod` root at detail 3 is the same shape and was measured at 15.1:1 before
 * this existed.
 *
 * The move is `packComponents`', one box at a time and in the box's own local
 * frame, plus the box resize that pass does not need because it owns the whole
 * canvas. Components are shelf-packed to {@link ROW_ASPECT}, in BANDS — a
 * choudoufu module instance's cards keep their own contiguous rows, so the
 * sub-boxes #393 B draws survive the arrival of edges rather than vanishing
 * with the wrap that used to produce them. The returned grids are what
 * {@link addBandBoxes} draws those from, in exactly the shape
 * {@link withRowChains} returns.
 *
 * A box is left alone unless all three hold: it holds at least
 * {@link ROW_MIN_CARDS} cards, it lies wider than {@link BOX_ASPECT_MAX}, and
 * its cards fall into more than one component. One connected component IS the
 * structure dagre ranked, and re-shelving it would break the reading order the
 * edges gave it.
 */
function packBoxComponents(
  layout: RadialLayout & { groups?: GroupBox[] },
  ir: GraphIR,
  boxes: Readonly<Record<string, readonly string[]>>,
  bandOf?: (id: string) => string | undefined,
  subgroups?: Readonly<Record<string, readonly string[]>>,
): Map<string, RowGrid> {
  const grids = new Map<string, RowGrid>();
  const groupBoxes = layout.groups ?? [];
  const nodes = layout.nodes;
  if (!groupBoxes.length || !Array.isArray(nodes) || nodes.length < 2) return grids;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const boxByKey = new Map(groupBoxes.flatMap((b) => (b.id === undefined ? [] : [[b.id, b] as const])));
  // The same ownership rule the layout used and `withRowChains` reads: a node
  // listed by two boxes belongs to the LAST that claims it (pinhole's
  // `setParent`), which is what stops a served Terraform directory's member box
  // from claiming every card its root boxes really hold.
  const ownerOf = new Map<string, string>();
  for (const [key, ids] of Object.entries(boxes)) for (const id of ids) if (byId.has(id)) ownerOf.set(id, key);

  const size = footprints(ir);
  const halfW = (n: { id: string }): number => (size.get(n.id)?.w ?? NODE_W) / 2;
  const halfH = (n: { id: string }): number => (size.get(n.id)?.h ?? NODE_H) / 2;

  // Screen space (y-down) so the shelves read top-to-bottom once renderSvg
  // flips y — `packMemberBoxes` works the same way, for the same reason.
  for (const n of nodes) n.y = layout.height - n.y;
  for (const b of groupBoxes) b.y = layout.height - b.y;
  let packed = false;

  for (const [key, ids] of Object.entries(boxes)) {
    const box = boxByKey.get(key);
    if (!box) continue;
    const own = ids.filter((id) => ownerOf.get(id) === key).flatMap((id) => byId.get(id) ?? []);
    if (own.length < ROW_MIN_CARDS || box.h <= 0 || box.w / box.h <= BOX_ASPECT_MAX) continue;

    // Connected components among this box's OWN cards — union-find over the
    // edges with both ends inside it, the same pass `packComponents` runs over
    // the whole canvas.
    const idxOf = new Map(own.map((n, i) => [n.id, i]));
    const parent = own.map((_, i) => i);
    const find = (x: number): number => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    for (const e of ir.edges) {
      const a = idxOf.get(e.from);
      const b = idxOf.get(e.to);
      if (a !== undefined && b !== undefined) parent[find(a)] = find(b);
    }
    // A pipeline nested in this box (#564) is one block whatever its edges say,
    // so its box can be drawn round it without taking in another pipeline.
    for (const ids of Object.values(subgroups ?? {})) {
      const inside = ids.flatMap((id) => idxOf.get(id) ?? []);
      for (const i of inside.slice(1)) parent[find(i)] = find(inside[0]!);
    }
    const comps = new Map<number, RadialLayout["nodes"]>();
    own.forEach((n, i) => (comps.get(find(i)) ?? comps.set(find(i), []).get(find(i))!).push(n));
    if (comps.size < 2) continue;

    // Each component RE-LAID on its own, and this is the part that cannot be
    // skipped. `packComponents` translates a component as a rigid block out of
    // the layout it is given, which assumes dagre kept each one to itself.
    // Inside a cluster it does not: measured on `terralith-4`'s 42 components,
    // a six-card cluster's bounding box spanned 46598 units because the other
    // 41 were interleaved through its ranks. One dagre call per component (the
    // components are 1 to 20 cards; 42 of them cost ~40ms) gives each a tight
    // box that a shelf can actually place.
    const nodeById = new Map(ir.nodes.map((n) => [n.id, n]));
    const laid = new Map<number, { local: Map<string, { x: number; y: number }>; w: number; h: number; ns: RadialLayout["nodes"] }>();
    for (const [root, ns] of comps) {
      const inside = new Set(ns.map((n) => n.id));
      const sub: GraphIR = {
        nodes: ns.flatMap((n) => nodeById.get(n.id) ?? []),
        edges: ir.edges.filter((e) => inside.has(e.from) && inside.has(e.to)),
        groups: {},
      };
      // The pipelines in this component keep their clusters (#564), so dagre
      // leaves the room between them that their boxes are drawn in.
      const nest = Object.fromEntries(
        Object.entries(subgroups ?? {}).flatMap(([k, ids]) => {
          const mine = ids.filter((id) => inside.has(id));
          return mine.length ? [[k, mine] as const] : [];
        }),
      );
      const nests = Object.keys(nest).length > 0;
      let one = layoutIr(sub, { fit: true, ...(nests ? { groups: nest } : {}) }) as unknown as RadialLayout;
      // A star turned on its side. `terralith-4`'s DNS fan is one zone and 40
      // records on a single rank: 19564 units of card in a 400-tall strip, and
      // one component that wide sets the shelf's width for all 42. `rankdir`
      // is the one lever pinhole exposes (src/edgeless.ts's header) and here it
      // applies — to a component, not to a box. Taken only when the sideways
      // layout reads closer to {@link ROW_ASPECT} than the upright one does,
      // measured as a ratio either way so 40:1 and 1:40 are equally bad.
      let turned = false;
      if (one.width > one.height * BOX_ASPECT_MAX) {
        const sideways = layoutIr(sub, { fit: true, rankdir: "LR", ...(nests ? { groups: nest } : {}) }) as unknown as RadialLayout;
        if (offAspect(sideways) < offAspect(one)) {
          one = sideways;
          turned = true;
        }
      }
      // …and a star is a strip whichever way it is turned: the DNS fan is
      // 19564 x 400 upright and 900 x 10046 on its side, and the second is no
      // more readable than the first — it just makes the box tall instead of
      // wide. Past {@link GRID_COMPONENT} off-aspect the ranks stop being worth
      // keeping and the component wraps into a grid, which is the answer
      // src/edgeless.ts already gives for cards no rank orders. Its edges are
      // then drawn over the grid rather than by it.
      // Local coordinates are y-DOWN, the frame this pass shelves in. A grid
      // would mix one pipeline's cards in with the next, so a component that
      // holds a pipeline keeps its ranks.
      const grid = !nests && offAspect(one) > GRID_COMPONENT;
      if (turned && !grid) {
        const cards = sidewaysCards.get(layout) ?? new Map<string, string>();
        if (!nests) orderColumns(one.nodes, sub.edges, (id) => size.get(id)?.h ?? NODE_H);
        for (const n of ns) cards.set(svgId(n.id), `${key}\u0000${root}`);
        sidewaysCards.set(layout, cards);
      }
      const placed =
        grid
          ? gridComponent(one, size)
          : { local: new Map(one.nodes.map((n) => [n.id, { x: n.x, y: one.height - n.y }] as const)), w: one.width, h: one.height };
      laid.set(root, { ...placed, ns });
    }

    // A component's band is its first card's — a module instance is a scope, so
    // a reference inside one cannot leave it and a component never straddles
    // two. The remainder (no band) sorts first, then the bands in
    // first-appearance order: the same rule `bandsOf` follows in src/edgeless.ts,
    // so a wrapped box and a packed one read alike.
    const order: (string | undefined)[] = [undefined];
    const banded = new Map<string | undefined, (typeof laid extends Map<number, infer V> ? V : never)[]>([[undefined, []]]);
    for (const c of laid.values()) {
      const band = bandOf?.(c.ns[0].id);
      if (!banded.has(band)) {
        banded.set(band, []);
        order.push(band);
      }
      banded.get(band)!.push(c);
    }

    const all = [...laid.values()];
    const area = all.reduce((s, c) => s + (c.w + COMPONENT_GAP) * (c.h + COMPONENT_GAP), 0);
    const targetW = Math.max(Math.max(...all.map((c) => c.w)), Math.sqrt(area * ROW_ASPECT));

    // The box's own origin, so the packed block lands where the box already is
    // and every other box on the canvas stays put. The title row is the box's,
    // and no card may sit in it.
    // A component laid out with its pipeline clusters already holds their
    // padding, so the nested boxes start at the origin and the member's own
    // margin goes outside them (#564).
    const holdsNested = groupBoxes.some((b) => b.parent === key);
    const originX = box.x - box.w / 2 + (holdsNested ? NEST_OUTER : BAND_PAD);
    const originY = box.y - box.h / 2 + (holdsNested ? NEST_OUTER : TITLE);
    let shelfX = 0;
    let shelfY = 0;
    let shelfH = 0;
    const bands: RowBand[] = [];
    for (const band of order) {
      const list = banded.get(band);
      if (!list?.length) continue;
      // Every band starts its own row, so its cards are the contiguous
      // rectangle `addBandBoxes` draws a sub-box around.
      if (shelfH > 0) {
        shelfX = 0;
        shelfY += shelfH + COMPONENT_GAP;
        shelfH = 0;
      }
      const ids: string[] = [];
      for (const c of list) {
        if (shelfX > 0 && shelfX + c.w > targetW) {
          shelfX = 0;
          shelfY += shelfH + COMPONENT_GAP;
          shelfH = 0;
        }
        for (const n of c.ns) {
          const at = c.local.get(n.id);
          if (!at) continue;
          n.x = originX + shelfX + at.x;
          n.y = originY + shelfY + at.y;
          ids.push(n.id);
        }
        shelfX += c.w + COMPONENT_GAP;
        shelfH = Math.max(shelfH, c.h);
      }
      bands.push({ key: band, ids });
    }

    // The box is now whatever its cards occupy, plus its padding and its title,
    // and whatever the boxes nested in it now take (#564). Those are drawn
    // again around the cards just placed; this frame is y-down, and their
    // padding is the same on every side, so the frame does not matter.
    if (subgroups) fitNestedBoxes(layout, ir, boxes, subgroups, key);
    const inner = groupBoxes.filter((b) => b.parent === key);
    let x0 = Math.min(...own.map((n) => n.x - halfW(n))) - BAND_PAD;
    let x1 = Math.max(...own.map((n) => n.x + halfW(n))) + BAND_PAD;
    let y0 = Math.min(...own.map((n) => n.y - halfH(n))) - TITLE;
    let y1 = Math.max(...own.map((n) => n.y + halfH(n))) + BAND_PAD;
    for (const b of inner) {
      x0 = Math.min(x0, b.x - b.w / 2 - NEST_OUTER);
      x1 = Math.max(x1, b.x + b.w / 2 + NEST_OUTER);
      y0 = Math.min(y0, b.y - b.h / 2 - NEST_OUTER);
      y1 = Math.max(y1, b.y + b.h / 2 + NEST_OUTER);
    }
    box.x = (x0 + x1) / 2;
    box.y = (y0 + y1) / 2;
    box.w = x1 - x0;
    box.h = y1 - y0;
    grids.set(key, { cols: 0, rows: bands.length, bands });
    packed = true;
  }

  if (!packed) {
    for (const n of nodes) n.y = layout.height - n.y;
    for (const b of groupBoxes) b.y = layout.height - b.y;
    return grids;
  }

  // Re-normalise: a shrunken box leaves the canvas bigger than what is on it,
  // and a taller one can reach past the bottom. Everything moves as one rigid
  // block, so nothing that was inside a box leaves it.
  const pad = 40;
  const minX = Math.min(...nodes.map((n) => n.x - halfW(n)), ...groupBoxes.map((b) => b.x - b.w / 2));
  const minY = Math.min(...nodes.map((n) => n.y - halfH(n)), ...groupBoxes.map((b) => b.y - b.h / 2));
  for (const n of nodes) {
    n.x += pad - minX;
    n.y += pad - minY;
  }
  for (const b of groupBoxes) {
    b.x += pad - minX;
    b.y += pad - minY;
  }
  const maxX = Math.max(...nodes.map((n) => n.x + halfW(n)), ...groupBoxes.map((b) => b.x + b.w / 2)) + pad;
  const maxY = Math.max(...nodes.map((n) => n.y + halfH(n)), ...groupBoxes.map((b) => b.y + b.h / 2)) + pad;
  layout.width = maxX;
  layout.height = maxY;
  for (const n of nodes) n.y = maxY - n.y;
  for (const b of groupBoxes) b.y = maxY - b.y;
  return grids;
}

/** Group key per node id — the `src/<component>/` a node is declared under, with
 * `src/examples/…` folded to "examples" and non-src nodes bucketed by lexicon.
 * This is the grouping the radial layout clusters into wedges. */
function groupKeyByNode(ir: GraphIR): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of ir.nodes) {
    const parts = (n.sourceLoc?.file ?? "").split("/");
    let key: string;
    if (parts[0] === "src" && parts[1] === "examples") key = "examples";
    else if (parts[0] === "src" && parts.length >= 3) key = parts[1];
    else key = n.lexicon || "other";
    out.set(n.id, key);
  }
  return out;
}

/** Re-place a laid-out graph's nodes radially, CLUSTERED BY GROUP: each group
 * (component) gets a contiguous angular wedge sized to its node count, and
 * within a wedge nodes sit by dependency depth (dagre rank → radius) fanned
 * across the wedge's angle. So each pie-slice is a component (real structure,
 * not the old even/false symmetry), a component's edges stay local to its wedge
 * (less crossing), and the frontend can label each wedge from node positions.
 * Mutates node x/y and the layout bounds. */
function radializeLayout(layout: RadialLayout, groupOf: Map<string, string>, size: Map<string, { w: number; h: number }> = new Map()): void {
  const nodes = layout.nodes;
  if (!Array.isArray(nodes) || nodes.length < 3) return;
  const wOf = (n: { id: string }) => size.get(n.id)?.w ?? NODE_W;
  const hOf = (n: { id: string }) => size.get(n.id)?.h ?? NODE_H;

  // Global dagre rank (distinct y levels) orders nodes inner→outer by dependency
  // depth; exact radius is decided by the arc-packing below so nothing overlaps.
  const bucket = (y: number) => Math.round(y / 8) * 8;
  const levels = [...new Set(nodes.map((n) => bucket(n.y)))].sort((a, b) => a - b);
  const rankOf = new Map(levels.map((y, i) => [y, i]));
  // Inner radius large enough that even the narrowest wedges' innermost nodes
  // clear each other angularly (r0 · min angular separation ≳ card width).
  const r0 = 380;

  // Nodes by group; wedge order is stable (by key) so the picture doesn't jump.
  const groups = new Map<string, RadialLayout["nodes"]>();
  for (const n of nodes) {
    const k = groupOf.get(n.id) ?? "other";
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(n);
  }
  const order = [...groups.keys()].sort();
  const gapAngle = 0.08; // radians between wedges
  const usable = 2 * Math.PI - gapAngle * order.length;
  // Floor every wedge at a minimum width so a tiny (1–2 node) component still
  // gets a readable slice and its inner node clears its neighbours; the rest of
  // the circle is shared out proportionally by node count.
  const minWidth = Math.min(0.4, (usable / order.length) * 0.7);
  const flexible = usable - minWidth * order.length;

  // Pack each wedge's nodes into concentric arcs (collision detection): fill an
  // arc only to the count its circumference can seat — arc length (radius·width)
  // ≥ (NODE_W+gap) per node — then step outward. So nodes never overlap
  // angularly (capacity bound) OR radially (rowStep ≥ card height). Nodes are
  // ordered by dependency depth (rank) then x, so inner arcs read as upstream.
  const gap = 55;
  // Radially-adjacent arcs stack at the same angle in a 1-node-wide wedge; their
  // separation must exceed the card WIDTH (not height) or a horizontally-oriented
  // wedge overlaps in x. Geometry: rowStep > NODE_W means no angle can put a pair
  // within both the card's width AND height. (This, not the relaxation, was the
  // main source of residual overlaps.)
  const rowStep = 190;
  let angle = -Math.PI / 2; // first wedge starts at top
  for (const key of order) {
    const gnodes = groups
      .get(key)!
      .slice()
      .sort((a, b) => (rankOf.get(bucket(a.y)) ?? 0) - (rankOf.get(bucket(b.y)) ?? 0) || a.x - b.x);
    const width = minWidth + flexible * (gnodes.length / nodes.length);
    const start = angle;
    let radius = r0;
    let i = 0;
    while (i < gnodes.length) {
      const capacity = Math.max(1, Math.floor((radius * width) / (NODE_W + gap)));
      const arc = gnodes.slice(i, i + capacity);
      const c = arc.length;
      arc.forEach((n, j) => {
        const a = c === 1 ? start + width / 2 : start + width * ((j + 0.5) / c);
        n.x = radius * Math.cos(a);
        n.y = radius * Math.sin(a);
      });
      radius += rowStep;
      i += capacity;
    }
    angle = start + width + gapAngle;
  }

  // Second pass — box-overlap relaxation. Arc-packing clears intra-wedge crowding
  // but two cards from neighbouring wedges (or arcs) can still overlap at a seam.
  // Iteratively separate any pair whose card rectangles intersect, pushing along
  // the axis of least penetration (the cheapest nudge). Converges fast for the
  // node counts here; capped so it always terminates. Pair separation targets
  // come from the two cards' PAINTED footprints (see `footprints`) plus margin —
  // a fitted long-title card is more than twice the old constant.
  const MARGIN_W = 45;
  const MARGIN_H = 12;
  // Break exact symmetry deterministically (no RNG available) so a node caught
  // between two neighbours never sits at a frustrated fixed point where opposing
  // pushes cancel — otherwise separation stalls with a few residual overlaps.
  nodes.forEach((n, k) => {
    n.x += (((k * 13) % 7) - 3) * 0.4;
    n.y += (((k * 7) % 5) - 2) * 0.4;
  });
  for (let iter = 0; iter < 2500; iter++) {
    let overlaps = 0;
    // In-place (Gauss-Seidel): each resolved pair is seen by the next, which
    // moves a squeezed middle node instead of leaving it stuck.
    for (let a = 0; a < nodes.length; a++) {
      for (let b = a + 1; b < nodes.length; b++) {
        const dx = nodes[b].x - nodes[a].x;
        const dy = nodes[b].y - nodes[a].y;
        const sepW = (wOf(nodes[a]) + wOf(nodes[b])) / 2 + MARGIN_W;
        const sepH = (hOf(nodes[a]) + hOf(nodes[b])) / 2 + MARGIN_H;
        const ox = sepW - Math.abs(dx); // >0 ⟺ x-ranges overlap
        const oy = sepH - Math.abs(dy); // >0 ⟺ y-ranges overlap
        if (ox <= 0 || oy <= 0) continue; // rectangles clear
        overlaps++;
        // Push along the centre-to-centre line by half the penetration. Unlike a
        // min-axis (MTV) push, this doesn't flip axes and oscillate when a pair
        // overlaps near a corner (ox ≈ oy) — the case that left residual overlaps.
        const d = Math.hypot(dx, dy) || 0.01;
        const push = Math.min(ox, oy) * 0.75 + 2; // over-relax to escape local jams
        const ux = dx / d;
        const uy = dy / d;
        nodes[a].x -= ux * push;
        nodes[a].y -= uy * push;
        nodes[b].x += ux * push;
        nodes[b].y += uy * push;
      }
    }
    if (overlaps === 0) break;
  }

  // Shift to positive coords + reset bounds so renderSvg's viewBox wraps the
  // disc — card edges, not centres, so a wide fitted card doesn't clip.
  const minX = Math.min(...nodes.map((n) => n.x - wOf(n) / 2));
  const minY = Math.min(...nodes.map((n) => n.y - hOf(n) / 2));
  const pad = 60;
  for (const n of nodes) {
    n.x = n.x - minX + pad;
    n.y = n.y - minY + pad;
  }
  layout.width = Math.max(...nodes.map((n) => n.x + wOf(n) / 2)) + pad;
  layout.height = Math.max(...nodes.map((n) => n.y + hOf(n) / 2)) + pad;
}

/** Band a choudoufu card by the module instance its address names (#393 B),
 * for {@link withRowChains}. A composed id is `<member>/<address>` and a box
 * key is the member, so the address is what follows the first slash; a node of
 * any other lexicon bands as the box's own remainder, because "module" is a
 * word only this one has. Returns undefined — no banding at all — for a graph
 * with no choudoufu in it, which is every other estate. */
function moduleBandOf(ir: GraphIR): ((id: string) => string | undefined) | undefined {
  const choudoufu = new Set(ir.nodes.filter((n) => n.lexicon === CHOUDOUFU_LEXICON).map((n) => n.id));
  if (choudoufu.size === 0) return undefined;
  return (id) => {
    if (!choudoufu.has(id)) return undefined;
    const slash = id.indexOf("/");
    return moduleInstanceOf(slash >= 0 ? id.slice(slash + 1) : id);
  };
}

/** The gap between two cards of a child block, and between two blocks. */
const BLOCK_CARD_GAP = 40;
const BLOCK_GAP = 96;

/**
 * behold#631: a wave whose every card depends on exactly one card of the
 * wave before it, laid out as one block per parent, side by side, each block
 * lined up with its parent: chant's fan-out estate's app-01..06 as 3 x 2
 * under cluster-a and app-07..12 under cluster-b, so the cards one failure
 * blocks sit together under it. A wave that does not have that shape, or
 * whose blocks would need a taller box than it has, keeps the layout it had.
 *
 * A post-layout move, as `packBoxComponents` is: the cards move, the boxes
 * are drawn again around them, and the edges are painted from where the
 * cards end up. When every card of the parent wave is a parent, the parents
 * move too, each to its block's centre, so the two lines up exactly.
 */
export function alignChildBlocks(
  layout: RadialLayout & { groups?: GroupBox[] },
  ir: GraphIR,
  boxes: Readonly<Record<string, readonly string[]>>,
  size: ReadonlyMap<string, { w: number; h: number }>,
): number {
  const groupBoxes = layout.groups ?? [];
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  const boxByKey = new Map(groupBoxes.flatMap((b) => (b.id === undefined ? [] : [[b.id, b] as const])));
  const waveKeys = Object.keys(boxes)
    .map((k) => ({ k, n: /^wave-(\d+)$/.exec(k) }))
    .filter((x): x is { k: string; n: RegExpExecArray } => !!x.n)
    .map((x) => ({ key: x.k, n: Number(x.n[1]) }))
    .sort((a, b) => a.n - b.n);
  const halfW = (id: string): number => (size.get(id)?.w ?? NODE_W) / 2;
  const halfH = (id: string): number => (size.get(id)?.h ?? NODE_H) / 2;
  /** A box drawn again round its cards, across: its height and place up and down stay. */
  const fit = (box: GroupBox, ids: readonly string[]) => {
    const ns = ids.flatMap((id) => byId.get(id) ?? []);
    if (!ns.length) return;
    const x0 = Math.min(...ns.map((n) => n.x - halfW(n.id))) - BAND_PAD;
    const x1 = Math.max(...ns.map((n) => n.x + halfW(n.id))) + BAND_PAD;
    box.x = (x0 + x1) / 2;
    box.w = x1 - x0;
  };
  let moved = 0;
  for (let i = 1; i < waveKeys.length; i++) {
    const prev = waveKeys[i - 1]!;
    const cur = waveKeys[i]!;
    if (prev.n !== cur.n - 1) continue;
    const box = boxByKey.get(cur.key);
    const parentBox = boxByKey.get(prev.key);
    const members = (boxes[cur.key] ?? []).filter((id) => byId.has(id));
    const inPrev = new Set((boxes[prev.key] ?? []).filter((id) => byId.has(id)));
    if (!box || !parentBox || members.length < 2) continue;
    // Each member's one parent (consumer -> producer), or no blocks.
    const parentOf = new Map<string, string>();
    let shaped = true;
    for (const m of members) {
      const ps = [...new Set(ir.edges.filter((e) => e.from === m && inPrev.has(e.to)).map((e) => e.to))];
      if (ps.length !== 1) {
        shaped = false;
        break;
      }
      parentOf.set(m, ps[0]!);
    }
    if (!shaped) continue;
    const parents = [...new Set(parentOf.values())].sort((a, b) => byId.get(a)!.x - byId.get(b)!.x);
    if (parents.length < 2) continue;
    const cell = members.reduce((c, id) => ({ w: Math.max(c.w, halfW(id) * 2), h: Math.max(c.h, halfH(id) * 2) }), { w: 0, h: 0 });
    const blocks = parents.map((p) => {
      const ids = members.filter((m) => parentOf.get(m) === p).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const rows = Math.max(1, Math.round(Math.sqrt(ids.length / 1.5)));
      const cols = Math.ceil(ids.length / rows);
      return { parent: p, ids, rows, cols, w: cols * cell.w + (cols - 1) * BLOCK_CARD_GAP };
    });
    const rows = Math.max(...blocks.map((b) => b.rows));
    const needH = rows * cell.h + (rows - 1) * BLOCK_CARD_GAP + TITLE + BAND_PAD;
    if (needH > box.h + 1) continue; // taller than the box: keep the layout it had

    // Where each block goes: side by side, the row of them centred on the parents.
    const total = blocks.reduce((s, b) => s + b.w, 0) + (blocks.length - 1) * BLOCK_GAP;
    const parentXs = parents.map((p) => byId.get(p)!.x);
    const moveParents = [...inPrev].every((id) => parents.includes(id));
    let x = (Math.min(...parentXs) + Math.max(...parentXs)) / 2 - total / 2;
    const starts = blocks.map((b) => {
      const at = x;
      x += b.w + BLOCK_GAP;
      return at;
    });
    if (!moveParents) {
      // The parents stay: each block as near under its parent as the one before it allows.
      let end = -Infinity;
      blocks.forEach((b, j) => {
        const want = byId.get(b.parent)!.x - b.w / 2;
        starts[j] = Math.max(want, end + BLOCK_GAP);
        end = starts[j]! + b.w;
      });
    }
    // The cards. Layout coordinates are y-up: the first row is the box's top, under its title.
    const top = box.y + box.h / 2 - TITLE;
    blocks.forEach((b, j) => {
      b.ids.forEach((id, k) => {
        const n = byId.get(id)!;
        const r = Math.floor(k / b.cols);
        const c = k % b.cols;
        n.x = starts[j]! + c * (cell.w + BLOCK_CARD_GAP) + cell.w / 2;
        n.y = top - r * (cell.h + BLOCK_CARD_GAP) - cell.h / 2;
        moved++;
      });
      if (moveParents) byId.get(b.parent)!.x = starts[j]! + b.w / 2;
    });
    fit(box, members);
    // Fewer rows than the wrap gave: the box ends under its last row, its top where it was.
    const boxTop = box.y + box.h / 2;
    const bottom = Math.min(...members.map((id) => byId.get(id)!.y - halfH(id))) - BAND_PAD;
    if (bottom > box.y - box.h / 2) {
      box.h = boxTop - bottom;
      box.y = boxTop - box.h / 2;
    }
    if (moveParents) fit(parentBox, [...inPrev]);
  }
  if (!moved) return 0;

  // Re-normalise, as packBoxComponents does: everything moves as one block so the canvas holds what is on it.
  const nodes = layout.nodes;
  const pad = 40;
  const minX = Math.min(...nodes.map((n) => n.x - halfW(n.id)), ...groupBoxes.map((b) => b.x - b.w / 2));
  for (const n of nodes) n.x += pad - minX;
  for (const b of groupBoxes) b.x += pad - minX;
  layout.width = Math.max(...nodes.map((n) => n.x + halfW(n.id)), ...groupBoxes.map((b) => b.x + b.w / 2)) + pad;
  return moved;
}
