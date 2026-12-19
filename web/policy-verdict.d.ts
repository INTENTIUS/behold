// Types for src/policy-view.ts (behold#1308).
export const PLAN_ENGINES: string[];
export const OVERRIDE_LINES: {
  planEngine(engine: string): string;
  hardRules(rules: readonly string[]): string;
  unrecorded: string;
  local: string;
  can: string;
  overridden(by: string): string;
};
export function cannotLine(engine: string | null, hardMandatory: readonly string[]): string;
