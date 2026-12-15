// The cold-start guide (behold#1273): the panel's "Cold start" tab. It carries
// someone who has a repository of Terraform folders, live resources in an AWS
// account and no state, to a state file or tags again.
//
// Six steps: open, list, check, pair, choose, done. The first four only read
// (and write the pairs files on this computer). At step 5 the person chooses
// how to own the resources, before anything is written anywhere:
//
//   - Get my state back (the default): import blocks from the pairs, the
//     folder's cloud block replaced with a backend the person names (shown as
//     a diff and confirmed), terraform init and plan run here, and terraform
//     apply run by the person. No tag is written and no bucket of ours is
//     needed.
//   - Move to a new backend: the state moves to marker tags on
//     every resource and a records bucket for what tags cannot hold. No state
//     file, no state lock. It needs a records bucket the person creates and
//     permission to tag, and the person runs the one line per folder that
//     writes the tags.
//
// behold runs every step that only reads, or writes files on this computer, on
// a button, folder by folder, with the output shown as it comes
// (src/cold-start-run.ts holds the fixed table). It never runs an apply or the
// line that writes tags: those lines are shown to copy and have no button.
// Every run's line sits beside its button, so a person who prefers their
// terminal loses nothing.
//
// Same discipline as web/carve-steps.js: everything the guide DECIDES lives in
// a pure function that takes data and returns data, tested next door in
// cold-start-steps.test.js; the DOM half at the bottom is the smoke test's.
// What the guide keeps itself is client-side (the step, the values typed, the
// choice, the names given to folders and the two ticks, per project in the
// browser's storage). Runs and their output are kept by the server, so a
// closed browser or a restarted behold loses neither.

import { pairingCounts, pairingGroups } from "./pairing-view.js";
import { drawOverlaySvg } from "./index-diff.js";
import { afterTag, outputReads, outputsHold, statelessDone } from "./cold-start-outputs.js";

/** The six steps, in order. `id` is the stable handle (tests, the smoke). */
export const COLD_START_STEPS = [
  { id: "open", label: "Open", blurb: "Stop the service that held your state from running on this repository. Then see the folders of Terraform code behold found." },
  { id: "list", label: "List", blurb: "behold lists the resources in your cloud account. It needs read access only." },
  { id: "check", label: "Check", blurb: "Find the lines in each folder that still use the service that held your state. Each comes with its fix." },
  { id: "pair", label: "Match", blurb: "Match each resource in your code to the one in your account. Each folder gets a file of matches." },
  { id: "choose", label: "Choose", blurb: "Choose how terraform keeps track of your resources from now on. Your cloud account is as you found it." },
  { id: "done", label: "Done", blurb: "List your account again and compare it with the first listing." },
];

/** The two endings, the first the default. */
export const ENDINGS = [
  {
    id: "state",
    label: "Get my state back",
    text: "terraform imports every matched resource into a new state in an S3 bucket of yours or a local file. You run terraform as before. Your resources stay as they are.",
    needs: "terraform on this computer. Credentials that read the resources. A place for the state.",
    changes: "Each folder gets an imports file. Its cloud block becomes the backend you name. You see each edit first. Your terraform apply writes the new state.",
  },
  {
    id: "stateless",
    label: "Move to a new backend",
    text: "Your state moves to a new backend. It lives on the resources as two tags: tofu-estate and tofu-address. A records bucket holds what tags cannot. There is no state file to lose. There is no state lock. The tool runs your plans from then on.",
    needs: "Permission to tag every resource. A records bucket you create.",
    changes: "Each folder gets an estate.chdf.hcl. The line you run writes the tags on every matched resource. Your plans then run on that tool.",
  },
];

/** The listing's prefix: the scoped package name, so it runs with nothing installed. */
export const BEHOLD = "npx @intentius/behold";

/** What step 1 asks to be ticked before anything is written. */
export const CUT_OFF = [
  { key: "platform", text: "I removed the hosted platform's webhook or app from the repositories." },
  { key: "role", text: "I removed the hosted platform's cloud role or its permission to change these resources." },
];

/** A fresh guide: at step one, with nothing typed and nothing ticked. */
export function initialColdStartState() {
  return {
    step: 0,
    choice: "",
    inputs: { account: "", regions: "", log: "", stateWhere: "s3", stateBucket: "", statePrefix: "", stateRegion: "", bucket: "", bucketRegion: "", records: "", stateLayout: "keys" },
    estates: {},
    leftOut: {},
    cut: { platform: false, role: false },
    // Go on with the writes although git is not clean, or there is no git.
    gitAck: false,
    // Per folder: { asked, several, list: [{ name, varFile, vars, account, estate }] }.
    deployments: {},
    // Per unit: the plan (its time) whose in-place changes the person has read.
    readChanges: {},
    ticks: {},
    // Per unit: the plan (its time) and the secrets the person chose to overwrite in it. Nothing else answers these.
    overwrites: {},
    // Per unit: a variables file the person pointed at, for a folder deployed once.
    varFiles: {},
    // Per unit, per address: what to do about a value that lived only in the state ("import", "accept", "leave").
    generated: {},
  };
}

// ---------------------------------------------------------------------------
// Units. A folder deployed more than once (dev, stage, prod on the hosted
// platform) is one unit per deployment everywhere in the guide: its own
// pairing, pairs file, check, imports file, state and status. A folder
// deployed once is one unit, keyed by the folder.
// ---------------------------------------------------------------------------

/** A deployment's name: it goes into file names and a state key. */
export const DEPLOYMENT = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** A unit's key: the folder, or `<folder>#<deployment>`. */
export const unitKeyOf = (root, deployment = "") => (deployment ? `${root}#${deployment}` : root);

