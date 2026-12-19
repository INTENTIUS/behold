/**
 * behold#1308: a Terraform or OpenTofu plan's sensitive values, as the plan
 * marks them. Pure: no file, no process, no network.
 *
 * {@link redactPlanJson} masks every value the plan marks sensitive (moved
 * here from src/cold-start-run.ts, which imports it back). The policy check
 * (src/policy-check.ts) compares a plan with its redacted copy:
 * {@link sensitiveTexts} collects the text of every value the mask replaced,
 * and {@link redactText} replaces each in a policy's message, rule, resource
 * and chant's stderr. A value a policy derived from a sensitive one, such as
 * a substring or a hash, is not found and is shown as the policy wrote it.
 */
import { SENSITIVE_CHANGED, SENSITIVE_MASK, sensitiveChanged } from "./cold-start-backend.ts";

const MASKED = SENSITIVE_MASK;

/** A value with each part its sensitivity mark calls true replaced. */
export function maskBy(value: unknown, mark: unknown): unknown {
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

/** The text a sensitive value can appear as in a message: a non-empty string, its JSON-escaped form, a number as text, an object or array as JSON. Booleans and null are left out. */
function textsOf(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    if (!value) return;
    into.add(value);
    const escaped = JSON.stringify(value).slice(1, -1);
    if (escaped !== value) into.add(escaped);
    return;
  }
  if (typeof value === "number") {
    if (Number.isFinite(value)) into.add(String(value));
    return;
  }
  if (value && typeof value === "object") {
    textsOf(JSON.stringify(value), into);
    // Each value inside it too: a policy may quote one part of a sensitive object.
    for (const v of Array.isArray(value) ? value : Object.values(value)) textsOf(v, into);
  }
}

/** Walk the plan beside its redacted copy, and collect each value the mask replaced. */
function collectMasked(original: unknown, masked: unknown, into: Set<string>): void {
  if (masked === SENSITIVE_MASK) {
    if (original !== SENSITIVE_MASK) textsOf(original, into);
    return;
  }
  if (Array.isArray(original) && Array.isArray(masked)) {
    original.forEach((v, i) => collectMasked(v, masked[i], into));
    return;
  }
  if (original && typeof original === "object" && masked && typeof masked === "object" && !Array.isArray(original) && !Array.isArray(masked)) {
    const m = masked as Record<string, unknown>;
    for (const [k, v] of Object.entries(original)) collectMasked(v, m[k], into);
  }
}

/**
 * Every text a value the plan marks sensitive can be printed as, longest first.
 * The sources are the ones {@link redactPlanJson} masks: `before_sensitive` and
 * `after_sensitive` in `resource_changes`, `resource_drift` and
 * `output_changes`; `sensitive_values` in `planned_values` and `prior_state`;
 * sensitive outputs; and variables declared `sensitive` in `configuration`.
 */
export function sensitiveTexts(plan: unknown): string[] {
  const into = new Set<string>();
  collectMasked(plan, redactPlanJson(plan), into);
  into.delete(SENSITIVE_MASK);
  return [...into].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `text` with every occurrence of each of `texts` replaced by `(sensitive value)`, longest first, in one pass. */
export function redactText(text: string, texts: readonly string[]): string {
  const nonEmpty = [...new Set(texts.filter((t) => t.length > 0))].sort((a, b) => b.length - a.length);
  if (!nonEmpty.length || !text) return text;
  return text.replace(new RegExp(nonEmpty.map(escapeRegExp).join("|"), "g"), SENSITIVE_MASK);
}
