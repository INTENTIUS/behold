/**
 * behold#1323: which policies the folder page can run, read without running
 * any of them.
 *
 * The terraform lexicon's ready-made rule sets are bundled with the page
 * (src/folder-page/policy-run.ts) and run without any code from the folder.
 * A policy names them in one of two ways:
 *
 *  - A policy file or directory in the picked folder whose every file is
 *    ready-made: each statement a comment, a blank line,
 *    `export * from "@intentius/chant-lexicon-terraform/plan-rules/<set>"`, or
 *    `export { <ids> } from "@intentius/chant-lexicon-terraform/plan-rules[/<set>]"`
 *    (the forms in chant's `__fixtures__/plan-rules-policy/sets.ts`). The
 *    text is matched by this grammar; no TypeScript is parsed or run. A path
 *    holding any other file is the person's own TypeScript, which behold#1324
 *    bundles and runs in a sandboxed frame (src/folder-page/own-policy.ts).
 *  - The set names themselves in the Policies field, as `aws, azure, gcp,
 *    checkov`, when no path of that name is in the folder.
 *
 * A directory runs its `.ts`, `.mts`, `.js` and `.mjs` files directly inside
 * it, sorted by name, tests and declarations left out, as `chant plan policy`
 * does (chant's `plan-policy/files.ts`).
 *
 * Pure: no file, no process.
 */

/** The ready-made sets the page carries, in the order it runs them. */
export const RULE_SETS = ["aws", "azure", "gcp", "checkov"] as const;
export type RuleSet = (typeof RULE_SETS)[number];
/** A module a ready-made file exports from: a set, or the lexicon's base `plan-rules` (TF030, TF036). */
export type RuleSource = RuleSet | "base";

/** The Policies field's value when the folder holds no `policy` path: every set. */
export const ALL_SETS = RULE_SETS.join(", ");

/** One policy file as the page runs it: what it re-exports. `file` names it in a message, as chant does. */
export interface ReadyMadeFile {
  file: string;
  /** `export * from` each of these, in order. */
  stars: RuleSource[];
  /** `export { ids } from` each. */
  names: Array<{ from: RuleSource; ids: string[] }>;
}

const LEXICON = "@intentius/chant-lexicon-terraform/plan-rules";
const SET = `(?:/(${RULE_SETS.join("|")}))`;
const ID = "[A-Za-z_$][\\w$]*";
const STAR = new RegExp(`^export\\s*\\*\\s*from\\s*(["'])${LEXICON}${SET}\\1\\s*;?`);
const NAMED = new RegExp(`^export\\s*\\{\\s*(${ID}(?:\\s*,\\s*${ID})*)\\s*,?\\s*\\}\\s*from\\s*(["'])${LEXICON}${SET}?\\2\\s*;?`);

/** The file's text with its comments blanked: `//` to the end of a line, and `/* … *\/`. Undefined when a block comment is not closed. */
function withoutComments(text: string): string | undefined {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("/*", i)) {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return undefined;
      out += " ";
      i = end + 2;
    } else if (text.startsWith("//", i)) {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

/** The file as ready-made re-exports, or undefined when any statement in it is something else. A file with no statement is not ready-made. */
export function readyMadeFile(file: string, text: string): ReadyMadeFile | undefined {
  let rest = withoutComments(text.replace(/^\uFEFF/, ""));
  if (rest === undefined) return undefined;
  const out: ReadyMadeFile = { file, stars: [], names: [] };
  rest = rest.trim();
  while (rest) {
    const star = STAR.exec(rest);
    const named: RegExpExecArray | null = star ? null : NAMED.exec(rest);
    if (star) out.stars.push(star[2] as RuleSet);
    else if (named) out.names.push({ from: (named[3] as RuleSet | undefined) ?? "base", ids: named[1]!.split(",").map((id: string) => id.trim()) });
    else return undefined;
    rest = rest.slice((star ?? named)![0].length).trim();
  }
  return out.stars.length || out.names.length ? out : undefined;
}

/** The set names a Policies value lists (`aws, gcp`), in order, each once; undefined unless every word is a set. */
export function setsNamed(value: string): RuleSet[] | undefined {
  const words = value.split(/[\s,]+/).filter(Boolean);
  if (!words.length || !words.every((w) => (RULE_SETS as readonly string[]).includes(w))) return undefined;
  return [...new Set(words as RuleSet[])];
}

/** One virtual file per set the Policies value names, as if each were `export * from ".../plan-rules/<set>"`. */
export function setFiles(sets: readonly RuleSet[]): ReadyMadeFile[] {
  return sets.map((s) => ({ file: s, stars: [s], names: [] }));
}

const POLICY_FILE = /\.m?[jt]s$/;
const COMMONJS_FILE = /\.c[jt]s$/;
const LEFT_OUT = /(\.d\.(m|c)?ts|\.(test|spec)\.(m|c)?[jt]s)$/;

/** Is `name` a script file a policy path may hold (the files the snapshot keeps a handle to)? */
export function isScriptFile(name: string): boolean {
  return POLICY_FILE.test(name) || COMMONJS_FILE.test(name);
}

/**
 * The files a policy path runs, in chant's order, or why it runs none. `files` are the paths of the picked folder's
 * script files, relative to it; `rel` is the path named.
 */
export function policyFilesAt(rel: string, files: readonly string[]): { files: string[] } | { error: string } {
  if (files.includes(rel)) {
    if (COMMONJS_FILE.test(rel) && !LEFT_OUT.test(rel)) return { error: `${rel} is a CommonJS file; a policy is a .ts, .mts, .js or .mjs file` };
    if (!POLICY_FILE.test(rel) || LEFT_OUT.test(rel)) return { error: `${rel} is not a policy file: a policy is a .ts, .mts, .js or .mjs file` };
    return { files: [rel] };
  }
  const prefix = `${rel}/`;
  const inside = files.filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes("/")).map((f) => f.slice(prefix.length));
  const names: string[] = [];
  for (const n of inside) {
    if (LEFT_OUT.test(n)) continue;
    if (COMMONJS_FILE.test(n)) return { error: `${rel} holds ${n}, a CommonJS file; a policy is a .ts, .mts, .js or .mjs file, and a helper goes in a subdirectory` };
    if (POLICY_FILE.test(n)) names.push(n);
  }
  names.sort();
  if (!names.length) return { error: `${rel} holds no policy files (.ts, .mts, .js or .mjs)` };
  return { files: names.map((n) => `${prefix}${n}`) };
}
