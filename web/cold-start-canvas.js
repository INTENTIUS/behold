// behold#1273: the canvas while Cold Start is on. Pure: the guide's own facts
// in, a graph of units out. One node per unit (a folder, or a folder's
// deployment), its resources counted by fate the way the Adopt tab counts a
// member's, an edge from a folder to each folder that reads its outputs, and
// rows in the order to recover them. Above LIMIT units the folders of one
// parent directory fold into one count node. The paint is
// web/cold-start-canvas-paint.js.
import { deckView } from "./cold-start-page.js";
import {
  resourceCount,
  checkFacts,
  checkWord,
  folderLabel,
  orderFacts,
  pairFacts,
  pairWord,
  stateFacts,
  stateWord,
  statelessFacts,
  statelessWord,
  rootsOf,
  indexSources,
} from "./cold-start-steps.js";

/**
 * The fates of a unit's resources, in the bar's order, each with its theme
 * colour (the Adopt tab's where the meaning matches) and a pattern that says
 * it without colour.
 */
export const FATES = [
  { id: "done", word: "in state", tone: "managed", pattern: "solid", means: "the new state holds it" },
  { id: "matched", word: "matched", tone: "pending", pattern: "dots", means: "a live resource matched, not in the state yet" },
  { id: "left", word: "left out", tone: "foreign", pattern: "hatch", means: "kept out of the state on purpose" },
  { id: "needs", word: "needs you", tone: "degraded", pattern: "cross", means: "the question the terminal asks now" },
  { id: "queued", word: "queued", tone: "neutral", pattern: "cross", means: "asked after the question on screen now" },
  { id: "blocked", word: "blocks the plan", tone: "degraded", pattern: "bang", means: "the plan would make it anew" },
  { id: "unmatched", word: "not matched yet", tone: "neutral", pattern: "hollow", means: "no live resource matched yet" },
];
/** Fates drawn as an outline on the background, the rest as a solid fill: matched reads apart from in state at a glance. */
export const HOLLOW = new Set(["matched", "needs", "queued", "unmatched"]);
const FATE = Object.fromEntries(FATES.map((f) => [f.id, f]));

/** Above this many units the canvas folds each parent directory into a count node. */
export const LIMIT = 60;

/** Whether a report's address is one instance of `card`: a count, a for_each key or a module's resource. */
export const underCard = (entry, card) => entry === card || entry.startsWith(`${card}[`) || entry.startsWith(`${card}.`);

const addressOf = (x) => String((x && x.address) || x || "");

/** The report's unit for a match row: the same folder and deployment; the repository's own folder reads as "." or by its name. */
export function deckUnitOf(deck, p, files) {
  if (!deck) return null;
  const dir = (d) => (d === "." || d === "" || d === (files && files.name) ? "." : d);
  return deck.units.find((u) => dir(u.root) === dir(p.dir) && u.deployment === (p.deployment || "")) || null;
}

/**
 * One unit's resources by fate, each fate a list of addresses: `p` its match
 * row (pairFacts), `row` its ending row (stateFacts or statelessFacts) or
 * null. `resources`: the unit's resources as the report counts them (deckView's
 * `code`), so every count agrees with the report's; without it, what the
 * match read, and `declared` blanks before any match.
 */
