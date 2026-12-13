import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { keptValueEdits, valueUses, KEPT_VALUES_FILE, addValueImport, maskSecretImportIds, retireValueImports, secretIdsUnder, siteWords, solveTemplate, valueSites, withoutValueImports } from "./cold-start-values.ts";
import { exportScrubber } from "./export.ts";

const PW = "aB3$x:y@z/Q%9+r";
const tmp = () => mkdtempSync(join(tmpdir(), "values-"));

describe("a generated value inside another resource's argument", () => {
  it("solves a URL-encoded value out of a connection string, checked by rendering it again", () => {
    const expr = '"postgres://orders:${urlencode(random_password.orders_db.result)}@orders-db.example.internal:5432/orders"';
    const enc = encodeURIComponent(PW).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%20/g, "+");
    expect(solveTemplate(expr, "random_password.orders_db", `postgres://orders:${enc}@orders-db.example.internal:5432/orders`)).toBe(PW);
    // A live text the template does not render: nothing.
    expect(solveTemplate(expr, "random_password.orders_db", `mysql://orders:${enc}@elsewhere/orders`)).toBeUndefined();
  });

  it("solves the value alone, base64-encoded, and with another interpolation around it", () => {
    expect(solveTemplate("random_password.p.result", "random_password.p", PW)).toBe(PW);
    expect(solveTemplate("base64encode(random_password.p.result)", "random_password.p", Buffer.from(PW).toString("base64"))).toBe(PW);
    // Two ways to split the live text: no answer.
    expect(solveTemplate('"${var.user}:${random_password.p.result}"', "random_password.p", "svc:x:y")).toBeUndefined();
    expect(solveTemplate('"user=${var.user};pw=${random_password.p.result}"', "random_password.p", "user=svc;pw=secret-1")).toBe("secret-1");
  });

  it("finds where the code puts it and says so without the value", () => {
    const d = tmp();
    writeFileSync(join(d, "main.tf"), 'resource "random_password" "db" {\n  length = 20\n}\n\nresource "aws_ssm_parameter" "url" {\n  name  = "/x/url"\n  value = "postgres://u:${urlencode(random_password.db.result)}@h/db"\n}\n');
    const sites = valueSites(d, "random_password.db");
    expect(sites).toEqual([{ address: "aws_ssm_parameter.url", argument: "value", expression: '"postgres://u:${urlencode(random_password.db.result)}@h/db"' }]);
    expect(siteWords(sites[0]!, "random_password.db")).toBe('It is inside aws_ssm_parameter.url\'s value, URL-encoded, in this text: "postgres://u:${urlencode(random_password.db.result)}@h/db"');
  });
});

describe("an import id that is a secret", () => {
  it("is written as a sensitive variable, and taken out once applied with a copy kept", () => {
    const d = tmp();
    const keep = join(d, "record");
    const w = addValueImport(d, "random_password.db");
    expect(w).toMatchObject({ file: "imports-by-value.tf", variable: "import_random_password_db", added: true });
    const text = readFileSync(join(d, w.file), "utf8");
    expect(text).toContain("id = var.import_random_password_db");
    expect(text).toContain("sensitive   = true");
    expect(addValueImport(d, "random_password.db").added).toBe(false);
    writeFileSync(join(d, "imports.tf"), 'import {\n  to = aws_vpc.main\n  id = "vpc-1"\n}\n\nimport {\n  to = random_password.hook\n  id = var.import_random_password_hook\n}\n\nvariable "import_random_password_hook" {\n  type        = string\n  description = "The value of random_password.hook."\n}\n');
    expect(retireValueImports(d, ["imports.tf"], keep)).toEqual(["imports-by-value.tf", "imports.tf"]);
    expect(existsSync(join(d, "imports-by-value.tf"))).toBe(false);
    const left = readFileSync(join(d, "imports.tf"), "utf8");
    expect(left).toContain("to = aws_vpc.main");
    expect(left).not.toContain("import_random_password");
    expect(readdirSync(keep).sort()).toEqual(["imports-by-value.tf", "imports.tf"]);
    expect(withoutValueImports(left).removed).toEqual([]);
  });

  it("is masked in an export and a record copy when it was written as a literal", () => {
    const d = tmp();
    mkdirSync(join(d, "app"));
    writeFileSync(join(d, "app", "imports.tf"), `import {\n  to = random_password.orders_db\n  id = "${PW}"\n}\n\nimport {\n  to = random_id.suffix\n  id = "OnqO9Q"\n}\n`);
    expect(secretIdsUnder(d)).toEqual([PW]);
    const masked = maskSecretImportIds(readFileSync(join(d, "app", "imports.tf"), "utf8"));
    expect(masked).not.toContain(PW);
    expect(masked).toContain('id = "OnqO9Q"');
    const scrub = exportScrubber({ projectDir: d }, "/nonexistent-home");
    const graph = scrub(JSON.stringify({ nodes: [{ attrs: { source: readFileSync(join(d, "app", "imports.tf"), "utf8") } }] }));
    expect(graph).not.toContain(PW);
    expect(graph).not.toContain(JSON.stringify(PW).slice(1, -1));
    expect(graph).toContain("OnqO9Q");
  });
});

