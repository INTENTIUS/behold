// `behold cold-start --records <url>`: one store for every folder, each URL
// scheme mapped to the engine's record_store kind, and the hold for folders
// joined by a read whose records would land in different stores.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { parseOptions } from "./cold-start-cli.ts";
import { coldStartRunner, estateFileText, mountColdStartRuns, parseInputs, type ResolveTool, type SpawnRun } from "./cold-start-run.ts";
import { checksBucket, localStoreReads, parseRecordsUrl, recordStoreLines, recordsUrl, sameStore, SHARED_STORES, storeOfEstateFile, storesHold } from "./cold-start-records.ts";

describe("--records URLs", () => {
  it("maps each scheme to its record_store kind", () => {
    expect(parseRecordsUrl("s3://acme-records")).toEqual({ store: { kind: "s3", bucket: "acme-records" } });
    expect(parseRecordsUrl("s3://acme-records/team/a?region=eu-west-1")).toEqual({ store: { kind: "s3", bucket: "acme-records", region: "eu-west-1", prefix: "team/a" } });
    expect(parseRecordsUrl("gs://acme-records/p")).toEqual({ store: { kind: "gcs", bucket: "acme-records", prefix: "p" } });
    expect(parseRecordsUrl("azblob://acmerecords/records/p?resource_group=rg-1")).toEqual({ store: { kind: "azurerm", account: "acmerecords", container: "records", resourceGroup: "rg-1", prefix: "p" } });
    expect(parseRecordsUrl("file://.tofu-records/")).toEqual({ store: { kind: "local", path: ".tofu-records" } });
    expect(parseRecordsUrl("file://records/a/../b")).toEqual({ store: { kind: "local", path: "records/b" } });
  });

  it("refuses what the engine would refuse, saying why", () => {
    expect(parseRecordsUrl("ftp://x")).toHaveProperty("error");
    expect((parseRecordsUrl("s3://Bad_Bucket") as { error: string }).error).toMatch(/not a bucket name/);
    expect((parseRecordsUrl("azblob://acmerecords/records") as { error: string }).error).toMatch(/resource_group/);
    expect((parseRecordsUrl("s3://acme-records/tofu-records/x") as { error: string }).error).toMatch(/may not start with tofu-records/);
    // The tool takes a local store's path relative to, and inside, each module directory (validateRecordStorePath).
    expect((parseRecordsUrl("file:///var/records") as { error: string }).error).toBe("--records file:///var/records: file://<folder> names a folder inside each Terraform folder, such as file://.tofu-records.");
    expect((parseRecordsUrl("file://localhost/var/records") as { error: string }).error).toMatch(/inside each Terraform folder/);
    expect((parseRecordsUrl("file://../shared") as { error: string }).error).toMatch(/stays inside each Terraform folder/);
    expect((parseRecordsUrl("file://a/../../shared") as { error: string }).error).toMatch(/stays inside each Terraform folder/);
    expect((parseRecordsUrl("file://.") as { error: string }).error).toMatch(/name a folder/);
    expect((parseRecordsUrl("file://terraform.tfstate") as { error: string }).error).toMatch(/a name of its own/);
    expect((parseRecordsUrl("file://.terraform/records") as { error: string }).error).toMatch(/beside .terraform/);
  });

  it("round-trips through its URL and the estate file it writes", () => {
    for (const u of ["s3://acme-records/p", "gs://acme-records", "azblob://acmerecords/records/p?resource_group=rg-1", "file://.tofu-records"]) {
      const s = (parseRecordsUrl(u) as { store: Parameters<typeof recordsUrl>[0] }).store;
      expect(recordsUrl(s)).toBe(u);
      const back = storeOfEstateFile(estateFileText("acme-net", "", "us-east-1", s))!;
      expect(sameStore(back, s)).toBe(true);
    }
  });

  it("writes each kind's block, with the prefix as each estate's key_prefix", () => {
    const st = (u: string) => (parseRecordsUrl(u) as { store: Parameters<typeof recordStoreLines>[0] }).store;
    expect(recordStoreLines(st("s3://b-1/p"), "us-east-2", "acme-net")).toEqual(['record_store "s3" {', '  bucket = "b-1"', '  region = "us-east-2"', '  key_prefix = "p/acme-net"', "}"]);
    expect(recordStoreLines(st("gs://b-1"), "", "acme-net")).toEqual(['record_store "gcs" {', '  bucket = "b-1"', "}"]);
    expect(recordStoreLines(st("azblob://acct1/recs?resource_group=rg"), "", "acme-net")).toEqual(['record_store "azurerm" {', '  storage_account_name = "acct1"', '  container_name       = "recs"', '  resource_group_name  = "rg"', "}"]);
    expect(recordStoreLines(st("file://.tofu-records"), "", "acme-net")).toEqual(['record_store "local" {', '  path = ".tofu-records"', "}"]);
  });

  it("an S3 store with no prefix writes the file --bucket writes", () => {
    expect(estateFileText("acme-net", "acme-records", "us-east-2", { kind: "s3", bucket: "acme-records" })).toBe(estateFileText("acme-net", "acme-records", "us-east-2"));
  });

  it("the command takes --records, and an S3 one is the records bucket", () => {
    const p = parseOptions(["--records", "s3://acme-records/p?region=us-east-2"]);
    expect(p).toMatchObject({ options: { records: "s3://acme-records/p", bucket: "acme-records", bucketRegion: "us-east-2" } });
    expect(parseOptions(["--bucket", "other", "--records", "s3://acme-records"])).toHaveProperty("usage");
    expect(parseOptions(["--records", "gs://acme-records"])).toMatchObject({ options: { records: "gs://acme-records" } });
    expect(parseOptions(["--records", "nope"])).toHaveProperty("usage");
    expect(parseInputs({ records: "gs://acme-records" }).inputs.records).toBe("gs://acme-records");
    expect(parseInputs({ records: "nope" }).problems[0]!.field).toBe("records");
  });

  it("checks the bucket only for an S3 store", () => {
    expect(checksBucket({ o: { bucket: "b-1" }, F: {} })).toBe(true);
    expect(checksBucket({ o: { records: "gs://b-1" }, F: {} })).toBe(false);
    expect(checksBucket({ o: { records: "file://r" }, F: {} })).toBe(false);
  });
});

