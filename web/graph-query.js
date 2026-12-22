/**
 * behold#1027: the graph pane's page logic (web/graph.html).
 *
 * A Cypher box over GET /api/graphdb/query, a resolve box over
 * GET /api/graphdb/resolve with the templates that apply to the node it lands
 * on, and a small drawing of each answer: its nodes and the REF edges among
 * them, derived edges dashed and labelled with their rule. Every answer shows
 * when each source was read. The page only reads: every request it makes is a
 * GET.
 *
 * The pure helpers are exported for web/graph-query.test.js; `initGraphPane`
 * wires them to the page. behold#1182: LadybugDB's badge beside the Cypher
 * heading (#g-engine-badge) moves while a query, a resolve or a template runs
 * and a few seconds after a fresh result set (web/engine-badge.js).
 */
import { bindEngineBadge } from "./engine-badge.js";
import { CAPTIONS, EXAMPLE, INTRO, NO_FINDINGS, QUESTIONS, SCHEMA_TITLE, TABLES, findingSourceName, findingsName, loadedLine, pictureLine } from "./graph-words.js";
import { pairingHtml } from "./pairing-view.js";

/** The route URL for a Cypher query and its parameters. */
export function queryUrl(cypher, params) {
  const q = new URLSearchParams({ cypher });
  if (params && Object.keys(params).length) q.set("params", JSON.stringify(params));
  return `/api/graphdb/query?${q}`;
}

/** The route URL for resolving a resource. */
export function resolveUrl(ref) {
  return `/api/graphdb/resolve?${new URLSearchParams({ ref })}`;
}

/** The route URL for one template on one node. */
export function templateUrl(name, node, inputs = {}) {
  const q = new URLSearchParams({ name, node });
  for (const [k, v] of Object.entries(inputs)) q.set(`in.${k}`, v);
  return `/api/graphdb/template?${q}`;
}

/**
 * The resolve answer's candidates as the page lists them. When the reference
 * named more than one node (a cloud id that chant, an engine and an index all
 * know), each candidate can be opened: resolving its key lands on that one
 * node, with its templates.
 */
export function candidateItems(body) {
  const many = !body?.resolved && (body?.candidates?.length ?? 0) > 1;
  return (body?.candidates ?? []).map((c) => ({ key: c.key, label: `${c.key} (${c.kind}, ${c.source}, matched by ${c.matchedBy})`, open: many }));
}

/** One line per source: what it is and when it was read ("declared" when nothing was read live). */
export function sourceLines(sources) {
  return (sources ?? []).map((s) => {
    // A policy check, lint or an audit: its nodes are its findings, its edges the resources they flag.
    if (s.source === "policy") return `${findingSourceName(s)}: checked ${s.readAt}; ${s.nodes} finding${s.nodes === 1 ? "" : "s"}, ${s.edges} on the graph`;
    const what = `${s.member ? `${s.member}: ` : ""}${s.name}${s.version ? ` ${s.version}` : ""} (${s.source}, ${s.scopeKey})`;
    const when = s.observedAt ? `observed ${s.observedAt}` : "declared source, not observed";
    return `${what}${s.indexVersion ? `, version ${s.indexVersion}` : ""}: ${when}; loaded ${s.readAt}; ${s.nodes} nodes, ${s.edges} edges`;
  });
}

const CANNOT_LIST = /^(.*?): Cloud Control cannot list (\S+): (.*)$/;

/**
 * behold#1177: the status notes, one line each, with a Cloud Control index's
 * "cannot list <type>" notes grouped: one line per source and per answer,
 * naming how many types gave it and which. The answer keeps its words, with
 * the type shown as <type>. A note that stands alone prints unchanged.
 */
export function noteLines(notes) {
  const out = [];
  const groups = new Map();
  for (const n of notes ?? []) {
    const m = typeof n === "string" ? CANNOT_LIST.exec(n) : null;
    if (!m) {
      out.push({ line: n });
      continue;
    }
    const [, scope, type, answer] = m;
    const key = `${scope}\u0000${answer.split(type).join("<type>")}`;
    let g = groups.get(key);
    if (!g) {
      g = { scope, answer: answer.split(type).join("<type>"), types: [], notes: [] };
      groups.set(key, g);
      out.push(g);
    }
    g.types.push(type);
    g.notes.push(n);
  }
  return out.map((x) =>
    x.line !== undefined ? x.line : x.types.length === 1 ? x.notes[0] : `${x.scope}: Cloud Control cannot list ${x.types.length} types (${x.types.join(", ")}). Each answered ${x.answer}`,
  );
}

/** Node positions on a circle, in answer order; small answers get a readable radius. */
export function circleLayout(nodes, size = 520) {
  const n = nodes.length;
  const r = n <= 1 ? 0 : Math.min(size / 2 - 60, 40 + n * 14);
  const c = size / 2;
  const at = {};
  nodes.forEach((node, i) => {
    const a = (2 * Math.PI * i) / Math.max(n, 1) - Math.PI / 2;
    at[node.key] = { x: Math.round(c + r * Math.cos(a)), y: Math.round(c + r * Math.sin(a)) };
  });
  return at;
}

/**
 * behold#1190: the columns of an answer that hold graph keys: every value
 * that is not null is a string `known` has (a Set or Map of Resource keys),
 * and there is at least one. Nothing is guessed from a value's shape: a
 * column of names, kinds or scope keys is not one, however it looks.
 */
