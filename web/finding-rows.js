// How a finding is drawn, in the Policy tab, the Audit tab and the Inspect
// pane: one compact row, opened for the rest of its message, its fix and what
// the plan changes. Findings of one rule share a header. The text comes from a
// policy, a report or a file in the folder, so it is only ever set as text.

export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A text's runs of prose and of `code`. A backtick with no partner is prose. */
export function codeParts(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ code: m[1] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The longest word a line holds before it needs a place to break. */
const LONG_WORD = 18;
/** Append `text`, with a place to break after each separator of a long word, so an address does not break inside a name. */
export function appendWords(host, text) {
  for (const word of text.split(/(\s+)/)) {
    if (word.length <= LONG_WORD) {
      if (word) host.append(word);
      continue;
    }
    for (const piece of word.match(/[^./:_,=-]*[./:_,=-]+|[^./:_,=-]+/g)) host.append(piece, el("wbr"));
  }
  return host;
}

/** Append `text` to `host`, what stands between backticks as `<code>`. */
export function appendProse(host, text) {
  for (const p of codeParts(text)) {
    if (p.code === undefined) appendWords(host, p.text);
    else {
      const c = el("code");
      appendWords(c, p.code);
      host.append(c);
    }
  }
  return host;
}

const NOT_AN_END = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|incl|resp|no|fig|[A-Z])\.$/i;

/**
 * A message's sentences. A sentence ends at `.`, `!` or `?` before white space and a capital, a backtick, a quote or
 * a bracket, never inside backticks, double quotes or brackets, nor after an abbreviation; a line break ends one too.
 * When a pair is left open the ends cannot be told, and the answer is null.
 */
