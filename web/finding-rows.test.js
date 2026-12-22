// How a finding is drawn (web/finding-rows.js), and the Audit tab drawn with it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderAudit } from "./audit-panel.js";
import { FakeEl } from "../src/__fixtures__/fake-el.js";
import { appendProse, codeParts, diffEl, findingRow, findingRows, groupText, middle, sentences, splitMessage } from "./finding-rows.js";

const TF001 = (root) => `Root module "${root}" declares no remote backend: there is no backend block at all. State is a terraform.tfstate in the working directory. Declare a \`backend "<type>"\` block.`;

describe("a message's sentences", () => {
  it("does not end one inside backticks, quotes or brackets, at an abbreviation or in a file name", () => {
    expect(sentences("Set `a. B` on it. Then plan.")).toEqual(["Set `a. B` on it.", "Then plan."]);
    expect(sentences('It says "No. Never" here. Fix it.')).toEqual(['It says "No. Never" here.', "Fix it."]);
    expect(sentences("Is (a ? b : c. D) here. Fix it.")).toEqual(["Is (a ? b : c. D) here.", "Fix it."]);
    expect(sentences("Pin it, e.g. `v1`. See main.tf and x.Y now.")).toEqual(["Pin it, e.g. `v1`.", "See main.tf and x.Y now."]);
  });

  it("keeps the whole message when a pair is left open", () => {
    expect(splitMessage("An open ` here. Then more.")).toEqual({ headline: "An open ` here. Then more.", rest: [], whole: true });
    expect(splitMessage("One. Two. Three.")).toEqual({ headline: "One.", rest: ["Two.", "Three."], whole: false });
  });

  it("tells code from prose, a lone backtick being prose", () => {
    expect(codeParts("a `b` c ` d")).toEqual([{ text: "a " }, { code: "b" }, { text: " c ` d" }]);
  });
});

describe("one rule's findings together", () => {
  it("says what they share once, and what differs for each", () => {
    const t = groupText([{ message: TF001("envs.prod"), place: "envs/live" }, { message: TF001("platform"), place: "platform" }]);
    expect(t.headline).toBe("Root module … declares no remote backend: there is no backend block at all.");
    expect(t.rest).toHaveLength(2);
    // A difference that is the place already on the line is not said twice.
    expect(t.own.map((o) => o.differs)).toEqual(["envs.prod", ""]);
    expect(t.own.map((o) => o.rest)).toEqual([[], []]);
  });

  it("keeps a sentence only one of them has with that one", () => {
    const t = groupText([{ message: "Output \"a\" has none. Callers: x." }, { message: "Output \"b\" has none." }]);
    expect(t.rest).toEqual([]);
    expect(t.own.map((o) => [o.differs, ...o.rest])).toEqual([["a", "Callers: x."], ["b"]]);
  });

  it("gives each its own headline when they share too little", () => {
    const t = groupText([{ message: "one thing here" }, { message: "some other words entirely" }]);
    expect(t.headline).toBeNull();
    expect(t.own.map((o) => o.headline)).toEqual(["one thing here", "some other words entirely"]);
  });
});

