/**
 * behold#1026: `behold index <substrate>`, tier 1 of behold#1025. It fills an
 * index from a cloud with no project, and keeps it in the index store.
 *
 * The command is chant's. On the ruling that behold is a control plane and
 * every model lives in chant
 * (https://github.com/INTENTIUS/behold/issues/1024#issuecomment-6433236820),
 * the lister (behold#1029) and the pipeline moved to chant as chant#4532:
 * `runCloudIndex` in `@intentius/chant/lifecycle/cloud-index` lists the
 * scope, types it, derives its edges and writes one stamped version. behold
 * calls it with three things of its own:
 *
 *  - the command name, so messages and the verdict line say `behold index`;
 *  - the default store (behold#1025 Q4): with no chant project and no
 *    `--store`, a `local` store in behold's per-user data directory,
 *    `$XDG_DATA_HOME/behold`, else `~/.local/share/behold`, so versions land
 *    under `.../behold/index/`, the directory src/graph-db/sources.ts's
 *    `userIndexDir` loads (behold#1027). `BEHOLD_INDEX_DIR`, when set, names
 *    that `index/` directory for both;
 *  - behold's token variables: `BEHOLD_AZURE_TOKEN` and `BEHOLD_GCP_TOKEN`
 *    are handed to chant as `CHANT_AZURE_TOKEN` and `CHANT_GCP_TOKEN` when
 *    those are unset.
 *
 * Every flag, the read-only rule (action flags refused before anything is
 * read, no server, no publish, nothing enabled on GCP) and the credential
 * rule (with an endpoint, static credentials only, never an SDK chain) are
 * chant's, in packages/core/src/lifecycle/cloud-index.ts and
 * packages/core/src/cloud-lister/.
 *
 * behold#1270 adds two defaults of its own. For `behold index aws` run in (or
 * with `--dir` naming) a directory of Terraform roots, `--types` defaults to
 * the listed types the declared `aws_*` resources map to and `--regions` to the
 * literal regions of the provider blocks (src/index-defaults.ts). A flag wins.
 * `@aws-sdk/credential-providers`, the provider chain behind a profile or SSO
 * login, is a dependency of behold, so a real account needs nothing installed
 * beside it. chant's `lifecycle/cloud-index` is plain JavaScript in its
 * `dist/`, so the bundled CLI loads it under plain node; the packaging test
 * (src/package-index.test.ts) runs `node dist/cli.js index --help` from the
 * packed tarball.
 *
 * chant ships `runCloudIndex` (src/chant-release.ts, behold#1005),
 * and it is still found at run time under a specifier the type checker and
 * the bundler leave alone. A static import would pull chant's CLI plugin
 * loader, and through it the TypeScript compiler, into dist/cli.js (the
 * bundle went from 3 MB to 13 MB when tried for behold#1005). When the chant
 * beside behold lacks it, or cannot be loaded (the bundled CLI under plain
 * node does not load chant's TypeScript source from node_modules), `behold
 * index` says which chant it needs and exits 2 before anything is listed.
 * There is no behold copy to fall back to.
 *
 * The maintainer's emulator run (behold#1026 done-when 1; never run by an
 * agent), against the pinned floci on 4566 with a scratch data dir:
 *
 *     env -u AWS_PROFILE -u AWS_SESSION_TOKEN \
 *       AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test \
 *       XDG_DATA_HOME=$(mktemp -d) \
 *       npx tsx src/cli.ts index aws --endpoint http://localhost:4566 \
 *         --account 000000000000 --regions us-east-1 \
 *         --types AWS::S3::Bucket,AWS::IAM::Role,AWS::SQS::Queue
 *
 * Its last line is the verdict, `behold index: wrote <version> ...`; run it
 * twice and both versions are listed under
 * `$XDG_DATA_HOME/behold/index/cloud/aws/000000000000/<digest>/`.
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { parseYAML } from "@intentius/chant/yaml";
import { runExecPlugin, type ExecRunner, type ExecUser } from "./kube-exec.ts";
import { describeEksCluster, toolPresent } from "./eks-token.ts";
import { CHANT_RELEASE } from "./chant-release.ts";
import { userIndexDir } from "./graph-db/sources.ts";
import { applyDeclaredDefaults } from "./index-defaults.ts";

/** Where chant#4532 exports the command. */
export const CHANT_CLOUD_INDEX = "@intentius/chant/lifecycle/cloud-index";

