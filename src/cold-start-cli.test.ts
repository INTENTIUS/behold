import { IMAGE_SERVE_HINT } from "./cold-start-open.ts";
import { execFileSync, spawnSync } from "node:child_process";
// behold cold-start: the guide in a terminal. The run table is stubbed the way
// src/cold-start-run.test.ts stubs it (a fake spawn, a fake identity, the
// tools resolved to fixed paths); the graph pane and the repository read are
// answered in front of the app. Nothing here runs a tool or reads a cloud.
import { EventEmitter } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createApp } from "./server.ts";
import { beholdCacheDir, layoutKey, userCacheDir } from "./layout.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { appliedQuietLine, initialColdStartState, noValueChangeLine, setNouns } from "../web/cold-start-steps.js";
// @ts-expect-error plain browser ESM, shared with the page
import { sharedForm, takeShared } from "../web/cold-start-handoff.js";
// @ts-expect-error plain browser ESM, shared with the page
import { copyLine, readStop } from "../web/cold-start-layers.js";
import { coldStartPage } from "../web/cold-start-page.js";
import { Live, asIs, doing, headerLine, keyRow, menu, realTerm, scriptedTerm, typed, wrapLine } from "./cold-start-wizard.ts";
import { claim } from "./cold-start-lock.ts";
import { hostname } from "node:os";
import { IMPORT_READ_NOTE, IGNORE_UNREAD_NOTE, leaveVarsText, tfvarsValues, wizWords, valueDetail, keepValueHold, staleMatches, kindsCount, matchedListedTypes, importsStale, secretImportHold, stopLine, needsWhat, oldStateIds, defaultScopeValue, codeHolder, withRecommend, EXIT, JSON_VERSION, confirmHold, engineVersionWords, runOutcome, keepFirstCopies, logIds, logIdsAt, leftFilesLine, cannotTellWords, stateSummary, tagOnlyMatches, changeAsk, doneLines, planOffer, USAGE, answerFlag, engineWords, invokedAs, ownerWords, parseOptions, projectPrint, runColdStartCli, signInText, stepWords, varFlag, approveCounts, failedAddresses, failedApplies, partialWords, type ColdStartCliIO } from "./cold-start-cli.ts";
import { findSecrets, zipOf } from "./secret-scan.ts";
import { diffIndexVersions } from "@intentius/chant/lifecycle/index-diff";
import { madeByOf } from "./graph-db/index-diff-routes.ts";

/**
 * The engine as a person's shell runs it: init writes the folder's lock file;
 * plan, with -input=false, wants that lock file and a value (-var or
 * TF_VAR_<name>) for every variable with no default, then says No changes.
 */
const ENGINE_PLAN_DOUBLE = `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
if (a[0] === "init") { fs.writeFileSync(".terraform.lock.hcl", ""); process.exit(0); }
if (a[0] !== "plan" || !a.includes("-input=false")) process.exit(2);
if (!fs.existsSync(".terraform.lock.hcl")) { console.log("Error: Inconsistent dependency lock file"); process.exit(1); }
const given = new Set(a.filter((x, i) => a[i - 1] === "-var").map((x) => x.split("=")[0]));
for (const k of Object.keys(process.env)) if (k.startsWith("TF_VAR_")) given.add(k.slice(7));
const src = fs.readdirSync(".").filter((f) => f.endsWith(".tf")).map((f) => fs.readFileSync(f, "utf8")).join("\\n");
for (const m of src.matchAll(/variable\\s+"([^"]+)"\\s*\\{([^}]*)\\}/g)) if (!/default\\s*=/.test(m[2]) && !given.has(m[1])) { console.log("Error: No value for required variable " + m[1]); process.exit(1); }
console.log("No changes. Your infrastructure matches the configuration.");
`;
import { estateNouns } from "./cold-start-providers.ts";
import { forgetPlanAnswers, ENGINE_VERSION, engineInstallDir, readColdStartFacts } from "./cold-start-run.ts";
import { engineAsset, type Download } from "./cold-start-run.ts";
import { createHash } from "node:crypto";
import { heldPlanFile, unitCacheDir, coldStartReportFor, COLD_START_RUN_TABLE, defaultGit, IMPORTS_HEADER, IMPORTS_NOTE, RUN_IDS, headerFirst, TERMINAL_DRIVES, type ReadIdentity, type ResolveTool, type SpawnRun } from "./cold-start-run.ts";

