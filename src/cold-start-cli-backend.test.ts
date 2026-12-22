// behold cold-start, the guide in a terminal: the small screens, and moving to a new backend in the wizard.
// The harness is src/cold-start-cli-fixture.ts. Nothing here runs a tool or reads a cloud.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir, hostname } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createApp } from "./server.ts";
import { coldStartPage } from "../web/cold-start-page.js";
import { Live, doing, menu, realTerm, scriptedTerm, typed } from "./cold-start-wizard.ts";
import { claim } from "./cold-start-lock.ts";
import { IMPORT_READ_NOTE, IGNORE_UNREAD_NOTE, tfvarsValues, wizWords, valueDetail, keepValueHold, staleMatches, kindsCount, matchedListedTypes, importsStale, stopLine, needsWhat, oldStateIds, defaultScopeValue, codeHolder, withRecommend, EXIT, confirmHold, engineVersionWords, keepFirstCopies, logIds, logIdsAt, leftFilesLine, cannotTellWords, stateSummary, tagOnlyMatches, doneLines, planOffer, USAGE, invokedAs, type ColdStartCliIO } from "./cold-start-cli.ts";
import { ENGINE_VERSION, IMPORTS_NOTE } from "./cold-start-run.ts";
import { ENGINE_PLAN_DOUBLE, ACCT, fakeChild, harness, FIRST, OLD, pasted, autoTerm, KUBECONFIG } from "./cold-start-cli-fixture.ts";

describe("behold cold-start: the screen while work runs", () => {
  it("says what runs, that nothing waits on an answer, the time left from earlier folders, and only the keys that work: no Enter", () => {
    let now = 0;
    const t = scriptedTerm([], { live: true });
    const live = new Live(t, () => ({ step: 3, steps: ["Open", "List", "Check", "Match", "Choose", "Done"], folders: { done: 0, total: 2 } }) as never, () => now);
    live.onB = async () => "";
    live.start();
    live.feed("[identity] Match the folder...");
    now = 60_000;
    live.feed("[identity] Match the folder: done in 60s");
    live.feed("[network] Match the folder...");
    now = 72_000;
    live.feed("matched 14 of 41 blocks");
    const flat = t.out.join("").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
    const last = flat.slice(flat.lastIndexOf("Cold Start"));
    expect(last).toContain("Matching network: 14 of 41 blocks");
    expect(last).toContain("Nothing to answer yet. About a minute left.");
    expect(last).toContain("[d] detail   [v] view in behold   [q] stop");
    expect(last).not.toContain("[Enter]");
    expect(last).not.toMatch(/^\s*1 {2}/m);
    // The question after a wait of over 20 seconds: one bell; none with --no-bell.
    now = 100_000;
    live.pause();
    expect(t.out.join("")).toContain("\x07");
    const quiet = scriptedTerm([], { live: true });
    const l2 = new Live(quiet, () => ({}) as never, () => now);
    l2.bell = false;
    l2.start();
    now = 200_000;
    l2.pause();
    expect(quiet.out.join("")).not.toContain("\x07");
    live.stop();
    l2.stop();
  });

  it("puts a step's words as what runs, to what", () => {
    expect(doing("Match the folder", "network")).toBe("Matching network");
    expect(doing("Read matches from the log", "app")).toBe("Reading matches from the log for app");
    expect(doing("Write imports.tf", "net")).toBe("Writing imports.tf for net");
    expect(doing("Plan", "net")).toBe("Planning for net");
    expect(doing("List the account", "")).toBe("Listing the account");
    expect(doing("Listing the account", "")).toBe("Listing the account");
  });
});