export function sentences(text) {
  const out = [];
  let from = 0;
  let code = false;
  let quote = false;
  let depth = 0;
  const cut = (to) => {
    const s = text.slice(from, to).trim();
    if (s) out.push(s);
    from = to;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "`") code = !code;
    if (code) continue;
    if (c === '"') quote = !quote;
    if (quote) continue;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth = Math.max(0, depth - 1);
    if (depth) continue;
    if (c === "\n") cut(i + 1);
    else if (".!?".includes(c) && /^\s+[A-Z`"(]/.test(text.slice(i + 1, i + 12)) && !NOT_AN_END.test(text.slice(Math.max(from, i - 10), i + 1))) cut(i + 1);
  }
  if (code || quote || depth) return null;
  cut(text.length);
  return out;
}

/** A message's headline and the sentences after it. `whole` when it could not be split safely. */
export function splitMessage(text) {
  const all = sentences(text);
  return all && all.length ? { headline: all[0], rest: all.slice(1), whole: false } : { headline: text, rest: [], whole: true };
}

const tokens = (s) => s.match(/(?:`[^`]*`|\S)+/g) || [];
const bare = (s) => s.replace(/^["'`(]+|["'`),;:]+$/g, "");

/** What several texts have in common, with `…` where they differ, and what each one has there. Null when less than half is common. */
export function shared(texts) {
  if (texts.every((t) => t === texts[0])) return { text: texts[0], gaps: texts.map(() => "") };
  const words = texts.map(tokens);
  const least = Math.min(...words.map((w) => w.length));
  const most = Math.max(...words.map((w) => w.length));
  const same = (at) => words.every((w) => at(w) === at(words[0]));
  const out = [];
  const gaps = texts.map(() => []);
  let common = 0;
  if (least === most) {
    let open = null;
    for (let i = 0; i < most; i++) {
      if (same((w) => w[i])) {
        out.push(words[0][i]);
        common++;
        open = null;
      } else {
        if (!open) {
          open = gaps.map((g) => (g.push([]), g[g.length - 1]));
          out.push("…");
        }
        words.forEach((w, n) => open[n].push(w[i]));
      }
    }
  } else {
    let head = 0;
    while (head < least && same((w) => w[head])) head++;
    let tail = 0;
    while (tail < least - head && same((w) => w[w.length - 1 - tail])) tail++;
    common = head + tail;
    out.push(...words[0].slice(0, head), "…", ...words[0].slice(words[0].length - tail));
    words.forEach((w, n) => gaps[n].push(w.slice(head, w.length - tail)));
  }
  if (common * 2 < most) return null;
  return { text: out.join(" "), gaps: gaps.map((g) => g.map((ws) => bare(ws.join(" "))).filter(Boolean).join(" · ")) };
}

/**
 * One rule's findings as a header and a line each: the headline they share (null when they share too little), the
 * sentences and fix every one has, and for each what is its own.
 */
export function groupText(items) {
  const parts = items.map((f) => splitMessage(f.message));
  const head = shared(parts.map((p) => p.headline));
  const rest = parts[0].rest.filter((s) => parts.every((p) => p.rest.includes(s)));
  const fix = items.every((f) => f.fix === items[0].fix) ? items[0].fix || "" : "";
  const plain = (s) => bare(s).replaceAll("/", ".");
  return {
    headline: head ? head.text : null,
    rest,
    fix,
    own: items.map((f, i) => ({
      differs: head ? (plain(head.gaps[i]) === plain(f.place || "") ? "" : head.gaps[i]) : "",
      headline: head ? "" : parts[i].headline,
      rest: parts[i].rest.filter((s) => !rest.includes(s)),
      fix: fix ? "" : f.fix || "",
    })),
  };
}

/** Findings in order, those of one rule and severity together where the first of them stands. A finding with no rule stands alone. */
export function byRule(items) {
  const groups = [];
  const at = new Map();
  for (const f of items) {
    const key = f.rule ? `${f.sev} ${f.rule}` : null;
    if (key && at.has(key)) at.get(key).push(f);
    else {
      const g = [f];
      groups.push(g);
      if (key) at.set(key, g);
    }
  }
  return groups;
}

/** An address or path as the part that may be cut and the end that is always shown. */
export function middle(text) {
  if (text.length <= 24) return [text, ""];
  for (let i = text.length - 22; i <= text.length - 5; i++) if ("./:".includes(text[i])) return [text.slice(0, i), text.slice(i)];
  return [text.slice(0, -12), text.slice(-12)];
}

/** An address or path in monospace, cut in its middle when there is no room, the whole of it on hover. */
export function placeEl(text, cls = "") {
  const e = el("span", `fd-place${cls ? ` ${cls}` : ""}`);
  const [a, b] = middle(text);
  e.append(el("span", "fd-place-a", a));
  if (b) e.append(el("span", "fd-place-b", b));
  e.title = text;
  return e;
}

/** What a tab remembers between two drawings: the rows opened or closed, and the severities hidden. */
const memory = new WeakMap();
export const newMemory = () => ({ open: new Map(), hidden: new Set() });
export function memoryOf(host) {
  if (!memory.has(host)) memory.set(host, newMemory());
  return memory.get(host);
}

/** A `<details>` that stays as the person left it when the tab is drawn again. */
export function keptDetails(cls, key, mem, open = false) {
  const d = el("details", cls);
  d.open = mem.open.has(key) ? mem.open.get(key) : open;
  d.addEventListener("toggle", () => mem.open.set(key, d.open));
  return d;
}

/** A unified diff, its added and removed lines tinted. */
export function diffEl(diff) {
  const pre = el("pre", "fd-diff");
  const lines = el("span", "fd-diff-lines");
  for (const l of diff.replace(/\n$/, "").split("\n")) {
    const kind = /^(\+\+\+|---)/.test(l) ? "file" : l[0] === "+" ? "add" : l[0] === "-" ? "del" : l.startsWith("@@") ? "hunk" : "same";
    lines.append(el("span", `fd-diff-${kind}`, `${l}\n`));
  }
  pre.append(lines);
  pre.tabIndex = 0;
  return pre;
}

/** The control at a row's right: show its card, or why it has none. */
function controlEl(f) {
  if (f.onShow) {
    const b = el("button", "fd-show", "show");
    b.type = "button";
    b.title = "Show this card on the graph";
    b.setAttribute("aria-label", `Show ${f.place || "this card"} on the graph`);
    b.addEventListener("click", (e) => {
      // Inside a summary, the press shows the card and leaves the row as it is.
      e.preventDefault();
      e.stopPropagation();
      f.onShow();
    });
    return b;
  }
  if (!f.off) return null;
  const o = el("span", `fd-off ${f.cls ? `${f.cls}-off` : ""}`.trim(), f.off.label);
  o.title = [f.off.why, f.off.fix].filter(Boolean).join("\n");
  return o;
}

const messageCls = (f, cls) => `${cls}${f.cls ? ` ${f.cls}-message` : ""}`;

/** What an open row shows, or null when there is nothing more: the rest of the message, the fix, and the row's own blocks. */
function bodyEl(f, { rest = [], fix = "", blocks = [], off = null }) {
  const kids = [];
  if (rest.length) kids.push(appendProse(el("div", messageCls(f, "fd-rest")), rest.join(" ")));
  if (fix || blocks.some((b) => b.fix)) {
    const box = el("div", "fd-fix");
    box.append(el("div", "fd-fix-label", "Fix"));
    if (fix) box.append(appendProse(el("div", "fd-fix-text"), fix));
    for (const b of blocks) if (b.fix) box.append(b.draw());
    kids.push(box);
  }
  for (const b of blocks) if (!b.fix) kids.push(b.draw());
  if (off && off.fix) kids.push(appendProse(el("div", `fd-off-fix${f.cls ? ` ${f.cls}-off-fix` : ""}`), off.fix));
  if (!kids.length) return null;
  const body = el("div", "fd-body");
  body.append(...kids);
  return body;
}

/** The most characters of a headline two lines hold; a longer one opens to be read whole. */
const HEADLINE_FITS = 96;

/** A row: a `<details>` when it has more to show, else a plain box. */
function rowEl(cls, key, mem, lines, body, longer) {
  const more = body || longer;
  const row = more ? keptDetails(`fd ${cls}`, key, mem) : el("div", `fd ${cls}`);
  const top = el(more ? "summary" : "div", "fd-sum");
  top.append(...lines);
  row.append(top);
  if (body) row.append(body);
  return row;
}

function ruleEl(f, count = 0) {
  const chip = el(f.ruleHref ? "a" : "span", `fd-rule${f.cls ? ` ${f.cls}-rule` : ""}`, count ? `${f.rule} · ${count}` : f.rule);
  chip.title = f.ruleTitle || f.rule;
  if (f.ruleHref) {
    chip.href = f.ruleHref;
    chip.addEventListener("click", (e) => e.stopPropagation());
  }
  return chip;
}
const lineEl = (cls, ...kids) => {
  const line = el("span", cls);
  line.append(...kids.filter(Boolean));
  return line.childNodes.length ? line : null;
};
const headlineEl = (f, text, whole = false) => appendProse(el("span", messageCls(f, `fd-headline${whole ? " fd-whole" : ""}`)), text);
const placeOf = (f) => (f.place ? placeEl(f.place, f.placeCls || "") : null);
const engineOf = (f) => (f.engine ? el("span", "fd-engine policy-engine", `engine ${f.engine}`) : null);

/** One finding alone on its row. */
export function findingRow(f, mem = newMemory()) {
  const { headline, rest, whole } = splitMessage(f.message);
  const lines = [lineEl("fd-line", f.rule ? ruleEl(f) : null, placeOf(f), engineOf(f), controlEl(f)), headlineEl(f, headline, whole)].filter(Boolean);
  const body = bodyEl(f, { rest, fix: f.fix, blocks: f.blocks, off: f.off });
  return rowEl(`sev-${f.sev} ${f.rowCls || ""}`.trim(), f.key, mem, lines, body, headline.length > HEADLINE_FITS);
}

/** The most characters of its own text a grouped finding shows without opening. */
const OWN_FITS = 110;

/** Findings of one rule: the rule, their count and what they share, then a line for each. */
function groupEl(items, mem) {
  const first = items[0];
  const t = groupText(items);
  const box = el("div", `fd-group sev-${first.sev}`);
  // A block every finding has (a file's diff) stands once, under the header.
  const common = (first.blocks || []).filter((b) => b.id && items.every((f) => (f.blocks || []).some((x) => x.id === b.id)));
  const isCommon = (b) => common.some((c) => c.id === b.id);
  const lines = [lineEl("fd-line", ruleEl(first, items.length)), t.headline === null ? null : headlineEl(first, t.headline)].filter(Boolean);
  const body = bodyEl(first, { rest: t.rest, fix: t.fix, blocks: common });
  box.append(rowEl("fd-group-head", `group ${first.key}`, mem, lines, body, (t.headline || "").length > HEADLINE_FITS));
  const list = el("div", "fd-kids");
  items.forEach((f, i) => {
    const own = t.own[i];
    const said = own.rest.join(" ");
    const short = said.length > 0 && said.length <= OWN_FITS;
    const differs = own.differs ? el("span", "fd-differs", own.differs) : null;
    if (differs) differs.title = own.differs;
    const kid = [lineEl("fd-line", placeOf(f), differs, engineOf(f), controlEl(f)), own.headline ? headlineEl(f, own.headline) : null, short ? appendProse(el("span", messageCls(f, "fd-own")), said) : null].filter(Boolean);
    const more = bodyEl(f, { rest: short ? [] : own.rest, fix: own.fix, blocks: (f.blocks || []).filter((b) => !isCommon(b)), off: f.off });
    list.append(rowEl(`fd-kid ${f.rowCls || ""}`.trim(), f.key, mem, kid, more, own.headline.length > HEADLINE_FITS));
  });
  box.append(list);
  return box;
}

/**
 * Findings as rows, those of one rule grouped. A finding is
 * `{ key, sev: "error"|"warning"|"info", message, rule?, ruleTitle?, ruleHref?, place?, placeCls?, engine?, fix?,
 * onShow?, off?: {label, why, fix?}, blocks?: [{id?, fix?, draw()}], cls?, rowCls? }`; `cls` prefixes the class names
 * a tab adds to a row's parts. Answers `[{ el, sev }]`, which {@link severityChips} hides and shows.
 */
export function findingRows(items, mem = newMemory()) {
  return byRule(items).map((g) => ({ el: g.length > 1 ? groupEl(g, mem) : findingRow(g[0], mem), sev: g[0].sev }));
}

/**
 * The counts by severity, each a toggle that hides and shows its rows. `counts` is `[{ sev, n, label, cls? }]`, `rows`
 * is what {@link findingRows} answered, and `sections` are `{ el, sevs }`, hidden while all they hold is hidden.
 * `scope` keeps one block's choice apart from another's.
 */
export function severityChips(counts, { rows = [], sections = [], mem = newMemory(), scope = "" }) {
  const id = (sev) => `${scope} ${sev}`;
  const apply = () => {
    for (const r of rows) r.el.hidden = mem.hidden.has(id(r.sev));
    for (const s of sections) s.el.hidden = s.sevs.length > 0 && s.sevs.every((sev) => mem.hidden.has(id(sev)));
  };
  const chips = counts.map(({ sev, n, label, cls }) => {
    const b = el("button", `fd-count sev-${sev}${cls ? ` ${cls}` : ""}`, label);
    b.type = "button";
    b.disabled = !n;
    const say = () => {
      const off = mem.hidden.has(id(sev));
      b.setAttribute("aria-pressed", String(!off));
      b.title = n ? `${off ? "Show" : "Hide"} these findings` : "";
    };
    b.addEventListener("click", () => {
      if (mem.hidden.has(id(sev))) mem.hidden.delete(id(sev));
      else mem.hidden.add(id(sev));
      say();
      apply();
    });
    say();
    return b;
  });
  apply();
  return chips;
}
