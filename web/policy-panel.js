// behold#1308: the Policy tab. One block per root, from terragucci's reports
// and from checks this page asked behold to run, drawn by web/policy-verdict.js.
//
// app.js reads /api/terragucci (each root's newest verdict), the lane
// (/api/terragucci/lifecycle, whose denial rows are the ledger's lines) and
// /api/policy/check when the person clicks Check. Nothing here overrides,
// approves or runs a plan: a command shows only where an override counts, as
// a line to copy.

import { policyBlock, withLedgerDenial } from "./policy-verdict.js";

/** The anchor id of a root's block, which a wave card's "and N more" and a root row's link open. */
export function blockId(root) {
  return `policy-root-${String(root).replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

/** The ledger's denial rows on the lane: each with its member, rules and override command. */
export function ledgerDenials(lane) {
  if (!lane || !lane.found || !Array.isArray(lane.gates)) return [];
  return lane.gates.flatMap((g) => g.denials || []);
}

/**
 * The views the tab draws: the checks made in this page, newest first, then each root's newest verdict from the
 * reports. A report view whose override is unknown takes a ledger line's command when the line names its root and its
 * rules (withLedgerDenial).
 */
export function policyViews(answer, lane, checks = []) {
  const denials = ledgerDenials(lane);
  const reported = ((answer && !answer.error && answer.policies) || []).map((v) => withLedgerDenial(v, denials.find((d) => d.member === v.root)));
  return [...checks, ...reported];
}

/** The query the Check form sends. */
export function checkUrl(plan, policy) {
  const q = new URLSearchParams({ plan: plan.trim() });
  if (policy.trim()) q.set("policy", policy.trim());
  return `/api/policy/check?${q}`;
}

/** What the tab says when it has nothing to show: with the form, nothing more is needed. */
export const EMPTY = "No policy verdict in the reports.";

/** Shown under the form until the first check. */
export const CHECK_HELP = "Save one with terraform show -json p > plans/dev.json";

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The most saved plans offered as picks above the first check. */
export const PICKS_MAX = 4;

/** A pick's tooltip: when the plan was saved. */
export function pickTitle(p) {
  const d = new Date(p.modified);
  return Number.isNaN(d.getTime()) ? p.path : `${p.path}, saved ${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** A finding off the graph (behold#1313): the label, the reason and the fix. An older string reason is its own label's tooltip. */
export function offGraph(why) {
  if (typeof why === "string") return { label: "not on graph", why };
  return { label: why.label || "not on graph", why: why.why || "", fix: why.fix || "" };
}

/** The values a change shows in place of one it may not, or does not yet, know (src/policy-change.ts). */
export const MASKS = ["(sensitive value)", "(known after apply)"];

/** A change's attribute count, as its summary says it. */
const attrCount = (c) => {
  const n = c.attrs.length + (c.more || 0);
  return n ? plural(n, "attribute") : "";
};

/**
 * behold#1313: what the plan changes on a finding's resource, collapsed: the action as a pill and the attribute count,
 * then each attribute, before and after, values the plan marks sensitive already replaced by the server.
 */
export function changeElement(c) {
  const box = el("details", "policy-change");
  const sum = el("summary", "policy-change-sum");
  sum.appendChild(el("span", `policy-action policy-action-${c.action}`, c.action));
  const count = attrCount(c);
  if (count) sum.appendChild(el("span", "policy-change-count", count));
  box.appendChild(sum);
  const rows = el("div", "policy-attrs");
  for (const a of c.attrs) {
    const name = el("span", "policy-attr-name", a.name);
    name.title = a.name;
    rows.appendChild(name);
    const vals = el("span", "policy-attr-vals");
    const val = (cls, text) => el("span", MASKS.includes(text) ? `${cls} policy-attr-mask` : cls, text);
    if (a.before !== undefined) vals.appendChild(val("policy-attr-before", a.before));
    if (a.before !== undefined && a.after !== undefined) vals.appendChild(el("span", "policy-attr-to", "→"));
    if (a.after !== undefined) vals.appendChild(val("policy-attr-after", a.after));
    rows.appendChild(vals);
  }
  box.appendChild(rows);
  if (c.more) box.appendChild(el("div", "policy-attrs-more", `+${c.more} more`));
  // A click or key inside it opens it; it does not also show the card.
  const stop = (e) => e.stopPropagation();
  box.addEventListener("click", stop);
  box.addEventListener("keydown", stop);
  return box;
}

/**
 * One finding as a row: the message first, then its rule and resource as labels. `kind` is `denial` or `warning`.
 * `place` is where it is on the graph ({node} or {why}); with a node the row is a button that shows it there, without
 * one a label says why and a short line what to do. A local check's finding (behold#1313) can carry `change`, drawn
 * collapsed under it, and `ruleFile`, which `fileHref` turns into a link on the rule. The Inspect pane draws a card's
 * findings with the same function, with `engine` in the labels.
 */
export function findingElement(f, kind, { place = null, engine = null, onFinding = null, fileHref = null } = {}) {
  const row = el("div", `policy-finding policy-${kind}`);
  row.appendChild(el("div", "policy-message", f.message));
  const meta = el("div", "policy-meta");
  if (f.rule) {
    const href = f.ruleFile && fileHref ? fileHref(f.ruleFile) : null;
    const r = el(href ? "a" : "span", "policy-rule", f.rule);
    r.title = f.ruleFile ? `rule ${f.ruleTitle || f.rule} · ${f.ruleFile}` : `rule ${f.ruleTitle || f.rule}`;
    if (href) {
      r.href = href;
      r.addEventListener("click", (e) => e.stopPropagation());
    }
    meta.appendChild(r);
  }
  if (f.resource) {
    const r = el("span", "policy-resource", f.resource);
    r.title = "resource";
    meta.appendChild(r);
  }
  if (engine) meta.appendChild(el("span", "policy-engine", `engine ${engine}`));
  const off = place && place.why ? offGraph(place.why) : null;
  if (off) {
    const o = el("span", "policy-off", off.label);
    o.title = [off.why, off.fix].filter(Boolean).join("\n");
    meta.appendChild(o);
  }
  if (meta.childNodes.length) row.appendChild(meta);
  if (off && off.fix) row.appendChild(el("div", "policy-off-fix", off.fix));
  if (f.change) row.appendChild(changeElement(f.change));
  if (place && place.node && onFinding) {
    row.classList.add("on-graph");
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.title = "Show on the graph";
    const go = () => onFinding(place.node);
    row.addEventListener("click", go);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        go();
      }
    });
  }
  return row;
}

