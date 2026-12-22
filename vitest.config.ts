import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";
import { localChant, localChantFile } from "./scripts/folder-page/local-chant.ts";
// web/ is plain browser ESM (tsconfig excludes it), but web/layout-store.js is
// pure logic with no DOM in it — #228's delta store — so it gets real unit
// tests next to it rather than only smoke coverage.
//
// The json reporter writes .vitest-last.json (gitignored) beside the default
// terminal output on EVERY run — the capture #334 asked for: the one-shot
// first-run-after-install failure has now lost its file's identity three
// times to terminal truncation, so the durable log runs always, not only
// when someone remembers to redirect. On the next occurrence,
// `jq '.testResults[] | select(.status != \"passed\") | .name' .vitest-last.json`
// names the file.
// BEHOLD_LOCAL_CHANT (scripts/folder-page/local-chant.ts): chant's packages from a checkout's sources. No plugin when it is unset.
const local = localChant();

export default defineConfig({
  ...(local ? { plugins: [{ name: "behold-local-chant", enforce: "pre" as const, resolveId: (id: string) => localChantFile(local.root, id) }] } : {}),
  test: {
    include: ["src/**/*.test.ts", "web/**/*.test.js", "action/**/*.test.ts", "ask-demo/**/*.test.js"],
    reporters: ["default", ["json", { outputFile: ".vitest-last.json" }]],
    // #334: the route tests that spawn a real chant (`carve status` over a
    // project, a lexicon read) have a fixed cost the runner sets — under a
    // second here, 4.7 s on a GitHub runner, 5.008 s the day PR #405 failed
    // its first run against the 5 s default. A spawn is not a unit test's
    // budget. Twenty seconds still catches a hang; it stops a slow runner
    // counting as a flake.
    testTimeout: 20_000,
    // #469: the hand layout is a per-user cache; tests never touch the real one.
    // behold#1013: a pulumi or plunge any test spawns (directly, or through
    // chant) uses an empty file backend made for this run, never the
    // machine's login, and skips the update check. src/test-env.ts removes
    // the ambient variables (CHOUDOUFU_BIN and the rest) before each file.
    env: {
      BEHOLD_CACHE_DIR: mkdtempSync(join(tmpdir(), "behold-test-cache-")),
      PULUMI_BACKEND_URL: `file://${mkdtempSync(join(tmpdir(), "behold-test-pulumi-backend-"))}`,
      PULUMI_SKIP_UPDATE_CHECK: "true",
    },
    setupFiles: ["src/test-env.ts"],
  },
});
