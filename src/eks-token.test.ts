import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { describeEksCluster, eksToken, parseEksTokenExec, runEksTokenCli, sdkCredentials, sdkEksToken, toolPresent } from "./eks-token.ts";
import { runExecPlugin } from "./kube-exec.ts";
import { eksKubeconfigText, execKubeconfig } from "./behold-index.ts";
import { toolOnPath } from "./cold-start-providers.ts";
import { onPath } from "./cold-start-run.ts";

const FAKE = { accessKeyId: "AKIAEXAMPLEEXAMPLE00", secretAccessKey: "example/secret+key", sessionToken: "example-session-token" };
const AT = new Date("2026-01-02T03:04:05Z");

/** The URL inside a token, after the prefix and the base64url. */
function decode(token: string): URL {
  expect(token.startsWith("k8s-aws-v1.")).toBe(true);
  const body = token.slice("k8s-aws-v1.".length);
  expect(body).not.toMatch(/[=+/]/);
  return new URL(Buffer.from(body, "base64url").toString("utf8"));
}

function expectToken(token: string, host: string, cluster: string, region: string) {
  const u = decode(token);
  expect(u.protocol).toBe("https:");
  expect(u.host).toBe(host);
  expect(u.pathname).toBe("/");
  const q = Object.fromEntries(u.searchParams);
  expect(q.Action).toBe("GetCallerIdentity");
  expect(q.Version).toBe("2011-06-15");
  expect(q["X-Amz-Algorithm"]).toBe("AWS4-HMAC-SHA256");
  expect(q["X-Amz-SignedHeaders"]).toBe("host;x-k8s-aws-id");
  expect(q["X-Amz-Expires"]).toBe("60");
  expect(q["X-Amz-Credential"]).toMatch(new RegExp(`^${FAKE.accessKeyId}/\\d{8}/${region}/sts/aws4_request$`));
  expect(q["X-Amz-Signature"]).toMatch(/^[0-9a-f]{64}$/);
  expect(q["X-Amz-Security-Token"]).toBe(FAKE.sessionToken);
  // The cluster is signed as a header, never carried in the URL.
  expect(u.toString()).not.toContain(cluster);
  return q;
}

describe("eksToken", () => {
  it("is a presigned regional STS GetCallerIdentity URL with x-k8s-aws-id signed, and an expiry 14 minutes on", () => {
    const t = eksToken("demo-cluster", "us-east-2", FAKE, AT);
    const q = expectToken(t.token, "sts.us-east-2.amazonaws.com", "demo-cluster", "us-east-2");
    expect(q["X-Amz-Date"]).toBe("20260102T030405Z");
    expect(t.expirationTimestamp).toBe("2026-01-02T03:18:05Z");
    // A fixed clock and fixed credentials make the same token.
    expect(eksToken("demo-cluster", "us-east-2", FAKE, AT).token).toBe(t.token);
    expect(eksToken("other", "us-east-2", FAKE, AT).token).not.toBe(t.token);
  });

  it("signs for the global endpoint in us-east-1 with no region, and the .cn domain in China", () => {
    expectToken(eksToken("global-demo", undefined, FAKE, AT).token, "sts.amazonaws.com", "global-demo", "us-east-1");
    expectToken(eksToken("china-demo", "cn-north-1", FAKE, AT).token, "sts.cn-north-1.amazonaws.com.cn", "china-demo", "cn-north-1");
  });
});

