import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { step, type WatchSource, type WatchState, type Watched } from "./watch.js";
import { parseFullBlock } from "../bitcoin/fullblock.js";

// Real chain fixtures: block 170 (spends block 9's coinbase) is the only real block we have
// whose parent we can link; so the fake source serves a two-block chain 169 -> 170.
const raw170 = readFileSync("test/fixtures/block170.hex", "utf8").trim();
const b170 = parseFullBlock(raw170);
const HASH169 = b170.header.prevHash;
const HASH170 = b170.header.hash;

const watched: Watched = new Map([["0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9", { height: 9, attributed: true }]]);

function source(over: Partial<WatchSource> = {}): WatchSource {
  return {
    tipHeight: async () => 170,
    hashAt: async (h) => (h === 170 ? HASH170 : h === 169 ? HASH169 : "ff".repeat(32)),
    rawBlock: async (hash) => {
      if (hash !== HASH170) throw new Error("unknown block");
      return raw170;
    },
    ...over,
  };
}

const at169: WatchState = { height: 169, hash: HASH169, events: [], updatedAt: "" };

describe("watcher step", () => {
  it("finds a spend of a watched Patoshi coinbase in a new block", async () => {
    const { state, newEvents } = await step(at169, watched, source(), source());
    expect(state.height).toBe(170);
    expect(state.hash).toBe(HASH170);
    expect(newEvents).toEqual([
      { blockHeight: 170, blockHash: HASH170, txid: "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16", patoshiHeight: 9, attributed: true },
    ]);
    expect(state.events).toHaveLength(1);
  });

  it("does nothing when already at the tip", async () => {
    const s = { ...at169, height: 170, hash: HASH170 };
    const { state, newEvents } = await step(s, watched, source(), source());
    expect(newEvents).toEqual([]);
    expect(state.height).toBe(170);
  });

  it("rejects a block whose bytes do not hash to the expected block hash", async () => {
    const tampered = raw170.slice(0, 150) + (raw170[150] === "0" ? "1" : "0") + raw170.slice(151);
    await expect(step(at169, watched, source({ rawBlock: async () => tampered }), source())).rejects.toThrow(/hash/);
  });

  it("refuses to advance when the second source disagrees about the new tip block", async () => {
    const second = source({ hashAt: async () => "ab".repeat(32) });
    await expect(step(at169, watched, source(), second)).rejects.toThrow(/second source/);
  });

  it("rolls back on a reorg instead of scanning a block that does not link", async () => {
    const forked = { ...at169, hash: "cd".repeat(32), events: [{ blockHeight: 169, blockHash: "cd".repeat(32), txid: "x", patoshiHeight: 1, attributed: true }] };
    const { state, rolledBack } = await step(forked, watched, source(), source());
    expect(rolledBack).toBe(true);
    expect(state.height).toBeLessThan(169);
    expect(state.events).toEqual([]);
  });
});
