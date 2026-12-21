# behold — live control plane on chant. `just` with no target lists everything.

default:
    @just --list

# Install behold's dependencies.
install:
    npm install

# Typecheck.
tsc:
    npm run tsc

# Typecheck against the chant floor package.json DECLARES, not the lockfile's
# resolution — the check that would have caught #108, and the ^0.32.0 floor that
# made #98/#100's resource rollup unreachable. Reinstalls chant; run `install`
# after to get the lockfile's version back.
tsc-floor:
    bash scripts/typecheck-floor.sh

# Unit tests, with the reporter's full output kept in vitest.log (gitignored).
# #334's one-shot first-run failures kept losing the failing file's name to
# the terminal buffer; the log is what names it. The exit code is vitest's.
test:
    #!/usr/bin/env bash
    set -o pipefail
    npm test 2>&1 | tee vitest.log

# Build the CLI bundle (dist/cli.js).
build:
    npm run build

# Fail when a tracked picture, video or PDF is not an LFS pointer, or a binary
# blob added since origin/main is over 512 KB. Pass BASE HEAD to check a commit.
lfs-check *args:
    bash scripts/lfs-check.sh {{args}}

# Pack the npm package and fail when a picture or PDF in it is an LFS pointer.
pack-lfs-check:
    bash scripts/pack-lfs-check.sh

# tsc + tests + build + the two LFS checks — the fast local gate.
check: tsc test build lfs-check pack-lfs-check

# Start behold's release train: dispatch release.yml, chant release's train
# workflow, from main. It takes main's head once its checks are green and
# releases every product that changed since its last release (the npm package
# and the plugin surfaces, chant.workspace.json's members), each at its own
# label: `auto` takes each level from its conventional commits, `minor` gives
# every product one, `kubectl-behold=minor` names one. No version-bump PR comes
# first: the cut stamps each label into the files that carry it.
#   just release
#   just release "behold=minor"
release levels="auto":
    gh workflow run release.yml --ref main -f levels="{{levels}}"

# Release the container image (ghcr.io/intentius/behold) of a behold version
# already on npm. release-image.yml does this by itself after each train that
# releases behold; run it for the first image or to release one again.
#   just release-image 0.35.0
release-image version:
    gh workflow run release-image.yml --ref main -f version="{{version}}"

# The train's plan from this checkout: the products and labels the next
# release would cut. Cuts, tags and pushes nothing.
release-plan:
    npx chant workspace train cut release

# Render .github/workflows/release.yml from chant.config.ts. Never edit that file by hand.
release-workflow:
    npx chant release workflow

# Install the example project's chant + aws lexicon (behold shells the project's
# own chant, so this decides the chant version under test).
example-install:
    npm --prefix example install

# Serve a chant project read-only → http://localhost:4600. One server, one SPA.
# Pass an env for the live drift overlay (queries the cloud, needs creds); omit it
# for the source graph. Defaults to the bundled example (run `example-install` first).
#   just serve                 # source graph
#   just serve example prod    # live overlay
serve project="example" env="":
    npm run dev -- serve {{project}} {{ if env != "" { "--env " + env } else { "" } }}

# Serve one catalog entry from this checkout (#388) — the workbench estates in
# workbench.json as readily as the bundled demos. `behold demo --list` names
# them and says which are ready; an entry whose sibling checkout is missing
# says so instead of failing halfway.
#   just example                      # terralith-4
#   just example name="waterpark"
example name="terralith-4":
    npm run dev -- demo {{name}}

# End-to-end: install the example's chant, build behold, serve it, assert the API.
# Auto-detects AWS creds — exercises /api/overlay when present, /api/graph when not.
e2e:
    bash e2e/run.sh

# behold#994: a pulumi member in a chant workspace (e2e/fixtures/pulumi-workspace,
# a checked-in stack export) renders as its resources, neutral, not as an
# unreadable box. No cloud, no Pulumi; needs the pulumi lexicon the fixture pins beside behold.
e2e-pulumi-workspace:
    bash e2e/lib/safe-env.sh bash e2e/pulumi-workspace-e2e.sh

# behold#999: adopt a stock Pulumi stack into plunge over a real chant and
# serve, plunge replaced by e2e/fixtures/adopt-pulumi/plunge. Asserts the
# report lists every resource with its fate and that nothing is written before
# a person runs the confirm line. Needs the pulumi lexicon
# (BEHOLD_E2E_PULUMI_LEXICON to point at chant's lexicons/pulumi).
e2e-adopt-pulumi:
    bash e2e/lib/safe-env.sh bash e2e/adopt-pulumi-e2e.sh

