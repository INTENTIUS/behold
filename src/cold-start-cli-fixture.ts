// The test harness of the terminal guide, shared by src/cold-start-cli-*.test.ts.
// behold cold-start: the guide in a terminal. The run table is stubbed the way
// src/cold-start-run.test.ts stubs it (a fake spawn, a fake identity, the
// tools resolved to fixed paths); the graph pane and the repository read are
// answered in front of the app. Nothing here runs a tool or reads a cloud.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { expect } from "vitest";
import { EXIT, runColdStartCli, type ColdStartCliIO } from "./cold-start-cli.ts";
import { findSecrets, zipOf } from "./secret-scan.ts";
import { ENGINE_VERSION, engineAsset, type Download, coldStartReportFor, IMPORTS_HEADER, type ReadIdentity, type ResolveTool, type SpawnRun } from "./cold-start-run.ts";
import { createHash } from "node:crypto";

/**
 * The engine as a person's shell runs it: init writes the folder's lock file;
 * plan, with -input=false, wants that lock file and a value (-var or
 * TF_VAR_<name>) for every variable with no default, then says No changes.
 */
export const ENGINE_PLAN_DOUBLE = `#!/usr/bin/env node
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

export const ACCT = "123456789012";

export const resolveOk: ResolveTool = (tool) => (tool === "behold" ? { cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" } : tool === "terraform" ? { cmd: "/usr/local/bin/terraform", pre: [], from: "/usr/local/bin/terraform" } : { cmd: "/usr/local/bin/choudoufu", pre: [], from: "/usr/local/bin/choudoufu" });

export const idOf =
  (account?: string): ReadIdentity =>
  async () =>
    account ? { account, how: "test" } : { why: "no answer" };

export function fakeChild() {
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
export let engineRelease: { archive: Uint8Array; sums: Uint8Array } | undefined;

export const engineDownload: Download = async (url) => {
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

export interface Opts {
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
export function allFilesUnder(dir: string): string[] {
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
export function plantedHits(h: { base: string }, planted: readonly string[]): string[] {
  const roots = [h.base, ...readdirSync(tmpdir()).filter((n) => n.startsWith("behold-plans-")).map((n) => join(tmpdir(), n))];
  return roots.flatMap((r) => findSecrets(r, planted, { maxDepth: 12 }).map((x) => `${x.file}${x.member ? `!${x.member}` : ""}`));
}

/** A project of two folders, net and app, each one resource behind a cloud block, and the stand-ins around the app. */
export function harness(o: Opts = {}) {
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
export async function recovered(h: ReturnType<typeof harness>) {
  await h.run(FIRST);
  await h.run(["--answer", "backend.app=write"]);
  await h.run(OLD);
  h.apply("app");
  await h.run(["--answer", "backend.net=write"]);
  h.apply("net");
  const r = await h.run([]);
  expect(r.code).toBe(EXIT.recovered);
}

export const CUT: string[] = [];

export const FIRST = ["--account", ACCT, "--regions", "us-east-1", "--state", "local", ...CUT];

export const OLD = [1, 2, 3, 4].flatMap((n) => ["--answer", `old-service.${n}=done`]);

/** A printed line as bash or zsh splits it: words, with single quotes taken off. Only the forms the guide prints. */
export function shellSplit(line: string): string[] {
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
export function pasted(out: string): string[] {
  const lines = out.split("\n");
  const i = lines.findIndex((l) => /^(Then run:|Answer them all|Once each line)/.test(l));
  expect(i, out).toBeGreaterThanOrEqual(0);
  const words = shellSplit(lines[i + 1]!.trim());
  expect(words.slice(0, 2)).toEqual(["behold", "cold-start"]);
  return words.slice(3);
}

export const cand = (address: string, name: string, extra: Record<string, unknown> = {}) => ({ listedType: "AWS::EC2::RouteTable", node: `n-${name}`, native_id: name, name, line: JSON.stringify({ address, id: name, from: "hand" }), ...extra });

/**
 * A terminal that answers every screen the way a person pressing on through
 * would: Enter at a menu (the marked choice), yes at a typed prompt. Stops
 * after `max` answers. `pick` answers a screen first when it gives a key.
 */
export function autoTerm(max = 80, pick: (screen: string) => string | undefined = () => undefined) {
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

/** A kubeconfig with the cluster kind-qfl behind context kind-kind-qfl, and another context. */
export const KUBECONFIG = ["apiVersion: v1", "kind: Config", "current-context: kind-kind-qfl", "clusters:", "- name: kind-qfl", "  cluster:", "    server: https://127.0.0.1:6443", "contexts:", "- name: kind-kind-qfl", "  context:", "    cluster: kind-qfl", "    user: me", "- name: other", "  context:", "    cluster: elsewhere", "    user: me", "users:", "- name: me", "  user:", "    token: t", ""].join("\n");

/** Walk a harness to its end: every pasted line taken, every apply stood in for. The outputs, in order. */
export async function walkToEnd(h: ReturnType<typeof harness>, argv: string[] = FIRST): Promise<string[]> {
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

// A question as --status --json gives it.
export type Hq = { code: string; text: string; detail: string[]; choices: { value: string; text: string }[] };

/** The wizard's apply, stood in for: each line it runs leaves its folder's state, and its environment is kept. */
export const applyRunner = (h: ReturnType<typeof harness>, ran: { line: string; env: NodeJS.ProcessEnv }[] = []) => ({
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
