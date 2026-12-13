/**
 * behold#1276: an EKS sign-in made with the AWS SDK's credential chain, for
 * a machine without the AWS command line tool (the behold image carries
 * none).
 *
 * An EKS token is a presigned STS GetCallerIdentity URL whose signature
 * covers the header `x-k8s-aws-id: <cluster>`, base64url-encoded without
 * padding and prefixed `k8s-aws-v1.`. `aws eks get-token` and
 * `aws-iam-authenticator token` print the same thing. behold makes it from
 * whatever credentials the chain finds: AWS_* variables, a mounted ~/.aws
 * (profiles, SSO), or a web identity token file. A role the exec block names
 * is assumed through STS first. The token lives in memory and on the stdout
 * of the one process that asked; it is never cached or logged.
 *
 * Three callers:
 *  - src/kube-exec.ts runs this in place of `aws eks get-token` when no AWS
 *    tool is on PATH, for behold's own Kubernetes reads and the listings
 *    behold hands chant.
 *  - `behold eks-token <aws|aws-iam-authenticator> <args>` prints the
 *    ExecCredential those tools print. In the image, images/aws-standin.sh is
 *    on PATH as `aws` and `aws-iam-authenticator` and runs it, so terraform's
 *    kubernetes provider and the engine, which run the exec block themselves,
 *    sign in the same way. Its directory is named in BEHOLD_AWS_STANDIN, and
 *    behold's own look-ups for an AWS tool pass over it.
 *  - src/behold-index.ts reads an EKS cluster's address with
 *    {@link describeEksCluster} when no AWS tool is on PATH.
 *
 * A token is good for 15 minutes. Each sign-in makes a new one: kubectl's
 * client (terraform's provider, the engine) asks again once the
 * `expirationTimestamp` printed here has passed, and behold asks once per
 * listing, so a long run never holds an old one.
 */
import { accessSync, constants, statSync } from "node:fs";
import { basename, delimiter, isAbsolute, join, resolve } from "node:path";
import { presignUrl, signHeaders, type SigningCredentials } from "./sigv4.ts";
import { proxyFetch } from "./proxy-fetch.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** The variable naming the image's stand-in directory, which behold's own look-ups for an AWS tool pass over. */
export const STANDIN_ENV = "BEHOLD_AWS_STANDIN";

/** A sign-in an exec block asks for. */
export interface EksTokenRequest {
  tool: "aws" | "aws-iam-authenticator";
  /** The cluster name (or, for an EKS cluster on Outposts, its id): the token's x-k8s-aws-id. */
  cluster: string;
  region?: string;
  profile?: string;
  roleArn?: string;
  sessionName?: string;
}

/** aws's global options that take no value. Any other option takes one. */
const AWS_FLAGS = new Set(["--debug", "--no-verify-ssl", "--no-paginate", "--no-sign-request", "--no-cli-pager", "--no-cli-auto-prompt", "--cli-auto-prompt"]);
const AUTH_FLAGS = new Set(["--forward-session-name"]);

/**
 * The sign-in an exec block's command and args ask for: `aws [opts] eks
 * get-token --cluster-name <n> [--role-arn <r>] [--region <r>] [--profile <p>]`
 * or `aws-iam-authenticator token -i <n> [-r <role>] [--region <r>]`.
 * Undefined for any other command.
 */
export function parseEksTokenExec(command: string, args: readonly string[]): EksTokenRequest | undefined {
  const tool = basename(command).replace(/\.exe$/i, "");
  if (tool !== "aws" && tool !== "aws-iam-authenticator") return undefined;
  const flags = tool === "aws" ? AWS_FLAGS : AUTH_FLAGS;
  const opts = new Map<string, string>();
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith("-") || a === "-") {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    if (eq > 0) opts.set(a.slice(0, eq), a.slice(eq + 1));
    else if (flags.has(a)) opts.set(a, "");
    else {
      const v = args[i + 1];
      if (v === undefined) return undefined;
      opts.set(a, v);
      i++;
    }
  }
  const pick = (...names: string[]) => names.map((n) => opts.get(n)).find((v) => v !== undefined && v !== "");
  const region = pick("--region");
  if (tool === "aws") {
    if (positional.join(" ") !== "eks get-token") return undefined;
    const cluster = pick("--cluster-id", "--cluster-name");
    if (!cluster) return undefined;
    const profile = pick("--profile");
    const roleArn = pick("--role-arn");
    return { tool, cluster, ...(region ? { region } : {}), ...(profile ? { profile } : {}), ...(roleArn ? { roleArn } : {}) };
  }
  if (positional.join(" ") !== "token") return undefined;
  const cluster = pick("-i", "--cluster-id");
  if (!cluster) return undefined;
  const roleArn = pick("-r", "--role");
  const sessionName = pick("-s", "--session-name");
  return { tool, cluster, ...(region ? { region } : {}), ...(roleArn ? { roleArn } : {}), ...(sessionName ? { sessionName } : {}) };
}