/** chant#4532 `runCloudIndex(argv, options)`, held loosely: behold passes only the options below. */
export type RunCloudIndex = (argv: readonly string[], options: Record<string, unknown>) => Promise<number>;

export type Env = Readonly<Record<string, string | undefined>>;

/** chant's `runCloudIndex`, or undefined when the chant beside behold has none. */
export async function chantCloudIndex(): Promise<RunCloudIndex | undefined> {
  const name: string = CHANT_CLOUD_INDEX;
  try {
    const mod = (await import(/* @vite-ignore */ name)) as Record<string, unknown>;
    return typeof mod.runCloudIndex === "function" ? (mod.runCloudIndex as RunCloudIndex) : undefined;
  } catch {
    return undefined;
  }
}

/** What `behold index` says when chant has no `runCloudIndex`. */
export function needsChantMessage(): string {
  return (
    `behold index needs chant ${CHANT_RELEASE.version} or newer (the release with chant#4532's runCloudIndex, ${CHANT_CLOUD_INDEX}), ` +
    `and the chant beside behold lacks it or could not be loaded. Install chant ${CHANT_RELEASE.version} or newer beside behold and run behold under tsx (\`npx tsx src/cli.ts index ...\`). Nothing was listed and nothing was written.\n`
  );
}

export class IndexUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IndexUsageError";
  }
}

/** behold#1025 Q4: the per-user store's root. Its `index/` is what src/graph-db/sources.ts `userIndexDir` loads. */
export function defaultIndexStoreDir(env: Env = process.env, home: string = homedir()): string {
  const indexDir = userIndexDir(env as NodeJS.ProcessEnv, home);
  if (basename(indexDir) !== "index") {
    throw new IndexUsageError(`BEHOLD_INDEX_DIR (${indexDir}) must end in /index: chant's local store keeps index versions under <store>/index`);
  }
  return dirname(indexDir);
}

/** The setting under which `behold index kubernetes` runs a kubeconfig user's exec plugin: cold-start sets it for its listings. */
export const KUBE_EXEC_ENV = "BEHOLD_KUBE_EXEC";

type Rec = Record<string, unknown>;
const namedIn = (list: unknown, name: string, field: string): Rec | undefined => {
  for (const e of Array.isArray(list) ? list : []) if (e && (e as Rec).name === name) return ((e as Rec)[field] ?? {}) as Rec;
  return undefined;
};

/**
 * A kubeconfig whose context's user signs in through an exec plugin, with
 * that user's credential in place of the command: the plugin runs once, as
 * kubectl runs it, and what it prints stays in this process. Undefined when
 * the user names no plugin. Nothing is written: chant reads the text from
 * memory through its readFile option. A fresh credential each listing, so an
 * EKS token's 15 minutes never run out between listings.
 */
export async function execKubeconfig(text: string, context: string | undefined, baseDir: string, env: Env, run?: ExecRunner): Promise<string | undefined> {
  const doc = (parseYAML(text) ?? {}) as Rec;
  const name = context || (typeof doc["current-context"] === "string" ? (doc["current-context"] as string) : "");
  const ctx = namedIn(doc.contexts, name, "context");
  if (!ctx) return undefined;
  const userName = String(ctx.user ?? "");
  const user = namedIn(doc.users, userName, "user");
  if (!user || !user.exec) return undefined;
  const cluster = namedIn(doc.clusters, String(ctx.cluster ?? ""), "cluster") ?? {};
  const cred = await runExecPlugin(user.exec as ExecUser, { server: String(cluster.server ?? ""), ...(typeof cluster["certificate-authority-data"] === "string" ? { caData: cluster["certificate-authority-data"] as string } : {}) }, { baseDir, env, ...(run ? { run } : {}) });
  const signed: Rec = cred.token ? { token: cred.token } : { "client-certificate-data": Buffer.from(cred.clientCertificateData!).toString("base64"), "client-key-data": Buffer.from(cred.clientKeyData!).toString("base64") };
  const users = (Array.isArray(doc.users) ? doc.users : []).map((u) => (u && (u as Rec).name === userName ? { name: userName, user: signed } : u));
  return JSON.stringify({ ...doc, users });
}

