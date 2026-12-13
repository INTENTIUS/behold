// Puts chant's docker build (build/) where the image builds read it:
// images/Dockerfile.behold and images/Dockerfile.beholdChainguard, each with
// a header naming its source. With --check it writes nothing and exits 1 when
// a committed file is not what the build makes.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

const header = (source) =>
  `# Written by chant from images/src/${source}: edit that and run \`npm run build\`\n` +
  `# in images/. \`npm run check\` there fails when this file is not what the build makes.\n` +
  `# Build arguments and a local build: images/src/stages.ts and \`just image-local\`.\n`;

const files = [
  { out: "Dockerfile.behold", source: "behold.ts" },
  { out: "Dockerfile.beholdChainguard", source: "chainguard.ts" },
];

let stale = 0;
for (const { out, source } of files) {
  const body = header(source) + readFileSync(join(here, "build", out), "utf8");
  const path = join(here, out);
  if (check) {
    let current = "";
    try {
      current = readFileSync(path, "utf8");
    } catch {}
    if (current !== body) {
      console.error(`images/${out} is not what chant builds; run npm run build in images/`);
      stale++;
    }
  } else {
    writeFileSync(path, body);
    console.log(`wrote images/${out}`);
  }
}
if (stale > 0) process.exit(1);
if (check) console.log("Dockerfile.behold and Dockerfile.beholdChainguard match the chant build");
