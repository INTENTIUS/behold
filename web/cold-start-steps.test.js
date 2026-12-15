// behold#1273: the cold-start guide's decisions, from fixture data. The DOM half is the smoke test's.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  asideBlocksIn,
  oldBackendSteps,
  ownChange,
  appliedNames,
  unpairedAddresses,
  cannotTellOf,
  appliedChanges,
  setNouns,
  SECRET_ARG,
  engineQuiet,
  applyEffect,
  listingDifferences,
  OVERWRITE_COURSES,
  overwriteText,
  RECORDS_RECOVERY_LINE,
  bucketProblems,
  bucketFixLines,
  dryRunCounts,
  markersFound,
  bucketObjects,
  bucketWords,
  recordsBucketLines,
  COLD_START_STEPS,
  CUT_OFF,
  ENDINGS,
  EXPORT_COMMAND,
  NEVER_CHANGED,
  OLD_STATE_NOTE,
  STATELESS_TERMS,
  WRITE_RUNS,
  graphUrl,
  inOrder,
  doneTarget,
  blockedReads,
  blockedText,
  deploymentQuestion,
  deploymentsOf,
  engineGenerated,
  folderOrder,
  generatedView,
  unreadEffect,
  UPDATE_COURSES,
  valuesFacts,
  strangerItem,
  someoneElses,
  goneAtFirstRead,
  liveValues,
  regionsHint,
  gitBlock,
  gitGate,
  gitView,
  readVariables,
  readsFacts,
  releaseView,
  releaseLines,
  engineApplyLine,
  targetView,
  undoFacts,
  unitKeyOf,
  unitsOf,
  RUN_LABELS,
  advance,
  applyLine,
  approveLine,
  checkFacts,
  cleanupLine,
  closingCount,
  coldPrompt,
  coldStartKey,
  completed,
  createBucketLine,
  diffRequest,
  doneFacts,
  doneIds,
  dryRunView,
  estatePreview,
  failureHelp,
  handPairLine,
  indexCommand,
  initialColdStartState,
  inputProblems,
  isPairsLine,
  listFacts,
  credentialsAccount,
  asksDeployments,
  markerChanges,
  needText,
  openFacts,
  orderBlock,
  orderFacts,
  holdFor,
  chainLabel,
  nextToolShown,
  carriersOf,
  foundGenerated,
  adviceFor,
  auditLine,
  outsideView,
  OUTSIDE_LINE,
  recoveredValues,
  recoveredView,
  SECRET_COURSES,
  oldServiceView,
  OLD_SERVICE_CHECKS,
  ignoresLeft,
  recordFacts,
  IGNORE_COST,
  STOCK_TERRAFORM_WARNING,
  pairFacts,
  planLine,
  planView,
  planQuiet,
  secretUpdates,
  toClassify,
  addressTable,
  stateCountLine,
  ownershipOf,
  ownershipLine,
  ownershipReasons,
  appliedClass,
  COMPUTED_WORDS,
  UNASKED_WORDS,
  diffRequests,
  mergeDiffs,
  restoreColdStart,
  resumeStep,
  runInputs,
  runView,
  serializeColdStart,
  stateFacts,
  statelessFacts,
  stepStatus,
  stepTitle,
  landingStep,
  acceptedChanges,
  unclaimedView,
  generationView,
  GENERATED_SAY,
  GENERATED_FIX,
  everyRunOnly,
  everyRunLine,
  everyRunRanLine,
  plansShowWords,
  planFact,
  planShowsText,
  exitCodeLine,
  platformLine,
  pairedAddressOf,
  chdirLine,
  planSettled,
  keptLiveArgs,
  keptLiveLine,
  wroteOf,
  touchedOf,
  SECRET_UPDATED,
  listingsReading,
  platformMadeLine,
  LISTINGS_SEE,
  providerDecidesLine,
  secretRanLine,
  importsDeleteLine,
  newFilesLeft,
} from "./cold-start-steps.js";

const raw = JSON.parse(readFileSync(new URL("../src/graph-db/__fixtures__/pairing/pairs.jsonl.report.json", import.meta.url), "utf8"));
const dryRun = JSON.parse(readFileSync(new URL("./__fixtures__/cold-start/dry-run.json", import.meta.url), "utf8"));

// GET /api/cold-start for a repository of two folders.
const files = {
  dir: "/work/acme",
  name: "acme",
  roots: [
    { dir: "net", blocks: 6, aws: 6 },
    { dir: "app", blocks: 4, aws: 3 },
  ],
  declared: { blocks: 10, aws: 9, types: ["AWS::EC2::VPC", "AWS::S3::Bucket"], unmapped: ["aws_odd_thing"], regions: ["us-east-1", "eu-west-1"] },
  cloud: true,
  state: false,
  nodes: [],
  truncated: false,
};

const source = (over) => ({ scopeKey: "cloud/aws/123456789012/ab12cd", source: "index", name: "behold-lister", indexVersion: "20261212T100000Z-ab12cd34ef56.json", coverage: { listed: 7, notObserved: 1 }, nodes: 31, edges: 0, observedAt: "o", readAt: "r", ...over });

// The pairing section as /api/graphdb answers it (src/graph-db/pairing.ts).
const section = (root = "net", over = {}) => ({
  file: `${root}/pairs.jsonl`,
  rule: "pairs:pairs.jsonl",
  root,
  reportFile: `${root}/pairs.jsonl.report.json`,
  report: {
    pairing: "v1",
    paired: [{ address: "aws_s3_bucket.assets", type: "aws_s3_bucket", id: "acme-assets-prod", node: "n1", listedType: "AWS::S3::Bucket", nativeId: "acme-assets-prod", on: "import id" }],
    ambiguous: [{ address: "aws_vpc.main", type: "aws_vpc", reason: raw.ambiguous[0].reason, candidates: [{ node: "n2", listedType: "AWS::EC2::VPC", nativeId: "vpc-0abc", id: "vpc-0abc", name: "main", owner: "", line: raw.ambiguous[0].candidates[0].line }] }],
    unmatched: [{ address: "aws_kms_key.data", type: "aws_kms_key", reason: "no rule tells one listed key from another", candidates: [] }],
    unclaimed: [],
    notListed: [{ type: "aws_cloudwatch_log_group", addresses: ["aws_cloudwatch_log_group.app"], reason: "the index version did not list this type" }],
    counts: { paired: 1, ambiguous: 1, unmatched: 1, unclaimed: 0, notListed: 1 },
    ...over,
  },
  pairs: { lines: 1, edges: 1, notInListing: [], noDeclared: [] },
});
const clean = (root) => section(root, { ambiguous: [], unmatched: [], notListed: [], counts: { paired: 1, ambiguous: 0, unmatched: 0, unclaimed: 0, notListed: 0 } });

// GET /api/cold-start/roots.
const root = (dir, over = {}) => ({ dir, blocks: 2, cloud: true, state: false, suggestedEstate: `acme-${dir}`, estateFile: null, initialized: false, cloudBlock: "main.tf", importsFile: false, plan: null, written: [], pairsFile: null, findings: null, dryRun: null, ...over });
const roots = (...rs) => ({ roots: rs });

// GET /api/cold-start/runs.
const runs = (records = {}, over = {}) => ({
  table: [
    { run: "list", effect: "Reads...", again: "Running it again adds a newer listing beside this one; nothing is lost.", slowMs: 180000, timeoutMs: 7200000 },
    { run: "pair", effect: "Matches...", again: "keeps every line you added", slowMs: 120000, timeoutMs: 1800000 },
    { run: "tfplan", effect: "Runs terraform plan...", again: "only reads", slowMs: 180000, timeoutMs: 3600000 },
  ],
  engine: null,
  runs: records,
  active: null,
  ...over,
});

const ticked = () => ({ ...initialColdStartState(), cut: { platform: true, role: true } });

describe("the steps", () => {
  it("are six, in the order the cold start runs, with plain labels", () => {
    expect(COLD_START_STEPS.map((s) => s.id)).toEqual(["open", "list", "check", "pair", "choose", "done"]);
    for (const s of COLD_START_STEPS) expect(`${s.label} ${s.blurb}`).not.toMatch(/choudoufu|terragucci|OpenTofu|\btofu\b|estate/i);
  });

  it("offer two endings, getting the state back first, each saying what it needs and changes", () => {
    expect(ENDINGS.map((e) => [e.id, e.label])).toEqual([
      ["state", "Get my state back"],
      ["stateless", "Move to a new backend"],
    ]);
    expect(ENDINGS[0].text).toMatch(/Your resources stay as they are/);
    expect(ENDINGS[0].needs).not.toMatch(/tag|records bucket/);
    expect(ENDINGS[1].text).toMatch(/tofu-estate and tofu-address/);
    expect(ENDINGS[1].needs).toMatch(/Permission to tag/);
    expect(ENDINGS[1].needs).toMatch(/records bucket/);
    for (const e of ENDINGS) expect(`${e.label} ${e.text} ${e.needs} ${e.changes}`).not.toMatch(/choudoufu|terragucci|OpenTofu/i);
  });
});

describe("step 1, open", () => {
  it("counts the folders and the declared resources, and says when there is none", () => {
    expect(openFacts(files)).toMatchObject({ roots: 2, blocks: 10, line: "2 folders, 10 resources declared", open: [] });
    expect(openFacts({ roots: [], declared: { blocks: 0 } }).open).toHaveLength(1);
  });

  it("is done once there are folders: the old service's cut-off is asked once, before the first apply", () => {
    expect(completed({ files }, "open", initialColdStartState())).toBe(true);
    expect(completed({ files: { roots: [] } }, "open", initialColdStartState())).toBe(false);
  });
});

describe("step 2, list", () => {
  it("is behold index aws with the account and the regions the repository declares", () => {
    expect(indexCommand({ account: "123456789012" }, files, null)).toBe("npx @intentius/behold index aws --account 123456789012 --regions us-east-1,eu-west-1");
    expect(indexCommand({ account: "12" }, files, null)).toBe("npx @intentius/behold index aws --account <id> --regions us-east-1,eu-west-1");
  });

  it("shows the listed count beside the declared one, and the declared types it does not cover", () => {
    expect(listFacts({}, files, null).line).toBe("nothing listed yet; 10 resources declared");
    expect(listFacts({}, files, { sources: [source()] }).open.some((t) => /aws_odd_thing/.test(t))).toBe(false);
    const f = listFacts({}, files, { sources: [source()] }, true);
    expect(f.line).toBe("31 resources listed beside 10 declared");
    expect(f.open[0]).toMatch(/^aws_odd_thing is declared/);
    expect(f.open[0]).toMatch(/in the Match step\.$/);
    // Every resource of the type paired all the same (by configuration): recovered, nothing to match by hand.
    const paired = listFacts({}, files, { sources: [source()], pairing: [{ root: "net", report: { paired: [{ address: "aws_odd_thing.a" }, { address: 'module.m["x"].aws_odd_thing.b' }] } }] }, true);
    expect(paired.open.some((t) => /aws_odd_thing/.test(t))).toBe(false);
    // One of them still open: the type stays.
    const open = listFacts({}, files, { sources: [source()], pairing: [{ root: "net", report: { paired: [{ address: "aws_odd_thing.a" }], unmatched: [{ address: "aws_odd_thing.c" }] } }] }, true);
    expect(open.open[0]).toMatch(/^aws_odd_thing is declared/);
  });

  it("sends the account and regions as the line shows them", () => {
    expect(runInputs({ inputs: { account: "", regions: "" } }, files, { sources: [source()] })).toMatchObject({ account: "123456789012", regions: "us-east-1,eu-west-1", stateWhere: "s3", stateRegion: "us-east-1" });
  });
});

describe("step 3, check", () => {
  it("lists each folder's findings with the file, the line and the fix", () => {
    const f = checkFacts({}, { roots: roots(root("net", { findings: [{ kind: "remote_state", file: "main.tf", line: 12, message: "reads another workspace's outputs" }] }), root("app", { findings: [] })) });
    expect(f.readyRoots).toBe(1);
    expect(f.open).toEqual(["net/main.tf:12: reads another workspace's outputs. Pass the values it reads as variables."]);
    expect(needText({ kind: "x", file: "a.tf", message: "m", replacement: "var.x" })).toBe("a.tf: m. Replace it with: var.x");
  });

  it("is done when every folder was checked and asks nothing", () => {
    expect(completed({ roots: roots(root("net", { findings: [] }), root("app")) }, "check", {})).toBe(false);
    expect(completed({ roots: roots(root("net", { findings: [] }), root("app", { findings: [] })) }, "check", {})).toBe(true);
  });
});

describe("step 4, pair", () => {
  const facts = { roots: roots(root("net", { pairsFile: { lines: 3 } }), root("app", { pairsFile: { lines: 1 } })), graph: { pairing: [section("net"), clean("app")] } };

  it("counts each folder's open matches, and is ready when none is left or the rest is left out knowingly", () => {
    const p = pairFacts(initialColdStartState(), facts);
    // A declared address with no pairs line is open too: the type the listing did not cover counts.
    expect(p.rows.map((r) => [r.dir, r.open, r.ready])).toEqual([
      ["net", 3, false],
      ["app", 0, true],
    ]);
    expect(p.rows[0].unpaired).toEqual(["aws_cloudwatch_log_group.app"]);
    expect(p.open).toEqual(expect.arrayContaining([expect.stringMatching(/^net: 1 resource matches several live ones/), expect.stringMatching(/^net: 1 resource matches nothing listed/)]));
    const left = pairFacts({ ...initialColdStartState(), leftOut: { net: true } }, facts);
    expect(left.rows[0].ready).toBe(true);
    expect(completed(facts, "pair", { ...initialColdStartState(), leftOut: { net: true } })).toBe(true);
  });

  it("a folder that reads another folder's state waits on it with its open matches, asks nothing, and is matched again once that state is back", () => {
    const read = [{ kind: "terraform_remote_state", address: "data.terraform_remote_state.platform", name: "platform", file: "remote.tf", line: 1, backend: "remote", key: "", outputs: ["namespaces"], upstream: "platform" }];
    const noChanges = { noChanges: true, applied: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] };
    const two = (over = {}) => ({
      roots: roots(root("platform", { pairsFile: { lines: 1 }, ...(over.platform || {}) }), root("orders", { pairsFile: { lines: 1 }, reads: read, ...(over.orders || {}) })),
      graph: { pairing: [clean("platform"), section("orders")] },
      runs: { runs: { "pair@orders": { state: "succeeded", endedAt: "2026-12-12T10:00:00Z" } } },
    });
    const st = { ...initialColdStartState(), choice: "state", inputs: { ...initialColdStartState().inputs, stateWhere: "local" } };
    const before = pairFacts(st, two());
    expect(before.rows.find((r) => r.dir === "orders")).toMatchObject({ open: 3, waiting: ["platform"], rematch: "", ready: true });
    expect(before.open).toEqual(["orders: waiting on platform. Its open matches are matched again once that state is back."]);
    expect(completed(two(), "pair", st)).toBe(true);
    // Back and the read pointed at it: matched again, after the upstream's plan.
    const pointed = { platform: { plan: noChanges, planAt: "2026-12-12T11:00:00Z" }, orders: { reads: read.map((r) => ({ ...r, backend: "local" })) } };
    const after = pairFacts(st, two(pointed));
    expect(after.rows.find((r) => r.dir === "orders")).toMatchObject({ waiting: [], rematch: "platform", ready: false });
    expect(after.open).toContain("orders: the state of platform is back. Match it again.");
    // Matched since: its open matches are asked as any other.
    const rematched = two(pointed);
    rematched.runs.runs["pair@orders"].endedAt = "2026-12-12T12:00:00Z";
    expect(pairFacts(st, rematched).rows.find((r) => r.dir === "orders")).toMatchObject({ rematch: "", ready: false });
    // A folder that reads nothing in this repository never waits.
    expect(pairFacts(st, { ...two(), roots: roots(root("orders", { pairsFile: { lines: 1 } })) }).rows[0]).toMatchObject({ waiting: [], ready: false });
  });

  it("asks for a new match when lines were taken out of the pairs file since the match", () => {
    const report = { counts: { paired: 2 }, paired: [{ address: "a.x" }, { address: "a.y" }], kept: [{ address: "a.z" }] };
    const one = (lines) => pairFacts(initialColdStartState(), { roots: roots(root("app", { pairsFile: { lines } })), graph: { pairing: [{ file: "app/pairs.jsonl", root: "app", report }] } });
    expect(one(3).rows[0]).toMatchObject({ stale: false, ready: true });
    expect(one(2).rows[0]).toMatchObject({ stale: true, ready: false });
    expect(one(2).open).toContain("app: its pairs file has fewer matches than when it was matched. Match it again.");
  });

  it("gives each candidate as the pairs v1 line its button adds", () => {
    const p = pairFacts(initialColdStartState(), facts);
    const line = p.rows[0].groups.flatMap((g) => g.items).flatMap((i) => i.candidates || []).find((c) => c.line).line;
    expect(isPairsLine(line)).toBe(true);
    expect(isPairsLine(handPairLine("aws_kms_key.data", "1234abcd"))).toBe(true);
    expect(handPairLine("aws_kms_key.data", "")).toBeUndefined();
    expect(isPairsLine('{"address":"a"}')).toBe(false);
    expect(isPairsLine('{"address":"a.b","id":"x","from":"config"}')).toBe(true);
  });
});

describe("step 5, get my state back", () => {
  it("reads terraform plan: imports only is ready to apply, an add sends the person back to pair, no changes is done", () => {
    expect(planView({ noChanges: false, import: 4, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] })).toMatchObject({ ready: true, applied: false, line: "4 to import, 0 to add, 0 to change, 0 to destroy", todo: [] });
    const add = planView({ noChanges: false, import: 3, add: 1, change: 0, destroy: 0, creates: ["aws_s3_bucket.site"], destroys: [], replaces: [] });
    expect(add.ready).toBe(false);
    expect(add.todo[0]).toMatch(/aws_s3_bucket\.site.*Match it in step 4/);
    expect(planView({ noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] })).toMatchObject({ ready: true, applied: true });
    const read = { imports: 2, creates: [], updates: [{ address: "aws_sns_topic_subscription.q", attrs: ["endpoint_auto_confirms"], unread: ["endpoint_auto_confirms"] }, { address: "aws_sqs_queue.q", attrs: ["delay_seconds"] }], deletes: [], replaces: [], generated: [] };
    const texts = planView({ noChanges: false }, { read }).updates.map((u) => u.text);
    expect(texts[0]).toBe("aws_sns_topic_subscription.q: endpoint_auto_confirms is set to the code's value.");
    expect(texts[1]).toBe("aws_sqs_queue.q: delay_seconds");
    // A replace counts in "to add", and is said on its own line: the create count names only the creates.
    const mixed = planView({ noChanges: false }, { read: { imports: 1, creates: ["aws_s3_bucket.u"], updates: [], deletes: [], replaces: ["aws_s3_bucket_public_access_block.u"], generated: [] } });
    expect(mixed.todo[0]).toMatch(/^1 to add \(aws_s3_bucket\.u\)/);
    expect(planView({ noChanges: false, import: 1, add: 0, change: 0, destroy: 1, creates: [], destroys: ["aws_x.y"], replaces: [] }).todo[0]).toMatch(/apply only at 0 to destroy/);
  });

  it("gives the apply line only for the person, and the line that removes what is no longer needed once the state is back", () => {
    expect(applyLine("net")).toBe("cd net && terraform apply");
    expect(applyLine(".")).toBe("terraform apply");
    const s = stateFacts({}, { roots: roots(root("net", { cloudBlock: null, plan: { noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] }, written: ["imports.tf", "pairs.jsonl", "pairs.jsonl.report.json"] })) });
    expect(s.rows[0]).toMatchObject({ done: true, cleanup: "cd net && rm imports.tf pairs.jsonl pairs.jsonl.report.json" });
    expect(cleanupLine("net", [])).toBe("");
    expect(completed({ roots: roots(root("net", { plan: { noChanges: true, creates: [], destroys: [], replaces: [] } })) }, "choose", { choice: "state" })).toBe(true);
  });

  it("asks for no records bucket and writes no tag", () => {
    const text = JSON.stringify(stateFacts({}, { roots: roots(root("net")) }));
    expect(text).not.toMatch(/-approve|tofu-estate|records bucket/);
  });
});

