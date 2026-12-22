// behold#1319: folder mode, the hosted page that draws a folder on the
// visitor's own machine. Off unless the page set `window.__BEHOLD_FOLDER__`
// (scripts/folder-page/bundle.ts's folder-flag.js, loaded ahead of the app).
//
// Imported first by app.js, so the wrap below is in place before the page's
// first read, as view-repo.js does for `?repo=`. In folder mode there is no
// server behind /api/:
//
//  - GET /api/project and GET /api/graph are answered in the page, from the
//    picked folder held in memory (folder.js, src/folder-page/main.ts), and
//    the Policy tab's /api/policy/plans and /api/policy/check
//    (src/folder-page/policy.ts, behold#1323).
//  - Every other /api/ path answers 404 `{error: "not in this view"}`, and
//    every method but GET answers 405, without a request.
//  - An EventSource on /api/ opens no connection; a new pick raises `changed`
//    on it, which redraws the graph, and `policy-input`, which lists the
//    saved plans again and rechecks. While the page follows a folder, an edit
//    the reader reads raises both, and a saved plan or policy file saved
//    again raises `policy-input` alone.
//
// The folder is picked with `<input type="file" webkitdirectory>`, or, where
// the browser has `showDirectoryPicker` (Chrome, Edge), with that, read-only
// (behold#1322): the page then follows edits (src/folder-page/folder-source.ts)
// and keeps the directory handle in IndexedDB so the folder can be reopened
// after a reload. Only the files folder.js keeps are read, in the page;
// nothing is sent, and no file text is stored.
//
// Two more ways in, both named in the page's address:
//
//  - `?demo=<name>`: a demo folder the page is served with (the bundle's
//    demos/, scripts/folder-page/demos.ts). Its files are read from the page's
//    own origin into the same snapshot a pick makes. The plain link draws
//    the demo unchecked; `&check=1` writes the demo's own policy check into
//    the address as `?check=`, which the Policy tab runs.
//  - `?ask=<question>`: opens the graph database pane on one question
//    template, on the resource `?node=` names when it takes one.
//
// The graph database pane (web/folder-graph.js, graph-pane.js and LadybugDB's
// WebAssembly build) is loaded the first time it is opened, not before.
import { CHECK_PARAM, writeCheckQuery } from "./policy-address.js";

const API = "/api/";
const NOT_HERE = { error: "not in this view", code: "folder-page", remedy: "`behold serve` answers it." };
const BROWSERS = "Chrome, Edge, Firefox or Safari";

/** The words the page shows, each once. */
export const WORDS = {
  name: "behold",
  tagline: "Your infrastructure code as a graph, read from the files.",
  purpose: "See what a change touches and what a policy check denies, before apply.",
  docs: "Docs",
  source: "Source",
  notes: "Notes",
  title: "Draw a folder from your machine",
  // A page built from a chant that reads no other folder in a browser.
  titleTerraform: "Draw a Terraform or OpenTofu folder",
  lead: "This page draws the infrastructure code in a folder, in your browser. Nothing is installed, and no file leaves your machine.",
  serve: "Live state, drift, applies and MCP tools come with behold serve, on your machine:",
  command: "npx @intentius/behold serve .",
  upload: "Your browser may call the pick an upload. No file leaves this page.",
  open: "Open a folder",
  again: "Pick again",
  following: "Following edits.",
  needsPick: "Pick again to see edits.",
  reopen: (name) => `Open ${name} again`,
  noPicker: `This page needs a browser that can open a folder: ${BROWSERS}.`,
  reading: "reading…",
  ask: "Ask the graph",
  demos: "Or draw an example:",
  fixed: "See it repaired",
  broken: "See it with the faults",
  noDemo: (name) => `There is no demo named “${name}” here.`,
};

/** The product's docs and repository (docs/astro.config.mjs, package.json). */
export const LINKS = { docs: "https://intentius.io/behold/using/folder-page/", source: "https://github.com/INTENTIUS/behold" };

