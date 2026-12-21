/**
 * #468: the one module behold reads a declared workspace through.
 *
 * ws-052 says a reader reads only through chant's read contract: it runs a
 * contract command, takes the document chant prints, and computes no join
 * chant can do itself. Every workspace read behold makes (`ls`, `graph
 * --member`, `status`, `graph --intent`) goes through {@link workspaceReader},
 * and chant's reader conformance suite (`@intentius/chant/workspace/
 * conformance`) runs against this same function in behold's tests
 * (src/workspace-reader-conformance.test.ts). The suite checks that each read
 * is exactly one chant call of the contract command, that the document handed
 * back is the one chant printed, that it validates against chant's schema, and
 * that no file in the workspace changed.
 *
 * The reader is built over a {@link ChantTransport}, so it never learns the
 * workspace's path: the transport is its only way in. In behold that
 * transport is {@link rootTransport}, which runs the workspace root's own chant
 * through `runChantRaw`, so a read takes a slot in behold's read budget and is
 * cancelled when the page that asked for it goes away (src/read-scheduler.ts).
 *
 * A document written to any contract but {@link WORKSPACE_CONTRACT} is
 * refused whole, as {@link WorkspaceReadError}: within a version chant only
 * adds fields, and a new version can change what one means.
 */
import { decodeDriftLine, type DriftLine } from "./drift-tone.ts";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { pipeLines, resolveChant, runChantRaw, stripAnsi } from "./chant.ts";
import { redactText } from "./plan-redact.ts";
import { healthProblems, HEALTH_SCHEMA, type HealthDocument } from "./runtime-health.ts";

/** The read contract version behold reads (chant's `reference/workspace-read-contract`). */
export const WORKSPACE_CONTRACT = 1;
/** The first chant that writes contract 1 (see src/chant-floors.ts). */
import { WORKSPACE_CHANT_FLOOR } from "./chant-floors.ts";
export { WORKSPACE_CHANT_FLOOR };

/** The read-contract commands behold reads, named the way chant's conformance suite names them. */
export const BEHOLD_READS = ["ls", "graph", "status", "graph --intent", "search", "drift", "state"] as const;
export type WorkspaceReadCommand = (typeof BEHOLD_READS)[number];

/**
 * The flag each command takes to print its document. `graph` always prints
 * JSON (the contract's table says "always"), so it gets none, as it had none
 * before this module.
 */
export const JSON_FLAGS: Record<WorkspaceReadCommand, readonly string[]> = {
  ls: ["--json"],
  graph: [],
  status: ["--json"],
  "graph --intent": ["--json"],
  // behold#913: `workspace search` (INTENTIUS/chant#4374). The query goes last, after `--`, so the flag goes before it.
  search: ["--json"],
  // behold#995: `workspace drift --member <name>` prints its drift document whatever it is given, as graph does.
  drift: [],
  // behold#1247: `workspace state` prints where each member's state lives (INTENTIUS/chant#5456).
  state: ["--json"],
};

/**
 * behold#913: plain `chant search --json`, for a chant project that is not a
 * declared workspace. A bare Terraform folder is searched with the workspace
 * form, at its one-member scratch workspace (behold#925). It
 * prints the same contract 1 `search` document as `workspace search`, without
 * `members`, so it is read and checked the same way. It is not a `chant
 * workspace` command, so chant's conformance suite lists only the workspace
 * form; its floor is in src/chant-floors.ts (`SEARCH_CONTRACT_CHANT_FLOOR`).
 */
export const PROJECT_SEARCH_READ = "search";
/** How the plain search names itself to the contract check, apart from the workspace form. */
const PLAIN_SEARCH = "plain search";

/**
 * behold#926: the capability catalog, `chant search --capabilities --json`
 * in a project's directory or `chant workspace search --capabilities --json`
 * at a workspace root (capabilities.schema.json, INTENTIUS/chant#4375). It is
 * a contract 1 document, handed back as chant printed it. Its floor is in
 * src/chant-floors.ts (`CAPABILITIES_CHANT_FLOOR`).
 */
export const CAPABILITIES_READ = "search --capabilities";

/** Why behold will not use a workspace document, in the #193 refusal shape. */
export interface WorkspaceRefusal {
  error: string;
  code: string;
  remedy: string;
}

