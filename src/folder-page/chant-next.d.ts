/**
 * The chant entries src/folder-page/chant-workspace.ts and project-build.ts
 * import that the pinned release does not have, typed by the parts behold
 * uses. Ambient, so the type check passes against the pin; the page bundle
 * leaves the importing module out when the entries are not there
 * (scripts/folder-page/local-chant.ts `hasWorkspaceReaders`). Remove each once
 * the pinned chant exports it.
 */
declare module "@intentius/chant/workspace/browser" {
  import type { GraphIR } from "@intentius/chant";
  import type { ReadOnlyFs } from "@intentius/chant-lexicon-terraform/browser";
  export interface MemberReaderInput {
    fs: ReadOnlyFs;
    config: unknown;
    detail: 0 | 1 | 2 | 3;
    member: { name: string; dir: string; kind: string };
  }
  export interface ChantMemberConfig {
    dir: string;
    workspace: string;
    exclude: string[];
  }
  export type MemberReader = (input: MemberReaderInput) => { ir: GraphIR; warnings: string[] } | Promise<{ ir: GraphIR; warnings: string[] }>;
  export function readWorkspaceGraph(opts: {
    fs: ReadOnlyFs;
    root: string;
    name?: string;
    kinds: readonly unknown[];
    readers: Readonly<Record<string, MemberReader>>;
    catalogs?: Readonly<Record<string, unknown>>;
    detail?: 0 | 1 | 2 | 3;
    discover?: "auto" | "always" | "never";
    chant?: string;
  }): Promise<Record<string, unknown> & { warnings: string[] }>;
}
declare module "@intentius/chant/browser-project" {
  import type { ReadOnlyFs } from "@intentius/chant-lexicon-terraform/browser";
  export interface SourceFilesOptions {
    projectRoot: string;
    config: Record<string, unknown>;
    excludeDirs?: readonly string[];
  }
  export function sourceFilesOf(fs: ReadOnlyFs, opts: SourceFilesOptions): string[];
  export function opFilesOf(fs: ReadOnlyFs, opts: SourceFilesOptions): string[];
  export function unavailableImports(messages: ReadonlyArray<{ text: string; location?: { file: string; line: number } | null }>): string[];
}
declare module "@intentius/chant-lexicon-k8s/browser" {
  import type { GraphIR } from "@intentius/chant";
  export function readK8sMemberGraph(opts: { fs: unknown; member: unknown; detail?: number; run?: (command: string) => Promise<{ stdout: string }> }): Promise<{ ir: GraphIR; warnings: string[] }>;
}
declare module "@intentius/chant-lexicon-helm/browser" {
  import type { GraphIR } from "@intentius/chant";
  export function readHelmMemberGraph(opts: { fs: unknown; member: unknown; detail?: number; run?: (args: string[]) => Promise<{ stdout: string }> }): Promise<{ ir: GraphIR; warnings: string[] }>;
}
declare module "@intentius/chant-lexicon-aws/browser" {
  import type { GraphIR } from "@intentius/chant";
  export function readCloudFormationMemberGraph(opts: { fs: unknown; member: unknown; detail?: number }): { ir: GraphIR; warnings: string[] };
}
declare module "@intentius/chant-lexicon-pulumi/browser" {
  import type { GraphIR } from "@intentius/chant";
  export function readPulumiMemberGraph(opts: { fs: unknown; member: unknown; detail?: number }): { ir: GraphIR; warnings: string[] };
}
declare module "@intentius/chant-lexicon-k8s/reference-catalog" {
  export const k8sReferenceCatalog: unknown;
}
declare module "@intentius/chant-lexicon-helm/reference-catalog" {
  export const helmReferenceCatalog: unknown;
}
declare module "@intentius/chant-lexicon-aws/reference-catalog" {
  export const awsReferenceCatalog: unknown;
}
declare module "@intentius/chant-lexicon-azure/reference-catalog" {
  export const azureReferenceCatalog: unknown;
}
declare module "@intentius/chant-lexicon-gcp/reference-catalog" {
  export const gcpReferenceCatalog: unknown;
}
declare module "@intentius/chant-lexicon-pulumi/reference-catalog" {
  export const PULUMI_REFERENCE_CATALOG: unknown;
}
declare module "@intentius/chant-lexicon-helm/workspace-kinds" {
  const kinds: unknown;
  export default kinds;
}