describe("behold cold-start: matches with no import block, by cause", () => {
  const text = (t: ReturnType<typeof scriptedTerm>) => t.out.join("");
  const arn = (env: string, n: string) => `arn:aws:iam::${ACCT}:policy/qfl-${env}-${n}`;
  const idReason = (addr: string, code: string, live: string) => `The configuration gives ${addr} the ARN composed from its configuration and the account, "${code}", and the pair names id "${live}" (the live object reads "${live}"). The pair does not name the object this address declares. Nothing is written for it.`;
  /** net renders its two policies with env; the live ones are prod's. */
  const mismatch = (root: string, env: NodeJS.ProcessEnv) =>
    root === "app" && env.TF_VAR_env !== "prod" ? ["a", "b"].map((n) => ({ address: `aws_iam_policy.${n}`, reason: idReason(`aws_iam_policy.${n}`, arn(String(env.TF_VAR_env), n), arn("prod", n)) })) : [];
  const envCode = (h: ReturnType<typeof harness>) => {
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "env" {\n  type = string\n}\nlocals {\n  ws = "app-${var.env}"\n}\n');
    writeFileSync(join(h.dir, "app", "prod.tfvars"), 'env = "prod"\n');
  };

  it("one value lines every one up: the question offers it marked, and choosing it writes the imports again", async () => {
    const h = harness({ needs: { app: [{ name: "env" }] }, refused: mismatch });
    envCode(h);
    let r = await h.run([...FIRST, "--var", "env=stage", "--answer", "backend.app=write"]);
    expect(r.out).toContain("app: 2 resources do not line up. With env = stage the code names qfl-stage-a. The live ones are qfl-prod-....");
    expect(r.out).toContain("--var env=prod");
    expect(r.out).not.toMatch(/tag off|take the lines|comment/i);
    const s = await h.json([]);
    const hold = s.doc.holds.find((x: { code: string }) => x.code === "refused.app");
    expect(hold.fix).toEqual({ var: "env", value: "prod", explains: 2 });
    expect(hold.choices.map((c: { value: string }) => c.value)).toEqual(["var:prod", "out", "show"]);
    const t = scriptedTerm(["enter", "q"]);
    r = await h.run([], { term: t });
    expect(text(t)).toMatch(/› 1 {2}use env = prod \(recommended\) {2}all 2 then line up\n {2}2 {2}keep env = stage and take these 2 out of the recovery\n {2}3 {2}show the 2/);
    const log = readFileSync(h.cacheFiles().find((f) => f.endsWith("_cli-answers.jsonl"))!, "utf8");
    expect(log).toContain('"code":"refused.app","choice":"var:prod"');
    const after = await h.json(["--status"]);
    expect(after.doc.holds.some((x: { code: string }) => x.code === "refused.app")).toBe(false);
  });

  it("one cause, one question: a provider that could not connect asks to write the blocks again, never to take them out", async () => {
    const why = 'Provider provider["registry.opentofu.org/hashicorp/kubernetes"] could not be used, so the object could not be read: cannot evaluate the configuration of provider.';
    const down = (root: string) => (root === "app" ? ["a", "b", "c"].map((n) => ({ address: `kubernetes_config_map_v1.${n}`, reason: why })) : []);
    const h = harness({ refused: down });
    const r = await h.run([...FIRST, "--answer", "backend.app=write"]);
    expect(r.out.split("got no import block").length - 1).toBe(1);
    // behold's sentence, then the engine's words on a line of their own.
    expect(r.out).toContain(`app: 3 resources got no import block, for one cause.\n  The engine's words:\n    "${why}"`);
    expect(r.out).toMatch(/again: write the import blocks again: the cause is fixed \(recommended\)/);
    expect(r.out).toMatch(/--answer refused\.app\.cause-[0-9a-f]{8}=again/);
    expect(r.out).not.toMatch(/=out/);
  });

  it("no one value lines them up: each one is taken out or matched to another listed resource, never a hand edit", async () => {
    const odd = (root: string) => (root === "app" ? [{ address: "aws_iam_policy.a", reason: idReason("aws_iam_policy.a", arn("x", "a"), arn("y", "zz")) }] : []);
    const h = harness({ refused: odd });
    const r = await h.run([...FIRST, "--answer", "backend.app=write"]);
    expect(r.out).toContain("aws_iam_policy.a does not line up.");
    expect(r.out).toContain("--answer refused.app.aws_iam_policy.a=out");
    expect(r.out).not.toMatch(/tag off|take the lines|comment/i);
  });

  it("an id the engine takes only by hand: offered as the person's match, the line marked hand on that answer", async () => {
    const byHand = (root: string) => {
      const pairs = readFileSync(join(h.dir, root, "pairs.jsonl"), "utf8");
      return root === "app" && !pairs.includes('"from":"hand"') ? [{ address: "aws_vpc.main", reason: 'A logged or shown id is the state\'s id attribute, and nothing proves that for aws_vpc it is the whole id the provider imports by. Pair it by hand with its import id ("from":"hand").' }] : [];
    };
    const h = harness({ refused: byHand });
    const r = await h.run([...FIRST, "--answer", "backend.app=write"]);
    expect(r.out).toContain("aws_vpc.main: the CI log gives the id vpc-app, but a log cannot prove that is the id this kind of resource imports by.");
    expect(r.out).toContain("use: use vpc-app: behold checks it by reading the resource (recommended)");
    // Typing the id is a choice too, and the recommended one is what the answer-all line takes.
    expect(r.out).toContain("id:<import id>: Type its import id: a match by hand");
    expect(r.out).toContain("--answer logid.app.aws_vpc.main=use");
    expect(r.out).not.toMatch(/"from"|from":"hand/);
    await h.run(["--answer", "logid.app.aws_vpc.main=use"]);
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain('{"address":"aws_vpc.main","id":"vpc-app","from":"hand"}');
  });

  it("a logged id the engine rejected: its words, and typing the id recommended", async () => {
    const rejects = (root: string) => (root === "app" ? [{ address: "aws_vpc.main", reason: 'A logged or shown id is the state\'s id attribute, and nothing proves that for aws_vpc it is the whole id the provider imports by. Pair it by hand with its import id ("from":"hand").' }] : []);
    const h = harness({ refused: rejects });
    await h.run([...FIRST, "--answer", "backend.app=write"]);
    const u = await h.run(["--answer", "logid.app.aws_vpc.main=use"]);
    expect(u.out).toContain('The engine did not take vpc-app. Its words:\n  "A logged or shown id');
    const r = await h.run([]);
    expect(r.out).toContain("aws_vpc.main: the engine did not take the logged id vpc-app.");
    expect(r.out).not.toContain("use: use vpc-app");
    expect(r.out).toContain("id:<import id>: Type its import id: a match by hand (recommended)");
    const t = await h.run(["--answer", "logid.app.aws_vpc.main=id:vpc-typed"]);
    expect(t.out).not.toContain("matched no question");
    expect(r.out).not.toMatch(/"from"|from":"hand/);
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain('"id":"vpc-typed"');
  });

  it("another estate's tag: named from the tag, taken out on an answer, the release line shown and never run", async () => {
    const owned = (root: string) => (root === "app" ? [{ address: "aws_iam_role.r", reason: 'The live object carries tofu-estate = "billing": another estate owns it, and adoption never takes another estate\'s resource. Nothing was written.' }] : []);
    const h = harness({ refused: owned });
    const r = await h.run([...FIRST, "--answer", "backend.app=write"]);
    expect(r.out).toContain('app: 1 resource is tagged as belonging to billing (tofu-estate = "billing").');
    expect(r.out).toContain("--answer owned.app.billing=out");
    const t = scriptedTerm(["2", "q"]);
    await h.run([], { term: t });
    expect(text(t)).toContain("live-release -estate=billing");
    for (const c of h.calls) expect(c.args.join(" ")).not.toContain("live-release");
  });

  it("a value no live name carries, where another is in many: asked once before matching, typed or picked", async () => {
    const h = harness({ needs: { app: [{ name: "env" }] } });
    envCode(h);
    const idx = join(h.dir, "..", "data", "behold", "index", "cloud", "aws", ACCT, "d");
    mkdirSync(idx, { recursive: true });
    writeFileSync(join(idx, "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: ["app-prod", "app-prod-a", "app-prod-b"].map((n) => ({ id: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/${n}`, kind: "AWS::SQS::Queue", attrs: {}, nativeId: n })) } }));
    // The value is typed through "type another value".
    const t = scriptedTerm(["2", { line: "stage" }, "q"]);
    await h.run(FIRST, { term: t });
    const out = text(t);
    expect(out).toContain("No live resource is named with stage. 3 are named with prod. Use prod?");
    expect(out).toMatch(/› 1 {2}use env = prod \(recommended\) {2}3 live names match\n {2}2 {2}keep env = stage {2}0 live names match/);
    expect(existsSync(join(h.dir, "app", "pairs.jsonl"))).toBe(false);
    const p = await h.run(["--var", "env=stage"]);
    expect(p.out).toContain("--var env=prod");
  });
});

describe("behold cold-start: this round's stops and lines", () => {
  const text = (t: ReturnType<typeof scriptedTerm>) => t.out.join("");

  it("[a] uses every logged id of the folder at once, and the screen shows no file syntax", async () => {
    const reason = (a: string) => `A logged or shown id is the state's id attribute, and nothing proves that for ${a} it is the whole id the provider imports by. Pair it by hand with its import id ("from":"hand").`;
    const pairs = () => readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8");
    const hand = (a: string) => pairs().split("\n").some((l) => l.includes(`"${a}"`) && l.includes('"from":"hand"'));
    const h = harness({ refused: (root) => (root === "app" ? ["aws_vpc.main", "aws_subnet.a"].filter((a) => !hand(a)).map((a) => ({ address: a, reason: reason(a) })) : []) });
    await h.run([...FIRST, "--answer", "backend.app=write"]);
    // A second logged id in the folder's pairs.
    writeFileSync(join(h.dir, "app", "pairs.jsonl"), `${pairs()}{"address":"aws_subnet.a","id":"subnet-app","from":"log:ci.log:3"}\n`);
    const t = scriptedTerm(["a", "q"]);
    await h.run([], { term: t });
    const out = text(t);
    expect(out).toContain("[a] use all the logged ids (2)");
    expect(out).not.toContain('"from"');
    expect(hand("aws_vpc.main") && hand("aws_subnet.a")).toBe(true);
  });

  it("a state already in the folder: its own stop, moved aside on the recommended answer, written over only on a typed yes", async () => {
    const h = harness();
    const state = JSON.stringify({ version: 4, serial: 9, lineage: "l", resources: [{ mode: "managed", type: "aws_vpc", name: "old", instances: [{}] }] });
    writeFileSync(join(h.dir, "app", "terraform.tfstate"), state);
    const r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toMatch(/app\/terraform\.tfstate already holds a state file \(1 resource, last written \d{4}-\d\d-\d\d\)\./);
    expect(r.out).toContain("--answer occupied.app=aside");
    const t = scriptedTerm(["3", { line: "no" }, "q"]);
    await h.run([], { term: t });
    expect(text(t)).toContain("Type yes to write over it.");
    expect(readFileSync(join(h.dir, "app", "terraform.tfstate"), "utf8")).toBe(state);
    await h.run(["--answer", "occupied.app=aside"]);
    expect(readFileSync(join(h.dir, "app", "terraform.tfstate.before-behold"), "utf8")).toBe(state);
    expect(existsSync(join(h.dir, "app", "terraform.tfstate"))).toBe(false);
  });

  it("an S3 key that already holds a state: its own stop, another key recommended, and the plain path exits with the flag that answers it", async () => {
    const h = harness();
    const where = "s3://acme-state/infra/tf/app/terraform.tfstate";
    const intercept = (p: string, i?: RequestInit) => (p.startsWith("/api/cold-start/state-target") ? Response.json({ target: { where, empty: false, checks: [{ status: "fail", text: "Something is already at the key.", fix: "" }] } }) : h.io().intercept!(p, i));
    const aws = (args: string[]) => (args[1] === "head-object" ? { status: 0, stdout: JSON.stringify({ LastModified: "2026-11-30T10:00:00Z" }), stderr: "" } : { status: 0, stdout: JSON.stringify({ serial: 4, resources: [{ mode: "managed", type: "aws_vpc", name: "main", instances: [{}] }, { mode: "managed", type: "aws_subnet", name: "a", instances: [{}] }] }), stderr: "" });
    const r = await h.run([...FIRST, "--state", "s3://acme-state/infra/tf"], { intercept, aws } as unknown as Partial<ColdStartCliIO>);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("acme-state/infra/tf/app/terraform.tfstate already holds a state file (2 resources, last written 2026-11-30).");
    expect(r.out).toContain("--answer 'occupied.app=key:<another prefix>'");
    expect(r.out).toContain("key:<another prefix>: choose another key (recommended)\n");
    const o = await h.run(["--answer", "occupied.app=overwrite:no"], { intercept, aws } as unknown as Partial<ColdStartCliIO>);
    expect(o.out + o.err).toContain("Type yes to write over it.");
  });

  it("an import the provider finds nothing for: said plainly, taken out on an answer, then its block set aside", async () => {
    const h = harness({ planGone: { app: "aws_vpc.main" } });
    const r = await h.run([...FIRST, "--answer", "backend.app=write"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("aws_vpc.main: the provider found nothing with the id vpc-app.");
    expect(r.out).toContain("--answer notfound.app.aws_vpc.main=out");
    const o = await h.run(["--answer", "notfound.app.aws_vpc.main=out"]);
    expect(o.out).not.toContain("matched no question");
    expect(o.out).toContain("--answer set-aside.app.aws_vpc.main=write");
  });

  it("reads what a state file holds", () => {
    expect(stateSummary(JSON.stringify({ serial: 3, resources: [{ mode: "managed", type: "a", name: "b", instances: [{}, {}] }, { mode: "data", type: "d", name: "e" }] }), "2026-12-01")).toEqual({ resources: 2, addresses: ["a.b"], serial: 3, when: "2026-12-01" });
    expect(stateSummary("not json", "")).toBeUndefined();
  });

  it("the engine's version: the same or later runs (a later one said once); an older one stops before any run", async () => {
    expect(engineVersionWords("0.35.0", "/e", "0.35.0")).toEqual({});
    expect(engineVersionWords("0.36.1", "/e", "0.35.0").line).toBe("The engine at /e is 0.36.1. This behold expects 0.35.0 or later, so it runs.");
    expect(engineVersionWords("", "/e", "0.35.0").line).toContain("reports no version (a local build)");
    expect(engineVersionWords("0.34.9", "/e", "0.35.0").bar).toContain("older than the 0.35.0 this behold needs");
    expect(engineVersionWords("0.34.9", "/e", "0.35.0", "path").bar).toContain("first choudoufu on PATH");
    expect(engineVersionWords("0.34.9", "/e", "0.35.0", "path").bar).not.toContain("unset CHOUDOUFU_BIN");
    expect(engineVersionWords("0.34.9", "/e", "0.35.0", "CHOUDOUFU_BIN").bar).toContain("CHOUDOUFU_BIN names it");
    const h = harness();
    const r = await h.run(FIRST, { engineVersion: () => ({ path: "/old/choudoufu", version: "0.30.0" }) });
    expect(r.err).toContain("The engine at /old/choudoufu is 0.30.0. This behold needs");
    expect(r.out + r.err).toContain("older than the");
    expect(h.calls.some((c) => c.args.join(" ").includes("live-import"))).toBe(false);
  });

  it("a local build of the engine: the expected version in the sentence is the pinned engine release's", async () => {
    const h = harness();
    const r = await h.run(FIRST, { engineVersion: () => ({ path: "/local/choudoufu", version: "" }) });
    expect(r.err).toContain(`The engine at /local/choudoufu reports no version (a local build). This behold expects ${ENGINE_VERSION} or later.`);
    // The sentence takes the version from the one constant: no other version is written into the command's source.
    const src = readFileSync(join(dirname(new URL(import.meta.url).pathname), "cold-start-cli.ts"), "utf8");
    expect(src.match(/expects \d+\.\d+\.\d+/g) ?? []).toEqual([]);
  });

  it("BEHOLD_INVOKED_AS names the command in every printed line", () => {
    expect(invokedAs({ BEHOLD_INVOKED_AS: "docker run --rm behold" }, ["node", "/x/cli.js"])).toBe("docker run --rm behold");
  });

  it("keeps a copy of each code file as first seen, and --undo --restore puts an edited one back without git", async () => {
    const h = harness();
    const before = readFileSync(join(h.dir, "app", "main.tf"), "utf8");
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).not.toBe(before);
    const nogit = { coldStartRun: { ...h.io().coldStartRun!, git: () => ({ repo: false }) } };
    const u = await h.run(["--undo"], nogit as unknown as Partial<ColdStartCliIO>);
    expect(u.out).toContain("--undo --restore");
    const r = await h.run(["--undo", "--restore"], nogit as unknown as Partial<ColdStartCliIO>);
    expect(r.out).toContain("Put back app/main.tf as it was before behold's first edit.");
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toBe(before);
    const d = mkdtempSync(join(tmpdir(), "behold-copies-"));
    mkdirSync(join(d, "x"));
    writeFileSync(join(d, "x", "a.tf"), "one");
    keepFirstCopies(d, ["x"], join(d, "keep"));
    writeFileSync(join(d, "x", "a.tf"), "two");
    keepFirstCopies(d, ["x"], join(d, "keep"));
    expect(readFileSync(join(d, "keep", "x", "a.tf"), "utf8")).toBe("one");
  });

  it("the stop for kinds the listing could not read names each family's permission once", () => {
    const items = ["azurerm_key_vault.v", "azurerm_storage_account.s", "google_pubsub_topic.t", "kubernetes_secret_v1.k", "cloudflare_record.r"].map((address) => ({ address, text: `${address}: x.` }));
    const lines = cannotTellWords(items);
    expect(lines.slice(0, 5)).toEqual(items.map((x) => x.text));
    expect(lines.slice(5)).toEqual([
      "Give the Azure sign-in the Reader role on the subscription. Then run behold cold-start again: it lists and matches again.",
      "Give the Google Cloud sign-in the Viewer role on the project. Then run behold cold-start again: it lists and matches again.",
      "Give the Kubernetes sign-in get and list on every kind the code uses (the view cluster role, plus secrets if the code holds any). Then run behold cold-start again: it lists and matches again.",
      "Give the Cloudflare sign-in an API token with read permission for each product the code uses (Account and Zone read). Then run behold cold-start again: it lists and matches again.",
    ]);
  });

  it("Done names the new files the recovery leaves in the repository", () => {
    const changes = [
      ...["app", "data"].flatMap((d) => [`${d}/imports.tf`, `${d}/pairs.jsonl`, `${d}/terraform.tfvars`, `${d}/.terraform.lock.hcl`].map((file) => ({ status: "??", file }))),
      { status: "??", file: "network/imports.tf" },
      { status: "??", file: "cold-start-record/app/imports.tf" },
      { status: "??", file: "notes.txt" },
      { status: " M", file: "app/main.tf" },
    ];
    const written = ["app/imports.tf", "data/imports.tf", "network/imports.tf", "app/pairs.jsonl", "data/pairs.jsonl"].map((file) => ({ file, how: "created" }));
    expect(leftFilesLine(changes, written)).toBe("New files left in the repository: imports.tf in 3 folders, .terraform.lock.hcl in 2 folders, pairs.jsonl in 2 folders, terraform.tfvars in 2 folders and cold-start-record/.");
    expect(leftFilesLine([{ status: " M", file: "app/main.tf" }], [])).toBe("");
  });

  it("the ids a CI log printed for an address", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-logids-"));
    writeFileSync(join(d, "ci.log"), 'cloudflare_record.r: Refreshing state... [id=abc123]\ncloudflare_record.r: Creation complete after 1s [id=abc123]\nother.x: Refreshing state... [id=zzz]\n');
    expect(logIds([join(d, "ci.log")], "cloudflare_record.r")).toEqual(["abc123"]);
    // The source a question names: the file and the line that print this very address.
    writeFileSync(join(d, "ci2.log"), 'aws_s3_bucket.this["raw"]: Creation complete after 1s [id=b-raw]\n\naws_s3_bucket_public_access_block.this["raw"]: Creation complete after 1s [id=b-raw]\n');
    expect(logIdsAt([join(d, "ci2.log")], 'aws_s3_bucket_public_access_block.this["raw"]')).toEqual([{ id: "b-raw", at: "ci2.log:3" }]);
  });

  it("a match the engine found only by tags: yes (marked), no and pick another, or out; [a] says yes to the folder's every one", async () => {
    const fixture = { needs_confirmation: [{ status: "needs_confirmation", address: "aws_s3_bucket.logs", candidate: { id: "qfl-logs-1", name: "qfl-logs-1" }, tags: { service: "logs", env: "prod" } }], paired: [] };
    const found = tagOnlyMatches(fixture);
    expect(found).toHaveLength(1);
    const posts: unknown[] = [];
    const kept = { matchOut: {} as Record<string, string[]>, confirmed: {} as Record<string, string> };
    const s = { kept, save: () => undefined, dirty: new Map(), post: async (_p: string, b: unknown) => (posts.push(b), { status: 200, body: {} }) };
    const h = confirmHold(s as never, { key: "logs", dir: "logs", label: "logs", unit: {} }, found[0]!);
    expect(h.text).toBe("aws_s3_bucket.logs matches qfl-logs-1 only by its tags (service=logs, env=prod).");
    expect(h.choices.map((c) => c.label)).toEqual(["yes, that is it", "no, pick another", "take it out"]);
    expect(h.recommend).toBe("yes");
    expect(h.screen?.allLabel).toBe("yes to all");
    expect(await h.apply!("yes")).toBeUndefined();
    expect(posts).toEqual([{ root: "logs", line: JSON.stringify({ address: "aws_s3_bucket.logs", id: "qfl-logs-1", from: "hand" }) }]);
    expect(kept.confirmed).toEqual({ "logs|aws_s3_bucket.logs": "qfl-logs-1" });
  });
});

describe("behold cold-start: one terminal per recovery", () => {
  const lockOf = (h: ReturnType<typeof harness>) => h.cacheFiles().find((f) => f.endsWith("session.json"));
  const other = { pid: 4242, host: hostname(), startedAt: "2026-12-12T09:05:00.000Z", proc: "Sat Dec 12 09:05:00 2026", face: "wizard" };
  const hhmm = () => { const t = new Date(other.startedAt); return `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`; };

  it("a live session elsewhere stops a new one before any run, plain and --json, with its own exit code", async () => {
    const h = harness();
    await h.run(FIRST);
    const file = lockOf(h)!;
    expect(file).toBeTruthy();
    writeFileSync(file, JSON.stringify(other));
    const lock = { alive: (pid: number) => pid === 4242, procStart: (pid: number) => (pid === 4242 ? other.proc : "me") };
    const before = h.calls.length;
    const r = await h.run([], { lock });
    expect(r.code).toBe(EXIT.busy);
    expect(r.out).toContain(`Another terminal has this recovery open (pid 4242, started ${hhmm()}). Finish or stop it there.`);
    expect(h.calls.length).toBe(before);
    const j = await h.run(["--json"], { lock });
    expect(JSON.parse(j.out)).toMatchObject({ status: "busy", exit: 7, holder: { pid: 4242 } });
    // --status only reads: it still answers.
    const st = await h.run(["--status"], { lock });
    expect(st.code).not.toBe(EXIT.busy);
    expect(JSON.parse(readFileSync(file, "utf8")).pid).toBe(4242);
  });

  it("a holder whose process is gone, or whose pid another process now has, is taken over without a word", async () => {
    const h = harness();
    await h.run(FIRST);
    const file = lockOf(h)!;
    writeFileSync(file, JSON.stringify(other));
    const gone = await h.run([], { lock: { alive: () => false } });
    expect(gone.code).not.toBe(EXIT.busy);
    expect(gone.out).not.toContain("Another terminal");
    writeFileSync(file, JSON.stringify(other));
    const reused = await h.run([], { lock: { alive: () => true, procStart: (pid: number) => (pid === 4242 ? "Sun Dec 13 01:00:00 2026" : "me") } });
    expect(reused.code).not.toBe(EXIT.busy);
    // The file is kept, marked released, never deleted.
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveProperty("released");
  });

  it("the read-only view never holds the recovery", async () => {
    const h = harness();
    await h.run(FIRST);
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    await app.request("http://127.0.0.1/api/cold-start/guide");
    await app.request("http://127.0.0.1/api/cold-start/runs");
    const r = await h.run([]);
    expect(r.code).not.toBe(EXIT.busy);
  });

  it("claim: last write wins, and a session never blocks itself", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-lock-"));
    const f = join(d, "session.json");
    expect(claim(f, "plain", { pid: 1, host: "h", alive: () => true, procStart: () => "a" })).toEqual({ ok: true });
    expect(claim(f, "plain", { pid: 1, host: "h", alive: () => true, procStart: () => "a" })).toEqual({ ok: true });
    expect(claim(f, "wizard", { pid: 2, host: "h", alive: () => true, procStart: () => "a" })).toMatchObject({ held: { pid: 1 } });
    // Another machine's holder is not this machine's process.
    expect(claim(f, "wizard", { pid: 2, host: "other", alive: () => true, procStart: () => "a" })).toEqual({ ok: true });
  });
});

describe("behold cold-start: an old state file as evidence", () => {
  it("--from reads matches from an old .tfstate as --log does; a file that is not a state is left out and named", async () => {
    const h = harness();
    const st = join(h.base, "old.tfstate");
    writeFileSync(st, JSON.stringify({ version: 4, serial: 3, resources: [{ mode: "managed", type: "aws_vpc", name: "main", instances: [{ attributes: { id: "vpc-app" } }] }] }));
    const bad = join(h.base, "bad.tfstate");
    writeFileSync(bad, "not a state");
    const r = await h.run([...FIRST, "--from", st, "--from", bad]);
    // Given from the folder, so the pairs lines in the repository carry no local path.
    expect(h.calls.some((c) => c.args.some((a) => /^-pairs-from=\.\.\/(\.\.\/)*old\.tfstate$/.test(a)))).toBe(true);
    expect(h.calls.some((c) => c.args.some((a) => a.startsWith("-pairs-from=") && a.endsWith("bad.tfstate")))).toBe(false);
    expect(r.out + r.err).toContain(`${bad} is not a state file behold can read. It is left out.`);
  });

  it("the wizard's first screen names --from behind [?], once", async () => {
    const h = harness();
    const t = scriptedTerm(["?", "q"]);
    await h.run([], { term: t });
    const out = t.out.join("");
    expect(out).toContain("I have an old state file: run behold cold-start again with --from <file.tfstate>.");
    expect(out.split("I have an old state file").length).toBe(2);
  });
});

describe("behold cold-start: masking in run output", () => {
  it("a --var that is not sensitive reaches a pairs line from a log as it is; only a sensitive one is masked", async () => {
    const h = harness();
    const log = join(h.base, "ci.log");
    writeFileSync(log, "x\n");
    const base = h.io().coldStartRun!.spawn!;
    const spawn: typeof base = (cmd, args, opts) => {
      if (!args.some((a) => a.startsWith("-pairs-from="))) return base(cmd, args, opts);
      const c = fakeChild();
      const root = opts.cwd.split("/").pop()!;
      setImmediate(() => {
        // Marked hand so the stand-in match keeps the line the merge wrote.
        c.stdout.write(`${JSON.stringify({ address: `aws_sqs_queue.${root}`, id: `projects/${opts.env.TF_VAR_project}/topics/t`, from: "hand" })}\n`);
        setTimeout(() => c.emit("close", 0, null), 5);
      });
      return c as never;
    };
    await h.run([...FIRST, "--var", "project=quill-test-4821", "--log", log], { coldStartRun: { ...h.io().coldStartRun!, spawn } });
    const pairs = readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8");
    expect(pairs).toContain('"id":"projects/quill-test-4821/topics/t"');
    expect(pairs).not.toContain("(sensitive value)");
  });
});

describe("behold cold-start: what stops the wizard", () => {
  const fakeIn = () => {
    const input = new PassThrough() as unknown as NodeJS.ReadStream & { press(str: string, name?: string): void };
    input.press = (str, name = str) => void input.emit("keypress", str, { name });
    return input;
  };
  const fakeOut = () => Object.assign(new PassThrough(), { isTTY: false, columns: 100 }) as unknown as NodeJS.WriteStream;
  const W = { steps: [], folders: { done: 0, total: 1 } };

  it("throws away keys typed before a question is drawn: a buffered q neither quits nor answers it", async () => {
    const input = fakeIn();
    const t = realTerm(input, fakeOut(), {});
    t.listen!(() => undefined)();
    input.press("q");
    input.press("2");
    const pick = menu(t, W, { question: "Which?", options: [{ value: "a", label: "a" }, { value: "b", label: "b" }] });
    setTimeout(() => input.press("1"), 5);
    expect(await pick).toBe("a");
    expect(t.stopKey).toBeUndefined();
  });

  it("stops work only on the stop key the row shows, and not on keys typed before the work began", async () => {
    const input = fakeIn();
    const t = Object.assign(realTerm(input, fakeOut(), {}), { live: false });
    const live = new Live(t, () => W as never);
    const stops: string[] = [];
    t.listen!(() => undefined)();
    input.press("q");
    live.start((k) => stops.push(k));
    expect(stops).toEqual([]);
    input.press("x");
    input.press("\u001b[I", undefined);
    expect(stops).toEqual([]);
    input.press("q");
    expect(stops).toEqual(["q"]);
    live.pause(true);
    t.close!();
  });

  it("says what caused every stop", () => {
    const hold = { kind: "hold", text: ["x"] };
    expect(stopLine({}, { stopKey: "q" }, hold)).toBe("Stopped: you pressed q.");
    expect(stopLine({ stopCause: { key: "ctrl-c" } }, {}, hold)).toBe("Stopped: you pressed Ctrl-C.");
    expect(stopLine({}, { closed: "The terminal's input closed." }, hold)).toBe("Stopped: the terminal closed.");
    expect(stopLine({ stopCause: { signal: "TERM" } }, {}, hold)).toBe("Stopped by a signal (TERM).");
    expect(stopLine({ stopCause: { signal: "HUP" } }, { stopKey: "q" }, hold)).toBe("Stopped by a signal (HUP).");
    expect(stopLine({}, { stopKey: "esc" }, hold)).toBe("Stopped: you pressed Esc to go back.");
    expect(stopLine({}, {}, { kind: "fix", text: ["Edit app/main.tf. Then go on."] })).toBe("Stopped: Edit app/main.tf.");
    // The work's own stop names the key, never its own "Stopped." text.
    expect(stopLine({ stopCause: { key: "q" } }, {}, { kind: "failed", stopped: true, text: ["Stopped. Every run it had started was cancelled."] })).toBe("Stopped: you pressed q.");
    for (const l of [stopLine({}, {}, hold)]) expect(l).not.toBe("Stopped.");
  });
});

describe("behold cold-start: the walks on other providers", () => {
  it("takes ids for an address from an old state file", () => {
    const d = mkdtempSync(join(tmpdir(), "old-state-"));
    const f = join(d, "terraform.tfstate");
    writeFileSync(f, JSON.stringify({ version: 4, resources: [{ mode: "managed", type: "azurerm_log_analytics_workspace", name: "w", instances: [{ attributes: { id: "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.OperationalInsights/workspaces/w" } }] }, { mode: "managed", type: "google_pubsub_topic", name: "t", instances: [{ index_key: "a", attributes: { id: "projects/p-0000/topics/a" } }] }] }));
    expect(oldStateIds([f], "azurerm_log_analytics_workspace.w")).toEqual(["/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/Microsoft.OperationalInsights/workspaces/w"]);
    expect(oldStateIds([f], 'google_pubsub_topic.t["a"]')).toEqual(["projects/p-0000/topics/a"]);
  });

  it("calls a stop that needs a shell setting by that, never a flag", () => {
    expect(needsWhat({ text: ["Sign in first."], need: { what: "credentials" } })).toBe("Needs a setting in this shell.");
    expect(needsWhat({ text: ["Set it in this shell: export ARM_SUBSCRIPTION_ID=<id>."] })).toBe("Needs a setting in this shell.");
    expect(needsWhat({ text: ["--state takes local."] })).toBe("Needs a flag.");
  });

  it("reads a scope from the shell's environment first, with where it came from", () => {
    expect(defaultScopeValue("subscription", { ARM_SUBSCRIPTION_ID: "00000000-0000-0000-0000-000000000001", PATH: "" })).toEqual({ value: "00000000-0000-0000-0000-000000000001", source: "the ARM_SUBSCRIPTION_ID variable in this shell" });
    expect(defaultScopeValue("project", { GOOGLE_CLOUD_PROJECT: "p-0000", PATH: "" })).toEqual({ value: "p-0000", source: "the GOOGLE_CLOUD_PROJECT variable in this shell" });
    expect(defaultScopeValue("account", { PATH: "" })).toBeUndefined();
  });

  it("gives typed prompts a way out on Esc and an empty line, shown on the key row", async () => {
    const W = { steps: [], folders: { done: 0, total: 1 } };
    const t = scriptedTerm(["esc"]);
    expect(await typed(t, W, { question: "Which?", prompt: "> " })).toBeUndefined();
    expect(t.stopKey).toBe("esc");
    expect(t.out.join("")).toContain("[Enter] with nothing typed goes back   [Esc] back");
    const t2 = scriptedTerm([{ line: "" }]);
    expect(await typed(t2, W, { question: "Which?", prompt: "> " })).toBeUndefined();
    expect(t2.stopKey).toBe("empty");
  });
});

describe("behold cold-start: imports.tf follows its matches", () => {
  it("is stale when the pairs file or a match run is newer than the last imports run", () => {
    const d = mkdtempSync(join(tmpdir(), "stale-"));
    mkdirSync(join(d, "app"));
    writeFileSync(join(d, "app", "pairs.jsonl"), "{}\n");
    const recs: Record<string, { endedAt: string }> = { imports: { endedAt: "2026-12-12T10:00:00.000Z" } };
    const s = { project: d, rec: (run: string) => recs[run] };
    const u = { dir: "app", data: { pairs: "pairs.jsonl", imports: "imports.tf" } };
    utimesSync(join(d, "app", "pairs.jsonl"), new Date("2026-12-12T09:00:00Z"), new Date("2026-12-12T09:00:00Z"));
    expect(importsStale(s as never, u)).toBe(false);
    recs.pair = { endedAt: "2026-12-12T11:00:00.000Z" };
    expect(importsStale(s as never, u)).toBe(true);
    delete recs.pair;
    utimesSync(join(d, "app", "pairs.jsonl"), new Date("2026-12-12T12:00:00Z"), new Date("2026-12-12T12:00:00Z"));
    expect(importsStale(s as never, u)).toBe(true);
  });
});

describe("behold cold-start: the listing line", () => {
  it("counts the stored listing's objects of the kinds the matches name", () => {
    const store = mkdtempSync(join(tmpdir(), "kinds-"));
    const dir = join(store, "index", "cloud", "kubernetes", "kind-x", "d");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "20261213T000000Z-ab.json"), JSON.stringify({ graph: { nodes: [{ listedType: "v1/ConfigMap" }, { listedType: "v1/ConfigMap" }, { listedType: "v1/Secret" }, { listedType: "metrics.k8s.io/v1beta1/PodMetrics" }] } }));
    const kinds = matchedListedTypes([{ report: { paired: [{ listed_type: "v1/ConfigMap" }], needs_confirmation: [{ candidate: { listed_type: "v1/Secret" } }] } }]);
    expect([...kinds].sort()).toEqual(["v1/configmap", "v1/secret"]);
    // An unclaimed object's kind is one the code uses: the count of those kinds holds it, as the no-code sentence counts it.
    expect([...matchedListedTypes([{ report: { paired: [{ listed_type: "v1/ConfigMap" }], unclaimed: [{ listed_type: "v1/Service" }] } }])].sort()).toEqual(["v1/configmap", "v1/service"]);
    expect(kindsCount([{ scopeKey: "cloud/kubernetes/kind-x/d", indexVersion: "20261213T000000Z-ab" }], kinds, store)).toEqual({ count: 3, kinds: 2, scopes: [{ family: "kubernetes", scope: "kind-x", count: 3 }] });
    // An account and a cluster: one number for each scope.
    const aws = join(store, "index", "cloud", "aws", "123456789012", "d");
    mkdirSync(aws, { recursive: true });
    writeFileSync(join(aws, "v1.json"), JSON.stringify({ graph: { nodes: [{ listedType: "AWS::SQS::Queue" }, { listedType: "AWS::SNS::Topic" }] } }));
    const both = kindsCount([{ scopeKey: "cloud/kubernetes/kind-x/d", indexVersion: "20261213T000000Z-ab" }, { scopeKey: "cloud/aws/123456789012/d", indexVersion: "v1" }], new Set([...kinds, "aws::sqs::queue"]), store);
    expect(both!.scopes).toEqual([{ family: "kubernetes", scope: "kind-x", count: 3 }, { family: "aws", scope: "123456789012", count: 1 }]);
    // No kind known yet, or a listing it cannot read: no count, and the line stays neutral.
    expect(kindsCount([{ scopeKey: "cloud/kubernetes/kind-x/d", indexVersion: "20261213T000000Z-ab" }], new Set(), store)).toBeUndefined();
    expect(kindsCount([{ scopeKey: "cloud/kubernetes/kind-x/d", indexVersion: "gone" }], kinds, store)).toBeUndefined();
  });
});

