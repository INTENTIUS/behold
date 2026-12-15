/**
 * `behold cold-start [dir]`: the cold-start guide in a terminal, for a person
 * on a remote box, one who wants no browser, or a coding agent.
 *
 * It is the panel's guide with a terminal for a face. Every step is a run of
 * the fixed table in src/cold-start-run.ts, started through the same routes
 * the panel calls (`/api/cold-start/*`), on an app built in this process by
 * `createApp` and called with `app.request`: no port, no second
 * implementation of a step. Every decision (which step comes next, whether a
 * folder is checked, matched, planned, held) is a pure function of
 * web/cold-start-steps.js, fed the same facts the panel reads.
 *
 * It runs as far as it can and stops at the first thing that needs a person,
 * with one next action:
 *
 *   - a hold: a choice the panel asks for with a tick, a radio or a confirm.
 *     Answer it with `--answer <code>=<choice>`.
 *     Every acceptance is on the command line and kept in behold's cache.
 *   - the person's apply: it prints the line, says what it does, and exits 3.
 *
 * On a terminal it is a wizard (src/cold-start-wizard.ts draws the screens):
 * one process, one screen per stop, built from the stop's own data. The
 * wizard may run an apply the person says yes to at its prompt, decided from
 * the saved plan's counts (planOffer); the printed path never runs one.
 *   - a fix by hand: code to edit, a bucket to make, credentials to renew.
 *
 * Running it again resumes from where things stand: the run records, the
 * guide's kept state, the pairs files and the plans are on disk already; what
 * the panel keeps in the browser (the ticks, the values typed) this keeps in
 * behold's cache beside the run records (`_cli.json`), in the panel's own
 * stored form (serializeColdStart / restoreColdStart).
 *
 * Secrets: a value read back from the cloud stays in this process. It goes to
 * runs as TF_VAR_<name> (the runner's `secrets`), and no line, record, log or
 * file here holds it. A `--var` value is passed the same way. It is kept in
 * behold's cache for the next run unless the code or a check calls its
 * variable sensitive: a secret's name only is kept, so a later run asks for
 * it again (or takes TF_VAR_<name> from the environment).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { userIndexDir } from "./graph-db/sources.ts";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createApp, type ServerOptions } from "./server.ts";
import { planInputPrint, checkEnvPrint, dropCachedPlans, dropHeldPlan, dropHeldPlans, estateFileText, RECORD_DIR, codeEditedAfter, createdIn, planStale as planInputsStale, COLD_START_RUN_TABLE, type RunId, type RunRecord, type RunnerDeps, ACCOUNT, REGION, BUCKET, VAR_NAME, DEPLOYMENT, VAR_FILE, GENERATED_IMPORTS_FILE, openBatch, dropTypedSecrets, ENGINE_VERSION, PROVIDER_LOG_VARS, pairValueName, findEngine, dataDir, pairsReportAt, readPairsReport, personFiles, unitEnv, unitFiles, planAnswers, answerEnv, codePrint, parseInputs, fileGivenNames, planInputFiles } from "./cold-start-run.ts";
import { declaredVariables, localStatePath, moduleInstanceOf, oldBackendHost, outsideResources, sensitiveVariables, undeclaredAddresses, variableReaders } from "./cold-start-backend.ts";
import { unreadStop, familyOfType, READ_PERMISSION, heldFolders, candidateFilter, untakenFilter, decideFamilyLists, decideFamilyRelists, estateScopes, familyPairs, familyScopeLines, listedFamilyNames, rootUpstream, usesAws, type EnvNeed, type VarNeed } from "./cold-start-families.ts";
import { ACCOUNT_SCOPED, estateFamilies, estateNouns, FAMILY_WORDS, folderFamilies, kubeContextsFor, namedFamilies, PUBLIC_FAMILIES, providerSignInEnv, providerSignInLines, providersOfFamily } from "./cold-start-providers.ts";
import { checksBucket, chosenStore, localStoreReads, parseRecordsUrl, recordsGiven, recordsUrl, storesHold, type StoreSplit } from "./cold-start-records.ts";
import { fromScope, scopeKindsOf, type ScopeKind, fromFiles, fromLive as liveFinds, fromLogs, fromNames, fromTags, fromValidation, listedTags, listedNames, liveNameCount, merge as mergeFinds, varType, varUses, varPlaces, nameValues, literals, bucketVersioned, listBuckets, listRegions, prefixHolds, type AwsCall, type BucketPick, type CloudRead, type Found, type VarUse } from "./cold-start-finds.ts";
import { beholdCacheDir, layoutKey } from "./layout.ts";
import { secretId, valueImportsFile, valueVariable } from "./cold-start-values.ts";
import { claim, heldWords, liveHolder, readHolder, release, type LockDeps } from "./cold-start-lock.ts";
import { dropScratchMadeHere } from "./terraform-member.ts";
import { runExport } from "./export.ts";
import { canOpenBrowser, freePort, offerPage, openPage, openUrl, type PageOpener } from "./cold-start-open.ts";
import { findServe } from "./serve-registry.ts";
import { ESC_LINE, VIEW_KEY, Live, asIs, say, clear, copyLine, diffLines, dim, firstSentence, headerLine, isDiff, menu, progressRow, realTerm, tickList, typed, visible, type MenuKey, type Term, type Where } from "./cold-start-wizard.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { coldStartHash, sharedForm, sharedIsNewer, takeShared } from "../web/cold-start-handoff.js";
// @ts-expect-error plain browser ESM: one quoting for every line a person pastes
import { shellWord as G_shellWord } from "../web/cold-start-steps.js";
// @ts-expect-error the guide's decisions are plain browser ESM, shared with the panel
import * as Guide from "../web/cold-start-steps.js";
import * as Page from "../web/cold-start-page.js";
// @ts-expect-error plain browser ESM: the URL of the comparison of two listings
import { diffUrl } from "../web/index-diff.js";
// @ts-expect-error plain browser ESM: the words that go with the publish line
import { PUBLISH_NOTE, savedPlanLine } from "../web/cold-start-outputs.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
const G = Guide as any;
const P = Page as any;
type Any = any;

// ---------------------------------------------------------------------------
// Exit statuses. Documented in --help; an agent branches on them.
// ---------------------------------------------------------------------------

export const EXIT = Object.freeze({
  /** Every folder's plan after the import shows no changes or only the provider's every-run update, and the second listing is done. */
  recovered: 0,
  /** A run failed. Its tool's last lines and what fixes it are printed. */
  failed: 1,
  /** A flag is wrong or missing, or the account behind the credentials is not the one given. */
  usage: 2,
  /** Your turn: run the printed line yourself (the apply, or the line that writes tags). */
  apply: 3,
  /** A choice is needed: answer the hold with --answer <code>=<choice>, or --var for a value. */
  hold: 4,
  /** Something to fix by hand first (code, a bucket, credentials). Then run this again. */
  fix: 5,
  /** --status only: behold has runs to do. Run behold cold-start without --status. */
  pending: 6,
  /** Another terminal has this recovery open. Finish or stop it there. */
  busy: 7,
});

/** The version of the --json document. A field is only ever added; a change of meaning bumps it. */
export const JSON_VERSION = 1;

/** The --help paragraph on clouds, from the families public text names: what it reads, its nouns, and how each signs in. */
function helpClouds(): string {
  const fams = namedFamilies();
  const what = fams.map((f) => `${FAMILY_WORDS[f].name} ${FAMILY_WORDS[f].scope}s`);
  const lines = [fill(`It reads ${what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0]}. Sign-in:`), ...fams.map((f) => fill(PUBLIC_FAMILIES[f].signIn, 75).split("\n").map((l, i) => `${i ? "    " : "  "}${l}`).join("\n"))];
  return lines.join("\n");
}

/** A paragraph filled to 79 columns. */
function fill(text: string, width = 79): string {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    if (line && line.length + 1 + w.length > width) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out.join("\n");
}

/** "x, y or z" of the named families' nouns. */
const orList = (xs: string[]) => [...new Set(xs)].reduce((acc, x, i, all) => (i === 0 ? x : `${acc}${i === all.length - 1 ? " or " : ", "}${x}`), "");
/** The scope nouns of the named families: "account, cluster or subscription". */
const helpScopes = () => orList(namedFamilies().map((f) => FAMILY_WORDS[f].scope));
/** Their place nouns, plural: "regions, namespaces or locations". */
const helpPlaces = () => orList(namedFamilies().map((f) => `${FAMILY_WORDS[f].place}s`));

/** The --records schemes, from the families public text names, and a local folder. */
function helpRecords(): string {
  const schemes = [...namedFamilies().flatMap((f) => PUBLIC_FAMILIES[f].records), "file://<folder>"];
  const text = `${schemes.slice(0, -1).join(", ")}${schemes.length > 1 ? " or " : ""}${schemes[schemes.length - 1]}. file://<folder> is a folder inside each Terraform folder; folders that read each other's outputs share one of the other stores.${namedFamilies().includes("aws") ? " --bucket is s3:// shorthand. An s3:// bucket has versioning on, a lifecycle rule that expires noncurrent versions, and the public access block. behold checks it and prints the line for each setting it lacks." : ""}`;
  const out: string[] = [];
  let line = "";
  for (const w of text.split(" ")) {
    if (line && line.length + 1 + w.length > 52) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out.map((l) => `                        ${l}`).join("\n");
}

export const USAGE = `Usage: behold cold-start [dir] [flags]

${fill(`The cold-start guide in a terminal: for someone who lost access to the state file of a repository of Terraform folders. It lists the ${helpScopes()} the code uses, checks and matches each folder, writes the import blocks, and runs terraform init and plan. behold asks before every write. Printed, it hands over each apply and each tagging write as a line to run. On a terminal it offers to run one only when the saved plan adds and destroys nothing, and runs it only when you say so at its prompt.`)}

${fill(`On a terminal it is a wizard: one question per screen, the whole recovery in one run. Enter takes the marked choice, ? says more, v views the step in behold, q stops. It asks nothing it can read: the ${helpScopes()} comes from your sign-in or the code, and the ${helpPlaces()} from the code. Flags answer their questions ahead: a wizard started with some flags asks only the rest. --answer, --json, --status and --plain print instead.`)}

Without a terminal, when the next step is yours, it prints the line to run and
stops. Run it again to go on: it resumes from where things stand.

${helpClouds()}

Flags:
  --account <id>        AWS: a guard. behold stops when the credentials are
                        for another account. Default: the credentials' one.
  --regions <r,...>     AWS: the regions to list. Default: the code's regions.
  --state <where>       Where the new state lives: local (a file in each
                        folder) or s3://<bucket>/<prefix>.
  --state-region <r>    The state bucket's region. Default: the first region.
  --state-layout keys|workspaces
                        A folder deployed more than once, state in a bucket:
                        keys (default) gives each deployment its own key;
                        workspaces puts them under one key.
  --ending state|stateless
                        state (default): get my state back with terraform.
                        stateless: move to a new backend.
  --bucket <name>       stateless: the records bucket.
  --records <url>       stateless: where the records go, for every folder:
${helpRecords()}
  --bucket-region <r>   stateless: the records bucket's region.
  --log <file>          An old CI log to read matches from. Repeatable.
  --from <file>         An old terraform.tfstate file to read matches from.
                        Repeatable.
  --var <name=value>    A value a folder needs. Repeatable. Runs get it as
                        TF_VAR_<name>. behold keeps it for the next run,
                        except a secret: pass that again, or set
                        TF_VAR_<name> in the shell.
  --var-file [<folder>=]<file>
                        A variables file in the folder. Repeatable.
  --answer <code=choice>
                        Answer a question. Repeatable. Each question prints
                        its code, its choices and the line that answers it;
                        --json lists them.
  --status              Print where each folder stands and the next action.
                        Runs nothing and changes nothing.
  --json                Print the same as one JSON document on stdout.
                        Progress lines go to stderr.
  --no-open             Never open behold in the browser.
  --no-bell             No bell when a question comes after a long wait.
  --undo                Print the lines that undo behold's edits so far.
                        Changes nothing.
  --restore             With --undo: put back each edited file git cannot,
                        from the copy behold kept before its first edit.
  --plain               On a terminal too: print each stop and exit, with no
                        screens.
  -h, --help            This text.

Printed, it gives a folder's questions and one line that answers them all, and
exits. There is no --yes: every acceptance is an --answer. On a terminal it
opens behold, which shows the same step. Answers are given here.

Exit statuses:
  0  recovered: every folder's plan after the import shows no changes or only
     the provider's every-run update, and the second listing is done. The recovery report's path is printed.
  1  a run failed. Its last lines and what fixes it are printed.
  2  usage, no sign-in, or a sign-in for another ${helpScopes()}.
  3  your turn: run the printed line yourself (terraform apply, or the line
     that writes tags). Then run behold cold-start again.
  4  a choice is needed: --answer <code>=<choice>, or --var for a value. A
     wizard you stop with q at a question exits 4 too: the question is open.
     At the apply screen, where yes is typed, q then Enter stops with 3: the
     apply is still yours to run.
  5  something to fix by hand first. Then run behold cold-start again.
  6  --status only: behold has runs to do. Otherwise --status exits with
     the status the next run would stop with.
  7  another terminal has this recovery open. Finish or stop it there.

Progress goes to stderr. The answer goes to stdout, so > file keeps only it.

One stop of each kind, as it ends:
  2  Account 123456789012 (your credentials), region us-east-2 (your code).
     Say where the new state goes. --state local keeps a terraform.tfstate
     in each folder (recommended).
       behold cold-start . --state local
  3  Your turn: run this in your terminal.
       cd identity && terraform apply
  4  A choice is needed.
     identity needs a value for env.
       Answer: --var 'env=<value>'
     Then run:
       behold cold-start . --var 'env=<value>'
  5  Your turn: fix this first.
     Set up the records bucket <bucket> for the tool.
     <each setting it lacks, and the line that sets it>
  1  A run failed.
     <the step> (<the folder>): <what went wrong>
     <what fixes it>
     Its last lines:
       <the tool's last lines>
  0  Recovered.
     The report: .../report/cold-start.html
`;

// ---------------------------------------------------------------------------
// Flags.
// ---------------------------------------------------------------------------

export interface Options {
  dir: string;
  status: boolean;
  json: boolean;
  ending?: "state" | "stateless";
  account?: string;
  regions?: string;
  state?: { where: "local" } | { where: "s3"; bucket: string; prefix: string };
  stateRegion?: string;
  /** A folder deployed more than once, with state in a bucket: a key each, or terraform workspaces under one key. */
  stateLayout?: "keys" | "workspaces";
  bucket?: string;
  bucketRegion?: string;
  /** --records: the store's URL (src/cold-start-records.ts). */
  records?: string;
  logs: string[];
  vars: Record<string, string>;
  varFiles: { folder?: string; file: string }[];
  answers: [string, string][];
  noOpen?: boolean;
  /** Print the lines that undo the guide's edits so far, and do nothing else. */
  undo?: boolean;
  /** On a terminal too: the plain output and exit codes, no screens. */
  plain?: boolean;
  /** With --undo: put each edited file git cannot restore back from behold's copy. */
  restore?: boolean;
  /** No bell when a question comes after a wait of over 20 seconds. */
  noBell?: boolean;
}

/** The index of the `=` that ends a hold's code: the first one outside brackets and quotes. */
function answerSplit(text: string): number {
  let depth = 0;
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quote = !quote;
    else if (!quote && c === "[") depth++;
    else if (!quote && c === "]") depth--;
    else if (!quote && depth === 0 && c === "=") return i;
  }
  return -1;
}

export function parseOptions(argv: string[]): { options: Options } | { usage: string } | { help: true } {
  const o: Options = { dir: ".", status: false, json: false, logs: [], vars: {}, varFiles: [], answers: [] };
  let dirSet = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = a.startsWith("--") ? a.indexOf("=") : -1;
    const name = eq > 0 ? a.slice(0, eq) : a;
    const takes = ["--account", "--regions", "--state", "--state-region", "--state-layout", "--ending", "--bucket", "--bucket-region", "--records", "--log", "--from", "--var", "--var-file", "--answer"];
    let value = "";
    if (takes.includes(name)) {
      if (eq > 0) value = a.slice(eq + 1);
      else {
        const next = argv[i + 1];
        if (next === undefined) return { usage: `${name} needs a value.` };
        value = next;
        i++;
      }
    }
    switch (name) {
      case "-h":
      case "--help":
        return { help: true };
      case "--yes":
      case "-y":
        return { usage: "There is no --yes. Answer each hold with --answer <code>=<choice>; --status --json lists them." };
      case "--status":
        o.status = true;
        break;
      case "--plain":
        o.plain = true;
        break;
      case "--restore":
        o.restore = true;
        break;
      case "--no-bell":
        o.noBell = true;
        break;
      case "--undo":
        o.undo = true;
        o.status = true;
        break;
      case "--json":
        o.json = true;
        break;
      case "--no-open":
        o.noOpen = true;
        break;
      case "--account":
        if (!ACCOUNT.test(value)) return { usage: "--account takes the twelve-digit id of an AWS account." };
        o.account = value;
        break;
      case "--regions":
        if (!value.split(/[\s,]+/).filter(Boolean).every((r) => REGION.test(r))) return { usage: "--regions takes names like us-east-1, separated by commas." };
        o.regions = value.split(/[\s,]+/).filter(Boolean).join(",");
        break;
      case "--state": {
        if (value === "local") o.state = { where: "local" };
        else if (value.startsWith("s3://")) {
          const [bucket = "", ...rest] = value.slice(5).split("/");
          if (!BUCKET.test(bucket)) return { usage: "--state s3://<bucket>/<prefix>: the bucket name is 3 to 63 lowercase letters, digits, dots and hyphens." };
          o.state = { where: "s3", bucket, prefix: rest.join("/").replace(/^\/+|\/+$/g, "") };
        } else return { usage: `--state takes local (a terraform.tfstate in each folder) or s3://<bucket>/<prefix>. ${value} is neither.` };
        break;
      }
      case "--state-region":
        if (!REGION.test(value)) return { usage: "--state-region takes a region like us-east-1." };
        o.stateRegion = value;
        break;
      case "--state-layout":
        if (value !== "keys" && value !== "workspaces") return { usage: "--state-layout is keys (a key each, the default) or workspaces (terraform workspaces under one key)." };
        o.stateLayout = value;
        break;
      case "--ending":
        if (value !== "state" && value !== "stateless") return { usage: "--ending is state or stateless." };
        o.ending = value;
        break;
      case "--bucket":
        if (!BUCKET.test(value.replace(/^s3:\/\//, "").replace(/\/+$/, ""))) return { usage: "--bucket takes a bucket name: 3 to 63 lowercase letters, digits, dots and hyphens." };
        o.bucket = value.replace(/^s3:\/\//, "").replace(/\/+$/, "");
        break;
      case "--bucket-region":
        if (!REGION.test(value)) return { usage: "--bucket-region takes a region like us-east-1." };
        o.bucketRegion = value;
        break;
      case "--records": {
        const p = parseRecordsUrl(value);
        if ("error" in p) return { usage: p.error };
        o.records = recordsUrl(p.store);
        // An S3 store is the records bucket: --bucket is its shorthand.
        if (p.store.kind === "s3") {
          if (o.bucket && o.bucket !== p.store.bucket) return { usage: `--bucket ${o.bucket} and --records ${value} name two buckets. Give one.` };
          o.bucket = p.store.bucket;
          if (p.store.region) o.bucketRegion = p.store.region;
        }
        break;
      }
      case "--from":
      case "--log":
        o.logs.push(value);
        break;
      case "--var": {
        const at = value.indexOf("=");
        const k = at > 0 ? value.slice(0, at) : "";
        if (!VAR_NAME.test(k)) return { usage: "--var takes name=value." };
        o.vars[k] = value.slice(at + 1);
        break;
      }
      case "--var-file": {
        const at = value.indexOf("=");
        const folder = at > 0 ? value.slice(0, at) : undefined;
        const file = (at > 0 ? value.slice(at + 1) : value).replace(/^\.\//, "");
        if (!VAR_FILE.test(file)) return { usage: "--var-file takes [<folder>=]<file>, a file inside the folder." };
        o.varFiles.push({ ...(folder ? { folder } : {}), file });
        break;
      }
      case "--answer": {
        const at = answerSplit(value);
        if (at <= 0 || at === value.length - 1) return { usage: "--answer takes <code>=<choice>." };
        o.answers.push([value.slice(0, at), value.slice(at + 1)]);
        break;
      }
      default:
        if (a.startsWith("-")) return { usage: `${a} is not a flag of behold cold-start.` };
        if (dirSet) return { usage: "Name one directory." };
        o.dir = a;
        dirSet = true;
    }
  }
  return { options: o };
}

// ---------------------------------------------------------------------------
// What a pass decides: one action.
// ---------------------------------------------------------------------------

/** One choice the panel asks of a person, as a terminal asks it. */
export interface Hold {
  code: string;
  /** Worked out from a folder's dry run or plan: dropped once an answer edits that folder's code, and asked again from the fresh one. */
  fromPlan?: boolean;
  /** Its "leave it for me" sets the folder aside for Done to name, even as the last folder with work: the walk goes on to Done. */
  leaveToDone?: boolean;
  /** A secret's answer: the shell line that sets it (`export TF_VAR_x=<value>`). Never part of the command line. */
  exportLine?: string;
  /** Values found for it, each with where (a variable's value): the choices offered, said in --json as candidates. */
  found?: (Found & { pick?: boolean })[];
  /** A value that fixes what the hold is about: --json says it as `fix`. */
  fix?: { var: string; value: string; explains: number };
  /** The found value the evidence points to alone: preselected, and pre-filled in the line to paste. */
  pick?: string;
  /** The unit it is for, when it is for one. */
  unit?: string;
  /** A value's question: every unit its answer is given for (Session.give). */
  units?: Any[];
  /** The question, in one line. */
  text: string;
  /** More lines: a diff, the candidates, the effect. */
  detail?: string[];
  /** One line said under the question on its screen too: the engine's reason a value could not be read back. It is in detail as well. */
  note?: string;
  /** The choices; empty for a free value (then `flag` says how to give it). */
  choices: { value: string; text: string; label?: string; source?: string }[];
  /** How to answer it from the command line. */
  flag: string;
  /** Free text (a value, a name list) rather than one of `choices`. */
  free?: boolean;
  /** A secret: the terminal does not echo it. */
  secret?: boolean;
  /** What [s] does on its screen, when it does more than skip: the answer it applies, and the key's words. */
  skipAs?: { value: string; label: string };
  /** Apply a choice. Answers an error line when the choice is refused. */
  apply?: (choice: string) => Promise<string | undefined>;
  /** The choice the line that answers every question takes, when one is recommended. */
  recommend?: string;
  /** Another way out, such as leaving a folder's open matches out: kept off the line that answers every question. */
  alt?: boolean;
  /** One line of a checklist: printed as a box to tick, answered by the line that answers every question. */
  tick?: boolean;
  /** The engine's own sentence behind the question, kept for --json only. */
  engine?: string;
  /** Folders joined by a read whose records would land in different stores, each with both stores (src/cold-start-records.ts). */
  stores?: StoreSplit[];
  /**
   * The wizard's words, where the printed ones read badly on a screen: the
   * question in one plain sentence (the text and detail go behind `?`), the
   * label of the typed choice, and the form a typed value takes, shown once
   * that choice is picked. A choice's `label` is its words on a screen.
   */
  screen?: {
    ask: string;
    typeLabel?: string;
    typeHint?: string;
    /** Lines under the question (a diff or a list); without them the detail waits behind `?`. */
    body?: string[];
    /** The `a` key that answers this edit for every folder it comes up in, later in the run too: its words. */
    allLabel?: string;
    /** No choice is marked: Enter takes nothing until one is picked. */
    noDefault?: boolean;
  };
}

/** Where the new state goes, in words: a file in the folder, or the bucket. */
function statePlaceWords(s: Session): string {
  const i = s.state.inputs;
  return i.stateWhere === "s3" && i.stateBucket ? `s3://${i.stateBucket}${i.statePrefix ? `/${i.statePrefix}` : ""}` : "a file in the folder";
}

/** Names in a sentence: "a", "a and b", "a, b and c". */
function listWords(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** A hold's code with the repository root named "root" in place of "." (backend.root, match.root.aws_x.y, match.root#prod.aws_x.y). */
export function readableCode(code: string): string {
  return code.replace(/^([a-z][a-z-]*)\.\.(?=\.|#|$)/, "$1.root");
}

/** A hold as it is printed and answered: its code readable, and its flag with it. */
function readableHold(h: Hold): Hold {
  const code = readableCode(h.code);
  if (code === h.code) return h;
  h.flag = h.flag.split(`${h.code}=`).join(`${code}=`);
  h.code = code;
  return h;
}

/** A unit's key as the person names it: the repository root by its directory name. */
function unitName(s: { units(): Any[] }, key: string): string {
  return (s.units().find((u: Any) => u.key === key) || {}).label || key;
}

/** One argument as a person pastes it into bash or zsh (web/cold-start-steps.js shellWord). */
export const shellWord: (w: string) => string = G_shellWord;

/** The flag that answers one hold with one choice, safe to paste. */
export function answerFlag(code: string, choice: string): string {
  return `--answer ${shellWord(`${code}=${choice}`)}`;
}

/** The flag that gives one value, safe to paste. */
export function varFlag(name: string, value = "<value>"): string {
  return `--var ${shellWord(`${name}=${value}`)}`;
}

type Unit = Any;

type Action =
  | { kind: "run"; run: RunId; unit?: Unit; extra?: Record<string, string> }
  /** Matches read only the listing: the panel runs up to four at once, a folder's deployments one after another. */
  | { kind: "pairs"; units: Unit[] }
  | { kind: "hold"; holds: Hold[]; note?: string[] }
  | { kind: "apply"; unit?: Unit; command: string; text: string[]; offer?: Offer; oldBackend?: { line: string; steps: string[] }; aside?: boolean }
  /** `end`: the walk's own stop at its end (Choose or Done not complete), with no other folder's work left. */
  /** `chosen`: the person left it for themselves where nothing else goes on, so the wizard stops on it. */
  /** `install`: the stop names a tool to install; stopping is the marked choice, since checking again finds it only once it is on PATH. */
  | { kind: "fix"; text: string[]; lines?: string[]; unit?: Unit; aside?: boolean; end?: boolean; chosen?: boolean; install?: boolean }
  | { kind: "failed"; text: string[]; tail?: string[]; lines?: string[]; unit?: Unit; run?: RunId }
  | { kind: "usage"; text: string[]; lines?: string[]; after?: string[]; need?: Need }
  | { kind: "recovered"; text: string[]; after?: string[]; listings?: Listings };

/** The two listings as the JSON carries them (listingsReading): each list by address or name. */
export interface Listings {
  differ: boolean;
  created: string[];
  deleted: string[];
  changed: string[];
  platform: string[];
  /** The objects a listing marks as made by the platform itself, created, deleted or changed between the two listings: never someone else's. */
  platformMade: string[];
}

/**
 * An apply the wizard may offer to run at the person's keypress, decided
 * from the saved plan's own counts: imports only (Enter runs it), changes in
 * place or a tagging write (the typed word yes runs it). A plan that adds or
 * destroys, or one not read, has no offer: its line is handed over.
 */
export interface Offer {
  kind: "imports" | "changes" | "tags";
  /** The printed line, run as it is, from the repository root. */
  line: string;
  /** The one sentence of what it changes. */
  effect: string;
  /** The saved plan it applies, and when it was read: a plan file written since is planned again. */
  planFile?: string;
  readAt?: number;
  unit?: Unit;
  /** The run that made the saved plan, and plans it again: terraform's plan, or the tool's own plan of a tagged folder. */
  planRun?: "tfplan" | "outputsplan";
}

/** The saved plan of a folder whose plan the wizard only reads (its state is back, or the plan is blocked): it goes as soon as the wizard has read it. */
function dropReadPlan(s: Session, u: Unit): void {
  const f = s.wizard && u.data ? (u.data as Any).planFile : "";
  if (f) dropHeldPlan(f);
}

/** The offer for a saved plan, from its counts: none for an add, a destroy, or counts not read. */
export function planOffer(p: Any, line: string, planFile: string, readAt: number, unit: Unit): Offer | undefined {
  const c = p && p.counts;
  if (!c || !planFile || typeof c.add !== "number" || typeof c.change !== "number" || typeof c.destroy !== "number") return undefined;
  if (c.add || c.destroy) return undefined;
  // Import-only also when every update is one the engine says the apply records in state with no provider call; behold's own reading never counts here.
  if (c.change && p.allQuiet) return { kind: "imports", line, effect: `This writes the state file and calls no provider. ${p.quietLine}`, planFile, readAt, unit };
  if (c.change) {
    // Every resource the apply changes is named: the plan's changes, and a secret the person chose to overwrite.
    // The count is of the names: an update that changes no value is said apart, neither counted nor named.
    const names: string[] = G.applyNames(p);
    // Every update keeps its values, and the provider's update still runs: the person's apply at a typed yes, said so.
    const unnamed: string[] = G.unnamedUpdates(p);
    const rest = [G.unnamedLine(unnamed), p.quietLine].filter(Boolean).join(" ");
    if (!names.length && ((p.quiet || []).length || unnamed.length)) return { kind: "changes", line, effect: `This writes the state. ${rest}`, planFile, readAt, unit };
    const n = names.length || c.change;
    return { kind: "changes", line, effect: `This writes the state. It also changes ${n} resource${n === 1 ? "" : "s"} in your ${G.nouns().scope}${names.length ? `: ${names.join(", ")}` : ""}.${unnamed.length ? ` ${G.unnamedLine(unnamed)}` : ""}`, planFile, readAt, unit };
  }
  return { kind: "imports", line, effect: `This writes the state file. Nothing in your ${G.nouns().scope} changes.`, planFile, readAt, unit };
}

/** What a usage stop needs, for the wizard to ask it on a screen. */
export type Need = { what: "regions"; default?: string } | { what: "state" } | { what: "bucket" } | { what: "credentials" } | { what: "account"; account: string } | VarNeed | EnvNeed;

/** A write that stopped: its words, the print of the inputs it ran on, when, and the objects the engine named as failed. */
export interface Stuck {
  kind: "tags" | "apply";
  text: string[];
  print: string;
  at: number;
  failed?: string[];
}

/** The counts of one tagging write, from the engine's summary line. */
export interface ApproveCounts {
  stamped: number;
  already: number;
  failed: number;
  /** The pairs it set out to tag. */
  total: number;
  failedAddresses: string[];
  /** The addresses the write left carrying their tags: stamped now, or stamped already. */
  stampedAddresses?: string[];
}

/** The counts the engine's summary gives: "N resource(s) stamped, M already stamped, ..., K failed", with "P pair(s): ... T to tag". */
export function approveCounts(lines: readonly string[]): ApproveCounts | undefined {
  const st = lines.map((l) => /^\s*(\d+) resource\(s\) stamped, (\d+) already stamped\b.*?\b(\d+) failed\b/.exec(l)).find(Boolean);
  if (!st) return undefined;
  const pairs = lines.map((l) => /^\s*\d+ pair\(s\): .*?\b(\d+) to tag\b/.exec(l)).find(Boolean);
  const [stamped, already, failed] = [Number(st[1]), Number(st[2]), Number(st[3])];
  return { stamped, already, failed, total: pairs ? Math.max(Number(pairs[1]), stamped + already + failed) : stamped + already + failed, failedAddresses: [] };
}

/** The addresses the engine's approve log names FAILED: each entry's header line, then its `-approve: FAILED:` line. */
export function failedAddresses(lines: readonly string[]): string[] {
  return approveOutcome(lines, /^\s*-approve: FAILED: /);
}

/** The addresses a tagging write left carrying their tags: its STAMPED and ALREADY_STAMPED lines, each under its address. */
export function stampedAddresses(lines: readonly string[]): string[] {
  return approveOutcome(lines, /^\s*-approve: (?:STAMPED|ALREADY_STAMPED)\b/);
}

/** The addresses whose -approve line matches `outcome`, each under its address line. */
function approveOutcome(lines: readonly string[], outcome: RegExp): string[] {
  const out: string[] = [];
  let at = "";
  for (const l of lines) {
    const head = /^ {2}(\S+)\s{2,}\S+\s+id: /.exec(l);
    if (head) at = head[1]!;
    else if (outcome.test(l) && at && !out.includes(at)) out.push(at);
  }
  return out;
}

/** The addresses an apply's errors name: terraform's "with <address>," line under each error. */
export function failedApplies(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const m = /^[\s│|]*with ((?:module\.[A-Za-z0-9_-]+(?:\[[^\]]*\])?\.)*(?:data\.)?[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\[[^\]]*\])?),?\s*$/.exec(l);
    if (m && !m[1]!.startsWith("data.") && !out.includes(m[1]!)) out.push(m[1]!);
  }
  return out;
}

/** "5 of 6 tagged, 1 failed": a tagging write that left something untagged, or undefined when it tagged everything. */
export function partialWords(c: ApproveCounts | undefined): string | undefined {
  if (!c) return undefined;
  const tagged = c.stamped + c.already;
  if (!c.failed && tagged >= c.total) return undefined;
  return `${tagged} of ${c.total} tagged${c.failed ? `, ${c.failed} failed` : ""}`;
}

export interface Outcome {
  /** The work stopped on a stop key or a signal: no result of its own. */
  stopped?: boolean;
  exit: number;
  kind: "recovered" | "failed" | "usage" | "apply" | "hold" | "fix" | "pending";
  text: string[];
  command?: string;
  lines?: string[];
  tail?: string[];
  unit?: string;
  run?: RunId;
  holds?: Hold[];
  /** Lines under the holds: what waits for them. */
  note?: string[];
  /** Lines printed after `lines`. */
  after?: string[];
  /** The first line in place of the kind's own: at the end, the report's status when it is not "Recovered.". */
  head?: string;
  report?: string;
  /** At the end: the two listings' differences, by address or name. */
  listings?: Listings;
  /** A usage stop's need, for the wizard. */
  need?: Need;
  /** An apply the wizard may offer to run. */
  offer?: Offer;
  /** The folder of this apply may be set aside with s in the wizard, while the other folders go on. */
  aside?: boolean;
  /** The person left this stop for themselves and nothing else goes on: the wizard ends on it. */
  chosen?: boolean;
  /** The stop names a tool to install: stopping is the marked choice. */
  install?: boolean;
  /** At the first apply: the old backend's one line, and its steps behind `?`. */
  oldBackend?: { line: string; steps: string[] };
  /** The wizard: the person pressed q. */
  quit?: boolean;
  /** The wizard: every question of the stop was skipped. */
  skipped?: boolean;
}

// ---------------------------------------------------------------------------
// The session: the app, the facts the panel reads, and what the panel keeps.
// ---------------------------------------------------------------------------

export interface ColdStartCliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Whether stdin is a terminal a person types in. Never prompt otherwise. */
  isTTY: boolean;
  env: NodeJS.ProcessEnv;
  /** The platform whether a browser can open is decided for: this machine's unless a test pins it. */
  platform?: NodeJS.Platform;
  /** The runner's stand-ins, as `createApp`'s `coldStartRun` takes them (tests). */
  coldStartRun?: Partial<RunnerDeps>;
  /** Answer a request in front of the app (tests stand in for the graph pane here). */
  intercept?: (path: string, init?: RequestInit) => Promise<Response | undefined> | Response | undefined;
  /** Write the recovery report; answers its path. Default: `behold export --cold-start` into behold's cache. */
  report?: (projectDir: string, outDir: string, ending: "state" | "stateless", values?: ValueRow[], checkFirst?: Record<string, string[]>) => Promise<string>;
  pollMs?: number;
  now?: () => number;
  /** stdout is a terminal: only then does the command open behold. */
  stdoutTTY?: boolean;
  /** Serve and open the page (tests stand in here). Default: src/cold-start-open.ts. */
  openPage?: PageOpener;
  /** How this process was started, as a line that starts it again (invokedAs). Default "behold". */
  invoked?: string;
  /** A terminal a person answers screens on: stdin and stdout are terminals. Then, without --plain, --json, --status, --undo or --answer, the command is a wizard. */
  term?: Term;
  /** Open an address with the system's opener (tests stand in). */
  openUrl?: (url: string) => void;
  /** Stop the serve the wizard started (tests stand in). */
  stopServe?: (pid: number) => void;
  /** In the image: whether behold's serve of the project answers on the published port (listening), or would once v starts it (reachable). Default: the serve registry and a look at the port. */
  imageServe?: (projectDir: string) => Promise<{ listening: boolean; reachable: boolean }>;
  /** Put a line on the clipboard; answers whether it went (tests stand in). */
  copy?: (text: string) => boolean;
  /** The engine's path and the version it reports ("" for a local build), or undefined when none is in place (tests stand in). */
  engineVersion?: (env: NodeJS.ProcessEnv) => { path: string; version: string; from?: "CHOUDOUFU_BIN" | "path" | "installed" } | undefined;
  /** Whether the engine reads a pairs line that names its id by value_from. Default: its live-import help says so. */
  engineValueFrom?: (env: NodeJS.ProcessEnv) => boolean;
  /** Whether a serve behold started still runs (tests stand in). */
  alive?: (pid: number) => boolean;
  /** What the environment implies for a scope variable: the active project, the default subscription, the account (tests stand in). */
  scopeValue?: (kind: ScopeKind, env: NodeJS.ProcessEnv) => { value: string; source: string } | undefined;
  /** Every scope of a kind the signed-in tool can use (az account list, gcloud projects list): read-only; tests stand in. */
  scopeList?: (kind: ScopeKind, env: NodeJS.ProcessEnv) => { value: string; name: string }[];
  /** The recovery lock's view of processes (tests stand in). */
  lock?: LockDeps;
  /** A read-only `aws` call for the pickers' lists: buckets, regions (tests stand in). */
  aws?: AwsCall;
  /** Run an apply line the person said yes to, in the wizard only: each output line to onLine; answers the exit status (tests stand in). */
  runLine?: (line: string, cwd: string, env: NodeJS.ProcessEnv, onLine: (l: string) => void) => Promise<number>;
}

/**
 * The command that starts behold again, the way this process was started:
 * `npx @intentius/behold` through npx, `behold` when the bin on PATH is this
 * one, else `node <path>`. Every line the command prints starts with it.
 */
export function invokedAs(env: NodeJS.ProcessEnv, argv: readonly string[], onPath: (name: string) => string | undefined = (n) => whichOn(env, n)): string {
  // A wrapper or a container alias names itself.
  if (env.BEHOLD_INVOKED_AS && env.BEHOLD_INVOKED_AS.trim()) return env.BEHOLD_INVOKED_AS.trim();
  const script = argv[1] ?? "";
  if (/[\\/]_npx[\\/]/.test(script) || env.npm_command === "exec" || /[\\/]_npx[\\/]/.test(env.npm_execpath ?? "")) return "npx @intentius/behold";
  const real = (f: string) => {
    try {
      return realpathSync(f);
    } catch {
      return f;
    }
  };
  const bin = onPath("behold");
  if (bin && script && real(bin) === real(script)) return "behold";
  return script ? `node ${shellWord(script)}` : "behold";
}

/**
 * The rule: the engine runs when its version is at least the one this behold
 * was built with (ENGINE_VERSION); a later one runs, and says so once. An
 * older one stops before any run. A local build reports no version: it runs,
 * said once.
 */
export function engineVersionWords(found: string, path: string, want: string, from?: "CHOUDOUFU_BIN" | "path" | "installed"): { line?: string; bar?: string } {
  const parts = (v: string) => v.replace(/^v/, "").split(/[.-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  if (!found) return { line: `The engine at ${path} reports no version (a local build). This behold expects ${want} or later.` };
  const [a, b] = [parts(found), parts(want)];
  const cmp = a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
  if (cmp === 0) return {};
  if (cmp > 0) return { line: `The engine at ${path} is ${found}. This behold expects ${want} or later, so it runs.` };
  const how = from === "CHOUDOUFU_BIN" ? ` CHOUDOUFU_BIN names it. Put ${want} or later in its place, or unset CHOUDOUFU_BIN to use behold's own.`
    : from === "path" ? ` It is the first choudoufu on PATH, and behold has none of its own installed. Put ${want} or later on PATH ahead of it, or point CHOUDOUFU_BIN at one.`
    : from === "installed" ? ` It is the engine behold installed. Install ${want} again.` : ` Put ${want} or later in its place.`;
  return { line: `The engine at ${path} is ${found}. This behold needs ${want} or later.`, bar: `The engine at ${path} is ${found}, older than the ${want} this behold needs.${how} Then run behold cold-start again.` };
}

/** The engine in place and the version it reports, from `version -json`. */
function defaultEngineVersion(env: NodeJS.ProcessEnv): { path: string; version: string; from?: "CHOUDOUFU_BIN" | "path" | "installed" } | undefined {
  const e = findEngine(env);
  if (!e) return undefined;
  const r = spawnSync(e.path, ["version", "-json"], { encoding: "utf8", env, timeout: 15_000 });
  try {
    const v = JSON.parse(r.stdout || "{}") as { choudoufu_version?: string };
    return { path: e.path, version: String(v.choudoufu_version ?? ""), from: e.from };
  } catch {
    return { path: e.path, version: "", from: e.from };
  }
}

/**
 * A pairs line written before behold named secret values by reference: its id
 * is a generated secret's value, in clear in the file. Said once per line, with
 * the rewrite offered: the value moves into this process's memory, and the
 * line names it as env:<NAME>. Nothing is migrated unasked.
 */
function literalSecretHold(s: Session, r: Any, u: Unit): Hold | undefined {
  if (!s.engineValueFrom()) return undefined;
  const name = (r.unit && r.unit.data && r.unit.data.pairs) || (r.deployment ? `${r.deployment}.pairs.jsonl` : "pairs.jsonl");
  const file = join(s.project, r.dir, name);
  const asked = new Set(s.kept.byRefAsked ?? []);
  for (const l of readFileSafeCli(file).split("\n")) {
    let v: Any;
    try {
      v = JSON.parse(l);
    } catch {
      continue;
    }
    if (!v || typeof v.address !== "string" || typeof v.id !== "string" || !v.id || v.value_from !== undefined) continue;
    const type = v.address.replace(/^(module\.[^.]+(\[[^\]]*\])?\.)*/, "").split(".")[0];
    if (!G.SECRET_TYPES.has(type) || asked.has(`${r.key} ${v.address}`)) continue;
    const address: string = v.address;
    const envName = pairValueName(address);
    const rel = join(r.dir, name);
    const code = `byref.${r.key}.${address}`;
    const ask = `${rel} holds the value of ${address} as its id, in clear.`;
    const body = [`behold can rewrite that line to name the value by reference (value_from env:${envName}): the value moves out of the file into this run's memory, and the engine gets it in its run's environment. A later run of behold asks for it again.`];
    const said = () => {
      s.kept.byRefAsked = [...new Set([...(s.kept.byRefAsked ?? []), `${r.key} ${address}`])];
      s.save();
    };
    return {
      code,
      unit: r.key,
      text: `${ask} ${body[0]}`,
      detail: body,
      screen: { ask, body },
      choices: [
        { value: "rewrite", text: "Rewrite the line by reference (recommended)", label: "rewrite the line by reference (recommended)" },
        { value: "keep", text: "Keep the line as it is", label: "keep the line as it is" },
      ],
      recommend: "rewrite",
      flag: answerFlag(code, "rewrite|keep"),
      apply: async (answer: string) => {
        if (answer === "keep") {
          said();
          return undefined;
        }
        if (answer !== "rewrite") return `${answer} is not a choice here.`;
        s.pairValues.set(r.key, { ...(s.pairValues.get(r.key) ?? {}), [envName]: v.id });
        const line = JSON.stringify({ address, value_from: `env:${envName}`, from: "hand" });
        const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line, replace: true, ...(r.deployment ? { deployment: r.deployment } : {}) });
        if (res.status !== 200) return res.body.error || "The line was not rewritten.";
        said();
        s.tried.delete(`dryrun@${r.key}`);
        s.pairsMovedAt.set(r.key, new Date(s.now()).toISOString());
        s.dirty.set(r.key, u);
        return undefined;
      },
    } as Hold;
  }
  return undefined;
}

/** Whether the engine's live-import help names value_from: an engine that reads a secret id by reference. */
function defaultEngineValueFrom(env: NodeJS.ProcessEnv): boolean {
  const e = findEngine(env);
  if (!e) return false;
  const r = spawnSync(e.path, ["live-import", "-help"], { encoding: "utf8", env, timeout: 15_000 });
  return /\bvalue_from\b/.test(`${r.stdout || ""}${r.stderr || ""}`);
}

/** The ids old state files held for an address: each instance's id attribute. */
export function oldStateIds(files: string[], address: string): string[] {
  const out = new Set<string>();
  for (const f of files) {
    let doc: Any;
    try {
      doc = JSON.parse(readFileSync(f, "utf8"));
    } catch {
      continue;
    }
    for (const res of (doc && Array.isArray(doc.resources) && doc.resources) || []) {
      if (!res || res.mode !== "managed") continue;
      const base = `${res.module ? `${res.module}.` : ""}${res.type}.${res.name}`;
      for (const inst of res.instances || []) {
        const k = inst && inst.index_key;
        const at = k === undefined || k === null ? base : `${base}[${typeof k === "string" ? JSON.stringify(k) : k}]`;
        const id = inst && inst.attributes && inst.attributes.id;
        if (at === address && typeof id === "string" && id) out.add(id);
      }
    }
  }
  return [...out].slice(0, 5);
}

/** What this shell already implies for a scope: an environment variable first, else the tool's own default, read-only. */
export function defaultScopeValue(kind: ScopeKind, env: NodeJS.ProcessEnv): { value: string; source: string } | undefined {
  const tool = (cmd: string, args: string[]): string => {
    try {
      const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 8000, env });
      return r.status === 0 ? String(r.stdout || "").trim().split("\n")[0]!.trim() : "";
    } catch {
      return "";
    }
  };
  const envFirst = SCOPE_ENV[kind].find((k) => env[k]);
  if (envFirst) return { value: String(env[envFirst]), source: `the ${envFirst} variable in this shell` };
  const t = SCOPE_TOOL[kind];
  if (!t) return undefined;
  const v = tool(t.cmd, t.args);
  return v && v !== "(unset)" ? { value: v, source: t.source } : undefined;
}

/** Every scope of a kind the signed-in tool lists, read-only. Empty when the tool is missing or signed out. */
export function defaultScopeList(kind: ScopeKind, env: NodeJS.ProcessEnv): { value: string; name: string }[] {
  const run = (cmd: string, args: string[]): unknown => {
    try {
      const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 20_000, env });
      return r.status === 0 ? JSON.parse(String(r.stdout || "null")) : null;
    } catch {
      return null;
    }
  };
  const rows = (v: unknown, id: string, name: string) => (Array.isArray(v) ? v.filter((x) => x && typeof x[id] === "string").map((x) => ({ value: String(x[id]), name: typeof x[name] === "string" ? x[name] : "" })) : []);
  if (kind === "subscription") return rows(run("az", ["account", "list", "--query", "[?state=='Enabled']", "-o", "json"]), "id", "name");
  if (kind === "project") return rows(run("gcloud", ["projects", "list", "--format=json(projectId,name)"]), "projectId", "name");
  return [];
}

/** The scope kind each provider's scope variable in the shell holds. Data. */
const ENV_SCOPE: Record<string, ScopeKind> = { ARM_SUBSCRIPTION_ID: "subscription", GOOGLE_PROJECT: "project", GOOGLE_CLOUD_PROJECT: "project", CLOUDSDK_CORE_PROJECT: "project", CLOUDFLARE_ACCOUNT_ID: "cloudflare account" };

/** Where a shell names each scope: its environment variables, then its tool's default. Data. */
const SCOPE_ENV: Record<ScopeKind, string[]> = { project: ["GOOGLE_CLOUD_PROJECT", "CLOUDSDK_CORE_PROJECT", "GOOGLE_PROJECT"], subscription: ["ARM_SUBSCRIPTION_ID"], account: [], "cloudflare account": ["CLOUDFLARE_ACCOUNT_ID"] };
const SCOPE_TOOL: Partial<Record<ScopeKind, { cmd: string; args: string[]; source: string }>> = {
  project: { cmd: "gcloud", args: ["config", "get-value", "project"], source: "the active gcloud project" },
  subscription: { cmd: "az", args: ["account", "show", "--query", "id", "-o", "tsv"], source: "the az default subscription" },
  account: { cmd: "aws", args: ["sts", "get-caller-identity", "--query", "Account", "--output", "text"], source: "the AWS account of your credentials" },
};

/** A usage stop's first line: a setting in this shell when what it needs is an environment variable or a sign-in, else a flag. */
export function needsWhat(out: { text: string[]; lines?: string[]; need?: { what: string } }): string {
  const all = [...out.text, ...(out.lines ?? [])].join("\n");
  if ((out.need && out.need.what === "credentials") || /\bexport [A-Z][A-Z0-9_]{2,}=|\bin this shell\b|\benvironment variable\b/.test(all)) return "Needs a setting in this shell.";
  return "Needs a flag.";
}

/** The CI logs given, without the old state files given beside them. */
/** A file's first bytes, or "". */
function readHead(file: string): string {
  try {
    return readFileSync(file, "utf8").slice(0, 64);
  } catch {
    return "";
  }
}

function ciLogs(s: Session): string[] {
  return s.kept.logs.filter((f) => !/\.tfstate(\.backup)?$/.test(f));
}

/** The ids terraform printed for an address in these logs: refresh, import and create lines. */
export function logIds(logs: string[], address: string): string[] {
  return logIdsAt(logs, address).map((x) => x.id);
}

/** Each id a CI log prints for this very address, with the file and line that print it: the source a question names. */
export function logIdsAt(logs: string[], address: string): { id: string; at: string }[] {
  const out = new Map<string, string>();
  const esc = address.replace(/[.[\]"()*+?^$|\\{}]/g, "\\$&");
  const re = new RegExp(`^\\s*${esc}: (?:Refreshing state\\.\\.\\.|Creation complete[^\\[]*|Import prepared!?|Importing from ID)\\s*\\[id=([^\\]]+)\\]`, "gm");
  for (const f of logs) {
    let text = "";
    try {
      text = readFileSync(f, "utf8").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
    } catch {
      continue;
    }
    for (const m of text.matchAll(re)) if (!out.has(m[1]!)) out.set(m[1]!, `${basename(f)}:${text.slice(0, m.index + m[0].length - m[0].trimStart().length).split("\n").length}`);
  }
  return [...out].slice(0, 5).map(([id, at]) => ({ id, at }));
}

/** Copy each .tf, .tf.json and variables file of these folders into `to`, once: a copy already there is the file as behold first saw it. */
export function keepFirstCopies(project: string, dirs: string[], to: string, written: Set<string> = new Set()): void {
  for (const d of new Set(dirs)) {
    let names: string[] = [];
    try {
      names = readdirSync(join(project, d)).filter((f) => /\.(tf|tf\.json|tfvars|tfvars\.json)$/.test(f));
    } catch {
      continue;
    }
    for (const f of names) {
      const target = join(to, d, f);
      // A file behold already wrote is no longer as it was: no copy is made of it now.
      if (existsSync(target) || written.has(d === "." ? f : `${d}/${f}`)) continue;
      try {
        mkdirSync(join(to, d), { recursive: true, mode: 0o700 });
        writeFileSync(target, readFileSync(join(project, d, f)), { mode: 0o600 });
      } catch {
        // a copy is a convenience: the edit itself never waits on it
      }
    }
  }
}

/** The first file of this name on PATH. */
function whichOn(env: NodeJS.ProcessEnv, name: string): string | undefined {
  for (const d of String(env.PATH ?? "").split(":").filter(Boolean)) {
    const f = join(d, name);
    if (existsSync(f)) return f;
  }
  return undefined;
}

/** What this command keeps beside the panel's stored form. */
interface Kept {
  /** Tag-only matches the person confirmed, and the ones they said no to, by "<unit>|<address>". */
  confirmed?: Record<string, string>;
  confirmNo?: Record<string, string>;
  /** A state place the person typed yes to writing over, by unit key. */
  overwrite?: Record<string, string>;
  /** Where each variable's value came from, by name: "from the workspace name network-prod", "typed". Never the value of a secret. */
  valueSources?: Record<string, string>;
  /** A value kept after the live-name check asked about it, by name: not asked again while it is the value. */
  valueChecked?: Record<string, string>;
  /** What the code's hosted backend block named, kept once seen. */
  oldHost?: string;
  /** The person said the old backend can no longer run terraform on these folders (new backend). */
  oldBackendOff?: boolean;
  /** The folder of working files was named once. */
  cacheSaid?: boolean;
  /** The names of the values given with --var or typed: never their values. */
  varNames: string[];
  /** Variables whose value is read back from the cloud on each run of this command, never kept. */
  readBack: Record<string, string>;
  /** Secret variables whose holder's read gives no value, by name: "<address>.<argument>". */
  noRead?: Record<string, string>;
  /** Of those, the ones kept live by an ignore of the argument: runs pass them empty, and the apply leaves the live secret as it is. */
  keptLive?: string[];
  /**
   * Secret variables the recovery goes on without: no value given, every use a
   * resource argument ("<address>.<argument>"). Runs pass them empty, and the
   * plan asks to keep the live value where each is used.
   */
  without?: Record<string, string[]>;
  /** Per secret variable, the live resource its value was read from: where the value lives, never the value. */
  holders?: Record<string, string>;
  logs: string[];
  logsRead: Record<string, string[]>;
  /** The approve line shown per unit (move to a new backend), to look for its markers after it. */
  shown: Record<string, string>;
  /** When the choices were last sent to or taken from the guide record. */
  sharedAt?: string;
  /** The values given with --var or typed whose variable no code marks sensitive: the next run reuses them. */
  values: Record<string, string>;
  /** Variables a check or the code calls sensitive: their values are never kept. */
  secretNames: string[];
  /** Per unit, the open matches answered out: left out of the imports. */
  matchOut: Record<string, string[]>;
  /** Pairs lines holding a secret value as their id that the wizard has said so of, as "<unit> <address>": said once. */
  byRefAsked?: string[];
  /** Per unit, the adds of its plan the person chose to match now: each is asked at Match until a pairs line names it or it is left out. */
  matchNow?: Record<string, string[]>;
  /** Per unit, the resources whose Match question was asked again by "match it now" and answered "leave it out": not offered for matching again. */
  matchDeclined?: Record<string, string[]>;
  /** Per unit, a tagging write or an apply the wizard ran that failed or was refused: its stop, for the inputs it ran on. A restart keeps it, so the same write is never offered again unchanged. */
  stuck?: Record<string, Stuck>;
  /** Per unit, the counts of the engine's last tagging write: a deployment is tagged only when nothing failed and nothing was left unstamped. */
  approved?: Record<string, ApproveCounts>;
  /** Folders on a backend of their own whose state the person said is not the lost one: kept as they are. */
  backendKept?: string[];
  /** Kinds of edit the person said yes to in every folder: a later run writes them as they come up. */
  always?: string[];
  /**
   * Plain variables (no code or check calls them sensitive) read back from the
   * live resource of their folder that holds them, per variable: the folder,
   * a hash of its pairs file when read, and the value with its resource or the
   * engine's reason. Read again once the pairs file changes; --status reads
   * only this.
   */
  plainRead?: Record<string, PlainRead>;
  /** Secrets the person chose to read back from the live text that holds them: the choice, never the value. Each run reads them again. */
  siteRead?: Record<string, { dir: string; address: string; deployment: string }>;
  /** Units whose own <deployment>.tfbackend the person keeps as it is. */
  backendFileKept?: string[];
  /** Per "<folder>|<read address>", the folder the person said a read names, or "" for one outside this repository. */
  readUpstream?: Record<string, string>;
  /** Units whose tfvars offer at Done was answered: written or left. */
  tfvarsAnswered?: string[];
  /** Each keep that wrote an ignore: the file to put it back from if the update survives it ("unit|address" to the copy in the cache). */
  keptIgnores?: Record<string, string>;
  /** Each scope variable's value picked from the signed-in tool's list: a scope id, never a secret. */
  scopes?: Record<string, string>;
  /** Per unit, the pairing run that last succeeded and the hash of the values it read ({@link pairReadPrint}). Never a value. */
  pairRead?: Record<string, { runId: string; print: string }>;
  /** The shell settings this recovery answered (a sign-in's scope, say): names only. */
  envSet?: string[];
  /** Of envSet, the ones behold took from a signed-in tool, with where from: "from your az sign-in". */
  envFrom?: Record<string, string>;
  /** Per unit, the addresses open at Match when the folder's open matches were left out: the leave-out stands for those. */
  leftOutAt?: Record<string, string[]>;
  /** Per folder, when its read of another folder's state moved onto that folder's published outputs: it is matched again after. */
  repointed?: Record<string, string>;
  /** The folders, or deployments of a folder deployed more than once, set aside in the wizard: each with the print of its folder's files when set aside. A change to them, or the walk coming back to it, ends it. */
  aside?: Record<string, string>;
  /** The folders that wait (held back) and that the person set aside, each with the print of its files then: Done names them. A change to them ends it. */
  heldAside?: Record<string, string>;
  /** The units set aside that the person left set aside at the walk's end, each with its print then: Done names them. */
  asideDone?: Record<string, string>;
  /** The units the person set aside (not skipped questions): they stay aside until picked again or their own inputs change. */
  asideHeld?: string[];
  /** Per unit set aside at a question whose folder waits whole, the sentence Done says for it: its matched resources and why they wait. */
  asideWhy?: Record<string, string>;
  /** Per pairs file (project-relative), the lines taken out because their block left the code: each goes back once its block is back. */
  pairsOut?: Record<string, string[]>;
  /** Per variable answered at a question, the units it was asked for: a deployment of a folder deployed more than once takes it only when it is one of them. A --var answers every unit. */
  valueUnits?: Record<string, string[]>;
  /** Per deployment of a folder deployed more than once, the plain values answered for it alone. */
  unitValues?: Record<string, Record<string, string>>;
  /**
   * The recovery's end as Done said it, with the print of each unit's plan
   * inputs after Done's own writes: --status in any later process says the
   * same while no print moved.
   */
  finished?: { prints: Record<string, string>; exit: number; head?: string; text: string[]; after?: string[]; report?: string; listings?: Listings };
}

const FOLDER_FILE = /\.(tf|tfvars|tfvars\.json|tfstate)$/;

/**
 * Every file of the repository that a read of it can see, by path, size and
 * change time: the same answer means nothing changed. Skips .git,
 * node_modules and terraform's provider binaries; anything it cannot read
 * makes the answer unique, so the caller reads again.
 */
export function projectPrint(dir: string): string {
  const parts: string[] = [];
  const walk = (rel: string, depth: number) => {
    let names: string[];
    try {
      names = readdirSync(join(dir, rel)).sort();
    } catch {
      parts.push(`?${rel}:${Math.random()}`);
      return;
    }
    for (const n of names) {
      if (n === ".git" || n === "node_modules" || (n === "providers" && rel.endsWith(".terraform"))) continue;
      const r = rel ? `${rel}/${n}` : n;
      try {
        const st = statSync(join(dir, r));
        if (st.isDirectory()) {
          if (depth < 12) walk(r, depth + 1);
          else parts.push(`?${r}:${Math.random()}`);
        } else parts.push(`${r}:${st.size}:${st.mtimeMs}`);
      } catch {
        parts.push(`?${r}:${Math.random()}`);
      }
    }
  };
  walk("", 0);
  return parts.join("\n");
}

/** Whether a person edited a unit's folder code since a run: by content when the run kept its hash. behold's own files never count. */
function codeStale(s: Session, r: Any, rec: Any): boolean {
  if (!rec) return false;
  return codeEditedAfter(join(s.project, r.dir), rec.endedAt ?? rec.startedAt, rec.codeSha, createdIn((s.F.written as Any[]) || [], r.dir));
}

/**
 * Whether a unit's plan is of other inputs than a plan would get now: the
 * person's files, behold's own writes for this deployment, and the answers a
 * plan run of this session is handed, worked out as the runner does.
 */
function planInputsChanged(s: Session, u: Unit, rec: Any): boolean {
  if (!rec) return false;
  const dir = join(s.project, u.dir);
  const answers = planAnswers(s.io.coldStartRun?.env ?? s.io.env, dir, parseInputs(s.inputs(u), s.project).inputs);
  return planInputsStale(dir, u.deployment || "", rec, createdIn((s.F.written as Any[]) || [], u.dir), answers);
}

/** When a unit's own local state file last changed: an apply of that deployment, never another's. */
function stateTime(dir: string, deployment: string): number {
  let t = 0;
  try {
    for (const n of readdirSync(dir)) {
      if (!n.endsWith(".tfstate") || (deployment ? !n.split(".").includes(deployment) : n !== "terraform.tfstate")) continue;
      try {
        t = Math.max(t, statSync(join(dir, n)).mtimeMs);
      } catch {
        // gone
      }
    }
  } catch {
    // no folder
  }
  return t;
}

/** The newest change time of the files that decide a folder's plan: its code, its values, its local state. */
function folderTime(dir: string): number {
  let t = 0;
  try {
    for (const n of readdirSync(dir)) {
      if (!FOLDER_FILE.test(n)) continue;
      try {
        t = Math.max(t, statSync(join(dir, n)).mtimeMs);
      } catch {
        // gone
      }
    }
  } catch {
    // no folder
  }
  return t;
}

const at = (iso: string | undefined | null): number => (iso ? Date.parse(iso) : 0);

/** The words of the time line, per run. */
const ESTIMATE_VERBS: Partial<Record<RunId, string>> = { list: "Listing the account", relist: "Listing the account again", pair: "Matching", tfinit: "Running terraform init in", tfplan: "Planning", imports: "Writing the imports file of" };
/** What a step takes on a typical estate, for a step that has not run here yet. */
const ESTIMATE_MS: Partial<Record<RunId, number>> = { list: 10_000, relist: 10_000, pair: 25_000, tfinit: 8_000, tfplan: 8_000, imports: 5_000 };
const secs = (ms: number) => (ms < 1000 ? "under a second" : ms < 90_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60000)} min`);

class Session {
  /** The wizard: a person answers screens, and one process runs the whole recovery. */
  wizard = false;
  /** The wizard's live lines while work runs. */
  live: Live | undefined;
  /** The wizard: the person asked to stop while work ran. */
  stopAsked = false;
  /** Why the work stopped, when a key on the working screen or a signal stopped it: said in the stop line. */
  stopCause: { key?: string; signal?: string } | undefined;
  /** The facts line (account, regions) was said this run, and shown above a wizard screen. */
  factSaid = false;
  factShown = false;
  /** The serve the wizard started for `v`, stopped at its end; whether its address was said. */
  beholdPid = 0;
  beholdSaid = false;
  /** In the image: behold's serve answers on the published port, or would once v starts it. Outside the image: true. */
  serveReachable = true;
  /** In the image: behold's serve listens on the published port now. */
  serveListening = false;
  /** Units to plan once more before an unchanged screen is shown again ("*" for every unit not applied). */
  readonly forcePlan = new Set<string>();
  /** Folders whose check runs again at the next pass: the person chose check again on a stop of theirs ("*": every folder). */
  readonly forceCheck = new Set<string>();
  /** Each set-aside this process wrote, in order: the folder and the address. A question that wrote one left it out. */
  readonly asideWrites: { dir: string; address: string }[] = [];
  /**
   * Per unit, a tagging write the wizard ran that the engine answered with
   * nothing written: its reason, the log, and the print of the code and values
   * it ran with. The stop stays until one of them changes.
   */
  readonly approveRefused = new Map<string, { text: string[]; print: string; at: number; failed?: string[] }>();

  /** A tagged unit's apply the wizard ran that stopped: the engine's lines, for the folder's inputs it stopped on. This process only. */
  readonly applyStopped = new Map<string, { text: string[]; print: string; failed?: string[] }>();
  /** Edits the person said yes to in every folder: each later one is written as it comes up. */
  readonly always = new Set<string>();
  /** The hints shown this run: each once. */
  readonly hints = new Set<string>();
  /** The wizard's header, read at most once a second. */
  whereCache: { at: number; step?: string; v: Where & { inState: { done: number; total: number } } } | undefined;
  /** The step of the question the walk asks now (its decision's step), for the header: unset, the first step not yet done. */
  atStep: string | undefined;

  /** A new pass in the same process, as a new run of the command would start: what was tried is tried again. */
  newPass(): void {
    this.tried.clear();
    this.replanned.clear();
    this.used.clear();
  }

  readonly project: string;
  readonly cache: string;
  readonly app: ReturnType<typeof createApp>;
  state: Any;
  kept: Kept;
  F: Any = {};
  /** Values read back from the cloud this run: in memory only. */
  readonly memory: Record<string, string> = {};
  /** Values answered for one deployment of a folder deployed more than once, by unit key: that deployment's runs get them, no other's. */
  readonly unitMemory: Record<string, Record<string, string>> = {};
  /**
   * Per unit key, each secret variable left out with every resource that holds
   * it and read by nothing else of the folder: its name to those resources.
   * Not asked; its runs get an empty value, which nothing reads ({@link unneededSecrets}).
   */
  unneeded: Record<string, Record<string, string[]>> = {};
  /** The empty values this process gave for {@link unneeded}, as `<unit key>\0<name>`: taken back once something reads the variable again. */
  readonly emptyGiven = new Set<string>();
  /** Runs started by this process, by run key, to never loop on one that failed. */
  readonly tried = new Map<string, number>();
  /** Per run and unit, how each of its runs in this process ended (runOutcome), oldest first. */
  readonly outcomes = new Map<string, string[]>();
  readonly done: { run: RunId; unit?: string; state: string; ms: number }[] = [];
  readonly answers: Map<string, string>;
  readonly used = new Set<string>();
  /** Units with a hand match added in this pass: matched again once, after every answer. */
  readonly dirty = new Map<string, Unit>();
  /** Per unit, the secret ids typed in this process, by the environment variable their pairs line names. Memory only. */
  readonly pairValues = new Map<string, Record<string, string>>();
  private valueFromKnown?: boolean;

  /** Whether the engine takes a pairs line that names its id by value_from: asked once per process. */
  engineValueFrom(): boolean {
    if (this.valueFromKnown === undefined) this.valueFromKnown = (this.io.engineValueFrom ?? defaultEngineValueFrom)(this.io.env);
    return this.valueFromKnown;
  }
  /** The last wait on another command's run said on stderr: each once. */
  waitSaid = "";
  /** A hold's answer that cannot go on from the question: the stop said in its place, with its fix. Taken once. */
  halt: Action | undefined;
  /** Units planned again by this process (an apply may have happened since the last plan). */
  readonly replanned = new Set<string>();

  constructor(
    readonly o: Options,
    readonly io: ColdStartCliIO,
  ) {
    this.project = resolve(o.dir);
    const root = io.coldStartRun?.cacheRoot?.() ?? beholdCacheDir(this.project, io.env);
    this.cache = join(root, "cold-start", layoutKey(this.project));
    // The command drives Cold Start: its runs carry "terminal" as their owner, and its own app, called in this process, takes writes. A behold serve shows them and refuses writes.
    const cfg: ServerOptions = { projectDir: this.project, port: 0, coldStartRun: { env: io.env, who: "terminal", ...(io.coldStartRun ?? {}) } };
    this.app = createApp(cfg);
    const saved = this.readKept();
    this.state = G.restoreColdStart(saved.panel ?? "").state;
    this.kept = saved.kept;
    for (const f of this.kept.always ?? []) this.always.add(f);
    // A set-aside of an earlier run of this walk stands, while its folder's files are as they were (checked at the first read of the folders).
    for (const k of Object.keys(this.kept.aside ?? {})) this.aside.add(k);
    // A write that stopped in an earlier run stays the stop, while the inputs it ran on are the same.
    for (const [k, v] of Object.entries(this.kept.stuck ?? {})) {
      if (v.kind === "tags") this.approveRefused.set(k, { text: v.text, print: v.print, at: v.at, ...(v.failed ? { failed: v.failed } : {}) });
      else this.applyStopped.set(k, { text: v.text, print: v.print, ...(v.failed ? { failed: v.failed } : {}) });
    }
    // An answer in the older form for the repository root (backend..=write) still counts.
    // old-service.N was the old backend's checklist: no longer asked, so an older line's answers are taken and ignored.
    this.answers = new Map(o.answers.map(([k, v]) => [readableCode(k), v] as [string, string]).filter(([k]) => !/^old-service\.\d+$/.test(k)));
  }

  private readKept(): { panel?: string; kept: Kept } {
    const empty: Kept = { varNames: [], readBack: {}, logs: [], logsRead: {}, shown: {}, values: {}, secretNames: [], matchOut: {} };
    try {
      const v = JSON.parse(readFileSync(join(this.cache, "_cli.json"), "utf8")) as { panel?: unknown; kept?: Partial<Kept> };
      const k = v.kept ?? {};
      const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
      return {
        panel: typeof v.panel === "string" ? v.panel : undefined,
        kept: {
          varNames: Array.isArray(k.varNames) ? k.varNames.filter((x) => typeof x === "string" && VAR_NAME.test(x)) : [],
          readBack: obj(k.readBack) ? (Object.fromEntries(Object.entries(k.readBack).filter(([, x]) => typeof x === "string")) as Record<string, string>) : {},
          logs: Array.isArray(k.logs) ? k.logs.filter((x) => typeof x === "string") : [],
          logsRead: obj(k.logsRead) ? (k.logsRead as Record<string, string[]>) : {},
          shown: obj(k.shown) ? (k.shown as Record<string, string>) : {},
          values: obj(k.values) ? (Object.fromEntries(Object.entries(k.values).filter(([n, x]) => VAR_NAME.test(n) && typeof x === "string")) as Record<string, string>) : {},
          secretNames: Array.isArray(k.secretNames) ? k.secretNames.filter((x) => typeof x === "string") : [],
          ...(k.cacheSaid === true ? { cacheSaid: true } : {}),
          ...(Array.isArray(k.byRefAsked) ? { byRefAsked: (k.byRefAsked as unknown[]).filter((x): x is string => typeof x === "string") } : {}),
          matchOut: obj(k.matchOut) ? (Object.fromEntries(Object.entries(k.matchOut).filter(([, x]) => Array.isArray(x)).map(([u, x]) => [u, (x as unknown[]).filter((a) => typeof a === "string")])) as Record<string, string[]>) : {},
          ...(typeof k.sharedAt === "string" ? { sharedAt: k.sharedAt } : {}),
          ...(Array.isArray(k.backendKept) ? { backendKept: k.backendKept.filter((x) => typeof x === "string") } : {}),
          ...(obj(k.siteRead)
            ? {
                siteRead: Object.fromEntries(
                  Object.entries(k.siteRead).filter(([n, x]) => VAR_NAME.test(n) && obj(x) && typeof (x as Any).dir === "string" && typeof (x as Any).address === "string" && typeof ((x as Any).deployment ?? "") === "string").map(([n, x]) => [n, { dir: (x as Any).dir, address: (x as Any).address, deployment: (x as Any).deployment ?? "" }]),
                ),
              }
            : {}),
          ...(obj(k.stuck)
            ? {
                stuck: Object.fromEntries(
                  Object.entries(k.stuck)
                    .filter(([, x]) => obj(x) && ((x as Any).kind === "tags" || (x as Any).kind === "apply") && Array.isArray((x as Any).text) && typeof (x as Any).print === "string")
                    .map(([u, x]) => [u, { kind: (x as Any).kind, text: ((x as Any).text as unknown[]).filter((l): l is string => typeof l === "string"), print: (x as Any).print, at: Number((x as Any).at) || 0, ...(Array.isArray((x as Any).failed) ? { failed: ((x as Any).failed as unknown[]).filter((a): a is string => typeof a === "string") } : {}) }]),
                ) as Record<string, Stuck>,
              }
            : {}),
          ...(obj(k.approved)
            ? {
                approved: Object.fromEntries(
                  Object.entries(k.approved)
                    .filter(([, x]) => obj(x) && ["stamped", "already", "failed", "total"].every((n) => Number.isInteger((x as Any)[n])))
                    .map(([u, x]) => [u, { stamped: (x as Any).stamped, already: (x as Any).already, failed: (x as Any).failed, total: (x as Any).total, failedAddresses: Array.isArray((x as Any).failedAddresses) ? ((x as Any).failedAddresses as unknown[]).filter((a): a is string => typeof a === "string") : [], ...(Array.isArray((x as Any).stampedAddresses) ? { stampedAddresses: ((x as Any).stampedAddresses as unknown[]).filter((a): a is string => typeof a === "string") } : {}) }]),
                ) as Record<string, ApproveCounts>,
              }
            : {}),
          ...(obj(k.matchDeclined) ? { matchDeclined: Object.fromEntries(Object.entries(k.matchDeclined).filter(([, x]) => Array.isArray(x)).map(([u, x]) => [u, (x as unknown[]).filter((a) => typeof a === "string")])) as Record<string, string[]> } : {}),
          ...(obj(k.matchNow) ? { matchNow: Object.fromEntries(Object.entries(k.matchNow).filter(([, x]) => Array.isArray(x)).map(([u, x]) => [u, (x as unknown[]).filter((a) => typeof a === "string")])) as Record<string, string[]> } : {}),
          ...(obj(k.leftOutAt) ? { leftOutAt: Object.fromEntries(Object.entries(k.leftOutAt).filter(([, x]) => Array.isArray(x)).map(([u, x]) => [u, (x as unknown[]).filter((a) => typeof a === "string")])) as Record<string, string[]> } : {}),
          ...(obj(k.repointed) ? { repointed: Object.fromEntries(Object.entries(k.repointed).filter(([, x]) => typeof x === "string")) as Record<string, string> } : {}),
          ...(obj(k.heldAside) ? { heldAside: Object.fromEntries(Object.entries(k.heldAside).filter(([key, x]) => typeof x === "string" && /^[^\0]{1,300}$/.test(key))) as Record<string, string> } : {}),
          ...(obj(k.valueUnits) ? { valueUnits: Object.fromEntries(Object.entries(k.valueUnits).filter(([n, x]) => VAR_NAME.test(n) && Array.isArray(x)).map(([n, x]) => [n, (x as unknown[]).filter((a): a is string => typeof a === "string")])) } : {}),
          ...(obj(k.unitValues) ? { unitValues: Object.fromEntries(Object.entries(k.unitValues).filter(([, x]) => obj(x)).map(([u, x]) => [u, Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([n, v]) => VAR_NAME.test(n) && typeof v === "string")) as Record<string, string>])) } : {}),
          ...(obj(k.holders) ? { holders: Object.fromEntries(Object.entries(k.holders).filter(([n, x]) => VAR_NAME.test(n) && typeof x === "string" && x.length < 500)) as Record<string, string> } : {}),
          ...(obj(k.finished) && obj((k.finished as Any).prints) && Number.isInteger((k.finished as Any).exit) && Array.isArray((k.finished as Any).text)
            ? {
                finished: (() => {
                  const f = k.finished as Any;
                  const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((l): l is string => typeof l === "string") : []);
                  return { prints: Object.fromEntries(Object.entries(f.prints as Record<string, unknown>).filter(([, x]) => typeof x === "string")) as Record<string, string>, exit: f.exit, text: strs(f.text), ...(typeof f.head === "string" ? { head: f.head } : {}), ...(Array.isArray(f.after) ? { after: strs(f.after) } : {}), ...(typeof f.report === "string" ? { report: f.report } : {}), ...(obj(f.listings) ? { listings: { differ: f.listings.differ === true, created: strs(f.listings.created), deleted: strs(f.listings.deleted), changed: strs(f.listings.changed), platform: strs(f.listings.platform), platformMade: strs(f.listings.platformMade) } } : {}) };
                })(),
              }
            : {}),
          ...(Array.isArray(k.asideHeld) ? { asideHeld: k.asideHeld.filter((x): x is string => typeof x === "string") } : {}),
          ...(obj(k.pairsOut) ? { pairsOut: Object.fromEntries(Object.entries(k.pairsOut).filter(([f, x]) => Array.isArray(x) && /^[^\0]{1,500}$/.test(f)).map(([f, x]) => [f, (x as unknown[]).filter((l): l is string => typeof l === "string" && l.length < 20_000)])) } : {}),
          ...(obj(k.asideWhy) ? { asideWhy: Object.fromEntries(Object.entries(k.asideWhy).filter(([key, x]) => typeof x === "string" && x.length < 4000 && /^[^\0]{1,300}$/.test(key))) as Record<string, string> } : {}),
          ...(obj(k.asideDone) ? { asideDone: Object.fromEntries(Object.entries(k.asideDone).filter(([key, x]) => typeof x === "string" && /^[^\0]{1,300}$/.test(key))) as Record<string, string> } : {}),
          ...(obj(k.aside) ? { aside: Object.fromEntries(Object.entries(k.aside).filter(([key, x]) => typeof x === "string" && /^[^\0]{1,300}$/.test(key))) as Record<string, string> } : {}),
          ...(Array.isArray(k.always) ? { always: k.always.filter((x) => typeof x === "string" && /^[a-z][a-z0-9-]*$/i.test(x)) } : {}),
          ...(Array.isArray(k.backendFileKept) ? { backendFileKept: k.backendFileKept.filter((x) => typeof x === "string") } : {}),
          ...(typeof k.oldHost === "string" && k.oldHost.length < 300 ? { oldHost: k.oldHost } : {}),
          ...(obj(k.confirmed) ? { confirmed: Object.fromEntries(Object.entries(k.confirmed).filter(([, x]) => typeof x === "string")) as Record<string, string> } : {}),
          ...(obj(k.confirmNo) ? { confirmNo: Object.fromEntries(Object.entries(k.confirmNo).filter(([, x]) => typeof x === "string")) as Record<string, string> } : {}),
          ...(obj(k.overwrite) ? { overwrite: Object.fromEntries(Object.entries(k.overwrite).filter(([, x]) => typeof x === "string")) as Record<string, string> } : {}),
          ...(obj(k.valueChecked) ? { valueChecked: Object.fromEntries(Object.entries(k.valueChecked).filter(([n, x]) => VAR_NAME.test(n) && typeof x === "string")) as Record<string, string> } : {}),
          ...(obj(k.noRead) ? { noRead: Object.fromEntries(Object.entries(k.noRead).filter(([n, x]) => VAR_NAME.test(n) && typeof x === "string" && x.length < 500)) as Record<string, string> } : {}),
          ...(Array.isArray(k.keptLive) ? { keptLive: k.keptLive.filter((x): x is string => typeof x === "string" && VAR_NAME.test(x)) } : {}),
          ...(obj(k.without) ? { without: Object.fromEntries(Object.entries(k.without).filter(([n, x]) => VAR_NAME.test(n) && Array.isArray(x)).map(([n, x]) => [n, (x as unknown[]).filter((y): y is string => typeof y === "string" && y.length < 500)])) as Record<string, string[]> } : {}),
          ...(obj(k.valueSources) ? { valueSources: Object.fromEntries(Object.entries(k.valueSources).filter(([n, x]) => VAR_NAME.test(n) && typeof x === "string")) as Record<string, string> } : {}),
          ...(k.oldBackendOff === true ? { oldBackendOff: true } : {}),
          ...(k.readUpstream && typeof k.readUpstream === "object" ? { readUpstream: Object.fromEntries(Object.entries(k.readUpstream).filter(([, v]) => typeof v === "string")) as Record<string, string> } : {}),
          ...(obj(k.pairRead) ? { pairRead: Object.fromEntries(Object.entries(k.pairRead).filter(([, x]) => obj(x) && typeof (x as Any).runId === "string" && typeof (x as Any).print === "string")) as Record<string, { runId: string; print: string }> } : {}),
          ...(Array.isArray(k.envSet) ? { envSet: k.envSet.filter((x) => typeof x === "string") } : {}),
          ...(obj(k.envFrom) ? { envFrom: Object.fromEntries(Object.entries(k.envFrom).filter(([n, x]) => /^[A-Z_][A-Z0-9_]*$/.test(n) && typeof x === "string" && x.length < 80)) as Record<string, string> } : {}),
          ...(obj(k.plainRead)
            ? {
                plainRead: Object.fromEntries(
                  Object.entries(k.plainRead)
                    .filter(([n, x]) => VAR_NAME.test(n) && obj(x) && typeof (x as Any).dir === "string" && typeof (x as Any).print === "string")
                    .map(([n, x]) => [n, { dir: (x as Any).dir, print: (x as Any).print, ...(typeof (x as Any).address === "string" ? { address: (x as Any).address } : {}), ...(typeof (x as Any).value === "string" ? { value: (x as Any).value } : {}), ...(typeof (x as Any).note === "string" ? { note: (x as Any).note } : {}) }]),
                ) as Record<string, PlainRead>,
              }
            : {}),
        },
      };
    } catch {
      return { kept: empty };
    }
  }

  /** Keep the guide's state and this command's own, in behold's cache. Never in --status. */
  save(): void {
    if (this.o.status) return;
    this.keepValues();
    if (this.always.size) this.kept.always = [...this.always];
    else delete this.kept.always;
    const stuck: Record<string, Stuck> = {};
    for (const [k, v] of this.applyStopped) stuck[k] = { kind: "apply", text: v.text, print: v.print, at: 0, ...(v.failed ? { failed: v.failed } : {}) };
    for (const [k, v] of this.approveRefused) stuck[k] = { kind: "tags", text: v.text, print: v.print, at: v.at, ...(v.failed ? { failed: v.failed } : {}) };
    if (Object.keys(stuck).length) this.kept.stuck = stuck;
    else delete this.kept.stuck;
    mkdirSync(this.cache, { recursive: true, mode: 0o700 });
    writeFileSync(join(this.cache, "_cli.json"), JSON.stringify({ panel: dropTypedSecrets(G.serializeColdStart(true, this.state), this.project), kept: this.kept }, null, 2), { mode: 0o600 });
  }

  /** Record one answer: what was answered, when, and how. Never a value. */
  record(code: string, choice: string, how: "flag" | "terminal" | "auto" | "wizard"): void {
    if (this.o.status) return;
    mkdirSync(this.cache, { recursive: true, mode: 0o700 });
    appendFileSync(join(this.cache, "_cli-answers.jsonl"), `${JSON.stringify({ at: new Date(this.now()).toISOString(), code, choice, how })}\n`, { mode: 0o600 });
  }

  now(): number {
    return this.io.now ? this.io.now() : Date.now();
  }

  /** The folders held back this pass (src/cold-start-families.ts heldFolders): each with why. */
  held: { dir: string; label: string; text: string[] }[] = [];

  /** The units out of the walk this pass, held back or set aside: still counted, and shown as waiting. */
  waitingUnits: Unit[] = [];
  /** The folders that read a folder set aside, each with the folder it waits on: out of the walk with it. */
  asideWaiting = new Map<string, string>();
  /** terraform was found on PATH at Open: the check is not asked again in this process. */
  terraformFound = false;

  /**
   * Folders, or deployments (`<folder>#<name>`) of a folder deployed more than
   * once, whose questions the person skipped in the wizard or that the person
   * set aside, and that no other folder reads: the rest of the estate goes on
   * without them, then they are asked again. Kept in `_cli.json` (kept.aside)
   * until the folder's files change or the walk comes back to them.
   */
  aside = new Set<string>();

  /**
   * The print a set-aside stands on: the unit's own inputs. Its folder's code
   * (behold's own writes left out), its own variables file (a deployment's,
   * never another deployment's), and the answers its runs take for the
   * variables the folder declares (a secret by name only). Files behold
   * writes beside the code (pairs, plans, estate and record files) and
   * another folder's or deployment's edits leave it as it was.
   */
  asidePrint(key: string): string {
    const dir = key.split("#")[0]!;
    const abs = join(this.project, dir);
    const created = createdIn((this.F.written as Any[]) || [], dir);
    const u = key.includes("#") ? (this.units() as Any[]).find((x) => x.key === key) : undefined;
    if (!u) return `${codePrint(abs, created)}#${key}`;
    const h = createHash("sha256");
    const code = personFiles(abs, created).filter((f) => f.endsWith(".tf"));
    const own = String((u.dep && u.dep.varFile) || "");
    for (const f of [...code, ...(own ? [own] : [])]) h.update(f).update("\0").update(readFileSafeCli(join(abs, f))).update("\0");
    const declared = new Set(code.flatMap((f) => [...readFileSafeCli(join(abs, f)).matchAll(/^\s*variable\s+"([^"]+)"/gm)].map((m) => m[1]!)));
    const secret = this.secretNames();
    const answers = this.secrets(u);
    for (const n of Object.keys(answers).filter((x) => declared.has(x)).sort()) h.update("answer\0").update(n).update("\0").update(secret.has(n) ? "" : answers[n]!).update("\0");
    for (const l of String((u.dep && u.dep.vars) || "").split(/\r?\n/).filter((x) => x.trim()).sort()) h.update("typed\0").update(l).update("\0");
    return `${h.digest("hex")}#${key}`;
  }

  /**
   * Set a folder or a deployment aside, for this walk: the next run of the
   * wizard keeps it aside too. `held`: the person set it aside (s on its stop
   * or apply, or "leave it for me"), and it stays aside until they pick it
   * again or its own inputs change. Otherwise its skipped questions come back
   * once the rest has nothing more to do.
   */
  setAside(key: string, held = false): void {
    this.aside.add(key);
    this.asideOnce.add(key);
    if (held && !(this.kept.asideHeld ?? []).includes(key)) this.kept.asideHeld = [...(this.kept.asideHeld ?? []), key];
    if (this.o.status) return;
    this.kept.aside = { ...(this.kept.aside ?? {}), [key]: this.asidePrint(key) };
    this.save();
  }

  /**
   * Each unit's pairs file against its folder's code: a line whose address no
   * block declares (commented out by a leave-out or a set-aside, or a for_each
   * key taken out) is taken out and kept, and a kept line goes back once its
   * block is declared again. One line on stderr names each move.
   */
  /** Per unit, when syncPairs last moved a line of its pairs file. */
  pairsMovedAt = new Map<string, string>();

  syncPairs(): void {
    let units: Unit[] = [];
    try {
      units = [...this.units(), ...this.waitingUnits];
    } catch {
      return;
    }
    const seen = new Set<string>();
    let moved = false;
    for (const u of units) {
      const name = String((u.data && u.data.pairs) || (u.deployment ? `${u.deployment}.pairs.jsonl` : "pairs.jsonl"));
      const rel = u.dir === "." ? name : `${u.dir}/${name}`;
      if (seen.has(rel)) continue;
      seen.add(rel);
      const file = join(this.project, rel);
      const text = readFileSafeCli(file);
      const kept = (this.kept.pairsOut ?? {})[rel] ?? [];
      if (!text && !kept.length) continue;
      const addr = (l: string): string => {
        try {
          return String((JSON.parse(l) as { address?: string }).address ?? "");
        } catch {
          return "";
        }
      };
      const lines = text.split("\n").filter((l) => l.trim());
      const dir = join(this.project, u.dir);
      const gone = new Set(undeclaredAddresses(dir, lines.map(addr).filter(Boolean)));
      const back = kept.filter((l) => addr(l) && !undeclaredAddresses(dir, [addr(l)]).length && !lines.some((x) => addr(x) === addr(l)));
      if (!gone.size && !back.length) continue;
      const out = lines.filter((l) => !gone.has(addr(l)));
      const drop = lines.filter((l) => gone.has(addr(l)));
      writeFileSync(file, `${[...out, ...back].join("\n")}\n`);
      this.kept.pairsOut = { ...(this.kept.pairsOut ?? {}), [rel]: [...kept.filter((l) => !back.includes(l)), ...drop] };
      moved = true;
      this.pairsMovedAt.set(String(u.key), new Date(this.now()).toISOString());
      const say = (t: string) => (this.live ? this.live.say(t) : this.io.stderr(t));
      if (drop.length) say(`${rel} no longer pairs ${listWords(drop.map(addr))}: ${drop.length === 1 ? "its block is" : "their blocks are"} out of the code. ${drop.length === 1 ? "It goes" : "They go"} back with ${drop.length === 1 ? "it" : "them"}.\n`);
      if (back.length) say(`${rel} pairs ${listWords(back.map(addr))} again: ${back.length === 1 ? "its block is" : "their blocks are"} back in the code.\n`);
    }
    if (moved) this.save();
  }

  /** Whether the person set this unit aside, rather than skipping its questions. */
  asideHeld(key: string): boolean {
    return (this.kept.asideHeld ?? []).includes(key);
  }

  /** The person picked a unit set aside again: it rejoins the walk. */
  pickAgain(key: string, fresh = true): void {
    this.aside.delete(key);
    // Picked by the person, it may be set aside again; back from a skip, a second skip of it is the stop.
    if (fresh) this.asideOnce.delete(key);
    if (this.o.status) return;
    if (this.kept.aside) delete this.kept.aside[key];
    if (this.kept.asideDone) delete this.kept.asideDone[key];
    if (this.kept.asideWhy) delete this.kept.asideWhy[key];
    if (this.kept.asideHeld) this.kept.asideHeld = this.kept.asideHeld.filter((k) => k !== key);
    this.save();
  }

  /** Every set-aside ends: the walk comes back to them. */
  clearAside(): void {
    this.aside.clear();
    if (this.kept.aside && Object.keys(this.kept.aside).length && !this.o.status) {
      this.kept.aside = {};
      this.save();
    }
  }

  /** The folders set aside whole: a folder named, or one whose every deployment is. */
  asideDirs(): Set<string> {
    const out = new Set<string>();
    for (const k of this.aside) {
      const dir = k.split("#")[0]!;
      if (!k.includes("#")) {
        out.add(dir);
        continue;
      }
      const d = (this.state.deployments || {})[dir];
      const keys: string[] = d && d.several ? (d.list || []).filter((x: Any) => x.name).map((x: Any) => `${dir}#${x.name}`) : [];
      if (keys.length && keys.every((x) => this.aside.has(x))) out.add(dir);
    }
    return out;
  }

  /** Folders set aside once in this process: a second skip of their questions is a stop. */
  asideOnce = new Set<string>();

  /** When a value last reached memory in this process: a check older than it is checked again. */
  valuesAt = 0;

  /**
   * A shell setting (ARM_SUBSCRIPTION_ID) for this session only: in this
   * process's environment, which the runs it starts inherit. Never written.
   */
  setForSession(name: string, value: string): void {
    this.io.env[name] = value;
    if (!(this.kept.envSet ?? []).includes(name)) this.kept.envSet = [...(this.kept.envSet ?? []), name];
    this.io.stderr(`${name} is ${value} for this session. To keep it in your shell: export ${name}=${value}\n`);
  }

  /**
   * Put one value in memory for the runs. `units`, when given, are the units
   * the question was asked for: a deployment of a folder deployed more than
   * once takes the value only when it is one of them, and a question asked
   * for such deployments alone keeps the value for them alone. Without
   * `units` (a --var), every unit takes it.
   */
  give(name: string, value: string, units?: readonly Unit[]): void {
    const several = (units ?? []).filter((u) => this.deployedSeveral(u));
    for (const u of several) this.unitMemory[u.key] = { ...(this.unitMemory[u.key] ?? {}), [name]: value };
    if (!units || several.length < units.length) {
      this.memory[name] = value;
      const scope = { ...(this.kept.valueUnits ?? {}) };
      if (units) scope[name] = units.map((u) => String(u.key));
      else delete scope[name];
      this.kept.valueUnits = scope;
    }
    if (!this.kept.varNames.includes(name)) this.kept.varNames.push(name);
    this.valuesAt = this.now();
  }

  /** Whether a unit is one deployment of a folder deployed more than once. */
  deployedSeveral(u: Unit | null | undefined): boolean {
    if (!u || !u.deployment) return false;
    const d = (this.state.deployments || {})[u.dir];
    return !!(d && d.several);
  }

  /**
   * The variables the folder's variables files give a unit's runs: the files
   * terraform reads by itself, the unit's own, and every deployment's of the
   * folder. Their values are the files', never an answer's.
   */
  fileGiven(u: Unit): Set<string> {
    const d = (this.state.deployments || {})[u.dir];
    const files: string[] = [...(d && d.several ? (d.list || []).map((x: Any) => String(x.varFile || "")) : []), String((this.state.varFiles || {})[u.dir] || "")].filter(Boolean);
    const own = String((u.dep && u.dep.varFile) || "");
    return fileGivenNames(join(this.project, u.dir), { varFile: own, deployment: String(u.deployment || "") }, files);
  }

  /** The variables whose values stay off disk: a check or the code calls them sensitive, or they are read back from the cloud. */
  secretNames(): Set<string> {
    const out = new Set<string>([...this.kept.secretNames, ...Object.keys(this.kept.readBack)]);
    for (const r of (this.F.files && this.F.files.roots) || []) for (const v of sensitiveVariables(join(this.project, r.dir))) out.add(v.name);
    return out;
  }

  /** Keep the values a next run needs, except the secret ones. Only once the code is read: until then a value's sensitivity is unknown. */
  private keepValues(): void {
    const secret = this.secretNames();
    for (const n of Object.keys(this.kept.values)) if (secret.has(n)) delete this.kept.values[n];
    if (!this.F.files) return;
    for (const n of this.kept.varNames) if (this.memory[n] !== undefined && !secret.has(n)) this.kept.values[n] = this.memory[n]!;
    const per: Record<string, Record<string, string>> = {};
    for (const [k, vals] of Object.entries(this.unitMemory)) {
      const plain = Object.fromEntries(Object.entries(vals).filter(([n]) => !secret.has(n)));
      if (Object.keys(plain).length) per[k] = plain;
    }
    if (Object.keys(per).length) this.kept.unitValues = per;
    else delete this.kept.unitValues;
  }

  /** The values the next run cannot take from disk: given on this run, and secret. */
  unkeptGiven(): string[] {
    const secret = this.secretNames();
    return this.kept.varNames.filter((n) => secret.has(n) && !this.kept.readBack[n] && !(this.kept.siteRead ?? {})[n] && this.memory[n] !== undefined && this.io.env[`TF_VAR_${n}`] === undefined);
  }

  /** Per project-relative file, the sha256 this run's own last accepted edit left it with. */
  readonly ownEdits = new Map<string, string>();

  /** A project file's sha256 as it is on disk now, or "" when it cannot be read. */
  fileSha(file: string): string {
    try {
      return createHash("sha256").update(readFileSync(join(this.project, file), "utf8")).digest("hex");
    } catch {
      return "";
    }
  }

  /** Note a file this run just edited, as it is now on disk. */
  noteEdit(file: string | undefined): void {
    if (!file) return;
    const now = this.fileSha(file);
    if (now) this.ownEdits.set(file, now);
    else this.ownEdits.delete(file);
  }

  /**
   * Whether the edit worked out now may be written for the one shown: its
   * guard (the file and the diff, together) is the one shown, or the file is
   * as this run's own previous edit left it and the change is the same lines.
   * Answers the refusal, else undefined.
   */
  editGuard(shown: Any, now: Any): string | undefined {
    if (!shown || !now) return undefined;
    if (now.sha === shown.sha) return undefined;
    const same = JSON.stringify(now.diff) === JSON.stringify(shown.diff);
    if (same && now.file && this.ownEdits.get(now.file) === this.fileSha(now.file)) return undefined;
    return "The file changed since the diff was shown. Run behold cold-start again to see the new one.";
  }

  /**
   * Write one lifecycle ignore edit: worked out again from the file as it is
   * now, held to the diff shown (editGuard), and noted as this run's own.
   */
  async lifecycleEdit(root: string, address: string, attrs: string[], shown: Any, secret = false): Promise<{ file: string } | { error: string }> {
    const now = await this.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(root)}&address=${encodeURIComponent(address)}&attrs=${encodeURIComponent(attrs.join(","))}`).catch(() => null);
    if (!now || !now.edit) return { error: (now && (now.none || now.error)) || "The edit could not be worked out." };
    const stale = this.editGuard(shown, now.edit);
    if (stale) return { error: stale };
    // A secret argument kept live: the edit is kept as such, so Done and the report name it.
    const w = await this.post("/api/cold-start/lifecycle-edit", { root, address, attrs, sha: now.edit.sha, ...(secret ? { secret: true } : {}) });
    if (w.status !== 200) return { error: w.body.error || "The edit was refused." };
    this.noteEdit(w.body.file || now.edit.file);
    return { file: w.body.file };
  }

  /** The repository's files as last read again (projectPrint). */
  lastPrint: string | undefined;
  /** A run that writes outside the repository (a listing) ended: the next refresh reads again whatever the files say. */
  forceReread = false;

  /** Pages opened this run, by hash: each place once. */
  readonly opened = new Set<string>();

  /** The step the guide is at: the first one not done. */
  step(): string {
    const F = { ...this.F, cut: this.state.cut };
    return (G.COLD_START_STEPS as Any[]).find((x) => !G.completed(F, x.id, this.state))?.id ?? "done";
  }

  /** Take the choices the page kept in the guide record, when they are newer than this command's. */
  async takeShared(): Promise<void> {
    const g = await this.get("/api/cold-start/guide");
    if (!g || !sharedIsNewer(g.shared, this.kept.sharedAt)) return;
    this.state = takeShared(this.state, g.shared.form);
    this.kept.sharedAt = g.shared.at;
  }

  /** Send this command's choices to the guide record, for the page. Never in --status. */
  async share(): Promise<void> {
    if (this.o.status) return;
    const res = await this.post("/api/cold-start/guide", { shared: sharedForm(this.state) });
    if (res.status === 200 && res.body.guide?.shared) this.kept.sharedAt = res.body.guide.shared.at;
    this.save();
  }

  /** Send where this command stopped to the guide record, as its --json document: the page shows it. Never in --status. */
  async tell(out: Outcome): Promise<void> {
    if (this.o.status) return;
    await this.post("/api/cold-start/guide", { stop: JSON.stringify(statusDocument(this, out, false)) }).catch(() => undefined);
  }

  /** Open behold at this stop when it has something to look at (src/cold-start-open.ts). */
  async offer(out: Pick<Outcome, "kind" | "unit" | "holds">): Promise<void> {
    await offerPage(this.project, { kind: out.kind, step: this.step(), ...(out.unit ? { unit: out.unit } : {}), ...(out.holds ? { holds: out.holds } : {}) }, { tty: !!this.io.stdoutTTY, json: this.o.json, status: this.o.status, noOpen: !!this.o.noOpen }, this.io, this.opened);
  }

  /** Take the flags into the guide's state, as the panel's fields would. */
  takeFlags(): string[] {
    const o = this.o;
    const i = this.state.inputs;
    const said: string[] = [];
    if (o.account) i.account = o.account;
    if (o.regions) i.regions = o.regions;
    if (o.state) {
      i.stateWhere = o.state.where;
      if (o.state.where === "s3") {
        i.stateBucket = o.state.bucket;
        i.statePrefix = o.state.prefix;
      }
    }
    if (o.stateRegion) i.stateRegion = o.stateRegion;
    if (o.stateLayout) i.stateLayout = o.stateLayout;
    if (o.bucket) i.bucket = o.bucket;
    if (o.bucketRegion) i.bucketRegion = o.bucketRegion;
    if (o.records) i.records = o.records;
    if (o.ending && this.state.choice && this.state.choice !== o.ending) said.push(`The ending was ${this.state.choice}; it is ${o.ending} now.`);
    if (o.ending) this.state.choice = o.ending;
    // A scope variable set in the shell at start is the shell's: it no longer comes from the signed-in tool.
    if (this.kept.envFrom) this.kept.envFrom = Object.fromEntries(Object.entries(this.kept.envFrom).filter(([n]) => this.io.env[n] === undefined));
    // Values kept from an earlier run, and secrets set in the environment as TF_VAR_<name>, first; a --var wins.
    for (const n of this.kept.varNames) {
      const env = this.io.env[`TF_VAR_${n}`];
      if (env !== undefined) this.memory[n] = env;
      else if (this.kept.values[n] !== undefined) this.memory[n] = this.kept.values[n]!;
    }
    for (const [u, vals] of Object.entries(this.kept.unitValues ?? {})) this.unitMemory[u] = { ...vals, ...(this.unitMemory[u] ?? {}) };
    // A --var answers every unit: whatever question it was asked at before.
    for (const [k, v] of Object.entries(o.vars)) {
      this.memory[k] = v;
      if (!this.kept.varNames.includes(k)) this.kept.varNames.push(k);
      if (this.kept.valueUnits && this.kept.valueUnits[k]) {
        const { [k]: _gone, ...rest } = this.kept.valueUnits;
        this.kept.valueUnits = rest;
      }
    }
    for (const l of o.logs) {
      const abs = isAbsolute(l) ? l : resolve(l);
      if (!existsSync(abs)) said.push(`No file at ${abs}. It is left out.`);
      else if (/\.tfstate(\.backup)?$/.test(abs) && !stateSummary(readFileSafeCli(abs), "")) said.push(`${abs} is not a state file behold can read. It is left out.`);
      else if (!this.kept.logs.includes(abs)) this.kept.logs.push(abs);
    }
    return said;
  }

  // --- the app, as the panel calls it ------------------------------------

  async request(path: string, init?: RequestInit): Promise<Response> {
    const hit = this.io.intercept ? await this.io.intercept(path, init) : undefined;
    if (hit) return hit;
    return this.app.request(`http://127.0.0.1${path}`, init);
  }

  async get(path: string): Promise<Any> {
    try {
      const r = await this.request(path);
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  }

  async post(path: string, body: unknown): Promise<{ status: number; body: Any }> {
    if (this.o.status) throw new Error(`--status changes nothing (${path})`);
    const r = await this.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const out = { status: r.status, body: await r.json().catch(() => ({})) };
    const b = (body || {}) as Any;
    if (path === "/api/cold-start/set-aside" && out.status === 200 && typeof b.root === "string" && typeof b.address === "string" && b.drop === undefined) {
      if (b.back) {
        // Put back: why it was left out is no longer said.
        for (const u of (this.units() as Any[]).filter((x) => x.dir === b.root)) if ((this.F.guide?.leftWhy?.[u.key] ?? {})[b.address]) await this.post("/api/cold-start/guide", { unit: u.key, leftWhy: { address: b.address, why: null } }).catch(() => undefined);
      } else this.asideWrites.push({ dir: b.root, address: b.address });
    }
    return out;
  }

  units(): Unit[] {
    return G.unitsOf(this.state, this.F);
  }

  /** The unit keys of folders deployed more than once, as the panel asks the roots for them. */
  private deploymentUnits(): string[] {
    return Object.entries(this.state.deployments || {}).flatMap(([root, d]: [string, Any]) => (d && d.several ? (d.list || []).filter((x: Any) => x.name).map((x: Any) => `${root}#${x.name}`) : []));
  }

  /** Read everything the panel reads (web/app.js coldRefresh), in the same order. */
  async refresh(reread = false): Promise<void> {
    // The pairs an engine run is handed (-ids, approve) name only blocks the code declares: a block out of the code takes its line out, and back with it.
    // The state ending's pairs are the match's own, and its imports leave a left-out address by matchOut.
    if (!this.o.status && this.state.choice === "stateless") this.syncPairs();
    // Read the repository and the graph again only when a file they read changed since the last read, or a listing ran.
    if (reread) {
      const now = projectPrint(this.project);
      if (!this.forceReread && this.lastPrint !== undefined && now === this.lastPrint) reread = false;
      this.lastPrint = now;
      this.forceReread = false;
    }
    const units = this.deploymentUnits();
    const [files, graph, runs, roots, git] = await Promise.all([
      this.get(`/api/cold-start${reread ? "?reread=1" : ""}`),
      this.get(G.graphUrl(reread)),
      this.get("/api/cold-start/runs"),
      // --status runs nothing: a plan made in the wizard with answers it holds in memory is read as of its files.
      this.get(`/api/cold-start/roots?${[...(units.length ? [`units=${encodeURIComponent(units.join(","))}`] : []), ...(this.o.status ? ["asOf=files"] : [])].join("&")}`),
      this.get("/api/cold-start/git"),
    ]);
    // A line held out of a pairs file is still a match: the file is counted with it, so the match is not run again to put it back.
    for (const r of (roots && roots.roots) || []) {
      const held = (name: string) => ((this.kept.pairsOut ?? {})[r.dir === "." ? name : `${r.dir}/${name}`] ?? []).length;
      if (r.pairsFile && typeof r.pairsFile.lines === "number") r.pairsFile = { ...r.pairsFile, lines: r.pairsFile.lines + held("pairs.jsonl") };
      for (const [d, u] of Object.entries((r.units ?? {}) as Record<string, Any>)) if (u && u.pairsFile && typeof u.pairsFile.lines === "number") u.pairsFile = { ...u.pairsFile, lines: u.pairsFile.lines + held(`${d}.pairs.jsonl`) };
    }
    Object.assign(this.F, { files, graph, runs, roots, git, written: (roots && roots.written) || [], edits: {}, remoteEdits: {}, targets: {}, outputsEdits: {}, approved: this.kept.approved ?? {}, matchOut: this.kept.matchOut ?? {} });
    // The nouns sentences use come from the estate's provider family: account and region, subscription and location, and so on.
    G.setNouns(estateNouns(estateFamilies(((files && files.roots) || []).map((r: Any) => join(this.project, String(r.dir))))));
    // A copy of each code file as behold first saw it: --undo puts an edited file back from it where git cannot.
    keepFirstCopies(this.project, ((files && files.roots) || []).map((r: Any) => String(r.dir)), join(this.cache, "before"), new Set(((roots && roots.written) || []).map((w: Any) => String(w.file))));
    // A read that fits several folders names the one the person chose.
    for (const r of (roots && roots.roots) || []) {
      for (const x of r.reads || []) {
        const chosen = (this.kept.readUpstream ?? {})[`${r.dir}|${x.address}`];
        if (!x.upstream && chosen !== undefined && (chosen === "" || (x.candidates || []).includes(chosen))) x.upstream = chosen;
      }
    }
    // A set-aside kept from an earlier run ends once its folder's files changed: the person worked on it.
    for (const [k, print] of Object.entries(this.kept.aside ?? {})) {
      if (this.asidePrint(k) === print) continue;
      this.aside.delete(k);
      delete this.kept.aside![k];
      if (this.kept.asideDone) delete this.kept.asideDone[k];
      if (this.kept.asideWhy) delete this.kept.asideWhy[k];
      if (this.kept.asideHeld) this.kept.asideHeld = this.kept.asideHeld.filter((x) => x !== k);
      this.save();
    }
    // A folder behold cannot connect yet, and the folders that read it, wait: the rest of the estate goes on without them.
    this.held = heldFolders(this);
    // A waiting folder the person set aside stays aside while its files are as they were.
    for (const [d, print] of Object.entries(this.kept.heldAside ?? {})) {
      if (this.held.some((h) => h.dir === d) && this.asidePrint(d) === print) continue;
      delete this.kept.heldAside![d];
      if (!this.o.status) this.save();
    }
    this.waitingUnits = [];
    // The folders that read a folder set aside wait with it, at any depth.
    this.asideWaiting = readersOf(this, this.asideDirs());
    for (const h of this.held) this.asideWaiting.delete(h.dir);
    if (this.held.length || this.aside.size) {
      const out = new Set([...this.held.map((h) => h.dir), ...this.asideDirs(), ...this.asideWaiting.keys()]);
      // Still counted: a folder that waits is one of the estate's, shown as waiting.
      this.waitingUnits = this.units().filter((u) => out.has(u.dir));
      if (files && Array.isArray(files.roots)) files.roots = files.roots.filter((r: Any) => !out.has(String(r.dir)));
      if (files && Array.isArray(files.nodes)) files.nodes = files.nodes.filter((n: Any) => !out.has(String(n.root)));
      if (roots && Array.isArray(roots.roots)) roots.roots = roots.roots.filter((r: Any) => !out.has(String(r.dir)));
    }
    // Each family's two listings compared, as one comparison whose keys name their scopes.
    const wants = G.diffRequests(runs, graph) as { scope: string; from: string; to: string }[];
    this.F.diff = G.mergeDiffs(await Promise.all(wants.map((w) => this.get(diffUrl(w.scope, w.from, w.to)))));
    [this.F.guide, this.F.oldService] = await Promise.all([this.get("/api/cold-start/guide"), this.get("/api/cold-start/old-service")]);
    // A deployment's variables file is a file in the folder: the panel's runs pass it per unit.
    this.applyVarFiles();
    // A secret left out with every resource that holds it is no question: its runs get an empty value.
    unneededSecrets(this);
    // Variables only a matched resource can give: Check lets Match run without them, and they are asked after it.
    this.F.later = laterVars(this);
    if (this.state.choice === "state" && G.completed({ ...this.F, cut: this.state.cut }, "pair", this.state)) await this.readEdits();
    if (this.state.choice === "stateless" && G.completed({ ...this.F, cut: this.state.cut }, "pair", this.state)) await this.readOutputsEdits();
    this.F.gitGate = G.gitGate(this.F.git, this.state, this.F.written);
  }

  /** The panel's coldEdits: each folder's backend edit, each unit's state target and each read's edit, shown before anything is written. */
  private async readEdits(): Promise<void> {
    const seen = new Set<string>();
    for (const u of this.units()) {
      // A folder on a backend of its own gets the edit that would replace it, shown with the question whether its state is the lost one.
      const own = !u.root.cloudBlock && !!u.root.backendBlock && !(this.kept.backendKept ?? []).includes(u.dir);
      if ((u.root.cloudBlock || own) && !seen.has(u.dir)) {
        seen.add(u.dir);
        const r = await this.request(`/api/cold-start/backend-edit?${this.query(own ? { replace: "1" } : {}, u)}`).catch(() => null);
        this.F.edits[u.dir] = r && r.ok ? await r.json() : { error: (r && (await r.json().catch(() => ({}))).error) || "the edit could not be worked out" };
      }
      this.F.targets[u.key] = await this.get(`/api/cold-start/state-target?${this.query({}, u)}`);
    }
    for (const r of G.stateFacts(this.state, this.F).rows) {
      for (const x of r.reads || []) {
        if (x.status !== "repoint") continue;
        const res = await this.request(`/api/cold-start/remote-edit?${this.query({ name: x.address.split(".").pop(), upstream: x.upstream }, r.unit)}`).catch(() => null);
        this.F.remoteEdits[`${r.dir}|${x.address}`] = res && res.ok ? await res.json() : { error: "the edit could not be worked out" };
      }
    }
  }

  /** Move to a new backend: the edit of each read whose upstream has published its outputs, shown before anything is written. */
  async readOutputsEdits(): Promise<void> {
    for (const r of G.statelessFacts(this.state, this.F).rows) {
      for (const x of r.outputReads || []) {
        if (x.status !== "repoint") continue;
        this.F.outputsEdits[`${r.dir}|${x.address}`] = await this.outputsEdit(r.dir, x);
      }
    }
  }

  /** One read's edit onto the engine's data source for its upstream's published outputs. */
  async outputsEdit(dir: string, x: Any): Promise<Any> {
    const q = new URLSearchParams({ root: dir, name: x.address.split(".").pop(), upstream: x.upstream });
    const res = await this.request(`/api/cold-start/outputs-edit?${q}`).catch(() => null);
    return res && res.ok ? await res.json() : { error: (res && (await res.json().catch(() => ({}))).error) || "the edit could not be worked out" };
  }

  private applyVarFiles(): void {
    const roots: Any[] = (this.F.roots && this.F.roots.roots) || [];
    for (const vf of this.o.varFiles) {
      for (const r of roots) {
        if (vf.folder && vf.folder !== r.dir) continue;
        if (!existsSync(join(this.project, r.dir, vf.file))) continue;
        if (!this.state.varFiles) this.state.varFiles = {};
        this.state.varFiles[r.dir] = vf.file;
      }
    }
  }

  /** The values a run is sent with: the panel's runInputs, and the secrets as the panel's page holds them. */
  inputs(unit: Unit | null): Any {
    // Every value goes to the run; only a sensitive one, or one typed with echo off, is masked in its output.
    const secret = this.secretNames();
    const given = this.secrets(unit);
    // A secret every reader of which is left out goes as an empty value, on purpose.
    const blank = Object.entries(given).filter(([, v]) => v === "").map(([n]) => n);
    return { ...G.runInputs(this.state, this.F.files, this.F.graph, unit), secrets: given, masked: Object.keys(given).filter((n) => secret.has(n)), ...(blank.length ? { blank } : {}) };
  }

  /**
   * Every value given: typed with --var, answered, and read back from the
   * cloud. Each goes to a run as TF_VAR_<name> only. For a unit, the ones
   * that unit's runs take: never a variable its folder's variables files
   * give, and for a deployment of a folder deployed more than once only the
   * answers given for that deployment (or with --var), never another's.
   */
  secrets(unit?: Unit | null): Record<string, string> {
    if (!unit) return { ...this.memory };
    const given = this.fileGiven(unit);
    const several = this.deployedSeveral(unit);
    const scope = this.kept.valueUnits ?? {};
    // A value goes to the folders whose code declares its variable: a secret answered for one folder never reaches another's runs.
    const declaring = this.declaringFolders();
    const own = declaredVariables(join(this.project, unit.dir));
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.memory)) {
      if (given.has(k)) continue;
      if (declaring.has(k) && !own.has(k)) continue;
      if (several && scope[k] && !scope[k]!.includes(String(unit.key))) continue;
      out[k] = v;
    }
    for (const [k, v] of Object.entries(this.unitMemory[unit.key] ?? {})) if (!given.has(k)) out[k] = v;
    return out;
  }

  /** The variable names some folder of the estate declares: a value of one goes to those folders only. */
  private declaringFolders(): Set<string> {
    const out = new Set<string>();
    for (const r of (this.F.files && this.F.files.roots) || []) for (const n of declaredVariables(join(this.project, r.dir))) out.add(n);
    return out;
  }

  query(extra: Record<string, string>, unit: Unit | null): string {
    const q = new URLSearchParams();
    const values = { ...G.runInputs(this.state, this.F.files, this.F.graph, unit), ...(unit ? { root: unit.dir } : {}), ...extra };
    for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== "") q.set(k, String(v));
    return q.toString();
  }

  cannotTell(): Set<string> {
    return cannotTellFamilies(this);
  }

  rec(run: RunId, unit?: Unit | null): RunRecord | null {
    const runs = this.F.runs && this.F.runs.runs;
    if (!runs) return null;
    return runs[unit ? `${run}@${unit.key}` : run] || null;
  }

  // --- a run ---------------------------------------------------------------

  /** Start one run through the route the panel posts to, and wait for it. */
  /** The engine's version, said once before the first run: undefined when it may run, else why it may not. */
  private engineSaid = false;
  /** The first screen named --from behind [?]. */
  fromHinted = false;
  private engineBar: string | undefined;
  engineCheck(): string | undefined {
    if (this.engineSaid) return this.engineBar;
    this.engineSaid = true;
    const found = (this.io.engineVersion ?? defaultEngineVersion)(this.io.env);
    if (!found) return undefined;
    const v = engineVersionWords(found.version, found.path, ENGINE_VERSION, found.from);
    if (v.line) this.io.stderr(`${v.line}\n`);
    this.engineBar = v.bar;
    return v.bar;
  }

  async run(run: RunId, unit: Unit | null, extra: Record<string, string> = {}, after = true): Promise<{ record: RunRecord } | { check: Any } | { error: string }> {
    const bar = this.engineCheck();
    if (bar) return { error: bar };
    const gate = this.F.gitGate;
    // As the panel: a first write while everything is committed settles git for the rest of the guide.
    if (G.WRITE_RUNS.includes(run) && gate && gate.status === "clean" && !this.state.gitAck) {
      this.state.gitAck = true;
      this.save();
    }
    // A reader the one rule says waits (an upstream is back, its read edit still to write): no pairing run, from any caller. A pairing now is of the old read and would overwrite its pairs file.
    if (run === "pair" && unit && readerPairing(this, { key: unit.key, dir: unit.dir, unit }) === "wait") {
      return { check: { checks: [{ key: "reader-waits", status: "pass", text: `${unit.label} waits for its read edit before it is matched.` }] } };
    }
    const key = unit ? `${run}@${unit.key}` : extra.family ? `${run}:${extra.family}` : run;
    this.tried.set(key, (this.tried.get(key) ?? 0) + 1);
    // A --from file is an old state, read as a log is: the label says which it reads.
    const fromState = run === "logpairs" && !!extra.log && (!ciLogs(this).includes(extra.log) || /^\s*\{/.test(readHead(extra.log)));
    const label = `${unit ? `[${unit.label}] ` : ""}${fromState ? "Read matches from the old state file" : G.RUN_LABELS[run] || run}`;
    // Progress goes to stderr, always: stdout holds only the answer.
    if (after) this.say(this.estimate(run, unit ? [unit] : []));
    this.io.stderr(`${label}...\n`);
    const started = this.now();
    const readPrint = run === "pair" && unit ? pairReadPrint(this, unit) : "";
    // A secret id typed for this folder goes to the engine runs that read its pairs file, in their environment only.
    const typed = unit && (run === "dryrun" || run === "imports") ? this.pairValues.get(unit.key) : undefined;
    const res = await this.post("/api/cold-start/run", { run, ...(unit ? { root: unit.dir } : {}), inputs: { ...this.inputs(unit), ...extra, ...(typed && Object.keys(typed).length ? { pairValues: typed } : {}) } });
    if (res.status === 422 && res.body.check) {
      // A run refused by its check ended the same way as the last refusal with the same words.
      this.outcomes.set(key, [...(this.outcomes.get(key) ?? []), `refused\0${JSON.stringify(res.body.check)}`]);
      return { check: res.body.check };
    }
    if (res.status !== 202) return { error: res.body.error || `behold refused the run (${res.status})` };
    const where = unit ? `&root=${encodeURIComponent(unit.dir)}${unit.deployment ? `&deployment=${encodeURIComponent(unit.deployment)}` : ""}` : extra.family ? `&family=${encodeURIComponent(extra.family)}` : "";
    let record: RunRecord = res.body.record;
    for (;;) {
      await this.sleep();
      const r = await this.get(`/api/cold-start/log?run=${run}${where}&from=0`);
      if (r && r.record) record = r.record;
      if (record.state !== "running") break;
    }
    // A plan is read resource by resource as soon as it is made: wait for that read too.
    while (run === "tfplan" && record.state === "succeeded") {
      const runs = await this.get("/api/cold-start/runs");
      if (!runs || !(runs.actives || []).length) break;
      await this.sleep();
    }
    const ms = this.now() - started;
    if (readPrint && unit && record.state === "succeeded") {
      this.kept.pairRead = { ...(this.kept.pairRead ?? {}), [unit.key]: { runId: record.runId, print: readPrint } };
      this.save();
    }
    if (run !== "check") this.forceRereadIfOutside(run);
    this.outcomes.set(key, [...(this.outcomes.get(key) ?? []), runOutcome(record)]);
    this.done.push({ run, ...(unit ? { unit: unit.key } : {}), state: record.state, ms });
    const word = record.state === "succeeded" ? "done" : record.state === "failed" ? `stopped${record.exit !== undefined && record.exit !== null ? ` with exit ${record.exit}` : ""}` : record.state;
    this.io.stderr(`${label}: ${word} in ${secs(ms)}\n`);
    if (after) await this.refresh(true);
    return { record };
  }

  /** A run that writes outside the repository: the next refresh reads everything again. */
  private forceRereadIfOutside(run: RunId): void {
    if (run === "list" || run === "relist" || run === "logpairs") this.forceReread = true;
  }

  /** One progress line on stderr; "" says nothing. */
  say(line: string): void {
    if (line) this.io.stderr(`${line}\n`);
  }

  /**
   * How long a step will take, when it is about 10 seconds or more: from the
   * last run of the same step for each unit, else from what the audit
   * measured. "" for a short one.
   */
  estimate(run: RunId, units: Unit[]): string {
    const verb = (ESTIMATE_VERBS[run] ?? "").replace(/\baccount\b/, G.nouns().scope);
    const guess = ESTIMATE_MS[run];
    if (!verb || !guess) return "";
    const took = (key: string): number | undefined => {
      const r = this.F.runs && this.F.runs.runs && this.F.runs.runs[key];
      const ms = r && r.startedAt && r.endedAt ? at(r.endedAt) - at(r.startedAt) : NaN;
      return Number.isFinite(ms) && ms > 0 ? ms : undefined;
    };
    const each = units.length ? units.map((u) => took(`${run}@${u.key}`) ?? guess) : [took(run) ?? (run === "relist" ? took("list") : undefined) ?? guess];
    // Matches run four at a time.
    const lanes = run === "pair" ? Math.min(4, each.length) : 1;
    const ms = Math.max(Math.max(...each), each.reduce((a, b) => a + b, 0) / lanes);
    if (ms < 9_500) return "";
    const n = units.length;
    return `${verb}${n > 1 ? ` ${n} folders` : n === 1 ? ` ${units[0].label}` : ""}. About ${ms < 90_000 ? `${Math.max(10, Math.round(ms / 10_000) * 10)} seconds` : `${Math.round(ms / 60_000)} minute${Math.round(ms / 60_000) === 1 ? "" : "s"}`}.`;
  }

  private sleep(): Promise<void> {
    return new Promise((r) => setTimeout(r, this.io.pollMs ?? 250));
  }
}

// ---------------------------------------------------------------------------
// The decisions, step by step, from the panel's own functions.
// ---------------------------------------------------------------------------

const yes = (text = "Done") => [{ value: "done", text }];

/** A failed record, read with the panel's failure help. */
function failedAction(s: Session, run: RunId, rec: RunRecord, unit: Unit | null): Action {
  // The plan read an import id and the provider found nothing: take it out, as a question.
  const missing = run === "tfplan" && unit ? [...new Set([...(rec.tail || []).join("\n").matchAll(/import an existing object to "([^"]+)", the provider detected that no object exists/g)].map((m) => m[1]!))] : [];
  if (missing.length && unit) return { kind: "hold", holds: missing.map((address) => notFoundHold(s, unit, address)) };
  // The folder's plan stops at live objects a tagging write left untagged: that same write again is the fix the engine names.
  const retag = run === "outputsplan" && unit ? retagAction(s, unit, rec) : undefined;
  if (retag) return retag;
  // The engine's "-estate needs a live block": the folder has no estate file. Writing it is the course, never another command.
  if (unit && s.state.choice === "stateless" && /-estate needs a live block/.test((rec.tail || []).join("\n"))) {
    const row = (G.statelessFacts(s.state, s.F).rows as Any[]).find((x) => x.key === unit.key);
    if (row && row.ownsFile) return estateFileHold(s, row);
  }
  const help = G.failureHelp(run, rec, s.inputs(unit));
  return { kind: "failed", run, unit, text: [`${G.RUN_LABELS[run] || run}${unit ? ` (${unit.label})` : ""}: ${help.what}`, help.fix], ...(help.line ? { lines: [help.line] } : {}), tail: rec.tail || [] };
}

/**
 * After a tagging write that stamped part of a folder, the folder's plan
 * stops with the engine's "Unlabelled live object holds the declared name"
 * for each object left untagged. The engine names writing the label as the
 * fix, and the tagging write is the line that writes it: offered again, for
 * the objects still untagged. A stop the same write already came back with
 * (approveRefused, for this folder's code and values) is shown instead.
 */
function retagAction(s: Session, unit: Unit, rec: RunRecord): Action | undefined {
  const tail = (rec.tail || []).join("\n");
  if (!/Unlabelled live object holds the declared name/.test(tail)) return undefined;
  const row = G.statelessFacts(s.state, s.F).rows.find((r: Any) => r.key === unit.key);
  if (!row || !row.approveLine) return undefined;
  const refused = s.approveRefused.get(unit.key);
  if (refused && refused.print === approvePrint(s, unit)) return stuckAction(s, unit, "tags", refused);
  const addrs = [...new Set([...tail.replace(/\s+/g, " ").matchAll(/(\S+) declares, and carries no tofu-estate/g)].map((m) => m[1]!))];
  const what = addrs.length ? `${addrs.length} live object${addrs.length === 1 ? "" : "s"} the tagging write left untagged: ${addrs.join(", ")}` : "live objects the tagging write left untagged";
  const offer: Offer | undefined = s.wizard ? { kind: "tags", line: row.approveLine, effect: "This writes ownership tags on the objects of this folder still untagged. It checks every match again first.", unit } : undefined;
  return {
    kind: "apply",
    unit,
    command: row.approveLine,
    ...(offer ? { offer } : {}),
    text: [`${row.label}: its plan stops at ${what}. Each holds the name its block declares. The engine names the tag as the fix, and the line below is the same tagging write.`, ...needsText(s, unit), ...(s.wizard ? [] : signInText(s, row.dir)), G.STOCK_TERRAFORM_WARNING],
  };
}

/**
 * A tagging write or an apply that failed or was refused, for the inputs it
 * ran on: never offered again unchanged. Its stop quotes the engine's lines
 * once and offers four courses: set the folder aside (marked: its readers wait
 * with it, the other folders go on), leave the failed objects out (each
 * block commented out with its readers, the objects already written stay),
 * check again (of use once something changed), or stop here.
 */
function stuckAction(s: Session, u: Unit, kind: "tags" | "apply", st: { text: string[]; failed?: string[] }): Action {
  const r: Any = { key: u.key, dir: u.dir, label: u.label, unit: u };
  const code = `stuck.${u.key}`;
  const what = kind === "tags" ? "the tagging write" : "the apply";
  const failed = [...new Set((st.failed ?? []).map((a) => a.replace(/\[[^\]]*\]$/, "")))];
  // Each failed object's leave-out: its block with the blocks that read it, at any depth, readers first.
  const paired = pairsAddressesOf(join(s.project, u.dir, ((u as Any).data && (u as Any).data.pairs) || "pairs.jsonl"));
  const blocks = outsideResources(join(s.project, u.dir), [" every "]);
  const seen = [...failed];
  let blocked = failed.some((a) => !blocks.some((b) => b.address === a));
  for (let i = 0; i < seen.length && i < 60; i++) {
    const b = blocks.find((x) => x.address === seen[i]);
    for (const y of b ? b.referencedBy : []) {
      // An output, a module call or a data block reads it: its block stays, so it cannot leave this way.
      if (y.includes(":")) blocked = true;
      else if (!seen.includes(y)) seen.push(y);
    }
  }
  const order = [...seen].reverse();
  const writable = failed.length > 0 && !blocked;
  const readers = order.filter((x) => !failed.includes(x));
  const aside = asideFolder(s, u.key, true);
  const waits = aside ? [...readersOf(s, aside.includes("#") ? [] : [aside]).keys()].map((x) => G.folderLabel(x, s.F)) : [];
  const head = `${u.label}: ${what} failed. behold offers it again once the code or a value it ran on changes.`;
  const leaveNote = writable ? [`Leaving ${listWords(failed)} out comments ${failed.length === 1 ? "its block" : "their blocks"} out of ${u.label}. ${readers.length ? (failed.length > 1 ? readerWords(readers, paired).replace(/^(\d+ blocks?) (reads?) it and (leaves?) with it/, "$1 $2 them and $3 with them") : readerWords(readers, paired)) : `Nothing else in ${u.label} reads ${failed.length === 1 ? "it" : "them"}.`}${kind === "tags" ? " The objects it tagged stay tagged." : ""}`] : [];
  const choices: Hold["choices"] = [
    {
      value: "aside",
      text: aside ? `Set ${asideLabel(s, aside)} aside: ${waits.length ? `${listWords(waits)} ${waits.length === 1 ? "waits" : "wait"} with it, ` : ""}the other folders go on, and Done names it (recommended)` : `Set ${u.label} aside: it is the last folder with work, so behold stops here and Done names it (recommended)`,
      label: `set ${aside ? asideLabel(s, aside) : u.label} aside (recommended)`,
    },
    ...(writable ? [{ value: "out", text: `Leave ${listWords(failed)} out: behold comments out ${listWords(order)}, then checks ${u.label} again`, label: `leave the failed object${failed.length === 1 ? "" : "s"} out${readers.length ? " with its readers" : ""}` }] : []),
    { value: "again", text: `Check again: of use once you changed something the lines above name. Unchanged, this stop comes back`, label: "check again (once you changed something)" },
    { value: "stop", text: "Stop here: everything so far is kept", label: "stop here" },
  ];
  const hold: Hold = {
    code,
    unit: u.key,
    text: [head, ...st.text].join(" "),
    detail: [...st.text, ...leaveNote],
    screen: { ask: head, body: [...st.text, ...leaveNote] },
    choices,
    flag: answerFlag(code, choices.map((c) => c.value).join("|")),
    recommend: "aside",
    apply: async (choice: string) => {
      if (choice === "aside") return leaveForMe(s, r, code, [head, ...st.text]);
      if (choice === "stop") {
        s.halt = { kind: "fix", unit: u, text: [head, ...st.text, `Stopped here on your word. Run ${againLine(s)} to go on.`], chosen: true };
        return "Stopped.";
      }
      if (choice === "again") {
        // Of use only after a change: the stop stays for the same inputs, and the folder's runs read afresh.
        s.tried.delete(`dryrun@${u.key}`);
        s.tried.delete(`outputsplan@${u.key}`);
        s.tried.delete(`tfplan@${u.key}`);
        await s.refresh(true);
        return undefined;
      }
      if (choice === "out" && writable) {
        const err = await writeLeave(s, r, order, ` after ${what} failed on it`);
        if (err) return err;
        s.kept.matchOut[u.key] = [...new Set([...(s.kept.matchOut[u.key] || []), ...order.filter((x) => paired.includes(x) || failed.includes(x))])];
        // The failed objects leave the count: what was tagged is the whole of the folder now.
        const c = s.kept.approved?.[u.key];
        if (c) s.kept.approved = { ...s.kept.approved, [u.key]: { ...c, total: Math.max(0, c.total - c.failed), failed: 0, failedAddresses: [] } };
        s.F.approved = s.kept.approved ?? {};
        if (kind === "tags") s.approveRefused.delete(u.key);
        else s.applyStopped.delete(u.key);
        s.save();
        s.tried.delete(`dryrun@${u.key}`);
        s.tried.delete(`outputsplan@${u.key}`);
        s.tried.delete(`tfplan@${u.key}`);
        await s.refresh(true);
        return undefined;
      }
      return `${choice} is not a choice here: ${choices.map((c) => c.value).join(", ")}.`;
    },
  };
  return { kind: "hold", holds: [hold] };
}

/**
 * How a run ended, as two runs are compared: a failure by its exit and its
 * diagnostic (the output from its first error line on, else its last lines),
 * a refusal by its check's words. A run that succeeded is an outcome of its
 * own: two runs that both succeeded never ended the same way.
 */
export function runOutcome(rec: { state: string; exit?: number | null; tail?: string[]; runId?: string }): string {
  const tail = (rec.tail ?? []).map((l) => l.trimEnd());
  if (rec.state !== "succeeded") {
    const at = tail.findIndex((l) => /^\s*(│\s*)?Error\b/i.test(l));
    return `failed\0${rec.exit ?? ""}\0${(at >= 0 ? tail.slice(at) : tail).join("\n")}`;
  }
  return `succeeded\0${rec.runId ?? ""}\0${++outcomeSeq}`;
}
let outcomeSeq = 0;

/** Run it unless it already ran and failed in this process: then say why it failed. */
function runOrFail(s: Session, run: RunId, unit: Unit | null, extra?: Record<string, string>): Action {
  const rec = s.rec(run, unit);
  const key = unit ? `${run}@${unit.key}` : run;
  if (rec && rec.state !== "succeeded" && rec.state !== "running" && (s.tried.get(key) ?? 0) > 0) return failedAction(s, run, rec, unit);
  const n = s.tried.get(key) ?? 0;
  if (n >= 2) {
    const label = `${G.RUN_LABELS[run] || run}${unit ? ` (${unit.label})` : ""}`;
    const [a, b] = (s.outcomes.get(key) ?? []).slice(-2);
    // The same failure or refusal twice: nothing moved between them.
    if (a !== undefined && a === b) return { kind: "failed", run, unit, text: twiceWords(s, label) };
    if (n >= RUNS_PER_PASS) return { kind: "failed", run, unit, text: [`${label} ran ${n} times in this pass and the guide did not move on.`, `Run ${s.io.invoked || "behold"} cold-start again.`] };
  }
  return { kind: "run", run, ...(unit ? { unit } : {}), ...(extra ? { extra } : {}) };
}

/** The most runs of one kind for one unit in one pass. */
const RUNS_PER_PASS = 8;

/** A run that ended the same way twice with nothing moving: a second session when one holds the recovery, else what a person can do. */
function twiceWords(s: Session, label: string): string[] {
  const h = readHolder(join(s.cache, "session.json"));
  if (liveHolder(h, s.io.lock)) return [`${label} ran twice because another terminal is running this recovery too (pid ${h.pid}).`, "Finish or stop it there, then run behold cold-start again here."];
  return [`${label} ran twice and ended the same way both times.`, `Its output is in behold: run behold serve and open this run. Fix what its last lines name, then run ${s.io.invoked || "behold"} cold-start again.`];
}

/** The second listing newer than `since`: AWS's account, then each other family's scope (src/cold-start-families.ts) with its own inputs. `once` runs each at most once in this pass. */
function secondListing(s: Session, since: number, once: boolean): Action | undefined {
  const runs = (s.F.runs && s.F.runs.runs) || {};
  const stale = (r: Any) => !r || r.state !== "succeeded" || at(r.startedAt) < since;
  if (usesAws(s) && stale(s.rec("relist", null)) && !(once && s.tried.has("relist"))) return runOrFail(s, "relist", null);
  for (const x of estateScopes(s).scopes) {
    const key = `relist:${x.family}`;
    if (!stale(runs[key]) || (once && s.tried.has(key))) continue;
    const extra: Record<string, string> = { family: x.family, scopeId: x.scopeId, ...(x.kubeconfig ? { kubeconfig: x.kubeconfig } : {}), ...(x.context ? { context: x.context } : {}) };
    if ((s.tried.get(key) ?? 0) >= 2) return { kind: "failed", run: "relist", unit: null, text: [`${G.RUN_LABELS.relist || "relist"} (${x.family}) ran twice in this pass and the guide did not move on.`, "Run behold cold-start again."] };
    return { kind: "run", run: "relist", extra };
  }
  return undefined;
}

/**
 * The ending that gets the state back runs terraform for init and plan, so
 * it is looked for at Open, before any question and before any file is
 * written. The new-backend ending runs none. Each showing looks again at the
 * PATH, so terraform installed into a directory already on it passes.
 */
async function terraformStop(s: Session): Promise<Action | undefined> {
  if (s.terraformFound || s.state.choice === "stateless") return undefined;
  const check = await s.get("/api/cold-start/check?run=tfinit");
  const tool = ((check && check.checks) || []).find((c: Any) => c.key === "tool");
  if (!tool || tool.status !== "fail") {
    s.terraformFound = true;
    return undefined;
  }
  return { kind: "fix", install: true, text: ["terraform is not on PATH.", "Install terraform, then start behold again from a terminal where `terraform version` runs. Your answers so far are kept."] };
}

async function decideOpen(s: Session): Promise<Action | undefined> {
  const open = G.openFacts(s.F.files);
  // Every folder set aside by the person: the walk ends at Done, which names each one and why.
  if (!open.roots && s.aside.size && s.waitingUnits.length && [...s.aside].every((k) => s.asideHeld(k))) return { kind: "recovered", text: [`Not finished. ${s.waitingUnits.length === 1 ? "The one folder is" : `All ${s.waitingUnits.length} folders are`} set aside, so nothing in this repository is in a state yet.`] };
  if (!open.roots) return { kind: "fix", text: [open.line, ...open.open] };
  return terraformStop(s);
}

/** A provider's scope variable asked at List: what this shell implies for it (the active gcloud project) is said, and typed in on the wizard's screen. A candidate only. */
function scopeGuess<A>(s: Session, a: A): A {
  const need = (a as Any)?.need;
  if (need && need.what === "env") {
    const kind = ENV_SCOPE[need.name];
    const g = kind && (s.io.scopeValue ?? defaultScopeValue)(kind, s.io.env);
    return g ? { ...(a as Any), text: [...(a as Any).text, `${g.source[0]!.toUpperCase()}${g.source.slice(1)} is ${g.value}.`], need: { ...need, initial: g.value, source: g.source } } : a;
  }
  if (!need || need.what !== "var") return a;
  const contexts = contextFinds(s, need.name);
  if (contexts.length) {
    const pick = contexts.find((f) => f.pick);
    return { ...(a as Any), need: { ...need, choices: contexts.map((f) => ({ value: f.value, source: f.source })), ...(pick ? { initial: pick.value } : {}) } };
  }
  const roots = ((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir));
  const g = fromScope(roots, need.name, (kind) => (s.io.scopeValue ?? defaultScopeValue)(kind, s.io.env))[0];
  return g ? { ...(a as Any), text: [...(a as Any).text, `${g.source[0]!.toUpperCase()}${g.source.slice(1)} is ${g.value}.`], need: { ...need, initial: g.value } } : a;
}

/**
 * The contexts of the kubeconfig each kubernetes provider reads whose context
 * is var.<name>: each a candidate, the current context (or the only one)
 * marked `pick` and listed first. The kubeconfig is read, never written.
 */
export function contextFinds(s: Pick<Session, "project" | "F" | "io" | "memory">, name: string): (Found & { pick?: boolean })[] {
  const roots: string[] = [...new Set<string>(((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir)))];
  const ctx = { env: s.io.env, vars: s.memory, upstream: rootUpstream(s as Any) };
  const files = roots.flatMap((d) => kubeContextsFor(d, name, ctx)).filter((k, i, all) => all.findIndex((x) => x.path === k.path) === i);
  const out: Found[] = [];
  for (const k of files) {
    for (const c of k.contexts) {
      if (!out.some((f) => f.value === c)) out.push({ value: c, source: c === k.current ? "the kubeconfig's current context" : "in the kubeconfig", route: "env" });
    }
  }
  const currents = [...new Set(files.map((k) => k.current).filter(Boolean))];
  const pick = currents.length === 1 ? currents[0] : out.length === 1 ? out[0]!.value : undefined;
  out.sort((x, y) => Number(y.value === pick) - Number(x.value === pick));
  return out.map((f) => (f.value === pick ? { ...f, pick: true } : f));
}

/**
 * A provider's scope variable the shell lacks, taken from its signed-in tool:
 * its default, set for this session when it is the only scope the tool lists;
 * a choice of every listed scope when there are several. Never typed.
 * Answers the question to ask, "again" when it set the value, or the action as it was.
 */
function takeScope(s: Session, a: Action | undefined): Action | undefined | "again" {
  const need = (a as Any)?.need;
  if (need && need.what === "var") return takeScopeVar(s, a, need.name);
  if (!need || need.what !== "env" || !ENV_SCOPE[need.name]) return a;
  const kind = ENV_SCOPE[need.name]!;
  const g = (s.io.scopeValue ?? defaultScopeValue)(kind, s.io.env);
  const all = (s.io.scopeList ?? defaultScopeList)(kind, s.io.env);
  const list = g && !all.some((x) => x.value === g.value) ? [{ value: g.value, name: "" }, ...all] : all;
  // A scope picked in an earlier run of this recovery, still one the tool lists: taken again.
  const before = (s.kept.scopes ?? {})[need.name];
  const kept = before && list.some((x) => x.value === before) ? before : g && list.length <= 1 ? g.value : "";
  const from = `from your ${kind === "subscription" ? "az" : "gcloud"} sign-in`;
  if (kept) {
    // --status reads the scope as the walk takes it, and keeps nothing and says nothing.
    if (s.o.status) s.io.env[need.name] = kept;
    else s.setForSession(need.name, kept);
    s.kept.envFrom = { ...(s.kept.envFrom ?? {}), [need.name]: from };
    if (!s.o.status) s.save();
    return "again";
  }
  if (list.length < 2 || s.o.status) return a;
  const code = `scope.${need.name}`;
  const pick = g ? g.value : "";
  return {
    kind: "hold",
    holds: [
      {
        code,
        unit: "",
        text: `Which ${kind} does ${need.name} name? The signed-in ${kind === "subscription" ? "az" : "gcloud"} lists ${list.length}.`,
        choices: [...list].sort((x, y) => Number(y.value === pick) - Number(x.value === pick)).map((x) => ({ value: x.value, text: `${x.name || "no name"}${x.value === pick ? " (recommended: the default)" : ""}`, label: `${x.name || x.value}${x.value === pick ? " (recommended)" : ""}` })),
        ...(pick ? { recommend: pick } : {}),
        flag: answerFlag(code, list.map((x) => x.value).join("|")),
        apply: async (choice: string) => {
          if (!list.some((x) => x.value === choice)) return `${choice} is not a ${kind} the signed-in tool lists.`;
          s.setForSession(need.name, choice);
          s.kept.envFrom = { ...(s.kept.envFrom ?? {}), [need.name]: from };
          s.kept.scopes = { ...(s.kept.scopes ?? {}), [need.name]: choice };
          s.save();
          return undefined;
        },
      },
    ],
  } as Action;
}

/**
 * A scope variable with no value (var.account_id that names a Cloudflare
 * account): the family's setting in this shell gives it, said with where it
 * came from, and passed to the runs as the variable, as an answer would be.
 * Asked only when neither the code nor this shell gives it.
 */
function takeScopeVar(s: Session, a: Action | undefined, name: string): Action | undefined | "again" {
  if (s.memory[name] !== undefined) return a;
  const roots = ((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir));
  for (const kind of scopeKindsOf(roots, name)) {
    const from = SCOPE_ENV[kind].find((k) => s.io.env[k]);
    if (!from) continue;
    const value = String(s.io.env[from]);
    s.give(name, value);
    const where = `from ${from} in this shell`;
    s.kept.valueSources = { ...(s.kept.valueSources ?? {}), [name]: where };
    if (!s.o.status) {
      s.io.stderr(`var.${name} is ${value}, ${where}.\n`);
      s.save();
    }
    return "again";
  }
  return a;
}

async function decideList(s: Session): Promise<Action | undefined> {
  for (let i = 0; i < 4; i++) {
    const a = takeScope(s, await decideListInner(s));
    if (a !== "again") return a;
  }
  return decideListInner(s);
}

async function decideListInner(s: Session): Promise<Action | undefined> {
  const F = { ...s.F, cut: s.state.cut };
  // Other provider families than AWS: each listed with its own scope, after AWS's listing (src/cold-start-families.ts).
  if (!usesAws(s)) return scopeGuess(s, await decideFamilyLists(s, () => firstQuestion(s)));
  // AWS's listing, refused for some kinds: listed again once per run, and refused again it stops here.
  const awsRefused = unreadStop("aws", `AWS account ${s.state.inputs.account || ""}`.trim(), s.rec("list", null) as Any);
  if (awsRefused && G.completed(F, "list", s.state)) {
    if ((s.tried.get("list") ?? 0) > 0) return awsRefused;
    return runOrFail(s, "list", null);
  }
  // A kind the listing could not read for a declared resource: listed again once per run, after the sign-in may have been given access.
  if (G.completed(F, "list", s.state) && cannotTellFamilies(s).has("aws") && (s.tried.get("list") ?? 0) === 0) return runOrFail(s, "list", null);
  if (G.completed(F, "list", s.state)) return scopeGuess(s, await decideFamilyLists(s));
  // The old backend's name, read while the code still holds its block (the backend edit replaces it).
  oldHost(s);
  // The account comes from the credentials and the regions from the code: the listing only reads, so neither is asked.
  if (!s.state.inputs.account) {
    const stop = await takeAccount(s);
    if (stop) return stop;
  }
  if (!G.listRegions(s.state.inputs, s.F.files).length) {
    const dflt = s.io.env.AWS_REGION || s.io.env.AWS_DEFAULT_REGION || "";
    return { kind: "usage", text: [`The code names no region behold can read. Pass --regions with the regions the resources are in${dflt ? `, such as ${dflt} (your credentials' default region)` : ", such as us-east-1"}.`], lines: [`${againLine(s)} --regions ${dflt || "'<region>'"}`], need: { what: "regions", default: dflt } };
  }
  // Where the new state goes is the first question: asked before the listing, so a run without it stops early. Its stop says the facts line itself.
  if (!stateChosen(s)) {
    s.factSaid = true;
    return stateStop(s);
  }
  if (!s.factSaid) {
    s.factSaid = true;
    s.say(factLine(s));
  }
  return runOrFail(s, "list", null);
}

/** Per folder, the providers in its code the listing does not cover, said once at the first stop: Match asks about each resource of them. */
function outsideProviders(s: Session): string[] {
  const out: string[] = [];
  for (const u of s.units()) {
    if (u.deployment) continue;
    const covered = listedFamilyNames(join(s.project, u.dir));
    const found = outsideResources(join(s.project, u.dir), covered.flatMap((f) => [f, ...providersOfFamily(f)]));
    if (!found.length) continue;
    const providers = [...new Set(found.map((o) => o.provider))];
    out.push(`${u.label}: the listing covers ${covered.join(" and ")} only. ${found.length} resource${found.length === 1 ? "" : "s"} of provider${providers.length === 1 ? "" : "s"} ${providers.join(", ")} ${found.length === 1 ? "is" : "are"} matched by hand or set aside at Match: ${found.map((o) => o.address).join(", ")}.`);
  }
  return out;
}

/** Whether the person has said where the new state lives, or chose to move to a new backend. */
function stateChosen(s: Session): boolean {
  const i = s.state.inputs;
  return s.state.choice === "stateless" || i.stateWhere === "local" || (i.stateWhere === "s3" && !!i.stateBucket);
}

/** The facts line above the wizard's first question, once. */
function factTop(s: Session): string[] {
  if (s.factShown || (!s.state.inputs.account && usesAws(s))) return [];
  s.factShown = true;
  return [dim(s.io.term!, factLine(s))];
}

/** The facts behold read and acts on: whose credentials, which regions. One line, said once. */
function factLine(s: Session): string {
  const regions: string[] = G.listRegions(s.state.inputs, s.F.files);
  // A scope variable behold set from the signed-in tool, not the shell: said as where it came from.
  const others = familyScopeLines(s).map((l) => Object.entries(s.kept.envFrom ?? {}).reduce((x, [n, from]) => x.replace(`(${n}).`, `(${from}).`), l));
  if (!usesAws(s)) return others.join(" ");
  return [`Account ${s.state.inputs.account}${s.o.account ? "" : " (your credentials)"}, region${regions.length === 1 ? "" : "s"} ${regions.join(", ")}${s.o.regions ? "" : " (your code)"}.`, ...others].join(" ");
}

/**
 * The account, from the credentials: taken without a question. With no
 * credentials, or ones behold cannot read, a stop that says so and how to fix
 * it. A --account the person passed is a guard: the listing's check refuses
 * credentials for another account, naming both.
 */
async function takeAccount(s: Session): Promise<Action | undefined> {
  const check = await s.get("/api/cold-start/check?run=list");
  const acct = ((check && check.checks) || []).find((c: Any) => c.key === "account");
  const found = acct && typeof acct.account === "string" ? acct.account : "";
  if (!found) {
    const why = acct && acct.text ? String(acct.text).replace(/^behold could not confirm which account these credentials are for: /, "").replace(/\.$/, "") : "";
    return { kind: "usage", text: [`behold could not read which account your credentials are for${why ? `: ${why}` : ""}.`, "Sign in to AWS in this shell (aws sso login, or set AWS_PROFILE), then run behold cold-start again."], need: { what: "credentials" } };
  }
  s.state.inputs.account = found;
  if (!s.o.status) s.save();
  return undefined;
}

/** An estate with no AWS listing: where the state goes is still asked first, then the facts line said once. */
function firstQuestion(s: Session): Action | undefined {
  if (!stateChosen(s)) {
    s.factSaid = true;
    return stateStop(s);
  }
  if (!s.factSaid) {
    s.factSaid = true;
    s.say(factLine(s));
  }
  return undefined;
}

/** The stop for where the new state goes: the one question before the listing. */
function stateStop(s: Session): Action {
  return {
    kind: "usage",
    text: [factLine(s), ...outsideProviders(s), `Say where the new state goes. --state local keeps a terraform.tfstate in each folder (recommended).${usesAws(s) ? " For a bucket: --state s3://<bucket>/<prefix>." : ""} To move to a new backend instead: --ending stateless.`],
    lines: [`${againLine(s)} --state local`],
    need: { what: "state" },
  };
}

/** The step-3 holds and runs: deployments named, every unit checked, each finding settled. */
async function decideCheck(s: Session): Promise<Action | undefined> {
  const F = { ...s.F, cut: s.state.cut };
  // Check again, chosen by the person: the engine's check of that folder runs again, whatever its record says.
  if (s.forceCheck.size) {
    if (s.forceCheck.delete("*")) for (const u of s.units() as Unit[]) s.forceCheck.add(u.key);
    const u = (s.units() as Unit[]).find((x) => s.forceCheck.has(x.key));
    if (u) s.forceCheck.delete(u.key);
    else s.forceCheck.clear();
    if (u) {
      s.tried.delete(`check@${u.key}`);
      return runOrFail(s, "check", u);
    }
  }
  if (G.completed(F, "check", s.state)) return undefined;
  const c = G.checkFacts(s.state, s.F);
  // Folders deployed more than once: each deployment named first.
  const holds: Hold[] = [];
  for (const f of c.folders) {
    if (!f.deployments.open) continue;
    const dir = f.dir;
    const files = (() => {
      try {
        return readdirSync(join(s.project, dir)).filter((n) => /^[a-z0-9][a-z0-9_-]*\.tfvars$/.test(n)).sort();
      } catch {
        return [];
      }
    })();
    const suggest = files.map((n) => `${n.replace(/\.tfvars$/, "")}:${n}`).join(",");
    holds.push({
      code: `deployments.${dir}`,
      text: f.question,
      detail: ["Name each deployment, with its variables file in the folder: <name>[:<file>], separated by commas."],
      choices: suggest ? [{ value: suggest, text: `the variables files in ${dir}: ${files.join(", ")}`, label: `${listWords(files.map((n) => n.replace(/\.tfvars$/, "")))} (from ${files.join(", ")})` }] : [],
      screen: { ask: `${G.folderLabel(dir, s.F)} is deployed more than once. Which deployments?`, typeLabel: "type the deployments", typeHint: "Each one as <name>[:<variables file>], separated by commas." },
      free: true,
      flag: answerFlag(`deployments.${dir}`, suggest || "<name>:<file>,<name>:<file>"),
      ...(suggest ? { recommend: suggest } : {}),
      apply: async (choice) => {
        const list = choice.split(",").map((x) => x.trim()).filter(Boolean).map((x) => {
          const [name = "", varFile = ""] = x.split(":");
          return { name, varFile, vars: "", account: "", estate: "" };
        });
        if (!list.length || !list.every((d) => DEPLOYMENT.test(d.name) && (!d.varFile || (VAR_FILE.test(d.varFile) && existsSync(join(s.project, dir, d.varFile)))))) return `Name each deployment in lowercase letters, digits, dashes and underscores, with a variables file that is in ${dir}.`;
        s.state.deployments[dir] = { asked: true, several: true, list };
        s.save();
        await s.refresh(true);
        return undefined;
      },
    });
  }
  if (holds.length) return { kind: "hold", holds };
  const order = G.readsFacts(s.F).order;
  const rows = G.inOrder(c.rows, order);
  // A variable a check calls sensitive: its value is never kept on disk.
  for (const r of rows) for (const x of r.findings || []) if (x.kind === "sensitive_variable" && varName(x) && !s.kept.secretNames.includes(varName(x))) s.kept.secretNames.push(varName(x));
  // Every unit checked; checked again once the values or the code changed since its check.
  for (const r of rows) {
    const rec = s.rec("check", r.unit);
    // A check is of its files and of the sign-in it ran with: a changed setting, kubeconfig or engine runs it again.
    const changed = rec && rec.endedAt && (codeStale(s, r, rec) || rec.envSha !== checkEnvPrint(s.io.coldStartRun?.env ?? s.io.env) || (r.findings.some((x: Any) => (x.kind === "unset_variable" || x.kind === "sensitive_variable") && s.secrets(r.unit)[varName(x)] !== undefined)));
    // A value answered in this process after the check ran: the check runs once more, so a first run with every answer goes on.
    const older = !!changed && !!rec && at(rec.startedAt) < s.valuesAt;
    if (!r.checked || (rec && rec.state !== "succeeded") || (changed && !r.ready)) {
      const key = `check@${r.key}`;
      const n = s.tried.get(key) ?? 0;
      // Once per answer: a value given after Match (one a matched resource gave) comes after earlier checks of the folder too.
      const answered = `check-after@${r.key}@${s.valuesAt}`;
      const afterAnswer = older && !s.tried.has(answered);
      if (n === 0 || (rec && rec.state !== "succeeded") || afterAnswer) {
        // Each answer earns its own check: the earlier tries were of other values.
        if (afterAnswer) {
          s.tried.set(answered, 1);
          s.tried.delete(key);
        }
        const a = runOrFail(s, "check", r.unit);
        if (a.kind === "run" && n > 0 && !older) continue;
        return a;
      }
      // The check ran and the facts still say it did not: they were read before its answer was written. Read them again once, rather than stop on "check it".
      const again = `reread@${r.key}`;
      if (!r.checked && n > 0 && !s.tried.has(again)) {
        s.tried.set(again, 1);
        s.forceReread = true;
        await s.refresh(true);
        return decideCheck(s);
      }
    }
  }
  // What every unit still asks, in one stop: each value once, however many folders need it.
  const asked: Hold[] = [];
  let firstFix: Action | undefined;
  for (const r of rows) {
    if (r.ready) continue;
    const out: Hold[] = [];
    const fixes: string[] = [];
    const v = G.valuesFacts(r, s.state, G.liveValues(r.unit && r.unit.data && r.unit.data.importsRun), Object.fromEntries(Object.keys(s.secrets(r.unit)).map((k) => [k, true])));
    for (const x of v.vars) {
      if (x.filled) continue;
      if ((s.F.later || []).includes(x.name)) continue;
      // A scope variable the family's setting in this shell gives (CLOUDFLARE_ACCOUNT_ID): taken, said with where, and the check runs again with it.
      if (!x.secret && takeScopeVar(s, undefined, x.name) === "again") return decideCheck(s);
      if (x.secret) await readAhead(s, r, x);
      out.push(valueHold(s, r, x, x.secret ? [] : findsFor(s, x.name, false)));
    }
    for (const m of (r.unit.root.modules || []).filter((m: Any) => m.copies && m.copies.length)) {
      if (!r.findings.some((f: Any) => f.kind === "module_source" || f.kind === "nested_module_source")) break;
      out.push(await moduleHold(s, r, m));
    }
    for (const x of r.findings) {
      if (x.kind === "unset_variable" || x.kind === "sensitive_variable") continue;
      if ((x.kind === "module_source" || x.kind === "nested_module_source") && out.some((h) => h.code.startsWith(`module.${r.dir}.`))) continue;
      fixes.push(`${r.label}/${G.needText(x)}`);
    }
    for (const h of out) {
      const same = asked.find((a) => a.flag === h.flag && (h.flag.startsWith("--var ") || h.flag.startsWith("export ")));
      // One question for every folder that asks the same value: its answer is given for each of them.
      if (same && same.units && h.units) same.units.push(...h.units);
      else asked.push(h);
    }
    if (fixes.length && !firstFix) firstFix = { kind: "fix", unit: r.unit, text: fixes };
  }
  if (asked.length) return { kind: "hold", holds: asked };
  if (firstFix) return firstFix;
  return { kind: "fix", text: c.open.length ? c.open : ["Check is not done yet."] };
}

const varName = (f: Any): string => String(f.address || "").replace(/^var\./, "") || (/Variable "([^"]+)"/.exec(String(f.message)) || [])[1] || "";

/**
 * The resource in a folder's code with an argument set to exactly var.<name>:
 * the one the engine can read the value back from once the folder is matched.
 */
export function codeHolder(dir: string, name: string): string {
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".tf"));
  } catch {
    return "";
  }
  for (const f of files) {
    const text = readFileSafeCli(join(dir, f));
    let current = "";
    for (const line of text.split("\n")) {
      const head = /^resource\s+"([^"]+)"\s+"([^"]+)"/.exec(line);
      if (head) current = `${head[1]}.${head[2]}`;
      else if (/^\S/.test(line)) current = "";
      if (current && new RegExp(`^\\s*[A-Za-z_][A-Za-z0-9_]*\\s*=\\s*var\\.${name}\\s*$`).test(line)) return current;
    }
  }
  return "";
}

/** Whether a pairs line of the unit names this resource: the engine reads a value back only from a matched resource. */
function holderPaired(s: Session, r: Any, holder: string): boolean {
  const u = r.unit || r;
  return pairsAddressesOf(join(s.project, r.dir, (u.data && u.data.pairs) || "pairs.jsonl")).includes(holder);
}

/**
 * Whether a secret of the folder waits for its Match: a resource of the
 * folder's own code holds it, no pairs line names that resource yet, and the
 * folder's match may still change (not matched yet, matched again once the
 * folders it reads are back, or open). Asked then, the read-back works; until
 * then the folder's other work and the other folders go on.
 */
function secretWaits(s: Session, r: Any, name: string): boolean {
  const holder = codeHolder(join(s.project, r.dir), name);
  if (!holder || holderPaired(s, r, holder)) return false;
  const p = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === r.key);
  if (!p) return true;
  const open = !p.hasPairs || p.stale || !p.section || !p.section.report || p.waiting.length > 0 || !!p.rematch || pairReadStale(s, r.unit);
  return open || (!p.ready && !p.leftOut);
}

/** Whether a variable is one a check called sensitive. */
function isSecret(s: Session, name: string): boolean {
  return s.secretNames().has(name) || (G.checkFacts(s.state, { ...s.F, later: [] }).rows as Any[]).some((r) => (r.findings || []).some((f: Any) => f.kind === "sensitive_variable" && varName(f) === name));
}

/** A secret's read ahead of its question, by variable name: its value or its failure, held in this process only, never kept or shown. */
const readAheadValues = new WeakMap<Session, Map<string, { status: number; body: Any }>>();

/**
 * A secret's read back done before its question is asked: it writes nothing
 * and runs no match. The import's read already in hand says the argument is
 * empty (emptyRead); else the engine reads the matched resource that holds it,
 * once per process. A read that gives no value is kept as noRead, so the
 * question asks once, keep the live value marked. A read that gives a value
 * is held in memory for the question's read course, which then uses it.
 */
async function readAhead(s: Session, r: Any, x: Any): Promise<void> {
  if (!x.secret || s.o.status || s.halt || (s.kept.noRead ?? {})[x.name]) return;
  // Only on the wizard's screens, where the question's read course uses this read in the same process.
  const o = s.o;
  const wizard = !!s.io.term && !o.plain && !o.json && !o.undo && !o.answers.length;
  if (typeof x.emptyRead === "string" && x.emptyRead) {
    s.kept.noRead = { ...(s.kept.noRead ?? {}), [x.name]: x.emptyRead };
    s.save();
    return;
  }
  if (x.readable || !wizard) return;
  const holder = codeHolder(join(s.project, r.dir), x.name);
  const unit = r.unit || r;
  if (!holder || !holderPaired(s, r, holder) || !unit.data || pairReadStale(s, unit)) return;
  const key = `readahead@${r.key}@${x.name}`;
  if (s.tried.has(key)) return;
  s.tried.set(key, 1);
  const res = await s.post("/api/cold-start/read-value", { root: r.dir, variable: x.name, inputs: s.inputs(unit) }).catch(() => null);
  if (!res) return;
  const at = res.status === 200 ? "" : noReadArg(s, r, x.name, res.body);
  if (at) {
    s.kept.noRead = { ...(s.kept.noRead ?? {}), [x.name]: at };
    s.save();
    return;
  }
  // A value, or a failure with its own words: the read course says it as it would have, with no second engine run.
  const m = readAheadValues.get(s) ?? new Map();
  m.set(x.name, res);
  readAheadValues.set(s, m);
}

function valueHold(s: Session, r: Any, x: Any, found: (Found & { pick?: boolean })[] = []): Hold {
  const code = `value.${r.key}.${x.name}`;
  // The units this question answers: its own, and each folder's that asks the same value with it (decideCheck adds them).
  const units: Unit[] = [r.unit || r];
  // A deployment of a folder deployed more than once is answered for itself: its flag names it, never a --var every unit takes.
  const own = s.deployedSeveral(r.unit);
  const give = (value: string) => s.give(x.name, value, units);
  if (x.secret) {
    // A resource whose argument is exactly this variable holds it: read back is offered once a pairs line of the folder names that resource.
    const holder = x.readable ? "" : codeHolder(join(s.project, r.dir), x.name);
    const paired = !!holder && holderPaired(s, r, holder);
    const read = x.readable || paired;
    const hold: Hold = {
      code,
      unit: r.key,
      units,
      text: `${r.label} needs the secret value of ${x.name}.`,
      detail: [x.readable ? x.where : paired ? `${holder} holds it, and ${r.label} is matched to it. behold can read it back from there, or set it in this shell. Either way behold keeps it in memory only.` : holder ? `${holder} holds it, and ${r.label} is matched without it, so the value is set in this shell. The wizard asks it with the echo off. behold keeps it in memory only.` : `Set it in this shell. The wizard asks it with the echo off. Either way behold keeps it in memory only.`, `${r.label} can also wait for it, set aside with the folders that read it: ${answerFlag(code, "aside")}, or [s] in the wizard ([Esc] at the prompt shows it).`],
      // Read back is offered only where a matched resource holds the value: else typing it is the one way, and nothing says otherwise.
      choices: read ? [{ value: "read", text: `Read it back from ${x.readable ? "the resource that holds it" : holder}.` }] : [],
      flag: read ? answerFlag(code, "read") : own ? answerFlag(code, "<value>") : exportLine(x.name),
      ...(read ? { recommend: "read" } : { exportLine: exportLine(x.name) }),
      secret: true,
      free: true,
      // The folder can always wait for it: [s] sets it aside, with the folders that read it.
      skipAs: { value: "aside", label: `set ${r.label} aside` },
      apply: async (choice) => {
        if (choice === "aside") return leaveForMe(s, r, code, [`${r.label} needs the secret value of ${x.name}.`, `Set it in this shell: ${exportLine(x.name)}`, `Then run ${againLine(s)}.`]);
        if (!s.kept.secretNames.includes(x.name)) s.kept.secretNames.push(x.name);
        if (choice !== "read") {
          give(choice);
          // Where it came from, never the value: Done names it as the value the person typed.
          s.kept.valueSources = { ...(s.kept.valueSources ?? {}), [x.name]: "typed" };
          s.save();
          return undefined;
        }
        // The value is read from a matched resource: match the folder first, as step 4 would.
        if (!existsSync(join(s.project, r.dir, r.unit.data.pairs)) || pairReadStale(s, r.unit)) {
          const ran = await s.run("pair", r.unit);
          if (!("record" in ran) || ran.record.state !== "succeeded") return `Match ${r.label} first. The value is read from a matched resource.`;
        }
        // A read done ahead of the question is used as it is: the engine runs once.
        const ahead = readAheadValues.get(s)?.get(x.name);
        readAheadValues.get(s)?.delete(x.name);
        const res = ahead ?? (await s.post("/api/cold-start/read-value", { root: r.dir, variable: x.name, inputs: s.inputs(r.unit) }));
        if (res.status !== 200 || typeof res.body.value !== "string") {
          const said = readBackFailed(s, r, x.name, res.body);
          // A read that gives the argument no value: no read brings it back. The same question offers keeping the live value, marked, with the reason.
          const at = noReadArg(s, r, x.name, res.body);
          if (!at || s.halt) return said;
          s.kept.noRead = { ...(s.kept.noRead ?? {}), [x.name]: at };
          s.save();
          keepLiveCourse(s, r, x, hold, at, give);
          return `${said} ${KEEP_LIVE_ASK}`;
        }
        give(res.body.value);
        s.kept.readBack[x.name] = r.dir;
        if (typeof res.body.address === "string" && res.body.address) s.kept.holders = { ...(s.kept.holders ?? {}), [x.name]: res.body.address };
        s.save();
        s.io.stderr(`Filled ${x.name} from ${res.body.address || "the matched resource"}. Runs from here get it.\n`);
        return undefined;
      },
    };
    // A read seen to give no value on an earlier pass: keeping the live value is the marked course from the start.
    const known = (s.kept.noRead ?? {})[x.name];
    if (known) keepLiveCourse(s, r, x, hold, known, give);
    // No read back: a secret used only in resource arguments needs no value to check and match the folder. Going on without it is the marked course.
    else if (!read) withoutCourse(s, r, x, hold, give);
    return hold;
  }
  const keep = (choice: string) => {
    give(choice);
    const f = found.find((y) => y.value === choice);
    s.kept.valueSources = { ...(s.kept.valueSources ?? {}), [x.name]: f ? f.source : "typed" };
    s.save();
    return undefined;
  };
  const pick = found.length ? found.find((f) => f.pick)?.value : undefined;
  if (found.length) {
    const first = found.find((f) => f.value === pick) ?? found[0]!;
    // One answer the evidence points to: said as the find. Several: the question, and each candidate with where.
    const ask = pick !== undefined ? `${r.label} needs ${x.name}. Found ${first.value} ${first.source}.` : `${r.label} needs ${x.name}. Choose a value.`;
    return {
      code,
      unit: r.key,
      units,
      text: ask,
      detail: [`Found: ${found.slice(0, 5).map((f) => `${f.value} (${f.source})`).join(", ")}${found.length > 5 ? `, and ${found.length - 5} more` : ""}.`, `Runs get it as TF_VAR_${x.name}. behold keeps it for the next run.`],
      screen: { ask, typeLabel: "type another value", ...(pick !== undefined ? {} : { noDefault: true }) },
      choices: [...found].sort((p1, p2) => Number(p2.value === pick) - Number(p1.value === pick)).map((f) => ({ value: f.value, text: `${f.value} (${f.source})`, label: `${f.value === pick ? "use " : ""}${f.value}${f.value === pick ? " (recommended)" : ""}`, source: f.source })),
      found,
      ...(pick !== undefined ? { pick } : {}),
      flag: own ? answerFlag(code, pick ?? "<value>") : varFlag(x.name, pick ?? "<value>"),
      free: true,
      apply: async (choice) => keep(choice),
    };
  }
  return {
    code,
    unit: r.key,
    units,
    text: `${r.label} needs a value for ${x.name}.`,
    detail: [`Give it with ${varFlag(x.name)}, or name a variables file in the folder with ${shellWord(`--var-file=${r.dir}=<file>`)}. Runs get it as TF_VAR_${x.name}. behold keeps it for the next run.`],
    choices: [],
    flag: own ? answerFlag(code, "<value>") : varFlag(x.name),
    free: true,
    apply: async (choice) => keep(choice),
  };
}

/**
 * Where a folder's code reads a secret variable, for going on without its
 * value: every use a resource argument (at any depth inside it), as
 * "<address>.<argument>"; or the uses that need the value to plan at all
 * (a provider block, the terraform block, a data source, a local, a module
 * call, a count or for_each, an output another folder reads), in words.
 */
export function withoutUses(s: { project: string; F: Any }, r: Any, name: string): { uses: string[] } | { needs: string[] } {
  const p = varPlaces(join(s.project, r.dir), name);
  const readers = Object.entries(G.readsFacts(s.F).per as Record<string, { reads: Any[] }>)
    .filter(([d, x]) => d !== r.dir && (x.reads || []).some((y: Any) => y.upstream === r.dir))
    .map(([d]) => G.folderLabel(d, s.F));
  const needs = [...p.others, ...(readers.length ? p.outputs.map((o) => `the output ${o}, which ${readers.join(" and ")} ${readers.length === 1 ? "reads" : "read"}`) : [])];
  if (needs.length || !p.args.length) return { needs };
  return { uses: p.args.map((a) => `${a.address}.${a.arg}`) };
}

/**
 * The value question of a secret with no read back, given a marked course
 * that needs no value: every use is a resource argument, so runs pass the
 * variable empty, and at Choose the plan asks to keep the live value where it
 * is used (an ignore of that argument, marked there). Typing it stays the
 * other course. A use that needs the value is said under the question.
 */
function withoutCourse(s: Session, r: Any, x: Any, hold: Hold, give: (v: string) => void): void {
  const w = withoutUses(s, r, x.name);
  if ("needs" in w) {
    if (w.needs.length) hold.detail = [...(hold.detail ?? []), `${r.label} needs the value to plan: ${x.name} is used in ${andWords(w.needs)}.`];
    return;
  }
  const typed = hold.apply!;
  hold.detail = [
    `${r.label} uses ${x.name} only in ${andWords(w.uses)}. ${WITHOUT_COURSE}`,
    `Or type it: the wizard asks it with the echo off, and the apply writes the value you type. behold keeps it in memory only.`,
    ...(hold.detail ?? []).slice(1),
  ];
  hold.choices = [{ value: "without", text: `Go on without ${x.name}.`, label: "go on without it: the plan asks to keep the live value where it is used (recommended)" }];
  hold.recommend = "without";
  hold.flag = answerFlag(hold.code, "without");
  delete hold.exportLine;
  hold.apply = async (choice) => {
    if (choice !== "without") return typed(choice);
    if (!s.kept.secretNames.includes(x.name)) s.kept.secretNames.push(x.name);
    give("");
    s.kept.without = { ...(s.kept.without ?? {}), [x.name]: w.uses };
    s.save();
    s.io.stderr(`Going on without ${x.name}: runs pass it empty, and the plan asks to keep the live value of ${andWords(w.uses)}.\n`);
    return undefined;
  };
}

/** The courses of going on without a secret, as the question says them. */
const WITHOUT_COURSE = "Go on without it: runs pass it empty, and the plan asks to keep the live value where it is used.";

const andWords = (xs: readonly string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The ask under a read that gives no value: the two courses, once. */
const KEEP_LIVE_ASK = "Keep the live value (recommended), or type it.";

/**
 * The argument a failed read back left empty, as "<address>.<argument>":
 * the server says so (noValue, from the engine's live_values) and names the
 * object; the argument is the engine's, else the one the code sets to the
 * variable on that object. "" for any other failure.
 */
export function noReadArg(s: { project: string }, r: Any, name: string, body: Any): string {
  if (!body || body.noValue !== true || typeof body.address !== "string" || !body.address) return "";
  const address = body.address as string;
  const arg = typeof body.attribute === "string" && body.attribute ? body.attribute : (varUses(join(s.project, r.dir)).get(name) ?? []).find((u) => u.address === address)?.arg ?? "";
  return arg ? `${address}.${arg}` : "";
}

/**
 * The value question of a secret no read returns, turned to its marked
 * course: keep the live value, by an ignore of the argument (an
 * ignore_changes edit kept as a secret one, which Done and the report list as
 * kept live, not in state). Typing it stays the other course. The hold is
 * changed in place, so the screen that asked shows it with the reason.
 */
function keepLiveCourse(s: Session, r: Any, x: Any, hold: Hold, at: string, give: (v: string) => void): void {
  const dot = at.lastIndexOf(".");
  const address = at.slice(0, dot);
  const arg = at.slice(dot + 1);
  const read = hold.apply!;
  hold.text = `${r.label} needs the secret value of ${x.name}. The live object keeps it, and its read leaves it empty.`;
  hold.detail = [
    `The provider's read gives ${at} no value, so the live object does not show it.`,
    `Keep the live value: behold adds ${arg} to the ignore_changes of ${address} in your code, runs pass ${x.name} empty, and the apply leaves the live secret as it is. The state holds no value for it.`,
    `Or type it: the wizard asks it with the echo off, and the apply writes the value you type. behold keeps it in memory only.`,
  ];
  hold.choices = [{ value: "keep", text: `Keep the live value of ${at}.`, label: "keep the live value (recommended)" }];
  hold.recommend = "keep";
  hold.flag = answerFlag(hold.code, "keep");
  delete hold.exportLine;
  hold.apply = async (choice) => {
    if (choice !== "keep") return choice === "read" ? `The provider's read gives ${at} no value. ${KEEP_LIVE_ASK}` : read(choice);
    if (!s.kept.secretNames.includes(x.name)) s.kept.secretNames.push(x.name);
    const unit = { key: r.key, dir: r.dir };
    const e = await s.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(address)}&attrs=${encodeURIComponent(arg)}`).catch(() => null);
    // An ignore already in the code: nothing to write, the live value is kept as it is.
    if (!(e && e.none && !e.edit)) {
      const err = await writeKeep(s, unit, address, [arg], e, true);
      if (err) return err;
    }
    give("");
    s.kept.keptLive = [...new Set([...(s.kept.keptLive ?? []), x.name])];
    s.save();
    s.io.stderr(`Kept the live value of ${at}: its changes are ignored in the code, and runs pass ${x.name} empty.\n`);
    return undefined;
  };
}

/**
 * A read back that failed, in the engine's words: its reason for the object
 * the pair names, from the dry run's report. A cause in the environment (a
 * provider that could not be configured or signed in) is a stop with its fix,
 * said once; any other cause is said under the question, where typing the
 * value is the other way.
 */
export function readBackFailed(s: { project: string; halt: Action | undefined }, r: Any, name: string, body: Any): string {
  const reason = typeof body.reason === "string" ? body.reason : "";
  const holder = typeof body.address === "string" && body.address ? body.address : "the resource that holds it";
  const said = reason ? `The engine could not read ${holder}. Its words:\n  ${G.engineQuote(reason)}` : body.error || "The value could not be read back.";
  if (reason && environmentCause(reason)) {
    const signIn = folderFamilies(join(s.project, r.dir)).map((f) => PUBLIC_FAMILIES[f.family].signIn);
    s.halt = { kind: "fix", unit: r.unit, text: [`${r.label}: ${name} could not be read back from ${holder}.`, ...said.split("\n"), `Fix the sign-in it names in this shell, then check again.${signIn.length ? ` Sign-in: ${signIn.join(" ")}` : ""}`] };
  }
  return said;
}

/** The folders' check rows that need a plain value for this variable. */
function needing(s: Session, name: string): Any[] {
  // Every folder that lacks it, the ones whose question waits for Match too.
  return (G.checkFacts(s.state, { ...s.F, later: [] }).rows as Any[]).filter((r) => (r.findings || []).some((f: Any) => (f.kind === "unset_variable" || f.kind === "sensitive_variable") && varName(f) === name));
}

/** The arguments that are exactly this variable, in every folder that needs it. */
function usesOf(s: Session, name: string): { row: Any; uses: VarUse[] }[] {
  return needing(s, name).map((row) => ({ row, uses: varUses(join(s.project, row.dir)).get(name) ?? [] }));
}

/**
 * The values a variable may take, each with where it was found
 * (src/cold-start-finds.ts). Before Match: the folders' variables files, the
 * CI logs, names, its validation and its type. With `live`, also the matched
 * resources whose argument is the variable. One is marked `pick` only when
 * the evidence points to it alone: a live value, the deployment's own file,
 * the CI log, a name, or live names that hold it. A file the deployment does
 * not name, a validation list or a type is a candidate, not evidence.
 */
function findsFor(s: Session, name: string, live: boolean): (Found & { pick?: boolean })[] {
  const rows = needing(s, name);
  if (!rows.length) return [];
  const dirs = [...new Set(rows.map((r) => join(s.project, r.dir)))];
  const roots = ((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir));
  const own = new Set(rows.map((r) => (r.deployment && r.deployment.varFile) || (s.state.varFiles || {})[r.dir]).filter(Boolean).map(String));
  const files = rows.flatMap((r) => fromFiles(s.project, join(s.project, r.dir), name));
  const uses = usesOf(s, name).flatMap((x) => x.uses);
  const logs = fromLogs(ciLogs(s), name, uses);
  const indexDir = userIndexDir(s.io.env);
  const listed = listedNames(indexDir, ((s.F.graph && s.F.graph.sources) || []).map((x: Any) => String(x.scopeKey || "")).filter(Boolean));
  const names = fromNames(roots, name, roots, listed);
  const type = varType(dirs, name);
  const complex = /^(list|map|object|set|tuple)\b/.test(type);
  // A map in the code that sets a key to the variable beside literal entries: the value the listed resources carrying those entries hold.
  const tagged = complex ? [] : fromTags(dirs, name, listedTags(indexDir, ((s.F.graph && s.F.graph.sources) || []).map((x: Any) => String(x.scopeKey || "")).filter(Boolean)), roots);
  const typed = complex ? [] : type === "bool" ? (["true", "false"] as const).map((value) => ({ value, source: "its type is bool", route: "file" as const })) : fromValidation(dirs, name);
  const fromLive = live
    ? usesOf(s, name).flatMap(({ row, uses: u }) => {
        const at = pairsReportAt(s.cache, row.dir, (row.unit && row.unit.deployment) || "");
        const report = existsSync(at) ? at : join(s.project, row.dir, `${(row.unit && row.unit.data && row.unit.data.pairs) || "pairs.jsonl"}.report.json`);
        return u.length && existsSync(report) ? liveFinds(row.dir, report, u, indexDir, cloudRead(s)) : [];
      })
    : [];
  const ownFiles = files.filter((f) => [...own].some((o) => f.source.endsWith(`/${o}`) || f.source === `in ${o}`));
  // A scope variable: what the environment implies (the active project, the default subscription, the account), as a candidate only.
  const scope = complex ? [] : fromScope(dirs, name, (kind) => (s.io.scopeValue ?? defaultScopeValue)(kind, s.io.env));
  // A variable a resource gives as its provider's account argument: the account variable the shell already holds, a candidate with its source.
  const account: Found[] = complex ? [] : Object.values(ACCOUNT_SCOPED).flatMap((how) => {
    const have = how && uses.some((u) => u.arg === how.arg && !u.list && !u.blocks) ? how.env.find((n) => s.io.env[n]) : undefined;
    return have ? [{ value: String(s.io.env[have]), source: `the ${have} variable in this shell`, route: "env" as const }] : [];
  });
  // A variable that names a kubernetes provider's context: each context of the kubeconfig that provider reads, a candidate.
  const contexts = complex ? [] : contextFinds(s, name);
  const all = mergeFinds(fromLive, ownFiles, logs, names, tagged, files, scope, contexts, account, typed);
  // Live names that hold the value where the code puts it: the ranking's evidence, said beside the candidate.
  const counted = all.map((f) => {
    const n = complex ? 0 : liveNameCount(roots, name, f.value, listed);
    return n ? { ...f, source: `${f.source}, ${n} live name${n === 1 ? "" : "s"} match`, count: n } : { ...f, count: 0 };
  });
  const evidence = new Set([...fromLive.length === 1 ? fromLive : [], ...ownFiles, ...logs, ...names, ...tagged].map((f) => f.value));
  for (const f of counted) if (f.count) evidence.add(f.value);
  // With nothing else to go on, the kubeconfig's current context (or its only one) is the pick.
  const context = contexts.find((f) => f.pick);
  if (!evidence.size && context) evidence.add(context.value);
  counted.sort((p1, p2) => Number(evidence.has(p2.value)) - Number(evidence.has(p1.value)) || p2.count - p1.count);
  const one = evidence.size === 1 ? [...evidence][0] : counted.length === 1 && !typed.length ? counted[0]!.value : undefined;
  return counted.map(({ count: _c, ...f }) => (f.value === one ? { ...f, pick: true } : f));
}

/**
 * Each given plain value that no live name carries while another value of the
 * same variable is in more: one question, the better-named value marked. A
 * typed value and a picked one are checked alike; "keep" is kept.
 */
function valueChecks(s: Session): Hold[] {
  const out: Hold[] = [];
  const roots: string[] = ((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir));
  if (!roots.length) return out;
  const indexDir = userIndexDir(s.io.env);
  const listed = listedNames(indexDir, ((s.F.graph && s.F.graph.sources) || []).map((x: Any) => String(x.scopeKey || "")).filter(Boolean));
  if (!listed.length) return out;
  const secret = s.secretNames();
  for (const name of s.kept.varNames) {
    const value = s.memory[name];
    if (value === undefined || secret.has(name) || (s.kept.valueChecked ?? {})[name] === value) continue;
    const have = liveNameCount(roots, name, value, listed);
    const others = [...new Set([...nameValues(roots, name, listed), ...roots.flatMap((d) => fromFiles(s.project, d, name).map((f) => f.value)), ...fromValidation(roots, name).map((f) => f.value)])].filter((v) => v !== value);
    const best = others.map((v) => ({ v, n: liveNameCount(roots, name, v, listed) })).sort((a, b) => b.n - a.n)[0];
    if (!best || best.n <= have) continue;
    const code = `value-check.${name}`;
    const ask = `${have ? `${have} live resource${have === 1 ? " is" : "s are"}` : "No live resource is"} named with ${value}. ${best.n} ${best.n === 1 ? "is" : "are"} named with ${best.v}. Use ${best.v}?`;
    out.push({
      code,
      text: ask,
      screen: { ask },
      detail: [`${name} is ${value} now. The live names suggest ${best.v}.`],
      choices: [
        { value: best.v, text: `use ${best.v} (recommended)`, label: `use ${name} = ${best.v} (recommended)`, source: `${best.n} live name${best.n === 1 ? "" : "s"} match` },
        { value: "keep", text: `keep ${value}`, label: `keep ${name} = ${value}`, source: `${have} live name${have === 1 ? "" : "s"} match` },
      ],
      recommend: best.v,
      fix: { var: name, value: best.v, explains: best.n },
      flag: varFlag(name, best.v),
      apply: async (choice) => {
        if (choice === "keep") {
          s.kept.valueChecked = { ...(s.kept.valueChecked ?? {}), [name]: value };
          s.save();
          return undefined;
        }
        // The same units the value was given for keep it.
        const scope = (s.kept.valueUnits ?? {})[name];
        s.give(name, choice, scope ? (s.units() as Any[]).filter((u) => scope.includes(String(u.key))) : undefined);
        s.kept.valueSources = { ...(s.kept.valueSources ?? {}), [name]: `${best.n} live names match` };
        s.kept.valueChecked = { ...(s.kept.valueChecked ?? {}), [name]: choice };
        s.save();
        return undefined;
      },
    });
  }
  return out;
}

/** One read of a resource's properties through the cloud's own API, read-only; {} when it cannot be read. */
function cloudRead(s: Session): CloudRead {
  return (listedType, nativeId, location) => {
    if (!/^AWS::/.test(listedType)) return {};
    const r = awsCall(s)(["cloudcontrol", "get-resource", "--type-name", listedType, "--identifier", nativeId, ...(location && location !== "global" ? ["--region", location] : []), "--output", "json"]);
    if (r.status !== 0) return {};
    try {
      const doc = JSON.parse(r.stdout) as { ResourceDescription?: { Properties?: string } };
      return JSON.parse(doc.ResourceDescription?.Properties ?? "{}") as Record<string, unknown>;
    } catch {
      return {};
    }
  };
}

/**
 * The variables Check lets Match run without, one rule for both kinds: a
 * resource of the folder's own code holds the value, so its match gives it.
 * Plain: with no value, no find before Match, and a use in varUses (an
 * argument that is the variable, a list of it alone, or either in a nested
 * block), asked after Match with the live value marked when the matched
 * resource carries it; a secret: read back from its holder once matched.
 * Match runs with such a variable unset: the engine pairs from the listing,
 * and an id that renders from the variable pairs once the value is given
 * (decidePair asks it first for a folder whose match is still open).
 */
/**
 * The secret variables no remaining code reads: every block that reads one is
 * a resource left out of the folder (at Match, or commented out), so nothing
 * needs its value. Each is said once, never asked, and its folder's runs get
 * an empty value for terraform's declaration. Once something reads it again
 * (its holder matched or put back) the empty value is taken back and it is
 * asked as before.
 */
export function unneededSecrets(s: Session): void {
  let rows: Any[] = [];
  try {
    rows = G.checkFacts(s.state, { ...s.F, later: [] }).rows;
  } catch {
    return;
  }
  const now: Record<string, Record<string, string[]>> = {};
  for (const r of rows) {
    const names = new Set<string>([...(r.findings || []).filter((f: Any) => f.kind === "sensitive_variable" || f.kind === "unset_variable").map(varName), ...[...s.emptyGiven].filter((k) => k.startsWith(`${r.key}\0`)).map((k) => k.split("\0")[1]!)]);
    for (const name of names) {
      if (!name || !isSecret(s, name)) continue;
      // Given by the person, for this unit or every one: theirs stands.
      if (!s.emptyGiven.has(`${r.key}\0${name}`) && (s.memory[name] !== undefined || (s.unitMemory[r.key] ?? {})[name] !== undefined || s.io.env[`TF_VAR_${name}`] !== undefined)) continue;
      const readers = variableReaders(join(s.project, r.dir), name);
      const left = leftOutOf(s, r.key);
      // Something must be left out that reads it: a variable nothing in the code reads is terraform's to ask about.
      if (!readers.length || readers.some((a) => !left.has(a))) continue;
      (now[r.key] ??= {})[name] = readers;
    }
  }
  for (const k of [...s.emptyGiven]) {
    const [key, name] = k.split("\0") as [string, string];
    if (now[key]?.[name]) continue;
    if (s.unitMemory[key]) delete s.unitMemory[key]![name];
    s.emptyGiven.delete(k);
    s.valuesAt = s.now();
  }
  for (const [key, names] of Object.entries(now)) {
    for (const [name, holders] of Object.entries(names)) {
      const k = `${key}\0${name}`;
      if (s.emptyGiven.has(k)) continue;
      s.unitMemory[key] = { ...(s.unitMemory[key] ?? {}), [name]: "" };
      s.emptyGiven.add(k);
      s.valuesAt = s.now();
      const label = s.units().find((u: Any) => String(u.key) === key)?.label ?? key;
      s.io.stderr(`${label}: ${name} is read only by ${listWords(holders)}, left out. behold gives ${label}'s runs an empty value for ${name} and goes on without asking it.\n`);
    }
  }
  s.unneeded = now;
}

function laterVars(s: Session): string[] {
  const out: string[] = [];
  const have = s.secrets();
  let rows: Any[] = [];
  try {
    rows = G.checkFacts(s.state, { ...s.F, later: [] }).rows;
  } catch {
    return [];
  }
  const names = new Set<string>(rows.flatMap((r: Any) => (r.findings || []).filter((f: Any) => f.kind === "unset_variable").map(varName)));
  for (const name of names) {
    if (!name || have[name] !== undefined) continue;
    if (needing(s, name).every((r) => s.unneeded[r.key]?.[name])) continue;
    if (!usesOf(s, name).some((x) => x.uses.length)) continue;
    if (findsFor(s, name, false).length) continue;
    out.push(name);
  }
  // A secret a resource of the folder's own code holds: read back from it once the folder is matched, so asked after Match.
  for (const r of rows) {
    for (const f of r.findings || []) {
      const name = f.kind === "sensitive_variable" ? varName(f) : "";
      if (!name || have[name] !== undefined || out.includes(name) || s.unneeded[r.key]?.[name]) continue;
      if (codeHolder(join(s.project, r.dir), name)) out.push(name);
    }
  }
  return out;
}

/** A plain variable's read-back from the live resource that holds it, as kept: the value and its resource, or the engine's reason. */
interface PlainRead {
  dir: string;
  print: string;
  address?: string;
  value?: string;
  note?: string;
}

/**
 * A plain variable the listing gave no value for, read back through the
 * engine (-read-variable) from the live resource of the folder's own code
 * that holds it, once a pairs line of the folder names that resource. The
 * read is kept with a hash of the pairs file, so it runs once per match;
 * --status reads only what a run kept. A sensitive variable never comes
 * here: its value is never kept or shown.
 */
async function readPlain(s: Session, row: Any, name: string): Promise<{ found?: Found; note?: string; stop?: Action }> {
  if (isSecret(s, name)) return {};
  // The engine reads the folder's own code: a resource in a module it calls is no holder for it.
  const holders = (varUses(join(s.project, row.dir)).get(name) ?? []).map((u) => u.address).filter((a) => !a.startsWith("module."));
  if (!holders.some((a) => holderPaired(s, row, a))) return {};
  const u = row.unit || row;
  const print = createHash("sha256").update(readFileSafeCli(join(s.project, row.dir, (u.data && u.data.pairs) || "pairs.jsonl"))).digest("hex");
  const said = (x: PlainRead) => (x.value !== undefined ? { found: { value: x.value, source: `on the live ${x.address || holders[0]}, read back`, route: "live" as const } } : x.note ? { note: x.note } : {});
  const had = (s.kept.plainRead ?? {})[name];
  if (had && had.dir === row.dir && had.print === print) return said(had);
  if (s.o.status) return {};
  const res = await s.post("/api/cold-start/read-value", { root: row.dir, variable: name, inputs: s.inputs(u) });
  let got: PlainRead;
  if (res.status === 200 && typeof res.body.value === "string") got = { dir: row.dir, print, address: typeof res.body.address === "string" ? res.body.address : "", value: res.body.value };
  else {
    const halted = s.halt;
    const note = readBackFailed(s, row, name, res.body);
    // A sign-in the engine could not make is the stop built for it, with its fix: read again once it is fixed, so not kept.
    if (s.halt && s.halt !== halted) {
      const stop = s.halt;
      s.halt = halted;
      return { note, stop };
    }
    got = { dir: row.dir, print, note };
  }
  s.kept.plainRead = { ...(s.kept.plainRead ?? {}), [name]: got };
  s.save();
  return said(got);
}

/** One variable Match left for later, as its question: a secret with its read-back once its holder is matched, a plain value with what the matched resources give, else read back from the one that holds it. */
async function laterHold(s: Session, row: Any, name: string): Promise<Hold | Action> {
  if (isSecret(s, name)) {
    await readAhead(s, row, { name, secret: true });
    return valueHold(s, row, { name, secret: true });
  }
  const found = findsFor(s, name, true);
  if (found.length) return valueHold(s, row, { name, secret: false }, found);
  const back = await readPlain(s, row, name);
  if (back.stop) return back.stop;
  if (back.found) return valueHold(s, row, { name, secret: false }, [{ ...back.found, pick: true }]);
  const h = valueHold(s, row, { name, secret: false });
  if (back.note) {
    h.detail = [...(h.detail ?? []), back.note];
    h.note = back.note;
  }
  return h;
}

/** After Match: each variable left for it, with what the matched resources give. A secret whose holder is not matched yet waits for its folder's match; the rest go on. */
async function decideLater(s: Session): Promise<Action | undefined> {
  const names: string[] = (s.F.later || []).filter((n: string) => s.secrets()[n] === undefined);
  if (!names.length) return undefined;
  const holds: Hold[] = [];
  for (const name of names) {
    const row = needing(s, name).find((r) => !secretWaits(s, r, name));
    if (!row) continue;
    const h = await laterHold(s, row, name);
    if ("kind" in h) return h;
    holds.push(h);
  }
  return holds.length ? { kind: "hold", holds } : undefined;
}

async function moduleHold(s: Session, r: Any, m: Any): Promise<Hold> {
  const code = `module.${r.dir}.${m.name}`;
  // The diff is part of the question: the person reads it before answering.
  const shown = await s.get(`/api/cold-start/module-edit?root=${encodeURIComponent(r.dir)}&name=${encodeURIComponent(m.name)}`);
  return {
    code,
    unit: r.key,
    text: `Module ${m.name} in ${r.label} comes from ${m.source}. A copy is in this repository at ${m.copies[0]}.`,
    detail: shown && shown.edit ? ["This edit points its source at the copy:", ...shown.edit.diff] : [(shown && (shown.none || shown.error)) || "The edit could not be worked out."],
    ...(shown && shown.edit ? { screen: { ask: `${r.label}'s module ${m.name} comes from ${m.source}. Point ${m.name} at the copy in ${m.copies[0]}?`, body: shown.edit.diff } } : {}),
    choices: [{ value: "use-copy", text: "Use the copy: write the edit above" }],
    flag: answerFlag(code, "use-copy"),
    recommend: "use-copy",
    apply: async (choice) => {
      if (choice !== "use-copy") return `${choice} is not a choice here: use-copy.`;
      const edit = await s.get(`/api/cold-start/module-edit?root=${encodeURIComponent(r.dir)}&name=${encodeURIComponent(m.name)}`);
      if (!edit || !edit.edit) return (edit && (edit.none || edit.error)) || "The edit could not be worked out.";
      // The file changed since the diff was shown, other than by this run's own edits: show the new one and ask again.
      const stale = s.editGuard(shown && shown.edit, edit.edit);
      if (stale) return stale;
      const res = await s.post("/api/cold-start/module-edit", { root: r.dir, name: m.name, sha: edit.edit.sha });
      if (res.status !== 200) return res.body.error || "The edit was refused.";
      s.noteEdit(res.body.file || edit.edit.file);
      s.io.stderr(`Edited ${res.body.file}.\n`);
      // The code changed: the folder is checked again in this pass.
      s.tried.delete(`check@${r.key}`);
      await s.refresh(true);
      return undefined;
    },
  };
}

/**
 * The values a unit's pairing reads, hashed: the engine's arguments as the
 * runner builds them from the run's inputs, the variables files and typed
 * values they name, each TF_VAR_ of a variable the folder's own code declares,
 * and each shell setting this recovery answered. A pairing that read another
 * hash was of other values than a run would get now.
 */
export function pairReadPrint(s: Session, unit: Unit): string {
  const inputs = s.inputs(unit);
  const rootDir = join(s.project, unit.dir);
  const h = createHash("sha256");
  for (const a of COLD_START_RUN_TABLE.pair.argv(inputs, { store: dataDir(s.io.env), unit: unitFiles(unit.dir, inputs, "<unit>") })) h.update(a).update("\0");
  h.update(String(inputs.vars || "")).update("\0");
  if (inputs.varFile) h.update(readFileSafeCli(join(rootDir, inputs.varFile))).update("\0");
  const declared = new Set(personFiles(rootDir).flatMap((f) => [...readFileSafeCli(join(rootDir, f)).matchAll(/^\s*variable\s+"([^"]+)"/gm)].map((m) => m[1]!)));
  const env = unitEnv("engine", s.io.env, "<unit>", inputs);
  for (const k of Object.keys(env).filter((k) => k.startsWith("TF_VAR_") && declared.has(k.slice(7))).sort()) h.update(`${k}=`).update(String(env[k])).update("\0");
  for (const n of [...(s.kept.envSet ?? [])].sort()) h.update(`${n}=`).update(String(s.io.env[n] ?? "")).update("\0");
  // Each folder this one reads, recovered or not: its recovery changes what the code's names and ids resolve to.
  for (const [dir, done] of upstreamsDone(s, unit)) h.update(`upstream ${dir}=${done}`).update("\0");
  return h.digest("hex");
}

/** The folders of this repository a unit reads, each with whether every unit of it is recovered in the ending taken. */
function upstreamsDone(s: Session, unit: Unit): [string, boolean][] {
  try {
    const reads: Any[] = (G.readsFacts(s.F).per[unit.dir] || { reads: [] }).reads || [];
    const ups = [...new Set(reads.map((x) => x.upstream).filter((d: unknown): d is string => typeof d === "string" && d !== unit.dir))].sort();
    if (!ups.length) return [];
    const rows: Any[] = s.state.choice === "state" ? G.stateFacts(s.state, s.F).rows : s.state.choice === "stateless" ? G.statelessFacts(s.state, s.F).rows : [];
    return ups.map((d) => {
      const mine = rows.filter((r) => r.dir === d);
      return [d, mine.length > 0 && mine.every((r) => r.done)];
    });
  } catch {
    return [];
  }
}

/**
 * Whether a unit's last pairing read other values than a run would get now: a
 * variable, a read-back or a sign-in answered since. Until import blocks are
 * written from it; from then on the plan holds the matches.
 */
function pairReadStale(s: Session, unit: Unit): boolean {
  const was = (s.kept.pairRead ?? {})[unit.key];
  const rec = s.rec("pair", unit);
  if (!was || !rec || rec.state !== "succeeded" || rec.runId !== was.runId) return false;
  const since = at(rec.startedAt);
  const written = [s.rec("imports", unit), s.rec("pairimports", unit)].some((x) => !!x && x.state === "succeeded" && at(x.startedAt) >= since);
  if (written) return false;
  // --status in another process holds no secret the walk was given: its print cannot match, and that alone says nothing changed. The walk's own next step is the answer.
  if (s.o.status && secretsAbsent(s, unit)) return false;
  return was.print !== pairReadPrint(s, unit);
}

/** Whether a secret variable this unit's code declares has no value in this process: the walk had it in memory only. */
function secretsAbsent(s: Session, unit: Unit): boolean {
  const declared = declaredVariables(join(s.project, unit.dir));
  const given = s.secrets(unit);
  return [...s.secretNames()].some((n) => declared.has(n) && given[n] === undefined && s.io.env[`TF_VAR_${n}`] === undefined);
}

/** A reader's read edit was written (pointed at its upstream's recovered state, or at its published outputs): it is matched again before anything else of it. */
function readerRepointed(s: Session, dir: string): void {
  s.kept.repointed = { ...(s.kept.repointed ?? {}), [dir]: new Date(s.now()).toISOString() };
  s.save();
}

/**
 * The one rule, in both endings, for when a folder that reads another
 * folder is matched: after its upstream is back (its state recovered, or its
 * outputs published) and after its own read edit is written. "wait" while an
 * upstream is back and the edit is still to write: a pairing then is of the
 * old read, so none is made and none of its questions is asked. "again" when
 * the edit was written after its newest pairing. "" otherwise.
 */
export function readerPairing(s: Session, r: Any): "wait" | "again" | "" {
  const h = G.orderFacts(s.state, s.F).holds[r.key];
  if (h && G.READER_HOLDS.includes(h.kind)) return "wait";
  const when = (s.kept.repointed ?? {})[r.dir];
  const rec = s.rec("pair", r.unit);
  if (when && (!rec || at(rec.startedAt) < at(when))) return "again";
  return "";
}

/** Match: every unit matched, each open match settled or left out knowingly. */
async function decidePair(s: Session): Promise<Action | undefined> {
  // A value no live name carries, where another value is in many: asked once, before any matching runs.
  const suspect = valueChecks(s);
  if (suspect.length) return { kind: "hold", holds: suspect };
  const F = { ...s.F, cut: s.state.cut };
  const gate = s.F.gitGate;
  // A folder's leave-out stands for the resources it was given for: a match that opens another one asks about that one, the folder's others stay in the walk.
  if (narrowLeftOut(s)) s.save();
  const p = G.pairFacts(s.state, s.F);
  const rows = G.inOrder(p.rows, G.readsFacts(s.F).order);
  // Matches from an old log first: each log read once per unit.
  if (s.kept.logs.length) {
    for (const r of rows) {
      for (const log of s.kept.logs) {
        if ((s.kept.logsRead[r.key] || []).includes(log)) continue;
        if (gateHold(s, gate)) return gateHold(s, gate);
        const lr = s.rec("logpairs", r.unit);
        if (lr && lr.state !== "succeeded" && lr.state !== "running" && (s.tried.get(`logpairs@${r.key}`) ?? 0) > 0) return failedAction(s, "logpairs", lr, r.unit);
        return { kind: "run", run: "logpairs", unit: r.unit, extra: { log } };
      }
    }
  }
  // A pairing of other values than a run would get now is matched again before any of its matches is shown.
  // So is a folder whose read moved onto another folder's published outputs since its match: its import ids may render from them now.
  const repointed = (r: Any) => readerPairing(s, r) === "again" && !s.tried.has(`pair@${r.key}`);
  const reread = new Set(rows.filter((r: Any) => pairReadStale(s, r.unit) || repointed(r)).map((r: Any) => r.key));
  if (!reread.size && G.completed(F, "pair", s.state)) return undefined;
  const todo: Unit[] = [];
  for (const r of rows) {
    if (!r.accountListed) return { kind: "fix", unit: r.unit, text: [`${r.label}: list its account ${r.account} first. Run behold cold-start with --account ${r.account} and credentials for it.`] };
    const rec = s.rec("pair", r.unit);
    if (reread.has(r.key)) s.tried.delete(`pair@${r.key}`);
    // A reader whose upstream is back and whose read is not pointed at it yet: a pairing now would be of the old read, so it waits for the edit.
    if (readerPairing(s, r) === "wait") continue;
    const want = reread.has(r.key) || !r.hasPairs || (r.section && !r.section.report) || r.stale || r.rematch || (rec && rec.state !== "succeeded") || (!r.section && rec && rec.state === "succeeded" && !s.tried.has(`pair@${r.key}`)) || (r.cannotTell.length > 0 && rec && rec.state === "succeeded" && listedSince(s, at(rec.startedAt)) && !s.tried.has(`pair@${r.key}`));
    if (!want) continue;
    // A folder whose upstream state came back: matched again, its earlier tries forgotten.
    if (r.rematch && rec && rec.state === "succeeded") s.tried.delete(`pair@${r.key}`);
    if (gateHold(s, gate)) return gateHold(s, gate);
    const a = runOrFail(s, "pair", r.unit);
    if (a.kind !== "run") return a;
    todo.push(r.unit);
  }
  // A folder of another family than AWS waits for an engine that pairs that family's listing.
  const fp = familyPairs(s, todo);
  if (fp.units.length) return { kind: "pairs", units: fp.units };
  if (fp.stop) return fp.stop;
  // Matches whose only evidence is tags: confirmed per folder before anything else of the folder.
  for (const r of rows) {
    // A folder waiting on another folder is asked nothing yet: it is matched again once that folder is back.
    if (r.waiting.length) continue;
    const report = (r.section && r.section.report) || {};
    const out = new Set(s.kept.matchOut[r.key] || []);
    const confirm = tagOnlyMatches(report).filter((x) => !out.has(x.address) && !(s.kept.confirmed ?? {})[`${r.key}|${x.address}`]);
    if (!confirm.length) continue;
    const no = s.kept.confirmNo ?? {};
    return { kind: "hold", holds: confirm.map((x) => (no[`${r.key}|${x.address}`] ? matchHold(s, r, report, { address: x.address, type: x.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0], candidates: [] }) : confirmHold(s, r, x))) };
  }
  for (const r of rows) {
    if (r.ready || !r.open) continue;
    const report = (r.section && r.section.report) || {};
    const out = new Set(s.kept.matchOut[r.key] || []);
    // A resource of a provider the listing does not cover: matched by hand or set aside, as in the page.
    const outsideOpen: Any[] = (r.outside || []).flatMap((g: Any) => g.items).filter((x: Any) => x.course === "open");
    const outsideAt = new Set(outsideOpen.map((x: Any) => x.address));
    // Not listed: a question too, with what the logs, an old state and the listing's unclaimed objects offer.
    const notListed: Any[] = Array.isArray(report.unpaired)
      ? (report.unpaired as Any[]).filter((u: Any) => u && u.status === "not_listed" && (r.unpaired || []).includes(u.address)).map((u: Any) => ({ address: u.address, type: u.type, reason: "", notListed: true, candidates: [] }))
      : ((report.notListed || report.not_listed || []) as Any[]).flatMap((n: Any) => (n.addresses || []).filter((a: string) => (r.unpaired || []).includes(a)).map((a: string) => ({ address: a, type: n.type, reason: "", notListed: true, candidates: [] })));
    const open: Any[] = [...(report.ambiguous || []), ...(report.unmatched || []), ...notListed].filter((raw: Any) => !out.has(raw.address) && !outsideAt.has(raw.address));
    if (outsideOpen.length) {
      const holds: Hold[] = [];
      for (const x of outsideOpen) {
        const hand = { value: "id:<import id>", text: `Type its import id: a match by hand${x.importId ? `. ${x.importId}` : ""}`, label: "type its import id" };
        // An id the CI logs print for it: offered before typing.
        const fromLog = logIdsAt(ciLogs(s), x.address).map(({ id, at }) => ({ value: `id:${id}`, text: `${id} (the CI log)`, label: id, source: `the CI log line for ${x.address}, ${at}` }));
        const h = x.canSetAside ? await setAsideHold(s, r, x.address, `${x.address} is of provider ${(r.outside.find((g: Any) => g.items.includes(x)) || {}).provider}, which the listing does not cover.`, [...fromLog, hand]) : { code: `set-aside.${r.key}.${x.address}`, unit: r.key, text: `${x.address} is of a provider the listing does not cover. Give its import id.`, choices: [...fromLog, hand], flag: answerFlag(`set-aside.${r.key}.${x.address}`, "id:<import id>"), apply: async () => undefined };
        const setAside = h.apply;
        h.apply = async (choice: string) => {
          if (!choice.startsWith("id:")) return choice === "write" && x.canSetAside && setAside ? setAside(choice) : `${choice} is not a choice here.`;
          const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line: G.handPairLine(x.address, choice.slice(3)), ...(r.deployment ? { deployment: r.deployment } : {}) });
          if (res.status !== 200) return res.body.error || "The line was refused.";
          s.io.stderr(`Added the match to ${res.body.file}.\n`);
          await s.refresh(true);
          return undefined;
        };
        holds.push(h);
      }
      return { kind: "hold", holds };
    }
    // Only resources whose kind the listing could not read: the stop below names them.
    if (!open.length && r.cannotTell.length) continue;
    // Every open match answered out: those are left out, and Match of the folder is settled. The folder's paired resources stay in the walk.
    if (!open.length) {
      leaveOut(s, r);
      continue;
    }
    // A value Match left for later that this folder needs: asked first, with what the matched resources give. An open match's id may render from it, and the folder is matched again with it.
    // A secret whose holder is not matched yet can be read back from nothing: it waits for the match, and the open matches come first.
    const valuesFirst = ((s.F.later || []) as string[]).filter((n) => s.secrets(r.unit)[n] === undefined).flatMap((n) => needing(s, n).filter((x) => x.key === r.key && !(isSecret(s, n) && secretWaits(s, x, n))).map((row) => ({ n, row })));
    if (valuesFirst.length) {
      const holds: Hold[] = [];
      for (const { n, row } of valuesFirst) {
        const h = await laterHold(s, row, n);
        if ("kind" in h) return h;
        holds.push(h);
      }
      return { kind: "hold", holds };
    }
    // Parents first: a resource whose import id is built from another open one waits for it.
    const openAddrs = new Set(open.map((raw: Any) => raw.address));
    const holds: Hold[] = [];
    const waiting: string[] = [];
    for (const raw of open) {
      if (parentsOf(raw).some((p) => openAddrs.has(p))) waiting.push(raw.address);
      else holds.push(matchHold(s, r, report, raw));
    }
    holds.push({
      code: `leave-out.${r.key}`,
      unit: r.key,
      // The count is of what the person can see: the questions above, the ones waiting on them, and any behold cannot ask yet, named.
      text: (() => {
        const later = ((report.undetermined || []) as Any[]).map((x: Any) => x && x.address).filter((a: string) => a && !out.has(a) && !openAddrs.has(a));
        const n = open.length + later.length;
        return `Or leave ${n === 1 ? "the one" : `the ${n}`} still open in ${r.label} out${later.length ? `, ${later.join(", ")} among them (behold cannot ask for ${later.length === 1 ? "it" : "them"} yet)` : ""}. ${n === 1 ? "It stays" : "They stay"} out of the state and ${n === 1 ? "plans as an add" : "plan as adds"}.`;
      })(),
      choices: [{ value: "yes", text: "Leave them out" }],
      flag: answerFlag(`leave-out.${r.key}`, "yes"),
      alt: true,
      apply: async (choice) => {
        if (choice !== "yes") return `${choice} is not a choice here: yes.`;
        leaveOut(s, r);
        unneededSecrets(s);
        s.F.later = laterVars(s);
        return undefined;
      },
    });
    const note = waiting.length ? [`${waiting.length} more in ${r.label} wait for these: their import ids are built from them. behold asks about them after this answer: ${waiting.join(", ")}.`] : undefined;
    return { kind: "hold", holds, ...(note ? { note } : {}) };
  }
  // Every open match of a folder answered out leaves it out: Match may be done now.
  if (G.completed({ ...s.F, cut: s.state.cut }, "pair", s.state)) return undefined;
  const cannot = rows.filter((r: Any) => r.cannotTell.length);
  if (cannot.length) return { kind: "fix", text: cannotTellWords(cannot.flatMap((r: Any) => r.cannotTell)) };
  return { kind: "fix", text: p.open.length ? p.open : ["Match is not done yet."] };
}

/**
 * The set-aside: a resource's block commented out in place, with the guide's
 * marker line above it, so the plan has no add for it. The wizard's own edit,
 * shown as a diff first. `why` says why this resource; `more` adds choices.
 */
async function setAsideHold(s: Session, r: { key: string; dir: string; label: string }, address: string, why: string, more: Hold["choices"] = []): Promise<Hold> {
  const code = `set-aside.${r.key}.${address}`;
  const q = `root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(address)}`;
  // A refused set-aside says why (another block reads it, say): its error is the text, not a generic line.
  const shown = await s.request(`/api/cold-start/set-aside?${q}`).then((x) => x.json()).catch(() => null);
  const e = shown && shown.edit;
  return {
    code,
    unit: r.key,
    text: e ? `${why} This edit comments its block out in ${e.file}, under a line that marks it. Then the plan has no add for it.` : `${why} ${(shown && (shown.none || shown.error)) || (shown ? "The guide's server answered no edit for it." : "behold could not ask its own server for the edit.")}`,
    detail: e ? e.diff : [],
    ...(e && !more.length ? { screen: { ask: `Comment ${address} out in ${e.file}, so the plan does not make it?`, body: e.diff } } : {}),
    choices: [...(e ? [{ value: "write", text: "Set it aside" }] : []), ...more],
    flag: answerFlag(code, e ? "write" : more[0] ? more[0].value : "write"),
    ...(e ? { recommend: "write" } : {}),
    apply: async (choice: string) => {
      if (choice !== "write") return undefined;
      const now = await s.get(`/api/cold-start/set-aside?${q}`).catch(() => null);
      if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
      const stale = s.editGuard(e, now.edit);
      if (stale) return stale;
      const w = await s.post("/api/cold-start/set-aside", { root: r.dir, address, sha: now.edit.sha });
      if (w.status !== 200) return w.body.error || "The edit was refused.";
      s.noteEdit(w.body.file || now.edit.file);
      s.io.stderr(`Edited ${w.body.file}: ${address} is set aside.\n`);
      await s.refresh(true);
      return undefined;
    },
  };
}

/** The hold that writes a folder's estate.chdf.hcl, with the other name it may take. */
function estateFileHold(s: Session, r: Any): Action {
  const u = r.unit;
  return {
    kind: "hold",
    holds: [
      {
        code: `estate-file.${r.dir}`,
        unit: r.key,
        text: `behold writes this file as ${r.dir === "." ? "" : `${r.dir}/`}estate.chdf.hcl.`,
        detail: (r.written || !recordsGiven(s) ? String(r.fileText) : estateFileText(r.deployment ? "" : r.name, s.state.inputs.bucket || "", s.state.inputs.bucketRegion || "", chosenStore(s))).split("\n"),
        choices: [{ value: "write", text: "Write this file" }],
        flag: answerFlag(`estate-file.${r.dir}`, "write"), recommend: "write",
        apply: async (choice) => {
          if (choice !== "write") return `${choice} is not a choice here: write.`;
          const i = G.runInputs(s.state, s.F.files, s.F.graph, u);
          const res = await s.post("/api/cold-start/estate-file", { root: u.dir, inputs: { ...(u.deployment ? { deployment: u.deployment } : { estate: G.estateForUnit(s.state, u) }), bucket: i.bucket, bucketRegion: i.bucketRegion, ...(i.records ? { records: i.records } : {}) } });
          if (res.status !== 200) return res.body.error || "The file was refused.";
          s.io.stderr(`Wrote ${res.body.file}.\n`);
          await s.refresh(true);
          return undefined;
        },
      },
      ...(r.deployment ? [] : [{ ...estateNameHold(s, r, `Or give ${r.label} another name than ${r.name}.`), alt: true }]),
    ],
  };
}

/** The two courses for a resource of a type the tool cannot mark, as the engine's documentation gives them. behold builds neither. */
export const UNMARKED_COURSES = [
  "It can live in a folder of its own beside this one, with no estate file and its own state, imported there with terraform.",
  "Or it can be written as resources of types the tool marks: a chart, say, rendered as manifests.",
];

/**
 * A generated value whose provider imports no such value (the engine's dry
 * run says so): its old value cannot be kept. Two courses, neither marked:
 * take a new value, which the folder's plan then makes and writes to what
 * reads it, run only on a typed yes at its apply; or leave it and its readers
 * out for now, their blocks commented out (the edits shown first), so the
 * folder's other resources go on.
 */
async function newOrLeaveHold(s: Session, r: Any, g: Any): Promise<Hold> {
  const code = `lost.${r.key}.${g.address}`;
  const readers: string[] = [...new Set<string>((g.consumers || []).map((c: Any) => String(c.address)).filter((a: string) => a && a !== g.address))];
  // Readers first: a block another block reads is set aside only once its readers are.
  const order = [...readers, g.address];
  const shown = await Promise.all(order.map((a) => s.request(`/api/cold-start/set-aside?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(a)}`).then((x) => x.json()).catch(() => null)));
  const diffs = shown.flatMap((x: Any, i: number) => (x && x.edit ? [`${order[i]} (${x.edit.file}):`, ...x.edit.diff.map((l: string) => `  ${l}`)] : []));
  const readWords = readers.length ? listWords(readers) : "";
  const ask = `${g.address} held a value that only the lost state had. Its provider imports no such value, so the old one cannot be kept.${readWords ? ` ${readWords} ${readers.length === 1 ? "reads" : "read"} it.` : ""}`;
  const courses = [
    `Take a new value: ${r.label}'s plan makes a new ${g.address}${readWords ? ` and writes it to ${readWords}, a change to ${readers.length === 1 ? "that live resource" : "those live resources"}` : ""}. Its apply runs on a typed yes.`,
    `Leave it${readers.length ? " and its readers" : ""} out for now: behold comments out ${listWords(order)}, and the rest of ${r.label} goes on.`,
    ...diffs,
  ];
  return {
    code,
    unit: r.key,
    text: ask,
    detail: courses,
    screen: { ask, body: courses, noDefault: true },
    choices: [
      { value: "new", text: `Take a new value${readWords ? ` and rewrite ${readWords}` : ""}`, label: `take a new value${readWords ? ` and rewrite ${readWords}` : ""}` },
      { value: "leave", text: `Leave it${readers.length ? " and its readers" : ""} out for now`, label: `leave it${readers.length ? " and its readers" : ""} out for now` },
    ],
    flag: answerFlag(code, "new|leave"),
    apply: async (choice: string) => {
      if (choice === "new") {
        s.state.generated = { ...(s.state.generated || {}), [r.key]: { ...((s.state.generated || {})[r.key] || {}), [g.address]: "accept" } };
        s.save();
        // The folder is planned with the new value: its dry run runs again.
        s.tried.delete(`dryrun@${r.key}`);
        await s.refresh(true);
        return undefined;
      }
      if (choice !== "leave") return `${choice} is not a choice here: new or leave.`;
      for (const a of order) {
        const q = `root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(a)}`;
        // The refusal's own words when there is no edit: another block reads it, say.
        const now = await s.request(`/api/cold-start/set-aside?${q}`).then((x) => x.json()).catch(() => null);
        if (!now || !now.edit) return `${a}: ${(now && (now.none || now.error)) || "there is no edit to write."}`;
        const w = await s.post("/api/cold-start/set-aside", { root: r.dir, address: a, sha: now.edit.sha });
        if (w.status !== 200) return w.body.error || "The edit was refused.";
        s.noteEdit(w.body.file || now.edit.file);
        s.io.stderr(`Edited ${w.body.file}: ${a} is set aside.\n`);
      }
      await s.refresh(true);
      return undefined;
    },
  };
}

/**
 * "Leave it for me": the folder is set aside, as a skip sets it aside, and
 * the other folders go on. A folder that cannot be set aside (another folder
 * reads it, it was set aside once, or it is the last one) stops with `stop`.
 */
async function leaveForMe(s: Session, r: Any, code: string, stop: string[], why?: string): Promise<string | undefined> {
  // The person leaves it: it is set aside until they pick it again, and the folders that read it wait with it.
  const d = asideFolder(s, r.key, true);
  // The last folder with work, left whole for a reason Done can say: it is set aside and kept so, and the walk ends at Done, which names it.
  const last = !d && why ? asideFolder(s, r.key, true, true) : "";
  if (last) {
    s.setAside(last, true);
    s.kept.asideWhy = { ...(s.kept.asideWhy ?? {}), [last]: why! };
    s.kept.asideDone = { ...(s.kept.asideDone ?? {}), [last]: s.asidePrint(last) };
    s.save();
    s.io.stderr(`${asideLabel(s, last)} is set aside. ${why}\n`);
    await s.refresh(true);
    return undefined;
  }
  if (d) {
    if (why) {
      s.kept.asideWhy = { ...(s.kept.asideWhy ?? {}), [d]: why };
      s.save();
    }
    const waits = [...readersOf(s, d.includes("#") ? [] : [d]).keys()];
    s.setAside(d, true);
    s.io.stderr(`${asideLabel(s, d)} is set aside.${waits.length ? ` ${listWords(waits.map((x) => G.folderLabel(x, s.F)))} ${waits.length === 1 ? "reads" : "read"} it and ${waits.length === 1 ? "waits" : "wait"} with it.` : ""} behold goes on with the other folders. It stays set aside until you pick it again at the end, or its code, variables file or answers change.\n`);
    await s.refresh(true);
    return undefined;
  }
  // Nothing else goes on without it: the walk stops here, on the person's word, and the next run asks it again.
  s.halt = { kind: "fix", unit: r.unit, text: [...stop, `Left for you: ${r.label} is the last folder with work, so behold stops here. Run ${againLine(s)} once it is done.`], chosen: true };
  return "Left for you.";
}

/** The sentence a replace question says when the engine shows the provider keeps the one forcing argument in state alone. */
export const IGNORE_UNREAD_NOTE = "The provider does not read this argument from the cloud, so the value the import shows is the provider's default. Ignoring it keeps the live resource as it is.";
/** The same, for several forcing arguments. */
export const IGNORE_UNREAD_NOTES = "The provider does not read these arguments from the cloud, so the values the import shows are the provider's defaults. Ignoring them keeps the live resource as it is.";

/** The sentence a replace question says when nothing shows which value is the live one. */
export const IMPORT_READ_NOTE = "An import may fill an argument the cloud does not return with the provider's default, so the value it read may differ from the live one.";

/** One argument forcing a replace, as the engine's proof names it: the plan's path key, its reference, and whether it is proven unread. */
export type ReplaceProof = { key: string; path: string; proven: boolean; follows?: string[] };

/**
 * The replaces a dry run names only because another replace or refusal of the
 * same run makes them: every forcing path of each names, in the engine's
 * follows_from, a resource that has its own question (`asked`). Each is
 * answered to the question at the head of its chain, which it is said under.
 */
export function followingReplaces(proofs: Map<string, ReplaceProof[]> | null, open: readonly string[], asked: (a: string) => boolean): Map<string, string> {
  const anchor = new Map<string, string>();
  if (!proofs) return anchor;
  const head = (f: string): boolean => !anchor.has(f) && (asked(f) || open.includes(f));
  for (let grew = true; grew; ) {
    grew = false;
    for (const a of open) {
      if (anchor.has(a)) continue;
      const l = proofs.get(a);
      if (!l || !l.length) continue;
      const heads = l.map((p) => (p.follows ?? []).find((f) => f !== a && head(f)));
      if (!heads.every((x): x is string => !!x)) continue;
      anchor.set(a, heads[0]!);
      grew = true;
    }
  }
  // Each follower said under the question its chain ends at.
  const top = (a: string): string => {
    let x = a;
    for (let i = 0; anchor.has(x) && i < 100; i++) x = anchor.get(x)!;
    return x;
  };
  return new Map([...anchor.keys()].map((a) => [a, top(a)]));
}

/** The sentence a question says for the replaces that follow from its own resource's replace. */
export function followWords(after: readonly string[]): string {
  const n = after.length;
  return `${n} more follow${n === 1 ? "s" : ""} from this: the dry run would replace ${listWords([...after])} only because this one is replaced. The dry run runs again after your answer.`;
}

/**
 * Evidence that the value an import read for every argument forcing a
 * replace is the provider's own: the plan names the paths that force it, and
 * the engine's classification lists each of them, matched by its full path,
 * as proven under unread_replace_paths (the provider keeps it in state alone:
 * its read hands a planned value back). Then ignoring them keeps the live
 * object as it is. The proof says the provider never observes the live
 * value; it leaves open whether the live value equals the code.
 */
export function replaceNotReadBack(proofs: Map<string, ReplaceProof[]> | null, x: { address: string; forced?: boolean; forcingPaths?: string[] }): boolean {
  const l = proofs && proofs.get(x.address);
  const paths = x.forcingPaths || [];
  if (!l || !x.forced || !paths.length) return false;
  return paths.every((k) => l.some((p) => p.key === k && p.proven));
}

/**
 * The narrowest ignore_changes references for a replace's forcing paths: the
 * engine's reference for each (`access_config[0].enabled`), cut before a set
 * element, which ignore_changes cannot index. Without the engine's names, the
 * top-level arguments the plan gave (attrs).
 */
export function ignoreRefs(proofs: Map<string, ReplaceProof[]> | null, x: { address: string; attrs: string[]; forcingPaths?: string[] }): string[] {
  const l = proofs && proofs.get(x.address);
  const paths = x.forcingPaths || [];
  if (!l || !paths.length) return x.attrs;
  const refs: string[] = [];
  for (const k of paths) {
    const p = l.find((q) => q.key === k);
    if (!p) return x.attrs;
    const cut = p.path.split("[...]")[0]!.replace(/\.$/, "");
    if (!cut) return x.attrs;
    refs.push(cut);
  }
  return [...new Set(refs)];
}

/**
 * A replace of an import whose code sets an argument otherwise than the
 * import read it: one question, never a dead end. Ignore it in the code
 * (the lifecycle edit), set the code to what the import read (a plain value
 * only, never a sensitive one), or leave it for the person. "Ignore" is
 * recommended only on evidence (`notRead`); without it no choice is marked.
 */
async function importReplaceHold(s: Session, r: Any, x: Any, line: string, notRead: boolean, stop: string[]): Promise<Hold> {
  const code = `ignore.${r.key}.${x.address}`;
  const attrs: string[] = x.refs || x.attrs;
  const what = attrs.join(", ");
  const e = await s.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(x.address)}&attrs=${encodeURIComponent(attrs.join(","))}`).catch(() => null);
  const ignore = e && e.edit ? e.edit : null;
  // One plain argument the import read, marked sensitive nowhere: its edit writes that value into the code.
  const attr = attrs.length === 1 && !x.sensitive && x.read && Object.prototype.hasOwnProperty.call(x.read, attrs[0]) ? attrs[0]! : "";
  const setQ = attr ? `root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(x.address)}&attr=${encodeURIComponent(attr)}&value=${encodeURIComponent(JSON.stringify(x.read[attr]))}` : "";
  const g = setQ ? await s.get(`/api/cold-start/argument-edit?${setQ}`).catch(() => null) : null;
  const set = g && g.edit ? g.edit : null;
  const recommend = notRead && ignore ? "ignore" : undefined;
  const choices: Hold["choices"] = [
    ...(ignore ? [{ value: "ignore", text: `Ignore ${what} in the code: ${G.IGNORE_COST}`, label: "ignore it in the code" }] : []),
    ...(set ? [{ value: "set", text: `Set the code to what the import read: ${attr} = ${JSON.stringify(x.read[attr])}`, label: "set the code to what the import read" }] : []),
    { value: "leave", text: "Leave it for me: the folder waits, and the other folders go on", label: "leave it for me" },
  ];
  const note = recommend ? (attrs.length === 1 ? IGNORE_UNREAD_NOTE : IGNORE_UNREAD_NOTES) : IMPORT_READ_NOTE;
  const after: string[] = Array.isArray(x.after) ? x.after : [];
  const body = [note, ...(after.length ? [followWords(after)] : []), ...(ignore ?["Ignore it in the code:", ...ignore.diff] : []), ...(set ? ["Set the code to what the import read:", ...set.diff] : [])];
  return {
    code,
    unit: r.key,
    text: line,
    detail: body,
    screen: { ask: `terraform would make ${x.address} again: ${what} in the code differs from what the import read.`, body, ...(recommend ? {} : { noDefault: true }) },
    choices,
    flag: answerFlag(code, choices.map((c) => c.value).join("|")),
    ...(recommend ? { recommend } : {}),
    apply: async (choice: string) => {
      if (choice === "leave") return leaveForMe(s, r, code, stop);
      if ((choice === "ignore" || choice === "write") && ignore) {
        const w = await s.lifecycleEdit(r.dir, x.address, attrs, ignore);
        if ("error" in w) return w.error;
        s.io.stderr(`Edited ${w.file}: ${x.address} ignores ${what}. It plans again.\n`);
      } else if (choice === "set" && set) {
        const now = await s.get(`/api/cold-start/argument-edit?${setQ}`).catch(() => null);
        if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
        const stale = s.editGuard(set, now.edit);
        if (stale) return stale;
        const w = await s.post("/api/cold-start/argument-edit", { root: r.dir, address: x.address, attr, value: x.read[attr], sha: now.edit.sha });
        if (w.status !== 200) return w.body.error || "The edit was refused.";
        s.noteEdit(w.body.file || now.edit.file);
        s.io.stderr(`Edited ${w.body.file || now.edit.file}: ${x.address} sets ${attr} to what the import read. It plans again.\n`);
      } else return `${choice} is not a choice here: ${choices.map((c) => c.value).join(", ")}.`;
      s.replanned.delete(`failed:${r.key}`);
      await s.refresh(true);
      return undefined;
    },
  };
}

/** The addresses a folder's pairing report names: paired, open and unpaired. */
function reportAddresses(report: Any): string[] {
  return ["paired", "ambiguous", "unmatched", "undetermined", "unpaired"].flatMap((k) => ((report && report[k]) || []) as Any[]).map((x) => x && x.address).filter((a): a is string => typeof a === "string");
}

/** Whether the engine's pairing offered any candidate for an address, or for an instance of it. */
function engineCandidates(report: Any, address: string): boolean {
  const open = ["ambiguous", "unmatched", "undetermined"].flatMap((k) => ((report && report[k]) || []) as Any[]);
  return open.some((x) => x && (x.address === address || String(x.address || "").startsWith(`${address}[`)) && Array.isArray(x.candidates) && x.candidates.length > 0);
}

/** A leave-out as the server answers it: the blocks that go, readers first, each with its edit; or why it cannot be written; or, for one instance, what its for_each reads. */
type LeavePlan = { order: string[]; edits: Map<string, Any>; error?: string; wide?: string; orderOnly?: string[]; readers?: string[]; keeps?: { subs: Any[]; edits: Any[] } };

/** What leaving a resource out takes: its block, and every block that reads it, found reader by reader. */
async function leavePlan(s: Session, r: Any, address: string): Promise<LeavePlan> {
  const seen = [address];
  const edits = new Map<string, Any>();
  let firstOrderOnly: string[] = [];
  let firstReaders: string[] = [];
  // The block each reader leaves with: the chain a refusal further down is said along.
  const via = new Map<string, string>();
  // Per block asked, its readers that only order after it.
  const ordersOnly = new Map<string, string[]>();
  for (let i = 0; i < seen.length && i < 60; i++) {
    const a = seen[i]!;
    const q = new URLSearchParams({ root: r.dir, address: a });
    for (const x of seen) q.append("along", x);
    const res = await s.request(`/api/cold-start/set-aside?${q}`).then((x) => x.json()).catch(() => null);
    if (res && res.wide && a === address) return { order: [], edits, wide: String(res.expr || "") };
    if (a === address && res && Array.isArray(res.orderOnly)) firstOrderOnly = res.orderOnly.filter((x: unknown): x is string => typeof x === "string");
    if (res && Array.isArray(res.orderOnly)) ordersOnly.set(a, res.orderOnly.filter((x: unknown): x is string => typeof x === "string"));
    if (a === address && res && Array.isArray(res.readers)) firstReaders = res.readers.filter((x: unknown): x is string => typeof x === "string");
    if (!res || !res.edit) {
      const why = (res && (res.error || res.none)) || "behold could not ask its own server for the edit.";
      // A refusal on a reader: each step of the chain from the asked block to it said first, then the refusal.
      const chain: string[] = [];
      for (let x = a; via.has(x); x = via.get(x)!) {
        const up = via.get(x)!;
        chain.unshift((ordersOnly.get(up) ?? []).includes(x) ? `${x} orders after ${up} through depends_on, so it leaves with ${up}.` : `${x} reads a value of ${up} that the live object gives, so it leaves with ${up}.`);
      }
      return { order: [], edits, error: [...chain, why].join(" "), readers: firstReaders, orderOnly: firstOrderOnly };
    }
    edits.set(a, res.edit);
    for (const y of (res.readers || []) as string[]) {
      if (seen.includes(y)) continue;
      seen.push(y);
      via.set(y, a);
    }
  }
  const order = [...seen].reverse();
  // The readers that stay: each reference to an argument a leaving block sets, put back as that block's own expression.
  const keeps = await keepReaders(s, r, order);
  return { order, edits, orderOnly: firstOrderOnly, ...(keeps && keeps.subs.length ? { keeps } : {}) };
}

/** The edits that keep a leave-out's readers, as the server answers them for the blocks in `order`. */
async function keepReaders(s: Session, r: Any, order: string[]): Promise<{ subs: Any[]; edits: Any[] } | undefined> {
  const res = order.length ? await keepReadersQuery(s, r, order) : null;
  return res && Array.isArray(res.subs) && Array.isArray(res.edits) ? { subs: res.subs, edits: res.edits } : undefined;
}

function keepReadersQuery(s: Session, r: Any, order: string[]): Promise<Any> {
  const q = new URLSearchParams({ root: r.dir });
  for (const x of order) q.append("along", x);
  return s.request(`/api/cold-start/keep-readers?${q}`).then((x) => x.json()).catch(() => null);
}

/** Write a leave-out: each block commented out, readers first, the server checking that every reader leaves with it. */
async function writeLeave(s: Session, r: Any, order: string[], why: string): Promise<string | undefined> {
  // The readers that stay first: once they read their own copy of each value, the blocks can go.
  const kept = await keepReadersQuery(s, r, order);
  for (const e of (kept && Array.isArray(kept.edits) ? kept.edits : []) as Any[]) {
    const w = await s.post("/api/cold-start/keep-readers", { root: r.dir, along: order, file: e.file, sha: e.sha });
    if (w.status !== 200) return w.body.error || "The edit was refused.";
    s.noteEdit(w.body.file || e.file);
    const n = ((kept.subs || []) as Any[]).filter((x) => x.file === e.file).length;
    s.io.stderr(`Edited ${w.body.file || e.file}: ${n} reference${n === 1 ? "" : "s"} to ${listWords([...new Set(((kept.subs || []) as Any[]).filter((x) => x.file === e.file).map((x) => String(x.target)))])} now ${n === 1 ? "reads its" : "read their"} own value.\n`);
  }
  for (const a of order) {
    const q = new URLSearchParams({ root: r.dir, address: a });
    for (const x of order) q.append("along", x);
    const now = await s.request(`/api/cold-start/set-aside?${q}`).then((x) => x.json()).catch(() => null);
    if (!now || !now.edit) return `${a}: ${(now && (now.error || now.none)) || "there is no edit to write."}`;
    const w = await s.post("/api/cold-start/set-aside", { root: r.dir, address: a, sha: now.edit.sha, along: order });
    if (w.status !== 200) return w.body.error || "The edit was refused.";
    s.noteEdit(w.body.file || now.edit.file);
    s.io.stderr(`Edited ${w.body.file || now.edit.file}: ${a} is set aside${why}.\n`);
  }
  return undefined;
}

/** The words for a leave-out's edits: each reader kept and the expression put in its reference's place, then each block, its file, and its diff. */
function leaveDiffs(p: LeavePlan): string[] {
  const k = p.keeps;
  const kept = k && k.subs.length
    ? [
        `${k.subs.length === 1 ? "1 reference stays: it reads an argument the block sets in its own code, and that expression takes its place" : `${k.subs.length} references stay: each reads an argument the block sets in its own code, and that expression takes its place`}, so terraform computes the same value.`,
        ...k.subs.map((x: Any) => `  ${x.file}:${x.line}${String(x.place).includes(":") ? "" : ` (${x.place})`}: ${x.ref} becomes ${x.expr}`),
        ...k.edits.flatMap((e: Any) => [`${e.file}:`, ...(e.diff as string[]).map((l) => `  ${l}`)]),
      ]
    : [];
  return [
    ...kept,
    ...p.order.flatMap((a) => {
      const e = p.edits.get(a);
      return e ? [`${a} (${e.file}):`, ...(e.diff as string[]).map((l) => `  ${l}`)] : [];
    }),
  ];
}

/** The blocks a leave-out takes with it, counted, each with whether it is matched: a matched one leaves the recovery too. */
export function readerWords(readers: readonly string[], paired: readonly string[]): string {
  const n = readers.length;
  const m = readers.filter((x) => paired.includes(x)).length;
  return `${n} block${n === 1 ? "" : "s"} ${n === 1 ? "reads" : "read"} it and ${n === 1 ? "leaves" : "leave"} with it${m ? `, ${m} of them matched` : ""}: ${readers.map((x) => `${x} (${paired.includes(x) ? "paired: will be left out too" : "not paired"})`).join(", ")}.`;
}

/**
 * A resource the plan of a folder being recovered would make: one question,
 * whatever brought it there (never matched, left out at Match, read by
 * another block, or one instance of a for_each). Match it now; leave it out,
 * its block and the blocks that read it commented out; keep it for later, the
 * same edit, its block set aside for the person to put back after the
 * recovery; or leave it for the person. Making it is never offered.
 */
/**
 * How a dry run's stop asks the same question: its own code and first line,
 * the engine's words quoted first, the replaces that follow from this
 * resource, whether matching it again is a course (a refused pair is matched
 * already), and the course to mark (set it aside, for a live resource the
 * move keeps for later).
 */
type AddAsk = { code?: string; ask?: string; lead?: string[]; follows?: string[]; after?: string[]; noMatch?: boolean; prefer?: "later"; unmarked?: boolean };

async function addHold(s: Session, r: Any, address: string, report: Any, stop: string[], adds: string[], o: AddAsk = {}): Promise<Hold> {
  const code = o.code ?? `add.${r.key}.${address}`;
  // A resource a module makes leaves with the module call's instance that makes it: its module block, or one key of its for_each.
  const inModule = moduleInstanceOf(address);
  const target = inModule ?? address;
  const block = target.replace(/\[[^\]]*\]$/, "");
  const lo = [...leftOutOf(s, r.key)];
  const left = lo.some((x) => x === address || x.startsWith(`${address}[`));
  const own = await leavePlan(s, r, target);
  // One instance whose for_each reads something an edit cannot narrow: only its whole block can leave.
  const whole = own.wide !== undefined ? await leavePlan(s, r, block) : undefined;
  const plan = whole ?? own;
  // A leave-out refused further down the chain still names the asked block's own readers: the depends_on course needs only those.
  const readers = plan.error && !whole ? (own.readers ?? []).filter((x) => x !== target && x !== block) : plan.order.filter((x) => x !== target && x !== block);
  const paired = pairsAddressesOf(join(s.project, r.dir, (r.unit && r.unit.data && r.unit.data.pairs) || "pairs.jsonl"));
  const known = [...new Set([...paired, ...reportAddresses(report), ...adds])];
  const siblings = whole ? known.filter((x) => x.startsWith(`${block}[`) && x !== address && !(inModule && x.startsWith(`${target}.`))) : [];
  // Every resource the module call's instance makes, as the plan, the match and the report name them: all leave with it.
  const under = (x: string, at: string) => x.startsWith(`${at}.`) || x.startsWith(`${at}[`);
  const takes = inModule ? known.filter((x) => under(x, whole ? block : target)).sort() : [];
  const takenMatched = takes.filter((x) => paired.includes(x));
  const writable = !plan.error && plan.order.length > 0;
  // Every reader only orders after it: dropping each one's depends_on entry, then leaving it out alone, is the narrower edit.
  // The full leave-out need not be writable: once those entries go, the block leaves alone.
  const depsOnly = (writable || !!plan.error) && !whole && !inModule && readers.length > 0 && readers.every((x) => (own.orderOnly ?? []).includes(x)) ? readers : undefined;
  // A Match question answered "leave it out" again after "match it now": the match is declined, and not offered once more.
  const declined = ((s.kept.matchDeclined ?? {})[r.key] ?? []).includes(address);
  // Recovery brings back what exists: with no candidate from the engine's pairing, leaving it out is marked.
  // A module's resource: its call's instance left out is marked; the whole block only when no other instance of it is matched. Otherwise it is left for the person.
  const noCandidate = !engineCandidates(report, address);
  const recommend0 = inModule ? (noCandidate && writable && !takenMatched.length && !(whole && siblings.some((x) => paired.includes(x))) ? (whole ? "block" : "out") : "leave") : !plan.error && !whole && noCandidate ? "out" : undefined;
  // One course is always marked: the narrower edit when every reader only orders after it, and leaving it for the person when nothing else can be.
  // A live resource the dry run stops on: setting its block aside (with its readers) is marked, whatever the pairing offered.
  const preferred = o.unmarked ? (writable && whole ? "block" : writable ? "out" : "leave") : o.prefer === "later" ? (writable && !whole && !inModule ? "later" : writable && whole ? "block" : writable ? "out" : "leave") : undefined;
  const recommend = preferred ?? (depsOnly && (recommend0 === "out" || (plan.error && noCandidate)) ? "order" : (recommend0 ?? "leave"));
  const rec = (v: string) => (recommend === v ? " (recommended)" : "");
  // terraform plans the folder whole: with no leave-out written, every matched resource of it imports in the same apply as this one.
  const waitsWhole = !writable && !depsOnly && !whole;
  const matchedHere = paired.filter((x) => x !== address && !x.startsWith(`${address}[`));
  const lastHere = waitsWhole && !asideFolder(s, r.key, true);
  const stranded = waitsWhole && matchedHere.length
    ? `terraform plans ${r.label} as one configuration, so its ${matchedHere.length === 1 ? "1 matched resource imports" : `${matchedHere.length} matched resources import`} together with ${address}. Leaving it for you sets ${r.label} aside with ${matchedHere.length === 1 ? "it" : "them"}${lastHere ? ", and Done names it with the reason" : ", and the other folders go on"}.`
    : "";
  const directReaders = (own.readers ?? []).filter((x) => !(own.orderOnly ?? []).includes(x));
  const whyAside = waitsWhole && matchedHere.length
    ? `its ${matchedHere.length === 1 ? "1 matched resource is" : `${matchedHere.length} matched resources are`} outside the state. The plan would make ${address}${directReaders.length ? `, which ${listWords(directReaders)} ${directReaders.length === 1 ? "reads" : "read"} by a value the live object gives` : ""}. Match ${address} by hand, then pick ${r.label} again.`
    : undefined;
  const ask = o.ask ?? `The plan would make ${address}${left ? ", which was left out at Match" : ""}.`;
  const notes = [
    ...(o.lead ?? []),
    ...(o.follows && o.follows.length ? [`${o.follows.length} more follow${o.follows.length === 1 ? "s" : ""} from this: the dry run would replace ${listWords(o.follows)}, ${o.follows.length === 1 ? "which reads" : "which read"} it.`] : []),
    ...(o.after && o.after.length ? [followWords(o.after)] : []),
    ...(inModule ? [`${address} is made by ${target}. Leaving it out takes ${takes.length === 1 ? "this resource" : `all ${takes.length} of its resources`} with it: ${listWords(takes)}.${takenMatched.length ? ` ${listWords(takenMatched)} ${takenMatched.length === 1 ? "is" : "are"} matched and leave${takenMatched.length === 1 ? "s" : ""} the match too.` : ""}`] : []),
    ...(readers.length && !plan.error ? [readerWords(readers, paired)] : []),
    ...(depsOnly ? [`${depsOnly.length === 1 ? `${depsOnly[0]} only orders` : `${listWords(depsOnly)} only order`} after it, through depends_on. Dropping that entry keeps ${depsOnly.length === 1 ? "it" : "them"} in ${r.label}.`] : []),
    ...(whole ? [`${target} is one instance of ${block}, whose for_each is ${own.wide}. The edit that takes it out covers the whole block${siblings.length ? `, with ${listWords(siblings)}` : ""}.`] : []),
    // The wider leave-out's refusal is said only when no narrower edit is offered.
    ...(plan.error && !depsOnly ? [plan.error] : []),
    // No leave-out to write and no narrower edit: the folder's matched resources wait with it, said with what leaving it does.
    ...(stranded ? [stranded] : []),
    // A secret only this resource holds was left out with it: the plan read an empty value for it.
    ...Object.entries(s.unneeded[r.key] ?? {})
      .filter(([, holders]) => holders.includes(address) || holders.includes(target))
      .map(([name]) => `It holds the secret ${name}. ${address} is left out, so ${r.label}'s runs pass ${name} empty and nothing reads it.`),
  ];
  // Each course's edits under its own name, exactly as its answer writes them: the depends_on entries dropped, then the block alone.
  const orderDiffs: string[] = [];
  if (depsOnly) {
    for (const reader of depsOnly) {
      const q = new URLSearchParams({ root: r.dir, address: reader, drop: target });
      const e = await s.request(`/api/cold-start/set-aside?${q}`).then((x) => x.json()).catch(() => null);
      if (e && e.edit) orderDiffs.push(`${reader} (${e.edit.file}):`, ...(e.edit.diff as string[]).map((l) => `  ${l}`));
    }
    const mine = own.edits.get(target);
    if (mine) orderDiffs.push(`${target} (${mine.file}):`, ...(mine.diff as string[]).map((l) => `  ${l}`));
  }
  const wideDiffs = leaveDiffs(plan);
  const body = [...notes, ...(orderDiffs.length ? [`Keep ${depsOnly!.length === 1 ? "its reader" : "its readers"}, drop the depends_on entry:`, ...orderDiffs, ...(wideDiffs.length ? ["Leave it out with its readers:", ...wideDiffs] : [])] : wideDiffs)];
  const keptN = plan.keeps ? plan.keeps.subs.length : 0;
  const outText = `behold comments out ${listWords(plan.order)}${keptN ? `, puts each kept reader's value in place of ${keptN === 1 ? "its reference" : `its ${keptN} references`}` : ""}, then plans ${r.label} again`;
  const choices: Hold["choices"] = [
    // A module's resource already left out at Match: its Match question has nothing more to write, so it is not offered again.
    ...((inModule && left) || declined || o.noMatch ? [] : [{ value: "match", text: "Match it now: back to its Match question, to type its import id or leave it out", label: "match it now" }]),
    ...(depsOnly ? [{ value: "order", text: `Keep ${listWords(depsOnly)}: drop ${depsOnly.length === 1 ? "its" : "their"} depends_on entry for ${address}, then leave ${address} out alone${rec("order")}`, label: `keep ${depsOnly.length === 1 ? "its reader" : "its readers"}, drop the depends_on entry${rec("order")}` }] : []),
    ...(writable && !whole ? [{ value: "out", text: `${inModule ? `Leave ${target} out` : o.unmarked ? "Leave it out for now" : "Leave it out"}: ${outText}${rec("out")}`, label: `${inModule ? `leave ${target} out` : o.unmarked ? "leave it out for now" : "leave it out"}${readers.length ? " with its readers" : ""}${rec("out")}` }] : []),
    ...(writable && whole ? [{ value: "block", text: `Leave the whole block out: ${outText}${rec("block")}`, label: `leave the whole block ${block} out${rec("block")}` }] : []),
    ...(writable && !whole && !inModule && !o.unmarked
      ? [
          o.prefer === "later"
            ? { value: "later", text: `Set it aside: ${outText}. Its ${readers.length ? "blocks are" : "block is"} marked in the code, for you to put back after the move${rec("later")}`, label: `set it aside${readers.length ? " with its readers" : ""}${rec("later")}` }
            : { value: "later", text: "It is new: keep it for later. Its block is set aside in the code, for you to put back after the recovery", label: "it is new: keep it for later" },
        ]
      : []),
    { value: "leave", text: `Leave it for me: the folder waits, ${lastHere ? "and Done names it" : "and the other folders go on"}${rec("leave")}`, label: `leave it for me${rec("leave")}` },
  ];
  return {
    code,
    unit: r.key,
    // A dry run's stop says its engine's words in the detail only, quoted on their own lines.
    text: o.ask ? ask : [`${ask} If it exists, match it. If it is new, take it out and set its block aside.`, ...notes].join(" "),
    detail: body,
    screen: { ask, body, ...(recommend ? {} : { noDefault: true }) },
    choices,
    flag: answerFlag(code, choices.map((c) => c.value).join("|")),
    ...(recommend ? { recommend } : {}),
    ...(whyAside ? { leaveToDone: true } : {}),
    apply: async (choice: string) => {
      if (choice === "leave") return leaveForMe(s, r, code, stop, whyAside);
      if (choice === "match") {
        // Back to Match: every other resource left out stays out; this one is open again, and asked as a match until a pairs line names it or it is left out.
        const out = leftOutOf(s, r.key);
        const group = [...new Set([...adds, address])].filter((x) => x === address || x.startsWith(`${address}[`));
        s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), ...out])].filter((a) => !group.includes(a));
        s.kept.matchNow = { ...(s.kept.matchNow ?? {}), [r.key]: [...new Set([...(s.kept.matchNow?.[r.key] || []), ...group])] };
        if (s.state.leftOut) delete s.state.leftOut[r.key];
        s.save();
        // A fresh pairing of the folder first: the engine may find it now. Its Match question then shows what the engine found, or none.
        s.tried.delete(`pair@${r.key}`);
        await s.run("pair", r.unit);
        await s.refresh(true);
        return undefined;
      }
      if (choice === "order" && depsOnly) {
        for (const reader of depsOnly) {
          const q = new URLSearchParams({ root: r.dir, address: reader, drop: target });
          const now = await s.request(`/api/cold-start/set-aside?${q}`).then((x) => x.json()).catch(() => null);
          if (!now || !now.edit) return `${reader}: ${(now && (now.error || now.none)) || "there is no edit to write."}`;
          const w = await s.post("/api/cold-start/set-aside", { root: r.dir, address: reader, sha: now.edit.sha, drop: target });
          if (w.status !== 200) return w.body.error || "The edit was refused.";
          s.noteEdit(w.body.file || now.edit.file);
          s.io.stderr(`Edited ${w.body.file || now.edit.file}: ${reader} no longer orders after ${target}.\n`);
        }
        const alone = await leavePlan(s, r, target);
        if (alone.error || !alone.order.length) return alone.error || `${address}: the edit changed since it was shown. Look at it again.`;
        const err = await writeLeave(s, r, alone.order, "");
        if (err) return err;
        s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), ...alone.order.filter((x) => x === address)])];
        if (s.kept.matchNow?.[r.key]) s.kept.matchNow[r.key] = s.kept.matchNow[r.key]!.filter((x) => !alone.order.includes(x));
        s.save();
        s.replanned.delete(`failed:${r.key}`);
        await s.refresh(true);
        return undefined;
      }
      if (choice !== "out" && choice !== "later" && choice !== "block") return `${choice} is not a choice here: ${choices.map((c) => c.value).join(", ")}.`;
      if ((choice === "block") !== !!whole) return `${choice} is not a choice here: ${choices.map((c) => c.value).join(", ")}.`;
      const now = await leavePlan(s, r, choice === "block" ? block : target);
      if (now.error || now.wide !== undefined || !now.order.length) return now.error || `${address}: the edit changed since it was shown. Look at it again.`;
      const err = await writeLeave(s, r, now.order, choice === "later" ? ". Put its block back after the recovery" : "");
      if (err) return err;
      // The blocks that went leave the match too, so no import block names them: a module call's resources with it.
      const gone = (x: string) => now.order.includes(x) || now.order.includes(x.replace(/\[[^\]]*\]$/, "")) || now.order.some((o) => o.startsWith("module.") && under(x, o));
      const matched = paired.filter(gone);
      s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), ...matched, ...now.order.filter((x) => x === address || x === block), ...(inModule ? [address] : [])])];
      if (s.kept.matchNow?.[r.key]) s.kept.matchNow[r.key] = s.kept.matchNow[r.key]!.filter((x) => !gone(x));
      s.save();
      if (matched.length && s.state.choice !== "stateless") {
        // The imports file is written again without them.
        s.tried.delete(`imports@${r.key}`);
        await s.run("imports", r.unit);
      }
      s.replanned.delete(`failed:${r.key}`);
      await s.refresh(true);
      return undefined;
    },
  };
}

/**
 * Moving to a new backend, a dry run that stops on what its plan would make,
 * the pairs it refuses, or what it would replace, read from the engine's
 * document (its plan's creates and replaces, each entry's status and reason,
 * its bar_reason). Each resource it would create is the state ending's
 * would-create question. A refused pair is the engine's words quoted once
 * with its address, and its courses: set it aside with its readers (marked),
 * leave it out with them, or leave it for the person. A replace that only
 * follows from one of those (a block that reads it) is said under it. Any
 * other replace is the forced-replace question where the engine proves its
 * forcing paths unread, else the same three courses with the engine's
 * reason. Undefined when the dry run stops on anything else.
 */
async function dryRunHolds(s: Session, r: Any): Promise<Hold[] | undefined> {
  const doc: Any = r.unit && r.unit.data && r.unit.data.dryRun;
  if (!doc || !r.dry || r.dry.waits.length) return undefined;
  const plan: Any = doc.plan || {};
  if ((plan.deletes || []).length || plan.error) return undefined;
  const lost = new Set<string>(((r.dry.generated || []) as Any[]).map((g) => g.address));
  const creates: string[] = ((r.dry.creates || []) as string[]).filter((a) => !lost.has(a));
  const refused0: Any[] = ((doc.entries || []) as Any[]).filter((e) => e && e.status === "REFUSED" && typeof e.address === "string");
  // A pair whose block is out of the code is out of the pairs file too (Session.syncPairs): the next dry run is handed none of them, so none is a question.
  const stale = new Set(undeclaredAddresses(join(s.project, r.dir), refused0.map((e) => String(e.address))));
  const refused = refused0.filter((e) => !stale.has(String(e.address)));
  const replaces: string[] = ((plan.replaces || []) as string[]).filter((a) => typeof a === "string");
  // Only these kinds: a missing id or a lost value keeps its own stop.
  if (!creates.length && !refused.length && !replaces.length) return undefined;
  // A value only the lost state had is asked beside these, by its own question.
  if (r.dry.todo.length !== creates.length + refused0.length + replaces.length + lost.size) return undefined;
  const report = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === r.key)?.section?.report || {};
  const stop = [`${r.label}: ${r.dry.line}`, ...r.dry.todo];
  const pairs = pairsAddressesOf(join(s.project, r.dir, (r.unit && r.unit.data && r.unit.data.pairs) || "pairs.jsonl"));
  const blockOf0 = (a: string) => a.replace(/\[[^\]]*\]$/, "");
  const roots = [...new Set([...refused.map((e) => String(e.address)), ...creates])];
  // An instance stands for its block only when every instance the pairing, the dry run and the plan name is one of these.
  const named = [...new Set([...pairs, ...reportAddresses(report), ...((doc.entries || []) as Any[]).map((e) => String(e && e.address)), ...roots])];
  const blockOf = (a: string): string => {
    const b = blockOf0(a);
    return b !== a && named.filter((x) => x.startsWith(`${b}[`)).every((x) => roots.includes(x)) ? b : a;
  };
  const quote = (t: string) => `  "${String(t).replace(/\s+/g, " ").trim()}"`;
  const claimed = new Set<string>();
  const holds: Hold[] = [];
  const heads = [...new Set(roots.map(blockOf))];
  const proofs: Map<string, ReplaceProof[]> | null = G.replaceUnread({ importsRun: doc });
  // The replaces each question reads under it: found by its leave-out (blocks that read it), filled in per head below.
  const readsUnder = new Map<string, string[]>();
  for (const a of heads) {
    const lp = await leavePlan(s, r, a);
    const lpWide = lp.wide !== undefined ? await leavePlan(s, r, blockOf0(a)) : lp;
    const follows = replaces.filter((x) => !claimed.has(x) && (lpWide.order.includes(x) || lpWide.order.includes(blockOf0(x))));
    for (const x of follows) claimed.add(x);
    readsUnder.set(a, follows);
  }
  // A replace the engine says follows from another resource's replace (follows_from on every forcing path) is said under that resource's question, never asked alone.
  const headOf = (f: string): string | undefined => heads.find((h) => h === f || h === blockOf0(f));
  const open = replaces.filter((x) => !claimed.has(x));
  const anchors = followingReplaces(proofs, open, (f) => headOf(f) !== undefined);
  const afterOf = (h: string): string[] => [...anchors].filter(([, t]) => t === h || headOf(t) === h).map(([a]) => a);
  for (const a of anchors.keys()) claimed.add(a);
  for (const a of heads) {
    const mine = refused.filter((e) => e.address === a || blockOf0(e.address) === a);
    const follows = readsUnder.get(a) ?? [];
    const after = afterOf(a);
    if (mine.length) {
      const makes = creates.some((c) => c === a || blockOf0(c) === a);
      holds.push(
        await addHold(s, r, a, report, stop, creates, {
          code: `dry.${r.key}.${a}`,
          ask: `The engine refuses the pair of ${a}${makes ? ", so the dry run would create it" : ""}.`,
          lead: [mine.length === 1 ? `The engine's words for ${mine[0].address}:` : "The engine's words:", ...mine.flatMap((e) => [...(mine.length === 1 ? [] : [`${e.address}:`]), quote(e.reason || "no reason given")])],
          follows,
          after,
          noMatch: true,
          prefer: "later",
        }),
      );
    } else holds.push(await addHold(s, r, a, report, stop, creates, { follows, after }));
  }
  for (const a of replaces.filter((x) => !claimed.has(x))) {
    const l = proofs && proofs.get(a);
    const after = afterOf(a);
    if (l && l.length && l.every((p) => p.proven)) {
      const x = { address: a, attrs: [...new Set(l.map((p) => p.path))], forced: true, forcingPaths: l.map((p) => p.key) };
      holds.push(await importReplaceHold(s, r, { ...x, refs: ignoreRefs(proofs, x), after }, `The dry run would replace ${a}: the provider does not read ${x.attrs.join(", ")} from the ${G.nouns().scope === "cluster" ? "cluster" : "cloud"}.`, true, stop));
      continue;
    }
    holds.push(
      await addHold(s, r, a, report, stop, creates, {
        code: `dry.${r.key}.${a}`,
        ask: `The dry run would replace ${a}.`,
        lead: ["The engine's reason:", quote(doc.bar_reason || "its plan replaces it")],
        after,
        noMatch: true,
        prefer: "later",
      }),
    );
  }
  return holds.length && holds.every((h) => h.choices.length) ? planBuilt(holds) : undefined;
}

/** A leave-out's reason that says the block or the instance is out of the code already. */
const ALREADY_OUT = /^behold did not find the block of |'s for_each names no key /;

/**
 * Move to a new backend: the resources a unit left out at Match whose code
 * is still in its folder, taken out of its plan in one edit before its dry
 * run, the way the would-create question takes one out: each block commented
 * out with the blocks that read it, readers first, one for_each instance
 * without its siblings where the code names the keys. The diff is shown
 * before it is written, and one yes writes it. A plan of the folder then
 * makes none of them. Undefined when nothing left out is in the code.
 */
async function leftOutBatchHold(s: Session, r: Any): Promise<Hold | undefined> {
  const out = [...leftOutOf(s, r.key)].sort();
  if (!out.length) return undefined;
  const plans: LeavePlan[] = [];
  const notes: string[] = [];
  const pairedHere = pairsAddressesOf(join(s.project, r.dir, (r.unit && r.unit.data && r.unit.data.pairs) || "pairs.jsonl"));
  for (const a0 of out) {
    // A module's resource leaves with its module call's instance, and only when nothing else that instance makes is matched.
    const mod = moduleInstanceOf(a0);
    if (mod && pairedHere.some((x) => x.startsWith(`${mod}.`))) {
      notes.push(`${a0} is made by ${mod}, whose other resources are matched, so it is asked on its own if the plan would make it.`);
      continue;
    }
    const a = mod ?? a0;
    if (plans.some((p) => p.order.includes(a))) continue;
    const own = await leavePlan(s, r, a);
    if (own.error && ALREADY_OUT.test(own.error)) continue;
    if (own.wide !== undefined) {
      // One instance of a block whose keys the code does not name: the whole block goes only when every instance of it was left out.
      const block = a.replace(/\[[^\]]*\]$/, "");
      if (pairedHere.some((x) => x.startsWith(`${block}[`))) {
        notes.push(`${a} is one instance of ${block}, whose for_each is ${own.wide}. Its other instances are matched, so it is asked on its own if the plan would make it.`);
        continue;
      }
      if (plans.some((p) => p.order.includes(block))) continue;
      const whole = await leavePlan(s, r, block);
      if (whole.error && ALREADY_OUT.test(whole.error)) continue;
      if (whole.error || !whole.order.length) {
        notes.push(`${a}: ${whole.error || "there is no edit to write."}`);
        continue;
      }
      plans.push(whole);
      continue;
    }
    if (own.error || !own.order.length) {
      notes.push(`${a}: ${own.error || "there is no edit to write."}`);
      continue;
    }
    plans.push(own);
  }
  if (!plans.length) return undefined;
  const order: string[] = [];
  const edits = new Map<string, Any>();
  for (const p of plans) {
    for (const a of p.order) if (!order.includes(a)) order.push(a);
    for (const [a, e] of p.edits) if (!edits.has(a)) edits.set(a, e);
  }
  const keeps = await keepReaders(s, r, order);
  const merged: LeavePlan = { order, edits, ...(keeps && keeps.subs.length ? { keeps } : {}) };
  const code = `left-out.${r.key}`;
  const readers = order.filter((a) => !out.includes(a) && !out.some((x) => x.replace(/\[[^\]]*\]$/, "") === a || moduleInstanceOf(x) === a || moduleInstanceOf(x)?.replace(/\[[^\]]*\]$/, "") === a));
  const ask = `${r.label} left ${out.length === 1 ? `${out[0]} out` : `${out.length} resources out`} at Match. This edit comments ${order.length === 1 ? "its block" : "the blocks below"} out, ${out.length === 1 ? (G.noImportWords(out[0]) ? "so the plan does not apply it" : "so the plan does not make it") : "so the plan makes none of them"}.`;
  const them = out.length === 1 ? "it" : "them";
  const patches = out.filter((a) => G.noImportWords(a)).map((a) => (out.length === 1 ? G.noImportWords(a) : `${a}: ${G.noImportWords(a)}`));
  const body = [...(readers.length ? [`${listWords(readers)} ${readers.length === 1 ? "reads" : "read"} ${them}, so ${readers.length === 1 ? "it leaves" : "they leave"} with ${them}.`] : []), ...patches, ...notes, ...leaveDiffs(merged)];
  return {
    code,
    unit: r.key,
    text: ask,
    detail: body,
    screen: { ask, body },
    choices: [
      { value: "write", text: "Write the edit: the plan makes none of them (recommended)", label: "write the edit (recommended)" },
      { value: "leave", text: "Leave it for me: the folder waits, and the other folders go on", label: "leave it for me" },
    ],
    recommend: "write",
    flag: answerFlag(code, "write"),
    apply: async (choice: string) => {
      if (choice === "leave") return leaveForMe(s, r, code, [`${r.label} waits: the plan would make what was left out at Match until its blocks are commented out.`]);
      if (choice !== "write") return `${choice} is not a choice here: write or leave.`;
      const err = await writeLeave(s, r, order, ": it was left out at Match");
      if (err) return err;
      s.tried.delete(`dryrun@${r.key}`);
      await s.refresh(true);
      return undefined;
    },
  };
}

/** The set-aside edits of a unit's left-out resources whose blocks are still in its code: asked with the folder's first edits. */
async function leftOutAsides(s: Session, r: Any): Promise<Hold[]> {
  const out: Hold[] = [];
  for (const a of leftOutOf(s, r.key)) {
    const h = await setAsideHold(s, r, a, `${a} is left out of the match.${nothingListed(s, r.key, a) ? " The listing holds nothing it could be: it may be gone from the cloud." : ""}`);
    if (h.choices.length) out.push(h);
  }
  return out;
}

/** A unit's resources left out of the match: each answered out, or every open one when the folder was left out. */
function leftOutOf(s: Session, key: string): Set<string> {
  const row = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === key);
  const report = (row && row.section && row.section.report) || {};
  const open = [...(report.ambiguous || []), ...(report.unmatched || []), ...(report.undetermined || [])].map((x: Any) => x && x.address).filter(Boolean) as string[];
  // A match the engine wrote no import block for, taken out on an answer, is left out too.
  const unit = s.units().find((x: Any) => x.key === key);
  const refused = ((unit && s.rec("imports", unit)?.leftOut) || []).map((x: Any) => x.address);
  const paired = new Set(unit ? pairsAddressesOf(join(s.project, unit.dir, (unit.data && unit.data.pairs) || "pairs.jsonl")) : []);
  const out = new Set<string>((s.kept.matchOut[key] || []).filter((a) => open.includes(a) || refused.includes(a) || !paired.has(a)));
  const given = (s.kept.leftOutAt ?? {})[key];
  if (s.state.leftOut && s.state.leftOut[key]) for (const a of open) if (!given || given.includes(a)) out.add(a);
  return out;
}

/** The addresses of a folder that Match has open now: several candidates, none, not decided, or no pairs line. */
function openAddresses(r: Any): string[] {
  const report = (r.section && r.section.report) || {};
  const groups = [...(report.ambiguous || []), ...(report.unmatched || []), ...(report.undetermined || [])].map((x: Any) => x && x.address).filter(Boolean) as string[];
  return [...new Set([...groups, ...((r.unpaired || []) as string[])])].sort();
}

/** Leave a folder's open matches out: the ones open now, named, so a later match that opens another asks about it. */
function leaveOut(s: Session, r: Any): void {
  s.state.leftOut[r.key] = true;
  s.kept.leftOutAt = { ...(s.kept.leftOutAt ?? {}), [r.key]: openAddresses(r) };
  s.save();
}

/** A folder's leave-out ends once Match has an address open that it was not given for. Answers whether one ended. */
function narrowLeftOut(s: Session): boolean {
  let changed = false;
  const given = s.kept.leftOutAt ?? {};
  for (const r of G.pairFacts(s.state, s.F).rows as Any[]) {
    if (!s.state.leftOut || !s.state.leftOut[r.key] || !given[r.key]) continue;
    const fresh = openAddresses(r).filter((a) => !given[r.key]!.includes(a));
    if (!fresh.length) continue;
    // The ones answered stay answered: each is a resource the person left out.
    s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), ...given[r.key]!.filter((a) => openAddresses(r).includes(a))])];
    delete s.state.leftOut[r.key];
    delete given[r.key];
    changed = true;
  }
  return changed;
}

/** Whether the match report holds nothing a left-out resource could be: then it may be gone from the cloud. */
function nothingListed(s: Session, key: string, address: string): boolean {
  return listedWhere(s, key, address) === "nowhere";
}

/**
 * What the listing says of a left-out resource: "live" when it holds a
 * candidate or an unclaimed object of its kind; "nowhere" only when the
 * listing covered its kind (the engine's match was of the listing's rows of
 * it, or another resource of its kind was matched to a listed row) and holds
 * no such object; "" when the listing says nothing either way.
 */
function listedWhere(s: Session, key: string, address: string): "live" | "nowhere" | "" {
  const rows = G.pairFacts(s.state, s.F).rows as Any[];
  const row = rows.find((x) => x.key === key);
  const report = (row && row.section && row.section.report) || {};
  const raw = [...(report.ambiguous || []), ...(report.unmatched || [])].find((x: Any) => x && x.address === address);
  const type = String((raw && raw.type) || address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0]);
  const reports = rows.map((x) => (x.section && x.section.report) || {});
  // A live object of its kind that no code claims, in any folder's listing: it may be this one.
  if ((raw && (raw.candidates || []).length) || reports.some((r) => ((r.unclaimed || []) as Any[]).some((o) => o && o.type === type))) return "live";
  // An id the engine could not read (its provider could not be set up), or a match it could not try (an argument not known, a kind the listing does not hold), says nothing about what the listing holds.
  if (!raw || /could not be (read|configured)|not known|does not hold this kind|no ARM resource type|no listed row/i.test(String(raw.reason || ""))) return "";
  // Covered: the engine compared it with the listing's rows of its kind, or matched another of its kind to a listed row.
  const compared = /\bno listed\b|matches nothing listed|no counterpart in the listing/i.test(String(raw.reason || ""));
  const matchedListed = reports.some((r) => ((r.paired || []) as Any[]).some((p) => p && p.type === type && (p.node || p.listed_type || p.listedType)));
  return compared || matchedListed ? "nowhere" : "";
}

/** The addresses an open match's import id is built from, as the engine names them. */
function parentsOf(raw: Any): string[] {
  const m = /import id is built from (.+?), and not every one of them is paired/.exec(String(raw.reason || ""));
  return m ? m[1]!.split(/, (?=[a-z])/).map((x) => x.trim()).filter(Boolean) : [];
}

/** `module.a.aws_x.y:k` (a marker's form) as an address: `module.a.aws_x.y["k"]`. */
const markerAddress = (v: string): string => {
  const i = v.lastIndexOf(":");
  return i > 0 && !v.slice(i).includes(".") ? `${v.slice(0, i)}[${JSON.stringify(v.slice(i + 1))}]` : v;
};

/** The tag of another owner that keeps the engine from pairing a resource: on a candidate, or on a listed object whose markers name this address. */
export function foreignTag(report: Any, raw: Any): { key: string; value: string; name: string } | undefined {
  const estate = String(report.estate || "");
  const tagOf = (o: Any): { key: string; value: string; name: string } | undefined => {
    const owner = String((o && o.owner) || "");
    if (!owner || owner === estate) return undefined;
    const tags = (o.tags && typeof o.tags === "object" ? o.tags : {}) as Record<string, string>;
    const key = Object.keys(tags).find((k) => tags[k] === owner) || "owner";
    return { key, value: owner, name: String(o.name || o.native_id || o.nativeId || o.id || "") };
  };
  for (const c of raw.candidates || []) {
    const t = tagOf(c);
    if (t) return t;
  }
  for (const u of report.unclaimed || []) {
    if (!u || !u.owner || (u.type && raw.type && u.type !== raw.type)) continue;
    const tags = (u.tags && typeof u.tags === "object" ? u.tags : {}) as Record<string, string>;
    if (Object.values(tags).some((v) => markerAddress(String(v)) === raw.address)) {
      const t = tagOf(u);
      if (t) return t;
    }
  }
  return undefined;
}

/**
 * The match engine's reason for an open match, in the reader's words. One
 * sentence per shape the engine writes (choudoufu's liveimport pairing:
 * pairing.go, pairing_rounds.go, pairing_evidence.go); an unknown shape is
 * kept as the engine wrote it. `gone` when the account has nothing at the id
 * the code gives; `out` when leaving it out is the answer to recommend.
 */
export function engineWords(address: string, reason: string): { text: string; gone?: boolean; out?: boolean } {
  const r = String(reason || "").trim();
  const m = (re: RegExp) => re.exec(r);
  let x: RegExpExecArray | null;
  if ((x = m(/^The provider's read of \S+ by id "((?:[^"\\]|\\.)*)" \(.*\) found no object\./))) return { text: `${address} is not in your ${G.nouns().scope}: nothing exists at the id its code gives (${x[1]}).`, gone: true, out: true };
  if ((x = m(/^\S+'s id "((?:[^"\\]|\\.)*)" \(.*\) could not be confirmed: /))) return { text: `${address}: behold could not read the id its code gives (${x[1]}) to check it.` };
  if ((x = m(/^\S+'s id "((?:[^"\\]|\\.)*)" is rendered from configuration, and no provider schema/))) return { text: `${address}: its code gives the id ${x[1]}, and behold has no way to read that id to check it.` };
  if ((x = m(/^\S+'s id "((?:[^"\\]|\\.)*)" could not be read to confirm it: its provider configuration (\S+) could not be configured/))) return { text: `${address}: its code gives the id ${x[1]}, and its provider ${x[2]} could not be set up to check it.` };
  if ((x = m(/^The object \S+'s id "((?:[^"\\]|\\.)*)" names is in the way: /))) return { text: `${address}: the resource at ${x[1]} belongs to another owner.`, out: true };
  if ((x = m(/^provider (\S+) is outside this listing/))) return { text: `${address} is of provider ${x[1]}, which the listing does not cover.` };
  if ((x = m(/^Its provider configuration (\S+) is outside the listing/))) return { text: `${address}: its provider ${x[1]} is outside the listing.` };
  if (m(/cannot be imported by its provider, so it cannot be adopted/)) return { text: `${address}: its provider cannot import this type.`, out: true };
  if ((x = m(/^\S+'s import id is built from (.+?), and not every one of them is paired/))) return { text: `${address}: its import id is built from ${x[1]}, which are not all matched yet.` };
  if ((x = m(/^\S+'s import id is built from (\S+)\.([^.\s]+), and \S+ is paired but its \S+ could not be read/))) return { text: `${address}: its import id is built from ${x[1]}'s ${x[2]}, which could not be read.` };
  if (m(/is a value terraform generated\. No cloud object holds it/)) return { text: `${address} is a value terraform generated. No resource in your ${G.nouns().scope} holds it.` };
  const noId = / Its import id does not render from configuration either\./.test(r) ? " Its code gives no import id." : "";
  if (m(/^No listed AWS type corresponds to /)) return { text: `${address}: the listing has no AWS type for it.${noId}` };
  if ((x = m(/^The index version read (\S+) in (\S+) with verdict/))) return { text: `${address}: the listing could not read ${x[1]} in ${x[2]}.${noId}` };
  if ((x = m(/^The index version did not list (\S+) in (\S+)\./))) return { text: `${address}: the listing did not cover ${x[1]} in ${x[2]}.${noId}` };
  if ((x = m(/^The configuration gives \S+ the import id "((?:[^"\\]|\\.)*)", and no listed \S+ gives an import id to compare it with/))) return { text: `${address}: its code gives the id ${x[1]}, and nothing listed shows that id to compare.` };
  if ((x = m(/^No listed (\S+) translates to the import id "((?:[^"\\]|\\.)*)" the configuration gives/))) return { text: `${address}: nothing in your ${G.nouns().scope} has the id its code gives (${x[2]}). It may be gone.`, gone: true };
  if (m(/^The listed object that matches \(.*\) is in the way: /)) return { text: `${address}: the one resource that fits belongs to another owner.`, out: true };
  if ((x = m(/^One listed object matches \((.*)\), and it gives no import id/))) return { text: `${address}: one resource in your ${G.nouns().scope} fits (${x[1]}), and the listing gives no import id for it.` };
  if ((x = m(/^(\d+) listed objects match (.*), and one to one or nothing gives no pair/))) return { text: `${address}: ${x[1]} resources in your ${G.nouns().scope} fit (${x[2]}). Pick the one this code made.` };
  if ((x = m(/^One listed object \((.*)\) matches (\d+) declared instances/))) return { text: `${address}: one resource in your ${G.nouns().scope} (${x[1]}) fits ${x[2]} resources in your code, and each gets one at most.` };
  if ((x = m(/^The import id "((?:[^"\\]|\\.)*)" renders for (\d+) declared instances/))) return { text: `${address}: its code gives the id ${x[1]} to ${x[2]} resources, and an id goes to one only.` };
  if ((x = m(/^\S+'s import id is not in configuration, and nothing in its configuration tells one listed (\S+) from another/))) return { text: `${address}: its code gives no import id, and nothing in it tells one ${x[1]} from another.` };
  if ((x = m(/^\S+ pairs on (.*?), and .* Pair it from a log or by hand\.$/))) return { text: `${address}: behold could not read the resources that fit on ${x[1]}.` };
  if ((x = m(/^No listed (\S+) has (.*)\.$/))) return { text: `${address}: nothing in your ${G.nouns().scope} has ${x[2]}.` };
  if ((x = m(/^Its markers name owner "((?:[^"\\]|\\.)*)"/))) return { text: `${address}: its tags name another owner, ${x[1]}.`, out: true };
  return { text: r };
}

/** The code's own name for one resource: its key, else its name. */
function codeName(address: string): string {
  const key = /\["([^"]+)"\]$/.exec(address);
  if (key) return key[1]!;
  return address.replace(/\[[^\]]*\]$/, "").split(".").pop() || "";
}

const plain = (x: string) => x.toLowerCase().replace(/[_\s]+/g, "-");

/** One candidate with a line, no other owner's tag, and a name that carries the code's name: the recommended answer, still a question. */
export function sureMatch(report: Any, raw: Any): { line: string; name: string; key: string } | undefined {
  const cands: Any[] = raw.candidates || [];
  if (cands.length !== 1 || !cands[0].line || foreignTag(report, raw)) return undefined;
  const c = cands[0];
  const key = codeName(raw.address);
  const id = String(c.name || c.native_id || c.nativeId || c.id || "");
  const name = id.startsWith("arn:") ? id.split(/[:/]/).pop() || id : id;
  if (key.length < 3 || !plain(name).includes(plain(key))) return undefined;
  return { line: c.line, name, key };
}

/** The read-only AWS CLI lines that show an id the person types, for the kinds whose id is built from other resources. */
const ID_HELP: Record<string, { form: string; line: string }> = {
  aws_route: { form: "<route table id>_<destination CIDR>", line: "aws ec2 describe-route-tables --region {region} --query 'RouteTables[].[RouteTableId,Routes[].DestinationCidrBlock]'" },
  aws_route_table_association: { form: "<subnet id>/<route table id>", line: "aws ec2 describe-route-tables --region {region} --query 'RouteTables[].Associations[].[SubnetId,RouteTableId]'" },
  aws_iam_role_policy_attachment: { form: "<role name>/<policy ARN>", line: "aws iam list-attached-role-policies --role-name <role name>" },
};

/** The ids of an open match's parents, from the folder's pairs file: what its own id is built from. */
function parentIds(s: Session, r: Any, parents: string[]): string[] {
  const file = join(s.project, r.dir, (r.unit && r.unit.data && r.unit.data.pairs) || "pairs.jsonl");
  let lines: Any[] = [];
  try {
    lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
  return parents.map((p) => {
    const hit = lines.find((x) => x && x.address === p);
    return hit ? `${p} is ${hit.id}` : `${p} has no match yet`;
  });
}

/** The families whose listing could not read a kind a matched folder declares: listed again once per run. */
function cannotTellFamilies(s: Session): Set<string> {
  const out = new Set<string>();
  for (const sec of ((s.F.graph && s.F.graph.pairing) || []) as Any[]) for (const x of G.cannotTellOf(sec && sec.report)) out.add(familyOfType(x.type || x.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0]));
  return out;
}

/** Whether a listing (AWS's or another family's) ended after `since`. */
function listedSince(s: Session, since: number): boolean {
  const runs = (s.F.runs && s.F.runs.runs) || {};
  return Object.entries(runs).some(([k, r]: [string, Any]) => (k === "list" || k.startsWith("list:")) && r && r.state === "succeeded" && at(r.endedAt) > since);
}

/**
 * The stop at Match for resources whose kind the listing could not read:
 * each named with its kinds, then the permission its family's sign-in lacks.
 * None is matched, left out or planned as new until the listing reads it.
 */
export function cannotTellWords(items: readonly { address: string; type?: string; text: string }[]): string[] {
  const fams = [...new Set(items.map((x) => familyOfType(x.type || x.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0])))];
  return [
    ...items.map((x) => x.text),
    ...fams.map((f) => `Give the ${(FAMILY_WORDS as Any)[f]?.name ?? f} sign-in ${READ_PERMISSION[f] ?? "read access to every kind the code uses"}. Then run behold cold-start again: it lists and matches again.`),
  ];
}

/** One open match, as a question with its candidates, another owner's tag when it carries one, and how to find an id typed by hand. */
function matchHold(s: Session, r: Any, report: Any, engineRaw: Any): Hold {
  // The engine's candidates less the ones a folder of the estate already matched: those are taken, so never offered here. All taken leaves the engine's list as it was.
  const all: Any[] = engineRaw.candidates || [];
  const open = all.filter(untakenFilter(report, estateReports(s)));
  const raw = open.length && open.length < all.length ? { ...engineRaw, candidates: open } : engineRaw;
  const code = `match.${r.key}.${raw.address}`;
  const where = r.deployment ? ` (deployment ${r.deployment})` : "";
  const words = G.strangerItem(raw);
  const cands: Any[] = (raw.candidates || []).filter((c: Any) => c.line);
  const foreign = foreignTag(report, raw);
  // The engine did not decide it: its one candidate, given with the engine's reason, whose name carries the code's name is recommended, never written without an answer.
  // One left of several after the taken ones go is behold's narrowing, never the engine's word: it is offered, not marked.
  const sure = all.length === 1 && engineRaw.reason ? sureMatch(report, engineRaw) : undefined;
  const parents = parentsOf(raw);
  const region = String(s.state.inputs.regions || "").split(",")[0] || G.listRegions(s.state.inputs, s.F.files)[0] || "us-east-1";
  const help = ID_HELP[String(raw.type || raw.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0])];
  let text: string;
  let gone = false;
  let leaveOut = false;
  const detail: string[] = [];
  if (foreign) {
    text = `${raw.address}${where} carries another owner's tag: ${foreign.key} = "${foreign.value}"${foreign.name ? ` on ${foreign.name}` : ""}.`;
    detail.push(`It is tagged as belonging to ${foreign.value}. behold matches nothing another estate owns.`);
  } else if (cands.length === 1) {
    text = `${raw.address}${where} has one candidate in your ${G.nouns().scope}.${sure ? "" : ` Its name does not carry the code's name "${codeName(raw.address)}".`}`;
    detail.push("Pick it if this code made it.");
  } else if (words) {
    text = `${words.text.replace(new RegExp(` in your ${G.nouns().scope}\\.$`), "")}${where} in your ${G.nouns().scope}.`;
    detail.push(words.reason);
  } else {
    const said = raw.reason && !parents.length ? engineWords(raw.address, String(raw.reason)) : null;
    gone = !!(said && said.gone);
    leaveOut = !!(said && said.out);
    text = raw.notListed ? `${raw.address}${where}: the listing does not hold this kind of resource, so behold cannot find it there.` : said && said.text !== String(raw.reason).trim() ? said.text.replace(raw.address, `${raw.address}${where}`) : `${raw.address}${where} matches nothing listed.`;
    if (parents.length) {
      detail.push(`Its import id is built from ${parents.join(" and ")}, and the tool cannot render it. Type it.`, ...parentIds(s, r, parents).map((x) => `  ${x}`));
    } else if (said && said.text === String(raw.reason).trim()) detail.push(said.text);
    // A kind that patches an object something else made: what its apply does, as behold knows it.
    const patch = G.noImportWords(raw.address);
    if (patch) detail.push(patch);
    if (help && !gone) detail.push(`Its import id has the form ${help.form}. This read-only line shows the parts:`, `  ${help.line.replace("{region}", region)}`);
  }
  // A match by hand, from the listed resources of its type no other block took: each with its name and tags.
  const type = String(raw.type || raw.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0]);
  const taken = new Set(cands.map((c: Any) => String(c.id ?? "")));
  const offer = candidateFilter(report, estateReports(s));
  const free = foreign ? [] : ((report && report.unclaimed) || []).filter((u: Any) => u.type === type && u.id && !taken.has(String(u.id)) && offer(u)).slice(0, 12);
  // Ids a CI log printed, or an old state held, for this address.
  const given = foreign ? [] : [...logIdsAt(ciLogs(s), raw.address).map(({ id, at }) => ({ id, from: `the CI log line for ${raw.address}, ${at}` })), ...oldStateIds(s.kept.logs.filter((f) => !ciLogs(s).includes(f)), raw.address).map((id) => ({ id, from: "the old state file" }))].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i && !taken.has(x.id));
  const choices = [
    ...given.map((g) => ({ value: `id:${g.id}`, text: `${g.id} (${g.from})`, label: g.id, source: g.from })),
    ...cands.map((c: Any, i: number) => ({ value: String(i + 1), text: `${(words && words.candidates[(raw.candidates || []).indexOf(c)]?.text) || c.line}${sure && i === 0 ? ` (recommended: the one candidate, and its name carries "${sure.key}")` : ""}` })),
    ...(gone || leaveOut ? [{ value: "out", text: `Leave it out: it stays out of the state${gone ? ", and its block is set aside" : ""} (recommended)` }] : []),
    ...free.map((u: Any) => ({ value: `id:${u.id}`, text: `${u.name || u.id}: listed, not taken by another block`, label: String(u.name || u.id), source: [u.name && u.name !== u.id ? `id ${u.id}` : "", ...Object.entries(u.tags || {}).slice(0, 3).map(([k, v]) => `${k}=${v}`), "listed, no block took it"].filter(Boolean).join(", ") })),
    ...(gone || leaveOut ? [] : [{ value: "out", text: `Leave it out: it stays out of the state${sure && !foreign ? "" : " (recommended)"}` }]),
    ...(foreign ? [{ value: "how", text: `Show how ${foreign.value} releases it` }] : []),
    // Typed by hand is the last resort: always the last choice.
    { value: "id:<import id>", text: gone ? "If it exists under another name, give its import id" : "Type its import id: a match by hand", ...(free.length ? { label: "type another import id" } : {}) },
  ];
  return {
    code,
    unit: r.key,
    text,
    detail,
    choices,
    flag: answerFlag(code, foreign || gone || leaveOut ? "out" : cands.length ? "<n>" : "id:<import id>"),
    // Otherwise leaving it out is marked: a listed object that merely shares its kind or namespace is never the marked choice.
    recommend: sure && !foreign && !gone && !leaveOut ? "1" : "out",
    ...(raw.reason ? { engine: String(raw.reason) } : {}),
    apply: async (choice) => {
      if (foreign && choice === "how") return `In ${foreign.value}'s own folder, this dry run lists what it would release. behold never runs it:\n  ${G.engineCommand(s.F.runs)} live-release -estate=${foreign.value}\nThen run behold cold-start again.`;
      if (choice === "out") {
        s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), raw.address])];
        if ((s.kept.matchNow?.[r.key] || []).includes(raw.address)) s.kept.matchDeclined = { ...(s.kept.matchDeclined ?? {}), [r.key]: [...new Set([...((s.kept.matchDeclined ?? {})[r.key] || []), raw.address])] };
        s.save();
        // A secret only this resource held is not asked now.
        unneededSecrets(s);
        s.F.later = laterVars(s);
        return undefined;
      }
      let line: string | undefined;
      if (/^\d+$/.test(choice)) line = cands[Number(choice) - 1]?.line;
      else if (choice.startsWith("id:")) line = G.handPairLine(raw.address, choice.slice(3));
      if (!line) return `${choice} is not a choice here.`;
      const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line, ...(r.deployment ? { deployment: r.deployment } : {}) });
      if (res.status !== 200) return res.body.error || "The line was refused.";
      s.io.stderr(`Added the match to ${res.body.file}.\n`);
      // The folder is matched again once, after every answer of this run.
      s.dirty.set(r.key, r.unit);
      return undefined;
    },
  };
}

/** The git gate as a hold: go on with uncommitted changes, as the panel's tick. */
function gateHold(s: Session, gate: Any): Action | undefined {
  if (!gate || gate.ok || gate.status === "unknown") return undefined;
  return {
    kind: "hold",
    holds: [
      {
        code: "git",
        text: gate.text,
        detail: [gate.fix || "", ...(gate.lines || []).map((l: string) => `  ${l}`)].filter(Boolean),
        choices: [{ value: "go-on", text: "Go on anyway: I know the guide's writes will mix with my uncommitted changes." }],
        flag: "--answer git=go-on",
        apply: async (choice) => {
          if (choice !== "go-on") return `${choice} is not a choice here: go-on.`;
          s.state.gitAck = true;
          s.save();
          s.F.gitGate = G.gitGate(s.F.git, s.state, s.F.written);
          return undefined;
        },
      },
    ],
  };
}

/** What the tool says when it takes the default ending. */
export const ENDING_TAKEN = "Choose: behold gets your state back with terraform, the default. To move to a new backend instead, pass --ending stateless.";

/** The choice of ending, kept by the server too so the report reads it. */
async function decideEnding(s: Session): Promise<Action | undefined> {
  if (!s.state.choice) {
    s.state.choice = "state";
    if (!s.o.status) s.io.stderr(`${ENDING_TAKEN}\n`);
  }
  const kept = s.F.guide && s.F.guide.ending;
  if (kept !== s.state.choice && !s.o.status) {
    await s.post("/api/cold-start/guide", { ending: s.state.choice });
    s.save();
    await s.refresh();
  }
  return undefined;
}

/**
 * Whether a unit's imports file is older than its matches: the pairs file,
 * or the last match or log-match run, is newer than the last imports run
 * (or, with no record of one, than the imports file itself).
 */
export function importsStale(s: Session, u: Any): boolean {
  const d = u.data || {};
  const dir = join(s.project, u.dir);
  const importsAt = Math.max(at(s.rec("imports", u)?.endedAt), at(s.rec("pairimports", u)?.endedAt)) || mtimeOf(join(dir, d.imports || "imports.tf"));
  if (!importsAt) return false;
  const pairsAt = Math.max(mtimeOf(join(dir, d.pairs || "pairs.jsonl")), at(s.rec("pair", u)?.endedAt), at(s.rec("logpairs", u)?.endedAt));
  return pairsAt > importsAt;
}

function mtimeOf(f: string): number {
  try {
    return statSync(f).mtimeMs;
  } catch {
    return 0;
  }
}

/** Get the state back: per unit in order, the imports file, the backend edit, init, plan, and the person's apply. */
/**
 * The engine's classification of the saved plan an apply line would apply
 * (`live-import -classify-plan`), run after the folder's reads are
 * repointed. Asked once per plan: an engine that cannot gives none, and the
 * plan then takes a typed yes. Holds attribute names only, never values.
 */
export async function appliedPlanClass(s: Session, u: Unit): Promise<{ at: string; doc: unknown; error?: string } | undefined> {
  const d = u.data as Any;
  const res = await s.post("/api/cold-start/classify-plan", { root: u.dir, inputs: s.inputs(u) });
  if (res.status === 200 && res.body && res.body.plan) return { at: d.planAt, doc: { plan: res.body.plan } };
  return { at: d.planAt, doc: null, error: String((res.body && res.body.error) || "no classification") };
}

/**
 * Each unit with a saved plan that changes something gets the engine's
 * classification of it, before any apply is offered. behold keeps it beside
 * the plan, so the panel and the report read the same one.
 */
async function classifyAppliedPlans(s: Session): Promise<void> {
  if (s.o.status) return;
  const waits = s.state.choice ? (G.orderFacts(s.state, s.F).holds as Record<string, Any>) : {};
  let asked = false;
  for (const u of G.toClassify(s.state, s.F) as Unit[]) {
    // A read of another folder's state not yet pointed at its new place: the plan is made again after, and classified then.
    if (waits[u.key] && waits[u.key].kind === "repoint") continue;
    const had = s.state.planClass && s.state.planClass[u.key];
    if (had && had.at === (u.data as Any).planAt) continue;
    const c = await appliedPlanClass(s, u);
    if (c) {
      s.state.planClass = { ...(s.state.planClass || {}), [u.key]: c };
      s.save();
      asked = true;
    }
  }
  if (asked) await s.refresh();
}

async function decideState(s: Session): Promise<Action | undefined> {
  const i = s.state.inputs;
  if (i.stateWhere !== "local" && !(i.stateWhere === "s3" && i.stateBucket)) {
    return { kind: "usage", text: ["Say where the new state lives: --state local (a terraform.tfstate in each folder) or --state s3://<bucket>/<prefix>.", ...(s.o.ending ? [] : ["This is the default ending, --ending state: get the state back with terraform. To move to a new backend instead, pass --ending stateless."])], need: { what: "state" } };
  }
  await classifyAppliedPlans(s);
  const sf = G.stateFacts(s.state, s.F);
  const order = G.orderFacts(s.state, s.F);
  for (const r of G.inOrder(sf.rows, sf.order)) {
    // A folder whose state is back plans again once code terraform's generator wrote is kept in it.
    // One recovered with no plan of its present files (answers this process was not handed, a file written since) plans again: its plan then says whether anything changed.
    if (r.done && r.plan && !generatedReplan(s, r)) continue;
    const u = r.unit;
    const d = u.data;
    const hold = order.holds[r.key] || null;
    // Held by the order: another unit's state comes back first. Its own line says why.
    if (hold && hold.kind !== "repoint" && hold.runs.includes("imports")) continue;
    const stateBack = i.stateWhere === "local" && existsSync(join(s.project, r.dir, localStatePath(r.deployment) || "terraform.tfstate"));
    // A reader not matched yet (what it reads is not back, or its read is still to point there) has no imports file to write: it is written after its match.
    const unmatched = readerPairing(s, { key: r.key, dir: r.dir, unit: u }) === "wait";
    // The imports file.
    if (!unmatched && !d.importsFile && !stateBack && !existsSync(join(s.project, r.dir, GENERATED_IMPORTS_FILE))) {
      const gate = gateHold(s, s.F.gitGate);
      if (gate) return gate;
      return runOrFail(s, "imports", u);
    }
    // Matches newer than the imports file: it is written again, and the plan follows.
    if (!unmatched && !stateBack && importsStale(s, u) && (s.tried.get(`imports@${r.key}`) ?? 0) === 0) {
      const gate = gateHold(s, s.F.gitGate);
      if (gate) return gate;
      return runOrFail(s, "imports", u);
    }
    const impRec = s.rec("imports", u);
    // Matched again, or the folder's code edited since its imports file was written: the file is written again from the new match.
    const pairRec = s.rec("pair", u);
    const editedAt = Math.max(0, ...((s.F.guide && s.F.guide.codeEdits) || []).filter((c: Any) => String(c.file).startsWith(r.dir === "." ? "" : `${r.dir}/`)).map((c: Any) => at(c.at)));
    const leftOutBefore = impRec && impRec.state === "succeeded" && (impRec.leftOut || []).length > 0;
    if (!unmatched && !stateBack && impRec && impRec.state === "succeeded" && ((pairRec && pairRec.state === "succeeded" && at(pairRec.endedAt) > at(impRec.startedAt)) || (leftOutBefore && editedAt > at(impRec.startedAt)))) {
      s.tried.delete(`imports@${r.key}`);
      return runOrFail(s, "imports", u);
    }
    const refusedOpen = impRec && impRec.state === "succeeded" && !d.planAt ? (impRec.leftOut || []).filter((x: Any) => !(s.kept.matchOut[r.key] || []).includes(x.address)) : [];
    // A value given since the imports file was written: it is written again before anything is asked about it.
    if (!unmatched && refusedOpen.length && at(impRec!.startedAt) < s.valuesAt && (s.tried.get(`imports@${r.key}`) ?? 0) === 0) return runOrFail(s, "imports", u);
    // A read still to point at recovered state can be why the provider could not read: the read is pointed first.
    if (refusedOpen.length && !(hold && hold.kind === "repoint")) return refusedAction(s, r, refusedOpen, await pairVerdict(s, r, impRec, refusedOpen));
    // A read that fits several folders: the person says which one it names.
    const open = (u.root.reads || []).filter((x: Any) => !x.upstream && (x.candidates || []).length > 1 && (s.kept.readUpstream ?? {})[`${r.dir}|${x.address}`] === undefined);
    if (open.length) {
      return {
        kind: "hold",
        holds: open.map((x: Any, i: number) => {
          const code = `read-upstream.${r.dir}.${x.address.split(".").pop()}`;
          const n = (j: number) => String(j + 1);
          return {
            code,
            unit: r.key,
            text: `${x.address} (${x.file}${x.line ? `:${x.line}` : ""}) fits ${x.candidates.length} folders. Which one does it read?`,
            choices: [...x.candidates.map((c: string, j: number) => ({ value: n(j), text: c })), { value: "outside", text: "A state outside this repository" }],
            flag: answerFlag(code, x.candidates.map((_: string, j: number) => n(j)).join("|") + "|outside"),
            apply: async (choice: string) => {
              const pick = choice === "outside" ? "" : x.candidates[Number(choice) - 1];
              if (pick === undefined) return `${choice} is not a choice here.`;
              s.kept.readUpstream = { ...(s.kept.readUpstream ?? {}), [`${r.dir}|${x.address}`]: pick };
              await s.refresh(true);
              return undefined;
            },
          };
        }),
      };
    }
    // A cloud block in a .tf.json file: the person writes the backend there by hand.
    if (!r.cloudBlock && r.hostedJson) {
      const e = await s.get(`/api/cold-start/backend-edit?${s.query({}, u)}`).catch(() => null);
      return { kind: "fix", unit: u, text: [(e && (e.none || e.error)) || `${r.hostedJson} sends the state to the hosted platform. behold does not edit .tf.json files.`, "Then run behold cold-start again."] };
    }
    // A folder already on a backend of its own: whether the state there is the lost one is the person's to say.
    if (!r.cloudBlock && r.backendBlock && !(s.kept.backendKept ?? []).includes(r.dir) && r.edit && r.edit.edit) {
      const b = r.backendBlock;
      const said = ["bucket", "key", "path", "prefix"].filter((k) => b.settings[k]).map((k) => `${k} ${b.settings[k]}`);
      const e = r.edit;
      return {
        kind: "hold",
        holds: [
          {
            code: `backend-own.${r.dir}`,
            unit: r.key,
            text: `${r.dir === "." ? "" : `${r.dir}/`}${b.file} keeps its state with backend "${b.type}"${said.length ? ` (${said.join(", ")})` : ""}. Is that the state you lost? If it is, this edit points the folder at where its new state will live. If the state there is right, keep this backend.`,
            detail: e.edit.diff,
            choices: [
              { value: "new", text: "It is the lost state: make this edit" },
              { value: "keep", text: "The state there is right: keep this backend" },
            ],
            flag: answerFlag(`backend-own.${r.dir}`, "new|keep"),
            apply: async (choice) => {
              if (choice === "keep") {
                s.kept.backendKept = [...new Set([...(s.kept.backendKept ?? []), r.dir])];
                return undefined;
              }
              if (choice !== "new") return `${choice} is not a choice here: new or keep.`;
              const fresh = await s.request(`/api/cold-start/backend-edit?${s.query({ replace: "1" }, u)}`).catch(() => null);
              const now = fresh && fresh.ok ? await fresh.json() : e;
              if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
              const stale = s.editGuard(e.edit, now.edit);
              if (stale) return stale;
              const res = await s.post("/api/cold-start/backend-edit", { root: r.dir, inputs: stateInputs(s, u), sha: now.edit.sha, replace: true });
              if (res.status !== 200) return res.body.error || "The edit was refused.";
              s.noteEdit(res.body.file || now.edit.file);
              s.io.stderr(`Edited ${res.body.file}.\n`);
              await s.refresh(true);
              return undefined;
            },
          },
        ],
      };
    }
    // A resource left out of the match is set aside before the first plan, so that plan has no add for it.
    const asides = await leftOutAsides(s, r);
    // The backend edit: the cloud block becomes the backend the person named. Where the state will live is checked first.
    if (r.cloudBlock) {
      // A state already at the place: its own stop, before anything is written there.
      if (r.target && r.target.occupied && (s.kept.overwrite ?? {})[r.key] !== r.target.where) return { kind: "hold", holds: [occupiedHold(s, r, String(r.target.where))] };
      if (r.target && r.target.refused && !r.target.occupied) return { kind: "fix", unit: u, text: [r.target.text, r.target.fix].filter(Boolean) };
      const e = r.edit;
      if (!e || !e.edit) return { kind: "fix", unit: u, text: [(e && (e.none || e.error)) || "The edit that replaces the cloud block could not be worked out."] };
      return {
        kind: "hold",
        holds: [
          {
            code: `backend.${r.dir}`,
            unit: r.key,
            text: `${e.edit.file} still sends the state to the hosted platform. This edit points it at where its state will live.`,
            detail: e.edit.diff,
            screen: (() => {
              const left = G.stateFacts(s.state, s.F).rows.filter((x: Any) => x.cloudBlock && !x.deployment).length;
              return { ask: `Edit ${e.edit.file} so ${r.label}'s state goes to ${statePlaceWords(s)}?`, body: e.edit.diff, ...(left > 1 ? { allLabel: `yes to this edit in all ${left} folders` } : {}) };
            })(),
            choices: [{ value: "write", text: "Make this edit" }],
            flag: answerFlag(`backend.${r.dir}`, "write"), recommend: "write",
            apply: async (choice) => {
              if (choice !== "write") return `${choice} is not a choice here: write.`;
              // Worked out again from the file as it is now: an earlier answer of this run may have edited it.
              const fresh = await s.request(`/api/cold-start/backend-edit?${s.query({}, u)}`).catch(() => null);
              const now = fresh && fresh.ok ? await fresh.json() : e;
              if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
              const stale = s.editGuard(e.edit, now.edit);
              if (stale) return stale;
              const res = await s.post("/api/cold-start/backend-edit", { root: r.dir, inputs: stateInputs(s, u), sha: now.edit.sha });
              if (res.status !== 200) return res.body.error || "The edit was refused.";
              s.noteEdit(res.body.file || now.edit.file);
              s.io.stderr(`Edited ${res.body.file}.\n`);
              await s.refresh(true);
              return undefined;
            },
          },
          ...asides,
        ],
      };
    }
    // A deployment's backend file that is there with other settings: terraform init uses it as it is unless the person takes behold's.
    if (r.deployment && !(s.kept.backendFileKept ?? []).includes(r.key)) {
      const bf = await s.get(`/api/cold-start/backend-file?${s.query({}, u)}`).catch(() => null);
      if (bf && bf.edit) {
        const shown = bf.edit;
        return {
          kind: "hold",
          holds: [
            {
              code: `backend-file.${r.key}`,
              unit: r.key,
              text: `${shown.file} is there with other settings than the ones behold would write for the ${r.deployment} deployment. terraform init uses this file. This edit gives it behold's.`,
              detail: shown.diff,
              choices: [
                { value: "write", text: "Make this edit" },
                { value: "keep", text: "Keep the file as it is" },
              ],
              flag: answerFlag(`backend-file.${r.key}`, "write|keep"),
              apply: async (choice) => {
                if (choice === "keep") {
                  s.kept.backendFileKept = [...new Set([...(s.kept.backendFileKept ?? []), r.key])];
                  return undefined;
                }
                if (choice !== "write") return `${choice} is not a choice here: write or keep.`;
                const now = await s.get(`/api/cold-start/backend-file?${s.query({}, u)}`).catch(() => null);
                if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
                const stale = s.editGuard(shown, now.edit);
                if (stale) return stale;
                const res = await s.post("/api/cold-start/backend-file", { root: r.dir, inputs: stateInputs(s, u), sha: now.edit.sha });
                if (res.status !== 200) return res.body.error || "The edit was refused.";
                s.noteEdit(res.body.file || now.edit.file);
                s.io.stderr(`Edited ${res.body.file}.\n`);
                return undefined;
              },
            },
          ],
        };
      }
    }
    if (asides.length) return { kind: "hold", holds: asides };
    // terraform init: once, and again after the backend changed.
    const init = s.rec("tfinit", u);
    const backendAt = Math.max(0, ...((s.F.guide && s.F.guide.codeEdits) || []).filter((c: Any) => c.kind === "backend" && String(c.file).startsWith(r.dir === "." ? "" : `${r.dir}/`)).map((c: Any) => at(c.at)));
    // A reader not matched yet: its read is pointed first, when what it reads is back; nothing else of it runs before its match.
    if (unmatched && !(hold && hold.kind === "repoint")) continue;
    if (!unmatched && (!init || init.state !== "succeeded" || at(init.startedAt) < backendAt)) return runOrFail(s, "tfinit", u);
    // A read whose upstream is back: point it at the new state.
    if (hold && hold.kind === "repoint") {
      const holds: Hold[] = [];
      for (const x of (r.reads || []).filter((x: Any) => x.status === "repoint")) {
        const e = x.edit;
        holds.push({
          code: `repoint.${r.key}.${x.address}`,
          unit: r.key,
          text: x.text,
          detail: e && e.edit ? e.edit.diff : [(e && (e.none || e.error)) || "The edit could not be worked out."],
          ...(e && e.edit ? { screen: { ask: `${r.label} reads ${G.folderLabel(x.upstream, s.F)}'s state. Point it at the new ${s.state.inputs.stateWhere === "s3" ? "key" : "file"}?`, body: e.edit.diff, allLabel: "yes to every read that points at recovered state" } } : {}),
          choices: [{ value: "write", text: "Point the read here" }],
          flag: answerFlag(`repoint.${r.key}.${x.address}`, "write"), recommend: "write",
          apply: async (choice) => {
            if (choice !== "write") return `${choice} is not a choice here: write.`;
            // Another read in the same file may have been written in this pass: work the edit out again from the file as it is now.
            const fresh = await s.request(`/api/cold-start/remote-edit?${s.query({ name: x.address.split(".").pop(), upstream: x.upstream }, u)}`).catch(() => null);
            const now = fresh && fresh.ok ? await fresh.json() : e;
            if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
            const stale = s.editGuard(e && e.edit, now.edit);
            if (stale) return stale;
            const res = await s.post("/api/cold-start/remote-edit", { root: r.dir, name: x.address.split(".").pop(), upstream: now.edit.upstream, inputs: stateInputs(s, u), sha: now.edit.sha });
            if (res.status !== 200) return res.body.error || "The edit was refused.";
            s.noteEdit(res.body.file || now.edit.file);
            s.io.stderr(`Edited ${res.body.file}: ${x.address} now reads ${now.edit.upstream}'s new state.\n`);
            readerRepointed(s, r.dir);
            await s.refresh(true);
            return undefined;
          },
        });
      }
      if (holds.length) return { kind: "hold", holds };
    }
    if (unmatched || !init || (hold && hold.runs.includes("tfplan"))) continue;
    // A generated secret found in a matched resource: the person chooses its course first; neither is taken silently.
    const courses = (s.state.generated && s.state.generated[r.key]) || {};
    const rv = G.recoveredView(G.recoveredValues(u.data && u.data.importsRun), s.secrets(u), courses);
    if (rv.toChoose.length) {
      const holds: Hold[] = [];
      for (const x of rv.toChoose) {
        const shown = x.foundIn && x.attribute ? await s.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(x.foundIn)}&attrs=${encodeURIComponent(x.attribute)}`).catch(() => null) : null;
        holds.push({
          code: `generated.${r.key}.${x.address}`,
          unit: r.key,
          text: x.text,
          detail: [`import: ${G.SECRET_COURSES.import.cost}`, `out: ${G.SECRET_COURSES.out.cost}`, ...(shown && shown.edit ? ["The edit for out:", ...shown.edit.diff] : [])],
          screen: { ask: `${x.address} holds a generated secret.${x.foundIn ? ` Its live value is in ${x.foundIn}.` : ""}` },
          choices: [
            { value: "import", text: G.SECRET_COURSES.import.label, label: "keep the live value in state (recommended)" },
            { value: "out", text: G.SECRET_COURSES.out.label, label: "leave the value out of state" },
          ],
          flag: answerFlag(`generated.${r.key}.${x.address}`, "import|out"),
          apply: async (choice: string) => {
            if (choice !== "import" && choice !== "out") return `${choice} is not a choice here: import or out.`;
            const res = await s.post("/api/cold-start/guide", { unit: r.key, outOfState: { address: x.address, out: choice === "out" } });
            if (res.status !== 200) return res.body.error || "behold did not keep the choice.";
            if (choice === "out" && x.foundIn && x.attribute) {
              if (shown && shown.edit) {
                const w = await s.lifecycleEdit(r.dir, x.foundIn, [x.attribute], shown.edit);
                if ("error" in w) return w.error;
                s.io.stderr(`Edited ${w.file}: ${x.foundIn} ignores ${x.attribute} and keeps its live value.\n`);
              }
            }
            s.state.generated[r.key] = { ...(s.state.generated[r.key] || {}), [x.address]: choice };
            s.save();
            await s.refresh(true);
            return undefined;
          },
        });
      }
      return { kind: "hold", holds };
    }
    // "Import its value" was chosen: the value is read into memory before the plan, and again on each run.
    for (const name of (s.o.status ? [] : rv.toFill) as string[]) {
      const res = await s.post("/api/cold-start/read-value", { root: r.dir, variable: name, inputs: s.inputs(u) });
      if (res.status !== 200 || typeof res.body.value !== "string") {
        // The read failed: the course is asked again, with what to do now.
        const row = rv.rows.find((x: Any) => x.variable === name) || {};
        const addr = row.address || name;
        if (!s.o.status && s.state.generated[r.key]) {
          const { [addr]: _gone, ...rest } = s.state.generated[r.key];
          s.state.generated[r.key] = rest;
          s.save();
        }
        return {
          kind: "fix",
          unit: u,
          text: [
            ...(typeof res.body.reason === "string" && res.body.reason ? [`behold could not read the value of ${addr} back${row.foundIn ? ` from ${row.foundIn}` : ""}. The tool said:`, `  ${G.engineQuote(res.body.reason)}`] : [`behold could not read the value of ${addr} back${row.foundIn ? ` from ${row.foundIn}` : ""}. ${res.body.error || "No value came back."}`]),
            `Run behold cold-start again without --answer generated.${r.key}.${addr}=import: it asks how to keep ${addr} once more. Leave it out of the state (--answer generated.${r.key}.${addr}=out), or give its value with ${varFlag(name)}.`,
          ],
        };
      }
      s.memory[name] = res.body.value;
      s.kept.readBack[name] = r.dir;
      if (typeof res.body.address === "string" && res.body.address) s.kept.holders = { ...(s.kept.holders ?? {}), [name]: res.body.address };
      s.save();
      s.io.stderr(`Filled ${name} from ${res.body.address || "the matched resource"}. Runs from here get it.\n`);
    }
    // terraform plan: when there is none, or the folder, its init or its imports changed since.
    const plan = s.rec("tfplan", u);
    // A person's edit of the code (by content), this deployment's own state written (an apply), or its init or imports since: planned again.
    // behold's own import files, for this deployment or another, never make a finished plan stale.
    const since = Math.max(stateTime(join(s.project, r.dir), r.deployment || ""), at(init.endedAt), at(s.rec("imports", u)?.endedAt), at(s.rec("pairimports", u)?.endedAt));
    const edited = !!plan && (plan.state === "succeeded" || plan.state === "failed") && planInputsChanged(s, u, plan);
    // An unchanged screen came back after check again: plan once more before saying so (read-only, and cheap).
    const forced = s.forcePlan.has(r.key) || (s.forcePlan.has("*") && !(r.plan && r.plan.status === "applied"));
    if (forced) {
      s.forcePlan.delete(r.key);
      s.tried.delete(`tfplan@${r.key}`);
    }
    const ready = r.plan && (r.plan.status === "ready" || r.plan.status === "accepted");
    // An apply to a bucket leaves no trace here: a ready plan is planned again once per pass.
    const again = ready && i.stateWhere === "s3" && !s.replanned.has(r.key) && !s.o.status;
    // The wizard applies the saved plan it read: one this process does not hold (an earlier session's, gone at its end) is planned again, once per pass.
    // An apply that stopped on these inputs is a stop, planned again only once they change.
    const gone = s.wizard && !!plan && plan.state === "succeeded" && !!r.plan && r.plan.status !== "applied" && r.plan.status !== "blocked" && !(u.data && u.data.planFile) && !s.replanned.has(`gone:${r.key}`) && !s.o.status && s.applyStopped.get(u.key)?.print !== applyPrint(s, u);
    // A plan that failed is run again once per pass: the person fixed something, or a value is filled now.
    const retry = !!plan && plan.state === "failed" && !s.replanned.has(`failed:${r.key}`) && !s.o.status;
    if (!plan || plan.state === "running" || (plan.state !== "succeeded" && plan.state !== "failed") || at(plan.endedAt) < since || edited || again || retry || forced || gone) {
      if (again) s.replanned.add(r.key);
      if (gone) {
        s.replanned.add(`gone:${r.key}`);
        s.tried.delete(`tfplan@${r.key}`);
      }
      if (retry) s.replanned.add(`failed:${r.key}`);
      const a = runOrFail(s, "tfplan", u);
      if (a.kind !== "failed" || !r.plan) return a;
    }
    const p = r.plan;
    // An import the provider found nothing for stays a question on every pass.
    if (!p && plan && plan.state === "failed" && /the provider detected that no object exists/.test((plan.tail || []).join("\n"))) return failedAction(s, "tfplan", plan, u);
    // A plan that succeeded and that behold cannot read as this code's: planned again once, else said as it is, never as a stop.
    if (!p && plan && plan.state === "succeeded") {
      if (!s.replanned.has(`unread:${r.key}`) && !s.o.status) {
        s.replanned.add(`unread:${r.key}`);
        s.tried.delete(`tfplan@${r.key}`);
        return runOrFail(s, "tfplan", u);
      }
      return { kind: "fix", unit: u, text: [`terraform plan of ${r.label} finished, and behold cannot read it as a plan of the code as it is now. Check that nothing edits the folder while behold runs, then run behold cold-start again.`], ...(plan.tail ? { lines: plan.tail.slice(-3) } : {}) };
    }
    if (!p) return { kind: "fix", unit: u, text: [`terraform plan of ${r.label} stopped. Its last lines are below.`], ...(plan?.tail ? { lines: plan.tail } : {}) };
    // A plan the wizard offers no apply for is only read: its saved file goes now (only a plan a screen offers to apply stays on disk).
    if (p.status === "applied" || p.status === "blocked") dropReadPlan(s, u);
    if (p.status === "applied") continue;
    if (p.status === "blocked") {
      // Every resource the plan would make is one question: match it now, leave it out, keep it for later, or leave it for the person.
      const adds: string[] = p.adds || [];
      // The stop as it stands: what "leave it for me" comes back to.
      const stop = [p.headline, ...p.todo];
      const addHolds = async (): Promise<Hold[]> => {
        const holds: Hold[] = [];
        const pairs = pairsAddressesOf(join(s.project, r.dir, (u.data && u.data.pairs) || "pairs.jsonl"));
        const report = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === r.key)?.section?.report || {};
        // An add the person chose to match now is asked as a match until a pairs line names it or it is left out.
        const outNow = new Set(s.kept.matchOut[r.key] || []);
        const was = s.kept.matchNow?.[r.key] || [];
        const now = was.filter((a) => adds.includes(a) && !pairs.includes(a) && !outNow.has(a));
        if (now.length !== was.length) {
          s.kept.matchNow = { ...(s.kept.matchNow ?? {}), [r.key]: now };
          s.save();
        }
        for (const a of now) {
          const type = a.replace(/^(module\.[^.]+\.)*/, "").split(".")[0];
          // The fresh pairing's word on it, when it has one: its candidates, or none, with "Leave it out" marked.
          const fresh = ((report.unmatched || []) as Any[]).find((x) => x && x.address === a);
          const h = matchHold(s, r, report, fresh ? { ...fresh, address: a, type: fresh.type || type } : { address: a, type, candidates: [], reason: "" });
          h.text = `The plan would make ${a}. If it exists, give its import id. If it is new, take it out and set its block aside.`;
          holds.push(h);
        }
        const rest = adds.filter((a) => !now.includes(a));
        // An instance stands for its block only when every instance the match, its report and the plan name is an add here.
        const planned = (((u.data && u.data.planRead && u.data.planRead.changes) || []) as Any[]).map((c) => String(c.address));
        const named = [...new Set([...pairs, ...reportAddresses(report), ...adds, ...planned])];
        const blockOf = (a: string): string => {
          const b = a.replace(/\[[^\]]*\]$/, "");
          return b !== a && named.filter((x) => x.startsWith(`${b}[`)).every((x) => rest.includes(x)) ? b : a;
        };
        for (const a of [...new Set(rest.map(blockOf))]) holds.push(await addHold(s, r, a, report, stop, adds));
        return holds;
      };
      if (adds.length && p.todo.length === 1) {
        const holds = await addHolds();
        if (holds.every((h) => h.choices.length)) return { kind: "hold", holds: planBuilt(holds) };
        return { kind: "fix", unit: u, text: [p.headline, ...holds.map((h) => h.text)] };
      }
      // An import that would be made again: the page's "Ignore these in the code" is a hold here, with the same edit.
      const holds: Hold[] = [];
      // The replace a setting forces is asked first; one forced only by what the apply would make again waits for the plan after it.
      const replaces: Any[] = p.importReplaces || [];
      const firsts = replaces.filter((x) => !x.knockOn);
      const waiting = firsts.length ? replaces.filter((x) => x.knockOn) : [];
      if (!firsts.length && replaces.length) return { kind: "fix", unit: u, text: [p.headline, ...replaces.map((x) => `${x.address} would be made again because ${x.attrs.join(", ")} ${x.attrs.length === 1 ? "is" : "are"} known only after the apply. Something it depends on is made again first: fix that, then plan again.`)] };
      // The engine's classification of this plan: evidence for which way to recommend.
      const proofs: Map<string, ReplaceProof[]> | null = G.replaceUnread({ ...u.data, planClass: G.classOf(s.state, u) });
      for (const x of firsts) {
        if (!x.attrs.length) continue;
        const line = p.todo.find((t: string) => t.startsWith(`${x.address} `)) || `${x.address} would be made again.`;
        // An argument of the code that differs from what the import read: ignore it, set it, or leave it.
        if (!x.generated) {
          holds.push(await importReplaceHold(s, r, { ...x, refs: ignoreRefs(proofs, x) }, line, replaceNotReadBack(proofs, x), stop));
          continue;
        }
        const e = await s.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(x.address)}&attrs=${encodeURIComponent(x.attrs.join(","))}`).catch(() => null);
        if (!e || !e.edit) continue;
        holds.push({
          code: `ignore.${r.key}.${x.address}`,
          unit: r.key,
          text: line,
          detail: [`"Ignore these in the code": ${G.IGNORE_COST}`, ...e.edit.diff],
          screen: { ask: `terraform would replace ${x.address} unless the code ignores ${x.attrs.length === 1 ? "1 setting" : `${x.attrs.length} settings`} the import cannot carry.`, body: e.edit.diff },
          choices: [{ value: "write", text: "Write the edit" }],
          flag: answerFlag(`ignore.${r.key}.${x.address}`, "write"), recommend: "write",
          apply: async (choice: string) => {
            if (choice !== "write") return `${choice} is not a choice here: write.`;
            const w = await s.lifecycleEdit(r.dir, x.address, x.attrs, e.edit);
            if ("error" in w) return w.error;
            s.io.stderr(`Edited ${w.file}: ${x.address} ignores ${x.attrs.join(", ")}. It plans again.\n`);
            s.replanned.delete(`failed:${r.key}`);
            await s.refresh(true);
            return undefined;
          },
        });
      }
      // The add line of a resource left out at Match is asked beside the replaces, when each add has a question.
      const addLine = adds.length ? p.todo.find((t: string) => /^\d+ to add\b/.test(t)) : undefined;
      const forAdds = addLine ? await addHolds() : [];
      const otherTodo = p.todo.filter((t: string) => t !== addLine && !replaces.some((x) => t.startsWith(`${x.address} `)));
      if (holds.length && holds.length === firsts.length && !otherTodo.length && forAdds.every((h) => h.choices.length)) {
        if (waiting.length) holds[0]!.detail = [...(holds[0]!.detail ?? []), `Then it plans again. ${waiting.map((x) => x.address).join(", ")} would be made again only because of this replace: asked after, if still so.`];
        return { kind: "hold", holds: planBuilt([...forAdds, ...holds]) };
      }
      return { kind: "fix", unit: u, text: stop };
    }
    if (p.status === "hold") {
      return {
        kind: "hold",
        holds: p.generated
          .filter((g: Any) => !g.choice)
          .map((g: Any) => ({
            code: `generated.${r.key}.${g.address}`,
            unit: r.key,
            text: g.text,
            detail: g.consumers.map((c: Any) => c.text),
            choices: [
              { value: "import", text: `Import the old value. ${g.importText}` },
              { value: "accept", text: `${g.acceptLabel}. ${g.acceptText}` },
              { value: "leave", text: `Leave it out for now. ${g.leaveText}` },
            ],
            flag: answerFlag(`generated.${r.key}.${g.address}`, "import|accept|leave"),
            apply: async (choice: string) => {
              if (!["import", "accept", "leave"].includes(choice)) return `${choice} is not a choice here: import, accept or leave.`;
              s.state.generated[r.key] = { ...(s.state.generated[r.key] || {}), [g.address]: choice };
              s.save();
              return undefined;
            },
          })),
      };
    }
    if (p.status === "replan") {
      // Left out for now: behold comments the block out, with the edit shown first.
      const leave: Hold[] = [];
      // A set-aside behold cannot write: its reason replaces the promise of an edit.
      const unwritten = new Map<string, string>();
      for (const g of p.generated.filter((x: Any) => x.choice === "leave")) {
        const h = await setAsideHold(s, r, g.address, `${g.address} is left out for now. Give its users the value as a variable.`);
        if (h.choices.length) leave.push(h);
        else {
          // Read by other blocks, so it cannot just be set aside: behold keeps the cloud's value instead, when it can say how.
          const k = await keepValueHold(s, r, g.address);
          if ("hold" in k) leave.push(k.hold);
          else unwritten.set(g.address, `${h.text} ${k.none}`);
        }
      }
      if (leave.length) return { kind: "hold", holds: leave };
      // A value whose import id is its secret: behold writes a block that reads it from a sensitive variable, and asks the value into memory.
      const byValue: Hold[] = [];
      for (const g of p.generated.filter((x: Any) => x.choice === "import" && secretId(x.address))) {
        const h = await secretImportHold(s, r, g.address);
        if (h) byValue.push(h);
      }
      if (byValue.length) return { kind: "hold", holds: byValue };
      const lines: string[] = [];
      const text = [p.headline];
      for (const g of p.generated) {
        if (g.choice === "import" && secretId(g.address)) continue;
        if (g.choice === "import") {
          text.push(`${g.address}: ${g.importText}`, g.readBack, g.keptText);
          if (g.importBlock) lines.push(g.importBlock);
        } else if (g.choice === "leave") text.push(unwritten.get(g.address) ?? `${g.address}: ${g.leaveText}`);
      }
      text.push("Then run behold cold-start again: it plans again.");
      return { kind: "fix", unit: u, text: text.filter(Boolean), lines };
    }
    if (p.status === "secret" || p.status === "read-changes") return { kind: "hold", holds: planBuilt(await planChoiceHolds(s, r, p)) };
    // Ready: the apply line is the person's. At the first one, the old backend in one line, and its steps as a note.
    const text = [`${r.label}: ${p.headline}`];
    const firstApply = !sf.rows.some((x: Any) => x.done);
    if (firstApply) text.push(G.OLD_STATE_NOTE);
    const host = oldHost(s);
    const old = firstApply && (host || hostedBackend(s)) ? { line: G.oldBackendLine(host), steps: G.oldBackendSteps(host) as string[] } : undefined;
    if (old) text.push(old.line, `To switch it off: ${old.steps.map((x) => x.replace(/\.$/, "")).join("; ")}.`);
    // A deployment's workspace was made before its first plan (the check refuses terraform without it), so the apply needs no other line.
    text.push(G.applyEffect(p));
    text.push("Run it yourself in your terminal. Then run behold cold-start again: it plans again until the plan shows no changes or only the provider's every-run update.");
    // Updates that change no value are kept for the report without a tick.
    if (((p.quiet || []).length || (p.computed || []).length || (p.overwrites || []).some((x: Any) => x.chosen)) && !s.o.status) await keepAccepted(s, r, p);
    // An apply of this folder that stopped is the stop, until the folder's inputs change: the same apply is not offered again.
    const stopped = s.wizard ? stoppedApply(s, u) : undefined;
    if (stopped) return stopped;
    const read = s.rec("tfshow", u);
    const offer = s.wizard ? planOffer(p, r.applyLine, (u.data && u.data.planFile) || "", at(read && (read.endedAt ?? read.startedAt)), u) : undefined;
    // The saved plan lives only as long as this session: a printed line, run after it ends, is terraform's own apply, which plans and asks for yes.
    const command = s.wizard ? r.applyLine : G.applyLine(r.dir, r.unit, "");
    if (!s.wizard) {
      text.push(G.APPLY_PLANS_AGAIN, ...signInText(s, r.dir));
      // A value behold read from the cloud lives in its memory only: the wizard's apply has it.
      const inMemory = [...Object.entries(s.kept.readBack).filter(([, d]) => d === r.dir), ...Object.entries(s.kept.siteRead ?? {}).filter(([, x]) => x.dir === r.dir)].map(([n]) => n);
      if (inMemory.length) text.push(`This apply also needs ${inMemory.map((n) => `var.${n}`).join(", ")}, which behold read from the cloud and holds in memory. On a terminal, ${againLine(s)} runs the apply at your keypress with it.`);
    }
    return { kind: "apply", unit: u, command, text, ...(offer ? { offer } : {}), ...(old ? { oldBackend: old } : {}) };
  }
  return undefined;
}

/**
 * A generated value no import brings back, that other resources read: behold
 * writes the edit that keeps the cloud's value. Its block is commented out.
 * Each reader reads a sensitive variable with an empty default, and ignores
 * changes to that argument. No file holds the value, and a plain plan needs
 * no input.
 */
export async function keepValueHold(s: Session, r: Any, address: string): Promise<{ hold: Hold } | { none: string }> {
  const q = new URLSearchParams({ root: r.dir, address });
  const shown = await s.get(`/api/cold-start/keep-value?${q}`).catch(() => null);
  if (!shown || typeof shown.sha !== "string") return { none: (shown && (shown.none || shown.error)) || "behold could not ask its own server for the edit." };
  const code = `keep-value.${r.key}.${address}`;
  const readers = (shown.ignores as Any[]).map((g: Any) => `${g.address} (${g.arguments.join(", ")})`).join(", ");
  const body: string[] = (shown.edits as Any[]).flatMap((e: Any) => [`${e.file}${e.created ? " (new)" : ""}:`, ...e.diff]);
  return {
    hold: {
      code,
      unit: r.key,
      text: `${address} is read by ${readers}. No import brings its value back, and the cloud holds it. behold can keep it there.`,
      detail: [`Its block is commented out. Each reader reads ${shown.variables.length === 1 ? "a sensitive variable" : "sensitive variables"} with an empty default, and ignores changes to that argument.`, "No file holds the value. A plain plan needs no input.", ...body],
      screen: { ask: `Keep ${address} where the cloud holds it?`, body },
      choices: [{ value: "write", text: "Keep it in the cloud" }],
      recommend: "write",
      flag: answerFlag(code, "write"),
      apply: async (choice: string) => {
        if (choice !== "write") return `${choice} is not a choice here: write.`;
        const w = await s.post("/api/cold-start/keep-value", { root: r.dir, address, sha: shown.sha });
        if (w.status !== 200) return w.body.error || "The edit was refused.";
        for (const f of w.body.written || []) s.noteEdit(f);
        s.io.stderr(`Edited ${(w.body.written || []).join(", ")}: ${address} is kept where the cloud holds it.\n`);
        await s.refresh(true);
        return undefined;
      },
    },
  };
}

/**
 * A generated value whose import id is its secret (a password): its value
 * is read from the resource argument the code puts it in, solved from the
 * live text, or typed with echo off. It stays in memory, and the import
 * block reads it from a sensitive variable. Undefined once both are there.
 */
export async function secretImportHold(s: Session, r: Any, address: string): Promise<Hold | undefined> {
  const variable = valueVariable(address);
  const deployment = (r.unit && r.unit.deployment) || "";
  const write = async (): Promise<string | undefined> => {
    const res = await s.post("/api/cold-start/value-import", { root: r.dir, address, deployment });
    if (res.status !== 200 && res.status !== 409) return res.body.error || "The import block could not be written.";
    if (res.status === 200) s.io.stderr(`Wrote the import block for ${address} in ${res.body.file}. Its id is read from ${variable}, kept in memory only.\n`);
    return undefined;
  };
  if (s.memory[variable] !== undefined) {
    if (!existsSync(join(s.project, r.dir, valueImportsFile(deployment)))) {
      const no = await write();
      if (no) return { code: `value.${r.key}.${variable}`, unit: r.key, text: no, choices: [], flag: varFlag(variable), apply: async () => no };
    }
    return undefined;
  }
  const site = await s.get(`/api/cold-start/value-site?${new URLSearchParams({ root: r.dir, address, deployment })}`);
  const sites: Any[] = (site && site.sites) || [];
  const solved = site && site.solved && typeof site.solved.value === "string" ? site.solved : undefined;
  const code = `value.${r.key}.${variable}`;
  // Read back once already: the choice stands, and the read is offered again whatever this process has read so far.
  const chosen = !!(s.kept.siteRead && s.kept.siteRead[variable]);
  const readable = !!solved || chosen || sites.length > 0;
  const where = solved ? `Found in ${solved.address}'s ${solved.argument}: the code builds that text from it, and the live text gives it back exactly.` : sites.length ? sites.map((x: Any) => x.words).join(" ") : "The code puts it in no other resource. Find it where it was kept.";
  return {
    code,
    unit: r.key,
    text: `${address} imports by the password itself. behold writes an import block that reads it from the sensitive variable ${variable}.`,
    detail: [where, "It is kept in memory only and never printed or written."],
    choices: readable ? [{ value: "read", text: "Read it back", ...(solved ? { source: `${solved.address}.${solved.argument}` } : {}) }] : [],
    ...(readable ? { recommend: "read" } : {}),
    flag: readable ? answerFlag(code, "read") : varFlag(variable),
    secret: true,
    free: true,
    apply: async (choice: string) => {
      if (!s.kept.secretNames.includes(variable)) s.kept.secretNames.push(variable);
      if (choice === "read") {
        const v = solved ? solved.value : await readSite(s, r.dir, address, deployment);
        if (v === undefined) return "behold could not read it back: the newest plan holds no live text it can solve. Type it instead.";
        s.give(variable, v);
        // The choice is kept, never the value: a later run reads it back again.
        s.kept.siteRead = { ...(s.kept.siteRead ?? {}), [variable]: { dir: r.dir, address, deployment } };
      } else s.give(variable, choice);
      s.save();
      return write();
    },
  };
}

/** Whether a read-back secret is still read by a plan: its folder's by-value imports file is there. Once applied, that file is gone. */
function siteReadNeeded(s: Session, x: { dir: string; deployment: string }): boolean {
  return existsSync(join(s.project, x.dir, valueImportsFile(x.deployment)));
}

/**
 * A secret read back from the live text that holds it, into memory only. The
 * live text is in the newest plan read of this process: when there is none,
 * behold reads the saved plan again (terraform show, read-only) first.
 */
async function readSite(s: Session, dir: string, address: string, deployment: string): Promise<string | undefined> {
  const ask = async () => {
    const site = await s.get(`/api/cold-start/value-site?${new URLSearchParams({ root: dir, address, deployment })}`).catch(() => null);
    return site && site.solved && typeof site.solved.value === "string" ? (site.solved.value as string) : undefined;
  };
  const first = await ask();
  if (first !== undefined) return first;
  const unit = s.units().find((u: Any) => u.dir === dir && (u.deployment || "") === deployment);
  if (!unit || !(unit.data && unit.data.planFile)) return undefined;
  const ran = await s.run("tfshow", unit);
  if (!("record" in ran) || ran.record.state !== "succeeded") return undefined;
  return await ask();
}

/** Why the engine wrote no import block for a match, read from its own sentence (the entry has no structured cause). */
export type Refusal = { address: string; reason: string } & ({ cause: "id"; code: string; live: string } | { cause: "owner"; key: string; value: string } | { cause: "logid" } | { cause: "other" });

export function refusalCause(e: { address: string; reason?: string }): Refusal {
  const reason = String(e.reason || "");
  const id = /the configuration gives \S+ (?:the )?.*?"([^"]+)", and the pair names id "([^"]+)"(?: \(the live object reads "([^"]+)"\))?/i.exec(reason);
  if (id) return { address: e.address, reason, cause: "id", code: id[1]!, live: id[3] ?? id[2]! };
  const owner = /The live object carries (\S+) = "([^"]*)": another estate owns it/.exec(reason);
  if (owner) return { address: e.address, reason, cause: "owner", key: owner[1]!, value: owner[2]! };
  if (/Pair it by hand with its import id/.test(reason)) return { address: e.address, reason, cause: "logid" };
  return { address: e.address, reason, cause: "other" };
}

/**
 * The one variable value that makes every rendered id the live one: the
 * variable's current value is in each id the code renders, and putting a
 * candidate in its place gives the live id, for every entry.
 */
export function explainingValue(entries: { code: string; live: string }[], given: Record<string, string>, candidates: (name: string) => string[]): { name: string; from: string; value: string } | undefined {
  for (const [name, from] of Object.entries(given)) {
    if (!from || !entries.every((e) => e.code.includes(from))) continue;
    for (const value of candidates(name)) {
      if (value === from) continue;
      if (entries.every((e) => e.code.split(from).join(value) === e.live)) return { name, from, value };
    }
  }
  return undefined;
}

/** An id's name: the part after its last ":" or "/". */
const idName = (x: string) => x.replace(/^.*[:/]/, "");

/** The live id's name up to where it and the code's part again: "qfl-prod-..." beside "qfl-stage-orders". Whole when `whole`. */
function liveHead(code: string, live: string, whole: boolean): string {
  const a = idName(code);
  const b = idName(live);
  if (whole) return b;
  let j = 0;
  while (j < a.length && j < b.length && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return j > 1 ? `${b.slice(0, b.length - j + 1)}...` : b;
}

/** The values a variable is known to take: the finder's, every variables file, its validation and the names the listing holds. */
function knownValues(s: Session, name: string): string[] {
  const roots: string[] = ((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir));
  const listed = listedNames(userIndexDir(s.io.env), ((s.F.graph && s.F.graph.sources) || []).map((x: Any) => String(x.scopeKey || "")).filter(Boolean));
  return [...new Set([...findsFor(s, name, false).map((f) => f.value), ...roots.flatMap((d) => fromFiles(s.project, d, name).map((f) => f.value)), ...fromValidation(roots, name).map((f) => f.value), ...fromNames(roots, name, roots, listed).map((f) => f.value), ...nameValues(roots, name, listed)])];
}

/**
 * Matches the engine wrote no import block for, grouped by cause, each group
 * a question whose choices behold can carry out: a value that lines them all
 * up, taking them out of the recovery, or the engine's sentence as is.
 */
/** The pair the engine's pairing report gives an address, when it gives one with its reason. */
function pairedOn(report: Any, address: string): { id: string; on: string } | undefined {
  const p = (((report && report.paired) || []) as Any[]).find((x) => x && x.address === address);
  return p && typeof p.on === "string" && p.on && p.id !== undefined ? { id: String(p.id), on: p.on } : undefined;
}

/**
 * The engine's own dry run (live-import -ids, read-only) on a folder's pairs,
 * asked when the engine paired a resource with its reason and the imports run
 * then refused that pair for its ids: the dry run's entries by address, or
 * null when it gave no verdict. It runs once per pass, never under --status.
 */
async function pairVerdict(s: Session, r: Any, since: Any, entries: { address: string; reason?: string }[]): Promise<Map<string, Any> | null> {
  const report = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === r.key)?.section?.report || {};
  if (!entries.map(refusalCause).some((x) => x.cause === "id" && pairedOn(report, x.address))) return null;
  const fresh = () => {
    const u = s.units().find((x: Any) => x.key === r.key) ?? r.unit;
    const rec = s.rec("dryrun", u);
    const doc = u && u.data && u.data.dryRun;
    return rec && rec.state === "succeeded" && at(rec.startedAt) >= at(since && since.startedAt) && doc && typeof doc === "object" ? doc : null;
  };
  let doc = fresh();
  if (!doc && !s.o.status && !s.tried.has(`dryrun@${r.key}`)) {
    await s.run("dryrun", r.unit);
    await s.refresh(true);
    doc = fresh();
  }
  if (!doc) return null;
  return new Map(((doc.entries || []) as Any[]).filter((e) => e && typeof e.address === "string").map((e) => [e.address as string, e]));
}

function refusedAction(s: Session, r: Any, entries: { address: string; reason?: string }[], dry: Map<string, Any> | null = null): Action {
  const u = r.unit;
  const all = entries.map(refusalCause);
  const holds: Hold[] = [];
  const takeOut = async (addrs: string[]) => {
    s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), ...addrs])];
    s.save();
    return undefined;
  };
  const listed = (xs: Refusal[]) => xs.map((x) => `  ${x.address}`).join("\n");
  const ids = all.filter((x): x is Refusal & { cause: "id" } => x.cause === "id");
  if (ids.length) {
    const given = Object.fromEntries(s.kept.varNames.filter((n) => !s.secretNames().has(n) && s.memory[n] !== undefined).map((n) => [n, s.memory[n]!]));
    const fix = explainingValue(ids, given, (name) => knownValues(s, name));
    const n = ids.length;
    const them = n === 1 ? "it" : `these ${n}`;
    const code = `refused.${r.key}`;
    const first = ids[0]!;
    const said = `The code names ${idName(first.code)}. The live one${n === 1 ? " is" : "s are"} ${liveHead(first.code, first.live, n === 1)}.`;
    if (fix) {
      holds.push({
        code,
        unit: r.key,
        text: `${r.label}: ${n} resource${n === 1 ? " does" : "s do"} not line up. With ${fix.name} = ${fix.from} the code names ${idName(first.code)}. The live one${n === 1 ? " is" : "s are"} ${liveHead(first.code, first.live, n === 1)}.`,
        detail: [`With ${fix.name} = ${fix.value}, ${n === 1 ? "it lines" : `all ${n} line`} up.`, ...ids.map((x) => `  ${x.address}`)],
        screen: { ask: `${r.label}: ${n} resource${n === 1 ? " does" : "s do"} not line up.`, body: [`With ${fix.name} = ${fix.from} the code names ${idName(first.code)}. The live one${n === 1 ? " is" : "s are"} ${liveHead(first.code, first.live, n === 1)}.`] },
        choices: [
          { value: `var:${fix.value}`, text: `use ${fix.name} = ${fix.value} (recommended)`, label: `use ${fix.name} = ${fix.value} (recommended)`, source: n === 1 ? "it then lines up" : `all ${n} then line up` },
          { value: "out", text: `keep ${fix.name} = ${fix.from} and take ${them} out of the recovery`, label: `keep ${fix.name} = ${fix.from} and take ${them} out of the recovery` },
          { value: "show", text: `show the ${n}`, label: `show the ${n}` },
        ],
        recommend: `var:${fix.value}`,
        fix: { var: fix.name, value: fix.value, explains: n },
        flag: varFlag(fix.name, fix.value),
        apply: async (choice) => {
          if (choice === "show") return listed(ids);
          if (choice === "out") return takeOut(ids.map((x) => x.address));
          if (choice !== `var:${fix.value}`) return `${choice} is not a choice here.`;
          // The value everywhere it was given; what was written with the old one is written again.
          s.give(fix.name, fix.value);
          s.kept.valueSources = { ...(s.kept.valueSources ?? {}), [fix.name]: `lines up ${n} live resource${n === 1 ? "" : "s"} in ${r.label}` };
          // Matches left out under the old value were judged on ids it rendered: they are matched again with the new one.
          delete s.kept.matchOut[r.key];
          if (s.state.leftOut) delete s.state.leftOut[r.key];
          s.save();
          s.tried.delete(`pair@${r.key}`);
          s.tried.delete(`imports@${r.key}`);
          await s.run("pair", u);
          await s.run("imports", u);
          return undefined;
        },
      });
    } else {
      // No one value lines them up: each one is taken out, or matched to another listed resource of its type.
      const report = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === r.key)?.section?.report || {};
      for (const x of ids) {
        const type = x.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0];
        const offer = candidateFilter(report, estateReports(s));
        const others = ((report.unclaimed || []) as Any[]).filter((c) => c.type === type && c.id && offer(c)).slice(0, 12);
        const one = `refused.${r.key}.${x.address}`;
        // The engine paired it with its reason: its own dry run of the pair decides whether taking it out is marked.
        const pair = pairedOn(report, x.address);
        const verdict = pair && dry ? dry.get(x.address) : undefined;
        const mark = !pair || (!!verdict && verdict.status === "REFUSED");
        const said = pair ? `${x.address} does not line up. The engine paired it with "${pair.id}". The configuration renders "${x.code}".` : `${x.address} does not line up. The code names ${idName(x.code)}. The live one is ${idName(x.live)}.`;
        // The engine's own words go on lines of their own: how it paired, and why its dry run refuses.
        const onWords = pair && pair.on ? ["How the engine paired it:", `  ${G.engineQuote(pair.on)}`] : [];
        const dryWords = !pair ? [] : !verdict ? ["The engine's dry run gave no verdict on this pair."] : verdict.status === "REFUSED" ? ["The engine's dry run refuses the pair too.", ...(verdict.reason ? [`  ${G.engineQuote(verdict.reason)}`] : [])] : [`The engine's dry run takes the pair (${String(verdict.status).toLowerCase()}).`];
        const outLabel = `take it out of the recovery${mark ? " (recommended)" : ""}`;
        holds.push({
          code: one,
          unit: r.key,
          text: said,
          detail: [x.reason, ...onWords, ...dryWords],
          ...(mark ? {} : { screen: { ask: said, body: [...onWords, ...dryWords, x.reason], noDefault: true } }),
          choices: [
            ...others.map((c) => ({ value: `id:${c.id}`, text: `${c.name || c.id}: listed, not taken by another block`, label: String(c.name || c.id), source: "listed, no block took it" })),
            { value: "out", text: outLabel, label: outLabel },
            ...(mark ? [] : [{ value: "leave", text: "Leave it for me: the folder waits, and the other folders go on", label: "leave it for me" }]),
          ],
          // A listed object of the same kind is offered, never marked: leaving it out is, unless the engine paired it and its dry run takes the pair.
          ...(mark ? { recommend: "out" } : {}),
          flag: answerFlag(one, mark ? "out" : "out|leave"),
          apply: async (choice) => {
            if (choice === "out") return takeOut([x.address]);
            if (choice === "leave" && !mark) return leaveForMe(s, r, one, [said, ...dryWords]);
            if (!choice.startsWith("id:")) return `${choice} is not a choice here.`;
            const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line: G.handPairLine(x.address, choice.slice(3)), ...(r.deployment ? { deployment: r.deployment } : {}) });
            if (res.status !== 200) return res.body.error || "The line was refused.";
            s.dirty.set(r.key, u);
            s.tried.delete(`imports@${r.key}`);
            return undefined;
          },
        });
      }
    }
  }
  const owned = all.filter((x): x is Refusal & { cause: "owner" } => x.cause === "owner");
  for (const [estate, group] of [...new Map(owned.map((x) => [x.value, owned.filter((y) => y.value === x.value)])).entries()]) {
    const n = group.length;
    const code = `owned.${r.key}.${estate}`;
    const release = `${G.engineCommand(s.F.runs)} live-release -estate=${estate}`;
    holds.push({
      code,
      unit: r.key,
      text: `${r.label}: ${n} resource${n === 1 ? " is" : "s are"} tagged as belonging to ${estate} (${group[0]!.key} = "${estate}"). behold imports nothing another estate owns.`,
      detail: group.map((x) => `  ${x.address}`),
      choices: [
        { value: "out", text: `take ${n === 1 ? "it" : `these ${n}`} out of the recovery`, label: `take ${n === 1 ? "it" : `these ${n}`} out of the recovery` },
        { value: "how", text: `show how ${estate} releases ${n === 1 ? "it" : "them"}`, label: `show how ${estate} releases ${n === 1 ? "it" : "them"}` },
      ],
      recommend: "out",
      flag: answerFlag(code, "out"),
      apply: async (choice) => {
        if (choice === "how") return `In ${estate}'s own folder, this dry run lists what it would release. behold never runs it:\n  ${release}\nThen run behold cold-start again.`;
        if (choice !== "out") return `${choice} is not a choice here.`;
        return takeOut(group.map((x) => x.address));
      },
    });
  }
  // An id a CI log gave, which the engine takes only as the person's own match: one question each, [a] for all of the folder.
  const pairsFile = join(s.project, r.dir, (u.data && u.data.pairs) || "pairs.jsonl");
  for (const x of all.filter((y) => y.cause === "logid")) {
    const logged = pairsLine(pairsFile, x.address);
    const code = `logid.${r.key}.${x.address}`;
    // The logged id already given as the person's own and still refused: the engine rejected it. Its words, and typing the id.
    const rejected = !!logged && (logged as Any).from === "hand";
    const ask = rejected
      ? `${x.address}: the engine did not take the logged id ${logged!.id}.`
      : logged
        ? `${x.address}: the CI log gives the id ${logged.id}, but a log cannot prove that is the id this kind of resource imports by.`
        : `${x.address}: a log gave its id, but a log cannot prove that is the id this kind of resource imports by.`;
    const useIt = logged && !rejected;
    holds.push({
      code,
      unit: r.key,
      text: ask,
      ...(rejected && engineWordsOf(x.reason) ? { detail: ["The engine's words:", `  ${G.engineQuote(engineWordsOf(x.reason))}`] } : {}),
      screen: { ask, allLabel: "use all the logged ids", ...(rejected && engineWordsOf(x.reason) ? { body: ["The engine's words:", `  ${G.engineQuote(engineWordsOf(x.reason))}`] } : {}) },
      choices: [
        ...(useIt ? [{ value: "use", text: `use ${logged!.id}: behold checks it by reading the resource (recommended)`, label: `use ${logged!.id} (recommended)`, source: "behold checks it by reading the resource" }] : []),
        { value: "id:<import id>", text: `Type its import id: a match by hand${rejected ? " (recommended)" : ""}`, label: `type its import id${rejected ? " (recommended)" : ""}` },
        { value: "out", text: "take it out of the recovery", label: "take it out of the recovery" },
      ],
      recommend: useIt ? "use" : rejected ? "id:<import id>" : "out",
      flag: answerFlag(code, useIt ? "use" : rejected ? "id:<import id>" : "out"),
      apply: async (choice) => {
        if (choice === "out") return takeOut([x.address]);
        if (choice.startsWith("id:")) {
          if (/^id:<.*>$/.test(choice)) return "Type the import id in place of <import id>.";
          // The typed id replaces the logged one: the old line leaves the pairs file first.
          dropPairsLine(pairsFile, x.address);
          const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line: G.handPairLine(x.address, choice.slice(3)), ...(r.deployment ? { deployment: r.deployment } : {}) });
          if (res.status !== 200) return res.body.error || "The line was refused.";
          s.dirty.set(r.key, u);
          s.tried.delete(`imports@${r.key}`);
          return undefined;
        }
        if (choice !== "use" || !useIt) return `${choice} is not a choice here.`;
        markHand(pairsFile, x.address);
        s.tried.delete(`imports@${r.key}`);
        await s.run("imports", u);
        // The plan that follows reads it from the cloud: a resource the provider cannot find stops there, with take-out offered.
        const still = (s.rec("imports", u)?.leftOut || []).find((y: Any) => y.address === x.address);
        return still ? `The engine did not take ${logged!.id}. ${engineWordsOf(still.reason) ? `Its words:\n  ${G.engineQuote(engineWordsOf(still.reason))}\n` : "It gave no reason. "}Type its import id, or take it out.` : undefined;
      },
    });
  }
  // The rest, one question per cause: the engine's sentence once, the resources it names under it, `again` once.
  const others = all.filter((y) => y.cause === "other");
  let ranAgain = false;
  for (const [reason, group] of [...new Map(others.map((x) => [x.reason || "", others.filter((y) => (y.reason || "") === (x.reason || ""))])).entries()]) {
    const n = group.length;
    const one = n === 1;
    const code = one ? `refused.${r.key}.${group[0]!.address}` : `refused.${r.key}.cause-${causeKey(reason)}`;
    // A cause in the environment (a provider that cannot connect, a sign-in): fixed in the shell, never by taking resources out.
    const env = environmentCause(reason);
    const what = one ? `${group[0]!.address} got no import block.` : `${n} resources got no import block, for one cause.`;
    holds.push({
      code,
      unit: r.key,
      text: `${r.label}: ${what}${reason ? "" : " The engine gave no reason."}`,
      detail: [...(reason ? ["The engine's words:", `  ${G.engineQuote(reason)}`] : []), ...(one ? [] : group.map((x) => `  ${x.address}`))],
      screen: { ask: `${r.label}: ${what}`, body: [...(reason ? ["The engine's words:", `  ${G.engineQuote(reason)}`] : ["The engine gave no reason."]), ...(one ? [] : group.map((x) => `  ${x.address}`))] },
      choices: env
        ? [
            { value: "again", text: "write the import blocks again: the cause is fixed (recommended)", label: "write the import blocks again (recommended)" },
            { value: "out", text: `take ${one ? "it" : `these ${n}`} out of the recovery`, label: `take ${one ? "it" : `these ${n}`} out of the recovery` },
          ]
        : [
            { value: "out", text: `take ${one ? "it" : `these ${n}`} out of the recovery`, label: `take ${one ? "it" : `these ${n}`} out of the recovery` },
            { value: "again", text: "write the import blocks again: the cause is fixed", label: "write the import blocks again" },
          ],
      ...(env ? { recommend: "again" } : {}),
      flag: answerFlag(code, env ? "again" : "out"),
      apply: async (choice) => {
        if (choice === "out") return takeOut(group.map((x) => x.address));
        if (choice === "again") {
          // Once for the whole folder, whichever question asked it.
          if (ranAgain) return undefined;
          ranAgain = true;
          s.tried.delete(`imports@${r.key}`);
          await s.run("imports", u);
          return undefined;
        }
        return `${choice} is not a choice here.`;
      },
    });
  }
  return { kind: "hold", holds };
}

/**
 * An ignore behold wrote for keep, that left the update in place: the file
 * goes back to how it was before that edit, when nothing else changed it
 * since. Answers what was done, in words.
 */
function undoDeadIgnore(s: Session, key: string): string {
  const at = (s.kept.keptIgnores ?? {})[key];
  if (!at || !existsSync(at)) return "";
  try {
    const rec = JSON.parse(readFileSync(at, "utf8")) as { file: string; before: string; after: string };
    const file = join(s.project, rec.file);
    if (!existsSync(file) || readFileSync(file, "utf8") !== rec.after) return `${rec.file} changed since behold's edit, so behold left it: take the ignore out by hand.`;
    writeFileSync(file, rec.before);
    const left = { ...(s.kept.keptIgnores ?? {}) };
    delete left[key];
    s.kept.keptIgnores = left;
    s.save();
    return `behold took its ignore out of ${rec.file} again.`;
  } catch {
    return "";
  }
}

/**
 * Keep for an update: an ignore behold already wrote for it that left the
 * update in place is dead, so keep is not offered again. Its line for the
 * hold, the ignore taken out again; undefined when keep can be offered.
 */
function deadKeep(s: Session, r: Any, address: string, attrs: string[]): string | undefined {
  const keyOf = `${r.key}|${address}`;
  if (!(s.kept.keptIgnores ?? {})[keyOf]) return undefined;
  const undone = undoDeadIgnore(s, keyOf);
  return `Ignoring ${attrs.join(", ")} did not remove the update: the provider still sends it.${undone ? ` ${undone}` : ""}`;
}

/**
 * Keep the live value: write the ignore_changes edit the hold showed, keep
 * the file as it was to undo it if the update survives it, and plan again.
 * A live secret and every other update that writes share it.
 */
async function writeKeep(s: Session, r: Any, address: string, attrs: string[], e: Any, secret = false): Promise<string | undefined> {
  if (!e || !e.edit) return (e && (e.none || e.error)) || "The ignore edit could not be worked out.";
  const keyOf = `${r.key}|${address}`;
  const file = join(s.project, e.edit.file || "");
  const was = e.edit.file && existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const w = await s.lifecycleEdit(r.dir, address, attrs, e.edit, secret);
  if ("error" in w) return w.error;
  if (was !== undefined) {
    const at = join(s.cache, "ignore-undo", createHash("sha256").update(keyOf).digest("hex").slice(0, 16));
    mkdirSync(dirname(at), { recursive: true, mode: 0o700 });
    writeFileSync(at, JSON.stringify({ file: e.edit.file, before: was, after: readFileSync(file, "utf8") }), { mode: 0o600 });
    s.kept.keptIgnores = { ...(s.kept.keptIgnores ?? {}), [keyOf]: at };
    s.save();
  }
  // The folder plans again: each update accepted for this plan is answered again for that one.
  keptAgainst.set(s, new Map([...(keptAgainst.get(s) ?? []), [r.key, r.planAt]]));
  const ticked: string[] = s.state.ticks[r.key] && s.state.ticks[r.key].at === r.planAt ? s.state.ticks[r.key].keys : [];
  for (const k of ticked) {
    const code = k.startsWith("new:") ? `new.${r.key}.${k.slice(4)}` : `changes.${r.key}.${k}`;
    s.answers.set(code, "accept");
    s.used.add(code);
  }
  s.io.stderr(`Edited ${w.file}: ${address} ignores ${attrs.join(", ")} and keeps its live value. It plans again.\n`);
  await s.refresh(true);
  return undefined;
}

/** Per run, the plan each unit's last keep was written against: an accept given for that plan waits for the plan the keep makes. */
const keptAgainst = new WeakMap<Session, Map<string, unknown>>();

/** A refusal whose cause is outside the code: the provider could not connect or sign in. */
export function environmentCause(reason: string): boolean {
  return /could not be used|cannot evaluate the configuration of provider|credential|sign[- ]?in|log ?in|kubeconfig|unauthori[sz]ed|forbidden|access denied|expired|connection refused|no such host|dial tcp|i\/o timeout|context deadline exceeded/i.test(reason);
}

/** A short, stable key for a refusal cause in an answer's code. */
const causeKey = (reason: string): string => createHash("sha256").update(reason).digest("hex").slice(0, 8);

/** The addresses a pairs file names. */
function pairsAddressesOf(file: string): string[] {
  return readFileSafeCli(file)
    .split("\n")
    .flatMap((l) => {
      try {
        const a = (JSON.parse(l) as { address?: string }).address;
        return a ? [a] : [];
      } catch {
        return [];
      }
    });
}

/** Every unit's pairing report: where the estate's code matched something. */
function estateReports(s: Session): Any[] {
  return ((G.pairFacts(s.state, s.F).rows as Any[]) || []).map((x) => x.section && x.section.report).filter(Boolean);
}

/** A pairs file's line for an address, as its id and where it came from. */
function pairsLine(file: string, address: string): { id: string; from: string } | undefined {
  for (const l of readFileSafeCli(file).split("\n")) {
    try {
      const v = JSON.parse(l) as { address?: string; id?: string; from?: string };
      if (v.address === address && typeof v.id === "string") return { id: v.id, from: String(v.from ?? "") };
    } catch {
      continue;
    }
  }
  return undefined;
}

/** Mark an address's line in a pairs file as the person's own match: its id is kept, its source becomes "hand". */
function markHand(file: string, address: string): void {
  const out = readFileSafeCli(file)
    .split("\n")
    .map((l) => {
      try {
        const v = JSON.parse(l) as { address?: string; id?: string };
        return v.address === address ? JSON.stringify({ address, id: v.id, from: "hand" }) : l;
      } catch {
        return l;
      }
    });
  writeFileSync(file, out.join("\n"));
}

function readFileSafeCli(f: string): string {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
}

/** A match whose only evidence is tags, as the engine reports it. */
export interface TagOnly {
  status: "needs_confirmation";
  address: string;
  candidate: { id: string; name?: string };
  tags: Record<string, string>;
}

/** The tag-only matches of a pairs report: a list of their own, or entries of any list with that status. */
export function tagOnlyMatches(report: Any): TagOnly[] {
  // The engine's own list (as read, or as written) is tag-only by where it is; any other list says so by status.
  const own = [report.needsConfirmation, report.needs_confirmation].filter(Array.isArray).flat() as Any[];
  const other = [report.ambiguous, report.unmatched, report.paired].filter(Array.isArray).flat().filter((x: Any) => x && x.status === "needs_confirmation") as Any[];
  const out: TagOnly[] = [];
  for (const x of [...own, ...other]) {
    if (!x || typeof x.address !== "string" || !x.candidate || typeof x.candidate.id !== "string" || !x.candidate.id) continue;
    if (out.some((y) => y.address === x.address)) continue;
    out.push({ status: "needs_confirmation", address: x.address, candidate: { id: x.candidate.id, ...(typeof x.candidate.name === "string" ? { name: x.candidate.name } : {}) }, tags: Object.fromEntries(Object.entries(x.tags ?? {}).map(([k, v]) => [k, String(v)])) });
  }
  return out;
}

/** One tag-only match: yes (marked), no and pick another, or take it out; [a] says yes to the folder's every one. */
export function confirmHold(s: Session, r: Any, x: TagOnly): Hold {
  const code = `confirm.${r.key}.${x.address}`;
  const name = x.candidate.name || x.candidate.id;
  const tags = Object.entries(x.tags).map(([k, v]) => `${k}=${v}`).join(", ");
  const ask = `${x.address} matches ${name} only by its tags (${tags}).`;
  const key = `${r.key}|${x.address}`;
  return {
    code,
    unit: r.key,
    text: ask,
    screen: { ask, allLabel: "yes to all" },
    choices: [
      { value: "yes", text: "yes, that is it", label: "yes, that is it" },
      { value: "no", text: "no, pick another", label: "no, pick another" },
      { value: "out", text: "take it out", label: "take it out" },
    ],
    recommend: "yes",
    flag: answerFlag(code, "yes"),
    apply: async (choice) => {
      if (choice === "out") {
        s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), x.address])];
        s.save();
        return undefined;
      }
      if (choice === "no") {
        s.kept.confirmNo = { ...(s.kept.confirmNo ?? {}), [key]: x.candidate.id };
        s.save();
        return undefined;
      }
      if (choice !== "yes") return `${choice} is not a choice here.`;
      const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line: G.handPairLine(x.address, x.candidate.id), ...(r.deployment ? { deployment: r.deployment } : {}) });
      if (res.status !== 200) return res.body.error || "The line was refused.";
      s.kept.confirmed = { ...(s.kept.confirmed ?? {}), [key]: x.candidate.id };
      s.save();
      s.dirty.set(r.key, r.unit);
      return undefined;
    },
  };
}

/** An import the provider's read found nothing for: said plainly, taken out on an answer (its line leaves the pairs file). */
function notFoundHold(s: Session, u: Any, address: string): Hold {
  const code = `notfound.${u.key}.${address}`;
  const pairsFile = join(s.project, u.dir, (u.data && u.data.pairs) || "pairs.jsonl");
  const id = pairsLine(pairsFile, address)?.id;
  return {
    code,
    unit: u.key,
    text: `${address}: the provider found nothing with the id ${id ?? "behold used"}.`,
    choices: [{ value: "out", text: "take it out of the recovery", label: "take it out of the recovery" }],
    recommend: "out",
    flag: answerFlag(code, "out"),
    apply: async (choice) => {
      if (choice !== "out") return `${choice} is not a choice here.`;
      dropPairsLine(pairsFile, address);
      s.kept.matchOut[u.key] = [...new Set([...(s.kept.matchOut[u.key] || []), address])];
      s.save();
      s.tried.delete(`imports@${u.key}`);
      s.tried.delete(`tfplan@${u.key}`);
      await s.run("imports", u);
      return undefined;
    },
  };
}

/** The engine's sentence for a person to read: its pairs-file syntax left out, one full stop at the end. */
function engineWordsOf(reason: unknown): string {
  const t = String(reason || "").replace(/\s*\("from":\s*"hand"\)/g, "").trim();
  return t ? t.replace(/\.*$/, ".") : "";
}

/** A pairs file without an address's line. */
function dropPairsLine(file: string, address: string): void {
  const lines = readFileSafeCli(file).split("\n").filter((l) => {
    try {
      return (JSON.parse(l) as { address?: string }).address !== address;
    } catch {
      return true;
    }
  });
  writeFileSync(file, lines.join("\n"));
}

/** What a state file holds, for the words of the overwrite stop: its resources, its serial, when it was written. */
export function stateSummary(text: string, when: string): { resources: number; addresses: string[]; serial?: number; when: string } | undefined {
  try {
    const doc = JSON.parse(text) as { serial?: number; resources?: Array<{ module?: string; mode?: string; type?: string; name?: string; instances?: unknown[] }> };
    const rs = (doc.resources ?? []).filter((x) => x.mode !== "data");
    const addresses = rs.map((x) => `${x.module ? `${x.module}.` : ""}${x.type}.${x.name}`);
    return { resources: rs.reduce((n, x) => n + Math.max(1, (x.instances ?? []).length), 0), addresses, ...(typeof doc.serial === "number" ? { serial: doc.serial } : {}), when };
  } catch {
    return undefined;
  }
}

/** The state already at a place: read from the bucket (read-only) or the folder. */
function readPlace(s: Session, where: string, dir: string): { resources: number; addresses: string[]; serial?: number; when: string } | undefined {
  const m = /^s3:\/\/([^/]+)\/(.+)$/.exec(where);
  if (m) {
    const aws = awsCall(s);
    const region = s.o.stateRegion || String(s.state.inputs.stateRegion || "");
    const head = aws(["s3api", "head-object", "--bucket", m[1]!, "--key", m[2]!, ...(region ? ["--region", region] : []), "--output", "json"]);
    let when = "";
    try {
      when = String((JSON.parse(head.stdout || "{}") as { LastModified?: string }).LastModified ?? "").slice(0, 10);
    } catch {
      when = "";
    }
    const body = aws(["s3", "cp", `s3://${m[1]}/${m[2]}`, "-", ...(region ? ["--region", region] : [])]);
    return body.status === 0 ? stateSummary(body.stdout, when) : undefined;
  }
  const file = isAbsolute(where) ? where : join(s.project, dir, where.replace(/^.*\//, "") || "terraform.tfstate");
  try {
    return stateSummary(readFileSync(file, "utf8"), statSync(file).mtime.toISOString().slice(0, 10));
  } catch {
    return undefined;
  }
}

/**
 * The stop before state is written where a state already is: another key
 * (recommended), what is in it, or writing over it on a typed yes. In a folder,
 * the old file is moved aside instead of another key.
 */
function occupiedHold(s: Session, r: Any, where: string): Hold {
  const code = `occupied.${r.key}`;
  const s3 = /^s3:\/\//.test(where);
  const got = readPlace(s, where, r.dir);
  const place = where.replace(/^s3:\/\//, "");
  const what = got ? ` (${got.resources} resource${got.resources === 1 ? "" : "s"}${got.when ? `, last written ${got.when}` : ""})` : "";
  const ask = `${place} already holds a state file${what}.`;
  const aside = `${r.dir === "." ? "" : `${r.dir}/`}terraform.tfstate.before-behold`;
  return {
    code,
    unit: r.key,
    text: `${ask} behold writes nothing over it unless you type yes.`,
    screen: { ask },
    choices: [
      s3 ? { value: "key:<another prefix>", text: "choose another key", label: "choose another key" } : { value: "aside", text: `move it to ${aside}`, label: `move it to ${aside}` },
      { value: "show", text: "show what is in it", label: "show what is in it" },
      { value: "overwrite:<type yes>", text: "overwrite it", label: "overwrite it" },
    ],
    recommend: s3 ? "key:<another prefix>" : "aside",
    flag: answerFlag(code, s3 ? "key:<another prefix>" : "aside"),
    apply: async (choice) => {
      if (choice === "show") return got ? [`Serial ${got.serial ?? "?"}. Its resources:`, ...got.addresses.slice(0, 20).map((a) => `  ${a}`), ...(got.addresses.length > 20 ? [`  and ${got.addresses.length - 20} more`] : [])].join("\n") : `behold could not read ${place}.`;
      if (choice.startsWith("overwrite:")) {
        if (choice !== "overwrite:yes") return "Type yes to write over it.";
        s.kept.overwrite = { ...(s.kept.overwrite ?? {}), [r.key]: where };
        s.save();
        return undefined;
      }
      if (choice === "aside" && !s3) {
        const file = join(s.project, r.dir, "terraform.tfstate");
        const to = join(s.project, aside);
        if (existsSync(to)) return `${aside} is already there. Move one of them, then run behold cold-start again.`;
        renameSync(file, to);
        s.io.stderr(`Moved ${r.dir === "." ? "" : `${r.dir}/`}terraform.tfstate to ${aside}.\n`);
        await s.refresh(true);
        return undefined;
      }
      const k = /^key:(.+)$/.exec(choice);
      if (k && s3 && !placeholder(k[1]!)) {
        const b = /^s3:\/\/([^/]+)\//.exec(where)![1]!;
        const p = parseOptions(["--state", `s3://${b}/${k[1]!.replace(/^\/+|\/+$/g, "")}`]);
        if (!("options" in p)) return "usage" in p ? p.usage : "That is not a key prefix.";
        s.o.state = p.options.state;
        for (const x of s.takeFlags()) s.live?.feed(x);
        s.save();
        await s.refresh(true);
        return undefined;
      }
      return `${choice} is not a choice here.`;
    },
  };
}

/** The engine's refusal of another owner's resource, in the reader's words. */
export function ownerWords(line: string): string {
  return line
    .replace(/The live object carries (\S+) = "([^"]*)": another estate owns it, and adoption never takes another estate's resource\. Nothing was written\./g, 'It carries another owner\'s tag: $1 = "$2". behold imports nothing another owner tagged.')
    .replace(/Correct each match in step 4, or take it out there\. Then write the imports file again\./, "Each one needs its match taken out, or the other owner's tag taken off.");
}

/** Whether the code was ever on a hosted backend: a cloud block or a remote backend now, a place that names one, or a backend edit made. */
/**
 * terraform's own line from a run of this recovery saying the old backend's
 * host did not answer its discovery request, or "" when no run says so.
 */
function hostSilent(s: Session, host: string): string {
  // The host's own name, without the organisation the code names beside it.
  const name = host.split(" ")[0]!;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(name)) return "";
  const runs = (s.F.runs && s.F.runs.runs) || {};
  for (const r of Object.values(runs) as RunRecord[]) {
    for (const l of (r && r.tail) || []) {
      const line = String(l).replace(/^[\s│|]+/, "").trim();
      if (/discovery/i.test(line) && line.includes(name)) return line;
    }
  }
  return "";
}

function hostedBackend(s: Session): boolean {
  if (s.F.files && s.F.files.cloud) return true;
  if (s.F.oldService && ((s.F.oldService.hits || []).length || (s.F.oldService.folders || []).some((f: Any) => f.workspace || (f.outputs || []).length))) return true;
  return ((s.F.guide && s.F.guide.codeEdits) || []).some((c: Any) => c.kind === "backend");
}

/**
 * What the code's hosted backend block names (oldBackendHost), kept once seen:
 * the backend edit takes the block out of the code. Shared with the guide
 * record, so the report names it.
 */
function oldHost(s: Session): string {
  // Read once, before behold edits a backend block: a block behold wrote is the new state's, never the old one.
  const dirs: string[] = [...new Set<string>(((s.F.files && s.F.files.roots) || []).map((r: Any) => String(r.dir)))];
  if (s.kept.oldHost === undefined && dirs.length && !((s.F.guide && s.F.guide.codeEdits) || []).some((c: Any) => c.kind === "backend")) {
    s.kept.oldHost = "";
    for (const d of dirs) {
      const h = oldBackendHost(join(s.project, d));
          if (h) {
        s.kept.oldHost = h;
        break;
      }
    }
    if (!s.o.status) {
      s.save();
      if (s.kept.oldHost) void s.post("/api/cold-start/guide", { oldService: { checks: [], host: s.kept.oldHost } }).catch(() => undefined);
    }
  }
  return s.kept.oldHost ?? "";
}

/**
 * Move to a new backend: one question before the first write of tags, with
 * nothing preselected. A tagged folder that the old backend can still run
 * loses its tags at that backend's next run. "no" goes on; "yes or not sure"
 * shows the steps and asks again.
 */
function oldBackendHold(s: Session): Hold | undefined {
  if (s.kept.oldBackendOff || !hostedBackend(s)) return undefined;
  const host = oldHost(s) || "the old backend";
  const steps: string[] = G.oldBackendSteps(host);
  // Evidence from this recovery's own runs: terraform asked the host for its discovery document and got no answer.
  const silent = oldHost(s) ? hostSilent(s, host) : "";
  const leads = [`No: behold writes the tags, and the report lists the steps that switch ${host} off for good.`, `Yes or not sure: behold stops before any write, with the steps that switch ${host} off first.`];
  const body = silent ? [`${host} did not answer terraform's discovery request in this recovery's runs. terraform's words:`, `  "${silent}"`, ...leads] : leads;
  return {
    code: "old-backend",
    text: `Can ${host} still run terraform on these folders? Answer off once it cannot.`,
    detail: [...(silent ? body.slice(0, 2) : []), ...steps],
    screen: { ask: `Can ${host} still run terraform on these folders?`, body, ...(silent ? {} : { noDefault: true }) },
    choices: [
      { value: "off", text: `No${silent ? " (recommended)" : ""}`, label: `no${silent ? " (recommended)" : ""}` },
      { value: "on", text: "Yes, or not sure", label: "yes or not sure" },
    ],
    ...(silent ? { recommend: "off" } : {}),
    flag: answerFlag("old-backend", "off"),
    apply: async (choice: string) => {
      if (choice === "off") {
        s.kept.oldBackendOff = true;
        s.save();
        return undefined;
      }
      if (choice === "on") return [`Switch ${host} off first:`, ...steps.map((x) => `  - ${x}`)].join("\n");
      return `${choice} is not a choice here: off.`;
    },
  };
}

/** The server keeps what was accepted for the report, as the panel does: the ticked changes and the secrets chosen to be overwritten. */
async function keepAccepted(s: Session, r: Any, p: Any): Promise<void> {
  const keys = new Set<string>(s.state.ticks[r.key] && s.state.ticks[r.key].at === r.planAt ? s.state.ticks[r.key].keys : []);
  const over = new Set<string>(s.state.overwrites && s.state.overwrites[r.key] && s.state.overwrites[r.key].at === r.planAt ? s.state.overwrites[r.key].keys : []);
  const changes = [
    ...(keys.has("unread") ? (p.unread || []).map((x: Any) => ({ address: x.address, attributes: x.attrs, kind: "unread", ...(x.values ? { values: x.values } : {}) })) : []),
    ...(p.quiet || []).map((x: Any) => ({ address: x.address, attributes: x.attrs, kind: "quiet", quietKind: G.quietKindOf(x), why: x.effect })),
    ...(p.computed || []).map((x: Any) => ({ address: x.address, attributes: x.attrs, kind: "computed", why: x.effect })),
    ...(p.real || []).filter((x: Any) => keys.has(x.address)).map((x: Any) => ({ address: x.address, attributes: x.attrs, kind: "real", ...(x.values ? { values: x.values } : {}) })),
    // An overwrite holds across a re-plan, as the plan view reads it (overwritesChosen): a keep of another update planned again in between.
    ...(p.overwrites || []).filter((x: Any) => x.chosen || over.has(x.address)).map((x: Any) => ({ address: x.address, attributes: x.attrs, kind: "overwrite", ...(x.unknown ? { unknown: true } : {}), ...(x.unknown && x.decided ? { decided: x.decided } : {}) })),
  ];
  await s.post("/api/cold-start/guide", { unit: r.key, accepted: { at: r.planAt, changes } });
}

/**
 * The plan's own choices, as holds: each live secret the apply overwrites
 * (`overwrite.<unit>.<address>`), then each change to tick
 * (`changes.<unit>.<address>`, `changes.<unit>.unread`). `r` names the unit
 * (key, dir) and when its plan was made (planAt); `p` is its planView. Both
 * endings use it: terraform's plan in the first, the tool's plan of a tagged
 * folder in the second.
 */
/** A writing update's screen, before its two courses: the plan names the change and the pick is the person's. */
const WRITING_PICK = "The plan names the settings this apply writes. Whether the code's value or the live one is the wanted one is yours to say.";
/** What accept does beyond sending the value: the provider's update runs, and a resource built or deployed from the setting is built or deployed again. */
const WRITING_ACCEPT = "The provider runs its update, so a resource built or deployed from this setting is built or deployed again.";

/** A writing update of tags, labels or annotations only, before its two courses. */
const WRITING_TAGS = "The plan names only tags, labels or annotations. The apply changes them and nothing the resource runs.";
/** What accept does for such an update. */
const WRITING_TAGS_ACCEPT = "The provider writes the new metadata. Nothing built or deployed from the resource runs again.";

/** The variables a secret update's code refers to that the recovery went on without (Kept.without). */
function withoutRefs(s: Session, o: Any): string[] {
  const without = new Set(Object.keys(s.kept.without ?? {}));
  const refs: string[] = (o.attrs as string[]).flatMap((a) => ((o.refs && o.refs[a]) || []) as string[]);
  return [...new Set(refs.map((x) => /^var\.([A-Za-z_][A-Za-z0-9_-]*)/.exec(x)?.[1] ?? "").filter((n) => n && without.has(n)))].sort();
}

/**
 * The one marked course of a writing update: accept for an update of tags,
 * labels or annotations only. Keep for any other: the ignore writes nothing
 * live, and the person accepts a write by its number.
 */
export function writingMark(tagsOnly: boolean): "accept" | "keep" {
  return tagsOnly ? "accept" : "keep";
}

/** A setting whose change is the code uploaded again: a content hash or a local file path (the report's own test). */
const UPLOAD_SETTING = /(_hash|^filename|^source_code_\w+)$/;

/** A plan's change to one resource in one sentence: the code uploaded again, or each setting from its old value to its new one where the plan has them. */
export function changeAsk(address: string, c: Any): string {
  const attrs: string[] = (c && c.attrs) || [];
  if (attrs.some((a) => UPLOAD_SETTING.test(a))) return `terraform apply uploads the code of ${address} again from this repository.`;
  const shown = (v: unknown) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "");
  const words = attrs.map((a) => {
    const v = c && c.values && c.values[a];
    if (!v) return a;
    if (v.before === "(secret)" || v.after === "(secret)") return `${a} (sensitive)`;
    const b = shown(v.before);
    const n = shown(v.after);
    return b && n && b.length <= 60 && n.length <= 60 ? `${a} from ${b} to ${n}` : a;
  });
  if (!words.length) return `terraform's plan updates ${address} and names no attribute of it.`;
  return `terraform apply changes ${address}: ${words.join(", ")}.`;
}

async function planChoiceHolds(s: Session, r: Any, p: Any): Promise<Hold[]> {
  if (p.status === "secret") {
    // A live secret the apply overwrites: its own hold. An answer to changes.* never reaches it.
    const holds: Hold[] = [];
    for (const o of (p.overwrites || []).filter((x: Any) => !x.chosen)) {
      const e = await s.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(o.address)}&attrs=${encodeURIComponent(o.attrs.join(","))}`).catch(() => null);
      const outs: string[] = o.from;
      // An ignore behold already wrote for keep that left the update in place is dead: keep is not offered again.
      // An update that writes other attributes too keeps writing after the ignore: keep would leave it, so it is not offered.
      const dead = deadKeep(s, r, o.address, o.attrs);
      // Keep is offered only where ignoring the secret attributes removes the whole update.
      const keepWorks = o.keepRemoves !== false && dead === undefined;
      if (dead !== undefined) o.detail = [...o.detail, dead];
      // The plan shows no new value for the secret: the course runs the provider's update, said as the plan says it.
      const course = o.unknown ? G.OVERWRITE_COURSES.update : G.OVERWRITE_COURSES.overwrite;
      // A secret the recovery went on without: its code value is empty, so keeping the live value is the marked course.
      const without = withoutRefs(s, o);
      // A secret part the import's read had no value for: the ignore keeps a value the state cannot hold.
      const unheld = (o.attrs as string[]).some((a) => ((o.unheld as string[] | undefined) ?? []).includes(a));
      holds.push({
        code: `overwrite.${r.key}.${o.address}`,
        unit: r.key,
        text: o.text,
        detail: [...o.detail, ...(without.length ? [`Runs pass ${andWords(without.map((n) => `var.${n}`))} empty: the recovery went on without ${without.length === 1 ? "its value" : "their values"}. Keep the live value, or set TF_VAR_${without[0]} in this shell first to write a value.`] : []), ...(keepWorks ? [`keep: ${G.OVERWRITE_COURSES.keep.cost}`, ...(e && e.edit ? ["The edit for keep:", ...e.edit.diff] : [])] : []), ...(outs.length ? [`out: ${G.OVERWRITE_COURSES.out.cost}`] : []), `overwrite: ${course.cost}`],
        choices: [...(keepWorks ? [{ value: "keep", text: G.OVERWRITE_COURSES.keep.label }] : []), ...(outs.length ? [{ value: "out", text: `${G.OVERWRITE_COURSES.out.label}: ${outs.join(", ")}` }] : []), { value: "overwrite", text: course.label }],
        ...(keepWorks && without.length ? { recommend: "keep" } : {}),
        flag: answerFlag(`overwrite.${r.key}.${o.address}`, `${keepWorks ? "keep|" : ""}${outs.length ? "out|" : ""}overwrite`),
        apply: async (choice: string) => {
          if (choice === "overwrite") {
            const was = s.state.overwrites && s.state.overwrites[r.key] && s.state.overwrites[r.key].at === r.planAt ? s.state.overwrites[r.key].keys : [];
            s.state.overwrites = { ...(s.state.overwrites || {}), [r.key]: { at: r.planAt, keys: [...new Set([...was, o.address])] } };
            s.save();
            await keepAccepted(s, r, p);
            await s.refresh();
            return undefined;
          }
          if (choice === "keep") {
            if (!keepWorks) return "keep does not remove this update: overwrite or leave it out.";
            return writeKeep(s, r, o.address, o.attrs, e, unheld);
          }
          if (choice === "out" && outs.length) {
            for (const g of outs) {
              const res = await s.post("/api/cold-start/guide", { unit: r.key, outOfState: { address: g, out: true } });
              if (res.status !== 200) return res.body.error || "behold did not keep the choice.";
              s.state.generated[r.key] = { ...(s.state.generated[r.key] || {}), [g]: "out" };
            }
            if (e && e.edit) {
              const w = await s.lifecycleEdit(r.dir, o.address, o.attrs, e.edit);
              if ("error" in w) return w.error;
              s.io.stderr(`Edited ${w.file}: ${o.address} ignores ${o.attrs.join(", ")} and keeps its live value.\n`);
            }
            s.save();
            await s.refresh(true);
            return undefined;
          }
          return `${choice} is not a choice here: keep${outs.length ? ", out" : ""} or overwrite.`;
        },
      });
    }
    return holds;
  }
  if (p.status === "read-changes") {
    const holds: Hold[] = [];
    // keep: the ignore edit for an update that writes, shown in the hold and written on keep.
    const tick = (key: string, text: string, detail: string[], codePart: string, screen?: Hold["screen"], keep?: { attrs: string[]; e: Any }, mark?: "accept" | "keep"): Hold => ({
      code: `${codePart}`,
      unit: r.key,
      text,
      detail,
      ...(screen ? { screen } : {}),
      choices: [{ value: "accept", text: G.UPDATE_COURSES.accept.label, label: `accept${mark !== "keep" && (mark || !keep) ? " (recommended)" : ""}` }, ...(keep ? [{ value: "keep", text: G.UPDATE_COURSES.keep.label, label: `keep the live value${mark === "keep" ? " (recommended)" : ""}` }] : [])],
      // Exactly one course is marked: keep where the change's own rule says so (writingMark), else accept.
      recommend: keep && mark === "keep" ? "keep" : "accept",
      flag: answerFlag(codePart, keep ? "accept|keep" : "accept"),
      apply: async (choice) => {
        if (choice === "keep" && keep) return writeKeep(s, r, key, keep.attrs, keep.e);
        if (choice !== "accept") return `${choice} is not a choice here: accept${keep ? " or keep" : ""}.`;
        // A keep in this run plans the folder again: the accept waits for that plan.
        if (keptAgainst.get(s)?.get(r.key) === r.planAt) {
          s.answers.set(codePart, choice);
          return undefined;
        }
        const was = s.state.ticks[r.key] && s.state.ticks[r.key].at === r.planAt ? s.state.ticks[r.key].keys : [];
        const keys = new Set<string>([...was, key]);
        s.state.ticks[r.key] = { at: r.planAt, keys: [...keys] };
        s.save();
        await keepAccepted(s, r, p);
        await s.refresh();
        return undefined;
      },
    });
    for (const [key, on] of Object.entries(p.ticked)) {
      if (on) continue;
      if (key === "unread") {
        const n = p.unread.reduce((a: number, x: Any) => a + Math.max(1, (x.attrs || []).length), 0);
        const m = p.unread.length;
        holds.push(tick(key, "terraform sets what it could not read back. The apply sends the code's value. Apply these as the code says.", p.unread.map((x: Any) => `${x.address}: ${x.effect}.`), `changes.${r.key}.unread`, { ask: `${r.label ? `${r.label}: ` : ""}${n} setting${n === 1 ? "" : "s"} on ${m} resource${m === 1 ? "" : "s"} get the code's value on apply.`, body: p.unread.map((x: Any) => `  - ${x.address}: ${(x.attrs || []).join(", ")}`) }));
      }
      else if (key.startsWith("new:")) {
        const g = p.generated.find((x: Any) => `new:${x.address}` === key);
        holds.push(tick(key, g ? g.replaceTick : key, [], `new.${r.key}.${key.slice(4)}`));
      } else {
        const c = p.real.find((x: Any) => x.address === key);
        // Keep ignores the attributes the update writes, the same edit a secret's keep writes; offered once the edit is worked out.
        const attrs: string[] = (c && c.attrs) || [];
        const dead = attrs.length ? deadKeep(s, r, key, attrs) : undefined;
        const e = attrs.length && dead === undefined ? await s.get(`/api/cold-start/lifecycle-edit?root=${encodeURIComponent(r.dir)}&address=${encodeURIComponent(key)}&attrs=${encodeURIComponent(attrs.join(","))}`).catch(() => null) : null;
        const keep = e && e.edit ? { attrs, e } : undefined;
        // The engine's writing update names only tags, labels or annotations: accept changes metadata, and nothing is built or deployed again.
        const tags = !!keep && G.tagOnlyUpdate(attrs);
        const mark = writingMark(tags);
        const detail = [...(dead !== undefined ? [dead] : []), ...(keep ? [tags ? WRITING_TAGS : WRITING_PICK, `accept: ${G.UPDATE_COURSES.accept.cost} ${tags ? WRITING_TAGS_ACCEPT : WRITING_ACCEPT}`, `keep: ${G.UPDATE_COURSES.keep.cost}`, "The edit for keep:", ...e.edit.diff] : [])];
        // Only what the plan shows: an attribute it names, never a difference it does not show.
        // An update the code asks for in part or not at all says so; the provider plans the rest.
        const unasked: string[] = (c && c.unasked) || [];
        const asked = attrs.filter((a) => !unasked.includes(a));
        const says = !unasked.length
          ? `The plan updates this resource. The apply sends the code's value: ${c ? c.text : key}.`
          : asked.length
            ? `The plan updates ${key}. Your code sets ${asked.join(", ")}; the provider plans ${unasked.join(", ")}.`
            : `The plan updates ${key} (${unasked.join(", ")}). ${G.UNASKED_WORDS[0].toUpperCase()}${G.UNASKED_WORDS.slice(1)}.`;
        holds.push(tick(key, says, detail, `changes.${r.key}.${key}`, { ask: `${r.label ? `${r.label}: ` : ""}${changeAsk(key, c)}`, ...(detail.length ? { body: detail } : {}) }, keep, mark));
      }
    }
    return holds;
  }
  return [];
}

/** A folder with its state back whose generated imports all have code, changed since its last plan: it plans again. */
function generatedReplan(s: Session, r: Any): boolean {
  const dir = join(s.project, r.dir);
  if (r.deployment || !existsSync(join(dir, GENERATED_IMPORTS_FILE)) || openBatch(dir).length) return false;
  return folderTime(dir) > at(s.rec("tfplan", r.unit)?.endedAt);
}

/**
 * Resources with no code, for a folder whose state is back: the picks
 * (`--answer generate.<folder>=<id,...>`), the import blocks shown as a diff,
 * terraform's generator, then its code shown as a diff to keep. The plan and
 * the person's apply follow in decideState.
 */
async function decideGenerate(s: Session): Promise<Action | undefined> {
  if (s.state.choice !== "state") return undefined;
  const sf = G.stateFacts(s.state, s.F);
  for (const r of G.inOrder(sf.rows, sf.order)) {
    if (!r.done || r.deployment) continue;
    const u = r.unit;
    const dir = r.dir;
    const picks: string[] | undefined = s.state.genPicks && s.state.genPicks[dir];
    const code = `generate.${dir}`;
    if (s.answers.has(code)) {
      return {
        kind: "hold",
        holds: [
          {
            code,
            unit: r.key,
            text: `Pick the live resources ${r.label} writes code for.`,
            choices: [],
            free: true,
            flag: answerFlag(code, "<id,id,...>"),
            apply: async (choice: string) => {
              s.state.genPicks = {
                ...(s.state.genPicks || {}),
                [dir]: choice
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              };
              s.save();
              return undefined;
            },
          },
        ],
      };
    }
    if (picks) {
      // Showing the edit writes nothing, so --status shows it too.
      const res = await s.request("/api/cold-start/generate-imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ root: dir, ids: picks }) });
      const shown = { status: res.status, body: (await res.json().catch(() => ({}))) as Any };
      if (shown.status !== 200) {
        if (!s.o.status) delete s.state.genPicks[dir];
        s.save();
        return { kind: "fix", unit: u, text: [shown.body.error || "The import blocks could not be worked out."] };
      }
      const e = shown.body.edit;
      if (e && e.diff.length) {
        return {
          kind: "hold",
          holds: [
            {
              code: `generate-imports.${dir}`,
              unit: r.key,
              text: `behold writes these import blocks in ${e.file}. terraform's generator writes code for each.`,
              detail: e.diff,
              choices: [{ value: "write", text: "Write the import blocks" }],
              flag: answerFlag(`generate-imports.${dir}`, "write"), recommend: "write",
              apply: async (choice: string) => {
                if (choice !== "write") return `${choice} is not a choice here: write.`;
                const w = await s.post("/api/cold-start/generate-imports", { root: dir, ids: picks, sha: e.sha });
                if (w.status !== 200) return w.body.error || "The edit was refused.";
                delete s.state.genPicks[dir];
                s.save();
                s.io.stderr(`Wrote ${w.body.file}.\n`);
                await s.refresh(true);
                return undefined;
              },
            },
          ],
        };
      }
      if (!s.o.status) {
        delete s.state.genPicks[dir];
        s.save();
      }
    }
    const batch = openBatch(join(s.project, dir));
    if (!batch.length) continue;
    const rec = s.rec("generate", u);
    const gv = G.generationView(batch, rec, null);
    if (gv.status === "run" || gv.status === "running") return runOrFail(s, "generate", u);
    const c = await s.get(`/api/cold-start/generated-code?root=${encodeURIComponent(dir)}`);
    const fix = gv.status === "errors" && !!c && !!c.edit && !!c.failed;
    const dropHold = (): Hold => ({
      code: `generate-drop.${dir}`,
      unit: r.key,
      text: gv.line,
      detail: fix ? [] : gv.errors,
      choices: gv.drop.map((b: Any) => ({ value: b.id, text: b.address })),
      free: true,
      flag: answerFlag(`generate-drop.${dir}`, "<id,id,...>"),
      apply: async (choice: string) => {
        const drop = choice
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        s.state.genPicks = { ...(s.state.genPicks || {}), [dir]: batch.map((b) => b.id).filter((id) => !drop.includes(id) && !batch.some((b) => b.address === id && drop.includes(b.address))) };
        s.save();
        return undefined;
      },
    });
    if (gv.status === "errors" && !fix) return { kind: "hold", holds: [dropHold()] };
    if (!c || !c.edit) return { kind: "fix", unit: u, text: [(c && c.none) || "The generated code could not be read."] };
    return {
      kind: "hold",
      holds: [
        {
          code: `generated-code.${dir}`,
          unit: r.key,
          text: `${fix ? G.GENERATED_FIX : G.GENERATED_SAY} It goes in ${c.edit.file}.`,
          detail: fix ? [...c.errors, "", ...c.edit.diff] : c.edit.diff,
          choices: [
            { value: "keep", text: "Keep this code" },
            { value: "drop", text: "Drop the import blocks without code" },
          ],
          flag: answerFlag(`generated-code.${dir}`, "keep|drop"),
          apply: async (choice: string) => {
            if (choice === "drop") {
              s.state.genPicks = { ...(s.state.genPicks || {}), [dir]: [] };
              s.save();
              return undefined;
            }
            if (choice !== "keep") return `${choice} is not a choice here: keep or drop.`;
            const w = await s.post("/api/cold-start/generated-code", { root: dir, sha: c.edit.sha });
            if (w.status !== 200) return w.body.error || "The code was refused.";
            s.io.stderr(`Wrote ${w.body.file}. It plans ${dir} again.\n`);
            await s.refresh(true);
            return undefined;
          },
        },
        ...(fix ? [dropHold()] : []),
      ],
    };
  }
  return undefined;
}

/** For the closing lines: per folder with its state back, the live resources with no code that look like its own. */
async function generateOffers(s: Session): Promise<{ offers: string[]; rest: string[] }> {
  if (s.state.choice !== "state") return { offers: [], rest: [] };
  const out: string[] = [];
  let total: number | undefined;
  let byScope: { where: string; count: number }[] | undefined;
  let offered = 0;
  for (const r of G.stateFacts(s.state, s.F).rows) {
    if (!r.done || r.deployment) continue;
    const l = await s.get(`/api/cold-start/unclaimed?root=${encodeURIComponent(r.dir)}`);
    if (!l) continue;
    if (typeof l.total === "number") total = l.total;
    if (Array.isArray(l.byScope)) byScope = l.byScope;
    if (!l.shown || !l.shown.length) continue;
    offered += l.related;
    const n = l.related;
    out.push(
      `${r.dir}: ${n} live resource${n === 1 ? "" : "s"} with no code ${n === 1 ? "looks" : "look"} like this folder's: ${l.shown
        .slice(0, 5)
        .map((o: Any) => `${o.id} (${o.why})`)
        .join(", ")}${l.shown.length > 5 ? ", ..." : ""}. To write code for ${n === 1 ? "it" : "them"} with terraform's generator: --answer generate.${r.dir}=<id,...>`,
    );
  }
  // One number per scope, the one the report says.
  if (byScope) return { offers: out, rest: byScope.filter((x) => x.count > 0).map((x) => (Page as Any).noCodeLine(x)) };
  const rest = (total ?? 0) - offered;
  const several = String(s.state.inputs.regions ?? "").split(",").filter(Boolean).length > 1;
  return { offers: out, rest: rest > 0 ? [`${rest} resource${rest === 1 ? "" : "s"} in the ${several ? "listed regions" : "region"} ${rest === 1 ? "has" : "have"} no code in this repository.`.replace(/\b(listed regions|region)\b/, (m) => (m === "region" ? `${G.nouns().place}` : `listed ${G.nouns().place}s`))] : [] };
}

function stateInputs(s: Session, unit: Unit): Any {
  const i = G.runInputs(s.state, s.F.files, s.F.graph, unit);
  return { stateWhere: i.stateWhere, stateBucket: i.stateBucket, statePrefix: i.statePrefix, stateRegion: i.stateRegion, stateLayout: i.stateLayout, deployment: i.deployment };
}

/** The lines that make a records bucket the engine takes, and what their days mean. */
function bucketText(f: Any): string[] {
  return [...f.bucketLines.map((l: string) => `  ${l}`), f.bucketWindow];
}

/** Move to a new backend: the name a folder's resources are tagged with, typed. */
function estateNameHold(s: Session, r: Any, text: string): Hold {
  const code = `estate.${r.dir}`;
  // The repository's name and the folder's, made into names the tags take: candidates, none preselected.
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 128);
  const repo = slug(basename(s.project));
  const folder = r.dir && r.dir !== "." ? slug(basename(r.dir)) : "";
  const both = repo && folder ? slug(`${repo}-${folder}`) : "";
  const cands = [...new Map([[both, "the repository and folder names"], [folder, "the folder name"], [repo, "the repository name"]].filter(([v]) => v && v !== r.name) as [string, string][]).entries()];
  return {
    code,
    unit: r.key,
    text,
    detail: ["A name starts with a lowercase letter. It holds lowercase letters with digits and hyphens. Each folder has its own."],
    choices: cands.map(([value, source]) => ({ value, text: `${value} (${source})`, label: value, source })),
    ...(cands.length ? { screen: { ask: text, typeLabel: "type another value", noDefault: true }, found: cands.map(([value, source]) => ({ value, source, route: "name" as const })) } : {}),
    free: true,
    flag: answerFlag(code, "<name>"),
    apply: async (choice: string) => {
      if (!/^[a-z][a-z0-9-]{0,127}$/.test(choice)) return `${choice} is not a name the tags take: a lowercase letter first, then lowercase letters, digits and hyphens.`;
      s.state.estates = { ...(s.state.estates || {}), [r.dir]: choice };
      s.save();
      return undefined;
    },
  };
}

/** A resource the guide set aside, put back on an answer: its marker line goes and its block is uncommented. Asked only when the person names it. */
async function putBack(s: Session): Promise<Action | undefined> {
  const holds: Hold[] = [];
  for (const [code] of s.answers) {
    const m = /^put-back\.(.+?)\.([a-z][a-z0-9_]*\.[^.]+)$/.exec(code);
    if (!m) continue;
    const u = s.units().find((x: Any) => x.key === m[1] || (m[1] === "root" && x.key === "."));
    if (!u) continue;
    const address = m[2]!;
    const q = `root=${encodeURIComponent(u.dir)}&address=${encodeURIComponent(address)}&back=1`;
    const shown = await s.get(`/api/cold-start/set-aside?${q}`).catch(() => null);
    if (!shown || !shown.edit) return { kind: "fix", text: [(shown && (shown.none || shown.error)) || `${address} is not set aside in ${u.label}.`] };
    holds.push({
      code,
      unit: u.key,
      text: `This edit puts ${address} back in ${shown.edit.file}.`,
      detail: shown.edit.diff,
      screen: { ask: `Put ${address} back in ${shown.edit.file}?`, body: shown.edit.diff },
      choices: [{ value: "write", text: "Put it back" }],
      flag: answerFlag(code, "write"),
      apply: async (choice: string) => {
        if (choice !== "write") return `${choice} is not a choice here: write.`;
        const now = await s.get(`/api/cold-start/set-aside?${q}`).catch(() => null);
        if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
        const stale = s.editGuard(shown.edit, now.edit);
        if (stale) return stale;
        const w = await s.post("/api/cold-start/set-aside", { root: u.dir, address, sha: now.edit.sha, back: true });
        if (w.status !== 200) return w.body.error || "The edit was refused.";
        s.noteEdit(w.body.file || now.edit.file);
        s.io.stderr(`Edited ${w.body.file}: ${address} is back. ${u.label} is matched again.\n`);
        // A block back in the code goes through Match again, then its imports and a new plan.
        for (const k of ["imports", "pairimports", "tfplan", "tfshow"]) s.tried.delete(`${k}@${u.key}`);
        s.dirty.set(u.key, u);
        await s.refresh(true);
        return undefined;
      },
    });
  }
  return holds.length ? { kind: "hold", holds } : undefined;
}

/** Move to a new backend: the tool, the records bucket, per unit its file, preparation and dry run, and the person's line that writes tags. */
async function decideStateless(s: Session): Promise<Action | undefined> {
  const f = G.statelessFacts(s.state, s.F);
  if (!f.engineFound) return runOrFail(s, "install", null);
  // --records names the store for every folder (src/cold-start-records.ts); folders joined by a read keep one store.
  const split = storesHold(s);
  if (split) return { kind: "hold", holds: [split] };
  if ((!f.bucket || !f.bucketRegion) && checksBucket(s)) return { kind: "usage", text: ["Name the records bucket: --bucket <name> --bucket-region <region>. These lines make one the tool takes:", ...bucketText(f)], need: { what: "bucket" } };
  if (!f.bucketDone && checksBucket(s)) {
    const b = s.rec("bucket", null);
    // A check the bucket failed is made again once per pass: the person may have set what it named.
    if (b && b.state === "succeeded" && f.bucketProblems.length && s.tried.has("bucket")) {
      // The engine read the bucket: the screen names each setting it lacks and the line that sets it, to run in another terminal.
      const lines: string[] = G.bucketFixLines(b, f.bucket, f.bucketRegion);
      const one = lines.length === 1;
      return {
        kind: "fix",
        text: [`Set up the records bucket ${f.bucket} for the tool.`, ...f.bucketProblems, `${one ? "This line sets it" : "These lines set them"}. Run ${one ? "it" : "them"} in another terminal, then run behold cold-start again.`, ...(lines.some((l) => l.includes("put-bucket-lifecycle-configuration")) ? [f.bucketWindow] : [])],
        lines,
      };
    }
    return runOrFail(s, "bucket", null);
  }
  for (const r of G.inOrder(f.rows, f.order)) {
    // A deployment set aside waits: the folder's other deployments go on.
    if (s.aside.has(r.key)) continue;
    if (r.done) {
      const tagged = await decideTagged(s, f, r);
      if (tagged) return tagged;
      continue;
    }
    const u = r.unit;
    if (r.nameProblem) return { kind: "hold", holds: [estateNameHold(s, r, r.nameProblem)] };
    // Left out at Match: taken out of the folder's plan before its dry run, so the plan makes none of them.
    const leftOut = await leftOutBatchHold(s, r);
    if (leftOut) return { kind: "hold", holds: [leftOut] };
    if (!r.written && r.ownsFile) {
      const gate = gateHold(s, s.F.gitGate);
      if (gate) return gate;
      return estateFileHold(s, r);
    }
    const reads = await decideOutputs(s, f, r);
    if (reads) return reads;
    // A failed prepare can leave .terraform behind: the next run prepares it again.
    const init = s.rec("init", u);
    if (!r.initialized || (init && init.state !== "succeeded" && init.state !== "running")) return runOrFail(s, "init", u);
    const dry = s.rec("dryrun", u);
    // Code changed since the dry run (each leave-out edit of the folder, say): it runs again, however often it ran in this pass.
    // Pairs taken out (or put back) since the dry run: it runs again on the pairs as they are.
    const pairsNewer = !!dry && at(s.pairsMovedAt.get(r.key)) > at(dry.startedAt);
    if (dry && dry.state === "succeeded" && (codeStale(s, r, dry) || pairsNewer)) s.tried.delete(`dryrun@${r.key}`);
    if (!dry || dry.state !== "succeeded" || codeStale(s, r, dry) || (pairsNewer && !s.tried.has(`dryrun@${r.key}`))) {
      const a = runOrFail(s, "dryrun", u);
      if (a.kind !== "failed" || !r.dry) return a;
    }
    const byRef = literalSecretHold(s, r, u);
    if (byRef) return { kind: "hold", holds: [byRef] };
    if (!r.ready) {
      // A resource of a type the tool cannot mark stops the folder before its tag write: the engine's reason, the two courses, and leaving it out for now.
      const unadmitted: Any[] = (r.dry && r.dry.unadmitted) || [];
      if (unadmitted.length) {
        const holds: Hold[] = [];
        const report = (G.pairFacts(s.state, s.F).rows as Any[]).find((x) => x.key === r.key)?.section?.report || {};
        const stop = [`${r.label}: ${r.dry.line}`, ...r.dry.todo];
        for (const x of unadmitted) {
          // Leaving it out for now is marked: readers that read an argument it sets keep that value in place of the reference; the rest leave with it.
          const h = await addHold(s, r, x.address, report, stop, (r.dry && r.dry.creates) || [], {
            code: `unmarked.${r.key}.${x.address}`,
            ask: `${x.address} is of a type the tool cannot mark. Leave it out for now?`,
            lead: [...(x.reason ? ["The engine says:", `  ${G.engineQuote(x.reason)}`] : ["The engine says its type is outside the marker subset."]), ...UNMARKED_COURSES],
            noMatch: true,
            unmarked: true,
          });
          holds.push(h);
        }
        return { kind: "hold", holds: planBuilt(holds) };
      }
      // What the dry run would create, the pairs it refuses and what it would replace: each a question with its courses, the edit shown first.
      const dryHolds = await dryRunHolds(s, r);
      // A value that lived only in the lost state: its old value, typed with echo off, becomes its match; or it leaves the code with the readers that need its computed value.
      const lost: Any[] = (r.dry && r.dry.generated) || [];
      // A refused pair whose block is out of the code is out of the pairs file already: it is no question, and asks nothing beside the lost values.
      const staleN = undeclaredAddresses(join(s.project, r.dir), (((r.unit && r.unit.data && r.unit.data.dryRun && r.unit.data.dryRun.entries) || []) as Any[]).filter((e) => e && e.status === "REFUSED" && typeof e.address === "string").map((e) => String(e.address))).length;
      if (dryHolds || (lost.length && r.dry && r.dry.todo.length === lost.length + staleN && !r.dry.waits.length)) {
        return {
          kind: "hold",
          holds: planBuilt([...(dryHolds ?? []), ...await Promise.all(lost.map(async (g: Any) => {
            // Its provider imports no such value: no old value can be kept, so a new value or leaving it and its readers out are the courses.
            if (g.noImport) return newOrLeaveHold(s, r, g);
            const code = `lost.${r.key}.${g.address}`;
            // The engine read the value back from the matched resource that holds it: that is its match, as for a generated secret in the first ending.
            const back: Any = ((r.dry && r.dry.recovered) || []).find((v: Any) => v.address === g.address);
            const where = back ? `${back.foundIn}${back.attribute ? ` (${back.attribute})` : ""}` : "";
            // A secret's value never passes through behold to a file: the pairs line names it by reference (value_from), which the engine must read.
            const secret = !!(back ? back.secret : G.SECRET_TYPES.has(String(g.type || g.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0])));
            const byRef = s.engineValueFrom();
            const canRead = !!back && (!secret || byRef);
            // Typing the old value: only where the import id is the value itself, and only by reference, so the value stays in memory.
            const canType = byRef && g.importId === "the value itself";
            // Leaving it out: its block and every reader that needs its computed value, readers that read an argument keeping that expression.
            const plan = await leavePlan(s, r, g.address);
            const writable = !plan.error && plan.order.length > 0;
            const readers = plan.order.filter((x) => x !== g.address);
            const paired = pairsAddressesOf(join(s.project, r.dir, (r.unit && r.unit.data && r.unit.data.pairs) || "pairs.jsonl"));
            const leaveWords = `Leave it${readers.length ? " and its readers" : ""} out for now: behold comments out ${listWords(plan.order)}, then runs the dry run again`;
            const mark = !canRead && writable;
            const why = canType ? [] : [byRef ? `Typing its old value is no course here: the engine does not import ${g.address} by its value.` : `Typing its old value is no course here: this engine reads a secret id only from the pairs file, and behold keeps secret values out of files.`];
            const body = [readers.length ? readerWords(readers, paired) : `Nothing that stays reads its computed value.`, ...(plan.error ? [plan.error] : []), ...why, ...leaveDiffs(plan)];
            const typeWords = canType ? ` Or type the old value: behold keeps it in memory and hands it to the engine's runs of ${r.label}.` : "";
            const ask = canRead ? `${g.address} held a value that only the lost state had. Its live value is in ${where}.` : `${g.address} held a value that only the lost state had. ${canType ? "Type its old value, or leave it out." : "Leave it out for now."}`;
            const name = pairValueName(g.address);
            return {
              code,
              unit: r.key,
              text: canRead ? `${ask} The engine reads it back from there on each run and matches it with that value as its id. Approving keeps the value in the records bucket.${typeWords}` : `${g.text}${typeWords}${writable ? ` ${leaveWords}.` : ""}`,
              detail: body,
              screen: { ask, ...(canType ? { typeLabel: "type the old value (echo off)" } : {}), body },
              choices: [
                ...(canRead ? [{ value: "read", text: `Read it back from ${where} (recommended)`, label: `read it back from ${where} (recommended)` }] : []),
                ...(writable ? [{ value: "leave", text: `${leaveWords}${mark ? " (recommended)" : ""}`, label: `leave it${readers.length ? " and its readers" : ""} out${mark ? " (recommended)" : ""}` }] : []),
              ],
              ...(canRead ? { recommend: "read" } : mark ? { recommend: "leave" } : {}),
              ...(canType ? { free: true, secret: true } : {}),
              flag: answerFlag(code, [...(canRead ? ["read"] : []), ...(writable ? ["leave"] : []), ...(canType ? ["<old value>"] : [])].join("|")),
              apply: async (answer: string) => {
                if (answer === "leave" && writable) {
                  const now = await leavePlan(s, r, g.address);
                  if (now.error || !now.order.length) return now.error || `${g.address}: the edit changed since it was shown. Look at it again.`;
                  const err = await writeLeave(s, r, now.order, "");
                  if (err) return err;
                  s.kept.matchOut[r.key] = [...new Set([...(s.kept.matchOut[r.key] || []), ...paired.filter((x) => now.order.includes(x) || now.order.includes(x.replace(/\[[^\]]*\]$/, "")))])];
                  s.save();
                  s.tried.delete(`dryrun@${r.key}`);
                  await s.refresh(true);
                  return undefined;
                }
                let line: string | undefined;
                if (answer === "read" && canRead) {
                  // A secret is named by its holder: the engine reads it on every run, and no value passes through behold.
                  line = secret ? JSON.stringify({ address: g.address, value_from: "holder", from: "hand" }) : G.handPairLine(g.address, back.importId);
                } else if (canType && answer && answer !== "read" && answer !== "leave") {
                  s.pairValues.set(r.key, { ...(s.pairValues.get(r.key) ?? {}), [name]: answer });
                  line = JSON.stringify({ address: g.address, value_from: `env:${name}`, from: "hand" });
                } else return canType ? "Type the old value." : `${answer} is not a choice here.`;
                if (!line) return "Type the old value.";
                const res = await s.post("/api/cold-start/pair-line", { root: r.dir, line, ...(r.deployment ? { deployment: r.deployment } : {}) });
                if (res.status !== 200) return res.body.error || "The match was refused.";
                s.dirty.set(r.key, u);
                // The folder's dry run reads the new line: it runs again.
                s.tried.delete(`dryrun@${r.key}`);
                s.pairsMovedAt.set(r.key, new Date(s.now()).toISOString());
                return undefined;
              },
            } as Hold;
          }))]),
        };
      }
      // The promise of a question is said only beside the question: here the stop says what the dry run found, and offers the folder set aside.
      return { kind: "fix", unit: u, aside: true, text: [`${r.label}: ${r.dry ? r.dry.line : "not ready yet"}`, ...(r.dry ? [...r.dry.waits, ...r.dry.todo].map((l: string) => l.replace(/ ?behold cold-start asks for the old value[^.]*\.( Approving[^.]*\.)?( A strict[^.]*\.)?/, "")) : [])] };
    }
    // The wizard ran the tagging write and the engine wrote nothing: its reason is the stop, until the code or a value changes.
    // The folder's dry run runs once more first, so a reason the dry run also sees is shown as the dry run's.
    const refused = s.approveRefused.get(r.key);
    if (refused && refused.print !== approvePrint(s, u)) s.approveRefused.delete(r.key);
    else if (refused) {
      if (at(dry && dry.startedAt) < refused.at && !s.tried.has(`dryrun@${r.key}`)) return runOrFail(s, "dryrun", u);
      return stuckAction(s, u, "tags", refused);
    }
    // The line was shown before: the engine's release dry run (read-only) looks for the folder's markers, and the account is listed again for step 6.
    const shown = s.kept.shown[r.key];
    if (shown) {
      const rel = s.rec("releasedry", u);
      // Before the write it finds no markers and may stop with an error: then the line is shown again.
      if ((!rel || at(rel.startedAt) < at(shown) || (rel.state !== "succeeded" && rel.state !== "running")) && !s.tried.has(`releasedry@${r.key}`)) return runOrFail(s, "releasedry", u);
      const again = secondListing(s, at(shown), true);
      if (again) return again;
    }
    if (!s.o.status) {
      s.kept.shown[r.key] = new Date(s.now()).toISOString();
      s.save();
    }
    const tags = Number(r.dry.carriers && r.dry.carriers.tags) || 0;
    // The wizard runs every write it offers: a write of records alone is offered the same way, at the typed yes.
    const recs = Number(r.dry.carriers && r.dry.carriers.records) || 0;
    const effect = tags ? `This writes ownership tags on ${tags} resource${tags === 1 ? "" : "s"} in your ${G.nouns().scope}.` : `This writes the records of ${recs} resource${recs === 1 ? "" : "s"} to the records bucket.`;
    const offer: Offer | undefined = s.wizard ? { kind: "tags", line: r.approveLine, effect, unit: u } : undefined;
    // Before the first write of tags: whether the old backend can still run terraform here.
    const ob = oldBackendHold(s);
    if (ob) return { kind: "hold", holds: [ob] };
    return { kind: "apply", unit: u, command: r.approveLine, ...(offer ? { offer } : {}), ...(s.wizard ? { aside: true } : {}), text: [`${r.label}: ${r.dry.line}`, ...needsText(s, u), ...(s.wizard ? [] : signInText(s, r.dir)), f.statement, G.STOCK_TERRAFORM_WARNING, "It exits with status 2 when a resource was denied. Each is named. Fix it and run the line again. Then run behold cold-start again: the engine's release dry run looks for the tags."] };
  }
  return undefined;
}

/** A tagged unit's engine plan is older than a change to its folder's files, and was not made again in this pass. */
function planStale(s: Session, row: Any): boolean {
  const rec = s.rec("outputsplan", row.unit);
  return !!rec && codeStale(s, row, rec) && !s.tried.has(`outputsplan@${row.key}`);
}

/**
 * Move to a new backend, a tagged unit: the tool plans it once (read-only).
 * A plan that adds, destroys or replaces stops. Each in-place change is read
 * and accepted as in the first ending (planChoiceHolds). Then the person's
 * apply line, saying what it changes. After the line was shown the folder is
 * planned again, and read again when another folder reads its outputs.
 */
async function decideTagged(s: Session, f: Any, r: Any): Promise<Action | undefined> {
  const t = r.afterTag;
  if (!t) return undefined;
  const u = r.unit;
  const key = `apply.${r.key}`;
  const shown = s.kept.shown[key];
  const plan = s.rec("outputsplan", u);
  if (t.status === "read") return runOrFail(s, "outputs", u);
  if (t.status === "plan") return runOrFail(s, "outputsplan", u);
  if (planStale(s, r)) return runOrFail(s, "outputsplan", u);
  if (shown && plan && at(plan.startedAt) < at(shown) && !s.tried.has(`outputsplan@${r.key}`)) return runOrFail(s, "outputsplan", u);
  const read = s.rec("outputs", u);
  const readBy = f.rows.some((o: Any) => (o.outputReads || []).some((x: Any) => x.upstream === r.dir));
  if (shown && readBy && read && at(read.startedAt) < at(shown) && !s.tried.has(`outputs@${r.key}`)) return runOrFail(s, "outputs", u);
  if (t.status === "changes" && !s.tried.has(`outputsplan@${r.key}`)) return runOrFail(s, "outputsplan", u);
  if (t.status === "changes") return { kind: "fix", unit: u, text: [t.text] };
  // The engine classifies this very plan before any of its updates is asked or applied: one that changes no value is said, never asked.
  if ((t.status === "accept" || t.status === "apply") && (await classifyTagged(s, u))) {
    const again = G.statelessFacts(s.state, s.F);
    const row = again.rows.find((x: Any) => x.key === r.key);
    return row ? decideTagged(s, again, row) : undefined;
  }
  if (t.status === "accept") return { kind: "hold", holds: planBuilt(await planChoiceHolds(s, { key: r.key, dir: r.dir, planAt: t.planAt, label: r.label }, t.view)) };
  if (t.status !== "apply") return undefined;
  // A saved plan lives as long as the process that made it: the wizard plans again to have one to run.
  if (s.wizard && !(u.data as Any).planFile && !s.o.status && !s.tried.has(`outputsplan@${r.key}`)) return runOrFail(s, "outputsplan", u);
  // An apply of this folder that stopped is the stop, until the folder's inputs change: the same line is not offered again.
  const stopped = s.wizard ? stoppedApply(s, u) : undefined;
  if (stopped) return stopped;
  // The updates that change no value are kept for the report without a tick, beside this recovery's earlier ones.
  if (t.view && ((t.view.quiet || []).length || (t.view.computed || []).length) && !s.o.status) await keepAccepted(s, { key: r.key, planAt: t.planAt }, t.view);
  if (!s.o.status) {
    s.kept.shown[key] = new Date(s.now()).toISOString();
    s.save();
  }
  // In the wizard the saved plan runs at a typed yes, with the folder's answers and sign-in; the line stays for another terminal.
  const offer = s.wizard ? taggedOffer(s, u, t) : undefined;
  if (offer) return { kind: "apply", unit: u, command: offer.line, offer, aside: true, text: [t.text.replace(/ You run it yourself\.$/, "")] };
  // A line handed over in the wizard: the folder may wait, set aside, while the others go on.
  return { kind: "apply", unit: u, command: t.line, ...(s.wizard ? { aside: true } : {}), text: [t.text, ...needsText(s, u), ...(s.wizard ? [] : signInText(s, r.dir)), t.note] };
}

/**
 * The engine's classification of a tagged unit's newest plan
 * (`live-import -classify-plan`, the same the first ending asks of
 * terraform's plan), asked once per plan. True when it was asked now, so the
 * caller reads the folder again.
 */
async function classifyTagged(s: Session, u: Unit): Promise<boolean> {
  if (s.o.status) return false;
  const plan = (u.data as Any).outputsPlan;
  const when = plan && (plan.endedAt || plan.at);
  if (!when || !(u.data as Any).planFile) return false;
  if ((u.data as Any).outputsPlanClass && (u.data as Any).outputsPlanClass.at === when) return false;
  if (s.state.planClass && s.state.planClass[u.key] && s.state.planClass[u.key].at === when) return false;
  const res = await s.post("/api/cold-start/classify-plan", { root: u.dir, inputs: s.inputs(u) });
  const c = res.status === 200 && res.body && res.body.plan ? { at: when, doc: { plan: res.body.plan } } : { at: when, doc: null, error: String((res.body && res.body.error) || "no classification") };
  s.state.planClass = { ...(s.state.planClass || {}), [u.key]: c };
  s.save();
  await s.refresh();
  return true;
}

/**
 * A tagged unit's saved plan, offered to run at a typed yes: the resources it
 * changes in the account are named, and the updates that change no value
 * (state-only, or no value changed while the provider's update runs) are said
 * apart. None without a saved plan this process holds.
 */
function taggedOffer(s: Session, u: Unit, t: Any): Offer | undefined {
  const d = u.data as Any;
  const plan = d.outputsPlan;
  if (!plan || !d.planFile) return undefined;
  const writes: string[] = t.writes ?? t.inPlace ?? [];
  const quiet: string[] = t.quiet ?? [];
  const scope = G.nouns().scope;
  // Every kind of update the plan holds, each with its count and sentence, as the Choose screen says them: the writes, then the ones that change no value.
  const quietSaid = quiet.length ? t.quietSaid || G.quietLine(quiet.map((address) => ({ address }))) : "";
  const said = writes.length
    ? [`This changes ${writes.length} resource${writes.length === 1 ? "" : "s"} in your ${scope}: ${writes.join(", ")}.`, quietSaid].filter(Boolean).join(" ")
    : quiet.length
      ? `This applies the plan. ${quietSaid}`
      : `This applies the plan. Nothing in your ${scope} changes.`;
  return { kind: "changes", line: savedPlanLine(u.dir, s.F.runs, u, d.planFile), effect: said, planFile: d.planFile, readAt: at(plan.endedAt ?? plan.at), unit: u, planRun: "outputsplan" };
}

/**
 * Move to a new backend, a folder that reads another folder's state: once
 * that folder is tagged, behold reads what it has published (read-only), plans
 * it when outputs are missing, hands over the apply that publishes them when
 * the plan changes outputs only, and reads them back. Then the edit that moves
 * the read onto the published outputs, accepted with
 * `--answer repoint.<unit>.<address>=write`.
 */
async function decideOutputs(s: Session, f: Any, r: Any): Promise<Action | undefined> {
  for (const x of r.outputReads || []) {
    const upRow = f.rows.find((o: Any) => o.dir === x.upstream);
    const up = upRow && upRow.unit;
    if (x.status === "read") return runOrFail(s, "outputs", up);
    if (x.status === "plan") return runOrFail(s, "outputsplan", up);
    // A keep edit changed the folder since its plan: plan it again.
    if ((x.status === "changes" || x.status === "accept" || x.status === "publish") && planStale(s, upRow)) return runOrFail(s, "outputsplan", up);
    if ((x.status === "accept" || x.status === "publish") && up && (await classifyTagged(s, up))) {
      const again = G.statelessFacts(s.state, s.F);
      return decideOutputs(s, again, again.rows.find((o: Any) => o.key === r.key) ?? r);
    }
    if (x.status === "accept") return { kind: "hold", holds: planBuilt(await planChoiceHolds(s, { key: upRow.key, dir: upRow.dir, planAt: x.plan.planAt, label: upRow.label }, x.plan.view)) };
    // The person may have brought the folder back since: plan it again once per pass.
    if (x.status === "changes" && !s.tried.has(`outputsplan@${up.key}`)) return runOrFail(s, "outputsplan", up);
    if (x.status === "changes") return { kind: "fix", unit: up, text: [`${r.label}: ${x.text}`] };
    if (x.status === "publish") {
      // The line was shown before: read what the folder has published now.
      const key = `outputs.${x.upstream}`;
      const shown = s.kept.shown[key];
      const read = s.rec("outputs", up);
      if (shown && (!read || at(read.startedAt) < at(shown)) && !s.tried.has(`outputs@${up.key}`)) return runOrFail(s, "outputs", up);
      if (!s.o.status) {
        s.kept.shown[key] = new Date(s.now()).toISOString();
        s.save();
      }
      // In the wizard the saved plan runs at a typed yes, as a tagged folder's own apply does; a plan of an ended process is made again.
      if (s.wizard && !(up.data as Any).planFile && !s.o.status && !s.tried.has(`outputsplan@${up.key}`)) return runOrFail(s, "outputsplan", up);
      const stopped = s.wizard ? stoppedApply(s, up) : undefined;
      if (stopped) return stopped;
      const saved = s.wizard ? taggedOffer(s, up, x) : undefined;
      if (saved) return { kind: "apply", unit: up, command: saved.line, offer: { ...saved, effect: `This publishes the outputs of ${upRow.label}. ${saved.effect}` }, aside: true, text: [`${r.label}: ${x.text.replace(/ You run it yourself\.$/, "")}`] };
      const offer: Offer | undefined = s.wizard ? { kind: "tags", line: x.publish, effect: `This publishes the outputs of ${upRow.label}. ${x.text}`, unit: up } : undefined;
      return { kind: "apply", unit: up, command: x.publish, ...(offer ? { offer } : {}), ...(s.wizard ? { aside: true } : {}), text: [`${r.label}: ${x.text}`, ...needsText(s, up), ...(s.wizard ? [] : signInText(s, up.dir)), x.note || PUBLISH_NOTE] };
    }
    if (x.status === "repoint") {
      const e = x.edit;
      return {
        kind: "hold",
        holds: [
          {
            code: `repoint.${r.key}.${x.address}`,
            unit: r.key,
            text: x.text,
            detail: e && e.edit ? e.edit.diff : [(e && (e.none || e.error)) || "The edit could not be worked out."],
            choices: [{ value: "write", text: "Read the published outputs" }],
            flag: answerFlag(`repoint.${r.key}.${x.address}`, "write"),
            apply: async (choice) => {
              if (choice !== "write") return `${choice} is not a choice here: write.`;
              // Another read in the same files may have been written in this pass: work the edit out again from the files as they are now.
              const now = await s.outputsEdit(r.dir, x);
              if (!now || !now.edit) return (now && (now.none || now.error)) || "There is no edit to write.";
              const res = await s.post("/api/cold-start/outputs-edit", { root: r.dir, name: x.address.split(".").pop(), upstream: x.upstream, sha: now.edit.sha });
              if (res.status !== 200) return res.body.error || "The edit was refused.";
              s.io.stderr(`Edited ${res.body.files.join(" and ")}: ${x.address} now reads ${x.upstream}'s published outputs.\n`);
              readerRepointed(s, r.dir);
              await s.refresh(true);
              return undefined;
            },
          },
        ],
      };
    }
  }
  return undefined;
}

/** What a tagging write of a unit ran with: its folder's code and the values its pairing reads. */
function approvePrint(s: Session, u: Unit): string {
  const dir = join(s.project, u.dir);
  return `${codePrint(dir, createdIn((s.F.written as Any[]) || [], u.dir))}:${pairReadPrint(s, u)}`;
}

/**
 * What a unit's apply and set-aside stand on: the folder's files, and the
 * deployment, variables file and estate its runs take. Secret values never
 * enter it: the names of the values in memory do.
 */
function applyPrint(s: Session, u: Unit): string {
  const i = G.runInputs(s.state, s.F.files, s.F.graph, u);
  const named = Object.keys(s.secrets()).sort();
  return createHash("sha256").update(approvePrint(s, u)).update("\0").update(JSON.stringify({ deployment: i.deployment || "", varFile: i.varFile || "", estate: i.estate || "", named })).digest("hex");
}

/**
 * The engine's error blocks in an apply's output, each line once and without
 * the box drawn around it: "Error: <summary>" and the lines under it.
 */
export function engineErrorLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const raw of lines) {
    // eslint-disable-next-line no-control-regex
    const l = raw.replace(/\u001b\[[0-9;]*m/g, "").replace(/^[\s│╷╵|]*/, "").replace(/\s+$/, "");
    const start = /^Error: /.test(l);
    if (start) inBlock = true;
    else if (/^[╵]/.test(raw.trim()) || /^(Warning|Apply complete|Plan:)/.test(l)) inBlock = false;
    if (!inBlock || !l) continue;
    if (!out.includes(l)) out.push(l);
  }
  return out;
}

/** A tagged unit's apply that stopped in the wizard, while the folder's inputs are those it stopped on: a stop that names the engine's lines and lets the folder wait. */
function stoppedApply(s: Session, u: Unit): Action | undefined {
  const st = s.applyStopped.get(u.key);
  if (!st) return undefined;
  if (st.print !== applyPrint(s, u)) {
    s.applyStopped.delete(u.key);
    s.save();
    return undefined;
  }
  return stuckAction(s, u, "apply", st);
}

/** The environment a unit's runs get from its answers, worked out as the runner does (planAnswers), on top of `env`. */
function offerEnv(s: Session, u: Unit, env: NodeJS.ProcessEnv, readsPairs = false): NodeJS.ProcessEnv {
  const dir = join(s.project, u.dir);
  // The line signs in as the runner's own runs do, and gets the same answers.
  const out = answerEnv({ ...env, ...providerSignInEnv(dir, env).env }, dir, parseInputs(s.inputs(u), s.project).inputs);
  // An engine line that reads the pairs file (the approve) gets the secret ids typed for this folder, and no log setting.
  const typed = readsPairs ? s.pairValues.get(u.key) : undefined;
  if (typed && Object.keys(typed).length) {
    Object.assign(out, typed);
    for (const k of PROVIDER_LOG_VARS) delete out[k];
  }
  return out;
}

/**
 * What the person's line for a unit needs set beside the data home it
 * carries: each answer the unit's dry run and plan got as TF_VAR_<name>. The
 * value of a variable the folder declares and does not mark sensitive is
 * shown as TF_VAR_<name>=<value>; every other answer by name only.
 * Typed values are named by the line's own variables-file flag.
 */
/**
 * For a line the person runs in their own shell: the sign-in its folder's
 * providers take beyond the person's own login, one sentence per family,
 * with the line that sets it.
 */
export function signInText(s: { project: string; io: { env: NodeJS.ProcessEnv } }, dir: string): string[] {
  return providerSignInLines(join(s.project, dir), s.io.env).map((x) => `terraform and the engine sign in to ${FAMILY_WORDS[x.family].name} with a token in ${x.variable}. Set it in the shell that runs the line: ${x.line}`);
}

export function needsText(s: Session, u: Unit): string[] {
  const answers = planAnswers(s.io.coldStartRun?.env ?? s.io.env, join(s.project, u.dir), parseInputs(s.inputs(u), s.project).inputs);
  const names = Object.keys(answers)
    .filter((k) => k.startsWith("TF_VAR_"))
    .map((k) => k.slice("TF_VAR_".length))
    .sort();
  // A value is shown only for a variable the folder's code declares and does not mark sensitive; any other by name.
  const rootDir = join(s.project, u.dir);
  const declared = new Set(personFiles(rootDir).flatMap((f) => [...readFileSafeCli(join(rootDir, f)).matchAll(/^\s*variable\s+"([^"]+)"/gm)].map((m) => m[1]!)));
  const secret = s.secretNames();
  const plain = (n: string) => declared.has(n) && !secret.has(n);
  const line = G.engineVarsLine(
    names.filter(plain).map((n) => ({ name: n, value: answers[`TF_VAR_${n}`] })),
    names.filter((n) => !plain(n)),
  );
  return line ? [line] : [];
}

/**
 * Whether the engine's approve wrote nothing, read from its summary: the
 * counts line ("N pair(s): R refused, ...") and its "Nothing was written:
 * <reason>" line. The reason and the counts, or undefined when it wrote.
 */
export function approveWroteNothing(lines: readonly string[]): { reason: string; pairs: number; refused: number } | undefined {
  let counts: RegExpExecArray | null = null;
  let reason = "";
  for (const l of lines) {
    const c = /^(\d+) pair\(s\): (\d+) refused,/.exec(l.trim());
    if (c) counts = c;
    const n = /^Nothing was written: (.+)$/.exec(l.trim());
    if (n) reason = n[1]!;
  }
  if (!counts || !reason) return undefined;
  return { reason, pairs: Number(counts[1]), refused: Number(counts[2]) };
}

/**
 * The engine's own stop lines from an approve's text report: each
 * "-approve: FAILED: <why>" line and each refused pair's reason, the same
 * words once each with how many objects they were given for.
 */
export function engineStopLines(lines: readonly string[]): string[] {
  const seen = new Map<string, number>();
  const add = (k: string) => seen.set(k, (seen.get(k) ?? 0) + 1);
  let refused = false;
  let reasonDue = false;
  for (const raw of lines) {
    const l = raw.replace(/\s+$/, "");
    const group = /^([A-Za-z]+) \(\d+\) - /.exec(l);
    if (group) {
      refused = group[1] === "REFUSED";
      reasonDue = false;
      continue;
    }
    const failed = /^\s*-approve: FAILED: (.+)$/.exec(l);
    if (failed) {
      add(`FAILED: ${failed[1]!.trim()}`);
      continue;
    }
    if (!refused) continue;
    if (/^ {2}\S/.test(l)) {
      // An entry's first line: its address, type and id. Its reason follows.
      reasonDue = true;
      continue;
    }
    if (reasonDue && /^ {4}\S/.test(l) && !/^ {4}(from|identity|tags|record \(|-approve):?/.test(l)) {
      add(`REFUSED: ${l.trim()}`);
      reasonDue = false;
    }
    if (!l.trim()) refused = false;
  }
  return [...seen].map(([k, n]) => (n > 1 ? `${k} (${n} objects)` : k));
}

/** Step 6: the second listing, the comparison, and the report. */
export async function decideDone(s: Session): Promise<Action | undefined> {
  const stateless = s.state.choice === "stateless";
  // Moving to a new backend: every line the person ran was shown before now. The tool reads each folder again after the last of them (read-only).
  const lastShown = stateless ? Math.max(0, ...Object.values(s.kept.shown).map((x) => at(x))) : 0;
  if (stateless) {
    for (const r of G.statelessFacts(s.state, s.F).rows) {
      if (!r.done || s.aside.has(r.key)) continue;
      for (const run of ["releasedry", "outputsplan"] as const) {
        const rec = s.rec(run, r.unit);
        if ((!rec || rec.state !== "succeeded" || at(rec.startedAt) < lastShown) && !s.tried.has(`${run}@${r.key}`)) return runOrFail(s, run, r.unit);
      }
    }
  }
  const lastPlan = Math.max(lastShown, ...Object.values((s.F.runs && s.F.runs.runs) || {}).filter((x: Any) => x.run === "tfplan").map((x: Any) => at(x.endedAt)));
  // Every other provider family's scope is listed again too; an estate with no AWS code has no account to list.
  const fam = await decideFamilyRelists(s, lastPlan);
  if (fam) return fam;
  const relist = s.rec("relist", null);
  if (usesAws(s) && (!relist || relist.state !== "succeeded" || at(relist.startedAt) < lastPlan)) return runOrFail(s, "relist", null);
  // The run's facts: Done's count, and the ownership line counted on the same table.
  const facts = await s.get("/api/cold-start/facts").catch(() => null);
  const d = G.doneFacts(s.state, { ...s.F, run: facts });
  const line = d.terminalLine || d.line;
  // The facts as they are now: a second listing run just above (another family's, inline) changed them since this step began.
  if (!G.completed({ ...s.F, cut: s.state.cut }, "done", s.state)) return { kind: "fix", text: [line, ...d.open, ...(d.notes || [])], end: true };
  // The rest is recovered; each folder that waits is the person's: fixed, or set aside, each with why.
  const waiting = (s.held ?? []).filter((h) => !(s.kept.heldAside ?? {})[h.dir]);
  if (waiting.length) return { kind: "hold", holds: waiting.map((h) => heldHold(s, h, line)) };
  const setAside = (s.held ?? []).filter((h) => (s.kept.heldAside ?? {})[h.dir]);
  const asideLines = setAside.length ? [`Set aside by you, ${setAside.length === 1 ? "1 folder waits" : `${setAside.length} folders wait`}: ${setAside.map((h) => h.label).join(", ")}. Run behold cold-start again once each is fixed:`, ...setAside.flatMap((h) => h.text.map((t) => `  ${t.startsWith(`${h.label}:`) ? t : `${h.label}: ${t}`}`))] : [];
  // A plain terraform plan needs the values behold was given: offered once per folder as a tfvars file, secrets never.
  const tfvars = stateless ? [] : await tfvarsHolds(s);
  if (tfvars.length) return { kind: "hold", holds: tfvars };
  // The result first; the undo line and the account's other resources sit behind ? in the wizard, one line each in plain output.
  // A folder whose plan shows only the provider's every-run updates is recovered: those updates in one line.
  // Said once: an update the applies ran is in the applies' line (everyRunRanLine); only one they did not run is said here.
  const ran = new Set(((d.applied && d.applied.everyRun) || []).map((x: Any) => x.address));
  const everyRun = stateless ? "" : G.everyRunLine(((facts && facts.units) || []).flatMap((u: Any) => (u && u.plan && u.plan.afterImport && Array.isArray(u.plan.everyRun) ? u.plan.everyRun : [])).filter((a: string) => !ran.has(a)));
  return { kind: "recovered", text: [line, ...(d.notes || []), everyRun, ...keptLiveLines(facts), ...leftOutLines(s, facts), ...asideLines, ...(stateless ? enginePlanYourself(s, d) : planYourself(s, facts))].filter(Boolean), after: (s.F.written || []).length ? [`To see what undoes the guide's edits: ${againWith(s, "--undo")}`] : [], ...(d.listings ? { listings: listingsJson(d.listings) } : {}) };
}

/** The two listings' lists for the JSON, as listingsReading names them. */
function listingsJson(l: Any): Listings {
  return { differ: !!l.differ, created: [...l.created], deleted: [...l.deleted], changed: [...l.changed], platform: [...l.platform], platformMade: [...(l.platformMade || [])] };
}

/** Done's line for each secret argument an ignore keeps live: no read returns it, so the state holds none. */
function keptLiveLines(facts: Any): string[] {
  // Each unit's arguments kept live that its state holds no value for (readColdStartFacts keptLive), each once.
  const units: Any[] = (facts && facts.units) || [];
  if (units.some((u) => u && Array.isArray(u.keptLive))) {
    const all = [...new Set(units.flatMap((u) => (u && Array.isArray(u.keptLive) ? u.keptLive : [])))];
    return all.length ? [`Kept live, not in state: ${all.join(", ")}.`] : [];
  }
  const l = G.keptLiveLine((facts && facts.codeEdits) || []);
  return l ? [l] : [];
}

/** A line run from the repository root as terraform's own -chdir: `cd app && terraform plan` is `terraform -chdir=app plan`. */
export function chdirLine(line: string): string {
  return G.chdirLine(line);
}

/** Done's lines that plan each recovered unit, the report page's Re-check lines: its init, then its plan, which says no changes. */
function planYourself(s: Session, facts: Any): string[] {
  if (s.state.choice !== "state" || !facts) return [];
  let lines: { label: string; init: string; plan: string }[] = [];
  try {
    lines = (Page as Any).planYourselfLines((Page as Any).deckView({ files: s.F.files, graph: s.F.graph, diff: s.F.diff, run: facts, ending: "state" }));
  } catch {
    return [];
  }
  if (!lines.length) return [];
  // In the image: terraform -chdir, which the image runs as its first argument too.
  const image = inImage(s);
  const said = (l: string) => (image ? chdirLine(l) : l);
  const head = image ? `To plan ${lines.length === 1 ? "it" : "each one"} yourself, run ${lines.length === 1 ? "the" : "its"} lines below in the container. With docker run, put each after the image name. ${(Page as Any).planShowsWords(lines)}:` : `To plan ${lines.length === 1 ? "it" : "each one"} yourself, run ${lines.length === 1 ? "the" : "its"} lines below. ${(Page as Any).planShowsWords(lines)}:`;
  return [head, ...lines.flatMap((x) => [...secretSetLines(s, x.label).map((l) => `  ${l}`), `  ${said(x.init)}`, `  ${said(x.plan)}`])];
}

/**
 * Moving to a new backend, Done's line per recovered unit that plans it, as it
 * runs from the repository root in a fresh shell: the engine sets the folder
 * up, then plans with its estate name and every non-secret value behold was
 * given (as -var); each secret is set from where it lives first.
 */
function enginePlanYourself(s: Session, d: Any): string[] {
  const plans: Any[] = ((d && d.plans) || []).filter((p: Any) => !s.aside.has(p.key) && p.line);
  if (!plans.length) return [];
  const unitOf = (p: Any): Any => (s.units() as Any[]).find((u) => u.key === p.key) || null;
  const label = (p: Any) => (unitOf(p) || {}).label || p.dir;
  const state = s.state;
  const line = (p: Any) => {
    const u = unitOf(p);
    if (!u) return p.line;
    return G.runnablePlanLine(u.dir, s.F.runs, u, G.estateForUnit(state, u), plainVarFlags(s, u));
  };
  return [
    `To plan ${plans.length === 1 ? "it" : "each one"} yourself, run its line from the repository root. The plan says No changes:`,
    ...plans.flatMap((p) => [...secretSetLines(s, label(p)).map((l) => `  ${l}`), `  ${line(p)}`]),
    G.engineWhich(s.F.runs),
  ];
}

/** A unit's non-secret values behold was given, as the -var flags of a line the person runs: the ones its code declares and leaves unmarked. */
function plainVarFlags(s: Session, u: Unit): string[] {
  const answers = planAnswers(s.io.coldStartRun?.env ?? s.io.env, join(s.project, u.dir), parseInputs(s.inputs(u), s.project).inputs);
  const rootDir = join(s.project, u.dir);
  const declared = new Set(personFiles(rootDir).flatMap((f) => [...readFileSafeCli(join(rootDir, f)).matchAll(/^\s*variable\s+"([^"]+)"/gm)].map((m) => m[1]!)));
  const sensitive = new Set(sensitiveVariables(rootDir).map((v) => v.name));
  const secret = s.secretNames();
  return Object.keys(answers)
    .filter((k) => k.startsWith("TF_VAR_"))
    .map((k) => k.slice("TF_VAR_".length))
    .filter((n) => declared.has(n) && !secret.has(n) && !sensitive.has(n))
    .sort()
    .map((n) => `-var ${shellWord(`${n}=${answers[`TF_VAR_${n}`]}`)}`);
}

/** Per unit label, the lines Done prints before its plan line, for the report's re-check. */
export function checkFirstLines(s: Session): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const u of s.units() as Any[]) {
    const l = secretSetLines(s, u.label);
    if (l.length) out[u.label] = l;
  }
  return out;
}

/**
 * Before a folder's plan line: each secret variable its plan needs that no
 * variables file gives, with where its value lives (the live resource it was
 * read from), never the value. [] for a folder with none.
 */
function secretSetLines(s: Session, label: string): string[] {
  const u = (s.units() as Any[]).find((x) => x.label === label);
  if (!u) return [];
  const dir = join(s.project, u.dir);
  const given = s.fileGiven(u);
  const declared = declaredVariables(dir);
  const secret = s.secretNames();
  // A secret with a literal default plans without it.
  const sens = sensitiveVariables(dir);
  const defaulted = new Set(sens.filter((v) => v.defaultLine > 0).map((v) => v.name));
  const names = [...new Set([...sens.map((v) => v.name), ...[...secret].filter((n) => declared.has(n))])].filter((n) => declared.has(n) && !defaulted.has(n) && !given.has(n) && s.io.env[`TF_VAR_${n}`] === undefined).sort();
  // A scope value taken from the family's setting in this shell: the plan line names that setting, never its value.
  const fromShell = [...declared]
    .filter((n) => !given.has(n) && s.io.env[`TF_VAR_${n}`] === undefined && !names.includes(n))
    .map((n) => [n, /^from ([A-Z][A-Z0-9_]*) in this shell$/.exec((s.kept.valueSources ?? {})[n] ?? "")?.[1] ?? ""] as const)
    .filter(([, env]) => env)
    .sort((a, b) => a[0].localeCompare(b[0]));
  // In the image an export cannot follow the image name: each variable is a docker flag, said in one line, never its value.
  if (inImage(s)) {
    const flag = (n: string, how: string) => `Add -e TF_VAR_${n} to the docker run line, set in your shell ${how}.`;
    return [
      ...fromShell.map(([n, env]) => flag(n, `from ${env}: this recovery took var.${n} from ${env}`)),
      ...names.map((n) => {
        const w = (s.kept.without ?? {})[n];
        const live = (s.kept.keptLive ?? []).includes(n) ? (s.kept.noRead ?? {})[n] : undefined;
        if (w || live) return `Add -e TF_VAR_${n}= to the docker run line, empty: ${live ? `the code ignores ${live}, so the plan keeps its live value` : "as this recovery passed it"}.`;
        const holder = (s.kept.holders ?? {})[n] || ((s.kept.siteRead ?? {})[n] || {}).address;
        if (holder) return flag(n, `to the value in ${holder}`);
        if ((s.kept.valueSources ?? {})[n] === "typed") return flag(n, `to the value you typed for var.${n}`);
        return flag(n, "to its value");
      }),
    ];
  }
  const shellLines = fromShell.flatMap(([n, env]) => [`Set TF_VAR_${n} from ${env} first. This recovery took var.${n} from ${env} in this shell:`, `  export TF_VAR_${n}=$${env}`]);
  return [...shellLines, ...names.flatMap((n) => {
    // Gone on without: runs passed it empty, and the plan keeps the live value where the code ignores its use.
    const w = (s.kept.without ?? {})[n];
    if (w) {
      const ignored = w.filter((at) => ignoredInLedger(s, at));
      return [ignored.length ? `Set TF_VAR_${n} empty first. The code ignores ${andWords(ignored)}, so the plan keeps ${ignored.length === 1 ? "its" : "their"} live value:` : `Set TF_VAR_${n} empty first, as this recovery passed it:`, `  export TF_VAR_${n}=""`];
    }
    // Kept live by an ignore of its argument: the plan takes it empty.
    const live = (s.kept.keptLive ?? []).includes(n) ? (s.kept.noRead ?? {})[n] : undefined;
    if (live) return [`Set TF_VAR_${n} empty first. The code ignores ${live}, so the plan keeps its live value:`, `  export TF_VAR_${n}=""`];
    const holder = (s.kept.holders ?? {})[n] || ((s.kept.siteRead ?? {})[n] || {}).address;
    if (holder) return [`Set TF_VAR_${n} to the value in ${holder} first:`, `  ${exportLine(n)}`];
    // A secret the person typed that no resource holds: named as theirs, with the way to pass it.
    if ((s.kept.valueSources ?? {})[n] === "typed") return [`Set TF_VAR_${n} to the value you typed for var.${n} first, or pass it with -var:`, `  ${exportLine(n)}`];
    return [`Set TF_VAR_${n} to its value first:`, `  ${exportLine(n)}`];
  })];
}

/** Whether an ignore_changes edit of this recovery keeps "<address>.<argument>" (and was not taken out again). */
function ignoredInLedger(s: Session, at: string): boolean {
  let on = false;
  for (const e of ((s.F.guide && s.F.guide.codeEdits) || []) as Any[]) {
    if (!e || e.kind !== "ignore_changes" || !e.address || !at.startsWith(`${e.address}.`)) continue;
    if (!(e.attributes || []).includes(at.slice(e.address.length + 1))) continue;
    on = !e.removed;
  }
  return on;
}

/** The sentence for a unit whose reads wait on folders not back yet: "tracker waits for cluster's outputs. ...", or "" when it waits on none. */
function upstreamWait(s: Session, u: Unit): string {
  const h = G.orderFacts(s.state, s.F).holds[u.key];
  if (!h || !["upstream", "repoint", "outputs"].includes(h.kind)) return "";
  const reads = G.readsFacts(s.F);
  const on: string[] = h.on.length ? h.on : ((reads.waits[u.dir] || []) as string[]).filter((d) => d !== u.dir);
  return on.length ? G.waitsForLine(u.label, on.map((d) => G.folderLabel(d, s.F)), s.state.choice === "stateless") : "";
}

/**
 * A folder that waits at the end: everything else is recovered. Fixed and
 * checked again, or set aside by the person, so that Done names it.
 */
function heldHold(s: Session, h: { dir: string; label: string; text: string[] }, line: string): Hold {
  const code = `wait.${h.dir}`;
  const why = h.text.map((t) => (t.startsWith(`${h.label}:`) ? t.slice(h.label.length + 1).trim() : t));
  return {
    code,
    unit: h.dir,
    text: `${h.label} waits. ${why.join(" ")}`,
    detail: [line],
    screen: { ask: `${h.label} waits, and the rest of the estate is done.`, body: why },
    choices: [
      { value: "again", text: "Check it again: fix what it names first", label: "check it again" },
      { value: "aside", text: "Set it aside: Done names it as waiting for you", label: "set it aside" },
    ],
    flag: answerFlag(code, "again|aside"),
    apply: async (choice) => {
      if (choice === "aside") {
        s.kept.heldAside = { ...(s.kept.heldAside ?? {}), [h.dir]: s.asidePrint(h.dir) };
        s.save();
        return undefined;
      }
      if (choice !== "again") return `${choice} is not a choice here: again or aside.`;
      s.forceReread = true;
      await s.refresh(true);
      return undefined;
    },
  };
}

/**
 * A folder's declared variables whose non-secret value this recovery was given
 * and no variables file of the folder sets. `files`, when given, names the
 * variables files that count (a deployment's own and the folder's shared
 * ones); without it every .tfvars file of the folder counts.
 */
export function tfvarsValues(dir: string, values: Record<string, string>, secretNames: Iterable<string>, files?: readonly string[]): Record<string, string> {
  let names: string[] = [];
  let set = "";
  try {
    for (const f of readdirSync(dir)) {
      if (f.endsWith(".tf")) names.push(...[...readFileSync(join(dir, f), "utf8").matchAll(/^\s*variable\s+"([A-Za-z_][A-Za-z0-9_-]*)"/gm)].map((m) => m[1]!));
      else if (/\.tfvars(\.json)?$/.test(f) && (!files || files.includes(f))) set += `\n${readFileSync(join(dir, f), "utf8")}`;
    }
  } catch {
    return {};
  }
  const secret = new Set(secretNames);
  return Object.fromEntries([...new Set(names)].filter((n) => values[n] !== undefined && values[n] !== "" && !secret.has(n) && !new RegExp(`^\\s*"?${n}"?\\s*[=:]`, "m").test(set)).sort().map((n) => [n, values[n]!]));
}

/** The variables files terraform reads in a folder by itself: terraform.tfvars and each *.auto.tfvars. */
function sharedVarFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => /^terraform\.tfvars(\.json)?$|\.auto\.tfvars(\.json)?$/.test(f));
  } catch {
    return [];
  }
}

/**
 * Done's offer: the non-secret values this recovery was given, as an edit of a
 * variables file, so a plain terraform plan needs no flags. A folder deployed
 * once: its terraform.tfvars. A deployment: its own .tfvars file when it has
 * one, so its plan line (-var-file=<file>) plans with no other value; else the
 * folder's terraform.tfvars, offered once with only the values every
 * deployment was given alike. A secret is never offered.
 */
async function tfvarsHolds(s: Session): Promise<Hold[]> {
  const out: Hold[] = [];
  const answered = new Set(s.kept.tfvarsAnswered ?? []);
  const secret = s.secretNames();
  const units = s.units();
  const offered = new Set<string>();
  for (const u of units) {
    const dir = join(s.project, u.dir);
    const own = u.deployment ? String((u.dep && u.dep.varFile) || "") : "";
    const ownFile = own && own.endsWith(".tfvars") && !own.includes("/") && existsSync(join(dir, own)) ? own : "";
    // A deployment with no file of its own shares the folder's: one offer for the folder, of the values its deployments agree on.
    const key = u.deployment && !ownFile ? `${u.dir}#shared` : u.key;
    if (answered.has(key) || offered.has(key)) continue;
    offered.add(key);
    let file = "terraform.tfvars";
    let values: Record<string, string>;
    if (!u.deployment) values = tfvarsValues(dir, s.secrets(u), secret);
    else if (ownFile) {
      file = ownFile;
      values = tfvarsValues(dir, s.secrets(u), secret, [ownFile, ...sharedVarFiles(dir)]);
    } else {
      const deps = units.filter((x: Any) => x.dir === u.dir && x.deployment);
      const each = deps.map((x: Any) => tfvarsValues(dir, s.secrets(x), secret, sharedVarFiles(dir)));
      values = Object.fromEntries(Object.entries(each[0] ?? {}).filter(([n, v]) => each.every((e) => e[n] === v)));
    }
    // A value taken from a setting in this shell stays there: Done's plan line names the setting (secretSetLines), the file holds none of it.
    values = Object.fromEntries(Object.entries(values).filter(([n]) => !/^from [A-Z][A-Z0-9_]* in this shell$/.test((s.kept.valueSources ?? {})[n] ?? "")));
    if (!Object.keys(values).length) continue;
    const res = await s.post("/api/cold-start/values-edit", { root: u.dir, file, values });
    const e = res.status === 200 && res.body.edit;
    if (!e) continue;
    const code = `tfvars.${key}`;
    const done = () => {
      s.kept.tfvarsAnswered = [...(s.kept.tfvarsAnswered ?? []), key];
      s.save();
    };
    const who = u.deployment && ownFile ? u.label : G.folderLabel(u.dir, s.F);
    const names = Object.keys(values).join(", ");
    out.push({
      code,
      unit: u.key,
      text: `${who}: a plain terraform plan${ownFile ? ` -var-file=${ownFile}` : ""} needs ${names}. behold has ${Object.keys(values).length === 1 ? "it" : "them"} from this recovery. It can write ${Object.keys(values).length === 1 ? "it" : "them"} to ${e.file}, so ${ownFile ? "that plan" : "the folder"} needs no other value.`,
      detail: e.diff,
      screen: { ask: `Write ${names} to ${e.file}?`, body: e.diff },
      choices: [{ value: "write", text: `Write ${e.file}` }, { value: "leave", text: leaveVarsText(Object.keys(values)) }],
      recommend: "write",
      flag: answerFlag(code, "write|leave"),
      apply: async (choice: string) => {
        if (choice === "leave") return done();
        if (choice !== "write") return `${choice} is not a choice here: write or leave.`;
        const w = await s.post("/api/cold-start/values-edit", { root: u.dir, file, values, sha: e.sha });
        if (w.status !== 200) return w.body.error || "The edit was refused.";
        s.noteEdit(w.body.file || e.file);
        s.io.stderr(`Wrote ${w.body.file || e.file}: ${names}.\n`);
        done();
        return undefined;
      },
    });
  }
  return out;
}

/**
 * What puts back the files the guide wrote: one git line for the ones git
 * tracks, with each path quoted, and the new files named to delete by hand.
 * Printed only: nothing here runs it.
 */
function restoreCopies(s: Session): string[] {
  const u = G.undoFacts(s.F.written, s.F.git);
  const out: string[] = [];
  for (const w of u.files as Any[]) {
    if (w.how !== "edited" || u.back.includes(w.file)) continue;
    const copy = join(s.cache, "before", w.file);
    if (!existsSync(copy)) {
      out.push(`${w.file}: behold has no copy from before its edit.`);
      continue;
    }
    writeFileSync(join(s.project, w.file), readFileSync(copy));
    out.push(`Put back ${w.file} as it was before behold's first edit.`);
  }
  return out.length ? out : ["Nothing to put back from behold's copies."];
}

function undoLines(s: Session): string[] {
  const u = G.undoFacts(s.F.written, s.F.git);
  const init = initMade(s);
  if (!u.files.length && !init.length) return ["The guide has written nothing in this repository."];
  const out: string[] = [];
  for (const w of u.files) out.push(`  ${w.file}: ${w.how === "removed" ? `made by the guide, and removed after ${w.by}` : `${w.how === "created" ? "made" : "changed"} by ${w.by}`}`);
  for (const f of init) out.push(`  ${f}: made by terraform init, run by the guide`);
  if (u.back.length) out.push("Put back with git:", `  git -C ${shellWord(s.project)} checkout -- ${u.back.map(shellWord).join(" ")}`);
  const created = [...u.created, ...init];
  if (created.length) out.push("New files to delete by hand, once you are sure, from the repository's folder:", `  ${created.map(shellWord).join(" ")}`);
  // Without git: the copy behold kept before its first edit puts a file back.
  const copies = u.files.filter((w: Any) => w.how === "edited" && !u.back.includes(w.file) && existsSync(join(s.cache, "before", w.file))).map((w: Any) => w.file as string);
  if (copies.length) out.push(`behold kept each one as it was before its edit. To put ${copies.length === 1 ? "it" : "them"} back: ${againWith(s, "--undo --restore")}`);
  else if (u.note) out.push(u.note);
  const n = u.files.length + init.length;
  return [`The guide wrote ${n} file${n === 1 ? "" : "s"} in this repository:`, ...out];
}

/**
 * What terraform init made when the guide ran it: each folder's .terraform/,
 * and its .terraform.lock.hcl unless git tracks it. Made means born at or
 * after the guide's first init there.
 */
function initMade(s: Session): string[] {
  const out: string[] = [];
  const changes: Any[] = (s.F.git && Array.isArray(s.F.git.changes) && s.F.git.changes) || [];
  const tracked = (f: string) => changes.some((c) => c && c.file === f && /[MDRA]/.test(String(c.status)) && !/\?/.test(String(c.status)));
  const seen = new Set<string>();
  for (const u of s.units()) {
    if (seen.has(u.dir)) continue;
    seen.add(u.dir);
    const runs = Object.values((s.F.runs && s.F.runs.runs) || {}).filter((x: Any) => x && x.run === "tfinit" && x.startedAt && (x.root === u.dir || String(x.unit || "").split("#")[0] === u.dir));
    const rec = s.rec("tfinit", u);
    const first = Math.min(...[rec, ...runs].filter(Boolean).map((x: Any) => at(x.startedAt)));
    if (!Number.isFinite(first)) continue;
    const prefix = u.dir === "." ? "" : `${u.dir}/`;
    for (const name of [".terraform", ".terraform.lock.hcl"]) {
      try {
        const st = statSync(join(s.project, u.dir, name));
        if (st.birthtimeMs + 1000 < first) continue;
        if (name.endsWith(".hcl") && tracked(`${prefix}${name}`)) continue;
        out.push(`${prefix}${name}${st.isDirectory() ? "/" : ""}`);
      } catch {
        // not there
      }
    }
  }
  return out;
}

/**
 * Each resource left out of the state, by folder, with where it was set aside
 * and what the person does with it later. Read from the same per-address
 * table as the counts (G.addressTable) when the states' addresses were read:
 * a resource imported later is in the state, and a block put back is no
 * longer set aside.
 */
export function leftOutLines(s: Session, facts?: Any): string[] {
  // Moving to a new backend, the left-out list names the kinds that take no import, each with what its apply does: the rest are said by the tag count.
  if (s.state.choice === "stateless") return patchLeftOut(s);
  const asideIn = new Map<string, string>();
  for (const c of (s.F.guide && s.F.guide.codeEdits) || []) if (c.kind === "set_aside" && c.address) asideIn.set(`${c.file}\u0000${c.address}`, c.removed ? "" : c.file);
  const runUnits: Any[] = (facts && facts.units) || [];
  const named: string[] = [];
  const finds: string[] = [];
  const gone: string[] = [];
  const live: string[] = [];
  const whys: string[] = [];
  const backs: { u: Any; a: string }[] = [];
  for (const u of s.units()) {
    // Why each was left out, as the question that left it out said it at the answer.
    const keptWhy: Record<string, string[]> = (s.F.guide && s.F.guide.leftWhy && s.F.guide.leftWhy[u.key]) || {};
    const ru = runUnits.find((x: Any) => (x.root || ".") === u.dir && (x.deployment || "") === (u.deployment || ""));
    const tbl = ru ? G.addressTable(ru) : null;
    const prefix = u.dir === "." ? "" : `${u.dir}/`;
    const fileOf = (a: string) => [...asideIn.entries()].find(([k, f]) => f && k.endsWith(`\u0000${a.replace(/\[[^\]]*\]$/, "")}`) && (prefix === "" || f.startsWith(prefix)))?.[1];
    const blockOf = (a: string) => a.replace(/\[[^\]]*\]$/, "");
    const leftAddrs: string[] = tbl ? [...tbl.left, ...tbl.leftAside] : [...leftOutOf(s, u.key)];
    // A block set aside whose code no longer declares it is left out too: named, with why and its put-back line, as the report does.
    const asideOnly: string[] = tbl ? tbl.aside.filter((b: string) => !leftAddrs.some((a) => a === b || blockOf(a) === b)) : [];
    const addrs: string[] = [...leftAddrs, ...asideOnly];
    for (const a of addrs) {
      const file = fileOf(a) || (asideOnly.includes(a) ? ((ru && (ru.outside || []).find((o: Any) => o && o.address === a && o.course === "set-aside")) || {}).file : undefined);
      named.push(`${u.label} ${a}${file ? ` (set aside in ${file})` : ""}`);
      if (file && !finds.some((f) => f.includes(shellWord(a.replace(/\[.*$/, ""))))) finds.push(`  grep -n ${shellWord(a.replace(/\[.*$/, ""))} ${shellWord(join(s.project, file))}`);
      // What is true of each: listed nowhere (it may be gone), still in the cloud and only out of the state, or neither said.
      const where = listedWhere(s, u.key, a);
      if (where === "nowhere") gone.push(a);
      else if (where === "live") live.push(a);
      const why = keptWhy[a] || keptWhy[a.replace(/\[[^\]]*\]$/, "")];
      if (why && why.length) whys.push(`  ${u.label} ${a}: ${why[0]}`, ...why.slice(1).map((l) => `    ${l}`));
    }
    // Each resource named above is put back by its own block's line, first; then any other block set aside in the folder.
    const block = (a: string) => a.replace(/\[[^\]]*\]$/, "");
    const asideNow: string[] = [...addrs.filter((a) => fileOf(a)).map(block), ...(tbl ? tbl.aside : [])];
    for (const a of asideNow) if (!backs.some((b) => b.u.key === u.key && b.a === a)) backs.push({ u, a });
  }
  if (!named.length) return [];
  const say: string[] = [];
  const several = named.length > 1;
  if (live.length) say.push(`${live.length === 1 ? (several ? "One is" : "It is") : `${live.length} are`} in the ${G.nouns().scope} and out of the state only${several ? `: ${live.join(", ")}` : ""}. Put ${live.length === 1 ? "it" : "each"} back and match ${live.length === 1 ? "it" : "them"} to import ${live.length === 1 ? "it" : "them"}.`);
  if (gone.length) say.push(`${gone.length === 1 ? (several ? "One is" : "It is") : `${gone.length} are`} listed nowhere${several ? `: ${gone.join(", ")}` : ""}. Once you are sure ${gone.length === 1 ? "it is" : "they are"} gone, delete ${gone.length === 1 ? "its" : "each"} commented block.`);
  const backLine = (b: { u: Any; a: string }) => `${againLine(s)} ${G.putBackFlag(b.u.key, b.a)}`;
  return [
    `Left out of the state: ${named.join(", ")}.`,
    ...(whys.length ? ["Why each was left out, as its question said it:", ...whys] : []),
    ...say,
    ...(finds.length ? [`${finds.length === 1 ? "This line finds it" : "These lines find each one"}:`, ...finds] : []),
    ...(backs.length === 1 ? [`To put it back and match it: ${backLine(backs[0]!)}`] : backs.length ? ["To put one back and match it, its line:", ...backs.map((b) => `  ${b.u.label} ${b.a}: ${backLine(b)}`)] : []),
  ];
}

/**
 * Moving to a new backend: every resource a leave-out took out of a folder
 * (a match taken out, or a block set aside, readers included), with where its
 * block is, why it was left out as its question said it (a kind that takes no
 * import says what its apply does), and the line that puts each block back.
 */
function patchLeftOut(s: Session): string[] {
  const asideIn = new Map<string, string>();
  for (const c of (s.F.guide && s.F.guide.codeEdits) || []) if (c.kind === "set_aside" && c.address) asideIn.set(`${c.file}\u0000${c.address}`, c.removed ? "" : String(c.file));
  const named: string[] = [];
  const whys: string[] = [];
  const backs: { u: Any; a: string }[] = [];
  const seen = new Set<string>();
  const block = (a: string) => a.replace(/\[[^\]]*\]$/, "");
  for (const u of s.units() as Any[]) {
    const prefix = u.dir === "." ? "" : `${u.dir}/`;
    const fileOf = (a: string) => [...asideIn.entries()].find(([k, f]) => f && k.endsWith(`\u0000${block(a)}`) && (prefix === "" ? !f.includes("/") : f.startsWith(prefix) && !f.slice(prefix.length).includes("/")))?.[1];
    const keptWhy: Record<string, string[]> = (s.F.guide && s.F.guide.leftWhy && s.F.guide.leftWhy[u.key]) || {};
    const addrs = [...new Set([...leftOutOf(s, u.key), ...(G.asideBlocksIn(s.F, u.dir) as string[])])].sort();
    for (const a of addrs) {
      // A folder deployed more than once shares its code: each block is said once, by the folder.
      const id = `${u.dir}\u0000${a}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const label = u.deployment ? G.folderLabel(u.dir, s.F) : u.label;
      const file = fileOf(a);
      named.push(`${label} ${a}${file ? ` (set aside in ${file})` : ""}`);
      // A kind that takes no import also says what an apply of its block does.
      const words = G.noImportWords(a);
      const said: string[] = keptWhy[a] || keptWhy[block(a)] || [];
      const why: string[] = words && !said.join(" ").includes(words) ? [...said, words] : said;
      if (why.length) whys.push(`  ${label} ${a}: ${why[0]}`, ...why.slice(1).map((l) => `    ${l}`));
      if (file && !backs.some((b) => b.u.dir === u.dir && b.a === block(a))) backs.push({ u, a: block(a) });
    }
  }
  if (!named.length) return [];
  const backLine = (b: { u: Any; a: string }) => `${againLine(s)} ${G.putBackFlag(b.u.key, b.a)}`;
  return [
    `Left out: ${named.join(", ")}.`,
    ...(whys.length ? ["Why each was left out, as its question said it:", ...whys] : []),
    ...(backs.length === 1 ? [`To put it back: ${backLine(backs[0]!)}`] : backs.length ? ["To put one back, its line:", ...backs.map((b) => `  ${b.u.label} ${b.a}: ${backLine(b)}`)] : []),
  ];
}

/** A value given on an earlier run and not on this one: behold kept its name only, so it asks again before a run needs it. */
function missingValues(s: Session): Action | undefined {
  const have = s.secrets();
  const site = s.kept.siteRead ?? {};
  const holds: Hold[] = s.kept.varNames
    .filter((n) => have[n] === undefined && !s.kept.readBack[n] && !(site[n] && !siteReadNeeded(s, site[n]!)))
    .map((n): Hold => site[n] ? {
      code: `value.${n}`,
      text: `${site[n]!.address} imports by the password itself. behold reads it back into ${n} on each run, and this run could not.`,
      detail: ["It is kept in memory only and never printed or written."],
      choices: [{ value: "read", text: "Read it back" }],
      recommend: "read",
      flag: varFlag(n),
      free: true,
      secret: true,
      apply: async (choice: string) => {
        if (choice !== "read") {
          s.give(n, choice);
          return undefined;
        }
        const v = await readSite(s, site[n]!.dir, site[n]!.address, site[n]!.deployment);
        if (v === undefined) return "behold could not read it back: the newest plan holds no live text it can solve. Type it instead.";
        s.give(n, v);
        return undefined;
      },
    } : ({
      code: `value.${n}`,
      text: `Pass ${n} again. It is a secret, and behold keeps no secret on disk. Or set TF_VAR_${n} in this shell once.`,
      choices: [],
      flag: varFlag(n),
      free: true,
      secret: true,
      apply: async (choice: string) => {
        s.give(n, choice);
        return undefined;
      },
    }));
  return holds.length ? { kind: "hold", holds } : undefined;
}

/**
 * Each question's recommended choice, the same in plain mode and the wizard:
 * the one it names, else the choice its words mark recommended, else the only
 * choice there is.
 */
export function withRecommend(h: Hold): Hold {
  if (h.recommend !== undefined || h.tick || h.fix || !h.choices || !h.choices.length) return h;
  const marked = h.choices.filter((c) => /\(recommended\)/.test(`${c.label ?? ""} ${c.text ?? ""}`));
  if (marked.length === 1) h.recommend = marked[0]!.value;
  else if (h.choices.length === 1) h.recommend = h.choices[0]!.value;
  return h;
}

async function decide(s: Session): Promise<Action> {
  let a = await decideInner(s);
  a = await otherFolderFirst(s, a);
  // The folders set aside by a skip of their questions come back once the rest has nothing more to do: their questions are asked again.
  const skipped = [...s.aside].filter((k) => !s.asideHeld(k));
  if (skipped.length && (a.kind === "recovered" || a.kind === "fix")) {
    for (const k of skipped) s.pickAgain(k, false);
    await s.refresh(true);
    a = await decideInner(s);
  }
  // A set-aside the person chose holds while another folder stops: that stop is said, and the folder set aside stays out of the walk.
  // Once the rest has nothing more to do, each one set aside is the person's: picked again, or left set aside for Done to name.
  if (s.aside.size && (a.kind === "recovered" || (a.kind === "fix" && (a.end || (!!a.unit && asideHas(s, a.unit)))))) {
    const asked = asideEndHolds(s);
    s.atStep = "done";
    if (asked.length) a = { kind: "hold", holds: asked };
    else if (a.kind === "recovered") a = { ...a, text: [...a.text, ...asideDoneLines(s)] };
    else a = { kind: "recovered", text: [...a.text.slice(0, 1), ...asideDoneLines(s)] };
  }
  if (a.kind === "hold") a = loneLeaveStop(s, a);
  if (a.kind === "hold") for (const h of a.holds) keepLeaveWhy(s, withRecommend(h));
  return a;
}

/** Why a question leaves a resource out, as its screen says it: its question, and the engine's words quoted on a line of their own. */
function holdWhy(h: Hold): string[] {
  const ask = String((h.screen && h.screen.ask) || h.text || "").replace(/\s+/g, " ").trim();
  const quote = h.engine ? G.engineQuote(h.engine) : "";
  return [ask, ...(quote && !ask.includes(String(h.engine).replace(/\s+/g, " ").trim()) ? [quote] : [])].filter(Boolean);
}

const keptWhy = new WeakSet<Hold>();
/**
 * A question of a folder, answered: each resource its answer left out (out of
 * the imports, or its block set aside) keeps why, as this question said it,
 * unless an earlier question already left it out. Done and the report say it.
 */
function keepLeaveWhy(s: Session, h: Hold): void {
  if (!h.unit || !h.apply || keptWhy.has(h)) return;
  keptWhy.add(h);
  const apply = h.apply;
  h.apply = async (choice) => {
    const unit = (s.units() as Any[]).find((u) => u.key === h.unit);
    const before = new Set(s.kept.matchOut[h.unit!] || []);
    const from = s.asideWrites.length;
    const err = await apply(choice);
    if (err || !unit || s.o.status) return err;
    const block = (a: string) => a.replace(/\[[^\]]*\]$/, "");
    const left = [...(s.kept.matchOut[h.unit!] || []).filter((a) => !before.has(a)), ...s.asideWrites.slice(from).filter((w) => w.dir === unit.dir).map((w) => w.address)];
    const have = (s.F.guide && s.F.guide.leftWhy && s.F.guide.leftWhy[h.unit!]) || {};
    const why = holdWhy(h);
    for (const a of new Set(left.map(block))) {
      if (have[a] || !why.length) continue;
      have[a] = why;
      await s.post("/api/cold-start/guide", { unit: h.unit, leftWhy: { address: a, why } }).catch(() => undefined);
    }
    return err;
  };
}

/**
 * A folder stuck on something the person does outside the wizard (a stop,
 * a line handed over) holds back no folder that does not read it: the walk
 * looks past it, as if it were set aside for this step, and takes the next
 * folder's work when there is some. The stuck folder comes back once the rest
 * has nothing to do.
 */
async function otherFolderFirst(s: Session, a: Action): Promise<Action> {
  // In the wizard: the plain output hands each line over in order, and the state ending's own apply is the person's step there.
  const stuck = (x: Action): Unit | undefined => (x.kind === "fix" && !x.end && !x.chosen ? x.unit : x.kind === "apply" && !x.offer && s.state.choice === "stateless" ? x.unit : undefined);
  const u = s.wizard && !s.o.status ? stuck(a) : undefined;
  if (!u || asideHas(s, u)) return a;
  const key = String(u.key);
  // A folder that reads the stuck one, at any depth, waits with it.
  const readers = readersOf(s, new Set([String(u.dir)]));
  const unitOf = (k: string | undefined) => (s.units() as Any[]).find((x) => x.key === k);
  s.aside.add(key);
  let b: Action | undefined;
  try {
    b = await decideInner(s);
  } finally {
    s.aside.delete(key);
  }
  if (!b) return a;
  // A question or a run of no folder (the old backend, the second listing) is the walk's own, and goes on as well.
  const units: Any[] = b.kind === "hold" ? b.holds.filter((h) => h.unit).map((h) => unitOf(h.unit)) : b.kind === "pairs" ? b.units : (b as Any).unit ? [(b as Any).unit] : [];
  const free = (b.kind === "hold" || b.kind === "run" || units.length > 0) && units.every((x) => x && String(x.dir) !== String(u.dir) && !readers.has(String(x.dir)));
  const other = free && (b.kind === "hold" || b.kind === "run" || b.kind === "pairs" || (b.kind === "apply" && !!b.offer));
  return other ? b : a;
}

/** A question whose one choice is to leave it for the person: nothing to choose, so never a question. */
export function onlyLeave(h: Pick<Hold, "choices" | "free" | "tick">): boolean {
  return !h.free && !h.tick && h.choices.length === 1 && h.choices[0]!.value === "leave" && /^leave it for me\b/i.test(h.choices[0]!.label ?? h.choices[0]!.text ?? "");
}

/**
 * A stop whose questions offer nothing but leaving it for the person: the
 * other questions are asked first, and with none left the stop is said as
 * what it is, a stop of the folder with its words, where the folder can be
 * set aside while another goes on.
 */
function loneLeaveStop(s: Session, a: Extract<Action, { kind: "hold" }>): Action {
  // Only one whose answer ends the run: the folder can be set aside while another goes on, or Done names it, and then leaving it is a course.
  const ends = (h: Hold) => !!h.unit && !asideFolder(s, h.unit, true) && !(h.leaveToDone && asideFolder(s, h.unit, true, true));
  const lone = a.holds.filter((h) => onlyLeave(h) && ends(h));
  if (!lone.length) return a;
  const rest = a.holds.filter((h) => !lone.includes(h));
  if (rest.some((h) => !h.alt)) return { ...a, holds: rest };
  const h = lone[0]!;
  const u = (s.units() as Any[]).find((x) => x.key === h.unit);
  const ask = h.screen ? h.screen.ask : h.text;
  const words = [ask, ...((h.screen ? h.screen.body : h.detail) ?? []).filter((l) => !isDiff([l]))];
  for (const x of lone.slice(1)) words.push(x.screen ? x.screen.ask : x.text);
  return { kind: "fix", ...(u ? { unit: u } : {}), aside: true, text: words };
}

/** Whether a unit is out of the walk by a set-aside: itself, or its whole folder. */
function asideHas(s: Session, u: Unit): boolean {
  return s.aside.has(String(u.key)) || s.aside.has(String(u.dir));
}

/** The label of a set-aside key: a deployment's own, else its folder's. */
function asideLabel(s: Session, key: string): string {
  const u = (s.units() as Any[]).find((x) => x.key === key && x.deployment);
  return u ? String(u.label) : G.folderLabel(key, s.F);
}

/**
 * At the walk's end, each unit set aside that the person has not yet kept
 * aside for Done: pick it again (it rejoins the walk), or leave it set aside
 * (Done names it). It stays set aside until one of these, or until its own
 * inputs change.
 */
function asideEndHolds(s: Session): Hold[] {
  const kept = s.kept.asideDone ?? {};
  return [...s.aside]
    .filter((k) => kept[k] !== s.asidePrint(k))
    .map((k): Hold => {
      const label = asideLabel(s, k);
      const code = `aside.${k}`;
      return {
        code,
        unit: k,
        text: `${label} is set aside, and the rest of the estate has nothing more to do.`,
        screen: { ask: `${label} is set aside, and the rest of the estate has nothing more to do.`, body: ["Pick it again to go on with it now, or leave it set aside: Done names it as waiting for you."] },
        choices: [
          { value: "keep", text: "Leave it set aside: Done names it as waiting for you", label: "leave it set aside" },
          { value: "again", text: "Pick it again: behold goes on with it now", label: "pick it again" },
        ],
        recommend: "keep",
        flag: answerFlag(code, "keep|again"),
        apply: async (choice) => {
          if (choice === "again") {
            s.pickAgain(k);
            await s.refresh(true);
            return undefined;
          }
          if (choice !== "keep") return `${choice} is not a choice here: keep or again.`;
          s.kept.asideDone = { ...(s.kept.asideDone ?? {}), [k]: s.asidePrint(k) };
          s.save();
          return undefined;
        },
      };
    });
}

/** Done's lines for the units the person left set aside, and the line that picks one again. */
function asideDoneLines(s: Session): string[] {
  const keys = [...s.aside];
  if (!keys.length) return [];
  const labels = keys.map((k) => asideLabel(s, k));
  const waits = [...s.asideWaiting.entries()].map(([d, up]) => `${G.folderLabel(d, s.F)} (reads ${G.folderLabel(up, s.F)})`);
  const why = keys.filter((k) => (s.kept.asideWhy ?? {})[k]).map((k) => `${asideLabel(s, k)}: ${(s.kept.asideWhy ?? {})[k]}`);
  return [`Set aside by you, ${keys.length === 1 ? "1 waits" : `${keys.length} wait`}: ${labels.join(", ")}.${waits.length ? ` Waiting with ${keys.length === 1 ? "it" : "them"}: ${waits.join(", ")}.` : ""} To pick ${keys.length === 1 ? "it" : "one"} again: ${againLine(s)} ${answerFlag(`aside.${keys[0]}`, "again")}`, ...why];
}

async function decideInner(s: Session): Promise<Action> {
  s.atStep = undefined;
  const back = await putBack(s);
  if (back) return back;
  // A local store keeps each folder's records inside it: a read between folders needs a store they share, said before any work.
  const local = localStoreReads(s);
  if (local) return { kind: "usage", text: [local.text] };
  // The header shows the step of the question asked: the step whose decision asks it.
  for (const [step, id] of [[decideOpen, "open"], [decideList, "list"], [decideCheck, "check"], [decidePair, "pair"], [decideLater, "pair"]] as const) {
    const a = await step(s);
    if (a) return (s.atStep = id), a;
  }
  s.atStep = "choose";
  await decideEnding(s);
  const a = s.state.choice === "stateless" ? await decideStateless(s) : await decideState(s);
  if (a) return a;
  const g = await decideGenerate(s);
  if (g) return g;
  s.atStep = "done";
  const F = { ...s.F, cut: s.state.cut };
  if (!G.completed(F, "choose", s.state)) {
    const order = G.orderFacts(s.state, s.F);
    const held = Object.values(order.holds).map((h: Any) => h.line);
    return { kind: "fix", text: held.length ? held : ["Choose is not done yet."], ...(held.length ? {} : { end: true }) };
  }
  return (await decideDone(s)) ?? { kind: "recovered", text: [] };
}

// ---------------------------------------------------------------------------
// Where each unit stands, in the panel's words.
// ---------------------------------------------------------------------------

export interface FolderRow {
  unit: string;
  folder: string;
  /** The folder as a person names it (the repository root by its directory name), with its deployment. */
  label?: string;
  deployment?: string;
  order: number;
  state: string;
  plan?: string;
  done: boolean;
  hold?: string;
}

function folderRows(s: Session): FolderRow[] {
  const F = { ...s.F, cut: s.state.cut };
  const reading = G.readsFacts(s.F);
  const order: string[] = reading.order;
  const checked = G.checkFacts(s.state, s.F).rows;
  const paired = G.pairFacts(s.state, s.F).rows;
  const pairDone = G.completed(F, "pair", s.state);
  const checkDone = G.completed(F, "check", s.state);
  // A folder already in state stays counted while another folder goes back to Match (a repoint edits its code).
  const sfAll = s.state.choice === "state" ? G.stateFacts(s.state, s.F).rows : [];
  const slAll = s.state.choice === "stateless" ? G.statelessFacts(s.state, s.F).rows : [];
  const sf = pairDone ? sfAll : [];
  const sl = pairDone ? slAll : [];
  const holds = pairDone && s.state.choice ? G.orderFacts(s.state, s.F).holds : {};
  const mine = new Set(s.units().map((u: Unit) => u.key));
  // A folder out of the walk (held back, or set aside) is still a row: it waits, and says why.
  const waiting: FolderRow[] = s.waitingUnits
    .filter((u) => !mine.has(u.key))
    .map((u, i) => {
      const h = s.held.find((x) => x.dir === u.dir);
      const first = h ? (h.text[0] ?? "") : "";
      const up = s.asideWaiting.get(u.dir);
      const why = h && first.startsWith(`${h.label}:`) ? first.slice(h.label.length + 1).trim() : up !== undefined ? `It reads ${G.folderLabel(up, s.F)}, which is set aside.` : first;
      const mineAside = (s.kept.heldAside ?? {})[u.dir] || (!h && up === undefined && asideHas(s, u));
      return { unit: u.key, folder: u.dir, label: u.label, ...(u.deployment ? { deployment: u.deployment } : {}), order: mine.size + i + 1, state: mineAside ? "set aside by you" : up !== undefined ? `waiting on ${G.folderLabel(up, s.F)}` : "waiting", done: false, ...(why ? { hold: why } : {}) };
    });
  return [...G.inOrder(s.units(), order).map((u: Any) => {
    const c = checked.find((x: Any) => x.key === u.key);
    const p = paired.find((x: Any) => x.key === u.key);
    const r = sf.find((x: Any) => x.key === u.key);
    const l = sl.find((x: Any) => x.key === u.key);
    let word: string;
    let plan: string | undefined;
    let done = !!([...sfAll, ...slAll].find((x: Any) => x.key === u.key) || {}).done;
    if (r) {
      done = r.done;
      plan = r.plan ? r.plan.line : undefined;
      word = r.done ? "in state" : r.plan ? (r.plan.status === "ready" ? "ready to apply" : r.plan.status === "accepted" ? "ready with new values you accepted" : r.plan.status === "read-changes" ? "read the changes" : r.plan.status === "secret" ? "a live secret would be overwritten" : r.plan.status === "hold" ? "values to decide" : "plan needs attention") : "not planned yet";
    } else if (l) {
      done = l.done;
      word = l.partial ? l.partial.line : l.done ? (l.afterTag && ["changes", "accept", "apply"].includes(l.afterTag.status) ? G.statelessWord(l) : "tagged") : l.ready ? "ready" : !l.written ? "no estate.chdf.hcl yet" : l.dry && l.dry.waiting ? "waiting for another folder" : "not ready yet";
    } else if (done) word = s.state.choice === "stateless" ? "tagged" : "in state";
    else if (checkDone && p) word = G.pairWord(p);
    else word = G.checkWord(c ? [c] : []);
    // What the folder waits for: the order's own line once there is one, else the folders it reads, from the first listing on.
    // Gone once the folder is in state, or once every folder it reads is.
    const h = holds[u.key];
    const upstreams = [...new Set(((reading.per[u.dir] && reading.per[u.dir].reads) || []).map((x: Any) => x.upstream).filter(Boolean))] as string[];
    const back = (dir: string) => {
      const rows = [...sfAll, ...slAll].filter((x: Any) => x.dir === dir);
      return rows.length > 0 && rows.every((x: Any) => x.done);
    };
    const reads = upstreams.length && upstreams.every(back) ? "" : reading.per[u.dir] && reading.per[u.dir].line;
    // The table says what the folder waits for, never an edit asked later: the repoint is said when it is asked.
    // A reader whose open matches wait for another folder says so in its row for as long as it waits: the same sentence its matching said.
    const matchWait = !done && p && p.hasPairs && !p.stale && Array.isArray(p.waiting) && p.waiting.length ? upstreamWait(s, u) : "";
    const wait = done ? "" : matchWait || (h ? (h.kind === "repoint" ? "" : h.line) : reads || "");
    // A reader whose upstream is not back is not matched yet: its row names the folders it waits for.
    if (!done && h && h.kind === "upstream" && h.on.length) word = G.waitsForWords(h.on.map((d: string) => G.folderLabel(d, s.F)), s.state.choice === "stateless");
    // A deployment the person set aside says so, whatever its own state.
    if (s.aside.has(String(u.key)) && u.deployment) word = `set aside by you, ${word}`;
    return { unit: u.key, folder: u.dir, label: u.label, ...(u.deployment ? { deployment: u.deployment } : {}), order: order.indexOf(u.dir) + 1, state: word, ...(plan ? { plan } : {}), done, ...(wait ? { hold: wait } : {}) };
  }), ...waiting];
}

// ---------------------------------------------------------------------------
// The command.
// ---------------------------------------------------------------------------

/** The count the recovery ends on: resources in the new state of every folder, of the resources the code declares. */
/**
 * Done's line on the files the recovery leaves in the repository: each new
 * file behold or the person's terraform made, by name with its folder count,
 * and cold-start-record/ as one. Files git tracks or ignores are not named.
 */
export function leftFilesLine(changes: readonly { status: string; file: string }[], written: readonly { file: string; how?: string }[]): string {
  // The one list the report's Undo page reads too (newFilesLeft).
  const left = G.newFilesLeft(changes, written, RECORD_DIR) as { files: string[]; record: boolean };
  const byName = new Map<string, Set<string>>();
  const record = left.record;
  for (const f of left.files) {
    const name = basename(f);
    const dir = dirname(f);
    byName.set(name, (byName.get(name) ?? new Set()).add(dir));
  }
  const items = [...byName].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0])).map(([name, dirs]) => (dirs.size === 1 ? `${[...dirs][0] === "." ? "" : `${[...dirs][0]}/`}${name}` : `${name} in ${dirs.size} folders`));
  if (record) items.push(`${RECORD_DIR}/`);
  if (!items.length) return "";
  return `New files left in the repository: ${items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`}.`;
}

/**
 * Done's lines on a provider lock file terraform's init rewrote: per folder,
 * one line that says so and, in a git repository, the line that puts the
 * committed file back. The ledger carries the file (src/cold-start-run.ts).
 */
export function lockRewriteLines(written: readonly { file: string; how?: string; by?: string }[], repo: boolean, label: (dir: string) => string): string[] {
  return written
    .filter((w) => w.how === "edited" && w.by === G.LOCK_REWRITTEN_BY)
    .map((w) => {
      const dir = dirname(w.file);
      const back = repo ? ` \`git checkout -- ${w.file}\` puts the committed one back.` : "";
      return `${label(dir === "." ? "." : dir)}: ${G.LOCK_REWRITTEN_BY}.${back}`;
    });
}

async function stateCounts(s: Session): Promise<{ lines: string[]; word: string }> {
  const f = await s.get("/api/cold-start/facts");
  // The report's own status, from the same facts the report reads: the terminal says what the report says.
  const ending = s.state.choice === "state" || s.state.choice === "stateless" ? { ending: s.state.choice } : {};
  let word = "";
  try {
    word = String(P.reportView(P.deckView({ files: s.F.files, graph: s.F.graph, diff: s.F.diff, run: f, written: s.F.written, git: s.F.git, ...ending })).status.word || "");
  } catch {
    word = "";
  }
  const line = G.stateCountLine(f) as string;
  return { lines: line ? [line] : [], word };
}

/** The default report: `behold export --cold-start` into behold's cache; its own printing is kept out of this command's output. */
async function exportReport(projectDir: string, outDir: string, ending: "state" | "stateless", values: ValueRow[] = [], checkFirst: Record<string, string[]> = {}): Promise<string> {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (() => true) as typeof process.stdout.write;
  try {
    await runExport({ projectDir, port: 0 }, outDir, { coldStart: true, coldStartEnding: ending, coldStartValues: values, coldStartCheckFirst: checkFirst });
  } finally {
    process.stdout.write = write;
  }
  return join(outDir, "cold-start.html");
}

export function defaultIO(): ColdStartCliIO {
  return { stdout: (t) => void process.stdout.write(t), stderr: (t) => void process.stderr.write(t), isTTY: !!process.stdin.isTTY && !!process.stderr.isTTY, stdoutTTY: !!process.stdout.isTTY, env: process.env, invoked: invokedAs(process.env, process.argv), ...(process.stdin.isTTY && process.stdout.isTTY ? { term: realTerm(process.stdin, process.stdout, process.env) } : {}) };
}

function holdJson(h: Hold) {
  return { code: h.code, ...(h.unit ? { unit: h.unit } : {}), text: h.text, ...(h.screen && h.screen.ask ? { ask: h.screen.ask } : {}), ...(h.detail && h.detail.length ? { detail: h.detail } : {}), choices: h.choices.map((c) => ({ value: c.value, text: c.text })), ...(h.found && h.found.length ? { candidates: h.found.map((f) => ({ value: f.value, source: f.source })) } : {}), ...(h.fix ? { fix: h.fix } : {}), answer: h.flag, ...(h.secret ? { secret: true } : {}), ...(h.engine ? { engine: h.engine } : {}), ...(h.tick ? { tick: true } : {}), ...(h.stores ? { stores: h.stores } : {}) };
}

/** A variable's value and where behold found it; a sensitive one carries no value. */
export interface ValueRow {
  name: string;
  value?: string;
  source: string;
  sensitive?: boolean;
}

/** Each value behold found or was given, with its source in a reader's words. A secret's value is never in it. */
export function valueRows(s: Session): ValueRow[] {
  const secret = s.secretNames();
  return Object.entries(s.kept.valueSources ?? {}).map(([name, raw]) => {
    const source = raw === "typed" ? "typed by you" : raw.replace(/^(in|on|from) /, "");
    if (secret.has(name)) return { name, source, sensitive: true };
    const value = s.memory[name] ?? s.kept.values[name];
    return { name, ...(value !== undefined ? { value } : {}), source };
  });
}

/** The --json document. `version` changes only when a field changes meaning. */
export function statusDocument(s: Session, out: Outcome, ran: boolean) {
  const F = { ...s.F, cut: s.state.cut };
  const steps = (G.COLD_START_STEPS as Any[]).map((x) => ({ id: x.id, label: x.label, done: !!G.completed(F, x.id, s.state) }));
  return {
    version: JSON_VERSION,
    dir: s.project,
    ending: s.state.choice || "state",
    step: steps.find((x) => !x.done)?.id ?? "done",
    steps,
    status: out.kind,
    exit: out.exit,
    folders: folderRows(s),
    holds: (out.holds ?? []).map(holdJson),
    // Where each variable's value came from (never a secret's value): the guide record keeps it for the report.
    ...(s.kept.valueSources && Object.keys(s.kept.valueSources).length ? { values: valueRows(s) } : {}),
    next: nextJson(s, out),
    ...(s.wizard ? { face: "wizard", action: G.wizardAction(out), pid: process.pid } : { face: "plain" }),
    ...(ran ? { runs: s.done.map((d) => ({ run: d.run, ...(d.unit ? { unit: d.unit } : {}), state: d.state, seconds: Math.round(d.ms / 100) / 10 })) } : {}),
    ...(out.report ? { report: out.report } : {}),
    ...(s.answers.size ? { unused: [...s.answers.keys()].filter((k) => !s.used.has(k)) } : {}),
  };
}

/** Whether behold runs in its container image (the image sets BEHOLD_IMAGE). */
function inImage(s: Session): boolean {
  return !!s.io.env.BEHOLD_IMAGE;
}

/** The port the docs' docker run line publishes, on 127.0.0.1. */
export const IMAGE_PORT = 4600;

/** The default look at behold's serve in the image: the registry's serve of the project on the published port, else the port free for one. */
async function imageServeDefault(projectDir: string): Promise<{ listening: boolean; reachable: boolean }> {
  const e = findServe(projectDir);
  if (e) {
    const port = Number(/:(\d+)(?:\/|$)/.exec(e.url)?.[1] ?? 0);
    return { listening: port === IMAGE_PORT, reachable: port === IMAGE_PORT };
  }
  return { listening: false, reachable: (await freePort(IMAGE_PORT, 1)) === IMAGE_PORT };
}

/** The words that go on after a stop: the command again, or in the image the same docker run line. */
function goOnLine(s: Session): string {
  return inImage(s) ? "To go on: run the same docker run line again." : `To go on: ${againLine(s)}`;
}

/** The guide again with these flags: the command, or in the image the same docker run line with the flags at its end. */
function againWith(s: Session, flags: string): string {
  return inImage(s) ? `run the same docker run line with ${flags} at its end.` : `${againLine(s)} ${flags}`;
}

/** The leave course of the tfvars question: one variable by its name, several as each one. */
export function leaveVarsText(names: readonly string[]): string {
  return names.length === 1 ? `Leave it: pass ${names[0]} with -var or TF_VAR_${names[0]}` : "Leave it: pass each one with -var or TF_VAR_<name>";
}

/** The command that runs the guide again on this repository, safe to paste. */
function againLine(s: Session): string {
  const rel = relative(process.cwd(), s.project);
  return `${s.io.invoked || "behold"} cold-start ${shellWord(rel === "" ? "." : rel.startsWith("..") ? s.project : rel)}`;
}

/**
 * The one line that goes on: the command, the secret values the next run
 * cannot take from disk, and each question's recommended answer (or its
 * placeholder). Everything else given before is kept by behold.
 */
export function thenLine(s: Session, holds: Hold[] = []): string {
  // A secret is never a flag: each is set in the shell first, one export line each (exportLines).
  const parts = [againLine(s)];
  for (const h of holds) {
    if (h.alt || h.exportLine) continue;
    const flag = h.fix ? h.flag : h.recommend !== undefined ? answerFlag(h.code, h.recommend) : h.tick ? answerFlag(h.code, "done") : h.flag;
    if (!parts.includes(flag)) parts.push(flag);
  }
  return parts.join(" ");
}

/** The shell line that sets a secret for the next run. */
export const exportLine = (name: string): string => `export TF_VAR_${name}=<value>`;

/** One export line per secret the next run needs: the ones given and not kept, and the ones asked now. */
export function exportLines(s: Session, holds: Hold[] = []): string[] {
  return [...new Set([...s.unkeptGiven().map(exportLine), ...holds.flatMap((h) => (h.exportLine ? [h.exportLine] : []))])];
}

/** What a usage stop waits on, in the words the wizard asks it and the view says it. */
const NEED_ASK: Record<Need["what"], string> = {
  state: "Where does the new state go?",
  regions: "Which regions are the resources in?",
  bucket: "Which bucket holds the records?",
  credentials: "Sign in to AWS in this shell.",
  account: "Use credentials for the account the code names.",
  var: "A value the code's provider block needs.",
  env: "A setting in this shell the code's provider block reads.",
};

function nextJson(s: Session, out: Outcome) {
  const again = thenLine(s);
  switch (out.kind) {
    case "apply":
      // `face`: which face of the terminal waits, for the page; the wizard's screen says the effect and the old backend's one line.
      return { kind: "apply", by: "person", face: s.wizard ? "wizard" : "plain", text: out.text, command: out.command, ...(out.unit ? { unit: out.unit } : {}), ...(out.offer ? { effect: out.offer.effect } : {}), ...(out.oldBackend ? { oldBackend: out.oldBackend.line } : {}), then: again };
    case "hold":
      return { kind: "answer", by: "person or agent", text: out.text, answers: (out.holds ?? []).map((h) => h.flag), then: again, line: thenLine(s, out.holds ?? []) };
    case "fix":
      return { kind: "fix", by: "person", text: out.text, ...(out.lines ? { lines: out.lines } : {}), ...(out.unit ? { unit: out.unit } : {}), then: again };
    case "failed":
      return { kind: "retry", by: "person", text: out.text, ...(out.lines ? { lines: out.lines } : {}), ...(out.tail ? { tail: out.tail } : {}), ...(out.run ? { run: out.run } : {}), then: again };
    case "usage":
      return { kind: "usage", by: "person or agent", text: out.text, ...(out.need ? { need: out.need.what, ask: NEED_ASK[out.need.what] } : {}), ...(out.lines && out.lines.length ? { line: out.lines[0] } : {}), then: again };
    case "pending":
      return { kind: "run", by: "behold", text: out.text, command: again };
    default:
      return { kind: "done", by: "nobody", ...(out.head ? { head: out.head } : {}), text: out.text, ...(out.listings ? { listings: out.listings } : {}), ...(out.report ? { report: out.report } : {}) };
  }
}

/**
 * What the listing holds, truly: it lists only the kinds of resource the code
 * declares, in the regions given, so its count is "of those kinds", beside
 * how many the code declares.
 */
function listedLine(s: Session, listed: Any): string {
  const regions = G.listRegions(s.state.inputs, s.F.files) as string[];
  const declared = s.F.files && s.F.files.declared;
  const where = regions.length ? ` in ${regions.join(", ")}` : "";
  // Once matched, the listed types the matches name are the kinds the code uses: the count is of those, read from each stored listing.
  const n = kindsCount(G.indexSources(s.F.graph), matchedListedTypes((s.F.graph && s.F.graph.pairing) || []), dataDir(s.io.env));
  // Several scopes listed (an account and a cluster): one number for each, named.
  if (n && n.scopes.length > 1) {
    const each = n.scopes.map((x) => {
      const w = (FAMILY_WORDS as Any)[x.family];
      return `${w ? `${w.name} ${w.scope}` : x.family}${x.scope ? ` ${x.scope}` : ""} has ${x.count} resources${x.family === "aws" ? where : ""} of the kinds this code uses.`;
    });
    return `${each.join(" ")}${declared ? ` The code declares ${G.resourceWords(G.resourceCount(s.state, s.F))}.` : ""}`;
  }
  if (n) return `The ${G.nouns().scope} has ${n.count} resources${where} of the ${n.kinds} kinds this code uses.${declared ? ` The code declares ${G.resourceWords(G.resourceCount(s.state, s.F))}.` : ""}`;
  return `The listing of the ${G.nouns().scope} holds ${listed.nodes} resources${where}.${declared ? ` The code declares ${G.resourceWords(G.resourceCount(s.state, s.F))}.` : ""}`;
}

/**
 * The estate rebuilt since the matches were made: most matched objects are
 * gone from the latest listing of their scope. Said at the start, so the
 * session does not carry on from stale records. "" otherwise.
 */
export function staleMatches(sources: Any[], pairing: Any[], store: string): string {
  const nodes = pairing.flatMap((sec: Any) => ((sec && sec.report && sec.report.paired) || []).map((p: Any) => String(p.node || ""))).filter(Boolean);
  if (nodes.length < 5) return "";
  const present = new Set<string>();
  const scopes = new Set<string>();
  for (const src of sources) {
    const base = join(store, "index", String(src.scopeKey || ""), String(src.indexVersion || ""));
    const file = [base, `${base}.json`].find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) return "";
    try {
      const doc = JSON.parse(readFileSync(file, "utf8"));
      for (const n of (doc.graph && doc.graph.nodes) || []) present.add(String(n.id));
      scopes.add(String(src.scopeKey || "").split("/").slice(1, 3).join("/"));
    } catch {
      return "";
    }
  }
  const mine = nodes.filter((n) => scopes.has(n.split("/").slice(0, 2).join("/")));
  const missing = mine.filter((n) => !present.has(n)).length;
  if (mine.length < 5 || missing * 2 <= mine.length) return "";
  return `${missing} of ${mine.length} matched resources are gone from the latest listing: the estate was rebuilt since these matches were made. Match again before going on: delete each folder's pairs file, then run behold cold-start again.`;
}

/** The listed types the matches name: paired, picked by tags alone, each candidate of an open match, and each unclaimed object's. */
export function matchedListedTypes(pairing: Any[]): Set<string> {
  const out = new Set<string>();
  const add = (t: unknown) => typeof t === "string" && t && out.add(t.toLowerCase());
  for (const sec of pairing) {
    const r = (sec && sec.report) || {};
    for (const p of r.paired || []) add(p.listed_type ?? p.listedType);
    for (const c of r.needs_confirmation || r.needsConfirmation || []) add(c.candidate && (c.candidate.listed_type ?? c.candidate.listedType));
    for (const x of r.ambiguous || []) for (const c of x.candidates || []) add(c.listed_type ?? c.listedType);
    // An object no code claims is of a kind the code uses: the count of those kinds holds it (listedBases counts the same kinds).
    for (const u of r.unclaimed || []) add(u && (u.listed_type ?? u.listedType));
  }
  return out;
}

/** How many objects of these listed types the stored listings hold: undefined when no kind is known or a listing cannot be read. */
export function kindsCount(sources: Any[], kinds: Set<string>, store: string): { count: number; kinds: number; scopes: { family: string; scope: string; count: number }[] } | undefined {
  if (!kinds.size || !sources.length) return undefined;
  let count = 0;
  const per = new Map<string, number>();
  for (const src of sources) {
    const at = count;
    const base = join(store, "index", String(src.scopeKey || ""), String(src.indexVersion || ""));
    const file = [base, `${base}.json`].find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) return undefined;
    try {
      const doc = JSON.parse(readFileSync(file, "utf8"));
      for (const node of (doc.graph && doc.graph.nodes) || []) if (kinds.has(String(node.listedType ?? "").toLowerCase())) count++;
    } catch {
      return undefined;
    }
    const key = String(src.scopeKey || "").split("/").slice(1, 3).join("/");
    per.set(key, (per.get(key) ?? 0) + count - at);
  }
  return { count, kinds: kinds.size, scopes: [...per].map(([k, n]) => ({ family: k.split("/")[0]!, scope: k.split("/")[1] ?? "", count: n })) };
}

/** Lines no wider than a terminal of 100 columns: a longer one wraps at a word, under its own indent. */
export const COLUMNS = 100;
const fit = (line: string, indent: number): string[] => {
  const out: string[] = [];
  let rest = line;
  while (rest.length > COLUMNS) {
    const at = rest.lastIndexOf(" ", COLUMNS);
    if (at <= indent) break;
    out.push(rest.slice(0, at));
    rest = `${" ".repeat(indent)}${rest.slice(at + 1)}`;
  }
  out.push(rest);
  return out;
};

/** The folders as a table: the order, the folder, its word, and under it what it waits for, each line within 100 columns (a word longer than that stays whole). */
export function statusTable(rows: FolderRow[]): string[] {
  const name = (r: FolderRow) => r.label || (r.deployment ? `${r.folder} (${r.deployment})` : r.folder);
  const width = Math.min(30, Math.max(...rows.map((r) => name(r).length)));
  const out: string[] = [];
  for (const r of rows) {
    out.push(...fit(`  ${String(r.order).padStart(2)}  ${name(r).padEnd(width)}  ${r.state}${r.plan && !r.done ? `: ${r.plan}` : ""}`, width + 8));
    if (r.hold && !r.done) out.push(...fit(`      ${" ".repeat(width)}  ${r.hold}`, width + 8));
  }
  return out;
}

/** The step names of the page and the browser, for a line that says "step 4". */
export function stepWords(line: string): string {
  const steps = G.COLD_START_STEPS as Any[];
  return line
    .replace(/\bStep ([1-6])\b/g, (_, n) => `The ${steps[Number(n) - 1].label} step`)
    .replace(/\bstep ([1-6])\b/g, (_, n) => `the ${steps[Number(n) - 1].label} step`)
    .replace(/Go to the (\w+) step/g, "Go to $1");
}

function printPerson(s: Session, out: Outcome): void {
  // Words that name the command name it as it was started here.
  const invoked = s.io.invoked || "behold";
  const cacheUrl = pathToFileURL(s.cache).href;
  const w = (t = "") => {
    s.io.stdout(`${stepWords(terminalWords(t)).replace(/(?<![\w/@.-])behold cold-start\b/g, `${invoked} cold-start`)}\n`);
    // Said once: the first line with a path under behold's own folder for this repository.
    if (!s.kept.cacheSaid && (t.includes(s.cache) || t.includes(cacheUrl))) {
      s.io.stdout(`behold keeps its working files for this repository (logs, the report) in ${s.cache}.\n`);
      s.kept.cacheSaid = true;
      s.save();
    }
  };
  // Each secret the next run needs: one export line, set in this shell before the command. Never a flag.
  const secretLines = (lines: string[]) => {
    if (!lines.length) return;
    w(`Set ${lines.length === 1 ? "this secret" : "these secrets"} in this shell first. behold keeps no secret on disk. The wizard asks each with the echo off and keeps it in memory only.`);
    for (const l of lines) w(`  ${l}`);
  };
  const rows = folderRows(s);
  if (rows.length) {
    w();
    const listed = G.indexSources(s.F.graph)[0];
    if (listed) w(listedLine(s, listed));
    const gone = staleMatches(G.indexSources(s.F.graph), (s.F.graph && s.F.graph.pairing) || [], dataDir(s.io.env));
    if (gone) w(gone);
    w("Folders in the order to do them:");
    for (const l of statusTable(rows)) w(l);
  }
  w();
  const steps = G.COLD_START_STEPS as Any[];
  const at = steps.findIndex((x) => x.id === s.step());
  // The steps by the names the page and the browser use, introduced once on every stop.
  if (at >= 0 && out.kind !== "recovered") s.io.stdout(`Step ${at + 1} of ${steps.length}, ${steps[at].label}. The steps: ${steps.map((x) => x.label).join(", ")}.\n`);
  const head = { recovered: "Recovered.", failed: "A run failed.", usage: needsWhat(out), apply: "Your turn: run this in your terminal.", hold: "A choice is needed.", fix: "Your turn: fix this first.", pending: "behold has runs to do." }[out.kind];
  // The stop for where the state goes needs no head: its next line asks it.
  if (out.head || !(out.kind === "usage" && out.need && (out.need.what === "state" || out.need.what === "credentials"))) w(out.head || head);
  if (out.kind === "apply") {
    w(`  ${out.command}`);
    for (const t of out.text) w(t);
    if (s.unkeptGiven().length) {
      secretLines(exportLines(s));
      w(`Then run: ${thenLine(s)}`);
    }
  } else if (out.kind === "hold") {
    const hs = out.holds!;
    if (out.text[0] && out.text[0].startsWith("The answer to ")) w(out.text[0]);
    const asked = hs.filter((h) => !h.alt);
    const questions = asked.filter((h) => !h.tick).length;
    const oneUnit = hs[0]!.unit && hs.every((h) => h.unit === hs[0]!.unit) ? hs[0]!.unit : "";
    if (questions > 1) w(`${questions} questions${oneUnit ? ` for ${unitName(s, oneUnit)}` : ""}:`);
    hs.forEach((h, i) => {
      if (h.tick) {
        if (h.detail && h.detail.length) {
          w();
          for (const d of h.detail) w(d);
        }
        w(`  [ ] ${h.text}  (${h.flag})`);
        return;
      }
      w();
      w(questions > 1 && !h.alt ? `${i + 1}. ${h.text}` : h.text);
      for (const d of h.detail ?? []) w(`  ${d}`);
      for (const c of h.choices) w(`  ${c.value}: ${c.text}${h.recommend === c.value && !/recommended/.test(c.text) ? " (recommended)" : ""}`);
      w(`  Answer: ${h.flag}`);
    });
    for (const n of out.note ?? []) w(n);
    w();
    secretLines(exportLines(s, hs));
    const line = thenLine(s, hs);
    const recommended = asked.some((h) => h.recommend !== undefined);
    const ticks = asked.filter((h) => h.tick);
    w(asked.length > 1 ? (ticks.length ? `Once each line of the checklist is true, this answers them all${recommended ? ", with the recommended choice for the other questions" : ""}:` : recommended ? "Answer them all, with the recommended choice where there is one:" : "Answer them all:") : "Then run:");
    w(`  ${line}`);
    const fill = /<[^>]+>/.test(line);
    const pick = /=[a-z-]+\|/.test(line);
    if (fill || pick) w(`${fill ? "Put your own value in place of each <...>" : ""}${fill && pick ? ", and p" : pick ? "P" : ""}${pick ? "ick one of each a|b" : ""} first.`);
  } else {
    for (const t of out.text) w(t);
    for (const l of out.lines ?? []) w(`  ${l}`);
    for (const t of out.after ?? []) w(t);
    if (out.tail && out.tail.length) {
      w("Its last lines:");
      for (const l of out.tail.slice(-12)) w(`  ${l}`);
    }
    if (out.kind === "fix" || out.kind === "usage") {
      if (s.unkeptGiven().length) {
        secretLines(exportLines(s));
        w(`Then run: ${thenLine(s)}`);
      }
    }
  }
  if (out.report) w(inImage(s) ? imageReportLine(s, out.report) : `The report: ${pathToFileURL(out.report).href}`);
  const unused = [...s.answers.keys()].filter((k) => !s.used.has(k));
  if (unused.length) w(`These answers matched no question on this run: ${unused.join(", ")}.`);
}

function toOutcome(a: Action, status: boolean): Outcome {
  switch (a.kind) {
    case "run":
      return { exit: EXIT.pending, kind: "pending", text: [`Next: ${G.RUN_LABELS[a.run] || a.run}${a.unit ? ` (${a.unit.label})` : ""}. Run behold cold-start${status ? " without --status" : ""}.`], run: a.run, ...(a.unit ? { unit: a.unit.key } : {}) };
    case "pairs":
      return { exit: EXIT.pending, kind: "pending", text: [`Next: ${G.RUN_LABELS.pair} for ${a.units.map((u: Any) => u.label).join(", ")}. Run behold cold-start${status ? " without --status" : ""}.`], run: "pair" };
    case "hold":
      a.holds.forEach(readableHold);
      return { exit: EXIT.hold, kind: "hold", text: [a.holds[0]!.text], holds: a.holds, ...(a.note ? { note: a.note } : {}), ...(a.holds[0]!.unit ? { unit: a.holds[0]!.unit } : {}) };
    case "apply":
      return { exit: EXIT.apply, kind: "apply", text: a.text, command: a.command, ...(a.unit ? { unit: a.unit.key } : {}), ...(a.offer ? { offer: a.offer } : {}), ...(a.oldBackend ? { oldBackend: a.oldBackend } : {}), ...(a.aside ? { aside: true } : {}) };
    case "fix":
      return { exit: EXIT.fix, kind: "fix", text: a.text, ...(a.lines ? { lines: a.lines } : {}), ...(a.unit ? { unit: a.unit.key } : {}), ...(a.aside ? { aside: true } : {}), ...(a.chosen ? { chosen: true } : {}), ...(a.install ? { install: true } : {}) };
    case "failed":
      return { exit: EXIT.failed, kind: "failed", text: a.text, ...(a.lines ? { lines: a.lines } : {}), ...(a.tail ? { tail: a.tail } : {}), ...(a.run ? { run: a.run } : {}), ...(a.unit ? { unit: a.unit.key } : {}) };
    case "usage":
      return { exit: EXIT.usage, kind: "usage", text: a.text, ...(a.lines ? { lines: a.lines } : {}), ...(a.after ? { after: a.after } : {}), ...(a.need ? { need: a.need } : {}) };
    case "recovered":
      return { exit: EXIT.recovered, kind: "recovered", text: a.text, ...(a.after && a.after.length ? { after: a.after } : {}), ...(a.listings ? { listings: a.listings } : {}) };
  }
}

/** Each unit's plan inputs (its .tf and variables files) and its match (pairs file and report) as they are now, by unit key. */
function finishPrints(s: Session): Record<string, string> {
  return Object.fromEntries(
    (s.units() as Any[]).map((u) => {
      const dir = join(s.project, u.dir);
      let pairs = "";
      try {
        pairs = readFileSync(join(dir, u.deployment ? `${u.deployment}.pairs.jsonl` : "pairs.jsonl"), "utf8");
      } catch {
        // no pairs file
      }
      const h = createHash("sha256").update(planInputPrint(dir, u.deployment || "")).update("\0").update(pairs).update("\0").update(readPairsReport(s.cache, dir, u.dir, u.deployment || ""));
      return [String(u.key), h.digest("hex")];
    }),
  );
}

/** The kept end of a finished recovery, when every unit's plan inputs are as Done left them. */
function finishedOutcome(s: Session): Outcome | undefined {
  const f = s.kept.finished;
  if (!f) return undefined;
  const now = finishPrints(s);
  const keys = Object.keys(f.prints);
  if (!keys.length || keys.length !== Object.keys(now).length || keys.some((k) => now[k] !== f.prints[k])) return undefined;
  return { exit: f.exit, kind: "recovered", text: [...f.text], ...(f.head ? { head: f.head } : {}), ...(f.after ? { after: [...f.after] } : {}), ...(f.report && existsSync(f.report) ? { report: f.report } : {}), ...(f.listings ? { listings: f.listings } : {}) };
}

/** The command: answers its exit status. */
export async function runColdStartCli(argv: string[], io: ColdStartCliIO = defaultIO()): Promise<number> {
  const parsed = parseOptions(argv);
  if ("help" in parsed) {
    io.stdout(USAGE);
    return 0;
  }
  if ("usage" in parsed) {
    io.stderr(`behold cold-start: ${parsed.usage}\n\n${USAGE}`);
    return EXIT.usage;
  }
  const o = parsed.options;
  if (!existsSync(resolve(o.dir)) || !statSync(resolve(o.dir)).isDirectory()) {
    io.stderr(`behold cold-start: ${resolve(o.dir)} is not a directory.\n`);
    return EXIT.usage;
  }
  const s = new Session(o, io);
  // A person at a terminal, with nothing given that answers a question: the wizard. Progress goes to its live lines.
  const wiz = !!io.term && !o.plain && !o.json && !o.status && !o.undo && !o.answers.length;
  const plainErr = io.stderr;
  if (wiz) {
    s.wizard = true;
    s.live = new Live(io.term!, () => where(s));
    s.live.bell = !o.noBell;
    io.stderr = (t) => s.live!.feed(t);
  }
  // One terminal per recovery: a session that may run or write takes it; --status and --undo's list only read.
  const lockFile = join(s.cache, "session.json");
  const reads = o.status || (o.undo && !o.restore);
  if (!reads) {
    const c = claim(lockFile, wiz ? "wizard" : "plain", io.lock);
    if ("held" in c) {
      const line = heldWords(c.held);
      if (o.json) io.stdout(`${JSON.stringify({ version: JSON_VERSION, dir: s.project, status: "busy", exit: EXIT.busy, holder: { pid: c.held.pid, startedAt: c.held.startedAt, face: c.held.face }, text: [line] }, null, 2)}\n`);
      else (wiz ? plainErr : io.stdout)(`${line}\n`);
      return EXIT.busy;
    }
  }
  // A saved plan holds variable values in clear: one an earlier behold left in the cache goes now, and the ones this session holds go with it.
  dropCachedPlans(s.cache);
  try {
    return await afterClaim(s, o, io, wiz, plainErr);
  } finally {
    dropHeldPlans();
    // The reader's scratch project in the temp directory, when this run made it, goes the same way.
    dropScratchMadeHere();
    if (!reads) release(lockFile, io.lock);
  }
}

/** The session, once it holds the recovery. */
async function afterClaim(s: Session, o: Options, io: ColdStartCliIO, wiz: boolean, plainErr: (t: string) => void): Promise<number> {
  if (o.undo) {
    await s.refresh();
    if (o.restore) {
      for (const l of restoreCopies(s)) io.stdout(`${l}\n`);
      return 0;
    }
    for (const l of undoLines(s)) io.stdout(`${l}\n`);
    return 0;
  }
  const body = () => runBody(s, o, io, wiz);
  return wiz ? guarded(s, io, plainErr, body) : body();
}

/**
 * The wizard's way out, whatever ends it: the terminal given back (raw mode
 * off, cursor shown) and, below the last screen and never cleared after, why
 * it stopped and the line that goes on. An error nobody expected also names
 * the file that holds it in full, under behold's working files.
 */
async function guarded(s: Session, io: ColdStartCliIO, plainErr: (t: string) => void, body: () => Promise<number>): Promise<number> {
  const t = io.term!;
  let left = false;
  const leave = (lines: string[]) => {
    if (left) return;
    left = true;
    s.live?.stop();
    io.stderr = plainErr;
    t.close?.();
    if (lines.length) t.write(`\n${lines.join("\n")}\n`);
  };
  const fatal = (e: unknown): number => {
    const log = errorLog(s, e);
    const why = e instanceof Error ? e.message : String(e);
    leave([`behold stopped: ${why.split("\n")[0]}`, ...(log ? [`The full error is in ${log}.`] : []), `Everything so far is kept. ${goOnLine(s)}`]);
    return EXIT.failed;
  };
  // Scoped to the wizard: an error thrown outside its await chain, or an interrupt sent to the process (raw mode reads Ctrl-C as a key).
  const onError = (e: unknown) => {
    fatal(e);
    process.exitCode = EXIT.failed;
    setImmediate(() => process.exit(EXIT.failed));
  };
  const onInt = () => {
    // A run in progress has its own handler: it cancels the runs and stops in order.
    if (process.listenerCount("SIGINT") > 1) return;
    leave(["Stopped by an interrupt.", `Everything so far is kept. ${goOnLine(s)}`]);
    setImmediate(() => process.exit(130));
  };
  process.on("uncaughtException", onError);
  process.on("unhandledRejection", onError);
  process.on("SIGINT", onInt);
  try {
    const code = await body();
    leave([]);
    return code;
  } catch (e) {
    return fatal(e);
  } finally {
    process.removeListener("uncaughtException", onError);
    process.removeListener("unhandledRejection", onError);
    process.removeListener("SIGINT", onInt);
    leave([]);
  }
}

/** The full text of an error the wizard did not expect, kept under behold's working files. Answers its path, or "" when it could not be written. */
function errorLog(s: Session, e: unknown): string {
  try {
    const dir = join(s.cache, "errors");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `${new Date(s.now()).toISOString().replace(/[:.]/g, "-")}.log`);
    writeFileSync(file, `${e instanceof Error ? e.stack || e.message : String(e)}\n`, { mode: 0o600 });
    return file;
  } catch {
    return "";
  }
}

async function runBody(s: Session, o: Options, io: ColdStartCliIO, wiz: boolean): Promise<number> {
  await s.takeShared();
  const said = s.takeFlags();
  for (const t of said) io.stderr(`${t}\n`);
  s.save();
  await s.refresh();
  // A secret kept live by an ignore of its argument: runs pass it empty, on every run of this command.
  for (const n of [...(s.kept.keptLive ?? []), ...Object.keys(s.kept.without ?? {})]) if (s.memory[n] === undefined && s.secrets()[n] === undefined) s.memory[n] = "";
  // A start that gives nothing new (no answer, value, file, log or ending) after a finished recovery whose folders' code is as Done left it:
  // Done again, as it was said, with no plan, engine run or listing. Plan prints made with answers match no later process, so they are not asked.
  const givesNothing = !o.answers.length && !Object.keys(o.vars).length && !o.varFiles.length && !o.logs.length && !o.ending && !said.length;
  const kept = o.status || givesNothing ? finishedOutcome(s) : undefined;
  // Values read back from the cloud are read again on each run of this command: they are never kept.
  if (!o.status && !kept) {
    for (const [name, dir] of Object.entries(s.kept.readBack)) {
      if (s.secrets()[name] !== undefined) continue;
      const unit = s.units().find((u: Any) => u.dir === dir) || null;
      const res = await s.post("/api/cold-start/read-value", { root: dir, variable: name, inputs: s.inputs(unit) });
      if (res.status === 200 && typeof res.body.value === "string") s.memory[name] = res.body.value;
    }
    // Secrets read back from a live text: the choice stands, so the read is done again.
    for (const [name, x] of Object.entries(s.kept.siteRead ?? {})) {
      if (s.secrets()[name] !== undefined || !siteReadNeeded(s, x)) continue;
      const v = await readSite(s, x.dir, x.address, x.deployment);
      if (v !== undefined) s.memory[name] = v;
    }
  }
  /** One pass: decide and run until a stop is left for a person. */
  const drive = async (): Promise<Outcome> => {
    // After a finished recovery: Done's own result, while no folder's code moved since.
    const fin = o.status || givesNothing ? finishedOutcome(s) : undefined;
    if (fin) return fin;
    let stop = false;
    const onInt = () => {
      stop = true;
    };
    // A signal already taken still stops; a key from an earlier screen does not.
    s.stopAsked = !!(s.stopCause && s.stopCause.signal);
    if (!s.stopAsked) s.stopCause = undefined;
    process.once("SIGINT", onInt);
    let out: Outcome | undefined;
    try {
      for (let pass = 0; pass < 400 && !stop && !s.stopAsked; pass++) {
        const a = await decide(s);
        if ((a.kind === "run" && a.run !== "list" && a.run !== "relist" && a.run !== "install") || a.kind === "pairs") {
          const m = missingValues(s);
          if (m && m.kind === "hold") {
            if (o.status) {
              out = toOutcome(m, true);
              break;
            }
            const res = await answerHolds(s, m.holds);
            if (res) {
              out = res;
              break;
            }
            continue;
          }
        }
        if (a.kind === "run") {
          if (o.status) {
            out = toOutcome(a, true);
            break;
          }
          if (a.run === "logpairs") {
            const extra = a.extra ?? {};
            const r = await s.run("logpairs", a.unit, extra);
            // A log is read once it was read: a failed read is read again on the next run.
            if ("record" in r && r.record.state === "succeeded") {
              s.kept.logsRead[a.unit.key] = [...(s.kept.logsRead[a.unit.key] || []), extra.log!];
              s.save();
            }
            if ("record" in r && r.record.state !== "succeeded") {
              out = toOutcome(failedAction(s, "logpairs", r.record, a.unit), false);
              break;
            }
            if ("record" in r) await s.run("pair", a.unit);
            continue;
          }
          const r = await s.run(a.run, a.unit ?? null, a.extra);
          if ("error" in r) {
            out = { exit: EXIT.failed, kind: "failed", text: [r.error] };
            break;
          }
          if ("check" in r) {
            const fail = (r.check.checks || []).find((c: Any) => c.status === "fail");
            if (!fail) continue;
            if (fail.key === "busy") {
              // Another command's run on this repository: wait for it without counting the wait as a pass.
              if (/, running in /.test(fail.text)) {
                if (s.waitSaid !== fail.text) io.stderr(`${fail.text} Waiting for it.\n`);
                s.waitSaid = fail.text;
                pass--;
              }
              await new Promise((d) => setTimeout(d, io.pollMs ?? 250));
              continue;
            }
            // The twelve-digit account question is AWS's: another cloud's estate is never asked it.
            if (fail.field === "account" && usesAws(s)) {
              out = { exit: EXIT.usage, kind: "usage", text: [fail.text, fail.fix].filter(Boolean), need: { what: "account", account: String(fail.account || "") } };
              break;
            }
            if (fail.run && fail.run !== a.run && !s.tried.has(fail.run + (COLD_START_RUN_TABLE[fail.run as RunId].perRoot && a.unit ? `@${a.unit.key}` : ""))) {
              const rr = await s.run(fail.run, COLD_START_RUN_TABLE[fail.run as RunId].perRoot ? a.unit ?? null : null);
              if ("record" in rr && rr.record.state !== "succeeded") {
                out = toOutcome(failedAction(s, fail.run, rr.record, a.unit ?? null), false);
                break;
              }
              // The run that waited on it never ran: it is untried, so its step runs it now rather than stop on a run with no record.
              if ("record" in rr) s.tried.delete(a.unit ? `${a.run}@${a.unit.key}` : (a as Any).family ? `${a.run}:${(a as Any).family}` : a.run);
              continue;
            }
            if (fail.key === "hand-imports" && fail.pairs) {
              const h: Hold = {
                code: `hand-imports.${a.unit.key}`,
                unit: a.unit.key,
                text: fail.text,
                detail: fail.pairs.map((x: Any) => `${x.address} = ${x.id}`),
                choices: [{ value: "add", text: "Add them as matches" }],
                flag: answerFlag(`hand-imports.${a.unit.key}`, "add"), recommend: "add",
                apply: async (choice) => {
                  if (choice !== "add") return `${choice} is not a choice here: add.`;
                  for (const x of fail.pairs) {
                    const res = await s.post("/api/cold-start/pair-line", { root: a.unit.dir, line: x.line, ...(a.unit.deployment ? { deployment: a.unit.deployment } : {}) });
                    if (res.status !== 200) return res.body.error || "A line was refused.";
                  }
                  await s.refresh(true);
                  return undefined;
                },
              };
              const res = await answerHolds(s, [h]);
              if (res) {
                out = res;
                break;
              }
              continue;
            }
            out = { exit: fail.field ? EXIT.usage : EXIT.fix, kind: fail.field ? "usage" : "fix", text: [fail.text, fail.fix].filter(Boolean), ...(a.unit ? { unit: a.unit.key } : {}) };
            break;
          }
          continue;
        }
        if (a.kind === "pairs") {
          if (o.status) {
            out = toOutcome(a, true);
            break;
          }
          await runPairs(s, a.units);
          await s.refresh(true);
          continue;
        }
        if (a.kind === "hold") {
          if (o.status) {
            out = toOutcome(a, true);
            break;
          }
          const res = await answerHolds(s, a.holds, a.note);
          if (res) {
            out = res;
            break;
          }
          continue;
        }
        out = toOutcome(a, o.status);
        break;
      }
    } finally {
      process.removeListener("SIGINT", onInt);
    }
    if ((stop || s.stopAsked) && !out) {
      for (const k of (await s.get("/api/cold-start/runs"))?.actives ?? []) {
        const [run, unit = ""] = String(k).split("@");
        const [root, deployment = ""] = unit.split("#");
        await s.post("/api/cold-start/cancel", { run, ...(unit ? { root, ...(deployment ? { deployment } : {}) } : {}) }).catch(() => undefined);
      }
      out = { exit: EXIT.failed, kind: "failed", stopped: true, text: ["Stopped. Every run it had started was cancelled. Run behold cold-start again to go on."] };
    }
    out ??= { exit: EXIT.failed, kind: "failed", text: ["The guide went round without moving on. Run behold cold-start again."] };
    if (out.kind === "recovered") {
      const c = await stateCounts(s);
      // One rule for the headline, the exit status and --status --json: a recovery that exits 0 is "Recovered." first,
      // with the count and any change it did not make after it in the same line; "Not finished." and "Not proven." exit 5.
      const more = c.word.startsWith("Recovered. ") ? c.word.slice("Recovered. ".length) : "";
      if (more) out.head = ["Recovered.", ...c.lines, more].join(" ");
      else {
        out.text.unshift(...c.lines);
        if (c.word && c.word !== "Recovered.") out.head = c.word;
      }
      // A report that says the recovery is not finished never ends with exit 0.
      if (/^Not (finished|proven)\b/.test(c.word)) out.exit = EXIT.fix;
    }
    if (out.kind === "recovered") {
      const g = await generateOffers(s);
      out.text.push(...g.offers);
      const git = await s.get("/api/cold-start/git").catch(() => null);
      const left = git && Array.isArray(git.changes) ? leftFilesLine(git.changes, (s.F.written as Any[]) || []) : "";
      if (left) out.text.push(left);
      // The applied imports files among them: the report's words for them (importsDeleteLine), one line.
      const imports = git && Array.isArray(git.changes) ? G.importsDeleteLine((G.newFilesLeft(git.changes, (s.F.written as Any[]) || [], RECORD_DIR) as { files: string[] }).files) : "";
      if (imports) out.text.push(imports);
      out.text.push(...lockRewriteLines((s.F.written as Any[]) || [], !!(git && git.repo), (dir) => G.folderLabel(dir, s.F)));
      out.after = [...(out.after ?? []), ...g.rest];
    }
    if (out.kind === "recovered" && !o.status) {
      try {
        const report = await (io.report ?? exportReport)(s.project, join(s.cache, "report"), s.state.choice === "stateless" ? "stateless" : "state", valueRows(s), checkFirstLines(s));
        out.report = report;
      } catch (e) {
        out.text.push(`The report could not be written: ${(e as Error).message}`);
      }
    } else if (out.kind === "recovered") {
      const report = join(s.cache, "report", "cold-start.html");
      if (existsSync(report)) out.report = report;
    }
    // A finished recovery is kept as Done said it: a later --status says the same until the code changes.
    if (out.kind === "recovered" && !o.status) {
      s.kept.finished = { prints: finishPrints(s), exit: out.exit, text: out.text, ...(out.head ? { head: out.head } : {}), ...(out.after ? { after: out.after } : {}), ...(out.report ? { report: out.report } : {}), ...(out.listings ? { listings: out.listings } : {}) };
      s.save();
    } else if (!o.status && s.kept.finished && out.kind !== "recovered") {
      delete s.kept.finished;
      s.save();
    }
    return out;
  };
  if (wiz) return await wizard(s, io.term!, drive);
  const out = await drive();
  await s.share();
  await s.tell(out);
  if (o.json) io.stdout(`${JSON.stringify(statusDocument(s, out, !o.status), null, 2)}\n`);
  else printPerson(s, out);
  await s.offer(out);
  return out.exit;
}

/**
 * Up to four matches at once, as the panel's "Match every one": a folder's
 * deployments one after another, as they share the folder's .terraform and
 * the engine's data in it. Each prints its count as it finishes.
 */
async function runPairs(s: Session, units: Unit[]): Promise<void> {
  s.say(s.estimate("pair", units));
  const queue = [...units];
  const busy = new Set<string>();
  const worker = async () => {
    for (;;) {
      const i = queue.findIndex((u) => !busy.has(u.dir));
      if (i < 0) {
        if (!queue.length) return;
        await new Promise((d) => setTimeout(d, s.io.pollMs ?? 250));
        continue;
      }
      const [u] = queue.splice(i, 1);
      busy.add(u.dir);
      try {
        const r = await s.run("pair", u, {}, false);
        if (!("check" in r)) {
          const rep = (() => {
            try {
              return JSON.parse(readPairsReport(s.cache, join(s.project, u.dir), u.dir, u.deployment || ""));
            } catch {
              return null;
            }
          })();
          const c = (rep && rep.counts) || null;
          // The engine's own count of declared resources with a pairs line: paired, and kept from the file.
          // A reader whose upstream is not back: its open matches wait for that folder, and the line says so rather than a count of what it could not match yet.
          const waits = c && typeof c.declared === "number" && c.paired + (Number(c.kept) || 0) < c.declared ? upstreamWait(s, u) : "";
          if (waits) s.io.stderr(`${waits}\n`);
          else if (c && typeof c.declared === "number" && typeof c.paired === "number") s.io.stderr(`matched ${u.label}: ${c.paired + (Number(c.kept) || 0)} of ${c.declared}\n`);
          // Ids read from a log with no check against the type's import format: said, a count line when several.
          const loose = G.unprovenLogged(rep);
          if (loose.length) s.io.stderr(`${[G.unprovenLine(loose), ...(loose.length > 1 ? loose.map((x: Any) => `  ${x.address}: ${x.id} (${x.from})`) : [])].join("\n")}\n`);
        }
        // Refused because another run holds the folder: try it again later in this pass.
        if ("check" in r && (r.check.checks || []).some((c: Any) => c.key === "busy")) {
          s.tried.delete(`pair@${u.key}`);
          queue.push(u);
          await new Promise((d) => setTimeout(d, s.io.pollMs ?? 250));
        }
      } finally {
        busy.delete(u.dir);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, units.length) }, worker));
}

/** Match again, once, every folder a hand match was added to in this pass. */
async function flushPairs(s: Session): Promise<void> {
  if (!s.dirty.size) return;
  const units = [...s.dirty.values()];
  s.dirty.clear();
  s.io.stderr(`Matching ${units.map((u: Any) => u.label).join(", ")} again to count the new matches.\n`);
  for (const u of units) s.tried.delete(`pair@${u.key}`);
  await runPairs(s, units);
  await s.refresh(true);
}

/**
 * The folder a hold is about, with a print of the code its next dry run or
 * plan reads (every .tf and variables file, behold's own included). Undefined
 * for a hold of no folder.
 */
function holdFolder(s: Session, h: Hold): { dir: string; print: string } | undefined {
  if (!h.unit) return undefined;
  const u = ([...s.units(), ...s.waitingUnits] as Any[]).find((x) => x.key === h.unit || x.dir === h.unit);
  if (!u) return undefined;
  const dir = join(s.project, String(u.dir));
  const hash = createHash("sha256");
  for (const f of planInputFiles(dir)) {
    let text = "";
    try {
      text = readFileSync(join(dir, f), "utf8");
    } catch {
      text = "";
    }
    hash.update(f).update("\0").update(text).update("\0");
  }
  return { dir: String(u.dir), print: hash.digest("hex") };
}

/** Mark questions as worked out from a folder's dry run or plan. */
function planBuilt(holds: Hold[]): Hold[] {
  for (const h of holds) h.fromPlan = true;
  return holds;
}

/**
 * Questions answered one after another from one stop were all worked out
 * from the dry run or plan that stop read. Once an answer writes to a
 * folder's code, every later question of that folder is of a plan that no
 * longer holds: it is dropped, and the folder's dry run or plan runs again
 * (its record is of other code: codeStale) before anything more is asked of it.
 */
class EditedFolders {
  private readonly dirs = new Set<string>();
  constructor(private readonly s: Session) {}
  /** Apply one answer, noting the folder when the answer changed its code. */
  async apply(h: Hold, run: () => Promise<string | undefined>): Promise<string | undefined> {
    const before = holdFolder(this.s, h);
    const err = await run();
    const after = before ? holdFolder(this.s, h) : undefined;
    if (before && after && after.print !== before.print) this.dirs.add(before.dir);
    return err;
  }
  /** Whether a question was worked out from a dry run or plan made before an edit to its folder's code. */
  stale(h: Hold): boolean {
    if (!this.dirs.size || !h.fromPlan) return false;
    const f = holdFolder(this.s, h);
    return !!f && this.dirs.has(f.dir);
  }
}

/**
 * Answer holds from the flags, else ask on a terminal; answers an outcome
 * when one is left for a person. Every hold with an answer is answered,
 * whatever its place in the list; a folder with new matches is matched again
 * once, after them all.
 */
async function answerHolds(s: Session, holds: Hold[], note?: string[]): Promise<Outcome | undefined> {
  holds = holds.map(readableHold);
  let moved = false;
  const left: Hold[] = [];
  const edited = new EditedFolders(s);
  for (const h of holds) {
    // A question of a folder whose code an earlier answer changed: its answer waits for the folder's next dry run or plan.
    if (edited.stale(h)) continue;
    // A value given with --var answers its hold.
    const m = /^value\.(?:.+\.)?([^.]+)$/.exec(h.code);
    let choice = s.answers.get(h.code);
    if (choice === undefined && m && s.o.vars[m[1]!] !== undefined) choice = s.o.vars[m[1]!];
    if (choice === undefined) {
      left.push(h);
      continue;
    }
    s.used.add(h.code);
    s.answers.delete(h.code);
    const err = await edited.apply(h, async () => (h.apply ? await h.apply(choice) : undefined));
    s.record(h.code, choice === "read" || !(h.secret || m) ? choice : "<value>", "flag");
    if (err && s.halt) {
      const a = s.halt;
      s.halt = undefined;
      await flushPairs(s);
      return toOutcome(a, false);
    }
    if (err) {
      await flushPairs(s);
      return { exit: EXIT.hold, kind: "hold", text: [`The answer to ${h.code}: ${err}`], holds: [h], ...(h.unit ? { unit: h.unit } : {}) };
    }
    moved = true;
  }
  await flushPairs(s);
  // Something moved: the guide decides again from where things stand now.
  if (moved) {
    await s.share();
    return undefined;
  }
  if (!left.length) return undefined;
  if (s.wizard) return wizardHolds(s, left, note);
  return toOutcome({ kind: "hold", holds: left, ...(note ? { note } : {}) }, false);
}


// ---------------------------------------------------------------------------
// The wizard: one process, one question per screen (src/cold-start-wizard.ts
// draws them). Every screen is built from the stop's own data.
// ---------------------------------------------------------------------------

/** Where the recovery stands, for the header: steps, and folders in state. Read at most once a second while work runs. */
function where(s: Session): Where & { inState: { done: number; total: number } } {
  const now = Date.now();
  if (s.whereCache && now - s.whereCache.at < 1000 && s.whereCache.step === s.atStep) return s.whereCache.v;
  const F = { ...s.F, cut: s.state.cut };
  // The view's own step facts (doneIds), read in step order: a step is done only when every step before it is.
  const ids: string[] = s.F.files ? G.doneIds(s.state, F) : [];
  let before = true;
  const steps = (G.COLD_START_STEPS as Any[]).map((x) => {
    before = before && ids.includes(x.id);
    return { label: x.label, done: before };
  });
  let rows: FolderRow[] = [];
  try {
    rows = folderRows(s);
  } catch {
    rows = [];
  }
  const done = rows.filter((r) => r.done).length;
  // The folders that wait are rows too: held back, or set aside by a skip or by the person.
  const total = rows.length;
  // Done is reached only when no folder waits but one the person set aside.
  const open = s.held.some((h) => !(s.kept.heldAside ?? {})[h.dir]);
  if (open && steps.length) steps[steps.length - 1] = { ...steps[steps.length - 1]!, done: false };
  // A question on screen: its own step is the current one, every step before it done, every step after it to come.
  const at = s.atStep ? (G.COLD_START_STEPS as Any[]).findIndex((x) => x.id === s.atStep) : -1;
  // Done keeps its own mark: filled once the recovery is through.
  if (at >= 0) for (let i = 0; i < steps.length; i++) steps[i] = { ...steps[i]!, done: i < at || (i === at && s.atStep === "done" && steps[i]!.done) };
  const noun = [...s.units(), ...s.waitingUnits].some((u: Unit) => u.deployment) ? "deployment" : "folder";
  const v = { steps, noun, folders: { done, total }, inState: { done, total } };
  s.whereCache = { at: now, ...(s.atStep ? { step: s.atStep } : {}), v };
  return v;
}

/**
 * behold's view on `v`: the serve of this repository, the one running or one
 * the wizard starts and stops at its end, opened at the step and the unit the
 * screen is about. With no browser here, the address is printed.
 */
async function openBehold(s: Session, unit = ""): Promise<string> {
  const step = s.step();
  const hash = (coldStartHash(step, unit) as string) || (coldStartHash(step, "") as string);
  const open = canOpenBrowser(s.io.env, s.io.platform ?? process.platform);
  const r = await (s.io.openPage ?? openPage)(s.project, hash, { open });
  if ("error" in r) return `behold could not start: ${r.error}`;
  if (r.started && !s.beholdPid) s.beholdPid = r.pid;
  const base = r.url.replace(/\/#.*$/, "");
  const first = !s.beholdSaid;
  s.beholdSaid = true;
  if (inImage(s)) return `Open ${r.url.replace(/^(https?:\/\/)[^/:]+:\d+/, `$1127.0.0.1:${IMAGE_PORT}`)} in a browser while the container runs.`;
  if (!open) return `Open ${r.url} in a browser on this computer.`;
  return first ? `behold is at ${base}.` : "Opened behold.";
}

/** The `v` key and the hint for one screen: a hint shows once per run. The first screen after Match has results names the folders view. */
function beholdKey(s: Session, unit = "", hint = ""): { b?: () => Promise<string>; hint?: string } {
  const once = (h: string): string | undefined => {
    if (!h || s.hints.has(h)) return undefined;
    s.hints.add(h);
    return h;
  };
  const matched = s.units().some((u: Any) => (s.rec("pair", u) || {}).state === "succeeded");
  // In the image, behold is offered where the published port reaches its serve.
  if (!s.serveReachable) return {};
  const shown = once(hint) ?? (matched ? once("See the folders and what reads what: [v]") : undefined);
  return { b: () => openBehold(s, unit), ...(shown ? { hint: shown } : {}) };
}

/** How the wizard's prose names the command: behold, whatever path started it. The exact form is only in the resume line. */
let wizInvoked = "";

/** A line of the plain output, for a screen: no "run behold cold-start again", which the wizard does itself. */
/**
 * The panel's words for a fix that needs a new process ("restart behold"),
 * as the terminal says them: this command is the process, so it is run again.
 */
export function terminalWords(line: string): string {
  return line
    .replace(/\bThen restart behold\b/g, "Then run behold cold-start again")
    .replace(/\bthen restart behold\b/g, "then run behold cold-start again")
    .replace(/\bthen restart it\./g, "then run behold cold-start again.");
}

export function wizWords(line: string): string {
  return stepWords(terminalWords(wizInvoked && wizInvoked !== "behold" ? line.split(`${wizInvoked} cold-start`).join("behold cold-start") : line))
    // The wizard checks again on Enter: a clause that says to run the command again goes, with its comma.
    .replace(/,\s*then run (?:behold cold-start|it) again([^.]*)\./g, "$1.")
    // "Fix X and run it again." keeps "Fix X.": the clause goes with its "and".
    .replace(/\s+and\s+run (?:behold cold-start|it) again[^.]*\./g, ".")
    .replace(/\s*(?:Then )?[Rr]un (?:behold cold-start|it) again[^.]*\./g, "")
    .replace(/\s*Then run behold cold-start[^.]*\./g, "")
    .trim();
}

/** The words for the key that stopped a screen. */
const STOP_KEYS: Record<string, string> = { q: "you pressed q.", "ctrl-c": "you pressed Ctrl-C.", esc: "you pressed Esc to go back.", empty: "you left the answer empty to go back." };

/** What stopped the wizard, in one line: never a bare "Stopped.". */
export function stopLine(s: { stopCause?: { key?: string; signal?: string } }, t: { closed?: string; stopKey?: string }, out: { kind: string; text: string[]; stopped?: boolean }): string {
  const c = s.stopCause;
  if (c && c.signal) return `Stopped by a signal (${c.signal}).`;
  if (t.closed) return "Stopped: the terminal closed.";
  if (c && c.key && STOP_KEYS[c.key]) return `Stopped: ${STOP_KEYS[c.key]}`;
  if (!out.stopped && (out.kind === "failed" || out.kind === "fix" || out.kind === "usage")) return `Stopped: ${firstSentence(wizWords(out.text[0] ?? ""))[0]}`;
  if (t.stopKey && STOP_KEYS[t.stopKey]) return `Stopped: ${STOP_KEYS[t.stopKey]}`;
  return "Stopped: the screen took no answer.";
}

/** The resume line, said when the person stops. */
function stopped(s: Session, t: Term, out: Outcome, pressed = ""): number {
  s.live?.stop();
  // A key pressed on a screen that names something to fix: the key is the stop, the blocker follows it.
  if (pressed && (out.kind === "fix" || out.kind === "failed" || out.kind === "usage")) {
    const blocker = firstSentence(wizWords(out.text[0] ?? ""))[0];
    t.write(`\nStopped: ${pressed}\n${blocker ? `Still to do: ${blocker}\n` : ""}Everything so far is kept. ${goOnLine(s)}\n`);
    return EXIT.hold;
  }
  t.write(`\n${stopLine(s, t, out)}\nEverything so far is kept. ${goOnLine(s)}\n`);
  return out.exit;
}

/** The value a placeholder choice or flag asks for: `id:<import id>` asks "import id". */
const placeholder = (v: string): string | undefined => /<([^>]+)>/.exec(v)?.[1];

/** A hold's question in one sentence, and the rest of its words for `?`. */
function holdWords(h: Hold): { question: string; help: string[] } {
  if (h.screen) return { question: h.screen.ask, help: [h.text, ...(h.detail ?? [])].map(wizWords).filter(Boolean) };
  const [q, rest] = firstSentence(wizWords(h.text));
  const help = rest ? [rest] : [];
  return { question: q, help };
}

/** The lines a hold's screen shows: its screen body when it has its own words, else its detail. */
const shownDetail = (h: Hold): string[] | undefined => (h.screen ? h.screen.body : h.detail);

/** A hold that is an edit: a diff and one choice that writes it. */
const isEdit = (h: Hold): boolean => isDiff(shownDetail(h)) && h.choices.length === 1;

/** askValue's answer when q alone was typed at a typed-yes prompt: the person stops. */
const QUIT_TYPED = "\u0000quit";

/** The [?] hint for an old state file, on the first screen only. */
export const FROM_HINT = "I have an old state file: run behold cold-start again with --from <file.tfstate>. behold reads matches from it.";

/** A screen's [?] lines: the session's first screen also names --from, once, unless a log or state was given or a folder is recovered already. */
function firstHelp(s: Session, help: string[]): string[] {
  const out = !s.fromHinted && !s.kept.logs.length && where(s).folders.done === 0 ? [...help, FROM_HINT] : help;
  s.fromHinted = true;
  return out;
}

/** A hold's detail as screen lines: a diff coloured, other lines as they are. */
function holdBody(t: Term, h: Hold): string[] {
  const d = (shownDetail(h) ?? []).map(wizWords).filter(Boolean);
  return d.length ? (isDiff(shownDetail(h)) ? diffLines(t, d) : d.map((l) => (/^[+-]/.test(l) ? diffLines(t, [l])[0]! : `  ${l}`))) : [];
}

/** What a value prompt says above its line: where the value lives, from the hold's detail. Its own echo-off line says the rest. */
export function valueDetail(h: Pick<Hold, "detail" | "secret">): string[] {
  return h.secret ? (h.detail ?? []).filter((l) => l && !/kept in memory only/.test(l)) : [];
}

/** Ask for a value: its name from the flag, echo off for a secret. Answers undefined to go back. */
async function askValue(s: Session, t: Term, h: Hold, question: string, prefix = ""): Promise<string | undefined> {
  const name = /(?:--var '?|^export TF_VAR_)([A-Za-z_][A-Za-z0-9_]*)=/.exec(h.flag)?.[1];
  const what = placeholder(prefix || h.flag) ?? "value";
  // A typed yes is never "q": q alone stops, as on every other screen.
  const yesPrompt = /^type /.test(what);
  const v = await typed(t, where(s), { question, prompt: h.screen ? "> " : `${name ?? what}: `, secret: !!h.secret, body: [...valueDetail(h).map((l) => `  ${wizWords(l)}`), ...(h.note ? [`  ${wizWords(h.note)}`] : []), ...(h.secret ? [dim(t, "It is read with echo off, kept in memory only, and never printed.")] : []), ...(h.screen && h.screen.typeHint ? [dim(t, h.screen.typeHint)] : []), ...(prefix && h.screen ? [dim(t, `${/^type /.test(what) ? what.replace(/^t/, "T") : `Type ${what}`}.`)] : [])] });
  // A value typed with echo off is masked in run output from here on.
  if (v !== undefined && h.secret && name && !s.kept.secretNames.includes(name)) s.kept.secretNames.push(name);
  if (v === undefined) return undefined;
  if (yesPrompt && v === "q") return QUIT_TYPED;
  return prefix ? prefix.replace(/<[^>]+>/, v) : v;
}

/**
 * One hold on one screen, by its shape: a diff to write, one choice to
 * confirm, several to pick from, or a value to type. Answers the choice,
 * "skip", "quit", or "all" (yes to every edit of its kind in this stop).
 */
async function holdScreen(s: Session, t: Term, h: Hold, ctx: { same: number; top: string[]; note: string; others: string[] }): Promise<string> {
  const { question, help: own } = holdWords(h);
  const help = firstHelp(s, own);
  const body = holdBody(t, h);
  // A match question is Match's, whichever decision asks it (a would-create's "match it now" comes back to it).
  const was = s.atStep;
  if (/^match\./.test(h.code)) s.atStep = "pair";
  const w = where(s);
  s.atStep = was;
  const bk = beholdKey(s, h.unit ?? "", /^match\./.test(h.code) ? "[v] shows this folder's candidates" : "");
  // A value with no choices beside it is typed at once; Esc there opens its screen, where [s] does more than skip.
  let screenFirst = h.choices.length > 0;
  for (;;) {
    // A value to type, with or without choices beside it.
    if (h.free) {
      const options = [...h.choices.map((c) => ({ label: c.label || c.text || c.value, value: c.value, ...(c.source ? { source: c.source } : {}) })), { label: h.screen && h.screen.typeLabel ? h.screen.typeLabel : h.secret ? "Type it (echo off)" : "Type it", value: "\u0000type" }];
      const open = !!(h.screen && h.screen.noDefault);
      // A question whose [s] does more than skip is a screen of its own first, so the key is there to press.
      const pick = screenFirst ? await menu(t, w, { question, body, options, keys: [{ key: "s", label: h.skipAs ? h.skipAs.label : "skip", value: "skip" }], help, top: ctx.top, note: ctx.note, noDefault: open, ...bk }) : "\u0000type";
      if (pick === "quit" || pick === "skip") return pick;
      if (pick !== "\u0000type") return pick;
      const v = await askValue(s, t, h, question);
      if (v === undefined) {
        if (!h.choices.length && !h.skipAs) return "skip";
        screenFirst = true;
        continue;
      }
      return v;
    }
    const choices = [...h.choices].sort((a, b) => Number(b.value === h.recommend) - Number(a.value === h.recommend));
    // An edit: its diff, then yes or skip.
    if (isEdit(h)) {
      const keys: MenuKey[] = [{ key: "enter", label: "yes", value: choices[0]!.value }, { key: "s", label: "skip", value: "skip" }];
      if (h.screen && h.screen.allLabel) keys.push({ key: "a", label: h.screen.allLabel, value: "\u0000always" });
      else if (ctx.same > 1) keys.push({ key: "a", label: `yes to all ${ctx.same}`, value: "\u0000all" }, { key: "l", label: "list the folders", value: "\u0000list" });
      const pick = await menu(t, w, { question: /\?$/.test(question) ? question : `${question} Write this edit?`, body, keys, help, top: ctx.top, note: ctx.note, ...bk });
      if (pick === "\u0000always") return "always";
      if (pick === "\u0000list") {
        ctx.note = ctx.others.join("\n");
        continue;
      }
      return pick === "\u0000all" ? "all" : pick;
    }
    // One choice: confirm it.
    if (choices.length === 1) {
      const c = choices[0]!;
      const pick = await menu(t, w, { question, body, keys: [{ key: "enter", label: c.label || (c.text ? c.text.replace(/ \(recommended\)$/, "") : "yes"), value: c.value }, { key: "s", label: "skip", value: "skip" }], help, top: ctx.top, note: ctx.note, ...bk });
      if (pick === c.value && placeholder(c.value)) {
        const v = await askValue(s, t, h, question, c.value);
        if (v === undefined) continue;
        return v;
      }
      return pick;
    }
    // Several: pick one, the recommended one first and marked.
    const rec = (c: Hold["choices"][number], l: string) => `${l}${c.value === h.recommend && !/recommended/.test(l) ? " (recommended)" : ""}`;
    const options = choices.map((c) => ({ label: rec(c, c.label || c.text || c.value), value: c.value, ...(c.source ? { source: c.source } : {}) }));
    // A question with nothing preselected has no skip either: only an answer goes on.
    const open = !!(h.screen && h.screen.noDefault);
    const allKey: MenuKey[] = h.screen && h.screen.allLabel && ctx.same > 1 ? [{ key: "a", label: `${h.screen.allLabel} (${ctx.same})`, value: "\u0000all" }] : [];
    const pick = await menu(t, w, { question, body, options, keys: [...(open ? [] : [{ key: "s", label: "skip", value: "skip" }]), ...allKey], help: open ? [] : help, top: ctx.top, note: ctx.note, noDefault: open, ...bk });
    if (pick === "\u0000all") return "all";
    if (pick !== "quit" && pick !== "skip" && placeholder(pick)) {
      const v = await askValue(s, t, h, question, pick);
      if (v === undefined) continue;
      if (v === QUIT_TYPED) {
        t.stopKey = "q";
        return "quit";
      }
      return v;
    }
    return pick;
  }
}

/** A stop's holds, one screen each; a checklist as one screen. Answers an outcome when nothing moved or the person stopped. */
async function wizardHolds(s: Session, holds: Hold[], note?: string[]): Promise<Outcome | undefined> {
  const t = s.io.term!;
  // The screens take the terminal; the live lines come back once the answers are in.
  s.live?.pause();
  const main = holds.filter((h) => !h.alt);
  const alts = holds.filter((h) => h.alt);
  let moved = false;
  let skipped = 0;
  const skippedHolds: Hold[] = [];
  const all = new Set<string>();
  const family = (h: Hold) => h.code.split(".")[0]!;
  const given = new Map<string, string>();
  const edited = new EditedFolders(s);
  const apply = async (h: Hold, v: string): Promise<string | undefined> => {
    const err = await edited.apply(h, async () => (h.apply ? await h.apply(v) : undefined));
    if (!err && /^value\./.test(h.code) && !h.secret) given.set(h.code.split(".").pop()!, v);
    if (!err) {
      s.record(h.code, h.secret || /^value\./.test(h.code) ? "<value>" : v, "terminal");
      moved = true;
    }
    return err;
  };
  const quit = (): Outcome => ({ exit: EXIT.hold, kind: "hold", text: [main[0] ? main[0].text : "Stopped."], holds: main, quit: true });
  const ask = async (list: Hold[]): Promise<Outcome | undefined> => {
    for (let i = 0; i < list.length; i++) {
      const h = list[i]!;
      // Worked out from a dry run or plan made before an answer edited its folder's code: dropped, and asked again from the fresh one.
      if (edited.stale(h)) continue;
      // A variable answered at one folder is the answer at the next: runs get one value per name.
      const vname = /^value\./.test(h.code) && !h.secret ? h.code.split(".").pop()! : "";
      if (vname && given.has(vname)) {
        await apply(h, given.get(vname)!);
        continue;
      }
      if (h.tick) {
        const ticks = list.filter((x) => x.tick);
        if (h !== ticks[0]) continue;
        await s.tell(toOutcome({ kind: "hold", holds: ticks }, false));
        const r = await tickList(t, where(s), { question: "Tick each line once it is true.", items: ticks.map((x) => wizWords(x.text)), help: (ticks.find((x) => x.detail && x.detail.length)?.detail ?? []).map(wizWords), top: note ?? [], ...beholdKey(s) });
        if (r === "quit") return quit();
        for (const x of ticks) await apply(x, "done");
        continue;
      }
      // An edit, or a question that says what [a] does for every one of its kind in this stop.
      const many = (x: Hold) => isEdit(x) || !!(x.screen && x.screen.allLabel && !isEdit(x));
      const same = list.slice(i).filter((x) => family(x) === family(h) && many(x));
      // Yes to this edit in every folder, said at an earlier one: written as it comes up, one line in the progress.
      const standing = s.always.has(family(h)) && isEdit(h);
      if ((all.has(family(h)) || standing) && many(h)) {
        const err = await apply(h, h.recommend ?? h.choices[0]!.value);
        if (err) {
          all.delete(family(h));
          s.always.delete(family(h));
        } else continue;
      }
      await s.tell(toOutcome({ kind: "hold", holds: [h] }, false));
      const ctx = { same: same.length, top: [...factTop(s), ...(note ?? [])], note: "", others: same.map((x) => `  ${firstSentence(wizWords(x.text))[0]}`) };
      for (;;) {
        const v = await holdScreen(s, t, h, ctx);
        if (v === "quit") return quit();
        if (v === "skip" && h.skipAs) {
          // [s] answers it: the folder is set aside, or the stop that says how to give the value.
          const err = await apply(h, h.skipAs.value);
          if (!err) break;
          if (s.halt) {
            const a = s.halt;
            s.halt = undefined;
            await flushPairs(s);
            return toOutcome(a, false);
          }
          ctx.note = err;
          continue;
        }
        if (v === "skip") {
          skipped++;
          skippedHolds.push(h);
          break;
        }
        if (v === "all") all.add(family(h));
        if (v === "always") {
          s.always.add(family(h));
          all.add(family(h));
        }
        const err = await apply(h, v === "all" || v === "always" ? h.recommend ?? h.choices[0]!.value : v);
        if (!err) break;
        // An answer that cannot go on from here: its stop, with the fix, in place of the question.
        if (s.halt) {
          const a = s.halt;
          s.halt = undefined;
          await flushPairs(s);
          return toOutcome(a, false);
        }
        ctx.note = err;
      }
    }
    return undefined;
  };
  // Every value this stop asks has one found answer: one screen says them all.
  const values = main.filter((h) => /^value\./.test(h.code) && !h.secret);
  const byName = [...new Map(values.map((h) => [h.code.split(".").pop()!, h])).values()];
  let rest = main;
  if (byName.length > 1 && values.every((h) => h.pick !== undefined)) {
    const said = byName.map((h) => {
      const f = h.found!.find((x) => x.value === h.pick)!;
      return { name: h.code.split(".").pop()!, value: h.pick!, source: f.source.replace(/^(on|in|from) (the )?/, "") };
    });
    const pick = await menu(t, where(s), {
      top: [...factTop(s), ...(note ?? [])],
      question: "Use these values?",
      body: said.map((x) => `  ${x.name} = ${x.value}  ${dim(t, `(${x.source})`)}`),
      keys: [{ key: "enter", label: "yes", value: "yes" }, { key: "e", label: "change one", value: "change" }],
      ...beholdKey(s),
    });
    if (pick === "quit") return quit();
    // Yes: the values are given, and the stop's other questions follow.
    if (pick === "yes") {
      for (const h of values) await apply(h, h.pick!);
      rest = main.filter((h) => !values.includes(h));
    }
  }
  const q = await ask(rest);
  if (q) return q;
  if (skipped && alts.length) {
    const qa = await ask(alts);
    if (qa) return qa;
  }
  s.live?.start((key) => {
    s.stopAsked = true;
    s.stopCause = { key };
  });
  await flushPairs(s);
  // Skipped questions of folders no other folder reads: those folders wait, and the rest of the estate goes on.
  if (!moved && skippedHolds.length) {
    const dirs = asideDirs(s, skippedHolds);
    if (dirs.length) {
      for (const d of dirs) {
        s.setAside(d);
      }
      s.io.stderr(`${listWords(dirs.map((d) => G.folderLabel(d, s.F)))} ${dirs.length === 1 ? "waits" : "wait"} for these answers. behold goes on with the other folders and asks again after them.\n`);
      await s.refresh(true);
      return undefined;
    }
  }
  if (!moved) return { exit: EXIT.hold, kind: "hold", text: ["Nothing moves on until the questions are answered."], holds: main, skipped: true };
  await s.share();
  return undefined;
}

/**
 * The folders a skip can set aside: every skipped question is of a folder no
 * other folder reads, set aside at most once in this process, and another
 * folder is left to go on with. Else none.
 */
function asideDirs(s: Session, skipped: Hold[]): string[] {
  const units = s.units() as Any[];
  const dirs = new Set<string>();
  for (const h of skipped) {
    const u = h.unit ? units.find((x) => x.key === h.unit) : undefined;
    if (!u) return [];
    dirs.add(String(u.dir));
  }
  return asideOf(s, units, dirs);
}

/** The folder of a unit, when it may be set aside now by the same rule as a skip ([asideDirs]); "" when it may not. */
function asideFolder(s: Session, unitKey: string, again = false, evenLast = false): string {
  const units = s.units() as Any[];
  const u = units.find((x) => x.key === unitKey);
  if (!u) return "";
  // A deployment of a folder deployed more than once waits on its own: the folder's other deployments go on.
  const key = u.deployment ? String(u.key) : String(u.dir);
  // The person sets it aside: the folders that read it wait with it.
  return asideOf(s, units, new Set([key]), again, true, evenLast)[0] ?? "";
}

/** The folders that read one of `dirs`, at any depth, each with the folder it waits on. */
function readersOf(s: Session, dirs: Iterable<string>): Map<string, string> {
  const per = G.readsFacts(s.F).per || {};
  const out = new Map<string, string>();
  const from = new Set(dirs);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [dir, v] of Object.entries(per) as [string, Any][]) {
      if (from.has(dir) || out.has(dir)) continue;
      const up = ((v && v.reads) || []).map((x: Any) => x.upstream).find((x: Any) => x !== undefined && (from.has(x) || out.has(x)));
      if (up === undefined) continue;
      out.set(dir, from.has(up) ? up : out.get(up)!);
      grew = true;
    }
  }
  return out;
}

/**
 * The folders (or deployments, `<folder>#<name>`) that may be set aside: none
 * another folder reads, none set aside once already in this process unless
 * `again` (a stop the person cannot answer here), and only while another
 * unit is left to go on with.
 */
function asideOf(s: Session, units: Any[], keys: Set<string>, again = false, readers = false, evenLast = false): string[] {
  const per = G.readsFacts(s.F).per || {};
  const readBy = (dir: string) => Object.entries(per).some(([other, v]: [string, Any]) => other !== dir && ((v && v.reads) || []).some((x: Any) => x.upstream === dir));
  const dirOf = (k: string) => k.split("#")[0]!;
  // A skip sets aside only a folder no other reads; one the person sets aside takes its readers with it.
  if ([...keys].some((k) => (!again && s.asideOnce.has(k)) || (!readers && readBy(dirOf(k))))) return [];
  // A folder set aside whole takes its readers out of the walk; one deployment of several leaves them in it.
  const whole = [...keys].filter((k) => !k.includes("#"));
  const waits = readersOf(s, whole);
  const out = (u: Any) => keys.has(String(u.key)) || keys.has(String(u.dir)) || s.aside.has(String(u.key)) || s.aside.has(String(u.dir)) || waits.has(String(u.dir));
  const rest = units.filter((u) => !out(u));
  return rest.length || evenLast ? [...keys] : [];
}

/** The first stop's screens: confirm the account and regions read, then where the state goes. Answers "again" or "quit". */
async function usageScreens(s: Session, t: Term, out: Outcome): Promise<string> {
  const n = out.need;
  const take = async () => {
    for (const x of s.takeFlags()) s.live?.feed(x);
    s.save();
    await s.refresh(true);
  };
  const askState = async (): Promise<boolean> => {
    for (;;) {
      const pick = await menu(t, where(s), {
        top: factTop(s),
        question: "Where does the new state go?",
        // A bucket is offered where the estate's provider has that store: AWS.
        options: [{ label: "a file in each folder (recommended)", value: "local" }, ...(usesAws(s) ? [{ label: "an S3 bucket", value: "s3" }] : []), { label: "a new backend", value: "stateless" }],
        help: firstHelp(s, ["A file in each folder: terraform.tfstate beside the code.", ...(usesAws(s) ? ["An S3 bucket: s3://<bucket>/<prefix>, one key per folder.", "A new backend: the state lives on the resources as tags, with a records bucket."] : ["A new backend: the state lives on the resources as tags, with the records in a local folder."])]),
        ...beholdKey(s),
      });
      if (pick === "quit") return false;
      if (pick === "local") s.o.state = { where: "local" };
      else if (pick === "stateless") s.o.ending = "stateless";
      else {
        const prefix = basename(s.project).toLowerCase().replace(/[^a-z0-9._-]+/g, "-") || "state";
        const b = await pickBucket(s, t, "Which bucket holds the state?", prefix, "type another bucket");
        if (b === "quit") return false;
        if (b === undefined) {
          const v = await typed(t, where(s), { question: "Which bucket and prefix?", prompt: "s3://" });
          if (v === undefined) continue;
          const p = parseOptions(["--state", v.startsWith("s3://") ? v : `s3://${v}`]);
          if ("usage" in p || "help" in p) continue;
          s.o.state = p.options.state;
          return true;
        }
        const v = await typed(t, where(s), { question: `Which prefix in ${b.name}?`, prompt: `s3://${b.name}/`, initial: prefix });
        if (v === undefined) continue;
        const p = parseOptions(["--state", `s3://${b.name}/${v}`]);
        if ("usage" in p || "help" in p) continue;
        const want = (p.options.state as Any).prefix as string;
        if (b.region && want !== prefix && prefixHolds(awsCall(s), b.name, `${want}/`, b.region)) {
          const go = await menu(t, where(s), { question: `s3://${b.name}/${want}/ already holds objects.`, body: ["The state of each folder would go beside them."], options: [{ label: "another prefix", value: "back" }, { label: "use it anyway", value: "use" }], ...beholdKey(s) });
          if (go === "quit") return false;
          if (go !== "use") continue;
        }
        s.o.state = p.options.state;
        if (b.region) s.o.stateRegion = b.region;
      }
      return true;
    }
  };
  const askRegions = async (initial: string): Promise<boolean> => {
    // The credentials' default region first, then the partition's: a pick, or a list typed.
    const regions = listRegions(awsCall(s), initial);
    if (regions.length) {
      const pick = await menu(t, where(s), {
        top: factTop(s),
        question: "Which region are the resources in?",
        options: [...regions.map((r, i) => ({ label: r, value: r, ...(i === 0 && r === initial ? { source: "your credentials' default region" } : {}) })), { label: "type another value", value: "\u0000type" }],
        noDefault: !initial,
        ...beholdKey(s),
      });
      if (pick === "quit") return false;
      if (pick !== "\u0000type") {
        s.o.regions = pick;
        return true;
      }
    }
    for (;;) {
      const v = await typed(t, where(s), { question: "Which regions are the resources in?", prompt: "regions: ", initial });
      if (v === undefined) return false;
      const p = parseOptions(["--regions", v]);
      if ("options" in p) {
        s.o.regions = p.options.regions;
        return true;
      }
    }
  };
  if (n && n.what === "regions") return (await askRegions(n.default ?? "")) ? (await take(), "again") : "quit";
  if (n && n.what === "state") return (await askState()) ? (await take(), "again") : "quit";
  if (n && n.what === "env") {
    const v = await askEnv(s, t, n, out.text);
    if (v === undefined) return "quit";
    s.setForSession(n.name, v);
    await s.refresh(true);
    return "again";
  }
  if (n && n.what === "var" && n.choices && n.choices.length) {
    // The values the code's own provider can take (a kubeconfig's contexts): a pick, or a value typed.
    const pick = await menu(t, where(s), {
      top: factTop(s),
      question: `Which ${n.holds} for var.${n.name}?`,
      body: out.text.map(wizWords).filter(Boolean),
      options: [...n.choices.map((c) => ({ label: c.value, value: c.value, source: c.source })), { label: "type another value", value: "\u0000type" }],
      noDefault: !n.initial,
      ...beholdKey(s),
    });
    if (pick === "quit") return "quit";
    if (pick !== "\u0000type") {
      s.give(n.name, pick);
      s.save();
      await s.refresh(true);
      return "again";
    }
  }
  if (n && n.what === "var") {
    const v = await typed(t, where(s), { question: `Which ${n.holds} for var.${n.name}?`, prompt: `${n.name} = `, ...(n.initial ? { initial: n.initial } : {}), body: out.text.map(wizWords).filter(Boolean) });
    if (v === undefined) return "quit";
    s.give(n.name, v);
    s.save();
    await s.refresh(true);
    return "again";
  }
  if (n && n.what === "bucket") {
    const picked = await pickBucket(s, t, "Which bucket holds the records?", "", "create nothing: type a name");
    if (picked === "quit") return "quit";
    const b = picked ? picked.name : await typed(t, where(s), { question: "Which bucket holds the records?", prompt: "bucket: ", body: out.text.slice(1).map((l) => `  ${l}`) });
    if (b === undefined) return "quit";
    const r = picked && picked.region ? picked.region : await typed(t, where(s), { question: `Which region is ${b} in?`, prompt: "region: " });
    if (r === undefined) return "quit";
    const p = parseOptions(["--bucket", b, "--bucket-region", r]);
    if ("options" in p) {
      s.o.bucket = p.options.bucket;
      s.o.bucketRegion = p.options.bucketRegion;
    }
    await take();
    return "again";
  }
  const go = await textScreen(s, t, out);
  return go === "quit" || go === "stop" || go.startsWith("aside:") ? go : "again";
}

/**
 * A shell setting's value: the one this shell implies (the az default
 * subscription), else typed. It lasts this session: the screen says so, and
 * the export line that keeps it is printed once it is set.
 */
export async function askEnv(s: Session, t: Term, n: EnvNeed, text: string[]): Promise<string | undefined> {
  const body = [...text.map(wizWords).filter(Boolean), `behold keeps it for this session only. To keep it in your shell: export ${n.name}=<${n.holds}>`];
  if (n.initial) {
    const pick = await menu(t, where(s), {
      top: factTop(s),
      question: `Which ${n.holds} for ${n.name}?`,
      body,
      options: [{ label: n.initial, value: n.initial, ...(n.source ? { source: n.source } : {}) }, { label: "type another value", value: "\u0000type" }],
      ...beholdKey(s),
    });
    if (pick === "quit") return undefined;
    if (pick !== "\u0000type") return pick;
  }
  for (;;) {
    const v = await typed(t, where(s), { question: `Which ${n.holds} for ${n.name}?`, prompt: `${n.name} = `, ...(n.initial ? { initial: n.initial } : {}), body });
    if (v === undefined) return undefined;
    if (v.trim()) return v.trim();
  }
}

/** The read-only `aws` calls the pickers make; tests stand in through io.aws. */
function awsCall(s: Session): AwsCall {
  return (
    s.io.aws ??
    ((args) => {
      const r = spawnSync("aws", args, { encoding: "utf8", env: s.io.env, timeout: 20_000 });
      return { status: r.status ?? 1, stdout: r.stdout ?? "" };
    })
  );
}

/**
 * A bucket from the ones the caller can list, newest first, twelve shown and
 * "more" for the rest; each says its region, and a bucket that already holds
 * objects under `prefix` says so. Answers the pick, undefined to type one,
 * or "quit".
 */
async function pickBucket(s: Session, t: Term, question: string, prefix: string, typeLabel: string): Promise<BucketPick | undefined | "quit"> {
  const aws = awsCall(s);
  const theirs = estateBuckets(s);
  let cap = 12;
  for (;;) {
    // The estate's own buckets are its data, never a home for state or records: left out of the list.
    const { buckets, more } = listBuckets(aws, cap, (name) => !theirs.has(name));
    if (!buckets.length) return undefined;
    const options = buckets.map((b) => {
      const used = prefix && b.region ? prefixHolds(aws, b.name, `${prefix}/`, b.region) : false;
      const versioned = bucketVersioned(aws, b.name, b.region);
      return { label: b.name, value: b.name, source: [b.region, b.created ? `made ${b.created}` : "", versioned === false ? "versioning off" : "", used ? `already holds objects under ${prefix}/` : ""].filter(Boolean).join(", ") };
    });
    const pick = await menu(t, where(s), {
      top: factTop(s),
      question,
      options: [...options, ...(more ? [{ label: `more... (${more})`, value: "\u0000more" }] : []), { label: typeLabel, value: "\u0000type" }],
      noDefault: true,
      ...beholdKey(s),
    });
    if (pick === "quit") return "quit";
    if (pick === "\u0000more") {
      cap = Infinity;
      continue;
    }
    if (pick === "\u0000type") return undefined;
    return buckets.find((b) => b.name === pick);
  }
}

/** The buckets the estate's code names as literals, or that a match paired to one of its blocks. */
function estateBuckets(s: Session): Set<string> {
  const roots: string[] = ((s.F.files && s.F.files.roots) || []).map((r: Any) => join(s.project, r.dir));
  const out = new Set<string>(literals(roots).map((l) => l.text));
  for (const row of (G.pairFacts(s.state, s.F).rows as Any[]) || []) {
    for (const p of (row.section && row.section.report && row.section.report.paired) || []) if (/(^|\.)aws_s3_bucket\.|S3::Bucket/.test(`${p.address} ${p.listed_type ?? ""}`) || /S3::Bucket/.test(String(p.node ?? ""))) out.add(String(p.id ?? p.native_id ?? ""));
  }
  return out;
}

/** A stop that is the person's to fix or read: its words, and Enter to check again. */
async function textScreen(s: Session, t: Term, out: Outcome, repeat = false): Promise<string> {
  const text = out.text.map(wizWords).filter(Boolean);
  const [q, rest] = firstSentence(text[0] ?? "");
  const body = [...(rest ? [rest] : []), ...text.slice(1), ...(out.lines ?? []).map((l) => `  ${l}`), ...(out.tail ?? []).map((l) => dim(t, `  ${l}`))];
  // Back unchanged after check again: behold says what it needs, and stopping is offered beside checking again.
  // A screen that asks for a new plan says Enter plans: the check it runs is terraform plan.
  const again = /^plan again\b/i.test(text[0] ?? "") ? "plan again" : "check again";
  const needs = repeat ? [`This came back unchanged. behold goes on once what it names above is done. Until then ${again} shows this screen.`] : [];
  // A stop of one folder that others need not wait for: s sets it aside on every showing, while another folder is left to go on with.
  // Any stop of one unit offers it: no stop strands the folders behind it.
  const asideKey = out.unit && (out.aside || out.kind === "fix" || out.kind === "failed") ? asideFolder(s, out.unit, true) : "";
  // Every stop offers a way on that is honoured: the folder set aside while another goes on, else stopping here.
  // Both ways on are choices, the first marked and recommended: Enter takes the marked one; s is the second's key too.
  const other = asideKey ? { key: "s", label: "set this folder aside", value: `aside:${asideKey}` } : { key: "s", label: "stop here, keep everything", value: "stop" };
  // A tool to install is found only once it is on PATH: stopping to install it is the marked choice.
  const options = out.install ? [{ label: `${other.label} (recommended)`, value: other.value }, { label: again, value: "again" }] : [{ label: `${again} (recommended)`, value: "again" }, { label: other.label, value: other.value }];
  return menu(t, where(s), { question: q || (out.kind === "failed" ? "A run failed." : "Something to fix first."), body: [...body, ...(needs.length ? ["", ...needs] : [])], options, keys: [other], ...beholdKey(s, out.unit ?? "") });
}

/** A file's sha256, or "" when it cannot be read. */
function fileHash(f: string): string {
  try {
    return createHash("sha256").update(readFileSync(f)).digest("hex");
  } catch {
    return "";
  }
}

/** The default runner of an apply line the person said yes to: a shell, in the repository root, with the person's environment. */
function runLineInShell(line: string, cwd: string, env: NodeJS.ProcessEnv, onLine: (l: string) => void): Promise<number> {
  return new Promise((done) => {
    const p = spawn("/bin/sh", ["-c", line], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let rest = "";
    const take = (b: Buffer) => {
      rest += b.toString("utf8");
      const parts = rest.split(/\r?\n/);
      rest = parts.pop() ?? "";
      for (const l of parts) onLine(l);
    };
    p.stdout.on("data", take);
    p.stderr.on("data", take);
    p.on("error", (e) => {
      onLine(String(e.message));
      done(127);
    });
    p.on("close", (code) => {
      if (rest) onLine(rest);
      done(code ?? 1);
    });
  });
}

/** Said after an apply that stopped: its saved plan went with it. */
export const PLAN_REMOVED = "behold removed the saved plan; the next step plans the folder again.";

/**
 * Run an offered apply: the saved plan whose counts were shown, refused and
 * planned again when the file or an answer it read changed since. One live line; the full output
 * goes to a log in the working files. Answers "" when it ran, "replanned",
 * or the failure's lines for the screen.
 */
async function runOffer(s: Session, offer: Offer, shownHash: string): Promise<{ ok: true; replanned?: boolean } | { ok: false; lines: string[] }> {
  const u = offer.unit ?? null;
  if (offer.planFile) {
    const now = fileHash(offer.planFile);
    const planRun = offer.planRun ?? "tfplan";
    const changed = !now || now !== shownHash || (offer.readAt ? statSync(offer.planFile).mtimeMs > offer.readAt + 1000 : false) || (!!u && planInputsChanged(s, u, s.rec(planRun, u)));
    if (changed) {
      s.live!.start();
      s.tried.delete(`${planRun}@${u ? u.key : ""}`);
      await s.run(planRun, u);
      s.live!.pause();
      return { ok: true, replanned: true };
    }
  }
  const dir = join(s.cache, "applies");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date(s.now()).toISOString().replace(/[:.]/g, "-");
  const code = readableCode(`apply.${u ? u.key : "account"}`);
  const log = join(dir, `${code.slice("apply.".length).replace(/[^A-Za-z0-9._-]/g, "_")}.${stamp}.log`);
  writeFileSync(log, `$ ${offer.line}\n`, { mode: 0o600 });
  const label = `${u ? `[${u.label}] ` : ""}${offer.kind === "tags" ? "Write the tags" : "terraform apply"}`;
  // Secrets never reach the log or the screen: the values in memory are masked where the output shows them.
  const secrets = [...[...s.secretNames()].map((n) => s.memory[n]), ...[...s.pairValues.values()].flatMap((m) => Object.values(m))].filter((v): v is string => !!v && v.length > 3);
  const mask = (l: string) => secrets.reduce((acc, v) => acc.split(v).join("<sensitive>"), l);
  const tail: string[] = [];
  // The engine's summary lines, kept whole: whether its approve wrote anything is read from them.
  const summary: string[] = [];
  // Every line, for the engine's own FAILED and refusal lines (engineStopLines).
  const all: string[] = [];
  s.live!.start();
  s.io.stderr(`${label}...\n`);
  const started = s.now();
  // The line gets the answers the folder's dry run and plan were handed, each as TF_VAR_<name>: an engine approve has no saved plan to carry them.
  const env = u ? offerEnv(s, u, { ...s.io.env }, offer.kind === "tags") : { ...s.io.env };
  const exit = await (s.io.runLine ?? runLineInShell)(offer.line, s.project, env, (l) => {
    const m = mask(l);
    appendFileSync(log, `${m}\n`);
    tail.push(m);
    if (tail.length > 12) tail.shift();
    all.push(m);
    if (/^\s*(\d+ pair\(s\): |Nothing was written: |\d+ resource\(s\) stamped, )/.test(m)) summary.push(m);
  });
  s.io.stderr(`${label}: ${exit === 0 ? "done" : `stopped with exit ${exit}`} in ${secs(s.now() - started)}\n`);
  s.live!.pause();
  s.record(code, `ran by the wizard at the person's keypress${offer.planFile ? `, plan sha256:${shownHash}` : ""}, exit ${exit}, log ${log}`, "wizard");
  // A saved plan goes as soon as its apply ends, whatever the exit: it holds variable values, and it is never applied twice.
  if (offer.planFile) dropHeldPlan(offer.planFile);
  const planGone = offer.planFile ? [PLAN_REMOVED] : [];
  // The folder's plan is made again after a tagging write, whatever it wrote.
  if ((offer.kind === "tags" || offer.planRun === "outputsplan") && u) s.tried.delete(`outputsplan@${u.key}`);
  // A tagging write that stopped with the engine's own FAILED or refusal lines: those lines are the stop, never the same write offered again.
  const quoted = offer.kind === "tags" && u ? engineStopLines(all) : [];
  // The counts of this write: a deployment is tagged only when nothing failed and nothing was left unstamped.
  const counts = offer.kind === "tags" && u ? approveCounts(summary) : undefined;
  const failed = offer.kind === "tags" ? failedAddresses(all) : [];
  if (counts && u) {
    s.kept.approved = { ...(s.kept.approved ?? {}), [u.key]: { ...counts, failedAddresses: failed, stampedAddresses: stampedAddresses(all) } };
    s.F.approved = s.kept.approved;
  }
  if ((exit !== 0 || (counts && counts.failed > 0)) && quoted.length && u) {
    const stamped = summary.find((l) => /^\s*\d+ resource\(s\) stamped, /.test(l));
    const part = partialWords(counts);
    s.approveRefused.set(u.key, {
      at: s.now(),
      print: approvePrint(s, u),
      ...(failed.length ? { failed } : {}),
      text: [`${u.label}: the tagging write stopped with exit ${exit}${part ? `: ${part}` : ""}.${stamped ? ` ${stamped.trim()}` : ""} The engine's lines:`, ...quoted.map((l) => `  ${l}`), `The whole output: ${log}`],
    });
    s.save();
    await s.refresh(true);
    return { ok: true };
  }
  // The tool's apply of a tagged folder's plan that stopped: the engine's error is the folder's stop, said once, and the same line is not offered again until the folder's inputs change.
  if (exit !== 0 && offer.planRun === "outputsplan" && u) {
    const quoted = engineErrorLines(all);
    // A prompt for a value: the wizard's run takes no input, so the engine's question is said, never answered.
    const asked = [...new Set(all.map((l) => /^\s*(?:\S*\[\d+m)?(var\.[A-Za-z_][A-Za-z0-9_-]*)/.exec(l)?.[1]).filter((x): x is string => !!x))];
    const prompt = all.some((l) => /Enter a value:/.test(l)) || quoted.some((l) => /^Error: No value for required variable/.test(l));
    s.applyStopped.set(u.key, {
      print: applyPrint(s, u),
      ...(failedApplies(all).length ? { failed: failedApplies(all) } : {}),
      text: [`${u.label}: the apply stopped with exit ${exit}.${prompt ? ` The engine asked for ${asked.length ? asked.join(", ") : "a value"}, and the wizard's run takes no input.` : ""}${quoted.length ? " The engine's lines:" : ""}`, ...(quoted.length ? quoted : tail.filter((l) => l.trim()).slice(-8)).map((l) => `  ${l}`), `The whole output: ${log}`, ...planGone],
    });
    s.save();
    await s.refresh(true);
    return { ok: true };
  }
  // The state ending's apply of a saved plan that stopped: the same stop, never the same apply offered again unchanged.
  if (exit !== 0 && offer.planFile && u) {
    const quoted = engineErrorLines(all);
    s.applyStopped.set(u.key, {
      print: applyPrint(s, u),
      ...(failedApplies(all).length ? { failed: failedApplies(all) } : {}),
      text: [`${u.label}: the apply stopped with exit ${exit}.${quoted.length ? " terraform's lines:" : ""}`, ...(quoted.length ? quoted : tail.filter((l) => l.trim()).slice(-8)).map((l) => `  ${l}`), `The whole output: ${log}`, ...planGone],
    });
    s.save();
    await s.refresh(true);
    return { ok: true };
  }
  if (exit !== 0) return { ok: false, lines: [...tail.filter((l) => l.trim()).slice(-8), "", `The whole output: ${log}`, ...planGone] };
  if (u && s.applyStopped.delete(u.key)) s.save();
  // Exit 0 with the engine's own "Nothing was written": a stop with the engine's reason, never a success to offer again.
  const none = offer.kind === "tags" && u ? approveWroteNothing(summary) : undefined;
  if (none && u) {
    const refusedWords = none.refused ? ` It refused ${none.refused} of ${none.pairs} pair${none.pairs === 1 ? "" : "s"}.` : "";
    s.approveRefused.set(u.key, {
      at: s.now(),
      print: approvePrint(s, u),
      text: [`${u.label}: the engine wrote no tags.${refusedWords} Its reason:`, `  ${G.engineQuote(none.reason)}`, ...(quoted.length ? ["The engine's lines:", ...quoted.map((l) => `  ${l}`)] : []), "Fix that, then check again: behold runs the folder's dry run again before it offers the write.", `The whole output: ${log}`],
    });
    await s.refresh(true);
    return { ok: true };
  }
  if (offer.kind === "tags" && u) {
    s.approveRefused.delete(u.key);
    s.save();
  }
  await s.refresh(true);
  return { ok: true };
}

/**
 * The apply. With an offer: imports only runs on Enter; a change in place
 * or a tagging write runs only on the typed word yes. Without one: the line,
 * and Enter once it ran in another terminal.
 */
async function applyScreen(s: Session, t: Term, out: Outcome, same: boolean): Promise<string> {
  // The screen says where to run it; the old-copy note waits behind `?`.
  // At the first apply, the old backend's one line stays on screen and its steps wait behind `?`.
  const old = out.oldBackend;
  const text = out.text.map(wizWords).filter((l) => l && !/^Run (?:it|this) yourself/.test(l) && !(old && (l === old.line || /^To switch it off: /.test(l))));
  const steps = old ? [`To switch it off:`, ...old.steps.map((x) => `  - ${x}`), ""] : [];
  const aside = [...steps, ...text.filter((l) => l === G.OLD_STATE_NOTE)];
  const body = text.slice(1).filter((l) => l !== G.OLD_STATE_NOTE);
  // The values the line needs set, shown with the line itself wherever the line is shown.
  const needs = out.offer ? body.filter((l) => /^Before it, set /.test(l)) : [];
  const oldLine = old ? ["", old.line] : [];
  const how = old ? { helpLabel: "how" } : {};
  const offer = out.offer;
  // The tool's own plan of a tagged folder: no state file is written, so the screen says the plan is unchanged.
  let note = same ? (offer && offer.planRun === "outputsplan" ? "The folder's plan has not changed yet." : "The state has not changed yet.") : "";
  const shownHash = offer && offer.planFile ? fileHash(offer.planFile) : "";
  // A folder this apply belongs to may wait while the others go on: s sets it aside, and l shows the line.
  // On every showing: a deployment set aside once and back (picked again, or its inputs changed) may be set aside again.
  const asideDir = out.aside && out.unit ? asideFolder(s, out.unit, true) : "";
  // The imports menu keeps the line on screen beside its set-aside; at a typed yes the line waits behind a key.
  let showLine = !offer || (!!asideDir && offer.kind === "imports");
  const bk = beholdKey(s, out.unit ?? "", offer && offer.kind !== "imports" ? "[v] shows this folder and what changes" : "");
  const copy = () => {
    const ok = (s.io.copy ?? copyLine)(out.command ?? "");
    if (ok) note = "Copied.";
    else {
      t.write(`\n${out.command}\n`);
      note = "No clipboard tool here. The line is above, alone.";
    }
  };
  const run = async (): Promise<string | undefined> => {
    const r = await runOffer(s, offer!, shownHash);
    if (r.ok) return "again";
    note = ["The apply stopped.", ...r.lines].join("\n");
    return undefined;
  };
  for (;;) {
    const line = [...(out.lines ?? []).map((l) => asIs(`  ${l}`)), asIs(`  ${out.command ?? ""}`)];
    if (offer && offer.kind === "imports") {
      const pick = await menu(t, where(s), {
        question: text[0] ?? "Your apply.",
        body: [offer.effect, ...oldLine, ...(showLine ? ["", ...line, ...needs, "", "Or run the line in another terminal."] : [])],
        keys: [{ key: "enter", label: "run the apply", value: "run" }, showLine ? { key: "c", label: "copy the line", value: "copy" } : { key: "s", label: "show the line", value: "show" }, ...(showLine ? [{ key: "f", label: "I ran the line", value: "again" }] : [])],
        help: [...aside, ...body.filter((l) => l !== offer.effect)],
        ...how,
        note,
        ...bk,
      });
      note = "";
      if (pick === "show") showLine = true;
      else if (pick === "copy") copy();
      else if (pick === "run") {
        const r = await run();
        if (r) return r;
      } else return pick;
      continue;
    }
    if (offer) {
      // A change in the account: Enter alone does nothing; the typed word yes runs it.
      clear(t);
      t.write(`${headerLine(t, where(s))}\n\n`);
      say(t, text[0] ?? "Your apply.", offer.effect, ...oldLine);
      if (showLine) {
        t.write("\n");
        say(t, ...line, ...needs);
      }
      if (note) {
        t.write("\n");
        say(t, ...note.split("\n"));
      }
      note = "";
      // One line of keys: b names what it shows here.
      t.write("\n");
      // One line, never wrapped: the keys of this screen read together.
      // Running the line in another terminal stays a key beside the others: done, once the line is on screen.
      say(t, asIs(dim(t, `Type yes to run the apply. ${showLine ? "c copies the line" : `${asideDir ? "l" : "s"} shows the line`}.${asideDir ? " s sets this folder aside." : ""}${bk.b ? " v shows this folder and what changes." : ""}${old ? " ? shows how." : ""}${showLine ? " done after you run the line yourself." : ""} q then Enter stops.`)));
      let v: string;
      try {
        v = (await t.line("> ")).trim();
      } catch {
        return "quit";
      }
      if (v === ESC_LINE) {
        t.stopKey = "esc";
        return "quit";
      }
      if (v === "yes") {
        const r = await run();
        if (r) return r;
      } else if (v === "s" && asideDir) return `aside:${asideDir}`;
      else if (v === "s" || v === "l") showLine = true;
      else if (v === "c") copy();
      else if (v === "v" && bk.b) note = await bk.b();
      else if (v === "?" && old) note = steps.join("\n");
      else if (v === "done" && showLine) return "again";
      else if (v === "q") {
        t.stopKey = "q";
        return "quit";
      } else if (v) note = "Type yes to run the apply.";
      continue;
    }
    const pick = await menu(t, where(s), {
      question: text[0] ?? "Your apply.",
      body: [...body, ...oldLine, "", ...line, "", "Run this in another terminal."],
      keys: [{ key: "enter", label: "when the apply has finished", value: "again" }, { key: "c", label: "copy the line", value: "copy" }, ...(asideDir ? [{ key: "s", label: "set this folder aside", value: `aside:${asideDir}` }] : [])],
      help: aside,
      ...how,
      note,
      ...bk,
    });
    note = "";
    if (pick !== "copy") return pick;
    copy();
  }
}

/**
 * Done's lines, with a list of resources one per line: a sentence that ends
 * "<label>: a (x, y), b, c." where each item opens with a resource address.
 */
export function doneLines(text: string[]): string[] {
  const out: string[] = [];
  for (const line of text.flatMap((t) => t.split("\n"))) {
    const m = /^(.*?[.:]\s)?([^.:]*?):\s(.+)\.$/.exec(line);
    const items = m ? splitTop(m[3]!) : [];
    if (m && items.length > 1 && items.every((x) => /^[a-z][a-z0-9_]*\.[A-Za-z0-9_\-\[\]"]+/.test(x))) {
      if (m[1]) out.push(m[1].trim());
      out.push(`${m[2]}:`);
      for (const x of items) out.push(`- ${x}`);
    } else if (/^\s*[-*]\s+/.test(line)) out.push(line.replace(/^\s*[-*]\s+/, "- "));
    else out.push(line);
  }
  // Every item at column 0 with "- ": its wrapped lines hang at 2.
  return out;
}

/** A list split at the commas outside brackets and parentheses. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = false;
  let cur = "";
  for (const ch of s) {
    if (ch === '"') quote = !quote;
    if (!quote && (ch === "(" || ch === "[")) depth++;
    if (!quote && (ch === ")" || ch === "]")) depth--;
    if (ch === "," && !depth && !quote) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** In the image, where the report is: on the cache volume (the folder above XDG_CACHE_HOME, as the image sets it), by its path there. */
function imageReportLine(s: Session, report: string): string {
  const cacheHome = s.io.env.XDG_CACHE_HOME;
  const volume = cacheHome ? dirname(resolve(cacheHome)) : "";
  const r = resolve(report);
  return volume && r.startsWith(`${volume}/`) ? `The report is on the cache volume at ${r.slice(volume.length + 1)}.` : `The report is in the container at ${r}.`;
}

/** Done: the result, what the applies changed, and the report. */
async function doneScreen(s: Session, t: Term, out: Outcome): Promise<string> {
  // Where the [v] key is offered, the listings' differences are side by side there too.
  const view = !!s.serveReachable;
  const text = out.text.map((l) => (view ? l.replace(G.LISTINGS_SEE, `${G.LISTINGS_SEE} ${VIEW_KEY} shows them side by side.`) : l)).map(wizWords).filter(Boolean);
  const url = out.report ? pathToFileURL(out.report).href : "";
  // In the image the report is a file on the cache volume, and no browser opens here.
  const image = inImage(s);
  const reportLines = !out.report ? [] : image ? [imageReportLine(s, out.report), ...(s.serveListening ? [`Open http://127.0.0.1:${IMAGE_PORT} while the container runs.`] : [])] : [`The report: ${url}`];
  let note = "";
  for (;;) {
    const pick = await menu(t, where(s), {
      question: out.head || "Recovered.",
      body: [...doneLines(text), ...(reportLines.length ? ["", ...reportLines.map(asIs)] : [])],
      keys: [...(url && !image ? [{ key: "o", label: "open the report", value: "report" }] : []), { key: "enter", label: "finish", value: "finish" }],
      help: (out.after ?? []).map(wizWords).filter(Boolean),
      note,
      ...beholdKey(s),
    });
    if (pick === "report") {
      (s.io.openUrl ?? openUrl)(url);
      note = "Opened the report.";
    } else return pick;
  }
}

/** The wizard: decide and run, then one screen for the stop, again and again until Done or q. */
async function wizard(s: Session, t: Term, drive: () => Promise<Outcome>): Promise<number> {
  try {
    return await wizardLoop(s, t, drive);
  } finally {
    // A serve the wizard started ends with it.
    if (s.beholdPid) {
      try {
        (s.io.stopServe ?? ((pid: number) => process.kill(pid)))(s.beholdPid);
      } catch {
        // already gone
      }
    }
  }
}

async function wizardLoop(s: Session, t: Term, drive: () => Promise<Outcome>): Promise<number> {
  // A signal stops the work at its next step, and the stop line names it.
  const handlers = (["SIGTERM", "SIGHUP"] as const).map((sig) => {
    const h = () => {
      s.stopAsked = true;
      s.stopCause = { signal: sig.slice(3) };
    };
    process.on(sig, h);
    return () => process.removeListener(sig, h);
  });
  try {
    return await wizardSteps(s, t, drive);
  } finally {
    for (const off of handlers) off();
  }
}

async function wizardSteps(s: Session, t: Term, drive: () => Promise<Outcome>): Promise<number> {
  let lastApply = "";
  let lastFix = "";
  let forcedFor = "";
  wizInvoked = s.io.invoked || "behold";
  s.live!.onB = () => openBehold(s);
  for (let n = 0; n < 2000; n++) {
    s.newPass();
    s.whereCache = undefined;
    if (inImage(s)) {
      ({ listening: s.serveListening, reachable: s.serveReachable } = await (s.io.imageServe ?? imageServeDefault)(s.project));
      s.live!.onB = s.serveReachable ? () => openBehold(s) : undefined;
    }
    s.live!.start((key) => {
      s.stopAsked = true;
      s.stopCause = { key };
    });
    const out = await drive();
    s.live!.pause();
    // A stop pressed as the step finished keeps what the step answered: its first line is said before the stop.
    if (s.stopAsked && !out.quit && !out.stopped && out.text[0]) t.write(`\n${firstSentence(wizWords(out.text[0]))[0]}\n`);
    s.whereCache = undefined;
    await s.share();
    await s.tell(out);
    if (out.quit || s.stopAsked) return stopped(s, t, out);
    // Left for the person where nothing else goes on: the stop is theirs, and the walk ends on it.
    if (out.chosen) return stopped(s, t, { ...out, quit: true }, "you chose to stop here.");
    let go: string;
    if (out.kind === "usage") go = await usageScreens(s, t, out);
    else if (out.kind === "hold") {
      // Questions skipped where nothing else goes on: [s] sets their folder aside, with the folders that read it, when another folder is left.
      const aside = out.skipped ? [...new Set((out.holds ?? []).map((h) => (h.unit ? asideFolder(s, h.unit, true) : "")))] : [];
      const d = aside.length === 1 ? aside[0]! : "";
      go = await menu(t, where(s), { question: out.skipped ? "Nothing moves on until the questions are answered." : firstSentence(wizWords(out.text[0] ?? ""))[0], body: (out.holds ?? []).map((h) => `  ${firstSentence(wizWords(h.text))[0]}`), keys: [{ key: "enter", label: "ask again", value: "again" }, d ? { key: "s", label: `set ${asideLabel(s, d)} aside`, value: `aside:${d}` } : { key: "s", label: "stop here, keep everything", value: "stop" }], ...beholdKey(s, out.unit ?? "") });
    }
    else if (out.kind === "apply") {
      const key = `${out.unit}\u0000${out.command}`;
      go = await applyScreen(s, t, out, key === lastApply);
      lastApply = key;
    } else if (out.kind === "recovered") {
      go = await doneScreen(s, t, out);
      if (go !== "quit") {
        // The Done screen stays in place: the scrollback keeps it.
        s.live?.stop();
        t.write(`\n${out.head || "Recovered."}\n`);
        return out.exit;
      }
    } else {
      // The same stop back after check again: the second time says so, and offers to stop.
      const sig = JSON.stringify([out.kind, out.text, out.lines ?? [], out.unit ?? ""]);
      // Back unchanged: behold plans once more itself before it says so. A screen it can leave itself is never the guard's.
      if (sig === lastFix && forcedFor !== sig) {
        forcedFor = sig;
        s.forcePlan.add(out.unit || "*");
        continue;
      }
      s.forcePlan.clear();
      go = await textScreen(s, t, out, sig === lastFix);
      lastFix = sig;
      if (go === "again") s.forceCheck.add(out.unit || "*");
    }
    if (out.kind === "apply" || out.kind === "hold" || out.kind === "usage") lastFix = "";
    if (out.kind !== "apply") lastApply = "";
    if (go.startsWith("aside:")) {
      // The folder waits for this process: the other folders go on, and it comes back once they have nothing left to do.
      const d = go.slice("aside:".length);
      s.setAside(d, true);
      // The folder comes back as a new screen: nothing about it is "unchanged" then.
      lastApply = "";
      lastFix = "";
      const named = (s.units() as Any[]).find((x) => x.key === d && x.deployment);
      t.write(`\n${named ? named.label : G.folderLabel(d, s.F)} is set aside. behold goes on with the other folders. It stays set aside until you pick it again at the end, or its code, variables file or answers change.\n`);
      await s.refresh(true);
      continue;
    }
    if (go === "stop") return stopped(s, t, { ...out, quit: true }, "you chose to stop here.");
    if (go === "quit") return stopped(s, t, { ...out, quit: true }, t.closed ? "" : (t.stopKey && STOP_KEYS[t.stopKey]) || STOP_KEYS.q!);
  }
  t.write(`\nStopped: the guide went round without moving on.\nEverything so far is kept. ${goOnLine(s)}\n`);
  return EXIT.failed;
}
