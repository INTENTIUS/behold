// behold cold-start, the guide in a terminal: from the flags to the walk and its loops.
// The harness is src/cold-start-cli-fixture.ts. Nothing here runs a tool or reads a cloud.
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./server.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { initialColdStartState } from "../web/cold-start-steps.js";
// @ts-expect-error plain browser ESM, shared with the page
import { sharedForm, takeShared } from "../web/cold-start-handoff.js";
import { scriptedTerm } from "./cold-start-wizard.ts";
import { secretImportHold, EXIT, JSON_VERSION, planOffer, USAGE, answerFlag, ownerWords, parseOptions, projectPrint, stepWords, varFlag, approveCounts, failedAddresses, failedApplies, partialWords, type ColdStartCliIO } from "./cold-start-cli.ts";
import { forgetPlanAnswers, COLD_START_RUN_TABLE, IMPORTS_HEADER, IMPORTS_NOTE, RUN_IDS, TERMINAL_DRIVES } from "./cold-start-run.ts";
import { ACCT, plantedHits, harness, recovered, CUT, FIRST, OLD, pasted, cand } from "./cold-start-cli-fixture.ts";

describe("behold cold-start: flags", () => {
  it("has no --yes, and says why", () => {
    expect(parseOptions(["--yes"])).toEqual({ usage: expect.stringContaining("There is no --yes") });
  });

  it("takes local or an s3 place for the state, and refuses a folder elsewhere", () => {
    expect(parseOptions(["--state", "local"])).toMatchObject({ options: { state: { where: "local" } } });
    expect(parseOptions(["--state", "s3://acme-state/infra/tf"])).toMatchObject({ options: { state: { where: "s3", bucket: "acme-state", prefix: "infra/tf" } } });
    expect(parseOptions(["--state", "/tmp/states"])).toMatchObject({ usage: expect.stringContaining("local") });
  });

  it("splits an answer at the first = outside brackets", () => {
    expect(parseOptions(["--answer", 'match.app.aws_x.y["k=v"]=2'])).toMatchObject({ options: { answers: [['match.app.aws_x.y["k=v"]', "2"]] } });
    expect(parseOptions(["--answer", "nothing"])).toMatchObject({ usage: expect.any(String) });
  });

  it("documents every exit status in --help", () => {
    for (const code of Object.values(EXIT)) expect(USAGE).toMatch(new RegExp(`^  ${code}  `, "m"));
  });

  it("exits 2 on a bad flag", async () => {
    const h = harness();
    expect((await h.run(["--account", "12"])).code).toBe(EXIT.usage);
    expect((await h.run(["--bogus"])).code).toBe(EXIT.usage);
  });
});

describe("behold cold-start: the walk", () => {
  it("asks nothing about the old backend: the first apply says it may still hold a state, once, with the steps as a note", async () => {
    const h = harness();
    let r = await h.run(["--account", ACCT, "--regions", "us-east-1", "--state", "local"]);
    expect(r.out).toContain("--answer backend.app=write");
    expect(r.out).not.toContain("old-service");
    expect(pasted(r.out)).toEqual(["--answer", "backend.app=write"]);
    // An older line's old-service answers are taken and ignored.
    r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).not.toContain("matched no question");
    expect(r.out).toContain("app.terraform.io (organisation acme) may still hold a state for these folders. Switch it off there before you change anything with this state.");
    expect(r.out).toContain("To switch it off: Lock or delete these folders' workspaces on app.terraform.io (organisation acme); Remove its webhook from this repository; Remove the cloud role or keys it used; Stop CI from planning or applying through it.");
    // The next apply says it no more.
    h.apply("app");
    r = await h.run(["--answer", "backend.net=write"]);
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).not.toContain("may still hold a state");
  });

  it("asks no cut-off when the code never had a hosted backend", async () => {
    const h = harness();
    for (const d of ["app", "net"]) writeFileSync(join(h.dir, d, "main.tf"), 'provider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n');
    const r = await h.run(FIRST, { intercept: (p, i) => (p.split("?")[0] === "/api/cold-start" ? Response.json({ dir: h.dir, roots: [{ dir: "app", blocks: 1, aws: 1, cloud: false, state: false }, { dir: "net", blocks: 1, aws: 1, cloud: false, state: false }], declared: { blocks: 2, aws: 2, types: ["aws_vpc"], unmapped: [], regions: ["us-east-1"] }, cloud: false, state: false, nodes: [] }) : h.io().intercept!(p, i)) });
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).not.toContain("old-service");
  });

  it("takes the account from the credentials and the region from the code, and stops before the listing only for --state", async () => {
    const h = harness();
    const r = await h.run(CUT);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain(`Account ${ACCT} (your credentials), region us-east-1 (your code).`);
    expect(r.out).toMatch(/behold cold-start \S+ --state local\n/);
    expect(r.out).not.toContain("--account");
    // The facts once in the run, and no head before the question: its next line asks it.
    expect(`${r.out}${r.err}`.match(/\(your credentials\)/g)).toHaveLength(1);
    expect(r.out).not.toContain("Needs a flag.");
    expect(h.calls).toEqual([]);
    // No credentials: the stop says so and how to sign in. It asks nothing.
    const g = harness({ identity: "" });
    const n = await g.run(CUT);
    expect(n.code).toBe(EXIT.usage);
    expect(n.out).toContain("behold could not read which account your credentials are for");
    expect(n.out).toContain("Sign in to AWS in this shell (aws sso login, or set AWS_PROFILE), then run behold cold-start again.");
  });

  it("refuses to list when the credentials are for another account", async () => {
    const h = harness({ identity: "999999999999" });
    const r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain("These credentials are for account 999999999999");
    expect(h.calls).toEqual([]);
  });

  it("lists, checks, matches, plans and stops at the person's apply; resumes after it; ends recovered with the report", async () => {
    const h = harness();
    // Stage 1: through the match to the backend edit of the first folder in order.
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer backend.app=write");
    expect(r.err).toMatch(/List the account: done in/);
    expect(r.err).toMatch(/\[net\] Match the folder: done in/);
    // Stage 2: the edit written; init and plan; the apply line, the person's.
    r = await h.run(["--answer", "backend.app=write"]);
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain('backend "local" {}');
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain("cd app && terraform apply\n");
    expect(r.out).toContain("1 to import, 0 to add, 0 to change, 0 to destroy");
    // Running it again before the apply says the same, and plans nothing new.
    const plans = h.calls.filter((c) => c.args[0] === "plan").length;
    r = await h.run([]);
    expect(r.code).toBe(EXIT.apply);
    expect(h.calls.filter((c) => c.args[0] === "plan").length).toBe(plans);
    // Stage 4: after the person's apply of app, it plans app again (no changes) and moves to net.
    h.apply("app");
    r = await h.run(["--answer", "backend.net=write"]);
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toMatch(/cd net && terraform apply/);
    expect(r.out).toMatch(/app\s+in state/);
    // Stage 5: after net's apply: the second listing, and the report.
    h.apply("net");
    r = await h.run([]);
    expect(r.code).toBe(EXIT.recovered);
    expect(r.err).toMatch(/List the account again: done in/);
    expect(r.out).toContain("The report: ");
    expect(h.reports).toHaveLength(1);
    // Never an apply or an approve: every child is a run of the table, and none applies.
    for (const c of h.calls) {
      expect(c.args, c.args.join(" ")).not.toContain("apply");
      expect(c.args.join(" ")).not.toMatch(/-approve|-auto-approve/);
    }
    const posted = h.posts.filter((p) => p.path === "/api/cold-start/run").map((p) => p.body.run);
    for (const id of posted) expect(RUN_IDS).toContain(id);
    expect(new Set(posted)).toEqual(new Set(["list", "check", "pair", "imports", "tfinit", "tfplan", "relist"]));
    for (const id of posted) expect(COLD_START_RUN_TABLE[id as keyof typeof COLD_START_RUN_TABLE].argv.toString()).not.toContain("approve");
    // Each answer is kept, with how it was given.
    const log = readFileSync(h.cacheFiles().find((f) => f.endsWith("_cli-answers.jsonl"))!, "utf8");
    for (const code of ["backend.app", "backend.net"]) expect(log).toContain(`"code":"${code}"`);
  });

  it("asks whether a folder's own backend holds the lost state before it goes on, and says what to write by hand in a .tf.json file", async () => {
    const h = harness();
    writeFileSync(join(h.dir, "app", "main.tf"), 'terraform {\n  backend "s3" {\n    bucket = "old-state"\n    key    = "app.tfstate"\n  }\n}\nprovider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n');
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain('app/main.tf keeps its state with backend "s3" (bucket old-state, key app.tfstate). Is that the state you lost?');
    expect(r.out).toContain("--answer 'backend-own.app=new|keep'");
    r = await h.run(["--answer", "backend-own.app=keep"]);
    expect(r.out).not.toContain("backend-own.app");
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain('bucket = "old-state"');
    // A cloud block in JSON: no edit, the block to write by hand.
    const j = harness();
    writeFileSync(join(j.dir, "app", "main.tf"), 'provider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n');
    writeFileSync(join(j.dir, "app", "cloud.tf.json"), JSON.stringify({ terraform: { cloud: { organization: "acme" } } }));
    let seen = "";
    for (let i = 0; i < 6 && !seen.includes("cloud.tf.json"); i++) seen = (await j.run(i ? ["--answer", "backend.net=write", ...OLD] : FIRST)).out;
    expect(seen).toContain('app/cloud.tf.json sends the state to the hosted platform. behold does not edit .tf.json files. In its "terraform" object, replace "cloud" with this:');
    expect(seen).toContain('"backend": {');
  });

  it("asks which folder a read names when several fit, and keeps the answer", async () => {
    const h = harness({ more: ["x/network", "y/network"] });
    writeFileSync(join(h.dir, "app", "remote.tf"), 'data "terraform_remote_state" "network" {\n  backend = "remote"\n  config = {}\n}\n');
    let out = "";
    for (let i = 0; i < 6 && !out.includes("read-upstream.app.network"); i++) out = (await h.run(i ? ["--answer", "backend.net=write", "--answer", "backend.app=write", ...OLD] : FIRST)).out;
    expect(out).toContain("data.terraform_remote_state.network (remote.tf:1) fits 2 folders. Which one does it read?");
    expect(out).toContain("1: x/network");
    expect(out).toContain("outside: A state outside this repository");
    out = (await h.run(["--answer", "read-upstream.app.network=2"])).out;
    expect(out).not.toContain("read-upstream.app.network");
    const kept = h.cacheFiles().map((f) => readFileSync(f, "utf8")).find((t) => t.includes("readUpstream"));
    expect(JSON.parse(kept!).kept.readUpstream).toEqual({ "app|data.terraform_remote_state.network": "y/network" });
  });

  it("--status runs nothing and changes nothing, and agrees with the run that follows", async () => {
    const h = harness();
    await h.run(FIRST);
    const before = h.calls.length;
    const files = h.cacheFiles().map((f) => [f, statSync(f).mtimeMs]);
    const s = await h.json(["--status", "--answer", "backend.app=write"]);
    expect(h.calls.length).toBe(before);
    expect(h.posts.filter((p) => p.path !== "/api/cold-start/run").length + h.posts.filter((p) => p.path === "/api/cold-start/run").length).toBe(h.posts.length);
    expect(s.code).toBe(EXIT.hold);
    expect(s.doc.holds.map((x: { code: string }) => x.code)).toEqual(["backend.app"]);
    for (const [f, t] of files) expect(statSync(f as string).mtimeMs, String(f)).toBe(t);
    expect(existsSync(join(h.dir, "app", "main.tf")) && readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain("cloud {");
    const r = await h.run([]);
    expect(r.code).toBe(s.code);
  });

  it("says --status has runs to do with its own status", async () => {
    const h = harness();
    await h.run([...FIRST.filter((x) => !x.startsWith("--state") && x !== "local")]);
    const s = await h.json(["--status", "--regions", "us-east-1"]);
    expect([EXIT.pending, EXIT.hold, EXIT.usage]).toContain(s.code);
  });
});

