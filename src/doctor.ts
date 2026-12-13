/**
 * `behold doctor` (#236) — the read-only first-touch diagnosis.
 *
 * #193 got a stranger from "blank graph" to "structured error". The next
 * question is *why*, and the answers were scattered across error payloads,
 * zoom notes and server logs. This gathers them into one console report: seven
 * lines, each pass/warn/fail with a one-line fix, exit 0 iff nothing failed.
 *
 * It is deliberately a REUSE surface, not a second implementation. Every fact
 * here comes from the module the server already reads it from — `project.ts`
 * for the shape and the config, `chant.ts` for the bin/version/lexicon
 * resolution behold will actually shell, `k8s-target.ts` for the cluster
 * binding (the merge `@intentius/chant-k8s-client` performs on kubectl's
 * rules, never a parallel kubeconfig parser),
 * `substrates.ts` for readiness, `ops.ts` for committed Ops. Where a check
 * needed logic the server didn't have (estate shape, chant version vs floor,
 * lexicon install state), that logic went into the shared module and the
 * server's own paths resolve through it too.
 *
 * Read-only throughout: no writes, no cluster mutations, no network beyond
 * what a `behold serve` of the same directory would already do.
 *
 * The severity convention is the whole point of the output being useful:
 *   fail — behold cannot serve this project well, and the fix is named.
 *   warn — behold serves, with less: the declared graph is still a graph.
 *          A missing cluster binding is a warn for exactly this reason.
 *   pass — nothing to do.
 */
import { relative, resolve } from "node:path";
import {
  chantFloor,
  meetsFloor,
  resolveChant,
  resolveLexicons,
  type ChantResolution,
} from "./chant.ts";
import { registeredMemberKinds } from "./member-kind.ts";
import { CHANT_FLOORS, EXECUTOR_CHANT_FLOOR, floorMet } from "./chant-floors.ts";
import { CHOUDOUFU_FLOOR, choudoufuBinary, choudoufuMeetsFloor, choudoufuVersion, readLiveCheck, type ChoudoufuVersion, type LiveCheckParse } from "./choudoufu-member.ts";
import { detectProject, detectProjectShape, hasRetiredTiers, retiredExecutorBlock, loadBeholdConfig, type ProjectKind } from "./project.ts";
import { terragucciConfig } from "./terragucci-repo.ts";
import { drawnMembers, hasDeclaration, readWorkspace, undrawnMembers, unreadableMembers, type Workspace, type WorkspaceRead } from "./workspace.ts";
import {
  HCL_PARSER_PKG,
  TERRAFORM_LEXICON_PKG,
  discoverTerraformRoots,
  terraformReaderState,
  type TerraformReaderState,
  type TerraformRootScan,
} from "./terraform-member.ts";
import { loadKubeconfig, resolveK8sTarget, type K8sProfiles, type Kubeconfig } from "./k8s-target.ts";
import { detectSubstrates, type Substrate } from "./substrates.ts";
import { discoverEstateOps, type OpInfo } from "./ops.ts";
import { beholdVersion } from "./server.ts";
import { stackChecks } from "./doctor-stacks.ts";
import { AWS_LEXICON_PEER, CREDENTIAL_PEER, awsCredentialSource, indexPeers, type PeerState } from "./index-defaults.ts";
import { LADYBUG_INSTALL, LADYBUG_PACKAGE, loadLadybug } from "./graph-db/peer.ts";
import { NO_AMBIENT_TARGET, SUBSTRATE_TARGET_VARS } from "./targets.ts";

export type CheckStatus = "pass" | "warn" | "fail";

/** One diagnosis line. `name` is a stable machine key (`--json` consumers key
 * on it); `detail` is what behold found; `fix` is the single next step, set
 * whenever the status isn't a pass. */
export interface DoctorCheck {
  name: "project" | "chant" | "lexicons" | "targets" | "envs" | "kube" | "substrates" | "floor" | "ops" | "choudoufu" | "terraform" | "tiers" | "executor" | "stacks" | "credentials" | "aws-lexicon" | "graph-db" | "credential-source";
  status: CheckStatus;
  detail: string;
  fix?: string;
}

export interface DoctorReport {
  /** behold's own version — the thing doing the diagnosing. */
  behold: string;
  /** The directory diagnosed, absolute. */
  dir: string;
  kind: ProjectKind;
  /** True iff no check failed — the process exit code is `ok ? 0 : 1`. */
  ok: boolean;
  checks: DoctorCheck[];
}

/** The two live probes, injectable so the diagnosis is testable without a
 * Docker daemon or a kubeconfig on the machine running the tests. Defaults are
 * the real ones the server uses. */
