import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTx } from "./tx.js";

const hal = readFileSync("test/fixtures/hal-tx.hex", "utf8").trim();
const segwit = readFileSync("test/fixtures/segwit-tx.hex", "utf8").trim();
const segwitTxid = readFileSync("test/fixtures/segwit-tx.txid", "utf8").trim();
const segwitInputs: [string, number][] = JSON.parse(readFileSync("test/fixtures/segwit-tx.inputs.json", "utf8"));

describe("parseTx", () => {
  it("parses the legacy Satoshi -> Hal Finney transaction and recomputes its txid", () => {
    const tx = parseTx(hal);
    expect(tx.txid).toBe("f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16");
    expect(tx.segwit).toBe(false);
    expect(tx.inputs).toEqual([{ prevTxid: "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9", prevVout: 0 }]);
    expect(tx.outputs.map((o) => o.value)).toEqual([1_000_000_000, 4_000_000_000]);
  });

  it("parses a SegWit transaction, computing the txid without witness data", () => {
    const tx = parseTx(segwit);
    expect(tx.segwit).toBe(true);
    expect(tx.txid).toBe(segwitTxid);
    expect(tx.inputs.map((i) => [i.prevTxid, i.prevVout])).toEqual(segwitInputs);
  });

  it("rejects trailing garbage and truncation", () => {
    expect(() => parseTx(hal + "00")).toThrow(/trailing/);
    expect(() => parseTx(hal.slice(0, -10))).toThrow();
  });
});
