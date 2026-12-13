import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { callerRegion, declaredAws, localModuleSources, rootModuleDirs, rootVariableValue } from "./index-defaults.ts";

// A root that declares its subnets and route tables in a vendored module, and
// its queues in a module `init` installed from a registry.
function repoWithModules(): string {
  const cwd = mkdtempSync(join(tmpdir(), "behold-index-defaults-"));
  const root = join(cwd, "network");
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "main.tf"),
    [
      'terraform {\n  backend "s3" {}\n  required_providers {\n    aws = { source = "hashicorp/aws" }\n  }\n}',
      'provider "aws" {\n  region = "us-east-2"\n}',
      'resource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n}',
      'module "public" {\n  source = "../vendor/modules/subnet-tier"\n  name   = "public"\n}',
      'module "queue" {\n  source  = "registry.example.com/acme/queue/aws"\n  version = "1.0.0"\n}',
    ].join("\n\n"),
  );
  const tier = join(cwd, "vendor", "modules", "subnet-tier");
  mkdirSync(tier, { recursive: true });
  writeFileSync(
    join(tier, "main.tf"),
    ['variable "name" {}', 'resource "aws_subnet" "this" {\n  vpc_id = "x"\n}', 'module "rt" {\n  source = "./route-table"\n}'].join("\n\n"),
  );
  mkdirSync(join(tier, "route-table"), { recursive: true });
  writeFileSync(join(tier, "route-table", "main.tf"), 'resource "aws_route_table" "this" {\n  vpc_id = "x"\n}\n');
  const installed = join(root, ".terraform", "modules", "queue");
  mkdirSync(installed, { recursive: true });
  writeFileSync(join(installed, "main.tf"), 'resource "aws_sqs_queue" "main" {\n  name = "q"\n}\n');
  writeFileSync(
    join(root, ".terraform", "modules", "modules.json"),
    JSON.stringify({ Modules: [{ Key: "", Source: "", Dir: "." }, { Key: "queue", Source: "registry.example.com/acme/queue/aws", Dir: ".terraform/modules/queue" }] }),
  );
  return cwd;
}

describe("declared types include the modules a root calls", () => {
  it("reads local module sources, nested ones, and modules init installed", () => {
    const cwd = repoWithModules();
    const declared = declaredAws(cwd)!;
    expect(declared.roots).toEqual(["network"]);
    expect(declared.types).toEqual(["AWS::EC2::VPC", "AWS::EC2::Subnet", "AWS::EC2::RouteTable", "AWS::SQS::Queue"]);
  });

  it("follows each module directory once, root first", () => {
    const cwd = repoWithModules();
    const dirs = rootModuleDirs(join(cwd, "network"));
    expect(dirs).toEqual([
      join(cwd, "network"),
      join(cwd, "vendor", "modules", "subnet-tier"),
      join(cwd, "vendor", "modules", "subnet-tier", "route-table"),
      join(cwd, "network", ".terraform", "modules", "queue"),
    ]);
  });

  it("takes only local paths as module sources", () => {
    const src = 'module "a" {\n  source = "./a"\n}\nmodule "b" {\n  source = "hashicorp/b/aws"\n}\nmodule "c" {\n  count  = 1\n  source = "../c"\n}\n';
    expect(localModuleSources(src)).toEqual(["./a", "../c"]);
  });
});

describe("a region the code takes from a variable", () => {
  const repo = (tfvars?: string) => {
    const cwd = mkdtempSync(join(tmpdir(), "behold-index-region-"));
    mkdirSync(join(cwd, "app"), { recursive: true });
    writeFileSync(join(cwd, "app", "main.tf"), 'provider "aws" {\n  region = var.region\n}\nvariable "region" {\n  type    = string\n  default = "us-east-2"\n}\nresource "aws_sqs_queue" "q" {}\n');
    if (tfvars !== undefined) writeFileSync(join(cwd, "app", "terraform.tfvars"), tfvars);
    return cwd;
  };
  it("takes the variable's default", () => {
    expect(declaredAws(repo())!.regions).toEqual(["us-east-2"]);
  });
  it("takes terraform.tfvars over the default, and a typed value over both", () => {
    const cwd = repo('region = "eu-west-1"\n');
    expect(declaredAws(cwd)!.regions).toEqual(["eu-west-1"]);
    expect(rootVariableValue(join(cwd, "app"), "region", { region: "ap-south-1" })).toBe("ap-south-1");
  });
  it("names the caller's own region from the environment, else the profile in the config file", () => {
    expect(callerRegion({ AWS_REGION: "us-west-2" }, "/nowhere")).toBe("us-west-2");
    const home = mkdtempSync(join(tmpdir(), "behold-home-"));
    mkdirSync(join(home, ".aws"));
    writeFileSync(join(home, ".aws", "config"), "[default]\nregion = eu-central-1\n[profile work]\nregion = ca-central-1\n");
    expect(callerRegion({}, home)).toBe("eu-central-1");
    expect(callerRegion({ AWS_PROFILE: "work" }, home)).toBe("ca-central-1");
    expect(callerRegion({}, "/nowhere")).toBe("");
  });
});
