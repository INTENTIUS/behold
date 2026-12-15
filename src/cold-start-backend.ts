/**
 * behold#1273: the "get my state back" ending of the cold-start guide. A
 * folder whose `terraform` block holds a `cloud` block keeps its state on the
 * hosted platform. To keep it elsewhere, that one block is replaced with a
 * `backend` block naming where the state will live: an S3 bucket the person
 * names, or a local file. behold shows the edit as a diff first and writes it
 * only when the person confirms, and only if the file is still the one the
 * diff was made from (its sha256 travels with the confirmation).
 *
 * No HCL is parsed: the block is found by its opening line and matched to its
 * closing brace, skipping strings and comments, the same regex-depth read the
 * rest of behold uses for Terraform files.
 *
 * Also here: reading terraform plan's summary line, which says whether a
 * folder's import blocks cover everything (`N to import, 0 to add, 0 to
 * change, 0 to destroy`) and, after the person's apply, that there is nothing
 * left to do (`No changes.`).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { tfFiles } from "./index-defaults.ts";

export interface CloudBlock {
  /** The file name, in the folder. */
  file: string;
  /** Offsets of the block in the file: from the start of its line to just past its closing brace. */
  start: number;
  end: number;
  /** The leading whitespace of its first line. */
  indent: string;
}

let maskOf: { src: string; k: string } = { src: "", k: "" };

/**
 * `src` with the text of every string, template and heredoc as `~` and every
 * comment as `@`, line breaks kept: offsets match `src`, and a brace, bracket,
 * `=` or name left in it is HCL's own. Quotes stay, so a string still shows.
 */
export function codeMask(src: string): string {
  if (maskOf.src === src) return maskOf.k;
  const n = src.length;
  const out = src.split("");
  const fill = (a: number, b: number, ch: string) => {
    for (let j = a; j < b && j < n; j++) if (src[j] !== "\n" && src[j] !== "\r") out[j] = ch;
  };
  // A template's `${ }` or `%{ }` from just past its opener: the index past its `}`.
  const expr = (j: number): number => {
    let depth = 0;
    while (j < n) {
      const c = src[j]!;
      if (c === '"') j = str(j);
      else if (c === "{") (depth++, j++);
      else if (c === "}") {
        if (depth-- === 0) return j + 1;
        j++;
      } else j++;
    }
    return n;
  };
  // A quoted string from its opening quote: the index past its closing quote (the line's end when it has none).
  const str = (i: number): number => {
    let j = i + 1;
    while (j < n) {
      const c = src[j]!;
      if (c === "\\") j += 2;
      else if (c === '"') return j + 1;
      else if (c === "\n") return j;
      else if ((c === "$" || c === "%") && src[j + 1] === c && src[j + 2] === "{") j += 3;
      else if ((c === "$" || c === "%") && src[j + 1] === "{") j = expr(j + 2);
      else j++;
    }
    return n;
  };
  let i = 0;
  while (i < n) {
    const c = src[i]!;
    if (c === '"') {
      const e = str(i);
      fill(i + 1, src[e - 1] === '"' && e - 1 > i ? e - 1 : e, "~");
      i = e;
    } else if (c === "#" || (c === "/" && src[i + 1] === "/")) {
      let e = src.indexOf("\n", i);
      if (e < 0) e = n;
      fill(i, e, "@");
      i = e;
    } else if (c === "/" && src[i + 1] === "*") {
      const at = src.indexOf("*/", i + 2);
      const e = at < 0 ? n : at + 2;
      fill(i, e, "@");
      i = e;
    } else if (c === "<" && src[i + 1] === "<") {
      const h = /^<<-?([A-Za-z_][A-Za-z0-9_-]*)[ \t]*\r?\n/.exec(src.slice(i, i + 200));
      if (!h) {
        i += 2;
        continue;
      }
      let at = i + h[0].length;
      let e = n;
      while (at < n) {
        let eol = src.indexOf("\n", at);
        if (eol < 0) eol = n;
        if (src.slice(at, eol).trim() === h[1]) {
          e = eol;
          break;
        }
        at = eol + 1;
      }
      fill(i, e, "~");
      i = e;
    } else i++;
  }
  const k = out.join("");
  maskOf = { src, k };
  return k;
}

