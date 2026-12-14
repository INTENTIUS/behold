// The guide's edits of a person's Terraform files: each one reads strings,
// heredocs, comments and nested blocks as HCL does, and each one that has an
// undo gives the original bytes back.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { closingBrace, codeMask, hclValue, ignoreChangesEdit, keepReadersPlan, ignoredNow, moduleCopyTargets, moduleSourceEdit, oldBackendHost, putBackEdit, removeIgnoreEdit, setAsideEdit, valuesEdit, type FileEdit } from "./cold-start-backend.ts";

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "cs-edits-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  return dir;
}

function ok(e: FileEdit | { none: string }): FileEdit {
  if ("none" in e) throw new Error(e.none);
  return e;
}

/** Apply `edit`, then `undo`, on a main.tf holding `src`: the text after the edit, and the undo's text. */
function roundTrip(src: string, edit: (dir: string) => FileEdit | { none: string }, undo: (dir: string) => FileEdit | { none: string }): { after: string; back: string } {
  const dir = project({ "app/main.tf": src });
  const after = ok(edit(dir)).after;
  writeFileSync(join(dir, "app", "main.tf"), after);
  return { after, back: ok(undo(dir)).after };
}

describe("codeMask", () => {
  it("keeps offsets and hides string, heredoc and comment text", () => {
    const src = 'a = "x { ${f("}")} }" # {\nb = <<EOF\n{ }\nEOF\n/* } */ c = { d = 1 }\n';
    const k = codeMask(src);
    expect(k.length).toBe(src.length);
    expect(k.replace(/[~@]/g, "")).not.toMatch(/[{}].*[{}].*[{}].*[{}].*[{}]/s);
    expect(closingBrace(src, src.indexOf("c = {") + 4)).toBe(src.lastIndexOf("}"));
  });
});

describe("hclValue (D19)", () => {
  it("keeps a number-shaped string a string unless the variable is a number", () => {
    expect(hclValue("14.10")).toBe('"14.10"');
    expect(hclValue("14.10", "string")).toBe('"14.10"');
    expect(hclValue("1.30", "number")).toBe("1.30");
    expect(hclValue("abc", "number")).toBe('"abc"');
    expect(hclValue("true", "bool")).toBe("true");
    expect(hclValue("true")).toBe('"true"');
    expect(hclValue('["a", "b"]')).toBe('["a", "b"]');
    expect(hclValue('["a"]', "string")).toBe('"[\\"a\\"]"');
  });

  it("escapes interpolation and directive openers", () => {
    expect(hclValue("p${x}q%{y}")).toBe('"p$${x}q%%{y}"');
    expect(hclValue("$${x}")).toBe('"$$${x}"');
    expect(hclValue('a"b\\c\nd\te\bf')).toBe('"a\\"b\\\\c\\nd\\te\\u0008f"');
  });

  it("reads the declared type in the folder for the values edit", () => {
    const dir = project({ "app/variables.tf": 'variable "engine_version" {\n  type = string\n}\nvariable "replicas" {\n  type    = number\n}\nvariable "loose" {}\n' });
    const e = valuesEdit(dir, "app", "terraform.tfvars", { engine_version: "14.10", replicas: "3", loose: "1.30", secret: "a${b}" });
    expect(e.after).toBe('engine_version = "14.10"\nreplicas = 3\nloose = "1.30"\nsecret = "a$${b}"\n');
  });
});

const res = (body: string) => `resource "terraform_data" "r" {\n${body}}\n`;

