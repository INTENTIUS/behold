/**
 * How well a declared path names a member's directory, with no Node import.
 * src/estate.ts binds it to the disk; the folder page binds it to the picked files.
 */

/** The path operations the match needs: `node:path`'s, or chant's POSIX ones in the page. */
export interface AlignPath {
  join(...paths: string[]): string;
  resolve(...paths: string[]): string;
  sep: string;
}

/** A declared `spec.path` split into segments, or undefined when it is not a
 * repo-relative path this can reason about. Absolute paths and `..` escapes
 * are out: matching either would mean guessing at a repository root nobody in
 * the estate named. */
export function declaredSegments(path: string): string[] | undefined {
  if (path.startsWith("/")) return undefined;
  const segs = path.split("/").filter((s) => s !== "" && s !== ".");
  if (segs.length === 0 || segs.includes("..")) return undefined;
  return segs;
}

/**
 * How specifically a declared `spec.path` points at the member project rooted
 * at `dir` — 0 for no match, else the number of leading path segments that
 * matched, which doubles as the specificity score when several bindings claim
 * the same member.
 *
 * The rule: a Flux `spec.path` is relative to the SOURCE's root, and behold
 * knows a member by its checkout path, not by where a GitRepository would put
 * it — so the two are aligned by overlap. The declared path's leading segments
 * must equal the member directory's trailing segments (`example-flux-estate/
 * app-b` against `…/behold/example-flux-estate/app-b`), and whatever remains
 * of the declared path must then exist as a real directory under the member
 * (`manifests`). Anchoring at the member's own tail is what keeps a
 * Kustomization aimed at a PARENT directory from claiming everything beneath
 * it, and the on-disk check is what keeps a coincidental name overlap from
 * counting as a match.
 *
 * Exported for testing; `isDir` is injected for the same reason. */
export function pathAlignmentIn({ join, resolve, sep }: AlignPath, declared: string, dir: string, isDir: (p: string) => boolean): number {
  const want = declaredSegments(declared);
  if (!want) return 0;
  const root = resolve(dir);
  const have = root.split(sep).filter(Boolean);
  // Longest overlap first: the most specific reading of the path wins.
  for (let k = Math.min(want.length, have.length); k >= 1; k--) {
    if (!have.slice(-k).every((s, i) => s === want[i])) continue;
    if (!isDir(join(root, ...want.slice(k)))) continue;
    return k;
  }
  return 0;
}
