/**
 * What the folder reader (src/folder-read-core.ts) asks of chant beyond the
 * Terraform reader: the document `chant workspace graph` prints for a folder,
 * and the graph of a chant project. src/folder-page/chant-workspace.ts gives
 * it from chant's browser entries. The page bundle leaves it out when the
 * chant it is built from has no such entry, and the reader then draws
 * Terraform folders and says what the others need.
 */
import type { GraphIR } from "@intentius/chant";
import type { ReadOnlyFs } from "@intentius/chant-lexicon-terraform/browser";
import type { EdgeLexicon } from "../chant-edges.ts";

export type Detail = 0 | 1 | 2 | 3;

/** What turns a kustomization or a chart into manifests. Absent, such a member is read unrendered and says so. */
export interface Renderers {
  /** Handed the command chant would run (`kustomize build '<dir>'`), answers what it prints. */
  kustomize?: (command: string) => Promise<{ stdout: string }>;
  /** Handed `helm`'s arguments (`template <name> <dir>`). */
  helm?: (args: string[]) => Promise<{ stdout: string }>;
}

/** One read of a chant project. */
export interface ProjectRequest {
  fs: ReadOnlyFs;
  /** The directory holding chant.config.*. */
  projectDir: string;
  /** The directory `chant graph` would be given: the source directory, or the project's own. Picked from the config when unset. */
  sourceRoot?: string;
  /** Directories inside it that other members own, absolute. */
  exclude?: readonly string[];
  detail: Detail;
}
export interface ProjectRead {
  ir: GraphIR;
  warnings: string[];
  config: Record<string, unknown>;
}
/** Runs a chant project's TypeScript and answers its graph. Throws, saying why, when it cannot. */
export type ProjectReader = (request: ProjectRequest) => Promise<ProjectRead>;

export interface ChantReaders {
  /** `chant workspace graph`'s document for `root`: the declared workspace, or with `discover` the members its kinds' probes find. */
  workspace(opts: { fs: ReadOnlyFs; root: string; detail: Detail; discover: boolean }): Promise<Record<string, unknown> & { warnings: string[] }>;
  /** The edge catalog and identities of a lexicon, for the lexicons serve loads (src/chant-edges.ts). */
  edges(lexicon: string): EdgeLexicon | undefined;
  /** Undefined where no chant project is run. */
  project?: ProjectReader;
}