describe("behold cold-start: --help names the families public text names", () => {
  it("says the named families, their sign-in, their records schemes and their nouns", () => {
    expect(USAGE).toContain("It reads AWS accounts, Kubernetes clusters, Azure subscriptions, Google Cloud\nprojects and Cloudflare accounts. Sign-in:\n  AWS: your credentials in this shell (a profile, or AWS_* variables).\n  Kubernetes:");
    // Every named provider's sign-in says where its scope comes from, and no line is wider than 79 columns.
    expect(USAGE).toContain("EKS cluster the code reads: your AWS credentials.");
    expect(USAGE.replace(/\n +/g, " ")).toContain("Azure: your az login. behold asks az for a token and takes the subscription from az.");
    expect(USAGE.replace(/\n +/g, " ")).toContain("Google Cloud: your gcloud login. behold asks gcloud for a fresh token for each run and takes the project from gcloud.");
    const signIn = USAGE.slice(USAGE.indexOf("Sign-in:"), USAGE.indexOf("Sign-in:") + 700).split("\n\n")[0]!;
    for (const l of signIn.split("\n")) expect(l.length, l).toBeLessThanOrEqual(79);
    expect(USAGE).toContain("azblob://account/container[/prefix]?resource_group=<group>");
    expect(USAGE).toContain("gs://bucket[/prefix]");
    expect(USAGE).toMatch(/It lists the account, cluster,\ssubscription or project the code uses/);
    expect(USAGE).toMatch(/the regions,\snamespaces, locations or zones from the code/);
    expect(USAGE).toMatch(/a sign-in for another account, cluster, subscription or\s+project/);
    expect(USAGE.replace(/\n +/g, " ")).toContain("Cloudflare: an API token in CLOUDFLARE_API_TOKEN. CLOUDFLARE_ACCOUNT_ID names the account when the code takes it from a variable.");
  });
});

describe("behold cold-start: an estate rebuilt since its matches", () => {
  it("says so at the start when most matched objects are gone from the latest listing", () => {
    const store = mkdtempSync(join(tmpdir(), "rebuilt-"));
    const dir = join(store, "index", "cloud", "aws", "123456789012", "d");
    mkdirSync(dir, { recursive: true });
    const node = (i: number) => `aws/123456789012/us-east-1/AWS::SQS::Queue/q-${i}`;
    writeFileSync(join(dir, "v2.json"), JSON.stringify({ graph: { nodes: [{ id: node(1) }, { id: "aws/123456789012/us-east-1/AWS::SQS::Queue/new" }] } }));
    const pairing = [{ report: { paired: [1, 2, 3, 4, 5, 6].map((i) => ({ address: `aws_sqs_queue.q${i}`, node: node(i) })) } }];
    const src = [{ scopeKey: "cloud/aws/123456789012/d", indexVersion: "v2" }];
    expect(staleMatches(src, pairing, store)).toBe("5 of 6 matched resources are gone from the latest listing: the estate was rebuilt since these matches were made. Match again before going on: delete each folder's pairs file, then run behold cold-start again.");
    writeFileSync(join(dir, "v2.json"), JSON.stringify({ graph: { nodes: [1, 2, 3, 4, 5, 6].map((i) => ({ id: node(i) })) } }));
    expect(staleMatches(src, pairing, store)).toBe("");
  });
});

describe("behold cold-start: a generated value read by others, kept in the cloud", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  it("shows behold's edit, writes it on write, and says why when it cannot", async () => {
    const posts: Any[] = [];
    let err = "";
    let refreshed = 0;
    const shown = { ok: true, sha: "a".repeat(64), variables: ["kept_tls_private_key_k_private_key_pem"], ignores: [{ address: "kubernetes_secret_v1.tls", arguments: ["data"] }], edits: [{ file: "app/kept-values.tf", created: true, diff: ['+variable "kept_tls_private_key_k_private_key_pem" {'] }, { file: "app/main.tf", created: false, diff: ['-resource "tls_private_key" "k" {'] }] };
    const s = {
      io: { stderr: (t: string) => (err += t) },
      get: async () => shown,
      post: async (path: string, body: Any) => (posts.push({ path, body }), { status: 200, body: { written: ["app/kept-values.tf", "app/main.tf"] } }),
      noteEdit() {},
      refresh: async () => void refreshed++,
    };
    const k = await keepValueHold(s as Any, { dir: "app", key: "app" }, "tls_private_key.k");
    if (!("hold" in k)) throw new Error(k.none);
    expect(k.hold.code).toBe("keep-value.app.tls_private_key.k");
    expect(k.hold.text).toBe("tls_private_key.k is read by kubernetes_secret_v1.tls (data). No import brings its value back, and the cloud holds it. behold can keep it there.");
    expect(k.hold.detail!.slice(0, 2)).toEqual(["Its block is commented out. Each reader reads a sensitive variable with an empty default, and ignores changes to that argument.", "No file holds the value. A plain plan needs no input."]);
    expect(k.hold.recommend).toBe("write");
    expect(await k.hold.apply!("write")).toBeUndefined();
    expect(posts).toEqual([{ path: "/api/cold-start/keep-value", body: { root: "app", address: "tls_private_key.k", sha: shown.sha } }]);
    expect(err).toBe("Edited app/kept-values.tf, app/main.tf: tls_private_key.k is kept where the cloud holds it.\n");
    expect(refreshed).toBe(1);
    const none = await keepValueHold({ ...s, get: async () => ({ ok: true, none: "output pem (main.tf:20) reads it another way." }) } as Any, { dir: "app", key: "app" }, "tls_private_key.k");
    expect(none).toEqual({ none: "output pem (main.tf:20) reads it another way." });
  });
});

describe("behold cold-start: a secret's prompt says where the value lives", () => {
  it("shows the hold's where-line above the echo-off line", () => {
    const where = "It is inside aws_ssm_parameter.dsn's value, URL-encoded, in this text: \"postgres://orders:${urlencode(random_password.orders_db.result)}@db\"";
    expect(valueDetail({ secret: true, detail: [where, "It is kept in memory only and never printed or written."] })).toEqual([where]);
    expect(valueDetail({ detail: [where] })).toEqual([]);
  });
});

describe("behold cold-start: Done's list ends where the list ends", () => {
  it("keeps the updates that changed no value on their own line, never inside the last item", () => {
    const kept = "1 update kept every value your live resources report; the provider still ran its update, so the cloud may have recorded a new modification time.";
    expect(doneLines([`The applies changed 2 resources. Changed in place: aws_sns_topic.digest (tags), aws_lambda_function.h (filename).\n${kept}`])).toEqual(["The applies changed 2 resources.", "Changed in place:", "- aws_sns_topic.digest (tags)", "- aws_lambda_function.h (filename)", kept]);
  });
});

