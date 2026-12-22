/// <reference lib="dom" />
/**
 * behold#1324: own-policy.js, the folder page's check with a person's own
 * TypeScript policies. src/folder-page/policy.ts imports it, by its served
 * name, the first time a policy path holds a file that is not ready-made;
 * the ready-made sets never load it.
 *
 * One check:
 *
 *  1. Read the plan, with serve's checks (src/policy-plan.ts).
 *  2. Read the policy path's bundle root from the pick: its code and JSON
 *     files and nothing else, capped.
 *  3. Bundle them in the build worker, policy-build.js, with esbuild-wasm and
 *     chant's admission rules (src/folder-page/own-policy-build.ts). An
 *     import the page does not carry is refused, saying the policy runs with
 *     `behold serve`.
 *  4. Run the bundles in a new sandboxed frame, sandbox.html
 *     (src/folder-page/sandbox-frame.ts), which gets the plan as serve's
 *     sandbox gets it, the parsed document and nothing else, and answers
 *     each file's verdict. The frame is removed after the check.
 *  5. Replace every value the plan marks sensitive in what comes back, as
 *     serve does after chant answers (src/policy-check.ts).
 */
import { redactText, sensitiveTexts } from "../plan-redact.ts";
import { resourceChanges } from "../policy-change.ts";
import { declaredResources, readPlanText, type PolicyCheckRefusal } from "../policy-plan.ts";
import type { OwnBuildAnswer, OwnPolicyInput } from "./own-policy-build.ts";
import type { FileAnswer } from "./sandbox-frame.ts";
import type { Finding, ReadyMadeAnswer } from "./policy-run.ts";

/** The build worker and the frame's document, files of the bundle. */
export const POLICY_BUILD_JS = "policy-build.js";
export const SANDBOX_HTML = "sandbox.html";
/** The address the frame loads: Cloudflare serves `sandbox.html` at `/sandbox` (and redirects `/sandbox.html` there), and its `_headers` rule is for that path. */
export const SANDBOX_PATH = "sandbox";
/** Per policy file, as chant's `PLAN_POLICY_TIMEOUT_MS`. A test may set `__BEHOLD_POLICY_TIMEOUT_MS__` on the page to shorten it. */
export const OWN_POLICY_TIMEOUT_MS = 60_000;
/** The longest the build may take, esbuild's start included. */
export const OWN_POLICY_BUILD_TIMEOUT_MS = 60_000;
/** The most files, and bytes, the page reads from a policy path's bundle root. */
export const OWN_POLICY_FILES_MAX = 500;
export const OWN_POLICY_BYTES_MAX = 8 * 1024 * 1024;

const CODE_OR_JSON = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx|json)$/i;

/** A picked file as this module reads it. */
type Readable = Pick<File, "size" | "text">;
/** A file of the pick: a `File` from the input, or, behold#1322, a directory's file handle read through `getFile()`. */
export type Held = Readable | { getFile(): Promise<Readable> };

/** The file behind `h`, or undefined when a followed folder's file has gone since the scan. */
const readable = (h: Held): Promise<Readable | undefined> => ("getFile" in h ? h.getFile().catch(() => undefined) : Promise.resolve(h));

const SERVE_REMEDY = "Check this policy with `behold serve`.";
const failed = (error: string, texts: readonly string[]): ReadyMadeAnswer => ({
  ok: false,
  refusal: { error: redactText(`The policies could not be run.\n${error}`, texts), code: "plan-policy-failed", remedy: "Check this plan with `behold serve` to see what chant says." },
});
const servable = (error: string, texts: readonly string[]): ReadyMadeAnswer => ({ ok: false, refusal: { error: redactText(error, texts), code: "policy-runs-with-serve", remedy: SERVE_REMEDY } });

