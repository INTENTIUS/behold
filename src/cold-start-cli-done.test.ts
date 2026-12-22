// behold cold-start, the guide in a terminal: planned creates, Done and the report.
// The harness is src/cold-start-cli-fixture.ts. Nothing here runs a tool or reads a cloud.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./server.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { appliedQuietLine, noValueChangeLine, setNouns } from "../web/cold-start-steps.js";
import { coldStartPage } from "../web/cold-start-page.js";
import { menu, scriptedTerm } from "./cold-start-wizard.ts";
import { leaveVarsText, tfvarsValues, EXIT, runOutcome, engineWords, type ColdStartCliIO } from "./cold-start-cli.ts";
import { diffIndexVersions } from "@intentius/chant/lifecycle/index-diff";
import { madeByOf } from "./graph-db/index-diff-routes.ts";
import { estateNouns } from "./cold-start-providers.ts";
import { forgetPlanAnswers, coldStartReportFor } from "./cold-start-run.ts";
import { ACCT, harness, recovered, FIRST, OLD, pasted, autoTerm, KUBECONFIG, walkToEnd, Hq, applyRunner } from "./cold-start-cli-fixture.ts";

describe("behold cold-start: a resource the plan would make", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  const Q = 'resource "aws_sqs_queue" "x" {\n  name = "x"\n}\n\nresource "aws_sns_topic_subscription" "s" {\n  endpoint = aws_sqs_queue.x.arn\n}\n';
  const statusHold = async (h: ReturnType<typeof harness>, code: string): Promise<Any> => (await h.json(["--status"])).doc.holds.find((x: Any) => x.code === code);
  /** To the folder's first plan, past the backend edit and the old service. */
  const toPlan = async (h: ReturnType<typeof harness>) => {
    await h.run(FIRST);
    return h.run(["--answer", "backend.app=write", ...OLD]);
  };

  it("an add with a reader: four choices, leave-out marked with no candidate, and leaving it out comments out it and its reader, then plans again", async () => {
    const report = { app: () => ({ pairs: [{ address: "aws_sns_topic_subscription.s", id: "sub-1" }] }) };
    const h = harness({ report, planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), Q);
    let r = await toPlan(h);
    expect(r.code, r.out + r.err).toBe(EXIT.hold);
    expect(r.out).toContain("The plan would make aws_sqs_queue.x. If it exists, match it. If it is new, take it out and set its block aside. 1 block reads it and leaves with it, 1 of them matched: aws_sns_topic_subscription.s (paired: will be left out too).");
    expect(r.out).toContain("--answer 'add.app.aws_sqs_queue.x=match|out|later|leave'");
    expect(r.out).not.toMatch(/check again|create it/i);
    // --status --json carries the question.
    const q = await statusHold(h, "add.app.aws_sqs_queue.x");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "out", "later", "leave"]);
    expect(q.choices.find((c: Any) => c.value === "out").text).toMatch(/\(recommended\)$/);
    expect(q.detail.join("\n")).toContain('+ # resource "aws_sns_topic_subscription" "s" {');
    const plans = () => h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app")).length;
    const imports = () => h.calls.filter((c) => c.args.some((a) => a.startsWith("-imports-out=")) && c.cwd.endsWith("/app")).length;
    const [p0, i0] = [plans(), imports()];
    r = await h.run(["--answer", "add.app.aws_sqs_queue.x=out"]);
    const code = readFileSync(join(h.dir, "app", "q.tf"), "utf8");
    expect(code).toContain("# Set aside by the cold-start guide until after the import: aws_sqs_queue.x");
    expect(code).toContain("# Set aside by the cold-start guide until after the import: aws_sns_topic_subscription.s");
    expect(code).not.toMatch(/^resource /m);
    // The reader was matched: it leaves the match, its imports are written again, and the folder plans again.
    expect(imports()).toBeGreaterThan(i0);
    expect(plans(), r.out + r.err).toBeGreaterThan(p0);
    expect(r.out).not.toContain("add.app.aws_sqs_queue.x");
    expect(r.code).toBe(EXIT.apply);
  });

  it("a resource a module makes, with no candidate: leaving its module call out is marked, lists and counts what it takes, and is written; left out at Match it never loops back", async () => {
    const M = "module.queue.aws_sqs_queue.this";
    const h = harness({ planAdds: { app: [M, "module.queue.aws_sqs_queue_policy.this"] } });
    mkdirSync(join(h.dir, "modules", "queue"), { recursive: true });
    writeFileSync(join(h.dir, "modules", "queue", "main.tf"), 'resource "aws_sqs_queue" "this" {}\n\nresource "aws_sqs_queue_policy" "this" {\n  queue_url = aws_sqs_queue.this.id\n}\n');
    writeFileSync(join(h.dir, "app", "q.tf"), 'module "queue" {\n  source = "../modules/queue"\n}\n');
    let r = await toPlan(h);
    expect(r.out).toContain(`The plan would make ${M}.`);
    let q = await statusHold(h, `add.app.${M}`);
    expect(q.text).toContain(`${M} is made by module.queue. Leaving it out takes all 2 of its resources with it: ${M} and module.queue.aws_sqs_queue_policy.this.`);
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "out", "leave"]);
    expect(q.choices.find((c: Any) => c.value === "out").text).toMatch(/^Leave module\.queue out: .*\(recommended\)$/);
    expect(q.detail.join("\n")).toContain('+ # module "queue" {');
    // At Match, leaving it out writes nothing: the question comes back without "match it now", its module call's leave-out still marked.
    r = await h.run(["--answer", `add.app.${M}=match`]);
    r = await h.run(["--answer", `match.app.${M}=out`]);
    q = await statusHold(h, `add.app.${M}`);
    expect(q.text).toContain("which was left out at Match");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["out", "leave"]);
    expect(q.choices[0].text).toMatch(/\(recommended\)$/);
    r = await h.run(["--answer", `add.app.${M}=out`]);
    const code = readFileSync(join(h.dir, "app", "q.tf"), "utf8");
    expect(code).toContain("# Set aside by the cold-start guide until after the import: module.queue");
    expect(code).not.toMatch(/^module /m);
    expect(r.out).not.toContain(`add.app.${M}`);
  });

  it("leave it for me on a folder another folder reads: it is set aside, its reader waits on it, the other folder goes on, Done names both, and a restart keeps it so", async () => {
    const h = harness({ reads: true, more: ["edge"], planAdds: { net: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "net", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    const ran: string[] = [];
    const runner = { runLine: async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => (ran.push(line), on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed."), h.apply(/cd (\w+)/.exec(line)![1]!), 0), openUrl: () => undefined, copy: () => true };
    const numberOf = (x: string, re: RegExp) => /(\d+)\s+(.*)/.exec(x.split("\n").find((l) => re.test(l)) ?? "")?.[1];
    const t = autoTerm(60, (x) => (/The plan would make aws_sqs_queue\.x/.test(x) ? numberOf(x, /^\W*\d+\s+leave it for me/i) : undefined));
    await h.run(FIRST, { term: t as never, ...runner }).catch(() => undefined);
    const all = t.screens().join("\n=====\n");
    expect(all).toContain("The plan would make aws_sqs_queue.x");
    // edge went on to its apply; net and its reader app ran none.
    expect(ran.map((l) => /cd (\w+)/.exec(l)![1]), all).toEqual(["edge"]);
    expect(all).not.toContain("Nothing moves on until");
    expect(all).toMatch(/Set aside by you, 1 waits: net\. Waiting with it: app \(reads net\)\./);
    const st = (await h.json(["--status"])).doc;
    const row = (u: string) => st.folders.find((f: { unit: string }) => f.unit === u);
    expect(row("net").state).toBe("set aside by you");
    expect(row("app").state).toBe("waiting on net");
    expect(row("app").hold).toBe("It reads net, which is set aside.");
    // A restart keeps both out of the walk: no question of net's comes back.
    const again = autoTerm(20);
    await h.run([], { term: again as never, ...runner }).catch(() => undefined);
    const next = again.screens().join("\n=====\n");
    expect(next).not.toContain("The plan would make aws_sqs_queue.x");
    expect(next).toMatch(/Set aside by you, 1 waits: net\. Waiting with it: app \(reads net\)\./);
  });

  it("an add left out at Match whose block stays: leave it for me is marked, ? shows its help, match is offered until declined, and leave it for me ends the question for good", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    // An output reads its reader, so neither block can leave the code: the walk's EKS shape.
    writeFileSync(join(h.dir, "app", "q.tf"), `${Q}\noutput "sub" {\n  value = aws_sns_topic_subscription.s.arn\n}\n`);
    await h.run(FIRST);
    let r = await h.run(["--answer", "match.app.aws_sqs_queue.x=out", "--answer", "backend.app=write", ...OLD]);
    for (let i = 0; i < 3 && !r.out.includes("add.app.aws_sqs_queue.x"); i++) r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.out).toContain("q.tf:10 reads aws_sns_topic_subscription.s.arn: a value the live object gives, which no argument in aws_sns_topic_subscription.s's block sets. That reader stays, so aws_sns_topic_subscription.s stays in the code.");
    let q = await statusHold(h, "add.app.aws_sqs_queue.x");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "leave"]);
    expect(q.choices.filter((c: Any) => /recommended/.test(c.text)).map((c: Any) => c.value)).toEqual(["leave"]);
    // Match it now, then left out again at its Match question: declined, so match is not offered once more, and leave it for me stays marked.
    r = await h.run(["--answer", "add.app.aws_sqs_queue.x=match"]);
    r = await h.run(["--answer", "match.app.aws_sqs_queue.x=out"]);
    for (let i = 0; i < 3 && !r.out.includes("add.app.aws_sqs_queue.x"); i++) r = await h.run([]);
    q = await statusHold(h, "add.app.aws_sqs_queue.x");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["leave"]);
    expect(q.choices[0].text).toMatch(/\(recommended\)$/);
    // In the wizard: ? shows the help, Enter takes the marked course, the folder is set aside, and the question never comes back.
    const t = scriptedTerm(["?", "enter", "q"]);
    await h.run([], { term: t });
    const screens = t.screens();
    const asked = screens.filter((x) => x.includes("The plan would make aws_sqs_queue.x"));
    expect(asked.length, screens.join("\n=====\n")).toBeGreaterThan(0);
    expect(asked.some((x) => x.replace(/\s+/g, " ").includes("so aws_sns_topic_subscription.s stays in the code."))).toBe(true);
    // ? opens the help: the question's own words in full.
    expect(asked.some((x) => x.replace(/\s+/g, " ").includes("If it exists, match it. If it is new, take it out and set its block aside."))).toBe(true);
    const after = screens.slice(screens.lastIndexOf(asked[asked.length - 1]!) + 1);
    expect(after.some((x) => x.includes("The plan would make aws_sqs_queue.x"))).toBe(false);
    expect(after.some((x) => /Not ready: /.test(x))).toBe(false);
    const st = (await h.json(["--status"])).doc;
    expect(st.folders.find((f: { unit: string }) => f.unit === "app").state).toBe("set aside by you");
  });

  it("a reader that only orders after the add: dropping its depends_on entry is marked, and the reader stays in the code", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {\n  name = "x"\n}\n\nresource "aws_sns_topic" "t" {\n  name       = "t"\n  depends_on = [aws_sqs_queue.x]\n}\n');
    let r = await toPlan(h);
    expect(r.out).toContain("1 block reads it and leaves with it: aws_sns_topic.t (not paired).");
    expect(r.out).toContain("aws_sns_topic.t only orders after it, through depends_on. Dropping that entry keeps it in app.");
    const q = await statusHold(h, "add.app.aws_sqs_queue.x");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "order", "out", "later", "leave"]);
    expect(q.choices.filter((c: Any) => /recommended/.test(c.text)).map((c: Any) => c.value)).toEqual(["order"]);
    // The marked course's diff is the edit it writes: the reader keeps its block, only its depends_on line goes.
    const shown: string = q.detail.join("\n");
    const course = shown.slice(shown.indexOf("Keep its reader, drop the depends_on entry:"), shown.indexOf("Leave it out with its readers:"));
    expect(course).toContain("aws_sns_topic.t (app/q.tf):\n  -   depends_on = [aws_sqs_queue.x]");
    expect(course).not.toContain('# resource "aws_sns_topic" "t"');
    expect(course).toContain('aws_sqs_queue.x (app/q.tf):\n  - resource "aws_sqs_queue" "x" {');
    expect(shown.slice(shown.indexOf("Leave it out with its readers:"))).toContain('# resource "aws_sns_topic" "t"');
    const before = readFileSync(join(h.dir, "app", "q.tf"), "utf8");
    r = await h.run(["--answer", "add.app.aws_sqs_queue.x=order"]);
    const code = readFileSync(join(h.dir, "app", "q.tf"), "utf8");
    // Byte for byte: each - line shown left the file, each + line shown is in it.
    for (const l of course.split("\n").filter((x: string) => /^ {2}[-+] /.test(x))) {
      const text = l.slice(4);
      if (l.startsWith("  +")) expect(code).toContain(text);
      else if (text.trim()) expect(before).toContain(text);
    }
    expect(code).toContain("# Set aside by the cold-start guide until after the import: aws_sqs_queue.x");
    expect(code).toContain('resource "aws_sns_topic" "t" {\n  name       = "t"\n}\n');
    expect(code).not.toContain("depends_on");
  });

  it("a reader that reads a value as well as ordering: no depends_on course, and it leaves with the add", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {\n  name = "x"\n}\n\nresource "aws_sns_topic" "t" {\n  name       = aws_sqs_queue.x.name\n  depends_on = [aws_sqs_queue.x]\n}\n');
    const r = await toPlan(h);
    expect(r.out).not.toContain("only orders after it");
    const q = await statusHold(h, "add.app.aws_sqs_queue.x");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "out", "later", "leave"]);
  });

  it("marks nothing when the engine's pairing gave the add a candidate, and says it was left out at Match", async () => {
    const report = { app: () => ({ unmatched: [{ address: "aws_sqs_queue.x", type: "aws_sqs_queue", reason: "two queues share its name", candidates: [{ listedType: "AWS::SQS::Queue", nativeId: "q-1", node: "n", line: JSON.stringify({ address: "aws_sqs_queue.x", id: "q-1", from: "hand" }) }] }] }) };
    const h = harness({ report, planAdds: { app: ["aws_sqs_queue.x"] } });
    // Its reader keeps the block in the code before the first plan.
    writeFileSync(join(h.dir, "app", "q.tf"), Q);
    await h.run(FIRST);
    let r = await h.run(["--answer", "match.app.aws_sqs_queue.x=out", "--answer", "backend.app=write", ...OLD]);
    for (let i = 0; i < 3 && !r.out.includes("add.app.aws_sqs_queue.x"); i++) r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.out).toContain("The plan would make aws_sqs_queue.x, which was left out at Match.");
    const q = await statusHold(h, "add.app.aws_sqs_queue.x");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "out", "later", "leave"]);
    // One course is always marked: with a candidate from the engine, leaving it for the person.
    expect(q.choices.filter((c: Any) => /recommended/.test(c.text)).map((c: Any) => c.value)).toEqual(["leave"]);
    expect(r.out).toContain("the other folders go on (recommended)");
  });

  it("match it now goes back to the Match question, and its import id ends the question", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    await toPlan(h);
    let r = await h.run(["--answer", "add.app.aws_sqs_queue.x=match"]);
    expect(r.out).toContain("The plan would make aws_sqs_queue.x. If it exists, give its import id.");
    expect(r.out).toContain("--answer 'match.app.aws_sqs_queue.x=id:<import id>'");
    r = await h.run(["--answer", "match.app.aws_sqs_queue.x=id:https://sqs/1/x"]);
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain("https://sqs/1/x");
  });

  it("match it now pairs the folder afresh first; found nothing, the hand-match question marks leave it out, and the would-create question never comes back the same", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    await toPlan(h);
    const pairs = () => h.calls.filter((c) => c.cwd.endsWith("/app") && c.args.some((a) => a.startsWith("-pair-out="))).length;
    const p0 = pairs();
    let r = await h.run(["--answer", "add.app.aws_sqs_queue.x=match"]);
    // A fresh pairing ran before the question.
    expect(pairs()).toBeGreaterThan(p0);
    expect(r.out).toContain("The plan would make aws_sqs_queue.x. If it exists, give its import id.");
    const m = await statusHold(h, "match.app.aws_sqs_queue.x");
    expect(m.choices.find((c: Any) => c.value === "out").text).toMatch(/\(recommended\)$/);
    expect(r.out).not.toContain("--answer 'add.app.aws_sqs_queue.x=match");
    // Left out at its Match question: the next stop sets its block aside, marked; the would-create question with "match it now" never comes back.
    r = await h.run(["--answer", "match.app.aws_sqs_queue.x=out"]);
    expect(r.out).toContain("write: Set it aside (recommended)");
    expect(r.out).not.toContain("add.app.aws_sqs_queue.x=match");
    r = await h.run(["--answer", "set-aside.app.aws_sqs_queue.x=write"]);
    expect(r.out).not.toContain("add.app.aws_sqs_queue.x=match");
  });

  it("in the wizard, the header shows the step of the question on screen: the would-create question at Choose, its match question back at Match", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    await toPlan(h);
    const numberOf = (x: string, re: RegExp) => /(\d+)\s+(.*)/.exec(x.split("\n").find((l) => re.test(l)) ?? "")?.[1];
    let matched = false;
    const t = autoTerm(12, (x) => {
      if (/Type its import id/.test(x)) return "q";
      if (/The plan would make aws_sqs_queue\.x/.test(x) && /match it now/.test(x) && !matched) return (matched = true), numberOf(x, /^\W*\d+\s+match it now/i);
      return undefined;
    });
    await h.run([], { term: t as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const add = screens.find((x) => /The plan would make aws_sqs_queue\.x\.\n/.test(x) && x.includes("match it now"));
    expect(add, screens.join("\n=====\n")).toBeDefined();
    expect(add!.split("\n")[0]).toContain("● Match ◉ Choose ○ Done");
    const m = screens.find((x) => /Type its import id/.test(x));
    expect(m, screens.join("\n=====\n")).toBeDefined();
    expect(m!.split("\n")[0]).toContain("● Check ◉ Match ○ Choose ○ Done");
  });

  it("it is new: keep it for later sets its block aside with the same edit, said as one to put back", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    await toPlan(h);
    const r = await h.run(["--answer", "add.app.aws_sqs_queue.x=later"]);
    expect(readFileSync(join(h.dir, "app", "q.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: aws_sqs_queue.x");
    expect(r.err).toContain("aws_sqs_queue.x is set aside. Put its block back after the recovery.");
  });

  it("in the wizard, the add is one screen with its choices, leave-out marked", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    await toPlan(h);
    const t = scriptedTerm(["q"]);
    await h.run([], { term: t });
    const out = t.out.join("");
    expect(out).toContain("The plan would make aws_sqs_queue.x.");
    expect(out).toMatch(/› 1 {2}leave it out \(recommended\)\n {2}2 {2}match it now\n {2}3 {2}it is new: keep it for later\n {2}4 {2}leave it for me/);
    expect(out).toContain('+ # resource "aws_sqs_queue" "x" {}');
  });

  it("one instance of a for_each over a literal set: the leave-out drops only its key", async () => {
    const report = { app: () => ({ pairs: [{ address: 'aws_sqs_queue.q["b"]', id: "q-b" }] }) };
    const h = harness({ report, planAdds: { app: ['aws_sqs_queue.q["a"]'] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "q" {\n  for_each = toset(["a", "b"])\n  name     = each.key\n}\n');
    let r = await toPlan(h);
    const code = 'add.app.aws_sqs_queue.q["a"]';
    expect(r.out).toContain(`--answer '${code}=match|out|later|leave'`);
    const q = await statusHold(h, code);
    expect(q.detail.join("\n")).toContain('+   for_each = toset(["b"])');
    r = await h.run(["--answer", `${code}=out`]);
    const after = readFileSync(join(h.dir, "app", "q.tf"), "utf8");
    expect(after).toContain('for_each = toset(["b"])');
    expect(after).toContain('# Set aside by the cold-start guide until after the import, from this for_each: "a"');
    expect(after).toMatch(/^resource "aws_sqs_queue" "q" \{/m);
    expect(r.out).not.toContain(code);
  });

  it("one instance of a for_each over a literal map: the leave-out drops only its line", async () => {
    const h = harness({ planAdds: { app: ['aws_sqs_queue.q["a"]'] }, report: { app: () => ({ pairs: [{ address: 'aws_sqs_queue.q["b"]', id: "q-b" }] }) } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "q" {\n  for_each = {\n    "a" = "one"\n    "b" = "two"\n  }\n  name = each.value\n}\n');
    await toPlan(h);
    await h.run(["--answer", 'add.app.aws_sqs_queue.q["a"]=out']);
    expect(readFileSync(join(h.dir, "app", "q.tf"), "utf8")).toBe('resource "aws_sqs_queue" "q" {\n  # Set aside by the cold-start guide until after the import, from this for_each: "a"\n  for_each = {\n    "b" = "two"\n  }\n  name = each.value\n}\n');
  });

  it("one instance of a for_each over a variable: says so, and offers the whole block or leave it for me", async () => {
    const h = harness({ planAdds: { app: ['aws_sqs_queue.q["a"]'] }, report: { app: () => ({ pairs: [{ address: 'aws_sqs_queue.q["b"]', id: "q-b" }] }) } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'variable "names" {\n  default = ["a", "b"]\n}\n\nresource "aws_sqs_queue" "q" {\n  for_each = toset(var.names)\n  name     = each.key\n}\n');
    await toPlan(h);
    const code = 'add.app.aws_sqs_queue.q["a"]';
    const q = await statusHold(h, code);
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "block", "leave"]);
    // One course is always marked: with a candidate from the engine, leaving it for the person.
    expect(q.choices.filter((c: Any) => /recommended/.test(c.text)).map((c: Any) => c.value)).toEqual(["leave"]);
    expect(q.text).toContain('aws_sqs_queue.q["a"] is one instance of aws_sqs_queue.q, whose for_each is toset(var.names). The edit that takes it out covers the whole block, with aws_sqs_queue.q["b"].');
    // Never the whole block without the answer.
    expect(readFileSync(join(h.dir, "app", "q.tf"), "utf8")).toContain("for_each = toset(var.names)");
    expect((await h.run(["--answer", `${code}=out`])).out).toContain("out is not a choice here");
    await h.run(["--answer", `${code}=block`]);
    expect(readFileSync(join(h.dir, "app", "q.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: aws_sqs_queue.q\n");
  });

  it("every instance an add: the question is about the block, and the leave-out comments it out whole", async () => {
    const h = harness({ planAdds: { app: ['aws_sqs_queue.q["a"]', 'aws_sqs_queue.q["b"]'] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "q" {\n  for_each = toset(["a", "b"])\n}\n');
    const r = await toPlan(h);
    expect(r.out).toContain("--answer 'add.app.aws_sqs_queue.q=match|out|later|leave'");
    expect(r.out).not.toContain('add.app.aws_sqs_queue.q["a"]');
    await h.run(["--answer", "add.app.aws_sqs_queue.q=out"]);
    expect(readFileSync(join(h.dir, "app", "q.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: aws_sqs_queue.q\n");
  });

  // The Azure walk's app: two secrets a function's settings read by their computed id, an output reading the function, and a for_each role grant both secrets order after.
  const APP = [
    'resource "aws_iam_role" "r" {\n  for_each = {\n    "a" = "x"\n    "b" = "y"\n  }\n  name = each.key\n}\n',
    'resource "aws_ssm_parameter" "tok" {\n  name  = "tok"\n  value = "v"\n\n  depends_on = [aws_iam_role.r]\n}\n',
    'resource "aws_ssm_parameter" "sig" {\n  name  = "sig"\n  value = "w"\n\n  depends_on = [\n    aws_vpc.main,\n    aws_iam_role.r,\n  ]\n}\n',
    'resource "aws_lambda_function" "fn" {\n  function_name = "fn"\n  environment {\n    variables = {\n      TOK = aws_ssm_parameter.tok.arn\n      SIG = aws_ssm_parameter.sig.arn\n    }\n  }\n}\n',
    'output "fn" {\n  value = aws_lambda_function.fn.arn\n}\n',
  ].join("\n");

  it("readers that only order after a for_each grant whose other readers chain to an output: dropping the depends_on entries is offered and marked", async () => {
    const h = harness({ planAdds: { app: ["aws_iam_role.r"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), APP);
    await toPlan(h);
    const q = await statusHold(h, "add.app.aws_iam_role.r");
    expect(q, JSON.stringify((await h.json(["--status"])).doc.holds.map((x: Any) => x.code))).toBeDefined();
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "order", "leave"]);
    expect(q.choices.filter((c: Any) => /recommended/.test(c.text)).map((c: Any) => c.value)).toEqual(["order"]);
    expect(q.text).toContain("aws_ssm_parameter.tok and aws_ssm_parameter.sig only order after it, through depends_on. Dropping that entry keeps them in app.");
    expect(q.text).not.toContain("stays in the code");
    await h.run(["--answer", "add.app.aws_iam_role.r=order"]);
    const code = readFileSync(join(h.dir, "app", "q.tf"), "utf8");
    expect(code).toContain("# Set aside by the cold-start guide until after the import: aws_iam_role.r\n");
    expect(code).toContain('resource "aws_ssm_parameter" "tok" {\n  name  = "tok"\n  value = "v"\n\n}\n');
    expect(code).toContain("  depends_on = [\n    aws_vpc.main,\n  ]\n");
  });

  it("an add a matched resource reads by a computed value, itself read by an output: the screen says why no leave-out is written, and leave it for me on the last folder ends at Done naming the folder's matched resources and the reason", async () => {
    const report = { app: () => ({ pairs: [{ address: "aws_lambda_function.fn", id: "fn" }, { address: "aws_vpc.main", id: "vpc-1" }] }) };
    const h = harness({ report, planAdds: { app: ["aws_ssm_parameter.tok"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), APP);
    // net is recovered first, so app is the last folder with work.
    const ran: string[] = [];
    const runner = { runLine: async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => (ran.push(line), on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed."), h.apply(/cd (\w+)/.exec(line)![1]!), 0), openUrl: () => undefined, copy: () => true };
    await toPlan(h);
    const q = await statusHold(h, "add.app.aws_ssm_parameter.tok");
    expect(q.choices.map((c: Any) => c.value)).toEqual(["match", "leave"]);
    const said = q.text.replace(/\s+/g, " ");
    expect(said).toContain("aws_lambda_function.fn reads a value of aws_ssm_parameter.tok that the live object gives, so it leaves with aws_ssm_parameter.tok. q.tf:37 reads aws_lambda_function.fn.arn: a value the live object gives");
    expect(said).not.toContain("leaves with it, 1 of them matched");
    expect(said).toMatch(/terraform plans app as one configuration, so its (\d+) matched resources import together with aws_ssm_parameter\.tok\. Leaving it for you sets app aside with them/);
    const n = /its (\d+) matched resources import/.exec(said)![1];
    const t = autoTerm(60, (x) => (/The plan would make aws_ssm_parameter\.tok/.test(x) ? "enter" : undefined));
    const w = await h.run(FIRST.slice(0, 0), { term: t as never, ...runner }).catch((e) => ({ code: -1, out: String(e), err: "" }));
    const all = t.screens().join("\n=====\n");
    expect(all, all).toContain("leave it for me (recommended)");
    // Each screen's header shows the step of its own question.
    const asked = t.screens().filter((x) => x.includes("The plan would make aws_ssm_parameter.tok") && x.includes("leave it for me"));
    expect(asked.length).toBeGreaterThan(0);
    for (const x of asked) expect(x.split("\n")[0]).toContain("● Match ◉ Choose ○ Done");
    const end = t.screens().filter((x) => x.includes("is set aside, and the rest of the estate has nothing more to do"));
    for (const x of end) expect(x.split("\n")[0]).toMatch(/● Choose [◉●] Done/);
    expect(all).not.toContain("Stopped: you chose to stop here.");
    const flat = all.replace(/\s+/g, " ");
    expect(flat).toContain("Set aside by you, 1 waits: app.");
    expect(flat).toContain(`app: its ${n} matched resources are outside the state. The plan would make aws_ssm_parameter.tok, which aws_lambda_function.fn reads by a value the live object gives. Match aws_ssm_parameter.tok by hand, then pick app again.`);
    expect(w.code).not.toBe(EXIT.hold);
  });
});

describe("behold cold-start: a pair the engine made that does not line up", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  const LIVE = `arn:aws:iam::${ACCT}:policy/qfl-prod-a`;
  const CODE = `arn:aws:iam::${ACCT}:policy/qfl-stage-a`;
  const reason = `The configuration gives aws_iam_policy.a the ARN composed from its configuration and the account, "${CODE}", and the pair names id "${LIVE}" (the live object reads "${LIVE}"). The pair does not name the object this address declares. Nothing is written for it.`;
  const setup = (verdict: string) => {
    const dry = (root: string) => (root === "app" ? { live_import_ids: "v1", estate: "acme-app", approve: false, bar_holds: false, entries: [{ address: "aws_vpc.main", status: "VERIFIED" }, { address: "aws_iam_policy.a", status: verdict, ...(verdict === "REFUSED" ? { reason: "The pair names another object." } : {}) }], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] } } : undefined);
    const h = harness({ refused: (root) => (root === "app" ? [{ address: "aws_iam_policy.a", reason }] : []), report: { app: () => ({ pairs: [{ address: "aws_iam_policy.a", id: LIVE }] }) }, dry });
    writeFileSync(join(h.dir, "app", "estate.chdf.hcl"), 'estate "acme-app" {}\n');
    return h;
  };
  /** To the imports run: matched, then the engine's data home for app made, as the engine's prepare leaves it. */
  const toImports = async (h: ReturnType<typeof harness>) => {
    await h.run(FIRST);
    const unit = h.cacheFiles().find((f) => /\/units\/app\/_\//.test(f))!.replace(/(\/units\/app\/_)\/.*$/, "$1");
    mkdirSync(join(unit, "engine-home", "app"), { recursive: true });
    return h.run(["--answer", "backend.app=write"]);
  };

  it("the engine paired it with its reason and its dry run takes the pair: said plainly, nothing marked", async () => {
    const h = setup("VERIFIED");
    const r = await toImports(h);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain(`aws_iam_policy.a does not line up. The engine paired it with "${LIVE}". The configuration renders "${CODE}".`);
    // The engine's words on lines of their own.
    expect(r.out).toContain('  How the engine paired it:\n    "tags Name"\n  The engine\'s dry run takes the pair (verified).');
    expect(r.out).not.toContain("(recommended)");
    expect(h.engine.dryEnv.some((x) => x.root === "app")).toBe(true);
    const q = (await h.json(["--status"])).doc.holds.find((x: Any) => x.code === "refused.app.aws_iam_policy.a");
    expect(q.choices.some((c: Any) => /recommended/.test(c.text))).toBe(false);
    expect(q.choices.map((c: Any) => c.value)).toEqual(["out", "leave"]);
  });

  it("the dry run refuses the pair too: take it out is marked", async () => {
    const h = setup("REFUSED");
    const r = await toImports(h);
    expect(r.out).toContain('The engine\'s dry run refuses the pair too.\n    "The pair names another object."');
    expect(r.out).toContain("take it out of the recovery (recommended)");
    const q = (await h.json(["--status"])).doc.holds.find((x: Any) => x.code === "refused.app.aws_iam_policy.a");
    expect(q.choices.find((c: Any) => c.value === "out").text).toMatch(/\(recommended\)/);
  });
});

describe("behold cold-start: the family's noun in every sentence about the estate's scope", () => {
  it("says cluster for a Kubernetes estate where an AWS estate says account, in the match engine's words too", () => {
    setNouns(estateNouns(["kubernetes"]));
    try {
      expect(engineWords("kubernetes_namespace_v1.a", "No listed kubernetes_namespace_v1 has name a.").text).toBe("kubernetes_namespace_v1.a: nothing in your cluster has name a.");
    } finally {
      setNouns(estateNouns(["aws"]));
    }
    expect(engineWords("aws_vpc.a", "No listed aws_vpc has name a.").text).toBe("aws_vpc.a: nothing in your account has name a.");
  });

  it("says a cluster's nouns in the sentences of an update that keeps every value: its objects and a new resource version, never the cloud's modification time", () => {
    setNouns(estateNouns(["kubernetes"]));
    try {
      expect(noValueChangeLine(1)).toBe("1 update keeps every value your live cluster objects report; the provider still runs its update, so the cluster may record a new resource version.");
      expect(appliedQuietLine(0, 2)).toBe("2 updates kept every value your live cluster objects report; the provider still ran its update, so the cluster may have recorded a new resource version.");
    } finally {
      setNouns(estateNouns(["aws"]));
    }
    expect(noValueChangeLine(1)).toBe("1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
  });
});

describe("behold cold-start: Done and --status after a real walk", () => {
  it("--status in a later process after Done: a recovered folder whose plan is older than a file Done wrote is in state, and its reader is never told to get that state back", async () => {
    const h = harness({ reads: true });
    await walkToEnd(h);
    // Done's offer wrote a variables file into net after its last plan.
    writeFileSync(join(h.dir, "net", "terraform.tfvars"), 'zone = "a"\n');
    forgetPlanAnswers();
    const j = await h.json(["--status"]);
    const net = j.doc.folders.find((f: { unit: string }) => f.unit === "net");
    const app = j.doc.folders.find((f: { unit: string }) => f.unit === "app");
    expect(net.state).toBe("in state");
    expect(net.done).toBe(true);
    expect(app.state).toBe("in state");
    expect(app.hold).toBeUndefined();
    const t = await h.run(["--status"]);
    expect(t.out).not.toContain("not planned yet");
    expect(t.out).not.toMatch(/Get th(at|ose) states? back first/);
  });

  it("Done prints each recovered folder's lines that plan no changes, the same lines as the report page's Re-check column", async () => {
    const h = harness();
    const outs = await walkToEnd(h);
    const done = outs.at(-1)!;
    expect(done).toContain("To plan each one yourself, run its lines below. terraform plan says No changes:");
    for (const d of ["net", "app"]) {
      expect(done).toMatch(new RegExp(`^ {2}cd ${d} && \\S*terraform init`, "m"));
      expect(done).toMatch(new RegExp(`^ {2}cd ${d} && \\S*terraform plan`, "m"));
    }
    // The page's Re-check column holds the same lines.
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/&amp;/g, "&");
    for (const l of done.split("\n").filter((x) => /^ {2}cd \w+ && \S*terraform (init|plan)/.test(x))) expect(page).toContain(`<code>${l.trim()}</code>`);
  });
});

describe("behold cold-start: Done's put-back lines", () => {
  const READ = 'The provider\'s read of aws_sqs_queue by id "x" found no object. Pair it from a log or by hand.';
  it("each left-out resource's put-back line names that resource, never another block set aside before it", async () => {
    const h = harness({ report: { app: () => ({ unmatched: [{ address: "aws_sqs_queue.x", type: "aws_sqs_queue", reason: READ, candidates: [] }] }) }, planAdds: { app: ["aws_sqs_queue.x", "aws_sqs_queue.a"] } });
    // A block the plan would create, set aside first, in a file before the left-out one's.
    writeFileSync(join(h.dir, "app", "a.tf"), 'resource "aws_sqs_queue" "a" {}\n');
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "x" {\n  name = "x"\n}\n');
    await h.run(FIRST);
    await h.run(["--answer", "set-aside.app.aws_sqs_queue.a=write"]);
    const outs = await walkToEnd(h, ["--answer", "match.app.aws_sqs_queue.x=out"]);
    const done = outs.at(-1)!;
    // Both blocks out of the state are named, each with its reason: the one left out at Match first.
    expect(done).toContain("Left out of the state: app aws_sqs_queue.x (set aside in app/queue.tf), app aws_sqs_queue.a (set aside in app/a.tf).");
    expect(done).toContain("app aws_sqs_queue.a: The plan would make aws_sqs_queue.a.");
    const backs = done.split("\n").filter((l) => l.includes("put-back."));
    expect(backs.length, done).toBeGreaterThan(0);
    // The resource Done names is put back by its own line, and it comes first.
    expect(backs[0]).toContain("put-back.app.aws_sqs_queue.x=write");
    for (const l of backs) expect(l).toMatch(/aws_sqs_queue\.(\w+): .*put-back\.app\.aws_sqs_queue\.\1=write|^To put it back and match it: .*put-back\.app\.aws_sqs_queue\.x=write/);
  });

  const leftOutDone = async (reason: string, unclaimed: Record<string, unknown>[]) => {
    const h = harness({ report: { app: () => ({ unmatched: [{ address: "aws_iam_role.r", type: "aws_iam_role", reason, candidates: [] }], unclaimed }) } });
    writeFileSync(join(h.dir, "app", "role.tf"), 'resource "aws_iam_role" "r" {\n  name = "r"\n}\n');
    await h.run(FIRST);
    const outs = await walkToEnd(h, ["--answer", "match.app.aws_iam_role.r=out"]);
    return outs.at(-1)!.replace(/\s+/g, " ");
  };
  const ROLE = { node: `aws/${ACCT}/us-east-1/listed/r-1`, type: "aws_iam_role", id: "r-1", name: "r", tags: {} };

  it("a left-out resource whose kind the listing holds live with no code is said live and out of the state, with its put-back line, never listed nowhere", async () => {
    const done = await leftOutDone("No listed role has name r.", [ROLE]);
    expect(done).toContain("Left out of the state: app aws_iam_role.r (set aside in app/role.tf).");
    expect(done).not.toContain("listed nowhere");
    expect(done).toMatch(/It is in the \w+ and out of the state only\. Put it back and match it to import it\./);
    expect(done).toContain("put-back.app.aws_iam_role.r=write");
  });

  it("a match the engine could not try (an argument not known) is never said listed nowhere", async () => {
    const done = await leftOutDone("A role row is matched on its name, and its name argument is not known from configuration. Pair it from a log or by hand.", []);
    expect(done).not.toContain("listed nowhere");
  });

  it("listed nowhere only when the listing holds no object of its kind", async () => {
    const done = await leftOutDone("No listed role has name r.", []);
    expect(done).toContain("It is listed nowhere.");
  });
});

describe("behold cold-start: Done's list of changes someone else made", () => {
  const node = (type: string, id: string) => `aws/${ACCT}/us-east-1/${type}/${id}`;
  const diff = {
    diff: {
      unchanged: false,
      nodes: {
        added: [],
        removed: [],
        changed: [
          // The apply's own update, of the kind that keeps every value: its time moved, and a value moved too.
          { key: node("AWS::EC2::VPC", "vpc-app"), properties: [{ path: "attrs.UpdateTime", before: "2026-01-01T00:00:00Z", after: "2026-01-01T01:00:00Z" }, { path: "attrs.EnableDnsSupport", before: false, after: true }] },
          // Nobody touched it: only its times read differently.
          { key: node("AWS::Logs::MetricFilter", "rejected-ssh"), properties: [{ path: "attrs.createTime", before: "2026-01-01T01:10:46Z", after: "2026-01-01T00:21:04Z" }, { path: "attrs.updateTime", before: "2026-01-01T01:10:46Z", after: "2026-01-01T00:21:04Z" }] },
          // Someone else's.
          { key: node("AWS::SQS::Queue", "hand-q"), properties: [{ path: "attrs.VisibilityTimeout", before: 30, after: 300 }] },
          // The diff gives no values for it.
          { key: node("AWS::SNS::Topic", "unread-t") },
        ],
        notObserved: [],
      },
    },
    tagChanges: [{ key: node("AWS::EC2::VPC", "vpc-app"), added: [], removed: [], changed: [{ tag: "team", before: "a", after: "b" }] }],
  };

  it("lists only objects whose values differ and that no apply of this recovery touched; a time alone is no change; an object it cannot compare is counted in one sentence", async () => {
    const WHY = 'There is no identity knowledge for resource type "aws_vpc", so this run cannot read or verify it.';
    const h = harness({ classify: "quiet", noMarker: WHY });
    const base = h.io().intercept!;
    const intercept: ColdStartCliIO["intercept"] = (path, init) => (path.split("?")[0] === "/api/graphdb/index-diff" ? Response.json(diff) : base(path, init));
    let argv = FIRST;
    let out = "";
    for (let i = 0; i < 30; i++) {
      const r = await h.run(argv, { intercept });
      out = r.out;
      if (r.code === EXIT.recovered || (r.code !== EXIT.apply && !/^(Then run:|Answer them all|Once each line)/m.test(r.out))) break;
      if (r.code === EXIT.apply) {
        h.apply(/cd (\w+) && \S*terraform apply/m.exec(r.out)![1]!);
        argv = [];
        continue;
      }
      argv = pasted(r.out);
    }
    const flat = out.replace(/\s+/g, " ");
    expect(flat).toContain("1 change in the account was not made by this recovery.");
    expect(flat).toContain("1 resource changed by someone else: hand-q.");
    expect(flat).not.toContain("rejected-ssh");
    expect(flat).not.toMatch(/someone else: [^.]*vpc-app/);
    expect(flat).toContain("The two listings give no comparison for 1 resource, counted here apart from the list.");
    expect(flat).not.toMatch(/(wrote|writes?) nothing|changed nothing/);
    // The engine's words are quoted on a line of their own, never run into the ownership sentence.
    expect(out).toMatch(/^Ownership of the 2 resources: 2 with no marker\.$/m);
    expect(out).toMatch(/^ {2}aws_vpc\.main(, aws_vpc\.main)*:$/m);
    expect(out).toContain(`\n    "${WHY}"`);
    expect(out).not.toMatch(/with no marker: There is/);
    // The rendered report page, from the facts Done read: the same count, and no update said to write nothing.
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => ((await intercept(p)) ?? (await app.request(`http://127.0.0.1${p}`))).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
    expect(page).toContain("1 change in the account was not made by this recovery.");
    expect(page).toContain("1 update kept every value your live resources report; the provider still ran its update, so the cloud may have recorded a new modification time.");
    expect(page).toContain("The two listings give no comparison for 1 resource, counted here apart from the list.");
    expect(page).not.toMatch(/(wrote|writes?) nothing|changed nothing/);
  });

  it("a provisioning state that reached success, a count the server keeps and an object the platform made are the cloud settling: one sentence, never someone else's change", async () => {
    const SUB = "00000000-0000-0000-0000-000000000000";
    const az = (type: string, id: string) => `azure/${SUB}/eastus2/${encodeURIComponent(type)}//subscriptions/${SUB}/resourceGroups/rg/providers/${id}`;
    const settling = {
      diff: {
        unchanged: false,
        nodes: {
          added: [{ key: `azure/${SUB}/global/${encodeURIComponent("microsoft.insights/actiongroups")}//subscriptions/${SUB}/resourceGroups/rg/providers/microsoft.insights/actiongroups/Application Insights Smart Detection` }],
          removed: [],
          changed: [
            { key: az("microsoft.keyvault/vaults", "Microsoft.KeyVault/vaults/kv"), properties: [{ path: "properties.provisioningState", before: "RegisteringDns", after: "Succeeded" }] },
            { key: az("microsoft.web/serverfarms", "Microsoft.Web/serverFarms/plan"), properties: [{ path: "properties.numberOfSites", before: 0, after: 1 }] },
            // A provisioning state that left success is someone's change.
            { key: az("microsoft.storage/storageaccounts", "Microsoft.Storage/storageAccounts/st"), properties: [{ path: "properties.provisioningState", before: "Succeeded", after: "Failed" }] },
          ],
          notObserved: [],
        },
      },
      tagChanges: [],
    };
    const h = harness({ classify: "quiet" });
    const base = h.io().intercept!;
    const intercept: ColdStartCliIO["intercept"] = (path, init) => (path.split("?")[0] === "/api/graphdb/index-diff" ? Response.json(settling) : base(path, init));
    let argv = FIRST;
    let out = "";
    for (let i = 0; i < 30; i++) {
      const r = await h.run(argv, { intercept });
      out = r.out;
      if (r.code === EXIT.recovered || (r.code !== EXIT.apply && !/^(Then run:|Answer them all|Once each line)/m.test(r.out))) break;
      if (r.code === EXIT.apply) {
        h.apply(/cd (\w+) && \S*terraform apply/m.exec(r.out)![1]!);
        argv = [];
        continue;
      }
      argv = pasted(r.out);
    }
    const flat = out.replace(/\s+/g, " ");
    expect(flat).toContain("1 change in the account was not made by this recovery.");
    expect(flat).toContain("3 more settled on their own after they were created.");
    expect(flat).not.toContain("Smart Detection");
    expect(flat).toMatch(/1 resource changed by someone else: \S*storageAccounts\/st\. /);
    expect(flat).not.toMatch(/vaults\/kv|serverFarms\/plan/);
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => ((await intercept(p)) ?? (await app.request(`http://127.0.0.1${p}`))).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
    expect(page).toContain("3 more settled on their own after they were created.");
    expect(page).not.toContain("Smart Detection");
  });
});

describe("behold cold-start: Done's offer to write answered values, per deployment", () => {
  it("offers each deployment's answered non-secret values for its own variables file, marked, as a diff; after it the plan line needs no other value", async () => {
    const h = harness({ deploy: true, needs: { app: [{ name: "project" }] } });
    writeFileSync(join(h.dir, "app", "main.tf"), `${readFileSync(join(h.dir, "app", "main.tf"), "utf8")}variable "project" {\n  type = string\n}\n`);
    const outs = await walkToEnd(h, [...FIRST, "--var", "project=example-project"]);
    const asked = outs.join("\n");
    // Each deployment is offered its own file, marked, with the diff shown first.
    for (const d of ["prod", "stage"]) {
      expect(asked).toContain(`app (${d}): a plain terraform plan -var-file=${d}.tfvars needs project.`);
      expect(asked).toMatch(new RegExp(`Write app/${d}\\.tfvars \\(recommended\\)`));
      expect(readFileSync(join(h.dir, "app", `${d}.tfvars`), "utf8")).toBe(`env = "${d}"\nproject = "example-project"\n`);
    }
    expect(asked).toMatch(/\+ project = "example-project"/);
    // One variable: the leave course names it, in the singular.
    expect(asked).toContain("Leave it: pass project with -var or TF_VAR_project");
    expect(asked).not.toContain("pass them with");
    expect(leaveVarsText(["a", "b"])).toBe("Leave it: pass each one with -var or TF_VAR_<name>");
    // The folder's shared file is untouched, and net (no variable) is offered nothing.
    expect(existsSync(join(h.dir, "app", "terraform.tfvars"))).toBe(false);
    expect(asked).not.toContain("tfvars.net");
    // Each deployment's plan line, as the report gives it, now has every value it needs from its own file.
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const facts = (await (await app.request("http://127.0.0.1/api/cold-start/facts")).json()) as { units: { root: string; deployment?: string; commands?: { plan: string } }[] };
    for (const d of ["prod", "stage"]) expect(facts.units.find((u) => u.root === "app" && u.deployment === d)?.commands?.plan).toBe(`cd app && terraform plan -var-file=${d}.tfvars`);
  });

  it("counts a deployment's values against its own variables file and the folder's shared ones, never another deployment's, and never offers a secret", () => {
    const dir = mkdtempSync(join(tmpdir(), "tfvars-dep-"));
    writeFileSync(join(dir, "variables.tf"), 'variable "project" {}\nvariable "env" {}\nvariable "token" {\n  sensitive = true\n}\n');
    writeFileSync(join(dir, "prod.tfvars"), 'env = "prod"\n');
    // Counted against the deployment's own file and the shared ones only: another deployment's file sets nothing for it.
    expect(tfvarsValues(dir, { project: "example-project", env: "prod", token: "x" }, ["token"], ["stage.tfvars"])).toEqual({ env: "prod", project: "example-project" });
    expect(tfvarsValues(dir, { project: "example-project", env: "prod", token: "x" }, ["token"], ["prod.tfvars"])).toEqual({ project: "example-project" });
  });
});

describe("behold cold-start: a reader that waits for its upstream's outputs, moving to a new backend", () => {
  it("is not matched before that folder publishes, says it waits for that folder's outputs in its row and in --status, never a count of matches or that its provider is outside the listing", async () => {
    // A pairing of the reader before its upstream published would bring a resource back outside the listing, 1 of 2 matched.
    const why = "provider kubernetes is outside this listing";
    const h = harness({ reads: true, report: { app: () => ({ unmatched: [{ address: "kubernetes_namespace_v1.t", type: "kubernetes_namespace_v1", reason: why, candidates: [] }] }) } });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--answer", "estate-file.app=write", "--answer", "estate-file.net=write", "--answer", "old-backend=off"];
    const r = await h.run(MOVE, { env });
    const s = await h.run(["--status", ...MOVE], { env });
    const st = await h.json(["--status", ...MOVE], { env });
    expect(h.calls.some((c) => c.cwd.endsWith("/app") && c.args.some((x) => x.startsWith("-pair-out=")))).toBe(false);
    expect(r.err).not.toContain("matched app:");
    const app = st.doc.folders.find((f: { unit: string }) => f.unit === "app");
    // The settled screens say it, for as long as app waits: its row in the list and in --status.
    expect(app.state).toBe("waits for net's outputs");
    expect(app.hold).toBe("app reads the outputs of net. Move net first.");
    expect(s.out.replace(/\s+/g, " ")).toContain("app waits for net's outputs app reads the outputs of net. Move net first.");
    for (const t of [r.out, r.err, s.out, JSON.stringify(st.doc)]) {
      expect(t).not.toContain("outside this listing");
      expect(t).not.toContain("does not cover");
    }
  });
});

describe("behold cold-start: moving to a new backend, a dry run that refuses a pair and would create and replace", () => {
  const REFUSAL = "aws_subnet.a's identity argument cidr_block cannot be evaluated from configuration: its cidr_block argument refers to aws_vpc, which is not known until the run is under way, so there is no configuration value to compare against. Nothing is written for it.";
  const BAR = "with every pair that would be written marked, the root's plan has 2 to create, 3 to replace. The bar is no create, destroy or replace.";
  const setup = () => {
    const h = harness({
      rootOnly: true,
      dry: () => ({
        live_import_ids: "v1",
        estate: "acme-small",
        approve: false,
        bar_holds: false,
        bar_reason: BAR,
        wrote: false,
        counts: { pairs: 2, refused: 1, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 },
        entries: [
          { address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" },
          { address: "aws_subnet.a", status: "REFUSED", reason: REFUSAL, ownership: "none" },
        ],
        plan: { ran: true, error: "", creates: ["aws_subnet.a", "aws_s3_bucket.new"], updates: [], deletes: [], replaces: ["aws_route_table_association.x", "aws_eks_cluster.c", "aws_sqs_queue.lone"] },
        imports: null,
      }),
    });
    writeFileSync(join(h.dir, "net.tf"), 'resource "aws_subnet" "a" {\n  vpc_id = aws_vpc.main.id\n}\n\nresource "aws_route_table_association" "x" {\n  subnet_id = aws_subnet.a.id\n}\n\nresource "aws_eks_cluster" "c" {\n  vpc_config {\n    subnet_ids = [aws_subnet.a.id]\n  }\n}\n\nresource "aws_sqs_queue" "lone" {}\n\nresource "aws_s3_bucket" "new" {}\n');
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    return { h, env };
  };
  const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--answer", "old-backend=off"];

  it("asks each create, refusal and replace with its courses; replaces that read a refused resource are said under it; never change the code with no course", async () => {
    const { h, env } = setup();
    let r = await h.run(MOVE, { env });
    for (let i = 0; i < 6 && !/--answer '?(dry|add)\./.test(r.out); i++) r = await h.run([...MOVE, ...pasted(r.out)], { env });
    const j = await h.json([...MOVE, "--status"], { env });
    expect(r.code, r.out).toBe(EXIT.hold);
    const flat = r.out.replace(/\s+/g, " ");
    expect(r.out).not.toContain("Change the code");
    expect(r.out).not.toContain("offers to set its block aside");
    const holds = j.doc.holds as Hq[];
    const byCode = (re: RegExp): Hq => holds.find((x) => re.test(x.code)) as Hq;
    // The refusal: quoted once, with its address, set-aside marked, and the two replaces that read it said under it.
    const refused = byCode(/^dry\..*\.aws_subnet\.a$/);
    expect(refused, JSON.stringify(holds.map((x) => x.code))).toBeDefined();
    expect(refused.text).toBe("The engine refuses the pair of aws_subnet.a, so the dry run would create it.");
    const said = [refused.text, ...refused.detail].join("\n");
    expect(said.split(REFUSAL).length - 1).toBe(1);
    expect(refused.detail).toContain(`  "${REFUSAL}"`);
    expect(said).toMatch(/2 more follow from this: the dry run would replace (aws_eks_cluster\.c and aws_route_table_association\.x|aws_route_table_association\.x and aws_eks_cluster\.c), which read it\./);
    // Its readers with their pair status, and the leave-out diff.
    expect(said).toContain("2 blocks read it and leave with it: aws_eks_cluster.c (not paired), aws_route_table_association.x (not paired).");
    expect(said).toContain("+ # resource \"aws_subnet\" \"a\" {");
    expect(r.out.split(REFUSAL).length - 1).toBe(1);
    expect(refused.choices.map((c: { value: string; text: string }) => c.value)).toEqual(["out", "later", "leave"]);
    expect(refused.choices.find((c: { value: string; text: string }) => c.value === "later")?.text).toMatch(/\(recommended\)/);
    // The plain create: the state ending's would-create question.
    const made = byCode(/^add\..*\.aws_s3_bucket\.new$/);
    expect(made.text).toContain("The plan would make aws_s3_bucket.new. If it exists, match it. If it is new, take it out and set its block aside.");
    expect(made.choices.map((c: { value: string; text: string }) => c.value)).toEqual(["match", "out", "later", "leave"]);
    // A replace nothing here explains: named with the engine's reason, set-aside marked.
    const lone = byCode(/^dry\..*\.aws_sqs_queue\.lone$/);
    expect(lone.text).toBe("The dry run would replace aws_sqs_queue.lone.");
    expect(lone.detail).toContain(`  "${BAR}"`);
    expect(lone.choices.find((c: { value: string; text: string }) => c.value === "later")?.text).toMatch(/\(recommended\)/);
    // The replaces that follow are not questions of their own.
    expect(holds.some((x) => /aws_eks_cluster\.c$|aws_route_table_association\.x$/.test(x.code))).toBe(false);
    expect(flat).not.toContain("check again");
  });
});

describe("behold cold-start: moving to a new backend, in the wizard, a dry run's replaces and the edits that answer them", () => {
  const PATH = "access_config[0].bootstrap_cluster_creator_admin_permissions";
  const BAR = "with every pair that would be written marked, the root's plan has 2 to replace (aws_eks_cluster.main, aws_iam_openid_connect_provider.cluster). The bar is no create, destroy or replace.";
  const CODE = `resource "aws_eks_cluster" "main" {\n  name = "demo"\n\n  access_config {\n    authentication_mode                         = "API"\n    bootstrap_cluster_creator_admin_permissions = false\n  }\n}\n\nresource "aws_iam_openid_connect_provider" "cluster" {\n  url = aws_eks_cluster.main.identity[0].oidc[0].issuer\n}\n`;
  const proven = { address: "aws_eks_cluster.main", paths: [{ path: PATH, steps: ["access_config", 0, "bootstrap_cluster_creator_admin_permissions"], proven: true }] };
  const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"];
  /** A dry run of the folder: the two replaces until the code ignores the path, then the stock ready document. follows: the engine names the cluster in the provider's follows_from. */
  const setup = (follows: boolean) => {
    const dryAt: number[] = [];
    const h = harness({
      rootOnly: true,
      dry: (_root, cwd) => {
        dryAt.push(Date.now());
        if (readFileSync(join(cwd, "eks.tf"), "utf8").includes("ignore_changes")) return undefined;
        const oidc = { address: "aws_iam_openid_connect_provider.cluster", paths: [{ path: "url", steps: ["url"], proven: false, reason: "the planned value is known only after the apply", ...(follows ? { follows_from: ["aws_eks_cluster.main"] } : {}) }] };
        return { live_import_ids: "v1", estate: "acme-small", approve: false, bar_holds: false, bar_reason: BAR, wrote: false, counts: { pairs: 1, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: ["aws_eks_cluster.main", "aws_iam_openid_connect_provider.cluster"], unread_replace_paths: [proven, oidc] }, imports: null };
      },
    });
    writeFileSync(join(h.dir, "eks.tf"), CODE);
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    h.engine.bucketOk = true;
    return { h, dryAt, env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin } };
  };
  const walk = async (follows: boolean) => {
    const { h, env, dryAt } = setup(follows);
    const term = autoTerm(30, (x) => (/still run terraform/.test(x) ? "1" : /Type yes to run/.test(x) ? "q" : undefined));
    const ended = await h.run(MOVE, { env, term: term as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch((e) => ({ out: String(e), err: "", code: -1 }));
    return { h, dryAt, screens: term.screens(), all: [...term.screens(), ended.out, ended.err].join("\n=====\n") };
  };

  it("says a replace the engine shows follows from the cluster's under the cluster's question, and never asks it alone", async () => {
    const { h, screens, all, dryAt } = await walk(true);
    const forced = screens.find((x) => x.includes("terraform would make aws_eks_cluster.main again"));
    expect(forced, all).toBeDefined();
    expect(forced!.replace(/\s+/g, " ")).toContain("1 more follows from this: the dry run would replace aws_iam_openid_connect_provider.cluster only because this one is replaced.");
    expect(all).not.toContain("The dry run would replace aws_iam_openid_connect_provider.cluster.");
    expect(readFileSync(join(h.dir, "eks.tf"), "utf8")).toContain(`ignore_changes = [${PATH}]`);
    // The edit made the dry run run again before anything more was asked.
    expect(dryAt.length).toBeGreaterThanOrEqual(2);
  });

  it("after an answer edits the folder's code, drops the other questions of that dry run and runs it again before the next: the stale replace is never shown", async () => {
    // The engine names no follows_from here: the provider's replace is a question of its own until the edit.
    const { h, screens, all, dryAt } = await walk(false);
    const forced = screens.findIndex((x) => x.includes("terraform would make aws_eks_cluster.main again"));
    expect(forced, all).toBeGreaterThanOrEqual(0);
    expect(readFileSync(join(h.dir, "eks.tf"), "utf8")).toContain(`ignore_changes = [${PATH}]`);
    // The fresh dry run shows nothing to replace: the provider's question, built from the old one, is never shown.
    expect(all).not.toContain("The dry run would replace aws_iam_openid_connect_provider.cluster");
    expect(dryAt.length).toBeGreaterThanOrEqual(2);
  });

  it("never shows a question whose one choice is to leave it for me and ends the run: with nothing else to offer, the stop offers check again and stopping", async () => {
    // net is read by app, so leaving net for the person would end the run: a replace of a block out of the code has no leave-out, no ignore.
    const h = harness({ reads: true, dry: (root) => (root === "net" ? { live_import_ids: "v1", estate: "acme-net", approve: false, bar_holds: false, bar_reason: BAR, wrote: false, counts: { pairs: 1, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: ["aws_iam_openid_connect_provider.cluster"], unread_replace_paths: [{ address: "aws_iam_openid_connect_provider.cluster", paths: [{ path: "url", steps: ["url"], proven: true }] }] }, imports: null } : undefined) });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    h.engine.bucketOk = true;
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    const term = autoTerm(12, (x) => (/still run terraform/.test(x) ? "1" : /check again/.test(x) ? "s" : undefined));
    const ended = await h.run(MOVE, { env, term: term as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch((e) => ({ out: String(e), err: "", code: -1 }));
    const all = [...term.screens(), ended.out, ended.err].join("\n=====\n");
    expect(all).not.toMatch(/\[Enter\] leave it for me/);
    const stop = term.screens().find((x) => x.includes("aws_iam_openid_connect_provider.cluster") && x.includes("check again"));
    expect(stop, all).toBeDefined();
    expect(stop).toContain("[s] stop here, keep everything");
    expect(stop).toMatch(/\[s\] (stop here, keep everything|set this folder aside)/);
  });
});

describe("behold cold-start: moving to a new backend, in the wizard, the counts of the tagging write", () => {
  it("says the engine's count of what it tagged, the release dry run's reading beside it, and never that the release could not read an object the write stamped", async () => {
    const h = harness({ rootOnly: true });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    h.engine.bucketOk = true;
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    // The release dry run settles no identity for one object the write stamped.
    const REASON = "its identity could not be settled from configuration, its parents' ids or its record, so it was not read.";
    h.engine.releaseUnread = { small: [{ address: "aws_eks_access_entry.admin", reason: REASON }] };
    const runLine = async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      if (line.includes("-approve")) {
        h.engine.stamped.add("small");
        for (const [a, t] of [["aws_vpc.main", "aws_vpc"], ["aws_eks_access_entry.admin", "aws_eks_access_entry"]]) {
          on(`  ${a}    ${t}    id: x-${t}`);
          on("    -approve: STAMPED: Wrote tofu-estate and tofu-address.");
        }
        on("2 resource(s) stamped, 0 already stamped, 0 recorded, 0 re-recorded for sensitivity only, 0 already recorded, 0 failed, 0 skipped. Plan the root again before anything else.");
      } else if (/ apply /.test(line)) on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
      return 0;
    };
    const term = autoTerm(40, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"];
    const ended = await h.run(MOVE, { env, term: term as never, runLine, openUrl: () => undefined, copy: () => true }).catch((e) => ({ out: String(e), err: "", code: -1 }));
    const all = [...term.screens(), ended.out, ended.err].join("\n=====\n");
    const st = await h.run(["--status", ...MOVE], { env });
    const said = `${all}\n${st.out}`.replace(/\s+/g, " ");
    expect(said, all + st.out).toContain("The engine tagged 2 resources in 1 folder, with 0 records in the records bucket. The release dry run reads the tags on 1 of them.");
    expect(said).toContain("the tag write stamped aws_eks_access_entry.admin, and the release dry run settles no identity for it.");
    expect(said).not.toContain("could not read its tags");
    expect(said).not.toMatch(/The tool reads its tags on 1 resource\b/);
  });
});

describe("behold cold-start: moving to a new backend, in the wizard, whether the old backend can still run terraform", () => {
  const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"];
  const ask = async (says: string) => {
    const h = harness({ rootOnly: true });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    h.engine.bucketOk = true;
    h.engine.initSays = says;
    const term = autoTerm(12, (x) => (/still run terraform/.test(x) ? "q" : undefined));
    await h.run(MOVE, { env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin }, term: term as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screen = term.screens().find((x) => /still run terraform/.test(x));
    expect(screen, term.screens().join("\n=====\n")).toBeDefined();
    return screen!.replace(/\s+/g, " ");
  };

  it("with no evidence marks nothing and says what each answer leads to", async () => {
    const screen = await ask("");
    expect(screen).toContain("No: behold writes the tags, and the report lists the steps that switch app.terraform.io (organisation acme) off for good.");
    expect(screen).toContain("Yes or not sure: behold stops before any write");
    expect(screen).not.toContain("(recommended)");
    expect(screen).not.toContain("did not answer");
  });

  it("marks no when a run of this recovery shows the host did not answer terraform's discovery request, and says so", async () => {
    const line = 'Error: Failed to request discovery document: Get "https://app.terraform.io/.well-known/terraform.json": dial tcp: lookup app.terraform.io: no such host';
    const screen = await ask(`${line}\n`);
    expect(screen).toContain("app.terraform.io (organisation acme) did not answer terraform's discovery request in this recovery's runs.");
    expect(screen).toContain(line);
    expect(screen).toMatch(/no \(recommended\)/);
  });
});

describe("behold cold-start: moving to a new backend, a folder some of whose blocks left the code", () => {
  const STALE = "No resource block aws_sqs_queue.gone is declared in the root module. A marker at an address no block declares is one the next plan would act on as undeclared, so it is never written. Nothing is written for it.";
  const LOST = { address: "tls_private_key.k", type: "tls_private_key", provider: "hashicorp/tls", consumers: [] };
  const dryDoc = (entries: unknown[], plan: Record<string, unknown>) => ({ live_import_ids: "v1", estate: "acme-small", approve: false, bar_holds: false, bar_reason: "with every pair that would be written marked, the root's plan has 1 to create (tls_private_key.k).", wrote: false, counts: { pairs: 2, refused: entries.length - 1, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }, ...entries], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [], ...plan }, imports: null });
  const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--answer", "old-backend=off"];
  const setup = (o: Parameters<typeof harness>[0]) => {
    const h = harness(o);
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    h.engine.bucketOk = true;
    return { h, env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin } };
  };
  const toDry = async (h: ReturnType<typeof harness>, env: Record<string, string>) => {
    let r = await h.run(MOVE, { env });
    let err = r.err;
    for (let i = 0; i < 6 && !/--answer '?(dry|add|lost)\.|not ready yet/.test(r.out) && /^(Then run:|Answer them all|Once each line)/m.test(r.out); i++) {
      r = await h.run([...MOVE, ...pasted(r.out)], { env });
      err += r.err;
    }
    return { ...r, err };
  };
  const GONE = '# Set aside by the cold-start guide until after the import: aws_sqs_queue.gone\n# resource "aws_sqs_queue" "gone" {\n#   name = "gone"\n# }\n';

  it("takes a pair line out of the pairs an engine run is handed once its block is out of the code, says so, and puts it back with the block", async () => {
    const { h, env } = setup({ rootOnly: true, report: { small: () => ({ pairs: [{ address: "aws_vpc.main", id: "vpc-1" }, { address: "aws_sqs_queue.gone", id: "q-1" }] }) } });
    writeFileSync(join(h.dir, "q.tf"), GONE);
    const r = await toDry(h, env);
    const pairs = () => readFileSync(join(h.dir, "pairs.jsonl"), "utf8");
    expect(pairs(), r.out + r.err).not.toContain("aws_sqs_queue.gone");
    expect(pairs()).toContain("aws_vpc.main");
    expect(r.err).toContain("pairs.jsonl no longer pairs aws_sqs_queue.gone: its block is out of the code. It goes back with it.");
    // The block back in the code: its line is back too.
    writeFileSync(join(h.dir, "q.tf"), 'resource "aws_sqs_queue" "gone" {\n  name = "gone"\n}\n');
    const b = await h.run(MOVE, { env });
    expect(pairs(), b.err).toContain("aws_sqs_queue.gone");
  });

  it("in the wizard, the pair line taken out with its block and put back with it are each a line on the terminal", async () => {
    const { h, env } = setup({ rootOnly: true, report: { small: () => ({ pairs: [{ address: "aws_vpc.main", id: "vpc-1" }, { address: "aws_sqs_queue.gone", id: "q-1" }] }) } });
    writeFileSync(join(h.dir, "q.tf"), GONE);
    const opts = { env, runLine: async () => 0, openUrl: () => undefined, copy: () => true };
    const t = autoTerm(12, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run(MOVE.filter((a) => a !== "--answer" && a !== "old-backend=off"), { ...opts, term: t as never }).catch(() => undefined);
    expect(t.screens().join("\n")).toContain("pairs.jsonl no longer pairs aws_sqs_queue.gone: its block is out of the code. It goes back with it.");
    writeFileSync(join(h.dir, "q.tf"), 'resource "aws_sqs_queue" "gone" {\n  name = "gone"\n}\n');
    const again = autoTerm(12, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run([], { ...opts, term: again as never }).catch(() => undefined);
    expect(again.screens().join("\n")).toContain("pairs.jsonl pairs aws_sqs_queue.gone again: its block is back in the code.");
  });

  it("asks a value only the lost state had beside a refused pair: the lost value's question marks leaving it out, with no reader left, and the old-value sentence never stands alone", async () => {
    const { h, env } = setup({ rootOnly: true, report: { small: () => ({ pairs: [{ address: "aws_vpc.main", id: "vpc-1" }], unpaired: [{ address: "tls_private_key.k", type: "tls_private_key", status: "not_listed", reason: "tls_private_key.k is a value terraform generated; no listing holds it." }] }) }, dry: () => dryDoc([{ address: "aws_sqs_queue.gone", status: "REFUSED", reason: STALE, ownership: "none" }], { creates: ["tls_private_key.k"], generated: [LOST] }) });
    // Its one reader was left out earlier: the key's block stays, nothing reads it.
    writeFileSync(join(h.dir, "q.tf"), `resource "tls_private_key" "k" {\n  algorithm = "RSA"\n}\n\n${GONE}`);
    const r = await toDry(h, env);
    expect(r.code, r.out).toBe(EXIT.hold);
    expect(r.out).not.toContain("check again");
    const holds = (await h.json([...MOVE, "--status"], { env })).doc.holds as Hq[];
    const lost = holds.find((x) => /^lost\..*tls_private_key\.k$/.test(x.code))!;
    expect(lost, JSON.stringify(holds.map((x) => x.code))).toBeDefined();
    expect(lost.choices.map((c) => c.value), JSON.stringify(lost) + readFileSync(join(h.dir, "q.tf"), "utf8") + r.out).toEqual(["leave"]);
    expect(lost.choices[0]!.text).toMatch(/\(recommended\)$/);
    expect(lost.detail).toContain("Nothing that stays reads its computed value.");
    expect(lost.detail.join("\n")).toContain('+ # resource "tls_private_key" "k" {');
    // The refused pair of a block out of the code is out of the pairs file: no question of its own.
    expect(holds.some((x) => /aws_sqs_queue\.gone$/.test(x.code))).toBe(false);
    expect(r.out).not.toMatch(/asks for the old value/);
    // Leaving it out comments the key out.
    await h.run([...MOVE, "--answer", `${lost.code}=leave`], { env });
    expect(readFileSync(join(h.dir, "q.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: tls_private_key.k");
  });

  it("in the wizard, a dry run no question covers stops with set-aside of the folder beside check again: the folder behind it goes on", async () => {
    const { h, env } = setup({ dry: (root: string) => (root === "net" ? dryDoc([], { deletes: ["aws_vpc.old"] }) : undefined) });
    const screens: string[] = [];
    const term = autoTerm(40, (x) => (/still run terraform/.test(x) ? "1" : /not ready yet/.test(x) && /set this folder aside/.test(x) ? "s" : undefined));
    const runLine = async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("-approve")) {
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
      } else if (/ apply /.test(line)) {
        for (const n of h.engine.outputs[root] ?? ["vpc_id"]) h.engine.published.add(n);
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
      }
      return 0;
    };
    const ended = await h.run(MOVE.slice(0, -2), { env, term: term as never, runLine, openUrl: () => undefined, copy: () => true }).catch((e) => ({ out: String(e), err: "", code: -1 }));
    screens.push(...term.screens(), ended.out, ended.err);
    const stop = screens.find((x) => /net: .*not ready|not ready yet/.test(x));
    expect(stop, screens.join("\n=====\n")).toBeDefined();
    expect(stop).toContain("[s] set this folder aside");
    expect(stop).toContain("check again");
    // Set aside, the walk goes on to the other folder and ends naming net as waiting.
    expect(screens.join("\n")).toMatch(/Set aside by you, 1 waits: net\./);
  });

  it("in the wizard, a folder stuck on a stop holds back no folder that does not read it: the other folder's work comes first, untouched by the person", async () => {
    // app comes first in the order, and its dry run would destroy: a stop no question covers. net reads nothing of app.
    const { h, env } = setup({ dry: (root: string) => (root === "app" ? dryDoc([], { deletes: ["aws_vpc.old"] }) : undefined) });
    const tagged: string[] = [];
    const term = autoTerm(30, (x) => (/still run terraform/.test(x) ? "1" : /not ready yet/.test(x) ? "q" : undefined));
    const runLine = async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("-approve")) {
        tagged.push(root);
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
      } else if (/ apply /.test(line)) {
        for (const n of h.engine.outputs[root] ?? ["vpc_id"]) h.engine.published.add(n);
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
      }
      return 0;
    };
    await h.run(MOVE.slice(0, -2), { env, term: term as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const all = term.screens().join("\n=====\n");
    // net was tagged before the walk showed app's stop: no s was pressed.
    expect(tagged, all).toEqual(["net"]);
    const first = term.screens().findIndex((x) => /not ready yet/.test(x));
    const tag = term.screens().findIndex((x) => /This writes ownership tags/.test(x) && /net: ready/.test(x));
    expect(tag, all).toBeGreaterThan(-1);
    expect(first, all).toBeGreaterThan(tag);
  });
});

describe("behold cold-start: moving to a new backend on a cluster, in the wizard", () => {
  const NOIMP = 'kubernetes_config_map_v1_data takes no import: its provider answered "resource kubernetes_config_map_v1_data doesn\'t support import:" when asked to import it, so no pair can adopt it. Its block is applied as written, or set aside.';
  /** A kube folder beside net and app, walked to Done in the wizard: its namespace matched, and a ConfigMap patch whose kind takes no import. */
  const walk = async (mk?: (h: ReturnType<typeof harness>) => ColdStartCliIO["intercept"]) => {
    const h = harness({
      k8s: true,
      more: ["kube"],
      report: { kube: () => ({ pairs: [{ address: "kubernetes_namespace_v1.apps", id: "apps" }], unmatched: [{ address: "kubernetes_config_map_v1_data.info", type: "kubernetes_config_map_v1_data", reason: NOIMP, candidates: [] }] }) },
    });
    const kc = join(h.base, "kubeconfig");
    writeFileSync(kc, KUBECONFIG);
    writeFileSync(join(h.dir, "kube", "main.tf"), `terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "kube"\n    }\n  }\n}\n\nprovider "kubernetes" {\n  config_context = "kind-kind-qfl"\n}\n\nresource "kubernetes_namespace_v1" "apps" {\n  metadata {\n    name = "apps"\n  }\n}\n\nresource "kubernetes_config_map_v1_data" "info" {\n  metadata {\n    name      = "cluster-info"\n    namespace = "kube-public"\n  }\n  data = {\n    team = "apps"\n  }\n}\n`);
    h.engine.bucketOk = true;
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin, KUBE_CONFIG_PATH: kc };
    const runLine = async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("-approve")) {
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
      } else if (/ apply /.test(line)) {
        for (const n of h.engine.outputs[root] ?? ["vpc_id"]) h.engine.published.add(n);
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
      }
      return 0;
    };
    const t = autoTerm(60, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    const intercept = mk ? mk(h) : undefined;
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"], { env, term: t as never, runLine, openUrl: () => undefined, copy: () => true, ...(intercept ? { intercept } : {}) }).catch(() => undefined);
    return { h, screens: t.screens(), env };
  };

  it("leaves a kind that takes no import out on the marked course and says what its apply does, on the Match screen, on the leave-out edit and in Done's left-out list, never that the plan would create it", async () => {
    const WORDS = "Its block has no import: an apply of it writes the values in the code onto the existing object.";
    const { h, screens } = await walk();
    const all = screens.join("\n=====\n");
    const flat = (x: string) => x.replace(/\s+/g, " ");
    const match = screens.find((x) => /kubernetes_config_map_v1_data\.info/.test(x) && /Leave it out: it stays out of the state \(recommended\)/.test(x)) ?? "";
    expect(flat(match), all).toContain(WORDS);
    const edit = screens.find((x) => /left kubernetes_config_map_v1_data\.info out at Match/.test(x)) ?? "";
    expect(flat(edit), all).toContain("so the plan does not apply it");
    expect(flat(edit)).toContain(WORDS);
    expect(readFileSync(join(h.dir, "kube", "main.tf"), "utf8")).toMatch(/^# *resource "kubernetes_config_map_v1_data" "info"/m);
    const done = screens.findIndex((x) => /● Done/.test(x) && /Left out: kube kubernetes_config_map_v1_data\.info \(set aside in kube\/main\.tf\)\./.test(x));
    expect(done, all).toBeGreaterThan(-1);
    // Why, as its question said it, then what an apply of its block does.
    expect(flat(screens[done]!)).toContain("kube kubernetes_config_map_v1_data.info: kubernetes_config_map_v1_data.info matches nothing listed.");
    expect(flat(screens[done]!)).toContain(WORDS);
    expect(all).not.toMatch(/would (make|create) kubernetes_config_map_v1_data|plan does not make kubernetes_config_map_v1_data/);
  });
  it("a later run on a recovered estate: an update's [?] text names no old state file", async () => {
    const { h, env } = await walk();
    // An edit after Done: kube's plan updates a resource, and the engine rates it a writing update.
    h.engine.plan = "inplace";
    h.engine.planIn = "kube";
    h.engine.classify = "writing";
    writeFileSync(join(h.dir, "kube", "main.tf"), `${readFileSync(join(h.dir, "kube", "main.tf"), "utf8")}# edited\n`);
    let asked = 0;
    const t = autoTerm(40, (x) => (/terraform apply changes aws_vpc\.main/.test(x) && asked++ === 0 ? "?" : /terraform apply changes|still run terraform/.test(x) ? "q" : undefined));
    await h.run([], { env, term: t as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const all = t.screens().join("\n=====\n");
    expect(asked, all).toBeGreaterThan(0);
    expect(all).not.toContain("I have an old state file");
  });
  it("Done counts the tag write's own objects and their controllers' copies as this recovery's, lists only someone else's change, and reads the address from a cluster object's annotation", async () => {
    const k = (path: string) => `kubernetes/kind-qfl/${path}`;
    const ADDR = "attrs.metadata.annotations.choudoufu.intentius.io/tofu-address";
    const stamped = (key: string, estate: string) => ({ key, properties: [{ path: "attrs.metadata.labels.tofu-estate", after: estate }, { path: ADDR, after: "aws_vpc.main" }] });
    const SVC = k("apps/v1%2FService/apps/web");
    const DEP = k("apps/apps%2Fv1%2FDeployment/apps/web");
    const NET = k("cluster/v1%2FNamespace/net");
    const RS = k("apps/apps%2Fv1%2FReplicaSet/apps/web-5d8f");
    const EP = k("apps/v1%2FEndpoints/apps/web");
    const CM = k("apps/v1%2FConfigMap/apps/hand-edited");
    // Each folder's estate as its estate file names it, read when the diff is asked for.
    let est: (root: string) => string = (r) => r;
    const diff = () => ({
      diff: {
        unchanged: false,
        nodes: {
          added: [],
          removed: [],
          changed: [
            // The tag write's own: each gained the estate label and the address annotation.
            stamped(SVC, est("kube")),
            stamped(DEP, est("app")),
            stamped(NET, est("net")),
            // Its controller copied the Deployment's annotation onto the ReplicaSet it owns.
            { key: RS, properties: [{ path: ADDR, after: "aws_vpc.main" }] },
            // The endpoints controller copied the Service's label and rewrote the object, dropping its trigger time and moving its version.
            { key: EP, properties: [{ path: "attrs.metadata.labels.tofu-estate", after: est("kube") }, { path: "attrs.metadata.annotations.endpoints.kubernetes.io/last-change-trigger-time", before: "2026-01-01T00:00:00Z" }, { path: "attrs.metadata.resourceVersion", before: "817", after: "2281" }] },
            // Someone else's.
            { key: CM, properties: [{ path: "attrs.data.team", before: "a", after: "b" }] },
          ],
          notObserved: [],
        },
      },
      tagChanges: [
        ...[[SVC, est("kube")], [DEP, est("app")], [NET, est("net")], [EP, est("kube")]].map(([key, v]) => ({ key, added: [{ tag: "tofu-estate", after: v }], removed: [], changed: [] })),
      ],
      owners: { [RS]: [DEP] },
    });
    let intercept: ColdStartCliIO["intercept"] = () => undefined;
    const { h, screens } = await walk((hh) => {
      const base = hh.io().intercept!;
      est = (r) => /estate = "([^"]+)"/.exec(existsSync(join(hh.dir, r, "estate.chdf.hcl")) ? readFileSync(join(hh.dir, r, "estate.chdf.hcl"), "utf8") : "")?.[1] ?? r;
      // Once every folder is tagged, the cluster's two listings differ; the account's are the same.
      intercept = (path, init) => (path.split("?")[0] !== "/api/graphdb/index-diff" ? base(path, init) :  (/scope=cloud\/kubernetes\//.test(decodeURIComponent(path)) || !path.includes("scope=")) && hh.engine.stamped.size === 3 ? Response.json(diff()) : Response.json({ diff: { unchanged: true, nodes: { added: [], removed: [], changed: [], notObserved: [] } }, tagChanges: [] }));
      return intercept;
    });
    const all = screens.join("\n=====\n");
    const done = screens.filter((x) => /● Done/.test(x)).at(-1) ?? "";
    const flat = done.replace(/\s+/g, " ");
    expect(flat, all).toMatch(/1 change in the \w+ was not made by this recovery\./);
    expect(flat).not.toMatch(/\d+ changes in the \w+ were not made/);
    // Every object the tag write stamped is read with its address, from the annotation where the cluster keeps it.
    expect(flat).toContain("The second listing shows the tags on 3 of them.");
    expect(flat).not.toContain("It shows none on the other");
    // The rendered report: the copies said as this recovery's, the one change someone else made listed.
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => ((await intercept!(p)) ?? (await app.request(`http://127.0.0.1${p}`))).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "stateless" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
    expect(page).toContain("2 more carry the marker by their controller: their owners were stamped, and they changed in nothing else.");
    expect(page).toMatch(/Not made by this recovery: 1 /);
    expect(page).toContain("hand-edited");
    expect(page).not.toMatch(/Not made by this recovery:[^]*web-5d8f/);
  });
});

describe("behold cold-start: a cluster-only estate says every place in the cluster's own nouns", () => {
  it("Done, --status and every report page name no cloud, account, subscription or project", async () => {
    const k8sMain = (root: string) => `terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "${root}"\n    }\n  }\n}\n\nprovider "kubernetes" {\n  config_context = "kind-kind-qfl"\n}\n\nresource "kubernetes_namespace_v1" "${root}" {\n  metadata {\n    name = "${root}"\n  }\n}\n`;
    const STOCK = { live_import_ids: "v1", approve: false, bar_holds: true, bar_reason: "", wrote: false, plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null };
    const h = harness({
      k8s: true,
      more: ["kube"],
      // app's generated value is listed nowhere: the engine carries it by a record.
      report: Object.fromEntries(["net", "app", "kube"].map((r) => [r, () => ({ pairs: [{ address: `kubernetes_namespace_v1.${r}`, id: r }], ...(r === "app" ? { unpaired: [{ address: "random_password.app", type: "random_password", status: "not_listed", reason: "random_password.app is a value terraform generated; no listing holds it." }] } : {}) })])),
      dry: (root) => ({ ...STOCK, estate: `acme-${root}`, counts: { pairs: 1, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: root === "app" ? 1 : 0, would_record: root === "app" ? 1 : 0, not_written: 0 }, entries: [{ address: `kubernetes_namespace_v1.${root}`, status: "VERIFIED", carrier: "tags", ownership: "label" }, ...(root === "app" ? [{ address: "random_password.app", status: "UNTAGGABLE", carrier: "record", ownership: "record", from: 'read:kubernetes_secret_v1.app.data["key"]' }] : [])] }),
    });
    for (const r of ["net", "app", "kube"]) writeFileSync(join(h.dir, r, "main.tf"), k8sMain(r));
    writeFileSync(join(h.dir, "app", "key.tf"), 'resource "random_password" "app" {\n  length = 16\n}\n');
    const kc = join(h.base, "kubeconfig");
    writeFileSync(kc, KUBECONFIG);
    h.engine.bucketOk = true;
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin, KUBE_CONFIG_PATH: kc };
    const runLine = async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("-approve")) {
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
      } else if (/ apply /.test(line)) {
        for (const n of h.engine.outputs[root] ?? []) h.engine.published.add(n);
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
      }
      return 0;
    };
    const t = autoTerm(80, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run(["--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"], { env, term: t as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    const done = screens.filter((x) => /[●◉] Done/.test(x) && /Recovered\./.test(x)).at(-1) ?? "";
    expect(done, all).toBeTruthy();
    const st = await h.run(["--status"], { env });
    const io = h.io({ env });
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "stateless" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
    // A noun of place names where resources live; a product or flag name is no place.
    const allowed = /Google Cloud|Cloud Storage|--account|--project|--subscription|cloud \{|cloud block|cloud\/|terraform_remote_state/g;
    const places = (text: string) => (text.replace(allowed, "").match(/.{0,50}\b(cloud|account|subscription|project)s?\b.{0,30}/gi) ?? []);
    expect(places(done.replace(/\s+/g, " "))).toEqual([]);
    expect(places(st.out.replace(/\s+/g, " "))).toEqual([]);
    expect(places(page)).toEqual([]);
    // Every deployment gets its own line on Done and --status, with nothing left out too; the value carried by a record is said so.
    for (const text of [done.replace(/\s+/g, " "), st.out.replace(/\s+/g, " ")]) {
      expect(text).toMatch(/\bnet: 1 recovered\./);
      expect(text).toMatch(/\bkube: 1 recovered\./);
      expect(text).toMatch(/\bapp: 2 recovered, 1 of them by record\./);
    }
    // The report's generated value: recovered by record, read back from its holder; no state in this ending.
    expect(page).toContain('Recovered by record, read back from kubernetes_secret_v1.app.data["key"].');
    expect(page).not.toMatch(/It is not in the state yet/);
  });
});

describe("behold cold-start: a finished recovery read back by --status in a later process", () => {
  it("after Done wrote each folder's answered values, --status and --status --json say recovered with Done's exit code and counts", async () => {
    const h = harness({ needs: { app: [{ name: "project" }], net: [{ name: "project" }] } });
    for (const d of ["app", "net"]) writeFileSync(join(h.dir, d, "main.tf"), `${readFileSync(join(h.dir, d, "main.tf"), "utf8")}variable "project" {\n  type = string\n}\n`);
    const outs = await walkToEnd(h, [...FIRST, "--var", "project=example-project"]);
    // Done's offer wrote each folder's variables file after its last plan.
    for (const d of ["app", "net"]) expect(readFileSync(join(h.dir, d, "terraform.tfvars"), "utf8")).toContain('project = "example-project"');
    expect(outs.at(-1)).toContain("Recovered");
    forgetPlanAnswers();
    const t = await h.run(["--status"]);
    const j = await h.json(["--status"]);
    expect(j.doc.status, t.out).toBe("recovered");
    expect(j.doc.exit).toBe(EXIT.recovered);
    expect(j.code).toBe(EXIT.recovered);
    expect(t.code, t.out).toBe(EXIT.recovered);
    expect(t.out).not.toContain("Next:");
    // The same counts as Done.
    const count = outs.at(-1)!.split("\n").find((l) => /\d+ of \d+ resources? in (the )?state/.test(l))!;
    expect(count, outs.at(-1)).toBeTruthy();
    expect(t.out).toContain(count);
    expect(j.doc.next.kind).toBe("done");
    // Until the person changes the code: then it is a plan to run again.
    writeFileSync(join(h.dir, "net", "main.tf"), `${readFileSync(join(h.dir, "net", "main.tf"), "utf8")}# edited\n`);
    const e = await h.json(["--status"]);
    expect(e.doc.status).toBe("pending");
  });
});

describe("behold cold-start: an edit inside a local module a folder calls", () => {
  it("a finished recovery stands until a file of a module the folder calls, transitively, changes; then the folder is planned again", async () => {
    const h = harness();
    // net calls ../modules/svc, which calls ./inner: both local, the second from the first's folder.
    mkdirSync(join(h.dir, "modules", "svc", "inner"), { recursive: true });
    writeFileSync(join(h.dir, "modules", "svc", "main.tf"), 'variable "wait" {\n  default = true\n}\nmodule "inner" {\n  source = "./inner"\n}\n');
    writeFileSync(join(h.dir, "modules", "svc", "inner", "main.tf"), 'variable "n" {\n  default = 1\n}\n');
    writeFileSync(join(h.dir, "net", "svc.tf"), 'module "svc" {\n  source = "../modules/svc"\n}\n');
    const outs = await walkToEnd(h);
    expect(outs.at(-1)).toContain("Recovered");
    forgetPlanAnswers();
    expect((await h.json(["--status"])).doc.status).toBe("recovered");
    // An edit two modules down, none in net's own files.
    writeFileSync(join(h.dir, "modules", "svc", "inner", "main.tf"), 'variable "n" {\n  default = 2\n}\n');
    expect((await h.json(["--status"])).doc.status).toBe("pending");
    const before = h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/net")).length;
    await h.run([]);
    expect(h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/net")).length).toBeGreaterThan(before);
  });
});

describe("behold cold-start: a finished recovery read back by --status, from the wizard", () => {
  it("the wizard reaches Done and writes the answered values; --status in a later process says recovered with Done's exit code and counts", async () => {
    const h = harness({ needs: { app: [{ name: "project" }], net: [{ name: "project" }] } });
    for (const d of ["app", "net"]) writeFileSync(join(h.dir, d, "main.tf"), `${readFileSync(join(h.dir, d, "main.tf"), "utf8")}variable "project" {\n  type = string\n}\n`);
    const t = autoTerm(80);
    const code = await h.run([...FIRST, "--var", "project=example-project"], { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    const done = screens.filter((x) => /● Done/.test(x) && /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(code.code, screens.slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    for (const d of ["app", "net"]) expect(readFileSync(join(h.dir, d, "terraform.tfvars"), "utf8")).toContain('project = "example-project"');
    forgetPlanAnswers();
    const s = await h.run(["--status"]);
    const j = await h.json(["--status"]);
    expect(j.doc.status, s.out).toBe("recovered");
    expect(j.doc.exit).toBe(EXIT.recovered);
    expect(s.code).toBe(EXIT.recovered);
    const count = done.split("\n").find((l) => /\d+ of \d+ resources? in (the )?state/.test(l))!;
    expect(count, done).toBeTruthy();
    expect(s.out).toContain(count.trim());
  });

  it("a second wizard start with nothing changed opens on Done: no terraform, no engine run, no listing, and q there exits 0", async () => {
    const h = harness({ needs: { app: [{ name: "project" }], net: [{ name: "project" }] } });
    for (const d of ["app", "net"]) writeFileSync(join(h.dir, d, "main.tf"), `${readFileSync(join(h.dir, d, "main.tf"), "utf8")}variable "project" {\n  type = string\n}\n`);
    const first = await h.run([...FIRST, "--var", "project=example-project"], { term: autoTerm(80) as never, ...applyRunner(h) });
    expect(first.code).toBe(EXIT.recovered);
    // A later process: the answers its plans were handed are gone, and the variables files Done wrote hold them.
    forgetPlanAnswers();
    const before = h.calls.length;
    const t = autoTerm(5, () => "q");
    const second = await h.run([], { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(h.calls.slice(before).map((c) => c.args.join(" ")), screens.join("\n=====\n")).toEqual([]);
    expect(second.code).toBe(EXIT.recovered);
    // Every screen of it is Done: it never goes back to Choose.
    for (const x of screens.filter((x) => x.startsWith("Cold Start"))) expect(x.split("\n")[0]).toMatch(/● Done/);
    expect(screens.join("\n")).toMatch(/resources? in (the )?state/);
    // Enter finishes the same way.
    const again = await h.run([], { term: autoTerm(5) as never, ...applyRunner(h) });
    expect(again.code).toBe(EXIT.recovered);
    expect(h.calls.length).toBe(before);
    // An edit to the code: planned again.
    writeFileSync(join(h.dir, "net", "main.tf"), `${readFileSync(join(h.dir, "net", "main.tf"), "utf8")}# edited\n`);
    await h.run([], { term: autoTerm(80) as never, ...applyRunner(h) });
    expect(h.calls.slice(before).some((c) => c.args[0] === "plan" && c.cwd.endsWith("/net"))).toBe(true);
  });
});

describe("behold cold-start: a question whose diff is taller than the terminal", () => {
  it("in the wizard, 40 rows: the diff is cut to the rows left with a more line, the question, its choices and the keys are the last lines, and d pages the rest", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.big"] } });
    const attrs = Array.from({ length: 70 }, (_, i) => `  tag_${i} = "v${i}"`).join("\n");
    writeFileSync(join(h.dir, "app", "q.tf"), `resource "aws_sqs_queue" "big" {\n${attrs}\n}\n`);
    let pressedD = 0;
    const base = autoTerm(120, (screen) => (/The plan would make aws_sqs_queue\.big/.test(screen) && pressedD < 3 ? (pressedD++, "d") : undefined));
    const t = Object.assign(base, { rows: 40 });
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const asked = t.screens().filter((x) => x.includes("The plan would make aws_sqs_queue.big") && !/● Done/.test(x.split("\n")[0]!));
    expect(asked.length, t.screens().slice(-2).join("\n=====\n")).toBeGreaterThanOrEqual(4);
    for (const x of asked) {
      // The screen as drawn: up to its keys line (progress lines after it belong to the next run).
      const all = x.split("\n");
      const lines = all.slice(0, all.findIndex((l) => /\[q\] stop$/.test(l)) + 1);
      expect(lines.length, x).toBeGreaterThan(1);
      expect(lines.length, x).toBeLessThanOrEqual(40);
      // The question and its choices are just above the keys line, after the diff.
      expect(lines.slice(-8).join("\n"), x).toContain("The plan would make aws_sqs_queue.big.");
      expect(x.indexOf("The plan would make aws_sqs_queue.big"), x).toBeGreaterThan(x.indexOf("tag_"));
      expect(x).toContain("[d] page the diff");
    }
    expect(asked[0]).toMatch(/… \d+ more lines; d shows the whole diff/);
    // d shows the next lines, then the first page again.
    expect(asked[1]).toMatch(/Lines \d+ to \d+ of \d+/);
    expect(asked.some((x) => x.includes("tag_69"))).toBe(true);
    expect(r.code, t.screens().slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
  });

  it("a screen that fits keeps its order, question first, and no more line", async () => {
    const t = scriptedTerm(["enter"], { rows: 40 });
    await menu(t, { steps: [{ label: "Open", done: false }], folders: { done: 0, total: 1 } }, { question: "Write this edit?", body: ["+ a", "- b"], keys: [{ key: "enter", label: "yes", value: "yes" }] });
    const out = t.out.join("");
    expect(out.indexOf("Write this edit?")).toBeLessThan(out.indexOf("+ a"));
    expect(out).not.toContain("more lines");
  });
});

describe("behold cold-start: two runs end the same way only when their outcomes are the same", () => {
  it("in the wizard: a generated secret's course, then three adds left out one by one, each plan succeeding with fewer adds, never stop as a run that ended the same way twice", async () => {
    const adds = ["aws_sqs_queue.a", "aws_sqs_queue.b", "aws_sqs_queue.c"];
    const h = harness({ planAdds: { app: adds }, secret: "s3cret-value" });
    writeFileSync(join(h.dir, "app", "q.tf"), adds.map((a) => `resource "aws_sqs_queue" "${a.split(".")[1]}" {\n  name = "${a.split(".")[1]}"\n}\n`).join("\n"));
    const t = autoTerm(120);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(screens.join("\n"), screens.slice(-2).join("\n=====\n")).not.toMatch(/ran twice|ended the same way/);
    // Each leave-out was planned: three plans of app with adds before the apply, the last with none.
    const plans = h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app") && !c.args.some((x) => x.startsWith("-generate-config-out="))).length;
    expect(plans).toBeGreaterThanOrEqual(4);
    expect(r.code, screens.slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    // Done gives each left-out block its reason and its put-back line, as the report does.
    const done = screens.filter((x) => /● Done/.test(x)).at(-1)!.replace(/\s+/g, " ");
    for (const a of adds) {
      expect(done, done).toContain(`app ${a}: The plan would make ${a}.`);
      expect(done).toContain(`--answer put-back.app.${a}=write`);
    }
  });

  it("compares outcomes: a failure by its exit and diagnostic, a success never matching one of other files or output", () => {
    const fail = (tail: string[], exit = 1) => runOutcome({ state: "failed", exit, tail });
    expect(fail(["Refreshing...", "Error: No value for required variable x"])).toBe(fail(["Other progress", "Error: No value for required variable x"]));
    expect(fail(["Error: No value for required variable x"])).not.toBe(fail(["Error: No value for required variable y"]));
    expect(fail(["Error: a"], 1)).not.toBe(fail(["Error: a"], 2));
    // Two plans that succeeded, whatever their last lines: never the same outcome.
    const saved = "Saved the plan to: /tmp/p/plan.tfplan";
    expect(runOutcome({ state: "succeeded", exit: 0, tail: ["Plan: 1 to import, 5 to add, 0 to change, 0 to destroy.", saved] })).not.toBe(runOutcome({ state: "succeeded", exit: 0, tail: ["Plan: 1 to import, 4 to add, 0 to change, 0 to destroy.", saved] }));
    expect(runOutcome({ state: "succeeded", exit: 0, tail: [saved], runId: "1" })).not.toBe(runOutcome({ state: "succeeded", exit: 0, tail: [saved], runId: "1" }));
  });
});

describe("behold cold-start: a reader is paired only once every folder it reads is back and its read points there", () => {
  /** A read of another folder's state, as the harness's own read of net is written. */
  const readOf = (up: string) => `data "terraform_remote_state" "${up}" {\n  backend = "remote"\n\n  config = {\n    organization = "acme"\n    workspaces = {\n      name = "${up}"\n    }\n  }\n}\n\nlocals {\n  from_${up} = data.terraform_remote_state.${up}.outputs.id\n}\n`;

  it("a chain net <- data <- app and net <- obs: no pairing run of a reader before every apply it reads, across a stop, a second start and check again", async () => {
    const h = harness({ more: ["data", "obs"] });
    writeFileSync(join(h.dir, "data", "remote.tf"), readOf("net"));
    writeFileSync(join(h.dir, "app", "remote.tf"), readOf("data"));
    writeFileSync(join(h.dir, "obs", "remote.tf"), readOf("net"));
    const ups: Record<string, string[]> = { data: ["net"], app: ["data"], obs: ["net"] };
    // One timeline: every engine and terraform call, and each apply the person runs.
    const runner = {
      ...applyRunner(h),
      runLine: async (line: string, _cwd: string, _env: NodeJS.ProcessEnv, on: (l: string) => void) => {
        on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.");
        const m = /cd (\w+) && \S*terraform apply(?: -var-file=(\w+)\.tfvars)?/.exec(line)!;
        h.apply(m[1]!, m[2] ?? "");
        h.calls.push({ cmd: "APPLY", args: [m[1]!], cwd: m[1]! });
        return 0;
      },
    };
    // The first start stops at its first apply screen: the second start goes on from there.
    let stops = 1;
    const first = autoTerm(200, (screen) => (/terraform apply/.test(screen) && stops-- > 0 ? "q" : undefined));
    await h.run(FIRST, { term: first as never, ...runner });
    const t = autoTerm(300);
    const r = await h.run([], { term: t as never, ...runner });
    expect(r.code, t.screens().slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    // Then check again from the plain command: Done holds, nothing pairs.
    await h.run([]);
    const applied = new Set<string>();
    const early: string[] = [];
    const pairedAfter: Record<string, number> = {};
    for (const c of h.calls) {
      if (c.cmd === "APPLY") applied.add(c.args[0]!);
      if (!c.args.some((x) => x.startsWith("-pair-out="))) continue;
      const root = c.cwd.split("/").pop()!;
      const missing = (ups[root] ?? []).filter((u) => !applied.has(u));
      if (missing.length) early.push(`${root} paired before ${missing.join(", ")} was applied`);
      pairedAfter[root] = (pairedAfter[root] ?? 0) + 1;
    }
    expect(early).toEqual([]);
    for (const f of ["net", "data", "app", "obs"]) expect(pairedAfter[f], f).toBeGreaterThan(0);
    for (const f of ["net", "data", "app", "obs"]) expect(applied.has(f), f).toBe(true);
  });

  it("the folders table says a waiting reader waits for the folder it reads, before it is ever matched", async () => {
    const h = harness({ more: ["data", "obs"] });
    writeFileSync(join(h.dir, "data", "remote.tf"), readOf("net"));
    writeFileSync(join(h.dir, "app", "remote.tf"), readOf("data"));
    writeFileSync(join(h.dir, "obs", "remote.tf"), readOf("net"));
    await h.run(FIRST);
    const j = await h.json(["--status"]);
    const row = (u: string) => j.doc.folders.find((f: { unit: string }) => f.unit === u);
    expect(h.calls.filter((c) => c.args.some((x) => x.startsWith("-pair-out="))).map((c) => c.cwd.split("/").pop()).sort()).toEqual(["net"]);
    expect(row("data").state).toMatch(/waits for net/);
    expect(row("obs").state).toMatch(/waits for net/);
    expect(row("app").state).toMatch(/waits for data/);
  });
});

describe("behold cold-start: Done counts what followed from this recovery's own writing applies", () => {
  // Listing rows shaped as a cloud's inventory gives them: the applied resource, a service it runs on, the objects a rebuild made.
  const K = (type: string, name: string) => `aws/${ACCT}/us-east-1/${type}/${name}`;
  const row = (type: string, name: string, attrs: Record<string, unknown> = {}, tags: Record<string, string> = {}) => ({ id: K(type, name), kind: type, listedType: type, location: "us-east-1", physicalId: name, nativeId: name, attrs: { name, ...attrs }, tags });
  const doc = (stamp: string, nodes: unknown[]) => ({ index: "v1", stamp: { scopeKey: `cloud/aws/${ACCT}/d`, observedAt: stamp, digest: stamp }, coverage: ["AWS::EC2::VPC", "Example::Run::Service", "Example::Run::Revision", "Example::Registry::Image", "AWS::SQS::Queue"].map((t) => ({ listedType: t, location: "us-east-1", verdict: "listed" })), graph: { nodes, edges: [] } });
  const fn = row("AWS::EC2::VPC", "vpc-app", {}, { team: "a", env: "prod" });
  // The platform's service for it: its label names the applied resource; the code's labels copied beside it.
  const svc = row("Example::Run::Service", "vpc-app-svc", { createTime: "2026-01-01T00:00:00Z" }, { team: "a", env: "prod", "platform.example/made-for": "vpc-app" });
  const rev1Before = row("Example::Run::Revision", "vpc-app-svc-00001", { parentFullResourceName: "vpc-app-svc" }, { team: "a", "platform.example/route": "vpc-app-svc" });
  const rev1After = row("Example::Run::Revision", "vpc-app-svc-00001", { parentFullResourceName: "vpc-app-svc" }, { team: "a" });
  const rev2 = row("Example::Run::Revision", "vpc-app-svc-00002", { parentFullResourceName: "vpc-app-svc", createTime: "2026-01-01T02:00:00Z" }, { team: "a", "platform.example/made-for": "vpc-app" });
  // An image the rebuild pushed: no parent the listing names, no label, no creation time. The data cannot tie it to the apply.
  const image = row("Example::Registry::Image", "store/vpc--app@sha256:0000");
  // Someone else's queue, labelled with the code's own team label.
  const queue = row("AWS::SQS::Queue", "hand-q", {}, { team: "a" });
  const from = doc("2026-01-01T01:00:00Z", [fn, svc, rev1Before]);
  const to = doc("2026-01-01T03:00:00Z", [fn, svc, rev1After, rev2, image, queue]);

  it("reads the makers of each new or changed object off the later listing: a parent named by its full name, a label set to the maker's name, never a label both carry", () => {
    const d = diffIndexVersions(from as never, to as never);
    const m = madeByOf(d, to as never);
    expect(m[K("Example::Run::Revision", "vpc-app-svc-00002")]).toEqual(expect.arrayContaining([K("Example::Run::Service", "vpc-app-svc"), K("AWS::EC2::VPC", "vpc-app")]));
    expect(m[K("Example::Run::Revision", "vpc-app-svc-00001")]).toEqual([K("Example::Run::Service", "vpc-app-svc")]);
    expect(m[K("Example::Run::Service", "vpc-app-svc")]).toEqual([K("AWS::EC2::VPC", "vpc-app")]);
    expect(m[K("Example::Registry::Image", "store/vpc--app@sha256:0000")]).toBeUndefined();
    expect(m[K("AWS::SQS::Queue", "hand-q")]).toBeUndefined();
  });

  it("in the wizard: an accepted writing update's new revision and the old one it moved a label off are this recovery's, said as followed; the rest stays someone else's", async () => {
    const d = diffIndexVersions(from as never, to as never);
    const answer = { diff: d, tagChanges: [{ key: rev1After.id, kind: rev1After.kind, listedType: rev1After.listedType, location: "us-east-1", added: [], removed: [{ tag: "platform.example/route", before: "vpc-app-svc" }], changed: [] }], owners: {}, madeBy: madeByOf(d, to as never) };
    const h = harness({ classify: "writing" });
    const base = h.io().intercept!;
    const intercept: ColdStartCliIO["intercept"] = (path, init) => (path.split("?")[0] === "/api/graphdb/index-diff" ? Response.json(answer) : base(path, init));
    const numberOf = (x: string, re: RegExp) => /(\d+)\s+(.*)/.exec(x.split("\n").find((l) => re.test(l)) ?? "")?.[1];
    const t = autoTerm(80, (x) => (/terraform apply changes aws_vpc\.main/.test(x) ? numberOf(x, /^\W*\d+\s+accept/i) : undefined));
    const r = await h.run(FIRST, { term: t as never, intercept, ...applyRunner(h) });
    const screens = t.screens();
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    expect(done).toContain("Changed in place: aws_vpc.main (tags)");
    const flat = done.replace(/\s+/g, " ");
    expect(flat).toContain("2 more followed from this recovery's applies.");
    expect(flat).not.toMatch(/someone else[^.]*vpc-app-svc-0000/);
    // The image and the queue: the listing gives nothing that ties them to the apply.
    expect(flat).toContain("2 changes in the account were not made by this recovery.");
    expect(flat).toMatch(/someone else created 2 resources: [^.]*hand-q/);
  });
});

describe("behold cold-start: the report's resource list shows the id state holds", () => {
  it("a resource in state shows its state id where the listing spells it otherwise", async () => {
    const h = harness();
    await walkToEnd(h);
    const SPELLED = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.Web/serverfarms/example-plan";
    writeFileSync(join(h.dir, "net", "terraform.tfstate"), JSON.stringify({ version: 4, serial: 2, lineage: "l", resources: [{ mode: "managed", type: "aws_vpc", name: "main", instances: [{ attributes: { id: SPELLED } }] }] }));
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    const list = /<h2>Resource list<\/h2>[\s\S]*?<\/table>/.exec(html)![0];
    expect(list).toContain(`class="id">${SPELLED}</td>`);
    expect(list).not.toContain('class="id">vpc-net</td>');
    expect(list).toContain('class="id">vpc-app</td>');
  });
});

describe("behold cold-start: the report's not-managed list compares every id an object goes by", () => {
  it("an object the state holds under its name, where the listing names it by number, is managed; one held nowhere is listed", async () => {
    const h = harness();
    await walkToEnd(h);
    // net's state holds its resource by name, with its numeric id beside it, as a provider's read leaves it.
    writeFileSync(join(h.dir, "net", "terraform.tfstate"), JSON.stringify({ version: 4, serial: 2, lineage: "l", resources: [{ mode: "managed", type: "aws_vpc", name: "main", instances: [{ attributes: { id: "projects/example-project/zones/qfl-prod-net", name: "qfl-prod-net", zone_id: 4864000000000000 } }] }] }));
    const f = coldStartReportFor(h.dir, h.cache, join(h.dir, "net", "pairs.jsonl"))!;
    const report = JSON.parse(readFileSync(f, "utf8"));
    // Matched by its name: the stem the report's list goes by.
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), `${JSON.stringify({ address: "aws_vpc.main", id: "projects/example-project/zones/qfl-prod-net", from: "config" })}\n`);
    report.paired = [{ address: "aws_vpc.main", type: "aws_vpc", id: "projects/example-project/zones/qfl-prod-net", native_id: "" }];
    report.unclaimed = [
      // The listing's row for the same object: its numeric id, and its name.
      { node: `aws/${ACCT}/us-east-1/listed/4864000000000000`, type: "aws_vpc", id: "projects/example-project/zones/4864000000000000", native_id: "//example/projects/example-project/zones/4864000000000000", name: "qfl-prod-net", tags: {} },
      // Another listing row naming it only by its numeric id.
      { node: `aws/${ACCT}/us-east-1/listed/z2`, type: "aws_vpc", id: "4864000000000000", name: "", tags: {} },
      // One no state holds under any id.
      { node: `aws/${ACCT}/us-east-1/listed/qfl-prod-extra`, type: "aws_vpc", id: "qfl-prod-extra", name: "qfl-prod-extra", tags: {} },
    ];
    writeFileSync(f, JSON.stringify(report));
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const facts = (await get("/api/cold-start/facts")) as { unmanaged?: { id: string }[] };
    const ids = (facts.unmanaged ?? []).map((x) => x.id);
    expect(ids).not.toContain("//example/projects/example-project/zones/4864000000000000");
    expect(ids).not.toContain("4864000000000000");
    expect(ids).toEqual(["qfl-prod-extra"]);
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: facts as never, ending: "state" }, "2026-01-02T00:00:00Z");
    expect(html).not.toContain("4864000000000000");
    expect(html).toContain("qfl-prod-extra");
  });
});

describe("behold cold-start: the engine's words on lines of their own, on Done and in the report", () => {
  const WHY = 'There is no identity knowledge for resource type "aws_vpc", so this run cannot read or verify it. See its limitations.';
  it("in the wizard, Done quotes the engine's reason on a line of its own; the report page puts it in an element of its own", async () => {
    const h = harness({ noMarker: WHY });
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(r.code, screens.slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    const lines = done.split("\n");
    // The quote's first line starts the line: no sentence of behold's before it.
    const at = lines.findIndex((l) => l.trim().startsWith('"There is no identity knowledge'));
    expect(at, done).toBeGreaterThan(0);
    expect(lines[at - 1]!.trim()).toMatch(/^aws_vpc\.main(, aws_vpc\.main)?:$/);
    expect(done).not.toMatch(/\S[^"\n]*: "There is no identity/);
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    expect(html).toMatch(/<span class="note quote"[^>]*>&quot;There is no identity knowledge/);
    expect(html).not.toMatch(/with no marker:[^<]*There is no identity/);
  });
});

describe("behold cold-start: a left-out resource's reason, as its question gave it", () => {
  const WHY = 'Importing it plans its replacement on project: its importer stores the project as "projects/<project id>", and the configuration states the project ID. Pair it by hand to take it over.';
  it("in the wizard: Done and the report give the Match question's reason, and never say listed nowhere when the listing's coverage of the kind is unknown", async () => {
    const h = harness({ report: { app: () => ({ unmatched: [{ address: "aws_s3_bucket_policy.default", type: "aws_s3_bucket_policy", reason: WHY, candidates: [] }] }) } });
    writeFileSync(join(h.dir, "app", "policy.tf"), 'resource "aws_s3_bucket_policy" "default" {\n  bucket = "b"\n}\n');
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(r.code, screens.slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    expect(done).toContain("Left out of the state: app aws_s3_bucket_policy.default");
    expect(done).not.toContain("listed nowhere");
    expect(done).not.toMatch(/out of the state only/);
    const flat = done.replace(/\s+/g, " ");
    expect(flat).toContain("Why each was left out, as its question said it: app aws_s3_bucket_policy.default: aws_s3_bucket_policy.default matches nothing listed.");
    // The engine's words on a line of their own.
    expect(done.split("\n").some((l) => l.trim().startsWith('"Importing it plans its replacement'))).toBe(true);
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    expect(page).toContain("aws_s3_bucket_policy.default matches nothing listed.<br>\"Importing it plans its replacement");
    expect(page).not.toContain("outside this guide");
  });
});

describe("behold cold-start: a kind the listing does not hold, left out at its own screen", () => {
  it("in the wizard: the reason Done and the report keep is the screen's, which marked leaving it out and asks for no import id", async () => {
    const h = harness({ report: { app: () => ({ unpaired: [{ address: "aws_iam_policy.p", type: "aws_iam_policy", status: "not_listed" }] }) } });
    writeFileSync(join(h.dir, "app", "policy.tf"), 'resource "aws_iam_policy" "p" {\n  name = "p"\n}\n');
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    const ask = screens.find((x) => /aws_iam_policy\.p.*the listing does not hold this kind/.test(x.replace(/\s+/g, " "))) ?? "";
    expect(ask, screens.slice(-2).join("\n=====\n")).toMatch(/Leave it out.*\(recommended\)/);
    expect(r.code, screens.slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
    expect(page).toContain("aws_iam_policy.p: the listing does not hold this kind of resource, so behold cannot find it there.");
    expect(page).not.toContain("Give its import id");
  });
});

describe("behold cold-start: a hand match among candidates of one name, in the wizard", () => {
  it("shows each candidate's engine id beside its name, and the console of the estate's own family", async () => {
    const cands = [1, 2, 3, 4].map((i) => ({ node: `aws/${ACCT}/us-east-1/AWS::CloudWatch::Alarm/a-${i}`, listed_type: "AWS::CloudWatch::Alarm", listedType: "AWS::CloudWatch::Alarm", native_id: `example-alarm-${i}`, id: `example-alarm-${i}`, name: "example rejected ssh", tags: {}, owner: "", type: "aws_cloudwatch_metric_alarm", line: JSON.stringify({ address: "aws_cloudwatch_metric_alarm.r", id: `example-alarm-${i}`, from: "hand" }) }));
    const h = harness({ report: { app: () => ({ ambiguous: [{ address: "aws_cloudwatch_metric_alarm.r", type: "aws_cloudwatch_metric_alarm", reason: "4 listed objects match its alarm_name.", candidates: cands }] }) } });
    writeFileSync(join(h.dir, "app", "alert.tf"), 'resource "aws_cloudwatch_metric_alarm" "r" {\n  alarm_name = "example rejected ssh"\n}\n');
    const t = autoTerm(30, (x) => (/could be any of 4/.test(x) ? "q" : undefined));
    await h.run(FIRST, { term: t as never, ...applyRunner(h) }).catch(() => undefined);
    const screen = t.screens().find((x) => /could be any of 4/.test(x)) ?? "";
    expect(screen, t.screens().slice(-2).join("\n=====\n")).toBeTruthy();
    for (const i of [1, 2, 3, 4]) expect(screen).toContain(`example rejected ssh, id example-alarm-${i}`);
    expect(screen.replace(/\s+/g, " ")).toContain("The AWS console shows more about each one.");
    for (const other of ["Google", "Azure", "Kubernetes", "Cloudflare"]) expect(screen).not.toContain(other);
  });
});

describe("behold cold-start: a secret answered for one folder stays in that folder's runs", () => {
  it("in the wizard: no run of another folder carries the variable, the engine's, terraform's or the apply's; the folder that declares it gets it", async () => {
    const SECRET = "planted-secret-0000";
    const h = harness({ needs: { app: [{ name: "partner_api_token", secret: true }] } });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "partner_api_token" {\n  type      = string\n  sensitive = true\n}\n');
    const applies: { line: string; env: NodeJS.ProcessEnv }[] = [];
    const t = autoTerm(80);
    const r = await h.run([...FIRST, "--var", `partner_api_token=${SECRET}`], { term: t as never, ...applyRunner(h, applies) });
    expect(r.code, t.screens().slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    const netRuns = h.runEnvs.filter((x) => x.cwd.endsWith("/net") || x.args.some((a) => a.startsWith("-chdir=") && a.endsWith("/net")));
    expect(netRuns.length).toBeGreaterThan(0);
    for (const x of netRuns) expect(Object.keys(x.env), x.args.join(" ")).not.toContain("TF_VAR_partner_api_token");
    for (const x of h.runEnvs) if (!x.cwd.endsWith("/app")) expect(Object.values(x.env)).not.toContain(SECRET);
    // The apply the wizard ran for net: nothing of app's.
    const netApply = applies.filter((x) => /cd net\b/.test(x.line));
    expect(netApply.length).toBe(1);
    expect(Object.keys(netApply[0]!.env)).not.toContain("TF_VAR_partner_api_token");
    // app's own runs get it.
    expect(h.runEnvs.some((x) => x.cwd.endsWith("/app") && x.env.TF_VAR_partner_api_token === SECRET)).toBe(true);
  });
});

describe("behold cold-start: plan-it-yourself lines for a folder with a secret variable", () => {
  it("in the wizard: before app's plan line, Done says which variable to set and the live resource its value is in, never the value; net's lines say nothing of it", async () => {
    const SECRET = "planted-secret-0001";
    const h = harness({ needs: { app: [{ name: "partner_api_token", secret: true }] }, held: { app: { name: "partner_api_token", address: "aws_ssm_parameter.partner", value: SECRET } }, report: { app: () => ({ pairs: [{ address: "aws_ssm_parameter.partner", id: "/partner", from: "config" }] }) } });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "partner_api_token" {\n  type      = string\n  sensitive = true\n}\n\nresource "aws_ssm_parameter" "partner" {\n  name  = "/partner"\n  type  = "SecureString"\n  value = var.partner_api_token\n}\n');
    const t = autoTerm(80);
    // The report is handed the same lines for its re-check of app.
    let first: Record<string, string[]> | undefined;
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h), report: async (_p, outDir, _e, _v, checkFirst) => ((first = checkFirst), join(outDir, "cold-start.html")) });
    const screens = t.screens();
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    expect(t.out.join("")).not.toContain(SECRET);
    expect(first).toEqual({ app: ["Set TF_VAR_partner_api_token to the value in aws_ssm_parameter.partner first:", "  export TF_VAR_partner_api_token=<value>"] });
    const lines = done.split("\n").map((l) => l.trim());
    const plan = lines.findIndex((l) => /^cd app && \S*terraform plan/.test(l));
    expect(plan, done).toBeGreaterThan(0);
    const set = lines.findIndex((l) => l.startsWith("Set TF_VAR_partner_api_token to the value in aws_ssm_parameter.partner"));
    expect(set, done).toBeGreaterThan(-1);
    expect(set).toBeLessThan(plan);
    expect(lines[set + 1]).toBe("export TF_VAR_partner_api_token=<value>");
    // net's two lines come with nothing to set.
    const netInit = lines.findIndex((l) => /^cd net && \S*terraform init/.test(l));
    expect(lines[netInit - 1]).not.toMatch(/TF_VAR_/);
  });
});

describe("behold cold-start: a writing update's two courses, exactly one marked", () => {
  it("in the wizard: the classify output names a setting beyond tags, so keep is marked, Enter takes it, and the screen says what each course does", async () => {
    const h = harness({ classify: "writing", writing: { attributes: ["cidr_block"] } });
    const seen: string[] = [];
    const t = autoTerm(80, (x) => {
      if (!/terraform apply changes aws_vpc\.main/.test(x)) return undefined;
      seen.push(x);
      return "enter";
    });
    await h.run(FIRST, { term: t as never, ...applyRunner(h) }).catch(() => undefined);
    expect(seen.length, t.screens().slice(-2).join("\n=====\n")).toBe(1);
    const screen = seen[0]!;
    expect(screen).toMatch(/^›.*keep the live value \(recommended\)/im);
    expect(screen.match(/\(recommended\)/g)).toHaveLength(1);
    const flat = screen.replace(/\s+/g, " ");
    expect(flat).toContain("Whether the code's value or the live one is the wanted one is yours to say.");
    expect(flat).toContain("accept: The apply sends the code's value. The provider runs its update, so a resource built or deployed from this setting is built or deployed again.");
    expect(flat).toContain("keep: The code ignores the setting");
    // Enter took keep: its edit is in the code.
    expect(t.screens().join("\n")).toMatch(/ignore_changes/);
  });

  // The Cloudflare walk: accepting an access application's policies (references to a group the same plan imports) re-created its inline
  // policy with a new id. Only a tags-only update marks accept; this one marks keep, says what the plan writes, and keep writes nothing live.
  it("in the wizard: a setting whose code refers only to resources the plan imports has keep marked; Enter writes the ignore, and Done lists nothing of it as kept live, not in state", async () => {
    const show = (root: string, cwd: string) => {
      if (root !== "app" || existsSync(join(cwd, "terraform.tfstate"))) return undefined;
      const code = readdirSync(cwd).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(cwd, f), "utf8")).join("\n");
      if (/ignore_changes/.test(code)) return { resource_changes: [] };
      return {
        resource_changes: [
          { address: "aws_route.r", mode: "managed", type: "aws_route", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "r-app" }, before: { id: "r-app" }, after: { id: "r-app" }, after_unknown: {} } },
          { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "vpc-app" }, before: { policies: [{ id: "p-1", name: null, include: null }] }, after: { policies: [{ name: "staff", include: [{ group: { id: "r-app" } }] }] }, after_unknown: {}, before_sensitive: {}, after_sensitive: {} } },
        ],
        configuration: { root_module: { resources: [{ address: "aws_route.r", expressions: {} }, { address: "aws_vpc.main", expressions: { policies: { references: ["aws_route.r.id", "aws_route.r"] } } }] } },
      };
    };
    const h = harness({ show, report: { app: () => ({ pairs: [{ address: "aws_route.r", id: "r-app" }] }) }, classifyPlan: (text) => ({ ran: true, update: text.includes('"aws_vpc.main"') ? 1 : 0, quiet_updates: [], writing_updates: text.includes('"aws_vpc.main"') ? [{ address: "aws_vpc.main", attributes: ["policies"] }] : [] }) });
    const seen: string[] = [];
    const t = autoTerm(80, (x) => {
      if (!/terraform apply changes aws_vpc\.main/.test(x)) return undefined;
      seen.push(x);
      return "enter";
    });
    await h.run(FIRST, { term: t as never, ...applyRunner(h) }).catch(() => undefined);
    expect(seen.length, t.screens().slice(-2).join("\n=====\n")).toBe(1);
    expect(seen[0]).toMatch(/^›.*keep the live value \(recommended\)/im);
    expect(seen[0]!.match(/\(recommended\)/g)).toHaveLength(1);
    const flat = seen[0]!.replace(/\s+/g, " ");
    // The screen says the write as the plan names it, never as a difference of order or shape.
    expect(flat).toContain("terraform apply changes aws_vpc.main: policies.");
    expect(flat).not.toMatch(/order or shape|refers only to resources/);
    expect(flat).toContain("Whether the code's value or the live one is the wanted one is yours to say.");
    const code = readdirSync(join(h.dir, "app")).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(h.dir, "app", f), "utf8")).join("\n");
    expect(code).toMatch(/ignore_changes = \[policies\]/);
    const done = t.screens().filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(done).not.toContain("Kept live, not in state");
  });
});
