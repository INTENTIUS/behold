// behold cold-start, the guide in a terminal: secrets, updates and terraform init.
// The harness is src/cold-start-cli-fixture.ts. Nothing here runs a tool or reads a cloud.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./server.ts";
import { coldStartPage } from "../web/cold-start-page.js";
import { EXIT, type ColdStartCliIO } from "./cold-start-cli.ts";
import { diffIndexVersions } from "@intentius/chant/lifecycle/index-diff";
import { forgetPlanAnswers, engineInstallDir, defaultGit, type ResolveTool } from "./cold-start-run.ts";
import { ACCT, resolveOk, Opts, allFilesUnder, plantedHits, harness, recovered, FIRST, autoTerm, applyRunner } from "./cold-start-cli-fixture.ts";

describe("behold cold-start: a writing update of tags", () => {
  it("in the wizard: the classify output names only tags, so accept is marked, Enter takes it, and the screen says the apply changes metadata only", async () => {
    const h = harness({ classify: "writing" });
    const seen: string[] = [];
    const t = autoTerm(80, (x) => {
      if (!/terraform apply changes aws_vpc\.main/.test(x)) return undefined;
      seen.push(x);
      return "enter";
    });
    await h.run(FIRST, { term: t as never, ...applyRunner(h) }).catch(() => undefined);
    expect(seen.length, t.screens().slice(-2).join("\n=====\n")).toBe(1);
    const screen = seen[0]!;
    expect(screen).toMatch(/^›.*accept.*\(recommended\)/im);
    const flat = screen.replace(/\s+/g, " ");
    expect(flat).toContain("The plan names only tags, labels or annotations. The apply changes them and nothing the resource runs.");
    expect(flat).toContain("accept: The apply sends the code's value. The provider writes the new metadata. Nothing built or deployed from the resource runs again.");
    expect(flat).toContain("keep: The code ignores the setting");
    // Enter took accept: no ignore was written into the code.
    const code = readdirSync(join(h.dir, "app")).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(h.dir, "app", f), "utf8")).join("\n");
    expect(code).not.toMatch(/ignore_changes/);
  });
});

