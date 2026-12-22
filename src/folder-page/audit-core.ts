/**
 * behold#1345: the picked folder's audit, computed in the page: the report
 * `chant audit <dir> --format json` prints, and each file's fix diff, from
 * chant's own `@intentius/chant/audit/browser`.
 *
 * chant asks for the lexicons whose checks a folder's files want, and a
 * lexicon's checks are large, so they are loaded by what the files are: an
 * audit with no lexicon names the files no one claimed and the lexicon each
 * wants, those are loaded, and the audit runs again with them.
 *
 * Pure: the caller loads modules, and hands the parser.
 */

export interface AuditModules {
  /** An export of chant, by its specifier. Throws when this build does not carry it. */
  load(specifier: string): Promise<Record<string, unknown>>;
  /** Whether this build carries a specifier. */
  has(specifier: string): boolean;
  /** The HCL parser, asked for when the folder holds Terraform. */
  hcl2json?(): Promise<unknown>;
  /** The chant version the report names. */
  chant: string;
}

export interface AuditFinding {
  checkId: string;
  severity: "error" | "warning" | "info";
  message: string;
  file: string;
  entity?: string;
  line?: number;
  lexicon: string;
  tier: string;
  title?: string;
  remediation?: string;
}

export interface AuditReport {
  status: string;
  summary: { total: number; errors: number; warnings: number; infos: number };
  findings: AuditFinding[];
  unclaimed?: { path: string; lexicon: string }[];
  truncated?: { limit: number };
  skipped?: { lexicon?: string; reason?: string; ids?: string[]; needs?: string }[];
  snapshot?: { files?: string[] };
  quickWins?: { file: string; diff?: string; addressed?: { id?: string }[] }[];
}

const CHECKS = (lexicon: string): string => `@intentius/chant-lexicon-${lexicon}/lint/browser`;
/** Lexicons a file wants besides the one named: Forgejo's workflows are checked with github's rules too, and a Config Connector manifest is gcp's. */
const CONFIG_CONNECTOR = /cnrm\.cloud\.google\.com/;

/** Audit the folder at `root` of `files` (absolute path to text). */
export async function auditFiles(files: Readonly<Record<string, string>>, root: string, m: AuditModules): Promise<AuditReport> {
  const audit = (await m.load("@intentius/chant/audit/browser")) as { memoryFs(files: Readonly<Record<string, string>>): unknown; auditFolder(o: Record<string, unknown>): Promise<AuditReport> };
  const fs = audit.memoryFs(files);
  const held = new Map<string, unknown>();
  let hcl2json: unknown;
  const also = (u: { path: string; lexicon: string }): string[] => (u.lexicon === "forgejo" ? ["github"] : u.lexicon === "k8s" && CONFIG_CONNECTOR.test(files[`${root}/${u.path}`] ?? "") ? ["gcp"] : []);
  for (;;) {
    const report = await audit.auditFolder({ fs, root, lexicons: [...held.values()], toolVersion: m.chant, ...(hcl2json ? { hcl2json } : {}) });
    const wanted = [...new Set((report.unclaimed ?? []).flatMap((u) => [u.lexicon, ...also(u)]))].filter((l) => !held.has(l) && m.has(CHECKS(l)));
    if (!wanted.length) return { ...report, status: "ok" };
    for (const l of wanted) held.set(l, (await m.load(CHECKS(l)))[`${l}AuditLexicon`]);
    if (wanted.includes("terraform")) hcl2json = await m.hcl2json?.();
  }
}