/** A read behold refuses: chant printed nothing, something that isn't a JSON object, or another contract. */
export class WorkspaceReadError extends Error {
  constructor(readonly refusal: WorkspaceRefusal) {
    super(`${refusal.error} ${refusal.remedy}`);
  }
}

/** One chant run, as the conformance suite's transport reports it. */
export interface TransportRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** How the reader reaches chant. Shaped like the conformance suite's `ChantTransport`. */
export interface ChantTransport {
  /**
   * `dir`, when given, is a member's directory relative to the workspace root, for a read chant answers per member.
   * `input`, when given, is written to chant's stdin (behold#1308: the plan for `plan policy`), never into the argv.
   */
  run(argv: string[], options?: { dir?: string; input?: string }): Promise<TransportRun>;
}

export type WorkspaceDocument = Record<string, unknown>;

/**
 * #680: the trunk lane's reads. They are read contract 1 documents too
 * (ci-list.schema.json, releases.schema.json), but chant names them outside
 * `chant workspace`: `ci list` runs at the workspace root, `release list` in
 * one member's directory. chant's reader conformance suite does not list them,
 * so they are not in {@link BEHOLD_READS}; each one still checks its floor in
 * src/chant-floors.ts before it is sent.
 */
export const TRUNK_READS = ["ci list", "release list"] as const;
export type TrunkReadCommand = (typeof TRUNK_READS)[number];

/**
 * #681: the stored change-set read, `chant change-set show <digest> --member
 * <name> --json` (change-set-show.schema.json, chant#4022), run at the
 * workspace root. Like the trunk reads it is a contract 1 document outside
 * `chant workspace` that chant's conformance suite does not list, and its
 * floor is in src/chant-floors.ts.
 */
export const CHANGE_SET_READ = "change-set show";

/**
 * #472: the open decision points, `chant workspace points --open --json`
 * (points.schema.json, ws-058), run at the workspace root. It is a `chant
 * workspace` command, but chant's reader conformance suite does not list it
 * (its `commands` are the read-contract table's), so it is not in
 * {@link BEHOLD_READS}; its floor is in src/chant-floors.ts. behold reads the
 * questions and never answers one: `points answer` is a person's, at a shell
 * or in the host's rail.
 */
export const POINTS_READ = "points --open";

/**
 * behold#815: chant's run index (ci-run-index.schema.json, chant#4098), the
 * document `chant ci runs --report-url <url> --json` prints. The runner keeps
 * it at `<url>/runs/index.json`, and behold reads that file from the report
 * URL rather than running a chant: the CI host's chant wrote it, not the
 * project's. It still comes through {@link ciRunIndexOf} here, refused at any
 * contract but 1, and its floor is in src/chant-floors.ts.
 */
export const CI_RUNS_READ = "ci runs";

/**
 * #825: runtime health, `chant lifecycle health <env> --json` (chant#4177),
 * run in a project's directory or a member's, since chant has no workspace
 * form of it. Its document is `chant-health/v1`, not a contract 1 document,
 * so it is checked by {@link healthProblems} instead of the contract check,
 * and its floor is in src/chant-floors.ts (`HEALTH_CHANT_FLOOR`).
 */
export const HEALTH_READ = "lifecycle health";

/** chant's words when no configured lexicon has a health read: it prints no document and exits 1. */
const NO_HEALTH_READ = /no configured lexicon has a health read|no health read in this lexicon/i;

/**
 * behold#999: what adopting a Terraform root into choudoufu would claim,
 * `chant workspace promote <member> --state <file> --dry-run --json`, run at
 * the workspace root. `--dry-run` is promote's read-only stage: chant stages
 * the change in a throwaway git worktree, runs `choudoufu live-check` and
 * `choudoufu live-import` without `-approve` there, records no gate and leaves
 * the tree as it was. The document is promote's report, not a read-contract
 * document (it carries no `contract`), so it is checked by
 * {@link promoteReportOf} instead; its floor is `ADOPTION_REPORT_CHANT_FLOOR`.
 * chant's conformance suite does not list it.
 */
export const PROMOTE_REPORT_READ = "promote --dry-run";

/** The argv the adoption read runs. `--dry-run` is always there: this module never starts a promote that can gate or apply. */
export function promoteReportArgv(member: string, state: string): string[] {
  return ["workspace", "promote", member, "--state", state, "--dry-run", "--json"];
}

