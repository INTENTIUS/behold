/**
 * The secret check that opens saved plans: search directory trees for
 * secret strings, with zip archives (terraform saved plans) and gzip files
 * opened as it goes (src/secret-scan.ts).
 *
 *   printf '%s\n' "$SECRET_A" "$SECRET_B" | npx tsx scripts/secret-scan.ts <dir> [<dir>...]
 *
 * The secrets come on stdin, one a line, so no value is on a command line.
 * Prints one line a hit, `<file>[!<member>]: secret #<n>` (n counts from 1
 * in stdin order), and the count of hits on stderr. Exits 0 with no hit, 1
 * with any, 2 on usage.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { findSecrets } from "../src/secret-scan.ts";

const dirs = process.argv.slice(2);
if (!dirs.length || dirs.some((d) => d.startsWith("-"))) {
  process.stderr.write("usage: printf '%s\\n' <secret>... | npx tsx scripts/secret-scan.ts <dir> [<dir>...]\n");
  process.exit(2);
}
const secrets = readFileSync(0, "utf8")
  .split(/\r?\n/)
  .filter((l) => l.length > 0);
if (!secrets.length) {
  process.stderr.write("secret-scan: no secrets on stdin\n");
  process.exit(2);
}
let n = 0;
for (const d of dirs) {
  for (const h of findSecrets(resolve(d), secrets)) {
    n++;
    process.stdout.write(`${h.file}${h.member ? `!${h.member}` : ""}: secret #${h.secret + 1}\n`);
  }
}
process.stderr.write(`secret-scan: ${n} hit${n === 1 ? "" : "s"} in ${dirs.join(", ")}\n`);
process.exit(n ? 1 : 0);
