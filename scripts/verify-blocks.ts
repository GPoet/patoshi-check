/**
 * Untrusted API cache -> verified per-block table.
 *
 * In:  data/raw/mempool-blocks.jsonl (from fetch-blocks)
 * Out: data/derived/blocks.jsonl, one VerifiedBlock per height, contiguous from 0.
 *
 * A row only exists if its header passed chain verification (genesis link, PoW,
 * difficulty) and its coinbase txid matched the header's merkle root.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseHeader } from "../src/bitcoin/header.js";
import { verifyChain } from "../src/bitcoin/chain.js";
import { buildCoinbaseTx, txidOf, parseCoinbaseScriptSig } from "../src/bitcoin/coinbase.js";
import { scriptFromAsm, pubkeyFromP2pk, p2pkAddress } from "../src/bitcoin/script.js";
import { parseRawBlock, merkleRoot } from "../src/bitcoin/block.js";
import { hexToBytes } from "../src/bitcoin/hash.js";
import type { RawBlockSummary } from "./fetch-blocks.js";

const IN = process.env.IN ?? "data/raw/mempool-blocks.jsonl";
const RAW_DIR = "data/raw/blocks";
const OUT = process.env.OUT ?? "data/derived/blocks.jsonl";
const BLOCKSTREAM = "https://blockstream.info/api";

export interface VerifiedBlock {
  height: number;
  hash: string;
  time: number;
  nonce: number;
  nonceLsb: number;
  extraNonce: number | null;
  txCount: number;
  coinbaseTxid: string;
  /** vout 0 only; early coinbases have exactly one output. */
  outputScript: string;
  valueSats: number;
  pubkey: string | null;
  displayAddress: string | null;
  coinbaseVerifiedBy: "rebuilt-tx" | "raw-block-blockstream";
}

async function rawBlock(height: number, hash: string): Promise<string> {
  const path = `${RAW_DIR}/${height}.hex`;
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  const res = await fetch(`${BLOCKSTREAM}/block/${hash}/raw`, { headers: { "User-Agent": "patoshi-check/0.1" } });
  if (!res.ok) throw new Error(`blockstream raw block ${height}: ${res.status}`);
  const hex = Buffer.from(await res.arrayBuffer()).toString("hex");
  writeFileSync(path, hex);
  return hex;
}

async function main() {
  mkdirSync(RAW_DIR, { recursive: true });
  mkdirSync("data/derived", { recursive: true });

  const byHeight = new Map<number, RawBlockSummary>();
  for (const line of readFileSync(IN, "utf8").split("\n")) {
    if (line.trim()) {
      const r = JSON.parse(line) as RawBlockSummary;
      byHeight.set(r.height, r);
    }
  }
  const max = Math.max(...byHeight.keys());
  for (let h = 0; h <= max; h++) if (!byHeight.has(h)) throw new Error(`missing height ${h}; re-run fetch`);
  const rows = Array.from({ length: max + 1 }, (_, h) => byHeight.get(h)!);

  const headers = rows.map((r) => parseHeader(r.header));
  rows.forEach((r, h) => {
    if (headers[h].hash !== r.id) throw new Error(`height ${h}: API id ${r.id} != recomputed ${headers[h].hash}`);
  });
  verifyChain(headers);
  console.log(`chain verified: heights 0..${max}, tip ${headers[max].hash}`);

  const out: VerifiedBlock[] = [];
  let rawFetched = 0;
  for (const [h, r] of rows.entries()) {
    const header = headers[h];
    let outputScript: Uint8Array | null = null;
    let valueSats = r.reward;
    let txid: string;
    let scriptSig = r.coinbaseScriptSig;
    let verifiedBy: VerifiedBlock["coinbaseVerifiedBy"] = "rebuilt-tx";

    const rebuilt = (() => {
      if (r.txCount !== 1) return null;
      try {
        const s = scriptFromAsm(r.coinbaseOutputAsm);
        return { s, txid: txidOf(buildCoinbaseTx(r.coinbaseScriptSig, r.reward, s)) };
      } catch {
        return null;
      }
    })();

    if (rebuilt && rebuilt.txid === header.merkleRoot) {
      outputScript = rebuilt.s;
      txid = rebuilt.txid;
    } else {
      const blk = parseRawBlock(await rawBlock(h, header.hash));
      rawFetched++;
      if (blk.header.hash !== header.hash) throw new Error(`height ${h}: raw block hash mismatch`);
      if (merkleRoot(blk.txs.map((t) => t.txid)) !== header.merkleRoot) {
        throw new Error(`height ${h}: raw block merkle root mismatch`);
      }
      const cb = blk.txs[0];
      if (cb.outputs.length !== 1) console.warn(`  height ${h}: coinbase has ${cb.outputs.length} outputs; tracking vout 0`);
      outputScript = hexToBytes(cb.outputs[0].script);
      valueSats = cb.outputs[0].value;
      txid = cb.txid;
      scriptSig = cb.inputs[0].scriptSig;
      verifiedBy = "raw-block-blockstream";
    }

    const pubkey = pubkeyFromP2pk(outputScript);
    out.push({
      height: h,
      hash: header.hash,
      time: header.time,
      nonce: header.nonce,
      nonceLsb: header.nonce & 0xff,
      extraNonce: parseCoinbaseScriptSig(scriptSig).extraNonce,
      txCount: r.txCount,
      coinbaseTxid: txid,
      outputScript: Buffer.from(outputScript).toString("hex"),
      valueSats,
      pubkey,
      displayAddress: pubkey ? p2pkAddress(pubkey) : null,
      coinbaseVerifiedBy: verifiedBy,
    });
  }

  writeFileSync(OUT, out.map((b) => JSON.stringify(b)).join("\n") + "\n");
  console.log(`coinbases verified: ${out.length} (${rawFetched} via raw blocks from Blockstream) -> ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
