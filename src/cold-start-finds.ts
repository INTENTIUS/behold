/**
 * Where a variable's value may already be, before the guide asks a person for
 * it. Generic over providers and names: it reads the code's own shape.
 *
 *   - live: an argument whose whole expression is the variable, on a resource
 *     the match paired. Its live value is the value (all such arguments must
 *     agree). Read from the listing, else by a read of the one resource.
 *   - file: a variables file in the folder that sets it.
 *   - log: a CI log given with --log: a -var or TF_VAR_ line, or the plan's
 *     echo of an argument that is the variable.
 *   - name: a string that is the variable inside literal text, matched
 *     against a literal the repository writes or a name in the listing. Only
 *     one value across every such match counts.
 *
 * A sensitive variable is never looked for here.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

export interface Found {
  value: string;
  /** The words that say where: "on the live aws_vpc.main", "in notifications/prod.tfvars", "in the CI log", "from the workspace name network-prod". */
  source: string;
  route: "live" | "file" | "log" | "name" | "env";
}

/**
 * A provider argument that names the scope the code runs in, to the kind of
 * scope it names. Data: a provider block whose argument is exactly the
 * variable (or a one-item list of it) makes the variable a scope variable.
 */
export const SCOPE_ARGS: Readonly<Record<string, ScopeKind>> = { project: "project", subscription_id: "subscription", allowed_account_ids: "account", account_id: "account" };
export type ScopeKind = "project" | "subscription" | "account" | "cloudflare account";

/**
 * A resource argument that names the scope its family's resources live in,
 * by the resource type's provider prefix, to the kind of scope it names.
 * Data: a family whose scope is set on each resource, not on its provider
 * block (src/cold-start-providers.ts ACCOUNT_SCOPED).
 */
export const RESOURCE_SCOPE_ARGS: Readonly<Record<string, Readonly<Record<string, ScopeKind>>>> = { cloudflare: { account_id: "cloudflare account" } };

/** The scope kinds a variable feeds through provider blocks of these folders. */
export function scopeKindsOf(dirs: string[], name: string): ScopeKind[] {
  const out = new Set<ScopeKind>();
  const re = new RegExp(`^\\s*([A-Za-z_][A-Za-z0-9_]*)\\s*=\\s*\\[?\\s*var\\.${name.replace(/[-]/g, "\\-")}\\s*\\]?\\s*$`);
  for (const dir of dirs) {
    for (const file of tfFilesIn(dir)) {
      let level = 0;
      let inProvider = false;
      // A resource of a family whose scope is set on each resource: the argument table of its provider prefix.
      let resourceArgs: Readonly<Record<string, ScopeKind>> | undefined;
      for (const { code, raw } of lines(read(file))) {
        if (level === 0) {
          inProvider = /^\s*provider\s+"[^"]+"\s*\{/.test(raw);
          const r = /^\s*resource\s+"([a-z0-9]+)_[^"]*"\s+"[^"]+"\s*\{/.exec(raw);
          resourceArgs = r ? RESOURCE_SCOPE_ARGS[r[1]!] : undefined;
        }
        if (level === 1 && (inProvider || resourceArgs)) {
          const m = re.exec(code);
          const kind = m ? (inProvider ? SCOPE_ARGS : resourceArgs!)[m[1]!] : undefined;
          if (kind) out.add(kind);
        }
        for (const ch of code) {
          if (ch === "{") level++;
          else if (ch === "}") level--;
        }
      }
    }
  }
  return [...out];
}

/** What the environment already implies for a scope variable: a candidate with its source, never a value set without an answer. */
export function fromScope(dirs: string[], name: string, probe: (kind: ScopeKind) => { value: string; source: string } | undefined): Found[] {
  const out: Found[] = [];
  for (const kind of scopeKindsOf(dirs, name)) {
    const p = probe(kind);
    if (p && p.value && !out.some((f) => f.value === p.value)) out.push({ value: p.value, source: p.source, route: "env" });
  }
  return out;
}

/**
 * A resource argument that holds the variable whole: `arg = var.x`, a list of
 * it alone (`arg = [var.x]`, `list`), or either inside nested blocks of the
 * resource (`block { arg = var.x }`, the block names in `blocks`).
 */
export interface VarUse {
  address: string;
  arg: string;
  list?: boolean;
  blocks?: string[];
}

/** Blocks of a resource that are about the resource's handling rather than its object: an argument in them is never on the live object. */
const META_BLOCKS = new Set(["lifecycle", "provisioner", "connection", "dynamic", "content", "timeouts"]);

const VAR = /^[A-Za-z_][A-Za-z0-9_-]*$/;

function tfFilesIn(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".tf"))
      .sort()
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
}

function read(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** The code without comments, and with each quoted string's text kept apart so braces inside it do not count. */
function lines(src: string): { code: string; raw: string }[] {
  const out: { code: string; raw: string }[] = [];
  let block = false;
  for (const raw of src.split("\n")) {
    let code = "";
    let quote = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i]!;
      if (block) {
        if (ch === "*" && raw[i + 1] === "/") {
          block = false;
          i++;
        }
        continue;
      }
      if (quote) {
        if (ch === "\\") {
          i++;
          continue;
        }
        if (ch === '"') {
          quote = false;
          code += '"';
        }
        continue;
      }
      if (ch === '"') {
        quote = true;
        code += '"';
        continue;
      }
      if (ch === "#" || (ch === "/" && raw[i + 1] === "/")) break;
      if (ch === "/" && raw[i + 1] === "*") {
        block = true;
        i++;
        continue;
      }
      code += ch;
    }
    out.push({ code, raw });
  }
  return out;
}

