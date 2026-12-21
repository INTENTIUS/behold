/**
 * behold#1313: the saved plans a person can pick in the Policy tab.
 *
 * A candidate is a `.json` file inside the served project that starts like a
 * `show -json` plan: one object holding `format_version` and
 * `planned_values`. Only the head of a file is read ({@link PLAN_HEAD_BYTES}),
 * and nothing of it leaves this module: the answer is relative paths and
 * modified times, newest first. The walk is capped in depth, directories and
 * files, and skips `node_modules`, `.terraform`, `.git`, `dist` and every dot
 * directory, as the project scanners do (src/terraform-member.ts,
 * src/pipeline-marks.ts). A link is not followed.
 *
 * Read-only: no process is run and nothing is written.
 */
import { closeSync, existsSync, openSync, readSync, readdirSync, realpathSync, statSync, type Dirent } from "node:fs";
import { join, relative, sep } from "node:path";
import { DEFAULT_POLICY_PATH, PLAN_FILE_CAP, PLAN_HEAD_BYTES, PLAN_SCAN_DEPTH, PLAN_SCAN_DIRS, PLAN_SCAN_FILES, PLAN_SCAN_MAX, PLAN_SKIP_DIRS as SKIP_DIRS, looksLikePlan } from "./policy-plan.ts";

export { PLAN_HEAD_BYTES, PLAN_SCAN_DEPTH, PLAN_SCAN_DIRS, PLAN_SCAN_FILES, PLAN_SCAN_MAX, looksLikePlan } from "./policy-plan.ts";

export interface SavedPlan {
  /** Relative to the project, POSIX-separated. */
  path: string;
  /** When the file was last modified, ISO 8601. */
  modified: string;
}

export interface SavedPlans {
  plans: SavedPlan[];
  /** `policy` when the project holds a `policy` file or directory, else null. */
  policy: string | null;
  /** True when a cap stopped the walk before it saw everything. */
  capped: boolean;
}

/** The first bytes of a file, as text. Empty when it cannot be read. */
function head(file: string, bytes = PLAN_HEAD_BYTES): string {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const buf = Buffer.alloc(bytes);
    const n = readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The saved plans inside `projectDir`, newest first, and whether a `policy` path is there to pre-fill. */
export function findSavedPlans(projectDir: string): SavedPlans {
  const root = realpathSync(projectDir);
  const found: { path: string; mtime: number }[] = [];
  let dirs = 0;
  let files = 0;
  let capped = false;
  const walk = (dir: string, depth: number): void => {
    if (dirs >= PLAN_SCAN_DIRS) {
      capped = true;
      return;
    }
    dirs++;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isFile() && e.name.endsWith(".json")) {
        if (files >= PLAN_SCAN_FILES) {
          capped = true;
          continue;
        }
        files++;
        const full = join(dir, e.name);
        let st;
        try {
          st = statSync(full);
        } catch {
          continue;
        }
        if (st.size === 0 || st.size > PLAN_FILE_CAP) continue;
        if (looksLikePlan(head(full))) found.push({ path: relative(root, full).split(sep).join("/"), mtime: st.mtimeMs });
      }
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
      if (depth >= PLAN_SCAN_DEPTH) {
        capped = true;
        continue;
      }
      walk(join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  found.sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : 1));
  if (found.length > PLAN_SCAN_MAX) capped = true;
  return {
    plans: found.slice(0, PLAN_SCAN_MAX).map((f) => ({ path: f.path, modified: new Date(f.mtime).toISOString() })),
    policy: existsSync(join(root, DEFAULT_POLICY_PATH)) ? DEFAULT_POLICY_PATH : null,
    capped,
  };
}