/**
 * Check what the adoption read printed: a JSON object with promote's
 * `outcome`. chant prints nothing on stdout when it refuses outright (no git
 * repository, uncommitted changes, an unknown member), and says why on
 * stderr, which the refusal carries. A failed check exits 1 and still prints
 * its document, which is returned.
 */
export function promoteReportOf(run: TransportRun, shown: string): WorkspaceDocument {
  const said = run.stderr.trim().split("\n").slice(-6).join(" ");
  const remedy = `Run \`${shown}\` in the workspace root to see what it says.`;
  if (!run.stdout.trim()) throw new WorkspaceReadError({ error: `${shown} printed nothing (exit ${run.status ?? "killed"})${said ? `: ${said}` : ""}`, code: "workspace-promote", remedy });
  let doc: unknown;
  try {
    doc = JSON.parse(run.stdout);
  } catch {
    throw new WorkspaceReadError({ error: `${shown} printed something that is not JSON.`, code: "workspace-promote", remedy });
  }
  if (!isRecord(doc) || typeof doc.outcome !== "string") throw new WorkspaceReadError({ error: `${shown} printed JSON with no outcome.`, code: "workspace-promote", remedy });
  return doc;
}

/**
 * behold#1010: the Op run ledger, `chant ledger runs --where <filter>... --json`
 * (ledger.schema.json, chant#4363), run at the workspace root. A contract 1
 * document outside `chant workspace` that chant's conformance suite does not
 * list; its floor is in src/chant-floors.ts (`LEDGER_ROOT_MEMBER_CHANT_FLOOR`)
 * and src/member-local-applies.ts reads it.
 */
export const LEDGER_RUNS_READ = "ledger runs";

/** The argv the ledger read runs: `ledger runs --where <w>... --json`. */
export function ledgerRunsArgv(where: readonly string[]): string[] {
  return [...LEDGER_RUNS_READ.split(" "), ...where.flatMap((w) => ["--where", w]), "--json"];
}

/**
 * behold#1308: the policy check over a saved plan, `chant plan policy <path>`, with the plan's `show -json` document
 * on stdin (chant#5654, run in its sandbox from chant#5659). It prints `{"denials":[...],"warnings":[...]}` and exits
 * 0 when the policies ran, denying or not; it exits 1 with the reason on stderr and nothing on stdout when they could
 * not run. Not a contract document: checked by {@link planPolicyVerdictOf}. chant's conformance suite does not list
 * it; its floor is `PLAN_POLICY_CHANT_FLOOR`.
 */
export const PLAN_POLICY_READ = "plan policy";

/** The most of chant's stdout the policy check keeps: 16 MiB. Past it the read is killed and refused. */
export const PLAN_POLICY_STDOUT_CAP = 16 * 1024 * 1024;

/** The most characters of a message, or of chant's stderr, behold shows. */
export const PLAN_POLICY_TEXT_CAP = 2000;

/** The argv the policy check runs: `plan policy [--resolve-from <dir>] <path>`. The plan goes on stdin. */
export function planPolicyArgv(policyPath: string, resolveFrom?: string): string[] {
  return [...PLAN_POLICY_READ.split(" "), ...(resolveFrom ? ["--resolve-from", resolveFrom] : []), policyPath];
}

/** One finding of `chant plan policy`, as it printed it. */
export interface PlanPolicyFinding {
  rule: string;
  resource: string;
  message: string;
}

export interface PlanPolicyVerdict {
  denials: PlanPolicyFinding[];
  warnings: PlanPolicyFinding[];
}

/** `text` cut at `cap` characters, the cut saying how many were left out. */
export function cutText(text: string, cap: number = PLAN_POLICY_TEXT_CAP): string {
  return text.length > cap ? `${text.slice(0, cap)}… (${text.length - cap} more characters)` : text;
}

/** Whether a JSON text names one key twice in an object. JSON.parse keeps the last, which would hide the first. */
export function hasDuplicateKeys(text: string): boolean {
  const stack: (Set<string> | null)[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") stack.push(new Set());
    else if (c === "[") stack.push(null);
    else if (c === "}" || c === "]") stack.pop();
    else if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const raw = text.slice(i, j + 1);
      i = j;
      let k = j + 1;
      while (k < text.length && /\s/.test(text[k])) k++;
      const top = stack[stack.length - 1];
      if (text[k] === ":" && top) {
        let key: string;
        try {
          key = JSON.parse(raw) as string;
        } catch {
          return true;
        }
        if (top.has(key)) return true;
        top.add(key);
      }
    }
  }
  return false;
}

