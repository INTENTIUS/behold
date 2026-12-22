// Cold Start for code that uses other provider families than AWS: Open reads
// each folder's providers, List runs `behold index` per family with that
// family's scope (into behold's own store, never a git ref), and Match stops
// plainly when the engine pairs only AWS listings. The tools are stubbed the
// way src/cold-start-cli-fixture.ts stubs them; nothing here reads a cloud or a
// cluster.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { EXIT, runColdStartCli, type ColdStartCliIO } from "./cold-start-cli.ts";
import { scriptedTerm } from "./cold-start-wizard.ts";
import { listingUnread, coldStartReportFor, checkRun, finishedListing, listedScopes, listingStoreEnv, parseInputs, unitEnv, type ResolveTool, type SpawnRun } from "./cold-start-run.ts";
import { estateNouns, reportNouns, listingTokenEnv, providerSignInEnv, providerSignInLines, ENGINE_AWS_ONLY, estateFamilies, familyListArgv, folderFamilies, folderScopes, lacksIndexScope, mergePairingReports, pairStages } from "./cold-start-providers.ts";
import { providersOf } from "./cold-start.ts";
import { candidateFilter, envNeedOf, unreadStop, untakenFilter } from "./cold-start-families.ts";

const ACCT = "123456789012";

function tmp(prefix: string) {
  return mkdtempSync(join(tmpdir(), prefix));
}

const KUBECONFIG = (cluster = "kind-qfl", user: Record<string, unknown> = { token: "t" }) =>
  [
    "apiVersion: v1",
    "kind: Config",
    `current-context: kind-${cluster}`,
    "clusters:",
    `- name: ${cluster}`,
    "  cluster:",
    "    server: https://127.0.0.1:6443",
    "contexts:",
    `- name: kind-${cluster}`,
    "  context:",
    `    cluster: ${cluster}`,
    "    user: me",
    "- name: other",
    "  context:",
    "    cluster: elsewhere",
    "    user: me",
    "users:",
    "- name: me",
    "  user:",
    ...Object.entries(user).map(([k, v]) => (typeof v === "object" ? `    ${k}:\n      command: ${String((v as { command: string }).command)}` : `    ${k}: ${String(v)}`)),
    "",
  ].join("\n");

const K8S_MAIN = (ctx: string | undefined) =>
  [
    "terraform {",
    "  required_providers {",
    "    kubernetes = {",
    '      source  = "hashicorp/kubernetes"',
    '      version = "3.3.0"',
    "    }",
    "  }",
    "}",
    'variable "kubeconfig_path" {',
    "  type    = string",
    "}",
    'provider "kubernetes" {',
    "  config_path    = var.kubeconfig_path",
    ...(ctx === undefined ? [] : [`  config_context = "${ctx}"`]),
    "}",
    'resource "kubernetes_namespace" "apps" {',
    "  metadata {",
    '    name = "apps"',
    "  }",
    "}",
    "",
  ].join("\n");

const AWS_MAIN = 'provider "aws" {\n  region = "us-east-1"\n}\nresource "aws_vpc" "main" {}\n';

describe("Open reads each folder's provider families by source address", () => {
  it("names kubernetes from required_providers, aws from a provider block, and keeps others apart", () => {
    const dir = tmp("cs-fam-");
    mkdirSync(join(dir, "k"));
    mkdirSync(join(dir, "mixed"));
    mkdirSync(join(dir, "plain"));
    writeFileSync(join(dir, "k", "main.tf"), K8S_MAIN("kind-kind-qfl"));
    writeFileSync(join(dir, "mixed", "main.tf"), `${AWS_MAIN}${K8S_MAIN(undefined)}terraform {\n  required_providers {\n    random = {\n      source = "hashicorp/random"\n    }\n  }\n}\n`);
    writeFileSync(join(dir, "plain", "main.tf"), AWS_MAIN);
    expect(folderFamilies(join(dir, "k")).map((f) => f.family)).toEqual(["kubernetes"]);
    expect(folderFamilies(join(dir, "mixed")).map((f) => f.family).sort()).toEqual(["aws", "kubernetes"]);
    expect(folderFamilies(join(dir, "plain")).map((f) => f.family)).toEqual(["aws"]);
    expect(estateFamilies([join(dir, "k")])).toEqual(["kubernetes"]);
    const p = providersOf(dir, [{ dir: "mixed" } as never]);
    expect(p[0]!.families.map((f) => f.family).sort()).toEqual(["aws", "kubernetes"]);
    expect(p[0]!.other.map((o) => o.source)).toContain("hashicorp/random");
  });
});

