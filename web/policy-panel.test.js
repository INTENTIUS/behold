// behold#1308: the Policy tab's views and the Check query. The DOM is app.js's; these are the pure parts.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { blockElement, blockId, changeElement, CHECK_HELP, checkUrl, findingElement, ledgerDenials, NO_PLAN_CHOSEN, PICKS_MAX, policyViews, renderPolicyPanel } from "./policy-panel.js";
import { OFF_GRAPH, skippedOff } from "./policy-marks.js";
import { FakeEl } from "../src/__fixtures__/fake-el.js";
import { fromLocalCheck, fromReportRoot } from "../src/policy-view.ts";

const run = { project: "p", commit: "c".repeat(40), stage: "tf-apply", wave: 1, finished: "2026-12-18T11:00:00.000Z" };
const view = (policy, engine = "conftest") => fromReportRoot({ path: "envs/prod/vpc", status: "failed", changes: [], policy }, { run, policy: { engine, denied: [], warnings: 0 } }, "k/report.html");
const lane = (denials) => ({ found: true, gates: [{ wave: 1, state: "refused-by-policy", denials }] });
const CMD = 'npx terragucci override envs/prod/vpc --rule s3.public --reason "<why>"';

describe("policyViews", () => {
  it("draws the checks first, then each root's newest verdict from the reports", () => {
    const check = fromLocalCheck({ plan: "plans/dev.json", policy: "policy", checkedAt: "2026-12-18T14:02:00.000Z", denials: [], warnings: [] });
    const reported = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"] });
    expect(policyViews({ policies: [reported] }, null, [check]).map((v) => v.root)).toEqual(["plans/dev.json", "envs/prod/vpc"]);
    expect(policyViews({ error: "unread" }, null, [check])).toEqual([check]);
  });

  it("gives an overridable denial the ledger line's command when it names the root and the rules", () => {
    const reported = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"] });
    const [v] = policyViews({ policies: [reported] }, lane([{ member: "envs/prod/vpc", rules: ["s3.public"], command: CMD }]));
    expect(v.override).toMatchObject({ state: "can", command: CMD });
  });

  it("gives a hard-mandatory denial no command, whatever the ledger holds", () => {
    const hard = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"], hard_mandatory: ["s3.public"] }, "chant");
    const [v] = policyViews({ policies: [hard] }, lane([{ member: "envs/prod/vpc", rules: ["s3.public"], command: CMD }]));
    expect(v.override.state).toBe("cannot");
    expect(v.override.command).toBeUndefined();
  });

  it("reads no ledger from a lane that was not found", () => {
    expect(ledgerDenials({ found: false, gates: [{ denials: [{ member: "x" }] }] })).toEqual([]);
    expect(ledgerDenials(null)).toEqual([]);
  });
});

describe("checkUrl and blockId", () => {
  it("sends the plan and the policy path as query values", () => {
    expect(checkUrl(" plans/dev.json ", "policy")).toBe("/api/policy/check?plan=plans%2Fdev.json&policy=policy");
    expect(checkUrl("p.json", "")).toBe("/api/policy/check?plan=p.json");
  });

  it("makes an anchor id from a root path", () => {
    expect(blockId("envs/prod/vpc")).toBe("policy-root-envs_prod_vpc");
  });
});

// The renderer, over a stand-in document: enough DOM for what policy-panel.js builds (no jsdom in this repo).
const ui = (over = {}) => ({
  button: (label, cls, onClick) => {
    const b = new FakeEl("button");
    b.textContent = label;
    b.className = cls;
    b.addEventListener("click", onClick);
    return b;
  },
  copy: () => {},
  link: (text) => {
    const a = new FakeEl("a");
    a.textContent = text;
    return a;
  },
  ...over,
});
const NOW = new Date("2026-12-18T14:05:00Z");
const local = (denials, warnings = []) => fromLocalCheck({ plan: "plans/dev.json", policy: "policy", checkedAt: "2026-12-18T14:02:00.000Z", denials, warnings });

