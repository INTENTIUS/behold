/**
 * `behold cold-start` on a terminal: the screens. One question per screen,
 * choices as keys, the longer words behind `?`. Pure drawing and key
 * handling over a {@link Term}: src/cold-start-cli.ts decides what is
 * asked, from the hold's own data, and applies the answer.
 *
 * A screen reads keys and hands back what was picked. The command runs an
 * apply only on the keypress or typed word a screen hands back.
 */
import { spawnSync } from "node:child_process";
import { emitKeypressEvents } from "node:readline";

/** The terminal a wizard talks to. Tests give a scripted one. */
export interface Term {
  write(text: string): void;
  /** One key: "enter", "up", "down", "left", "right", "space", "backspace", "esc", "ctrl-c", or the character. */
  key(): Promise<string>;
  /** A typed line. A secret is read with echo off and never written back. */
  line(prompt: string, opts?: { secret?: boolean; initial?: string }): Promise<string>;
  color: boolean;
  columns: number;
  /** The terminal's height, when it is known: a screen taller than it cuts its body to fit. */
  rows?: number;
  /** Screens replace each other in place, and work in progress redraws its lines (a real terminal). */
  live: boolean;
  /** Keys pressed while work runs. Answers the function that stops listening. */
  listen?(cb: (k: string) => void): () => void;
  /** Give the terminal back: raw mode off, cursor shown. Safe to call more than once. */
  close?(): void;
  /** Why keys can no longer be read, once the input closed. */
  closed?: string;
  /** Throw away keys typed before the screen the person now sees: they were meant for another one. */
  drop?(): void;
  /** The stop key the person pressed ("q" or "ctrl-c"), once a screen took it as a stop. */
  stopKey?: string;
}

/** A key a person may press where a menu waits, and what it answers. */
export interface MenuKey {
  key: string;
  label: string;
  value: string;
}

/** The key that opens behold's view, on every screen where nothing is typed. */
export const VIEW_KEY = "[v] view in behold";

/** behold's view on `v`, from any screen: answers the line to show. A hint shows once, above the keys. */
export interface BeholdKey {
  b?: () => Promise<string>;
  hint?: string;
}

export interface MenuOption {
  label: string;
  value: string;
  /** Where the candidate came from: muted, after the label. */
  source?: string;
}

/** What the header shows: the six steps and the folders done. */
export interface Where {
  steps: { label: string; done: boolean }[];
  folders: { done: number; total: number };
  /** What the count counts: "folder" (the default), or "deployment" once a folder is deployed more than once. */
  noun?: string;
}

const ESC = "\x1b[";
const paint = (t: Term, code: string, s: string) => (t.color ? `${ESC}${code}m${s}${ESC}0m` : s);
export const bold = (t: Term, s: string) => paint(t, "1", s);
export const dim = (t: Term, s: string) => paint(t, "2", s);
export const green = (t: Term, s: string) => paint(t, "32", s);
export const red = (t: Term, s: string) => paint(t, "31", s);
export const cyan = (t: Term, s: string) => paint(t, "36", s);

/** `Cold Start  ● Open ● List ○ Check ○ Match ○ Choose ○ Done   3 of 8 folders` */
export function headerLine(t: Term, w: Where): string {
  const current = w.steps.findIndex((s) => !s.done);
  // Filled once done, ringed where the recovery stands, hollow after it: in step order.
  const dots = w.steps.map((s, i) => (s.done ? green(t, `● ${s.label}`) : i === current ? bold(t, cyan(t, `◉ ${s.label}`)) : dim(t, `○ ${s.label}`))).join(" ");
  const n = w.folders.total;
  return `${bold(t, "Cold Start")}  ${dots}   ${n ? `${w.folders.done} of ${n} ${w.noun ?? "folder"}${n === 1 ? "" : "s"}` : ""}`.trimEnd();
}

/** `■■■■□□□□ 4 of 8 in state` */
export function progressRow(done: number, total: number, word = "in state"): string {
  if (!total) return "";
  const width = Math.min(total, 20);
  const full = Math.round((done / total) * width);
  return `${"■".repeat(full)}${"□".repeat(width - full)} ${done} of ${total} ${word}`;
}

