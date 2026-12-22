// behold#1345: the Audit tab: the report of `chant audit` over the folder,
// findings by tier, each with its rule, its place and what to do. A fix is
// shown as the diff chant prints, to read or copy; nothing here applies one.

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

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

/** Draw the tab. `state` is `{ report, places, reading, refusal }`. */
export function renderAudit(host, state, { button, onFinding }) {
  host.replaceChildren();
  if (state.reading) return void host.append(el("div", "tg-legend", "auditing"));
  if (state.refusal) {
    host.append(el("div", "tg-refusal", state.refusal.error));
    if (state.refusal.remedy) host.append(el("div", "tg-legend", state.refusal.remedy));
    return;
  }
  const { report } = state;
  if (!report) return;
  const files = report.snapshot && Array.isArray(report.snapshot.files) ? report.snapshot.files.length : null;
  if (files === 0) {
    host.append(el("div", "tg-legend", "chant audit found no file here that it checks. It reads what a tool runs: Terraform, manifests, charts, templates, Dockerfiles and CI workflows. A workspace's members and a chant project's TypeScript are not read; a project's own checks are the lint marks on the graph."));
  } else {
    const s = report.summary || {};
    host.append(el("div", "audit-summary", report.findings.length ? `${plural(report.findings.length, "finding")}: ${plural(s.errors || 0, "error")}, ${plural(s.warnings || 0, "warning")}, ${s.infos || 0} info` : "No findings."));
  }
  const diffs = new Map((report.quickWins || []).filter((q) => q.diff).map((q) => [q.file, q.diff]));
  for (const g of byTier(report.findings)) {
    const box = el("details", "audit-tier");
    box.open = g.title !== "Worth knowing";
    box.append(el("summary", "", `${g.title} · ${g.items.length}`));
    for (const { finding: f, i } of g.items) {
      const row = el("div", `audit-finding audit-${f.severity}`);
      const head = el("div", "audit-head");
      head.append(el("span", "audit-rule", f.checkId), el("span", "audit-where", whereOf(f)));
      const p = state.places && state.places[i];
      if (p && p.node) head.append(button("show", "show this card on the graph", () => onFinding(p.node)));
      else if (p) {
        const off = el("span", "audit-off", "not on graph");
        off.title = p.why;
        head.append(off);
      }
      row.append(head, el("div", "", f.message));
      if (f.remediation) row.append(el("div", "tg-legend", f.remediation));
      box.append(row);
    }
    host.append(box);
  }
  for (const [file, diff] of diffs) {
    const box = el("details", "audit-diff");
    box.append(el("summary", "", `Fix for ${file}`), el("pre", "", diff));
    host.append(box);
  }
  for (const l of [...auditLimits(report), ...(state.notes || [])]) host.append(el("div", "tg-legend", l));
}