# behold#999: adopt a Terraform root into choudoufu over a real chant and serve,
# choudoufu replaced by e2e/fixtures/adopt/choudoufu. Asserts the report lists
# every resource with its fate and that nothing is written before approval.
# Needs a chant at the adoption report's floor (BEHOLD_E2E_CHANT_PKG to point at one).
e2e-adopt:
    bash e2e/lib/safe-env.sh bash e2e/adopt-terraform-e2e.sh

# End-to-end (#59, epic #54's definition of done): the unified component view
# (waves + live status + CI + resources) against a real project — loomster on
# Floci. Needs loomster checked out and its Floci already up (`just local-up`
# in loomster) — this never boots or installs loomster itself.
e2e-floci:
    bash e2e/lib/safe-env.sh bash e2e/component-view-floci-e2e.sh

# behold#100 (B·aws, chant epic #1198): the AWS lane's acceptance run — component
# status painted from the #98 resource rollup (not CFN stack status), the live
# overlay, and the nested architecture diagram, all against one running estate.
# Needs a deployed AWS project and its Floci already up; boots neither.
#   just e2e-aws-logical
#   BEHOLD_E2E_PROJECT=/path/to/example just e2e-aws-logical
e2e-aws-logical:
    bash e2e/lib/safe-env.sh bash e2e/aws-logical-floci-e2e.sh

# behold#126 (B·azure, chant epic #1200 / E slot chant#1214): the Azure lane's
# acceptance run. Same three assertions as e2e-aws-logical, against floci-az —
# but the rollup clause bites harder here: Azure has no deploy object, so the
# #98 rollup is the ONLY status source and nothing can mask a defect in it.
# Needs a deployed azure project and its floci-az already up; boots neither.
#   just e2e-azure-logical
#   BEHOLD_E2E_PROJECT=/path/to/example just e2e-azure-logical
e2e-azure-logical:
    bash e2e/lib/safe-env.sh bash e2e/azure-logical-floci-e2e.sh

# behold#126 (B·gcp, chant epic #1199 / E slot chant#1211): the GCP lane's
# acceptance run, against floci-gcp. Asserts the project/location diagram and,
# unlike the other two, asserts network containment is ABSENT — floci-gcp
# emulates no compute networking, so subnet boxes would stay empty (#101).
# Needs a deployed gcp project and its floci-gcp already up; boots neither.
# Note chant#1431: `chant emulator up --lexicon gcp` leaves GCP_ENDPOINT_URL
# unset, so the script exports it itself.
#   just e2e-gcp-logical
#   BEHOLD_E2E_PROJECT=/path/to/example just e2e-gcp-logical
e2e-gcp-logical:
    bash e2e/lib/safe-env.sh bash e2e/gcp-logical-floci-e2e.sh

# behold#148 (the CC join, chant epic #1198's "one graph" bar): the
# mixed-substrate acceptance run against chant's cc-aws-canonical on Floci.
# Asserts what the other three logical runs only print — the k8s half nests
# INSIDE the managed-cluster box (#142), one root, and the runtime tier is
# honest below the declaration boundary (#144). Needs the estate deployed and
# its Floci already up (chant test/aws-cc-e2e.sh steps 0-3 are the recipe;
# export the same AWS_ENDPOINT_URL + KUBECONFIG); boots neither.
#   just e2e-cc-logical
#   BEHOLD_E2E_PROJECT=/path/to/deployed/copy just e2e-cc-logical
e2e-cc-logical:
    bash e2e/lib/safe-env.sh bash e2e/cc-logical-floci-e2e.sh

# behold#146 (the helm lane): artifact presence + the logical release box,
# against a chart project on a k3d cluster. Installs (and uninstalls) the
# release itself; boots nothing else. Needs a chant ≥ #1516
# (observedArtifacts) and the project's declared kube context reachable.
#   BEHOLD_E2E_PROJECT=/path BEHOLD_E2E_CHART=./chart BEHOLD_E2E_RELEASE=name just e2e-helm-logical
e2e-helm-logical:
    bash e2e/lib/safe-env.sh bash e2e/helm-logical-k3d-e2e.sh