describe("behold cold-start: an update that only changes how state marks a value as sensitive", () => {
  // app's vpc: the plan updates it, every value the same before and after, one attribute newly marked sensitive.
  const show = (root: string, cwd: string) =>
    root !== "app" || existsSync(join(cwd, "terraform.tfstate"))
      ? undefined
      : { resource_changes: [{ address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "vpc-app" }, before: { id: "vpc-app", access_key: "k" }, after: { id: "vpc-app", access_key: "k" }, after_unknown: {}, before_sensitive: {}, after_sensitive: { access_key: true } } }] };
  it("in the wizard: said as its kind at Choose, on the apply screen and on Done, with no accept, no change counted, and the report agreeing", async () => {
    // The engine's classification as the walk had it: a quiet update whose class names the attribute as never read back.
    const h = harness({ show, classifyPlan: { ran: true, update: 1, quiet_updates: [{ address: "aws_vpc.main", classes: ["unread_only"], unread_only: ["access_key"], attribute_classes: { access_key: "unread_only" } }] } });
    // A second listing with nothing new: the report's closing section is drawn.
    const listing = (stamp: string) => ({ index: "v1", stamp: { scopeKey: `cloud/aws/${ACCT}/d`, observedAt: stamp, digest: stamp }, coverage: [{ listedType: "AWS::EC2::VPC", location: "us-east-1", verdict: "listed" }], graph: { nodes: [{ id: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-app`, kind: "aws", listedType: "AWS::EC2::VPC", location: "us-east-1", physicalId: "vpc-app", attrs: { name: "vpc-app" } }], edges: [] } });
    const answer = { diff: diffIndexVersions(listing("2026-01-01T01:00:00Z") as never, listing("2026-01-01T03:00:00Z") as never), tagChanges: [], owners: {}, madeBy: {} };
    const base = h.io().intercept!;
    const intercept: ColdStartCliIO["intercept"] = (path, init) => (path.split("?")[0] === "/api/graphdb/index-diff" ? Response.json(answer) : base(path, init));
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, intercept, ...applyRunner(h) });
    const screens = t.screens();
    const all = screens.join("\n=====\n");
    expect(r.code, screens.slice(-2).join("\n=====\n")).toBe(EXIT.recovered);
    expect(all).not.toContain("settings the plan does not name");
    expect(all).not.toMatch(/terraform apply changes aws_vpc\.main/);
    expect(all).not.toMatch(/changes 1 resource in your account/);
    const flat = all.replace(/\s+/g, " ");
    expect(flat).toContain("1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider.");
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(done).not.toContain("Changed in place");
    expect(done).not.toMatch(/The applies changed/);
    expect(done).not.toContain("()");
    const io = h.io();
    const app = createApp({ projectDir: h.dir, port: 0, coldStartRun: { env: io.env, ...io.coldStartRun } });
    const get = async (p: string) => (await app.request(`http://127.0.0.1${p}`)).json();
    const html: string = coldStartPage({ files: await get("/api/cold-start"), graph: await get("/api/graphdb"), diff: answer, run: await get("/api/cold-start/facts"), ending: "state" }, "2026-01-02T00:00:00Z");
    expect(html).toMatch(/Changed by this recovery's applies: <span class="c">0 resources<\/span>/);
    expect(html.replace(/&#39;/g, "'")).toMatch(/changed how state marks a value's sensitivity/);
  });
});

describe("behold cold-start: --status names the question the wizard is on", () => {
  it("mid-walk, after a secret was typed for app in the wizard, --status in another process names the wizard's next step, not a new match of app", async () => {
    // app reads net: its imports wait for net's state, as app's did in the walk.
    const h = harness({ reads: true, needs: { app: [{ name: "partner_api_token", secret: true }] } });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "partner_api_token" {\n  type      = string\n  sensitive = true\n}\n');
    let stopAt = "";
    const t = autoTerm(80, (x) => {
      // The secret prompt takes autoTerm's typed default.
      if (/Edit net\/main\.tf so/.test(x)) {
        stopAt = x;
        return "q";
      }
      return undefined;
    });
    await h.run(FIRST, { term: t as never, ...applyRunner(h) }).catch(() => undefined);
    expect(stopAt, t.screens().slice(-3).join("\n=====\n")).not.toBe("");
    const st = await h.run(["--status"]);
    expect(st.out).not.toContain("Match the folder for app");
    expect(st.out).toContain("--answer backend.net=write");
  });
});

describe("behold cold-start: moving to a new backend, a generated secret named by reference in the pairs file", () => {
  const PLANT = "planted-signing-0000-example";
  const ADDR = "random_password.w";
  const NAME = "BEHOLD_PAIR_RANDOM_PASSWORD_W";
  const REPORT = { net: () => ({ pairs: [{ address: "aws_vpc.main", id: "vpc-1" }, { address: "aws_secretsmanager_secret_version.s", id: "example|v1" }], unpaired: [{ address: ADDR, type: "random_password", status: "not_listed", reason: `${ADDR} is a value terraform generated; no listing holds it.` }] }) };
  const STOCK = { live_import_ids: "v1", estate: "acme-net", approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 2, refused: 0, missing: 0, would_write: 1, found_by_configuration: 0, record_carried: 0, would_record: 0, not_written: 0 }, plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null };
  const ARGS = ["--account", ACCT, "--regions", "us-east-1", "--ending", "stateless", "--bucket", "recs", "--bucket-region", "us-east-1", "--var", "token=s3cret"];
  const env = (h: { base: string }) => {
    const bin = join(h.base, "choudoufu");
    writeFileSync(bin, "");
    // A log setting in the shell: never reaches a run handed a secret id.
    return { PATH: "", XDG_DATA_HOME: join(h.base, "data"), CHOUDOUFU_BIN: bin, TF_LOG: "debug" };
  };
  const noOldBackend = (x: string) => (/still run terraform/.test(x) ? "1" : undefined);
  /** net's dry run: the password lost until its pairs line names it, by holder or by env:<NAME>; each id the engine resolved is kept for the test. */
  const setup = (o: { recovered: boolean }) => {
    const resolved: string[] = [];
    const h = harness({
      report: REPORT as never,
      dry: (root, cwd, runEnv) => {
        if (root !== "net") return undefined;
        const lines = readFileSync(join(cwd, "pairs.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
        const mine = lines.find((l) => l.address === ADDR);
        const base = [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }];
        if (mine && (mine.value_from === "holder" || typeof mine.id === "string")) return { ...STOCK, entries: [...base, { address: ADDR, status: "RECORD_CARRIED", carrier: "record" }] };
        if (mine && mine.value_from === `env:${NAME}`) {
          if (runEnv.TF_LOG) return { ...STOCK, bar_holds: false, entries: [...base, { address: ADDR, status: "REFUSED", reason: "TF_LOG is set" }] };
          resolved.push(String(runEnv[NAME] ?? ""));
          return { ...STOCK, entries: [...base, { address: ADDR, status: "RECORD_CARRIED", carrier: "record" }] };
        }
        return { ...STOCK, bar_holds: false, entries: base, plan: { ...STOCK.plan, creates: [ADDR], generated: [{ address: ADDR, type: "random_password", importable: true, consumers: [{ address: "aws_secretsmanager_secret_version.s", action: "update", attributes: ["secret_string"] }] }] }, ...(o.recovered ? { recovered: [{ address: ADDR, found_in: { address: "aws_secretsmanager_secret_version.s", attribute: 'data["signing_key"]' }, secret: true, import_id_variable: "import_random_password_w" }] } : {}) };
      },
    });
    h.engine.bucketOk = true;
    writeFileSync(join(h.dir, "net", "pw.tf"), 'resource "random_password" "w" {\n  length = 24\n}\n\nresource "aws_secretsmanager_secret_version" "s" {\n  secret_id     = "example"\n  secret_string = random_password.w.result\n}\n');
    return { h, resolved };
  };
  const approves = (h: { engine: { stamped: Set<string> } }, seen: NodeJS.ProcessEnv[]) => async (line: string, _c: string, e: NodeJS.ProcessEnv, on: (l: string) => void) => {
    const root = /^cd (\w+) /.exec(line)?.[1] ?? "";
    if (line.includes("-approve")) {
      if (root === "net") seen.push({ ...e });
      h.engine.stamped.add(root);
      on("1 resource(s) stamped, 0 refused");
    }
    return 0;
  };

  it("reads it back from its holder when the dry run found one: the marked course writes value_from holder, and no value passes through behold", async () => {
    const { h } = setup({ recovered: true });
    const t = autoTerm(60, (x) => noOldBackend(x));
    const seen: NodeJS.ProcessEnv[] = [];
    await h.run(ARGS, { env: env(h), term: t as never, runLine: approves(h, seen), openUrl: () => undefined, copy: () => true, engineValueFrom: () => true }).catch(() => undefined);
    const screens = t.screens();
    const ask = screens.find((x) => x.includes(`${ADDR} held a value that only the lost state had`)) ?? "";
    expect(ask, screens.join("\n=====\n")).toMatch(/› 1 {2}read it back from aws_secretsmanager_secret_version\.s \(data\["signing_key"\]\) \(recommended\)/);
    const line = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8").split("\n").find((l) => l.includes(ADDR));
    expect(JSON.parse(line!)).toEqual({ address: ADDR, value_from: "holder", from: "hand" });
    expect(h.posts.some((p) => p.path === "/api/cold-start/read-value")).toBe(false);
    // No run of behold was handed a value: the engine reads the holder itself.
    for (const r of h.runEnvs) expect(Object.keys(r.env).filter((k) => k.startsWith("BEHOLD_PAIR_"))).toEqual([]);
    expect(seen.length, t.out.join("")).toBeGreaterThan(0);
  });

  it("a typed old value stays in memory: the pairs line names env:<NAME>, the engine's dry run and approve of that folder alone get it, with no log setting, and it is in no file or screen", async () => {
    const { h, resolved } = setup({ recovered: false });
    let typing = false;
    const numberOf = (x: string, re: RegExp) => /(\d+)\s+(.*)/.exec(x.split("\n").find((l) => re.test(l)) ?? "")?.[1];
    const t = autoTerm(60, (x) => {
      const o = noOldBackend(x);
      if (o) return o;
      if (!x.includes(`${ADDR} held a value that only the lost state had`)) return undefined;
      if (!typing) {
        typing = true;
        return numberOf(x, /type the old value/);
      }
      return PLANT;
    });
    const seen: NodeJS.ProcessEnv[] = [];
    await h.run(ARGS, { env: env(h), term: t as never, runLine: approves(h, seen), openUrl: () => undefined, copy: () => true, engineValueFrom: () => true }).catch(() => undefined);
    const all = t.out.join("");
    expect(typing, all).toBe(true);
    const line = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8").split("\n").find((l) => l.includes(ADDR));
    expect(JSON.parse(line!)).toEqual({ address: ADDR, value_from: `env:${NAME}`, from: "hand" });
    // The engine resolved the plant from its run's environment.
    expect(resolved.length, all).toBeGreaterThan(0);
    expect(resolved.every((v) => v === PLANT)).toBe(true);
    // The approve of net got it, with no log setting; no run of another folder did.
    expect(seen.length, all).toBeGreaterThan(0);
    for (const e of seen) {
      expect(e[NAME]).toBe(PLANT);
      expect(e.TF_LOG).toBeUndefined();
    }
    for (const r of h.runEnvs) if (!r.cwd.endsWith("/net")) expect(r.env[NAME], r.args.join(" ")).toBeUndefined();
    expect(all).not.toContain(PLANT);
    expect(plantedHits(h, [PLANT])).toEqual([]);
  });

  it("says once that a pairs line holds a secret value as its id, and on the rewrite moves the value out of the file into the engine's run", async () => {
    const { h, resolved } = setup({ recovered: false });
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), `${JSON.stringify({ address: ADDR, id: PLANT, from: "hand" })}\n`);
    const t = autoTerm(60, (x) => noOldBackend(x));
    const seen: NodeJS.ProcessEnv[] = [];
    await h.run(ARGS, { env: env(h), term: t as never, runLine: approves(h, seen), openUrl: () => undefined, copy: () => true, engineValueFrom: () => true }).catch(() => undefined);
    const all = t.out.join("");
    const ask = t.screens().filter((x) => x.includes(`net/pairs.jsonl holds the value of ${ADDR} as its id, in clear.`));
    expect(ask.length, all).toBeGreaterThan(0);
    expect(ask[0]).toMatch(/› 1 {2}rewrite the line by reference \(recommended\)/);
    const line = readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8").split("\n").find((l) => l.includes(ADDR));
    expect(JSON.parse(line!)).toEqual({ address: ADDR, value_from: `env:${NAME}`, from: "hand" });
    expect(resolved.length, all).toBeGreaterThan(0);
    expect(resolved.every((v) => v === PLANT)).toBe(true);
    expect(all).not.toContain(PLANT);
    expect(plantedHits(h, [PLANT])).toEqual([]);
  });

  it("keeps a literal secret line on keep, and does not ask of it again", async () => {
    const { h } = setup({ recovered: false });
    const kept = `${JSON.stringify({ address: ADDR, id: PLANT, from: "hand" })}\n`;
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), kept);
    const asks = (t: ReturnType<typeof autoTerm>) => t.screens().filter((x) => x.includes(`holds the value of ${ADDR} as its id`)).length;
    const t1 = autoTerm(30, (x) => noOldBackend(x) ?? (x.includes(`holds the value of ${ADDR} as its id`) ? "2" : undefined));
    await h.run(ARGS, { env: env(h), term: t1 as never, runLine: approves(h, []), openUrl: () => undefined, copy: () => true, engineValueFrom: () => true }).catch(() => undefined);
    expect(asks(t1), t1.out.join("")).toBe(1);
    // Nothing was rewritten: no line names a value by reference, and no pair-line was posted.
    expect(readFileSync(join(h.dir, "net", "pairs.jsonl"), "utf8")).not.toContain("value_from");
    expect(h.posts.filter((p) => p.path === "/api/cold-start/pair-line" && p.body.replace === true)).toEqual([]);
    writeFileSync(join(h.dir, "net", "pairs.jsonl"), kept);
    const t2 = autoTerm(30, (x) => noOldBackend(x));
    await h.run(ARGS, { env: env(h), term: t2 as never, runLine: approves(h, []), openUrl: () => undefined, copy: () => true, engineValueFrom: () => true }).catch(() => undefined);
    expect(asks(t2)).toBe(0);
  });

  it("with an engine that reads no value_from: leaving it out is marked, and no course reads or types the value", async () => {
    const { h } = setup({ recovered: true });
    const t = autoTerm(40, (x) => noOldBackend(x) ?? (x.includes(`${ADDR} held a value`) ? "q" : undefined));
    await h.run(ARGS, { env: env(h), term: t as never, runLine: approves(h, []), openUrl: () => undefined, copy: () => true, engineValueFrom: () => false }).catch(() => undefined);
    const ask = t.screens().find((x) => x.includes(`${ADDR} held a value that only the lost state had`)) ?? "";
    expect(ask, t.screens().join("\n=====\n")).toContain("[Enter] leave it and its readers out (recommended)");
    expect(ask).not.toMatch(/read it back|type the old value/);
    expect(ask.replace(/\s+/g, " ")).toContain("Typing its old value is no course here: this engine reads a secret id only from the pairs file, and behold keeps secret values out of files.");
  });
});

// The Cloudflare walk: a tunnel secret no read returns. Keeping the live value is offered on the same question, marked, with the reason.
describe("behold cold-start: a secret no read returns", () => {
  const NO_VALUE = "The provider's read gave this argument no value, so the live object does not show it.";
  const stockDry = (root: string) => ({ live_import_ids: "v1", estate: `acme-${root}`, approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 2, refused: 0, missing: 0, would_write: 1, found_by_configuration: 1, record_carried: 0, would_record: 0, not_written: 0 }, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null });

  it("in the wizard: the read fails with no value, keep is marked on the same question, the ignore is written once, and Done lists the argument as kept live", async () => {
    const h = harness({
      needs: { app: [{ name: "tunnel_secret", secret: true }] },
      held: { app: { name: "tunnel_secret", address: "aws_ssm_parameter.tunnel", value: "", error: NO_VALUE } },
      report: { app: () => ({ pairs: [{ address: "aws_ssm_parameter.tunnel", id: "/tunnel", from: "config" }] }) },
      dry: (root) => (root === "app" ? { ...stockDry(root), live_values: [{ variable: "tunnel_secret", address: "aws_ssm_parameter.tunnel", attribute: "value", read: "empty" }] } : undefined),
    });
    writeFileSync(join(h.dir, "app", "vars.tf"), 'variable "tunnel_secret" {\n  type      = string\n  sensitive = true\n}\n\nresource "aws_ssm_parameter" "tunnel" {\n  name  = "/tunnel"\n  type  = "SecureString"\n  value = var.tunnel_secret\n}\n');
    const asked: string[] = [];
    const t = autoTerm(80, (x) => {
      if (/needs the secret value of tunnel_secret/.test(x)) asked.push(x);
      return undefined;
    });
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    // One question, asked already knowing the read gives no value: keep is marked on its first screen, and no screen offers to read it back.
    const keep = asked[0] ?? "";
    expect(keep, asked.join("\n=====\n")).toMatch(/keep the live value \(recommended\)/);
    expect(asked.join("\n")).not.toMatch(/read it back/i);
    const flat = keep.replace(/\s+/g, " ");
    expect(flat).toContain("The provider's read gives aws_ssm_parameter.tunnel.value no value");
    expect(flat).toContain("Or type it");
    expect(readFileSync(join(h.dir, "app", "vars.tf"), "utf8")).toMatch(/ignore_changes = \[value\]/);
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(done.split("\n").filter((l) => l.includes("Kept live, not in state: aws_ssm_parameter.tunnel.value.")), done).toHaveLength(1);
    // The plan line passes it empty, saying why.
    expect(done.replace(/\s+/g, " ")).toContain('Set TF_VAR_tunnel_secret empty first. The code ignores aws_ssm_parameter.tunnel.value, so the plan keeps its live value: export TF_VAR_tunnel_secret=""');
  });

  const TUNNEL = 'variable "tunnel_secret" {\n  type      = string\n  sensitive = true\n}\n\nresource "aws_ssm_parameter" "tunnel" {\n  name  = "/tunnel"\n  type  = "SecureString"\n  value = var.tunnel_secret\n}\n';
  const reads = (h: { posts: { path: string }[] }) => h.posts.filter((p) => p.path === "/api/cold-start/read-value").length;

  it("in the wizard: with no read in hand, behold reads it back before asking; a read with no value asks once, keep marked, and the engine reads once", async () => {
    const h = harness({
      needs: { app: [{ name: "tunnel_secret", secret: true }] },
      held: { app: { name: "tunnel_secret", address: "aws_ssm_parameter.tunnel", value: "", error: NO_VALUE } },
      report: { app: () => ({ pairs: [{ address: "aws_ssm_parameter.tunnel", id: "/tunnel", from: "config" }] }) },
      dry: (root) => (root === "app" ? { ...stockDry(root), live_values: [{ variable: "tunnel_secret", address: "aws_ssm_parameter.tunnel", attribute: "value", read: "empty" }] } : undefined),
    });
    writeFileSync(join(h.dir, "app", "vars.tf"), TUNNEL);
    const asked: string[] = [];
    let readsBefore = -1;
    const t = autoTerm(80, (x) => {
      if (/needs the secret value of tunnel_secret/.test(x)) {
        if (readsBefore < 0) readsBefore = reads(h);
        asked.push(x);
      }
      return undefined;
    });
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    expect(r.code, t.screens().slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    expect(readsBefore).toBe(1);
    expect(reads(h)).toBe(1);
    expect(new Set(asked.map((x) => x.replace(/\s+/g, " "))).size).toBe(1);
    expect(asked[0]).toMatch(/^›.*keep the live value \(recommended\)/m);
    expect(asked.join("\n")).not.toMatch(/read it back/i);
  });

  it("in the wizard: a read ahead that gives a value asks as before, read it back marked, and Enter uses that read without running the engine again", async () => {
    const h = harness({
      needs: { app: [{ name: "tunnel_secret", secret: true }] },
      held: { app: { name: "tunnel_secret", address: "aws_ssm_parameter.tunnel", value: "planted-tunnel-0001" } },
      report: { app: () => ({ pairs: [{ address: "aws_ssm_parameter.tunnel", id: "/tunnel", from: "config" }] }) },
    });
    writeFileSync(join(h.dir, "app", "vars.tf"), TUNNEL);
    const asked: string[] = [];
    const t = autoTerm(80, (x) => {
      if (/needs the secret value of tunnel_secret/.test(x)) asked.push(x);
      return undefined;
    });
    await h.run(FIRST, { term: t as never, ...applyRunner(h) }).catch(() => undefined);
    expect(asked.length, t.screens().slice(-3).join("\n=====\n")).toBeGreaterThan(0);
    expect(asked[0]).toMatch(/^›.*read it back/im);
    expect(reads(h)).toBe(1);
    expect(t.out.join("")).not.toContain("planted-tunnel-0001");
    expect(h.runEnvs.some((x) => x.env.TF_VAR_tunnel_secret === "planted-tunnel-0001")).toBe(true);
  });
});

// The Cloudflare walk, its secrets: a Worker secret binding whose variable nobody has (used only inside a list element of a resource
// argument), and a service token secret the provider decides at apply. The person types no secret, every menu has one marked
// choice, and Done lists both secrets once as kept live, not in state.
describe("behold cold-start: the Cloudflare-shaped walk of secrets nobody has", () => {
  const API = "aws_ssm_parameter.api";
  const KEY = "aws_ssm_parameter.k";
  const WORKER = 'variable "partner_token" {\n  type      = string\n  sensitive = true\n}\n\nresource "aws_ssm_parameter" "api" {\n  name = "/api"\n\n  bindings = [\n    { name = "ENV", type = "plain_text", text = "prod" },\n    { name = "PARTNER", type = "secret_text", text = var.partner_token },\n  ]\n}\n\nresource "aws_ssm_parameter" "k" {\n  name = "/k"\n}\n';
  const tfIn = (cwd: string) => readdirSync(cwd).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(cwd, f), "utf8")).join("\n");
  const show = (root: string, cwd: string) => {
    if (root !== "app") return undefined;
    const prior = { values: { root_module: { resources: [{ address: KEY, mode: "managed", type: "aws_ssm_parameter", name: "k", values: { name: "/k", value: null }, sensitive_values: { value: true } }, { address: API, mode: "managed", type: "aws_ssm_parameter", name: "api", values: { name: "/api", bindings: [{ name: "ENV", text: "prod" }] }, sensitive_values: { bindings: [{ text: true }] } }] } } };
    if (existsSync(join(cwd, "terraform.tfstate"))) return { resource_changes: [], prior_state: prior };
    const kept = /ignore_changes = \[bindings\]/.test(tfIn(cwd));
    const api = { address: API, mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "/api" }, before: { name: "/api", bindings: [{ name: "ENV", text: "prod" }] }, after: { name: "/api", bindings: [{ name: "ENV", text: "prod" }, { name: "PARTNER", text: "" }] }, after_unknown: {}, before_sensitive: { bindings: [{ text: true }] }, after_sensitive: { bindings: [{ text: true }, { text: true }] } } };
    const key = { address: KEY, mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "/k" }, before: { name: "/k", value: null }, after: { name: "/k" }, after_unknown: { value: true }, before_sensitive: { value: true }, after_sensitive: { value: true } } };
    return { resource_changes: [...(kept ? [] : [api]), key], configuration: { root_module: { resources: [{ address: API, expressions: { bindings: { references: ["var.partner_token"] } } }, { address: KEY, expressions: {} }], variables: { partner_token: { sensitive: true } } } } };
  };
  const walk = () =>
    harness({
      needs: { app: [{ name: "partner_token", secret: true }] },
      report: { app: () => ({ pairs: [{ address: API, id: "/api" }, { address: KEY, id: "/k" }] }) },
      show,
      classifyPlan: (text) => ({ ran: true, update: 2, quiet_updates: [], writing_updates: [{ address: KEY, attributes: ["value"], class: "default_fills_null" }, ...(text.includes(`"${API}"`) ? [{ address: API, attributes: ["bindings"] }] : [])] }),
    });

  it("in the wizard: go on without the binding's secret is marked at Check, keep is marked at Choose, every menu has one marked choice, and Done says both are kept live with the empty export", async () => {
    const h = walk();
    writeFileSync(join(h.dir, "app", "worker.tf"), WORKER);
    const typedSecret: string[] = [];
    const t = autoTerm(120, (x) => {
      if (/It is read with echo off/.test(x) && /partner_token/.test(x)) typedSecret.push(x);
      return undefined;
    });
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    // The person typed no secret.
    expect(typedSecret).toEqual([]);
    const ask = screens.find((x) => /needs the secret value of partner_token/.test(x)) ?? "";
    expect(ask, screens.join("\n=====\n")).toMatch(/^› 1 {2}go on without it: the plan asks to keep the live value where it is used \(recommended\)/m);
    expect(ask).toMatch(/Type it \(echo off\)/);
    expect(ask.replace(/\s+/g, " ")).toContain(`app uses partner_token only in ${API}.bindings.`);
    // At Choose, keeping the binding's live value is the marked course, and its ignore is written.
    const keep = screens.find((x) => x.includes(API) && /secret attribute: bindings/.test(x)) ?? "";
    expect(keep, screens.join("\n=====\n")).toMatch(/^› 1 {2}Keep the live value \(recommended\)/m);
    expect(tfIn(join(h.dir, "app"))).toMatch(/ignore_changes = \[bindings\]/);
    // Every menu the walk printed has exactly one marked choice.
    for (const x of screens) {
      const options = x.split("\n").filter((l) => /^[› ] \d+ {2}\S/.test(l));
      if (!options.length) continue;
      expect(options.filter((l) => l.startsWith("›")), x).toHaveLength(1);
    }
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    const flat = done.replace(/\s+/g, " ");
    // Listed once each, whichever question led to them; the wizard sets a list of two one per line.
    expect(flat, done).toMatch(new RegExp(`Kept live, not in state: (- )?${API.replace(".", "\\.")}\\.bindings,? (- )?${KEY.replace(".", "\\.")}\\.value`));
    expect(done.split(`${API}.bindings`).length - 1).toBe(2);
    expect(done.split(`${KEY}.value`).length - 1).toBe(1);
    expect(flat).toContain(`Set TF_VAR_partner_token empty first. The code ignores ${API}.bindings, so the plan keeps its live value: export TF_VAR_partner_token=""`);
    expect(flat).not.toContain("the value you typed");
    expect(flat).toContain(`The provider's update ran on ${KEY}; the plan did not show the value of value, and state does not hold it.`);
    expect(flat).not.toMatch(/run its two lines|Secret updated/);
  });
});