describe("ignore_changes edit and its undo", () => {
  const add = (attrs: string[]) => (d: string) => ignoreChangesEdit(d, "app", "terraform_data.r", attrs);
  const del = (attrs: string[]) => (d: string) => removeIgnoreEdit(d, "app", "terraform_data.r", attrs);

  it("D23: adds to a list holding an indexed element", () => {
    const src = res('  input = { Owner = "x" }\n  lifecycle {\n    ignore_changes = [input["Owner"], triggers_replace]\n  }\n');
    const { after, back } = roundTrip(src, add(["output"]), del(["output"]));
    expect(after).toContain('ignore_changes = [input["Owner"], triggers_replace, output]');
    expect(back).toBe(src);
  });

  it("D23: a ] inside a string or a comment does not end the list", () => {
    const src = res('  lifecycle {\n    ignore_changes = [\n      input["a]"], # ]\n      triggers_replace,\n    ]\n  }\n');
    const { after, back } = roundTrip(src, add(["output"]), del(["output"]));
    expect(after).toContain('      triggers_replace,\n      output,\n    ]');
    expect(back).toBe(src);
  });

  it("D24: a one-line lifecycle block gets its own lines", () => {
    const src = res("  lifecycle { prevent_destroy = true }\n");
    const e = ok(add(["input"])(project({ "app/main.tf": src })));
    expect(e.after).toBe(res("  lifecycle {\n    ignore_changes = [input]\n    prevent_destroy = true\n  }\n"));
  });

  it("D24: a one-line resource gets its own lines", () => {
    const e = ok(add(["input"])(project({ "app/main.tf": 'resource "terraform_data" "r" { input = "x" }\n' })));
    expect(e.after).toBe('resource "terraform_data" "r" {\n  input = "x"\n\n  lifecycle {\n    ignore_changes = [input]\n  }\n}\n');
    const empty = ok(add(["input"])(project({ "app/main.tf": 'resource "terraform_data" "r" {}\n' })));
    expect(empty.after).toBe('resource "terraform_data" "r" {\n  lifecycle {\n    ignore_changes = [input]\n  }\n}\n');
  });

  it("D25: the undo takes out the target's own empty lifecycle, not another's", () => {
    const other = 'resource "terraform_data" "o" {\n  lifecycle {}\n}\n\n';
    const src = `${other}${res('  input = "x"\n')}`;
    const { after, back } = roundTrip(src, add(["input"]), del(["input"]));
    expect(after).toContain(other);
    expect(back).toBe(src);
  });

  it("round-trips a new lifecycle block, a new line and an added element", () => {
    for (const src of [
      res('  input = "x"\n'),
      res('  input = "x"\n  lifecycle {\n    create_before_destroy = true\n  }\n'),
      res('  input = "x"\n  lifecycle { # keep\n    ignore_changes = [triggers_replace]\n  }\n'),
      res("  input = <<EOF\n{ not a block\n  lifecycle {\nEOF\n  # } a comment with a brace\n"),
      res('  input = "x"\n').replace(/\n/g, "\r\n"),
      res('  input = "${jsonencode({ a = "}" })}"\n').replace(/\n$/, ""),
    ]) {
      const { after, back } = roundTrip(src, add(["input", "output"]), del(["input", "output"]));
      expect(after).not.toBe(src);
      if (src.includes("\r\n")) expect(after.replace(/\r\n/g, "")).not.toContain("\n");
      expect(back).toBe(src);
    }
  });

  it("finds the lifecycle block of the resource, not one in a heredoc or a nested block", () => {
    const src = res('  input = <<EOF\n  lifecycle {\n    ignore_changes = [x]\n  }\nEOF\n  dynamic "x" {\n    for_each = []\n    content {\n      lifecycle = 1\n    }\n  }\n');
    const { after, back } = roundTrip(src, add(["input"]), del(["input"]));
    expect(after).toContain('  }\n\n  lifecycle {\n    ignore_changes = [input]\n  }\n}');
    expect(back).toBe(src);
  });

  it("reads the list the resource ignores now", () => {
    const dir = project({ "app/main.tf": res('  lifecycle {\n    ignore_changes = [input["a]"], output]\n  }\n') });
    expect(ignoredNow(dir, "app", "terraform_data.r")).toEqual(["output"]);
  });
});

