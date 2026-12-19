// behold#1313: the watch that tells the page a checked plan or policy changed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPolicyWatch } from "./policy-watch.ts";

const made: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
});
const project = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "behold-policy-watch-")));
  made.push(d);
  mkdirSync(join(d, "plans"));
  mkdirSync(join(d, "policy"));
  writeFileSync(join(d, "plans", "dev.json"), "{}");
  writeFileSync(join(d, "policy", "a.ts"), "");
  return d;
};

/** A stand-in for fs.watch: records what is watched and lets a test fire a change. */
function fakeWatch() {
  const watched: { path: string; recursive: boolean; fire: (file: string) => void; closed: boolean }[] = [];
  const watch = (path: string, opts: { recursive: boolean }, listener: (e: string, f: string | null) => void) => {
    const w = { path, recursive: opts.recursive, fire: (f: string) => listener("change", f), closed: false };
    watched.push(w);
    return { close: () => void (w.closed = true), on: () => undefined as never };
  };
  return { watched, watch };
}

describe("createPolicyWatch", () => {
  it("watches the plan through its directory, the policy directory recursively, and names them as given", () => {
    vi.useFakeTimers();
    const dir = project();
    const f = fakeWatch();
    const sent: string[][] = [];
    const w = createPolicyWatch(dir, (p) => sent.push(p), { watch: f.watch as never, debounceMs: 200 });
    w.add("plans/dev.json", "policy");
    expect(f.watched.map((x) => [x.path, x.recursive])).toEqual([
      [join(dir, "plans"), false],
      [join(dir, "policy"), true],
    ]);
    f.watched[0]!.fire("other.json");
    vi.advanceTimersByTime(300);
    expect(sent).toEqual([]);
    // A burst is one event, debounced.
    f.watched[0]!.fire("dev.json");
    f.watched[1]!.fire("a.ts");
    f.watched[0]!.fire("dev.json");
    vi.advanceTimersByTime(199);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([["plans/dev.json", "policy"]]);
  });

  it("watches nothing outside the project, through .. or a link", () => {
    const dir = project();
    const out = realpathSync(mkdtempSync(join(tmpdir(), "behold-policy-watch-out-")));
    made.push(out);
    writeFileSync(join(out, "x.json"), "{}");
    symlinkSync(join(out, "x.json"), join(dir, "link.json"));
    const f = fakeWatch();
    const w = createPolicyWatch(dir, () => {}, { watch: f.watch as never });
    w.add("../x.json", "/etc");
    w.add("link.json", "policy/../../x");
    expect(f.watched).toEqual([]);
    expect(w.watched()).toEqual([]);
  });

  it("watches a plan that is not there yet through its directory, keeps at most max paths, and closes them all", () => {
    const dir = project();
    const f = fakeWatch();
    const w = createPolicyWatch(dir, () => {}, { watch: f.watch as never, max: 2 });
    w.add("plans/later.json", "policy");
    w.add("plans/dev.json", "policy");
    expect(w.watched()).toEqual(["plans/dev.json", "policy"]);
    expect(f.watched[0]!.closed).toBe(true); // plans/later.json, the oldest
    w.close();
    expect(f.watched.every((x) => x.closed)).toBe(true);
  });
});