// The Cloudflare walk: the service token's secret, planned unknown, updated on typed yes; another update kept in between, so the folder planned again.
describe("behold cold-start: a secret the provider decides at apply, and the recovery's own writes at Done", () => {
  const KEY = "aws_ssm_parameter.k";
  const keyNode = `aws/${ACCT}/us-east-1/listed/k-1`;
  const tfIn = (cwd: string) => readdirSync(cwd).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(cwd, f), "utf8")).join("\n");
  const vpcKept = (cwd: string) => /resource "aws_vpc" "main" \{[\s\S]*?ignore_changes/.test(tfIn(cwd));
  const showOf = (root: string, cwd: string) => {
    if (root !== "app" || existsSync(join(cwd, "terraform.tfstate"))) return undefined;
    const key = { address: KEY, mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "/k" }, before: { name: "/k", value: "LIVE-SECRET-1" }, after: { name: "/k" }, after_unknown: { value: true }, before_sensitive: { value: true }, after_sensitive: { value: true } } };
    const vpc = { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "vpc-app" }, before: { tags: {}, tags_all: { team: "a" } }, after: { tags: { team: "a" }, tags_all: { team: "a" } }, after_unknown: {} } };
    return { resource_changes: [key, ...(vpcKept(cwd) ? [] : [vpc])] };
  };
  const classifyOf = (text: string) => ({ ran: true, update: 2, quiet_updates: [], writing_updates: [{ address: KEY, attributes: ["value"], class: "default_fills_null" }, ...(text.includes('"aws_vpc.main"') ? [{ address: "aws_vpc.main", attributes: ["cidr_block"] }] : [])] });

  it("in the wizard: the screen words the update from the plan and says no edit clears it; after a keep elsewhere re-plans, Done counts the token as the recovery's own write", async () => {
    const h = harness({
      overwrite: true,
      report: { app: () => ({ pairs: [{ address: KEY, id: "k-1" }] }) },
      show: showOf,
      classifyPlan: classifyOf,
      indexDiff: { diff: { unchanged: false, nodes: { added: [], removed: [], changed: [{ key: keyNode, properties: [{ path: "attrs.Version" }] }] } }, tagChanges: [] },
    });
    const numberOf = (x: string, re: RegExp) => /(\d+)\s+(.*)/.exec(x.split("\n").find((l) => re.test(l)) ?? "")?.[1];
    const tokenScreens: string[] = [];
    const t = autoTerm(120, (x) => {
      if (x.includes(`${KEY}`) && /Run the update/i.test(x)) {
        tokenScreens.push(x);
        return numberOf(x, /^\W*\d+\s+Run the update/i);
      }
      if (/terraform apply changes aws_vpc\.main/.test(x)) return numberOf(x, /^\W*\d+\s+keep/i);
      return undefined;
    });
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    const flat = (tokenScreens[0] ?? "").replace(/\s+/g, " ");
    expect(flat, tokenScreens.join("\n=====\n")).toContain("the provider decides this value at apply; the plan does not show it");
    expect(flat).toContain("No edit of the code clears this update");
    expect(flat).not.toMatch(/live secret is gone|LIVE-SECRET-1/);
    // The keep of the other update planned the folder again; the token's update is still the recovery's own.
    expect(tfIn(join(h.dir, "app"))).toMatch(/ignore_changes/);
    const accepted = h.posts.filter((p) => p.path === "/api/cold-start/guide" && p.body.accepted).pop()!;
    expect((accepted.body.accepted as { changes: unknown[] }).changes).toEqual(expect.arrayContaining([{ address: KEY, attributes: ["value"], kind: "overwrite", unknown: true }]));
    const done = screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(done).not.toMatch(/not made by this recovery|someone else/);
    expect(done.replace(/\s+/g, " ")).toContain(`The provider's update ran on ${KEY}; the plan did not show the value of value.`);
    // The import read held the live value, so the line claims nothing about state.
    expect(done).not.toContain("state does not hold");
  });
});

