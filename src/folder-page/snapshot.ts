/**
 * behold#1319: which files of a picked folder the page reads.
 *
 * A `webkitdirectory` pick lists every file under the folder, `node_modules`
 * included. The page keeps only what serve's reader reads for a Terraform
 * folder, and reads only those, with `File.text()`, into memory:
 *
 *  - the configuration: `.tf`, `.tf.json`, `.tofu`, `.tofu.json`;
 *  - the variable files a plan reads, which decide how many instances a
 *    `count` or `for_each` draws: `terraform.tfvars`, `terraform.tfvars.json`,
 *    `*.auto.tfvars`, `*.auto.tfvars.json`;
 *  - `chant.workspace.json` at the top, which declares a Terraform estate's
 *    members.
 *
 * A few names are kept with no text read, because their presence alone says
 * what the folder is: `chant.config.ts` and `chant.config.json` (a chant
 * project), `terragrunt.hcl` (a Terragrunt unit) and `estate.chdf.hcl` (a
 * choudoufu estate).
 *
 * A path under a directory serve's walk skips (src/terraform-roots.ts
 * `SKIP_DIRS`, and every dot directory) is not kept.
 */
import { skipsDir } from "../terraform-roots.ts";

const READ = [/\.tf$/, /\.tf\.json$/, /\.tofu$/, /\.tofu\.json$/, /^terraform\.tfvars(\.json)?$/, /\.auto\.tfvars(\.json)?$/];
const NAMED = new Set(["terragrunt.hcl", "estate.chdf.hcl"]);
const TOP_READ = new Set(["chant.workspace.json"]);
const TOP_NAMED = new Set(["chant.config.ts", "chant.config.json"]);

/** What the page does with a file at `rel` (`<picked folder>/<path>`, as `webkitRelativePath` gives it): read its text, keep its name only, or leave it. */
export function keepFile(rel: string): "read" | "name" | null {
  const parts = rel.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const dirs = parts.slice(1, -1);
  if (dirs.some(skipsDir)) return null;
  const name = parts[parts.length - 1]!;
  if (dirs.length === 0) {
    if (TOP_READ.has(name)) return "read";
    if (TOP_NAMED.has(name)) return "name";
  }
  if (READ.some((r) => r.test(name))) return "read";
  if (NAMED.has(name)) return "name";
  return null;
}

/** The picked folder's name: the first segment every `webkitRelativePath` shares. */
export function folderNameOf(paths: readonly string[]): string | undefined {
  const first = paths.find((p) => p.includes("/"));
  return first ? first.slice(0, first.indexOf("/")) : undefined;
}

/** The most files a pick keeps; past it the page says so rather than reading a home directory into memory. */
export const SNAPSHOT_MAX_FILES = 5000;
/** The most bytes it reads. */
export const SNAPSHOT_MAX_BYTES = 64 * 1024 * 1024;
