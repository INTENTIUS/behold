/**
 * Generated values whose import id is the value itself (a password): the
 * import block reads the id from a sensitive variable, never a literal, so
 * no file, record or export holds it. Also: where such a value sits inside
 * another resource's argument, and solving that argument's template for it.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editSha, ignoreChangesEdit, lineDiff, SENSITIVE_MASK, SET_ASIDE_MARK, setAsideEdit, type FileEdit } from "./cold-start-backend.ts";

/** The types whose import id is a secret (the provider marks the value sensitive). Data. */
export const SECRET_ID_TYPES: readonly string[] = Object.freeze(["random_password"]);

const typeOf = (address: string): string => address.replace(/^(module\.[^.]+(\[[^\]]*\])?\.)*/, "").split(".")[0] ?? "";

/** Whether an address's import id is its secret. */
export function secretId(address: string): boolean {
  return SECRET_ID_TYPES.includes(typeOf(address));
}

/** The root variable a value's import block reads: the engine's own name for it. */
export function valueVariable(address: string): string {
  return `import_${address.replace(/[^A-Za-z0-9_]+/g, "_")}`;
}

/** The file behold writes these blocks to, beside the engine's imports file (which the engine writes again). */
export const valueImportsFile = (deployment = ""): string => (deployment ? `imports-by-value.${deployment}.tf` : "imports-by-value.tf");

const HEADER = "# Written by behold cold-start: import blocks whose id is read from a variable, never written here.\n# behold removes this file once the plan after the apply says no changes.\n";

/** The block and its variable for one address. */
export function valueImportText(address: string): string {
  const v = valueVariable(address);
  return `\nimport {\n  to = ${address}\n  id = var.${v}\n}\n\nvariable "${v}" {\n  type        = string\n  sensitive   = true\n  description = "The value of ${address}: its import id. behold passes it to terraform from memory."\n}\n`;
}

/** Add an address's block to the folder's value-imports file once. Answers the file and the variable. */
export function addValueImport(dir: string, address: string, deployment = ""): { file: string; variable: string; added: boolean } {
  const file = valueImportsFile(deployment);
  const path = join(dir, file);
  const had = existsSync(path) ? readFileSync(path, "utf8") : "";
  const variable = valueVariable(address);
  if (had.includes(`to = ${address}\n`)) return { file, variable, added: false };
  writeFileSync(path, `${had || HEADER}${valueImportText(address)}`);
  return { file, variable, added: true };
}

/** Import blocks whose id is `var.import_*`, and those variables' blocks, cut from a file's text. */
export function withoutValueImports(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  let out = text.replace(/\n?import \{\n\s*to\s*=\s*([^\n]+)\n\s*id\s*=\s*var\.(import_[A-Za-z0-9_]+)\s*\n\}\n?/g, (_m, to: string) => {
    removed.push(to.trim());
    return "\n";
  });
  out = out.replace(/\n?variable "import_[A-Za-z0-9_]+" \{\n(?:[^}]*\n)*?\}\n?/g, "\n");
  return { text: out.replace(/\n{3,}/g, "\n\n"), removed };
}

/**
 * Once the apply has imported them: the import blocks that read a variable
 * leave the folder, with their variables, so a plain plan needs no input.
 * A copy of each file goes to `keep` first. Answers the files changed.
 */