const ACCT = "123456789012";
const resolveOk: ResolveTool = (tool) => (tool === "behold" ? { cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" } : tool === "terraform" ? { cmd: "/usr/local/bin/terraform", pre: [], from: "/usr/local/bin/terraform" } : { cmd: "/usr/local/bin/choudoufu", pre: [], from: "/usr/local/bin/choudoufu" });
const idOf =
  (account?: string): ReadIdentity =>
  async () =>
    account ? { account, how: "test" } : { why: "no answer" };

function fakeChild() {
  const ee = new EventEmitter() as EventEmitter & { pid: number; stdout: PassThrough; stderr: PassThrough; stdin: PassThrough; input: Promise<string>; kill: (s?: string) => boolean };
  ee.pid = 0;
  ee.stdout = new PassThrough();
  ee.stderr = new PassThrough();
  // What behold writes to the child's stdin, once it ends.
  ee.stdin = new PassThrough();
  let text = "";
  ee.stdin.on("data", (d) => (text += String(d)));
  ee.input = new Promise((done) => ee.stdin.on("end", () => done(text)));
  ee.kill = (s?: string) => {
    setImmediate(() => ee.emit("close", null, s ?? "SIGTERM"));
    return true;
  };
  return ee;
}

/**
 * The engine's release, served without the network: a small archive holding a
 * choudoufu file, and a SHA256SUMS that names it. A walk that puts the engine
 * in place downloads, checks and unpacks this as it would the real release.
 */
let engineRelease: { archive: Uint8Array; sums: Uint8Array } | undefined;
const engineDownload: Download = async (url) => {
  if (!engineRelease) {
    const a = engineAsset(ENGINE_VERSION);
    if ("refused" in a) throw new Error(a.refused);
    const d = mkdtempSync(join(tmpdir(), "behold-engine-release-"));
    writeFileSync(join(d, "choudoufu"), "#!/bin/sh\n");
    execFileSync("tar", ["-czf", a.asset, "choudoufu"], { cwd: d });
    const archive = readFileSync(join(d, a.asset));
    engineRelease = { archive, sums: Buffer.from(`${createHash("sha256").update(archive).digest("hex")}  ${a.asset}\n`) };
  }
  return url.endsWith("/SHA256SUMS") ? engineRelease.sums : engineRelease.archive;
};

interface Opts {
  identity?: string;
  /** Variables each folder's check asks for until the run carries TF_VAR_<name>. */
  needs?: Record<string, { name: string; secret?: boolean }[]>;
  /** Addresses a match finds several candidates for, by folder, until a hand line settles them. */
  ambiguous?: Record<string, string>;
  /** app holds a generated secret the engine finds in a matched resource; stock terraform's import of it is replaced until its arguments are ignored. */
  secret?: string;
  /** app's plan overwrites the live secret of aws_ssm_parameter.k in place, until its code ignores the value. */
  overwrite?: boolean;
  /** app reads net's vpc_id through data.terraform_remote_state.net; "main" puts the read in app/main.tf, beside its cloud block. */
  reads?: boolean | "main";
  /** Addresses each folder's plan adds while their block is in its code (not commented out). */
  planAdds?: Record<string, string[]>;
  /** One folder only, at the repository's root (its directory is named "small"). */
  rootOnly?: boolean;
  /** A folder's match report, worked out from the hand lines its pairs file has: the open matches go once a hand line names them. */
  /** app calls module queue from a registry, and a copy of it is in modules/queue; "two" calls it twice in one file. */
  module?: boolean | "two";
  report?: Record<string, (hand: { address: string; id: string }[], env: NodeJS.ProcessEnv) => { ambiguous?: unknown[]; unmatched?: unknown[]; unclaimed?: unknown[]; estate?: string; cannot_tell?: unknown[]; unobserved_kinds?: unknown[]; pairs?: { address: string; id: string; from?: string }[]; unpaired?: { address: string; type: string; status: string; reason?: string }[]; outside_listing?: { address: string; type: string; provider: string; reason: string }[] }>;
  /** More folders beside net and app, each one resource. */
  more?: string[];
  /** live-check before the folder's init: the engine has no provider schema, refuses its types as unadmitted-type, and exits 1 with the document. */
  checkBeforeInit?: boolean;
  /** Entries the imports run refuses, by folder, given the run's environment. */
  refused?: (root: string, env: NodeJS.ProcessEnv) => { address: string; reason: string }[];
  /** An address whose import the plan finds nothing for, by folder, while imports.tf names it. */
  planGone?: Record<string, string>;
  /** app's plan updates aws_vpc.main's tags, and the engine's -classify-plan says so: quiet, writing, or no document. "two": aws_subnet.a's tags too, both writing; each update goes once its block ignores tags. */
  classify?: "quiet" | "writing" | "none" | "two";
  /** Fields the engine adds to each writing update of -classify-plan: unasked, class. */
  writing?: Record<string, unknown>;
  /** app is deployed twice, prod and stage, each with its variables file, pairs file, imports file and local state. */
  deploy?: boolean;
  /** With secret: the engine reads the secret back from nothing. The plan read holds aws_ssm_parameter.p's live value, so behold reads it back itself. */
  lostSecret?: boolean;
  /** Folders whose plan succeeds with text behold cannot read as a plan. */
  planUnread?: string[];
  /** The saved plan is a zip archive, as terraform writes it: its tfplan member holds every TF_VAR_ value the run had, in clear, and the plan read names them as variables. */
  planArchive?: boolean;
  /** Per folder, a sensitive variable one of its own resources holds: the engine reads it back from that resource once a pairs line names it. */
  /** A variable a folder's own resource holds, as -read-variable reads it back once paired; with error, the engine's refusal in its place. */
  held?: Record<string, { name: string; address: string; value: string; attribute?: string; error?: string }>;
  /** A folder's saved plan as terraform show -json gives it, worked out from the folder (its code and pairs file); undefined falls through to the stock ones. */
  show?: (root: string, cwd: string) => object | undefined;
  /** Planted secret values: every show of a plan carries a sensitive output and a sensitive attribute holding them, and the engine's output -json a sensitive output. */
  plant?: { output: string; attr: string };
  /** The plan document -classify-plan answers with, in place of the stock one; a function gets the plan the engine read. */
  classifyPlan?: Record<string, unknown> | ((text: string) => Record<string, unknown>);
  /** The second listing's difference from the first, in place of none. */
  indexDiff?: Record<string, unknown>;
  /** A folder's terraform plan text, worked out from the folder; undefined falls through to the stock ones. */
  planText?: (root: string, cwd: string) => string | undefined;
  /** A folder's dry run document (live-import -ids without -approve), in place of the stock one; undefined falls through. */
  dry?: (root: string, cwd: string, env: NodeJS.ProcessEnv) => object | undefined;
  /** The engine pairs other families' listings (-index-scope), and a kubernetes listing writes its index under the cluster of the context it names. */
  k8s?: boolean;
  /** terraform init's output for a folder, with exit 1: the stand-in prints it instead of initializing. */
  tfInit?: (root: string) => string | undefined;
  /** What terraform init writes to the folder's .terraform.lock.hcl, by folder, when it initializes. */
  lockOnInit?: (root: string) => string | undefined;
  /** The imports run gives aws_vpc.main no ownership marker, with this reason in the engine's words. */
  noMarker?: string;
  /** app's check finds its provider names no credentials until its run's environment has this setting. */
  providerCreds?: string;
}


/** Every file under a folder, at any depth; none for a folder that is gone. */
function allFilesUnder(dir: string): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? allFilesUnder(p) : [p];
  });
}

/** Every file under the harness's folders (repository, cache, data, config, home) and this process's held-plan folders in the temp folder, searched for the planted values after exit. */
function plantedHits(h: { base: string }, planted: readonly string[]): string[] {
  const roots = [h.base, ...readdirSync(tmpdir()).filter((n) => n.startsWith("behold-plans-")).map((n) => join(tmpdir(), n))];
  return roots.flatMap((r) => findSecrets(r, planted, { maxDepth: 12 }).map((x) => `${x.file}${x.member ? `!${x.member}` : ""}`));
}

