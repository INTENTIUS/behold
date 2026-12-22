import { describe, expect, it } from "vitest";
import { drawnLine, undrawnLine } from "./folder-words.js";

const tf = (id, root) => ({ id, lexicon: "terraform", attrs: { root } });
const ir = { nodes: [tf("a", "prod"), tf("b", "platform"), { id: "q ×4", lexicon: "terraform", attrs: { _stackOf: [1, 2, 3, 4] } }] };
const db = (n, kind) => Array.from({ length: n }, () => ({ kind }));

describe("the folder page's counts", () => {
  it("say the cards, their roots, what is stacked and the lint errors", () => {
    expect(drawnLine(ir)).toBe("3 cards from 2 Terraform roots · 4 similar cards are stacked; click a stack to open it");
    expect(drawnLine({ nodes: [{ id: "x" }] }, "3 lint errors")).toBe("1 card · 3 lint errors");
    expect(drawnLine({ nodes: [] })).toBe("Nothing is drawn at this zoom.");
  });
  it("give the reason the database holds more only when it adds up", () => {
    const nodes = [...db(6, "Terraform::Resource"), ...db(3, "Terraform::Variable")];
    expect(undrawnLine(nodes, ir)).toBe("3 cards are drawn: 4 similar resources share 1, and 3 variables, outputs, providers and terraform blocks are left out at this zoom.");
    expect(undrawnLine(db(3, "Terraform::Resource"), ir)).toBe("");
    expect(undrawnLine(db(9, "Terraform::Resource"), ir)).toBe("3 cards are drawn: the rest are stacked, inside another card, or left out at this zoom.");
  });
});