export function retireValueImports(dir: string, files: string[], keep: string, deployment = ""): string[] {
  const changed: string[] = [];
  mkdirSync(keep, { recursive: true, mode: 0o700 });
  const own = valueImportsFile(deployment);
  if (existsSync(join(dir, own))) {
    writeFileSync(join(keep, own), maskSecretImportIds(readFileSync(join(dir, own), "utf8")));
    unlinkSync(join(dir, own));
    changed.push(own);
  }
  for (const f of files) {
    const path = join(dir, f);
    if (!existsSync(path)) continue;
    const before = readFileSync(path, "utf8");
    const after = withoutValueImports(before);
    if (!after.removed.length && !/variable "import_/.test(before)) continue;
    writeFileSync(join(keep, f), maskSecretImportIds(before));
    writeFileSync(path, after.text);
    changed.push(f);
  }
  return changed;
}

/** Whether a folder still holds import blocks that read a variable. */
export function hasValueImports(dir: string, files: string[], deployment = ""): boolean {
  if (existsSync(join(dir, valueImportsFile(deployment)))) return true;
  return files.some((f) => existsSync(join(dir, f)) && /id\s*=\s*var\.import_|variable "import_/.test(readFileSync(join(dir, f), "utf8")));
}

/** The literal ids of secret-id import blocks in a text. */
export function secretImportIds(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/import\s*\{[^}]*?\bto\s*=\s*([^\s}]+)[^}]*?\bid\s*=\s*"((?:[^"\\]|\\.)*)"[^}]*\}/g)) if (secretId(m[1]!) && m[2]) out.push(m[2]);
  for (const m of text.matchAll(/import\s*\{[^}]*?\bid\s*=\s*"((?:[^"\\]|\\.)*)"[^}]*?\bto\s*=\s*([^\s}]+)[^}]*\}/g)) if (secretId(m[2]!) && m[1]) out.push(m[1]);
  return [...new Set(out)];
}

/** A text with every secret-id import block's literal id masked. */
export function maskSecretImportIds(text: string, mask = "(sensitive value)"): string {
  return secretImportIds(text).reduce((acc, v) => acc.split(v).join(mask), text);
}

/** The literal secret ids of every .tf file under these folders: what an export masks wherever it appears. */
export function secretIdsIn(dirs: string[]): string[] {
  const out = new Set<string>();
  for (const d of dirs) {
    let names: string[] = [];
    try {
      names = readdirSync(d).filter((f) => f.endsWith(".tf"));
    } catch {
      continue;
    }
    for (const f of names) {
      try {
        for (const v of secretImportIds(readFileSync(join(d, f), "utf8"))) out.add(v);
      } catch {
        // unreadable: nothing to mask from it
      }
    }
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// A generated value inside another resource's argument.
// ---------------------------------------------------------------------------

/** Where the code puts a generated value: the resource and argument, and the argument's text. */
export interface ValueSite {
  address: string;
  argument: string;
  expression: string;
}

/** Each top-level argument of a resource block in a folder that refers to `generated` (address with a .result/.id/... after it). */
export function valueSites(dir: string, generated: string): ValueSite[] {
  const out: ValueSite[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".tf"));
  } catch {
    return out;
  }
  const ref = new RegExp(`\\b${generated.replace(/[.[\]"]/g, (c) => `\\${c}`)}\\.[a-z_0-9]+\\b`);
  for (const f of names) {
    const text = readFileSync(join(dir, f), "utf8");
    let level = 0;
    let at = "";
    for (const line of text.split("\n")) {
      if (level === 0) {
        const r = /^\s*resource\s+"([^"]+)"\s+"([^"]+)"\s*\{/.exec(line);
        at = r ? `${r[1]}.${r[2]}` : "";
      }
      if (level === 1 && at) {
        const a = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*$/.exec(line);
        if (a && ref.test(a[2]!)) out.push({ address: at, argument: a[1]!, expression: a[2]! });
      }
      for (const ch of line.replace(/"(?:[^"\\]|\\.)*"/g, '""')) {
        if (ch === "{") level++;
        else if (ch === "}") level--;
      }
    }
  }
  return out;
}

/** The encodings a template applies to the value, as functions the code calls: decode and encode. Data. */
const ENCODINGS: Record<string, { decode: (s: string) => string | undefined; encode: (s: string) => string }> = {
  "": { decode: (s) => s, encode: (s) => s },
  urlencode: {
    decode: (s) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, " "));
      } catch {
        return undefined;
      }
    },
    // terraform's urlencode: RFC 3986 unreserved kept, space as +.
    encode: (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%20/g, "+"),
  },
  base64encode: {
    decode: (s) => {
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return undefined;
      return Buffer.from(s, "base64").toString("utf8");
    },
    encode: (s) => Buffer.from(s, "utf8").toString("base64"),
  },
};

/**
 * Solve a template for the generated value: the argument's expression (a
 * quoted template, or the reference alone, or one encoding call of it), and
 * the live string. Other interpolations match any text. The answer is kept
 * only when re-rendering the template with it gives the live string exactly
 * and every way of matching agrees; else undefined.
 */
