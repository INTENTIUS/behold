/**
 * The order of the cards in the columns of a block laid out left to right
 * (src/render.ts `packBoxComponents`), chosen so fewer of its lines cross.
 *
 * dagre settles on an order from one start and can stop well short of the best:
 * the shop example's two main columns kept 31 crossings where 16 is reachable.
 * This tries dagre's order and a fixed number of shuffles of it, improves each by
 * sorting a column by where its neighbours sit and by swapping pairs, and keeps
 * dagre's order unless another has fewer crossings. The shuffles come from a
 * fixed seed, so a graph is drawn the same every time. A block with a line that
 * passes a column is left as dagre ordered it.
 */
export interface Placed {
  id: string;
  x: number;
  y: number;
}

/** Past these the search is skipped: a swap recounts every pair of lines. */
const MAX_CARDS = 40;
const MAX_EDGES = 80;
const SHUFFLES = 24;
/** Cards whose centres are within this of each other stand in one column. */
const COLUMN = 60;

/** Lines between the same two columns whose ends are in opposite orders. */
export function columnCrossings(columns: readonly (readonly string[])[], edges: readonly { from: string; to: string }[]): number {
  const at = new Map<string, { c: number; i: number }>();
  columns.forEach((ids, c) => ids.forEach((id, i) => at.set(id, { c, i })));
  const lines = edges.flatMap((e) => {
    const a = at.get(e.from);
    const b = at.get(e.to);
    return !a || !b || a.c === b.c ? [] : [a.c < b.c ? [a, b] as const : [b, a] as const];
  });
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    const [a, b] = lines[i]!;
    for (let j = i + 1; j < lines.length; j++) {
      const [c, d] = lines[j]!;
      if (a.c === c.c && b.c === d.c && (a.i - c.i) * (b.i - d.i) < 0) n++;
    }
  }
  return n;
}

/** Move `nodes` up and down inside their columns, in place. `heightOf` is a card's height; the space between two cards of a column is kept. */
export function orderColumns(nodes: readonly Placed[], edges: readonly { from: string; to: string }[], heightOf: (id: string) => number): void {
  if (nodes.length < 4 || nodes.length > MAX_CARDS || edges.length > MAX_EDGES) return;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const columns: string[][] = [];
  for (const n of [...nodes].sort((a, b) => a.x - b.x)) {
    const last = columns.at(-1);
    if (last && n.x - byId.get(last[0]!)!.x < COLUMN) last.push(n.id);
    else columns.push([n.id]);
  }
  // dagre keeps a place in each column a longer line passes; moving cards would put them in its way.
  const columnOf = new Map(columns.flatMap((ids, c) => ids.map((id) => [id, c] as const)));
  if (edges.some((e) => Math.abs((columnOf.get(e.from) ?? 0) - (columnOf.get(e.to) ?? 0)) > 1)) return;
  for (const c of columns) c.sort((a, b) => byId.get(a)!.y - byId.get(b)!.y);
  const first = columnCrossings(columns, edges);
  if (!first) return;

  const near = new Map<string, string[]>();
  for (const e of edges) for (const [a, b] of [[e.from, e.to], [e.to, e.from]] as const) near.set(a, [...(near.get(a) ?? []), b]);
  let seed = 1;
  const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let best = { n: first, columns };
  for (let t = 0; t <= SHUFFLES && best.n; t++) {
    const tried = columns.map((c) => {
      const s = [...c];
      if (t) for (let i = s.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [s[i], s[j]] = [s[j]!, s[i]!];
      }
      return s;
    });
    if (t) {
      for (let round = 0; round < 4; round++) {
        for (const c of tried) {
          const share = new Map(tried.flatMap((ids) => ids.map((id, i) => [id, (i + 0.5) / ids.length] as const)));
          const pull = (id: string): number => {
            const others = near.get(id) ?? [];
            return others.length ? others.reduce((s, o) => s + (share.get(o) ?? 0.5), 0) / others.length : share.get(id)!;
          };
          const pulls = new Map(c.map((id) => [id, pull(id)]));
          c.sort((a, b) => pulls.get(a)! - pulls.get(b)!);
        }
      }
    }
    let n = columnCrossings(tried, edges);
    for (let better = true; better; ) {
      better = false;
      for (const c of tried) {
        for (let i = 0; i < c.length - 1; i++) {
          for (let j = i + 1; j < c.length; j++) {
            [c[i], c[j]] = [c[j]!, c[i]!];
            const now = columnCrossings(tried, edges);
            if (now < n) {
              n = now;
              better = true;
            } else [c[i], c[j]] = [c[j]!, c[i]!];
          }
        }
      }
    }
    if (n < best.n) best = { n, columns: tried };
  }
  if (best.n === first) return;
  best.columns.forEach((ids, c) => {
    const was = columns[c]!;
    const top = byId.get(was[0]!)!.y - heightOf(was[0]!) / 2;
    const gaps = was.slice(1).map((id, i) => byId.get(id)!.y - heightOf(id) / 2 - (byId.get(was[i]!)!.y + heightOf(was[i]!) / 2));
    let y = top;
    ids.forEach((id, i) => {
      byId.get(id)!.y = y + heightOf(id) / 2;
      y += heightOf(id) + (gaps[i] ?? 0);
    });
  });
  // A column shorter than the block slides to where its neighbours went, inside the block's own height.
  const top = (id: string): number => byId.get(id)!.y - heightOf(id) / 2;
  const foot = (id: string): number => byId.get(id)!.y + heightOf(id) / 2;
  const [head, tail] = [Math.min(...nodes.map((n) => top(n.id))), Math.max(...nodes.map((n) => foot(n.id)))];
  for (const ids of [...best.columns].sort((a, b) => b.length - a.length)) {
    const pulls = ids.flatMap((id) => (near.get(id) ?? []).map((o) => byId.get(o)!.y - byId.get(id)!.y));
    if (!pulls.length) continue;
    const by = Math.min(tail - foot(ids.at(-1)!), Math.max(head - top(ids[0]!), pulls.reduce((s, d) => s + d, 0) / pulls.length));
    for (const id of ids) byId.get(id)!.y += by;
  }
}