describe("the rows", () => {
  beforeAll(() => {
    globalThis.document = { createElement: (t) => new FakeEl(t) };
  });
  afterAll(() => {
    delete globalThis.document;
  });

  it("sets text as text, its code apart and no backticks shown", () => {
    const e = appendProse(new FakeEl("div"), "Set `<img src=x>` to `true`.");
    expect(e.textContent).toBe("Set <img src=x> to true.");
    expect(e.all().filter((c) => c.tagName === "CODE").map((c) => c.textContent)).toEqual(["<img src=x>", "true"]);
  });

  it("cuts a long address before its last names, and keeps it whole in the title", () => {
    expect(middle("aws_s3_bucket_public_access_block.uploads")).toEqual(["aws_s3_bucket_public_access_block", ".uploads"]);
    expect(middle("short.name")).toEqual(["short.name", ""]);
    const place = findingRow({ key: "k", sev: "error", message: "m", rule: "R", place: "aws_s3_bucket_public_access_block.uploads" }).find("fd-place")[0];
    expect(place.textContent).toBe("aws_s3_bucket_public_access_block.uploads");
    expect(place.title).toBe("aws_s3_bucket_public_access_block.uploads");
  });

  it("opens only when there is more to read", () => {
    expect(findingRow({ key: "k", sev: "info", message: "Short.", rule: "R" }).tagName).toBe("DIV");
    const row = findingRow({ key: "k", sev: "info", message: "Short. And more.", rule: "R", fix: "Do `x`." });
    expect(row.tagName).toBe("DETAILS");
    expect(row.find("fd-headline")[0].textContent).toBe("Short.");
    expect(row.find("fd-rest")[0].textContent).toBe("And more.");
    expect(row.find("fd-fix-text")[0].textContent).toBe("Do x.");
  });

  it("groups one rule at one severity, and leaves the rest as plain rows", () => {
    const f = (rule, sev, place) => ({ key: rule + place, sev, rule, place, message: "It is off." });
    const rows = findingRows([f("A", "error", "x"), f("B", "error", "y"), f("A", "error", "z"), f("A", "info", "w")]);
    expect(rows.map((r) => [r.sev, r.el.find("fd-rule")[0].textContent])).toEqual([["error", "A · 2"], ["error", "B"], ["info", "A"]]);
    expect(rows[0].el.find("fd-kid").map((k) => k.find("fd-place")[0].textContent)).toEqual(["x", "z"]);
  });

  it("tints a diff's added and removed lines, not its file lines", () => {
    const pre = diffEl("--- a\n+++ b\n@@ -1 +1 @@\n-x\n+y\n z\n");
    expect(pre.find("fd-diff-add").map((e) => e.textContent)).toEqual(["+y\n"]);
    expect(pre.find("fd-diff-del").map((e) => e.textContent)).toEqual(["-x\n"]);
    expect(pre.find("fd-diff-file")).toHaveLength(2);
  });
});

describe("the Audit tab", () => {
  beforeAll(() => {
    globalThis.document = { createElement: (t) => new FakeEl(t) };
  });
  afterAll(() => {
    delete globalThis.document;
  });
  const finding = (checkId, severity, file, tier = "merge-worthy") => ({ checkId, severity, file, tier, message: "It is off.", remediation: "Turn it on." });

  it("counts by severity as toggles, and hides a tier with all it holds", () => {
    const host = new FakeEl("div");
    const report = { findings: [finding("A", "warning", "a.tf"), finding("B", "info", "b.tf", "report-only")] };
    renderAudit(host, { report, places: [{ node: "n" }, { why: "no card" }] }, { onFinding: () => {} });
    expect(host.find("fd-count").map((c) => [c.textContent, c.disabled])).toEqual([["0 errors", true], ["1 warning", false], ["1 info", false]]);
    host.find("fd-count")[2].listeners.click();
    expect(host.find("audit-tier").map((t) => t.hidden)).toEqual([false, true]);
    expect(host.find("fd-show")).toHaveLength(1);
    expect(host.find("fd-off")[0].title).toBe("no card");
  });

  it("puts a file's diff under the finding it fixes, and one no finding claims at the end", () => {
    const host = new FakeEl("div");
    const diff = "@@ -1 +1 @@\n+x\n";
    const quickWins = [
      { file: "a.yml", diff, addressed: [{ id: "A" }, { id: "C" }] },
      { file: "z.yml", diff, addressed: [] },
    ];
    renderAudit(host, { report: { findings: [finding("A", "info", "a.yml")], quickWins } }, { onFinding: () => {} });
    const row = host.find("audit-finding")[0];
    expect(row.find("fd-fix")[0].find("fd-diff")).toHaveLength(1);
    expect(row.find("fd-diff-file")[0].textContent).toBe("a.yml, with the fixes for C");
    expect(host.childNodes.at(-1).childNodes[0].textContent).toBe("Fix for z.yml");
  });
});