/** One block as DOM. `ui` is {button, copy, link, reportHref?, onFinding?, onClear?, fileHref?}; `place` is the view's places on the graph. */
export function blockElement(view, now, ui, place = null) {
  const b = policyBlock(view, now);
  const box = el("div", `ws-gate policy-block policy-${b.tone}`);
  box.id = blockId(view.root);
  // The head: a status pill, the root, and the counts as pills.
  const head = el("div", "policy-head");
  const status = el("span", `policy-status policy-status-${view.result}`, b.status);
  status.title = b.title;
  const root = el("span", "policy-root", b.root);
  root.title = b.title;
  head.append(status, root);
  if (view.source.kind === "local" && ui.onClear) {
    const clear = ui.button("×", "policy-clear", () => ui.onClear(view.root));
    clear.title = "Clear this check and its marks";
    clear.setAttribute("aria-label", "Clear this check");
    head.appendChild(clear);
  }
  box.appendChild(head);
  const counts = el("div", "policy-counts");
  if (b.counts.denials) counts.appendChild(el("span", "policy-pill policy-pill-failed", plural(b.counts.denials, "denial")));
  if (b.counts.warnings) counts.appendChild(el("span", "policy-pill policy-pill-warning", plural(b.counts.warnings, "warning")));
  const engine = el("span", "policy-pill", b.engine ? b.engine : "engine not recorded");
  engine.title = b.header;
  counts.appendChild(engine);
  // behold#1313: a check running again because its plan or policy changed.
  if (view.pending) {
    const p = el("span", "policy-pill policy-pending", "rechecking");
    p.title = "The plan or a policy file changed: checking again.";
    counts.appendChild(p);
  }
  box.appendChild(counts);
  if (b.error) box.appendChild(el("div", "policy-error", b.error));
  if (b.rules) {
    const r = el("div", "policy-rules", `rules ${b.rules.map((x) => x.text).join(", ")}`);
    r.title = b.rulesLine;
    box.appendChild(r);
  }
  const at = (kind, i) => (place ? place[kind][i] : null);
  const opts = (kind, i) => ({ place: at(kind, i), onFinding: ui.onFinding, fileHref: ui.fileHref || null });
  b.denials.forEach((f, i) => box.appendChild(findingElement(f, "denial", opts("denials", i))));
  if (b.warnings.length) {
    const w = el("div", "policy-warnings");
    const h = el("div", "policy-group", "Warnings");
    h.title = b.warningsHeading;
    w.appendChild(h);
    b.warnings.forEach((f, i) => w.appendChild(findingElement(f, "warning", opts("warnings", i))));
    box.appendChild(w);
  }
  if (b.overrideLine) box.appendChild(el("div", "policy-override", b.overrideLine));
  if (b.command) {
    const line = el("div", "policy-command");
    const cmd = el("code", "tg-command", b.command);
    const copy = ui.button("Copy", "", () => ui.copy(b.command, copy));
    copy.title = "Copy the line. Run it at your shell with a reason: the override is yours, in git.";
    line.append(cmd, copy);
    box.appendChild(line);
  }
  const foot = el("div", "policy-foot");
  const src = el("span", "", b.source);
  foot.appendChild(src);
  if (view.source.kind === "report" && ui.reportHref) foot.append(" · ", ui.link("report", ui.reportHref(view.source.report)));
  if (b.footnote) {
    foot.append(" · ");
    const note = el("span", "policy-footnote", "sensitive values replaced");
    note.title = b.footnote;
    foot.appendChild(note);
  }
  box.appendChild(foot);
  return box;
}

