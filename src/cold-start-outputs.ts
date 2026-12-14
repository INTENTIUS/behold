// Cold Start, "Move to a new backend": a folder that reads another folder's
// state through `data "terraform_remote_state"`. Once the upstream folder is
// tagged, its estate keeps its root outputs in the records bucket under
// tofu-outputs/<estate>/, but only after an apply: the tagging write
// (`live-import -ids ... -approve`) carries no outputs. The engine reads them
// back with `data "terraform_estate_outputs"` (`estate`, `names`, `values`).
// This file makes the edit that moves one read onto that data source, and
// reads the engine's two read-only answers the guide needs first: what the
// upstream has published (`output -json`) and what its plan would change.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { closingBrace, editSha, lineDiff, planSummary, remoteReads, updatesFromText, type PlanSummary } from "./cold-start-backend.ts";
import { tfFiles } from "./index-defaults.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One file the edit changes, project-relative. */
export interface OutputsFileEdit {
  file: string;
  sha: string;
  before: string;
  after: string;
  diff: string[];
}

/** The edit that moves one read onto the engine's data source: every file it touches, with one sha over all of them. */
export interface OutputsEdit {
  root: string;
  read: string;
  estate: string;
  names: string[];
  sha: string;
  files: OutputsFileEdit[];
  /** The changed lines of every file, each file's lines after its name. */
  diff: string[];
}

/** The engine's block for a read of `estate`'s named outputs. */
export function estateOutputsBlock(name: string, estate: string, names: readonly string[], indent = ""): string {
  return [`${indent}data "terraform_estate_outputs" "${name}" {`, `${indent}  estate = "${estate}"`, `${indent}  names  = [${names.map((n) => `"${n}"`).join(", ")}]`, `${indent}}`].join("\n");
}

/**
 * The edit for `data.terraform_remote_state.<name>` in `root`: the block
 * becomes `data "terraform_estate_outputs" "<name>"` naming the upstream's
 * estate and the outputs the folder reads, and each
 * `data.terraform_remote_state.<name>.outputs` in the folder's files becomes
 * `data.terraform_estate_outputs.<name>.values`. `{none}` says why there is
 * no edit by text, with the file and line.
 */
export function estateOutputsEdit(projectDir: string, root: string, name: string, estate: string): OutputsEdit | { none: string } {
  const dir = join(projectDir, root);
  const rel = (f: string) => (root === "." ? f : `${root}/${f}`);
  const read = remoteReads(dir).find((x) => x.kind === "terraform_remote_state" && x.name === name);
  if (!read) return { none: `${root} has no data.terraform_remote_state.${name}` };
  if (!read.outputs.length) return { none: `${rel(read.file)}:${read.line}: behold found no output read by name from ${read.address}.` };
  const blockRe = new RegExp(`^([ \\t]*)data\\s+"terraform_remote_state"\\s+"${esc(name)}"\\s*\\{`, "m");
  const refRe = new RegExp(`\\bdata\\.terraform_remote_state\\.${esc(name)}\\.outputs\\b`, "g");
  const leftRe = new RegExp(`\\bdata\\.terraform_remote_state\\.${esc(name)}\\b`);
  const files: OutputsFileEdit[] = [];
  let found = false;
  for (const path of tfFiles(dir)) {
    let src: string;
    try {
      src = readFileSync(path, "utf8");
    } catch {
      continue;
    }
    let after = src;
    const m = blockRe.exec(after);
    if (m) {
      const open = m.index + m[0].length - 1;
      const close = closingBrace(after, open);
      if (close < 0) return { none: `${rel(read.file)}:${read.line}: the block of ${read.address} does not close.` };
      after = after.slice(0, m.index) + estateOutputsBlock(name, estate, read.outputs, m[1] ?? "") + after.slice(close + 1);
      found = true;
    }
    after = after.replace(refRe, `data.terraform_estate_outputs.${name}.values`);
    const left = leftRe.exec(after);
    if (left) {
      const line = after.slice(0, left.index).split("\n").length;
      return { none: `${rel(path.slice(dir.length + 1))}:${line} reads ${read.address} other than by its outputs.` };
    }
    if (after !== src) {
      const diff = lineDiff(src, after);
      files.push({ file: rel(path.slice(dir.length + 1)), sha: editSha(src, diff), before: src, after, diff });
    }
  }
  if (!found) return { none: `${root} has no data.terraform_remote_state.${name}` };
  return {
    root,
    read: read.address,
    estate,
    names: read.outputs,
    sha: sha(files.map((f) => `${f.file}\n${f.sha}`).join("\n")),
    files,
    diff: files.flatMap((f) => [f.file, ...f.diff]),
  };
}

