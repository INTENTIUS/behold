/**
 * What behold's two image sets share: the stages of one image on a base.
 * src/behold.ts declares the Debian set and src/chainguard.ts the Chainguard
 * set. chant's productImageStages writes both: the engine fetched in a stage
 * of its own and checked against its release's SHA256SUMS and the sums
 * recorded here, the pinned Node base with git, CA certificates and
 * `safe.directory '*'`, and behold installed from npm under /opt/behold.
 *
 * Here behold changes three things in what chant writes, after its steps:
 *   - Both sets end as user 65532. chant ends a Debian image as root and has
 *     no option for another user, so the Debian set gets the USER line here.
 *   - The entrypoint is images/entrypoint.sh, which finds or fetches terraform
 *     and runs behold, so `docker run IMAGE cold-start .` works.
 *   - A local build can put an engine it built in place of the release's.
 *   - images/aws-standin.sh stands in for aws and aws-iam-authenticator, last
 *     on PATH: it answers the EKS sign-in `aws eks get-token` with
 *     `behold eks-token`, so a kubeconfig or kubernetes provider that signs
 *     in that way works in the image (src/eks-token.ts). BEHOLD_AWS_STANDIN
 *     names its directory, which behold's own look-ups for aws pass over.
 *
 * Versions come from behold itself: the engine from ENGINE_VERSION in
 * src/cold-start-run.ts, the AWS lister from the root package-lock.json.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { productImageStages, type CiImageBase, type CiImageStage, type CiImageStep } from "@intentius/chant/ci-image";

const repo = join(import.meta.dirname, "..", "..");

/** The engine version behold pins, read from its one source. */
export const ENGINE_VERSION = /export const ENGINE_VERSION = "([^"]+)"/.exec(readFileSync(join(repo, "src", "cold-start-run.ts"), "utf8"))![1]!;

/**
 * Each engine release's sums by version and architecture, copied from its
 * SHA256SUMS into images/engine-sums.json; chant records none past 0.31.0.
 * The release that moves ENGINE_VERSION adds its line there.
 */
const ENGINE_SUMS: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(import.meta.dirname, "..", "engine-sums.json"), "utf8"));

/** The pinned engine's sums for both architectures, or a stop naming the version that needs them. */
export function engineSums(version: string, sums: Record<string, Record<string, string>> = ENGINE_SUMS): { amd64: string; arm64: string } {
  const s = sums[version];
  const ok = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  if (!s || !ok(s.amd64) || !ok(s.arm64)) {
    throw new Error(`images/engine-sums.json has no amd64 and arm64 sums for engine ${version}: add the sums for ${version} from its release's SHA256SUMS`);
  }
  return { amd64: s.amd64, arm64: s.arm64 };
}

/** The AWS lister behold is tested with: the version in the root lock file. */
const LEXICON_AWS: string = JSON.parse(readFileSync(join(repo, "package-lock.json"), "utf8")).packages["node_modules/@intentius/chant-lexicon-aws"].version;

/** Both sets run as this uid: the Chainguard node image's own, so docs and volumes are the same for both. */
export const IMAGE_USER = "65532";

/** Where behold, its modules and the image's scripts live. */
const PREFIX = "/opt/behold";

/** The stand-in for aws and aws-iam-authenticator: last on PATH. */
const STANDIN = `${PREFIX}/image/standin`;

/** The cache volume: answers, plans, providers and a fetched terraform. A new named volume copies its modes, so any --user writes it. */
const CACHE = "/var/cache/behold";

export type ImageBase = "debian" | "chainguard";

/**
 * What the npm install leaves that behold never reads, removed in the same
 * layer. wasm-core ships four builds and behold loads only its default one
 * (the package root's index.js and lbug_wasm_worker.js), so the
 * multithreaded, sync and nodejs builds go. Source maps, type declarations,
 * markdown and test folders of dependencies go too; chant and its lexicons
 * (@intentius) and typescript keep every file, since chant reads its own at
 * run time. npm's cache and its error log go last.
 */
const PRUNE = [
  `cd ${PREFIX}/node_modules`,
  "rm -rf @ladybugdb/wasm-core/multithreaded @ladybugdb/wasm-core/sync @ladybugdb/wasm-core/nodejs",
  "find . -name '*.map' -type f -delete",
  "find . \\( -path ./typescript -o -path ./@intentius \\) -prune -o -type f \\( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -iname '*.md' \\) -print | xargs rm -f",
  "find . \\( -path ./typescript -o -path ./@intentius \\) -prune -o -type d \\( -name test -o -name tests -o -name __tests__ \\) -print | xargs rm -rf",
  "rm -rf /tmp/.npm /tmp/npm.err /root/.npm",
  "cd /",
].join(" && ");