/** A project of two folders, net and app, each one resource behind a cloud block, and the stand-ins around the app. */
function harness(o: Opts = {}) {
  const base = mkdtempSync(join(tmpdir(), "behold-cs-cli-"));
  const dir = join(base, o.rootOnly ? "small" : "repo");
  const cache = join(base, "cache");
  const data = join(base, "data");
  const ROOTS = o.rootOnly ? ["."] : ["net", "app", ...(o.more ?? [])];
  for (const r of ROOTS) {
    mkdirSync(join(dir, r), { recursive: true });
    writeFileSync(join(dir, r, "main.tf"), `terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "${r}"\n    }\n  }\n}\nprovider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n`);
  }
  if (o.deploy) {
    for (const d of ["prod", "stage"]) writeFileSync(join(dir, "app", `${d}.tfvars`), `env = "${d}"\n`);
    writeFileSync(join(dir, "app", "main.tf"), readFileSync(join(dir, "app", "main.tf"), "utf8").replace('name = "app"', 'tags = ["app"]') + 'variable "env" {\n  type = string\n}\n');
  }
  if (o.module) {
    const call = (n: string) => `module "${n}" {\n  source  = "app.terraform.io/acme/queue/aws"\n  version = "1.0.0"\n}\n`;
    writeFileSync(join(dir, "app", "mod.tf"), o.module === "two" ? `${call("orders_queue")}\n${call("shipments_queue")}` : call("queue"));
    mkdirSync(join(dir, "modules", "queue"), { recursive: true });
    writeFileSync(join(dir, "modules", "queue", "main.tf"), 'resource "aws_sqs_queue" "q" {}\n');
  }
  if (o.overwrite) writeFileSync(join(dir, "app", "key.tf"), `resource "aws_ssm_parameter" "k" {\n  name  = "/k"\n  type  = "SecureString"\n  value = var.k\n}\n\nvariable "k" {\n  type    = string\n  default = "new"\n}\n`);
  if (o.classify === "two") writeFileSync(join(dir, "app", "subnet.tf"), 'resource "aws_subnet" "a" {}\n');
  /** Whether a resource block in app ignores a change: its text up to the next block names ignore_changes. */
  const ignoresIn = (address: string) => {
    const [t, n] = address.split(".");
    const code = readdirSync(join(dir, "app")).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(dir, "app", f), "utf8")).join("\n");
    const block = new RegExp(`resource "${t}" "${n}" \\{[\\s\\S]*?(?=\\nresource |$)`).exec(code);
    return !!block && block[0].includes("ignore_changes");
  };
  const keyKept = () => existsSync(join(dir, "app", "key.tf")) && readFileSync(join(dir, "app", "key.tf"), "utf8").includes("ignore_changes");
  if (o.reads) {
    writeFileSync(join(dir, "app", o.reads === "main" ? "main.tf" : "remote.tf"), `${o.reads === "main" ? readFileSync(join(dir, "app", "main.tf"), "utf8") : ""}` + 'data "terraform_remote_state" "net" {\n  backend = "remote"\n\n  config = {\n    organization = "acme"\n    workspaces = {\n      name = "net"\n    }\n  }\n}\n');
    writeFileSync(join(dir, "app", "locals.tf"), "locals {\n  vpc = data.terraform_remote_state.net.outputs.vpc_id\n}\n");
  }
  if (o.secret) writeFileSync(join(dir, "app", "secret.tf"), `resource "random_password" "w" {\n  length  = 8\n  special = false\n}\n\nresource "aws_ssm_parameter" "p" {\n  value = random_password.w.result\n}\n`);
  const VAR = "import_random_password_w";
  const ignored = () => existsSync(join(dir, "app", "secret.tf")) && readFileSync(join(dir, "app", "secret.tf"), "utf8").includes("ignore_changes");
  const gen = (root: string) => !!o.secret && root === "app";
  let listed = false;
  /** The engine's side of moving to a new backend: the bucket's settings, the folders the person's line stamped, and what each dry run was given. */
  const engine = { outputs: { net: ["vpc_id"] } as Record<string, string[]>, values: {} as Record<string, string>, bucketOk: false, initFails: false, dryFails: false, stamped: new Set<string>(), dryEnv: [] as { root: string; home: string; vars: string[] }[], published: new Set<string>(), plan: "" as "" | "add" | "inplace" | "secret" | "unread" | "tls" | "two", planIn: "net", planError: "", classify: "" as "" | "unread" | "writing" | "state" | "novalue" | "mixed", releaseUnread: {} as Record<string, { address: string; reason: string }[]>, initSays: "" };
  const calls: { cmd: string; args: string[]; cwd: string }[] = [];
  /** Every run the runner started, with the environment it was given. */
  const runEnvs: { args: string[]; cwd: string; env: NodeJS.ProcessEnv }[] = [];
  /** What each -classify-plan call read from the file behold gave it. */
  const classified: string[] = [];
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const out = (c: ReturnType<typeof fakeChild>, text: string, code = 0) => {
    c.stdout.write(text);
    setTimeout(() => c.emit("close", code, null), 1);
  };
  /** A plan document with the planted values added: a sensitive output, before and after, and a sensitive attribute of a resource the plan imports. */
  const planted = (doc: Record<string, unknown>): Record<string, unknown> => {
    if (!o.plant) return doc;
    const p = o.plant;
    const outputs = { conn: { sensitive: true, type: "string", value: p.output } };
    const secretChange = { address: "aws_ssm_parameter.planted", mode: "managed", type: "aws_ssm_parameter", name: "planted", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "/planted" }, before: { name: "/planted", value: p.attr }, after: { name: "/planted", value: p.attr }, after_unknown: {}, before_sensitive: { value: true }, after_sensitive: { value: true } } };
    return {
      ...doc,
      resource_changes: [...((doc.resource_changes as unknown[]) ?? []), secretChange],
      planned_values: { outputs, root_module: { resources: [{ address: "aws_ssm_parameter.planted", mode: "managed", type: "aws_ssm_parameter", name: "planted", values: { name: "/planted", value: p.attr }, sensitive_values: { value: true } }] } },
      prior_state: { values: { outputs, root_module: { resources: [] } } },
      output_changes: { conn: { actions: ["no-op"], before: p.output, after: p.output, before_sensitive: true, after_sensitive: true } },
      variables: { token: { value: p.attr } },
    };
  };
  const spawn: SpawnRun = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    // Each run's environment, kept apart so a list of calls compares as before.
    runEnvs.push({ args, cwd: opts.cwd, env: { ...opts.env } });
    const c = fakeChild();
    const a = args.join(" ");
    const root = opts.cwd.split("/").pop()!;
    setImmediate(() => {
      if (args.includes("index") && args.includes("kubernetes")) {
        // A kubernetes listing: its index under the cluster of the context it names, as behold index writes it.
        const store = String(opts.env.CHANT_SNAPSHOT_STORE_DIR ?? join(data, "behold"));
        const stamp = new Date(Date.now() + 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
        mkdirSync(join(store, "index", "cloud", "kubernetes", "kind-qfl", "d"), { recursive: true });
        writeFileSync(join(store, "index", "cloud", "kubernetes", "kind-qfl", "d", `${stamp}-ab.json`), "{}");
        return out(c, `behold index: wrote ${stamp}-ab.json under cloud/kubernetes/kind-qfl/d in ${store}\n`);
      }
      if (args.includes("index")) {
        mkdirSync(join(data, "behold", "index"), { recursive: true });
        listed = true;
        return out(c, `aws ${ACCT}: 5 nodes\nbehold index: wrote v1 under cloud/aws/${ACCT}/d in /s\n`);
      }
      if (a.includes("live-check")) {
        const findings: unknown[] = (o.needs?.[root] ?? []).filter((n) => opts.env[`TF_VAR_${n.name}`] === undefined).map((n) => ({ kind: n.secret ? "sensitive_variable" : "unset_variable", file: "main.tf", address: `var.${n.name}`, message: `Variable "${n.name}" has no value` }));
        if (o.providerCreds && root === "app" && opts.env[o.providerCreds] === undefined) findings.push({ kind: "provider_credentials", file: "main.tf", address: 'provider "aws"', message: 'Provider "aws" names no credentials here and the environment gives none.' });
        if (o.module && root === "app" && readFileSync(join(opts.cwd, "mod.tf"), "utf8").includes("app.terraform.io")) findings.push({ kind: "module_source", file: "mod.tf", address: "module.queue", message: "The module comes from the hosted registry" });
        if (o.checkBeforeInit && !existsSync(join(String(opts.env.CHOUDOUFU_DATA_HOME ?? ""), root)))
          return out(c, JSON.stringify({ blocked: true, exit_code: 1, refusals: [{ rule: "unadmitted-type", layer: "lint", reason: "Resource type is outside the live-markers subset", remedy: 'resource type "aws_vpc" is not in the live-markers admission table, and neither the provider\'s identity schema nor this configuration\'s own arguments settled its identity either.', count: 1, types: [{ type: "aws_vpc", count: 1 }] }], hosted_service: { findings } }), 1);
        return out(c, JSON.stringify({ hosted_service: { findings } }));
      }
      if (a.includes("-backend=false")) return out(c, "");
      if (a.includes("live-bucket")) {
        const lifecycle = engine.bucketOk ? { setting: "lifecycle", verdict: "ok", found: 'rule "r" expires noncurrent versions after 30 day(s)' } : { setting: "lifecycle", verdict: "fail", found: "the bucket has no lifecycle configuration" };
        return out(c, JSON.stringify({ bucket: "recs", correct: engine.bucketOk, settings: [{ setting: "versioning", verdict: "ok", found: "versioning is Enabled" }, lifecycle], waived: [] }), engine.bucketOk ? 0 : 1);
      }
      if (args[0]?.startsWith("-chdir=") && args[1] === "init") {
        // A failed prepare can leave the data home half filled.
        mkdirSync(join(String(opts.env.CHOUDOUFU_DATA_HOME), root), { recursive: true });
        return engine.initFails ? out(c, "Error: Failed to query available provider packages\n", 1) : out(c, `${engine.initSays}initialized\n`);
      }
      if (a.includes("live-import") && a.includes("-no-color -ids=") && !a.includes("-imports-out=") && !a.includes("-read-variable=")) {
        if (engine.dryFails) return out(c, "Error: Cannot open the record store\n", 1);
        engine.dryEnv.push({ root, home: String(opts.env.CHOUDOUFU_DATA_HOME), vars: Object.keys(opts.env).filter((k) => k.startsWith("TF_VAR_")) });
        const own = o.dry?.(root, opts.cwd, opts.env);
        if (own) return out(c, JSON.stringify(own));
        return out(c, JSON.stringify({ live_import_ids: "v1", estate: `acme-${root}`, approve: false, bar_holds: true, bar_reason: "", wrote: false, counts: { pairs: 2, refused: 0, missing: 0, would_write: 1, found_by_configuration: 1, record_carried: 0, would_record: 0, not_written: 0 }, entries: [{ address: "aws_vpc.main", status: "VERIFIED", carrier: "tags" }, { address: "aws_route.r", status: "UNTAGGABLE", carrier: "configuration" }], plan: { ran: true, error: "", creates: [], updates: [], deletes: [], replaces: [] }, imports: null }));
      }
      // The outputs a tagged folder has published, and its plan: outputs only unless told otherwise.
      const sub = args[0]?.startsWith("-chdir=") ? args[1] : "";
      // The tool's show of its saved plan: the update the unread mode plans, else nothing.
      if (sub === "show") {
        const mine = root === engine.planIn ? engine.plan : "";
        const vpc = { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], before: { example_flag: null }, after: { example_flag: true }, after_unknown: {} } };
        const route = { address: "aws_route.r", mode: "managed", type: "aws_route", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], before: { example_flag: null }, after: { example_flag: true }, after_unknown: {} } };
        return out(c, JSON.stringify(planted({ resource_changes: mine === "unread" ? [vpc] : mine === "two" ? [vpc, route] : [] })));
      }
      if (sub === "output") return out(c, JSON.stringify({ ...Object.fromEntries([...engine.published].filter((n) => (engine.outputs[root] ?? []).includes(n)).map((n) => [n, { sensitive: false, type: "string", value: engine.values[n] ?? `${n}-${root}` }])), ...(o.plant ? { conn: { sensitive: true, type: "string", value: o.plant.output } } : {}) }));
      if (sub === "plan" && engine.planError && root === engine.planIn) return out(c, engine.planError, 1);
      if (sub === "plan") {
        // The tool's saved plan, when asked for one.
        const planOut = args.find((x) => x.startsWith("-out="))?.slice(5);
        if (planOut) {
          mkdirSync(join(planOut, ".."), { recursive: true });
          writeFileSync(planOut, `engine plan ${root} ${engine.plan}`);
        }
        // A deployment publishes its own outputs: `<name>@<deployment>` once its apply ran.
        const dep = /-var-file=(\w+)\.tfvars/.exec(a)?.[1];
        const unpublished = (engine.outputs[root] ?? []).filter((n) => !engine.published.has(n) && !(dep && engine.published.has(`${n}@${dep}`)));
        const outputs = !unpublished.length ? "" : `Changes to Outputs:\n${unpublished.map((n) => `  + ${n} = "${engine.values[n] ?? (n === "vpc_id" ? "vpc-net" : `${n}-${root}`)}"\n`).join("")}\nYou can apply this plan to save these new output values to the OpenTofu\nstate, without changing any real infrastructure.\n`;
        const mine = root === engine.planIn ? engine.plan : "";
        const inPlace = (line: string) => `  # aws_vpc.main will be updated in-place\n  ~ resource "aws_vpc" "main" {\n${line}\n        id = "vpc-${root}"\n    }\n\n`;
        const res = mine === "unread" ? `${inPlace("      + example_flag = true")}Plan: 0 to add, 1 to change, 0 to destroy.\n\n` : mine === "two" ? `${inPlace("      + example_flag = true")}  # aws_route.r will be updated in-place\n  ~ resource "aws_route" "r" {\n      + example_flag = true\n        id = "r-${root}"\n    }\n\nPlan: 0 to add, 2 to change, 0 to destroy.\n\n` : mine === "add" ? `  # aws_s3_bucket.extra will be created\n  + resource "aws_s3_bucket" "extra" {\n    }\n\nPlan: 1 to add, 0 to change, 0 to destroy.\n\n` : mine === "inplace" ? `${inPlace("      + endpoint_auto_confirms = false")}Plan: 0 to add, 1 to change, 0 to destroy.\n\n` : mine === "secret" ? `${inPlace("      ~ password = (sensitive value)")}Plan: 0 to add, 1 to change, 0 to destroy.\n\n` : mine === "tls" ? `  # tls_private_key.k will be created\n  + resource "tls_private_key" "k" {\n    }\n\n  # aws_secretsmanager_secret_version.s will be updated in-place\n  ~ resource "aws_secretsmanager_secret_version" "s" {\n      ~ secret_string = (sensitive value)\n    }\n\nPlan: 1 to add, 1 to change, 0 to destroy.\n\n` : "";
        const outs = outputs;
        return out(c, res + outs || "No changes. Your infrastructure matches the configuration.\n");
      }
      // The engine stops on a folder with no markers yet: "Direct read could not settle a tag-index-lagged instance", and no document.
      if (a.includes("live-release") && !engine.stamped.has(root)) return out(c, "", 1);
      if (a.includes("live-release")) return out(c, JSON.stringify({ live_release: "v1", estate: `acme-${root}`, approve: false, complete: true, resources: engine.stamped.has(root) ? [{ address: "aws_vpc.main", type: "aws_vpc", id: `vpc-${root}`, keys: ["tofu-estate", "tofu-address"] }] : [], unread: engine.releaseUnread[root] ?? [], records: { prefixes: [], objects: [] } }));
      if (a.includes("-pair-out=")) {
        const file = join(opts.cwd, args.find((x) => x.startsWith("-pair-out="))!.slice("-pair-out=".length));
        const had = existsSync(file) ? readFileSync(file, "utf8") : "";
        const hand = had.split("\n").filter((l) => l.includes('"from":"hand"'));
        const custom = o.report?.[root];
        if (custom) {
          const handPairs = hand.map((l) => JSON.parse(l) as { address: string; id: string });
          const rep = custom(handPairs, opts.env);
          const open = [...((rep.ambiguous as { address: string }[]) || []), ...((rep.unmatched as { address: string }[]) || [])].filter((x) => !handPairs.some((h) => h.address === x.address));
          const amb = ((rep.ambiguous as { address: string }[]) || []).filter((x) => open.includes(x));
          const unm = ((rep.unmatched as { address: string }[]) || []).filter((x) => open.includes(x));
          const more = rep.pairs ?? [];
          // A pair the configuration renders keeps its own source.
          writeFileSync(file, [JSON.stringify({ address: "aws_vpc.main", id: `vpc-${root}`, from: "index:v1" }), ...more.map((x) => JSON.stringify({ ...x, from: x.from ?? "index:v1" })), ...hand].map((l) => `${l}\n`).join(""));
          const unpaired = (rep.unpaired ?? []).filter((x) => !handPairs.some((h) => h.address === x.address));
          const report = { estate: rep.estate ?? root, counts: { declared: 1 + more.length + handPairs.length + open.length + unpaired.length, paired: 1 + more.length, ambiguous: amb.length, unmatched: unm.length }, paired: [{ address: "aws_vpc.main", id: `vpc-${root}`, on: "tags Name", node: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-${root}` }, ...more.map((x) => ({ ...x, on: "tags Name", node: `aws/${ACCT}/us-east-1/listed/${x.id}` }))], ambiguous: amb, unmatched: unm, unclaimed: rep.unclaimed ?? [], ...(rep.unpaired ? { unpaired } : {}), ...(rep.outside_listing ? { outside_listing: rep.outside_listing } : {}), ...(rep.cannot_tell ? { cannot_tell: rep.cannot_tell, unobserved_kinds: rep.unobserved_kinds ?? [] } : {}) };
          writeFileSync(`${file}.report.json`, JSON.stringify(report));
          return out(c, JSON.stringify(report));
        }
        const amb = o.ambiguous?.[root];
        const settled = !amb || hand.some((l) => l.includes(`"${amb}"`));
        const lines = settled ? (hand.length ? hand : [JSON.stringify({ address: "aws_vpc.main", id: `vpc-${root}`, from: "index:v1" }), ...(gen(root) ? [JSON.stringify({ address: "aws_ssm_parameter.p", id: "/p", from: "index:v1" })] : [])]) : [];
        writeFileSync(file, lines.map((l) => `${l}\n`).join(""));
        const report = {
          counts: { declared: 1, paired: settled ? 1 : 0, ambiguous: settled ? 0 : 1, unmatched: 0 },
          paired: settled ? [{ address: "aws_vpc.main", id: `vpc-${root}`, on: "tags Name", node: `aws/${ACCT}/us-east-1/AWS::EC2::VPC/vpc-${root}` }] : [],
          ambiguous: settled ? [] : [{ address: amb, reason: "two match", candidates: [{ listedType: "AWS::EC2::VPC", nativeId: "vpc-a", node: "x", line: JSON.stringify({ address: amb, id: "vpc-a", from: "hand" }) }, { listedType: "AWS::EC2::VPC", nativeId: "vpc-b", node: "y", line: JSON.stringify({ address: amb, id: "vpc-b", from: "hand" }) }] }],
          unmatched: [],
          ...(gen(root) ? { not_listed: [{ addresses: ["random_password.w"] }] } : {}),
          next: "Check the pairs, which writes nothing: choudoufu live-import -ids=pairs.jsonl",
        };
        writeFileSync(`${file}.report.json`, JSON.stringify(report));
        return out(c, JSON.stringify(report));
      }
      // The engine knows its own imports file by its first bytes: any other file declaring the variable makes it one it cannot read.
      const ownImports = (f: string) => !existsSync(f) || readFileSync(f, "utf8").startsWith(IMPORTS_HEADER);
      if (a.includes("-read-variable=")) {
        // A variable a folder's own resource holds: read back from that resource once a pairs line names it.
        const held = o.held?.[root];
        const asked = /-read-variable=(\S+)/.exec(a)![1]!;
        if (held && held.name === asked) {
          const paired = existsSync(join(opts.cwd, "pairs.jsonl")) && readFileSync(join(opts.cwd, "pairs.jsonl"), "utf8").includes(`"${held.address}"`);
          if (paired && held.error) return out(c, JSON.stringify({ variable: asked, address: held.address, attribute: held.attribute ?? "value", error: held.error }), 1);
          return paired ? out(c, JSON.stringify({ variable: asked, address: held.address, attribute: held.attribute ?? "value", value: held.value })) : out(c, JSON.stringify({ variable: asked, error: `No pair in pairs.jsonl names ${held.address}.value, so there is nothing to read.` }), 1);
        }
        if (!ownImports(join(opts.cwd, "imports.tf"))) return out(c, JSON.stringify({ variable: VAR, error: `Variable "${VAR}" is not one this can read: it is not declared, it already has a value, or something other than a resource argument set to exactly var.${VAR} reads it.` }), 1);
        return out(c, JSON.stringify({ variable: VAR, address: "aws_ssm_parameter.p", attribute: "value", value: o.secret }));
      }
      const importsOut = (args.find((x) => x.startsWith("-imports-out=")) ?? "-imports-out=imports.tf").slice("-imports-out=".length);
      if (a.includes("-imports-out=") && !ownImports(join(opts.cwd, importsOut))) return out(c, "Error: The -imports-out file was not written by live-import\n", 1);
      if (a.includes("-imports-out=")) {
        const extra = gen(root) && !o.lostSecret ? `\nimport {\n  to = random_password.w\n  id = var.${VAR}\n}\n\nvariable "${VAR}" {\n  type = string\n}\n` : "";
        writeFileSync(join(opts.cwd, importsOut), `${IMPORTS_HEADER}\nimport {\n  to = aws_vpc.main\n  id = "vpc-${root}"\n}\n${extra}`);
        const recovered = gen(root) && !o.lostSecret ? [{ address: "random_password.w", found_in: { address: "aws_ssm_parameter.p", attribute: "value" }, secret: true, import_id_variable: VAR }] : [];
        const refused = (o.refused?.(root, opts.env) ?? []).map((x) => ({ ...x, status: "REFUSED" }));
        return out(c, JSON.stringify({ entries: [{ address: "aws_vpc.main", status: "IMPORT", ...(o.noMarker ? { ownership: "none", ownership_reason: o.noMarker } : {}) }, ...refused], recovered }));
      }
      if (args[0] === "init") {
        const bad = o.tfInit?.(root);
        if (bad !== undefined) return out(c, bad, 1);
        const lock = o.lockOnInit?.(root);
        if (lock !== undefined) writeFileSync(join(opts.cwd, ".terraform.lock.hcl"), lock);
        return out(c, "Terraform has been successfully initialized!\n");
      }
      if (args[0] === "plan" && a.includes("-generate-config-out=")) {
        // terraform's generator: code for each import block with none, or an error naming one.
        const to = args.find((x) => x.startsWith("-generate-config-out="))!.slice("-generate-config-out=".length);
        const blocks = [...readFileSync(join(opts.cwd, "generated-imports.tf"), "utf8").matchAll(/to = (\S+)\.(\S+)/g)];
        const bad = blocks.find((b) => b[2]!.includes("bad"));
        writeFileSync(
          to,
          blocks
            .filter((b) => b !== bad)
            .map((b) => `resource "${b[1]}" "${b[2]}" {\n  name = "${b[2]}"\n}\n`)
            .join("\n"),
        );
        return bad ? out(c, `Plan: ${blocks.length} to import, 0 to add, 0 to change, 0 to destroy.\n\nError: Conflicting configuration arguments\n\n  with ${bad[1]}.${bad[2]},\n`, 1) : out(c, `Plan: ${blocks.length} to import, 0 to add, 0 to change, 0 to destroy.\n`);
      }
      if (args[0] === "plan") {
        const planOut = args.find((x) => x.startsWith("-out="))!.slice(5);
        mkdirSync(join(planOut, ".."), { recursive: true });
        const tfVars = Object.entries(opts.env).filter(([k]) => k.startsWith("TF_VAR_"));
        writeFileSync(planOut, o.planArchive ? zipOf({ tfplan: `variables ${tfVars.map(([k, v]) => `${k.slice(7)}=${v}`).join(" ")}`, tfstate: "{}", "tfconfig/main.tf": "" }) : "plan");
        if (o.planUnread?.includes(root)) return out(c, "aws_vpc.main: Refreshing state... [id=v]\n");
        const own = o.planText?.(root, opts.cwd);
        if (own !== undefined) return out(c, own);
        const gone = o.planGone?.[root];
        if (gone && readFileSync(join(opts.cwd, "imports.tf"), "utf8").includes(gone)) {
          c.stderr.write(`Error: Cannot import non-existent remote object\n\nWhile attempting to import an existing object to "${gone}", the provider detected that no object exists with the given id.\n`);
          return out(c, "", 1);
        }
        if (gen(root) && !existsSync(join(opts.cwd, "terraform.tfstate"))) {
          // Stock terraform prints the import id in clear.
          const shown = opts.env[`TF_VAR_${VAR}`] ? `random_password.w: Preparing import... [id=${opts.env[`TF_VAR_${VAR}`]}]\n` : "";
          const imported = readFileSync(join(opts.cwd, "imports.tf"), "utf8").includes("random_password.w") || (!!o.lostSecret && existsSync(join(opts.cwd, "imports-by-value.tf")) && opts.env[`TF_VAR_${VAR}`] === o.secret);
          if (o.lostSecret && imported) return out(c, `${shown}Plan: 2 to import, 0 to add, 0 to change, 0 to destroy.\n`);
          if (!imported) return out(c, `${shown}  # random_password.w will be created\nPlan: 1 to import, 1 to add, 0 to change, 0 to destroy.\n`);
          return out(c, ignored() ? `${shown}Plan: 2 to import, 0 to add, 0 to change, 0 to destroy.\n` : `${shown}  # random_password.w must be replaced\nPlan: 2 to import, 1 to add, 0 to change, 1 to destroy.\n`);
        }
        if (existsSync(join(opts.cwd, "generated.tf")) && !existsSync(join(opts.cwd, ".applied-generated"))) return out(c, "Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
        // A deployment's plan: its own state file, named by its variables file.
        const dep = /-var-file=(\w+)\.tfvars/.exec(a)?.[1];
        if (dep) return out(c, existsSync(join(opts.cwd, `terraform.${dep}.tfstate`)) ? "No changes. Your infrastructure matches the configuration.\n" : "Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
        const code = readdirSync(opts.cwd).filter((f) => f.endsWith(".tf")).map((f) => readFileSync(join(opts.cwd, f), "utf8")).join("\n");
        // An instance is planned while its block is in the code; a commented line names nothing.
        const live = code.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
        const adds = (o.planAdds?.[root] ?? []).filter((a) => {
          // A module's resource is planned while its module call is in the code.
          const mod = /^module\.([^.[]+)\./.exec(a);
          if (mod) return new RegExp(`(?:^|\\n)module "${mod[1]}" \\{`).test(live);
          const m = /^([^.]+)\.([^.[]+)(?:\[(.+)\])?$/.exec(a)!;
          const blk = new RegExp(`(?:^|\\n)resource "${m[1]}" "${m[2]}" \\{[\\s\\S]*?(?=\\nresource |$)`).exec(live);
          // A for_each over a literal names its keys; over anything else, every key is planned.
          const literal = /for_each\s*=\s*(?:toset\(\s*)?[[{]/.test(blk ? blk[0] : "");
          return !!blk && (!m[3] || !literal || blk[0].includes(m[3]));
        });
        const done = existsSync(join(opts.cwd, "terraform.tfstate"));
        if (adds.length) return out(c, `${adds.map((a) => `  # ${a} will be created\n  + resource "${a.replace(/^(module\.[^.]+\.)+/, "").split(".")[0]}" "${a.replace(/^(module\.[^.]+\.)+/, "").split(".")[1]}" {\n    }\n\n`).join("")}Plan: ${done ? 0 : 1} to import, ${adds.length} to add, 0 to change, 0 to destroy.\n`);
        return out(c, existsSync(join(opts.cwd, "terraform.tfstate")) ? "No changes. Your infrastructure matches the configuration.\n" : "Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.\n");
      }
      const shown = args[0] === "show" && o.show ? o.show(root, opts.cwd) : undefined;
      if (shown) return out(c, JSON.stringify(planted(shown as Record<string, unknown>)));
      if (args[0] === "show" && gen(root) && o.lostSecret && !existsSync(join(opts.cwd, "terraform.tfstate"))) {
        const byValue = existsSync(join(opts.cwd, "imports-by-value.tf"));
        return out(c, JSON.stringify({ resource_changes: [{ address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "v" }, before: {}, after: {} } }, { address: "aws_ssm_parameter.p", mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "/p" }, before: { name: "/p", value: o.secret }, after: { name: "/p", value: o.secret }, before_sensitive: { value: true }, after_sensitive: { value: true } } }, ...(byValue ? [] : [{ address: "random_password.w", mode: "managed", type: "random_password", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["create"], before: null, after: { special: false }, after_unknown: { result: true } } }])] }));
      }
      if (args[0] === "show" && gen(root) && !ignored() && !existsSync(join(opts.cwd, "terraform.tfstate")))
        return out(c, JSON.stringify({ resource_changes: [{ address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: "v" }, before: {}, after: {} } }, { address: "random_password.w", mode: "managed", type: "random_password", provider_name: "registry.terraform.io/hashicorp/random", change: { actions: ["delete", "create"], importing: { id: "(sensitive)" }, before: { special: true }, after: { special: false }, after_unknown: {} } }] }));
      if (args[0] === "show" && o.overwrite && root === "app" && !keyKept() && !existsSync(join(opts.cwd, "terraform.tfstate")))
        return out(c, JSON.stringify({ resource_changes: [{ address: "aws_ssm_parameter.k", mode: "managed", type: "aws_ssm_parameter", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: "/k" }, before: { name: "/k", value: "LIVE-SECRET-1", version: 3 }, after: { name: "/k", value: "NEW-SECRET-2" }, after_unknown: { version: true }, before_sensitive: { value: true }, after_sensitive: { value: true } } }], configuration: { root_module: { resources: [{ address: "aws_ssm_parameter.k", expressions: { value: { references: ["var.k"] } } }] } } }));
      const updating = !o.classify ? [] : ["aws_vpc.main", ...(o.classify === "two" ? ["aws_subnet.a"] : [])].filter((x) => !ignoresIn(x));
      if (args[0] === "show" && o.classify && root === "app" && updating.length && !existsSync(join(opts.cwd, "terraform.tfstate")))
        return out(c, JSON.stringify({ resource_changes: updating.map((x) => ({ address: x, mode: "managed", type: x.split(".")[0], provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["update"], importing: { id: `${x.split(".")[1]}-app` }, before: { tags: {}, tags_all: { team: "a" } }, after: { tags: { team: "a" }, tags_all: { team: "a" } }, after_unknown: {} } })) }));
      if (a.includes("-classify-plan=")) {
        const from = a.split("-classify-plan=")[1]!.split(" ")[0]!;
        if (from === "-") return void c.input.then((t) => answerClassify(c, t));
        return answerClassify(c, readFileSync(from, "utf8"));
      }
      if (args[0] === "show" && o.planArchive) {
        const vars = Object.entries(opts.env).filter(([k]) => k.startsWith("TF_VAR_"));
        return out(c, JSON.stringify({ variables: Object.fromEntries(vars.map(([k, v]) => [k.slice(7), { value: v }])), configuration: { root_module: { variables: Object.fromEntries(vars.map(([k]) => [k.slice(7), { sensitive: true }])) } }, resource_changes: [{ address: "aws_vpc.main", mode: "managed", type: "aws_vpc", provider_name: "registry.terraform.io/hashicorp/aws", change: { actions: ["no-op"], importing: { id: `vpc-${root}` }, before: {}, after: {} } }] }));
      }
      if (args[0] === "show") return out(c, o.plant ? JSON.stringify(planted({})) : "{}");
      return out(c, "", 0);
    });
    return c as unknown as ReturnType<SpawnRun>;
  };
  /** The engine's -classify-plan: what it read of the plan, and its document. */
  const answerClassify = (c: ReturnType<typeof fakeChild>, text: string) => {
    classified.push(text);
    if (o.classify === "none") return out(c, "flag provided but not defined: -classify-plan\n", 1);
    // The tool's own plan of a tagged folder: the unread proof's class, or a writing update.
    if (engine.classify === "unread") return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan: { ran: true, update: 1, quiet_updates: [{ address: "aws_vpc.main", classes: ["unread_only"], unread_only: ["example_flag"], attribute_classes: { example_flag: "unread_only" } }], writing_updates: [] } }));
    // The newer engine's two lists: a state-only update, and one that keeps every value while the provider's update runs.
    if (engine.classify === "state") return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan: { ran: true, update: 1, quiet_updates: [{ address: "aws_vpc.main", classes: ["sensitivity_only"] }], no_value_change_updates: [], writing_updates: [] } }));
    if (engine.classify === "novalue") return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan: { ran: true, update: 1, quiet_updates: [], no_value_change_updates: [{ address: "aws_vpc.main", classes: ["unread_only"], unread_only: ["example_flag"], attribute_classes: { example_flag: "unread_only" }, reason: "The provider never reads example_flag back." }], writing_updates: [] } }));
    // A writing update beside one that keeps every value: both kinds in one plan.
    if (engine.classify === "mixed") return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan: { ran: true, update: 2, quiet_updates: [], no_value_change_updates: [{ address: "aws_route.r", classes: ["unread_only"], unread_only: ["example_flag"], attribute_classes: { example_flag: "unread_only" }, reason: "The provider never reads example_flag back." }], writing_updates: [{ address: "aws_vpc.main", attributes: ["example_flag"] }] } }));
    if (engine.classify === "writing") return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan: { ran: true, update: 1, quiet_updates: [], writing_updates: [{ address: "aws_vpc.main", attributes: ["example_flag"] }] } }));
    if (o.classifyPlan) return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan: typeof o.classifyPlan === "function" ? o.classifyPlan(text) : o.classifyPlan }));
    const plan = o.classify === "quiet" ? { ran: true, update: 1, quiet_updates: [{ address: "aws_vpc.main", classes: ["merged_view_unchanged"], merged_view_unchanged: ["tags.team:tags_all"], attribute_classes: { "tags.team:tags_all": "merged_view_unchanged" } }], writing_updates: [] } : { ran: true, update: 1, quiet_updates: [], writing_updates: ["aws_vpc.main", "aws_subnet.a"].filter((x) => text.includes(`"${x}"`)).map((x) => ({ address: x, attributes: ["tags"], ...(o.writing || {}) })) };
    return out(c, JSON.stringify({ format: "live-import-classify/v1", plan_file: "p", plan }));
  };
  const sections = () => {
    const outS: unknown[] = [];
    for (const [r, name] of ROOTS.flatMap((r) => ["pairs.jsonl", ...(o.deploy && r === "app" ? ["prod.pairs.jsonl", "stage.pairs.jsonl"] : [])].map((n) => [r, n] as const))) {
      const f = join(dir, r, name);
      if (!existsSync(f)) continue;
      const kept = coldStartReportFor(dir, cache, f)!;
      const report = existsSync(kept) ? JSON.parse(readFileSync(kept, "utf8")) : existsSync(`${f}.report.json`) ? JSON.parse(readFileSync(`${f}.report.json`, "utf8")) : undefined;
      const lines = readFileSync(f, "utf8").split("\n").filter(Boolean).length;
      const rel = r === "." ? "" : `${r}/`;
      outS.push({ root: r, file: `${rel}${name}`, rule: `pairs:${name}`, reportFile: report ? `${rel}pairs.jsonl.report.json` : "", ...(report ? { report } : {}), pairs: { lines, edges: lines, notInListing: [], noDeclared: [] } });
    }
    return outS;
  };
  const intercept: ColdStartCliIO["intercept"] = (path, init) => {
    if (init && init.method === "POST") posts.push({ path, body: JSON.parse(String(init.body)) });
    const p = path.split("?")[0];
    if (p === "/api/cold-start" && o.rootOnly) return Response.json({ dir, roots: [{ dir: ".", blocks: 1, aws: 1, cloud: true, state: false }], declared: { blocks: 1, aws: 1, types: ["aws_vpc"], unmapped: [], regions: ["us-east-2"] }, cloud: true, state: false, nodes: [] });
    if (p === "/api/cold-start") return Response.json({ dir, roots: ["app", "net", ...(o.more ?? [])].map((r) => ({ dir: r, blocks: 1, aws: 1, cloud: true, state: false })), declared: { blocks: 2 + (o.more ?? []).length, aws: 2 + (o.more ?? []).length, types: ["aws_vpc"], unmapped: [], regions: ["us-east-1"] }, cloud: true, state: false, nodes: engine.stamped.size ? ["app", "net"].map((r) => ({ address: "aws_vpc.main", root: r, source: "engine", ownership: engine.stamped.has(r) ? "bound" : "unowned" })) : [] });
    if (p === "/api/graphdb") return Response.json({ sources: listed ? [{ source: "index", scopeKey: `cloud/aws/${ACCT}/d`, indexVersion: "v1", nodes: 5 }] : [], pairing: sections() });
    if (p === "/api/graphdb/index-diff") return Response.json(o.indexDiff ?? { diff: { unchanged: true, nodes: {} }, tagChanges: [] });
    return undefined;
  };
  const stdout: string[] = [];
  const stderr: string[] = [];
  const reports: string[] = [];
  const io = (over: Partial<ColdStartCliIO> = {}): ColdStartCliIO => ({
    stdout: (t) => void stdout.push(t),
    stderr: (t) => void stderr.push(t),
    isTTY: false,
    env: { PATH: "", XDG_DATA_HOME: data },
    // Whether a browser opens is pinned: never this machine's platform or display.
    platform: "darwin",
    coldStartRun: { spawn, resolve: resolveOk, identity: idOf(o.identity ?? ACCT), cacheRoot: () => cache, git: () => ({ repo: true, branch: "cold-start", changes: [] }), tfVersion: () => "1.9.0", download: engineDownload, ...(o.k8s ? { engineScopes: () => true } : {}) },
    intercept,
    report: async (_p, outDir) => {
      reports.push(outDir);
      return join(outDir, "cold-start.html");
    },
    pollMs: 1,
    ...over,
  });
  const run = async (argv: string[], over: Partial<ColdStartCliIO> = {}) => {
    stdout.length = 0;
    stderr.length = 0;
    const code = await runColdStartCli([dir, ...argv], io(over));
    return { code, out: stdout.join(""), err: stderr.join("") };
  };
  const json = async (argv: string[], over: Partial<ColdStartCliIO> = {}) => {
    const r = await run([...argv, "--json"], over);
    return { ...r, doc: JSON.parse(r.out) };
  };
  /** The person's apply, stood in for: a local state file appears after the plan. */
  const apply = (root: string, deployment = "") => {
    const f = join(dir, root, deployment ? `terraform.${deployment}.tfstate` : "terraform.tfstate");
    // The state an import-only apply leaves: one instance per matched resource of the folder.
    const pairsFile = join(dir, root, deployment ? `${deployment}.pairs.jsonl` : "pairs.jsonl");
    const addrs = existsSync(pairsFile) ? readFileSync(pairsFile, "utf8").split("\n").flatMap((l) => { try { const a = (JSON.parse(l) as { address?: string }).address; return a ? [a] : []; } catch { return []; } }) : [];
    const resources = addrs.map((a) => {
      const m = /^((?:module\.[^.]+\.)*)([^.]+)\.([^.[]+)(?:\[(.+)\])?$/.exec(a)!;
      return { mode: "managed", ...(m[1] ? { module: m[1].slice(0, -1) } : {}), type: m[2], name: m[3], instances: [m[4] ? { index_key: JSON.parse(m[4]) } : {}] };
    });
    writeFileSync(f, JSON.stringify({ version: 4, serial: 1, lineage: "l", resources }));
    const later = new Date(Date.now() + 2000);
    utimesSync(f, later, later);
  };
  const cacheFiles = (): string[] => {
    const outF: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else outF.push(p);
      }
    };
    if (existsSync(cache)) walk(cache);
    return outF;
  };
  /** Live objects no code claims, as net's pairs report names them, and net set up for terraform. */
  const unclaimed = (ids: string[]) => {
    const f = coldStartReportFor(dir, cache, join(dir, "net", "pairs.jsonl"))!;
    const report = JSON.parse(readFileSync(f, "utf8"));
    report.unclaimed = ids.map((id) => ({ node: `aws/${ACCT}/us-east-1/AWS::SQS::Queue/${id}`, type: "aws_sqs_queue", id, name: id, tags: {} }));
    report.paired = [{ address: "aws_vpc.main", id: "vpc-net", native_id: "qfl-prod-vpc" }];
    writeFileSync(f, JSON.stringify(report));
    mkdirSync(join(dir, "net", ".terraform"), { recursive: true });
  };
  return { dir, cache, base, calls, runEnvs, classified, posts, run, json, apply, cacheFiles, reports, unclaimed, engine, io };
}

