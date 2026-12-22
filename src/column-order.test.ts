import { describe, expect, it } from "vitest";
import { columnCrossings, orderColumns, type Placed } from "./column-order.ts";

const at = (columns: string[][]): Placed[] => columns.flatMap((ids, c) => ids.map((id, i) => ({ id, x: c * 300, y: i * 100 })));
const columnsOf = (nodes: Placed[]): string[][] => [...new Set(nodes.map((n) => n.x))].map((x) => nodes.filter((n) => n.x === x).sort((a, b) => a.y - b.y).map((n) => n.id));
const edges = (s: string) => s.split(" ").map((e) => ({ from: e[0]!, to: e[1]! }));

describe("orderColumns", () => {
  it("uncrosses two columns, keeping each column's place and spacing", () => {
    const nodes = at([["a", "b", "c"], ["x", "y", "z"]]);
    const lines = edges("az by cx");
    expect(columnCrossings(columnsOf(nodes), lines)).toBe(3);
    orderColumns(nodes, lines, () => 50);
    expect(columnCrossings(columnsOf(nodes), lines)).toBe(0);
    expect(nodes.map((n) => n.y).sort((a, b) => a - b)).toEqual([0, 0, 100, 100, 200, 200]);
  });

  it("gives the same order every time", () => {
    const run = () => {
      const nodes = at([["a", "b", "c", "d"], ["w", "x", "y", "z"]]);
      orderColumns(nodes, edges("ax az bw by cz cx dw dy"), () => 50);
      return nodes;
    };
    expect(run()).toEqual(run());
  });

  it("leaves a block alone when nothing crosses, or when a line passes a column", () => {
    for (const lines of ["ax by", "ay bx am mx"]) {
      const nodes = lines.includes("m") ? at([["a", "b"], ["m"], ["x", "y"]]) : at([["a", "b"], ["x", "y"]]);
      const before = structuredClone(nodes);
      orderColumns(nodes, edges(lines), () => 50);
      expect(nodes).toEqual(before);
    }
  });
});