// The Cloudflare walk: Enter on the screen of a secret the provider decides at apply records the course and writes nothing; the write runs only at the typed yes after it.
describe("behold cold-start: Enter on a secret's update screen", () => {
  const KEY = "aws_ssm_parameter.k";
  const showOf = (root: string, cwd: string) => {
    if (root !== "app" || existsSync(join(cwd, "terraform.tfstate"))) return undefined;
    return { resource_changes: [{ address: KEY, mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "/k" }, before: { name: "/k", value: "LIVE-SECRET-1" }, after: { name: "/k" }, after_unknown: { value: true }, before_sensitive: { value: true }, after_sensitive: { value: true } } }] };
  };

  it("in the wizard: Enter alone runs no write; the apply that runs the update waits for the typed word yes", async () => {
    const h = harness({
      overwrite: true,
      report: { app: () => ({ pairs: [{ address: KEY, id: "k-1" }] }) },
      show: showOf,
      classifyPlan: () => ({ ran: true, update: 1, quiet_updates: [], writing_updates: [{ address: KEY, attributes: ["value"], class: "default_fills_null" }] }),
    });
    // What happened, in order: the update screen answered with Enter, a typed answer, an apply run.
    const events: string[] = [];
    const t = autoTerm(120, (x) => {
      if (x.includes(KEY) && /\[Enter\] run the update/i.test(x)) events.push("enter on the update screen");
      return undefined;
    });
    const line = t.line;
    t.line = async (prompt: string, o: { secret?: boolean } = {}) => {
      const a = await line(prompt, o);
      events.push(`typed ${a}`);
      return a;
    };
    const ran: { line: string; env: NodeJS.ProcessEnv }[] = [];
    const runner = applyRunner(h, ran);
    const r = await h.run(FIRST, {
      term: t as never,
      ...runner,
      runLine: async (l, cwd, env, on) => {
        events.push(`apply ${/cd (\w+)/.exec(l)![1]}`);
        return runner.runLine(l, cwd, env, on);
      },
    });
    const screens = t.screens();
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    const at = events.indexOf("enter on the update screen");
    expect(at, events.join("\n")).toBeGreaterThanOrEqual(0);
    // After Enter there: the next thing is the typed yes, then app's apply; no apply of app runs before it.
    const rest = events.slice(at + 1).filter((e) => e !== "enter on the update screen");
    expect(rest.slice(0, 2), events.join("\n")).toEqual(["typed yes", "apply app"]);
    // The screen of that apply asks for the word.
    const applyScreen = screens.find((x) => /It also changes 1 resource in your account: aws_ssm_parameter\.k/.test(x)) ?? "";
    expect(applyScreen, screens.join("\n=====\n")).toContain("Type yes to run the apply.");
  });
});

