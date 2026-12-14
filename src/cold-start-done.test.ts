import { describe, expect, it, vi } from "vitest";

// Done's second listing of another family runs inline and refreshes the facts. Only that seam is stood in for here.
vi.mock("./cold-start-families.ts", async (orig) => ({
  ...(await orig<typeof import("./cold-start-families.ts")>()),
  usesAws: () => false,
  decideFamilyRelists: async (s: { refresh: (f: boolean) => Promise<void> }) => {
    await s.refresh(true);
    return undefined;
  },
}));
vi.mock("../web/cold-start-steps.js", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // Done is complete once the two listings are compared: the comparison exists only after the second one.
  completed: (facts: { diff?: { diff?: unknown } }, step: string) => step === "done" && !!(facts.diff && facts.diff.diff),
  doneFacts: () => ({ line: "Recovered: 10 of 10 resources in the state.", open: ["List the subscription again."], notes: [] }),
}));

const { decideDone } = await import("./cold-start-cli.ts");

describe("Done after another family's second listing in the same pass", () => {
  it("reads the facts that listing left: Recovered in that pass", async () => {
    const s = {
      state: { choice: "state", cut: undefined },
      kept: { shown: {} },
      tried: new Set<string>(),
      // An Azure-only estate: the subscription's second listing has not run when Done begins.
      F: { runs: { runs: { tfplan: { run: "tfplan", endedAt: "2026-12-13T07:00:00Z" } } }, guide: {}, written: [] } as Record<string, unknown>,
      rec: () => undefined,
      get: async () => null,
      units: () => [],
      secretNames: () => new Set<string>(),
      async refresh() {
        this.F = { ...this.F, runs: { runs: { ...(this.F.runs as { runs: object }).runs, "relist:azure": { state: "succeeded", startedAt: "2026-12-13T07:01:00Z", scopeId: "sub" } } }, diff: { diff: { unchanged: true, nodes: {} }, tagChanges: [] } };
      },
    };
    const a = (await decideDone(s as never))!;
    expect(a.kind).toBe("recovered");
    expect((a as { text: string[] }).text[0]).toBe("Recovered: 10 of 10 resources in the state.");
  });
});
