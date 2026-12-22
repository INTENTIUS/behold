// behold#1308: a policy verdict on the graph. Pure: which card each finding
// names, and the marks to draw. app.js draws them the way it draws a change
// set's (#681): a ring and a tag on the card, gone when the verdict is.
//
// A card's id is `<member>/<root>/<block path>`: module calls are path
// segments and a counted block's instance card adds Terraform's key
// (src/instance-cards.ts): `module.app[0].aws_eip.pool[1]` is
// `<member>/<root>/module.app[0]/aws_eip.pool[1]`, under the block card
// `<member>/<root>/module.app/aws_eip.pool`. A finding names an address in
// one root. Where its root is:
//
// - a report's root: the terragucci answer's root with that path, by member
//   and name (src/terragucci-overlay.ts).
// - behold's own check: the plan names no root, but its configuration
//   declares its managed resources (`source.declared`, behold#1311). With
//   several roots drawn, the findings go to the one root whose drawn block
//   cards hold every declared resource. None or more than one: nothing is
//   marked. A single root places them unless the plan declares resources and
//   none of them is drawn there.
//
// An address goes to its instance card when that card is drawn, else to its
// block card, else nowhere. Nothing is guessed: an address that does not
// parse, or a root that is not drawn, marks no card.

import { findingExtras } from "./policy-verdict.js";