// The Cloudflare walk: after the apply, the D1 database plans an update on every run that the code does not ask for.
describe("behold cold-start: a folder whose plan shows only an every-run update", () => {
  const D1 = "aws_vpc.main";
  const applied = (cwd: string) => existsSync(join(cwd, "terraform.tfstate"));
  const every = (more: Opts = {}) =>
    harness({
      ...more,
      needs: { app: [{ name: "api_key", secret: true }] },
      // Before the apply too: the import plans the same update.
      planText: (root, cwd) => (root === "app" ? `  # ${D1} will be updated in-place\nPlan: ${applied(cwd) ? "" : "1 to import, "}0 to add, 1 to change, 0 to destroy.\n` : undefined),
      show: (root, cwd) => (root === "app" ? { resource_changes: [{ address: D1, mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], ...(applied(cwd) ? {} : { importing: { id: "vpc-app" } }), before: { read_replication: null }, after: {}, after_unknown: { read_replication: true } } }] } : undefined),
      // The apply's own update moved the database: the second listing shows it changed.
      indexDiff: { diff: { unchanged: false, nodes: { added: [], removed: [], changed: [{ key: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-app`, properties: [{ path: "attrs.ReadReplication" }] }] } }, tagChanges: [] },
      classifyPlan: (text) => (text.includes(`"${D1}"`) ? { ran: true, update: 1, quiet_updates: [], writing_updates: [], computed_unknown_updates: [{ address: D1, attributes: ["read_replication"] }] } : { ran: true, update: 0, quiet_updates: [], writing_updates: [] }),
      // A test's own listings comparison, when it gives one.
      ...(more.indexDiff ? { indexDiff: more.indexDiff } : {}),
    });

  it("in the wizard: Done says recovered with the update in one line, plans it yourself with what the plan shows, names the typed secret; --status exits 0 with the same line", async () => {
    const h = every();
    writeFileSync(join(h.dir, "app", "key.tf"), 'variable "api_key" {\n  type      = string\n  sensitive = true\n}\n');
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
    const done = (screens.filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "").replace(/\s+/g, " ");
    // Said once: the address with its attribute and that terraform plan shows it on every run; the plan line says only what the plan shows.
    const LINE = `The provider's update ran on ${D1} (read_replication); terraform plan shows it again on every run, and your code asks for no change.`;
    expect(done).toContain(LINE);
    expect(done.split(D1).length - 1, done).toBe(1);
    expect(done).not.toMatch(/not made by this recovery|someone else|Updated by the provider/);
    // app shows the every-run update, net no changes: the line says both.
    expect(done).toContain("terraform plan shows no changes or only the provider's every-run update:");
    expect(done).toMatch(/cd app && \S*terraform plan/);
    expect(done).toContain("Set TF_VAR_api_key to the value you typed for var.api_key first, or pass it with -var:");
    forgetPlanAnswers();
    const s = await h.run(["--status"]);
    expect(s.code, s.out).toBe(EXIT.recovered);
    expect(s.out.replace(/\s+/g, " ")).toContain(LINE);
  });

  it("the second listing's change that the apply made is the recovery's: Done, --status and --status --json raise no listings-differ line and agree", async () => {
    const h = every();
    writeFileSync(join(h.dir, "app", "key.tf"), 'variable "api_key" {\n  type      = string\n  sensitive = true\n}\n');
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    expect(r.code).toBe(EXIT.recovered);
    const done = (t.screens().filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "").replace(/\s+/g, " ");
    forgetPlanAnswers();
    const s = await h.run(["--status"]);
    const j = await h.run(["--status", "--json"]);
    const doc = JSON.parse(j.out) as { next: { text: string[]; listings?: { differ: boolean; created: string[]; deleted: string[]; changed: string[] } } };
    for (const said of [done, s.out, doc.next.text.join(" ")]) expect(said).not.toMatch(/listings differ|drawing|below before/);
    expect(doc.next.listings).toMatchObject({ differ: false, created: [], deleted: [], changed: [] });
  });

  it("a change nobody here made: the terminal and the JSON name it and say where to see it, never a drawing below", async () => {
    const h = every({ indexDiff: { diff: { unchanged: false, nodes: { added: [{ key: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/someone-elses` }], removed: [], changed: [] } }, tagChanges: [] } });
    writeFileSync(join(h.dir, "app", "key.tf"), 'variable "api_key" {\n  type      = string\n  sensitive = true\n}\n');
    const t = autoTerm(80);
    expect((await h.run(FIRST, { term: t as never, ...applyRunner(h) })).code).toBe(EXIT.recovered);
    const done = (t.screens().filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "").replace(/\s+/g, " ");
    forgetPlanAnswers();
    const s = (await h.run(["--status"])).out.replace(/\s+/g, " ");
    const doc = JSON.parse((await h.run(["--status", "--json"])).out) as { next: { text: string[]; listings?: { differ: boolean; created: string[] } } };
    const json = doc.next.text.join(" ");
    for (const said of [done, s, json]) {
      expect(said).toContain("The two listings differ in 1 resource.");
      expect(said).toContain("Between the two listings someone else created 1 resource: someone-elses.");
      expect(said).toContain("Page 4 of the report lists each one.");
      expect(said).not.toMatch(/drawing|below before/);
    }
    // The [v] key is on the wizard's Done screen: there it shows them too. Plain output and the JSON offer no key.
    expect(done).toContain("[v] view in behold shows them side by side.");
    expect(s).not.toContain("[v]");
    expect(json).not.toContain("[v]");
    expect(doc.next.listings).toMatchObject({ differ: true, created: ["someone-elses"] });
  });

  it("objects the listing marks as the platform's own, made and removed between the listings: Done is Recovered. with exit 0, said once, and never someone else's", async () => {
    const made = `aws/${ACCT}/us-east-1/AWS::WAFv2::RuleGroup/managed-new`;
    const gone = `aws/${ACCT}/us-east-1/AWS::WAFv2::RuleGroup/managed-old`;
    const why = "its kind is managed: the platform made it and keeps it";
    const h = every({ indexDiff: { diff: { unchanged: false, nodes: { added: [{ key: made }], removed: [{ key: gone }], changed: [] } }, tagChanges: [], platformMade: { [made]: why, [gone]: why } } });
    writeFileSync(join(h.dir, "app", "key.tf"), 'variable "api_key" {\n  type      = string\n  sensitive = true\n}\n');
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    expect(r.code).toBe(EXIT.recovered);
    const screen = t.screens().filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    const done = screen.replace(/\s+/g, " ");
    forgetPlanAnswers();
    const st = await h.run(["--status"]);
    const j = await h.run(["--status", "--json"]);
    const doc = JSON.parse(j.out) as { status: string; exit: number; next: { head?: string; text: string[]; listings?: Record<string, unknown> } };
    const LINE = "The platform itself made 1 resource and removed 1 between the two listings: managed-new, managed-old.";
    for (const said of [done, st.out.replace(/\s+/g, " "), doc.next.text.join(" ")]) {
      expect(said).toContain(LINE);
      expect(said.split(LINE).length - 1).toBe(1);
      expect(said).not.toMatch(/not made by this recovery|someone else|listings differ|Find out who made|State rebuilt/);
    }
    expect(screen.split("\n").find((l) => /Recovered|rebuilt/.test(l))?.trim()).toBe("Recovered.");
    expect(st.code).toBe(EXIT.recovered);
    expect(st.out).toMatch(/^Recovered\.$/m);
    expect([doc.status, doc.exit, doc.next.head]).toEqual(["recovered", 0, undefined]);
    expect(doc.next.listings).toEqual({ differ: false, created: [], deleted: [], changed: [], platform: [], platformMade: ["managed-new", "managed-old"] });
  });

  it("a change nobody here made: the headline, the exit status and the JSON agree by one rule, Recovered. first with the change after it", async () => {
    const h = every({ indexDiff: { diff: { unchanged: false, nodes: { added: [{ key: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/someone-elses` }], removed: [], changed: [] } }, tagChanges: [] } });
    writeFileSync(join(h.dir, "app", "key.tf"), 'variable "api_key" {\n  type      = string\n  sensitive = true\n}\n');
    const t = autoTerm(200);
    expect((await h.run(FIRST, { term: t as never, ...applyRunner(h) })).code).toBe(EXIT.recovered);
    const HEAD = /^Recovered\. \d+ of \d+ resources in state\. 1 change in the account was not made by this recovery\.$/;
    const screen = t.screens().filter((x) => /resources? in (the )?state/.test(x)).at(-1) ?? "";
    expect(screen.split("\n").find((l) => l.startsWith("Recovered"))?.trim()).toMatch(HEAD);
    forgetPlanAnswers();
    const st = await h.run(["--status"]);
    expect(st.code).toBe(EXIT.recovered);
    expect(st.out.split("\n").find((l) => l.startsWith("Recovered"))).toMatch(HEAD);
    expect(st.out).not.toMatch(/State rebuilt/);
    const doc = JSON.parse((await h.run(["--status", "--json"])).out) as { status: string; exit: number; next: { head?: string; listings?: { differ: boolean; created: string[]; platformMade: string[] } } };
    expect([doc.status, doc.exit]).toEqual(["recovered", 0]);
    expect(doc.next.head).toMatch(HEAD);
    expect(doc.next.listings).toMatchObject({ differ: true, created: ["someone-elses"], platformMade: [] });
  });

  it("in the wizard: the plan file is the one place a secret lives between the plan and its apply, and the check after the apply, which holds the every-run update, leaves no plan file on any later screen", async () => {
    const SECRET = "pw-0000-planted-every-run";
    const h = every({ planArchive: true });
    writeFileSync(join(h.dir, "app", "key.tf"), 'variable "api_key" {\n  type      = string\n  sensitive = true\n}\n');
    const env = { ...h.io().env, TF_VAR_api_key: SECRET };
    const tfplans = () => [h.cache, ...readdirSync(tmpdir()).filter((n) => n.startsWith(`behold-plans-${process.pid}-`)).map((n) => join(tmpdir(), n))].flatMap((d) => allFilesUnder(d).filter((f) => f.endsWith("plan.tfplan")));
    // At each apply: where the planted value is, and the plan file's and its folder's modes.
    const atApply: { hits: string[]; plans: string[]; modes: number[] }[] = [];
    // Each screen after an apply ran, other than one that offers another folder's apply (its plan is held for it).
    const after: { screen: string; plans: string[]; hits: string[] }[] = [];
    let applied = 0;
    const t = autoTerm(80, (x) => {
      if (applied && !/\[Enter\] run the apply|Type yes to run the apply/.test(x)) after.push({ screen: x.split("\n").slice(1, 3).join(" "), plans: tfplans(), hits: plantedHits(h, [SECRET]) });
      return undefined;
    });
    const r = await h.run(FIRST, {
      term: t as never,
      env,
      runLine: async (line, _cwd, _e, on) => {
        const ps = tfplans();
        atApply.push({ hits: plantedHits(h, [SECRET]).map((x) => x.replace(/!.*$/, "")), plans: ps, modes: ps.flatMap((p) => [statSync(p).mode & 0o777, statSync(dirname(dirname(p))).mode & 0o777]) });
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
    expect(atApply.length, out).toBeGreaterThan(0);
    for (const a of atApply) {
      // The plan applied, alone, 0600 in its 0700 folder outside the cache, is the only file that holds the value.
      expect(a.plans, out).toHaveLength(1);
      expect(a.plans[0]!.startsWith(h.cache)).toBe(false);
      expect(a.hits).toEqual(a.plans);
      expect(a.modes).toEqual([0o600, 0o700]);
    }
    expect(after.some((a) => a.screen.includes("Recovered.")), out).toBe(true);
    for (const a of after) expect(a, a.screen).toEqual({ screen: a.screen, plans: [], hits: [] });
    expect(plantedHits(h, [SECRET])).toEqual([]);
  });
});

// The Cloudflare walk: a fresh run on a computer with no engine. The first check waited on the install; after it, the check runs with no question.
describe("behold cold-start: the engine put in place on a fresh run", () => {
  it("in the wizard: the check that waited on the install runs after it, and no screen asks to check the folder", async () => {
    const h = harness();
    const base = h.io();
    const bin = join(engineInstallDir(base.env), "choudoufu");
    mkdirSync(dirname(bin), { recursive: true });
    writeFileSync(bin, "");
    let installed = false;
    const resolve: ResolveTool = (tool, env) => (tool === "engine" && !installed ? { missing: "The tool that pairs and marks your resources is not on this computer yet.", fix: "Put it in place with the button here.", run: "install" } : resolveOk(tool, env));
    const intercept: ColdStartCliIO["intercept"] = (path, init) => {
      if (init && init.method === "POST" && path.split("?")[0] === "/api/cold-start/run" && JSON.parse(String(init.body)).run === "install") installed = true;
      return base.intercept!(path, init);
    };
    const t = autoTerm(80);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h), intercept, coldStartRun: { ...base.coldStartRun!, resolve } });
    const screens = t.screens();
    expect(installed).toBe(true);
    expect(screens.filter((x) => /: check it\./.test(x)), screens.slice(-3).join("\n=====\n")).toEqual([]);
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
  });
});

// A recovery that gets the state back runs terraform: it is looked for at Open, before any question and any write.
describe("behold cold-start: terraform missing, found at Open", () => {
  const missing: ResolveTool = (tool, env) => (tool === "terraform" ? { missing: "terraform is not on the PATH behold started with.", fix: "Install terraform, then start behold again from a terminal where terraform runs." } : resolveOk(tool, env));
  const tfFiles = (dir: string) => ["net", "app"].map((r) => readFileSync(join(dir, r, "main.tf"), "utf8"));

  it("in the wizard: the first screen is the stop, stopping is marked, and nothing is run or written", async () => {
    const h = harness();
    const before = tfFiles(h.dir);
    const t = autoTerm(10);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h), coldStartRun: { ...h.io().coldStartRun!, resolve: missing } });
    const screens = t.screens();
    const first = screens.find((x) => /terraform is not on PATH/.test(x)) ?? "";
    expect(first, screens.join("\n=====\n")).toContain("terraform is not on PATH.");
    expect(first.replace(/\s+/g, " ")).toContain("Install terraform, then start behold again from a terminal where `terraform version` runs. Your answers so far are kept.");
    expect(first).toMatch(/› 1 {2}stop here, keep everything \(recommended\)\n\s+2 {2}check again/);
    expect(first).not.toMatch(/\(recommended\)[^\n]*check again|check again \(recommended\)/);
    // The stop is the first screen of the walk: no question came before it.
    expect(screens.findIndex((x) => /terraform is not on PATH/.test(x))).toBeLessThanOrEqual(1);
    expect(h.calls, JSON.stringify(h.calls)).toEqual([]);
    expect(tfFiles(h.dir)).toEqual(before);
    expect(existsSync(join(h.dir, "net", "terraform.tf"))).toBe(false);
    expect(r.code).not.toBe(EXIT.recovered);
    expect(t.out.join("")).toContain("Everything so far is kept");
  });

  it("check again looks at the PATH again: terraform installed since passes and the walk goes on", async () => {
    const h = harness();
    let installed = false;
    const resolve: ResolveTool = (tool, env) => (installed ? resolveOk(tool, env) : missing(tool, env));
    const t = autoTerm(200, (screen) => {
      if (/terraform is not on PATH/.test(screen) && !installed) {
        installed = true;
        return "2";
      }
      return undefined;
    });
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h), coldStartRun: { ...h.io().coldStartRun!, resolve } });
    const screens = t.screens();
    expect(installed).toBe(true);
    expect(screens.filter((x) => /terraform is not on PATH/.test(x)).length, screens.slice(-2).join("\n=====\n")).toBe(1);
    expect(h.calls.length).toBeGreaterThan(0);
    expect(r.code, screens.slice(-3).join("\n=====\n")).toBe(EXIT.recovered);
  });

  it("the new-backend ending needs no terraform and is not stopped", async () => {
    const h = harness();
    const t = autoTerm(10);
    await h.run([...FIRST, "--ending", "stateless"], { term: t as never, ...applyRunner(h), coldStartRun: { ...h.io().coldStartRun!, resolve: missing } });
    expect(t.screens().some((x) => /terraform is not on PATH/.test(x)), t.screens().join("\n=====\n")).toBe(false);
  });

  it("without a terminal the same stop is the answer, with the whole fix line", async () => {
    const h = harness();
    const r = await h.run([...FIRST, "--plain"], { ...applyRunner(h), coldStartRun: { ...h.io().coldStartRun!, resolve: missing } });
    expect(r.out + r.err).toContain("terraform is not on PATH.");
    expect(r.out + r.err).toContain("start behold again from a terminal where `terraform version` runs");
    expect(h.calls).toEqual([]);
  });
});