describe("behold cold-start: walk15's small words", () => {
  it("runs a tool's own words, and keeps a fix sentence whole", () => {
    expect(doing("terraform plan", "data")).toBe("Running terraform plan for data");
    expect(wizWords("The tool's own message is below. Fix what it names and run it again.")).toBe("The tool's own message is below. Fix what it names.");
  });
  it("offers a folder's non-secret values no tfvars file sets", () => {
    const dir = mkdtempSync(join(tmpdir(), "tfvars-"));
    writeFileSync(join(dir, "variables.tf"), 'variable "env" {\n  type = string\n}\nvariable "vpc_cidr" {}\nvariable "token" {\n  sensitive = true\n}\nvariable "region" {}\n');
    writeFileSync(join(dir, "dev.tfvars"), 'region = "us-east-2"\n');
    expect(tfvarsValues(dir, { env: "prod", vpc_cidr: "10.0.0.0/16", token: "x", region: "us-east-2", other: "y" }, ["token"])).toEqual({ env: "prod", vpc_cidr: "10.0.0.0/16" });
  });
});

describe("behold cold-start: the imports file says when it goes once", () => {
  it("leaves that to the engine's own line", () => {
    expect(IMPORTS_NOTE).not.toMatch(/Remove|Delete/);
  });
});

describe("behold cold-start: a secret's read back is offered only where a resource holds it", () => {
  it("names the resource whose argument is exactly the variable, and none otherwise", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-cs-holder-"));
    writeFileSync(join(d, "main.tf"), 'resource "azurerm_key_vault_secret" "partner" {\n  name  = "partner"\n  value = var.partner_api_token\n}\n\nresource "x_y" "z" {\n  v = "${var.other}"\n}\n');
    expect(codeHolder(d, "partner_api_token")).toBe("azurerm_key_vault_secret.partner");
    expect(codeHolder(d, "other")).toBe("");
    expect(codeHolder(join(d, "none"), "partner_api_token")).toBe("");
  });
});

describe("behold cold-start: the recommended choice is said everywhere", () => {
  const h = (choices: { value: string; text: string; label?: string }[], extra = {}) => withRecommend({ code: "c", unit: "", text: "t", choices, flag: "f", apply: async () => undefined, ...extra } as never) as { recommend?: string };
  it("is the one it names, else the one its words mark, else the only choice", () => {
    expect(h([{ value: "a", text: "A" }, { value: "b", text: "B" }], { recommend: "b" }).recommend).toBe("b");
    expect(h([{ value: "import", text: "Keep it", label: "keep the live value in state (recommended)" }, { value: "out", text: "Out" }]).recommend).toBe("import");
    expect(h([{ value: "accept", text: "Accept it" }]).recommend).toBe("accept");
    expect(h([{ value: "a", text: "A" }, { value: "b", text: "B" }]).recommend).toBeUndefined();
  });
});

describe("behold cold-start: a folder that reads another's state", () => {
  it("is shown after the folder it reads, at every stop, and nothing of it is asked before that folder's state is back", async () => {
    const h = harness({ reads: true });
    const outs: string[] = [];
    let r = await h.run(FIRST);
    outs.push(r.out);
    r = await h.run(["--answer", "backend.net=write"]);
    outs.push(r.out);
    expect(outs.some((o) => o.includes("Folders in the order to do them:"))).toBe(true);
    for (const out of outs) {
      const list = out.slice(out.indexOf("Folders in the order to do them:"));
      if (!list.includes("Folders in the order")) continue;
      expect(list.indexOf(" net ")).toBeGreaterThan(-1);
      expect(list.indexOf(" net ")).toBeLessThan(list.indexOf(" app "));
      // No question of app's comes while net's state is not back.
      expect(out).not.toMatch(/--answer [a-z-]+\.app\./);
    }
  });
});

describe("behold cold-start: the apply question counts only what writes", () => {
  it("leaves a quiet update out of the count and the names", () => {
    const u = { key: "app", dir: "app", label: "app" } as never;
    const p = { counts: { import: 24, add: 0, change: 2, destroy: 0 }, allQuiet: false, updates: [{ address: "aws_lambda_function.orders_handler" }, { address: "aws_sns_topic_subscription.order_events_to_handler" }], quiet: [{ address: "aws_sns_topic_subscription.order_events_to_handler" }], overwrites: [], generated: [] };
    expect(planOffer(p, "l", "p", 1, u)!.effect).toBe("This writes the state. It also changes 1 resource in your account: aws_lambda_function.orders_handler.");
  });
});

describe("behold cold-start: --records names the store each estate file is written with", () => {
  const STORES: [string, string][] = [
    ["file://.tofu-records", 'record_store "local" {\n  path = ".tofu-records"\n}'],
    ["gs://acme-records", 'record_store "gcs" {\n  bucket = "acme-records"\n}'],
    ["azblob://acmerecords/records?resource_group=rg-1", 'record_store "azurerm" {\n  storage_account_name = "acmerecords"\n  container_name       = "records"\n  resource_group_name  = "rg-1"\n}'],
  ];
  /** Walk to Choose and answer each question as pasted, until every folder's estate file is written. */
  async function walk(h: ReturnType<typeof harness>, records: string, folders: string[]) {
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    let argv = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--records", records];
    const shown: string[] = [];
    for (let i = 0; i < 16 && !folders.every((f) => existsSync(join(h.dir, f, "estate.chdf.hcl"))); i++) {
      const r = await h.run(argv, { env });
      expect(r.out + r.err, r.out).not.toMatch(/\b(bucket|bucketRegion) is needed/);
      expect(r.out + r.err, r.out).not.toContain("The file was refused");
      if (r.out.includes("behold writes this file as")) shown.push(r.out);
      // The person's line that writes the tags: the folder is stamped, and the next run goes on.
      const line = /cd (\w+) && \S+ \S+ live-import /.exec(r.out);
      if (r.code === EXIT.apply && line) {
        h.engine.stamped.add(line[1]!);
        argv = [];
        continue;
      }
      argv = pasted(r.out);
    }
    return shown;
  }

  for (const [records, block] of STORES) {
    it(`writes each folder's file with ${records.split(":")[0]} records, as the screen showed it`, async () => {
      const h = harness();
      const shown = await walk(h, records, ["net", "app"]);
      for (const f of ["net", "app"]) {
        const text = readFileSync(join(h.dir, f, "estate.chdf.hcl"), "utf8");
        expect(text).toContain(block);
        expect(text).toContain(`estate = "`);
      }
      // The screen's preview is the file written.
      expect(shown.join("\n")).toContain(block.split("\n")[0]);
      expect(h.posts.filter((p) => p.path === "/api/cold-start/estate-file").every((p) => (p.body.inputs as { records?: string }).records)).toBe(true);
    });
  }

  it("writes the file of a folder deployed twice with a local store: no estate, the store relative to the folder", async () => {
    const h = harness({ deploy: true });
    await walk(h, "file://.tofu-records", ["net", "app"]);
    const text = readFileSync(join(h.dir, "app", "estate.chdf.hcl"), "utf8");
    expect(text).toContain("# This folder is deployed more than once");
    expect(text).not.toContain("estate = ");
    expect(text).toContain('record_store "local" {\n  path = ".tofu-records"\n}');
  });

  it("names the stores two folders joined by a read can share, before any work", async () => {
    const h = harness({ reads: true });
    const r = await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--records", "file://.tofu-records"]);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain("app reads net's outputs, and a file:// store keeps each folder's records inside that folder, so give the two a store they share: --records s3://bucket[/prefix], gs://bucket[/prefix] or azblob://account/container[/prefix]?resource_group=<group>.");
    expect(h.calls).toEqual([]);
  });

  it("takes a folder inside each Terraform folder at the flag", async () => {
    const h = harness();
    const r = await h.run(["--ending", "stateless", "--records", "file:///var/records"]);
    expect(r.code).toBe(EXIT.usage);
    expect(r.err).toContain("--records file:///var/records: file://<folder> names a folder inside each Terraform folder, such as file://.tofu-records.");
  });
});

