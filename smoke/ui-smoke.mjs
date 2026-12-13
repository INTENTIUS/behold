// #199: the web/ regression net. Boots the SPA against smoke/stub.mjs (no
// chant, no Docker) and drives the panel's whole surface headless: every tab,
// drag-snap, collapse, ⌘K, a theme flip, a Scope render. Fails (exit 1) on
// any page error or broken invariant. `npm run smoke:ui`; screenshots land in
// smoke/shots/ (gitignored) for eyeballing a failure.
//
// Browser: tries the OS Chrome first (channel "chrome" — preinstalled on the
// GitHub ubuntu runners and on most dev machines), then playwright's own
// chromium if one is installed (`npx playwright install chromium`).
import { chromium } from "playwright";
import { mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  startStub,
  JSON_FIXTURE,
  BOX,
  EDGE_VIA,
  PAL_FAR,
  PAL_MEMBER,
  NON_CHANT_BOX,
  NON_CHANT_BADGE,
  NON_CHANT_COMPONENTS_NOTE,
  CHOUDOUFU_ADOPT,
  BEH_BADGE,
  BEH_REFUSAL,
  BEH_ABSENT,
  BEH_DIAGNOSTIC,
  DOCTOR,
  WHY_DELAY_MS,
  WHY_HUD,
  WHY_PROPOSED,
  WARM_ANSWER_DELAY_MS,
} from "./stub.mjs";
import { readCostLine } from "../web/read-cost.js";
import { THEMES, DEFAULT_THEME } from "../web/themes.js";
import { tokensFor, pinTokensFor, colorForCategory, setTheme, hexToOklch, contrast, kioskSurfaces, barVars } from "../web/theme.js";
import { helmIconFor, PLATE_FILL } from "../src/icon-packs.ts";

const PORT = 4689;
const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(HERE, "shots");
mkdirSync(SHOTS, { recursive: true });

const failures = [];
const check = (name, ok) => {
  console.log(`${ok ? "ok" : "FAIL"}  ${name}`);
  if (!ok) failures.push(name);
};

// ---- #229, part 1: the token derivation, checked without a browser ---------
// Nothing in the chrome is a fixed colour any more, so the two things worth
// asserting are (a) the pre-paint fallback IS the default theme's derivation,
// and (b) every one of the 552 palettes still derives chrome you can see.
const CHROME_TOKENS = ["rule", "focus", "active", "well", "shadow"];
// contrast() is theme.js's own WCAG ratio (#240) — imported rather than
// reimplemented here, so the acceptance harness checks the exact metric
// tokensFor()'s --muted floor is derived against, not a second approximation
// of it.
const dL = (a, b) => Math.abs(hexToOklch(a).L - hexToOklch(b).L);

{
  const html = readFileSync(join(HERE, "..", "web", "index.html"), "utf8");
  const block = html.match(/:root\s*\{([^}]*)\}/);
  const fallback = Object.fromEntries([...(block ? block[1] : "").matchAll(/--([\w-]+)\s*:\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]));
  // behold#571: the left bars' colours (barVars) are in the fallback too, as --bar-<state>.
  const want = { ...tokensFor(THEMES[DEFAULT_THEME]), ...barVars(THEMES[DEFAULT_THEME]) };
  // behold#571: the kiosk's surfaces have their own fallback in kiosk.html; index.html never reads them.
  const kioskOnly = new Set(Object.keys(kioskSurfaces(THEMES[DEFAULT_THEME])));
  const wantKeys = Object.keys(want).filter((k) => k !== "dark" && k !== "cat" && !kioskOnly.has(k));
  const mismatched = wantKeys.filter((k) => fallback[k] !== String(want[k]).toLowerCase());
  check(`pre-paint fallback is ${DEFAULT_THEME}, token for token`, mismatched.length === 0 && Object.keys(fallback).length === wantKeys.length);
  if (mismatched.length) console.error("  fallback drift:", mismatched.map((k) => `--${k}: ${fallback[k] ?? "(missing)"} ≠ ${want[k]}`).join(", "));

  // Legible chrome across the whole corpus: a visible edge, a visible active
  // fill, a well you can tell from the background — and a fill that never
  // costs the label more than a third of the contrast it had on the panel.
  const RULES = {
    "every chrome token is a colour": (t, th) => CHROME_TOKENS.every((k) => /^#[0-9a-f]{6}$/i.test(t[k])),
    "--rule draws a visible edge on the panel": (t) => dL(t.rule, t.panel) >= 0.05,
    "--active fill is visible on the panel": (t) => dL(t.active, t.panel) >= 0.05,
    "--focus reads against the panel": (t) => dL(t.focus, t.panel) >= 0.05,
    "--well is distinguishable from the background": (t, th) => dL(t.well, th.bg) >= 0.02,
    "--fg stays legible on the --active fill": (t) => contrast(t.fg, t.active) >= contrast(t.fg, t.panel) * 0.6,
    // #240: secondary text (--muted on --panel) clears a real WCAG floor
    // — surfaced by this exact sweep as Darkermatrix landing at 1.25:1.
    // behold#725 raised it from 3:1 to 4.5:1.
    "--muted clears the 4.5:1 floor on --panel": (t) => contrast(t.muted, t.panel) >= 4.5,
  };
  const n = Object.keys(THEMES).length;
  for (const [name, rule] of Object.entries(RULES)) {
    const bad = Object.values(THEMES).filter((th) => !rule(tokensFor(th), th)).map((th) => th.name);
    check(`${n} themes: ${name}`, bad.length === 0);
    if (bad.length) console.error("  offenders:", bad.slice(0, 8).join(", "), bad.length > 8 ? `… (${bad.length})` : "");
  }
}