describe("set-aside and put-back (D26)", () => {
  const aside = (d: string) => setAsideEdit(d, "app", "terraform_data.r");
  const back = (d: string) => putBackEdit(d, "app", "terraform_data.r");
  const tail = 'resource "terraform_data" "after" {\n  input = 1\n}\n';

  it("puts back a block whose strings, heredocs and comments hold braces, byte for byte", () => {
    for (const src of [
      `${res('  input = "closes with }"\n')}\n${tail}`,
      `${res("  # {x\n  input = 1\n")}\n${tail}`,
      `${res("  input = <<-EOT\n    }\n    {{\n  EOT\n")}\n${tail}`,
      `${res('  input = "a"\n').replace(/\n/g, "\r\n")}\r\n${tail.replace(/\n/g, "\r\n")}`,
      res('  input = "}"\n').replace(/\n$/, ""),
    ]) {
      const r = roundTrip(src, aside, back);
      expect(r.back).toBe(src);
      expect(r.after.startsWith("# Set aside by the cold-start guide until after the import: terraform_data.r")).toBe(true);
      if (src.includes('"after"')) expect(r.after).toMatch(/^resource "terraform_data" "after" \{\r?$/m);
    }
  });

  it("comments out the whole block, a string with a brace included", () => {
    const dir = project({ "app/main.tf": `${res('  input = "closes with }"\n  output = 2\n')}\n${tail}` });
    const e = ok(aside(dir));
    expect(e.after).toContain('#   output = 2\n# }\n\nresource "terraform_data" "after" {');
  });
});

describe("module source edit (D27)", () => {
  const caller = 'module "role" {\n  source  = "terraform-aws-modules/iam/aws//modules/iam-role"\n  version = "5.0.0"\n}\n';

  it("points a //subdir source at the copy's subdir", () => {
    const dir = project({ "app/main.tf": caller, "vendor/iam/main.tf": "", "vendor/iam/modules/iam-role/main.tf": "" });
    const targets = moduleCopyTargets(dir, "terraform-aws-modules/iam/aws//modules/iam-role", ["app"]);
    expect(targets).toEqual(["vendor/iam/modules/iam-role"]);
    const e = ok(moduleSourceEdit(dir, "app", "role", targets[0]!));
    expect(e.after).toBe('module "role" {\n  source  = "../vendor/iam/modules/iam-role"\n}\n');
  });

  it("offers no copy that lacks the subdir", () => {
    const dir = project({ "app/main.tf": caller, "examples/iam/main.tf": "" });
    expect(moduleCopyTargets(dir, "terraform-aws-modules/iam/aws//modules/iam-role", ["app"])).toEqual([]);
    expect(moduleCopyTargets(dir, "terraform-aws-modules/iam/aws//../x", ["app"])).toEqual([]);
    expect(moduleCopyTargets(dir, "terraform-aws-modules/iam/aws", ["app"])).toEqual(["examples/iam"]);
  });

  it("reads source and version at the module's top level only", () => {
    const src = 'module "role" {\n  tags = {\n    version = "keep"\n  }\n  source = "terraform-aws-modules/iam/aws"\n  version = "5.0.0"\n}\n';
    const dir = project({ "app/main.tf": src.replace(/\n/g, "\r\n"), "vendor/iam/main.tf": "" });
    const e = ok(moduleSourceEdit(dir, "app", "role", "vendor/iam"));
    expect(e.after).toBe('module "role" {\r\n  tags = {\r\n    version = "keep"\r\n  }\r\n  source = "../vendor/iam"\r\n}\r\n');
    expect(readFileSync(join(dir, "app", "main.tf"), "utf8")).toContain("5.0.0");
  });
});

describe("oldBackendHost: the backend the code names, for the line that says it may still hold a state", () => {
  const dirWith = (tf: string): string => {
    const d = mkdtempSync(join(tmpdir(), "behold-oldhost-"));
    writeFileSync(join(d, "main.tf"), tf);
    return d;
  };
  it("names the hostname and the organisation a cloud block gives", () => {
    expect(oldBackendHost(dirWith('terraform {\n  cloud {\n    hostname     = "platform.example.com"\n    organization = "quillfield"\n    workspaces { name = "net" }\n  }\n}\n'))).toBe("platform.example.com (organisation quillfield)");
  });
  it("names terraform's default host when the block gives no hostname", () => {
    expect(oldBackendHost(dirWith('terraform {\n  cloud {\n    organization = "quillfield"\n  }\n}\n'))).toBe("app.terraform.io (organisation quillfield)");
    expect(oldBackendHost(dirWith("terraform {\n  cloud {}\n}\n"))).toBe("app.terraform.io");
  });
  it("reads a backend \"remote\" block the same way", () => {
    expect(oldBackendHost(dirWith('terraform {\n  backend "remote" {\n    hostname     = "tfe.example.com"\n    organization = "acme"\n    workspaces { name = "net" }\n  }\n}\n'))).toBe("tfe.example.com (organisation acme)");
  });
  it("names another backend by its type and what identifies its state", () => {
    expect(oldBackendHost(dirWith('terraform {\n  backend "s3" {\n    bucket = "old-states"\n    key    = "net/terraform.tfstate"\n    region = "us-east-2"\n  }\n}\n'))).toBe("s3://old-states/net/terraform.tfstate");
    expect(oldBackendHost(dirWith('terraform {\n  backend "consul" {\n    path = "tf/net"\n  }\n}\n'))).toBe("the consul backend (path tf/net)");
  });
  it("answers nothing when the code names no backend", () => {
    expect(oldBackendHost(dirWith('resource "aws_s3_bucket" "b" {}\n'))).toBe("");
  });
});

describe("keepReadersPlan: a leave-out that keeps its readers", () => {
  // The walk's edge folder: an unmarkable release, a TLS key and certificate only the run computes, and the Secret that reads both.
  const EDGE = `locals {
  ingress_class = "nginx"
}

resource "tls_private_key" "default" {
  algorithm = "ECDSA"
}

resource "tls_self_signed_cert" "default" {
  private_key_pem = tls_private_key.default.private_key_pem
}

resource "helm_release" "ingress_nginx" {
  name      = "ingress-nginx"
  namespace = "ingress-nginx"
  values = [yamlencode({
    controller = { ingressClassResource = { name = local.ingress_class } }
  })]
}

resource "kubernetes_secret_v1" "default_tls" {
  metadata {
    name      = "qfl-default-tls"
    namespace = helm_release.ingress_nginx.namespace
  }
  data = {
    "tls.crt" = tls_self_signed_cert.default.cert_pem
  }
}
`;
  const OUTPUTS = `output "namespace" {
  value = helm_release.ingress_nginx.namespace
}

output "tls_secret_name" {
  value = kubernetes_secret_v1.default_tls.metadata[0].name
}
`;

  it("the release alone: the Secret and the output keep their value, written as the release's own expression", () => {
    const dir = project({ "edge/main.tf": EDGE, "edge/outputs.tf": OUTPUTS });
    const p = keepReadersPlan(dir, "edge", ["helm_release.ingress_nginx"]);
    expect(p.leave).toEqual(["helm_release.ingress_nginx"]);
    expect(p.stuck).toEqual([]);
    expect(p.subs.map((x) => `${x.file}:${x.line} ${x.place} ${x.ref} -> ${x.expr}`)).toEqual([
      "edge/main.tf:24 kubernetes_secret_v1.default_tls helm_release.ingress_nginx.namespace -> \"ingress-nginx\"",
      "edge/outputs.tf:2 outputs.tf:2 helm_release.ingress_nginx.namespace -> \"ingress-nginx\"",
    ]);
  });

  it("the key: the certificate and the Secret read values only the run computes and leave with it; the Secret's name output keeps its name from the nested block", () => {
    const dir = project({ "edge/main.tf": EDGE, "edge/outputs.tf": OUTPUTS });
    const p = keepReadersPlan(dir, "edge", ["tls_private_key.default"]);
    expect(p.leave).toEqual(["tls_private_key.default", "tls_self_signed_cert.default", "kubernetes_secret_v1.default_tls"]);
    expect(p.readers).toEqual({ "tls_private_key.default": ["tls_self_signed_cert.default"], "tls_self_signed_cert.default": ["kubernetes_secret_v1.default_tls"] });
    expect(p.subs.map((x) => `${x.ref} -> ${x.expr}`)).toEqual(['kubernetes_secret_v1.default_tls.metadata[0].name -> "qfl-default-tls"']);
    // The Secret's namespace reads the release, which stays: nothing to put back there.
    expect(p.stuck).toEqual([]);
  });

  it("both: the Secret's name output resolves through the release it reads, and an output of a computed value is stuck", () => {
    const dir = project({ "edge/main.tf": EDGE, "edge/outputs.tf": `${OUTPUTS}\noutput "ns_of_secret" {\n  value = kubernetes_secret_v1.default_tls.metadata[0].namespace\n}\n\noutput "key" {\n  value = tls_private_key.default.public_key_pem\n}\n` });
    const p = keepReadersPlan(dir, "edge", ["helm_release.ingress_nginx", "tls_private_key.default"]);
    expect(p.subs.map((x) => `${x.ref} -> ${x.expr}`)).toEqual(['helm_release.ingress_nginx.namespace -> "ingress-nginx"', 'kubernetes_secret_v1.default_tls.metadata[0].name -> "qfl-default-tls"', 'kubernetes_secret_v1.default_tls.metadata[0].namespace -> "ingress-nginx"']);
    expect(p.stuck).toEqual([{ place: "outputs.tf:14", ref: "tls_private_key.default.public_key_pem", target: "tls_private_key.default" }]);
  });

  it("an instance of a for_each, or an expression that reads each, does not resolve: the reader leaves with it", () => {
    const dir = project({ "app/main.tf": 'resource "terraform_data" "a" {\n  for_each = toset(["x"])\n  input    = each.key\n}\n\nresource "terraform_data" "b" {\n  input = terraform_data.a["x"].input\n}\n' });
    const p = keepReadersPlan(dir, "app", ["terraform_data.a"]);
    expect(p.subs).toEqual([]);
    expect(p.leave).toEqual(["terraform_data.a", "terraform_data.b"]);
  });
});
