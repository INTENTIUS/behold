// behold cold-start, the guide in a terminal: the wizard and the values it finds.
// The harness is src/cold-start-cli-fixture.ts. Nothing here runs a tool or reads a cloud.
import { IMAGE_SERVE_HINT } from "./cold-start-open.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { beholdCacheDir, layoutKey, userCacheDir } from "./layout.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { copyLine, readStop } from "../web/cold-start-layers.js";
import { asIs, headerLine, keyRow, menu, realTerm, scriptedTerm, wrapLine } from "./cold-start-wizard.ts";
import { EXIT, changeAsk, doneLines, planOffer, engineWords, invokedAs, parseOptions, signInText, type ColdStartCliIO } from "./cold-start-cli.ts";
import { findSecrets, zipOf } from "./secret-scan.ts";
import { readColdStartFacts, heldPlanFile, unitCacheDir, coldStartReportFor, defaultGit, IMPORTS_HEADER, IMPORTS_NOTE, headerFirst } from "./cold-start-run.ts";
import { ACCT, Opts, plantedHits, harness, recovered, CUT, FIRST, OLD, shellSplit, pasted, cand, autoTerm, applyRunner } from "./cold-start-cli-fixture.ts";

describe("behold cold-start: a one-folder repository with nothing to decide", () => {
  it("reaches the apply line in three runs: the facts behold read, the edit, the apply", async () => {
    const h = harness({ rootOnly: true });
    // 1. Bare: the account from the credentials and the region from the code, said as a fact. Only where the state goes is asked. Nothing listed yet.
    let r = await h.run([]);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain(`Account ${ACCT} (your credentials), region us-east-2 (your code).`);
    expect(r.out).toContain("--state local keeps a terraform.tfstate in each folder (recommended). For a bucket: --state s3://<bucket>/<prefix>. To move to a new backend instead: --ending stateless.");
    expect(h.calls).toEqual([]);
    const first = r.out.split("\n").find((l) => l.trim().startsWith("behold cold-start"))!;
    expect(first.trim()).toMatch(/ --state local$/);
    // 2. The pasted line: listed, checked, matched; the backend edit, one stop.
    r = await h.run(shellSplit(first.trim()).slice(3));
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toMatch(/^\s+1\s+small\s+/m);
    expect(r.out).not.toMatch(/^\s+1\s+\.\s+/m);
    expect(r.out).toContain("--answer backend.root=write");
    expect(r.out).not.toContain("old-service");
    expect(r.out).toContain("The listing of the account holds 5 resources in us-east-2. The code declares 1 resource.");
    // 3. The one line: the edit written, planned, the apply line.
    r = await h.run(pasted(r.out));
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toMatch(/^\s+terraform apply$/m);
  });

  it("one folder: leave it for me at a would-create question whose block stays sets the folder aside and ends at Done with its matched resource and the reason, never a check-again loop or a bare stop", async () => {
    const h = harness({ rootOnly: true, planAdds: { small: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "q.tf"), 'resource "aws_sqs_queue" "x" {\n  name = "x"\n}\n\noutput "q" {\n  value = aws_sqs_queue.x.arn\n}\n');
    await h.run(FIRST);
    let r = await h.run(["--answer", "backend.root=write", ...OLD]);
    for (let i = 0; i < 3 && !r.out.includes("add.root.aws_sqs_queue.x"); i++) r = await h.run(["--answer", "backend.root=write", ...OLD]);
    expect(r.out, r.out).toContain("--answer 'add.root.aws_sqs_queue.x=match|leave'");
    const t = scriptedTerm(["enter", "enter", "enter"]);
    await h.run([], { term: t });
    const out = t.out.join("");
    expect(out).toContain("leave it for me (recommended)");
    // The last folder: the screen says its matched resource waits with it, and leaving it ends at Done, which names it and why.
    expect(out.replace(/\s+/g, " ")).toContain("terraform plans small as one configuration, so its 1 matched resource imports together with aws_sqs_queue.x. Leaving it for you sets small aside with it, and Done names it with the reason.");
    expect(out).not.toContain("Stopped: you chose to stop here.");
    expect(out).not.toContain("check again");
    expect(out).not.toContain("is set aside, and the rest of the estate has nothing more to do");
    expect(out.replace(/\s+/g, " ")).toContain("small: its 1 matched resource is outside the state. The plan would make aws_sqs_queue.x. Match aws_sqs_queue.x by hand, then pick small again.");
    expect(out.match(/The plan would make aws_sqs_queue\.x\.(?!\s+Match)/g)).toHaveLength(1);
  });

  it("still takes the older answer form for the repository root", async () => {
    const h = harness({ rootOnly: true });
    await h.run(FIRST);
    const r = await h.run(["--answer", "backend..=write"]);
    expect(r.out).not.toContain("matched no question");
    expect(readFileSync(join(h.dir, "main.tf"), "utf8")).toContain('backend "local" {}');
  });

  it("ends with the count in state and the report as a file:// URL", async () => {
    const h = harness({ rootOnly: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.root=write", ...OLD]);
    const f = join(h.dir, "terraform.tfstate");
    writeFileSync(f, JSON.stringify({ version: 4, serial: 1, lineage: "l", resources: [{ mode: "managed", type: "aws_vpc", name: "main", instances: [{ attributes: { id: "vpc-small" } }] }] }));
    const later = new Date(Date.now() + 2000);
    utimesSync(f, later, later);
    const r = await h.run([]);
    expect(r.code).toBe(EXIT.recovered);
    expect(r.out).toMatch(/\d+ of \d+ resources? in state\./);
    expect(r.out).toMatch(/The report: file:\/\/\S+cold-start\.html/);
  });
});

describe("behold cold-start: the stop the page shows", () => {
  it("keeps where it stopped in the guide record, and the page's copy line is the line the terminal printed", async () => {
    const Q = 'aws_sqs_queue.outbox["email"]';
    const h = harness({ report: { net: () => ({ ambiguous: [{ address: Q, type: "aws_sqs_queue", reason: "one", candidates: [cand(Q, "qfl-prod-outbox-email", { listedType: "AWS::SQS::Queue" })] }] }) } });
    const r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    const sent = h.posts.filter((p) => p.path === "/api/cold-start/guide" && typeof p.body.stop === "string").pop();
    expect(sent).toBeTruthy();
    const doc = readStop({ stop: { at: "t", doc: sent!.body.stop as string } });
    expect(doc.status).toBe("hold");
    const lines = r.out.split("\n");
    const i = lines.findIndex((l) => /^(Then run:|Answer them all|Once each line)/.test(l));
    expect(copyLine(doc)).toBe(lines[i + 1]!.trim());
    // The guide record keeps it, for the page to read.
    const kept = h.posts.filter((p) => p.path === "/api/cold-start/guide").length;
    expect(kept).toBeGreaterThan(0);
  });
});

describe("behold cold-start: the audit's terminal defects", () => {
  const READ = 'The provider\'s read of aws_sqs_queue by id "https://sqs.us-east-1.amazonaws.com/1/x" (import id rendered from configuration; no listed object translates to it, so the provider\'s read confirms it) found no object. Pair it from a log or by hand.';
  const gone = { app: () => ({ unmatched: [{ address: "aws_sqs_queue.x", type: "aws_sqs_queue", reason: READ, candidates: [] }] }) };

  it("D4: a resource left out leaves the plan by a set-aside edit, and the end names it and what to do with it", async () => {
    const h = harness({ report: gone, planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "x" {\n  name = "x"\n}\n');
    let r = await h.run(FIRST);
    // The engine's sentence in the reader's words, with out recommended and pre-filled; the sentence itself only under --json.
    expect(r.out).toContain("aws_sqs_queue.x is not in your account: nothing exists at the id its code gives (https://sqs.us-east-1.amazonaws.com/1/x).");
    expect(r.out).toContain("id:<import id>: If it exists under another name, give its import id");
    expect(r.out).not.toContain("provider's read");
    expect(pasted(r.out)).toEqual(["--answer", "match.app.aws_sqs_queue.x=out"]);
    const j = await h.json(["--status"]);
    expect(j.doc.holds[0].engine).toBe(READ);
    r = await h.run(pasted(r.out));
    // One stop: the backend edit and the set-aside together, so the first plan has no add.
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("aws_sqs_queue.x is left out of the match");
    expect(r.out).toContain('+ # resource "aws_sqs_queue" "x" {');
    expect(pasted(r.out)).toEqual(expect.arrayContaining(["backend.app=write", "set-aside.app.aws_sqs_queue.x=write"]));
    r = await h.run(pasted(r.out));
    expect(h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app"))).toHaveLength(1);
    expect(readFileSync(join(h.dir, "app", "queue.tf"), "utf8")).toContain("# Set aside by the cold-start guide");
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain("1 to import, 0 to add");
    h.apply("app");
    r = await h.run(["--answer", "backend.net=write"]);
    h.apply("net");
    r = await h.run([]);
    expect(r.out).toContain("Left out of the state: app aws_sqs_queue.x (set aside in app/queue.tf).");
    // A resource set aside on purpose is not work left: it counts in no total, and is named with its file.
    expect(r.out).toMatch(/^Recovered\.$/m);
    expect(r.out).toMatch(/of 2 resources in state\. 1 set aside: aws_sqs_queue\.x \(app\/queue\.tf\)\./);
    expect(r.out).toMatch(/put it back and match it/i);
    expect(r.out).toContain(`grep -n aws_sqs_queue.x ${join(h.dir, "app", "queue.tf")}`);
  });

  it("D4: an add for a resource that was not left out is a question: match it, or set its block aside on an answer", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.y"] } });
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "y" {}\n');
    await h.run(FIRST);
    const r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.code).toBe(EXIT.hold);
    // One question: match it, leave it out with its edit shown, keep it for later, or leave it; never a loop of "check again".
    expect(r.out).toContain("The plan would make aws_sqs_queue.y. If it exists, match it. If it is new, take it out and set its block aside.");
    expect(r.out).toContain("--answer 'add.app.aws_sqs_queue.y=match|out|later|leave'");
    expect(readFileSync(join(h.dir, "app", "queue.tf"), "utf8")).toBe('resource "aws_sqs_queue" "y" {}\n');
    // Match: its id typed, or out.
    const m = await h.run(["--answer", "add.app.aws_sqs_queue.y=match"]);
    expect(m.out).toContain("id:<import id>: Type its import id: a match by hand");
    expect(m.out).toContain("--answer 'match.app.aws_sqs_queue.y=id:<import id>'");
    // Out at Match: then the set-aside, with its edit shown first.
    const o = await h.run(["--answer", "match.app.aws_sqs_queue.y=out"]);
    expect(o.out).toContain("--answer set-aside.app.aws_sqs_queue.y=write");
  });

  it("D5: never offers or takes code generation for an object another owner tagged", async () => {
    const h = harness();
    await recovered(h);
    h.unclaimed(["qfl-prod-jobs", "qfl-prod-theirs"]);
    const f = coldStartReportFor(h.dir, h.cache, join(h.dir, "net", "pairs.jsonl"))!;
    const report = JSON.parse(readFileSync(f, "utf8"));
    report.unclaimed = report.unclaimed.map((u: { id: string }) => (u.id === "qfl-prod-theirs" ? { ...u, owner: "billing", tags: { "tofu-estate": "billing" } } : u));
    writeFileSync(f, JSON.stringify(report));
    let r = await h.run([]);
    expect(r.out).not.toContain("qfl-prod-theirs");
    r = await h.run(["--answer", "generate.net=qfl-prod-theirs"]);
    expect(r.out).toContain("qfl-prod-theirs carries tofu-estate=billing");
    expect(existsSync(join(h.dir, "net", "generated-imports.tf"))).toBe(false);
  });

  it("D6: a resource of a provider outside the listing is named at the first run and set aside on an answer", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "dns.tf"), 'resource "cloudflare_record" "r" {\n  name = "r"\n}\n');
    let r = await h.run([]);
    expect(r.out).toContain("app: the listing covers aws only. 1 resource of provider cloudflare is matched by hand or set aside at Match: cloudflare_record.r.");
    r = await h.run(FIRST);
    expect(r.out).not.toContain("Match is not done yet.");
    expect(r.out).toContain("--answer set-aside.app.cloudflare_record.r=write");
    expect(r.out).toContain('+ # resource "cloudflare_record" "r" {');
    r = await h.run(["--answer", "set-aside.app.cloudflare_record.r=write"]);
    expect(readFileSync(join(h.dir, "app", "dns.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: cloudflare_record.r");
    expect(r.out).toContain("--answer backend.app=write");
  });

  it("D13: --undo prints the lines that put back the edits so far, quoted, and does nothing", async () => {
    const h = harness();
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write", ...OLD]);
    const before = readFileSync(join(h.dir, "app", "main.tf"), "utf8");
    const r = await h.run(["--undo"], { coldStartRun: { ...h.io().coldStartRun!, git: () => ({ repo: true, branch: "cold-start", changes: [{ status: " M", file: "app/main.tf" }] }) } });
    expect(r.code).toBe(EXIT.recovered);
    expect(r.out).toContain(`git -C ${h.dir} checkout -- app/main.tf`);
    expect(r.out).toMatch(/New files to delete by hand, once you are sure, from the repository's folder:\n {2}.*app\/pairs\.jsonl/);
    expect(r.out).not.toMatch(/\brm\b/);
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toBe(before);
  });
});

describe("behold cold-start: every choice has a terminal answer", () => {
  it("takes the state layout for a folder deployed more than once", () => {
    expect(parseOptions(["--state-layout", "workspaces"])).toMatchObject({ options: { stateLayout: "workspaces" } });
    expect(parseOptions(["--state-layout", "folders"])).toMatchObject({ usage: expect.stringContaining("keys") });
  });

  it("puts a set-aside resource back on an answer, after showing the edit", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "dns.tf"), 'resource "cloudflare_record" "r" {\n  name = "r"\n}\n');
    await h.run(FIRST);
    await h.run(["--answer", "set-aside.app.cloudflare_record.r=write"]);
    expect(readFileSync(join(h.dir, "app", "dns.tf"), "utf8")).toContain("# Set aside");
    const r = await h.run(["--answer", "put-back.app.cloudflare_record.r=write"]);
    expect(r.err).toContain("cloudflare_record.r is back.");
    expect(readFileSync(join(h.dir, "app", "dns.tf"), "utf8")).toBe('resource "cloudflare_record" "r" {\n  name = "r"\n}\n');
    // Back in the code, it is asked about again.
    expect(r.out).toContain("set-aside.app.cloudflare_record.r=write");
  });

  it("names a folder's estate when moving to a new backend", async () => {
    const h = harness();
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    h.engine.bucketOk = true;
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    let r = await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"], { env });
    expect(r.out).toContain("estate-file.");
    expect(r.out).toMatch(/--answer 'estate\.(app|net)=<name>'/);
    r = await h.run(["--answer", "estate.app=Bad_Name"], { env });
    expect(r.out + r.err).toContain("Bad_Name is not a name the tags take");
    r = await h.run(["--answer", "estate.app=acme-app"], { env });
    expect(r.out).toContain('estate = "acme-app"');
    expect(r.out).toContain("--answer estate-file.app=write");
  });
});

describe("behold cold-start: the match engine's reasons in plain words", () => {
  const A = "aws_x.y";
  const cases: [string, RegExp, { gone?: boolean; out?: boolean }?][] = [
    ['The provider\'s read of aws_x by id "i-1" (import id rendered from configuration) found no object. Pair it from a log or by hand.', /^aws_x\.y is not in your account: nothing exists at the id its code gives \(i-1\)\.$/, { gone: true, out: true }],
    ['aws_x.y\'s id "i-1" (on name) could not be confirmed: denied. Pair it from a log or by hand.', /could not read the id its code gives \(i-1\)/],
    ['aws_x.y\'s id "i-1" is rendered from configuration, and no provider schema for aws_x was loaded to read it with. Pair it from a log or by hand.', /no way to read that id/],
    ['aws_x.y\'s id "i-1" could not be read to confirm it: its provider configuration aws.west could not be configured: boom', /its provider aws\.west could not be set up/],
    ['The object aws_x.y\'s id "i-1" names is in the way: owned by b. It is never paired.', /belongs to another owner/, { out: true }],
    ["provider cloudflare is outside this listing", /provider cloudflare, which the listing does not cover/],
    ["Its provider configuration google is outside the listing: why Pair it from a log or by hand.", /its provider google is outside the listing/],
    ["aws_x cannot be imported by its provider, so it cannot be adopted from a pair.", /cannot import this type/, { out: true }],
    ["aws_x.y's import id is built from aws_a.b, aws_c.d, and not every one of them is paired, so the id cannot be rendered.", /built from aws_a\.b, aws_c\.d, which are not all matched yet/],
    ["aws_x.y's import id is built from aws_a.b.arn, and aws_a.b is paired but its arn could not be read, so the id cannot be rendered. Pair it by hand.", /built from aws_a\.b's arn, which could not be read/],
    ["random_password is a value terraform generated. No cloud object holds it, so no listing has it.", /a value terraform generated/],
    ["No listed AWS type corresponds to aws_x, so a listing of an AWS account cannot name its objects. Its import id does not render from configuration either. Pair it from a log or by hand.", /no AWS type for it\. Its code gives no import id\./],
    ['The index version read AWS::X in us-east-1 with verdict "denied" (d), so its objects there are not known.', /could not read AWS::X in us-east-1/],
    ["The index version did not list AWS::X in us-east-1.", /did not cover AWS::X in us-east-1/],
    ['The configuration gives aws_x.y the import id "i-1", and no listed AWS::X gives an import id to compare it with: w Pair it by hand.', /gives the id i-1, and nothing listed shows that id/],
    ['No listed AWS::X translates to the import id "i-1" the configuration gives aws_x.y.', /nothing in your account has the id its code gives \(i-1\)\. It may be gone\./, { gone: true }],
    ["The listed object that matches (tags Name) is in the way: owned. It is never paired.", /the one resource that fits belongs to another owner/, { out: true }],
    ["One listed object matches (tags Name), and it gives no import id: w", /one resource in your account fits \(tags Name\)/],
    ["2 listed objects match tags Name, and one to one or nothing gives no pair. Keep the right one's line.", /2 resources in your account fit \(tags Name\)/],
    ["One listed object (n1) matches 2 declared instances (a, b), and one to one or nothing gives no pair.", /one resource in your account \(n1\) fits 2 resources in your code/],
    ['The import id "i-1" renders for 2 declared instances (a, b), and one to one or nothing gives no pair.', /gives the id i-1 to 2 resources/],
    ["aws_x.y's import id is not in configuration, and nothing in its configuration tells one listed AWS::X from another: it has no content-match argument. Pair it from a log or by hand.", /nothing in it tells one AWS::X from another/],
    ["aws_x.y pairs on tags Name, and the read failed. Pair it from a log or by hand.", /could not read the resources that fit on tags Name/],
    ["No listed AWS::X has tags Name.", /nothing in your account has tags Name\./],
  ];
  it.each(cases)("%s", (reason, want, flags = {}) => {
    const w = engineWords(A, reason);
    expect(w.text).toMatch(want);
    expect(!!w.gone).toBe(!!flags.gone);
    expect(!!w.out).toBe(!!flags.out);
  });
  it("keeps an unknown shape as the engine wrote it", () => {
    expect(engineWords(A, "Something new.").text).toBe("Something new.");
  });
});

describe("behold cold-start: the second reader's audit", () => {
  it("prints the command the way this process was started", () => {
    expect(invokedAs({ npm_command: "exec" }, ["/usr/bin/node", "/x/cli.js"])).toBe("npx @intentius/behold");
    expect(invokedAs({}, ["/usr/bin/node", "/home/u/.npm/_npx/ab12/node_modules/@intentius/behold/dist/cli.js"])).toBe("npx @intentius/behold");
    const base = mkdtempSync(join(tmpdir(), "behold-inv-"));
    const bin = join(base, "behold");
    writeFileSync(bin, "");
    expect(invokedAs({}, ["/usr/bin/node", bin], () => bin)).toBe("behold");
    expect(invokedAs({}, ["/usr/bin/node", "/opt/my tools/cli.js"], () => undefined)).toBe("node '/opt/my tools/cli.js'");
  });

  it("starts every printed line with that command, the view's copy line included", async () => {
    const h = harness();
    const r = await h.run(FIRST, { invoked: "npx @intentius/behold" });
    expect(r.out).toMatch(/^ {2}npx @intentius\/behold cold-start \S+ --answer backend\.app=write/m);
    expect(r.out).not.toMatch(/(?<![\w/@.-])behold cold-start/);
    const s = await h.run(["--status", "--json"], { invoked: "npx @intentius/behold" });
    expect(copyLine(JSON.parse(s.out))).toMatch(/^npx @intentius\/behold cold-start /);
  });

  it("asks every missing variable of every folder in one stop", async () => {
    const h = harness({ needs: { app: [{ name: "env" }], net: [{ name: "vpc_cidr" }] } });
    const r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("env");
    expect(r.out).toContain("vpc_cidr");
    expect(pasted(r.out)).toEqual(expect.arrayContaining(["env=<value>", "vpc_cidr=<value>"]));
  });

  it("says once where behold keeps its working files", async () => {
    const h = harness();
    await h.run(FIRST);
    const said = /behold keeps its working files for this repository \(logs, the report\) in /g;
    let all = "";
    let r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.code).toBe(EXIT.apply);
    all += r.out;
    h.apply("app");
    for (let k = 0; k < 4; k++) {
      r = await h.run(r.code === EXIT.apply ? [] : ["--answer", "backend.net=write"]);
      all += r.out;
      if (r.code === EXIT.apply) h.apply(r.out.includes("cd net") ? "net" : "app");
    }
    // The first line that names a file in behold's folder says where it is, once; no line names a plan file there.
    expect(all.match(said)).toHaveLength(1);
    expect(all).not.toContain("plan.tfplan");
  });

  it("honours XDG_CACHE_HOME on macOS, and keeps an older cache of this repository in use", () => {
    const home = mkdtempSync(join(tmpdir(), "behold-home-"));
    const xdg = join(home, "xdg");
    expect(userCacheDir("darwin", { XDG_CACHE_HOME: xdg }, home)).toBe(xdg);
    expect(userCacheDir("darwin", {}, home)).toBe(join(home, "Library", "Caches"));
    const project = mkdtempSync(join(tmpdir(), "behold-proj-"));
    expect(beholdCacheDir(project, { XDG_CACHE_HOME: xdg }, "darwin", home)).toBe(join(xdg, "behold"));
    const other = mkdtempSync(join(tmpdir(), "behold-proj-"));
    mkdirSync(join(home, "Library", "Caches", "behold", "cold-start", layoutKey(other)), { recursive: true });
    expect(beholdCacheDir(other, { XDG_CACHE_HOME: xdg }, "darwin", home)).toBe(join(home, "Library", "Caches", "behold"));
    expect(beholdCacheDir(other, { BEHOLD_CACHE_DIR: "/c" }, "darwin", home)).toBe("/c");
  });

  it("--undo names .terraform/ and an untracked lock file that the guide's init made", async () => {
    const h = harness();
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write", ...OLD]);
    mkdirSync(join(h.dir, "app", ".terraform"), { recursive: true });
    writeFileSync(join(h.dir, "app", ".terraform.lock.hcl"), "");
    const r = await h.run(["--undo"]);
    expect(r.out).toContain("  app/.terraform/: made by terraform init, run by the guide");
    expect(r.out).toMatch(/New files to delete by hand, once you are sure, from the repository's folder:\n {2}.*app\/\.terraform\/ app\/\.terraform\.lock\.hcl\n/);
    const t = await h.run(["--undo"], { coldStartRun: { ...h.io().coldStartRun!, git: () => ({ repo: true, branch: "cold-start", changes: [{ status: "A ", file: "app/.terraform.lock.hcl" }] }) } });
    expect(t.out).not.toContain(".terraform.lock.hcl");
  });

  it("says in the imports file who wrote it, and the pairs report names no engine command", async () => {
    const h = harness();
    await h.run(FIRST);
    const text = readFileSync(join(h.dir, "app", "imports.tf"), "utf8");
    // The engine's header stays first: the engine knows its own file by its first bytes.
    expect(text.split("\n")[0]).toContain(IMPORTS_HEADER);
    expect(text.split("\n")[1]).toBe(IMPORTS_NOTE);
    // The report is behold's working file: kept in its cache, never left in the folder.
    expect(existsSync(join(h.dir, "app", "pairs.jsonl.report.json"))).toBe(false);
    expect(readFileSync(coldStartReportFor(h.dir, h.cache, join(h.dir, "app", "pairs.jsonl"))!, "utf8")).not.toContain('"next"');
  });

  it("puts the note back under the header where an older build put it above, before a run reads the folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "behold-hdr-"));
    writeFileSync(join(dir, "imports.tf"), `${IMPORTS_NOTE}\n${IMPORTS_HEADER} from pairs.jsonl.\nimport {}\n`);
    writeFileSync(join(dir, "prod.imports.tf"), `${IMPORTS_HEADER} from prod.pairs.jsonl.\n${IMPORTS_NOTE}\n`);
    headerFirst(dir);
    expect(readFileSync(join(dir, "imports.tf"), "utf8")).toBe(`${IMPORTS_HEADER} from pairs.jsonl.\n${IMPORTS_NOTE}\nimport {}\n`);
    expect(readFileSync(join(dir, "prod.imports.tf"), "utf8")).toBe(`${IMPORTS_HEADER} from prod.pairs.jsonl.\n${IMPORTS_NOTE}\n`);
  });

  it("prints each folder's match count as it finishes", async () => {
    const h = harness();
    const r = await h.run(FIRST);
    expect(r.err).toContain("matched app: 1 of 1");
    expect(r.err).toContain("matched net: 1 of 1");
  });
});

describe("behold cold-start: the wizard", () => {
  /** A stand-in for the apply the person lets the wizard run: the state appears, as after terraform's. */
  const runner = (h: ReturnType<typeof harness>, ran: string[]) => ({
    runLine: async (line: string, _cwd: string, _env: NodeJS.ProcessEnv, on: (l: string) => void) => {
      ran.push(line);
      on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.");
      h.apply(/cd (\w+)/.exec(line)![1]!);
      return 0;
    },
    openUrl: () => undefined,
    copy: () => true,
  });
  const text = (t: ReturnType<typeof scriptedTerm>) => t.out.join("");

  it("an import apply that fails is a stop with four courses, never the same apply again: leaving the failed resource out comments it out with its readers", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "reader.tf"), 'resource "aws_route_table" "r" {\n  vpc_id = aws_vpc.main.id\n}\n');
    const ran: string[] = [];
    // Enter: the state's place; Enter: the backend edit; Enter: run the apply, which fails; 2: leave the failed resource out; q.
    // The saved plans held once the failed apply's screen is up: none.
    let held: boolean | undefined;
    const appPlan = () => existsSync(heldPlanFile(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "app")));
    const t = scriptedTerm(["enter", "enter", "enter", () => (held = appPlan()), "2", "q"]);
    await h.run([], {
      term: t,
      runLine: async (line, _cwd, _e, on) => {
        ran.push(line);
        expect(appPlan()).toBe(true);
        for (const l of ["╷", "│ Error: importing aws_vpc.main: AccessDenied", "│", "│   with aws_vpc.main,", "│   on main.tf line 1:", "╵"]) on(l);
        return 1;
      },
      openUrl: () => undefined,
      copy: () => true,
    });
    const out = text(t);
    const flat = out.replace(/\s+/g, " ");
    expect(ran, out).toHaveLength(1);
    expect(flat).toContain("app: the apply failed. behold offers it again once the code or a value it ran on changes.");
    expect(flat).toContain("Error: importing aws_vpc.main: AccessDenied");
    expect(held, out).toBe(false);
    expect(flat).toContain("behold removed the saved plan; the next step plans the folder again.");
    expect(flat).toMatch(/› 1 set app aside \(recommended\) 2 leave the failed object out with its readers 3 check again \(once you changed something\) 4 stop here/);
    expect(flat).toContain("Leaving aws_vpc.main out comments its block out of app. 1 block reads it and leaves with it: aws_route_table.r (not paired).");
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: aws_vpc.main");
    expect(readFileSync(join(h.dir, "app", "reader.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: aws_route_table.r");
  });

  it("in the container image: Done prints terraform -chdir lines and the report on the cache volume, offers no report to open, and behold only where the published port reaches its serve; a stop goes on with the same docker run line", async () => {
    const h = harness();
    const env = { ...h.io().env, BEHOLD_IMAGE: "1", XDG_CACHE_HOME: join(h.base, "cache-home") };
    // The serve listens on the published port: Done says the address, and v is offered.
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", "enter", "enter", "enter", "?", "enter"]);
    const r = await h.run([], { term: t, env, ...runner(h, ran), imageServe: async () => ({ listening: true, reachable: true }) });
    expect(r.code, text(t)).toBe(EXIT.recovered);
    const out = text(t);
    // The undo hint behind ? is the docker run line too; the report's facts hold the same -chdir lines Done prints.
    expect(out).toContain("To see what undoes the guide's edits: run the same docker run line with --undo at its end.");
    expect(out).not.toMatch(/To see what undoes the guide's edits: behold cold-start/);
    const facts = await readColdStartFacts(h.dir, { ...env, BEHOLD_CACHE_DIR: h.cache });
    expect(facts.units.map((u) => u.commands)).toEqual([
      { init: "terraform -chdir=app init -reconfigure", plan: "terraform -chdir=app plan" },
      { init: "terraform -chdir=net init -reconfigure", plan: "terraform -chdir=net plan" },
    ]);
    const done = out.slice(out.indexOf("Recovered.\n"), out.indexOf("[q] stop", out.indexOf("Recovered.\n")));
    expect(done.replace(/\s+/g, " ")).toContain("To plan each one yourself, run its lines below in the container. With docker run, put each after the image name. terraform plan says No changes: terraform -chdir=app init -reconfigure terraform -chdir=app plan terraform -chdir=net init -reconfigure terraform -chdir=net plan ");
    expect(done).toContain("\nterraform -chdir=app init -reconfigure\nterraform -chdir=app plan\n");
    expect(done).not.toContain("cd app &&");
    expect(done).toMatch(/\nThe report is on the cache volume at cache\/\S+\/cold-start\.html\.\nOpen http:\/\/127\.0\.0\.1:4600 while the container runs\.\n/);
    expect(done).not.toContain("file://");
    expect(done).not.toContain("[o] open the report");
    expect(done).toContain("[v] view in behold");
    // --status in the image: the report on the cache volume, and behold through the docker run line.
    mkdirSync(h.reports[0]!, { recursive: true });
    writeFileSync(join(h.reports[0]!, "cold-start.html"), "");
    const st = await h.run(["--status"], { env });
    expect(st.out).toMatch(/\nThe report is on the cache volume at cache\/\S+\/cold-start\.html\.\n/);
    expect(st.out.split(IMAGE_SERVE_HINT).length - 1).toBe(1);
    expect(st.out).not.toContain("file://");
    expect(st.out).not.toContain("behold serve");
    // Nothing answers on the published port: no address, and no v on any screen.
    const h2 = harness();
    const t2 = scriptedTerm(["enter", "enter", "enter", "enter", "enter", "enter"]);
    const r2 = await h2.run([], { term: t2, env: { ...h2.io().env, BEHOLD_IMAGE: "1", XDG_CACHE_HOME: join(h2.base, "cache-home") }, ...runner(h2, []), imageServe: async () => ({ listening: false, reachable: false }) });
    expect(r2.code, text(t2)).toBe(EXIT.recovered);
    expect(text(t2)).not.toContain("[v]");
    expect(text(t2)).not.toContain("127.0.0.1:4600");
    // A stop: the line that goes on is the docker run line, never a command typed in the container.
    const h3 = harness();
    const t3 = scriptedTerm(["q"]);
    await h3.run([], { term: t3, env: { ...h3.io().env, BEHOLD_IMAGE: "1" }, imageServe: async () => ({ listening: false, reachable: true }) });
    expect(text(t3)).toContain("Everything so far is kept. To go on: run the same docker run line again.\n");
    expect(text(t3)).not.toMatch(/To go on: behold cold-start/);
  });

  it("recovers a small estate in one process: one screen per stop, the import-only applies run on Enter", async () => {
    const h = harness();
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", "enter", "enter", "enter", "?", "enter"]);
    const r = await h.run([], { term: t, ...runner(h, ran), invoked: "/opt/long/path/behold" });
    expect(r.code).toBe(EXIT.recovered);
    expect(t.left()).toBe(0);
    const out = text(t);
    // The prose says behold: the path that started it appears only in a resume line.
    expect(out).not.toContain("/opt/long/path");
    // Done: the head, the count, what the account saw and the report; the undo line only behind ?.
    const first = out.indexOf("Recovered.\n");
    const firstDone = out.slice(first, out.indexOf("[q] stop", first));
    expect(firstDone).toMatch(/^Recovered\.\n2 of 2 resources in state\.\nNothing in your account changed\.\nTo plan each one yourself, run its lines below\. terraform plan says No changes:\ncd app && terraform init -reconfigure\ncd app && terraform plan\ncd net && terraform init -reconfigure\ncd net && terraform plan\n\nThe report: file:\/\/\S+\n\n\[o\] open the report   \[v\] view in behold   \[Enter\] finish   \[\?\] more   $/);
    expect(out.slice(first + firstDone.length)).toContain("To see what undoes the guide's edits: behold cold-start");
    // No screen asks what behold read: the account and region are a fact line above the first question.
    expect(out).not.toContain("Recover these?");
    expect(out).toContain(`Account ${ACCT} (your credentials), region us-east-1 (your code).\n\nWhere does the new state go?`);
    // The first apply names the old backend in one line; its steps wait behind [?] how. The second apply does not repeat it.
    const flat = out.replace(/\n(?=\S)/g, " ");
    expect(flat.match(/app\.terraform\.io \(organisation acme\) may still hold a state for these folders\. Switch it off there before you change anything with this state\./g)?.length).toBeGreaterThan(0);
    expect(out).toContain("[Enter] run the apply   [s] show the line   [v] view in behold   [?] how   [q] stop");
    expect(out).not.toContain("Tick each line");
    expect(out).toContain("› 1  a file in each folder (recommended)\n  2  an S3 bucket\n  3  a new backend");
    expect(out).toContain("Edit app/main.tf so app's state goes to a file in the folder?");
    expect(out).toContain("This writes the state file. Nothing in your account changes.");
    expect(out).toContain("[Enter] run the apply   [s] show the line");
    expect(out).toMatch(/Cold Start {2}● Open ◉ List ○ Check ○ Match ○ Choose ○ Done {3}0 of 2 folders/);
    expect(out).toContain("[o] open the report   [v] view in behold   [Enter] finish");
    // Nothing printed for a pipe: the screens are the output, and no line asks to run the command again.
    expect(r.out).toBe("");
    expect(out).not.toMatch(/run behold cold-start again/i);
    // The wizard ran exactly the printed apply lines, each a saved plan; the runs behold started never apply or approve.
    expect(ran).toHaveLength(2);
    for (const l of ran) expect(l).toMatch(/^cd (app|net) && terraform apply \S+plan\.tfplan$/);
    for (const c of h.calls) expect(c.args.join(" ")).not.toMatch(/\bapply\b|-approve/);
    const log = readFileSync(h.cacheFiles().find((f) => f.endsWith("_cli-answers.jsonl"))!, "utf8");
    expect(log).toMatch(/"code":"apply.app","choice":"ran by the wizard at the person's keypress, plan sha256:[0-9a-f]{64}, exit 0, log [^"]+","how":"wizard"/);
    expect(h.cacheFiles().filter((f) => /applies\/(app|net)\..*\.log$/.test(f))).toHaveLength(2);
  });

  it("stops on a read-back the provider could not sign in for: the engine's reason once, with its fix, and no loop back to the question", async () => {
    const why = 'Provider provider["registry.opentofu.org/hashicorp/aws"] could not be used, so the object could not be read: cannot configure provider: no valid credential sources found.';
    const make = () => {
      // The pairs line names the holder, so the read-back is offered: a secret its folder's own resource holds waits for that pairing.
      const h = harness({
        needs: { app: [{ name: "tunnel_secret", secret: true }] },
        report: { app: () => ({ pairs: [{ address: "aws_secretsmanager_secret_version.tunnel", id: "tunnel-0000", from: "config" }] }) },
      });
      writeFileSync(join(h.dir, "app", "zone.tf"), 'variable "tunnel_secret" {\n  type      = string\n  sensitive = true\n}\nresource "aws_secretsmanager_secret_version" "tunnel" {\n  secret_string = var.tunnel_secret\n}\n');
      let reads = 0;
      const intercept: ColdStartCliIO["intercept"] = (path, init) => {
        if (!path.startsWith("/api/cold-start/read-value")) return h.io().intercept!(path, init);
        reads++;
        return Response.json({ error: "The object its pair names could not be read; the report of the same -ids run without -read-variable says why.", code: "cold-start-read-value", address: "aws_secretsmanager_secret_version.tunnel", reason: why }, { status: 422 });
      };
      return { h, intercept, reads: () => reads };
    };
    // Answered with a flag: the stop, and its fix.
    const a = make();
    const r = await a.h.run([...FIRST, "--answer", "value.app.tunnel_secret=read"], { intercept: a.intercept });
    expect(r.code, r.out).toBe(EXIT.fix);
    expect(r.out.split(why).length - 1).toBe(1);
    expect(r.out).toContain("tunnel_secret could not be read back from aws_secretsmanager_secret_version.tunnel.");
    expect(r.out).toContain("Fix the sign-in it names in this shell, then check again.");
    expect(r.out).not.toContain("The answer to value.app.tunnel_secret");
    // On screens: Enter reads it back, the stop takes the question's place, q stops.
    const b = make();
    await b.h.run(FIRST, { intercept: b.intercept });
    const t = scriptedTerm(["enter", "q"]);
    await b.h.run([], { term: t, intercept: b.intercept });
    const out = text(t);
    expect(b.reads()).toBe(1);
    expect(out).toContain("could not be read back from aws_secretsmanager_secret_version.tunnel.");
    expect(out.replace(/\s+/g, " ")).toContain("cannot configure provider: no valid credential sources found.");
    expect(out).toMatch(/› 1  check again \(recommended\)/);
  });

  it("says beside a printed line the sign-in a Google Cloud folder's terraform takes, unless the shell signs it in already", () => {
    const project = mkdtempSync(join(tmpdir(), "behold-cs-signin-"));
    mkdirSync(join(project, "g"));
    writeFileSync(join(project, "g", "main.tf"), 'provider "google" {\n  project = "example-project"\n}\nresource "google_pubsub_topic" "t" {}\n');
    mkdirSync(join(project, "a"));
    writeFileSync(join(project, "a", "main.tf"), 'resource "aws_vpc" "v" {}\n');
    expect(signInText({ project, io: { env: {} } }, "g")).toEqual(["terraform and the engine sign in to Google Cloud with a token in GOOGLE_OAUTH_ACCESS_TOKEN. Set it in the shell that runs the line: export GOOGLE_OAUTH_ACCESS_TOKEN=$(gcloud auth print-access-token)"]);
    expect(signInText({ project, io: { env: { GOOGLE_APPLICATION_CREDENTIALS: "/k.json" } } }, "g")).toEqual([]);
    expect(signInText({ project, io: { env: {} } }, "a")).toEqual([]);
  });

  it("shows the line on s, and runs nothing until a key says so", async () => {
    const h = harness();
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", "s", "q"]);
    const r = await h.run([], { term: t, ...runner(h, ran) });
    expect(ran).toEqual([]);
    expect(text(t)).toMatch(/ {2}cd app && terraform apply \S+plan\.tfplan\n\nOr run the line in another terminal\./);
    expect(r.code).toBe(EXIT.apply);
  });

  it("plans again when the plan file changed since its counts were shown, and runs only the new plan", async () => {
    const h = harness();
    const ran: string[] = [];
    let plans = 0;
    const touch = () => {
      plans = h.calls.filter((c) => c.args[0] === "plan").length;
      writeFileSync(heldPlanFile(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "app")), "another plan");
    };
    const t = scriptedTerm(["enter", "enter", touch, "enter", "q"]);
    await h.run([], { term: t, ...runner(h, ran) });
    expect(ran).toEqual([]);
    expect(h.calls.filter((c) => c.args[0] === "plan").length).toBe(plans + 1);
    expect(text(t).match(/This writes the state file/g)!.length).toBe(2);
  });

  describe("a plan the answers in memory took part in", () => {
    const SECRET = "pw-0000-held-in-memory";
    const sensitive = (h: ReturnType<typeof harness>) => writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "db_password" {\n  type      = string\n  sensitive = true\n}\n');
    const plansOfApp = (h: ReturnType<typeof harness>) => h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app")).length;

    it("reaches the apply with one plan after the last answer when the value is a TF_VAR_ of the shell, and applies it at the keypress", async () => {
      const h = harness();
      sensitive(h);
      const env = { ...h.io().env, TF_VAR_db_password: SECRET };
      let before = -1;
      let atApply = -1;
      const ran: string[] = [];
      const t = scriptedTerm(["enter", () => (before = plansOfApp(h)), "enter", () => (atApply = plansOfApp(h)), "enter", "q"]);
      await h.run([], { term: t, env, ...runner(h, ran) });
      expect(atApply - before).toBe(1);
      expect(ran).toEqual([expect.stringMatching(/^cd app && terraform apply \S+plan\.tfplan$/)]);
      expect(text(t)).not.toMatch(/ran twice/);
    });

    it("reaches the apply with one plan after the last answer when the value is typed at the wizard, and applies it at the keypress", async () => {
      const h = harness({ needs: { app: [{ name: "db_password", secret: true }] } });
      sensitive(h);
      let before = -1;
      let atApply = -1;
      const ran: string[] = [];
      const t = scriptedTerm(["enter", { line: SECRET }, () => (before = plansOfApp(h)), "enter", () => (atApply = plansOfApp(h)), "enter", "q"]);
      await h.run([], { term: t, ...runner(h, ran) });
      expect(text(t)).toContain("db_password: ");
      expect(atApply - before).toBe(1);
      expect(ran).toEqual([expect.stringMatching(/^cd app && terraform apply \S+plan\.tfplan$/)]);
      expect(text(t)).not.toMatch(/ran twice/);
    });

    it("plans again once when an answer changed between the plan and the keypress, and applies only the new plan", async () => {
      const h = harness();
      sensitive(h);
      const env: NodeJS.ProcessEnv = { ...h.io().env, TF_VAR_db_password: SECRET };
      let atChange = -1;
      let atApply = -1;
      const ran: string[] = [];
      const change = () => {
        atChange = plansOfApp(h);
        env.TF_VAR_db_password = `${SECRET}-changed`;
      };
      const t = scriptedTerm(["enter", "enter", change, "enter", () => (atApply = plansOfApp(h)), "enter", "q"]);
      await h.run([], { term: t, env, ...runner(h, ran) });
      // The keypress after the change ran no apply: app was planned once more and its apply screen came back.
      expect(atApply - atChange).toBe(1);
      expect(text(t).match(/app: Ready: /g)).toHaveLength(2);
      expect(ran).toEqual([expect.stringMatching(/^cd app && terraform apply \S+plan\.tfplan$/)]);
      expect(text(t)).not.toMatch(/ran twice/);
    });
  });

  it("planted secrets in the plan read: the state ending's plan, show and import apply leave no file that holds one", async () => {
    const plant = { output: "out-1111-planted-value", attr: "attr-1111-planted-value" };
    const h = harness({ plant });
    const env = { ...h.io().env, XDG_CONFIG_HOME: join(h.base, "config"), HOME: join(h.base, "home") };
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", "enter", "enter", "enter", "enter"]);
    const r = await h.run([], { term: t, env, ...runner(h, ran) });
    expect(r.code, text(t)).toBe(EXIT.recovered);
    expect(ran.length).toBe(2);
    expect(h.calls.some((c) => c.args[0] === "show")).toBe(true);
    expect(text(t)).not.toContain(plant.attr);
    expect(text(t)).not.toContain(plant.output);
    expect(plantedHits(h, [plant.output, plant.attr])).toEqual([]);
  });

  it("keeps a sensitive variable's value out of every file it leaves: the saved plan is held outside the cache and goes when the session ends", async () => {
    const SECRET = "pw-0000-planted-secret";
    const h = harness({ planArchive: true, needs: { app: [{ name: "db_password", secret: true }] } });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "db_password" {\n  type      = string\n  sensitive = true\n}\n');
    // An earlier behold kept its saved plan in the cache: the session removes it.
    const old = join(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "net"), "plan.tfplan");
    mkdirSync(join(old, ".."), { recursive: true });
    writeFileSync(old, zipOf({ tfplan: `variables db_password=${SECRET}` }));
    expect(findSecrets(h.cache, [SECRET]).map((x) => x.member)).toEqual(["tfplan"]);
    const env = { ...h.io().env, TF_VAR_db_password: SECRET };
    let held = "";
    let during: { cache: number; held: string[]; modes: number[] } = { cache: -1, held: [], modes: [] };
    const look = () => {
      held = heldPlanFile(unitCacheDir(join(h.cache, "cold-start", layoutKey(h.dir)), "app"));
      during = { cache: findSecrets(h.cache, [SECRET]).length, held: findSecrets(join(held, "..", ".."), [SECRET]).map((x) => x.member ?? ""), modes: [statSync(held).mode & 0o777, statSync(join(held, "..", "..")).mode & 0o777] };
    };
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", look, "q"]);
    await h.run([], { term: t, env, ...runner(h, ran) });
    // At the apply screen: the plan is held, 0600 in a 0700 folder outside the cache, and its archive holds the value; the cache holds none.
    expect(text(t)).toContain("[Enter] run the apply");
    expect(during).toEqual({ cache: 0, held: ["tfplan"], modes: [0o600, 0o700] });
    expect(held.startsWith(h.cache)).toBe(false);
    // The session ended: the held plan and its folder are gone, and no file under the cache or in the repository holds the value, archives opened.
    expect(existsSync(held)).toBe(false);
    expect(existsSync(join(held, "..", ".."))).toBe(false);
    expect(findSecrets(h.cache, [SECRET])).toEqual([]);
    expect(findSecrets(h.dir, [SECRET])).toEqual([]);
    // Printed, the apply is terraform's own: no line names a plan file, and the next run's files hold no value either.
    const r = await h.run([], { env });
    expect(r.code, r.out).toBe(EXIT.apply);
    expect(r.out).not.toContain("plan.tfplan");
    expect(r.out).toContain("terraform plans again and asks for yes before it writes.");
    expect(findSecrets(h.cache, [SECRET])).toEqual([]);
    expect(r.out + r.err).not.toContain(SECRET);
  });

  it("a saved plan goes as soon as its apply finishes: the next screen and Done find no plan file anywhere while the wizard is open", async () => {
    const SECRET = "pw-0000-planted-secret";
    const h = harness({ planArchive: true, needs: { app: [{ name: "db_password", secret: true }] } });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "db_password" {\n  type      = string\n  sensitive = true\n}\n');
    const env = { ...h.io().env, TF_VAR_db_password: SECRET };
    const plans = () => readdirSync(tmpdir()).filter((n) => n.startsWith(`behold-plans-${process.pid}-`)).flatMap((n) => findSecrets(join(tmpdir(), n), [SECRET], { maxDepth: 4 }).map((x) => x.file));
    // Each screen after an apply ran, with the plan files held then and the planted value's hits.
    const after: { screen: string; plans: string[]; hits: string[] }[] = [];
    let applied = 0;
    const ran: string[] = [];
    const t = autoTerm(60, (x) => {
      if (applied && !/\[Enter\] run the apply|Type yes to run the apply/.test(x)) after.push({ screen: x.split("\n").slice(1, 3).join(" "), plans: plans(), hits: plantedHits(h, [SECRET]) });
      return undefined;
    });
    const r = await h.run([], {
      term: t as never,
      env,
      runLine: async (line, _cwd, _e, on) => {
        ran.push(line);
        applied++;
        on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.");
        h.apply(/cd (\w+)/.exec(line)![1]!);
        return 0;
      },
      openUrl: () => undefined,
      copy: () => true,
    });
    const out = t.out.join("");
    expect(r.code, out).toBe(EXIT.recovered);
    expect(ran.length, out).toBe(2);
    expect(after.length, out).toBeGreaterThan(0);
    expect(after.some((a) => a.screen.includes("Recovered.")), out).toBe(true);
    for (const a of after) expect(a, a.screen).toEqual({ screen: a.screen, plans: [], hits: [] });
  });

  it("a plan that changes a resource in place runs only on the typed word yes", async () => {
    const h = harness({ overwrite: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write", ...OLD]);
    await h.run(["--answer", "overwrite.app.aws_ssm_parameter.k=overwrite"]);
    const ran: string[] = [];
    const t = scriptedTerm([{ line: "" }, { line: "y" }, { line: "yes" }, "q"]);
    await h.run([], { term: t, ...runner(h, ran) });
    const out = text(t);
    expect(out).toContain("It also changes 1 resource in your account: aws_ssm_parameter.k.");
    expect(out).toContain("Type yes to run the apply. s shows the line. v shows this folder and what changes. ? shows how. q then Enter stops.");
    expect(out).toContain("Type yes to run the apply.\n");
    expect(ran).toHaveLength(1);
    expect(out).not.toMatch(/LIVE-SECRET-1|NEW-SECRET-2/);
  });

  it("the new backend's tagging write says how many get tags and runs only on the typed word yes", async () => {
    const h = harness({ needs: { app: [{ name: "token", secret: true }] } });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    const move = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "token=s3cret"];
    expect((await h.run([...move, "--answer", "estate-file.app=write", "--answer", "estate-file.net=write"], { env })).code).toBe(EXIT.hold);
    // Before the first write of tags: one question, nothing marked. Enter alone takes nothing; 2 shows the steps and asks again; 1 goes on.
    const q = scriptedTerm(["enter", "2", "1", "q"]);
    await h.run(["--var", "token=s3cret"], { env, term: q, runLine: async () => 0, openUrl: () => undefined, copy: () => true });
    const qs = text(q);
    expect(qs).toContain("Can app.terraform.io (organisation acme) still run terraform on these folders?");
    expect(qs).toContain("  1  no\n  2  yes or not sure");
    expect(qs).not.toMatch(/›/);
    expect(qs).toContain("Switch app.terraform.io (organisation acme) off first:\n  - Lock or delete these folders' workspaces on app.terraform.io (organisation acme).");
    expect(q.left()).toBe(0);
    const ran: string[] = [];
    const t = scriptedTerm([{ line: "" }, { line: "yes" }, "q"]);
    await h.run(["--var", "token=s3cret"], {
      env,
      term: t,
      runLine: async (line, _cwd, _env, on) => {
        ran.push(line);
        on("wrote 1 tag");
        h.engine.stamped.add("app");
        return 0;
      },
    });
    const out = text(t);
    expect(out).toContain("This writes ownership tags on 1 resource in your account.");
    expect(out.match(/Type yes to run the apply\. l shows the line\. s sets this folder aside\. v shows this folder and what changes\. q then Enter stops\./g)!.length).toBeGreaterThanOrEqual(2);
    expect(ran).toEqual([`cd app && CHOUDOUFU_DATA_HOME=${h.engine.dryEnv.find((d) => d.root === "app")!.home} ${bin} live-import -ids=pairs.jsonl -approve`]);
    expect(out).not.toContain("s3cret");
  });

  describe("the tagging write gets the answers its dry run got", () => {
    /** The engine's approve as it answers without a value: every pair refused, nothing written, exit 0. */
    const wroteNothing = (on: (l: string) => void) => {
      on("REFUSED (1) - refused; nothing is written for these:");
      on("- Failed to request input from user for variable var.kube_context");
      on("1 pair(s): 1 refused, 0 missing, 0 to tag, 0 found by configuration, 0 record-carried (0 with a record to write), 0 not written.");
      on('Nothing was written: the root\'s plan is the bar, and the root could not be planned: No value for required variable: The root module input variable "kube_context" is not set, and has no default value.');
      on("Warning: Cloud configuration ignored under live resource markers");
    };
    /** A move to a new backend brought to app's tagging write, the old backend answered and the estate files written. */
    const atTags = async (needs: Opts["needs"], vars: string[], code: string) => {
      const h = harness({ needs });
      // The folder's code declares the variable, as a real folder does.
      writeFileSync(join(h.dir, "app", "variables.tf"), code);
      const bin = join(h.base, "choudoufu");
      writeFileSync(bin, "");
      const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
      h.engine.bucketOk = true;
      const move = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", ...vars];
      const r = await h.run([...move, "--answer", "estate-file.app=write", "--answer", "estate-file.net=write", "--answer", "old-backend=off"], { env });
      expect(r.code).toBe(EXIT.apply);
      return { h, env, bin };
    };

    it("a plain value given with --var goes to the run as TF_VAR_<name>, and the shown line names it with its value", async () => {
      const { h, env } = await atTags({ app: [{ name: "kube_context" }] }, ["--var", "kube_context=kind-test"], 'variable "kube_context" {\n  type = string\n}\n');
      const envs: NodeJS.ProcessEnv[] = [];
      const t = scriptedTerm([{ line: "l" }, { line: "yes" }, "q"]);
      await h.run(["--var", "kube_context=kind-test"], {
        env,
        term: t,
        runLine: async (_line, _cwd, e, on) => {
          envs.push(e);
          if (!e.TF_VAR_kube_context) {
            wroteNothing(on);
            return 0;
          }
          on("1 resource(s) stamped");
          h.engine.stamped.add("app");
          return 0;
        },
      });
      expect(h.engine.dryEnv.find((d) => d.root === "app")!.vars).toContain("TF_VAR_kube_context");
      expect(envs).toHaveLength(1);
      expect(envs[0]!.TF_VAR_kube_context).toBe("kind-test");
      const out = text(t);
      expect(out).toContain("Before it, set TF_VAR_kube_context=kind-test in that shell. The dry run had these values.");
      expect(out).not.toContain("the engine wrote no tags");
    });

    it("a secret typed in the wizard goes to the run as TF_VAR_<name>, and the shown line names it without its value", async () => {
      const { h, env } = await atTags({ app: [{ name: "token", secret: true }] }, ["--var", "token=s3cret"], 'variable "token" {\n  type      = string\n  sensitive = true\n}\n');
      const envs: NodeJS.ProcessEnv[] = [];
      // No --var this time: the wizard asks for the secret, typed with echo off.
      const t = scriptedTerm([{ line: "s3cret" }, { line: "l" }, { line: "yes" }, "q"]);
      await h.run([], {
        env,
        term: t,
        runLine: async (_line, _cwd, e, on) => {
          envs.push(e);
          on("1 resource(s) stamped");
          h.engine.stamped.add("app");
          return 0;
        },
      });
      expect(envs).toHaveLength(1);
      expect(envs[0]!.TF_VAR_token).toBe("s3cret");
      const out = text(t);
      expect(out).toContain("Pass token again.");
      expect(out).toContain("Before it, set TF_VAR_token in that shell to the values you gave behold.");
      expect(out).not.toContain("s3cret");
    });

    /** The engine's approve where two writes would also change a value: FAILED twice with the same words, the cloud block warning last, exit 2. */
    const FAILED_WHY = "Stamping this aws_vpc would also change example_flag (null -> cty.True). Approve is a tags-only write; nothing was written. Run live-plan to see what else has drifted and resolve that first.";
    const failedTwice = (on: (l: string) => void, stamped: number) => {
      on("TAGS (3) - checked; -approve writes these tags:");
      on("  aws_vpc.main                               aws_vpc                  id: vpc-app");
      on(`    -approve: FAILED: ${FAILED_WHY}`);
      on("  aws_vpc.other                              aws_vpc                  id: vpc-other");
      on(`    -approve: FAILED: ${FAILED_WHY}`);
      on("  aws_subnet.a                               aws_subnet               id: subnet-a");
      on(`    -approve: ${stamped ? "STAMPED: Wrote tofu-estate and tofu-address." : "ALREADY_STAMPED: Already carries this estate's markers; nothing written."}`);
      on("");
      on("3 pair(s): 0 refused, 0 missing, 3 to tag, 0 found by configuration, 0 record-carried (0 with a record to write), 0 not written.");
      on(`${stamped} resource(s) stamped, ${1 - stamped} already stamped, 0 recorded, 0 re-recorded for sensitivity only, 0 already recorded, 2 failed, 0 skipped. Plan the root again before anything else.`);
      on("Warning: Cloud configuration ignored under live resource markers");
    };

    it("an approve that exits 2 with FAILED lines is one stop quoting them once each with a count, never the cloud warning, never the same write offered again", async () => {
      const { h, env } = await atTags({ app: [{ name: "kube_context" }] }, ["--var", "kube_context=kind-test"], 'variable "kube_context" {\n  type = string\n}\n');
      let runs = 0;
      const t = scriptedTerm([{ line: "yes" }, "enter", "s"]);
      await h.run(["--var", "kube_context=kind-test"], {
        env,
        term: t,
        runLine: async (_line, _cwd, _e, on) => {
          runs++;
          failedTwice(on, 0);
          return 2;
        },
      });
      expect(runs).toBe(1);
      const flat = text(t).replace(/\s+/g, " ");
      expect(flat).toContain("app: the tagging write stopped with exit 2: 1 of 3 tagged, 2 failed. 0 resource(s) stamped, 1 already stamped");
      // Four courses at most, one marked: set aside, check again (of use after a change), stop. No block of the failed objects is in the code, so none leaves.
      expect(flat).toContain("set app aside (recommended)");
      expect(flat).toContain("check again (once you changed something)");
      expect(flat).toContain("stop here");
      expect(flat).toContain(`FAILED: ${FAILED_WHY} (2 objects)`);
      expect(flat.match(/FAILED: Stamping this aws_vpc/g)!.length).toBe(1);
      expect(flat).not.toContain("The apply stopped.");
      expect(flat).not.toContain("Cloud configuration ignored");
      expect(flat.match(/Type yes to run the apply\. l shows/g)).toHaveLength(1);
    });

    it("after a partial stamp a restart never offers the same tagging write again: the stop with its courses comes back, and stop here is honoured", async () => {
      const { h, env, bin } = await atTags({ app: [{ name: "kube_context" }] }, ["--var", "kube_context=kind-test"], 'variable "kube_context" {\n  type = string\n}\n');
      h.engine.planIn = "app";
      const unlabelled = [
        "Error: Unlabelled live object holds the declared name",
        'A live aws_vpc already exists at "vpc-other", the name aws_vpc.other',
        "declares, and carries no tofu-estate label, so this estate does not own it.",
        'To adopt the object, write the label tofu-estate="acme-app" onto it and re-run.',
        "",
      ].join("\n");
      // The first session: the write stamps part of the folder and fails the rest.
      // Stopped at the write's stop: 3 is "stop here".
      const first = scriptedTerm([{ line: "yes" }, "3"]);
      await h.run(["--var", "kube_context=kind-test"], {
        env,
        term: first,
        runLine: async (_line, _cwd, _e, on) => {
          failedTwice(on, 1);
          h.engine.stamped.add("app");
          h.engine.planError = unlabelled;
          return 2;
        },
      });
      // In that session the stop quotes the engine's lines, not the plan's dead end.
      expect(text(first).replace(/\s+/g, " ")).toContain(`FAILED: ${FAILED_WHY} (2 objects)`);
      // The next session: the same write failed for these inputs, so its stop comes back with its courses; stop here ends the walk.
      const ran: string[] = [];
      const t = scriptedTerm(["3"]);
      const r = await h.run(["--var", "kube_context=kind-test"], {
        env,
        term: t,
        runLine: async (line) => {
          ran.push(line);
          return 0;
        },
      });
      const flat = text(t).replace(/\s+/g, " ");
      expect(flat, text(t)).toContain("app: the tagging write failed. behold offers it again once the code or a value it ran on changes.");
      expect(flat).toContain(`FAILED: ${FAILED_WHY} (2 objects)`);
      expect(flat).not.toContain("This writes ownership tags on the objects of this folder still untagged.");
      expect(flat).toContain("Stopped: you chose to stop here.");
      expect(ran).toEqual([]);
      expect(r.code).not.toBe(EXIT.recovered);
      // --status names the partial write, and the folder is not done.
      const st = await h.json(["--var", "kube_context=kind-test", "--status"]);
      const row = st.doc.folders.find((x: { unit: string }) => x.unit === "app");
      expect(row.state).toBe("1 of 3 tagged, 2 failed");
      expect(row.done).toBe(false);
      void bin;
    });

    it("a tagging write that failed for some objects: four courses with set-aside marked, and leaving the failed objects out lists each reader with its pair status, comments them out, and keeps the stamped ones", async () => {
      const { h, env } = await atTags({ app: [{ name: "kube_context" }] }, ["--var", "kube_context=kind-test"], 'variable "kube_context" {\n  type = string\n}\n');
      // aws_vpc.main is in the folder's main.tf already.
      writeFileSync(join(h.dir, "app", "vpcs.tf"), 'resource "aws_vpc" "other" {\n  cidr_block = "10.1.0.0/16"\n}\n\nresource "aws_route_table" "r" {\n  vpc_id = aws_vpc.other.id\n}\n');
      let runs = 0;
      // yes runs the write; 2 picks "leave the failed objects out"; then stop.
      const t = scriptedTerm([{ line: "yes" }, "2", "q"]);
      await h.run(["--var", "kube_context=kind-test"], {
        env,
        term: t,
        runLine: async (_line, _cwd, _e, on) => {
          runs++;
          failedTwice(on, 1);
          return 2;
        },
      });
      expect(runs).toBe(1);
      const flat = text(t).replace(/\s+/g, " ");
      expect(flat).toContain("app: the tagging write failed. behold offers it again once the code or a value it ran on changes.");
      expect(flat).toContain("1 of 3 tagged, 2 failed");
      expect(flat).toMatch(/› 1 set app aside \(recommended\) 2 leave the failed objects out with its readers 3 check again \(once you changed something\) 4 stop here/);
      expect(flat).toContain("Leaving aws_vpc.main and aws_vpc.other out comments their blocks out of app. 1 block reads them and leaves with them: aws_route_table.r (not paired). The objects it tagged stay tagged.");
      const code = readFileSync(join(h.dir, "app", "vpcs.tf"), "utf8");
      for (const a of ["aws_vpc.other", "aws_route_table.r"]) expect(code).toContain(`# Set aside by the cold-start guide until after the import: ${a}`);
      expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain("# Set aside by the cold-start guide until after the import: aws_vpc.main");
      // The same write is not offered again for these objects: the folder's runs read afresh.
      expect(flat.match(/Type yes to run the apply\. l shows/g)).toHaveLength(1);
    });

    it("an approve that exits 0 having written nothing is one stop with the engine's reason, never the same write offered again", async () => {
      const { h, env } = await atTags({ app: [{ name: "kube_context" }] }, ["--var", "kube_context=kind-test"], 'variable "kube_context" {\n  type = string\n}\n');
      let runs = 0;
      const t = scriptedTerm([{ line: "yes" }, "enter", "s"]);
      const r = await h.run(["--var", "kube_context=kind-test"], {
        env,
        term: t,
        runLine: async (_line, _cwd, _e, on) => {
          runs++;
          wroteNothing(on);
          return 0;
        },
      });
      expect(runs).toBe(1);
      expect(t.left()).toBe(0);
      const out = text(t);
      expect(out).not.toContain("The state has not changed yet.");
      const flat = out.replace(/\s+/g, " ");
      expect(flat).toContain("app: the engine wrote no tags. It refused 1 of 1 pair. Its reason: \"the root's plan is the bar, and the root could not be planned: No value for required variable");
      // The stop once, with its courses: Enter sets the folder aside, and the same write is never offered again.
      expect(flat.match(/Its reason: /g)).toHaveLength(1);
      expect(flat.match(/Type yes to run the apply\. l shows/g)).toHaveLength(1);
      expect(flat).toContain("set app aside (recommended)");
      // Set aside: the walk goes on with the other folder.
      expect(flat.slice(flat.indexOf("set app aside (recommended)"))).toContain("behold writes this file as net/estate.chdf.hcl.");
      expect(r.code).not.toBe(EXIT.recovered);
    });
  });

  it("v opens behold at the step and the unit the screen is about, starts a serve once and stops it at the end", async () => {
    const h = harness({ ambiguous: { net: "aws_vpc.main" } });
    const opened: { hash: string; open: boolean | undefined }[] = [];
    const stopped: number[] = [];
    const t = scriptedTerm(["v", "v", "q"]);
    await h.run(FIRST, {
      term: t,
      env: { ...h.io().env, DISPLAY: ":0" },
      openPage: async (_d: string, hash: string, o?: { open?: boolean }) => (opened.push({ hash, open: o?.open }), { url: `http://127.0.0.1:4600/${hash}`, pid: 4242, started: opened.length === 1 }),
      stopServe: (pid: number) => void stopped.push(pid),
    });
    expect(opened).toEqual([
      { hash: "#cold-start=pair&unit=net", open: true },
      { hash: "#cold-start=pair&unit=net", open: true },
    ]);
    const out = text(t);
    expect(out).toContain("[v] view in behold");
    expect(out.match(/behold is at http:\/\/127\.0\.0\.1:4600\./g)).toHaveLength(1);
    expect(out).toContain("Opened behold.");
    expect(stopped).toEqual([4242]);
    // Over SSH with no display: the address, nothing opened.
    const g = harness({ ambiguous: { net: "aws_vpc.main" } });
    const u = scriptedTerm(["v", "q"]);
    const seen: (boolean | undefined)[] = [];
    await g.run(FIRST, { term: u, env: { ...g.io().env, SSH_CONNECTION: "10.0.0.1 22 10.0.0.2 22" }, openPage: async (_d: string, hash: string, o?: { open?: boolean }) => (seen.push(o?.open), { url: `http://127.0.0.1:4600/${hash}`, pid: 1, started: false }), stopServe: () => undefined });
    expect(seen).toEqual([false]);
    expect(text(u)).toContain("Open http://127.0.0.1:4600/#cold-start=pair&unit=net in a browser on this computer.");
  });

  it("shows each hint once per run", async () => {
    const h = harness({ ambiguous: { net: "aws_vpc.main" } });
    const t = scriptedTerm(["?", "?", "2", "s", "q"]);
    await h.run(FIRST, { term: t });
    const screens = t.screens();
    const answered = screens.findIndex((x) => x.includes("Edit app/main.tf so"));
    // Shown on the match question (and its redraws), never after it.
    expect(screens.slice(0, answered).some((x) => x.includes("[v] shows this folder's candidates"))).toBe(true);
    expect(screens.slice(answered).some((x) => x.includes("[v] shows this folder's candidates"))).toBe(false);
    // The next screen names the folders view; no later one does.
    expect(screens[answered]).toContain("See the folders and what reads what: [v]");
    expect(screens.slice(answered + 1).some((x) => x.includes("See the folders"))).toBe(false);
  });

  it("fills a step's dot only once it and every step before it are done, and rings the current one", async () => {
    const h = harness();
    const t = scriptedTerm(["enter", "enter", "q"]);
    await h.run([], { term: t });
    const heads = t.screens().map((x) => x.split("\n").find((l) => l.startsWith("Cold Start"))).filter(Boolean);
    expect(heads.slice(0, 3)).toEqual([
      "Cold Start  ● Open ◉ List ○ Check ○ Match ○ Choose ○ Done   0 of 2 folders",
      "Cold Start  ● Open ● List ● Check ● Match ◉ Choose ○ Done   0 of 2 folders",
      "Cold Start  ● Open ● List ● Check ● Match ◉ Choose ○ Done   0 of 2 folders",
    ]);
  });

  it("asks a folder's deployments in one plain sentence, names from the variables files", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "prod.tfvars"), "");
    writeFileSync(join(h.dir, "app", "stage.tfvars"), "");
    const main = join(h.dir, "app", "main.tf");
    writeFileSync(main, readFileSync(main, "utf8").replace('name = "app"', 'tags = ["app"]'));
    const t = scriptedTerm(["2", { line: "" }, "q"]);
    await h.run(FIRST, { term: t });
    const out = text(t);
    expect(out).toContain("app is deployed more than once. Which deployments?");
    expect(out).toContain("› 1  prod and stage (from prod.tfvars, stage.tfvars)\n  2  type the deployments");
    expect(out).toContain("Each one as <name>[:<variables file>], separated by commas.");
    expect(out.indexOf("Each one as")).toBeGreaterThan(out.indexOf("2  type the deployments"));
  });

  it("yes to the backend edit in all folders writes the later ones as they come up, with no screen", async () => {
    const h = harness();
    const ran: string[] = [];
    const t = scriptedTerm(["a", "enter", "enter", "enter"]);
    const r = await h.run(FIRST, { term: t, ...runner(h, ran) });
    expect(r.code).toBe(EXIT.recovered);
    const out = text(t);
    expect(out).toContain("[a] yes in all 2 folders");
    expect(out).not.toContain("Edit net/main.tf so");
    expect(readFileSync(join(h.dir, "net", "main.tf"), "utf8")).toContain('backend "local" {}');
    expect(ran).toHaveLength(2);
  });

  it("names the new files it leaves on the Done screen", async () => {
    const h = harness();
    const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: h.dir });
    g("init", "-q");
    g("add", ".");
    g("commit", "-qm", "code");
    const t = scriptedTerm(["a", "enter", "enter", "enter", "enter", "enter"]);
    const r = await h.run(FIRST, { term: t, ...runner(h, []), coldStartRun: { ...h.io().coldStartRun!, git: (d, env) => defaultGit(d, { ...env, PATH: process.env.PATH }) } });
    expect(r.code, text(t)).toBe(EXIT.recovered);
    const done = t.screens().at(-1)!;
    expect(done).toContain("New files left in the repository:");
    expect(done).toMatch(/imports\.tf in 2 folders/);
  });

  it("never shows a check-again screen back unchanged with no engine or terraform call in between, in any flow", async () => {
    const flows: [string, Opts][] = [
      ["two folders", {}],
      ["deployed twice", { deploy: true }],
      ["a secret read back", { secret: "Zq8vLmN3pRt5wXy2", lostSecret: true }],
      ["a plan behold cannot read", { planUnread: ["app"] }],
    ];
    for (const [name, opts] of flows) {
      const h = harness(opts);
      const t = scriptedTerm(Array.from({ length: 60 }, () => "enter"), { eof: "out of keys" });
      // At each key: the screen it answers, and how many engine or terraform calls ran before it.
      const seen: { screen: string; calls: number }[] = [];
      const key = t.key.bind(t);
      t.key = async () => {
        seen.push({ screen: t.screens().at(-1) ?? "", calls: h.calls.length });
        return key();
      };
      await h.run(FIRST, { term: t, ...runner(h, []) }).catch(() => undefined);
      for (let i = 1; i < seen.length; i++) {
        const a = seen[i - 1]!;
        const b = seen[i]!;
        // Enter on check again, and the same screen back (or the guard's note) with nothing run between: behold could have moved and did not.
        const again = /\[Enter\] check again/.test(a.screen);
        const same = a.screen === b.screen || /came back unchanged/.test(b.screen);
        if (again && same && a.calls === b.calls) expect.fail(`${name}: back unchanged with nothing run:\n${b.screen}`);
      }
      expect(seen.length, name).toBeGreaterThan(0);
    }
  });

  it("keeps yes to the backend edit in all folders across a resume: a later run writes the edit with no screen", async () => {
    const h = harness();
    const ran: string[] = [];
    let t = scriptedTerm(["a", "q"]);
    await h.run(FIRST, { term: t, ...runner(h, ran) });
    expect(text(t)).toContain("[a] yes in all 2 folders");
    // Stopped before net's edit came up.
    expect(readFileSync(join(h.dir, "net", "main.tf"), "utf8")).not.toContain('backend "local" {}');
    t = scriptedTerm(["enter", "enter", "enter", "enter"]);
    await h.run([], { term: t, ...runner(h, ran) });
    expect(text(t)).not.toContain("Edit net/main.tf so");
    expect(readFileSync(join(h.dir, "net", "main.tf"), "utf8")).toContain('backend "local" {}');
  });

  it("the typed-yes screen says what b shows in its one line of keys", async () => {
    const h = harness({ overwrite: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write", ...OLD]);
    await h.run(["--answer", "overwrite.app.aws_ssm_parameter.k=overwrite"]);
    const t = scriptedTerm([{ line: "" }, "q"]);
    await h.run([], { term: t });
    const first = t.screens().find((x) => x.includes("Type yes"))!;
    expect(first.match(/shows this folder and what changes/g)).toHaveLength(1);
  });

  it("names the resource and what changes on an accept screen", () => {
    expect(changeAsk("aws_lambda_function.orders_handler", { attrs: ["filename", "source_code_hash", "publish"] })).toBe("terraform apply uploads the code of aws_lambda_function.orders_handler again from this repository.");
    expect(changeAsk("aws_sqs_queue.q", { attrs: ["visibility_timeout_seconds", "policy"], values: { visibility_timeout_seconds: { before: "30", after: "300" } } })).toBe("terraform apply changes aws_sqs_queue.q: visibility_timeout_seconds from 30 to 300, policy.");
    expect(changeAsk("aws_ssm_parameter.k", { attrs: ["value"], values: { value: { before: "(secret)", after: "(secret)" } } })).toBe("terraform apply changes aws_ssm_parameter.k: value (sensitive).");
  });

  it("wraps to the terminal's width, hanging under a list item, and lists Done's changed resources one per line", () => {
    const lines = wrapLine("  - aws_sns_topic_subscription.to_queue: confirmation_timeout_in_minutes, endpoint_auto_confirms, raw_message_delivery", 50);
    expect(lines.every((l) => l.length <= 50)).toBe(true);
    expect(lines[1]).toMatch(/^ {4}\S/);
    expect(wrapLine(asIs(`  cd app && terraform apply ${"x".repeat(120)}`), 50)).toHaveLength(1);
    // A sentence that ends one short of the width: its space does not fit, and the next word starts the next line, never glued on.
    const at = `${"a".repeat(38)} side by side.`;
    expect(wrapLine(`${at} 1 resource changed`, at.length + 1)).toEqual([at, "1 resource changed"]);
    expect(doneLines(['The second listing shows no change beyond the applies. The applies changed 2 resources. Changed in place: aws_lambda_function.h (filename, publish), aws_sns_topic_subscription.to_queue["a, b"] (endpoint_auto_confirms).'])).toEqual([
      "The second listing shows no change beyond the applies. The applies changed 2 resources.",
      "Changed in place:",
      "- aws_lambda_function.h (filename, publish)",
      '- aws_sns_topic_subscription.to_queue["a, b"] (endpoint_auto_confirms)',
    ]);
    // Items given as lines, indented unevenly: each at column 0 with "- ", wrapped lines hanging at 2.
    const items = doneLines(["Changed in place:", "- aws_sns_topic_subscription.a (confirmation_timeout_in_minutes)", "  - aws_lambda_function.orders_handler (filename, last_modified, publish, source_code_hash)"]);
    expect(items.slice(1)).toEqual(["- aws_sns_topic_subscription.a (confirmation_timeout_in_minutes)", "- aws_lambda_function.orders_handler (filename, last_modified, publish, source_code_hash)"]);
    const wrapped = wrapLine(items[2]!, 50);
    expect(wrapped[0]).toMatch(/^- /);
    expect(wrapped.slice(1).every((l) => /^ {2}\S/.test(l))).toBe(true);
    expect(doneLines(["Nothing in your account changed."])).toEqual(["Nothing in your account changed."]);
  });

  it("never leaves without a word: an engine call that throws ends below the last screen with the reason, the error file and the resume line", async () => {
    const h = harness();
    const t = scriptedTerm(["enter"], { live: true });
    const base = h.io().intercept!;
    const r = await h.run([], { term: t, intercept: (p, i) => (p.startsWith("/api/cold-start/run") ? Promise.reject(new Error("the engine went away")) : base(p, i)) });
    expect(r.code).toBe(EXIT.failed);
    const out = t.out.join("");
    const at = out.lastIndexOf("behold stopped: the engine went away");
    expect(at).toBeGreaterThan(0);
    // Nothing clears the screen after the words.
    expect(out.slice(at)).not.toContain("\x1b[2J");
    expect(out.slice(at)).toMatch(/The full error is in \S+errors\/\S+\.log\.\nEverything so far is kept\. To go on: behold cold-start /);
    const log = h.cacheFiles().find((f) => /\/errors\/.+\.log$/.test(f))!;
    expect(readFileSync(log, "utf8")).toContain("the engine went away");
  });

  it("says why when the input closes at the first question, and leaves the screen in place", async () => {
    const h = harness();
    const t = scriptedTerm([], { live: true, eof: "The terminal's input closed." });
    t.closed = "The terminal's input closed.";
    const r = await h.run([], { term: t });
    expect(r.code).toBe(EXIT.usage);
    const out = t.out.join("");
    const at = out.lastIndexOf("Stopped: the terminal closed.");
    expect(at).toBeGreaterThan(out.lastIndexOf("Where does the new state go?"));
    expect(out.slice(at)).not.toContain("\x1b[2J");
    expect(out.slice(at)).toContain("Everything so far is kept. To go on: behold cold-start ");
  });

  it("a check that stopped on a provider's sign-in runs again once a sign-in setting is added, and check again with nothing changed runs it once more and says it came back unchanged", async () => {
    const h = harness({ providerCreds: "KUBE_CONFIG_PATH" });
    const checks = () => h.calls.filter((c) => c.cwd.endsWith("/app") && c.args.some((a) => a.includes("live-check"))).length;
    const stop = (x: string) => x.includes("names no credentials here");
    // The first start: the check of app stops on the provider's sign-in.
    const t1 = scriptedTerm(["enter", "q"]);
    await h.run([], { term: t1 });
    expect(t1.screens().filter(stop).length, t1.out.join("")).toBe(1);
    const first = checks();
    expect(first).toBeGreaterThan(0);
    // Check again with nothing changed: one more engine check, and the screen says it came back unchanged.
    let atStop = -1;
    const t2 = scriptedTerm([() => (atStop = checks()), "enter", "q"]);
    await h.run([], { term: t2 });
    expect(atStop, t2.out.join("")).toBe(first);
    expect(checks(), t2.out.join("")).toBe(first + 1);
    const shown = t2.screens().filter(stop);
    expect(shown.length, t2.out.join("")).toBe(2);
    expect(shown[1]!.replace(/\s+/g, " ")).toContain("This came back unchanged.");
    // The same start with the sign-in setting added: the check runs again and the stop is gone.
    const before = checks();
    const kube = join(h.base, "kubeconfig");
    writeFileSync(kube, "apiVersion: v1\n");
    const t3 = scriptedTerm(["enter", "enter", "enter", "q"], { eof: "end" });
    await h.run([], { term: t3, env: { ...h.io().env, KUBE_CONFIG_PATH: kube } }).catch(() => undefined);
    expect(checks(), t3.out.join("")).toBe(before + 1);
    expect(t3.screens().filter(stop), t3.out.join("")).toEqual([]);
  });

  it("a stop that comes back unchanged after check again says so the second time, and offers to stop", async () => {
    const Q = "aws_sqs_queue.jobs";
    const h = harness({ report: { net: () => ({ cannot_tell: [{ address: Q, type: "aws_sqs_queue", kinds: ["AWS::SQS::Queue"], reason: "r" }], unobserved_kinds: [{ listed_type: "AWS::SQS::Queue", location: "us-east-1", verdict: "denied", detail: "AccessDenied" }] }) } });
    await h.run(FIRST);
    const t = scriptedTerm(["enter", "enter", "s"]);
    const r = await h.run([], { term: t });
    const screens = t.screens().filter((x) => x.includes("aws_sqs_queue.jobs: the listing could not read"));
    expect(screens.length).toBeGreaterThanOrEqual(2);
    // Every showing offers a way to stop; the later ones also say what behold needs.
    expect(screens[0]).not.toContain("came back unchanged");
    expect(screens[0]).toContain("[s] stop here, keep everything");
    expect(screens.at(-1)!.replace(/\s+/g, " ")).toContain("This came back unchanged. behold goes on once what it names above is done. Until then check again shows this screen.");
    expect(screens.at(-1)).toContain("[s] stop here, keep everything");
    expect(r.code).toBe(EXIT.hold);
    expect(t.out.join("")).toContain("Stopped: you chose to stop here.\nStill to do: aws_sqs_queue.jobs: the listing could not read");
  });

  it("without credentials shows how to sign in, asks nothing, and q says why", async () => {
    const h = harness({ identity: "" });
    const t = scriptedTerm(["q"]);
    const r = await h.run([], { term: t });
    // The key is the stop, as on every screen: exit 4, and the blocker after it.
    expect(r.code).toBe(EXIT.hold);
    const out = t.out.join("");
    expect(out).toContain("Sign in to AWS in this shell (aws sso login, or set AWS_PROFILE).\n");
    expect(out).not.toMatch(/, then\n/);
    expect(out).toMatch(/› 1  check again \(recommended\)/);
    expect(out).toContain("Stopped: you pressed q.\nStill to do: behold could not read which account your credentials are for");
  });

  it("a real terminal's key fails once its input ends, and gives raw mode back", async () => {
    const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: (on: boolean) => ((raw = on), input) }) as unknown as NodeJS.ReadStream;
    let raw = false;
    const output = Object.assign(new PassThrough(), { isTTY: true, columns: 80 }) as unknown as NodeJS.WriteStream;
    const t = realTerm(input, output, {});
    const k = t.key();
    expect(raw).toBe(true);
    (input as unknown as PassThrough).end();
    await expect(k).rejects.toThrow("The terminal's input closed.");
    expect(t.closed).toBe("The terminal's input closed.");
    await expect(t.key()).rejects.toThrow("The terminal's input closed.");
    t.close!();
    expect(raw).toBe(false);
  });

  it("leaves the Done screen in place at the finish, with no clear after it", async () => {
    const h = harness();
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", "enter", "enter", "enter", "enter"], { live: true });
    const r = await h.run([], { term: t, ...runner(h, ran) });
    expect(r.code).toBe(EXIT.recovered);
    const out = t.out.join("");
    const done = out.lastIndexOf("[o] open the report");
    expect(done).toBeGreaterThan(0);
    expect(out.slice(done)).not.toContain("\x1b[2J");
    expect(out.trimEnd().endsWith("Recovered.")).toBe(true);
  });

  it("fits a row of keys: long labels shortened first, then spread evenly, never broken inside a key", () => {
    const row = ["[Enter] yes", "[s] skip", "[a] yes to every read that points at recovered state", "[v] view in behold", "[?] more", "[q] stop"];
    expect(keyRow(row, 110)).toEqual(["[Enter] yes   [s] skip   [a] yes to all such reads   [v] view in behold   [?] more   [q] stop"]);
    const narrow = keyRow(row, 60);
    expect(narrow).toEqual(["[Enter] yes   [s] skip   [a] yes to all such reads", "[v] view in behold   [?] more   [q] stop"]);
    for (const l of narrow) expect(l.length).toBeLessThanOrEqual(60);
  });

  it("writes every key's verb in lower case", async () => {
    const t = scriptedTerm(["enter"]);
    await menu(t, { steps: [], folders: { done: 0, total: 0 } }, { question: "Q?", keys: [{ key: "enter", label: "Accept it", value: "a" }] });
    expect(t.out.join("")).toContain("[Enter] accept it");
  });

  it("names what the header counts: folders, or deployments once a folder has several", () => {
    const t = scriptedTerm([]);
    expect(headerLine(t, { steps: [], folders: { done: 0, total: 7 } })).toContain("0 of 7 folders");
    expect(headerLine(t, { steps: [], folders: { done: 0, total: 8 }, noun: "deployment" })).toContain("0 of 8 deployments");
  });

  it("offers a run from the plan's counts only: none for an add, a destroy or counts not read", () => {
    const u = { key: "app", dir: "app", label: "app" } as never;
    expect(planOffer({ counts: { import: 2, add: 0, change: 0, destroy: 0 } }, "cd app && terraform apply p", "p", 1, u)?.kind).toBe("imports");
    expect(planOffer({ counts: { import: 2, add: 0, change: 1, destroy: 0 }, updates: [{ address: "aws_s3_bucket.b" }] }, "l", "p", 1, u)).toMatchObject({ kind: "changes", effect: expect.stringContaining("aws_s3_bucket.b") });
    expect(planOffer({ counts: { import: 2, add: 1, change: 0, destroy: 0 } }, "l", "p", 1, u)).toBeUndefined();
    // Every update one the apply records in state with no provider call: Enter, as an import-only plan. Not so for any other update.
    expect(planOffer({ counts: { import: 2, add: 0, change: 1, destroy: 0 }, allQuiet: true, quietLine: "1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider.", updates: [{ address: "aws_sqs_queue.q" }] }, "l", "p", 1, u)).toMatchObject({ kind: "imports", effect: "This writes the state file and calls no provider. 1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider." });
    // Every update keeps its values while the provider's update runs: the person's typed yes, said so.
    expect(planOffer({ counts: { import: 2, add: 0, change: 1, destroy: 0 }, allQuiet: false, quiet: [{ address: "aws_sqs_queue.q" }], quietLine: "1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.", updates: [{ address: "aws_sqs_queue.q" }] }, "l", "p", 1, u)).toMatchObject({ kind: "changes", effect: "This writes the state. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time." });
    expect(planOffer({ counts: { import: 2, add: 0, change: 2, destroy: 0 }, allQuiet: false, updates: [{ address: "a.b" }, { address: "c.d" }] }, "l", "p", 1, u)?.kind).toBe("changes");
    expect(planOffer({ counts: { import: 2, add: 1, change: 1, destroy: 0 }, allQuiet: true }, "l", "p", 1, u)).toBeUndefined();
    expect(planOffer({ counts: { import: 2, add: 0, change: 0, destroy: 1 } }, "l", "p", 1, u)).toBeUndefined();
    expect(planOffer({}, "l", "p", 1, u)).toBeUndefined();
    expect(planOffer({ counts: { import: 1, add: 0, change: 0, destroy: 0 } }, "l", "", 1, u)).toBeUndefined();
  });

  it("never offers a plan that adds a resource: the add is a question to set its block aside, and nothing runs", async () => {
    const h = harness({ planAdds: { app: ["aws_sqs_queue.x"] } });
    writeFileSync(join(h.dir, "app", "q.tf"), 'resource "aws_sqs_queue" "x" {}\n');
    const ran: string[] = [];
    const t = scriptedTerm(["enter", "enter", "?", "q"]);
    await h.run([], { term: t, ...runner(h, ran) });
    const out = text(t);
    expect(out).toContain("The plan would make aws_sqs_queue.x.");
    expect(out).toContain("match it now");
    expect(out).not.toContain("[Enter] run the apply");
    expect(ran).toEqual([]);
  });

  it("without a terminal, with --plain, --json or --answer, prints as before and never runs an apply", async () => {
    const before = harness();
    const plain = (await before.run(FIRST)).out;
    for (const extra of [["--plain"], ["--json"], ["--answer", "leave-out.net=done"]]) {
      const h = harness();
      const ran: string[] = [];
      const t = scriptedTerm([]);
      const r = await h.run([...FIRST, ...extra], { term: t, ...runner(h, ran) });
      expect(t.out, extra.join(" ")).toEqual([]);
      expect(ran).toEqual([]);
      if (extra[0] === "--plain") expect(r.out.split(h.dir).join("<dir>")).toBe(plain.split(before.dir).join("<dir>"));
    }
    // To its apply stop, without a terminal: the line is printed, nothing runs it.
    const h = harness();
    const ran: string[] = [];
    await h.run(FIRST, runner(h, ran));
    const r = await h.run(["--answer", "backend.app=write", ...OLD], runner(h, ran));
    expect(r.code).toBe(EXIT.apply);
    expect(ran).toEqual([]);
  });

  it("q stops with the one resume line, and the next run opens where it stopped", async () => {
    const h = harness();
    const t = scriptedTerm(["enter", "q"]);
    const r = await h.run([], { term: t, invoked: "/opt/long/path/behold" });
    expect(r.code).toBe(EXIT.hold);
    const out = text(t);
    expect(out).toContain(`Stopped: you pressed q.\nEverything so far is kept. To go on: /opt/long/path/behold cold-start ${h.dir}`);
    expect(out.match(/\/opt\/long\/path/g)).toHaveLength(1);
    const again = scriptedTerm(["q"]);
    await h.run([], { term: again });
    const first = again.screens().find((x) => x.startsWith("Cold Start"))!;
    expect(first).toContain("Edit app/main.tf so");
    expect(first).not.toContain("Recover these?");
  });

  it("each hold shape: pick one, diff with yes to all, typed value; no checklist about the old backend", async () => {
    // Pick one: the number picks; the recommended or first is marked.
    let h = harness({ ambiguous: { net: "aws_vpc.main" } });
    let t = scriptedTerm(["?", "3", "q"]);
    await h.run(FIRST, { term: t });
    // Two listed candidates and no engine word for either: leaving it out is marked, first.
    expect(text(t)).toContain("› 1  Leave it out: it stays out of the state (recommended)\n  2  vpc-a\n  3  vpc-b");
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).toContain('"id":"vpc-b"');
    // A diff: [a] yes to all of its kind in the stop, after the first.
    h = harness({ module: "two" });
    t = scriptedTerm(["a", "q"]);
    await h.run(FIRST, { term: t });
    expect(text(t)).toContain("[Enter] yes   [s] skip   [a] yes to all 2   [l] list the folders");
    expect(readFileSync(join(h.dir, "app", "mod.tf"), "utf8").match(/source\s+= "\.\.\/modules\/queue"/g)).toHaveLength(2);
    // No checklist: the old backend is a line at the first apply.
    h = harness();
    t = scriptedTerm(["enter", "q"]);
    await h.run(FIRST, { term: t });
    expect(text(t)).not.toContain("Tick each line");
    expect(readFileSync(h.cacheFiles().find((f) => f.endsWith("_cli-answers.jsonl"))!, "utf8")).not.toContain("old-service");
  });

  it("reads a secret with echo off and never prints it", async () => {
    const h = harness({ needs: { app: [{ name: "token", secret: true }], net: [{ name: "env" }] } });
    // The engine cannot read it back here: the prompt comes first, with no read-back choice to preselect.
    const t = scriptedTerm([{ line: "SEKRET-42" }, "2", { line: "prod" }, "q"]);
    await h.run(FIRST, { term: t });
    const out = text(t);
    expect(out).not.toContain("Read it back");
    expect(out).toContain("token: ");
    expect(out).toContain("It is read with echo off, kept in memory only, and never printed.");
    expect(out).toContain("env: prod");
    expect(out).toContain("Edit app/main.tf so");
    for (const f of [...h.cacheFiles(), join(h.dir, "app", "main.tf")]) expect(readFileSync(f, "utf8"), f).not.toContain("SEKRET-42");
    expect(out).not.toContain("SEKRET-42");
  });
});