describe("the Policy tab's blocks", () => {
  beforeAll(() => {
    globalThis.document = { createElement: (t) => new FakeEl(t) };
  });
  afterAll(() => {
    delete globalThis.document;
  });

  it("heads a block with a status pill, the root and the counts as pills, not a sentence", () => {
    const v = local([{ rule: "no-plain-password", resource: "local_sensitive_file.db", message: "writes (sensitive value)" }], [{ rule: "file-mode", resource: "local_file.readme", message: "world-readable" }]);
    const box = blockElement(v, NOW, ui());
    expect(box.find("policy-status")[0].textContent).toBe("denied");
    expect(box.find("policy-status")[0].title).toBe("plans/dev.json: denied by policy");
    expect(box.find("policy-root")[0].textContent).toBe("plans/dev.json");
    expect(box.find("policy-pill").map((p) => p.textContent)).toEqual(["1 denial", "1 warning", "chant"]);
    expect(box.find("policy-pill-failed")).toHaveLength(1);
    expect(box.find("policy-pill-warning")).toHaveLength(1);
  });

  it("draws each finding as its rule, its resource and its headline, denials and warnings in their own tones", () => {
    const v = local([{ rule: "r", resource: "a.b", message: "no" }], [{ rule: "w", resource: "c.d", message: "careful" }]);
    const box = blockElement(v, NOW, ui());
    const [denial] = box.find("policy-denial");
    expect(denial.className).toContain("sev-error");
    const [line, headline] = denial.find("fd-sum")[0].childNodes;
    expect(line.childNodes.map((e) => e.textContent)).toEqual(["r", "a.b"]);
    expect(headline.textContent).toBe("no");
    expect(denial.find("policy-rule")[0].textContent).toBe("r");
    expect(denial.find("policy-resource")[0].textContent).toBe("a.b");
    const group = box.find("policy-warnings")[0];
    expect(group.find("policy-group")[0].textContent).toBe("Warnings");
    expect(group.find("policy-group")[0].title).toBe("Warnings (these do not refuse the plan)");
    expect(group.find("policy-warning")[0].className).toContain("sev-warning");
    expect(group.find("policy-warning")[0].find("policy-message")[0].textContent).toBe("careful");
  });

  it("hides and shows a block's denials or warnings from their count, and remembers it when the tab is drawn again", () => {
    const host = new FakeEl("div");
    const state = { checks: [local([{ rule: "r", resource: "a.b", message: "no" }], [{ rule: "w", resource: "c.d", message: "careful" }])] };
    const draw = () => renderPolicyPanel(host, state, NOW, ui({ canCheck: false }));
    draw();
    const pill = host.find("policy-pill-warning")[0];
    expect(pill.attrs["aria-pressed"]).toBe("true");
    pill.listeners.click();
    expect(pill.attrs["aria-pressed"]).toBe("false");
    draw();
    expect(host.find("policy-warnings")[0].hidden).toBe(true);
    expect(host.find("policy-denial")[0].hidden).toBe(false);
  });

  it("sets the override line apart word for word, and the source and footnote at the foot", () => {
    const box = blockElement(local([{ rule: "r", resource: "a.b", message: "no" }]), NOW, ui());
    expect(box.find("policy-override")[0].textContent).toBe("Checked by behold, not by a pipeline: nothing records this denial, so there is nothing to override.");
    const foot = box.find("policy-foot")[0];
    expect(box.childNodes.at(-1)).toBe(foot);
    expect(foot.textContent).toContain("checked by behold at 14:02 UTC over plans/dev.json with the policies in policy/");
    expect(foot.find("policy-footnote")[0].title).toBe("Values the plan marks sensitive are replaced. A value a policy derived from one, such as a substring or a hash, is shown as the policy wrote it.");
  });

  it("gives a finding on the graph a control that shows its card, and says quietly when it is not on the graph", () => {
    const shown = [];
    const v = local([
      { rule: "r", resource: "a.b", message: "on" },
      { rule: "r", resource: "x.y", message: "off" },
    ]);
    const place = { denials: [{ node: "m/r/a.b" }, { why: "no card on the graph is this resource" }], warnings: [] };
    const box = blockElement(v, NOW, ui({ onFinding: (id) => shown.push(id) }), place);
    const [on, off] = box.find("policy-denial");
    on.find("fd-show")[0].listeners.click({ preventDefault() {}, stopPropagation() {} });
    expect(shown).toEqual(["m/r/a.b"]);
    expect(off.find("fd-show")).toHaveLength(0);
    expect(off.find("policy-off")[0].textContent).toBe("not on graph");
    expect(off.find("policy-off")[0].title).toBe("no card on the graph is this resource");
  });

  it("gives a local check a clear button, and a report's block none", () => {
    const cleared = [];
    const box = blockElement(local([]), NOW, ui({ onClear: (r) => cleared.push(r) }));
    const clear = box.find("policy-clear")[0];
    clear.listeners.click();
    expect(cleared).toEqual(["plans/dev.json"]);
    const reported = view({ result: "denied", denials: ["a.b: no"], warnings: [], rules: ["s3.public"] });
    expect(blockElement(reported, NOW, ui({ onClear: () => {} })).find("policy-clear")).toHaveLength(0);
  });

  it("draws the Inspect pane's findings with the engine among the labels", () => {
    const row = findingElement({ message: "no", rule: "r", resource: "a.b" }, "denial", { engine: "chant" });
    expect(row.find("policy-engine")[0].textContent).toBe("engine chant");
    expect(row.find("fd-show")).toHaveLength(0);
  });

  it("shows the help line only before the first check, and the legend only with marks", () => {
    const host = new FakeEl("div");
    const base = { canCheck: true, onCheck: () => {} };
    renderPolicyPanel(host, { checks: [] }, NOW, ui(base));
    expect(host.find("policy-help")[0].textContent).toBe(CHECK_HELP);
    expect(host.find("policy-legend")).toHaveLength(0);
    renderPolicyPanel(host, { checks: [local([{ rule: "r", resource: "a.b", message: "no" }])] }, NOW, ui({ ...base, legend: () => [{ tone: "failed", label: "denied" }] }));
    expect(host.find("policy-help")).toHaveLength(0);
    expect(host.find("policy-key-failed")[0].textContent).toBe("denied");
  });
});