/**
 * The arguments of a folder's resources that are exactly a variable, each
 * variable to its uses. Through a module call too: an input that is exactly
 * the variable, read in a local module the same way, gives module.<name>.<address>.
 */
export function varUses(dir: string): Map<string, VarUse[]> {
  return usesIn(dir, 0);
}

/** varUses at a depth of module calls. Braces count on the code with its quoted text emptied; names come from the raw line. */
function usesIn(dir: string, depth: number): Map<string, VarUse[]> {
  const out = new Map<string, VarUse[]>();
  const add = (name: string, u: VarUse) => {
    const list = out.get(name) ?? [];
    const key = (x: VarUse) => `${x.address}\0${(x.blocks ?? []).join(".")}\0${x.arg}`;
    if (!list.some((x) => key(x) === key(u))) list.push(u);
    out.set(name, list);
  };
  for (const file of tfFilesIn(dir)) {
    let level = 0;
    // The blocks open inside the resource, outermost first: a name for a nested block, "" for a map or object.
    const open: string[] = [];
    let at: { kind: "resource"; address: string } | { kind: "module"; name: string; inputs: Map<string, string>; source: string } | undefined;
    for (const { code, raw } of lines(read(file))) {
      if (level === 0) {
        const r = /^\s*resource\s+"([^"]+)"\s+"([^"]+)"\s*\{/.exec(raw);
        const m = /^\s*module\s+"([^"]+)"\s*\{/.exec(raw);
        if (r) at = { kind: "resource", address: `${r[1]}.${r[2]}` };
        else if (m) at = { kind: "module", name: m[1]!, inputs: new Map(), source: "" };
      }
      if (level === 1 && at && at.kind === "module") {
        const a = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*var\.([A-Za-z_][A-Za-z0-9_-]*)\s*$/.exec(code);
        if (a) at.inputs.set(a[1]!, a[2]!);
        const src = /^\s*source\s*=\s*"(\.{1,2}\/[^"]*)"\s*$/.exec(raw);
        if (src) at.source = src[1]!;
      }
      if (level >= 1 && at && at.kind === "resource") {
        const blocks = open.slice(0, level - 1);
        if (blocks.every((b) => b && !META_BLOCKS.has(b))) {
          const a = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(\[\s*)?var\.([A-Za-z_][A-Za-z0-9_-]*)\s*(,?\s*\])?\s*$/.exec(code);
          if (a && !!a[2] === !!a[4]) add(a[3]!, { address: at.address, arg: a[1]!, ...(a[2] ? { list: true } : {}), ...(blocks.length ? { blocks } : {}) });
        }
      }
      let first = true;
      for (const ch of code) {
        if (ch === "{") {
          // A nested block opens with its type name alone (and labels): `ebs_block_device {`, not `tags = {`.
          if (level >= 1) open[level - 1] = first ? (/^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*(""\s*)*\{/.exec(code)?.[1] ?? "") : "";
          first = false;
          level++;
        } else if (ch === "}") {
          level--;
          if (level >= 1) open.length = level - 1;
          if (level === 0) {
            open.length = 0;
            if (at && at.kind === "module" && at.source && depth < 3) {
              const sub = resolve(dir, at.source);
              if (existsSync(sub) && statSync(sub).isDirectory()) {
                const inner = usesIn(sub, depth + 1);
                for (const [input, name] of at.inputs) for (const u of inner.get(input) ?? []) add(name, { ...u, address: `module.${at.name}.${u.address}` });
              }
            }
            at = undefined;
          }
        }
      }
    }
  }
  return out;
}

/** Arguments of a resource that shape it rather than set its object: a variable there is needed to plan at all. */
const META_ARGS = new Set(["count", "for_each", "depends_on", "provider"]);

/**
 * Every place a folder's code reads a variable, by kind: a resource argument
 * (its top-level argument, wherever the variable sits inside it: a list or map
 * element, a nested block, an interpolation), an output, or any other place
 * (a provider block, the terraform block, a data source, a local, a module
 * call, a count or for_each, a dynamic block), said in words.
 */
