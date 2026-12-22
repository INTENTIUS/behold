/**
 * Policy findings as rows: a check over a saved plan (src/policy-check.ts on
 * `behold serve`, src/folder-page/policy.ts on the folder page) becomes
 * `Finding` rows, and a `FLAGS` edge from each to the `Resource` it names.
 *
 * The check is taken as either form both have: the {@link PolicyCheckResult}
 * itself, or the `view` made from it that `GET /api/policy/check` answers.
 * Its texts already have every value the plan marks sensitive replaced (src/plan-redact.ts), and the
 * plan is not here to redact against again, so nothing else may be handed in.
 * What the plan changes on a resource (`changes`) is not made a row.
 *
 * A finding goes to the card the page rings, by the page's own rules
 * (web/policy-marks.js): the plan's root is told from the resources it
 * declares, and the address goes to its instance's node when the graph holds
 * one, else to its block's, never to both. `Resource.address` is not joined
 * on: chant leaves the module path out of it. A finding with no node keeps
 * its row, with `matched` false and why.
 *
 * A project's lint findings are rows of the same table ({@link lintRows}):
 * what chant's checks say of the declared source, with no plan. An error is
 * `deny`, because chant refuses to build a project with one, and anything
 * less is `warn`. `policy` is `chant lint`, `plan` is empty, and the address
 * is the entity, or the file and line when the finding names none.
 *
 * Pure, and nothing here imports Node: the browser calls it too.
 */
import type { PolicyCheckResult } from "../policy-check.ts";
import { fromLocalCheck, type PolicyFinding, type PolicyView } from "../policy-view.ts";
import { placeFinding, viewPrefix, type CardNode } from "../../web/policy-marks.js";
import { placeAudit, type AuditPlaceFinding, type AuditPlaceNode } from "../../web/audit-place.js";
import type { LintFinding, LintReport } from "../terraform-lint.ts";
import type { FindingRow, FlagsRow, LoadedRows } from "./rows.ts";

/** A path as the rows name it: relative to the project, without a leading `./`. */
const relPath = (p: string): string => p.replace(/^(\.\/+)+/, "");

/** The nodes the page could ring: chant's, by key, with the Terraform root each was read from. */
function cardNodes(rows: LoadedRows): CardNode[] {
  const out: CardNode[] = [];
  for (const r of rows.resources) {
    if (r.source !== "chant") continue;
    let root: unknown;
    if (r.attrs.includes('"root"')) {
      try {
        root = (JSON.parse(r.attrs) as { root?: unknown }).root;
      } catch {
        // Not JSON: a node with no root, which no finding is placed by.
      }
    }
    out.push({ id: r.key, attrs: typeof root === "string" ? { root } : {} });
  }
  return out;
}

/**
 * `rows` with the findings of one check added, as new `LoadedRows`; `rows` is
 * left as it was. The findings an earlier check of the same plan and policy
 * gave are replaced, so a check that ran again is simply added again. The
 * check is a line of `sources` too, so one that found nothing still shows.
 * The view of a terragucci report is not a check, and adds nothing.
 */
export function findingRows(check: PolicyCheckResult | PolicyView, rows: LoadedRows): LoadedRows {
  const view = "source" in check ? check : fromLocalCheck(check);
  const src = view.source;
  if (src.kind !== "local") return rows;
  const plan = relPath(src.plan);
  const policy = relPath(src.policy);
  const scopeKey = `policy/${policy}/${plan}`;
  const nodes = cardNodes(rows);
  const drawn = new Set(nodes.map((n) => n.id));
  const place = viewPrefix(view, { nodes, drawn });
  const earlier = new Set((rows.findings ?? []).filter((f) => f.plan === plan && f.policy === policy).map((f) => f.id));
  const findings: FindingRow[] = (rows.findings ?? []).filter((f) => !earlier.has(f.id));
  const flags: FlagsRow[] = (rows.flags ?? []).filter((f) => !earlier.has(f.finding));
  const kept = { findings: findings.length, flags: flags.length };
  const times = new Map<string, number>();
  const add = (outcome: FindingRow["outcome"], f: PolicyFinding): void => {
    const rule = f.rule ?? "";
    const address = f.resource ?? "";
    // The same rule can say two things of one resource: the second is `...#2`.
    const base = [plan, policy, outcome, rule, address].join("|");
    const n = (times.get(base) ?? 0) + 1;
    times.set(base, n);
    const id = n === 1 ? base : `${base}#${n}`;
    const at = placeFinding(f, place, drawn);
    findings.push({
      id,
      rule,
      ruleFile: src.ruleFiles && Object.prototype.hasOwnProperty.call(src.ruleFiles, rule) ? src.ruleFiles[rule]! : "",
      outcome,
      message: f.message,
      address,
      plan,
      policy,
      root: place.prefix ?? "",
      matched: at.node !== undefined,
      unmatchedWhy: at.node === undefined ? (at.why?.why ?? "") : "",
      checkedAt: src.checkedAt,
    });
    if (at.node !== undefined) flags.push({ finding: id, resource: at.node });
  };
  for (const f of view.denials) add("deny", f);
  for (const f of view.warnings) add("warn", f);
  return {
    ...rows,
    findings,
    flags,
    sources: [
      ...rows.sources.filter((s) => s.scopeKey !== scopeKey),
      { scopeKey, source: "policy", name: "policy check", observedAt: null, readAt: src.checkedAt, from: `${plan} against ${policy}`, nodes: findings.length - kept.findings, edges: flags.length - kept.flags },
    ],
  };
}

