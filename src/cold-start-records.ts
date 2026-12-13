/**
 * Where a move to a new backend keeps its records: one store for every
 * folder, named by `behold cold-start --records <url>` (`--bucket` stays the
 * S3 shorthand). Each URL maps to one of the engine's record_store kinds:
 *
 *   s3://bucket[/prefix]                                       record_store "s3"
 *   gs://bucket[/prefix]                                       record_store "gcs"
 *   azblob://account/container[/prefix]?resource_group=<rg>    record_store "azurerm"
 *   file://<folder>                                            record_store "local"
 *
 * A prefix becomes each estate's `key_prefix` (`<prefix>/<estate>`), so two
 * folders under one prefix keep apart. The engine's azurerm store reads the
 * account's settings through its resource group on first contact, so the
 * URL carries it.
 *
 * Two folders joined by a read must keep their records in one store (a read
 * reads the other folder's published outputs from it): {@link storeSplits}
 * names each pair that would not, before anything is written.
 *
 * A local store is a folder inside each module directory: the tool takes a
 * relative `path` that stays inside the module and refuses any other
 * (choudoufu internal/configs/live.go, validateRecordStorePath). So
 * `file://<folder>` names that folder in every Terraform folder, each folder
 * keeps its own records, and a read of another folder's outputs, which the
 * tool answers from the reader's own store, needs a shared store instead:
 * {@link localStoreReads} names such a read at the flag.
 */
import { posix } from "node:path";

export type RecordStore =
  | { kind: "s3"; bucket: string; region?: string; prefix?: string }
  | { kind: "gcs"; bucket: string; prefix?: string }
  | { kind: "azurerm"; account: string; container: string; resourceGroup: string; prefix?: string }
  | { kind: "local"; path: string };

const S3_BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const GCS_BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;
const AZ_ACCOUNT = /^[a-z0-9]{3,24}$/;
const AZ_CONTAINER = /^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const AZ_GROUP = /^[-\w.()]{1,90}$/;
const PREFIX = /^[A-Za-z0-9!_.*'()-]+(\/[A-Za-z0-9!_.*'()-]+)*$/;
/** The engine keeps these first segments for its own namespaces; a key_prefix may not start with one. */
const RESERVED = ["tofu-records", "tofu-receipts", "tofu-hints", "tofu-located", "tofu-residue", "tofu-outputs", "tofu-provisioned"];

/** The stores several folders can share, as --records takes them. */
export const SHARED_STORES = "s3://bucket[/prefix], gs://bucket[/prefix] or azblob://account/container[/prefix]?resource_group=<group>";

export const RECORDS_USAGE = `--records takes ${SHARED_STORES.replace(" or ", ", ")} or file://<folder>.`;

/**
 * Why the tool would refuse `path` in a record_store "local" block, or "":
 * the same lexical rules it applies, so the flag says so before any work.
 */
