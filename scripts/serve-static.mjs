// A static file server for a folder, on 127.0.0.1, for previewing an export
// (#712: `npm run preview:carve` serves dist-carve on port 4712). GET and
// HEAD only; nothing outside the folder is served.
//
// behold#1164: it serves a Worker bundle as Cloudflare does, so far as a
// check needs. The headers a `_headers` file gives for `/*` go on every
// answer, and `_headers` and the names in `.assetsignore` are not served.
// behold#1324: a rule for one exact path applies after `/*`, as Cloudflare
// applies rules in byte order of their patterns; in it `! Name` removes a
// header an earlier rule set, and a name set twice is joined with a comma.
// As Cloudflare's default HTML handling does, `/name` serves `name.html`.
// (Cloudflare also answers `/name.html` with a 307 to `/name`; this server
// serves it as it is.)
//
//   node scripts/serve-static.mjs <dir> [port]
import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";

const dir = resolve(process.argv[2] || ".");
const port = Number(process.argv[3] || 4712);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".gz": "application/gzip", ".png": "image/png", ".svg": "image/svg+xml" };

/** The rules of a Cloudflare `_headers` file: each pattern (`/*` or an exact path) with its lines, `[name, value]` or `["!", name]`. */
function headerRules(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), lines: [] });
      continue;
    }
    const t = line.trim();
    const rule = rules[rules.length - 1];
    if (!rule) continue;
    if (t.startsWith("! ")) rule.lines.push(["!", t.slice(2).trim().toLowerCase()]);
    else if (t.indexOf(":") > 0) rule.lines.push([t.slice(0, t.indexOf(":")).trim().toLowerCase(), t.slice(t.indexOf(":") + 1).trim()]);
  }
  return rules.sort((a, b) => (Buffer.from(a.pattern) < Buffer.from(b.pattern) ? -1 : 1));
}
/** The headers the rules give `path`. */
function headersFor(rules, path) {
  const out = {};
  for (const r of rules) {
    if (r.pattern !== "/*" && r.pattern !== path) continue;
    for (const [a, b] of r.lines) {
      if (a === "!") delete out[b];
      else out[a] = out[a] === undefined ? b : `${out[a]}, ${b}`;
    }
  }
  return out;
}
const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
// Read on every request, so a bundle rebuilt into the folder is served with its own headers: a rebuild can change
// the hash the sandboxed frame's policy allows, and a stale one blocks the frame.
const rulesNow = () => headerRules(read("_headers"));
const hiddenNow = () => new Set(["_headers", ...read(".assetsignore").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)]);

createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const extra = headersFor(rulesNow(), path);
  const hidden = hiddenNow();
  let file = normalize(join(dir, path));
  if ((file !== dir && !file.startsWith(dir + sep)) || hidden.has(file.slice(dir.length + 1).split(sep)[0])) {
    res.writeHead(404).end();
    return;
  }
  if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
  try {
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    const st = statSync(file);
    res.writeHead(200, { ...extra, "content-type": TYPES[extname(file)] || "application/octet-stream", "content-length": st.size, "cache-control": "no-cache" });
    if (req.method === "HEAD") res.end();
    else createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, { ...extra, "content-type": "text/plain" }).end("not found");
  }
}).listen(port, "127.0.0.1", () => process.stdout.write(`serving ${dir} on http://127.0.0.1:${port}/\n`));