/** In a masked text, the index of the `}` closing the `{` at `open`; -1 when unbalanced. */
function braceIn(k: string, open: number): number {
  let depth = 0;
  for (let i = open; i < k.length; i++) {
    const c = k[i];
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

/** The index of the `}` closing the `{` at `open`, skipping strings, templates, heredocs and comments; -1 when unbalanced. */
export function closingBrace(src: string, open: number): number {
  return braceIn(codeMask(src), open);
}

/** One argument or nested block at the top level of a block's body, as offsets in the file. */
interface Child {
  name: string;
  /** The name's first character. */
  start: number;
  /** An argument: where its value starts. A block: its `{`. */
  at: number;
  /** An argument: just past its value, a trailing comment left out. A block: just past its `}`. */
  end: number;
  block: boolean;
}

/** The arguments and nested blocks at the top level of the block whose braces are at `open` and `close`. */
function childrenOf(k: string, open: number, close: number): Child[] {
  const out: Child[] = [];
  let i = open + 1;
  const name = /[A-Za-z0-9_-]/;
  while (i < close) {
    const c = k[i]!;
    if (/[A-Za-z_]/.test(c) && (i === open + 1 || /\s/.test(k[i - 1]!))) {
      let j = i;
      while (j < close && name.test(k[j]!)) j++;
      let p = j;
      while (p < close && (k[p] === " " || k[p] === "\t")) p++;
      if (k[p] === "=" && k[p + 1] !== "=") {
        let q = p + 1;
        let depth = 0;
        for (; q < close; q++) {
          const ch = k[q]!;
          if ("([{".includes(ch)) depth++;
          else if (")]}".includes(ch)) depth--;
          else if (ch === "\n" && depth <= 0) break;
        }
        while (q > p + 1 && /[ \t\r@]/.test(k[q - 1]!)) q--;
        out.push({ name: k.slice(i, j), start: i, at: p + 1, end: q, block: false });
        i = q;
        continue;
      }
      while (p < close && /[ \t"~A-Za-z0-9_-]/.test(k[p]!)) p++;
      if (k[p] === "{") {
        const e = braceIn(k, p);
        if (e < 0 || e > close) return out;
        out.push({ name: k.slice(i, j), start: i, at: p, end: e + 1, block: true });
        i = e + 1;
        continue;
      }
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

/** The last character before `at` that is not white space: code, a string or a comment. */
function prevSig(k: string, at: number): number {
  let i = at - 1;
  while (i >= 0 && /\s/.test(k[i]!)) i--;
  return i;
}

/** The leading white space of the line `at` is on. */
function indentAt(src: string, at: number): string {
  return /^[ \t]*/.exec(src.slice(src.lastIndexOf("\n", at - 1) + 1))![0];
}

/** The line break a file uses. */
const eolOf = (src: string): string => (src.includes("\r\n") ? "\r\n" : "\n");

/** A block laid out on lines: nothing but a comment after its `{`, nothing before its `}` on that line. */
function onLines(k: string, open: number, close: number): boolean {
  const afterOpen = k.slice(open + 1, k.indexOf("\n", open) < 0 ? close : Math.min(close, k.indexOf("\n", open)));
  const beforeClose = k.slice(k.lastIndexOf("\n", close - 1) + 1, close);
  return /^[\s@]*$/.test(afterOpen) && /^[ \t]*$/.test(beforeClose) && k.lastIndexOf("\n", close - 1) > open;
}

/** A list value `[ ... ]` from `at`: its brackets and its elements' offsets, comments left out. */
function listAt(k: string, at: number): { open: number; close: number; items: { start: number; end: number }[] } | undefined {
  let open = at;
  while (open < k.length && /\s/.test(k[open]!)) open++;
  if (k[open] !== "[") return undefined;
  const items: { start: number; end: number }[] = [];
  let depth = 0;
  let from = open + 1;
  const push = (a: number, b: number) => {
    while (a < b && /[\s@]/.test(k[a]!)) a++;
    while (b > a && /[\s@]/.test(k[b - 1]!)) b--;
    if (b > a) items.push({ start: a, end: b });
  };
  for (let i = open; i < k.length; i++) {
    const c = k[i]!;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (--depth === 0) {
        push(from, i);
        return { open, close: i, items };
      }
    } else if (c === "," && depth === 1) {
      push(from, i);
      from = i + 1;
    }
  }
  return undefined;
}

const TERRAFORM_BLOCK = /^[ \t]*terraform\s*\{/gm;
/** The block that sends the state to the hosted platform: `cloud`, or the legacy `backend "remote"`. */
const CLOUD = /^([ \t]*)(?:cloud|backend\s+"remote")\s*\{/m;
/** Any other backend block. */
const BACKEND = /^([ \t]*)backend\s+"([A-Za-z0-9_-]+)"\s*\{/m;

/** The `cloud` block inside a `terraform` block of `src`, or undefined. */
export function cloudBlockIn(src: string): { start: number; end: number; indent: string } | undefined {
  for (let m = TERRAFORM_BLOCK.exec(src); m; m = TERRAFORM_BLOCK.exec(src)) {
    const open = m.index + m[0].length - 1;
    const close = closingBrace(src, open);
    if (close < 0) continue;
    const body = src.slice(open + 1, close);
    const c = CLOUD.exec(body);
    if (!c) continue;
    const start = open + 1 + c.index;
    const brace = start + c[0].length - 1;
    const end = closingBrace(src, brace);
    if (end < 0) continue;
    TERRAFORM_BLOCK.lastIndex = 0;
    return { start, end: end + 1, indent: c[1] ?? "" };
  }
  TERRAFORM_BLOCK.lastIndex = 0;
  return undefined;
}

/** A `backend "<type>"` block other than "remote" inside a `terraform` block of `src`, with its plain string settings. */
export function backendBlockIn(src: string): { start: number; end: number; indent: string; type: string; settings: Record<string, string> } | undefined {
  for (let m = TERRAFORM_BLOCK.exec(src); m; m = TERRAFORM_BLOCK.exec(src)) {
    const open = m.index + m[0].length - 1;
    const close = closingBrace(src, open);
    if (close < 0) continue;
    const c = BACKEND.exec(src.slice(open + 1, close));
    if (!c || c[2] === "remote") continue;
    const start = open + 1 + c.index;
    const end = closingBrace(src, start + c[0].length - 1);
    if (end < 0) continue;
    TERRAFORM_BLOCK.lastIndex = 0;
    const body = src.slice(start, end);
    const settings = Object.fromEntries([...body.matchAll(/^[ \t]*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"]*)"/gm)].map((x) => [x[1]!, x[2]!]));
    return { start, end: end + 1, indent: c[1] ?? "", type: c[2]!, settings };
  }
  TERRAFORM_BLOCK.lastIndex = 0;
  return undefined;
}

/** The folder's backend block other than the hosted platform's, in the first `.tf` file that has one. */
export function findBackendBlock(dir: string): (CloudBlock & { type: string; settings: Record<string, string> }) | undefined {
  for (const path of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const b = backendBlockIn(src);
    if (b) return { file: path.slice(dir.length + 1), ...b };
  }
  return undefined;
}

/** A `.tf.json` file of the folder whose `terraform` object sends the state to the hosted platform: behold does not edit JSON. */
export function hostedJsonFile(dir: string): string | undefined {
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".tf.json")).sort();
  } catch {
    return undefined;
  }
  for (const f of names) {
    let doc: unknown;
    try {
      doc = JSON.parse(readFileSync(join(dir, f), "utf8"));
    } catch {
      continue;
    }
    const t = (doc as { terraform?: unknown })?.terraform;
    for (const x of Array.isArray(t) ? t : [t]) {
      const o = x as { cloud?: unknown; backend?: unknown } | undefined;
      if (!o || typeof o !== "object") continue;
      const backends = Array.isArray(o.backend) ? o.backend : [o.backend];
      if (o.cloud !== undefined || backends.some((b) => b && typeof b === "object" && "remote" in (b as object))) return f;
    }
  }
  return undefined;
}

/** The backend the guide writes, as the JSON a person puts in a `.tf.json` file's `terraform` object. */
export function backendJson(place: StatePlace, root: string, several = false): string {
  const keys = several && place.layout !== "workspaces";
  const body = place.kind === "local" ? { local: {} } : { s3: { bucket: place.bucket, ...(keys ? {} : { key: stateKey(place.prefix, root) }), region: place.region, ...(place.lockfile ? { use_lockfile: true } : {}) } };
  return `"backend": ${JSON.stringify(body, null, 2)}`;
}

/** The folder's `cloud` block, in the first `.tf` file that has one. */
/**
 * The backend a folder's code names, in a few words for the line that says it
 * may still hold a state: a cloud block or a backend "remote" names its
 * hostname (terraform's default, app.terraform.io, when it names none) and
 * its organisation; another backend names its type and what identifies its
 * state (s3://bucket/key, gs://bucket/prefix, or the type with its settings).
 * "" when the code names no backend.
 */
export function oldBackendHost(dir: string): string {
  const keyed = (type: string, st: Record<string, string>): string => {
    if (type === "s3" && st.bucket) return `s3://${st.bucket}/${st.key ?? ""}`;
    if (type === "gcs" && st.bucket) return `gs://${st.bucket}/${st.prefix ?? ""}`;
    if (type === "azurerm" && st.storage_account_name) return `azurerm ${[st.storage_account_name, st.container_name, st.key].filter(Boolean).join("/")}`;
    const shown = Object.entries(st).filter(([k]) => !/token|secret|password|access_key|credentials/i.test(k));
    return `the ${type} backend${shown.length ? ` (${shown.map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}`;
  };
  for (const path of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const c = cloudBlockIn(src);
    const r = /^\s*backend\s+"remote"\s*\{/m.exec(src);
    const body = c ? src.slice(c.start, c.end) : r ? src.slice(r.index, Math.max(r.index, closingBrace(src, r.index + r[0].length - 1)) + 1) : "";
    if (body) {
      const host = /^\s*hostname\s*=\s*"([^"]+)"/m.exec(body)?.[1] || "app.terraform.io";
      const org = /^\s*organization\s*=\s*"([^"]+)"/m.exec(body)?.[1];
      return org ? `${host} (organisation ${org})` : host;
    }
    const b = backendBlockIn(src);
    if (b && b.type !== "local") return keyed(b.type, b.settings);
  }
  return "";
}

export function findCloudBlock(dir: string): CloudBlock | undefined {
  for (const path of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const b = cloudBlockIn(src);
    if (b) return { file: path.slice(dir.length + 1), ...b };
  }
  return undefined;
}

/**
 * Where the state will live. `lockfile` writes `use_lockfile = true` (S3's
 * own locking, terraform 1.10 and later). `layout` is for a folder deployed
 * more than once: "keys" gives each deployment its own key, passed to
 * `terraform init` with -backend-config so the block names none; "workspaces"
 * keeps one key and terraform's workspaces put each deployment under it.
 */
export type StatePlace = { kind: "s3"; bucket: string; prefix: string; region: string; lockfile?: boolean; layout?: "keys" | "workspaces" } | { kind: "local"; layout?: "keys" | "workspaces" };

/**
 * The state key for a folder: `<prefix>/<folder>/terraform.tfstate`, the
 * folder `.` as the prefix alone. A deployment's is
 * `<prefix>/<folder>/terraform.<deployment>.tfstate`, as its local file is
 * named: a folder's key always ends in `/terraform.tfstate`, so no
 * deployment's key is ever another folder's.
 */
export function stateKey(prefix: string, root: string, deployment = ""): string {
  const parts = [prefix.replace(/^\/+|\/+$/g, ""), root === "." ? "" : root.replace(/^\/+|\/+$/g, "")].filter(Boolean);
  return [...parts, deployment ? `terraform.${deployment}.tfstate` : "terraform.tfstate"].join("/");
}

/** The local state path for a deployment with its own file; "" for the default terraform.tfstate. */
export function localStatePath(deployment = ""): string {
  return deployment ? `terraform.${deployment}.tfstate` : "";
}

/** The backend block that takes the cloud block's place, at its indent. `several`: the folder has deployments with a key each, given at init. */
export function backendBlock(place: StatePlace, root: string, indent: string, several = false): string {
  const i2 = `${indent}  `;
  const keys = several && place.layout !== "workspaces";
  if (place.kind === "local") return `${indent}backend "local" {}`;
  return [
    `${indent}backend "s3" {`,
    `${i2}bucket = "${place.bucket}"`,
    ...(keys ? [`${i2}# each deployment's key is given to terraform init with -backend-config=key=...`] : [`${i2}key    = "${stateKey(place.prefix, root)}"`]),
    `${i2}region = "${place.region}"`,
    ...(place.lockfile ? [`${i2}use_lockfile = true`] : []),
    `${indent}}`,
  ].join("\n");
}

/** Whether a terraform version supports S3's own lock file (`use_lockfile`): 1.10 and later. */
export function supportsLockfile(version: string): boolean {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return false;
  const [maj, min] = [Number(m[1]), Number(m[2])];
  return maj > 1 || (maj === 1 && min >= 10);
}

export interface BackendEdit {
  root: string;
  file: string;
  /** The guard over the file the edit was made from and the diff shown ({@link editSha}); the write is refused when either changed since. */
  sha: string;
  before: string;
  after: string;
  /** The changed lines, `- ` removed and `+ ` added. */
  diff: string[];
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * The guard an edit's confirmation carries: the file it was made from and the
 * diff shown, together. A write works the edit out again from its own inputs;
 * it goes ahead only when both are what the person read.
 */
export const editSha = (src: string, diff: readonly string[]): string => sha(`${src}\u0000${diff.join("\n")}`);

/** The edit for one folder, or why there is none. */
export function backendEdit(projectDir: string, root: string, place: StatePlace, several = false, replaceExisting = false): BackendEdit | { none: string } {
  const dir = join(projectDir, root);
  const rel = (f: string) => (root === "." ? f : `${root}/${f}`);
  const other = findBackendBlock(dir);
  // A folder already on a backend of its own: replaced only when the person says the state there is the lost one.
  const b = findCloudBlock(dir) ?? (replaceExisting ? other : undefined);
  if (!b) {
    const json = hostedJsonFile(dir);
    if (json) return { none: `${rel(json)} sends the state to the hosted platform. behold does not edit .tf.json files. In its "terraform" object, replace "cloud" with this:\n${backendJson(place, root, several)}` };
    if (other) {
      const said = ["bucket", "key", "path", "prefix", "container_name"].filter((k) => other.settings[k]).map((k) => `${k} ${other.settings[k]}`);
      return { none: `${rel(other.file)} keeps its state with backend "${other.type}"${said.length ? ` (${said.join(", ")})` : ""}.` };
    }
    return { none: `${root} has no cloud block: its state does not go to the hosted platform, so nothing needs to change here.` };
  }
  const src = readFileSync(join(dir, b.file), "utf8");
  const removed = src.slice(b.start, b.end);
  const added = backendBlock(place, root, b.indent, several);
  if (added === removed) return { none: `${rel(b.file)} already keeps its state where you chose.` };
  const after = src.slice(0, b.start) + added + src.slice(b.end);
  const diff = [...removed.split("\n").map((l) => `- ${l}`), ...added.split("\n").map((l) => `+ ${l}`)];
  return { root, file: root === "." ? b.file : `${root}/${b.file}`, sha: editSha(src, diff), before: src, after, diff };
}

/** Write the edit, if the file is still the one it was made from. */
export function applyBackendEdit(projectDir: string, root: string, place: StatePlace, fromSha: string, several = false, replaceExisting = false): { ok: true; file: string } | { ok: false; status: 409; error: string } {
  const e = backendEdit(projectDir, root, place, several, replaceExisting);
  if ("none" in e) return { ok: false, status: 409, error: e.none };
  if (e.sha !== fromSha) return { ok: false, status: 409, error: `${e.file} changed since the edit was shown. Look at the new edit and confirm it again.` };
  writeFileSync(join(projectDir, e.file), e.after);
  return { ok: true, file: e.file };
}

export interface PlanSummary {
  noChanges: boolean;
  import: number;
  add: number;
  change: number;
  destroy: number;
  /** Addresses the plan would create, replace or destroy, read off its lines. */
  creates: string[];
  destroys: string[];
  replaces: string[];
}

/** terraform plan's summary, read off its text; undefined when it printed none (it failed before planning). */
export function planSummary(text: string): PlanSummary | undefined {
  const clean = text.replace(/\u001b\[[0-9;]*m/g, "");
  const pick = (re: RegExp) => [...clean.matchAll(re)].map((m) => m[1]!);
  const creates = pick(/^\s*# (\S+) will be created$/gm);
  const destroys = pick(/^\s*# (\S+) will be destroyed$/gm);
  const replaces = pick(/^\s*# (\S+) must be replaced$/gm);
  if (/^No changes\./m.test(clean)) return { noChanges: true, import: 0, add: 0, change: 0, destroy: 0, creates, destroys, replaces };
  const m = /Plan: (?:(\d+) to import, )?(\d+) to add, (\d+) to change, (\d+) to destroy/.exec(clean);
  if (!m) return undefined;
  return { noChanges: false, import: Number(m[1] ?? 0), add: Number(m[2]), change: Number(m[3]), destroy: Number(m[4]), creates, destroys, replaces };
}

// ---------------------------------------------------------------------------
// Several deployments of one folder. A folder whose cloud block picks its
// workspaces by tags or by a name prefix was deployed more than once.
// ---------------------------------------------------------------------------

/** Whether the folder's cloud block names its workspaces by `tags` or `prefix` (several deployments), and the file. */
export function deploymentHint(dir: string): { hint: "tags" | "prefix"; file: string } | undefined {
  const b = findCloudBlock(dir);
  if (!b) return undefined;
  let src: string;
  try {
    src = readFileSync(join(dir, b.file), "utf8");
  } catch {
    return undefined;
  }
  const body = src.slice(b.start, b.end);
  if (/^\s*tags\s*=/m.test(body)) return { hint: "tags", file: b.file };
  if (/^\s*prefix\s*=/m.test(body)) return { hint: "prefix", file: b.file };
  return undefined;
}

/** The workspace name a cloud block gives, when it gives one literal name. */
export function cloudWorkspaceName(dir: string): string | undefined {
  const b = findCloudBlock(dir);
  if (!b) return undefined;
  try {
    const body = readFileSync(join(dir, b.file), "utf8").slice(b.start, b.end);
    return /^\s*name\s*=\s*"([^"$]+)"/m.exec(body)?.[1];
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Cross-folder reads: `data "terraform_remote_state"` and `data "tfe_outputs"`.
// Found the same way as the cloud block: by their opening line, matched to the
// closing brace. Nothing is evaluated.
// ---------------------------------------------------------------------------

export interface RemoteRead {
  /** terraform_estate_outputs: a read the engine serves from an estate's published outputs, listed only when asked for. */
  kind: "terraform_remote_state" | "tfe_outputs" | "terraform_estate_outputs";
  /** The data source's name: `data.terraform_remote_state.<name>`. */
  name: string;
  address: string;
  file: string;
  line: number;
  /** `remote`, `s3`, `local`, ... for terraform_remote_state; "" for tfe_outputs. */
  backend: string;
  /** The workspace it names, interpolations left as written. */
  workspace: string;
  /** For an s3 or local read: the key or path it names. */
  key: string;
  /** The outputs the folder's code reads from it, by name. */
  outputs: string[];
  /** For a terraform_estate_outputs read: the estate it names. */
  estate?: string;
}

const DATA_BLOCK = /^[ \t]*data\s+"(terraform_remote_state|tfe_outputs)"\s+"([^"]+)"\s*\{/gm;
const DATA_BLOCK_ESTATE = /^[ \t]*data\s+"(terraform_remote_state|tfe_outputs|terraform_estate_outputs)"\s+"([^"]+)"\s*\{/gm;
const lineAt = (src: string, at: number) => src.slice(0, at).split("\n").length;

/**
 * Every remote read in a folder, with the outputs the folder's code reads from
 * each. With `estateOutputs`, the folder's reads of an estate's published
 * outputs (`data "terraform_estate_outputs"`) too, each with the estate it names.
 */
export function remoteReads(dir: string, estateOutputs = false): RemoteRead[] {
  const BLOCK = estateOutputs ? DATA_BLOCK_ESTATE : DATA_BLOCK;
  const out: RemoteRead[] = [];
  const texts: string[] = [];
  for (const path of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    texts.push(src);
    for (let m = BLOCK.exec(src); m; m = BLOCK.exec(src)) {
      const open = m.index + m[0].length - 1;
      const close = closingBrace(src, open);
      if (close < 0) continue;
      const body = src.slice(open + 1, close);
      const kind = m[1] as RemoteRead["kind"];
      const ws = kind === "tfe_outputs" ? /^\s*workspace\s*=\s*"([^"]*)"/m.exec(body)?.[1] : /workspaces\s*=?\s*\{[^}]*?\bname\s*=\s*"([^"]*)"/s.exec(body)?.[1];
      out.push({
        kind,
        name: m[2]!,
        address: `data.${kind}.${m[2]}`,
        file: path.slice(dir.length + 1),
        line: lineAt(src, m.index + (m[0].length - m[0].trimStart().length)),
        backend: kind === "tfe_outputs" ? "" : (/^\s*backend\s*=\s*"([^"]+)"/m.exec(body)?.[1] ?? ""),
        workspace: ws ?? "",
        key: kind === "terraform_estate_outputs" ? "" : (/\b(?:key|path)\s*=\s*"([^"]*)"/.exec(body)?.[1] ?? ""),
        outputs: [],
        ...(kind === "terraform_estate_outputs" ? { estate: /^\s*estate\s*=\s*"([^"]*)"/m.exec(body)?.[1] ?? "" } : {}),
      });
    }
    BLOCK.lastIndex = 0;
  }
  const all = texts.join("\n");
  for (const r of out) {
    const field = r.kind === "tfe_outputs" ? "(?:nonsensitive_)?values" : r.kind === "terraform_estate_outputs" ? "values" : "outputs";
    const base = `data\\.${r.kind}\\.${r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.${field}`;
    const names = new Set<string>();
    for (const m of all.matchAll(new RegExp(`${base}\\.([A-Za-z_][A-Za-z0-9_-]*)`, "g"))) names.add(m[1]!);
    for (const m of all.matchAll(new RegExp(`${base}\\[\\s*"([^"]+)"\\s*\\]`, "g"))) names.add(m[1]!);
    // A local that holds the whole outputs object: `network = data.terraform_remote_state.network.outputs`.
    for (const m of all.matchAll(new RegExp(`^\\s*([A-Za-z_][A-Za-z0-9_-]*)\\s*=\\s*${base}\\s*$`, "gm"))) {
      for (const n of all.matchAll(new RegExp(`\\blocal\\.${m[1]}\\.([A-Za-z_][A-Za-z0-9_-]*)`, "g"))) names.add(n[1]!);
    }
    r.outputs = [...names].sort();
  }
  return out;
}

/** A folder as a read can name it: its path, and the workspace or state key it kept its state under before. */
export interface ReadTarget {
  dir: string;
  workspace?: string;
  key?: string;
}

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The folders a read may name, among `roots`, best first. A read names a folder
 * by the workspace or key that folder kept its state under before: a literal
 * workspace or key matches one folder's own; a workspace with interpolations
 * matches every folder whose workspace fits its pattern. Only when no folder's
 * own identity fits does the folder's name count. Several fits are narrowed by
 * the reading folder: the fit whose varying part its own workspace carries,
 * then the fits nearest it in the tree. More than one left is for the person.
 */
export function upstreamCandidates(read: Pick<RemoteRead, "name" | "workspace" | "key">, roots: readonly ReadTarget[], self: string): string[] {
  const others = roots.filter((r) => r.dir !== self);
  const me = roots.find((r) => r.dir === self);
  const base = (d: string) => d.split("/").pop() ?? d;
  let fits: { dir: string; part: string }[] = [];
  if (read.workspace) {
    const parts = read.workspace.split(/\$\{[^}]*\}/);
    const pattern = new RegExp(`^${parts.map(escapeRe).join("(.+?)")}$`);
    fits = others.flatMap((r) => {
      const m = r.workspace ? pattern.exec(r.workspace) : null;
      return m ? [{ dir: r.dir, part: m.slice(1).join("-") }] : [];
    });
    if (!fits.length) {
      const literal = read.workspace.replace(/\$\{[^}]*\}/g, "").replace(/^[-_]+|[-_]+$/g, "");
      fits = others.filter((r) => base(r.dir) === literal || (r.workspace && r.workspace.replace(/[-_](dev|stage|staging|prod|production|test)$/, "") === literal)).map((r) => ({ dir: r.dir, part: "" }));
    }
  }
  if (!fits.length && read.key) {
    fits = others.filter((r) => r.key && r.key === read.key).map((r) => ({ dir: r.dir, part: "" }));
    if (!fits.length) fits = others.filter((r) => read.key.split("/").includes(base(r.dir))).map((r) => ({ dir: r.dir, part: "" }));
  }
  if (!fits.length) fits = others.filter((r) => base(r.dir) === read.name).map((r) => ({ dir: r.dir, part: "" }));
  if (fits.length < 2) return fits.map((f) => f.dir);
  // The reading folder's own workspace carries the varying part: app-prod reads network-prod.
  const mine = me?.workspace ? fits.filter((f) => f.part && me.workspace!.split(/[-_/]/).includes(f.part)) : [];
  if (mine.length === 1) return [mine[0]!.dir];
  const pool = mine.length ? mine : fits;
  // Then the fits nearest the reading folder: the most leading path segments in common.
  const shared = (d: string) => {
    const a = d.split("/");
    const b = self.split("/");
    let n = 0;
    while (n < a.length - 1 && n < b.length && a[n] === b[n]) n++;
    return n;
  };
  const best = Math.max(...pool.map((f) => shared(f.dir)));
  const near = pool.filter((f) => shared(f.dir) === best);
  return (near.length === 1 ? near : pool).map((f) => f.dir);
}

/** The folder a read names, among `roots`: the one fit of upstreamCandidates. "" when none fits, or several do and the person chooses. */
export function upstreamOf(read: Pick<RemoteRead, "name" | "workspace" | "key">, roots: readonly ReadTarget[], self: string): string {
  const c = upstreamCandidates(read, roots, self);
  return c.length === 1 ? c[0]! : "";
}

/**
 * The folders in an order where each comes after every folder it reads:
 * folders that read nothing first, then the ones that read only those, and
 * so on; found order within each tier. A cycle keeps the rest in found order.
 * web/cold-start-steps.js has the same order for the guide.
 */
export function folderOrder(dirs: readonly string[], waits: Record<string, readonly string[]>): string[] {
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (d: string): number => {
    const known = depth.get(d);
    if (known !== undefined) return known;
    if (visiting.has(d)) return 0;
    visiting.add(d);
    let n = 0;
    for (const u of waits[d] ?? []) if (u !== d && dirs.includes(u)) n = Math.max(n, visit(u) + 1);
    visiting.delete(d);
    depth.set(d, n);
    return n;
  };
  for (const d of dirs) visit(d);
  return dirs
    .map((d, i) => [d, i] as const)
    .sort((a, b) => depth.get(a[0])! - depth.get(b[0])! || a[1] - b[1])
    .map(([d]) => d);
}

/** The backend and config that point a read at the state an upstream folder now keeps. */
export function remoteStateBody(place: StatePlace, upstream: string, indent: string, reader: string, deployment = ""): string {
  const i2 = `${indent}  `;
  if (place.kind === "local") {
    const up = upstream === "." ? [] : upstream.split("/");
    const from = reader === "." ? [] : reader.split("/");
    const rel = [...from.map(() => ".."), ...up, "terraform.tfstate"].join("/");
    return [`${indent}backend = "local"`, "", `${indent}config = {`, `${i2}path = "${rel}"`, `${indent}}`].join("\n");
  }
  return [`${indent}backend = "s3"`, "", `${indent}config = {`, `${i2}bucket = "${place.bucket}"`, `${i2}key    = "${stateKey(place.prefix, upstream, deployment)}"`, `${i2}region = "${place.region}"`, `${indent}}`].join("\n");
}

/**
 * The edit that points one `terraform_remote_state` read at the state its
 * upstream folder now keeps: inside that one data block, its `backend`
 * attribute and its `config` (and a `workspace` attribute, which the new
 * state does not use) give way to the new backend and config. Everything else
 * in the block and the file stays as it is.
 */
export function remoteStateEdit(projectDir: string, root: string, name: string, place: StatePlace, upstream: string, deployment = ""): BackendEdit | { none: string } {
  const dir = join(projectDir, root);
  for (const path of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    const re = new RegExp(`^[ \\t]*data\\s+"terraform_remote_state"\\s+"${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*\\{`, "m");
    const m = re.exec(src);
    if (!m) continue;
    const open = m.index + m[0].length - 1;
    const close = closingBrace(src, open);
    if (close < 0) return { none: `the block of data.terraform_remote_state.${name} does not close` };
    const body = src.slice(open + 1, close);
    const backend = /^([ \t]*)backend\s*=\s*"[^"]*"[ \t]*\n?/m.exec(body);
    const config = /^([ \t]*)config\s*=\s*\{/m.exec(body);
    if (!backend || !config) return { none: `data.terraform_remote_state.${name} has no backend and config to change by text; change it by hand` };
    const cOpen = config.index + config[0].length - 1;
    const cClose = closingBrace(body, cOpen);
    if (cClose < 0) return { none: `the config of data.terraform_remote_state.${name} does not close` };
    const indent = backend[1] ?? "  ";
    // The new backend and config go where the backend line was; the old config (and its line end) goes.
    const cEnd = body[cClose + 1] === "\n" ? cClose + 2 : cClose + 1;
    const spans = [
      { from: backend.index, to: backend.index + backend[0].length, put: `${remoteStateBody(place, upstream, indent, root, deployment)}\n` },
      { from: config.index, to: cEnd, put: "" },
    ].sort((x, y) => y.from - x.from);
    let newBody = body;
    for (const sp of spans) newBody = newBody.slice(0, sp.from) + sp.put + newBody.slice(sp.to);
    newBody = newBody.replace(/^[ \t]*workspace\s*=\s*"[^"]*"[ \t]*\n/m, "").replace(/\n{3,}/g, "\n\n").replace(/\n[ \t]*\n([ \t]*)$/, "\n$1");
    const after = src.slice(0, open + 1) + newBody + src.slice(close);
    const file = path.slice(dir.length + 1);
    const diff = lineDiff(src.slice(open + 1, close), newBody);
    return { root, file: root === "." ? file : `${root}/${file}`, sha: editSha(src, diff), before: src, after, diff };
  }
  return { none: `${root} has no data.terraform_remote_state.${name}` };
}

/** Write a read's edit, if the file is still the one it was made from. */
export function applyRemoteStateEdit(projectDir: string, root: string, name: string, place: StatePlace, upstream: string, fromSha: string, deployment = ""): { ok: true; file: string } | { ok: false; status: 409; error: string } {
  const e = remoteStateEdit(projectDir, root, name, place, upstream, deployment);
  if ("none" in e) return { ok: false, status: 409, error: e.none };
  if (e.sha !== fromSha) return { ok: false, status: 409, error: `${e.file} changed since the edit was shown. Look at the new edit and confirm it again.` };
  writeFileSync(join(projectDir, e.file), e.after);
  return { ok: true, file: e.file };
}

/** The lines that differ between two texts: the common head and tail kept out, `- ` removed and `+ ` added. */
export function lineDiff(before: string, after: string): string[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return [...a.slice(head, a.length - tail).map((l) => `- ${l}`), ...b.slice(head, b.length - tail).map((l) => `+ ${l}`)];
}

// ---------------------------------------------------------------------------
// Reading a saved plan (`terraform show -json <plan>`): what it would do to
// each resource, the attributes an in-place change touches, and the values
// that lived only in the lost state.
// ---------------------------------------------------------------------------

/**
 * The providers whose resources hold a value that existed only in the state:
 * a fresh one is made on create, and flows into whatever uses it. A data
 * list, read by provider source address; `imports` names the types that take
 * an import id and what the id is. Add a provider here, nowhere else.
 */
type ValueProvider = { source: string; prefix: string; imports: Record<string, string>; hints?: Record<string, string> };
export const VALUE_PROVIDERS: readonly ValueProvider[] = Object.freeze<ValueProvider[]>([
  {
    source: "registry.terraform.io/hashicorp/random",
    prefix: "random_",
    imports: {
      random_password: "the password itself",
      random_string: "the string itself",
      random_id: "the id's base64url value (b64_url)",
      random_integer: "the value, min and max, as value,min,max",
      random_uuid: "the uuid itself",
    },
    hints: {
      random_password: "An import sets special, upper, lower and numeric to true. If the code sets one of them to false, the plan replaces the value. Add that argument to the block's lifecycle ignore_changes, then plan again.",
      random_string: "An import sets special, upper, lower and numeric to true. If the code sets one of them to false, the plan replaces the value. Add that argument to the block's lifecycle ignore_changes, then plan again.",
      random_id: "A name built from it shows its hex value. This line turns the hex into the import id: printf '%s' <hex> | xxd -r -p | base64 | tr '+/' '-_' | tr -d '='",
    },
  },
  { source: "registry.terraform.io/hashicorp/tls", prefix: "tls_", imports: {} },
  { source: "registry.terraform.io/hashicorp/time", prefix: "time_", imports: { time_static: "the time, in RFC 3339", time_offset: "the base time and offsets, as the provider's import documentation says", time_rotating: "the base time and the rotation, as the provider's import documentation says" } },
  { source: "registry.terraform.io/hashicorp/null", prefix: "null_", imports: {} },
  { source: "terraform.io/builtin/terraform", prefix: "terraform_data", imports: {} },
]);

/** The value provider a resource belongs to, by its provider source (else its type's prefix). */
export function valueProvider(type: string, provider = ""): (typeof VALUE_PROVIDERS)[number] | undefined {
  const p = provider.replace(/^provider\[?"?|"?\]?$/g, "");
  return VALUE_PROVIDERS.find((v) => (p && (p === v.source || p.endsWith(`/${v.source.split("/").slice(1).join("/")}`))) || (!p && type.startsWith(v.prefix)));
}

export interface PlanChange {
  address: string;
  type: string;
  /** create, update, delete, replace, import (an import with nothing else), read, no-op. */
  action: string;
  importing: boolean;
  /** For an update or replace: the attribute names that change. */
  attrs: string[];
  /** For an import that also updates: the changed attributes the import read no value for (null before). The cloud held nothing for them. */
  unread?: string[];
  /**
   * For an update: changed attributes whose new value the plan already shows
   * live, each with the attribute that shows it. A provider's `effective_*`
   * attribute reads back what the cloud holds; when it is unchanged and equals
   * the new value, the update writes only the state.
   */
  liveEqual?: Record<string, string>;
  /** The live object's own name or id, as the plan read it before the change, when it has one. */
  id?: string;
  /** For an update: the sensitive attributes the apply sets, as the plan marks them. A secret overwritten in place. */
  sensitive?: string[];
  /** Changed attributes that only go unknown: computed, set by the provider after the apply. */
  unknownOnly?: string[];
  /** Of {@link sensitive}: those whose planned value is wholly unknown until the apply. The provider decides it; the plan shows no new value. */
  sensitiveUnknown?: string[];
  /** For each of {@link sensitive}: what its expression in the code refers to (`var.x`, `random_password.p.result`). */
  sensitiveRefs?: Record<string, string[]>;
  /**
   * For an update: changed attributes, none of them sensitive or unknown after,
   * whose code value refers only to resources this same plan imports. The
   * planned value is known and is the code's; the difference is how the
   * import's read reports it.
   */
  refsImported?: string[];
  /** Of {@link sensitive}: those with a secret part the import's read has no value for (null or absent before, set after). The state cannot hold it from the read. */
  unheld?: string[];
  /** For an update: each changed attribute's old and new value, as {@link planValues} reads them. */
  values?: PlanValues;
  /** For an update with no changed value: the top-level attributes whose sensitivity mark alone differs. terraform records it in state and calls no provider. */
  marksOnly?: string[];
}

export interface GeneratedValue {
  address: string;
  type: string;
  provider: string;
  /** What the provider takes as its import id, when it takes one. */
  importId: string;
  /** How to get that id from what the cloud shows, when there is a way. */
  importHint?: string;
  /** The resources whose configuration refers to it, and what the plan does to each. */
  consumers: { address: string; action: string; attrs: string[]; id?: string }[];
}

/** A replace of an object the plan also imports: the arguments that force it, and what the import read of each plain one. */
export interface ImportReplace {
  address: string;
  type: string;
  attrs: string[];
  generated: boolean;
  knockOn?: boolean;
  /** The plan names the arguments that force the replace (its replace_paths): attrs are those. */
  forced?: boolean;
  /** A forcing argument that is a top-level string, number or bool, marked sensitive nowhere: the value the import read. */
  read?: Record<string, string | number | boolean>;
  /** A forcing argument is marked sensitive: no value of it is shown or written. */
  sensitive?: boolean;
  /** Each forcing path in full, as the plan's replace_paths gives it, as planPathKey keys it: what the engine's proof is matched by. */
  forcingPaths?: string[];
}

/** A plan path (an entry of replace_paths) as the engine names it: attribute names, map keys and indexes kept, and a set element's step (its whole value) null, so the key holds no value. */
export function planPathKey(steps: unknown): string {
  return JSON.stringify((Array.isArray(steps) ? steps : []).map((x) => (typeof x === "string" || typeof x === "number" ? x : null)));
}

export interface PlanRead {
  changes: PlanChange[];
  creates: string[];
  updates: { address: string; attrs: string[]; unknownOnly?: string[]; unread?: string[]; liveEqual?: Record<string, string>; sensitive?: string[]; sensitiveUnknown?: string[]; sensitiveRefs?: Record<string, string[]>; unheld?: string[]; refsImported?: string[]; values?: PlanValues; marksOnly?: string[] }[];
  deletes: string[];
  replaces: string[];
  /** Replaces of an object the plan also imports: the import set these arguments otherwise than the code. */
  importReplaces: ImportReplace[];
  /** Each resource the plan adds, with the resources being updated or replaced whose code refers to it. Absent when none refers to any. */
  addReaders?: Record<string, string[]>;
  imports: number;
  generated: GeneratedValue[];
  /** Generated values (a random_password and its kind) this plan imports: an import carries whatever id it was given. */
  importedValues: string[];
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function changedAttrs(before: unknown, after: unknown, unknown: unknown): string[] {
  const b = isRec(before) ? before : {};
  const a = isRec(after) ? after : {};
  const u = isRec(unknown) ? unknown : {};
  const keys = new Set([...Object.keys(b), ...Object.keys(a), ...Object.keys(u)]);
  return [...keys].filter((k) => k !== "tags_all" && (u[k] === true || (isRec(u[k]) && Object.keys(u[k] as object).length > 0) || JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))).sort();
}

function actionOf(actions: unknown, importing: boolean): string {
  const a = Array.isArray(actions) ? actions.join(",") : "";
  if (a === "delete,create" || a === "create,delete") return "replace";
  if (a === "no-op" && importing) return "import";
  return a || "no-op";
}

/** Every reference to `target` (a configuration address, no index) in a module's resource expressions, walked to any depth. */
function refersTo(expr: unknown, target: string): boolean {
  if (Array.isArray(expr)) return expr.some((e) => refersTo(e, target));
  if (!isRec(expr)) return false;
  if (Array.isArray(expr.references) && expr.references.some((r) => typeof r === "string" && (r === target || r.startsWith(`${target}.`) || r.startsWith(`${target}[`)))) return true;
  return Object.values(expr).some((v) => refersTo(v, target));
}

const configAddress = (address: string) => address.replace(/\[[^\]]*\]/g, "");

/** What redactPlanJson puts on a change, worked out before it masks: the sensitive attributes whose value the apply changes. */
export const SENSITIVE_CHANGED = "behold_sensitive_changed";

/** The mask redactPlanJson writes for a sensitive value. */
export const SENSITIVE_MASK = "(sensitive value)";

const marked = (mark: unknown): boolean => mark === true || (isRec(mark) && Object.values(mark).some(marked)) || (Array.isArray(mark) && mark.some(marked));

/**
 * The top-level attributes of a change that a sensitivity mark covers and
 * whose value the apply sets anew: different before and after, unknown after,
 * or masked on both sides with nothing to tell them apart (then it is taken
 * to change).
 */
export function sensitiveChanged(change: unknown): string[] {
  if (!isRec(change)) return [];
  if (Array.isArray(change[SENSITIVE_CHANGED])) return (change[SENSITIVE_CHANGED] as unknown[]).filter((x): x is string => typeof x === "string").sort();
  const b = isRec(change.before) ? change.before : {};
  const a = isRec(change.after) ? change.after : {};
  const u = isRec(change.after_unknown) ? change.after_unknown : {};
  const bs = isRec(change.before_sensitive) ? change.before_sensitive : {};
  const as = isRec(change.after_sensitive) ? change.after_sensitive : {};
  const keys = new Set([...Object.keys(bs), ...Object.keys(as)].filter((k) => marked(bs[k]) || marked(as[k])));
  return [...keys]
    .filter((k) => marked(u[k]) || JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null) || (b[k] === SENSITIVE_MASK && a[k] === SENSITIVE_MASK))
    .sort();
}

/** The top-level attributes whose sensitivity mark differs between before and after: a change of how state marks them, whatever their values. */
export function marksChanged(change: unknown): string[] {
  if (!isRec(change)) return [];
  const bs = isRec(change.before_sensitive) ? change.before_sensitive : {};
  const as = isRec(change.after_sensitive) ? change.after_sensitive : {};
  return [...new Set([...Object.keys(bs), ...Object.keys(as)])].filter((k) => JSON.stringify(bs[k] ?? false) !== JSON.stringify(as[k] ?? false) && (marked(bs[k]) || marked(as[k]))).sort();
}

/** Every reference an expression makes, walked to any depth. */
function referencesOf(expr: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(expr)) for (const e of expr) referencesOf(e, out);
  else if (isRec(expr)) {
    if (Array.isArray(expr.references)) for (const r of expr.references) if (typeof r === "string") out.add(r);
    for (const [k, v] of Object.entries(expr)) if (k !== "references") referencesOf(v, out);
  }
  return out;
}

/** Old and new value per changed attribute, as text: a short scalar only, and "(secret)" for both sides of a sensitive one. */
export type PlanValues = Record<string, { before?: string; after?: string }>;

/** The changed attributes whose new value an unchanged `effective_*` attribute already reads back from the cloud. */
export function liveEqualAttrs(ch: Record<string, unknown>, attrs: string[]): Record<string, string> {
  const b = isRec(ch.before) ? ch.before : {};
  const a = isRec(ch.after) ? ch.after : {};
  const u = isRec(ch.after_unknown) ? ch.after_unknown : {};
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  const witnesses = Object.keys(b).filter((k) => k.startsWith("effective_") && !marked(u[k]) && same(b[k], a[k]) && b[k] !== null && b[k] !== undefined);
  const out: Record<string, string> = {};
  for (const k of attrs) {
    if (marked(u[k]) || a[k] === null || a[k] === undefined) continue;
    const w = witnesses.find((x) => same(b[x], a[k]));
    if (w) out[k] = w;
  }
  return out;
}

function planValues(ch: Record<string, unknown>, attrs: string[], sensitive: string[]): PlanValues {
  const b = isRec(ch.before) ? ch.before : {};
  const a = isRec(ch.after) ? ch.after : {};
  const u = isRec(ch.after_unknown) ? ch.after_unknown : {};
  const bs = isRec(ch.before_sensitive) ? ch.before_sensitive : {};
  const as = isRec(ch.after_sensitive) ? ch.after_sensitive : {};
  const text = (v: unknown) => ((typeof v === "string" || typeof v === "number" || typeof v === "boolean") && String(v).length <= 80 && !/[\r\n]/.test(String(v)) ? String(v) : undefined);
  const out: PlanValues = {};
  for (const k of attrs) {
    if (sensitive.includes(k) || marked(bs[k]) || marked(as[k])) out[k] = { before: "(secret)", after: "(secret)" };
    else {
      const x = { ...(text(b[k]) !== undefined ? { before: text(b[k]) } : {}), ...(!marked(u[k]) && text(a[k]) !== undefined ? { after: text(a[k]) } : {}) };
      if (Object.keys(x).length) out[k] = x;
    }
  }
  return out;
}

/**
 * Whether a sensitive argument has a secret part the read before the change
 * has no value for: a part the after-mark covers, set (or unknown) after, and
 * null or absent before, at any depth (list and map elements, nested blocks).
 */
export function secretUnread(before: unknown, after: unknown, unknown: unknown, mark: unknown): boolean {
  const at = (v: unknown, k: string | number): unknown => (Array.isArray(v) ? v[k as number] : isRec(v) ? v[k as string] : undefined);
  if (mark === true) return ((after !== null && after !== undefined) || unknown === true) && (before === null || before === undefined);
  const keys: (string | number)[] = Array.isArray(mark) ? mark.map((_, i) => i) : isRec(mark) ? Object.keys(mark) : [];
  return keys.some((k) => secretUnread(at(before, k), at(after, k), unknown === true ? true : at(unknown, k), at(mark, k)));
}

/** A saved plan's JSON, read. Undefined when it is not one. */
export function readPlanJson(doc: unknown): PlanRead | undefined {
  if (!isRec(doc) || !Array.isArray(doc.resource_changes)) return undefined;
  const changes: PlanChange[] = [];
  const providerOf = new Map<string, string>();
  const forcing = new Map<string, string[]>();
  const forcingPaths = new Map<string, string[]>();
  // A replace forced only by values known after the apply follows another resource's replace: a knock-on.
  const knockOn = new Set<string>();
  // Per replace, what the import read of each forcing argument that is a plain top-level value, and whether a forcing argument is sensitive.
  const readOf = new Map<string, Record<string, string | number | boolean>>();
  const secretForcing = new Set<string>();
  for (const rc of doc.resource_changes) {
    if (!isRec(rc) || typeof rc.address !== "string" || rc.mode === "data") continue;
    const ch = isRec(rc.change) ? rc.change : {};
    const importing = isRec(ch.importing);
    const action = actionOf(ch.actions, importing);
    providerOf.set(rc.address, typeof rc.provider_name === "string" ? rc.provider_name : "");
    if (Array.isArray(ch.replace_paths)) {
      const tops = [...new Set(ch.replace_paths.map((p) => (Array.isArray(p) && typeof p[0] === "string" ? p[0] : "")).filter(Boolean))].sort();
      if (tops.length) forcing.set(rc.address, tops);
      const full = ch.replace_paths.filter((p) => Array.isArray(p) && p.length > 0).map(planPathKey);
      if (full.length) forcingPaths.set(rc.address, [...new Set(full)]);
      const unknown = isRec(ch.after_unknown) ? ch.after_unknown : {};
      if (tops.length && tops.every((t) => marked(unknown[t]))) knockOn.add(rc.address);
      const before = isRec(ch.before) ? ch.before : {};
      const bs = isRec(ch.before_sensitive) ? ch.before_sensitive : {};
      const as = isRec(ch.after_sensitive) ? ch.after_sensitive : {};
      if (tops.some((t) => marked(bs[t]) || marked(as[t]) || before[t] === SENSITIVE_MASK)) secretForcing.add(rc.address);
      const read: Record<string, string | number | boolean> = {};
      for (const p of ch.replace_paths) {
        const t = Array.isArray(p) && p.length === 1 && typeof p[0] === "string" ? p[0] : "";
        const v = t ? before[t] : undefined;
        if (t && !secretForcing.has(rc.address) && !marked(unknown[t]) && (typeof v === "string" || typeof v === "number" || typeof v === "boolean")) read[t] = v;
      }
      if (Object.keys(read).length) readOf.set(rc.address, read);
    }
    const attrs = action === "update" || action === "replace" ? changedAttrs(ch.before, ch.after, ch.after_unknown) : [];
    const before = isRec(ch.before) ? ch.before : {};
    const unread = importing && action === "update" ? attrs.filter((a) => before[a] === null || before[a] === undefined || before[a] === "") : [];
    const idv = [before.bucket, before.name, before.id].find((x) => typeof x === "string" && x);
    const sensitive = action === "update" ? sensitiveChanged(ch) : [];
    const shown = [...new Set([...attrs, ...sensitive])].sort();
    const values = action === "update" ? planValues(ch, shown, sensitive) : {};
    const liveEqual = action === "update" ? liveEqualAttrs(ch, attrs) : {};
    // Attributes that change only by going unknown: computed, set by the provider after the apply, never by the code.
    const unknownOnly = action === "update" ? attrs.filter((k) => isRec(ch.after_unknown) && marked((ch.after_unknown as Record<string, unknown>)[k]) && !sensitive.includes(k)) : [];
    const marksOnly = action === "update" && !shown.length ? marksChanged(ch) : [];
    // A secret whose planned value is wholly unknown: the provider decides it at apply, and the plan shows no new value for it.
    const sensitiveUnknown = sensitive.filter((k) => isRec(ch.after_unknown) && (ch.after_unknown as Record<string, unknown>)[k] === true);
    // A secret part the read before the change has no value for: the state cannot hold it from the import.
    const at = (v: unknown, k: string) => (isRec(v) ? v[k] : undefined);
    const unheld = sensitive.filter((k) => secretUnread(at(ch.before, k), at(ch.after, k), at(ch.after_unknown, k), at(ch.after_sensitive, k)));
    changes.push({ address: rc.address, type: typeof rc.type === "string" ? rc.type : "", action, importing, attrs: shown, ...(marksOnly.length ? { marksOnly } : {}), ...(unknownOnly.length ? { unknownOnly } : {}), ...(sensitiveUnknown.length ? { sensitiveUnknown } : {}), ...(unheld.length ? { unheld } : {}), ...(unread.length ? { unread } : {}), ...(Object.keys(liveEqual).length ? { liveEqual } : {}), ...(typeof idv === "string" ? { id: idv } : {}), ...(sensitive.length ? { sensitive } : {}), ...(Object.keys(values).length ? { values } : {}) });
  }
  // Configuration resources with their module path, to find who refers to whom.
  const configs: { address: string; expressions: unknown }[] = [];
  const walk = (mod: unknown, prefix: string) => {
    if (!isRec(mod)) return;
    for (const r of Array.isArray(mod.resources) ? mod.resources : []) if (isRec(r) && typeof r.address === "string") configs.push({ address: `${prefix}${r.address}`, expressions: r.expressions });
    if (isRec(mod.module_calls)) for (const [n, c] of Object.entries(mod.module_calls)) if (isRec(c)) walk(c.module, `${prefix}module.${n}.`);
  };
  walk(isRec(doc.configuration) ? doc.configuration.root_module : undefined, "");
  // An attribute the code sets is not computed-only, however unknown its new value is.
  for (const c of changes) {
    if (!c.unknownOnly) continue;
    const conf = configs.find((x) => x.address === configAddress(c.address));
    const ex = conf && isRec(conf.expressions) ? conf.expressions : {};
    const left = c.unknownOnly.filter((k) => !(k in ex));
    if (left.length) c.unknownOnly = left;
    else delete c.unknownOnly;
  }
  // An update's attributes whose code refers only to resources this plan imports, with the planned value known and nothing secret.
  const importedConf = new Set(changes.filter((c) => c.importing).map((c) => configAddress(c.address)));
  const rawOf = new Map(doc.resource_changes.filter(isRec).map((rc) => [String(rc.address), isRec(rc.change) ? rc.change : {}] as const));
  for (const c of changes) {
    if (c.action !== "update" || !c.attrs.length) continue;
    const conf = configs.find((x) => x.address === configAddress(c.address));
    const ex = conf && isRec(conf.expressions) ? conf.expressions : {};
    const target = configAddress(c.address);
    const local = target.replace(/^(module\.[^.]+\.)*/, "");
    const modPrefix = target.slice(0, target.length - local.length);
    const ch = rawOf.get(c.address) ?? {};
    const after = isRec(ch.after_unknown) ? ch.after_unknown : {};
    const as = isRec(ch.after_sensitive) ? ch.after_sensitive : {};
    const bs = isRec(ch.before_sensitive) ? ch.before_sensitive : {};
    const ok = c.attrs.filter((k) => {
      if ((c.sensitive ?? []).includes(k) || marked(after[k]) || marked(as[k]) || marked(bs[k])) return false;
      const refs = [...referencesOf(ex[k])];
      if (!refs.length) return false;
      // Every reference names a managed resource of this module that the plan imports.
      return refs.every((r) => !/^(var|local|data|module|each|count|path|terraform|self)\./.test(r) && [...importedConf].some((a) => a.startsWith(modPrefix) && (r === a.slice(modPrefix.length) || r.startsWith(`${a.slice(modPrefix.length)}.`) || r.startsWith(`${a.slice(modPrefix.length)}[`))));
    });
    if (ok.length) c.refsImported = ok;
  }
  // What each overwritten secret's expression refers to: a variable read back from this resource, or a generated value.
  for (const c of changes) {
    if (!c.sensitive) continue;
    const conf = configs.find((x) => x.address === configAddress(c.address));
    const ex = conf && isRec(conf.expressions) ? conf.expressions : {};
    c.sensitiveRefs = Object.fromEntries(c.sensitive.map((k) => [k, [...referencesOf(ex[k])].sort()]));
  }
  const generated: GeneratedValue[] = [];
  for (const c of changes) {
    if (c.action !== "create" && (c.action !== "replace" || c.importing)) continue;
    const vp = valueProvider(c.type, providerOf.get(c.address));
    if (!vp) continue;
    const target = configAddress(c.address);
    const local = target.replace(/^(module\.[^.]+\.)*/, "");
    const modPrefix = target.slice(0, target.length - local.length);
    const users = configs.filter((x) => x.address !== target && x.address.startsWith(modPrefix) && !x.address.slice(modPrefix.length).includes("module.") && refersTo(x.expressions, local)).map((x) => x.address);
    const consumers = changes.filter((x) => users.includes(configAddress(x.address))).map((x) => ({ address: x.address, action: x.action, attrs: x.attrs, ...(x.id ? { id: x.id } : {}) }));
    const hint = vp.hints?.[c.type];
    generated.push({ address: c.address, type: c.type, provider: vp.source, importId: vp.imports[c.type] ?? "", ...(hint ? { importHint: hint } : {}), consumers });
  }
  // Who refers to each add: an update or a replace in the same module whose code names it.
  const addReaders: Record<string, string[]> = {};
  for (const c of changes) {
    if (c.action !== "create") continue;
    const target = configAddress(c.address);
    const local = target.replace(/^(module\.[^.]+\.)*/, "");
    const modPrefix = target.slice(0, target.length - local.length);
    const users = new Set(configs.filter((x) => x.address !== target && x.address.startsWith(modPrefix) && !x.address.slice(modPrefix.length).includes("module.") && refersTo(x.expressions, local)).map((x) => x.address));
    const readers = changes.filter((x) => (x.action === "update" || x.action === "replace") && users.has(configAddress(x.address))).map((x) => x.address);
    if (readers.length) addReaders[c.address] = readers;
  }
  return {
    changes,
    creates: changes.filter((c) => c.action === "create").map((c) => c.address),
    updates: changes.filter((c) => c.action === "update").map((c) => ({ address: c.address, attrs: c.attrs, ...(c.marksOnly ? { marksOnly: c.marksOnly } : {}), ...(c.unknownOnly ? { unknownOnly: c.unknownOnly } : {}), ...(c.unread ? { unread: c.unread } : {}), ...(c.liveEqual ? { liveEqual: c.liveEqual } : {}), ...(c.sensitive ? { sensitive: c.sensitive, sensitiveRefs: c.sensitiveRefs ?? {} } : {}), ...(c.sensitiveUnknown ? { sensitiveUnknown: c.sensitiveUnknown } : {}), ...(c.unheld ? { unheld: c.unheld } : {}), ...(c.refsImported ? { refsImported: c.refsImported } : {}), ...(c.values ? { values: c.values } : {}) })),
    deletes: changes.filter((c) => c.action === "delete").map((c) => c.address),
    replaces: changes.filter((c) => c.action === "replace" && !c.importing).map((c) => c.address),
    // The attributes that force the replace (the plan's replace_paths), not every attribute the plan shows changing.
    importReplaces: changes.filter((c) => c.action === "replace" && c.importing).map((c) => ({ address: c.address, type: c.type, attrs: forcing.get(c.address) ?? c.attrs, generated: !!valueProvider(c.type, providerOf.get(c.address)), ...(knockOn.has(c.address) ? { knockOn: true } : {}), ...(forcing.has(c.address) ? { forced: true } : {}), ...(readOf.has(c.address) ? { read: readOf.get(c.address) } : {}), ...(secretForcing.has(c.address) ? { sensitive: true } : {}), ...(forcingPaths.has(c.address) ? { forcingPaths: forcingPaths.get(c.address) } : {}) })),
    ...(Object.keys(addReaders).length ? { addReaders } : {}),
    imports: changes.filter((c) => c.importing).length,
    generated,
    importedValues: changes.filter((c) => c.importing && !!valueProvider(c.type, providerOf.get(c.address))).map((c) => c.address),
  };
}

/** In-place updates read off plan text, with the attribute names each `~` line names: the fallback when no saved plan could be read. */
export function updatesFromText(text: string): { address: string; attrs: string[]; sensitive?: string[] }[] {
  const clean = text.replace(/\u001b\[[0-9;]*m/g, "");
  const out: { address: string; attrs: string[]; sensitive?: string[] }[] = [];
  const re = /^\s*# (\S+) will be updated in-place$/gm;
  const heads = [...clean.matchAll(re)];
  heads.forEach((h, i) => {
    const from = h.index! + h[0].length;
    const to = i + 1 < heads.length ? heads[i + 1]!.index! : clean.indexOf("\nPlan:", from) >= 0 ? clean.indexOf("\nPlan:", from) : clean.length;
    const block = clean.slice(from, to);
    // The resource's own `~ resource "t" "n" {` line opens the block; attributes are one level in.
    const attrs = new Set<string>();
    const sensitive = new Set<string>();
    for (const m of block.matchAll(/^\s{6}[~+-]\s+("?[A-Za-z0-9_-]+"?)\s*(=|\{)(.*)$/gm)) {
      const name = m[1]!.replace(/"/g, "");
      attrs.add(name);
      // terraform prints a secret it changes as "(sensitive value)" on the line it changes.
      if (/\(sensitive( value)?\)/.test(m[3] ?? "")) sensitive.add(name);
    }
    attrs.delete("tags_all");
    out.push({ address: h[1]!, attrs: [...attrs].sort(), ...(sensitive.size ? { sensitive: [...sensitive].sort() } : {}) });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Three more edits the guide makes on a button, each shown as a diff first and
// written only from the file it was made from: the values a folder needs in
// its variables file, a resource's lifecycle ignore_changes, and a module's
// source pointed at its copy in the repository. Same regex-depth read as the
// cloud block: no HCL is parsed.
// ---------------------------------------------------------------------------

/** An edit of one file in a folder, made new or changed. */
export interface FileEdit {
  root: string;
  /** Project-relative. */
  file: string;
  /** The guard over the file the edit was made from ("" when it is new) and the diff shown ({@link editSha}). */
  sha: string;
  created: boolean;
  after: string;
  diff: string[];
}

const readOr = (path: string): string | undefined => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
};

const relOf = (root: string, f: string) => (root === "." ? f : `${root}/${f}`);

const HCL_ESCAPES: Record<string, string> = { "\\": "\\\\", '"': '\\"', "\n": "\\n", "\r": "\\r", "\t": "\\t" };

/** A text as an HCL quoted string, `${` and `%{` escaped so it stays text. */
function hclString(v: string): string {
  const body = v.replace(/[\\"\n\r\t\u0000-\u001f\u007f]/g, (c) => HCL_ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return `"${body.replace(/([$%])\{/g, (_m, s: string) => `${s}${s}{`)}"`;
}

/**
 * A typed value as HCL for a variable of `type` (its declared type's keyword:
 * string, number, bool, list, map, ...; undefined when none is declared). A
 * number or bool is written bare only for a variable of that type, a list or
 * object as typed for any type but string; everything else is a quoted string.
 */
export function hclValue(v: string, type?: string): string {
  const t = v.trim();
  if (type === "string") return hclString(v);
  if (type === "number") return /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t) ? t : hclString(v);
  if (type === "bool") return t === "true" || t === "false" ? t : hclString(v);
  if (/^\[[\s\S]*\]$/.test(t) || /^\{[\s\S]*\}$/.test(t)) return t;
  return hclString(v);
}

/** The keyword of each declared variable's type in a folder: `string`, `number`, `list`, ...; absent when none is declared. */
function variableTypes(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of blocksOf(dir, "variable")) {
    const t = /^[ \t]*type\s*=\s*([A-Za-z]+)/m.exec(b.body)?.[1];
    if (b.labels[0] && t) out[b.labels[0]] = t;
  }
  return out;
}

/** The mask a secret value shows as in a diff. */
export const MASK = '"********"';

/**
 * The edit that puts `values` into a variables file in the folder: a line
 * `name = value` replaced where the file has one, else added at the end.
 * `masked` names the values the diff shows as {@link MASK}.
 */
export function valuesEdit(projectDir: string, root: string, file: string, values: Readonly<Record<string, string>>, masked: ReadonlySet<string> = new Set()): FileEdit {
  const path = join(projectDir, root, file);
  const had = readOr(path);
  const before = had ?? "";
  let after = before;
  let shown = before;
  const types = variableTypes(join(projectDir, root));
  for (const [name, value] of Object.entries(values)) {
    const line = `${name} = ${hclValue(value, types[name])}`;
    const show = `${name} = ${masked.has(name) ? MASK : hclValue(value, types[name])}`;
    const re = new RegExp(`^[ \\t]*${name.replace(/-/g, "\\-")}[ \\t]*=.*$`, "m");
    if (re.test(after)) {
      after = after.replace(re, () => line);
      shown = shown.replace(re, () => show);
    } else {
      const lead = after && !after.endsWith("\n") ? "\n" : "";
      after = `${after}${lead}${line}\n`;
      shown = `${shown}${lead}${show}\n`;
    }
  }
  const diff = lineDiff(maskAll(before, masked), shown);
  return { root, file: relOf(root, file), sha: editSha(before, diff), created: had === undefined, after, diff };
}

function maskAll(text: string, masked: ReadonlySet<string>): string {
  let out = text;
  for (const name of masked) out = out.replace(new RegExp(`^([ \\t]*${name.replace(/-/g, "\\-")}[ \\t]*=).*$`, "gm"), `$1 ${MASK}`);
  return out;
}

/** A resource's block in the folder's own files: `type.name`, an index or key dropped. A module call's block for `module.name`. */
export function resourceBlock(dir: string, address: string): { file: string; src: string; start: number; open: number; close: number } | undefined {
  const mod = /^module\.([A-Za-z0-9_-]+)(\[.*\])?$/.exec(address);
  if (mod) return blockIn(dir, new RegExp(`^[ \\t]*module\\s+"${mod[1]}"\\s*\\{`, "gm"));
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)(\[.*\])?$/.exec(address);
  if (!m) return undefined;
  return blockIn(dir, new RegExp(`^[ \\t]*resource\\s+"${m[1]}"\\s+"${m[2]}"\\s*\\{`, "gm"));
}

/**
 * The module calls of a folder, as `module.name`, each with the blocks that
 * read it: resource blocks by address, and outputs, other module calls and
 * data blocks by file and line, as outsideResources gives them.
 */
export function moduleCalls(dir: string): Array<{ address: string; file: string; line: number; referencedBy: string[] }> {
  const calls = blocksOf(dir, "module").filter((b) => b.labels.length >= 1);
  const resources = blocksOf(dir, "resource").filter((b) => b.labels.length >= 2);
  return calls.map((c) => {
    const address = `module.${c.labels[0]}`;
    const re = new RegExp(`(^|[^A-Za-z0-9_.])${address.replace(/\./g, "\\.")}(?![A-Za-z0-9_-])`);
    const referencedBy = [
      ...resources.filter((b) => re.test(b.body)).map((b) => `${b.labels[0]}.${b.labels[1]}`),
      ...[...blocksOf(dir, "output"), ...calls.filter((x) => x !== c), ...blocksOf(dir, "data")].filter((b) => re.test(b.body)).map((b) => `${b.file}:${b.line}`),
    ];
    return { address, file: c.file, line: c.line, referencedBy };
  });
}

/**
 * Every local module a folder calls, transitively, as absolute folders: a
 * module block whose `source` starts with `./` or `../`, resolved from the
 * calling file's folder. A module outside the repository is listed too; the
 * caller only reads it. The folder itself is never in the list.
 */
export function localModuleDirs(dir: string): string[] {
  const top = resolve(dir);
  const seen = new Set<string>([top]);
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const b of blocksOf(d, "module")) {
      const m = /^[ \t]*source\s*=\s*"(\.\.?\/[^"]*)"/m.exec(b.body);
      if (!m) continue;
      const to = resolve(d, dirname(b.file), m[1]!);
      if (seen.has(to)) continue;
      seen.add(to);
      out.push(to);
      walk(to);
    }
  };
  walk(top);
  return out;
}

/**
 * The module call instance a resource of a module belongs to, as the code
 * names it: `module.name` or `module.name["key"]`. Undefined for a resource
 * of the folder's own code.
 */
export function moduleInstanceOf(address: string): string | undefined {
  const m = /^module\.[A-Za-z0-9_-]+(\[(?:"(?:[^"\\]|\\.)*"|\d+)\])?(?=\.)/.exec(address);
  return m ? m[0] : undefined;
}

/** The first block whose head `re` (global, multiline, from the line's start) matches in code, not in a string, heredoc or comment. `start` is its line's start. */
function blockIn(dir: string, re: RegExp): { file: string; src: string; start: number; open: number; close: number } | undefined {
  for (const path of tfFiles(dir)) {
    const src = readOr(path);
    if (src === undefined) continue;
    const k = codeMask(src);
    for (const hit of src.matchAll(re)) {
      const word = hit.index! + /^\s*/.exec(hit[0])![0].length;
      if (k[word] !== src[word]) continue;
      const open = hit.index! + hit[0].length - 1;
      const close = braceIn(k, open);
      if (close < 0) return undefined;
      return { file: path.slice(dir.length + 1), src, start: src.lastIndexOf("\n", word - 1) + 1, open, close };
    }
  }
  return undefined;
}

/** A resource's lifecycle block, its ignore_changes argument and that argument's list, read from the file. */
function ignoreParts(src: string, open: number) {
  const k = codeMask(src);
  const close = braceIn(k, open);
  const lc = close < 0 ? undefined : childrenOf(k, open, close).find((c) => c.block && c.name === "lifecycle");
  const lcClose = lc ? lc.end - 1 : -1;
  const ic = lc ? childrenOf(k, lc.at, lcClose).find((c) => !c.block && c.name === "ignore_changes") : undefined;
  const list = ic ? listAt(k, ic.at) : undefined;
  return { k, close, lc, lcClose, ic, list, text: (x: { start: number; end: number }) => src.slice(x.start, x.end).replace(/^"(.*)"$/, "$1") };
}

/**
 * A reference ignore_changes takes: an argument name, then attribute names,
 * list indexes and quoted map keys (`access_config[0].enabled`,
 * `tags["Name"]`).
 */
const IGNORE_REF = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*|\[\d+\]|\["(?:[^"\\,]|\\.)*"\])*$/;

/**
 * The edit that adds `attrs` to a resource's lifecycle ignore_changes: into
 * the list where the block has one, a new line where its lifecycle block has
 * none, else a new lifecycle block at the end of the resource. A resource in a
 * module, or one that ignores all changes already, gets no edit and says why.
 */
export function ignoreChangesEdit(projectDir: string, root: string, address: string, attrs: readonly string[]): FileEdit | { none: string } {
  if (address.startsWith("module.")) return { none: `${address} is declared in a module. An edit there changes every use of the module, so the guide leaves it to you.` };
  const names = [...new Set(attrs.filter((a) => IGNORE_REF.test(a)))];
  if (!names.length) return { none: "No argument to leave out." };
  const dir = join(projectDir, root);
  const b = resourceBlock(dir, address);
  if (!b) return { none: `behold did not find the block of ${address} in ${root}.` };
  const src = b.src;
  const eol = eolOf(src);
  const outer = indentAt(src, b.start);
  const inner = `${outer}  `;
  const p = ignoreParts(src, b.open);
  const { k } = p;
  const line = (ind: string) => `${ind}ignore_changes = [${names.join(", ")}]`;
  let after: string;
  if (p.lc && p.ic) {
    if (src.slice(p.ic.at, p.ic.end).trim() === "all") return { none: `${address} ignores every change already.` };
    if (!p.list) return { none: `behold could not read the ignore_changes list of ${address}.` };
    const have = new Set(p.list.items.map(p.text));
    // An argument the list ignores already covers every reference inside it.
    const add = names.filter((n) => ![...have].some((h) => n === h || n.startsWith(`${h}.`) || n.startsWith(`${h}[`)));
    if (!add.length) return { none: `${address} leaves ${names.join(", ")} out already.` };
    const last = p.list.items[p.list.items.length - 1];
    if (!last) after = src.slice(0, p.list.open + 1) + add.join(", ") + src.slice(p.list.open + 1);
    else {
      // Each new element goes after the last one with its own comma, so the undo takes exactly that back out.
      const sep = k.slice(p.list.open, p.list.close).includes("\n") ? `,${eol}${indentAt(src, last.start)}` : ", ";
      after = src.slice(0, last.end) + add.map((a) => `${sep}${a}`).join("") + src.slice(last.end);
    }
  } else if (p.lc) {
    const lcIndent = indentAt(src, p.lc.start);
    if (onLines(k, p.lc.at, p.lcClose)) after = `${src.slice(0, p.lc.at + 1)}${eol}${line(`${lcIndent}  `)}${src.slice(p.lc.at + 1)}`;
    else {
      // A one-line block holds one argument at most: it gets its own lines.
      const body = src.slice(p.lc.at + 1, p.lcClose).trim();
      after = `${src.slice(0, p.lc.at + 1)}${eol}${line(`${lcIndent}  `)}${eol}${body ? `${lcIndent}  ${body}${eol}` : ""}${lcIndent}${src.slice(p.lcClose)}`;
    }
  } else {
    const block = `${inner}lifecycle {${eol}${line(`${inner}  `)}${eol}${inner}}`;
    if (onLines(k, b.open, b.close)) {
      const at = prevSig(k, b.close) + 1;
      after = `${src.slice(0, at)}${eol}${at === b.open + 1 ? "" : eol}${block}${src.slice(at)}`;
    } else {
      const body = src.slice(b.open + 1, b.close).trim();
      after = `${src.slice(0, b.open + 1)}${eol}${body ? `${inner}${body}${eol}${eol}` : ""}${block}${eol}${outer}${src.slice(b.close)}`;
    }
  }
  return fileEditOf(root, b.file, src, after);
}

/**
 * The edit that sets one argument of a resource to `value`, the value an
 * import read: the argument's literal in the resource's block (a quoted text
 * with no template, a number, true or false) becomes that value. An argument
 * the block gives by an expression, or does not set, gets no edit and says
 * why; so does a resource in a module.
 */
export function argumentValueEdit(projectDir: string, root: string, address: string, attr: string, value: string | number | boolean): FileEdit | { none: string } {
  if (address.startsWith("module.")) return { none: `${address} is declared in a module. An edit there changes every use of the module, so the guide leaves it to you.` };
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(attr)) return { none: "No argument to set." };
  if (typeof value === "number" && !Number.isFinite(value)) return { none: `The value of ${attr} is not a plain number.` };
  const dir = join(projectDir, root);
  const b = resourceBlock(dir, address);
  if (!b) return { none: `behold did not find the block of ${address} in ${root}.` };
  const src = b.src;
  const arg = childrenOf(codeMask(src), b.open, b.close).find((c) => !c.block && c.name === attr);
  if (!arg) return { none: `${address} leaves ${attr} to the provider in the code. Set it there yourself.` };
  const from = arg.at + /^\s*/.exec(src.slice(arg.at))![0].length;
  const now = src.slice(from, arg.end).trim();
  const literal = /^"(?:[^"\\$%]|\\.|[$%](?!\{))*"$/.test(now) || /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(now) || now === "true" || now === "false";
  if (!literal) return { none: `${address} sets ${attr} from an expression in the code. Change it there yourself.` };
  const put = typeof value === "string" ? hclString(value) : String(value);
  if (put === now) return { none: `${address} sets ${attr} to ${put} already.` };
  return fileEditOf(root, b.file, src, src.slice(0, from) + put + src.slice(from + now.length));
}

/** A module call in the folder's own files: its block, its source and version. */
function moduleBlock(dir: string, name: string): { file: string; src: string; open: number; close: number; source: string; children: Child[] } | undefined {
  const b = blockIn(dir, new RegExp(`^[ \\t]*module\\s+"${name.replace(/[^A-Za-z0-9_-]/g, "")}"\\s*\\{`, "gm"));
  if (!b) return undefined;
  const children = childrenOf(codeMask(b.src), b.open, b.close);
  const s = children.find((c) => !c.block && c.name === "source");
  const source = s ? (/^"([^"]*)"$/.exec(b.src.slice(s.at, s.end).trim())?.[1] ?? "") : "";
  return { ...b, source, children };
}

