// behold#1313: the Policy tab's checks in the page's address, and running a
// check again when its inputs change. Pure: app.js does the DOM, the fetches
// and history.replaceState.
//
// The address carries each check shown as `check=<plan>` (the default policy
// path) or `check=<plan>|<policy>`, beside the view's own keys
// (web/view-url.js), which are left as they are. Only paths go in it. Opening
// such an address runs each check through the same route and guards as a
// click; a public view, a static export or an embed ignores it.

/** The query key a check is written under. */
export const CHECK_PARAM = "check";
/** The most checks an address carries. */
export const CHECKS_MAX = 4;
/** The longest path an address carries. */
export const CHECK_PATH_MAX = 512;
/** The policy path a check takes when none is named (src/policy-check.ts DEFAULT_POLICY_PATH). */
export const DEFAULT_POLICY = "policy";

const okPath = (p) => typeof p === "string" && p.length > 0 && p.length <= CHECK_PATH_MAX && !p.includes("|") && !/[\u0000-\u001f\u007f]/.test(p);

/** The checks an address asks for, in its order, each once. A value that is not a plain path pair is dropped. */
export function readCheckQuery(search) {
  const q = new URLSearchParams(search || "");
  const out = [];
  const seen = new Set();
  for (const raw of q.getAll(CHECK_PARAM)) {
    const at = raw.indexOf("|");
    const plan = (at < 0 ? raw : raw.slice(0, at)).trim();
    const policy = (at < 0 ? "" : raw.slice(at + 1)).trim() || DEFAULT_POLICY;
    if (!okPath(plan) || !okPath(policy)) continue;
    const key = checkKey(plan, policy);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ plan, policy });
    if (out.length >= CHECKS_MAX) break;
  }
  return out;
}

/** The query with the checks written in, every other key kept. A check whose paths cannot be written is left out. */
export function writeCheckQuery(search, checks) {
  const q = new URLSearchParams(search || "");
  q.delete(CHECK_PARAM);
  for (const c of (checks || []).slice(0, CHECKS_MAX)) {
    const plan = String(c.plan || "").trim();
    const policy = String(c.policy || "").trim() || DEFAULT_POLICY;
    if (!okPath(plan) || !okPath(policy)) continue;
    q.append(CHECK_PARAM, policy === DEFAULT_POLICY ? plan : `${plan}|${policy}`);
  }
  const out = q.toString();
  return out ? `?${out}` : "";
}

/** The local checks a list of views holds, as the address writes them. */
export function checksOf(views) {
  return (views || []).filter((v) => v && v.source && v.source.kind === "local").map((v) => ({ plan: v.source.plan, policy: v.source.policy }));
}

/** One key per check: its plan and policy paths. */
export function checkKey(plan, policy) {
  return `${plan}\n${policy || DEFAULT_POLICY}`;
}

/** The checks a `policy-input` event's paths touch: a check whose plan file or policy path is among them. */
export function touchedChecks(views, paths) {
  const changed = new Set((paths || []).filter((p) => typeof p === "string"));
  return checksOf(views).filter((c) => changed.has(c.plan) || changed.has(c.policy));
}

/** A `policy-input` event's data as its paths; none when it does not read. */
export function inputPaths(data) {
  try {
    const d = JSON.parse(data);
    return Array.isArray(d && d.paths) ? d.paths.filter((p) => typeof p === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The view a check becomes when running it again could not: the same block, saying why, with no findings, so the
 * marks the earlier verdict made are cleared.
 */
export function refusedView(prev, refusal, now = new Date()) {
  return {
    ...prev,
    result: "error",
    denials: [],
    warnings: [],
    rules: [],
    hardMandatory: [],
    override: { state: "local", line: "" },
    error: (refusal && refusal.error) || "the check answered nothing",
    source: { ...prev.source, checkedAt: now.toISOString(), changes: {}, ruleFiles: {} },
  };
}

/**
 * Run checks again on request, debounced, one run at a time per check. `run(key)` returns a promise. A request while
 * that check runs is kept and runs once after it. `forget(key)` drops a check's pending run.
 */
export function createRechecker({ run, delay = 300, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const states = new Map();
  const get = (key) => {
    let s = states.get(key);
    if (!s) states.set(key, (s = { timer: null, running: false, again: false }));
    return s;
  };
  const start = async (key) => {
    const s = states.get(key);
    if (!s) return;
    if (s.running) {
      s.again = true;
      return;
    }
    s.running = true;
    try {
      await run(key);
    } catch {
      /* the run says its own failure */
    } finally {
      s.running = false;
      if (s.again && states.get(key) === s) {
        s.again = false;
        void start(key);
      } else if (!s.timer && states.get(key) === s) states.delete(key);
    }
  };
  return {
    request(key) {
      const s = get(key);
      if (s.timer) clearTimer(s.timer);
      s.timer = setTimer(() => {
        s.timer = null;
        void start(key);
      }, delay);
    },
    forget(key) {
      const s = states.get(key);
      if (!s) return;
      if (s.timer) clearTimer(s.timer);
      states.delete(key);
    },
    running: (key) => !!(states.get(key) && states.get(key).running),
    pending: (key) => !!(states.get(key) && states.get(key).timer),
  };
}