export function unitFates(p, row, declared = 0, resources = null) {
  const out = Object.fromEntries(FATES.map((f) => [f.id, []]));
  const r = p && p.section && p.section.report;
  if (resources) {
    const read = r ? unitFates(p, row) : null;
    const fateOf = new Map();
    if (read) for (const f of FATES) for (const a of read[f.id]) if (a && !fateOf.has(a)) fateOf.set(a, f.id);
    for (const a of resources) out[fateOf.get(a) || "unmatched"].push(a);
    return out;
  }
  if (!r) {
    out.unmatched = Array.from({ length: declared }, () => "");
    return out;
  }
  const outside = ((p && p.outside) || []).flatMap((g) => g.items);
  const outsideAt = new Set(outside.map((o) => o.address));
  for (const x of [...(r.ambiguous || []), ...(r.undetermined || [])]) out.needs.push(addressOf(x));
  for (const x of r.unmatched || []) {
    const a = addressOf(x);
    if (outsideAt.has(a)) continue;
    (p.leftOut ? out.left : out.needs).push(a);
  }
  for (const o of outside) {
    if (o.course === "open") out.needs.push(o.address);
    else if (o.course === "set-aside") out.left.push(o.address);
  }
  const matched = [...(r.paired || []), ...(r.kept || []), ...(r.owned || [])].map(addressOf);
  for (const o of outside) if (o.course === "hand") matched.push(o.address);
  const plan = row && !row.done ? row.plan || row.dry : null;
  // A plan line names an address whole: alone, in parentheses, or in a list.
  const named = (a) =>
    !!plan &&
    ((plan.importReplaces || []).some((x) => underCard(addressOf(x), a) || underCard(a, addressOf(x))) ||
      (plan.todo || []).some((t) =>
        String(t)
          .split(/[\s(),:]+/)
          .some((w) => w && (w === a || underCard(w, a))),
      ));
  const ticked = (plan && plan.ticked) || {};
  const waits = (a) =>
    !!plan &&
    ((plan.overwrites || []).some((o) => !o.chosen && o.address === a) ||
      (plan.generated || []).some((g) => !g.choice && g.address === a) ||
      (plan.real || []).some((c) => c.address === a && ticked[c.address] === false));
  for (const a of matched) {
    if (row && row.done) out.done.push(a);
    else if (named(a)) out.blocked.push(a);
    else if (waits(a)) out.needs.push(a);
    else out.matched.push(a);
  }
  return out;
}

/** Each matched resource's live id, from the unit's match report. */
export function liveIds(p) {
  const r = p && p.section && p.section.report;
  const out = {};
  for (const x of [...((r && r.paired) || []), ...((r && r.kept) || []), ...((r && r.owned) || [])]) if (x && x.address && (x.id || x.nativeId)) out[x.address] = String(x.id || x.nativeId);
  return out;
}

/** An ending row's word in the legend's vocabulary: in state (tagged), ready to apply, needs you; else the ending's own. */
function boxWord(row, ending, choice) {
  if (row.done) return choice === "stateless" ? "tagged" : "in state";
  const st = row.plan && row.plan.status;
  if (st === "ready" || st === "accepted") return "ready to apply";
  if (st === "read-changes" || st === "secret" || st === "hold" || (row.plan && st !== "ready")) return "needs you";
  return ending(row);
}

/** A unit's word, from the wizard's own word functions: the check step's until checked, the match step's until matched, then the ending's. */
function unitWord(p, c, open, row, ending, choice) {
  if (row && p && p.ready) return boxWord(row, ending, choice);
  if (p && (p.hasPairs || (c && c.ready))) return pairWord(p);
  return checkWord(c ? [c] : [], open);
}

/**
 * What the terminal asks now, from its last stop: {units, held}. `units`: the
 * units whose question is on screen: the wizard's first, or every one the
 * printed stop lists. `held`: every unit with a question in the stop. None is
 * on screen when no terminal has the recovery open. `units` is null when the
 * stop asks no question: the words stay as they are.
 */
export function askingNow(facts) {
  const st = facts && facts.guide && facts.guide.stop;
  let doc = null;
  try {
    doc = st && st.doc ? JSON.parse(st.doc) : null;
  } catch {
    doc = null;
  }
  const holds = (doc && doc.next && doc.next.kind === "answer" && doc.holds) || [];
  const held = new Set(holds.map((h) => h.unit).filter(Boolean));
  const wizard = (doc && (doc.face || (doc.next && doc.next.face))) === "wizard";
  if (!holds.length) return { units: null, held };
  if (st.live === false) return { units: new Set(), held };
  return { units: new Set((wizard ? holds.slice(0, 1) : holds).map((h) => h.unit).filter(Boolean)), held };
}

/** The units running now: from the run records the terminal's runs leave, and the runs this server has going. */
function goingUnits(runs) {
  const keys = [
    ...((runs && runs.actives) || []),
    ...(runs && runs.active ? [runs.active] : []),
    ...Object.entries((runs && runs.runs) || {})
      .filter(([, r]) => r && r.state === "running")
      .map(([k]) => k),
  ];
  return new Set(keys.map((k) => String(k).split("@")[1]).filter(Boolean));
}