/** Run one recovery to its end: both folders' state back. */
async function recovered(h: ReturnType<typeof harness>) {
  await h.run(FIRST);
  await h.run(["--answer", "backend.app=write"]);
  await h.run(OLD);
  h.apply("app");
  await h.run(["--answer", "backend.net=write"]);
  h.apply("net");
  const r = await h.run([]);
  expect(r.code).toBe(EXIT.recovered);
}

const CUT: string[] = [];
const FIRST = ["--account", ACCT, "--regions", "us-east-1", "--state", "local", ...CUT];
const OLD = [1, 2, 3, 4].flatMap((n) => ["--answer", `old-service.${n}=done`]);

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

/** A printed line as bash or zsh splits it: words, with single quotes taken off. Only the forms the guide prints. */
function shellSplit(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  let any = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === "'") quoted = false;
      else cur += c;
    } else if (c === "'") {
      quoted = true;
      any = true;
    } else if (c === " ") {
      if (cur || any) out.push(cur);
      cur = "";
      any = false;
    } else {
      // Unquoted, a shell would glob or expand these: the guide never prints them bare.
      expect('[]"*$?<>|;&()`'.includes(c), `${c} bare in ${line}`).toBe(false);
      cur += c;
    }
  }
  if (cur || any) out.push(cur);
  return out;
}

