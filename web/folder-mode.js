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

const API = "/api/";
const NOT_HERE = { error: "not in this view", code: "folder-page", remedy: "`behold serve` answers it." };
const BROWSERS = "Chrome, Edge, Firefox or Safari";

/** The words the page shows, each once. */
export const WORDS = {
  title: "Draw a Terraform or OpenTofu folder",
  lead: "Pick a folder. It is read in this page: nothing is uploaded, stored or written.",
  upload: "Your browser may call the pick an upload. No file leaves this page.",
  open: "Open a folder",
  again: "Pick again",
  following: "Following edits.",
  needsPick: "Pick again to see edits.",
  reopen: (name) => `Open ${name} again`,
  noPicker: `This page needs a browser that can open a folder: ${BROWSERS}.`,
  reading: "reading…",
};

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
export function startFolderMode(win, load = () => import("./folder.js")) {
  const doc = win.document;
  const origin = win.location.origin;
  const flag = win.__BEHOLD_FOLDER__ || {};
  const fetch0 = win.fetch.bind(win);
  const sources = new Set();
  let reader = null;
  let picked = null;
  let wake = null;
  const firstPick = new Promise((ok) => (wake = ok));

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
    if (api.path === "/api/graph") showNotes(body, status);
    return json(body, status);
  };
  win.EventSource = fakeEventSource(win, sources);

  // --- The picker ----------------------------------------------------------
  const style = doc.createElement("style");
  style.textContent = `
    #folder-page { position: fixed; z-index: 1000; bottom: 12px; left: 50%; transform: translateX(-50%); max-width: min(560px, calc(100vw - 32px));
      background: var(--panel, #ebecec); color: var(--fg, #24292f); border: 1px solid var(--line, #dcddde); border-radius: var(--r-shell, 10px);
      padding: 10px 14px; font: var(--t-body, 12.5px)/1.45 var(--font-ui, system-ui, sans-serif); box-shadow: 0 2px 10px rgba(0,0,0,.12); }
    #folder-page.empty { bottom: auto; top: 30vh; padding: 18px 22px; }
    #folder-page h1 { font-size: var(--t-display, 15px); margin: 0 0 6px; }
    #folder-page p { margin: 4px 0; }
    #folder-page .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    #folder-page .pick { cursor: pointer; padding: 4px 10px; border: 0; border-radius: var(--r-ctl, 3px); background: var(--pending, #0969da); color: #fff; font: inherit; }
    #folder-page button.pick { margin-right: 6px; }
    #folder-page button.pick:focus-visible { outline: 2px solid var(--focus, #52709b); }
    #folder-follow { display: block; }
    #folder-page label.pick:focus-within { outline: 2px solid var(--focus, #52709b); }
    #folder-page input[type=file] { position: absolute; width: 1px; height: 1px; opacity: 0; }
    #folder-page .muted, #folder-page footer { color: var(--muted, #696b6c); font-size: var(--t-caption, 11.5px); }
    #folder-page ul { margin: 4px 0; padding-left: 18px; }
    #folder-page .refusal { color: var(--degraded, #b35900); }
    #folder-page footer { margin-top: 6px; }
    html.folder-empty #graph { visibility: hidden; }
    /* Nothing is loading before a folder is picked: the panel's foot says so. */
    html.folder-empty #meta { font-size: 0; }
    html.folder-empty #meta::after { content: "no folder open"; font-size: var(--t-caption, 11.5px); }
  `;
  doc.head.appendChild(style);
  doc.documentElement.classList.add("static", "folder", "folder-empty");

  const box = doc.createElement("section");
  box.id = "folder-page";
  box.className = "empty";
  box.setAttribute("aria-label", "folder");
  const h = doc.createElement("h1");
  h.textContent = WORDS.title;
  const lead = doc.createElement("p");
  lead.id = "folder-lead";
  lead.textContent = WORDS.lead;
  const row = doc.createElement("div");
  row.className = "row";
  const status = doc.createElement("span");
  status.id = "folder-status";
  status.className = "muted";
  const notes = doc.createElement("div");
  notes.id = "folder-note";
  const foot = doc.createElement("footer");
  foot.id = "folder-versions";
  foot.textContent = `read with chant ${flag.chant || "?"} and its terraform lexicon ${flag.terraform || "?"}`;
  box.append(h, lead, row, notes, foot);

  if (!canPickFolder(win)) {
    const no = doc.createElement("p");
    no.id = "folder-no-picker";
    no.className = "refusal";
    no.textContent = WORDS.noPicker;
    row.appendChild(no);
  } else {
    const direct = hasDirectoryPicker(win);
    const label = doc.createElement(direct ? "button" : "label");
    label.className = "pick";
    label.id = "folder-pick";
    const text = doc.createElement("span");
    text.textContent = WORDS.open;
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
    const upload = doc.createElement("span");
    upload.className = "muted";
    upload.id = "folder-upload-note";
    upload.textContent = WORDS.upload;
    const follow = doc.createElement("span");
    follow.id = "folder-follow";
    follow.className = "muted";
    row.append(label, status);
    box.insertBefore(upload, notes);
    box.insertBefore(follow, notes);

    /** The page has the folder's first snapshot: show it, and wake the reads that waited. */
    function drawn(snap) {
      picked = snap;
      text.textContent = WORDS.again;
      box.classList.remove("empty");
      doc.documentElement.classList.remove("folder-empty");
      h.textContent = snap.name;
      lead.hidden = true;
      upload.hidden = true;
      if (reopen) reopen.hidden = true;
      counted(snap);
      if (wake) {
        wake();
        wake = null;
      } else {
        raiseChanged();
      }
      raisePolicyInput();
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
    let reopen = null;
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
            }
            raisePolicyInput();
          } else {
            follow.textContent = `Not following edits: ${e.why}. ${WORDS.again} to redraw.`;
          }
        });
        following = f;
        follow.dataset.mode = f.mode;
        follow.textContent = f.mode === "capped" ? `Not following edits: the folder holds more than ${reader.FOLLOW_MAX} Terraform, plan and policy files. ${WORDS.again} to redraw.` : WORDS.following;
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
    for (const n of f.notDrawn || []) items.push({ text: `${n[0].toUpperCase()}${n.slice(1)}.` });
    if (f.unparsed && f.unparsed.length) items.push({ text: `Did not parse: ${f.unparsed.join(", ")}.` });
    if (f.lint) items.push({ text: `${f.lint[0].toUpperCase()}${f.lint.slice(1)}.` });
    setNotes(items);
  }

  const mount = () => doc.body.appendChild(box);
  if (doc.body) mount();
  else doc.addEventListener("DOMContentLoaded", mount, { once: true });
}

if (typeof window !== "undefined" && window.__BEHOLD_FOLDER__) startFolderMode(window);