/**
 * The unit graph: `nodes` in recovery order, each {key, label, dir,
 * deployment, total, fates (addresses per fate), bar [{fate, tone, pattern,
 * count}], word, busy, row}, and `edges` [{from, to}] from a unit to each unit
 * that reads its outputs. With more than LIMIT units, every parent directory
 * not in `expanded` folds into one count node {key: "group:<parent>", group:
 * true, units, ...}.
 */
export function coldGraph(state, facts, expanded = new Set()) {
  if (!facts || !facts.roots) return { nodes: [], edges: [] };
  const pf = pairFacts(state, facts);
  const cf = checkFacts(state, facts);
  const choice = state.choice || "";
  const rows = choice === "state" ? stateFacts(state, facts).rows : choice === "stateless" ? statelessFacts(state, facts).rows : [];
  const ending = choice === "stateless" ? statelessWord : stateWord;
  const order = orderFacts(state, facts);
  const going = goingUnits(facts.runs);
  const blocks = Object.fromEntries(rootsOf(facts).map((r) => [r.dir, r.blocks || 0]));
  // The report's own count of each unit's resources: the same numbers as the column and the report.
  const deck = facts.files ? deckView({ files: facts.files, graph: facts.graph || {}, run: facts.run || null, ending: choice }) : null;
  const deckUnit = (p) => deckUnitOf(deck, p, facts.files);
  // One count everywhere: the instances each unit's match report holds, else the report's own.
  const counted = resourceCount(state, facts).units;
  const rank = new Map(order.folders.map((f, i) => [f.dir, i]));
  const after = Object.fromEntries(order.folders.map((f) => [f.dir, f.after]));
  // A folder's row: one below the deepest folder it reads.
  const depth = {};
  const deep = (dir, seen = new Set()) => {
    if (depth[dir] !== undefined) return depth[dir];
    if (seen.has(dir)) return 0;
    seen.add(dir);
    depth[dir] = Math.max(-1, ...(after[dir] || []).map((u) => deep(u, seen))) + 1;
    return depth[dir];
  };
  const nodes = pf.rows
    .map((p) => {
      const c = cf.rows.find((x) => x.key === p.key);
      const open = !!(cf.folders.find((f) => f.dir === p.dir) || { deployments: {} }).deployments.open;
      const row = rows.find((x) => x.key === p.key) || null;
      const du = deckUnit(p);
      const mine = counted[p.key] ? counted[p.key].resources : du ? [...du.code, ...du.extra] : null;
      const fates = unitFates(p, row, Math.round((blocks[p.dir] || 0) / (pf.rows.filter((x) => x.dir === p.dir).length || 1)), mine);
      const name = folderLabel(p.dir, facts);
      return {
        key: p.key,
        label: p.deployment ? `${name} (${p.deployment})` : name,
        dir: p.dir,
        deployment: p.deployment,
        fates,
        ids: liveIds(p),
        word: unitWord(p, c, open, row, ending, choice),
        busy: going.has(p.key),
        row: deep(p.dir),
      };
    })
    .sort((a, b) => (rank.get(a.dir) ?? 1e9) - (rank.get(b.dir) ?? 1e9));
  // Needs you: only what the terminal asks now. The rest waits its turn, quieter.
  const ask = askingNow(facts);
  const nowLabel = ask.units ? (nodes.find((n) => ask.units.has(n.key)) || {}).label || "" : "";
  for (const n of ask.units ? nodes : []) {
    if (ask.units.has(n.key)) {
      if (ask.held.has(n.key)) n.word = "needs you";
      continue;
    }
    if (n.fates.needs.length) {
      n.fates.queued = [...n.fates.queued, ...n.fates.needs];
      n.fates.needs = [];
    }
    if (ask.held.has(n.key) || n.word === "needs you" || n.word === "needs an answer" || /to answer$/.test(n.word)) n.word = nowLabel ? `queued after ${nowLabel}` : "queued";
  }
  for (const n of nodes) Object.assign(n, barOf(n.fates, choice));
  // Before the account is listed: each box with its declared count, and no fate bar yet.
  if (!indexSources(facts.graph).length && !pf.rows.some((r) => r.counts)) for (const n of nodes) Object.assign(n, { bar: [], counts: `${n.total} declared` });
  const edges = [];
  for (const n of nodes) for (const up of after[n.dir] || []) for (const m of nodes) if (m.dir === up) edges.push({ from: m.key, to: n.key });
  return nodes.length > LIMIT ? grouped(nodes, edges, expanded, choice) : { nodes, edges };
}

