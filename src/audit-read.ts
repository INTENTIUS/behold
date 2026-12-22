/**
 * behold#1345: `GET /api/audit`, `chant audit <dir> --format json` over the
 * served folder, by the project's own chant. The audit reads files and runs
 * nothing of the project's. The folder page answers the same route from its
 * own copy of chant's audit (src/folder-page/audit-core.ts).
 *
 * The report's findings carry chant's own redaction of a secret: a
 * fingerprint and a length, never the value.
 */
import type { AuditReport } from "./folder-page/audit-core.ts";
import { resolveChant, runChantRaw, stripAnsi, type ChantRun } from "./chant.ts";
import { floorFor, floorMet, floorRefusal } from "./chant-floors.ts";

export interface AuditRefusal {
  error: string;
  code: string;
  remedy: string;
}
export type AuditAnswer = { ok: true; report: AuditReport } | { ok: false; refusal: AuditRefusal };

export const AUDIT_ARGS = ["audit", ".", "--format", "json"];
const MAX_REPORT = 32 * 1024 * 1024;

export interface AuditSeams {
  version?: (dir: string) => string | undefined;
  run?: (args: string[], dir: string) => Promise<ChantRun>;
}

export async function readAudit(dir: string, seams: AuditSeams = {}): Promise<AuditAnswer> {
  const floor = floorFor("audit");
  const version = (seams.version ?? ((d) => resolveChant(d).version))(dir);
  if (!floorMet(floor, version)) return { ok: false, refusal: floorRefusal(floor, version) };
  const r = await (seams.run ?? ((args, d) => runChantRaw(args, d, undefined, { maxStdout: MAX_REPORT })))(AUDIT_ARGS, dir);
  if (r.overflow) return { ok: false, refusal: { error: "chant audit printed more than behold reads.", code: "audit-too-large", remedy: "Run `chant audit .` in the folder." } };
  // Exit 1 is an audit with findings; the report is on stdout either way.
  const at = r.stdout.indexOf("{");
  if (at >= 0) {
    try {
      return { ok: true, report: JSON.parse(r.stdout.slice(at)) as AuditReport };
    } catch {
      // Not a report: said below.
    }
  }
  if (/^No auditable files found/m.test(stripAnsi(r.stdout))) return { ok: true, report: { status: "ok", summary: { total: 0, errors: 0, warnings: 0, infos: 0 }, findings: [], snapshot: { files: [] } } };
  return { ok: false, refusal: { error: stripAnsi(r.stderr).trim().split("\n").slice(-3).join(" ") || `chant audit exited ${r.code} with no report.`, code: "audit-failed", remedy: "Run `chant audit .` in the folder." } };
}