export function varPlaces(dir: string, name: string): { args: { address: string; arg: string }[]; outputs: string[]; others: string[] } {
  const args: { address: string; arg: string }[] = [];
  const outputs: string[] = [];
  const others: string[] = [];
  const re = new RegExp(`\\bvar\\.${name.replace(/[-]/g, "\\-")}\\b`);
  const addOther = (w: string) => {
    if (!others.includes(w)) others.push(w);
  };
  for (const file of tfFilesIn(dir)) {
    let level = 0;
    let top: { kind: string; label: string } | undefined;
    let arg = "";
    // The open blocks inside a resource, outermost first.
    const open: string[] = [];
    for (const { code, raw } of lines(read(file))) {
      if (level === 0) {
        const m = /^\s*([a-z_]+)((?:\s+"[^"]*")*)\s*\{/.exec(raw);
        const labels = m ? [...m[2]!.matchAll(/"([^"]*)"/g)].map((x) => x[1]!) : [];
        top = m ? { kind: m[1]!, label: labels.join(".") } : undefined;
        arg = "";
      } else if (level === 1 && top && top.kind === "resource") {
        const a = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=/.exec(code);
        const b = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*(""\s*)*\{/.exec(code);
        if (a) arg = a[1]!;
        else if (b) arg = b[1]!;
      }
      if (code.trim() && re.test(raw) && top) {
        const inMeta = open.some((x) => x === "dynamic" || x === "lifecycle" || x === "provisioner" || x === "connection");
        if (top.kind === "resource" && level >= 1 && arg && !META_ARGS.has(arg) && !inMeta && arg !== "lifecycle") {
          if (!args.some((x) => x.address === top!.label && x.arg === arg)) args.push({ address: top.label, arg });
        } else if (top.kind === "resource") addOther(`the ${arg && META_ARGS.has(arg) ? arg : inMeta ? open.find((x) => x === "dynamic" || x === "lifecycle" || x === "provisioner" || x === "connection") : arg || "header"} of ${top.label}`);
        else if (top.kind === "output") {
          if (!outputs.includes(top.label)) outputs.push(top.label);
        } else if (top.kind === "variable") {
          // a validation of the variable itself
        } else if (top.kind === "provider") addOther(`the provider block ${top.label}`);
        else if (top.kind === "terraform") addOther("the terraform block");
        else if (top.kind === "data") addOther(`the data source ${top.label}`);
        else if (top.kind === "locals") addOther("a local value");
        else if (top.kind === "module") addOther(`the module call ${top.label}`);
        else addOther(`a ${top.kind} block`);
      }
      let first = true;
      for (const ch of code) {
        if (ch === "{") {
          if (level >= 1) open[level - 1] = first ? (/^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*(""\s*)*\{/.exec(code)?.[1] ?? "") : "";
          first = false;
          level++;
        } else if (ch === "}") {
          level--;
          if (level >= 1) open.length = level - 1;
          if (level === 0) {
            open.length = 0;
            top = undefined;
            arg = "";
          }
        }
      }
    }
  }
  return { args, outputs, others };
}

/** The quoted strings of a folder that are literal text around one ${var.<name>}. */
export function templates(dir: string, name: string): { prefix: string; suffix: string; where: string }[] {
  const out: { prefix: string; suffix: string; where: string }[] = [];
  const re = new RegExp(`"([^"$]*)\\$\\{var\\.${name.replace(/[-]/g, "\\-")}\\}([^"$]*)"`, "g");
  for (const file of tfFilesIn(dir)) {
    for (const { raw } of lines(read(file))) {
      for (const m of raw.matchAll(re)) {
        const prefix = m[1]!;
        const suffix = m[2]!;
        // Text around the variable that says something: a bare "${var.x}" matches anything.
        if (prefix.length + suffix.length >= 3) out.push({ prefix, suffix, where: relative(dir, file) });
      }
    }
  }
  return out;
}

/** Every quoted string with no interpolation in the .tf files of these folders, with whether it is a workspace name. */
export function literals(dirs: string[]): { text: string; workspace: boolean }[] {
  const out: { text: string; workspace: boolean }[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    for (const file of tfFilesIn(dir)) {
      let inWorkspaces = 0;
      let level = 0;
      for (const { code, raw } of lines(read(file))) {
        if (/^\s*workspaces\s*(=\s*)?\{/.test(code)) inWorkspaces = level + 1;
        const ws = inWorkspaces > 0 && /^\s*name\s*=/.test(code);
        for (const m of raw.matchAll(/"([^"$\\]+)"/g)) {
          const key = `${m[1]}\u0000${ws}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ text: m[1]!, workspace: ws });
        }
        for (const ch of code) {
          if (ch === "{") level++;
          else if (ch === "}") {
            level--;
            if (inWorkspaces && level < inWorkspaces) inWorkspaces = 0;
          }
        }
      }
    }
  }
  return out;
}

const VALUE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/**
 * The variable's value from names: each template of it matched in full
 * against the repository's literals and the listing's names. Answers one
 * value only when every match gives the same one.
 */
export function fromNames(dirs: string[], name: string, repoDirs: string[], listed: string[]): Found[] {
  const ts = dirs.flatMap((d) => templates(d, name));
  if (!ts.length) return [];
  const lits = literals(repoDirs);
  const hits: { value: string; text: string; workspace: boolean; live: boolean }[] = [];
  for (const t of ts) {
    const test = (text: string) => {
      if (!text.startsWith(t.prefix) || !text.endsWith(t.suffix) || text.length <= t.prefix.length + t.suffix.length) return "";
      const v = text.slice(t.prefix.length, text.length - t.suffix.length);
      // The value holds none of the separators around it: "qfl-${var.env}" reads prod from qfl-prod, nothing from qfl-prod-public-a.
      const seps = new Set((t.prefix + t.suffix).replace(/[A-Za-z0-9]/g, ""));
      return VALUE.test(v) && ![...v].some((ch) => seps.has(ch)) ? v : "";
    };
    for (const l of lits) {
      const v = test(l.text);
      if (v) hits.push({ value: v, text: l.text, workspace: l.workspace, live: false });
    }
    for (const l of listed) {
      const v = test(l);
      if (v) hits.push({ value: v, text: l, workspace: false, live: true });
    }
  }
  // Live names that agree on one value: a literal of the code that no live resource carries (a label, a second name) does not cancel it. A workspace name still does.
  const liveValues = new Set(hits.filter((h) => h.live).map((h) => h.value));
  const counted = liveValues.size === 1 ? hits.filter((h) => h.live || h.workspace) : hits;
  const values = [...new Set(counted.map((h) => h.value))];
  if (values.length !== 1) return [];
  const best = counted.find((h) => h.workspace) ?? counted.find((h) => h.live) ?? counted[0]!;
  return [{ value: values[0]!, source: best.workspace ? `from the workspace name ${best.text}` : best.live ? `from the live name ${best.text}` : `from the name ${best.text} in the code`, route: "name" }];
}

/** A scalar a variables file sets: a string, a number or a bool. */
function scalar(raw: string): string | undefined {
  const s = raw.trim();
  const q = /^"((?:[^"\\]|\\.)*)"$/.exec(s);
  if (q) return q[1]!.replace(/\\(.)/g, "$1");
  if (/^-?\d+(\.\d+)?$/.test(s) || s === "true" || s === "false") return s;
  return undefined;
}

/** The variables files of a folder (not the ones terraform reads by itself) that set it, each value with its file. */
export function fromFiles(project: string, dir: string, name: string, only?: string): Found[] {
  const out: Found[] = [];
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => /\.tfvars(\.json)?$/.test(f));
  } catch {
    return [];
  }
  for (const f of files.sort()) {
    if (only && f !== only) continue;
    const path = join(dir, f);
    const text = read(path);
    let v: string | undefined;
    if (f.endsWith(".json")) {
      try {
        const doc = JSON.parse(text) as Record<string, unknown>;
        const x = doc[name];
        if (typeof x === "string" || typeof x === "number" || typeof x === "boolean") v = String(x);
      } catch {
        v = undefined;
      }
    } else {
      for (const { code, raw } of lines(text)) {
        const m = new RegExp(`^\\s*${name}\\s*=\\s*(.+?)\\s*$`).exec(code.includes('"') ? raw.replace(/\s+#.*$/, "") : code);
        if (m) v = scalar(m[1]!);
      }
    }
    if (v !== undefined) out.push({ value: v, source: `in ${relative(project, path)}`, route: "file" });
  }
  return out;
}

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

/** The CI logs' values: a -var or TF_VAR_ line, or the plan's echo of an argument that is the variable. */
export function fromLogs(logs: string[], name: string, uses: VarUse[]): Found[] {
  const values = new Set<string>();
  const esc = name.replace(/[-]/g, "\\-");
  for (const file of logs) {
    const text = read(file).replace(ANSI, "").replace(/\r/g, "");
    if (!text) continue;
    for (const m of text.matchAll(new RegExp(`(?:-var[ =]+['"]?|TF_VAR_)${esc}=("([^"]*)"|'([^']*)'|([^\\s'"]+))`, "g"))) values.add(m[2] ?? m[3] ?? m[4] ?? "");
    const ls = text.split("\n");
    // The plan prints a list or a nested block over several lines: only an argument that is the variable itself is read from it.
    for (const u of uses.filter((x) => !x.list && !x.blocks)) {
      const head = new RegExp(`^\\s*# ${u.address.replace(/[.[\]"()]/g, "\\$&")} (will be|must be)`);
      for (let i = 0; i < ls.length; i++) {
        if (!head.test(ls[i]!)) continue;
        for (let j = i + 1; j < ls.length && j < i + 400; j++) {
          if (/^\s*# \S+ (will be|must be)/.test(ls[j]!) || /^Plan: /.test(ls[j]!)) break;
          const m = new RegExp(`^\\s*[+~-]?\\s*${u.arg}\\s*=\\s*(?:"([^"]*)"|(-?\\d+(?:\\.\\d+)?|true|false))\\s*$`).exec(ls[j]!);
          if (m) {
            values.add(m[1] ?? m[2]!);
            break;
          }
        }
      }
    }
  }
  values.delete("");
  return [...values].map((value) => ({ value, source: "in the CI log", route: "log" }));
}

/** snake_case to the listing's PascalCase, compared loosely: cidr_block and CidrBlock are one key. */
const loose = (k: string) => k.replace(/[_-]/g, "").toLowerCase();

function scalarOf(x: unknown): string | undefined {
  return typeof x === "string" || typeof x === "number" || typeof x === "boolean" ? String(x) : undefined;
}

/** A key of an object by its loose name. */
function fieldOf(x: unknown, name: string): unknown {
  if (!x || typeof x !== "object" || Array.isArray(x)) return undefined;
  const k = Object.keys(x).find((y) => loose(y) === loose(name));
  return k ? (x as Record<string, unknown>)[k] : undefined;
}

/** The one value a list of one holds, through objects of one key (a list kept under its own name: { addressPrefixes: [...] }). */
function onlyOf(x: unknown, depth = 0): string | undefined {
  if (depth > 3) return undefined;
  if (Array.isArray(x)) return x.length === 1 ? scalarOf(x[0]) : undefined;
  if (x && typeof x === "object") {
    const vals = Object.values(x);
    return vals.length === 1 ? onlyOf(vals[0], depth + 1) : undefined;
  }
  return undefined;
}

/** A use's value in one read of its resource: down its nested blocks (a block read as a list of one), then the argument; a list of the variable alone gives its one element. */
function argOf(bag: unknown, u: VarUse): string | undefined {
  let cur: unknown = bag;
  for (const b of u.blocks ?? []) {
    cur = fieldOf(cur, b);
    if (Array.isArray(cur)) cur = cur.length === 1 ? cur[0] : undefined;
  }
  const v = fieldOf(cur, u.arg);
  return u.list ? onlyOf(v) : scalarOf(v);
}

/** The node an index holds under this id, from the newest version that has it. */
export function indexNode(indexDir: string, id: string): { attrs: Record<string, unknown>; listedType: string; nativeId: string; location: string } | undefined {
  const parts = id.split("/");
  if (parts.length < 3) return undefined;
  const base = join(indexDir, "cloud", parts[0]!, parts[1]!);
  let dirs: string[] = [];
  try {
    dirs = readdirSync(base).map((d) => join(base, d));
  } catch {
    return undefined;
  }
  const files = dirs.flatMap((d) => {
    try {
      return readdirSync(d)
        .filter((f) => /^\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/.test(f))
        .map((f) => join(d, f));
    } catch {
      return [];
    }
  });
  files.sort((a, b) => (a.split("/").pop()! < b.split("/").pop()! ? 1 : -1));
  for (const f of files) {
    const text = read(f);
    if (!text.includes(JSON.stringify(id).slice(1, -1))) continue;
    try {
      const doc = JSON.parse(text) as { graph?: { nodes?: Array<Record<string, unknown>> } };
      const n = (doc.graph?.nodes ?? []).find((x) => x.id === id);
      if (n) return { attrs: (n.attrs as Record<string, unknown>) ?? {}, listedType: String(n.listedType ?? n.kind ?? ""), nativeId: String(n.nativeId ?? n.physicalId ?? ""), location: String(n.location ?? "") };
    } catch {
      continue;
    }
  }
  return undefined;
}

/** A resource's properties read once from the cloud: the listing's type and id. Answers {} when the read is not possible. */
export type CloudRead = (listedType: string, nativeId: string, location: string) => Record<string, unknown>;

/**
 * The one listed node whose id (its native id, physical id or a cloud id the
 * listing recorded) is `id`, in the newest version of each listed scope; or
 * undefined when none is, or more than one.
 */
export function indexNodeByCloudId(indexDir: string, id: string): ReturnType<typeof indexNode> {
  if (!id) return undefined;
  const found: NonNullable<ReturnType<typeof indexNode>>[] = [];
  const subdirs = (d: string) => {
    try {
      return readdirSync(d).map((x) => join(d, x)).filter((x) => statSync(x).isDirectory());
    } catch {
      return [];
    }
  };
  const needle = JSON.stringify(id).slice(1, -1);
  for (const family of subdirs(join(indexDir, "cloud"))) {
    for (const scope of subdirs(family).flatMap(subdirs)) {
      let files: string[] = [];
      try {
        files = readdirSync(scope).filter((f) => /^\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/.test(f)).sort();
      } catch {
        continue;
      }
      const f = files[files.length - 1];
      if (!f) continue;
      const text = read(join(scope, f));
      if (!text.includes(needle)) continue;
      try {
        const doc = JSON.parse(text) as { graph?: { nodes?: Array<Record<string, unknown>> } };
        for (const n of doc.graph?.nodes ?? []) {
          const ids = [n.nativeId, n.physicalId, ...(((n.facts as { cloudIds?: Array<{ value?: unknown }> } | undefined)?.cloudIds ?? []).map((c) => c && c.value))].map((x) => (typeof x === "string" ? x : ""));
          if (ids.includes(id)) found.push({ attrs: (n.attrs as Record<string, unknown>) ?? {}, listedType: String(n.listedType ?? n.kind ?? ""), nativeId: String(n.nativeId ?? n.physicalId ?? ""), location: String(n.location ?? "") });
        }
      } catch {
        continue;
      }
    }
  }
  return found.length === 1 ? found[0] : undefined;
}

/**
 * The live route: each use's matched resource and the argument's value on it,
 * from the listing, else from one read of the resource. A resource matched by
 * the listing is found by its node; one matched by hand or confirmed (a kept
 * line) by its id among the listed nodes. Every use must give the same value;
 * a use with no matched resource or no value does not count.
 */
/** The markers a stored listing writes in place of a value it masked. */
const MASK_MARKERS = new Set(["<masked>", "[REDACTED]"]);

export function fromLive(dir: string, reportFile: string, uses: VarUse[], indexDir: string, readCloud: CloudRead): Found[] {
  let report: { paired?: Array<{ address?: string; node?: string }>; kept?: Array<{ address?: string; id?: string }> } = {};
  try {
    report = JSON.parse(read(reportFile)) as typeof report;
  } catch {
    return [];
  }
  const at = (x: { address?: string }, u: VarUse) => x.address === u.address || (x.address ?? "").replace(/\[[^\]]*\]$/, "") === u.address;
  const values: { value: string; address: string }[] = [];
  for (const u of uses) {
    const p = (report.paired ?? []).find((x) => at(x, u));
    const k = p ? undefined : (report.kept ?? []).find((x) => at(x, u));
    const n = p && p.node ? indexNode(indexDir, p.node) : k && typeof k.id === "string" ? indexNodeByCloudId(indexDir, k.id) : undefined;
    if (!n) continue;
    const pick = (attrs: Record<string, unknown>) => {
      // The argument at the top of the read, else in its properties bag (where some clouds keep an object's settings).
      for (const bag of [attrs, attrs.properties]) {
        const v = argOf(bag, u);
        if (v !== undefined) return v;
      }
      return undefined;
    };
    let v = pick(n.attrs);
    if (v === undefined && n.listedType && n.nativeId) v = pick(readCloud(n.listedType, n.nativeId, n.location));
    // A value the listing left out is no find: its marker stands where a credential was.
    if (v !== undefined && !MASK_MARKERS.has(v)) values.push({ value: v, address: u.address });
  }
  const distinct = [...new Set(values.map((x) => x.value))];
  if (distinct.length !== 1) return distinct.length > 1 ? values.map((x) => ({ value: x.value, source: `on the live ${x.address}`, route: "live" as const })) : [];
  return [{ value: distinct[0]!, source: `on the live ${values[0]!.address}`, route: "live" }];
}

/** The finds of every route, one per value: its route the first one's, its words every source's in turn. */
export function merge(...lists: Found[][]): Found[] {
  const out: Found[] = [];
  for (const f of lists.flat()) {
    const had = out.find((x) => x.value === f.value);
    if (!had) out.push({ ...f });
    else if (!had.source.split(", ").includes(f.source)) had.source = `${had.source}, ${f.source}`;
  }
  return out;
}

/** The names the listing holds: native ids and Name tags, for the name route. */
export function listedNames(indexDir: string, scopeKeys: string[]): string[] {
  const out = new Set<string>();
  for (const key of scopeKeys) {
    const dir = join(indexDir, key);
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => /^\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/.test(f)).sort();
    } catch {
      continue;
    }
    const f = files[files.length - 1];
    if (!f) continue;
    try {
      const doc = JSON.parse(read(join(dir, f))) as { graph?: { nodes?: Array<Record<string, unknown>> } };
      for (const n of doc.graph?.nodes ?? []) {
        const id = scalarOf(n.nativeId);
        if (id) out.add(id.replace(/^.*\//, ""));
        const tags = (n.attrs as Record<string, unknown> | undefined)?.Tags ?? n.tags;
        if (Array.isArray(tags)) for (const t of tags) if (t && (t as { Key?: string }).Key === "Name") out.add(String((t as { Value?: unknown }).Value));
        if (tags && !Array.isArray(tags) && typeof tags === "object" && typeof (tags as Record<string, unknown>).Name === "string") out.add(String((tags as Record<string, unknown>).Name));
      }
    } catch {
      continue;
    }
  }
  return [...out];
}

/**
 * The key/value maps of a folder's code that set one key to exactly
 * var.<name>, each with the literal entries beside it: `{ "team" = "platform",
 * "env" = var.env }` gives key env and the literals { team: platform }.
 */
export function tagMaps(dir: string, name: string): { key: string; literals: Record<string, string> }[] {
  const out: { key: string; literals: Record<string, string> }[] = [];
  const entry = /^\s*"?([A-Za-z0-9][A-Za-z0-9_.\/-]*)"?\s*=\s*(.+?)\s*$/;
  for (const file of tfFilesIn(dir)) {
    const ls = lines(read(file));
    // Each map's entries at its own depth: a key set to the variable, and the literal strings beside it.
    const stack: { key?: string; literals: Record<string, string> }[] = [];
    for (const { code, raw } of ls) {
      const top = stack[stack.length - 1];
      const e = top && !/[{}]/.test(code) ? entry.exec(raw.replace(/\s+(#|\/\/).*$/, "")) : null;
      if (top && e) {
        const v = e[2]!;
        if (v === `var.${name}`) top.key = e[1]!;
        else if (/^"[^"$\\]*"$/.test(v)) top.literals[e[1]!] = v.slice(1, -1);
      }
      for (const ch of code) {
        if (ch === "{") stack.push({ literals: {} });
        else if (ch === "}") {
          const m = stack.pop();
          if (m && m.key && Object.keys(m.literals).length) out.push({ key: m.key, literals: m.literals });
        }
      }
    }
  }
  return out;
}

/** The key/value pairs each listed resource carries (tags, labels), from the newest listing of each scope. */
export function listedTags(indexDir: string, scopeKeys: string[]): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const key of scopeKeys) {
    const dir = join(indexDir, key);
    let files: string[] = [];
    try {
      files = readdirSync(dir).filter((f) => /^\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/.test(f)).sort();
    } catch {
      continue;
    }
    const f = files[files.length - 1];
    if (!f) continue;
    try {
      const doc = JSON.parse(read(join(dir, f))) as { graph?: { nodes?: Array<Record<string, unknown>> } };
      for (const n of doc.graph?.nodes ?? []) {
        const tags = (n.attrs as Record<string, unknown> | undefined)?.Tags ?? n.tags;
        const t: Record<string, string> = {};
        if (Array.isArray(tags)) for (const x of tags) if (x && typeof (x as { Key?: unknown }).Key === "string") t[(x as { Key: string }).Key] = scalarOf((x as { Value?: unknown }).Value) ?? "";
        if (tags && !Array.isArray(tags) && typeof tags === "object") for (const [k, v] of Object.entries(tags as Record<string, unknown>)) if (scalarOf(v) !== undefined) t[k] = scalarOf(v)!;
        if (Object.keys(t).length) out.push(t);
      }
    } catch {
      continue;
    }
  }
  return out;
}

/**
 * The variable's value from the listing's tags: a map in the code that sets
 * a key to the variable beside literal entries is read on each listed
 * resource that carries every one of those entries. Where no listed resource
 * carries them all (a folder whose own resources carry no labels), the
 * entries every folder's map of that key carries alike, across `estateDirs`,
 * name the estate: the value is read on the resources that carry those.
 * Answers one value only when every such resource carries the same one.
 */
export function fromTags(dirs: string[], name: string, listed: Record<string, string>[], estateDirs: string[] = dirs): Found[] {
  const read = (maps: { key: string; literals: Record<string, string> }[]) => {
    const values = new Map<string, { key: string; n: number }>();
    for (const m of maps) {
      if (!Object.keys(m.literals).length) continue;
      for (const t of listed) {
        const v = t[m.key];
        if (v === undefined || !VALUE.test(v) || !Object.entries(m.literals).every(([k, x]) => t[k] === x)) continue;
        const had = values.get(v);
        values.set(v, { key: had?.key ?? m.key, n: (had?.n ?? 0) + 1 });
      }
    }
    return values;
  };
  const own = dirs.flatMap((d) => tagMaps(d, name));
  let values = read(own);
  if (!values.size && own.length) {
    // The entries shared by every map of the key in the estate: what each folder's map says alike.
    const all = [...new Set([...estateDirs, ...dirs])].flatMap((d) => tagMaps(d, name));
    const shared = (key: string) => {
      const same = all.filter((m) => m.key === key);
      return Object.fromEntries(Object.entries(same[0]?.literals ?? {}).filter(([k, x]) => same.every((m) => m.literals[k] === x)));
    };
    values = read([...new Set(own.map((m) => m.key))].map((key) => ({ key, literals: shared(key) })));
  }
  if (values.size !== 1) return [];
  const [value, { key, n }] = [...values][0]!;
  return [{ value, source: `from ${key} on ${n} live resource${n === 1 ? "" : "s"}`, route: "live" }];
}

export const isVarName = (n: string): boolean => VAR.test(n);

/** The body of `variable "<name>"` in these folders' .tf files, as raw text. */
function variableBlocks(dirs: string[], name: string): string[] {
  const out: string[] = [];
  for (const dir of dirs) {
    for (const file of tfFilesIn(dir)) {
      const ls = lines(read(file));
      for (let i = 0; i < ls.length; i++) {
        if (!new RegExp(`^\\s*variable\\s+"${name.replace(/-/g, "\\-")}"\\s*\\{`).test(ls[i]!.raw)) continue;
        let level = 0;
        const body: string[] = [];
        for (let j = i; j < ls.length; j++) {
          body.push(ls[j]!.raw);
          for (const ch of ls[j]!.code) level += ch === "{" ? 1 : ch === "}" ? -1 : 0;
          if (level <= 0 && j > i) break;
          if (level <= 0 && /\}\s*$/.test(ls[j]!.code)) break;
        }
        out.push(body.join("\n"));
      }
    }
  }
  return out;
}

/** The literals a variable's validation allows: contains([...], var.x), or var.x == "..." chains. */
export function fromValidation(dirs: string[], name: string): Found[] {
  const values = new Set<string>();
  const esc = name.replace(/-/g, "\\-");
  for (const b of variableBlocks(dirs, name)) {
    for (const m of b.matchAll(new RegExp(`contains\\(\\s*\\[([^\\]]*)\\]\\s*,\\s*var\\.${esc}\\s*\\)`, "g"))) for (const q of m[1]!.matchAll(/"([^"]*)"/g)) values.add(q[1]!);
    for (const m of b.matchAll(new RegExp(`var\\.${esc}\\s*==\\s*"([^"]*)"`, "g"))) values.add(m[1]!);
  }
  return [...values].filter(Boolean).map((value) => ({ value, source: "allowed by its validation", route: "file" as const }));
}

/** The variable's declared type, as written: "bool", "string", "number", "list(string)", or "". */
export function varType(dirs: string[], name: string): string {
  for (const b of variableBlocks(dirs, name)) {
    const m = /^\s*type\s*=\s*(.+?)\s*$/m.exec(b);
    if (m) return m[1]!;
  }
  return "";
}

/** How many listed names hold the variable's text with this value in it: the evidence a name gives. */
export function liveNameCount(dirs: string[], name: string, value: string, listed: string[]): number {
  const ts = dirs.flatMap((d) => templates(d, name));
  if (!ts.length) return 0;
  const parts = [...new Set(ts.map((t) => `${t.prefix}${value}${t.suffix}`))];
  return listed.filter((l) => parts.some((p) => l.includes(p))).length;
}

/** One read-only `aws` call: its exit status and output. Tests stand in. */
export type AwsCall = (args: string[]) => { status: number; stdout: string };

export interface BucketPick {
  name: string;
  region: string;
  created: string;
}

/** The buckets the caller can list, newest first, each with its region (read when the listing omits it). At most `cap`, and the count of the rest. */
export function listBuckets(aws: AwsCall, cap = 12, keep: (name: string) => boolean = () => true): { buckets: BucketPick[]; more: number } {
  const r = aws(["s3api", "list-buckets", "--output", "json"]);
  if (r.status !== 0) return { buckets: [], more: 0 };
  let doc: { Buckets?: Array<{ Name?: string; CreationDate?: string; BucketRegion?: string }> } = {};
  try {
    doc = JSON.parse(r.stdout) as typeof doc;
  } catch {
    return { buckets: [], more: 0 };
  }
  const all = (doc.Buckets ?? []).filter((b) => b.Name && keep(b.Name)).sort((a, b) => String(b.CreationDate ?? "").localeCompare(String(a.CreationDate ?? "")));
  const shown = all.slice(0, cap).map((b) => {
    let region = b.BucketRegion ?? "";
    if (!region) {
      const loc = aws(["s3api", "get-bucket-location", "--bucket", b.Name!, "--output", "json"]);
      try {
        region = loc.status === 0 ? String((JSON.parse(loc.stdout) as { LocationConstraint?: string | null }).LocationConstraint || "us-east-1") : "";
      } catch {
        region = "";
      }
    }
    return { name: b.Name!, region, created: String(b.CreationDate ?? "").slice(0, 10) };
  });
  return { buckets: shown, more: Math.max(0, all.length - cap) };
}

/** Whether the bucket holds objects under the prefix; undefined when it cannot be read. */
export function prefixHolds(aws: AwsCall, bucket: string, prefix: string, region: string): boolean | undefined {
  const r = aws(["s3api", "list-objects-v2", "--bucket", bucket, "--prefix", prefix, "--max-keys", "1", ...(region ? ["--region", region] : []), "--output", "json"]);
  if (r.status !== 0) return undefined;
  try {
    return Number((JSON.parse(r.stdout || "{}") as { KeyCount?: number }).KeyCount ?? 0) > 0;
  } catch {
    return undefined;
  }
}

/** The partition's regions, the default first. From `aws ec2 describe-regions`; empty when it cannot be read. */
export function listRegions(aws: AwsCall, first: string): string[] {
  const r = aws(["ec2", "describe-regions", "--query", "Regions[].RegionName", "--output", "json", ...(first ? ["--region", first] : [])]);
  let names: string[] = [];
  try {
    names = r.status === 0 ? (JSON.parse(r.stdout) as string[]).filter((x) => typeof x === "string").sort() : [];
  } catch {
    names = [];
  }
  return first ? [first, ...names.filter((x) => x !== first)] : names;
}

/** Every value the templates of a variable read from these names, bounded by their separators as in fromNames: the values names could give. */
export function nameValues(dirs: string[], name: string, names: string[]): string[] {
  const out = new Set<string>();
  for (const t of dirs.flatMap((d) => templates(d, name))) {
    const seps = new Set((t.prefix + t.suffix).replace(/[A-Za-z0-9]/g, ""));
    for (const text of names) {
      if (!text.startsWith(t.prefix) || !text.endsWith(t.suffix) || text.length <= t.prefix.length + t.suffix.length) continue;
      const v = text.slice(t.prefix.length, text.length - t.suffix.length);
      if (VALUE.test(v) && ![...v].some((ch) => seps.has(ch))) out.add(v);
    }
    // A name that runs on past the template: the part up to the next separator.
    if (!t.suffix && t.prefix) {
      for (const text of names) {
        if (!text.startsWith(t.prefix)) continue;
        const v = text.slice(t.prefix.length).split(/[^A-Za-z0-9]/)[0]!;
        if (v) out.add(v);
      }
    }
  }
  return [...out];
}

/** Whether the bucket keeps versions: true, false (never enabled, or suspended), or undefined when it cannot be read. */
export function bucketVersioned(aws: AwsCall, bucket: string, region: string): boolean | undefined {
  const r = aws(["s3api", "get-bucket-versioning", "--bucket", bucket, ...(region ? ["--region", region] : []), "--output", "json"]);
  if (r.status !== 0) return undefined;
  try {
    return (JSON.parse(r.stdout || "{}") as { Status?: string }).Status === "Enabled";
  } catch {
    return undefined;
  }
}
