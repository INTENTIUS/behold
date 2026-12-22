/** The names of the bundle's files for a chant project (behold#1345), apart from the modules that read one so the bundle script needs no chant entry to know them. */

/** The runner (./project.ts), requested when a folder holds a chant project. */
export const PROJECT_JS = "chant-project.js";
/** The worker that bundles the project (./project-build-worker.ts). */
export const PROJECT_BUILD_JS = "project-build.js";
/** Where the parts of chant a project imports are served from, and the list of them (scripts/folder-page/project-lib.ts). */
export const PROJECT_LIB_DIR = "chant-lib";
export const PROJECT_LIB_INDEX = "index.json";