describe("a generated value kept where the cloud holds it", () => {
  const MAIN = `resource "tls_private_key" "k" {
  algorithm = "RSA"
}

resource "kubernetes_secret_v1" "tls" {
  metadata {
    name = "web-tls"
  }
  data = {
    "tls.key" = tls_private_key.k.private_key_pem
  }
}

resource "aws_key_pair" "deploy" {
  key_name   = "deploy"
  public_key = tls_private_key.k.public_key_openssh
}
`;
  const gen = (t: string) => /^(tls_|random_)/.test(t);
  it("comments the block out, reads sensitive variables, and ignores those arguments in each reader", () => {
    const root = tmp();
    mkdirSync(join(root, "app"));
    writeFileSync(join(root, "app", "main.tf"), MAIN);
    expect(valueUses(join(root, "app"), "tls_private_key.k").map((u) => [u.resource, u.argument, u.attribute])).toEqual([
      ["kubernetes_secret_v1.tls", "data", "private_key_pem"],
      ["aws_key_pair.deploy", "public_key", "public_key_openssh"],
    ]);
    const r = keptValueEdits(root, "app", "tls_private_key.k", gen);
    if ("none" in r) throw new Error(r.none);
    expect(r.variables).toEqual(["kept_tls_private_key_k_private_key_pem", "kept_tls_private_key_k_public_key_openssh"]);
    expect(r.ignores).toEqual([{ address: "kubernetes_secret_v1.tls", arguments: ["data"] }, { address: "aws_key_pair.deploy", arguments: ["public_key"] }]);
    expect(r.edits.map((e) => [e.file, e.created])).toEqual([[`app/${KEPT_VALUES_FILE}`, true], ["app/main.tf", false]]);
    const main = r.edits.find((e) => e.file === "app/main.tf")!.after;
    expect(main).toContain("# Kept in the cloud by the cold-start guide, its value in no file: tls_private_key.k\n# resource \"tls_private_key\" \"k\" {");
    expect(main).toContain(`"tls.key" = var.kept_tls_private_key_k_private_key_pem`);
    expect(main).toContain("public_key = var.kept_tls_private_key_k_public_key_openssh");
    expect(main).toMatch(/lifecycle \{\n\s+ignore_changes = \[data\]/);
    expect(main).toMatch(/lifecycle \{\n\s+ignore_changes = \[public_key\]/);
    const vars = r.edits[0]!.after;
    expect(vars).toContain('variable "kept_tls_private_key_k_private_key_pem" {');
    expect(vars).toContain("sensitive   = true");
    expect(vars).toContain('default     = ""');
    // The folder is untouched until the edit is written.
    expect(readFileSync(join(root, "app", "main.tf"), "utf8")).toBe(MAIN);
    expect(readdirSync(join(root, "app"))).toEqual(["main.tf"]);
  });
  it("is refused, saying where, for a reading outside a resource's argument or by another generated value", () => {
    const root = tmp();
    writeFileSync(join(root, "main.tf"), `${MAIN}\noutput "pem" {\n  value     = tls_private_key.k.private_key_pem\n  sensitive = true\n}\n`);
    expect(keptValueEdits(root, ".", "tls_private_key.k", gen)).toEqual({ none: "behold keeps tls_private_key.k in the cloud only where a resource's argument reads it. output pem (main.tf:20) reads it another way." });
    writeFileSync(join(root, "main.tf"), `${MAIN}\nresource "tls_self_signed_cert" "c" {\n  private_key_pem = tls_private_key.k.private_key_pem\n}\n`);
    expect(keptValueEdits(root, ".", "tls_private_key.k", gen)).toMatchObject({ none: expect.stringContaining("resource tls_self_signed_cert.c (main.tf:20)") });
  });
});
