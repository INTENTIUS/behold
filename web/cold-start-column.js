// behold#1273: draws web/cold-start-layers.js's column in the Cold Start tab.
// Read only: the terminal drives the recovery. The only buttons copy a line
// for the terminal; the rest open and close layers and their "?" text.
import { fateSwatch } from "./cold-start-canvas-paint.js";

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** A line for the terminal with its copy button. */
function copyRow(line, actions) {
  const row = el("div", "prow carve-cmd-row cs-copy");
  // Shown broken only between flags, each flag kept whole; the copy button copies the one line.
  const code = el("code", "grow carve-cmd-text");
  line.split(/ (?=--)/).forEach((part, i) => {
    if (i) code.append(" ");
    // A flag stays whole; the command before the flags, a long path, may break anywhere.
    code.appendChild(el("span", i ? "cs-flag" : "cs-cmd", part));
  });
  code.title = line;
  const b = el("button", "act carve-copy", "copy");
  b.title = "Copy to paste in your terminal";
  b.addEventListener("click", () => actions.copy(line, b));
  row.append(code, b);
  return row;
}

/** The step's own explanation, closed until asked for. */
function help(text) {
  const d = el("details", "cs-help");
  d.appendChild(el("summary", null, "?"));
  d.appendChild(el("p", "panel-muted", text));
  return d;
}

function lines(box, list, cls = "panel-muted") {
  for (const t of list || []) box.appendChild(el("p", cls, t));
}

/** The terminal's questions as it prints them: each with its choices, each run of ticks one checklist with its reason once. */
function questionsBox(box, groups) {
  for (const g of groups) {
    if (g.kind === "checklist") {
      const item = el("div", "cs-question cs-checklist");
      if (g.detail.length) item.appendChild(el("pre", "cs-output", g.detail.join("\n")));
      // A list to read: the line below ticks them in the terminal.
      item.appendChild(el("p", "cs-state", "The line below ticks these in the terminal."));
      const list = el("ul", "cs-ticks");
      for (const t of g.items) list.appendChild(el("li", null, t));
      item.appendChild(list);
      box.appendChild(item);
      continue;
    }
    const q = g.q;
    const item = el("div", "cs-question");
    item.dataset.question = q.code;
    item.appendChild(el("p", "cs-question-text", q.text));
    if (q.detail.length) item.appendChild(el("pre", "cs-output", q.detail.join("\n")));
    if (q.choices.length) {
      const list = el("ul", "cs-choices");
      for (const ch of q.choices) list.appendChild(el("li", null, `${ch.value}: ${ch.text}`));
      item.appendChild(list);
    }
    box.appendChild(item);
  }
}

/** The one thing to do, the strongest line in the column: a terminal glyph and its words. */
function actionLine(text) {
  const p = el("p", "cs-action");
  const glyph = el("span", "cs-glyph", ">_");
  glyph.setAttribute("aria-hidden", "true");
  p.append(glyph, el("span", null, text));
  return p;
}

/** What the open layer shows: the action, then the question and its facts; or the terminal at work. */
function currentBox(c, actions) {
  const box = el("div", `cs-now cs-now-${c.kind}`);
  box.dataset.now = c.kind;
  if (c.action) box.appendChild(actionLine(c.action));
  if (c.title) {
    const head = el("p", c.muted ? "cs-now-title cs-muted" : "cs-now-title", c.title);
    if (c.kind === "running") head.prepend(el("span", "cs-pulse"));
    box.appendChild(head);
  }
  if (c.groups && c.groups.length) questionsBox(box, c.groups);
  lines(box, c.facts, "cs-state");
  if (c.diff && c.diff.length) box.appendChild(el("pre", "cs-output cs-diff", c.diff.join("\n")));
  if (c.more) box.appendChild(el("p", "cs-state cs-muted", c.more));
  if (c.tail && c.tail.length) box.appendChild(el("pre", "cs-output", c.tail.slice(-12).join("\n")));
  if (c.cloud) box.appendChild(el("p", "cs-cloud-write", c.cloud));
  if (c.line) box.appendChild(copyRow(c.line, actions));
  if (c.line && c.then) {
    box.appendChild(el("p", "cs-state", "Once it has run, this line goes on:"));
    box.appendChild(copyRow(c.then, actions));
  }
  return box;
}

/** Text cut in the middle to `chars`, its start and its end kept. */
export function middle(text, chars) {
  const t = String(text);
  if (t.length <= chars) return t;
  const head = Math.ceil((chars - 3) / 2);
  return `${t.slice(0, head)}...${t.slice(t.length - (chars - 3 - head))}`;
}