export function solveTemplate(expression: string, generated: string, live: string): string | undefined {
  // A masked text, or a value that is the mask, is no live value.
  if (live.includes(SENSITIVE_MASK)) return undefined;
  const v = solveTemplateRaw(expression, generated, live);
  return v === undefined || v.includes(SENSITIVE_MASK) ? undefined : v;
}

function solveTemplateRaw(expression: string, generated: string, live: string): string | undefined {
  const ref = `${generated.replace(/[.[\]"]/g, (c) => `\\${c}`)}\\.[a-z_0-9]+`;
  const call = new RegExp(`^(?:(urlencode|base64encode)\\(\\s*)?${ref}(?:\\s*\\))?$`);
  const expr = expression.trim();
  const whole = call.exec(expr);
  if (whole) return checked(ENCODINGS[whole[1] ?? ""]!, live, live);
  const q = /^"((?:[^"\\]|\\.)*)"$/.exec(expr);
  if (!q) return undefined;
  const body = q[1]!;
  // Literal text and interpolations, in order.
  const parts: ({ lit: string } | { enc: string; target: boolean })[] = [];
  let i = 0;
  while (i < body.length) {
    const j = body.indexOf("${", i);
    if (j < 0) {
      parts.push({ lit: body.slice(i) });
      break;
    }
    if (j > i) parts.push({ lit: body.slice(i, j) });
    const k = body.indexOf("}", j);
    if (k < 0) return undefined;
    const inner = body.slice(j + 2, k).trim();
    const m = call.exec(inner);
    parts.push(m ? { enc: m[1] ?? "", target: true } : { enc: "", target: false });
    i = k + 1;
  }
  const targets = parts.filter((p) => "target" in p && p.target);
  if (!targets.length) return undefined;
  const esc = (s: string) => s.replace(/\\"/g, '"').replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const answers = new Set<string>();
  for (const lazy of [true, false]) {
    const re = new RegExp(`^${parts.map((p) => ("lit" in p ? esc(p.lit) : p.target ? `(.+${lazy ? "?" : ""})` : `.+${lazy ? "?" : ""}`)).join("")}$`, "s");
    const m = re.exec(live);
    if (!m) return undefined;
    const enc = (targets[0] as { enc: string }).enc;
    const caps = m.slice(1);
    const v = checked(ENCODINGS[enc]!, caps[0]!, caps[0]!);
    if (v === undefined || caps.some((c) => c !== caps[0])) return undefined;
    answers.add(v);
  }
  return answers.size === 1 ? [...answers][0] : undefined;
}

function checked(e: { decode: (s: string) => string | undefined; encode: (s: string) => string }, encoded: string, expect: string): string | undefined {
  const v = e.decode(encoded);
  return v !== undefined && v !== "" && e.encode(v) === expect ? v : undefined;
}

/** Where a value sits, said truthfully: the argument, its encoding, and the template around it. Never the value. */
export function siteWords(site: ValueSite, generated: string): string {
  const enc = new RegExp(`(urlencode|base64encode)\\(\\s*${generated.replace(/[.[\]"]/g, (c) => `\\${c}`)}`).exec(site.expression)?.[1];
  const how = enc === "urlencode" ? ", URL-encoded" : enc === "base64encode" ? ", base64-encoded" : "";
  const alone = !/^"/.test(site.expression.trim());
  return alone ? `It is the value of ${site.address}'s ${site.argument}${how}.` : `It is inside ${site.address}'s ${site.argument}${how}, in this text: ${site.expression}`;
}

/** The resource blocks in a folder whose type makes a generated value (a value provider's type), as type.name. */
export function generatedBlocks(dir: string, isGenerated: (type: string) => boolean): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".tf"));
  } catch {
    return out;
  }
  for (const f of names) {
    for (const m of readFileSync(join(dir, f), "utf8").matchAll(/^\s*resource\s+"([^"]+)"\s+"([^"]+)"/gm)) if (isGenerated(m[1]!)) out.push(`${m[1]}.${m[2]}`);
  }
  return out;
}

