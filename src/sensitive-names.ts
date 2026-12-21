/**
 * The names a plan's sensitive values are told apart by: the key redactPlanJson
 * sets on a change, the mask it writes, and the readers of the marks. No Node
 * imports, so the policy view modules (plan-redact, policy-change) bundle for
 * a browser. src/cold-start-backend.ts re-exports the three public names.
 */

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What redactPlanJson puts on a change, worked out before it masks: the sensitive attributes whose value the apply changes. */
export const SENSITIVE_CHANGED = "behold_sensitive_changed";

/** The mask redactPlanJson writes for a sensitive value. */
export const SENSITIVE_MASK = "(sensitive value)";

export const marked = (mark: unknown): boolean => mark === true || (isRec(mark) && Object.values(mark).some(marked)) || (Array.isArray(mark) && mark.some(marked));

/**
 * The top-level attributes of a change that a sensitivity mark covers and
 * whose value the apply sets anew: different before and after, unknown after,
 * or masked on both sides with nothing to tell them apart (then it is taken
 * to change).
 */
export function sensitiveChanged(change: unknown): string[] {
  if (!isRec(change)) return [];
  if (Array.isArray(change[SENSITIVE_CHANGED])) return (change[SENSITIVE_CHANGED] as unknown[]).filter((x): x is string => typeof x === "string").sort();
  const b = isRec(change.before) ? change.before : {};
  const a = isRec(change.after) ? change.after : {};
  const u = isRec(change.after_unknown) ? change.after_unknown : {};
  const bs = isRec(change.before_sensitive) ? change.before_sensitive : {};
  const as = isRec(change.after_sensitive) ? change.after_sensitive : {};
  const keys = new Set([...Object.keys(bs), ...Object.keys(as)].filter((k) => marked(bs[k]) || marked(as[k])));
  return [...keys]
    .filter((k) => marked(u[k]) || JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null) || (b[k] === SENSITIVE_MASK && a[k] === SENSITIVE_MASK))
    .sort();
}
