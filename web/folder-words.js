// What the folder page says of the drawn graph in one line, under the panel
// and in the graph database pane. No DOM here.

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What is drawn: its cards, the cards stacked into some of them, and its Terraform roots. */
export function drawnCounts(ir) {
  const nodes = (ir && ir.nodes) || [];
  const stacks = nodes.filter((n) => n.attrs && Array.isArray(n.attrs._stackOf));
  const roots = new Set(nodes.filter((n) => n.lexicon === "terraform" && n.attrs && typeof n.attrs.root === "string").map((n) => n.attrs.root));
  return { cards: nodes.length, stacks: stacks.length, stacked: stacks.reduce((n, s) => n + s.attrs._stackOf.length, 0), roots: roots.size };
}

/** The panel's one line. `note` is the server's own short note, read for its lint errors. */
export function drawnLine(ir, note = "") {
  const c = drawnCounts(ir);
  if (!c.cards) return "Nothing is drawn at this zoom.";
  const lint = /\b(no|\d+) lint errors?\b/.exec(note || "");
  return [
    `${plural(c.cards, "card")}${c.roots ? ` from ${plural(c.roots, "Terraform root")}` : ""}`,
    ...(c.stacked ? [`${c.stacked} similar cards are stacked; click a stack to open it`] : []),
    ...(lint ? [lint[0]] : []),
  ].join(" · ");
}

const NOT_CARDS = /::(Variable|Local|Output|Provider|Settings|Terraform)$/;
/** Why the database holds more than the graph draws: `nodes` are its resources, `ir` what is drawn. Empty when they agree. */
export function undrawnLine(nodes, ir) {
  const c = drawnCounts(ir);
  if (!c.cards || nodes.length === c.cards) return "";
  const blocks = nodes.filter((n) => NOT_CARDS.test(n.kind)).length;
  const folded = c.stacked - c.stacks;
  const why = [];
  if (nodes.length - blocks - folded === c.cards) {
    if (folded) why.push(`${c.stacked} similar resources share ${c.stacks}`);
    if (blocks) why.push(`${blocks} variables, outputs, providers and terraform blocks are left out at this zoom`);
  }
  return `${plural(c.cards, "card")} ${c.cards === 1 ? "is" : "are"} drawn: ${why.length ? why.join(", and ") : "the rest are stacked, inside another card, or left out at this zoom"}.`;
}
