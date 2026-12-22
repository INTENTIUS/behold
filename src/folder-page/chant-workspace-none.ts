/** In place of ./chant-workspace.ts in a page built from a chant that has no browser entry for a workspace: the reader draws Terraform folders alone. */
import type { ChantReaders } from "./chant-readers.ts";

export function chantReaders(): ChantReaders | undefined {
  return undefined;
}