/** The address's demo, its question, and the query with the demo's own check written in: the Policy tab runs what `?check=` names. */
export function demoAddress(search, demos) {
  const q = new URLSearchParams(search || "");
  const name = q.get("demo");
  const id = (q.get("ask") || "").trim();
  const ask = id ? { id, node: q.get("node") || "" } : null;
  if (name === null) return { name: null, demo: null, ask, search: search || "" };
  const demo = (demos || []).find((d) => d.name === name) || null;
  // `check=1` asks for the demo's own check; a check named by its paths is the person's. With neither, the demo
  // is drawn unchecked: the plain link shows the estate, and the Policy tab offers its plan and policy.
  const asked = q.getAll(CHECK_PARAM);
  if (asked.some((c) => c !== "1")) return { name, demo, ask, search: search || "" };
  // A question in the address is asked of the checked demo: the questions about findings exist only once a check ran.
  const own = (asked.includes("1") || ask) && demo && demo.check ? [demo.check] : [];
  return { name, demo, ask, search: writeCheckQuery(search, own) };
}

/** The address of a demo's repaired twin, or of the one with the faults, and the link's words. A check or a question in the address goes with it. */
export function twinLink(demo, demos, search, ask = null) {
  const to = demo && (demos || []).find((d) => d.name === (demo.fixed || demo.broken));
  if (!to) return null;
  const q = new URLSearchParams({ demo: to.name });
  if (new URLSearchParams(search || "").has(CHECK_PARAM)) q.set(CHECK_PARAM, "1");
  if (ask) {
    q.set("ask", ask.id);
    if (ask.node) q.set("node", ask.node);
  }
  return { href: `./?${q}`, words: demo.fixed ? WORDS.fixed : WORDS.broken };
}

/** Read a demo's files from beside the page: its index, then each file, a few at a time. A file listed by name only is not asked for. */
export async function readDemo(name, get) {
  const at = `./demos/${encodeURIComponent(name)}/`;
  const ok = async (url) => {
    const r = await get(url);
    if (!r.ok) throw new Error(`the demo could not be read: ${url} answered ${r.status}`);
    return r;
  };
  const index = await (await ok(`${at}index.json`)).json();
  const files = index.files.map((f) => ({ path: f.path, nameOnly: !!f.nameOnly }));
  const queue = files.filter((f) => !f.nameOnly);
  const next = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) f.text = await (await ok(at + f.path.split("/").map(encodeURIComponent).join("/"))).text();
  };
  await Promise.all(Array.from({ length: 8 }, next));
  return { folder: index.folder, files };
}

/** Whether this browser's file input can pick a folder. */
export function canPickFolder(win) {
  const I = win && win.HTMLInputElement;
  return hasDirectoryPicker(win) || (!!I && "webkitdirectory" in I.prototype);
}

/** Whether this browser can hand the page a directory it can follow (Chrome, Edge). */
export function hasDirectoryPicker(win) {
  return !!win && typeof win.showDirectoryPicker === "function";
}

/** A JSON answer, as the server would give it. */
function json(body, status) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** The /api/ path of a same-origin request, or null. */
export function apiPath(input, origin) {
  let u;
  try {
    u = new URL(typeof input === "string" ? input : input && input.url ? input.url : String(input), origin);
  } catch {
    return null;
  }
  if (u.origin !== origin || !u.pathname.startsWith(API)) return null;
  return { path: u.pathname, search: u.search };
}

/** A stand-in EventSource: no connection, and `changed` when the folder is picked again. */
export function fakeEventSource(win, sources) {
  const T = win.EventTarget;
  return class FolderEvents extends T {
    constructor(url) {
      super();
      this.url = String(url);
      this.readyState = 1;
      this.withCredentials = false;
      this.onmessage = null;
      this.onerror = null;
      this.onopen = null;
      sources.add(this);
    }
    close() {
      this.readyState = 2;
      sources.delete(this);
    }
  };
}

/**
 * Install folder mode on `win`: the fetch and EventSource wrap, and the
 * picker. `load` imports folder.js (a test hands its own).
 */
