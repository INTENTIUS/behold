// behold#1345: which card an audit finding is on. Pure; the page rings by it
// (web/app.js) and the graph database's rows match by it
// (src/graph-db/finding-rows.ts).
//
// A finding names a file and, for most rules, the object: a Terraform address
// under its root (`envs.prod/module.catalog/aws_sqs_queue.work`), a manifest's
// `metadata.name`, a template's logical id. A card's id ends in the same name:
// the address, the logical id, or a manifest's kind and name in one word
// (`deploymentWeb`). Where one card fits, that is the card. Where several do,
// the finding's file and its message's kind choose; when they do not, no card
// is marked and the row says why. A finding that names no object goes to the
// one card declared on its file and line, when the cards say where they are.

const last = (s) => s.slice(s.lastIndexOf("/") + 1);
const pascal = (s) => s.replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/g, (_, __, c) => c.toUpperCase());
const fileOf = (n) => (n.sourceLoc && n.sourceLoc.file) || (n.attrs && typeof n.attrs.file === "string" ? n.attrs.file : "");
const lineOf = (n) => (n.sourceLoc && n.sourceLoc.line) || (n.attrs && typeof n.attrs.line === "number" ? n.attrs.line : 0);

/** The ids a card answers to: its own, and those of the resources stacked in it. */
function idsOf(n) {
  const of = n.attrs && Array.isArray(n.attrs._stackOf) ? n.attrs._stackOf.map((m) => m && m.id).filter(Boolean) : [];
  return [n.id, ...of];
}

/** Does the card id `id` name the finding's object? */
function names(id, f, kind) {
  const e = f.entity;
  if (f.lexicon === "terraform") {
    const address = e.includes("/") ? e.slice(e.indexOf("/") + 1) : e;
    return id === address || id.endsWith(`/${address}`);
  }
  if (last(id) === last(e)) return true;
  const short = kind ? last(kind.replaceAll("::", "/")) : "";
  if (!short) return false;
  return last(id).toLowerCase() === `${short}${pascal(e)}`.toLowerCase();
}

/** How well a card fits the finding's file, for choosing between cards of the same name. */
function near(n, id, f) {
  const segments = f.file.split("/").filter((s) => s && s !== ".");
  const root = n.attrs && typeof n.attrs.root === "string" ? n.attrs.root : "";
  let score = 0;
  if (root && (segments.includes(root) || f.file === root || (f.entity || "").startsWith(`${root}/`))) score += 2;
  if (segments.some((s) => id.split("/").slice(0, -1).includes(s.replace(/\.[^.]+$/, "")))) score += 1;
  const kind = last(String(n.kind || "").replaceAll("::", "/"));
  if (kind && new RegExp(`\\b${kind.replace(/[^A-Za-z0-9_]/g, "")}\\b`).test(f.message || "")) score += 4;
  return score;
}

/** The card one finding is on, or why none is. */
export function placeAudit(f, nodes) {
  if (!f.entity) {
    const at = f.line ? nodes.filter((n) => fileOf(n) && (f.file === fileOf(n) || f.file.endsWith(`/${fileOf(n)}`)) && lineOf(n) === f.line) : [];
    if (at.length === 1) return { node: at[0].id };
    return { why: `the finding is about ${f.file === "." ? "the folder" : f.file}, not one resource` };
  }
  const fits = [];
  for (const n of nodes) for (const id of idsOf(n)) if (names(id, f, String(n.kind || ""))) fits.push({ n, score: near(n, id, f) });
  if (!fits.length) return { why: `no card on the graph is ${f.entity}` };
  const best = Math.max(...fits.map((x) => x.score));
  const at = [...new Set(fits.filter((x) => x.score === best).map((x) => x.n.id))];
  return at.length === 1 ? { node: at[0] } : { why: `${at.length} cards on the graph are named ${f.entity}` };
}

/** Every finding placed: the ones on each card, and each finding's place in order. */
export function auditMarks(report, nodes) {
  const cards = {};
  const places = [];
  for (const f of (report && report.findings) || []) {
    const p = placeAudit(f, nodes || []);
    places.push(p);
    if (p.node) (cards[p.node] = cards[p.node] || []).push({ ruleId: f.checkId, message: f.message, severity: f.severity });
  }
  return { cards, places };
}
