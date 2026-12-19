/**
 * behold#1313: what a plan changes on the resources a policy named.
 *
 * For each address a finding names, the plan's `resource_changes` entry with
 * exactly that address gives the actions and the attributes the plan sets or
 * changes, before and after. Values come from the redacted plan
 * (src/plan-redact.ts `redactPlanJson`), so every value the plan marks
 * sensitive is `(sensitive value)`; each text is then passed through the same
 * replacement a finding's message is (`redactText`). A value the plan does not
 * know yet is `(known after apply)`. Attributes and value lengths are capped,
 * and `more` counts what was left out.
 *
 * Only resources with findings are answered, and nothing else from the plan.
 * Pure: no file, no process.
 */
import { SENSITIVE_CHANGED } from "./cold-start-backend.ts";
import { redactPlanJson, redactText } from "./plan-redact.ts";

/** The most attributes shown for one resource. */
export const CHANGE_ATTRS_MAX = 8;
/** The most characters of one value shown. */
export const CHANGE_VALUE_MAX = 80;
/** The most resources answered for one check. */
export const CHANGE_RESOURCES_MAX = 50;
/** What a value the plan does not know yet is shown as. */
export const UNKNOWN_VALUE = "(known after apply)";

export type ChangeAction = "create" | "update" | "delete" | "replace" | "read" | "no-op";

export interface ChangedAttribute {
  name: string;
  /** Absent on a create. */
  before?: string;
  /** Absent on a delete. */
  after?: string;
}

export interface ResourceChangeView {
  action: ChangeAction;
  attrs: ChangedAttribute[];
  /** Attributes left out by {@link CHANGE_ATTRS_MAX}. */
  more: number;
}

/** A plan's action list as one word. Null when it is not one Terraform writes. */
export function actionOf(actions: unknown): ChangeAction | null {
  if (!Array.isArray(actions)) return null;
  const a = actions.join(",");
  if (a === "create" || a === "update" || a === "delete" || a === "read" || a === "no-op") return a;
  if (a === "delete,create" || a === "create,delete") return "replace";
  return null;
}

/** `value` with each part `unknown` marks true replaced by {@link UNKNOWN_VALUE}. */
function withUnknown(value: unknown, unknown: unknown): unknown {
  if (unknown === true) return UNKNOWN_VALUE;
  if (Array.isArray(unknown)) {
    const v = Array.isArray(value) ? value : [];
    return Array.from({ length: Math.max(v.length, unknown.length) }, (_, i) => withUnknown(v[i], unknown[i]));
  }
  if (unknown && typeof unknown === "object") {
    const v = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const u = unknown as Record<string, unknown>;
    return Object.fromEntries([...new Set([...Object.keys(v), ...Object.keys(u)])].map((k) => [k, withUnknown(v[k], u[k])]));
  }
  return value;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isUnset = (v: unknown): boolean => v === null || v === undefined || (Array.isArray(v) && v.length === 0);

/** A value as one short line: a string as it is, anything else as JSON; cut at {@link CHANGE_VALUE_MAX}. */
function shown(value: unknown, texts: readonly string[]): string {
  const raw = typeof value === "string" ? value : value === undefined ? "null" : JSON.stringify(value);
  const clean = redactText(raw, texts);
  return clean.length > CHANGE_VALUE_MAX ? `${clean.slice(0, CHANGE_VALUE_MAX)}…` : clean;
}

type RawChange = { address?: unknown; change?: { actions?: unknown; before?: unknown; after?: unknown; after_unknown?: unknown; [SENSITIVE_CHANGED]?: unknown } };

/**
 * The changes the plan makes to each of `addresses`, keyed by the address with sensitive texts replaced (as the
 * finding's resource is). An address the plan does not change by that exact name is left out.
 */
export function resourceChanges(doc: unknown, addresses: readonly string[], texts: readonly string[]): Record<string, ResourceChangeView> {
  const out: Record<string, ResourceChangeView> = {};
  const wanted = new Set(addresses.filter((a) => typeof a === "string" && a));
  if (!wanted.size || !doc || typeof doc !== "object") return out;
  const raw = (doc as { resource_changes?: unknown }).resource_changes;
  if (!Array.isArray(raw)) return out;
  const redacted = (redactPlanJson(doc) as { resource_changes?: RawChange[] }).resource_changes ?? [];
  let count = 0;
  raw.forEach((rc: RawChange, i) => {
    if (count >= CHANGE_RESOURCES_MAX || !rc || typeof rc.address !== "string" || !wanted.has(rc.address)) return;
    const action = actionOf(rc.change?.actions);
    const masked = redacted[i]?.change;
    if (!action || !masked) return;
    const before = masked.before && typeof masked.before === "object" && !Array.isArray(masked.before) ? (masked.before as Record<string, unknown>) : {};
    const afterKnown = masked.after && typeof masked.after === "object" && !Array.isArray(masked.after) ? masked.after : {};
    const after = withUnknown(afterKnown, rc.change?.after_unknown ?? {}) as Record<string, unknown>;
    // A sensitive value masked on both sides reads the same; the redaction kept which of them the plan changes, by name.
    const secretChanged = new Set(Array.isArray(masked[SENSITIVE_CHANGED]) ? (masked[SENSITIVE_CHANGED] as unknown[]).filter((x) => typeof x === "string") : []);
    const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    const set: ChangedAttribute[] = [];
    const later: ChangedAttribute[] = [];
    for (const name of names) {
      const b = before[name];
      const a = after[name];
      let attr: ChangedAttribute | null = null;
      if (action === "create" || action === "read") {
        if (!isUnset(a)) attr = { name, after: shown(a, texts) };
      } else if (action === "delete") {
        if (!isUnset(b)) attr = { name, before: shown(b, texts) };
      } else if (!same(b, a) || secretChanged.has(name)) {
        attr = { name, before: shown(b, texts), after: shown(a, texts) };
      }
      if (!attr) continue;
      attr.name = redactText(attr.name, texts);
      // Values the plan knows come first; what it learns at apply after.
      (attr.after === UNKNOWN_VALUE ? later : set).push(attr);
    }
    const all = [...set, ...later];
    out[redactText(rc.address, texts)] = { action, attrs: all.slice(0, CHANGE_ATTRS_MAX), more: Math.max(0, all.length - CHANGE_ATTRS_MAX) };
    count++;
  });
  return out;
}

