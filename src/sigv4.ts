/**
 * AWS Signature Version 4 for the two requests behold makes to AWS without
 * the AWS command line tool (src/eks-token.ts): a presigned STS
 * GetCallerIdentity URL, which is an EKS token, and an EKS DescribeCluster
 * request signed in its headers. The algorithm is AWS's published one
 * (canonical request, string to sign, HMAC key chain), on node:crypto, so
 * the image needs no SDK signer beyond the credential chain behold already
 * carries. src/sigv4.test.ts checks it against AWS's published example.
 */
import { createHash, createHmac } from "node:crypto";

export interface SigningCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface SigningRequest {
  method: string;
  host: string;
  /** The path, already in its canonical (escaped) form. */
  path: string;
  query?: Record<string, string>;
  /** Headers to sign besides host, lower-case names. */
  headers?: Record<string, string>;
  region: string;
  service: string;
  credentials: SigningCredentials;
  now: Date;
  /** The payload hash: the empty body's by default, "UNSIGNED-PAYLOAD" for an S3 presign. */
  payloadHash?: string;
}

export const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");

/** RFC 3986 escaping, as SigV4 wants it: every byte but A-Z a-z 0-9 - _ . ~ escaped. */
export const escape = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** 20130524T000000Z */
export const amzDate = (d: Date): string => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const hmac = (key: Buffer | string, data: string): Buffer => createHmac("sha256", key).update(data, "utf8").digest();
const sha256 = (data: string): string => createHash("sha256").update(data, "utf8").digest("hex");

const canonicalQuery = (q: Record<string, string>): string =>
  Object.entries(q)
    .map(([k, v]) => [escape(k), escape(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");

function signature(r: SigningRequest, query: Record<string, string>, headers: Record<string, string>): { signature: string; signedHeaders: string; scope: string } {
  const date = amzDate(r.now);
  const day = date.slice(0, 8);
  const scope = `${day}/${r.region}/${r.service}/aws4_request`;
  const names = Object.keys(headers).sort();
  const signedHeaders = names.join(";");
  const canonical = [r.method, r.path, canonicalQuery(query), names.map((n) => `${n}:${headers[n]!.trim()}\n`).join(""), signedHeaders, r.payloadHash ?? EMPTY_SHA256].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${r.credentials.secretAccessKey}`, day), r.region), r.service), "aws4_request");
  return { signature: createHmac("sha256", key).update(toSign, "utf8").digest("hex"), signedHeaders, scope };
}

/** A presigned URL: the signature and its inputs in the query string, valid `expiresSeconds` from `now`. */
export function presignUrl(r: SigningRequest, expiresSeconds: number): string {
  const headers: Record<string, string> = { host: r.host, ...(r.headers ?? {}) };
  const query: Record<string, string> = {
    ...(r.query ?? {}),
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${r.credentials.accessKeyId}/${amzDate(r.now).slice(0, 8)}/${r.region}/${r.service}/aws4_request`,
    "X-Amz-Date": amzDate(r.now),
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": Object.keys(headers).sort().join(";"),
    ...(r.credentials.sessionToken ? { "X-Amz-Security-Token": r.credentials.sessionToken } : {}),
  };
  const s = signature(r, query, headers);
  return `https://${r.host}${r.path}?${canonicalQuery(query)}&X-Amz-Signature=${s.signature}`;
}

/** The headers a request sends, its Authorization among them. */
export function signHeaders(r: SigningRequest): Record<string, string> {
  const headers: Record<string, string> = { host: r.host, "x-amz-date": amzDate(r.now), ...(r.credentials.sessionToken ? { "x-amz-security-token": r.credentials.sessionToken } : {}), ...(r.headers ?? {}) };
  const s = signature(r, r.query ?? {}, headers);
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${r.credentials.accessKeyId}/${s.scope}, SignedHeaders=${s.signedHeaders}, Signature=${s.signature}` };
}
