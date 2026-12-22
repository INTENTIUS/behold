// behold#1345: GET /api/audit's read, with chant's runs handed in, and the audit's graph rows.
import { describe, expect, it } from "vitest";
import { AUDIT_ARGS, readAudit } from "./audit-read.ts";
import { auditRows, AUDIT_POLICY } from "./graph-db/finding-rows.ts";
import type { LoadedRows } from "./graph-db/rows.ts";

const run = (r: Partial<{ code: number; stdout: string; stderr: string; overflow: true }>) => ({ version: () => "0.124.136", run: async () => ({ code: 0, stdout: "", stderr: "", ...r }) });

describe("readAudit", () => {
  it("answers the report, also when findings made chant exit 1", async () => {
    let args: string[] = [];
    const a = await readAudit("/x", { version: () => "0.124.136", run: async (g) => ((args = g), { code: 1, stdout: '{"status":"ok","findings":[]}', stderr: "" }) });
    expect(args).toEqual(AUDIT_ARGS);
    expect(a).toEqual({ ok: true, report: { status: "ok", findings: [] } });
  });
  it("answers an empty report for a folder with nothing to audit", async () => {
    const a = await readAudit("/x", run({ stdout: "No auditable files found under .\n" }));
    expect(a.ok && a.report.snapshot?.files).toEqual([]);
  });
  it("refuses, saying why, when chant is too old, prints no report or prints too much", async () => {
    const old = await readAudit("/x", { version: () => "0.80.0", run: async () => { throw new Error("must not run"); } });
    expect(old).toMatchObject({ ok: false, refusal: { code: "chant-too-old" } });
    expect(await readAudit("/x", run({ code: 2, stderr: "Unknown rule set" }))).toMatchObject({ ok: false, refusal: { code: "audit-failed", error: "Unknown rule set" } });
    expect(await readAudit("/x", run({ overflow: true }))).toMatchObject({ ok: false, refusal: { code: "audit-too-large" } });
  });
});

describe("auditRows", () => {
  const rows = { resources: [{ key: "root/root/deploymentWeb", source: "chant" }], sources: [], findings: [], flags: [] } as unknown as LoadedRows;
  const report = { findings: [
    { checkId: "WK1", severity: "error", message: 'Deployment "web"', file: "web.yaml", entity: "web", lexicon: "k8s" },
    { checkId: "WK2", severity: "info", message: "chart", file: ".", lexicon: "helm" },
  ] };
  const nodes = [{ id: "root/root/deploymentWeb", kind: "K8s::Apps::Deployment" }];
  it("makes an error deny and the rest warn, matched to the card or saying why not, and replaces an earlier audit's", () => {
    const once = auditRows(report, nodes, rows, "2026-01-01T00:00:00Z");
    expect(once.findings!.map((f) => [f.rule, f.outcome, f.matched, f.policy])).toEqual([["WK1", "deny", true, AUDIT_POLICY], ["WK2", "warn", false, AUDIT_POLICY]]);
    expect(once.findings![1]!.unmatchedWhy).toBe("the finding is about the folder, not one resource");
    expect(once.flags).toEqual([{ finding: once.findings![0]!.id, resource: "root/root/deploymentWeb" }]);
    expect(auditRows(report, nodes, once, "2026-01-02T00:00:00Z").findings).toHaveLength(2);
  });
});