/** The bundle root's code and JSON files, read from the pick, or why they are not read. */
export async function ownPolicyInput(picked: ReadonlyMap<string, Held>, root: string, entries: string[]): Promise<{ input: OwnPolicyInput } | { refusal: PolicyCheckRefusal }> {
  const prefix = root ? `${root}/` : "";
  const named = [...picked.keys()].filter((p) => p.startsWith(prefix) && CODE_OR_JSON.test(p)).sort();
  if (named.length > OWN_POLICY_FILES_MAX) {
    return { refusal: { error: `${root || "The folder"} holds ${named.length} code and JSON files, more than this page bundles (${OWN_POLICY_FILES_MAX} files, ${OWN_POLICY_BYTES_MAX / 1024 / 1024} MiB).`, code: "policy-runs-with-serve", remedy: SERVE_REMEDY } };
  }
  const held = new Map<string, Readable>();
  for (const p of named) {
    const f = await readable(picked.get(p)!);
    if (f) held.set(p, f);
  }
  const paths = [...held.keys()];
  const bytes = paths.reduce((n, p) => n + held.get(p)!.size, 0);
  if (paths.length > OWN_POLICY_FILES_MAX || bytes > OWN_POLICY_BYTES_MAX) {
    return { refusal: { error: `${root || "The folder"} holds ${paths.length} code and JSON files (${Math.ceil(bytes / 1024)} KiB), more than this page bundles (${OWN_POLICY_FILES_MAX} files, ${OWN_POLICY_BYTES_MAX / 1024 / 1024} MiB).`, code: "policy-runs-with-serve", remedy: SERVE_REMEDY } };
  }
  const files: Record<string, string> = {};
  for (const p of paths) files[p] = await held.get(p)!.text();
  return { input: { root, entries, files } };
}

let builder: Worker | undefined;
let nextId = 0;

/** Bundle in the build worker, started at the first own check. */
function buildInWorker(input: OwnPolicyInput): Promise<OwnBuildAnswer> {
  return new Promise((resolve) => {
    builder ??= new Worker(`./${POLICY_BUILD_JS}`);
    const w = builder;
    const id = ++nextId;
    const done = (a: OwnBuildAnswer) => {
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      w.removeEventListener("error", onError);
      resolve(a);
    };
    const onMessage = (e: MessageEvent<{ id: number; answer: OwnBuildAnswer }>) => {
      if (e.data && e.data.id === id) done(e.data.answer);
    };
    const onError = (e: ErrorEvent) => {
      e.preventDefault();
      if (builder === w) builder = undefined;
      done({ ok: false, serve: false, error: `the policy build worker failed: ${e.message || "no reason given"}` });
    };
    const timer = setTimeout(() => {
      w.terminate();
      if (builder === w) builder = undefined;
      done({ ok: false, serve: false, error: `bundling the policies was stopped after ${OWN_POLICY_BUILD_TIMEOUT_MS / 1000} s` });
    }, OWN_POLICY_BUILD_TIMEOUT_MS);
    w.addEventListener("message", onMessage);
    w.addEventListener("error", onError);
    w.postMessage({ id, input });
  });
}

/** Run the bundles in a new sandboxed frame, which is removed afterwards. Each file's answer, in order, up to the first that failed. */
/** How long after the frame's `load` its script may take to say it runs. */
const FRAME_START_MS = 3_000;

export function runInFrame(bundles: Array<{ file: string; code: string }>, plan: unknown, timeoutMs: number, subject = "plan policy"): Promise<FileAnswer[] | { error: string }> {
  const sandbox = subject === "plan policy" ? "policy sandbox" : "sandbox";
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.title = sandbox;
    frame.style.display = "none";
    frame.src = `./${SANDBOX_PATH}`;
    const channel = new MessageChannel();
    let done = false;
    const finish = (a: FileAnswer[] | { error: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      removeEventListener("message", onReady);
      channel.port1.close();
      frame.remove();
      resolve(a);
    };
    let ready = false;
    const onReady = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && (e.data as { kind?: unknown } | null)?.kind === "behold-sandbox-ready") ready = true;
    };
    addEventListener("message", onReady);
    // Each file has its own limit in the frame; this one holds when the frame itself does not answer.
    const timer = setTimeout(() => finish({ error: `the ${sandbox} did not answer within ${Math.round((timeoutMs * bundles.length + 15_000) / 1000)} s` }), timeoutMs * bundles.length + 15_000);
    channel.port1.onmessage = (e: MessageEvent) => {
      const m = e.data as { kind?: unknown; results?: unknown } | null;
      finish(m && m.kind === "behold-policy-results" && Array.isArray(m.results) ? (m.results as FileAnswer[]) : { error: `the ${sandbox} answered something that is not a result` });
    };
    frame.addEventListener(
      "load",
      () => {
        const send = () => {
          if (!frame.contentWindow) return finish({ error: `the ${sandbox} did not load` });
        // The frame's origin is opaque, so "*" is the only target that reaches it; what is sent is the plan the policy is given, as serve gives it.
          frame.contentWindow.postMessage({ kind: "behold-policy-run", bundles, plan, timeoutMs, subject }, "*", [channel.port2]);
        };
        // The frame's script says it runs as it starts, before `load`. One that has not was blocked, or is not the page's own.
        const start = Date.now();
        const wait = () => {
          if (done) return;
          if (ready) return send();
          if (Date.now() - start > FRAME_START_MS) return finish({ error: `the ${sandbox} did not start: the browser blocked it, or the page's files changed since it was opened. Reload the page` });
          setTimeout(wait, 20);
        };
        wait();
      },
      { once: true },
    );
    document.body.append(frame);
  });
}