describe("behold cold-start: a generated secret", () => {
  const SECRET = "Zq8vLmN3pRt5wXy2";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  it("imports a password the engine could not read through a sensitive variable, solved from its connection string, and never writes it", async () => {
    const PW = "p@ss/w0rd";
    const posts: { path: string; body: Any }[] = [];
    let err = "";
    const s = {
      project: "/nonexistent",
      memory: {} as Record<string, string>,
      kept: { secretNames: [] as string[] },
      give(n: string, v: string) {
        this.memory[n] = v;
      },
      save() {},
      io: { stderr: (t: string) => (err += t) },
      get: async (path: string) => (path.startsWith("/api/cold-start/value-site?") ? { sites: [{ address: "aws_ssm_parameter.url", argument: "value", words: "x" }], solved: { address: "aws_ssm_parameter.url", argument: "value", value: PW } } : null),
      post: async (path: string, body: Any) => (posts.push({ path, body }), { status: 200, body: { ok: true, file: "app/imports-by-value.tf", variable: "import_random_password_db" } }),
    };
    const h = (await secretImportHold(s as Any, { dir: "app", key: "app", unit: { deployment: "" } }, "random_password.db"))!;
    expect(h.code).toBe("value.app.import_random_password_db");
    expect(h.choices).toEqual([{ value: "read", text: "Read it back", source: "aws_ssm_parameter.url.value" }]);
    expect(h.secret).toBe(true);
    expect(JSON.stringify(h)).not.toContain(PW);
    expect(await h.apply!("read")).toBeUndefined();
    expect(s.memory.import_random_password_db).toBe(PW);
    expect(s.kept.secretNames).toEqual(["import_random_password_db"]);
    expect(posts).toEqual([{ path: "/api/cold-start/value-import", body: { root: "app", address: "random_password.db", deployment: "" } }]);
    expect(err).not.toContain(PW);
    // Not solved in this process yet: read-back is still offered, and the hint says where it is. A read that finds no live text says so.
    const s2 = { ...s, memory: {}, kept: { secretNames: [] as string[] }, units: () => [], get: async () => ({ sites: [{ words: "It is inside aws_ssm_parameter.url's value, URL-encoded, in this text: \"pg://u:${urlencode(random_password.db.result)}@h\"" }] }) };
    const h2 = (await secretImportHold(s2 as Any, { dir: "app", key: "app", unit: { deployment: "" } }, "random_password.db"))!;
    expect(h2.choices).toEqual([{ value: "read", text: "Read it back" }]);
    expect(h2.detail![0]).toContain("URL-encoded");
    expect(await h2.apply!("read")).toContain("could not read it back");
    expect(s2.memory).toEqual({});
    // No site at all: nothing to read back, typed only.
    const s3 = { ...s2, get: async () => ({ sites: [] }) };
    expect((await secretImportHold(s3 as Any, { dir: "app", key: "app", unit: { deployment: "" } }, "random_password.db"))!.choices).toEqual([]);
  });

  it("asks its course, imports it on that answer, offers the ignore edit for the replace, and never writes the value", async () => {
    const h = harness({ secret: SECRET });
    let r = await h.run(FIRST);
    r = await h.run(["--answer", "backend.app=write"]);
    // Neither course is taken silently.
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer 'generated.app.random_password.w=import|out'");
    expect(r.out).toContain("Import its value");
    expect(r.out).toContain("terraform prints the value once in the plan and apply output.");
    expect(r.out).toContain("Leave it out of state");
    expect(h.calls.some((c) => c.args[0] === "plan" && c.cwd.endsWith("/app"))).toBe(false);
    // Import: the value is read into memory and the plan shows a replace, counted as terraform counts it, with the edit as a hold.
    r = await h.run(["--answer", "generated.app.random_password.w=import", "--answer", "value.app.import_random_password_w=read"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer ignore.app.random_password.w=write");
    expect(r.out).toContain("ignore_changes = [special]");
    expect(r.out).not.toMatch(/terraform apply/);
    const st = await h.json(["--status"]);
    expect(st.doc.folders.find((f: { unit: string }) => f.unit === "app").plan).toBe("2 to import, 1 to add, 0 to change, 1 to destroy");
    // The edit written: the plan has no replace and the apply line is the person's.
    r = await h.run(["--answer", "ignore.app.random_password.w=write", "--answer", "value.app.import_random_password_w=read", ...OLD]);
    expect(readFileSync(join(h.dir, "app", "secret.tf"), "utf8")).toContain("ignore_changes = [special]");
    expect(r.out).toContain("2 to import, 0 to add, 0 to change, 0 to destroy");
    // The value printed by terraform is in no file behold wrote, and not on stdout or stderr.
    expect(r.out + r.err).not.toContain(SECRET);
    for (const f of h.cacheFiles()) expect(readFileSync(f).includes(SECRET), f).toBe(false);
    expect(h.cacheFiles().some((f) => readFileSync(f, "utf8").includes("Preparing import... [id=(sensitive value)]"))).toBe(true);
  });

  it("a secret read back with its by-value import written is planned at once, applied and Done, with no screen that asks for a plan", async () => {
    const h = harness({ secret: SECRET, lostSecret: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write"]);
    const plans = () => h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app")).length;
    let r = await h.run(["--answer", "generated.app.random_password.w=import"]);
    expect(r.out).toContain("--answer value.app.import_random_password_w=read");
    const p0 = plans();
    r = await h.run(["--answer", "value.app.import_random_password_w=read"]);
    // The by-value file is an input of the plan: written, the plan is of other inputs, and behold plans again itself.
    expect(existsSync(join(h.dir, "app", "imports-by-value.tf"))).toBe(true);
    expect(plans() - p0).toBe(1);
    expect(r.code, r.out).toBe(EXIT.apply);
    expect(r.out).not.toMatch(/Plan again|came back unchanged/);
    for (let k = 0; k < 8 && r.code !== EXIT.recovered; k++) {
      let argv: string[] = [];
      if (r.code === EXIT.apply) h.apply(/cd (\w+) && /.exec(r.out)![1]!);
      else argv = pasted(r.out);
      r = await h.run(argv);
      expect(r.out).not.toMatch(/Plan again|came back unchanged|import_random_password_w:/);
    }
    expect(r.code, r.out).toBe(EXIT.recovered);
    expect(r.out + r.err).not.toContain(SECRET);
    for (const f of h.cacheFiles()) expect(readFileSync(f).includes(SECRET), f).toBe(false);
  });

  it("a chosen read-back stands across a stop: the next run reads it again, asks for no typed value, and plans", async () => {
    const h = harness({ secret: SECRET, lostSecret: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write"]);
    await h.run(["--answer", "generated.app.random_password.w=import"]);
    const base = h.io().intercept!;
    // Stopped between the choice and the plan: the plan does not start in this run.
    await h.run(["--answer", "value.app.import_random_password_w=read"], { intercept: (p, i) => (p.startsWith("/api/cold-start/run") && i && String(i.body).includes('"tfplan"') ? Response.json({ error: "stopped for the test" }, { status: 409 }) : base(p, i)) });
    expect(existsSync(join(h.dir, "app", "imports-by-value.tf"))).toBe(true);
    // The choice is kept, never the value.
    for (const f of h.cacheFiles()) expect(readFileSync(f).includes(SECRET), f).toBe(false);
    const plans = () => h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app")).length;
    const p0 = plans();
    const r = await h.run([]);
    expect(r.out).not.toContain("import_random_password_w=");
    expect(r.out).not.toMatch(/Pass import_random_password_w again/);
    expect(plans() - p0).toBe(1);
    expect(r.code, r.out).toBe(EXIT.apply);
    // The wizard too: no typed prompt on a resume.
    const t = scriptedTerm(["q"]);
    await h.run([], { term: t });
    expect(t.out.join("")).not.toContain("import_random_password_w: ");
  });

  it("leaves it out of state: its import goes and what holds it ignores it", async () => {
    const h = harness({ secret: SECRET });
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write"]);
    const r = await h.run(["--answer", "generated.app.random_password.w=out"]);
    expect(r.err).toContain("aws_ssm_parameter.p ignores value");
    expect(readFileSync(join(h.dir, "app", "imports.tf"), "utf8")).not.toContain("random_password.w");
    expect(readFileSync(join(h.dir, "app", "secret.tf"), "utf8")).toMatch(/resource "aws_ssm_parameter" "p" \{[\s\S]*ignore_changes = \[value\]/);
    expect(h.calls.some((c) => c.args.some((x) => x.startsWith("-read-variable")))).toBe(false);
  });
});

describe("a tagging write's counts and failed objects, as the engine prints them", () => {
  const LOG = [
    "TAGS (3) - checked; -approve writes these tags:",
    "  kubernetes_role_v1.deployer                kubernetes_role_v1       id: example-ns/deployer",
    "    -approve: STAMPED: Wrote the tofu-estate label.",
    "  kubernetes_secret_v1.ci_token              kubernetes_secret_v1     id: example-ns/token",
    "    -approve: FAILED: The provider failed while writing the labels.",
    "  kubernetes_service_account_v1.ci           kubernetes_service_account_v1 id: example-ns/ci",
    "    -approve: ALREADY_STAMPED: Already carries this estate's markers; nothing written.",
    "3 pair(s): 0 refused, 0 missing, 3 to tag, 0 found by configuration, 0 record-carried (0 with a record to write), 0 not written.",
    "1 resource(s) stamped, 1 already stamped, 0 recorded, 0 re-recorded for sensitivity only, 0 already recorded, 1 failed, 0 skipped. Plan the root again before anything else.",
  ];
  it("reads the counts and the failed address, and words a partial write", () => {
    const c = approveCounts(LOG)!;
    expect(c).toEqual({ stamped: 1, already: 1, failed: 1, total: 3, failedAddresses: [] });
    expect(failedAddresses(LOG)).toEqual(["kubernetes_secret_v1.ci_token"]);
    expect(partialWords(c)).toBe("2 of 3 tagged, 1 failed");
    expect(partialWords({ stamped: 2, already: 1, failed: 0, total: 3, failedAddresses: [] })).toBeUndefined();
  });
  it("reads the addresses an apply's errors name", () => {
    expect(failedApplies(["╷", "│ Error: boom", "│", "│   with aws_vpc.main,", "│   with module.m.aws_s3_bucket.b[\"x\"],", "│   with data.aws_caller_identity.me,", "╵"])).toEqual(["aws_vpc.main", 'module.m.aws_s3_bucket.b["x"]']);
  });
});

describe("behold cold-start: a secret whose holder is left out", () => {
  const HOLDER = "aws_secretsmanager_secret_version.holder";
  const CODE = 'variable "token" {\n  type      = string\n  sensitive = true\n}\nresource "aws_secretsmanager_secret_version" "holder" {\n  secret_string = var.token\n}\n';
  const setup = () => {
    const h = harness({
      needs: { app: [{ name: "token", secret: true }] },
      report: { app: () => ({ unmatched: [{ address: HOLDER, type: "aws_secretsmanager_secret_version", reason: "No listed secret version has this name.", candidates: [] }] }) },
    });
    writeFileSync(join(h.dir, "app", "secret.tf"), CODE);
    return h;
  };

  it("every holder left out at Match and nothing else reads it: the secret is not asked, the folder's screen says so, and its runs get an empty value", async () => {
    const h = setup();
    let r = await h.run(FIRST);
    expect(r.out).toContain(`match.app.${HOLDER}`);
    r = await h.run(["--answer", `match.app.${HOLDER}=out`]);
    expect(r.out).not.toContain("needs the secret value of token");
    expect(r.err).toContain("app: token is read only by aws_secretsmanager_secret_version.holder, left out. behold gives app's runs an empty value for token and goes on without asking it.");
    // The runs after it got the variable, set and empty.
    const checks = h.runEnvs.filter((c) => c.cwd.endsWith("/app") && c.args.some((a) => a.includes("live-check")));
    expect(checks.at(-1)!.env.TF_VAR_token).toBe("");
    // The next question is the holder's set-aside, never the secret.
    expect(r.out).toContain(`set-aside.app.${HOLDER}=write`);
  });

  it("the holder's would-create question says the secret in the present: the holder is left out, so the runs pass it empty and nothing reads it", async () => {
    const h = harness({
      needs: { app: [{ name: "token", secret: true }] },
      planAdds: { app: [HOLDER] },
      report: { app: () => ({ unmatched: [{ address: HOLDER, type: "aws_secretsmanager_secret_version", reason: "No listed secret version has this name.", candidates: [] }] }) },
    });
    // An output reads the holder's computed id, so its block stays and the plan makes it.
    writeFileSync(join(h.dir, "app", "secret.tf"), `${CODE}output "v" {\n  value = ${HOLDER}.id\n}\n`);
    await h.run(FIRST);
    let r = await h.run(["--answer", `match.app.${HOLDER}=out`, "--answer", "backend.app=write", ...OLD]);
    for (let i = 0; i < 3 && !r.out.includes(`add.app.${HOLDER}`); i++) r = await h.run(["--answer", "backend.app=write", ...OLD]);
    expect(r.out).toContain(`--answer 'add.app.${HOLDER}=match|leave'`);
    expect(r.out).toContain(`It holds the secret token. ${HOLDER} is left out, so app's runs pass token empty and nothing reads it.`);
    expect(r.out).not.toContain("read an empty value");
  });

  it("something that stays reads it: the question is asked, and s sets the folder aside with its readers, honoured", async () => {
    const h = setup();
    writeFileSync(join(h.dir, "app", "reader.tf"), 'resource "aws_ssm_parameter" "copy" {\n  value = var.token\n}\n');
    await h.run(FIRST);
    let r = await h.run(["--answer", `match.app.${HOLDER}=out`]);
    expect(r.out).toContain("app needs the secret value of token.");
    expect(r.out).toContain("--answer value.app.token=aside");
    // In the wizard: Esc at the prompt shows its screen, and s sets app aside; net goes on.
    const t = scriptedTerm(["esc", "s", "q"]);
    await h.run([], { term: t });
    const screens = t.screens();
    expect(screens.some((x) => x.includes("[s] set app aside")), screens.join("\n=====\n")).toBe(true);
    const st = (await h.json(["--status"])).doc;
    expect(st.folders.find((f: { unit: string }) => f.unit === "app").state).toBe("set aside by you");
    expect(screens.some((x) => x.includes("Nothing moves on"))).toBe(false);
    void r;
  });
});

describe("behold cold-start: a pairing of other values", () => {
  /** app reads a zone by name, and a resource holds a secret read back once app is matched: its zone records match only once the zone's name is given. */
  const TUNNEL = { address: "aws_secretsmanager_secret_version.tunnel", id: "arn:aws:secretsmanager:us-east-1:123456789012:secret:tunnel|v1" };
  const walk = async (secretFirst: boolean) => {
    const h = harness({
      needs: { app: [{ name: "zone_name" }, { name: "tunnel_secret", secret: true }] },
      report: {
        app: (_hand, env) =>
          env.TF_VAR_zone_name
            ? { pairs: [{ address: "aws_route53_record.api", id: "Z1_api.example.com_A" }, TUNNEL] }
            : { pairs: [TUNNEL], unmatched: [{ address: "aws_route53_record.api", type: "aws_route53_record", reason: "No listed record has name api." }], unclaimed: [{ node: `aws/${ACCT}/us-east-1/listed/Z9_other`, type: "aws_route53_record", id: "Z9_other", name: "other", tags: {} }] },
      },
    });
    writeFileSync(join(h.dir, "app", "zone.tf"), 'variable "zone_name" {\n  type = string\n}\nvariable "tunnel_secret" {\n  type      = string\n  sensitive = true\n}\nresource "aws_route53_record" "api" {\n  name = "api.${var.zone_name}"\n}\nresource "aws_secretsmanager_secret_version" "tunnel" {\n  secret_string = var.tunnel_secret\n}\n');
    let reads = 0;
    const read: ColdStartCliIO["intercept"] = (path, init) => (path.startsWith("/api/cold-start/read-value") ? (reads++, Response.json({ variable: "tunnel_secret", address: "aws_secretsmanager_secret_version.tunnel", value: "TUNNEL-SEKRET" })) : h.io().intercept!(path, init));
    const secret = ["--answer", "value.app.tunnel_secret=read"];
    const zone = ["--var", "zone_name=example.com"];
    const first = await h.run([...FIRST, ...(secretFirst ? secret : zone)], { intercept: read });
    expect(first.code).toBe(EXIT.hold);
    const second = await h.run(secretFirst ? zone : secret, { intercept: read });
    const pairs = readFileSync(join(h.dir, "app", "pairs.jsonl"), "utf8");
    return { h, out: first.out + second.out, pairs, second, reads: () => reads };
  };

  it("ends with the same pairs whichever answer comes first: the secret's read-back waits for the match its holder needs", async () => {
    const late = await walk(true);
    const early = await walk(false);
    expect(late.pairs).toContain('"aws_route53_record.api"');
    expect(late.pairs).toBe(early.pairs);
    // The stale match's open record is never asked about, and the listed record no code took is never offered.
    expect(late.out).not.toContain("match.app.aws_route53_record.api");
    expect(late.out).not.toContain("Z9_other");
    // The secret waits for Match: answered first, its read-back is asked again once the folder is matched with the zone's name, and read then.
    expect(late.reads()).toBe(0);
    expect(late.second.out).toContain("--answer value.app.tunnel_secret=read");
    expect(early.reads()).toBe(1);
  });
});

describe("behold cold-start: --json", () => {
  it("pins the document's shape", async () => {
    const h = harness();
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write"]);
    const { code, doc } = await h.json(OLD);
    expect(code).toBe(EXIT.apply);
    expect(Object.keys(doc)).toEqual(["version", "dir", "ending", "step", "steps", "status", "exit", "folders", "holds", "next", "face", "runs"]);
    expect(doc.version).toBe(JSON_VERSION);
    expect(doc).toMatchObject({ ending: "state", step: "choose", status: "apply", exit: EXIT.apply });
    expect(doc.steps.map((s: { id: string }) => s.id)).toEqual(["open", "list", "check", "pair", "choose", "done"]);
    expect(doc.folders[0]).toEqual({ unit: "app", folder: "app", label: "app", order: 1, state: "ready to apply", plan: "1 to import, 0 to add, 0 to change, 0 to destroy", done: false });
    expect(Object.keys(doc.next)).toEqual(["kind", "by", "face", "text", "command", "unit", "oldBackend", "then"]);
    expect(doc.next.face).toBe("plain");
    expect(doc.face).toBe("plain");
    expect(doc.next).toMatchObject({ kind: "apply", by: "person", unit: "app" });
    expect(doc.next.command).toBe("cd app && terraform apply");
    const st = await h.json(["--status"]);
    expect(st.doc.next).toEqual(doc.next);
    expect(Object.keys(st.doc)).toEqual(["version", "dir", "ending", "step", "steps", "status", "exit", "folders", "holds", "next", "face"]);
  });

  it("lists each hold with its code, its line, its choices and the flag that answers it", async () => {
    const h = harness();
    const { code, doc } = await h.json(FIRST);
    expect(code).toBe(EXIT.hold);
    expect(doc.holds[0]).toEqual(expect.objectContaining({ code: "backend.app", text: expect.any(String), detail: expect.any(Array), choices: expect.any(Array), answer: "--answer backend.app=write" }));
    expect(doc.holds.map((x: { code: string }) => x.code)).toEqual(["backend.app"]);
    expect(doc.holds[0].ask).toBe("Edit app/main.tf so app's state goes to a file in the folder?");
    expect(doc.next).toMatchObject({ kind: "answer", answers: ["--answer backend.app=write"] });
  });
});

describe("behold cold-start: holds from the data", () => {
  it("asks which candidate a match is, and adds the chosen line", async () => {
    const h = harness({ ambiguous: { net: "aws_vpc.main" } });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer 'match.net.aws_vpc.main=<n>'");
    expect(r.out).toContain("leave-out.net");
    r = await h.run(["--answer", "match.net.aws_vpc.main=2"]);
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).toContain('"id":"vpc-b"');
    expect(r.out).not.toContain("match.net");
  });

  it("an open match's candidates leave out the ones another folder matched: one left is offered, never marked, and leaving it out is", async () => {
    const q = (n: string) => ({ node: `aws/${ACCT}/us-east-1/listed/${n}`, id: n, native_id: n, name: n, listed_type: "AWS::SQS::Queue", tags: {}, line: JSON.stringify({ address: "aws_sqs_queue.callbacks", id: n, from: "hand" }) });
    const h = harness({
      report: {
        // net matched two of the queues the listing holds.
        net: () => ({ pairs: [{ address: "aws_sqs_queue.email", id: "qfl-prod-notify-email" }, { address: "aws_sqs_queue.push", id: "qfl-prod-notify-push" }] }),
        app: () => ({ ambiguous: [{ address: "aws_sqs_queue.callbacks", reason: "3 listed objects match tags, and one to one or nothing gives no pair.", candidates: [q("qfl-prod-callbacks-x"), q("qfl-prod-notify-email"), q("qfl-prod-notify-push")] }] }),
      },
    });
    const { doc } = await h.json(FIRST);
    const hold = doc.holds.find((x: { code: string }) => x.code === "match.app.aws_sqs_queue.callbacks");
    expect(hold.text).toContain("has one candidate");
    expect(JSON.stringify(hold.choices)).toContain("qfl-prod-callbacks-x");
    expect(JSON.stringify(hold.choices)).not.toContain("qfl-prod-notify");
    // The engine gave three: the one behold's narrowing leaves is not the engine's one candidate, so it is not marked.
    expect(hold.choices[0]).toEqual({ value: "1", text: "qfl-prod-callbacks-x" });
    expect(hold.choices.find((c: { value: string }) => c.value === "out").text).toContain("(recommended)");
  });

  it("asks for a value a check names, takes it with --var, and keeps no secret on disk", async () => {
    const h = harness({ needs: { app: [{ name: "token", secret: true }], net: [{ name: "env" }] } });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toMatch(/--var '(token|env)=<value>'/);
    r = await h.run(["--var", "token=SEKRET-42", "--var", "env=prod"]);
    expect(r.out).toContain("--answer backend.app=write");
    // The values reached the check as TF_VAR_ values: the findings are gone.
    expect(r.out).not.toContain("needs the secret value of token");
    // Running again without the values asks for them again before a run needs them.
    r = await h.run(["--answer", "backend.app=write"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toMatch(/Pass (token|env) again/);
    r = await h.run(["--answer", "backend.app=write", "--var", "token=SEKRET-42", "--var", "env=prod", ...OLD]);
    expect(r.code).toBe(EXIT.apply);
    for (const f of [...h.cacheFiles(), join(h.dir, "app", "main.tf")]) expect(readFileSync(f, "utf8"), f).not.toContain("SEKRET-42");
    expect(r.out + r.err).not.toContain("SEKRET-42");
  });
});

describe("code for resources that have none, from a terminal", () => {
  it("offers them at the end, writes the import blocks and keeps the code only on answers, and plans again for the person's apply", async () => {
    const h = harness();
    await recovered(h);
    h.unclaimed(["qfl-prod-jobs", "other-queue"]);
    let r = await h.run([]);
    expect(r.code).toBe(EXIT.recovered);
    expect(r.out).toMatch(/net: 1 live resource with no code looks like this folder's: qfl-prod-jobs \(its name starts with the folder's prefix [^)]+\)\. To write code for it with terraform's generator: --answer generate\.net=<id,\.\.\.>/);
    // The object like no folder's is offered nowhere. The closing line counts both, per scope, as the report does.
    expect(r.out).toContain(`2 resources of the kinds this code uses in AWS account ${ACCT} have no code in this repository.`);
    expect(r.out).not.toContain("other-queue");
    r = await h.run(["--answer", "generate.net=qfl-prod-jobs"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("+   to = aws_sqs_queue.qfl_prod_jobs");
    expect(r.out).toContain("--answer generate-imports.net=write");
    expect(existsSync(join(h.dir, "net", "generated-imports.tf"))).toBe(false);
    // --status changes nothing.
    const s = await h.json(["--status"]);
    expect(s.doc.holds.map((x: { code: string }) => x.code)).toEqual(["generate-imports.net"]);
    expect(existsSync(join(h.dir, "net", "generated-imports.tf"))).toBe(false);
    r = await h.run(["--answer", "generate-imports.net=write"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.err).toMatch(/\[net\] Write code with terraform's generator: done in/);
    expect(r.out).toContain("terraform wrote this code. Read it before you keep it. It goes in net/generated.tf.");
    expect(r.out).toContain('+ resource "aws_sqs_queue" "qfl_prod_jobs" {');
    expect(existsSync(join(h.dir, "net", "generated.tf"))).toBe(false);
    r = await h.run(["--answer", "generated-code.net=keep"]);
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toMatch(/cd net && terraform apply/);
    expect(r.out).toContain("1 to import, 0 to add, 0 to change, 0 to destroy");
    writeFileSync(join(h.dir, "net", ".applied-generated"), "");
    h.apply("net");
    r = await h.run([]);
    expect(r.code).toBe(EXIT.recovered);
    const gen = h.calls.filter((c) => c.args.some((a) => a.startsWith("-generate-config-out=")));
    expect(gen).toHaveLength(1);
    expect(gen[0]!.args.find((a) => a.startsWith("-generate-config-out="))).toContain(h.cache);
  });

  it("names the resource terraform's error names, drops it on an answer, and runs the generator again", async () => {
    const h = harness();
    await recovered(h);
    h.unclaimed(["qfl-prod-jobs", "qfl-prod-bad"]);
    await h.run(["--answer", "generate.net=qfl-prod-jobs,qfl-prod-bad"]);
    let r = await h.run(["--answer", "generate-imports.net=write"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("terraform stopped on aws_sqs_queue.qfl_prod_bad.");
    expect(r.out).toContain("Error: Conflicting configuration arguments");
    expect(r.out).toContain("--answer 'generate-drop.net=<id,id,...>'");
    r = await h.run(["--answer", "generate-drop.net=qfl-prod-bad"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("-   to = aws_sqs_queue.qfl_prod_bad");
    r = await h.run(["--answer", "generate-imports.net=write"]);
    expect(r.out).toContain("--answer 'generated-code.net=keep|drop'");
    expect(h.calls.filter((c) => c.args.some((a) => a.startsWith("-generate-config-out="))).length).toBe(2);
  });
});

describe("the terminal and the page answer for each other", () => {
  /** The page, over HTTP: an app on the same project and cache, as `behold serve` builds it. */
  const page = (h: ReturnType<typeof harness>) => {
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    return {
      guide: async () => (await app.request("http://127.0.0.1/api/cold-start/guide")).json() as Promise<{ shared?: { at: string; form: string } }>,
      keep: async (form: string) => app.request("http://127.0.0.1/api/cold-start/guide", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ shared: form }) }),
    };
  };

  it("opens the page at a match with two candidates; the page shows it and the terminal answers it", async () => {
    const h = harness({ ambiguous: { net: "aws_vpc.main" } });
    const opened: string[] = [];
    const openPage = async (_d: string, hash: string) => (opened.push(hash), { url: `http://127.0.0.1:4600/${hash}`, pid: 42, started: true });
    let r = await h.run(FIRST, { stdoutTTY: true, openPage, alive: () => true });
    expect(r.code).toBe(EXIT.hold);
    expect(opened).toEqual(["#cold-start=pair&unit=net"]);
    expect(r.out).toContain("Opened behold at http://127.0.0.1:4600/#cold-start=pair&unit=net: it shows this step.");
    expect(r.out).toContain("behold keeps serving after this command. To stop it: kill 42");
    // The page reads the record. A write from its serve is refused: the terminal drives.
    const p = page(h);
    const kept = await p.guide();
    expect(kept.shared).toBeDefined();
    const state = takeShared(initialColdStartState(), kept.shared!.form);
    state.leftOut = { ...state.leftOut, net: true };
    const res = await p.keep(sharedForm(state));
    expect(res.status).toBe(405);
    expect(((await res.json()) as { error: string }).error).toBe(TERMINAL_DRIVES);
    r = await h.run([]);
    expect(r.out).toContain("match.net");
  });

  it("what the terminal was told is in the record the page reads", async () => {
    const h = harness({ ambiguous: { net: "aws_vpc.main" } });
    await h.run(FIRST);
    const kept = await page(h).guide();
    const state = takeShared(initialColdStartState(), kept.shared!.form);
    expect(state.inputs).toMatchObject({ account: ACCT, regions: "us-east-1", stateWhere: "local" });
    expect(state.step).toBe(0);
  });

  it("never opens without a terminal, with --json or --no-open: it prints the line that serves it", async () => {
    const h = harness({ ambiguous: { net: "aws_vpc.main" } });
    const openPage = async () => {
      throw new Error("opened");
    };
    let r = await h.run(FIRST, { openPage });
    expect(r.out).toContain("See it in behold: npx @intentius/behold serve ");
    r = await h.run(["--no-open"], { stdoutTTY: true, openPage });
    expect(r.out).toContain("See it in behold:");
    r = await h.run(["--json"], { stdoutTTY: true, openPage });
    expect(JSON.parse(r.out).status).toBe("hold");
    expect(r.err).toContain("See it in behold:");
  });
});

describe("behold cold-start: move to a new backend", () => {
  const MOVE = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "token=s3cret"];
  const FILES = ["--answer", "estate-file.app=write", "--answer", "estate-file.net=write", "--answer", "old-backend=off"];
  const NO_OLD = FILES.slice(0, 4);

  it("prints the bucket lines the tool takes, hands over a line that carries the dry run's data home, sees the tags after the write, and ends with Done", async () => {
    const h = harness({ needs: { app: [{ name: "token", secret: true }] } });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    const go = async (argv: string[]) => {
      const r = await h.run(argv, { env });
      return r;
    };
    // The bucket has versioning and no lifecycle rule: a fix that names the setting and the one line that sets it.
    let r = await go(MOVE);
    expect(r.code).toBe(EXIT.fix);
    expect(r.out).toContain("Set up the records bucket recs for the tool.");
    expect(r.out).toContain("lifecycle: the bucket has no lifecycle configuration.");
    expect(r.out).toContain("This line sets it. Run it in another terminal, then run behold cold-start again.");
    expect(r.out).not.toContain("put-bucket-versioning");
    expect(r.out).not.toContain("create-bucket");
    expect(r.out).toContain(`  aws s3api put-bucket-lifecycle-configuration --bucket recs --region us-east-1 --lifecycle-configuration '{"Rules":[{"ID":"records-recovery-window","Status":"Enabled","Filter":{"Prefix":""},"NoncurrentVersionExpiration":{"NoncurrentDays":30}}]}'`);
    expect(r.out).toContain("The 30 days in the lifecycle rule are the recovery window");
    // The person set the rule: the next run checks the bucket again.
    h.engine.bucketOk = true;
    // Before the first write of tags: one question about the old backend, nothing preselected.
    r = await go(["--var", "token=s3cret", ...NO_OLD]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("Can app.terraform.io (organisation acme) still run terraform on these folders? Answer off once it cannot.");
    expect(r.out).toContain("--answer old-backend=off");
    expect(r.out).not.toContain("old-service");
    // "Yes, or not sure" shows the steps and asks again.
    r = await go(["--var", "token=s3cret", ...NO_OLD, "--answer", "old-backend=on"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("Lock or delete these folders' workspaces on app.terraform.io (organisation acme).");
    r = await go(["--var", "token=s3cret", ...FILES]);
    expect(r.code).toBe(EXIT.apply);
    const dry = h.engine.dryEnv.find((d) => d.root === "app")!;
    expect(dry.home).toMatch(/units\/app\/_\/engine-home$/);
    expect(dry.vars).toEqual(["TF_VAR_token"]);
    const line = `cd app && CHOUDOUFU_DATA_HOME=${dry.home} ${bin} live-import -ids=pairs.jsonl -approve`;
    expect(r.out).toContain(`  ${line}\n`);
    expect(r.out).toContain("app: ready with 0 to add and 0 to destroy: 1 to tag, 1 found by configuration");
    expect(r.out).toContain("Before it, set TF_VAR_token in that shell to the values you gave behold.");
    expect(r.out).not.toContain("s3cret");
    // Not written yet: the release dry run finds no markers, and the same line comes back.
    r = await go(["--var", "token=s3cret", ...FILES]);
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain(`  ${line}\n`);
    // The person ran it: the release dry run finds app's markers, app is done, and net is next.
    h.engine.stamped.add("app");
    r = await go(["--var", "token=s3cret", ...FILES]);
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toMatch(/app\s+tagged/);
    expect(r.out).toContain(`cd net && CHOUDOUFU_DATA_HOME=${h.engine.dryEnv.find((d) => d.root === "net")!.home} ${bin} live-import -ids=pairs.jsonl -approve`);
    h.engine.stamped.add("net");
    // net's plan changes its outputs only: the apply that publishes them is handed over, read by another folder or not.
    const publish = await h.run(["--var", "token=s3cret", "--json"], { env });
    expect(publish.code).toBe(EXIT.apply);
    expect(JSON.parse(publish.out).next.text[0]).toBe("net is tagged. Its plan changes outputs only: vpc_id. The line below publishes it to the records bucket. You run it yourself.");
    h.engine.published.add("vpc_id");
    const done = await h.run(["--var", "token=s3cret", "--json"], { env });
    const doc = JSON.parse(done.out);
    expect(doc.folders.map((f: { state: string }) => f.state)).toEqual(["tagged", "tagged"]);
    expect(done.code).toBe(EXIT.recovered);
    expect(doc.report).toMatch(/cold-start\.html$/);
    // The count is the tool's own reading of each folder, made again after the last line it handed over.
    expect(doc.next.text[0]).toMatch(/^The engine tagged \d+ resources? in 2 folders, with \d+ records? in the records bucket\. The release dry run reads the tags on \d+ of them\. Each folder's plan adds and destroys nothing\.$/);
    // In a terminal it opens the page at Done, as the first ending does.
    const opened: string[] = [];
    const tty = await h.run(["--var", "token=s3cret"], { env, stdoutTTY: true, openPage: async (_d: string, hash: string) => (opened.push(hash), { url: `http://127.0.0.1:4600/${hash}`, pid: 42, started: true }) });
    expect(tty.code).toBe(EXIT.recovered);
    expect(opened).toEqual(["#cold-start=done"]);
    const after = h.calls.map((c) => c.args.join(" ")).slice(-12);
    expect(after.some((a) => /^-chdir=\S*net\S* plan /.test(a) || /net.*plan -input=false/.test(a))).toBe(true);
    const ran = h.calls.map((c) => c.args.join(" "));
    expect(ran.some((a) => a.includes("-approve"))).toBe(false);
  });

  it("planted secrets in a published output's read: the outputs read and the plans around it leave no file that holds one", async () => {
    const plant = { output: "out-2222-planted-value", attr: "attr-2222-planted-value" };
    const h = harness({ reads: true, plant });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), XDG_CONFIG_HOME: join(h.base, "config"), HOME: join(h.base, "home"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    const go = () => h.run(["--var", "token=s3cret", ...FILES], { env });
    let r = await h.run([...MOVE, ...FILES], { env });
    expect(r.code).toBe(EXIT.apply);
    h.engine.stamped.add("net");
    r = await go();
    // The person published: the read finds vpc_id beside the sensitive output, and the edit is offered.
    h.engine.published.add("vpc_id");
    r = await go();
    expect(r.out).toContain("net has published vpc_id.");
    expect(h.calls.some((c) => c.args.includes("output"))).toBe(true);
    expect(r.out + r.err).not.toContain(plant.output);
    expect(plantedHits(h, [plant.output, plant.attr])).toEqual([]);
  });

  it("moves a read of another folder onto its published outputs: plan, the person's publish line, a read back, then the edit", async () => {
    const h = harness({ reads: true });
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    const go = (argv: string[] = []) => h.run(["--var", "token=s3cret", ...FILES, ...argv], { env });
    // net goes first: app reads it.
    let r = await h.run([...MOVE, ...FILES], { env });
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain(`cd net && CHOUDOUFU_DATA_HOME=`);
    h.engine.stamped.add("net");
    // net is tagged and has published nothing: behold reads, plans net, and stops on a plan that adds.
    h.engine.plan = "add";
    r = await go();
    expect(r.code).toBe(EXIT.fix);
    expect(r.out).toContain("net's plan would add 1 (aws_s3_bucket.extra). Its apply would do that too. Bring it to 0 to add and 0 to destroy first.");
    // Changes in place are read and accepted one by one, as in the first ending.
    h.engine.plan = "inplace";
    r = await go();
    expect(r.code).toBe(EXIT.hold);
    // The table wraps a long line at 100 columns.
    expect(r.out.replace(/\s+/g, " ")).toContain("net's plan changes 1 resource in place: aws_vpc.main. Read each change below: accept it, or keep the live value. Then behold hands over the apply.");
    for (const l of r.out.split(/\nStep \d/)[0]!.split("\n")) expect(l.length, l).toBeLessThanOrEqual(100);
    // A writing update marks neither course: the paste line names both.
    expect(r.out).toContain("changes.net.aws_vpc.main=accept|keep");
    r = await go(["--answer", "changes.net.aws_vpc.main=accept"]);
    expect(r.code).toBe(EXIT.apply);
    const home0 = h.engine.dryEnv.find((d) => d.root === "net")!.home;
    expect(r.out).toContain(`  cd net && CHOUDOUFU_DATA_HOME=${home0} ${bin} apply\n`);
    expect(r.out).toContain("net has not published vpc_id yet. It changes 1 resource in place and publishes outputs. The line below applies that plan. You run it yourself.");
    expect(r.out).toContain("Answer yes only when the plan changes this resource in place and no other: aws_vpc.main. Then run behold cold-start again: behold reads the outputs back.");
    // Planned again with the same change: the tick holds and the line comes back.
    r = await go();
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain("It changes 1 resource in place and publishes outputs.");
    // The engine carries the change in its record after the apply; this walk's apply is stood in for by an outputs-only plan.
    h.engine.plan = "";
    r = await go();
    expect(r.code).toBe(EXIT.apply);
    const home = h.engine.dryEnv.find((d) => d.root === "net")!.home;
    expect(r.out).toContain(`  cd net && CHOUDOUFU_DATA_HOME=${home} ${bin} apply\n`);
    expect(r.out).toContain("net has not published vpc_id yet. Its plan changes outputs only. The line below publishes them to the records bucket. You run it yourself.");
    expect(r.out).toContain("Before it, set TF_VAR_token in that shell to the values you gave behold.");
    expect(r.out).toContain("Answer yes only when the plan changes outputs and no resource.");
    // Not run yet: behold reads again and shows the same line.
    r = await go();
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain(`${bin} apply\n`);
    // The person ran it: the read finds vpc_id, and the edit is offered.
    h.engine.published.add("vpc_id");
    r = await go();
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("net has published vpc_id. Read it from the records bucket with the edit below.");
    expect(r.out).toContain("--answer repoint.app.data.terraform_remote_state.net=write");
    const estate = /estate = "([^"]+)"/.exec(readFileSync(join(h.dir, "net", "estate.chdf.hcl"), "utf8"))![1];
    expect(r.out).toContain(`+ data "terraform_estate_outputs" "net" {`);
    expect(r.out).toContain(`+   estate = "${estate}"`);
    expect(r.out).toContain('+   names  = ["vpc_id"]');
    expect(r.out).toContain("+   vpc = data.terraform_estate_outputs.net.values.vpc_id");
    r = await go(["--answer", "repoint.app.data.terraform_remote_state.net=write"]);
    expect(r.err).toContain("Edited app/locals.tf and app/remote.tf: data.terraform_remote_state.net now reads net's published outputs.");
    expect(readFileSync(join(h.dir, "app", "remote.tf"), "utf8")).toBe(`data "terraform_estate_outputs" "net" {\n  estate = "${estate}"\n  names  = ["vpc_id"]\n}\n`);
    expect(readFileSync(join(h.dir, "app", "locals.tf"), "utf8")).toBe("locals {\n  vpc = data.terraform_estate_outputs.net.values.vpc_id\n}\n");
    // The read is gone: app's dry run runs and its tag-writing line follows.
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain(`cd app && CHOUDOUFU_DATA_HOME=${h.engine.dryEnv.find((d) => d.root === "app")!.home} ${bin} live-import -ids=pairs.jsonl -approve`);
    const ran = h.calls.map((c) => c.args.join(" "));
    expect(ran.filter((x) => x.startsWith("apply") || x.includes("-approve"))).toEqual([]);
  });

  it("plans a tagged folder nobody reads: a live secret overwritten in place has its own stop, then the apply line says what it changes", async () => {
    const h = harness();
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    h.engine.planIn = "app";
    h.engine.plan = "secret";
    const go = (argv: string[] = []) => h.run(["--var", "token=s3cret", ...FILES, ...argv], { env });
    let r = await h.run([...MOVE, ...FILES], { env });
    expect(r.code).toBe(EXIT.apply);
    h.engine.stamped.add("app");
    h.engine.stamped.add("net");
    r = await go();
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer 'overwrite.app.aws_vpc.main=keep|overwrite'");
    let st = JSON.parse((await h.run(["--var", "token=s3cret", "--status", "--json"], { env })).out);
    expect(st.folders.find((f: { folder: string }) => f.folder === "app").state).toBe("tagged, read its plan's changes");
    r = await go(["--answer", "overwrite.app.aws_vpc.main=overwrite"]);
    expect(r.code).toBe(EXIT.apply);
    const home = h.engine.dryEnv.find((d) => d.root === "app")!.home;
    expect(r.out).toContain(`  cd app && CHOUDOUFU_DATA_HOME=${home} ${bin} apply\n`);
    expect(r.out).toContain("app is tagged. Its plan changes 1 resource in place: aws_vpc.main. The line below applies that plan. You run it yourself.");
    expect(r.out).toContain("Answer yes only when the plan changes this resource in place and no other: aws_vpc.main. Then run behold cold-start again: behold plans the folder again.");
    st = JSON.parse((await h.run(["--var", "token=s3cret", "--status", "--json"], { env })).out);
    expect(st.folders.find((f: { folder: string }) => f.folder === "app").state).toBe("tagged, apply its plan");
    // The person applied: the plan after it changes nothing, and the folder is tagged with nothing left to apply.
    h.engine.plan = "";
    r = await go();
    expect(r.out).not.toContain(`${bin} apply\n`);
    expect(r.out).toMatch(/app\s+tagged\n/);
  });

  describe("a tagged folder's own plan, in the wizard", () => {
    const text = (t: ReturnType<typeof scriptedTerm>) => t.out.join("");
    /** Both folders tagged; app's plan updates aws_vpc.main's example_flag, classified as the engine says. */
    const tagged = async (classify: "unread" | "writing" | "state" | "novalue" | "mixed") => {
      const h = harness();
      const bin = join(h.base, "choudoufu");
      writeFileSync(bin, "");
      const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
      h.engine.bucketOk = true;
      h.engine.planIn = "app";
      h.engine.plan = classify === "mixed" ? "two" : "unread";
      h.engine.classify = classify;
      expect((await h.run([...MOVE, ...FILES], { env })).code).toBe(EXIT.apply);
      h.engine.stamped.add("app");
      h.engine.stamped.add("net");
      return { h, env, bin };
    };
    /** The person's yes runs the saved plan: the engine's next plan of app has no changes. */
    const applies = (h: ReturnType<typeof harness>, ran: { line: string; env: NodeJS.ProcessEnv }[]) => ({
      runLine: async (line: string, _cwd: string, e: NodeJS.ProcessEnv, on: (l: string) => void) => {
        ran.push({ line, env: e });
        on("Apply complete! Resources: 0 added, 1 changed, 0 destroyed.");
        h.engine.plan = "";
        return 0;
      },
      openUrl: () => undefined,
      copy: () => true,
    });

    it("planted secrets in the plan read and the engine's output read: walked through plan, show, classify and the publishing apply, no file left behind holds one", async () => {
      const plant = { output: "out-0000-planted-value", attr: "attr-0000-planted-value" };
      const h = harness({ plant });
      const bin = join(h.base, "choudoufu");
      writeFileSync(bin, "");
      const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), XDG_CONFIG_HOME: join(h.base, "config"), HOME: join(h.base, "home"), CHOUDOUFU_BIN: bin };
      h.engine.bucketOk = true;
      h.engine.planIn = "app";
      h.engine.plan = "unread";
      h.engine.classify = "unread";
      h.engine.outputs = { net: ["vpc_id"], app: ["conn"] };
      h.engine.published.add("conn");
      expect((await h.run([...MOVE, ...FILES], { env })).code).toBe(EXIT.apply);
      h.engine.stamped.add("app");
      h.engine.stamped.add("net");
      const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
      const t = scriptedTerm([{ line: "yes" }, "q"]);
      const w = await h.run(["--var", "token=s3cret"], { env, term: t, ...applies(h, ran) });
      // The walk read the plan, classified it and ran the publishing apply.
      expect(h.classified.length).toBeGreaterThan(0);
      expect(ran.length, text(t) + w.out + w.err).toBe(1);
      expect(h.calls.some((c) => c.args.includes("show"))).toBe(true);
      // Every outputs read, too, as the runner keeps it.
      const r = await h.run(["--status", "--json"], { env });
      expect(r.out + r.err).not.toContain(plant.output);
      expect(r.out + r.err).not.toContain(plant.attr);
      expect(text(t)).not.toContain(plant.attr);
      expect(plantedHits(h, [plant.output, plant.attr])).toEqual([]);
    });

    it("an update the engine proves keeps every value is said, asked nothing, and its saved plan runs at a typed yes with the folder's answers", async () => {
      const { h, env, bin } = await tagged("unread");
      // Without a terminal: no accept or keep, and the line is the person's.
      const plain = await h.run(["--var", "token=s3cret", ...FILES], { env });
      expect(plain.code).toBe(EXIT.apply);
      expect(plain.out).not.toContain("--answer changes.app.aws_vpc.main");
      expect(plain.out.replace(/\s+/g, " ")).toContain("app is tagged. Its plan updates 1 resource in place: aws_vpc.main. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time. The apply records its setting, so the next plan has no change for it.");
      expect(h.calls.filter((c) => c.args.includes("-classify-plan=-")).length).toBe(1);
      const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
      const t = scriptedTerm([{ line: "yes" }, "q"]);
      await h.run(["--var", "token=s3cret"], { env, term: t, ...applies(h, ran) });
      const out = text(t);
      const flat = out.replace(/\s+/g, " ");
      expect(flat).not.toContain("terraform apply changes aws_vpc.main");
      expect(flat).not.toContain("You run it yourself");
      expect(flat).toContain("This applies the plan. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
      expect(flat).toContain("s sets this folder aside.");
      expect(ran).toHaveLength(1);
      const home = h.engine.dryEnv.find((d) => d.root === "app")!.home;
      expect(ran[0]!.line).toMatch(new RegExp(`^cd app && CHOUDOUFU_DATA_HOME=${home.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} ${bin.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} apply -input=false \\S+plan\\.tfplan$`));
      expect(ran[0]!.env.TF_VAR_token).toBe("s3cret");
      expect(out).not.toContain("s3cret");
      // The plan after the apply has no changes: app's apply is not offered again, and the walk goes on to net.
      expect(flat.match(/This applies the plan\./g)).toHaveLength(1);
      expect(h.calls.filter((c) => c.cwd.endsWith("/app") && c.args.includes("plan")).length).toBeGreaterThanOrEqual(2);
    });

    for (const [kind, said] of [["state", "1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider."], ["novalue", "1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time."]] as const) {
      it(`the newer engine's ${kind === "state" ? "state-only" : "no-value-change"} update: said in its own sentence, asked nothing, and run at a typed yes; no screen says it writes nothing`, async () => {
        const { h, env } = await tagged(kind);
        const plain = await h.run(["--var", "token=s3cret", ...FILES], { env });
        expect(plain.code).toBe(EXIT.apply);
        expect(plain.out).not.toContain("--answer changes.app.aws_vpc.main");
        expect(plain.out.replace(/\s+/g, " ")).toContain(`app is tagged. Its plan updates 1 resource in place: aws_vpc.main. ${said}`);
        const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
        const t = scriptedTerm([{ line: "yes" }, "q"]);
        await h.run(["--var", "token=s3cret"], { env, term: t, ...applies(h, ran) });
        const flat = text(t).replace(/\s+/g, " ");
        expect(flat).toContain(`This applies the plan. ${said}`);
        expect(flat).toContain("Type yes");
        expect(ran).toHaveLength(1);
        for (const x of [plain.out, text(t)]) expect(x).not.toMatch(/writes? nothing|wrote nothing/);
      });
    }

    it("an update the engine says writes is asked accept or keep, naming its folder, then runs at a typed yes", async () => {
      const { h, env } = await tagged("writing");
      const plain = await h.run(["--var", "token=s3cret", ...FILES], { env });
      expect(plain.code).toBe(EXIT.hold);
      expect(plain.out).toContain("changes.app.aws_vpc.main=accept|keep");
      const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
      // Keep is the marked course; accept is picked by its number.
      const t = scriptedTerm(["2", { line: "yes" }, "q"]);
      await h.run(["--var", "token=s3cret"], { env, term: t, ...applies(h, ran) });
      const flat = text(t).replace(/\s+/g, " ");
      expect(flat).toContain("app: terraform apply changes aws_vpc.main: example_flag.");
      expect(flat).toContain("This changes 1 resource in your account: aws_vpc.main.");
      expect(ran).toHaveLength(1);
    });

    it("a plan with a writing update and one that keeps every value: the apply screen says both kinds, each with its count and sentence", async () => {
      const { h, env } = await tagged("mixed");
      const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
      const t = scriptedTerm(["2", { line: "yes" }, "q"]);
      await h.run(["--var", "token=s3cret"], { env, term: t, ...applies(h, ran) });
      const flat = text(t).replace(/\s+/g, " ");
      expect(flat).toContain("app: terraform apply changes aws_vpc.main: example_flag.");
      expect(flat).toContain("This changes 1 resource in your account: aws_vpc.main. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
      expect(ran).toHaveLength(1);
    });

    it("an apply that stops names the engine's error once, never offers the same line again, and its stop's marked course sets the folder aside", async () => {
      const { h, env } = await tagged("unread");
      const ran: string[] = [];
      // The engine stops as it does when the apply lacks a variable the plan was made with.
      const failing = {
        runLine: async (line: string, _cwd: string, _e: NodeJS.ProcessEnv, on: (l: string) => void) => {
          ran.push(line);
          for (const l of ["╷", "│ Error: No value for required variable", "│", '│   on variables.tf line 14:', '│   14: variable "daily_send_limits" {', "│", '│ The root module input variable "daily_send_limits" is not set, and has no', "│ default value.", "╵"]) on(l);
          return 1;
        },
        openUrl: () => undefined,
        copy: () => true,
      };
      // yes runs it and it stops; 2 checks again and the same stop comes back; Enter takes the marked course, set aside.
      const t = scriptedTerm([{ line: "yes" }, "2", "enter", "q"]);
      await h.run(["--var", "token=s3cret"], { env, term: t, ...failing });
      const out = text(t);
      const flat = out.replace(/\s+/g, " ");
      // Input closed: the line says so, and the engine's lines are the stop.
      expect(ran).toHaveLength(1);
      expect(ran[0]).toContain(" apply -input=false ");
      expect(flat).toContain("app: the apply stopped with exit 1. The engine asked for a value, and the wizard's run takes no input. The engine's lines:");
      expect(flat).toContain("Error: No value for required variable");
      // Each screen says it once.
      for (const screen of out.split("Cold Start").filter((x) => x.includes("the apply stopped"))) expect(screen.match(/No value for required variable/g)).toHaveLength(1);
      // The same line is never offered to run again, and the old "unchanged" note never shows.
      expect(flat).not.toContain("The folder's plan has not changed yet.");
      const afterStop = out.slice(out.indexOf("the apply stopped"));
      expect(afterStop).not.toContain("Type yes to run the apply.");
      // Set-aside is on every showing of the stop, marked; check again says it is of use after a change; stop here is there too.
      const stops = out.split("Cold Start").filter((x) => x.includes("the apply stopped"));
      expect(stops.length).toBeGreaterThanOrEqual(2);
      for (const screen of stops) {
        expect(screen).toContain("set app aside (recommended)");
        expect(screen).toContain("check again (once you changed something)");
        expect(screen).toContain("stop here");
      }
      // Set aside: the next screen is another folder's, and the apply never ran again.
      expect(out.slice(out.lastIndexOf("set app aside (recommended)"))).toContain("net");
      expect(ran).toHaveLength(1);
    });

    it("s sets the folder aside, and the other folders go on", async () => {
      const { h, env } = await tagged("unread");
      const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
      const t = scriptedTerm([{ line: "s" }, { line: "q" }]);
      await h.run(["--var", "token=s3cret"], { env, term: t, ...applies(h, ran) });
      const out = text(t);
      expect(out).toContain("app is set aside. behold goes on with the other folders.");
      // The next screen is net's, not app's apply.
      const after = out.slice(out.indexOf("app is set aside."));
      expect(after).toContain("net");
      expect(after).not.toContain("This applies the plan.");
      expect(ran).toHaveLength(0);
    });
  });

  it("runs a failed prepare or dry run again on the next invocation, once its cause is fixed", async () => {
    const h = harness();
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    const env = { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin };
    h.engine.bucketOk = true;
    h.engine.initFails = true;
    const count = (what: string) => h.calls.filter((c) => c.args.join(" ").includes(what)).length;
    let r = await h.run([...MOVE, ...FILES], { env });
    expect(r.code).toBe(EXIT.failed);
    expect(count("-no-color -ids=")).toBe(0);
    h.engine.initFails = false;
    h.engine.dryFails = true;
    r = await h.run(["--var", "token=s3cret", ...FILES], { env });
    expect(r.code).toBe(EXIT.failed);
    expect(count("init -input=false")).toBe(2);
    expect(count("-no-color -ids=")).toBe(1);
    // Nothing in the folder changed: the fix was outside it.
    h.engine.dryFails = false;
    r = await h.run(["--var", "token=s3cret", ...FILES], { env });
    expect(r.code).toBe(EXIT.apply);
    expect(count("-no-color -ids=")).toBe(2);
  });
});

describe("behold cold-start: the engine's classification of the plan it offers", () => {
  const go = async (kind: "quiet" | "writing" | "none" | "two", writing?: Record<string, unknown>) => {
    const h = harness({ classify: kind, writing });
    await h.run(FIRST);
    const r = await h.run(["--answer", "backend.app=write"]);
    return { h, r };
  };

  it("asks the engine once per plan, through a file it removes, and says the update that keeps every value", async () => {
    const { h, r } = await go("quiet");
    expect(r.code).toBe(EXIT.apply);
    expect(r.out).toContain("This line writes the state. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
    expect(h.classified.length).toBe(1);
    expect(h.classified[0]).toContain('"aws_vpc.main"');
    // The plan went on stdin: no classify file was ever in the cache.
    expect(h.calls.filter((c) => c.args.includes("-classify-plan=-")).length).toBe(1);
    expect(h.cacheFiles().some((f) => /classify-[0-9a-f]+\.json$/.test(f))).toBe(false);
    await h.run([]);
    expect(h.classified.length).toBe(1);
  });

  it("the newer engine's two lists in the state ending: a state-only update takes Enter with its sentence; a no-value-change update is the person's typed yes with its own; no screen says it writes nothing", async () => {
    const doc = (kind: "state" | "novalue") => (kind === "state" ? { ran: true, update: 1, quiet_updates: [{ address: "aws_vpc.main", classes: ["sensitivity_only"] }], no_value_change_updates: [], writing_updates: [] } : { ran: true, update: 1, quiet_updates: [], no_value_change_updates: [{ address: "aws_vpc.main", classes: ["merged_view_unchanged"], merged_view_unchanged: ["tags.team:tags_all"], attribute_classes: { "tags.team:tags_all": "merged_view_unchanged" }, reason: "tags.team is already in tags_all" }], writing_updates: [] });
    for (const [kind, said] of [["state", "1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider."], ["novalue", "1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time."]] as const) {
      const h = harness({ classify: "quiet", classifyPlan: doc(kind) });
      await h.run(FIRST);
      const r = await h.run(["--answer", "backend.app=write"]);
      expect(r.code, kind).toBe(EXIT.apply);
      expect(r.out).toContain(`This line writes the state. ${said}`);
      expect(r.out).not.toContain("changes.app.aws_vpc.main");
      expect(r.out).not.toMatch(/writes? nothing|wrote nothing/);
      // The wizard's offer: Enter for the state-only kind, a typed yes for the other.
      const st = (await h.json(["--status"])).doc;
      const app = st.folders.find((f: { unit: string }) => f.unit === "app");
      expect(app.state, kind).toMatch(/^ready to apply/);
      const u = { key: "app", dir: "app" } as never;
      const p = { counts: { import: 1, add: 0, change: 1, destroy: 0 }, allQuiet: kind === "state", quiet: [{ address: "aws_vpc.main", quietKind: kind }], quietLine: said, updates: [{ address: "aws_vpc.main" }] };
      expect(planOffer(p, "l", "p", 1, u)?.kind, kind).toBe(kind === "state" ? "imports" : "changes");
      // Done says the applied kind in its own past-tense sentence, and nowhere that an update wrote nothing.
      h.apply("app");
      await h.run(["--answer", "backend.net=write"]);
      h.apply("net");
      const done = await h.run([]);
      expect(done.code, done.out).toBe(EXIT.recovered);
      expect(done.out.replace(/\s+/g, " ")).toContain(kind === "state" ? "1 update changed how state marks a value's sensitivity; the apply recorded it in state and called no provider." : "1 update kept every value your live resources report; the provider still ran its update, so the cloud may have recorded a new modification time.");
      expect(done.out).not.toMatch(/(wrote|writes?) nothing|changed nothing/);
    }
  });

  it("holds an update the engine says writes, and names the attribute it writes", async () => {
    const { h, r } = await go("writing");
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("changes.app.aws_vpc.main=accept|keep");
    const a = await h.run(["--answer", "changes.app.aws_vpc.main=accept"]);
    expect(a.code).toBe(EXIT.apply);
    expect(a.out).toContain("It also writes to 1 resource in your account: aws_vpc.main (tags).");
  });

  it("offers keep beside accept for an update that writes, with the ignore edit shown first", async () => {
    const { r } = await go("writing");
    expect(r.out).toContain("--answer 'changes.app.aws_vpc.main=accept|keep'");
    expect(r.out).toContain("keep: The code ignores the setting, so terraform leaves the live value as it is.");
    expect(r.out).toContain("The edit for keep:");
    expect(r.out).toMatch(/\+\s+ignore_changes = \[tags\]/);
  });

  it("keeps the live value with the same ignore edit as a secret's: the next plan has no update and stays import-only", async () => {
    const { h } = await go("writing");
    const k = await h.run(["--answer", "changes.app.aws_vpc.main=keep"]);
    expect(k.err).toContain("Edited app/main.tf: aws_vpc.main ignores tags and keeps its live value. It plans again.");
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toMatch(/resource "aws_vpc" "main" \{[\s\S]*ignore_changes = \[tags\]/);
    expect(k.code).toBe(EXIT.apply);
    expect(k.out).not.toContain("changes.app.aws_vpc.main=");
    expect(k.out).toContain("This line writes the state. The plan changes nothing in your account.");
  });

  it("words an update the code did not ask for as the provider's, still accept or keep", async () => {
    const { h, r } = await go("writing", { unasked: ["tags"] });
    expect(r.code).toBe(EXIT.hold);
    expect(r.out.replace(/\s+/g, " ")).toContain("The plan updates aws_vpc.main (tags). The provider plans this; your code asks for no change.");
    expect(r.out).not.toContain("The apply sends the code's value: aws_vpc.main");
    expect(r.out).toContain("--answer 'changes.app.aws_vpc.main=accept|keep'");
    const a = await h.run(["--answer", "changes.app.aws_vpc.main=accept"]);
    expect(a.code).toBe(EXIT.apply);
    expect(a.out).toContain("It also writes to 1 resource in your account: aws_vpc.main (tags).");
  });

  it("words a schema default filling a null the same way, and it still holds for an answer and writes", async () => {
    // An engine that sends the class and no unasked list: the class says it is the provider's default throughout.
    const { h, r } = await go("writing", { class: "default_fills_null", default_filled: ["tags"], sensitive: [] });
    expect(r.code).toBe(EXIT.hold);
    expect(r.out.replace(/\s+/g, " ")).toContain("The plan updates aws_vpc.main (tags). The provider plans this; your code asks for no change.");
    const a = await h.run(["--answer", "changes.app.aws_vpc.main=accept"]);
    expect(a.code).toBe(EXIT.apply);
    expect(a.out).toContain("It also writes to 1 resource in your account: aws_vpc.main (tags).");
  });

  it("names which attributes the code sets and which the provider plans", async () => {
    const { r } = await go("writing", { attributes: ["tags", "enable_dns_support"], unasked: ["enable_dns_support"] });
    expect(r.out.replace(/\s+/g, " ")).toContain("The plan updates aws_vpc.main. Your code sets tags; the provider plans enable_dns_support.");
  });

  it("takes accept and keep per update in one plan: the kept one goes, the accepted one is written", async () => {
    const { h, r } = await go("two");
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("--answer 'changes.app.aws_vpc.main=accept|keep'");
    expect(r.out).toContain("--answer 'changes.app.aws_subnet.a=accept|keep'");
    const a = await h.run(["--answer", "changes.app.aws_vpc.main=keep", "--answer", "changes.app.aws_subnet.a=accept"]);
    expect(readFileSync(join(h.dir, "app", "main.tf"), "utf8")).toContain("ignore_changes = [tags]");
    expect(readFileSync(join(h.dir, "app", "subnet.tf"), "utf8")).not.toContain("ignore_changes");
    expect(a.code).toBe(EXIT.apply);
    expect(a.out).toContain("It also writes to 1 resource in your account: aws_subnet.a (tags).");
  });

  it("keeps today's behaviour when the engine gives no classification", async () => {
    const { r } = await go("none");
    expect(r.out).not.toContain("keeps every value your live resources report");
    expect(r.out).not.toContain("It also writes to");
  });
});

describe("behold cold-start: a live secret the apply would overwrite", () => {
  const CODE = "overwrite.app.aws_ssm_parameter.k";

  it("holds it under its own code, which no answer to changes.* reaches, and lets it through only on overwrite", async () => {
    const h = harness({ overwrite: true });
    await h.run(FIRST);
    let r = await h.run(["--answer", "backend.app=write"]);
    expect(r.code).toBe(EXIT.hold);
    // The code's own value, no rotation: lost only if the live one differs.
    expect(r.out).toContain("The apply writes the code's value to value of aws_ssm_parameter.k. A live value that differs is replaced.");
    expect(r.out).toContain("The secret attribute: value.");
    expect(r.out).toContain(`Answer: --answer '${CODE}=keep|overwrite'`);
    expect(r.out).not.toMatch(/LIVE-SECRET-1|NEW-SECRET-2/);
    expect(r.out).not.toMatch(/The live value differs from the code/);
    r = await h.run(["--answer", "changes.app.aws_ssm_parameter.k=accept"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain(`--answer '${CODE}=`);
    expect(r.out).toContain("These answers matched no question on this run: changes.app.aws_ssm_parameter.k.");
    r = await h.run(["--answer", `${CODE}=overwrite`]);
    expect(r.out).not.toContain(`--answer '${CODE}=`);
    expect(JSON.stringify(h.cacheFiles().map((f) => readFileSync(f, "utf8")))).not.toMatch(/LIVE-SECRET-1|NEW-SECRET-2/);
    const guide = h.posts.filter((p) => p.path === "/api/cold-start/guide" && p.body.accepted).pop()!;
    expect(guide.body.accepted).toMatchObject({ changes: [{ address: "aws_ssm_parameter.k", attributes: ["value"], kind: "overwrite" }] });
  });

  it("keeps the live value with the ignore edit, and plans again", async () => {
    const h = harness({ overwrite: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.app=write"]);
    const r = await h.run(["--answer", `${CODE}=keep`]);
    expect(readFileSync(join(h.dir, "app", "key.tf"), "utf8")).toMatch(/ignore_changes\s*=\s*\[\s*value\s*\]/);
    expect(r.out).not.toContain(`--answer '${CODE}=`);
  });
});

describe("behold cold-start: the questions a person pastes answers to", () => {
  it("quotes every answer, asks a folder's matches at once, parents first, and matches the folder again once for them all", async () => {
    const ROLE = 'aws_iam_role.this["a"]';
    const h = harness({
      report: {
        net: (hand) => ({
          ambiguous: [
            { address: ROLE, type: "aws_iam_role", reason: "two match", candidates: [cand(ROLE, "role-x", { listedType: "AWS::IAM::Role" }), cand(ROLE, "role-y", { listedType: "AWS::IAM::Role" })] },
            { address: "aws_route_table.public", type: "aws_route_table", reason: "one", candidates: [cand("aws_route_table.public", "rtb-0abc")] },
          ],
          unmatched: hand.some((x) => x.id === "rtb-0abc_0.0.0.0/0") ? [] : [{ address: "aws_route.internet", type: "aws_route", reason: "aws_route.internet's import id is built from aws_route_table.public, and not every one of them is paired, so the id cannot be rendered.", candidates: [] }],
        }),
      },
    });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain(`Answer: --answer 'match.net.${ROLE}=<n>'`);
    expect(r.out).toContain("2 questions for net:");
    expect(r.out).toContain("rtb-0abc");
    // The route waits for its route table: named, not asked.
    expect(r.out).not.toContain("Answer: --answer match.net.aws_route.internet");
    expect(r.out).toContain("1 more in net wait for these");
    // One line answers both; every word is safe to paste in zsh.
    // No candidate is the engine's one with a name that carries the code's: leaving each out is the marked answer.
    expect(pasted(r.out)).toEqual(["--answer", `match.net.${ROLE}=out`, "--answer", "match.net.aws_route_table.public=out"]);
    const before = h.calls.filter((c) => c.args.some((a) => a.startsWith("-pair-out=")) && c.cwd.endsWith("/net")).length;
    r = await h.run(["--answer", `match.net.${ROLE}=2`, "--answer", "match.net.aws_route_table.public=1"]);
    expect(h.calls.filter((c) => c.args.some((a) => a.startsWith("-pair-out=")) && c.cwd.endsWith("/net")).length).toBe(before + 1);
    expect(r.out).not.toContain("matched no question");
    // Now the route: its parent's id, the form of its own, and the read-only line that shows the parts.
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("aws_route.internet matches nothing listed.");
    expect(r.out).toContain("aws_route_table.public is rtb-0abc");
    expect(r.out).toContain("Its import id has the form <route table id>_<destination CIDR>.");
    expect(r.out).toContain("aws ec2 describe-route-tables --region us-east-1 --query 'RouteTables[].[RouteTableId,Routes[].DestinationCidrBlock]'");
    expect(r.out).toContain("Answer: --answer 'match.net.aws_route.internet=id:<import id>'");
    r = await h.run(["--answer", "match.net.aws_route.internet=id:rtb-0abc_0.0.0.0/0"]);
    expect(r.out).toContain("--answer backend.app=write");
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).toContain('"id":"rtb-0abc_0.0.0.0/0"');
  });

  it("recommends one candidate whose name carries the code's name, and writes nothing without an answer", async () => {
    const Q = 'aws_sqs_queue.outbox["email"]';
    const h = harness({ report: { net: () => ({ ambiguous: [{ address: Q, type: "aws_sqs_queue", reason: "one", candidates: [cand(Q, "qfl-prod-outbox-email", { listedType: "AWS::SQS::Queue" })] }] }) } });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain('1: qfl-prod-outbox-email (recommended: the one candidate, and its name carries "email")');
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).not.toContain("qfl-prod-outbox-email");
    // The one line is pre-filled with its number.
    const argv = pasted(r.out);
    expect(argv).toEqual(["--answer", `match.net.${Q}=1`]);
    r = await h.run(argv);
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).toContain("qfl-prod-outbox-email");
    expect(r.out).toContain("--answer backend.app=write");
  });

  it("stops at Match for a resource whose kind the listing could not read, names the kind and the permission, and lists again on the next run", async () => {
    const Q = "aws_sqs_queue.jobs";
    let readable = false;
    const h = harness({
      report: {
        net: () =>
          readable
            ? { ambiguous: [{ address: Q, type: "aws_sqs_queue", reason: "one", candidates: [cand(Q, "qfl-jobs", { listedType: "AWS::SQS::Queue" })] }] }
            : { cannot_tell: [{ address: Q, type: "aws_sqs_queue", kinds: ["AWS::SQS::Queue"], reason: "The listing tried and did not observe AWS::SQS::Queue." }], unobserved_kinds: [{ listed_type: "AWS::SQS::Queue", location: "us-east-1", verdict: "denied", detail: "AccessDenied: sqs:ListQueues" }] },
      },
    });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.fix);
    expect(r.out).toContain("aws_sqs_queue.jobs: the listing could not read AWS::SQS::Queue in us-east-1 (AccessDenied: sqs:ListQueues). behold cannot tell whether it exists.");
    expect(r.out).toContain("Give the AWS sign-in read access to every service the code uses (the ReadOnlyAccess policy covers them). Then run behold cold-start again: it lists and matches again.");
    // Never offered as unmatched, left out or set aside, and nothing planned.
    expect(r.out).not.toMatch(/match\.net\.aws_sqs_queue\.jobs|leave-out\.net|set-aside\.net/);
    expect(h.posts.filter((p) => p.path === "/api/cold-start/run").map((p) => p.body.run)).not.toContain("tfplan");
    // The sign-in can read it now: the next run lists again and matches again.
    readable = true;
    const lists = () => h.posts.filter((p) => p.path === "/api/cold-start/run" && p.body.run === "list").length;
    const before = lists();
    r = await h.run([]);
    expect(lists()).toBe(before + 1);
    expect(r.out).toContain(`--answer match.net.${Q}=1`);
  });

  it("says another owner's tag at the first question about it, and recommends leaving it out", async () => {
    const SUB = 'aws_subnet.this["b"]';
    const h = harness({
      report: {
        net: () => ({
          estate: "net",
          ambiguous: [{ address: SUB, type: "aws_subnet", reason: "one", candidates: [cand(SUB, "subnet-0b", { owner: "run11-network", tags: { Name: "qfl-prod-b", "tofu-estate": "run11-network" } })] }],
          unmatched: [{ address: 'aws_subnet.this["c"]', type: "aws_subnet", reason: "nothing", candidates: [] }],
          unclaimed: [{ type: "aws_subnet", id: "subnet-0c", name: "qfl-prod-c", owner: "run11-network", tags: { "tofu-estate": "run11-network", "tofu-address": "aws_subnet.this:c" } }],
        }),
      },
    });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain(`1. ${SUB} carries another owner's tag: tofu-estate = "run11-network" on subnet-0b.`);
    expect(r.out).toContain(`2. aws_subnet.this["c"] carries another owner's tag: tofu-estate = "run11-network" on qfl-prod-c.`);
    expect(r.out).toContain("out: Leave it out: it stays out of the state (recommended)");
    expect(r.out).not.toMatch(/estate"|adoption|step \d/);
    const argv = pasted(r.out);
    expect(argv).toEqual(["--answer", `match.net.${SUB}=out`, "--answer", 'match.net.aws_subnet.this["c"]=out']);
    r = await h.run(argv);
    expect(r.out).not.toContain("carries another owner's tag");
    expect(r.out).toContain("--answer backend.app=write");
  });
});

describe("behold cold-start: what the next run keeps", () => {
  it("the printed line never loses a value: plain values are kept, a secret is named in the line", async () => {
    const h = harness({ needs: { app: [{ name: "token", secret: true }], net: [{ name: "vpc_cidr" }] } });
    // The code marks token sensitive: its value is never kept, even when it is given before any check names it.
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "token" {\n  type      = string\n  sensitive = true\n}\n');
    let r = await h.run([...FIRST, "--var", "vpc_cidr=10.42.0.0/16", "--var", "token=SEKRET-42"]);
    expect(r.code).toBe(EXIT.hold);
    const argv = pasted(r.out);
    // A secret is never a flag: one export line, set in the shell first.
    expect(argv).toEqual(["--answer", "backend.app=write"]);
    expect(r.out).toContain("Set this secret in this shell first. behold keeps no secret on disk. The wizard asks each with the echo off and keeps it in memory only.\n  export TF_VAR_token=<value>\n");
    expect(r.out).not.toMatch(/--var '?token=/);
    r = await h.run(argv, { env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), TF_VAR_token: "SEKRET-42" } });
    expect(r.out).not.toMatch(/Pass (token|vpc_cidr) again|needs a value for vpc_cidr/);
    expect(r.code).toBe(EXIT.apply);
    // The plain value is kept for the next run; the secret is not.
    const kept = h.cacheFiles().map((f) => readFileSync(f, "utf8")).join("\n");
    expect(kept).toContain("10.42.0.0/16");
    expect(kept).not.toContain("SEKRET-42");
    // A secret set in the environment needs no flag.
    r = await h.run(OLD, { env: { PATH: "", XDG_DATA_HOME: join(h.base, "data"), TF_VAR_token: "SEKRET-42" } });
    expect(r.code).toBe(EXIT.apply);
  });

  it("goes on when every answer is given on the first run", async () => {
    const h = harness({ needs: { app: [{ name: "token", secret: true }] } });
    const r = await h.run([...FIRST, "--answer", "value.app.token=SEKRET-42"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).not.toContain("needs the secret value of token");
    expect(r.out).toContain("--answer backend.app=write");
  });

  it("says which ending it took, and how to take the other", async () => {
    const h = harness();
    const r = await h.run(FIRST.filter((x) => x !== "--state" && x !== "local"));
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain("--state local");
    expect(r.out).toContain("To move to a new backend instead: --ending stateless.");
  });

  it("shows a module edit's diff in the question, before the answer writes it", async () => {
    const h = harness({ module: true });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("This edit points its source at the copy:");
    expect(r.out).toMatch(/\+\s+source\s+= "\.\.\/modules\/queue"/);
    expect(readFileSync(join(h.dir, "app", "mod.tf"), "utf8")).toContain("app.terraform.io");
    r = await h.run(["--answer", "module.app.queue=use-copy"]);
    expect(readFileSync(join(h.dir, "app", "mod.tf"), "utf8")).toContain("../modules/queue");
  });
});

describe("behold cold-start: the reader's words", () => {
  it("names the steps as the page and the browser do", () => {
    expect(stepWords("Correct each match in step 4. Step 2 comes first: list the account.")).toBe("Correct each match in the Match step. The List step comes first: list the account.");
  });

  it("says another owner's tag where the tool refused a resource, with no word the reader was not given", () => {
    const line = ownerWords('aws_iam_role.this["a"]: The live object carries tofu-estate = "run11-identity": another estate owns it, and adoption never takes another estate\'s resource. Nothing was written.');
    expect(line).toBe('aws_iam_role.this["a"]: It carries another owner\'s tag: tofu-estate = "run11-identity". behold imports nothing another owner tagged.');
    expect(line).not.toMatch(/estate own|adoption/);
  });

  it("quotes what a shell would expand, and nothing else", () => {
    expect(answerFlag("backend.app", "write")).toBe("--answer backend.app=write");
    expect(answerFlag('match.identity.aws_iam_role.this["flow-logs"]', "1")).toBe(`--answer 'match.identity.aws_iam_role.this["flow-logs"]=1'`);
    expect(varFlag("vpc_cidr", "10.42.0.0/16")).toBe("--var vpc_cidr=10.42.0.0/16");
    expect(varFlag("name", "it's here")).toBe(`--var 'name=it'\\''s here'`);
  });
});

describe("behold cold-start: progress, time and the table", () => {
  it("says how long a long step takes, on stderr, and keeps stdout for the answer", async () => {
    const h = harness();
    const r = await h.run(FIRST);
    expect(r.err).toContain("Listing the account. About 10 seconds.");
    expect(r.err).toMatch(/Matching 2 folders\. About \d+ seconds\./);
    expect(r.err).toMatch(/List the account\.\.\./);
    expect(r.out).not.toMatch(/done in|Listing the account|Matching|\.\.\.\n/);
    // The next time a step runs, the time comes from how long it took here: these took under a second.
    const again = await h.run(["--answer", "backend.app=write"]);
    expect(again.err).not.toMatch(/About \d+/);
  });

  it("reads the repository and the graph again only when a file changed or a listing ran", async () => {
    const h = harness();
    const base = h.io().intercept!;
    let rebuilds = 0;
    const r = await h.run(FIRST, { intercept: (p, i) => ((p.includes("rebuild=1") ? rebuilds++ : 0), base(p, i)) });
    const runs = h.posts.filter((p) => p.path === "/api/cold-start/run").length;
    expect(r.code).toBe(EXIT.hold);
    expect(rebuilds).toBeGreaterThan(0);
    expect(rebuilds).toBeLessThan(runs);
    const p0 = projectPrint(h.dir);
    expect(projectPrint(h.dir)).toBe(p0);
    writeFileSync(join(h.dir, "app", "extra.tf"), "# x\n");
    expect(projectPrint(h.dir)).not.toBe(p0);
  });

  it("names what a folder waits for from the first table on, before any question about it", async () => {
    const h = harness({ reads: true });
    const r = await h.run([]);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toMatch(/app\s+not checked\n\s+This folder reads values from net; finish net first\./);
    expect(r.out).not.toMatch(/settle|\bhold\b/);
  });

  it("reads a generated value back when an older build put its note above the imports header, and says what to do when a read fails", async () => {
    const h = harness({ secret: "s3cret-value" });
    await h.run(FIRST);
    let r = await h.run(["--answer", "backend.app=write"]);
    expect(r.out).toContain("generated.app.random_password.w=");
    // The file as the earlier build left it: behold's note first.
    const f = join(h.dir, "app", "imports.tf");
    const text = readFileSync(f, "utf8").replace(`${IMPORTS_NOTE}\n`, "");
    writeFileSync(f, `${IMPORTS_NOTE}\n${text}`);
    r = await h.run(["--answer", "generated.app.random_password.w=import"]);
    expect(r.code).not.toBe(EXIT.fix);
    expect(readFileSync(f, "utf8").startsWith(IMPORTS_HEADER)).toBe(true);
    expect(r.out + r.err).not.toContain("s3cret-value");
    // A file the engine does not know as its own: the read fails, and the stop says what to do next.
    const h2 = harness({ secret: "s3cret-value" });
    await h2.run(FIRST);
    await h2.run(["--answer", "backend.app=write"]);
    const f2 = join(h2.dir, "app", "imports.tf");
    writeFileSync(f2, `# hand edited\n${readFileSync(f2, "utf8")}`);
    r = await h2.run(["--answer", "generated.app.random_password.w=import"]);
    expect(r.code).toBe(EXIT.fix);
    expect(r.out).toContain("behold could not read the value of random_password.w back from aws_ssm_parameter.p.");
    expect(r.out).toContain("Leave it out of the state (--answer generated.app.random_password.w=out), or give its value with --var 'import_random_password_w=<value>'.");
    r = await h2.run([]);
    expect(r.out).toContain("generated.app.random_password.w=");
  });

  it("drops the wait note once the folders it names are in state", async () => {
    const h = harness({ reads: true });
    await h.run(FIRST);
    await h.run(["--answer", "backend.net=write", ...OLD]);
    h.apply("net");
    let r = await h.json([]);
    let app = r.doc.folders.find((f: { unit: string }) => f.unit === "app");
    // The repoint is asked after the backend edit: the table does not announce it ahead.
    expect(app.hold).toBeUndefined();
    let x = await h.run(["--answer", "backend.app=write"]);
    x = await h.run(pasted(x.out));
    r = await h.json([]);
    app = r.doc.folders.find((f: { unit: string }) => f.unit === "app");
    // net is in state and the read points at it: nothing is left to wait for.
    expect(app.hold).toBeUndefined();
    h.apply("app");
    r = await h.json([]);
    for (const f of r.doc.folders) expect(f.hold, f.unit).toBeUndefined();
  });

  it("--status in a later process reads a plan made with answers as of its files: an applied folder is in state there too, and the wizard still plans again", async () => {
    const h = harness({ needs: { app: [{ name: "zone_label" }] } });
    await h.run([...FIRST, "--var", "zone_label=a"]);
    await h.run(["--answer", "backend.net=write", "--answer", "backend.app=write", ...OLD]);
    h.apply("app");
    await h.run([]);
    const inState = async () => (await h.json(["--status"])).doc.folders.find((f: { unit: string }) => f.unit === "app").state;
    expect(await inState()).toBe("in state");
    // A later process holds none of the answers the plans were handed.
    forgetPlanAnswers();
    expect(await inState()).toBe("in state");
    // The wizard of that process plans app again, with its answers.
    const plans = () => h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app")).length;
    const p0 = plans();
    await h.run([]);
    expect(plans()).toBeGreaterThan(p0);
  });

  it("a check run before the folder's init, whose engine refuses its types for want of a provider schema, builds no question: only its hosted findings are read, and the walk reaches the plan", async () => {
    const h = harness({ checkBeforeInit: true });
    await h.run(FIRST);
    const r = await h.run(["--answer", "backend.net=write", "--answer", "backend.app=write", ...OLD]);
    const checks = h.calls.filter((c) => c.args.includes("live-check"));
    const inits = h.calls.filter((c) => c.args.includes("init"));
    expect(checks.length).toBeGreaterThan(0);
    // The checks ran before any init: their documents carry the refusal.
    if (inits.length) expect(h.calls.indexOf(checks[0]!)).toBeLessThan(h.calls.indexOf(inits[0]!));
    expect(r.out + r.err).not.toMatch(/unadmitted|admission table|identity schema/i);
    const doc = (await h.json(["--status"])).doc;
    expect(doc.steps.find((x: { id: string }) => x.id === "check").done).toBe(true);
    expect(doc.folders.find((f: { unit: string }) => f.unit === "app").state).toMatch(/^ready to apply/);
  });

  it("--help shows one stop of each kind, by its exit status", () => {
    const examples = USAGE.split("One stop of each kind")[1]!;
    for (const code of [0, 1, 2, 3, 4, 5]) expect(examples).toMatch(new RegExp(`^  ${code}  `, "m"));
    expect(USAGE).toContain("Progress goes to stderr. The answer goes to stdout, so > file keeps only it.");
  });
});

describe("behold cold-start: a plan that succeeded", () => {
  it("is never called stopped: one more plan, then what behold cannot read, said as it is", async () => {
    const h = harness({ planUnread: ["app"] });
    await h.run(FIRST);
    const r = await h.run(["--answer", "backend.net=write", "--answer", "backend.app=write", ...OLD]);
    expect(r.out).not.toMatch(/terraform plan of \S+ stopped/);
    expect(r.out).toContain("terraform plan of app finished, and behold cannot read it as a plan of the code as it is now.");
    expect(h.calls.filter((c) => c.args[0] === "plan" && c.cwd.endsWith("/app"))).toHaveLength(2);
  });
});

describe("behold cold-start: a folder deployed twice, through Done", () => {
  it("never takes its own imports file for one deployment as an edit of the other: prod applied, stage imported and applied, Done, and resumed twice", async () => {
    const h = harness({ deploy: true });
    let argv = FIRST;
    const outs: string[] = [];
    let applied = 0;
    for (let i = 0; i < 20; i++) {
      const r = await h.run(argv);
      outs.push(r.out);
      expect(r.out, r.out).not.toContain("is still in app");
      expect(r.out, r.out).not.toMatch(/terraform plan of .* stopped/);
      if (r.code === EXIT.recovered) break;
      if (r.code === EXIT.apply) {
        const m = /cd (\w+) && \S*terraform apply(?: -var-file=(\w+)\.tfvars)?$/m.exec(r.out)!;
        expect(m, r.out).toBeTruthy();
        // The person's apply: the deployment's own local state appears.
        h.apply(m[1]!, m[2] ?? "");
        applied++;
        argv = [];
        continue;
      }
      argv = pasted(r.out);
    }
    expect(outs.at(-1)).toContain("Recovered.");
    expect(applied).toBe(3);
    // Each deployment planned twice: once to apply, once to see no changes. Neither is planned again for the other's imports file.
    const plans = (d: string) => h.calls.filter((c) => c.args[0] === "plan" && c.args.includes(`-var-file=${d}.tfvars`)).length;
    expect([plans("prod"), plans("stage")]).toEqual([2, 2]);
    expect(existsSync(join(h.dir, "app", "terraform.prod.tfstate")) && existsSync(join(h.dir, "app", "terraform.stage.tfstate"))).toBe(true);
    // Resumed twice: Done each time, nothing planned again, nothing written again.
    const before = h.calls.length;
    for (let k = 0; k < 2; k++) {
      const r = await h.run([]);
      expect(r.code, r.out).toBe(EXIT.recovered);
      expect(r.out).not.toContain("is still in app");
    }
    expect(h.calls.slice(before).filter((c) => c.args.includes("plan") || c.args.some((a) => a.startsWith("-imports-out=")))).toEqual([]);
  });
});

describe("behold cold-start: the walk's prod loop", () => {
  it("resumed after the prod apply while stage's imports file is in the folder: prod is not planned again and nothing calls stage's file someone else's", async () => {
    const h = harness({ deploy: true });
    let r = await h.run(FIRST);
    for (let k = 0; k < 4 && r.code !== EXIT.apply; k++) r = await h.run(pasted(r.out));
    expect(r.code, r.out).toBe(EXIT.apply);
    expect(r.out).toContain("cd app && terraform apply -var-file=prod.tfvars");
    h.apply("app", "prod");
    // The pass after the apply: prod's no-changes plan takes imports.prod.tf back, stage's imports are written and stage is planned.
    r = await h.run([]);
    expect(r.code, r.out).toBe(EXIT.apply);
    expect(r.out).toContain("cd app && terraform apply -var-file=stage.tfvars");
    expect(existsSync(join(h.dir, "app", "imports.stage.tf"))).toBe(true);
    expect(existsSync(join(h.dir, "app", "imports.prod.tf"))).toBe(false);
    const plans = (d: string) => h.calls.filter((c) => c.args[0] === "plan" && c.args.includes(`-var-file=${d}.tfvars`)).length;
    const was = [plans("prod"), plans("stage")];
    // Resumed with stage's imports present and its apply not run: the same apply, nothing planned again.
    for (let k = 0; k < 2; k++) {
      r = await h.run([]);
      expect(r.code, r.out).toBe(EXIT.apply);
      expect(r.out).toContain("cd app && terraform apply -var-file=stage.tfvars");
      expect(r.out).not.toContain("is still in app");
      expect(r.out).not.toMatch(/terraform plan of .* stopped/);
    }
    expect([plans("prod"), plans("stage")]).toEqual(was);
  });
});

describe("behold cold-start: several edits of one file in one run", () => {
  it("writes two module edits of one file in turn: the second is held to its own diff, not to the file before the first", async () => {
    const h = harness({ module: "two" });
    let r = await h.run(FIRST);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("module.app.orders_queue=use-copy");
    expect(r.out).toContain("module.app.shipments_queue=use-copy");
    r = await h.run(pasted(r.out));
    expect(r.out).not.toContain("The file changed since the diff was shown");
    const mod = readFileSync(join(h.dir, "app", "mod.tf"), "utf8");
    expect(mod.match(/source\s+= "\.\.\/modules\/queue"/g)).toHaveLength(2);
    expect(mod).not.toContain("app.terraform.io");
  });

  it("still stops when someone else changed the file between the diff shown and the write", async () => {
    const h = harness({ module: "two" });
    const argv = pasted((await h.run(FIRST)).out);
    // Someone edits the second call while the run writes the first: its diff is no longer the one shown.
    const f = join(h.dir, "app", "mod.tf");
    const base = h.io().intercept!;
    let asked = 0;
    const r = await h.run(argv, {
      intercept: (p, i) => {
        if (p.startsWith("/api/cold-start/module-edit?") && p.includes("shipments_queue") && ++asked === 2) writeFileSync(f, readFileSync(f, "utf8").replace('version = "1.0.0"', 'version = "1.1.0"'));
        return base(p, i);
      },
    });
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("The file changed since the diff was shown. Run behold cold-start again to see the new one.");
    expect(readFileSync(f, "utf8")).toContain('version = "1.1.0"');
  });

  it("writes a backend edit and a repoint of one file in one run", async () => {
    const h = harness({ reads: "main" });
    let r = await h.run(FIRST);
    expect(r.out).toContain("--answer backend.net=write");
    r = await h.run(["--answer", "backend.net=write", ...OLD]);
    expect(r.code).toBe(EXIT.apply);
    h.apply("net");
    r = await h.run(["--answer", "backend.app=write", "--answer", "repoint.app.data.terraform_remote_state.net=write"]);
    expect(r.out).not.toContain("The file changed since the diff was shown");
    expect(r.out).not.toContain("matched no question");
    const main = readFileSync(join(h.dir, "app", "main.tf"), "utf8");
    expect(main).toContain('backend "local" {}');
    expect(main).not.toMatch(/backend = "remote"/);
  });

  it("keeps a folder in state counted while a repointed folder goes back to Match", async () => {
    const h = harness({ reads: "main" });
    await h.run(FIRST);
    await h.run(["--answer", "backend.net=write", ...OLD]);
    h.apply("net");
    await h.run(["--answer", "backend.app=write", "--answer", "repoint.app.data.terraform_remote_state.net=write"]);
    // app is matched again: its pairs file holds fewer lines than its report.
    writeFileSync(join(h.dir, "app", "pairs.jsonl"), "");
    const base = h.io().intercept!;
    const r = await h.json([], { intercept: (p, i) => (p.startsWith("/api/cold-start/run") && i && String(i.body).includes('"pair"') ? Response.json({ error: "held for the test" }, { status: 409 }) : base(p, i)) });
    expect(r.doc.steps.find((x: { id: string }) => x.id === "pair").done).toBe(false);
    const net = r.doc.folders.find((f: { unit: string }) => f.unit === "net");
    expect(net.done).toBe(true);
    expect(net.state).toBe("in state");
  });
});
