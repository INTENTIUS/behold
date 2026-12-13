#!/usr/bin/env node
// terraform for the behold image, which carries none by default.
//
// From the entrypoint (`terraform.mjs <behold args>`): prints the directory to
// put first on PATH, or nothing when terraform is already on PATH. Messages go
// to stderr, so --json output stays one document. Exits 1 with the line to
// supply one when it cannot fetch.
//   1. BEHOLD_TERRAFORM=<path>: that binary.
//   2. A terraform on PATH: a bind mount at /usr/local/bin/terraform, or one built in.
//   3. TERRAFORM_VERSION, else the newest release every required_version in
//      the project allows, else the newest release: from the cache volume when
//      it is there, else fetched from releases.hashicorp.com into it.
//
// At build time (`terraform.mjs --install <root>`): TERRAFORM_VERSION into
// <root>/terraform-<version>/terraform.
//
// Both fetch with chant's installCiTool: the release's zip and its SHA256SUMS
// from its vendor's release site, checked by the same rule as chant's image fetch stage.

import { accessSync, constants, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, relative, resolve } from "node:path";
import { EnvHttpProxyAgent, fetch as undiciFetch } from "undici";
import { ciToolArch, ciToolRelease, installCiTool } from "@intentius/chant/ci-image";

/**
 * fetch through HTTPS_PROXY, HTTP_PROXY and NO_PROXY (either case), as the
 * environment sets them. undici's fetch takes the agent directly, so this
 * works on every Node the image can carry.
 */
async function proxyFetch(url, init = {}) {
  const dispatcher = new EnvHttpProxyAgent();
  try {
    return await undiciFetch(url, { ...init, dispatcher });
  } finally {
    // The body is read before the caller returns for these small files; close lets the sockets go.
    dispatcher.close().catch(() => {});
  }
}

const SITE = "https://releases.hashicorp.com/terraform";
const env = process.env;
const say = (line) => process.stderr.write(`${line}\n`);
const arch = ciToolArch();
const MOUNT = `-v /path/to/linux_${arch}/terraform:/usr/local/bin/terraform:ro`;

function executable(p) {
  try {
    accessSync(p, constants.X_OK);
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

const onPath = (name) => (env.PATH ?? "").split(delimiter).some((dir) => dir && executable(join(dir, name)));

/** behold's cache root, as behold finds it. */
const cacheRoot = () => env.BEHOLD_CACHE_DIR || join(env.XDG_CACHE_HOME || join(env.HOME || tmpdir(), ".cache"), "behold");

// --- versions and constraints ------------------------------------------------

const parse = (v) => {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[0-9A-Za-z.-]+)?$/.exec(v.trim());
  return m ? { n: [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)], parts: [m[2], m[3]].filter((x) => x !== undefined).length + 1, pre: m[4] ?? "" } : undefined;
};
const cmp = (a, b) => a.n[0] - b.n[0] || a.n[1] - b.n[1] || a.n[2] - b.n[2] || (a.pre === b.pre ? 0 : a.pre === "" ? 1 : b.pre === "" ? -1 : a.pre < b.pre ? -1 : 1);
const newestFirst = (a, b) => cmp(parse(b), parse(a));

/** Whether version `v` meets one terraform constraint: "= 1.9.8", ">= 1.6", "~> 1.9.0" and the rest. */
function meets(v, constraint) {
  const m = /^\s*(=|!=|>=|<=|>|<|~>)?\s*(\S+)\s*$/.exec(constraint);
  const want = m && parse(m[2]);
  const have = parse(v);
  if (!want || !have) return false;
  const c = cmp(have, want);
  switch (m[1] ?? "=") {
    case "=": return c === 0;
    case "!=": return c !== 0;
    case ">": return c > 0;
    case ">=": return c >= 0;
    case "<": return c < 0;
    case "<=": return c <= 0;
    case "~>": {
      // ~> 1.9 allows 1.x from 1.9; ~> 1.9.2 allows 1.9.x from 1.9.2.
      for (let i = 0; i < Math.max(1, want.parts - 1); i++) if (have.n[i] !== want.n[i]) return false;
      return c >= 0;
    }
  }
  return false;
}

/** Every required_version in the project's .tf files, with the file it is in. */
function requiredVersions(dir) {
  const found = [];
  const walk = (d, depth) => {
    let entries = [];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "cold-start-record") continue;
      const p = join(d, e.name);
      if (e.isDirectory() && depth < 8) walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith(".tf")) {
        let text = "";
        try {
          text = readFileSync(p, "utf8");
        } catch {
          continue;
        }
        for (const m of text.matchAll(/^\s*required_version\s*=\s*"([^"]+)"/gm)) found.push({ file: relative(dir, p) || p, rule: m[1] });
      }
    }
  };
  walk(dir, 0);
  return found;
}

