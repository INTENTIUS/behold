/**
 * behold#1080: chant's reference catalog, read from `chant workspace graph`.
 *
 * chant#5097 runs every lexicon's reference catalog over the composed nodes of
 * a workspace, so a reference can join two members. What it finds is on the
 * document the whole workspace read prints:
 *
 *  - `edges[]` carries a derived edge with `origin: "derived"`, the `rule` that
 *    drew it, `relation`, `grain` and `member`;
 *  - `dangling[]` a reference that names no node, now with `rule`, `targetKind`
 *    and, where there is one, `through` and `cluster`;
 *  - `ambiguous[]` a reference that names several, `{ from, member, rule, path,
 *    value, candidates }`, with no edge drawn;
 *  - `catalog.rules` each rule the document names, `{ lexicon, from, path,
 *    relation, targetKinds, label }`, keyed by its id.
 *
 * A read of one member (`--member <name>`, which is how behold reads each
 * member) runs the catalog over that member alone, so a reference into another
 * member comes back dangling. The reads here are the whole workspace's, once,
 * and what they find is put on the composed estate: the edges, the dangling and
 * ambiguous references and the rules, on `ir.catalog`. Its presence is what
 * says "chant's rules decided this picture", and everything that draws them
 * (src/catalog-draw.ts) and the cluster anchor (src/cluster-anchor.ts) asks it.
 *
 * Gated on {@link REFERENCE_CATALOG_CHANT_FLOOR}: a chant below it is never
 * sent the read, and the estate is composed as it always was.
 */
import type { GraphIR } from "@intentius/chant";
import { envOverridesFor, resolveChant, type GraphOptions } from "./chant.ts";
import { REFERENCE_CATALOG_CHANT_FLOOR } from "./chant-floors.ts";
import { meetsFloor } from "./floor.ts";
import { memberSourceStamp } from "./member-source.ts";
import { rootReader, type WorkspaceDocument } from "./workspace-reader.ts";


export * from "./reference-catalog-shape.ts";
export { applyReferenceCatalog, referenceCatalogOf } from "./reference-catalog-apply.ts";
import { referenceCatalogOf } from "./reference-catalog-apply.ts";
import type { ReferenceCatalog } from "./reference-catalog-shape.ts";

/** The estate-wide read: the workspace graph document at `detail`, cached under the workspace's source stamp. */
const documents = new Map<string, WorkspaceDocument>();
const DOCUMENT_CACHE = 8;

export function resetReferenceCatalogCache(): void {
  documents.clear();
}

export interface CatalogReadDeps {
  /** The reader for a workspace root. Default: chant, through the read contract. */
  read?: (root: string, args: string[], env?: Record<string, string>) => Promise<WorkspaceDocument>;
  /** The chant version of the workspace. Default: the one `resolveChant` finds. */
  chantVersion?: (root: string) => string | undefined;
}

/** What a read of the catalog came to. */
export type CatalogRead = { ok: true; catalog: ReferenceCatalog } | { ok: false; reason: "floor" | "none" | "error"; message?: string };

/**
 * Read the whole workspace's catalog. Sent only to a chant at the floor, and
 * through the same reader every workspace read uses. The tier is the one the
 * members are read at, so the ids the document names are the ids the composed
 * estate has (chant moves an edge to the node drawn at detail 1 and 0).
 */
export async function readReferenceCatalog(root: string, opts: GraphOptions & { chant?: string } = {}, deps: CatalogReadDeps = {}): Promise<CatalogRead> {
  const version = opts.chant ?? deps.chantVersion?.(root) ?? resolveChant(root).version;
  if (!meetsFloor(version, REFERENCE_CATALOG_CHANT_FLOOR)) return { ok: false, reason: "floor" };
  const args = [root, ...(opts.detail !== undefined ? ["--detail", String(opts.detail)] : []), ...(opts.env ? ["--env", opts.env] : [])];
  const env = envOverridesFor(opts);
  const stamp = deps.read ? undefined : memberSourceStamp(root);
  const key = stamp === undefined ? undefined : [root, stamp, version ?? "", args.join(" "), JSON.stringify(env ?? {})].join("\0");
  try {
    let doc = key === undefined ? undefined : documents.get(key);
    if (!doc) {
      doc = await (deps.read ?? ((r, a, e) => rootReader(r, e).read("graph", a)))(root, args, env);
      if (key !== undefined && memberSourceStamp(root) === stamp) {
        if (documents.size >= DOCUMENT_CACHE) documents.delete(documents.keys().next().value as string);
        documents.set(key, doc);
      }
    }
    const catalog = referenceCatalogOf(doc);
    return catalog ? { ok: true, catalog } : { ok: false, reason: "none" };
  } catch (err) {
    return { ok: false, reason: "error", message: (err instanceof Error ? err.message : String(err)).split("\n")[0] };
  }
}
