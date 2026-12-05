/**
 * Fetch raw blocks straight from the Bitcoin peer-to-peer network.
 *
 * Public APIs rate-limit bulk downloads; full nodes serve old blocks to anyone.
 * Peers are untrusted exactly like the APIs: verify-blocks checks every block's
 * header hash against the verified chain and its merkle root before use.
 *
 * Resumable: skips heights already in data/raw/blocks/<height>.hex.
 */
import { promises as dns } from "node:dns";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { bytesToHex, hexToBytes, sha256d, toDisplayHex } from "../src/bitcoin/hash.js";
import type { RawBlockSummary } from "./fetch-blocks.js";

const IN = "data/raw/mempool-blocks.jsonl";
const RAW_DIR = "data/raw/blocks";
const MAGIC = Buffer.from("f9beb4d9", "hex");
const SEEDS = ["seed.bitcoin.sipa.be", "dnsseed.bluematt.me", "seed.bitcoin.jonasschnelli.ch", "seed.btc.petertodd.net", "seed.bitcoin.sprovoost.nl"];
const NODE_NETWORK = 1n;
const PEERS = Number(process.env.PEERS ?? 4);
const BATCH = 100;
const MSG_BLOCK = 2;

function message(command: string, payload: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(24);
  MAGIC.copy(head, 0);
  head.write(command, 4, "ascii");
  head.writeUInt32LE(payload.length, 16);
  Buffer.from(sha256d(payload)).copy(head, 20, 0, 4);
  return Buffer.concat([head, payload]);
}

function versionPayload(): Buffer {
  const b = Buffer.alloc(86);
  b.writeInt32LE(70016, 0); // protocol version
  b.writeBigUInt64LE(0n, 4); // our services: none
  b.writeBigInt64LE(BigInt(Math.floor(Date.now() / 1000)), 12);
  // bytes 20..71: addr_recv (26) + addr_from (26), left zeroed
  b.writeBigUInt64LE(BigInt(Math.floor(Math.random() * 2 ** 52)), 72); // nonce
  b.writeUInt8(0, 80); // empty user agent
  b.writeInt32LE(0, 81); // start height
  b.writeUInt8(0, 85); // relay = false
  return b;
}

function getdata(hashes: string[]): Buffer {
  if (hashes.length >= 0xfd) throw new Error("getdata batch must be < 253 (canonical 1-byte count)");
  const out = Buffer.alloc(1 + hashes.length * 36);
  out.writeUInt8(hashes.length, 0);
  hashes.forEach((h, i) => {
    out.writeUInt32LE(MSG_BLOCK, 1 + i * 36);
    Buffer.from(hexToBytes(h).reverse()).copy(out, 1 + i * 36 + 4);
  });
  return out;
}

/** One peer session: handshake, then pull batches from the shared queue until it is empty or the peer fails. */
function session(ip: string, queue: { height: number; hash: string }[], byHash: Map<string, number>, onBlock: () => void): Promise<void> {
  return new Promise((resolve) => {
    const sock = net.connect(8333, ip);
    let buf = Buffer.alloc(0);
    let pending = new Set<string>();
    let idle: NodeJS.Timeout;
    const done = (why: string) => {
      clearTimeout(idle);
      sock.destroy();
      // return unfinished work to the queue for another peer
      for (const h of pending) queue.push({ height: byHash.get(h)!, hash: h });
      pending = new Set();
      console.log(`  peer ${ip} closed: ${why}`);
      resolve();
    };
    const arm = () => {
      clearTimeout(idle);
      idle = setTimeout(() => done("idle timeout"), 30_000);
    };
    const next = () => {
      const batch = queue.splice(0, BATCH);
      if (!batch.length) return done("queue empty");
      pending = new Set(batch.map((b) => b.hash));
      sock.write(message("getdata", getdata(batch.map((b) => b.hash))));
    };
    arm();
    sock.on("connect", () => sock.write(message("version", versionPayload())));
    sock.on("error", (e) => done(e.message));
    sock.on("data", (chunk: Buffer) => {
      arm();
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 24) {
        if (!buf.subarray(0, 4).equals(MAGIC)) return done("bad magic");
        const len = buf.readUInt32LE(16);
        if (buf.length < 24 + len) break;
        const cmd = buf.subarray(4, 16).toString("ascii").replace(/\0+$/, "");
        const payload = buf.subarray(24, 24 + len);
        buf = buf.subarray(24 + len);
        if (cmd === "version") {
          const services = payload.readBigUInt64LE(4);
          if (!(services & NODE_NETWORK)) return done("peer does not serve full history");
          sock.write(message("verack"));
        } else if (cmd === "verack") {
          next();
        } else if (cmd === "ping") {
          sock.write(message("pong", payload));
        } else if (cmd === "block") {
          const hash = toDisplayHex(sha256d(payload.subarray(0, 80)));
          const height = byHash.get(hash);
          if (height === undefined || !pending.delete(hash)) continue;
          writeFileSync(`${RAW_DIR}/${height}.hex`, bytesToHex(payload));
          onBlock();
          if (pending.size === 0) next();
        } else if (cmd === "notfound") {
          return done("peer reported notfound");
        }
      }
    });
  });
}

async function main() {
  mkdirSync(RAW_DIR, { recursive: true });
  const rows = readFileSync(IN, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as RawBlockSummary);
  const byHash = new Map(rows.map((r) => [r.id, r.height]));
  const queue = rows
    .filter((r) => r.txCount > 1 && !existsSync(`${RAW_DIR}/${r.height}.hex`))
    .sort((a, b) => a.height - b.height)
    .map((r) => ({ height: r.height, hash: r.id }));
  const total = queue.length;
  console.log(`${total} raw blocks to fetch over P2P`);
  let got = 0;
  const onBlock = () => {
    if (++got % 250 === 0) console.log(`  ${got}/${total}`);
  };

  const ips: string[] = [];
  for (const s of SEEDS) {
    try {
      ips.push(...(await dns.resolve4(s)));
    } catch {
      // a dead seed is fine; others remain
    }
  }
  let next = 0;
  while (queue.length && next < ips.length) {
    const batch = ips.slice(next, next + PEERS);
    next += PEERS;
    await Promise.all(batch.map((ip) => session(ip, queue, byHash, onBlock)));
  }
  if (queue.length) throw new Error(`${queue.length} blocks still missing after trying ${ips.length} peers`);
  console.log(`done: ${got} blocks fetched`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
