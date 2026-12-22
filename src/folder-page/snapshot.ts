/**
 * behold#1319, behold#1345: which files of a picked folder the page reads.
 *
 * A pick lists every file under the folder. The page reads the text of those a
 * graph can be drawn from, into memory, and leaves the rest alone. The rule is
 * by kind of file, not by tool:
 *
 *  - Configuration, by extension: Terraform and OpenTofu (`.tf`, `.tofu`, their
 *    JSON forms, the variable files a plan reads, `.hcl`), YAML, JSON, SQL, and
 *    templates. A manifest, a CloudFormation template, `Pulumi.yaml`,
 *    `stack-export.json`, `cdk.json` and a synthesized `cdk.out`,
 *    `chant.workspace.json` and `dbt_project.yml` are all of these.
 *  - Under a directory that holds a `Chart.yaml` or a kustomization, every text
 *    file: a chart reads any file of its own, and a kustomization can build a
 *    ConfigMap from one. A vendored chart archive (`.tgz`) is kept as bytes.
 *  - TypeScript and JavaScript, when the folder holds a chant project or
 *    declares a workspace: the project's source is what is drawn.
 *  - The files that say what to leave out: `.gitignore`, `.helmignore`.
 *
 * Never read, whatever the folder: a file whose name says it holds credentials
 * or state ({@link holdsSecret}): `.env`, a private key, `terraform.tfstate`.
 * `flyway.conf` and `flyway.toml` can hold a database password, so their names
 * alone are kept, which is all their kind asks for.
 *
 * Directories of installed packages, build output, git's store and Terraform's
 * working directory are not entered. Of `.git`, only `config` is read, and only
 * the address of each remote is kept, with any user and password in it removed.
 *
 * A file over {@link FILE_MAX_BYTES} is kept by its name, and the page says so.
 * A saved Terraform plan is the Policy tab's, read when it is checked.
 */

export type Keep = "read" | "bytes" | "name" | null;

/** What the whole listing says about the folder: which directories take every text file, and whether code is source. */
export interface KeepContext {
  /** Directories, inside the folder, that hold a chart or a kustomization. "" for the folder itself. */
  whole: ReadonlySet<string>;
  /** The folder holds a chant project or a workspace declaration. */
  code: boolean;
}

/** Directories a listing never enters. */
const SKIP = new Set(["node_modules", ".terraform", "dist", ".terragrunt-cache"]);
/** Dot directories that hold configuration: CI workflows, and behold's and chant's own files. */
const DOT_READ = new Set([".github", ".forgejo", ".gitea", ".gitlab", ".circleci"]);

/** Whether the listing goes into the directory `parts` (segments inside the picked folder). */
export function entersDir(parts: readonly string[]): boolean {
  const name = parts[parts.length - 1]!;
  if (SKIP.has(name)) return false;
  // cdk.out holds the templates; asset.* under it holds the code they deploy.
  if (parts.includes("cdk.out") && name.startsWith("asset.")) return false;
  if (name === ".git") return parts.length === 1;
  if (name === ".chant") return true;
  if (parts.includes(".git") || parts.includes(".chant")) return false;
  return !name.startsWith(".") || DOT_READ.has(name);
}

/** Names that hold credentials, a key or state. */
const SECRET = /^(\.env(\..+)?|.*\.env|\.envrc|\.netrc|\.npmrc|\.pypirc|\.dockerconfigjson|credentials(\.(json|csv|ini|toml))?|kubeconfig(\..+)?|.*\.kubeconfig|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|tfstate|tfstate\..+))$/i;

/** Whether a file of this name holds credentials or state by convention: the page never reads one. */
export function holdsSecret(name: string): boolean {
  return SECRET.test(name);
}

