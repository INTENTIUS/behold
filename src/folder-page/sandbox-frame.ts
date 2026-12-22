/// <reference lib="dom" />
/**
 * behold#1324: the script of sandbox.html, the frame a person's own policies
 * and a chant project's TypeScript (behold#1345) run in. scripts/folder-page/bundle.ts inlines it in the frame's document,
 * and the frame's content security policy allows this script by its hash and
 * no other (SANDBOX_CSP).
 *
 * The page loads the frame with `sandbox="allow-scripts"` and no
 * `allow-same-origin`, so it has an opaque origin: it cannot read the page's
 * DOM, storage or picked folder. Its policy has `connect-src 'none'`,
 * `default-src 'none'` and a hash as its only script source, and a worker
 * started from a `blob:` address inherits that policy (MDN, "Using Web
 * Workers", Content security policy), so nothing in the frame can make a
 * request or load code.
 *
 * The page posts one message, with a port to answer on: the bundles
 * (src/folder-page/own-policy-build.ts) and the plan. Each bundle runs in a
 * worker of its own, one after another, as chant runs each policy file in a
 * child of its own: the worker gets the plan and a port of its own, and its
 * answer on that port is the only one read. A worker that posts anything
 * else, throws, or runs past the time limit is stopped, and the check
 * stops there. The frame answers once and keeps nothing.
 */

interface RunRequest {
  kind: "behold-policy-run";
  bundles: Array<{ file: string; code: string }>;
  plan: unknown;
  timeoutMs: number;
  /** What the bundles are, for a message: `plan policy` unless named. */
  subject?: string;
}

/** One file's answer, as chant's driver gives it. */
export type FileAnswer = { file: string; ok: true; verdict: unknown } | { file: string; ok: false; error: string };

/** Directives the frame's policy blocked while the current file ran: some browsers report a worker's blocked module load to the frame's document. */
const blockedHere = new Set<string>();
addEventListener("securitypolicyviolation", (e: SecurityPolicyViolationEvent) => {
  if (e.blockedURI !== "eval") blockedHere.add(String(e.effectiveDirective || e.violatedDirective));
});

function runOne(bundle: { file: string; code: string }, plan: unknown, timeoutMs: number, subject: string): Promise<FileAnswer> {
  const its = subject === "plan policy" ? "the policy" : `the ${subject}`;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bundle.code], { type: "text/javascript" }));
    let w: Worker;
    try {
      w = new Worker(url);
    } catch (e) {
      URL.revokeObjectURL(url);
      resolve({ file: bundle.file, ok: false, error: `${subject} ${bundle.file}: this browser would not start a worker in the page's sandbox (${e instanceof Error ? e.message : String(e)})` });
      return;
    }
    const channel = new MessageChannel();
    blockedHere.clear();
    let done = false;
    const finish = (a: FileAnswer) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      w.terminate();
      channel.port1.close();
      URL.revokeObjectURL(url);
      resolve(a);
    };
    const fail = (why: string) => finish({ file: bundle.file, ok: false, error: `${subject} ${bundle.file}: ${why}` });
    const timer = setTimeout(() => fail(`timed out after ${timeoutMs}ms`), timeoutMs);
    channel.port1.onmessage = (e: MessageEvent) => {
      const a = e.data as { kind?: unknown; ok?: unknown; verdict?: unknown; error?: unknown } | null;
      if (!a || a.kind !== "behold-policy-answer" || typeof a.ok !== "boolean") return fail(`${its}'s answer is not a verdict`);
      // What the worker saw blocked, and what was reported here while it ran: a policy that asked for anything outside the page fails.
      const blocked = new Set([...(Array.isArray((a as { blocked?: unknown }).blocked) ? ((a as { blocked: unknown[] }).blocked.map(String)) : []), ...blockedHere]);
      if (blocked.size) return finish({ file: bundle.file, ok: false, error: `${bundle.file}: ${its} tried to load something from outside the page, which this page blocks (${[...blocked].sort().join(", ")})` });
      finish(a.ok ? { file: bundle.file, ok: true, verdict: a.verdict } : { file: bundle.file, ok: false, error: String(a.error ?? `${bundle.file}: ${its} failed without a message`) });
    };
    w.onmessage = () => fail("the worker sent a message outside its answer channel; only chant's own answer counts, so the run is refused");
    w.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      fail(`${its} failed: ${e.message || "no reason given"}`);
    };
    w.postMessage({ kind: "behold-policy-request", plan }, [channel.port2]);
  });
}

// The script ran: a frame the browser blocked still fires `load`, so the page waits for this before it sends anything.
parent.postMessage({ kind: "behold-sandbox-ready" }, "*");

addEventListener("message", (e: MessageEvent) => {
  if (e.source !== parent || !e.ports[0]) return;
  const port = e.ports[0];
  const req = e.data as RunRequest | null;
  if (!req || req.kind !== "behold-policy-run" || !Array.isArray(req.bundles)) {
    port.postMessage({ kind: "behold-policy-results", results: [] });
    return;
  }
  void (async () => {
    const results: FileAnswer[] = [];
    for (const b of req.bundles) {
      const a = await runOne(b, req.plan, req.timeoutMs, typeof req.subject === "string" ? req.subject : "plan policy");
      results.push(a);
      if (!a.ok) break;
    }
    port.postMessage({ kind: "behold-policy-results", results });
    port.close();
  })();
});
