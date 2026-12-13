// behold#1273: draws web/cold-start-canvas.js's unit graph in the graph pane
// while Cold Start is on, in place of the resource graph (hidden, never
// changed). Each node: the unit's label, its total, its word and a bar of its
// resources by fate, each fate in its theme colour with a pattern of its own.
// The node a run is going in pulses. A legend of the fates sits in the corner.
// clearColdGraph takes it all away and shows the resource graph again.
import { FATES, FRAME, HOLLOW, NODE, RES } from "./cold-start-canvas.js";

const NS = "http://www.w3.org/2000/svg";
const make = (tag, attrs, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
};

/** One pattern per fate: its colour, and marks in the background colour that say it without colour. */
function patterns() {
  const defs = make("defs", {});
  for (const f of FATES) {
    const p = make("pattern", { id: `cold-fate-${f.id}`, width: 8, height: 8, patternUnits: "userSpaceOnUse" });
    const color = `var(--${f.tone})`;
    if (HOLLOW.has(f.id)) {
      // On the background, its marks in its colour: an outline round the segment says the rest.
      p.appendChild(make("rect", { width: 8, height: 8, fill: "var(--bg)" }));
      const mark = { stroke: color, "stroke-width": 1.4, fill: "none" };
      if (f.pattern === "dots") p.appendChild(make("circle", { cx: 4, cy: 4, r: 1.5, fill: color }));
      if (f.pattern === "cross") p.appendChild(make("path", { d: "M0 8L8 0M0 0L8 8", ...mark }));
    } else {
      p.appendChild(make("rect", { width: 8, height: 8, fill: color }));
      const mark = { stroke: "var(--bg)", "stroke-width": 1.4, fill: "none" };
      if (f.pattern === "hatch") p.appendChild(make("path", { d: "M0 8L8 0", ...mark }));
      if (f.pattern === "bang") p.appendChild(make("path", { d: "M4 1V5M4 6.5V7.5", ...mark }));
    }
    defs.appendChild(p);
  }
  const arrow = make("marker", { id: "cold-arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" });
  arrow.appendChild(make("path", { d: "M0 0L10 5L0 10z", fill: "var(--edge)" }));
  defs.appendChild(arrow);
  return defs;
}

/** A fate's swatch: a miniature of the resource node it stands for, its outline, left stripe and pattern; dashed for not matched yet. */
export function fateSwatch(fate) {
  const w = 22;
  const h = 12;
  const svg = make("svg", { class: "cold-swatch", width: w, height: h, viewBox: `0 0 ${w} ${h}`, "aria-hidden": "true", focusable: "false" });
  svg.appendChild(patterns());
  const f = FATES.find((x) => x.id === fate);
  const tone = `var(--${f.tone})`;
  svg.appendChild(make("rect", { x: 1, y: 1, width: w - 2, height: h - 2, rx: 3, fill: "var(--bg)", stroke: tone, "stroke-width": HOLLOW.has(fate) ? 1.4 : 2, ...(fate === "unmatched" ? { "stroke-dasharray": "3 2" } : {}) }));
  svg.appendChild(make("rect", { x: 1, y: 1, width: 6, height: h - 2, fill: `url(#cold-fate-${fate})`, stroke: tone, "stroke-width": 1 }));
  return svg;
}

/** The legend of the fates in the canvas corner, or none; `back` puts the way back to the folders first. */
function legend(on, words = {}) {
  const old = document.getElementById("cold-legend");
  if (!on) {
    if (old) old.remove();
    return;
  }
  const box = old || document.createElement("div");
  box.id = "cold-legend";
  box.innerHTML = "";
  for (const f of FATES) {
    const item = document.createElement("span");
    item.className = "cold-legend-item";
    // A key to read: what each mark means, on hover.
    item.title = f.id === "done" && words.done ? "tagged for the new backend" : f.means;
    item.append(fateSwatch(f.id), document.createTextNode(words[f.id] || f.word));
    box.appendChild(item);
  }
  if (!old) document.body.appendChild(box);
}

const fit = (text, chars) => (text.length > chars ? `${text.slice(0, chars - 1)}...` : text);
/** An address too long for its box keeps its start and its name: the type is on the line below. */
const fitMiddle = (text, chars) => (text.length > chars ? `${text.slice(0, 8)}...${text.slice(text.length - (chars - 11))}` : text);

/**
 * The canvas's top-left corner: the way back to the folders while a folder
 * is open (a button with an arrow), else a one-line hint while the folder
 * graph shows, else nothing.
 */
