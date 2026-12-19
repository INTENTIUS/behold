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

/** What the tab says when it has nothing to show. */
export const EMPTY = "No policy verdict yet. A terragucci report with policy on shows one per root, and Check runs the project's TypeScript policies over a saved plan.";

export const CHECK_HELP = "Save a plan in the project with terraform show -json p > plans/dev.json (or tofu show -json), then check it with the policies in policy/.";

/** One block as DOM. `ui` is {button, copy, link}. */
export function blockElement(view, now, ui) {
  const b = policyBlock(view, now);
  const box = document.createElement("div");
  box.className = `ws-gate policy-block policy-${b.tone}`;
  box.id = blockId(view.root);
  const add = (cls, text, title) => {
    const el = document.createElement("div");
    el.className = cls;
    el.textContent = text;
    if (title) el.title = title;
    box.appendChild(el);
    return el;
  };
  add("ws-gate-title", b.title);
  add("ws-gate-facts", b.header);
  const src = add("ws-gate-note", b.source);
  if (view.source.kind === "report" && ui.reportHref) src.append(" · ", ui.link("report", ui.reportHref(view.source.report)));
  if (b.rules) add("ws-gate-note", `${b.rulesLine} Rules: ${b.rules.map((r) => r.text).join(", ")}`);
  if (b.error) add("policy-error", b.error);
  const finding = (f) => {
    const row = document.createElement("div");
    row.className = "policy-finding";
    const meta = [f.rule ? `rule ${f.rule}` : "", f.resource || ""].filter(Boolean).join(" · ");
    if (meta) {
      const m = document.createElement("div");
      m.className = "policy-meta";
      m.textContent = meta;
      if (f.ruleTitle) m.title = f.ruleTitle;
      row.appendChild(m);
    }
    const msg = document.createElement("div");
    msg.className = "policy-message";
    msg.textContent = f.message;
    row.appendChild(msg);
    return row;
  };
  for (const f of b.denials) box.appendChild(finding(f));
  if (b.warnings.length) {
    const w = document.createElement("div");
    w.className = "policy-warnings";
    const h = document.createElement("div");
    h.className = "policy-meta";
    h.textContent = b.warningsHeading;
    w.appendChild(h);
    for (const f of b.warnings) w.appendChild(finding(f));
    box.appendChild(w);
  }
  if (b.overrideLine) add("ws-gate-note", b.overrideLine);
  if (b.command) {
    const cmd = document.createElement("code");
    cmd.className = "tg-command";
    cmd.textContent = b.command;
    const copy = ui.button("Copy", "", () => ui.copy(b.command, copy));
    copy.title = "Copy the line. Run it at your shell with a reason: the override is yours, in git.";
    box.append(cmd, copy);
  }
  if (b.footnote) add("ws-gate-note policy-footnote", b.footnote);
  return box;
}

/**
 * The whole tab. `state` is {answer, lane, checks, refusal, checking, plan, policy}; `ui` adds {onCheck(plan, policy),
 * canCheck}. The form is drawn only where behold may run the check (not a static export, a public view or an embed).
 */
export function renderPolicyPanel(host, state, now, ui) {
  host.replaceChildren();
  if (ui.canCheck) {
    const form = document.createElement("form");
    form.className = "policy-form";
    const field = (name, label, value, placeholder) => {
      const l = document.createElement("label");
      l.textContent = label;
      const i = document.createElement("input");
      i.name = name;
      i.value = value;
      i.placeholder = placeholder;
      i.spellcheck = false;
      l.appendChild(i);
      form.appendChild(l);
      return i;
    };
    const plan = field("plan", "Plan", state.plan || "", "plans/dev.json");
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
    const help = document.createElement("div");
    help.className = "tg-legend";
    help.textContent = CHECK_HELP;
    host.appendChild(help);
  }
  if (state.refusal) {
    const err = document.createElement("div");
    err.className = "tg-refusal";
    err.textContent = state.refusal.error;
    const fix = document.createElement("div");
    fix.className = "tg-legend";
    fix.textContent = state.refusal.remedy || "";
    host.append(err, fix);
  }
  const views = policyViews(state.answer, state.lane, state.checks);
  if (!views.length) {
    const none = document.createElement("div");
    none.className = "tg-legend";
    none.textContent = EMPTY;
    host.appendChild(none);
  }
  for (const v of views) host.appendChild(blockElement(v, now, ui));
}