describe("parseEksTokenExec", () => {
  it("reads aws eks get-token with its options in any order and either spelling", () => {
    expect(parseEksTokenExec("aws", ["eks", "get-token", "--cluster-name", "demo", "--region", "us-east-2"])).toEqual({ tool: "aws", cluster: "demo", region: "us-east-2" });
    expect(parseEksTokenExec("/usr/local/bin/aws", ["--region=eu-west-1", "--profile", "ops", "eks", "get-token", "--cluster-name=demo", "--role-arn", "arn:aws:iam::123456789012:role/reader", "--output", "json"])).toEqual({
      tool: "aws",
      cluster: "demo",
      region: "eu-west-1",
      profile: "ops",
      roleArn: "arn:aws:iam::123456789012:role/reader",
    });
    expect(parseEksTokenExec("aws", ["--debug", "eks", "get-token", "--cluster-id", "0000-outpost", "--cluster-name", "demo"])).toMatchObject({ cluster: "0000-outpost" });
  });

  it("reads aws-iam-authenticator token", () => {
    expect(parseEksTokenExec("aws-iam-authenticator", ["token", "-i", "demo", "-r", "arn:aws:iam::123456789012:role/reader", "--region", "us-west-2"])).toEqual({ tool: "aws-iam-authenticator", cluster: "demo", roleArn: "arn:aws:iam::123456789012:role/reader", region: "us-west-2" });
    expect(parseEksTokenExec("aws-iam-authenticator", ["token", "--cluster-id=demo", "--forward-session-name", "-s", "me"])).toEqual({ tool: "aws-iam-authenticator", cluster: "demo", sessionName: "me" });
  });

  it("answers undefined for anything else", () => {
    expect(parseEksTokenExec("aws", ["s3", "ls"])).toBeUndefined();
    expect(parseEksTokenExec("aws", ["eks", "describe-cluster", "--name", "demo"])).toBeUndefined();
    expect(parseEksTokenExec("aws", ["eks", "get-token"])).toBeUndefined();
    expect(parseEksTokenExec("aws", ["eks", "get-token", "--cluster-name"])).toBeUndefined();
    expect(parseEksTokenExec("gke-gcloud-auth-plugin", [])).toBeUndefined();
    expect(parseEksTokenExec("kubelogin", ["get-token"])).toBeUndefined();
  });
});

describe("the stand-in directory", () => {
  it("is passed over when behold looks for an AWS tool", () => {
    const standin = mkdtempSync(join(tmpdir(), "behold-standin-"));
    writeFileSync(join(standin, "aws"), "#!/bin/sh\n");
    chmodSync(join(standin, "aws"), 0o755);
    const env = { PATH: standin };
    expect(toolPresent("aws", env)).toBe(true);
    expect(toolOnPath("aws", env)).toBe(join(standin, "aws"));
    const marked = { PATH: standin, BEHOLD_AWS_STANDIN: standin };
    expect(toolPresent("aws", marked)).toBe(false);
    expect(toolOnPath("aws", marked)).toBeUndefined();
    expect(onPath("aws", marked)).toBeUndefined();
  });
});

describe("sdkCredentials", () => {
  it("takes AWS_* keys from the environment it is given", async () => {
    await expect(sdkCredentials({}, { AWS_ACCESS_KEY_ID: FAKE.accessKeyId, AWS_SECRET_ACCESS_KEY: FAKE.secretAccessKey, AWS_SESSION_TOKEN: FAKE.sessionToken })).resolves.toEqual(FAKE);
  });
});

const KC = (command: string, args: string[]) =>
  ["apiVersion: v1", "kind: Config", "current-context: eks", "clusters:", "- name: c1", "  cluster:", "    server: https://example.invalid", "contexts:", "- name: eks", "  context:", "    cluster: c1", "    user: u1", "users:", "- name: u1", "  user:", "    exec:", "      apiVersion: client.authentication.k8s.io/v1beta1", `      command: ${command}`, `      args: [${args.join(", ")}]`, "      env:", "      - name: AWS_PROFILE", "        value: ops", ""].join("\n");

const KEYS = { AWS_ACCESS_KEY_ID: FAKE.accessKeyId, AWS_SECRET_ACCESS_KEY: FAKE.secretAccessKey, AWS_SESSION_TOKEN: FAKE.sessionToken };
const fixed = async () => FAKE;