/**
 * The whole tab. `state` is {answer, lane, checks, refusal, checking, plan, policy, plans}; `ui` adds {onCheck(plan,
 * policy), canCheck, places(views)?, legend?, onPlanFocus?}. The form is drawn only where behold may run the check (not
 * a static export, a public view or an embed). `state.plans` are the saved plans behold found (behold#1313): the plan
 * field offers them, and before the first check the newest are picks that run a check. `ui.places` answers each
 * view's places on the graph (web/policy-marks.js), `ui.legend` the marks' legend rows.
 */
export function renderPolicyPanel(host, state, now, ui) {
  host.replaceChildren();
  const plans = Array.isArray(state.plans) ? state.plans : [];
  if (ui.canCheck) {
    const form = el("form", "policy-form");
    const field = (name, label, value, placeholder) => {
      const l = el("label", "", label);
      const i = document.createElement("input");
      i.name = name;
      i.value = value;
      i.placeholder = placeholder;
      i.spellcheck = false;
      form.append(l, i);
      l.htmlFor = i.id = `policy-${name}`;
      return i;
    };
    const plan = field("plan", "Plan", state.plan || "", plans.length ? plans[0].path : "plans/dev.json");
    if (plans.length) {
      const list = el("datalist", "");
      list.id = "policy-plans";
      for (const p of plans) {
        const o = el("option", "");
        o.value = p.path;
        list.appendChild(o);
      }
      plan.setAttribute("list", list.id);
      plan.setAttribute("autocomplete", "off");
      form.appendChild(list);
    }
    if (ui.onPlanFocus) plan.addEventListener("focus", () => ui.onPlanFocus());
    const policy = field("policy", "Policies", state.policy ?? "policy", "policy");
    const go = ui.button(state.checking ? "Checking" : "Check", "", () => {});
    go.type = "submit";
    go.disabled = !!state.checking;
    form.appendChild(go);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      ui.onCheck(plan.value, policy.value);
    });
    host.appendChild(form);
    const first = !(state.checks || []).length && !state.refusal;
    if (first && plans.length) {
      const picks = el("div", "policy-picks");
      picks.appendChild(el("span", "policy-picks-label", "Saved plans"));
      for (const p of plans.slice(0, PICKS_MAX)) {
        const b = ui.button(p.path, "policy-pick", () => ui.onCheck(p.path, policy.value));
        b.type = "button";
        b.title = pickTitle(p);
        picks.appendChild(b);
      }
      if (plans.length > PICKS_MAX) picks.appendChild(el("span", "policy-picks-more", `+${plans.length - PICKS_MAX} in the list`));
      host.appendChild(picks);
    } else if (first) host.appendChild(el("div", "tg-legend policy-help", CHECK_HELP));
  }
  if (state.refusal) {
    const err = el("div", "policy-refusal");
    err.appendChild(el("div", "tg-refusal", state.refusal.error));
    if (state.refusal.remedy) err.appendChild(el("div", "tg-legend", state.refusal.remedy));
    host.appendChild(err);
  }
  const views = policyViews(state.answer, state.lane, state.checks);
  if (!views.length && !ui.canCheck) host.appendChild(el("div", "tg-legend", EMPTY));
  const places = ui.places ? ui.places(views) : null;
  const legend = ui.legend ? ui.legend() : [];
  if (legend.length) {
    const row = el("div", "policy-legend");
    row.title = "The cards these findings name are marked on the graph.";
    row.appendChild(el("span", "", "On graph:"));
    for (const r of legend) {
      const k = el("span", `policy-key policy-key-${r.tone}`, r.label);
      row.appendChild(k);
    }
    host.appendChild(row);
  }
  views.forEach((v, i) => host.appendChild(blockElement(v, now, ui, places ? places[i] : null)));
}