/** The answer that puts a set-aside block of a unit back: Done, --status and the report print the same flag. */
export const putBackFlag = (key, address) => `--answer ${shellWord(`put-back.${String(key).replace(/^\.(?=#|$)/, "root")}.${String(address).replace(/\[[^\]]*\]$/, "")}=write`)}`;

/** The pairs file of a unit, as the pairing view finds it beside the folder. */
export const pairsFileOf = (deployment = "") => (deployment ? `${deployment}.pairs.jsonl` : "pairs.jsonl");
export const importsFileOf = (deployment = "") => (deployment ? `imports.${deployment}.tf` : "imports.tf");

/** Whether to ask if a folder was deployed more than once: its cloud block hints at it, it has more than one variables file, or the person already said so. */
export function asksDeployments(state, root) {
  const d = (state.deployments && state.deployments[root.dir]) || {};
  return !!(root.deploymentHint || (Array.isArray(root.tfvars) && root.tfvars.length > 1) || d.several);
}

/** What the person said of a folder's deployments, with the question still open when the code hints at several. */
export function deploymentsOf(state, root) {
  const d = (state.deployments && state.deployments[root.dir]) || {};
  const list = (d.list || []).filter((x) => x && DEPLOYMENT.test(x.name || ""));
  const hint = root.deploymentHint || null;
  const several = !!(d.several || hint);
  return {
    asked: !!d.asked || !!hint,
    several,
    hint,
    list: several ? list : [],
    // A hint means names are required: the folder cannot go on as one unit.
    open: several && !list.length,
  };
}

/** The question for a folder, in plain words, or "" when none is asked. */
export function deploymentQuestion(root, facts) {
  const name = folderLabel(root.dir, facts);
  if (root.deploymentHint === "tags") return `${name} picks its workspaces by tags. That means several deployments. Name each one.`;
  if (root.deploymentHint === "prefix") return `${name} picks its workspaces by a name prefix. That means several deployments. Name each one.`;
  return `Was ${name} deployed more than once?`;
}

/** A server unit's facts: the folder's own for its one deployment, else the deployment's. */
function unitData(root, deployment) {
  if (!deployment) return { ...root, deployment: "", pairs: "pairs.jsonl", imports: "imports.tf" };
  const u = (root.units && root.units[deployment]) || {};
  return { pairsFile: null, importsFile: false, plan: null, planUpdates: [], planRead: null, dryRun: null, importsRun: null, release: null, prepared: false, pairs: pairsFileOf(deployment), imports: importsFileOf(deployment), ...u, deployment, dir: root.dir, root };
}

/** Every unit, folder by folder: { key, dir, deployment, dep, label, data }. */
/** A folder as a person names it: the repository root by the repository's own directory name, never ".". */
export function folderLabel(dir, facts) {
  if (dir !== "." && dir) return dir;
  const repo = String((facts && facts.files && facts.files.dir) || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  return repo || "the repository root";
}

export function unitsOf(state, facts) {
  const out = [];
  for (const r of rootsOf(facts)) {
    const d = deploymentsOf(state, r);
    const name = folderLabel(r.dir, facts);
    if (d.several && d.list.length) {
      for (const dep of d.list) out.push({ key: unitKeyOf(r.dir, dep.name), dir: r.dir, deployment: dep.name, dep, label: `${name} (${dep.name})`, data: unitData(r, dep.name), root: r });
    } else out.push({ key: r.dir, dir: r.dir, deployment: "", dep: null, label: name, data: unitData(r, ""), root: r });
  }
  return out;
}

/** Has the hosted platform been cut off, as far as the two ticks say? */
export function cutOffDone(cut) {
  return !!(cut && CUT_OFF.every((c) => cut[c.key] === true));
}

// ---------------------------------------------------------------------------
// What a person types. Only a value of the shape its flag takes is used;
// anything else leaves the placeholder and says why.
// ---------------------------------------------------------------------------

const ACCOUNT = /^\d{12}$/;
const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d$/;
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
// The marker grammar: a folder's name goes on every resource it owns as a tag.
const ESTATE = /^[a-z][a-z0-9-]{0,127}$/;

/** The patterns the server checks too (src/cold-start-run.ts); its test holds the two equal. */
export const COLD_START_PATTERNS = { ACCOUNT, REGION, BUCKET, ESTATE };

/** Regions as a list: commas or spaces between them. */
export function regionList(text) {
  return String(text || "")
    .split(/[\s,]+/)
    .filter(Boolean);
}

/** What is wrong with the typed values, by field. An empty field is not wrong, only not given. */
export function inputProblems(inputs, estates = {}) {
  const out = {};
  const i = inputs || {};
  const bucket = (v) => String(v || "").replace(/^s3:\/\//, "");
  if (i.account && !ACCOUNT.test(i.account)) out.account = "An AWS account id is twelve digits.";
  if (i.regions && !regionList(i.regions).every((r) => REGION.test(r))) out.regions = "Regions are names like us-east-1 with commas between them.";
  if (i.bucket && !BUCKET.test(bucket(i.bucket))) out.bucket = "A bucket name is 3 to 63 characters: lowercase letters with digits, dots and hyphens.";
  if (i.stateBucket && !BUCKET.test(bucket(i.stateBucket))) out.stateBucket = "A bucket name is 3 to 63 characters: lowercase letters with digits, dots and hyphens.";
  if (i.bucketRegion && !REGION.test(i.bucketRegion)) out.bucketRegion = "A region is a name like us-east-1.";
  if (i.stateRegion && !REGION.test(i.stateRegion)) out.stateRegion = "A region is a name like us-east-1.";
  for (const [root, name] of Object.entries(estates || {})) if (name && !ESTATE.test(name)) out[`estate:${root}`] = "A name starts with a lowercase letter. It holds lowercase letters with digits and hyphens.";
  return out;
}

const given = (inputs, field, pattern) => {
  const v = (inputs && inputs[field]) || "";
  return v && pattern.test(v) ? v : "";
};

/** The account the newest listing is of (`cloud/aws/<account>/...`), or "". */
export function listedAccount(graph) {
  const src = indexSources(graph)[0];
  const a = src ? String(src.scopeKey).split("/")[2] : "";
  return ACCOUNT.test(a || "") ? a : "";
}

/** The account for a command: typed, else the newest listing's, else "". */
export function accountFor(inputs, graph) {
  return given(inputs, "account", ACCOUNT) || listedAccount(graph);
}

/** Regions for the listing: typed, else the repository's literal provider regions (behold#1270). */
export function listRegions(inputs, files) {
  const typed = regionList(inputs && inputs.regions);
  if (typed.length && typed.every((r) => REGION.test(r))) return typed;
  return (files && files.declared && files.declared.regions) || [];
}

/** The regions field's hint: the regions the code names, else the region of the person's own AWS setup, else none. */
export function regionsHint(inputs, files) {
  const declared = listRegions(inputs, files);
  if (declared.length) return declared.join(",");
  return (files && files.declared && files.declared.callerRegion) || "";
}

/** The values a run is sent with: the typed ones, with the account and regions as the lines show them, and the unit's own when it is a deployment. */
export function runInputs(state, files, graph, unit = null) {
  const i = state.inputs || {};
  const first = listRegions(i, files)[0] || "";
  const dep = unit && unit.dep;
  return {
    account: (dep && ACCOUNT.test(dep.account || "") && dep.account) || accountFor(i, graph),
    deployment: dep ? dep.name : "",
    varFile: (dep && dep.varFile) || (unit && state.varFiles && state.varFiles[unit.key]) || "",
    vars: (dep && dep.vars) || "",
    stateLayout: i.stateLayout === "workspaces" ? "workspaces" : "keys",
    estate: unit ? estateForUnit(state, unit) : "",
    regions: listRegions(i, files).join(","),
    log: i.log || "",
    stateWhere: i.stateWhere || "s3",
    stateBucket: String(i.stateBucket || "").replace(/^s3:\/\//, ""),
    statePrefix: i.statePrefix || "",
    stateRegion: given(i, "stateRegion", REGION) || first,
    bucket: String(i.bucket || "").replace(/^s3:\/\//, ""),
    bucketRegion: given(i, "bucketRegion", REGION) || first,
    // Where the records go, as --records named it: a run, and the estate file's write, carry it.
    ...(i.records ? { records: String(i.records) } : {}),
  };
}

/** The name a folder is marked with: typed for it, else the one behold suggests. */
export function estateFor(state, root) {
  return (state.estates && state.estates[root.dir]) || root.suggestedEstate || "";
}

/** The name a unit's resources are marked with: a deployment's own (typed, else the folder's with the deployment after it). */
export function estateForUnit(state, unit) {
  if (!unit.deployment) return unit.root && unit.root.estateFile && unit.root.estateFile.estate ? unit.root.estateFile.estate : estateFor(state, unit.root || { dir: unit.dir });
  return (unit.dep && unit.dep.estate) || (state.estates && state.estates[unit.key]) || `${(unit.root && unit.root.suggestedEstate) || unit.dir}-${unit.deployment}`.slice(0, 128);
}

// ---------------------------------------------------------------------------
// The lines. Exactly the ones the steps show.
// ---------------------------------------------------------------------------

/** Steps 2 and 6: `npx @intentius/behold index aws --account <id> --regions <regions>`. */
export function indexCommand(inputs, files, graph) {
  const regions = listRegions(inputs, files);
  return `${BEHOLD} index aws --account ${accountFor(inputs, graph) || "<id>"} --regions ${regions.length ? regions.join(",") : "<regions>"}`;
}

/** What a person types for the tool that marks resources: its name on PATH, else its full path. */
export function engineCommand(runs) {
  return (runs && runs.engine && runs.engine.command) || "choudoufu";
}

/** One argument as a person pastes it into bash or zsh: as is when every character is plain, else in single quotes. */
export const shellWord = (w) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(String(w)) && !String(w).startsWith("=") ? String(w) : `'${String(w).replace(/'/g, `'\\''`)}'`);

const inRoot = (root, line) => (root === "." || !root ? line : `cd ${shellWord(root)} && ${line}`);

/** A deployment's variables flags, as the person types them (typed values have no file in the folder, so they are named). */
function varFlags(dep) {
  if (!dep) return "";
  return `${dep.varFile ? ` ${shellWord(`-var-file=${dep.varFile}`)}` : ""}${dep.vars && dep.vars.trim() ? " -var-file=<a file with the values you typed>" : ""}`;
}

/**
 * Get the state back, per unit: the apply the person runs. With a saved plan
 * it applies exactly the plan the guide read; terraform refuses it if anything
 * changed since. Else the folder's plain apply, with a deployment's variables
 * and workspace.
 */
export function applyLine(root, unit = null, planFile = "") {
  if (planFile) return inRoot(root, `${unit && unit.deployment && unit.layout === "workspaces" ? `TF_WORKSPACE=${shellWord(unit.deployment)} ` : ""}terraform apply ${shellWord(planFile)}`);
  const dep = unit && unit.dep;
  return inRoot(root, `${dep && unit.layout === "workspaces" ? `TF_WORKSPACE=${dep.name} ` : ""}terraform apply${varFlags(dep)}`);
}

const estateFlag = (unit, estate) => (unit && unit.deployment && estate ? ` -estate=${estate}` : "");

/** The setting that points the engine at its data home (src/cold-start-run.ts ENGINE_DATA_HOME). */
export const ENGINE_DATA_HOME = "CHOUDOUFU_DATA_HOME";


/**
 * The environment a person's engine line needs to find what behold's runs
 * prepared: the unit's data home, where its providers and modules are. ""
 * before the server names it.
 */
export function engineEnv(unit) {
  const home = unit && unit.data && unit.data.engineHome;
  return home ? `${ENGINE_DATA_HOME}=${shellWord(home)} ` : "";
}

/**
 * The values a person's line needs set: the ones behold's dry run got as
 * TF_VAR_<name>. `plain` are shown with their value ({name, value}); `named`
 * are shown by name only, never a value. "" when none.
 */
export function engineVarsLine(plain, named = []) {
  const p = [...(plain || [])].sort((a, b) => (a.name < b.name ? -1 : 1)).map((x) => `TF_VAR_${x.name}=${shellWord(x.value)}`);
  const s = [...(named || [])].sort().map((x) => `TF_VAR_${x}`);
  if (p.length && s.length) return `Before it, set ${p.join(" ")} in that shell, and ${s.join(", ")} to the values you gave behold. The dry run had them.`;
  if (p.length) return `Before it, set ${p.join(" ")} in that shell. The dry run had these values.`;
  return s.length ? `Before it, set ${s.join(", ")} in that shell to the values you gave behold. The dry run had them.` : "";
}

/** Move to a new backend, per unit: the one line that writes tags, for the person to run, with the data home its dry run used. */
export function approveLine(root, runs, unit = null, estate = "") {
  return inRoot(root, `${engineEnv(unit)}${engineCommand(runs)} live-import -ids=${pairsFileOf(unit && unit.deployment)}${estateFlag(unit, estate)}${varFlags(unit && unit.dep)} -approve`);
}

/** Move to a new backend, per unit: the plan from now on. */
export function planLine(root, runs, unit = null, estate = "") {
  return inRoot(root, `${engineCommand(runs)} plan${estateFlag(unit, estate)}${varFlags(unit && unit.dep)}`);
}

/**
 * Move to a new backend, per unit: the plan a person runs from the repository
 * root in a fresh shell. The engine sets the folder up first (its lock file,
 * providers and modules, in the folder), then plans with the estate name, the
 * deployment's variables file and `flags` (each non-secret value behold was
 * given, as -var). It asks for nothing: a value it lacks stops the plan.
 */
export function runnablePlanLine(root, runs, unit = null, estate = "", flags = []) {
  const cmd = engineCommand(runs);
  const dep = unit && unit.dep;
  const file = dep && dep.varFile ? ` ${shellWord(`-var-file=${dep.varFile}`)}` : "";
  return inRoot(root, `${cmd} init -input=false && ${cmd} plan -input=false${estateFlag(unit, estate)}${file}${flags.map((f) => ` ${f}`).join("")}`);
}

/** The sentence that names the engine a printed line runs: its name on PATH, or the file behold ran. */
export function engineWhich(runs) {
  const cmd = engineCommand(runs);
  return cmd.includes("/") ? `The line runs the engine behold ran, by its path: ${cmd}.` : `The line runs ${cmd} from your PATH, the engine behold ran.`;
}

/** Move to a new backend, per unit: the apply from now on, with the same name and values as its plan. */
export function engineApplyLine(root, runs, unit = null, estate = "") {
  return inRoot(root, `${engineCommand(runs)} apply${estateFlag(unit, estate)}${varFlags(unit && unit.dep)}`);
}

/** Move to a new backend, the way back: the dry run that lists what would be removed, and the line that removes it (the person's). */
export function releaseLines(root, runs, unit = null, estate = "") {
  const base = `${engineEnv(unit)}${engineCommand(runs)} live-release${estateFlag(unit, estate)}${varFlags(unit && unit.dep)}`;
  return { dry: inRoot(root, base), approve: inRoot(root, `${base} -approve`) };
}

/** The line that makes a bucket. behold never runs it: it is a cloud write. */
export function createBucketLine(bucket, region) {
  const b = bucket || "<bucket>";
  const r = region || "<region>";
  return `aws s3api create-bucket --bucket ${b} --region ${r}${r !== "us-east-1" && r !== "<region>" ? ` --create-bucket-configuration LocationConstraint=${r}` : ""}`;
}

/** The days a records bucket keeps an overwritten or deleted record: the lifecycle rule's NoncurrentDays. */
export const RECORDS_RECOVERY_DAYS = 30;

/**
 * The lines that make a records bucket the engine takes: the bucket,
 * versioning on, a lifecycle rule that expires noncurrent versions, and the
 * public access block. behold never runs them: they are cloud writes.
 */
export function recordsBucketLines(bucket, region, days = RECORDS_RECOVERY_DAYS) {
  const b = bucket || "<bucket>";
  const at = region ? ` --region ${region}` : "";
  const rule = JSON.stringify({ Rules: [{ ID: "records-recovery-window", Status: "Enabled", Filter: { Prefix: "" }, NoncurrentVersionExpiration: { NoncurrentDays: days } }] });
  return [
    createBucketLine(bucket, region),
    `aws s3api put-bucket-versioning --bucket ${b}${at} --versioning-configuration Status=Enabled`,
    `aws s3api put-bucket-lifecycle-configuration --bucket ${b}${at} --lifecycle-configuration '${rule}'`,
    `aws s3api put-public-access-block --bucket ${b}${at} --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true`,
  ];
}

/** The setting of the engine's bucket check each of recordsBucketLines' lines sets, by index. */
const BUCKET_SETTING_LINE = { versioning: 1, lifecycle: 2, public_access_block: 3 };

/**
 * The lines that set what a records bucket the engine read lacks: one per
 * failing setting, in recordsBucketLines' order. A setting with no line of
 * its own gives every setting's line. The bucket is there, so no line makes it.
 */
export function bucketFixLines(record, bucket, region) {
  const all = recordsBucketLines(bucket, region);
  const failing = (record && record.bucketCheck && record.bucketCheck.failing) || [];
  const at = failing.map((f) => BUCKET_SETTING_LINE[f.setting]);
  if (!at.length || at.some((i) => i === undefined)) return all.slice(1);
  return [...new Set(at)].sort().map((i) => all[i]);
}

/** Said with the bucket lines: what the lifecycle rule's days mean. */
export const RECORDS_RECOVERY_LINE = `The ${RECORDS_RECOVERY_DAYS} days in the lifecycle rule are the recovery window: a record deleted or overwritten by mistake comes back from its old version for that long.`;

/** The records bucket check, read: "" when the engine takes the bucket, else what it refused, one line per setting. */
export function bucketProblems(record) {
  const c = record && record.bucketCheck;
  if (!c || c.correct) return [];
  return c.failing.length ? c.failing.map((f) => `${f.setting}: ${f.found}.`) : ["The engine refuses the bucket as it is."];
}

/** Get the state back, at the end: the line that removes what the pairing and the import left in a folder. */
export function cleanupLine(root, files) {
  return files && files.length ? inRoot(root, `rm ${files.join(" ")}`) : "";
}

/** The closing page. */
export const EXPORT_COMMAND = `${BEHOLD} export --cold-start`;

/** A `pairs v1` hand line, or undefined when either half is empty. */
export function handPairLine(address, id) {
  const a = String(address || "").trim();
  const i = String(id || "").trim();
  if (!a || !i) return undefined;
  return JSON.stringify({ address: a, id: i, from: "hand" });
}

/** Whether `text` is one valid line of a pairs v1 file. */
export function isPairsLine(text) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return false;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  if (typeof v.address !== "string" || !v.address || typeof v.id !== "string" || !v.id) return false;
  if (v.from !== undefined && !(typeof v.from === "string" && /^(hand|config|index:.+|log:.+|show-json:.+)$/.test(v.from))) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Git, before the first write in the repository. behold never commits: it
// shows the lines, and the person can go on anyway.
// ---------------------------------------------------------------------------

/** The runs that write in the repository (the rest only read, or write in behold's cache). */
export const WRITE_RUNS = ["logpairs", "pair", "imports", "pairimports", "tfinit"];

/** Files the guide never changes, said with the git check. */
export const NEVER_CHANGED = ".terraform.lock.hcl or any file outside the list of what it wrote";

/** The guide's own files, which do not count as someone's uncommitted work. */
const guideFile = (file, written) => (written || []).some((w) => w.file === file) || /(^|\/)((?:[a-z0-9_-]+\.)?pairs\.jsonl(\.report\.json)?|imports(\.[a-z0-9_-]+)?\.tf|estate\.chdf\.hcl)$/.test(file);

/**
 * Where git stands before a write, and what to do. `ok` is true when writes
 * may go on: everything committed, or the person ticked to go on anyway.
 * Statuses: unknown (not read yet), no-repo, dirty, clean, acked.
 */
export function gitGate(git, state, written = []) {
  const acked = !!(state && state.gitAck);
  if (!git) return { status: acked ? "acked" : "unknown", ok: acked, text: "Checking git...", lines: [], files: [] };
  if (!git.repo) {
    return {
      status: acked ? "acked" : "no-repo",
      ok: acked,
      text: git.why ? `behold could not read git here (${git.why}). An undo of the guide's writes may be hard.` : "This folder is outside git. An undo of the guide's writes will be hard.",
      fix: "Make it a repository with the lines below. Or tick to go on anyway.",
      lines: ["git init", 'git add -A && git commit -m "Before the cold start"'],
      files: [],
    };
  }
  const files = (git.changes || []).filter((c) => !guideFile(c.file, written)).map((c) => c.file);
  const branchLine = `git switch -c cold-start`;
  if (files.length) {
    return {
      status: acked ? "acked" : "dirty",
      ok: acked,
      text: `${files.length} file${files.length === 1 ? " has" : "s have"} changes not committed: ${files.slice(0, 8).join(", ")}${files.length > 8 ? `, and ${files.length - 8} more` : ""}. Commit them and start a branch before the guide writes. Its changes then stand apart. Run these yourself:`,
      fix: "Then check again. Or tick to go on anyway.",
      lines: ['git add -A && git commit -m "Before the cold start"', branchLine],
      files,
    };
  }
  const onMain = /^(main|master|trunk)$/.test(git.branch || "");
  return { status: "clean", ok: true, text: `Everything is committed${git.branch ? ` on ${git.branch}` : ""}.${onMain ? " Start a branch first:" : ""}`, lines: onMain ? [branchLine] : [], files: [] };
}

/** The block a write run shows while git is not settled, or "". */
export function gitBlock(run, gate) {
  if (!WRITE_RUNS.includes(run) || !gate || gate.ok) return "";
  return gate.status === "unknown" ? "" : gate.text;
}

/** Every file the guide wrote: the git line that puts back what git tracks, and each new file by name. */
export function undoFacts(written, git) {
  const list = written || [];
  const repo = !!(git && git.repo);
  const changes = git && Array.isArray(git.changes) ? git.changes : null;
  // git puts back only a file it tracks; without its list of changes, an edited file counts as tracked. Never a deleting command: new files are named.
  const tracked = (file) => repo && (!changes || changes.some((c) => c && c.file === file && /[MDR]/.test(String(c.status)) && !/\?/.test(String(c.status))));
  const edited = list.filter((w) => w.how === "edited").map((w) => w.file);
  const back = edited.filter(tracked);
  const created = [...list.filter((w) => w.how === "created").map((w) => w.file), ...(repo && changes ? edited.filter((f) => !tracked(f)) : [])];
  return {
    files: list,
    removed: list.filter((w) => w.how === "removed").map((w) => w.file),
    back,
    line: back.length ? `git checkout -- ${back.map(shellWord).join(" ")}` : "",
    created,
    note: !list.length ? "The guide's list of written files is empty." : !repo && edited.length ? `Git is absent here. To put ${edited.join(" and ")} back from the copies behold kept: behold cold-start --undo --restore` : "",
  };
}

/** Said once, before the first apply line of the stock ending. */
export const OLD_STATE_NOTE = "Keep any old copy of the state file you find. The new state goes in a new place.";

/** Said with a printed apply line: behold's saved plan ends with its session, so the line is terraform's own apply. */
export const APPLY_PLANS_AGAIN = "terraform plans again and asks for yes before it writes. A sensitive variable takes its value from TF_VAR_<name> in that shell.";

// ---------------------------------------------------------------------------
// Reads of another folder's state. A folder that reads another's outputs
// waits for that folder: the order puts each folder after the ones it reads.
// ---------------------------------------------------------------------------

const READ_KINDS = ["remote_state", "outputs_read"];

/**
 * Per folder: what it reads and from which folder, in plain words; and the
 * order to do the folders in. Reads come from the code (each root's `reads`);
 * a finding of the check names a read the code reading missed, by file and line.
 */
export function readsFacts(facts) {
  const roots = rootsOf(facts);
  const dirs = roots.map((r) => r.dir);
  const per = {};
  const waits = {};
  for (const r of roots) {
    const reads = (r.reads || []).map((x) => ({ address: x.address, kind: x.kind, file: x.file, line: x.line, upstream: x.upstream || "", outputs: x.outputs || [], backend: x.backend || "", key: x.key || "", ...(x.estate ? { estate: x.estate } : {}) }));
    for (const f of r.findings || []) {
      if (!READ_KINDS.includes(f.kind)) continue;
      if (reads.some((x) => (f.address && x.address === f.address) || (x.file === f.file && x.line === f.line))) continue;
      reads.push({ address: f.address || "", kind: f.kind, file: f.file, line: f.line, upstream: "", outputs: [], backend: "", key: "" });
    }
    const ups = [...new Set(reads.map((x) => x.upstream).filter(Boolean))];
    waits[r.dir] = ups;
    per[r.dir] = {
      reads: reads.map((x) => ({
        ...x,
        values: x.outputs.map((o) => `${x.address}.${x.kind === "tfe_outputs" || x.kind === "terraform_estate_outputs" ? "values" : "outputs"}.${o}`),
        text: x.upstream
          ? `${x.address} (${x.file}${x.line ? `:${x.line}` : ""}) reads values from ${x.upstream}.`
          : x.kind === "terraform_estate_outputs"
            ? `${x.address} (${x.file}${x.line ? `:${x.line}` : ""}) reads the outputs estate ${x.estate || "(unnamed)"} publishes, and no folder here names that estate.`
            : `${x.address || "A read"} (${x.file}${x.line ? `:${x.line}` : ""}) reads a workspace's state from outside this repository. Pass the values it reads as variables.`,
      })),
      waitsFor: ups,
      line: ups.length ? `This folder reads values from ${ups.join(" and ")}; finish ${ups.length === 1 ? ups[0] : "those"} first.` : "",
    };
  }
  const order = folderOrder(dirs, waits);
  return { per, order, waits, line: order.length > 1 && Object.values(waits).some((w) => w.length) ? `Do the folders in this order: ${order.join(", ")}.` : "" };
}

/**
 * The folders, each after every folder it reads. Folders that read nothing
 * come first, then the ones that read only those, and so on; found order
 * within each tier. A cycle keeps the rest in found order.
 */
export function folderOrder(dirs, waits) {
  const depth = new Map();
  const visiting = new Set();
  const visit = (d) => {
    if (depth.has(d)) return depth.get(d);
    if (visiting.has(d)) return 0;
    visiting.add(d);
    let n = 0;
    for (const u of waits[d] || []) if (u !== d && dirs.includes(u)) n = Math.max(n, visit(u) + 1);
    visiting.delete(d);
    depth.set(d, n);
    return n;
  };
  for (const d of dirs) visit(d);
  return dirs.map((d, i) => [d, i]).sort((a, b) => depth.get(a[0]) - depth.get(b[0]) || a[1] - b[1]).map(([d]) => d);
}

/** The variables a reading folder can take instead of the read, each named as the code reads it. */
export function readVariables(read) {
  if (!read.values.length) return `Find each place the code reads ${read.address || "the read"} and pass that value as a variable.`;
  return `Pass each value it reads as a variable to do this folder before ${read.upstream || "the folder it reads"}: ${read.values.join(", ")}.`;
}

/**
 * The engine's machine-readable reasons a plan could not run because of a
 * read: `plan.blocked` with condition remote_state_unreachable and its reads,
 * and, tolerated, a list of {kind:"remote_state", address, file, line, message}.
 */
export function blockedReads(doc) {
  if (!doc || typeof doc !== "object") return [];
  const plan = doc.plan || {};
  const out = [];
  if (plan.blocked && plan.blocked.condition === "remote_state_unreachable") for (const r of plan.blocked.reads || []) out.push({ address: r.address || "", file: r.file || "", line: r.line || 0, reason: r.reason || "" });
  for (const c of [...(Array.isArray(doc.conditions) ? doc.conditions : []), ...(Array.isArray(plan.conditions) ? plan.conditions : [])]) {
    if (c && c.kind === "remote_state" && !out.some((o) => o.address === c.address)) out.push({ address: c.address || "", file: c.file || "", line: c.line || 0, reason: c.message || "" });
  }
  return out;
}

/** A blocked read in words: which folder to finish first, never a failure. */
export function blockedText(b, reads, stateless = false) {
  const read = (reads || []).find((x) => x.address === b.address) || null;
  const up = read && read.upstream;
  const where = `${b.address}${b.file ? ` (${b.file}${b.line ? `:${b.line}` : ""})` : ""}`;
  if (stateless && up && read.kind === "terraform_remote_state") return `${where} reads ${up}'s state. Move ${up} first. Then behold moves this read onto the outputs ${up} publishes.`;
  if (stateless) return `${where} reads ${up || "another folder"}'s state. Pass the values it reads as variables. Then dry run again.${read && read.values.length ? ` The values: ${read.values.join(", ")}.` : ""}`;
  return up ? `Finish ${up} first, or repoint the read: ${where} reads ${up}'s state.` : `${where} reads a state out of behold's reach. Pass the values it reads as variables.`;
}

// ---------------------------------------------------------------------------
// Where the state will live, checked before the backend edit.
// ---------------------------------------------------------------------------

/** The state target's answer in words: refused when the key holds something. */
export function targetView(answer) {
  if (!answer) return null;
  if (answer.error) return { status: "error", refused: false, text: answer.error, checks: [] };
  const t = answer.target;
  if (!t) return null;
  const fail = (t.checks || []).find((c) => c.status === "fail");
  return { status: fail ? "refused" : "ok", refused: t.empty === false || !!fail, occupied: t.empty === false, where: t.where, lockfile: !!t.lockfile, text: fail ? fail.text : `The state will be at ${t.where}.`, fix: fail ? fail.fix || "" : "", checks: t.checks || [] };
}

// ---------------------------------------------------------------------------
// A run, as the guide shows it: one headline and exactly one next action for
// every state.
// ---------------------------------------------------------------------------

/** The button's words for each run. */
export const RUN_LABELS = {
  list: "List the account",
  check: "Check the folder",
  logpairs: "Read matches from the log",
  pair: "Match the folder",
  imports: "Write imports.tf",
  pairimports: "Match and write imports.tf",
  tfinit: "terraform init",
  tfplan: "terraform plan",
  tfshow: "Read the plan",
  generate: "Write code with terraform's generator",
  install: "Put the tool in place",
  bucket: "Check the bucket",
  init: "Prepare the folder",
  dryrun: "Dry run",
  releasedry: "List what the way back removes",
  outputs: "Read the published outputs",
  outputsplan: "Plan the folder",
  relist: "List the account again",
  audit: "Audit this repository",
  auditreport: "Save the audit report",
};

const minutes = (ms) => Math.max(1, Math.round(ms / 60000));

/** The ledger's words for a provider lock file terraform's init changed: Done and the report name the file by them. */
export const LOCK_REWRITTEN_BY = "terraform's init rewrote the provider lock file";

/** A file of the import blocks the recovery wrote (imports.tf, a deployment's imports.<name>.tf): deleted after the apply. */
export const IMPORTS_FILE = /(^|\/)imports(\.[a-z0-9_-]+)?\.tf$/;

/** Why an applied imports file goes: the words Done and the report's "Delete these files" share. */
export const IMPORTS_APPLIED = "the imports are in state";

/** Done's one line on the imports files left after the apply; "" for none. */
export function importsDeleteLine(files) {
  const xs = (files || []).filter((f) => IMPORTS_FILE.test(String(f)));
  if (!xs.length) return "";
  const named = xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  return `Delete ${named} once you have committed: ${IMPORTS_APPLIED}.`;
}

/** The ledger's words for a provider lock file the recovery's terraform init made where there was none. */
export const LOCK_CREATED_BY = "terraform's init";

/**
 * The new files the recovery leaves in the repository, one list for Done and
 * the report's Undo page: each file git shows untracked that the ledger says
 * the recovery made, and each untracked provider lock file and variables file
 * (terraform's init and the typed values make them). `record`: the record
 * folder is among them, said as one. Without git's list, the ledger's made files.
 */
export function newFilesLeft(changes, written, recordDir = "cold-start-record") {
  const ours = (written || []).filter((w) => w && w.file && w.how !== "removed" && !(w.how === "created" && w.missing === true));
  if (!Array.isArray(changes)) {
    const made = ours.filter((w) => w.how === "created").map((w) => String(w.file));
    return { files: made.filter((f) => f !== recordDir && !f.startsWith(`${recordDir}/`)), record: made.some((f) => f === recordDir || f.startsWith(`${recordDir}/`)) };
  }
  const mine = new Set(ours.map((w) => String(w.file)));
  const files = [];
  let record = false;
  for (const c of changes) {
    if (!c || String(c.status || "").trim() !== "??") continue;
    const f = String(c.file || "").replace(/^"|"$/g, "");
    if (f === recordDir || f.startsWith(`${recordDir}/`)) {
      record = true;
      continue;
    }
    const name = f.split("/").pop() || f;
    if (!mine.has(f) && !/^\.terraform\.lock\.hcl$|\.tfvars(\.json)?$/.test(name)) continue;
    files.push(f);
  }
  return { files, record };
}

/** terraform's words for a provider, registry or module that could not be fetched: a download or network failure, never a configuration error. */
const DOWNLOAD_FAILURE = /Failed to query available provider packages|Could not retrieve the list of available versions|Failed to install provider|Failed to download module|Failed to install module|Error downloading|could not download|Unreachable registry|registry\.(?:terraform|opentofu)\.io|could not connect|dial tcp|i\/o timeout|connection (?:refused|reset)|no such host|TLS handshake|network is unreachable|context deadline exceeded|request canceled/i;

/**
 * The first error of a `terraform init` output that names a file and a line
 * in the folder's code (Unsupported block type, Unsupported argument,
 * Invalid ..., Missing ..., Duplicate ...): its own line, and file:line.
 * Undefined when terraform's output holds none.
 */
export function initCodeError(text) {
  const lines = String(text || "").split("\n").map((l) => l.replace(/^[\s\u2502\u2577\u2575]+/, "").trimEnd());
  for (let i = 0; i < lines.length; i++) {
    if (!/^Error: (?:Unsupported |Invalid |Missing |Duplicate |Reference to undeclared |Argument or block definition required)/.test(lines[i])) continue;
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const at = /^on (\S+) line (\d+)/.exec(lines[j]);
      if (at) return { line: lines[i], at: `${at[1]}:${at[2]}` };
    }
  }
  return undefined;
}

/** What a failed run means in plain words, and what fixes it, read from the tool's own last lines (always shown beside this). */
export function failureHelp(run, record, inputs = {}) {
  const text = [record && record.startError, ...((record && record.tail) || [])].filter(Boolean).join("\n");
  const has = (re) => re.test(text);
  if (record && record.startError && /ENOENT|not found|EACCES/.test(record.startError)) {
    if (run === "list" || run === "relist") return { what: "behold could not start the listing.", fix: "Install Node.js. Then restart behold.", action: { kind: "retry", label: "Run it again" } };
    if (run === "tfinit" || run === "tfplan") return { what: "terraform could not be started.", fix: "Install terraform. Restart behold from a terminal where terraform runs. Then run this again.", action: { kind: "retry", label: "Run it again" } };
    return { what: "The tool that matches your resources could not be started.", fix: "Put it in place. Then run this again.", action: { kind: "run", run: "install", label: RUN_LABELS.install } };
  }
  if (has(/ExpiredToken|token has expired|expired.*(token|credential|session)|InvalidClientTokenId|UnrecognizedClient|could not load credentials|Unable to locate credentials|credentials did not resolve|No valid credential sources/i)) {
    return { what: "The cloud credentials have expired or could not be found.", fix: "Log in again in your terminal. Restart behold from a terminal with fresh credentials when they come from environment variables. Then run this again.", action: { kind: "retry", label: "Run it again" } };
  }
  if (run === "bucket" && has(/NoSuchBucket|does not exist|not found|404/i)) {
    return { what: "The records bucket is missing.", fix: "Create it with the line below in your terminal. Then check again.", line: createBucketLine(inputs.bucket, inputs.bucketRegion), action: { kind: "retry", label: "Check again" } };
  }
  if ((run === "dryrun" || run === "releasedry" || run === "init") && has(/NoSuchBucket/)) {
    return { what: "The records bucket is missing.", fix: "Create it with the line below in your terminal. Then run it again.", line: createBucketLine(inputs.bucket, inputs.bucketRegion), action: { kind: "retry", label: "Run it again" } };
  }
  if (run === "tfinit" && has(/NoSuchBucket|bucket does not exist|S3 bucket .* does not exist/i)) {
    return { what: "The bucket for the state is missing.", fix: "Create it with the line below in your terminal. Then run terraform init again.", line: createBucketLine(inputs.stateBucket, inputs.stateRegion), action: { kind: "retry", label: "Run it again" } };
  }
  if ((run === "tfinit" || run === "init") && has(/Migrating state from|-migrate-state|Backend configuration changed|cloud backend to another backend/i)) {
    return { what: "terraform init tried to move the state from the hosted platform. That needs the access you lost.", fix: "Run terraform init -reconfigure in this folder. It sets up the new place for the state and leaves the old one alone.", action: { kind: "retry", label: "Run it again" } };
  }
  if (has(/AccessDenied|not authorized|UnauthorizedOperation|Forbidden|403/i)) {
    return { what: "The credentials lack a read this needs.", fix: "Use credentials that read every resource in the account. Then run this again.", action: { kind: "retry", label: "Run it again" } };
  }
  if ((run === "pair" || run === "pairimports") && has(/no (account )?listing|index-store|no index/i)) {
    return { what: "The folder is matched against a listing of its account. That listing is missing.", fix: "List the account in step 2. Then match again.", action: { kind: "go", step: 1, label: "Go to step 2" } };
  }
  if (has(/listing of another account|another account/i)) {
    return { what: "The listing on this computer is of a different account from the one this folder deploys to.", fix: "List the account this folder deploys to in step 2. Then match again.", action: { kind: "go", step: 1, label: "Go to step 2" } };
  }
  if (run === "tfinit" || run === "init") {
    const code = initCodeError(text);
    if (code) return { what: `terraform init stopped on the code: ${code.line}${code.at ? ` (${code.at})` : ""}`, fix: "Fix the code terraform names below. Then run it again.", action: { kind: "retry", label: "Run it again" } };
  }
  if ((run === "tfinit" || run === "init") && has(DOWNLOAD_FAILURE)) {
    return { what: "The folder's providers or modules could not be downloaded.", fix: "Check this computer's internet connection and each module source. Then run it again.", action: { kind: "retry", label: "Run it again" } };
  }
  if ((run === "imports" || run === "pairimports") && has(/flag provided but not defined|imports-out/i)) {
    return { what: "The tool on this computer predates import blocks.", fix: "Put a newer copy in place. Then run this again.", action: { kind: "run", run: "install", label: RUN_LABELS.install } };
  }
  if (run === "tfplan" && has(/terraform_remote_state|remote state|Unable to find remote state|No stored state was found/i)) {
    return { what: "The plan stopped at a read of another folder's state.", fix: "Finish the folder it reads first. Then point the read at its new state with the edit shown here. Then plan again.", action: { kind: "retry", label: "Plan again" } };
  }
  if (run === "install" && has(/sha256|checksum|SHA256SUMS/i)) {
    return { what: "The downloaded tool failed its checksum. behold kept it out.", fix: "Run it again. A second failure means installing the tool from its release page onto PATH.", action: { kind: "retry", label: "Run it again" } };
  }
  const exit = record && record.exit !== undefined && record.exit !== null ? `exit ${record.exit}` : "an error";
  return { what: `It stopped with ${exit}.`, fix: "The tool's own message is below. Fix what it names and run it again.", action: { kind: "retry", label: "Run it again" } };
}

/**
 * The state of one run and its one next action. Kinds: start, run (another
 * run fixes it), fix (a typed value), go (another step), recheck, wait,
 * cancel, retry, next. `next` is the action after a success.
 */
export function runView(run, entry, record, check, block = "", now = Date.now(), next = null, inputs = {}) {
  const label = RUN_LABELS[run] || run;
  if (record && record.state === "running") {
    const ms = now - Date.parse(record.startedAt);
    const slow = entry && ms > entry.slowMs;
    // The command runs it in a terminal: this page shows it, and only the terminal stops it.
    if (record.elsewhere) {
      const unit = record.root !== undefined ? `${record.root}${record.deployment ? `#${record.deployment}` : ""}` : "";
      const took = ms < 60000 ? `${Math.max(0, Math.round(ms / 1000))} seconds` : `${minutes(ms)} minutes`;
      return {
        status: "running",
        headline: `Running in your terminal: ${label}${unit ? ` for ${unit}` : ""}.`,
        detail: `Started ${took} ago. Its result shows here when it ends. Ctrl-C in the terminal stops it.`,
        action: { kind: "wait", label: "Running in your terminal" },
      };
    }
    return {
      status: "running",
      headline: `Running for ${ms < 60000 ? `${Math.max(0, Math.round(ms / 1000))} seconds` : `${minutes(ms)} minutes`}.`,
      detail: slow
        ? run === "list" || run === "relist"
          ? "Still going. A big account takes many minutes. The listing prints its count at the end. It keeps running while you leave this page."
          : "Still going. The output below is what it has printed so far. It keeps running while you leave this page."
        : "",
      action: { kind: "cancel", label: "Cancel" },
    };
  }
  if (block && /^Step \d/.test(block)) return { status: "blocked", headline: block, action: { kind: "go", step: blockStep(block), label: `Go to step ${blockStep(block) + 1}` } };
  // Held by the order: another folder's state comes back first. Nothing to press here yet.
  if (block && !(record && record.state === "succeeded")) return { status: "held", headline: block, action: { kind: "wait", label: "Held" } };
  if (record && record.state === "succeeded") {
    const merged = record.merged ? ` Added ${record.merged.added} line${record.merged.added === 1 ? "" : "s"} to the pairs file${record.merged.skipped.length ? `; left out ${record.merged.skipped.length}, each named below` : ""}.` : "";
    const left = record.leftOut && record.leftOut.length ? record.leftOut : null;
    if (left) {
      const names = left.map((l) => l.address).join(", ");
      const why = left.flatMap((l) => (l.reason ? [`${l.address}:`, `  ${engineQuote(l.reason)}`] : [`${l.address}: the engine gave no reason.`]));
      return { status: "left-out", headline: `Done, and ${left.length} match${left.length === 1 ? " got" : "es got"} no import block: ${names}. The plan shows ${left.length === 1 ? "it" : "them"} as to add.`, detail: ["behold cold-start offers a choice for each, by its cause.", ...why].join("\n"), action: { kind: "go", step: 3, label: "Go to step 4" } };
    }
    return { status: "done", headline: `Done${record.endedAt ? ` at ${new Date(record.endedAt).toLocaleTimeString()}` : ""}.${merged}`, detail: entry ? entry.again : "", action: next || { kind: "retry", label: "Run it again" } };
  }
  if (record && record.state === "failed") {
    const help = failureHelp(run, record, inputs);
    return { status: "failed", headline: help.what, detail: help.fix, line: help.line, tail: record.tail || [], action: help.action };
  }
  if (record && record.state === "cancelled") return { status: "cancelled", headline: "Cancelled. Everything it had started was stopped.", detail: entry ? entry.again : "", tail: record.tail || [], action: { kind: "retry", label: "Run it again" } };
  if (record && record.state === "interrupted") return { status: "interrupted", headline: "behold stopped while this ran. The run stopped with it.", detail: entry ? entry.again : "", action: { kind: "retry", label: "Run it again" } };
  if (record && record.state === "timed-out") return { status: "timed-out", headline: `Stopped after ${minutes(entry ? entry.timeoutMs : 0)} minutes without finishing.`, detail: "Run it again. A second stop means running its line in your terminal.", tail: record.tail || [], action: { kind: "retry", label: "Run it again" } };
  if (!check) return { status: "checking", headline: "Checking what this needs...", action: { kind: "wait", label: "Checking" } };
  const fail = (check.checks || []).find((c) => c.status === "fail");
  if (fail) {
    if (fail.field) return { status: "blocked", headline: fail.text, detail: fail.fix || "", action: { kind: "fix", field: fail.field, label: "Correct it above" } };
    if (fail.run) return { status: "blocked", headline: fail.text, detail: fail.fix || "", action: { kind: "run", run: fail.run, label: RUN_LABELS[fail.run] || fail.run } };
    if (fail.key === "busy") return { status: "blocked", headline: fail.text, detail: fail.fix || "", action: { kind: "wait", label: "Waiting for the other run" } };
    return { status: "blocked", headline: fail.text, detail: fail.fix || "", action: { kind: "recheck", label: "Check again" } };
  }
  const warn = (check.checks || []).find((c) => c.status === "warn");
  return { status: "ready", headline: warn ? warn.text : "Ready.", detail: warn ? warn.fix || "" : "", action: { kind: "start", label } };
}

/** A write run that git has not cleared yet: the gate's words and lines, and one next action, to check again; a tick beside it goes on anyway. */
export function gitView(v, gate, run) {
  const text = gitBlock(run, gate);
  if (!text || !["ready", "checking"].includes(v.status)) return v;
  return { status: "git", headline: text, detail: gate.fix || "", lines: gate.lines || [], action: { kind: "recheck", label: "Check again" } };
}

function blockStep(block) {
  const m = /^Step (\d)/.exec(block);
  return m ? Number(m[1]) - 1 : 0;
}

/** Which step comes first, for a run, as one sentence; "" when none does. `unit`: the unit the run is for. */
export function orderBlock(run, state, facts, unit = null) {
  const f = { ...facts, cut: state.cut };
  if (run === "list") return completed(f, "open", state) ? "" : "Step 1 comes first: cut the hosted platform off and tick both boxes.";
  if (run === "check") return completed(f, "list", state) ? "" : "Step 2 comes first: list the account.";
  if (run === "pair" || run === "logpairs") {
    if (!completed(f, "list", state)) return "Step 2 comes first: list the account.";
    const acct = unit && unit.dep && ACCOUNT.test(unit.dep.account || "") ? unit.dep.account : "";
    if (acct && !indexSources(facts.graph).some((s) => String(s.scopeKey).split("/")[2] === acct)) return `Step 2 comes first: list account ${acct} for ${unit.label}.`;
    return "";
  }
  if (["imports", "tfinit", "tfplan", "tfshow", "install", "bucket", "init", "dryrun", "releasedry", "outputs", "outputsplan"].includes(run)) {
    if (!completed(f, "check", state)) return "Step 3 comes first: clear what each folder still asks of the hosted platform.";
    if (!completed(f, "pair", state)) return "Step 4 comes first: match every folder.";
    return holdFor(run, state, facts, unit);
  }
  if (run === "relist") return completed(f, "choose", state) ? "" : "Step 5 comes first: finish the ending you chose.";
  return "";
}

// ---------------------------------------------------------------------------
// What each step shows. `facts`: files (GET /api/cold-start), graph (GET
// /api/graphdb), diff (GET /api/graphdb/index-diff), runs (GET
// /api/cold-start/runs), roots (GET /api/cold-start/roots), edits (GET
// /api/cold-start/backend-edit by folder), each possibly null.
// ---------------------------------------------------------------------------

/** Step 1: the folders and the resources the files declare. */
export function openFacts(files) {
  const roots = (files && files.roots) || [];
  const blocks = (files && files.declared && files.declared.blocks) || 0;
  return {
    roots: roots.length,
    blocks,
    rows: roots.map((r) => ({ dir: r.dir, blocks: r.blocks })),
    line: roots.length ? `${roots.length} folder${roots.length === 1 ? "" : "s"}, ${blocks} resource${blocks === 1 ? "" : "s"} declared` : "no Terraform folder found in this repository",
    open: roots.length ? [] : ["The guide starts from a folder of .tf files with a provider and a resource. Open a repository that has one."],
    cutOff: CUT_OFF,
  };
}

/**
 * The graph the guide reads. After a run, or on "read again", it is rebuilt:
 * the pairs files a match writes reach the graph only on a rebuild, and step 4
 * counts from them.
 */
export function graphUrl(reread = false) {
  return reread ? "/api/graphdb?rebuild=1" : "/api/graphdb";
}

/** The index sources in a /api/graphdb answer, newest version first. */
export function indexSources(graph) {
  return ((graph && graph.sources) || [])
    .filter((s) => s.source === "index")
    .sort((a, b) => String(b.indexVersion || "").localeCompare(String(a.indexVersion || "")));
}

function scopeFor(sources, account) {
  if (!account) return sources[0];
  return sources.find((s) => String(s.scopeKey).split("/")[2] === account) || sources[0];
}

/** The account the credentials are for, as the listing's check read it, or "". */
export function credentialsAccount(checks) {
  const c = (((checks || {}).list || {}).checks || []).find((x) => x.key === "account");
  return c && typeof c.account === "string" && ACCOUNT.test(c.account) ? c.account : "";
}

/** A resource address's type: `module.a["x"].aws_iam_role.r[0]` is aws_iam_role. */
export function typeOfAddress(a) {
  const parts = String(a).replace(/^(module\.[^.[]+(\[[^\]]*\])?\.)+/, "").split(".");
  return parts[0] === "data" ? "" : parts[0] || "";
}

/**
 * The types each of whose declared resources the engine paired (by tag, by
 * configuration or from its parents), in every pairing report the graph
 * holds: none of them is open in any folder. A type outside the listing that
 * is in this set is recovered, and is no work left.
 */
export function pairedTypes(graph, more = []) {
  const paired = new Set();
  const open = new Set();
  for (const sec of (graph && graph.pairing) || []) {
    const rep = (sec && sec.report) || {};
    for (const x of rep.paired || []) if (x && x.address) paired.add(typeOfAddress(x.address));
    for (const k of ["ambiguous", "unmatched", "undetermined", "unpaired"]) for (const x of rep[k] || []) if (x && x.address) open.add(typeOfAddress(x.address));
  }
  for (const x of more) (x.paired ? paired : open).add(typeOfAddress(x.address));
  return new Set([...paired].filter((t) => t && !open.has(t)));
}

/** Step 2: the listing, once a version loads, beside the declared count. `matched`: matching has run for some folder. */
export function listFacts(inputs, files, graph, matched = false) {
  const src = scopeFor(indexSources(graph), given(inputs, "account", ACCOUNT));
  const declared = (files && files.declared) || { blocks: 0, unmapped: [], types: [] };
  const open = [];
  // A type outside the listing whose resources the engine paired all the same is recovered: no work left.
  const recovered = matched ? pairedTypes(graph) : new Set();
  const notCovered = (src && src.coverage && src.coverage.declaredUnlisted ? src.coverage.declaredUnlisted : declared.unmapped || []).filter((t) => !recovered.has(t));
  // Said once matching has run: before that the Match step may still find them.
  if (matched) for (const t of notCovered) open.push(`${t} is declared and outside the listing. Match its resources by hand in the Match step.`);
  if (src && src.coverage && src.coverage.notObserved) open.push(`${src.coverage.notObserved} kind${src.coverage.notObserved === 1 ? "" : "s"} of resource per region could not be read in the last listing.`);
  return {
    command: indexCommand(inputs, files, graph),
    loaded: !!src,
    version: src ? src.indexVersion || "" : "",
    nodes: src ? src.nodes : 0,
    declared: declared.blocks || 0,
    line: src ? `${src.nodes} resources listed beside ${declared.blocks || 0} declared` : `nothing listed yet; ${declared.blocks || 0} resources declared`,
    open,
  };
}

/** Counts of declared instances by owner: bound, unowned, pending, foreign; anything else unknown. */
export function ownerCounts(nodes) {
  const out = { total: 0, bound: 0, unowned: 0, pending: 0, foreign: 0, unknown: 0 };
  for (const n of nodes || []) {
    out.total++;
    const o = n.ownership;
    if (o === "bound" || o === "unowned" || o === "pending" || o === "foreign") out[o]++;
    else out.unknown++;
  }
  return out;
}

/** What fixes each kind of finding. */
export const FIX_BY_KIND = {
  module_source: "Copy the module into the repository and point source at the copy.",
  nested_module_source: "Copy the module into the repository and point source at the copy.",
  remote_state: "Pass the values it reads as variables.",
  outputs_read: "Pass the values it reads as variables.",
  provider_resource: "Remove it.",
  unset_variable: "Set it in terraform.tfvars or as TF_VAR_<name> in behold's environment.",
  sensitive_variable: "Set it in terraform.tfvars or as TF_VAR_<name> in behold's environment.",
  provider_credentials: "Set the provider's credentials in the environment behold runs in.",
};

/**
 * The values a unit needs: each variable its check found with no value, the
 * file the guide writes the plain ones to, and for a secret where the engine
 * found it still live. `live` is the engine's live_values list (from the
 * imports run); `secrets` is the browser's in-memory map of names filled.
 */
export function valuesFacts(row, state, live = [], secrets = {}, recovered = []) {
  const u = row.unit || row;
  // A variable the engine declared for a generated secret's import is filled from where it was found: never asked for, never written to a file.
  const skip = new Set((recovered || []).map((x) => x.variable).filter(Boolean));
  const file = (u.dep && u.dep.varFile) || (u.deployment ? `${u.deployment}.tfvars` : (state.varFiles && state.varFiles[row.key]) || "terraform.tfvars");
  const vars = (row.findings || [])
    .filter((f) => f.kind === "unset_variable" || f.kind === "sensitive_variable")
    .map((f) => {
      const name = String(f.address || "").replace(/^var\./, "") || (/Variable "([^"]+)"/.exec(String(f.message)) || [])[1] || "";
      const secret = f.kind === "sensitive_variable";
      const at = (live || []).find((x) => x && x.variable === name);
      const where = at ? (at.read === "returned" ? `The value is still in your ${NOUNS.scope}, in ${at.address}.` : `The value is in ${at.address}. Reading it back gave nothing. Type it.`) : secret ? "Type it. The guide keeps it in this page only." : "";
      // The import's read already gave the argument no value: "<address>.<argument>", so no read back is offered for it.
      const emptyRead = at && at.read === "empty" && at.attribute ? `${at.address}.${at.attribute}` : "";
      return { name, secret, filled: !!(secrets && secrets[name]), readable: !!(at && at.read === "returned"), where, ...(emptyRead ? { emptyRead } : {}) };
    })
    .filter((v) => v.name && !skip.has(v.name));
  return { file, vars, plain: vars.filter((v) => !v.secret), secret: vars.filter((v) => v.secret), canSaveSecret: !u.deployment };
}

/**
 * The generated values the engine read back out of the resources that use them,
 * from an imports run's document or a match run's imports_out. A secret's value
 * never appears here: its import reads a variable the guide fills in memory.
 */
export function recoveredValues(doc) {
  if (!doc || typeof doc !== "object") return [];
  const list = Array.isArray(doc.recovered) ? doc.recovered : doc.imports_out && Array.isArray(doc.imports_out.recovered) ? doc.imports_out.recovered : [];
  const rows = list
    .filter((x) => x && typeof x.address === "string")
    .map((x) => ({
      address: x.address,
      foundIn: x.found_in && typeof x.found_in.address === "string" ? x.found_in.address : "",
      attribute: x.found_in && typeof x.found_in.attribute === "string" ? x.found_in.attribute : "",
      secret: x.secret === true,
      importId: typeof x.import_id === "string" ? x.import_id : "",
      variable: typeof x.import_id_variable === "string" ? x.import_id_variable : "",
      error: typeof x.error === "string" ? x.error : "",
    }));
  // A generated secret matched another way (a log, a hand line) is asked about too: its pair's id may not be the live value.
  const entries = Array.isArray(doc.entries) ? doc.entries : doc.imports_out && Array.isArray(doc.imports_out.entries) ? doc.imports_out.entries : [];
  for (const e of entries) {
    if (!e || typeof e.address !== "string" || !SECRET_TYPES.has(e.type || e.address.replace(/^(module\.[^.]+\.)*/, "").split(".")[0]) || rows.some((r) => r.address === e.address)) continue;
    rows.push({ address: e.address, foundIn: "", attribute: "", secret: true, importId: "", variable: "", error: `Its match came from ${String(e.from || "a line in the pairs file").split(":")[0]}. No resource in this folder was read for its value.` });
  }
  return rows;
}

/** Generated values whose result is a secret: their import id is the secret itself. */
export const SECRET_TYPES = new Set(["random_password"]);

/** The two courses for a generated secret found in a matched resource. Neither is taken without the person's choice. */
export const SECRET_COURSES = {
  import: { label: "Import its value", cost: "terraform prints the value once in the plan and apply output." },
  out: { label: "Leave it out of state", cost: "The state gets a new value that nothing reads. The resource that holds the value ignores it in the code and keeps the live one." },
};

/**
 * One line per recovered value; the secrets still to choose a course for; and
 * the secrets to fill before a plan (only those whose course is import).
 * `courses`: the unit's choices by address ("import" or "out").
 */
export function recoveredView(list, secrets = {}, courses = {}) {
  const rows = (list || []).map((v) => {
    // A secret whose pair names another value than the live one: its import would not carry the live value, so the person chooses.
    if (v.error && v.secret) {
      const course = courses[v.address] === "import" || courses[v.address] === "out" ? courses[v.address] : "";
      const text =
        course === "out"
          ? `${v.address}: left out of state.${v.foundIn ? ` ${v.foundIn} keeps its live value.` : ""}`
          : course === "import"
            ? `${v.address}: imported with the id its pair names. ${v.error} The plan shows whether that changes a live secret.`
            : `${v.address}: its import may not carry the live value. ${v.error} Choose: leave it out of state, or import it anyway.`;
      return { ...v, ok: true, course, filled: true, text };
    }
    if (v.error) return { ...v, ok: false, text: `${v.address}: no matched resource gave its value. ${v.error} The plan shows the other choices.` };
    if (!v.secret) return { ...v, ok: true, text: `${v.address}: found in ${v.foundIn}. It imports as ${v.importId}.` };
    const course = courses[v.address] === "import" || courses[v.address] === "out" ? courses[v.address] : "";
    const filled = !!secrets[v.variable];
    const text =
      course === "import"
        ? `${v.address}: found in ${v.foundIn}. It is read from there into memory when you plan. It is never written to disk.`
        : course === "out"
          ? `${v.address}: left out of state. ${v.foundIn} keeps its live value.`
          : `${v.address}: found in ${v.foundIn}. Choose: import its value, or leave it out of state.`;
    return { ...v, ok: true, course, filled, text };
  });
  return {
    rows,
    toChoose: rows.filter((r) => r.ok && r.secret && !r.course),
    toFill: rows.filter((r) => r.ok && r.secret && r.course === "import" && r.variable && !r.filled).map((r) => r.variable),
  };
}

/** The engine's live_values from an imports run's document, or a match run's imports_out. */
export function liveValues(doc) {
  if (!doc || typeof doc !== "object") return [];
  const list = Array.isArray(doc.live_values) ? doc.live_values : doc.imports_out && Array.isArray(doc.imports_out.live_values) ? doc.imports_out.live_values : [];
  return list.filter((x) => x && typeof x.variable === "string" && typeof x.address === "string").map((x) => ({ variable: x.variable, address: x.address, attribute: String(x.attribute || ""), read: x.read === "returned" ? "returned" : "empty" }));
}

/** One sentence of action for a finding: where it is, what it asks, what to do. */
export function needText(x) {
  const where = `${x.file || "the configuration"}${x.line ? `:${x.line}` : ""}`;
  const message = String(x.message).replace(/[.\s]+$/, "");
  return `${where}: ${message}. ${x.replacement ? `Replace it with: ${x.replacement}` : FIX_BY_KIND[x.kind] || "Replace it with a direct reference to the cloud resource."}`;
}

const rec = (runs, run, unit) => (runs && runs.runs && runs.runs[unit === undefined ? run : `${run}@${unit}`]) || null;
/** A listing run, AWS's or else the first other provider family's (`list:kubernetes`). */
const listingRec = (runs, run) => rec(runs, run) || Object.entries((runs && runs.runs) || {}).find(([k]) => k.startsWith(`${run}:`))?.[1] || null;
export const rootsOf = (facts) => (facts.roots && facts.roots.roots) || [];

/** A finding that waits for another folder of this repository rather than asking for an edit now. */
function waitsOnFolder(f, reads) {
  if (!READ_KINDS.includes(f.kind)) return false;
  return (reads || []).some((x) => x.upstream && ((f.address && x.address === f.address) || (x.file === f.file && x.line === f.line)));
}

/** Step 3: per unit, what it still asks of the hosted platform, the folders it reads, and per folder whether it was deployed more than once. */
export function checkFacts(state, facts) {
  const reads = readsFacts(facts);
  const folders = rootsOf(facts).map((r) => ({ dir: r.dir, question: deploymentQuestion(r, facts), deployments: deploymentsOf(state, r), reads: reads.per[r.dir] || { reads: [], line: "" } }));
  const rows = unitsOf(state, facts).map((u) => {
    const raw = u.deployment ? u.data.findings : u.root.findings;
    const checked = raw !== null && raw !== undefined;
    const findings = raw || [];
    // A variable a matched resource gives (facts.later, the terminal's), or a secret one holds, waits for Match: it is asked after it.
    const later = (facts && facts.later) || [];
    const blocking = findings.filter((f) => !waitsOnFolder(f, (reads.per[u.dir] || {}).reads) && !((f.kind === "unset_variable" || f.kind === "sensitive_variable") && later.includes(String(f.address || "").replace(/^var\./, "") || (/Variable "([^"]+)"/.exec(String(f.message)) || [])[1])));
    const open = (folders.find((f) => f.dir === u.dir) || {}).deployments;
    return { key: u.key, dir: u.dir, deployment: u.deployment, label: u.label, unit: u, checked, findings: blocking, waits: findings.length - blocking.length, ready: checked && blocking.length === 0 && !(open && open.open) };
  });
  const out = [];
  for (const f of folders) if (f.deployments.open) out.push(`${folderLabel(f.dir, facts)}: name each deployment.`);
  for (const r of rows) {
    if (!r.checked) out.push(`${r.label}: check it.`);
    for (const x of r.findings) out.push(`${r.label}/${needText(x)}`);
  }
  return { rows, folders, order: reads.order, orderLine: reads.line, readyRoots: rows.filter((r) => r.ready).length, open: out };
}

/** The pairing section of one unit: the graph's section for its pairs file beside its folder. */
function sectionOf(sections, u) {
  const name = pairsFileOf(u.deployment);
  return sections.find((s) => s.root === u.dir && String(s.file || "").split("/").pop() === name) || null;
}

/** The kind of thing a listed type names, in plain words: AWS::SNS::Subscription is a "subscription". */
function kindWords(c) {
  const t = String(c.listedType || "").split("::").pop() || String(c.type || "").replace(/^[a-z0-9]+_/, "");
  return t.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase().replace(/(gress)$/, "$1 rule") || "resource";
}

/** What tells one candidate from the others: a tag that differs, the parent its ARN names, or its region. */
export function candidateFact(c, all) {
  const tags = (x) => (x && x.tags && typeof x.tags === "object" ? x.tags : {});
  const keys = [...new Set(all.flatMap((x) => Object.keys(tags(x))))].sort();
  const k = keys.find((key) => new Set(all.map((x) => tags(x)[key] ?? "")).size > 1);
  if (k) return tags(c)[k] !== undefined ? `tagged ${k}=${tags(c)[k]}` : `no ${k} tag`;
  const parent = (x) => {
    const id = String(x.nativeId || x.id || "");
    const parts = id.startsWith("arn:") ? id.split(":") : [];
    return parts.length > 6 ? parts[parts.length - 2] : "";
  };
  if (new Set(all.map(parent)).size > 1 && parent(c)) return `on ${parent(c)}`;
  const region = (x) => String(x.node || "").split("/")[2] || "";
  if (new Set(all.map(region)).size > 1 && region(c)) return `in ${region(c)}`;
  // A creation time the row carries, when the candidates' differ.
  if (new Set(all.map(createdOf)).size > 1 && createdOf(c)) return `created ${createdOf(c)}`;
  return "";
}

/** The names of a creation time a listing row may carry, compared without case or separators. */
const CREATED_NAMES = new Set(["createtime", "creationtime", "creationtimestamp", "createdat", "createdtime", "created", "creationdate", "createddate", "timecreated", "createdon"]);
/** A candidate's creation time, from the row itself or its attributes, or "". */
function createdOf(c) {
  for (const o of [c, c && c.attrs, c && c.properties]) {
    if (!o || typeof o !== "object") continue;
    for (const [k, v] of Object.entries(o)) if ((typeof v === "string" || typeof v === "number") && CREATED_NAMES.has(k.toLowerCase().replace(/[^a-z0-9]/g, ""))) return String(v);
  }
  return "";
}

/** A short name for a candidate: its own name, else the tail of its id. */
function candidateName(c) {
  const id = String(c.name || c.nativeId || c.id || c.node || "");
  return id.startsWith("arn:") ? id.split(":").pop() : id;
}

/** The engine's id for a candidate: its report's `id`, else the id its pairs line names. */
function candidateId(c) {
  if (c && typeof c.id === "string" && c.id) return c.id;
  try {
    const l = JSON.parse(String((c && c.line) || ""));
    return l && typeof l.id === "string" ? l.id : "";
  } catch {
    return "";
  }
}

/** Where each family shows more about an object than a listing does: its own console, by its own name. A family without one has none. */
export const FAMILY_CONSOLE = { aws: "The AWS console", gcp: "The Google Cloud console", azure: "The Azure portal", cloudflare: "The Cloudflare dashboard" };

/** The console sentence for candidates, in their own family's words, or "". */
function consoleWords(cands) {
  const fam = String((cands[0] && cands[0].node) || "").split("/")[0] || NOUNS.family;
  const c = FAMILY_CONSOLE[fam];
  return c ? ` ${c} shows more about each one.` : "";
}

/**
 * One resource the listing could not settle, for someone new to it: how many
 * candidates, each by name with the one fact that tells it apart, and what to do.
 */
export function strangerItem(raw) {
  const cands = Array.isArray(raw.candidates) ? raw.candidates : [];
  if (!cands.length) return null;
  const kind = kindWords(cands[0]);
  const n = cands.length;
  const facts = cands.map((c) => candidateFact(c, cands));
  return {
    text: `${raw.address} could be ${n === 2 ? "either of two" : `any of ${n}`} ${kind.endsWith("s") ? `${kind}es` : /[^aeiou]y$/.test(kind) ? `${kind.slice(0, -1)}ies` : `${kind}s`} in your ${NOUNS.scope}.`,
    reason: `Nothing in its code tells them apart. Pick the one this code made.${facts.some(Boolean) ? "" : ` The listing shows only their ids.${consoleWords(cands)}`}`,
    candidates: cands.map((c, i) => {
      const fact = facts[i];
      const name = candidateName(c);
      const id = candidateId(c);
      return { text: `${name}${id && id !== name ? `, id ${id}` : ""}${fact ? `, ${fact}` : ""}`, ...(c.line ? { line: c.line } : { reason: "This one has no import id the guide can write. Match it by hand below." }) };
    }),
  };
}

/** The ambiguous and unmatched groups, with every item that has candidates rewritten for a stranger. */
function strangerGroup(g, report) {
  if (!report || (g.key !== "ambiguous" && g.key !== "unmatched")) return g;
  const raws = report[g.key] || [];
  return { ...g, items: g.items.map((i, n) => (raws[n] && strangerItem(raws[n])) || i) };
}

/**
 * Generated values the engine read back out of the object that uses them: each imports as is, with no typing.
 * The engine says where in its `on` line: import id read from <address>'s id "<id>".
 */
export function foundGenerated(report) {
  const out = [];
  for (const p of (report && report.paired) || []) {
    const m = /^import id read from (\S+?)'s /.exec(String(p.on || ""));
    if (m) out.push({ address: p.address, from: m[1], text: `${p.address}: found in ${m[1]}. Its import goes in the imports file as is.` });
  }
  return out;
}

/** Where a logged id was read from, in plain words, by the `from` prefix. */
const proofSource = (from) => (/^show-json:/.test(from) ? "the show -json output" : /^state:/.test(from) ? "the state file" : "the log");

/**
 * The pairs a report took from a log, show -json or a state file with no
 * check against the type's import format: the engine's `id_proof` is "none"
 * on a `kept` or `overruled` line. An older engine sends no field, so there
 * are none. Each: {address, id, line} with the row's own words.
 */
export function unprovenLogged(report) {
  const out = [];
  for (const x of [...((report && report.kept) || []), ...((report && report.overruled) || [])]) {
    if (!x || typeof x.address !== "string" || (x.id_proof ?? x.idProof) !== "none") continue;
    const from = String(x.from || "");
    out.push({ address: x.address, id: String(x.id || ""), from, line: `${x.address}: the id ${x.id} was read from ${proofSource(from)} (${from}) and taken as the import id with no check against the import format of its type.` });
  }
  return out;
}

/** The count line for those pairs: "" for none, the one row's own line for one, a total for several. */
export function unprovenLine(list) {
  if (!list.length) return "";
  if (list.length === 1) return list[0].line;
  return `${list.length} ids were read from a log or a file and taken as the import id with no check against the import format of their types:`;
}

/** What the guide says of resources of providers the listing does not cover. */
export const OUTSIDE_LINE = "This guide lists AWS. Match each of these by hand, or set it aside until after the import.";

/** A unit's resources outside the listing, grouped by provider, each with what can be done with it. */
export function outsideView(list) {
  const groups = new Map();
  for (const o of list || []) {
    if (!groups.has(o.provider)) groups.set(o.provider, []);
    const course = o.course === "hand" ? "matched by hand" : o.course === "set-aside" ? "set aside until after the import" : "open";
    groups.get(o.provider).push({
      address: o.address,
      course: o.course,
      text: `${o.address}: ${course}.`,
      importId: o.importId ? `Its import id: ${o.importId}.` : "",
      canSetAside: o.course === "open" && !(o.referencedBy || []).length,
      held: o.course === "open" && (o.referencedBy || []).length ? `${o.referencedBy.join(", ")} read${o.referencedBy.length === 1 ? "s" : ""} it. Match it by hand.` : "",
    });
  }
  return [...groups.entries()].map(([provider, items]) => ({ provider, title: `Outside this guide: provider ${provider}`, items }));
}

/** The resources set aside in each unit, for Done's "Put back". */
export function setAsideList(facts) {
  const out = [];
  for (const r of rootsOf(facts)) for (const o of r.outside || []) if (o.course === "set-aside") out.push({ dir: r.dir, address: o.address });
  return out;
}

/** Step 4: per unit, its pairing. Ready when nothing is left open, or the person leaves the rest out knowingly. */
/** Declared addresses the report leaves with no pairs line and no question of their own: not listed, or picked by tags alone. */
export function unpairedAddresses(report) {
  const have = new Set([...(report.paired || []), ...(report.kept || [])].map((x) => x && x.address).filter(Boolean));
  const out = [];
  // An engine at 0.36.0 or later lists every unpaired address once, with its group: read that.
  if (Array.isArray(report.unpaired)) {
    for (const u of report.unpaired) if (u && (u.status === "not_listed" || u.status === "needs_confirmation") && u.address && !have.has(u.address) && !out.includes(u.address) && !(u.status === "not_listed" && (GENERATED_TYPE.test(u.address.replace(/^(module\.[^.]+\.)*/, "")) || engineSaysGenerated(u)))) out.push(u.address);
    return out;
  }
  // A generated value has no cloud object to list: the plan asks about it instead.
  for (const n of report.notListed || report.not_listed || []) for (const a of (n && n.addresses) || []) if (!have.has(a) && !out.includes(a) && !GENERATED_TYPE.test(a.replace(/^(module\.[^.]+\.)*/, ""))) out.push(a);
  for (const c of report.needsConfirmation || report.needs_confirmation || []) if (c && c.address && !have.has(c.address) && !out.includes(c.address)) out.push(c.address);
  return out;
}

/**
 * The declared resources whose kind the listing tried and could not read:
 * whether each exists cannot be told, so none is matched, left out, set aside
 * or planned as new. Each with the kinds and what the lister said of them.
 */
export function cannotTellOf(report) {
  if (!report || typeof report !== "object") return [];
  const have = new Set([...(report.paired || []), ...(report.kept || [])].map((x) => x && x.address).filter(Boolean));
  const list = Array.isArray(report.cannot_tell) ? report.cannot_tell : Array.isArray(report.unpaired) ? report.unpaired.filter((u) => u && u.status === "cannot_tell") : [];
  const unobserved = Array.isArray(report.unobserved_kinds) ? report.unobserved_kinds : [];
  const out = [];
  for (const x of list) {
    if (!x || !x.address || have.has(x.address) || out.some((o) => o.address === x.address)) continue;
    const kinds = Array.isArray(x.kinds) && x.kinds.length ? x.kinds : [];
    const seen = unobserved.filter((u) => u && kinds.includes(u.listed_type));
    const words = kinds.map((k) => {
      const u = seen.find((y) => y.listed_type === k);
      return u ? `${k}${u.location ? ` in ${u.location}` : ""} (${u.detail || u.verdict})` : k;
    });
    const what = words.length ? words.join(", ") : "its kind";
    out.push({ address: x.address, type: x.type || "", kinds, reason: x.reason || "", text: `${x.address}: the listing could not read ${what}. behold cannot tell whether it exists.` });
  }
  return out;
}

export function pairFacts(state, facts) {
  const sections = (facts.graph && facts.graph.pairing) || [];
  const listed = indexSources(facts.graph).map((s) => String(s.scopeKey).split("/")[2]);
  // A folder that reads another folder's state: its open matches wait for that state, then it is matched again.
  const upstream = upstreamWaits(state, facts);
  const rows = unitsOf(state, facts).map((u) => {
    const section = sectionOf(sections, u);
    const counts = section ? pairingCounts(section) : null;
    // Resources of providers the listing does not cover have their own group: a hand match or a set-aside settles each.
    const outside = (u.data && u.data.outside) || [];
    const outsideAt = new Set(outside.map((o) => o.address));
    const groups = section ? pairingGroups(section).map((g) => strangerGroup(g, section.report)).map((g) => ({ ...g, file: section.file, items: (g.items || []).filter((x) => !outsideAt.has(x.text)) })).map((g) => ({ ...g, count: g.key === "unmatched" ? g.items.length : g.count })) : [];
    const unmatchedOutside = section && section.report ? (section.report.unmatched || []).filter((x) => x && outsideAt.has(x.address)).length : 0;
    const outsideOpen = outside.filter((o) => o.course === "open").length;
    // A declared address with no pairs line is open, whatever group the engine put it in: not listed, or picked by tags alone.
    const unpaired = section && section.report ? unpairedAddresses(section.report).filter((a) => !outsideAt.has(a)) : [];
    // A kind the listing could not read: its resources stop Match, whatever else is answered.
    const cannotTell = section && section.report ? cannotTellOf(section.report) : [];
    const open = (counts ? counts.ambiguous + counts.unmatched + counts.undetermined - unmatchedOutside : 0) + outsideOpen + unpaired.length + cannotTell.length;
    const leftOut = !!(state.leftOut && state.leftOut[u.key]);
    const hasPairs = !!u.data.pairsFile;
    // Lines taken out of the pairs file since the match: the report still counts them.
    const reported = section && section.report ? new Set([...(section.report.paired || []), ...(section.report.kept || [])].map((x) => x && x.address).filter(Boolean)).size : 0;
    const stale = hasPairs && reported > 0 && typeof u.data.pairsFile.lines === "number" && u.data.pairsFile.lines < reported;
    const hasReport = hasPairs && !!section && !!section.report && !stale;
    // A reader not matched yet waits too: it is matched only once what it reads is back and its read points there.
    const up = (open > 0 || !hasReport) && !leftOut ? upstream(u) : { waiting: [], rematch: "" };
    const waiting = up.waiting;
    const rematch = hasReport && !waiting.length ? up.rematch : "";
    const ready = ((hasReport && !rematch && outsideOpen === 0 && (open === 0 || leftOut)) || waiting.length > 0) && !cannotTell.length;
    const account = u.dep && ACCOUNT.test(u.dep.account || "") ? u.dep.account : "";
    return { key: u.key, dir: u.dir, deployment: u.deployment, label: u.label, unit: u, pairs: u.data.pairs, hasPairs, stale, section, counts, groups, unproven: section && section.report ? unprovenLogged(section.report) : [], open, unpaired, cannotTell, outside: outsideView(outside), outsideOpen, leftOut, ready, waiting, waitsOn: up.on || "state", rematch, account, accountListed: !account || listed.includes(account) };
  });
  const out = [];
  for (const r of rows) {
    if (!r.accountListed) out.push(`${r.label}: list its account ${r.account} in step 2.`);
    if (!r.hasPairs) out.push(`${r.label}: match it.`);
    else if (r.section && !r.section.report) out.push(`${r.label}: its pairs file has no report beside it. Match it again.`);
    else if (r.stale) out.push(`${r.label}: its pairs file has fewer matches than when it was matched. Match it again.`);
    for (const x of r.cannotTell || []) out.push(x.text);
    if (r.waiting.length) {
      out.push(r.waitsOn === "outputs" ? waitsForLine(r.label, r.waiting, true) : `${r.label}: waiting on ${joinAnd(r.waiting)}. Its open matches are matched again once ${r.waiting.length === 1 ? "that state is" : "those states are"} back.`);
      continue;
    }
    if (r.rematch) out.push(`${r.label}: the state of ${r.rematch} is back. Match it again.`);
    if (r.counts && r.counts.ambiguous) out.push(`${r.label}: ${r.counts.ambiguous} resource${r.counts.ambiguous === 1 ? " matches" : "s match"} several live ones; pick one below.`);
    if (r.counts && r.counts.unmatched && !r.leftOut) out.push(`${r.label}: ${r.counts.unmatched} resource${r.counts.unmatched === 1 ? " matches" : "s match"} nothing listed; add its match by hand or leave it out knowingly.`);
  }
  return { rows, readyRoots: rows.filter((r) => r.ready).length, open: out };
}

/**
 * Per unit, the folders of this repository it reads whose state is not back
 * yet (`waiting`), or the one whose state came back after the unit was last
 * matched (`rematch`): its import ids may render from those values now.
 */
function upstreamWaits(state, facts) {
  const reads = readsFacts(facts);
  const holds = orderFacts(state, facts).holds;
  const units = unitsOf(state, facts);
  const runs = (facts.runs && facts.runs.runs) || {};
  return (u) => {
    const ups = (reads.waits[u.dir] || []).filter((d) => d !== u.dir && units.some((x) => x.dir === d));
    if (!ups.length) return { waiting: [], rematch: "" };
    const h = holds[u.key];
    // Moving to a new backend, a reader's Match waits until each folder it reads is tagged, its plan handled, its outputs
    // published, and the read moved onto them (the "outputs" hold): only then do its import ids render.
    if (h && READER_HOLDS.includes(h.kind)) return { waiting: h.on.length ? h.on : ups, rematch: "", on: state.choice === "stateless" ? "outputs" : "state" };
    const matched = Date.parse((runs[`pair@${u.key}`] || {}).endedAt || "") || 0;
    // Its upstream came back since: its state planned, or (moving to a new backend) its outputs published and read back.
    const published = (x) => !!(x.data && x.data.outputs && (x.data.outputs.names || []).length && Date.parse(x.data.outputs.at) > matched);
    const back = ups.find((d) => units.some((x) => x.dir === d && x.data && ((x.data.planAt && Date.parse(x.data.planAt) > matched) || published(x))));
    return { waiting: [], rematch: back || "" };
  };
}

/**
 * The values that lived only in the state, as the engine reports them in its
 * dry run (`generated_values`, else `generated`: [{address, type,
 * consumers[]}]). Absent until the engine reports them; read defensively.
 */
export function engineGenerated(doc) {
  if (!doc || typeof doc !== "object") return [];
  // The engine's field is plan.generated; the others are read for older builds.
  const list = (doc.plan && (doc.plan.generated || doc.plan.generated_values)) || doc.generated || doc.generated_values || [];
  if (!Array.isArray(list)) return [];
  const attrsOf = (c) => (Array.isArray(c.attributes) ? c.attributes : Array.isArray(c.attrs) ? c.attrs : []).map(String);
  return list
    .filter((g) => g && typeof g.address === "string")
    .map((g) => ({
      address: g.address,
      type: typeof g.type === "string" ? g.type : "",
      provider: typeof g.provider === "string" ? g.provider : "",
      // `importable` is there only when the engine knows; then the import id is the value itself.
      importId: g.importable === true ? "the value itself" : "",
      // The engine says its provider imports no such value: keeping the old one is no course, so a new value or leaving it out are.
      noImport: g.importable === false,
      fromEngine: true,
      consumers: (Array.isArray(g.consumers) ? g.consumers : []).map((c) => (typeof c === "string" ? { address: c, action: "", attrs: [] } : { address: String((c && c.address) || ""), action: String((c && c.action) || ""), attrs: c ? attrsOf(c) : [] })),
    }));
}

/** What the plan does to a resource, in plain words. */
function actionWords(c) {
  const attrs = c.attrs && c.attrs.length ? ` (${c.attrs.join(", ")})` : "";
  if (c.action === "update") return `changes in place${attrs}`;
  if (c.action === "replace") return `is replaced: destroyed and made again${attrs}`;
  if (c.action === "create") return "is created";
  if (c.action === "delete" || c.action === "destroy") return "is destroyed";
  if (c.action === "import" || c.action === "no-op" || c.action === "none") return "stays as it is";
  return "is read again by the plan";
}

/** The live object a replaced user stands for: its kind and own name when the plan read one. */
function replacedWords(c) {
  const kind = String(c.address.split(".").filter((x) => !x.startsWith("module") && !/^\w+\[/.test(x)).slice(-2, -1)[0] || "").replace(/^[a-z0-9]+_/, "").replace(/_/g, " ");
  return c.id ? `the ${kind || "resource"} ${c.id}` : c.address;
}

/**
 * An argument that holds a secret, by its name: the name ends in a secret
 * word, and no switch word starts it (wait_for_service_account_token is a
 * switch about a token, not a token).
 */
export const SECRET_ARG = { test: (a) => /(^|_)(password|secret|token|key)$/.test(a) && !/^(wait_for|enable|disable|use|create|manage|auto|is|has|allow|skip|ignore|rotate|require)_/.test(a) };

/** What an apply does when terraform sets an argument it could not read back: by argument name, else the general line. */
const UNREAD_EFFECT = [
  [/^(filename|source_code_hash|s3_key|s3_object_version|image_uri|source|content_base64|source_hash|etag)$/, "the code or file is uploaded again"],
  [SECRET_ARG, "the secret is set again from the code"],
];
/**
 * The engine's classification of the plan this unit's apply line would
 * apply: its classification of that saved plan (`planClass`, made for the
 * same plan time), else the one its own dry run carried. Null when the engine
 * gave none: behold's own reading (liveEqual) is used only then.
 */
export function planQuiet(d) {
  const c = appliedClass(d);
  if (c) return engineQuiet(c.doc);
  return engineQuiet(d && d.importsRun);
}

/**
 * The engine's proof for each argument forcing a replace (its
 * unread_replace_paths), by address: each forcing path as the plan gives it
 * (`key`, as planPathKey makes it: a set element's step null), the reference the engine
 * names it by (`path`, as `access_config[0].enabled`), and whether the
 * provider is shown to keep it in state alone (`proven`), and the resources
 * whose replace its planned value follows from (`follows`, from the engine's
 * follows_from, when it names any). Null when the engine gave none.
 */
export function replaceUnread(d) {
  const c = appliedClass(d);
  const doc = c ? c.doc : d && d.importsRun;
  const l = doc && typeof doc === "object" && doc.plan && Array.isArray(doc.plan.unread_replace_paths) ? doc.plan.unread_replace_paths : null;
  if (!l) return null;
  const key = (steps) => JSON.stringify(steps.map((x) => (typeof x === "string" || typeof x === "number" ? x : null)));
  return new Map(
    l
      .filter((x) => x && typeof x.address === "string" && Array.isArray(x.paths))
      .map((x) => [
        x.address,
        x.paths
          .filter((p) => p && Array.isArray(p.steps) && typeof p.path === "string")
          .map((p) => {
            // The resources the engine says this path follows from: its planned value waits on their replace.
            const follows = Array.isArray(p.follows_from) ? p.follows_from.filter((a) => typeof a === "string" && a) : [];
            return { key: key(p.steps), path: p.path, proven: p.proven === true, ...(follows.length ? { follows } : {}) };
          }),
      ]),
  );
}

/** A unit's classification: the one kept beside its plan (every surface reads it), else this session's own. */
export function classOf(state, u) {
  const d = u && u.data;
  return (d && d.planClass) || (state && state.planClass && state.planClass[u.key]) || null;
}

/** The engine's sentence for a plan it could not run, when it gave one. */
export function notRunOf(c) {
  const p = c && c.doc && c.doc.plan;
  return p && p.ran === false && typeof p.not_run === "string" && p.not_run ? p.not_run : "";
}

/** Units whose newest plan changes something, or replaces an import over the arguments it names, and has no classification yet: the panel and the terminal ask for these. */
export function toClassify(state, facts) {
  return unitsOf(state, facts).filter((u) => {
    const d = u.data;
    if (!d || !d.planAt || !d.planFile || (d.planClass && d.planClass.at === d.planAt)) return false;
    if (d.planRead && (d.planRead.importReplaces || []).some((x) => x && x.forced)) return true;
    return ((d.plan && Number(d.plan.change)) || (d.planRead && (d.planRead.updates || []).length) || 0) > 0;
  });
}

/** The engine's classification of this very plan, when it gave one: only it lets an apply take Enter. */
export function appliedClass(d) {
  const c = d && d.planClass;
  return c && c.at && c.at === d.planAt && c.doc && c.doc.plan ? c : null;
}

/** The engine's proof classes of an update that keeps every value the live resource reports while the provider's update still runs. */
export const NO_VALUE_CHANGE_CLASSES = Object.freeze(["unread_only", "default_tags_overlap", "merged_view_unchanged"]);

/**
 * The engine's updates that are not writing updates, by address, each of
 * one kind. `state`: the values are equal and only how state marks a value's
 * sensitivity changes; the apply records it in state and calls no provider
 * (plan.quiet_updates). `novalue`: every value the live resource reports stays
 * the same, and the provider's update still runs
 * (plan.no_value_change_updates). An older engine lists both under
 * quiet_updates: an entry there with a proof class, or proof detail, is read
 * as `novalue`, so the words never claim more than the newer engine does.
 * Null when the engine's plan names neither list: behold's own reading is
 * used then.
 */
export function engineQuiet(doc) {
  const plan = doc && typeof doc === "object" && doc.plan ? doc.plan : null;
  const q = plan && Array.isArray(plan.quiet_updates) ? plan.quiet_updates : null;
  const nv = plan && Array.isArray(plan.no_value_change_updates) ? plan.no_value_change_updates : null;
  if (!q && !nv) return null;
  const strs = (x) => (Array.isArray(x) ? x.map(String) : []);
  const entry = (x, listed) => {
    const e = { classes: strs(x.classes), unreadOnly: strs(x.unread_only), tags: strs(x.default_tags_overlap), merged: strs(x.merged_view_unchanged), attrClasses: x.attribute_classes && typeof x.attribute_classes === "object" ? { ...x.attribute_classes } : {}, reason: typeof x.reason === "string" ? x.reason : "" };
    const proof = e.classes.some((c) => NO_VALUE_CHANGE_CLASSES.includes(c)) || e.unreadOnly.length > 0 || e.tags.length > 0 || e.merged.length > 0;
    return { ...e, kind: listed === "novalue" || proof ? "novalue" : "state" };
  };
  const out = new Map();
  for (const x of q || []) if (x && typeof x.address === "string") out.set(x.address, entry(x, "quiet"));
  // An address in both lists is read as the kind that claims less.
  for (const x of nv || []) if (x && typeof x.address === "string") out.set(x.address, entry(x, "novalue"));
  return out;
}

/** The engine's updates of a classified plan that write, or that only go unknown: address to the changed attribute names. */
export function engineUpdates(doc, field) {
  const q = doc && typeof doc === "object" && doc.plan && Array.isArray(doc.plan[field]) ? doc.plan[field] : [];
  return new Map(q.filter((x) => x && typeof x.address === "string").map((x) => [x.address, Array.isArray(x.attributes) ? x.attributes.map(String) : []]));
}

/**
 * The engine's writing updates the code did not ask for: address to the changed
 * attributes its configuration leaves unset (the engine's `unasked`). An update of
 * class default_fills_null is the provider's default throughout. An older engine
 * sends neither, and the map is empty.
 */
export function engineUnasked(doc) {
  const q = doc && typeof doc === "object" && doc.plan && Array.isArray(doc.plan.writing_updates) ? doc.plan.writing_updates : [];
  const out = new Map();
  for (const x of q) {
    if (!x || typeof x.address !== "string") continue;
    const un = Array.isArray(x.unasked) ? x.unasked.map(String) : x.class === "default_fills_null" && Array.isArray(x.attributes) ? x.attributes.map(String) : [];
    if (un.length) out.set(x.address, un);
  }
  return out;
}

/** What the engine says of a writing update whose every change the configuration leaves unset. */
export const UNASKED_WORDS = "the provider plans this; your code asks for no change";

/** An update the code asked for in part or not at all: "x: the provider plans this; ... (a, b)", or which attributes the code sets and which the provider plans. */
export function unaskedText(address, attrs, unasked) {
  const asked = attrs.filter((a) => !unasked.includes(a));
  return asked.length ? `${address}: your code sets ${asked.join(", ")}; the provider plans ${unasked.join(", ")}` : `${address}: ${UNASKED_WORDS} (${unasked.join(", ")})`;
}

/** The top-level attribute a classified path names: "tags.env:tags_all" is tags, "terraform_labels.demo" is terraform_labels. */
const topOf = (path) => String(path).split(":")[0].split(".")[0];

/** Why an update the plan shows live already keeps its value: "the live value of terraform_labels already equals the code's (effective_labels)". */
export function liveEqualWhy(attrs, liveEq) {
  const by = [...new Set(attrs.map((a) => liveEq[a]))];
  return `the live value of ${attrs.join(", ")} already equals the code's (the plan's ${by.join(", ")})`;
}

/** Why an update keeps every value, or changes only how state marks one, in a few words. */
export function quietWhy(q) {
  const out = [];
  if (q.unreadOnly.length || q.classes.includes("unread_only")) out.push(`${q.unreadOnly.length ? q.unreadOnly.join(", ") : "its settings"} ${q.unreadOnly.length === 1 ? "is" : "are"} never read back from the cloud`);
  if (q.tags.length || q.classes.includes("default_tags_overlap")) out.push(`${q.tags.length ? q.tags.join(", ") : "its tags"} repeat${q.tags.length === 1 ? "s" : ""} the provider's default tags`);
  const merged = q.merged || [];
  if (merged.length || q.classes.includes("merged_view_unchanged")) {
    const views = [...new Set(merged.map((m) => String(m).split(":")[1]).filter(Boolean))];
    const maps = [...new Set(merged.map(topOf))];
    out.push(`${maps.length ? maps.join(", ") : "its labels"} ${maps.length === 1 ? "is" : "are"} already in ${views.length ? views.join(", ") : "the live view"}, which the plan leaves as it is`);
  }
  if (!out.length && q.kind === "state") out.push("only how state marks a value's sensitivity changes");
  if (!out.length && q.reason) out.push(q.reason);
  return out.join("; ") || "every value the live resource reports stays the same";
}

/** The family's word for what an estate holds: cluster objects for a cluster, resources elsewhere. */
export const liveThings = () => (NOUNS.family === "kubernetes" ? "cluster objects" : "resources");

/** The sentence for the updates that only change how state marks a value's sensitivity. */
export function stateOnlyLine(n) {
  return n ? `${n} update${n === 1 ? " changes" : "s change"} how state marks a value's sensitivity; the apply records ${n === 1 ? "it" : "them"} in state and calls no provider.` : "";
}

/** What a provider's update that keeps every value may still leave behind, in the family's nouns: a cluster's new resource version, a cloud's new modification time. */
export function stampWords(past, scope = NOUNS.scope) {
  const may = past ? "may have recorded" : "may record";
  return scope === "cluster" ? `the cluster ${may} a new resource version` : `the cloud ${may} a new modification time`;
}

/** The sentence for the updates that keep every value the live resources report while the provider's update still runs. */
export function noValueChangeLine(n) {
  return n ? `${n} update${n === 1 ? " keeps" : "s keep"} every value your live ${liveThings()} report; the provider still runs its update, so ${stampWords(false)}.` : "";
}

/** The two kinds' sentences once the apply ran: `st` updates of state's sensitivity marks only, `nv` updates that kept every value. */
export function appliedQuietLine(st, nv, things = liveThings(), scope = NOUNS.scope) {
  return [st ? `${st} update${st === 1 ? " changed" : "s changed"} how state marks a value's sensitivity; the apply recorded ${st === 1 ? "it" : "them"} in state and called no provider.` : "", nv ? `${nv} update${nv === 1 ? " kept" : "s kept"} every value your live ${things} report; the provider still ran its update, so ${stampWords(true, scope)}.` : ""].filter(Boolean).join(" ");
}

/** The kind of one update said apart from the writing ones: state, or novalue (behold's own reading included: the provider's update runs). */
export const quietKindOf = (c) => (c && c.quietKind === "state" ? "state" : "novalue");

/** The lines for a plan's updates said apart from the writing ones, one sentence for each kind. */
export function quietLine(quiet) {
  if (!quiet || !quiet.length) return "";
  const st = quiet.filter((c) => quietKindOf(c) === "state").length;
  return [stateOnlyLine(st), noValueChangeLine(quiet.length - st)].filter(Boolean).join(" ");
}

export function unreadEffect(attrs) {
  const hits = new Set();
  for (const a of attrs) {
    const hit = UNREAD_EFFECT.find(([re]) => re.test(a));
    hits.add(hit ? hit[1] : `${a} is set to the code's value`);
  }
  return [...hits].join("; ");
}

/** One value that lived only in the state, with its users, the import block when its type takes one, and the person's choice. */
export function generatedView(g, choice = "", stateless = false) {
  const replaced = g.consumers.filter((c) => c.action === "replace");
  // The engine leaves out a user reached only through a child module's output: its list is a floor.
  const users = g.consumers.map((c) => c.address).join(", ");
  return {
    address: g.address,
    type: g.type,
    choice,
    noImport: !!g.noImport,
    // The engine says the import id is the value itself: a typed old value can be its id.
    importId: g.importId || "",
    consumers: g.consumers.map((c) => ({ ...c, text: `${c.address} ${actionWords(c)}` })),
    text: `${g.address} held a value that existed only in the lost state. The plan makes a new value.${g.consumers.length ? ` It is used by at least ${users}.` : ""}${replaced.length ? ` That replaces ${replaced.map(replacedWords).join(", ")}.` : ""}`,
    keptText: stateless
      ? "behold cold-start asks for the old value and matches it with that value as its id. Approving keeps that value in the records bucket. A strict secrets setting keeps a password out of the bucket."
      : "The old value goes in an import block. terraform then keeps it in the new state.",
    importBlock: g.importId ? `import {\n  to = ${g.address}\n  id = "<${g.importId}>"\n}` : "",
    importText: g.importId ? `Its type takes the value back as an import id: ${g.importId}. Add this block to the imports file with the value in the angle brackets. Then plan again.` : `Its type (${g.type || "this kind"}) takes no import. Choose one of the other two.`,
    readBack: g.importId ? `${g.consumers.length ? `Where the value can be read back: from ${g.consumers.map((c) => c.address).join(" or ")} which the code builds from it. A password or key comes from where it was kept.` : "Find the value where it was kept."}${g.importHint ? ` ${g.importHint}` : ""}` : "",
    acceptText: g.consumers.length ? `A new value: ${g.consumers.map((c) => `${c.address} ${actionWords(c)}`).join("; ")}.` : "A new value is made. It has no users in this folder.",
    // Taking a new value that replaces something live is a destroy: it needs its own tick.
    replaces: replaced.map(replacedWords),
    acceptLabel: replaced.length ? `Take a new value. This replaces ${replaced.map(replacedWords).join(" and ")}` : "Take a new value",
    replaceTick: replaced.length ? `I accept that the apply destroys ${replaced.map(replacedWords).join(" and ")} and makes ${replaced.length === 1 ? "it" : "them"} again.` : "",
    leaveText: "Leave it out for now: behold comments its block out, the edit shown first. Give its users the value as a variable.",
  };
}

/**
 * terraform's plan of one unit, read: the summary line, every in-place change
 * listed per resource with the attributes it touches, and the values that
 * lived only in the state. Statuses, each with one next action:
 *   applied        no changes: the state is back
 *   blocked        something to add (not a lost value), destroy or replace
 *   hold           a lost value with no choice made yet
 *   replan         a choice was made that needs a new plan
 *   secret         the apply overwrites a live secret value the person has not chosen to overwrite
 *   read-changes   in-place changes the person has not ticked as read
 *   accepted       every add is a lost value the person chose to make anew
 *   ready          N to import, 0 to add, 0 to destroy, changes read
 * `opts`: read (the saved plan read), updates (from the text when no read),
 * readChanges (the person ticked this plan's changes), choices (per address),
 * engine (the engine's own list of lost values).
 */
/** An error that comes from reading another folder's state, or the hosted platform that held it. */
const READ_STOP = /remote_state|discovery document|terraform_remote_state|state snapshot|No stored state/i;

/** The sentence for a secret the apply overwrites in place. */
export const overwriteText = (address) => `The apply overwrites the secret value of ${address}. The live one is lost.`;
/**
 * A value the plan marks known after apply: the provider decides it at apply.
 * One wording for the question, Done and the report (providerDecidesLine,
 * DECIDED_CELL), never "changes".
 */
export const PROVIDER_DECIDES = "the provider decides this value at apply";

/** The attributes an update's plan marks known after apply, in one sentence; "" for none. */
export function providerDecidesLine(attrs) {
  const a = (attrs || []).filter(Boolean);
  return a.length ? `The plan leaves ${a.length === 1 ? "this" : "these"} for the provider to decide at apply: ${a.join(", ")}.` : "";
}

/** A report cell for a secret whose value the plan left to the provider: it says no change of its own. */
export const DECIDED_CELL = "decided by the provider at apply; the plan did not show it";

/** An overwrite with the code's own value (no new generated value): the live one is lost only if it differs. */
export const writeText = (address, attrs) => `The apply writes the code's value to ${attrs.join(", ")} of ${address}. A live value that differs is replaced.`;

/** The two courses for a live secret the apply would overwrite, and the third when an import gave it its value. */
export const OVERWRITE_COURSES = {
  keep: { label: "Keep the live value", cost: "The code ignores the attribute, so terraform leaves the live secret as it is. terraform stops updating it from your code until the ignore comes out." },
  overwrite: { label: "Overwrite it", cost: "The apply writes the code's value. The live secret is gone. Whatever reads it must take the new one." },
  out: { label: "Leave it out of state", cost: "The generated value is not imported. The resource that holds the secret ignores it and keeps the live one." },
  // The plan shows no new value for the secret: the provider decides it at apply. Said as the plan says it, and no more.
  update: { label: "Run the update", cost: `The apply runs the provider's update. ${PROVIDER_DECIDES[0].toUpperCase()}${PROVIDER_DECIDES.slice(1)}; the plan does not show it.` },
};

/** An update of a secret whose planned value is unknown until the apply: what the plan says of it, and no more. */
export const unknownSecretText = (address, attrs) => `The apply runs the provider's update of ${attrs.join(", ")} of ${address}, and ${PROVIDER_DECIDES}; the plan does not show it.`;

/** Why keep is not offered for a secret's update that a code edit cannot clear. */
export const noEditClears = (attrs) => `No edit of the code clears this update: your code sets ${attrs.length === 1 ? "no" : "none of"} ${attrs.join(", ")}, so an ignore of ${attrs.length === 1 ? "it" : "them"} leaves the update as it is.`;

/** The two courses for any other update the apply writes: the same keep edit as a secret's, so the next plan shows the update gone. */
export const UPDATE_COURSES = {
  accept: { label: "Accept it", cost: "The apply sends the code's value." },
  keep: { label: "Keep the live value", cost: "The code ignores the setting, so terraform leaves the live value as it is. terraform stops updating it from your code until the ignore comes out." },
};

/** The secrets the person chose to overwrite in this unit: an answer holds across a re-plan. */
export function overwritesChosen(state, key, planAt) {
  const o = state && state.overwrites && state.overwrites[key];
  return new Set(planAt && o ? o.keys : []);
}

/** Variables read back from a live resource in this run, by name: the resource each came from. */
export function readBackOf(importsRun, courses = {}) {
  const out = {};
  for (const v of recoveredValues(importsRun)) if (v.secret && v.variable && v.foundIn && !v.error && courses[v.address] === "import") out[v.variable] = v.foundIn;
  for (const v of liveValues(importsRun)) if (v.read === "returned") out[v.variable] = v.address;
  return out;
}

const confAddr = (a) => a.replace(/\[[^\]]*\]/g, "");

/**
 * The in-place updates that set a sensitive attribute, read: each one either
 * overwrites the live secret (its own class, held until the person chooses),
 * or sets it again with the same value, when every reference its code makes
 * is a variable read back from this same resource in this run.
 */
/** An attribute the plan sets to a known value, with that value ("client_secret_version to 1"); a secret's value or one the plan does not show is the name alone. */
function plannedTo(u, a) {
  const v = u && u.values && u.values[a];
  const after = v && typeof v.after === "string" ? v.after : "";
  return after && after !== "(secret)" && !(u.sensitive || []).includes(a) ? `${a} to ${after}` : a;
}

export function secretUpdates(updates, { readBack = {}, importedValues = [], chosen = new Set(), unasked = new Map() } = {}) {
  const overwrites = [];
  const same = [];
  for (const u of updates || []) {
    const sens = u.sensitive || [];
    if (!sens.length) continue;
    const refs = u.sensitiveRefs || {};
    const fromHere = (k) => (refs[k] || []).length > 0 && refs[k].every((r) => r.startsWith("var.") && readBack[r.slice(4).split(".")[0]] === u.address);
    if (sens.every(fromHere)) {
      same.push({ address: u.address, attrs: sens, text: `${u.address}: ${sens.join(", ")} is set again with the same value. It was read back from this resource in this run.` });
      continue;
    }
    const from = importedValues.filter((g) => sens.some((k) => (refs[k] || []).some((r) => r === confAddr(g) || r.startsWith(`${confAddr(g)}.`))));
    const others = (u.attrs || []).filter((a) => !sens.includes(a));
    // What else the update writes: a computed attribute that only goes unknown follows the secret, and ignoring the secret takes it too.
    const drives = others.filter((a) => !(u.unknownOnly || []).includes(a));
    // The rest the plan marks known after apply: the provider decides them, and the plan shows no new value.
    const decided = others.filter((a) => (u.unknownOnly || []).includes(a));
    // Every secret the update names is planned unknown, and no generated value replaces it: the plan shows no new value, only the provider's update.
    const unknown = !from.length && sens.every((k) => (u.sensitiveUnknown || []).includes(k));
    // The engine says the code sets none of what the update changes: an ignore_changes edit clears none of it.
    const asked = unasked.get(u.address);
    const noEdit = !!asked && (u.attrs || []).length > 0 && (u.attrs || []).every((a) => asked.includes(a));
    overwrites.push({
      address: u.address,
      attrs: sens,
      from,
      chosen: chosen.has(u.address),
      // The live secret is lost for certain only when a new generated value replaces it (a rotation).
      text: from.length ? overwriteText(u.address) : unknown ? unknownSecretText(u.address, sens) : writeText(u.address, sens),
      ...(unknown ? { unknown: true } : {}),
      ...(noEdit ? { noEdit: true } : {}),
      // The secrets the import's read has no value for, and what the code's value of each refers to.
      ...(Array.isArray(u.unheld) && u.unheld.length ? { unheld: u.unheld } : {}),
      ...(Object.keys(refs).length ? { refs } : {}),
      others,
      ...(decided.length ? { decided } : {}),
      // Keep (ignoring the secret attributes) removes the whole update only when nothing else of it is written, and an edit of the code can clear it.
      keepRemoves: drives.length === 0 && !noEdit,
      detail: [
        `The secret attribute${sens.length === 1 ? "" : "s"}: ${sens.join(", ")}.`,
        ...from.map((g) => `Its value comes from ${g}, which this plan imports. The import does not carry the live value. Leave ${g} out of state to keep it.`),
        ...(drives.length ? [`It also changes ${drives.map((a) => plannedTo(u, a)).join(", ")}.`] : []),
        ...(decided.length ? [providerDecidesLine(decided)] : []),
        ...(noEdit ? [noEditClears(u.attrs)] : []),
      ],
    });
  }
  return { overwrites, same };
}

export function planView(plan, opts = {}) {
  const read = opts.read || null;
  if (!plan && !read) return null;
  if (plan && plan.failed) return { status: "blocked", ready: false, applied: false, headline: `terraform plan stopped: ${plan.error}`, line: "", todo: [READ_STOP.test(plan.error) ? "A read of another folder's state failed. That folder's state comes back first. Then plan this one again." : "Fix what the error says. Then plan again."], updates: [], unread: [], real: [], overwrites: [], importReplaces: [], generated: [], ticked: {} };
  if (plan && plan.noChanges) return { status: "applied", ready: true, applied: true, line: "The state matches what is live.", todo: [], updates: [], unread: [], real: [], overwrites: [], importReplaces: [], generated: [], ticked: {} };
  const creates = read ? read.creates : (plan && plan.creates) || [];
  const counts = read
    ? // A replace is one add and one destroy, an import's replace included: the counts match terraform's own line.
      { import: read.imports, add: read.creates.length + read.replaces.length + (read.importReplaces || []).length, change: read.updates.length, destroy: read.deletes.length + read.replaces.length + (read.importReplaces || []).length }
    : { import: plan.import, add: plan.add, change: plan.change, destroy: plan.destroy };
  const replaces = read ? read.replaces : plan.replaces || [];
  const destroys = read ? read.deletes : plan.destroys || [];
  const updates = read ? read.updates : opts.updates || [];
  const lost = new Map();
  for (const g of [...((read && read.generated) || []), ...(opts.engine || [])]) if (!lost.has(g.address)) lost.set(g.address, g);
  // A secret left out of state is a new value the person accepted.
  const choices = Object.fromEntries(Object.entries(opts.choices || {}).map(([k, v]) => [k, v === "out" ? "accept" : v]));
  const generated = [...lost.values()].filter((g) => creates.includes(g.address)).map((g) => generatedView(g, choices[g.address] || ""));
  // A value its type takes back as an import comes first: that is the choice to try first.
  generated.sort((a, b) => Number(!a.importBlock) - Number(!b.importBlock));
  const lostAddr = new Set(generated.map((g) => g.address));
  const otherAdds = creates.filter((a) => !lostAddr.has(a));
  const todo = [];
  if (otherAdds.length || (!read && counts.add > creates.length)) todo.push(`${read ? otherAdds.length : counts.add - generated.length} to add${otherAdds.length ? ` (${otherAdds.join(", ")})` : ""}: each needs a match or a corrected id. Match it in step 4. Then write the imports file and plan again. Apply only at 0 to add.`);
  if (destroys.length || (!read && counts.destroy && !replaces.length)) todo.push(`${destroys.length || counts.destroy} to destroy${destroys.length ? ` (${destroys.join(", ")})` : ""}: apply only at 0 to destroy. Find out why first.`);
  if (replaces.length) todo.push(`${replaces.join(", ")} would be replaced. Change the code to match the live resource. Then plan again.`);
  // An import whose arguments differ from the code: the import read the provider's value, the code asks another.
  const importReplaces = (read && read.importReplaces) || [];
  for (const r of importReplaces)
    if (r.generated) todo.push(`${r.address} would be made again: its import cannot carry ${r.attrs.length ? r.attrs.join(", ") : "an argument"} the code sets. Ignore ${r.attrs.length === 1 ? "it" : "them"} in the code to keep the imported value. Then plan again.`);
    else todo.push(`${r.address} would be made again because ${r.attrs.length ? r.attrs.join(", ") : "an argument"} in the code differs from what the import read. Ignore ${r.attrs.length === 1 ? "it" : "them"} in the code, or set ${r.attrs.length === 1 ? "it" : "them"} to the value the import read. Then plan again.`);
  const line = `${counts.import} to import, ${counts.add} to add, ${counts.change} to change, ${counts.destroy} to destroy`;
  const classDoc = opts.applied && opts.applied.doc ? opts.applied.doc : null;
  const secrets = secretUpdates(updates, { readBack: opts.readBack || {}, importedValues: (read && read.importedValues) || [], chosen: opts.overwrite instanceof Set ? opts.overwrite : new Set(), unasked: classDoc ? engineUnasked(classDoc) : new Map() });
  const overwritten = new Set(secrets.overwrites.map((o) => o.address));
  const sameValue = new Map(secrets.same.map((o) => [o.address, o]));
  // The engine's classification, when its plan carries one, over behold's own reading of what came back empty.
  const quietOf = opts.quiet instanceof Map ? opts.quiet : null;
  // The engine's classification of this very plan: what it writes, and what only goes unknown.
  const applied = opts.applied && opts.applied.doc ? opts.applied.doc : null;
  const writingOf = applied ? engineUpdates(applied, "writing_updates") : new Map();
  const unknownOf = applied ? engineUpdates(applied, "computed_unknown_updates") : new Map();
  const unaskedOf = applied ? engineUnasked(applied) : new Map();
  const changeList = updates.filter((u) => !overwritten.has(u.address)).map((u) => {
    const attrs = u.attrs || [];
    const q = quietOf && quietOf.get(u.address);
    // behold's own reading, by attribute name: a changed attribute equal to an unchanged effective_* one.
    // A fallback only: used when the engine classified nothing in this plan, so it never covers an attribute
    // the engine saw and left out of its quiet list (that is a real change by the engine's word).
    const liveEq = quietOf ? {} : u.liveEqual || {};
    if (attrs.length > 0 && attrs.every((a) => liveEq[a])) {
      const why = liveEqualWhy(attrs, liveEq);
      return { address: u.address, attrs, onlyUnread: false, quiet: true, quietKind: "novalue", quietClasses: ["live_equal"], effect: why, text: `${u.address}: ${why}.` };
    }
    // terraform's own plan: no value changes and only a sensitivity mark differs. terraform records it in state and calls no provider.
    const marks = !attrs.length && !writingOf.has(u.address) ? (u.marksOnly || []).map(String) : [];
    if (marks.length) {
      const why = `only how state marks ${marks.join(", ")} as sensitive changes; the values stay the same`;
      return { address: u.address, attrs: marks, onlyUnread: false, quiet: true, quietKind: "state", quietClasses: ["sensitivity_only"], effect: why, text: `${u.address}: ${why}.` };
    }
    // The engine says this update only marks computed values unknown: the code asks no change. Never quiet, never Enter.
    if (unknownOf.has(u.address)) return { address: u.address, attrs, onlyUnread: false, computed: true, effect: COMPUTED_WORDS, text: `${u.address}: ${COMPUTED_WORDS}.` };
    // What the engine says this update writes, by attribute name: the question says those.
    const writes = writingOf.get(u.address);
    // Quiet only when the engine names every changed attribute of the resource: one it leaves out may write.
    // A state-only update names no attribute: its values are equal, so it covers every one the plan shows.
    const covered = q && !writes ? new Set([...q.unreadOnly, ...q.tags, ...(q.merged || []), ...Object.keys(q.attrClasses || {})].map(topOf)) : new Set();
    if (q && attrs.length > 0 && (attrs.every((a) => covered.has(a)) || (q.kind === "state" && !writes))) {
      const classes = q.classes.length ? q.classes : [...(q.unreadOnly.length ? ["unread_only"] : []), ...(q.tags.length ? ["default_tags_overlap"] : [])];
      return { address: u.address, attrs, onlyUnread: false, quiet: true, quietKind: q.kind, quietClasses: classes, effect: quietWhy(q), text: `${u.address}: ${quietWhy(q)}.` };
    }
    if (quietOf) {
      const shown = writes && writes.length ? writes : attrs;
      const named = shown.length ? shown.join(", ") : "attributes left unnamed in the plan text";
      const same = sameValue.get(u.address);
      if (same) return { address: u.address, attrs, onlyUnread: false, effect: "", sameValue: true, text: same.text };
      // The engine names the changed attributes the code leaves unset: the provider plans those.
      const unasked = (unaskedOf.get(u.address) || []).filter((a) => shown.includes(a));
      if (unasked.length) return { address: u.address, attrs: shown, onlyUnread: false, effect: "", unasked, unaskedAll: unasked.length === shown.length, text: unaskedText(u.address, shown, unasked), ...(u.values ? { values: u.values } : {}) };
      return { address: u.address, attrs: shown, onlyUnread: false, effect: "", ...(shown.length ? {} : { unnamed: true }), text: `${u.address}: ${named}`, ...(u.values ? { values: u.values } : {}) };
    }
    const unread = (u.unread || []).filter((a) => attrs.includes(a));
    const named = attrs.length ? attrs.join(", ") : "attributes left unnamed in the plan text";
    // Every changed attribute came back empty from the import: the cloud holds no value for them.
    const onlyUnread = attrs.length > 0 && unread.length === attrs.length;
    const same = sameValue.get(u.address);
    if (same) return { address: u.address, attrs, onlyUnread: false, effect: "", sameValue: true, text: same.text };
    return { address: u.address, attrs, onlyUnread, effect: onlyUnread ? unreadEffect(attrs) : "", ...(attrs.length ? {} : { unnamed: true }), text: onlyUnread ? `${u.address}: ${unreadEffect(attrs)}.` : `${u.address}: ${named}`, ...(u.values ? { values: u.values } : {}) };
  });
  // terraform sets what it could not read back: one tick for the group. Each real difference: a tick each.
  const unread = changeList.filter((c) => c.onlyUnread);
  // An update that is not a writing one (state-only, or no value changed) needs no tick: it is said, and the report keeps it.
  const quiet = changeList.filter((c) => c.quiet);
  // Updates the provider plans on every run with no change asked: said, never ticked, never quiet.
  const computed = changeList.filter((c) => c.computed);
  const real = changeList.filter((c) => !c.onlyUnread && !c.quiet && !c.computed);
  // Import-only for the apply's Enter: only the engine's classification of this very plan, and every update one the apply records in state with no provider call.
  // An update whose provider call still runs keeps the apply the person's: it runs on the typed yes.
  const allQuiet = !!applied && counts.change > 0 && quiet.length === counts.change && quiet.length === updates.length && quiet.every((c) => quietKindOf(c) === "state" && !c.quietClasses.includes("live_equal"));
  // Nothing left but what the provider plans every run: the state matches what is live.
  if (applied && read && everyRunOnly(counts, applied) && updates.length && computed.length === updates.length) {
    return { status: "applied", ready: true, applied: true, line: `The state matches what is live. ${computedLine(computed)}`, todo: [], updates: changeList, unread: [], real: [], quiet: [], computed, overwrites: [], importReplaces: [], generated: [], ticked: {} };
  }
  const ticked = opts.readChanges === true ? null : opts.ticked instanceof Set ? opts.ticked : new Set();
  const has = (k) => ticked === null || ticked.has(k);
  const needs = [...(unread.length ? ["unread"] : []), ...real.map((c) => c.address), ...generated.filter((g) => g.choice === "accept" && g.replaceTick).map((g) => `new:${g.address}`)];
  const open = needs.filter((k) => !has(k));
  const overwrites = secrets.overwrites;
  // The engine could not run its own plan of this one: its sentence stands where the classification would.
  const notRun = typeof opts.notRun === "string" ? opts.notRun : "";
  const base = { applied: false, line, todo, adds: otherAdds, updates: changeList, unread, quiet, quietLine: notRun ? `The engine did not classify this plan: ${notRun}` : quietLine(quiet), notRun, computed, computedLine: computedLine(computed), classified: !!applied, allQuiet, real, overwrites, importReplaces, generated, counts, ticked: Object.fromEntries(needs.map((k) => [k, has(k)])) };
  // Nothing that destroys is ever ready, whatever else the plan says.
  if (!todo.length && (counts.destroy > 0 || replaces.length || importReplaces.length)) todo.push(`${counts.destroy} to destroy: apply only at 0 to destroy. Find out why first.`);
  const rest = withNotRun(base, finish(base, { todo, generated, overwrites, open, counts, quiet, computed, line }));
  return rest;
}

/** The plan's headline with the engine's not-run sentence after it, when there is one. */
function withNotRun(base, v) {
  return base.notRun ? { ...v, headline: `${v.headline} ${base.quietLine}` } : v;
}

function finish(base, { todo, generated, overwrites, open, counts, quiet, computed, line }) {
  if (todo.length) return { ...base, status: "blocked", ready: false, headline: `Not ready: ${line}.` };
  if (generated.some((g) => !g.choice)) return { ...base, status: "hold", ready: false, headline: `Held: ${generated.length} value${generated.length === 1 ? "" : "s"} lived only in the lost state. Choose what to do with each below.` };
  const replan = generated.filter((g) => g.choice === "import" || g.choice === "leave").map((g) => g.address);
  if (replan.length) return { ...base, status: "replan", ready: false, headline: `Plan again to take in your choice for ${replan.join(", ")}.` };
  // A secret overwritten in place is never ready by default: only its own choice lets it through.
  const toChoose = overwrites.filter((o) => !o.chosen);
  if (toChoose.length) return { ...base, status: "secret", ready: false, headline: `Held: the apply overwrites ${toChoose.length === 1 ? "a live secret value" : `${toChoose.length} live secret values`}. Choose for each below.` };
  // An update that writes, its attributes named, is accepted or kept; the other items are ticked.
  const updatesOnly = open.every((k) => base.real.some((c) => c.address === k && c.attrs.length > 0));
  if (open.length) return { ...base, status: "read-changes", ready: false, headline: updatesOnly ? `${open.length} update${open.length === 1 ? "" : "s"} to accept or keep below.` : `${open.length} ${open.length === 1 ? "item needs" : "items need"} your tick below.` };
  if (generated.length) return { ...base, status: "accepted", ready: false, headline: `Ready with new values: the apply also makes the ${generated.length === 1 ? "value" : "values"} you accepted (${generated.map((g) => g.address).join(", ")}).` };
  return { ...base, status: "ready", ready: true, headline: `Ready: ${counts.import} to import, 0 to add, ${counts.change} to change, 0 to destroy.${quiet.length ? ` ${quietLine(quiet)}` : ""}${computed.length ? ` ${computedLine(computed)}` : ""}` };
}

/**
 * The one test of a plan whose every change is an update the provider plans on
 * every run: nothing to import, add or destroy, and each change one the
 * engine's classification of this very plan lists under
 * computed_unknown_updates. Their addresses, or null for any other plan. Such
 * a folder is recovered: the plan Done, --status and the report read.
 */
export function everyRunOnly(counts, classDoc) {
  const c = counts || {};
  const n = Number(c.change) || 0;
  if (!n || Number(c.import ?? c.imports) || Number(c.add) || Number(c.destroy)) return null;
  const l = classDoc && classDoc.plan && Array.isArray(classDoc.plan.computed_unknown_updates) ? classDoc.plan.computed_unknown_updates : [];
  const at = [...new Set(l.filter((x) => x && typeof x.address === "string").map((x) => x.address))];
  return at.length === n ? at : null;
}

/** Whether a folder's plan shows its state recovered: no changes, or only updates the provider plans on every run (plan.everyRun, from everyRunOnly). */
export function planSettled(plan) {
  return !!plan && (plan.noChanges === true || (Array.isArray(plan.everyRun) && plan.everyRun.length > 0));
}

/** The one line for those updates on Done, --status and the report, when no apply of this recovery ran them: "1 resource plans an update on every run that your code does not ask for: <address>." "" for none. */
export function everyRunLine(addresses) {
  const a = [...new Set(addresses || [])];
  if (!a.length) return "";
  return `${a.length} resource${a.length === 1 ? " plans" : "s plan"} an update on every run that your code does not ask for: ${a.join(", ")}.`;
}

/**
 * The one line for those updates once an apply of this recovery ran them, on
 * Done, --status and the report: each address with its attributes, and that
 * terraform plan shows it on every run. `items` are { address, attributes }.
 * "" for none.
 */
export function everyRunRanLine(items) {
  const by = new Map();
  for (const x of items || []) if (x && x.address) by.set(x.address, [...new Set([...(by.get(x.address) || []), ...(x.attributes || [])])]);
  if (!by.size) return "";
  const named = [...by].map(([a, attrs]) => (attrs.length ? `${a} (${attrs.join(", ")})` : a));
  const one = named.length === 1;
  return `The provider's update ran on ${named.join(", ")}; terraform plan shows ${one ? "it" : "them"} again on every run, and your code asks for no change.`;
}

/** The words for a plan that holds only the provider's every-run updates. */
export const EVERY_RUN_ONLY = "only the provider's every-run update";

/**
 * Plans after the import in one phrase, the same on Done, --status and the
 * report: "1 of 1 plan shows only the provider's every-run update", "2 of 2
 * plans show no changes", or both counts. "No changes" counts only plans with
 * zero changes. `plans` are each folder's { noChanges, everyRun }.
 */
export function plansShowWords(plans) {
  const ps = (plans || []).filter(Boolean);
  const n = ps.length;
  const clean = ps.filter((p) => p.noChanges === true).length;
  const every = ps.filter((p) => p.noChanges !== true && Array.isArray(p.everyRun) && p.everyRun.length > 0);
  const updates = every.reduce((a, p) => a + p.everyRun.length, 0);
  const only = `${EVERY_RUN_ONLY}${updates === 1 ? "" : "s"}`;
  const verb = (k) => (k === 1 ? "shows" : "show");
  const lead = n === 1 ? "plan shows" : "plans show";
  if (!every.length) return `${clean} of ${n} ${lead} no changes`;
  if (!clean) return `${every.length} of ${n} ${lead} ${only}`;
  return `${clean} of ${n} ${lead} no changes and ${every.length} ${verb(every.length)} ${only}`;
}

/**
 * The one fact about a folder's final plan that every sentence about it comes
 * from: "none" for zero changes, "every-run" for only the provider's every-run
 * updates (plan.everyRun, from everyRunOnly), "other" for anything else.
 */
export function planFact(plan) {
  if (plan && plan.noChanges === true) return "none";
  if (plan && Array.isArray(plan.everyRun) && plan.everyRun.length > 0) return "every-run";
  return "other";
}

/**
 * The words after "terraform plan shows" for one or more settled plans:
 * "no changes", "only the provider's every-run update(s)", or both joined by
 * "or" when the folders differ. `plans` are each folder's { noChanges, everyRun }.
 */
export function planShowsText(plans) {
  const ps = (Array.isArray(plans) ? plans : [plans]).filter(Boolean);
  const every = ps.filter((p) => planFact(p) === "every-run");
  const none = ps.some((p) => planFact(p) === "none");
  if (!every.length) return "no changes";
  const updates = new Set(every.flatMap((p) => p.everyRun)).size;
  const only = `${EVERY_RUN_ONLY}${updates === 1 ? "" : "s"}`;
  return none ? `no changes or ${only}` : only;
}

/**
 * terraform plan -detailed-exitcode's exit for those plans, in one sentence:
 * 0 for zero changes, 2 for a plan that holds the provider's every-run update.
 * "" when no plan is settled.
 */
export function exitCodeLine(plans) {
  const ps = (Array.isArray(plans) ? plans : [plans]).filter(Boolean);
  const facts = ps.map(planFact);
  const every = ps.filter((p) => planFact(p) === "every-run");
  const updates = new Set(every.flatMap((p) => p.everyRun)).size;
  const alone = `for the every-run update${updates === 1 ? "" : "s"} alone`;
  const zero = facts.includes("none");
  if (!every.length) return zero ? "terraform plan -detailed-exitcode exits 0." : "";
  if (!zero) return `terraform plan -detailed-exitcode exits 2, ${alone}.`;
  return `terraform plan -detailed-exitcode exits 0 where the plan shows no changes, and 2, ${alone}, where it shows ${EVERY_RUN_ONLY}${updates === 1 ? "" : "s"}.`;
}

/** A line run from the repository root as terraform's own -chdir: `cd app && terraform plan` is `terraform -chdir=app plan`. In behold's image every terraform line is said so. */
export function chdirLine(line) {
  return String(line).replace(/^cd (\S+) && terraform /, "terraform -chdir=$1 ");
}

/**
 * The secret arguments an ignore keeps live, each once as <address>.<argument>:
 * the code edits of kind ignore_changes marked secret, less those taken out
 * again later. No read returns such a value, so the state holds none.
 */
export function keptLiveArgs(edits) {
  const on = new Map();
  for (const e of edits || []) {
    if (!e || e.kind !== "ignore_changes" || !e.address) continue;
    for (const a of e.attributes || []) {
      const k = `${e.address}.${a}`;
      if (e.removed) on.delete(k);
      else if (e.secret) on.set(k, true);
    }
  }
  return [...on.keys()];
}

/** The one line for them on Done and in the report, or "". */
export function keptLiveLine(edits) {
  const a = keptLiveArgs(edits);
  return a.length ? `Kept live, not in state: ${a.join(", ")}.` : "";
}

/** What the engine says of an update that only marks computed values unknown. */
export const COMPUTED_WORDS = "the provider plans this on every run; your code asks for no change";

/** The line for those updates: "2 updates: the provider plans these on every run; your code asks for no change." */
export function computedLine(computed) {
  if (!computed || !computed.length) return "";
  return `${computed.length} update${computed.length === 1 ? "" : "s"} (${computed.map((c) => c.address).join(", ")}): the provider plans ${computed.length === 1 ? "this" : "these"} on every run; your code asks for no change.`;
}

/** A value terraform generated: no cloud object holds it, so it counts apart from the cloud resources. */
export const GENERATED_TYPE = /^(random_[a-z_]+|tls_private_key|time_[a-z_]+)\./;

/**
 * A resource the engine's pairing says is a value terraform generated, held
 * by no cloud object: no listing has it, so Match asks nothing about it and
 * the dry run's list of generated values does. Read from its reason, the only
 * place the engine says so, for any type.
 */
export function engineSaysGenerated(u) {
  return !!u && u.status === "not_listed" && /\bis a value terraform generated\b/.test(String(u.reason || ""));
}

/**
 * A unit's resources as its match report holds them, one address per
 * instance (what its plan imports): {resources, generated}, each a list of
 * addresses, or null without a report.
 */
export function reportResources(report) {
  if (!report || typeof report !== "object") return null;
  const out = new Set();
  // The engine's report as written (snake case) or as the graph carries it (camel case).
  for (const k of ["paired", "kept", "owned", "ambiguous", "unmatched", "undetermined", "not_listed", "notListed", "outside_listing", "outsideListing", "uncovered_providers", "uncoveredProviders"])
    for (const x of report[k] || []) {
      if (typeof x === "string") out.add(x);
      else if (x && typeof x.address === "string") out.add(x.address);
      else if (x && Array.isArray(x.addresses)) for (const a of x.addresses) if (typeof a === "string") out.add(a);
    }
  const all = [...out].filter(Boolean);
  return { resources: all.filter((a) => !GENERATED_TYPE.test(a)), generated: all.filter((a) => GENERATED_TYPE.test(a)) };
}

/**
 * The estate's one count, at every moment: resource instances as the match
 * reports hold them, generated values apart. `exact` once every unit has a
 * report; before that, `blocks` is the code's resource blocks. `units`: per
 * unit key, {resources, generated} (lists of addresses), for every unit with a
 * report. The terminal, the view and the report say these numbers.
 */
export function resourceCount(state, facts) {
  const rows = pairFacts(state, facts).rows;
  const units = {};
  let resources = 0;
  let generated = 0;
  let aside = 0;
  for (const r of rows) {
    const got = reportResources(r.section && r.section.report);
    if (!got) continue;
    // A block set aside by a leave-out is still declared: counted, and said as set aside, before and after its folder is matched again without it.
    const block = (a) => String(a).replace(/\[[^\]]*\]$/, "");
    const asideOf = ((r.unit && r.unit.data && r.unit.data.outside) || []).filter((o) => o && o.course === "set-aside" && !GENERATED_TYPE.test(String(o.address).replace(/^(module\.[^.]+\.)*/, ""))).map((o) => o.address);
    const mine = [...got.resources, ...asideOf.filter((b) => !got.resources.some((a) => a === b || block(a) === b))];
    units[r.key] = { resources: mine, generated: got.generated, aside: asideOf };
    resources += mine.length;
    generated += got.generated.length;
    aside += asideOf.length;
  }
  const declared = facts && facts.files && facts.files.declared;
  const blocks = declared && typeof declared.blocks === "number" ? declared.blocks : 0;
  return { exact: rows.length > 0 && Object.keys(units).length === rows.length, resources, generated, aside, blocks, units };
}

/** The count in words: "96 resources, 3 of them set aside, and 2 generated values", or the code's blocks before every unit is matched. */
export function resourceWords(count) {
  const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  if (!count.exact) return n(count.blocks, "resource block");
  const aside = count.aside ? `, ${count.aside} of them set aside${count.generated ? "," : ""}` : "";
  return `${n(count.resources, "resource")}${aside}${count.generated ? ` and ${n(count.generated, "generated value")}` : ""}`;
}

/**
 * The recovery's result in one line, as the terminal prints it at Done: how
 * many resources the states hold of how many the code declares, the
 * generated values apart, and each one set aside. "" until every unit's state was read. `run`: GET /api/cold-start/facts.
 */
/**
 * One unit's resources, address by address: what the code declares (matched,
 * left out, or in the state), what the state holds, what is set aside and
 * what is still left out. Every count and list at Done and in the report is
 * read from this table, so no two of them can disagree. null when the state's
 * addresses were not read (a state in a bucket).
 */
export function addressTable(u) {
  const st = u && u.state;
  if (!st || !Array.isArray(st.addresses)) return null;
  const inState = new Set(st.addresses);
  const block = (a) => String(a).replace(/\[[^\]]*\]$/, "");
  const code = new Set([...inState, ...(u.resources || []).map((r) => r.address), ...(u.left || []).map((l) => l.address)].filter(Boolean));
  const asideBlocks = (u.outside || []).filter((o) => o.course === "set-aside").map((o) => o.address);
  const isAside = (a) => asideBlocks.some((b) => a === b || block(a) === b);
  // A set-aside block that is back in the state is no longer set aside.
  const aside = asideBlocks.filter((b) => ![...inState].some((a) => a === b || block(a) === b));
  const gen = (a) => GENERATED_TYPE.test(String(a).replace(/^(module\.[^.]+\.)*/, ""));
  const left = [...code].filter((a) => !inState.has(a) && !isAside(a));
  const leftAside = [...code].filter((a) => !inState.has(a) && isAside(a));
  return {
    inState: [...inState].filter((a) => !gen(a)),
    generatedInState: [...inState].filter(gen),
    left: left.filter((a) => !gen(a)),
    aside,
    leftAside: leftAside.filter((a) => !gen(a)),
  };
}

/** The counts Done says: resources in state, of all the code declares, generated values in state, and the set-aside sentence. null until every unit's state was read. */
export function stateCounts(run) {
  const units = (run && run.units) || [];
  const tables = units.map(addressTable);
  if (units.length && tables.every(Boolean)) {
    const n = (k) => tables.reduce((a, t) => a + t[k].length, 0);
    const asideOf = units.flatMap((u, i) => tables[i].aside.map((a) => (u.outside || []).find((o) => o.address === a && o.course === "set-aside") || { address: a }));
    return { res: n("inState"), all: n("inState") + n("left"), genIn: n("generatedInState"), aside: asideOf };
  }
  // A resource set aside on purpose counts in no total: it is named apart, with its file.
  const aside = units.flatMap((u) => (u.outside || []).filter((o) => o.course === "set-aside"));
  const declared = units.reduce((n, u) => n + (Number(u.declared) || 0), 0) - aside.filter((o) => units.some((u) => (u.left || []).some((l) => l.address === o.address))).length;
  const held = units.reduce((n, u) => n + (Number(u.state && u.state.resources) || 0), 0);
  if (!declared || !units.every((u) => u.state && typeof u.state.resources === "number")) return null;
  // Regenerated values count apart, as Open, Match and the report count them: those read back or made new are in the state.
  const gen = units.flatMap((u) => (u.generated || []).filter((g) => g && ["import", "new", "left-out", "out"].includes(g.course)));
  const genIn = gen.filter((g) => g.course === "import" || g.course === "new").length;
  return { res: Math.max(0, held - genIn), all: declared - gen.length, genIn, aside };
}

export function stateCountLine(run) {
  const c = stateCounts(run);
  if (!c) return "";
  const { res, all, genIn, aside } = c;
  const named = aside.length ? ` ${aside.length} set aside: ${aside.map((o) => `${o.address}${o.file ? ` (${o.file})` : ""}`).join(", ")}.` : "";
  return `${res} of ${all} resource${all === 1 ? "" : "s"} in state${genIn ? `, and ${genIn} generated value${genIn === 1 ? "" : "s"}` : ""}.${named}`;
}

/**
 * What the person's apply does, in one sentence, from the plan view's counts:
 * it writes the state, and in the account changes nothing, or the resources
 * named. The terminal prints it beside the apply line; the page shows the same.
 */
/**
 * The nouns sentences use for the estate's cloud, from its provider family
 * (data in src/cold-start-providers.ts): account and region for AWS,
 * subscription and location, project and location, cluster and namespace.
 */
let NOUNS = { scope: "account", place: "region", family: "aws" };
export function setNouns(n) {
  if (n && typeof n.scope === "string" && typeof n.place === "string") NOUNS = { scope: n.scope, place: n.place, family: String(n.family || "") };
}
export const nouns = () => NOUNS;

/**
 * Every resource an apply of this plan changes, each once: the in-place
 * updates, the secrets it overwrites, and the new values accepted. The one
 * list the terminal, the wizard and the panel name.
 */
export function applyNames(p) {
  // An update that changes no value (state-only, no value change, or one the provider plans every run) is said apart, not named as a change.
  // So is one that names no attribute with no classification of it: unnamedLine says it.
  const still = new Set([...((p && p.quiet) || []), ...((p && p.computed) || []), ...((p && p.real) || []).filter((x) => x.unnamed)].map((x) => x.address));
  return [...new Set([...((p && p.updates) || []).filter((u) => !still.has(u.address)), ...((p && p.overwrites) || [])].map((u) => u.address).concat(((p && p.generated) || []).filter((g) => g.choice === "accept").map((g) => g.address)).filter(Boolean))];
}

/** The updates of a plan that name no attribute and that no classification covers: said as that, never counted as a change to the account. */
export function unnamedUpdates(p) {
  return [...new Set(((p && p.real) || []).filter((x) => x && x.unnamed).map((x) => x.address))];
}

/** The sentence for those updates: what the plan shows of them, and no more. */
export function unnamedLine(names) {
  return names.length ? `terraform's plan updates ${names.join(", ")} and names no attribute of ${names.length === 1 ? "it" : "them"}; behold has no classification of ${names.length === 1 ? "that update" : "those updates"}.` : "";
}

export function applyEffect(p) {
  const c = (p && p.counts) || { add: 0, change: 0, destroy: 0 };
  const n = (c.add || 0) + (c.change || 0) + (c.destroy || 0);
  if (!n) return `This line writes the state. The plan changes nothing in your ${NOUNS.scope}.`;
  if (p && p.allQuiet && !c.add && !c.destroy) return `This line writes the state. ${p.quietLine}`;
  const unnamed = unnamedUpdates(p);
  if (p && p.classified) {
    // The engine classified this plan: what it writes, by attribute, then the updates that change no value.
    const quietAt = new Set([...(p.quiet || []), ...(p.computed || []), ...unnamed.map((address) => ({ address }))].map((x) => x.address));
    const writes = [...(p.updates || []).filter((x) => !quietAt.has(x.address)).map((x) => (x.attrs && x.attrs.length ? `${x.address} (${x.attrs.join(", ")})` : x.address)), ...(p.overwrites || []).map((x) => `${x.address} (${x.attrs.join(", ")})`), ...((p.generated || []).filter((g) => g.choice === "accept").map((g) => g.address))];
    const uniq = [...new Set(writes)];
    const rest = [unnamedLine(unnamed), p.quietLine, p.computedLine].filter(Boolean).join(" ");
    const head = uniq.length || c.add || c.destroy ? `It also writes to ${uniq.length + (c.add || 0) + (c.destroy || 0)} resource${uniq.length + (c.add || 0) + (c.destroy || 0) === 1 ? "" : "s"} in your ${NOUNS.scope}${uniq.length ? `: ${uniq.join(", ")}` : ""}.` : "";
    return ["This line writes the state.", head, rest].filter(Boolean).join(" ");
  }
  const names = applyNames(p);
  const m = names.length ? names.length + (c.add || 0) + (c.destroy || 0) : unnamed.length ? (c.add || 0) + (c.destroy || 0) : n;
  return [`This line writes the state.${m ? ` It also changes ${m} resource${m === 1 ? "" : "s"} in your ${NOUNS.scope}${names.length ? `: ${names.join(", ")}` : ""}.` : ""}`, unnamedLine(unnamed), (p && p.quietLine) || ""].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// Resources with no code: terraform's generator writes it. Offered for a
// folder whose state is back, and at Done.
// ---------------------------------------------------------------------------

/** The one line said where generated code is offered. */
export const GENERATED_SAY = "terraform wrote this code. Read it before you keep it.";

/** The list of live objects no code claims, read: its rows and its count line. */
export function unclaimedView(answer) {
  if (!answer || !Array.isArray(answer.shown)) return null;
  const q = String(answer.q || "");
  const rest = Math.max(0, (answer.total || 0) - (answer.related || 0));
  const count = q ? `${answer.found} match "${q}".${answer.found > answer.shown.length ? ` The first ${answer.shown.length} show.` : ""}` : `${answer.related} look like this folder's resources. ${rest} more have no code: search to see them.`;
  const basis = [answer.stem ? `names that start with ${answer.stem}` : "", ...(answer.tags || []).slice(0, 3).map((t) => `the tag ${t}`)].filter(Boolean);
  return { rows: answer.shown.map((o) => ({ ...o, text: `${o.type} ${o.name}${o.name !== o.id ? ` (${o.id})` : ""}` })), count, basis: basis.length ? `Like this folder's: ${basis.join(", ")}.` : "", several: !!answer.several };
}

/** Where a folder's generation stands, from its import blocks and its last generator run. */
/** Code terraform wrote and its own plan rejects. */
export const GENERATED_FIX = "terraform's own plan rejects this code. Keep it and fix the lines its errors name, or drop those resources.";

export function generationView(batch, record, code) {
  const open = Array.isArray(batch) ? batch : [];
  if (!open.length) return { status: "none", line: "", errors: [], drop: [] };
  const g = record && record.generation;
  if (record && record.state === "running") return { status: "running", line: "terraform's generator is running.", errors: [], drop: [] };
  const same = g && g.batch.length === open.length && open.every((b) => g.batch.some((x) => x.address === b.address && x.id === b.id));
  if (!g || !same) return { status: "run", line: `${open.length} import block${open.length === 1 ? "" : "s"} wait for code. Run the generator.`, errors: [], drop: [] };
  const drop = [...new Set([...g.failed, ...g.missing])];
  if (code && code.edit && code.failed) return { status: "fix", line: GENERATED_FIX, errors: g.errors, drop: open.filter((b) => drop.includes(b.address)) };
  if (drop.length || g.errors.length) return { status: "errors", line: `terraform stopped on ${drop.length ? drop.join(", ") : "an error"}. Drop ${drop.length === 1 ? "it" : drop.length ? "them" : "what it names"} and run the generator again.`, errors: g.errors, drop: open.filter((b) => drop.includes(b.address)) };
  if (code && code.edit) return { status: "ready", line: GENERATED_SAY, errors: [], drop: [] };
  return { status: "stale", line: (code && (code.none || code.error)) || "Run the generator again.", errors: [], drop: [] };
}

/** Whether every unit of a folder has its state back. */
function folderDone(rows, dir) {
  const mine = rows.filter((r) => r.dir === dir);
  return mine.length > 0 && mine.every((r) => r.done);
}

/** The state key a read should name once its upstream's state is back where the person chose. */
function expectedKey(inputs, upstream) {
  const prefix = String(inputs.statePrefix || "").replace(/^\/+|\/+$/g, "");
  return [prefix, upstream === "." ? "" : upstream, "terraform.tfstate"].filter(Boolean).join("/");
}

/** Once the state is back, the file at the target is that state: say where it is, and nothing to settle. */
export function doneTarget(t) {
  return t && t.where ? { status: "ok", refused: false, occupied: false, where: t.where, lockfile: t.lockfile, text: `The state is at ${t.where}.`, fix: "", checks: [] } : null;
}

/** Rows in the order their folders go (each after the folders it reads); deployments of one folder keep theirs. */
export function inOrder(rows, order) {
  const at = (dir) => {
    const i = (order || []).indexOf(dir);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return rows.map((r, i) => [r, i]).sort((a, b) => at(a[0].dir) - at(b[0].dir) || a[1] - b[1]).map(([r]) => r);
}

const joinAnd = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * The holds of a folder that reads another folder: a folder it reads is not
 * back yet ("upstream"), or is back and the read is still to point at it
 * ("repoint", and "outputs" moving to a new backend). Under any of them the
 * folder is not matched: a match then is of the old read.
 */
export const READER_HOLDS = ["upstream", "repoint", "outputs"];

/** The runs a hold stops, by kind: a read of a folder not back yet stops the plan; a deployment waiting on another of its folder stops everything after the match. */
const HOLD_RUNS = { upstream: ["tfplan"], repoint: ["tfplan"], sibling: ["imports", "pairimports", "tfinit", "tfplan"] };

/**
 * The order to work in, from step 3 on: folders that other folders read come
 * first. Per folder its number, the folders it comes after, and per unit its
 * state (done, ready, or waiting on the folders it reads) and its hold: the
 * runs held and the one line that says why and what to finish first.
 * A folder waits on another until that folder's plan after its apply says no
 * changes. Then its read is pointed at the new state and the hold lifts.
 * In the state ending a folder deployed more than once goes one deployment
 * at a time: the folder holds one imports file at a time.
 */
export function orderFacts(state, facts) {
  const reads = readsFacts(facts);
  const units = unitsOf(state, facts);
  const choice = state.choice || "";
  const sf = choice === "state" ? stateFacts(state, facts) : null;
  const rows = sf ? sf.rows : choice === "stateless" ? statelessFacts(state, facts).rows : [];
  const unitDone = (key) => rows.some((r) => r.key === key && r.done);
  const dirDone = (dir) => {
    const mine = units.filter((u) => u.dir === dir);
    return mine.length > 0 && mine.every((u) => unitDone(u.key));
  };
  // A read of a folder deployed more than once cannot be pointed at one state: its values come as variables, and nothing waits on it.
  const several = (dir) => units.some((u) => u.dir === dir && u.deployment);
  const holds = {};
  const folders = reads.order
    .filter((dir) => units.some((u) => u.dir === dir))
    .map((dir, i) => {
      const after = (reads.waits[dir] || []).filter((x) => x !== dir && units.some((u) => u.dir === x));
      const waitingOn = choice === "stateless" ? [] : after.filter((x) => !several(x) && !dirDone(x));
      const mine = units.filter((u) => u.dir === dir);
      const list = mine.map((u, j) => {
        const done = unitDone(u.key);
        const prev = choice === "state" && j > 0 ? mine[j - 1] : null;
        const sibling = prev && !unitDone(prev.key) ? prev : null;
        const row = sf ? sf.rows.find((r) => r.key === u.key) : null;
        const repoint = row ? (row.reads || []).filter((x) => x.status === "repoint") : [];
        let hold = null;
        const outRow = choice === "stateless" ? rows.find((r) => r.key === u.key) : null;
        if (!done && outRow) {
          hold = outputsHold(u.label, outRow.outputReads);
        } else if (!done && waitingOn.length) {
          hold = { kind: "upstream", on: waitingOn, line: `${u.label} reads the state of ${joinAnd(waitingOn)}. Get ${waitingOn.length === 1 ? "that state" : "those states"} back first.` };
        } else if (!done && sibling) {
          hold = { kind: "sibling", on: [sibling.label], line: `${dir} holds one imports file at a time. Get ${sibling.deployment}'s state back first.` };
        } else if (!done && repoint.length) {
          const ups = [...new Set(repoint.map((x) => x.upstream))];
          hold = { kind: "repoint", on: [], reads: repoint.map((x) => x.address), line: `The state of ${joinAnd(ups)} is back. Point ${repoint.length === 1 ? "the read" : "each read"} at it. behold shows the edit when it reaches ${u.label}.` };
        }
        if (hold) {
          hold.runs = hold.runs || HOLD_RUNS[hold.kind];
          holds[u.key] = hold;
        }
        const status = done ? "done" : hold && hold.on.length ? `waiting on ${joinAnd(hold.on)}` : "ready";
        return { key: u.key, label: u.label, deployment: u.deployment, done, status, hold };
      });
      const status = list.length === 1 ? list[0].status : list.every((x) => x.done) ? "done" : list.map((x) => `${x.deployment} ${x.status}`).join(", ");
      return { n: i + 1, dir, after, status, units: list, text: `${dir}${after.length ? ` (after ${joinAnd(after)})` : ""}: ${status}` };
    });
  return { folders, holds, waits: folders.some((f) => f.after.length) };
}

/** The line that holds `run` for a unit, or "". */
export function holdFor(run, state, facts, unit) {
  if (!unit) return "";
  // A generated secret found in a matched resource waits for the person's course before any plan.
  if (run === "tfplan") {
    const open = recoveredView(recoveredValues(unit.data && unit.data.importsRun), {}, (state.generated && state.generated[unit.key]) || {}).toChoose;
    if (open.length) return `Choose for ${open.map((r) => r.address).join(", ")} first: import its value, or leave it out of state.`;
  }
  const h = orderFacts(state, facts).holds[unit.key];
  return h && h.runs.includes(run) ? h.line : "";
}

/** Get the state back: per unit, the import blocks, the edits, terraform's plan read, and the apply the person runs. */
export function stateFacts(state, facts) {
  const inputs = runInputs(state, facts.files, facts.graph);
  const reads = readsFacts(facts);
  const units = unitsOf(state, facts);
  const layout = inputs.stateLayout;
  const rows = units.map((u) => {
    const d = u.data;
    const plan = planView(d.plan, { read: d.planRead, updates: d.planUpdates, readChanges: !!(d.planAt && state.readChanges && state.readChanges[u.key] === d.planAt), ticked: new Set(d.planAt && state.ticks && state.ticks[u.key] && state.ticks[u.key].at === d.planAt ? state.ticks[u.key].keys : []), choices: (state.generated && state.generated[u.key]) || {}, engine: engineGenerated(d.importsRun), quiet: planQuiet({ ...d, planClass: classOf(state, u) }), applied: appliedClass({ ...d, planClass: classOf(state, u) }), notRun: notRunOf(appliedClass({ ...d, planClass: classOf(state, u) })), overwrite: overwritesChosen(state, u.key, d.planAt), readBack: readBackOf(d.importsRun, (state.generated && state.generated[u.key]) || {}) });
    const edit = (facts.edits || {})[u.dir] || null;
    // A folder with no plan of its present files is done when its state is back: a file Done wrote after the last plan changes nothing recovered.
    const done = plan ? !!plan.applied : !!d.recovered;
    return {
      key: u.key,
      dir: u.dir,
      deployment: u.deployment,
      label: u.label,
      unit: { ...u, layout },
      imports: d.imports,
      importsFile: !!d.importsFile,
      cloudBlock: (u.root && u.root.cloudBlock) || null,
      hostedJson: (u.root && u.root.hostedJson) || null,
      backendBlock: (u.root && u.root.backendBlock) || null,
      edit,
      target: done ? doneTarget(targetView((facts.targets || {})[u.key])) : targetView((facts.targets || {})[u.key]),
      plan,
      planAt: d.planAt || null,
      ready: !!(plan && (plan.status === "ready" || plan.status === "accepted")),
      done,
      blocked: blockedReads(d.importsRun).map((b) => blockedText(b, (reads.per[u.dir] || { reads: [] }).reads)),
      applyLine: applyLine(u.dir, { ...u, layout }, d.planFile || ""),
      cleanup: cleanupLine(u.dir, u.deployment ? [d.importsFile && d.imports, d.pairsFile && d.pairs, d.pairsFile && `${d.pairs}.report.json`].filter(Boolean) : ((u.root && u.root.written) || []).filter((f) => f === "imports.tf" || f === "pairs.jsonl" || f === "pairs.jsonl.report.json")),
    };
  });
  // Each read, once its upstream's state is back: the edit that points it there, or why not yet.
  for (const r of rows) {
    r.reads = ((reads.per[r.dir] || { reads: [] }).reads || []).map((x) => {
      const upDone = !!x.upstream && folderDone(rows, x.upstream);
      const upSeveral = !!x.upstream && rows.some((o) => o.dir === x.upstream && o.deployment);
      const pointed = !!x.upstream && ((inputs.stateWhere === "s3" && x.backend === "s3" && x.key === expectedKey(inputs, x.upstream)) || (inputs.stateWhere === "local" && x.backend === "local"));
      const edit = (facts.remoteEdits || {})[`${r.dir}|${x.address}`] || null;
      let status;
      let text;
      if (x.kind !== "terraform_remote_state" || !x.upstream) {
        status = "variables";
        text = x.text;
      } else if (pointed) {
        status = "pointed";
        text = `${x.address} now reads ${x.upstream}'s new state${inputs.stateWhere === "s3" ? ` at s3://${inputs.stateBucket}/${x.key}` : ""}. The rest of the block is as it was.`;
      } else if (upSeveral) {
        status = "variables";
        text = `${x.upstream} has several deployments. ${readVariables(x)}`;
      } else if (upDone) {
        status = "repoint";
        text = `${x.upstream}'s state is back. Point ${x.address} at it with the edit below.`;
      } else {
        status = "wait";
        text = `Finish ${x.upstream} first. Then point this read at its new state here.`;
      }
      return { ...x, status, text, edit, alternative: x.upstream && status !== "pointed" ? readVariables(x) : "" };
    });
  }
  return { rows, doneRoots: rows.filter((r) => r.done).length, order: reads.order, orderLine: reads.line, layout, several: rows.some((r) => r.deployment) };
}

/** A dry run's document, read: ready when its bar holds and its plan has no create, destroy or replace. A plan waiting on another folder's state is a wait, not a failure. */
export function dryRunView(doc, reads = [], stateless = true, choices = {}) {
  if (!doc || typeof doc !== "object") return null;
  const plan = doc.plan || {};
  // A generated value the person chose to take anew is an add they accepted: the tagged folder's plan makes it, shown as a write.
  const accepted = new Set(Object.entries(choices || {}).filter(([, c]) => c === "accept").map(([a]) => a));
  const creates = (plan.creates || []).filter((a) => !accepted.has(a));
  const deletes = plan.deletes || [];
  const replaces = plan.replaces || [];
  const blocked = blockedReads(doc);
  const ready = doc.bar_holds === true && !creates.length && !deletes.length && !replaces.length && !plan.error && !blocked.length;
  const todo = [];
  for (const e of doc.entries || []) {
    if (e.status === "MISSING") todo.push(`${e.address}: the id ${e.id} matches no live resource. Find the right one and match it again.`);
    else if (e.status === "REFUSED") todo.push(`${e.address}: refused.${e.reason ? `\n  ${engineQuote(e.reason)}` : ""}`);
    else if (e.status === "UNADMITTED_TYPE") todo.push(`${e.address}: the tool cannot mark its type.${e.reason ? `\n  ${engineQuote(e.reason)}` : ""}`);
  }
  // A resource of a type the tool's markers do not reach: the engine's reason, kept for the folder's own stop.
  const unadmitted = (doc.entries || []).filter((e) => e && e.status === "UNADMITTED_TYPE" && typeof e.address === "string").map((e) => ({ address: e.address, reason: String(e.reason || "") }));
  // A generated value's add is said once, as the lost value below.
  const lostAddr = new Set(engineGenerated(doc).map((g) => g.address));
  for (const a of creates) if (!lostAddr.has(a)) todo.push(`${a}: the plan would create it.`);
  for (const a of replaces) todo.push(`${a}: the plan would replace it.`);
  for (const a of deletes) todo.push(`${a}: the plan would destroy it. Find out why before going on.`);
  const waits = blocked.map((b) => blockedText(b, reads, stateless));
  if (plan.error && !blocked.length) todo.push(`The folder could not be planned: ${plan.error}`);
  // A lost value the person matched by hand carries its old value: approving records it.
  const matched = new Set((doc.entries || []).map((e) => e.address));
  const lost = engineGenerated(doc).filter((g) => !matched.has(g.address) && !accepted.has(g.address)).map((g) => generatedView(g, "", true));
  for (const g of lost) todo.push(`${g.text} ${g.keptText}`);
  const would = (doc.counts && doc.counts.would_write) || 0;
  const carriers = carriersOf(doc);
  // Where the engine read a generated value back from the resource that holds it: offered for that value's match.
  const recovered = recoveredValues(doc).filter((v) => v.foundIn && !v.error && (v.importId || v.variable));
  return { creates, ready: ready && !lost.length && !unadmitted.length, unadmitted, recovered, waiting: blocked.length > 0, reason: doc.bar_reason || "", wouldWrite: would, carriers, counts: dryRunCounts(doc), todo, waits, generated: lost, line: ready && !lost.length ? `ready with 0 to add and 0 to destroy: ${dryRunCounts(doc)}` : blocked.length ? "waiting for another folder" : "not ready yet" };
}

/** What a dry run's approve would write: the tags plus the records, by the engine's counts, else by its carriers. */
export function dryWrites(doc) {
  const c = doc && doc.counts;
  if (c) return (Number(c.would_write) || 0) + (Number(c.would_record) || 0);
  const k = carriersOf(doc);
  return k.tags + k.records;
}

/** What carries each resource's ownership in a dry run, in the engine's carriers: tags, the configuration, or a record. */
export function carriersOf(doc) {
  const out = { tags: 0, configuration: 0, records: 0 };
  for (const e of (doc && doc.entries) || []) {
    if (e.status === "MISSING" || e.status === "REFUSED") continue;
    if (e.carrier === "tags") out.tags++;
    else if (e.carrier === "configuration") out.configuration++;
    else if (e.carrier === "record") out.records++;
  }
  return out;
}

/** A dry run's counts as the engine words them in its own summary: "7 to tag, 6 found by configuration". */
export function dryRunCounts(doc) {
  const c = doc && doc.counts;
  if (!c) {
    const k = carriersOf(doc);
    return [`${k.tags} to tag`, ...(k.configuration ? [`${k.configuration} found by configuration`] : []), ...(k.records ? [`${k.records} record-carried`] : [])].join(", ");
  }
  const parts = [`${c.would_write || 0} to tag`];
  if (c.found_by_configuration) parts.push(`${c.found_by_configuration} found by configuration`);
  if (c.record_carried) parts.push(`${c.record_carried} record-carried (${c.would_record || 0} with a record to write)`);
  if (c.not_written) parts.push(`${c.not_written} not written`);
  return parts.join(", ");
}

/**
 * The resources and records that carry a unit's markers now, from the
 * engine's release dry run (read-only): null when it has not run since the
 * unit's dry run, so it cannot have seen a write made after it.
 */
export function markersFound(runs, unit, doc) {
  const r = rec(runs, "releasedry", unit.key);
  const dry = rec(runs, "dryrun", unit.key);
  if (!doc || !r || r.state !== "succeeded" || !dry || Date.parse(r.startedAt) < Date.parse(dry.endedAt || dry.startedAt)) return null;
  const v = releaseView(doc);
  return v ? { resources: v.resources, records: v.records, outputs: v.outputs, objects: v.objects } : null;
}

/**
 * The records bucket's objects a release dry run lists, by what each one is:
 * the published outputs (under tofu-outputs/), the engine's own hints (under
 * tofu-hints/, counted nowhere), and the records it wrote for the estate
 * (every other object). One count for Done, --status and the report.
 */
export function bucketObjects(doc) {
  const objects = (doc && doc.records && Array.isArray(doc.records.objects) && doc.records.objects) || [];
  const keyOf = (o) => String(typeof o === "string" ? o : (o && o.key) || "");
  let records = 0;
  let outputs = 0;
  for (const o of objects) {
    const k = keyOf(o);
    if (/(^|\/)tofu-outputs\//.test(k)) outputs++;
    else if (!/(^|\/)tofu-hints\//.test(k)) records++;
  }
  return { records, outputs, objects: objects.length };
}

/** The records bucket's count in words, the same everywhere: "27 records", or "27 records and 15 published outputs". */
export function bucketWords(records, outputs = 0) {
  const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
  return `${n(records, "record")}${outputs ? ` and ${n(outputs, "published output")}` : ""}`;
}

/** Said before the approve line: a run that does not know the tags takes them off. */
export const STOCK_TERRAFORM_WARNING = "A run of stock terraform or of the old service in these folders takes these tags off. Run plans and applies with the tool from now on.";

/** The records bucket gets the same care as a state bucket. */
export const RECORDS_BUCKET_SAFETY = "The records bucket holds what the tags cannot. Give it the care of a state bucket: versioning on, encryption on, and write access for the people who apply only.";

/**
 * The old backend after the recovery. No checklist is asked: the person lost
 * access to that platform, so cannot attest to it; an import-only apply
 * changes nothing in the account; the risk (two states managing the same
 * resources) begins only when someone applies changes from both. So the
 * first apply says it in one line, the steps wait behind it, and the report
 * lists them as follow-ups. `host` is what the code's backend block names.
 */
export function oldBackendLine(host) {
  return `${host || "The old backend"} may still hold a state for these folders. Switch it off there before you change anything with this state.`;
}

/** The four follow-ups that switch the old backend off, each naming what to do. `families`: the estate's provider families; a cluster's own words when every one is kubernetes. */
export function oldBackendSteps(host, families = [NOUNS.family]) {
  const h = host || "the old backend";
  const cluster = families.length > 0 && families.every((f) => f === "kubernetes");
  return [`Lock or delete these folders' workspaces on ${h}.`, "Remove its webhook from this repository.", cluster ? "Remove the cluster credentials it used." : "Remove the cloud role or keys it used.", "Stop CI from planning or applying through it."];
}

/** The old service's cut-off, ticked before the first apply (kept: an older guide record holds these). */
export const OLD_SERVICE_CHECKS = [
  "The old service can no longer plan or apply these folders: its workspaces are locked or removed.",
  "Its webhook into this repository is removed.",
  "Its cloud role or credentials are removed.",
  "CI no longer runs plans or applies through it.",
];

/** The old service's checklist as kept, in the order above, and whether it is all ticked. */
export function oldServiceView(kept, hits = null) {
  const checks = OLD_SERVICE_CHECKS.map((text) => ({ text, done: !!(kept && Array.isArray(kept.checks) && kept.checks.some((c) => c.text === text && c.done)) }));
  const cutOff = checks.every((c) => c.done);
  const found = (hits && hits.hits) || [];
  return {
    checks,
    cutOff,
    at: cutOff && kept && kept.at ? kept.at : "",
    line: cutOff ? `Cut off${kept && kept.at ? ` on ${kept.at.slice(0, 10)}` : ""}.` : "Tick each one before the first apply. While the old service runs, two states claim the same resources.",
    hits: found.map((h) => `${h.file}:${h.line}: ${h.text}`),
    readers: ((hits && hits.folders) || []).filter((f) => f.workspace || f.outputs.length).map((f) => `${f.dir}: ${[f.workspace ? `workspace ${f.workspace}` : "", f.outputs.length ? `outputs ${f.outputs.join(", ")}` : ""].filter(Boolean).join("; ")}`),
  };
}

/** Where the guide shows its own advice (the same map as ADVICE_STEP in src/cold-start-run.ts). Any other code is an audit rule id: those show at Check. */
export const ADVICE_STEP = {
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

/** The advice the run facts hold for one place in the guide: check, apply (before the first apply) or done. */
export function adviceFor(run, where) {
  return ((run && run.advice) || []).filter((a) => a && a.found && a.do && (ADVICE_STEP[a.code] || "check") === where);
}

/** The audit's counts in one line, and how many more its report has. */
export function auditLine(audit) {
  if (!audit) return "";
  const sev = Object.entries(audit.bySeverity || {}).map(([k, n]) => `${n} ${k}${n === 1 ? "" : k === "info" ? "" : "s"}`).join(", ");
  const head = audit.mergeWorthy ? `The audit found ${audit.mergeWorthy} finding${audit.mergeWorthy === 1 ? "" : "s"} worth fixing: ${sev}.` : "The audit found nothing worth fixing.";
  const more = audit.findings - audit.shown;
  return `${head}${audit.mergeWorthy ? ` Here are the first ${audit.shown}.` : ""}${more > 0 ? ` The full report has ${more} more.` : ""}`;
}

/** What terraform stops doing once an argument is ignored: said beside every button that writes an ignore. */
export const IGNORE_COST = "terraform stops updating these from your code until the ignore comes out.";

/** The ignores the guide wrote that are still in place, from the run facts' code edits: each with its folder. */
export function ignoresLeft(codeEdits, roots = [], generated = []) {
  const left = new Map();
  for (const e of codeEdits || []) {
    if (e.kind !== "ignore_changes" || !e.address) continue;
    const k = `${e.file}|${e.address}`;
    const have = new Set(left.has(k) ? left.get(k).attributes : []);
    for (const a of e.attributes || []) e.removed ? have.delete(a) : have.add(a);
    left.set(k, { file: e.file, address: e.address, attributes: [...have] });
  }
  const rootOfFile = (file) => [...roots].sort((a, b) => b.length - a.length).find((r) => r !== "." && file.startsWith(`${r}/`)) || ".";
  const gen = new Set(generated);
  return [...left.values()].filter((x) => x.attributes.length).map((x) => ({ ...x, root: rootOfFile(x.file), text: `${x.address} (${x.file}) ignores ${x.attributes.join(", ")}.${gen.has(x.address) ? " Removing it makes terraform replace the value." : ""}` }));
}

/** When to take an ignore out, said once beside the list. */
export const IGNORE_WHEN = "Take each one out when you are ready to send the code's value. The next plan then shows that change for review.";

/** The record the guide keeps, and the line that commits it with the lock files git does not hold yet. */
export function recordFacts(run) {
  const units = (run && run.units) || [];
  const locks = [...new Set(units.filter((u) => u.versions && u.versions.lockFileCommitted === false).map((u) => `${u.root === "." ? "" : `${u.root}/`}.terraform.lock.hcl`))];
  return {
    line: "A copy of each imports file is kept in cold-start-record/ once its plan says no changes.",
    commit: `git add cold-start-record${locks.length ? ` ${locks.join(" ")}` : ""} && git commit -m "Cold start: the import blocks${locks.length ? " and provider lock files" : ""}"`,
    locks,
  };
}

/** The release dry run's document (live_release v1), read. */
export function releaseView(doc) {
  if (!doc || typeof doc !== "object") return null;
  const resources = Array.isArray(doc.resources) ? doc.resources : [];
  const b = bucketObjects(doc);
  const unread = Array.isArray(doc.unread) ? doc.unread : [];
  return {
    resources: resources.length,
    records: b.records,
    outputs: b.outputs,
    objects: b.objects,
    unread: unread.map((x) => `${x.address}: ${x.reason || "not read"}`),
    line: `It would remove the tags from ${resources.length} resource${resources.length === 1 ? "" : "s"} and ${b.objects} record${b.objects === 1 ? "" : "s"}. Every other tag stays.`,
  };
}

/** What a person must know before choosing to move to a new backend. */
export const STATELESS_TERMS = [
  "It needs permission to tag every kind of resource in each folder.",
  "It writes resource by resource. A denied resource is reported and the rest carry on. The line then exits with status 2. Running it again is safe: it writes only what is missing.",
  "The way back is the release line shown with each folder. Its dry run lists every tag and record it would remove. With -approve it removes them. A plan after the release shows creates for everything. Do not apply it.",
];

/** The marker tags: `tofu-estate`, `tofu-address`, `-2` to `-4`, and `tofu-slot`. */
export const MARKER_TAGS = /^(tofu-estate|tofu-address(-[234])?|tofu-slot)$/;

/** Per name, the resources that gained a `tofu-estate` tag naming it, in the diff between the two listings. */
export function approvedRoots(facts) {
  const out = {};
  for (const c of (facts.diff && facts.diff.tagChanges) || []) {
    for (const t of [...(c.added || []), ...(c.changed || [])]) if (t.tag === "tofu-estate" && t.after) (out[t.after] = out[t.after] || []).push(c.key);
  }
  return out;
}

/** Where the tool that marks resources is, in one plain sentence; "" when it is not in place. */
export function engineSentence(runs) {
  const e = runs && runs.engine;
  if (!e) return "";
  if (e.from === "installed") return `behold put the tool that marks your resources at ${e.path}.`;
  if (e.from === "CHOUDOUFU_BIN") return `The tool that marks your resources is the one CHOUDOUFU_BIN names: ${e.path}.`;
  return `The tool that marks your resources is at ${e.path}.`;
}

/** The estate file behold would write, shown before it does. */
export function estatePreview(name, bucket, region) {
  return [...(name === "" ? ["# deployed more than once: each deployment's line names its own"] : [`estate = "${name || "<name>"}"`]), "", 'record_store "s3" {', `  bucket = "${bucket || "<bucket>"}"`, `  region = "${region || "<region>"}"`, "}"].join("\n");
}

/** Move to a new backend: the tool, the bucket, and per unit its file, preparation, dry run, the line that writes tags and the way back. */
export function statelessFacts(state, facts) {
  const runs = facts.runs;
  const inputs = runInputs(state, facts.files, facts.graph);
  const units = unitsOf(state, facts);
  const reads = readsFacts(facts);
  const marked = approvedRoots(facts);
  const names = new Map();
  for (const u of units) {
    const n = estateForUnit(state, u);
    if (n) names.set(n, [...(names.get(n) || []), u.label]);
  }
  const firstOfFolder = new Set();
  const rows = units.map((u) => {
    const r = u.root;
    const d = u.data;
    const name = estateForUnit(state, u);
    const shared = name && (names.get(name) || []).length > 1;
    const myReads = (reads.per[u.dir] || { reads: [] }).reads;
    const dry = dryRunView(d.dryRun, myReads, true, (state.generated && state.generated[u.key]) || {});
    // Tagged: the second listing shows its tofu-estate tag, or the engine's release dry run finds its markers (a listing does not read every type's tags).
    const found = markersFound(runs, u, d.release);
    const listed = name && marked[name] ? marked[name].length : 0;
    // The engine's last tagging write: tagged only when nothing failed and nothing was left unstamped.
    const last = facts.approved && facts.approved[u.key];
    const taggedNow = last ? last.stamped + last.already : 0;
    // The release dry run finding every object marked since (the person ran the write again themselves) settles it.
    const partial = last && (last.failed > 0 || taggedNow < last.total) && !(found && found.resources >= last.total) ? { tagged: taggedNow, total: last.total, failed: last.failed, failedAddresses: last.failedAddresses || [], line: `${taggedNow} of ${last.total} tagged${last.failed ? `, ${last.failed} failed` : ""}` } : null;
    // A ready dry run with nothing to tag and no record to write: the folder has no tag write, and goes on to its outputs and its plan.
    const empty = !!(dry && dry.ready && !last && dryWrites(d.dryRun) === 0);
    const done = !partial && !!(listed || (found && found.resources + found.objects > 0) || empty);
    const ownsFile = !firstOfFolder.has(u.dir);
    firstOfFolder.add(u.dir);
    return {
      key: u.key,
      dir: u.dir,
      deployment: u.deployment,
      label: u.label,
      unit: u,
      name,
      // The folder's estate file is written once; with deployments it names no estate, and each deployment's lines give theirs.
      ownsFile,
      written: !!r.estateFile,
      fileText: r.estateFile ? r.estateFile.text : u.deployment ? estatePreview("", inputs.bucket, inputs.bucketRegion) : estatePreview(name, inputs.bucket, inputs.bucketRegion),
      nameProblem: shared ? `${(names.get(name) || []).filter((x) => x !== u.label).join(", ")} has the same name. Give each its own name: a shared name lets one plan destroy the other's resources.` : name && !ESTATE.test(name) ? "A name starts with a lowercase letter. It holds lowercase letters with digits and hyphens." : "",
      initialized: u.deployment ? !!d.prepared : !!r.initialized,
      reads: myReads,
      readsLine: myReads.length ? `This folder reads values from another folder's state. Pass those values as variables: ${myReads.flatMap((x) => x.values).join(", ") || "each value it reads"}.` : "",
      dry,
      ready: !!(dry && dry.ready),
      done,
      partial,
      // The engine's last tagging write in its own counts: what it stamped (now or before), and the addresses it named so.
      tagWrite: last ? { tagged: taggedNow, addresses: last.stampedAddresses || [] } : null,
      empty,
      // What the person left out of this folder: the matches taken out, and every block a leave-out set aside in its code, readers included.
      leftOut: [...new Set([...((facts.matchOut && Array.isArray(facts.matchOut[u.key]) && facts.matchOut[u.key]) || []), ...asideBlocksIn(facts, u.dir)])],
      marked: done ? Math.max(listed, found ? found.resources : 0) : 0,
      found,
      approveLine: approveLine(u.dir, runs, u, name),
      release: releaseView(d.release),
      releaseLines: releaseLines(u.dir, runs, u, name),
    };
  });
  for (const r of rows) {
    r.outputReads = outputReads(r, rows, runs, facts.outputsEdits || {}, state);
    r.afterTag = r.done ? afterTag(r, rows, state, runs) : null;
    if (r.reads.length && r.outputReads.every((x) => x.kind === "terraform_estate_outputs" && x.status !== "variables")) r.readsLine = "This folder reads the outputs another folder publishes. That folder goes first.";
    else if (r.reads.length && r.outputReads.every((x) => x.status !== "variables")) r.readsLine = "This folder reads values from another folder's state. Once that folder is tagged, behold moves each read onto the outputs it publishes.";
  }
  return {
    engine: engineSentence(runs),
    engineFound: !!(runs && runs.engine),
    bucket: inputs.bucket,
    bucketRegion: inputs.bucketRegion,
    createBucket: createBucketLine(inputs.bucket, inputs.bucketRegion),
    bucketLines: recordsBucketLines(inputs.bucket, inputs.bucketRegion),
    bucketWindow: RECORDS_RECOVERY_LINE,
    bucketProblems: bucketProblems(rec(runs, "bucket")),
    bucketDone: !!(rec(runs, "bucket") && rec(runs, "bucket").state === "succeeded" && !bucketProblems(rec(runs, "bucket")).length),
    cutOff: oldServiceView(facts.guide && facts.guide.oldService).cutOff,
    rows,
    doneRoots: rows.filter((r) => r.done).length,
    order: reads.order,
    orderLine: reads.line,
    terms: STATELESS_TERMS,
    statement: `The line below is the one write to your ${NOUNS.scope}. You run it yourself. It checks the matches again and writes the tags at 0 to add and 0 to destroy.`,
  };
}

/** The blocks set aside in a folder's own files and not put back, by address, as the guide's code edits keep them. */
export function asideBlocksIn(facts, dir) {
  const edits = (facts && facts.guide && Array.isArray(facts.guide.codeEdits) && facts.guide.codeEdits) || [];
  const folderOf = (f) => (String(f).includes("/") ? String(f).slice(0, String(f).lastIndexOf("/")) : ".");
  const out = [];
  for (const c of edits) if (c && c.kind === "set_aside" && c.address && !c.removed && folderOf(c.file) === (dir || ".") && !out.includes(String(c.address))) out.push(String(c.address));
  return out;
}

/**
 * The closing count, owned of declared. An instance is owned when the engine
 * says it is bound, or the pairing's report lists it as owned. Each one left
 * out is named with the pairing's reason, else the engine's verdict.
 */
export function closingCount(nodes, pairing) {
  const reasonOf = new Map();
  const ownedAlready = new Set();
  for (const s of pairing || []) {
    const r = s.report;
    if (!r) continue;
    for (const o of r.owned || []) ownedAlready.add(o.address);
    for (const u of r.undetermined || []) reasonOf.set(u.address, `its count or for_each is not known from the configuration${u.reason ? `: ${u.reason}` : ""}`);
    for (const o of [...(r.ambiguous || []), ...(r.unmatched || [])]) reasonOf.set(o.address, `${o.reason || "no counterpart in the listing"}${o.candidates && o.candidates.length ? ` (${o.candidates.length} candidate${o.candidates.length === 1 ? "" : "s"})` : ""}`);
    for (const n of r.notListed || []) for (const a of n.addresses || []) reasonOf.set(a, `${n.type} was not listed${n.reason ? `: ${n.reason}` : ""}`);
  }
  const VERDICT = {
    unowned: "no tag carries its address yet",
    pending: "its tag is not written yet",
    foreign: "its tags name another folder or repository",
  };
  const leftOut = [];
  let owned = 0;
  for (const n of nodes || []) {
    if (n.ownership === "bound" || ownedAlready.has(n.address)) owned++;
    else leftOut.push({ address: n.address, root: n.root || ".", reason: reasonOf.get(n.address) || VERDICT[n.ownership] || "its folder has not been read with its tags yet" });
  }
  const declared = (nodes || []).length;
  return { declared, owned, leftOut, line: `${owned} of ${declared} declared resource${declared === 1 ? "" : "s"} tagged${leftOut.length ? `, ${leftOut.length} left out` : ""}` };
}

/**
 * A changed path that is one of the engine's markers: a tag or label named
 * like MARKER_TAGS, or an annotation whose key ends in one (a cluster object
 * carries its address as `choudoufu.intentius.io/tofu-address`).
 */
export function markerPath(path) {
  const p = String(path || "").replace(/^attrs\./, "");
  const m = TAG_PATH.exec(p);
  return !!m && !!m[1] && MARKER_TAGS.test(String(m[1]).split("/").pop() || "");
}

/**
 * Where each family keeps its tags, the same paths the tag write stamps: an
 * account's or subscription's tags (with the provider's merged tags_all), a
 * project's labels, a cluster object's metadata labels and annotations.
 */
export const TAG_ATTRIBUTES = Object.freeze(["tags", "Tags", "tags_all", "labels", "annotations", "metadata.labels", "metadata.annotations"]);
/** A path under one of TAG_ATTRIBUTES; its first group is the key below it. */
const TAG_PATH = new RegExp(`^(?:${TAG_ATTRIBUTES.map((a) => a.replace(/\./g, "\\.")).join("|")})(?:\\.(.+))?$`);

/** Whether a writing update names only tags, labels or annotations: an apply of it changes metadata, never what the resource runs. */
export function tagOnlyUpdate(attributes) {
  const a = (attributes || []).map(String);
  return a.length > 0 && a.every((x) => TAG_PATH.test(x.replace(/^attrs\./, "")));
}

/** A path the server keeps on every object and moves when any controller writes it: never a change someone made. */
const SERVER_KEYS = /(^|\.)(resourceVersion|generation|managedFields|uid)(\.|\[|$)|last-change-trigger-time$/;

/** The address markers a changed node gained as annotations, as `tofu-address=<value>` (a label cannot hold an address). */
function annotationMarkers(node) {
  const out = [];
  for (const p of (node && Array.isArray(node.properties) && node.properties) || []) {
    const m = /^(?:attrs\.)?(?:metadata\.)?annotations\.(.+)$/.exec(String((p && p.path) || ""));
    const tag = m ? String(m[1]).split("/").pop() || "" : "";
    if (m && MARKER_TAGS.test(tag) && typeof p.after === "string" && p.after !== p.before) out.push(`${tag}=${p.after}`);
  }
  return out;
}

/**
 * The kinds whose block patches an object something else made (a ConfigMap's
 * keys, a label, an annotation, an environment variable): they take no
 * import, and an apply of one writes the code's values onto the object that
 * is there.
 */
export const PATCH_TYPES = /^kubernetes_(config_map_v1_data|labels|annotations|env|node_taint)$/;

/** What applying a block of a kind that takes no import does, when behold knows it; "" otherwise. */
export function noImportWords(address) {
  const type = String(address || "").replace(/^(module\.[^.]+\.)*/, "").split(".")[0] || "";
  return PATCH_TYPES.test(type) ? "Its block has no import: an apply of it writes the values in the code onto the existing object." : "";
}

/** What the diff between the two listings shows of the marker tags, and whether anything changed at all. */
export function markerChanges(diff) {
  const changes = (diff && diff.tagChanges) || [];
  const changedNodes = new Map((((diff && diff.diff && diff.diff.nodes) || {}).changed || []).map((n) => [n && n.key, n]));
  const marked = changes.filter((c) => (c.added || []).some((t) => MARKER_TAGS.test(t.tag)) || (c.changed || []).some((t) => MARKER_TAGS.test(t.tag)));
  const removed = changes.filter((c) => (c.removed || []).some((t) => MARKER_TAGS.test(t.tag)));
  const nodes = (diff && diff.diff && diff.diff.nodes) || {};
  const n = (k) => (Array.isArray(nodes[k]) ? nodes[k].length : 0);
  const unchanged = !!(diff && diff.diff && (diff.diff.unchanged || (n("added") + n("removed") + n("changed") === 0 && changes.length === 0)));
  return {
    gained: marked.length,
    // On a cluster the address rides in an annotation the tag reading leaves out: it is read from the node's changed paths.
    gainedKeys: marked.map((c) => {
      const tags = [...(c.added || []), ...(c.changed || [])].filter((t) => MARKER_TAGS.test(t.tag)).map((t) => `${t.tag}=${t.after}`);
      const more = annotationMarkers(changedNodes.get(c.key)).filter((t) => !tags.some((x) => x.split("=")[0] === t.split("=")[0]));
      return { key: c.key, tags: [...tags, ...more] };
    }),
    lost: removed.length,
    added: n("added"),
    removed: n("removed"),
    changed: n("changed"),
    unchanged,
    line: diff && diff.diff ? `${marked.length} resource${marked.length === 1 ? "" : "s"} gained tags between the first listing and the last` : `needs two listings of the same ${NOUNS.scope}`,
  };
}

/** The two listings step 6 compares: the one step 2 wrote and the newest, as GET /api/graphdb/index-diff takes them. */
export function diffRequest(runs, graph) {
  const first = listingRec(runs, "list");
  const again = listingRec(runs, "relist");
  const scope = (first && first.result && first.result.scopeKey) || (indexSources(graph)[0] && indexSources(graph)[0].scopeKey) || "";
  if (!scope) return null;
  return { scope, from: (first && first.result && first.result.version) || "", to: (again && again.result && again.result.version) || "" };
}

/**
 * Every listing's pair of versions: AWS's (list, relist) and each other
 * family's (list:<family>, relist:<family>), each with its own scope. The
 * report and Done compare each family's listings, not only the first.
 */
export function diffRequests(runs, graph) {
  const all = (runs && runs.runs) || {};
  const out = [];
  const one = rec(runs, "list");
  if (one && one.result && one.result.scopeKey) out.push({ scope: one.result.scopeKey, from: one.result.version || "", to: (rec(runs, "relist") && rec(runs, "relist").result && rec(runs, "relist").result.version) || "" });
  for (const [k, first] of Object.entries(all)) {
    const fam = /^list:([a-z]+)$/.exec(k);
    if (!fam || !first) continue;
    const again = all[`relist:${fam[1]}`];
    const scope = (first.result && first.result.scopeKey) || (indexSources(graph).find((x) => String(x.scopeKey || "").startsWith(`cloud/${fam[1]}/`)) || {}).scopeKey || "";
    if (scope && !out.some((x) => x.scope === scope)) out.push({ scope, from: (first.result && first.result.version) || "", to: (again && again.result && again.result.version) || "" });
  }
  if (!out.length) {
    const d = diffRequest(runs, graph);
    if (d) out.push(d);
  }
  return out;
}

/** Several listings' comparisons as one: every node change and tag change, each key naming its own scope. */
export function mergeDiffs(diffs) {
  const ds = (diffs || []).filter((d) => d && d.diff);
  if (!ds.length) return null;
  if (ds.length === 1) return ds[0];
  const nodes = (k) => ds.flatMap((d) => (d.diff.nodes && d.diff.nodes[k]) || []);
  return { ...ds[0], diff: { ...ds[0].diff, unchanged: ds.every((d) => d.diff.unchanged), nodes: { added: nodes("added"), removed: nodes("removed"), changed: nodes("changed"), notObserved: nodes("notObserved") } }, tagChanges: ds.flatMap((d) => d.tagChanges || []), owners: Object.assign({}, ...ds.map((d) => d.owners || {})), madeBy: Object.assign({}, ...ds.map((d) => d.madeBy || {})), platformMade: Object.assign({}, ...ds.map((d) => d.platformMade || {})), scopes: ds.length };
}

/** Step 6. */
/**
 * Whether the Done step shows what comes next: only when the recovery is
 * complete, nothing is left, and the account shows no change the recovery did
 * not make. `report` is the report's first page as the Done step reads it.
 */
export function nextToolShown(state, facts, report = facts.report) {
  if (!report || !report.status || !report.line) return false;
  if (report.status.tone !== "ok" || report.line.tone !== "ok") return false;
  if (!completed({ ...facts, cut: state.cut }, "done", state)) return false;
  return doneFacts(state, facts).open.length === 0;
}

/**
 * What the person's applies changed in the account, from what was accepted
 * for each applied plan and the values made anew: a live secret overwritten
 * first. `line` says it in one sentence; "" when the applies changed nothing.
 */
/** The words for a secret whose update the provider ran at apply, its value not shown by the plan. Nothing more is known of the secret. */
export const SECRET_UPDATED = "The provider's update ran";

/**
 * The sentence for one resource whose secret arguments the provider's update
 * ran on: only what is known. The plan showed no value; "state does not hold
 * it" only where the state read says so (notHeld).
 */
export function secretRanLine(address, attrs, notHeld = false, decided = []) {
  const a = (attrs || []).filter(Boolean);
  const what = a.length ? `the value of ${a.length === 1 ? a[0] : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`}` : "the secret's value";
  const more = providerDecidesLine(decided);
  return `${SECRET_UPDATED} on ${address}; the plan did not show ${what}${notHeld ? `, and state does not hold ${a.length > 1 ? "them" : "it"}` : ""}.${more ? ` ${more}` : ""}`;
}

export function appliedChanges(state, facts, rows) {
  const accepted = (facts.guide && facts.guide.accepted) || {};
  const over = [];
  const other = [];
  const quiet = [];
  const everyRun = [];
  const secretRun = [];
  // The secret arguments the state read holds no value for (readColdStartFacts keptLive): said so of a secret the provider's update ran on.
  const notHeld = new Set(((facts.run && facts.run.units) || []).flatMap((u) => (u && Array.isArray(u.keptLive) ? u.keptLive : [])));
  const ranLines = [];
  for (const r of rows || []) {
    if (!r.done) continue;
    // An update that changes no value is said apart, by its kind: no change asked of the account.
    for (const c of (accepted[r.key] && accepted[r.key].changes) || []) {
      if (c.kind === "quiet") quiet.push({ address: c.address, quietKind: c.quietKind });
      // The provider's own update on every run, applied with the rest: the apply's change, said as the provider's.
      else if (c.kind === "computed") everyRun.push({ address: c.address, attributes: c.attributes || [] });
      // A secret the plan showed no new value for: the provider's update ran, and the plan said no more.
      else if (c.kind === "overwrite" && c.unknown) {
        const attrs = c.attributes || [];
        secretRun.push(`${c.address} (${attrs.join(", ")})`);
        ranLines.push(secretRanLine(c.address, attrs, attrs.length > 0 && attrs.every((a) => notHeld.has(`${c.address}.${a}`)), c.decided || []));
      }
      else (c.kind === "overwrite" ? over : other).push((c.attributes || []).length ? `${c.address} (${c.attributes.join(", ")})` : `${c.address} (an update that names no attribute)`);
    }
    for (const [address, choice] of Object.entries((state.generated && state.generated[r.key]) || {})) if (choice === "accept") other.push(`${address} (a new value)`);
  }
  const lines = [...over.map((x) => `Secret value overwritten: ${x}.`), ...ranLines, ...(other.length ? [`Changed in place: ${other.join(", ")}.`] : []), ...(everyRun.length ? [everyRunRanLine(everyRun)] : [])];
  const n = over.length + secretRun.length + other.length + new Set(everyRun.map((x) => x.address)).size;
  const st = quiet.filter((c) => c.quietKind === "state").length;
  const nv = quiet.length - st;
  const still = appliedQuietLine(st, nv);
  return { over, secretRun, other, everyRun, quiet, lines, still, changed: n ? `The applies changed ${n} resource${n === 1 ? "" : "s"}. ${lines.join(" ")}` : "", line: [n ? `The applies changed ${n} resource${n === 1 ? "" : "s"}. ${lines.join(" ")}` : "", still].filter(Boolean).join(" ") };
}

/** A listed resource's name for a sentence: its name attribute, else the last part of its id. */
function listedName(n) {
  const a = (n && (n.attrs || (n.node && n.node.attrs))) || {};
  for (const k of ["name", "Name", "BucketName", "QueueName", "TopicName", "RoleName", "FunctionName", "LogGroupName"]) if (typeof a[k] === "string" && a[k]) return a[k];
  const key = String((n && (n.nativeId || n.physicalId || n.key || n.id)) || "");
  // A node key is provider/account/region/type/native id; a path id (an SSM parameter, a log group) is its own name.
  const id = /^(aws|gcp|azure)\//.test(key) ? key.split("/").slice(4).join("/") : key;
  if (id.startsWith("/")) return id;
  return id.split(/[:/]/).filter(Boolean).pop() || id;
}

/** The most names a terminal sentence lists before it counts the rest. */
export const DIFF_NAMES_SHOWN = 10;

/**
 * What differs between the two listings, by name, for a terminal: the
 * resources added and removed (the applies create and delete nothing), and
 * the ones changed. [] when the listings match.
 */
/**
 * Changes the platform makes on its own, and records an apply makes of
 * itself: data. A reading kind's object is a measurement taken again at each
 * read. A status path is the platform's controllers reporting. A record is an
 * object an applied resource writes about itself, found by its name.
 */
export const OWN_CHANGES = {
  readingKinds: [/metrics\.k8s\.io/],
  statusPaths: /^(attrs\.)?(status(\.|$)|metadata\.(creationTimestamp|resourceVersion|generation|managedFields)(\.|$)|facts\.)/,
  records: [{ name: /^sh\.helm\.release\.v1\.(.+)\.v\d+$/, what: "release revision records" }],
};

/**
 * What a cloud settles on its own after an object is created, per family (the
 * listing key's first segment): a provisioning state reaching its terminal
 * success value, a count the server keeps, and an object the platform makes
 * beside one it hosts (matched on the decoded listing key). A difference made
 * only of these is no one's change. Data: control flow names no type.
 */
export const SETTLED = {
  azure: {
    terminal: [{ path: /(^|\.)provisioningState$/i, value: /^Succeeded$/i }],
    counters: [/(^|\.)numberOf[A-Z][A-Za-z]*$/, /(^|\.)(messageCount|sizeInBytes|countDetails\.[A-Za-z]+|currentNumberOfWorkers)$/i, /(^|\.)accessedAt$/i],
    made: [/\/microsoft\.insights\/actiongroups\/application insights smart detection$/i],
  },
};

/** The family's settling table for a listing key, or undefined. */
function settledFor(key) {
  return SETTLED[String(key || "").split("/")[0]];
}

/** Whether every property of a change is one the cloud settles on its own (SETTLED). */
export function settledOnly(key, properties) {
  const t = settledFor(key);
  if (!t || !properties.length) return false;
  return properties.every((p) => {
    const path = String((p && p.path) || "");
    if (t.counters.some((re) => re.test(path))) return true;
    return t.terminal.some((x) => x.path.test(path) && typeof p.after === "string" && x.value.test(p.after) && p.before !== p.after);
  });
}

/** Whether an object created between the listings is one the platform makes on its own (SETTLED). */
export function platformMade(key) {
  const t = settledFor(key);
  if (!t) return false;
  let k = String(key || "");
  try {
    k = decodeURIComponent(k);
  } catch {
    // kept as it was
  }
  return t.made.some((re) => re.test(k));
}

/** The sentence for objects the cloud settled on its own after they were created, or "". */
export function settledLine(n) {
  return n ? `${n} more settled on ${n === 1 ? "its" : "their"} own after ${n === 1 ? "it was" : "they were"} created.` : "";
}

/**
 * A listed path that is a creation or modification time. A time that moved
 * alone is never a change: an update that keeps every value still moves it,
 * and a listing may read it again at another value.
 */
const TIME_NAMES = new Set(["createtime", "creationtime", "creationtimestamp", "createdat", "createdtime", "createdon", "created", "creationdate", "createddate", "timecreated", "updatetime", "updatedat", "updatedtime", "updatedon", "updated", "timeupdated", "lastupdated", "lastupdatetime", "lastupdatedtime", "lastupdateddate", "lastmodified", "lastmodifiedtime", "lastmodifieddate", "lastmodifiedat", "modifiedtime", "modifiedat", "modificationtime", "modifytime", "timemodified", "lastchangedtime", "changetime"]);
export function timePath(path) {
  const last = String(path || "").split(".").pop() || "";
  return TIME_NAMES.has(last.replace(/\[.*$/, "").toLowerCase().replace(/[^a-z0-9]/g, ""));
}

/**
 * The listed objects this recovery touched: each one an apply of an update
 * changed (every address of an accepted plan, of every kind, by its matched
 * listing node or id), and each one a tag write marked. `accepted` is
 * [{ unit, address }]; `pairing` the graph's sections; `gained` the keys that
 * gained marker tags. Returns a test on a listing key.
 */
export function recoveryTouched(accepted, pairing, gained = []) {
  const keys = new Set(gained);
  const ids = new Set();
  const block = (a) => String(a).replace(/\[[^\]]*\]$/, "");
  for (const { unit, address } of accepted || []) {
    for (const sec of pairing || []) {
      if (!sec || !sec.report) continue;
      // A unit's section: its folder's pairs file, or its deployment's.
      if (unit && unit.dir !== undefined && sec.root !== unit.dir) continue;
      if (unit && unit.deployment && String(sec.file || "").split("/").pop() !== pairsFileOf(unit.deployment)) continue;
      for (const p of sec.report.paired || []) {
        if (!p || (p.address !== address && block(p.address) !== address)) continue;
        if (p.node) keys.add(String(p.node));
        for (const id of [p.nativeId, p.native_id]) if (id) ids.add(String(id));
      }
    }
  }
  return (key) => {
    const k = String(key || "");
    return keys.has(k) || [...ids].some((id) => k === id || k.endsWith(`/${id}`));
  };
}

/**
 * The changes between the first listing and the last that nobody here
 * explains: an object created or deleted, or one whose listed values differ
 * (a time that moved alone is none), that no apply or tag write of this
 * recovery touched. What the platform reports of itself is counted in `own`.
 * An object the two listings cannot compare (one read did not observe it, or
 * the diff gives no values for it) is counted in `uncompared`, never listed.
 */
/** The families whose listed ids name one object whatever their letter case: Microsoft.Web/serverFarms and Microsoft.Web/serverfarms are one. */
export const CASE_BLIND_IDS = new Set(["azure"]);

/** A listed key as it compares: lower case for a family whose ids are case-blind, else as it is. */
export function idKey(key) {
  const k = String(key || "");
  return CASE_BLIND_IDS.has(k.split("/")[0]) ? k.toLowerCase() : k;
}

/**
 * The diff's nodes with one object listed under two spellings of its id taken
 * out: added under one spelling and removed under the other, where the
 * family's ids are case-blind. Neither listing saw it made or deleted.
 */
function sameObjectSpelledTwice(all) {
  const added = Array.isArray(all.added) ? all.added : [];
  const removed = Array.isArray(all.removed) ? all.removed : [];
  const gone = new Set(removed.map((n) => n && n.key).filter((k) => k && idKey(k) !== k).map(idKey));
  const both = new Set(added.map((n) => n && n.key).filter((k) => k && idKey(k) !== k && gone.has(idKey(k))).map(idKey));
  if (!both.size) return all;
  return { ...all, added: added.filter((n) => !both.has(idKey(n && n.key))), removed: removed.filter((n) => !both.has(idKey(n && n.key))) };
}

/**
 * The listed objects this walk's first live read found absent: a pairing
 * read each one's import id through its provider and found no object while
 * the listing still held it (the engine's unclaimed entry says so). One the
 * later listing no longer holds was gone before the recovery: it is no
 * deletion by anyone during it. Keys and native ids, as the listings spell them.
 */
export function goneAtFirstRead(graph) {
  const out = new Set();
  for (const sec of (graph && graph.pairing) || [])
    for (const u of (sec && sec.report && Array.isArray(sec.report.unclaimed) ? sec.report.unclaimed : []))
      if (u && /found no object/.test(String(u.reason || ""))) for (const k of [u.node, u.native_id, u.nativeId]) if (k) out.add(String(k));
  return out;
}

export function someoneElses(diff, touched = () => false, appliedSet = new Set(), owners = new Map(), wrote = () => false, goneBefore = new Set()) {
  const all = sameObjectSpelledTwice((diff && diff.diff && diff.diff.nodes) || {});
  // platform: the objects counted under reading and status, so the sentence names them.
  // platformMade: the objects either listing marks as the platform's own, each with its change; never someone else's.
  const own = { reading: 0, status: 0, record: 0, copied: 0, settled: 0, followed: 0, platform: [], platformMade: [] };
  const marked = (diff && diff.platformMade && typeof diff.platformMade === "object" && diff.platformMade) || {};
  const byPlatform = (n, change) => {
    const key = String((n && n.key) || "");
    if (!key || typeof marked[key] !== "string" || !marked[key] || touched(key)) return false;
    own.platformMade.push({ node: n, change });
    return true;
  };
  // Made, at any depth, by a resource an apply of this recovery wrote to: a new revision of a rebuilt function, read off the later listing.
  const madeBy = (diff && diff.madeBy) || {};
  const madeByWritten = (key, seen = new Set()) => (Array.isArray(madeBy[key]) ? madeBy[key] : []).some((o) => !seen.has(o) && (seen.add(o), wrote(o) || madeByWritten(o, seen)));
  const tagsOf = new Map(((diff && diff.tagChanges) || []).map((c) => [c.key, c]));
  const list = (xs) => (Array.isArray(xs) ? xs : []);
  // Owned, at any depth, by an object this recovery touched: a ReplicaSet of a stamped Deployment.
  const ownedByTouched = (key, seen = new Set()) => list(owners.get(key)).some((o) => !seen.has(o) && (seen.add(o), touched(o) || ownedByTouched(o, seen)));
  const kept = (n) => {
    const k = ownChange(n, appliedSet);
    if (k) own[k]++;
    if (k === "reading" || k === "status") own.platform.push(n);
    return !k && !touched(n && n.key);
  };
  const changed = [];
  let uncompared = list(all.notObserved).length;
  for (const n of list(all.changed)) {
    if (!kept(n)) continue;
    const t = tagsOf.get(n.key);
    const tagMoves = !!t && list(t.added).length + list(t.changed).length + list(t.removed).length > 0;
    if (ownedByTouched(n.key)) {
      own.copied++;
      continue;
    }
    if (madeByWritten(n.key)) {
      own.followed++;
      continue;
    }
    if (!Array.isArray(n.properties)) {
      if (tagMoves && !byPlatform(n, "changed")) changed.push({ node: n, properties: [], tags: t });
      else uncompared++;
      continue;
    }
    const properties = n.properties.filter((p) => !timePath(p && p.path) && !OWN_CHANGES.statusPaths.test(String((p && p.path) || "")) && !SERVER_KEYS.test(String((p && p.path) || "")));
    // Only the engine's markers moved (a controller copied its owner's label or annotation): this recovery's, counted apart.
    const tagRest = t ? [...list(t.added), ...list(t.changed), ...list(t.removed)].filter((x) => !MARKER_TAGS.test(String(x.tag))) : [];
    const markersOnly = properties.length > 0 && properties.every((p) => markerPath(p.path)) && !tagRest.length;
    const tagMarkersOnly = !properties.length && tagMoves && !tagRest.length;
    if (markersOnly || tagMarkersOnly) {
      own.copied++;
      continue;
    }
    // A provisioning state that reached success, or a count the server keeps: the cloud settling, said in one sentence.
    if (!tagMoves && settledOnly(n.key, properties)) {
      own.settled++;
      continue;
    }
    if ((properties.length || tagMoves) && !byPlatform(n, "changed")) changed.push({ node: n, properties, tags: t || null });
  }
  const added = list(all.added).filter(kept).filter((n) => {
    if (madeByWritten(n && n.key)) {
      own.followed++;
      return false;
    }
    if (byPlatform(n, "created")) return false;
    if (!platformMade(n && n.key)) return true;
    own.settled++;
    return false;
  });
  // Absent at this walk's first live read and from the last listing: no change during the recovery.
  const wasGone = (n) => {
    const key = String((n && n.key) || "");
    if (goneBefore.has(key)) return true;
    let plain = key;
    try {
      plain = decodeURIComponent(key);
    } catch {
      // a key with a stray percent stays as it is
    }
    return [...goneBefore].some((id) => id.startsWith("//") && (key.endsWith(id) || plain.endsWith(id)));
  };
  const removed = list(all.removed)
    .filter((n) => !wasGone(n))
    .filter(kept)
    .filter((n) => !byPlatform(n, "deleted"));
  return { added, removed, changed, uncompared, own };
}

/** A listed object as a sentence names it: its resource address where it is matched, its listed name after it where that says more. */
function addressedName(n, addressOf = new Map()) {
  const a = addressOf.get(String((n && n.key) || ""));
  const name = listedName(n);
  return a ? (name && !a.endsWith(`.${name}`) ? `${a} (${name})` : a) : name;
}

/** Names for a sentence: the first DIFF_NAMES_SHOWN, then a count of the rest. */
function shownNames(ns) {
  return `${ns.slice(0, DIFF_NAMES_SHOWN).join(", ")}${ns.length > DIFF_NAMES_SHOWN ? ` and ${ns.length - DIFF_NAMES_SHOWN} more` : ""}`;
}

/**
 * The one sentence for the objects whose listing changed only in what the
 * platform reports (readings and status), on Done, --status and the report:
 * each matched one by its resource address, its listed name after it where
 * that says more. "" for none.
 */
export function platformLine(platform, addressOf = new Map()) {
  const xs = Array.isArray(platform) ? platform : [];
  if (!xs.length) return "";
  return `${xs.length} resource${xs.length === 1 ? "" : "s"} changed only in what the platform reports, readings and status: ${shownNames(xs.map((n) => addressedName(n, addressOf)))}.`;
}

/**
 * The one sentence for the objects a listing marks as made by the platform
 * itself that were created, deleted or changed between the two listings
 * (someoneElses' own.platformMade), on Done, --status and the report. ""
 * for none. They are never a change someone else made.
 */
export function platformMadeLine(made, addressOf = new Map()) {
  const xs = (Array.isArray(made) ? made : []).filter((x) => x && x.node);
  if (!xs.length) return "";
  const n = (c) => xs.filter((x) => x.change === c).length;
  const counts = [
    ["made", n("created")],
    ["removed", n("deleted")],
    ["changed", n("changed")],
  ].filter(([, k]) => k > 0);
  const clauses = counts.map(([verb, k], i) => (i === 0 ? `${verb} ${k} resource${k === 1 ? "" : "s"}` : `${verb} ${k}`));
  const said = clauses.length > 1 ? `${clauses.slice(0, -1).join(", ")} and ${clauses[clauses.length - 1]}` : clauses[0];
  return `The platform itself ${said} between the two listings: ${shownNames(xs.map((x) => addressedName(x.node, addressOf)))}.`;
}

/** The sentence for objects that carry the engine's marker because their controller copied it, or "". */
export function copiedLine(n) {
  return n ? `${n} more carry the marker by their controller: ${n === 1 ? "its owner was" : "their owners were"} stamped, and ${n === 1 ? "it changed" : "they changed"} in nothing else.` : "";
}

/** The sentence for objects new or changed because an apply of this recovery wrote to the resource that made them, or "". */
export function followedLine(n) {
  return n ? `${n} more followed from this recovery's applies.` : "";
}

/** The sentence for the objects the two listings cannot compare, or "". */
export function uncomparedLine(n) {
  return n ? `The two listings give no comparison for ${n} resource${n === 1 ? "" : "s"}, counted here apart from the list.` : "";
}

/** The names an applied resource goes by: its address's name and its matched object's id, each with - and _ alike. */
export function appliedNames(addresses, pairing) {
  const norm = (x) => String(x).toLowerCase().replace(/_/g, "-");
  const out = new Set();
  const want = new Set(addresses);
  for (const a of addresses) out.add(norm(String(a).replace(/\[.*$/, "").split(".").pop()));
  for (const sec of pairing || []) for (const p of (sec && sec.report && sec.report.paired) || []) if (p && want.has(p.address)) for (const id of [p.nativeId, p.native_id, p.id]) if (id) out.add(norm(String(id).split("/").pop()));
  return out;
}

/** "reading", "status", "record" (the applies' own), or "" for a change nobody here explains. */
export function ownChange(node, names) {
  const key = String((node && node.key) || "");
  if (OWN_CHANGES.readingKinds.some((re) => re.test(key))) return "reading";
  const props = (node && Array.isArray(node.properties) && node.properties) || [];
  if (props.length && props.every((p) => OWN_CHANGES.statusPaths.test(String(p.path || "")))) return "status";
  const last = decodeURIComponent(key.split("/").pop() || "");
  for (const r of OWN_CHANGES.records) {
    const m = r.name.exec(last);
    if (m && names && names.has(m[1].toLowerCase().replace(/_/g, "-"))) return "record";
  }
  return "";
}

/** Each matched listing object's resource address, by its node key: the address a sentence names it by. */
export function pairedAddressOf(pairing) {
  const out = new Map();
  for (const sec of pairing || []) for (const p of (sec && sec.report && sec.report.paired) || []) if (p && p.node && p.address && !out.has(String(p.node))) out.set(String(p.node), String(p.address));
  return out;
}

/** Where a terminal and the JSON send the reader to see each difference between the listings: the report lists them. */
export const LISTINGS_SEE = "Page 4 of the report lists each one.";

/**
 * The two listings, read once for Done, --status, --status --json and the
 * report, from someoneElses: the objects someone else created, deleted or
 * changed, the ones changed only in what the platform reports, and the ones
 * a listing marks as made by the platform itself (platformMade), each by its
 * address or name, and the sentences that say them. `differ` holds only for a
 * change nobody here explains: one an apply of this recovery made (an object
 * in an apply's change list, a provider-decided update with it) is the
 * recovery's, and one the platform made of itself is the platform's; neither
 * raises a "listings differ" line.
 */
export function listingsReading(d, addressOf = new Map(), applied = null) {
  const list = (xs) => (Array.isArray(xs) ? xs : []);
  const name = (n) => addressedName(n, addressOf);
  const own = (d && d.own) || {};
  const created = list(d && d.added).map(name);
  const deleted = list(d && d.removed).map(name);
  const changed = list(d && d.changed).map((c) => name(c && c.node));
  const platform = list(own.platform).map(name);
  const platformMade = list(own.platformMade).map((x) => name(x && x.node));
  // An object the listing marks as the platform's own is in none of created, deleted or changed: it raises no "listings differ" line.
  const differ = created.length + deleted.length + changed.length > 0;
  const res = (n) => `${n} resource${n === 1 ? "" : "s"}`;
  const platformSay = platformLine(own.platform, addressOf);
  const platformMadeSay = platformMadeLine(own.platformMade, addressOf);
  const ownSay = [own.record ? `The applies wrote ${own.record} of their own ${OWN_CHANGES.records[0].what}.` : "", platformMadeSay, platformSay, copiedLine(own.copied), followedLine(own.followed), settledLine(own.settled), uncomparedLine((d && d.uncompared) || 0)].filter(Boolean);
  const out = [];
  if (differ) {
    const made = [created.length ? `created ${res(created.length)}: ${shownNames(created)}` : "", deleted.length ? `deleted ${res(deleted.length)}: ${shownNames(deleted)}` : ""].filter(Boolean);
    out.push(`The two listings differ in ${res(created.length + deleted.length + changed.length)}.`);
    if (made.length) out.push(`Between the two listings someone else ${made.join("; and ")}. The applies did not make ${created.length + deleted.length === 1 ? "it" : "them"}.`);
    if (!created.length) out.push("None were created.");
    if (!deleted.length) out.push("None were deleted.");
    // Every object an apply or a tag write of this recovery touched is out of this list already: what is left is someone else's.
    if (changed.length) out.push(`${res(changed.length)} changed by someone else: ${shownNames(changed)}.${applied && applied.lines && applied.lines.length ? " The applies' own changes follow." : ""}`);
    // A change in what the platform reports follows: "none changed" is said of what the code sets.
    else out.push(platform.length ? "None changed in what your code sets." : "None changed.");
    out.push(LISTINGS_SEE);
  }
  return { differ, created, deleted, changed, platform, platformMade, platformLine: platformSay, platformMadeLine: platformMadeSay, differLines: out, ownLines: ownSay, lines: [...out, ...ownSay] };
}

export function listingDifferences(diff, applied, appliedSet = new Set(), touched = () => false, owners = new Map(), wrote = () => false, goneBefore = new Set(), addressOf = new Map()) {
  // What the platform and the applies made of themselves is said apart, never as someone else's.
  return listingsReading(someoneElses(diff, touched, appliedSet, owners, wrote, goneBefore), addressOf, applied).lines;
}

/** The engine's ownership rungs, in the order the line says them. */
export const OWNERSHIP_RUNGS = ["tag", "label", "record", "configuration", "none"];

/** Each resource's ownership rung, as the engine's entries give it: [{ address, rung, reason }]. Nothing when the engine gave none. */
export function ownershipOf(doc) {
  const d = doc && typeof doc === "object" ? doc.imports_out || doc : null;
  const entries = d && Array.isArray(d.entries) ? d.entries : [];
  const seen = new Map();
  for (const e of entries) if (e && typeof e.address === "string" && OWNERSHIP_RUNGS.includes(e.ownership)) seen.set(e.address, { address: e.address, rung: e.ownership, reason: typeof e.ownership_reason === "string" ? e.ownership_reason : "" });
  return [...seen.values()];
}

/**
 * One line for the rungs, counted on the Done table: "Ownership of the 5 resources: 3 by tag, 1 by record, 1 with no marker: <reason>."
 * Generated values are said apart: they hold no cloud marker. `counts` is stateCounts(run): with it the line adds up to Done's count. Empty when the engine gave none.
 */
export function ownershipLine(rows, counts) {
  if (!rows || !rows.length) return "";
  const gen = (a) => GENERATED_TYPE.test(String(a).replace(/^(module\.[^.]+\.)*/, ""));
  const res = rows.filter((x) => !gen(x.address));
  const genN = counts ? counts.genIn : rows.length - res.length;
  const total = counts && counts.res >= res.length ? counts.res : res.length;
  const n = (r) => res.filter((x) => x.rung === r).length;
  const parts = [];
  for (const r of ["tag", "label", "record", "configuration"]) if (n(r)) parts.push(`${n(r)} by ${r}`);
  // The engine's reasons are its own text: quoted on lines of their own (ownershipReasons), never run into this sentence.
  if (n("none")) parts.push(`${n("none")} with no marker`);
  if (total > res.length) parts.push(`${total - res.length} no import run named`);
  const plural = (k, one) => `${k} ${one}${k === 1 ? "" : "s"}`;
  // A generated value has no live object of its own to mark: the engine's record carries it, or nothing does.
  const genRec = rows.filter((x) => gen(x.address) && x.rung === "record").length;
  const genLine = !genN ? "" : genRec >= genN ? ` ${genN === 1 ? "The generated value is" : `The ${genN} generated values are`} carried by a record.` : genRec ? ` ${genRec} of the ${genN} generated values ${genRec === 1 ? "is" : "are"} carried by a record. The others carry no marker.` : ` ${genN === 1 ? "The generated value carries" : `The ${genN} generated values carry`} no marker.`;
  return `${parts.length ? `Ownership of the ${plural(total, "resource")}: ${parts.join(", ")}.` : ""}${genLine}`.trim();
}

/** The engine's own words, quoted, for a line of their own: never run into a sentence of behold's. "" when it gave none. */
export function engineQuote(text) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return t ? `"${t}"` : "";
}

/** The engine's reason for each resource with no marker, under one lead line: the resources it names, then its words quoted on a line of their own. [] when it gave none. */
export function ownershipReasons(rows) {
  const by = new Map();
  for (const x of rows || []) if (x && x.rung === "none" && x.reason && !GENERATED_TYPE.test(String(x.address).replace(/^(module\.[^.]+\.)*/, ""))) by.set(x.reason, [...(by.get(x.reason) || []), x.address]);
  if (!by.size) return [];
  const named = (as) => `${as.slice(0, 3).join(", ")}${as.length > 3 ? ` and ${as.length - 3} more` : ""}`;
  return ["The engine's reason for each one with no marker:", ...[...by].flatMap(([why, as]) => [`  ${named(as)}:`, `    ${engineQuote(why)}`])];
}

/** The ownership rows of every unit, from its newest imports run, else its dry run. */
export function unitsOwnership(state, facts) {
  return unitsOf(state, facts).flatMap((u) => {
    const d = u.data || {};
    const a = ownershipOf(d.importsRun);
    return a.length ? a : ownershipOf(d.dryRun);
  });
}

/** The test for an object this recovery touched, from the facts Done reads: every accepted plan's addresses, by unit, and the keys that gained marker tags. */
export function touchedOf(state, facts) {
  const units = unitsOf(state, facts);
  const accepted = Object.entries((facts.guide && facts.guide.accepted) || {}).flatMap(([key, a]) => ((a && a.changes) || []).map((c) => ({ unit: units.find((u) => u.key === key) || null, address: c.address })));
  // A tag write is the new backend's: in the state ending a marker tag is no write of this recovery.
  return recoveryTouched(accepted, facts.graph && facts.graph.pairing, state.choice === "stateless" ? stampedKeys(markerChanges(facts.diff).gainedKeys) : []);
}

/** The test for an object an apply of this recovery wrote to: every accepted change that writes (not one that keeps every value), by its matched listing object. */
export function wroteOf(state, facts) {
  const units = unitsOf(state, facts);
  const accepted = Object.entries((facts.guide && facts.guide.accepted) || {}).flatMap(([key, a]) => ((a && a.changes) || []).filter((c) => c && c.kind !== "quiet").map((c) => ({ unit: units.find((u) => u.key === key) || null, address: c.address })));
  return recoveryTouched(accepted, facts.graph && facts.graph.pairing);
}

/** The objects the tag write stamped: those that gained an address marker. A controller's copy of the estate label alone is its own count. */
export function stampedKeys(gainedKeys) {
  return (gainedKeys || []).filter((g) => (g.tags || []).some((t) => /^tofu-address(-[234])?=/.test(t))).map((g) => g.key);
}

/** The owners the diff names for each changed object (a cluster's ownerReferences), as a map. */
export function diffOwners(diff) {
  const o = (diff && diff.owners) || {};
  return new Map(Object.entries(o).filter(([, v]) => Array.isArray(v)));
}

export function doneFacts(state, facts) {
  const markers = markerChanges(facts.diff);
  const listed = !!(listingRec(facts.runs, "relist") && listingRec(facts.runs, "relist").state === "succeeded") || !!(facts.diff && facts.diff.diff);
  if (state.choice === "stateless") {
    const count = closingCount((facts.files && facts.files.nodes) || [], (facts.graph && facts.graph.pairing) || []);
    // The tool's reads of each folder are the count: the listing reads no tags for some types.
    const tagged = statelessDone(statelessFacts(state, facts).rows, facts.diff && facts.diff.diff ? markers : null);
    return {
      choice: "stateless",
      listed,
      markers,
      count,
      tagged,
      line: tagged.line,
      plans: unitsOf(state, facts).map((u) => ({ dir: u.dir, key: u.key, line: planLine(u.dir, facts.runs, u, estateForUnit(state, u)), ...(u.deployment ? { apply: engineApplyLine(u.dir, facts.runs, u, estateForUnit(state, u)) } : {}) })),
      from: (facts.runs && facts.runs.engine && facts.runs.engine.path) || "",
      draw: facts.diff && facts.diff.draw,
      open: tagged.open,
      notes: [...(tagged.listing ? [tagged.listing] : []), ...tagged.notes, ...[ownershipLine(unitsOwnership(state, facts), stateCounts(facts.run))].filter(Boolean), ...ownershipReasons(unitsOwnership(state, facts))],
    };
  }
  const s = stateFacts(state, facts);
  const applied = appliedChanges(state, facts, s.rows);
  const names = appliedNames(Object.values((facts.guide && facts.guide.accepted) || {}).flatMap((a) => ((a && a.changes) || []).map((c) => c.address)), facts.graph && facts.graph.pairing);
  // The listings read once (listingsReading): a difference an apply of this recovery made is the recovery's and raises no "listings differ" line.
  const listings = facts.diff && facts.diff.diff && !markers.unchanged ? listingsReading(someoneElses(facts.diff, touchedOf(state, facts), names, diffOwners(facts.diff), wroteOf(state, facts), goneAtFirstRead(facts.graph)), pairedAddressOf(facts.graph && facts.graph.pairing), applied) : null;
  const differs = listings ? listings.lines : [];
  const others = !!(listings && listings.differ);
  return {
    choice: "state",
    listed,
    markers,
    applied,
    listings,
    // The terminal has no drawing: it names what differs instead.
    // The updates that changed no value are their own line: a list sentence before it ends where the list ends.
    // Each on a line of its own: the differences someone else made, the applies' own changes, then what the platform made and reports of itself.
    terminalLine: differs.length ? [listings.differLines.join(" "), applied.changed, listings.ownLines.join(" "), applied.still].filter(Boolean).join("\n") : "",
    line: !(facts.diff && facts.diff.diff)
      ? `List the ${NOUNS.scope} again to compare.`
      : applied.lines.length
        ? `${others ? "The two listings differ. Look at the drawing below before going on. " : "The second listing shows no change beyond the applies. "}${applied.line}`
        : others
          ? `The two listings differ. Look at the drawing below before going on.`
          : differs.length
            ? differs.join(" ")
            : applied.still
              ? `The second listing shows no change. ${applied.still}`
              : `Nothing in your ${NOUNS.scope} changed.`,
    rows: s.rows,
    draw: facts.diff && facts.diff.draw,
    open: s.rows.filter((r) => !r.done).map((r) => `${r.label}: run terraform plan again after the apply; it should show no changes or ${EVERY_RUN_ONLY}.`),
    notes: [ownershipLine(unitsOwnership(state, facts), stateCounts(facts.run)), ...ownershipReasons(unitsOwnership(state, facts))].filter(Boolean),
  };
}

// ---------------------------------------------------------------------------
// Where the guide stands.
// ---------------------------------------------------------------------------

/** Has this step's work happened, as far as what behold reads can tell? */
export function completed(facts, id, state = { cut: facts.cut }) {
  switch (id) {
    case "open":
      // The old service's cut-off is one checklist, asked before the first apply.
      return openFacts(facts.files).roots > 0;
    case "list":
      return indexSources(facts.graph).length > 0;
    case "check": {
      const c = checkFacts(state, facts);
      return c.rows.length > 0 && c.rows.every((r) => r.ready);
    }
    case "pair": {
      const p = pairFacts(state || {}, facts);
      return p.rows.length > 0 && p.rows.every((r) => r.ready);
    }
    case "choose": {
      if (state.choice === "state") {
        const s = stateFacts(state, facts);
        return s.rows.length > 0 && s.rows.every((r) => r.done);
      }
      if (state.choice === "stateless") {
        const s = statelessFacts(state, facts);
        // A tagged folder whose plan still changes resources has its apply to come.
        return s.rows.length > 0 && s.rows.every((r) => r.done && !planPending(r));
      }
      return false;
    }
    case "done": {
      const d = doneFacts(state, facts);
      if (d.choice === "state") return completed(facts, "choose", state) && !!(facts.diff && facts.diff.diff);
      return d.tagged.ready && d.listed;
    }
    default:
      return false;
  }
}

/** "done", "current" or "todo" for step `index`. A step reads done only when every step before it is done too, as the terminal counts them. */
export function stepStatus(state, facts, index) {
  const done = doneIds(state, facts);
  if (COLD_START_STEPS.slice(0, index + 1).every((s) => done.includes(s.id))) return "done";
  return index === state.step ? "current" : "todo";
}

/**
 * What a unit's plan accepted, for the guide record and its report: the ticked
 * changes with each attribute's old and new value as the plan view carries them
 * (a secret's as "(secret)"), and the live secrets the person chose to overwrite.
 * The terminal's keepAccepted sends the same.
 */
export function acceptedChanges(view, ticks, chosen) {
  const one = (x, kind) => ({ address: x.address, attributes: x.attrs, kind, ...(x.values ? { values: x.values } : {}) });
  return [...(ticks.has("unread") ? (view.unread || []).map((u) => one(u, "unread")) : []), ...(view.real || []).filter((u) => ticks.has(u.address)).map((u) => one(u, "real")), ...(view.overwrites || []).filter((o) => chosen.has(o.address)).map((o) => ({ address: o.address, attributes: o.attrs, kind: "overwrite", ...(o.unknown ? { unknown: true } : {}), ...(o.unknown && o.decided ? { decided: o.decided } : {}) }))];
}

/** A step chip's hover: its blurb, and why its work done reads as not done yet. */
export function stepTitle(state, facts, index) {
  const s = COLD_START_STEPS[index];
  const done = doneIds(state, facts);
  const open = COLD_START_STEPS.slice(0, index).find((x) => !done.includes(x.id));
  return done.includes(s.id) && open ? `${s.blurb} Its work is here. ${open.label} comes first and is not done.` : s.blurb;
}

/** The step to show when the page opens on a kept step: Done once every folder is done, else the kept step. */
export function landingStep(state, facts) {
  const last = COLD_START_STEPS.length - 1;
  return state.step < last && completed({ ...facts, cut: state.cut }, "choose", state) ? last : state.step;
}

/** The ids of the steps whose check passes now. */
export function doneIds(state, facts) {
  return COLD_START_STEPS.filter((s) => completed({ ...facts, cut: state.cut }, s.id, state)).map((s) => s.id);
}

/** The step to reopen at: the first one not done. */
export function resumeStep(state, facts) {
  const done = doneIds(state, facts);
  const i = COLD_START_STEPS.findIndex((s) => !done.includes(s.id));
  return i < 0 ? COLD_START_STEPS.length - 1 : i;
}

/** What changed when step `id` became done, in plain words. */
export function movedMessage(id, facts, state = {}) {
  switch (id) {
    case "open":
      return "Step 1 is done: the hosted platform is cut off and the folders are found. On to listing what is live.";
    case "list": {
      const src = indexSources(facts.graph)[0];
      return `Step 2 is done: behold has a listing of ${src ? src.nodes : "your"} resources. On to checking each folder.`;
    }
    case "check":
      return "Step 3 is done: every folder stands on its own. On to matching.";
    case "pair":
      return "Step 4 is done: every folder is matched. Now choose how terraform keeps track of your resources.";
    case "choose":
      return state.choice === "stateless" ? "Step 5 is done: the second listing shows every folder's tags." : "Step 5 is done: every folder has its state back.";
    default:
      return "";
  }
}

/** Move on by itself when the step being viewed has just become done. `{ step, message }` or null. */
export function advance(prevDone, state, facts) {
  if (!Array.isArray(prevDone)) return null;
  const at = Math.min(Math.max(state.step, 0), COLD_START_STEPS.length - 1);
  const id = COLD_START_STEPS[at].id;
  if (prevDone.includes(id) || !doneIds(state, facts).includes(id) || at >= COLD_START_STEPS.length - 1) return null;
  return { step: at + 1, message: movedMessage(id, facts, state) };
}

/** The offer to turn the guide on: a repository whose state is on the hosted platform and not here. */
export function coldPrompt(files, { on = false, dismissed = false } = {}) {
  const show = !on && !dismissed && !!files && files.cloud === true && files.state === false && (files.roots || []).length > 0;
  return {
    show,
    text: "Cold Start is for people who have lost access to their state file. It's a recovery process for Terraform. There is no support yet for Pulumi.",
  };
}

// ---------------------------------------------------------------------------
// Keeping the state per project.
// ---------------------------------------------------------------------------

export const coldStartKey = (dir) => `behold.coldStart:${dir || ""}`;

export function serializeColdStart(on, state, dismissed = false) {
  return JSON.stringify({ on: !!on, step: state.step, choice: state.choice || "", inputs: state.inputs, estates: state.estates || {}, leftOut: state.leftOut || {}, cut: state.cut, dismissed: !!dismissed, gitAck: !!state.gitAck, deployments: state.deployments || {}, readChanges: state.readChanges || {}, ticks: state.ticks || {}, overwrites: state.overwrites || {}, ...(state.planClass && Object.keys(state.planClass).length ? { planClass: state.planClass } : {}), varFiles: state.varFiles || {}, generated: state.generated || {}, genPicks: state.genPicks || {} });
}

/** The stored form back, tolerating anything: a missing or malformed value is "off, at step one, nothing typed". */
export function restoreColdStart(text) {
  const out = { on: false, dismissed: false, state: initialColdStartState() };
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return out;
  }
  if (!v || typeof v !== "object") return out;
  out.on = v.on === true;
  out.dismissed = v.dismissed === true;
  if (Number.isInteger(v.step) && v.step >= 0 && v.step < COLD_START_STEPS.length) out.state.step = v.step;
  if (v.choice === "state" || v.choice === "stateless") out.state.choice = v.choice;
  if (v.inputs && typeof v.inputs === "object") for (const k of Object.keys(out.state.inputs)) if (typeof v.inputs[k] === "string") out.state.inputs[k] = v.inputs[k];
  for (const k of ["estates", "leftOut"]) {
    if (v[k] && typeof v[k] === "object" && !Array.isArray(v[k])) for (const [r, n] of Object.entries(v[k])) if (typeof n === (k === "estates" ? "string" : "boolean")) out.state[k][r] = n;
  }
  if (v.cut && typeof v.cut === "object") for (const c of CUT_OFF) out.state.cut[c.key] = v.cut[c.key] === true;
  out.state.gitAck = v.gitAck === true;
  const obj = (x) => x && typeof x === "object" && !Array.isArray(x);
  if (obj(v.deployments)) {
    for (const [r, d] of Object.entries(v.deployments)) {
      if (!obj(d)) continue;
      const list = Array.isArray(d.list) ? d.list.filter((x) => obj(x) && typeof x.name === "string").map((x) => ({ name: x.name, varFile: typeof x.varFile === "string" ? x.varFile : "", vars: typeof x.vars === "string" ? x.vars : "", account: typeof x.account === "string" ? x.account : "", estate: typeof x.estate === "string" ? x.estate : "" })) : [];
      out.state.deployments[r] = { asked: d.asked === true, several: d.several === true, list };
    }
  }
  if (obj(v.readChanges)) for (const [k, t] of Object.entries(v.readChanges)) if (typeof t === "string") out.state.readChanges[k] = t;
  out.state.varFiles = {};
  if (obj(v.varFiles)) for (const [k, f] of Object.entries(v.varFiles)) if (typeof f === "string" && /^[A-Za-z0-9._/-]{1,200}\.tfvars(\.json)?$/.test(f) && !f.includes("..")) out.state.varFiles[k] = f;
  out.state.ticks = {};
  if (obj(v.ticks)) for (const [k, t] of Object.entries(v.ticks)) if (obj(t) && typeof t.at === "string" && Array.isArray(t.keys)) out.state.ticks[k] = { at: t.at, keys: t.keys.filter((x) => typeof x === "string") };
  out.state.overwrites = {};
  if (obj(v.overwrites)) for (const [k, t] of Object.entries(v.overwrites)) if (obj(t) && typeof t.at === "string" && Array.isArray(t.keys)) out.state.overwrites[k] = { at: t.at, keys: t.keys.filter((x) => typeof x === "string") };
  // The engine's classification of each unit's plan, by the plan it read: addresses and attribute names only.
  if (obj(v.planClass)) for (const [k, c] of Object.entries(v.planClass)) if (obj(c) && typeof c.at === "string") (out.state.planClass ||= {})[k] = { at: c.at, doc: obj(c.doc) ? c.doc : null, ...(typeof c.error === "string" ? { error: c.error } : {}) };
  if (obj(v.generated)) for (const [k, m] of Object.entries(v.generated)) if (obj(m)) out.state.generated[k] = Object.fromEntries(Object.entries(m).filter(([, c]) => c === "import" || c === "accept" || c === "leave" || c === "out"));
  // The resources picked per folder for terraform's generator, before their import blocks are written.
  if (obj(v.genPicks)) for (const [k, l] of Object.entries(v.genPicks)) if (Array.isArray(l)) (out.state.genPicks ||= {})[k] = l.filter((x) => typeof x === "string");
  return out;
}

/** The one-press button's words: what it runs, up to the first step a hold stops. */
export function chainLabel(hold) {
  if (hold && hold.kind === "sibling") return "Match";
  if (hold && hold.kind === "upstream") return "Match, write the imports file and run terraform init";
  if (hold && hold.kind === "repoint") return "Point the read, match, write the imports file and plan";
  return "Match, write the imports file and plan";
}

/** Step 3: a folder's checkFacts rows. */
/** One folder's place in Check, in a few plain words: shared by the terminal's table, the panel and the canvas. */
export const checkWord = (rows, open = false) => (rows.every((r) => r.ready) && !open ? "checked" : rows.some((r) => r.checked) ? "needs an answer" : "not checked");
/** Step 4: a pairFacts row. */
/** One folder's place in Match, in a few plain words. */
export const pairWord = (r) => (r.waiting && r.waiting.length ? waitsForWords(r.waiting, r.waitsOn === "outputs") : r.ready ? (r.open ? `matched, ${r.open} left out` : "matched") : r.hasPairs && r.open ? `${r.open} to answer` : "not matched");

/** What a reader waits for, in a few words: "waits for cluster's outputs", or "waits for net's state". */
export function waitsForWords(on, outputs) {
  return `waits for ${joinAnd(on.map((x) => `${x}'s`))} ${outputs ? "outputs" : on.length === 1 ? "state" : "states"}`;
}

/** The same as a sentence about the folder: "tracker waits for cluster's outputs. It is matched again once that folder publishes them." */
export function waitsForLine(label, on, outputs) {
  return `${label} ${waitsForWords(on, outputs)}. It is matched again once ${outputs ? (on.length === 1 ? "that folder publishes them" : "those folders publish them") : on.length === 1 ? "that state is back" : "those states are back"}.`;
}
/** Get my state back: a stateFacts row. */
export const stateWord = (r) =>
  r.done ? "in state" : r.plan ? (r.plan.status === "ready" ? "ready to apply" : r.plan.status === "accepted" ? "ready with new values you accepted" : r.plan.status === "read-changes" ? "read the changes" : r.plan.status === "secret" ? "a live secret would be overwritten" : r.plan.status === "hold" ? "values to decide" : "plan needs attention") : "not planned yet";
/** A tagged row whose own plan still changes resources: its stop, its changes to accept, or its apply. */
const planPending = (r) => !!(r.afterTag && ["changes", "accept", "apply"].includes(r.afterTag.status));
const PENDING_WORD = { changes: "tagged, its plan would add or destroy", accept: "tagged, read its plan's changes", apply: "tagged, apply its plan" };
/** Move to a new backend: a statelessFacts row. */
export const statelessWord = (r) =>
  planPending(r) ? PENDING_WORD[r.afterTag.status] : r.done ? (r.dry && r.dry.carriers ? `done, ${r.dry.counts}` : `done, ${r.marked} resource${r.marked === 1 ? "" : "s"} marked`) : r.ready ? "ready" : !r.written ? "no estate.chdf.hcl yet" : r.dry && r.dry.waiting ? "waiting for another folder" : "not ready yet";

/** What a usage stop waits on, in a few words: the wizard asks it, the view says it. */
export const NEED_WORDS = {
  state: "where the new state goes",
  regions: "the regions the resources are in",
  bucket: "the records bucket",
  credentials: "credentials for AWS",
  account: "credentials for the account the code names",
};

/** Whether lines are a diff: most open with + or -. */
const diffShaped = (d) => (d || []).length > 0 && d.filter((l) => /^[+-]/.test(l)).length >= Math.max(1, Math.ceil(d.length / 2));

/**
 * The one thing the wizard's screen for a stop waits on, from the shape the
 * wizard draws it in: {key: "Enter" | "yes" | "type" | "pick", label}. An
 * import-only apply runs on Enter, one that changes the account on the typed
 * word yes; an edit is written on Enter; one choice is confirmed on Enter,
 * several are picked from; a free value is typed. `out`: the stop as the
 * terminal holds it (its holds, its offer, its need). Null when it waits on
 * nothing.
 */
export function wizardAction(out) {
  if (!out) return null;
  if (out.kind === "apply") {
    if (out.offer) return { key: out.offer.kind === "imports" ? "Enter" : "yes", label: "run the apply" };
    return { key: "Enter", label: "go on once the apply has run in another terminal" };
  }
  if (out.kind === "hold") {
    const h = (out.holds || [])[0];
    if (!h) return null;
    const choices = h.choices || [];
    if (h.free && !choices.length) {
      const name = /--var '?([A-Za-z_][A-Za-z0-9_]*)=/.exec(h.flag || "");
      return { key: "type", label: name ? `the value of ${name[1]}` : String((h.screen && h.screen.typeLabel) || "the value").toLowerCase() };
    }
    if (choices.length === 1 && diffShaped(h.screen ? h.screen.body : h.detail)) return { key: "Enter", label: "write this edit" };
    if (choices.length === 1 && !h.free) return { key: "Enter", label: String(choices[0].label || choices[0].text || "yes").replace(/ \(recommended\)$/, "") };
    return { key: "pick", label: "an answer" };
  }
  if (out.kind === "usage" && out.need) {
    const w = out.need.what;
    if (w === "state") return { key: "pick", label: NEED_WORDS.state };
    if (w === "regions" || w === "bucket") return { key: "type", label: NEED_WORDS[w] };
    if (w === "var") return { key: "type", label: `the value of ${out.need.name}` };
    return { key: "Enter", label: "check once you are signed in" };
  }
  if (out.kind === "fix" || out.kind === "failed" || out.kind === "usage") return { key: "Enter", label: "check once it is fixed" };
  if (out.kind === "recovered") return { key: "Enter", label: "finish" };
  return null;
}

/** The action in the words a person reads: "press Enter to run the apply", "type yes to run the apply", "pick where the new state goes". */
export function waitWords(a) {
  if (!a || !a.label) return "";
  if (a.key === "Enter") return `press Enter to ${a.label}`;
  if (a.key === "yes") return `type yes to ${a.label}`;
  return `${a.key} ${a.label}`;
}