describe("behold cold-start: values it finds before asking", () => {
  const text = (t: ReturnType<typeof scriptedTerm>) => t.out.join("");
  /** env from net's two variables files, a workspace name app reads and net's validation. */
  const envRepo = (h: ReturnType<typeof harness>) => {
    writeFileSync(join(h.dir, "net", "vars.tf"), 'variable "env" {\n  type = string\n  validation {\n    condition     = contains(["prod", "stage", "dev"], var.env)\n    error_message = "x"\n  }\n}\nlocals {\n  ws = "net-${var.env}"\n}\n');
    writeFileSync(join(h.dir, "net", "prod.tfvars"), 'env = "prod"\n');
    writeFileSync(join(h.dir, "net", "stage.tfvars"), 'env = "stage"\n');
    writeFileSync(join(h.dir, "app", "remote.tf"), 'data "terraform_remote_state" "net" {\n  backend = "remote"\n  config = {\n    workspaces = {\n      name = "net-prod"\n    }\n  }\n}\n');
  };

  it("offers env from the workspace name, the variables files and the validation; the line to paste carries the one the evidence names", async () => {
    const h = harness({ needs: { net: [{ name: "env" }] } });
    envRepo(h);
    const r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("net needs env. Found prod from the workspace name net-prod, in net/prod.tfvars, allowed by its validation.");
    expect(r.out).toContain("Found: prod (from the workspace name net-prod, in net/prod.tfvars, allowed by its validation), stage (in net/stage.tfvars, allowed by its validation), dev (allowed by its validation).");
    expect(r.out).toContain("--var env=prod");
    const s = await h.json(["--status"]);
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.env");
    expect(hold.candidates.map((c: { value: string }) => c.value)).toEqual(["prod", "stage", "dev"]);
    expect(hold.candidates[1]).toEqual({ value: "stage", source: "in net/stage.tfvars, allowed by its validation" });
  });

  // INTENTIUS/behold#1274: the account id set in this shell is taken for the variable, never asked.
  it("takes the account variable from the shell's setting for a variable a resource gives as its account argument", async () => {
    const ID = "0000000000000000000000000000000a";
    const h = harness({ needs: { net: [{ name: "account_id" }] } });
    writeFileSync(join(h.dir, "net", "vars.tf"), 'variable "account_id" {\n  type = string\n}\nresource "cloudflare_record" "r" {\n  account_id = var.account_id\n}\n');
    const r = await h.run(FIRST, { env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CLOUDFLARE_ACCOUNT_ID: ID } });
    expect(r.out).not.toContain("--var account_id=");
    expect(r.err).toContain(`var.account_id is ${ID}, from CLOUDFLARE_ACCOUNT_ID in this shell.`);
    // Passed to the runs as the variable, as an answer is.
    expect(h.runEnvs.some((x) => x.cwd.endsWith("/net") && x.env.TF_VAR_account_id === ID)).toBe(true);
    const s = await h.json(["--status"], { env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CLOUDFLARE_ACCOUNT_ID: ID } });
    expect(s.doc.values).toEqual(expect.arrayContaining([{ name: "account_id", value: ID, source: "CLOUDFLARE_ACCOUNT_ID in this shell" }]));
  });

  // The Cloudflare walk: the account id from the shell stays out of terraform.tfvars; Done's plan line names the setting, not the value.
  it("in the wizard: a scope value from the shell's setting is not written to terraform.tfvars, and Done exports it from that setting", async () => {
    const ID = "0000000000000000000000000000000a";
    const h = harness({ needs: { net: [{ name: "account_id" }, { name: "zone" }] } });
    writeFileSync(join(h.dir, "net", "vars.tf"), 'variable "account_id" {\n  type = string\n}\nvariable "zone" {\n  type = string\n}\nresource "cloudflare_record" "r" {\n  account_id = var.account_id\n  name       = var.zone\n}\n');
    const t = autoTerm(120);
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CLOUDFLARE_ACCOUNT_ID: ID };
    const r = await h.run([...FIRST, "--var", "zone=example.com"], { env, term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    const vars = readFileSync(join(h.dir, "net", "terraform.tfvars"), "utf8");
    expect(vars).toContain('zone = "example.com"');
    expect(vars).not.toContain("account_id");
    expect(vars).not.toContain(ID);
    const done = (screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "").replace(/\s+/g, " ");
    expect(done).toContain("Set TF_VAR_account_id from CLOUDFLARE_ACCOUNT_ID first. This recovery took var.account_id from CLOUDFLARE_ACCOUNT_ID in this shell: export TF_VAR_account_id=$CLOUDFLARE_ACCOUNT_ID");
    expect(done).not.toContain(ID);
  });

  it("the wizard's env picker: each candidate with where, prod preselected, type another value last; the report keeps the source", async () => {
    const h = harness({ needs: { net: [{ name: "env" }] } });
    envRepo(h);
    const t = scriptedTerm(["enter", "q"]);
    await h.run(FIRST, { term: t });
    const out = text(t);
    expect(out).toContain("net needs env. Found prod from the workspace name net-prod");
    expect(out).toMatch(/› 1 {2}use prod \(recommended\) {2}from the workspace name net-prod[\s\S]*?\n {2}2 {2}stage {2}in net\/stage\.tfvars[^\n]*\n {2}3 {2}dev {2}allowed by its validation\n {2}4 {2}type another value/);
    const s = await h.json(["--status"]);
    expect(s.doc.values).toEqual([{ name: "env", value: "prod", source: "the workspace name net-prod, in net/prod.tfvars, allowed by its validation" }]);
  });

  it("two values with nothing to tell them apart: both offered, none preselected", async () => {
    const h = harness({ needs: { net: [{ name: "env" }] } });
    writeFileSync(join(h.dir, "net", "prod.tfvars"), 'env = "prod"\n');
    writeFileSync(join(h.dir, "net", "stage.tfvars"), 'env = "stage"\n');
    const r = await h.run(FIRST);
    expect(r.out).toContain("net needs env. Choose a value.");
    expect(r.out).toContain("--var 'env=<value>'");
    const t = scriptedTerm(["enter", "enter", "2", "q"]);
    await h.run(FIRST, { term: t });
    expect(text(t)).toContain("  1  prod  in net/prod.tfvars\n  2  stage  in net/stage.tfvars\n  3  type another value");
    expect(text(t)).not.toContain("› 1  prod");
  });

  it("a bool: true and false, none preselected", async () => {
    const h = harness({ needs: { net: [{ name: "flag" }] } });
    writeFileSync(join(h.dir, "net", "vars.tf"), 'variable "flag" {\n  type = bool\n}\n');
    const s = await h.json(FIRST);
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.flag");
    expect(hold.candidates).toEqual([
      { value: "true", source: "its type is bool" },
      { value: "false", source: "its type is bool" },
    ]);
    expect(hold.answer).toBe("--var 'flag=<value>'");
  });

  it("no candidates: the value is typed, as before", async () => {
    const h = harness({ needs: { net: [{ name: "env" }] } });
    const t = scriptedTerm([{ line: "prod" }, "q"]);
    await h.run(FIRST, { term: t });
    expect(text(t)).toContain("env: prod");
    expect(text(t)).not.toContain("type another value");
  });

  it("a secret is never looked for: no candidates on its hold", async () => {
    const h = harness({ needs: { net: [{ name: "token", secret: true }] } });
    writeFileSync(join(h.dir, "net", "prod.tfvars"), 'token = "SEKRET-1"\n');
    const s = await h.json(FIRST);
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.token");
    expect(hold.candidates).toBeUndefined();
    expect(s.out).not.toContain("SEKRET-1");
  });

  it("an 8-folder shape: env from names, vpc_cidr from the CI log, one screen for both, nothing typed", async () => {
    const more = ["data", "identity", "messaging", "notifications", "observability", "edge"];
    const needs = Object.fromEntries(["net", "app", ...more].map((r) => [r, [{ name: "env" }, ...(r === "net" ? [{ name: "vpc_cidr" }] : [])]]));
    const h = harness({ more, needs });
    for (const r of ["net", "app", ...more]) writeFileSync(join(h.dir, r, "name.tf"), `locals {\n  name = "qfl-\${var.env}"\n}\n`);
    writeFileSync(join(h.dir, "net", "vpc.tf"), 'resource "aws_vpc" "x" {\n  cidr_block = var.vpc_cidr\n}\n');
    writeFileSync(join(h.dir, "app", "remote.tf"), 'data "terraform_remote_state" "net" {\n  config = {\n    workspaces = {\n      name = "qfl-prod"\n    }\n  }\n}\n');
    const log = join(h.dir, "..", "ci.log");
    writeFileSync(log, '  # aws_vpc.x will be created\n  + resource "aws_vpc" "x" {\n      + cidr_block = "10.42.0.0/16"\n    }\n\nPlan: 1 to add, 0 to change, 0 to destroy.\n');
    const t = scriptedTerm(["enter", "q"]);
    await h.run([...FIRST, "--log", log], { term: t });
    const out = text(t);
    expect(out).toContain("Use these values?");
    expect(out).toMatch(/ {2}env = prod {2}\(workspace name qfl-prod\)\n {2}vpc_cidr = 10\.42\.0\.0\/16 {2}\(CI log\)/);
    expect(out).toContain("[Enter] yes   [e] change one");
    expect(out).not.toMatch(/env: |vpc_cidr: /);
    const s = await h.json(["--status", "--log", log]);
    expect(s.doc.holds.some((x: { code: string }) => /^value\./.test(x.code))).toBe(false);
  });

  it("the state bucket picker: the buckets newest first with their regions; one that holds objects under the prefix says so", async () => {
    const h = harness();
    const calls: string[] = [];
    const aws = (args: string[]) => {
      calls.push(args.slice(0, 2).join(" "));
      if (args[1] === "list-buckets") return { status: 0, stdout: JSON.stringify({ Buckets: [{ Name: "old-state", CreationDate: "2025-01-01T00:00:00Z", BucketRegion: "us-east-1" }, { Name: "new-state", CreationDate: "2026-11-01T00:00:00Z", BucketRegion: "us-east-2" }, { Name: "estate-data", CreationDate: "2026-12-01T00:00:00Z", BucketRegion: "us-east-1" }] }) };
      if (args[1] === "get-bucket-versioning") return { status: 0, stdout: JSON.stringify(args[3] === "new-state" ? { Status: "Enabled" } : {}) };
      if (args[1] === "list-objects-v2") return { status: 0, stdout: JSON.stringify({ KeyCount: args[3] === "old-state" ? 3 : 0 }) };
      return { status: 1, stdout: "" };
    };
    // The estate's own bucket, named in its code: never offered as a home for state.
    writeFileSync(join(h.dir, "app", "data.tf"), 'resource "aws_s3_bucket" "d" {\n  bucket = "estate-data"\n}\n');
    const t = scriptedTerm(["2", "q"]);
    await h.run(["--account", ACCT, "--regions", "us-east-1", ...CUT], { term: t, aws });
    const out = text(t);
    expect(out).toContain("Which bucket holds the state?");
    expect(out).toContain("  1  new-state  us-east-2, made 2026-11-01\n  2  old-state  us-east-1, made 2025-01-01, versioning off, already holds objects under repo/\n  3  type another bucket");
    expect(out).not.toContain("› 1  new-state");
    for (const c of calls) expect(c).toMatch(/^s3api (list-buckets|list-objects-v2|get-bucket-versioning)$/);
  });

  it("a value only a matched resource gives: Match runs without it, then the live argument is offered", async () => {
    const h = harness({ needs: { net: [{ name: "vpc_cidr" }] } });
    writeFileSync(join(h.dir, "net", "main.tf"), readFileSync(join(h.dir, "net", "main.tf"), "utf8").replace('resource "aws_vpc" "main" {}', 'resource "aws_vpc" "main" {\n  cidr_block = var.vpc_cidr\n}'));
    const idx = join(h.dir, "..", "data", "behold", "index", "cloud", "aws", ACCT, "d");
    mkdirSync(idx, { recursive: true });
    writeFileSync(join(idx, "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [{ id: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-net`, kind: "AWS::EC2::VPC", attrs: {}, listedType: "AWS::EC2::VPC", nativeId: "vpc-net", location: "us-east-1" }] } }));
    const reads: string[] = [];
    const aws = (args: string[]) => {
      reads.push(args.slice(0, 2).join(" "));
      return args[0] === "cloudcontrol" ? { status: 0, stdout: JSON.stringify({ ResourceDescription: { Properties: JSON.stringify({ CidrBlock: "10.9.0.0/16" }) } }) } : { status: 1, stdout: "" };
    };
    const r = await h.run(FIRST, { aws });
    expect(r.out).toContain("net needs vpc_cidr. Found 10.9.0.0/16 on the live aws_vpc.main.");
    expect(r.out).toContain("--var vpc_cidr=10.9.0.0/16");
    // Match ran first: the question came after it.
    expect(existsSync(join(h.dir, "net", "pairs.jsonl"))).toBe(true);
    expect(reads).toEqual(["cloudcontrol get-resource"]);
  });

  it("a rule whose id reads a value Match left for later: the live value is offered first, pairing renders the id, and no hand screen or typed value comes", async () => {
    const needs = { net: [{ name: "env" }, { name: "vpc_cidr" }] };
    const sg = "sg-00000000000000001";
    // The listing holds no rule of this kind: the rule that reads var.vpc_cidr is not listed until the value comes, then its id renders from the code.
    const pairsOf = (env: NodeJS.ProcessEnv) => [
      { address: "aws_security_group_rule.https_out", id: `${sg}_egress_tcp_443_443_0.0.0.0/0`, from: "config" },
      ...(env.TF_VAR_vpc_cidr ? [{ address: "aws_security_group_rule.postgres_in", id: `${sg}_ingress_tcp_5432_5432_${env.TF_VAR_vpc_cidr}`, from: "config" }] : []),
    ];
    const h = harness({
      needs,
      report: {
        net: (_hand, env) => ({
          pairs: pairsOf(env),
          ...(env.TF_VAR_vpc_cidr ? {} : { unpaired: [{ address: "aws_security_group_rule.postgres_in", type: "aws_security_group_rule", status: "not_listed" }] }),
        }),
      },
    });
    envRepo(h);
    writeFileSync(join(h.dir, "net", "main.tf"), readFileSync(join(h.dir, "net", "main.tf"), "utf8").replace('resource "aws_vpc" "main" {}', 'resource "aws_vpc" "main" {\n  cidr_block = var.vpc_cidr\n}'));
    writeFileSync(
      join(h.dir, "net", "rules.tf"),
      [
        'variable "vpc_cidr" {\n  type = string\n}\n',
        'resource "aws_security_group_rule" "postgres_in" {\n  type        = "ingress"\n  protocol    = "tcp"\n  from_port   = 5432\n  to_port     = 5432\n  cidr_blocks = [var.vpc_cidr]\n}\n',
        'resource "aws_security_group_rule" "https_out" {\n  type        = "egress"\n  protocol    = "tcp"\n  from_port   = 443\n  to_port     = 443\n  cidr_blocks = ["0.0.0.0/0"]\n}\n',
      ].join("\n"),
    );
    const idx = join(h.dir, "..", "data", "behold", "index", "cloud", "aws", ACCT, "d");
    mkdirSync(idx, { recursive: true });
    writeFileSync(join(idx, "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [{ id: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-net`, kind: "AWS::EC2::VPC", attrs: { VpcId: "vpc-net" }, listedType: "AWS::EC2::VPC", nativeId: "vpc-net", location: "us-east-1" }] } }));
    const aws = (args: string[]) => (args[0] === "cloudcontrol" ? { status: 0, stdout: JSON.stringify({ ResourceDescription: { Properties: JSON.stringify({ VpcId: "vpc-net", CidrBlock: "10.42.0.0/16" }) } }) } : { status: 1, stdout: "" });
    // env, vpc_cidr, the backend edit, then the apply screen: four keys, no typed line.
    const t = scriptedTerm(["enter", "enter", "enter", "q"]);
    const r = await h.run(FIRST, { term: t, aws });
    expect(t.left()).toBe(0);
    const out = text(t);
    const screens = t.screens();
    // No hand screen, no stop, and nothing typed: every answer was a key.
    expect(out).not.toContain("the listing does not hold this kind of resource");
    expect(out).not.toContain("Type its import id");
    expect(out).not.toContain("has no value");
    expect(out).not.toMatch(/vpc_cidr: |env: /);
    // The value Match left for later is offered from the live VPC, before any question about the rule.
    expect(out).toContain("net needs vpc_cidr. Found 10.42.0.0/16 on the live aws_vpc.main.");
    // The rule's id rendered from the code once the value came: its pairs line is from the configuration.
    const pairs = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8");
    expect(pairs).toContain(`{"address":"aws_security_group_rule.postgres_in","id":"${sg}_ingress_tcp_5432_5432_10.42.0.0/16","from":"config"}`);
    expect(pairs).not.toContain('"from":"hand"');
    // net reached its plan: the last screen is its apply.
    expect(screens[screens.length - 1]).toMatch(/net: Ready: 1 to import/);
    expect(r.code).toBe(EXIT.apply);
  });

  /** net's vpc_cidr has no default and no find before Match; a list of it alone is an argument of net's own aws_vpc.main. `attrs`: what the listing holds for that VPC. */
  const heldInList = (h: ReturnType<typeof harness>, attrs: Record<string, unknown>) => {
    writeFileSync(join(h.dir, "net", "main.tf"), readFileSync(join(h.dir, "net", "main.tf"), "utf8").replace('resource "aws_vpc" "main" {}', 'resource "aws_vpc" "main" {\n  address_space = [var.vpc_cidr]\n}'));
    writeFileSync(join(h.dir, "net", "vars.tf"), 'variable "vpc_cidr" {\n  type = string\n}\n');
    const idx = join(h.dir, "..", "data", "behold", "index", "cloud", "aws", ACCT, "d");
    mkdirSync(idx, { recursive: true });
    writeFileSync(join(idx, "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [{ id: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-net`, kind: "AWS::EC2::VPC", attrs, listedType: "AWS::EC2::VPC", nativeId: "vpc-net", location: "us-east-1" }] } }));
  };
  const noCloudRead = () => ({ status: 1, stdout: "" });
  const applies = (h: ReturnType<typeof harness>, ran: string[]) => ({
    runLine: async (line: string, _cwd: string, _env: NodeJS.ProcessEnv, on: (l: string) => void) => {
      ran.push(line);
      on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.");
      h.apply(/cd (\w+)/.exec(line)![1]!);
      return 0;
    },
    openUrl: () => undefined,
    copy: () => true,
  });
  const pairRuns = (h: ReturnType<typeof harness>, root: string) => h.calls.filter((c) => c.cwd.endsWith(`/${root}`) && c.args.some((a) => a.startsWith("-pair-out="))).length;

  it("a value a list argument of its own folder holds: Check lets Match run, then the live value is marked, asked once, and Enter reaches Done", async () => {
    const h = harness({ needs: { net: [{ name: "vpc_cidr" }] } });
    heldInList(h, { properties: { addressSpace: { addressPrefixes: ["10.42.0.0/16"] } } });
    const ran: string[] = [];
    const t = scriptedTerm(Array.from({ length: 12 }, () => "enter"));
    const r = await h.run(FIRST, { term: t, aws: noCloudRead, ...applies(h, ran) });
    const screens = t.screens();
    const show = screens.map((x, i) => `===== ${i}\n${x}`).join("\n");
    expect(show).not.toContain("net needs a value for vpc_cidr.");
    expect(show).not.toContain("Nothing moves on until");
    expect(text(t)).not.toMatch(/vpc_cidr: /);
    const asked = screens.map((x, i) => (x.includes("net needs vpc_cidr. Found 10.42.0.0/16 on the live aws_vpc.main.") ? i : -1)).filter((i) => i >= 0);
    expect(asked, show).toHaveLength(1);
    expect(screens[asked[0]!], show).toContain("use 10.42.0.0/16 (recommended)");
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).toContain('"aws_vpc.main"');
    expect(ran.map((l) => /cd (\w+)/.exec(l)![1]).sort(), show).toEqual(["app", "net"]);
    expect(r.code, show).toBe(EXIT.recovered);
  });

  it("the same value with nothing on the live resource: asked after Match as a value to type, and s sets net aside while app goes on", async () => {
    const h = harness({ needs: { net: [{ name: "vpc_cidr" }] } });
    heldInList(h, {});
    const ran: string[] = [];
    // Skip net's value; app's backend edit and apply; net's question again, skipped again: that one is a stop.
    const t = scriptedTerm(["s", "enter", "enter", "s", "q"]);
    const r = await h.run(FIRST, { term: t, aws: noCloudRead, ...applies(h, ran) });
    const screens = t.screens();
    const show = screens.map((x, i) => `===== ${i}\n${x}`).join("\n");
    expect(t.left(), show).toBe(0);
    const asked = screens.map((x, i) => (x.includes("net needs a value for vpc_cidr.") ? i : -1)).filter((i) => i >= 0);
    const applied = screens.findIndex((x) => x.includes("app: Ready:"));
    expect(asked.length, show).toBeGreaterThan(1);
    expect(asked[0]!, show).toBeLessThan(applied);
    expect(asked[asked.length - 1]!, show).toBeGreaterThan(applied);
    // net was matched before its question came.
    expect(pairRuns(h, "net"), show).toBeGreaterThan(0);
    expect(ran.map((l) => /cd (\w+)/.exec(l)![1]), show).toEqual(["app"]);
    expect(screens.findIndex((x) => x.includes("Nothing moves on until")), show).toBeGreaterThan(applied);
    expect(r.code).toBe(EXIT.hold);
  });

  it("a value with a find before Match keeps its place at Check, even where a list argument holds it", async () => {
    const h = harness({ needs: { net: [{ name: "env" }] } });
    envRepo(h);
    writeFileSync(join(h.dir, "net", "main.tf"), readFileSync(join(h.dir, "net", "main.tf"), "utf8").replace('resource "aws_vpc" "main" {}', 'resource "aws_vpc" "main" {\n  tags_list = [var.env]\n}'));
    const r = await h.run(FIRST);
    expect(r.out).toContain("net needs env. Found prod from the workspace name net-prod");
    expect(pairRuns(h, "net")).toBe(0);
  });

  it("--status --json: before Match the value is not the question; once Match ran, the question carries the live value", async () => {
    const h = harness({ needs: { net: [{ name: "vpc_cidr" }] } });
    heldInList(h, { properties: { addressSpace: { addressPrefixes: ["10.42.0.0/16"] } } });
    const before = await h.json(["--status"]);
    expect((before.doc.holds ?? []).some((x: { code: string }) => x.code === "value.net.vpc_cidr")).toBe(false);
    const s = await h.json(FIRST, { aws: noCloudRead });
    expect(existsSync(join(h.dir, "net", "pairs.jsonl"))).toBe(true);
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.vpc_cidr");
    expect(hold.candidates).toEqual([{ value: "10.42.0.0/16", source: "on the live aws_vpc.main" }]);
    expect(hold.answer).toBe("--var vpc_cidr=10.42.0.0/16");
    const after = await h.json(["--status"], { aws: noCloudRead });
    expect(after.doc.holds.find((x: { code: string }) => x.code === "value.net.vpc_cidr").candidates[0].value).toBe("10.42.0.0/16");
  });
  /** The listing holds nothing for net's VPC; the engine reads vpc_cidr back from the live aws_vpc.main once it is paired, or refuses with error. */
  const readBackRepo = (o: { error?: string; secret?: boolean } = {}) => {
    const h = harness({ needs: { net: [{ name: "vpc_cidr", ...(o.secret ? { secret: true } : {}) }] }, held: { net: { name: "vpc_cidr", address: "aws_vpc.main", attribute: "address_space", value: "10.42.0.0/16", ...(o.error ? { error: o.error } : {}) } } });
    heldInList(h, {});
    return h;
  };
  const readPosts = (h: ReturnType<typeof harness>) => h.posts.filter((p) => p.path === "/api/cold-start/read-value" && p.body.variable === "vpc_cidr").length;

  it("a plain value the listing lacks: read back from the matched resource, asked once with it marked, and Enter alone reaches Done", async () => {
    const h = readBackRepo();
    const ran: string[] = [];
    const t = scriptedTerm(Array.from({ length: 12 }, () => "enter"));
    const r = await h.run(FIRST, { term: t, aws: noCloudRead, ...applies(h, ran) });
    const screens = t.screens();
    const show = screens.map((x, i) => `===== ${i}\n${x}`).join("\n");
    expect(show).not.toContain("net needs a value for vpc_cidr.");
    expect(text(t)).not.toMatch(/vpc_cidr: /);
    const asked = screens.map((x, i) => (x.includes("net needs vpc_cidr. Found 10.42.0.0/16 on the live aws_vpc.main, read back.") ? i : -1)).filter((i) => i >= 0);
    expect(asked, show).toHaveLength(1);
    expect(screens[asked[0]!], show).toContain("use 10.42.0.0/16 (recommended)");
    // One engine read for the match, however many passes the wizard makes.
    expect(readPosts(h), show).toBe(1);
    expect(ran.map((l) => /cd (\w+)/.exec(l)![1]).sort(), show).toEqual(["app", "net"]);
    expect(r.code, show).toBe(EXIT.recovered);
  });

  it("a value an output and module arguments read too: still read back after Match and offered marked", async () => {
    const h = readBackRepo();
    // The recovery walk's shape: a list argument of a paired resource holds the value, and an output and module arguments built from it read it as well.
    mkdirSync(join(h.dir, "modules", "subnet"), { recursive: true });
    writeFileSync(join(h.dir, "modules", "subnet", "main.tf"), 'variable "cidr" {\n  type = string\n}\nresource "aws_subnet" "s" {\n  cidr_block = var.cidr\n}\n');
    writeFileSync(
      join(h.dir, "net", "readers.tf"),
      'output "vpc_cidr" {\n  value = var.vpc_cidr\n}\nmodule "subnet_a" {\n  source = "../modules/subnet"\n  cidr   = cidrsubnet(var.vpc_cidr, 4, 0)\n}\nmodule "subnet_b" {\n  source = "../modules/subnet"\n  cidr   = cidrsubnet(var.vpc_cidr, 4, 1)\n}\n',
    );
    const s = await h.json(FIRST, { aws: noCloudRead });
    expect(existsSync(join(h.dir, "net", "pairs.jsonl"))).toBe(true);
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.vpc_cidr");
    expect(hold, JSON.stringify(s.doc.holds)).toBeTruthy();
    expect(hold.candidates).toEqual([{ value: "10.42.0.0/16", source: "on the live aws_vpc.main, read back" }]);
    expect(hold.answer).toBe("--var vpc_cidr=10.42.0.0/16");
    expect(readPosts(h)).toBe(1);
  });

  it("a read-back the engine refuses: the value to type, with the engine's reason under it", async () => {
    const why = "The code sets aws_vpc.main.address_space to a list holding the variable alone, and the live object holds 2 values there, so no one of them is the variable's.";
    const h = readBackRepo({ error: why });
    const t = scriptedTerm(["s", "enter", "enter", "s", "q"]);
    const r = await h.run(FIRST, { term: t, aws: noCloudRead, ...applies(h, []) });
    const screens = t.screens();
    const show = screens.map((x, i) => `===== ${i}\n${x}`).join("\n");
    const asked = screens.filter((x) => x.includes("net needs a value for vpc_cidr."));
    expect(asked.length, show).toBeGreaterThan(0);
    expect(asked[0]!.replace(/\s+/g, " "), show).toContain(why);
    expect(show).not.toContain("Fix the sign-in");
    expect(readPosts(h), show).toBe(1);
    expect(r.code).toBe(EXIT.hold);
  });

  it("a sensitive value is never read for a candidate: it keeps the secret's own question, and nothing of it is kept", async () => {
    const h = readBackRepo({ secret: true });
    const s = await h.json(FIRST, { aws: noCloudRead });
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.vpc_cidr");
    expect(hold.text).toBe("net needs the secret value of vpc_cidr.");
    expect(hold.candidates ?? []).toEqual([]);
    expect(JSON.stringify(s.doc)).not.toContain("10.42.0.0/16");
    expect(readPosts(h)).toBe(0);
    for (const f of h.cacheFiles()) expect(readFileSync(f).includes("10.42.0.0/16"), f).toBe(false);
  });

  it("--status --json: the read-back value is the question's candidate, the same after the run, and --status reads nothing again", async () => {
    const h = readBackRepo();
    const s = await h.json(FIRST, { aws: noCloudRead });
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "value.net.vpc_cidr");
    expect(hold.candidates).toEqual([{ value: "10.42.0.0/16", source: "on the live aws_vpc.main, read back" }]);
    expect(hold.answer).toBe("--var vpc_cidr=10.42.0.0/16");
    const reads = readPosts(h);
    const after = await h.json(["--status"], { aws: noCloudRead });
    expect(after.doc.holds.find((x: { code: string }) => x.code === "value.net.vpc_cidr").candidates).toEqual(hold.candidates);
    expect(readPosts(h)).toBe(reads);
  });
});

describe("behold cold-start: a folder whose names come from another folder's outputs", () => {
  const TOKEN = "partner-token-value-0000";
  const text = (t: ReturnType<typeof scriptedTerm>) => t.out.join("");
  /** app reads net's state; its parameter's id renders only once net's state is back, and that parameter holds app's sensitive variable. */
  function upstreamEstate() {
    const h = harness({
      reads: true,
      needs: { app: [{ name: "partner_token", secret: true }] },
      held: { app: { name: "partner_token", address: "aws_ssm_parameter.partner_token", value: TOKEN } },
      report: {
        app: () =>
          existsSync(join(h.dir, "net", "terraform.tfstate"))
            ? { pairs: [{ address: "aws_ssm_parameter.partner_token", id: "/net-outputs/partner-token", from: "config" }] }
            : { unpaired: [{ address: "aws_ssm_parameter.partner_token", type: "aws_ssm_parameter", status: "not_listed" }] },
      },
    });
    writeFileSync(join(h.dir, "app", "token.tf"), 'variable "partner_token" {\n  type      = string\n  sensitive = true\n}\n\nresource "aws_ssm_parameter" "partner_token" {\n  name  = local.vpc\n  value = var.partner_token\n}\n');
    return h;
  }
  const runner = (h: ReturnType<typeof harness>, ran: string[]) => ({
    runLine: async (line: string, _cwd: string, _env: NodeJS.ProcessEnv, on: (l: string) => void) => {
      ran.push(line);
      on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.");
      h.apply(/cd (\w+)/.exec(line)![1]!);
      return 0;
    },
    openUrl: () => undefined,
    copy: () => true,
  });

  it("works the folder it reads through its apply first, matches it again, reads the secret back once it is matched, and asks nothing twice", async () => {
    const h = upstreamEstate();
    const ran: string[] = [];
    // net's backend edit and apply, app's backend edit and read repoint, the secret, app's apply, Done: the marked choice each time.
    const t = scriptedTerm(Array.from({ length: 7 }, () => "enter"));
    const r = await h.run(FIRST, { term: t, ...runner(h, ran) });
    const screens = t.screens();
    const show = screens.map((x, i) => `===== ${i}\n${x}`).join("\n");
    expect(t.left(), show).toBe(0);
    for (let i = 1; i < screens.length; i++) expect(screens[i], show).not.toBe(screens[i - 1]);
    expect(show).not.toContain("so there is nothing to read");
    expect(show).not.toContain("Nothing moves on until");
    // Both folders reached their apply, net first.
    expect(ran.map((l) => /cd (\w+)/.exec(l)![1]), show).toEqual(["net", "app"]);
    // The secret is asked once, after net's apply, with the read-back marked.
    const asked = screens.map((x, i) => (x.includes("app needs the secret value of partner_token.") ? i : -1)).filter((i) => i >= 0);
    expect(asked, show).toHaveLength(1);
    expect(asked[0]!, show).toBeGreaterThan(screens.findIndex((x) => x.includes("net: Ready:")));
    expect(screens[asked[0]!]).toContain("› 1  Read it back from aws_ssm_parameter.partner_token.");
    // app was matched again once net's state was back, and the secret came back from the parameter that pairing found.
    expect(h.calls.filter((c) => c.cwd.endsWith("/app") && c.args.some((a) => a.startsWith("-pair-out="))).length).toBeGreaterThan(1);
    expect(h.posts.filter((p) => p.path === "/api/cold-start/read-value" && p.body.variable === "partner_token")).toHaveLength(1);
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain('"aws_ssm_parameter.partner_token"');
    expect(r.code, show).toBe(EXIT.recovered);
    for (const f of h.cacheFiles()) expect(readFileSync(f).includes(TOKEN), f).toBe(false);
  });

  it("pairs a reader again only once its upstream's state is back and its read points at it: no pairing in between, and the id that renders from that state is matched", async () => {
    let dir = "";
    const seen: { back: boolean; pointed: boolean }[] = [];
    const h = harness({
      reads: true,
      report: {
        app: () => {
          const back = existsSync(join(dir, "net", "terraform.tfstate"));
          const pointed = !readFileSync(join(dir, "app", "remote.tf"), "utf8").includes('backend = "remote"');
          seen.push({ back, pointed });
          // The queue's id renders from net's state only through the read that points at it.
          return back && pointed ? { pairs: [{ address: "aws_sqs_queue.q", id: "q-net", from: "config" }] } : { unpaired: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", status: "not_listed" }] };
        },
      },
    });
    dir = h.dir;
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "q" {\n  name = local.vpc\n}\n');
    const ran: string[] = [];
    const t = autoTerm(60);
    await h.run(FIRST, { term: t as never, ...runner(h, ran) }).catch(() => undefined);
    const all = t.screens().join("\n=====\n");
    // No pairing of app between net's state coming back and its read pointing at it; one after both.
    expect(seen.filter((x) => x.back && !x.pointed), all).toEqual([]);
    expect(seen.some((x) => x.back && x.pointed), all).toBe(true);
    expect(all).not.toContain("The plan would make aws_sqs_queue.q");
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain('"q-net"');
  });

  it("runs no pairing of a reader that waits, from any caller: a log given after its upstream is back is read, and the match waits for the read edit", async () => {
    let dir = "";
    const seen: { back: boolean; pointed: boolean }[] = [];
    const h = harness({
      reads: true,
      report: {
        app: () => {
          const back = existsSync(join(dir, "net", "terraform.tfstate"));
          const pointed = !readFileSync(join(dir, "app", "remote.tf"), "utf8").includes('backend = "remote"');
          seen.push({ back, pointed });
          return back && pointed ? { pairs: [{ address: "aws_sqs_queue.q", id: "q-net", from: "config" }] } : { unpaired: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", status: "not_listed" }] };
        },
      },
    });
    dir = h.dir;
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "q" {\n  name = local.vpc\n}\n');
    const ran: string[] = [];
    // First process: up to net's apply, then a stop at the first question after it.
    let applied = false;
    const t1 = autoTerm(60, (x) => (applied && !/net: Ready:/.test(x) ? "q" : (applied = applied || ran.length > 0, undefined)));
    await h.run(FIRST, { term: t1 as never, ...runner(h, ran) }).catch(() => undefined);
    expect(existsSync(join(h.dir, "net", "terraform.tfstate")), t1.screens().slice(-2).join("\n=====\n")).toBe(true);
    expect(readFileSync(join(h.dir, "app", "remote.tf"), "utf8")).toContain('backend = "remote"');
    // Second process, with a log: the log is read for app, and no pairing of app runs until its read points at net.
    const log = join(h.base, "ci.log");
    writeFileSync(log, "aws_sqs_queue.q: Creating...\n");
    const t2 = autoTerm(60);
    await h.run(["--log", log], { term: t2 as never, ...runner(h, ran) }).catch(() => undefined);
    const all = [...t1.screens(), ...t2.screens()].join("\n=====\n");
    expect(h.calls.some((c) => c.cwd.endsWith("/app") && c.args.some((a) => a.startsWith("-pairs-from="))), all).toBe(true);
    expect(seen.filter((x) => x.back && !x.pointed), all).toEqual([]);
    expect(seen.some((x) => x.back && x.pointed), all).toBe(true);
  });

  it("asks the secret before Match only as a value to type: read-back comes once its holder is matched", async () => {
    const h = upstreamEstate();
    const r = await h.run(FIRST);
    expect(r.out).not.toContain("value.app.partner_token=read");
    expect(r.out).not.toContain("so there is nothing to read");
  });

  it("s on a question of a folder no other folder reads goes on with the others, then asks it again", async () => {
    const h = harness({ needs: { app: [{ name: "zone_label" }] } });
    const ran: string[] = [];
    // Skip app's value; net's backend edit and apply; then app's question again, skipped again: that one is a stop.
    const t = scriptedTerm(["s", "enter", "enter", "s", "q"]);
    const r = await h.run(FIRST, { term: t, ...runner(h, ran) });
    const screens = t.screens();
    const show = screens.map((x, i) => `===== ${i}\n${x}`).join("\n");
    expect(t.left(), show).toBe(0);
    expect(ran.map((l) => /cd (\w+)/.exec(l)![1]), show).toEqual(["net"]);
    const asked = screens.map((x, i) => (x.includes("app needs a value for zone_label.") ? i : -1)).filter((i) => i >= 0);
    const applied = screens.findIndex((x) => x.includes("net: Ready:"));
    expect(asked[0]!, show).toBeLessThan(applied);
    expect(asked[1]!, show).toBeGreaterThan(applied);
    expect(screens.findIndex((x) => x.includes("Nothing moves on until")), show).toBeGreaterThan(asked[1]!);
    expect(r.code).toBe(EXIT.hold);
  });

  it("a stop keeps the ending and the records store the session started with: the resume line goes on the same way", async () => {
    const h = harness();
    const t = scriptedTerm(["q"]);
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--records", "s3://acme-records/estate"], { term: t, invoked: "behold" });
    const line = /To go on: (.+)\n/.exec(text(t))![1]!;
    expect(line).toBe(`behold cold-start ${h.dir}`);
    // The kept answers carry both: the line with nothing more takes the same ending and store.
    const kept = JSON.parse(readFileSync(h.cacheFiles().find((f) => f.endsWith("_cli.json"))!, "utf8"));
    const panel = JSON.parse(kept.panel);
    expect(panel.choice).toBe("stateless");
    expect(panel.inputs.records).toBe("s3://acme-records/estate");
    const again = await h.run([]);
    expect(again.out).not.toContain("--ending");
    expect(again.out).not.toContain("Say where the new state lives");
  });
});
