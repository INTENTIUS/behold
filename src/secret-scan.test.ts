import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { findSecrets, zipOf } from "./secret-scan.ts";

const A = "pw-0000-secret-a";
const B = 'q"uo\\ted-0000';

describe("findSecrets", () => {
  it("finds a secret in plain files, inside a saved plan's members, nested archives and gzip, and as JSON escapes it", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-secret-scan-"));
    mkdirSync(join(d, "units", "app"), { recursive: true });
    writeFileSync(join(d, "clean.txt"), "nothing here");
    writeFileSync(join(d, "log.txt"), `value ${A}\n`);
    writeFileSync(join(d, "units", "app", "plan.tfplan"), zipOf({ tfplan: `vars db_password=${A}`, tfstate: "{}" }));
    writeFileSync(join(d, "outer.zip"), zipOf({ "inner.zip": zipOf({ tfplan: A }) }));
    writeFileSync(join(d, "doc.json.gz"), gzipSync(JSON.stringify({ v: B })));
    const hits = findSecrets(d, [A, B]);
    expect(hits).toEqual([
      { file: join(d, "doc.json.gz"), member: "(gzip)", secret: 1 },
      { file: join(d, "log.txt"), secret: 0 },
      { file: join(d, "outer.zip"), member: "inner.zip!tfplan", secret: 0 },
      { file: join(d, "units", "app", "plan.tfplan"), member: "tfplan", secret: 0 },
    ]);
  });

  it("answers nothing for a clean tree, follows no link, and never puts the value in a hit", () => {
    const d = mkdtempSync(join(tmpdir(), "behold-secret-scan-"));
    const other = mkdtempSync(join(tmpdir(), "behold-secret-scan-other-"));
    writeFileSync(join(other, "s.txt"), A);
    symlinkSync(join(other, "s.txt"), join(d, "link"));
    writeFileSync(join(d, "plan.tfplan"), zipOf({ tfplan: "vars db_password=(sensitive value)" }));
    expect(findSecrets(d, [A])).toEqual([]);
    expect(findSecrets(other, [A, ""])).toEqual([{ file: join(other, "s.txt"), secret: 0 }]);
    expect(JSON.stringify(findSecrets(other, [A]))).not.toContain(A);
  });
});
