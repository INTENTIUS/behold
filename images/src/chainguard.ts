/**
 * The behold image on Chainguard: cgr.dev/chainguard/node:latest-dev and
 * wolfi-base by digest, apk, the Node that Wolfi packages (not 22), user
 * 65532. chant writes it as images/Dockerfile.beholdChainguard, and a release
 * would tag it ghcr.io/intentius/behold:<version>-chainguard.
 */
import { Dockerfile } from "@intentius/chant-lexicon-docker";
import { beholdStages } from "./stages";

const beholdChainguardStages = beholdStages("chainguard");

export const beholdChainguard = new Dockerfile({ stages: beholdChainguardStages });