/**
 * An EKS cluster's kubeconfig, built in memory from a read-only
 * `aws eks describe-cluster` (its address and CA) and an exec user that runs
 * `aws eks get-token`, as the code's kubernetes provider does. Never written.
 * With no AWS tool on PATH (the behold image), the address comes from the
 * EKS DescribeCluster call and the token from src/eks-token.ts, both with the
 * AWS SDK's credential chain.
 */
export async function eksKubeconfigText(region: string, name: string, env: Env, run?: ExecRunner, describe: typeof describeEksCluster = describeEksCluster): Promise<string> {
  let server: string | undefined;
  let caData: string | undefined;
  if (run || toolPresent("aws", env)) {
    const { stdout } = await (run ?? describeRunner)("aws", ["eks", "describe-cluster", "--name", name, "--region", region, "--output", "json"], envOf(env), 30_000);
    let c: { cluster?: { endpoint?: string; certificateAuthority?: { data?: string } } };
    try {
      c = JSON.parse(stdout);
    } catch {
      throw new Error(`aws eks describe-cluster printed no JSON for ${name}`);
    }
    server = c.cluster?.endpoint;
    caData = c.cluster?.certificateAuthority?.data;
  } else {
    ({ endpoint: server, caData } = await describe(region, name, env));
  }
  if (!server) throw new Error(`aws eks describe-cluster gave no address for ${name} in ${region}`);
  return JSON.stringify({
    apiVersion: "v1",
    kind: "Config",
    "current-context": name,
    clusters: [{ name, cluster: { server, ...(caData ? { "certificate-authority-data": caData } : {}) } }],
    contexts: [{ name, context: { cluster: name, user: name } }],
    users: [{ name, user: { exec: { apiVersion: "client.authentication.k8s.io/v1beta1", command: "aws", args: ["eks", "get-token", "--cluster-name", name, "--region", region] } } }],
  });
}

const envOf = (env: Env): Record<string, string> => Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined));
const describeRunner: ExecRunner = (command, args, env, timeoutMs) =>
  new Promise((ok, fail) => {
    execFile(command, args, { env, timeout: timeoutMs, maxBuffer: 4 << 20, encoding: "utf8" }, (e, stdout, stderr) => (e ? fail(new Error(`${command} ${args.slice(0, 2).join(" ")} failed: ${String(stderr || e.message).trim().slice(0, 300)}`)) : ok({ stdout })));
  });

/** The environment chant reads, with behold's token variables under chant's names. */
export function chantEnv(env: Env): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...env };
  if (!out.CHANT_AZURE_TOKEN && env.BEHOLD_AZURE_TOKEN) out.CHANT_AZURE_TOKEN = env.BEHOLD_AZURE_TOKEN;
  if (!out.CHANT_GCP_TOKEN && env.BEHOLD_GCP_TOKEN) out.CHANT_GCP_TOKEN = env.BEHOLD_GCP_TOKEN;
  return out;
}

const DEFAULT_STORE_TEXT = "a local store in behold's per-user data directory ($XDG_DATA_HOME/behold, else ~/.local/share/behold)";

export interface IndexDeps {
  cwd?: string;
  env?: Env;
  home?: string;
  stdout?: (s: string) => void;
  stderr?: (s: string) => void;
  /** chant's command; tests pass a fake. */
  chant?: () => Promise<RunCloudIndex | undefined>;
  /** behold's version, for the stamp's `source.version`. */
  version?: string;
  /** Runs a kubeconfig's exec plugin; tests stand in. */
  execRun?: ExecRunner;
  /** Passed through to chant's `runCloudIndex` (a test's fake lister, store or lexicons). */
  passThrough?: Record<string, unknown>;
}