const FINDING_KEYS = ["message", "resource", "rule"];

function findingsOf(v: unknown): PlanPolicyFinding[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: PlanPolicyFinding[] = [];
  for (const f of v) {
    if (!isRecord(f)) return undefined;
    if (Object.keys(f).sort().join(",") !== FINDING_KEYS.join(",")) return undefined;
    if (typeof f.rule !== "string" || typeof f.resource !== "string" || typeof f.message !== "string") return undefined;
    out.push({ rule: f.rule, resource: f.resource, message: f.message });
  }
  return out;
}

/**
 * Check what the policy check printed. Exit 0 with exactly `{"denials":[...],"warnings":[...]}`, each finding exactly
 * `rule`, `resource` and `message` as strings, and no key twice, is a verdict. Exit 1 is
 * `plan-policy-failed`, with chant's stderr, its colour stripped, every text in `sensitive` replaced, and cut at
 * 2,000 characters. Anything else is `plan-policy-unreadable`. No case is read as a pass.
 */
export function planPolicyVerdictOf(run: TransportRun, sensitive: readonly string[] = []): PlanPolicyVerdict {
  const remedy = "Run `chant plan policy <policy path> < <plan>` in the project to see what it says.";
  if (run.status === 1) {
    const said = cutText(redactText(stripAnsi(run.stderr).trim(), sensitive));
    throw new WorkspaceReadError({ error: `chant plan policy could not run the policies.${said ? `\n${said}` : ""}`, code: "plan-policy-failed", remedy });
  }
  const unreadable = (why: string): WorkspaceReadError => new WorkspaceReadError({ error: `chant plan policy ${why}; behold reads no verdict from it.`, code: "plan-policy-unreadable", remedy });
  if (run.status !== 0) throw unreadable(`exited ${run.status ?? "killed"}`);
  if (!run.stdout.trim()) throw unreadable("printed nothing");
  let doc: unknown;
  try {
    doc = JSON.parse(run.stdout);
  } catch {
    throw unreadable("printed something that is not JSON");
  }
  if (hasDuplicateKeys(run.stdout)) throw unreadable("printed a key twice");
  if (!isRecord(doc) || Object.keys(doc).sort().join(",") !== "denials,warnings") throw unreadable("printed a document that is not {denials, warnings}");
  const denials = findingsOf(doc.denials);
  const warnings = findingsOf(doc.warnings);
  if (!denials || !warnings) throw unreadable("printed a finding that is not exactly {rule, resource, message} as strings");
  return { denials, warnings };
}

/** The reads named outside `chant workspace`, for a refusal's wording. */
const OUTSIDE_WORKSPACE: readonly string[] = [...TRUNK_READS, CHANGE_SET_READ, CI_RUNS_READ, LEDGER_RUNS_READ];