export function localPathProblem(path: string): string {
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return "file://<folder> names a folder inside each Terraform folder, such as file://.tofu-records.";
  if (/["\\\n]/.test(path)) return "the folder name has a character the estate file cannot hold.";
  const clean = posix.normalize(path).replace(/\/+$/, "");
  if (clean === ".." || clean.startsWith("../")) return "the folder stays inside each Terraform folder, such as file://.tofu-records.";
  if (clean === "." || clean === "") return "name a folder inside each Terraform folder, such as file://.tofu-records.";
  const base = posix.basename(clean).toLowerCase();
  if (base.startsWith("terraform.tfstate") || base.endsWith(".tfstate")) return "the records folder takes a name of its own, such as .tofu-records.";
  if (clean.split("/")[0] === ".terraform") return "the records folder sits beside .terraform, such as file://.tofu-records.";
  return "";
}

function prefixOf(rest: string): { prefix?: string } | { error: string } {
  const p = rest.replace(/^\/+|\/+$/g, "");
  if (!p) return {};
  if (!PREFIX.test(p)) return { error: `the prefix ${p} has a character a key cannot hold.` };
  if (RESERVED.includes(p.split("/")[0]!)) return { error: `the prefix may not start with ${p.split("/")[0]}: the tool keeps that name for its own keys.` };
  return { prefix: p };
}

/** A --records URL as a store, or what is wrong with it. */
export function parseRecordsUrl(raw: string): { store: RecordStore } | { error: string } {
  const m = /^([a-z0-9]+):\/\/(.*)$/.exec(raw.trim());
  if (!m) return { error: RECORDS_USAGE };
  const [, scheme, rest0] = m as unknown as [string, string, string];
  const [rest, query = ""] = rest0.split("?", 2) as [string, string?];
  const q = new URLSearchParams(query);
  const bad = (why: string) => ({ error: `--records ${raw}: ${why}` });
  switch (scheme) {
    case "s3":
    case "gs": {
      const [bucket = "", ...more] = rest.split("/");
      if (!(scheme === "s3" ? S3_BUCKET : GCS_BUCKET).test(bucket)) return bad(`${bucket || "the bucket"} is not a bucket name.`);
      const p = prefixOf(more.join("/"));
      if ("error" in p) return bad(p.error);
      if ([...q.keys()].some((k) => k !== "region") || (scheme === "gs" && q.has("region"))) return bad("it takes no settings after ?" + (scheme === "s3" ? " but region." : "."));
      return { store: scheme === "s3" ? { kind: "s3", bucket, ...(q.get("region") ? { region: q.get("region")! } : {}), ...p } : { kind: "gcs", bucket, ...p } };
    }
    case "azblob": {
      const [account = "", container = "", ...more] = rest.split("/");
      if (!AZ_ACCOUNT.test(account)) return bad(`${account || "the storage account"} is not a storage account name (3 to 24 lowercase letters and digits).`);
      if (!AZ_CONTAINER.test(container)) return bad(`${container || "the container"} is not a container name.`);
      const group = q.get("resource_group") ?? "";
      if (!AZ_GROUP.test(group)) return bad("name the storage account's resource group: ?resource_group=<group>. The tool reads the account's settings through it.");
      const p = prefixOf(more.join("/"));
      if ("error" in p) return bad(p.error);
      return { store: { kind: "azurerm", account, container, resourceGroup: group, ...p } };
    }
    case "file": {
      const path = decodeURIComponent(rest.replace(/^localhost(?=\/)/, ""));
      const problem = localPathProblem(path);
      if (problem) return bad(problem);
      if (query) return bad("it takes no settings after ?.");
      return { store: { kind: "local", path: posix.normalize(path).replace(/\/+$/, "") } };
    }
    default:
      return { error: RECORDS_USAGE };
  }
}

/** The URL of a store, as --records takes it. */
export function recordsUrl(s: RecordStore): string {
  switch (s.kind) {
    case "s3":
      return `s3://${s.bucket}${s.prefix ? `/${s.prefix}` : ""}`;
    case "gcs":
      return `gs://${s.bucket}${s.prefix ? `/${s.prefix}` : ""}`;
    case "azurerm":
      return `azblob://${s.account}/${s.container}${s.prefix ? `/${s.prefix}` : ""}?resource_group=${s.resourceGroup}`;
    case "local":
      return `file://${s.path}`;
  }
}

/** Where two stores are the same declaration: the same kind and bucket, container or path (a prefix splits keys, not the store). Two folders' local stores are two folders all the same: {@link localStoreReads} names a read between them. */
export function sameStore(a: RecordStore, b: RecordStore): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "s3":
    case "gcs":
      return a.bucket === (b as typeof a).bucket;
    case "azurerm":
      return a.account === (b as typeof a).account && a.container === (b as typeof a).container;
    case "local":
      return a.path === (b as typeof a).path;
  }
}

/**
 * The record_store block for one folder. `region` is the S3 bucket's region
 * (the URL may carry its own); `estate` is the folder's estate name, "" for a
 * folder deployed more than once (each deployment's run names its own), which
 * takes no prefix.
 */
export function recordStoreLines(s: RecordStore, region: string, estate: string): string[] {
  const kp = "prefix" in s && s.prefix && estate ? [`  key_prefix = "${s.prefix}/${estate}"`] : [];
  switch (s.kind) {
    case "s3":
      return ['record_store "s3" {', `  bucket = "${s.bucket}"`, `  region = "${s.region ?? region}"`, ...kp, "}"];
    case "gcs":
      return ['record_store "gcs" {', `  bucket = "${s.bucket}"`, ...kp, "}"];
    case "azurerm":
      return ['record_store "azurerm" {', `  storage_account_name = "${s.account}"`, `  container_name       = "${s.container}"`, `  resource_group_name  = "${s.resourceGroup}"`, ...kp, "}"];
    case "local":
      return ['record_store "local" {', `  path = "${s.path}"`, "}"];
  }
}

const attr = (body: string, name: string): string | undefined => new RegExp(`^\\s*${name}\\s*=\\s*"([^"]*)"`, "m").exec(body)?.[1];

/** The store an estate file names, read with a pattern (no HCL is parsed); undefined when it names none behold can read. */
export function storeOfEstateFile(text: string): RecordStore | undefined {
  const m = /^\s*record_store\s+"([a-z0-9]+)"\s*\{([\s\S]*?)^\s*\}/m.exec(text);
  if (!m) return undefined;
  const [, kind, body] = m as unknown as [string, string, string];
  const prefix = attr(body, "key_prefix");
  const p = prefix ? { prefix } : {};
  switch (kind) {
    case "s3":
      return attr(body, "bucket") ? { kind: "s3", bucket: attr(body, "bucket")!, ...(attr(body, "region") ? { region: attr(body, "region")! } : {}), ...p } : undefined;
    case "gcs":
      return attr(body, "bucket") ? { kind: "gcs", bucket: attr(body, "bucket")!, ...p } : undefined;
    case "azurerm":
      return attr(body, "storage_account_name") && attr(body, "container_name") ? { kind: "azurerm", account: attr(body, "storage_account_name")!, container: attr(body, "container_name")!, resourceGroup: attr(body, "resource_group_name") ?? "", ...p } : undefined;
    case "local":
      return attr(body, "path") ? { kind: "local", path: attr(body, "path")! } : undefined;
    default:
      return undefined;
  }
}

