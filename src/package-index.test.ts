// behold#1270: the published package runs `behold index` under plain node.
// Packs the built package, unpacks the tarball beside this checkout's installed
// dependencies and runs `node dist/cli.js index --help` there. Needs dist/ built
// (`npm run build`); without it the case is skipped.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("the packed tarball", () => {
  it.skipIf(!existsSync(join(repo, "dist", "cli.js")))("runs `node dist/cli.js index --help` under plain node", () => {
    const work = mkdtempSync(join(tmpdir(), "behold-pack-"));
    execFileSync("npm", ["pack", "--ignore-scripts", "--pack-destination", work], { cwd: repo, stdio: "pipe" });
    const tarball = execFileSync("ls", [work], { encoding: "utf8" }).split("\n").find((f) => f.endsWith(".tgz"))!;
    execFileSync("tar", ["-xzf", join(work, tarball), "-C", work]);
    const pkg = join(work, "package");
    symlinkSync(join(repo, "node_modules"), join(pkg, "node_modules"), "dir");
    const out = execFileSync("node", ["dist/cli.js", "index", "--help"], { cwd: pkg, encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });
    expect(out).toContain("behold index");
    expect(out).not.toMatch(/run behold under tsx/);
  }, 120_000);
});