/** A node's total, its bar's segments and the title's counts. */
function barOf(fates, choice) {
  const word = (id) => (id === "done" && choice === "stateless" ? "tagged" : FATE[id].word);
  const bar = FATES.map((f) => ({ fate: f.id, tone: f.tone, pattern: f.pattern, word: word(f.id), count: fates[f.id].length })).filter((s) => s.count);
  return { total: bar.reduce((n, s) => n + s.count, 0), bar, counts: bar.map((s) => `${s.count} ${s.word}`).join(", ") };
}

/** The parent directory a folder folds into. */
export const parentOf = (dir) => (String(dir).includes("/") ? String(dir).slice(0, String(dir).lastIndexOf("/")) : ".");

/** Fold the units of each parent directory not expanded into one count node, its edges with it. */
function grouped(nodes, edges, expanded, choice) {
  const out = [];
  const into = new Map();
  const byParent = new Map();
  for (const n of nodes) {
    const parent = parentOf(n.dir);
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(n);
  }
  for (const [parent, list] of byParent) {
    if (expanded.has(parent) || list.length === 1) {
      out.push(...list);
      continue;
    }
    const key = `group:${parent}`;
    const fates = Object.fromEntries(FATES.map((f) => [f.id, list.flatMap((n) => n.fates[f.id])]));
    for (const n of list) into.set(n.key, key);
    out.push({
      key,
      group: true,
      parent,
      label: `${parent === "." ? "the repository root" : `${parent}/`} (${list.length} folders)`,
      dir: parent,
      deployment: "",
      units: list.map((n) => n.key),
      fates,
      word: `${list.filter((n) => n.fates.done.length && n.fates.done.length === n.total).length} of ${list.length} done`,
      busy: list.some((n) => n.busy),
      row: Math.min(...list.map((n) => n.row)),
      ...barOf(fates, choice),
    });
  }
  const seen = new Set();
  const folded = [];
  for (const e of edges) {
    const from = into.get(e.from) || e.from;
    const to = into.get(e.to) || e.to;
    if (from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`);
    folded.push({ from, to });
  }
  return { nodes: out, edges: folded };
}

/** Node size and gaps, in the graph's own units. */
export const NODE = { w: 240, h: 74, gx: 28, gy: 56, perRow: 6 };

/**
 * Where each node sits and where each edge runs. Rows top to bottom by `row`
 * (a folder below what it reads); in a row, nodes ordered by where what they
 * read sits (fewer crossings), a folder's deployments side by side; a row
 * wider than `perRow` wraps between folders, never inside one. An edge leaves
 * its node's bottom, runs along the gap under its row, down the gap left of
 * its target's column, and along the gap over its target's row: it never
 * passes under a node. `size`: the node's {w, h, gx, gy} (NODE, or RES for a
 * resource). Answers {at: {key: {x, y}}, paths: [{from, to, points: [[x, y],
 * ...]}], width, height}.
 */
export function layoutGraph(graph, perRow = NODE.perRow, size = NODE) {
  const at = {};
  const lineOf = {};
  const levels = [...new Set(graph.nodes.map((n) => n.row))].sort((a, b) => a - b);
  const ups = {};
  for (const e of graph.edges) (ups[e.to] = ups[e.to] || []).push(e.from);
  const col = {};
  let y = 0;
  let width = 0;
  let line = 0;
  for (const level of levels) {
    const mine = graph.nodes.filter((n) => n.row === level);
    // A node's place: the mean column of what it reads; a folder's deployments keep together.
    const bary = (n) => {
      const xs = (ups[n.key] || []).map((k) => col[k]).filter((x) => x !== undefined);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Infinity;
    };
    const byDir = new Map();
    mine.forEach((n, i) => {
      if (!byDir.has(n.dir)) byDir.set(n.dir, { nodes: [], first: i });
      byDir.get(n.dir).nodes.push(n);
    });
    const groups = [...byDir.values()].map((g) => ({ ...g, key: Math.min(...g.nodes.map(bary)) }));
    groups.sort((a, b) => (a.key === b.key ? a.first - b.first : a.key === Infinity ? 1 : b.key === Infinity ? -1 : a.key - b.key));
    // Rows of at most perRow, broken between folders.
    const rows = [[]];
    for (const g of groups) {
      const cur = rows[rows.length - 1];
      if (cur.length && cur.length + g.nodes.length > perRow) rows.push([]);
      rows[rows.length - 1].push(...g.nodes);
    }
    for (const r of rows) {
      r.forEach((n, j) => {
        at[n.key] = { x: j * (size.w + size.gx), y };
        col[n.key] = j;
        lineOf[n.key] = line;
      });
      width = Math.max(width, r.length * (size.w + size.gx) - size.gx);
      y += size.h + size.gy;
      line += 1;
    }
  }
  const gapUnder = (l) => l * (size.h + size.gy) + size.h + size.gy / 2;
  const paths = [];
  const lane = {};
  for (const e of graph.edges) {
    const a = at[e.from];
    const b = at[e.to];
    if (!a || !b) continue;
    const sx = a.x + size.w / 2;
    const tx = b.x + size.w / 2;
    const la = lineOf[e.from];
    const lb = lineOf[e.to];
    // Edges sharing a gap spread a few units apart.
    const k = `${la}`;
    lane[k] = (lane[k] || 0) + 1;
    const off = ((lane[k] % 5) - 2) * 4;
    const g1 = gapUnder(la) + off;
    if (lb === la + 1) paths.push({ from: e.from, to: e.to, points: [[sx, a.y + size.h], [sx, g1], [tx, g1], [tx, b.y]] });
    else {
      const lx = b.x - size.gx / 2 + off / 2;
      const g2 = gapUnder(lb - 1) + off;
      paths.push({ from: e.from, to: e.to, points: [[sx, a.y + size.h], [sx, g1], [lx, g1], [lx, g2], [tx, g2], [tx, b.y]] });
    }
  }
  return { at, paths, width, height: Math.max(0, y - size.gy) };
}

/** The addresses of a fate for the drill-in table: at most `cap`, and how many more. */
export function capped(list, cap = 20) {
  const named = list.filter(Boolean);
  return { shown: named.slice(0, cap), more: Math.max(0, list.length - Math.min(cap, named.length)) };
}

/** A resource node's size and gaps, in the graph's own units. */
export const RES = { w: 250, h: 46, gx: 22, gy: 40, perRow: 4 };
/** A folder frame round its resources: the title, count, word and fate bar on top, then the padding. */
export const FRAME = { head: 74, pad: 18, gap: 40 };

/** A resource address's type: the part after any module path, "module" for a module call. */
export function typeOf(address) {
  const parts = String(address).replace(/\[[^\]]*\]/g, "").split(".");
  let i = 0;
  while (parts[i] === "module" && i + 2 < parts.length) i += 2;
  if (parts[i] === "module") return "module";
  return parts[i] === "data" ? parts[i + 1] || "" : parts[i] || "";
}

/** Whether two addresses name one resource: the same, or one an instance or a module member of the other. */
const sameResource = (a, b) => a === b || underCard(a, b) || underCard(b, a);

/**
 * The code's resources and the references between them, per folder, from the
 * graph answer the main view draws (GET /api/graph, its `ir`). A node's id is
 * `<estate>/<folder>/<address>`. Answers {folder: {addresses, refs: [[from,
 * to]]}}: `from` reads `to`. Data sources and locals stay out; a reference
 * through one joins the two resources on either side.
 */
export function codeOf(ir) {
  const nodes = (ir && ir.nodes) || [];
  const roots = [...new Set(nodes.map((n) => n.attrs && n.attrs.root).filter(Boolean))].sort((a, b) => b.length - a.length);
  const where = {};
  for (const n of nodes) {
    if (/^Terraform::/.test(n.kind || "")) continue;
    const id = String(n.id || "");
    const estate = id.split("/")[0];
    const root = (n.attrs && n.attrs.root) || roots.find((r) => id.startsWith(`${estate}/${r}/`));
    if (!root || !id.startsWith(`${estate}/${root}/`)) continue;
    // A module's own resources carry their address inside the module: the id's path says which module.
    const rest = id.slice(estate.length + root.length + 2);
    where[id] = { root, address: /^module\.[^/]+\//.test(rest) ? rest.replace(/\/(?=[^"\]]*(?:\[|$))/g, ".") : (n.attrs && n.attrs.address) || rest };
  }
  const out = {};
  for (const { root, address } of Object.values(where)) {
    out[root] = out[root] || { addresses: [], refs: [], all: [] };
    out[root].all.push(address);
    // Resources only: a data source, a variable, an output or a local is a step a reference passes through.
    if (!/^(data|var|output|local|locals)\./.test(address.replace(/^(module\.[^.]+\.)+/, ""))) out[root].addresses.push(address);
  }
  // A block with its instances drawn, or a module call with its own resources, is those.
  for (const c of Object.values(out)) c.addresses = c.addresses.filter((a) => !c.addresses.some((x) => x !== a && underCard(x, a)));
  for (const e of (ir && ir.edges) || []) {
    const a = where[e.from];
    const b = where[e.to];
    if (a && b && a.root === b.root && a.address !== b.address) out[a.root].refs.push([a.address, b.address]);
  }
  // A module's variable reads what its call passes in: the call's own references.
  for (const c of Object.values(out))
    for (const a of c.all) {
      const m = /^((?:module\.[^.]+\.)*module\.[^.]+)\.var\./.exec(a);
      if (m) c.refs.push([a, m[1]]);
    }
  return out;
}

/** The code's folder for a unit: its folder, or the repository's own under its name. */
function codeFor(code, unit, files) {
  if (!code) return null;
  if (code[unit.dir]) return code[unit.dir];
  if ((unit.dir === "." || unit.dir === "") && files && files.name && code[files.name]) return code[files.name];
  const own = Object.keys(code);
  return (unit.dir === "." || unit.dir === "") && own.length === 1 ? code[own[0]] : null;
}

/**
 * One unit's resources as nodes and the references the code declares as
 * edges. `unit`: a coldGraph node. Each node {key, address, type, fate, word,
 * id, row, dir}: its fate from the unit's own fates (not matched yet before a
 * match; the code's addresses then), its live id once matched, its row one
 * below the deepest resource it reads. Edges {from, to}: `to` reads `from`.
 */
export function resourceGraph(unit, code, files = null, words = {}) {
  const fateOf = new Map();
  for (const f of FATES) for (const a of unit.fates[f.id] || []) if (a && !fateOf.has(a)) fateOf.set(a, f.id);
  const mine = codeFor(code, unit, files);
  // Before a match the unit's fates are counts: the code's own resources stand in.
  const addresses = fateOf.size ? [...fateOf.keys()] : (mine && mine.addresses) || [];
  const keyOf = (a) => `${unit.key}|${a}`;
  // A reference through a data source or a local joins what is on either side of it.
  // A module call not drawn is passed through, never all of its resources at once.
  const shown = (a) => addresses.filter((x) => x === a || (typeOf(a) !== "module" && sameResource(x, a)) || (typeOf(a) === "module" && underCard(a, x)));
  const reads = new Map();
  for (const [from, to] of (mine && mine.refs) || []) {
    if (!reads.has(from)) reads.set(from, []);
    reads.get(from).push(to);
  }
  const edges = [];
  const seen = new Set();
  for (const from of (mine && mine.all) || []) {
    const starts = shown(from);
    if (!starts.length) continue;
    const stack = [...(reads.get(from) || [])];
    const visited = new Set([from]);
    while (stack.length) {
      const to = stack.pop();
      if (visited.has(to)) continue;
      visited.add(to);
      const ends = shown(to);
      if (!ends.length) {
        stack.push(...(reads.get(to) || []));
        continue;
      }
      for (const s of starts)
        for (const t of ends) {
          if (s === t || seen.has(`${t}>${s}`)) continue;
          seen.add(`${t}>${s}`);
          edges.push({ from: keyOf(t), to: keyOf(s) });
        }
    }
  }
  // A resource sits one row below the deepest one it reads.
  const ups = {};
  for (const e of edges) (ups[e.to] = ups[e.to] || []).push(e.from);
  const depth = {};
  const deep = (k, path = new Set()) => {
    if (depth[k] !== undefined) return depth[k];
    if (path.has(k)) return 0;
    path.add(k);
    const d = Math.max(-1, ...(ups[k] || []).map((u) => deep(u, path))) + 1;
    path.delete(k);
    depth[k] = d;
    return d;
  };
  const ids = unit.ids || {};
  const nodes = addresses.map((a) => {
    const fate = fateOf.get(a) || "unmatched";
    const f = FATE[fate];
    const key = keyOf(a);
    return { key, unit: unit.key, address: a, type: typeOf(a), fate, tone: f.tone, pattern: f.pattern, word: words[fate] || f.word, id: fate === "unmatched" ? "" : ids[a] || "", dir: key, row: 0 };
  });
  for (const n of nodes) n.row = deep(n.key);
  nodes.sort((a, b) => a.row - b.row);
  return { nodes, edges };
}

/**
 * What the canvas draws: the resources when few enough are in view, else the
 * folder graph. `open`: the unit a click or a link opened. Answers {mode:
 * "folders"} or {mode: "resources", units: [keys], back}: `back` when the
 * folder graph waits behind it.
 */
export function canvasView(graph, open = "", limit = LIMIT) {
  const units = graph.nodes.filter((n) => !n.group);
  const total = units.reduce((k, n) => k + n.total, 0);
  if (units.length && units.length === graph.nodes.length && total > 0 && total <= limit) return { mode: "resources", units: units.map((n) => n.key), back: false };
  const opened = open ? units.find((n) => n.key === open) : null;
  if (opened && opened.total > 0 && opened.total <= limit) return { mode: "resources", units: [opened.key], back: true };
  return { mode: "folders" };
}

/**
 * Each unit in view as a frame round its resource graph, the frames in
 * recovery order, wrapped to `paneWidth` graph units. Answers {frames: [{unit,
 * graph, inner (layoutGraph at RES), x, y, w, h}], width, height}.
 */
export function framesLayout(graph, keys, code, { paneWidth = 1000, files = null, words = {} } = {}) {
  // As many across as the pane holds at the smallest scale the canvas draws at (fitScale's 0.75).
  const across = Math.max(1, Math.floor((paneWidth / 0.75 - FRAME.pad * 2 + RES.gx) / (RES.w + RES.gx)));
  const frames = [];
  let x = 0;
  let y = 0;
  let line = 0;
  let width = 0;
  for (const key of keys) {
    const unit = graph.nodes.find((n) => n.key === key);
    if (!unit) continue;
    const g = resourceGraph(unit, code, files, words);
    // One frame alone takes the pane's width; several keep to a near-square each.
    const perRow = keys.length === 1 ? across : Math.max(2, Math.min(across, Math.ceil(Math.sqrt(g.nodes.length * 2))));
    const inner = layoutLayers(g, perRow, RES);
    const w = Math.max(inner.width, NODE.w) + FRAME.pad * 2;
    const h = FRAME.head + inner.height + FRAME.pad * 2;
    if (x > 0 && x + w > paneWidth) {
      x = 0;
      y += line + FRAME.gap;
      line = 0;
    }
    frames.push({ unit, graph: g, inner, x, y, w, h });
    x += w + FRAME.gap;
    line = Math.max(line, h);
    width = Math.max(width, x - FRAME.gap);
  }
  return { frames, width, height: y + line };
}

/**
 * A unit's resources in dependency layers: a resource others read sits above
 * them, one layer to a row, each row ordered by where what it reads sits (the
 * barycentre, swept down and up) and placed under it on a grid of `cols`
 * columns; a layer wider than `cols` wraps into a second row. Resources with
 * no reference share the last rows. An edge leaves its source's bottom
 * (every edge of one source from the same point and along the same lane),
 * bends once in the gap under its row and enters its target's top; an edge
 * that skips rows runs down the gap left of its target's column. Answers
 * layoutGraph's shape: {at, paths, width, height, lines: {key: line}}.
 */
export function layoutLayers(graph, cols = RES.perRow, size = RES) {
  const parents = {};
  const children = {};
  for (const e of graph.edges) {
    (parents[e.to] = parents[e.to] || []).push(e.from);
    (children[e.from] = children[e.from] || []).push(e.to);
  }
  const linked = new Set(graph.edges.flatMap((e) => [e.from, e.to]));
  const levels = [...new Set(graph.nodes.filter((n) => linked.has(n.key)).map((n) => n.row))].sort((a, b) => a - b);
  const layers = levels.map((l) => graph.nodes.filter((n) => linked.has(n.key) && n.row === l).map((n) => n.key));
  // Order within each layer: the mean place of its parents going down, of its children coming up.
  const pos = {};
  const place = (layer) => layer.forEach((k, i) => (pos[k] = (i + 0.5) / layer.length));
  layers.forEach(place);
  const bary = (k, near) => {
    const xs = (near[k] || []).map((x) => pos[x]).filter((x) => x !== undefined);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : pos[k];
  };
  for (let sweep = 0; sweep < 4; sweep++) {
    for (let i = 1; i < layers.length; i++) {
      layers[i].sort((a, b) => bary(a, parents) - bary(b, parents));
      place(layers[i]);
    }
    for (let i = layers.length - 2; i >= 0; i--) {
      layers[i].sort((a, b) => bary(a, children) - bary(b, children));
      place(layers[i]);
    }
  }
  // Rows: each layer, wrapped at `cols`; then the resources with no reference.
  const rows = [];
  for (const layer of layers) for (let i = 0; i < layer.length; i += cols) rows.push({ keys: layer.slice(i, i + cols), linked: true });
  const loose = graph.nodes.filter((n) => !linked.has(n.key)).map((n) => n.key);
  for (let i = 0; i < loose.length; i += cols) rows.push({ keys: loose.slice(i, i + cols), linked: false });
  // Columns: under the mean column of what each reads, in order, kept inside the grid.
  const col = {};
  for (const r of rows) {
    const n = r.keys.length;
    const want = r.keys.map((k) => {
      const xs = r.linked ? (parents[k] || []).map((x) => col[x]).filter((x) => x !== undefined) : [];
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
    });
    const start = r.linked && want.every((x) => Number.isNaN(x)) ? Math.floor((cols - n) / 2) : 0;
    const c = [];
    for (let i = 0; i < n; i++) c.push(Math.max(i ? c[i - 1] + 1 : start, Number.isNaN(want[i]) ? (i ? c[i - 1] + 1 : start) : Math.round(want[i] - 0.001)));
    for (let i = n - 1; i >= 0; i--) c[i] = Math.min(c[i], i === n - 1 ? cols - 1 : c[i + 1] - 1);
    r.keys.forEach((k, i) => (col[k] = c[i]));
  }
  const shift = Math.min(0, ...Object.values(col));
  const at = {};
  const lines = {};
  let width = 0;
  rows.forEach((r, line) => {
    for (const k of r.keys) {
      at[k] = { x: (col[k] - shift) * (size.w + size.gx), y: line * (size.h + size.gy) };
      lines[k] = line;
      width = Math.max(width, at[k].x + size.w);
    }
  });
  const gapUnder = (l) => l * (size.h + size.gy) + size.h + size.gy / 2;
  // One lane per source in each gap, a few units apart.
  const lanes = {};
  const laneOf = (gap, src) => {
    const m = (lanes[gap] = lanes[gap] || new Map());
    if (!m.has(src)) m.set(src, m.size);
    return ((m.get(src) % 5) - 2) * 5;
  };
  const paths = [];
  for (const e of graph.edges) {
    const a = at[e.from];
    const b = at[e.to];
    if (!a || !b) continue;
    const sx = a.x + size.w / 2;
    const tx = b.x + size.w / 2;
    const la = lines[e.from];
    const lb = lines[e.to];
    const g1 = gapUnder(la) + laneOf(la, e.from);
    if (lb === la + 1) paths.push({ from: e.from, to: e.to, points: sx === tx ? [[sx, a.y + size.h], [tx, b.y]] : [[sx, a.y + size.h], [sx, g1], [tx, g1], [tx, b.y]] });
    else {
      const lx = b.x - size.gx / 2 + laneOf(`c${lb}`, e.from) / 2;
      const g2 = gapUnder(lb - 1) + laneOf(lb - 1, e.from);
      paths.push({ from: e.from, to: e.to, points: [[sx, a.y + size.h], [sx, g1], [lx, g1], [lx, g2], [tx, g2], [tx, b.y]] });
    }
  }
  return { at, paths, width, height: Math.max(0, rows.length * (size.h + size.gy) - size.gy), lines };
}