/** The line after "Then run:" or "Answer them all...", as argv for the next run (the command and the directory taken off). */
function pasted(out: string): string[] {
  const lines = out.split("\n");
  const i = lines.findIndex((l) => /^(Then run:|Answer them all|Once each line)/.test(l));
  expect(i, out).toBeGreaterThanOrEqual(0);
  const words = shellSplit(lines[i + 1]!.trim());
  expect(words.slice(0, 2)).toEqual(["behold", "cold-start"]);
  return words.slice(3);
}

const cand = (address: string, name: string, extra: Record<string, unknown> = {}) => ({ listedType: "AWS::EC2::RouteTable", node: `n-${name}`, native_id: name, name, line: JSON.stringify({ address, id: name, from: "hand" }), ...extra });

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

/**
 * A terminal that answers every screen the way a person pressing on through
 * would: Enter at a menu (the marked choice), yes at a typed prompt. Stops
 * after `max` answers. `pick` answers a screen first when it gives a key.
 */
function autoTerm(max = 80, pick: (screen: string) => string | undefined = () => undefined) {
  const out: string[] = [];
  let n = 0;
  const screen = () => out.join("").split(/\n(?=Cold Start )/).at(-1) ?? "";
  return {
    out,
    write: (t: string) => void out.push(t),
    color: false,
    columns: 100,
    live: false,
    key: async () => {
      if (++n > max) throw new Error("out of answers");
      return pick(screen()) ?? "enter";
    },
    line: async (prompt: string, o: { secret?: boolean } = {}) => {
      out.push(prompt);
      if (++n > max) throw new Error("out of answers");
      const a = pick(screen()) ?? "yes";
      if (!o.secret) out.push(a);
      out.push("\n");
      return a;
    },
    screens: () => out.join("").split(/\n(?=Cold Start )/),
  };
}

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

