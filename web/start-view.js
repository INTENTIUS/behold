// The view a graph opens on. Fitting a wide estate to the pane draws its cards
// with text too small to read, so past a point the graph opens at a readable
// size on the part with the most cards; "fit" still shows all of it. No DOM
// here: web/app.js measures the drawing and hands the boxes in.

/** The smallest a card's title may be on screen when a graph opens, in pixels. */
export const READABLE_PX = 11;
/** Space kept around the cards, in the drawing's units. */
const PAD = 36;
/** What a card with a finding on it counts for. */
const FOUND = 4;
/** Past this many comparisons, fewer starting places are tried. */
const MOST = 3e6;

const within = (b, x, y, w, h) => b.x >= x && b.y >= y && b.x + b.width <= x + w && b.y + b.height <= y + h;

/**
 * The part of a drawing to open on, `{ scale, x, y }` (its top left corner and the pixels a unit takes), or null when
 * all of it fits at a readable size. The place chosen holds the most cards of one box (`group` on a card), and a card
 * with a finding on it (`found`) counts for several. `content` is the drawing's `[x, y, w, h]`, `cards` their boxes, `band` and
 * `height` the pane's free pixels, `titleUnits` a card title's size in the drawing.
 */
export function startView({ content, cards, band, height, titleUnits }) {
  const [x0, y0, w0, h0] = content;
  if (!cards.length || !(band > 0 && height > 0 && w0 > 0 && h0 > 0 && titleUnits > 0)) return null;
  const least = READABLE_PX / titleUnits;
  if (Math.min(band / w0, height / h0) >= least) return null;
  // A tall drawing whose width fits at a readable size opens as wide as the pane.
  const scale = Math.max(least, Math.min(1, band / w0));
  const w = band / scale;
  const h = height / scale;
  const uniq = (list) => [...new Set(list.map(Math.round))].sort((a, b) => a - b);
  const xs = w >= w0 ? [x0 - (w - w0) / 2] : uniq(cards.map((c) => c.x - PAD));
  const ys = h >= h0 ? [y0 - (h - h0) / 2] : uniq(cards.map((c) => c.y - PAD));
  const places = xs.length * ys.length * cards.length <= MOST ? ys.flatMap((y) => xs.map((x) => ({ x, y }))) : cards.map((c) => ({ x: xs.length > 1 ? c.x - PAD : xs[0], y: ys.length > 1 ? c.y - PAD : ys[0] }));
  let best = null;
  for (const p of places) {
    const held = cards.filter((c) => within(c, p.x, p.y, w, h));
    const by = new Map();
    for (const c of held) by.set(c.group, (by.get(c.group) || 0) + (c.found ? FOUND : 1));
    const [group, most] = [...by].reduce((a, b) => (b[1] > a[1] ? b : a), [null, 0]);
    if (!best || most > best.most) best = { ...p, most, held: held.filter((c) => c.group === group) };
  }
  if (!best.held.length) return { scale, x: x0, y: y0 };
  // What it holds sits in the middle, not against the top left.
  const right = Math.max(...best.held.map((c) => c.x + c.width));
  const bottom = Math.max(...best.held.map((c) => c.y + c.height));
  const left = Math.min(...best.held.map((c) => c.x));
  const top = Math.min(...best.held.map((c) => c.y));
  return { scale, x: xs.length > 1 ? (left + right - w) / 2 : best.x, y: ys.length > 1 ? (top + bottom - h) / 2 : best.y };
}
