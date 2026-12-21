/**
 * behold#1319: the terraform member kind's render pass (#379, #380, #382) and
 * the note it writes, apart from the kind's read, so the folder page runs the
 * same pass over the same IR. src/terraform-member.ts's `terraformPasses`
 * calls both; nothing here reads a file, so the note is handed the scans.
 */
import type { GraphIR } from "@intentius/chant";
import { filterTerraformCards, groupTerraformByRoot, hasTerraformEntities, normalizeTerraformNodes, terraformElisionNote, terraformElisionNoteShort, type TerraformElision } from "./terraform-lens.ts";
import { attachLintFindings, terraformLintNote } from "./terraform-lint.ts";
import { addInstanceCards } from "./instance-cards.ts";
import { unparsedNote, unparsedRootCards } from "./terraform-unparsed.ts";
import { estateRootsNote, terraformRootsNote, terraformRootsNoteShort, type TerraformRootScan } from "./terraform-roots.ts";

/** What the pass did, which its note is written from. */
export interface TerraformRenderRun {
  detail: number | undefined;
  lint: { note?: string; noteShort?: string };
  unparsed: ReturnType<typeof unparsedRootCards>;
  elision: TerraformElision;
}

/**
 * Name the cards, box them by root, then drop what is not estate at this
 * detail, in that order; tie chant's instance nodes to their block card.
 * Guarded on the IR carrying terraform entities, so any other IR is left as it
 * was. Mutates `ir`.
 */
export function applyTerraformRender(ir: GraphIR, detail: number | undefined): TerraformRenderRun {
  // #919: before the elision, so a finding on a block this zoom does not draw is still named.
  attachLintFindings(ir);
  const lint = terraformLintNote(ir);
  const unparsed = unparsedRootCards(ir);
  const elision = hasTerraformEntities(ir) || unparsed.length ? (groupTerraformByRoot(normalizeTerraformNodes(ir)), filterTerraformCards(ir, detail)) : { dropped: {}, total: 0 };
  // #996: chant's instance nodes (C4), tied to their block card. A no-op until chant emits them.
  if (hasTerraformEntities(ir)) addInstanceCards(ir);
  return { detail, lint, unparsed, elision };
}

/** One served directory as the note sees it: its scan, and how many of its roots are choudoufu members of their own. */
export interface TerraformNoteDir {
  scan: TerraformRootScan;
  engine: number;
}

/**
 * The member's clause for the graph's note: the roots each directory has and
 * what it skipped, the roots that did not parse, the Terragrunt units (their
 * sentences handed in), what this zoom left out, and lint. The long form and
 * the strip's short form.
 */
export function terraformRenderNote(run: TerraformRenderRun, dirs: readonly TerraformNoteDir[], units: readonly { note?: string; short: string }[] = []): { note?: string; noteShort?: string } {
  const bad = unparsedNote(run.unparsed, dirs.reduce((n, d) => n + d.scan.roots.length, 0));
  const note = [
    ...dirs.map((d) => [d.engine ? estateRootsNote(d.engine, d.scan.roots.length) : undefined, terraformRootsNote(d.scan)].filter(Boolean).join("; ")),
    bad.note,
    ...units.map((u) => u.note),
    terraformElisionNote(run.elision, run.detail),
    run.lint.note,
  ]
    .filter(Boolean)
    .join("; ");
  const short = [
    ...dirs.map((d) => [d.engine ? `${d.engine} via engine` : undefined, terraformRootsNoteShort(d.scan)].filter(Boolean).join(" · ")),
    bad.noteShort,
    ...units.map((u) => u.short),
    terraformElisionNoteShort(run.elision),
    run.lint.noteShort,
  ]
    .filter(Boolean)
    .join(" · ");
  return note ? { note, ...(short && short !== note ? { noteShort: short } : {}) } : {};
}
