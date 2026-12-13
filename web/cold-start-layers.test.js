// behold#1273: the Cold Start column, read only: six layers and the lines to paste in the terminal.
import { describe, expect, it } from "vitest";
import { START_LINE, coldColumn, layerDetail, copyLine, layerSummary, questionGroups, questionLine, readStop, runningNow, unitDrill, withoutRerun } from "./cold-start-layers.js";
import { applyEffect, stateCountLine, wizardAction } from "./cold-start-steps.js";
import { coldGraph } from "./cold-start-canvas.js";
import { initialColdStartState } from "./cold-start-steps.js";

const root = (dir, over = {}) => ({ dir, blocks: 2, cloud: true, state: false, estateFile: null, initialized: false, cloudBlock: "main.tf", importsFile: false, plan: null, written: [], pairsFile: null, findings: [], dryRun: null, ...over });
const report = (over = {}) => ({ paired: [], ambiguous: [], unmatched: [], undetermined: [], kept: [], ...over });
const facts = (over = {}) => ({
  files: { roots: [{ dir: "net", blocks: 2 }, { dir: "app", blocks: 1 }], declared: { blocks: 3, unmapped: [], types: [] }, regions: ["us-east-2"] },
  roots: { roots: [root("net", { pairsFile: { lines: 1 } }), root("app", { blocks: 1 })] },
  graph: {
    sources: [{ scopeKey: "cloud/aws/123456789012/ab", source: "index", indexVersion: "v1", nodes: 97, coverage: {} }],
    pairing: [{ file: "net/pairs.jsonl", root: "net", report: report({ paired: [{ address: "aws_vpc.main" }], ambiguous: [{ address: "aws_subnet.a" }] }) }],
  },
  runs: { runs: { "list": { state: "succeeded" } } },
  ...over,
});
const st = (over = {}) => ({ ...initialColdStartState(), ...over, inputs: { ...initialColdStartState().inputs, regions: "us-east-2", ...(over.inputs || {}) } });
const holdDoc = {
  status: "hold",
  steps: [],
  holds: [{ code: "match.net.aws_subnet.a", unit: "net", text: "aws_subnet.a matches 2 live ones.", choices: [{ value: "1", text: "subnet-1" }], answer: "--answer 'match.net.aws_subnet.a=<n>'" }],
  next: { kind: "answer", text: ["aws_subnet.a matches 2 live ones."], then: "behold cold-start .", line: "behold cold-start . --answer 'match.net.aws_subnet.a=<n>'" },
};