describe("folders joined by a read keep one store", () => {
  it("holds before any write, naming both folders and both stores, as data on the hold", () => {
    const roots = [
      { dir: "net", estateFile: { text: estateFileText("acme-net", "old-records", "us-east-1") }, reads: [] },
      { dir: "app", estateFile: null, reads: [{ upstream: "net" }] },
    ];
    const h = storesHold({ o: { records: "gs://acme-records" }, F: { roots: { roots } } })!;
    expect(h.code).toBe("records-store.app");
    expect(h.text).toBe("app reads net, and their records would be in different stores: app in gs://acme-records, net in s3://old-records.");
    expect(h.stores).toEqual([{ reader: "app", upstream: "net", readerStore: "gs://acme-records", upstreamStore: "s3://old-records" }]);
    expect(h.flag).toBe("--records s3://old-records");
    // The same store, under another prefix, is one store.
    expect(storesHold({ o: { records: "s3://old-records/p" }, F: { roots: { roots } } })).toBeUndefined();
    expect(storesHold({ o: { records: "gs://acme-records" }, F: { roots: { roots: roots.map((r) => ({ ...r, reads: [] })) } } })).toBeUndefined();
  });

  it("the server refuses to write a folder's file into a store other than the one its read's folder uses", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-rec-"));
    for (const r of ["net", "app"]) {
      mkdirSync(join(dir, r));
      writeFileSync(join(dir, r, "main.tf"), `terraform {\n  cloud {\n    organization = "acme"\n    workspaces {\n      name = "${r}"\n    }\n  }\n}\nresource "aws_vpc" "main" {}\n`);
    }
    writeFileSync(join(dir, "app", "remote.tf"), 'data "terraform_remote_state" "net" {\n  backend = "remote"\n  config = {\n    organization = "acme"\n    workspaces = {\n      name = "net"\n    }\n  }\n}\n');
    const cache = mkdtempSync(join(tmpdir(), "cs-rec-cache-"));
    const resolve: ResolveTool = () => ({ cmd: "/x", pre: [], from: "/x" });
    const spawn: SpawnRun = () => {
      throw new Error("nothing runs here");
    };
    const deps = { projectDir: () => dir, env: { PATH: "", XDG_DATA_HOME: join(cache, "data") }, resolve, identity: async () => ({ why: "none" }), spawn, cacheRoot: () => cache };
    const app = new Hono();
    mountColdStartRuns(app, coldStartRunner(deps), deps);
    const post = (body: unknown) => app.request("/api/cold-start/estate-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const net = await post({ root: "net", inputs: { estate: "acme-net", records: "s3://acme-records", bucketRegion: "us-east-1" } });
    expect(net.status).toBe(200);
    const app1 = await post({ root: "app", inputs: { estate: "acme-app", records: "gs://acme-records" } });
    expect(app1.status).toBe(409);
    expect(((await app1.json()) as { error: string }).error).toBe("app reads net, and their records would be in different stores: app in gs://acme-records, net in s3://acme-records. Keep both in one store.");
    // A local store is inside each folder: a read between two folders names the stores they can share.
    const app3 = await post({ root: "app", inputs: { estate: "acme-app", records: "file://.tofu-records" } });
    expect(app3.status).toBe(409);
    expect(((await app3.json()) as { error: string }).error).toBe(`app reads net's outputs, and a file:// store keeps each folder's records inside that folder, so give the two a store they share: --records ${SHARED_STORES}.`);
    const app2 = await post({ root: "app", inputs: { estate: "acme-app", records: "s3://acme-records", bucketRegion: "us-east-1" } });
    expect(app2.status).toBe(200);
  });
});

describe("a local store", () => {
  it("is named at the flag when one folder reads another's outputs, with the stores they can share", () => {
    const roots = [
      { dir: "platform", estateFile: null, reads: [] },
      { dir: "edge", estateFile: null, reads: [{ upstream: "platform" }] },
    ];
    expect(localStoreReads({ o: { records: "file://.tofu-records" }, F: { roots: { roots } } })).toEqual({ reader: "edge", upstream: "platform", text: `edge reads platform's outputs, and a file:// store keeps each folder's records inside that folder, so give the two a store they share: --records ${SHARED_STORES}.` });
    expect(localStoreReads({ o: { records: "gs://acme-records" }, F: { roots: { roots } } })).toBeUndefined();
    expect(localStoreReads({ o: { records: "file://.tofu-records" }, F: { roots: { roots: roots.map((r) => ({ ...r, reads: [] })) } } })).toBeUndefined();
  });

  it("writes a path the tool takes: relative, inside the module directory", () => {
    const text = estateFileText("acme-net", "", "", (parseRecordsUrl("file://.tofu-records") as { store: Parameters<typeof recordsUrl>[0] }).store);
    expect(text).toContain('record_store "local" {\n  path = ".tofu-records"\n}');
    expect(text).not.toMatch(/path = "\//);
  });
});
