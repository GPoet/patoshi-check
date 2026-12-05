import { describe, expect, it } from "vitest";
import { mergeBaseline } from "./baseline.js";

const A = "aa".repeat(32), B = "bb".repeat(32), C = "cc".repeat(32), D = "dd".repeat(32);

describe("mergeBaseline", () => {
  it("unspent only when both sources agree; spent only when the live check confirms", () => {
    const r = mergeBaseline({
      watched: [A, B, C, D],
      mempoolSpent: new Map([[B, "11".repeat(32)], [C, "22".repeat(32)]]),
      blockchainUnspent: new Set([A, D]),
      confirmedSpent: new Map([[B, { txid: "11".repeat(32), blockHeight: 500 }]]),
    });
    expect(r.unspent).toEqual([A, D]);
    expect(r.spent).toEqual([{ coinbaseTxid: B, spendTxid: "11".repeat(32), spendHeight: 500 }]);
    // C: mempool says spent, live check did not confirm it
    expect(r.disputed).toEqual([C]);
  });

  it("marks disagreement on 'unspent' as disputed, never as unspent", () => {
    const r = mergeBaseline({ watched: [A], mempoolSpent: new Map(), blockchainUnspent: new Set(), confirmedSpent: new Map() });
    expect(r.unspent).toEqual([]);
    expect(r.disputed).toEqual([A]);
  });
});