const TERRAFORM = [/\.tf$/, /\.tf\.json$/, /\.tofu$/, /\.tofu\.json$/, /^terraform\.tfvars(\.json)?$/, /\.auto\.tfvars(\.json)?$/];
const CONFIG = /\.(ya?ml|json|jsonc|hcl|sql|template|tpl|tmpl)$/i;
const CONFIG_NAMES = new Set(["Kustomization", ".gitignore", ".helmignore", ".dockerignore", ".behold.json", "Dockerfile", "Containerfile"]);
const DOCKERFILE = /^(Dockerfile\..+|.+\.Dockerfile)$/;
const CODE = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx)$/i;
const NAMED = new Set(["flyway.conf", "flyway.toml"]);
/** Records of what a package manager installed: large, and nothing draws them. */
const LOCKS = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "bun.lock", "composer.lock"]);
/** Files that are not text, by extension. */
const BINARY = /\.(png|jpe?g|gif|ico|webp|avif|svgz|pdf|zip|gz|bz2|xz|zst|tar|7z|jar|war|class|exe|dll|so|dylib|a|o|wasm|woff2?|ttf|otf|eot|mp[34]|mov|webm|ogg|wav|bin|dat|db|sqlite3?|parquet|pyc|prov)$/i;
const ARCHIVE = /\.tgz$/i;

const inFolder = (rel: string): string[] => rel.split("/").filter(Boolean).slice(1);

/** What a listing says, from every path in it (`<picked folder>/<path>`). */
export function keepContext(paths: Iterable<string>): KeepContext {
  const whole = new Set<string>();
  let code = false;
  for (const rel of paths) {
    const parts = inFolder(rel);
    const name = parts.pop();
    if (!name) continue;
    if (/^(Chart\.yaml|kustomization\.ya?ml|Kustomization)$/.test(name)) whole.add(parts.join("/"));
    if (/^chant\.(config\.(ts|json)|workspace\.jsonc?)$/.test(name)) code = true;
  }
  return { whole, code };
}

const NOTHING: KeepContext = { whole: new Set(), code: false };

/** What the page does with the file at `rel` (`<picked folder>/<path>`, as `webkitRelativePath` gives it): read its text, read its bytes, keep its name only, or leave it. */
export function keepFile(rel: string, ctx: KeepContext = NOTHING): Keep {
  const parts = inFolder(rel);
  const name = parts[parts.length - 1];
  if (!name) return null;
  const dirs = parts.slice(0, -1);
  for (let i = 1; i <= dirs.length; i++) if (!entersDir(dirs.slice(0, i))) return null;
  if (dirs[0] === ".git") return dirs.length === 1 && name === "config" ? "read" : null;
  if (dirs[dirs.length - 1] === ".chant") return name === "templates.json" ? "read" : null;
  if (holdsSecret(name) || LOCKS.has(name)) return null;
  if (NAMED.has(name)) return "name";
  if (TERRAFORM.some((r) => r.test(name)) || CONFIG.test(name) || CONFIG_NAMES.has(name) || DOCKERFILE.test(name)) return "read";
  if (CODE.test(name)) return ctx.code || wholeOf(dirs, ctx) ? "read" : null;
  if (!wholeOf(dirs, ctx)) return null;
  if (ARCHIVE.test(name)) return "bytes";
  return BINARY.test(name) ? null : "read";
}

function wholeOf(dirs: readonly string[], { whole }: KeepContext): boolean {
  if (!whole.size) return false;
  for (let i = dirs.length; i >= 0; i--) if (whole.has(dirs.slice(0, i).join("/"))) return true;
  return false;
}

/** `.git/config` as the page holds it: each remote's address, with no user or password in it, and nothing else. */
export function remotesOnly(text: string): string {
  const out: string[] = [];
  let remote = false;
  for (const line of text.split(/\r?\n/)) {
    const section = /^\s*\[/.test(line);
    if (section) remote = /^\s*\[remote\s+"[^"]*"\]\s*$/.test(line);
    if (remote && (section || /^\s*url\s*=/.test(line))) out.push(line.replace(/:\/\/[^/@\s]*@/, "://"));
  }
  return `${out.join("\n")}\n`;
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
/** The largest one file read; a larger one is kept by name and the page says so. A CDK or CloudFormation template is at most 1 MB, and a Pulumi export of a large stack a few. */
export const FILE_MAX_BYTES = 16 * 1024 * 1024;