// ---- #246: the Helm mark's ground, swept the same way ---------------------
// The mark is navy line art on transparent, so whatever is under it in the card
// is what it reads against — and there are two such grounds, neither of which
// the pack can know. In an exported SVG or a static snapshot it is pinhole's
// own `--pin-<status>Fill`; in the SPA `recolorNodesByCategory` has already
// replaced that with a per-kind hue out of the active palette. Sweep both, in
// both polarities, and the answer is the same shape as #229's: the fix cannot
// be conditional on anything, because the failure is not conditional either.
const HELM_INK = "#0f1689";
{
  const glyph = helmIconFor("Helm::Release");
  const inks = [...new Set([...glyph.body.matchAll(/#[0-9a-f]{6}\b/gi)].map((m) => m[0].toLowerCase()))].filter((c) => c !== PLATE_FILL);
  check("the Helm mark's only ink is the navy this sweep measures", inks.length === 1 && inks[0] === HELM_INK);

  const STATUS_FILLS = ["managedFill", "foreignFill", "pendingFill", "neutralFill", "goodFill", "warnFill", "badFill", "accentFill"];
  const grounds = [];
  for (const th of Object.values(THEMES)) {
    setTheme(th, { persist: false });
    const pin = pinTokensFor(th);
    for (const kind of ["Helm::Release", "Helm::Chart"]) grounds.push({ dark: th.dark, fill: colorForCategory(kind), where: "spa" });
    for (const k of STATUS_FILLS) if (pin[k]) grounds.push({ dark: th.dark, fill: pin[k], where: "export" });
  }
  const failing = (xs) => xs.filter((g) => contrast(HELM_INK, g.fill) < 3);
  const n = Object.keys(THEMES).length;

  // Bare, the mark fails on real grounds in BOTH polarities. This is the check
  // that rules out "swap in cncf/artwork's icon/white on dark themes": a
  // treatment keyed on the theme's polarity cannot fix a failure that happens
  // in both, and the white variant would newly fail every ground the navy
  // currently clears.
  const darkFails = failing(grounds.filter((g) => g.dark));
  const lightFails = failing(grounds.filter((g) => !g.dark));
  check(`${n} themes: the bare Helm navy falls under 3:1 on dark grounds`, darkFails.length > 0);
  check(`${n} themes: …and on light ones too, so polarity is the wrong axis`, lightFails.length > 0);
  check(`${n} themes: the bare Helm navy also fails on SPA category fills, not just exports`, failing(grounds.filter((g) => g.where === "spa")).length > 0);
  console.log(
    `    bare mark under 3:1 on ${failing(grounds).length}/${grounds.length} grounds ` +
      `(dark ${darkFails.length}, light ${lightFails.length}); plated: ${contrast(HELM_INK, PLATE_FILL).toFixed(2)}:1 on all of them`,
  );

  // Plated, the ground is the plate — one number, every theme, every status,
  // every category hue, and every consumer that never runs the recolour pass.
  check("the plate is painted before the ink, so it is the ground", new RegExp(`^<rect [^>]*fill="${PLATE_FILL}"/>`).test(glyph.body));
  check("the Helm ink clears 7:1 on the plate", contrast(HELM_INK, PLATE_FILL) >= 7);
  check("the plate declares no transparency, so no ground reaches the ink", !/opacity/.test(glyph.body.slice(0, glyph.body.indexOf("/>") + 2)));
  setTheme(THEMES[DEFAULT_THEME], { persist: false });
}

async function launch() {
  try {
    return await chromium.launch({ channel: "chrome", headless: true });
  } catch {
    return await chromium.launch({ headless: true });
  }
}

const server = await startStub(PORT);
const browser = await launch();
// behold#571: event-help's Tips open a modal for a gate that waits. Every page
// here walks the gates by hand, so Tips start off; the event-help block below
// turns them on for its own page.
{
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (opts) => {
    const p = await newPage(opts);
    await p.addInitScript(() => {
      try {
        if (!sessionStorage.getItem("eh-smoke-on")) localStorage.setItem("behold.eventHelp", "off");
      } catch {
        /* no storage */
      }
    });
    return p;
  };
}
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
// #259: the JSON view's copy control writes to the system clipboard. Grant it,
// so the write resolves instead of logging a permissions-policy error into the
// "no page errors" check — and so the smoke can read the result back.
try {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://localhost:${PORT}` });
} catch {
  /* older channel without the permission names — the copy check falls back below */
}
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("console", (m) => {
  if (process.env.SMOKE_DEBUG) console.log("CONSOLE", m.type(), m.text());
  if (m.type() === "error") pageErrors.push(m.text());
});
if (process.env.SMOKE_DEBUG) page.on("request", (r) => r.url().includes("/api/layout") && console.log("REQ", r.method(), r.url(), r.postData()));

try {
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
  await page.waitForTimeout(300);

  // Boot invariants: full-bleed graph, tabs-only panel, project in the title.
  check("graph renders nodes", (await page.locator("#graph [data-node-id]").count()) === 3);
  check("no app header", (await page.locator("header").count()) === 0);
  check("no panel title bar", (await page.locator("#panel-titlebar").count()) === 0);
  check("tab title names the project", (await page.title()).includes("stub-estate"));
  check("footer statusbar shows zoom + env", (await page.locator("#panel-foot #statusbar").innerText()).includes("env:"));
  await page.screenshot({ path: join(SHOTS, "1-boot.png") });

  // ---- #229, part 2: the identity actually reaches the DOM ----------------
  const cssVar = (name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  for (const k of CHROME_TOKENS) check(`--${k} is applied at :root`, /^#[0-9a-f]{6}$/i.test(await cssVar("--" + k)));
  // Data is mono; labels are not. The footer carries counts/env/tier, so it is
  // the honest probe for "the mono voice is wired".
  const fontOf = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).fontFamily);
  check("statusbar (state) is mono", /mono/i.test(await fontOf("#statusbar")));
  check("panel headings (labels) are not mono", !/mono/i.test(await fontOf("#panel h3")));
  // Sharp controls inside a soft shell.
  const radiusOf = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
  check("controls take the sharp radius", (await radiusOf("#panel .opt")) === "3px");
  check("the shell stays soft", (await radiusOf("#panel")) === "10px");
  // Tabs are FILLED, not underlined.
  const tabFill = await page.locator('#panel-tabs button[data-tab].active').evaluate((el) => getComputedStyle(el).backgroundColor);
  const tabIdle = await page.locator('#panel-tabs button[data-tab]:not(.active)').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  check("active tab is a fill", tabFill !== tabIdle && !/rgba\(0, 0, 0, 0\)/.test(tabFill));
  check("active tab has no underline", (await page.locator('#panel-tabs button[data-tab].active').evaluate((el) => getComputedStyle(el).borderBottomWidth)) === "0px");
  // Motion signature 1: the graph fades through on every render.
  check("graph fades through on render", (await page.locator("#graph svg").evaluate((el) => getComputedStyle(el).animationName)) === "graph-fade-through");
  // Inspect: keys are labels (sans), values are data (mono).
  await page.click('#graph [data-node-id="frontend"]');
  await page.waitForTimeout(100);
  check("inspect renders the node's identity", (await page.locator("#inspect dt").count()) > 0);
  check("inspect values are mono", /mono/i.test(await fontOf("#inspect dd")));
  check("inspect keys are not mono", !/mono/i.test(await fontOf("#inspect dt")));
  await page.screenshot({ path: join(SHOTS, "1b-inspect.png") });

  // Every tab renders its section.
  for (const [tab, probe] of [
    ["scope", "#tab-scope .opt"],
    ["substrates", "#substrates .sub"],
    ["model", "#tab-model .count-row"],
    ["deploy", "#actions"],
    ["view", "#panel-zoom .opt"],
  ]) {
    await page.click(`#panel-tabs button[data-tab="${tab}"]`);
    await page.waitForTimeout(100);
    check(`tab ${tab} renders`, (await page.locator(probe).count()) > 0);
  }
  check("substrates list all four", (await page.locator("#substrates .sub").count()) === 4);
  await page.click('#panel-tabs button[data-tab="scope"]');
  check("scope shows the loaded project", (await page.locator("#tab-scope").innerText()).includes("stub-estate"));
  check("scope shows the k8s cluster binding", (await page.locator("#tab-scope").innerText()).includes("stub-cluster"));

  // #268: the demo catalog renders as its own group under the switcher, and a
  // demo that can't run here stays visible — disabled, with its reason on it.
  // The catalog is fetched after the first Scope render, so wait for the group.
  await page.locator('#tab-scope h3:has-text("demos")').waitFor({ timeout: 2000 }).catch(() => {});
  const scopeText = await page.locator("#tab-scope").innerText();
  // innerText reflects the heading's uppercasing, hence the case-insensitive match.
  check("scope renders the demos group", /\bdemos\b/i.test(scopeText));
  check("a runnable demo is offered by name", scopeText.includes("argo-estate"));
  const blocked = page.locator('#tab-scope .opt:has-text("k8s · needs k3d on PATH")');
  check("an unsatisfiable demo renders with its reason", (await blocked.count()) === 1);
  check("…and is disabled rather than hidden", await blocked.first().isDisabled());
  const fetching = page.locator('#tab-scope .opt:has-text("fountain")');
  check("a network-fetching demo says so before it runs", (await fetching.first().innerText()).includes("clones github.com/INTENTIUS/fountain-ops"));
  check("…and is clickable", !(await fetching.first().isDisabled()));
  await page.screenshot({ path: join(SHOTS, "2-scope.png") });

  // Drag from a tab button: moves the panel, docks to the corner, does NOT
  // switch tabs.
  await page.click('#panel-tabs button[data-tab="model"]');
  const tabBox = await page.locator('#panel-tabs button[data-tab="view"]').boundingBox();
  await page.mouse.move(tabBox.x + tabBox.width / 2, tabBox.y + tabBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(1300, 850, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const docked = await page.locator("#panel").boundingBox();
  check("drag docks to the corner", Math.abs(docked.x + docked.width - (1400 - 12)) < 2 && Math.abs(docked.y + docked.height - (900 - 12)) < 2);
  check("drag does not switch tabs", await page.locator('#panel-body section[data-tab="model"]').isVisible());
  await page.screenshot({ path: join(SHOTS, "3-docked.png") });

  // Collapse to the strip; a tab click expands.
  await page.click("#panel-collapse");
  await page.waitForTimeout(150);
  check("collapses to the strip", (await page.locator("#panel").boundingBox()).height < 40);
  await page.click('#panel-tabs button[data-tab="view"]');
  await page.waitForTimeout(150);
  check("tab click expands", await page.locator("#panel-body").isVisible());

  // ---- #259: JSON in the pane is a tree, not a blob ------------------------
  // `api` is the stub's rich node: a declared object attribute, an observed
  // payload deep enough to fold, a string long enough to truncate, and a drift
  // pair whose two sides are objects. Everything below is read off the rendered
  // DOM — the same surface a static export ships, since it inlines this JS.
  await page.click('#graph [data-node-id="api"]');
  await page.waitForSelector('#inspect .jsonv-node[data-key="metadata"]', { timeout: 10000 });
  const jsonNode = (key) => page.locator(`#inspect .jsonv-node[data-key="${key}"]`).first();
  const openState = (key) => jsonNode(key).getAttribute("data-open");

  const paneText = await page.locator("#inspect").innerText();
  check("no flat JSON.stringify blob survives in the pane", !paneText.includes('{"') && !paneText.includes('["'));
  check("the declared object became a tree", (await page.locator("#inspect .jsonv").count()) >= 2);
  check("the drift pair stacked into labelled halves instead of an arrow between two blobs", (await page.locator("#inspect .pair-label").count()) >= 2);

  // Depth-1 open, deeper folded — and a folded subtree costs no DOM at all.
  check("the depth-1 tier is open", (await openState("template")) === "1");
  check("a deep subtree renders collapsed", (await openState("metadata")) === "0");
  check("a collapsed subtree builds no children", (await jsonNode("metadata").locator(".jsonv-children > *").count()) === 0);
  check("the collapsed line says what it is hiding", (await jsonNode("metadata").locator(".jsonv-summary").first().innerText()).includes("2 keys"));

  // Keyboard: Enter and Space both toggle the focused node (#259's a11y clause).
  await jsonNode("metadata").locator(".jsonv-head").first().focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(60);
  check("Enter on a focused node expands it", (await openState("metadata")) === "1");
  check("expanding builds the children", (await jsonNode("metadata").locator('.jsonv-node[data-key="labels"]').count()) === 1);
  await page.keyboard.press(" ");
  await page.waitForTimeout(60);
  check("Space toggles it back", (await openState("metadata")) === "0");
  await jsonNode("metadata").locator(".jsonv-head").first().click();
  await page.waitForTimeout(60);
  check("a click toggles it too", (await openState("metadata")) === "1");

  // A long string truncates, and gives the rest back on demand.
  const longNode = jsonNode("lastApplied");
  check("a long string is truncated", (await longNode.innerText()).includes("…") && !(await longNode.innerText()).includes(JSON_FIXTURE.longString));
  await longNode.locator(".jsonv-more").click();
  await page.waitForTimeout(60);
  check("expanding a long string reveals all of it", (await longNode.innerText()).includes(JSON_FIXTURE.longString));
  check("…and the expander retires", (await longNode.locator(".jsonv-more").count()) === 0);

  // Copy: what the control writes is this subtree's raw JSON, and it parses.
  const copyCtl = jsonNode("metadata").locator("> .jsonv-line > .jsonv-copy");
  const payload = await copyCtl.evaluate((el) => el.__jsonPayload());
  let copied = null;
  try {
    copied = JSON.parse(payload);
  } catch {
    /* left null → the check below fails with the raw text in hand */
  }
  check("per-subtree copy yields valid JSON", copied !== null);
  check("…and it is the SUBTREE, not the whole payload", JSON.stringify(copied) === JSON.stringify({ labels: JSON_FIXTURE.deepLabels, annotations: { "chant.dev/owner": "estate" } }));
  check("…2-space pretty printed", payload.split("\n").length > 3 && payload.includes('\n  "labels": {'));
  await copyCtl.click();
  await page.waitForTimeout(80);
  check("clicking copy reports back on the control", (await copyCtl.getAttribute("data-copied")) !== null);
  let clipboardText = null;
  try {
    clipboardText = await page.evaluate(() => navigator.clipboard.readText());
  } catch {
    /* no readable clipboard in this browser — the payload above is the assertion */
  }
  if (clipboardText === null) console.log("    (clipboard not readable here — the copy payload was asserted off the control)");
  else check("the clipboard holds exactly that payload", clipboardText === payload);

  // Tokens only (#229/#253): the tree borrows the pane's own two inks and paints
  // nothing of its own, so all 552 palettes keep it legible for free.
  const colorOf = (sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).color);
  check("tree keys take the pane's value ink (--fg)", (await colorOf("#inspect .jsonv-key")) === (await colorOf("#inspect dd")));
  check("tree punctuation takes the pane's label ink (--muted)", (await colorOf("#inspect .jsonv-punct")) === (await colorOf("#inspect dt")));
  check("tree text is mono", /mono/i.test(await fontOf("#inspect .jsonv")));
  check(
    "nothing in the tree hardcodes a colour",
    await page.locator("#inspect .jsonv").first().evaluate((root) => ![...root.querySelectorAll("[style]"), root].some((el) => /#[0-9a-f]{3}|rgb\(/i.test(el.getAttribute("style") || ""))),
  );
  await page.screenshot({ path: join(SHOTS, "1c-json.png") });

  // ⌘K from the strip pill: opens, filters, closes.
  await page.click("#hintk");
  check("palette opens", (await page.locator("#palette.on").count()) === 1);
  await page.fill("#pal-input", "panel");
  await page.waitForTimeout(100);
  check("palette filters to panel commands", (await page.locator("#pal-list .row").count()) >= 5);
  await page.screenshot({ path: join(SHOTS, "4-palette.png") });
  await page.keyboard.press("Escape");
  check("palette closes", (await page.locator("#palette.on").count()) === 0);

  // #284 / chant#1665: the reconcile step's disruption severity. The stub's
  // plan has two pending changes in `worker`, one of which replaces the
  // resource. Both halves are asserted, because the point is that neither
  // carries the meaning alone: the WORD is on the badge and the row (a
  // screen reader, a monochrome terminal theme, and a colour-blind reader all
  // get it), and the tone only reinforces it.
  await page.click('#panel-tabs button[data-tab="deploy"]');
  await page.click('#dial .dial-step:has-text("reconcile")');
  await page.waitForSelector("#dial .dial-detail", { timeout: 10000 });
  const dialText = await page.locator("#dial").innerText();
  check("the dial badge re-cuts pending by disruption", /2 pending .*1 replace/.test(dialText));
  check("the row names the worst verdict as a word", /worker: 2 · replace/.test(dialText));
  const rowInk = await page.locator('#dial .dial-detail span:has-text("worker")').first().evaluate((el) => getComputedStyle(el).color);
  const degraded = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--degraded)";
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  check("a replacing row takes the palette's strong tone, not a colour of its own", rowInk === degraded);
  await page.screenshot({ path: join(SHOTS, "4b-disruption.png") });

  // Motion signature 2 (#229): behold boots on the `local` overlay, where the
  // stub reports `worker` deployed; dropping to the source graph flips it back
  // to pending. The one node whose status changed pulses — in the colour it
  // just became — and the two that didn't stay still.
  await page.click('#panel-tabs button[data-tab="scope"]');
  await page.click('#tab-scope .opt:has-text("(source)")');
  await page.waitForSelector('#graph [data-node-id="worker"].status-changed', { timeout: 10000 });
  check("only the changed node pulses", (await page.locator("#graph [data-node-id].status-changed").count()) === 1);
  check(
    "the pulse wears the new status colour",
    (await page.locator('#graph [data-node-id="worker"]').evaluate((el) => el.style.getPropertyValue("--pulse"))) === "var(--pending)",
  );
  await page.screenshot({ path: join(SHOTS, "5-pulse.png") });

  // #227: the lexicon-native marks. pinhole paints a pack's `colored` glyph as
  // authored — its paint rides no `--pin-*` token — so recolorNodesByCategory,
  // which classifies elements by the token they came in on, must never claim
  // one. Read the mark's paint either side of the theme flip below: the boot
  // pass and the theme pass both walk every child of every [data-node-id].
  const markPaint = () =>
    page.evaluate(() => {
      const badge = document.querySelector('#graph [data-node-id="api"] [data-mark="badge"]');
      const detail = document.querySelector('#graph [data-node-id="api"] [data-mark="detail"]');
      const label = document.querySelector('#graph [data-node-id="api"] text');
      return {
        found: !!badge && !!detail,
        badge: badge && badge.getAttribute("style"),
        detail: detail && detail.getAttribute("fill"),
        // The role marker app.js stamps on the elements it DID claim — proof
        // the recolour pass ran at all, so "untouched" means something.
        badgeRole: badge && badge.getAttribute("data-cat"),
        labelRole: label && label.getAttribute("data-cat"),
      };
    });
  const markBefore = await markPaint();
  check("colored mark is in the DOM", markBefore.found);
  check("recolour pass ran (a --pin-text label got claimed)", markBefore.labelRole === "inkf");
  check("recolour leaves the colored mark unclassified", markBefore.badgeRole === null);

  // #246: the Helm mark, measured in the live page rather than argued about.
  // The stub paints the REAL glyph off the pack, at the 22px card slot, on the
  // boot theme — which is dark. "Visible by construction" means two things and
  // both are read off the rendered DOM: the plate geometrically covers the ink
  // (so the ink's background IS the plate, whatever the card became), and the
  // two colours clear 7:1 against each other.
  const helmPaint = () =>
    page.evaluate(() => {
      const g = document.querySelector('#graph [data-node-id="worker"] [data-mark="helm"]');
      if (!g) return { found: false };
      const plate = g.querySelector("rect");
      const ink = [...g.querySelectorAll("path")];
      const card = document.querySelector('#graph [data-node-id="worker"] rect');
      const box = (el) => { const b = el.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const paint = (el) => getComputedStyle(el).fill;
      const inkBox = ink.map(box).reduce((a, b) => ({
        x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
        w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x),
        h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y),
      }));
      return {
        found: true,
        plate: paint(plate),
        plateOpacity: getComputedStyle(plate).fillOpacity,
        ink: paint(ink[0]),
        card: paint(card),
        plateRole: plate.getAttribute("data-cat"),
        plateBox: box(plate),
        inkBox,
      };
    });
  const rgbHex = (s) => {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s);
    return m ? "#" + m.slice(1).map((v) => Number(v).toString(16).padStart(2, "0")).join("") : s;
  };
  const helm = await helmPaint();
  check("the real Helm mark reaches the card slot", helm.found);
  // The reading below is in the boot theme's mode, light or dark.
  const bootMode = THEMES[DEFAULT_THEME].dark ? "dark" : "light";
  check("the plate is opaque", helm.plateOpacity === "1");
  check(
    "the plate covers the ink — the card is not the mark's background any more",
    helm.plateBox.x <= helm.inkBox.x && helm.plateBox.y <= helm.inkBox.y &&
      helm.plateBox.x + helm.plateBox.w >= helm.inkBox.x + helm.inkBox.w &&
      helm.plateBox.y + helm.plateBox.h >= helm.inkBox.y + helm.inkBox.h,
  );
  const helmOnPlate = contrast(rgbHex(helm.ink), rgbHex(helm.plate));
  check(`the Helm ink clears 7:1 on its own ground in ${bootMode} mode (${helmOnPlate.toFixed(2)}:1)`, helmOnPlate >= 7);
  check("the recolour pass leaves the plate alone, like every other authored paint", helm.plateRole === null);
  console.log(`    ink ${rgbHex(helm.ink)} on plate ${rgbHex(helm.plate)} = ${helmOnPlate.toFixed(2)}:1; the card it sits on is ${rgbHex(helm.card)}`);

  // Theme flip: a light Ghostty theme re-derives the tokens without errors —
  // including #229's chrome tokens, which must all move with it.
  await page.click('#panel-tabs button[data-tab="view"]'); // the picker lives here
  const before = Object.fromEntries(await Promise.all(["--bg", ...CHROME_TOKENS.map((k) => "--" + k)].map(async (k) => [k, await cssVar(k)])));
  await page.selectOption("#panel-theme select", "Atom One Light");
  await page.waitForTimeout(300);
  const after = Object.fromEntries(await Promise.all(["--bg", ...CHROME_TOKENS.map((k) => "--" + k)].map(async (k) => [k, await cssVar(k)])));
  check("light theme applies", after["--bg"] !== "" && after["--bg"] !== before["--bg"]);
  for (const k of CHROME_TOKENS) check(`--${k} re-derives on theme switch`, /^#[0-9a-f]{6}$/i.test(after["--" + k]) && after["--" + k] !== before["--" + k]);
  await page.screenshot({ path: join(SHOTS, "6-light.png") });

  // …and the colored mark rode the flip out unchanged (#227), both authoring
  // styles the vendored corpus uses.
  const markAfter = await markPaint();
  check("colored mark keeps its authored style fill across a theme switch", markAfter.badge === markBefore.badge && /fill:#326ce5/.test(markAfter.badge || ""));
  check("colored mark keeps its authored fill attribute across a theme switch", markAfter.detail === "#ffffff");

  // ---- #228: hand layout — drag, resize, persist, reset -------------------
  // dagre places, you re-place. Everything below is driven through real pointer
  // input so the pan/click latch (`panMoved`) is exercised the way a hand does
  // it, not by poking the module's state.
  const LAYOUT_PREFIX = "behold.layout.";
  const layoutKeys = () => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)), LAYOUT_PREFIX);
  const storedDeltas = async () => {
    const [k] = await layoutKeys();
    return k ? JSON.parse(await page.evaluate((key) => localStorage.getItem(key), k)) : {};
  };
  const transformOf = (sel) => page.locator(sel).evaluate((el) => el.getAttribute("transform") || "");
  const edgePath = () => page.locator('#graph g[data-edge-from="api"] path.pin-edge-line').getAttribute("d");
  const hitPath = () => page.locator('#graph g[data-edge-from="api"] path:not(.pin-edge-line)').getAttribute("d");
  const boxWidth = async () => Number(await page.locator("#graph [data-layout-box] > rect").getAttribute("width"));
  const viewBox = () => page.locator("#graph svg").getAttribute("viewBox");
  // #267: geometry in the SVG's OWN units, measured the way the clamp measures
  // it — so a check reads as "the card rect is inside the box rect", which is
  // the actual invariant, and not as "the transform string says what I expected".
  // `via` (when given) picks the edge-label chip by its text instead: the chip
  // carries no id of any kind, which is the whole fragility under test here.
  const userRect = (sel, via) =>
    page.evaluate(
      ([s, v]) => {
        const svg = document.querySelector("#graph svg");
        const el = v
          ? ([...svg.querySelectorAll("text")].find((t) => (t.textContent || "").trim() === v) || { parentNode: null }).parentNode
          : svg.querySelector(s);
        const target = el && v ? el.querySelector("rect") : el;
        if (!target) return null;
        const r = target.getBoundingClientRect();
        const inv = svg.getScreenCTM().inverse();
        const at = (x, y) => {
          const p = svg.createSVGPoint();
          p.x = x;
          p.y = y;
          return p.matrixTransform(inv);
        };
        const a = at(r.left, r.top);
        const b = at(r.right, r.bottom);
        return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      },
      [sel, via],
    );
  const cardRect = (id) => userRect(`[data-node-id="${id}"]`);
  const boxRect = () => userRect("[data-layout-box] > rect");
  // The chip's <rect> is centred on the edge's midpoint to the digit (pinhole's
  // own edgeLabel geometry), so its centre is directly comparable with the
  // midpoint of the re-anchored path.
  const labelAt = () => userRect(null, EDGE_VIA);
  // #475: the view lives in the URL, so a plain reload reopens on the card a
  // click picked. These checks are about the layout store, which must survive
  // a load from nothing, so they reload without the view's query.
  const reloadFresh = () => page.goto(page.url().split("?")[0]);
  const dragBy = async (box, dx, dy) => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
  };

  check("nothing is hand-placed on a fresh boot", (await layoutKeys()).length === 0);
  check("the reset control hides until it has something to reset", !(await page.locator("#layout-reset").isVisible()));

  // Screen pixels → viewBox units: the drag must land where the pointer went,
  // whatever the current zoom is.
  const scale = await page.evaluate(() => document.querySelector("#graph svg").getScreenCTM().a);
  const wantDx = 120 / scale;
  const wantDy = 70 / scale;
  const vbBeforeDrag = await viewBox();
  const labelBefore = await labelAt();
  check("the labelled edge's chip starts on pinhole's own midpoint", labelBefore && Math.abs(labelBefore.cx - 210) < 1 && Math.abs(labelBefore.cy - 112) < 1);
  await dragBy(await page.locator('#graph [data-node-id="api"]').boundingBox(), 120, 70);

  const cardTf = await transformOf('#graph [data-node-id="api"]');
  const [gotDx, gotDy] = (cardTf.match(/translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/) || ["", "0", "0"]).slice(1).map(Number);
  check("dragging a card translates its group by the pointer delta, in viewBox units", Math.abs(gotDx - wantDx) < 2 && Math.abs(gotDy - wantDy) < 2);
  check("the delta rides ON TOP of the layout's own transform", /translate\([^)]*\)\s*translate\(\s*40/.test(cardTf));
  check("a drag on a card never pans the graph", (await viewBox()) === vbBeforeDrag);
  check("a drag is never also a click — the card is not selected", (await page.locator('#graph [data-node-id="api"].sel').count()) === 0);

  // Edge re-anchoring: the touched end moves with its node, the other stays on
  // pinhole's own anchor, and the bezier degrades to a straight line (#228
  // accepts the fallback explicitly).
  const anchored = await edgePath();
  const anchorNums = anchored.match(/-?[\d.]+/g).map(Number);
  check("the edge re-anchors as a straight line", /^M\s[-\d.]+\s[-\d.]+\sL\s[-\d.]+\s[-\d.]+$/.test(anchored));
  check("the displaced end carries its node's delta", Math.abs(anchorNums[0] - (115 + wantDx)) < 2 && Math.abs(anchorNums[1] - (112 + wantDy)) < 2);
  check("the untouched end stays exactly where pinhole put it", anchorNums[2] === 305 && anchorNums[3] === 112);
  check("the transparent hit-path re-anchors with the line it stands in for", (await hitPath()) === anchored);

  // #267: and the words go with the line. The chip pinhole paints for the
  // edge's `viaAttr` used to sit where the bezier used to be, which is nowhere
  // in particular once an end moves.
  const labelAfter = await labelAt();
  const midX = (anchorNums[0] + anchorNums[2]) / 2;
  const midY = (anchorNums[1] + anchorNums[3]) / 2;
  check("the edge label moves when its line is re-anchored", labelAfter && (Math.abs(labelAfter.cx - labelBefore.cx) > 1 || Math.abs(labelAfter.cy - labelBefore.cy) > 1));
  check("…and lands on the re-anchored line's midpoint", labelAfter && Math.abs(labelAfter.cx - midX) < 1.5 && Math.abs(labelAfter.cy - midY) < 1.5);

  const [key] = await layoutKeys();
  check("the layout is stored as behold.layout.<project>.<lens>", key === "behold.layout.estates-stub-estate.components");
  const afterCard = await storedDeltas();
  check("the delta is keyed by node id", Math.abs(afterCard.api.dx - wantDx) < 2 && Math.abs(afterCard.api.dy - wantDy) < 2);
  check("the reset control appears once something is hand-placed", await page.locator("#layout-reset").isVisible());

  // The containment box: a corner handle resizes it (children do NOT reflow).
  const boxW0 = await boxWidth();
  await dragBy(await page.locator("#graph [data-layout-resize]").boundingBox(), -80, 40);
  const boxW1 = await boxWidth();
  check("the corner handle resizes the containment box", Math.abs(boxW1 - (boxW0 - 80 / scale)) < 2);
  const afterBox = await storedDeltas();
  // #250: the stub's box is titled "wave-1  ·  Wave" and carries
  // `data-group-id="wave-1"`, so a delta under `box:wave-1` can only have come
  // off the attribute — the structural matcher would have keyed it by the title.
  check("a box stores {dw,dh} under its container key, not its title text", afterBox["box:wave-1"] && Math.abs(afterBox["box:wave-1"].dw + 80 / scale) < 2);
  check("no box is keyed by the title text any more", !Object.keys(afterBox).some((k) => k.startsWith("box:") && k !== "box:wave-1"));
  await page.screenshot({ path: join(SHOTS, "7-layout.png") });

  // …and both went to the sidecar too (the stub holds it in memory; the real
  // server writes its per-user layout cache, #469). Debounced, so a drag is one write.
  const sidecar = () => server.layout.get("components") || {};
  await page.waitForTimeout(800);
  check("the finished drag reached the sidecar", Math.abs((sidecar().api || {}).dx - wantDx) < 2);
  check("the box's resize reached it too", Math.abs((sidecar()["box:wave-1"] || {}).dw + 80 / scale) < 2);

  // exportSvg() blobs `#graph svg`'s own outerHTML (no server round-trip), so
  // the displaced positions come along by construction — and the resize handles
  // do not, because their `opacity="0"` is an attribute, not a CSS rule.
  const serialized = await page.locator("#graph svg").evaluate((el) => el.outerHTML);
  check("an export carries the displaced card", serialized.includes(cardTf));
  check("an export carries the re-anchored edge", serialized.includes(anchored));
  check("an export does not carry a visible resize handle", /data-layout-resize="[^"]*"[^>]*opacity="0"/.test(serialized));

  // Reload: the layout is still there, applied onto a freshly fetched SVG.
  await reloadFresh();
  await page.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
  await page.waitForTimeout(300);
  check("the card's placement survives a reload", (await transformOf('#graph [data-node-id="api"]')) === cardTf);
  check("the box's size survives a reload", Math.abs((await boxWidth()) - boxW1) < 0.5);
  check("the re-anchored edge is re-applied to the new SVG", (await edgePath()) === anchored);
  // The label ride is not a drag-time effect bolted onto the pointer handler —
  // it is part of painting a delta, so a stored one puts the chip back too.
  const labelReloaded = await labelAt();
  check("the label is re-placed from the stored delta, not just during the drag", labelReloaded && Math.abs(labelReloaded.cx - midX) < 1.5 && Math.abs(labelReloaded.cy - midY) < 1.5);

  // A delta for a node that left the estate is dropped without a word (#228).
  await page.evaluate(
    ([k]) => {
      const d = JSON.parse(localStorage.getItem(k));
      d["a-node-that-no-longer-exists"] = { dx: 40, dy: 40 };
      localStorage.setItem(k, JSON.stringify(d));
    },
    [key],
  );
  await reloadFresh();
  await page.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
  await page.waitForTimeout(300);
  check(
    "a delta for a node that left the estate is ignored, without error",
    (await page.locator("#graph [data-node-id]").count()) === 3 && (await transformOf('#graph [data-node-id="api"]')) === cardTf,
  );

  // ---- #228, the server tier: the sidecar the SPA shares a layout through ---
  // THE acceptance for this half: wipe this browser's tier entirely, reload,
  // and the placement is still there — it came off the server.
  await page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).forEach((k) => localStorage.removeItem(k)), LAYOUT_PREFIX);
  await reloadFresh();
  await page.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
  await page.waitForFunction((want) => document.querySelector('#graph [data-node-id="api"]').getAttribute("transform") === want, cardTf, { timeout: 10000 });
  check("with localStorage cleared, the position comes from the server", (await transformOf('#graph [data-node-id="api"]')) === cardTf);
  check("so does the box's size", Math.abs((await boxWidth()) - boxW1) < 0.5);
  check("nothing was written back to localStorage just by reading the server", (await layoutKeys()).length === 0);

  // Merge: local wins where both have an id, the server fills in the rest.
  // (Someone else committed a layout that moves `worker`; you have your own
  // idea about `api`.)
  server.layout.set("components", { ...sidecar(), api: { dx: -300, dy: -300 }, worker: { dx: 15, dy: 25 } });
  await page.evaluate(([k]) => localStorage.setItem(k, JSON.stringify({ api: { dx: 60, dy: 30 } })), [key]);
  await reloadFresh();
  await page.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#graph [data-node-id="worker"]').getAttribute("transform") !== "translate(230, 80)", null, { timeout: 10000 });
  check("a conflicting id takes the LOCAL delta, not the server's", /translate\(\s*60,\s*30\)/.test(await transformOf('#graph [data-node-id="api"]')));
  check("an id only the server has is applied", /translate\(\s*15,\s*25\)/.test(await transformOf('#graph [data-node-id="worker"]')));

  // Reset: back to dagre's placement, and the key goes with it.
  await page.click("#layout-reset");
  await page.waitForTimeout(150);
  check("reset restores the card", (await transformOf('#graph [data-node-id="api"]')) === "translate(40, 80)");
  check("reset restores the box", (await boxWidth()) === boxW0);
  check("reset restores the edge's original curve", (await edgePath()) === "M 115 112 C 115 112, 305 112, 305 112");
  const labelReset = await labelAt();
  check("reset puts the label back where pinhole painted it", labelReset && Math.abs(labelReset.cx - 210) < 1 && Math.abs(labelReset.cy - 112) < 1);
  check("reset clears this lens's key", (await layoutKeys()).length === 0);
  check("reset hides itself again", !(await page.locator("#layout-reset").isVisible()));
  await page.waitForTimeout(800);
  check("reset clears the sidecar too — or the next merge would pull it back", !server.layout.has("components"));

  // ---- #267: a card cannot leave the box that draws around it -------------
  // The box does not grow to fit — that's a gesture of its own — so a drag that
  // keeps going after the wall simply stops at the padding. Everything below is
  // measured in viewBox units against the box's real rect, because "inside the
  // box" is the claim, not "the transform holds a particular number".
  const PAD = 8; // CLAMP_PAD in web/layout-store.js
  const wall0 = await boxRect();
  check("the fixture's box is where the stub painted it", Math.abs(wall0.x - BOX.x) < 1 && Math.abs(wall0.h - BOX.h) < 1);
  const apiBefore = await cardRect("api");
  await dragBy(await page.locator('#graph [data-node-id="api"]').boundingBox(), 0, 300); // far past the floor
  const apiWalled = await cardRect("api");
  check("a drag into the box's wall stops at the padding", Math.abs(apiWalled.y + apiWalled.h - (wall0.y + wall0.h - PAD)) < 1.5);
  check("…and it did move — the clamp stops the drag, it doesn't cancel it", apiWalled.y - apiBefore.y > 1);
  const walled = await storedDeltas();
  check("what's stored is the clamped delta, not the pointer's", Math.abs(walled.api.dy - (apiWalled.y - apiBefore.y)) < 1.5);

  // Grow the box and the same drag goes further — the affordance the clamp
  // points at ("need more room? the box is resizable") actually works.
  await dragBy(await page.locator("#graph [data-layout-resize]").boundingBox(), 0, 120);
  const wall1 = await boxRect();
  check("the corner handle grew the box downward", wall1.h - wall0.h > 20);
  await dragBy(await page.locator('#graph [data-node-id="api"]').boundingBox(), 0, 220);
  const apiLower = await cardRect("api");
  check("a bigger box lets the card go further", apiLower.y - apiWalled.y > 20);
  check("…and it stops at the NEW wall", Math.abs(apiLower.y + apiLower.h - (wall1.y + wall1.h - PAD)) < 1.5);

  // A delta stored before any of this existed (or against a box since shrunk)
  // is brought back inside on apply — clamped, never discarded (#267).
  await page.evaluate(([k]) => localStorage.setItem(k, JSON.stringify({ api: { dx: 4000, dy: 4000 } })), [key]);
  await reloadFresh();
  await page.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
  await page.waitForTimeout(400);
  const wall2 = await boxRect();
  const rescued = await cardRect("api");
  check(
    "an out-of-bounds stored delta is clamped on apply, not dropped",
    Math.abs(rescued.x + rescued.w - (wall2.x + wall2.w - PAD)) < 1.5 &&
      Math.abs(rescued.y + rescued.h - (wall2.y + wall2.h - PAD)) < 1.5,
  );
  check("…and it really was applied, not ignored", rescued.x > apiBefore.x + 20);
  await page.screenshot({ path: join(SHOTS, "8-clamp.png") });
  await page.click("#layout-reset");
  await page.waitForTimeout(150);

  // …and the two gestures that were there before still are.
  await page.click('#graph [data-node-id="api"]');
  await page.waitForTimeout(100);
  check("click-inspect still selects after a layout gesture", (await page.locator('#graph [data-node-id="api"].sel').count()) === 1);
  const vbBeforePan = await viewBox();
  await page.mouse.move(600, 780);
  await page.mouse.down();
  await page.mouse.move(680, 810, { steps: 5 });
  await page.mouse.up();
  check("pan still owns the empty ground", (await viewBox()) !== vbBeforePan);
  await page.click("#zoom-toggle");
  await page.waitForTimeout(100);
  check("⤢ fit still resets the view", (await viewBox()) === vbBeforePan);

  // ---- #284 item 2: the run playhead panel + the pending gate card ----------
  // The stub's /api/ops hands back a RunState with two settled steps and a
  // pending gate (smoke/stub.mjs), which is what the SPA hydrates from on load
  // — the "behold restarted while a gate was still waiting" case. What's
  // asserted is the panel's contract: an honest verdict, the settled steps, and
  // the gate as a first-class card whose Approve is the EXISTING delegated
  // op-signal write.
  await page.click('#panel-tabs button[data-tab="deploy"]');
  await page.waitForTimeout(150);
  const playhead = page.locator(".run-playhead");
  check("the playhead panel renders from the hydrated run state", (await playhead.count()) === 1);
  const verdict = await page.locator(".run-verdict").innerText();
  check("…and doesn't claim to have watched a run it didn't start", verdict.includes("didn't start the run"));
  check("the settled steps are listed, with their durations", (await page.locator(".run-step").count()) === 2);
  check("…and a step reads as what it did", (await page.locator(".run-step").first().innerText()).includes("Plan · lifecycleDiff"));

  const gateCardEl = page.locator(".run-gate");
  check("a pending gate renders as its own card", (await gateCardEl.count()) === 1);
  const gateText = await gateCardEl.innerText();
  check("…naming the signal", gateText.includes("approve-promote"));
  check("…its description", gateText.includes("Approve the prod promotion"));
  check("…and since when it has been waiting", gateText.includes("2026-08-29T18:00:12.000Z"));
  const approveBtn = page.locator(".run-gate button.approve");
  check("the card offers Approve", (await approveBtn.count()) === 1);
  check(
    "…and says out loud that it is a delegated signal, not behold acting",
    (await approveBtn.getAttribute("title")).includes("behold never approves on its own"),
  );
  await page.screenshot({ path: join(SHOTS, "9-playhead.png") });

  // ---- #234 joins 3 + 1: the operator strip and the converge gate card ------
  // The strip lives on the ops lens, so switch the zoom there (the stop exists
  // because /api/project reports emitted Ops). The run gate above is still
  // pending at this point, deliberately: the two gate cards can be on screen at
  // once, and the whole point of #234's join 1 is that they are DIFFERENT acts —
  // `chant run signal` releases a waiting workflow, `chant approve` records a
  // fact the next tick reads. Each card has to say which loop it belongs to.
  await page.click('#panel-tabs button[data-tab="view"]');
  await page.waitForTimeout(100);
  await page.locator("#panel-zoom button", { hasText: /^ops$/ }).click();
  await page.waitForTimeout(400);
  await page.click('#panel-tabs button[data-tab="deploy"]');
  await page.waitForTimeout(400);

  const strip = page.locator(".operator-strip");
  check("the operator strip renders on the ops lens", (await strip.count()) === 1);
  const stripText = await strip.innerText();
  check("…naming the loop and its environment", stripText.includes("staging-converge (staging)"));
  check(
    "…printing chant's own tick line verbatim",
    stripText.includes("converge(staging): drifted=1 remediated=0 reported=0 skipped-budget=0 skipped-flap=0 gated=1 unobserved=0 adopted=0"),
  );
  check("…dated with the instant, not just an age", stripText.includes("2026-01-01T00:00:00.000Z"));
  check("…and saying who holds the lease", stripText.includes("lease held by op-a"));
  check(
    "the strip says one tick is all the status read has, and where the rest is",
    stripText.includes("chant#2029") && stripText.includes("open the history below"),
  );
  // chant#2029's whole discipline on this surface: the timeline is read when a
  // human opens it. Nothing has been opened yet, so nothing has been read.
  check("the history has not been read — nobody has opened it", server.logGets.length === 0);

  check("both gate cards are on screen at once", (await page.locator(".run-gate").count()) === 2);
  const convergeCard = page.locator(".run-gate.operator-gate");
  const convergeText = await convergeCard.innerText();
  check("the converge card names its loop", convergeText.includes("converge loop"));
  check("…and says it is NOT the Temporal run gate", convergeText.includes("not the Temporal run gate"));
  check("…naming the rule and the op the gate belongs to", convergeText.includes("rule drift-apply → fountain-apply"));
  check(
    "…and stating that approving records a fact rather than unblocking the dispatch",
    convergeText.includes("records a fact") && convergeText.includes("does not unblock the dispatch") && convergeText.includes("next tick reads it"),
  );
  // chant#2028: the pending fact carries its address now, so the card links it
  // — under chant's own `approve at:` words — instead of having only a shell
  // command to offer. A fact with no address still renders no link at all,
  // which web/operator.test.js pins.
  const approveAt = convergeCard.locator("a.operator-url");
  check("the converge card links where approval happens (chant#2028)", (await approveAt.count()) === 1);
  check("…under chant's own words", (await approveAt.innerText()).startsWith("approve at:"));
  check(
    "…pointing at the gate fact's own address, not one behold invented",
    (await approveAt.getAttribute("href")) === "https://github.com/INTENTIUS/chant/pull/2028",
  );
  const recordBtn = convergeCard.locator("button.approve");
  check("the button is Record approval, not Approve", (await recordBtn.innerText()).trim() === "Record approval");
  check(
    "…and its title names the delegated command",
    (await recordBtn.getAttribute("title")).includes("chant approve fountain-apply rollout-gate"),
  );
  await page.screenshot({ path: join(SHOTS, "10-operator-strip.png") });

  // ---- #234 + chant#2029: the converge history the strip grows from ---------
  // The strip is the at-a-glance line; the timeline is the thing you go and
  // look at. It is fetched on this click and on no timer at all.
  const historyToggle = strip.locator("button.operator-history-toggle");
  check("the strip offers the converge history", (await historyToggle.count()) === 1);
  await historyToggle.click();
  await page.waitForTimeout(400);
  check("opening it reads the ledger — once", server.logGets.length === 1);

  const timeline = strip.locator(".operator-timeline");
  check("the timeline renders", (await timeline.count()) === 1);
  const timelineText = await timeline.innerText();
  check("…with chant's own tick line, verbatim", timelineText.includes("converge(staging): drifted=0"));
  check("…the tick's id, so a tick can be referred to (chant#2027)", timelineText.includes("[t1]"));
  check(
    "…the gate the tick recorded, in chant's own words",
    timelineText.includes('gated drift-apply → fountain-apply gate "rollout-gate"'),
  );
  // The one place behold names an approver: the status read can't say who
  // resolved a gate, because a resolved gate simply leaves pendingGates.
  check("…and the resolution, naming who made it", timelineText.includes("gate resolved · fountain-apply/rollout-gate by alex"));
  check(
    "the window is stated, so a full one can't read as the end of history",
    (await strip.locator(".operator-history-head").innerText()).includes("newest 50"),
  );
  // Both halves of chant#2028 on one timeline: the tick's gate offers where to
  // approve, the resolution records where it happened — same field, different
  // tense, and neither is a link behold minted.
  check(
    "a pending gate on the timeline links where to approve",
    (await timeline.locator(".operator-gated a.operator-url").innerText()).startsWith("approve at:"),
  );
  check(
    "a resolution links where it happened, in the past tense (chant#2028)",
    (await timeline.locator(".operator-entry-gate-resolution a.operator-url").innerText()).startsWith("resolved at:"),
  );
  await page.screenshot({ path: join(SHOTS, "11-operator-history.png") });

  await recordBtn.click();
  await page.waitForTimeout(400);
  // An approve writes a resolution to the ledger, so an OPEN history re-reads —
  // a human's own act, not a background refresh. Closed, it would not have.
  check("recording an approval re-reads the open history", server.logGets.length === 2);
  check(
    "Record approval posts the converge route, never the op-signal one",
    server.approvePosts.some((p) => p.method === "POST" && p.path === "/api/operator/approve/fountain-apply/rollout-gate") &&
      !server.signalPosts.length,
  );
  check("…and the re-poll clears the converge card once nothing is pending", (await page.locator(".run-gate.operator-gate").count()) === 0);
  check("…while the run gate, a different loop, is untouched", (await page.locator(".run-gate").count()) === 1);

  // Back off the ops lens: the strip belongs to it and goes with it.
  await page.click('#panel-tabs button[data-tab="view"]');
  await page.waitForTimeout(100);
  await page.locator("#panel-zoom button", { hasText: /^resources$/ }).click();
  await page.waitForTimeout(400);
  await page.click('#panel-tabs button[data-tab="deploy"]');
  await page.waitForTimeout(200);
  check("the strip leaves with the ops lens", (await page.locator(".operator-strip").count()) === 0);

  await approveBtn.click();
  await page.waitForTimeout(400);
  check(
    "Approve posts the EXISTING op-signal route",
    server.signalPosts.some((p) => p.method === "POST" && p.path === "/api/ops/prod-promote/signal/approve-promote"),
  );
  check("…and the card clears once the gate is no longer pending", (await page.locator(".run-gate").count()) === 0);
  check("…while the settled steps stay on screen", (await page.locator(".run-step").count()) === 2);

  // ---- #254: the carve walkthrough, driven end to end -----------------------
  // A second stub in carve mode (smoke/stub.mjs `{carve: true}`) serving the
  // REAL committed report through the REAL lens, and the two POST steps canned
  // — so the six steps are deterministic in CI with no chant, no HCL parser and
  // no npm install. What's asserted is the walkthrough's own contract: the tab
  // exists only here, the gates hold in order, a run posts the picked address,
  // Emit shows lint and never build, Handoff is copy buttons rather than a run
  // button, and Done leaves a marker on the card.
  const carveServer = await startStub(PORT + 1, { carve: true });
  const carvePage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  carvePage.on("pageerror", (e) => pageErrors.push("carve: " + String(e)));
  carvePage.on("console", (m) => {
    if (m.type() === "error" && !/favicon/i.test(m.text())) pageErrors.push("carve: " + m.text());
  });
  try {
    check("the Carve tab is absent on an ordinary project", (await page.locator('#panel-tabs button[data-tab="carve"]').count()) === 0);

    await carvePage.goto(`http://localhost:${PORT + 1}/`);
    await carvePage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
    await carvePage.waitForSelector('#panel-tabs button[data-tab="carve"]', { timeout: 10000 });
    check("carve mode mounts the Carve tab", (await carvePage.locator('#panel-tabs button[data-tab="carve"]').count()) === 1);
    await carvePage.click('#panel-tabs button[data-tab="carve"]');
    // The raw report is a second fetch (`/api/carve`, for the boundary lists);
    // wait for it rather than racing it, so what follows tests the panel and
    // not the network. The panel renders without it either way.
    await carvePage.waitForSelector('#tab-carve[data-report="1"]', { timeout: 10000 });

    const step = (id) => carvePage.locator(`#tab-carve .carve-step[data-step="${id}"]`);
    const stepState = (id) => step(id).getAttribute("data-status");
    const bodyStep = () => carvePage.locator("#tab-carve .carve-body").getAttribute("data-step");
    const carveText = () => carvePage.locator("#tab-carve").innerText();

    // 1. Advise — the band legend, with the real report's counts.
    check("six steps on the track", (await carvePage.locator("#tab-carve .carve-step").count()) === 6);
    check("boots on Advise", (await bodyStep()) === "advise");
    const advise = await carveText();
    check("Advise shows the band legend with real counts", advise.includes("carve now") && advise.includes("boundary work") && /\b6\b/.test(advise));
    check("Advise names where the runs will write", advise.includes("app/carveout"));
    check("emit is blocked before anything is picked", (await stepState("emit")) === "blocked");
    check("…and the blocked step says why", (await step("emit").getAttribute("title")).includes("Pick a resource first"));

    // 2. Pick — a click on the green star, and the honest cut summary.
    await carvePage.click('#graph [data-node-id="aws_s3_bucket.assets"]');
    await carvePage.waitForTimeout(200);
    check("a graph click IS the Pick step", (await bodyStep()) === "pick");
    const pick = await carveText();
    check("Pick shows the score arithmetic", pick.includes("100 - 12x1 inbound - 4x1 output = 84"));
    // Read off the elements, not off the panel's innerText: the arithmetic line
    // ("100 - 12x1 inbound - 4x1 output = 84") contains "1 inbound" too, so a substring test
    // over the whole tab would pass whether or not the cut summary rendered at
    // all — which is exactly the confusion that hid a failure here once.
    //
    // The committed report is a chant#1636 one (schema v1, with the boundary
    // edge lists), so this is the KNOWN path: the survivor is named. The
    // counts-only fallback — every chant that predates #1636 — is
    // web/carve-steps.test.js's, since it needs a report this repo no longer
    // ships.
    const cutText = (await carvePage.locator("#tab-carve .carve-cut").allTextContents()).join("\n");
    const honestyText = (await carvePage.locator("#tab-carve .carve-honesty").allTextContents()).join("\n");
    check("Pick names the survivor the cut would strand", cutText.includes("aws_lambda_function.api reads bucket"));
    check("…and what bridging it costs", cutText.includes("data source") && cutText.includes("needed immediately"));
    check("…with no counts-only disclaimer, because this report has the lists", !honestyText.includes("chant#1636"));
    if (!cutText.includes("aws_lambda_function.api")) console.error("  cut:", JSON.stringify(cutText), "honesty:", JSON.stringify(honestyText));
    check("the inspect pane opened on the same node", (await carvePage.locator("#inspect").innerText()).includes("aws_s3_bucket.assets"));
    check("emit unblocks once something is picked", (await stepState("emit")) !== "blocked");
    check("bridge stays blocked until emit has run", (await stepState("bridge")) === "blocked");

    // 3. Emit — a real POST, then the emitted source and the lint verdict.
    await step("emit").click();
    await carvePage.click("#tab-carve button.carve-run");
    await carvePage.waitForSelector('#tab-carve .carve-body[data-step="emit"] .carve-artifact', { timeout: 15000 });
    const emitPost = carveServer.carvePosts.find((p) => p.path === "/api/carve/emit");
    check("Emit posted the picked address as JSON", !!emitPost && emitPost.body.select === "aws_s3_bucket.assets");
    check("…as an application/json body (so a cross-origin page preflights)", !!emitPost && emitPost.contentType.includes("application/json"));
    const emit = await carveText();
    check("Emit shows the emitted source file", emit.includes("app/carveout/src/assets.ts") && emit.includes("new Bucket"));
    check("Emit shows the chant lint verdict", emit.includes("chant lint: passes"));
    check("Emit counts warnings off chant's summary line, not a column number", emit.includes("3 warning(s)"));
    check("Emit never claims a chant build", !/chant build/.test(emit) || emit.includes("not `chant build`"));
    check("Emit links the build caveat (chant#1637)", (await carvePage.locator("#tab-carve .carve-caveat").innerText()).includes("why lint and not build"));
    check("the boundary report renders as a JSON tree, not a blob", (await carvePage.locator("#tab-carve .jsonv").count()) >= 1);
    check("a finished run does NOT skip past its own result", (await bodyStep()) === "emit");
    check("bridge unblocks once emit has run", (await stepState("bridge")) !== "blocked");
    // #230 M3: the emit wrote a carve manifest, so the estate's own progress
    // read moves — and it reads it back off /api/project rather than off what
    // the POST happened to answer.
    await step("advise").click();
    await carvePage.waitForTimeout(200);
    const advised = await carveText();
    // `#panel h3` is uppercased in CSS, and innerText renders it — match the
    // heading case-insensitively rather than against the styling.
    check("Advise now shows the manifest-backed progress", /carved so far/i.test(advised) && advised.includes("0 of 12 carved"));
    check("…naming the carve and its stage", advised.includes("aws_s3_bucket.assets") && advised.includes("emitted"));
    check("…and does NOT call an emit a graduation", !advised.includes("1 of 12 carved"));
    check("the scope panel carries the same read", /carved out of terraform/i.test(await carvePage.locator("#tab-scope").innerText()));
    await step("emit").click();
    await carvePage.waitForTimeout(150);
    await carvePage.screenshot({ path: join(SHOTS, "8-carve-emit.png"), fullPage: true });

    // 4. Bridge — proposals only, never --apply-rewrites.
    await step("bridge").click();
    await carvePage.click("#tab-carve button.carve-run");
    await carvePage.waitForSelector('#tab-carve .carve-body[data-step="bridge"] .carve-artifact', { timeout: 15000 });
    const bridge = await carveText();
    check("Bridge posted the same address", carveServer.carvePosts.some((p) => p.path === "/api/carve/bridge" && p.body.select === "aws_s3_bucket.assets"));
    check("Bridge renders the proposed data source", bridge.includes("aws_s3_bucket-assets-datasources.tf") && bridge.includes('data "aws_s3_bucket"'));
    check("Bridge says your Terraform wasn't touched", bridge.includes("Nothing in your Terraform changed"));

    // 5. Handoff — copy buttons, and the refusal to be a button.
    await step("handoff").click();
    await carvePage.waitForTimeout(150);
    const handoff = await carveText();
    check("Handoff renders the runbook's commands", handoff.includes("terraform state rm aws_s3_bucket.assets"));
    check("…deduped (the runbook prints `terraform plan` twice)", (handoff.match(/terraform plan/g) || []).length === 1);
    check("Handoff has a copy button per command", (await carvePage.locator("#tab-carve .carve-cmd-row:not(.carve-apply-row) .carve-copy").count()) === 3);
    check("Handoff has NO run button — the destructive middle stays human", (await carvePage.locator("#tab-carve button.carve-run").count()) === 0);
    check("…and the UI says why", handoff.includes("not buttons, on purpose") && handoff.includes("terraform state rm"));
    // #230 M3: `carve apply` is echoed on the same terms — a command with a
    // copy button, and no control that runs it. The stage comes off the carve
    // manifest the two steps wrote, not off this session's memory of them.
    check("Handoff echoes the graduation command off the manifest", handoff.includes("chant carve apply --from tf-root --output app/carveout"));
    check("…composed from the manifest, so no --select", !/carve apply[^\n]*--select/.test(handoff));
    check("…and it says the trigger is a person, not an endpoint", handoff.includes("no apply endpoint and no apply button"));
    check("the manifest says bridged, and does not call that carved", handoff.includes("bridged") && !handoff.includes("chant owns it"));
    check("still no run button anywhere on the step", (await carvePage.locator("#tab-carve button.carve-run").count()) === 0);
    const copyCtl = carvePage.locator("#tab-carve .carve-cmd-row .carve-copy").first();
    await copyCtl.click();
    await carvePage.waitForTimeout(120);
    check("clicking copy reports back on the control", (await copyCtl.getAttribute("data-copied")) === "1");
    let carveClip = null;
    try {
      await carvePage.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://localhost:${PORT + 1}` });
      carveClip = await carvePage.evaluate(() => navigator.clipboard.readText());
    } catch {
      /* no readable clipboard here — the control's own report is the assertion */
    }
    if (carveClip !== null) check("the clipboard holds the command verbatim", carveClip.startsWith("terraform state rm"));
    await carvePage.screenshot({ path: join(SHOTS, "9-carve-handoff.png"), fullPage: true });

    // 6. Done — the marker on the card, and the end card.
    await carvePage.click("#tab-carve button.carve-ran");
    await carvePage.waitForTimeout(200);
    check("acknowledging the handoff lands on Done", (await bodyStep()) === "done");
    const done = await carveText();
    check("the end card is #254's line", done.includes("chant-owned, observe position") && done.includes("terraform import"));
    check("the follow-up is named, not implied", done.includes("--live"));
    const morphLink = carvePage.locator("#tab-carve a.carve-morph-link");
    check("the morph is a link, not a promise", (await morphLink.count()) === 1);
    check(
      "…and it names the picked resource",
      ((await morphLink.getAttribute("href")) || "").includes("/carve/morph?select=aws_s3_bucket.assets"),
    );
    const marker = carvePage.locator('#graph [data-node-id="aws_s3_bucket.assets"] [data-carved="1"]');
    check("the carved card carries a marker", (await marker.count()) === 1);
    check("…inside the card's own box, not at the group's origin", await marker.evaluate((t) => Number(t.getAttribute("x")) > 0 && Number(t.getAttribute("y")) > 0));
    check("every step now reads done", (await carvePage.locator('#tab-carve .carve-step[data-status="done"]').count()) === 5);
    await carvePage.screenshot({ path: join(SHOTS, "10-carve-done.png"), fullPage: true });

    // Picking a different resource invalidates the runs that were about the old
    // one — showing one resource's emitted source under another's name is the
    // one way this panel could actively lie.
    await carvePage.click('#graph [data-node-id="aws_cloudwatch_log_group.worker"]');
    await carvePage.waitForTimeout(200);
    check("a new pick drops the previous runs", (await bodyStep()) === "pick" && (await stepState("bridge")) === "blocked");

    // A resource with no native mapping is refused here, not after a round trip
    // to chant — the advisor already scored it 0 and said why.
    await carvePage.click('#graph [data-node-id="random_pet.suffix"]');
    await carvePage.waitForTimeout(200);
    check("an unmappable resource says so at Pick time", (await carveText()).includes("no known native mapping"));
    await step("emit").click();
    await carvePage.waitForTimeout(100);
    check("…and its Emit button is disabled rather than dead-ending in chant's error", await carvePage.locator("#tab-carve button.carve-run").isDisabled());

    // The track is a state machine, not six tabs: a blocked step refuses the
    // click rather than showing an empty panel.
    await step("done").click();
    await carvePage.waitForTimeout(100);
    check("a blocked step refuses navigation", (await bodyStep()) === "emit");
  } finally {
    await carvePage.close();
    carveServer.close();
  }

  // ---- behold#1273: the cold-start view -----------------------------------
  // Off until the View tab's "Cold start" switch is on. The stub answers no
  // /api/cold-start routes, so no recovery was started: the column shows the
  // one line that starts it in a terminal, and its copy button copies exactly
  // that line. The view is read only: nothing is run here.
  {
    await page.click('#panel-tabs button[data-tab="view"]');
    await page.waitForTimeout(100);
    check("the Cold start tab is absent until the switch is on", (await page.locator('#panel-tabs button[data-tab="coldstart"]').count()) === 0);
    await page.locator("#panel-viewtools label.eh-switch", { hasText: "Cold start" }).locator("input").check();
    await page.waitForSelector('#panel-tabs button[data-tab="coldstart"]', { timeout: 5000 });
    await page.waitForSelector('#tab-coldstart .cs-column[data-empty="1"]', { timeout: 5000 });
    const listLine = await page.locator("#tab-coldstart .carve-cmd-text").first().innerText();
    check("with no recovery started, the column shows the line that starts one", listLine === "npx @intentius/behold cold-start .");
    check("the column has no button but its copy button", (await page.locator("#tab-coldstart button:not(.carve-copy)").count()) === 0);
    await page.locator("#tab-coldstart .carve-copy").first().click();
    await page.waitForTimeout(80);
    let copiedLine = null;
    try {
      copiedLine = await page.evaluate(() => navigator.clipboard.readText());
    } catch {
      /* no readable clipboard in this browser */
    }
    if (copiedLine === null) console.log("    (clipboard not readable here — the line was asserted off the page)");
    else check("the copy button copies that line", copiedLine === listLine);
    await page.click('#panel-tabs button[data-tab="view"]');
    await page.locator("#panel-viewtools label.eh-switch", { hasText: "Cold start" }).locator("input").uncheck();
    await page.waitForTimeout(100);
    check("turning the switch off takes the tab away", (await page.locator('#panel-tabs button[data-tab="coldstart"]').count()) === 0);
  }

  // ---- #393: an estate with no chant member -------------------------------
  // A third stub (smoke/stub.mjs `{nonChant: true}`) serving what the audit
  // measured on water park and on every choudoufu estate: one member, no
  // components to project, an env with no owner chain under it, and a note that
  // does not fit a 260px strip. Four of the audit's findings are visible in the
  // first screen alone, so the first screen is what this drives.
  const wbServer = await startStub(PORT + 2, { nonChant: true });
  const wbPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const wbErrors = [];
  wbPage.on("pageerror", (e) => wbErrors.push(String(e)));
  wbPage.on("console", (m) => {
    if (m.type() === "error" && !/favicon/i.test(m.text())) wbErrors.push(m.text());
  });
  try {
    // The main stub's estate DOES declare k8s, so the stop it must keep is
    // asserted here too — a gate that hides the stop everywhere is not a fix.
    await page.click('#panel-tabs button[data-tab="view"]');
    await page.waitForTimeout(100);
    check("a k8s estate with an env keeps the runtime zoom", (await page.locator("#panel-zoom button", { hasText: /^runtime$/ }).count()) === 1);

    await wbPage.goto(`http://localhost:${PORT + 2}/`);
    await wbPage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });

    // Item 1: it opens on a picture, not on "the components lens doesn't apply
    // to a composed estate yet".
    check("an estate with no chant member boots on resources", (await wbPage.locator("#statusbar").innerText()).startsWith("zoom: resources"));

    // ---- #396 item 2: fit leaves the panel's footprint alone ---------------
    // The View panel is `position: fixed` and floats OVER the graph pane, and
    // "fit" fitted the pane, so on an 8000-unit canvas the first column of
    // cards landed underneath it — reachable only by collapsing the panel or
    // panning. Measured, not eyeballed: the leftmost card's rectangle on screen
    // against the panel's right edge.
    const leftmostCard = () =>
      wbPage.evaluate(() => {
        let best = null;
        for (const g of document.querySelectorAll("#graph svg [data-node-id]")) {
          const r = g.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          if (!best || r.left < best.left) best = { left: r.left, id: g.getAttribute("data-node-id") };
        }
        return best;
      });
    const panelRight = async () => {
      const b = await wbPage.locator("#panel").boundingBox();
      return b.x + b.width;
    };
    const bootCard = await leftmostCard();
    const bootPanelRight = await panelRight();
    check("the leftmost card clears the floating panel at boot", !!bootCard && bootCard.left >= bootPanelRight);

    // Every re-render lands on the same fit — a zoom change goes through the
    // viewBox setup, not through the "⤢ fit" button, and that is the path that
    // used to put the column back under the panel.
    await wbPage.click('#panel-tabs button[data-tab="view"]');
    await wbPage.waitForTimeout(100);
    await wbPage.click('#panel-zoom button:text-is("attributes")');
    await wbPage.waitForTimeout(400);
    const zoomedCard = await leftmostCard();
    check("…and after a zoom change", !!zoomedCard && zoomedCard.left >= (await panelRight()));
    await wbPage.click('#panel-zoom button:text-is("resources")');
    await wbPage.waitForTimeout(400);

    // Collapsed, the panel covers nothing, so the fit is the whole pane again
    // — the inset is read at fit time, never remembered.
    await wbPage.click("#panel-collapse");
    await wbPage.waitForTimeout(100);
    await wbPage.click("#zoom-toggle");
    await wbPage.waitForTimeout(200);
    const collapsedCard = await leftmostCard();
    check("a collapsed panel yields the pane back to the graph", !!collapsedCard && collapsedCard.left < bootCard.left);
    await wbPage.click("#panel-collapse");
    await wbPage.waitForTimeout(100);
    await wbPage.click("#zoom-toggle");
    await wbPage.waitForTimeout(200);
    check("…and re-opening it makes room again", (await leftmostCard()).left >= (await panelRight()));

    // ---- #396 item 7b: the box's own labels survive the fit ----------------
    // pinhole draws them at a flat 12 / 11 SVG units, which on a box 7500 units
    // wide is ~7px at fit. They keep pinhole's anchor and gain size instead.
    const boxLabel = (text) =>
      wbPage.evaluate((t) => {
        // Not `svg > text`: #228's layout pass lifts a box's rect and its title
        // into a `g[data-layout-box]` after the render, so the title is a
        // grandchild and the badge beside it is not.
        const el = [...document.querySelectorAll("#graph svg text")].find((e) => e.textContent === t);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const box = el.closest("g[data-layout-box]")?.querySelector("rect[data-group-id]") ?? document.querySelector(`#graph svg rect[data-group-id="${CSS.escape(t)}"]`);
        const top = box ? box.getBoundingClientRect().top : null;
        return { px: r.height, units: parseFloat(el.getAttribute("font-size")), x: el.getAttribute("x"), y: el.getAttribute("y"), inside: top === null || r.top >= top - 1 };
      }, text);
    const boxTitle = await boxLabel(NON_CHANT_BOX.id);
    const boxBadge = await boxLabel(NON_CHANT_BADGE);
    check("the box title is legible at fit, not 7px", !!boxTitle && boxTitle.px >= 9);
    check("the count badge is too", !!boxBadge && boxBadge.px >= 9);
    check("…which took growing them in viewBox units", boxTitle.units > 12 && boxBadge.units > 11);
    check(
      "…and neither moved sideways: pinhole's x is still pinhole's",
      boxTitle.x === String(NON_CHANT_BOX.x + 18) && boxBadge.x === String(NON_CHANT_BOX.x + NON_CHANT_BOX.w - 16),
    );
    check("…and grown, the title stepped down to stay inside its box's top edge", Number(boxTitle.y) > NON_CHANT_BOX.y + 23 && boxTitle.inside);

    // Item 2: no runtime stop, on either surface — the palette and the View tab
    // read the same list, and a stop must not appear in one and not the other.
    await wbPage.click('#panel-tabs button[data-tab="view"]');
    await wbPage.waitForTimeout(100);
    const zooms = await wbPage.locator("#panel-zoom button").allInnerTexts();
    check("the View tab offers no runtime zoom", !zooms.includes("runtime"));
    check("…and still offers the granularity stops", ["components", "logical", "composites", "resources", "attributes"].every((z) => zooms.includes(z)));
    await wbPage.click("#hintk");
    await wbPage.fill("#pal-input", "zoom");
    await wbPage.waitForTimeout(100);
    const rows = await wbPage.locator("#pal-list .row").allInnerTexts();
    check("⌘K offers no runtime zoom either", !rows.some((r) => /zoom: runtime/.test(r)));
    await wbPage.keyboard.press("Escape");

    // Item 7: the strip carries the short form, the long one is a hover away,
    // and the Model tab prints it whole.
    const strip = await wbPage.locator("#statusbar").innerText();
    check("the strip shows the note's short form", strip.includes("5 roots · 2 skipped · 189 blocks not drawn"));
    check("…and not the paragraph", !strip.includes("modules/persona"));
    check("the full note is on the strip's tooltip", (await wbPage.locator("#statusbar .statusbar-note").getAttribute("title")).includes("modules/persona (called as a module"));
    await wbPage.click('#panel-tabs button[data-tab="model"]');
    await wbPage.waitForTimeout(100);
    check("the Model tab prints the note in full", (await wbPage.locator("#tab-model").innerText()).includes("108 variables, 53 outputs"));

    // Item 4: one member is a project.
    const metaLine = await wbPage.locator("#meta").innerText();
    check("a lone member reads 'estate of 1 project'", metaLine.includes("estate of 1 project") && !metaLine.includes("1 projects"));

    // Item 4: ⌘K takes an address, and lands on the card.
    const fitBox = () => wbPage.locator("#graph svg").getAttribute("viewBox");
    const atFit = await fitBox();
    await wbPage.click("#hintk");
    await wbPage.fill("#pal-input", "aws_iam_role.team_0007");
    await wbPage.waitForTimeout(120);
    const nodeRows = wbPage.locator("#pal-list .row");
    check("typing an address offers the card", (await nodeRows.first().innerText()).startsWith(`node: aws_iam_role.team_0007_role`));
    check(
      "…with the member and the kind on its second line",
      (await nodeRows.first().locator(".sub").innerText()).includes(PAL_MEMBER) && (await nodeRows.first().locator(".sub").innerText()).includes("aws_iam_role"),
    );
    // Two members declare `aws_iam_role.shared`; both are offered, and the
    // second line is the only thing that tells them apart.
    await wbPage.fill("#pal-input", "aws_iam_role.shared");
    await wbPage.waitForTimeout(120);
    const shared = await wbPage.locator("#pal-list .row .sub").allInnerTexts();
    check("two members declaring one address are two rows", shared.filter((s) => s.includes("aws_iam_role")).length === 2);

    // Prefix matches rank first, and the list is capped.
    await wbPage.fill("#pal-input", "aws_iam_role.");
    await wbPage.waitForTimeout(120);
    const many = await wbPage.locator("#pal-list .row").allInnerTexts();
    check("the node rows are capped", many.filter((r) => r.startsWith("node: ")).length <= 12);
    check("a prefix match leads", many[0].startsWith("node: aws_iam_role."));

    await wbPage.fill("#pal-input", "aws_iam_role.team_0007");
    await wbPage.waitForTimeout(120);
    await wbPage.keyboard.press("Enter");
    await wbPage.waitForTimeout(200);
    check("Enter closes the palette", (await wbPage.locator("#palette.on").count()) === 0);
    check("…and the inspect pane shows the card", (await wbPage.locator("#inspect").innerText()).includes(PAL_FAR.id));
    check("…and the card is highlighted, the same as a click", (await wbPage.locator(`#graph svg [data-node-id="${PAL_FAR.id}"].sel`).count()) === 1);
    const landed = (await fitBox()).split(/\s+/).map(Number);
    check("…and the graph panned: the viewBox is no longer the fit", (await fitBox()) !== atFit);
    check(
      "…onto the card, which is inside the viewport",
      PAL_FAR.x >= landed[0] && PAL_FAR.x + 312 <= landed[0] + landed[2] && PAL_FAR.y >= landed[1] && PAL_FAR.y + 84 <= landed[1] + landed[3],
    );
    await wbPage.screenshot({ path: join(SHOTS, "11-palette-address.png") });

    await wbPage.screenshot({ path: join(SHOTS, "9-non-chant-estate.png") });

    // ---- #396 item 7a: a lone estate is not a composed one -----------------
    // Picking `components` here still gets the honest note (#393 item 1 kept
    // that), and the note must not tell the reader their one-directory estate
    // has members it does not have.
    await wbPage.click('#panel-tabs button[data-tab="view"]');
    await wbPage.waitForTimeout(100);
    await wbPage.click('#panel-zoom button:text-is("components")');
    await wbPage.waitForTimeout(400);
    const lensNote = await wbPage.locator("#statusbar").innerText();
    check("the components note on a lone estate says 'this estate'", lensNote.includes(NON_CHANT_COMPONENTS_NOTE));
    check("…and never calls it composed", !/composed/.test(lensNote));

    // Item 3, from the browser's own side: nothing red in the console on the
    // way to that first screen.
    check("no console errors on a non-chant estate's boot", wbErrors.length === 0);
    if (wbErrors.length) console.error("non-chant page errors:", wbErrors);

    // ---- On a phone the panels give the graph back ----------------------
    // Open, the panel covered nine tenths of a phone's screen and a corner
    // chevron was the only way to fold it.
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    try {
      await phone.goto(`http://localhost:${PORT + 2}/`);
      await phone.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
      const folded = () => phone.evaluate(() => document.getElementById("panel").classList.contains("collapsed"));
      check("phone: the panel boots folded", await folded());
      const legend = await phone.locator("#graph-legend").count();
      check("phone: the legend, when there is one, boots folded to its button", !legend || (await phone.locator("#graph-legend.closed").count()) === 1);
      await phone.tap('#panel-tabs button[data-tab="view"]');
      check("phone: a tab opens it, with a Done button", !(await folded()) && (await phone.locator("#panel-done").isVisible()));
      await phone.tap("#panel-done");
      check("…which folds it", await folded());
      await phone.tap('#panel-tabs button[data-tab="view"]');
      await phone.tap('#panel-tabs button[data-tab="view"]');
      check("…as does a tap on the tab that is open", await folded());
      await phone.tap('#panel-tabs button[data-tab="view"]');
      await phone.touchscreen.tap(370, 700);
      check("…and a tap on the graph", await folded());
      await phone.tap('#panel-tabs button[data-tab="view"]');
      await phone.tap("#panel-zoom button:not(.active)");
      check("…and a zoom pick, so its result is in view", await folded());
      await phone.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
      check("phone: the inspect pane boots folded", await phone.evaluate(() => document.getElementById("app").classList.contains("inspect-collapsed")));
      await phone.locator("#graph svg [data-node-id]").first().tap();
      check("phone: a tap on a card opens it", !(await phone.evaluate(() => document.getElementById("app").classList.contains("inspect-collapsed"))));
    } finally {
      await phone.close();
    }
  } finally {
    await wbPage.close();
    wbServer.close();
  }

  // ---- #393 items 8 and 10: an estate that speaks choudoufu ----------------
  // The legend, the statusbar counts and the inspect status row all render
  // from the `vocabulary` the server puts on the overlay meta, and an UNOWNED
  // card's first declared row is the line that adopts it, with a copy button.
  const chdfServer = await startStub(PORT + 3, { choudoufu: true });
  const chdfPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const chdfErrors = [];
  chdfPage.on("pageerror", (e) => chdfErrors.push(String(e)));
  try {
    await chdfPage.goto(`http://localhost:${PORT + 3}/`);
    await chdfPage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });

    const meta = await chdfPage.locator("#meta").innerText();
    check("the statusbar counts read in choudoufu's words", meta.includes("1 bound") && meta.includes("1 unowned") && meta.includes("1 not observed"));
    check("…and not in chant's", !/managed|foreign|unobserved/.test(meta));

    await chdfPage.click('#panel-tabs button[data-tab="model"]');
    await chdfPage.waitForTimeout(100);
    const legend = await chdfPage.locator("#tab-model").innerText();
    check("the legend says bound / unowned / pending", legend.includes("bound") && legend.includes("unowned") && legend.includes("pending"));
    check("…and never says managed", !legend.includes("managed"));
    // #396 item 5: the NEEDS ATTENTION rows are the same words, and the whole
    // tab is free of chant's.
    check("the needs-attention row names the card unowned", /aws_cloudwatch_log_group\.extra[\s\S]*unowned/.test(legend));
    check("…and nothing in the Model tab says foreign", !legend.includes("foreign"));

    // The UNOWNED card: the line to run, first, copyable.
    await chdfPage.click('[data-node-id="terralith-4/aws_cloudwatch_log_group.extra"]');
    await chdfPage.waitForTimeout(200);
    const pane = chdfPage.locator("#inspect-body");
    check("the inspect status row speaks choudoufu too", (await pane.innerText()).includes("unowned"));
    const declaredKeys = await pane.locator("h3:text-is('declared') + dl dt").allInnerTexts();
    check("the adoption line is the declared section's first row", declaredKeys[0] === "adopt");
    check("…and the paragraph is below it", declaredKeys.indexOf("adopt") < declaredKeys.indexOf("detail"));
    const adoptRow = pane.locator("h3:text-is('declared') + dl dd").first();
    check("the row carries the two tags choudoufu named", (await adoptRow.innerText()).includes("tofu-estate=terralith-4 tofu-address=aws_cloudwatch_log_group.extra"));
    const copy = adoptRow.locator("button");
    check("…with a copy button beside it", (await copy.count()) === 1);

    // ---- #396 item 5: no chant word anywhere on a choudoufu card -----------
    // `ownership` is the last of the four #393 item 8 did not reach: the pane
    // printed it raw, so an unowned card said `status: unowned` and, two rows
    // down, `ownership: foreign`.
    const chdfPaneText = await pane.innerText();
    check("the LIVE section names ownership in choudoufu's words", /ownership[\s\S]{0,40}unowned/.test(chdfPaneText));
    check("…and the word `foreign` is nowhere on the card", !chdfPaneText.includes("foreign"));
    check("…nor is `managed`", !chdfPaneText.includes("managed"));

    // ---- #396 item 7c: the adopt line is ONE line -------------------------
    // `tofu-estate=… tofu-address=…` wrapped onto three lines in a 260px pane
    // and pushed the rest of the card off the bottom. Clipped now, with the
    // whole of it on both tooltips and in the clipboard.
    const adoptLine = await adoptRow.locator("code").first().evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        h: el.getBoundingClientRect().height,
        lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.45,
        clipped: el.scrollWidth > el.clientWidth + 1,
        title: el.title,
      };
    });
    check("the adopt line occupies one line, not three", adoptLine.h <= adoptLine.lh * 1.5);
    check("…because it is clipped rather than wrapped", adoptLine.clipped);
    check("…with the whole of it on the row's own tooltip", adoptLine.title === CHOUDOUFU_ADOPT);
    check("…and on the copy button's", (await copy.getAttribute("title")).includes(CHOUDOUFU_ADOPT));

    await copy.click();
    await chdfPage.waitForTimeout(100);
    check("the copy button confirms", (await copy.innerText()).includes("copied"));

    // ---- #404: attribute drift, opt-in, as a SECOND signal ----------------
    // Before the plan is read the estate looks exactly as #404 reported it:
    // every card bound and green while a plan would change one of them.
    check("no card is marked drifted before the plan is read", (await chdfPage.locator("#graph [data-node-id].plan-drifted").count()) === 0);
    check("the statusbar says nothing about drift", !meta.includes("drifted"));
    check("the legend says the question was not asked, and prints no count", legend.includes("attribute drift not read") && !/drifted \(/.test(legend));

    // The palette's second row reads the plan.
    await chdfPage.keyboard.press("Meta+k");
    await chdfPage.waitForTimeout(200);
    await chdfPage.keyboard.type("Re-check live with plan");
    await chdfPage.waitForTimeout(200);
    await chdfPage.keyboard.press("Enter");
    await chdfPage.waitForSelector("#graph [data-node-id].plan-drifted", { timeout: 20000 });

    const marked = chdfPage.locator('#graph [data-node-id="terralith-4/aws_ecs_cluster.main"]');
    check("the drifted card wears the mark", (await marked.locator('[data-plan-drift="1"]').count()) === 1);
    // textContent, not innerText: the mark is an SVG <text>, not an HTMLElement.
    check("…as a count, so a long attribute name cannot run off the card", (await marked.locator('[data-plan-drift="1"]').textContent()).trim() === "~ 1 attribute");
    // The whole of #404's second bullet: ownership is still the card's colour.
    check("…and the card is still painted bound, not demoted", (await chdfPage.locator("#graph [data-node-id].plan-drifted").count()) === 1);
    const meta2 = await chdfPage.locator("#meta").innerText();
    check("the statusbar counts the drift beside the ownership counts", meta2.includes("1 bound") && meta2.includes("1 drifted"));

    await chdfPage.click('#panel-tabs button[data-tab="model"]');
    await chdfPage.waitForTimeout(100);
    const legend2 = await chdfPage.locator("#tab-model").innerText();
    check("the legend gains a drifted row with its count", /drifted \(the plan would change it\)/.test(legend2) && !legend2.includes("attribute drift not read"));

    // The pane names the attributes, before → after.
    await chdfPage.click('[data-node-id="terralith-4/aws_ecs_cluster.main"]');
    await chdfPage.waitForTimeout(400);
    const driftPane = await chdfPage.locator("#inspect-body").innerText();
    check("the inspect pane says what the plan would do", driftPane.includes("the plan would change this"));
    check("…names the changed attributes", driftPane.includes("tags") && driftPane.includes("image_tag_mutability"));
    check("…and prints a scalar as before → after", driftPane.includes('"IMMUTABLE" → "MUTABLE"'));
    check("…while the card's health stays healthy", driftPane.includes("healthy"));

    check("no console errors on a choudoufu estate", chdfErrors.length === 0);
    if (chdfErrors.length) console.error("choudoufu page errors:", chdfErrors);
    await chdfPage.screenshot({ path: join(SHOTS, "10-choudoufu-vocabulary.png") });
  } finally {
    await chdfPage.close();
    chdfServer.close();
  }

  // ---- #399 M2 / #401 M4 of #397: colour by drift, cost or headroom --------
  // Three stubs of the same estate — priced, refused, absent — because those
  // are three different UIs (a scale, the lexicon's refusal, and a pair of
  // disabled controls that print nothing) and only the first draws a scale.
  const behNeutral = pinTokensFor(THEMES[DEFAULT_THEME]).neutralFill.toLowerCase();
  const modeBtn = (p, mode) => p.locator(`#panel-zoom button:text-is("${mode}")`);

  {
    const behServer = await startStub(PORT + 4, { behaviour: "priced" });
    const behPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const behErrors = [];
    behPage.on("pageerror", (e) => behErrors.push(String(e)));
    try {
      await behPage.goto(`http://localhost:${PORT + 4}/`);
      await behPage.waitForSelector('#graph svg [data-node-id="monolith/api"]', { timeout: 20000 });
      await behPage.click('#panel-tabs button[data-tab="view"]');
      await behPage.waitForTimeout(100);

      // Drift first: the mode the SPA has always been in, and the legend #393
      // gave it. Nothing about M2 may change either.
      check("drift is the mode a fresh SPA lands in", await modeBtn(behPage, "drift").evaluate((b) => b.classList.contains("active")));
      await behPage.click('#panel-tabs button[data-tab="model"]');
      await behPage.waitForTimeout(100);
      const driftLegend = await behPage.locator("#tab-model").innerText();
      check("the drift legend is still #393's vocabulary legend", /drift · live/i.test(driftLegend) && driftLegend.includes("bound") && driftLegend.includes("unowned"));
      const driftFill = (await behPage.getAttribute('[data-node-id="monolith/quiet"] [data-cat="fill"]', "fill")).toLowerCase();
      check("…and in drift the unpriced card wears its category hue like every other card", driftFill !== behNeutral);
      check("…with no unpriced marks on the canvas at all", (await behPage.locator("#graph [data-unpriced]").count()) === 0);

      // ---- cost -----------------------------------------------------------
      await behPage.click('#panel-tabs button[data-tab="view"]');
      await behPage.waitForTimeout(50);
      await modeBtn(behPage, "cost").click();
      await behPage.waitForTimeout(150);

      const fills = {};
      for (const id of ["monolith/api", "monolith/db", "monolith/quiet", "team-a/queue", "team-a/edge"]) {
        fills[id] = (await behPage.getAttribute(`[data-node-id="${id}"] [data-cat="fill"]`, "fill")).toLowerCase();
      }
      // #399's own acceptance test, on the canvas: the card with no block is
      // the drift overlay's neutral, and NOT the colour the cheapest priced
      // card got — which is exactly what "never a zero that could be misread
      // as free" forbids.
      check("an unpriced card draws the drift overlay's neutral in cost mode", fills["monolith/quiet"] === behNeutral);
      check("…and not the zero end of the scale", fills["monolith/quiet"] !== fills["team-a/queue"]);
      check("…while every priced card takes a colour off the scale", ["monolith/api", "monolith/db", "team-a/queue", "team-a/edge"].every((id) => fills[id] !== behNeutral));
      check("the cheapest and the dearest card are not the same colour", fills["team-a/queue"] !== fills["team-a/edge"]);
      check("the unpriced card is marked as such, not merely coloured", (await behPage.locator('#graph [data-unpriced="1"]').count()) === 1);
      check("the status strip says which colour the graph is in", (await behPage.locator("#statusbar").innerText()).includes("color: cost"));

      await behPage.click('#panel-tabs button[data-tab="model"]');
      await behPage.waitForTimeout(100);
      const costLegend = await behPage.locator("#tab-model").innerText();
      check("the cost legend labels both ends of the estate's own range", costLegend.includes("0.0100 USD/h") && costLegend.includes("0.5000 USD/h"));
      check("…and counts the priced against the unpriced", costLegend.includes("4 priced · 1 unpriced"));
      check("…and says what the neutral cards are", costLegend.includes("unpriced — no behaviour block"));
      check("…and is the cost legend, not the drift one", /cost · live/i.test(costLegend) && !costLegend.includes("bound"));
      check("M1's diagnostics show under the legend", costLegend.includes(BEH_DIAGNOSTIC));
      check("the legend's figures carry the provenance badge", costLegend.includes(BEH_BADGE));

      await behPage.click('#panel-tabs button[data-tab="scope"]');
      await behPage.waitForTimeout(100);
      const costScope = await behPage.locator("#tab-scope").innerText();
      // The server's own sums, quoted — per box and per estate — each with its
      // priced/unpriced split and its badge.
      check("the scope panel totals the boxes in cost mode", costScope.includes("0.2416 USD/h · 2 priced · 1 unpriced") && costScope.includes("0.5100 USD/h · 2 priced · 0 unpriced"));
      check("…and the estate", costScope.includes("0.7516 USD/h · 4 priced · 1 unpriced"));
      check("…naming which box each figure is for", /monolith\n0\.2416 USD\/h/.test(costScope) && /estate\n0\.7516 USD\/h/.test(costScope));
      check("…with a badge on every figure", (await behPage.locator("#tab-scope .behaviour-badge").count()) === 3);
      const totalBadge = behPage.locator("#tab-scope .behaviour-badge").first();
      check("the badge reads {engine} {version} · {tolerance} · {basis}", (await totalBadge.innerText()) === BEH_BADGE);
      check("…and spells `modeled` out as `modeled, not billed` on hover", (await totalBadge.getAttribute("title")).includes("modeled, not billed"));

      // ---- headroom -------------------------------------------------------
      await behPage.click('#panel-tabs button[data-tab="view"]');
      await behPage.waitForTimeout(50);
      await modeBtn(behPage, "headroom").click();
      await behPage.waitForTimeout(150);
      const hrQuiet = (await behPage.getAttribute('[data-node-id="monolith/quiet"] [data-cat="fill"]', "fill")).toLowerCase();
      check("the neutral-not-zero rule holds in headroom mode too", hrQuiet === behNeutral);
      await behPage.click('#panel-tabs button[data-tab="model"]');
      await behPage.waitForTimeout(100);
      const hrLegend = await behPage.locator("#tab-model").innerText();
      check("the headroom legend runs 0% free to 100% free, absolutely", hrLegend.includes("0% free") && hrLegend.includes("100% free"));
      check("…and says it colours on the lower axis present", hrLegend.includes("the lower of the axes the engine reported"));
      check("…and is its own legend, not cost's", /headroom · live/i.test(hrLegend) && !hrLegend.includes("USD/h"));
      await behPage.click('#panel-tabs button[data-tab="scope"]');
      await behPage.waitForTimeout(100);
      const hrScope = await behPage.locator("#tab-scope").innerText();
      // No engine states a headroom aggregate, so this row is behold's own
      // arithmetic — and has to say so on the row.
      check("the headroom totals are the estate's worst and middle card", hrScope.includes("min 10% free · median 48% free · 4 priced · 1 unpriced · computed"));
      check("…and the box's own", hrScope.includes("min 10% free · median 26% free · 2 priced · 1 unpriced · computed"));
      check("…labelled as computed by behold, not quoted from an engine", hrScope.includes("no engine states a headroom aggregate"));

      // ---- the inspect pane's behaviour section (#401) ---------------------
      // dispatchEvent, not click: the floating panel is over this corner of the
      // canvas by now (the Scope tab just grew a totals row), and the gesture
      // under test is the card's own handler, not where the panel happens to sit.
      await behPage.locator('[data-node-id="monolith/api"]').dispatchEvent("click");
      await behPage.waitForTimeout(200);
      const pane = behPage.locator("#inspect-body");
      const paneText = await pane.innerText();
      check("a priced card's inspect pane has a behaviour section", /behaviour/i.test(paneText));
      check("…with the cost in the engine's own currency", paneText.includes("0.0416 USD/h"));
      check("…both headroom axes, and which one the color reads", paneText.includes("cpu 62% free · latency 41% free") && paneText.includes("colors on 41% free"));
      check("…the error rate at the level the engine named", paneText.includes("0.10% of requests at 100 rps, p50"));
      check("…the resilience verdict, its named failure and its note", paneText.includes("survives — one zone lost") && paneText.includes("two of three zones carry the load"));
      check("…and the right-size suggestion", paneText.includes("t3.small"));
      const paneBadges = pane.locator(".behaviour-badge");
      check("every figure in the section carries its own badge, not one per pane", (await paneBadges.count()) === 5);
      check("…reading the entity's own provenance", (await paneBadges.first().innerText()) === BEH_BADGE);
      // An unpriced card has no section at all — an empty one would imply the
      // engine answered and said nothing.
      await behPage.locator('[data-node-id="monolith/quiet"]').dispatchEvent("click");
      await behPage.waitForTimeout(200);
      check("an unpriced card gets no behaviour section at all", !/behaviour/i.test(await pane.innerText()));

      // ---- the modes off the overlay --------------------------------------
      // `/api/graph` carries no behaviour block at all — a prediction about a
      // live account has no business on the source graph (src/behaviour.ts) —
      // so both modes have to disable themselves there, and drift must not.
      await behPage.click('#panel-tabs button[data-tab="scope"]');
      await behPage.waitForTimeout(100);
      await behPage.locator('#tab-scope button:text-is("(source)")').click();
      await behPage.waitForSelector('#graph svg [data-node-id="monolith/api"]', { timeout: 20000 });
      await behPage.click('#panel-tabs button[data-tab="view"]');
      await behPage.waitForTimeout(200);
      for (const m of ["cost", "headroom"]) check(`the ${m} mode is disabled on the source graph`, await modeBtn(behPage, m).isDisabled());
      check("…with the reason on it", (await modeBtn(behPage, "cost").getAttribute("title")).includes("pick an environment"));
      check("drift is never disabled", !(await modeBtn(behPage, "drift").isDisabled()));
      check("…and the graph falls back to drift rather than painting an empty scale", !(await behPage.locator("#statusbar").innerText()).includes("color:"));
      await behPage.click('#panel-tabs button[data-tab="scope"]');
      await behPage.waitForTimeout(100);
      await behPage.locator('#tab-scope button:text-is("live")').click();
      await behPage.waitForSelector('#graph svg [data-node-id="monolith/api"]', { timeout: 20000 });
      await behPage.waitForTimeout(300);
      check("…and the pick comes back the moment the overlay can serve it again", (await behPage.locator("#statusbar").innerText()).includes("color: headroom"));

      // The pick survives a reload the way the theme does — and it is not a
      // lens param, so the fetch that comes back is the same one.
      await behPage.reload();
      await behPage.waitForSelector('#graph svg [data-node-id="monolith/api"]', { timeout: 20000 });
      await behPage.waitForTimeout(200);
      check("the picked mode survives a reload", (await behPage.locator("#statusbar").innerText()).includes("color: headroom"));

      await behPage.click('#panel-tabs button[data-tab="view"]');
      await behPage.waitForTimeout(50);
      await behPage.screenshot({ path: join(SHOTS, "12-behaviour-headroom.png") });
      check("no console errors across all three colour modes", behErrors.length === 0);
      if (behErrors.length) console.error("behaviour page errors:", behErrors);
    } finally {
      await behPage.close();
      behServer.close();
    }
  }

  // ---- #401: the refusal, in place of the modes ----------------------------
  {
    const refServer = await startStub(PORT + 5, { behaviour: "refused" });
    const refPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const refErrors = [];
    refPage.on("pageerror", (e) => refErrors.push(String(e)));
    try {
      await refPage.goto(`http://localhost:${PORT + 5}/`);
      await refPage.waitForSelector('#graph svg [data-node-id="monolith/api"]', { timeout: 20000 });
      await refPage.click('#panel-tabs button[data-tab="view"]');
      await refPage.waitForTimeout(150);

      for (const mode of ["cost", "headroom"]) {
        check(`the ${mode} mode is disabled on a refusal`, await modeBtn(refPage, mode).isDisabled());
        const title = await modeBtn(refPage, mode).getAttribute("title");
        check(`…with the refusal's reason on it`, title.includes(BEH_REFUSAL.reason));
        check(`…and its remedy`, title.includes(BEH_REFUSAL.remedy));
      }
      check("drift is never disabled — it never depended on an engine", !(await modeBtn(refPage, "drift").isDisabled()));
      check("…and the drift overlay is still painted", (await refPage.locator("#meta").innerText()).includes("bound"));

      await refPage.click('#panel-tabs button[data-tab="model"]');
      await refPage.waitForTimeout(100);
      const refLegend = await refPage.locator("#tab-model").innerText();
      check("the refusal's reason is printed where the legend is, verbatim", refLegend.includes(BEH_REFUSAL.reason));
      check("…and its remedy with it", refLegend.includes(BEH_REFUSAL.remedy));
      check("…and no figure is invented in its place", !/USD\/h|% free/.test(refLegend));
      await refPage.click('#panel-tabs button[data-tab="scope"]');
      await refPage.waitForTimeout(100);
      check("no totals row on a refusal", !/totals/i.test(await refPage.locator("#tab-scope").innerText()));

      // ⌘K lists the blocked modes with their reason rather than hiding them.
      await refPage.keyboard.press("Meta+k");
      await refPage.waitForTimeout(100);
      await refPage.fill("#pal-input", "color by");
      await refPage.waitForTimeout(100);
      const palRows = await refPage.locator("#pal-list > *").allInnerTexts();
      check("⌘K lists all three colour modes", palRows.length === 3);
      check("…and says on the blocked ones why", palRows.some((r) => r.startsWith("color by: cost") && r.includes(BEH_REFUSAL.reason)));
      await refPage.keyboard.press("Escape");
      await refPage.waitForTimeout(100);

      await refPage.click('#panel-tabs button[data-tab="model"]');
      await refPage.waitForTimeout(100);
      await refPage.screenshot({ path: join(SHOTS, "13-behaviour-refusal.png") });
      check("no console errors on a refusal", refErrors.length === 0);
      if (refErrors.length) console.error("refusal page errors:", refErrors);
    } finally {
      await refPage.close();
      refServer.close();
    }
  }

  // ---- M1's absence: disabled the same way, but nothing printed ------------
  {
    const absServer = await startStub(PORT + 6, { behaviour: "absent" });
    const absPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const absErrors = [];
    absPage.on("pageerror", (e) => absErrors.push(String(e)));
    try {
      await absPage.goto(`http://localhost:${PORT + 6}/`);
      await absPage.waitForSelector('#graph svg [data-node-id="monolith/api"]', { timeout: 20000 });
      await absPage.click('#panel-tabs button[data-tab="view"]');
      await absPage.waitForTimeout(150);
      for (const mode of ["cost", "headroom"]) {
        check(`the ${mode} mode is disabled on an absence`, await modeBtn(absPage, mode).isDisabled());
        check(`…with the absent line as its tooltip`, (await modeBtn(absPage, mode).getAttribute("title")) === BEH_ABSENT);
      }
      await absPage.click('#panel-tabs button[data-tab="model"]');
      await absPage.waitForTimeout(100);
      const absLegend = await absPage.locator("#tab-model").innerText();
      // Nothing was configured, so nothing refused: the legend says nothing at
      // all, and the drift legend is untouched.
      check("nothing is printed in the legend on an absence", !/refus/i.test(absLegend) && !absLegend.includes(BEH_ABSENT));
      check("…and the drift legend is exactly what it was", absLegend.includes("bound") && absLegend.includes("unowned"));
      await absPage.screenshot({ path: join(SHOTS, "14-behaviour-absent.png") });
      check("no console errors on an absence", absErrors.length === 0);
      if (absErrors.length) console.error("absent page errors:", absErrors);
    } finally {
      await absPage.close();
      absServer.close();
    }
  }

  // ---- #471: the why of a member and of a card, read when asked ------------
  // The stub answers after WHY_DELAY_MS, as chant does on a real repository:
  // nothing is read at boot, the section says it is reading while it is, the
  // page keeps working, and the answer names the decisions (a proposed one
  // linked to hud), the run and the commit.
  {
    const whyServer = await startStub(PORT + 7, { why: true });
    const whyPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const whyErrors = [];
    whyPage.on("pageerror", (e) => whyErrors.push(String(e)));
    try {
      await whyPage.goto(`http://localhost:${PORT + 7}/`);
      await whyPage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
      await whyPage.waitForTimeout(400);
      check("no why is read at boot", whyServer.whyGets.length === 0);

      const card = "terralith-4/aws_ecs_cluster.main";
      await whyPage.click(`[data-node-id="${card}"]`);
      await whyPage.waitForTimeout(150);
      const pane = whyPage.locator("#inspect-body");
      check("a card in a declared member has a why section", (await pane.locator("h3", { hasText: /^why$/ }).count()) === 1);
      check("…with a button, and still nothing read", (await pane.locator("button.why-read", { hasText: "Read why" }).count()) === 1 && whyServer.whyGets.length === 0);

      await pane.locator("button.why-read", { hasText: "Read why" }).click();
      await whyPage.waitForTimeout(250);
      check("while chant reads, the section says so", (await pane.locator(".why-reading").innerText()).startsWith("reading…"));
      // The page goes on: a panel tab opens while the read is in flight.
      await whyPage.click('#panel-tabs button[data-tab="model"]');
      await whyPage.waitForTimeout(100);
      check("…and the page stays responsive", (await whyPage.locator("#tab-model").isVisible()) && (await pane.locator(".why-reading").count()) === 1);
      await whyPage.screenshot({ path: join(SHOTS, "15-why-reading.png") });
      check("the read asks about the card", whyServer.whyGets.at(-1) === `?node=${encodeURIComponent(card)}`);

      await whyPage.waitForSelector("#inspect-body .why-headline", { timeout: WHY_DELAY_MS + 5000 });
      const text = await pane.locator(".why").innerText();
      check("the answer names the decisions covering it", text.includes("2 decisions cover terralith-4/main.tf.") && text.includes("fix-001") && text.includes("How the app is deployed"));
      const review = pane.locator(`.why a[href="${WHY_HUD}"]`);
      check("…a proposed one links to its review in hud", (await review.count()) === 1 && (await review.innerText()) === WHY_PROPOSED);
      check("…and the run and the commit behind it", text.includes("conformance-run") && text.includes("6b3865dd") && text.includes("the reader conformance workspace"));
      check("…and how long chant took, with the command it ran", text.includes("read in 1.5 s") && text.includes("chant workspace graph --intent terralith-4/main.tf"));
      await pane.locator(".why").screenshot({ path: join(SHOTS, "16-why-node.png") });
      await whyPage.screenshot({ path: join(SHOTS, "17-why-page.png") });

      // Stopping a read leaves the section as it was before the click.
      await whyPage.click('[data-node-id="terralith-4/aws_iam_role.quiet"]');
      await whyPage.waitForTimeout(150);
      const before = whyServer.whyGets.length;
      await pane.locator("button.why-read", { hasText: "Read why" }).click();
      await whyPage.waitForTimeout(200);
      await pane.locator("button.why-read", { hasText: "Stop" }).click();
      await whyPage.waitForTimeout(WHY_DELAY_MS + 300);
      check("Stop ends the read and paints nothing", whyServer.whyGets.length === before + 1 && (await pane.innerText()).includes("Stopped. Nothing was read.") && (await pane.locator(".why-headline").count()) === 0);

      // A member's box: what the declaration says of it, and its why.
      await whyPage.locator('rect[data-group-id="terralith-4"]').dispatchEvent("click");
      await whyPage.waitForTimeout(150);
      const memberPane = await pane.innerText();
      check("a member's box opens the member in the inspect pane", memberPane.includes("terralith-4") && memberPane.includes("choudoufu"));
      await pane.locator("button.why-read", { hasText: "Read why" }).click();
      await whyPage.waitForSelector("#inspect-body .why-headline", { timeout: WHY_DELAY_MS + 5000 });
      check("…and its why is the member directory's", (await pane.locator(".why-headline").innerText()) === "2 decisions cover terralith-4/." && whyServer.whyGets.at(-1) === "?member=terralith-4");
      await pane.locator(".why").screenshot({ path: join(SHOTS, "18-why-member.png") });

      // Embed mode (#476): the section is drawn the same.
      await whyPage.goto(`http://localhost:${PORT + 7}/?embed=1`);
      await whyPage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
      await whyPage.click(`[data-node-id="${card}"]`);
      await whyPage.waitForTimeout(150);
      await pane.locator("button.why-read", { hasText: "Read why" }).click();
      await whyPage.waitForSelector("#inspect-body .why-headline", { timeout: WHY_DELAY_MS + 5000 });
      check("framed, the why section is drawn too", (await pane.locator(`.why a[href="${WHY_HUD}"]`).count()) === 1);
      await whyPage.screenshot({ path: join(SHOTS, "19-why-embed.png") });

      check("no console errors on the why estate", whyErrors.length === 0);
      if (whyErrors.length) console.error("why page errors:", whyErrors);
    } finally {
      await whyPage.close();
      whyServer.close();
    }
  }


  // behold#571: event-help in the full app. With Tips on (the default), a
  // converge gate that waits opens the shared modal in live mode: behold's own
  // gate card, and an Approve that posts the route the card's button posts,
  // never another. It waits for the person, then shows the gate cleared.
  {
    const ehServer = await startStub(PORT + 9);
    const ehPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await ehPage.addInitScript(() => {
      try {
        sessionStorage.setItem("eh-smoke-on", "1");
        localStorage.removeItem("behold.eventHelp");
      } catch {
        /* no storage */
      }
    });
    const ehErrors = [];
    ehPage.on("pageerror", (e) => ehErrors.push(String(e)));
    try {
      await ehPage.goto(`http://localhost:${PORT + 9}/`);
      await ehPage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
      check("the Tips switch is on by default", await ehPage.locator("#panel-tips input").isChecked());
      if (!(await ehPage.locator(".eh-modal").count())) {
        await ehPage.click('#panel-tabs button[data-tab="view"]');
        await ehPage.locator("#panel-zoom button", { hasText: /^ops$/ }).click();
      }
      await ehPage.waitForSelector(".eh-modal", { timeout: 10000 });
      const modal = ehPage.locator(".eh-modal");
      check("a waiting converge gate opens the live modal", (await modal.locator(".eh-modal-title").innerText()).includes("rollout-gate waits for an approval"));
      check("…showing behold's own gate card", (await modal.locator(".run-gate.operator-gate").count()) === 1);
      check("…its button the card's own act, with no countdown", (await modal.locator(".eh-modal-act").innerText()).trim() === "Record approval");
      await ehPage.waitForTimeout(3000);
      check("…and it waits for the person", (await ehPage.locator(".eh-modal").count()) === 1);
      await ehPage.screenshot({ path: join(SHOTS, "eh-live-modal.png") });
      await modal.locator(".eh-modal-act").click();
      await ehPage.waitForTimeout(600);
      check("its Approve posts the converge route and nothing else", ehServer.approvePosts.length === 1 && ehServer.approvePosts[0].path === "/api/operator/approve/fountain-apply/rollout-gate" && !ehServer.signalPosts.length);
      await ehPage.waitForTimeout(400);
      await ehPage.screenshot({ path: join(SHOTS, "eh-live-modal-approved.png") });
      check("no console errors with Tips on", ehErrors.length === 0);
      if (ehErrors.length) console.error("event-help page errors:", ehErrors);
    } finally {
      await ehPage.close();
      ehServer.close();
    }
  }
  // #422: the warm-cache race. The member frame reaches the page before the
  // progressive answer it belongs to (smoke/stub.mjs `warmFrames`); the cards
  // still have to leave pending and take the frame's colour and identity mark,
  // in the full page and in the kiosk's bare frame.
  {
    const warmServer = await startStub(PORT + 8, { warmFrames: true });
    const warmPage = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const warmErrors = [];
    warmPage.on("pageerror", (e) => warmErrors.push(String(e)));
    try {
      for (const [label, query] of [["the page", "?env=live"], ["the kiosk frame", "?env=live&embed=1&bare=1"]]) {
        await warmPage.goto(`http://localhost:${PORT + 8}/${query}`);
        await warmPage.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
        await warmPage.waitForTimeout(WARM_ANSWER_DELAY_MS + 1200);
        const state = await warmPage.evaluate(() => ({
          pending: document.querySelectorAll("#graph svg [data-node-id][data-pending-read]").length,
          marks: document.querySelectorAll('#graph svg [data-identity="1"]').length,
        }));
        check(`${label}: a frame that lands before the draw still clears pending`, state.pending === 0);
        check(`${label}: …and still draws its identity mark`, state.marks === 1);
      }
      check("no console errors on the warm-cache estate", warmErrors.length === 0);
      if (warmErrors.length) console.error("warm page errors:", warmErrors);
    } finally {
      await warmPage.close();
      warmServer.close();
    }
  }

  // #914: an agent moves the open tabs. POST /api/view on a stub that answers
  // it with the server's own decision (src/view-move.ts); two full tabs move
  // through /api/events within a second, say who asked what and when, and
  // step back with the banner's Back and the browser's. An embedded frame
  // with a host stays where its host put it.
  {
    const VPORT = PORT + 10;
    const viewServer = await startStub(VPORT);
    const base = `http://localhost:${VPORT}`;
    const tabA = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const tabB = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const framed = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const viewErrors = [];
    for (const p of [tabA, tabB, framed]) p.on("pageerror", (e) => viewErrors.push(String(e)));
    const moveTo = (view, by = "smoke-agent") =>
      fetch(`${base}/api/view`, { method: "POST", headers: { "content-type": "application/json", "user-agent": "smoke/1" }, body: JSON.stringify({ view, ...(by ? { by } : {}) }) }).then(async (r) => ({ status: r.status, body: await r.json() }));
    const qOf = (p) => new URL(p.url()).searchParams.get("q");
    const banner = (p) => p.evaluate(() => {
      const el = document.getElementById("agent-banner");
      return el && !el.hidden ? el.querySelector(".agent-banner-text").textContent : null;
    });
    try {
      const none = await moveTo({ q: "kind:Bucket" });
      check("#914: with no tab open, the route answers 409 no-tab with the link", none.status === 409 && none.body.code === "no-tab" && none.body.link === `${base}/?q=kind%3ABucket`);
      for (const [p, q] of [[tabA, "/?zoom=resources"], [tabB, "/"], [framed, "/?embed=1&host=http%3A%2F%2Flocalhost%3A9999"]]) {
        await p.goto(base + q);
        await p.waitForSelector("#graph svg [data-node-id]", { timeout: 20000 });
      }
      await tabA.waitForTimeout(300);
      const urlBefore = tabA.url();
      const lenBefore = await tabA.evaluate(() => history.length);
      const t0 = Date.now();
      const moved = await moveTo({ q: "attr:internetFacing=true", env: "prod" });
      await Promise.all([tabA, tabB].map((p) => p.waitForFunction(() => { const el = document.getElementById("agent-banner"); return el && !el.hidden; }, null, { timeout: 1000 })));
      const took = Date.now() - t0;
      check(`#914: POST /api/view answers 200 and reaches all three open streams (${moved.body.sent})`, moved.status === 200 && moved.body.sent === 3 && typeof moved.body.movedAt === "string" && !("at" in moved.body));
      check(`#914: both tabs show the move within one second (${took} ms)`, took < 1000);
      check("#914: …and both carry the view in their URL", [tabA, tabB].every((p) => qOf(p) === "attr:internetFacing=true" && new URL(p.url()).searchParams.get("env") === "prod"));
      const line = await banner(tabA);
      check("#914: the banner says who asked which query, when, and which request", /^Moved by an agent: smoke-agent asked `attr:internetFacing=true` at \d\d:\d\d:\d\d \(request [0-9a-f]+\)\.$/.test(line || "") && line.includes(moved.body.id));
      check("#914: the agent's move pushed a history entry", (await tabA.evaluate(() => history.length)) === lenBefore + 1);
      await tabA.screenshot({ path: join(SHOTS, "agent-move-banner.png") });
      await framed.waitForTimeout(300);
      check("#914: an embedded frame with a host is not moved", qOf(framed) === null && (await banner(framed)) === null);

      // A second move, then the banner's Back and the browser's Back.
      const second = await moveTo({ q: "kind:Bucket" }, null);
      await tabA.waitForFunction((id) => document.getElementById("agent-banner")?.dataset.request === id, second.body.id, { timeout: 1000 });
      check("#914: by defaults to the User-Agent's product token", (await banner(tabA)).startsWith("Moved by an agent: smoke/1 asked `kind:Bucket`"));
      await tabA.click("#agent-banner .agent-banner-back");
      await tabA.waitForFunction(() => new URL(location.href).searchParams.get("q") === "attr:internetFacing=true", null, { timeout: 2000 });
      check("#914: the banner's Back returns to the view before the move, and names that move", (await banner(tabA)).includes("smoke-agent asked `attr:internetFacing=true`"));
      await tabA.evaluate(() => history.back());
      await tabA.waitForFunction(() => !new URL(location.href).searchParams.has("q"), null, { timeout: 2000 });
      await tabA.waitForTimeout(300);
      check("#914: the browser's Back returns to the person's own view, banner gone", tabA.url() === urlBefore && (await banner(tabA)) === null);
      // The person's own change replaces the entry they are on, as before.
      const lenOwn = await tabA.evaluate(() => history.length);
      await tabA.click('#panel-tabs button[data-tab="view"]');
      await tabA.locator("#panel-zoom button", { hasText: /^logical$/ }).click();
      await tabA.waitForTimeout(500);
      check("#914: the person's own change keeps replaceState", (await tabA.evaluate(() => history.length)) === lenOwn && new URL(tabA.url()).searchParams.get("zoom") === "logical");
      const bad = await moveTo({ q: "a\nb", at: "abc" });
      check("#914: a refused view names each key and moves nothing", bad.status === 400 && bad.body.refused.map((r) => r.key).join(",") === "at,q");
      check("#914: no page errors in the moved tabs", viewErrors.length === 0);
      if (viewErrors.length) console.error("view-move page errors:", viewErrors);
    } finally {
      for (const p of [tabA, tabB, framed]) await p.close();
      viewServer.close();
    }
  }

  // #421: the cost line, end to end. The SPA asks what the last read cost after
  // a load settles, so a boot alone proves the wiring — and the element has to
  // be there for the next load to have somewhere to put the sentence.
  check("the SPA asks what the last read cost", server.doctorGets.length > 0);
  check(
    "…and asks for the ledger alone, never the full diagnosis",
    server.doctorGets.every((g) => g.search === "?reads=1"),
  );
  check(
    "the scrim has a line to put it on",
    (await page.locator("#loading-cost").count()) === 1,
  );
  // The stub answers with #367's own numbers, so this is the sentence a real
  // slow estate produces, not a synthetic one.
  check(
    "…and the ledger renders as the slowest member, not the sum",
    readCostLine(DOCTOR.reads) === "last read: 2 members, slowest 2m 27s (team-a graph --live)",
  );

  // behold#1271: the graph pane has a "Read again" control, and it asks for a rebuild.
  {
    const gp = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const gErrors = [];
    gp.on("pageerror", (e) => gErrors.push(String(e)));
    await gp.goto(`http://localhost:${PORT}/graph.html`);
    await gp.waitForSelector("#g-read-again", { timeout: 20000 });
    await gp.waitForFunction(() => document.getElementById("g-counts")?.textContent?.includes("resources"), null, { timeout: 10000 });
    const before = server.graphdbGets.length;
    await gp.click("#g-read-again");
    await gp.waitForTimeout(300);
    check("behold#1271: Read again asks the pane for a rebuild", server.graphdbGets.slice(before).includes("?rebuild=1"));
    check("behold#1271: the graph pane threw no page error", gErrors.length === 0);
    await gp.close();
  }

  check("no page errors", pageErrors.length === 0);
  if (pageErrors.length) console.error("page errors:", pageErrors);
} finally {
  await browser.close();
  server.close();
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed`);
  process.exit(1);
}
console.log("\nUI smoke: all checks passed");
