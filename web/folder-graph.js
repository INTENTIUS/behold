// The folder page's graph database pane: the graph pane's Cypher box, resource
// box and answers (web/graph-query.js, as web/graph.html has them on `behold
// serve`) laid over the drawn folder, with the question templates as buttons.
//
// web/folder-mode.js loads this file and the database behind it (graph-pane.js,
// src/folder-page/graph.ts) the first time the pane is opened. The pane stays
// in the page: `refresh()` reads the folder again after a new pick, a followed
// edit or a policy check, and asks the last question again.
import { initGraphPane, templateControl } from "./graph-query.js";
import { undrawnLine } from "./folder-words.js";
import { NO_FINDINGS, asksFindings, findingsName } from "./graph-words.js";

export const GRAPH_WORDS = {
  title: "Ask the graph",
  loading: "Loading the graph database into this page. It is a 24 MB file, fetched once; your folder stays here.",
  building: "Building the database from this folder…",
  about: "Ask about",
  pick: "pick a resource",
  pickFirst: "Pick a resource above first.",
  none: (id) => `There is no question ${id} here.`,
  reload: "Reload the page and open the folder again.",
  /** Shown over the answer to a question the address named. */
  fromLink: (demo, check) => `The link you followed asked this question${demo ? ` of the demo “${demo}”` : ""}${check ? `, after checking ${check.plan} against ${check.policy}` : ""}. Close this to see the graph.`,
  serve: (title) => `“${title}” runs on \`behold serve\`.`,
};

/** The query the box starts with: every reference in the folder. */
export const FIRST_CYPHER = "MATCH (a:Resource)-[e:REF]->(b:Resource) RETURN a.key, e.viaAttr, b.key LIMIT 50";

/** Whether this page can run a question for `node` (`{ kind, source }`): a Cypher one, which names no other source or kind. Search questions run chant, so `behold serve` answers them. */
export function runsHere(t, node) {
  if (t.language !== "cypher") return false;
  if (t.start === "findings") return true;
  return !!node && (!t.sources || t.sources.includes(node.source)) && (!t.kinds || t.kinds.includes(node.kind));
}

/* c8 ignore start: the DOM half, driven by the page */
const MARKUP = `
  <header>
    <h1></h1>
    <span id="g-counts" class="g-muted"></span>
    <button id="folder-graph-close" type="button">Close</button>
    <p id="g-intro" class="g-caption"></p>
  </header>
  <div class="cols">
    <section>
      <p id="folder-graph-loading" class="g-muted" role="status"></p>
      <div id="folder-questions" hidden>
        <label for="folder-graph-node">${GRAPH_WORDS.about}</label>
        <p class="g-caption" data-caption="about"></p>
        <select id="folder-graph-node"></select>
        <p class="g-caption" data-caption="questions"></p>
        <div id="folder-node-questions"></div>
        <h2 id="g-findings-title"></h2>
        <p id="g-findings-note" class="g-caption"></p>
        <div id="folder-finding-questions"></div>
      </div>
      <h2>Cypher <a id="g-engine-badge" class="engine-badge" href="https://ladybugdb.com/" target="_blank" rel="noopener noreferrer" title="LadybugDB answers these queries (opens in a new tab)"><img src="./vendors/ladybugdb.png" width="22" height="22" alt="LadybugDB" /></a></h2>
      <p class="g-caption"><span data-caption="cypher"></span> <button id="g-example" class="g-link" type="button"></button></p>
      <form id="g-cypher-form">
        <textarea id="g-cypher" spellcheck="false" aria-label="Cypher query"></textarea>
        <input id="g-params" placeholder='Values for the query&#39;s $names, as JSON' aria-label="Parameters" />
        <button type="submit">Ask</button>
      </form>
      <h2>Start from a resource</h2>
      <p class="g-caption" data-caption="resolve"></p>
      <form id="g-resolve-form">
        <input id="g-ref" placeholder="A name, an id or a block address" aria-label="Resource" />
        <button type="submit">Resolve</button>
      </form>
      <ul id="g-candidates"></ul>
      <div id="g-templates"></div>
      <h2>Sources</h2>
      <p class="g-caption" data-caption="sources"></p>
      <pre id="g-sources"></pre>
      <pre id="g-notes"></pre>
      <details class="g-schema"><summary>What is in here</summary><div id="g-schema"></div><p class="g-caption">Engine: <span id="g-peer"></span></p></details>
    </section>
    <section>
      <p id="folder-graph-from" role="status" hidden></p>
      <h2 id="g-asked">Answer</h2>
      <div id="g-about"></div>
      <a id="g-link" hidden></a>
      <pre id="g-error"></pre>
      <div id="g-rows"></div>
      <div id="g-draw"></div>
    </section>
  </div>`;

