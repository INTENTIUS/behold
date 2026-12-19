/**
 * behold server — a read-mostly control plane, delegated writes on top.
 *
 * Most of the API only reads (`chant graph`, `chant lifecycle plan`, …). Writes
 * are never done in-process: behold *triggers* them and streams what the
 * executor reports, holding no apply creds itself — `/api/ops/:name/run` (Sync/
 * Adopt, your committed `*.op.ts` Ops), `/api/rollback` (a `lifecycle rollback`
 * PR), and, since M3 (#54), `/api/apply` (`chant run <target> --components
 * --env <env> --events-json`, the observe, reconcile, apply dial's write
 * step). All three share one running-guard (src/op-runner.ts's OpRunner) — at
 * most one delegated action in flight at a time. See README "Read-only core,
 * delegated gated writes".
 */
import { Hono, type Context, type Next } from "hono";
import { isReadBudgetRefusal, withReadSignal } from "./read-scheduler.ts";
import { resolveSubstrateTargets } from "./targets.ts";
import { loadKubeconfig, resolveK8sTarget, type K8sTarget } from "./k8s-target.ts";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import { dotsPreviewRoutes, type DotsPreviewOptions } from "./dots-preview.ts";
import { serve } from "@hono/node-server";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { listRecents, addRecent } from "./recents.ts";
import type { GraphIR, IRNode } from "@intentius/chant";
import {
  graphIr,
  memberTakesTraffic,
  clusterRootGraphIr,
  componentGraphIr,
  componentStatus,
  compareEnvs,
  ciPipeline,
  type CiPipeline,
  ciForgeFor,
  type CiForge,
  lifecyclePlan,
  lifecycleDiffLive,
  runChantRaw,
  readsInFlight,
  stackGraph,
  resolveChant,
  meetsFloor,
  graphPath,
  ChantCliError,
  classifyChantFailure,
  type GraphOptions,
  type ChantFailure,
} from "./chant.ts";
import { mergeClusterRoot, runningK3dClusters } from "./cluster-root.ts";
import { synthesizeHelmReleases, discoverReleaseUnits } from "./helm-releases.ts";
import { ghReady, resolveWorkflow, dispatchAndFollow, followRun, joinCiProgress } from "./gh-run.ts";
import { saveDispatchedRun, readDispatchedRun, concludeDispatchedRun, type DispatchedRun } from "./ci-run-store.ts";
import { joinComponentStatus, joinTickVerdicts, componentStatusColor } from "./component-status.ts";
import { reclassifyOverlay, pruneImports, attachRuntimeContainment, pruneRuntimeChildren } from "./overlay.ts";
import { deriveGraphEdges } from "./chant-edges.ts";
import { addK8sDeclaredEdges } from "./k8s-edges.ts";
import { applyHelmArtifacts } from "./helm-artifacts.ts";
import { applyHelmRenderDrift, readHelmRenderDrift } from "./helm-drift.ts";
import { addClusterAnchorEdges } from "./cluster-anchor.ts";
import { projectTopology } from "./logical.ts";
import { memberPrefixes, simplifyNesting } from "./logical-simplify.ts";
import { addCompositeDepsCounted } from "./composite-deps.ts";
import { notesFor, danglingNote, tierMismatchNote, namespaceMismatchNote, namespaceJoinNote, unchangedZoomNote, type Zoom } from "./zoom-notes.ts";
import { resourcesByComponent, resourcesByRoot, nonResourceEntities } from "./resources.ts";
import { configKeys, declaredRootTools, pipelineForge, repoTools, toolOfBinary } from "./pipeline-marks.ts";
import { chantComposedFeedRoutes } from "./chant-compose-feed.ts";
import { chantPrFacets, chantPrRoute, prLoopOf, reportSourceOf } from "./chant-pr.ts";
import { ChantDemo, chantDemoRoutes } from "./chant-demo.ts";
import { ciReportUrlOf, ciRunsRoutes, readCiRunIndex, type CiRunEntry } from "./ci-run-index.ts";
import { localRunRoutes } from "./ci-local-run.ts";
import { adoptionRoutes } from "./adoption.ts";
import { actionEngineRefusal, templatesRepo, templatesRoutes, type TemplatesIo } from "./templates.ts";
import { realGit, type GitRun } from "./terragucci-lifecycle.ts";
import { TERRAGUCCI_COMPONENTS_FILE, componentJobs, componentsIrFromDeclaration, componentRootMap, readTerragucciComponents, waveTitles, type TerragucciComponents } from "./terragucci-components.ts";
import { hasTerragruntUnits } from "./terragrunt-units.ts";
import { summarizePlan } from "./reconcile.ts";
import { renderGraph, renderArchitecture, renderBanded, renderCarveEstate, renderCarveMorph, renderMoveMorph } from "./render.ts";
import { boxBadges, collapseBoxes, collapseNote } from "./collapse-lens.ts";
import { memberRunsCard, withMemberApplies, withReleases, withRunsSince } from "./component-releases.ts";
import { declaresComponents, estateComponents, estateComponentsNote, type MemberComponents } from "./estate-components.ts";
import { stackAlike, stackNote } from "./stack-lens.ts";
import { readCarveReport, carveReportToIr, carveNote } from "./carve-lens.ts";
import {
  bandGraduated,
  carveProgress,
  carveStateNote,
  carveStatePayload,
  joinCarvedSources,
  emittedNodesFor,
  nodeCarveIo,
  readCarveStates,
  splitCarveState,
  type CarveState,
} from "./carve-manifest.ts";
import {
  carveWriteBlock,
  runCarveBridge,
  runCarveEmit,
  runCarveObserve,
  runCarvePlan,
  selectFromReport,
  shortenIn,
  BUILD_CAVEAT,
  type CarveDemo,
} from "./carve-actions.ts";
import { teardownScratchFloci } from "./carve-live.ts";
import { stripAnsi } from "./ansi.ts";
import { discoverEstateOps, discoverOpIrs } from "./ops.ts";
import { readOpIr, opsToIr, opsNote, joinStepEntities, HOW_TO_EMIT, type OpIr } from "./ops-lens.ts";
import { readRunStatus, joinRun, paintPlayhead, playheadNote, pendingGateCard } from "./run-playhead.ts";
import {
  readOperatorStatus,
  readOperatorLog,
  declaredConvergeOps,
  markOperatorHome,
  operatorHomeBoxMarks,
  operatorHomeBoxBadges,
  operatorNote,
  verdictsForEnv,
  operatorLogWindow,
  operatorLogArgs,
  operatorTimeline,
  mergeOperatorLogs,
  APPROVE_SEMANTICS,
  HOW_TO_DECLARE,
  OPERATOR_LOG_FLOOR,
  type OpStatusLine,
  type OperatorHistory,
  type OperatorLogEntry,
  type OperatorLogMalformed,
} from "./operator.ts";
import { LIVE_IMPORT_LEXICONS } from "./adopt.ts";
import { chantConfigPath, detectProject, loadBeholdConfig, type TierConfig } from "./project.ts";
import { executorDesignation, executorsOf, resetExecutorCache, type ExecutorDesignation } from "./executor.ts";
import { readUserSettings } from "./user-settings.ts";

/** What `/api/project` says about a designated env (#165): whether Deploy can
 * dispatch it right now, and if not, why — the SPA renders the reason on a
 * disabled control rather than a control that fails. */

export interface ExecutorStatus {
  forge?: string;
  workflow?: string;
  ok: boolean;
  reason?: string;
}
import { nodeDiff, nodeObserved, nodeFieldDrift, type LiveDiffJson } from "./diff.ts";
import { classifyObservedHealth } from "./health.ts";
import { OpRunner } from "./op-runner.ts";
import { ReadOnlyRunner, publicRoutes, type Runner } from "./public-mode.ts";
import { SHOT_VIEW_KEYS, ShotRefusal, shotQueue, takeShot, type ShotDeps } from "./shot.ts";
import { removeServeEntry, writeServeEntry } from "./serve-registry.ts";
import { detectSubstrates, projectLexicons } from "./substrates.ts";
import { pickAutoSyncOps, splitForgeRouted, suspendedByRollback, type AutoSyncMode } from "./autosync.ts";
import { sourceCommits, openRollbackBranches } from "./history.ts";
import { composeEstate, composeEstateOverlay, composeEstatePending, estateMemberNames, estateNamespaceScopes, estateMembers, withoutJoinedMembers } from "./estate.ts";
import { statusVocabulary } from "./status-vocabulary.ts";
import { attachBehaviour, type BehaviourMember } from "./behaviour.ts";
import { attachBehaviourDelta, attachDeclaredBehaviour, paintLive, predictMember, trafficFor, type DeltaMember, type PredictMemberDeps } from "./behaviour-delta.ts";
import { addEstateMemberEdges } from "./estate-edges.ts";
import { addChoudoufuReferenceEdges, captureChoudoufu, choudoufuVersion, liveCheckToIr, readLiveCheck, setChoudoufuRunner, setChoudoufuSpawnEnv, resetChoudoufuVersionCache } from "./choudoufu-member.ts";
import { GRAPH_ROUTES, mountGraphPane, type GraphPaneDeps, type GraphSession } from "./graph-db/pane.ts";
import { choudoufuDiffNodes, choudoufuPlanAnswer, paintPlanDrift, readChoudoufuLive, type Runner as ChoudoufuRunner } from "./choudoufu-live.ts";
import { cachedChoudoufuPlan, setChoudoufuChantDeps, type ChoudoufuChantDeps, type PlanResourceDrift } from "./choudoufu-chant-read.ts";
import { choudoufuLexiconNote, setEstateLexiconRead, type LexiconRead } from "./choudoufu-refs.ts";
import { readTerralith } from "./terralith-demo.ts";
import { discoverSplitPlans, moveMembers, moveReceipt, movesPayload, readSplitPlan, type MoveMorphMoveInput } from "./choudoufu-moves.ts";
import { drawnMembers, isOrgWorkspace, readWorkspace, servedWorkspace, setServedWorkspace, workspaceMemberOf, type Workspace } from "./workspace.ts";
import { approveArgs, isEnvName, isOverrideGate, isPointGate, readWorkspaceGates } from "./workspace-gates.ts";
import { pointsFloorRefusal, readOpenPoints } from "./decision-points.ts";
import { orgFloorRefusal, readOrgRepos } from "./org-workspace.ts";
import { approverFlags, approverFor, approverView, type ApproverOptions, type ApproverRead } from "./approver.ts";
import { readWhy, whyRegion, withChain } from "./workspace-why.ts";
import { type ChantFloor, DRIFT_RECORD_CHANT_FLOOR, floorFor, floorMet, floorRefusal, LEDGER_ROOT_MEMBER_CHANT_FLOOR } from "./chant-floors.ts";
import { memberBlockGraph } from "./choudoufu-workspace.ts";
import { allowedHostsFrom, guardRequest } from "./request-guard.ts";
import { readGraph } from "./read-graph.ts";
import { shapeEstate, viewNote } from "./graph-view.ts";
import { discoverAppliesToList } from "./discover-read.ts";
import { catalogLegend, drawCatalog } from "./catalog-draw.ts";
import { COLD_START_ROUTES, mountColdStart } from "./cold-start.ts";
import { COLD_START_RUN_ROUTES, coldStartReportFor, coldStartRunner, mountColdStartRuns, type RunnerDeps } from "./cold-start-run.ts";
import { applyMemberPasses, expandEstateRoots, memberKindOf, memberKindSpec, memberPassNote, servesAsEstate, type MemberPassRun } from "./member-kind.ts";
import { TerraformReadError, terraformMemberWorkspace, terraformReaderState, terraformVia } from "./terraform-member.ts";
import { addInstanceCards } from "./instance-cards.ts";
import { APPLY_RUNS_WHERE, LedgerRunsCache, ledgerRunsOf, memberLocalApplies, rootMemberWhere, unknownRootApplies, unknownRootNote, withLocalApplies, type LocalApply } from "./member-local-applies.ts";
import { paintTerraformPlan, readTerraformPlan, terraformPlanNote, type MemberPlanAnswer, type PlanReadDeps, type TerraformPlanRead } from "./terraform-plan.ts";
import { paintPulumiPreview, pulumiPlanAnswer, readPulumiPreview, type PulumiPreviewDeps, type PulumiPreviewRead } from "./pulumi-preview.ts";
import { normalizeTerraformNodes } from "./terraform-lens.ts";
import { invalidateMember, memberIr, memberIrCacheStats, memberSourceStamp } from "./member-ir.ts";
import { diagnose } from "./doctor.ts";
import { readStats } from "./read-stats.ts";
import { stackOrderNote, stackOrderNoteShort, stackOrderToIr } from "./stack-order.ts";
import { shortStackNames } from "@intentius/pinhole";
import { invalidateOverlay } from "./overlay-ir.ts";
import { carveStatesFor, carveStatesUnder } from "./carve-discovery.ts";
import { foreignNote, type GraphIRWithForeign } from "./foreign.ts";
import { Broadcaster, watchSources } from "./events.ts";
import { startDriftPoll } from "./poll.ts";
import { FrameBuffer } from "./frames.ts";
import { renderLanes } from "./lanes.ts";
import {
  applyLayoutToSvg,
  beholdCacheDir,
  layoutPath,
  lensFromQuery,
  normalizeLens,
  readLayoutFile,
  readLens,
  layoutUnwritableReason,
  writeLens,
  LayoutTooLarge,
  MAX_BODY_BYTES,
} from "./layout.ts";
import { emulatorDirs, emulatorsDown, emulatorsUp, mergedEnv, type EmulatorInfo } from "./emulator.ts";
import { indexOnlyRefusal, servesNoProject } from "./index-only.ts";
import { checkPlanPolicy, DEFAULT_POLICY_PATH } from "./policy-check.ts";
import { findSavedPlans } from "./policy-plans.ts";
import { createPolicyWatch, type PolicyWatch } from "./policy-watch.ts";
import { fromLocalCheck } from "./policy-view.ts";
import { productRefusal, refusedWrite, servedProductRepo, servesSqlYodeler, terragucciRefusal, yodelLiveRefusal } from "./terragucci-repo.ts";
import { repoBase, servedChoudoufu, terragucciRoutes, type TerragucciOptions } from "./terragucci-view.ts";
import { terragucciSource } from "./terragucci-source.ts";
import { metricsRoute } from "./prometheus-metrics.ts";
import { tracesRoute } from "./tempo-traces.ts";
import { kioskRoute, shareImageRoute, terragucciDemosRoute, vendorFallback, vendorRoutes } from "./terragucci-demo.ts";
import { checkoutCommit, readsOtherRepo, scopeServedDirs, viewRepoFacts, viewReposMiddleware, type ViewRepos } from "./view-repos.ts";
import { lifecycleHistoryRoute } from "./lifecycle-history.ts";
import { hasReleaseLedgerHint, releasesRoutes } from "./lifecycle-releases.ts";
import { laneFloorRefusal, readTrunkLane } from "./trunk-lane.ts";
import { readStageState, stagesFloorRefusal } from "./stage-state.ts";
import { readStateLocations, stateFloorRefusal } from "./state-locations.ts";
import { overlayFloorRefusal, readChangeSetOverlay } from "./change-set-overlay.ts";
import { flagsFloorRefusal, readFeatureFlags } from "./feature-flags.ts";
import { COLLISION_READ, collisionsFloorRefusal, readCollisions } from "./collision-marks.ts";
import { sqlYodelerLaneRoute } from "./sql-yodeler-lane.ts";
import { cachedHealth, invalidateHealth, readHealthOverlay, rememberHealth, type HealthMember } from "./health-overlay.ts";
import { rootReader, rootStreamTransport, type WorkspaceReader } from "./workspace-reader.ts";
import { ledgerTip } from "./member-ledger.ts";
import { driftStreamRoutes } from "./drift-stream.ts";
import { DRIFT_DEFAULT_KINDS, DRIFT_KINDS, paintWorkspaceDrift } from "./drift-overlay.ts";
import { PUBLIC_SEARCHES_IN_FLIGHT, SearchAskError, cachedCapabilities, checkAsk, drawnOf, runSearch, searchTarget, type SearchTarget } from "./search.ts";
import { resolvedVersion } from "./terraform-member.ts";
import { writeViewQuery } from "../web/view-url.js";
import { controlRepoInfo, terragucciEstateRoutes } from "./terragucci-estate.ts";
import { yodelReportRoute } from "./yodel-report.ts";
import { viewMoveRoute } from "./view-move.ts";
import { loadDemoRegistry, missingRequirements, fetchesFromNetwork, demoTargetDir, loadDemo, type DemoEntry } from "./demos.ts";

/** The installed behold package root — `demos.json` and the bundled examples
 * sit beside `dist/` in the tarball, and beside `src/` in the repo. */
const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = join(pkgRoot, "web");

/** One captured-stdout exec, for the odd read-only shell-out (git branch). */
const execFileP = async (cmd: string, args: string[]): Promise<string> =>
  (await promisify(execFile)(cmd, args, { encoding: "utf8", timeout: 10_000 })).stdout;

export interface ServerOptions {
  /** #712: the local dots preview's sources (scripts/dots-preview.ts); never set by the CLI. */
  dotsPreview?: DotsPreviewOptions;
  /** behold#915: a stand-in for the headless-browser peer, for tests; never set by the CLI. */
  shotDeps?: ShotDeps;
  /** behold#1027: stand-ins for the graph pane's peer, engine runner, git and database directory, for tests; never set by the CLI. */
  graph?: Partial<GraphPaneDeps>;
  /** behold#1273: the cold-start wizard's runner, faked in tests (its spawn, tool resolution, identity read and cache root). */
  coldStartRun?: Partial<RunnerDeps>;
  /** behold#1269 `serve --pairs <file>`, repeatable: pairs files besides the ones found beside each root. */
  pairs?: string[];
  /** The address to bind. 127.0.0.1 unless given (`--host`, BEHOLD_HOST). */
  host?: string;
  /** Names besides loopback that behold answers to (`--allow-host`,
   * BEHOLD_ALLOWED_HOSTS): a proxy's name, or this machine's for --host 0.0.0.0. */
  allowedHosts?: string[];
  /** #569: `--public`. A read-only view anyone may load (src/public-mode.ts):
   * no OpRunner is built, every method but GET, HEAD and OPTIONS is refused,
   * the op tools' reads are refused, and the page hides every write control. */
  public?: boolean;
  /** The chant project directory behold observes. When multiple projects are
   * served (#31), this is the primary — the one ops/overlay/rollback act on. */
  projectDir: string;
  /** #464: the declared chant workspace being served, when `serve` was pointed
   * at a root with a `chant.workspace.json`. `projectDirs` are then its drawn
   * members, and the hand layout is keyed by the workspace root rather than by the
   * first member. */
  workspace?: Workspace;
  /** #490: `--terragucci`: paint the estate from terragucci's reports (src/terragucci-view.ts). */
  terragucci?: TerragucciOptions;
  /** behold#571 `--prometheus`: where /api/metrics reads a pipeline's numbers (src/prometheus-metrics.ts). */
  prometheus?: string;
  /** behold#571 `--tempo`: where /api/traces reads a pipeline run's traces (src/tempo-traces.ts). */
  tempo?: string;
  /** behold#571 `--repos <parent>`: the checkouts a request may pick with
   * `?repo=<name>` (src/view-repos.ts). Without one, `projectDir` as given. */
  viewRepos?: ViewRepos;
  /** #526: `--yodel-report`: SQL Yodeler's report and drift JSON, drawn as dated marks (src/yodel-report.ts). */
  yodelReport?: string;
  /** behold#631 `--chant-report-url`: where a chant repo's pull-request stages upload their run events, over the pipeline's `--report-url`. */
  chantReportUrl?: string;
  /** behold#752 `--chant-demo`: where chant's fan-out demo writes step.json and cycles/ (src/chant-demo.ts); /chant-fanout reads it. */
  chantDemo?: string;
  /** behold#815 `--ci-report-url`: where chant's runner keeps its run index (src/ci-run-index.ts); the kiosk's runs pane reads it over the forge's runs. */
  ciReportUrl?: string;
  /** #818: the served workspace's declared `ci.reportUrl` (chant#4160), read when `ciReportUrl` isn't given. */
  ciReportUrlDeclared?: string;
  /** behold#999: `serve --adopt-recorded <dir>`, a demo's recorded adoption reports (one `<member>.json`), served by the Adopt tab in place of running promote. */
  adoptRecorded?: string;
  /** #471: hud's address (`--hud`, BEHOLD_HUD_URL). A proposed decision in a
   * "why" links to its review there; without it the decision is named by id. */
  hud?: string;
  /** #690: who an approval is recorded as, and the keys behold signs with
   * (`--as`, `--signing-key`, `--identity-header`, the per-user settings'
   * `approver`; src/approver.ts, src/user-settings.ts). Absent: chant's own fallback, as before. */
  approver?: ApproverOptions;
  /** All served project dirs (#31 multi-estate). Present with length > 1 only when
   * composing several projects; the source graph then merges them. */
  projectDirs?: string[];
  /** Environment name — enables the live/overlay path. */
  env?: string;
  /** `--yodel-live` (#1238): a SQL Yodeler project's environment overlay may open a connection to the database its profile names. Off by default. */
  yodelLive?: boolean;
  /** Seconds between live-drift polls (#4). Only with `env`; off when unset. */
  pollSecs?: number;
  /** Auto-sync mode (#29): on a polled drift, trigger the ApplyOp ("apply") or
   * ReconcileOp ("pull-request"). Off by default; needs `env` + `pollSecs`. */
  autoSync?: AutoSyncMode;
  /** Local mode (#46): boot the project's emulator(s) on start and observe them.
   * The creds-free first apply — deploys and overlay hit the emulator. Needs Docker. */
  local?: boolean;
  /** The emulators booted for `local` mode, populated at startup. Drives the header
   * banner (surfaced on /api/ops) so the mode is visible. */
  emulators?: EmulatorInfo[];
  /** Preview mode (v0.1.0): a locked-down Loom-on-Floci demo. Hides + gates the
   * git/PR write ops (rollback, adopt/sync/generic Ops), scopes the substrate
   * strip to Docker+Floci, and tells the SPA to hide those controls. Local
   * deploy (apply/reset/bring-up/approve) and all reads stay on. */
  previewMode?: boolean;
  /** #914: served by `behold preview`, with or without `--emulator`. Refuses
   * only the routes that change what someone else is looking at (`POST
   * /api/view`); everything previewMode locks stays keyed on previewMode. */
  preview?: boolean;
  /** Carve mode (#252, M1 of #230): the path of a `chant carve advise --json`
   * peelability report to render instead of a chant project. Mutually exclusive
   * with everything project-shaped — the report IS the estate here, so no chant
   * is shelled, no source is watched and no live state exists. See
   * `carveRoutes` below. */
  carveReport?: string;
  /** #254: the `behold demo carve` copy this server booted, when it did. The
   * ONLY context in which the two carve write actions exist — built by
   * `runDemo` from the directory it just copied, never from a request. See
   * src/carve-actions.ts for the whole write boundary. */
  carveDemo?: CarveDemo;
  /** `behold demo terralith`: the demo copy this server reads. Its routes
   * (`/terralith`, `/api/terralith`) read the snapshot files the copy's
   * scripts write and nothing else; like carve mode, there is no chant
   * project behind it, so nothing is watched, polled or captured. */
  terralithDemo?: TerralithDemo;
  /** #228: may this server save the hand layout (a per-user cache file
   * outside the served project, src/layout.ts, #469)? Default true for a live
   * `serve`. `runExport` sets it false: a static capture reads the layout (to
   * bake it into the snapshot SVGs) and must never write one; the bundle it
   * produces has no backend at all. The other "no" answers are computed, not
   * configured: preview mode, and a cache directory that isn't writable. */
  layoutWrites?: boolean;
  /** #195: called by POST /api/project/open after the cfg has been re-pointed
   * at a switched project — startServer uses it to re-aim the source watcher,
   * stop the (launch-scoped) drift poll, and capture a fresh baseline frame.
   * Absent in contexts with no long-lived side machinery (tests, export). */
  onProjectSwitch?: (dir: string) => void;
  /** #371: how the choudoufu move routes spawn choudoufu — a test seam, so a
   * route test can answer `live-mv -dry-run` from a recorded document with
   * no binary. Never widens the write surface: the only `live-mv` spelling
   * that reaches it is `dryRunArgs`' (src/choudoufu-moves.ts). */
  /** behold#1035: how the Templates routes reach terragucci, `gh` and Forgejo. A test hands in spies; absent, the real ones. */
  templatesIo?: TemplatesIo;
  choudoufu?: {
    run: ChoudoufuRunner;
    /** #334: a test that wants intra-estate edges hands in a reader over a
     * recorded lexicon IR; absent, a fake choudoufu means no lexicon spawn. */
    lexicon?: LexiconRead;
    /** #924: how a member's re-check with plan reads through chant. A test
     * answers the chant spawn from recorded output; absent beside a fake
     * choudoufu, the re-check paints from the fake's `live-plan` and reads
     * no plan. */
    chant?: ChoudoufuChantDeps;
  };
  /** #402: how a member is predicted — the chant read, and the probe for the
   * optional lexicon. `graphIr` and the real probe outside a test; a route
   * test answers both halves from written reports with no chant to spawn. */
  behaviour?: PredictMemberDeps;
  /** #910: how the plan read on a stock Terraform root runs — the chant spawn
   * and the versions it is checked against. Absent outside a test. */
  terraformPlan?: PlanReadDeps;
  /** behold#1227: how the preview read on a Pulumi member runs. Absent outside a test. */
  pulumiPreview?: PulumiPreviewDeps;
  port: number;
}

/** `tiers` is the served project's tier axis, its `chant.config.ts`
 * `buildParams` entry with a string `enum` (#470, `tiersFor` in `createApp`,
 * read per request), threaded onto `opts.tierParam`/`opts.tierEnv` so a
 * picked `?tier=` reaches chant as `--param` (chant.ts `graphFlags`).
 * Undefined when the project declares no tier axis: `?tier=` is then parsed
 * but never passed (no parameter to set). */
function optsFromQuery(url: URL, tiers?: TierConfig, projectDir?: string): GraphOptions {
  const q = url.searchParams;
  const opts: GraphOptions = {};
  const detail = q.get("detail");
  if (detail !== null) opts.detail = Number(detail);
  const lens = q.get("lens");
  if (lens) opts.lens = lens;
  if (q.get("up") === "1") opts.up = true;
  if (q.get("down") === "1") opts.down = true;
  const env = q.get("env");
  if (env) opts.env = env;
  // #370: the consistent listing, for a choudoufu member right after a move.
  if (q.get("consistent") === "1") opts.consistent = true;
  // The stack picker (#76, follow-up to #71): `?stack=` names one of the
  // served project's declared `stacks[]` entries — chant.ts's `graphPath`
  // resolves it to that stack's own source tree, same shape as `?env=`
  // above. A project declaring no `stacks[]` ignores this entirely.
  const stack = q.get("stack");
  if (stack) opts.stack = stack;
  // The tier/target lenses (M2, #54): `?tier=` sets the project's tier
  // build-time parameter (#470, `--param`), `?target=` overrides
  // AWS_ENDPOINT_URL, for this request's chant shell-outs (chant.ts
  // `graphFlags`, `envOverridesFor`).
  const tier = q.get("tier");
  if (tier) opts.tier = tier;
  if (tiers) {
    opts.tierParam = tiers.param;
    if (tiers.env) opts.tierEnv = tiers.env;
  }
  const target = q.get("target");
  if (target) {
    opts.target = target;
    // The multi-substrate override table (#99). `envOverridesFor`'s fallback
    // writes only AWS_ENDPOINT_URL, and nothing ever populated
    // `substrateTargets` — so a picked `?target=` on an azure/gcp/fly estate
    // was display-only (#74). With the table present, the chosen endpoint is
    // applied to EVERY declared substrate's own var, which is #99's design.
    if (projectDir) opts.substrateTargets = resolveSubstrateTargets(projectLexicons(projectDir));
  }
  return opts;
}

/** Just the tier/target lens overrides out of a parsed `GraphOptions` — for
 * threading into a chant call that wants a DIFFERENT env/live/overlay shape
 * than the query's own (e.g. `/api/resources`, `/api/reconcile`, which force
 * `live`/`overlay` themselves) but should still honour the picked lens.
 * Carries `tierParam`/`tierEnv` along with `tier` — dropping them here would
 * silently strip the parameter the picked tier sets. */
function tierTargetOpts(opts: GraphOptions): Pick<GraphOptions, "tier" | "tierParam" | "tierEnv" | "target"> {
  const out: Pick<GraphOptions, "tier" | "tierParam" | "tierEnv" | "target"> = {};
  if (opts.tier) out.tier = opts.tier;
  if (opts.tierParam) out.tierParam = opts.tierParam;
  if (opts.tierEnv) out.tierEnv = opts.tierEnv;
  if (opts.target) out.target = opts.target;
  return out;
}

/** The real deployable component set (`chant graph --components` node ids) for
 * the current lens, so the reconcile / resources correlation can drop
 * non-component `src/` dirs (examples, composites, lib) instead of surfacing
 * them as phantom components. Best-effort: undefined on failure → the
 * correlation stays unfiltered (no worse than before). */
async function knownComponents(projectDir: string, opts: GraphOptions): Promise<Set<string> | undefined> {
  try {
    const ir = await componentGraphIr(projectDir, { env: opts.env, ...tierTargetOpts(opts) });
    return new Set(ir.nodes.map((n) => n.id));
  } catch {
    return undefined;
  }
}

/** Precondition-failure codes a read route's structured error can carry (#72):
 * chant.ts's `ChantFailureCode` (lint gate / not-installed / generic eval —
 * classified from chant's own stderr), plus "tier" — a non-default tier that
 * needed parameters this host doesn't have, generalized below from what used
 * to be a one-off `tierErrorNote`/`tierNote` bolted onto a plain error. */
export type RouteErrorCode = ChantFailure["code"] | "tier" | "no-project" | "carve-report" | "terraform-lexicon";

/** A read route's structured, typed error body (#72): a machine `code`, a
 * human `error` message, and a suggested `remedy` — what web/app.js's
 * `renderPreconditionError` turns into the entry/error screen instead of a
 * blank canvas or a raw stack trace. */
export interface RouteError {
  error: string;
  code: RouteErrorCode;
  remedy: string;
}

/** The "tier" failure (M2, #54, generalizing the old `tierErrorNote`) — a
 * non-default tier tripped chant's lint/eval gate. A production-only tier
 * commonly needs real credentials or a different target this host lacks, and
 * that trips the SAME gate a genuinely broken project would; the remedy here
 * isn't "edit the source", it's "pick a different tier or supply creds".
 * Deliberately substrate-name-free (no "Floci"/"loomster" literal) — behold
 * has zero per-substrate logic; this explains the SHAPE of the problem, not a
 * specific project's story. Exported for testing. */
export function tierFailure(tier: string, message: string): RouteError {
  return {
    code: "tier",
    error: `chant couldn't evaluate the "${tier}" tier here: ${message}`,
    remedy:
      `A non-default tier (e.g. a production-only one) can need parameters — real ` +
      `credentials, a different target — this environment doesn't have. Pick a ` +
      `different tier to see its graph.`,
  };
}

/** A read route's structured, typed error response (#72). `ChantCliError`
 * (chant.ts) already classified a non-zero chant exit — lint gate /
 * not-installed / generic eval — at throw time (`err.failure`); anything else
 * that reaches a route's catch (a JSON.parse failure, a rejection that isn't
 * chant's own) gets the same best-effort classification straight off its
 * message text (`classifyChantFailure`), so every route that calls this gets
 * a `code`, not just chant's own failures.
 *
 * A picked, non-default tier (M2, #54) always reports as "tier" instead of
 * whatever chant-side code the underlying failure classified as — see
 * `tierFailure`. A "not-installed" failure stays itself even under a picked
 * tier: that failure is about the project not being there at all, which has
 * nothing to do with which tier was asked for. */
/** The package version, read from package.json beside dist/ (or src/ in dev).
 * "unknown" rather than a throw if the file is somehow unreadable — a version
 * string is never worth failing a route over. */
export function beholdVersion(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    return (JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8")) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** #193: the first-contact dead end. `behold preview` in a directory that
 * isn't a chant project at all used to serve a blank graph with zero
 * explanation — chant happily emits an empty graph for an empty directory.
 * When the base entity graph comes back with no nodes AND the project has no
 * chant.config.ts, say what's actually wrong instead of drawing nothing.
 * A chant.config.ts project whose graph is legitimately empty is NOT an
 * error — it renders (with the #131 note), same as always. */
function noProjectError(projectDir: string): RouteError {
  return {
    code: "no-project",
    error: `${projectDir} doesn't look like a chant project — no chant.config.ts here, and the graph came back empty.`,
    remedy:
      "Run behold from inside a chant project (or pass its path: behold preview <dir>). " +
      "No project yet? `behold demo` serves a bundled working example against a local emulator (needs Docker).",
  };
}

function errorResponse(c: Context, opts: GraphOptions, err: unknown) {
  // #384: the terraform reader's own refusal already carries the one install
  // line that fixes it, so it rides through as the precondition card rather
  // than being classified from a chant stderr that was never written — the
  // read refused before any spawn.
  if (err instanceof TerraformReadError) return c.json(err.refusal, 500);
  const message = err instanceof Error ? err.message : String(err);
  const failure = err instanceof ChantCliError ? err.failure : classifyChantFailure(message);
  const routeError: RouteError =
    opts.tier && failure.code !== "not-installed"
      ? tierFailure(opts.tier, failure.message)
      : { error: failure.message, code: failure.code, remedy: failure.remedy };
  return c.json(routeError, 500);
}

/** The deploy axes in play (#59 unify, issue scope: "header line showing
 * env=<LOOM_ENV>, tier=<LOOM_TIER>, target=Floci"). `env` is chant's own
 * concept and already surfaces elsewhere (`cfg.env`/`currentEnv`); `target`
 * here is read straight from the served project's process environment — the
 * literal `AWS_ENDPOINT_URL` override (Floci's tell), not something behold
 * defines or names itself. `tier` is read from the env var the project's tier
 * build-time parameter maps (#470, its `env` in `buildParams`), the one place
 * chant itself would read it from; a parameter with no `env` mapping, or a
 * project with no tier axis, leaves `tier` unset rather than guessing a name. Deliberately generic and substrate-name-free
 * (behold has zero per-substrate logic, per the epic): this surfaces the raw
 * endpoint URL, not a hardcoded "Floci" label. */
function deployAxes(
  tiers: TierConfig | undefined,
  lexicons: readonly string[] = [],
  k8sTarget?: K8sTarget,
): { tier?: string; target?: string } {
  const axes: { tier?: string; target?: string } = {};
  if (tiers?.env && process.env[tiers.env]) axes.tier = process.env[tiers.env];
  // The k8s substrate's apiserver rides alongside the endpoint-variable
  // substrates (#106). It is resolved from the kubeconfig rather than an
  // ambient variable, and it is REPORTED, not overridable — chant binds it
  // from `k8s.profiles.<env>.context`, so a picker entry would be a lie.
  const targets = [...resolveSubstrateTargets(lexicons), ...(k8sTarget ? [k8sTarget] : [])];
  // One substrate reads exactly as it did before — a bare endpoint. Several are
  // labelled, because "target=http://localhost:4566" would name one of them and
  // silently speak for the rest (#99).
  if (targets.length === 1) axes.target = targets[0].endpoint;
  else if (targets.length > 1) axes.target = targets.map((t) => `${t.label}=${t.endpoint}`).join(" ");
  return axes;
}

/** M2 (#54): the target picker's options. Modelled as an array — today there
 * is at most one (the process's own `AWS_ENDPOINT_URL`, Floci locally, unset
 * against real AWS) — so M4's estate (several live targets) is a straight
 * extension of this shape, not a reshape. Empty when the project reports no
 * target at all, same gating as `deployAxes().target`. */
function deployTargets(
  lexicons: readonly string[] = [],
  k8sTarget?: K8sTarget,
): Array<{ name: string; endpoint: string }> {
  // One entry per substrate that has an endpoint, where this used to report a
  // single "default" belonging to whichever substrate owned AWS_ENDPOINT_URL.
  return [...resolveSubstrateTargets(lexicons), ...(k8sTarget ? [k8sTarget] : [])].map((t) => ({
    name: t.label,
    endpoint: t.endpoint,
  }));
}

/**
 * Query the current estate (the live overlay when `env` is set, else the source
 * graph) and capture a lanes keyframe. Deduped by digest — an unchanged estate
 * stores nothing. Returns the queried IR and whether a new frame was stored, or
 * null on error. Shared by manual Refresh (#24), post-op capture (#25), and the
 * startup/watch/poll captures.
 */
async function captureFrame(
  projectDir: string,
  env: string | undefined,
  frames: FrameBuffer,
  broadcaster: Broadcaster,
): Promise<{ ir: GraphIR; captured: boolean } | null> {
  try {
    // #396 finding 6: a capture is behold looking at the account again — the
    // manual Refresh row and the end of an Op run are its two callers, and
    // both mean the stored overlay documents are about a moment that has
    // passed. Dropped here, so neither caller has to remember to.
    invalidateOverlay();
    invalidateHealth(); // #825: and the runtime health read with it
    const ir = await graphIr(projectDir, env ? { live: true, overlay: true, env } : {});
    const captured = frames.capture(ir) !== null;
    if (captured) broadcaster.emit("frames");
    return { ir, captured };
  } catch (err) {
    process.stderr.write(`frame capture: ${err instanceof Error ? err.message : String(err)}\n`);
    return null;
  }
}

/** `behold demo terralith`'s copy, as the CLI booted it. */
export interface TerralithDemo {
  /** The demo copy: its `snapshots/` and `split.json` are what the page reads. */
  root: string;
  /** The scratch emulator the copy's scripts use, for the banner. */
  endpoint: string;
}

/**
 * The terralith walkthrough's routes: `GET /api/terralith` reads the copy's
 * snapshots (src/terralith-demo.ts), and `/` and `/terralith` serve the page.
 * Reads only; every write is a script line the page shows and a person runs.
 */
function terralithRoutes(app: Hono, demo: TerralithDemo): void {
  app.get("/api/terralith", (c) => c.json(readTerralith(demo.root)));
  app.get("/terralith", serveStatic({ path: join(relative(process.cwd(), webRoot) || ".", "terralith.html") }));
  app.get("/", (c) => c.redirect("/terralith"));
}

/**
 * Carve mode's routes (#252, M1 of #230) — behold pointed at a `chant carve
 * advise --json` peelability report instead of at a chant project.
 *
 * The report is the whole estate: there is no source to watch, no environment
 * to observe, no chant to shell. These are registered FIRST, so Hono's
 * in-order matching gives them `/api/graph` and `/api/project` ahead of the
 * project-shaped handlers below — which is the entire trick that lets the
 * existing SPA render a carve graph with (almost) no client change: it asks
 * `/api/graph` for `{ir, svg, meta}` and gets exactly that, bands riding
 * `attrs._status` on the drift palette it already paints everywhere.
 *
 * The file is re-read per request rather than parsed once at boot, so a
 * regenerated report shows up on reload — and so a report that goes bad
 * answers with #193's structured `{error, code, remedy}` (422) instead of a
 * blank graph. `behold carve` also validates once up front, so a bad path is
 * refused in the terminal before a server ever starts.
 */
function carveRoutes(app: Hono, reportPath: string, demo?: CarveDemo): void {
  const load = () => readCarveReport(reportPath, (p) => readFileSync(p, "utf8"));

  // The carve state manifests (#230 M3, chant#998) — read fresh per request,
  // exactly like the report above, because emit and bridge write one while the
  // walkthrough is open and a cached read would show a stale strangler-fig.
  //
  // Both scanned FLAT (depth 0), because both are output dirs rather than
  // project roots: chant writes the manifest into `--output`, a demo's runs are
  // handed `--output <demo.out>`, and `behold carve out/report.json` names the
  // directory the report was written into. Read-only — behold never writes a
  // manifest; see src/carve-manifest.ts.
  const carveDirs = [dirname(reportPath), ...(demo ? [demo.out] : [])];
  const carveStates = (): Map<string, CarveState> => readCarveStates(carveDirs, nodeCarveIo, 0);
  // chant#2040: the carveout is a chant project of its own once emit has run,
  // and its graph is what names the entity each carve became. Read through the
  // #312 cache, so an emit (new files → new stamp) re-reads and a reload does
  // not; a carveout that can't be graphed yet (nothing emitted) is simply no
  // enrichment.
  const emittedNodes = async (states: Map<string, CarveState>): Promise<Map<string, IRNode>> => {
    if (!demo || states.size === 0) return new Map();
    const outIr = await memberIr(demo.out).catch(() => undefined);
    return emittedNodesFor(outIr, states.values(), demo.out);
  };

  // #254's stepper needs to know, before it draws a button, whether this server
  // can actually run a step — a `behold carve report.json` looks identical
  // otherwise, and offering an Emit button that always 403s would be a lie in
  // the shape of a control.
  const demoBlock = () => carveWriteBlock(demo);
  const demoInfo = (): Record<string, unknown> | null => {
    if (!demo) return null;
    const block = demoBlock();
    return {
      root: demo.root,
      from: demo.from,
      state: demo.state ?? null,
      project: demo.project,
      out: demo.out,
      // Paths the UI can print without leaking the operator's whole home dir.
      outLabel: relative(demo.root, demo.out).split(sep).join("/"),
      fromLabel: relative(demo.root, demo.from).split(sep).join("/"),
      runnable: !block,
      ...(block ? { reason: block } : {}),
      // The live tier, when this boot armed it: the scratch endpoint the
      // stepper names, and the fact the plan button exists at all.
      ...(demo.live ? { live: { endpoint: demo.live.endpoint, container: demo.live.container, applied: demo.live.applied } } : {}),
      ...(demo.degraded ? { degraded: demo.degraded } : {}),
      buildCaveat: BUILD_CAVEAT,
    };
  };

  // The raw report, for agents (#230's M4 workflow reads this to confirm a
  // band before running `carve emit`). Verbatim — behold adds nothing to it.
  app.get("/api/carve", (c) => {
    const parsed = load();
    return parsed.ok ? c.json(parsed.report) : c.json(parsed.refusal, 422);
  });

  // The estate frame (#254): a demo copy carries a real chant project (`app/`,
  // the pieces "carved last month"), so the graph opens on a chant box beside
  // the Terraform box instead of the ranking alone. The app graph is one
  // `chant graph` shell-out, cached for the server's lifetime — the demo copy's
  // source doesn't change under a running walkthrough, and a reload shouldn't
  // pay the shell-out again. Failure degrades to the single-view ranking: a
  // bare `behold carve report.json` has no project at all and lands here too.
  let appGraph: Promise<{ ir: GraphIR; label: string } | null> | undefined;
  const appGraphOnce = () => {
    if (!demo) return Promise.resolve(null);
    appGraph ??= graphIr(demo.project)
      .then((ir) => (ir.nodes.length ? { ir, label: relative(demo.root, demo.project).split(sep).join("/") } : null))
      .catch(() => null);
    return appGraph;
  };

  app.get("/api/graph", async (c) => {
    const parsed = load();
    if (!parsed.ok) return c.json(parsed.refusal, 422);
    const tfIr = carveReportToIr(parsed.report);
    // A ranking, not a topology — `renderBanded` stacks the bands and grid-wraps
    // each one, because dagre lays an edgeless graph out along a single row (see
    // its doc comment for the numbers).
    const appSide = await appGraphOnce();
    // #230 M3: the manifests decide which side of the estate each ranked
    // address draws on, so the picture survives a restart — a resource that
    // graduated last session opens in the chant box, not back in its band.
    const states = carveStates();
    const emitted = await emittedNodes(states);
    // With no chant box to move a graduated card into (a bare `behold carve
    // report.json`), it gets its own band above the ranking — `bandGraduated`.
    // The emitted source path reaches the card; a demo trims it to the copy the
    // way every echoed command in the walkthrough is trimmed.
    const shorten = demo ? (p: string) => shortenIn(p, demo.root) : (p: string) => p;
    const single = () => {
      const split = splitCarveState(tfIr, states, { shorten, emitted });
      return bandGraduated(split.tf, split.graduated);
    };
    const { svg, ir } = appSide
      ? renderCarveEstate(tfIr, appSide.ir, {
          tfTitle: `${relative(demo!.root, demo!.from).split(sep).join("/")} — terraform`,
          appTitle: `${appSide.label} — chant`,
          carved: states,
          shorten,
          emitted,
        })
      : (() => {
          const banded = single();
          return { ...renderBanded(banded), ir: banded };
        })();
    return c.json({
      ir,
      svg,
      meta: {
        projectDir: reportPath,
        env: null,
        tier: null,
        target: null,
        carve: true,
        // A demo whose own advisor run failed says so on the statusbar, not
        // only in the terminal the viewer isn't looking at.
        note:
          carveNote(parsed.report, tfIr) +
          carveStateNote(carveProgress(states.values(), tfIr.nodes.length), states) +
          (demo?.degraded ? ` Degraded: ${demo.degraded}` : "") +
          // chant#2058: the app box shows only the app's own declarations;
          // what the git-root Op discovery added from elsewhere is named.
          (appSide && foreignNote(appSide.ir as GraphIRWithForeign) ? ` ${foreignNote(appSide.ir as GraphIRWithForeign)}.` : ""),
      },
    });
  });

  // The carve morph (#230 M2b): the estate frame twice — Terraform owns the
  // carved resource / chant owns it — as pinhole's self-contained morph
  // artifact, the card gliding out of its band into the chant box. A page, not
  // an API: the Done step links here in a new tab, same posture as /lanes.
  // Read-only (it renders a hypothetical from the report; nothing is written),
  // so unlike emit/bridge it works for any ranked address, demo or not — but
  // it does need the app graph, so a bare `behold carve report.json` gets the
  // honest refusal instead of a picture missing its destination.
  app.get("/carve/morph", async (c) => {
    const parsed = load();
    if (!parsed.ok) return c.json(parsed.refusal, 422);
    const select = c.req.query("select") ?? "";
    const ranked = (parsed.report.resources ?? []).some((r) => r.address === select);
    if (!ranked) {
      return c.json(
        {
          error: `"${select}" is not a ranked address in this report`,
          code: "carve_bad_select",
          remedy: "pass ?select=<address> naming a resource the report ranks — GET /api/carve lists them",
        },
        400,
      );
    }
    const appSide = await appGraphOnce();
    if (!appSide) {
      return c.json(
        {
          error: "the morph needs the demo estate's chant project, and this server isn't serving a demo copy",
          code: "carve_no_demo",
          remedy: "run `behold demo carve` — the bundled estate has the chant box the card moves into",
        },
        404,
      );
    }
    const tfIr = carveReportToIr(parsed.report);
    const html = renderCarveMorph(tfIr, appSide.ir, [select], {
      tfTitle: `${relative(demo!.root, demo!.from).split(sep).join("/")} — terraform`,
      appTitle: `${appSide.label} — chant`,
      title: `carve — ${select}`,
      carved: carveStates(),
      shorten: (p: string) => shortenIn(p, demo!.root),
    });
    return c.html(html);
  });

  app.get("/api/project", async (c) => {
    const parsed = load();
    const total = parsed.ok ? (parsed.report.count ?? parsed.report.resources.length) : null;
    // #230 M3: the manifest-backed state, in the same shape an ordinary project
    // serve publishes (see `carveStateForDirs` below). Paths are echoed
    // relative to the demo copy — nobody learns anything from the length of the
    // operator's tmpdir.
    const state = carveStatePayload(carveStates(), total, () =>
      demo ? { from: shortenIn(demo.from, demo.root), out: shortenIn(demo.out, demo.root) } : {},
    );
    return c.json({
      projectDir: reportPath,
      recents: [],
      // No envs, tiers, stacks or targets: a peelability report is a static
      // analysis of foreign Terraform, so every picker that would imply a live
      // axis stays empty and the SPA renders none of them.
      environments: [],
      lexicons: ["terraform"],
      currentEnv: null,
      targets: [],
      carve: parsed.ok
        ? {
            report: reportPath,
            from: parsed.report.from ?? null,
            count: total,
            bands: parsed.report.bands ?? {},
            advisory: parsed.report.advisory ?? null,
            demo: demoInfo(),
            state,
          }
        : { report: reportPath, demo: demoInfo(), state },
    });
  });

  // --- The walkthrough's two local actions (#254) -------------------------
  // Registered only in carve mode, and they refuse unless this server booted a
  // demo copy (`carveWriteBlock`). src/carve-actions.ts states the boundary in
  // full; the shape here is #228's: a JSON body (so a hostile page preflights
  // rather than blind-fires), a capped read, a polite structured refusal, and
  // an echo of what actually happened rather than of what was asked for.
  const runStep = async (
    c: Context,
    run: (demo: CarveDemo, select: string) => Promise<{ ok: true } | { ok: false; refusal: { error: string; code: string; remedy: string } }>,
  ): Promise<Response> => {
    const block = demoBlock();
    if (block) {
      return c.json(
        {
          error: block,
          code: "read-only",
          remedy: "The carve steps run inside a demo copy — start the walkthrough with `behold demo carve`.",
        },
        403,
      );
    }
    if (!(c.req.header("content-type") ?? "").includes("application/json")) {
      return c.json({ error: "send application/json", code: "carve-select", remedy: 'POST {"select": "<terraform address>"}' }, 415);
    }
    const text = await c.req.text().catch(() => "");
    if (text.length > 4096) return c.json({ error: "a carve step body is capped at 4096 bytes", code: "carve-select", remedy: 'POST {"select": "…"}' }, 413);
    let body: { select?: unknown };
    try {
      body = JSON.parse(text || "null") as { select?: unknown };
    } catch {
      return c.json({ error: "body must be JSON", code: "carve-select", remedy: 'POST {"select": "<terraform address>"}' }, 400);
    }
    const parsed = load();
    const select = selectFromReport(parsed.ok ? parsed.report : undefined, body?.select);
    if (!select) {
      return c.json(
        {
          error: `\`select\` must name a resource this report ranks — ${JSON.stringify(body?.select ?? null)} isn't one of them.`,
          code: "carve-select",
          remedy: "Pick a card in the graph, or read the addresses off GET /api/carve.",
        },
        400,
      );
    }
    const result = await run(demo!, select);
    return result.ok ? c.json(result) : c.json(result.refusal, 422);
  };

  app.post("/api/carve/emit", (c) => runStep(c, runCarveEmit));
  app.post("/api/carve/bridge", (c) => runStep(c, runCarveBridge));
  // There is no `/api/carve/apply`, and adding one is not a follow-up (#230 M3).
  // `chant carve apply` graduates ownership — it resolves the marker that makes
  // chant the owner of a live resource. `runStep` above would take it in four
  // lines and every guard already written would still hold, which is exactly
  // why the refusal has to be stated here rather than assumed: the boundary is
  // not "behold can't", it is "behold won't". What the manifest records about
  // an apply is rendered (carveStatePayload above) and the command is echoed
  // for a person to retype; the trigger stays a human in a terminal, the same
  // posture the Handoff step takes with `terraform state rm`. See
  // src/carve-manifest.ts `APPLY_IS_HUMAN`.
  // The observe beat (#254, chant#1647): chant reads the carved resource live
  // from the carveout, endpoint pointed at the scratch Floci. Same select
  // discipline as emit/bridge (membership in the report), refuses on a
  // non-live boot or before Emit (runCarveObserve). Read-only.
  app.post("/api/carve/observe", (c) => runStep(c, runCarveObserve));

  // The live tier's third action (#254): `terraform plan`, read-only against
  // both the estate and the emulator. Same guard posture as emit/bridge (JSON
  // body so a hostile page preflights; the body itself is empty `{}`), but no
  // `select` — the plan speaks for the whole armed estate, and its verdict
  // line is the beat: no destroy. Refuses on a non-live boot (runCarvePlan).
  app.post("/api/carve/plan", async (c) => {
    const block = demoBlock();
    if (block) {
      return c.json({ error: block, code: "read-only", remedy: "The live plan runs inside a demo copy — `behold demo carve --live`." }, 403);
    }
    if (!(c.req.header("content-type") ?? "").includes("application/json")) {
      return c.json({ error: "send application/json", code: "carve-action", remedy: "POST {} with content-type application/json" }, 415);
    }
    const result = await runCarvePlan(demo);
    return result.ok ? c.json(result) : c.json(result.refusal, 422);
  });

  // A static report has no substrates to probe and no git history that means
  // anything (the file may sit anywhere). Answer empty instead of running a
  // Docker probe and a `git log` for a picture that cannot use either.
  app.get("/api/substrates", (c) => c.json({ substrates: [] }));
  app.get("/api/history", (c) => c.json({ commits: [] }));
  // …and neither does it have a chant project to build a resource rollup or a
  // CI projection from. The SPA asks for both on every load; without these the
  // project-shaped handlers shell chant at a directory that was never a chant
  // project and hand back a 500 the page then logs (#254 — surfaced by driving
  // the walkthrough in a browser, where `/api/resources` 500'd on every boot).
  app.get("/api/resources", (c) => c.json({ byComponent: {} }));
  app.get("/api/ci", (c) => c.json({ stages: [], jobs: [], forge: null }));
}

/**
 * Re-adopt a persisted, unconcluded dispatched run (#165 §6): regenerate the
 * pipeline the run was dispatched for and follow it by its saved id — the
 * reader a restarted behold owed a live prod run. Shared by the boot path
 * (called once, best-effort, after `behold serve` starts) and the explicit
 * `POST /api/ci/readopt`. Returns what happened, as a word the caller can
 * print or serve: `readopted` (the follow started), `none` (nothing
 * persisted, or it already concluded), or a refusal with its reason (gh not
 * ready, pipeline gone, runner busy) — a refusal leaves the record alone, so
 * the next attempt still has it.
 */
/** The follow's honesty limits (#165 §6), overridable from the environment so
 * an acceptance run can make a dead stream happen on purpose:
 * `BEHOLD_CI_FOLLOW_TIMEOUT_MS` (default 6h) and `BEHOLD_CI_POLL_FAIL_BUDGET`
 * (default 24 consecutive failed polls). Unparseable values are ignored. */
function followLimits(env: Record<string, string | undefined> = process.env): { followTimeoutMs?: number; pollFailBudget?: number } {
  const timeout = Number.parseInt(env.BEHOLD_CI_FOLLOW_TIMEOUT_MS ?? "", 10);
  const budget = Number.parseInt(env.BEHOLD_CI_POLL_FAIL_BUDGET ?? "", 10);
  return {
    ...(Number.isInteger(timeout) && timeout >= 0 ? { followTimeoutMs: timeout } : {}),
    ...(Number.isInteger(budget) && budget > 0 ? { pollFailBudget: budget } : {}),
  };
}

async function readoptDispatchedRun(
  cfg: ServerOptions,
  runner: Runner,
): Promise<{ outcome: "readopted"; run: DispatchedRun } | { outcome: "none" } | { outcome: "refused"; reason: string; run: DispatchedRun }> {
  const run = readDispatchedRun(cfg.projectDir);
  // A LOST run is exactly the one worth re-adopting: the stream died, the run
  // itself may still be live on the forge, and `gh run view <id>` reads it as
  // well after a restart as before. ok/failed are GitHub's own verdicts and
  // final; those stay concluded.
  if (!run || (run.concluded && run.concluded.verdict !== "lost")) return { outcome: "none" };
  const ready = await ghReady();
  if (!ready.ok) return { outcome: "refused", reason: ready.reason ?? "gh is not ready", run };
  const pipeline = await ciPipeline(cfg.projectDir, run.env ? { env: run.env } : {}, "github").catch(() => undefined);
  if (!pipeline || pipeline.jobs.length === 0) {
    return { outcome: "refused", reason: "no generated GitHub pipeline to paint the run onto — `chant build --components --generate github` first", run };
  }
  const started = runner.track(`GitHub Actions ${run.workflow} (re-adopted run ${run.runId})`, (io) => {
    io.line(`● re-adopting run ${run.runId} (${run.workflow}, dispatched ${run.dispatchedAt}) — \`gh run view\` is the durable read`);
    return followRun(run.runId, pipeline, {
      ...followLimits(),
      onLine: io.line,
      onProgress: io.progress,
      onAdopted: ({ runId, url }) => saveDispatchedRun({ ...run, runId, ...(url ? { url } : {}) }),
      onConcluded: ({ verdict }) => concludeDispatchedRun(cfg.projectDir, run.runId, verdict),
    });
  });
  if (!started) return { outcome: "refused", reason: `busy — ${runner.running} is running`, run };
  return { outcome: "readopted", run };
}

/**
 * The lexicons whose live read can report a node BELOW the declaration
 * boundary (#86, #393). chant paints a node `runtime` only when it carries
 * `runtimeOwner`, the declared entity the live object belongs to: a Pod's
 * owner-reference chain (chant#1077), or the ECS service whose tasks they are
 * (chant#5448). Azure, GCP, Fly, Helm's releases, a Terraform root and a
 * choudoufu estate report no such owner, so the `runtime` stop there could only
 * ever answer "nothing below the declaration boundary". `/api/project`
 * publishes whether any member declares one of these, and the SPA's palette and
 * View tab offer the stop only then.
 *
 * Kustomize and Helm declare Kubernetes objects, but a chant project that
 * reaches a cluster to read them declares `k8s` as well (that is what the
 * cluster connection lives on), so one word is enough.
 */
const RUNTIME_LEXICONS = new Set(["k8s", "aws"]);

/** A runtime lexicon whose owner ids are trustworthy only from some chant on. An older chant's ECS tasks named an owner that
 * was not a node id on a named stack (chant#5490), so below the floor the stop is not offered for that lexicon and its runtime
 * children are dropped rather than nested under a guess. */
const RUNTIME_LEXICON_FLOORS: Readonly<Record<string, ChantFloor>> = { aws: floorFor("ECS tasks under their service") };

/** A node from the aws lexicon: chant's `lexicon` field, or the `AWS::` kind prefix where an IR leaves the field off. */
const isAwsNode = (n: { kind: string; lexicon?: string }): boolean => n.lexicon === "aws" || n.kind.startsWith("AWS::");

/** The groups a logical card's title may drop the name of (#396 finding 1):
 * the estate's member/root boxes, off the IR the projection was handed. The
 * lens draws containers of its own (`estate terralith-4`, `root prod`) while
 * the ids stay `<member>/<address>`, so without this a choudoufu or Terraform
 * card reads its whole composed id at `logical` and its address everywhere
 * else. Undefined on a graph that carries no such grouping, where it is the
 * no-op it has always been. */
function cardPrefixesOf(ir: GraphIR): Record<string, string[]> | undefined {
  const byStack = (ir.groups as { byStack?: Record<string, string[]> }).byStack;
  return byStack && Object.keys(byStack).length ? byStack : undefined;
}

/** behold#1162: each app's graph pane session, for `behold export --graphdb`, which writes its rows. */
const GRAPH_SESSIONS = new WeakMap<Hono, GraphSession>();

/** The graph pane session `createApp` mounted on `app`. */
export function graphSessionOf(app: Hono): GraphSession | undefined {
  return GRAPH_SESSIONS.get(app);
}

export function createApp(
  cfg: ServerOptions,
  broadcaster: Broadcaster = new Broadcaster(),
  frames: FrameBuffer = new FrameBuffer(),
  given?: Runner,
): Hono {
  // behold#571: with --repos, `cfg.projectDir` answers for the request's `?repo=`.
  if (cfg.viewRepos) scopeServedDirs(cfg);
  // #569: a public serve never builds an OpRunner, whatever it was handed.
  const runner: Runner = cfg.public
    ? new ReadOnlyRunner()
    : given ??
      new OpRunner({
        projectDir: cfg.projectDir,
        broadcaster,
        onDone: (opEnv) => captureFrame(cfg.projectDir, opEnv ?? cfg.env, frames, broadcaster),
      });
  const app = new Hono();
  // behold#631: each checkout's component -> dependencies and wave, from its components graph's last draw, for /api/chant/pr.
  const chantNeeds = new Map<string, { needs: Record<string, string[]>; waves: Record<string, number> }>();
  // Only this machine, and only behold's own pages, may write (src/request-guard.ts).
  // #569: a public serve lets no one write.
  const guard = {
    allowedHosts: allowedHostsFrom(cfg.allowedHosts ?? []),
    ...(cfg.host ? { boundHost: cfg.host } : {}),
    ...(cfg.public ? { public: true } : {}),
  };
  app.use("*", async (c, next) => {
    const verdict = guardRequest(
      {
        method: c.req.method,
        host: c.req.header("host") ?? new URL(c.req.url).host,
        origin: c.req.header("origin") ?? null,
        secFetchSite: c.req.header("sec-fetch-site") ?? null,
      },
      guard,
    );
    if (!verdict.ok) {
      if (verdict.status === 405) c.header("allow", "GET, HEAD, OPTIONS");
      return c.json({ error: verdict.error, code: verdict.status === 405 ? "public" : "request-refused" }, verdict.status);
    }
    await next();
  });
  // behold#571: `?repo=<name>` serves that checkout for this request; an unknown name is refused here.
  if (cfg.viewRepos) viewReposMiddleware(app, cfg.viewRepos);
  // #569: the op tools' reads are refused and the page carries the public flag.
  if (cfg.public) publicRoutes(app, webRoot, !!cfg.terragucci);
  // A test's fake choudoufu answers every read, the member via's included
  // (src/choudoufu-member.ts `setChoudoufuRunner`); undefined in production.
  setChoudoufuRunner(cfg.choudoufu?.run);
  setEstateLexiconRead(cfg.choudoufu ? (cfg.choudoufu.lexicon ?? null) : undefined);
  setChoudoufuChantDeps(cfg.choudoufu ? (cfg.choudoufu.chant ?? null) : undefined);
  // #464: the declared workspace this app serves, if any — the estate code asks
  // it which member a directory is and what the declaration names it.
  setServedWorkspace(cfg.workspace);
  // #690: the person a request approves as, from the trusted header, `--as`,
  // or chant's own fallback (src/approver.ts).
  const approverOf = (c: { req: { header(name: string): string | undefined } }): ApproverRead =>
    approverFor(cfg.approver ?? {}, (name) => c.req.header(name));
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "GET") return withReadSignal(c.req.raw.signal, next);
    await next();
  });
  // #517: the guarded product repo (terragucci or SQL Yodeler) being served.
  const guardedRepo = () => servedProductRepo(cfg.projectDirs ?? [cfg.projectDir]);
  const tgConfig = (): string | undefined => {
    const r = guardedRepo();
    return r?.product === "terragucci" ? r.config : undefined;
  };
  // #489: a terragucci repo is applied by its pipeline only. Asked per request,
  // because a project switch changes cfg.projectDir under a running server.
  // #500: an allowlist. Every method but GET, HEAD and OPTIONS is refused,
  // on every path, unless TERRAGUCCI_ALLOWED_WRITES names the route.
  // #517: a SQL Yodeler repo gets the same allowlist, refused with
  // `code: "sql-yodeler"`.
  app.use("*", async (c, next) => {
    const what = refusedWrite(c.req.method, c.req.path);
    if (!what) return next();
    const repo = guardedRepo();
    if (what && repo) return c.json(productRefusal(repo, what), 409);
    await next();
  });

  // behold#1026: no chant project here (an index store, an empty directory): behold only reads.
  // Asked per request, since a project switch changes cfg.projectDir (src/index-only.ts).
  app.use("*", async (c, next) => {
    if (cfg.public || cfg.carveReport || cfg.terralithDemo || cfg.projectDirs || cfg.workspace || guardedRepo()) return next();
    const refusal = indexOnlyRefusal(c.req.method, c.req.path);
    if (refusal && servesNoProject(cfg.projectDir)) return c.json(refusal, 409);
    await next();
  });

  // #490: the reports' marks, when serve was given --terragucci.
  // behold#749: under --repos, a request for another checkout reads that checkout's project, not the pinned one.
  const viewRepos = cfg.viewRepos;
  // behold#969: a served chant repo whose pipeline writes composed pr-report/v1 documents answers the ask mode's two
  // reads from them, ahead of the terragucci read; any other checkout falls through to it.
  if (cfg.terragucci) {
    const t = cfg.terragucci;
    const via = { ...(t.aws ? { aws: t.aws } : {}), ...(t.fetch ? { fetch: t.fetch } : {}) };
    chantComposedFeedRoutes(app, () => cfg.projectDir, {
      ...(cfg.chantReportUrl ? { reportUrl: cfg.chantReportUrl } : {}),
      reportSource: (url) => reportSourceOf(url, via),
      dependsOn: (d) => chantNeeds.get(d)?.needs,
      ...(t.aws ? { aws: t.aws } : {}),
    });
  }
  if (cfg.terragucci) terragucciRoutes(app, { ...cfg.terragucci, ...(viewRepos ? { otherRepo: () => readsOtherRepo(viewRepos) } : {}) }, () => cfg.projectDirs ?? [cfg.projectDir]);
  // #509: a control repo's projects, from estate.json and each project's run view.
  if (cfg.terragucci) terragucciEstateRoutes(app, cfg.terragucci, () => cfg.projectDirs ?? [cfg.projectDir]);
  // #525: each environment's newest release, from the release ledger on chant/lifecycle.
  releasesRoutes(app, () => cfg.projectDir);
  // behold#1035: a terragucci repo's templates, and a request that dispatches terragucci's request workflow
  // (allowlisted on a terragucci repo; the handler refuses any repo that is not terragucci with templates).
  templatesRoutes(app, {
    dirs: () => cfg.projectDirs ?? [cfg.projectDir],
    runner,
    broadcaster,
    claimed: (c) => {
      const a = approverOf(c);
      return a.ok ? a.approver.principal : undefined;
    },
    preview: () => !!cfg.previewMode,
    ...(cfg.templatesIo ? { io: cfg.templatesIo } : {}),
  });
  // #526: SQL Yodeler's report and drift, read from files; never yodel, never the database.
  if (cfg.yodelReport) yodelReportRoute(app, cfg.yodelReport, () => cfg.projectDirs ?? [cfg.projectDir]);
  // #522: gate history from chant/lifecycle through chant's gate-audit, any product.
  lifecycleHistoryRoute(app, () => repoBase(cfg.projectDirs ?? [cfg.projectDir]));
  // behold#815, #818: the run index's URL, the flag's or else the workspace declaration's.
  const ciRuns = ciReportUrlOf(cfg.ciReportUrl, cfg.ciReportUrlDeclared);
  // #899: the run index's entries, for the runs since each component's release. None without a report URL.
  const runIndexEntries = async (): Promise<CiRunEntry[]> =>
    ciRuns ? ((await readCiRunIndex(reportSourceOf(ciRuns.url), ciRuns.url).catch(() => ({ entries: undefined }))).entries ?? []) : [];
  // behold#631: a chant project's pull-request loop (chant components pr-plan, pr-apply), from its reports, run logs and gate ledger.
  {
    const t = cfg.terragucci;
    const via = { ...(t?.aws ? { aws: t.aws } : {}), ...(t?.fetch ? { fetch: t.fetch } : {}) };
    const runs = t ? terragucciSource(t.runsSource ?? t.source, via) : undefined;
    // behold#752: chant's fan-out demo, from its own records; its stages are the pull-request loop's runs.
    const chantDemo = cfg.chantDemo ? new ChantDemo({ source: cfg.chantDemo, ...(cfg.chantReportUrl ? { reportUrl: cfg.chantReportUrl } : {}), ...via }) : undefined;
    if (chantDemo) chantDemoRoutes(app, chantDemo);
    // behold#815: chant's run index and each run's events, from the runner's report URL.
    const ciRunFor = ciRuns ? ciRunsRoutes(app, { ...ciRuns, ...via }) : undefined;
    // behold#685: a plan job run on this machine (chant ci run --local), beside CI's run of it from the index.
    localRunRoutes(app, { workspace: servedWorkspace, runner, broadcaster, ...(cfg.env ? { env: cfg.env } : {}), preview: () => !!cfg.previewMode, ...(ciRunFor ? { ciRunFor } : {}) });
    // behold#999: adopt a stock member into its engine tier. A Terraform root into choudoufu: promote's read-only report, and the gated promote started as a delegated write. A Pulumi stack into plunge: plunge stack adopt's read-only classification, and the same classification started as a delegated action; the confirm is a person's.
    adoptionRoutes(app, {
      workspace: servedWorkspace,
      runner,
      broadcaster,
      readReport: (root, member, state) => rootReader(root).readPromoteReport(member, state),
      preview: () => !!cfg.previewMode,
      recorded: () => cfg.adoptRecorded,
    });
    chantPrRoute(app, () => cfg.projectDir, {
      ...(chantDemo ? { demoReports: (d: string, g?: GitRun) => chantDemo.prReports(d, g), ...(runs ? { source: runs } : {}) } : runs ? { source: runs } : {}),
      ...(cfg.chantReportUrl ? { reportUrl: cfg.chantReportUrl } : {}),
      // The report URL is read through the same S3 client and endpoint handling as --terragucci's.
      // behold#765: the demo's own URL through the demo's source, as its runs are read (reports/ beside its records first).
      reportSource: (url) => chantDemo?.reportSource(url) ?? reportSourceOf(url, via),
      // A blocked component's blocker, from the edges of the components graph last drawn for the checkout.
      dependsOn: (d) => chantNeeds.get(d)?.needs,
      componentWaves: (d) => chantNeeds.get(d)?.waves,
    });
  }
  // #524: a SQL Yodeler repo's lane over its migrate and wave gates on chant/lifecycle.
  sqlYodelerLaneRoute(app, () => {
    const r = guardedRepo();
    return r?.product === "sql-yodeler" ? dirname(r.config) : undefined;
  });

  // `behold demo terralith`: the walkthrough page and its one read.
  if (cfg.terralithDemo) terralithRoutes(app, cfg.terralithDemo);

  // Carve mode (#252) claims /api/graph, /api/project and friends before the
  // project-shaped handlers are registered — see carveRoutes.
  if (cfg.carveReport) carveRoutes(app, cfg.carveReport, cfg.carveDemo);

  // The dots preview (#712) claims /api/graph and /api/project the same way;
  // only scripts/dots-preview.ts sets it, never `behold serve`.
  if (cfg.dotsPreview) dotsPreviewRoutes(app, cfg.dotsPreview);

  // The tier axis (#70, #470): the served project's `chant.config.ts`
  // `buildParams` entry with a string `enum` (src/project.ts `readTierParam`).
  // Read per request, through the same `detectProject` the env picker uses, so
  // editing the config needs no restart and a project switch needs no reset.
  // It feeds every `optsFromQuery` call below (a picked `?tier=` reaches chant
  // as `--param`), the `/api/project` tier picker, `deployAxes()`'s current-
  // tier read and the wrong-tier notes.
  const tiersFor = async (dir: string = cfg.projectDir): Promise<TierConfig | undefined> =>
    (await detectProject(dir).catch(() => undefined))?.tiers;
  // What is left of `.behold.json` (#70, #470): the deprecated members list.
  // `let` (#195): a project switch re-reads it.
  const predictDeps: PredictMemberDeps = cfg.behaviour ?? { read: graphIr };
  let beholdConfig = loadBeholdConfig(cfg.projectDir);
  // The operator's settings for this project (#470, src/user-settings.ts):
  // the behaviour overlay's traffic level. Per-user, outside the project; a
  // project served before #470 has its `.behold.json` block read in once.
  let userSettings = readUserSettings(cfg.projectDir);
  // The executor contract (#165, #61): which envs deploy through a forge, per
  // the member's `chant.config.ts` environments, read through chant's
  // `workspace graph --composites` (#470, src/executor.ts). A designated env never deploys from this machine — not via
  // Deploy, not via a committed ApplyOp, not via auto-sync — and the only
  // approval affordance it gets is the run's own address on the forge, because
  // a GitHub environment protection rule is cleared by a GitHub identity behold
  // does not have and must not acquire. Fail-closed: an entry behold cannot
  // honour still disables local Deploy for its env, and says why.
  const executorFor = (env: string | undefined): Promise<ExecutorDesignation | undefined> => executorDesignation(cfg.projectDir, env);
  /** What Deploy can do for a designated env right now, for the SPA and the
   * dispatch route: dispatchable through gh, or disabled with the reason. */
  const executorStatus = (env: string, d: ExecutorDesignation, pipeline?: CiPipeline): ExecutorStatus => {
    if ("invalid" in d) return { ok: false, reason: d.invalid };
    if (d.forge !== "github") {
      return { forge: d.forge, workflow: d.workflow, ok: false, reason: `env ${env} deploys through ${d.forge} per chant.config.ts, and behold has no ${d.forge} trigger (only GitHub Actions, via your gh) — Deploy stays disabled here; run the pipeline on the forge` };
    }
    const r = resolveWorkflow(cfg.projectDir, pipeline ?? { stages: [], jobs: [] }, d.workflow);
    return "workflow" in r ? { forge: d.forge, workflow: d.workflow, ok: true } : { forge: d.forge, workflow: d.workflow, ok: false, reason: r.reason };
  };
  const forgeRefusal = (env: string, d: ExecutorDesignation, what: string) => ({
    error: `${what} is refused: env ${env} deploys through ${"invalid" in d ? "a forge" : `${d.forge} (${d.workflow})`} per chant.config.ts's environment executor — behold never runs it from this machine`,
    code: "executor-forge",
    remedy: "invalid" in d ? `Fix chant.config.ts: ${d.invalid}` : `Use Deploy (POST /api/ci/dispatch?env=${env}), which dispatches the designated workflow through your gh login.`,
  });

  // The kube context chant binds for an environment (`k8s.profiles.<env>.
  // context`, falling back to the kubeconfig's current-context — the same
  // resolution `/api/project` reports as `k8sBinding`). Used as the
  // multi-cluster tiebreak for anchoring/logical projection (cluster-anchor.ts
  // `boundManagedCluster`) — read per call because both the profiles and the
  // kubeconfig can change under a running server. Never throws: no k8s
  // lexicon, no kubeconfig, no readable kubeconfig at all resolve to
  // undefined, which every consumer treats as "no opinion".
  const boundK8sContext = async (env: string | undefined): Promise<string | undefined> => {
    try {
      const { lexicons, k8sProfiles } = await detectProject(cfg.projectDir);
      if (!lexicons.includes("k8s")) return undefined;
      return resolveK8sTarget(k8sProfiles, env ?? cfg.env, await loadKubeconfig())?.label;
    } catch {
      return undefined;
    }
  };

  // The bases an estate's `sourceLoc.file` can be relative to (#224). chant
  // reports each member's files against that member's own graph root, so the
  // kustomize lens (src/logical-kustomize.ts — it probes for a kustomization
  // file on disk) needs every member's graph path AND project root, not just
  // the primary's. Probing a base that belongs to a different member is
  // harmless: a miss is a directory that isn't there.
  //
  // The kube binding is the other half of that threading, and it is
  // deliberately NOT per-member: `boundK8sContext` resolves the PRIMARY
  // project's `k8s.profiles.<env>.context` and every estate consumer
  // (addClusterAnchorEdges since #103, the logical lens's cluster-box
  // tiebreak) gets that one answer. An estate is served against one cluster —
  // that is what makes it an estate rather than three projects — and a
  // per-member binding would mint one cluster box per member and split the
  // very picture composition exists to join. A member bound elsewhere is a
  // real case, and the honest place to fix it is per-project env targeting
  // (the M4 report's open question), not a fan-out here.
  const estateSourceRoots = async (opts: GraphOptions): Promise<string[]> =>
    (await Promise.all((cfg.projectDirs ?? []).map(async (dir) => [await graphPath(dir, opts), dir]))).flat();

  app.get("/healthz", (c) => c.json({ ok: true, projectDir: cfg.projectDir, env: cfg.env ?? null, frames: frames.size }));

  // #569 step 2: the kiosk, a looping terragucci demo narrated from demo.json.
  const demoSource = cfg.terragucci ? terragucciSource(cfg.terragucci.source, { ...(cfg.terragucci.aws ? { aws: cfg.terragucci.aws } : {}), ...(cfg.terragucci.fetch ? { fetch: cfg.terragucci.fetch } : {}) }) : undefined;
  const listedDemos = demoSource ? terragucciDemosRoute(app, demoSource) : undefined;
  kioskRoute(app, webRoot, !!cfg.terragucci, guard.allowedHosts, { chantDemo: !!cfg.chantDemo, ciRuns: !!ciRuns, ...(listedDemos ? { listed: listedDemos } : {}) });
  // behold#571: the image link previews show, which the kiosk's og:image names.
  shareImageRoute(app, webRoot);
  // behold#571: the kiosk's "Pipeline metrics", from Prometheus; dora.json beside the reports when Prometheus has no DORA gauges.
  const doraSource = cfg.terragucci && cfg.prometheus ? terragucciSource(cfg.terragucci.source, { ...(cfg.terragucci.aws ? { aws: cfg.terragucci.aws } : {}), ...(cfg.terragucci.fetch ? { fetch: cfg.terragucci.fetch } : {}) }) : undefined;
  metricsRoute(app, { ...(cfg.prometheus ? { prometheus: cfg.prometheus } : {}), ...(doraSource ? { doraFile: async () => (await doraSource.read("dora.json")) ?? (await doraSource.read("estate/dora.json")) } : {}) });
  // behold#571: a job's trace for the kiosk's Trace view, from Tempo, by fixed queries only.
  tracesRoute(app, cfg.tempo ? { tempo: cfg.tempo } : {});
  // A page per listed demo (/choudoufu-compose, ...); an old tool's URL redirects to /.
  vendorRoutes(app, webRoot, !!cfg.terragucci, guard.allowedHosts, { chantDemo: !!cfg.chantDemo, ciRuns: !!ciRuns });

  // Deployment lanes (#5): the captured keyframes as a per-substrate filmstrip.
  app.get("/api/frames", (c) => c.json({ frames: frames.summaries() }));

  // The lanes page: the graph morphing between keyframes (pinhole #81), a playhead
  // filmstrip below. Needs ≥2 distinct frames — edit the source or wait for a poll.
  app.get("/lanes", (c) => {
    const all = frames.all();
    if (all.length < 2) {
      // #198: themed like everything else — the persisted behold.theme applies
      // via the SPA's own /theme.js; the hexes are pre-boot fallbacks only.
      return c.html(
        `<!doctype html><meta charset=utf-8>` +
          `<script type="module">import { initTheme } from "/theme.js"; initTheme();</script>` +
          `<body style="font:14px system-ui;background:var(--bg,#1e1e2e);color:var(--muted,#777a8c);padding:2rem">` +
          `<h3 style="color:var(--fg,#cdd6f4)">deployment lanes</h3><p>${all.length} frame(s) captured — need at least two to scrub.</p>` +
          `<p>Frames accrue when the estate moves: hit <b style="color:var(--fg,#cdd6f4)">↻ Refresh</b> (captures the current live state), run a <b style="color:var(--fg,#cdd6f4)">Sync</b>/Adopt, edit the source, or serve with <code>--poll</code> against a moving environment. Then reload.</p>` +
          `<p><a href="/" style="color:var(--pending,#58a6ff);text-decoration:none">← back to the graph</a></p></body>`,
      );
    }
    return c.html(renderLanes(all, frames.summaries()));
  });

  // Delegated writes (#7 Sync / #8 Adopt): the project's committed Ops, and a
  // trigger. behold NEVER applies — it runs `chant run <op>` on the executor and
  // streams the phases as the now-line. It holds no apply creds.
  // Ops are discovered across every served project (#31): an Op lives in its own
  // project and `chant run` executes it there.
  // behold#631: read per request, never once at start. Under `serve --repos`,
  // `?repo=` scopes cfg.projectDir to that checkout for the request, and a
  // list taken here kept the default checkout's: every repo answered
  // /api/project with the first checkout's member kinds, so a chant repo
  // served beside a Terraform one read as Terraform and the kiosk hid its
  // Components view.
  const estateDirs = (): string[] => cfg.projectDirs ?? [cfg.projectDir];
  /** The runtime tier (#86): with `runtime`, nest each runtime child under its owner, else drop them. A runtime child from an
   * AWS read is dropped too when a served member's chant is below `AWS_RUNTIME_TASKS_CHANT_FLOOR`, whose owner ids it names. */
  const runtimeTier = <T extends Parameters<typeof attachRuntimeContainment>[0] & Parameters<typeof pruneRuntimeChildren>[0]>(ir: T, runtime: boolean): T => {
    if (!runtime) return pruneRuntimeChildren(ir);
    const aws = RUNTIME_LEXICON_FLOORS.aws!;
    if (estateDirs().some((d) => !floorMet(aws, resolveChant(d).version))) pruneRuntimeChildren(ir, isAwsNode);
    return attachRuntimeContainment(ir);
  };
  const estateOps = () => discoverEstateOps(estateDirs());

  app.get("/api/ops", (c) =>
    c.json({
      ops: estateOps(),
      running: runner.running,
      // The substrates Adopt is offered on — the SPA gates the per-node button on
      // this so the "which lexicons live-import" truth stays server-side.
      adoptLexicons: LIVE_IMPORT_LEXICONS,
      // Auto-sync mode (#29), so the SPA can show the banner.
      autoSync: cfg.autoSync ?? "off",
      // Local mode (#46): the booted emulators, so the SPA shows a "local · up"
      // banner. null when not in --local (or nothing to boot).
      local: cfg.emulators && cfg.emulators.length
        ? { emulators: cfg.emulators.map((e) => ({ lexicon: e.lexicon, name: e.name, endpoint: e.endpoint })) }
        : null,
      // M3 (#54): the last known apply progress model, so a client that opens
      // (or reloads) mid-apply hydrates the structured wave/phase view instead
      // of starting blank — the `apply` SSE event (below) carries every update
      // after that. `status: "idle"` (initialApplyProgress) when nothing has
      // applied yet this session.
      applyProgress: runner.applyProgress,
      // The run playhead (#284 item 2): the steps of the Op run this session
      // last triggered or followed (#679), so a client opening (or reloading) mid-run
      // hydrates the playhead instead of starting blank — the `run` SSE event
      // carries every update after that. `status: "idle"` when nothing has run.
      runState: runner.runState,
      // #234 join 3: the operator strip's last known model, so a client that
      // opens (or reloads) hydrates the strip instead of starting blank — same
      // reason `runState` is here. `declared: []` until the ops lens has been
      // opened once, since that is where the op.json read happens.
      operatorState: runner.operatorState,
    }),
  );

  app.post("/api/ops/:name/run", async (c) => {
    // Preview: committed Ops (Sync/Adopt/generic) are git/PR or unscoped writes —
    // not part of the locked-down Loom-on-Floci demo. Local deploy goes via
    // /api/apply instead. (The SPA also hides these controls; this is the guard.)
    if (cfg.previewMode) return c.json({ error: "disabled in preview mode" }, 403);
    const name = c.req.param("name");
    const info = estateOps().find((o) => o.name === name);
    if (!info) {
      return c.json({ error: `no Op named "${name}" in the estate` }, 404);
    }
    // A committed ApplyOp targeting a designated env is the same local apply
    // in a different coat (#165): refused the same way, for the same reason.
    // Asked of the Op's OWN member — a composed estate's member designates in
    // its own `.behold.json`, and the primary's says nothing about it.
    const designatedEnv = info.kind === "apply" ? await executorDesignation(info.dir, info.env) : undefined;
    if (designatedEnv && info.env) return c.json(forgeRefusal(info.env, designatedEnv, `running ${name}`), 409);
    if (!runner.trigger(name, info.env, info.dir)) {
      return c.json({ error: `an Op is already running (${runner.running})` }, 409);
    }
    return c.json({ started: true, name });
  });

  // Substrate readiness (M5, #54): is each substrate the project needs actually
  // running (Floci, k3d, GitLab CI, Forgejo)? Read-only detection.
  app.get("/api/substrates", async (c) => {
    return c.json({ substrates: await detectSubstrates(cfg.projectDir, cfg.previewMode, await boundK8sContext(cfg.env)) });
  });

  // Bring up a substrate — run its local script (e.g. scripts/local/local-up.sh)
  // through the shared running-guard, streaming to the `op` channel; the strip
  // re-detects on the post-run `changed`. behold triggers; the script does it.
  app.post("/api/substrates/:name/up", async (c) => {
    const name = c.req.param("name");
    const sub = (await detectSubstrates(cfg.projectDir, cfg.previewMode)).find((s) => s.name === name);
    if (!sub) return c.json({ error: `unknown substrate "${name}"` }, 404);
    if (!sub.bringUp) return c.json({ error: `no bring-up available for "${name}"` }, 400);
    const { label, cmd, args } = sub.bringUp;
    // A forge substrate's "bring-up" IS a pipeline run (#163), and behold
    // knows the pipeline's structure (`/api/ci`'s stages/jobs, each job
    // correlated to its component) — so it runs with apply-shaped progress on
    // the dial instead of only a raw log tail. A pipeline that can't be
    // parsed (generation failed, older chant) degrades to the plain bring-up.
    const PIPELINE_FORGES: Record<string, CiForge> = { "gitlab-ci": "gitlab", forgejo: "forgejo" };
    const forge = PIPELINE_FORGES[name];
    if (forge) {
      const parsed = await ciPipeline(cfg.projectDir, { env: cfg.env }, forge).catch(() => undefined);
      if (parsed && parsed.jobs.length > 0) {
        if (!runner.pipeline(`${sub.label} pipeline`, cmd, args, cfg.projectDir, parsed)) {
          return c.json({ error: `busy — ${runner.running} is running` }, 409);
        }
        return c.json({ started: true, name, ran: label, pipeline: { stages: parsed.stages.length, jobs: parsed.jobs.length } });
      }
    }
    if (!runner.bringUp(`bring up ${sub.label}`, cmd, args, cfg.projectDir)) {
      return c.json({ error: `busy — ${runner.running} is running` }, 409);
    }
    return c.json({ started: true, name, ran: label });
  });

  // Reset the local emulator (Floci #16 recovery): tear it down + boot it clean,
  // so a subsequent apply lands on an empty emulator (all creates, no fixed-name
  // collisions) instead of re-applying deployed stacks — which the emulator
  // can't do idempotently (github.com/lex00/floci/issues/16). Runs the project's
  // own local-down + local-up through the shared guard; behold triggers, the
  // scripts do the work. Gated on those scripts existing (a local/Floci project).
  app.post("/api/local/reset", (c) => {
    const down = join(cfg.projectDir, "scripts/local/local-down.sh");
    const up = join(cfg.projectDir, "scripts/local/local-up.sh");
    if (!existsSync(down) || !existsSync(up)) {
      return c.json({ error: "no local-down.sh / local-up.sh in scripts/local — reset is only for local emulator projects" }, 400);
    }
    // One guarded op: down then up. `&&` — a failed teardown shouldn't leave a
    // half-booted emulator; the stream shows both scripts' output.
    if (!runner.bringUp("reset local emulator", "bash", ["-c", "bash scripts/local/local-down.sh && bash scripts/local/local-up.sh"], cfg.projectDir)) {
      return c.json({ error: `busy — ${runner.running} is running` }, 409);
    }
    return c.json({ started: true, ran: "local-down + local-up" });
  });

  // The run playhead's gate read (#284 item 2, chant#1676). The gate a run
  // stopped at is not in the `--json` record stream, so it is reached by
  // asking: `chant run status <name>` prints the newest run's state and, for a
  // gated run, the gate's name and since-when (chant#2121). No `--temporal`:
  // chant removed it with the temporal lexicon, and every run is on the
  // project's resolved runtime (#459).
  //
  // Read-only, and pull rather than push: behold asks when a client is looking
  // at the ops lens, instead of holding a background poll against Temporal for
  // an Op nobody is watching. A refusal (no Temporal, no run, an older chant)
  // comes back as #193's `{error, code, remedy}` and is stated plainly — the
  // one thing this must never do is answer "no gate pending" when it simply
  // couldn't ask, which would paint an un-signalled gate as progress.
  app.get("/api/ops/:name/status", async (c) => {
    const name = c.req.param("name");
    const info = estateOps().find((o) => o.name === name);
    const run = await runChantRaw(["run", "status", name], info?.dir ?? cfg.projectDir);
    const result = readRunStatus(name, run);
    // Fold it into the playhead so the graph and the pending card agree, and so
    // every subscribed client sees the same answer (the `run` SSE event).
    runner.noteGate(name, result);
    // #679: a run this session did not start renders from its own events:
    // `chant run events <run> --json --follow` replays what chant kept on this
    // host and tails it to run-settle. The runner declines (and says why on
    // the state) below the floor, for a steward run, or for a run it already
    // shows from its events.
    // `chant run status` records a local run only once it settles, so a run in
    // progress elsewhere on this host reads as "no run": follow the Op's
    // newest run by name, which `chant run events` accepts.
    if (result.ok) runner.follow(name, result.read, info?.dir ?? cfg.projectDir);
    else if (result.refusal.code === "no-run") runner.follow(name, {}, info?.dir ?? cfg.projectDir, { byName: true });
    const runState = runner.runState;
    if (!result.ok) return c.json({ ...result.refusal, runState }, 422);
    return c.json({ ...result.read, runState });
  });

  // ── The operating loop (#234 joins 1 + 3) ─────────────────────────────────
  //
  // Which served projects actually declare a ConvergeOp, read from the emitted
  // op.json alone (chant's own `searchAttributes.Converge === "true"` predicate)
  // — so the strip is gated on a DECLARATION, found in a file the ops lens
  // already parses, and behold never shells `chant operator status` at a project
  // that has no operating loop to report on.
  const convergeDirs = (): { dirs: string[]; declared: ReturnType<typeof declaredConvergeOps> } => {
    const dirs: string[] = [];
    const declared: ReturnType<typeof declaredConvergeOps> = [];
    for (const f of discoverOpIrs(estateDirs())) {
      const parsed = readOpIr(f.path, (p) => readFileSync(p, "utf8"));
      if (!parsed.ok) continue; // the lens itself refuses on an unreadable op.json; this read only counts loops
      const mine = declaredConvergeOps([parsed.ir]);
      if (!mine.length) continue;
      declared.push(...mine);
      if (!dirs.includes(f.dir)) dirs.push(f.dir);
    }
    return { dirs, declared };
  };

  // The operator strip's read (#234 join 3, chant#1485). Pull rather than push,
  // exactly like the run playhead's gate read above: behold asks while a client
  // is looking at the ops lens, instead of holding a background poll for a loop
  // nobody is watching, and the runner broadcasts only a CHANGED answer.
  //
  // What comes back is ONE tick per ConvergeOp — `chant operator status` keeps
  // `records.at(-1)` and drops the rest. So this read can only ever feed a
  // strip, and `operatorNote` says so out loud rather than leaving a reader to
  // assume the one line is the newest of many behold chose to show. The history
  // is the `/api/operator/log` read below (chant#2029), which the strip points
  // at instead of pretending it does not exist.
  app.get("/api/operator/status", async (c) => {
    const { dirs, declared } = convergeDirs();
    runner.noteDeclaredConvergeOps(declared);
    if (!dirs.length) {
      const state = runner.noteOperator({
        ok: false,
        refusal: {
          error: "This project declares no operating loop — no emitted Op carries chant's `Converge` search attribute.",
          code: "no-operator",
          remedy: HOW_TO_DECLARE,
        },
      });
      return c.json({ ...state, operator: state }, 200);
    }
    // A ConvergeOp lives in its own project (#31 multi-estate), so ask each dir
    // that declares one — usually exactly one — and concatenate. A refusal from
    // any of them refuses the whole strip: a partial strip is a picture that
    // undercounts how many loops are running.
    const rows: OpStatusLine[] = [];
    for (const dir of dirs) {
      const run = await runChantRaw(["operator", "status", "--json"], dir);
      const result = readOperatorStatus(run);
      if (!result.ok) return c.json({ ...result.refusal, operator: runner.noteOperator(result) }, 422);
      rows.push(...result.rows);
    }
    const state = runner.noteOperator({ ok: true, rows });
    return c.json({ ...state, operator: state });
  });

  // The operating loop's HISTORY (#234, chant#2029). `chant operator log --json`
  // merges the tick records and the gate resolutions against them into one
  // timestamp-ordered timeline; this is the read behind the history panel that
  // grows from the strip.
  //
  // Three things this route does that the status route above does not:
  //
  //  1. **It checks the version before it spawns.** chant's `resolveCommand`
  //     falls back from `"operator log"` to `"operator"`, so on a chant without
  //     the subcommand this invocation would start the TICK DAEMON — which never
  //     returns and, at a dial of `apply`, dispatches remediation. behold reading
  //     a history must never become behold running an operator. See
  //     OPERATOR_LOG_FLOOR.
  //  2. **It asks for a window, never the ledger.** `--limit` always, `--since`
  //     when the client asks; the answer carries the window it used.
  //  3. **It does not broadcast.** The strip is pushed because it is on screen
  //     and goes stale by itself; the history belongs to whoever opened it. No
  //     SSE event, no interval — a history nobody is reading costs nothing.
  app.get("/api/operator/log", async (c) => {
    // Only the dirs. The DECLARATION is deliberately not noted from here: doing
    // so would broadcast an `operator` event and make every other client repaint
    // a strip because one of them opened a history. The ops lens and the status
    // route are what keep `declared` fresh.
    const { dirs } = convergeDirs();
    if (!dirs.length) {
      return c.json(
        {
          error: "This project declares no operating loop — no emitted Op carries chant's `Converge` search attribute.",
          code: "no-operator",
          remedy: HOW_TO_DECLARE,
          history: null,
        },
        200,
      );
    }

    const window = operatorLogWindow({ limit: c.req.query("limit") ?? null, since: c.req.query("since") ?? null });
    if ("error" in window) {
      return c.json({ error: window.error, code: "operator-log", remedy: "Ask for a bounded window: `?limit=50&since=<iso>`.", history: null }, 400);
    }

    const answers: { entries: OperatorLogEntry[]; malformed: OperatorLogMalformed }[] = [];
    for (const dir of dirs) {
      const version = resolveChant(dir).version;
      if (!meetsFloor(version, OPERATOR_LOG_FLOOR)) {
        return c.json(
          {
            error: `This chant has no \`operator log\` — ${version ? `the project resolves chant ${version}` : "the project's chant"}, and the tick history landed in ${OPERATOR_LOG_FLOOR}.`,
            code: "no-operator-log-cli",
            remedy: `Upgrade the project's chant to ${OPERATOR_LOG_FLOOR} or newer (chant#2029). The strip itself needs only 0.52, so it keeps reading.`,
            history: null,
          },
          422,
        );
      }
      const result = readOperatorLog(await runChantRaw(operatorLogArgs(window), dir));
      // A refusal from any member refuses the whole timeline, for the status
      // route's reason: a timeline missing one loop's ticks is a picture that
      // lies about what the estate's loops did.
      if (!result.ok) return c.json({ ...result.refusal, history: null }, result.refusal.code === "no-operator" ? 200 : 422);
      answers.push({ entries: result.entries, malformed: result.malformed });
    }

    const merged = mergeOperatorLogs(answers, window.limit);
    const history: OperatorHistory = {
      entries: operatorTimeline(merged.entries),
      malformed: merged.malformed,
      window: { limit: window.limit, since: window.since ?? null },
      more: merged.entries.length >= window.limit,
      readAt: new Date().toISOString(),
    };
    return c.json({ history });
  });

  // Record a converge gate's resolution (#234 join 1). Same delegated-write
  // discipline as the op-signal route below — one `runChantRaw` on the project's
  // own chant, the now-line narrating it, chant's stderr returned verbatim on a
  // non-zero exit — and DIFFERENT semantics, which the card states rather than
  // this route silently implying: per chant's own `lifecycle/gate-ledger.ts`,
  // `chant approve` writes a fact and "is not itself the unblock". The next tick
  // reads it. behold never approves on its own initiative; this is a button.
  app.post("/api/operator/approve/:op/:gate", async (c) => {
    // #477: the preview is a look, not a hand on the controls.
    if (cfg.previewMode) return c.json({ error: "approving is disabled in preview mode", code: "preview" }, 403);
    const { op, gate } = c.req.param();
    // The gate belongs to the DISPATCHED op (chant's gate ledger is keyed by op
    // name for exactly that reason), so run in that op's own project dir — the
    // same lookup the signal route makes.
    const info = estateOps().find((o) => o.name === op);
    // #690: recorded as the request's approver, as the workspace gates are.
    const who = approverOf(c);
    if (!who.ok) return c.json({ error: who.refusal.error, code: who.refusal.code, remedy: who.refusal.remedy }, 403);
    broadcaster.emit("op", `✎ approve ${op} ${gate} as ${who.approver.principal} — records a fact; the next tick acts on it`);
    const { code, stderr, stdout } = await runChantRaw(["approve", op, gate, ...approverFlags(who.approver)], info?.dir ?? cfg.projectDir);
    if (code !== 0) {
      return c.json({ error: stderr.trim() || stdout.trim() || `approve exited ${code}`, code: "approve" }, 500);
    }
    return c.json({ recorded: true, op, gate, semantics: APPROVE_SEMANTICS });
  });

  // Approve a gated apply: record the gate's resolution, in the Op's own dir.
  // The route keeps its `/signal/` path for the pages that post to it; the
  // command is `chant run approve <op> <gate>`, chant#2121's rename of `chant
  // run signal`, which chant now refuses (`runOpSignalRenamed`), and it takes
  // no `--temporal` (#459). The approval is a fact on the gate ledger: a
  // runtime that can wake a parked run is told; the local one reads it when
  // the Op runs next, and chant says so on stderr, which comes back as `next`.
  app.post("/api/ops/:name/signal/:gate", async (c) => {
    if (cfg.previewMode) return c.json({ error: "approving is disabled in preview mode", code: "preview" }, 403);
    const { name, gate } = c.req.param();
    const info = estateOps().find((o) => o.name === name);
    // #690: recorded as the request's approver (`--approver`, the flag `chant run approve` reads first).
    const who = approverOf(c);
    if (!who.ok) return c.json({ error: who.refusal.error, code: who.refusal.code, remedy: who.refusal.remedy }, 403);
    broadcaster.emit("op", `✎ approve ${name} ${gate} as ${who.approver.principal}`);
    const { code, stderr, stdout } = await runChantRaw(["run", "approve", name, gate, ...approverFlags(who.approver, { flag: "--approver" })], info?.dir ?? cfg.projectDir);
    if (code !== 0) return c.json({ error: stripAnsi(stderr).trim() || stripAnsi(stdout).trim() || `approve exited ${code}` }, 500);
    const next = stripAnsi(stderr).trim().split("\n").filter(Boolean).at(-1) ?? null;
    return c.json({ approved: true, op: name, gate, next });
  });

  // behold#1308: the policy check over a saved plan. A GET because it writes nothing: the plan is a `show -json`
  // document the person saved in the project, sent to `chant plan policy <policy>` on stdin, and the verdict comes back
  // with every value the plan marks sensitive replaced. Nothing is kept. The page sends it only when the person clicks
  // Check in the Policy tab.
  // behold#1313: once a check has run, its plan file and policy path are watched, and a change sends a
  // `policy-input` event naming them, so the page can run that check again. One watch per served project.
  let policyWatch: { dir: string; watch: PolicyWatch } | undefined;
  const watchPolicyInputs = (plan: string, policy: string): void => {
    if (!plan.trim()) return;
    if (policyWatch?.dir !== cfg.projectDir) {
      policyWatch?.watch.close();
      try {
        policyWatch = { dir: cfg.projectDir, watch: createPolicyWatch(cfg.projectDir, (paths) => broadcaster.emit("policy-input", JSON.stringify({ paths }))) };
      } catch {
        policyWatch = undefined;
        return;
      }
    }
    policyWatch.watch.add(plan, policy.trim() || DEFAULT_POLICY_PATH);
  };
  app.get("/api/policy/check", async (c) => {
    const plan = c.req.query("plan") ?? "";
    const policy = c.req.query("policy") ?? "";
    let answer;
    try {
      answer = await checkPlanPolicy(cfg.projectDir, { plan, policy });
    } catch (e) {
      if (!isReadBudgetRefusal(e) || c.req.raw.signal.aborted) throw e;
      return busy(c, (e as Error).message);
    }
    // A check that could not run is watched too: saving the plan again is how it is fixed. A path outside is not.
    if (answer.ok || (answer.refusal.code !== "plan-outside" && answer.refusal.code !== "policy-outside")) watchPolicyInputs(plan, policy);
    if (!answer.ok) return c.json(answer.refusal, 422);
    return c.json({ view: fromLocalCheck(answer.result) });
  });

  // behold#1313: the saved `show -json` plans in the project, for the Policy tab to offer. Relative paths and modified
  // times only: a file's head is read to tell whether it is a plan, and none of it is sent.
  app.get("/api/policy/plans", (c) => c.json(findSavedPlans(cfg.projectDir)));

  // #477: a declared workspace's waiting gates, from `chant workspace status
  // <env> --json`, keyed member/op/gate the way arugula's workspace block keys
  // them, so a framed behold and the block show the same set. No env picked is
  // the served env, then `local` (the block's default). Not a workspace: an
  // empty list, so the page has nothing to draw.
  // #690: `approver` is who this request's approval would be recorded as
  // (null when behold can't tell, with `approverRefusal` saying why), and
  // `approverIdentity` adds where that came from and whether behold holds the
  // person's key, so a card says it before the click.
  app.get("/api/workspace/gates", async (c) => {
    const ws = servedWorkspace();
    const env = c.req.query("env") || cfg.env || "local";
    if (!isEnvName(env)) return c.json({ error: `${JSON.stringify(env)} isn't an env name`, code: "env" }, 400);
    const who = approverOf(c);
    const approver = who.ok
      ? { approver: who.approver.principal, approverIdentity: approverView(who.approver) }
      : { approver: null, approverRefusal: who.refusal };
    if (!ws) return c.json({ workspace: false, env, gates: [], ...approver });
    const read = await readWorkspaceGates(ws, env);
    if (!read.ok) return c.json({ workspace: true, env, gates: [], refusal: read.refusal, ...approver });
    // dir stays on the server: approving looks it up again.
    return c.json({ workspace: true, env, gates: read.gates.map(({ dir: _dir, ...g }) => g), ...approver });
  });

  // #680: the trunk lane. Per environment, in the promotion order chant
  // declares (chant#4030): the trunk's commits from `chant ci list`, the gates
  // waiting on one of them, and the release each environment runs, from
  // `workspace status` and `release list`. Everything is read through the read
  // contract on each request; behold keeps none of it. A chant below a floor
  // of these reads is refused here, before anything is spawned, and the rest of
  // behold works. The approver fields are the gate strip's (#690), so the
  // lane's approve button says who it records.
  app.get("/api/workspace/lane", async (c) => {
    const ws = servedWorkspace();
    const who = approverOf(c);
    const approver = who.ok
      ? { approver: who.approver.principal, approverIdentity: approverView(who.approver) }
      : { approver: null, approverRefusal: who.refusal };
    if (!ws) return c.json({ workspace: false, ...approver });
    const version = resolveChant(ws.root).version;
    const tooOld = laneFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, refusal: tooOld, ...approver });
    const env = cfg.env || "local";
    const read = await readTrunkLane(ws, { env, chant: version });
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, refusal: read.refusal, ...approver });
    return c.json({ workspace: true, chant: version ?? null, ...read.lane, ...approver });
  });

  // #1236: each pipeline stage's state, for the Stages tab. Per member with a
  // pipeline, from `chant workspace status <env> --json` (chant#5342): the
  // release each stage runs, its gate, its risk and why, its soak and the time
  // left, the canary soaks that hold it, a pause, a rollback request, and the
  // hold and queue joined on the stage name. Read on each request; behold keeps
  // none of it and runs none of the lines chant gives. A chant below the floor
  // is refused before anything is spawned.
  app.get("/api/workspace/stages", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false });
    const env = c.req.query("env") || cfg.env || "local";
    if (!isEnvName(env)) return c.json({ error: `${JSON.stringify(env)} isn't an env name`, code: "env" }, 400);
    const version = resolveChant(ws.root).version;
    const tooOld = stagesFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, refusal: tooOld });
    const read = await readStageState(ws, { env });
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, refusal: read.refusal });
    return c.json({ workspace: true, chant: version ?? null, ...read.state });
  });

  // behold#1247: where each member's state lives, per environment, for the State
  // tab. One `chant workspace state --json` read (chant#5456), with `--member`
  // and `--env` when asked: each member's substrate, backend, location, lock and
  // whether chant could reach it. behold probes no backend and writes nothing. A
  // chant below the floor is refused before anything is spawned.
  app.get("/api/workspace/state", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false });
    const env = c.req.query("env") || undefined;
    if (env !== undefined && !isEnvName(env)) return c.json({ error: `${JSON.stringify(env)} isn't an env name`, code: "env" }, 400);
    const member = c.req.query("member") || undefined;
    if (member !== undefined && !ws.members.some((m) => m.name === member)) {
      return c.json({ error: `${JSON.stringify(member)} isn't a member of this workspace`, code: "member", members: ws.members.map((m) => m.name), remedy: "Name one of the members listed." }, 400);
    }
    const version = resolveChant(ws.root).version;
    const tooOld = stateFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, refusal: tooOld });
    const read = await readStateLocations(ws, { ...(env ? { env } : {}), ...(member ? { member } : {}) });
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, refusal: read.refusal });
    return c.json({ workspace: true, ...read.state, chant: version ?? read.state.chant });
  });

  // #681: a waiting gate's change set, as a preview on the graph. The gate
  // (by key, in ?env=) and the digest it binds come from a fresh status read,
  // never from the page; the change set from `chant change-set show <digest>
  // --member <member> --json`. Both reads go through the read contract, and a
  // chant below either floor is refused before anything is spawned.
  app.get("/api/workspace/change-set", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false, refusal: { error: "behold isn't serving a declared chant workspace, so there is no gate to read a change set for.", code: "no-workspace", remedy: "Serve the directory that holds chant.workspace.json." } }, 404);
    const key = c.req.query("gate") || "";
    const env = c.req.query("env") || cfg.env || "local";
    if (!key || key.split("/").length !== 3) return c.json({ workspace: true, refusal: { error: "name the gate as ?gate=<member>/<op>/<gate>", code: "gate", remedy: "Open the change set from a gate card in the Trunk tab." } }, 400);
    if (!isEnvName(env)) return c.json({ workspace: true, refusal: { error: `${JSON.stringify(env)} isn't an env name`, code: "env", remedy: "Pass the environment the gate waits in as ?env=." } }, 400);
    const version = resolveChant(ws.root).version;
    const tooOld = overlayFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, refusal: tooOld });
    const read = await readChangeSetOverlay(ws, { key, env });
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, refusal: read.refusal }, (read.status ?? 200) as 200);
    return c.json({ workspace: true, chant: version ?? null, ...read.overlay });
  });

  // #683: the workspace's feature flags, per environment, for the Flags tab and
  // the flag marks on the graph. The flags come from `chant workspace status
  // <env> --json` (featureFlags, chant#4024), the waiting gates from status in
  // each environment of the promotion order, and a flip waiting at a gate from
  // that gate's stored change set. behold writes no flag record: turning one on
  // is a change set to open, or the lines a person runs. Below the floor the
  // tab shows the refusal and the rest of behold works.
  app.get("/api/workspace/flags", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false, refusal: { error: "behold isn't serving a declared chant workspace, so there are no flag records to read.", code: "no-workspace", remedy: "Serve the directory that holds chant.workspace.json." } });
    const version = resolveChant(ws.root).version;
    const tooOld = flagsFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, refusal: tooOld, degraded: floorFor("feature flags").degraded ?? null });
    const read = await readFeatureFlags(ws, { env: cfg.env || "local" });
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, refusal: read.refusal });
    return c.json({ workspace: true, chant: version ?? null, ...read.flags });
  });

  // #684: the graph nodes two or more in-flight work items touch, for the
  // Collisions tab and the collision marks. One `chant workspace status <env>
  // --json` read, its `overlap` (chant#4025). behold records, locks and
  // refuses nothing. Below the floor the tab shows the refusal and the rest of
  // behold works.
  app.get("/api/workspace/collisions", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false, refusal: { error: "behold isn't serving a declared chant workspace, so there are no work items to compare.", code: "no-workspace", remedy: "Serve the directory that holds chant.workspace.json." } });
    const version = resolveChant(ws.root).version;
    const tooOld = collisionsFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, refusal: tooOld, degraded: floorFor(COLLISION_READ).degraded ?? null });
    const read = await readCollisions(ws, { env: cfg.env || "local" });
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, refusal: read.refusal });
    return c.json({ workspace: true, chant: version ?? null, ...read.collisions });
  });

  // #472: the workspace's open decision points, from `chant workspace points
  // --open --json`, for the gate strip to draw beside the gates that wait on
  // them. behold answers none: the host's rail does, or a person at a shell
  // with the line each point carries. No write route exists. Below the floor
  // the strip says which chant adds them and the rest of behold works.
  app.get("/api/workspace/points", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false, points: [] });
    const version = resolveChant(ws.root).version;
    const tooOld = pointsFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, points: [], refusal: tooOld, degraded: floorFor("decision points").degraded ?? null });
    const read = await readOpenPoints(ws);
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, points: [], refusal: read.refusal });
    return c.json({ workspace: true, chant: version ?? null, ...read.points });
  });

  // behold#931: an org-level workspace's repo members (chant#3168): each one's
  // URL and pinned revision, the members of that repository's workspace with
  // their status and reason, and the identity chant read it as. One `chant
  // workspace graph` at the root; chant fetches the revisions into its own
  // cache and composes them, behold fetches and joins nothing, and writes
  // nothing in the served project. A failed fetch carries chant's reason.
  app.get("/api/workspace/repos", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false, refusal: { error: "behold isn't serving a declared chant workspace, so there are no repo members to read.", code: "no-workspace", remedy: "Serve the directory that holds chant.workspace.json." } });
    const version = resolveChant(ws.root).version;
    const tooOld = orgFloorRefusal(version);
    if (tooOld) return c.json({ workspace: true, chant: version ?? null, repos: [], refusal: tooOld, degraded: floorFor("org workspace").degraded ?? null });
    const read = await readOrgRepos(ws);
    if (!read.ok) return c.json({ workspace: true, chant: version ?? null, repos: [], refusal: read.refusal });
    return c.json({ workspace: true, chant: version ?? null, ...read.org });
  });

  // #471: why a member or a node is the way it is, from `chant workspace graph
  // --intent <region> --json`. Read when the page asks (a click on "why"),
  // never at boot: on a large repository it takes tens of seconds. It is a
  // scheduled read, so it waits for a slot in the read budget, has the read
  // deadline, and stops when the page aborts the request (a new pick, or the
  // tab closing). The region is the member's declared directory or the node's
  // id, checked against the served workspace; the page never sends a path.
  app.get("/api/workspace/why", async (c) => {
    const ws = servedWorkspace();
    if (!ws) return c.json({ workspace: false, error: "behold isn't serving a declared chant workspace, so there is no why to read.", code: "no-workspace" });
    const ask = whyRegion(ws, { member: c.req.query("member") || null, node: c.req.query("node") || null });
    if (!ask.ok) return c.json({ workspace: true, ...ask.refusal }, 400);
    // #691: a chant below the why floor is refused here, before the slow read
    // is spawned; the pane says what is missing and the rest of behold works.
    const whyFloor = floorFor("why");
    const whyChant = resolveChant(ws.root).version;
    if (!floorMet(whyFloor, whyChant)) {
      return c.json({ workspace: true, member: ask.member, region: ask.region, ms: 0, refusal: floorRefusal(whyFloor, whyChant) });
    }
    const started = Date.now();
    let read: Awaited<ReturnType<typeof readWhy>>;
    try {
      read = await readWhy(ws, ask.region, cfg.hud ?? null);
    } catch (e) {
      // The read deadline, a full queue, or the page leaving: chant's answer
      // never came, which the page says in words rather than as a 500.
      if (c.req.raw.signal.aborted) return c.body(null, 499 as never);
      read = { ok: false, refusal: { error: `The why read for ${ask.region} stopped: ${(e as Error).message}.`, code: "why-read", remedy: "BEHOLD_READ_TIMEOUT_MS raises the read deadline; /api/doctor shows what else is reading." } };
    }
    const ms = Date.now() - started;
    if (!read.ok) return c.json({ workspace: true, member: ask.member, region: ask.region, ms, refusal: read.refusal });
    // #682: the chain from work item to release rides on the same read, from
    // chant 0.124.29; below that the answer keeps today's view and says so.
    return c.json({ workspace: true, member: ask.member, ms, hud: !!cfg.hud, ...withChain(read.why, whyChant) });
  });

  // behold#998: streamed drift. Starts one run of `chant workspace drift
  // --member <name> --stream` (per resource on a choudoufu member) and narrates
  // it as `drift` frames on /api/events (src/drift-stream.ts). It reads and
  // writes nothing, but it reaches the account, so it is a POST with a JSON
  // body like every other started command, refused under --public by the
  // request guard. The page sends its member's card addresses; the server
  // keeps only resource addresses from them, and they go to chant after
  // `--resource`, never as an operand.
  // behold#1005: below DRIFT_STREAM_CHANT_FLOOR the start is refused and nothing is spawned.
  driftStreamRoutes(app, {
    workspace: servedWorkspace,
    transport: (root) => rootStreamTransport(root, process.env.BEHOLD_DRIFT_CHANT || undefined),
    ...(process.env.BEHOLD_DRIFT_CHANT ? { chantBin: process.env.BEHOLD_DRIFT_CHANT } : {}),
    emit: (frame) => broadcaster.emit("drift", JSON.stringify(frame)),
  });

  // #477: approve one workspace gate, by key. The member's directory, env and
  // plan digest come from a fresh status read, never from the page. A framed
  // behold draws no button and leaves this to its host (#476).
  // #690: recorded as the request's approver (`--actor`, src/approver.ts) with
  // `--note "approved in behold"`, which the card says before the click. A
  // gate that needs a signed approval is signed with the person's key when
  // behold holds one (`--sign <key>`), and refused with the line to run
  // otherwise.
  app.post("/api/workspace/gates/approve", async (c) => {
    if (cfg.previewMode) return c.json({ error: "approving is disabled in preview mode", code: "preview" }, 403);
    // JSON only, as /api/layout: a cross-origin page can't send this content
    // type without a preflight, which behold never answers.
    if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) {
      return c.json({ error: "send the body as application/json", code: "content-type" }, 415);
    }
    const ws = servedWorkspace();
    if (!ws) return c.json({ error: "behold isn't serving a declared workspace", code: "no-workspace" }, 404);
    const body = await c.req.json().catch(() => ({}));
    const key = typeof body?.key === "string" ? body.key : "";
    const env = typeof body?.env === "string" && body.env ? body.env : cfg.env || "local";
    if (!isEnvName(env)) return c.json({ error: `${JSON.stringify(env)} isn't an env name`, code: "env" }, 400);
    const read = await readWorkspaceGates(ws, env);
    if (!read.ok) return c.json({ error: read.refusal.error, code: read.refusal.code }, 422);
    const g = read.gates.find((x) => x.key === key);
    if (!g) return c.json({ error: `no gate ${key} is waiting in ${env}`, code: "no-gate" }, 404);
    // #519: a person overrides a policy denial with its rules and a reason; behold never approves one.
    if (isOverrideGate(g)) return c.json({ error: `${key} is a policy denial, which behold never overrides. Run, with your reason: ${g.approve}`, code: "override" }, 422);
    // #472: a gate that asks a decision point waits on its question, which a person answers elsewhere.
    if (isPointGate(g)) return c.json({ error: `${key} waits on decision point ${g.answer!.point}, which behold never answers. Answer it in the host's rail, or run: ${g.approve}`, code: "decision-point" }, 422);
    const who = approverOf(c);
    if (!who.ok) return c.json({ error: who.refusal.error, code: who.refusal.code, remedy: who.refusal.remedy }, 403);
    const approver = who.approver.principal;
    if (g.signed && !who.approver.key) {
      return c.json({ error: `${key} needs a signed approval, and behold holds no key for ${approver}. Run: ${g.approve}`, code: "signed" }, 422);
    }
    const signed = g.signed && !!who.approver.key;
    broadcaster.emit("op", `✎ approve ${g.key} as ${approver}${signed ? ", signed" : ""}`);
    const { code, stderr, stdout } = await runChantRaw([...approveArgs(g), ...approverFlags(who.approver, { sign: g.signed })], g.dir);
    if (code !== 0) return c.json({ error: stripAnsi(stderr).trim() || stripAnsi(stdout).trim() || `approve exited ${code}`, code: "approve" }, 500);
    broadcaster.emit("changed", "");
    return c.json({ recorded: true, key: g.key, approver, signed });
  });

  // Live updates (#3): SSE stream the SPA subscribes to. On a "changed" event
  // (a source edit — see startServer's watcher) the SPA re-pulls the current view.
  // Keep-alive pings hold the connection open; the browser's EventSource reconnects.
  // #914: the open streams are the tabs POST /api/view reaches.
  let openTabs = 0;
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      openTabs++;
      let open = true;
      const unsubscribe = broadcaster.subscribe((type, data) => {
        void stream.writeSSE({ event: type, data: data || String(Date.now()) });
      });
      const close = () => {
        if (open) openTabs--;
        open = false;
        unsubscribe();
      };
      stream.onAbort(close);
      try {
        while (!stream.aborted) {
          await stream.writeSSE({ event: "ping", data: "" });
          await stream.sleep(30_000);
        }
      } finally {
        close();
      }
    }),
  );

  // #914: an agent moves every open tab's view. Writes nothing; refused under
  // --public and any `behold preview` (src/view-move.ts).
  viewMoveRoute(app, {
    emit: (e) => broadcaster.emit("view", JSON.stringify(e)),
    tabs: () => openTabs,
    public: () => !!cfg.public,
    preview: () => !!(cfg.preview || cfg.previewMode),
    offer: async () => {
      const { environments, tiers } = await detectProject(cfg.projectDir).catch((): { environments: string[]; tiers?: TierConfig } => ({ environments: [] }));
      const envs = environments.length === 0 && (cfg.projectDirs ?? [cfg.projectDir]).some((d) => memberKindOf(d) === "choudoufu") ? ["live"] : environments;
      return { envs, ...(tiers ? { tiers: tiers.values } : {}) };
    },
    defaultEnv: () => cfg.env ?? null,
  });

  // What behold is and what its reads cost (#421, M2 of #419). `diagnose()` has
  // produced this report since #193 and only the CLI has ever asked for it, so
  // an operator watching a two-minute read had nowhere to look. The read ledger
  // (#420) and the member IR cache counters ride along: the diagnosis says
  // whether the estate CAN be read, and these say what reading it costs.
  //
  // Preview mode keeps the diagnosis and loses `recent`. Those samples are keyed
  // by member directory, and the demo has spent effort elsewhere on not
  // publishing the shape of the operator's tmpdir (`shortenIn`, carve state);
  // the totals answer "is this slow" without naming anyone's filesystem.
  app.get("/api/doctor", async (c) => {
    // #421 splits this route in two on purpose, because the issue splits the
    // AUDIENCE in two: "The full report is for a person diagnosing; the panel
    // line is for a person waiting, and they want different things."
    //
    // They also cost different things. `diagnose()` fans out to `docker info`,
    // `docker ps`, `gh`, `helm` and `k3d` through src/substrates.ts's `probe`,
    // which has no timeout and no kill — a `DOCKER_HOST` pointing at a dead
    // socket blocks until the daemon answers or the process ends. The SPA asks
    // after EVERY load settles, so it must never be what pays for that. It
    // sends `?reads=1` and gets the ledger alone: counters, a bounded sample
    // map and two integers off the scheduler, no subprocess anywhere.
    const readsOnly = new URL(c.req.url).searchParams.get("reads") === "1";
    const { recent, ...totals } = readStats();
    // A choudoufu member spawns its own binary (src/choudoufu-member.ts's spawn
    // helper) and never passes ReadScheduler, so the ledger cannot see it. A
    // terraform member does pass it — its `via.read` shells `chant graph`
    // through src/chant.ts (src/terraform-member.ts:548). Counting the members
    // the ledger is blind to is what stops "slowest member" being a claim about
    // members it never measured: on a chant+choudoufu estate the slowest card
    // may well be the one missing from `recent`.
    const unmeasured = (cfg.projectDirs ?? [cfg.projectDir]).filter((d) => memberKindOf(d) === "choudoufu").length;
    const reads = {
      ...totals,
      inFlight: readsInFlight(),
      unmeasured,
      ...(cfg.previewMode ? {} : {
        recent: recent.map(({ dir, ...rest }) => ({ dir: relative(cfg.projectDir, dir) || ".", ...rest })),
      }),
    };
    const cache = memberIrCacheStats();
    if (readsOnly) return c.json({ reads, cache });
    return c.json({ ...await diagnose(cfg.projectDir), reads, cache });
  });

  // The mixed-substrate source graph — works today (cross-lexicon AttrRefs are
  // direct edges). This is behold's read-only core: the whole estate in one graph.
  // chant provides the IR; pinhole's painter lays it out and renders the SVG. The
  // IR rides along so the SPA can inspect a node (by data-node-id) against its attrs.
  // Autodetect what the project offers, so the SPA can populate pickers (env,
  // detail) instead of the env being a launch-only flag. `currentEnv` is the
  // launch `--env`, the picker's initial selection.
  app.get("/api/project", async (c) => {
    const { environments: declaredEnvs, lexicons, stacks, k8sProfiles, tiers } = await detectProject(cfg.projectDir);
    const executors = cfg.public ? {} : await executorsOf(cfg.projectDir);
    // #370: a choudoufu member declares no environments — it has one account,
    // reached by the ambient credentials — and the overlay needs a name to be
    // asked for. An estate whose chant members declare none but which holds a
    // choudoufu member offers `live`, so the picker has something to pick;
    // an estate with chant environments keeps them and a choudoufu member
    // ignores the name.
    // #569: a public view offers no environment: every live read is refused.
    const environments = cfg.public
      ? []
      : declaredEnvs.length === 0 && (cfg.projectDirs ?? [cfg.projectDir]).some((d) => memberKindOf(d) === "choudoufu") ? ["live"] : declaredEnvs;
    // #106: the k8s half's apiserver is dynamic (Floci allocates a port per EKS
    // cluster), so it is resolved from the kubeconfig on each read rather than
    // assumed. Only for a project that declares the lexicon — an aws-only
    // project never touches a kubeconfig.
    const k8sTarget = lexicons.includes("k8s")
      ? resolveK8sTarget(k8sProfiles, cfg.env, await loadKubeconfig())
      : undefined;
    const axes = deployAxes(tiers, lexicons, k8sTarget);
    // Read at request time, like everything else here: a project built while
    // the tab is open grows the ops stop on the next /api/project, without a
    // restart.
    const emittedOps = discoverOpIrs(estateDirs()).length;
    // #230 M3 (item 4): a real project whose directory carries `*.carve.json`
    // manifests surfaces its carve state with none of the demo scaffolding —
    // no report, no stepper, no write actions, just what chant recorded. Read
    // at request time like `emittedOps` above, and gated on there being
    // manifests at all, so a project that was never carved grows no dead panel.
    //
    // Deliberately NOT joined onto the graph. The manifest keys on a TERRAFORM
    // address; these nodes key on chant entity names. Matching the two is the
    // dedupe question #230's tier grading called unsolved, and getting it wrong
    // means claiming two things are one resource. So this publishes what the
    // manifest actually says — which Terraform addresses graduated, and how far
    // the others got — beside the estate rather than painted onto it.
    const carveState = carveStatePayload(await carveStatesUnder(estateDirs()));
    // #371: the split plans the served choudoufu members carry (`split.json`,
    // or the workbench's `carve.json`, at a member's root), as paths the SPA
    // hands back to /api/choudoufu/split.
    const plans = discoverSplitPlans(
      (cfg.projectDirs ?? [cfg.projectDir]).filter((d) => memberKindOf(d) === "choudoufu"),
      cfg.projectDir,
    );
    // #393 item 1: what each served member IS, in composition order — the one
    // fact that decides where the SPA can honestly BOOT. `components` is a
    // chant projection of a chant project's own component DAG (`chant graph
    // --components`); a member that is not a chant project has no components to
    // project, so the boot zoom lands on an apology ("the components lens
    // doesn't apply to a composed estate yet") for every choudoufu and
    // Terraform estate. #182's fallback only fires on a zero-node answer, i.e.
    // after the round-trip. The SPA reads this and boots on `resources`
    // instead; an explicit later pick of components still gets the honest note.
    // An unclaimed directory reads `chant`, exactly as `estateMembers` resolves
    // it — chant is the reader for a directory no kind claims.
    const memberKinds = [...new Set(estateMembers(estateDirs()).map((m) => m.kind))];
    // #393 item 2: whether `runtime` is a zoom this estate can answer. The
    // tier below the declaration boundary is the owned children a substrate
    // maintains: chant stamps `runtimeOwner` on exactly those (src/overlay.ts),
    // a Kubernetes object's owner-referenced children and an ECS service's
    // tasks. Azure, GCP, Terraform and choudoufu report none, so the stop was
    // offered on every choudoufu estate and always answered "nothing below the
    // declaration boundary". Read off the DECLARED lexicons of every
    // member, not off a live read: a stop must exist or not before anyone picks
    // it. Chant members only — a non-chant kind declares no lexicons at all.
    const memberLexicons = await Promise.all(
      estateDirs().map((d) => (memberKindOf(d) === "chant" ? detectProject(d).then((p) => p.lexicons).catch(() => []) : Promise.resolve([] as string[]))),
    );
    // A lexicon with a floor in RUNTIME_LEXICON_FLOORS counts only when the member's chant meets it; otherwise the first such
    // refusal is published as `runtimeRefusal`, so the reason the stop is missing is on the record.
    let runtimeRefusal: ReturnType<typeof floorRefusal> | undefined;
    const runtimeCapable = estateDirs().some((dir, i) =>
      (memberLexicons[i] ?? []).some((l) => {
        if (!RUNTIME_LEXICONS.has(l)) return false;
        const floor = RUNTIME_LEXICON_FLOORS[l];
        if (!floor) return true;
        const version = resolveChant(dir).version;
        if (floorMet(floor, version)) return true;
        runtimeRefusal ??= floorRefusal(floor, version);
        return false;
      }),
    );
    return c.json({
      projectDir: cfg.projectDir,
      // behold#571: with --repos, the checkout this request reads and the ones it may ask for.
      ...viewRepoFacts(cfg.viewRepos, cfg.projectDir),
      ...(carveState.manifests ? { carve: { state: carveState } } : {}),
      ...(plans.length ? { choudoufu: { plans } } : {}),
      // #195: the full estate composition (multi-project serves) and the
      // switcher's recents, so the SPA's project section can show what's
      // loaded and offer where to go. Recents exclude nothing here — the SPA
      // filters out the currently-loaded dir itself.
      ...(cfg.projectDirs && cfg.projectDirs.length > 1 ? { projectDirs: cfg.projectDirs } : {}),
      recents: listRecents().map((r) => r.dir),
      environments,
      // #191: the cluster each k8s env is bound to (`k8s.profiles.<env>.
      // context`) — the SPA's env picker shows it (`home → home-cloud`) so a
      // wrong-cluster pick is visible BEFORE the read, not after (the failure
      // chant#1100 exists to prevent, and the one behind #192's red herring).
      ...(k8sProfiles
        ? { k8sContexts: Object.fromEntries(Object.entries(k8sProfiles).flatMap(([e, p]) => (p.context ? [[e, p.context]] : []))) }
        : {}),
      lexicons,
      currentEnv: cfg.env ?? null,
      // v0.1.0 preview: the SPA hides git/PR ops + arbitrary-project affordances.
      ...(cfg.previewMode ? { previewMode: true } : {}),
      // #569: a public view; the SPA hides every control that writes.
      ...(cfg.public ? { publicMode: true } : {}),
      // #489: a terragucci repo is applied by its pipeline; the SPA offers no
      // write at all, and the write routes refuse with the same words.
      ...(tgConfig() ? { terragucci: { config: tgConfig()!, ...terragucciRefusal(tgConfig()!, "deploying from behold") } } : {}),
      // behold#1035: terragucci.yml sets templates, so the page draws the Templates tab (never in a public view).
      ...(!cfg.public && templatesRepo(cfg.projectDirs ?? [cfg.projectDir])?.templates ? { terragucciTemplates: true } : {}),
      // behold#1037: ruling E, so an action button says why it starts nothing on an engine with no action invocation.
      ...(() => {
        const t = !cfg.public ? templatesRepo(cfg.projectDirs ?? [cfg.projectDir]) : undefined;
        const why = t?.templates ? actionEngineRefusal(t) : undefined;
        return why ? { terragucciActionRefusal: why } : {};
      })(),
      // #571: the repo declares its roots as components, so the page opens on
      // the components zoom (web/app.js `bootZoom`).
      ...(servedTerragucciComponents() ? { terragucciComponents: true } : {}),
      // A terragucci repo whose roots run on choudoufu: the kiosk's frame asks for its waves in a row (`waves=row`).
      ...(servedTerragucciComponents() && servedChoudoufu(cfg.projectDirs ?? [cfg.projectDir]) ? { terragucciChoudoufu: true } : {}),
      // behold#571: the declared roots and the wave jobs that apply them, so
      // the kiosk gives each root its colour and ties a job row to its roots.
      ...((): { terragucciRoots?: { roots: string[]; waves: { job: string; wave: number; roots: string[] }[]; tools?: string[]; rootTools?: Record<string, string[]>; forge?: string } } => {
        const decl = servedTerragucciComponents();
        if (!decl) return {};
        const waves = decl.pipeline.jobs.filter((j) => typeof j.wave === "number").map((j) => ({ job: j.name, wave: j.wave as number, roots: [...j.applies] }));
        // behold#571: the tools the jobs run, for a job row whose log names no image (web/tool-mark.js).
        const tools = repoTools(cfg.projectDir, tgConfig());
        // And what each root carries inside it (a SQL Yodeler project), for the job that applies it.
        const rootTools = declaredRootTools(cfg.projectDir, decl.roots);
        // behold#741: the forge the pipeline runs on, for a chapter-carrying scenario's title line.
        const forge = pipelineForge(decl, cfg.projectDir, tgConfig())?.forge ?? decl.pipeline.forge;
        return { terragucciRoots: { roots: Object.keys(decl.roots).sort(), waves, ...(tools.length ? { tools } : {}), ...(Object.keys(rootTools).length ? { rootTools } : {}), ...(forge ? { forge } : {}) } };
      })(),
      // #517: a SQL Yodeler repo is migrated by its pipeline; same contract.
      ...((): { sqlYodeler?: { config: string; error: string; code: string; remedy: string } } => {
        const r = guardedRepo();
        return r?.product === "sql-yodeler" ? { sqlYodeler: { config: r.config, ...productRefusal(r, "applying from behold") } } : {};
      })(),
      // #490: the page asks /api/terragucci for the marks when this is set.
      // behold#749: the pinned project is the command line checkout's only.
      ...(cfg.terragucci ? { terragucciReports: { source: cfg.terragucci.source, ...(cfg.terragucci.project && !(cfg.viewRepos && readsOtherRepo(cfg.viewRepos)) ? { project: cfg.terragucci.project } : {}) } } : {}),
      // #526: the page asks /api/yodel-report for the marks when this is set.
      ...(cfg.yodelReport ? { yodelReport: { source: cfg.yodelReport } } : {}),
      // #509: a control repo (`projects:`, no roots): the page asks /api/terragucci/estate.
      ...((): { terragucciControl?: { config: string; projects: string[] } } => {
        const control = cfg.terragucci ? controlRepoInfo(cfg.projectDirs ?? [cfg.projectDir]) : undefined;
        return control ? { terragucciControl: control } : {};
      })(),
      // #525: a SQL Yodeler checkout; the page asks /api/lifecycle/releases.
      ...(hasReleaseLedgerHint(cfg.projectDir) ? { releaseLedger: true } : {}),
      // #477: who `chant approve` records when behold runs it. The approve
      // buttons say it before the click. #690: this request's approver; null
      // when behold can't tell who is asking.
      ...((): { approver: string | null } => {
        const who = approverOf(c);
        return { approver: who.ok ? who.approver.principal : null };
      })(),
      // #471: the declared workspace's members, so the inspect pane offers a
      // member's or a card's "why" only where chant can answer it.
      ...(servedWorkspace()
        ? { workspace: { name: servedWorkspace()!.name, members: servedWorkspace()!.members.map((m) => ({ name: m.name, dir: m.dir, kind: m.kind, ...(m.repo ? { repo: m.repo } : {}) })), ...(servedWorkspace()!.repo !== undefined ? { repo: servedWorkspace()!.repo } : {}), org: isOrgWorkspace(servedWorkspace()!), hud: !!cfg.hud } }
        : {}),
      // The tier picker's options (M2 #54, sourced #470): gated on the served
      // project's `chant.config.ts` declaring a `buildParams` entry with a
      // string `enum` — NOT on whether its env mapping happens to be set in
      // behold's own launch env (that's `axes.tier`, the *current* value,
      // below). None → no `tiers` field → the SPA's picker doesn't render and
      // the graph loads with no tier selected (web/app.js `initPickers`).
      ...(tiers ? { tiers: tiers.values } : {}),
      // The executor contract (#165): per designated env, whether Deploy can
      // dispatch right now and, if not, why — so the SPA disables the gesture
      // with the reason rather than offering a control that 4xxs.
      ...(Object.keys(executors).length
        ? { executor: Object.fromEntries(Object.entries(executors).map(([env, d]) => [env, executorStatus(env, d)])) }
        : {}),
      // The stack picker's options (#76, follow-up to #71): gated exactly like
      // `tiers` above — only present when `chant.config.ts` declares `stacks[]`
      // at all, so a single-stack/sourceDir-only/legacy project's SPA renders no
      // picker (web/app.js `initPickers` mirrors the `info.tiers` gate). Just
      // the names — `graphPath` (chant.ts) resolves a picked name to its `src`
      // server-side; the SPA never needs the path.
      ...(stacks?.length ? { stacks: stacks.map((s) => s.name) } : {}),
      // The ops lens stop (#284), gated exactly like `tiers`/`stacks` above:
      // present only when the estate has actually emitted Ops, so a project on
      // a chant < 0.50, or one that has never been built, grows no dead zoom
      // stop and no dead ⌘K entry. The count, not a bare flag — the SPA shows
      // it, and "ops: 0" is not a thing this can ever say.
      ...(emittedOps ? { ops: emittedOps } : {}),
      // #426: whether the apply-order stop is worth offering. The honest gate
      // is "more than one stack", and a stack is a lexicon partition — but
      // deriving that exactly costs the read itself, and this route spawns no
      // chant at all today. `lexicons` from the project's own config is the
      // cheap proxy behold already has in hand: it can over-offer (chant's
      // partition drops LexiconOutput, secrets, plan scenarios and Op
      // entities, so an IR lexicon may carry no stack node) and the lens says
      // so when it does, which is the failure worth having. An estate is
      // excluded outright — the route refuses `stacks=1` there.
      ...(!cfg.projectDirs && memberLexicons.flat().length > 1 ? { stacksCapable: true } : {}),
      // #393: what the served members are, and whether `runtime` applies to any
      // of them. Both gated exactly like `ops` above — a flag that is only ever
      // true is a flag the SPA can read as "absent means no".
      memberKinds,
      ...(runtimeCapable ? { runtimeCapable: true } : runtimeRefusal ? { runtimeRefusal } : {}),
      // #897: whether any member declares a component, so an estate without one opens elsewhere and offers no components zoom.
      ...((cfg.projectDirs?.length ?? 0) > 1 ? { componentsDeclared: estateDirs().some((d) => declaresComponents(d)) } : {}),
      // #569: a public view offers no target: `?target=` is refused there.
      targets: cfg.public ? [] : deployTargets(lexicons, k8sTarget),
      // Where the k8s binding came from, so the SPA never implies behold chose
      // it (#106). Absent for a project with no k8s lexicon or no resolvable
      // context.
      ...(k8sTarget ? { k8sBinding: { context: k8sTarget.label, endpoint: k8sTarget.endpoint, source: k8sTarget.source } } : {}),
      ...axes,
    });
  });

  // #195: switch the served project in place. Everything per-project the
  // routes read lives on `cfg` (read at request time), the runner (retarget),
  // or the two `let`s above — the long-lived machinery (source watcher, drift
  // poll, baseline frame) re-aims through cfg.onProjectSwitch, which
  // startServer installs. The SPA reloads itself after a switch, so every
  // client-side cache starts clean. Locked in preview mode — the demo's
  // "no arbitrary-project switching" contract. The JSON body (not a query
  // param) is deliberate: cross-origin JSON POSTs preflight, so a hostile
  // page can't blind-fire a switch at localhost.
  app.post("/api/project/open", async (c) => {
    if (cfg.previewMode) return c.json({ error: "switching projects is locked in preview mode" }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { dir?: string };
    const dir = typeof body.dir === "string" && body.dir.trim() ? resolve(body.dir.trim()) : "";
    if (!dir || !existsSync(dir)) return c.json({ error: `no such directory: ${dir || "(no dir given)"}` }, 400);
    if (!existsSync(join(dir, "chant.config.ts"))) {
      return c.json({ error: `${dir} doesn't look like a chant project — no chant.config.ts` }, 400);
    }
    switchServedProject([dir]);
    return c.json({ ok: true, projectDir: dir });
  });

  /** Re-point everything per-project at `dirs` (primary first). Everything the
   * routes read lives on `cfg` (read at request time), the runner, or the two
   * `let`s above; the long-lived machinery re-aims through onProjectSwitch. The
   * project being left stays reachable through recents. Shared by
   * /api/project/open and the demo catalog's loader (#268) — one switch, so a
   * demo lands in exactly the state a hand-typed path would. */
  const switchServedProject = (given: string[], env?: string, spawnEnv?: Record<string, string>, workspace?: Workspace): void => {
    // behold#1272: a repository served whole reads each estate root as a choudoufu member of its own.
    const dirs = workspace ? given : expandEstateRoots(given);
    addRecent(workspace?.root ?? cfg.projectDir);
    cfg.projectDir = dirs[0];
    // A switch lands on a loose project or estate, or (behold#1019) on the
    // declared workspace a demo names with serve.workspace, read the way
    // `behold serve <root>` reads it: `dirs` are then its drawn members.
    cfg.workspace = workspace;
    setServedWorkspace(workspace);
    // behold#999: recorded adoption reports belong to the demo they came with.
    cfg.adoptRecorded = undefined;
    // #389: one directory composes too when chant cannot read it — see servesAsEstate.
    cfg.projectDirs = workspace || servesAsEstate(dirs) || discoverAppliesToList(dirs) ? dirs : undefined;
    // #372: a demo's scratch emulator reaches its choudoufu spawns through
    // this seam; a switch to anything else drops it, so no later project
    // inherits an endpoint meant for a demo.
    setChoudoufuSpawnEnv(spawnEnv);
    // The new project's envs differ — the SPA re-seeds from /api/project. A
    // demo names its own serve env, which becomes the initial selection.
    cfg.env = env;
    beholdConfig = loadBeholdConfig(dirs[0]);
    resetExecutorCache();
    userSettings = readUserSettings(dirs[0]);
    runner.retarget(dirs[0]);
    for (const d of dirs) addRecent(d);
    cfg.onProjectSwitch?.(dirs[0]);
    broadcaster.emit("changed");
  };

  // #195: pop the OS file manager at a project's directory — the "where IS
  // this?" affordance beside the project name. Allowlisted to the served
  // estate + validated recents; never an arbitrary path from the browser.
  app.post("/api/project/reveal", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { dir?: string };
    const dir = typeof body.dir === "string" && body.dir.trim() ? resolve(body.dir.trim()) : cfg.projectDir;
    const known = new Set([cfg.projectDir, ...(cfg.projectDirs ?? []), ...listRecents().map((r) => r.dir)]);
    if (!known.has(dir)) return c.json({ error: "not a served or recent project directory" }, 400);
    const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
    try {
      await execFileP(opener, [dir]);
      return c.json({ ok: true });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // --- The demo catalog in the switcher (#268) -----------------------------
  // `behold demo --list` was terminal-only: a demo appeared in the panel only
  // after someone had served it from a shell. These two routes put the same
  // bundled catalog (demos.json, #209) one click from any served project.
  //
  // The boundary is the whole design: POST takes a catalog NAME, matched
  // exactly against the entries this install ships, and the directory it loads
  // into comes from `demoTargetDir` — no path from the browser reaches the
  // filesystem, so the route cannot be aimed at anything outside the catalog.
  // Everything after that is the CLI's own code path (demos.ts `loadDemo`) and
  // the existing in-place switch, which is what makes this the same class of
  // local, reversible action as /api/project/open rather than a new power.

  /** One catalog entry as the panel sees it: what it is, whether it can run
   * here, and whether starting it reaches the network. */
  const demoRow = (e: DemoEntry): Record<string, unknown> => {
    const missing = missingRequirements(e);
    const target = demoTargetDir(e);
    return {
      name: e.name,
      description: e.description,
      requires: e.requires,
      source: e.source,
      // #388: which catalog listed it — `demos` ships in the package,
      // `workbench` is this checkout's own `workbench.json`. The panel groups
      // on it, the same two blocks `behold demo --list` prints.
      catalog: e.catalog ?? "demos",
      // #268's consent half: a git entry is cloned from a public repo, so the
      // button says so (and names the repo) BEFORE anything is fetched.
      fetches: fetchesFromNetwork(e),
      ...(e.repo ? { repo: e.repo } : {}),
      target,
      loaded: existsSync(target),
      satisfiable: missing.length === 0,
      // #254: the carve walkthrough runs fine here — it just isn't a project
      // to switch INTO. Carve mode claims `/api/graph` and `/api/project` at
      // app creation (see carveRoutes), so a running server cannot become one;
      // the row stays in the catalog, disabled, saying what to run instead.
      ...(e.serve.carve || e.serve.terralith ? { switchable: false } : {}),
      ...(missing.length
        ? { reason: `needs ${missing.join(", ")} on PATH` }
        : e.serve.carve
          ? { reason: `serves a carve report, not a project — run \`behold demo ${e.name}\`` }
          : e.serve.terralith
            ? { reason: `a walkthrough page of its own — run \`behold demo ${e.name}\`` }
            : {}),
    };
  };

  app.get("/api/demos", (c) =>
    c.json({
      demos: loadDemoRegistry(pkgRoot).map(demoRow),
      ...(cfg.previewMode ? { locked: "loading a demo is locked in preview mode" } : {}),
    }),
  );

  /** behold#1019: the declared workspace at a demo copy's root, for the
   * switch. A declaration with no members serves as the composed dirs, the
   * way serveTarget in cli.ts reads one; a refusal is carried, never thrown. */
  const demoWorkspace = async (root: string): Promise<{ ok: true; workspace: Workspace } | { ok: false; error: string } | undefined> => {
    const read = await readWorkspace(root).catch((e: unknown) => ({ ok: false as const, refusal: { error: e instanceof Error ? e.message : String(e), code: "read-failed", remedy: "" } }));
    if (!read.ok) {
      process.stderr.write(`behold demo switch: ${read.refusal.error} Serving the composed view instead.\n`);
      return { ok: false, error: read.refusal.error };
    }
    if (!read.workspace.members.length) return undefined;
    process.stdout.write(`  serving chant workspace ${read.workspace.name} (${read.workspace.file})\n`);
    return { ok: true, workspace: read.workspace };
  };

  // One demo load at a time — `npm install` + a `setup` that stands a k3d
  // cluster up are minutes long, and two of them racing into the same target
  // directory is not a state worth having.
  let loadingDemo: string | null = null;

  app.post("/api/demos/open", async (c) => {
    if (cfg.previewMode) return c.json({ error: "loading a demo is locked in preview mode" }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { name?: string };
    const name = typeof body.name === "string" ? body.name.trim() : "";
    // NAME, never a path: an entry from this install's own catalog or nothing.
    const entry = loadDemoRegistry(pkgRoot).find((e) => e.name === name);
    if (!entry) {
      return c.json({ error: `no "${name || "(no name given)"}" in this install's demo catalog` }, 400);
    }
    const missing = missingRequirements(entry);
    if (missing.length) return c.json({ error: `${entry.name} needs ${missing.join(", ")} on PATH` }, 400);
    // Refused BEFORE the copy + install, not after: a carve demo would load
    // fine and then have nowhere to go, since this server was built without
    // carve mode's routes. Say so in the tenth of a second it takes to know.
    if (entry.serve.carve) {
      return c.json(
        {
          error: `${entry.name} serves a carve report, not a chant project — a running server can't switch into carve mode.`,
          remedy: `Run \`behold demo ${entry.name}\` in a terminal.`,
        },
        400,
      );
    }
    if (entry.serve.terralith) {
      return c.json({ error: `${entry.name} is a walkthrough page of its own, served by its own behold.`, remedy: `Run \`behold demo ${entry.name}\` in a terminal.` }, 400);
    }
    if (loadingDemo) return c.json({ error: `${loadingDemo} is still loading` }, 409);
    loadingDemo = entry.name;
    try {
      const target = demoTargetDir(entry);
      const loaded = await loadDemo(entry, { pkgRoot, target, log: (line) => process.stdout.write(line + "\n") });
      if (!loaded.ok) return c.json({ error: loaded.error }, 500);
      // behold#1019: a serve.workspace demo lands on its declared workspace,
      // as `behold demo <name>` does (behold#1014), so the palette rows that
      // need one are there after the switch. A root chant can't read falls
      // back to the composed dirs and the response says why.
      const declared = loaded.workspaceRoot ? await demoWorkspace(loaded.workspaceRoot) : undefined;
      const workspace = declared?.ok ? declared.workspace : undefined;
      const dirs = workspace ? drawnMembers(workspace).map((m) => m.abs) : loaded.serveDirs;
      if (!dirs.length) return c.json({ error: `${entry.name} loaded to ${target} but its workspace draws no members` }, 500);
      // #368/#372: the primary has to be a member some kind claims — a chant
      // project, or (#369) a choudoufu estate — not a chant project only.
      if (!memberKindOf(dirs[0])) {
        return c.json({ error: `${entry.name} loaded to ${target} but ${dirs[0]} is neither a chant project nor a choudoufu estate` }, 500);
      }
      // The demo's own `--local` (#46): boot its emulators and redirect this
      // process at them, exactly as `behold demo <name>` does through
      // `serve --local` — otherwise the demo's Deploy would aim at a real
      // cloud instead of the emulator it was written for.
      if (entry.serve.local) {
        if (cfg.emulators?.length) await emulatorsDown(emulatorDirs(cfg.workspace?.root ?? cfg.projectDir, cfg.workspace));
        cfg.local = true;
        cfg.emulators = await bootLocalEmulators(workspace?.root ?? dirs[0], `behold demo ${entry.name} --local`, workspace);
      }
      switchServedProject(dirs, entry.serve.env, entry.serve.spawnEnv, workspace);
      return c.json({
        ok: true,
        demo: entry.name,
        projectDir: dirs[0],
        projectDirs: dirs,
        env: entry.serve.env ?? null,
        ...(loaded.workspaceRoot ? { workspace: workspace ? { name: workspace.name, root: workspace.root } : null } : {}),
        ...(declared && !declared.ok ? { workspaceRefusal: declared.error } : {}),
      });
    } finally {
      loadingDemo = null;
    }
  });

  // --- The hand layout (#228, #469) ----------------------------------------
  // #464: a declared workspace keeps its layout in the workspace root, the one
  // directory that is the whole estate; a loose estate keeps it in its first member.
  const layoutDir = (): string => cfg.workspace?.root ?? cfg.projectDir;
  // The layout is a per-user cache outside the project (#469): behold writes
  // nothing in a served project. src/layout.ts carries the full statement.
  //
  //   * ONE file per project, `<user cache>/behold/layouts/<sha256 of the
  //     project's realpath>.json`. No path, prefix or segment from the request
  //     reaches the filesystem: a lens key off the wire is slugged and used
  //     only as a JSON object key.
  //   * A pre-#469 `.behold/layout.json` in the project is read once, into the
  //     cache, and never written or removed.
  //   * Four ways to be told no, all polite: preview mode, an export capture,
  //     a cache directory that isn't writable, and the size caps.
  //
  // The client keeps its own localStorage tier and merges local OVER server
  // (web/layout-store.js `mergeLayouts`), so this is persistence and export,
  // never a remote authority over the browser you're looking at.
  const layoutWriteBlock = (): string | null => {
    if (cfg.previewMode) return "the hand layout is read-only in preview mode";
    if (cfg.public) return "a public view doesn't save a layout";
    // #252: carve mode's `projectDir` is wherever the report file happens to
    // sit (a Downloads folder, someone's Terraform repo). There is no project
    // there to keep a hand layout for.
    if (cfg.carveReport) return "a carve report isn't a project — there's nowhere to keep a hand layout";
    if (cfg.layoutWrites === false) return "a static export captures a snapshot — it doesn't save a layout";
    return layoutUnwritableReason(layoutDir());
  };

  app.get("/api/layout", (c) => {
    const block = layoutWriteBlock();
    const shared = { path: layoutPath(layoutDir()), writable: !block, ...(block ? { reason: block } : {}) };
    const raw = new URL(c.req.url).searchParams.get("lens");
    // No `?lens=` → the whole file, which is how you'd inspect or diff one.
    if (raw === null) return c.json({ ...shared, lenses: readLayoutFile(layoutDir()).lenses });
    const lens = normalizeLens(raw);
    if (!lens) return c.json({ error: `not a lens key: ${raw}`, code: "bad-layout" }, 400);
    return c.json({ ...shared, lens, deltas: readLens(layoutDir(), lens) });
  });

  app.post("/api/layout", async (c) => {
    const block = layoutWriteBlock();
    if (block) return c.json({ error: block, code: "read-only" }, 403);
    // A JSON body, not a form or a query param — cross-origin JSON POSTs
    // preflight, so a hostile page can't blind-fire a write at localhost. Same
    // reasoning as /api/project/open.
    if (!(c.req.header("content-type") ?? "").includes("application/json")) {
      return c.json({ error: "send application/json", code: "bad-layout" }, 415);
    }
    const declared = Number(c.req.header("content-length") ?? 0);
    if (declared > MAX_BODY_BYTES) return c.json({ error: `a layout body is capped at ${MAX_BODY_BYTES} bytes`, code: "too-large" }, 413);
    const text = await c.req.text().catch(() => "");
    if (text.length > MAX_BODY_BYTES) return c.json({ error: `a layout body is capped at ${MAX_BODY_BYTES} bytes`, code: "too-large" }, 413);
    let body: { lens?: unknown; deltas?: unknown };
    try {
      body = JSON.parse(text || "null") as { lens?: unknown; deltas?: unknown };
    } catch {
      return c.json({ error: "body must be JSON", code: "bad-layout" }, 400);
    }
    const lens = normalizeLens(body?.lens);
    if (!lens) return c.json({ error: "body needs a `lens` key (the zoom stop, plus +radial / +stack-<name>)", code: "bad-layout" }, 400);
    if (!body?.deltas || typeof body.deltas !== "object" || Array.isArray(body.deltas)) {
      return c.json({ error: "body needs `deltas`: {<node id>: {dx,dy,dw,dh}}", code: "bad-layout" }, 400);
    }
    try {
      // Echoes what was STORED, not what was sent: zeroes and junk are pruned
      // on the way in, and the client should see the truth on disk.
      const stored = writeLens(layoutDir(), lens, body.deltas);
      return c.json({ ok: true, lens: stored.lens, deltas: stored.deltas, count: Object.keys(stored.deltas).length, path: layoutPath(layoutDir()) });
    } catch (err) {
      if (err instanceof LayoutTooLarge) return c.json({ error: err.message, code: "too-large" }, 413);
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // `?layout=1` on a graph/overlay read bakes the hand layout's translate deltas
  // into the SVG before it goes out (src/layout.ts `applyLayoutToSvg`) — that
  // is what makes `behold export` and a static snapshot honour a hand layout.
  //
  // Opt-IN rather than always-on, which is the one design decision here worth
  // stating: the live SPA owns the interactive layer and needs dagre's own
  // coordinates as the base its drags are deltas FROM. Bake by default and the
  // client's own pass would land the same offset a second time. So the SPA
  // never asks, `runExport` always does, and a scripted `curl` decides.
  //
  // Registered as middleware ahead of both routes so the six render paths that
  // return an `svg` (source, components, logical, estate, overlay, runtime)
  // don't each grow a branch.
  const bakeHandLayout = async (c: Context, next: Next): Promise<void> => {
    await next();
    const url = new URL(c.req.url);
    if (url.searchParams.get("layout") !== "1") return;
    const res = c.res;
    if (!res || res.status !== 200 || !(res.headers.get("content-type") ?? "").includes("json")) return;
    const lens = lensFromQuery(url.searchParams);
    const deltas = readLens(layoutDir(), lens);
    if (!Object.keys(deltas).length) return;
    let body: { svg?: unknown; meta?: Record<string, unknown> };
    try {
      body = (await res.clone().json()) as { svg?: unknown; meta?: Record<string, unknown> };
    } catch {
      return; // not a body we understand — leave it exactly as the route wrote it
    }
    if (typeof body.svg !== "string") return;
    const { svg, applied } = applyLayoutToSvg(body.svg, deltas);
    if (!applied) return;
    c.res = c.json({ ...body, svg, meta: { ...(body.meta ?? {}), layout: { lens, applied } } });
  };
  app.use("/api/graph", bakeHandLayout);
  app.use("/api/overlay", bakeHandLayout);

  // behold#915: a PNG of a view, and the link to it. One browser at a time per
  // serve. Never a file path: the bytes are the answer, so the serve writes
  // nothing. Refused on --public (src/public-mode.ts refuses it first): anyone
  // could make this machine start browsers.
  const shotOneAtATime = shotQueue();
  app.get("/api/shot", async (c) => {
    if (cfg.public) return c.json({ error: "a public view takes no shots: each one starts a browser on this machine", code: "public", remedy: "Take the shot with behold shot against a serve of your own." }, 403);
    const q = new URL(c.req.url).searchParams;
    const view: Record<string, string> = {};
    for (const k of SHOT_VIEW_KEYS) if (q.has(k)) view[k] = q.get(k) ?? "";
    const origin = new URL(c.req.url).origin;
    // The browser loads this serve where it listens; the link names it the way the caller reached it.
    const bound = cfg.host && !["0.0.0.0", "::", "[::]"].includes(cfg.host) ? cfg.host : "127.0.0.1";
    const base = cfg.port > 0 ? `http://${bound.includes(":") && !bound.startsWith("[") ? `[${bound}]` : bound}:${cfg.port}` : origin;
    try {
      const shot = await shotOneAtATime(() =>
        takeShot(
          base,
          {
            ...(q.has("q") ? { query: q.get("q") ?? "" } : {}),
            ...(q.has("env") ? { env: q.get("env") ?? "" } : {}),
            ...(q.has("snapshot") ? { snapshot: q.get("snapshot") ?? "" } : {}),
            ...(q.has("width") ? { width: Number(q.get("width")) } : {}),
            ...(q.has("height") ? { height: Number(q.get("height")) } : {}),
            view,
          },
          { linkBase: origin, ...(cfg.shotDeps ? { deps: cfg.shotDeps } : {}) },
        ),
      );
      return new Response(new Uint8Array(shot.png), {
        status: 200,
        headers: { "content-type": "image/png", "cache-control": "no-store", "behold-view-link": shot.link, "behold-shot-state": shot.state },
      });
    } catch (e) {
      if (e instanceof ShotRefusal) return c.json(e.body, e.status as 400 | 403 | 501 | 504);
      throw e;
    }
  });

  // behold#913: `q`. chant answers, behold draws: one search through the
  // workspace reader (src/search.ts), `chant workspace search` on a declared
  // workspace and on a bare Terraform folder's one-member scratch workspace
  // (#925), and plain `chant search --json` on one project. chant composes
  // every id, and behold draws them as chant printed them. The answer is
  // chant's document, unchanged, plus what the page draws from it (`draw`) and the link to the
  // view. A --public serve answers a declared query only (src/public-mode.ts
  // refuses env and snapshot before this runs).
  const searchTargetNow = (): SearchTarget =>
    searchTarget({
      // A declared workspace with members is searched whole, at its root, by chant.
      workspace: cfg.workspace?.members.length ? { root: cfg.workspace.root, chant: cfg.workspace.chant } : undefined,
      dirs: cfg.projectDirs ?? [cfg.projectDir],
      kindOf: (dir) => memberKindOf(dir),
      chantOf: (dir) => resolveChant(dir).version,
      // A lone folder is a one-member estate (#389); its box is named here, and chant composes ids under that name (#925).
      memberOf: (dir) => estateMembers([dir])[0]!.name,
      terraformWorkspace: (dir, member) => ({ root: terraformMemberWorkspace(dir, member).root, chant: resolvedVersion("@intentius/chant") }),
    });
  // behold#978: a --public serve answers at most PUBLIC_SEARCHES_IN_FLIGHT
  // searches at once and refuses the rest with 503 at once, so a flood of
  // distinct queries can't fill the read queue the graph reads share. Every
  // search is a scheduled read (src/chant.ts isSearchRead), cancelled with
  // its request.
  let publicSearches = 0;
  const busy = (c: Context, why: string) =>
    c.json({ error: `behold is busy: ${why}`, code: "busy", remedy: "Retry in a few seconds." }, 503, { "retry-after": "5" });
  // behold#978: the catalog, kept per checkout and commit.
  const capabilities = cachedCapabilities({ commitOf: checkoutCommit });
  app.get("/api/search", async (c) => {
    if (!cfg.public) return searchRoute(c);
    if (publicSearches >= PUBLIC_SEARCHES_IN_FLIGHT) return busy(c, `${PUBLIC_SEARCHES_IN_FLIGHT} searches are running already`);
    publicSearches++;
    try {
      return await searchRoute(c);
    } finally {
      publicSearches--;
    }
  });
  const searchRoute = async (c: Context) => {
    const url = new URL(c.req.url);
    const p = url.searchParams;
    let ask;
    try {
      ask = checkAsk({ q: p.get("q"), env: p.get("env"), snapshot: p.get("snapshot"), show: p.get("show"), countBy: p.get("countBy"), plan: p.get("plan") });
    } catch (e) {
      if (e instanceof SearchAskError) return c.json({ ...e.refusal, q: p.get("q") }, 400);
      throw e;
    }
    if (cfg.public && (ask.env || ask.snapshot || ask.plan)) {
      return c.json({ error: "a public view answers a query over the declared source only; a live read or a plan uses behold's own credentials", code: "public", remedy: "Drop env, snapshot and plan.", q: ask.q }, 403);
    }
    // behold#922: plan and countBy are view keys too, so the link draws the same answer.
    const view = { q: ask.q, env: ask.env ?? null, snapshot: ask.snapshot ?? null, ...(ask.countBy ? { countBy: ask.countBy } : {}), ...(ask.plan ? { plan: true } : {}) };
    const link = `${url.origin}/${writeViewQuery("", view)}`;
    let target: SearchTarget;
    try {
      target = searchTargetNow();
    } catch (e) {
      if (e instanceof TerraformReadError) return c.json({ ...e.refusal, ...view, link }, 422);
      throw e;
    }
    let read;
    try {
      read = await runSearch(target, ask, (root, env) => rootReader(root, env));
    } catch (e) {
      if (!isReadBudgetRefusal(e) || c.req.raw.signal.aborted) throw e;
      return busy(c, (e as Error).message);
    }
    if (!read.ok) return c.json({ ...read.refusal, ...view, link }, 422);
    const drawn = drawnOf(read.document);
    // A query chant's grammar refuses is the asker's to fix: 400, chant's message and hint verbatim.
    if (drawn.failure?.kind === "query") {
      const code = drawn.failure.code === "query-invalid" ? "query" : (drawn.failure.code ?? "query");
      return c.json({ error: drawn.failure.message, code, remedy: drawn.failure.hint ?? "See https://intentius.io/chant/cli/search/ for the grammar.", ...view, document: read.document, draw: drawn, link }, 400);
    }
    return c.json({ ...view, document: read.document, draw: drawn, link });
  };

  // behold#926: the capability catalog, for an agent to read before it asks a
  // cap: question. chant's capabilities document (chant search
  // --capabilities --json, chant#4375), byte for byte, from the same target a
  // search asks, through the workspace reader and behind its floor.
  app.get("/api/capabilities", async (c) => {
    let target: SearchTarget;
    try {
      target = searchTargetNow();
    } catch (e) {
      if (e instanceof TerraformReadError) return c.json(e.refusal, 422);
      throw e;
    }
    let read;
    try {
      read = await capabilities(target, (root) => rootReader(root));
    } catch (e) {
      if (!isReadBudgetRefusal(e) || c.req.raw.signal.aborted) throw e;
      return busy(c, (e as Error).message);
    }
    if (!read.ok) return c.json(read.refusal, 422);
    return c.body(JSON.stringify(read.document), "error" in read.document ? 422 : 200, { "content-type": "application/json; charset=UTF-8" });
  });

  // behold#1027: the graph pane. Every member's graph and every index in one
  // embedded LadybugDB (the optional peer @ladybugdb/core), queried in Cypher
  // or from a resource name or id. GET routes only (src/graph-db/pane.ts);
  // nothing here acts, and the only file it writes is its own database.
  const graphSession = mountGraphPane(app, {
    projectDir: () => cfg.projectDir,
    members: () => estateMembers(estateDirs()),
    readChant: async () =>
      cfg.projectDirs
        ? { ir: await composeEstate(estateDirs()), members: estateMemberNames(estateDirs()), from: "behold's estate read (chant graph per member)" }
        : { ir: await graphIr(cfg.projectDir), from: "chant graph --format ir" },
    choudoufu: (args, cwd) => captureChoudoufu(args, cwd),
    ...(cfg.pairs?.length ? { pairs: () => cfg.pairs! } : {}),
    // The cold-start guide keeps each folder's pairs report in its cache.
    reportFor: (p) => coldStartReportFor(cfg.projectDir, cfg.coldStartRun?.cacheRoot ? cfg.coldStartRun.cacheRoot() : beholdCacheDir(cfg.projectDir, cfg.coldStartRun?.env ?? process.env), p),
    ...(cfg.public ? { public: true } : {}),
    ...cfg.graph,
  });
  GRAPH_SESSIONS.set(app, graphSession);
  // behold#1273: the cold-start stepper's reads. A GET that runs at most `choudoufu live-check -json`, which reads no cloud and no state.
  mountColdStart(app, {
    projectDir: () => cfg.projectDir,
    rows: async () => (await graphSession.rows()).rows,
    choudoufu: cfg.graph?.choudoufu ?? ((args, cwd) => captureChoudoufu(args, cwd)),
    // "Read again" after `terragucci init`: the estate roots it wrote join the serve and the engine binary is probed again, so no restart is needed.
    reread: () => {
      resetChoudoufuVersionCache();
      const have = cfg.projectDirs ?? [cfg.projectDir];
      const next = cfg.workspace ? have : expandEstateRoots(have);
      const added = next.filter((d) => !have.includes(d));
      if (added.length) {
        cfg.projectDirs = next;
        cfg.onProjectSwitch?.(cfg.projectDir);
        broadcaster.emit("changed");
      }
      return { added, engine: choudoufuVersion() !== undefined };
    },
    ...(cfg.public ? { public: true } : {}),
  });
  // behold#1273: the wizard runs the steps it may run (src/cold-start-run.ts): a fixed table of
  // reads and local-file writes, argv built here, no shell, no approve, nothing written to the cloud.
  const coldRunDeps: RunnerDeps = {
    projectDir: () => cfg.projectDir,
    onEnd: () => broadcaster.emit("changed"),
    preview: () => !!(cfg.preview || cfg.previewMode),
    ...(cfg.public ? { public: true } : {}),
    // A serve shows Cold Start; the command (src/cold-start-cli.ts) passes who: "terminal" to drive it.
    who: "behold",
    ...cfg.coldStartRun,
  };
  mountColdStartRuns(app, coldStartRunner(coldRunDeps), coldRunDeps);

  // #193: the API's front door, for agents. Everything the SPA can see is
  // plain JSON over these routes — this index makes them discoverable without
  // reading source. The read/act loop: AGENTS.md, "Driving a running behold"
  // (shipped in the npm package); shapes: docs/src/content/docs/using/agents.mdx.
  app.get("/api", (c) =>
    c.json({
      name: "behold",
      version: beholdVersion(),
      agentsGuide: "https://github.com/INTENTIUS/behold/blob/main/AGENTS.md",
      routes: [
        { method: "GET", path: "/api", desc: "this index" },
        ...GRAPH_ROUTES,
        ...COLD_START_ROUTES,
        ...COLD_START_RUN_ROUTES,
        { method: "GET", path: "/api/project", desc: "project info: dir, recents, environments, tiers, targets, stacks, preview lock" },
        { method: "POST", path: "/api/project/open", desc: "switch the served project: JSON body {dir} (validated; preview-locked)" },
        { method: "POST", path: "/api/project/reveal", desc: "open the OS file manager at a served/recent project dir: JSON body {dir?}" },
        { method: "GET", path: "/api/demos", desc: "the demo catalog, bundled and workbench: [{name, description, requires, catalog, satisfiable, reason?, fetches, repo?, target, loaded}]" },
        {
          method: "POST",
          path: "/api/demos/open",
          desc: "load a demo and serve it: JSON body {name} (a catalog name, never a path) — copies/clones, installs, runs its setup, then switches (preview-locked); a serve.workspace demo lands on its declared workspace (behold#1019) and answers workspace {name, root} or null, with workspaceRefusal when chant could not read it",
        },
        {
          method: "GET",
          path: "/api/shot",
          desc: "a PNG of a view (behold#915): ?q=&env=&snapshot=&width=&height= plus view keys (node, focus, member, zoom, ...) -> image/png bytes, the view's link in the Behold-View-Link header and drawn|no-matches|failed in Behold-Shot-State, the query's matches lit and framed (behold#913); 501 no-browser without the playwright-core peer, 403 on --public, 504 not-ready when the page never draws",
        },
        {
          method: "GET",
          path: "/api/search",
          desc: "a chant search query over the served estate (behold#913): ?q=<query>&env=&snapshot=&show=&countBy=&plan= -> {q, env, snapshot, countBy?, plan?, document: chant's read-contract search document unchanged (chant workspace search on a declared workspace, chant search --json on one project or a Terraform folder), draw: what the page draws from it {lit, onPath, edges, unobserved, nearMisses, provenance, failure, notSearched}, link}; no env is the declared source, env is a live read, env+snapshot replays a recorded snapshot; --explain always on; countBy=kind|module|attr:<name> (behold#922) is chant's --count-by, the document its counts branch with each group's ids and draw.counts the groups the page lights, and q may then be empty to count the whole graph; plan=1 (behold#922) answers at the plan depth (CHANT_TERRAFORM_OBSERVE=plan, --live --env <env, or a placeholder on a bare Terraform folder>), refused with snapshot (400) and without env on a chant project (422 plan-env); 400 code query with chant's hint for a query chant refuses; 422 chant-too-old below chant 0.124.46; --public answers declared queries only, at most 4 at once (behold#978); 503 busy when the read budget is full or a read passes its deadline",
        },
        {
          method: "GET",
          path: "/api/capabilities",
          desc: "the capability catalog to read before asking a cap: question (behold#926): chant's read-contract capabilities document, byte for byte (chant workspace search --capabilities --json on a declared workspace, chant search --capabilities --json on one project or a Terraform folder): each capability's name, meaning, params, the search term that asks it, the questions it answers, its rule and which lexicons supply it; 422 chant-too-old below chant 0.124.46; kept per checkout and commit, 403 on --public (behold#978)",
        },
        { method: "GET", path: "/api/graph", desc: "the graph {ir, svg, meta} — params: detail=0..3, components=1, logical=1, ops=1 (+entities=1 to link steps to the estate), env, stack, tier, target, lens, up=1, down=1, radial=1, layout=1" },
        ...(cfg.carveReport
          ? [
              { method: "GET", path: "/api/carve", desc: "carve mode: the raw `chant carve advise --json` peelability report this server is rendering" },
              {
                method: "POST",
                path: "/api/carve/emit",
                desc: "carve demo only (#254): run `chant carve emit --state --select <addr>` into the demo copy — JSON body {select}; answers {artifacts, boundary, lint}",
              },
              {
                method: "POST",
                path: "/api/carve/bridge",
                desc: "carve demo only (#254): run `chant carve bridge` (never --apply-rewrites) — JSON body {select}; answers {runbook, proposals}",
              },
            ]
          : []),
        {
          method: "GET",
          path: "/api/overlay",
          desc: "live drift overlay for ?env= — same shape/params as /api/graph, plus runtime=1; each priced entity carries attrs._behaviour (cost/headroom/errorRate/resilience/rightSize/provenance, #398) and meta.behaviour holds the engine, its sums, a refusal or an absent line; with ?traffic= (or the per-user settings' behaviour.traffic) each member is predicted live and declared, and meta.behaviour adds live, declared and delta with attrs._behaviourDeclared per entity (#402)",
        },
        { method: "GET", path: "/api/layout", desc: "hand layout (a per-user cache outside the project): ?lens=<key> → {lens, deltas, writable}; no lens → every lens" },
        { method: "POST", path: "/api/layout", desc: "store one lens's deltas: JSON body {lens, deltas: {<node id>: {dx,dy,dw,dh}}} (the only file behold writes in your project)" },
        { method: "GET", path: "/api/health", desc: "runtime health for ?env= from chant lifecycle health (chant 0.124.33+): {env, nodes: {<id>: {state: healthy|unhealthy|unknown|unobserved|absent, detail, observedAt, checkedAt?, reason?}}, rotation: {<record id>: {check, inRotation: true|false|null, line}}, members, counts}; cached 30 s, ?fresh=1 reads again (#825)" },
        { method: "GET", path: "/api/diff", desc: "per-node live diff for ?env= — {env, nodes: {<id>: {observed, diff, health, fieldDrift}}}" },
        { method: "GET", path: "/api/terraform/plan", desc: "the plan on each stock Terraform root, read through chant (chant 0.124.46+, #910), and the preview on each declared Pulumi member (CHANT_PULUMI_OBSERVE=preview, behold#1227, where root is the member): {members: [{member?, roots: [{root, answered: plan|state|none, note}], cards: {<id>: {source, action, reason, replacePaths, forcedFrom, afterUnknown, changes, drift}}} | {member?, refusal}]}; sensitive values are (sensitive); /api/graph?plan=1 puts the same facts on the cards" },
        { method: "GET", path: "/api/reconcile", desc: "pending-change summary for ?env=" },
        { method: "GET", path: "/api/resources", desc: "component → declared resources" },
        { method: "GET", path: "/api/components/compare", desc: "cross-env digest comparison: ?env=&to= — is one env running what the other tested (ledger-only)" },
        {
          method: "GET",
          path: "/api/choudoufu/split",
          desc: "a choudoufu split plan (split.json, or the workbench's carve.json) as previews: ?plan=<path inside a served member> [&dryrun=1: choudoufu's own live-mv -dry-run per move] [&receipt=1: the listing after a human ran the lines]. The lines are handed back; there is no endpoint that runs live-mv.",
        },
        { method: "GET", path: "/api/choudoufu/moves", desc: "the same previews under their name from before the split rename" },
        { method: "GET", path: "/choudoufu/split", desc: "the split plan as a morph page: every member a box, a box for each estate the plan names that is not served yet, the moved cards gliding to their destination — ?plan=<path>" },
        { method: "GET", path: "/choudoufu/morph", desc: "redirects to /choudoufu/split, its name from before the split rename" },
        { method: "GET", path: "/api/ci", desc: "generated CI pipeline projection {stages, jobs, forge}" },
        { method: "GET", path: "/api/substrates", desc: "substrate readiness {substrates: [{name, label, status, detail, bringUp?}]}" },
        { method: "GET", path: "/api/ops", desc: "committed Ops + adopt lexicons + apply progress + run playhead" },
        { method: "GET", path: "/api/ops/:name/status", desc: "an Op's durable run status + pending gate (chant run status)" },
        { method: "GET", path: "/api/operator/status", desc: "the operating loop's strip: last tick per ConvergeOp + lease + pending converge gates" },
        { method: "GET", path: "/api/operator/log", desc: "the operating loop's timeline: converge ticks + gate resolutions, newest ?limit=n (max 200) from ?since=<iso>" },
        { method: "GET", path: "/api/history", desc: "recent source commits (rollback targets)" },
        { method: "GET", path: "/api/frames", desc: "captured lanes frames" },
        { method: "GET", path: "/api/events", desc: "SSE: changed / op / apply / run / pr / view / policy-input" },
        {
          method: "POST",
          path: "/api/view",
          desc: "move every open tab to a view, writing nothing: JSON body {view: {q, snapshot, env, member, zoom, node, focus, ...}, by?}; by is a label, not authentication; answers {id, movedAt, sent, link, view, refused}, or 409 code no-tab with the link when no tab is open; refused under --public and behold preview (#914)",
        },
        { method: "POST", path: "/api/refresh", desc: "re-observe live now (?env=) — returns the fresh graph. With ?notify=1 it is a host's notice that the workspace changed: cached reads are dropped and every open page re-pulls (#476)" },
        { method: "POST", path: "/api/apply", desc: "delegated apply: ?env=&component=<name|all> (guarded, preview-locked)" },
        { method: "POST", path: "/api/ops/:name/run", desc: "run a committed Op (delegated write)" },
        { method: "POST", path: "/api/ops/:name/signal/:gate", desc: "approve an Op's gate (releases the waiting run)" },
        { method: "GET", path: "/api/policy/check", desc: "run the project's TypeScript plan policies over a saved plan, writing nothing (behold#1308): ?plan=<show -json file, relative to the project>&policy=<file or directory, default policy>; runs chant plan policy with the plan on stdin and answers {view}, a PolicyView whose messages have every value the plan marks sensitive replaced, or {error, code, remedy} with code plan-outside, policy-outside, plan-missing, plan-too-large, plan-unreadable, policy-missing, chant-too-old, chant-missing, plan-policy-failed or plan-policy-unreadable. The view's source carries changes (what the plan changes on each resource a finding names, sensitive values replaced) and ruleFiles (the policy file a rule came from, where certain). After a check, its plan and policy paths are watched and a change sends a policy-input event on /api/events naming them (behold#1313)" },
        { method: "GET", path: "/api/policy/plans", desc: "the saved show -json plans inside the project, newest first, for the Policy tab to offer (behold#1313): {plans: [{path, modified}], policy, capped}; policy is `policy` when that path exists, else null. Reads only each JSON file's head, sends no content; skips node_modules, .terraform, .git, dist and dot directories, and caps depth, directories and files" },
        { method: "GET", path: "/api/workspace/gates", desc: "a declared workspace's waiting gates from chant workspace status <env> --json (?env=), keyed member/op/gate, with the approver behold would record (#477) as approver and approverIdentity {principal, source, forge, signs}, or approver null and approverRefusal (#690); a policy-override gate carries override {subject, rules, plan, digest, state, spentAt, product, command, source} and no approve path (#519)" },
        { method: "GET", path: "/api/workspace/lane", desc: "the trunk lane (#680): per environment in the members' promotion order, the trunk's commits from chant ci list --json (green, revoked or undecided, with phases, runs and work items), the gates waiting on one, and the releases and deploy records each environment runs, from chant workspace status <env> --json and chant release list --json; the release column (#692): releases newest first, each with its cut, config-only mark, where it runs and waits and the environment it promotes to next, and from chant 0.124.29 its revoked mark with the rollback line and the release gates chant reads as superseded (releaseColumn.full false below it); approver fields as /api/workspace/gates; a chant below 0.124.28 is refused with refusal code chant-too-old" },
        { method: "GET", path: "/api/workspace/stages", desc: "each pipeline stage's state (#1236), from chant workspace status <env> --json (?env=, default the served env) members[].pipeline (chant#5342): env, readAt (when behold asked chant, which leftMs counts from), members [{member, kind, pipeline, stages [{name, canary, after, release, gate, risk, soak, canaryHolds, paused, onVerifyFail, rollback, rollbackHeld, held, queue}]}] with each field as chant wrote it, held from promotionOrder[].held and queue from stageQueues[], others [{member, kind}] for members with no pipeline, all from one status read; behold runs none of the lines; a chant below 0.124.110 is refused with refusal code chant-too-old" },
        { method: "GET", path: "/api/workspace/state", desc: "where each member's state lives, per environment (behold#1247), from chant workspace state --json (?env=, ?member=; default every environment of every member) (chant#5456): env, member, readAt, members [{member, kind, status, reason, published, states [{environment, unit, substrate, backend {kind, location}, lock {mechanism, location} or null, reach {status reachable|unreachable|unchecked, reason}}]}], rows (one per member and environment, or one per member with no location and a note saying why: its lexicon publishes none, it was skipped, or it was not read), summary {members, published, locations, unreachable}, all as chant wrote them; chant masks a secret in a location and probes the backend as far as reach says, behold probes nothing; 400 for an env that is not a name or a member the workspace does not list; a chant below 0.124.114 is refused with refusal code chant-too-old; 403 on --public" },
        { method: "GET", path: "/api/workspace/change-set", desc: "a waiting gate's stored change set for the graph overlay (#681): ?gate=<member>/<op>/<gate>&env=<env>; the gate and its digest from chant workspace status <env> --json, the change set from chant change-set show <digest> --member <member> --json; gate {key, gitSha, runId, releaseDigest}, digest, planned {releaseDigest, environment} for a release gate, graph {member, at}, entries [{address, action, bucket create|change|delete, node or null, attributes}], nodes {<id>: {bucket, actions}}, counts, gaps; a chant below 0.124.28 is refused with refusal code chant-too-old" },
        { method: "GET", path: "/api/workspace/flags", desc: "the workspace's feature flags (#683), from chant workspace status <env> --json featureFlags (chant#4024): environments in promotion order, flags [{key, member, id, param, owner, work, implements, stale, kind, path, values, envs {<env>: {value, state on|off|default|set}}, waiting [{env, gate, changeSet, before, after, entries}], turnOn [{env, lines}]}], nodes member (every card of the flag's member), unreadable, refusals; a waiting flip comes from the gate's stored change set (chant change-set show); behold writes no flag record; a chant below 0.124.29 is refused with refusal code chant-too-old and degraded" },
        { method: "GET", path: "/api/workspace/collisions", desc: "the graph nodes two or more in-flight work items touch (#684), from chant workspace status <env> --json overlap (chant#4025): nodes [{node, items, entries [{changeSet, member, address, source, items}]}], files [{items, files}] for files two items changed (no node), unplaced for shared entries chant mapped to no node, items [{item, path, state, commits, with}] (every in-flight item, with empty when it collides with none), changeSets, unattributed; overlap absent (an older chant) or null (no work kind declared, or the read failed) is a refusal with code no-overlap or overlap-unavailable; behold records and locks nothing; a chant below 0.124.29 is refused with refusal code chant-too-old and degraded" },
        { method: "GET", path: "/api/workspace/repos", desc: "an org-level workspace's repo members (behold#931, chant#3168), from one chant workspace graph at the root: repo (the org's own workspace.repo), repos [{name, url, rev, workspace, status, reason, read, workspaceName, label, members [{name, kind, status, reason}]}]; a failed fetch is status failed with chant's reason (command-failed); behold fetches and writes nothing; a chant below 0.124.47 is refused with refusal code chant-too-old and degraded" },
        { method: "GET", path: "/api/workspace/why", desc: "why a member (?member=) or a node (?node=<member>/<id>) is the way it is: the decisions covering it, the runs and commits behind it, and from chant 0.124.29 the chain from each commit's work item to its green tag, release, gate resolution and deploys (trace, #682), from chant workspace graph --intent <region> --json; read on demand, cancelled with the request (#471)" },
        { method: "POST", path: "/api/workspace/drift/stream", desc: "JSON {member, addresses?} (or {stop: true}): stream one member's drift, chant workspace drift --member <name> --stream, per resource (--resource) on a choudoufu member; each line arrives as a `drift` event on /api/events (begin, start, record, settle, failed, end) and colours its card as it lands; one run at a time (#998)" },
        { method: "GET", path: "/api/workspace/points", desc: "the workspace's open decision points (#472), from chant workspace points --open --json: points [{id, point, title, question, questionType, candidates, subject, gate {op, gate, env} when a gate asked it, state, quorum {count, roles}, model, askedOn, askedBy, stale, path, command}], unread answer kinds with chant's reason; a gate in /api/workspace/gates whose answer.id is a point's id waits on it; behold answers none and has no write route; a chant below 0.107.0 is refused with refusal code chant-too-old and degraded" },
        { method: "POST", path: "/api/workspace/gates/approve", desc: "approve one workspace gate: JSON body {key, env}; env and plan come from a fresh status read; recorded as the request's approver with --actor and --note, a signed gate signed with that person's key or refused 422 code signed (#690); preview-locked (#477); a policy-override gate answers 422 code override with its command (#519); a gate that waits on a decision point answers 422 code decision-point with the points answer line (#472)" },
        { method: "POST", path: "/api/operator/approve/:op/:gate", desc: "record a converge gate's resolution (chant approve — a fact for the next tick, not an unblock)" },
        { method: "POST", path: "/api/rollback", desc: "open a rollback PR: ?to=<sha>" },
        { method: "POST", path: "/api/substrates/:name/up", desc: "bring a substrate up" },
        { method: "POST", path: "/api/local/reset", desc: "reset the local emulator" },
        { method: "POST", path: "/api/ci/dispatch", desc: "dispatch the GitHub Actions pipeline for ?env= via the operator's gh — the designated workflow when .behold.json names one" },
        { method: "GET", path: "/api/templates", desc: "a terragucci repo's templates: what its terragucci templates list --json printed, byte for byte; 409 terragucci-too-old on a terragucci without the command, 409 no-templates when terragucci.yml sets no templates; refused under --public (behold#1035)" },
        { method: "POST", path: "/api/templates/request", desc: "request an app from a template, or with app an add-on in that app's root: JSON body {template, version?, name, app?, inputs}; an add-on needs an add-on template and an app terragucci templates apps lists (422 not-an-app, addon-exists); checked against the catalog (422 missing-input, not-active, input-type, bad-name, ...) and chant's template-request/v1, then dispatches terragucci-request.yml with template, version, name, inputs (and claimed_by when the workflow declares it): gh workflow run on GitHub, the Forgejo API with FORGEJO_TOKEN on Forgejo; answers 202 {dispatched, id, run?}; GitLab answers 422 request-forge with the terragucci request line; behold writes nothing and never runs terragucci request (behold#1035)" },
        { method: "GET", path: "/api/templates/apps", desc: "a terragucci repo's apps made from templates: what its terragucci templates apps --json printed, byte for byte (each app's root, template, version, add-ons, actions, upgrade and yanked); 409 terragucci-too-old on a terragucci without the command; refused under --public (behold#1036)" },
        { method: "POST", path: "/api/templates/upgrade", desc: "start an app's upgrade: JSON body {app, version?}; reads the app's template and upgrade from terragucci templates apps (422 not-an-app, 422 no-upgrade, 409 stale-upgrade when version is not the upgrade), then dispatches terragucci-rollout.yml with module and version, which the rollout carries wave by wave; GitLab answers 422 request-forge with the terragucci rollout line; behold applies nothing (behold#1036)" },
        { method: "POST", path: "/api/templates/action", desc: "ask for one of an app's day-2 actions: JSON body {root, address}; the address must be one terragucci templates apps lists for that root (422 unknown-action, 422 not-an-app), and a root on OpenTofu or choudoufu is refused by its engine's name (422 action-engine); then dispatches terragucci-action.yml with exactly root and address (gh workflow run on GitHub, the Forgejo API on Forgejo), whose run asks chant's gated request; the lifecycle lane shows the waiting gate and the terragucci approve action line a person other than the requester runs; GitLab answers 422 request-forge with the terragucci action line; behold approves nothing and invokes nothing (behold#1037)" },
        { method: "GET", path: "/api/templates/requests/:id", desc: "a dispatched request's state: dispatched, running or ended, with the run, its conclusion and the pull request on request/<template>/<name> (pull_request, url) once the run ends; a template-request event on /api/events names the id when it changes (behold#1035)" },
        { method: "GET", path: "/api/ci/run", desc: "the persisted dispatched-run record (id, verdict) — what survives a behold restart" },
        { method: "POST", path: "/api/ci/readopt", desc: "re-adopt the persisted unconcluded run: follow it by its saved id (also attempted automatically at boot)" },
      ],
    }),
  );

  /** #571: the served directory's terragucci.components.json, when behold is
   * serving one terraform directory on its own (the loose view: a terragucci
   * repo's own chant.workspace.json declares no members). */
  const servedTerragucciComponents = (): TerragucciComponents | undefined =>
    (cfg.projectDirs?.length ?? 1) === 1 && memberKindOf(cfg.projectDir) === "terraform" ? readTerragucciComponents(cfg.projectDir) : undefined;

  /** #571: component -> its root's resources, off the entity read the
   * resources zoom makes (cached under the same key, so this is usually free).
   * Empty when that read fails: the facet is a detail, never the picture. */
  const terragucciResources = async (decl: TerragucciComponents, opts: GraphOptions): Promise<Record<string, ReturnType<typeof resourcesByRoot>[string]>> => {
    try {
      // A copy, normalized so each resource is listed by its type
      // (`terraform_data`) rather than its block class: the cached IR is
      // shared with the resources zoom and is not this facet's to mutate.
      const entities = normalizeTerraformNodes(structuredClone(await memberIr(cfg.projectDir, { ...tierTargetOpts(opts), detail: 2 }, terraformVia)));
      return resourcesByRoot(entities, componentRootMap(decl));
    } catch {
      return {};
    }
  };

  /** #571: the components picture of a terragucci repo — see the graph route. */
  const terragucciComponentsGraph = async (decl: TerragucciComponents, opts: GraphOptions, { childBlocks = false, row = false }: { childBlocks?: boolean; row?: boolean } = {}) => {
    // Drawn from the declaration, not from `chant graph --components` over the
    // scratch project: that call refuses when lint finds errors in the repo's
    // roots (a demo's literal test credentials, TF008), and the declaration
    // already says everything the picture shows.
    const ir = componentsIrFromDeclaration(decl);
    const titles = waveTitles(ir, decl);
    // behold#571: the forge and the tools, for each wave box's marks (src/pipeline-marks.ts).
    const forge = pipelineForge(decl, cfg.projectDir, tgConfig());
    const tools = repoTools(cfg.projectDir, tgConfig());
    const rootToolsByName = declaredRootTools(cfg.projectDir, decl.roots);
    // behold#741: one block per parent in a fan-out wave, only when the kiosk asks (a step that carries a chapter).
    // `row`: the waves left to right, wave 1 on the left (dagre lays a reader before what it reads, so right to left), for the kiosk's held small stage.
    const { svg } = renderGraph(ir, { waveTitles: titles, ...(childBlocks ? { childBlocks: true } : {}), ...(row ? { rankdir: "RL" as const } : {}) });
    const waves = Object.keys((ir.groups as { byWave?: Record<string, string[]> }).byWave ?? {}).length;
    // behold#571: a Terragrunt repo's roots are its units.
    const noun = hasTerragruntUnits(cfg.projectDir) ? "unit" : "root";
    const note = `${ir.nodes.length} ${noun}${ir.nodes.length === 1 ? "" : "s"} in ${waves} wave${waves === 1 ? "" : "s"}, from ${TERRAGUCCI_COMPONENTS_FILE}`;
    return {
      ir,
      svg,
      meta: {
        projectDir: cfg.projectDir,
        env: null,
        tier: opts.tier ?? null,
        target: opts.target ?? null,
        components: true,
        note,
        // The CI facet's source on a terragucci repo: the declared jobs, not a
        // chant-generated pipeline (`/api/ci`, which a public view refuses).
        terragucciComponents: {
          // behold#571: the forge, and what said so, for each wave box's mark (web/forge-mark.js).
          ...(forge ? { forge: forge.forge, forgeFrom: forge.from } : decl.pipeline.forge ? { forge: decl.pipeline.forge } : {}),
          ...(tools.length ? { tools } : {}),
          // behold#571: the tools a root carries inside it (a SQL Yodeler project), by root name.
          ...(Object.keys(rootToolsByName).length ? { rootTools: rootToolsByName } : {}),
          ...(decl.pipeline.path ? { pipeline: decl.pipeline.path } : {}),
          jobs: Object.values(componentJobs(decl)),
          // component -> the root it applies: the live marks' join onto the
          // reports' and run view's roots (web/terragucci-components-live.js).
          roots: componentRootMap(decl),
          waveTitles: titles,
          resources: await terragucciResources(decl, opts),
        },
      },
    };
  };

  /**
   * #910: the plan read on each stock Terraform member served, through chant
   * (src/terraform-plan.ts). A choudoufu member is not one here: its re-check
   * reads ownership and the plan through chant's live+plan read together
   * (INTENTIUS/chant#4371, src/choudoufu-chant-read.ts, #924).
   */
  const terraformPlans = async (multi: boolean): Promise<Array<MemberPlanAnswer & { dir: string; read?: TerraformPlanRead }>> => {
    const members = multi
      ? estateMembers(cfg.projectDirs!).filter((m) => m.kind === "terraform").map((m) => ({ member: m.name as string | undefined, dir: m.dir }))
      : memberKindOf(cfg.projectDir) === "terraform"
        ? [{ member: undefined, dir: cfg.projectDir }]
        : [];
    return Promise.all(
      members.map(async ({ member, dir }) => {
        const res = await readTerraformPlan(dir, cfg.terraformPlan);
        return res.ok ? { ...(member ? { member } : {}), dir, roots: res.read.roots, read: res.read } : { ...(member ? { member } : {}), dir, refusal: res.refusal };
      }),
    );
  };
  /**
   * behold#1227: the plan read on each declared Pulumi member served, through
   * chant's preview depth (src/pulumi-preview.ts). The same `?plan=1` and the
   * same card rows as a Terraform root.
   */
  const pulumiPlans = async (multi: boolean): Promise<Array<{ member: string; answer: MemberPlanAnswer; read?: PulumiPreviewRead }>> => {
    const ws = servedWorkspace();
    if (!ws) return [];
    const dirs = multi ? cfg.projectDirs! : [cfg.projectDir];
    const members = estateMembers(dirs).filter((m) => m.kind === "pulumi");
    return Promise.all(
      members.map(async (m) => {
        const res = await readPulumiPreview({ name: m.name }, ws.root, cfg.pulumiPreview);
        return { member: m.name, answer: pulumiPlanAnswer(m.name, res), ...(res.ok ? { read: res.read } : {}) };
      }),
    );
  };
  const paintTerraformPlans = async (ir: GraphIR, multi: boolean): Promise<MemberPlanAnswer[]> => {
    const [answers, previews] = await Promise.all([terraformPlans(multi), pulumiPlans(multi)]);
    for (const a of answers) if (a.read) paintTerraformPlan(ir, a.read, a.member);
    for (const p of previews) if (p.read) paintPulumiPreview(ir, p.read, multi ? p.member : undefined);
    // #996: each `count`/`for_each` instance the plan names, as its own card beside its block.
    addInstanceCards(ir);
    return [...answers.map(({ dir: _dir, read: _read, ...a }) => a), ...previews.map((p) => p.answer)];
  };

  /**
   * #910: the plan facts per card, for an agent: `{members: [{member?, roots:
   * [{root, answered: plan|state|none, note}], cards: {<id>: facts}} |
   * {member?, refusal}]}`. Ids are the graph's (`<member>/<root>/<address>`
   * on an estate). Only plan facts, every sensitive value already
   * `(sensitive)`; a root that fell back says which read answered.
   */
  app.get("/api/terraform/plan", async (c) => {
    const multi = !!cfg.projectDirs;
    const [answers, previews] = await Promise.all([terraformPlans(multi), pulumiPlans(multi)]);
    const cardsOf = (member: string | undefined, cards: Record<string, unknown>) => Object.fromEntries(Object.entries(cards).map(([id, f]) => [member ? `${member}/${id}` : id, f]));
    return c.json({
      members: [
        ...answers.map(({ dir: _dir, read, ...a }) => ({ ...a, ...(read ? { cards: cardsOf(a.member, read.cards) } : {}) })),
        // behold#1227: a Pulumi member's preview, in the same shape.
        ...previews.map((p) => ({ ...p.answer, ...(p.read ? { cards: cardsOf(multi ? p.member : undefined, p.read.cards) } : {}) })),
      ],
      ...(answers.length || previews.length ? {} : { note: terraformPlanNote([]) }),
    });
  });

  app.get("/api/graph", async (c) => {
    const url = new URL(c.req.url);
    const opts = optsFromQuery(url, await tiersFor(), cfg.projectDir);
    try {
      // The ops lens (#284 item 1): the project's DECLARED Ops, read from the
      // `dist/ops/<name>/op.json` each `chant build` (>= 0.50, chant#1289)
      // wrote. First in the chain and returning here, because it reads none of
      // the entity graph — no chant subprocess, no env, no detail tier — so a
      // composed estate (whose Ops are discovered across every member, #31)
      // takes exactly the same path a single project does. The SPA only offers
      // the stop when `/api/project` reported ops (below), so reaching here
      // with none is either a hand-built URL or a project rebuilt out from
      // under an open tab: #193's structured error, not a blank canvas.
      // #426: the apply order chant already computes. Opt-in for the same
      // reason `ops=1` is: it is one more chant spawn per graph load — a full
      // TypeScript evaluation of the member's source, the cost src/estate.ts
      // documents — to say "one wave" on every project that has only one.
      //
      // Single-project only, and the note says so. `stackGraph` is per project
      // and `composeStacks` pools every member's nodes into one bucket per bare
      // lexicon name, so two members' `aws` stacks would merge into a claim
      // that they are one stack, which they are not. Namespacing them is a
      // second issue, not this one.
      if (url.searchParams.get("stacks") === "1") {
        if (cfg.projectDirs) {
          return c.json(
            {
              error: "the apply order is a single project's — an estate composes several, and two members' stacks are not one stack",
              code: "stacks-estate",
              remedy: "serve one project to see its apply order",
            },
            422,
          );
        }
        try {
          const graph = await stackGraph(cfg.projectDir, opts);
          const ir = stackOrderToIr(graph);
          const { svg } = renderGraph(ir, { boxes: "byStack" });
          const note = stackOrderNote(graph);
          const noteShort = stackOrderNoteShort(graph);
          return c.json({
            ir,
            svg,
            meta: {
              projectDir: cfg.projectDir,
              mode: "stacks",
              // Verbatim, so a consumer can act on the cycle rather than parse
              // the sentence behold wrote about it.
              stacks: { order: graph.order, waves: graph.waves, cycles: graph.cycles },
              ...(note ? { note } : {}),
              ...(noteShort && noteShort !== note ? { noteShort } : {}),
            },
          });
        } catch (err) {
          return errorResponse(c, opts, err);
        }
      }
      if (url.searchParams.get("ops") === "1") {
        const files = discoverOpIrs(estateDirs());
        if (!files.length) {
          return c.json(
            {
              error: "this project has no emitted Ops — nothing under dist/ops/<name>/op.json",
              code: "op-ir",
              remedy: HOW_TO_EMIT,
            },
            422,
          );
        }
        const parsedOps: OpIr[] = [];
        for (const f of files) {
          const parsed = readOpIr(f.path, (p) => readFileSync(p, "utf8"));
          // One unreadable op.json refuses the whole view rather than silently
          // rendering the rest: a track missing an Op is a picture that lies
          // about what the project declares, and the `depends` edges into the
          // missing Op would vanish with it.
          if (!parsed.ok) return c.json(parsed.refusal, 422);
          parsedOps.push(parsed.ir);
        }
        const declaredIr = opsToIr(parsedOps);
        // chant#2022: the estate nodes each step's `entities` name, joined by
        // exact match against the member IR of every project that emitted an
        // Op. Opt-in (`entities=1`, which the SPA sends for the lens) because
        // it is the one thing on this branch that may spawn: the member IR
        // comes through the #312 cache — warm after the graph the SPA loaded
        // first, one spawn per member per source change otherwise — and a bare
        // `ops=1` keeps the branch's promise of no chant subprocess. A member
        // that cannot be graphed here (no chant of its own, a failed build)
        // degrades to "unresolved" rather than refusing: the track is chant's
        // declaration and stands on its own.
        if (url.searchParams.get("entities") === "1") {
          const memberDirs = [...new Set(files.map((f) => f.dir))];
          const memberReads = await Promise.allSettled(memberDirs.map((dir) => memberIr(dir)));
          const estateNodes = memberReads.flatMap((r) => (r.status === "fulfilled" ? r.value.nodes : []));
          joinStepEntities(declaredIr, estateNodes.length ? { nodes: estateNodes, edges: [], groups: {} } : undefined);
        }
        // The run playhead (#284 item 2): live run state painted OVER the
        // declared track, never instead of it. `paintPlayhead` returns the
        // input IR untouched when there is nothing to say, so an estate that
        // has never run an Op renders exactly what item 1 shipped — run state
        // is strictly additive paint.
        const runState = runner.runState;
        const ranOp = runState.op ? parsedOps.find((o) => o.name === runState.op) : undefined;
        const join = ranOp ? joinRun(ranOp, runState.steps, runState.gate, { guessNext: runState.source !== "events" }) : null;
        const opsIr = join ? paintPlayhead(declaredIr, join, runState.gate) : declaredIr;
        // `boxes: "byStack"` is the same explicit opt-in the composed estate
        // makes (see renderGraph's doc): one box per `<op> · <phase>`, so the
        // graph reads as the ordered phase track, and the step chain gives
        // dagre a real DAG to rank.
        const { svg } = renderGraph(opsIr, { boxes: "byStack" });
        // The operator strip (#234 join 3). Only the DECLARATION is computed
        // here — from `searchAttributes.Converge` on the op.json this route just
        // parsed, which keeps this branch's promise of no chant subprocess. The
        // strip's content comes from `/api/operator/status`, which the SPA asks
        // for on lens load exactly as it asks for the run's gate state.
        const operator = runner.noteDeclaredConvergeOps(declaredConvergeOps(parsedOps));
        return c.json({
          ir: opsIr,
          svg,
          meta: {
            projectDir: cfg.projectDir,
            env: cfg.env ?? null,
            tier: null,
            target: null,
            mode: "ops",
            ops: parsedOps.length,
            note: `${opsNote(parsedOps, opsIr)} ${playheadNote(runState, join)} ${operatorNote(operator)}`,
            // The operator strip's own model: the ConvergeOps this project
            // declares, plus whatever the last status read said. `declared`
            // without a `strip` is the honest starting state — a loop exists and
            // behold hasn't asked about it yet.
            operator,
            // The playhead's own model, so the SPA renders the pending card and
            // the run legend from the same answer that painted the graph.
            run: runState,
            // #234's pending-approval card, whole: the gate, when it started
            // waiting, the step it holds back, and the delegated write its
            // approve button performs. Present only when `gateState` NAMED a
            // pending gate — never inferred from a stalled track.
            gate:
              runState.gate && runState.op ? pendingGateCard(runState.op, runState.gate, opsIr) : null,
          },
        });
      }
      // Component-DAG mode (M1.0, #56): the SPA's mode toggle. `chant graph
      // --components` projects one node per component (dependsOn edges,
      // groups.byWave) instead of the AWS entity graph — a generic chant CLI
      // switch, not loomster-specific. Multi-estate composition doesn't support
      // it yet, so it's ignored there.
      const components = url.searchParams.get("components") === "1";
      // Logical/architecture lens (#63): re-project the entity graph into a
      // traditional AWS diagram — nested region/VPC/subnet ⊃ component boxes,
      // one headline card per composite. A behold-side projection over the rich
      // (detail 3) IR — it needs the full attrs, so it ignores the detail knob.
      // Entity graph only (not the component DAG, not multi-estate compose).
      const logical = url.searchParams.get("logical") === "1";
      // Multi-estate (#31): graph each project and compose into one IR (namespaced
      // ids, per-project boundary boxes, cross-stack edges). A single chant
      // project → as-is; a single directory of a non-chant kind composes too
      // (#389, `servesAsEstate` — there is no chant to read it as-is with).
      const multi = !!cfg.projectDirs;
      // #384: how a single served directory is read when nothing composed it
      // (a caller that set `projectDir` alone). `undefined` for a chant project
      // and for a directory no kind claims — both keep the chant path below,
      // byte for byte; a served non-chant directory normally arrives composed
      // (#389) and never reaches this.
      const ownKindVia = multi ? undefined : memberKindSpec(memberKindOf(cfg.projectDir) ?? "chant")?.via;
      // #427: what the member kinds' render passes did, when the estate branch
      // ran them. Carried forward rather than re-run — a pass that already
      // elided its cards returns an empty elision the second time, so a re-run
      // would silently drop the note on every composed Terraform estate.
      let estateRun: MemberPassRun = [];
      // behold#1080: what chant's reference catalog could not say, and why a cluster anchor was declined.
      let estateCatalogNote: string | undefined;
      // #384: a served Terraform directory says which roots it found and which
      // directories of `.tf` it skipped, so a root missing from the picture is
      // visible here rather than by counting boxes. Ahead of the elision note,
      // which is about the same estate's zoom: what is drawn, then what isn't.
      // A served directory normally arrives composed (#389), so the terraform
      // members are read off the composed list; the lone `projectDir` case is a
      // caller that set it alone.
      //
      // #393 items 5 and 7. Item 5: this used to be built at the bottom of the
      // route, which the logical branches return above — so the one note that
      // explained the picture vanished at exactly the zoom that most needed it.
      // It is a function now, called from all three. Item 7: the long form is
      // ~60 words and repeats at every zoom in a 260px panel, so the SERVER
      // sends both. The server, not the SPA truncating on a sentence boundary,
      // because the counts are the server's own — the first sentence IS the
      // list of root names, so cutting at the first period keeps the longest
      // clause and drops the elision entirely, and the SPA would have to
      // re-derive `5 roots · 2 skipped` from prose it did not write. The rule
      // src/zoom-notes.ts states holds: the server decides what a note says.
      //
      // #427: the route no longer knows whose note this is. `memberPassNote`
      // hands each kind only the served dirs that are its own, so a kind that
      // registers `passes` contributes a clause here for free.
      const passNote = (run: MemberPassRun): { note?: string; noteShort?: string } =>
        memberPassNote(run, multi ? cfg.projectDirs! : [cfg.projectDir]);
      // #393 item 1: a choudoufu estate's own references come from chant's
      // terraform lexicon (src/choudoufu-refs.ts), and with it absent there are
      // none. Said once, in place of `edgelessNote`'s "nothing in this estate
      // references anything else" — which behold has no reader to assert —
      // and only when the picture really has no edges, so an estate that got
      // them says nothing at all.
      const lexiconNote = (graph: { edges: readonly unknown[] }): string | undefined =>
        // #465: a declared member's edges are chant's, read through the
        // workspace, so behold's own lexicon only speaks for a loose one.
        graph.edges.length === 0 && (multi ? cfg.projectDirs! : [cfg.projectDir]).some((d) => memberKindOf(d) === "choudoufu" && !workspaceMemberOf(d))
          ? choudoufuLexiconNote()
          : undefined;
      // #571: a terragucci repo served alone, carrying terragucci.components.json,
      // HAS a components picture: its roots, as the components the declaration
      // names, read by chant from the generated scratch project (not the repo)
      // and boxed by wave under the jobs that apply them. Source only — the
      // declaration is all there is to read, so no env, tier or live join runs
      // here, which is also what lets a public view draw it.
      const tgDecl = components ? servedTerragucciComponents() : undefined;
      // behold#741: a kiosk telling a chapter-carrying scenario's story asks for its wave blocks (`blocks=1`), as chant's loop does;
      // the held small stage asks for its waves in a row (`waves=row`).
      if (tgDecl) return c.json(await terragucciComponentsGraph(tgDecl, opts, { childBlocks: url.searchParams.get("blocks") === "1", row: url.searchParams.get("waves") === "row" }));
      let ir: GraphIR;
      let mode: "component-status" | undefined;
      let metaEnv = cfg.env ?? null;
      if (multi) {
        // behold#1057: the estate's read is src/read-graph.ts's, the same
        // function a CLI calls with no server. It composes the members and
        // runs the edge passes, the operator mark, cluster anchoring and the
        // member kinds' passes, in the order this branch always ran them. The
        // logical lens reads full attrs (metadata.namespace, spec fields), so
        // an estate asked for it composes at detail 3, the same thing the
        // single-project logical branch does with its own graphIr call (#224).
        // The workspace and the kube context are handed to it, never read by
        // it: they are this server's.
        const estateContext = await boundK8sContext(metaEnv ?? undefined);
        const read = await readGraph(cfg.projectDirs!, { ...opts, logical, workspace: servedWorkspace(), ...(estateContext !== undefined ? { k8sContext: estateContext } : {}) });
        ir = read.ir;
        estateRun = read.run;
        estateCatalogNote = read.meta.catalogNote;
        // #224: the logical lens over the COMPOSED IR. Every projection joins
        // on attribute values, never node ids, so composeStacks' prefixed ids
        // pass through exactly as the edge passes above do — and the k8s lens
        // is the one an estate needs most, since a GitOps estate splits the
        // namespace declarations (control-plane) from the objects that live in
        // them (the app projects), and only the composed picture has both.
        if (logical) {
          const logicalBefore = ir.nodes.length;
          const { ir: projected, byContainer: joined, namespaceBoxes } = projectTopology(ir, metaEnv ?? undefined, estateContext, await estateSourceRoots(opts));
          const byContainer = simplifiedEstateNesting(joined, ir, namespaceBoxes);
          // #234's free rider, the logical lens's half (pinhole#119): the same
          // detector as `markOperatorHome` above, run again against the box
          // KEYS the projection just minted — see src/operator.ts's
          // `operatorHomeBoxMarks`.
          const { svg } = renderArchitecture(projected, byContainer, { groupMarks: operatorHomeBoxMarks(ir, namespaceBoxes ?? {}), groupBadges: operatorHomeBoxBadges(ir, namespaceBoxes ?? {}), ...(cardPrefixesOf(ir) ? { cardPrefixes: cardPrefixesOf(ir)! } : {}) });
          // #393 item 5: the roots note rides the logical lens too. The lens
          // re-projects the same cards into the same boxes it was given, so
          // which roots those are is no less true here than at `resources` —
          // and on a Terraform estate it is the only line that explains the
          // picture at all.
          const tf = passNote(estateRun);
          const lensNote = notesFor("logical", projected, undefined, logicalBefore);
          const logicalNote = [tf.note, lensNote].filter(Boolean).join(" · ");
          const logicalNoteShort = tf.note ? [tf.noteShort ?? tf.note, lensNote].filter(Boolean).join(" · ") : undefined;
          return c.json({
            ir: projected,
            svg,
            byContainer,
            meta: {
              projectDir: cfg.projectDir,
              env: metaEnv,
              tier: opts.tier ?? null,
              target: opts.target ?? null,
              mode: "logical",
              estate: cfg.projectDirs!.length,
              ...(logicalNote ? { note: logicalNote } : {}),
              ...(logicalNoteShort && logicalNoteShort !== logicalNote ? { noteShort: logicalNoteShort } : {}),
            },
          });
        }
      } else if (components) {
        // The tier/target lenses (M2, #54): `opts.tier`/`opts.target` (from
        // ?tier=/?target=) ride along inside `opts` — componentGraphIr threads
        // them into the chant shell-out's env (chant.ts envOverridesFor), so a
        // picked tier re-evaluates the tier-conditioned source (loomster's
        // components branch on `namingParams.tier`) and a picked target
        // re-points AWS_ENDPOINT_URL. A failure here (e.g. a tier whose source
        // needs params this environment doesn't have) is caught below and
        // turned into a `tierNote`, not a broken view.
        ir = await componentGraphIr(cfg.projectDir, opts);
        // #899: each component's last release, from the project's ledger.
        if (ir.nodes.length) ir = withRunsSince((await withReleases(ir, [{ dir: cfg.projectDir }], opts.env ?? cfg.env ?? undefined)).ir, await runIndexEntries()).ir;
        // M1.1 (#57), palette hardened M2 (#54): live per-component AWS
        // status, joined by component name onto the component-DAG nodes —
        // the epic's "observe" step. A distinct data path from the entity
        // overlay below (`chant graph --live --overlay`, the source-anchored
        // overlay — chant #821, shipped 0.18.31) — never used for components,
        // by design: the epic keeps this component-level facet single-
        // substrate AWS, distinct from the entity-level overlay. `chant
        // components status <env> --live --json` observes each component's
        // own CFN stack (docs/roadmap/m1-cli-notes.md Q2). Only runs when an
        // env is picked — with no env this stays the M1.0 source-only
        // component DAG.
        const env = opts.env ?? cfg.env;
        if (env) {
          const rows = await componentStatus(cfg.projectDir, env, opts);
          ir = joinComponentStatus(ir, rows);
          // #234 join 3 / chant#2027: the operating loop's last tick for THIS
          // env kept its own per-component verdicts, keyed by the same
          // component name the live read above is keyed by. They join under
          // that read — the tick's reconciliation verdict is the last tier and
          // only reaches a node the live read left unpainted, and a tick past
          // its freshness window is named on the node but never coloured
          // (src/component-status.ts's `joinTickVerdicts`).
          //
          // Read off the strip's last answer rather than shelling `chant
          // operator status` here: that read is the ops lens's, pulled when a
          // client is looking, and a graph request must not grow a second
          // subprocess. An unopened lens (or any chant older than 0.53.1)
          // leaves `verdicts` empty and this a no-op — which is why it can sit
          // in the hot path at all.
          ir = joinTickVerdicts(ir, verdictsForEnv(runner.operatorState.verdicts, env));
          mode = "component-status";
          metaEnv = env;
        }
        // The last pipeline run of this session, on the DAG (#164): a plain
        // `ci` attr per component (pinhole's default card template prints it —
        // the chip is free) + `_ciJob` for the inspect panel. No pipeline has
        // run → no-op.
        ir = joinCiProgress(ir, runner.applyProgress);
      } else if (logical) {
        // Logical lens: pull the rich entity graph (detail 3 — the projection
        // reads full attrs to resolve VPC/subnet/component containment), recover
        // value-wired edges, then re-project into nested boxes and paint with
        // pinhole's architecture layout. Returns here (distinct render path).
        // The `cluster/` build root merges in first (the estates declare their
        // k3d cluster there, outside sourceDir — see clusterRootGraphIr), so
        // the cluster box is the declared node, not the `cluster <env>`
        // fallback.
        const raw = mergeClusterRoot(await graphIr(cfg.projectDir, { ...opts, detail: 3 }), await clusterRootGraphIr(cfg.projectDir, opts));
        const logicalContext = await boundK8sContext(metaEnv ?? undefined);
        // #328: the same three derivation passes the estate branch above and
        // the entity branch below run, in the same order. Anchoring (#103) was
        // the one this route never had, and the history says why rather than
        // that anyone chose it: when #103 landed (257b0cc) the logical lens was
        // AWS-only, so a pass that emits k8s edges had nothing to give it. The
        // Kubernetes lens arrived three days later (b3ef188, #141/#74) without
        // touching server.ts at all, and #143 (ec5e444) then carried
        // `addK8sDeclaredEdges` into both logical branches but not this. No
        // commit message, comment or test ever recorded the omission.
        const base = addClusterAnchorEdges(await deriveGraphEdges(addK8sDeclaredEdges(raw)), logicalContext);
        // #379/#380/#382: name and box the Terraform cards before the lens
        // projects them, so its own boxes hold cards rather than block classes.
        const singleRun = applyMemberPasses(base, { detail: opts.detail });
        // #102: the lens follows the substrate — AWS nests region/VPC/subnet,
        // Azure nests resource group/VNet/subnet. `metaEnv` names the resource
        // group on Azure, which ARM never declares as a resource.
        // The kustomize lens probes relative to whatever base sourceLoc was
        // reported against — root-relative here, project-relative on the live
        // path — so hand it both (see projectKustomizeLogical's doc).
        const { ir: projected, byContainer, namespaceBoxes } = projectTopology(base, metaEnv ?? undefined, logicalContext, [await graphPath(cfg.projectDir, opts), cfg.projectDir]);
        // #234's free rider, the logical lens's half (pinhole#119): this route
        // never calls `markOperatorHome` on `base` (it returns before the
        // entity branch below would), so the box mark is derived straight from
        // `operatorHomes` — the same detector, not a second one.
        const { svg } = renderArchitecture(projected, byContainer, { groupMarks: operatorHomeBoxMarks(base, namespaceBoxes ?? {}), groupBadges: operatorHomeBoxBadges(base, namespaceBoxes ?? {}), ...(cardPrefixesOf(base) ? { cardPrefixes: cardPrefixesOf(base)! } : {}) });
        // `byContainer` rides along (behold#100): the nesting IS the projection's
        // primary output, and until now it was only observable by reading the
        // rendered SVG, which is not something an acceptance run can assert on.
        // The SPA ignores it and paints the svg as before.
        // #393 item 5 — see the estate branch's logical note.
        const tf = passNote(singleRun);
        const lensNote = notesFor("logical", projected, undefined, base.nodes.length);
        const logicalNote = [tf.note, lensNote].filter(Boolean).join(" · ");
        const logicalNoteShort = tf.note ? [tf.noteShort ?? tf.note, lensNote].filter(Boolean).join(" · ") : undefined;
        return c.json({ ir: projected, svg, byContainer, meta: { projectDir: cfg.projectDir, env: metaEnv, tier: opts.tier ?? null, target: opts.target ?? null, mode: "logical", ...(logicalNote ? { note: logicalNote } : {}), ...(logicalNoteShort && logicalNoteShort !== logicalNote ? { noteShort: logicalNoteShort } : {}) } });
      } else if (ownKindVia) {
        // #384: the served directory is itself a member of a kind that is not
        // chant — a bare Terraform directory, a choudoufu estate — so it is
        // read by that kind's own `via`, the same one `composeEstate` uses for
        // it inside an estate (#368). Cached like every other source read
        // (src/member-ir.ts), and none of the chant-shaped joins below run:
        // there is no `cluster/` build root, no carve manifest and no
        // kubeconfig behind a directory of `.tf` files, and #381 measured and
        // refused the one edge pass that would have had an opinion about it.
        ir = await memberIr(cfg.projectDir, opts, ownKindVia);
      } else {
        // The `cluster/` build root merges in (see the logical branch above).
        ir = mergeClusterRoot(await graphIr(cfg.projectDir, opts), await clusterRootGraphIr(cfg.projectDir, opts));
        // chant#2040: a manifest this project holds names the file a carved
        // entity was emitted into — the composed-estate path does the same
        // per member (src/estate.ts).
        ir = joinCarvedSources(ir, (await carveStatesFor(cfg.projectDir)).values(), cfg.projectDir).ir;
        // Entity graph below the ATTRIBUTES tier: hide cross-stack import
        // handles (value plumbing, not resources — see pruneImports). Component
        // graphs have no imports, so this only touches the infra view.
        if ((opts.detail ?? 2) < 3) ir = pruneImports(ir);
        // Kubernetes declared-attribute joins (#143) — selector / ingress
        // backend / scaleTargetRef. chant's IR carries no k8s edges at all, so
        // this is the k8s half's own edge source. First of the two since #166 —
        // see the estate branch above.
        ir = addK8sDeclaredEdges(ir);
        // Connect resources wired by a literal name/ARN value the symbolic-ref
        // graph misses: chant's derived edges, and value-match for a lexicon
        // chant has no catalog for (src/chant-edges.ts, behold#1030, behold#1227).
        ir = await deriveGraphEdges(ir);
        // #234's free rider — see the estate branch above.
        ir = markOperatorHome(ir);
        // Anchor a mixed-substrate estate (#103): the k8s half carries no
        // reference to the managed cluster it runs on, so without this it
        // renders as loose nodes beside the cloud graph rather than one estate.
        ir = addClusterAnchorEdges(ir, await boundK8sContext(metaEnv ?? undefined));
      }
      // #379/#380/#382: a Terraform estate chant read. The type moves into
      // `kind` so a card is titled and iconed by what it is, the roots become
      // the boxes, and the blocks that are settings rather than estate leave
      // the canvas at this detail. A no-op on every other estate.
      //
      // The estate branch above already ran them — it has to, because its
      // logical path returns before this line — so this is the single-project
      // half of the same one call per request.
      const run = multi ? estateRun : applyMemberPasses(ir, { detail: opts.detail });
      // #910: `?plan=1` reads the plan on every stock Terraform root through
      // chant and puts each card's plan facts on it (`attrs._plan`), which the
      // card's rows print. Opt-in: a plan refreshes every resource in a root.
      const planNote = url.searchParams.get("plan") === "1" && !components ? terraformPlanNote(await paintTerraformPlans(ir, multi)) : undefined;
      // COMPOSITES (level 1) on the SOURCE view too (#138): the overlay branch
      // below has joined the component DAG's dependsOn edges since #84, but a
      // source-only serve (no env) rendered the tier with no component edges at
      // all — same join, same honest zero when nothing maps.
      let srcCompositeEdgesAttached: number | undefined;
      if (!multi && !components && opts.detail === 1) {
        try {
          const dag = await componentGraphIr(cfg.projectDir, tierTargetOpts(opts));
          const counted = addCompositeDepsCounted(ir, dag);
          ir = counted.ir;
          srcCompositeEdgesAttached = counted.attached;
        } catch {
          srcCompositeEdgesAttached = 0;
        }
      }
      // #193: an empty base entity graph from a directory with no
      // chant.config.ts is the "you pointed behold at nothing" shape — a
      // structured error (rendered as the SPA's precondition card), never a
      // silent blank canvas. Guarded to the plain single-project entity graph:
      // components/logical emptiness has its own client handling (#182), a
      // lens can legitimately filter to nothing, and a chant.config.ts
      // project that declares no entities yet renders empty honestly.
      if (!multi && !components && !logical && !opts.lens && !ownKindVia && ir.nodes.length === 0 && !existsSync(join(cfg.projectDir, "chant.config.ts"))) {
        return c.json(noProjectError(cfg.projectDir), 404);
      }
      // Multi-estate (#31/M4): box each composed project's nodes via `groups.
      // byStack` (pinhole's composeStacks per-project grouping) — see
      // render.ts's doc comment for why this is an explicit opt-in rather than
      // auto-detected the way the component DAG's `byWave` is.
      const radial = new URL(c.req.url).searchParams.get("radial") === "1";
      // #393 C: `?collapse=1` — a member box over COLLAPSE_LIMIT cards is
      // drawn as one summary card carrying the box's own count sentence. The
      // COLLAPSED ir is what goes back, so the inspect pane, the edge count
      // and every note speak about the picture on screen and not about a
      // graph the reader cannot see. Off, and below the limit, nothing moves.
      const collapse = new URL(c.req.url).searchParams.get("collapse") === "1";
      let collapsedNote: string | undefined;
      // #396 finding 6: the notes below are about the ESTATE, and a shut box
      // hides what it references rather than changing it — so they read the
      // expanded IR and the collapse clause is added to them. See the same
      // move in /api/overlay's estate branch.
      // #402: the declared prediction on the source graph, when a traffic
      // level was given. The file is the only estate this route has, so there
      // is no live half and no delta here; both are `/api/overlay`'s. Before
      // the collapse, so the figure adds the estate's entities and not the one
      // card a shut box leaves behind. Read through the member cache under the
      // member's source stamp, so a reload that changed no file spawns nothing.
      const srcTraffic = components ? undefined : trafficFor(new URL(c.req.url).searchParams, userSettings);
      const srcBehaviour = srcTraffic
        ? attachDeclaredBehaviour(
            ir,
            await Promise.all(
              (multi ? estateMembers(cfg.projectDirs!) : [{ name: undefined, dir: cfg.projectDir, kind: memberKindOf(cfg.projectDir) ?? ("chant" as const) }]).map(
                async (m) => ({ name: m.name, prediction: await predictMember(m, undefined, srcTraffic, predictDeps) }),
              ),
            ),
          )
        : undefined;
      const expanded = ir;
      // #897: an estate's components, each member's DAG in its box, with the
      // lines between members read off the composed resources above.
      if (multi && components && (cfg.projectDirs?.length ?? 0) > 1) {
        const env = opts.env ?? cfg.env;
        const members = await Promise.all(
          estateMembers(cfg.projectDirs!).map(async (m): Promise<MemberComponents> => {
            // #997: a member chant records no component release for is one card, carrying its last apply from the run index.
            if (m.kind !== "chant") return { member: m.name, dag: { nodes: [memberRunsCard(m.kind)], edges: [], groups: {} } as unknown as GraphIR };
            try {
              let dag = await componentGraphIr(m.dir, tierTargetOpts(opts));
              // Each component's live status where the member can read it, as on a single project.
              if (env && dag.nodes.length) dag = await componentStatus(m.dir, env, opts).then((rows) => joinComponentStatus(dag, rows)).catch(() => dag);
              return { member: m.name, dag };
            } catch (err) {
              return { member: m.name, reason: err instanceof Error ? err.message.split("\n")[0]! : String(err) };
            }
          }),
        );
        const picture = estateComponents(members, ir);
        // #899: each component's last release, from its member's ledger. #997:
        // every member's, whatever its kind; a member chant writes no ledger
        // for answers none, and its one card takes its last apply and any run
        // since that did not pass from the run index instead.
        const { ir: released, released: count } = await withReleases(picture.ir, estateMembers(cfg.projectDirs!), env ?? undefined);
        const runs = await runIndexEntries();
        const { ir: indexed, applied: applies } = withMemberApplies(withRunsSince(released, runs).ir, runs, !!ciRuns);
        // behold#1010: each member card's local applies, from chant's Op run
        // ledger, on a served workspace whose chant names root_member.
        const local = await memberLocalApplyReads(servedWorkspace(), estateMembers(cfg.projectDirs!).filter((m) => m.kind !== "chant").map((m) => m.name));
        const { ir: applied, applied: localApplies } = withLocalApplies(indexed, local.byMember);
        picture.ir = applied;
        const note =
          [
            estateComponentsNote(picture, picture.ir.nodes.length),
            count ? `${count} of ${picture.ir.nodes.length} components have a release${env ? ` in ${env}` : ""}` : undefined,
            applies ? `${applies} ${applies === 1 ? "member has" : "members have"} an apply in the run index` : undefined,
            localApplies ? `${localApplies} ${localApplies === 1 ? "member has" : "members have"} a local apply in the ledger` : undefined,
            local.note,
          ]
            .filter(Boolean)
            .join(" · ") || undefined;
        const { svg } = renderGraph(picture.ir, { boxes: "byStack", groupBadges: boxBadges(picture.ir) });
        return c.json({
          ir: picture.ir,
          svg,
          meta: {
            projectDir: cfg.projectDir,
            env: env ?? null,
            ...(note ? { note } : {}),
            tier: opts.tier ?? null,
            target: opts.target ?? null,
            estate: cfg.projectDirs!.length,
            components: true,
            ...(env ? { mode: "component-status" } : {}),
          },
        });
      }
      // #877: cards of one kind in a box stack into one, and a card many
      // merely refer to carries the count instead of the lines. An estate's
      // default; `?alike=0` draws every card. behold#1058: the same call
      // `graphView` (src/graph-view.ts) makes for the CLI.
      if (multi) {
        const shaped = shapeEstate(ir, { collapse, alike: !components && new URL(c.req.url).searchParams.get("alike") !== "0" });
        ir = shaped.ir;
        collapsedNote = shaped.note;
        // behold#1080: chant's dangling and ambiguous references, drawn on what is left after the stacking.
        if (!components) ir = drawCatalog(ir);
      }
      // The count badges (#393 C) ride on every estate render, collapsed or
      // not: a box of 301 cards has to be able to say so at "fit".
      // behold#631: a chant repo's pull-request loop lays a fan-out wave out as one block per parent.
      const attributes = !components && opts.detail === 3;
      const { svg } = renderGraph(ir, multi ? { boxes: "byStack", groupBadges: boxBadges(ir), attributes } : { radial, attributes, ...(components && prLoopOf(cfg.projectDir) ? { childBlocks: true } : {}) });
      // #131: a level that renders empty, or as the level below, says which.
      // Multi-estate composition has its own shape and is left alone.
      const srcZoom: Zoom = components
        ? "components"
        : logical
          ? "logical"
          : opts.detail === 1
            ? "composites"
            : opts.detail === 3
              ? "attributes"
              : "resources";
      // #190: a lens the estate branch can't apply must say so — the multi
      // branch wins the if/else chain, so ?components=1 used to return the
      // plain composed entity graph as a silent 200 (no mode, no note): the
      // picker looked applied and wasn't. The SPA's statusbar renders it
      // (#131). #224 taught the estate the logical lens (it returns above,
      // with mode: "logical"), so this is down to `components` — which is a
      // chant projection of one project's own component DAG, not a pass over
      // the composed IR, and genuinely has nothing to run here.
      // #396 item 7a: "a composed estate" is a sentence about several members,
      // and most of what behold serves this way is one — `behold demo
      // terralith-4-adopt` is a single directory, and every estate the audit
      // ran on except the workbench is too. Telling a reader their estate is
      // composed, on the one screen that is already explaining itself, hands
      // them a shape their estate does not have.
      const composedEstate = (cfg.projectDirs?.length ?? 0) > 1;
      const estateLensNote =
        multi && components
          ? composedEstate
            ? "the components lens doesn't apply to a composed estate yet — showing the composed entity graph"
            : "the components lens doesn't apply to this estate yet — showing its entity graph"
          : undefined;
      // #322: the 5th `detail` argument, so `edgelessNote` can tell a real
      // edgeless project from one graphed below the tier that has its edges
      // (see /api/overlay's single-project branch, which already passed this)
      // — without it, example-k8s's `/api/graph` asserted "nothing in this
      // estate references anything else" at detail 2 while detail 3 has 2.
      // #384 / #393 item 5: the roots and what this zoom left out — see
      // `passNote` above, which the two logical branches call as well.
      const tf = passNote(run);
      // #393 item 1: whoever picks `components` on an estate is owed the reason
      // it is not a components picture, and is owed it FIRST — a Terraform
      // estate's roots note used to displace it entirely, so the picker looked
      // applied and wasn't. `estateLensNote` is undefined unless components was
      // actually asked for on a composed estate, so this reads as it did for
      // every other view.
      const cdNote = lexiconNote(expanded);
      // #396 finding 3: a zoom the served kind's read does not distinguish
      // renders the resources picture, and until now said nothing — three
      // picker rows, one image. One clause, through the same module every
      // other caption comes from.
      const sameNote = unchangedZoomNote(srcZoom, estateMembers(estateDirs()).map((m) => m.kind));
      const ownNote = [estateLensNote, tf.note, cdNote, sameNote, planNote, multi ? estateCatalogNote : undefined].filter(Boolean).join(" · ");
      // #554: notesFor counts the references to undeclared targets itself.
      // When it is not consulted (an estate, or a note above took its place),
      // the count is added here, read from the expanded IR like the rest.
      const danglingClause = (ownNote || multi) && srcZoom !== "components" && srcZoom !== "logical" ? danglingNote(expanded) : undefined;
      // behold#1058: joined by `viewNote` (src/graph-view.ts), which the CLI's view calls too.
      const { note: srcNote, noteShort: srcNoteShort } = viewNote({
        lens: estateLensNote,
        pass: tf,
        lexicon: cdNote,
        sameZoom: sameNote,
        plan: [planNote, multi ? estateCatalogNote : undefined].filter(Boolean).join(" · ") || undefined,
        dangling: danglingClause,
        shaped: collapsedNote,
        ...(multi ? {} : { fallback: () => notesFor(srcZoom, expanded, srcCompositeEdgesAttached, undefined, opts.detail ?? 2, cdNote) }),
      });
      return c.json({
        ir,
        svg,
        meta: {
          projectDir: cfg.projectDir,
          env: metaEnv,
          ...(srcBehaviour ? { behaviour: srcBehaviour } : {}),
          ...(srcNote ? { note: srcNote } : {}),
          // #393 item 7: the strip's form of the same note, when there is a
          // shorter true one. Absent means "the note fits" — the SPA shows
          // `note` then.
          ...(srcNoteShort ? { noteShort: srcNoteShort } : {}),
          // The picked tier/target (M2, #54), echoed back so the SPA can keep
          // its header's axes display in sync with what it's actually looking
          // at, not just the launch-time value. null when neither was picked.
          tier: opts.tier ?? null,
          target: opts.target ?? null,
          ...(multi ? { estate: cfg.projectDirs!.length } : {}),
          // behold#1080: the key rows for the joined, dangling and ambiguous marks this picture has.
          ...(multi && !components && catalogLegend(ir).length ? { catalogLegend: catalogLegend(ir) } : {}),
          ...(!multi && components ? { components: true } : {}),
          // behold#631: a repo whose CI runs chant's pull-request loop: the facets its wave boxes and marks are drawn from.
          ...((): { chantPr?: ReturnType<typeof chantPrFacets> } => {
            if (multi || !components) return {};
            const f = chantPrFacets(cfg.projectDir, ir, toolOfBinary(configKeys(chantConfigPath(cfg.projectDir)).binary));
            if (f) chantNeeds.set(cfg.projectDir, { needs: f.needs, waves: f.waves });
            return f ? { chantPr: f } : {};
          })(),
          ...(mode ? { mode } : {}),
        },
      });
    } catch (err) {
      return errorResponse(c, opts, err);
    }
  });

  // CI projection facet (M1.2, #58): loomster's GitLab CI is the SAME
  // component DAG projected — waves = stages, components = jobs, `dependsOn` =
  // `needs:`. Read-only, derived from `chant build --components --generate
  // gitlab`, keyed by component name — the same join key as the component DAG
  // (#56) and live status (#57) — so the SPA hangs it off whichever node the
  // user clicks. The whole pipeline is small (well under the CLI's 64KB
  // pipe-truncation limit), so fetch it once rather than shelling out per node.
  app.get("/api/ci", async (c) => {
    const opts = optsFromQuery(new URL(c.req.url), await tiersFor(), cfg.projectDir);
    const env = opts.env ?? cfg.env;
    // Which forge, if any — behold asked for `gitlab` unconditionally, which is
    // wrong two ways. A project declaring no forge lexicon has no pipeline to
    // generate, and chant said so with `Lexicon "gitlab" does not support
    // generate mode` — a 500 per lens for a facet that does not apply, and one
    // `errorResponse` then re-attributed to the picked tier, so a
    // KubeMicroVM estate reported "chant couldn't evaluate the prod-ha tier"
    // about a CI pipeline it never had. A project on GitHub got asked for
    // GitLab, which is the same bug where a pipeline does exist.
    const { lexicons } = await detectProject(cfg.projectDir);
    const forge = ciForgeFor(lexicons);
    // Absent, not failed. The SPA reads `j.jobs || []` and omits the CI section
    // when it is empty, which is exactly right for a project without a forge —
    // so this is the answer it already knows how to render, arrived at without
    // a subprocess or an error.
    if (!forge) return c.json({ stages: [], jobs: [], forge: null });
    try {
      const { stages, jobs } = await ciPipeline(
        cfg.projectDir,
        { ...tierTargetOpts(opts), ...(env ? { env } : {}) },
        forge,
      );
      return c.json({ stages, jobs, forge });
    } catch (err) {
      return errorResponse(c, opts, err);
    }
  });

  // Trigger GitHub Actions and follow the run (#164, the second slice of #61).
  // Delegation, not credentials: the dispatch and every poll run through the
  // OPERATOR'S own `gh` login — behold refuses honestly when gh is missing or
  // unauthenticated, before anything is attempted. The dispatched workflow is
  // chosen by job-id overlap with the generated pipeline and must declare
  // workflow_dispatch; the follow polls `gh run view --json` (structured — no
  // log guessing, unlike the local runner's classifier) and renders on the
  // dial exactly like #163's local pipeline.
  app.post("/api/ci/dispatch", async (c) => {
    // The env decides everything below: which pipeline chant generates (its
    // job run-lines freeze the env in, chant#2046), which committed workflow
    // runs it, and whether the member's chant.config.ts designated one. Since chant 0.54.0
    // the generated workflow is named for its env, so the picker can see it.
    const env = new URL(c.req.url).searchParams.get("env") ?? cfg.env;
    const designated = await executorFor(env);
    if (designated && "invalid" in designated) return c.json({ error: designated.invalid, code: "executor-forge", remedy: "Fix the environment's executor in chant.config.ts." }, 400);
    if (designated && designated.forge !== "github") {
      return c.json({ error: executorStatus(env!, designated).reason, code: "executor-forge" }, 400);
    }
    const ready = await ghReady();
    if (!ready.ok) return c.json({ error: ready.reason }, 400);
    const pipeline = await ciPipeline(cfg.projectDir, env ? { env } : {}, "github").catch(() => undefined);
    if (!pipeline || pipeline.jobs.length === 0) {
      return c.json({ error: "no generated GitHub pipeline — `chant build --components --generate github` produced no jobs" }, 400);
    }
    const resolved = resolveWorkflow(cfg.projectDir, pipeline, designated?.workflow);
    if ("reason" in resolved) return c.json({ error: resolved.reason, ...(designated ? { code: "executor-forge" } : {}) }, 400);
    const workflow = resolved.workflow;
    // The ref the run builds: the project's current branch. Detached/unreadable
    // falls back to the default-branch convention rather than failing the
    // gesture over a rev-parse.
    const ref = await execFileP("git", ["-C", cfg.projectDir, "branch", "--show-current"])
      .then((out) => out.trim() || "main")
      .catch(() => "main");
    // #165 §6: persist the adopted run id, so a behold restarted mid-deploy
    // still has a reader (`gh run view <id>` — re-adopted at boot or via
    // POST /api/ci/readopt), and record the follow's honest verdict —
    // ok/failed from GitHub's own conclusion, lost when the stream died.
    const base = { projectDir: cfg.projectDir, ...(env ? { env } : {}), workflow: workflow.file, ref, dispatchedAt: new Date().toISOString() };
    let adoptedId: number | undefined;
    const started = runner.track(`GitHub Actions ${workflow.file}`, (io) =>
      dispatchAndFollow(workflow, pipeline, ref, {
        ...followLimits(),
        onLine: io.line,
        onProgress: io.progress,
        onAdopted: ({ runId, url }) => {
          adoptedId = runId;
          saveDispatchedRun({ ...base, runId, ...(url ? { url } : {}) });
        },
        onConcluded: ({ verdict }) => {
          if (adoptedId !== undefined) concludeDispatchedRun(cfg.projectDir, adoptedId, verdict);
        },
      }),
    );
    if (!started) return c.json({ error: `busy — ${runner.running} is running` }, 409);
    return c.json({ started: true, workflow: workflow.file, ref, jobs: pipeline.jobs.length, ...(env ? { env } : {}), designated: Boolean(designated) });
  });

  // The persisted dispatched-run record (#165 §6) — what a restarted behold
  // knows about the last run it triggered. Read-only; `gh run view <id>` is
  // the live truth and the SSE dial is the live paint; this answers "was
  // there a run, and did the follow conclude" even when neither is up.
  app.get("/api/ci/run", (c) => {
    const run = readDispatchedRun(cfg.projectDir);
    return c.json({ run: run ?? null });
  });

  // Re-adopt the persisted, unconcluded run (#165 §6): start following it by
  // its saved id, painting the dial exactly like the original dispatch. The
  // boot path does this automatically; the route is the explicit gesture for
  // a follow that was lost mid-session (deadline, dead gh since recovered).
  app.post("/api/ci/readopt", async (c) => {
    const result = await readoptDispatchedRun(cfg, runner);
    if (result.outcome === "none") return c.json({ error: "no unconcluded dispatched run is persisted for this project" }, 404);
    if (result.outcome === "refused") return c.json({ error: result.reason, run: result.run }, 409);
    return c.json({ readopted: true, runId: result.run.runId, workflow: result.run.workflow });
  });

  // Resources facet (#59 unify): a best-effort, honest slice of the DoD's
  // "its stack, and its resources" clause — see docs/roadmap/m1-cli-notes.md
  // Q2/Q3 for the fuller writeup of what this does and doesn't cover.
  //
  // What it does NOT do: return the literal CFN stack (name/ARN/status).
  // `chant graph --format ir`'s `groups.byStack` reads like exactly that —
  // its own doc comment calls it "stackName -> nodeIds" — but verified live
  // against loomster/Floci (chant 0.18.28) it groups by *lexicon*
  // (`{ aws: [...], docker: [...] }`), not by CloudFormation stack; chant's
  // own comment marks true per-stack grouping as future work ("a stack is a
  // lexicon partition today; #513 phase 2 regroups by nested child-project").
  // Reconstructing the CFN stack name ourselves from Q2's naming formula
  // (`<ownership.stack>-<env>-<instance>-<component>`) was considered and
  // rejected: componentStatus() deliberately avoids exactly this
  // (src/chant.ts), and shelling `aws cloudformation describe-stack-resources`
  // directly would break "behold has zero per-substrate logic".
  //
  // What it DOES do: the entity graph (source, or `chant graph --live
  // --overlay` — the same call `/api/overlay` already makes — with `env` set)
  // carries each resource's declaring file in `sourceLoc.file` (e.g.
  // "src/loom-agents/agents.ts"). loomster follows a one-directory-per-
  // component convention — the same one `chant.ts`'s `graphPath()` already
  // leans on ("prefer a src/ subdir") — so grouping resources by their
  // top-level `src/<dir>/` segment recovers exactly the per-component
  // resource set, with no AWS shell-out and no stack-name reconstruction.
  // It's a convention match, not a chant-native fact — a project that
  // doesn't lay out one top-level dir per component would get nothing back.
  //
  // UPDATE (M4): the multi-stack `describeResources` gap the paragraph above
  // used to describe is fixed. Earlier the aws lexicon's `describeResources`
  // queried CFN for one stack literally named after the env ("local"), which
  // doesn't exist on loomster's one-stack-per-component layout, so every
  // resource classified `accent` (pending/unmatched) despite being live.
  // chant 0.18.31 fixed this alongside #821 (the same release this facet's
  // `--live --overlay` call now gets the real source-anchored overlay from) —
  // verified against loomster/Floci: `chant graph src --live --overlay --env
  // local --format ir` now returns 132 nodes / 65 edges, most `good`
  // (managed) with real `physicalId` values (e.g. a live IAM role's actual
  // name), not all `accent`. So this facet's `physicalId`/`ownership` fields
  // #234's last remainder — the cross-environment half of "is prod running
  // what staging tested". Ledger-only (`chant components status <env>
  // --compare-to <other> --json`, no --live, no cloud call): the question is
  // about what was RECORDED deploying; the per-env drift overlay answers
  // what's running. `same` is decided on the comparable identity
  // (inputDigest ?? digest — a pinned helm deploy's bytes legitimately
  // differ per cluster), and `comparedOn` says so when the input side spoke.
  app.get("/api/components/compare", async (c) => {
    const url = new URL(c.req.url);
    const env = url.searchParams.get("env");
    const to = url.searchParams.get("to");
    if (!env || !to) return c.json({ error: "both ?env= and ?to= are required" }, 400);
    if (env === to) return c.json({ error: "comparing an environment with itself says nothing" }, 400);
    try {
      const { comparisons } = await compareEnvs(cfg.projectDir, env, to);
      return c.json({ env, to, comparisons });
    } catch (err) {
      return errorResponse(c, optsFromQuery(url, await tiersFor(), cfg.projectDir), err);
    }
  });

  // are live today, not just wired for a future fix.
  app.get("/api/resources", async (c) => {
    const opts = optsFromQuery(new URL(c.req.url), await tiersFor(), cfg.projectDir);
    const env = opts.env ?? cfg.env;
    // #393 item 3: this facet is a chant-project convention match — it groups
    // the entity graph by the `src/<component>/` directory each node was
    // declared in — and every step of it (`chant graph --live --overlay`,
    // `knownComponents`) is a chant shell-out against the primary. A primary
    // that is a member of another kind has no chant to ask: a choudoufu estate
    // answered `No lexicon detected` and this route 500'd on every boot the
    // SPA spent in components mode, which was every boot (item 1). There is
    // nothing to spawn and nothing to say, so it says nothing — the same
    // `{ byComponent: {} }` carve mode returns, and the same shape the SPA's
    // `loadResources` already treats as "this project has no resource facet".
    // #571: a terragucci repo's components are its roots, so a component's
    // resources are the cards its root holds — joined on `attrs.root`, the
    // root the component's `terraform-apply` step names.
    const tgDecl = servedTerragucciComponents();
    if (tgDecl) return c.json({ byComponent: await terragucciResources(tgDecl, opts) });
    const kind = memberKindOf(cfg.projectDir);
    if (kind && kind !== "chant") return c.json({ byComponent: {} });
    try {
      const [ir, known] = await Promise.all([
        graphIr(
          cfg.projectDir,
          env ? { live: true, overlay: true, env, ...tierTargetOpts(opts) } : tierTargetOpts(opts),
        ),
        knownComponents(cfg.projectDir, opts),
      ]);
      return c.json({ byComponent: resourcesByComponent(ir, known) });
    } catch (err) {
      return errorResponse(c, opts, err);
    }
  });

  // Reconcile facet (M2, #54 — the dial's middle step): the pending change set
  // for the selected target, summarized per component. Read-only, and never
  // behold's basis for a mutation — that's chant Ops, M3. `chant lifecycle plan
  // <env> --live --json` is chant's own typed create/update/delete/adopt/noop
  // classification (src/chant.ts `lifecyclePlan`); this route correlates each
  // entry to a component (src/reconcile.ts `summarizePlan`, the same
  // source-location key #59's `/api/resources` uses — src/resources.ts
  // `resourcesByComponent`) and counts. The entity graph fetched for that
  // correlation mirrors `/api/resources`'s own call shape (`live:true,
  // overlay:true`) so both facets see the same source-location map.
  //
  // chant#1665 (#284) adds severity to that count without adding a bucket: an
  // `update` carrying `disruption: "replace"` is still one pending change, and
  // `summarizePlan` re-cuts the same pending set by level so the dial's badge
  // and rows can say which of the N rebuild the resource. Zeros against a
  // chant that doesn't classify — the route's shape is otherwise unchanged.
  app.get("/api/reconcile", async (c) => {
    const opts = optsFromQuery(new URL(c.req.url), await tiersFor(), cfg.projectDir);
    const env = opts.env ?? cfg.env;
    if (!env) {
      return c.json({ error: "reconcile needs an environment — pick one, or start behold with --env <name>" }, 400);
    }
    try {
      const [plan, ir, known] = await Promise.all([
        lifecyclePlan(cfg.projectDir, env, opts),
        graphIr(cfg.projectDir, { live: true, overlay: true, env, ...tierTargetOpts(opts) }),
        knownComponents(cfg.projectDir, opts),
      ]);
      return c.json(summarizePlan(plan, resourcesByComponent(ir, known), nonResourceEntities(ir)));
    } catch (err) {
      return errorResponse(c, opts, err);
    }
  });

  /**
   * #404: the attribute drift half of a choudoufu member, per member.
   *
   * OPT-IN. `plan` refreshes every resource in the estate, a read per resource
   * against the account, where the ownership half costs the tagging index. So
   * an ordinary overlay read never plans; `?plan=1` does. Since #924 the plan
   * is not read here: the re-check's member read takes ownership and the plan
   * from one chant read (src/choudoufu-chant-read.ts, `opts.plan` through
   * `readChoudoufuLive`) and caches the change set under the member's source
   * stamp. This serves what that read cached, for the re-check itself and for
   * every ordinary reload after it while the source has not moved. `read` is
   * false only when no member has a change set, which is what lets the SPA
   * tell "not looked" from "looked, nothing drifted".
   *
   * A member whose plan was not read (no credentials, a provider error, a
   * chant below the floor) has none: its ownership overlay stands, and a
   * failed second opinion must not blank the first one.
   */
  /** #924: why a re-check read no plan, per choudoufu member that read none
   * (chant's own note, or the floor), or undefined when every member did. */
  const planNotes = (dirs: string[]): string | undefined => {
    const notes = estateMembers(dirs)
      .filter((m) => m.kind === "choudoufu")
      .flatMap((m) => {
        const a = choudoufuPlanAnswer(m.dir);
        return a && a.answered !== "live+plan" ? [`${m.name}: ${a.note ?? "the plan was not read"}`] : [];
      });
    return notes.length ? notes.join("; ") : undefined;
  };
  const choudoufuPlanDrift = (dirs: string[]): { read: boolean; byDir: Map<string, { name: string; drift: Map<string, PlanResourceDrift> }> } => {
    // Keyed by DIRECTORY, not by member name: a member's name is derived from
    // its path, so a call scoped to one member (the single-node diff route)
    // and a call over the whole estate must agree on the key.
    const byDir = new Map<string, { name: string; drift: Map<string, PlanResourceDrift> }>();
    let read = false;
    for (const m of estateMembers(dirs).filter((m) => m.kind === "choudoufu")) {
      const hit = cachedChoudoufuPlan(resolve(m.dir), memberSourceStamp(m.dir));
      if (!hit) continue;
      read = true;
      byDir.set(m.dir, { name: m.name, drift: hit });
    }
    return { read, byDir };
  };

  // Live / overlay — the drift-coloured graph (chant #821, shipped in chant
  // 0.18.31). `chant graph --live --overlay` defaults to the source-anchored
  // overlay: declared edges (the cross-substrate topology) kept, live status
  // joined per node (managed/foreign/pending). Needs cloud creds + an
  // environment. This is the ENTITY-level live view (one node per resource) —
  // distinct from the M1–M3 component view (`/api/graph?components=1`, one
  // node per component). The SPA's load() routes here whenever an env is
  // picked and components mode is off (web/app.js).
  app.get("/api/overlay", async (c) => {
    // Env comes from the picker (`?env=`), falling back to the launch `--env`.
    // Either lets the overlay run without a restart; neither is a 400.
    const tiers = await tiersFor();
    const query = optsFromQuery(new URL(c.req.url), tiers, cfg.projectDir);
    const env = query.env ?? cfg.env;
    if (!env) {
      return c.json({ error: "overlay needs an environment — pick one, or start behold with --env <name>" }, 400);
    }
    if (!cfg.yodelLive && servesSqlYodeler(cfg.projectDirs ?? [cfg.projectDir])) return c.json(yodelLiveRefusal(env), 409);
    const logical = new URL(c.req.url).searchParams.get("logical") === "1";
    // #261: hoisted so both the estate and single-project branches below share
    // one reading of the flag — the estate branch used to re-derive it inline
    // and the single-project branch didn't read it until after its `graphIr`
    // call had already gone out at the wrong detail.
    const runtime = new URL(c.req.url).searchParams.get("runtime") === "1";
    // #393 item 8: whose words the legend, the statusbar counts and the Model
    // tab's drift block speak — derived from what the served members ARE, once
    // per read, and carried on the meta beside the counts the SPA computes off
    // the IR. The colours are unchanged; only the naming is. A mixed estate
    // keeps chant's words and says why (src/status-vocabulary.ts).
    const vocabulary = statusVocabulary(estateMembers(estateDirs()).map((m) => m.kind));
    try {
      // #189: the estate-wide overlay. The single-project pipeline below only
      // ever observed the primary, so an N-project estate was coloured 1/N —
      // the pitch ("your whole estate, coloured by drift") minus the estate.
      // Overlay each project concurrently and compose: a project whose live
      // observe fails degrades to its source graph painted unobserved (#1089
      // tri-state — never silently dropped, never blanking the estate), and
      // the note reports coverage. The first slice skipped the single-project
      // extras; #224 brought the runtime tier and the logical lens across (the
      // helm artifact join and the cluster-root merge are still primary-only —
      // both are per-project reads, not passes over the composed IR).
      if (cfg.projectDirs) {
        // The logical lens needs the rich attrs, exactly as on the
        // single-project path below (`logical ? { detail: 3 }`). The runtime
        // tier needs them too (#261): its whole subject is the Flux
        // sourceRef/dependsOn reconcile-ordering edges `addK8sDeclaredEdges`
        // derives below from `spec`, and chant only carries `spec` at detail
        // 3 — an unqualified `?runtime=1` used to compose at chant's default
        // detail 2, where the derivation had nothing to read and the view
        // rendered edgeless.
        const detail = logical || runtime ? 3 : query.detail;
        // #404: the second signal on a bound choudoufu card, opt-in.
        // #396 finding 6: it is also what says this read means to observe
        // again — "Re-check live with plan" re-checks BOTH halves of the
        // answer, so the ownership read behind it is fresh too. Every other
        // overlay read, `?collapse=1` among them, is served the document each
        // member was last read as (src/overlay-ir.ts).
        const planWanted = new URL(c.req.url).searchParams.get("plan") === "1";
        // #422: the picture arrives in pieces, opt-in.
        //
        // Opt-in, and never the default, because `/api/overlay` is a CONTRACT:
        // AGENTS.md ("Driving a running behold") names it as the live entity overlay, an agent
        // GETs it expecting the account's answer, and `src/export.ts` captures
        // whatever it returns into a static bundle. A route that answered with
        // members it had not read yet would hand an agent a half-picture it had
        // no way to know was half, and would freeze a bundle with members
        // permanently marked still-reading. So the blocking answer stays
        // exactly what it was, and `?progressive=1` is the SPA's own path.
        //
        // What it does: compose the estate from every member's SOURCE, mark it
        // pending, answer at once — then keep reading, and broadcast each
        // member as its own live read settles. No live result is cached to
        // build the first picture and none is reused; a pending member becomes
        // a real one only when its own read completes.
        if (new URL(c.req.url).searchParams.get("progressive") === "1") {
          const readOpts = { ...tierTargetOpts(query), detail, env, ...(planWanted ? { plan: true } : {}) };
          const pending = await composeEstatePending(cfg.projectDirs, readOpts);
          // The live pass runs past this response on purpose. It is the same
          // read the blocking branch does — one per member, under the same
          // budget — so a progressive load costs the estate no extra spawn.
          void composeEstateOverlay(cfg.projectDirs, readOpts, reclassifyOverlay, {
            fresh: planWanted,
            onMember: ({ name, ir: memberIrDoc, unobserved }) => {
              broadcaster.emit("member", JSON.stringify({
                member: name,
                ...(unobserved ? { unobserved } : {}),
                // Only what the client needs to recolour in place: the node set
                // is already on screen, so this is id -> status and nothing more.
                statuses: Object.fromEntries(
                  memberIrDoc.nodes.map((n) => [`${name}/${n.id}`, (n.attrs as { _status?: string })?._status ?? "neutral"]),
                ),
                // A choudoufu card's marker-vs-derived mark rides the same frame,
                // only for the cards that carry one.
                ...(() => {
                  const ids = memberIrDoc.nodes.flatMap((n) => {
                    const i = (n.attrs as { _identity?: unknown })?._identity;
                    return i ? [[`${name}/${n.id}`, i] as const] : [];
                  });
                  return ids.length ? { identities: Object.fromEntries(ids) } : {};
                })(),
              }));
            },
          }).catch((err) => broadcaster.emit("member", JSON.stringify({ error: err instanceof Error ? err.message.split("\n")[0] : String(err) })));
          const { svg } = renderGraph(pending, { boxes: "byStack", groupBadges: boxBadges(pending) });
          return c.json({
            ir: pending,
            svg,
            meta: {
              projectDir: cfg.projectDir,
              env,
              mode: "progressive",
              // Which members the picture is still waiting on, so a client can
              // say so without inferring it from the attrs.
              pending: estateMemberNames(cfg.projectDirs),
            },
          });
        }
        // #402: the level both halves are predicted at, or none. The blocking
        // read only: the progressive branch above answers before any live read
        // has settled, and a figure about the account belongs with the picture
        // of the account.
        const traffic = trafficFor(new URL(c.req.url).searchParams, userSettings);
        const est = await composeEstateOverlay(cfg.projectDirs, { ...tierTargetOpts(query), detail, env, ...(traffic ? { traffic } : {}), ...(planWanted ? { plan: true } : {}) }, reclassifyOverlay, { fresh: planWanted });
        if (est.dropped.length === est.total) {
          return c.json({ error: `no project in the estate could be graphed — ${est.dropped.map((d) => `${d.name}: ${d.reason}`).join("; ")}` }, 500);
        }
        // The runtime tier (#86) on an estate (#224): the same two calls the
        // single-project branch below makes. `attachRuntimeContainment` reads
        // each node's `runtimeOwner` (chant#1180) and nests it under its
        // declared owner — composition keeps that intact because
        // `namespaceRuntimeOwners` (src/estate.ts) re-points the field at the
        // owner's composed id first. Without `?runtime=1` the children are
        // pruned as before: a tier you cannot dial away is not a tier.
        //
        // `est.ir` is pinhole's `GraphIR` (composeStacks' return) — the same
        // IR chant's type describes, minus the index signature on `groups`
        // that these passes read through, so it is named as chant's here.
        const composed = est.ir as GraphIR;
        let ir = runtimeTier(composed, runtime);
        if ((detail ?? 2) < 3) ir = pruneImports(ir);
        // Same passes, in the same order, as /api/graph's estate branch (#188,
        // #166) — the k8s half's only edge source, and the cross-stack joins the
        // estate exists for. Both paths derive identically: a live overlay adds
        // colour, never a different topology.
        ir = addK8sDeclaredEdges(ir);
        ir = await deriveGraphEdges(ir);
        ir = addEstateMemberEdges(ir, estateMembers(cfg.projectDirs));
        ir = addChoudoufuReferenceEdges(ir);
        // #234's free rider — see /api/graph's estate branch.
        ir = markOperatorHome(ir);
        const boundContext = await boundK8sContext(env);
        ir = addClusterAnchorEdges(ir, boundContext);
        // #379/#380/#382 — the same three, in the same order, as /api/graph's
        // estate branch. A live overlay adds colour, never a different picture.
        applyMemberPasses(ir, { detail });
        // #404: the second signal on a bound choudoufu card. After the paint
        // passes, because it reads `_status` (only a BOUND card can carry
        // attribute drift) and only ever adds `_planDrift` beside it — the
        // ownership verdict stays the card's colour. `planWanted` is read
        // above, where it also decides whether the ownership half re-observes.
        const drift = choudoufuPlanDrift(cfg.projectDirs);
        let driftedCards = 0;
        for (const e of drift.byDir.values()) driftedCards += paintPlanDrift(ir, e.drift, e.name);
        // behold#995: members coloured from chant's drift record, through the one
        // (status, read) table. On every overlay the members with no live half of
        // their own (a Terraform root, a Pulumi stack); with `?drift=1` every kind
        // `workspace drift` reads. Only on a declared workspace whose chant has it.
        const driftWs = servedWorkspace();
        const driftRecord =
          driftWs && meetsFloor(driftWs.chant, DRIFT_RECORD_CHANT_FLOOR)
            ? await paintWorkspaceDrift(
                ir,
                driftWs,
                { env, plan: planWanted, kinds: new URL(c.req.url).searchParams.get("drift") === "1" ? DRIFT_KINDS : DRIFT_DEFAULT_KINDS },
                { reader: rootReader(driftWs.root), blockGraph: (m) => memberBlockGraph(m, driftWs.root) },
              )
            : undefined;
        const coverNote =
          est.unobserved.length || est.dropped.length
            ? `live observe covered ${est.observed} of ${est.total} projects — ` +
              [
                ...est.unobserved.map((u) => `${u.name}: ${u.reason} (painted unobserved)`),
                ...est.dropped.map((d) => `${d.name}: dropped (${d.reason})`),
              ].join("; ")
            : undefined;
        // The logical lens over the composed, drift-coloured IR (#224) — same
        // projection and same render path as the single-project branch below,
        // so each surviving card keeps its overlay colour inside its namespace
        // box. See /api/graph's estate branch for why the composed ids are
        // safe here and estateSourceRoots for the env/binding choice.
        if (logical) {
          const logicalBefore = ir.nodes.length;
          const { ir: projected, byContainer: joined, namespaceBoxes } = projectTopology(ir, env, boundContext, await estateSourceRoots(query));
          const byContainer = simplifiedEstateNesting(joined, ir, namespaceBoxes);
          // #234's free rider, the logical lens's half (pinhole#119) — see
          // /api/graph's estate branch.
          const { svg } = renderArchitecture(projected, byContainer, { groupMarks: operatorHomeBoxMarks(ir, namespaceBoxes ?? {}), groupBadges: operatorHomeBoxBadges(ir, namespaceBoxes ?? {}), ...(cardPrefixesOf(ir) ? { cardPrefixes: cardPrefixesOf(ir)! } : {}) });
          const note = [
            notesFor("logical", projected, undefined, logicalBefore),
            coverNote,
            namespaceJoinNote(est.joined),
            namespaceMismatchNote(withoutJoinedMembers(projected.nodes, est.joined)),
          ]
            .filter(Boolean)
            .join(" · ");
          return c.json({
            ir: projected,
            svg,
            byContainer,
            meta: { projectDir: cfg.projectDir, env, mode: "logical", estate: est.total, vocabulary, ...(note ? { note } : {}) },
          });
        }
        // One box per node: pinhole's `layoutIr` parents a node to a single
        // group (concept.d.ts), so the runtime tier trades the per-project
        // boundary boxes for the owner-containment ones it was asked for —
        // the same boxes the single-project runtime view draws, which is the
        // point of asking for the tier. Every other estate view keeps
        // `byStack`.
        // #398: the behaviour block, from each member's own nodes or, when a
        // member painted none, from the report document at its root. Before
        // the collapse below, so the sums add the estate's real entities
        // rather than the one card a collapsed box leaves behind, and after
        // every edge/paint pass, so nothing downstream can invent a figure.
        // The overlay only: `/api/graph` is the source graph and a prediction
        // about a live account has no business on it (src/behaviour.ts).
        // #402: with a traffic level, each member is predicted on both sides.
        // A choudoufu member's live side is painted first, so the pass below
        // reads it through the channel it already prefers; the declared side
        // and the delta go on after, over validated blocks.
        const predicted = traffic
          ? await Promise.all(
              estateMembers(cfg.projectDirs).map(async (m) => ({ m, prediction: await predictMember(m, env, traffic, predictDeps, planWanted) })),
            )
          : [];
        const paintNotes: string[] = [];
        for (const { m, prediction } of predicted) {
          if (prediction.live) est.memberMeta[m.name] = paintLive(ir, m.name, prediction.live, paintNotes);
        }
        // With a traffic level the report documents are not read at all: a
        // member whose prediction failed says so in the diagnostics, and a
        // fixture's figures standing in for it would read as the account's.
        const attached = attachBehaviour(
          ir,
          estateMembers(cfg.projectDirs).map((m): BehaviourMember => ({ name: m.name, dir: m.dir, meta: est.memberMeta[m.name] })),
          env,
          ...(traffic ? [(): undefined => undefined] : []),
        );
        const behaviour = traffic
          ? attachBehaviourDelta(
              ir,
              predicted.map(({ m, prediction }): DeltaMember => ({ name: m.name, liveMeta: est.memberMeta[m.name], prediction })),
              paintNotes.length ? { ...attached, diagnostics: [...(attached.diagnostics ?? []), ...paintNotes] } : attached,
            )
          : attached;
        // #393 C: the same collapse lens and the same count badges the source
        // graph carries — one flag, both routes, or the palette command would
        // undo itself the moment an env was picked.
        const collapsed = new URL(c.req.url).searchParams.get("collapse") === "1" && !runtime ? collapseBoxes(ir) : undefined;
        // #396 finding 6: the notes are written about the ESTATE, and a shut
        // box does not change what the estate references — it hides it. Read
        // off the expanded IR, so the collapsed picture carries the line the
        // expanded one had plus the collapse clause. Before this, collapsing
        // `terralith-4` (301 cards and 266 real edges, drawn as one card and
        // none) brought back #393's retired "no edges at this detail —
        // sourceRef/dependsOn …", which was false about the estate and about
        // the tier both.
        const expanded = ir;
        if (collapsed) ir = collapsed.ir;
        // #877: the same stacking the source graph does, by default.
        const stacked = new URL(c.req.url).searchParams.get("alike") !== "0" && !runtime ? stackAlike(ir) : undefined;
        if (stacked) ir = stacked.ir;
        const { svg } = renderGraph(ir, runtime ? { boxes: "byContainer" } : { boxes: "byStack", groupBadges: boxBadges(ir), attributes: detail === 3 });
        // #221: the join line says which members were read where the ESTATE
        // says they run; #192's note then speaks only for the members the join
        // did not reach — for the joined ones the read no longer looked in
        // "default", so the sentence would be false.
        // #322: the same zoom/detail-aware note the single-project overlay
        // branch below already gives (`zoom` there) — before this, an estate
        // overlay said nothing at all outside the runtime tier, so a
        // three-member GitOps estate could open on 0 of 5 edges with no line
        // saying why (a wrong-tier detail cliff, not an edgeless estate).
        const zoom: Zoom = runtime ? "runtime" : detail === 1 ? "composites" : detail === 3 ? "attributes" : "resources";
        const note = [
          coverNote,
          namespaceJoinNote(est.joined),
          namespaceMismatchNote(withoutJoinedMembers(expanded.nodes, est.joined)),
          // #393 item 1: the same substitution /api/graph's estate branch
          // makes — with chant's terraform lexicon absent a choudoufu estate
          // has no reader for its own references, and the note says that
          // rather than asserting there are none.
          notesFor(
            zoom,
            expanded,
            undefined,
            undefined,
            detail ?? 2,
            expanded.edges.length === 0 && cfg.projectDirs.some((d) => memberKindOf(d) === "choudoufu") ? choudoufuLexiconNote() : undefined,
          ),
          // #396 finding 3 — the same clause the source graph carries.
          unchangedZoomNote(zoom, estateMembers(cfg.projectDirs).map((m) => m.kind)),
          collapsed ? collapseNote(collapsed.collapsed) : undefined,
          stacked ? stackNote(stacked) : undefined,
        ]
          .filter(Boolean)
          .join(" · ");
        return c.json({
          ir,
          svg,
          meta: {
            projectDir: cfg.projectDir,
            env,
            mode: "overlay",
            estate: est.total,
            vocabulary,
            behaviour,
            // #404: "not looked" and "looked, nothing drifted" are different
            // answers and the SPA must be able to tell them apart — a legend
            // that says nothing where a plan was never read is honest; one
            // that says `0 drifted` there is a claim behold did not earn.
            // The figure is CARDS marked, which is what the legend counts.
            drift: { ...(drift.read ? { read: true, drifted: driftedCards } : { read: false }), ...(planWanted && planNotes(cfg.projectDirs) ? { note: planNotes(cfg.projectDirs) } : {}) },
            // behold#995: what each member's drift record painted, and what it could not place.
            ...(driftRecord ? { driftRecord } : {}),
            ...(note ? { note } : {}),
          },
        });
      }
      // #261: `runtime` forces detail 3 exactly as `logical` does, and for the
      // same reason — see the estate branch above's comment. Before this, the
      // single-project runtime view had the identical bug: `?runtime=1` alone
      // composed at chant's default detail 2, so a GitOps project's own
      // sourceRef/dependsOn edges never made it into the IR either.
      // #402: the single-project half of the traffic level — see the estate
      // branch above.
      const traffic = trafficFor(new URL(c.req.url).searchParams, userSettings);
      const ownKind = memberKindOf(cfg.projectDir) ?? "chant";
      const opts: GraphOptions = {
        ...query,
        live: true,
        overlay: true,
        env,
        ...(logical || runtime ? { detail: 3 } : {}),
        ...(traffic && memberTakesTraffic(cfg.projectDir, ownKind) ? { traffic } : {}),
      };
      // Reclassify wiring/examples so they don't read as "pending" over a done
      // deploy (see reclassifyOverlay): Parameters take their deployed
      // component's status, src/examples/ nodes go neutral + `_byo`.
      const read = await graphIr(cfg.projectDir, opts);
      // #398: the lexicon's graph-level behaviour statement, taken off the
      // read itself — `GraphIR` declares no `meta`, and the passes below have
      // no reason to carry one (see src/behaviour.ts and estate.ts's
      // `memberMeta`, which captures the same fact per member).
      const readMeta = (read as { meta?: unknown }).meta;
      let ir = joinCarvedSources(reclassifyOverlay(read), (await carveStatesFor(cfg.projectDir)).values(), cfg.projectDir).ir;
      const boundContext = await boundK8sContext(env);
      // The `cluster/` build root merges in — the estates declare their k3d
      // cluster there, outside sourceDir (see clusterRootGraphIr) — painted
      // from the k3d probe: running reads `good`, declared-but-absent
      // `accent`, probe unavailable stays unpainted.
      ir = mergeClusterRoot(ir, await clusterRootGraphIr(cfg.projectDir, query), await runningK3dClusters());
      // behold#146 — artifact presence for the helm half. A release is an
      // artifact, not a resource, so the overlay's classification never
      // touches Helm::Chart nodes; the one chant read that observes releases
      // is `lifecycle diff --live --json` (observedArtifacts, chant#1516).
      // Joined by declared chart name; a read failure paints neutral
      // (unobserved ≠ absent). A release matching no declared chart used to
      // be dropped entirely — right for a chart-authoring project, but a
      // deploy-step estate (kubemicrovm-ops) declares NO chart nodes and
      // installs its releases as component helm-upgrade units, so its helm
      // half was invisible on every zoom. Those synthesize as Helm::Release
      // nodes instead: component-owned ones good/warn by helm status, the
      // rest warn (foreign) — see src/helm-releases.ts.
      const declaresHelm = await detectProject(cfg.projectDir)
        .then((p) => p.lexicons.includes("helm"))
        .catch(() => false);
      if (declaresHelm || ir.nodes.some((n) => n.lexicon === "helm" && n.kind === "Helm::Chart")) {
        const observed = await lifecycleDiffLive(cfg.projectDir, env, query)
          .then((d) => d.lexicons?.helm?.observedArtifacts)
          .catch(() => undefined);
        applyHelmArtifacts(ir, observed);
        synthesizeHelmReleases(ir, observed, discoverReleaseUnits(cfg.projectDir));
        // The drift half #146 deferred (chant#1249/#1250, shipped 0.49): each
        // PINNED render diffed against the live cluster, property by property.
        // Refines the presence verdict above — drift repaints a chart `warn`,
        // an in-sync or unreadable render leaves the colour alone. A project
        // with no `chant helm` command group reports nothing and stays at #146.
        applyHelmRenderDrift(ir, await readHelmRenderDrift(cfg.projectDir, env, query, observed));
      }
      // Runtime tier (#86, chant#1180/#1077): nest each live, undeclared,
      // owner-chain-resolved node (a Pod its Deployment's controller created)
      // under its declared owner in `groups.byContainer` — a no-op on a
      // substrate with no owner chain. `renderGraph`'s `boxes: "byContainer"`
      // opt-in below draws it as a titled boundary box.
      // The runtime tier (#86): `?runtime=1` descends below the declaration
      // boundary and nests each owner-referenced child under its declared
      // parent. Every other tier stops where your source stops — a Pod is noise
      // in a composites view, and a layer you cannot dial away is not a tier.
      ir = runtimeTier(ir, runtime);
      // Logical/architecture lens (#63): re-project the live overlay into nested
      // region/VPC/subnet ⊃ component boxes, keeping each surviving node's drift
      // colour. Short-circuits the detail-tier pruning/composite plumbing below.
      if (logical) {
        // Counted before the projection, so the note can say what was dropped
        // rather than only that the result is empty (#133's reading).
        const logicalBefore = ir.nodes.length;
        // Same as /api/graph's logical branch: the kustomize lens probes both
        // sourceLoc bases (the live path reports project-relative files).
        // #328: anchoring joins the other two passes here too — the live
        // overlay's logical lens was missing it for exactly the same reason
        // /api/graph's was (see that branch), and the overlay is
        // source-anchored, so this is the same derivation on both.
        const projectionInput = addClusterAnchorEdges(await deriveGraphEdges(addK8sDeclaredEdges(ir)), boundContext);
        // #379/#380/#382 — as on the source logical path.
        applyMemberPasses(projectionInput, { detail: opts.detail });
        const { ir: projected, byContainer, namespaceBoxes } = projectTopology(projectionInput, env, boundContext, [await graphPath(cfg.projectDir, opts), cfg.projectDir]);
        // #234's free rider, the logical lens's half (pinhole#119): this route
        // never calls `markOperatorHome` (it returns before the non-logical
        // continuation below would), so the box mark is derived straight from
        // `operatorHomes` on the same pre-projection IR — the same detector,
        // not a second one.
        const { svg } = renderArchitecture(projected, byContainer, { groupMarks: operatorHomeBoxMarks(projectionInput, namespaceBoxes ?? {}), groupBadges: operatorHomeBoxBadges(projectionInput, namespaceBoxes ?? {}), ...(cardPrefixesOf(projectionInput) ? { cardPrefixes: cardPrefixesOf(projectionInput)! } : {}) });
        // See /api/graph's logical branch — `byContainer` is carried for the
        // same reason (behold#100). The wrong-tier note (#158) joins here too:
        // the logical view collapses to near-empty at a wrong tier exactly as
        // the detail tiers do, and until now only they said why.
        const logicalTierNote = tierMismatchNote(projected, tiers, query.tier);
        const logicalNote = [logicalTierNote, notesFor("logical", projected, undefined, logicalBefore)].filter(Boolean).join(" · ");
        return c.json({ ir: projected, svg, byContainer, meta: { projectDir: cfg.projectDir, env, mode: "logical", vocabulary, ...(logicalNote ? { note: logicalNote } : {}) } });
      }
      // Below the ATTRIBUTES tier, hide cross-stack import handles — they're
      // value plumbing, not resources, and float off to the side (see
      // pruneImports). They resurface at detail 3.
      if ((query.detail ?? 2) < 3) ir = pruneImports(ir);
      // Kubernetes declared-attribute joins (#143) — selector / ingress backend /
      // scaleTargetRef. chant's IR carries no k8s edges at all, so this is the
      // k8s half's own edge source. First of the two since #166 — see
      // /api/graph's estate branch.
      ir = addK8sDeclaredEdges(ir);
      // Connect resources wired by a literal name/ARN value (e.g. an RDS
      // instance's DBSubnetGroupName) that the symbolic-ref graph misses.
      ir = await deriveGraphEdges(ir);
      // #234's free rider — see /api/graph's estate branch. The overlay is
      // source-anchored, so the OperatorStack's declared labels are here too.
      ir = markOperatorHome(ir);
      // Cross-substrate anchoring (#103) — same pass as the source graph above,
      // so the live overlay shows the cluster ⊃ namespace ⊃ workload hierarchy
      // rather than dropping the k8s half into the void. The overlay is
      // source-anchored, so this is the same derivation, not a live-only one.
      ir = addClusterAnchorEdges(ir, boundContext);
      // #379/#380/#382 — as on the source path.
      applyMemberPasses(ir, { detail: opts.detail });
      // At COMPOSITES (level 1), composites only wired via import sinks (now
      // pruned) so they'd all float — overlay the authoritative component
      // dependsOn graph so they read as a dependency graph (see addCompositeDeps).
      // #131: the catch used to be the whole story — no component DAG meant
      // this level silently rendered as `resources`, and the picker looked
      // stuck. It still degrades to the level below, because that is the
      // honest fallback, but now it says so (see zoomNote below). `attached`
      // distinguishes "mapped nothing" from "was never asked", which the
      // finished IR cannot: an estate can have zero edges either way (#84).
      let compositeEdgesAttached: number | undefined;
      if (query.detail === 1) {
        try {
          const dag = await componentGraphIr(cfg.projectDir, { env, ...tierTargetOpts(query) });
          // The whole DAG, not just its edges (#138): the component nodes'
          // `liveNames` ownership is what maps a component to its node on a
          // pure-lexicon estate, where the kebab-kind heuristic maps nothing.
          const counted = addCompositeDepsCounted(ir, dag);
          ir = counted.ir;
          compositeEdgesAttached = counted.attached;
        } catch {
          /* component DAG unavailable — leave composites as-is, and say so */
          compositeEdgesAttached = 0;
        }
      }
      // #398, the single-project half: one member, so an entity key in the
      // report document IS the node id — nothing to prefix.
      const prediction = traffic ? await predictMember({ dir: cfg.projectDir, kind: ownKind }, env, traffic, predictDeps) : undefined;
      const paintNotes: string[] = [];
      const liveMeta = prediction?.live ? paintLive(ir, undefined, prediction.live, paintNotes) : readMeta;
      const attached = attachBehaviour(ir, [{ dir: cfg.projectDir, meta: liveMeta }], env, ...(traffic ? [(): undefined => undefined] : []));
      const behaviour = prediction
        ? attachBehaviourDelta(ir, [{ liveMeta, prediction }], paintNotes.length ? { ...attached, diagnostics: [...(attached.diagnostics ?? []), ...paintNotes] } : attached)
        : attached;
      // `boxes: "byContainer"` (#86) is a no-op unless attachRuntimeContainment
      // populated it above — same "harmless when absent" contract as byStack.
      const { svg } = renderGraph(ir, { boxes: "byContainer", radial: new URL(c.req.url).searchParams.get("radial") === "1", attributes: !runtime && query.detail === 3 });
      const zoom: Zoom = runtime
        ? "runtime"
        : query.detail === 1
          ? "composites"
          : query.detail === 3
            ? "attributes"
            : "resources";
      // The wrong-tier trap (see tierMismatchNote): joined ahead of the zoom
      // note so "you may be viewing the wrong tier" outranks "this tier is
      // empty" — the first explains the second.
      const tierNote = tierMismatchNote(ir, tiers, query.tier);
      // #192: the namespace-mismatch signature — all-pending namespaced k8s
      // objects over a resolving cluster read the OPPOSITE of the truth
      // without this aside. Ahead of the zoom notes: it explains the colours,
      // which outranks describing the shape.
      const nsNote = namespaceMismatchNote(ir.nodes);
      // #261: the effective detail this view actually fetched at (opts.detail
      // — 3 whenever runtime/logical forced it, else whatever the query
      // asked for, chant's own default of 2 when neither said anything) —
      // so edgelessNote can tell a real edgeless estate from a detail tier
      // that never had the attrs to derive edges from in the first place.
      const zoomNotes = notesFor(zoom, ir, compositeEdgesAttached, undefined, opts.detail ?? 2);
      const note = [tierNote, nsNote, zoomNotes].filter(Boolean).join(" · ");
      return c.json({ ir, svg, meta: { projectDir: cfg.projectDir, env, mode: "overlay", vocabulary, behaviour, ...(note ? { note } : {}) } });
    } catch (err) {
      // #72: the same structured {error, code, remedy} the other read routes
      // return — this is in fact where a picked tier's creds gate USUALLY
      // surfaces (an env pick routes the SPA's load() here, not /api/graph).
      return errorResponse(c, query, err);
    }
  });

  // Manual refresh (#24): re-query the current view *now* and capture a lanes
  // frame in the same round-trip — re-checks drift on demand and gives the
  // timeline a datapoint without waiting for a source edit or --poll. Returns the
  // rendered graph so the caller renders from this one query (no double pull); the
  // `frames` event (emitted by captureFrame when the estate moved) updates lanes.
  //
  // #476: a host that already watches the workspace (arugula's fingerprint)
  // says "it changed" with `?notify=1` instead of running behold with --poll
  // beside it. behold then drops every cached member read and overlay, and
  // every open page re-pulls on the `changed` event, so a framed behold moves
  // when the host's view of the repo does.
  app.post("/api/refresh", async (c) => {
    const url = new URL(c.req.url);
    if (url.searchParams.get("notify") === "1") {
      invalidateMember();
      invalidateOverlay();
      invalidateHealth();
      broadcaster.emit("changed", "");
      return c.json({ notified: true });
    }
    const env = optsFromQuery(url).env ?? cfg.env;
    const result = await captureFrame(cfg.projectDir, env, frames, broadcaster);
    if (!result) return c.json({ error: "refresh failed — see server log" }, 500);
    // Same wiring/examples reclassification the /api/overlay view gets, so a
    // manual refresh of the infra graph reads consistently (env → overlay).
    if (env) reclassifyOverlay(result.ir);
    // Same cluster-root merge + helm join the /api/overlay view gets — a
    // Refresh pressed while looking at the helm half used to silently drop
    // its artifact status (and the declared k3d cluster) from the picture it
    // returned.
    mergeClusterRoot(result.ir, await clusterRootGraphIr(cfg.projectDir), env ? await runningK3dClusters() : undefined);
    if (env) {
      const declaresHelm = await detectProject(cfg.projectDir)
        .then((p) => p.lexicons.includes("helm"))
        .catch(() => false);
      if (declaresHelm || result.ir.nodes.some((n) => n.lexicon === "helm" && n.kind === "Helm::Chart")) {
        const observed = await lifecycleDiffLive(cfg.projectDir, env)
          .then((d) => d.lexicons?.helm?.observedArtifacts)
          .catch(() => undefined);
        applyHelmArtifacts(result.ir, observed);
        synthesizeHelmReleases(result.ir, observed, discoverReleaseUnits(cfg.projectDir));
        applyHelmRenderDrift(result.ir, await readHelmRenderDrift(cfg.projectDir, env, {}, observed));
      }
    }
    // Same runtime-tier gate the /api/overlay view applies (#86, #144): the
    // Pods appear only at the runtime zoom, so a Refresh pressed from any other
    // tier doesn't paint children that tier just excluded.
    if (env) {
      runtimeTier(result.ir, new URL(c.req.url).searchParams.get("runtime") === "1");
    }
    // And the same import-handle pruning below ATTRIBUTES tier + chant's derived edges.
    if ((optsFromQuery(new URL(c.req.url)).detail ?? 2) < 3) pruneImports(result.ir);
    addK8sDeclaredEdges(result.ir);
    await deriveGraphEdges(result.ir);
    addClusterAnchorEdges(result.ir, await boundK8sContext(env));
    const { svg } = renderGraph(result.ir, { boxes: "byContainer" });
    return c.json({
      ir: result.ir,
      svg,
      meta: { projectDir: cfg.projectDir, env: env ?? null, ...(env ? { mode: "overlay" } : {}) },
      captured: result.captured,
    });
  });

  // Per-node live diff (#27): `chant lifecycle diff <env> --live --json` (chant
  // #852), sliced to one node. Field-level `changes` appear for a resource that
  // drifted since a snapshot; otherwise just its presence category. On demand
  // (a full build + cloud query), so it's a click, not part of the graph pull.
  // Bulk per-node live state (#27/#30): ONE `chant lifecycle diff --live` sliced
  // for every node, so the inspect pane can show observed state + drift without a
  // per-node query. The SPA fetches this once (cached), and a static export
  // captures it once per env (vs one snapshot per node). Same slice functions as
  // the single-node route below.
  // #825: runtime health and rotation in ?env=. One `chant lifecycle health
  // <env> --json` per chant project (each chant member of a workspace or an
  // estate, in its own directory, ids `<member>/<id>`), through the read
  // contract, each refused below HEALTH_CHANT_FLOOR before anything is
  // spawned. #997: a member of another kind is listed too, as one with no
  // health read, and nothing is spawned for it. Rotation comes from each member's cached source graph. Cached per
  // environment for 30 s; `?fresh=1` reads again, and "Re-check live" drops it.
  // Read-only, and refused in a public view: it reads the live estate with
  // behold's own credentials, as /api/overlay does. A static export captures it
  // once per environment.
  app.get("/api/health", async (c) => {
    const url = new URL(c.req.url);
    const env = optsFromQuery(url).env ?? cfg.env;
    if (!env) return c.json({ error: "health needs an environment: pick one, or start with --env", code: "env" }, 400);
    if (!isEnvName(env)) return c.json({ error: `${JSON.stringify(env)} isn't an env name`, code: "env" }, 400);
    const ws = servedWorkspace();
    const members: HealthMember[] = ws
      ? ws.members.filter((m) => !m.reason).map((m) => ({ name: m.name, dir: m.abs, ...(m.kind !== "chant" ? { kind: m.kind } : {}) }))
      : cfg.projectDirs
        ? estateMembers(cfg.projectDirs).map((m) => ({ name: m.name, dir: m.dir, ...(m.kind !== "chant" ? { kind: m.kind } : {}) }))
        : (memberKindOf(cfg.projectDir) ?? "chant") === "chant"
          ? [{ dir: cfg.projectDir }]
          : [];
    const key = `${ws?.root ?? cfg.projectDir}\0${env}`;
    const hit = url.searchParams.get("fresh") === "1" ? undefined : cachedHealth(key);
    if (hit) return c.json({ ...hit, cached: true });
    const answer = await readHealthOverlay(members, env, {
      chantVersion: (dir) => resolveChant(dir).version,
      reader: (dir) => rootReader(dir),
      graph: (dir) => memberIr(dir, { detail: 2 }),
    });
    rememberHealth(key, answer);
    return c.json(answer);
  });

  app.get("/api/diff", async (c) => {
    const env = optsFromQuery(new URL(c.req.url)).env ?? cfg.env;
    if (!env) return c.json({ error: "diff needs an environment — pick one, or start with --env" }, 400);
    const nodes: Record<
      string,
      { observed: unknown; diff: unknown; health: string; healthDetail?: string; fieldDrift: unknown }
    > = {};
    // #370: a choudoufu member's live state for the pane — its listing and
    // plan, sliced per address and keyed by the composed id the pane looks up.
    // A member that cannot be read contributes nothing; the overlay's cover
    // note already says why.
    const multi = !!cfg.projectDirs;
    // #404: the same opt-in the overlay takes — `?plan=1` reads a plan, no
    // flag serves one already cached for a member whose source has not moved,
    // and neither one ever plans on a read that did not ask.
    // #924: a re-check reads the plan in the same chant read as ownership.
    const diffPlan = new URL(c.req.url).searchParams.get("plan") === "1";
    for (const m of estateMembers(cfg.projectDirs ?? [cfg.projectDir])) {
      if (m.kind !== "choudoufu") continue;
      try {
        const r = await readChoudoufuLive(m.dir, diffPlan ? { plan: true } : {});
        const diffDrift = choudoufuPlanDrift([m.dir]);
        Object.assign(nodes, choudoufuDiffNodes(r, multi ? m.name : undefined, diffDrift.byDir.get(m.dir)?.drift));
      } catch {
        // painted unobserved on the overlay; nothing to slice
      }
    }
    // The chant half asks the primary, which is a chant project unless the
    // estate's first member is a choudoufu one (#370): then there is no chant
    // to shell and the choudoufu entries above are the whole answer.
    if ((memberKindOf(cfg.projectDir) ?? "chant") !== "chant") return c.json({ env, nodes });
    const { code, stdout, stderr } = await runChantRaw(["lifecycle", "diff", env, "--live", "--json"], cfg.projectDir);
    if (code !== 0) return c.json({ error: stderr.trim() || `diff exited ${code}` }, 500);
    let parsed: LiveDiffJson;
    try {
      parsed = JSON.parse(stdout) as LiveDiffJson;
    } catch {
      return c.json({ error: "diff output was not JSON — chant may predate --live --json (needs 0.18.7+)" }, 500);
    }
    // Every node the diff mentions — observed keys + each category list.
    const ids = new Set<string>();
    for (const lex of Object.values(parsed.lexicons ?? {})) {
      for (const k of Object.keys(lex.observed ?? {})) ids.add(k);
      const r = lex.resources;
      if (!r) continue;
      for (const arr of [r.missing, r.orphan, r.disappeared, r.newlyObserved, r.unchanged]) for (const n of arr ?? []) ids.add(n);
      for (const d of r.driftedSinceSnapshot ?? []) ids.add(d.name);
      // chant#1168 (#1089): declared entities chant couldn't read live state
      // for — additive and absent from an older chant's diff. Included here
      // so the inspect panel's bulk fetch (`/api/diff`) carries them too.
      for (const u of r.unobserved ?? []) ids.add(u.name);
      // chant#1180 (#1077): runtime children are already covered by the
      // `lex.observed` keys loop above (chant's `describeResources` reports
      // them the same as any other resource it found) — this is just the
      // explicit, self-documenting record of that, matching the style of the
      // unobserved line above rather than leaving it implicit.
      for (const rc of r.runtimeChildren ?? []) ids.add(rc.name);
    }
    for (const id of ids) {
      const observed = nodeObserved(parsed, id);
      // #226: kind-aware for the GitOps controllers (the Argo health/sync pair,
      // the Flux `Ready` condition), the status-string heuristic for the rest.
      const verdict = classifyObservedHealth(observed);
      nodes[id] = {
        observed,
        diff: nodeDiff(parsed, id),
        health: verdict.health,
        ...(verdict.detail ? { healthDetail: verdict.detail } : {}),
        // Field-level (per-manager) drift (#87, chant#1181) — null when no
        // lexicon in this diff carries a `deep` section at all.
        fieldDrift: nodeFieldDrift(parsed, id),
      };
    }
    return c.json({ env, nodes });
  });

  // -------------------------------------------------------------------------
  // #371: the choudoufu move plan. Read-only end to end: the plan file is read
  // from inside a served member, the preview is choudoufu's own `-dry-run`,
  // the lines are handed back for a person to run, and the receipt is the
  // listing afterwards. There is no `/api/choudoufu/mv` — see AGENTS.md's
  // "The write boundary", and src/choudoufu-route.test.ts, which asserts it stays absent.
  // -------------------------------------------------------------------------

  /** The plan path a request names, resolved against the primary and accepted
   * only inside a served choudoufu member: the same closed-set discipline the
   * carve morph's `select` follows — nothing from the request reaches the
   * filesystem outside what behold already serves. */
  const choudoufuPlanPath = (plan: string | undefined): { path: string } | { error: string; code: string; remedy: string } => {
    if (!plan) return { error: "no plan named", code: "choudoufu_no_plan", remedy: "pass ?plan=<path to a split.json inside a served choudoufu member> — GET /api/project lists the ones found" };
    const abs = resolve(cfg.projectDir, plan);
    const members = (cfg.projectDirs ?? [cfg.projectDir]).filter((d) => memberKindOf(d) === "choudoufu");
    const inside = members.some((d) => abs.startsWith(resolve(d) + sep));
    if (!inside) return { error: `${plan} is not inside a served choudoufu member`, code: "choudoufu_plan_outside", remedy: "a plan lives in the estate it moves; point ?plan= at a split.json under one of the served members" };
    return { path: abs };
  };

  const choudoufuMembersServed = async () => {
    const run = cfg.choudoufu?.run;
    const all = estateMembers(cfg.projectDirs ?? [cfg.projectDir]).filter((m) => m.kind === "choudoufu");
    return moveMembers(all, run);
  };

  // The split plan's previews. `/api/choudoufu/moves` is its name from before
  // the split rename, kept as the same handler so a saved link keeps working.
  const splitPreviews = async (c: Context) => {
    const q = new URL(c.req.url).searchParams;
    const where = choudoufuPlanPath(q.get("plan") ?? undefined);
    if ("error" in where) return c.json(where, 400);
    const parsed = readSplitPlan(where.path);
    if (!parsed.ok) return c.json(parsed.refusal, 422);
    const members = await choudoufuMembersServed();
    const payload = await movesPayload(parsed.plan, members, { dryRun: q.get("dryrun") === "1", run: cfg.choudoufu?.run });
    const receipt = q.get("receipt") === "1" ? await moveReceipt(parsed.plan, members, cfg.choudoufu?.run) : undefined;
    return c.json({ planPath: relative(cfg.projectDir, where.path), ...payload, ...(receipt ? { receipt } : {}) });
  };
  app.get("/api/choudoufu/split", splitPreviews);
  app.get("/api/choudoufu/moves", splitPreviews);

  // The split as a morph page. `/choudoufu/morph` is its name from before the
  // split rename, and redirects here with its query intact.
  app.get("/choudoufu/morph", (c) => c.redirect(`/choudoufu/split${new URL(c.req.url).search}`, 301));
  app.get("/choudoufu/split", async (c) => {
    const q = new URL(c.req.url).searchParams;
    const where = choudoufuPlanPath(q.get("plan") ?? undefined);
    if ("error" in where) return c.json(where, 400);
    const parsed = readSplitPlan(where.path);
    if (!parsed.ok) return c.json(parsed.refusal, 422);
    const members = await choudoufuMembersServed();
    // Each member's declared graph, through the same spawn seam as the
    // previews (so a route test answers it from a recorded document).
    const morphMembers = await Promise.all(
      members.map(async (m) => {
        const parsed = await readLiveCheck(m.dir, cfg.choudoufu?.run);
        return { name: m.name, title: `${m.name} — choudoufu`, panel: `estate ${m.estate}`, ir: parsed.ok ? liveCheckToIr(parsed.doc) : { nodes: [], edges: [], groups: {} } };
      }),
    );
    // Followers ride along when the preview knows them: one dry run per move
    // whose destination is served, choudoufu's own list of what moves without
    // a write of its own.
    const previews = await movesPayload(parsed.plan, members, { dryRun: true, run: cfg.choudoufu?.run });
    const moves: MoveMorphMoveInput[] = previews.moves.map((p) => ({
      address: p.address,
      from: p.from,
      to: p.to,
      ...(p.newAddress ? { newAddress: p.newAddress } : {}),
      ...(p.dryRun && "followers" in p.dryRun && p.dryRun.followers ? { followers: p.dryRun.followers.map((f) => f.address) } : {}),
    }));
    const html = renderMoveMorph(morphMembers, moves, { title: `split — ${relative(cfg.projectDir, where.path)}`, estateOf: (m) => m.panel.replace(/^estate /, "") });
    return c.html(html);
  });

  app.get("/api/diff/:node", async (c) => {
    const node = c.req.param("node");
    const env = optsFromQuery(new URL(c.req.url)).env ?? cfg.env;
    if (!env) return c.json({ error: "diff needs an environment — pick one, or start with --env" }, 400);
    // #370: a choudoufu member's node — the member whose composed prefix the
    // id carries (or the primary, on a single-member serve).
    const multi = !!cfg.projectDirs;
    const owner = estateMembers(cfg.projectDirs ?? [cfg.projectDir]).find((m) => m.kind === "choudoufu" && (multi ? node.startsWith(`${m.name}/`) : true));
    if (owner) {
      try {
        // #404: the same opt-in as the bulk route above, so one node's pane
        // and the whole estate's pane cannot disagree about what drifted.
        const r = await readChoudoufuLive(owner.dir, new URL(c.req.url).searchParams.get("plan") === "1" ? { plan: true } : {});
        const one = choudoufuPlanDrift([owner.dir]);
        const entry = choudoufuDiffNodes(r, multi ? owner.name : undefined, one.byDir.get(owner.dir)?.drift)[node];
        return c.json({ node, env, ...(entry ?? { diff: null, observed: null, health: "unknown", fieldDrift: null }) });
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
      }
    }
    const { code, stdout, stderr } = await runChantRaw(
      ["lifecycle", "diff", env, "--live", "--json"],
      cfg.projectDir,
    );
    if (code !== 0) return c.json({ error: stderr.trim() || `diff exited ${code}` }, 500);
    let parsed: LiveDiffJson;
    try {
      parsed = JSON.parse(stdout) as LiveDiffJson;
    } catch {
      return c.json({ error: "diff output was not JSON — chant may predate --live --json (needs 0.18.7+)" }, 500);
    }
    const observed = nodeObserved(parsed, node);
    // Health (#26): a verdict derived from the observed status — distinct from
    // drift (a node can be managed yet degraded). #226: read off the
    // controller's own conditions for the Argo/Flux kinds, whose verdict the
    // status-string heuristic could only get right by luck; `healthDetail`
    // carries the reason it read (`Ready=False (BuildFailed)`).
    const verdict = classifyObservedHealth(observed);
    return c.json({
      node,
      env,
      diff: nodeDiff(parsed, node),
      observed,
      health: verdict.health,
      ...(verdict.detail ? { healthDetail: verdict.detail } : {}),
      // Field-level (per-manager) drift (#87, chant#1181) — null when no
      // lexicon in this diff carries a `deep` section at all.
      fieldDrift: nodeFieldDrift(parsed, node),
    });
  });

  // Source history (#28): recent commits, offered as rollback targets.
  app.get("/api/history", async (c) => c.json({ commits: await sourceCommits(cfg.projectDir) }));

  // Rollback (#28): open a PR restoring source to a chosen revision, via chant's
  // delegated `lifecycle rollback` (chant #873). Never a direct cloud write — the
  // PR is reviewed and a gated Sync applies it. Streams like an op; the PR URL
  // surfaces on the `pr` event.
  app.post("/api/rollback", (c) => {
    // Preview: rollback opens a source-revert PR — no git repo behind the demo.
    if (cfg.previewMode) return c.json({ error: "disabled in preview mode" }, 403);
    const to = new URL(c.req.url).searchParams.get("to");
    if (!to) return c.json({ error: "rollback needs ?to=<git-ref>" }, 400);
    const args = ["lifecycle", "rollback", ...(cfg.env ? [cfg.env] : []), "--to", to];
    if (!runner.run(args, `rollback → ${to}`, cfg.env)) {
      return c.json({ error: `busy — ${runner.running} is running` }, 409);
    }
    return c.json({ started: true, to });
  });

  // Apply (M3, #54, the dial's write step): trigger `chant run <component>
  // --components --env <env> --events-json` (`--progress-json` below chant
  // 0.124.28, degraded) under the SAME running-guard as
  // Sync/Adopt/rollback (one delegated write at a time — 409 if something else
  // is running, exactly like /api/rollback above). This is a REAL write —
  // behold was read-only through M2; chant's local executor does the actual
  // deploy, behold only shells the command and streams what it reports.
  // `?component=` is a component name or `all` (defaults to `all`); `?env=`
  // falls back to the launch `--env`. Structured progress streams as `apply`
  // SSE events (chant's run events folded by src/run-events.ts into
  // src/apply.ts's model, wired in src/op-runner.ts's `apply()`); raw log
  // lines still reach the existing `op` now-line channel.
  app.post("/api/apply", async (c) => {
    const url = new URL(c.req.url);
    const env = url.searchParams.get("env") ?? cfg.env;
    if (!env) {
      return c.json({ error: "apply needs an environment — pick one, or start behold with --env <name>" }, 400);
    }
    const component = url.searchParams.get("component") || "all";
    const force = url.searchParams.get("force") === "1";
    // A designated env is never applied from here — before any other guard,
    // so a typo in the designation cannot route a prod deploy back to the
    // laptop by falling through (#165 §4).
    const designated = await executorFor(env);
    if (designated) return c.json(forgeRefusal(env, designated, "apply"), 409);
    // Guard against re-applying an already-deployed stack. On a local emulator
    // that can't re-apply idempotently (Floci #16), a second apply re-creates
    // fixed-name resources ("... already exists") and rolls the stack back — so
    // a blind "apply all" over a green deploy silently breaks loom-db/frontend.
    // A component with any live stack (good/warn/accent — not "neutral") is
    // already deployed; refuse to (re)apply it and point at Reset, which reboots
    // + redeploys clean. `?force=1` overrides. Best-effort: a status hiccup
    // shouldn't block a legitimate fresh apply, so on error we fall through.
    //
    // The guard exists FOR Floci, so it fires only when applies would actually
    // hit it: an aws-lexicon project with AWS_ENDPOINT_URL pointed at the
    // emulator. On a k8s/helm estate a re-apply is the normal sync gesture
    // (server-side apply and `helm upgrade` are idempotent), and this guard
    // used to 409 it with an error naming an emulator the project doesn't use.
    const flociTargeted =
      !!process.env.AWS_ENDPOINT_URL &&
      (await detectProject(cfg.projectDir)
        .then((p) => p.lexicons.includes("aws"))
        .catch(() => false));
    if (!force && flociTargeted) {
      try {
        const rows = await componentStatus(cfg.projectDir, env);
        const deployed = rows.filter((r) => componentStatusColor(r) !== "neutral").map((r) => r.component);
        const blocked = component === "all" ? deployed : deployed.includes(component) ? [component] : [];
        if (blocked.length) {
          const who = component === "all" ? `${blocked.length} component(s) are` : `"${component}" is`;
          return c.json(
            {
              error: `${who} already deployed — re-applying collides on the local emulator (Floci #16, github.com/lex00/floci/issues/16). Use Reset (reboots + redeploys clean), or retry with ?force=1.`,
              blocked,
            },
            409,
          );
        }
      } catch {
        /* couldn't check live status — don't block a legitimate fresh apply */
      }
    }
    if (!runner.apply(component, env)) {
      return c.json({ error: `busy — ${runner.running} is running` }, 409);
    }
    return c.json({ started: true, component, env });
  });

  // Static SPA. Served last so /api and /healthz win.
  const rel = relative(process.cwd(), webRoot) || ".";
  // #476: the SPA is a graph of ES modules with no build hash in their names,
  // so a browser that kept app.js from the last behold would run it against
  // this one's modules. A framed behold can't be hard-reloaded from its host,
  // so every file is revalidated on each load.
  app.use("/*", async (c, next) => {
    await next();
    if (!c.req.path.startsWith("/api/") && c.res.ok && !c.res.headers.has("cache-control")) c.res.headers.set("cache-control", "no-cache");
  });
  app.use("/*", serveStatic({ root: rel }));
  app.get("/", serveStatic({ path: join(rel, "index.html") }));
  // behold#571: a short path that is no tool's page links to the kiosk.
  if (cfg.terragucci || cfg.chantDemo) vendorFallback(app);

  return app;
}

/** Local mode (#46): boot a project's emulator(s) and apply their env to *this*
 * process — every chant shell-out (graph --live, run <op>) inherits it via
 * spawn, so observe and deploy both hit the emulator. Never throws: a viewer
 * must still come up. If the emulator can't boot (Docker down), it warns loudly
 * and the source graph is served anyway, rather than facing a dead server.
 *
 * Shared by `serve --local` at startup and by the demo catalog's loader (#268),
 * which boots the emulators a demo declares when it's loaded from the panel. */
async function bootLocalEmulators(dir: string, who: string, workspace?: Workspace): Promise<EmulatorInfo[]> {
  try {
    // #824: a workspace boots every chant member's emulators, not its first member's.
    const emulators = await emulatorsUp(emulatorDirs(dir, workspace));
    if (emulators.length === 0) {
      process.stderr.write(`${who}: no configured lexicon has a local emulator — serving without one.\n`);
      return [];
    }
    Object.assign(process.env, mergedEnv(emulators));
    for (const e of emulators) {
      process.stdout.write(`  local: ${e.lexicon} ${e.name} up on ${e.endpoint}\n`);
    }
    return emulators;
  } catch (err) {
    process.stderr.write(
      `${who}: ${err instanceof Error ? err.message : String(err)}\n` +
        "  Serving the source graph without the emulator — start Docker and restart to enable local deploys.\n",
    );
    return [];
  }
}

export async function startServer(cfg: ServerOptions): Promise<void> {
  // Boot the emulators before the baseline capture, so the first overlay
  // already sees local state.
  if (cfg.local) cfg.emulators = await bootLocalEmulators(cfg.workspace?.root ?? cfg.projectDir, "behold serve --local", cfg.workspace);

  // #209: every served chant project registers as a recent at boot — the
  // panel's switcher (and the demo catalog's "switch between loaded demos"
  // story) fills itself from actual use, not just from explicit switches.
  // startServer only (never createApp): tests build apps without touching
  // the operator's real ~/.behold/recents.json.
  for (const dir of cfg.projectDirs ?? [cfg.projectDir]) {
    if (existsSync(join(dir, "chant.config.ts"))) addRecent(dir);
  }

  const broadcaster = new Broadcaster();
  const frames = new FrameBuffer();
  // One runner shared by the HTTP routes and the auto-sync loop (one running-guard).
  // #569: a public serve builds none; it gets the idle stand-in.
  const runner: Runner = cfg.public
    ? new ReadOnlyRunner()
    : new OpRunner({
        projectDir: cfg.projectDir,
        broadcaster,
        onDone: (opEnv) => captureFrame(cfg.projectDir, opEnv ?? cfg.env, frames, broadcaster),
      });
  if (!cfg.host && process.env.BEHOLD_HOST) cfg.host = process.env.BEHOLD_HOST;
  const app = createApp(cfg, broadcaster, frames, runner);
  const autoSync = cfg.autoSync ?? "off";

  // #165 §6: a behold restarted mid-deploy owes the live run a reader. If an
  // unconcluded dispatched run is persisted for this project, re-adopt it by
  // its saved id — best-effort and out loud: a refusal (gh gone, pipeline
  // gone) prints its reason and leaves the record for the next attempt or an
  // explicit POST /api/ci/readopt. Never in carve mode (no project to paint).
  if (!cfg.public && !cfg.carveReport && !servedProductRepo(cfg.projectDirs ?? [cfg.projectDir])) {
    void readoptDispatchedRun(cfg, runner).then((result) => {
      if (result.outcome === "readopted") {
        process.stdout.write(`  re-adopted dispatched run ${result.run.runId} (${result.run.workflow}) — following via gh\n`);
      } else if (result.outcome === "refused") {
        process.stdout.write(`  a dispatched run (${result.run.runId}, ${result.run.workflow}) is persisted but not re-adopted: ${result.reason}\n`);
      }
    }).catch(() => undefined);
  }

  // Capture the current graph as a keyframe (overlay when an env is set, else the
  // source graph). Shares the module helper with Refresh + post-op capture.
  const capture = (): Promise<unknown> => captureFrame(cfg.projectDir, cfg.env, frames, broadcaster);
  // A change to the estate: re-render the live graph (SPA re-pulls) and capture a
  // keyframe for the lanes timeline. `memberDir` (#297) rides the SSE event's
  // data field so the event says WHICH member moved — the SPA's listener ignores
  // data today, but the channel already carries it for `op`/`apply`.
  const onEstateChange = (memberDir?: string): void => {
    broadcaster.emit("changed", memberDir ?? "");
    void capture();
  };
  // A member's SOURCE moved (the watcher, #297) — distinct from a drift event,
  // which moves the cluster and leaves the source alone. #307: the source IR
  // cache keys off this signal rather than growing a change-detector of its own,
  // and this is the one thing its own mtime stamp cannot see — a filesystem
  // whose clock granularity hides an edit inside the tick that cached the read.
  const onMemberSourceChange = (memberDir: string): void => {
    invalidateMember(memberDir);
    // #396 finding 6: the overlay document too — a member whose source moved
    // is a member whose live read is about a configuration that no longer
    // exists, and the stamp cannot see an edit that lands inside the tick the
    // read was cached in.
    invalidateOverlay(memberDir);
    onEstateChange(memberDir);
  };
  // On an estate, tag now-line entries with the member the event belongs to —
  // on a single-project serve the tag is noise, so it's empty.
  const memberTag = (dir: string): string => ((cfg.projectDirs?.length ?? 0) > 1 ? ` [${basename(dir)}]` : "");
  // A polled *drift* (live moved) — re-render, and if auto-sync is on, trigger the
  // configured Op to heal/adopt (#29). Source edits (watchSources) don't auto-sync:
  // a new declaration is new desired state, not drift. `dir` is the estate member
  // whose overlay moved (#297) — attribution flows through to the now-line and
  // the rollback interlock.
  const onPollDrift = (dir: string, movedLexicons: string[]): void => {
    broadcaster.emit("changed", dir);
    if (autoSync === "off" || cfg.public) return;
    // #517: declined on a SQL Yodeler repo as on a terragucci one.
    const guarded = servedProductRepo(cfg.projectDirs ?? [cfg.projectDir]);
    if (guarded) {
      broadcaster.emit("op", `⟳ auto-sync (${autoSync})${memberTag(dir)} declined: ${productRefusal(guarded, "auto-sync").error}`);
      return;
    }
    void routeAutoSync(dir, movedLexicons);
  };

  // Route a drift event to the Op that owns each substrate that moved (#117).
  // Async only for the rollback interlock's git read, which is why onPollDrift
  // fires it and does not await: the re-render above must not wait on git.
  // `dir` is the member that drifted (#297): its git is where the rollback
  // interlock looks, and its name tags the now-line. Op discovery stays
  // estate-wide — a control-plane member commonly owns the Ops that heal its
  // app members, and #117's substrate matching already picks the right one.
  const routeAutoSync = async (dir: string, movedLexicons: string[]): Promise<void> => {
    const suspended =
      autoSync === "pull-request"
        ? suspendedByRollback(await openRollbackBranches(dir, cfg.env), movedLexicons)
        : new Set<string>();
    // An ApplyOp for a designated env is not a candidate (#165): auto-sync
    // declines it out loud rather than healing prod from the laptop. The
    // designation is the Op's own member's (`.behold.json` beside it).
    const estateOps = discoverEstateOps(cfg.projectDirs ?? [cfg.projectDir]);
    const designations = new Map<string, ExecutorDesignation | undefined>();
    for (const o of estateOps) if (o.kind === "apply" && o.env) designations.set(`${o.dir}\0${o.env}`, await executorDesignation(o.dir, o.env));
    const { routed, local } = splitForgeRouted(estateOps, (d, e) => designations.get(`${d}\0${e}`));
    for (const { op: o, designation: d } of routed) {
      broadcaster.emit("op", `⟳ auto-sync (${autoSync})${memberTag(dir)} declined ${o.name}: env ${o.env} deploys through ${"invalid" in d ? "a forge" : d.forge} per ${basename(o.dir)}/chant.config.ts — never applied from here`);
    }
    const { picks, declined } = pickAutoSyncOps(
      autoSync,
      local,
      runner.running,
      movedLexicons,
      suspended,
    );
    // Say why nothing happened. A self-heal loop that declines silently is
    // indistinguishable from one that is broken.
    for (const d of declined) {
      broadcaster.emit("op", `⟳ auto-sync (${autoSync})${memberTag(dir)} declined ${d.lexicon}: ${d.reason}`);
    }
    // One delegated write at a time — the existing guard, unchanged. Two
    // substrates drifting in the same tick do not race: the first trigger takes
    // the runner and the second is refused and says so.
    //
    // It is NOT retried on the next tick. `startDriftPoll` advances its baseline
    // whether or not a trigger started, so a substrate whose Op was refused
    // waits until it drifts again. That is the loop's pre-existing behaviour —
    // the single-Op version dropped the same event just as silently, and the
    // only change here is that it is now visible on the now-line. Making the
    // refusal re-queue means holding drift state across ticks, which is a
    // different design than the one #105 specified.
    for (const { op, lexicons } of picks) {
      const scope = lexicons.join("+");
      if (runner.trigger(op.name, op.env, op.dir)) {
        broadcaster.emit("op", `⟳ auto-sync (${autoSync})${memberTag(dir)} ${scope} → ${op.name}`);
      } else {
        broadcaster.emit("op", `⟳ auto-sync (${autoSync})${memberTag(dir)} ${scope} → ${op.name} waiting — ${runner.running} is running`);
      }
    }
  };

  // Watch every estate member's source (the dev loop) and, with an env + --poll,
  // poll live drift (#4) — the latter also drives auto-sync. Both cover the WHOLE
  // estate (#297): before, only `cfg.projectDir` was watched and polled, so on an
  // 11-member estate 10/11 of it could drift or be edited without a single
  // changed/refresh event. `let` (#195): a project switch re-aims the watcher and
  // stops the poll.
  // Carve mode (#252) has no chant project behind it: nothing to watch, nothing
  // to poll, and no baseline frame to capture (`captureFrame` shells `chant
  // graph`, which would fail once a second on a directory that isn't a project).
  const carve = !!cfg.carveReport || !!cfg.terralithDemo;
  let stopWatch = carve ? () => {} : watchSources(cfg.projectDirs ?? [cfg.projectDir], onMemberSourceChange);
  let pollScopes = new Map<string, string>();
  let stopPoll =
    !carve && cfg.env && cfg.pollSecs && (cfg.yodelLive || !servesSqlYodeler(cfg.projectDirs ?? [cfg.projectDir]))
      ? startDriftPoll({
          intervalMs: cfg.pollSecs * 1000,
          beforeSweep: async () => {
            pollScopes = await estateNamespaceScopes(cfg.projectDirs ?? [cfg.projectDir], { env: cfg.env });
          },
          onRead: (dir, ir) => {
            // Lanes currently records the primary only. Reuse its actual poll
            // result, including the baseline, without an extra live invocation.
            if (dir === cfg.projectDir && frames.capture(ir) !== null) broadcaster.emit("frames");
          },
          // Per-member queries, swept sequentially inside the poll (#297): a
          // member read can take seconds (#295), so an estate-wide tick must
          // stretch, not stampede N describes at once.
          members: (cfg.projectDirs ?? [cfg.projectDir]).map((dir) => ({
            dir,
            query: () => graphIr(dir, { live: true, overlay: true, env: cfg.env, ...(pollScopes.has(dir) ? { namespace: pollScopes.get(dir) } : {}) }),
          })),
          onChange: onPollDrift,
          onError: (dir, err) =>
            process.stderr.write(`poll${memberTag(dir)}: ${err instanceof Error ? err.message : String(err)}\n`),
        })
      : () => {};
  // #195: POST /api/project/open re-pointed cfg/runner/tier state; this is the
  // long-lived machinery's half. The drift poll is launch-scoped (its --env
  // belongs to the launched project) so it stops rather than re-aims — a
  // fresh `behold serve --env --poll` is the way to poll the new project.
  cfg.onProjectSwitch = (dir) => {
    stopWatch();
    // `switchServedProject` sets cfg.projectDirs before firing this, so a switch
    // to an estate (a demo estate, say) re-aims at every member (#297).
    stopWatch = watchSources(cfg.projectDirs ?? [dir], onMemberSourceChange);
    stopPoll();
    stopPoll = () => {};
    process.stdout.write(`  switched → ${dir}\n`);
    registerServe(); // behold#916: the registry names the project now served
    void capture(); // baseline keyframe for the new project
  };
  if (!carve) void capture(); // baseline keyframe at startup
  // Clean shutdown on both Ctrl-C (SIGINT) and `kill` (SIGTERM) — otherwise a
  // `kill`ed instance leaves its emulator container running, which the next launch
  // silently reuses (a stale-state trap). Guard against double-fire.
  // behold#916: this serve's entry in the per-user registry under the OS temp
  // dir (src/serve-registry.ts), so `behold mcp` finds it. Written once the
  // port is known, rewritten on a project switch, removed at exit. Nothing
  // goes in the project.
  let listening: string | undefined;
  const registerServe = (): void => {
    if (!listening) return;
    writeServeEntry({ url: listening, pid: process.pid, projectDir: cfg.workspace?.root ?? cfg.projectDir, version: beholdVersion(), startedAt });
  };
  const startedAt = new Date().toISOString();
  process.on("exit", () => removeServeEntry());
  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    removeServeEntry();
    stopWatch();
    stopPoll();
    // Local mode (#46): tear the emulator(s) down so nothing is left running.
    // Best-effort — never block shutdown on a docker error. The carve live
    // tier's scratch Floci rides the same hook (#254): the server is the
    // process that outlives the boot, so the server owns the teardown.
    const downs: Array<Promise<unknown>> = [];
    if (cfg.local && cfg.emulators && cfg.emulators.length) {
      // emulatorsDown never throws: each directory's teardown is best-effort.
      downs.push(emulatorsDown(emulatorDirs(cfg.workspace?.root ?? cfg.projectDir, cfg.workspace)));
    }
    if (cfg.carveDemo?.live) downs.push(teardownScratchFloci().catch(() => undefined));
    void Promise.all(downs).finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  const hostname = cfg.host ?? process.env.BEHOLD_HOST ?? "127.0.0.1";
  const server = serve({ fetch: app.fetch, port: cfg.port, hostname }, (info) => {
    const reach = ["0.0.0.0", "::", "[::]"].includes(hostname) ? "127.0.0.1" : hostname;
    listening = `http://${reach.includes(":") && !reach.startsWith("[") ? `[${reach}]` : reach}:${info.port}`;
    registerServe();
    if (cfg.terralithDemo) {
      process.stdout.write(
        `behold → http://localhost:${info.port}/terralith\n` +
          `  terralith walkthrough: ${cfg.terralithDemo.root}\n` +
          `  reads snapshots/ in the copy; each phase is a script line you run there.\n` +
          `  scratch floci: ${cfg.terralithDemo.endpoint}. Ctrl-C stops behold; scripts/terralith-down.sh removes the emulator.\n`,
      );
      return;
    }
    if (carve) {
      process.stdout.write(
        `behold → http://localhost:${info.port}\n` +
          `  carve report: ${cfg.carveReport}\n` +
          `  green = carve now, amber = boundary work, grey = leave in Terraform.\n` +
          (cfg.carveDemo
            ? `  walkthrough: the panel's Carve tab — advise → pick → emit → bridge → handoff → done.\n` +
              `  Emit and bridge write only into ${cfg.carveDemo.out}; your Terraform is never edited.\n` +
              (cfg.carveDemo.live ? `  live: scratch Floci at ${cfg.carveDemo.live.endpoint} — deleted on Ctrl-C.\n` : "") +
              (cfg.carveDemo.degraded ? `  degraded: ${cfg.carveDemo.degraded}\n` : "")
            : `  Read-only advisory: behold emits nothing and touches no Terraform. Ctrl-C to stop.\n`),
      );
      return;
    }
    const poll = cfg.env && cfg.pollSecs ? `, polling drift every ${cfg.pollSecs}s` : "";
    const auto = autoSync !== "off" ? `  auto-sync: ${autoSync}` : "";
    const localTag =
      cfg.emulators && cfg.emulators.length
        ? `  local: ${cfg.emulators.map((e) => e.name).join(", ")} up (creds-free — deploys hit the emulator)`
        : "";
    process.stdout.write(
      `behold → http://localhost:${info.port}\n` +
        `  project: ${cfg.projectDir}${cfg.env ? `  env: ${cfg.env}` : ""}${auto}${localTag}\n` +
        `  read-only, watching for edits${poll}. lanes: /lanes. Ctrl-C to stop.\n` +
        (cfg.public
          ? `  public: GET, HEAD and OPTIONS only; no op runner; answers ${["localhost", ...allowedHostsFrom(cfg.allowedHosts ?? [])].join(", ")}.\n`
          : "") +
        (cfg.viewRepos ? `  repos: ${[...cfg.viewRepos.repos.keys()].join(", ") || "none"} under ${cfg.viewRepos.parent}, one per request with ?repo=<name>\n` : ""),
    );
    // Report what the pickers will offer, so an empty env picker is diagnosable.
    void detectProject(cfg.projectDir).then(({ environments, lexicons }) => {
      const envs = environments.length ? environments.join(", ") : "(none declared — env picker shows only source)";
      process.stdout.write(`  detected: environments [${envs}]  lexicons [${lexicons.join(", ")}]\n`);
    });
  });
  // Fail loudly on a taken port. Otherwise a stale behold squatting on 4600 keeps
  // answering while your new launch silently no-ops — you stare at the OLD project
  // ("No Ops") and blame the new one. Tear down any emulator we just booted.
  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      // Deliberately do NOT tear the emulator down here: on a port clash another
      // behold is already serving and likely sharing this same (idempotently
      // reused) emulator — tearing it down would break the running instance.
      process.stderr.write(
        `behold: port ${cfg.port} is already in use — another behold is probably running there.\n` +
          `  Stop it (\`lsof -nP -iTCP:${cfg.port} -sTCP:LISTEN\` to find it), or pass --port <n>.\n`,
      );
    } else {
      process.stderr.write(`behold: server error: ${err.message}\n`);
    }
    process.exit(1);
  });
}

/** The logical nesting a multi-member estate draws, with the boxes that only
 * repeat a member or wrap a single box taken away (src/logical-simplify.ts).
 * A single project's nesting is left as its lens made it. */
function simplifiedEstateNesting(byContainer: Record<string, string[]>, ir: GraphIR, namespaceBoxes: Record<string, string> | undefined): Record<string, string[]> {
  const members = memberPrefixes(ir.nodes);
  if (members.size < 2) return byContainer;
  return simplifyNesting(byContainer, members, new Set(Object.values(namespaceBoxes ?? {})));
}

/**
 * behold#1010: the local applies of each named member, read from the served
 * workspace's Op run ledger: one `chant ledger runs --where root_member=<m>`
 * per member, and one `--where labels.Apply=true` for the runs whose root
 * member is unknown (chant#4508), which go in the note and on no card. Reads
 * nothing when no workspace is served or its chant is below
 * LEDGER_ROOT_MEMBER_CHANT_FLOOR, and leaves a member out when its read fails
 * or the chant's rows carry no root_member, so its card shows the run index
 * alone. behold#1020: each read is cached on the ledger tip
 * (`ledgerRunsCache`), so a components read on an unchanged branch spawns
 * one `git rev-parse` and no chant.
 */
const ledgerRunsCache = new LedgerRunsCache();
export async function memberLocalApplyReads(
  ws: Workspace | undefined,
  members: ReadonlyArray<string | undefined>,
  deps: { cache?: LedgerRunsCache; git?: GitRun; reader?: Pick<WorkspaceReader, "readLedgerRuns"> } = {},
): Promise<{ byMember: Map<string, LocalApply[]>; note?: string }> {
  const byMember = new Map<string, LocalApply[]>();
  const named = members.filter((m): m is string => !!m);
  if (!ws || !named.length || !meetsFloor(ws.chant, LEDGER_ROOT_MEMBER_CHANT_FLOOR)) return { byMember };
  const reader = deps.reader ?? rootReader(ws.root);
  const cache = deps.cache ?? ledgerRunsCache;
  const tip = await ledgerTip(ws.root, deps.git ?? realGit);
  const runs = (where: string[]) => cache.read({ root: ws.root, chant: ws.chant }, tip, where, () => reader.readLedgerRuns(where).then(ledgerRunsOf));
  await Promise.all(
    named.map(async (m) => {
      const answer = await runs([rootMemberWhere(m)]);
      if (answer?.supported) byMember.set(m, memberLocalApplies(answer, m));
    }),
  );
  if (!byMember.size) return { byMember };
  const unknown = await runs([APPLY_RUNS_WHERE]);
  const note = unknown ? unknownRootNote(unknownRootApplies(unknown)) : undefined;
  return { byMember, ...(note ? { note } : {}) };
}