/** One read's lint findings: the member it is of, for a composed estate, whose ids start with its name. */
export interface LintRead {
  member?: string;
  report: Pick<LintReport, "findings">;
}

/** The `policy` a lint finding's row carries. */
export const LINT_POLICY = "chant lint";

/** The lint findings cards carry (`attrs._lint`, src/terraform-lint.ts), for a graph whose reports are gone: the errors alone. */
export function lintOnCards(nodes: readonly { id: string; attrs?: unknown }[]): LintRead[] {
  const findings: LintFinding[] = nodes.flatMap((n) => {
    const lint = (n.attrs as { _lint?: unknown } | undefined)?._lint;
    return Array.isArray(lint) ? lint.map((f: { ruleId: string; message: string }) => ({ ...f, severity: "error", entity: n.id })) : [];
  });
  return findings.length ? [{ report: { findings } }] : [];
}

/** `rows` with lint findings added, in place of those an earlier call added. */
export function lintRows(reads: readonly LintRead[], rows: LoadedRows, readAt: string): LoadedRows {
  const findings: FindingRow[] = (rows.findings ?? []).filter((f) => f.policy !== LINT_POLICY);
  const kept = new Set(findings.map((f) => f.id));
  const flags: FlagsRow[] = (rows.flags ?? []).filter((f) => kept.has(f.finding));
  const sources = rows.sources.filter((s) => !s.scopeKey.startsWith("lint/"));
  const keys = new Set(rows.resources.filter((r) => r.source === "chant").map((r) => r.key));
  const times = new Map<string, number>();
  for (const { member, report } of reads) {
    const at = { findings: findings.length, flags: flags.length };
    for (const f of report.findings) {
      const place = f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "";
      const key = f.entity ? (member ? `${member}/${f.entity}` : f.entity) : undefined;
      const matched = key !== undefined && keys.has(key);
      const outcome = f.severity === "error" ? "deny" : "warn";
      const base = ["lint", member ?? "", outcome, f.ruleId, f.entity ?? place].join("|");
      const n = (times.get(base) ?? 0) + 1;
      times.set(base, n);
      const id = n === 1 ? base : `${base}#${n}`;
      findings.push({
        id,
        rule: f.ruleId,
        ruleFile: "",
        outcome,
        message: f.message,
        address: f.entity ?? place,
        plan: "",
        policy: LINT_POLICY,
        root: "",
        matched,
        unmatchedWhy: matched ? "" : key === undefined ? "the finding names no resource" : "no card on the graph is this resource",
        checkedAt: readAt,
      });
      if (matched) flags.push({ finding: id, resource: key });
    }
    sources.push({ scopeKey: `lint/${member ?? ""}`, source: "policy", name: LINT_POLICY, observedAt: null, readAt, from: member ? `chant's checks over ${member}` : "chant's checks over the project", nodes: findings.length - at.findings, edges: flags.length - at.flags });
  }
  return { ...rows, findings, flags, sources };
}

/** The `policy` an audit finding's row carries. */
export const AUDIT_POLICY = "chant audit";

/**
 * `rows` with an audit's findings added, in place of those an earlier call
 * added: an error is `deny` and anything less `warn`, as lint's. A finding is
 * on the card the page rings (web/audit-place.js); one on no card keeps its
 * row and says why.
 */
export function auditRows(report: { findings: readonly AuditPlaceFinding[] }, nodes: readonly AuditPlaceNode[], rows: LoadedRows, readAt: string): LoadedRows {
  const findings: FindingRow[] = (rows.findings ?? []).filter((f) => f.policy !== AUDIT_POLICY);
  const kept = new Set(findings.map((f) => f.id));
  const flags: FlagsRow[] = (rows.flags ?? []).filter((f) => kept.has(f.finding));
  const at = { findings: findings.length, flags: flags.length };
  const keys = new Set(rows.resources.filter((r) => r.source === "chant").map((r) => r.key));
  const times = new Map<string, number>();
  for (const f of report.findings) {
    const outcome = f.severity === "error" ? "deny" : "warn";
    const place = `${f.file}${f.line ? `:${f.line}` : ""}`;
    const base = ["audit", outcome, f.checkId, f.file, f.entity ?? place].join("|");
    const n = (times.get(base) ?? 0) + 1;
    times.set(base, n);
    const id = n === 1 ? base : `${base}#${n}`;
    const p = placeAudit(f, nodes);
    const matched = p.node !== undefined && keys.has(p.node);
    findings.push({ id, rule: f.checkId, ruleFile: "", outcome, message: f.message, address: f.entity ?? place, plan: "", policy: AUDIT_POLICY, root: "", matched, unmatchedWhy: matched ? "" : (p.why ?? "no card on the graph is this resource"), checkedAt: readAt });
    if (matched) flags.push({ finding: id, resource: p.node! });
  }
  const sources = [...rows.sources.filter((s) => s.scopeKey !== "audit/"), { scopeKey: "audit/", source: "policy" as const, name: AUDIT_POLICY, observedAt: null, readAt, from: "chant audit over the folder", nodes: findings.length - at.findings, edges: flags.length - at.flags }];
  return { ...rows, findings, flags, sources };
}