export function startFolderMode(win, load = () => import("./folder.js"), loadGraph = () => Promise.all([import("./folder-graph.js"), import("./graph-pane.js")])) {
  const doc = win.document;
  const origin = win.location.origin;
  const flag = win.__BEHOLD_FOLDER__ || {};
  const fetch0 = win.fetch.bind(win);
  const sources = new Set();
  let reader = null;
  let picked = null;
  let wake = null;
  const firstPick = new Promise((ok) => (wake = ok));
  const demos = Array.isArray(flag.demos) ? flag.demos : [];
  const asked = demoAddress(win.location.search, demos);
  const askedFirst = asked.ask;
  // Before the app reads its address: this module runs first (web/app.js).
  if (asked.search !== win.location.search) setAddress(asked.search);

  /** Put `search` in the address without a load. */
  function setAddress(search) {
    try {
      win.history.replaceState(win.history.state, "", win.location.pathname + search + win.location.hash);
    } catch {
      /* the page still draws; only its address is behind */
    }
  }

  // --- The graph database pane, loaded when first opened --------------------
  let graph = null; // the pane once it is mounted, as a promise
  const openGraph = async (ask) => {
    if (!picked) return;
    const first = !graph;
    graph =
      graph ||
      loadGraph().then(([ui, db]) => {
        let shown = null;
        const pane = db.createGraphPane({ version: () => reader.graphVersion(), source: () => reader.graphSource() }, (bytes) => shown && shown.loading(bytes));
        shown = ui.mountFolderGraph(doc, pane, { selected: () => (doc.getElementById("inspect-body") || { dataset: {} }).dataset.node || null, drawn: () => flag.drawn || null });
        return shown;
      });
    try {
      await (await graph).open(ask);
    } catch (e) {
      if (first) graph = null;
      setNotes([{ text: `The graph database did not load: ${String((e && e.message) || e)}`, refusal: true }]);
    }
  };
  /** The folder or a check changed: a pane that has been opened reads it again. */
  const refreshGraph = () => {
    if (graph) graph.then((g) => g.refresh()).catch(() => {});
  };

  win.fetch = async (input, init) => {
    const api = apiPath(input, origin);
    if (!api) return fetch0(input, init);
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") return json({ error: "this page is read-only", code: "folder-page", remedy: "" }, 405);
    // The page's first reads wait for the first pick: what the folder is decides the zoom and the panels.
    if ((api.path === "/api/project" || api.path === "/api/graph" || api.path === "/api/policy/check") && !picked) await firstPick;
    const a = reader && reader.answer(api.path, api.search);
    if (!a) return json(NOT_HERE, 404);
    const { status, body } = await a;
    if (api.path === "/api/graph") {
      showNotes(body, status);
      if (status === 200 && asked.ask) {
        const ask = asked.ask;
        asked.ask = null;
        setTimeout(() => void openGraph({ ...ask, link: { demo: asked.demo ? asked.demo.title : "", check: (asked.demo && asked.demo.check) || null } }), 0);
      }
    }
    if (api.path === "/api/policy/check") refreshGraph();
    return json(body, status);
  };
  win.EventSource = fakeEventSource(win, sources);

  // --- The picker ----------------------------------------------------------
  const style = doc.createElement("style");
  style.textContent = `
    #folder-page { background: var(--panel, #ebecec); color: var(--fg, #24292f); font: var(--t-body, 12.5px)/1.45 var(--font-ui, system-ui, sans-serif); }
    #folder-page h1 { font-size: var(--t-display, 15px); margin: 0; }
    #folder-page p { margin: 4px 0; }
    #folder-page .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    #folder-page .pick { cursor: pointer; padding: 4px 10px; border-radius: var(--r-ctl, 3px); background: var(--pending, #0969da); color: #fff; white-space: nowrap; }
    #folder-page button.pick { border: 0; font: inherit; }
    #folder-page button.pick:focus-visible { outline: 2px solid var(--focus, #52709b); }
    #folder-page label.pick:focus-within { outline: 2px solid var(--focus, #52709b); }
    #folder-page input[type=file] { position: absolute; width: 1px; height: 1px; opacity: 0; }
    #folder-page .muted, #folder-page footer { color: var(--muted, #696b6c); font-size: var(--t-caption, 11.5px); }
    #folder-serve code { white-space: nowrap; }
    #folder-page ul { margin: 4px 0; padding-left: 18px; }
    #folder-page .refusal { color: var(--degraded, #b35900); }
    #folder-ask { border: 1px solid var(--line, #dcddde); background: none; color: inherit; border-radius: var(--r-ctl, 3px); padding: 3px 9px; font: inherit; cursor: pointer; white-space: nowrap; }
    #folder-ask[hidden] { display: none; }
    #folder-page a { color: var(--pending, #0969da); }
    #folder-brand { display: flex; gap: 8px; align-items: baseline; }
    #folder-brand b { font: 700 var(--t-display, 15px)/1.2 var(--font-mono, monospace); }
    #folder-links { display: flex; gap: 10px; }
    /* The first screen. */
    #folder-page.empty { position: fixed; z-index: 1000; top: 14vh; left: 50%; transform: translateX(-50%); width: min(620px, calc(100vw - 32px)); max-height: 82vh; overflow: auto;
      border: 1px solid var(--line, #dcddde); border-radius: var(--r-shell, 10px); padding: 24px 28px; box-shadow: 0 2px 10px rgba(0,0,0,.12); }
    #folder-page.empty #folder-brand b { font-size: 26px; }
    #folder-page.empty #folder-links { margin-left: auto; }
    #folder-page.empty #folder-tagline { font-size: 15px; margin: 2px 0 0; }
    #folder-page.empty #folder-purpose { font-size: 15px; font-weight: 600; margin: 2px 0 16px; }
    #folder-page.empty h1 { margin: 0 0 4px; }
    #folder-page.empty .row { margin: 10px 0 4px; }
    #folder-page.empty #folder-demos { margin-top: 14px; }
    #folder-page.empty #folder-demos li { margin: 6px 0; }
    #folder-page.empty #folder-demos a { font-weight: 600; }
    #folder-page.empty #folder-notes > summary { display: none; }
    #folder-page.empty footer { margin-top: 10px; }
    /* A folder is drawn: a bar along the top, and the app under it. */
    html.folder { --top-bar: 0px; }
    html.folder:not(.folder-empty) { --top-bar: 42px; }
    html.folder:not(.folder-empty) body { padding-top: var(--top-bar); }
    html.folder:not(.folder-empty) #q-line { top: calc(var(--top-bar) + 12px); }
    #folder-page:not(.empty) { position: fixed; z-index: 1002; top: 0; left: 0; right: 0; height: var(--top-bar); display: flex; gap: 12px; align-items: center; padding: 0 14px; border-bottom: 1px solid var(--line, #dcddde); }
    #folder-page:not(.empty) h1 { font-size: 13px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #folder-page:not(.empty) #folder-brand { flex: none; padding-right: 12px; border-right: 1px solid var(--line, #dcddde); }
    #folder-twin { flex: none; white-space: nowrap; font-weight: 600; }
    #folder-twin[hidden] { display: none; }
    #folder-page:not(.empty) .row { flex: none; flex-wrap: nowrap; white-space: nowrap; }
    #folder-page:not(.empty) :is(#folder-tagline, #folder-purpose, #folder-lead, #folder-serve, #folder-demos, #folder-upload-note) { display: none; }
    #folder-page:not(.empty) #folder-follow { flex: none; }
    #folder-page:not(.empty) #folder-end { margin-left: auto; flex: none; display: flex; gap: 14px; align-items: center; }
    #folder-page:not(.empty) #folder-notes { position: relative; }
    #folder-page:not(.empty) #folder-notes > summary { cursor: pointer; white-space: nowrap; }
    #folder-page:not(.empty) #folder-notes-body { position: absolute; right: 0; top: calc(100% + 8px); width: min(440px, calc(100vw - 32px)); max-height: 60vh; overflow: auto; padding: 10px 14px; background: var(--panel, #ebecec);
      border: 1px solid var(--line, #dcddde); border-radius: var(--r-shell, 10px); box-shadow: 0 4px 16px rgba(0,0,0,.18); overflow-wrap: anywhere; }
    @media (max-width: 800px) { #folder-page:not(.empty) :is(h1, #folder-links, #folder-status, #folder-follow) { display: none; } #folder-page:not(.empty) #folder-brand { border: 0; } }
    html.folder-empty #app, html.folder-empty #panel { visibility: hidden; }
  `;
  doc.head.appendChild(style);
  doc.documentElement.classList.add("static", "folder", "folder-empty");

  const box = doc.createElement("section");
  box.id = "folder-page";
  box.className = "empty";
  box.setAttribute("aria-label", "folder");
  const link = (words, href) => {
    const a = doc.createElement("a");
    a.textContent = words;
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  };
  const line = (id, words) => {
    const p = doc.createElement("p");
    p.id = id;
    p.textContent = words;
    return p;
  };
  const brand = doc.createElement("div");
  brand.id = "folder-brand";
  brand.title = `${WORDS.tagline} ${WORDS.purpose}`;
  const mark = doc.createElement("b");
  mark.textContent = WORDS.name;
  brand.append(mark);
  const links = doc.createElement("span");
  links.id = "folder-links";
  links.className = "muted";
  links.append(link(WORDS.docs, LINKS.docs), link(WORDS.source, LINKS.source));
  const h = doc.createElement("h1");
  h.textContent = flag.every ? WORDS.title : WORDS.titleTerraform;
  const lead = doc.createElement("p");
  lead.id = "folder-lead";
  lead.textContent = WORDS.lead;
  const serve = doc.createElement("p");
  serve.id = "folder-serve";
  serve.className = "muted";
  const command = doc.createElement("code");
  command.textContent = WORDS.command;
  serve.append(`${WORDS.serve} `, command);
  const row = doc.createElement("div");
  row.className = "row";
  const status = doc.createElement("span");
  status.id = "folder-status";
  status.className = "muted";
  const notes = doc.createElement("div");
  notes.id = "folder-note";
  const foot = doc.createElement("footer");
  foot.id = "folder-versions";
  foot.textContent = flag.local ? `read with a local build of chant (${flag.local})` : flag.every ? `read with chant ${flag.chant || "?"}` : `read with chant ${flag.chant || "?"} and its terraform lexicon ${flag.terraform || "?"}`;
  const askButton = doc.createElement("button");
  askButton.type = "button";
  askButton.id = "folder-ask";
  askButton.hidden = true;
  askButton.textContent = WORDS.ask;
  askButton.addEventListener("click", () => void openGraph());
  // The View tab's link to the graph pane's own page (web/app.js), which only a server has.
  doc.addEventListener(
    "click",
    (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href="/graph"]') : null;
      if (!a) return;
      e.preventDefault();
      void openGraph();
    },
    true,
  );
  const demoList = doc.createElement("div");
  demoList.id = "folder-demos";
  if (demos.length) {
    const words = doc.createElement("p");
    words.textContent = WORDS.demos;
    const ul = doc.createElement("ul");
    for (const d of demos.filter((x) => !x.broken)) {
      const li = doc.createElement("li");
      const a = doc.createElement("a");
      a.href = `./?${new URLSearchParams({ demo: d.name })}`;
      a.textContent = d.title;
      li.append(a);
      if (d.description) li.append(` ${d.description}`);
      ul.appendChild(li);
    }
    demoList.append(words, ul);
  }
  // The notes and the versions: open on the first screen, behind one word once a folder is drawn.
  const noted = doc.createElement("details");
  noted.id = "folder-notes";
  noted.open = true;
  const notedWord = doc.createElement("summary");
  const notedBody = doc.createElement("div");
  notedBody.id = "folder-notes-body";
  notedBody.append(notes, foot);
  noted.append(notedWord, notedBody);
  // A demo's twin: the same shop repaired, or with its faults. Its address is written when it is used, so a check run since the load goes with it.
  const twin = doc.createElement("a");
  twin.id = "folder-twin";
  twin.hidden = true;
  const aimTwin = () => {
    const to = twinLink(asked.demo, demos, win.location.search, askedFirst);
    if (!to) return;
    twin.href = to.href;
    twin.textContent = to.words;
  };
  for (const on of ["pointerdown", "focus", "click"]) twin.addEventListener(on, aimTwin);
  const end = doc.createElement("div");
  end.id = "folder-end";
  brand.append(links);
  end.append(noted);
  box.append(brand, line("folder-tagline", WORDS.tagline), line("folder-purpose", WORDS.purpose), h, twin, lead, row, demoList, serve, end);
  if (asked.name !== null && !asked.demo) setNotes([{ text: WORDS.noDemo(asked.name), refusal: true }]);

  // What a drawn folder changes on the box; the picker below fills in its own parts.
  let pickText = null;
  let upload = null;
  let reopen = null;
  let follow = null;
  /** The page has the folder's first snapshot: show it, and wake the reads that waited. */
  function drawn(snap, demo = null) {
    // A folder in place of a demo: the address no longer names the demo, so a reload does not bring it back.
    if (!demo && asked.demo) {
      const q = new URLSearchParams(win.location.search);
      if (q.has("demo")) {
        q.delete("demo");
        q.delete("ask");
        setAddress(q.size ? `?${q}` : "");
      }
    }
    picked = snap;
    if (pickText) pickText.textContent = demo ? WORDS.open : WORDS.again;
    if (box.classList.contains("empty")) {
      box.classList.remove("empty");
      noted.open = false;
      end.prepend(links);
    }
    // The Policy tab fills its fields with the demo's own check.
    flag.check = (demo && demo.check) || null;
    doc.documentElement.classList.remove("folder-empty");
    win.dispatchEvent(new win.Event("resize")); // the panel moves under the bar
    h.textContent = demo ? demo.title : snap.name;
    h.title = demo ? `${demo.title} ${demo.description || ""}`.trim() : snap.name;
    askButton.hidden = false;
    aimTwin();
    twin.hidden = !demo || !twin.textContent;
    if (reopen) reopen.hidden = true;
    counted(snap);
    if (wake) {
      wake();
      wake = null;
    } else {
      raiseChanged();
    }
    raisePolicyInput();
    refreshGraph();
  }
  const counted = (snap) => {
    status.textContent = `${snap.read} file${snap.read === 1 ? "" : "s"} read`;
  };
  const raiseChanged = () => {
    for (const s of [...sources]) s.dispatchEvent(new win.MessageEvent("changed", { data: "" }));
  };
  // behold#1323: the Policy tab lists the folder's plans again, and checks again what it checked.
  const raisePolicyInput = () => {
    const paths = reader && reader.policyInputs ? reader.policyInputs() : [];
    for (const s of [...sources]) s.dispatchEvent(new win.MessageEvent("policy-input", { data: JSON.stringify({ paths }) }));
  };

  if (asked.demo) {
    void (async () => {
      status.textContent = WORDS.reading;
      try {
        const [r, d] = await Promise.all([reader || load(), readDemo(asked.demo.name, fetch0)]);
        reader = reader || r;
        if (picked) return; // a folder was picked meanwhile
        drawn(await reader.takeTexts(d.folder, d.files), asked.demo);
      } catch (e) {
        status.textContent = "";
        setNotes([{ text: String((e && e.message) || e), refusal: true }]);
      }
    })();
  }

  if (!canPickFolder(win)) {
    const no = doc.createElement("p");
    no.id = "folder-no-picker";
    no.className = "refusal";
    no.textContent = WORDS.noPicker;
    row.append(no, askButton, status);
  } else {
    const direct = hasDirectoryPicker(win);
    const label = doc.createElement(direct ? "button" : "label");
    label.className = "pick";
    label.id = "folder-pick";
    const text = doc.createElement("span");
    text.textContent = WORDS.open;
    pickText = text;
    let input = null;
    if (direct) {
      label.type = "button";
    } else {
      input = doc.createElement("input");
      input.type = "file";
      input.id = "folder-input";
      input.webkitdirectory = true;
      input.multiple = true;
    }
    label.append(text);
    if (input) label.append(input);
    upload = doc.createElement("span");
    upload.className = "muted";
    upload.id = "folder-upload-note";
    upload.textContent = WORDS.upload;
    follow = doc.createElement("span");
    follow.id = "folder-follow";
    follow.className = "muted";
    row.append(label, askButton, status);
    box.insertBefore(upload, demoList);
    box.insertBefore(follow, demoList);

    if (input) {
      input.addEventListener("click", () => {
        input.value = ""; // the same folder picked again is a change
      });
      input.addEventListener("change", async () => {
        const files = input.files;
        if (!files || !files.length) return;
        status.textContent = WORDS.reading;
        try {
          reader = reader || (await load());
          drawn(await reader.takeSnapshot(files));
          follow.textContent = WORDS.needsPick;
        } catch (e) {
          status.textContent = "";
          setNotes([{ text: String((e && e.message) || e), refusal: true }]);
        }
      });
    }

    // --- A directory handle: follow it, and keep it for the next visit ------
    let following = null;
    async function openHandle(handle) {
      status.textContent = WORDS.reading;
      try {
        reader = reader || (await load());
        if (following) following.stop();
        following = null;
        const opened = await reader.openHandle(handle);
        drawn(opened);
        follow.textContent = "";
        reader.rememberHandle(handle).catch(() => {});
        const f = await reader.follow(handle, opened, (e) => {
          if (e.kind === "changed") {
            // A saved plan or a policy file changed alone: the graph stays, the Policy tab rechecks.
            if (e.graph !== false) {
              picked = e.snapshot;
              counted(e.snapshot);
              raiseChanged();
              refreshGraph();
            }
            raisePolicyInput();
          } else {
            follow.textContent = `Not following edits: ${e.why}. ${WORDS.again} to redraw.`;
          }
        });
        following = f;
        follow.dataset.mode = f.mode;
        follow.textContent = f.mode === "capped" ? `Not following edits: the folder holds more than ${reader.FOLLOW_MAX} files this page reads. ${WORDS.again} to redraw.` : WORDS.following;
      } catch (e) {
        status.textContent = "";
        setNotes([{ text: String((e && e.message) || e), refusal: true }]);
      }
    }
    if (direct) {
      label.addEventListener("click", async () => {
        let handle;
        try {
          handle = await win.showDirectoryPicker({ mode: "read" });
        } catch {
          return; // the person closed the picker
        }
        await openHandle(handle);
      });
      // After a reload: offer the last folder. One click, with the browser's own permission prompt.
      (async () => {
        try {
          reader = reader || (await load());
          const last = await reader.lastHandle();
          if (!last || picked) return;
          reopen = doc.createElement("button");
          reopen.type = "button";
          reopen.className = "pick";
          reopen.id = "folder-reopen";
          reopen.textContent = WORDS.reopen(last.name);
          reopen.addEventListener("click", async () => {
            let ok = false;
            try {
              ok = (await last.handle.requestPermission({ mode: "read" })) === "granted";
            } catch {
              ok = false;
            }
            if (!ok) {
              setNotes([{ text: `${last.name} could not be opened again. ${WORDS.open} to choose it.`, refusal: true }]);
              return;
            }
            await openHandle(last.handle);
          });
          row.insertBefore(reopen, status);
        } catch {
          // no stored folder to offer
        }
      })();
    }
  }

  function setNotes(items) {
    notes.textContent = "";
    notedWord.textContent = items.length ? `${WORDS.notes} (${items.length})` : WORDS.notes;
    // What could not be read is not left behind a word.
    if (items.some((it) => it.refusal)) noted.open = true;
    if (!items.length) return;
    const ul = doc.createElement("ul");
    for (const it of items) {
      const li = doc.createElement("li");
      li.textContent = it.text;
      if (it.refusal) li.className = "refusal";
      ul.appendChild(li);
    }
    notes.appendChild(ul);
  }

  /** What the graph answer says about the folder, beside the picker. */
  function showNotes(body, code) {
    if (code !== 200) {
      setNotes([{ text: (body && body.error) || "the folder was not read", refusal: true }]);
      return;
    }
    const f = (body && body.folder) || {};
    const items = [];
    if (f.unread && f.unread.length) items.push({ text: `Not read: ${f.unread.join(", ")}.` });
    // A limit of this view, and what a reader said, in its own words; a member's name keeps its case.
    for (const n of f.notDrawn || []) items.push({ text: `${n[0].toUpperCase()}${n.slice(1)}.` });
    for (const n of [...(f.limits || []), ...(f.said || [])]) items.push({ text: /[.!?]$/.test(n) ? n : `${n}.` });
    if (f.unparsed && f.unparsed.length) items.push({ text: `Did not parse: ${f.unparsed.join(", ")}.` });
    if (f.lint) items.push({ text: `${f.lint[0].toUpperCase()}${f.lint.slice(1)}.` });
    setNotes(items);
  }

  const mount = () => doc.body.appendChild(box);
  if (doc.body) mount();
  else doc.addEventListener("DOMContentLoaded", mount, { once: true });
}

if (typeof window !== "undefined" && window.__BEHOLD_FOLDER__) startFolderMode(window);
