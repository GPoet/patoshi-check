import { describe, expect, it } from "vitest";
import { addressIndex, plotData, shardRows, toSiteRow, txidIndex, SHARD_SIZE } from "./site-export.js";
import type { DatasetRow } from "./dataset.js";

const row = (height: number, over: Partial<DatasetRow> = {}): DatasetRow => ({
  height,
  nonceLsb: 20,
  extraNonce: 10,
  hash: "h",
  time: 1231006505 + height,
  coinbaseTxid: "ab".repeat(32),
  valueSats: 5_000_000_000,
  pubkey: "04aa",
  displayAddress: `addr${height}`,
  tier: "A",
  trackId: 1,
  stability: 0.95,
  attributed: true,
  confidence: "medium",
  ...over,
});

describe("site export", () => {
  it("encodes a row compactly and losslessly for the fields the site uses", () => {
    expect(toSiteRow(row(9))).toEqual([9, 3, 1, 95, "ab".repeat(32), 5_000_000_000, "addr9", 1231006514]);
  });

  it("shards rows by height range", () => {
    const shards = shardRows([row(1), row(999), row(SHARD_SIZE), row(2500)]);
    expect([...shards.keys()]).toEqual([0, 1, 2]);
    expect(shards.get(0)!.map((r) => r[0])).toEqual([1, 999]);
  });

  it("indexes display addresses, keeping every height for repeats", () => {
    const idx = addressIndex([row(1), row(2, { displayAddress: "addr1" }), row(3, { displayAddress: null })]);
    expect(idx).toEqual({ addr1: [1, 2] });
  });

  it("builds plot arrays indexed by height from the dataset's own categories", () => {
    const p = plotData(3, (h) => (h === 2 ? null : h * 10), [row(1), row(2, { attributed: false, tier: "nonce-only", confidence: "borderline" })]);
    expect(p).toEqual({ en: [0, 10, null, 30], t: [0, 2, 1, 0] });
  });

  it("indexes coinbase txids by a 12-character prefix", () => {
    const idx = txidIndex([row(1, { coinbaseTxid: "aa".repeat(32) }), row(2, { coinbaseTxid: "aa".repeat(6) + "bb".repeat(26) })]);
    expect(idx).toEqual({ ["aa".repeat(6)]: [1, 2] });
  });
});