const isFinding = (x: unknown): x is Finding =>
  !!x && typeof x === "object" && typeof (x as Finding).rule === "string" && typeof (x as Finding).resource === "string" && typeof (x as Finding).message === "string";
const isVerdict = (v: unknown): v is { denials: Finding[]; warnings: Finding[] } =>
  !!v && typeof v === "object" && Array.isArray((v as { denials?: unknown }).denials) && Array.isArray((v as { warnings?: unknown }).warnings) && (v as { denials: unknown[] }).denials.every(isFinding) && (v as { warnings: unknown[] }).warnings.every(isFinding);

/** The steps a check takes, swappable in a test. */
export interface OwnPolicySteps {
  build(input: OwnPolicyInput): Promise<OwnBuildAnswer>;
  run(bundles: Array<{ file: string; code: string }>, plan: unknown, timeoutMs: number): Promise<FileAnswer[] | { error: string }>;
}

const pageSteps: OwnPolicySteps = { build: buildInWorker, run: runInFrame };

/** The check with own policies: `root` and `entries` as src/folder-page/policy-files.ts's `policyFilesAt` gives them. */
export async function runOwnPolicyCheck(
  picked: ReadonlyMap<string, Held>,
  plan: Readable,
  planRel: string,
  root: string,
  entries: string[],
  steps: OwnPolicySteps = pageSteps,
): Promise<ReadyMadeAnswer> {
  const read = readPlanText(planRel, await plan.text());
  if (!read.ok) return read;
  const doc = read.doc;
  const texts = sensitiveTexts(doc);
  const gathered = await ownPolicyInput(picked, root, entries);
  if ("refusal" in gathered) return { ok: false, refusal: gathered.refusal };
  const built = await steps.build(gathered.input);
  if (!built.ok) return built.serve ? servable(built.error, texts) : failed(built.error, texts);
  const set = (globalThis as { __BEHOLD_POLICY_TIMEOUT_MS__?: unknown }).__BEHOLD_POLICY_TIMEOUT_MS__;
  const timeoutMs = typeof set === "number" && set > 0 ? set : OWN_POLICY_TIMEOUT_MS;
  const ran = await steps.run(built.bundles, doc, timeoutMs);
  if (!Array.isArray(ran)) return failed(ran.error, texts);
  const denials: Finding[] = [];
  const warnings: Finding[] = [];
  for (const [i, b] of built.bundles.entries()) {
    const a = ran[i];
    if (!a) return failed(`plan policy ${b.file}: the sandbox gave no answer for it`, texts);
    if (!a.ok) return failed(a.error, texts);
    if (!isVerdict(a.verdict)) return failed(`${b.file}: the policy's answer is not a verdict`, texts);
    denials.push(...a.verdict.denials);
    warnings.push(...a.verdict.warnings);
  }
  const clean = (x: Finding): Finding => ({ rule: redactText(x.rule, texts), resource: redactText(x.resource, texts), message: redactText(x.message, texts) });
  return {
    ok: true,
    result: {
      denials: denials.map(clean),
      warnings: warnings.map(clean),
      declared: declaredResources(doc).map((a) => redactText(a, texts)),
      changes: resourceChanges(doc, [...denials, ...warnings].map((x) => x.resource), texts),
    },
  };
}