export interface DoctorProbes {
  loadKubeconfig?: () => Promise<Kubeconfig>;
  detectSubstrates?: (projectDir: string, preview?: boolean, boundContext?: string) => Promise<Substrate[]>;
  /** The choudoufu binary and its offline read (#369), injectable for the
   * same reason: a test should not need a choudoufu on PATH. */
  choudoufu?: {
    version: () => ChoudoufuVersion | undefined;
    liveCheck: (dir: string) => Promise<LiveCheckParse>;
  };
  /** The terraform reader's two packages and the root walk (#384),
   * injectable so a test needs neither installed. */
  terraform?: {
    reader: () => TerraformReaderState;
    roots: (dir: string) => TerraformRootScan;
  };
  /** #464: the workspace listing (`chant workspace ls --json`), injectable so a
   * test needs no chant that writes the workspace contract. */
  readWorkspace?: (root: string) => Promise<WorkspaceRead>;
  /** behold#1270: the three peers a real account and the graph pane need, and where AWS credentials would come from. Undefined skips the lines. */
  indexPeers?: () => Promise<IndexPeers | undefined>;
}

/** What `behold doctor` reads for the peer lines, without calling any cloud. */
export interface IndexPeers {
  /** The credential peer and the AWS lexicon, as resolved beside behold. */
  peers: PeerState[];
  /** The graph pane's database peer: loaded or not, and why not. */
  graph: { ok: boolean; detail?: string };
  /** Where `behold index aws` would take credentials from. */
  credentialSource: string;
}

/** The real probe: resolves the packages beside behold and loads the graph peer, as the pane does. */
export async function realIndexPeers(): Promise<IndexPeers> {
  const graph = await loadLadybug();
  return { peers: indexPeers(), graph: graph.ok ? { ok: true } : { ok: false, ...(graph.refusal.detail ? { detail: graph.refusal.detail } : {}) }, credentialSource: awsCredentialSource() };
}

/** behold#1270: one line per peer and one for the credential source. A missing peer is a warn: behold serves, and the part that needs it names the install. */
export function indexPeerChecks(p: IndexPeers): DoctorCheck[] {
  const find = (pkg: string): PeerState | undefined => p.peers.find((x) => x.pkg === pkg);
  const line = (name: DoctorCheck["name"], pkg: string, what: string): DoctorCheck => {
    const v = find(pkg)?.version;
    return v
      ? { name, status: "pass", detail: `${pkg} ${v}` }
      : { name, status: "warn", detail: `${pkg} is not installed beside behold: ${what}`, fix: `Run \`npm i ${pkg}\` beside behold.` };
  };
  return [
    line("credentials", CREDENTIAL_PEER, "`behold index aws` cannot use a profile or SSO login, only keys in the environment"),
    line("aws-lexicon", AWS_LEXICON_PEER, "`behold index aws` keeps every listed object as a node of unknown kind"),
    p.graph.ok
      ? { name: "graph-db", status: "pass", detail: `${LADYBUG_PACKAGE} loads` }
      : { name: "graph-db", status: "warn", detail: `${LADYBUG_PACKAGE} does not load: the graph pane answers 503 graph-peer-missing${p.graph.detail ? ` (${p.graph.detail})` : ""}`, fix: `Run \`${LADYBUG_INSTALL}\` (or install it beside behold).` },
    { name: "credential-source", status: "pass", detail: `\`behold index aws\` would read credentials from ${p.credentialSource}; nothing was called to check` },
  ];
}

const list = (xs: readonly string[]): string => xs.join(", ");

const EMPTY_KUBECONFIG: Kubeconfig = { contexts: new Map(), servers: new Map() };

/** A long list, cut to a readable few — an operator with 14 kubeconfig
 * contexts doesn't need all of them inside a fix line. */
function summarize(xs: readonly string[], max = 4): string {
  return xs.length <= max ? list(xs) : `${list(xs.slice(0, max))}, +${xs.length - max} more`;
}

/** Member label for a detail line: the relative dir inside an estate, and
 * nothing at all for a single project (where there's only one target and
 * naming it every time is noise). */
function labelFor(root: string, target: string, estate: boolean): string {
  if (!estate) return "";
  const rel = relative(root, target);
  return `${rel || "."}: `;
}

/** The chant line: the install behold will actually shell for each target, and
 * its version against behold's declared floor. A project with no chant of its
 * own is the #1 first-touch failure — behold falls back to its own bundled
 * chant, which carries none of the project's lexicons, and the failure surfaces
 * much later as an opaque graph error. */