/** The folder in the module a source names after `//` (`ns/name/provider//modules/x`): "" when none, undefined when it leaves the module. */
export function moduleSubdir(source: string): string | undefined {
  const bare = source.replace(/^([a-z0-9]+::)?[a-z0-9+.-]+:\/\//i, "");
  const at = bare.indexOf("//");
  if (at < 0) return "";
  const rest = bare.slice(at + 2).split("?")[0]!.replace(/\/+$/, "");
  return rest.split("/").some((p) => p === ".." || p === ".") ? undefined : rest;
}

/**
 * The folders a module call can point at in the repository: each copy of the
 * module (see {@link moduleCopies}), at the source's `//subdir` when it names
 * one. A copy without that subdir, or a subdir that leaves the module, is no
 * target: the module root is a different module.
 */
export function moduleCopyTargets(projectDir: string, source: string, roots: readonly string[]): string[] {
  const sub = moduleSubdir(source);
  if (sub === undefined) return [];
  const copies = moduleCopies(projectDir, registryName(source), roots);
  if (!sub) return copies;
  return copies.map((c) => `${c}/${sub}`).filter((t) => !roots.includes(t) && tfFiles(join(projectDir, t)).length > 0);
}

/** The module calls in a folder whose source is not a local path, by name. */
export function remoteModules(dir: string): { name: string; source: string; file: string }[] {
  const out: { name: string; source: string; file: string }[] = [];
  for (const path of tfFiles(dir)) {
    const src = readOr(path);
    if (src === undefined) continue;
    for (const m of src.matchAll(/^[ \t]*module\s+"([^"]+)"\s*\{/gm)) {
      const b = moduleBlock(dir, m[1]!);
      if (b && b.source && !/^\.\.?\//.test(b.source)) out.push({ name: m[1]!, source: b.source, file: b.file });
    }
  }
  return out;
}

/** The module's own name in a registry source: `host/namespace/NAME/provider` or `namespace/NAME/provider`. */
export function registryName(source: string): string {
  const parts = source.split("//")[0]!.split("/");
  return parts.length >= 3 ? parts[parts.length - 2]! : "";
}

/**
 * Folders in the repository that may hold a module's source: a folder named as
 * the module, with .tf files, that is not one of the roots. Project-relative.
 */
export function moduleCopies(projectDir: string, name: string, roots: readonly string[], depth = 4): string[] {
  const out: string[] = [];
  if (!name) return out;
  const walk = (rel: string, d: number) => {
    let entries: string[] = [];
    try {
      entries = readdirSync(join(projectDir, rel), { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name);
    } catch {
      return;
    }
    for (const e of entries.sort()) {
      const r = rel ? `${rel}/${e}` : e;
      if (e === name && !roots.includes(r) && tfFiles(join(projectDir, r)).length) out.push(r);
      if (d > 0) walk(r, d - 1);
    }
  };
  walk("", depth);
  return out;
}

/** The edit that points a module call at its copy in the repository: `source` becomes the relative path, and `version`, which a local source does not take, goes. */
export function moduleSourceEdit(projectDir: string, root: string, name: string, copy: string): FileEdit | { none: string } {
  const dir = join(projectDir, root);
  const b = moduleBlock(dir, name);
  if (!b) return { none: `behold did not find module "${name}" in ${root}.` };
  const target = relative(dir, join(projectDir, copy)).split("\\").join("/");
  const local = target.startsWith(".") ? target : `./${target}`;
  const src = b.src;
  const s = b.children.find((c) => !c.block && c.name === "source");
  if (!s) return { none: `module "${name}" in ${root} names no source.` };
  if (b.source === local) return { none: `module "${name}" already reads ${local}.` };
  const v = b.children.find((c) => !c.block && c.name === "version");
  let after = src;
  // Back to front, so the earlier offsets hold. The version line goes whole, its comment included.
  const cuts: Array<[number, number, string]> = [[s.at + /^\s*/.exec(src.slice(s.at))![0].length, s.end, `"${local}"`]];
  if (v) {
    const ls = src.lastIndexOf("\n", v.start - 1) + 1;
    const le = src.indexOf("\n", v.end);
    cuts.push(/^[ \t]*$/.test(src.slice(ls, v.start)) && le >= 0 ? [ls, le + 1, ""] : [prevSig(codeMask(src), v.start) + 1, v.end, ""]);
  }
  for (const [a, z, put] of cuts.sort((x, y) => y[0] - x[0])) after = after.slice(0, a) + put + after.slice(z);
  return fileEditOf(root, b.file, b.src, after);
}

/** An edit of a file that is there: the whole file before and after, its diff, and the guard over both. */
function fileEditOf(root: string, file: string, src: string, after: string): FileEdit {
  const diff = lineDiff(src, after);
  return { root, file: relOf(root, file), sha: editSha(src, diff), created: false, after, diff };
}

/** Write a file edit, if the file and the edit are still the ones shown. */
export function writeFileEdit(projectDir: string, e: FileEdit, fromSha: string): { ok: true; file: string; created: boolean } | { ok: false; status: 409; error: string } {
  const now = readOr(join(projectDir, e.file)) ?? "";
  if (editSha(now, e.diff) !== fromSha || e.sha !== fromSha) return { ok: false, status: 409, error: `${e.file} changed since the edit was shown. Look at the new edit and confirm it again.` };
  writeFileSync(join(projectDir, e.file), e.after);
  return { ok: true, file: e.file, created: e.created };
}

// ---------------------------------------------------------------------------
// Versions, before terraform init: the installed terraform against the code's
// required_version, and the lock file's providers against the code's
// constraints. Only what terraform itself would refuse holds the run.
// ---------------------------------------------------------------------------

const vparts = (v: string): number[] => (/(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v) ?? []).slice(1, 4).map((x) => Number(x ?? 0));
const vcmp = (a: number[], b: number[]): number => {
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

/** Whether `version` meets a terraform version constraint (`>= 1.6, < 2.0`, `~> 1.5.0`, `= 1.5.7`, `1.5.7`). Undefined when the constraint cannot be read. */
export function meetsConstraint(version: string, constraint: string): boolean | undefined {
  if (!/\d/.test(version)) return undefined;
  const v = vparts(version);
  for (const raw of constraint.split(",").map((x) => x.trim()).filter(Boolean)) {
    const m = /^(>=|<=|!=|~>|>|<|=)?\s*v?(\d+(?:\.\d+){0,2})(?:-[\w.]+)?$/.exec(raw);
    if (!m) return undefined;
    const op = m[1] ?? "=";
    const want = vparts(m[2]!);
    const given = m[2]!.split(".").length;
    const c = vcmp(v, want);
    if (op === "=" && c !== 0) return false;
    if (op === "!=" && c === 0) return false;
    if (op === ">" && c <= 0) return false;
    if (op === ">=" && c < 0) return false;
    if (op === "<" && c >= 0) return false;
    if (op === "<=" && c > 0) return false;
    if (op === "~>") {
      if (c < 0) return false;
      // ~> 1.5.0 allows 1.5.x; ~> 1.5 allows 1.x.
      const fixed = Math.max(1, given - 1);
      for (let i = 0; i < fixed; i++) if ((v[i] ?? 0) !== (want[i] ?? 0)) return false;
    }
  }
  return true;
}

/** The providers a folder's terraform blocks require: local name, source and version constraint. */
export function requiredProviders(dir: string): { name: string; source: string; version: string }[] {
  const out: { name: string; source: string; version: string }[] = [];
  for (const path of tfFiles(dir)) {
    const src = readOr(path);
    if (src === undefined) continue;
    for (const m of src.matchAll(/^[ \t]*required_providers\s*\{/gm)) {
      const open = m.index! + m[0].length - 1;
      const close = closingBrace(src, open);
      if (close < 0) continue;
      const body = src.slice(open + 1, close);
      for (const p of body.matchAll(/^[ \t]*([A-Za-z0-9_-]+)\s*=\s*\{([^}]*)\}/gm)) {
        const source = /source\s*=\s*"([^"]+)"/.exec(p[2]!)?.[1] ?? `hashicorp/${p[1]}`;
        const version = /version\s*=\s*"([^"]+)"/.exec(p[2]!)?.[1] ?? "";
        out.push({ name: p[1]!, source, version });
      }
    }
  }
  return out;
}