/** An AWS service's host in a region: amazonaws.com, or amazonaws.com.cn in the China regions. */
const awsHost = (service: string, region: string) => `${service}.${region}.amazonaws.com${region.startsWith("cn-") ? ".cn" : ""}`;

/** How long the presigned URL itself is valid, as the AWS tool signs it. EKS takes the token for 15 minutes from its date. */
const PRESIGN_SECONDS = 60;
/** The AWS tool's expiry: a minute inside the 15, so a client asks again in time. */
const TOKEN_MINUTES = 14;

/** The token for `cluster`, signed with `credentials` at `now`, and when a client should ask for the next one. */
export function eksToken(cluster: string, region: string | undefined, credentials: SigningCredentials, now: Date): { token: string; expirationTimestamp: string } {
  const url = presignUrl(
    {
      method: "GET",
      host: region ? awsHost("sts", region) : "sts.amazonaws.com",
      path: "/",
      query: { Action: "GetCallerIdentity", Version: "2011-06-15" },
      headers: { "x-k8s-aws-id": cluster },
      region: region ?? "us-east-1",
      service: "sts",
      credentials,
      now,
    },
    PRESIGN_SECONDS,
  );
  const expires = new Date(now.getTime() + TOKEN_MINUTES * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return { token: `k8s-aws-v1.${Buffer.from(url, "utf8").toString("base64url")}`, expirationTimestamp: expires };
}

/** Where a sign-in's credentials come from; tests pass fixed ones. */
export type CredentialSource = (req: Pick<EksTokenRequest, "region" | "profile" | "roleArn" | "sessionName">, env: Env) => Promise<SigningCredentials>;

type Provider = () => Promise<SigningCredentials>;

/**
 * The AWS SDK's chain, as the AWS tool reads it: a profile the exec block
 * names, else AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, else AWS_PROFILE
 * or the default profile in ~/.aws (or AWS_CONFIG_FILE and
 * AWS_SHARED_CREDENTIALS_FILE), SSO, a web identity token file, and the
 * container and instance roles. A role to assume is assumed with those.
 */
export const sdkCredentials: CredentialSource = async (req, env) => {
  const name: string = "@aws-sdk/credential-providers";
  const sdk = (await import(/* @vite-ignore */ name)) as {
    fromNodeProviderChain: (init: Record<string, unknown>) => Provider;
    fromTemporaryCredentials: (init: Record<string, unknown>) => Provider;
  };
  let base: SigningCredentials | Provider;
  if (!req.profile && env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    base = { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, ...(env.AWS_SESSION_TOKEN ? { sessionToken: env.AWS_SESSION_TOKEN } : {}) };
  } else {
    const profile = req.profile ?? env.AWS_PROFILE;
    base = sdk.fromNodeProviderChain({
      ...(profile ? { profile } : {}),
      ...(env.AWS_SHARED_CREDENTIALS_FILE ? { filepath: env.AWS_SHARED_CREDENTIALS_FILE } : {}),
      ...(env.AWS_CONFIG_FILE ? { configFilepath: env.AWS_CONFIG_FILE } : {}),
      ...(env.AWS_WEB_IDENTITY_TOKEN_FILE ? { webIdentityTokenFile: env.AWS_WEB_IDENTITY_TOKEN_FILE } : {}),
      ...(env.AWS_ROLE_ARN ? { roleArn: env.AWS_ROLE_ARN } : {}),
      ...(env.AWS_ROLE_SESSION_NAME ? { roleSessionName: env.AWS_ROLE_SESSION_NAME } : {}),
    });
  }
  if (!req.roleArn) return typeof base === "function" ? base() : base;
  const assumed = sdk.fromTemporaryCredentials({
    params: { RoleArn: req.roleArn, RoleSessionName: req.sessionName ?? `behold-${Date.now()}` },
    masterCredentials: base,
    clientConfig: { region: req.region ?? env.AWS_REGION ?? env.AWS_DEFAULT_REGION ?? "us-east-1" },
  });
  return assumed();
};

/** The region a sign-in signs for: the exec block's, else AWS_REGION, else AWS_DEFAULT_REGION, else the global STS endpoint. */
export const tokenRegion = (req: Pick<EksTokenRequest, "region">, env: Env): string | undefined => req.region ?? (env.AWS_REGION || env.AWS_DEFAULT_REGION || undefined);

/** A token for the sign-in an exec block asks for, made here. */
export async function sdkEksToken(req: EksTokenRequest, env: Env, deps: { credentials?: CredentialSource; now?: () => Date } = {}): Promise<{ token: string; expirationTimestamp: string }> {
  const creds = await (deps.credentials ?? sdkCredentials)(req, env);
  if (!creds?.accessKeyId || !creds.secretAccessKey) throw new Error("the AWS credential chain found no credentials");
  return eksToken(req.cluster, tokenRegion(req, env), creds, (deps.now ?? (() => new Date()))());
}

function executable(p: string): boolean {
  try {
    accessSync(p, constants.X_OK);
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** The directories of PATH, without the image's stand-in directory. */
export const pathDirs = (env: Env): string[] => (env.PATH ?? "").split(delimiter).filter((d) => d && d !== env[STANDIN_ENV]);

/** Whether the program an exec block names is there to run: a path that exists, or a name on PATH outside the stand-in directory. */
export function toolPresent(command: string, env: Env, baseDir?: string): boolean {
  if (command.includes("/")) return executable(isAbsolute(command) ? command : resolve(baseDir ?? ".", command));
  return pathDirs(env).some((d) => executable(join(d, command)));
}

/** An EKS cluster's address and CA, read with the EKS DescribeCluster call. A read. */
export async function describeEksCluster(
  region: string,
  name: string,
  env: Env,
  deps: { credentials?: CredentialSource; now?: () => Date; fetch?: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }> } = {},
): Promise<{ endpoint: string; caData?: string }> {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(name) || !/^[a-z0-9-]+$/.test(region)) throw new Error(`${name} in ${region} is not an EKS cluster name and region`);
  const credentials = await (deps.credentials ?? sdkCredentials)({}, env);
  const host = awsHost("eks", region);
  const path = `/clusters/${name}`;
  const { host: _host, ...headers } = signHeaders({ method: "GET", host, path, region, service: "eks", credentials, now: (deps.now ?? (() => new Date()))() });
  const get = deps.fetch ?? ((url, init) => proxyFetch(url, init));
  const r = await get(`https://${host}${path}`, { headers, signal: AbortSignal.timeout(30_000) });
  const body = await r.text();
  if (!r.ok) {
    let why = "";
    try {
      why = String((JSON.parse(body) as { message?: string }).message ?? "");
    } catch {
      // not JSON
    }
    throw new Error(`EKS DescribeCluster for ${name} in ${region} answered ${r.status}${why ? `: ${why.slice(0, 200)}` : ""}`);
  }
  const doc = JSON.parse(body) as { cluster?: { endpoint?: string; certificateAuthority?: { data?: string } } };
  if (!doc.cluster?.endpoint) throw new Error(`EKS DescribeCluster gave no address for ${name} in ${region}`);
  return { endpoint: doc.cluster.endpoint, ...(doc.cluster.certificateAuthority?.data ? { caData: doc.cluster.certificateAuthority.data } : {}) };
}

/**
 * `behold eks-token <aws|aws-iam-authenticator> <args>`: the ExecCredential
 * `aws eks get-token` prints, made here. The image's stand-in runs it.
 */
export async function runEksTokenCli(
  argv: readonly string[],
  deps: { env?: Env; stdout?: (s: string) => void; stderr?: (s: string) => void; credentials?: CredentialSource; now?: () => Date } = {},
): Promise<number> {
  const env = deps.env ?? process.env;
  const out = deps.stdout ?? ((s: string) => void process.stdout.write(s));
  const err = deps.stderr ?? ((s: string) => void process.stderr.write(s));
  const [tool = "", ...args] = argv;
  const req = parseEksTokenExec(tool, args);
  if (!req) {
    const asked = [basename(tool), ...args.filter((a) => !a.startsWith("-")).slice(0, 2)].join(" ").trim();
    err(
      `behold's stand-in for aws answers \`aws eks get-token --cluster-name <name>\` and \`aws-iam-authenticator token -i <name>\`. ` +
        `To run \`${asked || "aws"}\`, mount the AWS command line tool into the container and put it on PATH.\n`,
    );
    return 1;
  }
  let apiVersion = "client.authentication.k8s.io/v1beta1";
  try {
    const info = JSON.parse(env.KUBERNETES_EXEC_INFO ?? "{}") as { apiVersion?: unknown };
    if (typeof info.apiVersion === "string" && info.apiVersion) apiVersion = info.apiVersion;
  } catch {
    // the client gave none: the AWS tool's default
  }
  try {
    const t = await sdkEksToken(req, env, deps);
    out(`${JSON.stringify({ kind: "ExecCredential", apiVersion, spec: {}, status: { expirationTimestamp: t.expirationTimestamp, token: t.token } })}\n`);
    return 0;
  } catch (e) {
    err(`behold eks-token: no token for cluster ${req.cluster}: ${((e as Error).message ?? String(e)).split("\n")[0]}. Pass AWS credentials as AWS_* variables, or mount ~/.aws at the container's home.\n`);
    return 1;
  }
}