describe("step 5, run without a state", () => {
  const facts = (over = {}) => ({ files, graph: { sources: [source()] }, runs: runs({}, { engine: { path: "/u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu", command: "/u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu", from: "installed" } }), roots: roots(root("net", { estateFile: { text: 'estate = "acme-net"', estate: "acme-net" }, dryRun: dryRun }), root("app")), ...over });

  it("says in one sentence where the tool was put, and prints its real name in every line", () => {
    const s = statelessFacts(ticked(), facts());
    expect(s.engine).toBe("behold put the tool that marks your resources at /u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu.");
    expect(s.rows[0].approveLine).toBe("cd net && /u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu live-import -ids=pairs.jsonl -approve");
    expect(approveLine(".", null)).toBe("choudoufu live-import -ids=pairs.jsonl -approve");
    expect(planLine("app", null)).toBe("cd app && choudoufu plan");
  });

  it("refuses two folders the same name, and shows the file before writing it", () => {
    const s = statelessFacts({ ...ticked(), estates: { app: "acme-net" } }, facts());
    expect(s.rows[1].nameProblem).toMatch(/^net has the same name/);
    expect(s.rows[1].fileText).toContain('estate = "acme-net"');
    expect(s.rows[1].fileText).toContain('record_store "s3"');
  });

  it("reads the dry run: not ready while it would create, with what to do for each", () => {
    const d = dryRunView(dryRun);
    expect(d.ready).toBe(false);
    expect(d.todo.join("\n")).toMatch(/would create/);
    expect(dryRunView({ bar_holds: true, counts: { would_write: 4 }, entries: [], plan: { creates: [], deletes: [], replaces: [] } })).toMatchObject({ ready: true, line: "ready with 0 to add and 0 to destroy: 4 to tag" });
  });

  it("states the dry run's counts in the engine's own terms", () => {
    // The engine's summary for this folder read "13 pair(s): ... 7 to tag, 6 found by configuration, 0 record-carried (0 with a record to write)".
    const doc = { bar_holds: true, counts: { pairs: 13, refused: 0, missing: 0, would_write: 7, found_by_configuration: 6, record_carried: 0, would_record: 0, not_written: 0 }, entries: [], plan: { creates: [], deletes: [], replaces: [] } };
    expect(dryRunView(doc).line).toBe("ready with 0 to add and 0 to destroy: 7 to tag, 6 found by configuration");
    expect(dryRunView(doc).line).not.toMatch(/record/);
    expect(dryRunCounts({ counts: { would_write: 2, found_by_configuration: 0, record_carried: 3, would_record: 1, not_written: 1 } })).toBe("2 to tag, 3 record-carried (1 with a record to write), 1 not written");
    expect(dryRunCounts({ entries: [{ carrier: "tags", status: "VERIFIED" }, { carrier: "configuration", status: "UNTAGGABLE" }] })).toBe("1 to tag, 1 found by configuration");
  });

  it("gives the way back as the release: a dry run behold may run, and the line that removes for the person", () => {
    const s = statelessFacts(ticked(), facts());
    expect(s.rows[0].releaseLines).toEqual({ dry: "cd net && /u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu live-release", approve: "cd net && /u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu live-release -approve" });
    const homed = statelessFacts(ticked(), facts({ roots: roots(root("net", { estateFile: { text: 'estate = "acme-net"', estate: "acme-net" }, engineHome: "/c/units/net/_/engine-home" })) }));
    expect(homed.rows[0].releaseLines.approve).toBe("cd net && CHOUDOUFU_DATA_HOME=/c/units/net/_/engine-home /u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu live-release -approve");
    expect(JSON.stringify(s)).not.toMatch(/aws s3 rm|untag-resources/);
    expect(releaseView({ live_release: "v1", resources: [{ address: "aws_vpc.main" }], records: { objects: [{ key: "k" }, { key: "l" }] }, unread: [] }).line).toBe("It would remove the tags from 1 resource and 2 records. Every other tag stays.");
  });

  it("knows a folder is done when the second listing shows its tag", () => {
    const diff = { diff: { nodes: {} }, tagChanges: [{ key: "n1", added: [{ tag: "tofu-estate", after: "acme-net" }], removed: [], changed: [] }] };
    const s = statelessFacts(ticked(), facts({ diff }));
    expect(s.rows.map((r) => r.done)).toEqual([true, false]);
  });

  it("prints the line that writes with the data home its dry run used, quoted when it needs to be", () => {
    const at = (engineHome) => statelessFacts(ticked(), facts({ roots: roots(root("net", { estateFile: { text: 'estate = "acme-net"', estate: "acme-net" }, engineHome })) })).rows[0].approveLine;
    expect(at("/c/cold-start/k/units/net/_/engine-home")).toBe("cd net && CHOUDOUFU_DATA_HOME=/c/cold-start/k/units/net/_/engine-home /u/.local/share/behold/engine/choudoufu-0.35.0/choudoufu live-import -ids=pairs.jsonl -approve");
    expect(at("/Users/a b/Caches/units/net/_/engine-home")).toContain("CHOUDOUFU_DATA_HOME='/Users/a b/Caches/units/net/_/engine-home' ");
  });

  it("knows a folder is done when the engine's release dry run after its dry run finds its markers, where the listing shows no tags", () => {
    const t = (m) => `2026-12-12T10:${String(m).padStart(2, "0")}:00Z`;
    const rec = (run, start, end, state = "succeeded") => ({ run, runId: run, line: "l", cwd: "/p", startedAt: t(start), endedAt: t(end), state, bytes: 0 });
    const release = { live_release: "v1", resources: [{ address: "aws_iam_role.a" }], records: { objects: [{ key: "k" }] }, unread: [] };
    const none = { live_release: "v1", resources: [], records: { objects: [] }, unread: [] };
    const engine = { engine: { path: "/e", command: "/e", from: "installed" } };
    const with_ = (records, doc) => statelessFacts(ticked(), facts({ runs: runs(records, engine), roots: roots(root("net", { estateFile: { text: 'estate = "acme-net"', estate: "acme-net" }, dryRun, release: doc }), root("app")) }));
    const after = { "dryrun@net": rec("dryrun", 0, 1), "releasedry@net": rec("releasedry", 5, 6) };
    expect(with_(after, release).rows.map((r) => r.done)).toEqual([true, false]);
    expect(with_(after, release).rows[0].marked).toBe(1);
    // No markers yet: the write has not happened.
    expect(with_(after, none).rows[0].done).toBe(false);
    // A release dry run from before the dry run cannot have seen the write.
    expect(with_({ "dryrun@net": rec("dryrun", 5, 6), "releasedry@net": rec("releasedry", 0, 1) }, release).rows[0].done).toBe(false);
    expect(markersFound(runs({ "dryrun@net": rec("dryrun", 0, 1), "releasedry@net": rec("releasedry", 5, 6, "failed") }), { key: "net" }, release)).toBeNull();
    expect(markersFound(runs(after), { key: "net" }, release)).toEqual({ resources: 1, records: 1, outputs: 0, objects: 1 });
  });

  it("counts the records the engine wrote for the estate, the outputs it published apart, and its hints nowhere", () => {
    const keys = ["tofu-hints/e/guided", "tofu-outputs/e/YQ", "tofu-outputs/e/Yg", "tofu-records/e/t/YQ", "tofu-records/e/t/Yg", "tofu-records/e/u/Yw"];
    const doc = { live_release: "v1", resources: [], records: { prefixes: ["tofu-records/e/", "tofu-outputs/e/", "tofu-hints/e/"], objects: keys.map((key) => ({ key })) }, unread: [] };
    expect(bucketObjects(doc)).toEqual({ records: 3, outputs: 2, objects: 6 });
    expect(releaseView(doc)).toMatchObject({ records: 3, outputs: 2, objects: 6 });
    expect(bucketWords(27, 15)).toBe("27 records and 15 published outputs");
    expect(bucketWords(1)).toBe("1 record");
  });

  it("prints every line that makes a records bucket the tool takes, and reads the tool's bucket check", () => {
    const lines = recordsBucketLines("acme-records", "us-east-2");
    expect(lines).toEqual([
      "aws s3api create-bucket --bucket acme-records --region us-east-2 --create-bucket-configuration LocationConstraint=us-east-2",
      "aws s3api put-bucket-versioning --bucket acme-records --region us-east-2 --versioning-configuration Status=Enabled",
      `aws s3api put-bucket-lifecycle-configuration --bucket acme-records --region us-east-2 --lifecycle-configuration '{"Rules":[{"ID":"records-recovery-window","Status":"Enabled","Filter":{"Prefix":""},"NoncurrentVersionExpiration":{"NoncurrentDays":30}}]}'`,
      "aws s3api put-public-access-block --bucket acme-records --region us-east-2 --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true",
    ]);
    expect(RECORDS_RECOVERY_LINE).toMatch(/^The 30 days in the lifecycle rule are the recovery window/);
    const failing = { run: "bucket", state: "succeeded", bucketCheck: { correct: false, failing: [{ setting: "lifecycle", found: "the bucket has no lifecycle configuration" }] } };
    expect(bucketProblems(failing)).toEqual(["lifecycle: the bucket has no lifecycle configuration."]);
    expect(bucketProblems({ ...failing, bucketCheck: { correct: true, failing: [] } })).toEqual([]);
    const s = statelessFacts({ ...ticked(), inputs: { ...ticked().inputs, bucket: "acme-records", bucketRegion: "us-east-2" } }, facts({ runs: runs({ bucket: failing }, { engine: { path: "/e", command: "/e", from: "installed" } }) }));
    expect(s.bucketDone).toBe(false);
    expect(s.bucketLines).toHaveLength(4);
  });

  it("names the line for each setting the bucket lacks, and never the one that makes it", () => {
    const check = (...settings) => ({ run: "bucket", state: "succeeded", bucketCheck: { correct: false, failing: settings.map((setting) => ({ setting, found: "x" })) } });
    const lines = recordsBucketLines("acme-records", "us-east-2");
    expect(bucketFixLines(check("lifecycle"), "acme-records", "us-east-2")).toEqual([lines[2]]);
    expect(bucketFixLines(check("public_access_block", "versioning"), "acme-records", "us-east-2")).toEqual([lines[1], lines[3]]);
    expect(bucketFixLines(check("something_new"), "acme-records", "us-east-2")).toEqual(lines.slice(1));
  });
});

describe("a run's state and its one next action", () => {
  const entry = { run: "list", again: "again", slowMs: 60000, timeoutMs: 600000 };
  const at = Date.parse("2026-12-12T10:00:00Z");
  const r = (over) => ({ run: "list", runId: "x", line: "l", cwd: "/p", startedAt: "2026-12-12T10:00:00Z", state: "running", bytes: 0, ...over });

  it("not started: checking, then the first failing check's fix, then ready", () => {
    expect(runView("list", entry, null, null, "", at).action.kind).toBe("wait");
    expect(runView("list", entry, null, { checks: [{ key: "value:account", status: "fail", text: "Type it", field: "account" }] }, "", at).action).toEqual({ kind: "fix", field: "account", label: "Correct it above" });
    expect(runView("pair", entry, null, { checks: [{ key: "tool", status: "fail", text: "not here", run: "install" }] }, "", at).action).toMatchObject({ kind: "run", run: "install" });
    expect(runView("list", entry, null, { checks: [{ key: "busy", status: "fail", text: "busy" }] }, "", at).action.kind).toBe("wait");
    expect(runView("list", entry, null, { checks: [{ key: "x", status: "fail", text: "no npx", fix: "Install Node.js" }] }, "", at).action.kind).toBe("recheck");
    expect(runView("list", entry, null, { checks: [{ key: "account", status: "warn", text: "could not confirm" }] }, "", at)).toMatchObject({ status: "ready", headline: "could not confirm", action: { kind: "start", label: RUN_LABELS.list } });
  });

  it("out of order: names the step that comes first and goes there", () => {
    const v = runView("check", entry, null, { checks: [] }, "Step 2 comes first: list the account.", at);
    expect(v).toMatchObject({ status: "blocked", action: { kind: "go", step: 1, label: "Go to step 2" } });
    expect(orderBlock("list", ticked(), { files })).toBe("");
    expect(orderBlock("tfplan", ticked(), { files, graph: { sources: [source()] }, roots: roots(root("net")) })).toMatch(/^Step 3 comes first/);
  });

  it("running: cancel, and after the slow mark it says why that is normal", () => {
    expect(runView("list", entry, r({}), null, "", at + 5000)).toMatchObject({ status: "running", headline: "Running for 5 seconds.", detail: "", action: { kind: "cancel" } });
    expect(runView("list", entry, r({}), null, "", at + 5 * 60000).detail).toMatch(/A big account takes many minutes/);
  });

  it("succeeded, failed, cancelled, interrupted and timed out: one action each", () => {
    expect(runView("list", entry, r({ state: "succeeded", endedAt: "2026-12-12T10:01:00Z" }), null, "", at, { kind: "next", step: 2, label: "Go on" }).action).toEqual({ kind: "next", step: 2, label: "Go on" });
    expect(runView("list", entry, r({ state: "failed", exit: 1, tail: ["boom"] }), null, "", at)).toMatchObject({ status: "failed", tail: ["boom"], action: { kind: "retry" } });
    expect(runView("list", entry, r({ state: "cancelled" }), null, "", at).action.kind).toBe("retry");
    expect(runView("list", entry, r({ state: "interrupted" }), null, "", at)).toMatchObject({ headline: "behold stopped while this ran. The run stopped with it.", action: { kind: "retry" } });
    expect(runView("list", entry, r({ state: "timed-out" }), null, "", at)).toMatchObject({ headline: "Stopped after 10 minutes without finishing.", action: { kind: "retry" } });
  });

  it("says a configuration error at terraform init as the code's, and a download failure as the network's", () => {
    const code = failureHelp("tfinit", { tail: ["Initializing the backend...", "Error: Terraform encountered problems during initialisation, including problems", "with the configuration, described below.", "Terraform can determine which modules and providers need to be installed.", "Error: Unsupported block type", "  on terraform.tf line 4, in terraform:", "   4:   encryption {", 'Blocks of type "encryption" are not expected here.'] });
    expect(code.what).toBe("terraform init stopped on the code: Error: Unsupported block type (terraform.tf:4)");
    expect(`${code.what} ${code.fix}`).not.toMatch(/internet|downloaded|module source/);
    expect(failureHelp("tfinit", { tail: ["Error: Unsupported argument", "  on main.tf line 12, in resource \"aws_vpc\" \"main\":"] }).what).toBe("terraform init stopped on the code: Error: Unsupported argument (main.tf:12)");
    expect(failureHelp("tfinit", { tail: ["Error: Invalid provider configuration", "  on main.tf line 2:"] }).what).toBe("terraform init stopped on the code: Error: Invalid provider configuration (main.tf:2)");
    for (const net of ["Error: Failed to query available provider packages", "could not connect to registry.terraform.io: dial tcp: i/o timeout", "Error: Failed to download module"]) {
      expect(failureHelp("tfinit", { tail: [net] }).what).toBe("The folder's providers or modules could not be downloaded.");
    }
    // The words "providers" and "modules" in terraform's own preface are not a download.
    expect(failureHelp("tfinit", { tail: ["Terraform can determine which modules and providers need to be installed."] }).what).toMatch(/stopped with/);
  });

  it("explains a failure in plain words from the tool's own lines", () => {
    expect(failureHelp("list", { tail: ["ExpiredToken: The security token included in the request is expired"] }).what).toMatch(/expired/);
    expect(failureHelp("pair", { startError: "spawn choudoufu ENOENT" }).action).toMatchObject({ kind: "run", run: "install" });
    expect(failureHelp("tfinit", { startError: "spawn terraform ENOENT" }).fix).toMatch(/Install terraform/);
    // A .terraform still set up for the hosted platform: init would move the state from there.
    const migrate = failureHelp("tfinit", { tail: ["Error: Migrating state from HCP Terraform or Terraform Enterprise to another backend is not yet implemented.", "Please use the API to do this: https://app.terraform.io"] });
    expect(migrate.what).toBe("terraform init tried to move the state from the hosted platform. That needs the access you lost.");
    expect(migrate.fix).toBe("Run terraform init -reconfigure in this folder. It sets up the new place for the state and leaves the old one alone.");
    expect(failureHelp("tfinit", { tail: ['Error: Backend configuration changed', 'A change in the backend configuration has been detected, which may require migrating existing state.', 'If you wish to attempt automatic migration of the state, use "terraform init -migrate-state".', 'Error: 403 Forbidden'] }).what).toMatch(/move the state/);
    const bucket = failureHelp("bucket", { tail: ["NoSuchBucket: The specified bucket does not exist"] }, { bucket: "acme-records", bucketRegion: "eu-west-1" });
    expect(bucket.line).toBe("aws s3api create-bucket --bucket acme-records --region eu-west-1 --create-bucket-configuration LocationConstraint=eu-west-1");
    expect(failureHelp("pair", { tail: ["no account listing in /store"] }).action).toMatchObject({ kind: "go", step: 1 });
    expect(failureHelp("imports", { tail: ["flag provided but not defined: -imports-out"] }).action).toMatchObject({ kind: "run", run: "install" });
    expect(failureHelp("check", { exit: 2, tail: ["something else"] })).toMatchObject({ what: "It stopped with exit 2.", action: { kind: "retry" } });
    expect(createBucketLine("b", "us-east-1")).toBe("aws s3api create-bucket --bucket b --region us-east-1");
  });
});

describe("step 6, done", () => {
  it("for the state ending: an empty diff is the point, nothing in the cloud changed", () => {
    const d = doneFacts({ choice: "state" }, { diff: { diff: { unchanged: true, nodes: {} }, tagChanges: [] }, roots: roots(root("net")) });
    expect(d.line).toBe("Nothing in your account changed.");
  });

  it("never says the cloud is as it was when an apply changed something: a secret overwritten first", () => {
    const applied = root("net", { plan: { noChanges: true, creates: [], destroys: [], replaces: [] } });
    const guide = { accepted: { net: { at: "t", changes: [{ address: "aws_sqs_queue.q", attributes: ["delay_seconds"], kind: "real" }, { address: "aws_ssm_parameter.k", attributes: ["value"], kind: "overwrite" }] } } };
    const d = doneFacts({ choice: "state" }, { diff: { diff: { unchanged: true, nodes: {} }, tagChanges: [] }, roots: roots(applied), guide });
    expect(d.line).toBe("The second listing shows no change beyond the applies. The applies changed 2 resources. Secret value overwritten: aws_ssm_parameter.k (value). Changed in place: aws_sqs_queue.q (delay_seconds).");
    expect(d.line).not.toMatch(/as it was/);
  });

  it("hands the diff's drawing to the page, for either ending", () => {
    const draw = { nodes: [{ key: "a", change: "tags-changed", label: "a" }], edges: [] };
    expect(doneFacts({ choice: "state" }, { diff: { diff: { nodes: {} }, tagChanges: [], draw }, roots: roots(root("net")) }).draw).toBe(draw);
    expect(doneFacts({ choice: "stateless" }, { diff: { diff: { nodes: {} }, tagChanges: [], draw }, roots: roots(), files: { nodes: [] }, graph: {} }).draw).toBe(draw);
  });

  it("for the stateless ending: the tags gained, the count and the plan lines", () => {
    const diff = {
      diff: { nodes: { added: [], removed: [], changed: [{ key: "a" }] } },
      tagChanges: [
        { key: "a", added: [{ tag: "tofu-estate", after: "acme" }, { tag: "tofu-address", after: "aws_vpc.main" }], removed: [], changed: [] },
        { key: "c", added: [{ tag: "Name", after: "x" }], removed: [], changed: [] },
      ],
    };
    expect(markerChanges(diff)).toMatchObject({ gained: 1, unchanged: false, line: "1 resource gained tags between the first listing and the last" });
    expect(markerChanges(diff).gainedKeys).toEqual([{ key: "a", tags: ["tofu-estate=acme", "tofu-address=aws_vpc.main"] }]);
    const d = doneFacts({ choice: "stateless" }, { diff, roots: roots(root("net")), runs: null, files: { nodes: [] }, graph: {} });
    expect(d.plans).toEqual([{ dir: "net", key: "net", line: "cd net && choudoufu plan" }]);
  });

  it("compares the listing step 2 wrote with the newest", () => {
    const r = runs({ list: { state: "succeeded", result: { version: "v1.json", scopeKey: "cloud/aws/1/x" } }, relist: { state: "succeeded", result: { version: "v2.json", scopeKey: "cloud/aws/1/x" } } });
    expect(diffRequest(r, null)).toEqual({ scope: "cloud/aws/1/x", from: "v1.json", to: "v2.json" });
    expect(diffRequest(runs(), null)).toBeNull();
    // Another provider family's listings are keyed by family: the comparison reads them the same way.
    const k = { runs: { "list:kubernetes": { state: "succeeded", result: { scopeKey: "cloud/kubernetes/kind-qfl/d", version: "a.json" } }, "relist:kubernetes": { state: "succeeded", result: { scopeKey: "cloud/kubernetes/kind-qfl/d", version: "b.json" } } } };
    expect(diffRequest(k, null)).toEqual({ scope: "cloud/kubernetes/kind-qfl/d", from: "a.json", to: "b.json" });
  });

  it("closes with owned of declared, each left out with its reason", () => {
    const nodes = [...Array.from({ length: 8 }, (_, i) => ({ address: `aws_thing.t${i}`, root: "net", ownership: "bound" })), { address: "aws_vpc.main", root: "net", ownership: "unowned" }, { address: "aws_cloudwatch_log_group.app", root: "net", ownership: "unowned" }];
    const count = closingCount(nodes, [section()]);
    expect(count).toMatchObject({ declared: 10, owned: 8, line: "8 of 10 declared resources tagged, 2 left out" });
    expect(count.leftOut[0].reason).toBe(`${raw.ambiguous[0].reason} (1 candidate)`);
    expect(EXPORT_COMMAND).toBe("npx @intentius/behold export --cold-start");
  });
});

describe("where the guide stands", () => {
  it("marks steps done from what behold reads, reopens at the first not done, and moves on by itself", () => {
    const state = ticked();
    const facts = { files, graph: { sources: [source()] }, roots: roots(root("net"), root("app")) };
    expect(doneIds(state, facts)).toEqual(["open", "list"]);
    expect(resumeStep(state, facts)).toBe(2);
    expect(stepStatus({ ...state, step: 2 }, facts, 2)).toBe("current");
    expect(advance(null, { ...state, step: 1 }, facts)).toBeNull();
    expect(advance(["open"], { ...state, step: 1 }, facts)).toMatchObject({ step: 2, message: expect.stringMatching(/^Step 2 is done/) });
  });

  it("offers itself for a repository whose state is on the hosted platform, unless dismissed or on", () => {
    expect(coldPrompt(files).show).toBe(true);
    expect(coldPrompt(files, { dismissed: true }).show).toBe(false);
    expect(coldPrompt({ ...files, state: true }).show).toBe(false);
  });
});

