// The engine download and the image's terraform fetch honour HTTPS_PROXY, HTTP_PROXY and NO_PROXY.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { defaultDownload } from "./cold-start-run.ts";

const here = dirname(fileURLToPath(import.meta.url));
const servers: net.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

const listen = (s: net.Server) =>
  new Promise<number>((ok) => {
    servers.push(s);
    s.listen(0, "127.0.0.1", () => ok((s.address() as AddressInfo).port));
  });

/** A proxy that records each request line, and CONNECT targets, it is asked for. */
async function proxy(seen: string[]) {
  const s = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.end("from the proxy");
  });
  s.on("connect", (req, sock) => {
    seen.push(`CONNECT ${req.url}`);
    sock.on("error", () => {});
    sock.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  return listen(s);
}

describe("engine download", () => {
  it("goes through HTTP_PROXY", async () => {
    const seen: string[] = [];
    const port = await proxy(seen);
    const prev = { ...process.env };
    process.env.HTTP_PROXY = `http://127.0.0.1:${port}`;
    delete process.env.NO_PROXY;
    delete process.env.no_proxy;
    try {
      const body = await defaultDownload("http://engine.example.test/choudoufu.tar.gz", AbortSignal.timeout(10_000));
      expect(Buffer.from(body).toString()).toBe("from the proxy");
      expect(seen).toEqual(["GET http://engine.example.test/choudoufu.tar.gz"]);
    } finally {
      process.env = prev;
    }
  });

  it("skips the proxy for a NO_PROXY host", async () => {
    const seen: string[] = [];
    const port = await proxy(seen);
    const origin = http.createServer((_q, res) => res.end("direct"));
    const originPort = await listen(origin);
    const prev = { ...process.env };
    process.env.http_proxy = `http://127.0.0.1:${port}`;
    process.env.NO_PROXY = "127.0.0.1";
    try {
      const body = await defaultDownload(`http://127.0.0.1:${originPort}/x`, AbortSignal.timeout(10_000));
      expect(Buffer.from(body).toString()).toBe("direct");
      expect(seen).toEqual([]);
    } finally {
      process.env = prev;
    }
  });
});

describe("terraform fetch in the image", () => {
  it("asks HTTPS_PROXY to CONNECT to the release site", async () => {
    const seen: string[] = [];
    const port = await proxy(seen);
    // The child is a separate process, so the event loop here must stay free to answer it.
    const child = spawn(process.execPath, [join(here, "..", "images", "terraform.mjs"), "--install", mkdtempSync(join(tmpdir(), "tf-proxy-"))], {
      cwd: join(here, ".."),
      env: { PATH: dirname(process.execPath), HOME: tmpdir(), TERRAFORM_VERSION: "1.9.8", HTTPS_PROXY: `http://127.0.0.1:${port}` },
      stdio: "ignore",
    });
    // chant's installCiTool tries a failed download again (chant#5671), so the child no longer exits at once:
    // the proxy's refusal is its first try. Wait for the CONNECT, then stop the child.
    const exited = new Promise<void>((ok) => child.on("exit", () => ok()));
    const deadline = Date.now() + 20_000;
    while (!seen.includes("CONNECT releases.hashicorp.com:443") && child.exitCode === null && Date.now() < deadline) {
      await new Promise((ok) => setTimeout(ok, 50));
    }
    child.kill();
    await exited;
    expect(seen).toContain("CONNECT releases.hashicorp.com:443");
  }, 30_000);
});