export function keyColumns(columns, rows, known) {
  const has = (v) => typeof v === "string" && known.has(v);
  return (columns ?? []).filter((c) => {
    const vals = (rows ?? []).map((r) => (r && typeof r === "object" ? r[c] : undefined)).filter((v) => v !== null && v !== undefined);
    return vals.length > 0 && vals.every(has);
  });
}

/**
 * behold#1190: what an answer's drawing shows, as `{ nodes, edges, lit,
 * keyColumns }`. `known` maps Resource keys to their nodes (`{ key, kind,
 * name, source, scopeKey }`): the rows a page holds (graphdb.json's
 * resources), or none, when only the answer's own drawing names nodes.
 *
 * The nodes are the answer's drawing (its keys, with the REF edges among
 * them) and every value of a key column ({@link keyColumns}), so both ends
 * of each row are drawn. A row that pairs two keys is drawn as an edge from
 * its first key column's value to the other's, labelled with that column's
 * name (`origin: "row"`). behold invents no edges: these are the answer's
 * own rows drawn as the query paired them, not a join behold makes, and the
 * label says which column did. A REF edge between the same two nodes keeps
 * its own line and takes the label. `lit` is every drawn node the answer
 * names. Pure: the ask demo's recorded turns, a visitor's query there and
 * the /graph pane draw with it.
 */
export function answerDrawing(body, known = new Map()) {
  const draw = body?.draw ?? {};
  const byKey = new Map(known);
  for (const n of draw.nodes ?? []) if (n && typeof n.key === "string") byKey.set(n.key, n);
  const cols = keyColumns(body?.columns, body?.rows, byKey);
  const nodes = [...(draw.nodes ?? [])];
  const drawn = new Set(nodes.map((n) => n.key));
  const add = (k) => {
    if (drawn.has(k)) return;
    drawn.add(k);
    nodes.push(byKey.get(k));
  };
  for (const r of body?.rows ?? []) for (const c of cols) if (typeof r[c] === "string") add(r[c]);
  const edges = (draw.edges ?? []).filter((e) => drawn.has(e.from) && drawn.has(e.to)).map((e) => ({ ...e }));
  const [first, ...rest] = cols;
  const seen = new Set();
  for (const r of body?.rows ?? []) {
    const from = r[first];
    for (const c of rest) {
      const to = r[c];
      if (typeof from !== "string" || typeof to !== "string" || from === to || seen.has(`${from}\u0000${to}\u0000${c}`)) continue;
      seen.add(`${from}\u0000${to}\u0000${c}`);
      const ref = edges.find((e) => e.from === from && e.to === to && e.column === undefined);
      if (ref) ref.column = c;
      else edges.push({ from, to, origin: "row", column: c });
    }
  }
  const named = new Set([...(body?.keys ?? []), ...(body?.rows ?? []).flatMap((r) => cols.map((c) => r[c]))]);
  return { nodes, edges, lit: nodes.map((n) => n.key).filter((k) => named.has(k)), keyColumns: cols };
}

/** The room a two-column drawing gives each side's labels, in its own units, and a label's width per character. */
const SIDE = 0.4;
const CHAR = 7.8;
/** An edge label's width per character (12px italic against the nodes' 13px), and a label's height. */
const LABEL_CHAR = 7.2;
const LABEL_HEIGHT = 14;
/** A two-column drawing is at least this wide, in its own units, so a side holds about 24 characters. */
const COLUMNS_WIDTH = 520;
/** How far an edge between two nodes of one column bows out of it. */
const BOW = 16;

/** The column names of the row edges that reach `key`, in answer order. */
const reachedBy = (draw, key) => [...new Set(draw.edges.filter((e) => e.column !== undefined && e.to === key).map((e) => e.column))];

/**
 * behold#1190: a drawing with row edges in two columns: the first key
 * column's nodes on the left, the rest on the right, each in answer order,
 * the taller one `gap` apart, the shorter spread over the same height.
 *
 * behold#1204: the right column is grouped by the column names whose rows
 * reach each node, and each group is headed once with those names
 * (`headings`), so a name every edge shares is written once, not on every
 * edge.
 */
export function columnLayout(draw, width = 520, gap = 34) {
  const from = new Set(draw.edges.filter((e) => e.column !== undefined).map((e) => e.from));
  const left = draw.nodes.filter((n) => from.has(n.key));
  const groups = new Map();
  for (const n of draw.nodes.filter((n) => !from.has(n.key))) {
    const name = reachedBy(draw, n.key).join(", ");
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(n);
  }
  // The right column's slots: each group's heading (when it has a name), then its nodes.
  const right = [...groups].flatMap(([name, list]) => [...(name ? [{ heading: name }] : []), ...list]);
  const height = Math.max(left.length, right.length, 2) * gap + gap;
  const at = {};
  const headings = [];
  // Each column spread over the drawing's height, so a short one does not bunch up in the middle.
  const place = (list, x) => {
    const step = (height - gap) / Math.max(list.length, 1);
    list.forEach((n, i) => {
      const y = Math.round(gap / 2 + step * (i + 0.5));
      if (n.heading !== undefined) headings.push({ text: n.heading, x: Math.round(x), y });
      else at[n.key] = { x: Math.round(x), y, side: x < width / 2 ? "left" : "right" };
    });
  };
  place(left, width * SIDE);
  place(right, width * (1 - SIDE));
  return { at, width, height, headings };
}