/** The literal secret import ids in .tf files under a folder, a few levels down, outside tool folders. */
export function secretIdsUnder(root: string, depth = 4): string[] {
  const dirs: string[] = [];
  const walk = (d: string, n: number) => {
    dirs.push(d);
    if (n <= 0) return;
    let entries: import("node:fs").Dirent[] = [];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") walk(join(d, e.name), n - 1);
  };
  walk(root, depth);
  return secretIdsIn(dirs);
}

// ---------------------------------------------------------------------------
// A generated value only the cloud holds now, kept there: behold's own edit.
// ---------------------------------------------------------------------------

/** The line over a kept value's commented-out block. */
export const KEPT_MARK = "# Kept in the cloud by the cold-start guide, its value in no file: ";

/** The file that declares the variables a kept value's readers read. */
export const KEPT_VALUES_FILE = "kept-values.tf";

/** Where a generated value is read: the reading block, and the top-level argument or block of a resource that holds it. */
export interface ValueUse {
  file: string;
  line: number;
  /** "resource type.name", "output name", "locals", "module name", ... */
  block: string;
  /** The resource that reads it, when the reader is a resource. */
  resource?: string;
  /** Its top-level argument or nested block. */
  argument?: string;
  /** The generated value's attribute read (result, private_key_pem, ...); "" for a bare reference. */
  attribute: string;
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every place a folder's code reads a generated value, outside comments. */
export function valueUses(dir: string, generated: string): ValueUse[] {
  const out: ValueUse[] = [];
  const ref = new RegExp(`\\b${esc(generated)}(\\[[^\\]]*\\])?(?:\\.([A-Za-z_][A-Za-z0-9_]*))?\\b`, "g");
  for (const f of tfNames(dir)) {
    const text = readFileSync(join(dir, f), "utf8");
    let level = 0;
    let block = "";
    let resource: string | undefined;
    let argument: string | undefined;
    text.split("\n").forEach((line, i) => {
      // A string's text is no reading: only its interpolations are code.
      const code = line.replace(/"(?:[^"\\]|\\.)*"/g, (q) => `"${[...q.matchAll(/\$\{([^}]*)\}/g)].map((m) => m[1]).join(" ")}"`).replace(/(#|\/\/).*$/, "");
      if (level === 0) {
        const b = /^\s*([a-z_]+)((?:\s+"[^"]*")*)\s*\{/.exec(line);
        if (b) {
          const labels = [...b[2]!.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
          block = [b[1], labels.join(".")].filter(Boolean).join(" ");
          resource = b[1] === "resource" && labels.length === 2 ? `${labels[0]}.${labels[1]}` : undefined;
        }
      }
      if (level === 1) {
        const a = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(=|\{)/.exec(code);
        if (a) argument = a[1];
      }
      if (level >= 1) for (const m of code.matchAll(ref)) if (`${block}` !== `resource ${generated}`) out.push({ file: f, line: i + 1, block, ...(resource ? { resource } : {}), ...(argument ? { argument } : {}), attribute: m[1] ? "[index]" : m[2] ?? "" });
      for (const ch of code) {
        if (ch === "{") level++;
        else if (ch === "}") level--;
      }
      if (level === 0) argument = undefined;
    });
  }
  return out;
}

function tfNames(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".tf")).sort();
  } catch {
    return [];
  }
}

/** The variable a reader of a kept value's attribute reads. */
export const keptVariable = (generated: string, attribute: string): string => `kept_${generated.replace(/[^A-Za-z0-9]+/g, "_")}_${attribute}`;

export interface KeptValueEdits {
  edits: FileEdit[];
  variables: string[];
  /** Each reader, and the arguments it now leaves to the cloud. */
  ignores: { address: string; arguments: string[] }[];
}

/**
 * The edit that keeps a generated value where the cloud holds it, for a
 * value no import brings back that other resources read. Its block is
 * commented out under {@link KEPT_MARK}. Each reading reads a sensitive
 * variable with an empty default instead. Each reading resource ignores
 * changes to that argument. A plain plan then needs no input, and no file
 * holds the value: the cloud keeps the one it has. Refused, with where,
 * for a reading outside a resource's argument, or by another generated
 * value, or of an instance of a counted block.
 */