export interface WorkspaceReader {
  /** Run one contract command with `args`, and return the document chant printed, unchanged. */
  read(command: WorkspaceReadCommand, args: string[]): Promise<WorkspaceDocument>;
  /** Run one trunk read (#680), in member directory `dir` when given, and return the document chant printed, unchanged. */
  readTrunk(command: TrunkReadCommand, args: string[], dir?: string): Promise<WorkspaceDocument>;
  /** #681: the change set stored under `digest` in `member`'s ledger, as chant printed it. chant exits 1 when none is stored, and still prints the document. */
  readChangeSet(digest: string, member: string): Promise<WorkspaceDocument>;
  /** #472: the workspace's open decision points and their questions, as chant printed them. */
  readPoints(): Promise<WorkspaceDocument>;
  /** #825: runtime health in `env`, in directory `dir` when given (a member's), as chant printed it once it passes {@link healthProblems}. */
  readHealth(env: string, dir?: string): Promise<HealthDocument>;
  /**
   * behold#913: plain `chant search` with `args` (flags, then `--` and the
   * query), in directory `dir` when given, as chant printed it. A refused
   * query and a failed live read exit 1 and still print the document, which
   * is returned: it says what went wrong.
   */
  readProjectSearch(args: string[], dir?: string): Promise<WorkspaceDocument>;
  /**
   * behold#926: the capability catalog chant answers `cap:` terms with, as
   * chant printed it: the workspace form at a workspace root, the plain form
   * in a project's directory (or `dir`, when given).
   */
  readCapabilities(form: "workspace" | "project", dir?: string): Promise<WorkspaceDocument>;
  /** behold#999: promote's read-only report for `member` with the state file `state` (absolute), as chant printed it. */
  readPromoteReport(member: string, state: string): Promise<WorkspaceDocument>;
  /** behold#1010: the Op run ledger's runs matching every `where` filter, as chant printed them. A refused filter exits 1 and still prints the document, which is returned. */
  readLedgerRuns(where: string[]): Promise<WorkspaceDocument>;
  /**
   * behold#1308: `chant plan policy <policyPath>` with `plan` on stdin, checked by {@link planPolicyVerdictOf}.
   * `sensitive` is the texts replaced in chant's stderr when it could not run the policies. `resolveFrom`, a directory whose
   * `node_modules` chant may resolve its own packages from (behold#1328), is passed as `--resolve-from`; the caller has checked
   * that the chant that runs takes the flag.
   */
  readPlanPolicy(policyPath: string, plan: string, sensitive?: readonly string[], resolveFrom?: string): Promise<PlanPolicyVerdict>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * The argv one read runs: `workspace <command> <args> <json flag>`. When the
 * args end in `--` and an operand (a search query), the JSON flag goes before
 * the `--`, so it is read as a flag and the query stays one operand, even one
 * that starts with `->`.
 */
export function readArgv(command: WorkspaceReadCommand, args: readonly string[]): string[] {
  return ["workspace", ...command.split(" "), ...withFlagsBeforeOperands(args, JSON_FLAGS[command])];
}

/** `args` with `flags` added before a `--`, or at the end when there is none. */
function withFlagsBeforeOperands(args: readonly string[], flags: readonly string[]): string[] {
  const dd = args.indexOf("--");
  return dd === -1 ? [...args, ...flags] : [...args.slice(0, dd), ...flags, ...args.slice(dd)];
}

/** behold#913: the argv plain search runs: `search <flags> --json -- <query>`. */
export function projectSearchArgv(args: readonly string[]): string[] {
  return [PROJECT_SEARCH_READ, ...withFlagsBeforeOperands(args, ["--json"])];
}

/** behold#926: the argv the catalog read runs: `[workspace] search --capabilities --json`. */
export function capabilitiesArgv(form: "workspace" | "project"): string[] {
  return [...(form === "workspace" ? ["workspace"] : []), ...CAPABILITIES_READ.split(" "), "--json"];
}

/**
 * The contract check every workspace document gets, or undefined when the
 * document is written to the contract behold reads.
 */
export function contractRefusal(doc: Record<string, unknown>, command: string): WorkspaceRefusal | undefined {
  if (doc.contract === WORKSPACE_CONTRACT) return undefined;
  const said = doc.contract === undefined ? "no contract version" : `contract ${JSON.stringify(doc.contract)}`;
  return {
    error: `chant ${OUTSIDE_WORKSPACE.includes(command) || command === CAPABILITIES_READ ? command : command === PLAIN_SEARCH ? PROJECT_SEARCH_READ : `workspace ${command}`} wrote a document with ${said}; behold reads contract ${WORKSPACE_CONTRACT}.`,
    code: "workspace-contract",
    remedy:
      doc.contract === undefined
        ? `Upgrade the workspace's chant to ${WORKSPACE_CHANT_FLOOR} or newer.`
        : "Upgrade behold: this chant writes a newer workspace contract than it knows.",
  };
}

/** The refusal code for a command: `workspace-ls`, `workspace-graph`, `workspace-intent`. */
const codeFor = (command: WorkspaceReadCommand): string => (command === "graph --intent" ? "workspace-intent" : `workspace-${command}`);

/** The argv one trunk read runs: `ci list <args> --json`, `release list <args> --json`. */
export function trunkArgv(command: TrunkReadCommand, args: readonly string[]): string[] {
  return [...command.split(" "), ...args, "--json"];
}

/** The argv the change-set read runs: `change-set show <digest> --member <member> --json`. */
export function changeSetArgv(digest: string, member: string): string[] {
  return ["change-set", "show", digest, "--member", member, "--json"];
}

/** The argv the points read runs: `workspace points --open --json`. */
export function pointsArgv(): string[] {
  return ["workspace", ...POINTS_READ.split(" "), "--json"];
}

/** The argv the health read runs: `lifecycle health <env> --json`. */
export function healthArgv(env: string): string[] {
  return [...HEALTH_READ.split(" "), env, "--json"];
}

/**
 * Check what the health read printed: a `chant-health/v1` document with the
 * fields behold reads. A project with no lexicon that reads health prints
 * nothing and says so, which is `health-none`, not a failure. A document
 * printed alongside a nonzero exit means chant could not build the project.
 */
export function healthDocumentOf(run: TransportRun, shown: string): HealthDocument {
  const remedy = `Run \`${shown}\` to see what it says.`;
  const said = run.stderr.trim().split("\n").slice(-3).join(" ");
  if (!run.stdout.trim()) {
    if (NO_HEALTH_READ.test(run.stderr)) throw new WorkspaceReadError({ error: `${shown} found no lexicon with a health read.`, code: "health-none", remedy: "aws, azure and gcp have one (chant#4177)." });
    throw new WorkspaceReadError({ error: `${shown} printed nothing (exit ${run.status ?? "killed"})${said ? `: ${said}` : ""}`, code: "lifecycle-health", remedy });
  }
  let doc: unknown;
  try {
    doc = JSON.parse(run.stdout);
  } catch {
    throw new WorkspaceReadError({ error: `${shown} printed something that is not JSON.`, code: "lifecycle-health", remedy });
  }
  if (isRecord(doc) && doc.schema !== HEALTH_SCHEMA) {
    throw new WorkspaceReadError({
      error: `${shown} wrote ${doc.schema === undefined ? "a document with no schema" : `a ${JSON.stringify(doc.schema)} document`}; behold reads ${HEALTH_SCHEMA}.`,
      code: "health-schema",
      remedy: doc.schema === undefined ? "Upgrade the project's chant." : "Upgrade behold: this chant writes a health document it does not know.",
    });
  }
  const problems = healthProblems(doc);
  if (problems.length) {
    const more = problems.length > 3 ? ` (and ${problems.length - 3} more)` : "";
    throw new WorkspaceReadError({ error: `${shown} wrote a health document behold cannot read: ${problems.slice(0, 3).join("; ")}${more}.`, code: "health-schema", remedy });
  }
  if (run.status !== 0) throw new WorkspaceReadError({ error: `${shown} could not build the project (exit ${run.status ?? "killed"})${said ? `: ${said}` : ""}`, code: "lifecycle-health", remedy });
  return doc as HealthDocument;
}

/** Check what one run printed: a JSON object written to the contract behold reads. */
function documentOf(run: TransportRun, shown: string, code: string, command: string): WorkspaceDocument {
  if (!run.stdout.trim()) {
    const said = run.stderr.trim().split("\n").slice(-3).join(" ");
    throw new WorkspaceReadError({ error: `${shown} printed nothing (exit ${run.status ?? "killed"})${said ? `: ${said}` : ""}`, code, remedy: `Run \`${shown}\` in the workspace root to see what it says.` });
  }
  let doc: unknown;
  try {
    doc = JSON.parse(run.stdout);
  } catch {
    throw new WorkspaceReadError({ error: `${shown} printed something that is not JSON.`, code, remedy: `Run \`${shown}\` in the workspace root to see what it says.` });
  }
  if (!isRecord(doc)) throw new WorkspaceReadError({ error: `${shown} printed JSON that is not an object.`, code, remedy: `Run \`${shown}\` in the workspace root.` });
  const refused = contractRefusal(doc, command);
  if (refused) throw new WorkspaceReadError(refused);
  return doc;
}

/** behold#815: the run index's text, read from `where`, as a contract 1 document, or a {@link WorkspaceReadError}. */
export function ciRunIndexOf(text: string, where: string): WorkspaceDocument {
  const remedy = "`chant ci runs --report-url <url> --json` prints the index as chant reads it.";
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new WorkspaceReadError({ error: `${where} is not JSON.`, code: "ci-runs", remedy });
  }
  if (!isRecord(doc)) throw new WorkspaceReadError({ error: `${where} is JSON that is not an object.`, code: "ci-runs", remedy });
  const refused = contractRefusal(doc, CI_RUNS_READ);
  if (refused) throw new WorkspaceReadError(refused);
  return doc;
}