function chantCheck(root: string, targets: string[], estate: boolean): DoctorCheck {
  // #369: an estate of only non-chant members has no chant to shell, and a
  // pass over an empty list would read as one.
  if (!targets.length) return { name: "chant", status: "pass", detail: "no chant members — nothing for behold to shell" };
  const floor = chantFloor();
  const resolutions = targets.map((t) => ({ target: t, res: resolveChant(t) }));
  const missing = resolutions.filter(({ res }) => res.source !== "project");
  const describe = ({ target, res }: { target: string; res: ChantResolution }): string =>
    `${labelFor(root, target, estate)}${res.source === "project" ? `chant ${res.version ?? "(unknown version)"}` : "no chant installed"}`;
  if (missing.length) {
    return {
      name: "chant",
      status: "fail",
      detail: `${list(resolutions.map(describe))} — behold shells the project's own chant`,
      fix: `Run \`npm install\` in ${list(missing.map(({ target }) => relative(root, target) || target))}`,
    };
  }
  const stale = resolutions.filter(({ res }) => !meetsFloor(res.version, floor));
  const versions = list(resolutions.map(describe));
  if (stale.length) {
    return {
      name: "chant",
      status: "warn",
      detail: `${versions} — below behold's floor ${floor}`,
      fix: "Bump @intentius/chant in the project (`npm install @intentius/chant@latest`) — older versions observe less.",
    };
  }
  return { name: "chant", status: "pass", detail: `${versions}${floor ? ` (behold's floor ${floor})` : ""}` };
}

/** #691: one line per chant read behold makes (src/chant-floors.ts), each with
 * the chant version of the project (every chant member of an estate) and
 * whether the read's floor is met. An unmet floor is a warn: the pane that
 * needs the read says so and the rest of behold works. */
export function floorChecks(root: string, targets: string[], estate: boolean): DoctorCheck[] {
  if (!targets.length) return [];
  const resolutions = targets.map((t) => ({ target: t, res: resolveChant(t) }));
  const have = list(resolutions.map(({ target, res }) => `${labelFor(root, target, estate)}chant ${res.version ?? "(unknown version)"}`));
  return CHANT_FLOORS.map((f): DoctorCheck => {
    const behind = resolutions.filter(({ res }) => !floorMet(f, res.version));
    const head = `${f.read}: needs chant ${f.floor} (${f.adds}); ${have}`;
    return behind.length
      ? { name: "floor", status: "warn", detail: `${head}, not met`, fix: `Upgrade @intentius/chant to ${f.floor} or newer in ${list(behind.map(({ target }) => relative(root, target) || target))}; ${f.degraded ? `until then ${f.degraded}` : `the pane that needs the ${f.read} stays off until then`}.` }
      : { name: "floor", status: "pass", detail: `${head}, met` };
  });
}

/** The lexicons line: what the config declares against what's installed. A
 * declared-but-missing lexicon is the same "not-installed" chant would raise
 * at graph time, said before a graph route has to. */
function lexiconCheck(root: string, declared: Map<string, string[]>, estate: boolean): DoctorCheck {
  const missing: string[] = [];
  const found: string[] = [];
  for (const [target, lexicons] of declared) {
    const label = labelFor(root, target, estate);
    for (const r of resolveLexicons(target, lexicons)) {
      (r.installed ? found : missing).push(`${label}${r.lexicon}${r.installed && r.version ? ` ${r.version}` : ""}`);
    }
  }
  if (missing.length) {
    return {
      name: "lexicons",
      status: "fail",
      detail: `declared but not installed: ${list(missing)}${found.length ? ` (installed: ${list(found)})` : ""}`,
      fix: "Run `npm install` in the project — chant can't graph source importing a lexicon it can't resolve.",
    };
  }
  if (!found.length) {
    return { name: "lexicons", status: "pass", detail: "none declared" };
  }
  return { name: "lexicons", status: "pass", detail: `${found.length} installed: ${list(found)}` };
}

/**
 * The targets line (#430, M2 of #428): a lexicon behold draws but cannot aim.
 *
 * `SUBSTRATE_TARGET_VARS` (src/targets.ts) names four lexicons against the nine
 * behold draws, and that list is deliberately short — it withholds a lexicon
 * until chant can actually be pointed at an emulator for it. The module also
 * names the cost of that discipline in its own header: "a landed chant change
 * leaves a stale omission here until someone notices; #125 was exactly that",
 * which left behold showing a floci-gcp pill it had no way to aim a read at.
 *
 * "Until someone notices" was the whole detector. This is a line someone reads.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS CANNOT DO, stated because the gap is the interesting part. The
 * honest check is "chant can route this lexicon and behold does not list it",
 * and behold cannot ask that question. Since chant 0.61 the endpoint variable
 * is declared by the LEXICON PLUGIN (`endpointEnvVarsFor`, chant's
 * live-endpoint.ts) rather than by a table in core, and behold installs none of
 * those plugins — the served project does. No chant CLI reports them either:
 * `lifecycle whoami --json` answers identity per lexicon and says nothing about
 * endpoints.
 *
 * So this warns on the weaker question it CAN answer — the project declares a
 * lexicon this list omits — and says plainly that it may be over-reporting,
 * because a lexicon chant genuinely cannot route belongs absent. A stale
 * omission and a deliberate one look the same from here, and a line that says
 * so is still better than the silence #125 shipped in. The real fix is upstream:
 * a chant surface that reports each lexicon's endpoint variable.
 * ---------------------------------------------------------------------------
 */
function targetCheck(declared: Map<string, string[]>): DoctorCheck {
  const lexicons = [...new Set([...declared.values()].flat())].sort();
  const routable = new Set(SUBSTRATE_TARGET_VARS.map((t) => t.lexicon));
  // A lexicon that resolves its target from chant.config is not a stale
  // omission — it is a finished one, and src/targets.ts says which.
  const unlisted = lexicons.filter((l) => !routable.has(l) && !(l in NO_AMBIENT_TARGET));
  if (!lexicons.length) return { name: "targets", status: "pass", detail: "no lexicon declared — nothing to aim" };
  if (!unlisted.length) {
    const settled = lexicons.filter((l) => l in NO_AMBIENT_TARGET);
    const aimable = lexicons.filter((l) => routable.has(l));
    const parts = [
      ...(aimable.length ? [`${list(aimable)} can be aimed at an emulator`] : []),
      ...(settled.length ? [`${list(settled)} bind from chant.config by design`] : []),
    ];
    return { name: "targets", status: "pass", detail: parts.join("; ") };
  }
  return {
    name: "targets",
    status: "warn",
    detail: `no emulator target for ${list(unlisted)} — the picker cannot aim a read at one, which is correct if chant cannot route it either`,
    fix: "If chant can point that lexicon at an emulator, add it to SUBSTRATE_TARGET_VARS (src/targets.ts); if not, nothing to do — the omission is the honest answer.",
  };
}

/** The envs line: what the env picker will infer. No envs is not broken — it
 * means no live overlay, stated plainly instead of discovered by an empty
 * dropdown. */
function envCheck(envs: string[], serveArg: string): DoctorCheck {
  if (!envs.length) {
    return {
      name: "envs",
      status: "warn",
      detail: "no environments declared — the declared graph serves, but there is no live overlay to pick",
      fix: "Declare `environments` (or `k8s.profiles`) in chant.config.ts, then serve with `--env <name>`.",
    };
  }
  return { name: "envs", status: "pass", detail: `${list(envs)} — \`behold serve ${serveArg} --env ${envs[0]}\` for the live overlay` };
}

/** The kube line: the context chant will bind per environment, and whether the
 * ambient context agrees with it.
 *
 * Never a fail. A project whose cluster is unreachable still has a declared
 * graph worth serving, and having no kubeconfig at all is an ordinary state
 * for a project served source-only. The mismatch case is a warn rather than silence
 * because chant refuses a live read outright when the ambient context differs
 * from the declared binding (chant#1100) — an opaque "unobserved" downstream.
 */
function kubeCheck(lexicons: string[], profiles: K8sProfiles, envs: string[], kubeconfig: Kubeconfig): DoctorCheck {
  if (!lexicons.includes("k8s") && !lexicons.includes("helm")) {
    return { name: "kube", status: "pass", detail: "no k8s or helm lexicon — no cluster binding to check" };
  }
  const ambient = kubeconfig.currentContext;
  if (!kubeconfig.contexts.size) {
    return {
      name: "kube",
      status: "warn",
      detail: "no kubeconfig readable (none on this machine, or it has no contexts) — the declared graph still serves",
      fix: "Point KUBECONFIG at your cluster's kubeconfig (or put one at ~/.kube/config), or run `behold demo k8s` for a throwaway k3d one.",
    };
  }
  const bound = envs.filter((e) => profiles[e]?.context);
  if (!bound.length) {
    return {
      name: "kube",
      status: "warn",
      detail: `no k8s.profiles binding — chant falls back to the ambient current-context${ambient ? ` (${ambient})` : " (none set)"}`,
      fix: "Declare `k8s.profiles.<env>.context` in chant.config.ts so the cluster the reads hit is explicit, not ambient.",
    };
  }
  const lines: string[] = [];
  const unresolved: string[] = [];
  const mismatched: string[] = [];
  for (const env of bound) {
    const context = profiles[env]!.context!;
    const target = resolveK8sTarget(profiles, env, kubeconfig);
    if (!target) {
      unresolved.push(`${env}: ${context}`);
      continue;
    }
    lines.push(`${env}: ${target.label} at ${target.endpoint}`);
    if (ambient && ambient !== target.label) mismatched.push(`${env}: ${target.label}`);
  }
  if (unresolved.length) {
    return {
      name: "kube",
      status: "warn",
      detail: `context not in the kubeconfig — ${list(unresolved)}${lines.length ? `; bound: ${list(lines)}` : ""}`,
      fix: `Add the context to your kubeconfig, or point k8s.profiles at one you have (${summarize([...kubeconfig.contexts.keys()])}).`,
    };
  }
  if (mismatched.length) {
    return {
      name: "kube",
      status: "warn",
      detail: `bound ${list(lines)}, but the ambient current-context is ${ambient} — chant refuses a live read on a mismatch`,
      fix: `Run \`kubectl config use-context ${mismatched[0]!.split(": ")[1]}\` before the live overlay.`,
    };
  }
  return { name: "kube", status: "pass", detail: `bound ${list(lines)}` };
}

/** The substrates line: exactly what `/api/substrates` would report, without
 * starting a server. Never a fail — a down emulator costs the live half, not
 * the graph. */
function substrateCheck(substrates: Substrate[]): DoctorCheck {
  if (!substrates.length) return { name: "substrates", status: "pass", detail: "none needed by this project" };
  const detail = list(substrates.map((s) => `${s.label} ${s.status}`));
  const down = substrates.filter((s) => s.status === "down" || s.status === "blocked");
  if (!down.length) return { name: "substrates", status: "pass", detail };
  const named = down.map((s) => `${s.label} (${s.bringUp ? `${s.bringUp.cmd} ${s.bringUp.args.join(" ")}` : s.detail})`);
  return {
    name: "substrates",
    status: "warn",
    detail,
    fix: `Bring up: ${list(named)} — or \`behold serve <dir> --local\`, which boots the project's own emulators (needs Docker).`,
  };
}

/** The ops line: the committed Ops behold can trigger, and whether chant's MCP
 * (where the mutating tools live) is reachable at all — it is the project's own
 * chant that serves it, so a missing install takes the act loop with it. */
function opsCheck(root: string, ops: OpInfo[], chantSource: ChantResolution["source"], estate: boolean): DoctorCheck {
  const mcp =
    chantSource === "project"
      ? "chant MCP available (the project's own chant)"
      : "chant MCP unavailable until the project's chant is installed";
  // #489: a terragucci repo is applied by its pipeline; an Op behold could
  // trigger here is exactly what it must not offer.
  const tg = terragucciConfig(root);
  if (tg) {
    return {
      name: "ops",
      status: "pass",
      detail: `a terragucci repo (${relative(root, tg) || tg}): applied by its pipeline only, so behold offers no Deploy, Op run or approve here`,
    };
  }
  if (!ops.length) {
    return {
      name: "ops",
      status: "warn",
      detail: `no committed Ops (*.op.ts) — behold can show drift but has nothing to trigger; ${mcp}`,
      fix: "Add an ApplyOp (code to cloud) or ReconcileOp (cloud to PR) under ops/ — behold triggers your Ops, it holds no apply creds.",
    };
  }
  const names = ops.map((o) => `${labelFor(root, o.dir, estate)}${o.name} (${o.kind})`);
  return { name: "ops", status: "pass", detail: `${ops.length} committed: ${list(names)}; ${mcp}` };
}

/**
 * The choudoufu line (#369), only on an estate with a choudoufu member: the
 * binary — `choudoufu` from PATH or the one `CHOUDOUFU_BIN` names (#388), and
 * the line prints which answered — at the floor, checked by the FIELD `version -json`
 * carries, since the floor's fields landed on choudoufu main before a release
 * did — then each member's own `live-check -json`, offline, for whether its
 * rungs came from provider schemas or from choudoufu's built-in table. The
 * second is a warn with the `init` remedy: the estate serves either way, the
 * cards say which table answered, and behold does not run `init` in a
 * served project.
 */
async function choudoufuCheck(root: string, members: { dir: string; abs: string }[], probe: NonNullable<DoctorProbes["choudoufu"]>): Promise<DoctorCheck> {
  const v = probe.version();
  if (!v) {
    return {
      name: "choudoufu",
      status: "fail",
      detail: `${members.length} choudoufu member${members.length === 1 ? "" : "s"} (${list(members.map((m) => m.dir))}), and no choudoufu: \`${choudoufuBinary()}\` does not answer \`version -json\``,
      fix: `Install choudoufu ${CHOUDOUFU_FLOOR} or newer (https://github.com/INTENTIUS/choudoufu) and put it on PATH, or point CHOUDOUFU_BIN at a build from main.`,
    };
  }
  if (!choudoufuMeetsFloor(v)) {
    const said = v.forkField ? `choudoufu ${v.version}` : `a choudoufu whose \`version -json\` carries no \`choudoufu_version\` (v0.15.0 or older)`;
    return {
      name: "choudoufu",
      status: "fail",
      detail: `${said} at ${v.bin} — below behold's floor ${CHOUDOUFU_FLOOR}, whose \`-json\` documents carry the fields behold reads (schemas, identity, choudoufu_version)`,
      fix: `Upgrade choudoufu to ${CHOUDOUFU_FLOOR} or newer (a build from main after 2026-09-08 also carries them).`,
    };
  }
  const reads = await Promise.all(members.map(async (m) => ({ m, parsed: await probe.liveCheck(m.abs) })));
  const failed = reads.filter((r) => !r.parsed.ok);
  // #388: which binary answered, always — `choudoufu` from PATH, or whatever
  // CHOUDOUFU_BIN named, which is how a build from main is used before a
  // release carries the floor's fields.
  const which = `choudoufu ${v.version || "dev build"}${v.upstream ? ` (on OpenTofu ${v.upstream})` : ""} at ${v.bin}`;
  if (failed.length) {
    return {
      name: "choudoufu",
      status: "fail",
      detail: `${which}; ${list(failed.map((r) => `${r.m.dir}: ${(r.parsed as { ok: false; refusal: { error: string } }).refusal.error}`))}`,
      fix: (failed[0]!.parsed as { ok: false; refusal: { remedy: string } }).refusal.remedy,
    };
  }
  const builtin = reads.filter((r) => r.parsed.ok && r.parsed.doc.schemas === "builtin");
  const perMember = list(reads.map((r) => `${r.m.dir}: schemas ${r.parsed.ok ? r.parsed.doc.schemas : "?"}`));
  if (builtin.length) {
    return {
      name: "choudoufu",
      status: "warn",
      detail: `${which}; ${perMember} — a member without provider schemas gets its rungs from choudoufu's built-in table, which reads every taggable type as declaration-carried`,
      fix: `Run \`choudoufu init -input=false\` in ${list(builtin.map((r) => r.m.dir))} (behold does not run it for you).`,
    };
  }
  return { name: "choudoufu", status: "pass", detail: `${which}; ${perMember}` };
}

/**
 * The terraform line (#384), only on an estate with a terraform member: is the
 * reader here at all, and what did root discovery find.
 *
 * The reader is two packages behold installs as dependencies (#909, see
 * src/terraform-member.ts's header). An install that skipped or pruned them
 * would draw an empty graph with exit 0, so their absence is a fail with the
 * one install line, exactly as a missing choudoufu binary is. The roots are
 * a pass that says what will be drawn and what was skipped, because a root
 * missing from the picture should be findable here rather than by counting
 * boxes.
 */
function terraformCheck(members: { dir: string; abs: string }[], probe: NonNullable<DoctorProbes["terraform"]>): DoctorCheck {
  const state = probe.reader();
  const scans = members.map((m) => ({ m, scan: probe.roots(m.abs) }));
  const perMember = list(
    scans.map(({ m, scan }) => {
      const skipped = scan.skipped.length ? `, ${scan.skipped.length} skipped (${list(scan.skipped.map((s) => s.dir))})` : "";
      return `${m.dir}: ${scan.roots.length} root${scan.roots.length === 1 ? "" : "s"} (${list(scan.roots.map((r) => r.name))})${skipped}`;
    }),
  );
  if (state.refusal) {
    return { name: "terraform", status: "fail", detail: `${state.refusal.error} ${perMember}`, fix: state.refusal.remedy };
  }
  const reader = `${TERRAFORM_LEXICON_PKG} ${state.lexicon.version || "dev"} (${HCL_PARSER_PKG} ${state.parser.version || "dev"})`;
  return { name: "terraform", status: "pass", detail: `${reader}; ${perMember}` };
}

/** A declared workspace in the shape the rest of `diagnose` reads: the members
 * behold draws, by the declaration's own kinds. */
function workspaceShape(ws: Workspace): ReturnType<typeof detectProjectShape> {
  return { kind: "estate", members: drawnMembers(ws).map((m) => ({ dir: m.dir, kind: m.kind as never })) };
}

/**
 * The project line for a declared workspace (#464): which chant listed it,
 * what is drawn, what chant cannot read (a warn with the reason code, since
 * those members draw as an unreadable box rather than their resources), what
 * is listed and never drawn, and a `.behold.json` member list the declaration
 * now overrides (ws-015).
 */
export function workspaceCheck(ws: Workspace, beholdMembers: boolean): DoctorCheck {
  const drawn = drawnMembers(ws);
  const unreadable = unreadableMembers(ws);
  const undrawn = undrawnMembers(ws);
  const parts = [
    `chant workspace ${ws.name} (${ws.file}, listed by chant ${ws.chant}): ${drawn.length} of ${ws.members.length} members drawn: ${list(drawn.map((m) => `${m.name} (${m.kind})`))}`,
    ...(unreadable.length ? [`unreadable: ${list(unreadable.map((m) => `${m.name} ${m.reason!.code}: ${m.reason!.message}`))}`] : []),
    ...(undrawn.length ? [`listed, not drawn: ${list(undrawn.map((m) => `${m.name} (${m.kind})`))}`] : []),
    ...(beholdMembers ? [".behold.json also lists members, which are ignored beside the declaration"] : []),
  ];
  const warn = unreadable.length > 0 || beholdMembers;
  const fix = [
    ...(unreadable.length ? ["`chant workspace check` says what each unreadable member needs."] : []),
    ...(beholdMembers ? ["Delete `members` from .behold.json; chant.workspace.json lists them now."] : []),
  ].join(" ");
  return { name: "project", status: warn ? "warn" : "pass", detail: parts.join("; "), ...(warn ? { fix } : {}) };
}

/**
 * Diagnose a directory. Read-only; resolves every fact through the module the
 * server reads it from. A directory that is neither a chant project nor an
 * estate root returns the single `project` fail — every later line would be a
 * report about nothing.
 */
export async function diagnose(dir: string, probes: DoctorProbes = {}): Promise<DoctorReport> {
  const root = resolve(dir);
  const behold = beholdVersion();
  // #464: a root with a chant.workspace.json is a declared workspace; its
  // members are chant's list, not behold's probes.
  const listing = hasDeclaration(root) ? await (probes.readWorkspace ?? readWorkspace)(root) : undefined;
  if (listing && !listing.ok) {
    return {
      behold,
      dir: root,
      kind: "estate",
      ok: false,
      checks: [{ name: "project", status: "fail", detail: listing.refusal.error, fix: listing.refusal.remedy }],
    };
  }
  // #489: a declaration with no members declares nothing to draw (terragucci
  // writes one for its gates), so the directory is diagnosed as `serve` reads
  // it: the way it would be without a declaration.
  const listed = listing?.ok ? listing.workspace : undefined;
  const workspace = listed && listed.members.length > 0 ? listed : undefined;
  const emptyDeclaration = listed && !workspace ? `${listed.file} (workspace ${listed.name}) declares no members, so behold reads the directory as it would without one; ` : "";
  const shape = workspace ? workspaceShape(workspace) : detectProjectShape(root);

  // #368: a declared member behold cannot serve — a kind it does not know, or
  // a directory that fails its declared kind's probe — is a fail with the
  // reason, never a member silently missing from the list below.
  const invalid = shape.invalidMembers ?? [];
  const invalidDetail = invalid.map((m) => `${m.dir} — ${m.invalid}`);
  const kindsFix = `Member kinds this behold reads: ${registeredMemberKinds().join(", ")}. Fix or remove the entry in .behold.json \`members\`.`;

  if (shape.kind === "none") {
    return {
      behold,
      dir: root,
      kind: "none",
      ok: false,
      checks: [
        invalid.length
          ? {
              name: "project",
              status: "fail",
              detail: `no chant.config.ts here, and no servable estate member — every declared member is invalid: ${list(invalidDetail)}`,
              fix: kindsFix,
            }
          : {
              name: "project",
              status: "fail",
              detail: `${emptyDeclaration}no chant.config.ts here, and no estate members declared (.behold.json \`members\`, or npm workspaces)`,
              fix: "Point behold at a chant project (`behold doctor <dir>`), or run `behold demo` for a bundled working example.",
            },
      ],
    };
  }

  const estate = shape.kind === "estate";
  const members = (shape.members ?? []).map((m) => ({ ...m, abs: resolve(root, m.dir) }));
  const targets = estate ? members.map((m) => m.abs) : [root];
  // A workspace whose members are all listed-not-drawn has no target; the
  // root is what the remaining lines ask instead of crashing on undefined.
  const primary = targets[0] ?? root;
  // The chant-shaped lines (the chant install, the lexicons, the envs) ask
  // only the members that are chant projects; another kind has its own line.
  const chantTargets = estate ? members.filter((m) => m.kind === "chant").map((m) => m.abs) : [root];

  const memberList = list(members.map((m) => `${m.dir} (${m.kind})`));
  const membersFrom = shape.membersFrom === "behold-config" ? ".behold.json members" : "npm workspaces";
  // #387: a directory that is itself a member was named by nothing, so the
  // line says what it is rather than "estate of 1 members (npm workspaces)".
  const estateDetail =
    shape.membersFrom === "itself"
      ? `a ${members[0]!.kind} member — the directory itself, no member list${shape.estateRoots?.length ? `; its ${shape.estateRoots.length} estate root${shape.estateRoots.length === 1 ? "" : "s"} (${list(shape.estateRoots)}) are read as choudoufu members` : ""}`
      : `estate of ${members.length} members (${membersFrom}): ${memberList}`;
  const projectCheck: DoctorCheck = workspace
    ? workspaceCheck(workspace, !!loadBeholdConfig(root).members)
    : estate
    ? invalid.length
      ? {
          name: "project",
          status: "fail",
          detail: `${estateDetail}; invalid: ${list(invalidDetail)}`,
          fix: kindsFix,
        }
      : { name: "project", status: "pass", detail: `${emptyDeclaration}${estateDetail}` }
    : { name: "project", status: "pass", detail: `${emptyDeclaration}chant project (${relative(root, shape.configFile!)})` };

  // One config read per chant target, shared by the lexicon/env/kube lines —
  // the same `detectProject` the server's pickers are built from.
  const infos = await Promise.all(chantTargets.map(async (t) => ({ target: t, info: await detectProject(t) })));
  const declared = new Map(infos.map(({ target, info }) => [target, info.lexicons] as const));
  const lexicons = [...new Set(infos.flatMap(({ info }) => info.lexicons))];
  const envs = [...new Set(infos.flatMap(({ info }) => info.environments))];
  const profiles: K8sProfiles = {};
  for (const { info } of infos) for (const [env, p] of Object.entries(info.k8sProfiles ?? {})) profiles[env] ??= p;

  const kubeconfig = lexicons.includes("k8s") || lexicons.includes("helm") ? await (probes.loadKubeconfig ?? loadKubeconfig)() : EMPTY_KUBECONFIG;
  const kube = kubeCheck(lexicons, profiles, envs, kubeconfig);
  // The bound context threads into the substrate probe exactly as it does in
  // the server's /api/substrates route — so the Helm pill names the project's
  // cluster, not whatever the operator's shell last pointed at.
  const boundContext = resolveK8sTarget(profiles, envs[0], kubeconfig)?.label;
  const substrates = await (probes.detectSubstrates ?? detectSubstrates)(primary, false, boundContext);

  const checks: DoctorCheck[] = [
    projectCheck,
    chantCheck(root, chantTargets, estate),
    ...floorChecks(root, chantTargets, estate),
    lexiconCheck(root, declared, estate),
    targetCheck(declared),
    // An estate root is not itself servable — the hint has to name its members
    // (`behold serve a b c`, #31), which is what a stranger would otherwise
    // discover by having the root serve nothing. The `.` member (#387) is the
    // directory, so the hint stays the directory.
    envCheck(envs, estate ? shape.members!.map((m) => (m.dir === "." ? dir.replace(/\/$/, "") : `${dir.replace(/\/$/, "")}/${m.dir}`)).join(" ") : dir),
    kube,
    substrateCheck(substrates),
    opsCheck(root, discoverEstateOps(targets), resolveChant(primary).source, estate),
  ];
  const choudoufuMembers = members.filter((m) => m.kind === "choudoufu");
  if (choudoufuMembers.length) {
    const probe = probes.choudoufu ?? { version: () => choudoufuVersion(), liveCheck: (d: string) => readLiveCheck(d) };
    // behold#1272: roots found under a repository served whole are read from files alone without the engine, so its absence is a warn there.
    const found = new Set(shape.estateRoots ?? []);
    if (choudoufuMembers.every((m) => found.has(m.dir)) && !probe.version()) {
      checks.push({
        name: "choudoufu",
        status: "warn",
        detail: `${choudoufuMembers.length} estate root${choudoufuMembers.length === 1 ? "" : "s"} under the served directory (${list(choudoufuMembers.map((m) => m.dir))}) would be read through the engine, and no choudoufu answers: \`${choudoufuBinary()}\` does not answer \`version -json\`, so they are read from files alone`,
        fix: `Install choudoufu ${CHOUDOUFU_FLOOR} or newer (https://github.com/INTENTIUS/choudoufu) and put it on PATH, or point CHOUDOUFU_BIN at a build from main.`,
      });
    } else checks.push(await choudoufuCheck(root, choudoufuMembers, probe));
  }
  const terraformMembers = members.filter((m) => m.kind === "terraform");
  if (terraformMembers.length) {
    checks.push(terraformCheck(terraformMembers, probes.terraform ?? { reader: () => terraformReaderState(), roots: (d) => discoverTerraformRoots(d, { withoutEstateRoots: true }) }));
  }

  // behold#1245: a cloudformation member that names deployed stacks needs a region and credentials on this machine.
  if (workspace) {
    checks.push(...stackChecks(workspace.members.filter((m) => m.kind === "cloudformation").map((m) => ({ name: m.name, dir: m.dir, abs: m.abs })), { root, chantVersion: resolveChant(root).version }));
  }

  const peers = await (probes.indexPeers ?? realIndexPeers)();
  if (peers) checks.push(...indexPeerChecks(peers));

  const retired = tiersRetiredCheck(root, chantTargets);
  if (retired) checks.push(retired);
  const retiredExec = executorRetiredCheck(root, chantTargets);
  if (retiredExec) checks.push(retiredExec);

  return { behold, dir: root, kind: shape.kind, ok: !checks.some((c) => c.status === "fail"), checks };
}

/** #470: a `.behold.json` `tiers` block is no longer read; the tier axis is a
 * `chant.config.ts` `buildParams` entry with a string `enum`. A warn, only
 * where a file still carries the block, so the picker does not go missing
 * without a word. */
export function tiersRetiredCheck(root: string, dirs: readonly string[]): DoctorCheck | undefined {
  const carrying = [...new Set([root, ...dirs])].filter((d) => hasRetiredTiers(d));
  if (!carrying.length) return undefined;
  return {
    name: "tiers",
    status: "warn",
    detail: `.behold.json \`tiers\` is no longer read (#470): ${list(carrying.map((d) => relative(root, d) || "."))}`,
    fix: "Declare the tier in chant.config.ts as a build-time parameter, e.g. `buildParams: { tier: { type: \"string\", enum: [\"light\", \"production\"], env: \"LOOM_TIER\" } }`, read it with `params.tier` from @intentius/chant/params, and delete `tiers` from .behold.json.",
  };
}

/** #470: a `.behold.json` `executor` block is no longer read; the forge and
 * workflow that deploy an environment are declared on the member's
 * `chant.config.ts` environment entry (chant 0.124.47, chant#4402). A warn,
 * only where a file still carries the block: until it moves, the env no
 * longer routes away from this machine. */
export function executorRetiredCheck(root: string, dirs: readonly string[]): DoctorCheck | undefined {
  const carrying = [...new Set([root, ...dirs])].map((d) => ({ d, x: retiredExecutorBlock(d) })).filter((c) => c.x);
  if (!carrying.length) return undefined;
  const first = carrying[0].x!;
  const env = Object.keys(first)[0];
  return {
    name: "executor",
    status: "warn",
    detail: `.behold.json \`executor\` is no longer read (#470), so these environments are no longer kept off this machine: ${list(carrying.map((c) => `${relative(root, c.d) || "."} (${Object.keys(c.x!).join(", ")})`))}`,
    fix: `Declare it on the environment entry in that member's chant.config.ts, e.g. \`environments: [{ name: ${JSON.stringify(env)}, executor: ${JSON.stringify(first[env])} }]\` (chant ${EXECUTOR_CHANT_FLOOR} or newer), and delete \`executor\` from .behold.json.`,
  };
}

/** Render a report for a terminal. Plain text, no colour: the output is meant
 * to be pasted into an issue as readily as read. */
export function formatReport(report: DoctorReport): string {
  const lines = [`behold doctor ${report.behold} — ${report.dir}`, ""];
  for (const c of report.checks) {
    lines.push(`  ${c.status.padEnd(4)}  ${c.name.padEnd(10)}  ${c.detail}`);
    if (c.fix) lines.push(`        ${"fix".padEnd(10)}  ${c.fix}`);
  }
  const tally = (s: CheckStatus): number => report.checks.filter((c) => c.status === s).length;
  lines.push("", `  ${tally("pass")} pass, ${tally("warn")} warn, ${tally("fail")} fail`, "");
  return lines.join("\n");
}