describe("behold cold-start: a value the listed resources carry beside the code's literal tags", () => {
  it("offers it marked before Match, with how many resources carry it", async () => {
    const h = harness({ needs: { app: [{ name: "env" }] } });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "env" {\n  type = string\n}\nlocals {\n  labels = {\n    "example.com/team" = "orders"\n    "example.com/env"  = var.env\n  }\n}\n');
    const idx = join(h.dir, "..", "data", "behold", "index", "cloud", "aws", ACCT, "d");
    mkdirSync(idx, { recursive: true });
    const node = (n: string, team: string, env: string) => ({ id: `x/${n}`, kind: "K", attrs: {}, nativeId: n, tags: { "example.com/team": team, "example.com/env": env } });
    // Another team's resources carry another value: only the ones with every literal entry count.
    writeFileSync(join(idx, "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [node("a", "orders", "prod"), node("b", "orders", "prod"), node("c", "comms", "stage")] } }));
    const r = await h.run(FIRST);
    expect(r.out).toContain("app needs env. Found prod from example.com/env on 2 live resources.");
    expect(r.out).toContain("--var env=prod");
  });
});

describe("behold cold-start: an import the code would make again, and an add left out at Match", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  const CODE = 'resource "aws_vpc" "main" {\n  instance_tenancy = "dedicated"\n}\n';
  /** app's aws_vpc.main sets instance_tenancy otherwise than the import read it: a replace until the code ignores it or says the read value. */
  const tenancy = (o: { sensitive?: boolean; update?: boolean; root?: string } = {}) => (root: string, cwd: string) => {
    if (root !== (o.root ?? "app") || existsSync(join(cwd, "terraform.tfstate"))) return undefined;
    const code = readFileSync(join(cwd, "main.tf"), "utf8");
    if (!code.includes('instance_tenancy = "dedicated"') || code.includes("ignore_changes")) return undefined;
    return {
      resource_changes: [
        { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["delete", "create"], importing: { id: "vpc-app" }, replace_paths: [["instance_tenancy"]], before: { instance_tenancy: o.sensitive ? "(sensitive value)" : "default", id: "vpc-app" }, after: { instance_tenancy: o.sensitive ? "(sensitive value)" : "dedicated" }, after_unknown: { id: true }, ...(o.sensitive ? { before_sensitive: { instance_tenancy: true }, after_sensitive: { instance_tenancy: true } } : {}) } },
        ...(o.update ? [{ address: "aws_subnet.a", mode: "managed", type: "aws_subnet", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "subnet-a" }, before: { tags: {} }, after: { tags: { team: "a" } }, after_unknown: {} } }] : []),
      ],
    };
  };
  const start = async (h: ReturnType<typeof harness>, root = "app") => {
    writeFileSync(join(h.dir, root, "main.tf"), readFileSync(join(h.dir, root, "main.tf"), "utf8").replace('resource "aws_vpc" "main" {}\n', CODE));
    await h.run(FIRST);
    return h.run(["--answer", `backend.${root === "." ? "root" : root}=write`, ...OLD]);
  };
  const hold = async (h: ReturnType<typeof harness>, code: string) => ((await h.json(["--status"])).doc.holds as Any[]).find((x) => x.code === code);

  it("asks one question with three choices, marks none without evidence, and says why", async () => {
    const h = harness({ show: tenancy() });
    const r = await start(h);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("aws_vpc.main would be made again because instance_tenancy in the code differs from what the import read.");
    expect(r.out).toContain("--answer 'ignore.app.aws_vpc.main=ignore|set|leave'");
    expect(r.out).toContain("An import may fill an argument the cloud does not return with the provider's default");
    expect(r.out).not.toMatch(/check again|terraform apply/);
    // --status --json carries the same question and choices, none recommended.
    const j = await hold(h, "ignore.app.aws_vpc.main");
    expect(j.choices.map((c: Any) => c.value)).toEqual(["ignore", "set", "leave"]);
    expect(j.answer).toBe("--answer 'ignore.app.aws_vpc.main=ignore|set|leave'");
    expect(j.detail).toContain(IMPORT_READ_NOTE);
    expect(r.out).not.toContain("(recommended)");
    expect(j.choices.find((c: Any) => c.value === "set").text).toBe('Set the code to what the import read: instance_tenancy = "default"');
  });

  it("ignore writes the lifecycle edit and plans again", async () => {
    const h = harness({ show: tenancy() });
    await start(h);
    const r = await h.run(["--answer", "ignore.app.aws_vpc.main=ignore"]);
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain("ignore_changes = [instance_tenancy]");
    expect(r.err).toContain("aws_vpc.main ignores instance_tenancy. It plans again.");
    expect(r.out).not.toContain("would be made again");
    expect(r.out).toContain("1 to import, 0 to add, 0 to change, 0 to destroy");
  });

  it("set writes the value the import read into the code and plans again", async () => {
    const h = harness({ show: tenancy() });
    await start(h);
    const r = await h.run(["--answer", "ignore.app.aws_vpc.main=set"]);
    const code = readFileSync(join(h.dir, "app", "main.tf"), "utf8");
    expect(code).toContain('instance_tenancy = "default"');
    expect(code).not.toContain("ignore_changes");
    expect(r.out).not.toContain("would be made again");
    expect(r.out).toContain("1 to import, 0 to add, 0 to change, 0 to destroy");
  });

  it("leave sets the folder aside so the others go on, and stops as before when none can", async () => {
    const h = harness({ show: tenancy() });
    await start(h);
    const r = await h.run(["--answer", "ignore.app.aws_vpc.main=leave"]);
    expect(r.err).toContain("app is set aside. behold goes on with the other folders.");
    expect(r.out).toContain("backend.net");
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain('instance_tenancy = "dedicated"');
    // The only folder cannot wait: the stop as it was, nothing written.
    const k = harness({ show: tenancy({ root: "small" }), rootOnly: true });
    await start(k, ".");
    const once = await k.run(["--answer", "ignore.root.aws_vpc.main=leave"]);
    expect(once.code).toBe(EXIT.fix);
    expect(once.out).toContain("Not ready: 1 to import, 1 to add, 0 to change, 1 to destroy.");
    expect(readFileSync(join(k.dir, "main.tf"), "utf8")).toContain('instance_tenancy = "dedicated"');
  });

  it("recommends ignore only when the engine proves every forcing argument unread", async () => {
    const writing = [{ address: "aws_subnet.a", attributes: ["tags"] }];
    const proof = (proven: boolean) => [{ address: "aws_vpc.main", paths: [{ path: "instance_tenancy", steps: ["instance_tenancy"], proven, ...(proven ? {} : { reason: "the provider's read takes this argument from the cloud" }) }] }];
    const h = harness({ show: tenancy({ update: true }), classifyPlan: { ran: true, update: 1, writing_updates: writing, unread_replace_paths: proof(true) } });
    let r = await start(h);
    expect(r.out).toContain("--answer 'ignore.app.aws_vpc.main=ignore|set|leave'");
    expect(r.out).toMatch(/^ {2}ignore: .*\(recommended\)$/m);
    expect(pasted(r.out)).toContain("ignore.app.aws_vpc.main=ignore");
    expect(r.out).toContain(IGNORE_UNREAD_NOTE);
    expect(r.out).not.toContain("An import may fill an argument");
    // Not proven, or proven only as a quiet update's unread_only (a replace is never one): neither is marked.
    for (const plan of [
      { ran: true, update: 1, writing_updates: writing, unread_replace_paths: proof(false) },
      { ran: true, update: 1, quiet_updates: [{ address: "aws_vpc.main", classes: ["unread_only"], unread_only: ["instance_tenancy"] }], writing_updates: writing },
    ]) {
      const k = harness({ show: tenancy({ update: true }), classifyPlan: plan });
      r = await start(k);
      expect(r.out).not.toContain("(recommended)");
      expect(r.out).not.toContain("ignore.app.aws_vpc.main=ignore\n");
      expect(r.out).toContain("An import may fill an argument");
    }
  });

  it("on screens: the question marks no choice, and a digit picks one", async () => {
    const h = harness({ show: tenancy() });
    await start(h);
    const t = scriptedTerm(["2", "q"]);
    await h.run([], { term: t });
    const out = t.out.join("");
    expect(out.replace(/\s+/g, " ")).toContain("terraform would make aws_vpc.main again: instance_tenancy in the code differs from what the import read.");
    expect(out).toContain("[Enter] choose   [v] view in behold   [q] stop");
    expect(out).toContain("  1  ignore it in the code\n  2  set the code to what the import read\n  3  leave it for me");
    expect(out).not.toContain("(recommended)");
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain('instance_tenancy = "default"');
  });

  it("never offers to write a sensitive argument's value", async () => {
    const h = harness({ show: tenancy({ sensitive: true }) });
    const r = await start(h);
    expect(r.out).toContain("--answer 'ignore.app.aws_vpc.main=ignore|leave'");
    const j = await hold(h, "ignore.app.aws_vpc.main");
    expect(j.choices.map((c: Any) => c.value)).toEqual(["ignore", "leave"]);
    expect(r.out).not.toContain("sensitive value");
    expect((await h.run(["--answer", "ignore.app.aws_vpc.main=set"])).out).toContain("set is not a choice here");
  });

  it("an EKS-shaped plan: a create-time argument in a block is ignored or left, and the OIDC provider left out at Match goes back to Match", async () => {
    const OIDC = "aws_iam_openid_connect_provider.cluster";
    const ARN = `arn:aws:iam::${ACCT}:oidc-provider/oidc.example/id/0`;
    const report = { app: () => ({ pairs: [{ address: "aws_eks_cluster.main", id: "demo" }, { address: "aws_iam_role.tracker", id: "tracker" }], unpaired: [{ address: OIDC, type: "aws_iam_openid_connect_provider", status: "not_listed" }] }) };
    const show = (root: string, cwd: string) => {
      if (root !== "app" || existsSync(join(cwd, "terraform.tfstate"))) return undefined;
      const code = readFileSync(join(cwd, "eks.tf"), "utf8");
      const paired = readFileSync(join(cwd, "pairs.jsonl"), "utf8").includes(OIDC);
      return {
        resource_changes: [
          ...(code.includes("ignore_changes")
            ? []
            : [{ address: "aws_eks_cluster.main", mode: "managed", type: "aws_eks_cluster", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["delete", "create"], importing: { id: "demo" }, replace_paths: [["access_config", 0, "bootstrap_cluster_creator_admin_permissions"]], before: { name: "demo", access_config: [{ authentication_mode: "API", bootstrap_cluster_creator_admin_permissions: true }] }, after: { name: "demo", access_config: [{ authentication_mode: "API", bootstrap_cluster_creator_admin_permissions: false }] }, after_unknown: { access_config: [{}] } } }]),
          ...(paired ? [] : [{ address: OIDC, mode: "managed", type: "aws_iam_openid_connect_provider", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["create"], before: null, after: { url: "https://oidc.example/id/0" }, after_unknown: { arn: true } } }]),
          { address: "aws_iam_role.tracker", mode: "managed", type: "aws_iam_role", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: [paired ? "no-op" : "update"], importing: { id: "tracker" }, before: { assume_role_policy: "{}" }, after: { assume_role_policy: paired ? "{}" : null }, after_unknown: paired ? {} : { assume_role_policy: true } } },
        ],
        configuration: { root_module: { resources: [{ address: "aws_eks_cluster.main", expressions: {} }, { address: OIDC, expressions: {} }, { address: "aws_iam_role.tracker", expressions: { assume_role_policy: { references: [`${OIDC}.arn`, OIDC] } } }] } },
      };
    };
    const h = harness({ report, show });
    writeFileSync(join(h.dir, "app", "eks.tf"), `resource "aws_eks_cluster" "main" {\n  name = "demo"\n\n  access_config {\n    authentication_mode                         = "API"\n    bootstrap_cluster_creator_admin_permissions = false\n  }\n}\n\nresource "aws_iam_openid_connect_provider" "cluster" {\n  url = "https://oidc.example/id/0"\n}\n\nresource "aws_iam_role" "tracker" {\n  name               = "tracker"\n  assume_role_policy = jsonencode({ Federated = aws_iam_openid_connect_provider.cluster.arn })\n}\n`);
    let r = await h.run(FIRST);
    expect(r.out).toContain(`match.app.${OIDC}`);
    // Left out at Match, as the walk did.
    r = await h.run(["--answer", `match.app.${OIDC}=out`, "--answer", "backend.app=write", ...OLD]);
    for (let i = 0; i < 3 && !r.out.includes(`add.app.${OIDC}`); i++) r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.code).toBe(EXIT.hold);
    // Two questions, never a lone "check again": the add left out at Match, and the replace.
    expect(r.out).toContain(`The plan would make ${OIDC}, which was left out at Match. If it exists, match it. If it is new, take it out and set its block aside. 1 block reads it and leaves with it, 1 of them matched: aws_iam_role.tracker (paired: will be left out too).`);
    expect(r.out).toContain(`--answer 'add.app.${OIDC}=match|out|later|leave'`);
    expect(r.out).toContain("--answer 'ignore.app.aws_eks_cluster.main=ignore|leave'");
    expect(r.out).not.toMatch(/check again|create it/i);
    const st = await h.json(["--status"]);
    const holds = st.doc.holds as Any[];
    expect(holds.map((x) => x.code)).toEqual([`add.app.${OIDC}`, "ignore.app.aws_eks_cluster.main"]);
    expect(holds[0].choices.map((c: Any) => c.value)).toEqual(["match", "out", "later", "leave"]);
    expect(holds[1].choices.map((c: Any) => c.value)).toEqual(["ignore", "leave"]);
    // The engine named nothing it could be: leaving it out is the marked choice of the add; the replace marks nothing.
    expect(holds[0].choices.find((c: Any) => c.value === "out").text).toMatch(/\(recommended\)$/);
    expect(holds[1].choices.some((c: Any) => /recommended/.test(c.text))).toBe(false);
    // The replace ignored; the OIDC provider back at Match, where its import id is typed.
    r = await h.run(["--answer", "ignore.app.aws_eks_cluster.main=ignore", "--answer", `add.app.${OIDC}=match`]);
    expect(readFileSync(join(h.dir, "app", "eks.tf"), "utf8")).toContain("ignore_changes = [access_config]");
    expect(r.out).toContain(`match.app.${OIDC}`);
    expect(r.out).toContain("id:<import id>");
    r = await h.run(["--answer", `match.app.${OIDC}=id:${ARN}`]);
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain(ARN);
    expect(r.out).not.toContain(`add.app.${OIDC}`);
    expect(r.out).not.toContain("would be made again");
  });

  it("an EKS-shaped replace forced by a nested argument: recommended with the engine's proof, and the edit names that path", async () => {
    const PATH = "access_config[0].bootstrap_cluster_creator_admin_permissions";
    const report = { app: () => ({ pairs: [{ address: "aws_eks_cluster.main", id: "demo" }], unpaired: [] }) };
    const show = (root: string, cwd: string) => {
      if (root !== "app" || existsSync(join(cwd, "terraform.tfstate"))) return undefined;
      if (readFileSync(join(cwd, "eks.tf"), "utf8").includes("ignore_changes")) return { resource_changes: [] };
      return {
        resource_changes: [
          { address: "aws_eks_cluster.main", mode: "managed", type: "aws_eks_cluster", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["delete", "create"], importing: { id: "demo" }, replace_paths: [["access_config", 0, "bootstrap_cluster_creator_admin_permissions"]], before: { name: "demo", access_config: [{ authentication_mode: "API", bootstrap_cluster_creator_admin_permissions: true }] }, after: { name: "demo", access_config: [{ authentication_mode: "API", bootstrap_cluster_creator_admin_permissions: false }] }, after_unknown: { access_config: [{}] } } },
        ],
      };
    };
    const proven = { ran: true, replace: 1, unread_replace_paths: [{ address: "aws_eks_cluster.main", paths: [{ path: PATH, steps: ["access_config", 0, "bootstrap_cluster_creator_admin_permissions"], proven: true }] }] };
    const walk = async (classifyPlan?: Record<string, unknown>) => {
      const h = harness({ report, show, ...(classifyPlan ? { classifyPlan } : {}) });
      writeFileSync(join(h.dir, "app", "eks.tf"), `resource "aws_eks_cluster" "main" {\n  name = "demo"\n\n  access_config {\n    authentication_mode                         = "API"\n    bootstrap_cluster_creator_admin_permissions = false\n  }\n}\n`);
      let r = await h.run(FIRST);
      r = await h.run(["--answer", "backend.app=write", ...OLD]);
      for (let i = 0; i < 3 && !r.out.includes("ignore.app.aws_eks_cluster.main"); i++) r = await h.run(["--answer", "backend.app=write", ...OLD]);
      return { h, r };
    };
    // With the engine's list: recommended, the screen says why, and the edit names the nested path.
    const { h, r } = await walk(proven);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer 'ignore.app.aws_eks_cluster.main=ignore|leave'");
    expect(r.out).toMatch(/^ {2}ignore: .*\(recommended\)$/m);
    expect(r.out).toContain(IGNORE_UNREAD_NOTE);
    expect(r.out).toContain(PATH);
    const j = await hold(h, "ignore.app.aws_eks_cluster.main");
    expect(j.detail).toContain(IGNORE_UNREAD_NOTE);
    expect(j.detail.some((l: string) => l.includes(`ignore_changes = [${PATH}]`))).toBe(true);
    await h.run(["--answer", "ignore.app.aws_eks_cluster.main=ignore"]);
    expect(readFileSync(join(h.dir, "app", "eks.tf"), "utf8")).toContain(`ignore_changes = [${PATH}]`);
    // Without it: nothing marked, and the edit stays the whole argument.
    const w = await walk();
    expect(w.r.out).toContain("--answer 'ignore.app.aws_eks_cluster.main=ignore|leave'");
    expect(w.r.out).not.toContain("(recommended)");
    expect(w.r.out).not.toContain(IGNORE_UNREAD_NOTE);
    await w.h.run(["--answer", "ignore.app.aws_eks_cluster.main=ignore"]);
    expect(readFileSync(join(w.h.dir, "app", "eks.tf"), "utf8")).toContain("ignore_changes = [access_config]");
  });
});

describe("behold cold-start: a folder deployed twice, moving to a new backend, in the wizard", () => {
  /** Walk without a terminal until every unit is tagged; app's plan then updates aws_vpc.main, which the engine proves writes nothing. */
  async function taggedTwice() {
    const h = harness({ deploy: true });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    h.engine.planIn = "app";
    h.engine.plan = "unread";
    h.engine.classify = "unread";
    let argv = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--records", "file://.tofu-records"];
    const seen: string[] = [];
    for (let i = 0; i < 24; i++) {
      const r = await h.run(argv, { env });
      seen.push(r.out);
      const line = /cd (\w+) && \S+ \S+ live-import /.exec(r.out);
      if (r.code === EXIT.apply && line) {
        h.engine.stamped.add(line[1]!);
        argv = [];
        continue;
      }
      if (r.code !== EXIT.hold) break;
      argv = pasted(r.out);
    }
    return { h, env, seen };
  }

  const quiet = { runLine: async () => 1, openUrl: () => undefined, copy: () => true };
  const first = (out: string) => {
    const m = /\n(app \((?:prod|stage)\))[^\n]*\n/.exec(out.slice(out.indexOf("Cold Start")));
    return m ? m[1] : "";
  };

  it("sets one deployment aside while the other goes on, applies each saved plan with its input closed, and keeps the set-aside across a restart until the folder's files change", async () => {
    const { h, env } = await taggedTwice();
    // l shows the line, s sets the deployment aside.
    let t = scriptedTerm([{ line: "l" }, { line: "s" }, { line: "q" }]);
    await h.run([], { env, term: t, ...quiet });
    let out = t.out.join("");
    // prod's saved plan applies with its input closed and its own variables file: the engine plans again before it writes, with the variables a plain apply collects.
    expect(out).toMatch(/units\/app\/prod\/engine-home \S+ apply -input=false -var-file=prod\.tfvars \S+plan\.tfplan/);
    expect(out).toContain("app (prod) is set aside. behold goes on with the other folders.");
    // stage, in the same folder, goes on.
    const after = out.slice(out.indexOf("app (prod) is set aside."));
    expect(after).toContain("app (stage)");
    expect(after).not.toContain("app (prod) is tagged");
    // A new run of the wizard in the same walk: prod is still aside, stage is first.
    t = scriptedTerm([{ line: "q" }]);
    await h.run([], { env, term: t, ...quiet });
    out = t.out.join("");
    expect(first(out)).toBe("app (stage)");
    expect(out).not.toContain("app (prod) is tagged");
    // The person changed prod's variables: the set-aside ends, and prod is asked again.
    writeFileSync(join(h.dir, "app", "prod.tfvars"), 'env = "prod"\nextra = 1\n');
    t = scriptedTerm([{ line: "q" }]);
    await h.run([], { env, term: t, ...quiet });
    out = t.out.join("");
    expect(out).toContain("app (prod) is tagged");
  });
});