# behold#256 (the GitOps lane): the flux-estate demo driven headless against a
# REAL Flux — the estate lenses (#241) and the health verdicts (#238) asserted
# where the interesting states actually exist. Unlike every other e2e-* recipe
# this one BOOTS its substrate: a scratch k3d cluster named behold-flux-e2e,
# Flux from the pinned release manifest (no flux CLI), the control plane built
# by its own chant. One trap deletes the cluster on any exit, and it refuses to
# start if that name is already taken — no existing cluster is ever touched.
# Needs docker + k3d + kubectl and a reachable github.com (the estate's
# GitRepository is a real remote); SKIPs with exit 0 if any is missing.
#   just e2e-flux-estate
e2e-flux-estate:
    bash e2e/lib/safe-env.sh bash e2e/flux-estate-k3d-e2e.sh

# behold#998: streamed drift in the choudoufu-estate demo. The demo's own setup
# (a scratch floci, choudoufu init, the monolith applied), served with a fake
# chant for the streamed drift read only (e2e/fixtures/fake-chant-drift), and
# the monolith's cards watched in a headless browser as they change colour one
# by one. Needs Docker, choudoufu and a Chrome or playwright's chromium;
# SKIPs with exit 0 without Docker or choudoufu.
#   just e2e-streamed-drift
e2e-streamed-drift:
    bash e2e/lib/safe-env.sh bash e2e/streamed-drift-e2e.sh

# behold#1000: the multi-engine three-cloud demo. dns and gcp on chant, azure
# on choudoufu, aws a Pulumi program on plunge (a fake plunge here,
# e2e/fixtures/multi-engine-demo/bin). Asserts one composed graph with a card
# from every engine, an out-of-band edit per engine turning that card from in
# sync to drifted, and one change set with a part per engine under one digest
# that a moved part in any engine refuses whole. Then the three-cloud change
# set e2e, which reads the same document part by part. Needs Docker and
# choudoufu (SKIPs with exit 0 without them); the example copy installs chant
# 0.124.58 from npm. The live run (a real plunge, the emulators,
# `front-door.ts oob-edit <member>`) is the maintainer's.
e2e-multi-engine:
    bash e2e/lib/safe-env.sh bash e2e/multi-engine-demo-e2e.sh
    bash e2e/lib/safe-env.sh bash e2e/three-cloud-change-set-e2e.sh

# behold#1161: record the ask demo's loop into ask-demo/narration.json, and
# the estate it answered from into ask-demo/estate/ (behold#1163). Boots
# example-three-cloud on floci, floci-az and floci-gcp, makes a bucket and a
# role outside it, indexes the account with `behold index aws` and a kind
# cluster with `behold index kubernetes`, serves the estate, and asks each
# question in scripts/ask-demo/questions.ts through `behold mcp`. Prints a
# verdict line per question; one that errors or answers nothing is dropped.
# Needs Docker, kind, kubectl, the aws CLI, choudoufu v0.22.0+ (CHOUDOUFU_BIN)
# and plunge (PLUNGE_BIN). Names and ports: scripts/ask-demo/scratch.ts.
ask-demo-record *args:
    bash e2e/lib/safe-env.sh npx tsx scripts/ask-demo/record.ts {{args}}

# behold#1202: the ask demo's SSH question reads a real AWS account's
# us-west-2 once, with the default profile (so not under safe-env.sh). It
# refuses unless the region holds only its default security groups, makes
# behold-ask-demo-ssh (tcp 22) and behold-ask-demo-web (tcp 443) open to
# 0.0.0.0/0 in the default VPC, indexes the region's groups and ingress rules,
# deletes both groups, and writes ask-demo/real-aws/index-version.json with
# the account id redacted. Needs `npm i --no-save @aws-sdk/credential-providers@3`
# beside behold first, for chant's lister to read the default profile.
# A person runs this: read a real AWS account's security group rules for the ask demo.
ask-demo-read-real-aws *args:
    npx tsx scripts/ask-demo/real-aws.ts {{args}}

# behold#1174: fill the replies in ask-demo/narration.json again from the
# templates in scripts/ask-demo/questions.ts and each turn's recorded rows.
# No emulators; nothing but the replies changes. Fails naming a turn whose
# template no longer fills.
ask-demo-refill *files:
    npx tsx scripts/ask-demo/refill.ts {{files}}

# behold#1163: the ask demo page as a static bundle in dist-ask-demo/ (or the
# folder given): ask-demo/narration.json played over the estate the recorder
# kept in ask-demo/estate/, LadybugDB's WebAssembly build for a visitor's
# Cypher, and an assets-only Worker config. Deploy with
# `just ask-demo-deploy`.
ask-demo-bundle out="dist-ask-demo":
    npx tsx scripts/ask-demo/bundle.ts --out {{out}}

