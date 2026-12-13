/**
 * The behold image on Debian: node:22-bookworm-slim by digest, apt, Node 22,
 * user 65532. chant writes it as images/Dockerfile.behold, and a release
 * would tag it ghcr.io/intentius/behold:<version>. src/stages.ts holds what
 * both sets share.
 */
import { Dockerfile } from "@intentius/chant-lexicon-docker";
import { beholdStages } from "./stages";

const beholdDebianStages = beholdStages("debian");

export const behold = new Dockerfile({ stages: beholdDebianStages });
