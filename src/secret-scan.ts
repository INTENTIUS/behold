/**
 * The secret check for a directory tree: every file searched for given
 * secret strings, with zip archives (a terraform saved plan is one) and gzip
 * files opened and their members searched as well, nested ones included.
 *
 *   findSecrets(dir, ["s3cret", ...]) -> [{ file, member?, secret }]
 *
 * A hit names the file, the archive member path when the value was inside
 * one ("tfplan", or "inner.zip!tfplan"), and the secret's index in the list.
 * The value itself is never part of the answer. Each secret is searched as
 * written, as it reads inside a JSON string, and in base64.
 *
 * scripts/secret-scan.ts runs it from a shell, the secrets read from stdin.
 */
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync, gunzipSync, inflateRawSync } from "node:zlib";

export interface SecretHit {
  /** The file, as found under the root. */
  file: string;
  /** Inside an archive: the member's path, nested members joined by "!". */
  member?: string;
  /** The index of the secret in the list given. */
  secret: number;
}

export interface SecretScanOptions {
  /** Files larger than this are skipped (default 256 MiB). */
  maxFileBytes?: number;
  /** Archives nested deeper than this are searched as bytes only (default 4). */
  maxDepth?: number;
}

/** The byte forms one secret may take in a file. */
function forms(secret: string): Buffer[] {
  const out = new Set<string>([secret, JSON.stringify(secret).slice(1, -1), Buffer.from(secret).toString("base64")]);
  return [...out].filter((x) => x.length > 0).map((x) => Buffer.from(x));
}

/** The members of a zip archive, read from its central directory, or undefined when the bytes are not one. */
export function zipMembers(buf: Buffer): { name: string; data: Buffer }[] | undefined {
  if (buf.length < 22) return undefined;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return undefined;
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  const out: { name: string; data: Buffer }[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) break;
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    at += 46 + nameLen + extraLen + commentLen;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, Math.min(buf.length, start + size));
    try {
      out.push({ name, data: method === 0 ? raw : method === 8 ? inflateRawSync(raw) : raw });
    } catch {
      out.push({ name, data: raw });
    }
  }
  return out;
}

function scanBytes(buf: Buffer, needles: Buffer[][], file: string, member: string, depth: number, maxDepth: number, hits: SecretHit[]): void {
  needles.forEach((fs, i) => {
    if (fs.some((f) => buf.includes(f))) hits.push({ file, ...(member ? { member } : {}), secret: i });
  });
  if (depth >= maxDepth) return;
  const inner = (name: string) => (member ? `${member}!${name}` : name);
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
    for (const m of zipMembers(buf) ?? []) scanBytes(m.data, needles, file, inner(m.name), depth + 1, maxDepth, hits);
  } else if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      scanBytes(gunzipSync(buf), needles, file, inner("(gzip)"), depth + 1, maxDepth, hits);
    } catch {
      // not a whole gzip stream: searched as bytes above
    }
  }
}

/** Search every file under `root` for each secret, archives opened. Symbolic links are not followed. */
export function findSecrets(root: string, secrets: readonly string[], opts: SecretScanOptions = {}): SecretHit[] {
  const maxFile = opts.maxFileBytes ?? 256 * 1024 * 1024;
  const maxDepth = opts.maxDepth ?? 4;
  const needles = secrets.map(forms);
  const hits: SecretHit[] = [];
  if (!needles.some((n) => n.length)) return hits;
  const walk = (p: string) => {
    let st;
    try {
      st = lstatSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      let names: string[] = [];
      try {
        names = readdirSync(p);
      } catch {
        return;
      }
      for (const n of names.sort()) walk(join(p, n));
    } else if (st.isFile() && st.size <= maxFile) {
      let buf: Buffer;
      try {
        buf = readFileSync(p);
      } catch {
        return;
      }
      scanBytes(buf, needles, p, "", 0, maxDepth, hits);
    }
  };
  walk(root);
  return hits;
}

/** A zip archive of deflated members, as terraform writes a saved plan: for tests that stand in for one. */
export function zipOf(members: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(members)) {
    const raw = typeof text === "string" ? Buffer.from(text) : text;
    const data = deflateRawSync(raw);
    const n = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(n.length, 28);
    cd.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(cd, n);
    offset += 30 + n.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(members).length, 8);
  end.writeUInt16LE(Object.keys(members).length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}
