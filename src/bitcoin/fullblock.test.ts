import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseFullBlock } from "./fullblock.js";
import { merkleRoot } from "./block.js";

const hex = gunzipSync(readFileSync("test/fixtures/recent-block.hex.gz")).toString().trim();
const meta = JSON.parse(readFileSync("test/fixtures/recent-block.meta.json", "utf8"));
const block170 = readFileSync("test/fixtures/block170.hex", "utf8").trim();

describe("parseFullBlock (SegWit-era blocks)", () => {
  const b = parseFullBlock(hex);

  it("recomputes the block hash", () => {
    expect(b.header.hash).toBe(meta.hash);
  });

  it("parses every transaction and recomputes each txid", () => {
    expect(b.txs).toHaveLength(meta.n_tx);
    expect(b.txs[1].txid).toBe(meta.second_txid);
    expect(b.txs[b.txs.length - 1].txid).toBe(meta.last_txid);
  });

  it("matches the header merkle root, proving every txid is right", () => {
    expect(merkleRoot(b.txs.map((t) => t.txid))).toBe(b.header.merkleRoot);
  });

  it("reads input outpoints", () => {
    expect(b.txs[1].inputs).toHaveLength(meta.second_tx_inputs.length);
    expect(b.txs[1].inputs[0].prevTxid).toMatch(/^[0-9a-f]{64}$/);
  });

  it("also parses legacy blocks: block 170 spends block 9's coinbase", () => {
    const old = parseFullBlock(block170);
    expect(old.txs[1].inputs[0]).toEqual({ prevTxid: "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9", prevVout: 0 });
  });

  it("rejects trailing bytes", () => {
    expect(() => parseFullBlock(block170 + "00")).toThrow(/trailing/);
  });
});
