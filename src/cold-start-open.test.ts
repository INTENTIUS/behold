// When `behold cold-start` opens behold, and the link the page reads.
import { describe, expect, it } from "vitest";
import { IMAGE_SERVE_HINT, LONG_DIFF, diffLines, needsJudgment, offerPage, openAt, opener, serveHint, type Face } from "./cold-start-open.ts";
// @ts-expect-error plain browser ESM, shared with the page
import { coldStartHash, readColdStartLink, sharedForm, sharedIsNewer, takeShared, withoutColdStartLink } from "../web/cold-start-handoff.js";
// @ts-expect-error plain browser ESM, shared with the page
import { initialColdStartState } from "../web/cold-start-steps.js";

const TTY: Face = { tty: true, json: false, status: false, noOpen: false };
const long = (n: number) => Array.from({ length: n }, (_, i) => `+  line ${i}`);

describe("openAt", () => {
  it("opens at a match with more than one candidate, at its folder", () => {
    const d = openAt({ kind: "hold", step: "pair", holds: [{ code: "match.net.aws_vpc.main", unit: "net", choices: [{ value: "1" }, { value: "2" }, { value: "id:<import id>" }] }] }, TTY);
    expect(d).toEqual({ show: true, open: true, step: "pair", unit: "net", hash: "#cold-start=pair&unit=net" });
  });

  it("stays in the terminal for a match with one candidate, a short edit, a value or an apply", () => {
    expect(openAt({ kind: "hold", step: "pair", holds: [{ code: "match.net.a", unit: "net", choices: [{ value: "1" }, { value: "id:<import id>" }] }] }, TTY).show).toBe(false);
    expect(openAt({ kind: "hold", step: "choose", holds: [{ code: "backend.net", unit: "net", detail: long(LONG_DIFF) }] }, TTY).show).toBe(false);
    expect(openAt({ kind: "hold", step: "check", holds: [{ code: "value.app.token", unit: "app" }] }, TTY).show).toBe(false);
    expect(openAt({ kind: "apply", step: "choose", unit: "net" }, TTY).show).toBe(false);
    expect(openAt({ kind: "failed", step: "list" }, TTY).show).toBe(false);
  });

  it("opens at an edit over about 20 lines of diff, a plan's changes and generated code", () => {
    expect(openAt({ kind: "hold", step: "choose", holds: [{ code: "backend.net", unit: "net", detail: long(LONG_DIFF + 1) }] }, TTY).show).toBe(true);
    expect(openAt({ kind: "hold", step: "choose", holds: [{ code: "changes.app.unread", unit: "app" }] }, TTY)).toMatchObject({ show: true, hash: "#cold-start=choose&unit=app" });
    expect(openAt({ kind: "hold", step: "done", holds: [{ code: "generated-code.net", unit: "net" }] }, TTY).show).toBe(true);
    expect(openAt({ kind: "hold", step: "done", holds: [{ code: "generate.net", unit: "net" }] }, TTY).show).toBe(true);
    // A generated secret's course is a choice, not code to read.
    expect(openAt({ kind: "hold", step: "choose", holds: [{ code: "generated.app.random_password.w", unit: "app" }] }, TTY).show).toBe(false);
  });

  it("opens at the end on Done, with no folder", () => {
    expect(openAt({ kind: "recovered", step: "choose", unit: "net" }, TTY)).toEqual({ show: true, open: true, step: "done", unit: "", hash: "#cold-start=done" });
  });

  it("never opens off a terminal, with --json, --status or --no-open", () => {
    const stop = { kind: "recovered" as const, step: "done" };
    for (const f of [{ ...TTY, tty: false }, { ...TTY, json: true }, { ...TTY, status: true }, { ...TTY, noOpen: true }]) expect(openAt(stop, f)).toMatchObject({ show: true, open: false });
  });

  it("counts a diff's added and removed lines, not its file headers", () => {
    expect(diffLines(["--- a/main.tf", "+++ b/main.tf", "-  cloud {", "+  backend \"local\" {", "   x"])).toBe(2);
  });

  it("asks nothing of an unknown hold", () => {
    expect(needsJudgment({ code: "git" })).toBe(false);
  });
});