/** A diff's lines, coloured: added green, removed red. */
export function diffLines(t: Term, lines: readonly string[]): string[] {
  return lines.map((l) => asIs(/^\+/.test(l) ? green(t, `  ${l}`) : /^-/.test(l) ? red(t, `  ${l}`) : `  ${l}`));
}

/** Whether a hold's detail is a diff: lines that open with + or -. */
export function isDiff(detail: readonly string[] | undefined): boolean {
  const d = detail ?? [];
  return d.length > 0 && d.filter((l) => /^[+-]/.test(l)).length >= Math.max(1, Math.ceil(d.length / 2));
}

/**
 * A line broken at word boundaries to the terminal's width. A list item's
 * continuation hangs under its text: after `› 1  `, `[x] `, `- ` or the
 * line's own indent. Colour codes take no width.
 */
export function wrapLine(line: string, cols: number): string[] {
  // A line to copy, or a line of code, stays whole.
  if (line.startsWith(AS_IS)) return [line.slice(1)];
  const width = Math.max(20, cols);
  const plain = visible(line);
  if (plain.length <= width) return [line];
  const lead = /^(\s*(?:[›>]?\s?\d+\s+|\[[ x]\]\s+|[-*+]\s+|[^\s:]{1,40}:\s(?=\S))?)/.exec(plain)?.[1] ?? "";
  const hang = " ".repeat(Math.min(lead.length, Math.floor(width / 2)));
  const out: string[] = [];
  let cur = "";
  let curW = 0;
  // A space that did not fit ends the line: the next word starts the next one, never glued to the last.
  let broke = false;
  for (const tok of line.split(/(\s+)/)) {
    if (!tok) continue;
    const w = visible(tok).length;
    if (/^\s+$/.test(tok)) {
      if (curW && curW + w < width) {
        cur += tok;
        curW += w;
      } else if (curW) broke = true;
      continue;
    }
    if (curW && (broke || curW + w > width)) {
      out.push(cur.trimEnd());
      cur = hang;
      curW = hang.length;
    }
    broke = false;
    cur += tok;
    curW += w;
  }
  if (cur.trim()) out.push(cur.trimEnd());
  return out;
}

/** Marks a line that is never wrapped: a command to copy, a line of a diff. */
export const AS_IS = "\u0001";
export const asIs = (l: string): string => `${AS_IS}${l}`;

/** Write lines, each wrapped to the terminal's width. */
export function say(t: Term, ...lines: string[]): void {
  for (const l of lines) for (const w of wrapLine(l, t.columns || 100)) t.write(`${w}\n`);
}

/** Shorter words for a key, tried in this order when a row of keys does not fit. */
const SHORTER: [RegExp, string][] = [
  [/^\[a\] yes to every read that points at recovered state$/, "[a] yes to all such reads"],
  [/^\[a\] yes to this edit in all (\d+) folders$/, "[a] yes in all $1 folders"],
  [/^\[s\] show the line$/, "[s] show line"],
  [/^\[c\] copy the line$/, "[c] copy line"],
];

/**
 * A row of keys that fits the width: long labels shortened in a fixed order
 * first, then, if it still does not fit, the keys spread evenly over the
 * fewest lines, never broken inside a key.
 */
export function keyRow(keys: string[], cols: number): string[] {
  const width = Math.max(20, cols);
  const gap = "   ";
  let row = [...keys];
  const fits = (r: string[]) => visible(r.join(gap)).length <= width;
  for (const [re, short] of SHORTER) {
    if (fits(row)) break;
    row = row.map((k) => k.replace(re, short));
  }
  if (fits(row)) return [row.join(gap)];
  for (let lines = 2; lines <= row.length; lines++) {
    const per = Math.ceil(row.length / lines);
    const out: string[] = [];
    for (let i = 0; i < row.length; i += per) out.push(row.slice(i, i + per).join(gap));
    if (out.every((l) => visible(l).length <= width)) return out;
  }
  return row;
}

/** A new screen: the old one goes on a real terminal; a blank line parts them elsewhere. */
export function clear(t: Term): void {
  t.write(t.live ? `${ESC}2J${ESC}H` : "\n");
}

