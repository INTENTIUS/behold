// behold#1273: the drill's resource list, one resource a line, drawn on a small stand-in for the DOM.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { middle, resourceList } from "./cold-start-column.js";

/** Just enough of an element for the column's own builders. */
function fake(tag) {
  const n = {
    tagName: tag,
    className: "",
    dataset: {},
    title: "",
    children: [],
    attrs: {},
    _text: "",
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    append(...cs) {
      for (const c of cs) this.children.push(typeof c === "string" ? { text: c, children: [] } : c);
    },
    get textContent() {
      return this._text + this.children.map((c) => (c.text !== undefined ? c.text : c.textContent || "")).join("");
    },
    set textContent(v) {
      this._text = v;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (x) => {
        for (const c of x.children || []) {
          if (c.tagName === sel) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
  };
  return n;
}
let saved;
beforeAll(() => {
  saved = globalThis.document;
  globalThis.document = { createElement: fake, createElementNS: (_ns, tag) => fake(tag), createTextNode: (text) => ({ text, children: [] }) };
});
afterAll(() => {
  globalThis.document = saved;
});

describe("the drill's resource list", () => {
  const drill = {
    rows: [
      { fate: "matched", word: "matched", count: 2, items: [{ address: "aws_vpc.main", id: "vpc-0cf350482422c64f2" }, { address: "module.private_subnets.aws_route_table_association.this[\"a\"]", id: "rtbassoc-0123" }], more: 0 },
      { fate: "unmatched", word: "not matched yet", count: 1, items: [{ address: "aws_s3_bucket.b", id: "" }], more: 0 },
    ],
    resource: { address: "aws_vpc.main" },
  };

  it("lists one resource a line under its fate and count, the live id apart, the picked one lit", () => {
    const box = resourceList(drill);
    expect(box.className).toBe("cs-res-scroll");
    const heads = box.children.filter((c) => c.className === "cs-res-head");
    expect(heads.map((h) => h.textContent.trim())).toEqual(["matched 2", "not matched yet 1"]);
    const lis = box.querySelectorAll("li");
    expect(lis).toHaveLength(3);
    const [vpc, assoc, bucket] = lis;
    expect(vpc.children.map((c) => [c.className, c.textContent])).toEqual([
      ["cs-res-addr", "aws_vpc.main"],
      ["cs-res-id", "vpc-0cf35...422c64f2"],
    ]);
    expect(vpc.children[1].title).toBe("vpc-0cf350482422c64f2");
    expect(vpc.dataset.picked).toBe("1");
    expect(assoc.dataset.picked).toBeUndefined();
    // A long address keeps its start and its end; the whole on hover.
    expect(assoc.children[0].textContent).toBe(middle(assoc.dataset.address, 32));
    expect(assoc.children[0].textContent).toBe('module.private_...tion.this["a"]');
    expect(assoc.children[0].title).toBe(assoc.dataset.address);
    expect(bucket.children).toHaveLength(1);
  });
});