/** The reader over `chant`. One read is one chant call. */
export function workspaceReader(chant: ChantTransport): WorkspaceReader {
  return {
    async read(command, args) {
      const argv = readArgv(command, args);
      return documentOf(await chant.run(argv), `chant ${argv.join(" ")}`, codeFor(command), command);
    },
    async readTrunk(command, args, dir) {
      const argv = trunkArgv(command, args);
      const run = await chant.run(argv, dir !== undefined ? { dir } : undefined);
      return documentOf(run, `chant ${argv.join(" ")}${dir !== undefined ? ` (in ${dir})` : ""}`, command.replace(" ", "-"), command);
    },
    async readChangeSet(digest, member) {
      const argv = changeSetArgv(digest, member);
      return documentOf(await chant.run(argv), `chant ${argv.join(" ")}`, "change-set-show", CHANGE_SET_READ);
    },
    async readPoints() {
      const argv = pointsArgv();
      return documentOf(await chant.run(argv), `chant ${argv.join(" ")}`, "workspace-points", POINTS_READ);
    },
    async readHealth(env, dir) {
      const argv = healthArgv(env);
      const run = await chant.run(argv, dir !== undefined ? { dir } : undefined);
      return healthDocumentOf(run, `chant ${argv.join(" ")}${dir !== undefined ? ` (in ${dir})` : ""}`);
    },
    async readProjectSearch(args, dir) {
      const argv = projectSearchArgv(args);
      const run = await chant.run(argv, dir !== undefined ? { dir } : undefined);
      return documentOf(run, `chant ${argv.join(" ")}${dir !== undefined ? ` (in ${dir})` : ""}`, "search", PLAIN_SEARCH);
    },
    async readCapabilities(form, dir) {
      const argv = capabilitiesArgv(form);
      const run = await chant.run(argv, dir !== undefined ? { dir } : undefined);
      return documentOf(run, `chant ${argv.join(" ")}${dir !== undefined ? ` (in ${dir})` : ""}`, "capabilities", CAPABILITIES_READ);
    },
    async readPromoteReport(member, state) {
      const argv = promoteReportArgv(member, state);
      return promoteReportOf(await chant.run(argv), `chant ${argv.join(" ")}`);
    },
    async readLedgerRuns(where) {
      const argv = ledgerRunsArgv(where);
      return documentOf(await chant.run(argv), `chant ${argv.join(" ")}`, "ledger-runs", LEDGER_RUNS_READ);
    },
    async readPlanPolicy(policyPath, plan, sensitive = [], resolveFrom) {
      return planPolicyVerdictOf(await chant.run(planPolicyArgv(policyPath, resolveFrom), { input: plan }), sensitive);
    },
  };
}