/** A read between two folders whose records would land in different stores. */
export interface StoreSplit {
  reader: string;
  upstream: string;
  readerStore: string;
  upstreamStore: string;
}

/**
 * Each pair of folders joined by a read whose stores differ. `storeOf` is a
 * folder's store: the one its estate file names, else the one about to be
 * written; undefined when neither is known yet (nothing to compare).
 */
export function storeSplits(reads: readonly { reader: string; upstream: string }[], storeOf: (dir: string) => RecordStore | undefined): StoreSplit[] {
  const out: StoreSplit[] = [];
  for (const r of reads) {
    if (!r.upstream || r.upstream === r.reader) continue;
    const a = storeOf(r.reader);
    const b = storeOf(r.upstream);
    if (!a || !b || sameStore(a, b)) continue;
    if (out.some((x) => x.reader === r.reader && x.upstream === r.upstream)) continue;
    out.push({ reader: r.reader, upstream: r.upstream, readerStore: recordsUrl(a), upstreamStore: recordsUrl(b) });
  }
  return out;
}

/** What the command needs of its session for the store check: the names src/cold-start-cli.ts's Session has. */
export interface RecordsSession {
  o: { records?: string; bucket?: string; bucketRegion?: string };
  /** The guide's kept state: --records given on an earlier run stays in its inputs. */
  state?: { inputs?: { records?: string } };
  F: { roots?: { roots?: { dir: string; estateFile?: { text?: string } | null; reads?: { upstream?: string }[] }[] } };
}

/** The --records URL of this run, else the one an earlier run kept. */
export const recordsGiven = (s: RecordsSession): string => s.o.records || s.state?.inputs?.records || "";

/** The store the move writes into every folder: --records, else --bucket as S3. */
export function chosenStore(s: RecordsSession): RecordStore | undefined {
  const records = recordsGiven(s);
  if (records) {
    const p = parseRecordsUrl(records);
    return "store" in p ? p.store : undefined;
  }
  return s.o.bucket ? { kind: "s3", bucket: s.o.bucket, ...(s.o.bucketRegion ? { region: s.o.bucketRegion } : {}) } : undefined;
}

/** Whether the store is S3, whose bucket the tool checks before anything is written (live-bucket). Other stores are checked by the tool on first contact. */
export const checksBucket = (s: RecordsSession): boolean => (chosenStore(s)?.kind ?? "s3") === "s3";

/**
 * Before any write: each pair of folders joined by a read whose stores would
 * differ, as one hold naming both folders and both stores. A folder's store
 * is its estate file's, else the one about to be written.
 */
export function storesHold(s: RecordsSession): { code: string; text: string; detail: string[]; choices: never[]; flag: string; stores: StoreSplit[] } | undefined {
  const roots = s.F.roots?.roots ?? [];
  const chosen = chosenStore(s);
  const storeOf = (dir: string) => {
    const r = roots.find((x) => x.dir === dir);
    return (r?.estateFile?.text ? storeOfEstateFile(r.estateFile.text) : undefined) ?? chosen;
  };
  const reads = roots.flatMap((r) => (r.reads ?? []).map((x) => ({ reader: r.dir, upstream: x.upstream ?? "" })));
  const splits = storeSplits(reads, storeOf);
  if (!splits.length) return undefined;
  const first = splits[0]!;
  return {
    code: `records-store.${first.reader}`,
    text: `${first.reader} reads ${first.upstream}, and their records would be in different stores: ${first.reader} in ${first.readerStore}, ${first.upstream} in ${first.upstreamStore}.`,
    detail: [...splits.slice(1).map((x) => `${x.reader} reads ${x.upstream}: ${x.readerStore} and ${x.upstreamStore}.`), "A read takes the other folder's published outputs from its store, so both keep their records in one. Name that store with --records, or change the estate file that names the other, then run behold cold-start again."],
    choices: [],
    flag: `--records ${first.upstreamStore}`,
    stores: splits,
  };
}

/** The sentence for a read between folders under a local store: the stores they can share. */
export const localReadsText = (reader: string, upstream: string): string =>
  `${reader} reads ${upstream}'s outputs, and a file:// store keeps each folder's records inside that folder, so give the two a store they share: --records ${SHARED_STORES}.`;

/**
 * At the flag, before any work: the first read between two folders when
 * --records names a local store. The tool answers a read of another folder's
 * outputs from the reader's own store, and a local store is the reader's own
 * folder.
 */
export function localStoreReads(s: RecordsSession): { reader: string; upstream: string; text: string } | undefined {
  if (chosenStore(s)?.kind !== "local") return undefined;
  for (const r of s.F.roots?.roots ?? []) {
    const up = (r.reads ?? []).map((x) => x.upstream ?? "").find((u) => u && u !== r.dir);
    if (up) return { reader: r.dir, upstream: up, text: localReadsText(r.dir, up) };
  }
  return undefined;
}
