// behold#1272: a repository served whole reads each root with an estate file or a `live` block as its own
// choudoufu member, and the roots without one stay in the terraform member.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { estateMembers } from "./estate.ts";
import { applyMemberPasses, expandEstateRoots, memberKindOf, memberPassNote } from "./member-kind.ts";
import { detectProjectShape } from "./project.ts";
import { ROOT_SCAN_DEPTH, discoverTerraformRoots, estateRootsIn, estateRootsNote, terraformSpec } from "./terraform-member.ts";

const made: string[] = [];
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const ROOT = `terraform {\n  required_providers {\n    aws = { source = "hashicorp/aws" }\n  }\n}\nprovider "aws" {\n  region = "us-east-1"\n}\nresource "aws_s3_bucket" "b" {\n  bucket = "x"\n}\n`;

/** A repository of `files`, parents created. */
export function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "behold-estate-roots-"));
  made.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

/** Three roots, two of them with an estate file. */
export const threeRoots = (): string =>
  repo({
    "roots/a/main.tf": ROOT,
    "roots/a/estate.chdf.hcl": `estate = "a"\n`,
    "roots/b/main.tf": ROOT,
    "roots/b/estate.chdf.hcl": `estate = "b"\n`,
    "roots/c/main.tf": ROOT,
  });

const EMPTY_IR = { version: 1, nodes: [], edges: [], groups: {} } as never;

describe("a repository served whole (behold#1272)", () => {
  it("is one terraform member and one choudoufu member per estate root", () => {
    const dir = threeRoots();
    expect(memberKindOf(dir)).toBe("terraform");
    expect(estateRootsIn(dir)).toEqual(["roots/a", "roots/b"]);
    const served = expandEstateRoots([dir]);
    expect(served).toEqual([dir, join(dir, "roots/a"), join(dir, "roots/b")]);
    expect(estateMembers(served).map((m) => m.kind)).toEqual(["terraform", "choudoufu", "choudoufu"]);
  });

  it("leaves the estate roots out of the terraform member's roots", () => {
    const dir = threeRoots();
    expect(discoverTerraformRoots(dir).roots.map((r) => r.dir)).toEqual(["roots/a", "roots/b", "roots/c"]);
    expect(discoverTerraformRoots(dir, { withoutEstateRoots: true }).roots.map((r) => r.dir)).toEqual(["roots/c"]);
  });

  it("counts the roots read through the engine and the roots read from files alone in the status note", () => {
    const dir = threeRoots();
    const run = applyMemberPasses(EMPTY_IR, { detail: 2 });
    const note = memberPassNote(run, [dir]);
    expect(note.note).toContain(estateRootsNote(2, 1));
    expect(note.note).toContain("2 roots read through the engine, 1 from files alone");
  });

  it("a `live` block is an estate root too, and a repository with none is not expanded", () => {
    const withLive = repo({ "x/main.tf": `${ROOT}live {\n  estate = "x"\n}\n`, "y/main.tf": ROOT });
    expect(estateRootsIn(withLive)).toEqual(["x"]);
    const plain = repo({ "x/main.tf": ROOT, "y/main.tf": ROOT });
    expect(expandEstateRoots([plain])).toEqual([plain]);
  });

  it("a root named on the command line as well is not added twice", () => {
    const dir = threeRoots();
    expect(expandEstateRoots([dir, join(dir, "roots/a")])).toEqual([dir, join(dir, "roots/a"), join(dir, "roots/b")]);
  });

  it("doctor's shape lists the estate roots as choudoufu members", () => {
    const dir = threeRoots();
    const shape = detectProjectShape(dir);
    expect(shape.members).toEqual([{ dir: ".", kind: "terraform" }, { dir: "roots/a", kind: "choudoufu" }, { dir: "roots/b", kind: "choudoufu" }]);
    expect(shape.estateRoots).toEqual(["roots/a", "roots/b"]);
  });

  it("the terraform spec still claims the repository", () => {
    expect(terraformSpec.probe(threeRoots())).toBe(true);
  });
});

describe("the root scan's depth limit (behold#1272)", () => {
  const deep = (): string => repo({ "envs/prod/main.tf": ROOT, [`${Array(ROOT_SCAN_DEPTH + 1).fill("d").join("/")}/main.tf`]: ROOT });

  it("names a directory it did not enter, and the limit", () => {
    const scan = discoverTerraformRoots(deep());
    expect(scan.roots.map((r) => r.dir)).toEqual(["envs/prod"]);
    expect(scan.skipped).toEqual([{ dir: "d/d/d/d", why: `not entered: more than ${ROOT_SCAN_DEPTH} levels below the served directory; serve it by name to read it` }]);
  });

  it("finds a root at the limit itself", () => {
    const dir = repo({ [`${Array(ROOT_SCAN_DEPTH).fill("d").join("/")}/main.tf`]: ROOT });
    expect(discoverTerraformRoots(dir).roots.map((r) => r.dir)).toEqual(["d/d/d"]);
  });
});