/**
 * The transport behold reads a workspace over: the root's own chant, run from
 * the root (ws-021), through `runChantRaw`. `env` merges over the process
 * environment for this one run, for a lens (src/chant.ts `envOverridesFor`).
 */
export function rootTransport(root: string, env?: Record<string, string>): ChantTransport {
  return {
    async run(argv, options) {
      // behold#1308: a run with stdin is the policy check; its stdout is capped, and a run past the cap reads as killed.
      const io = options?.input !== undefined ? { input: options.input, maxStdout: PLAN_POLICY_STDOUT_CAP } : {};
      const r = await runChantRaw(argv, options?.dir !== undefined ? resolve(root, options.dir) : root, env, io);
      return { status: r.overflow ? null : r.code, stdout: r.stdout, stderr: r.stderr };
    },
  };
}

/** The reader for a workspace root: {@link workspaceReader} over {@link rootTransport}. */
export function rootReader(root: string, env?: Record<string, string>): WorkspaceReader {
  return workspaceReader(rootTransport(root, env));
}

// ── behold#998: the streamed drift read ─────────────────────────────────────

/**
 * behold#998: `chant workspace drift --member <name> [--read <read>]
 * [--resource <addr>] --stream`, run at the workspace root. It prints chant's
 * drift stream (src/drift-tone.ts): NDJSON, one `drift-start`, a
 * `drift-record` per instance as its read finishes, one `drift-settle`. Unlike
 * every read above it is not one document, so it does not go through
 * {@link documentOf} or the read budget's buffered spawn: each stdout line is
 * decoded and handed on as it arrives, and a line that does not decode stops
 * the read. It is not in {@link BEHOLD_READS} (chant's conformance suite
 * lists documents, not streams). The non-streamed drift read is
 * `read("drift", driftArgs(ask))` (behold#995), one drift document with the
 * contract head, in {@link BEHOLD_READS}.
 */
