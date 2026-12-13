/**
 * behold#1269: where the pairs files are. Beside each root, `pairs.jsonl` and
 * any `*.pairs.jsonl`; or named on the command line (`behold serve --pairs
 * <file>`, repeatable). The pairing's report is the file's name plus
 * `.report.json`. Reads only; behold writes no pairs file.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { parsePairs, parseReport, type PairingReport, type PairsLine } from "./pairing.ts";

export const PAIRS_FILE = "pairs.jsonl";
export const PAIRS_REPORT_SUFFIX = ".report.json";

/** One pairs file read, with the report beside it when there is one. */
export interface PairsSource {
  /** Absolute path. */
  path: string;
  /** The path as shown: project-relative inside the project. */
  from: string;
  /** The directory it sits in, absolute: the root it belongs to. */
  rootDir: string;
  pairs: PairsLine[];
  reportFile: string;
  report?: PairingReport;
}

export interface FoundPairs {
  sources: PairsSource[];
  notes: string[];
}

/** Pairs files beside `dir`: `pairs.jsonl` first, then `*.pairs.jsonl` in name order. */
export function pairsFilesIn(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  if (names.includes(PAIRS_FILE)) out.push(join(dir, PAIRS_FILE));
  for (const n of names.sort()) if (n.endsWith(".pairs.jsonl") && n !== PAIRS_FILE) out.push(join(dir, n));
  return out;
}

function readSource(path: string, projectDir: string, rootDir: string, found: FoundPairs, reportFor?: (pairsPath: string) => string | undefined): void {
  const shown = (p: string) => {
    const r = relative(projectDir, p);
    return r && !r.startsWith("..") && !isAbsolute(r) ? r : p;
  };
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    found.notes.push(`${shown(path)} could not be read: ${(e as Error).message}`);
    return;
  }
  const parsed = parsePairs(text, shown(path));
  found.notes.push(...parsed.notes);
  // A report kept elsewhere (the cold-start guide keeps its own in its cache) comes first.
  const kept = reportFor?.(path);
  const reportPath = kept && existsSync(kept) ? kept : `${path}${PAIRS_REPORT_SUFFIX}`;
  let report: PairingReport | undefined;
  let reportFile = "";
  if (existsSync(reportPath)) {
    reportFile = shown(reportPath);
    try {
      report = parseReport(JSON.parse(readFileSync(reportPath, "utf8")) as unknown);
      if (!report) found.notes.push(`${reportFile} is not a pairing report; skipped`);
    } catch (e) {
      found.notes.push(`${reportFile} could not be read as JSON: ${(e as Error).message}`);
    }
  }
  found.sources.push({ path, from: shown(path), rootDir, pairs: parsed.pairs, reportFile, ...(report ? { report } : {}) });
}

/**
 * Every pairs file for a served project: beside the project and each member's
 * directory, plus the ones named. A file is read once.
 */
export function findPairs(o: { projectDir: string; dirs: readonly string[]; named?: readonly string[]; reportFor?: (pairsPath: string) => string | undefined }): FoundPairs {
  const found: FoundPairs = { sources: [], notes: [] };
  const seen = new Set<string>();
  const add = (p: string, rootDir: string) => {
    const abs = resolve(p);
    if (seen.has(abs)) return;
    seen.add(abs);
    readSource(abs, o.projectDir, rootDir, found, o.reportFor);
  };
  // A named file belongs to the deepest served directory that holds it, else to the project.
  const rootFor = (file: string): string => {
    const dir = dirname(resolve(file));
    const holds = [o.projectDir, ...o.dirs].map((d) => resolve(d)).filter((d) => dir === d || dir.startsWith(`${d}/`));
    return holds.sort((a, b) => b.length - a.length)[0] ?? resolve(o.projectDir);
  };
  for (const n of o.named ?? []) {
    if (!existsSync(n)) found.notes.push(`--pairs ${n}: no such file`);
    else add(n, rootFor(n));
  }
  for (const d of new Set([o.projectDir, ...o.dirs])) for (const p of pairsFilesIn(d)) add(p, resolve(d));
  return found;
}

/** A pairs file's rule on its edges. */
export const pairsRule = (file: string): string => `pairs:${basename(file)}`;