describe("an EKS sign-in with no AWS tool on PATH", () => {
  const empty = mkdtempSync(join(tmpdir(), "behold-nopath-"));

  it("is made in process with the exec block's region and env, and never runs a command", async () => {
    const asked: unknown[] = [];
    const cred = await runExecPlugin(
      { command: "aws", args: ["eks", "get-token", "--cluster-name", "demo", "--region", "us-east-2"], env: [{ name: "AWS_PROFILE", value: "ops" }] },
      { server: "https://example.invalid" },
      {
        env: { PATH: empty },
        eksToken: (req, env) => {
          asked.push({ req, profile: env.AWS_PROFILE });
          return sdkEksToken(req, env, { credentials: fixed, now: () => AT });
        },
      },
    );
    expect(asked).toEqual([{ req: { tool: "aws", cluster: "demo", region: "us-east-2" }, profile: "ops" }]);
    expectToken(cred.token!, "sts.us-east-2.amazonaws.com", "demo", "us-east-2");
  });

  it("runs the AWS tool when one is on PATH", async () => {
    const bin = mkdtempSync(join(tmpdir(), "behold-awsbin-"));
    writeFileSync(join(bin, "aws"), `#!/bin/sh\necho '{"kind":"ExecCredential","status":{"token":"from-the-tool"}}'\n`);
    chmodSync(join(bin, "aws"), 0o755);
    const cred = await runExecPlugin({ command: "aws", args: ["eks", "get-token", "--cluster-name", "demo"] }, { server: "https://example.invalid" }, { env: { PATH: `${bin}:/bin:/usr/bin` }, eksToken: () => Promise.reject(new Error("not this way")) });
    expect(cred.token).toBe("from-the-tool");
  });

  it("puts the token in the kubeconfig behold hands chant, from AWS_* keys, and the kubeconfig names no secret otherwise", async () => {
    const signed = await execKubeconfig(KC("aws", ["eks", "get-token", "--cluster-name", "demo", "--region", "us-east-2"]), undefined, empty, { PATH: empty, ...KEYS });
    const users = (JSON.parse(signed!) as { users: { name: string; user: Record<string, unknown> }[] }).users;
    expect(Object.keys(users[0]!.user)).toEqual(["token"]);
    expectToken(users[0]!.user.token as string, "sts.us-east-2.amazonaws.com", "demo", "us-east-2");
  });

  it("reads an EKS cluster's address with DescribeCluster in place of aws eks describe-cluster", async () => {
    const text = await eksKubeconfigText("us-east-2", "demo", { PATH: empty }, undefined, async (region, name) => ({ endpoint: `https://${name}.${region}.eks.example.invalid`, caData: "Q0E=" }));
    const doc = JSON.parse(text) as { clusters: { cluster: Record<string, string> }[]; users: { user: { exec: { command: string; args: string[] } } }[] };
    expect(doc.clusters[0]!.cluster).toEqual({ server: "https://demo.us-east-2.eks.example.invalid", "certificate-authority-data": "Q0E=" });
    expect(doc.users[0]!.user.exec).toMatchObject({ command: "aws", args: ["eks", "get-token", "--cluster-name", "demo", "--region", "us-east-2"] });
  });
});

describe("describeEksCluster", () => {
  it("sends a SigV4-signed GET to the regional EKS endpoint and reads the address and CA", async () => {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const out = await describeEksCluster("us-east-2", "demo", {}, {
      credentials: fixed,
      now: () => AT,
      fetch: async (url, init) => {
        calls.push({ url, headers: init.headers });
        return { ok: true, status: 200, text: async () => JSON.stringify({ cluster: { endpoint: "https://example.invalid", certificateAuthority: { data: "Q0E=" } } }) };
      },
    });
    expect(out).toEqual({ endpoint: "https://example.invalid", caData: "Q0E=" });
    expect(calls[0]!.url).toBe("https://eks.us-east-2.amazonaws.com/clusters/demo");
    expect(calls[0]!.headers.host).toBeUndefined();
    expect(calls[0]!.headers["x-amz-date"]).toBe("20260102T030405Z");
    expect(calls[0]!.headers["x-amz-security-token"]).toBe(FAKE.sessionToken);
    expect(calls[0]!.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEEXAMPLE00\/20260102\/us-east-2\/eks\/aws4_request, SignedHeaders=host;x-amz-date;x-amz-security-token, Signature=[0-9a-f]{64}$/);
  });

  it("says the status and AWS's message when the call is refused", async () => {
    await expect(describeEksCluster("us-east-2", "demo", {}, { credentials: fixed, fetch: async () => ({ ok: false, status: 404, text: async () => '{"message":"No cluster found for name: demo."}' }) })).rejects.toThrow("answered 404: No cluster found for name: demo.");
  });
});