// A configuration error at terraform init is the code's, said with terraform's own line, never as a download failure.
describe("behold cold-start: terraform init stops on the code", () => {
  const ENC = "Initializing the backend...\n\nError: Terraform encountered problems during initialisation, including problems\nwith the configuration, described below.\n\nThe Terraform configuration must be valid before initialization so that\nTerraform can determine which modules and providers need to be installed.\n\nError: Unsupported block type\n\n  on terraform.tf line 4, in terraform:\n   4:   encryption {\n\nBlocks of type \"encryption\" are not expected here.\n";
  const NET = "Initializing provider plugins...\n\nError: Failed to query available provider packages\n\nCould not retrieve the list of available versions for provider hashicorp/aws: could not connect to registry.terraform.io: dial tcp: i/o timeout\n";

  it("in the wizard: the stop names the code and its line, quotes terraform, and says nothing of the internet", async () => {
    const h = harness({ tfInit: () => ENC });
    const t = autoTerm(120);
    const r = await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const screens = t.screens();
    const s = screens.find((x) => /terraform init \(/.test(x) && /Unsupported block type/.test(x)) ?? "";
    expect(s.replace(/\s+/g, " "), screens.slice(-3).join("\n=====\n")).toContain("terraform init stopped on the code: Error: Unsupported block type (terraform.tf:4)");
    expect(s).toContain("Blocks of type \"encryption\" are not expected here.");
    expect(s).not.toMatch(/internet|could not be downloaded|module source/);
    expect(r.code).not.toBe(EXIT.recovered);
  });

  it("in the wizard: a registry or network failure keeps the download wording", async () => {
    const h = harness({ tfInit: () => NET });
    const t = autoTerm(120);
    await h.run(FIRST, { term: t as never, ...applyRunner(h) });
    const s = t.screens().find((x) => /could not be downloaded/.test(x)) ?? "";
    expect(s, t.screens().slice(-3).join("\n=====\n")).toContain("Check this computer's internet connection");
    expect(s).not.toContain("stopped on the code");
  });
});

// terraform init rewrites a committed provider lock file: Done names it, per folder, with the line that puts the committed one back.
describe("behold cold-start: a provider lock file terraform init rewrote", () => {
  const COMMITTED = '# This file is maintained automatically by "tofu init".\nprovider "registry.opentofu.org/hashicorp/aws" {\n  version = "5.0.0"\n}\n';
  const REWRITTEN = '# This file is maintained automatically by "terraform init".\nprovider "registry.terraform.io/hashicorp/aws" {\n  version = "5.0.0"\n}\n';
  const git = (dir: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir });

  it("in the wizard: a committed lock file init changed is named on Done with its git line, and nothing new is asked", async () => {
    const h = harness({ lockOnInit: (root) => (root === "net" ? REWRITTEN : undefined) });
    writeFileSync(join(h.dir, "net", ".terraform.lock.hcl"), COMMITTED);
    git(h.dir, "init", "-q");
    git(h.dir, "add", ".");
    git(h.dir, "commit", "-qm", "code");
    const t = autoTerm(200);
    const r = await h.run(FIRST, { term: t, ...applyRunner(h), coldStartRun: { ...h.io().coldStartRun!, git: (d, env) => defaultGit(d, { ...env, PATH: process.env.PATH }) } });
    expect(r.code, t.screens().slice(-2).join("\n==\n")).toBe(EXIT.recovered);
    const done = (t.screens().filter((x) => /^Cold Start[^\n]*\n\nRecovered/.test(x)).at(-1) ?? "").replace(/\s+/g, " ");
    expect(done).toContain("net: terraform's init rewrote the provider lock file. `git checkout -- net/.terraform.lock.hcl` puts the committed one back.");
    // The folder whose init left the file as it was is not named.
    expect(done).not.toContain("app: terraform's init rewrote");
    expect(readFileSync(join(h.dir, "net", ".terraform.lock.hcl"), "utf8")).toBe(REWRITTEN);
  });

  it("a folder outside git is compared with the file read before the first init", async () => {
    const h = harness({ lockOnInit: () => REWRITTEN });
    writeFileSync(join(h.dir, "net", ".terraform.lock.hcl"), COMMITTED);
    writeFileSync(join(h.dir, "app", ".terraform.lock.hcl"), REWRITTEN);
    const t = autoTerm(200);
    const r = await h.run(FIRST, { term: t, ...applyRunner(h), coldStartRun: { ...h.io().coldStartRun!, git: () => ({ repo: false, branch: "", changes: [] }) } });
    expect(r.code, t.screens().slice(-2).join("\n==\n")).toBe(EXIT.recovered);
    const done = (t.screens().filter((x) => /^Cold Start[^\n]*\n\nRecovered/.test(x)).at(-1) ?? "").replace(/\s+/g, " ");
    expect(done).toContain("net: terraform's init rewrote the provider lock file.");
    expect(done).not.toContain("git checkout -- net/.terraform.lock.hcl");
    expect(done).not.toContain("app: terraform's init rewrote");
  });
});
