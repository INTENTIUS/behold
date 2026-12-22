import { describe, expect, it } from "vitest";
import { READABLE_PX, startView } from "./start-view.js";

const card = (x, y) => ({ x, y, width: 200, height: 60 });
const pane = { band: 900, height: 900, titleUnits: 15 };

describe("the view a graph opens on", () => {
  it("is the fit when all of it is readable", () => {
    expect(startView({ ...pane, content: [0, 0, 800, 800], cards: [card(0, 0)] })).toBeNull();
    expect(startView({ ...pane, content: [0, 0, 8000, 800], cards: [] })).toBeNull();
  });
  it("is at a readable size on the part with the most cards, and holds them", () => {
    const crowd = [card(4000, 3000), card(4000, 3100), card(4300, 3000)];
    const v = startView({ ...pane, content: [0, 0, 5000, 4000], cards: [card(0, 0), ...crowd] });
    expect(v.scale * pane.titleUnits).toBeCloseTo(READABLE_PX);
    for (const c of crowd) {
      expect(c.x).toBeGreaterThan(v.x);
      expect(c.y).toBeGreaterThan(v.y);
      expect(c.x + c.width).toBeLessThan(v.x + pane.band / v.scale);
      expect(c.y + c.height).toBeLessThan(v.y + pane.height / v.scale);
    }
  });
  it("goes to the box with the most cards, and to the cards with findings", () => {
    const a = [0, 1, 2].map((i) => ({ ...card(0, i * 100), group: 0 }));
    const b = [0, 1].map((i) => ({ ...card(6000, i * 100), group: 1 }));
    const at = (cards) => startView({ ...pane, content: [0, 0, 7000, 400], cards }).x;
    expect(at([...a, ...b])).toBeLessThan(1000);
    expect(at([...a, ...b.map((c) => ({ ...c, found: true }))])).toBeGreaterThan(4000);
  });
  it("is as wide as the pane for a tall drawing", () => {
    const v = startView({ ...pane, content: [0, 0, 1000, 9000], cards: [card(0, 0), card(0, 100), card(0, 8000)] });
    expect(v.scale).toBeCloseTo(0.9);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBeLessThan(0);
  });
});