/** Write the edit, if every file is still the one it was made from. */
export function applyEstateOutputsEdit(projectDir: string, root: string, name: string, estate: string, fromSha: string): { ok: true; files: string[] } | { ok: false; status: 409; error: string } {
  const e = estateOutputsEdit(projectDir, root, name, estate);
  if ("none" in e) return { ok: false, status: 409, error: e.none };
  if (e.sha !== fromSha) return { ok: false, status: 409, error: `${e.files.map((f) => f.file).join(" or ")} changed since the edit was shown. Look at the new edit and confirm it again.` };
  for (const f of e.files) writeFileSync(join(projectDir, f.file), f.after);
  return { ok: true, files: e.files.map((f) => f.file) };
}

/** The output names an engine `output -json` document holds: the ones the estate has published to its records bucket. */
export function publishedOutputs(doc: unknown): string[] {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return [];
  return Object.keys(doc as Record<string, unknown>).sort();
}

/**
 * The published outputs an engine `output -json` document gives a plain value
 * for: a string, number or boolean that is not sensitive. A sensitive output,
 * or one of another shape, is left to the code that reads it.
 */
export function publishedValues(doc: unknown): Record<string, string> {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(doc as Record<string, unknown>)) {
    const o = v as { sensitive?: unknown; value?: unknown } | null;
    if (!o || typeof o !== "object" || o.sensitive === true) continue;
    if (typeof o.value === "string" || typeof o.value === "number" || typeof o.value === "boolean") out[k] = String(o.value);
  }
  return out;
}

/** What an engine plan's text would change: the resources it names and the outputs. */
export interface OutputsPlan {
  /** The plan changes nothing at all. */
  noChanges: boolean;
  /** Each resource the plan would create, change, replace or destroy. */
  resources: string[];
  /** The outputs under "Changes to Outputs". */
  outputs: string[];
}

/** An engine plan's text, read the way a stock plan's text is: its counts (null when it changes outputs only) and each in-place update with its attributes. */
export function enginePlanRead(text: string): OutputsPlan & { summary: PlanSummary | null; updates: ReturnType<typeof updatesFromText>; sig: string } {
  const summary = planSummary(text) ?? null;
  const updates = updatesFromText(text);
  // The same changes planned again keep the person's ticks: they are kept by this, not by the time of the plan.
  const sig = `engine-plan:${sha(JSON.stringify([summary && [summary.add, summary.change, summary.destroy, summary.creates, summary.destroys, summary.replaces], updates])).slice(0, 16)}`;
  return { ...outputsPlanView(text), summary, updates, sig };
}

/** An engine plan's text, read for the publishing apply: it may change outputs only. */
export function outputsPlanView(text: string): OutputsPlan {
  const clean = text.replace(/\u001b\[[0-9;]*m/g, "");
  const resources = [...clean.matchAll(/^\s*# (\S+) (?:will be created|will be destroyed|will be updated in-place|must be replaced|will be read during apply|will be imported)/gm)].map((m) => m[1]!);
  const plan = /Plan: (?:(\d+) to import, )?(\d+) to add, (\d+) to change, (\d+) to destroy/.exec(clean);
  if (plan && plan.slice(1).some((n) => Number(n ?? 0) > 0) && !resources.length) resources.push("(the plan's resource changes)");
  const outputs: string[] = [];
  const at = clean.search(/^Changes to Outputs:/m);
  if (at >= 0) {
    let indent = -1;
    for (const line of clean.slice(at).split("\n").slice(1)) {
      if (!line.trim()) break;
      const m = /^(\s+)[+~-]\s+([A-Za-z_][A-Za-z0-9_-]*)\s+=/.exec(line);
      if (!m) continue;
      // Keys inside an output's object are indented deeper than the outputs.
      if (indent < 0) indent = m[1]!.length;
      if (m[1]!.length === indent) outputs.push(m[2]!);
    }
  }
  return { noChanges: /^No changes\./m.test(clean), resources, outputs };
}