/** The unit's resources, one a line under its fate's heading and count: the address on the left, the live id on the right; the picked one lit. Scrolls on its own. */
export function resourceList(d) {
  const box = el("div", "cs-res-scroll");
  for (const r of d.rows) {
    const head = el("div", "cs-res-head");
    head.dataset.fate = r.fate;
    head.append(fateSwatch(r.fate), ` ${r.word} `, el("span", "cs-count", String(r.count)));
    box.appendChild(head);
    const list = el("ul", "cs-res-list");
    list.dataset.fate = r.fate;
    for (const it of r.items) {
      const li = el("li");
      li.dataset.address = it.address;
      const a = el("span", "cs-res-addr", middle(it.address, it.id ? 32 : 58));
      a.title = it.address;
      li.appendChild(a);
      if (it.id) {
        const id = el("span", "cs-res-id", middle(it.id, 20));
        id.title = it.id;
        li.appendChild(id);
      }
      if (d.resource && d.resource.address === it.address) li.dataset.picked = "1";
      list.appendChild(li);
    }
    if (r.more) list.appendChild(el("li", "panel-muted", `and ${r.more} more`));
    box.appendChild(list);
  }
  return box;
}

/** One unit opened from the canvas: its fate table and its exceptions. */
function drillBox(d, actions) {
  const box = el("div", "cs-drill");
  box.dataset.drill = d.label;
  const head = el("div", "cs-head");
  head.appendChild(el("h3", null, `${d.label}: ${d.word}`));
  const close = el("button", "act cs-close", "close");
  close.title = "Back to the recovery";
  close.addEventListener("click", () => actions.closeDrill());
  head.appendChild(close);
  box.appendChild(head);
  box.appendChild(resourceList(d));
  if (d.groups && d.groups.length) {
    const wait = el("div", "cs-now cs-now-waiting");
    if (d.action) wait.appendChild(actionLine(d.action));
    questionsBox(wait, d.groups);
    if (d.line) wait.appendChild(copyRow(d.line, actions));
    box.appendChild(wait);
  }
  for (const x of d.exceptions) {
    const item = el("div", `cs-exception cs-exception-${x.fate}`);
    item.dataset.address = x.address;
    item.appendChild(el("p", null, x.text));
    if (x.question && x.question !== x.text) item.appendChild(el("p", "panel-muted", x.question));
    if (x.line) item.appendChild(copyRow(x.line, actions));
    box.appendChild(item);
  }
  if (d.more) box.appendChild(el("p", "panel-muted", `and ${d.more} more`));
  return box;
}

/**
 * Render `column` (coldColumn) into `host`. `view.open`: the finished layers
 * opened; `view.drill`: a unit opened from the canvas (unitDrill), shown above
 * the layers. `actions`: {copy(line, button), toggle(id), closeDrill(), report()}.
 */
export function renderColdColumn(host, column, view, actions) {
  host.innerHTML = "";
  const body = el("div", "cs-column");
  host.appendChild(body);
  if (column.empty) {
    body.dataset.empty = "1";
    body.appendChild(actionLine(column.title));
    body.appendChild(copyRow(column.line, actions));
    return;
  }
  if (view.drill) body.appendChild(drillBox(view.drill, actions));
  // The resource picked on the canvas: its line in view inside the list.
  const lit = body.querySelector(".cs-res-list li[data-picked]");
  if (lit && lit.scrollIntoView) lit.scrollIntoView({ block: "nearest" });
  for (const l of column.layers) {
    if (l.status === "todo") {
      const row = el("div", "cs-layer cs-layer-todo", l.label);
      row.dataset.layer = l.id;
      body.appendChild(row);
      continue;
    }
    if (l.status === "done") {
      const d = el("details", "cs-layer cs-layer-done");
      d.dataset.layer = l.id;
      d.open = view.open.has(l.id);
      const s = el("summary");
      s.append(el("span", "cs-check"), `${l.label}: ${l.summary}`);
      d.appendChild(s);
      d.addEventListener("toggle", () => actions.toggle(l.id, d.open));
      lines(d, l.detail);
      d.appendChild(help(l.help));
      body.appendChild(d);
      continue;
    }
    const box = el("div", "cs-layer cs-layer-current");
    box.dataset.layer = l.id;
    const head = el("div", "cs-head");
    head.appendChild(el("h3", null, l.summary ? `${l.label}: ${l.summary}` : l.label));
    head.appendChild(help(l.help));
    box.appendChild(head);
    box.appendChild(currentBox(column.current, actions));
    if (l.detail.length) {
      const d = el("details", "cs-detail");
      d.open = view.open.has(l.id);
      d.appendChild(el("summary", null, "each folder"));
      d.addEventListener("toggle", () => actions.toggle(l.id, d.open));
      lines(d, l.detail);
      box.appendChild(d);
    }
    body.appendChild(box);
  }
  if (column.recovered) {
    const end = el("div", "cs-recovered");
    if (column.result) end.appendChild(el("p", "cs-result", column.result));
    const a = el("a", "cs-report", "Open the report");
    a.href = "#";
    a.addEventListener("click", (e) => {
      e.preventDefault();
      actions.report();
    });
    end.appendChild(a);
    body.appendChild(end);
  }
}