describe("kept per project", () => {
  it("round-trips the switch, the step, the choice, what was typed, the names, the left-out ticks and the cut-off ticks", () => {
    const s = { ...ticked(), step: 4, choice: "state", estates: { net: "acme-net" }, leftOut: { app: true } };
    s.inputs.stateBucket = "acme-state";
    const back = restoreColdStart(serializeColdStart(true, s, true));
    expect(back).toEqual({ on: true, dismissed: true, state: s });
    expect(coldStartKey("/w")).toBe("behold.coldStart:/w");
  });

  it("restores off, at step one with nothing typed, from anything it cannot read", () => {
    expect(restoreColdStart("nope")).toEqual({ on: false, dismissed: false, state: initialColdStartState() });
    expect(restoreColdStart('{"step":99,"choice":"approve","estates":[1]}').state).toEqual(initialColdStartState());
  });

  it("names a bad value by field", () => {
    expect(inputProblems({ account: "1", stateRegion: "x" }, { net: "Bad" })).toEqual({ account: expect.any(String), stateRegion: expect.any(String), "estate:net": expect.any(String) });
  });
});

describe("git, before the first write", () => {
  it("has one state per case, each saying what to do, and goes on when ticked", () => {
    expect(gitGate(null, {})).toMatchObject({ status: "unknown", ok: false });
    const noRepo = gitGate({ repo: false, branch: "", changes: [] }, {});
    expect(noRepo).toMatchObject({ status: "no-repo", ok: false, text: expect.stringMatching(/outside git\. An undo of the guide's writes will be hard/) });
    const dirty = gitGate({ repo: true, branch: "main", changes: [{ status: "M", file: "net/main.tf" }, { status: "??", file: "net/pairs.jsonl" }] }, {});
    expect(dirty).toMatchObject({ status: "dirty", ok: false, files: ["net/main.tf"], lines: ['git add -A && git commit -m "Before the cold start"', "git switch -c cold-start"] });
    expect(gitGate({ repo: true, branch: "main", changes: [{ status: "M", file: "net/main.tf" }] }, { gitAck: true })).toMatchObject({ status: "acked", ok: true });
    expect(gitGate({ repo: true, branch: "main", changes: [] }, {})).toMatchObject({ status: "clean", ok: true, lines: ["git switch -c cold-start"] });
    expect(gitGate({ repo: true, branch: "cold-start", changes: [] }, {}).lines).toEqual([]);
    // A file the guide wrote is not someone's uncommitted work.
    expect(gitGate({ repo: true, branch: "x", changes: [{ status: "M", file: "net/main.tf" }] }, {}, [{ file: "net/main.tf", how: "edited", by: "the backend edit" }]).status).toBe("clean");
  });

  it("holds a write run, and only a write run, with one next action", () => {
    const dirty = gitGate({ repo: true, branch: "main", changes: [{ status: "M", file: "a.tf" }] }, {});
    const ready = { status: "ready", headline: "Ready.", action: { kind: "start" } };
    expect(gitView(ready, dirty, "pair")).toMatchObject({ status: "git", action: { kind: "recheck", label: "Check again" }, lines: dirty.lines });
    expect(gitView(ready, dirty, "check")).toBe(ready);
    expect(gitView({ status: "done" }, dirty, "pair").status).toBe("done");
    expect(gitBlock("imports", gitGate({ repo: true, branch: "x", changes: [] }, {}))).toBe("");
    expect(WRITE_RUNS).toEqual(["logpairs", "pair", "imports", "pairimports", "tfinit"]);
    expect(NEVER_CHANGED).toMatch(/^\.terraform\.lock\.hcl/);
  });

  it("lists every file the guide wrote: a git line for tracked files and each new file by name, never rm", () => {
    const written = [
      { file: "net/pairs.jsonl", how: "created", by: "the pairing" },
      { file: "net/main.tf", how: "edited", by: "the backend edit" },
      { file: "net/imports.tf", how: "created", by: "the import blocks" },
    ];
    const u = undoFacts(written, { repo: true });
    expect(u.line).toBe("git checkout -- net/main.tf");
    expect(u.created).toEqual(["net/pairs.jsonl", "net/imports.tf"]);
    // An edited file git does not track was new to git: it is named to delete, never put back with git.
    const untracked = undoFacts(written, { repo: true, changes: [{ status: "??", file: "net/main.tf" }] });
    expect(untracked.line).toBe("");
    expect(untracked.created).toEqual(["net/pairs.jsonl", "net/imports.tf", "net/main.tf"]);
    const bare = undoFacts(written, { repo: false });
    expect(bare.line).toBe("");
    expect(bare.created).toEqual(["net/pairs.jsonl", "net/imports.tf"]);
    expect(JSON.stringify([u, untracked, bare])).not.toMatch(/\brm\b/);
    expect(bare.note).toBe("Git is absent here. To put net/main.tf back from the copies behold kept: behold cold-start --undo --restore");
    expect(undoFacts([], null).note).toMatch(/list of written files is empty/);
    // A path with a space is one word to the shell.
    expect(undoFacts([{ file: "my app/main.tf", how: "edited", by: "x" }, { file: "net/main.tf", how: "edited", by: "y" }], { repo: true }).line).toBe("git checkout -- 'my app/main.tf' net/main.tf");
    // A path a shell would split is quoted.
    expect(undoFacts([{ file: "my app/main.tf", how: "edited", by: "the backend edit" }], { repo: true }).line).toBe("git checkout -- 'my app/main.tf'");
    expect(OLD_STATE_NOTE).toMatch(/^Keep any old copy of the state file/);
  });
});

describe("reads of another folder's state", () => {
  const read = (over) => ({ kind: "terraform_remote_state", address: "data.terraform_remote_state.network", name: "network", file: "remote.tf", line: 1, backend: "remote", workspace: "network-${var.env}", key: "", outputs: ["sg_id", "subnet_id"], upstream: "network", ...over });
  const facts = (over = {}) => ({ roots: roots(root("app", { reads: [read()], findings: [{ kind: "remote_state", file: "remote.tf", line: 1, message: "reads another workspace" }] }), root("network", { findings: [] })), ...over });

  it("orders the folders upstream first, and says what each waits for", () => {
    const r = readsFacts(facts());
    expect(r.order).toEqual(["network", "app"]);
    expect(r.line).toBe("Do the folders in this order: network, app.");
    expect(r.per.app.line).toBe("This folder reads values from network; finish network first.");
    expect(r.per.app.reads[0].values).toEqual(["data.terraform_remote_state.network.outputs.sg_id", "data.terraform_remote_state.network.outputs.subnet_id"]);
    expect(readVariables(r.per.app.reads[0])).toBe("Pass each value it reads as a variable to do this folder before network: data.terraform_remote_state.network.outputs.sg_id, data.terraform_remote_state.network.outputs.subnet_id.");
    expect(folderOrder(["a", "b", "c"], { a: ["c"], c: ["b"] })).toEqual(["b", "c", "a"]);
  });

  it("does not hold step 3 on a read that waits for a folder here, and still holds on one it cannot place", () => {
    expect(checkFacts({}, facts()).rows.map((x) => x.ready)).toEqual([true, true]);
    const lost = facts({ roots: roots(root("app", { reads: [read({ upstream: "" })], findings: [{ kind: "remote_state", file: "remote.tf", line: 1, message: "reads another workspace" }] }), root("network", { findings: [] })) });
    expect(checkFacts({}, lost).rows[0].ready).toBe(false);
  });

  it("shows the engine's blocked plan as a folder to finish first, never as a failure", () => {
    const doc = { bar_holds: false, entries: [], plan: { ran: false, error: "No plan was made: ...", blocked: { condition: "remote_state_unreachable", reads: [{ address: "data.terraform_remote_state.network", file: "remote.tf", line: 1, backend: "remote", reason: "Failed to request discovery document" }], other: [] } } };
    expect(blockedReads(doc)).toEqual([{ address: "data.terraform_remote_state.network", file: "remote.tf", line: 1, reason: "Failed to request discovery document" }]);
    expect(blockedReads({ conditions: [{ kind: "remote_state", address: "data.terraform_remote_state.x", file: "a.tf", line: 2, message: "m" }] })).toHaveLength(1);
    expect(blockedReads({})).toEqual([]);
    const reads = readsFacts(facts()).per.app.reads;
    expect(blockedText(blockedReads(doc)[0], reads)).toBe("Finish network first, or repoint the read: data.terraform_remote_state.network (remote.tf:1) reads network's state.");
    const v = dryRunView(doc, reads, true);
    expect(v).toMatchObject({ ready: false, waiting: true, line: "waiting for another folder" });
    expect(v.todo.join(" ")).not.toMatch(/could not be planned/);
    expect(v.waits[0]).toBe("data.terraform_remote_state.network (remote.tf:1) reads network's state. Move network first. Then behold moves this read onto the outputs network publishes.");
  });

  it("offers the repoint only once the upstream's state is back, then says what changed", () => {
    const st = { ...initialColdStartState(), choice: "state" };
    st.inputs.stateBucket = "acme-state";
    st.inputs.statePrefix = "infra";
    const noChanges = { noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] };
    const waiting = stateFacts(st, facts());
    expect(waiting.rows.find((r) => r.dir === "app").reads[0]).toMatchObject({ status: "wait", alternative: expect.stringMatching(/before network: /) });
    const back = stateFacts(st, facts({ roots: roots(root("app", { reads: [read()] }), root("network", { plan: noChanges })) }));
    expect(back.rows.find((r) => r.dir === "app").reads[0].status).toBe("repoint");
    const pointed = stateFacts(st, facts({ roots: roots(root("app", { reads: [read({ backend: "s3", key: "infra/network/terraform.tfstate" })] }), root("network", { plan: noChanges })) }));
    expect(pointed.rows.find((r) => r.dir === "app").reads[0]).toMatchObject({ status: "pointed", text: "data.terraform_remote_state.network now reads network's new state at s3://acme-state/infra/network/terraform.tfstate. The rest of the block is as it was." });
  });

  it("says what applies when running without a state: each read moves onto the outputs the folder it reads publishes", () => {
    const s = statelessFacts(ticked(), { ...facts(), files, graph: { sources: [source()] }, runs: runs() });
    expect(s.rows.find((r) => r.dir === "app").readsLine).toBe("This folder reads values from another folder's state. Once that folder is tagged, behold moves each read onto the outputs it publishes.");
  });
});

describe("where the state will live", () => {
  it("refuses a place that holds something, in plain words", () => {
    const refused = targetView({ target: { where: "s3://b/k", empty: false, lockfile: true, checks: [{ key: "state-empty", status: "fail", text: "Something is already at s3://b/k.", fix: "Choose another key prefix." }] } });
    expect(refused).toMatchObject({ status: "refused", refused: true, text: "Something is already at s3://b/k.", fix: "Choose another key prefix." });
    expect(targetView({ target: { where: "s3://b/k", empty: true, lockfile: true, checks: [] } })).toMatchObject({ status: "ok", refused: false, text: "The state will be at s3://b/k." });
    expect(targetView(null)).toBeNull();
  });

  it("tells a missing bucket from a place that holds something", () => {
    const missing = targetView({ target: { where: "s3://nob/k", empty: true, lockfile: true, checks: [{ key: "state-bucket", status: "fail", text: "The bucket nob does not exist yet.", fix: "Create it with this line in your terminal: aws s3api create-bucket --bucket nob --region us-east-1 Then check again." }] } });
    expect(missing).toMatchObject({ refused: true, occupied: false, text: "The bucket nob does not exist yet." });
    expect(targetView({ target: { where: "s3://b/k", empty: false, checks: [{ key: "state-empty", status: "fail", text: "Something is already at s3://b/k." }] } })).toMatchObject({ refused: true, occupied: true });
  });
});

describe("an imports run that left a match out", () => {
  it("says which match got no block and sends the person to step 4", () => {
    const record = { state: "succeeded", endedAt: "2026-12-12T12:00:00Z", leftOut: [{ address: "aws_s3_bucket.uploads", reason: "Its identity cannot be evaluated." }] };
    const v = runView("imports", null, record, null);
    expect(v).toMatchObject({ status: "left-out", action: { kind: "go", step: 3, label: "Go to step 4" } });
    expect(v.headline).toBe("Done, and 1 match got no import block: aws_s3_bucket.uploads. The plan shows it as to add.");
    // The engine's words on a line of their own, after the address.
    expect(v.detail).toContain("aws_s3_bucket.uploads:\n  \"Its identity cannot be evaluated.\"");
    expect(runView("imports", null, { state: "succeeded", endedAt: "2026-12-12T12:00:00Z" }, null).status).toBe("done");
  });
});

describe("the state target once the state is back", () => {
  it("says where the state is, with nothing to settle", () => {
    const occupied = targetView({ target: { where: "net/terraform.tfstate", empty: false, checks: [{ key: "state-empty", status: "fail", text: "There is already a state file at net/terraform.tfstate." }] } });
    expect(doneTarget(occupied)).toMatchObject({ refused: false, text: "The state is at net/terraform.tfstate.", checks: [] });
    expect(doneTarget(null)).toBeNull();
  });
});

describe("a dry run against a records bucket that is not there", () => {
  it("says the bucket is missing, with the line that makes it", () => {
    const v = runView("dryrun", null, { state: "failed", tail: ["Error: Cannot open the record store", 'bucket "recs" answered NoSuchBucket'] }, null, "", Date.now(), null, { bucket: "recs", bucketRegion: "us-east-2" });
    expect(v).toMatchObject({ status: "failed", headline: "The records bucket is missing.", line: "aws s3api create-bucket --bucket recs --region us-east-2 --create-bucket-configuration LocationConstraint=us-east-2" });
  });
});

describe("the order of the folders", () => {
  it("puts each folder after the folders it reads, and keeps a folder's deployments in their order", () => {
    const rows = [{ dir: "app" }, { dir: "net" }, { dir: "notify", deployment: "stage" }, { dir: "notify", deployment: "prod" }, { dir: "zzz" }];
    expect(inOrder(rows, ["net", "notify", "app"]).map((r) => `${r.dir}${r.deployment ? `#${r.deployment}` : ""}`)).toEqual(["net", "notify#stage", "notify#prod", "app", "zzz"]);
    expect(inOrder(rows, []).map((r) => r.dir)).toEqual(["app", "net", "notify", "notify", "zzz"]);
  });
});

describe("the order to work in, said before any plan", () => {
  // The demo's shape: identity, network and notifications read nothing; data reads identity; app reads network and data; notifications is deployed twice.
  const rs = (dir, upstreams) => upstreams.map((u, i) => ({ kind: "terraform_remote_state", address: `data.terraform_remote_state.${u}`, name: u, file: "remote.tf", line: 1 + i * 12, backend: "remote", key: "", outputs: ["x"], upstream: u }));
  const noChanges = { noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] };
  const demo = (over = {}) => ({
    roots: roots(
      root("app", { reads: rs("app", ["network", "data"]), ...(over.app || {}) }),
      root("data", { reads: rs("data", ["identity"]), ...(over.data || {}) }),
      root("identity", over.identity || {}),
      root("network", over.network || {}),
      root("notifications", { units: { stage: over.stage || {}, prod: over.prod || {} } }),
    ),
  });
  const st = (over = {}) => ({ ...initialColdStartState(), deployments: { notifications: { asked: true, several: true, list: [{ name: "stage", varFile: "stage.tfvars" }, { name: "prod", varFile: "prod.tfvars" }] } }, ...over });

  it("numbers the folders, the ones others read first, each marked after the folders it reads", () => {
    const o = orderFacts(st(), demo());
    expect(o.folders.map((f) => f.text)).toEqual(["identity: ready", "network: ready", "notifications: stage ready, prod ready", "data (after identity): waiting on identity", "app (after network and data): waiting on network and data"]);
    expect(o.folders.map((f) => f.n)).toEqual([1, 2, 3, 4, 5]);
    expect(o.holds.data).toMatchObject({ kind: "upstream", runs: ["tfplan"], line: "data reads the state of identity. Get that state back first." });
    expect(o.holds.app.line).toBe("app reads the state of network and data. Get those states back first.");
    expect(o.holds.identity).toBeUndefined();
  });

  it("holds the plan alone, and only for the folder that waits", () => {
    const f = demo();
    const data = unitsOf(st(), f).find((u) => u.key === "data");
    expect(holdFor("tfplan", st(), f, data)).toBe("data reads the state of identity. Get that state back first.");
    expect(holdFor("tfinit", st(), f, data)).toBe("");
    expect(holdFor("tfplan", st(), f, unitsOf(st(), f).find((u) => u.key === "identity"))).toBe("");
    expect(chainLabel(orderFacts(st(), f).holds.data)).toBe("Match, write the imports file and run terraform init");
    expect(chainLabel(null)).toBe("Match, write the imports file and plan");
  });

  it("asks for the repoint once the upstream's plan after its apply says no changes, and lifts the hold once the read points there", () => {
    const state = st({ choice: "state", inputs: { ...initialColdStartState().inputs, stateWhere: "local" } });
    const back = orderFacts(state, demo({ identity: { plan: noChanges } }));
    expect(back.folders.find((f) => f.dir === "identity").status).toBe("done");
    expect(back.folders.find((f) => f.dir === "data").status).toBe("ready");
    expect(back.holds.data).toMatchObject({ kind: "repoint", runs: ["tfplan"], reads: ["data.terraform_remote_state.identity"], line: "The state of identity is back. Point the read at it. behold shows the edit when it reaches data." });
    expect(chainLabel(back.holds.data)).toBe("Point the read, match, write the imports file and plan");
    const pointed = demo({ identity: { plan: noChanges }, data: { reads: rs("data", ["identity"]).map((r) => ({ ...r, backend: "local" })) } });
    expect(orderFacts(state, pointed).holds.data).toBeUndefined();
  });

  it("goes one deployment at a time in the state ending, the folder holding one imports file at a time", () => {
    const state = st({ choice: "state" });
    const o = orderFacts(state, demo());
    expect(o.folders.find((f) => f.dir === "notifications").status).toBe("stage ready, prod waiting on notifications (stage)");
    expect(o.holds["notifications#prod"]).toMatchObject({ kind: "sibling", line: "notifications holds one imports file at a time. Get stage's state back first." });
    expect(o.holds["notifications#prod"].runs).toEqual(["imports", "pairimports", "tfinit", "tfplan"]);
    expect(chainLabel(o.holds["notifications#prod"])).toBe("Match");
    expect(orderFacts(state, demo({ stage: { plan: noChanges } })).holds["notifications#prod"]).toBeUndefined();
    // Running without a state: a folder's dry run waits until the folders it reads are moved.
    const moving = orderFacts(st({ choice: "stateless" }), demo());
    expect(moving.holds.data).toEqual({ kind: "upstream", on: ["identity"], runs: ["dryrun"], line: "data reads the outputs of identity. Move identity first." });
    expect(moving.holds.app.line).toBe("app reads the outputs of network and data. Move network and data first.");
    expect(moving.folders.find((f) => f.dir === "data").text).toBe("data (after identity): waiting on identity");
  });

  it("shows a held run as held, with no button to press, and a step to finish first as a step", () => {
    expect(runView("tfplan", null, null, { checks: [] }, "data reads the state of identity. Get that state back first.")).toMatchObject({ status: "held", headline: "data reads the state of identity. Get that state back first.", action: { kind: "wait", label: "Held" } });
    expect(runView("tfplan", null, null, null, "Step 4 comes first: match every folder.")).toMatchObject({ status: "blocked", action: { kind: "go", step: 3 } });
    // A plan that failed on the read it waits for shows the hold, not the failure.
    expect(runView("tfplan", null, { state: "failed", tail: ["Error: terraform_remote_state"] }, null, "held line").status).toBe("held");
  });
});

describe("one classification for every surface: the one kept beside the plan", () => {
  const st = { ...initialColdStartState(), choice: "state" };
  const plan = { import: 2, add: 0, change: 1, destroy: 0, noChanges: false };
  const planRead = { imports: 2, creates: [], replaces: [], deletes: [], importReplaces: [], generated: [], importedValues: [], updates: [{ address: "aws_sns_topic.digest", attrs: ["tags"] }] };
  // A state-only update (the newer engine's quiet_updates): the apply records it in state and calls no provider, so it takes Enter.
  const quiet = { at: "t1", doc: { plan: { ran: true, quiet_updates: [{ address: "aws_sns_topic.digest", classes: ["sensitivity_only"] }], no_value_change_updates: [] } } };
  const row = (over = {}, state = st) => stateFacts(state, { roots: roots(root("net", { plan, planRead, planAt: "t1", planFile: "/c/plan.tfplan", ...over })) }).rows[0];

  it("the panel, with no session of its own, reads the classification the terminal asked for", () => {
    const p = row({ planClass: quiet }).plan;
    expect(p.allQuiet).toBe(true);
    expect(p.real).toEqual([]);
    expect(row({ planClass: { ...quiet, at: "t0" } }).plan.allQuiet).toBe(false);
  });

  it("lists the units still to classify: a newest plan that changes something, with none kept for it", () => {
    const facts = (over) => ({ roots: roots(root("net", { plan, planRead, planAt: "t1", planFile: "/c/plan.tfplan", ...over })) });
    expect(toClassify(st, facts({})).map((u) => u.key)).toEqual(["net"]);
    expect(toClassify(st, facts({ planClass: quiet }))).toEqual([]);
    expect(toClassify(st, facts({ planFile: "" }))).toEqual([]);
  });

  it("puts the engine's not-run sentence where the classification would be", () => {
    const c = { at: "t1", doc: { plan: { ran: false, not_run: "A terraform_remote_state read failed, so the plan did not run." } } };
    const p = row({ planClass: c }).plan;
    expect(p.quiet).toEqual([]);
    expect(p.headline).toContain("The engine did not classify this plan: A terraform_remote_state read failed, so the plan did not run.");
    expect(applyEffect(p)).toContain("The engine did not classify this plan: A terraform_remote_state read failed");
  });
});

describe("the engine's ownership rungs", () => {
  it("reads each entry's rung from either report, and counts them in one line", () => {
    const entries = [
      { address: "aws_vpc.main", status: "IMPORT", ownership: "tag" },
      { address: "google_pubsub_topic.t", status: "IMPORT", ownership: "label" },
      { address: "aws_route.r", status: "IMPORT", ownership: "configuration", ownership_reason: "found by its configuration" },
      { address: "aws_x.y", status: "IMPORT", ownership: "none", ownership_reason: "the type carries no tags" },
      { address: "aws_x.z", status: "IMPORT", ownership: "none", ownership_reason: "the type carries no tags" },
      { address: "aws_old.o", status: "IMPORT" },
    ];
    expect(ownershipOf({ entries }).length).toBe(5);
    expect(ownershipOf({ imports_out: { entries } }).length).toBe(5);
    expect(ownershipLine(ownershipOf({ entries }))).toBe("Ownership of the 5 resources: 1 by tag, 1 by label, 1 by configuration, 2 with no marker.");
    expect(ownershipLine(ownershipOf({ entries: [{ address: "a.b" }] }))).toBe("");
    // The engine's words are quoted on lines of their own, never run into the sentence.
    expect(ownershipReasons(ownershipOf({ entries }))).toEqual(["The engine's reason for each one with no marker:", "  aws_x.y, aws_x.z:", '    "the type carries no tags"']);
    expect(ownershipReasons(ownershipOf({ entries: entries.slice(0, 3) }))).toEqual([]);
  });

  it("adds up to Done's count: generated values said apart, and each resource with no rung named as such", () => {
    // The walk's shape: 3 generated values with a record rung beside the cloud resources, a fourth generated value with no entry.
    const rows = [
      ...Array.from({ length: 3 }, (_, i) => ({ address: `aws_sqs_queue.q${i}`, rung: "tag", reason: "" })),
      { address: "aws_route.r", rung: "configuration", reason: "" },
      { address: "aws_x.y", rung: "record", reason: "" },
      { address: "random_id.callback_token", rung: "record", reason: "" },
      { address: "random_password.webhook", rung: "record", reason: "" },
    ];
    expect(ownershipLine(rows, { res: 5, genIn: 3 })).toBe("Ownership of the 5 resources: 3 by tag, 1 by record, 1 by configuration. 2 of the 3 generated values are carried by a record. The others carry no marker.");
    // A resource in state that no import run named counts too.
    expect(ownershipLine(rows, { res: 6, genIn: 1 })).toBe("Ownership of the 6 resources: 3 by tag, 1 by record, 1 by configuration, 1 no import run named. The generated value is carried by a record.");
    expect(ownershipLine([{ address: "kubernetes_secret_v1.s", rung: "label", reason: "" }, { address: "tls_private_key.k", rung: "none", reason: "" }], { res: 1, genIn: 1 })).toBe("Ownership of the 1 resource: 1 by label. The generated value carries no marker.");
  });
});

describe("Done's counts and lists: one per-address table", () => {
  const unit = (over = {}) => ({
    root: "app",
    declared: 99,
    resources: [{ address: "azurerm_storage_account.a", how: "tags" }, { address: "azurerm_key_vault.k", how: "tags" }],
    left: [{ address: "azurerm_role_assignment.this[\"a\"]", why: "undetermined" }],
    outside: [{ address: "azurerm_role_assignment.this", provider: "azurerm", course: "set-aside", file: "app/main.tf" }],
    generated: [],
    state: { resources: 3, addresses: ["azurerm_key_vault.k", "azurerm_storage_account.a", "random_id.suffix"] },
    ...over,
  });

  it("one left out and set aside: the numerator and denominator come from the same addresses", () => {
    const t = addressTable(unit());
    expect(t).toEqual({ inState: ["azurerm_key_vault.k", "azurerm_storage_account.a"], generatedInState: ["random_id.suffix"], left: [], aside: ["azurerm_role_assignment.this"], leftAside: ['azurerm_role_assignment.this["a"]'] });
    expect(stateCountLine({ units: [unit()] })).toBe("2 of 2 resources in state, and 1 generated value. 1 set aside: azurerm_role_assignment.this (app/main.tf).");
  });

  it("after a later import, the resource is in the state, not left out, and its block is no longer set aside", () => {
    const later = unit({ state: { resources: 4, addresses: ["azurerm_key_vault.k", "azurerm_storage_account.a", 'azurerm_role_assignment.this["a"]', "random_id.suffix"] } });
    const t = addressTable(later);
    expect(t.left).toEqual([]);
    expect(t.leftAside).toEqual([]);
    expect(t.aside).toEqual([]);
    expect(stateCountLine({ units: [later] })).toBe("3 of 3 resources in state, and 1 generated value.");
  });

  it("zero, one and many left out read the same table, and the numerator never passes the denominator", () => {
    const none = unit({ left: [], outside: [] });
    expect(stateCountLine({ units: [none] })).toBe("2 of 2 resources in state, and 1 generated value.");
    const one = unit({ outside: [], left: [{ address: "azurerm_x.y", why: "unmatched" }] });
    expect(addressTable(one).left).toEqual(["azurerm_x.y"]);
    expect(stateCountLine({ units: [one] })).toBe("2 of 3 resources in state, and 1 generated value.");
    const many = unit({ outside: [], left: [{ address: "azurerm_x.y", why: "" }, { address: "azurerm_x.z", why: "" }] });
    expect(stateCountLine({ units: [many, one] })).toBe("4 of 7 resources in state, and 2 generated values.");
    // A state that holds more than the report named still counts its own addresses on both sides.
    const more = unit({ resources: [], left: [], outside: [] });
    expect(stateCountLine({ units: [more] })).toBe("2 of 2 resources in state, and 1 generated value.");
  });
});

describe("a plan that stopped on an error, read every way", () => {
  const failed = { failed: true, error: "Error: Unable to find remote state", import: 0, add: 0, change: 0, destroy: 0, noChanges: false };
  const st = { ...initialColdStartState(), choice: "state" };
  const row = (plan, over = {}) => stateFacts(st, { roots: roots(root("net", { plan, ...over })) }).rows[0];

  it("is never ready, even with an older plan read beside it that was ready", () => {
    const older = { changes: [], creates: [], updates: [], deletes: [], replaces: [], importReplaces: [], imports: 4, generated: [] };
    expect(row(failed, { planRead: older })).toMatchObject({ ready: false, done: false });
    expect(row(failed, { planRead: older }).plan.status).toBe("blocked");
  });

  it("is never done, even when its text said no changes before the error", () => {
    expect(row({ ...failed, noChanges: true })).toMatchObject({ ready: false, done: false });
  });

  it("with no counts at all is still a stop, never a plan", () => {
    expect(planView({ failed: true, error: "Error: x" })).toMatchObject({ ready: false, applied: false, status: "blocked" });
  });
});

describe("what comes next, on the Done step", () => {
  const noChanges = { noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] };
  const st = { ...initialColdStartState(), choice: "state" };
  const ok = { status: { word: "Recovered.", tone: "ok" }, line: { text: "Nothing in the account changed.", tone: "ok" } };
  const facts = (over = {}) => ({ diff: { diff: { unchanged: true, nodes: {} }, tagChanges: [] }, roots: roots(root("net", { plan: noChanges })), report: ok, ...over });

  it("shows only when the recovery is complete and the account shows no change it did not make", () => {
    expect(nextToolShown(st, facts())).toBe(true);
    expect(nextToolShown(st, facts({ report: { ...ok, line: { text: "1 change in the account was not made by this recovery.", tone: "bad" } } }))).toBe(false);
    expect(nextToolShown(st, facts({ report: { ...ok, status: { word: "Not finished.", tone: "warn" } } }))).toBe(false);
    expect(nextToolShown(st, facts({ report: null }))).toBe(false);
  });

  it("never shows while anything is left", () => {
    expect(nextToolShown(st, facts({ roots: roots(root("net", { plan: noChanges }), root("app")) }))).toBe(false);
    expect(nextToolShown(st, facts({ diff: null }))).toBe(false);
  });
});

describe("what an expert asks of the recovery", () => {
  it("says what an ignore costs, and lists each one still in the code with its folder", () => {
    expect(IGNORE_COST).toBe("terraform stops updating these from your code until the ignore comes out.");
    const edits = [
      { kind: "ignore_changes", file: "app/main.tf", address: "aws_lambda_function.f", attributes: ["filename", "source_code_hash"] },
      { kind: "ignore_changes", file: "app/main.tf", address: "aws_sns_topic_subscription.s", attributes: ["endpoint_auto_confirms"] },
      { kind: "ignore_changes", file: "app/main.tf", address: "aws_sns_topic_subscription.s", attributes: ["endpoint_auto_confirms"], removed: true },
      { kind: "backend", file: "app/terraform.tf" },
    ];
    expect(ignoresLeft(edits, ["app", "net"])).toEqual([{ file: "app/main.tf", address: "aws_lambda_function.f", attributes: ["filename", "source_code_hash"], root: "app", text: "aws_lambda_function.f (app/main.tf) ignores filename, source_code_hash." }]);
  });

  it("asks for the old service's cut-off before the first apply, and dates it", () => {
    const open = oldServiceView({ checks: [{ text: OLD_SERVICE_CHECKS[0], done: true }] }, { hits: [{ file: "net/main.tf", line: 2, kind: "cloud", text: "cloud {" }], folders: [{ dir: "net", workspace: "network-prod", outputs: ["vpc_id"] }, { dir: "x", workspace: "", outputs: [] }] });
    expect(open).toMatchObject({ cutOff: false, line: "Tick each one before the first apply. While the old service runs, two states claim the same resources.", hits: ["net/main.tf:2: cloud {"], readers: ["net: workspace network-prod; outputs vpc_id"] });
    const cut = oldServiceView({ at: "2026-12-12T10:00:00Z", checks: OLD_SERVICE_CHECKS.map((text) => ({ text, done: true })) });
    expect(cut).toMatchObject({ cutOff: true, line: "Cut off on 2026-12-12." });
  });

  it("keeps the record, and offers to commit it with the lock files git does not hold", () => {
    const r = recordFacts({ units: [{ root: "net", versions: { lockFileCommitted: false } }, { root: "app", versions: { lockFileCommitted: true } }] });
    expect(r.commit).toBe('git add cold-start-record net/.terraform.lock.hcl && git commit -m "Cold start: the import blocks and provider lock files"');
    expect(recordFacts(null).commit).toBe('git add cold-start-record && git commit -m "Cold start: the import blocks"');
  });

  it("says where a generated value was found, from the engine's line", () => {
    const report = { paired: [{ address: "random_id.uploads_suffix", id: "OnqO9Q", on: 'import id read from aws_s3_bucket.uploads\'s id "qfl-prod-orders-uploads-3a7a8ef5"' }, { address: "aws_s3_bucket.uploads", on: "import id fits qfl-prod-orders-uploads-<random_id.uploads_suffix.hex>" }] };
    expect(foundGenerated(report)).toEqual([{ address: "random_id.uploads_suffix", from: "aws_s3_bucket.uploads", text: "random_id.uploads_suffix: found in aws_s3_bucket.uploads. Its import goes in the imports file as is." }]);
  });

  it("shows each piece of advice where it was found: the audit's at Check, the backend's before the apply, the rest at Done", () => {
    const run = { advice: [{ code: "TF001", found: "a", do: "b" }, { code: "state-not-encrypted", found: "c", do: "d" }, { code: "lock-file-not-committed", found: "e", do: "f" }, { code: "SEC010", found: "", do: "x" }] };
    expect(adviceFor(run, "check").map((a) => a.found)).toEqual(["a"]);
    expect(adviceFor(run, "apply").map((a) => a.found)).toEqual(["c"]);
    expect(adviceFor(run, "done").map((a) => a.found)).toEqual(["e"]);
    expect(adviceFor(null, "done")).toEqual([]);
  });

  it("says the audit's counts, and how many more its report has", () => {
    expect(auditLine({ findings: 47, mergeWorthy: 22, shown: 10, more: 12, bySeverity: { error: 1, warning: 18, info: 3 } })).toBe("The audit found 22 findings worth fixing: 1 error, 18 warnings, 3 info. Here are the first 10. The full report has 37 more.");
    expect(auditLine({ findings: 0, mergeWorthy: 0, shown: 0, more: 0, bySeverity: {} })).toBe("The audit found nothing worth fixing.");
  });

  it("imports a generated value found in the resource that uses it, and fills a secret in memory with no typing", () => {
    const doc = { imports_out: { recovered: [
      { address: "random_id.uploads_suffix", found_in: { address: "aws_s3_bucket.uploads", attribute: "bucket" }, secret: false, import_id: "OnqO9Q" },
      { address: "random_password.webhook_signing", found_in: { address: "aws_ssm_parameter.webhook_signing_secret", attribute: "value" }, secret: true, import_id_variable: "import_random_password_webhook_signing" },
      { address: "random_string.x", found_in: {}, error: "No matched resource has an argument that holds it." },
    ] } };
    const list = recoveredValues(doc);
    const v = recoveredView(list, {});
    expect(v.rows.map((r) => r.text)).toEqual([
      "random_id.uploads_suffix: found in aws_s3_bucket.uploads. It imports as OnqO9Q.",
      "random_password.webhook_signing: found in aws_ssm_parameter.webhook_signing_secret. Choose: import its value, or leave it out of state.",
      "random_string.x: no matched resource gave its value. No matched resource has an argument that holds it. The plan shows the other choices.",
    ]);
    // Neither course is taken silently: nothing is filled until the person chooses to import.
    expect(v.toChoose.map((r) => r.address)).toEqual(["random_password.webhook_signing"]);
    expect(v.toFill).toEqual([]);
    const imp = recoveredView(list, {}, { "random_password.webhook_signing": "import" });
    expect(imp.toFill).toEqual(["import_random_password_webhook_signing"]);
    expect(imp.rows[1].text).toBe("random_password.webhook_signing: found in aws_ssm_parameter.webhook_signing_secret. It is read from there into memory when you plan. It is never written to disk.");
    expect(recoveredView(list, { import_random_password_webhook_signing: true }, { "random_password.webhook_signing": "import" }).toFill).toEqual([]);
    const out = recoveredView(list, {}, { "random_password.webhook_signing": "out" });
    expect(out.toFill).toEqual([]);
    expect(out.rows[1].text).toBe("random_password.webhook_signing: left out of state. aws_ssm_parameter.webhook_signing_secret keeps its live value.");
    expect(SECRET_COURSES.import.cost).toBe("terraform prints the value once in the plan and apply output.");
    const row = { key: "app", findings: [{ kind: "unset_variable", address: "var.import_random_password_webhook_signing" }, { kind: "unset_variable", address: "var.env" }] };
    expect(valuesFacts(row, { varFiles: {} }, [], {}, list).vars.map((x) => x.name)).toEqual(["env"]);
  });

  it("groups resources of providers outside the listing by provider, with a set-aside only where nothing reads it", () => {
    const v = outsideView([
      { address: "kubernetes_namespace.app", provider: "kubernetes", course: "open", referencedBy: ["kubernetes_manifest.cm"] },
      { address: "kubernetes_manifest.cm", provider: "kubernetes", course: "open", referencedBy: [], importId: "apiVersion=v1,kind=ConfigMap,namespace=app,name=cm" },
      { address: "github_repository.infra", provider: "github", course: "set-aside", referencedBy: [] },
    ]);
    expect(OUTSIDE_LINE).toBe("This guide lists AWS. Match each of these by hand, or set it aside until after the import.");
    expect(v.map((g) => g.title)).toEqual(["Outside this guide: provider kubernetes", "Outside this guide: provider github"]);
    expect(v[0].items).toEqual([
      { address: "kubernetes_namespace.app", course: "open", text: "kubernetes_namespace.app: open.", importId: "", canSetAside: false, held: "kubernetes_manifest.cm reads it. Match it by hand." },
      { address: "kubernetes_manifest.cm", course: "open", text: "kubernetes_manifest.cm: open.", importId: "Its import id: apiVersion=v1,kind=ConfigMap,namespace=app,name=cm.", canSetAside: true, held: "" },
    ]);
    expect(v[1].items[0].text).toBe("github_repository.infra: set aside until after the import.");
  });

  it("counts tags and records apart, and warns before the approve line", () => {
    const doc = { entries: [{ carrier: "tags", status: "VERIFIED" }, { carrier: "record", status: "VERIFIED" }, { carrier: "tags", status: "MISSING" }] };
    expect(carriersOf(doc)).toEqual({ tags: 1, configuration: 0, records: 1 });
    expect(STOCK_TERRAFORM_WARNING).toMatch(/^A run of stock terraform or of the old service/);
  });
});

describe("a resource with several candidates, for a stranger", () => {
  it("names how many, each by name with the one fact that tells it apart, and what to do", () => {
    const sub = (topic, id) => ({ node: `aws/1/us-east-2/AWS::SNS::Subscription/x`, listedType: "AWS::SNS::Subscription", nativeId: `arn:aws:sns:us-east-2:1:${topic}:${id}`, tags: {}, line: `{"address":"a.b","id":"${id}","from":"hand"}` });
    const v = strangerItem({ address: "aws_sns_topic_subscription.s", reason: "engine words", candidates: [sub("orders", "4d65"), sub("shipments", "28c1")] });
    expect(v.text).toBe("aws_sns_topic_subscription.s could be either of two subscriptions in your account.");
    expect(v.reason).toBe("Nothing in its code tells them apart. Pick the one this code made.");
    expect(v.candidates.map((c) => c.text)).toEqual(["4d65, on orders", "28c1, on shipments"]);
    const b = (name, env) => ({ listedType: "AWS::S3::Bucket", nativeId: name, name, tags: env ? { env } : {} });
    expect(strangerItem({ address: "aws_s3_bucket.u", candidates: [b("x", "prod"), b("y")] }).candidates.map((c) => c.text)).toEqual(["x, tagged env=prod", "y, no env tag"]);
    const rule = (id) => ({ listedType: "AWS::EC2::SecurityGroupEgress", nativeId: id, tags: {} });
    const r = strangerItem({ address: "aws_vpc_security_group_egress_rule.o", candidates: [rule("sgr-1"), rule("sgr-2"), rule("sgr-3")] });
    expect(r.text).toBe("aws_vpc_security_group_egress_rule.o could be any of 3 security group egress rules in your account.");
    expect(r.reason).toMatch(/The listing shows only their ids\./);
    expect(r.candidates[0]).toEqual({ text: "sgr-1", reason: "This one has no import id the guide can write. Match it by hand below." });
    expect(strangerItem({ address: "x.y", candidates: [] })).toBeNull();
  });
});

describe("the values a folder needs", () => {
  const f = (name, kind = "unset_variable") => ({ kind, file: "variables.tf", line: 1, address: `var.${name}`, message: `Variable "${name}" has no value.` });
  it("gives a field per value, the file the plain ones go to, and where a secret is still live", () => {
    const row = { key: "app", findings: [f("env"), f("partner_api_token", "sensitive_variable"), { kind: "remote_state", message: "x" }], unit: { deployment: "", dep: null } };
    const live = liveValues({ live_values: [{ variable: "partner_api_token", address: "aws_ssm_parameter.partner_api_token", attribute: "value", read: "returned" }] });
    const v = valuesFacts(row, { varFiles: {} }, live, {});
    expect(v.file).toBe("terraform.tfvars");
    expect(v.plain.map((x) => x.name)).toEqual(["env"]);
    expect(v.secret).toEqual([{ name: "partner_api_token", secret: true, filled: false, readable: true, where: "The value is still in your account, in aws_ssm_parameter.partner_api_token." }]);
    expect(valuesFacts(row, { varFiles: { app: "prod.tfvars" } }).file).toBe("prod.tfvars");
    expect(valuesFacts({ ...row, unit: { deployment: "stage", dep: { varFile: "" } } }, {}).file).toBe("stage.tfvars");
    const empty = liveValues({ imports_out: { live_values: [{ variable: "partner_api_token", address: "aws_ssm_parameter.p", read: "empty" }] } });
    expect(valuesFacts(row, {}, empty).secret[0]).toMatchObject({ readable: false, where: "The value is in aws_ssm_parameter.p. Reading it back gave nothing. Type it." });
  });
  it("hints the regions from the code, else the caller's own region", () => {
    expect(regionsHint({}, { declared: { regions: ["us-east-2"], callerRegion: "eu-west-1" } })).toBe("us-east-2");
    expect(regionsHint({}, { declared: { regions: [], callerRegion: "eu-west-1" } })).toBe("eu-west-1");
    expect(regionsHint({}, {})).toBe("");
  });
});

describe("the plan, split for a stranger", () => {
  const base = { import: 4, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [], noChanges: false };
  const read = (over = {}) => ({ changes: [], creates: [], updates: [], deletes: [], replaces: [], importReplaces: [], imports: 4, generated: [], ...over });

  it("never calls a plan that stopped on an error ready, and says when a read of another folder stopped it", () => {
    const v = planView({ failed: true, error: "Failed to request discovery document: no such host", import: 10, add: 0, change: 0, destroy: 0, noChanges: false });
    expect(v).toMatchObject({ status: "blocked", ready: false, headline: "terraform plan stopped: Failed to request discovery document: no such host" });
    expect(v.todo[0]).toMatch(/^A read of another folder's state failed\./);
  });

  it("ticks what terraform could not read back as one group, and each real difference on its own", () => {
    const r = read({ updates: [{ address: "aws_lambda_function.f", attrs: ["filename", "source_code_hash"], unread: ["filename", "source_code_hash"] }, { address: "aws_sns_topic_subscription.s", attrs: ["endpoint_auto_confirms"], unread: ["endpoint_auto_confirms"] }, { address: "aws_sqs_queue.q", attrs: ["visibility_timeout_seconds"] }] });
    const v = planView(base, { read: r });
    expect(v.unread.map((u) => u.text)).toEqual(["aws_lambda_function.f: the code or file is uploaded again.", "aws_sns_topic_subscription.s: endpoint_auto_confirms is set to the code's value."]);
    expect(v.real.map((u) => u.address)).toEqual(["aws_sqs_queue.q"]);
    expect(v).toMatchObject({ status: "read-changes", headline: "2 items need your tick below." });
    // What is left is an update that writes: accepted or kept, never a bare tick.
    expect(planView(base, { read: r, ticked: new Set(["unread"]) }).headline).toBe("1 update to accept or keep below.");
    expect(planView(base, { read: r, ticked: new Set(["unread", "aws_sqs_queue.q"]) })).toMatchObject({ status: "ready", ready: true });
    expect(unreadEffect(["password"])).toBe("the secret is set again from the code");
  });

  it("asks accept or keep for each update that writes, and a plan with every update kept is import-only", () => {
    const r = read({ updates: [{ address: "aws_sqs_queue.q", attrs: ["visibility_timeout_seconds"] }, { address: "aws_sns_topic.t", attrs: ["policy"] }] });
    const v = planView(base, { read: r });
    expect(v).toMatchObject({ status: "read-changes", headline: "2 updates to accept or keep below." });
    expect(UPDATE_COURSES.keep.label).toBe("Keep the live value");
    // Both kept: the plan after the ignore edits has no update, and its apply writes the state and nothing else.
    const kept = planView(base, { read: read() });
    expect(kept).toMatchObject({ status: "ready", ready: true });
    expect(applyEffect(kept)).toBe("This line writes the state. The plan changes nothing in your account.");
  });

  it("holds an import the plan would make again, and says the two ways out", () => {
    const v = planView(base, { read: read({ importReplaces: [{ address: "random_password.w", type: "random_password", attrs: ["special"], generated: true }] }), readChanges: true });
    expect(v.status).toBe("blocked");
    expect(v.todo).toEqual(["random_password.w would be made again: its import cannot carry special the code sets. Ignore it in the code to keep the imported value. Then plan again."]);
    // A replace is one add and one destroy, as terraform counts it, and never ready.
    expect(v.line).toBe("4 to import, 1 to add, 0 to change, 1 to destroy");
    const plain = planView(base, { read: read({ replaces: ["aws_sqs_queue.q"] }), readChanges: true });
    expect(plain).toMatchObject({ status: "blocked", ready: false, line: "4 to import, 1 to add, 0 to change, 1 to destroy" });
  });

  it("puts an importable value first, and asks a tick before a new value that replaces something live", () => {
    const pet = { address: "random_pet.s", type: "random_pet", importId: "", consumers: [{ address: "aws_s3_bucket.uploads", action: "replace", attrs: ["bucket"], id: "qfl-prod-uploads-3f9a" }] };
    const id = { address: "random_id.x", type: "random_id", importId: "the id", consumers: [] };
    const r = read({ creates: ["random_pet.s", "random_id.x"], generated: [pet, id] });
    const v = planView(base, { read: r, choices: { "random_pet.s": "accept", "random_id.x": "accept" } });
    expect(v.generated.map((g) => g.address)).toEqual(["random_id.x", "random_pet.s"]);
    expect(v.generated[1]).toMatchObject({ acceptLabel: "Take a new value. This replaces the s3 bucket qfl-prod-uploads-3f9a", replaceTick: "I accept that the apply destroys the s3 bucket qfl-prod-uploads-3f9a and makes it again." });
    expect(v.generated[0].acceptLabel).toBe("Take a new value");
    expect(v.status).toBe("read-changes");
    expect(planView(base, { read: r, choices: { "random_pet.s": "accept", "random_id.x": "accept" }, ticked: new Set(["new:random_pet.s"]) }).status).toBe("accepted");
  });
});

describe("reading the plan", () => {
  const base = { import: 4, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [], noChanges: false };
  const read = (over = {}) => ({ changes: [], creates: [], updates: [], deletes: [], replaces: [], imports: 4, generated: [], ...over });
  const pw = { address: "random_password.db", type: "random_password", provider: "registry.terraform.io/hashicorp/random", importId: "the password itself", consumers: [{ address: "aws_db_instance.main", action: "update", attrs: ["password"] }] };

  it("is ready only at N to import, 0 to add, 0 to destroy, with every in-place change read", () => {
    expect(planView(base)).toMatchObject({ status: "ready", ready: true, headline: "Ready: 4 to import, 0 to add, 0 to change, 0 to destroy." });
    const upd = read({ updates: [{ address: "aws_db_instance.main", attrs: ["instance_class"] }] });
    expect(planView(base, { read: upd })).toMatchObject({ status: "read-changes", ready: false, updates: [{ text: "aws_db_instance.main: instance_class" }] });
    expect(planView(base, { read: upd, readChanges: true })).toMatchObject({ status: "ready", ready: true });
    expect(planView({ ...base, change: 1 }, { updates: [{ address: "a.b", attrs: ["x"] }] }).status).toBe("read-changes");
  });

  it("never calls a plan with an add, a destroy or a replace ready", () => {
    expect(planView(base, { read: read({ creates: ["aws_s3_bucket.site"] }) })).toMatchObject({ status: "blocked", ready: false });
    expect(planView(base, { read: read({ deletes: ["aws_vpc.old"] }) })).toMatchObject({ status: "blocked", ready: false });
    expect(planView(base, { read: read({ replaces: ["aws_s3_bucket.logs"] }), readChanges: true })).toMatchObject({ status: "blocked", ready: false });
    expect(planView({ ...base, noChanges: true })).toMatchObject({ status: "applied", applied: true });
  });

  it("holds a folder whose plan makes a value that lived only in the state, until the person chooses", () => {
    const r = read({ creates: ["random_password.db"], generated: [pw], updates: [{ address: "aws_db_instance.main", attrs: ["password"] }] });
    const hold = planView(base, { read: r });
    expect(hold).toMatchObject({ status: "hold", ready: false });
    expect(hold.generated[0]).toMatchObject({ address: "random_password.db", importBlock: 'import {\n  to = random_password.db\n  id = "<the password itself>"\n}', acceptText: "A new value: aws_db_instance.main changes in place (password)." });
    expect(planView(base, { read: r, choices: { "random_password.db": "import" } }).status).toBe("replan");
    // The headline names what the next plan takes in: nothing is promised below it.
    expect(planView(base, { read: r, choices: { "random_password.db": "import" } }).headline).toBe("Plan again to take in your choice for random_password.db.");
    expect(planView(base, { read: r, choices: { "random_password.db": "leave" } }).status).toBe("replan");
    expect(planView(base, { read: r, choices: { "random_password.db": "accept" } }).status).toBe("read-changes");
    const accepted = planView(base, { read: r, choices: { "random_password.db": "accept" }, readChanges: true });
    expect(accepted).toMatchObject({ status: "accepted", ready: false });
    expect(accepted.headline).toMatch(/^Ready with new values/);
  });

  it("names a lost value whose new value replaces what uses it, and reads the engine's own list", () => {
    const pet = generatedView({ address: "random_pet.s", type: "random_pet", importId: "", consumers: [{ address: "aws_s3_bucket.logs", action: "replace", attrs: ["bucket"] }] });
    expect(pet.text).toMatch(/That replaces aws_s3_bucket\.logs\./);
    expect(pet.importText).toMatch(/takes no import/);
    expect(engineGenerated({ generated_values: [{ address: "random_id.x", type: "random_id", consumers: ["aws_s3_bucket.a"] }] })).toEqual([{ address: "random_id.x", type: "random_id", provider: "", importId: "", noImport: false, fromEngine: true, consumers: [{ address: "aws_s3_bucket.a", action: "", attrs: [] }] }]);
    // The engine's own field: plan.generated, with attributes and importable when known.
    const doc = { plan: { generated: [{ address: "random_password.db", type: "random_password", provider: "registry.terraform.io/hashicorp/random", importable: true, consumers: [{ address: "aws_db_instance.main", action: "update", attributes: ["password"] }, { address: "aws_s3_bucket.b", action: "none", attributes: [] }] }] } };
    const [pw] = engineGenerated(doc);
    expect(pw).toMatchObject({ provider: "registry.terraform.io/hashicorp/random", importId: "the value itself", consumers: [{ address: "aws_db_instance.main", action: "update", attrs: ["password"] }, { address: "aws_s3_bucket.b", action: "none", attrs: [] }] });
    const v = generatedView(pw);
    expect(v.text).toBe("random_password.db held a value that existed only in the lost state. The plan makes a new value. It is used by at least aws_db_instance.main, aws_s3_bucket.b.");
    expect(v.consumers.map((c) => c.text)).toEqual(["aws_db_instance.main changes in place (password)", "aws_s3_bucket.b stays as it is"]);
    expect(v.keptText).toBe("The old value goes in an import block. terraform then keeps it in the new state.");
    expect(generatedView(pw, "", true).keptText).toMatch(/^behold cold-start asks for the old value and matches it with that value as its id\. Approving keeps that value in the records bucket\. A strict secrets setting keeps a password out of the bucket\.$/);
    expect(engineGenerated({ plan: { generated: [{ address: "random_pet.p", consumers: [] }] } })[0].importId).toBe("");
    expect(engineGenerated({})).toEqual([]);
    const fromEngine = planView({ ...base, add: 1, creates: ["random_id.x"] }, { engine: engineGenerated({ generated: [{ address: "random_id.x", type: "random_id", consumers: [] }] }) });
    expect(fromEngine.status).toBe("hold");
    expect(dryRunView({ bar_holds: true, counts: { would_write: 1 }, entries: [], plan: { creates: [], deletes: [], replaces: [] }, generated_values: [{ address: "random_id.x", consumers: [] }] }).ready).toBe(false);
  });
});

describe("a folder deployed more than once", () => {
  const two = (over = {}) => ({ ...ticked(), deployments: { net: { asked: true, several: true, list: [{ name: "dev", varFile: "dev.tfvars", vars: "", account: "", estate: "" }, { name: "prod", varFile: "", vars: "env = prod", account: "999999999999", estate: "" }] } }, ...over });
  const facts = () => ({ files, graph: { sources: [source()], pairing: [{ ...clean("net"), file: "net/dev.pairs.jsonl" }] }, roots: roots(root("net", { units: { dev: { pairsFile: { lines: 1 }, findings: [] } } }), root("app")), runs: runs() });

  it("asks per folder, one click for no, and requires names when the code hints at several", () => {
    expect(deploymentsOf({}, root("net"))).toMatchObject({ several: false, open: false });
    expect(deploymentQuestion(root("net"))).toBe("Was net deployed more than once?");
    expect(deploymentsOf({}, root("net", { deploymentHint: "tags" }))).toMatchObject({ several: true, open: true, hint: "tags" });
    expect(deploymentQuestion(root("net", { deploymentHint: "prefix" }))).toMatch(/by a name prefix/);
    expect(completed({ roots: roots(root("net", { deploymentHint: "tags", findings: [] })) }, "check", {})).toBe(false);
  });

  it("makes each deployment its own unit, with its own name, files, values and account", () => {
    const units = unitsOf(two(), facts());
    expect(units.map((u) => [u.key, u.label, u.data.pairs, u.data.imports])).toEqual([
      ["net#dev", "net (dev)", "dev.pairs.jsonl", "imports.dev.tf"],
      ["net#prod", "net (prod)", "prod.pairs.jsonl", "imports.prod.tf"],
      ["app", "app", "pairs.jsonl", "imports.tf"],
    ]);
    expect(unitKeyOf("net", "dev")).toBe("net#dev");
    expect(runInputs(two(), files, { sources: [source()] }, units[1])).toMatchObject({ deployment: "prod", vars: "env = prod", account: "999999999999", stateLayout: "keys", estate: "acme-net-prod" });
    expect(runInputs(two(), files, { sources: [source()] }, units[0])).toMatchObject({ deployment: "dev", varFile: "dev.tfvars", account: "123456789012" });
  });

  it("pairs, checks and plans each deployment on its own, against its own account", () => {
    const p = pairFacts(two(), facts());
    expect(p.rows.map((r) => [r.key, r.ready, r.accountListed])).toEqual([
      ["net#dev", true, true],
      ["net#prod", false, false],
      ["app", false, true],
    ]);
    expect(p.open).toContain("net (prod): list its account 999999999999 in step 2.");
    expect(orderBlock("pair", two(), facts(), unitsOf(two(), facts())[1])).toBe("Step 2 comes first: list account 999999999999 for net (prod).");
    expect(checkFacts(two(), facts()).rows.map((r) => [r.key, r.checked])).toEqual([
      ["net#dev", true],
      ["net#prod", false],
      ["app", false],
    ]);
  });

  it("gives each deployment its own lines in both endings", () => {
    const u = unitsOf(two(), facts());
    expect(applyLine("net", { ...u[0], layout: "keys" })).toBe("cd net && terraform apply -var-file=dev.tfvars");
    expect(applyLine("net", { ...u[0], layout: "workspaces" })).toBe("cd net && TF_WORKSPACE=dev terraform apply -var-file=dev.tfvars");
    expect(applyLine("net", { ...u[0], layout: "keys" }, "/c/plan.tfplan")).toBe("cd net && terraform apply /c/plan.tfplan");
    expect(approveLine("net", null, u[0], "acme-net-dev")).toBe("cd net && choudoufu live-import -ids=dev.pairs.jsonl -estate=acme-net-dev -var-file=dev.tfvars -approve");
    expect(planLine("net", null, u[1], "acme-net-prod")).toBe("cd net && choudoufu plan -estate=acme-net-prod -var-file=<a file with the values you typed>");
    const s = statelessFacts(two(), facts());
    expect(s.rows.map((r) => [r.label, r.name, r.ownsFile])).toEqual([
      ["net (dev)", "acme-net-dev", true],
      ["net (prod)", "acme-net-prod", false],
      ["app", "acme-app", true],
    ]);
    expect(s.rows[0].fileText).not.toMatch(/^estate =/m);
    expect(stateFacts(two({ choice: "state" }), facts()).several).toBe(true);
  });

  it("keeps what was said of the deployments, the ticks and the choices", () => {
    const st = two({ readChanges: { "net#dev": "2026-12-12T10:00:00Z" }, generated: { "net#dev": { "random_password.db": "accept" } }, gitAck: true });
    const back = restoreColdStart(serializeColdStart(true, st));
    expect(back.state).toEqual(st);
    expect(restoreColdStart('{"generated":{"x":{"a":"apply"}},"deployments":{"n":{"list":[{"name":1}]}}}').state.generated).toEqual({ x: {} });
  });
});

describe("running without a state, before choosing", () => {
  it("says what it needs and how it fails and comes back, in plain words", () => {
    expect(STATELESS_TERMS.join(" ")).toMatch(/permission to tag every kind of resource/);
    expect(STATELESS_TERMS.join(" ")).toMatch(/exits with status 2/);
    expect(STATELESS_TERMS.join(" ")).toMatch(/Running it again is safe: it writes only what is missing/);
    expect(STATELESS_TERMS.join(" ")).toMatch(/shows creates for everything\. Do not apply it/);
    for (const t of STATELESS_TERMS) expect(t).not.toMatch(/choudoufu|OpenTofu|terragucci/i);
  });
});

describe("the engine's contracts", () => {
  it("holds the tags ending on a lost value until it is matched, then lets the dry run through", () => {
    const doc = (entries) => ({ bar_holds: true, counts: { would_write: 2 }, entries, plan: { creates: [], deletes: [], replaces: [], generated: [{ address: "random_password.db", type: "random_password", consumers: [] }] } });
    const held = dryRunView(doc([]));
    expect(held).toMatchObject({ ready: false });
    expect(held.todo.join(" ")).toMatch(/Approving keeps that value in the records bucket/);
    expect(dryRunView(doc([{ address: "random_password.db", id: "s3cret", status: "OK" }])).ready).toBe(true);
  });

  it("gives a deployment its name on every line the person runs, apply included", () => {
    const st = { ...ticked(), deployments: { net: { asked: true, several: true, list: [{ name: "dev", varFile: "dev.tfvars", vars: "", account: "", estate: "" }] } } };
    const fx = { files, graph: { sources: [source()] }, roots: roots(root("net")), runs: runs() };
    const [u] = unitsOf(st, fx);
    expect(engineApplyLine("net", null, u, "acme-net-dev")).toBe("cd net && choudoufu apply -estate=acme-net-dev -var-file=dev.tfvars");
    expect(releaseLines("net", null, u, "acme-net-dev")).toEqual({ dry: "cd net && choudoufu live-release -estate=acme-net-dev -var-file=dev.tfvars", approve: "cd net && choudoufu live-release -estate=acme-net-dev -var-file=dev.tfvars -approve" });
    const d = doneFacts({ ...st, choice: "stateless" }, { ...fx, diff: null });
    expect(d.plans[0]).toMatchObject({ key: "net#dev", apply: expect.stringMatching(/apply -estate=/) });
    expect(estatePreview("", "acme-records", "us-east-1")).not.toMatch(/^estate =/m);
  });

  it("lists an imports file the guide removed, apart from the undo line", () => {
    const u = undoFacts([{ file: "net/imports.dev.tf", how: "removed", by: "the plan that said no changes" }, { file: "net/dev.pairs.jsonl", how: "created", by: "the matching" }], { repo: true });
    expect(u.removed).toEqual(["net/imports.dev.tf"]);
    expect(u.line).toBe("");
    expect(u.created).toEqual(["net/dev.pairs.jsonl"]);
  });
});

describe("the graph the guide reads", () => {
  it("rebuilds it after a run and on read again, so a new pairs file is counted", () => {
    expect(graphUrl(true)).toBe("/api/graphdb?rebuild=1");
    expect(graphUrl(false)).toBe("/api/graphdb");
    expect(graphUrl()).toBe("/api/graphdb");
  });
});

describe("resources with no code", () => {
  const answer = { stem: "qfl-prod-", tags: ["demo=qfl"], q: "", shown: [{ type: "aws_cloudwatch_event_rule", id: "qfl-prod-health-events", name: "qfl-prod-health-events", why: "its name starts with qfl-prod-" }], related: 1, found: 1, total: 1720, batch: [] };

  it("counts what the folder shows and what a search reaches", () => {
    const v = unclaimedView(answer);
    expect(v.count).toBe("1 look like this folder's resources. 1719 more have no code: search to see them.");
    expect(v.basis).toBe("Like this folder's: names that start with qfl-prod-, the tag demo=qfl.");
    expect(v.rows[0].text).toBe("aws_cloudwatch_event_rule qfl-prod-health-events");
    expect(unclaimedView({ ...answer, q: "lambda", found: 60, shown: Array(50).fill(answer.shown[0]) }).count).toBe('60 match "lambda". The first 50 show.');
    expect(unclaimedView(null)).toBeNull();
  });

  it("says where the generator stands: run it, drop what its error names, or read the code", () => {
    const batch = [
      { address: "aws_s3_bucket.a", id: "a" },
      { address: "aws_route_table.b", id: "rtb-b" },
    ];
    expect(generationView([], null, null).status).toBe("none");
    expect(generationView(batch, null, null)).toMatchObject({ status: "run", line: "2 import blocks wait for code. Run the generator." });
    const failed = { state: "failed", generation: { batch, written: ["aws_s3_bucket.a"], errors: ["Error: x", "with aws_route_table.b,"], failed: ["aws_route_table.b"], missing: [] } };
    expect(generationView(batch, failed, null)).toMatchObject({ status: "errors", line: "terraform stopped on aws_route_table.b. Drop it and run the generator again.", drop: [batch[1]] });
    const ok = { state: "succeeded", generation: { batch, written: ["aws_s3_bucket.a", "aws_route_table.b"], errors: [], failed: [], missing: [] } };
    expect(generationView(batch, ok, { edit: { diff: [] } })).toMatchObject({ status: "ready", line: GENERATED_SAY });
    expect(GENERATED_SAY).toBe("terraform wrote this code. Read it before you keep it.");
    // OpenTofu's code that its own plan rejects: keep it and fix it, or drop it.
    const rejected = { state: "failed", generation: { batch, written: ["aws_s3_bucket.a", "aws_route_table.b"], errors: ["Error: Conflicting configuration arguments"], failed: ["aws_route_table.b"], missing: [] } };
    expect(generationView(batch, rejected, { edit: { diff: [] }, failed: ["aws_route_table.b"] })).toMatchObject({ status: "fix", line: GENERATED_FIX, drop: [batch[1]] });
    // A batch changed since the run: run it again.
    expect(generationView(batch.slice(0, 1), ok, null).status).toBe("run");
  });

  it("keeps the picks across a reload", () => {
    const s = initialColdStartState();
    s.genPicks = { net: ["a", "b"] };
    expect(restoreColdStart(serializeColdStart(true, s)).state.genPicks).toEqual({ net: ["a", "b"] });
  });
});

describe("a live secret the apply overwrites in place", () => {
  const read = (over = {}) => ({
    imports: 2,
    creates: [],
    replaces: [],
    deletes: [],
    importReplaces: [],
    generated: [],
    importedValues: ["random_password.webhook_signing"],
    updates: [
      { address: "aws_ssm_parameter.webhook_signing_secret", attrs: ["value", "version"], unknownOnly: ["version"], sensitive: ["value"], sensitiveRefs: { value: ["random_password.webhook_signing", "random_password.webhook_signing.result"] } },
      { address: "aws_sqs_queue.q", attrs: ["delay_seconds"] },
    ],
    ...over,
  });

  it("is its own class: named by its secret, never by its neighbours, held, and not ready", () => {
    const p = planView(null, { read: read() });
    expect(p.status).toBe("secret");
    expect(p.ready).toBe(false);
    expect(p.headline).toBe("Held: the apply overwrites a live secret value. Choose for each below.");
    expect(p.overwrites).toEqual([
      {
        address: "aws_ssm_parameter.webhook_signing_secret",
        attrs: ["value"],
        from: ["random_password.webhook_signing"],
        chosen: false,
        text: "The apply overwrites the secret value of aws_ssm_parameter.webhook_signing_secret. The live one is lost.",
        refs: { value: ["random_password.webhook_signing", "random_password.webhook_signing.result"] },
        others: ["version"],
        decided: ["version"],
        keepRemoves: true,
        detail: ["The secret attribute: value.", "Its value comes from random_password.webhook_signing, which this plan imports. The import does not carry the live value. Leave random_password.webhook_signing out of state to keep it.", "The plan leaves this for the provider to decide at apply: version."],
      },
    ]);
    expect(overwriteText("a.b")).toBe("The apply overwrites the secret value of a.b. The live one is lost.");
    expect(p.real.map((c) => c.address)).toEqual(["aws_sqs_queue.q"]);
    expect(JSON.stringify(p.real)).not.toContain("webhook_signing_secret");
    expect(OVERWRITE_COURSES.keep.label).toBe("Keep the live value");
  });

  it("is not answered by the ticks, by reading every change, or by anything but its own choice", () => {
    const ticked = new Set(["aws_sqs_queue.q", "aws_ssm_parameter.webhook_signing_secret", "unread"]);
    expect(planView(null, { read: read(), ticked }).status).toBe("secret");
    expect(planView(null, { read: read(), readChanges: true }).status).toBe("secret");
    const chosen = planView(null, { read: read(), ticked, overwrite: new Set(["aws_ssm_parameter.webhook_signing_secret"]) });
    expect(chosen.status).toBe("ready");
    expect(chosen.overwrites[0].chosen).toBe(true);
  });

  it("keeps the choice to one plan, and in the stored form", () => {
    const state = { ...ticked(), overwrites: { app: { at: "t1", keys: ["aws_ssm_parameter.k"] } } };
    const back = restoreColdStart(serializeColdStart(true, state)).state;
    expect(back.overwrites).toEqual({ app: { at: "t1", keys: ["aws_ssm_parameter.k"] } });
  });

  it("says a secret set from a variable read back from this same resource is set again with the same value", () => {
    const same = read({ importedValues: [], updates: [{ address: "aws_ssm_parameter.k", attrs: ["value"], sensitive: ["value"], sensitiveRefs: { value: ["var.k"] } }] });
    const p = planView(null, { read: same, readBack: { k: "aws_ssm_parameter.k" } });
    expect(p.overwrites).toEqual([]);
    expect(p.real).toEqual([expect.objectContaining({ address: "aws_ssm_parameter.k", sameValue: true, text: "aws_ssm_parameter.k: value is set again with the same value. It was read back from this resource in this run." })]);
    expect(p.status).toBe("read-changes");
    // Read back from another resource: no proof, so it is taken to change.
    expect(planView(null, { read: same, readBack: { k: "aws_ssm_parameter.other" } }).status).toBe("secret");
  });

  it("asks about a generated secret matched from a log, and one whose pair names another value", () => {
    const doc = {
      entries: [{ address: "random_password.webhook_signing", type: "random_password", from: "log:/tmp/setup.log:2175" }, { address: "random_password.other", type: "random_password", from: "log:/tmp/setup.log:9" }],
      recovered: [{ address: "random_password.webhook_signing", found_in: { address: "aws_ssm_parameter.webhook_signing_secret", attribute: "value" }, secret: true, error: "The pairs file names another id than the value aws_ssm_parameter.webhook_signing_secret.value holds." }],
    };
    const v = recoveredView(recoveredValues(doc));
    expect(v.toChoose.map((r) => r.address)).toEqual(["random_password.webhook_signing", "random_password.other"]);
    expect(v.toChoose[0].text).toMatch(/^random_password\.webhook_signing: its import may not carry the live value\./);
    expect(v.toFill).toEqual([]);
    expect(recoveredView(recoveredValues(doc), {}, { "random_password.webhook_signing": "out", "random_password.other": "out" }).toChoose).toEqual([]);
  });
});

describe("the step chips and the landing step", () => {
  const noChanges = { noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates: [], destroys: [], replaces: [] };

  it("reads a step done only when every step before it is done, and says why on its hover", () => {
    const state = { ...ticked(), leftOut: { net: true } };
    const facts = { files, roots: roots(root("net", { pairsFile: { lines: 3 }, findings: [] }), root("app", { pairsFile: { lines: 1 }, findings: [] })), graph: { pairing: [section("net"), clean("app")] } };
    expect(doneIds(state, facts)).toEqual(["open", "check", "pair"]);
    expect([0, 1, 2, 3].map((i) => stepStatus({ ...state, step: 1 }, facts, i))).toEqual(["done", "current", "todo", "todo"]);
    expect(stepTitle(state, facts, 3)).toMatch(/Its work is here\. List comes first and is not done\.$/);
    expect(stepTitle(state, facts, 1)).not.toMatch(/Its work is here/);
  });

  it("opens on Done once every folder has its state back", () => {
    const state = { ...ticked(), choice: "state", inputs: { ...initialColdStartState().inputs, stateWhere: "local" } };
    expect(landingStep({ ...state, step: 4 }, { files, roots: roots(root("net", { plan: noChanges })) })).toBe(5);
    expect(landingStep({ ...state, step: 2 }, { files, roots: roots(root("net", { plan: noChanges })) })).toBe(5);
    expect(landingStep({ ...state, step: 4 }, { files, roots: roots(root("net")) })).toBe(4);
  });

  it("keeps each accepted change's old and new values, as the terminal does", () => {
    const view = {
      unread: [{ address: "aws_s3_bucket.a", attrs: ["tags"], values: { tags: { before: "", after: "x" } } }],
      real: [{ address: "aws_ssm_parameter.p", attrs: ["value"], values: { value: { before: "(secret)", after: "(secret)" } } }, { address: "aws_sqs_queue.q", attrs: ["delay"] }],
      overwrites: [{ address: "aws_ssm_parameter.s", attrs: ["value"] }],
    };
    expect(acceptedChanges(view, new Set(["unread", "aws_ssm_parameter.p", "aws_sqs_queue.q"]), new Set(["aws_ssm_parameter.s"]))).toEqual([
      { address: "aws_s3_bucket.a", attributes: ["tags"], kind: "unread", values: { tags: { before: "", after: "x" } } },
      { address: "aws_ssm_parameter.p", attributes: ["value"], kind: "real", values: { value: { before: "(secret)", after: "(secret)" } } },
      { address: "aws_sqs_queue.q", attributes: ["delay"], kind: "real" },
      { address: "aws_ssm_parameter.s", attributes: ["value"], kind: "overwrite" },
    ]);
  });
});

describe("listingDifferences: what differs between the listings, by name, for a terminal", () => {
  const node = (type, id) => ({ key: `aws/123456789012/us-east-2/${type}/${id}` });
  const added = [node("AWS::IAM::Role", "cs1-worker"), node("AWS::SNS::Topic", "arn:aws:sns:us-east-2:123456789012:cs1-events"), node("AWS::SQS::Queue", "https://sqs.us-east-2.amazonaws.com/123456789012/cs1-jobs"), node("AWS::SSM::Parameter", "/cs1-app/queue-url")];
  const diff = (nodes) => ({ diff: { nodes: { added: [], removed: [], changed: [], ...nodes } } });

  it("names what someone else created and says the applies did not make it", () => {
    expect(listingDifferences(diff({ added }), { lines: ["x"] })).toEqual([
      "The two listings differ in 4 resources.",
      "Between the two listings someone else created 4 resources: cs1-worker, cs1-events, cs1-jobs, /cs1-app/queue-url. The applies did not make them.",
      "None were deleted.",
      "None changed.",
      "Page 4 of the report lists each one.",
    ]);
  });

  it("names ten and counts the rest", () => {
    const many = Array.from({ length: 13 }, (_, i) => node("AWS::IAM::Role", `cs1-r${i}`));
    expect(listingDifferences(diff({ added: many }), { lines: [] })[1]).toBe("Between the two listings someone else created 13 resources: cs1-r0, cs1-r1, cs1-r2, cs1-r3, cs1-r4, cs1-r5, cs1-r6, cs1-r7, cs1-r8, cs1-r9 and 3 more. The applies did not make them.");
  });

  it("says nothing when the listings match", () => {
    expect(listingDifferences(diff({}), { lines: [] })).toEqual([]);
  });

  it("an object the first live read already found gone, and the last listing no longer holds, was deleted by nobody during the recovery", () => {
    const stale = { key: "gcp/example-project/global/monitoring.googleapis.com%2FAlertPolicy///monitoring.googleapis.com/projects/000000000000/alertPolicies/1" };
    const other = node("AWS::SQS::Queue", "really-deleted");
    const graph = { pairing: [{ root: "obs", report: { unclaimed: [{ node: stale.key, native_id: "//monitoring.googleapis.com/projects/000000000000/alertPolicies/1", reason: "The provider's read of its import id found no object: the listing still held it, so no block pairs with it." }, { node: "x", reason: "No declared instance matches it." }] } }] };
    const gone = goneAtFirstRead(graph);
    expect(gone.has(stale.key)).toBe(true);
    expect(gone.has("x")).toBe(false);
    expect(someoneElses(diff({ removed: [stale, other] }), () => false, new Set(), new Map(), () => false, gone).removed).toEqual([other]);
    // By its native id alone, as another listing spells the key.
    expect(someoneElses(diff({ removed: [{ key: "other/scope///monitoring.googleapis.com/projects/000000000000/alertPolicies/1" }] }), () => false, new Set(), new Map(), () => false, new Set(["//monitoring.googleapis.com/projects/000000000000/alertPolicies/1"])).removed).toEqual([]);
    expect(listingDifferences(diff({ removed: [stale] }), { lines: [] }, new Set(), () => false, new Map(), () => false, gone)).toEqual([]);
  });

  it("gives the terminal the names and keeps the browser's line on the drawing", () => {
    const state = { ...initialColdStartState(), choice: "state" };
    const d = doneFacts(state, { diff: diff({ added }), runs: {}, files: {}, graph: {} });
    expect(d.line).toContain("Look at the drawing below");
    expect(d.terminalLine).toContain("Between the two listings someone else created 4 resources");
    expect(d.terminalLine).not.toContain("drawing");
  });
});

describe("the account and the deployed-twice question", () => {
  it("offers the account the credentials are for, as the listing's check read it", () => {
    expect(credentialsAccount({ list: { checks: [{ key: "account", status: "fail", account: "123456789012" }] } })).toBe("123456789012");
    expect(credentialsAccount({ list: { checks: [{ key: "account", status: "pass", text: "x" }] } })).toBe("");
    expect(credentialsAccount(null)).toBe("");
  });

  it("asks whether a folder was deployed twice only on a hint, several variables files, or a yes", () => {
    expect(asksDeployments({}, { dir: "app" })).toBe(false);
    expect(asksDeployments({}, { dir: "app", tfvars: ["prod.tfvars"] })).toBe(false);
    expect(asksDeployments({}, { dir: "app", tfvars: ["prod.tfvars", "stage.tfvars"] })).toBe(true);
    expect(asksDeployments({}, { dir: "app", deploymentHint: "tags" })).toBe(true);
    expect(asksDeployments({ deployments: { app: { several: true } } }, { dir: "app" })).toBe(true);
  });
});

describe("updates the engine says apart from the writing ones", () => {
  const read = (updates) => ({ imports: 3, creates: [], replaces: [], deletes: [], importReplaces: [], generated: [], importedValues: [], updates });
  const doc = (q) => ({ plan: { quiet_updates: q } });
  const quiet = [
    { address: "aws_lambda_function.f", classes: ["unread_only"], unread_only: ["filename"] },
    { address: "aws_sqs_queue.q", classes: ["default_tags_overlap"], default_tags_overlap: ["tags.team"] },
  ];

  it("an older engine's proof classes under quiet_updates: ready with no tick, said as updates that keep every value, and never import-only", () => {
    const p = planView(null, { read: read([{ address: "aws_lambda_function.f", attrs: ["filename"], unread: ["filename"] }, { address: "aws_sqs_queue.q", attrs: ["tags"] }]), quiet: engineQuiet(doc(quiet)), applied: { doc: doc(quiet) } });
    expect(p.status).toBe("ready");
    expect(p.allQuiet).toBe(false);
    expect(p.unread).toEqual([]);
    expect(p.quietLine).toBe("2 updates keep every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
    expect(p.headline).toBe(`Ready: 3 to import, 0 to add, 2 to change, 0 to destroy. ${p.quietLine}`);
    expect(p.quiet.map((c) => c.text)).toEqual(["aws_lambda_function.f: filename is never read back from the cloud.", "aws_sqs_queue.q: tags.team repeats the provider's default tags."]);
    expect(applyEffect(p)).toBe(`This line writes the state. ${p.quietLine}`);
  });

  it("the newer engine's two lists: a state-only update takes Enter and says no provider is called; a no-value-change update says the provider still runs it; neither is asked", () => {
    const st = { plan: { quiet_updates: [{ address: "aws_ssm_parameter.p", classes: ["sensitivity_only"] }], no_value_change_updates: [] } };
    const a = planView(null, { read: read([{ address: "aws_ssm_parameter.p", attrs: ["value"] }]), quiet: engineQuiet(st), applied: { doc: st } });
    expect(a.status).toBe("ready");
    expect(a.allQuiet).toBe(true);
    expect(a.quietLine).toBe("1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider.");
    expect(applyEffect(a)).toBe(`This line writes the state. ${a.quietLine}`);
    const nv = { plan: { quiet_updates: [], no_value_change_updates: [{ address: "google_bigquery_dataset.d", classes: ["unread_only"], unread_only: ["delete_contents_on_destroy"], reason: "the provider never reads it back" }] } };
    const b = planView(null, { read: read([{ address: "google_bigquery_dataset.d", attrs: ["delete_contents_on_destroy"] }]), quiet: engineQuiet(nv), applied: { doc: nv } });
    expect(b.status).toBe("ready");
    expect(b.allQuiet).toBe(false);
    expect(b.real).toEqual([]);
    expect(b.quietLine).toBe("1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
    // Both kinds in one plan: one sentence each.
    const both = { plan: { quiet_updates: st.plan.quiet_updates, no_value_change_updates: nv.plan.no_value_change_updates } };
    const c = planView(null, { read: read([{ address: "aws_ssm_parameter.p", attrs: ["value"] }, { address: "google_bigquery_dataset.d", attrs: ["delete_contents_on_destroy"] }]), quiet: engineQuiet(both), applied: { doc: both } });
    expect(c.quietLine).toBe(`${a.quietLine} ${b.quietLine}`);
    expect(c.allQuiet).toBe(false);
  });

  it("an older engine's quiet_updates entry with a proof class reads as the no-value-change kind; one without stays state-only", () => {
    const q = engineQuiet({ plan: { quiet_updates: [{ address: "a.x", classes: ["default_tags_overlap"] }, { address: "a.y", classes: ["merged_view_unchanged"] }, { address: "a.z", classes: [] }] } });
    expect([...q.values()].map((x) => x.kind)).toEqual(["novalue", "novalue", "state"]);
  });

  it("the AWS walk's two plans: default tags repeated and a key's unread arguments keep every value, and Done counts neither as changed", () => {
    const q = [
      { address: "aws_sns_topic.digest", classes: ["default_tags_overlap"], default_tags_overlap: ["tags.owner", "tags.project"] },
      { address: "aws_kms_key.settings", classes: ["unread_only"], unread_only: ["bypass_policy_lockout_safety_check", "deletion_window_in_days"] },
    ];
    const digest = planView(null, { read: read([{ address: "aws_sns_topic.digest", attrs: ["tags"] }]), quiet: engineQuiet(doc(q)), applied: { doc: doc(q) } });
    const kms = planView(null, { read: read([{ address: "aws_kms_key.settings", attrs: ["bypass_policy_lockout_safety_check", "deletion_window_in_days"], unread: ["bypass_policy_lockout_safety_check", "deletion_window_in_days"] }]), quiet: engineQuiet(doc(q)), applied: { doc: doc(q) } });
    for (const p of [digest, kms]) {
      expect(p.status).toBe("ready");
      expect(p.allQuiet).toBe(false);
      expect(p.real).toEqual([]);
      expect(applyEffect(p)).toBe("This line writes the state. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
    }
    const accepted = { app: { changes: [{ address: "aws_sns_topic.digest", attributes: ["tags"], kind: "quiet" }, { address: "aws_kms_key.settings", attributes: ["bypass_policy_lockout_safety_check", "deletion_window_in_days"], kind: "quiet" }, { address: "aws_lambda_function.h", attributes: ["filename"], kind: "real" }] } };
    const a = appliedChanges({}, { guide: { accepted } }, [{ key: "app", done: true }]);
    const KEPT2 = "2 updates kept every value your live resources report; the provider still ran its update, so the cloud may have recorded a new modification time.";
    expect(a.line).toBe(`The applies changed 1 resource. Changed in place: aws_lambda_function.h (filename). ${KEPT2}`);
    expect(appliedChanges({}, { guide: { accepted: { app: { changes: accepted.app.changes.slice(0, 2) } } } }, [{ key: "app", done: true }]).line).toBe(KEPT2);
    // A state-only update, kept with its kind: said as one recorded in state with no provider called.
    expect(appliedChanges({}, { guide: { accepted: { app: { changes: [{ address: "aws_ssm_parameter.p", attributes: ["value"], kind: "quiet", quietKind: "state" }] } } } }, [{ key: "app", done: true }]).line).toBe("1 update changed how state marks a value's sensitivity; the apply recorded it in state and called no provider.");
  });

  it("is quiet only when the engine names every changed attribute, and names a token switch as no secret", () => {
    const q = [{ address: "kubernetes_service_account.s", classes: ["unread_only"], unread_only: ["wait_for_service_account_token"] }];
    const p = planView(null, { read: read([{ address: "kubernetes_service_account.s", attrs: ["wait_for_service_account_token", "automount_service_account_token"], unread: ["wait_for_service_account_token", "automount_service_account_token"] }]), quiet: engineQuiet(doc(q)) });
    expect(p.quiet).toEqual([]);
    expect(p.allQuiet).toBe(false);
    expect(p.updates[0].effect).not.toContain("secret");
    const all = planView(null, { read: read([{ address: "kubernetes_service_account.s", attrs: ["wait_for_service_account_token"] }]), quiet: engineQuiet(doc(q)) });
    expect(all.quiet[0].text).toBe("kubernetes_service_account.s: wait_for_service_account_token is never read back from the cloud.");
    expect(SECRET_ARG.test("db_password")).toBe(true);
    expect(SECRET_ARG.test("wait_for_service_account_token")).toBe(false);
    expect(SECRET_ARG.test("monkey")).toBe(false);
  });

  it("says the estate's cloud with its family's nouns", () => {
    setNouns({ scope: "subscription", place: "location", family: "azure" });
    try {
      const p = planView(null, { read: read([]) });
      expect(applyEffect(p)).toBe("This line writes the state. The plan changes nothing in your subscription.");
    } finally {
      setNouns({ scope: "account", place: "region", family: "aws" });
    }
  });

  it("one update the engine does not call quiet: a tick for it, and not import-only", () => {
    const p = planView(null, { read: read([{ address: "aws_lambda_function.f", attrs: ["filename"], unread: ["filename"] }, { address: "aws_sns_topic.t", attrs: ["display_name"], unread: ["display_name"] }]), quiet: engineQuiet(doc(quiet.slice(0, 1))) });
    expect(p.allQuiet).toBe(false);
    // The engine's classification wins: behold's own empty-read guess does not make the topic quiet or unread.
    expect(p.unread).toEqual([]);
    expect(p.real.map((c) => c.address)).toEqual(["aws_sns_topic.t"]);
    expect(p.status).toBe("read-changes");
  });

  it("an older engine without the field keeps behold's own reading, which never counts as import-only", () => {
    expect(engineQuiet({ plan: { updates: [] } })).toBeNull();
    const p = planView(null, { read: read([{ address: "aws_lambda_function.f", attrs: ["filename"], unread: ["filename"] }]), quiet: engineQuiet({ plan: {} }) });
    expect(p.unread.map((c) => c.address)).toEqual(["aws_lambda_function.f"]);
    expect(p.allQuiet).toBe(false);
  });
});

describe("declared blocks the engine paired with nothing", () => {
  it("are open: not listed, and picked by tags alone, unless paired or kept", () => {
    const report = {
      counts: { declared: 10, paired: 6 },
      paired: [{ address: "azurerm_resource_group.rg" }],
      kept: [{ address: "azurerm_storage_account.sa" }],
      not_listed: [{ type: "azurerm_monitor_diagnostic_setting", addresses: ["azurerm_monitor_diagnostic_setting.d"], reason: "" }, { type: "random_password", addresses: ["random_password.p"], reason: "" }],
      needs_confirmation: [{ address: "azurerm_log_analytics_workspace.w", type: "azurerm_log_analytics_workspace", reason: "tags only", candidate: { id: "/subscriptions/00000000-0000-0000-0000-000000000000/x" } }, { address: "azurerm_storage_account.sa", type: "azurerm_storage_account", reason: "tags only" }],
    };
    expect(unpairedAddresses(report)).toEqual(["azurerm_monitor_diagnostic_setting.d", "azurerm_log_analytics_workspace.w"]);
  });
});

describe("changes at Done that are not someone else's", () => {
  const K = "kubernetes/kind-x";
  const diff = {
    diff: {
      nodes: {
        added: [{ key: `${K}/ingress-nginx/v1%2FSecret/ingress-nginx/sh.helm.release.v1.ingress-nginx.v2` }, { key: `${K}/default/v1%2FConfigMap/default/stray` }],
        removed: [],
        changed: [
          { key: `${K}/cluster/metrics.k8s.io%2Fv1beta1%2FNodeMetrics/node-1`, properties: [{ path: "attrs.usage.cpu" }] },
          { key: `${K}/default/apps%2Fv1%2FDeployment/default/web`, properties: [{ path: "attrs.status.readyReplicas" }, { path: "attrs.metadata.resourceVersion" }] },
          { key: `${K}/ingress-nginx/v1%2FSecret/ingress-nginx/sh.helm.release.v1.ingress-nginx.v1`, properties: [{ path: "attrs.metadata.labels.status" }] },
          { key: `${K}/default/v1%2FConfigMap/default/hand-edited`, properties: [{ path: "attrs.data.x" }] },
        ],
      },
    },
  };
  it("says the platform's readings and status, and an applied release's own records, apart", () => {
    const names = appliedNames(["helm_release.ingress_nginx"], []);
    expect(ownChange(diff.diff.nodes.added[0], names)).toBe("record");
    expect(ownChange(diff.diff.nodes.added[0], new Set())).toBe("");
    expect(ownChange(diff.diff.nodes.changed[0], names)).toBe("reading");
    expect(ownChange(diff.diff.nodes.changed[1], names)).toBe("status");
    expect(ownChange(diff.diff.nodes.changed[3], names)).toBe("");
    const lines = listingDifferences(diff, { lines: [] }, names);
    expect(lines.join(" ")).toBe("The two listings differ in 2 resources. Between the two listings someone else created 1 resource: stray. The applies did not make it. None were deleted. 1 resource changed by someone else: hand-edited. Page 4 of the report lists each one. The applies wrote 2 of their own release revision records. 2 resources changed only in what the platform reports, readings and status: node-1, web.");
  });
});

describe("the engine's unpaired list", () => {
  it("is read when present, and the old groups only without it", () => {
    const old = { paired: [{ address: "a.x" }], not_listed: [{ type: "aws_thing", addresses: ["aws_thing.n", "random_password.p"] }], needs_confirmation: [{ address: "aws_sqs_queue.c" }] };
    expect(unpairedAddresses(old)).toEqual(["aws_thing.n", "aws_sqs_queue.c"]);
    const fresh = { ...old, not_listed: [], needs_confirmation: [], unpaired: [{ address: "aws_sqs_queue.c", status: "needs_confirmation", reason: "" }, { address: "aws_thing.n", type: "aws_thing", status: "not_listed", reason: "" }, { address: "random_password.p", status: "not_listed" }, { address: "aws_s3_bucket.u", status: "unmatched" }] };
    expect(unpairedAddresses(fresh)).toEqual(["aws_sqs_queue.c", "aws_thing.n"]);
  });

  it("names each resource whose kind the listing could not read, with the kind, the place and the lister's words", () => {
    const report = {
      paired: [{ address: "google_storage_bucket.done" }],
      cannot_tell: [
        { address: "google_pubsub_topic.t", type: "google_pubsub_topic", kinds: ["pubsub.googleapis.com/Topic"], reason: "r" },
        { address: "google_storage_bucket.done", type: "google_storage_bucket", kinds: ["storage.googleapis.com/Bucket"], reason: "r" },
      ],
      unobserved_kinds: [{ listed_type: "pubsub.googleapis.com/Topic", location: "europe-west1", verdict: "denied", detail: "PERMISSION_DENIED: pubsub.topics.list" }],
    };
    expect(cannotTellOf(report)).toEqual([{ address: "google_pubsub_topic.t", type: "google_pubsub_topic", kinds: ["pubsub.googleapis.com/Topic"], reason: "r", text: "google_pubsub_topic.t: the listing could not read pubsub.googleapis.com/Topic in europe-west1 (PERMISSION_DENIED: pubsub.topics.list). behold cannot tell whether it exists." }]);
    // The unpaired list carries the group when the engine wrote no cannot_tell list.
    expect(cannotTellOf({ unpaired: [{ address: "aws_sqs_queue.q", type: "aws_sqs_queue", status: "cannot_tell" }] }).map((x) => x.text)).toEqual(["aws_sqs_queue.q: the listing could not read its kind. behold cannot tell whether it exists."]);
    expect(cannotTellOf(undefined)).toEqual([]);
  });
});

describe("planView: an update the plan shows live already writes only the state", () => {
  it("is quiet, says why from the plan, and needs no tick", () => {
    const read = { imports: 1, creates: [], replaces: [], deletes: [], importReplaces: [], generated: [], importedValues: [], updates: [{ address: "google_pubsub_topic.dead", attrs: ["terraform_labels"], liveEqual: { terraform_labels: "effective_labels" } }] };
    const v = planView({ import: 1, add: 0, change: 1, destroy: 0 }, { read });
    expect(v.real).toEqual([]);
    // behold's own reading never takes Enter: only the engine's classification of this plan does.
    expect(v.allQuiet).toBe(false);
    expect(v.quiet[0].text).toBe("google_pubsub_topic.dead: the live value of terraform_labels already equals the code's (the plan's effective_labels).");
  });
  it("is behold's reading only when the engine classified nothing: an update the engine left out of its quiet list stays real", () => {
    const read = { imports: 1, creates: [], replaces: [], deletes: [], importReplaces: [], generated: [], importedValues: [], updates: [{ address: "google_pubsub_topic.dead", attrs: ["terraform_labels"], liveEqual: { terraform_labels: "effective_labels" } }] };
    const v = planView({ import: 1, add: 0, change: 1, destroy: 0 }, { read, quiet: new Map([["other.x", { classes: ["unread_only"], unreadOnly: ["a"], tags: [] }]]) });
    expect(v.quiet).toEqual([]);
    expect(v.real.map((r) => r.address)).toEqual(["google_pubsub_topic.dead"]);
  });
  it("planQuiet takes the engine's classification of the applied plan over its dry run's, for the same plan time only", () => {
    const run = (address) => ({ plan: { quiet_updates: [{ address, classes: ["unread_only"], unread_only: ["a"] }] } });
    const d = { planAt: "t2", importsRun: run("dry.x") };
    expect([...planQuiet(d).keys()]).toEqual(["dry.x"]);
    expect([...planQuiet({ ...d, planClass: { at: "t2", doc: run("applied.x") } }).keys()]).toEqual(["applied.x"]);
    expect([...planQuiet({ ...d, planClass: { at: "t1", doc: run("applied.x") } }).keys()]).toEqual(["dry.x"]);
    expect(planQuiet({ planAt: "t2", importsRun: null })).toBeNull();
  });
});

describe("the engine's classification of the plan being applied (live-import -classify-plan)", () => {
  const read = (updates) => ({ imports: 2, creates: [], replaces: [], deletes: [], importReplaces: [], generated: [], importedValues: [], updates });
  const view = (updates, plan, opts = {}) => {
    const d = { planAt: "t1", planClass: { at: "t1", doc: { plan: { ran: true, ...plan } } } };
    return planView(null, { read: read(updates), quiet: planQuiet(d), applied: appliedClass(d), ...opts });
  };

  it("the AWS walk: the digest topic's tags, the SNS subscription's two settings and the KMS key keep every value, and the apply is the person's typed yes", () => {
    const p = view(
      [
        { address: "aws_sns_topic.digest", attrs: ["tags"] },
        { address: "aws_sns_topic_subscription.digest", attrs: ["confirmation_timeout_in_minutes", "endpoint_auto_confirms"] },
        { address: "aws_kms_key.settings", attrs: ["bypass_policy_lockout_safety_check", "deletion_window_in_days"] },
      ],
      {
        update: 3,
        quiet_updates: [
          { address: "aws_sns_topic.digest", classes: ["merged_view_unchanged"], merged_view_unchanged: ["tags.owner:tags_all", "tags.project:tags_all"], attribute_classes: { "tags.owner:tags_all": "merged_view_unchanged", "tags.project:tags_all": "merged_view_unchanged" } },
          { address: "aws_sns_topic_subscription.digest", classes: ["unread_only"], unread_only: ["confirmation_timeout_in_minutes", "endpoint_auto_confirms"], attribute_classes: { confirmation_timeout_in_minutes: "unread_only", endpoint_auto_confirms: "unread_only" } },
          { address: "aws_kms_key.settings", classes: ["unread_only"], unread_only: ["bypass_policy_lockout_safety_check", "deletion_window_in_days"] },
        ],
        writing_updates: [],
      },
    );
    expect(p.status).toBe("ready");
    expect(p.allQuiet).toBe(false);
    expect(p.real).toEqual([]);
    expect(p.quiet.find((c) => c.address === "aws_sns_topic.digest").text).toBe("aws_sns_topic.digest: tags is already in tags_all, which the plan leaves as it is.");
    expect(applyEffect(p)).toBe("This line writes the state. 3 updates keep every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
  });

  it("the Google labels plan: terraform_labels already in effective_labels is quiet, and the fallback is not used", () => {
    const updates = ["google_pubsub_topic.events", "google_storage_bucket.data"].map((address) => ({ address, attrs: ["terraform_labels"], liveEqual: { terraform_labels: "effective_labels" } }));
    const q = (address) => ({ address, classes: ["merged_view_unchanged"], merged_view_unchanged: ["terraform_labels.demo:effective_labels", "terraform_labels.goog-terraform-provisioned:effective_labels"] });
    const p = view(updates, { update: 2, quiet_updates: [q("google_pubsub_topic.events"), q("google_storage_bucket.data")] });
    expect(p.allQuiet).toBe(false);
    expect(p.quiet.every((c) => c.quietKind === "novalue")).toBe(true);
    expect(p.quiet.every((c) => !c.quietClasses.includes("live_equal"))).toBe(true);
    expect(p.quiet[0].text).toBe("google_pubsub_topic.events: terraform_labels is already in effective_labels, which the plan leaves as it is.");
  });

  it("an update the engine says writes stays real where behold's own reading would call it quiet, and the question names what it writes", () => {
    const p = view([{ address: "google_pubsub_topic.events", attrs: ["terraform_labels"], liveEqual: { terraform_labels: "effective_labels" } }], { update: 1, quiet_updates: [], writing_updates: [{ address: "google_pubsub_topic.events", attributes: ["terraform_labels"] }] });
    expect(p.quiet).toEqual([]);
    expect(p.allQuiet).toBe(false);
    expect(p.real.map((c) => c.address)).toEqual(["google_pubsub_topic.events"]);
    expect(p.status).toBe("read-changes");
    expect(applyEffect(p)).toBe("This line writes the state. It also writes to 1 resource in your account: google_pubsub_topic.events (terraform_labels).");
  });

  it("a quiet update with a written attribute the engine names is not quiet", () => {
    const p = view([{ address: "aws_sns_topic.digest", attrs: ["tags", "display_name"] }], { update: 1, quiet_updates: [{ address: "aws_sns_topic.digest", classes: ["merged_view_unchanged"], merged_view_unchanged: ["tags.owner:tags_all"] }], writing_updates: [{ address: "aws_sns_topic.digest", attributes: ["display_name"] }] });
    expect(p.quiet).toEqual([]);
    expect(p.real[0].text).toBe("aws_sns_topic.digest: display_name");
  });

  it("an update the code did not ask for is the provider's: said so, still accept or keep", () => {
    const p = view([{ address: "example_app.a", attrs: ["policies"] }], { update: 1, quiet_updates: [], writing_updates: [{ address: "example_app.a", attributes: ["policies"], unasked: ["policies"] }] });
    expect(p.status).toBe("read-changes");
    expect(p.headline).toBe("1 update to accept or keep below.");
    expect(p.real[0]).toMatchObject({ unasked: ["policies"], unaskedAll: true, text: "example_app.a: the provider plans this; your code asks for no change (policies)" });
    expect(UNASKED_WORDS).toBe("the provider plans this; your code asks for no change");
  });

  it("a schema default filling a null is worded the same way and stays an update that writes", () => {
    const p = view([{ address: "example_token.ci", attrs: ["secret", "secret_version"] }], { update: 1, quiet_updates: [], writing_updates: [{ address: "example_token.ci", attributes: ["secret", "secret_version"], class: "default_fills_null", default_filled: ["secret_version"], unknown_after: ["secret"] }] });
    expect(p.real[0].text).toBe("example_token.ci: the provider plans this; your code asks for no change (secret, secret_version)");
    expect(p.allQuiet).toBe(false);
    expect(p.status).toBe("read-changes");
  });

  it("a partly unasked update names the attributes the code sets and those the provider plans", () => {
    const p = view([{ address: "example_app.a", attrs: ["name", "policies"] }], { update: 1, quiet_updates: [], writing_updates: [{ address: "example_app.a", attributes: ["name", "policies"], unasked: ["policies"] }] });
    expect(p.real[0]).toMatchObject({ unaskedAll: false, text: "example_app.a: your code sets name; the provider plans policies" });
  });

  it("an engine that sends no unasked list words the update as before", () => {
    const p = view([{ address: "example_app.a", attrs: ["policies"] }], { update: 1, quiet_updates: [], writing_updates: [{ address: "example_app.a", attributes: ["policies"] }] });
    expect(p.real[0].text).toBe("example_app.a: policies");
    expect(p.real[0].unasked).toBeUndefined();
  });

  it("computed-only updates are said, never quiet, never Enter, and not counted against a clean plan", () => {
    const comp = { address: "aws_lambda_function.f", attrs: ["last_modified"] };
    const only = view([comp], { update: 1, computed_unknown_updates: [{ address: "aws_lambda_function.f", attributes: ["last_modified"] }] }, { read: { ...read([comp]), imports: 0 } });
    expect(only.applied).toBe(true);
    expect(only.line).toBe(`The state matches what is live. 1 update (aws_lambda_function.f): the provider plans this on every run; your code asks for no change.`);
    const mixed = view([comp, { address: "aws_kms_key.settings", attrs: ["deletion_window_in_days"] }], { update: 2, quiet_updates: [{ address: "aws_kms_key.settings", classes: ["unread_only"], unread_only: ["deletion_window_in_days"] }], computed_unknown_updates: [{ address: "aws_lambda_function.f", attributes: ["last_modified"] }] });
    expect(mixed.allQuiet).toBe(false);
    expect(mixed.real).toEqual([]);
    expect(mixed.status).toBe("ready");
    expect(mixed.computed[0].effect).toBe(COMPUTED_WORDS);
    expect(applyEffect(mixed)).toBe("This line writes the state. 1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time. 1 update (aws_lambda_function.f): the provider plans this on every run; your code asks for no change.");
  });

  it("only the classification of this very plan counts: one for an older plan, or the dry run's, never takes Enter", () => {
    const u = [{ address: "aws_kms_key.settings", attrs: ["deletion_window_in_days"] }];
    const plan = { plan: { quiet_updates: [{ address: "aws_kms_key.settings", classes: ["unread_only"], unread_only: ["deletion_window_in_days"] }] } };
    const stale = { planAt: "t2", planClass: { at: "t1", doc: plan } };
    expect(appliedClass(stale)).toBeNull();
    const p = planView(null, { read: read(u), quiet: planQuiet({ ...stale, importsRun: plan }), applied: appliedClass(stale) });
    expect(p.quiet.length).toBe(1);
    expect(p.allQuiet).toBe(false);
  });
});

describe("applyEffect: one list names every resource the apply changes", () => {
  it("names the overwritten secrets beside the updates", () => {
    const p = { counts: { add: 0, change: 3, destroy: 0 }, updates: [{ address: "cloudflare_d1_database.jobs" }], overwrites: [{ address: "cloudflare_workers_script.api" }, { address: "cloudflare_zero_trust_tunnel_cloudflared.t" }], generated: [] };
    expect(applyEffect(p)).toBe("This line writes the state. It also changes 3 resources in your account: cloudflare_d1_database.jobs, cloudflare_workers_script.api, cloudflare_zero_trust_tunnel_cloudflared.t.");
  });
});

describe("Done and the report compare each family's listings", () => {
  it("asks one comparison per listed scope, and merges them with each key naming its scope", () => {
    const runs = { runs: { list: { result: { scopeKey: "cloud/aws/111/x", version: "a1" } }, relist: { result: { version: "a2" } }, "list:kubernetes": { result: { scopeKey: "cloud/kubernetes/c1/d", version: "k1" } }, "relist:kubernetes": { result: { version: "k2" } } } };
    expect(diffRequests(runs, {})).toEqual([
      { scope: "cloud/aws/111/x", from: "a1", to: "a2" },
      { scope: "cloud/kubernetes/c1/d", from: "k1", to: "k2" },
    ]);
    const m = mergeDiffs([
      { diff: { unchanged: true, nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] },
      { diff: { unchanged: false, nodes: { added: [{ key: "cloud/kubernetes/c1/default/v1/ConfigMap/x" }], removed: [], changed: [] } }, tagChanges: [{ key: "k" }] },
    ]);
    expect(m.diff.unchanged).toBe(false);
    expect(m.diff.nodes.added).toEqual([{ key: "cloud/kubernetes/c1/default/v1/ConfigMap/x" }]);
    expect(m.tagChanges).toEqual([{ key: "k" }]);
    expect(mergeDiffs([null])).toBeNull();
  });
});

describe("keep for a live secret: only where ignoring it removes the whole update", () => {
  it("is offered when the rest only goes unknown, and not when the update writes another attribute", () => {
    const u = (extra) => ({ address: "aws_ssm_parameter.k", attrs: ["value", ...extra.attrs], unknownOnly: extra.unknown, sensitive: ["value"], sensitiveRefs: { value: ["var.k"] } });
    expect(secretUpdates([u({ attrs: ["version"], unknown: ["version"] })]).overwrites[0].keepRemoves).toBe(true);
    expect(secretUpdates([u({ attrs: ["description"], unknown: [] })]).overwrites[0].keepRemoves).toBe(false);
    expect(secretUpdates([u({ attrs: [], unknown: [] })]).overwrites[0].keepRemoves).toBe(true);
  });
});

describe("a resource with several candidates of the same name, on each family", () => {
  const FAMS = {
    aws: { node: (i) => `aws/123456789012/us-east-1/AWS::CloudWatch::Alarm/a-${i}`, listedType: "AWS::CloudWatch::Alarm", nouns: { scope: "account", place: "region" } },
    gcp: { node: (i) => `gcp/example-project/global/monitoring.googleapis.com%2FAlertPolicy///monitoring.googleapis.com/projects/0/alertPolicies/${i}`, listedType: "monitoring.googleapis.com/AlertPolicy", nouns: { scope: "project", place: "location" } },
    azure: { node: (i) => `azure/00000000-0000-0000-0000-000000000000/eastus/microsoft.insights%2Fmetricalerts//subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg/providers/microsoft.insights/metricalerts/a-${i}`, listedType: "microsoft.insights/metricalerts", nouns: { scope: "subscription", place: "location" } },
    kubernetes: { node: (i) => `kubernetes/kind-example/default/ConfigMap/a-${i}`, listedType: "ConfigMap", nouns: { scope: "cluster", place: "namespace" } },
    cloudflare: { node: (i) => `cloudflare/00000000000000000000000000000000/global/dns_record/a-${i}`, listedType: "dns_record", nouns: { scope: "account", place: "zone" } },
  };
  const NAMES = { aws: /\bAWS\b/, gcp: /\bGoogle\b|\bGCP\b/, azure: /\bAzure\b/, kubernetes: /\bKubernetes\b/, cloudflare: /\bCloudflare\b/ };
  const CONSOLES = { aws: "The AWS console", gcp: "The Google Cloud console", azure: "The Azure portal", cloudflare: "The Cloudflare dashboard" };
  for (const [fam, f] of Object.entries(FAMS)) {
    it(`${fam}: each candidate shows the engine's id and its creation time; the screen names no other family`, () => {
      setNouns({ ...f.nouns, family: fam });
      try {
        // Four objects of one name: only the engine's ids, and the time each was made, tell them apart.
        const cands = [1, 2, 3, 4].map((i) => ({ node: f.node(i), listedType: f.listedType, name: "example rejected ssh", tags: {}, id: `example/alerts/${1000 + i}`, line: JSON.stringify({ address: "x.y", id: `example/alerts/${1000 + i}`, from: "hand" }) }));
        const v = strangerItem({ address: "x.y", candidates: cands });
        expect(v.candidates.map((c) => c.text)).toEqual([1, 2, 3, 4].map((i) => `example rejected ssh, id example/alerts/${1000 + i}`));
        // The console sentence names the family's own console, or none.
        if (CONSOLES[fam]) expect(v.reason).toContain(`${CONSOLES[fam]} shows more about each one.`);
        else expect(v.reason).not.toMatch(/console|portal|dashboard/);
        const said = [v.text, v.reason, ...v.candidates.map((c) => c.text)].join("\n");
        for (const [other, re] of Object.entries(NAMES)) if (other !== fam) expect(said, other).not.toMatch(re);
        // A creation time the rows carry, when it differs, tells them apart.
        const timed = strangerItem({ address: "x.y", candidates: cands.map((c, i) => ({ ...c, createTime: `2026-01-0${i + 1}T00:00:00Z` })) });
        expect(timed.candidates[0].text).toBe("example rejected ssh, id example/alerts/1001, created 2026-01-01T00:00:00Z");
      } finally {
        setNouns({ scope: "account", place: "region", family: "aws" });
      }
    });
  }
});

describe("one object listed under two spellings of its id", () => {
  const SUB = "00000000-0000-0000-0000-000000000000";
  const farm = (spelling) => ({ key: `azure/${SUB}/eastus/Microsoft.Web%2FserverFarms//subscriptions/${SUB}/resourceGroups/rg/providers/Microsoft.Web/${spelling}/example-plan`, kind: "azure", listedType: "Microsoft.Web/serverFarms", location: "eastus" });
  it("is neither created nor deleted where the family's ids are case-blind, and stays both where they are not", () => {
    const diff = { diff: { nodes: { added: [farm("serverFarms")], removed: [farm("serverfarms")], changed: [] } } };
    const r = someoneElses(diff);
    expect(r.added).toEqual([]);
    expect(r.removed).toEqual([]);
    // An AWS key differing only in case is two objects.
    const aws = (id) => ({ key: `aws/123456789012/us-east-1/AWS::S3::Bucket/${id}`, kind: "aws", listedType: "AWS::S3::Bucket", location: "us-east-1" });
    const r2 = someoneElses({ diff: { nodes: { added: [aws("Example")], removed: [aws("example")], changed: [] } } });
    expect(r2.added.length).toBe(1);
    expect(r2.removed.length).toBe(1);
  });
});

describe("the blocks a folder's leave-outs set aside, and the old backend's follow-ups on a cluster", () => {
  it("lists each block set aside in the folder's own files and not put back, readers included", () => {
    const facts = { guide: { codeEdits: [
      { kind: "set_aside", file: "edge/main.tf", address: "helm_release.web" },
      { kind: "set_aside", file: "edge/main.tf", address: "tls_private_key.k" },
      { kind: "set_aside", file: "edge/main.tf", address: "kubernetes_secret_v1.tls" },
      { kind: "set_aside", file: "edge/main.tf", address: "kubernetes_secret_v1.old", removed: true },
      { kind: "set_aside", file: "edge/sub/x.tf", address: "aws_vpc.v" },
      { kind: "ignore_changes", file: "edge/main.tf", address: "aws_vpc.w" },
      { kind: "set_aside", file: "main.tf", address: "aws_vpc.root" },
    ] } };
    expect(asideBlocksIn(facts, "edge")).toEqual(["helm_release.web", "tls_private_key.k", "kubernetes_secret_v1.tls"]);
    expect(asideBlocksIn(facts, ".")).toEqual(["aws_vpc.root"]);
    expect(asideBlocksIn({}, "edge")).toEqual([]);
  });
  it("names the cluster's credentials on an estate of clusters only, the cloud's role or keys elsewhere", () => {
    expect(oldBackendSteps("h", ["kubernetes"])).toContain("Remove the cluster credentials it used.");
    expect(oldBackendSteps("h", ["kubernetes"]).join(" ")).not.toContain("cloud");
    expect(oldBackendSteps("h", ["aws", "kubernetes"])).toContain("Remove the cloud role or keys it used.");
    expect(oldBackendSteps("h", ["aws"])).toContain("Remove the cloud role or keys it used.");
  });
});

// The Cloudflare walk: a recovery whose own apply updated a service token and planned a D1 update on every run.
describe("a Cloudflare recovery's own writes and every-run updates", () => {
  const TOKEN = "cloudflare_zero_trust_access_service_token.ci";
  const D1 = "cloudflare_d1_database.app";
  const tokenId = "00000000-0000-0000-0000-000000000001";
  const dbId = "00000000-0000-0000-0000-000000000002";
  const node = (kind, id) => `cloudflare/000000/account/${encodeURIComponent(kind)}/${id}`;
  const pairing = [{ root: ".", file: "pairs.jsonl", report: { paired: [{ address: TOKEN, node: node("access/service_tokens", tokenId), native_id: tokenId }, { address: D1, node: node("d1/database", dbId), native_id: dbId }] } }];
  const facts = (changes) => ({ files: { roots: [{ dir: "." }] }, graph: { pairing }, guide: { accepted: { ".": { changes } } } });
  const state = {};

  it("counts an accepted secret update and an every-run update as the recovery's own writes", () => {
    const changes = [{ address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true }, { address: D1, attributes: ["read_replication"], kind: "computed" }];
    for (const of of [touchedOf, wroteOf]) {
      const t = of(state, facts(changes));
      expect(t(node("access/service_tokens", tokenId))).toBe(true);
      expect(t(node("d1/database", dbId))).toBe(true);
      expect(t(node("d1/database", "00000000-0000-0000-0000-000000000003"))).toBe(false);
    }
  });

  it("lists them under the recovery's changes, the secret as the provider's update with no value shown", () => {
    const a = appliedChanges({}, facts([{ address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true }, { address: D1, attributes: ["read_replication"], kind: "computed" }]), [{ key: ".", done: true }]);
    expect(a.line).toContain(`${SECRET_UPDATED} on ${TOKEN}; the plan did not show the value of client_secret.`);
    expect(a.line).not.toContain("state does not hold");
    // The state read holds no value for it: the line says so, and claims nothing more of the secret.
    const held = appliedChanges({}, { ...facts([{ address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true }]), run: { units: [{ keptLive: [`${TOKEN}.client_secret`] }] } }, [{ key: ".", done: true }]);
    expect(held.line).toContain(`The provider's update ran on ${TOKEN}; the plan did not show the value of client_secret, and state does not hold it.`);
    expect(held.line).not.toMatch(/Secret updated|new value/);
    expect(a.line).toContain(`The provider's update ran on ${D1} (read_replication); terraform plan shows it again on every run, and your code asks for no change.`);
    expect(a.line).not.toContain("recorded in state");
    expect(a.line).not.toContain("lost");
  });

  it("is one test of a plan of only every-run updates, said in one line", () => {
    const doc = { plan: { computed_unknown_updates: [{ address: D1 }] } };
    expect(everyRunOnly({ import: 0, add: 0, change: 1, destroy: 0 }, doc)).toEqual([D1]);
    expect(everyRunOnly({ import: 0, add: 1, change: 1, destroy: 0 }, doc)).toBeNull();
    expect(everyRunOnly({ import: 0, add: 0, change: 2, destroy: 0 }, doc)).toBeNull();
    expect(everyRunOnly({ import: 0, add: 0, change: 1, destroy: 0 }, { plan: {} })).toBeNull();
    expect(planSettled({ noChanges: false, everyRun: [D1] })).toBe(true);
    expect(planSettled({ noChanges: false })).toBe(false);
    expect(everyRunLine([D1])).toBe(`1 resource plans an update on every run that your code does not ask for: ${D1}.`);
    expect(everyRunLine([D1, TOKEN])).toBe(`2 resources plan an update on every run that your code does not ask for: ${D1}, ${TOKEN}.`);
    expect(everyRunLine([])).toBe("");
  });

  it("says an every-run update the applies ran once, with its attributes, and plans of only such updates apart from plans with no changes", () => {
    expect(everyRunRanLine([{ address: D1, attributes: ["file_size"] }, { address: D1, attributes: ["version"] }])).toBe(`The provider's update ran on ${D1} (file_size, version); terraform plan shows it again on every run, and your code asks for no change.`);
    expect(everyRunRanLine([])).toBe("");
    expect(plansShowWords([{ noChanges: false, everyRun: [D1] }])).toBe("1 of 1 plan shows only the provider's every-run update");
    expect(plansShowWords([{ noChanges: true }, { noChanges: true }])).toBe("2 of 2 plans show no changes");
    expect(plansShowWords([{ noChanges: true }, { noChanges: false, everyRun: [D1, TOKEN] }, {}])).toBe("1 of 3 plans show no changes and 1 shows only the provider's every-run updates");
  });

  it("says every sentence about a final plan from one fact: zero changes, only every-run updates, other", () => {
    expect([planFact({ noChanges: true }), planFact({ noChanges: false, everyRun: [D1] }), planFact({ noChanges: false, change: 1 }), planFact(null)]).toEqual(["none", "every-run", "other", "other"]);
    expect(planShowsText({ noChanges: true })).toBe("no changes");
    expect(planShowsText({ noChanges: false, everyRun: [D1] })).toBe("only the provider's every-run update");
    expect(planShowsText([{ noChanges: false, everyRun: [D1] }, { noChanges: false, everyRun: [TOKEN] }])).toBe("only the provider's every-run updates");
    expect(planShowsText([{ noChanges: true }, { noChanges: false, everyRun: [D1] }])).toBe("no changes or only the provider's every-run update");
    expect(exitCodeLine([{ noChanges: true }])).toBe("terraform plan -detailed-exitcode exits 0.");
    expect(exitCodeLine([{ noChanges: false, everyRun: [D1] }])).toBe("terraform plan -detailed-exitcode exits 2, for the every-run update alone.");
    expect(exitCodeLine([{ noChanges: true }, { noChanges: false, everyRun: [D1, TOKEN] }])).toBe("terraform plan -detailed-exitcode exits 0 where the plan shows no changes, and 2, for the every-run updates alone, where it shows only the provider's every-run updates.");
    expect(exitCodeLine([{ noChanges: false, change: 1 }])).toBe("");
    expect(platformLine([])).toBe("");
  });

  it("names a resource whose listing changed only in what the platform reports by its address, its name after it", () => {
    const Z = "00000000000000000000000000000000";
    const key = `cloudflare/${Z}/account/r2%2Fbuckets%2Fdomains%2Fcustom/cs1-data/cs1-files.example.com`;
    const diff = { diff: { nodes: { added: [], removed: [], changed: [{ key, properties: [{ path: "attrs.status.ownership" }] }] } } };
    const pairing = [{ report: { paired: [{ address: "cloudflare_r2_custom_domain.data", node: key }] } }];
    const said = listingDifferences(diff, { lines: [] }, new Set(), () => false, new Map(), () => false, new Set(), pairedAddressOf(pairing)).join(" ");
    expect(said).toContain("1 resource changed only in what the platform reports, readings and status: cloudflare_r2_custom_domain.data (cs1-files.example.com).");
  });

  it("raises no listings-differ line for a change the recovery's own apply made, the provider-decided update of a token included", () => {
    const key = node("access/service_tokens", tokenId);
    const diff = { diff: { nodes: { added: [], removed: [], changed: [{ key, properties: [{ path: "attrs.expires_at", before: "2027-12-15T08:54:21Z", after: "2027-12-15T09:02:56Z" }, { path: "attrs.updated_at", before: "2026-12-15T08:54:21Z", after: "2026-12-15T09:02:56Z" }] }] } } };
    const f = { ...facts([{ address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true }]), diff };
    const d = doneFacts({ ...initialColdStartState(), choice: "state" }, { ...f, runs: {} });
    expect(d.line).not.toMatch(/listings differ|drawing/);
    expect(d.terminalLine).toBe("");
    expect(d.listings).toMatchObject({ differ: false, created: [], deleted: [], changed: [] });
  });

  it("names each difference nobody here made, by address or name, with no pointer at a drawing the terminal and the JSON do not show", () => {
    const other = node("access/service_tokens", "00000000-0000-0000-0000-000000000009");
    const diff = { diff: { nodes: { added: [{ key: node("d1/database", "00000000-0000-0000-0000-000000000003"), attrs: { name: "scratch" } }], removed: [], changed: [{ key: node("d1/database", dbId), properties: [{ path: "attrs.name", before: "a", after: "b" }] }, { key: other, properties: [{ path: "attrs.name", before: "x", after: "y" }] }] } } };
    const d = doneFacts({ ...initialColdStartState(), choice: "state" }, { ...facts([]), diff, runs: {} });
    expect(d.listings).toMatchObject({ differ: true, created: ["scratch"], deleted: [], changed: [`${D1} (${dbId})`, "00000000-0000-0000-0000-000000000009"] });
    expect(d.terminalLine).toContain("The two listings differ in 3 resources.");
    expect(d.terminalLine).toContain(`2 resources changed by someone else: ${D1} (${dbId}), 00000000-0000-0000-0000-000000000009.`);
    expect(d.terminalLine).toContain(LISTINGS_SEE);
    expect(d.terminalLine).not.toMatch(/drawing|below/);
    // The browser's page draws them: its line points there.
    expect(d.line).toContain("Look at the drawing below");
    // One reading for Done and the report: the same lists from the same differences.
    const r = listingsReading(someoneElses(diff), pairedAddressOf(pairing));
    expect(r).toMatchObject({ differ: true, created: d.listings.created, changed: d.listings.changed });
  });

  it("never names an object a listing marks as the platform's own as someone else's: created, deleted or changed, it is said once in its own group", () => {
    const Z = "00000000000000000000000000000000";
    const rs = (id) => `cloudflare/${Z}/example.com/zones%2Frulesets/${id}`;
    const made = rs("00000000000000000000000000000001");
    const gone = rs("00000000000000000000000000000002");
    const moved = rs("00000000000000000000000000000003");
    const why = "its kind is managed: the platform made it and keeps it";
    const diff = { diff: { nodes: { added: [{ key: made }], removed: [{ key: gone }], changed: [{ key: moved, properties: [{ path: "attrs.version", before: "1", after: "2" }] }] } }, platformMade: { [made]: why, [gone]: why, [moved]: why } };
    const d = someoneElses(diff);
    expect([d.added, d.removed, d.changed]).toEqual([[], [], []]);
    expect(d.own.platformMade.map((x) => x.change)).toEqual(["changed", "created", "deleted"]);
    const r = listingsReading(d);
    expect(r).toMatchObject({ differ: false, created: [], deleted: [], changed: [] });
    expect(r.platformMade).toHaveLength(3);
    expect(r.lines).toEqual(["The platform itself made 1 resource, removed 1 and changed 1 between the two listings: 00000000000000000000000000000003, 00000000000000000000000000000001, 00000000000000000000000000000002."]);
    expect(r.lines.join(" ")).not.toMatch(/someone else|listings differ/);
    // Unmarked, the same differences are someone else's.
    const plain = listingsReading(someoneElses({ diff: diff.diff }));
    expect(plain).toMatchObject({ differ: true, created: ["00000000000000000000000000000001"], deleted: ["00000000000000000000000000000002"] });
    // A marked object this recovery's apply touched stays the recovery's.
    expect(someoneElses(diff, (k) => k === made).own.platformMade.map((x) => x.change)).toEqual(["changed", "deleted"]);
    expect(platformMadeLine([{ node: { key: made }, change: "created" }, { node: { key: gone }, change: "deleted" }])).toBe("The platform itself made 1 resource and removed 1 between the two listings: 00000000000000000000000000000001, 00000000000000000000000000000002.");
    expect(platformMadeLine([{ node: { key: moved }, change: "changed" }, { node: { key: made }, change: "changed" }])).toBe("The platform itself changed 2 resources between the two listings: 00000000000000000000000000000003, 00000000000000000000000000000001.");
    expect(platformMadeLine([])).toBe("");
  });

  it("on Done: the platform's own group on a line of its own after the differences, and none changed said of the code's settings beside a platform reading", () => {
    const Z = "00000000000000000000000000000000";
    const made = `cloudflare/${Z}/example.com/zones%2Frulesets/00000000000000000000000000000001`;
    const stray = node("d1/database", "00000000-0000-0000-0000-000000000003");
    const domain = `cloudflare/${Z}/account/r2%2Fbuckets%2Fdomains%2Fcustom/cs1-data/cs1-files.example.com`;
    const diff = { diff: { nodes: { added: [{ key: made }, { key: stray, attrs: { name: "scratch" } }], removed: [], changed: [{ key: domain, properties: [{ path: "attrs.status.ownership" }] }] } }, platformMade: { [made]: "its kind is managed: the platform made it and keeps it" } };
    const d = doneFacts({ ...initialColdStartState(), choice: "state" }, { ...facts([]), diff, runs: {} });
    expect(d.listings).toMatchObject({ differ: true, created: ["scratch"], platformMade: ["00000000000000000000000000000001"] });
    const [differs, own] = d.terminalLine.split("\n");
    expect(differs).toContain("Between the two listings someone else created 1 resource: scratch.");
    expect(differs).toContain("None changed in what your code sets.");
    expect(differs).not.toMatch(/None changed\.|platform/);
    expect(own).toBe("The platform itself made 1 resource between the two listings: 00000000000000000000000000000001. 1 resource changed only in what the platform reports, readings and status: cs1-files.example.com.");
    // With no platform reading, "None changed." stays as it was.
    const bare = doneFacts({ ...initialColdStartState(), choice: "state" }, { ...facts([]), diff: { diff: { nodes: { added: [{ key: stray, attrs: { name: "scratch" } }], removed: [], changed: [] } } }, runs: {} });
    expect(bare.terminalLine).toContain("None changed. ");
  });

  it("names a value the plan sets for a known, non-secret attribute the secret update also changes", () => {
    const u = { address: TOKEN, attrs: ["client_secret", "client_secret_version", "expires_at"], unknownOnly: ["expires_at"], sensitive: ["client_secret"], sensitiveUnknown: ["client_secret"], sensitiveRefs: {}, values: { client_secret: { before: "(secret)", after: "(secret)" }, client_secret_version: { after: "1" } } };
    const o = secretUpdates([u]).overwrites[0];
    expect(o.detail).toContain("It also changes client_secret_version to 1.");
    expect(o.detail).toContain("The plan leaves this for the provider to decide at apply: expires_at.");
    expect(secretUpdates([{ ...u, values: {} }]).overwrites[0].detail).toContain("It also changes client_secret_version.");
  });

  it("words the attributes a plan marks known after apply as the provider's to decide, in the question and in Done", () => {
    const u = { address: TOKEN, attrs: ["client_secret", "client_secret_version", "enabled", "expires_at", "name"], unknownOnly: ["client_secret_version", "enabled", "expires_at"], sensitive: ["client_secret"], sensitiveUnknown: ["client_secret"], sensitiveRefs: {} };
    const o = secretUpdates([u]).overwrites[0];
    expect(o.decided).toEqual(["client_secret_version", "enabled", "expires_at"]);
    expect(o.detail).toContain("It also changes name.");
    expect(o.detail).toContain("The plan leaves these for the provider to decide at apply: client_secret_version, enabled, expires_at.");
    expect(o.detail.join(" ")).not.toMatch(/also changes [^.]*expires_at/);
    expect(providerDecidesLine(["expires_at"])).toBe("The plan leaves this for the provider to decide at apply: expires_at.");
    expect(providerDecidesLine([])).toBe("");
    const a = appliedChanges({}, facts([{ address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true, decided: ["expires_at"] }]), [{ key: ".", done: true }]);
    expect(a.line).toContain(secretRanLine(TOKEN, ["client_secret"], false, ["expires_at"]));
    expect(a.line).toContain("The plan leaves this for the provider to decide at apply: expires_at.");
  });

  it("lists the new files left once, for Done and the Undo page, and says to delete an applied imports file", () => {
    const changes = [{ status: "??", file: ".terraform.lock.hcl" }, { status: "??", file: "imports.tf" }, { status: "??", file: "notes.txt" }, { status: " M", file: "main.tf" }, { status: "??", file: "cold-start-record/imports.tf" }];
    const written = [{ file: "imports.tf", how: "created" }, { file: "main.tf", how: "edited" }];
    expect(newFilesLeft(changes, written)).toEqual({ files: [".terraform.lock.hcl", "imports.tf"], record: true });
    expect(newFilesLeft(null, [...written, { file: ".terraform.lock.hcl", how: "created" }]).files).toEqual(["imports.tf", ".terraform.lock.hcl"]);
    expect(importsDeleteLine([".terraform.lock.hcl", "imports.tf", "pairs.jsonl"])).toBe("Delete imports.tf once you have committed: the imports are in state.");
    expect(importsDeleteLine(["pairs.jsonl"])).toBe("");
  });

  it("knows a secret's empty read from the import's read in hand, so no read back is offered for it", () => {
    const row = { key: ".", findings: [{ kind: "sensitive_variable", address: "var.tunnel_secret" }] };
    const v = valuesFacts(row, {}, [{ variable: "tunnel_secret", address: "cloudflare_zero_trust_tunnel_cloudflared.t", attribute: "tunnel_secret", read: "empty" }]);
    expect(v.vars[0]).toMatchObject({ name: "tunnel_secret", secret: true, readable: false, emptyRead: "cloudflare_zero_trust_tunnel_cloudflared.t.tunnel_secret" });
    expect(valuesFacts(row, {}, []).vars[0].emptyRead).toBeUndefined();
  });

  it("says a line in behold's image as terraform's own -chdir", () => {
    expect(chdirLine("cd app && terraform plan")).toBe("terraform -chdir=app plan");
    expect(chdirLine("terraform plan")).toBe("terraform plan");
  });

  it("names each secret argument kept live once, and drops one whose ignore was taken out", () => {
    const edits = [
      { kind: "ignore_changes", address: "cloudflare_zero_trust_tunnel_cloudflared.t", attributes: ["tunnel_secret"], secret: true },
      { kind: "ignore_changes", address: "cloudflare_zero_trust_tunnel_cloudflared.t", attributes: ["tunnel_secret"], secret: true },
      { kind: "ignore_changes", address: "cloudflare_workers_script.w", attributes: ["bindings"] },
      { kind: "ignore_changes", address: TOKEN, attributes: ["client_secret"], secret: true },
      { kind: "ignore_changes", address: TOKEN, attributes: ["client_secret"], removed: true },
    ];
    expect(keptLiveArgs(edits)).toEqual(["cloudflare_zero_trust_tunnel_cloudflared.t.tunnel_secret"]);
    expect(keptLiveLine(edits)).toBe("Kept live, not in state: cloudflare_zero_trust_tunnel_cloudflared.t.tunnel_secret.");
    expect(keptLiveLine([])).toBe("");
  });

  it("words a secret the plan shows unknown from the plan, and says when no edit clears it", () => {
    const u = { address: TOKEN, attrs: ["client_secret"], sensitive: ["client_secret"], sensitiveUnknown: ["client_secret"], sensitiveRefs: {} };
    const o = secretUpdates([u], { unasked: new Map([[TOKEN, ["client_secret"]]]) }).overwrites[0];
    expect(o.unknown).toBe(true);
    expect(o.text).toContain("the provider decides this value at apply; the plan does not show it");
    expect(o.text).not.toContain("gone");
    expect(o.noEdit).toBe(true);
    expect(o.keepRemoves).toBe(false);
    expect(o.detail.join(" ")).toContain("No edit of the code clears this update");
    expect(OVERWRITE_COURSES.update.cost).toContain("The provider decides this value at apply; the plan does not show it.");
    // A known new value is still the write of a secret, never worded as unknown.
    const known = secretUpdates([{ ...u, sensitiveUnknown: [] }]).overwrites[0];
    expect(known.unknown).toBeUndefined();
    expect(known.keepRemoves).toBe(true);
  });
});