/** A kubeconfig with the cluster kind-qfl behind context kind-kind-qfl, and another context. */
const KUBECONFIG = ["apiVersion: v1", "kind: Config", "current-context: kind-kind-qfl", "clusters:", "- name: kind-qfl", "  cluster:", "    server: https://127.0.0.1:6443", "contexts:", "- name: kind-kind-qfl", "  context:", "    cluster: kind-qfl", "    user: me", "- name: other", "  context:", "    cluster: elsewhere", "    user: me", "users:", "- name: me", "  user:", "    token: t", ""].join("\n");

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

/** Walk a harness to its end: every pasted line taken, every apply stood in for. The outputs, in order. */
async function walkToEnd(h: ReturnType<typeof harness>, argv: string[] = FIRST): Promise<string[]> {
  const outs: string[] = [];
  for (let i = 0; i < 30; i++) {
    const r = await h.run(argv);
    outs.push(r.out);
    if (r.code === EXIT.recovered) return outs;
    if (r.code === EXIT.apply) {
      const m = /cd (\w+) && \S*terraform apply(?: -var-file=(\w+)\.tfvars)?$/m.exec(r.out)!;
      expect(m, r.out).toBeTruthy();
      h.apply(m[1]!, m[2] ?? "");
      argv = [];
      continue;
    }
    argv = pasted(r.out);
  }
  throw new Error(`no end: ${outs.at(-1)}`);
}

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

// A question as --status --json gives it.
type Hq = { code: string; text: string; detail: string[]; choices: { value: string; text: string }[] };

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

/** The wizard's apply, stood in for: each line it runs leaves its folder's state, and its environment is kept. */
const applyRunner = (h: ReturnType<typeof harness>, ran: { line: string; env: NodeJS.ProcessEnv }[] = []) => ({
  runLine: async (line: string, _cwd: string, env: NodeJS.ProcessEnv, on: (l: string) => void) => {
    ran.push({ line, env: { ...env } });
    on("Apply complete! Resources: 1 imported, 0 added, 0 changed, 0 destroyed.");
    const m = /cd (\w+) && \S*terraform apply(?: -var-file=(\w+)\.tfvars)?/.exec(line)!;
    h.apply(m[1]!, m[2] ?? "");
    return 0;
  },
  openUrl: () => undefined,
  copy: () => true,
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