const STYLE = `
  #folder-graph { position: fixed; z-index: 1001; inset: 40vh 12px 12px; display: flex; flex-direction: column; background: var(--bg, #f6f7f4); color: var(--fg, #24292f);
    border: 1px solid var(--line, #dcddde); border-radius: var(--r-shell, 10px); box-shadow: 0 4px 24px rgba(0,0,0,.25); font: 14px/1.45 var(--font-ui, system-ui, sans-serif); }
  #folder-graph[hidden] { display: none; }
  @media (max-height: 700px), (max-width: 800px) { #folder-graph { inset: calc(var(--top-bar, 0px) + 12px) 12px 12px; } }
  /* While the pane is open the graph has the part of the window above it, and opens its view there. */
  @media (min-height: 701px) and (min-width: 801px) { html.folder-asking #app { height: calc(40vh - var(--top-bar, 0px)); } html.folder-asking #graph-legend { display: none; } }
  #folder-graph-from { margin: 10px 0 0; padding: 6px 10px; border-left: 3px solid var(--pending, #0969da); background: var(--panel, #ebecec); }
  #folder-graph header { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: baseline; padding: 12px 16px; border-bottom: 1px solid var(--line, #dcddde); }
  #folder-graph header button { margin: 0 0 0 auto; }
  #folder-graph h1 { font-size: 17px; margin: 0; }
  #folder-graph h2 { font-size: 14px; margin: 14px 0 6px; }
  #folder-graph .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  #folder-graph .cols > section { overflow: auto; padding: 4px 16px 16px; min-width: 0; }
  #folder-graph .cols > section + section { border-left: 1px solid var(--line, #dcddde); }
  @media (max-width: 800px) { #folder-graph .cols { display: block; overflow: auto; } #folder-graph .cols > section + section { border-left: 0; } }
  #folder-graph textarea, #folder-graph input, #folder-graph select { box-sizing: border-box; width: 100%; background: var(--panel, #fff); color: inherit; border: 1px solid var(--line, #dcddde); border-radius: 6px; padding: 6px 8px; font: 13px/1.4 var(--font-mono, monospace); }
  #folder-graph textarea { min-height: 6em; resize: vertical; }
  #folder-graph button { background: var(--panel, #fff); color: inherit; border: 1px solid var(--line, #dcddde); border-radius: 6px; padding: 5px 10px; margin: 6px 6px 0 0; font: inherit; cursor: pointer; }
  #folder-graph button:disabled { opacity: .5; cursor: default; }
  #folder-graph pre { white-space: pre-wrap; font: 12px/1.4 var(--font-mono, monospace); margin: 6px 0 0; color: var(--muted, #696b6c); }
  #folder-graph #g-error { color: var(--degraded, #b35900); }
  #folder-graph .g-muted { color: var(--muted, #696b6c); }
  #folder-graph .g-caption { margin: 0 0 6px; color: var(--muted); font-size: 12px; line-height: 1.4; }
  #folder-graph .g-caption .g-link { background: none; border: 0; padding: 0; margin: 0; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
  #folder-graph #g-about p { margin: 0 0 6px; color: var(--muted); font-size: 12px; line-height: 1.45; }
  #folder-graph #g-intro code, #folder-graph #g-rows p code, #folder-graph #g-findings-note code, #folder-graph #g-about code, #folder-graph .g-table code { font: 0.95em var(--font-mono, monospace); padding: 0 3px; border-radius: 3px; background: color-mix(in srgb, currentColor 9%, transparent); }
  #folder-graph .g-schema summary { cursor: pointer; font-weight: 600; margin-top: 12px; }
  #folder-graph .g-table { margin: 6px 0; font-size: 12px; line-height: 1.6; color: var(--muted); }
  #folder-graph .g-table b { font-family: var(--font-mono, monospace); color: var(--fg); }
  #folder-graph th[title] { text-decoration: underline dotted; cursor: help; }
  #folder-graph header #g-intro { flex-basis: 100%; margin: 0; }
  #folder-graph label { font-weight: 600; }
  #folder-graph select + .g-caption { margin-top: 8px; }
  #folder-graph table { border-collapse: collapse; width: 100%; font: 12px/1.35 var(--font-mono, monospace); display: block; overflow-x: auto; margin-top: 10px; }
  #folder-graph th, #folder-graph td { border-bottom: 1px solid var(--line, #dcddde); padding: 4px 6px; text-align: left; vertical-align: top; }
  #folder-graph td.g-message { min-width: 32ch; font-family: var(--font-ui, system-ui, sans-serif); line-height: 1.45; overflow-wrap: break-word; }
  #folder-graph td.g-message code { font: 0.95em var(--font-mono, monospace); padding: 0 3px; border-radius: 3px; background: color-mix(in srgb, currentColor 9%, transparent); }
  #folder-graph td:has(wbr) { min-width: 17ch; }
  #folder-graph td.g-id span { display: block; max-width: 12ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #folder-graph ul { margin: 6px 0 0; padding-left: 18px; font: 12px/1.4 var(--font-mono, monospace); }
  #folder-graph #g-draw svg { max-width: 100%; height: auto; display: block; }
  #folder-graph #g-draw { margin-top: 12px; }
  #folder-graph .g-edge { stroke: var(--edge, #87898d); stroke-width: 1.4; }
  #folder-graph .g-edge.derived { stroke-dasharray: 5 4; stroke: var(--foreign, #4d2d00); }
  #folder-graph .g-edge.row { stroke: var(--fg, #24292f); stroke-opacity: .7; }
  #folder-graph .g-edge-label { fill: var(--muted, #696b6c); font: italic 12px var(--font-mono, monospace); paint-order: stroke; stroke: var(--bg, #f6f7f4); stroke-width: 4px; stroke-linejoin: round; }
  #folder-graph .g-legend line { stroke: var(--foreign, #4d2d00); stroke-width: 1.4; stroke-dasharray: 5 4; }
  #folder-graph .g-arrowhead { fill: var(--edge, #87898d); }
  #folder-graph .g-node circle { fill: var(--managed, #0550ae); }
  #folder-graph .g-node text { fill: var(--fg, #24292f); font: 13px var(--font-mono, monospace); }
  #folder-graph .engine-badge { display: inline-flex; width: 22px; height: 22px; margin-left: 6px; vertical-align: middle; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px var(--line, #dcddde); overflow: hidden; }
  #folder-graph .engine-badge[data-active] { box-shadow: 0 0 0 2px var(--runtime, #1b7c83); }`;