export const DRIFT_STREAM_READ = "drift --stream";

export interface DriftStreamAsk {
  member: string;
  read?: string;
  resource?: string;
  /** behold#995: the environment a chant member's live read needs (`--env`). */
  env?: string;
}

/**
 * The arguments after `workspace drift`, shared by the streamed read and the
 * document read (behold#995, `read("drift", driftArgs(ask))`). Every value
 * comes after its flag, never as an operand.
 */
export function driftArgs(ask: DriftStreamAsk): string[] {
  return [
    "--member", ask.member,
    ...(ask.read ? ["--read", ask.read] : []),
    ...(ask.resource ? ["--resource", ask.resource] : []),
    ...(ask.env ? ["--env", ask.env] : []),
  ];
}

/** The argv the streamed drift read runs. */
export function driftStreamArgv(ask: DriftStreamAsk): string[] {
  return ["workspace", "drift", ...driftArgs(ask), "--stream"];
}

/** A transport that hands stdout over line by line. `stderr` is kept for the failure's words. */
export interface StreamTransport {
  stream(argv: string[], onLine: (line: string) => void): { done: Promise<{ status: number | null; stderr: string }>; kill(): void };
}

/** How one streamed read ended. `refused` is the first line that did not decode; the process is killed then. */
export interface DriftStreamEnd {
  status: number | null;
  stderr: string;
  refused?: string;
}

/**
 * Run one streamed drift read. Each decoded line goes to `onLine` the moment
 * chant prints it. A line that is not a drift line kills the read, since
 * nothing after it can be trusted to belong to the same stream.
 */
export function streamDrift(transport: StreamTransport, ask: DriftStreamAsk, onLine: (line: DriftLine) => void): { done: Promise<DriftStreamEnd>; kill(): void } {
  const argv = driftStreamArgv(ask);
  let refused: string | undefined;
  const run = transport.stream(argv, (text) => {
    if (refused !== undefined) return;
    let line: DriftLine;
    try {
      line = decodeDriftLine(text);
    } catch (e) {
      refused = `chant ${argv.join(" ")} printed a line behold cannot read: ${(e as Error).message}`;
      run.kill();
      return;
    }
    onLine(line);
  });
  return {
    done: run.done.then((r) => ({ ...r, ...(refused !== undefined ? { refused } : {}) })),
    kill: () => run.kill(),
  };
}

/**
 * The stream transport over the workspace root's own chant, or over `bin`
 * when given (`BEHOLD_DRIFT_CHANT`, for a chant built ahead of its release and
 * for the e2e's fake). Killed by its process group, as a scheduled read is.
 */
export function rootStreamTransport(root: string, bin?: string): StreamTransport {
  return {
    stream(argv, onLine) {
      const grouped = process.platform !== "win32";
      const proc = spawn(bin ?? resolveChant(root).bin, argv, { cwd: root, stdio: ["ignore", "pipe", "pipe"], ...(grouped ? { detached: true } : {}) });
      const err: Buffer[] = [];
      proc.stderr.on("data", (d: Buffer) => err.push(d));
      pipeLines(proc.stdout, onLine);
      const done = new Promise<{ status: number | null; stderr: string }>((res) => {
        proc.on("error", (e) => res({ status: 127, stderr: e.message }));
        proc.on("close", (code) => res({ status: code, stderr: Buffer.concat(err).toString("utf8") }));
      });
      const kill = (): void => {
        try {
          if (grouped && proc.pid) process.kill(-proc.pid, "SIGTERM");
          else proc.kill("SIGTERM");
        } catch {
          /* already gone */
        }
      };
      return { done, kill };
    },
  };
}