/** `behold index <substrate> …`. Returns chant's exit code, or 2 when chant has no `runCloudIndex`. */
export async function runIndex(argv: readonly string[], deps: IndexDeps = {}): Promise<number> {
  const cwd = deps.cwd ?? process.cwd();
  const env = deps.env ?? process.env;
  const home = deps.home ?? homedir();
  const out = deps.stdout ?? ((s: string) => void process.stdout.write(s));
  const err = deps.stderr ?? ((s: string) => void process.stderr.write(s));

  const run = await (deps.chant ?? chantCloudIndex)();
  if (!run) {
    if (argv.includes("-h") || argv.includes("--help")) {
      out(`behold index <aws|azure|gcp|kubernetes|cloudflare> [scope] [target] [--store <spec>] [--dir <terraform dir>] [--json]\n\n  Runs chant's \`chant index\` (chant#4532) and writes to behold's per-user store.\n  For aws, --types and --regions default to what the Terraform under --dir (default: the current directory) declares.\n\n`);
    }
    err(needsChantMessage());
    return 2;
  }

  // The default store is only read when no --store is given, so a bad
  // BEHOLD_INDEX_DIR does not stop a run that names its own store.
  const namesStore = argv.some((a) => a === "--store" || a.startsWith("--store="));
  let dir: string | undefined;
  if (!namesStore) {
    try {
      dir = defaultIndexStoreDir(env, home);
    } catch (e) {
      if (e instanceof IndexUsageError) {
        err(`behold index: ${e.message}. Nothing was listed and nothing was written.\n`);
        return 2;
      }
      throw e;
    }
  }

  // behold#1270: the repository's declared types and regions, unless a flag names them.
  let args: readonly string[] = argv;
  let declaredUnlisted: { type: string; reason: string }[] | undefined;
  if (!argv.includes("-h") && !argv.includes("--help")) {
    const applied = applyDeclaredDefaults(argv, cwd);
    args = applied.argv;
    declaredUnlisted = applied.declaredUnlisted;
    for (const n of applied.notes) err(`${n}\n`);
  } else {
    args = argv.filter((a) => a !== "--dir");
  }

  // A kubeconfig user with an exec plugin: run it here, and hand chant the signed copy from memory.
  let readFile: ((p: string) => string) | undefined;
  if (args[0] === "kubernetes" && env[KUBE_EXEC_ENV] === "1") {
    const flag = (n: string) => {
      const i = args.indexOf(n);
      return i >= 0 ? args[i + 1] : args.find((a) => a.startsWith(`${n}=`))?.slice(n.length + 1);
    };
    const kc = flag("--kubeconfig");
    const path = kc ? resolve(cwd, kc) : env.KUBECONFIG ? env.KUBECONFIG.split(delimiter).filter(Boolean)[0]! : join(home, ".kube", "config");
    const eks = kc ? /^eks:\/\/([^/]+)\/(.+)$/.exec(kc) : null;
    try {
      const text = eks ? await eksKubeconfigText(eks[1]!, eks[2]!, env, deps.execRun) : readFileSync(path, "utf8");
      const signed = await execKubeconfig(text, flag("--context"), dirname(path), env, deps.execRun);
      if (signed) readFile = (p: string) => (resolve(p) === path ? signed : readFileSync(p, "utf8"));
    } catch (e) {
      err(`behold index: the kubeconfig's sign-in command gave no credential: ${(e as Error).message}. Nothing was listed.\n`);
      return 1;
    }
  }

  return run(args, {
    ...(deps.passThrough ?? {}),
    ...(readFile ? { readFile } : {}),
    command: "behold index",
    defaultStoreDir: () => dir ?? defaultIndexStoreDir(env, home),
    defaultStoreText: DEFAULT_STORE_TEXT,
    cwd,
    // chant releases without this option ignore it; those without it read the types as not observed.
    ...(declaredUnlisted?.length ? { declaredUnlisted } : {}),
    env: chantEnv(env),
    home,
    stdout: out,
    stderr: err,
    ...(deps.version ? { version: deps.version } : {}),
  });
}