/**
 * Mount the pane on `doc` over `pane` (src/folder-page/graph.ts `createGraphPane`).
 * `selected()` is the id of the card selected on the graph, or null; `drawn()` is the graph on screen.
 */
export function mountFolderGraph(doc, pane, { selected = () => null, drawn = () => null } = {}) {
  const style = doc.createElement("style");
  style.textContent = STYLE;
  doc.head.appendChild(style);
  const box = doc.createElement("section");
  box.id = "folder-graph";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", GRAPH_WORDS.title);
  box.hidden = true;
  box.innerHTML = MARKUP;
  box.querySelector("h1").textContent = GRAPH_WORDS.title;
  doc.body.appendChild(box);
  const $ = (id) => doc.getElementById(id);
  $("g-cypher").value = FIRST_CYPHER;

  let nodes = [];
  let templates = [];
  let wanted = null; // the question an address asked for, until it has run
  let picked = null; // the card selected when the pane was opened
  let again = null; // asks the last question again
  let turn = 0;
  let loaded = false;

  const busy = (words) => {
    $("folder-graph-loading").textContent = words;
    $("folder-graph-loading").hidden = !words;
    for (const b of box.querySelectorAll("form button, #folder-questions button")) b.disabled = !!words || !!b.dataset.needsNode;
  };
  const base = initGraphPane(doc, pane.fetchJson, { bundle: { estate: null, searches: [] }, viewLinks: false, where: "folder" });
  const from = (words) => {
    $("folder-graph-from").textContent = words;
    $("folder-graph-from").hidden = !words;
  };
  const said = (words) => base.show({ status: 0, body: { error: words } });

  async function run(t, node, given, keepTyped = false) {
    const inputs = given || base.askInputs(t);
    if (!inputs) return;
    again = () => run(t, node, inputs, true);
    await base.runTemplate(t, t.start === "findings" ? "" : node, inputs, { keepTyped });
  }

  function questions() {
    const node = nodes.find((n) => n.key === $("folder-graph-node").value);
    const list = (host, ts) => {
      host.textContent = "";
      for (const t of ts) {
        const b = doc.createElement("button");
        b.type = "button";
        b.dataset.question = t.name;
        b.textContent = templateControl(t).label.replace(/ \(Cypher\)$/, "");
        if (t.note) b.title = t.note;
        if (!node && t.start !== "findings") {
          b.disabled = true;
          b.dataset.needsNode = "1";
          b.title = GRAPH_WORDS.pickFirst;
        }
        b.addEventListener("click", () => {
          from("");
          void run(t, node ? node.key : "");
        });
        host.appendChild(b);
      }
    };
    // With no resource picked, the questions about one show, and wait for it.
    const here = templates.filter((t) => runsHere(t, node) || (!node && t.language === "cypher"));
    list($("folder-node-questions"), here.filter((t) => t.start !== "findings"));
    list($("folder-finding-questions"), here.filter((t) => t.start === "findings"));
    $("folder-questions").hidden = !here.length;
  }

  /** Read the folder as it is now: its counts, resources and questions, then the last question again. */
  async function refresh() {
    const mine = ++turn;
    busy(loaded ? GRAPH_WORDS.building : GRAPH_WORDS.loading);
    let status;
    try {
      await pane.ready();
      status = await pane.fetchJson("/api/graphdb");
    } catch {
      status = await pane.fetchJson("/api/graphdb"); // answers why
      if (mine !== turn) return;
      busy("");
      const why = status.body.peer?.refusal || status.body;
      $("g-peer").textContent = "";
      said(`${why.error} ${GRAPH_WORDS.reload}`);
      return;
    }
    const [list, catalog] = await Promise.all([pane.nodes(), pane.fetchJson("/api/graphdb/templates")]);
    if (mine !== turn) return;
    loaded = true;
    const { peer, counts, sources } = status.body;
    $("g-peer").textContent = peer?.available ? `LadybugDB ${peer.version ?? ""}`.trim() : "";
    const undrawn = undrawnLine(list, drawn());
    $("g-counts").textContent = `${counts.resources} resources, ${counts.refs} edges${counts.findings ? `, ${counts.findings} ${findingsName(sources)}` : ""}${undrawn ? `. ${undrawn}` : ""}`;
    base.showStatus(status.body);
    nodes = list;
    templates = catalog.body.templates || [];
    const select = $("folder-graph-node");
    const had = select.value;
    select.textContent = "";
    select.add(new Option(GRAPH_WORDS.pick, ""));
    for (const n of nodes) select.add(new Option(n.key, n.key));
    select.value = [wanted?.node, picked, had, selected()].find((k) => k && nodes.some((n) => n.key === k)) || "";
    questions();
    busy("");
    if (wanted) {
      const t = templates.find((x) => x.name === wanted.id);
      const node = nodes.find((n) => n.key === select.value);
      if (!t) said(asksFindings(wanted.id) ? (sources.some((s) => s.scopeKey.startsWith("lint/")) ? NO_FINDINGS.clean : NO_FINDINGS.folder) : GRAPH_WORDS.none(wanted.id)); // kept: a policy check still running brings the findings' questions
      else if (!node && t.start !== "findings" && t.language === "cypher") said(GRAPH_WORDS.pickFirst);
      else if (!runsHere(t, node)) said(GRAPH_WORDS.serve(t.title));
      else {
        from(wanted.link ? GRAPH_WORDS.fromLink(wanted.link.demo, wanted.link.check) : "");
        wanted = null;
        await run(t, node ? node.key : "");
      }
    } else if (again) await again();
  }

  $("folder-graph-node").addEventListener("change", questions);
  // Ahead of the pane's own listener, which asks: a new read of the folder asks the typed query again.
  $("g-cypher-form").addEventListener("submit", () => {
    wanted = null;
    from("");
    again = () => $("g-cypher-form").requestSubmit();
  });
  const close = () => {
    box.hidden = true;
    doc.documentElement.classList.remove("folder-asking");
  };
  $("folder-graph-close").addEventListener("click", close);
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
    e.stopPropagation(); // the graph's own keys stay the graph's
  });
  return {
    /** Open the pane; `ask` is a question's id to run, on `node` when it takes one. */
    async open(ask) {
      box.hidden = false;
      doc.documentElement.classList.add("folder-asking");
      $("folder-graph-close").focus();
      if (ask) wanted = ask;
      // Read again each time: an audit run since adds its findings, and an unchanged folder is not built twice.
      picked = ask ? null : selected();
      await refresh();
      picked = null;
    },
    loading(bytes) {
      if (!loaded) $("folder-graph-loading").textContent = `${GRAPH_WORDS.loading} ${(bytes / 1e6).toFixed(0)} MB so far.`;
    },
    close,
    refresh,
  };
}
/* c8 ignore stop */