describe("the Cold Start column", () => {
  it("shows one start line when no recovery was started here", () => {
    expect(coldColumn(st(), { files: null, roots: null, runs: { runs: {} } }, null)).toEqual({ empty: true, title: "Start in your terminal:", line: START_LINE, layers: [] });
    expect(START_LINE).toBe("npx @intentius/behold cold-start .");
  });

  it("stacks the six steps: the finished ones with their result, the current one open, the later ones waiting", () => {
    const c = coldColumn(st(), facts(), holdDoc);
    expect(c.layers.map((l) => [l.label, l.status])).toEqual([
      ["Open", "done"],
      ["List", "done"],
      ["Check", "done"],
      ["Match", "current"],
      ["Choose", "todo"],
      ["Done", "todo"],
    ]);
    expect(c.layers[1].summary).toBe("97 resources listed in us-east-2");
    expect(c.layers[3].summary).toBe("1 of 2");
    expect(c.layers[4].summary).toBe("");
    expect(c.layers[3].help).toMatch(/^Match each resource/);
  });

  it("says what is running in the terminal, else the questions it stopped on with the line to paste", () => {
    const f = facts();
    f.runs.runs["pair@net"] = { state: "running" };
    expect(coldColumn(st(), f, holdDoc).current).toEqual({ kind: "running", muted: true, title: "The terminal is working: match the folder for net.", unit: "net" });
    const c = coldColumn(st(), facts(), holdDoc).current;
    expect(c).toMatchObject({ kind: "waiting", action: "Paste this line in your terminal:", line: holdDoc.next.line, unit: "net" });
    expect(c.questions[0]).toMatchObject({ text: "aws_subnet.a matches 2 live ones.", line: "behold cold-start . --answer 'match.net.aws_subnet.a=<n>'" });
  });

  it("shows a line the person runs with the terminal's sentence of what it writes", () => {
    const says = applyEffect({ counts: { add: 0, change: 0, destroy: 0 } });
    expect(says).toBe("This line writes the state. The plan changes nothing in your account.");
    const doc = { status: "apply", holds: [], next: { kind: "apply", text: ["net: ready.", says, "Run it yourself."], command: "cd net && terraform apply", then: "behold cold-start ." } };
    expect(coldColumn(st(), facts(), doc).current).toMatchObject({ kind: "apply", action: "Paste this line in your terminal:", line: "cd net && terraform apply", then: "behold cold-start .", cloud: says, title: "net: ready.", facts: [] });
    expect(copyLine(doc)).toBe("cd net && terraform apply");
    expect(applyEffect({ counts: { add: 0, change: 2, destroy: 0 }, updates: [{ address: "aws_s3_bucket.a" }, { address: "aws_iam_role.r" }] })).toBe("This line writes the state. It also changes 2 resources in your account: aws_s3_bucket.a, aws_iam_role.r.");
  });

  it("puts a run of ticks in one checklist, each its one-sentence title, and lists no single choice", () => {
    const tick = (n) => ({ code: `changes.net.aws_s3_bucket.b${n}`, text: `Accept the change to b${n}. The apply sends the code's value.`, detail: ["a long paragraph"], choices: [{ value: "done", text: "It is done" }], answer: `changes.net.aws_s3_bucket.b${n}=done`, tick: true });
    const doc = { status: "hold", holds: [{ code: "backend.root", unit: "net", text: "Point the backend. A long paragraph follows here.", ask: "Edit net/main.tf so net's state goes to a file in the folder?", choices: [{ value: "write", text: "Make this edit" }], answer: "backend.root=write" }, tick(1), tick(2)], next: { kind: "answer", then: "behold cold-start .", line: "behold cold-start . --answer backend.root=write" } };
    const c = coldColumn(st(), facts(), doc).current;
    expect(c.groups.map((g) => g.kind)).toEqual(["question", "checklist"]);
    expect(c.groups[0].q.choices).toEqual([]);
    expect(c.groups[0].q.text).toBe("Edit net/main.tf so net's state goes to a file in the folder?");
    expect(c.groups[1]).toEqual({ kind: "checklist", detail: [], items: ["Accept the change to b1.", "Accept the change to b2."] });
    expect(questionGroups([])).toEqual([]);
  });

  it("before the listing, says the terminal lists or waits on where the new state goes, in one line", () => {
    const pre = facts({ graph: {}, runs: { runs: { list: { state: "running" } } } });
    expect(coldColumn(st(), pre, null).current).toMatchObject({ kind: "running", muted: true, title: "The terminal is working: list the account." });
    const doc = { status: "usage", holds: [], next: { kind: "usage", text: ["Account 123456789012 (your credentials), region us-east-2 (your code).", "Say where the new state goes. A long paragraph."], need: "state", ask: "Where does the new state go?", line: "behold cold-start . --state local", then: "behold cold-start ." } };
    const c = coldColumn(st(), facts({ graph: {}, runs: { runs: {} }, guide: { shared: true } }), doc);
    expect(c.current).toMatchObject({ kind: "waiting", action: "Paste this line in your terminal:", title: "The terminal waits on where the new state goes.", line: "behold cold-start . --state local" });
    // The folder boxes: each its declared count, with no fate bar before the listing.
    const boxes = coldGraph(st(), facts({ graph: {}, runs: { runs: {} } })).nodes;
    expect(boxes.map((n) => [n.label, n.total, n.bar.length])).toEqual([["net", 2, 0], ["app", 1, 0]]);
    expect(c.layers[0]).toMatchObject({ id: "open", status: "done", summary: "2 folders, 3 resource blocks" });
  });

  it("at the first apply says the old backend's one line, its steps left in the terminal", () => {
    const line = "app.terraform.io may still hold a state for these folders. Switch it off there before you change anything with this state.";
    const doc = { status: "apply", holds: [], next: { kind: "apply", text: ["net: ready.", line, "To switch it off: Lock or delete these folders' workspaces on app.terraform.io; Remove its webhook from this repository."], command: "cd net && terraform apply", then: "behold cold-start ." } };
    expect(coldColumn(st(), facts(), doc).current).toMatchObject({ title: "net: ready.", facts: [line] });
  });

  describe("the action line, by stop and face", () => {
    const old = "app.terraform.io may still hold a state for these folders. Switch it off there before you change anything with this state.";
    const effect = "This writes the state file. Nothing in your account changes.";
    const applyText = ["net: Ready: 10 to import, 0 to add, 0 to change, 0 to destroy.", "The old state note.", old, effect, "Run it yourself in your terminal. Then run behold cold-start again: it plans again until the plan says no changes."];
    const apply = (offer) => ({ kind: "apply", text: applyText, command: "cd net && terraform apply", unit: { key: "net" }, ...(offer ? { offer: { kind: offer, effect } } : {}), oldBackend: { line: old } });
    const edit = { code: "backend.net", unit: "net", text: "terraform.tf still sends the state to the hosted platform. This edit points it at where its state will live.", ask: "Edit net/terraform.tf so net's state goes to a file in the folder?", detail: ["-   cloud {", "-     organization = \"q\"", "-   }", "+   backend \"local\" {}"], choices: [{ value: "write", text: "Make this edit (recommended)" }], flag: "--answer backend.net=write" };
    const value = { code: "var.net.env", unit: "net", text: "net needs a value for env.", choices: [], free: true, flag: "--var 'env=<value>'" };
    // A stop as the wizard writes it: the doc, its face and its action.
    const wiz = (out, next) => ({ status: out.kind, face: "wizard", action: wizardAction(out), pid: 1, holds: (out.holds || []).map((h) => ({ ...h, answer: h.flag })), next: { then: "npx @intentius/behold cold-start .", ...next } });
    const col = (doc, f = facts()) => coldColumn(st(), f, doc).current;
    const cases = [
      ["an import-only apply", apply("imports"), { kind: "apply", face: "wizard", effect, oldBackend: old, text: applyText, command: "cd net && terraform apply", unit: "net" }, "In your terminal: press Enter to run the apply."],
      ["an apply that changes the account", apply("changes"), { kind: "apply", face: "wizard", effect, text: applyText, command: "cd net && terraform apply", unit: "net" }, "In your terminal: type yes to run the apply."],
      ["an edit", { kind: "hold", holds: [edit] }, { kind: "answer", line: "x --answer backend.net=write" }, "In your terminal: press Enter to write this edit."],
      ["a value", { kind: "hold", holds: [value] }, { kind: "answer", line: "x --var 'env=<value>'" }, "In your terminal: type the value of env."],
      ["a choice", { kind: "usage", need: { what: "state" } }, { kind: "usage", need: "state", ask: "Where does the new state go?", text: ["Say where the new state goes. --state local keeps a file. Then run behold cold-start again."], line: "x --state local" }, "In your terminal: pick where the new state goes."],
    ];
    for (const [name, out, next, action] of cases)
      it(`${name}: the wizard's key words first, no line to copy, nothing said twice about running again`, () => {
        const c = col(wiz(out, next));
        expect(c.action).toBe(action);
        expect(c.line).toBe("");
        expect(JSON.stringify(c)).not.toMatch(/again|Your turn|Run it yourself|Waiting for you/);
      });

    it("says the question and its facts under the action: the counts, the effect, the old backend's line, an edit's diff", () => {
      const a = col(wiz(apply("imports"), cases[0][2]));
      expect(a).toMatchObject({ title: applyText[0], facts: [effect, old] });
      const e = col(wiz({ kind: "hold", holds: [edit] }, cases[2][2]));
      expect(e).toMatchObject({ title: edit.ask, diff: edit.detail, facts: [] });
    });

    it("plain: the paste line leads, and the line to copy stays", () => {
      const c = col({ status: "apply", face: "plain", holds: [], next: { ...cases[0][2], face: "plain", then: "behold cold-start ." } });
      expect(c).toMatchObject({ action: "Paste this line in your terminal:", line: "cd net && terraform apply", then: "behold cold-start ." });
    });

    it("while the terminal works: its run in the muted style, no action; with no terminal open: the resume line", () => {
      const f = facts();
      f.runs.runs["tfplan@net"] = { state: "running" };
      expect(col(wiz(apply("imports"), cases[0][2]), f)).toEqual({ kind: "running", muted: true, title: "The terminal is working: terraform plan for net.", unit: "net" });
      const gone = facts({ guide: { stop: { live: false } } });
      expect(col(wiz(apply("imports"), cases[0][2]), gone)).toMatchObject({ action: "Start again in your terminal:", line: "npx @intentius/behold cold-start ." });
    });

    it("the drill of a unit the wizard waits on has its action and no line to copy", () => {
      const doc = wiz({ kind: "hold", holds: [edit] }, cases[2][2]);
      const node = coldGraph(st(), facts()).nodes.find((n) => n.key === "net");
      const d = unitDrill(node, doc);
      expect(d.action).toBe("In your terminal: press Enter to write this edit.");
      expect(d.line).toBe("");
      expect(d.exceptions.every((x) => x.line === "")).toBe(true);
    });

    it("takes out every sentence that says to run again", () => {
      expect(withoutRerun(["Fix the file. Then run behold cold-start again.", "Run it yourself in your terminal."])).toEqual(["Fix the file."]);
    });
  });

  it("says at Done the line the terminal prints", () => {
    const run = { units: [{ declared: 10, state: { resources: 10 } }] };
    expect(stateCountLine(run)).toBe("10 of 10 resources in state.");
    expect(stateCountLine({ units: [{ declared: 3 }] })).toBe("");
    // Generated values count apart, as Open and Match count them.
    const gen = { units: [{ declared: 98, state: { resources: 98 }, generated: [{ address: "random_password.a", course: "import" }, { address: "random_id.b", course: "new" }] }] };
    expect(stateCountLine(gen)).toBe("96 of 96 resources in state, and 2 generated values.");
  });

  it("reads the stop from the guide record, and answers one question with the command again", () => {
    expect(readStop({ stop: { at: "t", doc: JSON.stringify(holdDoc) } })).toMatchObject({ status: "hold", at: "t" });
    expect(readStop({})).toBe(null);
    expect(questionLine(holdDoc, holdDoc.holds[0])).toBe("behold cold-start . --answer 'match.net.aws_subnet.a=<n>'");
    expect(copyLine(null)).toBe(START_LINE);
  });

  it("says where the state lives once chosen", () => {
    expect(layerSummary("choose", st({ choice: "state", inputs: { stateWhere: "local" } }), facts())).toBe("state in a local file, 0 of 2 folders back");
    expect(layerSummary("choose", st(), facts())).toBe("not chosen yet");
  });

  it("names nothing running when no run record is running", () => {
    expect(runningNow(st(), facts())).toBe(null);
  });
});

