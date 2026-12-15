/**
 * behold#1273: the cold-start guide runs the steps it may run.
 *
 * The person in a cold start has a repository of Terraform folders, live
 * resources in an AWS account, credentials, and no state. The guide
 * (web/cold-start-steps.js) lists the account, checks each folder, pairs each
 * declared resource with the live one, and then offers two endings: get the
 * state back with terraform, or move to a new backend on the tool that marks
 * resources (choudoufu). behold starts the tool itself for every step that
 * only reads, or writes files on this computer, on a button, folder by folder,
 * with the output shown as it comes:
 *
 *   list      behold index aws --account <id> --regions <r>      reads the account into behold's own store
 *   check     <engine> live-check -json .                          a folder: what it still asks of the hosted platform
 *   logpairs  <engine> live-import -pairs-from=<log>               a folder: pairs read from an old log
 *   pair      <engine> live-import -pair-out=pairs.jsonl -index-store=<store> -json   a folder: pairs from the listing
 *   get the state back:
 *   imports   <engine> live-import -ids=pairs.jsonl -imports-out=imports.tf           a folder: import blocks from the pairs
 *   tfinit    terraform init -input=false -no-color                a folder, after the person confirms the backend edit
 *   tfplan    terraform plan -input=false -no-color -lock=false    a folder: should read N to import, 0 to add, change, destroy
 *   move to a new backend:
 *   install   (behold) fetch the engine release, check it, unpack it
 *   bucket    <engine> live-bucket -bucket=<b> -region=<r> -json    reads the records bucket's settings
 *   init      <engine> init -input=false -no-color                  a folder
 *   dryrun    <engine> live-import -no-color -ids=pairs.jsonl -json a folder: what an approval would write
 *   relist    behold index aws ... again
 *
 * and three writes of a local file, each its own route: a folder's estate
 * file (move to a new backend; never over one that is there), one hand line in
 * a folder's pairs.jsonl, and the edit that replaces a folder's `cloud` block
 * with the backend the person chose (shown as a diff first, written only from
 * the file it was shown from: src/cold-start-backend.ts).
 *
 * The person runs `terraform apply` (get the state back) or the engine's
 * `live-import -ids=pairs.jsonl -approve` (move to a new backend) themselves:
 * those are the only cloud writes, and the guide prints their lines and has
 * no button for them.
 *
 * THE HARD LINE. behold writes nothing to the cloud and approves nothing. It
 * is enforced by shape:
 *
 *  - The browser sends a run id, a root and the values a person types. The
 *    server looks the id up in {@link COLD_START_RUN_TABLE}, checks the root
 *    against the roots it found itself and each value against its pattern,
 *    and builds the argv. No command string or flag comes from a request; a
 *    body with any other key is refused.
 *  - The table has no `-approve`, apply, commit or push entry, and terraform
 *    plans with `-lock=false` so not even a lock is written.
 *    src/cold-start-run.test.ts pins its contents, so adding one fails.
 *  - Every child is started with `spawn` and an argv array, never a shell.
 *  - The routes sit behind the request guard every write has
 *    (src/request-guard.ts), take only a JSON body, and are refused on a
 *    public serve and in preview.
 *
 * WHICH ENGINE. `CHOUDOUFU_BIN` when set (a local build), else `choudoufu` on
 * PATH (an older one than ENGINE_VERSION gives way to the installed one), else the release behold put in its data directory with `install`
 * (`$XDG_DATA_HOME/behold/engine/choudoufu-<version>/choudoufu`, else under
 * ~/.local/share), fetched from the release page the same way terragucci's
 * `install choudoufu` does: `choudoufu_v<version>_<os>_<arch>.tar.gz`, checked
 * against the release's SHA256SUMS before it is unpacked.
 *
 * WHERE IT RUNS. In the project directory, or the root for a per-root run,
 * with the environment behold was started with, one run at a time per
 * project, in a process group of its own so a cancel stops all of it.
 *
 * WHAT IS KEPT. Each run's latest record, its output and its stdout are kept
 * in behold's cache keyed by project (`<cache>/cold-start/<key>/`), never in
 * the project. A serve that restarts and finds a record still marked running
 * stops what is left of it and marks it interrupted.
 *
 * Routes:
 *
 *   GET  /api/cold-start/runs                     the table, the engine, each run's latest record
 *   GET  /api/cold-start/roots                    per root: estate file, pairs file, last check and dry run
 *   GET  /api/cold-start/check?run=&root=&...     what a run needs, checked now
 *   GET  /api/cold-start/log?run=&root=&from=     a run's record and output from a byte offset
 *   POST /api/cold-start/run                      {run, root?, inputs}: start one; 202 with the record
 *   POST /api/cold-start/cancel                   {run, root?}: stop the running one
 *   POST /api/cold-start/estate-file              {root, inputs}: write the root's estate file (never over one)
 *   POST /api/cold-start/pair-line                {root, line}: add one hand line to the root's pairs.jsonl
 */
import { spawn as nodeSpawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { accessSync, appendFileSync, chmodSync, closeSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import type { Context, Hono } from "hono";
import { hostedFindings, rootsOf } from "./cold-start.ts";
import { KEPT_MARK, keptValueEdits, generatedBlocks, maskSecretImportIds, addValueImport, retireValueImports, valueSites, solveTemplate, siteWords, secretId, valueImportsFile } from "./cold-start-values.ts";
import { valueProvider } from "./cold-start-backend.ts";
import { applyBackendEdit, applyRemoteStateEdit, backendEdit, editSha, findBackendBlock, hostedJsonFile, lineDiff, ignoreChangesEdit, argumentValueEdit, ignoredNow, removeIgnoreEdit, unfinishedOps, commonStem, oldServiceHits, outputNames, outsideResources, moduleCalls, localModuleDirs, setAsideEdit, keepReadersPlan, instanceAsideEdit, instanceReaders, readsOnlyForOrder, dropDependsOnEdit, putBackEdit, SET_ASIDE_MARK, sensitiveVariables, tfvarsSetting, planSecrets, type OldServiceHit, moduleCopyTargets, moduleSubdir, moduleSourceEdit, registryName, remoteModules, valuesEdit, versionNotes, writeFileEdit, type FileEdit, cloudWorkspaceName, deploymentHint, findCloudBlock, localStatePath, planSummary, readPlanJson, remoteReads, sensitiveChanged, SENSITIVE_CHANGED, SENSITIVE_MASK, remoteStateEdit, stateKey, supportsLockfile, updatesFromText, upstreamCandidates, type StatePlace, type PlanValues } from "./cold-start-backend.ts";
// @ts-expect-error plain browser ESM: the old backend's follow-ups, the same words the guide says
import { bucketObjects, CASE_BLIND_IDS, LOCK_CREATED_BY, LOCK_REWRITTEN_BY, chdirLine, everyRunOnly, oldBackendSteps, ownershipOf } from "../web/cold-start-steps.js";
import { applyEstateOutputsEdit, enginePlanRead, estateOutputsEdit, publishedOutputs, publishedValues } from "./cold-start-outputs.ts";
import { userIndexDir } from "./graph-db/sources.ts";
import { awsCredentialSource, tfFiles } from "./index-defaults.ts";
import { beholdCacheDir, layoutKey } from "./layout.ts";
import { proxyFetch } from "./proxy-fetch.ts";
import { localReadsText, parseRecordsUrl, recordStoreLines, recordsUrl, storeOfEstateFile, storeSplits, type RecordStore } from "./cold-start-records.ts";
import { KUBE_EXEC_ENV } from "./behold-index.ts";
import { estateFamilies, reportNouns, listingTokenEnv, providerSignInEnv, TOKEN_COMMANDS, toolOnPath, ENGINE_AWS_ONLY, FAMILIES, FAMILY_TOKENS, FAMILY_WORDS, engineTakesIndexScope, familyListArgv, folderFamilies, isFamily, lacksIndexScope, mergePairingReports, pairStages, providersOfFamily, type Family } from "./cold-start-providers.ts";

// ---------------------------------------------------------------------------
// The values a person types. The same patterns as web/cold-start-steps.js;
// src/cold-start-run.test.ts checks the two agree.
// ---------------------------------------------------------------------------

export const ACCOUNT = /^\d{12}$/;
export const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d$/;
export const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
/** The marker grammar a name must fit: it goes on every resource as a tag. */
export const ESTATE = /^[a-z][a-z0-9-]{0,127}$/;

export interface RunInputs {
  account: string;
  regions: string[];
  bucket: string;
  /** The region the records bucket is in. */
  bucketRegion: string;
  /** The root's name on its markers (estate file). */
  estate: string;
  /** An old log to read pairs from: an existing file, absolute after checking. */
  log: string;
  /** Get the state back: where it will live, "s3" or "local". */
  stateWhere: "" | "s3" | "local";
  stateBucket: string;
  /** The key prefix in that bucket; each folder's state goes under `<prefix>/<folder>/terraform.tfstate`. */
  statePrefix: string;
  stateRegion: string;
  /** A folder deployed more than once: the deployment this run is for, "" for the folder's one deployment. */
  deployment: string;
  /** The deployment's variables file, relative to the folder; checked to be a file in it. */
  varFile: string;
  /** Values typed for the deployment, one `name=value` per line; kept in behold's cache and passed as a variables file. */
  vars: string;
  /** For several deployments, how each keeps its own state: a key each (the default) or terraform's workspaces. */
  stateLayout: "" | "keys" | "workspaces";
  /**
   * Values the person keeps out of every file: a variable's name to its
   * value. Each goes to the run as TF_VAR_<name> in its environment and
   * nowhere else: never into the run's record, its line, a file or a log.
   */
  secrets: Record<string, string>;
  /** Of `secrets`, the names whose values are masked in output: absent, every one is. */
  masked?: string[];
  /** Secret ids by the environment variable a pairs line's value_from names: an engine run's environment only, never a file. */
  pairValues?: Record<string, string>;
  /** Variables given an empty value on purpose: every reader of them is left out of the recovery. Each goes to the run as TF_VAR_<name>="". */
  blank?: string[];
  /**
   * A listing of another family than AWS (src/cold-start-providers.ts): the
   * family, and its scope as behold settled it from the code. Absent for AWS,
   * whose account and regions are above.
   */
  family?: Family;
  /** Kubernetes: the kubeconfig file (absolute) and the context the listing reads. */
  kubeconfig?: string;
  context?: string;
  /** Azure: the subscription. Google: the project. */
  scopeId?: string;
  /**
   * Where the records go, as `--records` named it (src/cold-start-records.ts):
   * s3://, gs://, azblob:// or file://. Absent, the records bucket above is
   * the S3 store, as before.
   */
  records?: string;
}

export type InputField = "account" | "regions" | "bucket" | "bucketRegion" | "estate" | "log" | "stateWhere" | "stateBucket" | "statePrefix" | "stateRegion" | "deployment" | "varFile" | "vars" | "stateLayout" | "secrets" | "family" | "kubeconfig" | "context" | "scopeId" | "records" | "pairValues";

/** A kubeconfig context's name, and an Azure subscription or Google project id. */
export const CONTEXT = /^[A-Za-z0-9@._:\/-]{1,253}$/;
export const SCOPE_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/** A variable's name, as a TF_VAR_ suffix and a key in a variables file. */
export const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,127}$/;

/** A deployment's name: it goes into file names and a state key. */
export const DEPLOYMENT = /^[a-z0-9][a-z0-9_-]{0,62}$/;
/** A variables file, relative to the folder: no `..`, no leading slash. */
export const VAR_FILE = /^(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const VAR_LINE = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.*?)\s*$/;

/** Typed values as one object, or the first line that is not `name=value`. */
export function parseVars(text: string): { vars: Record<string, string> } | { problem: string } {
  const vars: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const m = VAR_LINE.exec(line);
    if (!m) return { problem: `"${line.trim().slice(0, 60)}" is not name=value.` };
    vars[m[1]!] = m[2]!.replace(/^"(.*)"$/, "$1");
  }
  return { vars };
}

/** What a stored form shows for a typed value of a sensitive variable. A run never takes it for a value. */
export const SECRET_SHOWN = "(secret)";

/**
 * Typed `name = value` lines split by a set of secret names: the secrets held
 * apart, the rest as typed. A line whose value is {@link SECRET_SHOWN} is
 * dropped: the variable is unset, and the run that needs it asks again.
 */
export function splitTypedVars(text: string, secret: ReadonlySet<string>): { vars: string; secrets: Record<string, string> } {
  const secrets: Record<string, string> = {};
  const keep: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = VAR_LINE.exec(line);
    const value = m ? m[2]!.replace(/^"(.*)"$/, "$1") : "";
    if (m && value === SECRET_SHOWN) continue;
    if (m && secret.has(m[1]!)) secrets[m[1]!] = value;
    else keep.push(line);
  }
  return { vars: keep.join("\n"), secrets };
}

/**
 * A stored form (web/cold-start-handoff.js) with each deployment's typed value
 * of a sensitive variable shown as {@link SECRET_SHOWN}: the same rule as a
 * secret --var. The terminal holds the value in memory; a run without it asks
 * for it again.
 */
export function dropTypedSecrets(form: string, project: string): string {
  let v: { deployments?: Record<string, { list?: Array<{ vars?: unknown }> }> };
  try {
    v = JSON.parse(form);
  } catch {
    return form;
  }
  if (!v || typeof v !== "object" || !v.deployments || typeof v.deployments !== "object") return form;
  for (const [root, d] of Object.entries(v.deployments)) {
    const list = d && Array.isArray(d.list) ? d.list : [];
    if (!list.some((x) => x && typeof x.vars === "string" && x.vars.trim())) continue;
    const secret = new Set(sensitiveVariables(join(project, root)).map((x) => x.name));
    for (const x of list)
      if (x && typeof x.vars === "string")
        x.vars = x.vars
          .split(/\r?\n/)
          .map((line) => {
            const m = VAR_LINE.exec(line);
            return m && secret.has(m[1]!) ? `${m[1]} = "${SECRET_SHOWN}"` : line;
          })
          .join("\n");
  }
  return JSON.stringify(v);
}

/** A key prefix: path segments of letters, digits, dots, dashes and underscores, no `..`. */
export const PREFIX = /^(?!.*(^|\/)\.\.?(\/|$))[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

export interface InputProblem {
  field: InputField;
  text: string;
}

/** The values from a request, each checked against its pattern; `projectDir` resolves a relative log path. */
export function parseInputs(raw: unknown, projectDir = "."): { inputs: RunInputs; problems: InputProblem[] } {
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === "string" ? (r[k] as string).trim() : "");
  const problems: InputProblem[] = [];
  const account = str("account");
  if (account && !ACCOUNT.test(account)) problems.push({ field: "account", text: "An AWS account id is twelve digits." });
  const regions = str("regions").split(/[\s,]+/).filter(Boolean);
  if (regions.length && !regions.every((x) => REGION.test(x))) problems.push({ field: "regions", text: "Regions are names like us-east-1, separated by commas." });
  const bucket = str("bucket").replace(/^s3:\/\//, "").replace(/\/+$/, "");
  if (bucket && !BUCKET.test(bucket)) problems.push({ field: "bucket", text: "A bucket name is 3 to 63 lowercase letters, digits, dots and hyphens." });
  const bucketRegion = str("bucketRegion");
  if (bucketRegion && !REGION.test(bucketRegion)) problems.push({ field: "bucketRegion", text: "A region is a name like us-east-1." });
  const estate = str("estate");
  if (estate && !ESTATE.test(estate)) problems.push({ field: "estate", text: "A name starts with a lowercase letter and has only lowercase letters, digits and hyphens." });
  let log = str("log");
  if (log) {
    const abs = isAbsolute(log) ? log : resolve(projectDir, log);
    let ok = false;
    try {
      ok = statSync(abs).isFile() && !/[\r\n]/.test(abs);
    } catch {
      ok = false;
    }
    if (ok) log = abs;
    else problems.push({ field: "log", text: `No file at ${abs}.` });
  }
  const stateWhereRaw = str("stateWhere");
  const stateWhere = stateWhereRaw === "s3" || stateWhereRaw === "local" ? stateWhereRaw : "";
  if (stateWhereRaw && !stateWhere) problems.push({ field: "stateWhere", text: "The state lives in an S3 bucket or in a local file." });
  const stateBucket = str("stateBucket").replace(/^s3:\/\//, "").replace(/\/+$/, "");
  if (stateBucket && !BUCKET.test(stateBucket)) problems.push({ field: "stateBucket", text: "A bucket name is 3 to 63 lowercase letters, digits, dots and hyphens." });
  const statePrefix = str("statePrefix").replace(/^\/+|\/+$/g, "");
  if (statePrefix && !PREFIX.test(statePrefix)) problems.push({ field: "statePrefix", text: "A key prefix is letters, digits, dots, dashes and underscores, with / between parts." });
  // A bucket whose own region behold read names that region, whatever was given.
  const stateRegion = (stateWhere === "s3" && BUCKET_REGIONS.get(stateBucket)) || str("stateRegion");
  if (stateRegion && !REGION.test(stateRegion)) problems.push({ field: "stateRegion", text: "A region is a name like us-east-1." });
  const deployment = str("deployment");
  if (deployment && !DEPLOYMENT.test(deployment)) problems.push({ field: "deployment", text: "A deployment's name is lowercase letters, digits, dashes and underscores, like prod." });
  const varFile = str("varFile").replace(/^\.\//, "");
  if (varFile && !VAR_FILE.test(varFile)) problems.push({ field: "varFile", text: "Name a variables file inside the folder, like prod.tfvars." });
  const vars = typeof r.vars === "string" ? (r.vars as string) : "";
  if (vars) {
    const v = parseVars(vars);
    if ("problem" in v) problems.push({ field: "vars", text: `Type one value per line, as name=value. ${v.problem}` });
  }
  const layoutRaw = str("stateLayout");
  const stateLayout = layoutRaw === "keys" || layoutRaw === "workspaces" ? layoutRaw : "";
  if (layoutRaw && !stateLayout) problems.push({ field: "stateLayout", text: "Each deployment keeps its state under its own key, or in a workspace." });
  const secrets: Record<string, string> = {};
  if (r.secrets !== undefined) {
    const raw = r.secrets;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) problems.push({ field: "secrets", text: "Secret values go as name and value." });
    else
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!VAR_NAME.test(k) || typeof v !== "string" || v.length > 4096) {
          problems.push({ field: "secrets", text: `A secret value for ${VAR_NAME.test(k) ? k : "a variable"} is not a text of up to 4096 characters.` });
          break;
        }
        if (v) secrets[k] = v;
      }
  }
  const masked = Array.isArray(r.masked) ? (r.masked as unknown[]).filter((x): x is string => typeof x === "string" && VAR_NAME.test(x)) : undefined;
  // Secret ids a pairs line names by value_from env:<NAME>: handed to the engine's run in its environment, never written.
  const pairValues: Record<string, string> = {};
  if (r.pairValues !== undefined) {
    const raw = r.pairValues;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) problems.push({ field: "pairValues", text: "Secret ids go as name and value." });
    else
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || typeof v !== "string" || !v || v.length > 4096) {
          problems.push({ field: "pairValues", text: "A secret id is a text of up to 4096 characters under a name of letters, digits and underscores." });
          break;
        }
        pairValues[k] = v;
      }
  }
  const blank = Array.isArray(r.blank) ? (r.blank as unknown[]).filter((x): x is string => typeof x === "string" && VAR_NAME.test(x)) : undefined;
  // Another family's listing: its family and scope, each of its shape.
  const familyRaw = str("family");
  const family = isFamily(familyRaw) && familyRaw !== "aws" ? familyRaw : undefined;
  if (familyRaw && !isFamily(familyRaw)) problems.push({ field: "family", text: `A listing is of ${FAMILIES.join(", ")}.` });
  const kubeconfig = str("kubeconfig");
  // An EKS cluster's connection is built in memory by behold index (eks://<region>/<name>): no file.
  const eksConn = /^eks:\/\/[a-z0-9-]+\/[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(kubeconfig);
  if (kubeconfig && !eksConn && !(isAbsolute(kubeconfig) && !/[\r\n]/.test(kubeconfig))) problems.push({ field: "kubeconfig", text: "A kubeconfig is a file, named by its full path, or an EKS cluster as eks://<region>/<name>." });
  const context = str("context");
  if (context && !CONTEXT.test(context)) problems.push({ field: "context", text: "A context's name is letters, digits and . _ : / @ -." });
  const scopeId = str("scopeId");
  if (scopeId && !SCOPE_ID.test(scopeId)) problems.push({ field: "scopeId", text: "A subscription or project id is letters, digits and . _ : -." });
  const recordsRaw = str("records");
  const records = recordsRaw ? parseRecordsUrl(recordsRaw) : undefined;
  if (records && "error" in records) problems.push({ field: "records", text: records.error });
  const bad = new Set(problems.map((p) => p.field));
  const recordsInputs = records && "store" in records ? { records: recordsUrl(records.store) } : {};
  const familyInputs = family ? { family, ...(kubeconfig && !bad.has("kubeconfig") ? { kubeconfig } : {}), ...(context && !bad.has("context") ? { context } : {}), ...(scopeId && !bad.has("scopeId") ? { scopeId } : {}) } : {};
  return {
    inputs: {
      ...familyInputs,
      ...recordsInputs,
      account: bad.has("account") ? "" : account,
      regions: bad.has("regions") ? [] : regions,
      bucket: bad.has("bucket") ? "" : bucket,
      bucketRegion: bad.has("bucketRegion") ? "" : bucketRegion,
      estate: bad.has("estate") ? "" : estate,
      log: bad.has("log") ? "" : log,
      stateWhere: bad.has("stateWhere") ? "" : stateWhere,
      stateBucket: bad.has("stateBucket") ? "" : stateBucket,
      statePrefix: bad.has("statePrefix") ? "" : statePrefix,
      stateRegion: bad.has("stateRegion") ? "" : stateRegion,
      deployment: bad.has("deployment") ? "" : deployment,
      varFile: bad.has("varFile") ? "" : varFile,
      vars: bad.has("vars") ? "" : vars,
      stateLayout: bad.has("stateLayout") ? "" : stateLayout,
      secrets: bad.has("secrets") ? {} : secrets,
      ...(masked ? { masked } : {}),
      ...(blank && blank.length ? { blank } : {}),
      ...(Object.keys(pairValues).length && !bad.has("pairValues") ? { pairValues } : {}),
    },
    problems,
  };
}

// ---------------------------------------------------------------------------
// THE TABLE. Every command behold may start for the wizard. Nothing else.
// ---------------------------------------------------------------------------

export type RunId = "list" | "check" | "logpairs" | "pair" | "imports" | "pairimports" | "tfinit" | "tfplan" | "tfshow" | "install" | "bucket" | "init" | "dryrun" | "releasedry" | "outputs" | "outputsplan" | "relist" | "audit" | "auditreport" | "generate";
export type Tool = "behold" | "engine" | "terraform" | "fetch" | "chant";

/** What an argv may use besides the typed values: worked out by behold. */
export interface ArgvContext {
  /** The listing store's root (the directory holding index/). */
  store: string;
  /** The unit's own files and flags, worked out by {@link unitOf}; the folder's defaults when absent. */
  unit?: UnitFiles;
}

/** One folder, or one deployment of a folder: its files in the folder, and the flags its runs take. */
export interface UnitFiles {
  /** The pairs file: `pairs.jsonl`, or `<deployment>.pairs.jsonl`. */
  pairs: string;
  /** The import blocks: `imports.tf`, or `imports.<deployment>.tf`. */
  imports: string;
  /** The saved plan, held outside behold's cache (heldPlanFile). */
  planFile: string;
  /** `-var-file=` for the deployment's variables, when it has any. */
  vars: string[];
  /** `-estate=<name>` for a deployment's own marker name, when it has one. */
  estate: string[];
  /** For `terraform init` of a deployment with its own key: `-reconfigure` and its backend config file. */
  backendConfig: string[];
  /** A deployment's backend config file in the folder (`<deployment>.tfbackend`): its name and settings. The guide writes it before init. */
  backendFile?: { name: string; settings: Record<string, string> };
  /** Where terraform's generator writes code: a fresh file in behold's cache for each run. */
  generatedOut?: string;
}

const DEFAULT_UNIT: UnitFiles = { pairs: "pairs.jsonl", imports: "imports.tf", planFile: "<cache>/plan.tfplan", vars: [], estate: [], backendConfig: [] };
const u = (ctx: ArgvContext) => ctx.unit ?? DEFAULT_UNIT;

export interface RunEntry {
  id: RunId;
  /** The wizard step it belongs to (web/cold-start-steps.js COLD_START_STEPS ids). */
  step: "list" | "check" | "pair" | "choose" | "done";
  /** For a step-5 run, the ending it belongs to: "state" (get the state back) or "stateless" (move to a new backend). */
  ending?: "state" | "stateless";
  tool: Tool;
  /** Runs in one root, named in the request and checked against the roots behold found. */
  perRoot: boolean;
  needs: readonly InputField[];
  /** Built here from checked values; never from a request. */
  argv: (v: RunInputs, ctx: ArgvContext) => string[];
  /** What it touches, in one line, said before it runs. */
  effect: string;
  cloud: "read" | "none";
  /** Files it writes in the project, said before it runs; empty when none. */
  projectFiles: string;
  /** What running it again does, in one line. */
  again: string;
  /** The files in the folder it may write, for the list of what the guide wrote. */
  writes: (unit: UnitFiles) => string[];
  /** Its stdout is one JSON document: the run counts as done when that document is there, whatever the exit code. */
  json: boolean;
  timeoutMs: number;
  slowMs: number;
  /**
   * The engine needs the folder's modules and providers to read its code. A
   * unit whose engine data home is empty is prepared first, in the same run,
   * with {@link PREPARE_ARGV}: they go in behold's cache, and the folder's
   * cloud block is left alone.
   */
  prepare?: boolean;
}

/** How a run with `prepare` readies a unit the engine has not read yet: modules and providers only, no backend. */
export const PREPARE_ARGV: readonly string[] = Object.freeze(["init", "-backend=false", "-input=false", "-no-color"]);

/**
 * The newest plan read of each unit, whole, in this process's memory only:
 * the copy on disk is masked. Never written, never logged.
 */
const livePlans = new Map<string, string>();
const livePlanKey = (project: string, root: string, deployment: string) => `${resolve(project)}\u0000${root}\u0000${deployment}`;

/**
 * One init at a time per plugin cache: each waits for the one before it in
 * this process, then for any other behold process through a lock file in the
 * cache ({@link initFileLock}). terraform documents the cache as unsafe for
 * two inits at once.
 */
const initTurns = new Map<string, Promise<void>>();
export function initTurn(cache: string): Promise<() => void> {
  const before = initTurns.get(cache) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((done) => (release = done));
  const chain = before.then(() => mine);
  initTurns.set(cache, chain);
  void chain.then(() => {
    if (initTurns.get(cache) === chain) initTurns.delete(cache);
  });
  return before.then(async () => {
    const unlock = await initFileLock(cache);
    let once = false;
    return () => {
      if (!once) (once = true), unlock(), release();
    };
  });
}

/** The lock file another behold process's init holds in the plugin cache. */
export const INIT_LOCK_FILE = ".behold-init.lock";
/** A holder older than this is taken over, and a wait this long ends: an init that downloads providers fits well inside it. */
export const INIT_LOCK_STALE_MS = 15 * 60_000;

/** Whether a lock file's holder is gone: a process on this host that no longer runs, or a lock older than the stale age. */
function initLockStale(path: string, now: number): boolean {
  try {
    const age = now - statSync(path).mtimeMs;
    if (age > INIT_LOCK_STALE_MS) return true;
    const h = JSON.parse(readFileSync(path, "utf8")) as { pid?: unknown; host?: unknown };
    if (h.host !== hostname() || typeof h.pid !== "number") return false;
    try {
      process.kill(h.pid, 0);
      return false;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ESRCH";
    }
  } catch {
    // half written by its holder, or gone already: wait for the next look
    return false;
  }
}

/**
 * Wait for, then hold, the plugin cache's init lock across processes. A
 * cache behold cannot write in is not locked. Past the stale age the init
 * runs anyway: a slow init is better than a stuck guide. Answers the release.
 */
export async function initFileLock(cache: string, pollMs = 250): Promise<() => void> {
  const path = join(cache, INIT_LOCK_FILE);
  const until = Date.now() + INIT_LOCK_STALE_MS;
  for (;;) {
    try {
      mkdirSync(cache, { recursive: true, mode: 0o700 });
      const fd = openSync(path, "wx", 0o600);
      try {
        writeFileSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), at: new Date().toISOString() }));
      } finally {
        closeSync(fd);
      }
      return () => {
        try {
          if ((JSON.parse(readFileSync(path, "utf8")) as { pid?: unknown }).pid === process.pid) unlinkSync(path);
        } catch {
          // taken over, or gone
        }
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") return () => undefined;
    }
    if (initLockStale(path, Date.now())) {
      try {
        unlinkSync(path);
      } catch {
        // another waiter took it over first
      }
      continue;
    }
    if (Date.now() > until) return () => undefined;
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

/** The engine release behold fetches when none is in place. */
export const ENGINE_VERSION = "0.39.0";
export const ENGINE_RELEASES = "https://github.com/INTENTIUS/choudoufu/releases/download";

/**
 * The substrates the listing read (as "aws"), from the listing runs' own
 * lines, each with the provider names whose objects its listing holds
 * (kubernetes; azure's azurerm; gcp's google and google-beta).
 */
export function listedScopes(lines: readonly (string | undefined)[]): string[] {
  const subs = [...new Set(lines.map((l) => /\bindex\s+([a-z][a-z0-9-]*)\b/.exec(l ?? "")?.[1]).filter((x): x is string => !!x))];
  return [...new Set(subs.flatMap((f) => [f, ...providersOfFamily(f)]))];
}

export interface OutsideResource {
  address: string;
  provider: string;
  course: "hand" | "set-aside" | "open";
  /** The kept resources and outputs that read it: then it cannot be set aside. */
  referencedBy: string[];
  /** The provider's import id form, when the engine could state it. */
  importId?: string;
  /** For one set aside: the file, in its folder, whose block the guide commented out. */
  file?: string;
}

/**
 * A unit's resources of providers the listing does not cover: from the code,
 * the ones set aside (by the guide's marker), the engine's report where it
 * names them, and the hand lines of the pairs file.
 */
export function outsideOf(dir: string, scopes: readonly string[], pairsText: string, report: unknown): OutsideResource[] {
  const lines = pairsText
    .split(/\r?\n/)
    .filter((l) => isPairsLine(l))
    .map((l) => JSON.parse(l) as { address: string; from?: string });
  const hand = new Set(lines.filter((l) => l.from === "hand").map((l) => l.address));
  const fromEngine = new Map<string, { provider?: string; import_id?: string }>();
  const r = report as { outside_listing?: Array<{ address?: string; provider?: string; import_id?: string }>; not_listed?: Array<{ addresses?: string[] }>; unpaired?: Array<{ address?: string; status?: string }> } | undefined;
  for (const x of r?.outside_listing ?? []) if (x.address) fromEngine.set(x.address, x);
  // What the engine settled is not outside: a resource it matched (a generated value found in a matched one), or one it files under a type with no cloud object.
  const settled = new Set<string>(lines.filter((l) => l.from !== "hand").map((l) => l.address));
  for (const g of r?.not_listed ?? []) for (const a of g.addresses ?? []) settled.add(a);
  // The same in the report's newer form: an unpaired resource the engine files as listed nowhere (a value terraform generated).
  for (const x of r?.unpaired ?? []) if (x && x.address && x.status === "not_listed") settled.add(x.address);
  const out: OutsideResource[] = outsideResources(dir, scopes).filter((o) => !settled.has(o.address)).map((o) => ({ address: o.address, provider: o.provider, course: hand.has(o.address) ? "hand" : "open", referencedBy: o.referencedBy }));
  for (const [a, x] of fromEngine) if (!out.some((o) => o.address === a)) out.push({ address: a, provider: x.provider ?? a.split("_")[0]!, course: hand.has(a) ? "hand" : "open", referencedBy: [] });
  // Set aside: the guide's marker line names it.
  for (const f of tfFiles(dir)) {
    for (const m of readFileSafe(f).matchAll(new RegExp(`^${SET_ASIDE_MARK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\S+)$`, "gm"))) {
      const a = m[1]!;
      const have = out.find((o) => o.address === a);
      const file = relative(dir, f);
      if (have) Object.assign(have, { course: "set-aside", file });
      else out.push({ address: a, provider: fromEngine.get(a)?.provider ?? a.split("_")[0]!, course: "set-aside", referencedBy: [], file });
    }
  }
  for (const o of out) {
    const id = fromEngine.get(o.address)?.import_id;
    if (id) o.importId = id;
  }
  return out.sort((a, b) => a.address.localeCompare(b.address));
}

/** chant's audit over the repository root: read-only, never fails on a finding. */
export const AUDIT_ARGV: readonly string[] = Object.freeze(["audit", ".", "--fail-on", "none"]);
/** The audit report's file, in the repository's folder. */
export const AUDIT_REPORT_FILE = "audit.html";
/** The import blocks the generator reads. */
export const GENERATED_IMPORTS_FILE = "generated-imports.tf";

/** chant's own command, from behold's dependency: never the project's. */
export function chantBin(): string | undefined {
  try {
    // The package exports no package.json: walk up from its entry to the folder that holds bin/chant.
    for (let d = dirname(createRequire(import.meta.url).resolve("@intentius/chant")); d !== dirname(d); d = dirname(d)) {
      const bin = join(d, "bin", "chant");
      if (existsSync(bin) && existsSync(join(d, "package.json"))) return bin;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

const listArgv = (v: RunInputs) => (v.family && v.family !== "aws" ? familyListArgv({ family: v.family, scopeId: v.scopeId ?? "", kubeconfig: v.kubeconfig ?? "", context: v.context ?? "" }) : ["index", "aws", "--account", v.account, "--regions", v.regions.join(",")]);
const MIN = 60_000;
const NOTHING = "The cloud stays as it is.";
/** A run that opens the records bucket: the engine writes the bucket's sentinel file on the first open. */
const SENTINEL = "The first run puts one small file in the records bucket. That file marks the bucket as this folder's record store. Your resources and their tags stay as they are.";

const entry = (e: Omit<RunEntry, "writes"> & { writes?: RunEntry["writes"] }): Readonly<RunEntry> => Object.freeze({ writes: () => [], ...e, needs: Object.freeze([...e.needs]) });

export const COLD_START_RUN_TABLE: Readonly<Record<RunId, Readonly<RunEntry>>> = Object.freeze({
  list: entry({
    id: "list",
    step: "list",
    tool: "behold",
    perRoot: false,
    needs: ["account", "regions"],
    argv: listArgv,
    effect: `Reads what is in the account into behold's own store on this computer. ${NOTHING} This folder stays as it is.`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again adds a newer listing beside this one.",
    json: false,
    timeoutMs: 120 * MIN,
    slowMs: 3 * MIN,
  }),
  check: entry({
    id: "check",
    step: "check",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["live-check", "-json", ...u(ctx).estate, ...u(ctx).vars, "."],
    effect: `Reads this folder's files and lists what it still asks of the hosted platform. ${NOTHING}`,
    cloud: "none",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
  }),
  logpairs: entry({
    id: "logpairs",
    step: "pair",
    tool: "engine",
    perRoot: true,
    needs: ["log"],
    argv: (v) => ["live-import", `-pairs-from=${v.log}`],
    writes: (f) => [f.pairs],
    effect: `Reads matches from an old run log on this computer. behold adds each match for an address the pairs file lacks. ${NOTHING}`,
    cloud: "none",
    projectFiles: "pairs.jsonl in the folder (lines added, none changed)",
    again: "Running it again adds each address once. The guide names each line it leaves out.",
    json: false,
    timeoutMs: 5 * MIN,
    slowMs: 1 * MIN,
    // The engine loads the folder's configuration to read a log, so a folder that calls modules needs them first.
    prepare: true,
  }),
  pair: entry({
    id: "pair",
    step: "pair",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["live-import", "-no-color", `-pair-out=${u(ctx).pairs}`, `-index-store=${ctx.store}`, ...u(ctx).estate, ...u(ctx).vars, "-json"],
    writes: (f) => [f.pairs],
    effect: `Matches each resource in this folder's code to the one in your account and writes the folder's pairs file. ${NOTHING}`,
    cloud: "none",
    projectFiles: "pairs.jsonl in the folder",
    again: "Running it again refreshes the matches from the listing. It keeps every line you added by hand or from a log.",
    json: true,
    timeoutMs: 30 * MIN,
    slowMs: 2 * MIN,
    prepare: true,
  }),
  imports: entry({
    id: "imports",
    step: "choose",
    ending: "state",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["live-import", "-no-color", `-ids=${u(ctx).pairs}`, `-imports-out=${u(ctx).imports}`, ...u(ctx).estate, ...u(ctx).vars, "-json"],
    writes: (f) => [f.imports],
    effect: `Writes one import block per match into this folder for terraform to read. ${NOTHING}`,
    cloud: "read",
    projectFiles: "the imports file in the folder",
    again: "Running it again writes the imports file afresh from the pairs file.",
    json: true,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
    prepare: true,
  }),
  // The one-press chain of the state ending: the match and the import blocks in one engine run.
  pairimports: entry({
    id: "pairimports",
    step: "choose",
    ending: "state",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["live-import", "-no-color", `-pair-out=${u(ctx).pairs}`, `-index-store=${ctx.store}`, `-imports-out=${u(ctx).imports}`, ...u(ctx).estate, ...u(ctx).vars, "-json"],
    writes: (f) => [f.pairs, f.imports],
    effect: `Matches each resource in this folder's code to the one in your account. Then writes one import block per match for terraform to read. ${NOTHING}`,
    cloud: "read",
    projectFiles: "pairs.jsonl and the imports file in the folder",
    again: "Running it again refreshes the matches and writes the imports file afresh. It keeps every line you added by hand or from a log.",
    json: true,
    timeoutMs: 30 * MIN,
    slowMs: 2 * MIN,
    prepare: true,
  }),
  tfinit: entry({
    id: "tfinit",
    step: "choose",
    ending: "state",
    tool: "terraform",
    perRoot: true,
    needs: [],
    // Always -reconfigure: a .terraform still set up for the hosted platform would otherwise move the state from there, which needs the access that was lost and writes state.
    argv: (_v, ctx) => ["init", "-input=false", "-no-color", "-reconfigure", ...u(ctx).backendConfig.filter((f) => f !== "-reconfigure")],
    writes: () => [],
    effect: `Runs terraform init in this folder: downloads its providers and modules into .terraform and connects to where the state will live. ${NOTHING}`,
    cloud: "read",
    projectFiles: ".terraform/ and .terraform.lock.hcl in the folder",
    again: "Running it again fetches what is missing.",
    json: false,
    timeoutMs: 20 * MIN,
    slowMs: 2 * MIN,
  }),
  tfplan: entry({
    id: "tfplan",
    step: "choose",
    ending: "state",
    tool: "terraform",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["plan", "-input=false", "-no-color", "-lock=false", ...u(ctx).vars, `-out=${u(ctx).planFile}`],
    writes: () => [],
    effect: `Runs terraform plan in this folder. It reads each resource and says what an apply would do. behold keeps the plan in its cache to read it. You run the apply yourself. ${NOTHING}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again reads again.",
    json: false,
    timeoutMs: 60 * MIN,
    slowMs: 3 * MIN,
  }),
  tfshow: entry({
    id: "tfshow",
    step: "choose",
    ending: "state",
    tool: "terraform",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["show", "-json", "-no-color", u(ctx).planFile],
    writes: () => [],
    effect: `Reads the plan terraform just made. ${NOTHING}`,
    cloud: "none",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
  }),
  generate: entry({
    id: "generate",
    step: "done",
    ending: "state",
    tool: "terraform",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["plan", "-input=false", "-no-color", "-lock=false", ...u(ctx).vars, `-generate-config-out=${u(ctx).generatedOut ?? "<cache>/generated.tf"}`],
    writes: () => [],
    effect: `Runs terraform plan with its generator. terraform writes code for each import block in ${GENERATED_IMPORTS_FILE} that has none. behold keeps the code in its cache and shows it to you. ${NOTHING}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again writes the code afresh.",
    json: false,
    timeoutMs: 30 * MIN,
    slowMs: 2 * MIN,
  }),
  install: entry({
    id: "install",
    step: "choose",
    ending: "stateless",
    tool: "fetch",
    perRoot: false,
    needs: [],
    argv: () => ["fetch", `choudoufu ${ENGINE_VERSION}`],
    effect: `Downloads the tool that marks your resources from its release page. behold checks it against the published checksums. It goes in behold's data folder on this computer. ${NOTHING}`,
    cloud: "none",
    projectFiles: "",
    again: "Running it again keeps the copy already there.",
    json: false,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
  }),
  bucket: entry({
    id: "bucket",
    step: "choose",
    ending: "stateless",
    tool: "engine",
    perRoot: false,
    needs: ["bucket", "bucketRegion"],
    argv: (v) => ["live-bucket", `-bucket=${v.bucket}`, `-region=${v.bucketRegion}`, ...(v.account ? [`-bucket-owner=${v.account}`] : []), "-json"],
    effect: `Reads the records bucket's settings. ${NOTHING}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 5 * MIN,
    slowMs: 1 * MIN,
  }),
  init: entry({
    id: "init",
    step: "choose",
    ending: "stateless",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: () => ["init", "-input=false", "-no-color"],
    effect: `Prepares this folder: downloads its providers and modules into .terraform and checks the records bucket. ${NOTHING}`,
    cloud: "read",
    projectFiles: ".terraform/ and .terraform.lock.hcl in the folder",
    again: "Running it again fetches what is missing.",
    json: false,
    timeoutMs: 20 * MIN,
    slowMs: 2 * MIN,
  }),
  dryrun: entry({
    id: "dryrun",
    step: "choose",
    ending: "stateless",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["live-import", "-no-color", `-ids=${u(ctx).pairs}`, ...u(ctx).estate, ...u(ctx).vars, "-json"],
    writes: () => [],
    effect: `Checks every match against the live resource and plans the folder. It shows what approving would write. ${SENTINEL}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 60 * MIN,
    slowMs: 3 * MIN,
  }),
  releasedry: entry({
    id: "releasedry",
    step: "choose",
    ending: "stateless",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["live-release", ...u(ctx).estate, ...u(ctx).vars, "-json"],
    writes: () => [],
    effect: `Lists every tag and record the way back would remove from this folder's resources. ${SENTINEL}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 30 * MIN,
    slowMs: 2 * MIN,
  }),
  // A folder another folder reads: what its estate has published, and the plan of the apply that publishes the rest.
  outputs: entry({
    id: "outputs",
    step: "choose",
    ending: "stateless",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: () => ["output", "-json", "-no-color"],
    effect: `Reads the outputs this folder has published to the records bucket. ${NOTHING}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
  }),
  outputsplan: entry({
    id: "outputsplan",
    step: "choose",
    ending: "stateless",
    tool: "engine",
    perRoot: true,
    needs: [],
    argv: (_v, ctx) => ["plan", "-input=false", "-no-color", "-lock=false", ...u(ctx).estate, ...u(ctx).vars, `-out=${u(ctx).planFile}`],
    effect: `Plans this folder with the tool that marks your resources. It shows what an apply would change, and keeps the plan in behold's cache for the apply. ${NOTHING}`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again plans again.",
    json: false,
    timeoutMs: 60 * MIN,
    slowMs: 3 * MIN,
  }),
  relist: entry({
    id: "relist",
    step: "done",
    tool: "behold",
    perRoot: false,
    needs: ["account", "regions"],
    argv: listArgv,
    effect: `Reads the account again for the comparison with the first listing. ${NOTHING} This folder stays as it is.`,
    cloud: "read",
    projectFiles: "",
    again: "Running it again adds a newer listing. The first one stays for the comparison.",
    json: false,
    timeoutMs: 120 * MIN,
    slowMs: 3 * MIN,
  }),
  // chant's audit of the repository: it reads the files and runs none of the code. Generic: any caller may run it.
  audit: entry({
    id: "audit",
    step: "check",
    tool: "chant",
    perRoot: false,
    needs: [],
    argv: () => [...AUDIT_ARGV, "--format", "json"],
    effect: `Reads this repository's files and checks them for secrets and risky settings. It runs none of the code. ${NOTHING}`,
    cloud: "none",
    projectFiles: "",
    again: "Running it again reads again.",
    json: true,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
  }),
  auditreport: entry({
    id: "auditreport",
    step: "done",
    tool: "chant",
    perRoot: false,
    needs: [],
    argv: () => [...AUDIT_ARGV, "--format", "html", "-o", AUDIT_REPORT_FILE],
    writes: () => [AUDIT_REPORT_FILE],
    effect: `Writes the audit's report as ${AUDIT_REPORT_FILE}, one page in this repository's folder. It runs none of the code. ${NOTHING}`,
    cloud: "none",
    projectFiles: AUDIT_REPORT_FILE,
    again: "Running it again writes the report afresh.",
    json: false,
    timeoutMs: 10 * MIN,
    slowMs: 1 * MIN,
  }),
});

export const RUN_IDS = Object.keys(COLD_START_RUN_TABLE) as RunId[];

export const isRunId = (v: unknown): v is RunId => typeof v === "string" && Object.prototype.hasOwnProperty.call(COLD_START_RUN_TABLE, v);

/** What to type for each value, said when it is missing. */
const MISSING_TEXT: Record<InputField, string> = {
  account: "Type the twelve-digit id of the AWS account the resources are in.",
  regions: "Type the regions the resources are in, such as us-east-1.",
  bucket: "Name the records bucket: an S3 bucket that keeps what the cloud cannot hold.",
  bucketRegion: "Type the region the records bucket is in.",
  records: "Name where the records go: s3://bucket, gs://bucket, azblob://account/container?resource_group=<group> or file://<folder>.",
  estate: "Type the name this folder's resources will be marked with.",
  log: "Name the log file to read pairs from.",
  stateWhere: "Choose where the state will live.",
  stateBucket: "Name the S3 bucket the state will live in.",
  statePrefix: "Type a key prefix for the state files.",
  stateRegion: "Type the region of the state bucket.",
  deployment: "Name the deployment.",
  varFile: "Name the deployment's variables file.",
  vars: "Type the deployment's values.",
  stateLayout: "Choose how each deployment keeps its own state.",
  secrets: "Give the secret values.",
  pairValues: "Type the secret id again.",
  family: "Name the listing's family.",
  kubeconfig: "Name the kubeconfig the cluster is in.",
  context: "Name the kubeconfig context of the cluster.",
  scopeId: "Name the subscription or project.",
};

/** A listing of another family than AWS: what its scope needs. */
const FAMILY_NEEDS: Readonly<Record<Exclude<Family, "aws">, readonly InputField[]>> = { kubernetes: ["kubeconfig", "context"], azure: ["scopeId"], gcp: ["scopeId"], cloudflare: ["scopeId"] };

/** Whether this run is a listing of another family than AWS. */
export const otherFamily = (id: RunId, v: Pick<RunInputs, "family">): Exclude<Family, "aws"> | undefined => ((id === "list" || id === "relist") && v.family && v.family !== "aws" ? v.family : undefined);

/** The values a run lacks, as problems. */
export function missingInputs(id: RunId, v: RunInputs): InputProblem[] {
  const fam = otherFamily(id, v);
  if (fam) return FAMILY_NEEDS[fam].filter((f) => !v[f as "kubeconfig" | "context" | "scopeId"]).map((f) => ({ field: f, text: MISSING_TEXT[f] }));
  return COLD_START_RUN_TABLE[id].needs.filter((f) => (f === "regions" ? v.regions.length === 0 : f === "secrets" ? false : !v[f])).map((f) => ({ field: f, text: MISSING_TEXT[f] }));
}

// ---------------------------------------------------------------------------
// Which binary. Resolved per run, never from a request.
// ---------------------------------------------------------------------------

/** The first executable named `name` on PATH, or undefined. */
export function onPath(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const exts = process.platform === "win32" ? (env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
  // The image's stand-in for aws (src/eks-token.ts) answers EKS sign-ins only, so it is passed over here.
  for (const dir of (env.PATH || "").split(delimiter).filter((d) => d && d !== env.BEHOLD_AWS_STANDIN)) {
    for (const ext of exts) {
      const file = join(dir, `${name}${ext}`);
      try {
        accessSync(file, constants.X_OK);
        if (statSync(file).isFile()) return file;
      } catch {
        // not here
      }
    }
  }
  return undefined;
}

/** behold's data directory, the parent of the listing store's index/ (`$XDG_DATA_HOME/behold`, else ~/.local/share/behold). */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  return dirname(userIndexDir(env));
}

/** Where `install` puts the engine. */
export function engineInstallDir(env: NodeJS.ProcessEnv = process.env, version = ENGINE_VERSION): string {
  return join(dataDir(env), "engine", `choudoufu-${version}`);
}

export interface EngineFound {
  /** The binary to start. */
  path: string;
  /** What a person types for it: `choudoufu` when that is what PATH finds, else the full path. */
  command: string;
  from: "CHOUDOUFU_BIN" | "path" | "installed";
}

/** CHOUDOUFU_BIN when it is set and names no file, else undefined. */
export function missingEngineBin(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const set = env.CHOUDOUFU_BIN;
  if (!set) return undefined;
  const p = isAbsolute(set) ? set : onPath(set, env);
  return p && existsSync(p) ? undefined : set;
}

/** The engine in place, or undefined when none is. A CHOUDOUFU_BIN that names no file finds none: another engine in its place would run code the person did not choose. */
export function findEngine(env: NodeJS.ProcessEnv = process.env): EngineFound | undefined {
  const set = env.CHOUDOUFU_BIN;
  if (set) {
    const p = isAbsolute(set) ? set : onPath(set, env);
    if (p && existsSync(p)) return { path: p, command: p, from: "CHOUDOUFU_BIN" };
    return undefined;
  }
  const p = onPath("choudoufu", env);
  const mine = join(engineInstallDir(env), "choudoufu");
  // behold's own wins over a PATH engine older than the version behold pins; a PATH engine of any other version, or one that reports none, stays first.
  if (p && existsSync(mine) && engineOlder(p, env)) return { path: mine, command: mine, from: "installed" };
  if (p) return { path: p, command: "choudoufu", from: "path" };
  if (existsSync(mine)) return { path: mine, command: mine, from: "installed" };
  return undefined;
}

const engineVersionSeen = new Map<string, boolean>();
/** True when the engine at path reports a version below ENGINE_VERSION. One that reports none, or does not run, is not older. */
function engineOlder(path: string, env: NodeJS.ProcessEnv): boolean {
  const hit = engineVersionSeen.get(path);
  if (hit !== undefined) return hit;
  let old = false;
  try {
    const r = spawnSync(path, ["version", "-json"], { encoding: "utf8", env, timeout: 15_000 });
    const found = String((JSON.parse(r.stdout || "{}") as { choudoufu_version?: string }).choudoufu_version ?? "");
    if (found) {
      const parts = (v: string) => v.replace(/^v/, "").split(/[.-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
      const [a, b] = [parts(found), parts(ENGINE_VERSION)];
      old = (a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!) < 0;
    }
  } catch {
    old = false;
  }
  engineVersionSeen.set(path, old);
  return old;
}

export interface Resolved {
  cmd: string;
  pre: string[];
  from: string;
}

export type ResolveTool = (tool: Tool, env: NodeJS.ProcessEnv) => Resolved | { missing: string; fix: string; field?: undefined; run?: RunId };

/** behold: this very serve. engine: {@link findEngine}. fetch: behold itself, nothing to resolve. */
export const defaultResolve: ResolveTool = (tool, env) => {
  if (tool === "fetch") return { cmd: "", pre: [], from: "behold" };
  if (tool === "behold") {
    const entry = process.argv[1];
    if (entry && existsSync(entry)) return { cmd: process.execPath, pre: [...process.execArgv, entry], from: "this behold" };
    const npx = onPath("npx", env);
    if (npx) return { cmd: npx, pre: ["--yes", "@intentius/behold"], from: "npx @intentius/behold" };
    return { missing: "behold cannot find its own entry file nor npx to run the listing.", fix: "Install Node.js (it brings npx), then restart behold." };
  }
  if (tool === "chant") {
    const bin = chantBin();
    if (bin) return { cmd: process.execPath, pre: [bin], from: "behold's chant" };
    return { missing: "behold cannot find chant, which it installs with itself.", fix: "Install behold again, then restart it." };
  }
  if (tool === "terraform") {
    const tf = onPath("terraform", env);
    if (tf) return { cmd: tf, pre: [], from: tf };
    return { missing: "terraform is not on the PATH behold started with.", fix: "Install terraform, then start behold again from a terminal where terraform runs." };
  }
  const bad = missingEngineBin(env);
  if (bad) return { missing: `CHOUDOUFU_BIN is set to ${bad}, and there is no file there.`, fix: "Point CHOUDOUFU_BIN at the engine you built, or unset it to use choudoufu on PATH. Then restart behold." };
  const e = findEngine(env);
  if (e) return { cmd: e.path, pre: [], from: e.path };
  return { missing: "The tool that pairs and marks your resources is not on this computer yet.", fix: "Put it in place with the button here.", run: "install" };
};

// ---------------------------------------------------------------------------
// Fetching the engine: the release archive for this machine, checked against
// the release's SHA256SUMS, unpacked with tar (argv, no shell).
// ---------------------------------------------------------------------------

/** The release file for this machine: `choudoufu_v<version>_<os>_<arch>.tar.gz`, macOS and Linux, amd64 and arm64. */
export function engineAsset(version: string, platform: string = process.platform, arch: string = process.arch): { asset: string; url: string; checksumsUrl: string } | { refused: string } {
  if (platform !== "linux" && platform !== "darwin") return { refused: `behold fetches the tool for macOS and Linux, and this computer is ${platform}: install it from ${ENGINE_RELEASES.replace(/\/download$/, "")} and put it on PATH` };
  const a = arch === "x64" ? "amd64" : arch === "arm64" ? "arm64" : undefined;
  if (!a) return { refused: `no release is published for ${arch}` };
  const asset = `choudoufu_v${version}_${platform}_${a}.tar.gz`;
  const base = `${ENGINE_RELEASES}/v${version}`;
  return { asset, url: `${base}/${asset}`, checksumsUrl: `${base}/SHA256SUMS` };
}

/** The checksum SHA256SUMS gives for `asset`. */
export function checksumFor(sums: string, asset: string): string | undefined {
  for (const line of sums.split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (m && m[2] === asset) return m[1];
  }
  return undefined;
}

export type Download = (url: string, signal: AbortSignal) => Promise<Uint8Array>;
export const defaultDownload: Download = async (url, signal) => {
  const res = await proxyFetch(url, { signal });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

/** Put the engine in behold's data directory. Logs each step; throws with a plain reason. */
export async function installEngine(env: NodeJS.ProcessEnv, log: (line: string) => void, signal: AbortSignal, download: Download = defaultDownload): Promise<string> {
  const dir = engineInstallDir(env);
  const bin = join(dir, "choudoufu");
  if (existsSync(bin)) {
    log(`already in place: ${bin}`);
    return bin;
  }
  const a = engineAsset(ENGINE_VERSION);
  if ("refused" in a) throw new Error(a.refused);
  log(`downloading ${a.url}`);
  const [body, sums] = await Promise.all([download(a.url, signal), download(a.checksumsUrl, signal)]);
  const want = checksumFor(Buffer.from(sums).toString("utf8"), a.asset);
  if (!want) throw new Error(`${a.asset} is not in the release's SHA256SUMS`);
  const got = createHash("sha256").update(body).digest("hex");
  if (got !== want) throw new Error(`the download has sha256 ${got}, and the release publishes ${want}; it was not installed`);
  log(`checksum matches (${want.slice(0, 16)}...)`);
  mkdirSync(dir, { recursive: true });
  const staging = join(dir, `.unpack.${randomBytes(6).toString("hex")}`);
  mkdirSync(staging);
  const archive = join(staging, a.asset);
  writeFileSync(archive, body);
  const out = spawnSync("tar", ["-xzf", archive, "-C", staging], { encoding: "utf8", shell: false });
  if (out.status !== 0) throw new Error(`${a.asset} did not unpack: ${out.stderr?.trim() || out.error?.message || `tar exited ${out.status}`}`);
  const unpacked = join(staging, "choudoufu");
  if (!existsSync(unpacked)) throw new Error(`${a.asset} holds no choudoufu binary`);
  chmodSync(unpacked, 0o755);
  renameSync(unpacked, bin);
  log(`put in place: ${bin}`);
  return bin;
}

// ---------------------------------------------------------------------------
// Which account the credentials are for. A read, never a write.
// ---------------------------------------------------------------------------

export type Identity = { account: string; how: string } | { account?: undefined; why: string };
export type ReadIdentity = (env: NodeJS.ProcessEnv) => Promise<Identity>;

export type AwsCredentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string; accountId?: string };
export type CallerIdentity = (creds: AwsCredentials, env: NodeJS.ProcessEnv) => Promise<string>;

/** STS GetCallerIdentity through @aws-sdk/client-sts, with the credentials the provider chain resolved. A read. */
export const stsCallerIdentity: CallerIdentity = async (c, env) => {
  const name: string = "@aws-sdk/client-sts";
  const sts = (await import(/* @vite-ignore */ name)) as {
    STSClient: new (cfg: { region: string; credentials: AwsCredentials }) => { send: (cmd: unknown) => Promise<{ Account?: string }>; destroy?: () => void };
    GetCallerIdentityCommand: new (input: object) => unknown;
  };
  const client = new sts.STSClient({ region: env.AWS_REGION || env.AWS_DEFAULT_REGION || "us-east-1", credentials: c });
  try {
    const out = await client.send(new sts.GetCallerIdentityCommand({}));
    if (!out.Account) throw new Error("STS answered no account");
    return out.Account;
  } finally {
    client.destroy?.();
  }
};

type ProviderChain = () => Promise<AwsCredentials>;
const nodeChain = async (): Promise<ProviderChain | undefined> => {
  const name: string = "@aws-sdk/credential-providers";
  const mod = (await import(/* @vite-ignore */ name)) as { fromNodeProviderChain?: () => ProviderChain };
  return mod.fromNodeProviderChain ? mod.fromNodeProviderChain() : undefined;
};

/**
 * The account behind the credentials behold was started with, in this order:
 * AWS_ACCOUNT_ID; the provider chain's own `accountId` (an SSO login, a
 * profile with aws_account_id); STS GetCallerIdentity with those
 * credentials; `aws sts get-caller-identity` when the AWS command line tool
 * is installed. Each only reads.
 */
export const identityWith = (chain: () => Promise<ProviderChain | undefined> = nodeChain, caller: CallerIdentity = stsCallerIdentity): ReadIdentity => async (env) => {
  if (env.AWS_ACCOUNT_ID && ACCOUNT.test(env.AWS_ACCOUNT_ID)) return { account: env.AWS_ACCOUNT_ID, how: "AWS_ACCOUNT_ID says so" };
  let stsWhy = "";
  try {
    const provide = await chain();
    if (provide) {
      const creds = await withTimeout(provide(), 15_000);
      if (creds.accountId && ACCOUNT.test(creds.accountId)) return { account: creds.accountId, how: "the credentials say so" };
      try {
        const account = await withTimeout(caller(creds, env), 15_000);
        if (ACCOUNT.test(account)) return { account, how: "STS GetCallerIdentity" };
      } catch (e) {
        stsWhy = (e as Error).message?.split("\n")[0] ?? String(e);
      }
    }
  } catch (e) {
    const why = (e as Error).message?.split("\n")[0] ?? String(e);
    return { why: `the credentials did not resolve: ${why}` };
  }
  const aws = env.AWS_BIN || onPath("aws", env);
  if (!aws) return { why: stsWhy ? `the credentials do not name their account, and STS did not say: ${stsWhy}` : "the credentials do not name their account, and the AWS command line tool (aws) is not installed to ask" };
  return awsCliIdentity(aws, env);
};

export const defaultIdentity: ReadIdentity = identityWith();

function awsCliIdentity(aws: string, env: NodeJS.ProcessEnv): Promise<Identity> {
  return new Promise((done) => {
    let out = "";
    let err = "";
    let proc: ChildProcess;
    try {
      proc = nodeSpawn(aws, ["sts", "get-caller-identity", "--output", "json"], { env, stdio: ["ignore", "pipe", "pipe"], shell: false });
    } catch (e) {
      done({ why: `aws could not be started: ${(e as Error).message}` });
      return;
    }
    const timer = setTimeout(() => proc.kill(), 20_000);
    proc.stdout?.on("data", (d) => (out += d));
    proc.stderr?.on("data", (d) => (err += d));
    proc.on("error", (e) => {
      clearTimeout(timer);
      done({ why: `aws could not be started: ${e.message}` });
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      try {
        const a = (JSON.parse(out) as { Account?: unknown }).Account;
        if (typeof a === "string" && ACCOUNT.test(a)) return done({ account: a, how: "aws sts get-caller-identity" });
      } catch {
        // fall through
      }
      done({ why: `aws sts get-caller-identity exited ${code}: ${(err || out).trim().split("\n").pop() ?? ""}` });
    });
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error(`no answer in ${ms / 1000}s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        ok(v);
      },
      (e) => {
        clearTimeout(t);
        fail(e);
      },
    );
  });
}

// ---------------------------------------------------------------------------
// Roots, estate files and pairs files.
// ---------------------------------------------------------------------------

export const ESTATE_FILE = "estate.chdf.hcl";
export const PAIRS_FILE = "pairs.jsonl";

/** A name made of `text` in the marker grammar, or "". */
export function nameSlug(text: string): string {
  const s = String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return /^[a-z]/.test(s) ? s.slice(0, 128).replace(/-+$/, "") : s ? `r-${s}`.slice(0, 128).replace(/-+$/, "") : "";
}

/** The name a root is marked with unless the person types another: the project's folder name, then the root's path. */
export function suggestedEstate(projectDir: string, root: string): string {
  const base = nameSlug(basename(resolve(projectDir))) || "repo";
  const path = root === "." || root === "" ? "" : nameSlug(root);
  return path ? `${base}-${path}`.slice(0, 128) : base;
}

/** The estate file's text. */
export function estateFileText(estate: string, bucket: string, region: string, store?: RecordStore): string {
  if (store && !(store.kind === "s3" && !store.prefix && !store.region && store.bucket === bucket)) {
    return [
      `# Written by behold's cold-start guide. The records of these resources are kept in the store below (${recordsUrl(store)}).`,
      ...(estate ? [`estate = "${estate}"`, ""] : ["# This folder is deployed more than once: each deployment's run names its own with -estate.", ""]),
      ...recordStoreLines(store, region, estate),
      "",
    ].join("\n");
  }
  return [
    "# Written by behold's cold-start guide. The records of these resources are kept in the bucket below.",
    ...(estate ? [`estate = "${estate}"`, ""] : ["# This folder is deployed more than once: each deployment's run names its own with -estate.", ""]),
    'record_store "s3" {',
    `  bucket = "${bucket}"`,
    `  region = "${region}"`,
    "}",
    "",
  ].join("\n");
}

/** The name an estate file gives, read with a pattern (no HCL is parsed). */
export function estateOfFile(text: string): string | undefined {
  return /^\s*estate\s*=\s*"([^"]+)"/m.exec(text)?.[1];
}

/** Whether `text` is one pairs v1 line: an object with a string address and id, and a known `from` when it has one. */
/** A pairs line's reference to its id in place of the id: the paired object that holds it, or an environment variable of the engine's run. */
export const VALUE_FROM = /^(holder|env:[A-Za-z_][A-Za-z0-9_]*)$/;

/** The environment variable a typed secret id is handed to the engine in, derived from its address: letters, digits and underscores. */
export function pairValueName(address: string): string {
  return `BEHOLD_PAIR_${address.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase()}`.slice(0, 200);
}

export function isPairsLine(text: string): boolean {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return false;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (typeof o.address !== "string" || !o.address) return false;
  // A line gives its id, or names it by reference (value_from): one of the two.
  const hasId = typeof o.id === "string" && !!o.id;
  const ref = o.value_from === undefined ? undefined : typeof o.value_from === "string" && VALUE_FROM.test(o.value_from) ? o.value_from : null;
  if (ref === null || hasId === (ref !== undefined)) return false;
  if (o.from !== undefined && !(typeof o.from === "string" && /^(hand|config|index:.+|log:.+|show-json:.+)$/.test(o.from))) return false;
  return true;
}

/** The addresses a pairs file already has. */
export function pairedAddresses(text: string): Set<string> {
  const out = new Set<string>();
  for (const l of text.split(/\r?\n/)) {
    if (!isPairsLine(l)) continue;
    out.add((JSON.parse(l) as { address: string }).address);
  }
  return out;
}

/** Each address a pairs file matches, with the id of its first line. */
export function pairedIds(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of text.split(/\r?\n/)) {
    if (!isPairsLine(l)) continue;
    const v = JSON.parse(l) as { address: string; id?: string };
    if (!out.has(v.address)) out.set(v.address, v.id ?? "");
  }
  return out;
}

/**
 * Lines to add to a pairs file: each valid line whose address the file does
 * not have yet. A line for an address the file has, or one two lines give, is
 * left out and named, so behold never picks between two ids.
 */
export function mergePairs(existing: string, lines: readonly string[]): { add: string[]; skipped: { line: string; why: string }[] } {
  const have = pairedAddresses(existing);
  const seen = new Map<string, string>();
  const twice = new Set<string>();
  for (const l of lines) {
    if (!isPairsLine(l)) continue;
    const a = (JSON.parse(l) as { address: string }).address;
    if (seen.has(a) && seen.get(a) !== l) twice.add(a);
    if (!seen.has(a)) seen.set(a, l);
  }
  const add: string[] = [];
  const skipped: { line: string; why: string }[] = [];
  for (const [a, l] of seen) {
    if (have.has(a)) skipped.push({ line: l, why: `the pairs file already has a line for ${a}` });
    else if (twice.has(a)) skipped.push({ line: l, why: `the logs give ${a} more than one id; add the right one by hand` });
    else add.push(l);
  }
  return { add, skipped };
}

/** Append lines to a pairs file, writing its header first when the file is new. */
export function appendPairs(file: string, lines: readonly string[]): void {
  if (!lines.length) return;
  const fresh = !existsSync(file);
  const text = readFileSafe(file);
  const lead = fresh ? '{"pairs":"v1"}\n' : text && !text.endsWith("\n") ? "\n" : "";
  appendFileSync(file, `${lead}${lines.join("\n")}\n`);
}

function readFileSafe(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/**
 * The first complete JSON object in a command's stdout, whatever it printed
 * before or after it (a warning line after the document is read past).
 */
export function jsonOf(out: string): unknown {
  for (let from = out.indexOf("{"); from >= 0; from = out.indexOf("{", from + 1)) {
    let depth = 0;
    for (let i = from; i < out.length; i++) {
      const c = out[i];
      if (c === '"') {
        for (i++; i < out.length && out[i] !== '"'; i++) if (out[i] === "\\") i++;
        continue;
      }
      if (c === "{" || c === "[") depth++;
      else if ((c === "}" || c === "]") && --depth === 0) {
        try {
          return JSON.parse(out.slice(from, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  return undefined;
}

/** Where the state will live, from the typed values, or the first problem. */
export function statePlace(v: RunInputs): { place: StatePlace } | { problem: InputProblem } {
  if (v.stateWhere === "local") return { place: { kind: "local" } };
  if (v.stateWhere !== "s3") return { problem: { field: "stateWhere", text: "Choose where the state will live: an S3 bucket, or a local file." } };
  for (const f of ["stateBucket", "stateRegion"] as const) if (!v[f]) return { problem: { field: f, text: MISSING_TEXT[f] } };
  return { place: { kind: "s3", bucket: v.stateBucket, prefix: v.statePrefix, region: v.stateRegion } };
}

// ---------------------------------------------------------------------------
// Units: one folder, or one deployment of a folder deployed more than once.
// Each has its own pairs file, imports file, saved plan, variables and
// engine data directory; everything else in the guide follows from these.
// ---------------------------------------------------------------------------

/** A unit's key: the folder, or `<folder>#<deployment>`. */
export const unitKey = (root: string, deployment = ""): string => (deployment ? `${root}#${deployment}` : root);

/** A unit's own directory in behold's cache: `<project cache>/units/<folder>/<deployment or _>`. */
export function unitCacheDir(projectCache: string, root: string, deployment = ""): string {
  return join(projectCache, "units", root === "." || root === "" ? "_root" : root, deployment || "_");
}

// ---------------------------------------------------------------------------
// Saved plans. A plan archive keeps the value of every input variable,
// sensitive ones included, so a saved plan is held outside behold's cache:
// in one private folder per process (0700, in the temp directory), each plan
// 0600. The folder goes when the session ends or the process exits. A plan
// goes once its apply ends (whatever the exit), once a plan that says no
// changes is read, once a plan whose only changes are the provider's
// every-run updates is read and classified, when the wizard leaves a plan it
// offers no apply for, and when the folder's next plan starts. A folder left by a process that is gone (a
// crash, a kill) is removed by the next process that makes its own. A plan
// that is gone is planned again from the folder's inputs.
// ---------------------------------------------------------------------------

const HELD_PREFIX = "behold-plans-";
let heldRoot: string | undefined;
/** Held plans that say no changes: each goes once its read (tfshow) ends. */
const settledPlans = new Set<string>();
let heldHook = false;

/** Remove the plan folders of this user's processes that are gone. */
function sweepHeldPlans(base: string): void {
  let names: string[] = [];
  try {
    names = readdirSync(base).filter((n) => n.startsWith(HELD_PREFIX));
  } catch {
    return;
  }
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  for (const n of names) {
    const pid = Number(/^behold-plans-(\d+)-/.exec(n)?.[1]);
    if (!pid || pid === process.pid || pidAlive(pid)) continue;
    const p = join(base, n);
    try {
      if (uid !== undefined && statSync(p).uid !== uid) continue;
      rmSync(p, { recursive: true, force: true });
    } catch {
      // another sweep took it
    }
  }
}

/** This process's private folder of saved plans, made on first use. */
export function heldPlansDir(): string {
  if (heldRoot && existsSync(heldRoot)) return heldRoot;
  const base = tmpdir();
  sweepHeldPlans(base);
  heldRoot = mkdtempSync(join(base, `${HELD_PREFIX}${process.pid}-`));
  chmodSync(heldRoot, 0o700);
  if (!heldHook) {
    heldHook = true;
    process.once("exit", dropHeldPlans);
  }
  return heldRoot;
}

/** Where a unit's saved plan is held: under this process's plan folder, by a hash of the unit's cache directory. */
export function heldPlanFile(unitDir: string): string {
  return join(heldPlansDir(), createHash("sha256").update(resolve(unitDir)).digest("hex").slice(0, 24), "plan.tfplan");
}

/** Remove every plan this process holds, and its folder. */
export function dropHeldPlans(): void {
  const root = heldRoot;
  heldRoot = undefined;
  if (!root) return;
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // already gone
  }
}

/** Remove one held plan: once applied, it is never applied again. Only a file in this process's plan folder. */
export function dropHeldPlan(file: string): void {
  if (!heldRoot || !resolve(file).startsWith(`${heldRoot}/`)) return;
  try {
    unlinkSync(file);
  } catch {
    // already gone
  }
}

/** Remove the saved plans an earlier behold kept in a project's cache (`units/<folder>/<deployment>/plan.tfplan`). Answers how many. */
export function dropCachedPlans(projectCache: string): number {
  let n = 0;
  const units = join(projectCache, "units");
  let roots: string[] = [];
  try {
    roots = readdirSync(units);
  } catch {
    return 0;
  }
  for (const r of roots) {
    let deps: string[] = [];
    try {
      deps = readdirSync(join(units, r));
    } catch {
      continue;
    }
    for (const d of deps) {
      const f = join(units, r, d, "plan.tfplan");
      try {
        if (existsSync(f)) {
          unlinkSync(f);
          n++;
        }
      } catch {
        // the next session tries again
      }
    }
  }
  return n;
}

/**
 * The backend setting a folder's last terraform init chose that differs from
 * one of `backendConfig` (`-backend-config=k=v` flags), as "k = v", or
 * undefined. A folder deployed more than once is set up for one deployment
 * at a time.
 */
export function initializedForOther(rootDir: string, backendConfig: readonly string[]): string | undefined {
  let cfg: Record<string, unknown> = {};
  try {
    const doc = JSON.parse(readFileSync(join(rootDir, ".terraform", "terraform.tfstate"), "utf8")) as { backend?: { config?: Record<string, unknown> } };
    cfg = doc.backend?.config ?? {};
  } catch {
    return undefined;
  }
  const want: [string, string][] = [];
  for (const flag of backendConfig) {
    const m = /^-backend-config=([^=]+)=(.*)$/.exec(flag);
    if (m) want.push([m[1]!, m[2]!]);
    else if (flag.startsWith("-backend-config=")) {
      let text = "";
      try {
        text = readFileSync(join(rootDir, flag.slice("-backend-config=".length)), "utf8");
      } catch {
        continue;
      }
      want.push(...Object.entries(backendFileSettings(text)));
    }
  }
  for (const [k, v] of want) {
    const have = cfg[k];
    if (typeof have === "string" && have !== v) return `${k} = ${have}`;
  }
  return undefined;
}

/** A deployment's backend config file: `<deployment>.tfbackend`. */
export const backendFileOf = (deployment: string): string => `${deployment}.tfbackend`;

/** The text of a deployment's backend config file: one setting a line, with a first line that says what it selects. */
export function backendFileText(deployment: string, settings: Record<string, string>): string {
  return [`# Selects the ${deployment} deployment's state: terraform init -reconfigure -backend-config=${backendFileOf(deployment)}`, ...Object.entries(settings).map(([k, v]) => `${k} = ${JSON.stringify(v)}`), ""].join("\n");
}

/** Where a deployment's state lives, read from its backend config file's settings: a project-relative file, or an s3:// place. */
export function targetOfSettings(root: string, settings: Record<string, string>): string | undefined {
  if (settings.bucket && settings.key) return `s3://${settings.bucket}/${settings.key}`;
  if (settings.path) return root === "." ? settings.path : `${root}/${settings.path}`;
  return undefined;
}

/** The settings a backend config file holds, as `k = "v"` lines. */
export function backendFileSettings(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"]*)"\s*$/gm)) out[m[1]!] = m[2]!;
  return out;
}

/** The pairs file of a unit: `pairs.jsonl`, or `<deployment>.pairs.jsonl` (the name the pairing view reads beside a folder). */
export const pairsFileOf = (deployment = ""): string => (deployment ? `${deployment}.pairs.jsonl` : PAIRS_FILE);
/** The imports file of a unit. */
export const importsFileOf = (deployment = ""): string => (deployment ? `imports.${deployment}.tf` : "imports.tf");

/**
 * The files and flags of one unit. Typed values are kept in `unitDir`
 * (written by the runner just before a run, never in the project).
 * `hasEstateFile`: the folder has its estate.chdf.hcl. The engine refuses
 * -estate in a folder without one, so a deployment's name goes on its runs
 * only once the file is there (move to a new backend); before that, and to get
 * the state back, no run needs it.
 */
export function unitFiles(root: string, v: RunInputs, unitDir: string, hasEstateFile = true): UnitFiles {
  const d = v.deployment;
  const vars = [...(v.varFile ? [`-var-file=${v.varFile}`] : []), ...(v.vars.trim() ? [`-var-file=${join(unitDir, "typed.tfvars.json")}`] : [])];
  let backendConfig: string[] = [];
  let backendFile: UnitFiles["backendFile"];
  if (d && v.stateLayout !== "workspaces") {
    // A file per deployment names its state: the init line that selects a deployment names that file.
    const settings: Record<string, string> | null = v.stateWhere === "s3" ? { key: stateKey(v.statePrefix, root, d) } : v.stateWhere === "local" ? { path: localStatePath(d) } : null;
    if (settings) {
      backendFile = { name: backendFileOf(d), settings };
      backendConfig = ["-reconfigure", `-backend-config=${backendFileOf(d)}`];
    }
  }
  return { pairs: pairsFileOf(d), imports: importsFileOf(d), planFile: heldPlanFile(unitDir), vars, estate: d && v.estate && hasEstateFile ? [`-estate=${v.estate}`] : [], backendConfig, ...(backendFile ? { backendFile } : {}) };
}

/**
 * The environment of one run: behold's own, plus what keeps the unit apart.
 * Every engine call gets its own CHOUDOUFU_DATA_HOME in behold's cache: the
 * engine keeps its data directory and its lock file there, so it never reads
 * or writes the folder's `.terraform` or `.terraform.lock.hcl`. TF_DATA_DIR
 * is unset for it, since that would win over the data home. terraform runs
 * with the folder's own `.terraform` and lock file, as the person would, and
 * with the deployment's workspace when the deployments share one key. Add a
 * variable here, nowhere else.
 *
 * `pluginCache`, when given, is the one provider plugin cache every engine and
 * terraform run shares ({@link pluginCacheDir}): each folder links its
 * providers from there instead of downloading its own copy. A
 * TF_PLUGIN_CACHE_DIR the person set wins.
 *
 * `indexStore`, when given, holds a listing (`behold index`) to behold's own
 * store ({@link listingStoreEnv}).
 */
export function unitEnv(tool: Tool, base: NodeJS.ProcessEnv, unitDir: string, v: RunInputs, pluginCache?: string, indexStore?: string, rootDir?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  if (tool === "engine") {
    delete env.TF_DATA_DIR;
    env[ENGINE_DATA_HOME] = engineHome(unitDir);
    // The engine's state cache holds every value of an applied object in clear. A recovery reads none of it back, so it is never written.
    env[ENGINE_STATE_CACHE] = "off";
  }
  if ((tool === "engine" || tool === "terraform") && pluginCache && !base.TF_PLUGIN_CACHE_DIR) env.TF_PLUGIN_CACHE_DIR = pluginCache;
  if (tool === "behold" && indexStore) Object.assign(env, listingStoreEnv(indexStore));
  if (tool === "terraform" && v.deployment && v.stateLayout === "workspaces") env.TF_WORKSPACE = v.deployment;
  // Secret values reach terraform and the engine as the variables they are, and nothing else sees them.
  if (tool === "terraform" || tool === "engine") for (const [k, val] of Object.entries(v.secrets ?? {})) env[`TF_VAR_${k}`] = val;
  // An empty value given on purpose, for a variable whose every reader is left out: set, and empty.
  if (tool === "terraform" || tool === "engine") for (const k of v.blank ?? []) if (env[`TF_VAR_${k}`] === undefined) env[`TF_VAR_${k}`] = "";
  // A value a variables file of the folder gives is the file's: never also in the environment, where another deployment's answer would collide with it.
  if ((tool === "terraform" || tool === "engine") && rootDir !== undefined) for (const n of fileGivenNames(rootDir, v)) delete env[`TF_VAR_${n}`];
  // A secret id named by value_from env:<NAME>: in the engine's environment, with no log setting, since a provider's log can carry an import id.
  if (tool === "engine" && v.pairValues && Object.keys(v.pairValues).length) {
    Object.assign(env, v.pairValues);
    for (const k of PROVIDER_LOG_VARS) delete env[k];
  }
  return env;
}

/** The settings that turn a provider's log on: never set for a run handed a secret id. */
export const PROVIDER_LOG_VARS = ["TF_LOG", "TF_LOG_CORE", "TF_LOG_PROVIDER", "TF_LOG_PATH"];

/** The files terraform and the engine read variables from by themselves, beside any named one. */
const AUTO_VAR_FILE = /^(terraform\.tfvars|terraform\.tfvars\.json|.+\.auto\.tfvars|.+\.auto\.tfvars\.json)$/;

/** The top-level names a variables file sets: `name =` at depth 0 of a .tfvars file, or the keys of a .tfvars.json. */
export function varFileNames(file: string): string[] {
  const text = readFileSafe(file);
  if (!text) return [];
  if (file.endsWith(".json")) {
    try {
      const v = JSON.parse(text) as unknown;
      return v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v as object) : [];
    } catch {
      return [];
    }
  }
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(#|\/\/).*$/, "");
    if (depth === 0 && !quote) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=/.exec(line);
      if (m) out.push(m[1]!);
    }
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === "\\" && quote) i++;
      else if (c === '"') quote = !quote;
      else if (!quote && (c === "{" || c === "[" || c === "(")) depth++;
      else if (!quote && (c === "}" || c === "]" || c === ")")) depth = Math.max(0, depth - 1);
    }
  }
  return out;
}

/**
 * The variables a folder's variables files give a run: the files terraform
 * reads by itself, the deployment's own file and any `more` named (another
 * deployment's), and for a deployment of a folder deployed more than once
 * every variables file in the folder. Their values are the files'; none of
 * them goes in a run's environment.
 */
export function fileGivenNames(rootDir: string, v: Pick<RunInputs, "varFile" | "deployment">, more: readonly string[] = []): Set<string> {
  let files: string[] = [];
  try {
    files = readdirSync(rootDir).filter((f) => AUTO_VAR_FILE.test(f) || (!!v.deployment && /\.tfvars(\.json)?$/.test(f)));
  } catch {
    files = [];
  }
  for (const f of [v.varFile, ...more]) if (f && !files.includes(f)) files.push(f);
  return new Set(files.flatMap((f) => varFileNames(join(rootDir, f))));
}

/** The engine's setting for where it keeps each folder's data directory and lock file. */
export const ENGINE_DATA_HOME = "CHOUDOUFU_DATA_HOME";
/** The engine variable that turns its state cache off: with it, an apply keeps no copy of the applied objects on disk. */
export const ENGINE_STATE_CACHE = "CHOUDOUFU_STATE_CACHE";

/**
 * The provider plugin cache every run shares: a TF_PLUGIN_CACHE_DIR the person
 * set, else `plugin-cache` under behold's cache root. One copy of each
 * provider version serves every folder of every recovery. The engine takes a
 * lock per provider version in it, so matches running side by side share it
 * safely; terraform runs never overlap one another or a match in one command.
 */
export function pluginCacheDir(cacheRoot: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.TF_PLUGIN_CACHE_DIR || join(cacheRoot, "plugin-cache");
}

/**
 * The environment that holds a listing to behold's own store wherever it
 * runs. Inside a chant project, `behold index` writes to that project's store,
 * which by default is a git ref in the repository; chant takes
 * CHANT_SNAPSHOT_STORE over the project's setting, so `local` with behold's
 * store directory keeps every family's listing out of the repository.
 */
export function listingStoreEnv(store: string): NodeJS.ProcessEnv {
  return { CHANT_SNAPSHOT_STORE: "local", CHANT_SNAPSHOT_STORE_DIR: store };
}

/** A unit's engine data home: one per unit, so two deployments of a folder never share providers or a lock file. */
export const engineHome = (unitDir: string): string => join(unitDir, "engine-home");

/** Whether the engine has prepared this unit: its data home holds the folder's directory. */
const enginePrepared = (unitDir: string): boolean => {
  try {
    return readdirSync(engineHome(unitDir)).length > 0;
  } catch {
    return false;
  }
};

type OwnershipRow = { address: string; rung: "tag" | "label" | "record" | "configuration" | "none"; reason: string };

/** The files behold writes in a folder for a deployment's import: never the person's edit, whichever deployment they are for. */
export const BEHOLD_IMPORT_FILE = /^(imports|imports-by-value)(\.[a-z0-9][a-z0-9_-]*)?\.tf$|^generated-imports\.tf$/;

/**
 * The files of a folder a person could have edited that decide its plan: its
 * .tf and variables files, less behold's own import files and any file
 * behold's write ledger says it created (`created`, folder-relative names).
 */
export function personFiles(dir: string, created: ReadonlySet<string> = new Set()): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => /\.(tf|tfvars|tfvars\.json)$/.test(f) && !BEHOLD_IMPORT_FILE.test(f) && !created.has(f))
      .sort();
  } catch {
    return [];
  }
}

/**
 * The .tf files of every local module a folder calls, transitively, as paths
 * relative to the folder (`../modules/service/main.tf`): a plan of the folder
 * reads them as much as its own. Read only, wherever the module lives.
 */
export function moduleInputFiles(dir: string): string[] {
  const out: string[] = [];
  for (const m of localModuleDirs(dir)) {
    try {
      for (const f of readdirSync(m).filter((x) => /\.tf(\.json)?$/.test(x)).sort()) out.push(relative(dir, join(m, f)));
    } catch {
      // a module folder that is not there: the plan fails on it, and says so
    }
  }
  return out;
}

/** The content of a folder's person files and the local modules it calls, hashed: what the plan was of. A touch or a checkout of the same bytes changes nothing. */
export function codePrint(dir: string, created: ReadonlySet<string> = new Set()): string {
  const h = createHash("sha256");
  for (const f of [...personFiles(dir, created), ...moduleInputFiles(dir)]) h.update(f).update("\0").update(readFileSafe(join(dir, f))).update("\0");
  return h.digest("hex");
}

/** The settings a provider family reads for sign-in, by name: a check's outcome turns on them. */
export const SIGN_IN_SETTING = new RegExp(`^(?:KUBE|AWS_|ARM_|GOOGLE_|CLOUDSDK_|CLOUDFLARE_|${Object.values(FAMILY_TOKENS).flat().join("$|")}$)`);

/**
 * What a check's outcome turns on outside the folder's files, as one hash:
 * the names and values of the sign-in settings (SIGN_IN_SETTING), the path
 * and time of the kubeconfig a setting names, and the engine binary's path,
 * size and time. Only the hash is kept.
 */
export function checkEnvPrint(env: NodeJS.ProcessEnv): string {
  const h = createHash("sha256");
  for (const k of Object.keys(env).filter((n) => SIGN_IN_SETTING.test(n)).sort()) h.update(k).update("\0").update(env[k] ?? "").update("\0");
  const stamp = (f: string) => {
    try {
      const st = statSync(f);
      return `${f}\0${st.size}\0${st.mtimeMs}`;
    } catch {
      return `${f}\0-`;
    }
  };
  for (const f of (env.KUBE_CONFIG_PATH || env.KUBE_CONFIG_PATHS || env.KUBECONFIG || "").split(delimiter).filter(Boolean)) h.update("kubeconfig\0").update(stamp(resolve(f))).update("\0");
  const engine = findEngine(env);
  h.update("engine\0").update(engine ? stamp(engine.path) : "-");
  return h.digest("hex");
}

/** The folder-relative names of the files behold created in a folder, from its write ledger. */
export function createdIn(written: readonly { file: string; how?: string }[], root: string): Set<string> {
  const pre = root === "." || root === "" ? "" : `${root}/`;
  return new Set(written.filter((w) => w.how === "created" && w.file.startsWith(pre) && !w.file.slice(pre.length).includes("/")).map((w) => w.file.slice(pre.length)));
}

/**
 * Whether a person edited the folder's code after a plan: its hash at plan
 * time when the record kept one, else the person files' times. behold's own
 * import files, for this deployment or another, never count.
 */
export function codeEditedAfter(dir: string, at: string | undefined, print?: string, created: ReadonlySet<string> = new Set()): boolean {
  if (print) return codePrint(dir, created) !== print;
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return false;
  return [...personFiles(dir, created), ...moduleInputFiles(dir)].some((f) => {
    try {
      return statSync(join(dir, f)).mtimeMs > t + 1000;
    } catch {
      return false;
    }
  });
}

/** behold's import file for one deployment: the deployment it is for ("" for the folder's plain one), or undefined for any other file. */
function importFileDeployment(f: string): string | undefined {
  if (f === "generated-imports.tf") return "";
  const m = /^(?:imports|imports-by-value)(?:\.([a-z0-9][a-z0-9_-]*))?\.tf$/.exec(f);
  return m ? (m[1] ?? "") : undefined;
}

/**
 * The files one deployment's plan reads: every .tf and variables file of the
 * folder, behold's own writes included, less the import files behold wrote
 * for another deployment, then the .tf files of every local module it calls
 * (moduleInputFiles), relative to the folder.
 */
export function planInputFiles(dir: string, deployment = ""): string[] {
  let own: string[] = [];
  try {
    own = readdirSync(dir)
      .filter((f) => /\.(tf|tfvars|tfvars\.json)$/.test(f))
      .filter((f) => {
        const d = importFileDeployment(f);
        return d === undefined || d === "" || d === deployment;
      })
      .sort();
  } catch {
    return [];
  }
  return [...own, ...moduleInputFiles(dir)];
}

/** Held for this process only: never written, logged or reported. A print made with answers in it matches no other process's. */
const ANSWER_KEY = randomBytes(32);

/** The answers handed to a plan beyond its files: every TF_VAR_ the run's environment holds, and each typed value, by name. */
export function answersHandedTo(env: NodeJS.ProcessEnv, typed = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (k.startsWith("TF_VAR_") && typeof v === "string") out[k] = v;
  const t = parseVars(typed);
  if ("vars" in t) for (const [k, v] of Object.entries(t.vars)) out[`typed:${k}`] = v;
  return out;
}

/**
 * The answers a plan of a folder is handed for these checked inputs: the one
 * definition the runner records a plan with and a caller checks it against.
 * A typed value of a sensitive variable goes as its TF_VAR_, as the runner
 * sends it; splitting typed values that are split already changes nothing.
 */
export function planAnswers(env: NodeJS.ProcessEnv, rootDir: string, inputs: RunInputs): Record<string, string> {
  let v = inputs;
  if (inputs.vars.trim()) {
    const t = splitTypedVars(inputs.vars, new Set(sensitiveVariables(rootDir).map((x) => x.name)));
    v = { ...inputs, vars: t.vars, secrets: { ...(inputs.secrets ?? {}), ...t.secrets } };
  }
  return answersHandedTo(unitEnv("terraform", env, "", v, undefined, undefined, rootDir), v.vars);
}

/**
 * The environment of a line run for a folder outside the runner (an apply the
 * person lets the wizard run): `env` with every answer {@link planAnswers}
 * says the folder's plan and dry run are handed, each as TF_VAR_<name>. A
 * typed value goes last: the runner hands it in a variables file, which wins
 * over the environment.
 */
export function answerEnv(env: NodeJS.ProcessEnv, rootDir: string, inputs: RunInputs): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, [ENGINE_STATE_CACHE]: "off" };
  const answers = planAnswers(env, rootDir, inputs);
  for (const [k, v] of Object.entries(answers)) if (k.startsWith("TF_VAR_")) out[k] = v;
  for (const [k, v] of Object.entries(answers)) if (k.startsWith("typed:")) out[`TF_VAR_${k.slice("typed:".length)}`] = v;
  // The folder's variables files give their own values: the line names the file, and the environment holds none of them.
  for (const n of fileGivenNames(rootDir, inputs)) delete out[`TF_VAR_${n}`];
  return out;
}

/**
 * Per project and unit, the answers its newest plan in this process was
 * handed. Only a plan sets them: a run of init, show or the generator leaves
 * them as they are. They live as long as {@link ANSWER_KEY} and are never
 * written, so a later process holds none and reads a plan made with answers
 * as stale.
 */
const PLAN_ANSWERS = new Map<string, Record<string, string>>();

/** Forget every plan's answers: the process as a later one finds it, holding none. For tests. */
export function forgetPlanAnswers(): void {
  PLAN_ANSWERS.clear();
}

/**
 * The content of what one deployment's plan reads, hashed: its files, and each
 * answer handed to it as a keyed digest (HMAC-SHA256 under a key of this
 * process), never the answer or an unkeyed hash of it. A plan is of other
 * inputs once this differs from the hash it kept.
 */
export function planInputPrint(dir: string, deployment = "", answers: Readonly<Record<string, string>> = {}): string {
  const h = createHash("sha256");
  for (const f of planInputFiles(dir, deployment)) h.update(f).update("\0").update(readFileSafe(join(dir, f))).update("\0");
  for (const k of Object.keys(answers).sort()) h.update("answer\0").update(createHmac("sha256", ANSWER_KEY).update(k).update("\0").update(answers[k]!).digest("hex")).update("\0");
  return h.digest("hex");
}

/**
 * Whether a folder's local state is back: its state file (a deployment's own,
 * or its workspace's) holds every address its imports file names, else every
 * address its pairs file names. False with nothing to hold or no state file.
 */
export function stateHolds(dir: string, deployment: string, importsText: string | undefined, pairsText: string | undefined): boolean {
  const want = importsText !== undefined ? [...importsText.matchAll(/^\s*to\s*=\s*(\S+)\s*$/gm)].map((m) => m[1]!) : pairsText !== undefined ? [...pairedAddresses(pairsText)] : [];
  if (!want.length) return false;
  for (const f of deployment ? [localStatePath(deployment), join("terraform.tfstate.d", deployment, "terraform.tfstate")] : ["terraform.tfstate"]) {
    const have = localStateMeta(join(dir, f)).addresses;
    if (have) return want.every((a) => have.includes(a));
  }
  return false;
}

/**
 * Whether a plan is of other inputs than the folder holds now: by the hash of
 * its inputs when it kept one, else by the person's edits as before.
 */
export function planStale(dir: string, deployment: string, rec: { inputSha?: string; codeSha?: string; endedAt?: string; startedAt?: string }, created: ReadonlySet<string> = new Set(), answers: Readonly<Record<string, string>> = {}): boolean {
  if (rec.inputSha) return planInputPrint(dir, deployment, answers) !== rec.inputSha;
  return codeEditedAfter(dir, rec.endedAt ?? rec.startedAt, rec.codeSha, created);
}

/** A plan of changes in place and nothing else: the only kind the provider's every-run updates alone can make (everyRunOnly). */
export function changesInPlaceOnly(sum: { import?: number; add?: number; change?: number; destroy?: number }): boolean {
  return Number(sum.change) > 0 && !Number(sum.import) && !Number(sum.add) && !Number(sum.destroy);
}

/** The engine's classification of a unit's newest plan, kept beside it: the plan it was of, and its result or why there is none. */
const PLAN_CLASS = "plan-class.json";
export function readPlanClass(unitDir: string): { at: string; plan?: Record<string, unknown>; error?: string } | undefined {
  const v = jsonOf(readFileSafe(join(unitDir, PLAN_CLASS))) as { at?: unknown; plan?: unknown; error?: unknown } | undefined;
  if (!v || typeof v.at !== "string") return undefined;
  return { at: v.at, ...(v.plan && typeof v.plan === "object" ? { plan: v.plan as Record<string, unknown> } : {}), ...(typeof v.error === "string" ? { error: v.error } : {}) };
}
function writePlanClass(unitDir: string, v: { at: string; plan?: Record<string, unknown>; error?: string }): void {
  mkdirSync(unitDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(unitDir, PLAN_CLASS), JSON.stringify(v), { mode: 0o600 });
}

/** The engine's arguments for a run in a folder: always `-chdir=<folder>` first, so modules resolve from the folder whatever the process directory. */
export const engineArgs = (rootDir: string, argv: string[]): string[] => [`-chdir=${rootDir}`, ...argv];

/** The lock file an engine call must leave as it found it: its bytes, or that there was none. */
export const LOCK_FILE = ".terraform.lock.hcl";

const lockFirst = new Map<string, { bytes: Buffer | undefined }>();

/**
 * The folder's lock file as it was before the first terraform init behold ran
 * there (kept for the process: a later init does not move it). Undefined when
 * the folder had none, which init then makes new.
 */
function lockBytesBefore(project: string, root: string, path: string): { bytes: Buffer } | undefined {
  const key = `${resolve(project)}\u0000${root}`;
  if (!lockFirst.has(key)) lockFirst.set(key, { bytes: existsSync(path) ? readFileSync(path) : undefined });
  const first = lockFirst.get(key)!;
  return first.bytes ? { bytes: first.bytes } : undefined;
}

/**
 * Whether the lock file git tracks in this folder differs from what git has
 * (`git diff --quiet`); a folder outside git, or a file git does not track,
 * is compared with the bytes read before the first init.
 */
export function lockRewritten(rootDir: string, before: Buffer | undefined, env: NodeJS.ProcessEnv): boolean {
  const path = join(rootDir, LOCK_FILE);
  if (!existsSync(path)) return false;
  env = { ...env, PATH: env.PATH || process.env.PATH };
  const tracked = spawnSync("git", ["ls-files", "--error-unmatch", "--", LOCK_FILE], { cwd: rootDir, env, encoding: "utf8", shell: false, timeout: 10_000 });
  if (tracked.status === 0) {
    const d = spawnSync("git", ["diff", "--quiet", "--", LOCK_FILE], { cwd: rootDir, env, encoding: "utf8", shell: false, timeout: 10_000 });
    if (d.status === 0 || d.status === 1) return d.status === 1;
  }
  return before !== undefined && !readFileSync(path).equals(before);
}

/** Before an engine call: the folder's lock file as it is, with a copy under `unitDir`. */
export function snapshotLock(rootDir: string, unitDir: string): { had: boolean; bytes?: Buffer } {
  const path = join(rootDir, LOCK_FILE);
  if (!existsSync(path)) return { had: false };
  const bytes = readFileSync(path);
  try {
    mkdirSync(unitDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(unitDir, "lock.hcl.kept"), bytes, { mode: 0o600 });
  } catch {
    // the copy is a spare; the bytes in memory are what is put back
  }
  return { had: true, bytes };
}

/**
 * After an engine call: put the lock file back as it was. A file the call
 * created where there was none is removed: the one file behold removes, and
 * only one its own child just made. Answers an error line when it could not.
 */
export function restoreLock(rootDir: string, snap: { had: boolean; bytes?: Buffer }): string | undefined {
  const path = join(rootDir, LOCK_FILE);
  try {
    if (snap.had) {
      const now = existsSync(path) ? readFileSync(path) : undefined;
      if (!now || !now.equals(snap.bytes!)) writeFileSync(path, snap.bytes!);
    } else if (existsSync(path)) unlinkSync(path);
    return undefined;
  } catch (e) {
    return `behold could not put ${LOCK_FILE} back as it was: ${(e as Error).message}. Restore it from git before running terraform.`;
  }
}

// ---------------------------------------------------------------------------
// Git, before the first write in the project. Reads only.
// ---------------------------------------------------------------------------

export interface GitState {
  repo: boolean;
  branch: string;
  /** Uncommitted changes: the porcelain status letters and the path. */
  changes: { status: string; file: string }[];
  /** Why git could not be read, when it could not. */
  why?: string;
}

/** `git status --porcelain=v1 --branch` read. */
export function parseGitStatus(text: string): Pick<GitState, "branch" | "changes"> {
  let branch = "";
  const changes: GitState["changes"] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith("## ")) {
      const b = line.slice(3);
      branch = b.startsWith("No commits yet on ") ? b.slice(18) : b.startsWith("HEAD (no branch)") ? "" : (b.split("...")[0] ?? "").split(" ")[0] ?? "";
      continue;
    }
    changes.push({ status: line.slice(0, 2).trim(), file: line.slice(3).replace(/^"|"$/g, "") });
  }
  return { branch, changes };
}

export type ReadGit = (dir: string, env: NodeJS.ProcessEnv) => GitState;

/** Whether git ignores `file` (project-relative) in the repository at `dir`. False outside git: nothing ignores it there. */
export function gitIgnores(dir: string, file: string, env: NodeJS.ProcessEnv): boolean {
  const git = onPath("git", env);
  if (!git) return false;
  const out = spawnSync(git, ["check-ignore", "-q", "--no-index", file], { cwd: dir, env, encoding: "utf8", shell: false, timeout: 20_000 });
  return out.status === 0;
}

export const defaultGit: ReadGit = (dir, env) => {
  const git = onPath("git", env);
  if (!git) return { repo: false, branch: "", changes: [], why: "git is not installed" };
  const out = spawnSync(git, ["status", "--porcelain=v1", "--branch", "--untracked-files=all"], { cwd: dir, env, encoding: "utf8", shell: false, timeout: 20_000 });
  if (out.status !== 0) return /not a git repository/i.test(out.stderr || "") ? { repo: false, branch: "", changes: [] } : { repo: false, branch: "", changes: [], why: (out.stderr || out.error?.message || "git status failed").trim().split("\n")[0] };
  return { repo: true, ...parseGitStatus(out.stdout) };
};

// ---------------------------------------------------------------------------
// Where the state will live, checked before anything is written: the key is
// empty, the bucket keeps versions, and the installed terraform can lock.
// ---------------------------------------------------------------------------

/** Each state bucket's own region, as GetBucketLocation answered it. A bucket name is global, so one map serves every project. */
const BUCKET_REGIONS = new Map<string, string>();

/**
 * Read the state bucket's own region once, read-only, so a bucket in another
 * region than the listing's is named with its own. Answers the region read and
 * the one given, or nothing when there is no s3 bucket or no way to ask.
 */
export async function learnBucketRegion(raw: unknown, s3: S3Reads | undefined, env: NodeJS.ProcessEnv): Promise<{ bucket: string; region: string; given: string } | undefined> {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bucket = typeof o.stateBucket === "string" ? o.stateBucket.trim().replace(/^s3:\/\//, "").replace(/\/+$/, "") : "";
  const given = typeof o.stateRegion === "string" ? o.stateRegion.trim() : "";
  if (o.stateWhere !== "s3" || !bucket || !BUCKET.test(bucket) || !s3?.bucketRegion) return undefined;
  if (!BUCKET_REGIONS.has(bucket)) {
    const r = await s3.bucketRegion(bucket, env);
    if (typeof r !== "string" || !REGION.test(r)) return undefined;
    BUCKET_REGIONS.set(bucket, r);
  }
  return { bucket, region: BUCKET_REGIONS.get(bucket)!, given };
}

export interface S3Reads {
  /** The bucket's own region, from GetBucketLocation, or why it could not be read. */
  bucketRegion?: (bucket: string, env: NodeJS.ProcessEnv) => Promise<string | { why: string }>;
  /** Whether an object is at `key`: true, false, or why it could not be read. */
  hasObject: (bucket: string, key: string, region: string, env: NodeJS.ProcessEnv) => Promise<boolean | { why: string; missingBucket?: boolean }>;
  /** The bucket's versioning status ("Enabled", "Suspended", ""), or why it could not be read. */
  versioning: (bucket: string, region: string, env: NodeJS.ProcessEnv) => Promise<string | { why: string }>;
  /** The bucket's default encryption ("AES256", "aws:kms", ""), or why it could not be read. */
  encryption?: (bucket: string, region: string, env: NodeJS.ProcessEnv) => Promise<string | { why: string }>;
}

function awsJson(args: string[], env: NodeJS.ProcessEnv): Promise<{ ok: true; doc: unknown } | { ok: false; why: string }> {
  const aws = env.AWS_BIN || onPath("aws", env);
  if (!aws) return Promise.resolve({ ok: false, why: "the AWS command line tool (aws) is not installed to ask" });
  return new Promise((done) => {
    let out = "";
    let err = "";
    let proc: ChildProcess;
    try {
      proc = nodeSpawn(aws, [...args, "--output", "json"], { env, stdio: ["ignore", "pipe", "pipe"], shell: false });
    } catch (e) {
      done({ ok: false, why: (e as Error).message });
      return;
    }
    const timer = setTimeout(() => proc.kill(), 30_000);
    proc.stdout?.on("data", (d) => (out += d));
    proc.stderr?.on("data", (d) => (err += d));
    proc.on("error", (e) => (clearTimeout(timer), done({ ok: false, why: e.message })));
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return done({ ok: false, why: (err || out).trim().split("\n").pop() ?? `aws exited ${code}` });
      try {
        done({ ok: true, doc: out.trim() ? JSON.parse(out) : {} });
      } catch {
        done({ ok: true, doc: {} });
      }
    });
  });
}

/** The AWS command line tool, as the account check already uses it. Both only read. */
export const defaultS3: S3Reads = {
  async bucketRegion(bucket, env) {
    const r = await awsJson(["s3api", "get-bucket-location", "--bucket", bucket], env);
    if (!r.ok) return { why: r.why };
    // us-east-1 answers no constraint; the oldest Ireland buckets answer EU.
    const c = String((r.doc as { LocationConstraint?: string | null }).LocationConstraint ?? "");
    return c === "" ? "us-east-1" : c === "EU" ? "eu-west-1" : c;
  },
  async hasObject(bucket, key, region, env) {
    const r = await awsJson(["s3api", "list-objects-v2", "--bucket", bucket, "--prefix", key, "--max-keys", "20", "--region", region], env);
    if (!r.ok) return { why: r.why, ...(/NoSuchBucket/.test(r.why) ? { missingBucket: true } : {}) };
    const contents = (r.doc as { Contents?: { Key?: string }[] }).Contents ?? [];
    return contents.some((c) => c.Key === key);
  },
  async versioning(bucket, region, env) {
    const r = await awsJson(["s3api", "get-bucket-versioning", "--bucket", bucket, "--region", region], env);
    if (!r.ok) return { why: r.why };
    return String((r.doc as { Status?: string }).Status ?? "");
  },
  async encryption(bucket, region, env) {
    const r = await awsJson(["s3api", "get-bucket-encryption", "--bucket", bucket, "--region", region], env);
    if (!r.ok) return /ServerSideEncryptionConfigurationNotFound/.test(r.why) ? "" : { why: r.why };
    const rules = (r.doc as { ServerSideEncryptionConfiguration?: { Rules?: { ApplyServerSideEncryptionByDefault?: { SSEAlgorithm?: string } }[] } }).ServerSideEncryptionConfiguration?.Rules ?? [];
    return String(rules[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm ?? "");
  },
};

export type TerraformVersion = (env: NodeJS.ProcessEnv) => string;

/** The installed terraform's version, or "" when it does not answer. */
export const defaultTerraformVersion: TerraformVersion = (env) => {
  const tf = onPath("terraform", env);
  if (!tf) return "";
  const out = spawnSync(tf, ["version", "-json"], { env, encoding: "utf8", shell: false, timeout: 20_000 });
  try {
    return String((JSON.parse(out.stdout) as { terraform_version?: string }).terraform_version ?? "");
  } catch {
    return /v(\d+\.\d+\.\d+)/.exec(out.stdout ?? "")?.[1] ?? "";
  }
};

/** The `required_version` a folder's terraform block gives, or "". */
export function requiredVersion(dir: string): string {
  for (const path of tfFiles(dir)) {
    try {
      const m = /^\s*required_version\s*=\s*"([^"]+)"/m.exec(readFileSync(path, "utf8"));
      if (m) return m[1]!;
    } catch {
      // next file
    }
  }
  return "";
}

export interface StateTarget {
  /** Where the unit's state will be, in words a person can check: `s3://b/k` or a path. */
  where: string;
  /** The key, for S3. */
  key: string;
  /** Nothing is there yet: false when something is (the edit is then refused), null when it could not be read. */
  empty: boolean | null;
  lockfile: boolean;
  terraformVersion: string;
  required: string;
  checks: Check[];
}

/** The line that makes a bucket, for the person to run: a cloud write behold never runs (web/cold-start-steps.js createBucketLine says the same). */
export function createBucketCommand(bucket: string, region: string): string {
  return `aws s3api create-bucket --bucket ${bucket} --region ${region}${region !== "us-east-1" ? ` --create-bucket-configuration LocationConstraint=${region}` : ""}`;
}

/** Everything about where a unit's state will live, checked now. Reads only. */
export async function stateTarget(projectDir: string, root: string, v: RunInputs, place: StatePlace, deps: { env: NodeJS.ProcessEnv; s3: S3Reads; tfVersion: TerraformVersion }): Promise<StateTarget> {
  const checks: Check[] = [];
  const dir = join(projectDir, root);
  const version = deps.tfVersion(deps.env);
  const required = requiredVersion(dir);
  const lockfile = place.kind === "s3" && supportsLockfile(version);
  let where = "";
  let key = "";
  let empty: boolean | null = null;
  if (place.kind === "local") {
    const file = localStatePath(v.deployment) || "terraform.tfstate";
    const path = v.deployment && v.stateLayout === "workspaces" ? join("terraform.tfstate.d", v.deployment, "terraform.tfstate") : file;
    where = root === "." ? path : `${root}/${path}`;
    empty = !existsSync(join(dir, path));
    checks.push(empty ? { key: "state-empty", status: "pass", text: `Nothing is at ${where} yet.` } : { key: "state-empty", status: "fail", text: `There is already a state file at ${where}. behold will not point this folder at it: a new state written over it would lose it.`, fix: "Move that file somewhere safe and keep it, or choose another place." });
    checks.push({ key: "local-safety", status: "warn", text: "A state file in the folder keeps no old versions and takes no lock. It holds secrets in plain text.", fix: "Keep it out of git and keep a copy elsewhere. An S3 bucket with versioning gives both." });
  } else {
    key = v.deployment && v.stateLayout === "workspaces" ? `env:/${v.deployment}/${stateKey(place.prefix, root)}` : stateKey(place.prefix, root, v.deployment);
    where = `s3://${place.bucket}/${key}`;
    const has = await deps.s3.hasObject(place.bucket, key, place.region, deps.env);
    if (has === false) {
      empty = true;
      checks.push({ key: "state-empty", status: "pass", text: `Nothing is at ${where} yet.` });
    } else if (has === true) {
      empty = false;
      checks.push({ key: "state-empty", status: "fail", text: `Something is already at ${where}. behold will not point this folder at it: it may be a state you need, and a new one written over it would lose it.`, fix: "Choose another key prefix, or move that object somewhere safe first." });
    } else if (has.missingBucket) {
      empty = true;
      checks.push({ key: "state-bucket", status: "fail", text: `The bucket ${place.bucket} does not exist yet.`, fix: `Create it with this line in your terminal: ${createBucketCommand(place.bucket, place.region)} Then check again.` });
    } else {
      checks.push({ key: "state-empty", status: "warn", text: `behold could not read whether something is at ${where}: ${has.why}.`, fix: `Check it yourself before going on: aws s3api head-object --bucket ${place.bucket} --key ${key}` });
    }
    // A missing bucket has no versioning to read; its own line above says what to do.
    const ver = typeof has === "object" && has.missingBucket ? undefined : await deps.s3.versioning(place.bucket, place.region, deps.env);
    if (ver === undefined) {
      // nothing to say of a bucket that is not there yet
    } else if (ver === "Enabled") checks.push({ key: "versioning", status: "pass", text: `The bucket keeps every version of each object, so an overwritten state can be got back.` });
    else checks.push({ key: "versioning", status: "warn", text: typeof ver === "string" ? `The bucket does not keep versions${ver ? ` (${ver})` : ""}. With versioning on, an overwritten state can be got back.` : `behold could not read the bucket's versioning: ${ver.why}.`, fix: `To check: aws s3api get-bucket-versioning --bucket ${place.bucket}. To turn it on (a cloud write you run yourself): aws s3api put-bucket-versioning --bucket ${place.bucket} --versioning-configuration Status=Enabled` });
    const enc = ver === undefined || !deps.s3.encryption ? undefined : await deps.s3.encryption(place.bucket, place.region, deps.env);
    if (enc === undefined) {
      // a bucket that is not there yet, or a reader that cannot tell
    } else if (typeof enc === "string" && enc) checks.push({ key: "encryption", status: "pass", text: `The bucket encrypts each object at rest (${enc}). The state holds secrets in plain text, so this matters.` });
    else checks.push({ key: "encryption", status: "warn", text: typeof enc === "string" ? "The bucket does not encrypt objects at rest. The state holds secrets in plain text." : `behold could not read the bucket's encryption: ${enc.why}.`, fix: `To check: aws s3api get-bucket-encryption --bucket ${place.bucket}. To turn it on (a cloud write you run yourself): aws s3api put-bucket-encryption --bucket ${place.bucket} --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'` });
    checks.push(lockfile ? { key: "locking", status: "pass", text: `terraform ${version} locks the state with a lock file in the bucket (use_lockfile = true in the backend block).` } : { key: "locking", status: "warn", text: version ? `terraform ${version} cannot lock the state in the bucket by itself (that needs 1.10 or later), so the backend block has no locking.` : "behold could not read terraform's version, so the backend block has no locking.", fix: "Run only one terraform at a time on this folder, or add a DynamoDB lock table to the backend block yourself." });
  }
  return { where, key, empty, lockfile, terraformVersion: version, required, checks };
}

// ---------------------------------------------------------------------------
// The check before a run. Every failing line carries what fixes it.
// ---------------------------------------------------------------------------

export interface Check {
  key: string;
  status: "pass" | "warn" | "fail";
  text: string;
  /** What to do about it, when it is not a pass. */
  fix?: string;
  /** The typed value to correct, when that is the fix. */
  field?: InputField;
  /** The run that fixes it, when one does. */
  run?: RunId;
  /** Matches the person can add in one go: import blocks they wrote by hand, as pairs lines. */
  pairs?: { address: string; id: string; line: string }[];
  /** The account the credentials are for, when the check read it: offered to the person to confirm, never taken without them. */
  account?: string;
}

export interface CheckAnswer {
  run: RunId;
  root?: string;
  /** The deployment, for a folder deployed more than once. */
  deployment?: string;
  ready: boolean;
  /** The line as a person would type it, run where `cwd` says. */
  line: string;
  cwd: string;
  effect: string;
  cloud: "read" | "none";
  projectFiles: string;
  again: string;
  checks: Check[];
}

export interface CheckDeps {
  projectDir: string;
  env: NodeJS.ProcessEnv;
  resolve: ResolveTool;
  identity: ReadIdentity;
  /** The roots behold found, project-relative. */
  roots: () => string[];
  /** The run going now in this project, if any. */
  active?: string;
  /** What to say of it: where it runs, when another process runs it. */
  activeText?: string;
  /** behold's cache directory for this project, where each unit keeps its plan and engine data. */
  cacheDir?: string;
  /** Read-only reads of the state bucket: whether a deployment's workspace or key is there before terraform runs in it. */
  s3?: S3Reads;
  /** Where each unit's state is kept, by unit key, as the guide recorded it. */
  targets?: Record<string, string>;
  /** The installed terraform's version, read before terraform init. */
  tfVersion?: TerraformVersion;
  /** Whether the engine takes -index-scope (pairs listings of other families than AWS). Default: ask the engine ({@link engineTakesIndexScope}). */
  engineScopes?: (tool: Resolved, env: NodeJS.ProcessEnv) => boolean | undefined;
  /** The addresses the engine's newest imports run wrote blocks for, its recovered generated values among them. */
  engineWrote?: (root: string, deployment: string) => string[];
}

/** The root a request names, when it is one behold found. */
export function rootOf(raw: unknown, roots: readonly string[]): string | undefined {
  return typeof raw === "string" && roots.includes(raw) ? raw : undefined;
}

/** An imports file without the import blocks for `addresses`, and without the variables those blocks read. */
export function withoutImports(text: string, addresses: readonly string[]): string {
  let out = text;
  for (const a of addresses) {
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const block = new RegExp(`\\n?import \\{\\s*\\n\\s*to\\s*=\\s*${esc}\\s*\\n\\s*id\\s*=\\s*([^\\n]+)\\n\\}\\n?`, "m");
    const m = block.exec(out);
    if (!m) continue;
    out = out.slice(0, m.index) + "\n" + out.slice(m.index + m[0].length);
    const v = /^var\.([A-Za-z0-9_-]+)$/.exec(m[1]!.trim())?.[1];
    if (v) out = out.replace(new RegExp(`\\n?variable "${v}" \\{[\\s\\S]*?\\n\\}\\n?`, "m"), "\n");
  }
  return out.replace(/\n{3,}/g, "\n\n");
}

export const SECRET_MASK = "(sensitive value)";

/**
 * A stream filter that masks each of `secrets` (6 characters or more). It
 * holds back the text after the last line break, so a value split across two
 * chunks is still whole when it is masked; `flush` lets the rest go.
 */
export function secretMasker(secrets: readonly string[]): (chunk: string, flush?: boolean) => string {
  const values = [...new Set(secrets.filter((v) => typeof v === "string" && v.length >= 6))].sort((a, b) => b.length - a.length);
  if (!values.length) return (chunk) => chunk;
  let pending = "";
  const mask = (t: string) => values.reduce((acc, v) => acc.split(v).join(SECRET_MASK), t);
  return (chunk, flush = false) => {
    const buf = pending + chunk;
    const cut = flush ? buf.length : buf.lastIndexOf("\n") + 1;
    // A very long line with no break is let go once it is far longer than any value.
    const at = !flush && cut === 0 && buf.length > 64 * 1024 ? buf.length - (values[0]!.length - 1) : cut;
    pending = buf.slice(at);
    return mask(buf.slice(0, at));
  };
}

/** Mask each of `secrets` in a file in place; true when the file changed. */
export function maskFileInPlace(path: string, secrets: readonly string[]): boolean {
  const before = readFileSafe(path);
  const after = secretMasker(secrets)(before, true);
  if (after === before) return false;
  writeFileSync(path, after);
  return true;
}

/** The line a person would type for a run. */
export function displayLine(id: RunId, v: RunInputs, ctx: ArgvContext, engineCommand = "choudoufu"): string {
  const e = COLD_START_RUN_TABLE[id];
  if (e.tool === "fetch") {
    const a = engineAsset(ENGINE_VERSION);
    return "url" in a ? `download ${a.url}` : `download choudoufu ${ENGINE_VERSION}`;
  }
  const pre = e.tool === "behold" ? "npx @intentius/behold" : e.tool === "chant" ? "npx @intentius/chant" : e.tool === "terraform" ? (v.deployment && v.stateLayout === "workspaces" ? `TF_WORKSPACE=${v.deployment} terraform` : "terraform") : engineCommand;
  return `${pre} ${e.argv(v, ctx).join(" ")}`;
}

/**
 * The import blocks in a generated imports file whose address the pairs file
 * does not have: blocks a person added by hand. Their `to` and `id`, read with
 * a pattern; a block whose id is not a literal string is left out.
 */
export function handImportBlocks(importsText: string, pairsText: string, engineWrote: ReadonlySet<string> = new Set()): { address: string; id: string }[] {
  if (!isWrittenImports(importsText)) return [];
  // A block the engine wrote itself (a generated value it read back) is no hand block.
  const paired = new Set([...pairedAddresses(pairsText), ...engineWrote]);
  const out: { address: string; id: string }[] = [];
  for (const m of importsText.matchAll(/^[ \t]*import\s*\{([^}]*)\}/gm)) {
    const to = /^\s*to\s*=\s*(\S+)\s*$/m.exec(m[1]!)?.[1];
    const idm = /^\s*id\s*=\s*("(?:[^"\\]|\\.)*")\s*$/m.exec(m[1]!)?.[1];
    if (!to || !idm || paired.has(to)) continue;
    let id = "";
    try {
      id = JSON.parse(idm) as string;
    } catch {
      continue;
    }
    if (id) out.push({ address: to, id });
  }
  return out;
}

/** Other units' import files in a folder: terraform reads every .tf file, so their blocks would go into this unit's state. */
export function otherImports(rootDir: string, mine: string): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(rootDir);
  } catch {
    return [];
  }
  return names.filter((n) => n !== mine && (n === "imports.tf" || /^imports\.[a-z0-9][a-z0-9_-]*\.tf$/.test(n))).sort();
}

// ---------------------------------------------------------------------------
// Code for live resources that have none: terraform's own generator. The list
// is the pairs reports' `unclaimed` group (the engine names each object's
// Terraform type and import id), less what any folder claims. The guide writes
// import blocks with no resource block, runs `terraform plan
// -generate-config-out=<file in behold's cache>`, and shows that file as a
// diff; nothing reaches the folder until the person accepts it.
// ---------------------------------------------------------------------------

export const GENERATED_IMPORTS_HEADER = "# Written by behold cold-start: import blocks for terraform's generator.";
/** The folder's file for the generated code; a fresh name when it is taken. */
export const GENERATED_CODE_FILE = "generated.tf";
/** The most objects the list shows at once. */
export const GENERATED_SHOWN_CAP = 50;

/** One live object no code claims, as a pairs report names it. */
export interface UnclaimedObject {
  type: string;
  id: string;
  name: string;
  tags: Record<string, string>;
  node: string;
  /** The owner its ownership tags name, when they name one other than the folder's own estate: never imported here. */
  foreign?: { key: string; owner: string };
}

/** Why an object another owner tagged gets no code here, said when the person names it. */
export function foreignWhy(o: UnclaimedObject): string {
  return o.foreign ? `${o.id} carries ${o.foreign.key}=${o.foreign.owner}: another owner's tag. behold imports nothing another owner tagged, so it writes no code for it.` : "";
}

/** The import blocks in a file: `to` and a literal `id`. */
export function importBlocksOf(text: string): { address: string; id: string }[] {
  const out: { address: string; id: string }[] = [];
  for (const m of text.matchAll(/^[ \t]*import\s*\{([^}]*)\}/gm)) {
    const to = /^\s*to\s*=\s*(\S+)\s*$/m.exec(m[1]!)?.[1];
    const idm = /^\s*id\s*=\s*("(?:[^"\\]|\\.)*")\s*$/m.exec(m[1]!)?.[1];
    if (!to || !idm) continue;
    try {
      out.push({ address: to, id: JSON.parse(idm) as string });
    } catch {
      // not a literal
    }
  }
  return out;
}

/** The resource addresses a folder's code declares (`type.name`), read off its resource lines. */
export function declaredAddresses(dir: string): Set<string> {
  const out = new Set<string>();
  for (const f of tfFiles(dir)) for (const m of readFileSafe(f).matchAll(/^[ \t]*resource\s+"([^"]+)"\s+"([^"]+)"/gm)) out.add(`${m[1]}.${m[2]}`);
  return out;
}

/** The units of a folder: "" alone, or each deployment named by a `<name>.pairs.jsonl`. */
function unitsIn(rootDir: string): string[] {
  const deps = new Set<string>();
  try {
    for (const n of readdirSync(rootDir)) {
      const m = /^([a-z0-9][a-z0-9_-]*)\.pairs\.jsonl$/.exec(n);
      if (m) deps.add(m[1]!);
    }
  } catch {
    // no folder
  }
  return deps.size ? [...deps].sort() : [""];
}

/** The object's name to show and to derive an address from: its listed name, else the last part of its id that reads as a name. */
export function objectName(o: Pick<UnclaimedObject, "name" | "id">): string {
  if (o.name) return o.name;
  const parts = o.id.split(/[/:]/).filter(Boolean);
  // A uuid or a hex id says nothing: the part before it names the object.
  for (let i = parts.length - 1; i >= 0; i--) if (!/^[0-9a-f-]{16,}$/i.test(parts[i]!)) return parts[i]!;
  return o.id;
}

/**
 * Every listed object no folder's code claims, across every folder: the
 * pairs reports' `unclaimed` groups, less each id a folder matched or holds
 * in its generated imports file. `batch` names the folder whose generated
 * imports file holds an id.
 */
/**
 * The unclaimed objects counted per listed scope, by the node id's family
 * and scope (aws/<account>/..., kubernetes/<cluster>/...), each with the
 * words that name it: "AWS account 123456789012".
 */
export function notInCodeByScope(all: readonly UnclaimedObject[], bases: ReadonlyMap<string, ListedBase> = new Map()): NotInCode[] {
  const n = new Map<string, number>();
  for (const o of all) {
    const [family = "", scope = ""] = o.node.split("/");
    const key = `${family}/${scope}`;
    n.set(key, (n.get(key) ?? 0) + 1);
  }
  return [...n]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, count]) => {
      const [family, scope] = key.split("/") as [string, string];
      const w = isFamily(family) ? FAMILY_WORDS[family] : undefined;
      const b = bases.get(key);
      // The bases only where they add up: every listed object of the kinds is the code's, the platform's, or one of these, and the code's own holds every listed object a match names.
      const adds = !!b && b.listed >= b.platform + count && b.listed - b.platform - count >= (b.matched ?? 0);
      return { where: w ? `${w.name} ${w.scope}${scope ? ` ${scope}` : ""}` : "the listing", count, ...(adds ? { listed: b!.listed, platform: b!.platform } : {}) };
    });
}

/** One scope's count of live resources no code claims, with the bases it is counted from when the listing was read. */
export interface NotInCode {
  where: string;
  count: number;
  /** The listed objects of the kinds the code's matches name. */
  listed?: number;
  /** Of those, the ones the platform made itself (the listing's platformMade fact). */
  platform?: number;
}

/** A scope's listed objects of the kinds this code uses, and how many of them the platform made itself. */
export interface ListedBase {
  listed: number;
  platform: number;
  /** The listed objects the matches name: the code's own is never fewer. */
  matched?: number;
}

/**
 * Per listed scope (family/scope), the bases of the count of resources with no
 * code: the objects of the scope's listing whose listed kind a match or an
 * unclaimed object of the pairs reports names, those of them the listing says
 * the platform made itself, and the listed objects the matches name. Each
 * entry counts toward the scope its own listing key names: a folder matched
 * against several families' listings carries them all in one report. A scope
 * whose listing cannot be read has none.
 */
export function listedBases(project: string, projectCache: string, store: string): Map<string, ListedBase> {
  const abs = resolve(project);
  const lower = (t: unknown) => (typeof t === "string" ? t.toLowerCase() : "");
  const scopeOf = (node: unknown) => (typeof node === "string" ? node.split("/").slice(0, 2).join("/") : "");
  // Per scope: its listing file (from each report's index, the main one's and each family's), the kinds and the matched objects.
  const files = new Map<string, string>();
  const kinds = new Map<string, Set<string>>();
  const matched = new Map<string, Set<string>>();
  const addKind = (node: unknown, t: unknown) => {
    const k = scopeOf(node);
    if (!k || !lower(t)) return;
    kinds.set(k, (kinds.get(k) ?? new Set<string>()).add(lower(t)));
  };
  for (const r of rootsOf(abs)) {
    const dir = join(abs, r.dir);
    for (const d of unitsIn(dir)) {
      const main = readPairsReport(projectCache, dir, r.dir, d);
      const at = dirname(pairsReportAt(projectCache, r.dir, d));
      let sides: string[] = [];
      try {
        sides = readdirSync(at).filter((n) => n.endsWith(".report.json") && join(at, n) !== pairsReportAt(projectCache, r.dir, d)).map((n) => readFileSafe(join(at, n)));
      } catch {
        // no cache folder
      }
      for (const text of [main, ...sides]) {
        const doc = jsonOf(text) as Record<string, any> | undefined;
        if (!doc) continue;
        const idx = doc.index && typeof doc.index === "object" ? doc.index : undefined;
        if (idx && typeof idx.scope === "string" && typeof idx.version === "string" && !/(^|\/)\.\.(\/|$)/.test(`${idx.scope}/${idx.version}`)) {
          const k = idx.scope.split("/").slice(1, 3).join("/");
          if (!files.has(k)) files.set(k, join(store, "index", idx.scope, idx.version));
        }
        for (const p of Array.isArray(doc.paired) ? doc.paired : []) {
          if (!p) continue;
          addKind(p.node, p.listed_type ?? p.listedType);
          if (typeof p.node === "string" && p.node) matched.set(scopeOf(p.node), (matched.get(scopeOf(p.node)) ?? new Set<string>()).add(p.node));
        }
        for (const c of Array.isArray(doc.needs_confirmation) ? doc.needs_confirmation : []) if (c && c.candidate) addKind(c.candidate.node, c.candidate.listed_type ?? c.candidate.listedType);
        for (const x of Array.isArray(doc.ambiguous) ? doc.ambiguous : []) for (const c of (x && Array.isArray(x.candidates) ? x.candidates : [])) if (c) addKind(c.node, c.listed_type ?? c.listedType);
        // The objects no code claims are of the kinds the code uses too: the count of them is said against the same kinds.
        for (const u of Array.isArray(doc.unclaimed) ? doc.unclaimed : []) if (u) addKind(u.node, u.listed_type ?? u.listedType);
      }
    }
  }
  const out = new Map<string, ListedBase>();
  for (const [k, set] of kinds) {
    const file = files.get(k);
    const doc = file ? (jsonOf(readFileSafe(file)) as { graph?: { nodes?: any[] } } | undefined) : undefined;
    const nodes = doc && doc.graph && Array.isArray(doc.graph.nodes) ? doc.graph.nodes : undefined;
    if (!nodes) continue;
    const b: ListedBase = { listed: 0, platform: 0, matched: (matched.get(k) ?? new Set()).size };
    for (const n of nodes) {
      if (!n || scopeOf(n.id) !== k || !set.has(lower(n.listedType))) continue;
      b.listed++;
      if (n.listedFacts && typeof n.listedFacts === "object" && n.listedFacts.platformMade) b.platform++;
    }
    out.set(k, b);
  }
  return out;
}

export function unclaimedObjects(project: string, held: (root: string, deployment: string) => readonly string[] = () => [], projectCache = ""): { all: UnclaimedObject[]; batch: Map<string, string> } {
  const abs = resolve(project);
  const claimed = new Set<string>();
  const claimedForms = new Map<string, Set<string>>();
  const batch = new Map<string, string>();
  const seen = new Map<string, UnclaimedObject>();
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  for (const r of rootsOf(abs)) {
    const dir = join(abs, r.dir);
    for (const b of importBlocksOf(readFileSafe(join(dir, GENERATED_IMPORTS_FILE)))) batch.set(b.id, r.dir);
    for (const d of unitsIn(dir)) {
      // The state's own ids and arns: the listing may name an object by a form no pairs line uses.
      for (const id of held(r.dir, d)) claimed.add(id);
      for (const l of readFileSafe(join(dir, pairsFileOf(d))).split(/\r?\n/)) {
        if (!isPairsLine(l)) continue;
        const id = (JSON.parse(l) as { id?: unknown }).id;
        if (typeof id === "string") claimed.add(id);
      }
      const doc = jsonOf(readPairsReport(projectCache, dir, r.dir, d)) as Record<string, unknown> | undefined;
      const pairLines = readFileSafe(join(dir, pairsFileOf(d))).split(/\r?\n/).filter(isPairsLine).map((l) => JSON.parse(l) as { address: string; id?: string });
      for (const [t, f] of heldIdForms(join(dir, localStatePath(d) || "terraform.tfstate"), pairLines, doc && Array.isArray(doc.paired) ? (doc.paired as { type?: string; id?: string; native_id?: string }[]) : [])) claimedForms.set(t, new Set([...(claimedForms.get(t) ?? []), ...f]));
      if (!doc) continue;
      for (const k of ["paired", "owned"]) for (const p of Array.isArray(doc[k]) ? (doc[k] as Record<string, unknown>[]) : []) for (const f of ["id", "native_id"]) if (str(p[f])) claimed.add(str(p[f]));
      for (const u of Array.isArray(doc.unclaimed) ? (doc.unclaimed as Record<string, unknown>[]) : []) {
        const id = str(u.id);
        const node = str(u.node) || id;
        if (!id || !str(u.type) || seen.has(node)) continue;
        const tags = u.tags && typeof u.tags === "object" && !Array.isArray(u.tags) ? (Object.fromEntries(Object.entries(u.tags as Record<string, unknown>).filter(([, v]) => typeof v === "string")) as Record<string, string>) : {};
        // The pairs report's owner: the estate its ownership tags name. Another estate's is never imported here.
        const owner = str(u.owner);
        const foreign = owner && owner !== str(doc.estate) ? { key: Object.keys(tags).find((k) => tags[k] === owner) ?? "owner", owner } : undefined;
        seen.set(node, { type: str(u.type), id, name: str(u.name), tags, node, ...(foreign ? { foreign } : {}) });
      }
    }
  }
  // Held under any of its ids, of its own type: a name where the listing gives a number, a self link.
  const heldAs = (o: UnclaimedObject) => {
    return formsMeet(claimedForms.get(o.type), idForms(o.id, o.name, o.node.split("/").slice(4).join("/")), o.node);
  };
  const all = [...seen.values()].filter((o) => !claimed.has(o.id) && !claimed.has(o.node.split("/").slice(4).join("/")) && !heldAs(o)).sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
  return { all, batch };
}

/** What a folder's matched resources share: the name stem most of them start with, and the tags at least half of them carry. */
export function folderSignals(matchedIds: readonly string[], tagSets: readonly Record<string, string>[]): { stem: string; tags: string[] } {
  const stem = commonStem(matchedIds);
  const n = new Map<string, number>();
  for (const t of tagSets) for (const [k, v] of Object.entries(t)) if (v) n.set(`${k}=${v}`, (n.get(`${k}=${v}`) ?? 0) + 1);
  const tags = tagSets.length
    ? [...n.entries()]
        .filter(([, c]) => c * 2 >= tagSets.length)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 8)
        .map(([k]) => k)
    : [];
  return { stem, tags };
}

/** Why an object looks like the folder's own, or "". */
export function relatedWhy(o: UnclaimedObject, s: { stem: string; tags: readonly string[] }): string {
  if (s.stem) {
    const flat = (x: string) => x.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+/, "");
    const parts = [objectName(o), o.name, ...o.id.split(/[/:]/)].filter(Boolean);
    if (parts.some((p) => p.startsWith(s.stem) || flat(p).startsWith(s.stem))) return `its name starts with the folder's prefix ${s.stem}`;
  }
  const tag = s.tags.find((t) => {
    const at = t.indexOf("=");
    return o.tags[t.slice(0, at)] === t.slice(at + 1);
  });
  return tag ? `it carries the tag ${tag}` : "";
}

/**
 * The list a folder shows: by default the objects that look like its own,
 * with a count of the rest; with a search, every object whose type, id or
 * name holds it. Never more than {@link GENERATED_SHOWN_CAP}.
 */
export function filterUnclaimed(all: readonly UnclaimedObject[], s: { stem: string; tags: readonly string[] }, q = ""): { shown: (UnclaimedObject & { why: string })[]; related: number; found: number; total: number } {
  const withWhy = all.map((o) => ({ ...o, why: relatedWhy(o, s) }));
  const related = withWhy.filter((o) => o.why).length;
  const needle = q.trim().toLowerCase();
  const pick = needle ? withWhy.filter((o) => `${o.type} ${o.id} ${o.name}`.toLowerCase().includes(needle)) : withWhy.filter((o) => o.why);
  return { shown: pick.slice(0, GENERATED_SHOWN_CAP), related, found: pick.length, total: all.length };
}

/** A valid, unique resource name from an object's name: lower case, words joined by underscores. */
export function resourceName(type: string, name: string, taken: ReadonlySet<string>): string {
  let base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "resource";
  if (!/^[a-z_]/.test(base)) base = `r_${base}`;
  let n = base;
  for (let i = 2; taken.has(`${type}.${n}`); i++) n = `${base}_${i}`;
  return n;
}

/** The text of a generated imports file. */
export function generatedImportsText(blocks: readonly { address: string; id: string }[]): string {
  if (!blocks.length) return "";
  return `${GENERATED_IMPORTS_HEADER}\n# terraform plan -generate-config-out writes code for each block that has no resource block.\n${blocks.map((b) => `\nimport {\n  to = ${b.address}\n  id = ${JSON.stringify(b.id)}\n}\n`).join("")}`;
}

/**
 * The edit of a folder's generated imports file for the objects picked: the
 * blocks whose code is already in the folder stay, each picked object gets a
 * block with a new address, and any other block goes (it was dropped).
 */
export function generatedImportsEdit(project: string, root: string, picks: readonly UnclaimedObject[]): FileEdit & { blocks: { address: string; id: string }[] } {
  const dir = join(resolve(project), root);
  const file = root === "." ? GENERATED_IMPORTS_FILE : `${root}/${GENERATED_IMPORTS_FILE}`;
  const had = existsSync(join(dir, GENERATED_IMPORTS_FILE));
  const before = readFileSafe(join(dir, GENERATED_IMPORTS_FILE));
  const declared = declaredAddresses(dir);
  const old = importBlocksOf(before);
  const keep = old.filter((b) => declared.has(b.address.replace(/\[.*\]$/, "")));
  const taken = new Set([...declared, ...keep.map((b) => b.address)]);
  const blocks = [...keep];
  for (const p of picks) {
    if (blocks.some((b) => b.id === p.id)) continue;
    const same = old.find((b) => b.id === p.id && b.address.startsWith(`${p.type}.`));
    const address = same && !taken.has(same.address) ? same.address : `${p.type}.${resourceName(p.type, objectName(p), taken)}`;
    taken.add(address);
    blocks.push({ address, id: p.id });
  }
  const after = generatedImportsText(blocks);
  const diff = lineDiff(before, after);
  return { root, file, sha: editSha(before, diff), created: !had, after, diff, blocks };
}

/** The import blocks of a folder's generated imports file that have no code yet: the batch the generator writes code for. */
export function openBatch(rootDir: string): { address: string; id: string }[] {
  const declared = declaredAddresses(rootDir);
  return importBlocksOf(readFileSafe(join(rootDir, GENERATED_IMPORTS_FILE))).filter((b) => !declared.has(b.address.replace(/\[.*\]$/, "")));
}

/** What the generator wrote: each address it wrote code for, terraform's error lines, the addresses an error names, and those it wrote nothing for. */
export function readGeneration(code: string, output: string, batch: readonly string[]): { written: string[]; errors: string[]; failed: string[]; missing: string[] } {
  const written = [...code.matchAll(/^resource\s+"([^"]+)"\s+"([^"]+)"/gm)].map((m) => `${m[1]}.${m[2]}`);
  const lines = output.split(/\r?\n/).map((l) =>
    l
      .replace(/\u001b\[[0-9;]*m/g, "")
      .replace(/^[\s│╷╵]+/, "")
      .trimEnd(),
  );
  const errors: string[] = [];
  const failed = new Set<string>();
  let inError = false;
  for (const l of lines) {
    if (/^Error: /.test(l)) inError = true;
    else if (/^(Warning: |Plan: |Terraform |OpenTofu )/.test(l)) inError = false;
    if (!inError || !l) continue;
    errors.push(l);
    const w = /^with ([^,\s]+),?$/.exec(l);
    if (w) failed.add(w[1]!);
  }
  return { written, errors: errors.slice(0, 60), failed: [...failed].filter((a) => batch.includes(a)), missing: batch.filter((a) => !written.includes(a)) };
}

/** A fresh name for the generated code in a folder: generated.tf, then generated-2.tf and on. Never a file that is there. */
export function freshCodeFile(rootDir: string): string {
  if (!existsSync(join(rootDir, GENERATED_CODE_FILE))) return GENERATED_CODE_FILE;
  for (let i = 2; ; i++) if (!existsSync(join(rootDir, `generated-${i}.tf`))) return `generated-${i}.tf`;
}

/** The tags each managed resource carries in a plan read (`show -json`): its prior state, else its planned values. */
/** The id and arn of each managed resource in a plan's prior state: what the state holds, in the state's own id forms. */
/**
 * Each managed instance's address in a plan's prior state, as terraform
 * state list prints it: the state the plan read, wherever it is kept.
 */
export function stateAddresses(doc: unknown): string[] | undefined {
  const root = (doc as { prior_state?: { values?: { root_module?: unknown } } } | undefined)?.prior_state?.values?.root_module;
  if (!root || typeof root !== "object") return undefined;
  const out: string[] = [];
  const walk = (m: unknown) => {
    const mod = m as { resources?: unknown[]; child_modules?: unknown[] } | undefined;
    for (const r of Array.isArray(mod?.resources) ? mod!.resources : []) {
      const x = r as { mode?: unknown; address?: unknown };
      if (x.mode === "managed" && typeof x.address === "string") out.push(x.address);
    }
    for (const c of Array.isArray(mod?.child_modules) ? mod!.child_modules : []) walk(c);
  };
  walk(root);
  return out.sort();
}

/** On a kept plan read's resource: the top-level arguments its values hold as null. Names only. */
export const STATE_NULLS = "behold_null";

/**
 * The arguments a state holds no value for, as "<address>.<argument>": from a
 * plan read's prior state as kept ({@link STATE_NULLS}), or from a state file.
 */
export function stateNullArgs(doc: unknown, stateFile = ""): Set<string> {
  const out = new Set<string>();
  const root = (doc as { prior_state?: { values?: { root_module?: unknown } } } | undefined)?.prior_state?.values?.root_module;
  const walk = (m: unknown) => {
    const mod = m as { resources?: unknown[]; child_modules?: unknown[] } | undefined;
    for (const r of Array.isArray(mod?.resources) ? mod!.resources : []) {
      const x = r as { mode?: unknown; address?: unknown; [STATE_NULLS]?: unknown };
      if (x.mode === "managed" && typeof x.address === "string" && Array.isArray(x[STATE_NULLS])) for (const k of x[STATE_NULLS]) if (typeof k === "string") out.add(`${x.address}.${k}`);
    }
    for (const c of Array.isArray(mod?.child_modules) ? mod!.child_modules : []) walk(c);
  };
  if (root && typeof root === "object") walk(root);
  if (stateFile) {
    try {
      const st = JSON.parse(readFileSync(stateFile, "utf8")) as { resources?: { mode?: string; module?: string; type?: string; name?: string; instances?: { index_key?: string | number; attributes?: Record<string, unknown> }[] }[] };
      for (const r of st.resources ?? []) {
        if (r.mode !== "managed" || !r.type || !r.name) continue;
        for (const i of r.instances ?? []) {
          const key = i.index_key === undefined ? "" : typeof i.index_key === "number" ? `[${i.index_key}]` : `[${JSON.stringify(i.index_key)}]`;
          const address = `${r.module ? `${r.module}.` : ""}${r.type}.${r.name}${key}`;
          for (const [k, v] of Object.entries(i.attributes ?? {})) if (v === null) out.add(`${address}.${k}`);
        }
      }
    } catch {
      // no state file
    }
  }
  return out;
}

/**
 * The arguments kept live that the state holds no value for, each once as
 * "<address>.<argument>": every argument an ignore_changes edit of this
 * recovery keeps (and did not take out again) that the import read had no
 * value for (the edit's secret mark) or that the state holds as null, and
 * every secret the provider's update decided at apply that the state holds as
 * null. Derived from the edits ledger and the state read, whichever question
 * led to them.
 */
export function keptLiveNotHeld(edits: readonly { kind: string; address?: string; attributes?: string[]; removed?: boolean; secret?: boolean }[], accepted: readonly { address: string; attributes: string[]; kind: string; unknown?: boolean }[], nulls: ReadonlySet<string>): string[] {
  const on = new Map<string, boolean>();
  for (const e of edits) {
    if (e.kind !== "ignore_changes" || !e.address) continue;
    for (const a of e.attributes ?? []) {
      const k = `${e.address}.${a}`;
      if (e.removed) on.delete(k);
      else if (e.secret || nulls.has(k)) on.set(k, true);
    }
  }
  for (const c of accepted) if (c.kind === "overwrite" && c.unknown) for (const a of c.attributes) if (nulls.has(`${c.address}.${a}`)) on.set(`${c.address}.${a}`, true);
  return [...on.keys()];
}

export function stateIds(doc: unknown): string[] {
  const d = doc as { prior_state?: { values?: { root_module?: unknown } } } | undefined;
  const out = new Set<string>();
  const walk = (m: unknown) => {
    const mod = m as { resources?: unknown[]; child_modules?: unknown[] } | undefined;
    for (const r of Array.isArray(mod?.resources) ? mod!.resources : []) {
      const x = r as { mode?: unknown; values?: Record<string, unknown> };
      if (x.mode !== "managed") continue;
      for (const k of ["id", "arn"]) if (typeof x.values?.[k] === "string" && x.values[k]) out.add(x.values[k] as string);
    }
    for (const c of Array.isArray(mod?.child_modules) ? mod!.child_modules : []) walk(c);
  };
  walk(d?.prior_state?.values?.root_module);
  return [...out];
}

/**
 * The one folder an object looks like, and why: the folder whose tags it
 * carries, else the one whose longer name prefix it starts with. Two folders
 * with the same claim give it to neither.
 */
export function ownerOf(o: UnclaimedObject, signals: ReadonlyMap<string, { stem: string; tags: readonly string[] }>): { root: string; why: string } | undefined {
  let best: { root: string; why: string; score: number } | undefined;
  let tie = false;
  for (const [root, s] of signals) {
    const why = relatedWhy(o, s);
    if (!why) continue;
    const score = why.startsWith("it carries") ? 10_000 : s.stem.length;
    if (!best || score > best.score) {
      best = { root, why, score };
      tie = false;
    } else if (score === best.score) tie = true;
  }
  return best && !tie ? { root: best.root, why: best.why } : undefined;
}

export function planTags(doc: unknown): Record<string, string>[] {
  const d = doc as { prior_state?: { values?: { root_module?: unknown } }; planned_values?: { root_module?: unknown } } | undefined;
  const out = new Map<string, Record<string, string>>();
  const walk = (m: unknown) => {
    const mod = m as { resources?: unknown[]; child_modules?: unknown[] } | undefined;
    for (const r of Array.isArray(mod?.resources) ? mod!.resources : []) {
      const x = r as { address?: unknown; mode?: unknown; values?: Record<string, unknown> };
      if (x.mode !== "managed" || typeof x.address !== "string" || out.has(x.address)) continue;
      const t = [x.values?.tags_all, x.values?.tags].find((v) => v && typeof v === "object" && !Array.isArray(v)) as Record<string, unknown> | undefined;
      out.set(x.address, Object.fromEntries(Object.entries(t ?? {}).filter(([, v]) => typeof v === "string")) as Record<string, string>);
    }
    for (const c of Array.isArray(mod?.child_modules) ? mod!.child_modules : []) walk(c);
  };
  walk(d?.prior_state?.values?.root_module);
  walk(d?.planned_values?.root_module);
  return [...out.values()].filter((t) => Object.keys(t).length);
}

/** Everything a run needs, checked now. `ready` is true when nothing failed. */
export async function checkRun(id: RunId, rawRoot: unknown, raw: unknown, deps: CheckDeps): Promise<CheckAnswer> {
  const e = COLD_START_RUN_TABLE[id];
  const learned = (id === "tfinit" || id === "tfplan" || id === "generate") ? await learnBucketRegion(raw, deps.s3, deps.env) : undefined;
  const { inputs, problems } = parseInputs(raw, deps.projectDir);
  const checks: Check[] = [];
  if (learned && learned.region !== learned.given) checks.push({ key: "state-region", status: "pass", text: `The bucket ${learned.bucket} is in ${learned.region}, so the state's backend names ${learned.region}.` });
  const root = e.perRoot ? rootOf(rawRoot, deps.roots()) : undefined;
  if (e.perRoot && root === undefined) checks.push({ key: "root", status: "fail", text: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository.`, fix: "Pick a folder from the list." });
  for (const p of problems) checks.push({ key: `value:${p.field}`, status: "fail", text: p.text, fix: "Correct the value.", field: p.field });
  for (const p of missingInputs(id, inputs)) if (!problems.some((q) => q.field === p.field)) checks.push({ key: `value:${p.field}`, status: "fail", text: p.text, fix: "Type it in the box above.", field: p.field });
  if (deps.active) checks.push({ key: "busy", status: "fail", text: deps.activeText ?? `Another run is going now (${deps.active}).`, fix: "Wait for it to finish, or cancel it." });
  const tool = deps.resolve(e.tool, deps.env);
  if ("missing" in tool) checks.push({ key: "tool", status: "fail", text: tool.missing, fix: tool.fix, ...(tool.run ? { run: tool.run } : {}) });
  else if (e.tool !== "fetch") checks.push({ key: "tool", status: "pass", text: `Runs ${tool.from}.` });
  const rootDir = root !== undefined ? join(resolve(deps.projectDir), root) : resolve(deps.projectDir);
  const cacheDir = deps.cacheDir ?? join(beholdCacheDir(deps.projectDir), "cold-start", layoutKey(deps.projectDir));
  const unitDir = unitCacheDir(cacheDir, root ?? ".", inputs.deployment);
  const files = unitFiles(root ?? ".", inputs, unitDir, existsSync(join(rootDir, ESTATE_FILE)));
  const unitName = root === undefined ? "" : inputs.deployment ? `${root} (${inputs.deployment})` : root;
  if (root !== undefined && inputs.varFile && !(existsSync(join(rootDir, inputs.varFile)) && statSync(join(rootDir, inputs.varFile)).isFile())) {
    checks.push({ key: "value:varFile", status: "fail", text: `There is no file ${inputs.varFile} in ${root}.`, fix: "Name the deployment's variables file as it is in the folder.", field: "varFile" });
  }
  if (root !== undefined && (id === "init" || id === "dryrun" || id === "releasedry")) {
    if (!existsSync(join(rootDir, ESTATE_FILE))) checks.push({ key: "estate-file", status: "fail", text: `${root} has no ${ESTATE_FILE} yet.`, fix: "Write the folder's file with the button above first." });
  }
  if (root !== undefined && (id === "dryrun" || id === "releasedry" || id === "outputs" || id === "outputsplan") && !enginePrepared(unitDir)) {
    checks.push({ key: "engine-init", status: "fail", text: `${unitName} is not prepared yet.`, fix: "Prepare it first.", run: "init" });
  }
  if (root !== undefined && (id === "dryrun" || id === "imports") && !existsSync(join(rootDir, files.pairs))) {
    checks.push({ key: "pairs-file", status: "fail", text: `${unitName} has no ${files.pairs} yet.`, fix: "Match it in step 4 first.", run: "pair" });
  }
  if (root !== undefined && (id === "imports" || id === "pairimports")) {
    const hand = handImportBlocks(readFileSafe(join(rootDir, files.imports)), readFileSafe(join(rootDir, files.pairs)), new Set(deps.engineWrote ? deps.engineWrote(root, inputs.deployment) : []));
    if (hand.length) {
      const names = hand.map((h) => h.address).join(", ");
      checks.push({
        key: "hand-imports",
        status: "fail",
        text: `${files.imports} has ${hand.length === 1 ? "an import block" : "import blocks"} you added by hand: ${names}. The guide writes this file from the matches, so writing it again would lose ${hand.length === 1 ? "it" : "them"}.`,
        fix: "Add them as matches. Then write the file again.",
        pairs: hand.map((h) => ({ ...h, line: JSON.stringify({ address: h.address, id: h.id, from: "hand" }) })),
      });
    }
  }
  if (root !== undefined && id === "tfinit" && deps.tfVersion) {
    for (const n of versionNotes(rootDir, deps.tfVersion(deps.env), requiredVersion(rootDir))) checks.push({ key: "versions", status: n.status, text: n.text, ...(n.status === "fail" ? { fix: "Then run it again." } : {}) });
  }
  if (root !== undefined && (id === "imports" || id === "pairimports" || id === "tfinit" || id === "tfplan")) {
    const others = otherImports(rootDir, files.imports);
    if (others.length) checks.push({ key: "other-imports", status: "fail", text: `${others.join(", ")} ${others.length === 1 ? "is" : "are"} still in ${root}. terraform reads every .tf file in a folder, so ${others.length === 1 ? "its" : "their"} import blocks would go into this deployment's state too.`, fix: `Finish that deployment first. Apply it and plan it again here. behold removes its imports file once the plan says no changes. A file you wrote yourself you remove by hand: cd ${root} && rm ${others.join(" ")}` });
  }
  if (root !== undefined && (id === "tfinit" || id === "tfplan")) {
    const cloud = findCloudBlock(rootDir);
    const json = cloud ? undefined : hostedJsonFile(rootDir);
    if (json) checks.push({ key: "cloud-block", status: "fail", text: `${root}/${json} still sends the state to the hosted platform. behold does not edit .tf.json files.`, fix: "Replace its cloud entry by hand with the backend shown above. Then check again." });
    if (cloud) checks.push({ key: "cloud-block", status: "fail", text: `${root}/${cloud.file} still sends the state to the hosted platform (its cloud block).`, fix: "Apply the edit shown above, which points the folder at where its state will live." });
    // Once a local state is back, behold has removed the imports file: a plan then needs none.
    const stateBack = inputs.stateWhere === "local" && existsSync(join(rootDir, localStatePath(inputs.deployment) || "terraform.tfstate"));
    if (!stateBack && !existsSync(join(rootDir, files.imports)) && !existsSync(join(rootDir, GENERATED_IMPORTS_FILE))) checks.push({ key: "imports-file", status: "fail", text: `${unitName} has no ${files.imports} yet.`, fix: "Write it with the button above.", run: "imports" });
  }
  // A workspace the s3 backend has not seen is made on first use: terraform writes an empty state and takes a lock for it. behold never writes to the bucket, so the person makes it.
  if (root !== undefined && (id === "tfinit" || id === "tfplan" || id === "generate") && inputs.deployment && inputs.stateLayout === "workspaces" && inputs.stateWhere === "s3") {
    const p = statePlace(inputs);
    if ("place" in p && p.place.kind === "s3") {
      const key = `env:/${inputs.deployment}/${stateKey(p.place.prefix, root)}`;
      const where = `s3://${p.place.bucket}/${key}`;
      const line = `${root === "." ? "" : `cd ${root} && `}terraform init -reconfigure && terraform workspace new ${inputs.deployment}`;
      const has = deps.s3 ? await deps.s3.hasObject(p.place.bucket, key, p.place.region, deps.env) : { why: "behold has no way to read the bucket here" };
      if (has === true) checks.push({ key: "workspace", status: "pass", text: `The ${inputs.deployment} workspace is in the bucket (${where}).` });
      else if (has === false || has.missingBucket) checks.push({ key: "workspace", status: "fail", text: `The ${inputs.deployment} workspace is not in the bucket yet (${where}). terraform makes it on first use by writing an empty state there. behold writes nothing to the bucket, so you make it.`, fix: `Run this yourself in your terminal, then check again: ${line}` });
      else checks.push({ key: "workspace", status: "fail", text: `behold could not read whether the ${inputs.deployment} workspace is in the bucket (${where}): ${has.why}. terraform would write an empty state there if it is not.`, fix: `Check it yourself: aws s3api head-object --bucket ${p.place.bucket} --key ${key}. If it is not there, run: ${line}` });
    }
  }
  // Each deployment's own key, before its init names it: the folder's backend edit checked only the first deployment's.
  if (root !== undefined && id === "tfinit" && inputs.deployment && inputs.stateLayout !== "workspaces" && inputs.stateWhere === "s3") {
    const p = statePlace(inputs);
    if ("place" in p && p.place.kind === "s3") {
      // The person's own backend file, kept, names the key init uses.
      const own = backendFileSettings(readFileSafe(join(rootDir, backendFileOf(inputs.deployment))));
      const key = own.key || stateKey(p.place.prefix, root, inputs.deployment);
      const bucket = own.bucket || p.place.bucket;
      const where = `s3://${bucket}/${key}`;
      const has = deps.s3 ? await deps.s3.hasObject(bucket, key, p.place.region, deps.env) : { why: "behold has no way to read the bucket here" };
      if (has === false) checks.push({ key: "state-empty", status: "pass", text: `Nothing is at ${where} yet.` });
      else if (has === true) checks.push(deps.targets?.[unitKey(root, inputs.deployment)] === where ? { key: "state-empty", status: "pass", text: `${unitName}'s state is at ${where}.` } : { key: "state-empty", status: "fail", text: `Something is already at ${where}. behold will not point ${unitName} at it: it may be a state you need, and a new one written over it would lose it.`, fix: "Choose another key prefix, or move that object somewhere safe first." });
      else if (!has.missingBucket) checks.push({ key: "state-empty", status: "warn", text: `behold could not read whether something is at ${where}: ${has.why}.`, fix: `Check it yourself before going on: aws s3api head-object --bucket ${bucket} --key ${key}` });
    }
  }
  if (root !== undefined && id === "tfplan" && inputs.deployment) {
    const other = initializedForOther(rootDir, files.backendConfig);
    if (other) checks.push({ key: "backend-of-other", status: "fail", text: `${root} was last set up for another deployment: its backend has ${other}. A plan now would read that deployment's state.`, fix: `Run terraform init for ${inputs.deployment} first.`, run: "tfinit" });
  }
  if (root !== undefined && id === "generate") {
    if (inputs.deployment || unitsIn(rootDir).some(Boolean)) checks.push({ key: "deployments", status: "fail", text: `${root} is deployed more than once. Code written here would go into each deployment's state.`, fix: "Write code for these resources in a folder deployed once." });
    else if (!openBatch(rootDir).length) checks.push({ key: "generated-imports", status: "fail", text: `${root} has no import blocks waiting for code.`, fix: "Pick the resources first." });
    if (findCloudBlock(rootDir)) checks.push({ key: "cloud-block", status: "fail", text: `${root} still sends the state to the hosted platform (its cloud block).`, fix: "Get its state back first." });
    else if (!existsSync(join(rootDir, ".terraform"))) checks.push({ key: "tfinit", status: "fail", text: `${root} has had no terraform init yet.`, fix: "Run terraform init first.", run: "tfinit" });
  }
  if (root !== undefined && id === "tfshow" && !existsSync(files.planFile)) {
    checks.push({ key: "plan-file", status: "fail", text: `${unitName} has no saved plan yet.`, fix: "Run terraform plan first.", run: "tfplan" });
  }
  if ((id === "pair" || id === "pairimports") && !existsSync(userIndexDir(deps.env))) {
    checks.push({ key: "listing", status: "fail", text: "There is no listing of the account on this computer yet.", fix: "List the account first (step 2).", run: "list" });
  }
  // A folder whose code uses another family than AWS is paired against that family's listing: the engine must take -index-scope.
  if (root !== undefined && (id === "pair" || id === "pairimports") && !("missing" in tool)) {
    const others = folderFamilies(rootDir).filter((f) => f.family !== "aws");
    if (others.length && (deps.engineScopes ?? ((t, env) => engineTakesIndexScope(t.cmd, t.pre, env)))(tool, deps.env) === false) {
      const names = others.map((f) => FAMILY_WORDS[f.family].name).join(" and ");
      checks.push({ key: "engine-families", status: "fail", text: `${ENGINE_AWS_ONLY} ${unitName} uses ${names}: its resources there cannot be matched with it.`, fix: `Put an engine that pairs ${names} listings in place (CHOUDOUFU_BIN names one), then run this again.` });
    }
    for (const f of others) {
      if (!deps.cacheDir) break;
      const listed = [fileKey("list", undefined, "", f.family), fileKey("relist", undefined, "", f.family)].some((k) => (jsonOf(readFileSafe(join(deps.cacheDir!, `${k}.json`))) as { state?: string } | undefined)?.state === "succeeded");
      if (!listed) checks.push({ key: `listing-${f.family}`, status: "fail", text: `${unitName} uses ${FAMILY_WORDS[f.family].name}, and there is no listing of its ${FAMILY_WORDS[f.family].scope} yet.`, fix: `List the ${FAMILY_WORDS[f.family].scope} first (step 2).`, run: "list" });
    }
  }
  const listFamily = otherFamily(id, inputs);
  if (listFamily) checks.push({ key: "credentials", status: "pass", text: listFamily === "kubernetes" ? `Credentials: the kubeconfig ${inputs.kubeconfig ?? ""}, context ${inputs.context ?? ""}.` : `Credentials: ${(FAMILY_TOKENS[listFamily] ?? []).some((n) => deps.env[n]) ? "the token in your environment" : (listFamily === "azure" || listFamily === "gcp") && toolOnPath(TOKEN_COMMANDS[listFamily].tool, deps.env) ? `your ${TOKEN_COMMANDS[listFamily].tool} sign-in: behold asks ${TOKEN_COMMANDS[listFamily].tool} for a token for each listing, and keeps it in memory only` : "the credential package beside behold"}.` });
  else if (e.cloud === "read" && e.tool !== "fetch") checks.push({ key: "credentials", status: "pass", text: `Credentials: ${awsCredentialSource(deps.env)}.` });
  if (((id === "list" || id === "relist") && !listFamily) || (root !== undefined && inputs.deployment && inputs.account && e.cloud === "read")) {
    const who = await deps.identity(deps.env);
    if (who.account === undefined) {
      checks.push({ key: "account", status: "warn", text: `behold could not confirm which account these credentials are for: ${who.why}.`, fix: "Check the account yourself before you run this. If the credentials have expired, log in again in your terminal and press check again." });
    } else if (inputs.account && who.account !== inputs.account) {
      checks.push(
        id === "list" || id === "relist"
          ? { key: "account", status: "fail", text: `These credentials are for account ${who.account}, and you typed ${inputs.account}. behold will not list a different account from the one you typed.`, fix: `Type ${who.account} if that is the account the resources are in, or restart behold with credentials for ${inputs.account}.`, field: "account" }
          : { key: "account", status: "fail", text: `These credentials are for account ${who.account}, and the ${inputs.deployment} deployment is in account ${inputs.account}. behold will not read it with another account's credentials.`, fix: `Restart behold from a terminal with credentials for ${inputs.account}, or correct the deployment's account.` },
      );
    } else if (inputs.account) {
      checks.push({ key: "account", status: "pass", text: `The credentials are for account ${who.account} (${who.how}).` });
    } else {
      checks.push({ key: "account", status: "fail", text: `The credentials are for account ${who.account}. Type it to confirm that is the account the resources are in.`, fix: `Type ${who.account} in the account box.`, field: "account", account: who.account });
    }
  }
  const store = dataDir(deps.env);
  const engineCommand = findEngine(deps.env)?.command ?? "choudoufu";
  const shown: RunInputs = { ...inputs, account: inputs.account || "<id>", regions: inputs.regions.length ? inputs.regions : ["<regions>"], bucket: inputs.bucket || "<bucket>", bucketRegion: inputs.bucketRegion || "<region>", log: inputs.log || "<log>" };
  return {
    run: id,
    ...(root !== undefined ? { root } : {}),
    ...(root !== undefined && inputs.deployment ? { deployment: inputs.deployment } : {}),
    ready: !checks.some((c) => c.status === "fail"),
    line: `${e.prepare && root !== undefined && !enginePrepared(unitDir) ? `${engineCommand} ${PREPARE_ARGV.join(" ")} && ` : ""}${displayLine(id, shown, { store, unit: files }, engineCommand)}`,
    cwd: root ?? ".",
    effect: e.effect,
    cloud: e.cloud,
    projectFiles: e.projectFiles,
    again: e.again,
    checks,
  };
}

// ---------------------------------------------------------------------------
// The runs: one at a time per project, each kept with its output.
// ---------------------------------------------------------------------------

export type RunState = "running" | "succeeded" | "failed" | "cancelled" | "interrupted" | "timed-out";

export interface RunRecord {
  run: RunId;
  /** The root, for a per-root run. */
  root?: string;
  /** Unique per start. */
  runId: string;
  line: string;
  from?: string;
  cwd: string;
  startedAt: string;
  endedAt?: string;
  state: RunState;
  exit?: number | null;
  signal?: string | null;
  pid?: number;
  /** Bytes of output kept. */
  bytes: number;
  truncated?: boolean;
  /** The tool could not be started at all. */
  startError?: string;
  /** The last lines of output, for a failure's own message. */
  tail?: string[];
  /** What the listing wrote, read off its verdict line. */
  result?: { version?: string; scopeKey?: string; unread?: ListingUnread };
  /** The bucket check: whether the engine takes the records bucket as it is, and each setting it refused. */
  bucketCheck?: { correct: boolean; failing: { setting: string; found: string }[] };
  /** For imports: each pair that got no import block, and the engine's reason. */
  leftOut?: { address: string; reason: string }[];
  /** For logpairs: what behold added to the pairs file and what it left out. */
  merged?: { added: number; skipped: { line: string; why: string }[] };
  /** A log read for matches: the addresses whose last operation there started and did not finish before an error. */
  unfinished?: string[];
  /** A plan read (tfshow): the sha256 of its `show -json` document. The document can hold secrets, so the record keeps the hash only. */
  planSha256?: string;
  /** For a plan: the hash of the folder's person files when it started (codePrint). */
  codeSha?: string;
  /** For a check: the hash of what its outcome turns on outside the files (checkEnvPrint). No value is kept. */
  envSha?: string;
  /** For a plan: the hash of every file it read (planInputPrint), as the folder stood when it started, or after behold's own clean-up at its end. */
  inputSha?: string;
  /** For a plan: the hash of the files it read alone, with no answers. A later process, which holds none of the answers, reads the plan as of its files. */
  fileSha?: string;
  /** terraform init: what `terraform version -json` said after it. */
  versions?: { terraform: string; providers: { source: string; version: string }[] };
  /** The deployment, for a folder deployed more than once. */
  deployment?: string;
  /** A listing of another family than AWS, and the scope id it is stored under. */
  family?: Family;
  scopeId?: string;
  /** The process that started it. Only it stops the run; another reader reaps it once that process is gone. */
  owner?: RunOwner;
  /** The owner's last stamp while it runs. */
  beat?: string;
  /** Set when read: a run going in another process, the command's ("terminal") or a serve's ("behold"). */
  elsewhere?: "terminal" | "behold";
  /** The folder's lock file could not be put back after an engine call. */
  lockProblem?: string;
  /** terraform's generator: the file in behold's cache, the batch it ran on, what it wrote code for, its error lines, and the addresses an error names or it wrote nothing for. */
  generation?: { file: string; batch: { address: string; id: string }[]; written: string[]; errors: string[]; failed: string[]; missing: string[] };
}

/** The pairs an -imports-out run wrote no block for: entries it refused or found missing. */
export function importsLeftOut(doc: unknown): { address: string; reason: string }[] {
  const entries = doc && typeof doc === "object" && Array.isArray((doc as { entries?: unknown }).entries) ? (doc as { entries: unknown[] }).entries : [];
  const out: { address: string; reason: string }[] = [];
  for (const e of entries) {
    if (!e || typeof e !== "object") continue;
    const { address, status, reason } = e as { address?: unknown; status?: unknown; reason?: unknown };
    if (typeof address === "string" && (status === "REFUSED" || status === "MISSING")) out.push({ address, reason: typeof reason === "string" ? reason : "" });
  }
  return out;
}

/** The -ids report of an imports run: a pairimports run's document is the pairing report with it under imports_out. */
export function importsDoc(id: RunId, doc: unknown): unknown {
  if (id !== "pairimports") return doc;
  return doc && typeof doc === "object" ? (doc as { imports_out?: unknown }).imports_out : undefined;
}

/** Of an imports run and a pairimports run, the one that ended last: that one wrote the imports file there now. */
export function newestImportsRun<R extends { startedAt: string; endedAt?: string | null }>(imports: R | undefined, pairimports: R | undefined): "imports" | "pairimports" | undefined {
  if (!imports) return pairimports ? "pairimports" : undefined;
  if (!pairimports) return "imports";
  const at = (r: R) => Date.parse(r.endedAt ?? r.startedAt);
  return at(pairimports) > at(imports) ? "pairimports" : "imports";
}

/** The repository's files, tracked and untracked but not ignored, relative to it. */
function repoFiles(projectDir: string): string[] {
  const r = spawnSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: projectDir, encoding: "utf8", shell: false, timeout: 20_000, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
}

/** Where the old service still holds the repository, and per folder what other repositories would name to read it. */
export function oldServiceFacts(projectDir: string): { hits: OldServiceHit[]; folders: { dir: string; workspace: string; outputs: string[] }[] } {
  const abs = resolve(projectDir);
  const found = rootsOf(abs);
  return {
    hits: oldServiceHits(abs, repoFiles(abs)),
    folders: found.map((r) => ({ dir: r.dir, workspace: cloudWorkspaceName(join(abs, r.dir)) ?? "", outputs: outputNames(join(abs, r.dir)) })),
  };
}

/** The folder in the repository where the guide keeps the record of the recovery. */
export const RECORD_DIR = "cold-start-record";

/** Copy a folder's imports file into the record folder, once; answers the copy's path relative to the project, or "" when one is there. */
export function keepImportsCopy(projectDir: string, root: string, file: string): string {
  const rel = [RECORD_DIR, ...(root === "." ? [] : [root]), file].join("/");
  const dest = join(projectDir, rel);
  if (existsSync(dest)) return "";
  mkdirSync(dirname(dest), { recursive: true });
  // A secret written as a literal import id never reaches the record.
  writeFileSync(dest, maskSecretImportIds(readFileSync(join(projectDir, root, file), "utf8")));
  return rel;
}

/** `terraform version -json` in a folder: the terraform version and the providers it selected. */
export function terraformVersions(dir: string, env: NodeJS.ProcessEnv): { terraform: string; providers: { source: string; version: string }[] } | undefined {
  const tf = onPath("terraform", env);
  if (!tf) return undefined;
  const r = spawnSync(tf, ["version", "-json"], { cwd: dir, env, encoding: "utf8", shell: false, timeout: 20_000 });
  const doc = jsonOf(r.stdout ?? "") as { terraform_version?: unknown; provider_selections?: Record<string, unknown> } | undefined;
  if (!doc || typeof doc.terraform_version !== "string") return undefined;
  return { terraform: doc.terraform_version, providers: Object.entries(doc.provider_selections ?? {}).map(([source, version]) => ({ source, version: String(version) })) };
}

/** What wrote a file, for the list of what the guide wrote. */
const RUN_WORDS: Record<RunId, string> = { list: "the listing", check: "the check", logpairs: "pairs from a log", pair: "the pairing", imports: "the import blocks", pairimports: "the pairing and import blocks", tfinit: "terraform init", tfplan: "terraform plan", tfshow: "reading the plan", install: "the install", bucket: "the bucket check", init: "preparing the folder", dryrun: "the dry run", releasedry: "the release dry run", outputs: "reading the published outputs", outputsplan: "the plan", relist: "the second listing", audit: "the audit", auditreport: "the audit report", generate: "terraform's generator" };

export const LOG_CAP = 5 * 1024 * 1024;
const TAIL_LINES = 30;

/** What a listing could not read: the (type, location) pairs it did not observe, and the lister's own sentence for the ones refused. */
export type ListingUnread = { listed: number; notObserved: number; denied: string[]; status?: string };

/** The coverage and refusal lines of `behold index`, when it observed less than it was asked to list. */
export function listingUnread(text: string): ListingUnread | undefined {
  const c = /coverage: (\d+) \(type, location\) listed, (\d+) not observed/.exec(text);
  if (!c || c[2] === "0") return undefined;
  const refusal = /HTTP 40[13]|AccessDenied|UnauthorizedOperation|not authorized|Forbidden|PERMISSION_DENIED|AuthorizationFailed/;
  const denied = [...text.matchAll(/(?:for example: |^\s*note: )([^\n]*? was not listed: [^\n]*)/gm)].map((m) => m[1]!.replace(/^.*for example: /, "").trim()).filter((l) => refusal.test(l));
  const status = /HTTP (40[13])/.exec(text)?.[1] ?? (denied.length || refusal.test(text) ? "403" : undefined);
  return { listed: Number(c[1]), notObserved: Number(c[2]), denied: [...new Set(denied)].slice(0, 5), ...(status ? { status } : {}) };
}

/** The verdict line of `behold index`: `behold index: wrote <version> under <scopeKey> in <where>`. */
export function listingResult(text: string): { version?: string; scopeKey?: string } | undefined {
  const m = /: wrote (\S+) under (\S+) in /.exec(text);
  return m ? { version: m[1]!, scopeKey: m[2]! } : undefined;
}

/**
 * The listing a run started at `startedAt` wrote, read from the store: the
 * newest version of the account its line names, stamped at or after the start.
 * A version's file name starts with the time it was taken (`20261212T193343Z-...`).
 */
export function finishedListing(store: string, line: string, startedAt: string, listing?: { family: string; scopeId: string }): { version: string; scopeKey: string; at: string } | undefined {
  const family = listing?.family ?? "aws";
  const account = listing ? listing.scopeId : /--account\s+(\d{12})\b/.exec(line)?.[1];
  const start = Date.parse(startedAt);
  if (!account || !Number.isFinite(start)) return undefined;
  const base = join(store, "index", "cloud", family, account);
  let best: { version: string; scopeKey: string; at: string; t: number } | undefined;
  let scopes: string[] = [];
  try {
    scopes = readdirSync(base);
  } catch {
    return undefined;
  }
  for (const scope of scopes) {
    let names: string[] = [];
    try {
      names = readdirSync(join(base, scope));
    } catch {
      continue;
    }
    for (const n of names) {
      const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-[0-9a-f]+\.json$/.exec(n);
      if (!m) continue;
      const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
      // The stamp is to the second; the start is to the millisecond.
      if (t < Math.floor(start / 1000) * 1000) continue;
      if (!best || t > best.t) {
        let at = new Date(t).toISOString();
        try {
          at = statSync(join(base, scope, n)).mtime.toISOString();
        } catch {
          // the stamp will do
        }
        best = { version: n, scopeKey: `cloud/${family}/${account}/${scope}`, at, t };
      }
    }
  }
  return best ? { version: best.version, scopeKey: best.scopeKey, at: best.at } : undefined;
}

/** The last non-empty lines of a run's output, without colour codes. */
export function tailLines(text: string, n = TAIL_LINES): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\u001b\[[0-9;]*m/g, "").trimEnd())
    .filter((l) => l.trim() !== "")
    .slice(-n);
}

export interface Spawned {
  pid?: number;
  stdout: NodeJS.ReadableStream | null;
  stderr: NodeJS.ReadableStream | null;
  /** Open only for a child spawned with `stdin: true`. */
  stdin?: NodeJS.WritableStream | null;
  on(ev: "error", f: (e: Error) => void): unknown;
  on(ev: "close", f: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}
export type SpawnRun = (cmd: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; detached: boolean; stdin?: boolean }) => Spawned;

export const defaultSpawn: SpawnRun = (cmd, args, { stdin, ...opts }) => nodeSpawn(cmd, args, { ...opts, shell: false, stdio: [stdin ? "pipe" : "ignore", "pipe", "pipe"] });

/** Stop a child and everything it started: its process group where there is one. */
export function stopTree(pid: number | undefined, child: { kill(s?: NodeJS.Signals): boolean } | undefined, signal: NodeJS.Signals = "SIGTERM"): void {
  if (pid && process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // no group: the child alone
    }
  }
  try {
    child?.kill(signal);
  } catch {
    // already gone
  }
}

/**
 * Run `f` holding a lock file, for a read-then-write that two processes
 * share. A lock older than {@link LOCK_STALE_MS} is a dead holder's, and is
 * taken over. Past {@link LOCK_WAIT_MS} `f` runs anyway: a lost write is
 * better than a stuck guide.
 */
export function withFileLock<T>(lock: string, f: () => T): T {
  const until = Date.now() + LOCK_WAIT_MS;
  let fd: number | undefined;
  for (;;) {
    try {
      fd = openSync(lock, "wx", 0o600);
      break;
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) unlinkSync(lock);
      } catch {
        // gone already
      }
      if (Date.now() > until) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    return f();
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
      try {
        unlinkSync(lock);
      } catch {
        // taken over
      }
    }
  }
}
export const LOCK_WAIT_MS = 2000;
export const LOCK_STALE_MS = 10_000;

/** The process that started a run: the serve or the command. `token` tells two runners in one process apart. */
export interface RunOwner {
  pid: number;
  token: string;
  host: string;
  by: "terminal" | "behold";
}

/** How often a runner stamps the runs it has going. */
export const BEAT_MS = 10_000;
/** A run on another host whose stamp is older than this has lost its owner. */
export const BEAT_STALE_MS = 2 * 60_000;

/** Whether a process is there: a signal 0 that only EPERM refuses. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether a run record marked running still has its owner: on this host,
 * its process is there and stamped the record in the last day; on another,
 * the stamp is fresh. A record with no owner predates owners: it counts as
 * left over.
 */
export function ownerLive(r: Pick<RunRecord, "owner" | "beat" | "startedAt">, nowMs: number, host: string, alive: (pid: number) => boolean = pidAlive): boolean {
  const o = r.owner;
  if (!o) return false;
  const beat = Date.parse(r.beat ?? r.startedAt);
  if (o.host === host) return alive(o.pid) && nowMs - beat < 24 * 60 * MIN;
  return nowMs - beat < BEAT_STALE_MS;
}

export interface RunnerDeps {
  projectDir: () => string;
  /**
   * Who runs this runner. "terminal" (the default) is `behold cold-start`: it
   * starts runs, writes, and reaps a dead predecessor's run. "behold" is a
   * serve: it shows the runs and refuses every write (405), and it never
   * stops or rewrites a run record.
   */
  who?: "terminal" | "behold";
  /** Whether a process is there, for a record another runner owns. Default {@link pidAlive}. */
  alive?: (pid: number) => boolean;
  env?: NodeJS.ProcessEnv;
  resolve?: ResolveTool;
  identity?: ReadIdentity;
  spawn?: SpawnRun;
  download?: Download;
  /** The roots behold found; default {@link rootsOf} of the project. */
  roots?: (projectDir: string) => string[];
  cacheRoot?: () => string;
  /** A listing's sign-in from the family's own tool (src/cold-start-providers.ts listingTokenEnv): tests stand in. */
  listingToken?: (family: string, scopeId: string, env: NodeJS.ProcessEnv) => { env: NodeJS.ProcessEnv; why?: string };
  now?: () => Date;
  onEnd?: (r: RunRecord) => void;
  public?: boolean;
  preview?: () => boolean;
  git?: ReadGit;
  s3?: S3Reads;
  tfVersion?: TerraformVersion;
  /** Whether the engine pairs other families' listings (tests stand in): see {@link CheckDeps.engineScopes}. */
  engineScopes?: CheckDeps["engineScopes"];
}

interface Active {
  project: string;
  record: RunRecord;
  stop: (signal?: NodeJS.Signals) => void;
  timer: ReturnType<typeof setTimeout>;
  cancelled: boolean;
  timedOut: boolean;
}

/** The record key of a run: its id, and its root for a per-root run. */
export const runKey = (id: RunId, root?: string, deployment = "", family = ""): string => (root === undefined ? (family ? `${id}:${family}` : id) : `${id}@${unitKey(root, deployment)}`);
const fileKey = (id: RunId, root?: string, deployment = "", family = "") => (root === undefined ? (family ? `${id}--${family}` : id) : `${id}--${createHash("sha256").update(unitKey(root, deployment)).digest("hex").slice(0, 16)}`);

/** One file the guide wrote in the project: made new, or changed. */
export interface Written {
  file: string;
  how: "created" | "edited" | "removed";
  /** What wrote it, in a few words. */
  by: string;
}

/** Add to the list of what the guide wrote; a file keeps the first way it was written. */
export function noteWritten(list: readonly Written[], add: readonly Written[]): Written[] {
  const out = [...list];
  for (const w of add) if (!out.some((x) => x.file === w.file)) out.push(w);
  return out;
}

/** Mark files the guide removed again; each keeps its place in the list. */
export function noteRemoved(list: readonly Written[], files: readonly string[], by: string): Written[] {
  // A file the guide made and removed again leaves the folder as it was: it drops out of the list.
  const out = list.filter((w) => !(files.includes(w.file) && w.how === "created")).map((w) => (files.includes(w.file) ? { ...w, how: "removed" as const, by } : w));
  const made = new Set(list.filter((w) => files.includes(w.file) && w.how === "created").map((w) => w.file));
  files = files.filter((f) => !made.has(f));
  for (const f of files) if (!out.some((w) => w.file === f)) out.push({ file: f, how: "removed", by });
  return out;
}

/** The first error terraform printed, in one line: "Error: ..." without its colour or the lines after. */
export function planError(text: string): string {
  const line = text.split(/\r?\n/).map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").replace(/^[\s│╷╵]+/, "")).find((l) => l.startsWith("Error: "));
  return line ? line.slice(7, 400) : "terraform plan stopped on an error.";
}

/** The first line of every imports file the engine's -imports-out writes. */
export const IMPORTS_HEADER = "# Written by choudoufu live-import -imports-out";

/**
 * The line behold puts under the engine's header: who wrote the file, in the
 * words the person was given. Never above it: the engine knows its own file by
 * its first bytes, and reads any other file that declares a variable as code.
 */
/** behold's line under the engine's header. The engine's own lines say when the file goes: this one says only who wrote it. */
export const IMPORTS_NOTE = "# Written by behold cold-start, with choudoufu (the engine it runs to match and import).";
/** How every build's note starts: an older one said more. */
const NOTE_START = "# Written by behold cold-start, with choudoufu";

/** Whether a file's text is an imports file the engine wrote, with or without behold's note (an older build put it above the header). */
export function isWrittenImports(text: string): boolean {
  const [a = "", b = ""] = text.split(/\r?\n/, 2);
  return a.startsWith(IMPORTS_HEADER) || (a.startsWith(NOTE_START) && b.startsWith(IMPORTS_HEADER));
}

/** A folder's imports files with the note put back under the header, where an older build put it above. Before any run reads the folder. */
export function headerFirst(rootDir: string): void {
  let names: string[] = [];
  try {
    names = readdirSync(rootDir).filter((n) => n === "imports.tf" || n.endsWith(".imports.tf"));
  } catch {
    return;
  }
  for (const n of names) {
    const path = join(rootDir, n);
    const text = readFileSafe(path);
    const first = text.startsWith(NOTE_START) ? text.slice(0, text.indexOf("\n") + 1) : "";
    if (!first || !text.slice(first.length).startsWith(IMPORTS_HEADER)) continue;
    const rest = text.slice(first.length);
    const nl = rest.indexOf("\n");
    writeFileSync(path, nl < 0 ? `${rest}\n${IMPORTS_NOTE}\n` : `${rest.slice(0, nl + 1)}${IMPORTS_NOTE}\n${rest.slice(nl + 1)}`);
  }
}

/**
 * Where a unit's pairs report is kept: behold's cache, not the folder. The
 * engine writes it beside the pairs file; behold moves it here after the run.
 */
export const pairsReportAt = (projectCache: string, root: string, deployment = ""): string => join(unitCacheDir(projectCache, root, deployment), `${pairsFileOf(deployment)}.report.json`);

/** The cache copy of the report of a pairs file in a project folder: its root and deployment from the path. */
export function coldStartReportFor(projectDir: string, cacheRoot: string, pairsPath: string): string | undefined {
  const rel = relative(resolve(projectDir), dirname(resolve(pairsPath)));
  if (rel.startsWith("..") || isAbsolute(rel)) return undefined;
  const name = basename(pairsPath);
  const deployment = name === PAIRS_FILE ? "" : (/^([a-z0-9][a-z0-9_-]*)\.pairs\.jsonl$/.exec(name)?.[1] ?? undefined);
  if (deployment === undefined) return undefined;
  return pairsReportAt(join(cacheRoot, "cold-start", layoutKey(resolve(projectDir))), rel || ".", deployment);
}

/** A unit's pairs report: the cache's copy, else one an older run left in the folder. */
export function readPairsReport(projectCache: string, rootDir: string, root: string, deployment = ""): string {
  return readFileSafe(pairsReportAt(projectCache, root, deployment)) || readFileSafe(join(rootDir, `${pairsFileOf(deployment)}.report.json`));
}

/** After a run that wrote into a folder: the note under the imports file's header, and the pairs report moved to the cache without the engine's own command line. */
function explainWritten(rootDir: string, deployment: string, reportAt: string): void {
  const imports = join(rootDir, importsFileOf(deployment));
  const text = readFileSafe(imports);
  if (text && text.startsWith(IMPORTS_HEADER) && !text.includes(NOTE_START)) {
    const nl = text.indexOf("\n");
    writeFileSync(imports, nl < 0 ? `${text}\n${IMPORTS_NOTE}\n` : `${text.slice(0, nl + 1)}${IMPORTS_NOTE}\n${text.slice(nl + 1)}`);
  }
  const report = join(rootDir, `${pairsFileOf(deployment)}.report.json`);
  if (!existsSync(report)) return;
  const doc = jsonOf(readFileSafe(report));
  const kept = doc && typeof doc === "object" && !Array.isArray(doc) ? (({ next: _next, ...rest }) => rest)(doc as Record<string, unknown>) : undefined;
  // The report is behold's working file: it carries local paths, and the person does not keep it.
  mkdirSync(dirname(reportAt), { recursive: true });
  if (kept) writeFileSync(reportAt, `${JSON.stringify(kept, null, 2)}\n`, { mode: 0o600 });
  else renameSync(report, reportAt);
  if (existsSync(report)) unlinkSync(report);
}

/**
 * An imports file with the source of each generated value's id said above its block: a value the engine read back from
 * a matched resource has no pairs line, so this line is where the repository records where its id came from.
 */
export function noteValueSources(text: string, recovered: readonly unknown[]): string {
  let out = text;
  for (const r of recovered) {
    const x = r as { address?: unknown; error?: unknown; secret?: unknown; import_id?: unknown; found_in?: { address?: unknown; attribute?: unknown } | null };
    // A block that reads its id from a variable is behold's own, and says so already.
    if (typeof x?.address !== "string" || x.error || x.secret === true || typeof x.import_id !== "string" || !x.found_in || typeof x.found_in.address !== "string" || typeof x.found_in.attribute !== "string") continue;
    // Inside the block, so whatever takes the block out takes its note too.
    const note = `  # id read from ${x.found_in.address}.${x.found_in.attribute}`;
    const esc = x.address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = new RegExp(`(^|\\n)import\\s*\\{\\s*\\n\\s*to\\s*=\\s*${esc}[ \\t]*\\n`).exec(out);
    if (!m) continue;
    const at = m.index + m[0].length;
    if (out.slice(at).startsWith(`${note}\n`)) continue;
    out = `${out.slice(0, at)}${note}\n${out.slice(at)}`;
  }
  return out;
}

/**
 * Remove a deployment's imports file once its state is back. terraform loads
 * every .tf file in a folder, so a folder holds one generated imports file at
 * a time. Only a file that opens with the engine's header is removed: a file
 * the person wrote stays. Answers whether it removed the file.
 */
export function removeWrittenImports(rootDir: string, file: string): boolean {
  const path = join(rootDir, file);
  let head = "";
  try {
    head = readFileSync(path, "utf8").split(/\r?\n/, 2).join("\n");
  } catch {
    return false;
  }
  if (!isWrittenImports(head)) return false;
  unlinkSync(path);
  return true;
}

/** How many matches may run at once in one project. Each unit has its own engine data home, so matches of different units do not touch each other. */
export const PAIR_PARALLEL = 4;

/**
 * Whether a run may start beside the ones going now (their run keys): a match
 * beside other matches, up to {@link PAIR_PARALLEL}; anything else alone.
 * Answers the key it waits for, or undefined.
 */
export function busyWith(id: RunId, key: string, going: readonly string[]): string | undefined {
  if (!going.length) return undefined;
  if (going.includes(key)) return key;
  const pairOnly = going.every((k) => k.startsWith("pair@"));
  // Two deployments of one folder share its lock file and module cache: one at a time.
  const folder = (k: string) => k.slice(k.indexOf("@") + 1).split("#")[0];
  const same = going.find((k) => folder(k) === folder(key));
  if (same) return same;
  if (id === "pair" && pairOnly && going.length < PAIR_PARALLEL) return undefined;
  return going[0];
}

/** The runner for one serve. Each project has its own records, and one run at a time but for matches, which run up to four at once. */
export function coldStartRunner(deps: RunnerDeps) {
  const env = () => deps.env ?? process.env;
  const now = () => (deps.now ? deps.now() : new Date());
  const resolveTool = deps.resolve ?? defaultResolve;
  const spawnRun = deps.spawn ?? defaultSpawn;
  const readGit = deps.git ?? defaultGit;
  const s3 = deps.s3 ?? defaultS3;
  const tfVersion = deps.tfVersion ?? defaultTerraformVersion;
  const rootsFor = (p: string) => (deps.roots ? deps.roots(p) : rootsOf(p).map((r) => r.dir));
  const active = new Map<string, Map<string, Active>>();
  const activeOf = (project: string): Map<string, Active> => {
    let m = active.get(pkey(project));
    if (!m) active.set(pkey(project), (m = new Map()));
    return m;
  };
  const me: RunOwner = { pid: process.pid, token: randomBytes(8).toString("hex"), host: hostname(), by: deps.who ?? "terminal" };
  /** Only the command drives: a serve reads records and leaves them as they are. */
  const drives = me.by === "terminal";
  /** A running record another live runner owns: who, else undefined. */
  const heldElsewhere = (r: RunRecord): RunRecord["elsewhere"] => (r.state === "running" && r.owner && r.owner.token !== me.token && ownerLive(r, now().getTime(), me.host, deps.alive) ? r.owner.by : undefined);
  /** The run keys another live runner has going in this project, read off the records. */
  const goingElsewhere = (project: string): Map<string, "terminal" | "behold"> => {
    const out = new Map<string, "terminal" | "behold">();
    let names: string[] = [];
    try {
      names = readdirSync(dirOf(project)).filter((n) => n.endsWith(".json") && !n.startsWith("_"));
    } catch {
      return out;
    }
    for (const n of names) {
      try {
        const r = JSON.parse(readFileSync(join(dirOf(project), n), "utf8")) as RunRecord;
        const by = isRunId(r.run) ? heldElsewhere(r) : undefined;
        if (by) out.set(runKey(r.run, r.root, r.deployment ?? "", r.family ?? ""), by);
      } catch {
        // half written: the next read has it
      }
    }
    return out;
  };
  // Runs this process started and another may start too: this one's first, then the other process's.
  /** Plan reads due to start, per project: counted as going from the moment their plan ends, so no one reads the plan as unread. */
  const showsDue = new Map<string, Set<string>>();
  const going = (project: string): string[] => {
    const own = [...activeOf(project).keys()];
    return [...own, ...[...goingElsewhere(project).keys()].filter((k) => !own.includes(k))];
  };
  /** Why a run waits: the key going now, and where when another process runs it. */
  const busyText = (project: string, key: string): string => {
    const by = activeOf(project).has(key) ? undefined : goingElsewhere(project).get(key);
    return `Another run is going now (${key}${by ? `, running ${by === "terminal" ? "in the terminal" : "in behold"}` : ""}).`;
  };
  // While a run goes, its record carries a fresh stamp, so another process reading it knows its owner is there.
  let beating: ReturnType<typeof setInterval> | undefined;
  const beat = () => {
    if (beating) return;
    beating = setInterval(() => {
      let any = false;
      for (const m of active.values()) {
        for (const a of m.values()) {
          any = true;
          a.record.beat = now().toISOString();
          try {
            save(a.project, a.record);
          } catch {
            // the next stamp
          }
        }
      }
      if (!any) {
        clearInterval(beating);
        beating = undefined;
      }
    }, BEAT_MS);
    beating.unref?.();
  };
  const cacheRootOf = (project: string) => (deps.cacheRoot ? deps.cacheRoot() : beholdCacheDir(project, deps.env));
  const dirOf = (project: string) => join(cacheRootOf(project), "cold-start", layoutKey(project));
  /** The one provider plugin cache, made when first used. */
  const pluginCache = (project: string): string => {
    const dir = pluginCacheDir(cacheRootOf(project), env());
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  };
  /**
   * The sign-in a run's child gets beside the person's environment, from one
   * place (src/cold-start-providers.ts): a listing's token for its family, and
   * for an engine or terraform run of a folder, each of its families' provider
   * token. Asked fresh for each run, held for that child only, and masked in
   * its output; never part of a record, a log line or a plan's answers.
   */
  const signInFor = (tool: Tool, rootDir: string | undefined, inputs: RunInputs): { env: NodeJS.ProcessEnv; why?: string } => {
    if (tool === "behold" && inputs.family) return (deps.listingToken ?? listingTokenEnv)(inputs.family, inputs.scopeId ?? "", env());
    if ((tool === "engine" || tool === "terraform") && rootDir !== undefined) return providerSignInEnv(rootDir, env());
    return { env: {} };
  };
  const file = (project: string, id: RunId, root: string | undefined, ext: string, deployment = "", family = "") => join(dirOf(project), `${fileKey(id, root, deployment, family)}.${ext}`);
  const save = (project: string, r: RunRecord) => {
    mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
    // Whole or not at all: the serve polls these files while the command writes them.
    const to = file(project, r.run, r.root, "json", r.deployment, r.family);
    const tmp = `${to}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
    writeFileSync(tmp, JSON.stringify(r, null, 2), { mode: 0o600 });
    renameSync(tmp, to);
  };
  const pkey = (project: string) => resolve(project);
  const ledgerFile = (project: string) => join(dirOf(project), "_written.json");

  /** What the guide wrote in this project, read from behold's cache. */
  function written(project: string): Written[] {
    try {
      const v = JSON.parse(readFileSync(ledgerFile(project), "utf8")) as unknown;
      return Array.isArray(v) ? (v as Written[]).filter((w) => w && typeof w.file === "string") : [];
    } catch {
      return [];
    }
  }
  function noteWrites(project: string, add: Written[]) {
    if (!add.length) return;
    mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
    writeFileSync(ledgerFile(project), JSON.stringify(noteWritten(written(project), add), null, 2), { mode: 0o600 });
  }
  const rel = (root: string, f: string) => (root === "." ? f : `${root}/${f}`);

  function record(project: string, id: RunId, root?: string, deployment = "", family = ""): RunRecord | undefined {
    const a = activeOf(project).get(runKey(id, root, deployment, family));
    if (a) return a.record;
    let r: RunRecord;
    try {
      r = JSON.parse(readFileSync(file(project, id, root, "json", deployment, family), "utf8")) as RunRecord;
    } catch {
      return undefined;
    }
    // Another process's run with its owner there: going, and never stopped from here.
    const by = heldElsewhere(r);
    if (by) return { ...r, elsewhere: by };
    // A serve shows the record as the command left it: it never stops, finishes or rewrites a run.
    if (!drives) return r;
    if (r.state === "running" && (r.run === "list" || r.run === "relist")) {
      // A listing outlives the serve that started it: its own process group finishes and writes its version.
      const res = finishedListing(dataDir(env()), r.line, r.startedAt, r.family && r.scopeId ? { family: r.family, scopeId: r.scopeId } : undefined);
      if (res) {
        r = { ...r, state: "succeeded", endedAt: res.at, result: { version: res.version, scopeKey: res.scopeKey } };
        save(project, r);
        return r;
      }
    }
    if (r.state === "running") {
      // Its owner is gone: a serve or command that stopped while this ran. Its process group may live on; stop it.
      const age = now().getTime() - Date.parse(r.startedAt);
      if (r.pid && age < 24 * 60 * MIN) stopTree(r.pid, undefined);
      r = { ...r, state: "interrupted", endedAt: now().toISOString() };
      save(project, r);
    }
    return r;
  }

  /** Every run's latest record, keyed by {@link runKey}: the ones kept in the cache, deployments included. */
  function runs(project: string): Record<string, RunRecord> {
    const out: Record<string, RunRecord> = {};
    const roots = new Set(rootsFor(project));
    let names: string[] = [];
    try {
      names = readdirSync(dirOf(project)).filter((n) => n.endsWith(".json") && !n.startsWith("_"));
    } catch {
      names = [];
    }
    for (const n of names) {
      let raw: RunRecord;
      try {
        raw = JSON.parse(readFileSync(join(dirOf(project), n), "utf8")) as RunRecord;
      } catch {
        continue;
      }
      if (!isRunId(raw.run) || (raw.root !== undefined && !roots.has(raw.root))) continue;
      const r = record(project, raw.run, raw.root, raw.deployment ?? "", raw.family ?? "");
      if (r) out[runKey(r.run, r.root, r.deployment ?? "", r.family ?? "")] = r;
    }
    for (const [k, a] of activeOf(project)) out[k] = a.record;
    return out;
  }

  /** The scope id each other family's last finished listing is stored under. */
  function listedScopeIds(project: string): Partial<Record<Family, string>> {
    const out: Partial<Record<Family, string>> = {};
    for (const f of FAMILIES) {
      if (f === "aws") continue;
      const r = [record(project, "list", undefined, "", f), record(project, "relist", undefined, "", f)].filter((x): x is RunRecord => !!x && x.state === "succeeded" && !!x.scopeId).sort((x, y) => Date.parse(y.startedAt) - Date.parse(x.startedAt))[0];
      if (r) out[f] = r.scopeId!;
    }
    return out;
  }

  /** The lines of every listing run kept, AWS's and each other family's, for which substrates were listed. */
  function listingLines(project: string): (string | undefined)[] {
    return ["", ...FAMILIES.filter((f) => f !== "aws")].flatMap((f) => [record(project, "list", undefined, "", f)?.line, record(project, "relist", undefined, "", f)?.line]);
  }

  /** A run's stdout, kept apart from its output so a JSON document can be read back. */
  function stdout(project: string, id: RunId, root?: string, deployment = ""): string {
    return readFileSafe(file(project, id, root, "out", deployment));
  }

  /** The first run going now in this project, if any. */
  const activeKey = (project: string): string | undefined => going(project)[0];
  /** Every run going now in this project. */
  // A plan read due to start counts too, for those who wait on the runs; it is no run of its own that another would wait for.
  const activeKeys = (project: string): string[] => [...going(project), ...[...(showsDue.get(pkey(project)) ?? [])].filter((k) => !activeOf(project).has(k))];

  function check(project: string, id: RunId, root: unknown, raw: unknown) {
    const { inputs } = parseInputs(raw, project);
    const r0 = COLD_START_RUN_TABLE[id].perRoot ? rootOf(root, rootsFor(project)) : undefined;
    const k = busyWith(id, runKey(id, r0, r0 !== undefined ? inputs.deployment : "", otherFamily(id, inputs) ?? ""), going(project));
    return checkRun(id, root, raw, { projectDir: project, env: env(), tfVersion, resolve: resolveTool, identity: deps.identity ?? defaultIdentity, roots: () => rootsFor(project), cacheDir: dirOf(project), s3, targets: guide(project).targets, engineWrote: (r: string, d: string) => engineWroteOf(project, r, d), ...(deps.engineScopes ? { engineScopes: deps.engineScopes } : {}), ...(k ? { active: k, activeText: busyText(project, k) } : {}) });
  }

  async function start(project: string, id: RunId, rawRoot: unknown, raw: unknown): Promise<{ ok: true; record: RunRecord } | { ok: false; check: CheckAnswer }> {
    const c = await check(project, id, rawRoot, raw);
    if (!c.ready) return { ok: false, check: c };
    const e = COLD_START_RUN_TABLE[id];
    const root = c.root;
    const { inputs } = parseInputs(raw, project);
    const deployment = root !== undefined ? inputs.deployment : "";
    const family = otherFamily(id, inputs) ?? "";
    const myKey = runKey(id, root, deployment, family);
    const busy = busyWith(id, myKey, going(project));
    if (busy) return { ok: false, check: { ...c, ready: false, checks: [...c.checks, { key: "busy", status: "fail", text: busyText(project, busy), fix: "Wait for it to finish, or cancel it." }] } };
    const rootDir = root !== undefined ? join(resolve(project), root) : resolve(project);
    if (root !== undefined) headerFirst(rootDir);
    // A typed value of a sensitive variable goes to the run as TF_VAR_<name>, never into the cache's variables file.
    const typedSecret: string[] = [];
    if (inputs.vars.trim()) {
      const t = splitTypedVars(inputs.vars, new Set(sensitiveVariables(rootDir).map((x) => x.name)));
      inputs.vars = t.vars;
      typedSecret.push(...Object.keys(t.secrets));
      if (Object.keys(t.secrets).length) inputs.secrets = { ...(inputs.secrets ?? {}), ...t.secrets };
    }
    const unitDir = unitCacheDir(dirOf(project), root ?? ".", deployment);
    const files = unitFiles(root ?? ".", inputs, unitDir, existsSync(join(rootDir, ESTATE_FILE)));
    // A plan's answers enter its print and are held for this process; other runs leave the held ones as they are.
    const answers = id === "tfplan" ? planAnswers(env(), rootDir, inputs) : {};
    if (id === "tfplan" && root !== undefined) PLAN_ANSWERS.set(`${pkey(project)}\0${unitKey(root, deployment)}`, answers);
    // terraform's generator refuses a file that is there: each run gets a fresh one in behold's cache.
    if (id === "generate") files.generatedOut = join(unitDir, `generated-${now().getTime().toString(36)}-${randomBytes(3).toString("hex")}.tf`);
    const r: RunRecord = { run: id, ...(root !== undefined ? { root } : {}), ...(deployment ? { deployment } : {}), ...(family ? { family, ...(inputs.scopeId ? { scopeId: inputs.scopeId } : {}) } : {}), runId: `${now().getTime().toString(36)}-${randomBytes(3).toString("hex")}`, line: c.line, cwd: rootDir, startedAt: now().toISOString(), state: "running", bytes: 0, owner: me, beat: now().toISOString(), ...(root !== undefined ? { codeSha: codePrint(rootDir, createdIn(written(project), root)) } : {}), ...(id === "check" ? { envSha: checkEnvPrint(env()) } : {}), ...(id === "tfplan" && root !== undefined ? { inputSha: planInputPrint(rootDir, deployment, answers), fileSha: planInputPrint(rootDir, deployment) } : {}) };
    mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
    const logFile = file(project, id, root, "log", deployment, family);
    const outFile = file(project, id, root, "out", deployment, family);
    writeFileSync(logFile, `$ ${root !== undefined && root !== "." ? `cd ${root} && ` : ""}${r.line}\n`, { mode: 0o600 });
    writeFileSync(outFile, "", { mode: 0o600 });
    r.bytes = statSync(logFile).size;
    let text = "";
    let outBytes = 0;
    // A sensitive value (declared sensitive, typed with echo off, or named by the caller) is masked before any of the run's output reaches disk.
    const maskNames = inputs.masked ? new Set([...inputs.masked, ...sensitiveVariables(rootDir).map((x) => x.name), ...typedSecret]) : null;
    // A listing, or a folder's engine or terraform run, signs in with a token the family's own tool gives: asked now, held for this child only, masked in its output.
    const signIn = signInFor(e.tool, root !== undefined ? rootDir : undefined, inputs);
    const maskValues = [...Object.entries(inputs.secrets ?? {}).filter(([k]) => !maskNames || maskNames.has(k)).map(([, v]) => v), ...Object.values(inputs.pairValues ?? {}), ...Object.values(signIn.env).filter((x): x is string => !!x)];
    if (signIn.why) appendFileSync(logFile, `behold: ${signIn.why}\n`);
    const logMask = secretMasker(maskValues);
    const outMask = secretMasker(maskValues);
    // What the run printed, as printed: every step that reads the output parses this, never the masked copy.
    let rawOut = "";
    const append = (d: Buffer | string, flush = false) => {
      const s = logMask(String(d), flush);
      if (!s) return;
      text = (text + s).slice(-64 * 1024);
      if (r.bytes >= LOG_CAP) {
        r.truncated = true;
        return;
      }
      const piece = s.slice(0, LOG_CAP - r.bytes);
      appendFileSync(logFile, piece);
      r.bytes += Buffer.byteLength(piece);
    };
    // A plan read and an output read can print secrets: their stdout stays in memory, and only the masked document reaches disk.
    const held = id === "tfshow" || id === "outputs";
    let heldOut = "";
    let heldOver = false;
    let heldSha = "";
    const appendOut = (d: Buffer | string, flush = false) => {
      if (held) {
        if (heldOut.length + String(d).length > HELD_CAP) heldOver = true;
        else heldOut += String(d);
        return;
      }
      if (rawOut.length < LOG_CAP) rawOut += String(d);
      if (outBytes >= LOG_CAP) return;
      const s = outMask(String(d), flush).slice(0, LOG_CAP - outBytes);
      if (!s) return;
      appendFileSync(outFile, s);
      outBytes += Buffer.byteLength(s);
    };
    // Which of the files it may write are there before it runs, to tell made from changed.
    // A deployment's init names its backend config file: write it first, so a plain terraform init in a terminal can name it too.
    if (id === "tfinit" && root !== undefined && files.backendFile) {
      const path = join(rootDir, files.backendFile.name);
      // A file that is there already is the person's, or an earlier one: it is replaced only through the edit shown (backend-file), never here.
      if (!existsSync(path)) {
        writeFileSync(path, backendFileText(inputs.deployment, files.backendFile.settings));
        noteWrites(project, [{ file: rel(root, files.backendFile.name), how: "created", by: `the ${inputs.deployment} deployment's backend settings` }]);
      }
      // The folder's backend edit is written once, for its first deployment. Each later deployment's state place comes from its own backend file.
      const key = unitKey(root, inputs.deployment);
      const settings = { ...files.backendFile.settings, ...backendFileSettings(readFileSafe(path)) };
      const where = inputs.stateWhere === "s3" && settings.key && (settings.bucket || inputs.stateBucket) ? `s3://${settings.bucket || inputs.stateBucket}/${settings.key}` : targetOfSettings(root, settings);
      const kept = guide(project);
      if (where && !kept.targets[key]) {
        const sibling = Object.entries(kept.safety ?? {}).find(([k]) => k.startsWith(`${root}#`))?.[1];
        setGuide(project, { unit: key, target: where, ...(sibling && !kept.safety?.[key] ? { safety: sibling } : {}) });
      }
    }
    const before = root !== undefined ? new Set(e.writes(files).filter((f) => existsSync(join(rootDir, f)))) : new Set<string>();
    // The engine must leave the folder's lock file as it found it.
    const lock = e.tool === "engine" && root !== undefined ? snapshotLock(rootDir, unitDir) : undefined;
    // terraform init rewrites the provider lock file: its bytes before the first init of the folder are what a folder outside git is compared with.
    const lockBefore = id === "tfinit" && root !== undefined ? lockBytesBefore(project, root, join(rootDir, LOCK_FILE)) : undefined;
    let ended = false;
    let a: Active;
    const end = (patch: Partial<RunRecord>) => {
      if (ended) return;
      ended = true;
      append("", true);
      appendOut("", true);
      if (held) {
        heldSha = createHash("sha256").update(heldOut).digest("hex");
        const kept = heldOver ? "" : keptReadOut(id, heldOut, Object.keys(inputs.secrets ?? {}));
        // The plan read whole, sensitive values and all, stays in this process's memory only: a read-back of a value solves against it.
        if (id === "tfshow" && root !== undefined) {
          if (kept) livePlans.set(livePlanKey(project, root, deployment), heldOut);
          else livePlans.delete(livePlanKey(project, root, deployment));
        }
        writeFileSync(outFile, outMask(kept, true), { mode: 0o600 });
        if (heldOver) append(`behold: the read is over ${HELD_CAP / 1024 / 1024} MiB. It is not kept: a cut document cannot be masked.\n`);
        else if (heldOut && !kept) append("behold: the read is not one JSON document. It is not kept: it could not be masked.\n");
        heldOut = "";
      }
      clearTimeout(a.timer);
      activeOf(project).delete(myKey);
      let state: RunState = a.cancelled ? "cancelled" : a.timedOut ? "timed-out" : patch.state ?? "failed";
      // A command whose stdout is one JSON document has answered when the document is there, whatever its exit code says.
      const outText = () => (held ? readFileSafe(outFile) : rawOut);
      if (state === "failed" && e.json && !patch.startError && jsonOf(outText()) !== undefined) state = "succeeded";
      const done: RunRecord = { ...r, ...patch, state, endedAt: now().toISOString(), tail: tailLines(text) };
      if (lock) {
        const bad = restoreLock(rootDir, lock);
        if (bad) {
          append(`${bad}\n`);
          done.lockProblem = bad;
          done.tail = tailLines(text);
        }
      }
      if ((id === "list" || id === "relist") && state === "succeeded") {
        const res = listingResult(text);
        const unread = listingUnread(text);
        if (res) done.result = { ...res, ...(unread ? { unread } : {}) };
      }
      if (id === "bucket" && state === "succeeded") {
        const b = jsonOf(outText()) as { correct?: unknown; settings?: { setting?: unknown; verdict?: unknown; found?: unknown }[] } | undefined;
        if (b && typeof b === "object" && typeof b.correct === "boolean") {
          done.bucketCheck = { correct: b.correct, failing: (Array.isArray(b.settings) ? b.settings : []).filter((x) => x && x.verdict === "fail").map((x) => ({ setting: String(x.setting ?? ""), found: String(x.found ?? "") })) };
        }
      }
      if ((id === "imports" || id === "pairimports") && state === "succeeded" && root !== undefined) applyOutOfState(project, unitKey(root, deployment));
      // Files the person may commit name no tool they were never given: the imports file says first who wrote it, the pairs report drops the engine's own next line.
      if ((id === "imports" || id === "pairimports" || id === "pair" || id === "logpairs") && state === "succeeded" && root !== undefined) explainWritten(rootDir, deployment, pairsReportAt(dirOf(project), root, deployment));
      if ((id === "imports" || id === "pairimports") && state === "succeeded") {
        const left = importsLeftOut(importsDoc(id, jsonOf(outText())));
        if (left.length) done.leftOut = left;
        // A generated value read back from a resource: its imports block says which resource held its id.
        const rec = (importsDoc(id, jsonOf(outText())) as { recovered?: unknown } | undefined)?.recovered;
        const file = root !== undefined ? join(rootDir, importsFileOf(deployment)) : "";
        if (file && Array.isArray(rec) && rec.length && existsSync(file)) {
          const before = readFileSafe(file);
          const after = noteValueSources(before, rec);
          if (after !== before) writeFileSync(file, after);
        }
      }
      if (id === "logpairs" && state === "succeeded" && raw && typeof raw === "object") {
        const logPath = typeof (raw as { log?: unknown }).log === "string" ? String((raw as { log: string }).log) : "";
        const un = logPath ? unfinishedOps(readFileSafe(isAbsolute(logPath) ? logPath : join(resolve(project), logPath))) : [];
        if (un.length) done.unfinished = un;
      }
      if (id === "tfshow" && state === "succeeded") {
        const text = readFileSafe(outFile);
        done.planSha256 = heldSha || createHash("sha256").update(text).digest("hex");
        // The plan read keeps no secret on disk: only the parts later steps read, every value its marks call sensitive and every variable the page filled masked first.
        const doc = jsonOf(text);
        if (doc && typeof doc === "object") {
          const masked = JSON.stringify(keptPlanJson(doc, Object.keys(inputs.secrets ?? {})));
          writeFileSync(outFile, masked, { mode: 0o600 });
          writeFileSync(logFile, `$ ${root !== undefined && root !== "." ? `cd ${root} && ` : ""}${r.line}\nbehold: the plan read is kept with its sensitive values masked.\n`, { mode: 0o600 });
        }
        // The record's tail would keep the plan's own text, secrets included: it keeps the masked log's instead.
        done.tail = tailLines(readFileSafe(logFile));
      }
      if (id === "generate" && root !== undefined && files.generatedOut) {
        const batch = openBatch(rootDir);
        const g = readGeneration(
          readFileSafe(files.generatedOut),
          text,
          batch.map((b) => b.address),
        );
        done.generation = { file: existsSync(files.generatedOut) ? files.generatedOut : "", batch, ...g };
      }
      if (id === "tfinit" && state === "succeeded") {
        const v = terraformVersions(rootDir, unitEnv("terraform", env(), unitDir, inputs, pluginCache(project), undefined, rootDir));
        if (v) done.versions = v;
      }
      if (id === "logpairs" && state === "succeeded") {
        const pairsFile = join(rootDir, files.pairs);
        const m = mergePairs(readFileSafe(pairsFile), outText().split(/\r?\n/));
        try {
          appendPairs(pairsFile, m.add);
          done.merged = { added: m.add.length, skipped: m.skipped };
          append(`behold: added ${m.add.length} line${m.add.length === 1 ? "" : "s"} to ${files.pairs}${m.skipped.length ? `, left out ${m.skipped.length}` : ""}\n`);
        } catch (err) {
          done.state = "failed";
          done.startError = `the pairs could not be added to ${pairsFile}: ${(err as Error).message}`;
        }
        done.tail = tailLines(text);
      }
      if (root !== undefined) {
        const now = e.writes(files).filter((f) => existsSync(join(rootDir, f)));
        noteWrites(project, now.map((f) => ({ file: rel(root, f), how: before.has(f) ? ("edited" as const) : ("created" as const), by: RUN_WORDS[id] })));
        if (id === "tfinit" && lockBefore && lockRewritten(rootDir, lockBefore.bytes, env())) noteWrites(project, [{ file: rel(root, LOCK_FILE), how: "edited", by: LOCK_REWRITTEN_BY }]);
        // No lock file before this process's first init, and one now: the recovery's init made it, and the undo lists it to delete.
        else if (id === "tfinit" && root !== undefined && !lockBefore && existsSync(join(rootDir, LOCK_FILE)) && !written(project).some((w) => w.file === rel(root, LOCK_FILE))) noteWrites(project, [{ file: rel(root, LOCK_FILE), how: "created", by: LOCK_CREATED_BY }]);
      }
      // A plan that says no changes ends the folder's recovery (settledPlan). One that holds only changes in place waits for the engine's classification (classifyPlan): only the provider's every-run updates end it too.
      if (id === "tfplan" && done.state === "succeeded" && root !== undefined) {
        const sum = planSummary(text);
        const key = unitKey(root, deployment);
        if (sum?.noChanges) {
          const patch = settledPlan(project, root, deployment, files.imports, answers, append);
          Object.assign(done, patch);
          if (deployment && patch.inputSha) done.tail = tailLines(text);
        }
        // What the person's apply did, as terraform counted it: the last plan with something to do, once a later plan says no changes.
        else if (sum && !changesInPlaceOnly(sum)) setGuide(project, { unit: key, planned: { at: done.endedAt ?? done.startedAt, import: sum.import, add: sum.add, change: sum.change, destroy: sum.destroy } });
      }
      // A plan is read resource by resource as soon as it is made: the read is due before the plan shows as ended.
      // The saved plan holds variable values in clear: readable by this user only.
      if ((id === "tfplan" || id === "outputsplan") && existsSync(files.planFile)) {
        try {
          chmodSync(files.planFile, 0o600);
        } catch {
          // its folder is 0700 already
        }
      }
      // A plan that says no changes is never applied: it goes once it is read.
      if (id === "tfplan" && done.state === "succeeded" && planSummary(text)?.noChanges) settledPlans.add(files.planFile);
      if (id === "tfshow" && settledPlans.delete(files.planFile)) dropHeldPlan(files.planFile);
      const due = id === "tfplan" && done.state === "succeeded" ? `tfshow-due@${unitKey(root ?? ".", deployment)}` : "";
      if (due) showsDue.set(pkey(project), (showsDue.get(pkey(project)) ?? new Set()).add(due));
      save(project, done);
      deps.onEnd?.(done);
      if (due)
        setImmediate(() => {
          void Promise.resolve()
            .then(() => start(project, "tfshow", root, raw))
            .catch(() => undefined)
            .finally(() => showsDue.get(pkey(project))?.delete(due));
        });
    };

    if (e.tool === "fetch") {
      const ac = new AbortController();
      a = { project, record: r, cancelled: false, timedOut: false, stop: () => ac.abort(), timer: setTimeout(() => ((a.timedOut = true), ac.abort()), e.timeoutMs) };
      a.timer.unref?.();
      activeOf(project).set(myKey, a);
      beat();
      r.from = "behold";
      save(project, r);
      installEngine(env(), (l) => append(`${l}\n`), ac.signal, deps.download).then(
        () => end({ state: "succeeded", exit: 0 }),
        (err: Error) => {
          append(`${err.message}\n`);
          end({ state: "failed", exit: null });
        },
      );
      return { ok: true, record: r };
    }

    // Typed values go into a variables file in behold's cache, never the project.
    if (inputs.vars.trim()) {
      const v = parseVars(inputs.vars);
      if ("vars" in v) {
        mkdirSync(unitDir, { recursive: true, mode: 0o700 });
        writeFileSync(join(unitDir, "typed.tfvars.json"), JSON.stringify(v.vars, null, 2), { mode: 0o600 });
      }
    }
    if (id === "tfplan" || id === "generate" || e.tool === "engine") mkdirSync(unitDir, { recursive: true, mode: 0o700 });
    if (id === "tfplan" || id === "outputsplan") {
      mkdirSync(dirname(files.planFile), { recursive: true, mode: 0o700 });
      // The plan this one supersedes goes first: a plan that stops writes no file, and the old one is never applied after it.
      settledPlans.delete(files.planFile);
      dropHeldPlan(files.planFile);
    }
    const tool = resolveTool(e.tool, env()) as Resolved;
    // The engine writes the log's path into each pairs line it reads: given from the folder, the file in the repository carries no local path.
    const argInputs = id === "logpairs" && inputs.log && isAbsolute(inputs.log) ? { ...inputs, log: relative(rootDir, inputs.log) } : inputs;
    const argv0 = e.argv(argInputs, { store: dataDir(env()), unit: files });
    // A folder whose code reaches other families than AWS is matched against each family's listing in turn (src/cold-start-providers.ts).
    const chain = root !== undefined && (id === "pair" || id === "pairimports") ? pairStages(argv0, folderFamilies(rootDir).map((f) => f.family), listedScopeIds(project), unitDir) : undefined;
    const argv = chain ? chain.main : argv0;
    const args = [...tool.pre, ...(e.tool === "engine" && root !== undefined ? engineArgs(rootDir, argv) : argv)];
    const after = (chain?.after ?? []).map((st) => ({ ...st, args: [...tool.pre, ...engineArgs(rootDir, st.argv)] }));
    const sideDocs: unknown[] = [];
    let stageOut = "";
    /** The side runs' pairs lines join the folder's pairs file, and their reports its report, before the import blocks are written. */
    const mergeSides = () => {
      const pairsPath = join(rootDir, files.pairs);
      const lines = after.filter((st) => st.kind === "side" && st.pairs).flatMap((st) => readFileSafe(st.pairs!).split(/\r?\n/));
      const m = mergePairs(readFileSafe(pairsPath), lines);
      if (m.add.length) appendFileSync(pairsPath, `${readFileSafe(pairsPath) && !readFileSafe(pairsPath).endsWith("\n") ? "\n" : ""}${m.add.join("\n")}\n`);
      // The unmasked output is the one parsed; only a masked copy reaches disk.
      const merged = sideDocs.reduce((acc, d) => mergePairingReports(acc, d), jsonOf(rawOut));
      writeFileSync(join(rootDir, `${files.pairs}.report.json`), secretMasker(maskValues)(JSON.stringify(merged, null, 2), true));
      rawOut = JSON.stringify(merged);
      writeFileSync(outFile, secretMasker(maskValues)(rawOut, true));
      append(`behold: added ${m.add.length} match${m.add.length === 1 ? "" : "es"} from the other listings to ${files.pairs}\n`);
    };
    // A unit the engine has not read yet gets its modules and providers first, in this same run.
    const prelude = e.prepare && e.tool === "engine" && root !== undefined && !enginePrepared(unitDir) ? [...tool.pre, ...engineArgs(rootDir, [...PREPARE_ARGV])] : undefined;
    r.from = tool.from;
    let child: Spawned;
    const launch = (argsNow: string[], main: boolean, step = -1) => {
      // The line at the top of the log is the match as the table shows it; a match against a listing other than AWS's names that listing.
      const scope = chain ? argsNow.find((a) => a.startsWith("-index-scope=")) : undefined;
      if (scope) append(`behold: this match reads the listing ${scope.slice("-index-scope=".length)} (${scope}).\n`);
      child = spawnRun(tool.cmd, argsNow, { cwd: rootDir, env: { ...unitEnv(e.tool, env(), unitDir, inputs, e.tool === "engine" || e.tool === "terraform" ? pluginCache(project) : undefined, e.tool === "behold" ? dataDir(env()) : undefined, rootDir), ...signIn.env, ...(e.tool === "behold" && inputs.family === "kubernetes" ? { [KUBE_EXEC_ENV]: "1" } : {}) }, detached: process.platform !== "win32" });
      r.pid = child.pid;
      child.stdout?.on("data", (d) => {
        if (step >= 0) {
          append(d);
          stageOut = (stageOut + String(d)).slice(-8 * 1024 * 1024);
        } else if (main && held) appendOut(d);
        else {
          append(d);
          if (main) appendOut(d);
        }
      });
      child.stderr?.on("data", append);
      child.on("error", (err) => end({ state: "failed", exit: null, startError: err.message }));
      child.on("close", (code, signal) => {
        if (!main && step < 0 && code === 0 && !a.cancelled && !a.timedOut) {
          append("behold: the folder's modules and providers are in place. Now the run itself.\n");
          try {
            launch(args, true);
            save(project, r);
          } catch (err) {
            end({ state: "failed", exit: null, startError: (err as Error).message });
          }
          return;
        }
        const ran = (main || step >= 0) && code === 0 && !a.cancelled && !a.timedOut;
        if (ran && after.length) {
          try {
            if (step >= 0 && after[step]!.kind === "side") sideDocs.push(jsonOf(stageOut));
            if (step >= 0 && after[step]!.kind === "imports") {
              const merged = jsonOf(rawOut);
              rawOut = JSON.stringify(merged && typeof merged === "object" ? { ...(merged as object), imports_out: jsonOf(stageOut) } : { imports_out: jsonOf(stageOut) });
              writeFileSync(outFile, secretMasker(maskValues)(rawOut, true));
            }
            stageOut = "";
            const next = step + 1;
            if (next < after.length && after[next]!.kind === "imports") mergeSides();
            if (next < after.length) {
              append(`behold: ${after[next]!.kind === "side" ? "now the match against the next listing" : "now the import blocks, from the merged pairs file"}.\n`);
              launch(after[next]!.args, false, next);
              save(project, r);
              return;
            }
            if (after[after.length - 1]!.kind === "side") mergeSides();
          } catch (err) {
            append(`behold: ${(err as Error).message}\n`);
            end({ state: "failed", exit: null });
            return;
          }
        }
        if (code !== 0 && lacksIndexScope(text)) append(`behold: ${ENGINE_AWS_ONLY} Put an engine that pairs other listings in place (CHOUDOUFU_BIN names one).\n`);
        end({ state: (main || step >= 0) && code === 0 ? "succeeded" : "failed", exit: code, signal });
      });
    };
    try {
      if (prelude) {
        // Up to four matches run at once, each preparing its folder: terraform's plugin cache is not safe for two inits at once, so they take turns.
        const cache = pluginCache(project);
        void initTurn(cache).then((release) => {
          if (ended || a.cancelled) return release();
          try {
            launch(prelude, false);
            child.on("close", release);
            child.on("error", release);
          } catch (err) {
            release();
            end({ state: "failed", exit: null, startError: (err as Error).message });
          }
        });
      } else if (id === "tfinit") {
        // terraform init fills the same plugin cache: it takes its turn too, here and against other behold processes.
        void initTurn(pluginCache(project)).then((release) => {
          if (ended || a.cancelled) return release();
          try {
            launch(args, true);
            child.on("close", release);
            child.on("error", release);
          } catch (err) {
            release();
            end({ state: "failed", exit: null, startError: (err as Error).message });
          }
        });
      } else launch(args, true);
    } catch (err) {
      if (lock) restoreLock(rootDir, lock);
      const done: RunRecord = { ...r, state: "failed", endedAt: now().toISOString(), exit: null, startError: (err as Error).message };
      save(project, done);
      return { ok: true, record: done };
    }
    a = {
      project,
      record: r,
      cancelled: false,
      timedOut: false,
      stop: (s) => (child ? stopTree(child.pid, child, s) : end({ state: "cancelled", exit: null })),
      timer: setTimeout(() => {
        a.timedOut = true;
        stopTree(child.pid, child);
        setTimeout(() => stopTree(child.pid, child, "SIGKILL"), 5000).unref?.();
      }, e.timeoutMs),
    };
    a.timer.unref?.();
    activeOf(project).set(myKey, a);
    beat();
    save(project, r);
    return { ok: true, record: r };
  }

  function cancel(project: string, id: RunId, root?: string, deployment = "", family = ""): RunRecord | undefined {
    const a = activeOf(project).get(runKey(id, root, deployment, family));
    if (!a) return undefined;
    a.cancelled = true;
    a.stop();
    setTimeout(() => a.stop("SIGKILL"), 5000).unref?.();
    return a.record;
  }

  function log(project: string, id: RunId, root: string | undefined, from: number, deployment = "", family = ""): { text: string; next: number } {
    let buf: Buffer;
    try {
      buf = readFileSync(file(project, id, root, "log", deployment, family));
    } catch {
      return { text: "", next: 0 };
    }
    const at = Number.isFinite(from) && from >= 0 && from <= buf.length ? from : 0;
    const end = Math.min(buf.length, at + 256 * 1024);
    return { text: buf.subarray(at, end).toString("utf8"), next: end };
  }

  /** The generated values the newest imports run of a unit read back and wrote blocks for. */
  function engineWroteOf(project: string, root: string, deployment: string): string[] {
    const id = newestImportsRun(record(project, "imports", root, deployment), record(project, "pairimports", root, deployment));
    if (!id) return [];
    const doc = importsDoc(id, jsonOf(stdout(project, id, root, deployment))) as { entries?: { address?: unknown; status?: unknown }[]; recovered?: { address?: unknown; error?: unknown }[] } | undefined;
    // Only the generated values it read back: a matched resource's block has its line in the pairs file, and one without is stale.
    return (doc?.recovered ?? []).filter((x) => !x.error).map((x) => x.address).filter((a): a is string => typeof a === "string");
  }

  /** One unit as it stands on disk and in its last runs. */
  function unitState(project: string, root: string, deployment: string, asOfFiles = false) {
    const dir = join(resolve(project), root);
    const pairs = pairsFileOf(deployment);
    const imports = importsFileOf(deployment);
    const pairsText = existsSync(join(dir, pairs)) ? readFileSafe(join(dir, pairs)) : undefined;
    const last = (id: RunId) => record(project, id, root, deployment);
    const doc = (id: RunId) => (last(id) ? jsonOf(stdout(project, id, root, deployment)) : undefined);
    // A plan older than an edit of the folder's code is of other code: no plan, and no Done, until it plans again.
    const planRec0 = last("tfplan");
    const handed = PLAN_ANSWERS.get(`${pkey(project)}\0${unitKey(root, deployment)}`);
    // A process that holds none of the answers a plan was handed (a --status read) takes the plan as of its files: they are what it can check.
    const asOf = asOfFiles && !handed && !!planRec0?.fileSha && planRec0.fileSha === planInputPrint(dir, deployment);
    const planRec = planRec0 && !asOf && planStale(dir, deployment, planRec0, createdIn(written(project), root), handed) ? undefined : planRec0;
    const planText = planRec && (planRec.state === "succeeded" || planRec.state === "failed") ? stdout(project, "tfplan", root, deployment) : "";
    const show = last("tfshow");
    // A saved plan read is used only when it is of the newest plan.
    const showFresh = !!(show && planRec && show.state === "succeeded" && Date.parse(show.startedAt) >= Date.parse(planRec.endedAt ?? planRec.startedAt));
    const dry = doc("dryrun");
    const impId = newestImportsRun(last("imports"), last("pairimports"));
    const imp = impId ? importsDoc(impId, doc(impId)) : undefined;
    const rel = doc("releasedry");
    const outRec = last("outputs");
    const opRec = last("outputsplan");
    return {
      deployment,
      pairs,
      imports,
      pairsFile: pairsText === undefined ? null : { lines: [...pairedAddresses(pairsText)].length },
      importsFile: existsSync(join(dir, imports)),
      /** Its state is back: a local state file holds every address it imports (or matched). Read from the files, so a later process says so whatever its kept plan's age. */
      recovered: stateHolds(dir, deployment, existsSync(join(dir, imports)) ? readFileSafe(join(dir, imports)) : undefined, pairsText),
      // A plan that stopped on an error is no plan to apply: it carries the error, not ready counts.
      plan: planText ? (planRec!.state === "failed" ? { ...(planSummary(planText) ?? {}), failed: true, error: planError(readFileSafe(file(project, "tfplan", root, "log", deployment))) } : (planSummary(planText) ?? null)) : null,
      /** The in-place changes read off the plan's text, when no saved plan could be read. */
      planUpdates: planText ? updatesFromText(planText) : [],
      /** The newest plan, read resource by resource, or null. */
      planRead: showFresh ? (readPlanJson(jsonOf(stdout(project, "tfshow", root, deployment))) ?? null) : null,
      planAt: planRec?.endedAt ?? null,
      /** The engine's classification of this very plan, when it gave one: what the apply writes, and the updates that change no value. */
      planClass: (() => {
        const c = readPlanClass(unitCacheDir(dirOf(project), root, deployment));
        return c && planRec?.endedAt && c.at === planRec.endedAt ? { at: c.at, doc: c.plan ? { plan: c.plan } : null, ...(c.error ? { error: c.error } : {}) } : null;
      })(),
      dryRun: dry && typeof dry === "object" ? dry : null,
      importsRun: imp && typeof imp === "object" ? imp : null,
      release: rel && typeof rel === "object" ? rel : null,
      /** The outputs the estate has published, read by the engine, and when; null before that read. */
      outputs: outRec && outRec.state === "succeeded" ? { names: publishedOutputs(doc("outputs")), values: publishedValues(doc("outputs")), at: outRec.startedAt } : null,
      /** The engine plan that would publish them, read; null before it ran. */
      outputsPlan: opRec && opRec.state === "succeeded" ? { ...enginePlanRead(stdout(project, "outputsplan", root, deployment)), at: opRec.startedAt, endedAt: opRec.endedAt ?? opRec.startedAt } : null,
      /** The engine's classification of that very plan, when it gave one. */
      outputsPlanClass: (() => {
        const c = readPlanClass(unitCacheDir(dirOf(project), root, deployment));
        return c && opRec?.endedAt && c.at === opRec.endedAt ? { at: c.at, doc: c.plan ? { plan: c.plan } : null, ...(c.error ? { error: c.error } : {}) } : null;
      })(),
      /** The engine data home behold's runs give this unit: the person's own engine lines need the same. */
      engineHome: engineHome(unitCacheDir(dirOf(project), root, deployment)),
      prepared: enginePrepared(unitCacheDir(dirOf(project), root, deployment)),
      /** The saved plan the person may apply, when this process holds one. */
      planFile: ((f) => (existsSync(f) ? f : ""))(heldPlanFile(unitCacheDir(dirOf(project), root, deployment))),
      findings: last("check") ? hostedFindings(jsonOf(stdout(project, "check", root, deployment))) : null,
      /** Resources of providers the listing does not cover, each with its course. */
      outside: outsideOf(dir, listedScopes(listingLines(project)), pairsText ?? "", jsonOf(readPairsReport(dirOf(project), dir, root, deployment))),
    };
  }

  /** Each root as it stands on disk and in the last runs. `units` names deployments to read beside the ones behold finds. */
  function rootsState(project: string, units: readonly string[] = [], asOfFiles = false) {
    const abs = resolve(project);
    const found = rootsOf(abs);
    // Each folder's former identity: the workspace its cloud block names, or the key its own backend block names.
    const ws = found.map((r) => ({ dir: r.dir, workspace: cloudWorkspaceName(join(abs, r.dir)), key: findBackendBlock(join(abs, r.dir))?.settings.key }));
    const recs = Object.values(runs(project));
    // Each folder's own estate, as its estate file names it: a folder deployed more than once names none there.
    const estateFolders = new Map<string, string>();
    for (const r of found) {
      const e = estateOfFile(readFileSafe(join(abs, r.dir, ESTATE_FILE)));
      if (e && !estateFolders.has(e)) estateFolders.set(e, r.dir);
    }
    return found.map((r) => {
      const dir = join(abs, r.dir);
      const estateText = existsSync(join(dir, ESTATE_FILE)) ? readFileSafe(join(dir, ESTATE_FILE)) : undefined;
      const checkOut = record(project, "check", r.dir) ? jsonOf(stdout(project, "check", r.dir)) : undefined;
      const names = new Set<string>();
      /** Its variables files (`<name>.tfvars`): more than one hints at several deployments. */
      const tfvars: string[] = [];
      for (const u of units) if (u.startsWith(`${r.dir}#`) && DEPLOYMENT.test(u.slice(r.dir.length + 1))) names.add(u.slice(r.dir.length + 1));
      for (const x of recs) if (x.root === r.dir && x.deployment) names.add(x.deployment);
      try {
        for (const n of readdirSync(dir)) {
          const m = /^([a-z0-9][a-z0-9_-]*)\.pairs\.jsonl$/.exec(n);
          if (m) names.add(m[1]!);
          if (/^[a-z0-9][a-z0-9_-]*\.tfvars$/.test(n)) tfvars.push(n);
        }
      } catch {
        // no folder
      }
      const one = unitState(project, r.dir, "", asOfFiles);
      const hint = deploymentHint(dir);
      return {
        dir: r.dir,
        blocks: r.blocks,
        cloud: r.cloud,
        state: r.state,
        suggestedEstate: suggestedEstate(abs, r.dir),
        estateFile: estateText === undefined ? null : { text: estateText, estate: estateOfFile(estateText) ?? null },
        /** The folder has been prepared (its .terraform directory is there), by behold or in a terminal. */
        initialized: existsSync(join(dir, ".terraform")) || one.prepared,
        /** The file whose cloud block still sends the state to the hosted platform, or null. */
        cloudBlock: findCloudBlock(dir)?.file ?? null,
        /** A .tf.json file that sends the state to the hosted platform: behold does not edit it. */
        hostedJson: hostedJsonFile(dir) ?? null,
        /** A backend block of the folder's own (not the hosted platform's): its file, type and plain settings. */
        backendBlock: (() => {
          const b = findBackendBlock(dir);
          return b ? { file: b.file, type: b.type, settings: b.settings } : null;
        })(),
        /** The workspace its cloud block names, when one literal name. */
        workspace: ws.find((w) => w.dir === r.dir)?.workspace ?? null,
        /** The cloud block picks its workspaces by tags or a prefix: deployed more than once. */
        deploymentHint: hint ? hint.hint : null,
        tfvars: tfvars.sort(),
        importsFile: one.importsFile,
        recovered: one.recovered,
        plan: one.plan,
        planUpdates: one.planUpdates,
        planRead: one.planRead,
        written: ["imports.tf", PAIRS_FILE, `${PAIRS_FILE}.report.json`, ESTATE_FILE].filter((f) => existsSync(join(dir, f))),
        pairsFile: one.pairsFile,
        findings: checkOut === undefined ? null : hostedFindings(checkOut),
        dryRun: one.dryRun,
        outside: one.outside,
        importsRun: one.importsRun,
        release: one.release,
        outputs: one.outputs,
        outputsPlan: one.outputsPlan,
        outputsPlanClass: one.outputsPlanClass,
        engineHome: one.engineHome,
        planFile: one.planFile,
        planAt: one.planAt,
        /** Module calls whose source is not in the repository, each with the folders here that may hold its copy. */
        modules: remoteModules(dir).map((m) => ({ ...m, copies: moduleCopyTargets(abs, m.source, found.map((x) => x.dir)) })),
        /** What this folder reads from other folders, and which folder each read names. */
        reads: remoteReads(dir, true).map((x) => {
          // A read of an estate's published outputs names the folder whose estate file names that estate.
          if (x.kind === "terraform_estate_outputs") return { ...x, upstream: estateFolders.get(x.estate ?? "") ?? "" };
          const candidates = upstreamCandidates(x, ws, r.dir);
          return { ...x, upstream: candidates.length === 1 ? candidates[0]! : "", ...(candidates.length > 1 ? { candidates } : {}) };
        }),
        units: Object.fromEntries([...names].sort().map((n) => [n, unitState(project, r.dir, n, asOfFiles)])),
      };
    });
  }

  /** Write a root's estate file; never over one that is there. For a folder deployed more than once, the file names no estate: each deployment's run gives its own. */
  function writeEstateFile(project: string, rawRoot: unknown, raw: unknown): { ok: true; file: string; text: string } | { ok: false; status: 400 | 409 | 422; error: string; field?: InputField } {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false, status: 400, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false, status: 422, error: problems[0]!.text, field: problems[0]!.field };
    const several = !!inputs.deployment;
    const parsed = inputs.records ? parseRecordsUrl(inputs.records) : undefined;
    const store = parsed && "store" in parsed ? parsed.store : undefined;
    // A store other than S3 needs no records bucket; an S3 URL names its bucket, and may name its region.
    const needs = store && store.kind !== "s3" ? [] : store && store.kind === "s3" ? (store.region ? [] : (["bucketRegion"] as const)) : (["bucket", "bucketRegion"] as const);
    if (several && store && "prefix" in store && store.prefix) return { ok: false, status: 422, error: `${root} is deployed more than once, so its file names no estate, and a prefix needs one: each estate's records go under <prefix>/<estate>. Name the store without a prefix.`, field: "records" };
    for (const f of [...(several ? [] : (["estate"] as const)), ...needs] as const) if (!inputs[f]) return { ok: false, status: 422, error: missingInputs("init", inputs).find((p) => p.field === f)?.text ?? `${f} is needed`, field: f };
    const abs = resolve(project);
    const target = join(abs, root, ESTATE_FILE);
    if (existsSync(target)) return { ok: false, status: 409, error: `${join(root, ESTATE_FILE)} is there already; behold never edits one. Change it by hand, or delete it and write it again here.` };
    if (!several) {
      for (const other of rootsFor(project)) {
        if (other === root) continue;
        const t = readFileSafe(join(abs, other, ESTATE_FILE));
        if (t && estateOfFile(t) === inputs.estate) return { ok: false, status: 409, error: `${other} already uses the name ${inputs.estate}. Give each folder its own name: a shared name lets one plan destroy the other's resources.`, field: "estate" };
      }
    }
    // Two folders joined by a read keep their records in one store: a folder whose estate file names another is named here, before anything is written.
    const mine = store ?? { kind: "s3" as const, bucket: inputs.bucket };
    const ws = rootsFor(project).map((d) => ({ dir: d, workspace: cloudWorkspaceName(join(abs, d)), key: findBackendBlock(join(abs, d))?.settings.key }));
    const joined = [
      ...remoteReads(join(abs, root)).flatMap((x) => upstreamCandidates(x, ws, root).slice(0, 1).map((up) => ({ reader: root, upstream: up }))),
      ...rootsFor(project).filter((d) => d !== root).flatMap((d) => remoteReads(join(abs, d)).flatMap((x) => upstreamCandidates(x, ws, d).slice(0, 1).filter((up) => up === root).map(() => ({ reader: d, upstream: root })))),
    ];
    const localRead = mine.kind === "local" ? joined.find((j) => j.upstream && j.upstream !== j.reader) : undefined;
    if (localRead) return { ok: false, status: 409, error: localReadsText(localRead.reader, localRead.upstream), field: "records" };
    const split = storeSplits(joined, (d) => (d === root ? mine : storeOfEstateFile(readFileSafe(join(abs, d, ESTATE_FILE)))))[0];
    if (split) return { ok: false, status: 409, error: `${split.reader} reads ${split.upstream}, and their records would be in different stores: ${split.reader} in ${split.readerStore}, ${split.upstream} in ${split.upstreamStore}. Keep both in one store.`, field: "records" };
    const text = several ? estateFileText("", inputs.bucket, inputs.bucketRegion, store) : estateFileText(inputs.estate, inputs.bucket, inputs.bucketRegion, store);
    writeFileSync(target, text, { flag: "wx" });
    noteWrites(project, [{ file: rel(root, ESTATE_FILE), how: "created", by: "the estate file" }]);
    setGuide(project, { codeEdit: { kind: "estate_file", file: rel(root, ESTATE_FILE), at: new Date().toISOString() } });
    return { ok: true, file: join(root, ESTATE_FILE), text };
  }

  /** Add one hand line to a unit's pairs file. */
  function addPairLine(project: string, rawRoot: unknown, line: unknown, rawDeployment?: unknown, rewriteByReference = false): { ok: true; file: string } | { ok: false; status: 400 | 409; error: string } {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false, status: 400, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const deployment = typeof rawDeployment === "string" ? rawDeployment : "";
    if (deployment && !DEPLOYMENT.test(deployment)) return { ok: false, status: 400, error: "a deployment's name is lowercase letters, digits, dashes and underscores" };
    if (typeof line !== "string" || /[\r\n]/.test(line) || !isPairsLine(line)) return { ok: false, status: 400, error: "the line is not one pairs v1 line: an object with an address and an id, or a value_from in place of the id" };
    const v = JSON.parse(line) as { address: string; id?: string; value_from?: string; from?: string };
    const clean = JSON.stringify(v.value_from ? { address: v.address, value_from: v.value_from, from: "hand" } : { address: v.address, id: v.id, from: "hand" });
    const name = pairsFileOf(deployment);
    const target = join(resolve(project), root, name);
    const text = readFileSafe(target);
    // The same match again (an answer given before a stop, before its folder was matched again) is taken as given.
    if (text.split(/\r?\n/).some((l) => l.trim() === clean)) return { ok: true, file: join(root, name) };
    if (!v.value_from && pairedIds(text).get(v.address) === v.id) return { ok: true, file: join(root, name) };
    // A line naming its id by reference takes the place of one that held the id itself: the value leaves the file.
    if (v.value_from && rewriteByReference) {
      const lines = text.split(/\r?\n/);
      const at = lines.findIndex((l) => isPairsLine(l) && (JSON.parse(l) as { address: string }).address === v.address);
      if (at >= 0) {
        lines[at] = clean;
        writeFileSync(target, lines.join("\n"), { mode: 0o600 });
        noteWrites(project, [{ file: rel(root, name), how: "edited", by: "a pair by hand" }]);
        return { ok: true, file: join(root, name) };
      }
    }
    if (pairedAddresses(text).has(v.address)) return { ok: false, status: 409, error: `${join(root, name)} already has a line for ${v.address}. Edit that line in the file to change it.` };
    const had = existsSync(target);
    appendPairs(target, [clean]);
    noteWrites(project, [{ file: rel(root, name), how: had ? "edited" : "created", by: "a pair by hand" }]);
    return { ok: true, file: join(root, name) };
  }

  /** Where the state will live, with the lock file when the installed terraform can use one. */
  function placeFor(inputs: RunInputs): { place: StatePlace } | { problem: InputProblem } {
    const p = statePlace(inputs);
    if ("problem" in p) return p;
    const layout = inputs.stateLayout || "keys";
    return { place: p.place.kind === "s3" ? { ...p.place, lockfile: supportsLockfile(tfVersion(env())), layout } : { ...p.place, layout } };
  }

  /** The edit that gives a deployment's backend file behold's settings, when one is there with others: shown before it is written. */
  function backendFileFor(project: string, rawRoot: unknown, raw: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false as const, status: 422 as const, error: problems[0]!.text, field: problems[0]!.field };
    const files = unitFiles(root, inputs, unitCacheDir(dirOf(project), root, inputs.deployment));
    if (!files.backendFile) return { ok: true as const, none: "This unit has no backend file of its own." };
    const name = files.backendFile.name;
    const before = readFileSafe(join(resolve(project), root, name));
    if (!existsSync(join(resolve(project), root, name))) return { ok: true as const, none: `${rel(root, name)} is not there yet: terraform init writes it.` };
    const after = backendFileText(inputs.deployment, files.backendFile.settings);
    if (before === after) return { ok: true as const, none: `${rel(root, name)} already has behold's settings.` };
    const diff = lineDiff(before, after);
    const edit: FileEdit = { root, file: rel(root, name), sha: editSha(before, diff), created: false, after, diff };
    return { ok: true as const, edit };
  }

  function writeBackendFile(project: string, rawRoot: unknown, raw: unknown, fromSha: unknown) {
    const r = backendFileFor(project, rawRoot, raw);
    if (!r.ok) return r;
    if ("none" in r) return { ok: false as const, status: 409 as const, error: r.none };
    if (typeof fromSha !== "string") return { ok: false as const, status: 400 as const, error: "send the sha of the edit you were shown" };
    const w = writeFileEdit(resolve(project), r.edit, fromSha);
    if (w.ok) noteWrites(project, [{ file: w.file, how: "edited", by: "the deployment's backend settings" }]);
    return w;
  }

  /** The edit that points a folder at where its state will live, shown before it is written. */
  function backendEditFor(project: string, rawRoot: unknown, raw: unknown, replace = false) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false as const, status: 422 as const, error: problems[0]!.text, field: problems[0]!.field };
    const p = placeFor(inputs);
    if ("problem" in p) return { ok: false as const, status: 422 as const, error: p.problem.text, field: p.problem.field };
    const e = backendEdit(resolve(project), root, p.place, !!inputs.deployment, replace);
    if ("none" in e) return { ok: true as const, none: e.none };
    return { ok: true as const, edit: { root: e.root, file: e.file, sha: e.sha, diff: e.diff } };
  }

  /** Where a unit's state will live, checked now: empty, versioned, locked. */
  /** Read the state bucket's own region before an edit or a check names one. */
  const learnRegion = (raw: unknown) => learnBucketRegion(raw, s3, env());

  async function stateTargetFor(project: string, rawRoot: unknown, raw: unknown) {
    await learnRegion(raw);
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false as const, status: 422 as const, error: problems[0]!.text, field: problems[0]!.field };
    const p = placeFor(inputs);
    if ("problem" in p) return { ok: false as const, status: 422 as const, error: p.problem.text, field: p.problem.field };
    return { ok: true as const, target: await stateTarget(resolve(project), root, inputs, p.place, { env: env(), s3, tfVersion }) };
  }

  /** Write the backend edit once confirmed: only from the file it was shown from, and never onto a place that already holds something. */
  async function writeBackendEdit(project: string, rawRoot: unknown, raw: unknown, fromSha: unknown, replace = false) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (typeof fromSha !== "string" || !/^[0-9a-f]{64}$/.test(fromSha)) return { ok: false as const, status: 400 as const, error: "send the sha of the edit you were shown" };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false as const, status: 422 as const, error: problems[0]!.text, field: problems[0]!.field };
    const p = placeFor(inputs);
    if ("problem" in p) return { ok: false as const, status: 422 as const, error: p.problem.text, field: p.problem.field };
    const t = await stateTarget(resolve(project), root, inputs, p.place, { env: env(), s3, tfVersion });
    if (t.empty === false) return { ok: false as const, status: 409 as const, error: t.checks.find((c) => c.key === "state-empty")?.text ?? `Something is already at ${t.where}.` };
    const res = applyBackendEdit(resolve(project), root, p.place, fromSha, !!inputs.deployment, replace);
    if (res.ok) {
      noteWrites(project, [{ file: res.file, how: "edited", by: "the backend edit" }]);
      setGuide(project, { codeEdit: { kind: "backend", file: res.file, at: new Date().toISOString() } });
      // The new backend's safety, as read before the first apply: kept for the report.
      const said = (k: string) => t.checks.find((c) => c.key === k);
      setGuide(project, {
        unit: unitKey(root, inputs.deployment),
        safety: {
          backend: p.place.kind,
          ...(said("versioning") ? { versioning: said("versioning")!.status === "pass" ? "on" : "off" } : {}),
          ...(said("encryption") ? { encryption: said("encryption")!.status === "pass" ? "on" : "off" } : {}),
          locking: p.place.kind === "s3" && t.lockfile ? "use_lockfile" : "none",
        },
      });
      // Where this unit's state now lives, for the report: the location only.
      setGuide(project, { unit: unitKey(root, inputs.deployment), target: t.where });
    }
    return res;
  }

  /** A reading folder's read, checked: it is one the folder has, and the upstream is a folder behold found. */
  function readFor(project: string, rawRoot: unknown, rawName: unknown, rawUpstream: unknown) {
    const roots = rootsFor(project);
    const root = rootOf(rawRoot, roots);
    if (root === undefined) return { error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const upstream = rootOf(rawUpstream, roots);
    if (upstream === undefined || upstream === root) return { error: `${JSON.stringify(rawUpstream ?? null)} is not another folder behold found` };
    const read = remoteReads(join(resolve(project), root)).find((x) => x.kind === "terraform_remote_state" && x.name === rawName);
    if (!read) return { error: `${root} has no data.terraform_remote_state.${String(rawName)}` };
    return { root, upstream, read };
  }

  /** The edit that points one read at the state its upstream folder now keeps, shown before it is written. */
  function remoteEditFor(project: string, rawRoot: unknown, rawName: unknown, rawUpstream: unknown, raw: unknown) {
    const r = readFor(project, rawRoot, rawName, rawUpstream);
    if ("error" in r) return { ok: false as const, status: 400 as const, error: r.error! };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false as const, status: 422 as const, error: problems[0]!.text, field: problems[0]!.field };
    const p = statePlace(inputs);
    if ("problem" in p) return { ok: false as const, status: 422 as const, error: p.problem.text, field: p.problem.field };
    // The key is the upstream's own, not the reader's deployment's. An upstream deployed more than once has a state per deployment: its reads take variables instead.
    if (unitsIn(join(resolve(project), r.upstream)).some(Boolean)) return { ok: false as const, status: 409 as const, error: `${r.upstream} is deployed more than once. Pass the values this read takes as variables.` };
    const e = remoteStateEdit(resolve(project), r.root, r.read.name, p.place, r.upstream, "");
    if ("none" in e) return { ok: true as const, none: e.none };
    return { ok: true as const, edit: { root: e.root, file: e.file, sha: e.sha, diff: e.diff, read: r.read.address, upstream: r.upstream } };
  }

  function writeRemoteEdit(project: string, rawRoot: unknown, rawName: unknown, rawUpstream: unknown, raw: unknown, fromSha: unknown) {
    const r = readFor(project, rawRoot, rawName, rawUpstream);
    if ("error" in r) return { ok: false as const, status: 400 as const, error: r.error! };
    if (typeof fromSha !== "string" || !/^[0-9a-f]{64}$/.test(fromSha)) return { ok: false as const, status: 400 as const, error: "send the sha of the edit you were shown" };
    const { inputs, problems } = parseInputs(raw, project);
    if (problems.length) return { ok: false as const, status: 422 as const, error: problems[0]!.text, field: problems[0]!.field };
    const p = statePlace(inputs);
    if ("problem" in p) return { ok: false as const, status: 422 as const, error: p.problem.text, field: p.problem.field };
    // The key is the upstream's own, not the reader's deployment's. An upstream deployed more than once has a state per deployment: its reads take variables instead.
    if (unitsIn(join(resolve(project), r.upstream)).some(Boolean)) return { ok: false as const, status: 409 as const, error: `${r.upstream} is deployed more than once. Pass the values this read takes as variables.` };
    const res = applyRemoteStateEdit(resolve(project), r.root, r.read.name, p.place, r.upstream, fromSha, "");
    if (res.ok) {
      noteWrites(project, [{ file: res.file, how: "edited", by: `the read of ${r.upstream}` }]);
      setGuide(project, { codeEdit: { kind: "remote_state", file: res.file, address: r.read.address ?? `data.terraform_remote_state.${r.read.name}`, at: new Date().toISOString() } });
    }
    return res;
  }

  /** The upstream folder's estate, from the estate file behold wrote there: its outputs are kept under that name. */
  function upstreamEstate(project: string, upstream: string): string {
    return estateOfFile(readFileSafe(join(resolve(project), upstream, ESTATE_FILE))) ?? "";
  }

  /** Move to a new backend: the edit that moves one data.terraform_remote_state read onto the engine's data source for its upstream's published outputs, shown before it is written. */
  function outputsEditFor(project: string, rawRoot: unknown, rawName: unknown, rawUpstream: unknown) {
    const r = readFor(project, rawRoot, rawName, rawUpstream);
    if ("error" in r) return { ok: false as const, status: 400 as const, error: r.error! };
    const estate = upstreamEstate(project, r.upstream);
    if (!estate) return { ok: false as const, status: 409 as const, error: `${r.upstream} has no ${ESTATE_FILE} naming its estate yet.` };
    const e = estateOutputsEdit(resolve(project), r.root, r.read.name, estate);
    if ("none" in e) return { ok: true as const, none: e.none };
    return { ok: true as const, edit: { root: e.root, files: e.files.map((f) => f.file), sha: e.sha, diff: e.diff, read: e.read, estate: e.estate, names: e.names, upstream: r.upstream } };
  }

  function writeOutputsEdit(project: string, rawRoot: unknown, rawName: unknown, rawUpstream: unknown, fromSha: unknown) {
    const r = readFor(project, rawRoot, rawName, rawUpstream);
    if ("error" in r) return { ok: false as const, status: 400 as const, error: r.error! };
    if (typeof fromSha !== "string" || !/^[0-9a-f]{64}$/.test(fromSha)) return { ok: false as const, status: 400 as const, error: "send the sha of the edit you were shown" };
    const estate = upstreamEstate(project, r.upstream);
    if (!estate) return { ok: false as const, status: 409 as const, error: `${r.upstream} has no ${ESTATE_FILE} naming its estate yet.` };
    const res = applyEstateOutputsEdit(resolve(project), r.root, r.read.name, estate, fromSha);
    if (res.ok) {
      noteWrites(project, res.files.map((file) => ({ file, how: "edited" as const, by: `the read of ${r.upstream}'s outputs` })));
      for (const file of res.files) setGuide(project, { codeEdit: { kind: "estate_outputs", file, address: `data.terraform_estate_outputs.${r.read.name}`, at: new Date().toISOString() } });
    }
    return res;
  }

  /** The repository's git state, read now. */
  function git(project: string): GitState {
    return readGit(resolve(project), env());
  }

  const guideFile = (project: string) => join(dirOf(project), "_guide.json");
  /** What the guide keeps per project beside its runs: the ending, the plan changes ticked, where each state lives. */
  function guide(project: string): GuideKept {
    return readGuideKept(guideFile(project));
  }
  /** Keep part of the guide's state; what the patch leaves out stays as it was. The serve and the command both write it: one at a time, each on the record as it is then. */
  function setGuide(project: string, patch: Record<string, unknown>): { ok: true; guide: GuideKept } | { ok: false; error: string } {
    mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
    return withFileLock(`${guideFile(project)}.lock`, () => setGuideNow(project, patch));
  }
  function setGuideNow(project: string, patch: Record<string, unknown>): { ok: true; guide: GuideKept } | { ok: false; error: string } {
    const now = guide(project);
    if ("ending" in patch) {
      if (patch.ending !== "" && patch.ending !== "state" && patch.ending !== "stateless") return { ok: false, error: 'the ending is "state", "stateless" or ""' };
      now.ending = patch.ending;
    }
    const unit = typeof patch.unit === "string" ? patch.unit : "";
    if ("accepted" in patch) {
      if (!unit) return { ok: false, error: "name the unit the changes are for" };
      const a = patch.accepted as { at?: unknown; changes?: unknown } | null;
      if (a === null) delete now.accepted[unit];
      else {
        const got = readGuideKeptFrom({ accepted: { [unit]: a } }).accepted[unit];
        if (got) now.accepted = { ...now.accepted, [unit]: mergeAccepted(now.accepted[unit], { at: got.at, changes: got.changes }) };
      }
    }
    if ("target" in patch) {
      if (!unit) return { ok: false, error: "name the unit the target is for" };
      if (typeof patch.target === "string" && patch.target && patch.target.length < 1024) now.targets[unit] = patch.target;
      else delete now.targets[unit];
    }
    if ("oldService" in patch) {
      const o = readGuideKeptFrom({ oldService: patch.oldService }).oldService;
      if (!o) return { ok: false, error: "send the old service's checks as {checks: [{text, done}]}" };
      // The date is the moment the last box was ticked; it stays while every box stays ticked.
      const at = o.cutOff ? (now.oldService?.cutOff && now.oldService.at ? now.oldService.at : new Date().toISOString()) : undefined;
      const host = o.host ?? now.oldService?.host;
      now.oldService = { cutOff: o.cutOff, checks: o.checks, ...(at ? { at } : {}), ...(host ? { host } : {}) };
    }
    if ("codeEdit" in patch) {
      const e = readGuideKeptFrom({ codeEdits: [patch.codeEdit] }).codeEdits ?? [];
      if (e.length) now.codeEdits = [...(now.codeEdits ?? []), ...e];
    }
    for (const field of ["planned", "applied"] as const) {
      if (!(field in patch) || !unit) continue;
      const c = readGuideKeptFrom({ [field]: { [unit]: patch[field] } })[field]?.[unit];
      if (c) now[field] = { ...(now[field] ?? {}), [unit]: c };
    }
    if ("outOfState" in patch) {
      // {address, out}: a generated secret kept out of the state, or taken back in.
      const o = patch.outOfState as { address?: unknown; out?: unknown } | null;
      if (!unit || !o || typeof o.address !== "string" || !/^[A-Za-z0-9_.[\]"-]+$/.test(o.address)) return { ok: false, error: "name the unit and the generated value's address" };
      const have = new Set(now.outOfState?.[unit] ?? []);
      if (o.out === true) have.add(o.address);
      else have.delete(o.address);
      now.outOfState = { ...(now.outOfState ?? {}), [unit]: [...have] };
    }
    if ("leftWhy" in patch) {
      // {address, why}: why a resource was left out, as its question said it; why null forgets it (it was put back).
      const o = patch.leftWhy as { address?: unknown; why?: unknown } | null;
      if (!unit || !o || typeof o.address !== "string" || !/^[A-Za-z0-9_.[\]"-]+$/.test(o.address)) return { ok: false, error: "name the unit and the address left out" };
      const m = { ...(now.leftWhy?.[unit] ?? {}) };
      if (Array.isArray(o.why)) m[o.address] = o.why.filter((x): x is string => typeof x === "string" && x.length < 4000).slice(0, 8);
      else delete m[o.address];
      now.leftWhy = { ...(now.leftWhy ?? {}), [unit]: m };
    }
    if ("shared" in patch) {
      // The choices the page and the command both keep (web/cold-start-handoff.js), stamped when kept.
      const f = patch.shared;
      if (typeof f !== "string" || f.length > 512_000 || !isJsonObject(f)) return { ok: false, error: "send the choices as the stored form, a JSON object in a string" };
      now.shared = { at: new Date().toISOString(), form: dropTypedSecrets(f, project) };
    }
    if ("stop" in patch) {
      // Where the terminal command stopped, as its --json document: the page shows it and changes nothing.
      const f = patch.stop;
      if (typeof f !== "string" || f.length > 512_000 || !isJsonObject(f)) return { ok: false, error: "send the stop as the --json document, a JSON object in a string" };
      now.stop = { at: new Date().toISOString(), doc: f };
    }
    if ("safety" in patch && unit) {
      const x = readGuideKeptFrom({ safety: { [unit]: patch.safety } }).safety ?? {};
      if (x[unit]) now.safety = { ...(now.safety ?? {}), [unit]: x[unit]! };
    }
    mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
    // Whole or not at all, and one higher each write: the serve reads it at any moment.
    now.version = (now.version ?? 0) + 1;
    const tmp = `${guideFile(project)}.${process.pid}.${randomBytes(3).toString("hex")}`;
    writeFileSync(tmp, JSON.stringify(now, null, 2), { mode: 0o600 });
    renameSync(tmp, guideFile(project));
    return { ok: true, guide: now };
  }

  /** A folder's file edit, written once confirmed with the sha it was shown with. */
  function writeEdit(project: string, e: FileEdit, fromSha: unknown, by: string, code?: Omit<CodeEdit, "file" | "at">) {
    if (typeof fromSha !== "string" || !/^[0-9a-f]{64}$/.test(fromSha)) return { ok: false as const, status: 400 as const, error: "send the sha of the edit you were shown" };
    const res = writeFileEdit(resolve(project), e, fromSha);
    if (res.ok) {
      noteWrites(project, [{ file: res.file, how: res.created ? "created" : "edited", by }]);
      if (code) setGuide(project, { codeEdit: { ...code, file: res.file, at: new Date().toISOString() } });
    }
    return res;
  }

  /** Take the import blocks of a unit's out-of-state generated values (and the variables they read) out of its imports file. */
  function applyOutOfState(project: string, key: string): void {
    const out = guide(project).outOfState?.[key] ?? [];
    const [root, deployment = ""] = key.split("#");
    if (!root || !rootsFor(project).includes(root)) return;
    const path = join(resolve(project), root, importsFileOf(deployment));
    const text = readFileSafe(path);
    if (!text || !out.length) return;
    const after = withoutImports(text, out);
    if (after !== text) {
      writeFileSync(path, after);
      noteWrites(project, [{ file: `${root === "." ? "" : `${root}/`}${importsFileOf(deployment)}`, how: "edited", by: "keeping a generated value out of the state" }]);
    }
  }

  /** The edit that sets a resource of a provider outside the listing aside (comments it out), or puts it back. Refused for a resource a kept one reads. */
  function setAsideEditFor(project: string, rawRoot: unknown, rawAddress: unknown, putBack: boolean, rawAlong?: unknown, rawDrop?: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (typeof rawAddress !== "string" || !rawAddress) return { ok: false as const, status: 400 as const, error: "name the resource" };
    const dir = join(resolve(project), root);
    if (rawDrop !== undefined) {
      // A reader that only orders after a resource: its depends_on entry for it goes, and the reader stays.
      if (typeof rawDrop !== "string" || !rawDrop || putBack) return { ok: false as const, status: 400 as const, error: "drop names the resource the reader's depends_on lists" };
      if (!readsOnlyForOrder(dir, rawAddress, rawDrop)) return { ok: false as const, status: 409 as const, error: `${rawAddress} reads ${rawDrop} beyond its depends_on, so the entry stays.` };
      const e = dropDependsOnEdit(resolve(project), root, rawAddress, rawDrop);
      return "none" in e ? { ok: true as const, none: e.none } : { ok: true as const, edit: e };
    }
    if (!putBack && rawAlong !== undefined) {
      // A leave-out: this resource leaves the plan with the blocks that read it, named in `along`. The caller takes the matched ones out of the match too.
      if (!Array.isArray(rawAlong) || rawAlong.some((x) => typeof x !== "string")) return { ok: false as const, status: 400 as const, error: "along names the resources that leave with it" };
      const along = new Set(rawAlong as string[]);
      const block = rawAddress.replace(/\[[^\]]*\]$/, "");
      // A module call leaves the plan as a resource block does: its block, or one key of its for_each.
      const o = (block.startsWith("module.") ? moduleCalls(dir) : outsideResources(dir, [" every "])).find((x) => x.address === block);
      if (!o) return { ok: false as const, status: 409 as const, error: `${block} is not a resource block in ${root}.` };
      if (block !== rawAddress) {
        const readers = instanceReaders(dir, rawAddress);
        const e = instanceAsideEdit(resolve(project), root, rawAddress);
        if ("none" in e) return { ok: true as const, none: e.none, readers, ...(e.wide ? { wide: true, expr: e.expr } : {}) };
        return { ok: true as const, edit: e, readers };
      }
      // A reader that reads an argument the block sets in its own code stays: that expression takes the reference's place. The rest leave with it.
      const kp = keepReadersPlan(resolve(project), root, [...new Set([...along, rawAddress])].filter((x) => !x.startsWith("module.")));
      // The readers already leaving (named in along) count too: the caller checks each leaves with it.
      const readers = block.startsWith("module.") ? o.referencedBy.filter((x) => !x.includes(":")) : o.referencedBy.filter((x) => !x.includes(":") && (along.has(x) || (kp.readers[rawAddress] ?? []).includes(x))).concat((kp.readers[rawAddress] ?? []).filter((x) => !o.referencedBy.includes(x)));
      const others = block.startsWith("module.") ? o.referencedBy.filter((x) => x.includes(":")) : [];
      const stuck = kp.stuck.filter((x) => x.target === rawAddress);
      if (others.length) return { ok: false as const, status: 409 as const, error: `${others.join(", ")} read${others.length === 1 ? "s" : ""} ${rawAddress}, so its block stays. Match it by hand instead.`, readers };
      if (stuck.length) return { ok: false as const, status: 409 as const, error: `${stuck.map((x) => `${x.place} reads ${x.ref}`).join("; ")}: a value the live object gives, which no argument in ${rawAddress}'s block sets. ${stuck.length === 1 ? "That reader stays" : "Those readers stay"}, so ${rawAddress} stays in the code.`, readers };
      const keeps = kp.subs.filter((x) => x.target === rawAddress);
      const missing = readers.filter((x) => !along.has(x));
      // The readers that only order after it (depends_on): each may keep its block with that one entry dropped.
      const orderOnly = readers.filter((x) => readsOnlyForOrder(dir, x, rawAddress));
      const e = setAsideEdit(resolve(project), root, rawAddress);
      if ("none" in e) return { ok: true as const, none: e.none, readers, orderOnly, keeps };
      return { ok: true as const, edit: e, readers, orderOnly, keeps, ...(missing.length ? { waits: missing } : {}) };
    }
    if (!putBack) {
      // A resource of a provider outside the listing, or one no pairs file matches (left out of the match): either may be set aside.
      const outside = outsideResources(dir, listedScopes(listingLines(project))).find((x) => x.address === rawAddress);
      const any = outside ?? outsideResources(dir, [" every "]).find((x) => x.address === rawAddress);
      if (!any) {
        // An instance address names its block: say so, rather than that the block is not there.
        const block = rawAddress.replace(/\[[^\]]*\]$/, "");
        const hasBlock = block !== rawAddress && outsideResources(dir, [" every "]).some((x) => x.address === block);
        return { ok: false as const, status: 409 as const, error: hasBlock ? `${rawAddress} is one instance of ${block}. A set-aside comments out the whole block, and only when every instance of it is left out.` : `${rawAddress} is not a resource block in ${root}.` };
      }
      const matched = !outside && unitsIn(dir).some((d) => readFileSafe(join(dir, pairsFileOf(d))).split(/\r?\n/).some((l) => isPairsLine(l) && (JSON.parse(l) as { address?: string }).address === rawAddress));
      if (matched) return { ok: false as const, status: 409 as const, error: `${rawAddress} is matched, so it imports. Only a resource left out of the match, or of a provider outside the listing, is set aside.` };
      const o = any;
      if (o.referencedBy.length) return { ok: false as const, status: 409 as const, error: `${o.referencedBy.join(", ")} read${o.referencedBy.length === 1 ? "s" : ""} ${rawAddress}. Match it by hand instead.` };
    }
    const e = putBack ? putBackEdit(resolve(project), root, rawAddress) : setAsideEdit(resolve(project), root, rawAddress);
    return "none" in e ? { ok: true as const, none: e.none } : { ok: true as const, edit: e };
  }

  /** The edits that keep a leave-out's readers: each reference to a leaving block's argument put back as the block's own expression. `along` names every block that leaves. */
  function keepReadersFor(project: string, rawRoot: unknown, rawAlong: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (!Array.isArray(rawAlong) || !rawAlong.length || rawAlong.some((x) => typeof x !== "string")) return { ok: false as const, status: 400 as const, error: "along names the resources that leave" };
    const kp = keepReadersPlan(resolve(project), root, rawAlong as string[]);
    return { ok: true as const, plan: kp };
  }

  /** The edit that takes arguments back out of a resource's ignore_changes. */
  function unignoreEditFor(project: string, rawRoot: unknown, rawAddress: unknown, rawAttrs: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const attrs = (Array.isArray(rawAttrs) ? rawAttrs : typeof rawAttrs === "string" ? rawAttrs.split(",") : []).map(String).filter(Boolean);
    if (typeof rawAddress !== "string" || !rawAddress) return { ok: false as const, status: 400 as const, error: "name the resource" };
    const e = removeIgnoreEdit(resolve(project), root, rawAddress, attrs);
    return "none" in e ? { ok: true as const, none: e.none } : { ok: true as const, edit: e };
  }

  /** The values a folder needs, as an edit of a variables file in it. `secret`: the values are secret, so the file must be one git ignores, and the diff masks them. */
  function valuesEditFor(project: string, rawRoot: unknown, rawFile: unknown, rawValues: unknown, secret: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const file = typeof rawFile === "string" ? rawFile.replace(/^\.\//, "") : "";
    if (!VAR_FILE.test(file) || !file.endsWith(".tfvars")) return { ok: false as const, status: 400 as const, error: "Name a variables file in the folder that ends in .tfvars, like terraform.tfvars." };
    if (!rawValues || typeof rawValues !== "object" || Array.isArray(rawValues)) return { ok: false as const, status: 400 as const, error: "send the values as name and value" };
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawValues as Record<string, unknown>)) {
      if (!VAR_NAME.test(k) || typeof v !== "string" || v.length > 4096) return { ok: false as const, status: 400 as const, error: `the value of ${VAR_NAME.test(k) ? k : "a variable"} is not a text of up to 4096 characters` };
      if (v) values[k] = v;
    }
    if (!Object.keys(values).length) return { ok: false as const, status: 422 as const, error: "Type a value first." };
    const rel = root === "." ? file : `${root}/${file}`;
    if (secret === true) {
      const ignored = gitIgnores(resolve(project), rel, env());
      if (!ignored) return { ok: false as const, status: 409 as const, error: `${rel} is not ignored by git, so the secret would be committed. Add it to .gitignore first: echo '${file}' >> ${root === "." ? "" : `${root}/`}.gitignore` };
    }
    return { ok: true as const, edit: valuesEdit(resolve(project), root, file, values, new Set(secret === true ? Object.keys(values) : [])) };
  }

  function lifecycleEditFor(project: string, rawRoot: unknown, rawAddress: unknown, rawAttrs: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const attrs = (Array.isArray(rawAttrs) ? rawAttrs : typeof rawAttrs === "string" ? rawAttrs.split(",") : []).map(String).filter(Boolean);
    if (typeof rawAddress !== "string" || !rawAddress) return { ok: false as const, status: 400 as const, error: "name the resource" };
    const e = ignoreChangesEdit(resolve(project), root, rawAddress, attrs);
    return "none" in e ? { ok: true as const, none: e.none } : { ok: true as const, edit: e };
  }

  /** The edit that sets one argument of a resource to the plain value an import read: `value` a string, number or bool. */
  function argumentEditFor(project: string, rawRoot: unknown, rawAddress: unknown, rawAttr: unknown, value: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (typeof rawAddress !== "string" || !rawAddress) return { ok: false as const, status: 400 as const, error: "name the resource" };
    if (typeof rawAttr !== "string" || !rawAttr) return { ok: false as const, status: 400 as const, error: "name the argument" };
    if (!(typeof value === "string" || typeof value === "number" || typeof value === "boolean") || String(value).length > 4096) return { ok: false as const, status: 400 as const, error: "send the value as a text, number or bool of up to 4096 characters" };
    const e = argumentValueEdit(resolve(project), root, rawAddress, rawAttr, value);
    return "none" in e ? { ok: true as const, none: e.none } : { ok: true as const, edit: e };
  }

  function moduleEditFor(project: string, rawRoot: unknown, rawName: unknown) {
    const roots = rootsFor(project);
    const root = rootOf(rawRoot, roots);
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const m = remoteModules(join(resolve(project), root)).find((x) => x.name === rawName);
    if (!m) return { ok: false as const, status: 400 as const, error: `${root} has no module ${JSON.stringify(rawName ?? null)} with a source outside the repository` };
    const copies = moduleCopyTargets(resolve(project), m.source, roots);
    const sub = moduleSubdir(m.source);
    if (!copies.length) return { ok: true as const, none: `No folder named ${registryName(m.source) || "as the module"}${sub ? ` holding ${sub}` : ""} with .tf files is in the repository. Copy the module's source into the repository first.` };
    const e = moduleSourceEdit(resolve(project), root, m.name, copies[0]!);
    return "none" in e ? { ok: true as const, none: e.none } : { ok: true as const, edit: e, copy: copies[0]!, others: copies.slice(1) };
  }

  /**
   * Read one variable's value back from the resource that holds it (the engine's
   * -read-variable). The value stays in this process: no record, log, output or
   * file holds it. The answer goes to the person's browser, which keeps it in
   * memory and passes it to runs as TF_VAR_<name>.
   */
  async function readValue(project: string, rawRoot: unknown, raw: unknown, variable: unknown): Promise<{ ok: true; variable: string; address: string; value: string } | { ok: false; status: 400 | 409 | 422; error: string; address?: string; reason?: string; attribute?: string; noValue?: boolean }> {
    if (typeof variable !== "string" || !VAR_NAME.test(variable)) return { ok: false, status: 400, error: "name the variable to read" };
    const root = typeof rawRoot === "string" ? rawRoot : "";
    if (!rootsFor(project).includes(root)) return { ok: false, status: 400, error: `${root || "that folder"} is not a folder behold found` };
    const { inputs } = parseInputs(raw, project);
    const deployment = inputs.deployment;
    const rootDir = join(resolve(project), root);
    headerFirst(rootDir);
    const unitDir = unitCacheDir(dirOf(project), root, deployment);
    const files = unitFiles(root, inputs, unitDir, existsSync(join(rootDir, ESTATE_FILE)));
    if (!existsSync(join(rootDir, files.pairs))) return { ok: false, status: 409, error: `Match ${root} first. The value is read from a matched resource.` };
    const myKey = runKey("imports", root, deployment);
    const busy = busyWith("imports", myKey, going(project));
    if (busy) return { ok: false, status: 409, error: `${busyText(project, busy)} Wait for it to finish.` };
    const r = resolveTool("engine", env());
    if (!("cmd" in r)) return { ok: false, status: 422, error: "The guide's tool is not on this computer. Install it in step 1." };
    const idsArgv = COLD_START_RUN_TABLE.imports.argv(inputs, { store: dataDir(env()), unit: files });
    const argv = idsArgv.map((a) => (a.startsWith("-imports-out=") ? `-read-variable=${variable}` : a));
    mkdirSync(unitDir, { recursive: true, mode: 0o700 });
    const lock = snapshotLock(rootDir, unitDir);
    const childEnv = { ...unitEnv("engine", env(), unitDir, inputs, pluginCache(project), undefined, rootDir), ...signInFor("engine", rootDir, inputs).env };
    for (const k of ["TF_LOG", "TF_LOG_CORE", "TF_LOG_PROVIDER", "TF_LOG_PATH"]) delete childEnv[k];
    /**
     * Why the object a pair names could not be read: the engine's reason for
     * that address in the report of the same -ids run, as a dry run (no
     * imports file, no -read-variable). Its stdout is the report and stays in
     * this process; the reason is the engine's sentence, which names no value.
     */
    /**
     * The same report also lists, under live_values, each read of the
     * variable: "empty" where the provider's read gave the argument no value
     * (a secret the API never returns). That is noValue: no read brings it back.
     */
    const refusal = (address: string): Promise<{ reason: string; noValue: boolean }> =>
      new Promise((said) => {
        let rep = "";
        let dry: Spawned;
        try {
          dry = spawnRun(r.cmd, [...r.pre, ...engineArgs(rootDir, idsArgv.filter((a) => !a.startsWith("-imports-out=")))], { cwd: rootDir, env: childEnv, detached: false });
        } catch {
          said({ reason: "", noValue: false });
          return;
        }
        dry.stdout?.on("data", (d) => {
          if (rep.length < 16 * 1024 * 1024) rep += String(d);
        });
        dry.on("error", () => said({ reason: "", noValue: false }));
        dry.on("close", () => {
          const doc = jsonOf(rep);
          rep = "";
          const hit = importsLeftOut(doc).find((x) => x.address === address);
          const lv = doc && typeof doc === "object" && Array.isArray((doc as { live_values?: unknown }).live_values) ? ((doc as { live_values: { variable?: unknown; address?: unknown; read?: unknown }[] }).live_values) : [];
          const noValue = lv.some((x) => x && x.variable === variable && x.address === address && x.read === "empty");
          said({ reason: hit?.reason ?? "", noValue });
        });
      });
    return new Promise((done) => {
      let out = "";
      let child: Spawned;
      const finish = (v: Awaited<ReturnType<typeof readValue>>) => {
        restoreLock(rootDir, lock);
        done(v);
      };
      try {
        child = spawnRun(r.cmd, [...r.pre, ...engineArgs(rootDir, argv)], { cwd: rootDir, env: childEnv, detached: false });
      } catch (err) {
        finish({ ok: false, status: 422, error: (err as Error).message });
        return;
      }
      child.stdout?.on("data", (d) => {
        if (out.length < 64 * 1024) out += String(d);
      });
      child.on("error", (err) => finish({ ok: false, status: 422, error: err.message }));
      child.on("close", () => {
        const doc = jsonOf(out) as { address?: unknown; attribute?: unknown; value?: unknown; error?: unknown; value_present?: unknown } | undefined;
        out = "";
        if (doc && typeof doc.value === "string" && doc.value !== "") {
          finish({ ok: true, variable, address: typeof doc.address === "string" ? doc.address : "", value: doc.value });
          return;
        }
        const error = doc && typeof doc.error === "string" ? doc.error : "The value could not be read back.";
        const address = doc && typeof doc.address === "string" ? doc.address : "";
        const attribute = doc && typeof doc.attribute === "string" ? doc.attribute : "";
        if (!address) {
          finish({ ok: false, status: 422, error });
          return;
        }
        // The engine read no object at all: its reason for the pair is in the dry run's report. An object it read with the argument empty: the report's live_values say so.
        const unread = doc && doc.value_present === false && /could not be read/.test(error);
        void refusal(address).then((d) => finish({ ok: false, status: 422, error, address, ...(attribute ? { attribute } : {}), ...(unread && d.reason ? { reason: d.reason } : {}), ...(d.noValue ? { noValue: true } : {}) }));
      });
    });
  }

  /**
   * The engine's classification of the saved plan an apply line applies
   * (`live-import -classify-plan`), run in the folder as it is now, after its
   * reads are repointed. The plan as JSON may hold secrets: it is read into
   * memory (the plan read held from this process, else `terraform show -json`
   * now), written for the engine to a 0600 file in behold's cache, and that
   * file is emptied and removed when the engine ends. Answers the document's
   * `plan` object, or why there is none.
   */
  /**
   * The end of a folder's recovery, on its plan that shows the state back
   * (planFact "none" or "every-run"): the imports file kept as the record,
   * the import blocks that read a variable retired, the guide's `applied`
   * entry, and a deployment's imports file removed. Answers the plan
   * record's new prints when behold changed the folder's files.
   */
  function settledPlan(project: string, root: string, deployment: string, importsFile: string, answers: Record<string, string>, append: (t: string) => void): Partial<RunRecord> {
    const rootDir = join(resolve(project), root);
    const patch: Partial<RunRecord> = {};
    const reprint = () => {
      patch.inputSha = planInputPrint(rootDir, deployment, answers);
      patch.fileSha = planInputPrint(rootDir, deployment);
    };
    // The imports file is evidence of how the state came back. Keep a copy under cold-start-record/.
    if (existsSync(join(rootDir, importsFile))) {
      try {
        const kept = keepImportsCopy(resolve(project), root, importsFile);
        if (kept) {
          noteWrites(project, [{ file: kept, how: "created", by: "a copy of the import blocks, kept as the record" }]);
          append(`behold: kept a copy of ${importsFile} at ${kept}\n`);
        }
      } catch (err) {
        append(`behold: ${importsFile} could not be copied: ${(err as Error).message}\n`);
      }
    }
    // The imports are in the state: the blocks that read a variable, and their variables, have done their job. A plain plan needs no input after this.
    try {
      const keep = join(resolve(project), RECORD_DIR, ...(root === "." ? [] : [root]));
      const gone = retireValueImports(rootDir, [importsFile], keep, deployment);
      if (gone.length) {
        // The folder's own by-value file is taken out whole: it leaves the ledger, and its copy in the record is what is left.
        const own = valueImportsFile(deployment);
        const recRel = (f: string) => [RECORD_DIR, ...(root === "." ? [] : [root]), f].join("/");
        mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
        if (gone.includes(own)) writeFileSync(ledgerFile(project), JSON.stringify(noteRemoved(written(project), [rel(root, own)], "taking out the import blocks that read a variable, once applied"), null, 2), { mode: 0o600 });
        noteWrites(project, [
          ...gone.filter((f) => f !== own).map((f) => ({ file: rel(root, f), how: "edited" as const, by: "taking out the import blocks that read a variable, once applied" })),
          ...gone.map((f) => ({ file: recRel(f), how: "created" as const, by: "a copy of the import blocks that read a variable, kept as the record" })),
        ]);
        append(`behold: took the import blocks that read a variable out of ${gone.join(", ")}. A copy is in ${RECORD_DIR}.\n`);
        // behold's own clean-up after the plan: the plan stays of what the folder now holds.
        reprint();
      }
    } catch (err) {
      append(`behold: the import blocks that read a variable could not be taken out: ${(err as Error).message}\n`);
    }
    // What the person's apply did: the last plan with something to do becomes the applied one.
    const key = unitKey(root, deployment);
    const k = guide(project);
    const p = k.planned?.[key];
    if (p && (!k.applied?.[key] || k.applied[key]!.at < p.at)) setGuide(project, { unit: key, applied: p });
    // A deployment with its state back: its imports file goes, so the next deployment's can be written.
    if (deployment) {
      try {
        if (removeWrittenImports(rootDir, importsFile)) {
          mkdirSync(dirOf(project), { recursive: true, mode: 0o700 });
          writeFileSync(ledgerFile(project), JSON.stringify(noteRemoved(written(project), [rel(root, importsFile)], "the plan that said no changes"), null, 2), { mode: 0o600 });
          append(`behold: removed ${importsFile}; the ${deployment} deployment has its state back\n`);
          reprint();
        }
      } catch (err) {
        append(`behold: ${importsFile} could not be removed: ${(err as Error).message}\n`);
      }
    }
    return patch;
  }

  /**
   * After the engine classified a folder's terraform plan of changes in place
   * only: one of the provider's every-run updates alone (everyRunOnly) ends
   * the recovery as a plan of no changes does (settledPlan); any other is the
   * plan the person's apply will do (`planned`).
   */
  function afterClassified(project: string, root: string, deployment: string, unitDir: string, plan: Record<string, unknown> | undefined): void {
    const rec = record(project, "tfplan", root, deployment);
    if (!rec || rec.state !== "succeeded") return;
    const sum = planSummary(readFileSafe(file(project, "tfplan", root, "out", deployment)));
    if (!sum || sum.noChanges || !changesInPlaceOnly(sum)) return;
    const key = unitKey(root, deployment);
    if (plan && everyRunOnly(sum, { plan })) {
      dropHeldPlan(heldPlanFile(unitDir));
      const lines: string[] = [];
      const patch = settledPlan(project, root, deployment, importsFileOf(deployment), PLAN_ANSWERS.get(`${pkey(project)}\0${key}`) ?? {}, (t) => void lines.push(t));
      if (lines.length) appendFileSync(file(project, "tfplan", root, "log", deployment), lines.join(""));
      if (Object.keys(patch).length) save(project, { ...rec, ...patch });
      return;
    }
    setGuide(project, { unit: key, planned: { at: rec.endedAt ?? rec.startedAt, import: sum.import, add: sum.add, change: sum.change, destroy: sum.destroy } });
  }

  type Classified = { ok: true; plan: Record<string, unknown>; at: string } | { ok: false; status: 400 | 409 | 422; error: string; at?: string };
  const classifying = new Map<string, Promise<Classified>>();
  async function classifyPlan(project: string, rawRoot: unknown, raw: unknown): Promise<Classified> {
    const root = typeof rawRoot === "string" ? rawRoot : "";
    if (!rootsFor(project).includes(root)) return { ok: false, status: 400, error: `${root || "that folder"} is not a folder behold found` };
    const { inputs } = parseInputs(raw, project);
    const deployment = inputs.deployment;
    const unitDir = unitCacheDir(dirOf(project), root, deployment);
    // One answer per plan, kept beside it, so the terminal, the wizard, the panel and the report read the same one.
    // The saved plan is terraform's (the first ending) or the tool's own plan of a tagged folder (a new backend): the newer.
    const at = planRunOf(project, root, deployment).at;
    const kept = readPlanClass(unitDir);
    if (at && kept && kept.at === at) return kept.plan ? { ok: true, plan: kept.plan, at } : { ok: false, status: 422, error: kept.error ?? "The engine gave no classification.", at };
    const key = `${unitDir}|${at}`;
    const going = classifying.get(key);
    if (going) return going;
    const p = classifyNow(project, root, inputs, unitDir).then((r) => {
      if (at && (r.ok || r.status === 422)) writePlanClass(unitDir, r.ok ? { at, plan: r.plan } : { at, error: r.error });
      // A plan whose only changes the provider plans on every run is never applied: once read and classified, its saved file goes and the folder's recovery ends, as with a plan of no changes.
      if (at && (r.ok || r.status === 422) && planRunOf(project, root, deployment).id === "tfplan") afterClassified(project, root, deployment, unitDir, r.ok ? r.plan : undefined);
      return { ...r, at } as Classified;
    });
    classifying.set(key, p);
    try {
      return await p;
    } finally {
      classifying.delete(key);
    }
  }

  async function classifyNow(project: string, root: string, inputs: RunInputs, unitDir: string): Promise<{ ok: true; plan: Record<string, unknown> } | { ok: false; status: 409 | 422; error: string }> {
    const deployment = inputs.deployment;
    const rootDir = join(resolve(project), root);
    const files = unitFiles(root, inputs, unitDir, existsSync(join(rootDir, ESTATE_FILE)));
    if (!existsSync(files.planFile)) return { ok: false, status: 409, error: `${root} has no saved plan.` };
    const engine = resolveTool("engine", env());
    if (!("cmd" in engine)) return { ok: false, status: 422, error: "The engine is not on this computer." };
    const collect = (cmd: string, args: string[], childEnv: NodeJS.ProcessEnv, input?: string): Promise<{ code: number | null; out: string; err: string }> =>
      new Promise((done) => {
        let out = "";
        let err = "";
        let child: Spawned;
        try {
          child = spawnRun(cmd, args, { cwd: rootDir, env: childEnv, detached: false, ...(input !== undefined ? { stdin: true } : {}) });
        } catch {
          done({ code: null, out: "", err: "" });
          return;
        }
        child.stdout?.on("data", (d) => {
          if (out.length < 64 * 1024 * 1024) out += String(d);
        });
        child.stderr?.on("data", (d) => {
          if (err.length < 64 * 1024) err += String(d);
        });
        if (input !== undefined && child.stdin) {
          child.stdin.on("error", () => undefined);
          child.stdin.end(input);
        }
        child.on("error", () => done({ code: null, out: "", err }));
        child.on("close", (code: number | null) => done({ code, out, err }));
      });
    const byEngine = planRunOf(project, root, deployment).id === "outputsplan";
    let planJson = byEngine ? "" : (livePlans.get(livePlanKey(project, root, deployment)) ?? "");
    if (byEngine) {
      // The tool's own plan file: the tool reads it, with the data home and sign-in its plan had.
      const shown = await collect(engine.cmd, [...engine.pre, ...engineArgs(rootDir, ["show", "-json", "-no-color", files.planFile])], { ...unitEnv("engine", env(), unitDir, inputs, pluginCache(project), undefined, rootDir), ...signInFor("engine", rootDir, inputs).env });
      planJson = shown.code === 0 ? shown.out : "";
      if (!jsonOf(planJson)) return { ok: false, status: 422, error: "The tool could not read its saved plan." };
    }
    if (!jsonOf(planJson)) {
      const tf = resolveTool("terraform", env());
      if (!("cmd" in tf)) return { ok: false, status: 422, error: "terraform is not on this computer." };
      const shown = await collect(tf.cmd, [...tf.pre, "show", "-json", "-no-color", files.planFile], { ...unitEnv("terraform", env(), unitDir, inputs, pluginCache(project), undefined, rootDir), ...signInFor("terraform", rootDir, inputs).env });
      planJson = shown.code === 0 ? shown.out : "";
      if (!jsonOf(planJson)) return { ok: false, status: 422, error: "terraform could not read the saved plan." };
    }
    mkdirSync(unitDir, { recursive: true, mode: 0o700 });
    const lock = snapshotLock(rootDir, unitDir);
    const childEnv = { ...unitEnv("engine", env(), unitDir, inputs, pluginCache(project), undefined, rootDir), ...signInFor("engine", rootDir, inputs).env };
    for (const k of ["TF_LOG", "TF_LOG_CORE", "TF_LOG_PROVIDER", "TF_LOG_PATH"]) delete childEnv[k];
    const classified = (r: { out: string }) => {
      const d = jsonOf(r.out) as { format?: unknown; plan?: unknown } | undefined;
      return !!d && d.format === "live-import-classify/v1" && !!d.plan && typeof d.plan === "object";
    };
    // The plan goes to the engine on stdin: nothing of it touches the disk.
    let res = await collect(engine.cmd, [...engine.pre, ...engineArgs(rootDir, ["live-import", "-classify-plan=-"])], childEnv, planJson);
    if (classified(res)) {
      planJson = "";
      restoreLock(rootDir, lock);
      return keptClass(res);
    }
    // An engine that does not read the plan from stdin gets it in a 0600 file it reads once, emptied and removed after.
    // The file sits beside the held plan, outside the cache: a crash before its removal leaves it where the plan goes too.
    const file = join(dirname(files.planFile), `classify-${randomBytes(6).toString("hex")}.json`);
    writeFileSync(file, planJson, { mode: 0o600 });
    planJson = "";
    try {
      res = await collect(engine.cmd, [...engine.pre, ...engineArgs(rootDir, ["live-import", `-classify-plan=${file}`])], childEnv);
    } finally {
      // No secret is left in the cache: the file is emptied, then removed.
      try {
        writeFileSync(file, "");
        unlinkSync(file);
      } catch {
        // already gone
      }
      restoreLock(rootDir, lock);
    }
    if (!classified(res)) return { ok: false, status: 422, error: res.code === 0 ? "The engine gave no classification." : "The engine could not classify the plan: it may be older than this behold." };
    return keptClass(res);
  }

  /** The run whose saved plan a folder's apply applies: terraform's plan or the tool's own, whichever ended last, and when. */
  function planRunOf(project: string, root: string, deployment: string): { id: "tfplan" | "outputsplan"; at: string } {
    const tf = record(project, "tfplan", root, deployment)?.endedAt ?? "";
    const op = record(project, "outputsplan", root, deployment)?.endedAt ?? "";
    return op && (!tf || Date.parse(op) > Date.parse(tf)) ? { id: "outputsplan", at: op } : { id: "tfplan", at: tf };
  }

  /** Kept of the engine's document: what the plan writes and why, by address and attribute name. Values never. */
  function keptClass(res: { out: string }): { ok: true; plan: Record<string, unknown> } {
    const plan = (jsonOf(res.out) as { plan: Record<string, unknown> }).plan;
    const keep = ["ran", "not_run", "error", "quiet_updates", "no_value_change_updates", "writing_updates", "computed_unknown_updates", "unread_replace_paths"];
    return { ok: true, plan: Object.fromEntries(keep.filter((k) => k in plan).map((k) => [k, plan[k]])) };
  }

  /**
   * A generated value whose import id is its secret: where the code puts it
   * (each resource argument that holds it), and the value solved from the
   * live argument the newest plan read holds. The value goes to the caller's
   * memory only: no record, log or file holds it.
   */
  function valueSite(project: string, rawRoot: unknown, rawAddress: unknown, deployment: string): { ok: true; sites: { address: string; argument: string; words: string }[]; solved?: { address: string; argument: string; value: string } } | { ok: false; status: 400; error: string } {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false, status: 400, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (typeof rawAddress !== "string" || !secretId(rawAddress)) return { ok: false, status: 400, error: "name a generated value whose import id is its secret" };
    const sites = valueSites(join(resolve(project), root), rawAddress);
    // The plan as terraform printed it, held in memory: the copy on disk has every sensitive value masked.
    const doc = jsonOf(livePlans.get(livePlanKey(project, root, deployment)) ?? "") as { resource_changes?: { address?: string; change?: { before?: Record<string, unknown> } }[]; prior_state?: unknown } | undefined;
    const liveOf = (address: string, argument: string): string | undefined => {
      const rc = (doc?.resource_changes ?? []).find((x) => x.address === address);
      const v = rc?.change?.before?.[argument];
      if (typeof v === "string") return v;
      const walk = (m: unknown): string | undefined => {
        const mod = m as { resources?: { address?: string; values?: Record<string, unknown> }[]; child_modules?: unknown[] } | undefined;
        const r = (mod?.resources ?? []).find((x) => x.address === address)?.values?.[argument];
        if (typeof r === "string") return r;
        for (const c of mod?.child_modules ?? []) {
          const got = walk(c);
          if (got !== undefined) return got;
        }
        return undefined;
      };
      return walk((doc?.prior_state as { values?: { root_module?: unknown } } | undefined)?.values?.root_module);
    };
    let solved: { address: string; argument: string; value: string } | undefined;
    for (const site of sites) {
      const live = liveOf(site.address, site.argument);
      // A masked text is no live value: nothing is solved from it.
      const value = live === undefined || live.includes(SENSITIVE_MASK) ? undefined : solveTemplate(site.expression, rawAddress, live);
      if (value !== undefined) {
        solved = { address: site.address, argument: site.argument, value };
        break;
      }
    }
    return { ok: true, sites: sites.map((x) => ({ address: x.address, argument: x.argument, words: siteWords(x, rawAddress) })), ...(solved ? { solved } : {}) };
  }

  /**
   * A generated value no import brings back, that resources read: the edit
   * that keeps it where the cloud holds it (shown without sha), and its
   * write (with the sha shown). Each file's old text goes to the record
   * folder first. Keeps no value: none is read.
   */
  function keepValue(project: string, rawRoot: unknown, rawAddress: unknown, fromSha?: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (typeof rawAddress !== "string" || !/^[a-z0-9_]+\.[A-Za-z0-9_-]+$/.test(rawAddress)) return { ok: false as const, status: 400 as const, error: "name a generated value's resource block" };
    const r = keptValueEdits(resolve(project), root, rawAddress, (t) => !!valueProvider(t));
    if ("none" in r) return { ok: true as const, none: r.none };
    const sha = editSha("", r.edits.map((e) => e.sha));
    const shown = { ok: true as const, sha, variables: r.variables, ignores: r.ignores, edits: r.edits.map((e) => ({ file: e.file, created: e.created, diff: e.diff })) };
    if (fromSha === undefined) return shown;
    if (fromSha !== sha) return { ok: false as const, status: 409 as const, error: "The folder changed since the edit was shown. Look at the new edit and confirm it again." };
    const keep = join(resolve(project), RECORD_DIR, ...(root === "." ? [] : [root]), "kept-value");
    mkdirSync(keep, { recursive: true });
    for (const e of r.edits) if (!e.created) copyFileSync(join(resolve(project), e.file), join(keep, basename(e.file)));
    for (const e of r.edits) {
      const w = writeEdit(project, e, e.sha, `keeping ${rawAddress} where the cloud holds it`, e.after.includes(`${KEPT_MARK}${rawAddress}`) ? { kind: "set_aside", address: rawAddress } : undefined);
      if (!w.ok) return { ok: false as const, status: 409 as const, error: w.error };
    }
    for (const g of r.ignores) setGuide(project, { codeEdit: { kind: "ignore_changes", file: r.edits.find((e) => !e.created && new RegExp(`resource\\s+"${g.address.split(".")[0]}"\\s+"${g.address.split(".")[1]}"`).test(e.after))?.file ?? "", address: g.address, attributes: g.arguments, at: new Date().toISOString() } });
    return { ...shown, written: r.edits.map((e) => e.file) };
  }

  /** Write the import block that reads a secret generated value from a sensitive variable: never the value. */
  function valueImport(project: string, rawRoot: unknown, rawAddress: unknown, deployment: string): { ok: true; file: string; variable: string } | { ok: false; status: 400 | 409; error: string } {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false, status: 400, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    if (typeof rawAddress !== "string" || !secretId(rawAddress)) return { ok: false, status: 400, error: "name a generated value whose import id is its secret" };
    const dir = join(resolve(project), root);
    const own = valueImportsFile(deployment);
    const to = new RegExp(`\\bto\\s*=\\s*${rawAddress.replace(/[.[\]"]/g, (c) => `\\${c}`)}\\s*\n`);
    const other = readdirSync(dir).filter((f) => f.endsWith(".tf") && f !== own).find((f) => to.test(readFileSafe(join(dir, f))));
    if (other) return { ok: false, status: 409, error: `${other} already has an import block for ${rawAddress}.` };
    const had = existsSync(join(dir, own));
    const w = addValueImport(dir, rawAddress, deployment);
    if (w.added) noteWrites(project, [{ file: rel(root, w.file), how: had ? "edited" : "created", by: "an import block that reads a secret from a variable" }]);
    return { ok: true, file: rel(root, w.file), variable: w.variable };
  }

  /** What a folder's matched resources share: from its pairs reports and its newest plan read. */
  function signalsOf(project: string, root: string) {
    const dir = join(resolve(project), root);
    const ids: string[] = [];
    const tagSets: Record<string, string>[] = [];
    for (const d of unitsIn(dir)) {
      const doc = jsonOf(readPairsReport(dirOf(project), dir, root, d)) as { paired?: { id?: string; native_id?: string }[] } | undefined;
      for (const p of doc?.paired ?? []) if (p.native_id || p.id) ids.push((p.native_id || p.id)!);
      if (record(project, "tfshow", root, d)?.state === "succeeded") tagSets.push(...planTags(jsonOf(stdout(project, "tfshow", root, d))));
    }
    return folderSignals(ids, tagSets);
  }

  /** The ids and arns a unit's state holds, from its newest plan read. */
  function heldIds(project: string, root: string, deployment: string): string[] {
    return record(project, "tfshow", root, deployment)?.state === "succeeded" ? stateIds(jsonOf(stdout(project, "tfshow", root, deployment))) : [];
  }

  /** The live objects no code claims that a folder may write code for: the ones like its own by default, or a search. */
  function unclaimedFor(project: string, rawRoot: unknown, rawQ: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const dir = join(resolve(project), root);
    const every = new Map(rootsFor(project).map((r) => [r, signalsOf(project, r)] as const));
    const signals = every.get(root) ?? signalsOf(project, root);
    const { all, batch } = unclaimedObjects(project, (r, d) => heldIds(project, r, d), dirOf(project));
    const q = typeof rawQ === "string" ? rawQ.slice(0, 200) : "";
    // Without a search, an object is offered to the one folder it looks like, and to no folder when two claim it alike.
    const mine = all.filter((o) => !o.foreign && (batch.get(o.id) ?? root) === root && (q || batch.get(o.id) === root || ownerOf(o, every)?.root === root));
    const f = filterUnclaimed(mine, signals, q);
    const open = openBatch(dir);
    return { ok: true as const, root, stem: signals.stem, tags: signals.tags, q, cap: GENERATED_SHOWN_CAP, ...f, total: all.length, byScope: notInCodeByScope(all, listedBases(project, dirOf(project), dataDir(env()))), shown: f.shown.map((o) => ({ type: o.type, id: o.id, name: objectName(o), why: o.why, picked: open.some((b) => b.id === o.id) })), batch: open, several: unitsIn(dir).some(Boolean) };
  }

  /** The edit of a folder's generated imports file for the objects picked by id. */
  function generatedImportsEditFor(project: string, rawRoot: unknown, rawIds: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const dir = join(resolve(project), root);
    if (unitsIn(dir).some(Boolean)) return { ok: false as const, status: 409 as const, error: `${root} is deployed more than once. Code written here would go into each deployment's state.` };
    if (!Array.isArray(rawIds) || rawIds.length > 200 || !rawIds.every((x) => typeof x === "string" && x.length > 0 && x.length < 2048)) return { ok: false as const, status: 400 as const, error: "send the ids of the objects as a list" };
    const { all, batch } = unclaimedObjects(project, (r, d) => heldIds(project, r, d), dirOf(project));
    const picks: UnclaimedObject[] = [];
    for (const id of rawIds as string[]) {
      const o = all.find((x) => x.id === id);
      if (!o) return { ok: false as const, status: 409 as const, error: `${id} is not a live object that no code claims.` };
      if (o.foreign) return { ok: false as const, status: 409 as const, error: foreignWhy(o) };
      const other = batch.get(id);
      if (other && other !== root) return { ok: false as const, status: 409 as const, error: `${id} is in ${other}'s import blocks already.` };
      picks.push(o);
    }
    return { ok: true as const, edit: generatedImportsEdit(project, root, picks) };
  }

  /** The code terraform's generator wrote for a folder, as the edit that adds it in a file of its own. */
  function generatedCodeFor(project: string, rawRoot: unknown) {
    const root = rootOf(rawRoot, rootsFor(project));
    if (root === undefined) return { ok: false as const, status: 400 as const, error: `${JSON.stringify(rawRoot ?? null)} is not a folder behold found in this repository` };
    const dir = join(resolve(project), root);
    const rec = record(project, "generate", root);
    const g = rec?.generation;
    if (!rec || rec.state === "running" || !g) return { ok: true as const, none: "Run terraform's generator first." };
    const open = openBatch(dir);
    if (open.length !== g.batch.length || open.some((b) => !g.batch.some((x) => x.address === b.address && x.id === b.id))) return { ok: true as const, none: "The import blocks changed since terraform wrote this code. Run the generator again." };
    // Code written that its own plan rejects (OpenTofu writes name and name_prefix both) is still offered: the person fixes the lines the errors name.
    const fixable = g.failed.length > 0 && !g.missing.length && g.failed.every((a) => g.written.includes(a));
    if (!fixable && (g.failed.length || g.missing.length || g.errors.length)) return { ok: true as const, none: "Drop each resource terraform's error names. Then run the generator again." };
    const after = g.file ? readFileSafe(g.file) : "";
    if (!after) return { ok: true as const, none: "terraform wrote no code." };
    const name = freshCodeFile(dir);
    // The sha names the file and the code shown: a file made since gets another name, and the confirmation of the old one is refused.
    const file = root === "." ? name : `${root}/${name}`;
    const e: FileEdit = { root, file, sha: createHash("sha256").update(`${file}\n${after}`).digest("hex"), created: true, after, diff: lineDiff("", after) };
    return { ok: true as const, edit: e, addresses: g.written, ...(fixable ? { errors: g.errors, failed: g.failed } : {}) };
  }

  /** Keep the generated code: written once confirmed with the sha it was shown with, each resource recorded. */
  function writeGeneratedCode(project: string, rawRoot: unknown, fromSha: unknown) {
    const r = generatedCodeFor(project, rawRoot);
    if (!r.ok) return r;
    if ("none" in r) return { ok: false as const, status: 409 as const, error: r.none };
    if (typeof fromSha !== "string" || fromSha !== r.edit.sha) return { ok: false as const, status: 409 as const, error: "The code or its file changed since it was shown. Look at it again and confirm it again." };
    try {
      writeFileSync(join(resolve(project), r.edit.file), r.edit.after, { flag: "wx" });
    } catch (err) {
      return { ok: false as const, status: 409 as const, error: `${r.edit.file} could not be written: ${(err as Error).message}` };
    }
    noteWrites(project, [{ file: r.edit.file, how: "created", by: "terraform's generator" }]);
    const w = { ok: true as const, file: r.edit.file, created: true };
    if (w.ok) for (const address of r.addresses) setGuide(project, { codeEdit: { kind: "generated_code", file: w.file, address, at: new Date().toISOString() } });
    return w;
  }

  const facts = (project: string) => readColdStartFacts(project, { ...env(), ...(deps.cacheRoot ? { BEHOLD_CACHE_DIR: deps.cacheRoot() } : {}) });
  return { keepValue, facts, unclaimedFor, generatedImportsEditFor, generatedCodeFor, writeGeneratedCode, readValue, classifyPlan, valueSite, valueImport, noteWrite: (project: string, w: Written) => noteWrites(project, [w]), guide, setGuide, writeEdit, valuesEditFor, lifecycleEditFor, argumentEditFor, unignoreEditFor, setAsideEditFor, keepReadersFor, applyOutOfState, moduleEditFor, record, runs, stdout, activeKey, activeKeys, check, start, cancel, log, rootsState, writeEstateFile, addPairLine, backendEditFor, writeBackendEdit, backendFileFor, writeBackendFile, learnRegion, stateTargetFor, remoteEditFor, writeRemoteEdit, outputsEditFor, writeOutputsEdit, git, written, roots: rootsFor };
}

export type ColdStartRunner = ReturnType<typeof coldStartRunner>;

// ---------------------------------------------------------------------------
// The routes.
// ---------------------------------------------------------------------------

export const COLD_START_RUN_ROUTES = [
  { method: "GET", path: "/api/cold-start/runs", desc: "behold#1273: the cold-start wizard's run table (list, install, bucket, init, check, logpairs, pair, dryrun, relist: what each touches in the cloud and in the project), the tool that marks resources as found (path, the command to type, where from) and each run's latest record keyed run or run@root; nothing in the table approves or writes to the cloud" },
  { method: "GET", path: "/api/cold-start/roots", desc: "behold#1273: each Terraform root as it stands: its estate file (text and name) or null, the suggested name, its pairs file's line count, what its last live-check found and its last dry run's document" },
  { method: "GET", path: "/api/cold-start/check", desc: "behold#1273: what a run needs, checked now: ?run=&root=&account=&regions=&bucket=&bucketRegion=&estate=&log=; answers {ready, line, cwd, effect, cloud, projectFiles, again, checks: [{key, status, text, fix, field, run}]}; for a listing, the account the credentials are for against the typed one" },
  { method: "GET", path: "/api/cold-start/log", desc: "behold#1273: a run's record and its output from a byte offset: ?run=&root=&from=; answers {record, text, next}" },
  { method: "POST", path: "/api/cold-start/run", desc: "behold#1273: start one run: JSON body {run, root?, inputs}; the argv is built here from the table, the roots behold found and the checked values, never from the request, and runs without a shell, one at a time per project; 202 {record}, 422 {check} when a check fails, 400 for any other key" },
  { method: "POST", path: "/api/cold-start/cancel", desc: "behold#1273: stop the running run and everything it started: JSON body {run, root?}" },
  { method: "POST", path: "/api/cold-start/estate-file", desc: "behold#1273: write a root's estate.chdf.hcl from {root, inputs: {estate, bucket, bucketRegion}}; refused 409 when the file is there or another root has the name" },
  { method: "GET", path: "/api/cold-start/backend-edit", desc: "behold#1273: the edit that replaces a root's cloud block with a backend block for where the state will live: ?root=&stateWhere=s3|local&stateBucket=&statePrefix=&stateRegion=; answers {edit: {root, file, sha, diff}} or {none}" },
  { method: "POST", path: "/api/cold-start/backend-edit", desc: "behold#1273: write that edit once the person confirms it: {root, inputs, sha, replace?}; refused 409 when the file or the edit changed since it was shown. With replace (and ?replace=1 on the GET) the edit takes the place of the folder's own backend block, once the person said the state there is the lost one" },
  { method: "GET", path: "/api/cold-start/backend-file", desc: "the edit that gives a deployment's <deployment>.tfbackend behold's settings when the file is there with others: ?root=&deployment=&stateWhere=...; answers {edit: {root, file, sha, created, diff}} or {none}. terraform init writes the file only when it is not there" },
  { method: "POST", path: "/api/cold-start/backend-file", desc: "write that edit once confirmed: {root, inputs, sha}; refused 409 when the file or the edit changed since it was shown" },
  { method: "POST", path: "/api/cold-start/pair-line", desc: "behold#1273: add one pairs v1 line to a root's pairs.jsonl (or a deployment's <name>.pairs.jsonl) as a hand line: {root, line, deployment?}; refused 409 when the file has a line for that address" },
  { method: "GET", path: "/api/cold-start/old-service", desc: "behold#1273: where the working tree and its CI files still name the old service (cloud blocks, remote backends, reads of its workspaces), and per folder its output names and old workspace name to search other repositories for" },
  { method: "GET", path: "/api/cold-start/guide", desc: "behold#1273: what the guide keeps per project beside its runs: {ending, accepted, targets}: the ending the person chose, the plan changes ticked per unit, where each unit's state lives; the export reads it" },
  { method: "POST", path: "/api/cold-start/guide", desc: "behold#1273: keep part of the guide's state: {ending?} or {unit, accepted: {at, changes} | null} or {unit, target} or {shared: <the choices in the panel's stored form>} or {stop: <where the terminal command stopped, its --json document>}" },
  { method: "GET", path: "/api/cold-start/facts", desc: "behold#1273: what the guide's runs proved, as the export reads it (readColdStartFacts)" },
  { method: "GET", path: "/api/cold-start/value-site", desc: "where the code puts a generated value whose import id is its secret, and the value solved from the newest plan read's live argument: {sites, solved?}; keeps nothing" },
  { method: "GET", path: "/api/cold-start/keep-value", desc: "the edit that keeps a generated value no import brings back where the cloud holds it: its block commented out, its readers reading a sensitive variable with an empty default and ignoring changes to it: ?root=&address=; answers {sha, edits, variables, ignores} or {none}" },
  { method: "POST", path: "/api/cold-start/keep-value", desc: "write that edit once confirmed: {root, address, sha}; each file's old text goes to the record folder first" },
  { method: "POST", path: "/api/cold-start/value-import", desc: "write the import block that reads a secret generated value from a sensitive variable: {root, address, deployment}" },
  { method: "POST", path: "/api/cold-start/classify-plan", desc: "the engine's classification of a folder's saved plan (live-import -classify-plan), run after its reads are repointed: {root, inputs}; answers {plan}" },
  { method: "POST", path: "/api/cold-start/read-value", desc: "behold#1273: read one variable's value back from the matched resource that holds it: {root, variable, inputs}; answers {variable, address, value} to the browser and keeps nothing" },
  { method: "POST", path: "/api/cold-start/values-edit", desc: "behold#1273: the values a folder needs, as an edit of a .tfvars file in it: {root, file, values: {name: value}, secret?}; without sha answers {edit: {file, sha, created, diff}}, with the sha shown writes it; a secret goes only to a file git ignores, and its diff is masked" },
  { method: "GET", path: "/api/cold-start/set-aside", desc: "the edit that comments out a resource of a provider outside the listing, undoably: ?root=&address=; &back=1 for the edit that puts it back; &along= (repeated) for a leave-out with the blocks that read it, answered with their names and the ones that only order after it (orderOnly); &drop=<resource> with address=<reader> for the edit that takes that resource out of the reader's depends_on" },
  { method: "POST", path: "/api/cold-start/set-aside", desc: "write that edit once confirmed: {root, address, sha, back?, along?, drop?}" },
  { method: "GET", path: "/api/cold-start/keep-readers", desc: "a leave-out's readers that stay: ?root=&along= (repeated, every block that leaves); answers {subs: [{place, file, line, ref, expr, target}], stuck, leave, edits: [{file, sha, diff}]}, each reference to an argument a leaving block sets put back as that block's own expression" },
  { method: "POST", path: "/api/cold-start/keep-readers", desc: "write one file's edit of those once confirmed: {root, along, file, sha}; refused 409 when the file changed since it was shown" },
  { method: "GET", path: "/api/cold-start/lifecycle-edit", desc: "behold#1273: the edit that adds arguments to a resource's lifecycle ignore_changes: ?root=&address=&attrs=a,b; answers {edit} or {none}" },
  { method: "POST", path: "/api/cold-start/lifecycle-edit", desc: "behold#1273: write that edit once confirmed: {root, address, attrs, sha}" },
  { method: "GET", path: "/api/cold-start/argument-edit", desc: "the edit that sets one argument of a resource, given as a literal in its block, to the value an import read: ?root=&address=&attr=&value=<JSON text, number or bool>; answers {edit} or {none}" },
  { method: "POST", path: "/api/cold-start/argument-edit", desc: "write that edit once confirmed: {root, address, attr, value, sha}; refused 409 when the file or the edit changed since it was shown" },
  { method: "GET", path: "/api/cold-start/module-edit", desc: "behold#1273: the edit that points a module call whose source is outside the repository at its copy in it: ?root=&name=; answers {edit, copy, others} or {none}" },
  { method: "POST", path: "/api/cold-start/module-edit", desc: "behold#1273: write that edit once confirmed: {root, name, sha}" },
  { method: "GET", path: "/api/cold-start/git", desc: "behold#1273: the repository's git state before the guide writes in it: {repo, branch, changes: [{status, file}], why?}; reads only" },
  { method: "GET", path: "/api/cold-start/state-target", desc: "behold#1273: where a folder's (or deployment's) state will live, checked now: ?root=&deployment=&stateWhere=&stateBucket=&statePrefix=&stateRegion=&stateLayout=; answers {target: {where, key, empty, lockfile, terraformVersion, required, checks}}; reads only" },
  { method: "GET", path: "/api/cold-start/remote-edit", desc: "behold#1273: the edit that points one data.terraform_remote_state read at the state its upstream folder now keeps: ?root=&name=&upstream=&<state values>; answers {edit: {root, file, sha, diff, read, upstream}} or {none}" },
  { method: "POST", path: "/api/cold-start/remote-edit", desc: "behold#1273: write that edit once the person confirms it: {root, name, upstream, inputs, sha}; only that data source's backend and config change; refused 409 when the file changed since it was shown" },
  { method: "GET", path: "/api/cold-start/outputs-edit", desc: "Move to a new backend: the edit that turns one data.terraform_remote_state read into data.terraform_estate_outputs over its upstream's estate and rewrites its references: ?root=&name=&upstream=; answers {edit: {root, files, sha, diff, read, estate, names, upstream}} or {none}" },
  { method: "POST", path: "/api/cold-start/outputs-edit", desc: "Move to a new backend: write that edit once the person confirms it: {root, name, upstream, sha}; refused 409 when a file changed since it was shown" },
  { method: "GET", path: "/api/cold-start/unclaimed", desc: "live objects no folder's code claims, for terraform's generator: ?root=&q=; by default the ones that share a name stem or tags with the folder's matched resources, else those whose type, id or name holds q; answers {stem, tags, shown: [{type, id, name, why, picked}], related, found, total, batch}" },
  { method: "POST", path: "/api/cold-start/generate-imports", desc: "the folder's generated-imports.tf for the objects picked: {root, ids}; without sha answers {edit}, with the sha shown writes it" },
  { method: "GET", path: "/api/cold-start/generated-code", desc: "the code terraform's generator wrote for a folder's import blocks, as the edit that adds it in a new file: ?root=; answers {edit, addresses} or {none}" },
  { method: "POST", path: "/api/cold-start/generated-code", desc: "keep that code once the person accepts it: {root, sha}; never over a file that is there" },
] as const;

async function jsonBody(c: Context, keys: ReadonlySet<string>): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; res: Response }> {
  if (!(c.req.header("content-type") ?? "").includes("application/json")) {
    return { ok: false, res: c.json({ error: "send application/json", code: "cold-start-body" }, 415) };
  }
  const text = await c.req.text().catch(() => "");
  if (text.length > 8192) return { ok: false, res: c.json({ error: "a cold-start body is capped at 8192 bytes", code: "cold-start-body" }, 413) };
  let body: unknown;
  try {
    body = JSON.parse(text || "null");
  } catch {
    return { ok: false, res: c.json({ error: "body must be JSON", code: "cold-start-body" }, 400) };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, res: c.json({ error: "body must be a JSON object", code: "cold-start-body" }, 400) };
  const extra = Object.keys(body).filter((k) => !keys.has(k));
  if (extra.length) return { ok: false, res: c.json({ error: `${extra.join(", ")} is not accepted: behold builds every command itself from the run id, the folder and the typed values`, code: "cold-start-body" }, 400) };
  return { ok: true, body: body as Record<string, unknown> };
}

const RUN_KEYS = new Set(["run", "root", "inputs"]);
const KEEP_KEYS = new Set(["root", "along", "file", "sha"]);
const FILE_KEYS = new Set(["root", "inputs"]);
const LINE_KEYS = new Set(["root", "line", "deployment", "replace"]);
const REMOTE_KEYS = new Set(["root", "name", "upstream", "inputs", "sha"]);
const EDIT_KEYS = new Set(["root", "inputs", "sha", "replace"]);
const VALUES_KEYS = new Set(["root", "file", "values", "secret", "sha"]);
const LIFECYCLE_KEYS = new Set(["root", "address", "attrs", "sha", "remove", "secret"]);
const ARGUMENT_KEYS = new Set(["root", "address", "attr", "value", "sha"]);
const SET_ASIDE_KEYS = new Set(["root", "address", "sha", "back", "along", "drop"]);
const MODULE_KEYS = new Set(["root", "name", "sha"]);

/** Mount the routes. */
/** What a serve answers to a Cold Start write. */
export const TERMINAL_DRIVES = "Cold Start is driven from the terminal: behold cold-start .";

export function mountColdStartRuns(app: Hono, runner: ColdStartRunner, deps: Pick<RunnerDeps, "projectDir" | "public" | "preview" | "env" | "who">): void {
  // Terminal drives, behold shows: a serve's Cold Start takes no write. The command calls its own app in its process, which takes them.
  if (deps.who === "behold") {
    app.use("/api/cold-start/*", async (c, next) => {
      if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.json({ error: TERMINAL_DRIVES, code: "cold-start-terminal", remedy: "Run behold cold-start in a terminal in the repository." }, 405);
      await next();
    });
  }
  const refused = (c: Context) => {
    if (deps.public) return c.json({ error: "a public view runs nothing", code: "public", remedy: "Serve without --public to use the cold-start guide." }, 403);
    if (deps.preview?.()) return c.json({ error: "this preview runs nothing", code: "preview", remedy: "Serve the repository yourself to use the cold-start guide." }, 403);
    return undefined;
  };
  const badRun = (c: Context, v: unknown) => c.json({ error: `${JSON.stringify(v ?? null)} is not a step behold runs`, code: "cold-start-run", remedy: `One of ${RUN_IDS.join(", ")}.` }, 400);
  const env = () => deps.env ?? process.env;
  const FIELDS = ["account", "regions", "bucket", "bucketRegion", "estate", "log", "stateWhere", "stateBucket", "statePrefix", "stateRegion", "deployment", "varFile", "vars", "stateLayout", "family", "kubeconfig", "context", "scopeId", "records"] as const;
  /** A listing's family, for its own record: "" for AWS. */
  const familyQ = (c: Context): string => {
    const f = c.req.query("family") ?? "";
    return isFamily(f) && f !== "aws" ? f : "";
  };
  const depQ = (c: Context) => {
    const d = c.req.query("deployment") ?? "";
    return DEPLOYMENT.test(d) ? d : "";
  };
  const q = (c: Context) => Object.fromEntries(FIELDS.map((f) => [f, c.req.query(f) ?? ""]));
  const rootQ = (c: Context) => c.req.query("root");

  app.get("/api/cold-start/runs", (c) => {
    const no = refused(c);
    if (no) return no;
    const project = deps.projectDir();
    const table = RUN_IDS.map((id) => {
      const e = COLD_START_RUN_TABLE[id];
      return { run: id, step: e.step, ...(e.ending ? { ending: e.ending } : {}), perRoot: e.perRoot, needs: e.needs, effect: e.effect, cloud: e.cloud, projectFiles: e.projectFiles, again: e.again, slowMs: e.slowMs, timeoutMs: e.timeoutMs };
    });
    const engine = findEngine(env());
    return c.json(
      { table, engine: engine ?? null, engineInstallDir: engineInstallDir(env()), engineVersion: ENGINE_VERSION, store: dataDir(env()), runs: runner.runs(project), active: runner.activeKey(project) ?? null, actives: runner.activeKeys(project) },
      200,
      { "cache-control": "no-store" },
    );
  });

  app.get("/api/cold-start/roots", (c) => {
    const no = refused(c);
    if (no) return no;
    const units = (c.req.query("units") ?? "").split(",").filter(Boolean);
    // asOf=files: a read that runs nothing (--status) takes each plan as of its files when this process holds none of its answers.
    return c.json({ roots: runner.rootsState(deps.projectDir(), units, c.req.query("asOf") === "files"), written: runner.written(deps.projectDir()).map((w) => (w.how === "created" && !existsSync(join(resolve(deps.projectDir()), w.file)) ? { ...w, missing: true } : w)) }, 200, { "cache-control": "no-store" });
  });

  app.get("/api/cold-start/check", async (c) => {
    const no = refused(c);
    if (no) return no;
    const id = c.req.query("run");
    if (!isRunId(id)) return badRun(c, id);
    return c.json(await runner.check(deps.projectDir(), id, rootQ(c), q(c)), 200, { "cache-control": "no-store" });
  });

  app.get("/api/cold-start/log", (c) => {
    const no = refused(c);
    if (no) return no;
    const id = c.req.query("run");
    if (!isRunId(id)) return badRun(c, id);
    const project = deps.projectDir();
    const root = COLD_START_RUN_TABLE[id].perRoot ? rootOf(rootQ(c), runner.roots(project)) : undefined;
    if (COLD_START_RUN_TABLE[id].perRoot && root === undefined) return c.json({ error: "name a folder behold found", code: "cold-start-root" }, 400);
    const dep = root !== undefined ? depQ(c) : "";
    const fam = root === undefined && (id === "list" || id === "relist") ? familyQ(c) : "";
    const { text, next } = runner.log(project, id, root, Number(c.req.query("from") ?? 0), dep, fam);
    return c.json({ record: runner.record(project, id, root, dep, fam) ?? null, text, next }, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/run", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, RUN_KEYS);
    if (!b.ok) return b.res;
    if (!isRunId(b.body.run)) return badRun(c, b.body.run);
    const res = await runner.start(deps.projectDir(), b.body.run, b.body.root, b.body.inputs);
    return res.ok ? c.json({ record: res.record }, 202) : c.json({ error: "a check before the run failed", code: "cold-start-check", check: res.check }, 422);
  });

  app.post("/api/cold-start/cancel", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["run", "root", "deployment"]));
    if (!b.ok) return b.res;
    // Another family's listing goes by its key, as the runs list it: list:<family>.
    const [runName, famName = ""] = typeof b.body.run === "string" ? b.body.run.split(":") : [b.body.run];
    if (!isRunId(runName)) return badRun(c, b.body.run);
    const fam = (runName === "list" || runName === "relist") && isFamily(famName) && famName !== "aws" ? famName : "";
    const root = typeof b.body.root === "string" ? b.body.root : undefined;
    const dep = typeof b.body.deployment === "string" ? b.body.deployment : "";
    const r = runner.cancel(deps.projectDir(), runName, root, dep, fam);
    return r ? c.json({ record: r }) : c.json({ error: `${runKey(runName, root, dep, fam)} is not running`, code: "not-running" }, 409);
  });

  app.post("/api/cold-start/estate-file", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, FILE_KEYS);
    if (!b.ok) return b.res;
    const r = runner.writeEstateFile(deps.projectDir(), b.body.root, b.body.inputs);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-estate-file", ...(r.field ? { field: r.field } : {}) }, r.status);
  });

  app.get("/api/cold-start/backend-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    await runner.learnRegion(q(c));
    const r = runner.backendEditFor(deps.projectDir(), rootQ(c), q(c), c.req.query("replace") === "1");
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-backend-edit", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.post("/api/cold-start/backend-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, EDIT_KEYS);
    if (!b.ok) return b.res;
    await runner.learnRegion(b.body.inputs);
    const r = await runner.writeBackendEdit(deps.projectDir(), b.body.root, b.body.inputs, b.body.sha, b.body.replace === true);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-backend-edit", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.get("/api/cold-start/backend-file", async (c) => {
    const no = refused(c);
    if (no) return no;
    await runner.learnRegion(q(c));
    const r = runner.backendFileFor(deps.projectDir(), rootQ(c), q(c));
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-backend-file", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.post("/api/cold-start/backend-file", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, EDIT_KEYS);
    if (!b.ok) return b.res;
    await runner.learnRegion(b.body.inputs);
    const r = runner.writeBackendFile(deps.projectDir(), b.body.root, b.body.inputs, b.body.sha);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-backend-file", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.post("/api/cold-start/pair-line", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, LINE_KEYS);
    if (!b.ok) return b.res;
    const r = runner.addPairLine(deps.projectDir(), b.body.root, b.body.line, b.body.deployment, b.body.replace === true);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-pair-line" }, r.status);
  });

  app.get("/api/cold-start/guide", (c) => {
    const no = refused(c);
    if (no) return no;
    const g = runner.guide(deps.projectDir());
    // A wizard's stop names its process: whether a terminal still has this recovery open.
    let pid: unknown;
    try {
      pid = g.stop ? (JSON.parse(g.stop.doc) as { pid?: unknown }).pid : undefined;
    } catch {
      pid = undefined;
    }
    const out = g.stop && typeof pid === "number" && Number.isInteger(pid) && pid > 0 ? { ...g, stop: { ...g.stop, live: pidAlive(pid) } } : g;
    return c.json(out, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/guide", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["ending", "unit", "accepted", "target", "oldService", "outOfState", "leftWhy", "shared", "stop"]));
    if (!b.ok) return b.res;
    const r = runner.setGuide(deps.projectDir(), b.body);
    // Keeping a value out of the state takes its import block out of the imports file now; the next imports run writes it back otherwise.
    if (r.ok && b.body.outOfState && typeof b.body.unit === "string") runner.applyOutOfState(deps.projectDir(), b.body.unit);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-guide" }, 400);
  });

  // Where the old service still holds this repository, and what to search other repositories for.
  app.get("/api/cold-start/old-service", (c) => {
    const no = refused(c);
    if (no) return no;
    return c.json(oldServiceFacts(deps.projectDir()), 200, { "cache-control": "no-store" });
  });

  // What the runs proved, for the Done step's summary: the same facts the export reads.
  app.get("/api/cold-start/facts", async (c) => {
    const no = refused(c);
    if (no) return no;
    const facts = await runner.facts(deps.projectDir());
    return c.json(facts, 200, { "cache-control": "no-store" });
  });

  // One value read back from the resource that holds it. Answered to the browser only; never kept.
  app.get("/api/cold-start/value-site", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.valueSite(deps.projectDir(), rootQ(c), c.req.query("address"), c.req.query("deployment") ?? "");
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-value-site" }, r.status);
  });

  app.get("/api/cold-start/keep-value", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.keepValue(deps.projectDir(), rootQ(c), c.req.query("address"));
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-keep-value" }, r.status);
  });

  app.post("/api/cold-start/keep-value", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["root", "address", "sha"]));
    if (!b.ok) return b.res;
    if (typeof b.body.sha !== "string") return c.json({ error: "send the sha of the edit you were shown", code: "cold-start-keep-value" }, 400);
    const r = runner.keepValue(deps.projectDir(), b.body.root, b.body.address, b.body.sha);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-keep-value" }, r.status);
    return "none" in r ? c.json({ error: r.none, code: "cold-start-keep-value" }, 409) : c.json(r);
  });

  app.post("/api/cold-start/value-import", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["root", "address", "deployment"]));
    if (!b.ok) return b.res;
    const r = runner.valueImport(deps.projectDir(), b.body.root, b.body.address, typeof b.body.deployment === "string" ? b.body.deployment : "");
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-value-import" }, r.status);
  });

  app.post("/api/cold-start/classify-plan", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["root", "inputs"]));
    if (!b.ok) return b.res;
    const r = await runner.classifyPlan(deps.projectDir(), b.body.root, b.body.inputs ?? {});
    return r.ok ? c.json({ plan: r.plan }, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-classify-plan" }, r.status);
  });

  app.post("/api/cold-start/read-value", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["root", "variable", "inputs"]));
    if (!b.ok) return b.res;
    const r = await runner.readValue(deps.projectDir(), b.body.root, b.body.inputs ?? {}, b.body.variable);
    return r.ok ? c.json({ variable: r.variable, address: r.address, value: r.value }, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-read-value", ...(r.address ? { address: r.address } : {}), ...(r.attribute ? { attribute: r.attribute } : {}), ...(r.reason ? { reason: r.reason } : {}), ...(r.noValue ? { noValue: true } : {}) }, r.status);
  });

  // The values a folder needs: shown (no sha) and written (with the sha of what was shown).
  app.post("/api/cold-start/values-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, VALUES_KEYS);
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const r = runner.valuesEditFor(project, b.body.root, b.body.file, b.body.values, b.body.secret);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-values-edit" }, r.status);
    if (b.body.sha === undefined) return c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, created: r.edit.created, diff: r.edit.diff } }, 200, { "cache-control": "no-store" });
    const w = runner.writeEdit(project, r.edit, b.body.sha, "the values you typed", { kind: "variable_file" });
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-values-edit" }, w.status);
  });

  // A resource of a provider outside the listing: set aside (commented out, undoable) or put back.
  app.get("/api/cold-start/set-aside", (c) => {
    const no = refused(c);
    if (no) return no;
    // `along` (repeated): a leave-out, with the resources that leave with this one. Its answer names the blocks that read it.
    const along = c.req.queries("along");
    const r = runner.setAsideEditFor(deps.projectDir(), rootQ(c), c.req.query("address"), c.req.query("back") === "1", along ? along.filter(Boolean) : undefined, c.req.query("drop"));
    const more = (x: object) => ({ ...("readers" in x ? { readers: x.readers } : {}), ...("orderOnly" in x ? { orderOnly: x.orderOnly } : {}), ...("wide" in x ? { wide: x.wide, expr: (x as { expr?: string }).expr } : {}), ...("waits" in x ? { waits: x.waits } : {}), ...("keeps" in x ? { keeps: x.keeps } : {}) });
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-set-aside", ...more(r) }, r.status);
    return "none" in r ? c.json({ none: r.none, ...more(r) }, 200, { "cache-control": "no-store" }) : c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, diff: r.edit.diff }, ...more(r) }, 200, { "cache-control": "no-store" });
  });

  app.get("/api/cold-start/keep-readers", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.keepReadersFor(deps.projectDir(), rootQ(c), (c.req.queries("along") ?? []).filter(Boolean));
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-keep-readers" }, r.status);
    const p = r.plan;
    return c.json({ subs: p.subs, stuck: p.stuck, leave: p.leave, edits: p.edits.map((e) => ({ root: e.root, file: e.file, sha: e.sha, diff: e.diff })) }, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/keep-readers", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, KEEP_KEYS);
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const r = runner.keepReadersFor(project, b.body.root, b.body.along);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-keep-readers" }, r.status);
    const e = r.plan.edits.find((x) => x.file === b.body.file);
    if (!e) return c.json({ error: `${String(b.body.file)} holds no reference to put back now. Look at the leave-out again.`, code: "cold-start-keep-readers" }, 409);
    const w = runner.writeEdit(project, e, b.body.sha, `keeping the readers of ${(b.body.along as string[]).join(", ")}`);
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-keep-readers" }, w.status);
  });

  app.post("/api/cold-start/set-aside", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, SET_ASIDE_KEYS);
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const back = b.body.back === true;
    const r = runner.setAsideEditFor(project, b.body.root, b.body.address, back, back || b.body.drop !== undefined ? undefined : b.body.along, b.body.drop);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-set-aside" }, r.status);
    if ("none" in r) return c.json({ error: r.none, code: "cold-start-set-aside" }, 409);
    // A leave-out writes a block only once every block that reads it leaves with it, and every reader that stays reads its own copy of the value.
    if (!back && b.body.drop === undefined && "keeps" in r && r.keeps && r.keeps.length) return c.json({ error: `${r.keeps.map((x) => `${x.file}:${x.line}`).join(", ")} still read${r.keeps.length === 1 ? "s" : ""} ${String(b.body.address)}. Write the edit that keeps ${r.keeps.length === 1 ? "that reader" : "those readers"} first.`, code: "cold-start-set-aside" }, 409);
    if ("waits" in r && r.waits && r.waits.length) return c.json({ error: `${r.waits.join(", ")} read${r.waits.length === 1 ? "s" : ""} ${String(b.body.address)}. Leave ${r.waits.length === 1 ? "it" : "them"} out with it.`, code: "cold-start-set-aside" }, 409);
    const w = runner.writeEdit(project, r.edit, b.body.sha, b.body.drop !== undefined ? `taking ${String(b.body.drop)} out of ${String(b.body.address)}'s depends_on` : back ? `putting ${String(b.body.address)} back` : `setting ${String(b.body.address)} aside`, { kind: "set_aside", address: String(b.body.address), ...(back ? { removed: true } : {}) });
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-set-aside" }, w.status);
  });

  app.get("/api/cold-start/lifecycle-edit", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = (c.req.query("remove") === "1" ? runner.unignoreEditFor : runner.lifecycleEditFor)(deps.projectDir(), rootQ(c), c.req.query("address"), c.req.query("attrs") ?? "");
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-lifecycle-edit" }, r.status);
    return "none" in r ? c.json({ none: r.none }, 200, { "cache-control": "no-store" }) : c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, diff: r.edit.diff } }, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/lifecycle-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, LIFECYCLE_KEYS);
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const removing = b.body.remove === true;
    const r = (removing ? runner.unignoreEditFor : runner.lifecycleEditFor)(project, b.body.root, b.body.address, b.body.attrs);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-lifecycle-edit" }, r.status);
    if ("none" in r) return c.json({ error: r.none, code: "cold-start-lifecycle-edit" }, 409);
    if (removing) {
      const w = runner.writeEdit(project, r.edit, b.body.sha, `taking ${String(b.body.address)}'s ignore out`, { kind: "ignore_changes", address: String(b.body.address), attributes: (Array.isArray(b.body.attrs) ? b.body.attrs : String(b.body.attrs ?? "").split(",")).map(String).filter(Boolean), removed: true });
      return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-lifecycle-edit" }, w.status);
    }
    const w = runner.writeEdit(project, r.edit, b.body.sha, `leaving changes to ${String(b.body.address)} out`, { kind: "ignore_changes", address: String(b.body.address), attributes: (Array.isArray(b.body.attrs) ? b.body.attrs : String(b.body.attrs ?? "").split(",")).map(String).filter(Boolean), ...(b.body.secret === true ? { secret: true } : {}) });
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-lifecycle-edit" }, w.status);
  });

  app.get("/api/cold-start/argument-edit", (c) => {
    const no = refused(c);
    if (no) return no;
    let value: unknown;
    try {
      value = JSON.parse(c.req.query("value") ?? "");
    } catch {
      return c.json({ error: "send the value as JSON", code: "cold-start-argument-edit" }, 400);
    }
    const r = runner.argumentEditFor(deps.projectDir(), rootQ(c), c.req.query("address"), c.req.query("attr"), value);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-argument-edit" }, r.status);
    return "none" in r ? c.json({ none: r.none }, 200, { "cache-control": "no-store" }) : c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, diff: r.edit.diff } }, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/argument-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, ARGUMENT_KEYS);
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const r = runner.argumentEditFor(project, b.body.root, b.body.address, b.body.attr, b.body.value);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-argument-edit" }, r.status);
    if ("none" in r) return c.json({ error: r.none, code: "cold-start-argument-edit" }, 409);
    const w = runner.writeEdit(project, r.edit, b.body.sha, `setting ${String(b.body.address)}'s ${String(b.body.attr)} to the value the import read`, { kind: "other", address: String(b.body.address), attributes: [String(b.body.attr)] });
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-argument-edit" }, w.status);
  });

  app.get("/api/cold-start/module-edit", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.moduleEditFor(deps.projectDir(), rootQ(c), c.req.query("name"));
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-module-edit" }, r.status);
    return "none" in r ? c.json({ none: r.none }, 200, { "cache-control": "no-store" }) : c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, diff: r.edit.diff }, copy: r.copy, others: r.others }, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/module-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, MODULE_KEYS);
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const r = runner.moduleEditFor(project, b.body.root, b.body.name);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-module-edit" }, r.status);
    if ("none" in r) return c.json({ error: r.none, code: "cold-start-module-edit" }, 409);
    const w = runner.writeEdit(project, r.edit, b.body.sha, `the source of module ${String(b.body.name)}`, { kind: "module_source", address: `module.${String(b.body.name)}` });
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-module-edit" }, w.status);
  });

  app.get("/api/cold-start/unclaimed", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.unclaimedFor(deps.projectDir(), rootQ(c), c.req.query("q") ?? "");
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-unclaimed" }, r.status);
  });

  app.post("/api/cold-start/generate-imports", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["root", "ids", "sha"]));
    if (!b.ok) return b.res;
    const project = deps.projectDir();
    const r = runner.generatedImportsEditFor(project, b.body.root, b.body.ids);
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-generate-imports" }, r.status);
    if (b.body.sha === undefined) return c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, created: r.edit.created, diff: r.edit.diff, blocks: r.edit.blocks } }, 200, { "cache-control": "no-store" });
    const w = runner.writeEdit(project, r.edit, b.body.sha, "the import blocks for terraform's generator");
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-generate-imports" }, w.status);
  });

  app.get("/api/cold-start/generated-code", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.generatedCodeFor(deps.projectDir(), rootQ(c));
    if (!r.ok) return c.json({ error: r.error, code: "cold-start-generated-code" }, r.status);
    return "none" in r ? c.json({ none: r.none }, 200, { "cache-control": "no-store" }) : c.json({ edit: { root: r.edit.root, file: r.edit.file, sha: r.edit.sha, diff: r.edit.diff }, addresses: r.addresses, ...("failed" in r ? { errors: r.errors, failed: r.failed } : {}) }, 200, { "cache-control": "no-store" });
  });

  app.post("/api/cold-start/generated-code", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, new Set(["root", "sha"]));
    if (!b.ok) return b.res;
    const w = runner.writeGeneratedCode(deps.projectDir(), b.body.root, b.body.sha);
    return w.ok ? c.json(w) : c.json({ error: w.error, code: "cold-start-generated-code" }, w.status);
  });

  app.get("/api/cold-start/git", (c) => {
    const no = refused(c);
    if (no) return no;
    return c.json(runner.git(deps.projectDir()), 200, { "cache-control": "no-store" });
  });

  app.get("/api/cold-start/state-target", async (c) => {
    const no = refused(c);
    if (no) return no;
    const r = await runner.stateTargetFor(deps.projectDir(), rootQ(c), q(c));
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-state-target", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.get("/api/cold-start/remote-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    await runner.learnRegion(q(c));
    const r = runner.remoteEditFor(deps.projectDir(), rootQ(c), c.req.query("name"), c.req.query("upstream"), q(c));
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-remote-edit", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.post("/api/cold-start/remote-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, REMOTE_KEYS);
    if (!b.ok) return b.res;
    await runner.learnRegion(b.body.inputs);
    const r = runner.writeRemoteEdit(deps.projectDir(), b.body.root, b.body.name, b.body.upstream, b.body.inputs, b.body.sha);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-remote-edit", ...("field" in r && r.field ? { field: r.field } : {}) }, r.status);
  });

  app.get("/api/cold-start/outputs-edit", (c) => {
    const no = refused(c);
    if (no) return no;
    const r = runner.outputsEditFor(deps.projectDir(), rootQ(c), c.req.query("name"), c.req.query("upstream"));
    return r.ok ? c.json(r, 200, { "cache-control": "no-store" }) : c.json({ error: r.error, code: "cold-start-outputs-edit" }, r.status);
  });

  app.post("/api/cold-start/outputs-edit", async (c) => {
    const no = refused(c);
    if (no) return no;
    const b = await jsonBody(c, REMOTE_KEYS);
    if (!b.ok) return b.res;
    const r = runner.writeOutputsEdit(deps.projectDir(), b.body.root, b.body.name, b.body.upstream, b.body.sha);
    return r.ok ? c.json(r) : c.json({ error: r.error, code: "cold-start-outputs-edit" }, r.status);
  });
}

// ---------------------------------------------------------------------------
// What the guide's runs proved, for the closing report. Read-only: behold's
// cache for the project, the guide's kept state and the folders' own files.
// Nothing here is guessed: a field that cannot be filled truthfully stays out.
// ---------------------------------------------------------------------------

export interface ColdStartRunFacts {
  ending?: "state" | "stateless";
  account?: string;
  regions?: string[];
  firstListing?: { at: string; resources: number };
  secondListing?: { at: string; resources: number };
  /** Per listed scope, the live resources of the code's kinds that no code claims: the one number the terminal and the report say. */
  notInCode?: NotInCode[];
  /** Read in behold's image: the report's lines go after the image name. */
  image?: boolean;
  /** With several scopes listed: each scope's first and second listing, named. */
  scopeListings?: { where: string; first?: { at: string; resources: number }; second?: { at: string; resources: number } }[];
  /** The words the report says the estate's clouds with (reportNouns). */
  nouns?: { scope: string; place: string };
  units: Array<{
    root: string;
    deployment?: string;
    declared: number;
    matched: number;
    handMatched: number;
    /** A generated value: imported, made new, left out of the plan, or kept out of state by the person ("out", with the resource that holds it). */
    generated: Array<{ address: string; course: "import" | "new" | "left-out" | "out" | "record"; foundIn?: string }>;
    /** A deployment the guide names that has no pairs file yet: nothing of it is matched. */
    unmatched?: boolean;
    /** everyRun: the addresses of a plan whose only changes are updates the engine says the provider plans on every run (G.everyRunOnly). */
    plan?: { at: string; imports: number; add: number; change: number; destroy: number; noChanges: boolean; afterImport: boolean; everyRun?: string[] };
    acceptedChanges: Array<{ address: string; attributes: string[]; kind: "unread" | "real" | "overwrite" | "quiet" | "computed"; why?: string; values?: PlanValues; unknown?: boolean; decided?: string[] }>;
    /** The engine's ownership rung of each resource, when it gave one. */
    ownership?: OwnershipRow[];
    stateTarget?: string;
    left: Array<{ address: string; why: string }>;
    /** How each match was made, counted. */
    how?: Record<MatchHow, number>;
    /** Each matched resource and how it was matched. */
    resources?: Array<{ address: string; how: MatchHow }>;
    /** The terraform and provider versions the import ran with, and whether the folder's lock file is in git. */
    versions?: { terraform?: string; providers?: Array<{ source: string; version: string }>; lockFileCommitted?: boolean };
    /** The new state: where, and what can be read of it without reading a value inside it. */
    state?: { backend: string; lineage?: string; serial?: number; sha256?: string; resources?: number; versioning?: string; encryption?: string; locking?: string; addresses?: string[] };
    /** The exact lines that init and plan this unit, its backend config and variables file included. */
    commands?: { init: string; plan: string };
    /** A plan recorded before the import, when one exists. */
    planBefore?: { add: number };
    /** The sha256 of the newest plan's `show -json` document. */
    planSha256?: string;
    /** Addresses an old CI log shows started and not finished before an error. */
    unfinished?: string[];
    /** When the person's apply last wrote this unit's state: the local state file's time, read once a plan after it said no changes. */
    appliedAt?: string;
    /** Who ran the folder's apply: behold at the person's keypress in the wizard, or the person. */
    appliedBy?: "behold" | "you";
    /** Resources of providers the listing does not cover, and what became of each. */
    outside?: Array<{ address: string; provider: string; course: "hand" | "set-aside" | "open"; file?: string }>;
    /** Why each resource was left out, as the question that left it out said it, by address. */
    leftWhy?: Record<string, string[]>;
    /** The id the folder's local state holds for each resource in it, by address. */
    stateIds?: Record<string, string>;
    /** The code edits in this unit's folder. */
    codeEdits?: Array<{ kind: Exclude<CodeEdit["kind"], "set_aside">; file: string; address?: string; attributes?: string[]; removed?: boolean; secret?: boolean; commit?: string }>;
    /** The arguments kept live that the state holds no value for, as "<address>.<argument>" (keptLiveNotHeld). */
    keptLive?: string[];
    /**
     * Moving to a new backend: what the engine reads of the unit now. Its
     * release dry run counts the tagged resources and the records; its plan
     * says whether the code and the account agree; its outputs read names
     * what it has published. Read-only, all of it.
     */
    engine?: { estate?: string; bucket?: string; tagged: number; addresses?: string[]; stamped?: number; records: number; outputs?: number; unread: Array<{ address: string; why: string; stamped?: boolean }>; plan?: { at: string; noChanges: boolean; add: number; change: number; destroy: number; outputsOnly: boolean }; published: string[] };
  }>;
  /** Every edit of the code the guide made or wrote from a button, with the commit that holds it once committed. */
  codeEdits?: Array<{ kind: Exclude<CodeEdit["kind"], "set_aside">; file: string; address?: string; attributes?: string[]; removed?: boolean; secret?: boolean; commit?: string }>;
  coverage?: { regions: string[]; accounts: string[]; typesNotListed: string[] };
  /** Listed objects of the code's types that look like this estate's and that no address claims. Capped at {@link UNMANAGED_CAP}; `unmanagedMore` counts the rest. */
  unmanaged?: Array<{ type: string; id: string; why: string }>;
  unmanagedMore?: number;
  oldService?: { cutOff: boolean; at?: string; checks: Array<{ text: string; done: boolean }>; host?: string; remaining?: string[]; outputs?: string[] };
  generatedReaders?: Array<{ address: string; readers: Array<{ address: string; effect: "replace" | "update" | "none" }> }>;
  /** Advice, each item resting on something the guide read: a file and line, or a read-only cloud read. Never a secret value. Code findings are chant's audit's, under its rule ids. */
  advice?: Advice[];
  /** chant's audit of the repository, when the guide ran it: counts in the repository's own files, and the report file once saved. */
  audit?: { at: string; findings: number; mergeWorthy: number; bySeverity: Record<string, number>; shown: number; more: number; report?: string };
  listingOrder?: { firstBeforeFirstWrite: boolean; secondAfterLastWrite: boolean };
  /** Each resource whose code terraform's generator wrote and the person kept: its folder, file, and whether a plan after the apply said no changes. */
  generatedCode?: Array<{ root: string; address: string; file: string; inState: boolean }>;
}

/** How a match was made: a tag, other attributes, a matched parent, an old log, the code's own id, by hand, or a generated value. */
export type MatchHow = "tag" | "attributes" | "parent" | "log" | "config" | "hand" | "generated";
export const MATCH_HOWS: readonly MatchHow[] = ["tag", "attributes", "parent", "log", "config", "hand", "generated"];
export const UNMANAGED_CAP = 25;

/** How one match was made, from its pairs line's `from` and the pairing report's `on`. */
export function matchHow(from: string | undefined, on: string | undefined, generated: boolean): MatchHow {
  if (from === "hand") return "hand";
  if (generated) return "generated";
  if (from && /^(log|pairs-from|ci)/.test(from)) return "log";
  const o = on ?? "";
  // A generated value whose import id was read out of the name of the object it builds.
  if (/^import id read from /.test(o)) return "generated";
  if (/paired parent/.test(o)) return "parent";
  if (/^import id|^ARN composed/.test(o) || from === "config") return "config";
  if (/^tags /.test(o)) return "tag";
  return "attributes";
}

/** One edit of the code the guide made, or a button of the guide wrote. */
export interface CodeEdit {
  kind: "ignore_changes" | "remote_state" | "estate_outputs" | "estate_file" | "backend" | "module_source" | "variable_file" | "set_aside" | "generated_code" | "other";
  file: string;
  address?: string;
  attributes?: string[];
  /** The edit took these attributes back out (a "Remove it" of an ignore). */
  removed?: boolean;
  /** An ignore of a secret argument that keeps its live value: a value no read returns, so the state holds none. */
  secret?: boolean;
  at: string;
}

/** The new backend's safety, as read before the first apply. */
export interface StateSafety {
  backend: string;
  versioning?: string;
  encryption?: string;
  locking?: string;
}

/** The checklist that cuts the old service off, and when it was all ticked. */
export interface OldService {
  cutOff: boolean;
  at?: string;
  checks: { text: string; done: boolean }[];
  /** What the code's hosted backend block named (hostname, else "the <org> organization"), kept once seen. */
  host?: string;
}

/** What the guide keeps per project beside its runs (`_guide.json` in its cache). */
export interface PlanCounts {
  at: string;
  import: number;
  add: number;
  change: number;
  destroy: number;
}

export interface GuideKept {
  codeEdits?: CodeEdit[];
  safety?: Record<string, StateSafety>;
  oldService?: OldService;
  ending: "" | "state" | "stateless";
  /** Per unit key: the plan changes the person ticked, for the plan read at `at`. */
  accepted: Record<string, { at: string; changes: AcceptedChange[]; earlier?: AcceptedChange[] }>;
  /** Per unit key: where its state lives, as a location string. */
  targets: Record<string, string>;
  /** Per unit key: the last plan with something to do, as terraform counted it. */
  planned?: Record<string, PlanCounts>;
  /** Per unit key: the plan the person applied, read once a later plan said no changes. */
  applied?: Record<string, PlanCounts>;
  /** Per unit key: generated secrets the person keeps out of the state. Their import blocks are taken out of each imports file written. */
  outOfState?: Record<string, string[]>;
  /** Per unit key, then address: why a resource was left out, as the question that left it out said it, kept at the answer. */
  leftWhy?: Record<string, Record<string, string[]>>;
  /** The choices the page and the command both keep, in the panel's stored form, and when they were kept. */
  shared?: { at: string; form: string };
  /** Where the terminal command last stopped: its --json document (src/cold-start-cli.ts statusDocument). */
  stop?: { at: string; doc: string };
  /** One higher on each write: a reader tells a new record from the one it has. */
  version?: number;
}

/** One plan change the person accepted, as kept. */
export type AcceptedChange = { address: string; attributes: string[]; kind: "unread" | "real" | "overwrite" | "quiet" | "computed"; quietKind?: "state" | "novalue"; why?: string; values?: PlanValues; /** An overwrite whose planned secret value was unknown until the apply: the plan showed no new value. */ unknown?: boolean; /** Of such an overwrite: the other attributes its plan marked known after apply, for the provider to decide. */ decided?: string[] };

/**
 * A unit's accepted changes after a new accept: moving to a new backend, a
 * later plan's accept adds to the recovery's, and the changes of the earlier
 * engine plans stay as `earlier` (each said once), until a new recovery
 * starts. In the state ending the newest plan's ticks replace the old ones.
 */
export function mergeAccepted(had: GuideKept["accepted"][string] | undefined, now: GuideKept["accepted"][string]): GuideKept["accepted"][string] {
  const engine = (x: { at: string }) => x.at.startsWith("engine-plan:");
  if (!had || !engine(had) || !engine(now)) return now;
  if (had.at === now.at) return had.earlier && had.earlier.length ? { ...now, earlier: had.earlier } : now;
  const id = (c: AcceptedChange) => `${c.address}\u0000${c.kind}\u0000${c.attributes.join(",")}`;
  const mine = new Set(now.changes.map(id));
  const earlier: AcceptedChange[] = [];
  for (const c of [...(had.earlier ?? []), ...had.changes]) if (!mine.has(id(c)) && !earlier.some((e) => id(e) === id(c))) earlier.push(c);
  return earlier.length ? { ...now, earlier } : now;
}

/** Whether a string is a JSON object. */
function isJsonObject(text: string): boolean {
  try {
    const v = JSON.parse(text) as unknown;
    return !!v && typeof v === "object" && !Array.isArray(v);
  } catch {
    return false;
  }
}

/** The guide's kept state, read tolerantly. */
export function readGuideKept(file: string): GuideKept {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return { ending: "", accepted: {}, targets: {} };
  }
  return readGuideKeptFrom(v);
}

/** An accepted change's old and new values, kept only for its own attributes and only as short text. */
function keptValues(v: Record<string, unknown>, attrs: string[]): PlanValues {
  const short = (x: unknown): x is string => typeof x === "string" && x.length <= 80;
  const out: PlanValues = {};
  for (const k of attrs) {
    const e = v[k] as { before?: unknown; after?: unknown } | undefined;
    if (e && typeof e === "object") out[k] = { ...(short(e.before) ? { before: e.before } : {}), ...(short(e.after) ? { after: e.after } : {}) };
  }
  return out;
}

/** The guide's kept state from its parsed form. */
export function readGuideKeptFrom(v: Record<string, unknown>): GuideKept {
  const out: GuideKept = { ending: "", accepted: {}, targets: {} };
  if (v.ending === "state" || v.ending === "stateless") out.ending = v.ending;
  if (typeof v.version === "number" && Number.isInteger(v.version) && v.version > 0) out.version = v.version;
  const sh = v.shared as { at?: unknown; form?: unknown } | undefined;
  if (sh && typeof sh.at === "string" && typeof sh.form === "string" && isJsonObject(sh.form)) out.shared = { at: sh.at, form: sh.form };
  const st = v.stop as { at?: unknown; doc?: unknown } | undefined;
  if (st && typeof st.at === "string" && typeof st.doc === "string" && isJsonObject(st.doc)) out.stop = { at: st.at, doc: st.doc };
  const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
  if (obj(v.outOfState)) {
    out.outOfState = {};
    for (const [k, l] of Object.entries(v.outOfState)) if (Array.isArray(l)) out.outOfState[k] = l.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_.[\]"-]+$/.test(x));
  }
  if (obj(v.leftWhy)) {
    out.leftWhy = {};
    for (const [k, m] of Object.entries(v.leftWhy)) {
      if (!obj(m)) continue;
      out.leftWhy[k] = Object.fromEntries(Object.entries(m).filter(([a, l]) => /^[A-Za-z0-9_.[\]"-]+$/.test(a) && Array.isArray(l)).map(([a, l]) => [a, (l as unknown[]).filter((x): x is string => typeof x === "string" && x.length < 4000).slice(0, 8)]));
    }
  }
  if (obj(v.accepted))
    for (const [k, a] of Object.entries(v.accepted)) {
      if (!obj(a) || typeof a.at !== "string" || !Array.isArray(a.changes)) continue;
      const read = (list: unknown[]): AcceptedChange[] => list.filter((c): c is { address: string; attributes: string[]; kind: "unread" | "real" | "overwrite" | "quiet" | "computed"; quietKind?: unknown; why?: string; values?: unknown } => obj(c) && typeof c.address === "string" && Array.isArray(c.attributes) && (c.kind === "unread" || c.kind === "real" || c.kind === "overwrite" || c.kind === "quiet" || c.kind === "computed")).map((c) => ({ address: c.address, attributes: c.attributes.map(String), kind: c.kind, ...(c.kind === "quiet" && (c.quietKind === "state" || c.quietKind === "novalue") ? { quietKind: c.quietKind } : {}), ...(c.kind === "overwrite" && (c as { unknown?: unknown }).unknown === true ? { unknown: true } : {}), ...(c.kind === "overwrite" && (c as { unknown?: unknown }).unknown === true && Array.isArray((c as { decided?: unknown }).decided) && ((c as { decided?: unknown[] }).decided ?? []).length ? { decided: ((c as { decided?: unknown[] }).decided ?? []).map(String) } : {}), ...(typeof (c as { why?: unknown }).why === "string" ? { why: (c as { why: string }).why } : {}), ...(obj(c.values) ? { values: keptValues(c.values, c.attributes.map(String)) } : {}) }));
      const earlier = Array.isArray(a.earlier) ? read(a.earlier) : [];
      out.accepted[k] = { at: a.at, changes: read(a.changes), ...(earlier.length ? { earlier } : {}) };
    }
  for (const field of ["planned", "applied"] as const) {
    const m = v[field];
    if (!obj(m)) continue;
    const got: Record<string, PlanCounts> = {};
    for (const [k, c] of Object.entries(m)) if (obj(c) && typeof c.at === "string" && ["import", "add", "change", "destroy"].every((f) => typeof c[f] === "number")) got[k] = { at: c.at, import: Number(c.import), add: Number(c.add), change: Number(c.change), destroy: Number(c.destroy) };
    out[field] = got;
  }
  if (obj(v.targets)) for (const [k, t] of Object.entries(v.targets)) if (typeof t === "string" && t.length < 1024) out.targets[k] = t;
  const KINDS = ["ignore_changes", "remote_state", "estate_outputs", "estate_file", "backend", "module_source", "variable_file", "set_aside", "generated_code", "other"];
  if (Array.isArray(v.codeEdits))
    out.codeEdits = v.codeEdits
      .filter((e): e is Record<string, unknown> => obj(e) && typeof e.kind === "string" && KINDS.includes(e.kind) && typeof e.file === "string" && typeof e.at === "string")
      .map((e) => ({ kind: e.kind as CodeEdit["kind"], file: String(e.file), at: String(e.at), ...(typeof e.address === "string" ? { address: e.address } : {}), ...(Array.isArray(e.attributes) ? { attributes: e.attributes.map(String) } : {}), ...(e.removed === true ? { removed: true } : {}), ...(e.secret === true ? { secret: true } : {}) }));
  if (obj(v.safety)) {
    out.safety = {};
    for (const [k, x] of Object.entries(v.safety)) if (obj(x) && typeof x.backend === "string") out.safety[k] = { backend: x.backend, ...Object.fromEntries(["versioning", "encryption", "locking"].filter((f) => typeof x[f] === "string").map((f) => [f, String(x[f])])) };
  }
  if (obj(v.oldService) && Array.isArray(v.oldService.checks)) {
    const checks = v.oldService.checks.filter((c): c is Record<string, unknown> => obj(c) && typeof c.text === "string").map((c) => ({ text: String(c.text), done: c.done === true }));
    out.oldService = { cutOff: checks.length > 0 && checks.every((c) => c.done), checks, ...(typeof v.oldService.at === "string" ? { at: v.oldService.at } : {}), ...(typeof v.oldService.host === "string" && v.oldService.host.length < 300 ? { host: v.oldService.host } : {}) };
  }
  return out;
}

/** Whether git tracks a file of the project. */
function gitTracks(project: string, file: string, env: NodeJS.ProcessEnv): boolean {
  const r = spawnSync("git", ["ls-files", "--error-unmatch", file], { cwd: project, env, encoding: "utf8", shell: false, timeout: 10_000 });
  return r.status === 0;
}

/** The commit that last changed a file at or after `at`, short, or "" when the change is not committed. */
function commitOf(project: string, file: string, at: string, env: NodeJS.ProcessEnv): string {
  const r = spawnSync("git", ["log", "-1", "--format=%h", `--since=${at}`, "--", file], { cwd: project, env, encoding: "utf8", shell: false, timeout: 10_000 });
  if (r.status !== 0) return "";
  const dirty = spawnSync("git", ["status", "--porcelain", "--", file], { cwd: project, env, encoding: "utf8", shell: false, timeout: 10_000 });
  return dirty.stdout.trim() ? "" : r.stdout.trim();
}

/** A local state file's own fields: lineage, serial, resource count and the file's sha256. No value inside a resource is read. */
export function localStateMeta(path: string): { lineage?: string; serial?: number; resources?: number; sha256?: string; addresses?: string[] } {
  let buf: Buffer;
  try {
    buf = readFileSync(path);
  } catch {
    return {};
  }
  const out: { lineage?: string; serial?: number; resources?: number; sha256?: string; addresses?: string[] } = { sha256: createHash("sha256").update(buf).digest("hex") };
  try {
    const doc = JSON.parse(buf.toString("utf8")) as { lineage?: unknown; serial?: unknown; resources?: unknown };
    if (typeof doc.lineage === "string") out.lineage = doc.lineage;
    if (typeof doc.serial === "number") out.serial = doc.serial;
    // Instances of managed resources: the count `terraform state list` prints.
    if (Array.isArray(doc.resources)) {
      const managed = (doc.resources as { mode?: unknown; module?: unknown; type?: unknown; name?: unknown; instances?: unknown }[]).filter((r) => r && r.mode === "managed");
      out.resources = managed.reduce((n, r) => n + (Array.isArray(r.instances) ? r.instances.length : 0), 0);
      // Each instance's address, as terraform state list prints it: the one table every count is read from.
      out.addresses = managed.flatMap((r) => (Array.isArray(r.instances) ? (r.instances as { index_key?: unknown }[]) : []).map((i) => `${typeof r.module === "string" && r.module ? `${r.module}.` : ""}${String(r.type)}.${String(r.name)}${i && i.index_key !== undefined ? `[${JSON.stringify(i.index_key)}]` : ""}`)).sort();
    }
  } catch {
    // not a state file
  }
  return out;
}

/** Whether a listed object's ids meet a set of held forms: as they are, or in lower case where its family's ids are case-blind. */
function formsMeet(held: Set<string> | undefined, forms: readonly string[], node: string): boolean {
  if (!held) return false;
  if (forms.some((f) => held.has(f))) return true;
  if (!CASE_BLIND_IDS.has(node.split("/")[0] ?? "")) return false;
  const low = new Set([...held].map((x) => x.toLowerCase()));
  return forms.some((f) => low.has(f.toLowerCase()));
}

/** Every form an id goes by: itself and its last path segment. */
function idForms(...ids: unknown[]): string[] {
  const out = new Set<string>();
  for (const x of ids) {
    if (typeof x !== "string" && typeof x !== "number") continue;
    const v = String(x);
    if (!v) continue;
    out.add(v);
    const last = v.split("/").filter(Boolean).pop();
    if (last) out.add(last);
  }
  return [...out];
}

/** An attribute of a state instance that names the object: its id, name, self link, or another id. */
const ID_ATTR = /^(id|name|self_link|arn|.+_id|.+_link)$/;

/**
 * The ids a unit holds, by resource type, in every form: its pairs lines'
 * ids, its pairs report's matched ids, and its local state's id, name and
 * link attributes, each with its last path segment. A listed object of that
 * type with any of these forms is managed.
 */
export function heldIdForms(stateFile: string, lines: readonly { address: string; id?: string }[], paired: readonly { type?: string; id?: string; native_id?: string }[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (type: string | undefined, forms: string[]) => {
    if (!type || !forms.length) return;
    const set = out.get(type) ?? new Set<string>();
    for (const f of forms) set.add(f);
    out.set(type, set);
  };
  for (const l of lines) add(l.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0], idForms(l.id));
  for (const p of paired) add(p.type, idForms(p.id, p.native_id));
  try {
    const doc = JSON.parse(readFileSync(stateFile, "utf8")) as { resources?: { mode?: string; type?: string; instances?: { attributes?: Record<string, unknown> }[] }[] };
    for (const r of doc.resources ?? []) {
      if (r.mode !== "managed" || !r.type) continue;
      for (const i of r.instances ?? []) add(r.type, idForms(...Object.entries(i.attributes ?? {}).filter(([k]) => ID_ATTR.test(k)).map(([, v]) => v)));
    }
  } catch {
    // no state file
  }
  return out;
}

/** Each managed resource's id in a local state file, by its full address (module path and index included). {} without one. */
export function stateIdsByAddress(stateFile: string): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const doc = JSON.parse(readFileSync(stateFile, "utf8")) as { resources?: { mode?: string; module?: string; type?: string; name?: string; instances?: { index_key?: string | number; attributes?: Record<string, unknown> }[] }[] };
    for (const r of doc.resources ?? []) {
      if (r.mode !== "managed" || !r.type || !r.name) continue;
      for (const i of r.instances ?? []) {
        const id = i.attributes?.id;
        if (typeof id !== "string" || !id) continue;
        const key = i.index_key === undefined ? "" : typeof i.index_key === "number" ? `[${i.index_key}]` : `[${JSON.stringify(i.index_key)}]`;
        out[`${r.module ? `${r.module}.` : ""}${r.type}.${r.name}${key}`] = id;
      }
    }
  } catch {
    // no state file
  }
  return out;
}

/** The node count a listing printed (`aws <account>: N nodes`), from its kept lines. */
/** A listing's own count line, of any family: "aws 123456789012: 98 nodes", "kubernetes kind-qfl: 277 nodes". */
function listedScope(r: RunRecord | undefined): { family: string; scope: string; count: number } | undefined {
  for (const l of r?.tail ?? []) {
    const m = /^([a-z]+) (\S+): (\d+) nodes/.exec(l);
    if (m) return { family: m[1]!, scope: m[2]!, count: Number(m[3]) };
  }
  return undefined;
}

function listedCount(r: RunRecord | undefined): number | undefined {
  for (const l of r?.tail ?? []) {
    const m = /^aws \d{12}: (\d+) nodes/.exec(l);
    if (m) return Number(m[1]);
  }
  return undefined;
}

/** Read the cold-start facts of the project at `dir`, as behold's cache and the folders hold them. */
/** One piece of advice: what the guide found, and what to do. `where` is a file and line, or a folder. */
export interface Advice {
  /** The guide's own code, or the audit's rule id (SEC010, TF001, ...). */
  code: string;
  found: string;
  do: string;
  where?: string;
  count?: number;
}

const MASKED = SENSITIVE_MASK;

/** A value with each part its sensitivity mark calls true replaced. */
function maskBy(value: unknown, mark: unknown): unknown {
  if (mark === true) return value === null || value === undefined ? value : MASKED;
  if (Array.isArray(value) && Array.isArray(mark)) return value.map((v, i) => maskBy(v, mark[i]));
  if (value && typeof value === "object" && mark && typeof mark === "object" && !Array.isArray(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskBy(v, (mark as Record<string, unknown>)[k])]));
  return value;
}

/** Two sensitivity marks as one: a part marked on either side is marked. */
function unionMarks(x: unknown, y: unknown): unknown {
  if (x === true || y === true) return true;
  if (Array.isArray(x) || Array.isArray(y)) {
    const a = Array.isArray(x) ? x : [];
    const b = Array.isArray(y) ? y : [];
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => unionMarks(a[i], b[i]));
  }
  if ((x && typeof x === "object") || (y && typeof y === "object")) {
    const a = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const b = (y && typeof y === "object" ? y : {}) as Record<string, unknown>;
    return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, unionMarks(a[k], b[k])]));
  }
  return false;
}

/** A plan's JSON with every sensitive value masked: by the plan's own marks, by the configuration's sensitive variables, and by `secretNames`. */
export function redactPlanJson(doc: unknown, secretNames: readonly string[] = []): unknown {
  if (!doc || typeof doc !== "object") return doc;
  const d = JSON.parse(JSON.stringify(doc)) as Record<string, any>;
  const sensitiveVars = new Set<string>(secretNames);
  for (const [k, v] of Object.entries((d.configuration?.root_module?.variables ?? {}) as Record<string, { sensitive?: boolean }>)) if (v?.sensitive) sensitiveVars.add(k);
  for (const k of Object.keys(d.variables ?? {})) if (sensitiveVars.has(k) && d.variables[k] && "value" in d.variables[k]) d.variables[k].value = MASKED;
  for (const rc of d.resource_drift ?? []) {
    if (!rc?.change) continue;
    rc.change.before = maskBy(rc.change.before, rc.change.before_sensitive);
    rc.change.after = maskBy(rc.change.after, rc.change.after_sensitive);
  }
  for (const rc of d.resource_changes ?? []) {
    if (!rc?.change) continue;
    // Which secrets the apply changes is known only before the values are masked: kept as names, never values.
    rc.change[SENSITIVE_CHANGED] = sensitiveChanged(rc.change);
    // A value marked sensitive on either side is masked on both: the side left bare would hold the secret,
    // and would differ from the masked side though the value is the same.
    const both = unionMarks(rc.change.before_sensitive, rc.change.after_sensitive);
    rc.change.before = maskBy(rc.change.before, both);
    rc.change.after = maskBy(rc.change.after, both);
  }
  const walk = (m: any) => {
    if (!m) return;
    for (const r of m.resources ?? []) if (r) r.values = maskBy(r.values, r.sensitive_values);
    for (const c of m.child_modules ?? []) walk(c);
  };
  walk(d.planned_values?.root_module);
  walk(d.prior_state?.values?.root_module);
  // An output is kept in clear only when the plan says it is not sensitive; the prior state's outputs are values too.
  for (const outs of [d.planned_values?.outputs, d.prior_state?.values?.outputs]) {
    if (!outs || typeof outs !== "object") continue;
    for (const [k, o] of Object.entries(outs as Record<string, { sensitive?: boolean; value?: unknown }>)) if (o && typeof o === "object" && o.sensitive !== false && "value" in o) outs[k] = { ...o, value: MASKED };
  }
  for (const [k, o] of Object.entries((d.output_changes ?? {}) as Record<string, any>)) if (o) d.output_changes[k] = { ...o, before: maskBy(o.before, unionMarks(o.before_sensitive, o.after_sensitive)), after: maskBy(o.after, unionMarks(o.before_sensitive, o.after_sensitive)) };
  return d;
}

/** The arguments of a planned or prior resource the later steps read: its id, its arn and its tags. */
const KEPT_RESOURCE_VALUES = ["id", "arn", "tags", "tags_all"] as const;
/** The arguments of a change that is no update and no replace the later steps read: what names the object. */
const KEPT_CHANGE_VALUES = ["id", "name", "bucket"] as const;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const pickKeys = (v: unknown, keys: readonly string[]): unknown => (isObj(v) ? Object.fromEntries(keys.filter((k) => k in v).map((k) => [k, v[k]])) : v === null || v === undefined ? v : undefined);
const scalarOf = (v: unknown): unknown => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null ? v : undefined);

/** An expression of the configuration with its references kept and every literal value left behind. */
function referencesOnly(expr: unknown): unknown {
  if (Array.isArray(expr)) return expr.map(referencesOnly);
  if (!isObj(expr)) return undefined;
  return Object.fromEntries(Object.entries(expr).filter(([k]) => k !== "constant_value").map(([k, v]) => [k, k === "references" && Array.isArray(v) ? v.filter((x) => typeof x === "string") : referencesOnly(v)]));
}

/** A plan's module of planned or prior values: each managed or data resource's address and naming arguments, masked by its own marks. */
function keptModule(m: unknown): unknown {
  if (!isObj(m)) return undefined;
  return {
    ...(typeof m.address === "string" ? { address: m.address } : {}),
    resources: (Array.isArray(m.resources) ? m.resources : []).filter(isObj).map((r) => ({
      ...Object.fromEntries(["address", "mode", "type", "name", "provider_name"].filter((k) => typeof r[k] === "string").map((k) => [k, r[k]])),
      ...(r.index !== undefined ? { index: scalarOf(r.index) } : {}),
      values: pickKeys(maskBy(r.values, r.sensitive_values), KEPT_RESOURCE_VALUES),
      ...(r.sensitive_values !== undefined ? { sensitive_values: r.sensitive_values } : {}),
      // The arguments the read holds no value for: names only, never a value.
      ...((): Record<string, string[]> => {
        const nulls = Array.isArray(r[STATE_NULLS]) ? (r[STATE_NULLS] as unknown[]).filter((k): k is string => typeof k === "string") : isObj(r.values) ? Object.keys(r.values).filter((k) => r.values[k] === null).sort() : [];
        return nulls.length ? { [STATE_NULLS]: nulls } : {};
      })(),
    })),
    child_modules: (Array.isArray(m.child_modules) ? m.child_modules : []).map(keptModule).filter(Boolean),
  };
}

/** A configuration module: resources with their references, module calls, and which variables are sensitive. Literal values stay behind. */
function keptConfig(m: unknown): unknown {
  if (!isObj(m)) return undefined;
  return {
    resources: (Array.isArray(m.resources) ? m.resources : []).filter(isObj).map((r) => ({
      ...Object.fromEntries(["address", "mode", "type", "name", "provider_config_key"].filter((k) => typeof r[k] === "string").map((k) => [k, r[k]])),
      expressions: referencesOnly(r.expressions) ?? {},
    })),
    ...(isObj(m.module_calls) ? { module_calls: Object.fromEntries(Object.entries(m.module_calls).filter(([, c]) => isObj(c)).map(([n, c]) => [n, { ...(typeof c.source === "string" ? { source: c.source } : {}), module: keptConfig(c.module) }])) } : {}),
    ...(isObj(m.variables) ? { variables: Object.fromEntries(Object.entries(m.variables).map(([n, v]) => [n, { sensitive: isObj(v) && v.sensitive === true }])) } : {}),
  };
}

/** The outputs of planned values or a prior state: each name and whether it is sensitive. No value is kept. */
const keptOutputs = (o: unknown): Record<string, { sensitive: boolean }> | undefined => (isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { sensitive: !(isObj(v) && v.sensitive === false) }])) : undefined);

/**
 * What a plan read keeps on disk: the parts of `terraform show -json` the later
 * steps read, derived in memory, with every value the plan marks sensitive
 * replaced first ({@link redactPlanJson}). Kept: each change's address,
 * actions, replace paths, sensitivity masks, after_unknown, and its before and
 * after for an update or a replace (masked); for any other change only the
 * arguments that name the object. Of planned and prior values, each
 * resource's id, arn and tags; of outputs and output changes, names,
 * actions and sensitivity; of the configuration, references, module calls and
 * which variables are sensitive. Dropped: the variables' values, drift, import
 * ids, literal expressions, output values and every other argument. A later
 * step that needs the whole plan runs `show -json` again from the held plan.
 */
export function keptPlanJson(doc: unknown, secretNames: readonly string[] = []): Record<string, unknown> {
  const d = redactPlanJson(doc, secretNames) as Record<string, any>;
  if (!isObj(d)) return {};
  const changeKept = (rc: Record<string, any>) => {
    const ch = isObj(rc.change) ? rc.change : {};
    const actions = Array.isArray(ch.actions) ? ch.actions.filter((x: unknown) => typeof x === "string") : [];
    const whole = actions.includes("update") || (actions.includes("delete") && actions.includes("create"));
    return {
      ...Object.fromEntries(["address", "module_address", "mode", "type", "name", "provider_name", "action_reason"].filter((k) => typeof rc[k] === "string").map((k) => [k, rc[k]])),
      ...(rc.index !== undefined ? { index: scalarOf(rc.index) } : {}),
      change: {
        actions,
        // Whether it imports is kept; the import id is not (a generated secret's id is the secret).
        ...(ch.importing ? { importing: {} } : {}),
        before: whole ? ch.before : pickKeys(ch.before, KEPT_CHANGE_VALUES),
        after: whole ? ch.after : pickKeys(ch.after, KEPT_CHANGE_VALUES),
        ...Object.fromEntries(["after_unknown", "before_sensitive", "after_sensitive", "replace_paths", SENSITIVE_CHANGED].filter((k) => ch[k] !== undefined).map((k) => [k, ch[k]])),
      },
    };
  };
  return {
    ...Object.fromEntries(["format_version", "terraform_version", "applyable", "complete", "errored"].filter((k) => scalarOf(d[k]) !== undefined && d[k] !== null).map((k) => [k, d[k]])),
    ...(Array.isArray(d.resource_changes) ? { resource_changes: d.resource_changes.filter(isObj).map(changeKept) } : {}),
    ...(isObj(d.planned_values) ? { planned_values: { root_module: keptModule(d.planned_values.root_module), outputs: keptOutputs(d.planned_values.outputs) ?? {} } } : {}),
    ...(isObj(d.prior_state) ? { prior_state: { values: { root_module: keptModule(d.prior_state.values?.root_module), outputs: keptOutputs(d.prior_state.values?.outputs) ?? {} } } } : {}),
    ...(isObj(d.output_changes) ? { output_changes: Object.fromEntries(Object.entries(d.output_changes).map(([k, o]) => [k, { actions: isObj(o) && Array.isArray(o.actions) ? o.actions : [], sensitive: isObj(o) && (o.sensitive === true || planMarked(o.before_sensitive) || planMarked(o.after_sensitive)) }])) } : {}),
    ...(isObj(d.configuration) ? { configuration: { root_module: keptConfig(d.configuration.root_module) } } : {}),
  };
}

const planMarked = (mark: unknown): boolean => mark === true || (Array.isArray(mark) && mark.some(planMarked)) || (isObj(mark) && Object.values(mark).some(planMarked));

/** The most a plan read or an output read holds in memory before it is masked; a larger one is not kept. */
export const HELD_CAP = 64 * 1024 * 1024;

/**
 * `output -json` as kept: each output's name, whether it is sensitive, its
 * type, and its value only when the document says `sensitive: false`. An
 * entry of any other shape keeps its name and the mask.
 */
export function redactOutputsJson(doc: unknown): unknown {
  if (!isObj(doc)) return doc;
  return Object.fromEntries(Object.entries(doc).map(([k, o]) => [k, isObj(o) && o.sensitive === false ? { sensitive: false, ...(o.type !== undefined ? { type: o.type } : {}), value: o.value } : { sensitive: true, value: MASKED }]));
}

/** A read's document: the whole of its stdout, or from its first line that opens a JSON object to its end. Never an inner object of a cut document. */
function wholeDocument(out: string): unknown {
  const t = out.trim();
  for (const at of [0, ...[...t.matchAll(/\n\{/g)].map((m) => m.index! + 1)]) {
    if (t[at] !== "{") continue;
    try {
      return JSON.parse(t.slice(at));
    } catch {
      // a line of text before the document, or a document cut short
    }
  }
  return undefined;
}

/**
 * What a held read keeps on disk, or "": a plan read as {@link keptPlanJson}
 * derives it, an output read as {@link redactOutputsJson} keeps it. The read
 * must parse whole: an inner object of a cut document would be taken for the
 * document and kept unmasked.
 */
export function keptReadOut(id: RunId, out: string, secretNames: readonly string[]): string {
  const doc = id === "outputs" ? wholeDocument(out) : (() => {
    try {
      return JSON.parse(out.trim()) as unknown;
    } catch {
      return undefined;
    }
  })();
  if (!isObj(doc)) return "";
  if (id === "tfshow") return JSON.stringify(keptPlanJson(doc, secretNames));
  return JSON.stringify(redactOutputsJson(doc));
}

/** The guide's own advice: what only the recovery's facts or a cloud read can know. Code findings come from chant's audit, under its rule ids. */
export type GuideAdviceCode =
  | "secret-recovered"
  | "state-not-encrypted"
  | "state-not-versioned"
  | "state-not-locked"
  | "secret-file-not-ignored"
  | "secret-file-kept"
  | "lock-file-not-committed"
  | "old-service-named"
  | "unmanaged-objects";

/** Where the guide shows its own advice: before the first apply for the backend, Done for the rest. The audit's findings show at Check. */
export const ADVICE_STEP: Record<GuideAdviceCode, "check" | "apply" | "done"> = {
  "state-not-encrypted": "apply",
  "state-not-versioned": "apply",
  "state-not-locked": "apply",
  "old-service-named": "apply",
  "secret-recovered": "done",
  "secret-file-not-ignored": "done",
  "secret-file-kept": "done",
  "lock-file-not-committed": "done",
  "unmanaged-objects": "done",
};

const ADVICE_PLACES_CAP = 10;
/** The most audit findings the guide shows; the audit report has every one. */
export const AUDIT_SHOWN_CAP = 10;

/** Files the guide and the engine write in the repository: the audit's findings in them are about the recovery, not the code. */
const GUIDE_FILES = /(^|\/)(([a-z0-9][a-z0-9_-]*\.)?pairs\.jsonl(\.report\.json)?|imports(\.[a-z0-9][a-z0-9_-]*)?\.tf|[a-z0-9][a-z0-9_-]*\.tfbackend|estate\.chdf\.hcl)$|^cold-start-record\/|^(audit|cold-start)\.html$/;

/** A secret-looking literal in an audit message, masked again: the audit redacts values, and the guide never shows one in full. */
export function maskSecrets(text: string): string {
  return text
    .replace(/"([^"\s]{12,})"/g, (_m, v: string) => (/[A-Za-z]/.test(v) && /\d/.test(v) && !/[/:.]/.test(v) ? `"${v.slice(0, 2)}...(masked)"` : `"${v}"`))
    .replace(/\b(?=[A-Za-z0-9+/=_-]*\d)(?=[A-Za-z0-9+/=_-]*[A-Za-z])[A-Za-z0-9+/=_-]{24,}\b/g, (v) => (/^[0-9a-f]{16}$/.test(v) || v.includes("/") ? v : `${v.slice(0, 2)}...(masked)`));
}

export interface AuditRead {
  /** Every finding the audit reported, and those left out for being in files the guide wrote. */
  total: number;
  guideFiles: number;
  /** Merge-worthy findings in the repository's own files, by severity. */
  bySeverity: Record<string, number>;
  /** The advice shown, capped at {@link AUDIT_SHOWN_CAP}; `more` counts the rest of the merge-worthy ones. */
  shown: Advice[];
  more: number;
}

/** chant's audit JSON (report model 1.x), read into the guide's advice: its rule id, its own message (masked again) and its fix, merge-worthy only. */
export function auditAdvice(doc: unknown): AuditRead | undefined {
  if (!doc || typeof doc !== "object" || !Array.isArray((doc as { findings?: unknown }).findings)) return undefined;
  const all = (doc as { findings: Array<Record<string, unknown>> }).findings;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const mine = all.filter((f) => !GUIDE_FILES.test(str(f.file)));
  const worthy = mine.filter((f) => f.tier === "merge-worthy");
  const rank: Record<string, number> = { error: 0, warning: 1, info: 2 };
  worthy.sort((a, b) => (rank[str(a.severity)] ?? 3) - (rank[str(b.severity)] ?? 3));
  const bySeverity: Record<string, number> = {};
  for (const f of worthy) bySeverity[str(f.severity) || "info"] = (bySeverity[str(f.severity) || "info"] ?? 0) + 1;
  const shown = worthy.slice(0, AUDIT_SHOWN_CAP).map((f) => {
    const where = str(f.file) + (typeof f.line === "number" ? `:${f.line}` : "");
    const message = maskSecrets(str(f.message));
    return { code: str(f.checkId), found: message.includes(where) || !where ? message : `${where}: ${message}`, do: maskSecrets(str(f.remediation) || str(f.title)), ...(where ? { where } : {}) };
  });
  return { total: all.length, guideFiles: all.length - mine.length, bySeverity, shown, more: worthy.length - shown.length };
}

/** The files behold's ledger says it wrote, read for their names and why. */
function readWrittenLedger(path: string): Array<{ file: string; by: string }> {
  try {
    const v = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return Array.isArray(v) ? v.filter((w): w is { file: string; by: string } => !!w && typeof w === "object" && typeof (w as { file?: unknown }).file === "string" && typeof (w as { by?: unknown }).by === "string") : [];
  } catch {
    return [];
  }
}

/** A unit's engine reads, for the report: null before its release dry run. */
/**
 * The engine's own counts of each unit's last tagging write, as the terminal
 * guide kept them (`_cli.json` in the cache, kept.approved): what it stamped,
 * now or before, and the addresses it named so. Empty when none is kept.
 */
function keptTagWrites(cache: string): Record<string, { tagged: number; addresses: string[] }> {
  try {
    const v = JSON.parse(readFileSync(join(cache, "_cli.json"), "utf8")) as { kept?: { approved?: Record<string, { stamped?: unknown; already?: unknown; stampedAddresses?: unknown }> } };
    const out: Record<string, { tagged: number; addresses: string[] }> = {};
    for (const [k, x] of Object.entries((v && v.kept && v.kept.approved) || {})) {
      if (!x || !Number.isInteger(x.stamped) || !Number.isInteger(x.already)) continue;
      out[k] = { tagged: Number(x.stamped) + Number(x.already), addresses: Array.isArray(x.stampedAddresses) ? x.stampedAddresses.filter((a): a is string => typeof a === "string") : [] };
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * A dry run's values the engine read back and carries by a record: each
 * address with the place it read the value from (its `from`, "read:<holder
 * address and path>"), when its live read returned the value. Never the value.
 */
export function recordReadBack(doc: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const d = doc && typeof doc === "object" ? (doc as { entries?: unknown; live_values?: unknown }) : {};
  const lives = Array.isArray(d.live_values) ? (d.live_values as Array<{ variable?: unknown; read?: unknown }>) : [];
  for (const e of Array.isArray(d.entries) ? (d.entries as Array<{ address?: unknown; carrier?: unknown; from?: unknown; id?: unknown }>) : []) {
    if (typeof e.address !== "string" || e.carrier !== "record" || typeof e.from !== "string" || !e.from.startsWith("read:")) continue;
    const variable = typeof e.id === "string" ? e.id.replace(/^var\./, "") : "";
    const live = lives.find((x) => x && x.variable === variable);
    if (live && live.read !== "returned") continue;
    out.set(e.address, e.from.slice("read:".length));
  }
  return out;
}

function engineFacts(rootDir: string, relRec: RunRecord | undefined, relOut: string, planRec: RunRecord | undefined, planOut: string, outRec: RunRecord | undefined, outOut: string, deployment: string, wrote?: { tagged: number; addresses: string[] }): NonNullable<ColdStartRunFacts["units"][number]["engine"]> | undefined {
  if (!relRec || relRec.state !== "succeeded") return undefined;
  const doc = jsonOf(relOut) as { resources?: unknown[]; unread?: Array<{ address?: string; reason?: string }>; records?: { objects?: unknown[] }; estate?: string } | undefined;
  if (!doc || typeof doc !== "object") return undefined;
  const file = readFileSafe(join(rootDir, ESTATE_FILE));
  const bucket = /^\s*bucket\s*=\s*"([^"]+)"/m.exec(file)?.[1];
  const estate = typeof doc.estate === "string" ? doc.estate : (estateOfFile(file) ?? (deployment || undefined));
  let plan: NonNullable<ColdStartRunFacts["units"][number]["engine"]>["plan"];
  if (planRec && planRec.state === "succeeded") {
    const r = enginePlanRead(planOut);
    const sm = r.summary;
    plan = { at: planRec.endedAt ?? planRec.startedAt, noChanges: !!sm?.noChanges, add: sm?.add ?? 0, change: sm?.change ?? 0, destroy: sm?.destroy ?? 0, outputsOnly: !sm && !r.resources.length };
  }
  return {
    ...(estate ? { estate } : {}),
    ...(bucket ? { bucket } : {}),
    tagged: Array.isArray(doc.resources) ? doc.resources.length : 0,
    // The addresses the release dry run reads tags on: an apply's write to one of them is the same resource, counted once.
    addresses: (Array.isArray(doc.resources) ? doc.resources : []).map((r) => (r && typeof r === "object" ? (r as { address?: unknown }).address : undefined)).filter((a): a is string => typeof a === "string"),
    // The engine's own count of its tagging write, beside the release dry run's reading.
    ...(wrote ? { stamped: wrote.tagged } : {}),
    // The records the engine wrote for this estate, and the outputs it published, each counted apart: one count for Done, --status and the report.
    records: bucketObjects(doc).records,
    outputs: bucketObjects(doc).outputs,
    unread: (doc.unread ?? []).filter((u) => typeof u.address === "string").map((u) => ({ address: u.address!, why: u.reason ?? "", ...(wrote && wrote.addresses.includes(u.address!) ? { stamped: true } : {}) })),
    ...(plan ? { plan } : {}),
    // What the engine read back as published, and every output the code declares once the folder's plan has none left to publish.
    published: [...new Set([...(outRec && outRec.state === "succeeded" ? publishedOutputs(jsonOf(outOut)) : []), ...(plan && plan.noChanges ? outputNames(rootDir) : [])])],
  };
}

export async function readColdStartFacts(dir: string, env: NodeJS.ProcessEnv = process.env): Promise<ColdStartRunFacts> {
  const project = resolve(dir);
  const cacheRoot = beholdCacheDir(project, env);
  const cache = join(cacheRoot, "cold-start", layoutKey(project));
  const tagWrites = keptTagWrites(cache);
  const rec = (id: RunId, root?: string, deployment = "", family = ""): RunRecord | undefined => {
    try {
      return JSON.parse(readFileSync(join(cache, `${fileKey(id, root, deployment, family)}.json`), "utf8")) as RunRecord;
    } catch {
      return undefined;
    }
  };
  const out = (id: RunId, root?: string, deployment = ""): string => readFileSafe(join(cache, `${fileKey(id, root, deployment)}.out`));
  const kept = readGuideKept(join(cache, "_guide.json"));
  // Who ran each apply: the command's own record of answers names one the wizard ran at the person's keypress.
  const wizardApplied = new Set<string>();
  for (const l of readFileSafe(join(cache, "_cli-answers.jsonl")).split("\n")) {
    try {
      const a = JSON.parse(l) as { code?: unknown; how?: unknown };
      if (a.how === "wizard" && typeof a.code === "string" && a.code.startsWith("apply.")) wizardApplied.add(a.code.slice(6).replace(/^root(?=#|$)/, "."));
    } catch {
      // not a record
    }
  }
  const facts: ColdStartRunFacts = { units: [] };
  const nullsOf = new Map<string, Set<string>>();
  if (kept.ending) facts.ending = kept.ending;
  const list = rec("list");
  const relist = rec("relist");
  const listLine = list?.line ?? relist?.line ?? "";
  const account = /--account\s+(\d{12})\b/.exec(listLine)?.[1];
  if (account) facts.account = account;
  const regions = /--regions\s+(\S+)/.exec(listLine)?.[1];
  if (regions && !regions.startsWith("<")) facts.regions = regions.split(",").filter((r) => REGION.test(r));
  for (const [key, r] of [["firstListing", list], ["secondListing", relist]] as const) {
    const n = listedCount(r);
    if (r && r.state === "succeeded" && n !== undefined) facts[key] = { at: r.endedAt ?? r.startedAt, resources: n };
  }
  const pairedIds = new Set<string>();
  const notListed = new Set<string>();
  const unclaimed: { type: string; id: string; name: string; forms: string[]; node: string }[] = [];
  // Every id form each type is held under, across the units: a listed object named by any of them is managed.
  const heldForms = new Map<string, Set<string>>();
  const readers: NonNullable<ColdStartRunFacts["generatedReaders"]> = [];
  const advice: Advice[] = [];
  const writeTimes: number[] = [];
  let lastPlan = 0;
  for (const root of rootsOf(project)) {
    const rootDir = join(project, root.dir);
    const deps = new Set<string>();
    try {
      for (const n of readdirSync(rootDir)) {
        const m = /^([a-z0-9][a-z0-9_-]*)\.pairs\.jsonl$/.exec(n);
        if (m) deps.add(m[1]!);
      }
    } catch {
      // no folder
    }
    // Every deployment the guide names, matched or not: one never matched is still a unit of the report.
    try {
      const named = (JSON.parse(kept.shared?.form ?? "{}") as { deployments?: Record<string, { several?: boolean; list?: Array<{ name?: unknown }> }> }).deployments?.[root.dir];
      if (named?.several) for (const x of named.list ?? []) if (typeof x?.name === "string" && DEPLOYMENT.test(x.name)) deps.add(x.name);
    } catch {
      // no form kept
    }
    const units = deps.size ? [...deps].sort() : [""];
    for (const d of units) {
      const pairsText = readFileSafe(join(rootDir, pairsFileOf(d)));
      const lines = pairsText.split(/\r?\n/).filter((l) => isPairsLine(l)).map((l) => JSON.parse(l) as { address: string; from?: string });
      const paired = new Set(lines.map((l) => l.address));
      let report: Record<string, unknown> = {};
      try {
        report = JSON.parse(readPairsReport(cache, rootDir, root.dir, d)) as Record<string, unknown>;
      } catch {
        report = {};
      }
      const counts = (report.counts ?? {}) as { declared?: number };
      const left: { address: string; why: string }[] = [];
      for (const k of ["ambiguous", "unmatched", "undetermined"]) {
        for (const x of Array.isArray(report[k]) ? (report[k] as { address?: string; reason?: string }[]) : []) if (x.address && !paired.has(x.address)) left.push({ address: x.address, why: x.reason ?? k });
      }
      const impId = newestImportsRun(rec("imports", root.dir, d), rec("pairimports", root.dir, d));
      const imp = impId ? rec(impId, root.dir, d) : undefined;
      for (const l of imp?.leftOut ?? []) if (!left.some((x) => x.address === l.address)) left.push({ address: l.address, why: l.reason || "the imports file has no block for it" });
      const planRec = rec("tfplan", root.dir, d);
      const show = rec("tfshow", root.dir, d);
      const sum = planRec && planRec.state === "succeeded" ? planSummary(out("tfplan", root.dir, d)) : undefined;
      // The engine's classification of this very plan: a plan whose only changes the provider plans on every run is a recovered one (everyRunOnly, one test for every surface).
      const everyRun = (() => {
        if (!sum || sum.noChanges || !planRec?.endedAt) return null;
        const c = readPlanClass(unitCacheDir(cache, root.dir, d));
        return c && c.at === planRec.endedAt && c.plan ? (everyRunOnly(sum, { plan: c.plan }) as string[] | null) : null;
      })();
      const read = show && planRec && show.state === "succeeded" && Date.parse(show.startedAt) >= Date.parse(planRec.endedAt ?? planRec.startedAt) ? readPlanJson(jsonOf(out("tfshow", root.dir, d))) : undefined;
      // The state is back: no changes, or only the provider's every-run updates.
      const settled = !!(sum?.noChanges || everyRun);
      const generatedAddrs = new Set<string>();
      const impDoc = imp && impId ? (importsDoc(impId, jsonOf(out(impId, root.dir, d))) as { plan?: { generated?: { address?: string }[] } } | undefined) : undefined;
      for (const g of impDoc?.plan?.generated ?? []) if (g.address) generatedAddrs.add(g.address);
      // The engine's ownership rung for each resource, from the imports run, else the dry run.
      const owned = (() => {
        const a = ownershipOf(impDoc) as OwnershipRow[];
        return a.length ? a : (ownershipOf(jsonOf(out("dryrun", root.dir, d))) as OwnershipRow[]);
      })();
      for (const g of read?.generated ?? []) generatedAddrs.add(g.address);
      // Generated values the engine read back out of the resources that use them: imported with no hand input.
      const recovered = (((impDoc as { recovered?: unknown; imports_out?: { recovered?: unknown } } | undefined)?.recovered ?? (impDoc as { imports_out?: { recovered?: unknown } } | undefined)?.imports_out?.recovered) ?? []) as Array<{ address?: string; secret?: boolean; error?: string; found_in?: { address?: string } }>;
      const recoveredOk = new Set(recovered.filter((x) => x.address && !x.error).map((x) => x.address!));
      for (const a of recoveredOk) generatedAddrs.add(a);
      // A generated value is one however it came back: imported by hand too. Its block counts apart from the resources.
      for (const b of generatedBlocks(rootDir, (t) => !!valueProvider(t)?.imports[t])) if (![...generatedAddrs].some((x) => x === b || x.startsWith(`${b}[`))) generatedAddrs.add(b);
      // A generated value the plan holds and creates nothing for is in the state, however its import was written.
      const byHand = new Set([...generatedAddrs].filter((a) => read?.changes.some((c) => c.address === a && c.action !== "create")));
      // A value the person kept out of state: its import block was taken out, and the resource that holds it keeps the live value.
      const keptOut = new Set(kept.outOfState?.[unitKey(root.dir, d)] ?? []);
      const holder = (a: string) => recovered.find((x) => x.address === a)?.found_in?.address;
      // Moving to a new backend: a generated value the engine read back from the resource that holds it, and carries by a record.
      const readBack = recordReadBack(jsonOf(out("dryrun", root.dir, d)));
      const generated = [...generatedAddrs].sort().map((address) => (keptOut.has(address) ? { address, course: "out" as const, ...(holder(address) ? { foundIn: holder(address)! } : {}) } : readBack.has(address) ? { address, course: "record" as const, foundIn: readBack.get(address)! } : { address, course: (paired.has(address) || recoveredOk.has(address) || byHand.has(address) ? "import" : read?.creates.includes(address) ? "new" : "left-out") as "import" | "new" | "left-out" }));
      const key = unitKey(root.dir, d);
      const acc = kept.accepted[key];
      // How each match was made.
      const onOf = new Map<string, string>();
      for (const x of Array.isArray(report.paired) ? (report.paired as { address?: string; on?: string; native_id?: string; id?: string }[]) : []) {
        if (x.address) onOf.set(x.address, x.on ?? "");
        for (const id of [x.native_id, x.id]) if (id) pairedIds.add(id);
      }
      for (const l of lines as { address: string; from?: string; id?: string }[]) if (l.id) pairedIds.add(l.id);
      const genTypes = new Set<string>();
      for (const n of Array.isArray(report.not_listed) ? (report.not_listed as { type?: string; addresses?: string[]; reason?: string }[]) : []) {
        if (n.type && /value terraform generated/.test(n.reason ?? "")) genTypes.add(n.type);
        else if (n.type) notListed.add(n.type);
      }
      const resources = (lines as { address: string; from?: string }[]).map((l) => ({ address: l.address, how: matchHow(l.from, onOf.get(l.address), generatedAddrs.has(l.address) || genTypes.has(l.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0]!)) }));
      const how = Object.fromEntries(MATCH_HOWS.map((h) => [h, resources.filter((r) => r.how === h).length])) as Record<MatchHow, number>;
      for (const u of Array.isArray(report.unclaimed) ? (report.unclaimed as { type?: string; native_id?: string; id?: string; name?: string; node?: string }[]) : []) unclaimed.push({ type: u.type ?? "", id: u.native_id ?? u.id ?? "", name: u.name ?? "", forms: idForms(u.native_id, u.id, u.name), node: u.node ?? "" });
      for (const [t, f] of heldIdForms(join(rootDir, localStatePath(d) || "terraform.tfstate"), lines as { address: string; id?: string }[], Array.isArray(report.paired) ? (report.paired as { type?: string; id?: string; native_id?: string }[]) : [])) heldForms.set(t, new Set([...(heldForms.get(t) ?? []), ...f]));
      // The id the state holds for each resource in it: the report shows that spelling, not the listing's.
      const stateIdOf = stateIdsByAddress(join(rootDir, localStatePath(d) || "terraform.tfstate"));
      // The lines that init and plan this unit, as the guide ran them, less what only behold needs.
      const person = (r: RunRecord | undefined) => (r?.line ?? "").replace(/\s+-(?:out=\S+|no-color|input=false|lock=false)/g, "").trim();
      const cd = root.dir === "." ? "" : `cd ${root.dir} && `;
      const initRec = rec("tfinit", root.dir, d);
      // In behold's image the lines are terraform's own -chdir, as Done prints them there (chdirLine).
      const said = (l: string) => (env.BEHOLD_IMAGE ? (chdirLine(l) as string) : l);
      const commands = initRec?.line && planRec?.line ? { init: said(`${cd}${person(initRec)}`), plan: said(`${cd}${person(planRec)}`) } : undefined;
      // Versions, and whether the lock file is committed.
      const lockFile = join(rootDir, LOCK_FILE);
      const lockProviders = [...readFileSafe(lockFile).matchAll(/provider\s+"([^"]+)"\s*\{[^}]*?\bversion\s*=\s*"([^"]+)"/gs)].map((m) => ({ source: m[1]!.replace(/^registry\.terraform\.io\//, ""), version: m[2]! }));
      const v = initRec?.versions;
      const versions = v || lockProviders.length ? { ...(v ? { terraform: v.terraform } : {}), providers: v && v.providers.length ? v.providers.map((p) => ({ source: p.source.replace(/^registry\.terraform\.io\//, ""), version: p.version })) : lockProviders, ...(existsSync(lockFile) ? { lockFileCommitted: gitTracks(project, join(root.dir, LOCK_FILE), env) } : {}) } : undefined;
      // The new state, read for its own fields only.
      // A deployment's state place: kept by the guide, or read from its own backend file.
      const target = kept.targets[key] ?? (d ? targetOfSettings(root.dir, backendFileSettings(readFileSafe(join(rootDir, backendFileOf(d))))) : undefined);
      const safety = kept.safety?.[key] ?? (d && target ? Object.entries(kept.safety ?? {}).find(([k]) => k.startsWith(`${root.dir}#`))?.[1] : undefined);
      let state: NonNullable<ColdStartRunFacts["units"][number]["state"]> | undefined = safety ? { ...safety } : undefined;
      let appliedAt: string | undefined;
      // A state in a bucket: its addresses from the plan that said no changes, which read that very state.
      if (target && target.startsWith("s3://") && settled && show && planRec && show.state === "succeeded" && Date.parse(show.startedAt) >= Date.parse(planRec.endedAt ?? planRec.startedAt)) {
        const addresses = stateAddresses(jsonOf(out("tfshow", root.dir, d)));
        if (addresses) state = { backend: "s3", ...(state ?? {}), resources: addresses.length, addresses };
      }
      if (target && !target.startsWith("s3://")) {
        const meta = localStateMeta(join(project, target));
        state = { backend: "local", ...(state ?? {}), ...meta };
        // A plan only reads a folder state; an apply writes it. Once a later plan says no changes, the file's time is the apply's.
        if (settled && planRec) {
          try {
            const t = statSync(join(project, target)).mtime;
            if (t.getTime() <= Date.parse(planRec.startedAt)) appliedAt = t.toISOString();
          } catch {
            // no file
          }
        }
      }
      for (const g of (impDoc as { plan?: { generated?: { address?: string; consumers?: { address?: string; action?: string }[] }[] } } | undefined)?.plan?.generated ?? []) {
        if (!g.address || readers.some((x) => x.address === g.address)) continue;
        readers.push({ address: g.address, readers: (g.consumers ?? []).filter((c) => c.address).map((c) => ({ address: c.address!, effect: c.action === "replace" ? "replace" : c.action === "update" ? "update" : "none" })) });
      }
      const showRec = rec("tfshow", root.dir, d);
      // What the new state holds no value for: the newest plan read's prior state, and a state file in the folder.
      nullsOf.set(key, stateNullArgs(read ? jsonOf(out("tfshow", root.dir, d)) : undefined, target && !target.startsWith("s3://") ? join(project, target) : ""));
      const outside = outsideOf(rootDir, listedScopes([list?.line, relist?.line, ...FAMILIES.filter((f) => f !== "aws").flatMap((f) => [rec("list", undefined, "", f)?.line, rec("relist", undefined, "", f)?.line])]), pairsText, report);
      // Secrets, from the plan's own sensitivity marks: the provider's schema and the code's sensitive variables.
      const name = d ? `${root.dir} (${d})` : root.dir;
      if (read) {
        const sec = planSecrets(jsonOf(out("tfshow", root.dir, d)));
        for (const a of sec.importedSensitive) if (generatedAddrs.has(a) && !keptOut.has(a) && !recovered.some((x) => x.address === a && x.secret)) advice.push({ code: "secret-recovered", where: name, found: `${a} came back from the cloud. Its value now lives only there and in the new state.`, do: "Store it in your secrets store." });
        const bucket = /^s3:\/\/([^/]+)/.exec(target ?? "")?.[1];
        if (sec.sensitiveCount && state) {
          const holds = `${name}'s state holds ${sec.sensitiveCount} sensitive value${sec.sensitiveCount === 1 ? "" : "s"} in clear text.`;
          if (state.encryption === "off") advice.push({ code: "state-not-encrypted", where: name, count: sec.sensitiveCount, found: `${holds} Its bucket${bucket ? ` ${bucket}` : ""} stores objects unencrypted.`, do: "Turn on default encryption for the bucket." });
          if (state.versioning === "off") advice.push({ code: "state-not-versioned", where: name, count: sec.sensitiveCount, found: `${holds} Its bucket${bucket ? ` ${bucket}` : ""} keeps one copy of each object.`, do: "Turn on versioning for the bucket." });
          if (state.locking === "none" && state.backend !== "local") advice.push({ code: "state-not-locked", where: name, count: sec.sensitiveCount, found: `${holds} Its backend takes no lock.`, do: "Add use_lockfile = true to its backend block." });
        }
      }
      for (const x of recovered) if (x.address && x.secret && !x.error && !keptOut.has(x.address)) advice.push({ code: "secret-recovered", where: name, found: `${x.address} came back from ${x.found_in?.address ?? "the cloud"}. Its value now lives only there and in the new state.`, do: "Store it in your secrets store." });
      if (versions?.lockFileCommitted === false) advice.push({ code: "lock-file-not-committed", where: `${root.dir === "." ? "" : `${root.dir}/`}${LOCK_FILE}`, found: `Git holds no copy of ${root.dir === "." ? "" : `${root.dir}/`}${LOCK_FILE}.`, do: "Commit it so every run uses the same provider builds." });
      const unf = rec("logpairs", root.dir, d)?.unfinished;
      for (const r of [rec("pair", root.dir, d), rec("pairimports", root.dir, d), rec("imports", root.dir, d), rec("logpairs", root.dir, d), initRec, planRec]) if (r) writeTimes.push(Date.parse(r.startedAt));
      if (planRec?.endedAt) lastPlan = Math.max(lastPlan, Date.parse(planRec.endedAt));
      const engine = engineFacts(rootDir, rec("releasedry", root.dir, d), out("releasedry", root.dir, d), rec("outputsplan", root.dir, d), out("outputsplan", root.dir, d), rec("outputs", root.dir, d), out("outputs", root.dir, d), d, tagWrites[d ? `${root.dir}#${d}` : root.dir]);
      // The person's yes to an engine plan's in-place changes: applied once a later plan of the unit changes no resource.
      const engineAccepted = !!(engine?.plan && acc && acc.at.startsWith("engine-plan:") && (engine.plan.noChanges || engine.plan.outputsOnly));
      facts.units.push({
        root: root.dir,
        ...(d ? { deployment: d } : {}),
        declared: typeof counts.declared === "number" ? counts.declared : paired.size + left.length,
        matched: paired.size,
        handMatched: lines.filter((l) => l.from === "hand").length,
        generated,
        ...(d && !existsSync(join(rootDir, pairsFileOf(d))) ? { unmatched: true } : {}),
        ...(sum && planRec
          ? {
              plan: {
                at: planRec.endedAt ?? planRec.startedAt,
                imports: sum.import,
                add: sum.add,
                change: sum.change,
                destroy: sum.destroy,
                noChanges: sum.noChanges,
                ...(everyRun ? { everyRun } : {}),
                // The re-plan: once the person's apply imported the matches, a plan has nothing left to import.
                // With no imports run on record (a cleared or moved cache), the folder's own state holding resources is the proof.
                afterImport: paired.size > 0 && sum.import === 0 && (imp ? Date.parse(planRec.startedAt) > Date.parse(imp.startedAt) : (state?.resources ?? 0) > 0),
              },
            }
          : {}),
        // Changes the person accepted: for the current plan, or for the plan they applied before a plan said no changes.
        // Moving to a new backend, every engine plan's accepted changes of this recovery: a later run adds to the earlier ones.
        acceptedChanges: engineAccepted ? [...(acc!.earlier ?? []), ...acc!.changes] : acc && planRec && (acc.at === (planRec.endedAt ?? "") || (settled && Date.parse(acc.at) <= Date.parse(planRec.startedAt))) ? acc.changes : [],
        ...(kept.applied?.[key] && settled ? { applied: { import: kept.applied[key]!.import, add: kept.applied[key]!.add, change: kept.applied[key]!.change, destroy: kept.applied[key]!.destroy } } : {}),
        ...(target ? { stateTarget: target } : {}),
        left,
        how,
        resources,
        ...(versions ? { versions } : {}),
        ...(state ? { state } : {}),
        ...(commands ? { commands } : {}),
        ...(showRec?.planSha256 && showRec.state === "succeeded" ? { planSha256: showRec.planSha256 } : {}),
        ...(unf && unf.length ? { unfinished: unf } : {}),
        ...(appliedAt ? { appliedAt } : {}),
        ...(wizardApplied.has(key) ? { appliedBy: "behold" as const } : appliedAt || (settled && paired.size > 0 && (state?.resources ?? 0) > 0) ? { appliedBy: "you" as const } : {}),
        ...(outside.length ? { outside: outside.map((o) => ({ address: o.address, provider: o.provider, course: o.course, ...(o.file ? { file: root.dir === "." ? o.file : `${root.dir}/${o.file}` } : {}) })) } : {}),
        ...(kept.leftWhy?.[key] && Object.keys(kept.leftWhy[key]!).length ? { leftWhy: kept.leftWhy[key] } : {}),
        ...(Object.keys(stateIdOf).length ? { stateIds: stateIdOf } : {}),
        ...(engine ? { engine } : {}),
        ...(owned.length ? { ownership: owned } : {}),
      });
    }
  }
  // Every edit of the code, with the commit that holds it.
  // A set-aside shows in its unit's `outside` list, not as a code edit.
  const edits = (kept.codeEdits ?? []).filter((e): e is CodeEdit & { kind: Exclude<CodeEdit["kind"], "set_aside"> } => e.kind !== "set_aside").map((e) => {
    // A read moved onto another folder's published outputs before behold named that edit apart.
    if (e.kind !== "remote_state" || !e.address) return e;
    const name = /^data\.terraform_remote_state\.([A-Za-z0-9_-]+)$/.exec(e.address)?.[1];
    return name && new RegExp(`data\\s+"terraform_estate_outputs"\\s+"${name}"|data\\.terraform_estate_outputs\\.${name}\\b`).test(readFileSafe(join(project, e.file))) ? { ...e, kind: "estate_outputs" as const, address: `data.terraform_estate_outputs.${name}` } : e;
  });
  // The estate files behold wrote, from its ledger, for a run before it kept them as edits.
  for (const w of readWrittenLedger(join(cache, "_written.json"))) if (w.by === "the estate file" && !edits.some((e) => e.file === w.file)) edits.push({ kind: "estate_file", file: w.file, at: "1970-01-01T00:00:00Z" });
  if (edits.length) facts.codeEdits = edits.map((e) => {
    const commit = commitOf(project, e.file, e.at, env);
    return { kind: e.kind, file: e.file, ...(e.address ? { address: e.address } : {}), ...(e.attributes ? { attributes: e.attributes } : {}), ...(e.removed ? { removed: true } : {}), ...(e.secret ? { secret: true } : {}), ...(commit ? { commit } : {}) };
  });
  if (facts.regions || facts.account) facts.coverage = { regions: facts.regions ?? [], accounts: facts.account ? [facts.account] : [], typesNotListed: [...notListed].sort() };
  // Objects of the code's types no address claims that look like this estate's: a name with the matched stem, or under a matched parent.
  const stem = commonStem([...pairedIds]);
  const parents = [...pairedIds].filter((id) => id.startsWith("arn:"));
  const seen = new Set<string>();
  const look: { type: string; id: string; why: string }[] = [];
  for (const u of unclaimed) {
    if (!u.id || pairedIds.has(u.id) || seen.has(u.id)) continue;
    // Held under another of its ids (a name where the listing gives a number, a self link): managed.
    if (formsMeet(heldForms.get(u.type), u.forms, u.node)) continue;
    seen.add(u.id);
    const last = u.id.split(/[/:]/).filter(Boolean).pop() ?? "";
    const parent = parents.find((p) => u.id.startsWith(`${p}:`) || u.id.startsWith(`${p}/`));
    if (stem && (last.startsWith(stem) || u.name.startsWith(stem))) look.push({ type: u.type, id: u.id, why: `its name starts with ${stem}` });
    else if (parent) look.push({ type: u.type, id: u.id, why: `it sits under ${parent}` });
  }
  if (look.length) {
    facts.unmanaged = look.slice(0, UNMANAGED_CAP);
    if (look.length > UNMANAGED_CAP) facts.unmanagedMore = look.length - UNMANAGED_CAP;
  }
  // Each unit's own code edits, by the folder the file is in.
  if (facts.codeEdits)
    for (const u of facts.units) {
      const mine = facts.codeEdits.filter((e) => (u.root === "." ? !e.file.includes("/") || !facts.units.some((o) => o.root !== "." && e.file.startsWith(`${o.root}/`)) : e.file.startsWith(`${u.root}/`)));
      if (mine.length) u.codeEdits = mine;
    }
  // Each unit's arguments kept live that its state holds no value for.
  for (const u of facts.units) {
    const live = keptLiveNotHeld(u.codeEdits ?? [], u.acceptedChanges, nullsOf.get(unitKey(u.root, u.deployment ?? "")) ?? new Set());
    if (live.length) u.keptLive = live;
  }
  // Code terraform's generator wrote: in the state once a plan started after it was kept says no changes.
  const gen = (kept.codeEdits ?? []).filter((e) => e.kind === "generated_code" && e.address);
  if (gen.length) {
    const roots = rootsOf(project).map((r) => r.dir);
    facts.generatedCode = gen.map((e) => {
      const root = roots.filter((r) => r !== "." && e.file.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0] ?? ".";
      const p = rec("tfplan", root);
      const clean = !!p && p.state === "succeeded" && !!planSummary(out("tfplan", root))?.noChanges && Date.parse(p.startedAt) > Date.parse(e.at);
      return { root, address: e.address!, file: e.file, inState: clean };
    });
  }
  // The old backend's follow-ups: listed whenever the code was on a hosted backend, never asked to be ticked (web/cold-start-steps.js oldBackendLine says why).
  const hostedEdit = (kept.codeEdits ?? []).some((e) => e.kind === "backend");
  const oldNow = oldServiceFacts(project);
  if (kept.oldService || hostedEdit || oldNow.hits.length) {
    const o = oldNow;
    const host = kept.oldService?.host ?? "";
    facts.oldService = {
      cutOff: false,
      checks: (oldBackendSteps(host, estateFamilies([...new Set(facts.units.map((u) => u.root))].map((r) => join(dir, r)))) as string[]).map((text) => ({ text, done: false })),
      ...(host ? { host } : {}),
      remaining: o.hits.map((h) => `${h.file}:${h.line}: ${h.text}`),
      outputs: o.folders.filter((f) => f.outputs.length).map((f) => `${f.dir}${f.workspace ? ` (workspace ${f.workspace})` : ""}: ${f.outputs.join(", ")}`),
    };
  }
  if (readers.length) facts.generatedReaders = readers;
  // The variables files the guide wrote that hold a secret.
  for (const e of kept.codeEdits ?? []) {
    if (e.kind !== "variable_file" || e.removed || advice.some((a) => a.where === e.file && /^secret-file/.test(a.code))) continue;
    const folder = facts.units.map((u) => u.root).filter((r) => r === "." || e.file.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0] ?? ".";
    const secretNames = sensitiveVariables(join(project, folder)).map((v) => v.name);
    const rel = folder === "." ? e.file : e.file.slice(folder.length + 1);
    if (!existsSync(join(project, e.file)) || !tfvarsSetting(join(project, folder), secretNames).some((t) => t.file === rel)) continue;
    if (!gitIgnores(project, e.file, env)) advice.push({ code: "secret-file-not-ignored", where: e.file, found: `${e.file} holds secret values. Git sees it as a file to commit.`, do: "Add it to .gitignore." });
    else advice.push({ code: "secret-file-kept", where: e.file, found: `${e.file} holds secret values on this computer.`, do: "Move them to your secrets store and delete the file." });
  }
  const oldHits = oldServiceFacts(project).hits;
  if (oldHits.length) advice.push({ code: "old-service-named", count: oldHits.length, where: oldHits.slice(0, ADVICE_PLACES_CAP).map((h) => `${h.file}:${h.line}`).join(", ") + (oldHits.length > ADVICE_PLACES_CAP ? ` and ${oldHits.length - ADVICE_PLACES_CAP} more` : ""), found: `This repository names the old service in ${oldHits.length} place${oldHits.length === 1 ? "" : "s"}.`, do: "Remove each one before the first apply." });
  const unmanagedAll = (facts.unmanaged?.length ?? 0) + (facts.unmanagedMore ?? 0);
  if (unmanagedAll) advice.push({ code: "unmanaged-objects", count: unmanagedAll, found: `${unmanagedAll} object${unmanagedAll === 1 ? "" : "s"} in the account look like this code's. No folder manages ${unmanagedAll === 1 ? "it" : "them"}.`, do: "Import each one you keep into a folder." });
  // chant's audit, when the guide ran it: its merge-worthy findings first, capped, then the guide's own.
  const auditRec = rec("audit");
  const audited = auditRec?.state === "succeeded" ? auditAdvice(jsonOf(out("audit"))) : undefined;
  if (audited) {
    advice.unshift(...audited.shown);
    facts.audit = { at: auditRec!.endedAt ?? auditRec!.startedAt, findings: audited.total - audited.guideFiles, mergeWorthy: audited.shown.length + audited.more, bySeverity: audited.bySeverity, shown: audited.shown.length, more: audited.more, ...(existsSync(join(project, AUDIT_REPORT_FILE)) && rec("auditreport")?.state === "succeeded" ? { report: AUDIT_REPORT_FILE } : {}) };
  }
  // One item per finding and place: deployments of one folder share its files.
  let once = advice.filter((a, i) => advice.findIndex((b) => b.code === a.code && b.where === a.where && b.found === a.found) === i);
  // Lock files missing from git in several folders: one row that counts them.
  const locks = once.filter((a) => a.code === "lock-file-not-committed");
  if (locks.length > 1) {
    const at = once.indexOf(locks[0]!);
    once = once.filter((a) => a.code !== "lock-file-not-committed");
    once.splice(at, 0, { code: "lock-file-not-committed", count: locks.length, where: locks.map((l) => l.where).join(", "), found: `Git holds no copy of the lock file in ${locks.length} folders.`, do: `Commit each ${LOCK_FILE} so every run uses the same provider builds.` });
  }
  if (once.length) facts.advice = once;
  const unitRoots = [...new Set(facts.units.map((u) => u.root))].map((r) => join(dir, r));
  if (unitRoots.length) facts.nouns = reportNouns(estateFamilies(unitRoots));
  // Each scope's own listings, when more than one scope was listed: one number per scope.
  const scopeListings: NonNullable<ColdStartRunFacts["scopeListings"]> = [];
  for (const f of ["", ...FAMILIES.filter((x) => x !== "aws")]) {
    const one = (r: RunRecord | undefined) => {
      const c = r && r.state === "succeeded" ? listedScope(r) : undefined;
      return c ? { c, at: r!.endedAt ?? r!.startedAt } : undefined;
    };
    const a1 = one(rec("list", undefined, "", f));
    const a2 = one(rec("relist", undefined, "", f));
    const c = (a1 ?? a2)?.c;
    if (!c) continue;
    const w = isFamily(c.family) ? FAMILY_WORDS[c.family] : undefined;
    scopeListings.push({ where: w ? `${w.name} ${w.scope} ${c.scope}` : `${c.family} ${c.scope}`, ...(a1 ? { first: { at: a1.at, resources: a1.c.count } } : {}), ...(a2 ? { second: { at: a2.at, resources: a2.c.count } } : {}) });
  }
  if (scopeListings.length > 1) facts.scopeListings = scopeListings;
  // In behold's image each line goes after the image name in the docker run line: the report says so where it lists them.
  if (env.BEHOLD_IMAGE) facts.image = true;
  // The live resources no code claims, per scope: the count Done says too.
  const held = (root: string, deployment: string) => (rec("tfshow", root, deployment)?.state === "succeeded" ? stateIds(jsonOf(out("tfshow", root, deployment))) : []);
  const scopes = notInCodeByScope(unclaimedObjects(project, held, cache).all, listedBases(project, cache, dataDir(env)));
  if (scopes.length) facts.notInCode = scopes;
  const firstWrite = Math.min(...writeTimes, ...(kept.codeEdits ?? []).map((e) => Date.parse(e.at)));
  if (list?.endedAt && Number.isFinite(firstWrite)) {
    const lastWrite = Math.max(lastPlan, ...(kept.codeEdits ?? []).map((e) => Date.parse(e.at)));
    facts.listingOrder = { firstBeforeFirstWrite: Date.parse(list.endedAt) <= firstWrite, secondAfterLastWrite: !!relist && relist.state === "succeeded" && Date.parse(relist.startedAt) >= lastWrite };
  }
  return facts;
}