/** The provider versions a folder's .terraform.lock.hcl holds, by source without the registry host. */
export function lockedProviders(dir: string): Record<string, string> {
  const text = readOr(join(dir, ".terraform.lock.hcl"));
  const out: Record<string, string> = {};
  if (!text) return out;
  for (const m of text.matchAll(/^provider\s+"([^"]+)"\s*\{[^}]*?^\s*version\s*=\s*"([^"]+)"/gms)) out[m[1]!.replace(/^registry\.(terraform|opentofu)\.io\//, "")] = m[2]!;
  return out;
}

/**
 * What the versions say before terraform init, one line each: a fail when
 * terraform itself would refuse, else a warn when the installed version or a
 * locked provider differs from what the code pins. Nothing when nothing is pinned.
 */
export function versionNotes(dir: string, installed: string, required: string): { status: "warn" | "fail"; text: string }[] {
  const out: { status: "warn" | "fail"; text: string }[] = [];
  const upgrades = "A newer version can show changes that are only upgrades.";
  if (required && installed) {
    const ok = meetsConstraint(installed, required);
    if (ok === false) out.push({ status: "fail", text: `This computer has terraform ${installed}. The code asks for ${required}. terraform will refuse to run. Install a version the code accepts.` });
    else if (ok === true && !/^=?\s*v?\d+\.\d+\.\d+$/.test(required.trim())) out.push({ status: "warn", text: `This computer has terraform ${installed}. The code asks for ${required}. ${upgrades}` });
  }
  const locked = lockedProviders(dir);
  for (const p of requiredProviders(dir)) {
    const lock = locked[p.source] ?? locked[`hashicorp/${p.name}`];
    if (!p.version || !lock) continue;
    const ok = meetsConstraint(lock, p.version);
    if (ok === false) out.push({ status: "fail", text: `The lock file holds ${p.name} ${lock}. The code asks for ${p.version}. terraform init will refuse until the two agree.` });
  }
  return out;
}

// ---------------------------------------------------------------------------
// What the recovery leaves behind for an expert to check.
// ---------------------------------------------------------------------------

/** The arguments a resource's lifecycle ignore_changes names now: [] when none, null when the block is not found. */
export function ignoredNow(projectDir: string, root: string, address: string): string[] | null {
  const b = resourceBlock(join(projectDir, root), address);
  if (!b) return null;
  const p = ignoreParts(b.src, b.open);
  return p.list ? p.list.items.map(p.text).filter((x) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(x)) : [];
}

/**
 * The edit that takes `attrs` back out of a resource's lifecycle ignore_changes.
 * An emptied list goes, and so does a lifecycle block left empty.
 */
export function removeIgnoreEdit(projectDir: string, root: string, address: string, attrs: readonly string[]): FileEdit | { none: string } {
  const b = resourceBlock(join(projectDir, root), address);
  if (!b) return { none: `behold did not find the block of ${address} in ${root}.` };
  const first = ignoreParts(b.src, b.open);
  if (!first.ic || !first.list) return { none: `${address} ignores no changes.` };
  if (!first.list.items.some((x) => attrs.includes(first.text(x)))) return { none: `${address} does not ignore ${attrs.join(", ")}.` };
  // The inverse of ignoreChangesEdit, one element at a time: an element goes with the comma and space before it, an
  // emptied argument with the line break before it, and so does a lifecycle block left empty.
  let after = b.src;
  const cut = (a: number, z: number) => (after = after.slice(0, a) + after.slice(z));
  for (;;) {
    const p = ignoreParts(after, b.open);
    if (!p.ic || !p.list || !p.lc) break;
    const items = p.list.items;
    const i = items.findIndex((x) => attrs.includes(p.text(x)));
    if (i < 0) break;
    if (items.length > 1) {
      if (i > 0) cut(items[i - 1]!.end, items[i]!.end);
      else cut(items[0]!.start, items[1]!.start);
      continue;
    }
    cut(prevSig(p.k, p.ic.start) + 1, p.list.close + 1);
    const q = ignoreParts(after, b.open);
    if (q.lc && /^\s*$/.test(q.k.slice(q.lc.at + 1, q.lcClose))) cut(prevSig(q.k, q.lc.start) + 1, q.lc.end);
    break;
  }
  return fileEditOf(root, b.file, b.src, after);
}

/**
 * Addresses whose last run in an old CI log may not have finished: an operation
 * started ("Creating...", "Destroying...", "Modifying...") with no completion
 * line, in a log that has an error after it.
 */
export function unfinishedOps(text: string): string[] {
  const open = new Map<string, number>();
  const lines = text.split(/\r?\n/);
  let lastError = -1;
  lines.forEach((raw, i) => {
    const l = raw.replace(/\x1b\[[0-9;]*m/g, "");
    const start = /^\s*(?:\S+\s+)?([A-Za-z0-9_.\-"[\]]+): (Creating|Destroying|Modifying)\.\.\./.exec(l);
    if (start) open.set(start[1]!, i);
    const done = /^\s*(?:\S+\s+)?([A-Za-z0-9_.\-"[\]]+): (Creation|Destruction|Modifications) complete/.exec(l);
    if (done) open.delete(done[1]!);
    if (/(^|\s)Error: /.test(l)) lastError = i;
  });
  return [...open.entries()].filter(([, at]) => lastError > at).map(([a]) => a);
}

/** A name's stem: the first two dash-separated parts of the last path or ARN segment, as "qfl-prod-". */
function stemOf(id: string): string {
  const last = id.split(/[/:]/).filter(Boolean).pop() ?? "";
  const parts = last.split("-");
  return parts.length >= 3 && parts[0]!.length >= 2 ? `${parts[0]}-${parts[1]}-` : "";
}

/** The name stem most matched objects share, or "" when none covers half of them. */
export function commonStem(ids: readonly string[]): string {
  const n = new Map<string, number>();
  for (const id of ids) {
    const s = stemOf(id);
    if (s) n.set(s, (n.get(s) ?? 0) + 1);
  }
  const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] * 2 >= ids.length ? best[0] : "";
}

/** Where an old service still holds this repository: its cloud blocks, remote backends and the reads of its workspaces. */
export interface OldServiceHit {
  file: string;
  line: number;
  kind: "cloud" | "backend" | "read";
  text: string;
}

const CI_FILES = /^(\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.ya?ml|\.forgejo\/workflows\/[^/]+\.ya?ml|\.circleci\/config\.ya?ml|azure-pipelines\.ya?ml|Jenkinsfile|bitbucket-pipelines\.yml|atlantis\.yaml)$/;

/** Search the working tree's .tf files and CI config files for what still names the old service. `files` are paths relative to `projectDir`. */
export function oldServiceHits(projectDir: string, files: readonly string[]): OldServiceHit[] {
  const out: OldServiceHit[] = [];
  for (const f of files) {
    const tf = f.endsWith(".tf");
    if (!tf && !CI_FILES.test(f)) continue;
    let src: string;
    try {
      src = readFileSync(join(projectDir, f), "utf8");
    } catch {
      continue;
    }
    src.split("\n").forEach((l, i) => {
      if (tf && /^\s*cloud\s*\{/.test(l)) out.push({ file: f, line: i + 1, kind: "cloud", text: l.trim() });
      else if (tf && /^\s*backend\s+"remote"\s*\{/.test(l)) out.push({ file: f, line: i + 1, kind: "backend", text: l.trim() });
      else if (tf && /^\s*backend\s*=\s*"remote"/.test(l)) out.push({ file: f, line: i + 1, kind: "read", text: l.trim() });
      else if (!tf && /TF_TOKEN_|TF_CLOUD|terraform login|app\.terraform\.io|cloud\s*\{|tfe_/i.test(l)) out.push({ file: f, line: i + 1, kind: "cloud", text: l.trim().slice(0, 160) });
    });
  }
  return out;
}

/** A folder's output names, read from its .tf files. */
export function outputNames(dir: string): string[] {
  const out: string[] = [];
  for (const path of tfFiles(dir)) {
    let src = "";
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    for (const m of src.matchAll(/^[ \t]*output\s+"([^"]+)"\s*\{/gm)) out.push(m[1]!);
  }
  return [...new Set(out)].sort();
}

/** A position in a folder's code: the file relative to the folder, and the 1-based line. */
export interface CodeSpot {
  file: string;
  line: number;
}

/** Each block `<kind> "<label>"...` in a folder's .tf files, with its body and where it starts. */
function blocksOf(dir: string, kind: string): Array<{ labels: string[]; body: string; file: string; line: number; bodyLine: number }> {
  const out: Array<{ labels: string[]; body: string; file: string; line: number; bodyLine: number }> = [];
  const head = new RegExp(`^[ \\t]*${kind}((?:\\s+"[^"]*")*)\\s*\\{`, "gm");
  for (const path of tfFiles(dir)) {
    const src = readOr(path);
    if (src === undefined) continue;
    for (const m of src.matchAll(head)) {
      const open = m.index! + m[0].length - 1;
      const close = closingBrace(src, open);
      if (close < 0) continue;
      const line = src.slice(0, m.index!).split("\n").length + (m[0].match(/^\n*/)?.[0].length ?? 0);
      out.push({ labels: [...m[1]!.matchAll(/"([^"]*)"/g)].map((x) => x[1]!), body: src.slice(open + 1, close), file: relative(dir, path), line, bodyLine: src.slice(0, open + 1).split("\n").length });
    }
  }
  return out;
}

/**
 * Every block of a folder's code that reads `var.<name>`, by address: a
 * resource as `type.name`, a data source as `data.type.name`, a module call
 * as `module.name`, an output as `output.name`, and `locals`, `provider.<name>`,
 * `import` or `check.<name>` for the rest. A commented-out block or line reads
 * nothing.
 */
export function variableReaders(dir: string, name: string): string[] {
  const ref = new RegExp(`\\bvar\\.${name.replace(/[^A-Za-z0-9_-]/g, "")}(?![A-Za-z0-9_-])`);
  const reads = (body: string) => ref.test(body.split("\n").filter((l) => !/^\s*(#|\/\/)/.test(l)).join("\n").replace(/\/\*[\s\S]*?\*\//g, ""));
  const out = new Set<string>();
  const kinds: Array<[string, (l: string[]) => string]> = [
    ["resource", (l) => `${l[0]}.${l[1]}`],
    ["data", (l) => `data.${l[0]}.${l[1]}`],
    ["module", (l) => `module.${l[0]}`],
    ["output", (l) => `output.${l[0]}`],
    ["locals", () => "locals"],
    ["provider", (l) => `provider.${l[0]}`],
    ["import", () => "import"],
    ["check", (l) => `check.${l[0]}`],
  ];
  for (const [kind, address] of kinds) for (const b of blocksOf(dir, kind)) if (reads(b.body)) out.add(address(b.labels));
  return [...out].sort();
}

/** The line in a block body where `name = ` is set at its top level, as a line of the file; 0 when not set. */
function argLine(b: { body: string; bodyLine: number }, name: string): number {
  const m = new RegExp(`^[ \\t]*${name.replace(/[^A-Za-z0-9_-]/g, "")}\\s*=`, "m").exec(b.body);
  return m ? b.bodyLine + b.body.slice(0, m.index).split("\n").length - 1 : 0;
}

/** Variables declared `sensitive = true`, with where a literal default sets a value in the code. */
/** The variables a folder's own code declares, by name. */
export function declaredVariables(dir: string): Set<string> {
  return new Set(blocksOf(dir, "variable").map((b) => b.labels[0]).filter((x): x is string => !!x));
}

export function sensitiveVariables(dir: string): Array<{ name: string } & CodeSpot & { defaultLine: number }> {
  const out: Array<{ name: string } & CodeSpot & { defaultLine: number }> = [];
  for (const b of blocksOf(dir, "variable")) {
    if (!/^[ \t]*sensitive\s*=\s*true\b/m.test(b.body) || !b.labels[0]) continue;
    // A literal: a quoted string with no interpolation, or a number. null and empty strings hold nothing.
    const lit = /^[ \t]*default\s*=\s*(?:"(?:[^"\\$]|\\.)+"|-?\d[\d.]*)\s*$/m.test(b.body);
    out.push({ name: b.labels[0], file: b.file, line: b.line, defaultLine: lit ? argLine(b, "default") : 0 });
  }
  return out;
}

/** The lines of a folder's variables files (*.tfvars, *.auto.tfvars) that set one of `names`. */
export function tfvarsSetting(dir: string, names: readonly string[]): Array<{ name: string } & CodeSpot> {
  const out: Array<{ name: string } & CodeSpot> = [];
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((n) => /\.tfvars$/.test(n)).sort();
  } catch {
    return out;
  }
  for (const f of files) {
    const src = readOr(join(dir, f)) ?? "";
    src.split("\n").forEach((l, i) => {
      const m = /^[ \t]*([A-Za-z_][A-Za-z0-9_-]*)\s*=/.exec(l);
      if (m && names.includes(m[1]!)) out.push({ name: m[1]!, file: f, line: i + 1 });
    });
  }
  return out;
}

/** What a plan's JSON says about secrets: the addresses being imported with a value the provider or the code marks sensitive, and the count of sensitive values in the planned state. Never a value. */
export function planSecrets(doc: unknown): { importedSensitive: string[]; sensitiveCount: number } {
  const out = { importedSensitive: [] as string[], sensitiveCount: 0 };
  if (!doc || typeof doc !== "object") return out;
  const d = doc as { resource_changes?: unknown[] };
  const leaves = (v: unknown): number => (v === true ? 1 : Array.isArray(v) ? v.reduce((n: number, x) => n + leaves(x), 0) : v && typeof v === "object" ? Object.values(v).reduce((n: number, x) => n + leaves(x), 0) : 0);
  for (const rc of Array.isArray(d.resource_changes) ? d.resource_changes : []) {
    const r = rc as { address?: string; mode?: string; change?: { after_sensitive?: unknown; importing?: unknown; actions?: string[] } };
    if (!r.address || r.mode !== "managed" || !r.change) continue;
    if (r.change.actions?.includes("delete") && !r.change.actions.includes("create")) continue;
    const s = r.change.after_sensitive;
    const n = leaves(s);
    out.sensitiveCount += n;
    if (n && r.change.importing) out.importedSensitive.push(r.address);
  }
  return out;
}

/** The provider local name a resource block uses: its `provider = name[.alias]`, else its type's prefix. */
function providerOfBlock(type: string, body: string): string {
  const m = /^[ \t]*provider\s*=\s*([A-Za-z0-9_-]+)/m.exec(body);
  return m ? m[1]! : type.split("_")[0]!;
}

/** A folder's providers by local name, with their source (from required_providers; `hashicorp/<name>` when unnamed). */
function providerSources(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of requiredProviders(dir)) out.set(p.name, p.source.replace(/^registry\.(terraform|opentofu)\.io\//, ""));
  return out;
}

/**
 * The resources of providers no listed scope belongs to. A provider belongs
 * to a listed scope (a substrate the listing read, as "aws") when its local
 * name or its source's last part is that substrate. Each with the kept
 * resources in the folder that reference it: one of those cannot be set aside.
 */
export function outsideResources(dir: string, listed: readonly string[]): Array<{ address: string; provider: string; file: string; line: number; referencedBy: string[] }> {
  if (!listed.length) return [];
  const sources = providerSources(dir);
  const inScope = (name: string) => listed.includes(name) || listed.includes((sources.get(name) ?? "").split("/").pop() ?? "");
  const blocks = blocksOf(dir, "resource").filter((b) => b.labels.length >= 2);
  const out: Array<{ address: string; provider: string; file: string; line: number; referencedBy: string[] }> = [];
  for (const b of blocks) {
    const provider = providerOfBlock(b.labels[0]!, b.body);
    if (inScope(provider)) continue;
    out.push({ address: `${b.labels[0]}.${b.labels[1]}`, provider, file: b.file, line: b.line, referencedBy: [] });
  }
  // A reference is `type.name` in another block's body: `type.name.`, `type.name[`, or bare as in depends_on. Setting the reader aside first frees it.
  for (const o of out) {
    const re = new RegExp(`(^|[^A-Za-z0-9_.])${o.address.replace(/\./g, "\\.")}(?![A-Za-z0-9_-])`);
    for (const b of blocks) {
      const a = `${b.labels[0]}.${b.labels[1]}`;
      if (a !== o.address && re.test(b.body)) o.referencedBy.push(a);
    }
    for (const b of [...blocksOf(dir, "output"), ...blocksOf(dir, "module"), ...blocksOf(dir, "data")]) if (re.test(b.body)) o.referencedBy.push(`${b.file}:${b.line}`);
  }
  return out;
}

/**
 * The addresses of a pairs file a folder's code no longer declares: a
 * resource block commented out or gone, a module call commented out or gone,
 * or one for_each key the guide took out (its marker line names the key). A
 * pair at such an address is one the engine refuses.
 */
export function undeclaredAddresses(dir: string, addresses: readonly string[]): string[] {
  const resources = blocksOf(dir, "resource").filter((b) => b.labels.length >= 2);
  const blocks = new Set(resources.map((b) => `${b.labels[0]}.${b.labels[1]}`));
  const modules = new Set(blocksOf(dir, "module").map((b) => `module.${b.labels[0]}`));
  const keysOut = new Set<string>();
  const mark = new RegExp(`^[ \t]*${INSTANCE_ASIDE_MARK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(.+?)\s*$`, "gm");
  for (const b of resources) for (const m of b.body.matchAll(mark)) keysOut.add(`${b.labels[0]}.${b.labels[1]}[${m[1]}]`);
  return addresses.filter((a) => {
    if (a.startsWith("module.")) {
      const call = /^module\.[^.[]+/.exec(a)![0];
      return !modules.has(call) || keysOut.has(call);
    }
    return !blocks.has(a.replace(/\[[^\]]*\]$/, "")) || keysOut.has(a);
  });
}

/** Where `depends_on = [ ... ]` sits at the top level of a block: the offsets of its line, its list's brackets, and its items. */
function dependsOnOf(src: string, open: number, close: number): { lineStart: number; lineEnd: number; items: { start: number; end: number; text: string }[] } | undefined {
  const k = codeMask(src);
  const re = /^[ \t]*depends_on\s*=\s*\[/gm;
  re.lastIndex = open + 1;
  for (let m = re.exec(k); m && m.index < close; m = re.exec(k)) {
    // Top level of the block only: no brace opened between the block's and this line.
    let depth = 0;
    for (let i = open + 1; i < m.index; i++) depth += k[i] === "{" ? 1 : k[i] === "}" ? -1 : 0;
    if (depth !== 0) continue;
    const lb = m.index + m[0].length - 1;
    let d = 0;
    let rb = -1;
    for (let i = lb; i < close; i++) {
      if (k[i] === "[") d++;
      else if (k[i] === "]" && --d === 0) {
        rb = i;
        break;
      }
    }
    if (rb < 0) return undefined;
    const items: { start: number; end: number; text: string }[] = [];
    let from = lb + 1;
    for (let i = lb + 1; i <= rb; i++) {
      if (k[i] !== "," && i !== rb) continue;
      let a = from;
      let b = i;
      while (a < b && /[\s@]/.test(k[a]!)) a++;
      while (b > a && /[\s@]/.test(k[b - 1]!)) b--;
      if (b > a) items.push({ start: a, end: b, text: src.slice(a, b) });
      from = i + 1;
    }
    const nl = src.indexOf("\n", rb);
    return { lineStart: m.index, lineEnd: nl < 0 ? src.length : nl + 1, items };
  }
  return undefined;
}

/**
 * Whether `reader` names `address` only in its `depends_on`: it orders after
 * the resource and reads no value of it. Then dropping that one entry keeps
 * the reader in the folder.
 */
export function readsOnlyForOrder(dir: string, reader: string, address: string): boolean {
  const b = resourceBlock(dir, reader);
  if (!b) return false;
  const dep = dependsOnOf(b.src, b.open, b.close);
  if (!dep || !dep.items.some((x) => x.text === address)) return false;
  const re = new RegExp(`(^|[^A-Za-z0-9_.])${address.replace(/\./g, "\\.")}(?![A-Za-z0-9_-])`);
  const k = codeMask(b.src);
  // The block's own code, its depends_on line taken out, comments and strings masked except where a template reads.
  const body = b.src.slice(b.open + 1, dep.lineStart) + b.src.slice(dep.lineEnd, b.close);
  const masked = k.slice(b.open + 1, dep.lineStart) + k.slice(dep.lineEnd, b.close);
  // A reference inside a string is a template's: the raw text is read wherever the mask shows code or a string.
  return !re.test(body.split("").map((c, i) => (masked[i] === "@" ? " " : c)).join(""));
}

/** The edit that takes `address` out of `reader`'s depends_on, and the whole line when it was the one entry. */
export function dropDependsOnEdit(projectDir: string, root: string, reader: string, address: string): FileEdit | { none: string } {
  const dir = join(projectDir, root);
  const b = resourceBlock(dir, reader);
  if (!b) return { none: `behold did not find the block of ${reader} in ${root}.` };
  const dep = dependsOnOf(b.src, b.open, b.close);
  const at = dep ? dep.items.findIndex((x) => x.text === address) : -1;
  if (!dep || at < 0) return { none: `${reader} has no depends_on entry for ${address}.` };
  let after: string;
  if (dep.items.length === 1) after = b.src.slice(0, dep.lineStart) + b.src.slice(dep.lineEnd);
  else {
    const it = dep.items[at]!;
    // The entry with the comma after it, or before it when it is the last.
    const next = dep.items[at + 1];
    const prev = dep.items[at - 1];
    const [a, z] = next ? [it.start, next.start] : [prev!.end, it.end];
    after = b.src.slice(0, a) + b.src.slice(z);
  }
  return fileEditOf(root, b.file, b.src, after);
}

/** A reference to a resource that leaves, put back as the expression its own block gives the argument: terraform computes the same value. */
export interface KeptRef {
  /** The reader: a resource's address, or `file:line` for an output, a local, a data source, a module call or a provider. */
  place: string;
  /** Project-relative file and 1-based line of the reference. */
  file: string;
  line: number;
  /** The reference as the code writes it, and the expression put in its place. */
  ref: string;
  expr: string;
  /** The leaving resource it reads. */
  target: string;
}

/** What a leave-out keeps by substitution, what leaves with it, and what reads a value only the live object gives. */
export interface KeepPlan {
  /** Every reference a reader that stays makes to a leaving resource, each with its substitute. */
  subs: KeptRef[];
  /** The resource blocks that leave, the asked ones first: each reads a leaving resource's computed value. */
  leave: string[];
  /** Per leaving resource, the resource blocks that read it and leave with it. */
  readers: Record<string, string[]>;
  /** Places other than resource blocks that read a value no argument gives: the leave-out cannot keep them. */
  stuck: Array<{ place: string; ref: string; target: string }>;
  /** One edit per file that holds a substitution. */
  edits: FileEdit[];
}

const RES_ADDR = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;

/** The reference text after an address: `.name`, `[0]`, `.0`, as segments; undefined for a splat or a key a value names. */
function refSegments(tail: string): Array<{ name: string } | { idx: number }> | undefined {
  const out: Array<{ name: string } | { idx: number }> = [];
  const re = /\.([A-Za-z_][A-Za-z0-9_-]*)|\[(\d+)\]|\.(\d+)/gy;
  let m: RegExpExecArray | null;
  let at = 0;
  while ((m = re.exec(tail))) {
    out.push(m[1] !== undefined ? { name: m[1] } : { idx: Number(m[2] ?? m[3]) });
    at = re.lastIndex;
  }
  return at === tail.length ? out : undefined;
}

/** Every reference in `src` between `a` and `b` (code and templates, never comments) to one of `targets`, with its attribute path. */
function refsIn(src: string, k: string, a: number, b: number, targets: ReadonlySet<string>): Array<{ at: number; end: number; target: string; tail: string }> {
  const out: Array<{ at: number; end: number; target: string; tail: string }> = [];
  const re = /(?<![A-Za-z0-9_.-])([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)((?:\.[A-Za-z_][A-Za-z0-9_-]*|\[[^\]\n]*\]|\.\d+|\.\*)*)/g;
  re.lastIndex = a;
  for (let m = re.exec(src); m && m.index < b; m = re.exec(src)) {
    if (!targets.has(m[1]!) || k[m.index] === "@") continue;
    out.push({ at: m.index, end: Math.min(b, m.index + m[0].length), target: m[1]!, tail: m[2] ?? "" });
  }
  return out;
}

/** Whether a substitute reads as one value where it stands: a literal or a plain reference; anything else goes in parentheses. */
const BARE_EXPR = /^(?:"[^"$%\\\n]*"|-?\d+(?:\.\d+)?|true|false|null|[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*|\[\d+\])+)$/;

/**
 * The expression a resource's own block gives `target`'s argument at
 * `tail` (`.namespace`, `.metadata[0].name`), with any reference in it to
 * another leaving resource put back the same way; undefined where it does not
 * resolve: a computed attribute, an instance of a count or for_each, an
 * argument read through a map, a heredoc, or self, count and each.
 */
function argumentExpr(dir: string, target: string, tail: string, leaving: ReadonlySet<string>, depth = 0): string | undefined {
  if (depth > 8) return undefined;
  const segs = refSegments(tail);
  if (!segs || !segs.length || !RES_ADDR.test(target)) return undefined;
  const b = resourceBlock(dir, target);
  if (!b) return undefined;
  const k = codeMask(b.src);
  const top = childrenOf(k, b.open, b.close);
  if (top.some((c) => !c.block && (c.name === "count" || c.name === "for_each"))) return undefined;
  let kids = top;
  let inBlock = false;
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i]!;
    if ("idx" in g) {
      // A nested block is a list of one: its first element is the block.
      if (inBlock && g.idx === 0) continue;
      return undefined;
    }
    const arg = kids.find((c) => !c.block && c.name === g.name);
    if (arg) {
      if (i !== segs.length - 1) return undefined;
      const raw = b.src.slice(arg.at, arg.end).trim();
      if (!raw || /<<-?[A-Za-z_]/.test(raw)) return undefined;
      return resolvedExpr(dir, raw, leaving, depth);
    }
    const blk = kids.filter((c) => c.block && c.name === g.name);
    if (blk.length !== 1) return undefined;
    kids = childrenOf(k, blk[0]!.at, blk[0]!.end - 1);
    inBlock = true;
  }
  return undefined;
}

/** An argument's expression with each reference to a leaving resource put back as its own argument; undefined when one does not resolve. */
function resolvedExpr(dir: string, raw: string, leaving: ReadonlySet<string>, depth: number): string | undefined {
  const k = codeMask(raw);
  if (/(?<![A-Za-z0-9_.-])(self|count|each)\./.test(raw.split("").map((c, i) => (k[i] === "@" ? " " : c)).join(""))) return undefined;
  let out = raw;
  for (const r of refsIn(raw, k, 0, raw.length, leaving).reverse()) {
    const e = argumentExpr(dir, r.target, r.tail, leaving, depth + 1);
    if (e === undefined) return undefined;
    out = out.slice(0, r.at) + e + out.slice(r.end);
  }
  const t = out.trim();
  return BARE_EXPR.test(t) ? t : `(${t})`;
}

/** The top-level blocks of a file: kind, labels, the line of the head, and the offsets of its braces. */
function topBlocks(src: string): Array<{ kind: string; labels: string[]; line: number; open: number; close: number }> {
  const k = codeMask(src);
  const out: Array<{ kind: string; labels: string[]; line: number; open: number; close: number }> = [];
  const head = /^[ \t]*([A-Za-z_][A-Za-z0-9_-]*)((?:[ \t]+"[^"\n]*")*)[ \t]*\{/gm;
  let from = 0;
  for (let m = head.exec(k); m; m = head.exec(k)) {
    if (m.index < from) continue;
    const open = m.index + m[0].length - 1;
    const close = braceIn(k, open);
    if (close < 0) break;
    const labels = [...src.slice(m.index, open).matchAll(/"([^"\n]*)"/g)].map((x) => x[1]!);
    out.push({ kind: m[1]!, labels, line: src.slice(0, m.index).split("\n").length, open, close });
    from = close + 1;
    head.lastIndex = close + 1;
  }
  return out;
}

/**
 * A leave-out that keeps its readers where it can. `leaving` names the
 * resource blocks asked to leave. Each place that stays (an output, a local,
 * a data source, a module call, a provider, another resource) and reads an
 * argument a leaving block sets in its own code gets that expression in place
 * of the reference: terraform computes the same value, so no reader changes.
 * A resource that reads a computed value of one leaves with it, and is a
 * leaving block in turn; any other place that does is stuck.
 */
export function keepReadersPlan(projectDir: string, root: string, leaving: readonly string[]): KeepPlan {
  const dir = join(projectDir, root);
  const L = new Set(leaving.filter((a) => RES_ADDR.test(a)));
  const order = [...L];
  const files = tfFiles(dir).map((path) => ({ path, src: readOr(path) ?? "" }));
  type Hit = { place: string; resource: boolean; file: string; src: string; at: number; end: number; target: string; tail: string };
  let hits: Hit[] = [];
  for (let round = 0; round < 60; round++) {
    hits = [];
    for (const f of files) {
      const k = codeMask(f.src);
      for (const b of topBlocks(f.src)) {
        const addr = b.kind === "resource" && b.labels.length >= 2 ? `${b.labels[0]}.${b.labels[1]}` : "";
        if (addr && L.has(addr)) continue;
        if (["variable", "terraform", "moved", "removed", "import"].includes(b.kind)) continue;
        for (const r of refsIn(f.src, k, b.open + 1, b.close, L)) {
          const line = f.src.slice(0, r.at).split("\n").length;
          hits.push({ place: addr || `${relative(dir, f.path)}:${line}`, resource: !!addr, file: f.path, src: f.src, ...r });
        }
      }
    }
    const more = new Set<string>();
    for (const h of hits) if (h.resource && argumentExpr(dir, h.target, h.tail, L) === undefined) more.add(h.place);
    if (!more.size) break;
    for (const m of more) {
      L.add(m);
      order.push(m);
    }
  }
  const subs: KeptRef[] = [];
  const stuck: KeepPlan["stuck"] = [];
  const readers: Record<string, string[]> = {};
  const byFile = new Map<string, { src: string; reps: Array<{ at: number; end: number; expr: string }> }>();
  for (const h of hits) {
    const expr = argumentExpr(dir, h.target, h.tail, L);
    const ref = `${h.target}${h.tail}`;
    if (expr === undefined) {
      stuck.push({ place: h.place, ref, target: h.target });
      continue;
    }
    subs.push({ place: h.place, file: relOf(root, relative(dir, h.file)), line: h.src.slice(0, h.at).split("\n").length, ref, expr, target: h.target });
    const e = byFile.get(h.file) ?? { src: h.src, reps: [] };
    e.reps.push({ at: h.at, end: h.end, expr });
    byFile.set(h.file, e);
  }
  // The resource blocks that leave because they read a computed value of a leaving one, by the one they read.
  for (const f of files) {
    const k = codeMask(f.src);
    for (const b of topBlocks(f.src)) {
      const addr = b.kind === "resource" && b.labels.length >= 2 ? `${b.labels[0]}.${b.labels[1]}` : "";
      if (!addr || !L.has(addr) || leaving.includes(addr)) continue;
      for (const r of refsIn(f.src, k, b.open + 1, b.close, L)) if (r.target !== addr && argumentExpr(dir, r.target, r.tail, L) === undefined) (readers[r.target] ??= []).includes(addr) || readers[r.target]!.push(addr);
    }
  }
  const edits: FileEdit[] = [];
  for (const [path, e] of byFile) {
    let after = e.src;
    for (const r of e.reps.sort((x, y) => y.at - x.at)) after = after.slice(0, r.at) + r.expr + after.slice(r.end);
    edits.push(fileEditOf(root, relative(dir, path), e.src, after));
  }
  return { subs, leave: order, readers, stuck, edits };
}

/** The marker the guide writes above a resource it set aside, so the edit can be undone. */
export const SET_ASIDE_MARK = "# Set aside by the cold-start guide until after the import: ";

/** The edit that comments a resource block out, with the marker above it. Never deletes a line. */
export function setAsideEdit(projectDir: string, root: string, address: string): FileEdit | { none: string } {
  const b = resourceBlock(join(projectDir, root), address);
  if (!b) return { none: `behold did not find the block of ${address} in ${root}.` };
  const lineStart = b.start;
  const end = b.close + 1;
  const block = b.src.slice(lineStart, end);
  const commented = block.split("\n").map((l) => `# ${l}`).join("\n");
  const after = `${b.src.slice(0, lineStart)}${SET_ASIDE_MARK}${address}${eolOf(b.src)}${commented}${b.src.slice(end)}`;
  return fileEditOf(root, b.file, b.src, after);
}

/** The edit that puts a set-aside resource back: the marker line goes and its block is uncommented. */
export function putBackEdit(projectDir: string, root: string, address: string): FileEdit | { none: string } {
  const dir = join(projectDir, root);
  const mark = new RegExp(`^${(SET_ASIDE_MARK + address).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\r?\\n`, "m");
  for (const path of tfFiles(dir)) {
    const src = readOr(path);
    if (src === undefined) continue;
    const m = mark.exec(src);
    if (!m) continue;
    const at = m.index;
    const rest = src.slice(at + m[0].length).split("\n");
    // The commented block runs to the line that closes its first brace, read as HCL: strings, heredocs and comments hold no brace.
    let n = 0;
    let text = "";
    for (; n < rest.length; n++) {
      if (!rest[n]!.startsWith("#")) return { none: `behold could not read the set-aside block of ${address} in ${root}.` };
      text += `${rest[n]!.replace(/^# ?/, "")}\n`;
      const k = codeMask(text);
      const open = k.indexOf("{");
      if (open >= 0 && braceIn(k, open) >= 0) break;
    }
    if (n === rest.length) return { none: `behold could not read the set-aside block of ${address} in ${root}.` };
    const restored = rest.slice(0, n + 1).map((l) => l.replace(/^# ?/, ""));
    const after = src.slice(0, at) + [...restored, ...rest.slice(n + 1)].join("\n");
    return fileEditOf(root, path.slice(dir.length + 1), src, after);
  }
  return { none: `${address} is not set aside in ${root}.` };
}

/** The marker the guide writes above a for_each it took one key out of, naming that key. */
export const INSTANCE_ASIDE_MARK = "# Set aside by the cold-start guide until after the import, from this for_each: ";

/** The items of a `{ }` or `[ ]` at `open` in masked code, split at commas and line breaks at its own depth. */
function itemsIn(k: string, open: number): { close: number; items: { start: number; end: number }[] } | undefined {
  const items: { start: number; end: number }[] = [];
  let depth = 0;
  let from = open + 1;
  const push = (a: number, b: number) => {
    while (a < b && /[\s@]/.test(k[a]!)) a++;
    while (b > a && /[\s@]/.test(k[b - 1]!)) b--;
    if (b > a) items.push({ start: a, end: b });
  };
  for (let i = open; i < k.length; i++) {
    const c = k[i]!;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (--depth === 0) {
        push(from, i);
        return { close: i, items };
      }
    } else if ((c === "," || c === "\n") && depth === 1) {
      push(from, i);
      from = i + 1;
    }
  }
  return undefined;
}

/**
 * The edit that takes one instance of a `for_each` block out of the code: its
 * key leaves the literal set, list or map the block's for_each names, with a
 * marker line above naming the key. `wide` when the code names the keys in a
 * way this edit cannot narrow (a variable, a local, a function of them, or
 * `count`): then only the whole block can leave, and `expr` says what it reads.
 */
export function instanceAsideEdit(projectDir: string, root: string, address: string): FileEdit | { none: string; wide?: true; expr?: string } {
  const m = /^(.+?)\[(.+)\]$/.exec(address);
  if (!m) return { none: `${address} is not one instance of a block.` };
  const block = m[1]!;
  let key: unknown;
  try {
    key = JSON.parse(m[2]!);
  } catch {
    return { none: `behold did not read the key of ${address}.` };
  }
  const b = resourceBlock(join(projectDir, root), block);
  if (!b) return { none: `behold did not find the block of ${block} in ${root}.` };
  const k = codeMask(b.src);
  const kids = childrenOf(k, b.open, b.close);
  const fe = kids.find((c) => !c.block && c.name === "for_each");
  if (!fe) {
    const count = kids.find((c) => !c.block && c.name === "count");
    return { none: `${block} makes its instances with count.`, wide: true, expr: count ? b.src.slice(count.at, count.end).trim() : "count" };
  }
  const exprText = b.src.slice(fe.at, fe.end).trim();
  const wide = { none: `${block} takes its keys from ${exprText}.`, wide: true as const, expr: exprText };
  if (typeof key !== "string") return wide;
  let at = fe.at;
  while (at < fe.end && /\s/.test(k[at]!)) at++;
  let open = -1;
  let isMap = false;
  const toset = /^toset\s*\(\s*/.exec(k.slice(at, fe.end));
  if (toset && k[at + toset[0].length] === "[") open = at + toset[0].length;
  else if (k[at] === "[") open = at;
  else if (k[at] === "{") {
    open = at;
    isMap = true;
  }
  if (open < 0) return wide;
  const list = itemsIn(k, open);
  if (!list) return wide;
  // The whole value is the literal (and its toset call): anything after it reads something else.
  const tail = k.slice(list.close + 1, fe.end).replace(/[\s@]/g, "");
  if (tail !== (toset ? ")" : "")) return wide;
  const keyOf = (x: { start: number; end: number }): string | undefined => {
    const text = b.src.slice(x.start, x.end);
    if (!isMap) {
      const s = /^"((?:[^"\\$]|\\.)*)"$/.exec(text);
      return s ? (JSON.parse(`"${s[1]}"`) as string) : undefined;
    }
    const kv = /^(?:"((?:[^"\\$]|\\.)*)"|([A-Za-z_][A-Za-z0-9_-]*))\s*[=:]/.exec(text);
    return kv ? (kv[1] !== undefined ? (JSON.parse(`"${kv[1]}"`) as string) : kv[2]) : undefined;
  };
  const keys = list.items.map(keyOf);
  if (keys.some((x) => x === undefined)) return wide;
  const at2 = keys.indexOf(key);
  if (at2 < 0) return { none: `${block}'s for_each names no key "${key}".` };
  const item = list.items[at2]!;
  const oneLine = !b.src.slice(open, list.close).includes("\n");
  let after: string;
  if (oneLine) {
    const rest = list.items.filter((_, i) => i !== at2).map((x) => b.src.slice(x.start, x.end));
    after = `${b.src.slice(0, open + 1)}${rest.join(", ")}${b.src.slice(list.close)}`;
  } else {
    // Its own lines go: from its line's start to the end of the line it ends on, its comma included.
    const from = b.src.lastIndexOf("\n", item.start - 1) + 1;
    let to = b.src.indexOf("\n", item.end);
    if (to < 0) to = b.src.length;
    if (b.src.slice(from, item.start).trim() || b.src.slice(item.end, to).replace(/^\s*,?/, "").replace(/[\s@]*(#.*|\/\/.*)?$/, "").trim()) {
      const rest = list.items.filter((_, i) => i !== at2).map((x) => b.src.slice(x.start, x.end));
      after = `${b.src.slice(0, open + 1)}${rest.join(", ")}${b.src.slice(list.close)}`;
    } else after = b.src.slice(0, from) + b.src.slice(to + 1);
  }
  // The marker line goes above the for_each line, at its indent.
  const line = b.src.lastIndexOf("\n", fe.start - 1) + 1;
  const indent = /^[ \t]*/.exec(b.src.slice(line))![0];
  after = `${after.slice(0, line)}${indent}${INSTANCE_ASIDE_MARK}${JSON.stringify(key)}${eolOf(b.src)}${after.slice(line)}`;
  return fileEditOf(root, b.file, b.src, after);
}

/** The resource blocks of a folder whose code names one instance, `type.name["key"]`, as written. */
export function instanceReaders(dir: string, address: string): string[] {
  const out: string[] = [];
  for (const b of blocksOf(dir, "resource").filter((x) => x.labels.length >= 2)) {
    const a = `${b.labels[0]}.${b.labels[1]}`;
    if (!address.startsWith(`${a}[`) && b.body.includes(address)) out.push(a);
  }
  return out;
}