// behold#1313
describe("the Policy tab for a demo", () => {
  beforeAll(() => {
    globalThis.document = { createElement: (t) => new FakeEl(t) };
  });
  afterAll(() => {
    delete globalThis.document;
  });
  const plans = Array.from({ length: PICKS_MAX + 2 }, (_, i) => ({ path: `p${i}.json`, modified: "2026-12-18T14:00:00.000Z" }));

  it("offers the saved plans as picks and in the plan field's list, before and after a check", () => {
    const host = new FakeEl("div");
    const ran = [];
    renderPolicyPanel(host, { checks: [], plans, policy: "policy" }, NOW, ui({ canCheck: true, onCheck: (p, pol) => ran.push([p, pol]) }));
    const picks = host.find("policy-pick");
    expect(picks.map((b) => b.textContent)).toEqual(["p0.json", "p1.json", "p2.json", "p3.json"]);
    expect(host.find("policy-picks-more")[0].textContent).toBe("+2 in the list");
    expect(host.find("policy-help")).toHaveLength(0);
    picks[1].listeners.click();
    expect(ran).toEqual([["p1.json", "policy"]]);
    const list = host.all().find((e) => e.tagName === "DATALIST");
    expect(list.childNodes.map((o) => o.value)).toEqual(plans.map((p) => p.path));
    renderPolicyPanel(host, { checks: [local([])], plans }, NOW, ui({ canCheck: true, onCheck: () => {} }));
    expect(host.find("policy-pick")).toHaveLength(PICKS_MAX);
    expect(host.all().some((e) => e.tagName === "DATALIST")).toBe(true);
  });

  it("draws no form, no picks and no list where behold may not check", () => {
    const host = new FakeEl("div");
    renderPolicyPanel(host, { checks: [], plans }, NOW, ui({ canCheck: false }));
    expect(host.find("policy-pick")).toHaveLength(0);
    expect(host.all().some((e) => e.tagName === "FORM" || e.tagName === "DATALIST")).toBe(false);
  });

  it("says in a label why a finding is not on the graph, with the fix on a short line and the reason in the tooltip", () => {
    const row = findingElement({ message: "no", resource: "local_file.key" }, "denial", { place: { why: skippedOff({ dir: ".", why: "no `terraform` or `provider` block — a root states the providers it needs" }) } });
    expect(row.find("policy-off")[0].textContent).toBe("root not drawn");
    expect(row.find("policy-off-fix")[0].textContent).toBe("project root: no terraform or provider block — a root states the providers it needs");
    const unclear = findingElement({ message: "no", resource: "a.b" }, "denial", { place: { why: OFF_GRAPH.rootUnknown } });
    expect(unclear.find("policy-off")[0].textContent).toBe("root unclear");
    expect(unclear.find("policy-off")[0].title).toContain("the plan's root could not be told");
    const card = findingElement({ message: "no", resource: "a.b" }, "denial", { place: { why: OFF_GRAPH.notCard } });
    expect(card.find("policy-off")[0].textContent).toBe("no card");
    expect(card.find("policy-off-fix")[0].textContent).toBe(OFF_GRAPH.notCard.fix);
  });

  it("puts a finding's change in the opened row as a table, with masked values set apart and the rest counted", () => {
    const change = { action: "create", attrs: [{ name: "content", after: "(sensitive value)" }, { name: "mode", after: "0644" }, { name: "id", after: "(known after apply)" }], more: 2 };
    const row = findingElement({ message: "no", resource: "a.b", change }, "denial", {});
    const box = row.find("policy-change")[0];
    expect(row.tagName).toBe("DETAILS");
    expect(row.open).toBe(false);
    expect(row.find("fd-body")[0].all()).toContain(box);
    expect(box.find("policy-action")[0].textContent).toBe("create");
    expect(box.find("policy-change-count")[0].textContent).toBe("5 attributes");
    expect(box.find("policy-attr-name").map((e) => e.textContent)).toEqual(["content", "mode", "id"]);
    expect(box.find("policy-attr-mask").map((e) => e.textContent)).toEqual(["(sensitive value)", "(known after apply)"]);
    expect(box.find("policy-attrs-more")[0].textContent).toBe("+2 more");
    const upd = changeElement({ action: "update", attrs: [{ name: "size", before: "10", after: "20" }], more: 0 });
    expect(upd.find("policy-attr-vals")[0].textContent).toBe("10→20");
    expect(upd.find("policy-attr-changed")[0].textContent).toBe("20");
  });

  it("links a rule to its file only when the check named one", () => {
    const fileHref = (rel) => `vscode://file/p/${rel}`;
    const linked = findingElement({ message: "no", rule: "r", ruleFile: "policy/r.ts" }, "denial", { fileHref });
    expect(linked.find("policy-rule")[0].tagName).toBe("A");
    expect(linked.find("policy-rule")[0].href).toBe("vscode://file/p/policy/r.ts");
    const plain = findingElement({ message: "no", rule: "file-mode" }, "denial", { fileHref });
    expect(plain.find("policy-rule")[0].tagName).toBe("SPAN");
  });

  it("carries a local check's change and rule file into its block's findings", () => {
    const v = fromLocalCheck({ plan: "p.json", policy: "policy", checkedAt: "2026-12-18T14:02:00.000Z", denials: [{ rule: "r", resource: "a.b", message: "no" }], warnings: [], declared: [], changes: { "a.b": { action: "delete", attrs: [{ name: "id", before: "x" }], more: 0 } }, ruleFiles: { r: "policy/r.ts" } });
    const box = blockElement(v, NOW, ui({ fileHref: (rel) => `vscode://file/p/${rel}` }));
    expect(box.find("policy-action")[0].textContent).toBe("delete");
    expect(box.find("policy-rule")[0].href).toBe("vscode://file/p/policy/r.ts");
  });

  it("asks for one of the saved plans when none is chosen", () => {
    expect(NO_PLAN_CHOSEN).toMatchObject({ error: "No plan is chosen.", pick: true });
  });

  it("shows a check running again as a pill, and a passing one with no findings", () => {
    const box = blockElement({ ...local([]), pending: true }, NOW, ui());
    expect(box.find("policy-pending")[0].textContent).toBe("rechecking");
    expect(box.find("policy-status")[0].textContent).toBe("allowed");
    expect(box.find("policy-pill-passed")[0].textContent).toBe("0 denials · 0 warnings");
    expect(box.find("policy-finding")).toHaveLength(0);
  });
});