describe("behold cold-start: moving to a new backend, a folder others read, in the wizard", () => {
  it("tags the folder read, handles its plan, publishes its outputs, offers the reader's edit, and only then matches the reader again: the reader is asked nothing before", async () => {
    let repo = "";
    const repointed = () => existsSync(join(repo, "app", "remote.tf")) && readFileSync(join(repo, "app", "remote.tf"), "utf8").includes("terraform_estate_outputs");
    // app's queue renders its import id only from net's published outputs: before the edit it matches nothing, with an unrelated queue listed.
    const h = harness({
      reads: true,
      report: {
        app: () => (repointed() ? { pairs: [{ address: "aws_sqs_queue.q", id: "q-app" }] } : { unmatched: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", reason: "Its import id does not render from configuration. Pair it from a log or by hand.", candidates: [] }], unclaimed: [{ node: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/unrelated`, type: "aws_sqs_queue", id: "unrelated", name: "unrelated", tags: {} }] }),
      },
    });
    repo = h.dir;
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "q" {\n  name = local.vpc\n}\n');
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    const order: string[] = [];
    const runLine = async (line: string, _cwd: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("live-import") && line.includes("-approve")) {
        order.push(`tag ${root}`);
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
        return 0;
      }
      if (/ apply /.test(line)) {
        order.push(`apply ${root}`);
        if (root === "net") h.engine.published.add("vpc_id");
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
        return 0;
      }
      return 0;
    };
    const pairsOfApp = () => h.calls.filter((c) => c.cwd.endsWith("/app") && c.args.some((a) => a.startsWith("-pair-out="))).map((c) => c);
    const t = autoTerm(60, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "token=s3cret"], { env, term: t as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const at = (re: RegExp) => screens.findIndex((x) => re.test(x));
    const tagNet = screens.findIndex((x) => /net: ready with 0 to add/.test(x));
    const publish = at(/net has not published vpc_id yet/);
    const edit = at(/net has published vpc_id\./);
    // The reader's hand screen never comes: it waited, and its match after the edit pairs it.
    expect(at(/aws_sqs_queue\.q[^\n]* matches nothing listed/), screens.join("\n=====\n")).toBe(-1);
    expect(tagNet, screens.join("\n=====\n")).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(tagNet);
    expect(edit).toBeGreaterThan(publish);
    expect(order.slice(0, 2)).toEqual(["tag net", "apply net"]);
    expect(repointed()).toBe(true);
    // app was matched only after its edit, and that match paired the queue.
    expect(pairsOfApp().length).toBeGreaterThanOrEqual(1);
    expect(readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8")).toContain('"q-app"');
  });
});

describe("behold cold-start: moving to a new backend, readers whose kubernetes provider takes its context from another folder's output, in the wizard", () => {
  const cloud = (name: string) => `terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "${name}"\n    }\n  }\n}\n`;
  const readNet = 'data "terraform_remote_state" "net" {\n  backend = "remote"\n\n  config = {\n    organization = "acme"\n    workspaces = {\n      name = "net"\n    }\n  }\n}\n\nprovider "kubernetes" {\n  config_context = data.terraform_remote_state.net.outputs.kube_context\n}\n';
  const HELM_REASON = 'There is no identity knowledge for resource type "helm_release", so this run cannot read or verify it.';
  const STOCK = { live_import_ids: "v1", approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 1, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null };

  it("reads a repointed reader's context from the outputs its upstream published, keeps every folder counted, pairs the readers again, and takes an edge-shaped folder through its unmarked type and generated value before its tag write", async () => {
    let dir = "";
    const code = (root: string, f: string) => readFileSync(join(dir, root, f), "utf8");
    const out = (root: string, re: RegExp) => re.test(code(root, "main.tf"));
    const h = harness({
      k8s: true,
      more: ["kube", "edge"],
      report: {
        // The engine pairs both helm and the namespace at Match; the key is a value terraform generated.
        edge: () => ({ pairs: [{ address: "kubernetes_namespace_v1.edge", id: "edge" }, { address: "helm_release.web", id: "default/web" }], unpaired: [{ address: "tls_private_key.k", type: "tls_private_key", status: "not_listed", reason: "tls_private_key.k is a value terraform generated; no listing holds it." }] }),
        kube: () => ({ pairs: [{ address: "kubernetes_namespace_v1.apps", id: "apps" }] }),
      },
      // edge's dry run: the helm release is outside the marker subset, and the key is generated with no import, until each is left out.
      dry: (root) => {
        if (root !== "edge") return undefined;
        const helm = out("edge", /^resource "helm_release"/m);
        const tls = out("edge", /^resource "tls_private_key"/m);
        const entries = [{ address: "kubernetes_namespace_v1.edge", status: "VERIFIED", carrier: "tags" }, ...(helm ? [{ address: "helm_release.web", status: "UNADMITTED_TYPE", reason: HELM_REASON }] : [])];
        return { ...STOCK, estate: "acme-edge", entries, plan: { ...STOCK.plan, creates: tls ? ["tls_private_key.k"] : [], generated: tls ? [{ address: "tls_private_key.k", type: "tls_private_key", importable: false, consumers: [{ address: "kubernetes_secret_v1.tls", action: "update", attributes: ["data"] }] }] : [] } };
      },
    });
    dir = h.dir;
    const kc = join(h.base, "kubeconfig");
    writeFileSync(kc, KUBECONFIG);
    // net publishes the context its readers' providers name: its own variable.
    writeFileSync(join(h.dir, "net", "outputs.tf"), 'variable "kube_context" {\n  type = string\n}\n\noutput "kube_context" {\n  value = var.kube_context\n}\n');
    writeFileSync(join(h.dir, "kube", "main.tf"), `${cloud("kube")}${readNet}\nresource "kubernetes_namespace_v1" "apps" {\n  metadata {\n    name = "apps"\n  }\n}\n`);
    writeFileSync(
      join(h.dir, "edge", "main.tf"),
      `${cloud("edge")}${readNet}\nprovider "helm" {\n  kubernetes = {\n    config_context = data.terraform_remote_state.net.outputs.kube_context\n  }\n}\n\nresource "kubernetes_namespace_v1" "edge" {\n  metadata {\n    name = "edge"\n  }\n}\n\nresource "helm_release" "web" {\n  name  = "web"\n  chart = "web"\n}\n\nresource "tls_private_key" "k" {\n  algorithm = "RSA"\n}\n\nresource "kubernetes_secret_v1" "tls" {\n  data = {\n    key = tls_private_key.k.private_key_pem\n  }\n}\n`,
    );
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id", "kube_context"] };
    h.engine.values = { kube_context: "kind-kind-qfl" };
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin, KUBE_CONFIG_PATH: kc };
    const order: string[] = [];
    const runLine = async (line: string, _cwd: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("live-import") && line.includes("-approve")) {
        order.push(`tag ${root}`);
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
        return 0;
      }
      if (/ apply /.test(line)) {
        order.push(`apply ${root}`);
        for (const n of h.engine.outputs[root] ?? []) h.engine.published.add(n);
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
        return 0;
      }
      return 0;
    };
    const pairsOf = (root: string) => h.calls.filter((c) => c.cwd.endsWith(`/${root}`) && c.args.some((a) => a.startsWith("-pair-out="))).length;
    const t = autoTerm(140, (x) => (/still run terraform/.test(x) ? "1" : /imports no such value/.test(x) ? "2" : undefined));
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "kube_context=kind-kind-qfl"], { env, term: t as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    // The wizard's own edit never turns a folder it could list into one it cannot, and never asks for a code edit of the context.
    expect(all).not.toMatch(/Set config_context to a name or a variable/);
    expect(all).not.toMatch(/folders? waits?\. Fix this/);
    for (const r of ["kube", "edge"]) expect(code(r, "main.tf"), all).toContain("data.terraform_estate_outputs.net.values.kube_context");
    // Every folder stays counted from the first header with a count to the last.
    const totals = [...all.matchAll(/ of (\d+) folders/g)].map((m) => Number(m[1]));
    expect(totals.length).toBeGreaterThan(0);
    expect(new Set(totals)).toEqual(new Set([4]));
    // Each reader was matched after its edit, and only then.
    for (const r of ["kube", "edge"]) expect(pairsOf(r), r).toBeGreaterThanOrEqual(1);
    // edge: the unmarked type's stop and the two-course screen, both before its tag write; the leave-out edits are in its code, and the rest of it is tagged.
    const unmarked = screens.findIndex((x) => /helm_release\.web is of a type the tool cannot mark/.test(x));
    const twoCourses = screens.findIndex((x) => /tls_private_key\.k held a value that only the lost state had/.test(x));
    const tagEdge = screens.findIndex((x) => /edge: ready with 0 to add/.test(x));
    expect(unmarked, all).toBeGreaterThan(-1);
    expect(twoCourses).toBeGreaterThan(unmarked);
    expect(tagEdge).toBeGreaterThan(twoCourses);
    expect(screens[unmarked]!.replace(/\s+/g, " ")).toContain(`The engine says: "${HELM_REASON.replace(/\s+/g, " ")}"`);
    expect(code("edge", "main.tf")).toMatch(/^# *resource "helm_release" "web"/m);
    expect(code("edge", "main.tf")).toMatch(/^# *resource "tls_private_key" "k"/m);
    expect(code("edge", "main.tf")).toMatch(/^# *resource "kubernetes_secret_v1" "tls"/m);
    expect(code("edge", "main.tf")).toMatch(/^resource "kubernetes_namespace_v1" "edge"/m);
    expect(order.indexOf("tag edge")).toBeGreaterThan(order.indexOf("apply net"));
    expect(order).toContain("tag kube");
  });

  it("Done, --status and the report agree on a cluster: every resource the leave-outs took, each with its question's reason and its put-back line, the tag sentence and the plan lines", async () => {
    let dir = "";
    const out = (root: string, re: RegExp) => re.test(readFileSync(join(dir, root, "main.tf"), "utf8"));
    const h = harness({
      k8s: true,
      more: ["kube", "edge"],
      report: {
        edge: () => ({ pairs: [{ address: "kubernetes_namespace_v1.edge", id: "edge" }, { address: "helm_release.web", id: "default/web" }], unpaired: [{ address: "tls_private_key.k", type: "tls_private_key", status: "not_listed", reason: "tls_private_key.k is a value terraform generated; no listing holds it." }] }),
        kube: () => ({ pairs: [{ address: "kubernetes_namespace_v1.apps", id: "apps" }] }),
      },
      dry: (root) => {
        if (root !== "edge") return undefined;
        const helm = out("edge", /^resource "helm_release"/m);
        const tls = out("edge", /^resource "tls_private_key"/m);
        const entries = [{ address: "kubernetes_namespace_v1.edge", status: "VERIFIED", carrier: "tags" }, ...(helm ? [{ address: "helm_release.web", status: "UNADMITTED_TYPE", reason: HELM_REASON }] : [])];
        return { ...STOCK, estate: "acme-edge", entries, plan: { ...STOCK.plan, creates: tls ? ["tls_private_key.k"] : [], generated: tls ? [{ address: "tls_private_key.k", type: "tls_private_key", importable: false, consumers: [{ address: "kubernetes_secret_v1.tls", action: "update", attributes: ["data"] }] }] : [] } };
      },
    });
    dir = h.dir;
    const kc = join(h.base, "kubeconfig");
    writeFileSync(kc, KUBECONFIG);
    writeFileSync(join(h.dir, "net", "outputs.tf"), 'variable "kube_context" {\n  type = string\n}\n\noutput "kube_context" {\n  value = var.kube_context\n}\n');
    writeFileSync(join(h.dir, "kube", "main.tf"), `${cloud("kube")}${readNet}\nresource "kubernetes_namespace_v1" "apps" {\n  metadata {\n    name = "apps"\n  }\n}\n\noutput "apps_namespace" {\n  value = "apps"\n}\n`);
    writeFileSync(join(h.dir, "edge", "main.tf"), `${cloud("edge")}${readNet}\nprovider "helm" {\n  kubernetes = {\n    config_context = data.terraform_remote_state.net.outputs.kube_context\n  }\n}\n\nresource "kubernetes_namespace_v1" "edge" {\n  metadata {\n    name = "edge"\n  }\n}\n\nresource "helm_release" "web" {\n  name  = "web"\n  chart = "web"\n}\n\nresource "tls_private_key" "k" {\n  algorithm = "RSA"\n}\n\nresource "kubernetes_secret_v1" "tls" {\n  data = {\n    key = tls_private_key.k.private_key_pem\n  }\n}\n`);
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id", "kube_context"], kube: ["apps_namespace"] };
    h.engine.values = { kube_context: "kind-kind-qfl" };
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin, KUBE_CONFIG_PATH: kc };
    const runLine = async (line: string, _cwd: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
      if (line.includes("live-import") && line.includes("-approve")) {
        h.engine.stamped.add(root);
        on("1 resource(s) stamped, 0 refused");
      } else if (/ apply /.test(line)) {
        for (const n of h.engine.outputs[root] ?? []) h.engine.published.add(n);
        on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
      }
      return 0;
    };
    const t = autoTerm(140, (x) => (/still run terraform/.test(x) ? "1" : /imports no such value/.test(x) ? "2" : undefined));
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "kube_context=kind-kind-qfl"], { env, term: t as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    const done = screens.filter((x) => /● Done/.test(x) && /Recovered/.test(x)).at(-1) ?? "";
    expect(done, all).toBeTruthy();
    const flat = done.replace(/\s+/g, " ");
    // The edge folder's three leave-outs: the helm release, the key and the Secret that reads it.
    for (const a of ["helm_release.web", "tls_private_key.k", "kubernetes_secret_v1.tls"]) {
      expect(flat, done).toContain(`edge ${a} (set aside in edge/main.tf)`);
      expect(flat).toMatch(new RegExp(`edge ${a.replace(/\./g, "\\.")}: \\S`));
      expect(flat).toContain(`--answer put-back.edge.${a}=write`);
    }
    expect(flat).toContain("edge helm_release.web: helm_release.web is of a type the tool cannot mark.");
    // The tag sentence and each folder's plan line, the engine's own.
    expect(flat).toMatch(/The engine tagged \d+ resources? in 4 folders, with \d+ records? in the records bucket\. The release dry run reads the tags on \d+ of them\./);
    expect(flat).toMatch(/To plan each one yourself, run its line from the repository root\. The plan says No changes: (cd \w+ && \S+ init -input=false && \S+ plan -input=false\S* ?)+/);
    expect(flat).toContain(`The line runs the engine behold ran, by its path: ${bin}.`);
    // The value behold was given goes on net's line, the folder that declares it.
    expect(flat).toContain("cd net && ");
    expect(flat).toMatch(/cd net && \S+ init -input=false && \S+ plan -input=false -var kube_context=kind-kind-qfl/);
    // --status says the same.
    const st = await h.run(["--status"], { env });
    for (const a of ["helm_release.web", "tls_private_key.k", "kubernetes_secret_v1.tls"]) expect(st.out.replace(/\s+/g, " ")).toContain(`edge ${a} (set aside in edge/main.tf)`);
    // The report: each set-aside's reason as its question said it, never that its provider is outside the guide; the cluster's own words.
    const io = h.io({ env });
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: await get("/api/graphdb/index-diff"), run: await get("/api/cold-start/facts"), ending: "stateless" }, "2026-01-02T00:00:00Z");
    const page = html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
    expect(page).not.toContain("outside this guide");
    expect(page).toContain("helm_release.web is of a type the tool cannot mark.");
    // Every folder that published is listed, the one no other folder reads too.
    expect(page).toMatch(/Outputs published: 3 .* kube apps_namespace/);
    expect(page).toMatch(/Outputs published: 3 .* net kube_context ?, vpc_id/);
    // Each printed plan line runs as printed from the repository root in a fresh shell: the engine double wants its lock file (made by init) and a value for every variable with no default, and asks for nothing.
    // Read from --status, whose plain lines are not wrapped to a screen.
    const planLines = st.out.split("\n").map((l) => l.trim()).filter((l) => /^cd \w+ && .* plan -input=false/.test(l));
    expect(planLines.length, st.out).toBe(4);
    writeFileSync(bin, ENGINE_PLAN_DOUBLE);
    chmodSync(bin, 0o755);
    const shellEnv = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: h.base };
    for (const l of planLines) {
      const res = spawnSync("bash", ["-c", l], { cwd: h.dir, env: shellEnv, encoding: "utf8" });
      expect(res.status, `${l}\n${res.stdout}${res.stderr}`).toBe(0);
      expect(res.stdout).toContain("No changes.");
    }
  });
});

