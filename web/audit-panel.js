// behold#1345: the Audit tab: the report of `chant audit` over the folder,
// findings by tier, each with its rule, its place and what to do. A fix is
// shown as the diff chant prints, to read or copy; nothing here applies one.

import { diffEl, el, findingRows, keptDetails, memoryOf, plural, severityChips } from "./finding-rows.js";

/** The tiers in reading order, with a heading for each. */
const TIERS = [
  ["merge-worthy", "Fix these"],
  ["quick-win", "Quick wins"],
  ["report-only", "Worth knowing"],
];

/** The findings by tier; a tier this list does not know comes last under its own name. */
export function byTier(findings) {
  const groups = new Map(TIERS.map(([id, title]) => [id, { title, items: [] }]));
  findings.forEach((finding, i) => {
    if (!groups.has(finding.tier)) groups.set(finding.tier, { title: finding.tier, items: [] });
    groups.get(finding.tier).items.push({ finding, i });
  });
  const rank = { error: 0, warning: 1, info: 2 };
  for (const g of groups.values()) g.items.sort((a, b) => (rank[a.finding.severity] ?? 3) - (rank[b.finding.severity] ?? 3) || a.i - b.i);
  return [...groups.values()].filter((g) => g.items.length);
}

/** `web.yaml:12`, or the file alone. */
export const whereOf = (f) => `${f.file === "." ? "the folder" : f.file}${f.line ? `:${f.line}` : ""}`;

/** What the audit did not look at, a sentence each. */
export function auditLimits(report) {
  const out = [];
  const un = report.unclaimed || [];
  if (un.length) out.push(`${plural(un.length, "file")} not audited: no checks here for ${[...new Set(un.map((u) => u.lexicon))].join(", ")}.`);
  if (report.truncated) out.push(`The audit stopped at ${report.truncated.limit} files.`);
  for (const s of report.skipped || []) {
    if (s.reason === "rules-not-run") out.push(`${(s.ids || s.rules || []).join(", ")} did not run${s.needs ? `: ${s.needs}` : ""}.`);
    else out.push(`The ${s.lexicon} files were not read${s.message ? `: ${s.message}` : ""}.`);
  }
  return out;
}

/** A severity as the rows know it. */
const sevOf = (f) => (f.severity === "error" || f.severity === "warning" ? f.severity : "info");

/** The diff of a file's fixes, for a finding whose rule it addresses, with the other rules it fixes in the same patch. */
export function diffFor(report, f) {
  const q = (report.quickWins || []).find((x) => x.diff && x.file === f.file && (x.addressed || []).some((m) => m.id === f.checkId));
  if (!q) return null;
  const others = q.addressed.map((m) => m.id).filter((id) => id !== f.checkId);
  return { file: q.file, diff: q.diff, title: `${q.file}${others.length ? `, with the fixes for ${others.join(", ")}` : ""}` };
}

/** At the top of the tab: what it looks at, beside the Policy tab. */
export const ABOUT_AUDIT = "The files in the folder, checked by chant's built-in checks. The Policy tab checks a saved plan against your rules instead, so the two can differ.";

/** Draw the tab. `state` is `{ report, places, reading, refusal, notes }`; `onFinding` shows a card on the graph. */
export function renderAudit(host, state, { onFinding }) {
  host.replaceChildren(el("p", "tab-about", ABOUT_AUDIT));
  if (state.reading) return void host.append(el("div", "tg-legend", "auditing"));
  if (state.refusal) {
    host.append(el("div", "tg-refusal", state.refusal.error));
    if (state.refusal.remedy) host.append(el("div", "tg-legend", state.refusal.remedy));
    return;
  }
  const { report } = state;
  if (!report) return;
  const mem = memoryOf(host);
  const files = report.snapshot && Array.isArray(report.snapshot.files) ? report.snapshot.files.length : null;
  const shown = new Set(); // the files whose diff a finding carries
  const rows = [];
  const sections = [];
  for (const g of byTier(report.findings)) {
    const box = keptDetails("audit-tier", `tier ${g.title}`, mem, g.title !== "Worth knowing");
    box.append(el("summary", "", `${g.title} · ${g.items.length}`));
    const items = g.items.map(({ finding: f, i }) => {
      const p = state.places && state.places[i];
      const d = diffFor(report, f);
      if (d) shown.add(d.file);
      const draw = () => {
        const e = el("div", "audit-diff");
        e.append(el("div", "fd-diff-file", d.title), diffEl(d.diff));
        return e;
      };
      return {
        key: [f.checkId, f.file, f.line || "", i].join("\n"),
        sev: sevOf(f),
        cls: "audit",
        rowCls: `audit-finding audit-${f.severity}`,
        rule: f.checkId,
        place: whereOf(f),
        placeCls: "audit-where",
        message: f.message,
        fix: f.remediation || "",
        ...(p && p.node ? { onShow: () => onFinding(p.node) } : p ? { off: { label: "not on graph", why: p.why } } : {}),
        blocks: d ? [{ id: d.file, fix: true, draw }] : [],
      };
    });
    const drawn = findingRows(items, mem);
    box.append(...drawn.map((r) => r.el));
    rows.push(...drawn);
    sections.push({ el: box, sevs: [...new Set(drawn.map((r) => r.sev))] });
  }
  if (files === 0) {
    host.append(el("div", "tg-legend", "chant audit found no file here that it checks. It reads what a tool runs: Terraform, manifests, charts, templates, Dockerfiles and CI workflows. A workspace's members and a chant project's TypeScript are not read; a project's own checks are the lint marks on the graph."));
  } else if (!report.findings.length) host.append(el("div", "audit-summary", "No findings."));
  else {
    const n = { error: 0, warning: 0, info: 0 };
    for (const f of report.findings) n[sevOf(f)]++;
    const line = el("div", "fd-counts audit-summary");
    line.append(
      ...severityChips(
        [
          { sev: "error", n: n.error, label: plural(n.error, "error") },
          { sev: "warning", n: n.warning, label: plural(n.warning, "warning") },
          { sev: "info", n: n.info, label: `${n.info} info` },
        ],
        { rows, sections, mem },
      ),
    );
    host.append(line);
  }
  host.append(...sections.map((s) => s.el));
  // A file's fixes that no listed finding claims.
  for (const q of report.quickWins || []) {
    if (!q.diff || shown.has(q.file)) continue;
    const box = keptDetails("audit-diff", `diff ${q.file}`, mem);
    box.append(el("summary", "", `Fix for ${q.file}`), diffEl(q.diff));
    host.append(box);
  }
  for (const l of [...auditLimits(report), ...(state.notes || [])]) host.append(el("div", "tg-legend", l));
}