/** The first sentence, and the rest. */
export function firstSentence(text: string): [string, string] {
  const m = /^(.+?[.?!])\s+(?=[A-Z0-9"'(])/.exec(text);
  return m ? [m[1]!, text.slice(m[0].length)] : [text, ""];
}

/**
 * One screen that waits for a key. Options are numbered, the first one
 * preselected: Enter takes the marked one, arrows move the mark, a digit
 * picks. Keys answer their own value. `?` shows the help; `q` stops.
 */
export async function menu(t: Term, where: Where, m: { question: string; body?: string[]; options?: MenuOption[]; keys?: MenuKey[]; help?: string[]; helpLabel?: string; note?: string; top?: string[]; noDefault?: boolean } & BeholdKey): Promise<string> {
  const options = m.options ?? [];
  // With noDefault nothing is marked until an arrow moves the mark: Enter alone takes nothing.
  let at = m.noDefault ? -1 : 0;
  let help = false;
  let note = m.note ?? "";
  // The page of a body cut to the terminal's height: d moves it on.
  let page = 0;
  // Keys typed before this screen was drawn answer nothing on it.
  t.drop?.();
  for (;;) {
    clear(t);
    const cols = t.columns || 100;
    const wrap = (ls: readonly string[]) => ls.flatMap((l) => wrapLine(l, cols));
    const head = [headerLine(t, where), ...(m.top ?? []), ""];
    const body = wrap(m.body ?? []);
    // The question, its choices and the keys: below the body, never cut.
    const asked = wrap([bold(t, m.question)]);
    const ask: string[] = [...asked];
    if (options.length) ask.push("", ...wrap(options.map((o, i) => `${i === at ? cyan(t, "›") : " "} ${i + 1}  ${i === at ? bold(t, o.label) : o.label}${o.source ? `  ${dim(t, o.source)}` : ""}`)));
    if (help && m.help && m.help.length) ask.push("", ...wrap(m.help.map((l) => dim(t, l))));
    if (note) ask.push("", ...wrap(note.split("\n")));
    if (m.hint) ask.push("", ...wrap([dim(t, m.hint)]));
    const keys = [...(m.keys ?? [])];
    // Every key's verb in lower case, as the person reads a row of them.
    const verb = (l: string) => (/^[A-Z][a-z]/.test(l) ? l[0]!.toLowerCase() + l.slice(1) : l);
    const named = keys.map((k) => `[${k.key === "enter" ? "Enter" : k.key}] ${verb(k.label)}`);
    // The view key sits after the screen's own keys; before a closing Enter (Done's finish).
    const closing = keys.length > 1 && keys[keys.length - 1]!.key === "enter";
    const withView = m.b ? (closing ? [...named.slice(0, -1), VIEW_KEY, named[named.length - 1]!] : [...named, VIEW_KEY]) : named;
    const rowOf = (shown: string[]) => [...(options.length && !keys.some((k) => k.key === "enter") ? [`[Enter] ${options.length > 1 ? "choose" : "yes"}`] : []), ...shown, ...(m.help && m.help.length ? [`[?] ${m.helpLabel ?? "more"}`] : []), "[q] stop"];
    const fit = fitBody(body, [...head, ...ask, "", ...keyRow([...rowOf(withView), "[d] page"], cols)], t.rows ?? 0, cols, page);
    const row = rowOf(fit.cut ? [...withView, "[d] page the diff"] : withView);
    const keyLines = keyRow(row, cols);
    for (const l of head) t.write(`${l}\n`);
    if (fit.cut) {
      // Taller than the terminal: the body's page, then the question, its choices and the keys as the last lines.
      for (const l of fit.lines) t.write(`${l}\n`);
      t.write(`${dim(t, fit.more)}\n\n`);
    }
    for (const l of [...asked, ...(fit.cut ? [] : body), ...ask.slice(asked.length)]) t.write(`${l}\n`);
    t.write("\n");
    for (const l of keyLines) t.write(`${l}\n`);
    let k: string;
    try {
      k = await t.key();
    } catch {
      return "quit";
    }
    note = "";
    // Only the stop key the row shows stops: q, and Ctrl-C.
    if (k === "q" || k === "ctrl-c") {
      t.stopKey = k;
      return "quit";
    }
    if (k === "?") {
      help = !help;
      continue;
    }
    if (k === "v" && m.b) {
      note = await m.b();
      continue;
    }
    if (k === "d" && fit.cut) {
      page = fit.last ? 0 : page + 1;
      continue;
    }
    if (k === "up" && options.length) at = at < 0 ? options.length - 1 : (at + options.length - 1) % options.length;
    else if ((k === "down" || k === "tab") && options.length) at = (at + 1) % options.length;
    else if (/^[1-9]$/.test(k) && Number(k) <= options.length) return options[Number(k) - 1]!.value;
    else if (k === "enter" && keys.some((x) => x.key === "enter")) return keys.find((x) => x.key === "enter")!.value;
    else if (k === "enter" && options.length && at >= 0) return options[at]!.value;
    else {
      const hit = keys.find((x) => x.key === k);
      if (hit) return hit.value;
    }
  }
}

/** The rows a printed line takes on a terminal `cols` wide: a line kept whole may run over several. */
const rowsOf = (l: string, cols: number) => Math.max(1, Math.ceil(visible(l).length / Math.max(20, cols)));

/**
 * A screen's body cut to the terminal's height: every other line of the
 * screen (`rest`) stays whole, and the body gets the rows left, one of them
 * for the line that says how much more there is and that d pages it. Not cut
 * when the terminal's height is unknown or the whole screen fits. `page`
 * counts from 0; `last` says the page shown is the body's last.
 */
export function fitBody(body: readonly string[], rest: readonly string[], rows: number, cols: number, page = 0): { cut: boolean; lines: string[]; more: string; last: boolean } {
  const need = (ls: readonly string[]) => ls.reduce((n, l) => n + rowsOf(l, cols), 0);
  // The screen ends on a new line: one row more than its lines.
  if (!rows || !body.length || need(body) + need(rest) + 1 <= rows) return { cut: false, lines: [...body], more: "", last: true };
  // A blank line and the more line between the body and the question.
  const room = Math.max(1, rows - need(rest) - 3);
  const starts: number[] = [0];
  for (let i = 0, used = 0; i < body.length; i++) {
    const r = rowsOf(body[i]!, cols);
    if (used + r > room && used > 0) {
      starts.push(i);
      used = 0;
    }
    used += r;
  }
  const p = Math.min(page, starts.length - 1);
  const from = starts[p]!;
  const to = p + 1 < starts.length ? starts[p + 1]! : body.length;
  const last = to >= body.length;
  const more = p === 0 ? `… ${body.length - to} more lines; d shows the whole diff` : last ? `Lines ${from + 1} to ${to} of ${body.length}, the last; d goes back to the first.` : `Lines ${from + 1} to ${to} of ${body.length}; d shows the next ${Math.min(body.length - to, to - from)}.`;
  return { cut: true, lines: body.slice(from, to), more, last };
}

/**
 * A list to tick: space ticks the marked line, Enter goes on once every line
 * is ticked. Answers "done" or "quit".
 */
export async function tickList(t: Term, where: Where, m: { question: string; items: string[]; help?: string[]; top?: string[] } & BeholdKey): Promise<"done" | "quit"> {
  const ticked = m.items.map(() => false);
  let at = 0;
  let help = false;
  let note = "";
  t.drop?.();
  for (;;) {
    clear(t);
    t.write(`${headerLine(t, where)}\n`);
    for (const l of m.top ?? []) t.write(`${l}\n`);
    t.write("\n");
    say(t, bold(t, m.question));
    t.write("\n");
    m.items.forEach((s, i) => say(t, `${i === at ? cyan(t, "›") : " "} [${ticked[i] ? green(t, "x") : " "}] ${s}`));
    if (help && m.help) {
      t.write("\n");
      say(t, ...m.help.map((l) => dim(t, l)));
    }
    if (note) t.write(`\n${note}\n`);
    if (m.hint) t.write(`\n${dim(t, m.hint)}\n`);
    t.write(`\n[Space] tick   [Enter] go on   ${m.b ? `${VIEW_KEY}   ` : ""}${m.help && m.help.length ? "[?] more   " : ""}[q] stop\n`);
    let k: string;
    try {
      k = await t.key();
    } catch {
      return "quit";
    }
    note = "";
    if (k === "q" || k === "ctrl-c") {
      t.stopKey = k;
      return "quit";
    }
    if (k === "?") help = !help;
    else if (k === "v" && m.b) note = await m.b();
    else if (k === "up") at = (at + m.items.length - 1) % m.items.length;
    else if (k === "down" || k === "tab") at = (at + 1) % m.items.length;
    else if (/^[1-9]$/.test(k) && Number(k) <= m.items.length) ticked[Number(k) - 1] = !ticked[Number(k) - 1];
    else if (k === "space") {
      ticked[at] = !ticked[at];
      if (ticked[at] && at < m.items.length - 1) at++;
    } else if (k === "enter") {
      if (ticked.every(Boolean)) return "done";
      note = "Tick each line once it is true.";
    }
  }
}

/** A typed value on its own screen. A secret is read with echo off. Answers undefined when the person stops. */
/** What a line prompt answers when Esc leaves it. */
export const ESC_LINE = "\u001b";

export async function typed(t: Term, where: Where, m: { question: string; prompt: string; secret?: boolean; initial?: string; body?: string[]; top?: string[] }): Promise<string | undefined> {
  clear(t);
  t.write(`${headerLine(t, where)}\n`);
  for (const l of m.top ?? []) t.write(`${l}\n`);
  t.write("\n");
  say(t, bold(t, m.question), ...(m.body ?? []));
  t.write(`\n${dim(t, "[Enter] with nothing typed goes back   [Esc] back")}\n`);
  t.drop?.();
  try {
    const v = await t.line(m.prompt, { secret: !!m.secret, ...(m.initial ? { initial: m.initial } : {}) });
    if (v === ESC_LINE || v.trim() === "") {
      t.stopKey = v === ESC_LINE ? "esc" : "empty";
      return undefined;
    }
    t.stopKey = undefined;
    return v.trim();
  } catch {
    return undefined;
  }
}

/**
 * Work in progress: one live line per folder, spinner and seconds, the
 * folders in state as a row. `v` shows the last lines of the detail.
 */
export class Live {
  private items = new Map<string, { what: string; start: number; end?: number; word?: string }>();
  private log: string[] = [];
  private note = "";
  private drawn = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private frame = 0;
  private detail = false;
  private off: (() => void) | undefined;
  constructor(
    private t: Term,
    private where: () => Where & { inState?: { done: number; total: number } },
    private now: () => number = Date.now,
  ) {}

  /** `b` while work runs: behold's view. */
  onB: (() => Promise<string>) | undefined;
  /** Ring the bell once when a question comes after a wait of over 20 seconds (--no-bell turns it off). */
  bell = true;
  private since = 0;

  /** Start drawing: work is about to run. */
  start(onStop?: (key: string) => void): void {
    if (this.t.live && !this.timer) {
      this.since = this.now();
      this.timer = setInterval(() => {
        this.frame++;
        this.draw();
      }, 120);
    }
    if (this.t.listen && !this.off) {
      // Keys typed before the work began were meant for the screen that closed: none of them stops it.
      this.t.drop?.();
      this.off = this.t.listen((k) => {
        if (k === "d") {
          this.detail = !this.detail;
          this.draw();
        } else if (k === "v" && this.onB) {
          void this.onB().then((line) => {
            this.note = line;
            this.draw();
          });
        } else if ((k === "ctrl-c" || k === "q") && onStop) onStop(k);
      });
    }
  }

  /** Stop drawing: a screen takes the terminal. The lines drawn stay above it until it clears them. */
  pause(quiet = false): void {
    // A question after a long wait: one bell, so a person who looked away hears it.
    if (this.timer && !quiet && this.bell && this.t.live && this.now() - this.since > 20_000) this.t.write("\x07");
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    if (this.off) this.off();
    this.off = undefined;
    this.drawn = 0;
  }

  /** Stop for good: the wizard is leaving. Nothing draws after it, so the last words stay below the last screen. */
  stop(): void {
    this.pause(true);
    this.ended = true;
  }

  private ended = false;

  /** One line of progress, as the plain output would print it. */
  feed(text: string): void {
    for (const raw of text.split("\n")) {
      const line = raw.trimEnd();
      if (!line) continue;
      this.log.push(line);
      if (this.log.length > 200) this.log.shift();
      let m: RegExpExecArray | null;
      if ((m = /^\[(.+?)\] (.+?): (done|stopped[^]*?|cancelled|timed-out) in (.+)$/.exec(line))) {
        const it = this.items.get(m[1]!);
        this.items.set(m[1]!, { what: m[2]!, start: it ? it.start : this.now(), end: this.now(), word: m[3]! });
        if (!this.t.live) this.t.write(`${m[3] === "done" ? green(this.t, "✓") : red(this.t, "✗")} ${m[1]}  ${m[2]}  ${m[4]}\n`);
      } else if ((m = /^\[(.+?)\] (.+)\.\.\.$/.exec(line))) {
        // A new run: the last note was about the work before it.
        this.items.set(m[1]!, { what: m[2]!, start: this.now() });
        this.note = "";
      }
      else if ((m = /^(.+?): (done|stopped[^]*?|cancelled|timed-out) in (.+)$/.exec(line))) {
        this.items.set("account", { what: m[1]!, start: this.items.get("account")?.start ?? this.now(), end: this.now(), word: m[2]! });
        if (!this.t.live) this.t.write(`${m[2] === "done" ? green(this.t, "✓") : red(this.t, "✗")} ${m[1]}  ${m[3]}\n`);
      } else if ((m = /^(.+)\.\.\.$/.exec(line))) {
        this.items.set("account", { what: m[1]!, start: this.now() });
        this.note = "";
      }
      else this.note = line;
    }
    this.draw();
  }

  /**
   * A one-line note the person keeps: in the detail log, under the work
   * while it runs, and written to the terminal between screens, where it
   * stays in the scrollback.
   */
  say(text: string): void {
    this.feed(text);
    if (this.ended || (this.t.live && this.timer)) return;
    for (const l of text.split("\n").map((x) => x.trimEnd()).filter(Boolean)) this.t.write(`${dim(this.t, l)}\n`);
  }

  /** The detail lines so far, for a screen that wants them. */
  lines(): string[] {
    return [...this.log];
  }

  private draw(): void {
    // Only while work runs: a screen or the closing words own the terminal otherwise.
    if (!this.t.live || this.ended || !this.timer) return;
    const spin = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
    const out: string[] = [];
    const w = this.where();
    out.push(headerLine(this.t, w));
    if (w.inState && w.inState.total) out.push(progressRow(w.inState.done, w.inState.total));
    out.push("");
    // Where a question sits: what runs now, to what, how far; and that nothing waits on the person.
    const busy = this.busy();
    out.push(`${cyan(this.t, spin[this.frame % spin.length]!)} ${busy.line}`);
    out.push(dim(this.t, `Nothing to answer yet.${busy.left ? ` ${busy.left}` : ""}`));
    out.push("");
    for (const [who, it] of this.items) {
      const secs = Math.max(0, Math.round(((it.end ?? this.now()) - it.start) / 1000));
      const mark = it.end ? (it.word === "done" ? green(this.t, "✓") : red(this.t, "✗")) : cyan(this.t, spin[this.frame % spin.length]!);
      out.push(`${mark} ${who === "account" ? "" : `${who}  `}${it.what}  ${dim(this.t, `${secs}s`)}`);
    }
    if (this.note) out.push(dim(this.t, this.note));
    if (this.detail) {
      out.push("");
      for (const l of this.log.slice(-15)) out.push(dim(this.t, l));
    }
    // Only the keys that work while it runs: no Enter, no numbers.
    out.push("");
    out.push(workKeys(this.detail, !!this.onB));
    const cols = Math.max(20, this.t.columns || 100);
    const fitted = out.map((l) => (visible(l).length > cols ? `${l.slice(0, cols - 1)}…` : l));
    let s = "";
    if (this.drawn) s += `${ESC}${this.drawn}F${ESC}J`;
    else s += `${ESC}2J${ESC}H`;
    s += `${fitted.join("\n")}\n`;
    this.drawn = fitted.length;
    this.t.write(s);
  }

  /** The newest run in flight, in words, with its count or its time so far, and the time left when earlier runs of its kind say. */
  private busy(): { line: string; left: string } {
    const running = [...this.items].filter(([, it]) => !it.end);
    const at = running[running.length - 1];
    if (!at) return { line: "Working.", left: "" };
    const [who, it] = at;
    const ms = this.now() - it.start;
    const count = /\b(\d+) of (\d+)( [a-z]+)?/.exec(this.note);
    const line = `${doing(it.what, who === "account" ? "" : who)}: ${count ? count[0] : clock(ms)}`;
    const past = [...this.items.values()].filter((x) => x.end && x.word === "done" && x.what === it.what).map((x) => x.end! - x.start);
    if (!past.length) return { line, left: "" };
    const rest = past.reduce((a, b) => a + b, 0) / past.length - ms;
    return { line, left: rest <= 10_000 ? "A few seconds left." : rest < 45_000 ? "Under a minute left." : rest < 90_000 ? "About a minute left." : `About ${Math.round(rest / 60_000)} minutes left.` };
  }
}

/** The key row while work runs. */
export function workKeys(detail: boolean, view: boolean): string {
  return `[d] ${detail ? "less" : "detail"}${view ? `   ${VIEW_KEY}` : ""}   [q] stop`;
}

/** 72 seconds as "1m 12s". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** A step's words as what runs: "Match the folder" for network is "Matching network"; "Read matches from the log" is "Reading matches from the log for network". */
export function doing(what: string, who: string): string {
  // A tool's own words ("terraform plan") are run, never conjugated.
  if (!/^[A-Z]/.test(what)) return `Running ${what}${who ? ` for ${who}` : ""}`;
  const [verb = "", ...rest] = what.split(" ");
  const ing = /^[A-Z][a-z]{2,}ing$/.test(verb) ? verb : /^(Plan|Run|Set|Get|Stop|Put)$/.test(verb) ? `${verb}${verb.slice(-1)}ing` : /[^e]e$/.test(verb) ? `${verb.slice(0, -1)}ing` : `${verb}ing`;
  const tail = rest.join(" ");
  if (!who) return `${ing}${tail ? ` ${tail}` : ""}`;
  if (/^the folder\b/.test(tail)) return `${ing} ${who}${tail.slice("the folder".length)}`;
  return `${ing}${tail ? ` ${tail}` : ""} for ${who}`;
}

/** A string without its colour codes. */
export function visible(s: string): string {
  return s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

/** Put a line on the clipboard with the system's own tool. Answers whether one took it. */
export function copyLine(text: string, platform: NodeJS.Platform = process.platform): boolean {
  const tools: [string, string[]][] = platform === "darwin" ? [["pbcopy", []]] : platform === "win32" ? [["clip", []]] : [["wl-copy", []], ["xclip", ["-selection", "clipboard"]], ["xsel", ["--clipboard", "--input"]]];
  for (const [cmd, args] of tools) {
    try {
      const r = spawnSync(cmd, args, { input: text, stdio: ["pipe", "ignore", "ignore"], timeout: 3000 });
      if (r.status === 0) return true;
    } catch {
      // the next tool
    }
  }
  return false;
}

/**
 * The real terminal: keys in raw mode from stdin, screens on stdout. NO_COLOR
 * turns colour off. Every key goes to one queue, so keys typed ahead are
 * kept, and a listener (work in progress) sees them first.
 */
export function realTerm(input: NodeJS.ReadStream, output: NodeJS.WriteStream, env: NodeJS.ProcessEnv): Term {
  emitKeypressEvents(input);
  type K = { str: string | undefined; name: string };
  const queue: K[] = [];
  let waiting: { done: (k: K) => void; fail: (e: Error) => void } | undefined;
  let listener: ((k: string) => void) | undefined;
  let on = false;
  // The input closed (end of input, the terminal gone): every key asked for after it fails with why.
  const ended = (why: string) => () => {
    if (term.closed) return;
    term.closed = why;
    const w = waiting;
    waiting = undefined;
    if (w) w.fail(new Error(why));
  };
  const name = (str: string | undefined, key: { name?: string; ctrl?: boolean } | undefined): string => {
    if (key && key.ctrl && key.name === "c") return "ctrl-c";
    if (key && key.name === "return") return "enter";
    if (key && ["enter", "up", "down", "left", "right", "space", "backspace", "escape", "tab"].includes(key.name ?? "")) return key.name === "escape" ? "esc" : key.name!;
    return str ?? (key && key.name) ?? "";
  };
  const start = () => {
    if (on) return;
    on = true;
    if (input.isTTY) {
      try {
        input.setRawMode(true);
      } catch (e) {
        throw new Error(`This terminal cannot read single keys (${(e as Error).message}). Run behold cold-start --plain instead.`);
      }
    }
    input.on("keypress", (str: string | undefined, key: { name?: string; ctrl?: boolean } | undefined) => {
      const k = { str, name: name(str, key) };
      if (listener) return listener(k.name);
      if (waiting) {
        const w = waiting;
        waiting = undefined;
        w.done(k);
      } else queue.push(k);
    });
    input.on("end", ended("The terminal's input closed."));
    input.on("close", ended("The terminal's input closed."));
    input.on("error", (e: Error) => ended(`The terminal's input failed: ${e.message}.`)());
    input.resume();
  };
  const next = (): Promise<K> => {
    start();
    const k = queue.shift();
    if (k) return Promise.resolve(k);
    if (term.closed) return Promise.reject(new Error(term.closed));
    return new Promise((done, fail) => {
      waiting = { done, fail };
    });
  };
  const term: Term = {
    write: (s) => void output.write(s),
    color: !env.NO_COLOR && !!output.isTTY && env.TERM !== "dumb",
    columns: output.columns || 100,
    get rows() {
      return output.rows || 0;
    },
    live: !!output.isTTY,
    key: async () => (await next()).name,
    line: async (prompt, opts = {}) => {
      let v = opts.initial ?? "";
      output.write(`${prompt}${opts.secret ? "" : v}`);
      for (;;) {
        const k = await next();
        if (k.name === "ctrl-c") {
          output.write("\n");
          throw new Error("stopped");
        }
        if (k.name === "enter") {
          output.write("\n");
          return v;
        }
        // Esc leaves the prompt: the caller reads it as going back.
        if (k.name === "esc") {
          output.write("\n");
          return ESC_LINE;
        }
        if (k.name === "backspace") {
          if (v.length) {
            v = v.slice(0, -1);
            if (!opts.secret) output.write("\b \b");
          }
          continue;
        }
        const ch = k.name === "space" ? " " : k.str;
        if (ch && ch.length === 1 && ch >= " ") {
          v += ch;
          if (!opts.secret) output.write(ch);
        }
      }
    },
    drop: () => {
      queue.length = 0;
    },
    listen: (cb) => {
      start();
      listener = cb;
      return () => {
        if (listener === cb) listener = undefined;
      };
    },
    close: () => {
      try {
        if (on && input.isTTY) input.setRawMode(false);
      } catch {
        // the terminal is gone
      }
      on = false;
      input.pause();
      if (output.isTTY) output.write(`${ESC}?25h`);
    },
  };
  return term;
}

/** A terminal that reads a script of keys and typed lines, and keeps what was written (tests). */
export function scriptedTerm(script: (string | { line: string } | (() => void))[], opts: { columns?: number; rows?: number; color?: boolean; live?: boolean; eof?: string } = {}): Term & { out: string[]; screens(): string[]; left(): number } {
  const queue = [...script];
  const out: string[] = [];
  // A function in the script runs where it stands: the person's apply in another terminal.
  const next = () => {
    while (typeof queue[0] === "function") (queue.shift() as () => void)();
    return queue.shift() as string | { line: string } | undefined;
  };
  return {
    out,
    write: (s) => void out.push(s),
    color: !!opts.color,
    columns: opts.columns ?? 100,
    ...(opts.rows ? { rows: opts.rows } : {}),
    live: !!opts.live,
    key: async () => {
      const k = next();
      if (k === undefined) throw new Error(opts.eof ?? "the script has no more keys");
      if (typeof k !== "string") throw new Error(`a key was asked for; the script has a typed line next: ${k.line}`);
      return k;
    },
    line: async (prompt, o = {}) => {
      out.push(prompt);
      const k = next();
      if (k === undefined) throw new Error("the script has no more lines");
      if (k === "esc") {
        out.push("\n");
        return ESC_LINE;
      }
      if (typeof k === "string") throw new Error(`a typed line was asked for; the script has a key next: ${k}`);
      if (!o.secret) out.push(k.line);
      out.push("\n");
      return k.line;
    },
    screens: () => out.join("").split(/\n(?=Cold Start )/),
    left: () => queue.length,
  };
}
