import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fromScope, scopeKindsOf, fromFiles, fromLive, fromLogs, fromNames, fromTags, fromValidation, listBuckets, liveNameCount, prefixHolds, varType, varUses, type AwsCall } from "./cold-start-finds.ts";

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
});
