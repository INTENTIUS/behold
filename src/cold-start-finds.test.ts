import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fromScope, scopeKindsOf, fromFiles, fromLive, fromLogs, fromNames, fromTags, fromValidation, listBuckets, liveNameCount, prefixHolds, varPlaces, varType, varUses, type AwsCall } from "./cold-start-finds.ts";

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-finds-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  return dir;
}

const NET = `variable "vpc_cidr" {}
variable "env" {
  type = string
  validation {
    condition     = contains(["prod", "stage"], var.env)
    error_message = "prod or stage"
  }
}
locals {
  name = "qfl-\${var.env}"
}
resource "aws_vpc" "main" {
  cidr_block = var.vpc_cidr # the whole range
  tags = { Name = "qfl-\${var.env}-vpc" }
}
resource "aws_security_group_rule" "in" {
  cidr_ipv4 = var.vpc_cidr
  from_port = cidrsubnet(var.vpc_cidr, 8, 0)
}
module "edge" {
  source = "./modules/edge"
  range  = var.vpc_cidr
}
`;

describe("where a variable's value is", () => {
  it("live: the arguments that are exactly the variable, through a local module too", () => {
    const d = repo({ "net/main.tf": NET, "net/modules/edge/main.tf": 'variable "range" {}\nresource "aws_route" "r" {\n  destination_cidr_block = var.range\n}\n' });
    expect(varUses(join(d, "net")).get("vpc_cidr")).toEqual([
      { address: "aws_vpc.main", arg: "cidr_block" },
      { address: "aws_security_group_rule.in", arg: "cidr_ipv4" },
      { address: "module.edge.aws_route.r", arg: "destination_cidr_block" },
    ]);
  });

  it("live: the listing's value of the argument on the matched resource; a cloud read when the listing has none; disagreement gives both", () => {
    const d = repo({ "net/main.tf": NET, "net/pairs.jsonl.report.json": JSON.stringify({ paired: [{ address: "aws_vpc.main", node: "aws/1/us-east-2/AWS::EC2::VPC/vpc-1" }, { address: "aws_security_group_rule.in", node: "aws/1/us-east-2/AWS::EC2::SecurityGroupIngress/sgr-1" }] }) });
    const index = join(d, "index");
    mkdirSync(join(index, "cloud", "aws", "1", "k"), { recursive: true });
    const node = (id: string, attrs: Record<string, unknown>) => ({ id, kind: id.split("/")[3], attrs, listedType: id.split("/")[3], nativeId: id.split("/").pop(), location: "us-east-2" });
    const write = (sgr: Record<string, unknown>) => writeFileSync(join(index, "cloud", "aws", "1", "k", "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [node("aws/1/us-east-2/AWS::EC2::VPC/vpc-1", { CidrBlock: "10.42.0.0/16" }), node("aws/1/us-east-2/AWS::EC2::SecurityGroupIngress/sgr-1", sgr)] } }));
    const uses = varUses(join(d, "net")).get("vpc_cidr")!;
    const report = join(d, "net", "pairs.jsonl.report.json");
    write({});
    const reads: string[] = [];
    const read = (t: string, id: string) => (reads.push(`${t} ${id}`), { CidrIpv4: "10.42.0.0/16" });
    expect(fromLive(join(d, "net"), report, uses, index, read)).toEqual([{ value: "10.42.0.0/16", source: "on the live aws_vpc.main", route: "live" }]);
    expect(reads).toEqual(["AWS::EC2::SecurityGroupIngress sgr-1"]);
    write({ CidrIpv4: "10.0.0.0/8" });
    expect(fromLive(join(d, "net"), report, uses, index, () => ({})).map((f) => f.value)).toEqual(["10.42.0.0/16", "10.0.0.0/8"]);
    // A value the listing masked is no find.
    for (const marker of ["<masked>", "[REDACTED]"]) {
      write({ CidrIpv4: marker });
      expect(fromLive(join(d, "net"), report, uses, index, () => ({})).map((f) => f.value)).toEqual(["10.42.0.0/16"]);
    }
  });

  it("live: a resource matched by hand or confirmed by its tags (a kept line, no node) is found among the listed nodes by its id", () => {
    const d = repo({ "net/main.tf": NET, "net/pairs.jsonl.report.json": JSON.stringify({ paired: [], kept: [{ address: "aws_vpc.main", id: "vpc-1", from: "hand" }] }) });
    const index = join(d, "index");
    mkdirSync(join(index, "cloud", "aws", "1", "k"), { recursive: true });
    // The listing holds only the VPC's id: the cloud read gives its CIDR.
    writeFileSync(join(index, "cloud", "aws", "1", "k", "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [{ id: "aws/1/us-east-2/AWS::EC2::VPC/vpc-1", kind: "AWS::EC2::VPC", attrs: { VpcId: "vpc-1" }, listedType: "AWS::EC2::VPC", nativeId: "vpc-1", location: "us-east-2" }, { id: "aws/1/us-east-2/AWS::EC2::VPC/vpc-2", kind: "AWS::EC2::VPC", attrs: { VpcId: "vpc-2" }, listedType: "AWS::EC2::VPC", nativeId: "vpc-2", location: "us-east-2" }] } }));
    const uses = varUses(join(d, "net")).get("vpc_cidr")!;
    const reads: string[] = [];
    const read = (t: string, id: string) => (reads.push(`${t} ${id}`), id === "vpc-1" ? { CidrBlock: "10.42.0.0/16" } : {});
    expect(fromLive(join(d, "net"), join(d, "net", "pairs.jsonl.report.json"), uses, index, read)).toEqual([{ value: "10.42.0.0/16", source: "on the live aws_vpc.main", route: "live" }]);
    expect(reads).toEqual(["AWS::EC2::VPC vpc-1"]);
  });

  it("live: a list of the variable alone and an argument in a nested block are uses; a map, a meta block or a longer list is not", () => {
    const code = `resource "azurerm_virtual_network" "main" {
  address_space = [var.vpc_cidr]
  tags = {
    range = var.vpc_cidr
  }
  lifecycle {
    note = var.vpc_cidr
  }
}
resource "google_compute_firewall" "f" {
  source_ranges = [var.vpc_cidr, "10.0.0.0/8"]
}
resource "azurerm_linux_virtual_machine_scale_set" "s" {
  admin_ssh_key {
    username   = "ops"
    public_key = var.key
  }
}
`;
    const d = repo({ "net/main.tf": code });
    const uses = varUses(join(d, "net"));
    expect(uses.get("vpc_cidr")).toEqual([{ address: "azurerm_virtual_network.main", arg: "address_space", list: true }]);
    expect(uses.get("key")).toEqual([{ address: "azurerm_linux_virtual_machine_scale_set.s", arg: "public_key", blocks: ["admin_ssh_key"] }]);
    // Live: the one element of the list, at the top of the read or in its properties bag, through an object of one key; a nested block read as a list of one.
    const report = join(d, "net", "pairs.jsonl.report.json");
    writeFileSync(report, JSON.stringify({ paired: [{ address: "azurerm_virtual_network.main", node: "azure/1/eastus2/vnet/v-1" }, { address: "azurerm_linux_virtual_machine_scale_set.s", node: "azure/1/eastus2/vmss/s-1" }] }));
    const index = join(d, "index");
    mkdirSync(join(index, "cloud", "azure", "1", "k"), { recursive: true });
    const node = (id: string, attrs: Record<string, unknown>) => ({ id, kind: id.split("/")[3], attrs, listedType: id.split("/")[3], nativeId: id.split("/").pop(), location: "eastus2" });
    const write = (vnet: Record<string, unknown>) => writeFileSync(join(index, "cloud", "azure", "1", "k", "20261212T000000Z-000000000000.json"), JSON.stringify({ graph: { nodes: [node("azure/1/eastus2/vnet/v-1", vnet), node("azure/1/eastus2/vmss/s-1", { adminSshKey: [{ username: "ops", publicKey: "ssh-ed25519 AAAA0000" }] })] } }));
    write({ properties: { addressSpace: { addressPrefixes: ["10.42.0.0/16"] } } });
    expect(fromLive(join(d, "net"), report, uses.get("vpc_cidr")!, index, () => ({}))).toEqual([{ value: "10.42.0.0/16", source: "on the live azurerm_virtual_network.main", route: "live" }]);
    expect(fromLive(join(d, "net"), report, uses.get("key")!, index, () => ({})).map((f) => f.value)).toEqual(["ssh-ed25519 AAAA0000"]);
    write({ addressSpace: ["10.7.0.0/16"] });
    expect(fromLive(join(d, "net"), report, uses.get("vpc_cidr")!, index, () => ({})).map((f) => f.value)).toEqual(["10.7.0.0/16"]);
    // Two ranges on the live object: no one value to offer.
    write({ addressSpace: ["10.7.0.0/16", "10.8.0.0/16"] });
    expect(fromLive(join(d, "net"), report, uses.get("vpc_cidr")!, index, () => ({}))).toEqual([]);
  });

  // The use shapes the engine's -read-variable and this listing route take, from one description kept in both repositories.
  it("live: varUses takes the use shapes the shared description gives it, in step with the engine's read-back", () => {
    const fx = JSON.parse(readFileSync(join(import.meta.dirname, "__fixtures__", "readable-uses.json"), "utf8")) as { cases: { name: string; code: string; engine: boolean; listing: boolean; why?: string }[] };
    expect(fx.cases.length).toBeGreaterThan(0);
    for (const c of fx.cases) {
      // Where the two differ, the description says why.
      if (c.engine !== c.listing) expect(c.why, c.name).toBeTruthy();
      const d = repo({ "f/main.tf": `variable "v" {}\n${c.code}` });
      expect((varUses(join(d, "f")).get("v") ?? []).length > 0, c.name).toBe(c.listing);
    }
    // The shapes this read-back is for: both sides take them.
    for (const name of ["list of the variable alone", "argument in a nested block", "argument two blocks down", "list of the variable alone in a nested block"]) {
      const c = fx.cases.find((x) => x.name === name)!;
      expect(c && c.engine && c.listing, name).toBe(true);
    }
  });

  it("log: the plan's echo is read only for an argument that is the variable itself", () => {
    const log = join(repo({ "ci.log": '  # aws_vpc.main will be created\n  + resource "aws_vpc" "main" {\n      + address_space = "10.9.0.0/16"\n    }\n' }), "ci.log");
    expect(fromLogs([log], "vpc_cidr", [{ address: "aws_vpc.main", arg: "address_space", list: true }])).toEqual([]);
    expect(fromLogs([log], "vpc_cidr", [{ address: "aws_vpc.main", arg: "address_space" }]).map((f) => f.value)).toEqual(["10.9.0.0/16"]);
  });

  it("file: every variables file in the folder that sets it, .tfvars and .tfvars.json", () => {
    const d = repo({ "n/main.tf": NET, "n/prod.tfvars": 'env = "prod" # live\nvpc_cidr = "10.42.0.0/16"\n', "n/stage.tfvars.json": '{"env": "stage"}', "n/other.tfvars": "count = 3\n" });
    expect(fromFiles(d, join(d, "n"), "env")).toEqual([
      { value: "prod", source: "in n/prod.tfvars", route: "file" },
      { value: "stage", source: "in n/stage.tfvars.json", route: "file" },
    ]);
  });

  it("log: a -var or TF_VAR_ line, and the plan's echo of an argument that is the variable", () => {
    const d = repo({
      "a.log": "\x1b[1mterraform plan -var 'env=prod' -var=size=3\nexport TF_VAR_region=us-east-2\n",
      "b.log": '  # aws_vpc.main will be created\n  + resource "aws_vpc" "main" {\n      + arn        = (known after apply)\n      + cidr_block = "10.42.0.0/16"\n    }\n\nPlan: 1 to add, 0 to change, 0 to destroy.\n',
    });
    expect(fromLogs([join(d, "a.log")], "env", []).map((f) => f.value)).toEqual(["prod"]);
    expect(fromLogs([join(d, "a.log")], "size", []).map((f) => f.value)).toEqual(["3"]);
    expect(fromLogs([join(d, "a.log")], "region", []).map((f) => f.value)).toEqual(["us-east-2"]);
    expect(fromLogs([join(d, "b.log")], "vpc_cidr", [{ address: "aws_vpc.main", arg: "cidr_block" }])).toEqual([{ value: "10.42.0.0/16", source: "in the CI log", route: "log" }]);
  });

  it("name: the template matched against a workspace name or a live name; only one value counts", () => {
    const d = repo({ "app/main.tf": 'data "terraform_remote_state" "n" {\n  config = {\n    workspaces = {\n      name = "network-${var.env}"\n    }\n  }\n}\n', "net/main.tf": 'terraform {\n  cloud {\n    workspaces {\n      name = "network-prod"\n    }\n  }\n}\n' });
    const dirs = [join(d, "app"), join(d, "net")];
    expect(fromNames(dirs, "env", dirs, [])).toEqual([{ value: "prod", source: "from the workspace name network-prod", route: "name" }]);
    // Two values: no answer from names.
    expect(fromNames(dirs, "env", dirs, ["network-stage"])).toEqual([]);
    // A name that runs on past the separator says nothing.
    expect(fromNames(dirs, "env", dirs, ["network-prod-public-a"])).toEqual([{ value: "prod", source: "from the workspace name network-prod", route: "name" }]);
    expect(liveNameCount(dirs, "env", "prod", ["network-prod-a", "network-prod-b", "x"])).toBe(2);
  });

  it("name: live names that agree on one value outweigh a literal of the code no live resource carries", () => {
    // The template "acme-${var.env}" also fits the label "acme-demo" and the name "acme-public": neither is a live name.
    const d = repo({
      "ids/main.tf": 'locals {\n  name = "acme-${var.env}"\n}\nprovider "google" {\n  default_labels = {\n    env  = var.env\n    demo = "acme-demo"\n  }\n}\nresource "google_compute_network" "n" {\n  name = "acme-public"\n}\n',
    });
    const dirs = [join(d, "ids")];
    expect(fromNames(dirs, "env", dirs, ["acme-prod", "example-project"])).toEqual([{ value: "prod", source: "from the live name acme-prod", route: "name" }]);
    // Without a live name, the literals alone disagree: nothing.
    expect(fromNames(dirs, "env", dirs, [])).toEqual([]);
    // Live names that disagree: nothing.
    expect(fromNames(dirs, "env", dirs, ["acme-prod", "acme-stage"])).toEqual([]);
  });

  it("tags: a folder whose resources carry no labels reads the value on the labels every folder's map shares", () => {
    const map = (team: string) => `provider "google" {\n  default_labels = {\n    team = "${team}"\n    env  = var.env\n    demo = "acme-demo"\n  }\n}\n`;
    const d = repo({ "ids/main.tf": map("security"), "net/main.tf": map("platform") });
    const listed: Record<string, string>[] = [{ team: "platform", env: "prod", demo: "acme-demo" }, { team: "platform", env: "prod", demo: "acme-demo" }, { env: "stage", demo: "other" }];
    // The folder's own map: no listed resource carries team security.
    expect(fromTags([join(d, "ids")], "env", listed)).toEqual([]);
    // demo = "acme-demo" is in every folder's map: the resources that carry it say prod.
    expect(fromTags([join(d, "ids")], "env", listed, [join(d, "ids"), join(d, "net")])).toEqual([{ value: "prod", source: "from env on 2 live resources", route: "live" }]);
    // Two values under the shared labels: nothing.
    expect(fromTags([join(d, "ids")], "env", [...listed, { team: "platform", env: "stage", demo: "acme-demo" }], [join(d, "ids"), join(d, "net")])).toEqual([]);
    // A folder whose own resources carry its map: read there, as before.
    expect(fromTags([join(d, "net")], "env", listed, [join(d, "ids"), join(d, "net")])).toEqual([{ value: "prod", source: "from env on 2 live resources", route: "live" }]);
  });

  it("validation and type: the literals a validation allows, and the declared type", () => {
    const d = repo({ "n/main.tf": `${NET}variable "on" {\n  type = bool\n}\nvariable "tier" {\n  validation {\n    condition = var.tier == "gold" || var.tier == "silver"\n    error_message = "x"\n  }\n}\n` });
    expect(fromValidation([join(d, "n")], "env").map((f) => f.value)).toEqual(["prod", "stage"]);
    expect(fromValidation([join(d, "n")], "tier").map((f) => f.value)).toEqual(["gold", "silver"]);
    expect(varType([join(d, "n")], "on")).toBe("bool");
    expect(varType([join(d, "n")], "env")).toBe("string");
  });
});

describe("the buckets a picker offers", () => {
  const aws =
    (objects: Record<string, number>): AwsCall =>
    (args) => {
      if (args[1] === "list-buckets") return { status: 0, stdout: JSON.stringify({ Buckets: Array.from({ length: 14 }, (_, i) => ({ Name: `b${i}`, CreationDate: `2026-01-${String(i + 1).padStart(2, "0")}T00:00:00Z`, ...(i % 2 ? { BucketRegion: "eu-west-1" } : {}) })) }) };
      if (args[1] === "get-bucket-location") return { status: 0, stdout: '{"LocationConstraint": null}' };
      if (args[1] === "list-objects-v2") return { status: 0, stdout: JSON.stringify({ KeyCount: objects[args[3]!] ?? 0 }) };
      return { status: 1, stdout: "" };
    };
  it("newest first, twelve, each with its region; the rest counted", () => {
    const r = listBuckets(aws({}));
    expect(r.buckets.map((b) => b.name).slice(0, 3)).toEqual(["b13", "b12", "b11"]);
    expect(r.buckets).toHaveLength(12);
    expect(r.more).toBe(2);
    expect(r.buckets[0]).toEqual({ name: "b13", region: "eu-west-1", created: "2026-01-14" });
    expect(r.buckets[1]!.region).toBe("us-east-1");
  });
  it("says whether a bucket holds objects under the prefix", () => {
    expect(prefixHolds(aws({ b3: 2 }), "b3", "repo/", "us-east-1")).toBe(true);
    expect(prefixHolds(aws({}), "b4", "repo/", "us-east-1")).toBe(false);
  });
});

describe("a scope variable's value from the environment", () => {
  it("offers what the shell implies for a provider's project, subscription or account argument, with its source", () => {
    const d = mkdtempSync(join(tmpdir(), "scope-"));
    writeFileSync(join(d, "main.tf"), 'variable "project_id" {}\nvariable "sub" {}\nvariable "name" {}\n\nprovider "google" {\n  project = var.project_id\n}\n\nprovider "azurerm" {\n  subscription_id = var.sub\n  features {}\n}\n\nresource "x" "y" {\n  project = var.name\n}\n');
    expect(scopeKindsOf([d], "project_id")).toEqual(["project"]);
    expect(scopeKindsOf([d], "sub")).toEqual(["subscription"]);
    // An argument of a resource, not a provider: no scope.
    expect(scopeKindsOf([d], "name")).toEqual([]);
    const probe = (k: string) => (k === "project" ? { value: "quill-test-4821", source: "the active gcloud project" } : undefined);
    expect(fromScope([d], "project_id", probe as never)).toEqual([{ value: "quill-test-4821", source: "the active gcloud project", route: "env" }]);
    expect(fromScope([d], "sub", probe as never)).toEqual([]);
  });

  it("reads the account of a family set on each resource from the family's table", () => {
    const d = mkdtempSync(join(tmpdir(), "scope-"));
    writeFileSync(join(d, "main.tf"), 'variable "account_id" {}\nvariable "zone" {}\n\nresource "cloudflare_d1_database" "app" {\n  account_id = var.account_id\n  name       = "app"\n}\n\nresource "x_thing" "y" {\n  account_id = var.zone\n}\n');
    expect(scopeKindsOf([d], "account_id")).toEqual(["cloudflare account"]);
    // The same argument on a family with no row: no scope.
    expect(scopeKindsOf([d], "zone")).toEqual([]);
  });
});

describe("the places a variable is used", () => {
  it("names a resource argument at any depth, and every other use by its block", () => {
    const d = mkdtempSync(join(tmpdir(), "places-"));
    writeFileSync(
      join(d, "main.tf"),
      [
        'variable "token" { sensitive = true }',
        'resource "x_script" "api" {',
        '  name = "api"',
        "  bindings = [",
        '    { name = "PLAIN", text = "a" },',
        '    { name = "TOKEN", text = var.token },',
        "  ]",
        "}",
        'resource "x_thing" "nested" {',
        "  settings {",
        "    inner {",
        "      value = var.token",
        "    }",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    expect(varPlaces(d, "token")).toEqual({ args: [{ address: "x_script.api", arg: "bindings" }, { address: "x_thing.nested", arg: "settings" }], outputs: [], others: [] });
    writeFileSync(
      join(d, "more.tf"),
      [
        'provider "x" {',
        "  api_token = var.token",
        "}",
        'data "x_zone" "z" {',
        "  name = var.token",
        "}",
        'resource "x_thing" "counted" {',
        '  count = var.token == "" ? 0 : 1',
        "}",
        'output "token" {',
        "  value     = var.token",
        "  sensitive = true",
        "}",
        "",
      ].join("\n"),
    );
    const p = varPlaces(d, "token");
    expect(p.outputs).toEqual(["token"]);
    expect(p.others).toEqual(expect.arrayContaining(["the provider block x", "the data source x_zone.z", "the count of x_thing.counted"]));
    expect(p.others).toHaveLength(3);
  });
});
