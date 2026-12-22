/// <reference lib="dom" />
/**
 * behold#1345: `GET /api/audit` for the picked folder. The audit runs in
 * audit.js, a worker, once a pick, and only when the Audit tab asks.
 */
import type { AuditReport } from "./audit-core.ts";

export const AUDIT_JS = "audit.js";

/** Run the audit in its worker. */
export function runAudit(files: Record<string, string>, root: string, chant: string): Promise<AuditReport> {
  return new Promise((ok, no) => {
    const w = new Worker(`./${AUDIT_JS}`);
    w.onmessage = (e: MessageEvent<{ report?: AuditReport; error?: string }>) => {
      w.terminate();
      if (e.data.report) ok(e.data.report);
      else no(new Error(e.data.error ?? "the audit answered nothing"));
    };
    w.onerror = (e) => {
      w.terminate();
      no(new Error(e.message || `${AUDIT_JS} did not load`));
    };
    w.postMessage({ files, root, chant });
  });
}