/**
 * A label's box, `{ x0, y0, x1, y1 }`, from its baseline point, anchor and
 * text, as a monospace font draws it (`char` units a character).
 */
export function labelBox({ x, y, anchor = "start", text, char = CHAR }) {
  const w = String(text).length * char;
  const x0 = anchor === "end" ? x - w : anchor === "middle" ? x - w / 2 : x;
  return { x0, y0: y - LABEL_HEIGHT + 3, x1: x0 + w, y1: y + 3 };
}

const hits = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** The pairs of labels (indexes into `labels`) whose boxes overlap. behold#1204: a drawing has none. */
export function labelOverlaps(labels) {
  const boxes = labels.map(labelBox);
  const out = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hits(boxes[i], boxes[j])) out.push([i, j]);
  return out;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const clip = (s, n) => (s.length > n ? `${s.slice(0, Math.max(1, n - 3))}...` : s);

/** The words an edge's hover title gives: its ends, the row column or attribute that made it, and a derived edge's rule. */
const edgeTitle = (e) => `${e.from} -> ${e.to}${e.column ? ` (the answer's ${e.column} column)` : ""}${e.viaAttr ? ` via ${e.viaAttr}` : ""}${e.origin === "derived" ? ` (${isPairs(e) ? "paired" : "derived"}: ${e.rule})` : ""}`;

/** behold#1269: an edge the pairing drew (rule `pairs:<file>`), drawn solid; every other derived edge is dashed. */
export const isPairs = (e) => e.origin === "derived" && typeof e.rule === "string" && e.rule.startsWith("pairs:");

/** What the legend says of a solid edge: the pairs files it came from. */
export function pairsLegend(files) {
  return `solid: paired by ${files.join(", ")}, a line of the pairs file`;
}

/** What the legend under a drawing says of its dashed edges: the attributes they were derived from. */
export function derivedLegend(attrs) {
  const named = attrs.length ? ` from ${attrs.join(", ")}` : "";
  return `dashed: derived${named}, a value holding the other's cloud id`;
}

/**
 * The answer's drawing as `{ width, height, nodes, edges, labels, legend }`:
 * where each node sits, each edge's path, and every label with where it is
 * drawn. Pure, so the tests can check no two labels overlap.
 *
 * A drawing with labelled edges (behold#1190, {@link answerDrawing}) is laid
 * out in two columns ({@link columnLayout}), the row column's name heading
 * the nodes it reaches; otherwise the nodes sit on a circle, each name on
 * the circle's outer side. behold#1204: an edge between two nodes of one
 * column bows into the space between the columns rather than running over
 * the nodes between. A derived edge whose attribute no other derived edge
 * shares carries it as a label, where one fits without overlapping another;
 * the legend under the drawing names every such attribute and says what a
 * dashed edge is. A node's name that would overlap one already placed moves
 * above or below its dot. The view fits what is drawn.
 */
export function drawLayout(draw, size = 520) {
  const nodes = draw?.nodes ?? [];
  if (!nodes.length) return null;
  const labelled = (draw.edges ?? []).some((e) => e.column !== undefined);
  const lay = labelled ? columnLayout({ nodes, edges: draw.edges }, Math.max(size, COLUMNS_WIDTH)) : { at: circleLayout(nodes, size), width: size, height: size, headings: [] };
  const at = lay.at;
  const c = { x: lay.width / 2, y: lay.height / 2 };
  const placed = [];
  const free = (l) => placed.every((p) => !hits(labelBox(p), labelBox(l)));
  const put = (l) => (placed.push(l), l);
  const labels = [];
  for (const h of lay.headings) labels.push(put({ kind: "heading", x: h.x - 4, y: h.y + 4, anchor: "start", text: h.text, char: LABEL_CHAR }));
  const room = Math.floor((lay.width * SIDE - 18) / CHAR);
  for (const n of nodes) {
    const p = at[n.key];
    const name = n.name || n.key;
    const text = labelled ? clip(name, room) : clip(name, 32);
    const out = labelled ? p.side === "left" : p.x < c.x - 1;
    const tries = labelled
      ? [{ x: out ? p.x - 12 : p.x + 12, y: p.y + 4, anchor: out ? "end" : "start" }]
      : [
          { x: out ? p.x - 12 : p.x + 12, y: p.y + 4, anchor: out ? "end" : "start" },
          { x: p.x, y: p.y - 12, anchor: "middle" },
          { x: p.x, y: p.y + 22, anchor: "middle" },
        ];
    const tried = tries.map((t) => ({ kind: "node", key: n.key, text, char: CHAR, ...t }));
    labels.push(put(tried.find(free) ?? tried[0]));
  }
  const edges = (draw.edges ?? [])
    .filter((e) => at[e.from] && at[e.to])
    .map((e) => {
      const a = at[e.from];
      const b = at[e.to];
      const same = labelled && a.side === b.side;
      // An edge within one column bows into the space between the columns, deeper the further it runs,
      // so it crosses no name; any other is a straight line.
      const dir = a.side === "left" ? 1 : -1;
      const depth = Math.min(12 + Math.abs(b.y - a.y) * 0.2, lay.width * (1 - 2 * SIDE) * 0.4);
      const apex = same ? { x: a.x + dir * depth, y: (a.y + b.y) / 2 } : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const path = same ? `M${a.x},${a.y} Q${a.x + dir * depth * 2},${apex.y} ${b.x},${b.y}` : `M${a.x},${a.y} L${b.x},${b.y}`;
      return { ...e, path, apex, line: same ? null : { x1: a.x, y1: a.y, x2: b.x, y2: b.y } };
    });
  // A derived edge's attribute is written on it when no other derived edge shares it; the legend names them all.
  const paired = edges.filter(isPairs);
  const derived = edges.filter((e) => e.origin === "derived" && !isPairs(e));
  const attrs = [...new Set(derived.map((e) => e.viaAttr).filter(Boolean))];
  for (const e of derived) {
    if (!e.viaAttr || derived.filter((d) => d.viaAttr === e.viaAttr).length > 1) continue;
    const tries = [
      { x: e.apex.x + 6, y: e.apex.y + 4, anchor: "start" },
      { x: e.apex.x, y: e.apex.y - 6, anchor: "middle" },
      { x: e.apex.x, y: e.apex.y + 16, anchor: "middle" },
    ];
    const l = tries.map((t) => ({ kind: "edge", text: e.viaAttr, char: LABEL_CHAR, ...t })).find(free);
    if (l) labels.push(put(l));
  }
  const legend = derived.length ? derivedLegend(attrs) : "";
  const pairsNote = paired.length ? pairsLegend([...new Set(paired.map((e) => e.rule.slice("pairs:".length)))]) : "";
  // The view fits what is drawn, every name whole, with a margin.
  const boxes = [...labels.map(labelBox), ...Object.values(at).map((p) => ({ x0: p.x - 10, y0: p.y - 10, x1: p.x + 10, y1: p.y + 10 }))];
  const m = 8;
  const box = { x: Math.floor(Math.min(...boxes.map((b) => b.x0)) - m), y: Math.floor(Math.min(...boxes.map((b) => b.y0)) - m) };
  box.width = Math.ceil(Math.max(...boxes.map((b) => b.x1)) + m - box.x);
  box.height = Math.ceil(Math.max(...boxes.map((b) => b.y1)) + m - box.y);
  return { box, at, edges, labels, legend, pairsLegend: pairsNote };
}

/**
 * The answer's drawing as SVG text ({@link drawLayout}). Each node carries
 * its key; the keys in `lit` (behold#1163, the ask demo) are drawn lit.
 */
export function drawSvg(draw, size = 520, lit = []) {
  const on = new Set(lit);
  const lay = drawLayout(draw, size);
  if (!lay) return "";
  const edges = lay.edges
    .map((e) => {
      const label = e.column ? ` data-label="${esc(e.column)}"` : "";
      const attrs = `class="g-edge${e.origin === "derived" ? " derived" : ""}${isPairs(e) ? " pairs" : ""}${e.origin === "row" ? " row" : ""}"${label}`;
      const tip = `<title>${esc(edgeTitle(e))}</title>`;
      return e.line
        ? `<line ${attrs} x1="${e.line.x1}" y1="${e.line.y1}" x2="${e.line.x2}" y2="${e.line.y2}" marker-end="url(#g-arrow)">${tip}</line>`
        : `<path ${attrs} d="${e.path}" fill="none" marker-end="url(#g-arrow)">${tip}</path>`;
    })
    .join("");
  const text = (l, cls) => `<text${cls ? ` class="${cls}"` : ""} x="${Math.round(l.x)}" y="${Math.round(l.y)}"${l.anchor === "start" ? "" : ` text-anchor="${l.anchor}"`}>`;
  const words = lay.labels
    .filter((l) => l.kind !== "node")
    .map((l) => `${text(l, "g-edge-label")}${esc(l.text)}</text>`)
    .join("");
  const name = new Map(lay.labels.filter((l) => l.kind === "node").map((l) => [l.key, l]));
  const dots = (draw.nodes ?? [])
    .map((n) => {
      const p = lay.at[n.key];
      return `<g class="g-node ${esc(n.source)}${on.has(n.key) ? " lit" : ""}" data-key="${esc(n.key)}"><circle cx="${p.x}" cy="${p.y}" r="7"><title>${esc(`${n.key} (${n.kind}, ${n.scopeKey})`)}</title></circle>${text(name.get(n.key))}<title>${esc(n.key)}</title>${esc(name.get(n.key).text)}</text></g>`;
    })
    .join("");
  // The legend sits under the drawing, with a dashed sample of what it explains, and a solid one for the pairing's edges.
  const { x, y, width } = lay.box;
  const bottom = y + lay.box.height;
  const rowsOf = [lay.legend ? { text: lay.legend, cls: "" } : null, lay.pairsLegend ? { text: lay.pairsLegend, cls: " pairs" } : null].filter(Boolean);
  const legendWidth = rowsOf.length ? 44 + Math.max(...rowsOf.map((r) => r.text.length)) * LABEL_CHAR + 8 : 0;
  const legend = rowsOf
    .map((r, i) => `<g class="g-legend${r.cls}"><line x1="${x + 8}" y1="${bottom + 6 + i * 18}" x2="${x + 36}" y2="${bottom + 6 + i * 18}"/><text class="g-edge-label" x="${x + 44}" y="${bottom + 10 + i * 18}">${esc(r.text)}</text></g>`)
    .join("");
  const w = Math.ceil(Math.max(width, legendWidth));
  const h = lay.box.height + (rowsOf.length ? 6 + rowsOf.length * 18 : 0);
  return `<svg viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="answer graph"><defs><marker id="g-arrow" viewBox="0 0 10 10" refX="16" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="g-arrowhead"/></marker></defs>${edges}${words}${dots}${legend}</svg>`;
}

/**
 * behold#1206: a readable name for a graph key. A chant member's key
 * (`<member>/<id>`) reads as its id, the name the code declares it by (and
 * the row's name column, when it has one, is not said twice). Any other key
 * (an index's or an engine's, which starts with its scope) reads as the
 * resource's name when `known` (a Map of keys to `{ name }`) has one, else
 * its last `/` segment, decoded. A key is never shortened to a cut-off prefix.
 */
export function keyName(key, known = new Map()) {
  const k = String(key);
  const decode = (v) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  const at = k.indexOf("/");
  const member = at > 0 ? k.slice(0, at) : "";
  if (member && member !== "cloud" && member !== "engine" && at < k.length - 1) return decode(k.slice(at + 1));
  const name = known.get(key)?.name;
  if (typeof name === "string" && name) return name;
  return decode(k.split("/").filter(Boolean).pop() ?? k);
}

/**
 * Whether every row's `address` names the resource its `key` does, so that one column can stand for both: the key ends
 * with the address, an instance's index aside, and no two keys share one.
 */
export function keySaidByAddress(columns, rows) {
  if (!columns.includes("key") || !columns.includes("address")) return false;
  const keyOf = new Map();
  return rows.every((r) => {
    if (r.key === null || r.key === undefined) return true;
    if (typeof r.key !== "string" || typeof r.address !== "string" || !r.address) return false;
    const plain = (s) => s.replace(/\[[^\]]*\]/g, "").replaceAll("/", ".");
    if (!`.${plain(r.key)}`.endsWith(`.${plain(r.address)}`)) return false;
    if (keyOf.has(r.address) && keyOf.get(r.address) !== r.key) return false;
    keyOf.set(r.address, r.key);
    return true;
  });
}