/** One address split into its module calls and its resource, keys kept. Null when it is not an address. */
export function parseAddress(address) {
  if (typeof address !== "string" || !address || /\s/.test(address)) return null;
  // Tokens split at dots outside an instance key (a quoted key may hold a dot).
  const tokens = [];
  let cur = "";
  for (let i = 0; i < address.length; i++) {
    const c = address[i];
    if (c === "[") {
      const m = /^\[(?:\d+|"(?:[^"\\]|\\.)*")\]/.exec(address.slice(i));
      if (!m) return null;
      cur += m[0];
      i += m[0].length - 1;
    } else if (c === ".") {
      tokens.push(cur);
      cur = "";
    } else cur += c;
  }
  tokens.push(cur);
  if (tokens.some((t) => !t || !/^[A-Za-z_][A-Za-z0-9_-]*(\[(?:\d+|"(?:[^"\\]|\\.)*")\])?$/.test(t))) return null;
  const modules = [];
  let i = 0;
  while (tokens[i] === "module" && i + 1 < tokens.length) {
    modules.push(`module.${tokens[i + 1]}`);
    i += 2;
  }
  const rest = tokens.slice(i);
  // A resource is `type.name` or `data.type.name`; a key only on the name.
  const dataSource = rest[0] === "data";
  if (rest.length !== (dataSource ? 3 : 2)) return null;
  if (rest.slice(0, -1).some((t) => t.includes("["))) return null;
  return { modules, resource: rest.join(".") };
}

const unkey = (s) => s.replace(/\[(?:\d+|"(?:[^"\\]|\\.)*")\]$/, "");

/** The card ids an address may be, most exact first: its instance card, then its block card. Empty when it is not an address. */
export function cardIdsFor(prefix, address) {
  const a = parseAddress(address);
  if (!a) return [];
  const exact = prefix + [...a.modules, a.resource].join("/");
  const block = prefix + [...a.modules.map(unkey), unkey(a.resource)].join("/");
  return exact === block ? [exact] : [exact, block];
}

/** The Terraform roots the graph draws, as `<member>/<root>/` prefixes: a node with `attrs.root` whose id holds `/<root>/`. */
export function rootPrefixes(nodes) {
  const out = new Set();
  for (const n of nodes || []) {
    const root = n && n.attrs && n.attrs.root;
    if (typeof root !== "string" || !root) continue;
    const at = n.id.indexOf(`/${root}/`);
    if (at < 0) continue;
    out.add(n.id.slice(0, at + root.length + 2));
  }
  return [...out].sort();
}

/**
 * Why a finding marks no card (behold#1313): `label` is the few words its row shows, `why` the reason, `fix` what to
 * do about it, in a short line under the row.
 */
export const OFF_GRAPH = {
  noResource: { label: "no resource", why: "the finding names no resource" },
  notCard: { label: "no card", why: "no card on the graph is this resource", fix: "Zoom to resources, or save the plan again from the source drawn now." },
  rootNotDrawn: { label: "root not drawn", why: "its root is not on the graph", fix: "Serve the directory that holds the plan's root." },
  rootUnknown: { label: "root unclear", why: "the plan's root could not be told from the roots on the graph", fix: "Serve only the plan's root, or check a plan saved from a root on the graph." },
};

/**
 * The plan's root is a directory behold's scan skipped (src/policy-check.ts `skippedRootOf`): say so with the scan's
 * own reason, which the graph's note carries too.
 */
export function skippedOff(skipped) {
  const dir = !skipped.dir || skipped.dir === "." ? "project root" : skipped.dir;
  return { label: "root not drawn", why: `behold skipped ${dir}: ${skipped.why}`, fix: `${dir}: ${skipped.why}` };
}

/**
 * The card prefix a view's findings are placed under, or why there is none. `ctx` is {nodes, tgRoots}: the graph's
 * nodes and the terragucci answer's roots ({member, name, path}).
 */
export function viewPrefix(view, ctx) {
  if (view.source && view.source.kind === "report") {
    const r = (ctx.tgRoots || []).find((x) => x.path === view.root);
    if (!r) return { prefix: null, why: OFF_GRAPH.rootNotDrawn };
    const prefix = `${r.member}/${r.name}/`;
    return rootPrefixes(ctx.nodes).includes(prefix) ? { prefix } : { prefix: null, why: OFF_GRAPH.rootNotDrawn };
  }
  const placed = localPrefix(view, ctx);
  // behold#1313: a root behold skipped says why, in the scan's words.
  const skipped = view.source && view.source.skippedRoot;
  return placed.prefix === null && skipped && typeof skipped.why === "string" ? { prefix: null, why: skippedOff(skipped) } : placed;
}

/** A local check's prefix: the one drawn root that holds the plan's declared resources. */
function localPrefix(view, ctx) {
  const all = rootPrefixes(ctx.nodes);
  if (!all.length) return { prefix: null, why: OFF_GRAPH.rootNotDrawn };
  const declared = view.source && Array.isArray(view.source.declared) ? view.source.declared : [];
  const drawn = ctx.drawn instanceof Set ? ctx.drawn : new Set(ctx.drawn || []);
  // A declared address's block card under a root: an unkeyed address has one card id.
  const has = (prefix, address) => cardIdsFor(prefix, address).some((id) => drawn.has(id));
  if (all.length === 1) {
    const unknown = declared.length && !declared.some((a) => has(all[0], a));
    return unknown ? { prefix: null, why: OFF_GRAPH.rootUnknown } : { prefix: all[0] };
  }
  const matches = declared.length ? all.filter((prefix) => declared.every((a) => has(prefix, a))) : [];
  return matches.length === 1 ? { prefix: matches[0] } : { prefix: null, why: OFF_GRAPH.rootUnknown };
}

/** Where one finding is: `{node}` for its card, or `{why}` when it is not on the graph. `drawn` is the set of drawn card ids. */
export function placeFinding(finding, place, drawn) {
  if (!finding.resource) return { why: OFF_GRAPH.noResource };
  if (!place.prefix) return { why: place.why };
  const ids = cardIdsFor(place.prefix, finding.resource);
  if (!ids.length) return { why: OFF_GRAPH.notCard };
  const id = ids.find((x) => drawn.has(x));
  return id ? { node: id } : { why: OFF_GRAPH.notCard };
}

/**
 * Every view's findings placed on the graph, and the marks per card. `places` holds, per view (same order), its
 * denials' and warnings' places. A card with a denial takes the failed tone; one with only warnings the warning tone.
 * Each card's findings carry what the Inspect pane shows: message, rule, resource, engine and the view's root.
 */
export function policyMarks(views, given) {
  // A resource stacked into one card with others like it (src/stack-lens.ts `_stackOf`) is drawn, on that card.
  const stacked = new Map();
  for (const n of given.nodes || []) for (const m of (n.attrs && Array.isArray(n.attrs._stackOf) && n.attrs._stackOf) || []) if (m && m.id) stacked.set(m.id, n.id);
  const drawn = new Set([...(given.drawn || []), ...stacked.keys()]);
  const ctx = { ...given, drawn };
  const nodes = {};
  const places = (views || []).map((view) => {
    const place = viewPrefix(view, ctx);
    const at = (kind) => (f) => {
      const at = placeFinding(f, place, drawn);
      const p = at.node && stacked.has(at.node) ? { node: stacked.get(at.node) } : at;
      if (p.node) {
        const m = (nodes[p.node] ??= { tone: "warning", denials: [], warnings: [] });
        m[kind].push({ message: f.message, rule: f.rule || null, resource: f.resource, engine: view.engine || null, root: view.root, ...findingExtras(view, f) });
        if (kind === "denials") m.tone = "failed";
      }
      return p;
    };
    return { denials: view.denials.map(at("denials")), warnings: view.warnings.map(at("warnings")) };
  });
  return { nodes, places };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** An empty mark for a card. */
const blank = () => ({ tone: "warning", denials: [], warnings: [] });

/**
 * `marks` with the cards that carry something besides a policy verdict: a lint error (`attrs._lint`, on the node), and
 * an audit's findings by card id (web/audit-panel.js). They take the same ring, and a word of their own in the tag.
 */
export function withCardFindings(marks, nodes, audit = {}) {
  const out = { ...marks.nodes };
  const on = (id) => (out[id] = out[id] && !marks.nodes[id] ? out[id] : { ...blank(), ...(out[id] || {}) });
  for (const n of nodes || []) {
    const lint = n.attrs && Array.isArray(n.attrs._lint) ? n.attrs._lint : [];
    if (lint.length) Object.assign(on(n.id), { lint, tone: "failed" });
  }
  for (const [id, found] of Object.entries(audit)) {
    const m = Object.assign(on(id), { audit: found });
    if (found.some((f) => f.severity === "error")) m.tone = "failed";
  }
  return { ...marks, nodes: out };
}

/** The tag on a marked card: its counts. */
export function markTag(m) {
  const n = (list, word) => (list && list.length ? plural(list.length, word) : "");
  return [n(m.denials, "denial"), n(m.warnings, "warning"), n(m.lint, "lint error"), n(m.audit, "audit finding")].filter(Boolean).join(" · ");
}

/** The card's tooltip: each finding on one line. */
export function markTitle(m) {
  return [...m.denials.map((f) => `denied: ${f.message}`), ...m.warnings.map((f) => `warning: ${f.message}`), ...(m.lint || []).map((f) => `lint ${f.ruleId}: ${f.message}`), ...(m.audit || []).map((f) => `audit ${f.ruleId}: ${f.message}`)].join("\n");
}

/** The legend's rows, only for the tones on the graph. */
export function markLegend(marks) {
  const tones = new Set(Object.values(marks.nodes).filter((m) => m.denials.length || m.warnings.length).map((m) => (m.denials.length ? "failed" : "warning")));
  return [
    { tone: "failed", label: "denied" },
    { tone: "warning", label: "warnings only" },
  ].filter((r) => tones.has(r.tone));
}