describe("offerPage", () => {
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, stdout: (t: string) => void out.push(t), stderr: (t: string) => void err.push(t) };
  };
  const stop = { kind: "recovered" as const, step: "done" };

  it("opens once per place and says how to stop a serve it started", async () => {
    const o = io();
    const seen = new Set<string>();
    const openPage = async (_d: string, hash: string) => ({ url: `http://127.0.0.1:4601/${hash}`, pid: 7, started: true });
    const env = { DISPLAY: ":0" };
    await offerPage("/p", stop, TTY, { ...o, openPage, env, platform: "linux", alive: () => true }, seen);
    await offerPage("/p", stop, TTY, { ...o, openPage, env, platform: "linux", alive: () => true }, seen);
    expect(o.out.join("")).toBe("Opened behold at http://127.0.0.1:4601/#cold-start=done: it shows this step.\nbehold keeps serving after this command. To stop it: kill 7\n");
  });

  it("with no display opens nothing and says so; a serve on every address is named as localhost; no stop line for a serve that is gone", async () => {
    const o = io();
    const asked: unknown[] = [];
    const openPage = async (_d: string, hash: string, opts?: { open?: boolean }) => (asked.push(opts), { url: `http://0.0.0.0:4601/${hash}`, pid: 7, started: true });
    await offerPage("/p", stop, TTY, { ...o, openPage, env: { SSH_CONNECTION: "1 2 3 4" }, platform: "darwin", alive: () => false }, new Set());
    expect(asked).toEqual([{ open: false }]);
    expect(o.out.join("")).toBe("behold shows this step at http://localhost:4601/#cold-start=done. No browser here, so it was not opened.\n");
  });

  it("says nothing about stopping a serve that was already running", async () => {
    const o = io();
    await offerPage("/p", stop, TTY, { ...o, env: {}, platform: "darwin", openPage: async (_d, hash) => ({ url: `http://127.0.0.1:4600/${hash}`, pid: 7, started: false }) }, new Set());
    expect(o.out.join("")).toBe("Opened behold at http://127.0.0.1:4600/#cold-start=done: it shows this step.\n");
  });

  it("prints the line that serves it instead, on stderr under --json", async () => {
    const o = io();
    await offerPage("/p/repo", stop, { ...TTY, json: true }, o, new Set());
    expect(o.out).toEqual([]);
    expect(o.err.join("")).toBe(`${serveHint("/p/repo")}\n`);
    expect(serveHint("/p/repo", "/p/repo")).toBe("See it in behold: npx @intentius/behold serve .");
    expect(serveHint("/p/repo", "/p")).toBe("See it in behold: npx @intentius/behold serve repo");
  });

  it("in the container image the line goes through docker run, also when the page cannot be served", async () => {
    const o = io();
    await offerPage("/p/repo", stop, { ...TTY, status: true }, { ...o, env: { BEHOLD_IMAGE: "1" } }, new Set());
    expect(o.out.join("")).toBe(`${IMAGE_SERVE_HINT}\n`);
    const e = io();
    await offerPage("/p/repo", stop, TTY, { ...e, env: { BEHOLD_IMAGE: "1" }, openPage: async () => ({ error: "No port." }) }, new Set());
    expect(e.out.join("")).toBe(`No port. ${IMAGE_SERVE_HINT}\n`);
  });

  it("uses the opener the reveal route uses", () => {
    expect([opener("darwin"), opener("linux"), opener("win32")]).toEqual(["open", "xdg-open", "explorer"]);
  });
});

describe("the link the page reads", () => {
  it("round-trips a step and a unit", () => {
    expect(coldStartHash("pair", "notifications#prod")).toBe("#cold-start=pair&unit=notifications%23prod");
    expect(readColdStartLink("#cold-start=pair&unit=notifications%23prod")).toEqual({ step: "pair", index: 3, unit: "notifications#prod" });
    expect(readColdStartLink("", "?cold-start=done")).toEqual({ step: "done", index: 5, unit: "" });
  });

  it("names nothing for an unknown step, and drops an unsafe unit", () => {
    expect(readColdStartLink("#cold-start=apply")).toBeNull();
    expect(readColdStartLink("#env=prod")).toBeNull();
    expect(readColdStartLink("#cold-start=check&unit=../etc")).toEqual({ step: "check", index: 2, unit: "" });
    expect(coldStartHash("nope", "net")).toBe("");
  });

  it("takes the link's keys out and keeps the rest", () => {
    expect(withoutColdStartLink("#cold-start=pair&unit=net", "?env=prod")).toEqual({ hash: "", search: "?env=prod" });
  });
});

describe("the choices both sides keep", () => {
  it("travel without the page's switch and step", () => {
    const s = initialColdStartState();
    s.step = 4;
    s.leftOut = { net: true };
    s.ticks = { app: { at: "t", keys: ["unread"] } };
    const form = JSON.parse(sharedForm(s));
    expect(form).not.toHaveProperty("on");
    expect(form).not.toHaveProperty("step");
    const page = initialColdStartState();
    page.step = 2;
    const got = takeShared(page, sharedForm(s));
    expect(got.step).toBe(2);
    expect(got.leftOut).toEqual({ net: true });
    expect(got.ticks).toEqual({ app: { at: "t", keys: ["unread"] } });
    expect(takeShared(page, "not json")).toBe(page);
  });

  it("are taken only when newer than the copy last seen", () => {
    expect(sharedIsNewer({ at: "2026-12-12T10:00:00Z", form: "{}" }, "")).toBe(true);
    expect(sharedIsNewer({ at: "2026-12-12T10:00:00Z", form: "{}" }, "2026-12-12T10:00:00Z")).toBe(false);
    expect(sharedIsNewer({ at: "2026-12-12T10:00:01Z", form: "{}" }, "2026-12-12T10:00:00Z")).toBe(true);
    expect(sharedIsNewer(undefined, "")).toBe(false);
  });
});