# behold#1164: check the ask demo bundle as the Worker serves it. Serves
# dist-ask-demo/ with `wrangler dev` (or `--serve static`), GETs the page,
# narration.json and the WebAssembly worker, then plays a loop in headless
# Chrome and asks a visitor's query. Fails on a missing file, a request that
# leaves the bundle, or a content security policy violation. After a deploy:
#   just ask-demo-check --url https://behold-ask-demo.intentius.workers.dev
ask-demo-check *args:
    npx tsx scripts/ask-demo/check.ts {{args}}

# behold#1164: build the ask demo bundle and deploy it as the
# behold-ask-demo Worker (https://behold-ask-demo.intentius.workers.dev).
# A person runs this, logged in to Cloudflare with `npx wrangler login`.
ask-demo-deploy:
    npx tsx scripts/ask-demo/bundle.ts --out dist-ask-demo
    cd dist-ask-demo && npx --yes wrangler@4.156.2 deploy

# behold#1319: the folder page as a static bundle in dist-folder-page/ (or the
# folder given): the SPA in folder mode, folder.js (chant's Terraform reader,
# behold's passes and painter, bundled for the browser), the HCL parser's
# WebAssembly, and the _headers its content security policy is served with.
folder-page-bundle out="dist-folder-page":
    npx tsx scripts/folder-page/bundle.ts --out {{out}}

# behold#1319: check the folder page bundle. Without --url it serves
# dist-folder-page/ (or the folder given) with scripts/serve-static.mjs, or
# `--serve wrangler`, checks the sizes, the files and their headers, then picks
# src/__fixtures__/terraform-estate in headless Chrome and checks the graph and
# every request. `--offline` stops after the files. After a deploy:
#   just folder-page-check --url https://behold-folder.intentius.workers.dev
folder-page-check *args:
    npx tsx scripts/folder-page/check.ts {{args}}

# behold#1319: build the folder page and deploy it as the behold-folder Worker
# (https://behold-folder.intentius.workers.dev). A person runs this, logged in
# to Cloudflare with `npx wrangler login`.
folder-page-deploy:
    npx tsx scripts/folder-page/bundle.ts --out dist-folder-page
    cd dist-folder-page && npx --yes wrangler@4.156.2 deploy

# behold#490: terragucci's example painted from example-terragucci-reports,
# through the real server and the real Terraform read. Needs TERRAGUCCI (a
# terragucci checkout) and the terraform lexicon beside behold; skips without.
#   TERRAGUCCI=../terragucci just e2e-terragucci
e2e-terragucci:
    bash e2e/lib/safe-env.sh bash e2e/terragucci-e2e.sh

# behold#269 (the GitOps lane, Argo half): the argo-estate demo driven headless
# against a REAL Argo CD — the Argo joins (#222/#235), the estate lenses (#241)
# and #238's health/sync mapping asserted in front of an application controller
# instead of fixtures. Boots its own substrate: a scratch k3d cluster named
# behold-argo-e2e, Argo from the pinned core-install manifest (the reconciler
# only — no argocd CLI, no UI), the control plane built by its own chant. One
# trap deletes the cluster on any exit, and it refuses to start if that name is
# already taken — no existing cluster is ever touched. Needs docker + k3d +
# kubectl and a reachable github.com (both Applications sync a real remote);
# SKIPs with exit 0 if any is missing.
#   just e2e-argo-estate
e2e-argo-estate:
    bash e2e/lib/safe-env.sh bash e2e/argo-estate-k3d-e2e.sh

# behold#165 (the executor contract): the REAL forge. Serves example-ci, whose
# .behold.json designates prod to .github/workflows/behold-e2e-dispatch.yml,
# and drives dispatch → follow → lost → re-adopt (by request and through a
# restart) against GitHub through YOUR gh login. Creates nothing on the forge
# but runs of a workflow that sleeps; applies nothing anywhere. SKIPs with
# exit 0 without gh/login, or until the workflow is on the default branch.
#   just e2e-ci-github
e2e-ci-github:
    bash e2e/ci-executor-github-e2e.sh