describe("each family's scope", () => {
  function kfolder(ctx: string | undefined, cfg = KUBECONFIG()) {
    const dir = tmp("cs-k8s-");
    writeFileSync(join(dir, "main.tf"), K8S_MAIN(ctx));
    const kc = join(dir, "kubeconfig");
    writeFileSync(kc, cfg);
    return { dir, kc };
  }

  it("kubernetes: the context the code names, its cluster as the scope id", () => {
    const { dir, kc } = kfolder("kind-kind-qfl");
    const r = folderScopes(dir, "k", { env: {}, vars: { kubeconfig_path: kc } });
    expect(r.stops).toEqual([]);
    expect(r.scopes).toEqual([{ family: "kubernetes", scopeId: "kind-qfl", kubeconfig: kc, context: "kind-kind-qfl", words: "Cluster kind-qfl (context kind-kind-qfl, your code)." }]);
    expect(familyListArgv(r.scopes[0]!)).toEqual(["index", "kubernetes", "--kubeconfig", kc, "--context", "kind-kind-qfl"]);
  });

  it("kubernetes: the kubeconfig's current context when the code names none, said as such", () => {
    const { dir, kc } = kfolder(undefined);
    const r = folderScopes(dir, "k", { env: {}, vars: { kubeconfig_path: kc } });
    expect(r.scopes[0]!.context).toBe("kind-kind-qfl");
    expect(r.scopes[0]!.words).toMatch(/current context/);
  });

  it("kubernetes: a variable with no value is a usage stop with its --var line, and nothing is guessed", () => {
    const { dir } = kfolder("kind-kind-qfl");
    const r = folderScopes(dir, "k", { env: {}, vars: {} });
    expect(r.scopes).toEqual([]);
    expect(r.stops[0]).toMatchObject({ kind: "usage", lines: ["--var kubeconfig_path=<kubeconfig file>"] });
  });

  it("kubernetes: a kubeconfig path that is only a variable's default, lacking the context, is a usage stop with its --var line", () => {
    const { dir, kc } = kfolder("kind-kind-qfl", KUBECONFIG("other"));
    writeFileSync(join(dir, "main.tf"), K8S_MAIN("kind-kind-qfl").replace('variable "kubeconfig_path" {\n  type    = string\n', `variable "kubeconfig_path" {\n  type    = string\n  default = "${kc}"\n`));
    const r = folderScopes(dir, "k", { env: {}, vars: {} });
    expect(r.stops[0]).toMatchObject({ kind: "usage", lines: ["--var kubeconfig_path=<kubeconfig file>"] });
    expect(r.stops[0]!.text[0]).toMatch(/the default of var\.kubeconfig_path, has no context kind-kind-qfl/);
    expect(folderScopes(dir, "k", { env: {}, vars: { kubeconfig_path: join(dir, "missing") } }).stops[0]!.kind).toBe("fix");
  });

  it("kubernetes: a context read from another folder's output is read there, from its variable", () => {
    const base = tmp("cs-k8s-up-");
    const kc = join(base, "kubeconfig");
    writeFileSync(kc, KUBECONFIG());
    mkdirSync(join(base, "platform"));
    mkdirSync(join(base, "orders"));
    writeFileSync(join(base, "platform", "main.tf"), K8S_MAIN("kind-kind-qfl"));
    writeFileSync(join(base, "platform", "outputs.tf"), 'output "kube_context" {\n  value = var.kube_context\n}\n');
    writeFileSync(join(base, "orders", "main.tf"), 'provider "kubernetes" {\n  config_context = data.terraform_remote_state.platform.outputs.kube_context\n}\nresource "kubernetes_namespace_v1" "x" {}\n');
    const upstream = (dir: string, name: string) => (dir === join(base, "orders") && name === "platform" ? { dir: join(base, "platform"), label: "platform" } : undefined);
    const without = folderScopes(join(base, "orders"), "orders", { env: { KUBE_CONFIG_PATH: kc }, vars: {} });
    expect(without.stops[0]!.text[0]).toMatch(/cannot read that before the folder is planned/);
    const asked = folderScopes(join(base, "orders"), "orders", { env: { KUBE_CONFIG_PATH: kc }, vars: {}, upstream });
    expect(asked.stops[0]).toMatchObject({ kind: "usage", lines: ["--var kube_context=<context>"] });
    // The stop says where the folder's value comes from: the other folder's output, and the variable there.
    expect(asked.stops[0]!.text[0]).toBe("orders: its kubernetes provider names its context with platform's output kube_context (var.kube_context in platform), which has no value. behold lists no context the code does not name.");
    const r = folderScopes(join(base, "orders"), "orders", { env: { KUBE_CONFIG_PATH: kc }, vars: { kube_context: "kind-kind-qfl" }, upstream });
    // KUBECONFIG alone: the provider would read no kubeconfig, so the stop names KUBE_CONFIG_PATH.
    const only = folderScopes(join(base, "orders"), "orders", { env: { KUBECONFIG: kc }, vars: { kube_context: "kind-kind-qfl" }, upstream });
    expect(only.stops[0]).toMatchObject({ kind: "usage", lines: [`export KUBE_CONFIG_PATH=${kc}`] });
    expect(r.scopes).toEqual([{ family: "kubernetes", scopeId: "kind-qfl", kubeconfig: kc, context: "kind-kind-qfl", words: "Cluster kind-qfl (context kind-kind-qfl, platform's output kube_context)." }]);
  });

  it("kubernetes: a context read from another folder's published estate outputs: its published value, else its variable, else it waits for the publish and asks no code edit", () => {
    const base = tmp("cs-k8s-est-");
    const kc = join(base, "kubeconfig");
    writeFileSync(kc, KUBECONFIG());
    mkdirSync(join(base, "platform"));
    mkdirSync(join(base, "access"));
    writeFileSync(join(base, "platform", "main.tf"), K8S_MAIN("kind-kind-qfl"));
    writeFileSync(join(base, "platform", "outputs.tf"), 'output "kube_context" {\n  value = var.kube_context\n}\noutput "made" {\n  value = kubernetes_namespace.apps.metadata[0].name\n}\n');
    writeFileSync(join(base, "access", "main.tf"), 'data "terraform_estate_outputs" "platform" {\n  estate = "repo-platform"\n  names  = ["kube_context"]\n}\nprovider "kubernetes" {\n  config_context = data.terraform_estate_outputs.platform.values.kube_context\n}\nresource "kubernetes_namespace_v1" "x" {}\n');
    const up = (published?: Record<string, string>) => (dir: string, name: string, kind?: string) => (dir === join(base, "access") && name === "platform" && kind === "terraform_estate_outputs" ? { dir: join(base, "platform"), label: "platform", ...(published ? { published } : {}) } : undefined);
    const env = { KUBE_CONFIG_PATH: kc };
    // Published: the value the engine read back.
    const pub = folderScopes(join(base, "access"), "access", { env, vars: {}, upstream: up({ kube_context: "kind-kind-qfl" }) });
    expect(pub.stops).toEqual([]);
    expect(pub.scopes[0]).toMatchObject({ context: "kind-kind-qfl", words: "Cluster kind-qfl (context kind-kind-qfl, platform's published output kube_context)." });
    // Not published yet: the output is the upstream's own variable, given or asked as that variable.
    expect(folderScopes(join(base, "access"), "access", { env, vars: { kube_context: "kind-kind-qfl" }, upstream: up() }).scopes[0]).toMatchObject({ context: "kind-kind-qfl" });
    expect(folderScopes(join(base, "access"), "access", { env, vars: {}, upstream: up() }).stops[0]).toMatchObject({ kind: "usage", lines: ["--var kube_context=<context>"] });
    // An output only a plan knows, not published yet: the folder waits for it, and nothing asks for a code edit.
    writeFileSync(join(base, "access", "main.tf"), readFileSync(join(base, "access", "main.tf"), "utf8").replace("values.kube_context", "values.made"));
    const wait = folderScopes(join(base, "access"), "access", { env, vars: {}, upstream: up() });
    expect(wait.stops[0]!.text).toEqual(["access: its kubernetes provider names its context with platform's output made. behold reads it once platform has published it, and lists the cluster then."]);
  });

  it("kubernetes: a context the kubeconfig lacks is a plain stop; an exec sign-in is run for each listing", () => {
    const a = kfolder("nope");
    expect(folderScopes(a.dir, "k", { env: {}, vars: { kubeconfig_path: a.kc } }).stops[0]!.text[0]).toMatch(/has no context nope/);
    const b = kfolder("kind-kind-qfl", KUBECONFIG("kind-qfl", { exec: { command: "aws" } }));
    const r = folderScopes(b.dir, "k", { env: {}, vars: { kubeconfig_path: b.kc } });
    expect(r.stops).toEqual([]);
    expect(r.scopes[0]!.words).toBe("Cluster kind-qfl (context kind-kind-qfl, your code). behold runs aws for a token for each listing, and keeps it in memory.");
  });

  it("azure: the subscription, and without a token or the credential package, the line to run", () => {
    const dir = tmp("cs-az-");
    writeFileSync(join(dir, "main.tf"), 'provider "azurerm" {\n  features {}\n  subscription_id = "sub-1"\n}\nresource "azurerm_resource_group" "rg" {}\n');
    const none = folderScopes(dir, "az", { env: {}, hasPackage: () => false });
    expect(none.scopes).toEqual([]);
    expect(none.stops[0]!.kind).toBe("fix");
    expect(none.stops[0]!.text.join(" ")).toMatch(/@azure\/identity/);
    expect(none.stops[0]!.lines![0]).toMatch(/^export BEHOLD_AZURE_TOKEN=\$\(az account get-access-token --subscription sub-1 /);
    const ok = folderScopes(dir, "az", { env: { BEHOLD_AZURE_TOKEN: "x" }, hasPackage: () => false });
    expect(ok.scopes).toEqual([{ family: "azure", scopeId: "sub-1", words: "Subscription sub-1 (your code)." }]);
    expect(familyListArgv(ok.scopes[0]!)).toEqual(["index", "azure", "--subscription", "sub-1"]);
  });

  it("google: the project from the environment, and the gcloud line without a token", () => {
    const dir = tmp("cs-gcp-");
    writeFileSync(join(dir, "main.tf"), 'provider "google" {}\nresource "google_storage_bucket" "b" {}\n');
    expect(folderScopes(dir, "g", { env: {}, hasPackage: () => true }).stops[0]!.kind).toBe("usage");
    const r = folderScopes(dir, "g", { env: { GOOGLE_PROJECT: "p-1" }, hasPackage: () => false });
    expect(r.stops[0]!.lines).toEqual(["export BEHOLD_GCP_TOKEN=$(gcloud auth print-access-token)"]);
    expect(folderScopes(dir, "g", { env: { GOOGLE_PROJECT: "p-1" }, hasPackage: () => true }).scopes[0]).toMatchObject({ family: "gcp", scopeId: "p-1" });
  });

  it("cloudflare: the account its resources name, asked as a --var, with CLOUDFLARE_API_TOKEN as the sign-in", () => {
    const dir = tmp("cs-cf-");
    writeFileSync(
      join(dir, "main.tf"),
      'terraform {\n  required_providers {\n    cloudflare = {\n      source = "cloudflare/cloudflare"\n    }\n  }\n}\nprovider "cloudflare" {}\nvariable "account_id" {\n  type = string\n}\nresource "cloudflare_queue" "q" {\n  account_id = var.account_id\n  queue_name = "q"\n}\ndata "cloudflare_zone" "z" {\n  filter = { name = "example.com" }\n}\n',
    );
    expect(folderFamilies(dir).map((f) => f.family)).toEqual(["cloudflare"]);
    // Read alone, the environment's account does not stand in for the variable: the guide gives the variable from it (takeScopeVar), and the words say where it came from.
    expect(folderScopes(dir, "cf", { env: { CLOUDFLARE_ACCOUNT_ID: "envacct", CLOUDFLARE_API_TOKEN: "t" }, vars: { account_id: "envacct" } }).scopes).toEqual([{ family: "cloudflare", scopeId: "envacct", words: "Cloudflare account envacct (var.account_id, from CLOUDFLARE_ACCOUNT_ID in this shell)." }]);
    const asked = folderScopes(dir, "cf", { env: { CLOUDFLARE_ACCOUNT_ID: "envacct", CLOUDFLARE_API_TOKEN: "t" }, vars: {} });
    expect(asked.scopes).toEqual([]);
    expect(asked.stops[0]).toMatchObject({ kind: "usage", lines: ["--var account_id=<account id>"] });
    const noToken = folderScopes(dir, "cf", { env: {}, vars: { account_id: "acct1" } });
    expect(noToken.stops[0]).toMatchObject({ kind: "fix", lines: ["export CLOUDFLARE_API_TOKEN=<API token>"] });
    const ok = folderScopes(dir, "cf", { env: { CLOUDFLARE_API_TOKEN: "t" }, vars: { account_id: "acct1" } });
    expect(ok.stops).toEqual([]);
    expect(ok.scopes).toEqual([{ family: "cloudflare", scopeId: "acct1", words: "Cloudflare account acct1 (var.account_id)." }]);
    expect(familyListArgv(ok.scopes[0]!)).toEqual(["index", "cloudflare", "--account", "acct1"]);
    // Code that names no account reads CLOUDFLARE_ACCOUNT_ID.
    writeFileSync(join(dir, "main.tf"), 'terraform {\n  required_providers {\n    cloudflare = {\n      source = "cloudflare/cloudflare"\n    }\n  }\n}\nresource "cloudflare_dns_record" "r" {\n  zone_id = "z"\n}\n');
    expect(folderScopes(dir, "cf", { env: { CLOUDFLARE_API_TOKEN: "t" } }).stops[0]).toMatchObject({ kind: "usage", lines: ["CLOUDFLARE_ACCOUNT_ID=<account id> behold cold-start ."] });
    expect(folderScopes(dir, "cf", { env: { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "envacct" } }).scopes[0]).toMatchObject({ family: "cloudflare", scopeId: "envacct", words: "Cloudflare account envacct (CLOUDFLARE_ACCOUNT_ID)." });
  });
});

describe("the listing run", () => {
  it("an AWS list's inputs and argv are as before; another family's carry its scope", () => {
    expect(parseInputs({ account: ACCT, regions: "us-east-1" }).inputs).not.toHaveProperty("family");
    const k = parseInputs({ family: "kubernetes", kubeconfig: "/k/config", context: "kind-x", scopeId: "x" }).inputs;
    expect(k).toMatchObject({ family: "kubernetes", kubeconfig: "/k/config", context: "kind-x", scopeId: "x" });
    expect(parseInputs({ family: "cloudflare", scopeId: "0123abcd" }).inputs).toMatchObject({ family: "cloudflare", scopeId: "0123abcd" });
  });

  it("every listing child writes to behold's store: chant's project store (a git ref) is overridden", () => {
    const env = unitEnv("behold", { PATH: "" }, "/c/u", parseInputs({}).inputs, undefined, "/data/behold");
    expect(env).toMatchObject(listingStoreEnv("/data/behold"));
    expect(env.CHANT_SNAPSHOT_STORE).toBe("local");
    expect(unitEnv("engine", { PATH: "" }, "/c/u", parseInputs({}).inputs, undefined, "/data/behold")).not.toHaveProperty("CHANT_SNAPSHOT_STORE");
  });

  it("a kubernetes listing is checked without the AWS identity, and found under its cluster", async () => {
    const project = tmp("cs-chk-");
    const resolve: ResolveTool = () => ({ cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" });
    let asked = 0;
    const r = await checkRun("list", undefined, { family: "kubernetes", kubeconfig: "/k", context: "c", scopeId: "x" }, { projectDir: project, env: {}, resolve, identity: async () => (asked++, { why: "none" }), roots: () => [] });
    expect(asked).toBe(0);
    expect(r.checks.filter((c) => c.status === "fail")).toEqual([]);
    const store = tmp("cs-store-");
    mkdirSync(join(store, "index", "cloud", "kubernetes", "x", "d"), { recursive: true });
    const started = new Date(Date.now() - 5000).toISOString();
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    writeFileSync(join(store, "index", "cloud", "kubernetes", "x", "d", `${stamp}-ab.json`), "{}");
    expect(finishedListing(store, "behold index kubernetes", started, { family: "kubernetes", scopeId: "x" })?.scopeKey).toBe("cloud/kubernetes/x/d");
    expect(listedScopes(["behold index kubernetes --context c"])).toEqual(["kubernetes"]);
    expect(listedScopes(["behold index azure --subscription s"])).toEqual(["azure", "azurerm"]);
  });

  it("the engine's refusal of the flag reads as AWS-only", () => {
    expect(lacksIndexScope("flag provided but not defined: -index-scope\nUsage: ... -index-store")).toBe(true);
    expect(lacksIndexScope("Usage: ... -index-store=DIR")).toBe(false);
  });
});

function fakeChild() {
  const ee = new EventEmitter() as EventEmitter & { pid: number; stdout: PassThrough; stderr: PassThrough; kill: (s?: string) => boolean };
  ee.pid = 0;
  ee.stdout = new PassThrough();
  ee.stderr = new PassThrough();
  ee.kill = () => true;
  return ee;
}

/** A project of Kubernetes folders (and an AWS one with `aws`), and the stand-ins around the command. */
function harness(o: { aws?: boolean; engineScopes?: boolean; both?: boolean; azure?: boolean; contextVar?: boolean; io?: Partial<ColdStartCliIO> } = {}) {
  const base = tmp("cs-fam-cli-");
  const dir = join(base, "repo");
  const cache = join(base, "cache");
  const data = join(base, "data");
  const kc = join(base, "kubeconfig");
  writeFileSync(kc, KUBECONFIG());
  mkdirSync(join(dir, "apps"), { recursive: true });
  writeFileSync(join(dir, "apps", "main.tf"), K8S_MAIN("kind-kind-qfl").replace("  type    = string\n", `  type    = string\n  default = "${kc}"\n`));
  // The context named by a variable with no value, as the walk's estate names it.
  if (o.contextVar) writeFileSync(join(dir, "apps", "main.tf"), readFileSync(join(dir, "apps", "main.tf"), "utf8").replace('config_context = "kind-kind-qfl"', "config_context = var.kube_context") + 'variable "kube_context" {\n  type = string\n}\n');
  if (o.aws) {
    mkdirSync(join(dir, "net"), { recursive: true });
    writeFileSync(join(dir, "net", "main.tf"), AWS_MAIN);
  }
  if (o.azure) {
    mkdirSync(join(dir, "az"), { recursive: true });
    writeFileSync(join(dir, "az", "main.tf"), 'provider "azurerm" {\n  features {}\n}\nresource "azurerm_resource_group" "rg" {\n  name     = "rg"\n  location = "eastus"\n}\n');
  }
  if (o.both) {
    mkdirSync(join(dir, "both"), { recursive: true });
    writeFileSync(join(dir, "both", "main.tf"), `${AWS_MAIN}${K8S_MAIN("kind-kind-qfl").replace("  type    = string\n", `  type    = string\n  default = "${kc}"\n`)}`);
  }
  const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  let listed: string[] = [];
  const spawn: SpawnRun = (_cmd, args, opts) => {
    calls.push({ args, env: opts.env });
    const c = fakeChild();
    const done = (text: string, code = 0) => {
      c.stdout.write(text);
      setTimeout(() => c.emit("close", code, null), 5);
    };
    setImmediate(() => {
      if (args.includes("index")) {
        const fam = args[args.indexOf("index") + 1]!;
        const id = fam === "aws" ? ACCT : "kind-qfl";
        const store = String(opts.env.CHANT_SNAPSHOT_STORE_DIR ?? join(data, "behold"));
        const stamp = new Date(Date.now() + 1000).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
        mkdirSync(join(store, "index", "cloud", fam, id, "d"), { recursive: true });
        writeFileSync(join(store, "index", "cloud", fam, id, "d", `${stamp}-ab.json`), "{}");
        listed = [...new Set([...listed, fam])];
        return done(`behold index: wrote ${stamp}-ab.json under cloud/${fam}/${id}/d in ${store}\n`);
      }
      if (args.join(" ").includes("live-check")) return done(JSON.stringify({ hosted_service: { findings: [] } }));
      const pairOut = args.find((x) => x.startsWith("-pair-out="))?.slice("-pair-out=".length);
      if (pairOut) {
        // The engine pairs against one listing: AWS unless -index-scope names another.
        const fam = args.find((x) => x.startsWith("-index-scope="))?.slice("-index-scope=".length).split("/")[0] ?? "aws";
        const code = readFileSync(join(opts.cwd, "main.tf"), "utf8");
        // A --var value reaches the engine as TF_VAR_<name>: the side listing's id carries it, as an id rendered from it does.
        const mine = fam === "aws" ? (code.includes("aws_vpc") ? [{ address: "aws_vpc.main", id: "vpc-1" }] : []) : code.includes("kubernetes_namespace") ? [{ address: "kubernetes_namespace.apps", id: String(opts.env.TF_VAR_team ?? "apps") }] : [];
        const theirs = fam === "aws" ? (code.includes("kubernetes_namespace") ? ["kubernetes_namespace.apps"] : []) : code.includes("aws_vpc") ? ["aws_vpc.main"] : [];
        const file = pairOut.startsWith("/") ? pairOut : join(opts.cwd, pairOut);
        const hand = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.includes('"from":"hand"')) : [];
        writeFileSync(file, [...mine.map((m) => JSON.stringify({ ...m, from: "index:v1" })), ...hand].map((l) => `${l}\n`).join(""));
        const report = { counts: { paired: mine.length, unmatched: theirs.length }, paired: mine, unmatched: theirs.map((address) => ({ address, reason: "not in this listing" })) };
        writeFileSync(`${file}.report.json`, JSON.stringify(report));
        return done(JSON.stringify(report));
      }
      return done("");
    });
    return c as never;
  };
  const resolve: ResolveTool = (tool) => (tool === "behold" ? { cmd: "/usr/bin/node", pre: ["/behold/cli.js"], from: "this behold" } : tool === "terraform" ? { cmd: "/usr/local/bin/terraform", pre: [], from: "/usr/local/bin/terraform" } : { cmd: "/usr/local/bin/choudoufu", pre: [], from: "/usr/local/bin/choudoufu" });
  const intercept: ColdStartCliIO["intercept"] = (path, init) => {
    if (init && init.method === "POST") posts.push({ path, body: JSON.parse(String(init.body)) });
    const p = path.split("?")[0];
    if (p === "/api/graphdb") return Response.json({ sources: listed.map((f) => ({ source: "index", scopeKey: `cloud/${f}/${f === "aws" ? ACCT : "kind-qfl"}/d`, indexVersion: "v1", nodes: 3 })), pairing: [] });
    if (p === "/api/graphdb/index-diff") return Response.json({ diff: { unchanged: true, nodes: {} }, tagChanges: [] });
    return undefined;
  };
  const out: string[] = [];
  const err: string[] = [];
  const io: ColdStartCliIO = {
    stdout: (t) => void out.push(t),
    stderr: (t) => void err.push(t),
    isTTY: false,
    env: { PATH: "", XDG_DATA_HOME: data, HOME: base },
    coldStartRun: { spawn, resolve, identity: async () => ({ account: ACCT, how: "test" }), cacheRoot: () => cache, git: () => ({ repo: true, branch: "cold-start", changes: [] }), tfVersion: () => "1.9.0", ...(o.engineScopes === undefined ? {} : { engineScopes: () => o.engineScopes }) } as never,
    intercept,
    report: async (_p, outDir) => join(outDir, "cold-start.html"),
    pollMs: 5,
    ...o.io,
  };
  const run = async (argv: string[]) => {
    out.length = 0;
    err.length = 0;
    const code = await runColdStartCli([dir, ...argv], io);
    return { code, out: out.join(""), err: err.join("") };
  };
  return { dir, data, kc, calls, posts, run, cache, io };
}

describe("behold cold-start on Kubernetes code", () => {
  it("asks where the state goes, says the cluster, lists it into behold's store and never asks for an AWS account", async () => {
    const h = harness();
    const first = await h.run(["--plain"]);
    expect(first.code).toBe(EXIT.usage);
    expect(first.out + first.err).toMatch(/Cluster kind-qfl \(context kind-kind-qfl, your code\)\./);
    const r = await h.run(["--state", "local", "--plain"]);
    const list = h.calls.find((c) => c.args.includes("index"));
    expect(list?.args.slice(list.args.indexOf("index"))).toEqual(["index", "kubernetes", "--kubeconfig", h.kc, "--context", "kind-kind-qfl"]);
    expect(list?.env).toMatchObject({ CHANT_SNAPSHOT_STORE: "local", CHANT_SNAPSHOT_STORE_DIR: join(h.data, "behold") });
    expect(h.posts.some((p) => p.body.inputs && (p.body.inputs as Record<string, unknown>).account)).toBe(false);
    expect(r.out + r.err).not.toMatch(/AWS account/);
  });

  it("a kubeconfig default that lacks the context asks for the variable as a need, and the value given lists the cluster", async () => {
    const h = harness();
    const good = `${h.kc}-good`;
    writeFileSync(good, readFileSync(h.kc, "utf8"));
    writeFileSync(h.kc, KUBECONFIG("other"));
    const r = await h.run(["--state", "local", "--json"]);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain('"need": "var"');
    expect(r.out).toContain("--var kubeconfig_path=<kubeconfig file>");
    expect(h.calls.some((c) => c.args.includes("index"))).toBe(false);
    await h.run(["--var", `kubeconfig_path=${good}`, "--plain"]);
    const list = h.calls.find((c) => c.args.includes("index"));
    expect(list?.args).toContain(good);
  });

  it("stops at the match with the plain AWS-only line when the engine lacks -index-scope", async () => {
    const h = harness({ engineScopes: false });
    const r = await h.run(["--state", "local", "--plain"]);
    expect(r.code).toBe(EXIT.fix);
    expect(r.out + r.err).toContain(ENGINE_AWS_ONLY);
  });
});

describe("behold cold-start on a mixed estate", () => {
  it("lists the AWS account first, then the cluster, each with its own scope", async () => {
    const h = harness({ aws: true });
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--state", "local", "--plain"]);
    const lists = h.calls.filter((c) => c.args.includes("index")).map((c) => c.args[c.args.indexOf("index") + 1]);
    expect(lists).toEqual(["aws", "kubernetes"]);
    for (const c of h.calls.filter((x) => x.args.includes("index"))) expect(c.env.CHANT_SNAPSHOT_STORE).toBe("local");
  });
});

describe("matching a folder against each listing its code reaches", () => {
  it("pairs a Kubernetes-only folder with -index-scope naming the cluster it listed", async () => {
    const h = harness({ engineScopes: true });
    await h.run(["--state", "local", "--plain"]);
    const pair = h.calls.find((c) => c.args.some((x) => x.startsWith("-pair-out=")));
    expect(pair?.args).toContain("-index-scope=kubernetes/kind-qfl");
    expect(readFileSync(join(h.dir, "apps", "pairs.jsonl"), "utf8")).toContain("kubernetes_namespace.apps");
    // The match's log names the listing it read, under the line the table shows.
    const logs = readdirSync(h.cache, { recursive: true, encoding: "utf8" }).filter((f) => /(^|\/)pair--[^/]*\.log$/.test(f));
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.map((f) => readFileSync(join(h.cache, f), "utf8")).join("\n")).toContain("behold: this match reads the listing kubernetes/kind-qfl (-index-scope=kubernetes/kind-qfl).");
  });

  it("a mixed folder: AWS as before, then the cluster into behold's cache, merged into one pairs file and one report", async () => {
    const h = harness({ both: true, engineScopes: true });
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--state", "local", "--plain"]);
    const pairs = h.calls.filter((c) => c.args.some((x) => x.startsWith("-pair-out=")) && c.args.some((x) => x.includes("/both")));
    expect(pairs[0]!.args.some((x) => x.startsWith("-index-scope="))).toBe(false);
    expect(pairs[1]!.args).toContain("-index-scope=kubernetes/kind-qfl");
    // The second pairing writes into behold's cache, never the project.
    expect(pairs[1]!.args.find((x) => x.startsWith("-pair-out="))).not.toContain(h.dir);
    const text = readFileSync(join(h.dir, "both", "pairs.jsonl"), "utf8");
    expect(text).toContain("aws_vpc.main");
    expect(text).toContain("kubernetes_namespace.apps");
    // The merged report is kept in behold's cache: the folder keeps the pairs file only.
    expect(existsSync(join(h.dir, "both", "pairs.jsonl.report.json"))).toBe(false);
    const report = JSON.parse(readFileSync(coldStartReportFor(h.dir, h.cache, join(h.dir, "both", "pairs.jsonl"))!, "utf8"));
    expect(report.paired.map((x: { address: string }) => x.address).sort()).toEqual(["aws_vpc.main", "kubernetes_namespace.apps"]);
    expect(report.unmatched).toEqual([]);
    expect(report.counts).toMatchObject({ paired: 2, unmatched: 0 });
  });

  it("a non-sensitive --var value in the side listing's report survives the merge into the report and the pairs file", async () => {
    const h = harness({ both: true, engineScopes: true });
    writeFileSync(join(h.dir, "both", "vars.tf"), 'variable "team" {\n  type = string\n}\n');
    await h.run(["--account", ACCT, "--regions", "us-east-1", "--state", "local", "--plain", "--var", "team=qfl-orders-team"]);
    const report = JSON.parse(readFileSync(coldStartReportFor(h.dir, h.cache, join(h.dir, "both", "pairs.jsonl"))!, "utf8"));
    expect(report.paired.find((x: { address: string }) => x.address === "kubernetes_namespace.apps")).toMatchObject({ id: "qfl-orders-team" });
    expect(readFileSync(join(h.dir, "both", "pairs.jsonl"), "utf8")).toContain('"id":"qfl-orders-team"');
  });

  it("builds no second run for an AWS-only folder, and writes import blocks last from the merged file", () => {
    const argv = ["live-import", "-no-color", "-pair-out=pairs.jsonl", "-index-store=/s", "-imports-out=imports.tf", "-json"];
    expect(pairStages(argv, ["aws"], { kubernetes: "c" }, "/u")).toBeUndefined();
    const mixed = pairStages(argv, ["aws", "kubernetes"], { kubernetes: "c" }, "/u")!;
    expect(mixed.main).toEqual(["live-import", "-no-color", "-pair-out=pairs.jsonl", "-index-store=/s", "-json"]);
    expect(mixed.after.map((x) => x.argv)).toEqual([
      ["live-import", "-no-color", "-pair-out=/u/pairs.kubernetes-c.jsonl", "-index-store=/s", "-index-scope=kubernetes/c", "-json"],
      ["live-import", "-no-color", "-ids=pairs.jsonl", "-imports-out=imports.tf", "-json"],
    ]);
    expect(pairStages(argv, ["kubernetes"], { kubernetes: "c" }, "/u")).toEqual({ main: ["live-import", "-no-color", "-pair-out=pairs.jsonl", "-index-store=/s", "-index-scope=kubernetes/c", "-imports-out=imports.tf", "-json"], after: [] });
  });

  it("merges two reports: what either listing paired leaves the other's unmatched and not-listed groups", () => {
    const a = { estate: "e", counts: { paired: 1, unmatched: 1 }, paired: [{ address: "x" }], unmatched: [{ address: "y" }], not_listed: [{ type: "k", addresses: ["y", "z"] }] };
    const b = { counts: { paired: 1, unmatched: 1 }, paired: [{ address: "y" }], unmatched: [{ address: "x" }] };
    expect(mergePairingReports(a, b)).toEqual({ estate: "e", counts: { paired: 2, unmatched: 0 }, paired: [{ address: "x" }, { address: "y" }], unmatched: [], not_listed: [{ type: "k", addresses: ["z"] }] });
  });
});

describe("candidates for a match by hand", () => {
  const n = (scope: string, name: string) => `kubernetes/kind-qfl/${scope}/v1%2FConfigMap/${scope}/${name}`;
  it("offers only what no other owner marks, in a scope the folder's code reaches, else the estate's", () => {
    const own = { paired: [{ node: n("qfl-orders", "qfl-orders-api") }] };
    const keep = candidateFilter(own, [own, { paired: [{ node: n("kube-system", "metrics") }] }]);
    expect(keep({ node: n("qfl-orders", "qfl-orders-settings"), owner: "" })).toBe(true);
    expect(keep({ node: n("qfl-orders", "qfl-orders-legacy"), owner: "billing-prod" })).toBe(false);
    expect(keep({ node: n("kube-system", "coredns"), owner: "" })).toBe(false);
    // Nothing matched in the folder yet: the scopes the estate's code reached.
    const none = candidateFilter({ paired: [] }, [own]);
    expect(none({ node: n("qfl-orders", "x") })).toBe(true);
    expect(none({ node: n("default", "kube-root-ca.crt") })).toBe(false);
    // An AWS node's scope is its region.
    const aws = candidateFilter({ paired: [{ node: "aws/123456789012/us-east-2/AWS::S3::Bucket/a" }] }, []);
    expect(aws({ node: "aws/123456789012/eu-west-1/AWS::S3::Bucket/b" })).toBe(false);
  });

  it("offers nothing while no scope is matched, and nothing another folder of the estate matched", () => {
    const blank = candidateFilter({ paired: [] }, [{ paired: [] }]);
    expect(blank({ node: n("qfl-orders", "x"), owner: "" })).toBe(false);
    const own = { paired: [{ node: n("qfl-orders", "qfl-orders-api") }] };
    const other = { paired: [{ node: n("qfl-orders", "qfl-orders-db"), id: "qfl-orders/qfl-orders-db" }] };
    const keep = candidateFilter(own, [own, other]);
    expect(keep({ node: n("qfl-orders", "qfl-orders-db"), owner: "" })).toBe(false);
    expect(keep({ node: n("qfl-orders", "qfl-orders-new"), owner: "" })).toBe(true);
  });

  it("an engine candidate is free until a folder matches it, by the listing or by a kept line", () => {
    const q = (x: string) => `aws/123456789012/us-east-2/AWS::SQS::Queue/https://sqs.us-east-2.amazonaws.com/123456789012/${x}`;
    const free = untakenFilter({ paired: [] }, [{ paired: [{ node: q("notify-email") }] }, { kept: [{ id: "https://sqs.us-east-2.amazonaws.com/123456789012/orders" }] }]);
    expect(free({ node: q("notify-email"), id: "https://sqs.us-east-2.amazonaws.com/123456789012/notify-email" })).toBe(false);
    expect(free({ node: q("orders"), id: "https://sqs.us-east-2.amazonaws.com/123456789012/orders" })).toBe(false);
    expect(free({ node: q("callbacks"), id: "https://sqs.us-east-2.amazonaws.com/123456789012/callbacks" })).toBe(true);
  });
});

describe("a listing's sign-in from the family's own tool", () => {
  const bin = () => {
    const d = tmp("cs-tok-");
    for (const t of ["az", "gcloud"]) writeFileSync(join(d, t), "#!/bin/sh\n", { mode: 0o755 });
    return d;
  };
  it("asks az or gcloud for a token, in memory, and hands it to the child's environment only", () => {
    const d = bin();
    const seen: string[][] = [];
    const read = (cmd: string, args: string[]) => (seen.push([cmd, ...args]), { ok: true, out: "tok-123\n", err: "" });
    expect(listingTokenEnv("azure", "sub-1", { PATH: d }, read)).toEqual({ env: { BEHOLD_AZURE_TOKEN: "tok-123" } });
    expect(seen[0]).toEqual([join(d, "az"), "account", "get-access-token", "--subscription", "sub-1", "--resource", "https://management.azure.com", "--query", "accessToken", "-o", "tsv"]);
    expect(listingTokenEnv("gcp", "p-1", { PATH: d }, read)).toEqual({ env: { BEHOLD_GCP_TOKEN: "tok-123" } });
    expect(seen[1]).toEqual([join(d, "gcloud"), "auth", "print-access-token"]);
  });
  it("leaves a token the environment sets, and says why when the tool gives none", () => {
    const d = bin();
    const never = () => {
      throw new Error("asked");
    };
    expect(listingTokenEnv("gcp", "p", { PATH: d, BEHOLD_GCP_TOKEN: "set" }, never)).toEqual({ env: {} });
    expect(listingTokenEnv("azure", "s", { PATH: "/nowhere" }, never)).toEqual({ env: {} });
    const r = listingTokenEnv("azure", "s", { PATH: d }, () => ({ ok: false, out: "", err: "ERROR: Please run 'az login' to setup account." }));
    expect(r.env).toEqual({});
    expect(r.why).toBe("az gave no token: ERROR: Please run 'az login' to setup account. Sign in with az login, then run behold cold-start again.");
  });
  it("signs a folder's Google provider in for the engine and terraform from the listing's token source; Azure, AWS and Kubernetes folders get nothing", () => {
    const d = bin();
    const read = () => ({ ok: true, out: "tok-9\n", err: "" });
    const folder = (code: string) => {
      const f = tmp("cs-sign-");
      writeFileSync(join(f, "main.tf"), code);
      return f;
    };
    const g = folder('provider "google" {\n  project = "example-project"\n}\nresource "google_pubsub_topic" "t" {}\n');
    expect(providerSignInEnv(g, { PATH: d }, read)).toEqual({ env: { GOOGLE_OAUTH_ACCESS_TOKEN: "tok-9" } });
    expect(providerSignInEnv(g, { PATH: d, CHANT_GCP_TOKEN: "given" }, read)).toEqual({ env: { GOOGLE_OAUTH_ACCESS_TOKEN: "given" } });
    expect(providerSignInEnv(g, { PATH: d, GOOGLE_APPLICATION_CREDENTIALS: "/k.json" }, read)).toEqual({ env: {} });
    expect(providerSignInLines(g, { PATH: d })).toEqual([{ family: "gcp", variable: "GOOGLE_OAUTH_ACCESS_TOKEN", line: "export GOOGLE_OAUTH_ACCESS_TOKEN=$(gcloud auth print-access-token)" }]);
    // A provider block that signs in from the code keeps its own sign-in.
    expect(providerSignInEnv(folder('provider "google" {\n  credentials = file("k.json")\n}\nresource "google_pubsub_topic" "t" {}\n'), { PATH: d }, read)).toEqual({ env: {} });
    expect(providerSignInEnv(g, { PATH: d }, () => ({ ok: false, out: "", err: "ERROR: no active account" })).why).toBe("gcloud gave no token: ERROR: no active account. Sign in with gcloud auth login, then run behold cold-start again.");
    for (const code of ['resource "azurerm_resource_group" "r" {}\n', 'resource "aws_vpc" "v" {}\n', 'resource "kubernetes_namespace" "n" {}\n']) expect(providerSignInEnv(folder(code), { PATH: d, BEHOLD_AZURE_TOKEN: "t" }, read)).toEqual({ env: {} });
  });
});

describe("the words an estate's clouds are said with", () => {
  it("are one family's own, and neutral for several", () => {
    expect(reportNouns(["azure"])).toEqual({ scope: "subscription", place: "location", name: "Azure" });
    expect(reportNouns(["aws", "kubernetes"])).toEqual({ scope: "cloud", place: "location" });
    expect(estateNouns(["aws", "kubernetes"])).toEqual({ scope: "cloud", place: "location", family: "aws" });
  });
});

describe("a provider's scope from a shell setting the shell lacks", () => {
  it("takes ARM_SUBSCRIPTION_ID from the signed-in az default when az lists only that one, and asks nothing", async () => {
    const h = harness({ azure: true, io: { scopeValue: (kind) => (kind === "subscription" ? { value: "sub-guess", source: "the az default subscription" } : undefined), scopeList: () => [{ value: "sub-guess", name: "only" }] } });
    const r = await h.run(["--state", "local", "--json"]);
    expect(r.out).not.toContain('"need": "env"');
    expect(r.err).toContain("ARM_SUBSCRIPTION_ID is sub-guess for this session. To keep it in your shell: export ARM_SUBSCRIPTION_ID=sub-guess");
  });
  it("offers each subscription az lists when there are several, the default recommended, and never asks to type one", async () => {
    const h = harness({ azure: true, io: { scopeValue: () => ({ value: "sub-b", source: "the az default subscription" }), scopeList: () => [{ value: "sub-a", name: "dev" }, { value: "sub-b", name: "prod" }] } });
    const r = await h.run(["--state", "local"]);
    expect(r.code).toBe(EXIT.hold);
    expect(r.out).toContain("Which subscription does ARM_SUBSCRIPTION_ID name? The signed-in az lists 2.");
    expect(r.out).toContain("sub-b: prod (recommended: the default)");
    expect(r.out).toContain("--answer 'scope.ARM_SUBSCRIPTION_ID=sub-a|sub-b'");
    const a = await h.run(["--state", "local", "--answer", "scope.ARM_SUBSCRIPTION_ID=sub-a"]);
    expect(a.err).toContain("ARM_SUBSCRIPTION_ID is sub-a for this session.");
    // The pick holds for the next run of this recovery.
    const b = await h.run(["--state", "local"]);
    expect(b.out).not.toContain("Which subscription");
  });
  it("on the wizard: one screen with each subscription az lists, Enter takes the default, and the run goes on with it", async () => {
    const t = scriptedTerm(["enter", "q"]);
    const h = harness({ azure: true, io: { term: t, scopeValue: () => ({ value: "sub-b", source: "the az default subscription" }), scopeList: () => [{ value: "sub-a", name: "dev" }, { value: "sub-b", name: "prod" }] } });
    await h.run(["--state", "local"]);
    const screens = t.screens();
    const pick = screens.find((x) => x.includes("Which subscription does ARM_SUBSCRIPTION_ID name?"))!;
    expect(pick).toBeDefined();
    // The default first and marked; nothing to type.
    expect(pick).toContain("› 1  prod (recommended)\n  2  dev\n");
    expect(pick).toContain("[Enter] choose");
    expect(pick).not.toMatch(/type|echo/i);
    // Enter took the default: the next screen lists that subscription, and the question is not asked again.
    const after = screens.slice(screens.indexOf(pick) + 1).join("\n");
    expect(after).toContain("Azure subscription sub-b");
    expect(after).not.toContain("Which subscription");
  });

  it("--status takes ARM_SUBSCRIPTION_ID from the sign-in as the walk does, and keeps and says nothing", async () => {
    const io = { scopeValue: (kind: string) => (kind === "subscription" ? { value: "sub-guess", source: "the az default subscription" } : undefined), scopeList: () => [{ value: "sub-guess", name: "only" }] };
    const h = harness({ azure: true, io });
    const r = await h.run(["--state", "local", "--status"]);
    expect(r.code, r.out + r.err).not.toBe(EXIT.usage);
    expect(r.out).not.toContain("ARM_SUBSCRIPTION_ID is not set");
    expect(r.err).not.toContain("for this session");
    // Several subscriptions: the one picked in the walk is the one --status reads.
    const two = harness({ azure: true, io: { scopeValue: () => ({ value: "sub-b", source: "the az default subscription" }), scopeList: () => [{ value: "sub-a", name: "dev" }, { value: "sub-b", name: "prod" }] } });
    await two.run(["--state", "local", "--answer", "scope.ARM_SUBSCRIPTION_ID=sub-a"]);
    const st = await two.run(["--state", "local", "--status"]);
    expect(st.code, st.out).not.toBe(EXIT.usage);
    expect(st.out).not.toContain("ARM_SUBSCRIPTION_ID is not set");
    expect(st.out).not.toContain("Which subscription");
  });

  it("says the subscription came from the az sign-in, never from ARM_SUBSCRIPTION_ID, on the wizard's header and in --status; a shell setting is named as the shell's", async () => {
    const io = { scopeValue: (kind: string) => (kind === "subscription" ? { value: "00000000-0000-0000-0000-000000000001", source: "the az default subscription" } : undefined), scopeList: () => [{ value: "00000000-0000-0000-0000-000000000001", name: "only" }] };
    const t = scriptedTerm(["q"]);
    const h = harness({ azure: true, io: { ...io, term: t } });
    h.io.env.BEHOLD_AZURE_TOKEN = "token-for-test";
    await h.run(["--state", "local"]);
    // A later process starts with the shell's environment: the value behold set is gone from it.
    delete h.io.env.ARM_SUBSCRIPTION_ID;
    const head = t.out.join("");
    expect(head).not.toContain("(ARM_SUBSCRIPTION_ID)");
    const st = await h.run(["--state", "local", "--status"]);
    expect(st.err).toContain("Subscription 00000000-0000-0000-0000-000000000001 (from your az sign-in).");
    expect(st.out + st.err).not.toContain("(ARM_SUBSCRIPTION_ID)");
    // Set in the shell: the shell's.
    h.io.env.ARM_SUBSCRIPTION_ID = "00000000-0000-0000-0000-000000000001";
    const sh = await h.run(["--state", "local", "--status"]);
    expect(sh.out + sh.err).not.toContain("from your az sign-in");
    expect(sh.err).toContain("(ARM_SUBSCRIPTION_ID).");
  });

  it("asks for ARM_SUBSCRIPTION_ID only when no signed-in tool names one", async () => {
    const h = harness({ azure: true, io: { scopeValue: () => undefined, scopeList: () => [] } });
    const r = await h.run(["--state", "local", "--json"]);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toContain('"need": "env"');
  });
  it("reads the need from the stop's own line", () => {
    expect(envNeedOf(["ARM_SUBSCRIPTION_ID=<subscription id> behold cold-start ."])).toEqual({ what: "env", name: "ARM_SUBSCRIPTION_ID", holds: "subscription id" });
    expect(envNeedOf(["--var project=<project id>"])).toBeUndefined();
  });
});

describe("a kubernetes provider whose context is a variable with no value", () => {
  it("on the wizard: the kubeconfig's contexts are the choices, its current one first and marked, Enter takes it, and the kubeconfig is left as it was", async () => {
    const t = scriptedTerm(["enter", "q"]);
    const h = harness({ contextVar: true, io: { term: t } });
    const kc = h.kc;
    const before = readFileSync(kc, "utf8");
    await h.run(["--state", "local"]);
    const screens = t.screens();
    const pick = screens.find((x) => x.includes("Which context for var.kube_context?"))!;
    expect(pick).toBeDefined();
    expect(pick).toMatch(/› 1 {2}kind-kind-qfl/);
    expect(pick).toContain("kind-kind-qfl  the kubeconfig's current context");
    expect(pick).toMatch(/2 {2}other/);
    expect(pick).toContain("type another value");
    expect(pick).not.toContain("kube_context = ");
    // Enter took the current context: the listing names it, and the question is not asked again.
    const after = screens.slice(screens.indexOf(pick) + 1).join("\n");
    expect(after).not.toContain("Which context for var.kube_context?");
    const listing = h.calls.find((c) => c.args.includes("index") && c.args.includes("kubernetes"));
    expect(listing?.args).toEqual(expect.arrayContaining(["--context", "kind-kind-qfl"]));
    expect(readFileSync(kc, "utf8")).toBe(before);
  });
});

describe("a kubernetes provider configured from an EKS data source", () => {
  const estate = (name: string) => {
    const base = tmp("cs-eks-");
    mkdirSync(join(base, "cluster"), { recursive: true });
    mkdirSync(join(base, "tracker"), { recursive: true });
    writeFileSync(join(base, "cluster", "main.tf"), `provider "aws" {\n  region = "us-east-2"\n}\nlocals {\n  cluster_name = ${name}\n}\nresource "aws_eks_cluster" "main" {\n  name = local.cluster_name\n}\noutput "cluster_name" {\n  value = aws_eks_cluster.main.name\n}\n`);
    writeFileSync(
      join(base, "tracker", "main.tf"),
      `provider "aws" {\n  region = "us-east-2"\n}\ndata "terraform_remote_state" "cluster" {\n  backend = "local"\n}\ndata "aws_eks_cluster" "main" {\n  name = data.terraform_remote_state.cluster.outputs.cluster_name\n}\nprovider "kubernetes" {\n  host                   = data.aws_eks_cluster.main.endpoint\n  cluster_ca_certificate = base64decode(data.aws_eks_cluster.main.certificate_authority[0].data)\n  exec {\n    api_version = "client.authentication.k8s.io/v1beta1"\n    command     = "aws"\n    args        = ["eks", "get-token", "--cluster-name", data.aws_eks_cluster.main.name]\n  }\n}\nresource "kubernetes_namespace" "apps" {}\n`,
    );
    const upstream = (dir: string, n: string) => (dir === join(base, "tracker") && n === "cluster" ? { dir: join(base, "cluster"), label: "cluster" } : undefined);
    return { base, upstream };
  };
  it("follows the cluster's name through the other folder's output, resource and local, and lists it in memory", () => {
    const e = estate('"demo-cluster"');
    const r = folderScopes(join(e.base, "tracker"), "tracker", { env: {}, vars: {}, upstream: e.upstream });
    expect(r.stops).toEqual([]);
    expect(r.scopes[0]).toMatchObject({ family: "kubernetes", scopeId: "demo-cluster", kubeconfig: "eks://us-east-2/demo-cluster", context: "demo-cluster" });
    expect(familyListArgv(r.scopes[0]!)).toEqual(["index", "kubernetes", "--kubeconfig", "eks://us-east-2/demo-cluster", "--context", "demo-cluster"]);
  });
  it("stops with the reason when the name is only known at plan time", () => {
    const e = estate("random_pet.x.id");
    const r = folderScopes(join(e.base, "tracker"), "tracker", { env: {}, vars: {}, upstream: e.upstream });
    expect(r.stops[0]!.text[0]).toBe("tracker: its kubernetes provider reaches the EKS cluster data.aws_eks_cluster.main. behold cannot read its name before the folder is planned.");
  });
});

describe("a folder behold cannot connect yet holds only itself and its readers", () => {
  it("lists and matches the AWS folder, leaves the Kubernetes folder and its reader out, and says why", async () => {
    const h = harness({ aws: true });
    writeFileSync(join(h.dir, "apps", "main.tf"), 'provider "kubernetes" {\n  host  = var.host\n  token = var.token\n}\nresource "kubernetes_namespace" "apps" {}\n');
    mkdirSync(join(h.dir, "reader"), { recursive: true });
    writeFileSync(join(h.dir, "reader", "main.tf"), 'provider "aws" {\n  region = "us-east-1"\n}\ndata "terraform_remote_state" "apps" {\n  backend = "local"\n  config = {\n    path = "../apps/terraform.tfstate"\n  }\n}\nresource "aws_sqs_queue" "q" {}\n');
    const r = await h.run(["--state", "local", "--plain"]);
    // The folder and its reader stay in the table, waiting, each with why; the run goes on with net.
    expect(r.out).toMatch(/apps\s+waiting\s+its kubernetes provider connects with host and credentials/);
    expect(r.out).toMatch(/reader\s+waiting\s+reader reads the state of apps, which is held back\./);
    expect(h.calls.some((c) => c.args.includes("index") && c.args.includes("aws"))).toBe(true);
    expect(h.calls.some((c) => c.args.includes("index") && c.args.includes("kubernetes"))).toBe(false);
    const pairs = h.calls.filter((c) => c.args.some((a) => a.startsWith("-pair-out=")));
    const dirs = pairs.map((c) => c.args.find((a) => a.startsWith("-chdir="))!.slice("-chdir=".length).split("/").pop());
    expect(dirs).toEqual(["net"]);
  });
});

describe("a listing the sign-in was refused for", () => {
  it("stops at List with what could not be read and the permission it lacks", () => {
    const out = ["cloudflare abc: 0 nodes", "coverage: 0 (type, location) listed, 21 not observed", "  note: 11 no-credentials notes, for example: access/apps was not listed: HTTP 403: 10000: Authentication error", "behold index: wrote v1.json under cloud/cloudflare/abc/x in /s"].join("\n");
    const unread = listingUnread(out)!;
    expect(unread).toEqual({ listed: 0, notObserved: 21, denied: ["access/apps was not listed: HTTP 403: 10000: Authentication error"], status: "403" });
    const stop = unreadStop("cloudflare", "Cloudflare account abc", { result: { unread } })!;
    expect(stop.kind).toBe("fix");
    expect(stop.text[0]).toBe("The listing of Cloudflare account abc could not read 21 of the kinds it was asked for: the sign-in was refused (HTTP 403). Without them behold cannot tell which resources exist.");
    expect(stop.text.at(-1)).toMatch(/^Give the sign-in an API token with read permission/);
    expect(listingUnread(out.replace("21 not observed", "0 not observed"))).toBeUndefined();
    expect(unreadStop("aws", "AWS account 1", { result: {} })).toBeUndefined();
  });
});