describe("behold eks-token", () => {
  it("prints the ExecCredential the AWS tool prints, in the client's apiVersion", async () => {
    let out = "";
    const code = await runEksTokenCli(["aws", "eks", "get-token", "--cluster-name", "demo", "--region", "us-east-2"], {
      env: { KUBERNETES_EXEC_INFO: JSON.stringify({ apiVersion: "client.authentication.k8s.io/v1", kind: "ExecCredential", spec: { interactive: false } }) },
      credentials: fixed,
      now: () => AT,
      stdout: (s) => (out += s),
    });
    expect(code).toBe(0);
    const doc = JSON.parse(out) as { kind: string; apiVersion: string; status: { token: string; expirationTimestamp: string } };
    expect(doc).toMatchObject({ kind: "ExecCredential", apiVersion: "client.authentication.k8s.io/v1", status: { expirationTimestamp: "2026-01-02T03:18:05Z" } });
    expectToken(doc.status.token, "sts.us-east-2.amazonaws.com", "demo", "us-east-2");
  });

  it("names the AWS tool for any other command, and says why when the chain has no credentials", async () => {
    let err = "";
    expect(await runEksTokenCli(["aws", "s3", "ls"], { env: {}, stderr: (s) => (err += s) })).toBe(1);
    expect(err).toContain("To run `aws s3 ls`, mount the AWS command line tool");
    err = "";
    expect(await runEksTokenCli(["aws", "eks", "get-token", "--cluster-name", "demo"], { env: {}, credentials: () => Promise.reject(new Error("Could not load credentials from any providers")), stderr: (s) => (err += s), stdout: () => {} })).toBe(1);
    expect(err).toContain("no token for cluster demo: Could not load credentials from any providers");
  });
});

describe("the image's stand-in", () => {
  // As terraform's kubernetes provider and the engine run it: a program named aws on PATH, with KUBERNETES_EXEC_INFO set.
  const root = resolve(import.meta.dirname, "..");
  const standin = mkdtempSync(join(tmpdir(), "behold-standin-"));
  symlinkSync(join(root, "images", "aws-standin.sh"), join(standin, "aws"));
  symlinkSync(join(root, "images", "aws-standin.sh"), join(standin, "aws-iam-authenticator"));
  const bin = mkdtempSync(join(tmpdir(), "behold-bin-"));
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "behold"), `#!/bin/sh\nexec "${process.execPath}" --import tsx "${join(root, "src", "cli.ts")}" "$@"\n`);
  chmodSync(join(bin, "behold"), 0o755);
  const env = { PATH: `${bin}:${process.env.PATH ?? ""}:${standin}`, BEHOLD_AWS_STANDIN: standin, HOME: bin, ...KEYS, KUBERNETES_EXEC_INFO: JSON.stringify({ apiVersion: "client.authentication.k8s.io/v1beta1", kind: "ExecCredential", spec: { interactive: false } }) };
  const run = (tool: string, args: string[]) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
      execFile(join(standin, tool), args, { env, cwd: root, timeout: 60_000 }, (e, stdout, stderr) => done({ code: e ? ((e as { code?: number }).code ?? 1) : 0, stdout, stderr }));
    });

  it("answers aws eks get-token and aws-iam-authenticator token with a token from the container's credentials", async () => {
    for (const [tool, args] of [
      ["aws", ["eks", "get-token", "--cluster-name", "demo", "--region", "us-east-2"]],
      ["aws-iam-authenticator", ["token", "-i", "demo", "--region", "us-east-2"]],
    ] as const) {
      const r = await run(tool, [...args]);
      expect(r.stderr).toBe("");
      expect(r.code).toBe(0);
      const doc = JSON.parse(r.stdout) as { apiVersion: string; status: { token: string; expirationTimestamp: string } };
      expect(doc.apiVersion).toBe("client.authentication.k8s.io/v1beta1");
      expectToken(doc.status.token, "sts.us-east-2.amazonaws.com", "demo", "us-east-2");
      expect(Date.parse(doc.status.expirationTimestamp) - Date.now()).toBeGreaterThan(13 * 60_000);
    }
  }, 120_000);

  it("refuses any other aws command, with no token on either stream", async () => {
    const r = await run("aws", ["sts", "get-caller-identity"]);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("mount the AWS command line tool");
  }, 60_000);
});