const allows = (v, rules) => rules.every((r) => r.rule.split(",").every((c) => meets(v, c)));

/** The releases the release site lists, newest first, without pre-releases. */
async function releases() {
  const r = await proxyFetch(`${SITE}/`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${SITE}/ answered ${r.status}`);
  const html = await r.text();
  return [...new Set([...html.matchAll(/\/terraform\/(\d+\.\d+\.\d+)\//g)].map((m) => m[1]))].sort(newestFirst);
}

/** The versions already in the cache, newest first. */
function cached(root) {
  try {
    return readdirSync(root)
      .map((d) => /^terraform-(.+)$/.exec(d)?.[1])
      .filter((v) => v && parse(v) && executable(join(root, `terraform-${v}`, "terraform")))
      .sort(newestFirst);
  } catch {
    return [];
  }
}

const why = (e) => (e instanceof Error ? (e.cause instanceof Error ? `${e.message} (${e.cause.message})` : e.message) : String(e));

// --- the two modes -----------------------------------------------------------

async function install(root, version) {
  const download = async (url) => {
    const r = await proxyFetch(url, { signal: AbortSignal.timeout(300_000) });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  // The image is Linux; the platform is stated so the fetch is the same wherever the script runs.
  const { dir } = await installCiTool("terraform", version, { root, platform: "linux", download });
  return dir;
}

async function buildTime(root) {
  const version = (env.TERRAFORM_VERSION ?? "").replace(/^v/, "");
  if (!version) throw new Error("--install needs TERRAFORM_VERSION");
  say(`Fetching terraform ${version} from ${ciToolRelease("terraform", version, arch).url} into ${root}.`);
  await install(root, version);
}

async function runTime(args) {
  if (env.BEHOLD_TERRAFORM) {
    const p = resolve(env.BEHOLD_TERRAFORM);
    if (!executable(p)) {
      say(`BEHOLD_TERRAFORM is ${env.BEHOLD_TERRAFORM}, and no program is there. Mount a Linux terraform there, or unset it to fetch one.`);
      process.exit(1);
    }
    // behold runs the program named terraform on PATH, so give it that name.
    const dir = mkdtempSync(join(tmpdir(), "behold-terraform-"));
    symlinkSync(p, join(dir, "terraform"));
    return dir;
  }
  if (onPath("terraform")) return "";

  const root = join(cacheRoot(), "terraform");
  const have = cached(root);
  const [command, ...rest] = args;
  const project = command === "terraform" ? process.cwd() : resolve(rest.find((a) => !a.startsWith("-") && existsSync(a) && statSync(a).isDirectory()) ?? ".");

  let version = (env.TERRAFORM_VERSION ?? "").replace(/^v/, "");
  let reason = "TERRAFORM_VERSION";
  let rules = [];
  if (version) {
    if (have.includes(version)) return join(root, `terraform-${version}`);
  } else {
    rules = requiredVersions(project);
    const hit = have.find((v) => allows(v, rules));
    if (hit) return join(root, `terraform-${hit}`);
  }
  try {
    if (!version) {
      const list = (await releases()).filter((v) => allows(v, rules));
      if (!list.length) {
        say(`No terraform release meets ${rules.map((r) => `"${r.rule}" in ${r.file}`).join(" and ")}. Set TERRAFORM_VERSION, or supply one with: ${MOUNT}`);
        process.exit(1);
      }
      version = list[0];
      reason = rules.length ? `the newest release ${rules.map((r) => `"${r.rule}" in ${r.file}`).join(" and ")} allows` : "the newest release";
    }
    say(`No terraform on PATH, so behold fetches terraform ${version} (${reason}) from ${ciToolRelease("terraform", version, arch).url} into ${join(root, `terraform-${version}`)}.`);
    const dir = await install(root, version);
    say(`terraform ${version} matches its published SHA256SUMS. Later runs use it from the cache volume.`);
    return dir;
  } catch (e) {
    say(`behold could not fetch terraform${version ? ` ${version}` : ""} from ${SITE}: ${why(e)}.`);
    say(`Supply a Linux terraform for ${arch} with: ${MOUNT}`);
    process.exit(1);
  }
}

const argv = process.argv.slice(2);
if (argv[0] === "--install") {
  await buildTime(argv[1] ?? "/opt/behold/terraform").catch((e) => {
    say(`terraform: ${why(e)}`);
    process.exit(1);
  });
} else {
  process.stdout.write(await runTime(argv));
}