function corner({ back = null, hint = "" } = {}) {
  let b = document.getElementById("cold-back");
  if (back) {
    if (!b) {
      b = document.createElement("button");
      b.type = "button";
      b.id = "cold-back";
      b.className = "cs-btn cs-btn-primary";
      const arrow = document.createElementNS(NS, "svg");
      for (const [k, v] of Object.entries({ width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" })) arrow.setAttribute(k, String(v));
      arrow.appendChild(make("path", { d: "M10 3L5 8L10 13", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      b.append(arrow, document.createTextNode("Back to the folders"));
      b.title = "Back to the folders (Esc)";
      document.body.appendChild(b);
    }
    b.onclick = () => back();
  } else if (b) b.remove();
  let h = document.getElementById("cold-hint");
  if (hint) {
    if (!h) {
      h = document.createElement("p");
      h.id = "cold-hint";
      document.body.appendChild(h);
    }
    h.textContent = hint;
  } else if (h) h.remove();
}

/** Take the unit graph away and show the resource graph again. */
export function clearColdGraph(host) {
  legend(false);
  corner();
  if (!host) return;
  host.querySelector("svg#cold-graph")?.remove();
  for (const n of host.querySelectorAll("[data-cold-hidden]")) {
    n.removeAttribute("data-cold-hidden");
    n.style.removeProperty("display");
  }
}

/** How much the graph grows or shrinks to fit a pane of `pw` by `ph`: between 0.75 and 1.5; a graph larger still scrolls. */
export function fitScale(w, h, pw, ph) {
  if (!pw || !ph) return 1;
  return Math.max(0.75, Math.min(1.5, (pw * 0.94) / w, (ph * 0.94) / h));
}

/** A fresh svg in `host` sized to fit and centred: across by the pane's own centring, down in the upper third, or the middle when it fills most of the pane. */
function startSvg(host, w, h, pad, label) {
  for (const s of host.querySelectorAll(":scope > svg:not(#cold-graph)")) {
    s.setAttribute("data-cold-hidden", "1");
    s.style.display = "none";
  }
  host.querySelector("svg#cold-graph")?.remove();
  const svg = make("svg", { id: "cold-graph", viewBox: `${-pad} ${-pad} ${w} ${h}`, preserveAspectRatio: "xMidYMin meet", role: "img", "aria-label": label });
  const ph = host.clientHeight || 0;
  const scale = fitScale(w, h, host.clientWidth || 0, ph);
  svg.style.width = `${w * scale}px`;
  svg.style.height = `${h * scale}px`;
  const tall = h * scale;
  svg.style.marginTop = `${Math.max(0, Math.round(tall > ph / 2 ? (ph - tall) / 2 : ph / 3 - tall / 2))}px`;
  svg.appendChild(patterns());
  return svg;
}

/** An edge's path along the points layoutGraph routed it through, its corners rounded. */
function edgePath(pts, dx = 0, dy = 0) {
  let d = `M${pts[0][0] + dx} ${pts[0][1] + dy}`;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i];
    const next = pts[i + 1];
    if (!next) {
      d += `L${x + dx} ${y + dy - 2}`;
      continue;
    }
    const [px, py] = pts[i - 1];
    const r = Math.min(8, Math.abs(x - px) / 2 || 8, Math.abs(y - py) / 2 || 8, Math.abs(next[0] - x) / 2 || 8, Math.abs(next[1] - y) / 2 || 8);
    const ix = x - Math.sign(x - px) * r;
    const iy = y - Math.sign(y - py) * r;
    const ox = x + Math.sign(next[0] - x) * r;
    const oy = y + Math.sign(next[1] - y) * r;
    d += `L${ix + dx} ${iy + dy}Q${x + dx} ${y + dy} ${ox + dx} ${oy + dy}`;
  }
  return d;
}

/** A unit's title, count, word and fate bar, as its folder box and its frame both draw them. */
function unitHead(g, n, width) {
  g.append(
    make("text", { x: 12, y: 22, "font-size": 14, "font-weight": 700, fill: "var(--fg)", "font-family": "var(--font-ui)" }, fit(n.label, Math.max(22, Math.floor((width - 60) / 8.5)))),
    make("text", { x: width - 12, y: 22, "font-size": 13, "text-anchor": "end", fill: "var(--muted)", "font-family": "var(--font-mono)" }, String(n.total)),
    make("text", { x: 12, y: 42, "font-size": 12, fill: "var(--muted)", "font-family": "var(--font-ui)" }, fit(n.word, Math.max(34, Math.floor((width - 24) / 6.8)))),
  );
  const bx = 12;
  const bw = Math.min(width, NODE.w) - 24;
  let x = bx;
  if (!n.total || !n.bar.length) g.appendChild(make("rect", { x: bx, y: 54, width: bw, height: 10, rx: 2, fill: "none", stroke: "var(--line)" }));
  for (const s of n.bar) {
    const sw = (bw * s.count) / n.total;
    g.appendChild(make("rect", { "data-cold-fate": s.fate, x, y: 54, width: Math.max(1, sw - 1), height: 10, fill: `url(#cold-fate-${s.fate})`, ...(HOLLOW.has(s.fate) ? { stroke: `var(--${s.tone})`, "stroke-width": 1.2 } : {}) }));
    x += sw;
  }
}

/** Light the resource `key`, its edges in and out and the resources at their other ends; dim the rest. */
export function pickResource(svg, key) {
  svg.classList.add("cold-picked");
  const on = new Set([key]);
  for (const p of svg.querySelectorAll("path[data-cold-edge]")) {
    const [from, to] = p.getAttribute("data-cold-edge").split(">");
    if (from !== key && to !== key) continue;
    p.setAttribute("data-on", "1");
    on.add(from);
    on.add(to);
  }
  for (const g of svg.querySelectorAll("g[data-cold-key]")) if (on.has(g.getAttribute("data-cold-key"))) g.setAttribute("data-on", g.getAttribute("data-cold-key") === key ? "picked" : "1");
}

/** Click and Enter call `fn`. */
function pressable(g, fn) {
  const open = (e) => {
    e.stopPropagation();
    fn();
  };
  g.addEventListener("click", open);
  g.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") open(e);
  });
}

/**
 * Draw `layout` (framesLayout): each unit a frame with its head on top and its
 * resources inside, each resource outlined and striped by its fate, its
 * address and type, the references between them. `onUnit(unit)` on a frame's
 * head or a resource; `onBack` the way back to the folder graph, or null.
 */
export function paintColdFrames(host, layout, { onUnit, onBack = null, onClear = null, picked = "", focus = "", waiting = "", words = {} } = {}) {
  if (!host) return;
  legend(true, words);
  corner({ back: onBack });
  const pad = 40;
  const w = Math.max(layout.width, NODE.w) + pad * 2;
  const h = layout.height + pad * 2;
  const svg = startSvg(host, w, h, pad, "The resources to recover and the references between them");
  for (const fr of layout.frames) {
    const u = fr.unit;
    const g = make("g", { "data-cold-frame": u.key, transform: `translate(${fr.x} ${fr.y})` });
    const ring = u.key === waiting ? "var(--degraded)" : u.key === focus ? "var(--focus)" : "var(--rule)";
    g.appendChild(make("rect", { class: "cold-frame", width: fr.w, height: fr.h, rx: 10, fill: "none", stroke: ring, "stroke-width": u.key === waiting || u.key === focus ? 3 : 1.2 }));
    if (u.key === waiting) g.setAttribute("data-cold-waiting", "1");
    const head = make("g", { "data-cold-unit": u.key, role: "button", tabindex: 0, cursor: "pointer", ...(u.busy ? { "data-cold-busy": "1" } : {}) });
    head.appendChild(make("rect", { class: "cold-node", width: fr.w, height: FRAME.head, rx: 10, fill: "var(--bg)", stroke: "none" }));
    unitHead(head, u, fr.w);
    head.appendChild(make("title", {}, `${u.label}: ${u.word}\n${u.counts || "no resources"}`));
    pressable(head, () => onUnit && onUnit(u));
    g.appendChild(head);
    g.appendChild(make("line", { x1: 0, x2: fr.w, y1: FRAME.head, y2: FRAME.head, stroke: "var(--rule)" }));
    const ox = FRAME.pad;
    const oy = FRAME.head + FRAME.pad;
    for (const p of fr.inner.paths || []) g.appendChild(make("path", { "data-cold-edge": `${p.from}>${p.to}`, d: edgePath(p.points, ox, oy), fill: "none", stroke: "var(--edge)", "stroke-width": 1.2, "marker-end": "url(#cold-arrow)" }));
    for (const n of fr.graph.nodes) {
      const at = fr.inner.at[n.key];
      if (!at) continue;
      const r = make("g", { "data-cold-resource": n.address, "data-cold-key": n.key, "data-cold-fate": n.fate, transform: `translate(${ox + at.x} ${oy + at.y})`, role: "button", tabindex: 0, cursor: "pointer" });
      const tone = `var(--${n.tone})`;
      r.append(
        make("rect", { class: "cold-res", width: RES.w, height: RES.h, rx: 6, fill: "var(--bg)", stroke: tone, "stroke-width": HOLLOW.has(n.fate) ? 1.6 : 2.2, ...(n.fate === "unmatched" ? { "stroke-dasharray": "4 3" } : {}) }),
        make("rect", { x: 0, y: 0, width: 10, height: RES.h, fill: `url(#cold-fate-${n.fate})`, stroke: tone, "stroke-width": 1 }),
        // A module's resource too long for the box: its address in the module on top, the module under it with the type.
        ...(() => {
          const m = /^((?:module\.[^.]+\.)+)(.+)$/.exec(n.address);
          const split = m && n.address.length > 28;
          return [
            make("text", { x: 18, y: 19, "font-size": 12, fill: "var(--fg)", "font-family": "var(--font-mono)" }, fitMiddle(split ? m[2] : n.address, 28)),
            make("text", { x: 18, y: 36, "font-size": 10.5, fill: "var(--muted)", "font-family": "var(--font-ui)" }, split ? fitMiddle(`${n.type} in ${m[1].slice(0, -1)}`, 40) : fit(n.type, 40)),
          ];
        })(),
        make("title", {}, `${n.address}\n${n.type}: ${n.word}${n.id ? `\nlive id: ${n.id}` : ""}`),
      );
      pressable(r, () => onUnit && onUnit(u, n));
      g.appendChild(r);
    }
    svg.appendChild(g);
  }
  host.appendChild(svg);
  // A click on the empty canvas clears the picked resource.
  svg.addEventListener("click", () => onClear && onClear());
  if (picked) pickResource(svg, picked);
  const ringed = svg.querySelector(`[data-cold-frame="${CSS.escape(waiting || focus)}"]`);
  if (ringed && ringed.scrollIntoView && layout.frames.length > 1) ringed.scrollIntoView({ block: "center", inline: "center" });
}

/**
 * Draw `graph` (coldGraph) at `layout` (layoutGraph) in `host`. `onNode(node)`
 * on a click or Enter; `focus` the key of the node to ring and bring into view.
 */
export function paintColdGraph(host, graph, layout, { onNode, focus = "", waiting = "", words = {} } = {}) {
  if (!host) return;
  legend(true, words);
  corner({ hint: graph.nodes.some((n) => !n.group) ? "Click a folder to see its resources." : "Click a group to show its folders." });
  const pad = 40;
  const w = Math.max(layout.width, NODE.w) + pad * 2;
  const h = layout.height + pad * 2;
  const svg = startSvg(host, w, h, pad, "The folders to recover, in order");
  const at = layout.at;
  for (const p of layout.paths || []) svg.appendChild(make("path", { "data-cold-edge": `${p.from}>${p.to}`, d: edgePath(p.points), fill: "none", stroke: "var(--edge)", "stroke-width": 1.4, "marker-end": "url(#cold-arrow)" }));
  let focused = null;
  for (const n of graph.nodes) {
    const p = at[n.key];
    if (!p) continue;
    const g = make("g", { "data-cold-unit": n.key, transform: `translate(${p.x} ${p.y})`, role: "button", tabindex: 0, cursor: "pointer", ...(n.busy ? { "data-cold-busy": "1" } : {}) });
    g.append(
      // The unit the terminal waits on has the needs-you outline; the one opened, the focus ring.
      make("rect", { class: "cold-node", width: NODE.w, height: NODE.h, rx: 8, fill: "var(--bg)", stroke: n.key === waiting ? "var(--degraded)" : n.key === focus ? "var(--focus)" : "var(--rule)", "stroke-width": n.key === waiting || n.key === focus ? 3 : 1, ...(n.group ? { "stroke-dasharray": "6 4" } : {}) }),
      make("title", {}, `${n.label}: ${n.word}\n${n.counts || "no resources"}\n${n.group ? "Click to show its folders." : "Click to see its resources."}`),
    );
    unitHead(g, n, NODE.w);
    pressable(g, () => onNode && onNode(n));
    if (n.key === (waiting || focus)) focused = g;
    if (n.key === waiting) g.setAttribute("data-cold-waiting", "1");
    svg.appendChild(g);
  }
  host.appendChild(svg);
  if (focused && focused.scrollIntoView) focused.scrollIntoView({ block: "center", inline: "center" });
}
