/**
 * chant's readers for a picked folder, wired as `chant workspace graph` wires
 * them: each lexicon's kinds file, its member reader and its reference
 * catalog. Everything here is chant's own code run in the page; behold only
 * hands it the files, the renderers and the runner of a chant project.
 */
import { readWorkspaceGraph, type ChantMemberConfig, type MemberReader } from "@intentius/chant/workspace/browser";
import { readTerraformGraph, type Hcl2Json, type TerraformRootConfig } from "@intentius/chant-lexicon-terraform/browser";
import { TERRAFORM_REFERENCE_CATALOG } from "@intentius/chant-lexicon-terraform/behaviour/reference-catalog";
import { readK8sMemberGraph } from "@intentius/chant-lexicon-k8s/browser";
import { k8sReferenceCatalog } from "@intentius/chant-lexicon-k8s/reference-catalog";
import { readHelmMemberGraph } from "@intentius/chant-lexicon-helm/browser";
import { helmReferenceCatalog } from "@intentius/chant-lexicon-helm/reference-catalog";
import { readCloudFormationMemberGraph } from "@intentius/chant-lexicon-aws/browser";
import { azureReferenceCatalog } from "@intentius/chant-lexicon-azure/reference-catalog";
import { gcpReferenceCatalog } from "@intentius/chant-lexicon-gcp/reference-catalog";
import { awsReferenceCatalog } from "@intentius/chant-lexicon-aws/reference-catalog";
import { readPulumiMemberGraph } from "@intentius/chant-lexicon-pulumi/browser";
import { PULUMI_REFERENCE_CATALOG } from "@intentius/chant-lexicon-pulumi/reference-catalog";
import terraformKinds from "@intentius/chant-lexicon-terraform/workspace-kinds" with { type: "json" };
import k8sKinds from "@intentius/chant-lexicon-k8s/workspace-kinds" with { type: "json" };
import helmKinds from "@intentius/chant-lexicon-helm/workspace-kinds" with { type: "json" };
import awsKinds from "@intentius/chant-lexicon-aws/workspace-kinds" with { type: "json" };
import pulumiKinds from "@intentius/chant-lexicon-pulumi/workspace-kinds" with { type: "json" };
import sqlKinds from "@intentius/chant-lexicon-sql/workspace-kinds" with { type: "json" };
import { CHANT_RELEASE } from "../chant-release.ts";
import type { EdgeLexicon } from "../chant-edges.ts";
import { redactSensitiveSources } from "../terraform-redact.ts";
import type { ChantReaders, ProjectReader, Renderers } from "./chant-readers.ts";

const memberOf = (config: unknown): unknown => (config as { member: unknown }).member;

/** The lexicons behold installs beside itself, whose plugins serve's edge pass loads (src/chant-edges.ts). helm is not one. k8s's `nodeIdentities` names objects read from a cluster (`nativeId`, a uid), which a folder's graph has none of. */
const EDGES: Record<string, EdgeLexicon> = {
  terraform: { name: "terraform", referenceCatalog: TERRAFORM_REFERENCE_CATALOG },
  k8s: { name: "k8s", referenceCatalog: k8sReferenceCatalog, indexIdentity: {} },
  aws: { name: "aws", referenceCatalog: awsReferenceCatalog, indexIdentity: {} },
  pulumi: { name: "pulumi", referenceCatalog: PULUMI_REFERENCE_CATALOG },
};

export function chantReaders(opts: { hcl2json: Hcl2Json; render?: Renderers; project?: ProjectReader }): ChantReaders | undefined {
  const { hcl2json, render, project } = opts;
  const readers: Record<string, MemberReader> = {
    terraform: async ({ fs, config, detail, member }) => {
      const c = config as { roots: Record<string, TerraformRootConfig>; moduleRoot?: string; binary?: string };
      const read = await readTerraformGraph({ fs, hcl2json, projectRoot: member.dir, roots: c.roots, moduleRoot: c.moduleRoot, ...(c.binary ? { binary: c.binary } : {}), detail } as Parameters<typeof readTerraformGraph>[0]);
      // As a loose folder's: a sensitive default never reaches a card.
      return { ir: redactSensitiveSources(read.ir as never) as never, warnings: read.warnings };
    },
    k8s: ({ fs, config, detail }) => readK8sMemberGraph({ fs, member: memberOf(config), detail, ...(render?.kustomize ? { run: render.kustomize } : {}) }),
    helm: ({ fs, config, detail }) => readHelmMemberGraph({ fs, member: memberOf(config), detail, ...(render?.helm ? { run: render.helm } : {}) }),
    aws: ({ fs, config, detail }) => readCloudFormationMemberGraph({ fs, member: memberOf(config), detail }),
    pulumi: ({ fs, config, detail }) => readPulumiMemberGraph({ fs, member: memberOf(config), detail }),
    ...(project
      ? {
          chant: async ({ fs, config, detail }) => {
            const c = config as ChantMemberConfig;
            const read = await project({ fs, projectDir: c.dir, sourceRoot: c.dir, exclude: c.exclude.map((d) => `${c.dir === "/" ? "" : c.dir}/${d}`), detail });
            return { ir: read.ir, warnings: read.warnings };
          },
        }
      : {}),
  };
  return {
    workspace: ({ fs, root, detail, discover }) =>
      readWorkspaceGraph({
        fs,
        root,
        detail,
        discover: discover ? "always" : "never",
        chant: CHANT_RELEASE.version,
        kinds: [terraformKinds, k8sKinds, helmKinds, awsKinds, pulumiKinds, sqlKinds],
        readers,
        catalogs: { terraform: TERRAFORM_REFERENCE_CATALOG, k8s: k8sReferenceCatalog, helm: helmReferenceCatalog, aws: awsReferenceCatalog, azure: azureReferenceCatalog, gcp: gcpReferenceCatalog, pulumi: PULUMI_REFERENCE_CATALOG },
      }),
    edges: (lexicon) => EDGES[lexicon],
    ...(project ? { project } : {}),
  };
}
