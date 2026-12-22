/**
 * What graph-pane.js gets for `node:crypto`. src/graph-db/rows.ts imports two
 * of chant's modules that load it: cloud-lister/mask.js, which hashes a
 * person's name in a cloud listing's IAM members, and
 * lifecycle/index-document.js, which hashes an index's scope. The page loads
 * neither a listing nor an index, so neither hash is taken, and one that were
 * would stop here rather than give a wrong key.
 */
export function createHash(): never {
  throw new Error("this page takes no hash: it loads no cloud listing and no index");
}