# behold#391 (M5 of #386): the workbench catalog itself. Every entry in
# workbench.json — this checkout's, not the package's — loaded through
# `behold demo <entry> <tmp target>` on its own port from 4720 up, asserted
# over /api/graph and, for a live entry, /api/overlay; the terralith adopted
# from a stock apply asserted before and after a `choudoufu live-import` the
# script runs BY HAND in the target, the way a person would. Each entry's
# scratch emulator is torn down through the scripts/down.sh its own up script
# wrote — never `docker rm` by pattern — and a left-behind behold-wb-* fails
# the run. An entry whose requirement is missing (a binary, a sibling
# checkout, the optional Terraform lexicon) prints its reason and is skipped,
# so in CI every entry skips and this exits 0. `fountain-ops` is skipped by
# name everywhere: its setup boots a five-minute k3d cluster in your working
# copy and switches your kubectl context.
#   just e2e-workbench
#   BEHOLD_E2E_ONLY="terralith-1 waterpark" just e2e-workbench
e2e-workbench:
    bash e2e/lib/safe-env.sh bash e2e/workbench-e2e.sh

# The demo host's chant project (deploy/demo-host/chant): typecheck, lint, and
# check that template.json, compose.yaml and the two Dockerfiles are what
# chant builds from its source.
demo-host-check:
    cd deploy/demo-host/chant && npm ci && npm run check

# behold#1005: write the pins and ranges that follow
# CHANT_RELEASE (src/chant-release.ts); `just chant-release --check` lists
# what disagrees and writes nothing.
chant-release *args:
    npx tsx scripts/chant-release.ts {{args}}

# The Headlamp plugin in surfaces/headlamp-behold (#1084): typecheck, lint,
# tests, build and the checksum in artifacthub-pkg.yml. `just headlamp-e2e`
# runs it against a scratch k3d cluster and leaves the cluster for you to remove.
headlamp-plugin:
    cd surfaces/headlamp-behold && npm ci && npm run tsc && npm run lint && npm test && npm run build && node scripts/package.mjs --check

# kubectl behold (#1086): the plugin parses, and the krew archive matches
# krew/behold.yaml. `just kubectl-behold-e2e` boots a scratch k3d cluster.
kubectl-behold:
    bash -n surfaces/kubectl-behold/kubectl-behold && node surfaces/kubectl-behold/scripts/package.mjs --check

kubectl-behold-e2e:
    bash surfaces/kubectl-behold/e2e/kubectl-behold-e2e.sh

headlamp-e2e:
    bash surfaces/headlamp-behold/e2e/headlamp-e2e.sh

# The Argo CD UI extension in surfaces/argocd-behold (#1085): typecheck, tests,
# build and the tarball. `just argocd-extension-e2e` installs full Argo CD at a
# pinned release on a scratch k3d cluster (behold-argocd-ui) and leaves it for
# you to remove.
argocd-extension:
    cd surfaces/argocd-behold && npm ci && npm run tsc && npm test && npm run build && npm run package

argocd-extension-e2e:
    bash surfaces/argocd-behold/e2e/argocd-e2e.sh

# The behold container images (images/): Debian (Dockerfile.behold) and
# Chainguard (Dockerfile.beholdChainguard), declared in images/src and
# rendered by chant. `just images-render` writes them; `just images-check`
# fails when a committed Dockerfile differs from the declaration.
images-render:
    cd images && npm ci --no-audit --no-fund && npm run build

images-check:
    cd images && npm ci --no-audit --no-fund && npm run check

# Build one image set into the local daemon from unreleased work, tagged
# ghcr.io/intentius/behold:local (or local-chainguard); nothing is pushed.
# `inputs` is a directory holding intentius-behold-*.tgz (npm pack of behold),
# optionally intentius-chant-*.tgz (npm pack of chant's core), and
# engine/choudoufu (the engine built for linux and this machine's arch).
image-local inputs set="debian":
    #!/usr/bin/env bash
    set -euo pipefail
    in="$(cd "{{inputs}}" && pwd)"
    mkdir -p "$in/images"
    cp images/entrypoint.sh images/terraform.mjs images/aws-standin.sh "$in/images/"
    behold="$(cd "$in" && ls intentius-behold-*.tgz | head -n1)"
    chant="$(cd "$in" && ls intentius-chant-*.tgz 2>/dev/null | head -n1 || true)"
    file=images/Dockerfile.behold; tag=local
    if [ "{{set}}" = chainguard ]; then file=images/Dockerfile.beholdChainguard; tag=local-chainguard; fi
    engine=""; [ -x "$in/engine/choudoufu" ] && engine=engine/choudoufu
    docker buildx build -f "$file" \
      --build-arg CHANT_RELEASE_LABEL=local \
      --build-arg BEHOLD_PACKAGE="/ctx/$behold" \
      --build-arg BEHOLD_EXTRA="${chant:+/ctx/$chant}" \
      --build-arg ENGINE_FILE="$engine" \
      -t "ghcr.io/intentius/behold:$tag" --load "$in"
