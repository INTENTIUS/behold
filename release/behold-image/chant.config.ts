// The behold container image's release: ghcr.io/intentius/behold, built
// from images/ (images/src declares it; chant renders the two Dockerfiles).
//
// The label of this release is a behold version already on npm. The cut
// builds both sets for linux/amd64 and linux/arm64 with
// BEHOLD_PACKAGE=@intentius/behold@<label>, so each image installs the
// published package at that version, and the engine from its GitHub release
// checked against images/engine-sums.json. The image's version label is the
// label too: chant passes CHANT_RELEASE_LABEL to a build only for a release
// that stamps a version, and this one stamps none.
//
// It is not a member of the release train. A train cuts every member before
// it publishes any, so an image cut beside behold would install the previous
// behold. This directory is a workspace of its own (chant.workspace.json here,
// kind workspace in the root's), so its releases keep their own ledger and the
// train leaves it out. .github/workflows/release-image.yml runs once the
// train finishes and releases the image of the behold version it published.
// By hand, for a behold already on npm:
//
//   just release-image <behold version>
//
// images/ is one of behold's sources (release/behold/chant.config.ts), so a
// change to the image alone releases a new behold, and its image follows.
// Every image carries a behold version of its own.
//
// Tags: <version> and latest for the Debian set, <version>-chainguard and
// chainguard for the Chainguard set, in one repository. Each push carries the
// release's provenance statement; no SBOM, as the Backstage image.
export default {
  release: {
    tag: "behold-image-v{version}",
    green: "forge-checks",
    sources: ["../../images"],
    images: [
      {
        name: "behold",
        dockerfile: "../../images/Dockerfile.behold",
        context: "../..",
        platforms: ["linux/amd64", "linux/arm64"],
        args: { BEHOLD_PACKAGE: "@intentius/behold@{label}" },
        labels: { "org.opencontainers.image.version": "{label}" },
      },
      {
        name: "behold-chainguard",
        dockerfile: "../../images/Dockerfile.beholdChainguard",
        context: "../..",
        platforms: ["linux/amd64", "linux/arm64"],
        args: { BEHOLD_PACKAGE: "@intentius/behold@{label}" },
        labels: { "org.opencontainers.image.version": "{label}" },
      },
    ],
    // The committed Dockerfiles are what images/src renders.
    check: ["cd ../../images && npm ci --no-audit --no-fund && npm run check"],
    publish: [
      { type: "oci", image: "dist/images/behold.tar", repository: "ghcr.io/intentius/behold", tags: ["{version}", "latest"], sbom: false },
      { type: "oci", image: "dist/images/behold-chainguard.tar", repository: "ghcr.io/intentius/behold", tags: ["{version}-chainguard", "chainguard"], sbom: false },
    ],
  },
};
