// The VS Code extension's release. It is a workspace of its own
// (chant.workspace.json here, kind workspace in the root's), off behold's
// release train, so a cut that fails here holds back no other product. A
// maintainer runs `npx chant release cut <version>` and `npx chant release
// publish <version>` in this folder. The cut stamps the label into package.json, builds
// the extension (its reader and viewer come from the repository's src/, which
// an install at the repository root provides), packages the .vsix within its
// size budget, and runs the typecheck and the unit tests. The .vsix and
// checksums.txt go on the GitHub release vscode-behold-v<version>.
//
// The Visual Studio Marketplace and Open VSX are not targets yet: neither has
// its credentials set up (PUBLISHING.md).
export default {
  release: {
    tag: "vscode-behold-v{version}",
    green: "forge-checks",
    // The extension bundles behold's reader and viewer from the repository.
    sources: ["../../src", "../../scripts/build-viewer.mts"],
    version: { packages: ["."] },
    artifacts: [
      {
        name: "vsix",
        build: 'npm ci && npm run build && node scripts/package.mjs --out "dist/behold-$CHANT_RELEASE_LABEL.vsix"',
        outputs: ["dist/behold-{version}.vsix"],
      },
      { name: "vsix-checksums", checksums: "dist/checksums.txt", of: ["vsix"] },
    ],
    check: ["npm run tsc", "npm test"],
    publish: [
      {
        type: "forge",
        forge: "github",
        repo: "INTENTIUS/behold",
        assets: ["artifact:vsix", "artifact:vsix-checksums"],
        notes: { before: "VS Code extension {version}", generate: "commits" },
        latest: false,
        sbom: false,
      },
    ],
  },
};
