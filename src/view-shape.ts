/**
 * behold#1319: the collapse and stacking lenses, and the join of a source
 * view's note, apart from src/graph-view.ts's reads, so the folder page shapes
 * a picked folder's graph as `/api/graph` shapes a served one. Pure.
 * src/graph-view.ts re-exports both.
 */
import type { GraphIR } from "@intentius/chant";
import { collapseBoxes, collapseNote } from "./collapse-lens.ts";
import { stackAlike, stackNote } from "./stack-lens.ts";

/**
 * The collapse and stacking lenses over an estate's IR, and the clause that
 * says what they did. Pure. The route calls this for an estate, and
 * `graphView` does.
 */
export function shapeEstate(ir: GraphIR, opts: { collapse?: boolean; alike?: boolean }): { ir: GraphIR; note?: string } {
  let out = ir;
  let note: string | undefined;
  if (opts.collapse) {
    const shut = collapseBoxes(out);
    out = shut.ir;
    note = collapseNote(shut.collapsed);
  }
  if (opts.alike !== false) {
    const stacked = stackAlike(out);
    out = stacked.ir;
    note = [note, stackNote(stacked)].filter(Boolean).join(" · ") || undefined;
  }
  return { ir: out, ...(note ? { note } : {}) };
}

/** The clauses a source view's note is made of, each already worded. */
export interface ViewNoteParts {
  /** Said first: a lens that was asked for and does not apply. */
  lens?: string;
  /** The member kinds' own note and its short form (`memberPassNote`). */
  pass?: { note?: string; noteShort?: string };
  /** The choudoufu lexicon line. */
  lexicon?: string;
  /** A zoom that draws the same as resources on this estate. */
  sameZoom?: string;
  plan?: string;
  /** References to targets not declared here. */
  dangling?: string;
  /** What the collapse and the stacking did. */
  shaped?: string;
  /** The single-project caption, consulted only when none of the clauses above the dangling one says anything. */
  fallback?: () => string | undefined;
}

/**
 * The note and its short form, in the order the route has always joined them
 * (#393 items 1, 5 and 7; #396; #554). `noteShort` is only given when it says
 * less than `note`.
 */
export function viewNote(p: ViewNoteParts): { note?: string; noteShort?: string } {
  const own = [p.lens, p.pass?.note, p.lexicon, p.sameZoom, p.plan].filter(Boolean).join(" · ");
  const note = [own || p.fallback?.(), p.dangling, p.shaped].filter(Boolean).join(" · ") || undefined;
  const short =
    p.pass?.noteShort || p.sameZoom
      ? [p.lens, p.pass?.noteShort ?? p.pass?.note, p.lexicon, p.sameZoom, p.plan, p.dangling, p.shaped].filter(Boolean).join(" · ")
      : undefined;
  return { ...(note ? { note } : {}), ...(short && short !== note ? { noteShort: short } : {}) };
}

/** Two notes as one: the long forms and the short forms each joined as the member kinds join theirs. */
export function joinNotes(a: { note?: string; noteShort?: string }, b: { note?: string; noteShort?: string }): { note?: string; noteShort?: string } {
  const note = [a.note, b.note].filter(Boolean).join("; ");
  const short = [a.noteShort ?? a.note, b.noteShort ?? b.note].filter(Boolean).join(" · ");
  return note ? { note, ...(short && short !== note ? { noteShort: short } : {}) } : {};
}