describe("a unit opened from the canvas", () => {
  it("has its fate table and only its exceptions, each with the line to paste", () => {
    const node = coldGraph(st(), { ...facts(), guide: { stop: { at: "t", doc: JSON.stringify(holdDoc) } } }).nodes.find((n) => n.key === "net");
    const d = unitDrill(node, holdDoc);
    expect(d.rows.map((r) => [r.word, r.count, r.items.map((i) => i.address)])).toEqual([
      ["matched", 1, ["aws_vpc.main"]],
      ["needs you", 1, ["aws_subnet.a"]],
    ]);
    expect(d.exceptions).toEqual([{ fate: "needs", address: "aws_subnet.a", text: "aws_subnet.a is the question in the terminal now: match it, or leave it out.", question: "aws_subnet.a matches 2 live ones.", line: "behold cold-start . --answer 'match.net.aws_subnet.a=<n>'" }]);
  });
});

describe("Match: ids read from a log with no import-format check", () => {
  const withKept = (kept, overruled) => {
    const f = facts();
    f.graph.pairing[0].report = report({ paired: [{ address: "aws_vpc.main" }], ambiguous: [{ address: "aws_subnet.a" }], kept, ...(overruled ? { overruled } : {}) });
    return f;
  };
  const line = (n, over = {}) => ({ address: `google_storage_bucket.b${n}`, id: `acme-logs-${n}`, from: `log:ci.log:${n}`, conflict: "", ...over });

  it("says it once for one pair", () => {
    const d = layerDetail("pair", st(), withKept([line(7, { id_proof: "none" })]));
    expect(d).toContain("google_storage_bucket.b7: the id acme-logs-7 was read from the log (log:ci.log:7) and taken as the import id with no check against the import format of its type.");
  });

  it("gives a count line and marks each row when there are several, overruled lines too", () => {
    const d = layerDetail("pair", st(), withKept([line(1, { idProof: "none" }), line(2, { id_proof: "proven" })], [line(3, { id_proof: "none", from: "state:old.tfstate" })]));
    expect(d).toContain("2 ids were read from a log or a file and taken as the import id with no check against the import format of their types:");
    expect(d).toContain("google_storage_bucket.b1: acme-logs-1 (log:ci.log:1), no check against the import format");
    expect(d).toContain("google_storage_bucket.b3: acme-logs-3 (state:old.tfstate), no check against the import format");
    expect(d.join("\n")).not.toContain("b2");
  });

  it("leaves the lines as they were for proven, refused and older reports", () => {
    const plain = layerDetail("pair", st(), facts());
    expect(layerDetail("pair", st(), withKept([line(1), line(2, { id_proof: "proven" }), line(3, { id_proof: "refused" })]))).toEqual(plain);
    expect(layerDetail("pair", st(), withKept([]))).toEqual(plain);
  });
});