describe("behold cold-start: moving to a new backend, every folder counted to the end, in the wizard", () => {
  const ARGS = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1"];
  const env = (h: { base: string }, more: Record<string, string> = {}) => {
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    return { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin, ...more };
  };
  // The tagging write stamps its folder; an apply publishes the outputs of the folder, or of the deployment, it ran in.
  const lines = (h: ReturnType<typeof harness>, order: string[]) => async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
    const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
    // A folder deployed once keeps its engine home under "_".
    const dep = (/units\/\w+\/(\w+)\/engine-home/.exec(line)?.[1] ?? "").replace(/^_$/, "");
    if (line.includes("-approve")) {
      h.engine.stamped.add(root);
      order.push(`tag ${root}${dep ? ` ${dep}` : ""}`);
      on("1 resource(s) stamped, 0 refused");
    } else if (/ apply /.test(line)) {
      order.push(`apply ${root}${dep ? ` ${dep}` : ""}`);
      for (const n of h.engine.outputs[root] ?? []) h.engine.published.add(dep ? `${n}@${dep}` : n);
      on("Apply complete! Resources: 0 added, 0 changed, 0 destroyed.");
    }
    return 0;
  };

  it("publishes each deployment's outputs-only plan, read by no other folder, at a typed yes as an apply that changes nothing in the account, and only then is it done", async () => {
    const h = harness({ deploy: true });
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id"], app: ["namespace"] };
    const order: string[] = [];
    const t = autoTerm(80, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: lines(h, order), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    for (const d of ["prod", "stage"]) {
      const at = screens.findIndex((x) => new RegExp(`app \\(${d}\\) is tagged\\. Its plan changes outputs only: namespace\\.`).test(x));
      expect(at, `${d}\n${all}`).toBeGreaterThan(-1);
      expect(screens[at]).toMatch(/Nothing in your account changes/);
      expect(order).toContain(`apply app ${d}`);
      expect(order.indexOf(`apply app ${d}`)).toBeGreaterThan(order.indexOf(`tag app ${d}`));
    }
    expect(order).toContain("apply net");
    // Done comes once every plan is empty.
    const done = screens.findIndex((x) => /● Done/.test(x) && /Each\s+folder.s\s+plan\s+adds\s+and\s+destroys\s+nothing/.test(x));
    expect(done, all).toBeGreaterThan(-1);
  });

  // A dry run with every resource left out: nothing to tag, nothing to record, nothing refused or created.
  const NOTHING = { live_import_ids: "v1", estate: "acme-net", approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 0, refused: 0, missing: 0, would_write: 0, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, entries: [], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null };

  it("a folder with nothing to tag has no tag write: it publishes the outputs another folder reads at a typed yes, and the folder that reads them goes on", async () => {
    const h = harness({ reads: true, dry: (root) => (root === "net" ? NOTHING : undefined) });
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id"] };
    const order: string[] = [];
    const t = autoTerm(80, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: lines(h, order), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const all = t.screens().join("\n=====\n");
    expect(all).not.toContain("when the apply has finished");
    expect(all).not.toMatch(/net: ready with 0 to add and 0 to destroy: 0 to tag/);
    expect(order, all).not.toContain("tag net");
    expect(order, all).toContain("apply net");
    expect(order, all).toContain("tag app");
    expect(order.indexOf("tag app")).toBeGreaterThan(order.indexOf("apply net"));
  });

  it("a folder with nothing to tag that no folder reads is done at once, and Done says 0 recovered with what was left out", async () => {
    const h = harness({ dry: (root) => (root === "net" ? NOTHING : undefined) });
    h.engine.bucketOk = true;
    const order: string[] = [];
    const t = autoTerm(80, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: lines(h, order), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const all = t.screens().join("\n=====\n");
    expect(all).not.toContain("when the apply has finished");
    expect(order, all).not.toContain("tag net");
    expect(order, all).not.toContain("apply net");
    // Every deployment has its line; a left-out count is said when there is one.
    expect(all.replace(/\s+/g, " ")).toContain("net: 0 recovered.");
  });

  /** The engine's apply of a deployment's saved plan, as the engine does it under live markers: a fresh plan with the variables a plain apply collects, refused when it differs from the approved one. */
  const replanning = (h: ReturnType<typeof harness>, order: string[], seen: { line: string; env: NodeJS.ProcessEnv }[], refuse: (dep: string) => boolean = () => false) => {
    const base = lines(h, order);
    return async (line: string, c: string, e: NodeJS.ProcessEnv, on: (l: string) => void) => {
      seen.push({ line, env: { ...e } });
      const dep = /units\/app\/(prod|stage)\/engine-home/.exec(line)?.[1];
      if (dep && / apply -input=false /.test(line)) {
        // TF_VAR_env from the environment would win over the plan; without the variables file the replan has no env at all.
        const env = e.TF_VAR_env ?? (line.includes(`-var-file=${dep}.tfvars`) ? dep : undefined);
        if (!env) {
          on("Error: No value for required variable");
          return 1;
        }
        if (env !== dep || refuse(dep)) {
          for (const l of ["Error: The approved plan no longer matches the live system", "Nothing was applied."]) on(l);
          return 3;
        }
      }
      return base(line, c, e, on);
    };
  };

  it("runs each deployment's line with its own values: no variables-file value and no other folder's answer in any of stage's runs, and both publish", async () => {
    const h = harness({ deploy: true, needs: { net: [{ name: "zone_label" }] } });
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id"], app: ["namespace"] };
    const order: string[] = [];
    const seen: { line: string; env: NodeJS.ProcessEnv }[] = [];
    // zone_label is net's question alone; env is given estate-wide with --var, and each deployment's variables file gives its own.
    const t = autoTerm(90, (x) => (/still run terraform/.test(x) ? "1" : undefined));
    await h.run([...ARGS, "--var", "env=prod"], { env: env(h), term: t as never, runLine: replanning(h, order, seen), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const all = t.screens().join("\n=====\n");
    expect(order, all).toContain("apply app prod");
    expect(order, all).toContain("apply app stage");
    expect(all).not.toContain("no longer matches");
    // The engine runs behold started for stage, and the lines the wizard ran for it.
    const stageRuns = h.runEnvs.filter((x) => String(x.env.CHOUDOUFU_DATA_HOME ?? "").includes("/units/app/stage/") || x.args.includes("-var-file=stage.tfvars"));
    expect(stageRuns.length).toBeGreaterThan(2);
    for (const x of [...stageRuns.map((r) => r.env), ...seen.filter((x) => x.line.includes("/units/app/stage/")).map((x) => x.env)]) {
      expect(x.TF_VAR_env, JSON.stringify(Object.keys(x))).toBeUndefined();
      expect(x.TF_VAR_zone_label).toBeUndefined();
    }
    // net took its own answer.
    expect(h.runEnvs.some((x) => x.cwd.endsWith("/net") && x.env.TF_VAR_zone_label !== undefined)).toBe(true);
    // Each saved plan runs with its own variables file: the engine plans again before it writes.
    for (const d of ["prod", "stage"]) expect(seen.find((x) => x.line.includes(`/units/app/${d}/`) && / apply /.test(x.line))!.line).toMatch(new RegExp(` apply -input=false -var-file=${d}\\.tfvars \\S+plan\\.tfplan$`));
    // --status --json prints the same course for stage: its own variables file, and no TF_VAR_env to set.
    const st = await h.run(["--status", "--json"], { env: env(h) });
    expect(st.out).not.toMatch(/TF_VAR_env/);
  });

  it("a deployment set aside at its stopped apply stays aside: the walk reaches a later folder and its unmarked-type stop, Done names it, and a restart keeps it aside", async () => {
    let repo = "";
    const helmIn = () => /^resource "aws_cloudformation_stack"/m.test(readFileSync(join(repo, "edge", "main.tf"), "utf8"));
    const STOCK = { live_import_ids: "v1", approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 1, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null };
    // edge holds a resource of a type the tool cannot mark, until it is left out.
    const h = harness({ deploy: true, more: ["edge"], dry: (root) => (root !== "edge" ? undefined : { ...STOCK, estate: "acme-edge", entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }, ...(helmIn() ? [{ address: "aws_cloudformation_stack.web", status: "UNADMITTED_TYPE", reason: "There is no identity knowledge for this type." }] : [])] }) });
    repo = h.dir;
    writeFileSync(join(h.dir, "edge", "main.tf"), `${readFileSync(join(h.dir, "edge", "main.tf"), "utf8")}\nresource "aws_cloudformation_stack" "web" {\n  name = "web"\n}\n`);
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id"], app: ["namespace"] };
    const order: string[] = [];
    const seen: { line: string; env: NodeJS.ProcessEnv }[] = [];
    const run = (t: ReturnType<typeof autoTerm>) => h.run(ARGS, { env: env(h), term: t as never, runLine: replanning(h, order, seen, (d) => d === "stage"), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    // stage's apply is refused; at its stop, Enter takes the marked course and sets it aside.
    const t = autoTerm(90, (x) => (/still run terraform/.test(x) ? "1" : /app \(stage\): the apply stopped/.test(x) ? "enter" : undefined));
    await run(t);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    const stop = screens.findIndex((x) => /app \(stage\): the apply stopped with exit 3/.test(x));
    expect(stop, all).toBeGreaterThan(-1);
    expect(screens[stop]).toContain("set app (stage) aside (recommended)");
    // Never shown again in this run, whatever the other folders answered.
    expect(screens.slice(stop + 1).some((x) => /app \(stage\): the apply stopped|app \(stage\) is tagged/.test(x)), all).toBe(false);
    // The later folder is reached: its unmarked type's stop comes after the set-aside, and it is tagged.
    const unmarked = screens.findIndex((x) => /aws_cloudformation_stack\.web is of a type the tool cannot mark/.test(x));
    expect(unmarked, all).toBeGreaterThan(stop);
    expect(order, all).toContain("tag edge");
    const end = screens.findIndex((x) => /app \(stage\) is set aside, and the rest of the estate has nothing more to do/.test(x));
    expect(end, all).toBeGreaterThan(stop);
    expect(screens.slice(end).some((x) => /Set aside by you, 1 waits: app \(stage\)/.test(x)), all).toBe(true);
    // A restart keeps it aside: it opens on nothing of stage's.
    const again = autoTerm(20);
    await run(again);
    const next = again.screens().join("\n=====\n");
    expect(next).not.toMatch(/app \(stage\): the apply stopped|app \(stage\) is tagged/);
    expect(next).toContain("Set aside by you, 1 waits: app (stage)");
    const st = JSON.parse((await h.run(["--status", "--json"], { env: env(h) })).out);
    expect(st.folders.find((f: { unit: string }) => f.unit === "app#stage").state).toMatch(/^set aside by you/);
  });

  it("s and Enter at a deployment's typed-yes prompt sets it aside, and the walk goes on to the later folder", async () => {
    const h = harness({ deploy: true, more: ["edge"] });
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id"], app: ["namespace"] };
    const order: string[] = [];
    const seen: { line: string; env: NodeJS.ProcessEnv }[] = [];
    const t = autoTerm(90, (x) => (/still run terraform/.test(x) ? "1" : /app \(stage\) is tagged\. Its plan changes outputs only/.test(x) && /Type yes to run the apply/.test(x) ? "s" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: replanning(h, order, seen), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    const at = screens.findIndex((x) => /app \(stage\) is tagged\. Its plan changes outputs only/.test(x));
    expect(at, all).toBeGreaterThan(-1);
    expect(screens[at]).toContain("s sets this folder aside.");
    expect(all).toContain("app (stage) is set aside. behold goes on with the other folders.");
    expect(order).not.toContain("apply app stage");
    expect(order, all).toContain("tag edge");
  });

  it("every write screen, the tag write and the publish, offers the set-aside; running the line yourself is a key beside yes, never a course of its own", async () => {
    const h = harness({ deploy: true, more: ["edge"] });
    h.engine.bucketOk = true;
    h.engine.outputs = { net: ["vpc_id"], app: ["namespace"] };
    const order: string[] = [];
    const seen: { line: string; env: NodeJS.ProcessEnv }[] = [];
    let shown = false;
    // At the first tag write, l shows the line once; every other typed-yes prompt takes yes.
    const t = autoTerm(120, (x) => (/still run terraform/.test(x) ? "1" : /This writes ownership tags/.test(x) && !shown ? ((shown = true), "l") : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: replanning(h, order, seen), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    const tags = screens.filter((x) => /This writes ownership tags/.test(x));
    const publish = screens.filter((x) => /Its plan changes outputs only/.test(x) && /Type yes to run the apply/.test(x));
    expect(tags.length, all).toBeGreaterThan(1);
    expect(publish.length, all).toBeGreaterThan(0);
    expect(tags.some((x) => x.replace(/\s+/g, " ").includes("s sets this folder aside."))).toBe(true);
    expect(publish.some((x) => x.replace(/\s+/g, " ").includes("s sets this folder aside."))).toBe(true);
    expect(all).not.toContain("Or run the line in another terminal");
    // The line, shown on l: done is a key beside yes, copy and the set-aside.
    const withLine = tags.find((x) => /live-import .*-approve/.test(x)) ?? "";
    expect(withLine, all).toContain("done after you run the line yourself.");
    expect(withLine).toContain("Type yes to run the apply.");
    expect(order, all).toContain("tag edge");
  });

  it("takes a resource left out at Match out of the folder's plan in one edit, readers first, shown before it is written, before the folder's dry run", async () => {
    const h = harness({ report: { app: () => ({ unmatched: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", reason: "No listed aws_sqs_queue has the name q.", candidates: [] }] }) } });
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "q" {\n  name = "q"\n}\n\nresource "aws_sqs_queue_policy" "p" {\n  queue_url = aws_sqs_queue.q.id\n}\n');
    h.engine.bucketOk = true;
    const e = env(h);
    const answers = ["--answer", "estate-file.app=write", "--answer", "estate-file.net=write", "--answer", "old-backend=off", "--answer", "match.app.aws_sqs_queue.q=out"];
    const dryOfApp = () => h.calls.filter((c) => c.cwd.endsWith("/app") && c.args.join(" ").includes("-no-color -ids=")).length;
    let r = await h.run([...ARGS, ...answers], { env: e });
    for (let i = 0; i < 6 && !r.out.includes("left-out.app"); i++) {
      if (r.code === EXIT.apply) {
        const m = /cd (\w+) && \S+ \S+ live-import /.exec(r.out);
        if (m) h.engine.stamped.add(m[1]!);
      }
      r = await h.run(answers, { env: e });
    }
    expect(r.out).toContain("app left aws_sqs_queue.q out at Match. This edit comments the blocks below out, so the plan does not make it.");
    expect(r.out).toContain("aws_sqs_queue_policy.p reads it, so it leaves with it.");
    expect(r.out).toContain("--answer left-out.app=write");
    // Shown, not written: the code is as it was, and app was not dry run with the block in.
    expect(readFileSync(join(h.dir, "app", "queue.tf"), "utf8")).toMatch(/^resource "aws_sqs_queue" "q"/m);
    expect(dryOfApp()).toBe(0);
    r = await h.run([...answers, "--answer", "left-out.app=write"], { env: e });
    const code = readFileSync(join(h.dir, "app", "queue.tf"), "utf8");
    expect(code).not.toMatch(/^resource "aws_sqs_queue" "q"/m);
    expect(code).not.toMatch(/^resource "aws_sqs_queue_policy" "p"/m);
    expect(r.out).not.toContain("left-out.app");
  });

  it("counts a folder behold cannot connect yet as waiting on every screen, never reaches Done while it waits, and names it on Done once the person sets it aside", async () => {
    const h = harness({ more: ["kube"] });
    h.engine.bucketOk = true;
    h.engine.outputs = {};
    // kube's provider connects with host and credentials in its code: behold cannot list it, so it waits.
    writeFileSync(join(h.dir, "kube", "main.tf"), 'terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "kube"\n    }\n  }\n}\nprovider "kubernetes" {\n  host  = "https://127.0.0.1:6443"\n  token = "t"\n}\nresource "kubernetes_namespace_v1" "apps" {}\n');
    const order: string[] = [];
    const t = autoTerm(80, (x) => (/still run terraform/.test(x) ? "1" : /kube waits, and the rest of the estate is done/.test(x) ? "2" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: lines(h, order), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    const totals = [...all.matchAll(/ of (\d+) folders/g)].map((m) => Number(m[1]));
    expect(totals.length).toBeGreaterThan(0);
    expect(new Set(totals), all).toEqual(new Set([3]));
    const wait = screens.findIndex((x) => /kube waits, and the rest of the estate is done/.test(x));
    expect(wait, all).toBeGreaterThan(-1);
    expect(screens[wait]).toMatch(/connects with host and credentials in its code/);
    expect(screens[wait]).toContain("set it aside");
    // No screen before the person set it aside shows Done reached.
    for (const x of screens.slice(0, wait + 1)) expect(x).not.toMatch(/● Done/);
    const done = screens.slice(wait + 1).find((x) => /Set aside by you, 1 folder waits: kube/.test(x));
    expect(done, screens.slice(wait).join("\n=====\n")).toBeDefined();
    expect(done).toMatch(/● Done/);
  });
});

describe("behold cold-start: moving to a new backend, values and types the tool cannot carry, in the wizard", () => {
  // net's match report: the VPC paired, the key a value terraform generated, as the engine says.
  const GEN_REPORT = { net: () => ({ pairs: [{ address: "aws_vpc.main", id: "vpc-1" }], unpaired: [{ address: "tls_private_key.k", type: "tls_private_key", status: "not_listed", reason: "tls_private_key.k is a value terraform generated; no listing holds it." }] }) };
  const STOCK = { live_import_ids: "v1", estate: "acme-net", approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 1, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null };
  const ARGS = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "token=s3cret"];
  const env = (h: { base: string }) => {
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    return { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
  };
  const noOldBackend = (x: string) => (/still run terraform/.test(x) ? "1" : undefined);
  // The tagging write stamps the folder it ran in.
  const stamping = (h: { engine: { stamped: Set<string> } }, before?: (root: string) => void) => async (line: string, _c: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
    const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
    if (line.includes("-approve")) {
      before?.(root);
      h.engine.stamped.add(root);
      on("1 resource(s) stamped, 0 refused");
    }
    return 0;
  };

  it("offers a generated value whose provider imports none exactly two courses, never an import id, and leaving it out comments out it and its reader only", async () => {
    let dir = "";
    const commented = () => /^#.*tls_private_key/m.test(readFileSync(join(dir, "net", "tls.tf"), "utf8"));
    const h = harness({
      report: GEN_REPORT as never,
      dry: (root) =>
        root !== "net" || commented()
          ? undefined
          : { ...STOCK, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }], plan: { ...STOCK.plan, creates: ["tls_private_key.k"], generated: [{ address: "tls_private_key.k", type: "tls_private_key", importable: false, consumers: [{ address: "aws_secretsmanager_secret_version.s", action: "update", attributes: ["secret_string"] }] }] } },
    });
    dir = h.dir;
    h.engine.bucketOk = true;
    writeFileSync(join(h.dir, "net", "tls.tf"), 'resource "tls_private_key" "k" {\n  algorithm = "RSA"\n}\n\nresource "aws_secretsmanager_secret_version" "s" {\n  secret_id     = "example"\n  secret_string = tls_private_key.k.private_key_pem\n}\n');
    const t = autoTerm(40, (x) => noOldBackend(x) ?? (/imports no such value/.test(x) ? "2" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: stamping(h), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const two = screens.find((x) => /imports no such value/.test(x)) ?? "";
    expect(two, screens.join("\n=====\n")).toContain("take a new value and rewrite aws_secretsmanager_secret_version.s");
    expect(two).toContain("leave it and its readers out for now");
    expect(two).toMatch(/Its apply runs on a typed\s+yes\./);
    expect(two).not.toMatch(/import id|type the old value|\(recommended\)|›/);
    expect(two).toContain("aws_secretsmanager_secret_version.s reads it.");
    // Leaving it out commented out the value and its reader; the folder's VPC stays in and is tagged.
    const tf = readFileSync(join(h.dir, "net", "tls.tf"), "utf8");
    expect(tf).toMatch(/^# *resource "tls_private_key" "k"/m);
    expect(tf).toMatch(/^# *resource "aws_secretsmanager_secret_version" "s"/m);
    expect(readFileSync(join(h.dir, "net", "main.tf"), "utf8")).toMatch(/^resource "aws_vpc" "main"/m);
    expect(screens.some((x) => /net: ready with 0 to add/.test(x))).toBe(true);
  });

  it("takes a new value as a write the person approves with a typed yes, never as a quiet plan", async () => {
    const h = harness({
      report: GEN_REPORT as never,
      dry: (root) => (root !== "net" ? undefined : { ...STOCK, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }], plan: { ...STOCK.plan, creates: ["tls_private_key.k"], generated: [{ address: "tls_private_key.k", type: "tls_private_key", importable: false, consumers: [{ address: "aws_secretsmanager_secret_version.s", action: "update", attributes: ["secret_string"] }] }] } }),
    });
    h.engine.bucketOk = true;
    writeFileSync(join(h.dir, "net", "tls.tf"), 'resource "tls_private_key" "k" {\n  algorithm = "RSA"\n}\n\nresource "aws_secretsmanager_secret_version" "s" {\n  secret_id     = "example"\n  secret_string = tls_private_key.k.private_key_pem\n}\n');
    // The screen marks neither course: Enter picks nothing, the digit picks the new value.
    h.engine.planIn = "net";
    h.engine.plan = "tls";
    // The secret the new key is written to is its own question: the person overwrites it.
    const t = autoTerm(30, (x) => noOldBackend(x) ?? (/imports no such value/.test(x) ? "1" : /2 {2}Overwrite it/.test(x) ? "2" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: stamping(h), openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const two = screens.findIndex((x) => /imports no such value/.test(x));
    expect(two, screens.join("\n=====\n")).toBeGreaterThan(-1);
    // The folder went on to its tag write.
    expect(screens.slice(two + 1).some((x) => /net: ready with 0 to add/.test(x)), screens.slice(two).join("\n=====\n")).toBe(true);
    // net's own plan makes the new key and rewrites the secret that reads it: shown as writes, applied only on a typed yes.
    const apply = screens.findIndex((x, i) => i > two && /tls_private_key\.k/.test(x) && /Type yes/.test(x));
    expect(apply, screens.slice(two).join("\n=====\n")).toBeGreaterThan(two);
    expect(screens[apply]).toContain("aws_secretsmanager_secret_version.s");
    expect(screens[apply]).not.toMatch(/Nothing in your account changes|quiet/i);
  });

  it("stops a folder holding a type the tool cannot mark with the engine's reason and both courses, and leaving it out lets the rest of the folder go on", async () => {
    let dir = "";
    const commented = () => /^#.*helm_release/m.test(readFileSync(join(dir, "net", "helm.tf"), "utf8"));
    const reason = 'There is no identity knowledge for resource type "helm_release", so this run cannot read or verify it.';
    const h = harness({
      dry: (root) => (root !== "net" || commented() ? undefined : { ...STOCK, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }, { address: "helm_release.web", status: "UNADMITTED_TYPE", reason }] }),
    });
    dir = h.dir;
    h.engine.bucketOk = true;
    writeFileSync(join(h.dir, "net", "helm.tf"), 'resource "helm_release" "web" {\n  name  = "web"\n  chart = "web"\n}\n');
    const tags: string[] = [];
    const runLine = stamping(h, (root) => void (root === "net" && tags.push(commented() ? "after" : "before")));
    // At Match the listing has no helm objects: the person types its import id, so the engine's dry run reads it.
    let typed = false;
    const t = autoTerm(30, (x) => noOldBackend(x) ?? (/helm_release\.web is of provider helm/.test(x) && !typed ? ((typed = x.includes("› 2")), x.includes("› 2") ? "enter" : "down") : /import id for helm_release/i.test(x) ? "default/web" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const stop = screens.find((x) => /helm_release\.web is of a type the tool cannot mark/.test(x)) ?? "";
    expect(stop.replace(/\s+/g, " "), screens.join("\n=====\n")).toContain(`The engine says: "${reason.replace(/\s+/g, " ")}"`);
    expect(stop).toContain("a folder of its own beside this one");
    expect(stop).toContain("rendered as manifests");
    expect(stop).toContain("Leave it out for now");
    expect(stop).toContain("[s] skip");
    expect(commented()).toBe(true);
    // The tag write came only after the block was left out.
    expect(tags).not.toContain("before");
  });

  it("leaves an unmarked type out for now while its readers stay: each reference to an argument its block sets becomes that expression, a reader of a computed value leaves with it and is listed, all in one diff before the yes", async () => {
    let dir = "";
    const file = (f: string) => readFileSync(join(dir, "net", f), "utf8");
    const commented = () => /^#.*helm_release/m.test(file("helm.tf"));
    const reason = 'There is no identity knowledge for resource type "helm_release", so this run cannot read or verify it.';
    const h = harness({
      dry: (root) => (root !== "net" || commented() ? undefined : { ...STOCK, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }, { address: "helm_release.web", status: "UNADMITTED_TYPE", reason }] }),
    });
    dir = h.dir;
    h.engine.bucketOk = true;
    // The walk's edge folder: a release whose namespace an output and a resource read, and a resource that reads a value only the release's run gives.
    writeFileSync(join(h.dir, "net", "helm.tf"), 'locals {\n  ns = "ingress-nginx"\n}\n\nresource "helm_release" "web" {\n  name      = "web"\n  namespace = local.ns\n  chart     = "web"\n  metadata {\n    name = "web"\n  }\n}\n\nresource "aws_ssm_parameter" "ns" {\n  name  = "ns"\n  value = helm_release.web.namespace\n}\n\nresource "aws_ssm_parameter" "rev" {\n  name  = "rev-${helm_release.web.name}"\n  value = helm_release.web.status\n}\n');
    writeFileSync(join(h.dir, "net", "helm_outputs.tf"), 'output "namespace" {\n  value = helm_release.web.namespace\n}\n\noutput "release" {\n  value = "${helm_release.web.name}-x"\n}\n\noutput "rev_name" {\n  value = aws_ssm_parameter.rev.name\n}\n');
    const tags: string[] = [];
    const runLine = stamping(h, (root) => void (root === "net" && tags.push(commented() ? "after" : "before")));
    let typed = false;
    const t = autoTerm(30, (x) => noOldBackend(x) ?? (/helm_release\.web is of provider helm/.test(x) && !typed ? ((typed = x.includes("› 2")), x.includes("› 2") ? "enter" : "down") : /import id for helm_release/i.test(x) ? "default/web" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    const stop = screens.find((x) => /helm_release\.web is of a type the tool cannot mark/.test(x)) ?? "";
    const flat = stop.replace(/\s+/g, " ");
    expect(stop, screens.join("\n=====\n")).toMatch(/› 1 +leave it out for now with its readers \(recommended\)/);
    // Each kept reference with its file and line, and the expression put in its place.
    expect(flat).toContain("net/helm.tf:16 (aws_ssm_parameter.ns): helm_release.web.namespace becomes local.ns");
    expect(flat).toContain("net/helm_outputs.tf:2: helm_release.web.namespace becomes local.ns");
    expect(flat).toContain('net/helm_outputs.tf:6: helm_release.web.name becomes "web"');
    // A reader of a value only the live release gives leaves with it, named with its pair status, and its own output keeps its name.
    expect(flat).toContain("1 block reads it and leaves with it: aws_ssm_parameter.rev (not paired).");
    expect(flat).toContain('net/helm_outputs.tf:10: aws_ssm_parameter.rev.name becomes ("rev-${"web"}")');
    // The written code: the blocks commented out, every reader that stays reads its own copy of the value.
    expect(commented()).toBe(true);
    expect(file("helm.tf")).toMatch(/^# *resource "aws_ssm_parameter" "rev"/m);
    expect(file("helm.tf")).toMatch(/^resource "aws_ssm_parameter" "ns" \{\n  name  = "ns"\n  value = local\.ns\n/m);
    expect(file("helm_outputs.tf")).toBe('output "namespace" {\n  value = local.ns\n}\n\noutput "release" {\n  value = "${"web"}-x"\n}\n\noutput "rev_name" {\n  value = ("rev-${"web"}")\n}\n');
    expect(tags).not.toContain("before");
    expect(tags).toContain("after");
  });

  it("answers the engine's '-estate needs a live block' with the estate-file step", async () => {
    const h = harness({});
    h.engine.bucketOk = true;
    h.engine.planIn = "net";
    const file = join(h.dir, "net", "estate.chdf.hcl");
    // net's plan refuses while its estate file is missing, as the engine does.
    Object.defineProperty(h.engine, "planError", { get: () => (existsSync(file) ? "" : "Error: -estate needs a live block\n\nThe configuration has no live block.\n") });
    let gone = false;
    const t = autoTerm(40, noOldBackend);
    // The file goes missing after the tag write, before net is planned.
    const tag = stamping(h, (root) => {
      if (root === "net" && !gone) {
        gone = true;
        unlinkSync(file);
      }
    });
    await h.run(ARGS, { env: env(h), term: t as never, runLine: tag, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t.screens();
    expect(gone).toBe(true);
    const refused = screens.findIndex((x) => /-estate needs a live block/.test(x));
    const offered = screens.findIndex((x, i) => i > 0 && /behold writes this file as net\/estate\.chdf\.hcl/.test(x) && screens.slice(0, i).some((y) => /net  Write the tags/.test(y)));
    expect(offered, screens.join("\n=====\n")).toBeGreaterThan(-1);
    // No screen ends on the engine's line alone.
    expect(refused === -1 || /estate\.chdf\.hcl/.test(screens[refused]!)).toBe(true);
    expect(existsSync(file)).toBe(true);
  });
});

describe("behold cold-start: moving to a new backend, the marked choice and leaving out, in the wizard", () => {
  const ARGS = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "token=s3cret"];
  const q = (n: string) => ({ node: `aws/${ACCT}/us-east-1/listed/${n}`, id: n, native_id: n, name: n, listed_type: "AWS::SQS::Queue", tags: {}, line: JSON.stringify({ address: "aws_sqs_queue.callbacks", id: n, from: "hand" }) });
  const env = (h: { base: string }) => {
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    return { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
  };
  const pickNoOld = (x: string) => (/still run terraform/.test(x) ? "1" : undefined);

  it("marks a candidate only when the engine gave it as the one candidate with its reason; otherwise Leave it out is marked", async () => {
    for (const [reason, cands, marked] of [
      ["", [q("qfl-prod-callbacks-x")], /› 1 {2}Leave it out/],
      ["3 listed objects match tags, and one to one or nothing gives no pair.", [q("qfl-prod-callbacks-x"), q("qfl-other-a"), q("qfl-other-b")], /› 1 {2}Leave it out/],
      ["one listed object matches its name.", [q("qfl-prod-callbacks-x")], /› 1 {2}qfl-prod-callbacks-x/],
    ] as const) {
      const h = harness({ report: { app: () => ({ ambiguous: [{ address: "aws_sqs_queue.callbacks", ...(reason ? { reason } : {}), candidates: cands }] }) } });
      h.engine.bucketOk = true;
      const t = autoTerm(6, pickNoOld);
      await h.run(ARGS, { env: env(h), term: t as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
      const screen = t.screens().find((x) => /aws_sqs_queue\.callbacks/.test(x) && /›/.test(x)) ?? "";
      expect(screen, `${reason || "no reason"}\n${t.screens().join("\n=====\n")}`).toMatch(marked);
    }
  });

  it("leaving one resource out leaves the folder's other resources in: a match that opens later is asked", async () => {
    let second = false;
    const h = harness({
      report: {
        app: () =>
          second
            ? { unmatched: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", reason: "Its import id does not render from configuration.", candidates: [] }, { address: "aws_sqs_queue.later", type: "aws_sqs_queue", reason: "Its import id does not render from configuration.", candidates: [] }], unclaimed: [{ node: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/later-x`, type: "aws_sqs_queue", id: "later-x", name: "later-x", tags: {} }] }
            : { unmatched: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", reason: "Its import id does not render from configuration.", candidates: [] }], unclaimed: [{ node: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/unrelated`, type: "aws_sqs_queue", id: "unrelated", name: "unrelated", tags: {} }] },
      },
    });
    h.engine.bucketOk = true;
    writeFileSync(join(h.dir, "app", "queue.tf"), 'resource "aws_sqs_queue" "q" {\n  name = "q-app"\n}\n');
    // First walk: aws_sqs_queue.q is left out, then the person stops.
    let answered = false;
    const t1 = autoTerm(10, (x) => pickNoOld(x) ?? (answered ? "q" : /aws_sqs_queue\.q matches nothing/.test(x) ? ((answered = true), "enter") : undefined));
    await h.run(ARGS, { env: env(h), term: t1 as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    expect(answered, t1.screens().join("\n=====\n")).toBe(true);
    // The folder's code grows a queue, and the folder is matched again (its pairs file is gone, so behold matches it anew): the new queue's match opens.
    second = true;
    writeFileSync(join(h.dir, "app", "later.tf"), 'resource "aws_sqs_queue" "later" {\n  name = "later"\n}\n');
    if (existsSync(join(h.dir, "app", "pairs.jsonl"))) unlinkSync(join(h.dir, "app", "pairs.jsonl"));
    const t2 = autoTerm(10, (x) => pickNoOld(x) ?? (/aws_sqs_queue\.later matches nothing/.test(x) ? "q" : undefined));
    await h.run(ARGS, { env: env(h), term: t2 as never, runLine: async () => 0, openUrl: () => undefined, copy: () => true }).catch(() => undefined);
    const screens = t2.screens();
    // The later queue is asked about: the folder was never left out whole. The one left out is not asked again.
    expect(screens.some((x) => /aws_sqs_queue\.later matches nothing listed/.test(x)), screens.join("\n=====\n")).toBe(true);
    expect(screens.some((x) => /aws_sqs_queue\.q matches nothing listed/.test(x))).toBe(false);
  });
});
