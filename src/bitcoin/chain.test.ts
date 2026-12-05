import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRawBlock, merkleRoot } from "./block.js";
import { verifyChain, targetToBits, expectedBits, GENESIS_HASH } from "./chain.js";
import { bitsToTarget, parseHeader } from "./header.js";

const block170 = readFileSync("test/fixtures/block170.hex", "utf8").trim();
const first300 = readFileSync("test/fixtures/blocks-0-299.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
const headers = first300.map((r) => parseHeader(r.header));

describe("raw block parsing", () => {
  it("parses block 170: Satoshi's spend of block 9's coinbase to Hal Finney", () => {
    const { header, txs } = parseRawBlock(block170);
    expect(header.hash).toBe("00000000d1145790a8694403d4063f323d499e655c83426834d4ce2f8dd4a2ee");
    expect(txs).toHaveLength(2);
    expect(txs[1].txid).toBe("f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16");
    expect(txs[1].inputs[0]).toMatchObject({
      prevTxid: "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9",
      prevVout: 0,
    });
    expect(txs[1].outputs.map((o) => o.value)).toEqual([1_000_000_000, 4_000_000_000]);
  });

  it("recomputes block 170's merkle root from its txids", () => {
    const { header, txs } = parseRawBlock(block170);
    expect(merkleRoot(txs.map((t) => t.txid))).toBe(header.merkleRoot);
  });

  it("rejects a truncated block", () => {
    expect(() => parseRawBlock(block170.slice(0, -20))).toThrow(/truncated/);
  });
});

describe("chain verification", () => {
  it("accepts the real first 300 blocks", () => {
    expect(headers[0].hash).toBe(GENESIS_HASH);
    expect(() => verifyChain(headers)).not.toThrow();
  });

  it("rejects a chain with a block swapped out", () => {
    const broken = [...headers];
    broken[150] = headers[151];
    expect(() => verifyChain(broken)).toThrow(/height 150/);
  });

  it("rejects a chain that does not start at genesis", () => {
    expect(() => verifyChain(headers.slice(1))).toThrow(/genesis/);
  });

  it("round-trips compact difficulty encoding", () => {
    for (const bits of [0x1d00ffff, 0x1d00d86a, 0x1c3fffc0, 0x1b0404cb]) {
      expect(targetToBits(bitsToTarget(bits))).toBe(bits);
    }
  });

  it("rejects a chain that contradicts a checkpoint", () => {
    expect(() => verifyChain(headers, { 150: "00".repeat(32) })).toThrow(/checkpoint/);
  });

  it("computes the first real difficulty retarget at height 32256", () => {
    const fx: { height: number; header: string }[] = JSON.parse(readFileSync("test/fixtures/retarget-32256.json", "utf8"));
    const sparse: ReturnType<typeof parseHeader>[] = [];
    for (const r of fx) sparse[r.height] = parseHeader(r.header);
    expect(sparse[32255].bits).toBe(0x1d00ffff);
    expect(expectedBits(32256, sparse)).toBe(sparse[32256].bits);
    expect(sparse[32256].bits).toBe(0x1d00d86a);
  });
});
