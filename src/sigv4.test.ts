import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { amzDate, presignUrl, signHeaders } from "./sigv4.ts";

// AWS's published Signature Version 4 examples (the S3 "examplebucket" ones), with AWS's example keys.
const creds = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
const now = new Date("2013-05-24T00:00:00Z");

describe("sigv4", () => {
  it("writes the date as AWS does", () => {
    expect(amzDate(now)).toBe("20130524T000000Z");
  });

  it("presigns AWS's example URL to its published signature", () => {
    const url = presignUrl({ method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", region: "us-east-1", service: "s3", credentials: creds, now, payloadHash: "UNSIGNED-PAYLOAD" }, 86400);
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("signs AWS's example GET in its headers to its published signature", () => {
    const h = signHeaders({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      headers: { range: "bytes=0-9", "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" },
      region: "us-east-1",
      service: "s3",
      credentials: creds,
      now,
    });
    expect(h.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
    expect(h["x-amz-date"]).toBe("20130524T000000Z");
  });

  it("presigns an STS call with a session token as the AWS SDK's signer does", async () => {
    // The SDK's own signer, present in node_modules under the AWS SDK: the same URL, byte for byte.
    const name: string = "@smithy/signature-v4";
    const { SignatureV4 } = (await import(/* @vite-ignore */ name)) as { SignatureV4: new (o: object) => { presign: (r: object, o: object) => Promise<{ query: Record<string, string> }> } };
    class Sha256 {
      private h;
      constructor(secret?: Uint8Array | string) {
        this.h = secret ? createHmac("sha256", Buffer.from(secret as Uint8Array)) : createHash("sha256");
      }
      update(d: Uint8Array | string) {
        this.h.update(typeof d === "string" ? Buffer.from(d) : Buffer.from(d));
      }
      async digest() {
        return new Uint8Array(this.h.digest());
      }
    }
    const c = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret/example+key", sessionToken: "session/token+with=chars" };
    const at = new Date("2026-01-02T03:04:05Z");
    const signer = new SignatureV4({ credentials: c, region: "us-east-2", service: "sts", sha256: Sha256, uriEscapePath: true });
    const theirs = await signer.presign(
      { method: "GET", protocol: "https:", hostname: "sts.us-east-2.amazonaws.com", path: "/", query: { Action: "GetCallerIdentity", Version: "2011-06-15" }, headers: { host: "sts.us-east-2.amazonaws.com", "x-k8s-aws-id": "demo" } },
      { expiresIn: 60, signingDate: at },
    );
    const ours = new URL(presignUrl({ method: "GET", host: "sts.us-east-2.amazonaws.com", path: "/", query: { Action: "GetCallerIdentity", Version: "2011-06-15" }, headers: { "x-k8s-aws-id": "demo" }, region: "us-east-2", service: "sts", credentials: c, now: at }, 60));
    expect(Object.fromEntries(ours.searchParams)).toEqual(theirs.query);
  });
});
