/**
 * The pure half of src/discover-read.ts: whether a folder holds Kubernetes or
 * Helm files, and what a discovery document says. The folder page decides and
 * reads with these over the picked files; src/discover-read.ts binds them to
 * the disk and to chant.
 */
import type { DiscoveredDir, Workspace, WorkspaceMember } from "./workspace-shape.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** What the Kubernetes scan reads through: a directory's entries (undefined when unreadable), and the start of a file. */
export interface KubernetesScanHost {
  list(dir: string): Array<{ name: string; isDir: boolean; isFile: boolean }> | undefined;
  head(path: string): string;
}

const SKIP_DIRS = new Set(["node_modules", "dist"]);

/** How many directory entries the Kubernetes scan looks at before it gives up. A bound on a probe that must stay cheap, not a tuning knob. */
const SCAN_ENTRIES = 20_000;

const MARKER_NAMES = new Set(["Chart.yaml", "Chart.yml", "kustomization.yaml", "kustomization.yml", "Kustomization"]);

/** `discovered[]` out of a document, an entry at a time: one that is not an object with a string `dir` is dropped. A document without the field (a chant that is not at the floor) reads as none. */
export function discoveredOf(doc: Record<string, unknown>): DiscoveredDir[] {
  if (!Array.isArray(doc.discovered)) return [];
  const out: DiscoveredDir[] = [];
  for (const d of doc.discovered) {
    if (!isRecord(d) || typeof d.dir !== "string" || typeof d.outcome !== "string") continue;
    out.push({
      dir: d.dir,
      member: typeof d.member === "string" ? d.member : null,
      kind: typeof d.kind === "string" ? d.kind : null,
      outcome: d.outcome,
      claims: (Array.isArray(d.claims) ? d.claims : [])
        .filter(isRecord)
        .map((c) => ({ kind: String(c.kind), precedence: typeof c.precedence === "number" ? c.precedence : 0, source: String(c.source ?? "") })),
      note: typeof d.note === "string" ? d.note : null,
    });
  }
  return out;
}

/**
 * The `Workspace` a discovery document describes: its members (a failed or
 * skipped one carries chant's reason, so it is drawn as an unreadable box and
 * never missing), and `discovered`. The root is the directory discovered.
 */
export function workspaceOfDiscoveryIn(resolve: (...paths: string[]) => string, root: string, doc: Record<string, unknown>): Workspace {
  const abs = resolve(root);
  const ws = isRecord(doc.workspace) ? doc.workspace : {};
  const members: WorkspaceMember[] = (Array.isArray(doc.members) ? doc.members : []).filter(isRecord).map((m) => {
    const reason = isRecord(m.reason) ? m.reason : undefined;
    const composed = m.status === "composed";
    return {
      name: String(m.name),
      dir: String(m.dir ?? "."),
      kind: String(m.kind ?? "other"),
      abs: resolve(abs, String(m.dir ?? ".")),
      reason: composed ? null : { code: String(reason?.code ?? m.status ?? "unknown"), message: String(reason?.message ?? "") },
      because: null,
    };
  });
  return {
    name: typeof ws.name === "string" ? ws.name : "discovered",
    root: abs,
    file: "",
    chant: typeof doc.chant === "string" ? doc.chant : "",
    members,
    discovered: discoveredOf(doc),
  };
}

/**
 * The line a discovery adds to the picture's note (behold#1079): the
 * directories two kinds claim and chant did not read, and how many others it
 * left out because they are modules some member calls or sit inside one.
 * Nothing when every claimed directory is a member.
 */
export function discoveredNote(discovered: readonly DiscoveredDir[]): { note?: string; noteShort?: string } {
  const ties = discovered.filter((d) => d.outcome === "tie");
  const left = discovered.filter((d) => d.outcome === "module" || d.outcome === "inside-member").length;
  const parts: string[] = [];
  const shorts: string[] = [];
  if (ties.length) {
    const named = ties.map((t) => `${t.dir} (${t.claims.slice(0, 3).map((c) => c.kind).join(", ")})`).join(", ");
    parts.push(`${ties.length} ${ties.length === 1 ? "directory is" : "directories are"} claimed by two kinds and not read: ${named}; name the kind in a chant.workspace.json to read ${ties.length === 1 ? "it" : "them"}`);
    shorts.push(`${ties.length} tied`);
  }
  if (left) {
    parts.push(`${left} ${left === 1 ? "directory is" : "directories are"} left out as a module a member calls or inside another member`);
    shorts.push(`${left} left out`);
  }
  return parts.length ? { note: parts.join("; "), noteShort: shorts.join(" · ") } : {};
}

/**
 * Does `dir` hold a Kubernetes or Helm file: a Chart.yaml, a kustomization, or
 * a YAML file whose top level has an `apiVersion` and a `kind`? Sync and
 * read-only, no YAML parsed. The walk skips `node_modules`, `dist` and
 * directories whose names start with a dot, as chant's own discovery does, and
 * stops at the first hit or after {@link SCAN_ENTRIES} entries.
 */
export function hasKubernetesFilesIn(host: KubernetesScanHost, dir: string): boolean {
  let seen = 0;
  const walk = (at: string): boolean => {
    const entries = host.list(at);
    if (!entries) return false;
    const subdirs: string[] = [];
    for (const e of entries) {
      if (++seen > SCAN_ENTRIES) return false;
      if (e.isDir) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) subdirs.push(`${at}/${e.name}`);
        continue;
      }
      if (!e.isFile) continue;
      if (MARKER_NAMES.has(e.name)) return true;
      if (/\.ya?ml$/.test(e.name)) {
        const text = host.head(`${at}/${e.name}`);
        if (/^apiVersion:\s*\S/m.test(text) && /^kind:\s*\S/m.test(text)) return true;
      }
    }
    return subdirs.some(walk);
  };
  return walk(dir);
}