/**
 * The stages of the behold image on one base.
 *
 * Build arguments:
 *   CHANT_RELEASE_LABEL  the behold version: npm installs @intentius/behold at it, and the version label reads it.
 *   BEHOLD_PACKAGE       a packed behold in the build context (/ctx/<file>.tgz) in place of the npm release.
 *   BEHOLD_EXTRA         more packages for the same install, such as a packed chant (/ctx/<file>.tgz).
 *   ENGINE_FILE          an engine in the build context to use in place of the release's.
 *   TERRAFORM_VERSION    a terraform to carry in the image. Empty (the default): none, and the entrypoint fetches one.
 */
export function beholdStages(base: ImageBase): CiImageStage[] {
  const engine = { tool: "choudoufu" as const, version: ENGINE_VERSION, sha256: engineSums(ENGINE_VERSION), link: false };
  const stages = productImageStages({
    name: "behold",
    product: "behold",
    description: `behold with its engine (choudoufu ${ENGINE_VERSION}), git and the listers for AWS, Azure, Google Cloud, Kubernetes and Cloudflare, for Cold Start${base === "chainguard" ? ", on Chainguard images" : ""}`,
    source: "https://github.com/INTENTIUS/behold",
    tools: [engine],
    base: base satisfies CiImageBase,
    packages: ["apt:tini", "apk:tini=0.19.0-r6"],
    env: [
      `XDG_CACHE_HOME=${CACHE}/cache`,
      `XDG_DATA_HOME=${CACHE}/data`,
      `TF_PLUGIN_CACHE_DIR=${CACHE}/plugins`,
      // The serve answers outside the container; the docs publish its port on 127.0.0.1 only.
      "BEHOLD_HOST=0.0.0.0",
      // behold says the lines it prints in the image's terms: the docker run line, terraform -chdir, the cache volume.
      "BEHOLD_IMAGE=1",
    ],
    args: ["BEHOLD_PACKAGE", "BEHOLD_EXTRA", "ENGINE_FILE", "TERRAFORM_VERSION"],
    steps: [
      { run: `mkdir -p ${CACHE}/cache ${CACHE}/data ${CACHE}/plugins && chmod 1777 ${CACHE} ${CACHE}/cache ${CACHE}/data ${CACHE}/plugins` },
      { copy: `--chmod=0755 images/entrypoint.sh images/terraform.mjs ${PREFIX}/image/` },
      { copy: `--chmod=0755 images/aws-standin.sh ${STANDIN}/aws` },
      { run: `ln -s aws ${STANDIN}/aws-iam-authenticator` },
    ],
    bundle: {
      prefix: PREFIX,
      mountContext: true,
      npm: `"\${BEHOLD_PACKAGE:-@intentius/behold@\${CHANT_RELEASE_LABEL}}" \${BEHOLD_EXTRA} @intentius/chant-lexicon-aws@${LEXICON_AWS}`,
      // In the install's own layer, so the image never holds them: what nothing reads at run time.
      check: [PRUNE, "behold --version"],
    },
  });
  const final = stages[stages.length - 1]!;
  // chant ends with ENTRYPOINT [] (Chainguard), CMD and USER (Chainguard); behold's own close replaces them.
  final.steps = final.steps.filter((s: CiImageStep) => s.entrypoint === undefined && s.cmd === undefined && s.user !== IMAGE_USER);
  const released = `${PREFIX}/choudoufu-${ENGINE_VERSION}/choudoufu`;
  final.steps.push(
    {
      run:
        `--mount=type=bind,target=/ctx e=${released}; ` +
        `if [ -n "$ENGINE_FILE" ]; then install -D -m 0755 "/ctx/$ENGINE_FILE" ${PREFIX}/engine-local/choudoufu && e=${PREFIX}/engine-local/choudoufu; fi; ` +
        `test -x "$e" && ln -sf "$e" /usr/local/bin/choudoufu`,
    },
    // The one switch for a terraform in the image: the entrypoint's own fetch, run at build time.
    { run: `if [ -n "$TERRAFORM_VERSION" ]; then node ${PREFIX}/image/terraform.mjs --install ${PREFIX}/terraform && ln -sf ${PREFIX}/terraform/terraform-$TERRAFORM_VERSION/terraform /usr/local/bin/terraform && terraform version; fi` },
    { env: `CHANT_IMAGE_USER=${IMAGE_USER}` },
    { env: `BEHOLD_AWS_STANDIN=${STANDIN}` },
    { env: `PATH=$PATH:${STANDIN}` },
    { expose: "4600" },
    { entrypoint: `["/usr/bin/tini", "-g", "--", "${PREFIX}/image/entrypoint.sh"]` },
    { cmd: '["--help"]' },
    { user: IMAGE_USER },
  );
  return stages;
}