export function keptValueEdits(projectDir: string, root: string, generated: string, isGenerated: (type: string) => boolean): KeptValueEdits | { none: string } {
  const dir = join(projectDir, root);
  const uses = valueUses(dir, generated);
  if (!uses.length) return { none: `Nothing in ${root} reads ${generated}. Set it aside instead.` };
  const bad = uses.filter((u) => !u.resource || !u.argument || !u.attribute || u.attribute === "[index]" || isGenerated(u.resource.split(".")[0]!) || u.resource.startsWith("module."));
  if (bad.length) {
    const where = bad.map((u) => `${u.block} (${u.file}:${u.line})`);
    return { none: `behold keeps ${generated} in the cloud only where a resource's argument reads it. ${[...new Set(where)].join(", ")} read${bad.length === 1 ? "s" : ""} it another way.` };
  }
  // Staged in a copy: each step is the guide's own edit, made one after another, and the result is diffed against the folder.
  const stage = mkdtempSync(join(tmpdir(), "behold-kept-"));
  const names = tfNames(dir);
  for (const f of names) copyFileSync(join(dir, f), join(stage, f));
  const step = (e: FileEdit | { none: string }): string | undefined => {
    if ("none" in e) return e.none;
    writeFileSync(join(stage, e.file), e.after);
    return undefined;
  };
  const variables = new Map<string, string[]>();
  const ignores = new Map<string, Set<string>>();
  for (const u of uses) {
    const v = keptVariable(generated, u.attribute);
    variables.set(v, [...(variables.get(v) ?? []), `${u.resource}.${u.argument}`]);
    ignores.set(u.resource!, (ignores.get(u.resource!) ?? new Set()).add(u.argument!));
  }
  for (const f of names) {
    const path = join(stage, f);
    const text = readFileSync(path, "utf8");
    const next = text
      .split("\n")
      .map((l) => (/^\s*#/.test(l) ? l : l.replace(new RegExp(`\\b${esc(generated)}\\.([A-Za-z_][A-Za-z0-9_]*)\\b`, "g"), (_m, a: string) => `var.${keptVariable(generated, a)}`)))
      .join("\n");
    if (next !== text) writeFileSync(path, next);
  }
  for (const [address, args] of ignores) {
    const no = step(ignoreChangesEdit(stage, ".", address, [...args]));
    if (no && !/leaves .* out already|ignores every change already/.test(no)) return { none: no };
  }
  const aside = setAsideEdit(stage, ".", generated);
  const no = step("none" in aside ? aside : { ...aside, after: aside.after.replace(`${SET_ASIDE_MARK}${generated}`, `${KEPT_MARK}${generated}`) });
  if (no) return { none: no };
  const decl = [...variables].map(([v, readers]) => `variable "${v}" {\n  description = "The value of ${generated} the cloud holds. ${[...new Set(readers)].join(", ")} ignore${readers.length === 1 ? "s" : ""} changes to it, so a plan needs no value."\n  type        = string\n  sensitive   = true\n  default     = ""\n}\n`);
  const own = join(stage, KEPT_VALUES_FILE);
  const had = existsSync(own) ? readFileSync(own, "utf8") : undefined;
  const fresh = decl.filter((d) => !(had ?? "").includes(d.split("\n")[0]!));
  if (fresh.length) writeFileSync(own, `${had ? `${had.replace(/\n*$/, "\n")}\n` : ""}${fresh.join("\n")}`);
  const rel = (f: string) => (root === "." ? f : `${root}/${f}`);
  const edits: FileEdit[] = [];
  for (const f of tfNames(stage)) {
    const before = existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : undefined;
    const after = readFileSync(join(stage, f), "utf8");
    if (before === after) continue;
    const diff = lineDiff(before ?? "", after);
    edits.push({ root, file: rel(f), sha: editSha(before ?? "", diff), created: before === undefined, after, diff });
  }
  return { edits, variables: [...variables.keys()], ignores: [...ignores].map(([address, a]) => ({ address, arguments: [...a] })) };
}