/** Text with what stands between backticks as `<code>`, as HTML text. */
const codeHtml = (text) => esc(text).replace(/`([^`\n]+)`/g, "<code>$1</code>");

/** The tables and columns of the graph as HTML text, from the status answer's `schema`. A column's type and values are its tooltip. */
export function schemaHtml(schema) {
  return (schema ?? [])
    .map((t) => {
      const shape = t.from ? `(${t.from})-[:${t.name}]->(${t.to})` : `(:${t.name})`;
      const about = Object.prototype.hasOwnProperty.call(TABLES, t.name) ? ` ${esc(TABLES[t.name])}` : "";
      const cols = t.columns.map((c) => `<code title="${esc(c.values ? `${c.type}: ${c.values.join(", ")}` : c.type)}">${esc(c.name)}</code>`).join(" ");
      return `<div class="g-table"><b>${esc(shape)}</b>${about}${cols ? `<div>${cols}</div>` : ""}</div>`;
    })
    .join("");
}

/** What stands above an answer, as HTML text: what the question answers. What a column holds is its header's tooltip. */
export function aboutHtml(says) {
  return says ? `<p>${esc(says)}</p>` : "";
}

/** The columns that say which resource a row is about, not something about it. */
const SAYS_WHICH = new Set(["key", "name"]);
/** Whether every row says nothing beyond the resource it is about: its other columns are all empty. */
export function saysNothing(columns, rows) {
  const about = (columns ?? []).filter((c) => !SAYS_WHICH.has(c));
  const empty = (v) => v === null || v === undefined || v === "" || (typeof v === "object" && !Object.values(v).some((x) => !empty(x)));
  return about.length > 0 && rows.length > 0 && rows.every((r) => about.every((c) => empty(r[c]) || r[c] === "[]" || r[c] === "{}"));
}

/** A type cut to fit beside a name: words leave from the second on, so its start and its end stay. */
function shortType(type, room) {
  const words = type.split("_");
  while (words.length > 2 && words.join("_").length > room) words.splice(1, 1);
  return words.join("_");
}
/** A dot's label, `type name`: two resources of one name are told apart. Terraform's type is in the key, without its provider's prefix; another source's is the end of its kind. */
export function dotLabel(n, most = 32) {
  const name = String(n.name || n.key);
  const block = /(?:^|[./])(?:data\.)?([a-z0-9]+)_([a-z0-9_]+)\.([^./]+)$/.exec(n.key || "");
  if (block && block[3].replace(/\[.*$/, "") === name.replace(/\[.*$/, "")) return `${shortType(block[2], most - name.length - 1)} ${name}`;
  const parts = String(n.kind || "").split("::");
  if (parts.length < 3 || parts[0] === "Terraform") return name;
  const type = parts.slice(-2).join(" ");
  return `${type} ${name}`.length <= most ? `${type} ${name}` : `${parts.at(-1)} ${name}`;
}

/** What an answer with no rows says: what it means and what to do next. */
export function emptyText({ question, cypher = "", findings = 0, where = "serve" }) {
  // The question is offered with no finding loaded only once a policy check ran.
  if (!findings && question === "findings-denied") return NO_FINDINGS.checked;
  if (!findings && /\b(Finding|FLAGS)\b/.test(cypher)) return NO_FINDINGS[where];
  const none = question && QUESTIONS[question]?.none;
  return none ?? `No rows: nothing in the graph matches. “${SCHEMA_TITLE}” lists the names a query can use.`;
}

/**
 * A table of the answer's rows as HTML text. With `keys` (behold#1206, the
 * columns that hold graph keys, {@link keyColumns}), each of those cells
 * shows {@link keyName} over `known`, with the whole key on hover. A policy
 * finding's `message` is prose: it wraps, with its `code` set apart. Its id, in
 * `finding`, is cut on the page and whole on hover and when copied. `meanings`
 * (column to words) are the headers' tooltips. With `foldKey`, a `key` column
 * whose `address` says the same is left out ({@link keySaidByAddress}), the key
 * then being the row's and its address's tooltip.
 */
export function rowsTable(columns, rows, { keys = [], known = new Map(), meanings = {}, foldKey = false } = {}) {
  if (!rows?.length) return "<p class=\"g-muted\">No rows.</p>";
  const cell = (v) => esc(typeof v === "string" ? v : JSON.stringify(v));
  const isKey = new Set(keys);
  const fold = foldKey && keySaidByAddress(columns, rows);
  const shown = fold ? columns.filter((c) => c !== "key") : columns;
  const means = (c) => (Object.prototype.hasOwnProperty.call(meanings, c) ? ` title="${esc(meanings[c])}"` : "");
  const head = shown.map((c) => `<th${means(c)}>${esc(c)}</th>`).join("");
  // Each cell's whole value on hover too, for a page that cuts long cells short (behold#1190, the ask demo).
  // Beside a message, an address breaks after its separators, so the message keeps the width.
  const breaks = columns.includes("message") ? (html) => html.replace(/[./_]+(?=[^./_\s])/g, "$&<wbr>") : (html) => html;
  const td = (c, v, r) => {
    if (fold && c === "address" && r.key) return `<td title="${cell(r.key)}">${breaks(cell(v))}</td>`;
    if (typeof v === "string" && c === "message") return `<td class="g-message">${cell(v).replace(/[^\s`]{24,}/g, breaks).replace(/`([^`\n]+)`/g, "<code>$1</code>")}</td>`;
    if (typeof v === "string" && c === "finding") return `<td class="g-id" title="${cell(v)}"><span>${cell(v)}</span></td>`;
    return isKey.has(c) && typeof v === "string" ? `<td class="g-key" title="${cell(v)}">${esc(keyName(v, known))}</td>` : `<td title="${cell(v)}">${breaks(cell(v))}</td>`;
  };
  const body = rows.map((r) => `<tr${fold && r.key ? ` title="${cell(r.key)}"` : ""}>${shown.map((c) => td(c, r[c], r)).join("")}</tr>`).join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** The refusal text a failed answer shows: the error, and the install line when the peer is missing. */
export function refusalText(body) {
  if (!body) return "No answer.";
  const lines = [body.error ?? "Refused."];
  if (body.code === "graph-peer-missing") lines.push(`Install: ${body.install}`, ...(body.stillWorks ?? []).map((w) => `Still works: ${w}`));
  else if (body.remedy) lines.push(body.remedy);
  return lines.join("\n");
}

/** The catalog's templates that start from the findings, not from a resource. */
export function findingTemplates(templates) {
  return (templates ?? []).filter((t) => t.start === "findings");
}

/** behold#1180: the line under the template list in a bundle, when it lists a search template. */
export const STATIC_SEARCH_LINE = "Search templates run on behold serve; the Cypher templates run in this page.";

/**
 * One template's button: its label, whether it is disabled, and its tooltip.
 * `bundle` is undefined on the server, where every available template runs.
 * In a bundle (`{ estate, searches }`, behold#1180) a search template runs
 * only when the bundle has an estate view and `--q` captured the exact query
 * it expands to; resolve gives that query for a template without inputs.
 */
export function templateControl(t, bundle) {
  const label = `${t.title}${t.language === "cypher" ? " (Cypher)" : ""}${t.origin === "project" ? ", this project's" : ""}`;
  if (t.available === false) return { label, disabled: true, title: `${t.refusal} ${t.install}`, staticSearch: false };
  if (!bundle || t.language !== "search") return { label, disabled: false, title: "", staticSearch: false };
  const q = t.expanded?.query?.trim();
  if (bundle.estate && q && (bundle.searches ?? []).includes(q)) return { label, disabled: false, title: "Opens the estate view, which this export captured the query for.", staticSearch: false };
  const capture = bundle.estate && q ? ` This export did not capture it; behold export --q "${q}" captures it.` : "";
  return { label, disabled: true, title: `Runs on behold serve; the Cypher templates run in this page.${capture}`, staticSearch: true };
}

/* c8 ignore start: the DOM half, driven by the page */
/**
 * `opts` (behold#1180) is for a bundle's page: `bundle` ({ estate, searches })
 * limits the search templates as {@link templateControl} says, and
 * `viewLinks: false` hides an answer's estate link. The server passes none.
 * `where: "folder"` is the folder page's pane, which reads the status itself
 * and draws with what this answers.
 */
export function initGraphPane(doc = document, fetchJson = (u) => fetch(u, { headers: { accept: "application/json" } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) })), opts = {}) {
  const viewLinks = opts.viewLinks !== false;
  const where = opts.where ?? (opts.bundle ? "bundle" : "serve");
  const $ = (id) => doc.getElementById(id);
  const badge = bindEngineBadge($("g-engine-badge"));
  /** A read the visitor asked for: the badge moves while it runs. The pane's own status read is not one. */
  const ask = (url) => badge.run(fetchJson(url));
  let findings = 0; // how many are loaded
  let asked = null; // the question whose query is in the Cypher box, as `{ t, title, cypher, params }`
  $("g-intro").innerHTML = codeHtml(INTRO[where]);
  for (const e of doc.querySelectorAll("[data-caption]")) e.textContent = CAPTIONS[e.dataset.caption];
  $("g-example").textContent = EXAMPLE.label;
  $("g-example").title = EXAMPLE.cypher;
  $("g-example").addEventListener("click", () => {
    $("g-cypher").value = EXAMPLE.cypher;
    $("g-params").value = "";
    $("g-cypher-form").requestSubmit();
  });
  $("g-about").innerHTML = `<p>${esc(CAPTIONS.answer)}</p>`;
  /** Draw an answer under `title`; `question` is the template it came from, and without one it is the visitor's own query. */
  const show = (answer, { title = "Answer", question = null, cypher = "" } = {}) => {
    const { status, body } = answer;
    const ok = status === 200;
    const table = ok && !!body.columns;
    const words = question ? QUESTIONS[question.name] : undefined;
    // A question whose rows hold nothing but the resource asked about gets its sentence, not a row of blanks.
    const rows = !table || (words?.none && saysNothing(body.columns, body.rows ?? [])) ? [] : (body.rows ?? []);
    const drawing = ok ? answerDrawing(body) : { nodes: [], edges: [] };
    const meanings = words?.columns ?? {};
    const foldKey = question?.start === "findings";
    $("g-asked").textContent = title;
    $("g-error").textContent = ok ? "" : refusalText(body);
    $("g-about").innerHTML = table ? aboutHtml(words?.says ?? question?.note ?? (rows.length ? "Each row is one match of your query." : "")) : "";
    // behold#1190: both ends of each row, where the answer's drawing names them.
    const most = drawing.edges.some((e) => e.column !== undefined) ? 24 : 32;
    const line = pictureLine(drawing);
    $("g-draw").innerHTML = drawSvg({ ...drawing, nodes: drawing.nodes.map((n) => ({ ...n, name: dotLabel(n, most) })) }) + (line ? `<p class="g-caption">${esc(line)}</p>` : "");
    if (!table) $("g-rows").innerHTML = "";
    else if (rows.length) $("g-rows").innerHTML = rowsTable(body.columns, rows, { meanings, foldKey });
    else $("g-rows").innerHTML = `<p>${codeHtml(emptyText({ question: question?.name, cypher, findings, where }))}</p>`;
    if (body?.sources) $("g-sources").textContent = sourceLines(body.sources).join("\n");
    const link = $("g-link");
    if (viewLinks && ok && body.link) {
      link.href = body.link;
      link.hidden = false;
    } else link.hidden = true;
  };
  /** The values a question asks the visitor for, or null when one is not given. */
  const askInputs = (t) => {
    const inputs = {};
    for (const i of t.inputs ?? []) {
      const v = globalThis.prompt?.(`${t.title}: ${i.description}`);
      if (!v) return null;
      inputs[i.name] = v;
    }
    return inputs;
  };
  /** Run one template, asking for its inputs first, and put its query in the Cypher box; with `keepTyped`, not over a query the visitor has written there since. */
  const runTemplate = async (t, node, given, { keepTyped = false } = {}) => {
    const inputs = given ?? askInputs(t);
    if (!inputs) return;
    const a = await ask(templateUrl(t.name, node, inputs));
    if (a.status === 200 && a.body.search) {
      // A search template draws in behold's own view, through the q key.
      globalThis.location.href = a.body.link;
      return;
    }
    const title = node ? `${t.title}: ${node}` : t.title;
    const x = a.body?.expanded;
    if (x?.query && !(keepTyped && $("g-cypher").value !== asked?.cypher)) {
      const params = Object.keys(x.params ?? {}).length ? JSON.stringify(x.params) : "";
      $("g-cypher").value = x.query;
      $("g-params").value = params;
      asked = { t, title, cypher: x.query, params };
    }
    show(a, { title, question: t, cypher: x?.query });
  };
  /** The questions that start from the findings, while some are loaded, and else what to do to load some. */
  const findingQuestions = async (sources) => {
    const box = $("g-findings");
    if (!box) return;
    const r = findings ? await fetchJson("/api/graphdb/templates") : null;
    const list = findingTemplates(r?.status === 200 ? r.body.templates : []);
    const menu = $("g-finding-templates");
    menu.innerHTML = "";
    for (const t of list) {
      const b = doc.createElement("button");
      b.type = "button";
      b.textContent = templateControl(t, opts.bundle).label;
      if (t.note) b.title = t.note;
      b.addEventListener("click", () => runTemplate(t, ""));
      menu.append(b);
    }
    sayFindings(sources);
  };
  /** The findings' heading and caption: what they are called, and where each came from. */
  const sayFindings = (sources) => {
    $("g-findings-title").textContent = `About the ${findingsName(sources)}`;
    $("g-findings-note").innerHTML = codeHtml([findings ? CAPTIONS.findings : (sources ?? []).some((s) => s.scopeKey?.startsWith("policy/")) ? NO_FINDINGS.checked : NO_FINDINGS[where], loadedLine(sources)].filter(Boolean).join(" "));
  };
  /** What a status answer says of the graph: its sources, notes, tables and findings. */
  const showStatus = (body) => {
    findings = body.counts.findings;
    $("g-sources").textContent = sourceLines(body.sources).join("\n");
    $("g-notes").textContent = noteLines(body.notes).join("\n");
    $("g-schema").innerHTML = schemaHtml(body.schema);
    sayFindings(body.sources);
  };
  const status = async (rebuild = false) => {
    const s = await fetchJson(rebuild ? "/api/graphdb?rebuild=1" : "/api/graphdb");
    if (s.status !== 200) return show(s);
    const peer = s.body.peer;
    $("g-peer").textContent = peer?.available ? `LadybugDB ${peer.version ?? ""}`.trim() : refusalText(peer?.refusal);
    $("g-counts").textContent = `${s.body.counts.resources} resources, ${s.body.counts.refs} edges (${s.body.counts.derived} derived), ${s.body.counts.cloudIds} cloud ids${s.body.counts.findings ? `, ${s.body.counts.findings} ${findingsName(s.body.sources)}` : ""}`;
    showStatus(s.body);
    await findingQuestions(s.body.sources);
    // behold#1269: the pairing between declared blocks and the listing, one block per pairs file.
    if ($("g-pairing")) $("g-pairing").innerHTML = pairingHtml(s.body.pairing);
  };
  // behold#1271: a new local index version is picked up on the next read; this asks for one by hand.
  // A bundle's page holds a fixed set of rows: nothing to read again.
  if (opts.bundle && $("g-read-again")) $("g-read-again").hidden = true;
  $("g-read-again")?.addEventListener("click", async () => {
    const b = $("g-read-again");
    b.disabled = true;
    try {
      await status(true);
    } finally {
      b.disabled = false;
    }
  });
  // Coming back to the tab reads the status again, which picks up an index written meanwhile.
  doc.addEventListener?.("visibilitychange", () => {
    if (where !== "folder" && doc.visibilityState === "visible") status();
  });
  $("g-cypher-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    let params;
    const raw = $("g-params").value.trim();
    if (raw) {
      try {
        params = JSON.parse(raw);
      } catch {
        $("g-error").textContent = 'The values are not JSON. Write them as an object, such as {"key": "aws_s3_bucket.logs"}.';
        return;
      }
    }
    const cypher = $("g-cypher").value;
    // A question's own query, asked again as it stands, is still that question.
    const same = asked && asked.cypher === cypher && asked.params === raw ? asked : null;
    show(await ask(queryUrl(cypher, params)), same ? { title: same.title, question: same.t, cypher } : { title: "Your query", cypher });
  });
  $("g-resolve-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const r = await ask(resolveUrl($("g-ref").value));
    show(r);
    if (r.status === 200) $("g-about").innerHTML = `<p>${esc(CAPTIONS.answer)}</p>`;
    const list = $("g-candidates");
    list.innerHTML = "";
    if (r.status !== 200) return;
    if (!r.body.candidates.length) {
      const li = doc.createElement("li");
      li.textContent = `Nothing here is called ${$("g-ref").value.trim()}. A name, id or address has to match whole.`;
      list.append(li);
    }
    for (const c of candidateItems(r.body)) {
      const li = doc.createElement("li");
      li.textContent = c.label;
      if (c.open) {
        const b = doc.createElement("button");
        b.type = "button";
        b.textContent = "open";
        b.title = `Resolve ${c.key}`;
        b.addEventListener("click", () => {
          $("g-ref").value = c.key;
          $("g-resolve-form").requestSubmit();
        });
        li.append(" ", b);
      }
      list.append(li);
    }
    const menu = $("g-templates");
    menu.innerHTML = "";
    const node = r.body.resolved ? r.body.candidates[0].key : null;
    if (r.body.templates?.length) {
      const p = doc.createElement("p");
      p.className = "g-caption";
      p.textContent = r.body.templates.some((t) => t.language === "search") && where === "serve" ? CAPTIONS.resolved : CAPTIONS.questions;
      menu.append(p);
    }
    let staticSearch = false;
    for (const t of r.body.templates ?? []) {
      const b = doc.createElement("button");
      b.type = "button";
      const c = templateControl(t, opts.bundle);
      b.textContent = c.label;
      b.disabled = c.disabled;
      if (c.title) b.title = c.title;
      staticSearch ||= c.staticSearch;
      b.addEventListener("click", () => runTemplate(t, node));
      menu.append(b);
    }
    if (staticSearch) {
      const line = doc.createElement("p");
      line.className = "g-muted";
      line.textContent = STATIC_SEARCH_LINE;
      menu.append(line);
    }
  });
  if (where !== "folder") status();
  return { show, showStatus, askInputs, runTemplate };
}
/* c8 ignore stop */
