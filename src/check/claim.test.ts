import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkTransaction, type PatoshiLookup } from "./claim.js";
import type { FetchLike } from "./outspend.js";

const HAL_TX = "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16";
const BLOCK9_CB = "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9";
const halHex = readFileSync("test/fixtures/hal-tx.hex", "utf8").trim();
const segHex = readFileSync("test/fixtures/segwit-tx.hex", "utf8").trim();
const segTxid = readFileSync("test/fixtures/segwit-tx.txid", "utf8").trim();

const lookup: PatoshiLookup = async (txid) =>
  txid === BLOCK9_CB ? { height: 9, attributed: true, confidence: "high", coinbaseTxid: BLOCK9_CB } : null;

function fetcher(hexByHost: Record<string, string | number>, outspend?: unknown): FetchLike {
  return async (url) => {
    const host = new URL(url).host;
    if (url.includes("/outspend/")) {
      return { ok: true, status: 200, json: async () => outspend, text: async () => "" };
    }
    if (url.endsWith("/blocks/tip/height")) return { ok: true, status: 200, json: async () => 900000, text: async () => "900000" };
    const v = hexByHost[host];
    if (typeof v === "number") return { ok: false, status: v, json: async () => ({}), text: async () => "err" };
    return { ok: true, status: 200, json: async () => v, text: async () => v ?? "" };
  };
}

const spentInHal = { spent: true, txid: HAL_TX, vin: 0, status: { confirmed: true, block_height: 170 } };

describe("checkTransaction", () => {
  it("finds that the Hal Finney tx spends Patoshi block 9, confirmed by both sources", async () => {
    const r = await checkTransaction(HAL_TX, fetcher({ "mempool.space": halHex, "blockstream.info": halHex }, spentInHal), lookup);
    expect(r.status).toBe("spends-patoshi");
    expect(r.patoshiInputs).toHaveLength(1);
    expect(r.patoshiInputs[0]).toMatchObject({ height: 9, vout: 0 });
    expect(r.patoshiInputs[0].verdict.status).toBe("spent");
  });

  it("reports a transaction that touches no Patoshi coins", async () => {
    const r = await checkTransaction(segTxid, fetcher({ "mempool.space": segHex }), lookup);
    expect(r.status).toBe("no-patoshi-inputs");
    expect(r.inputCount).toBeGreaterThan(0);
  });

  it("falls back to the second source when the first serves bytes that do not hash to the txid", async () => {
    const r = await checkTransaction(HAL_TX, fetcher({ "mempool.space": segHex, "blockstream.info": halHex }, spentInHal), lookup);
    expect(r.status).toBe("spends-patoshi");
  });

  it("is unverified when no source returns the transaction", async () => {
    const r = await checkTransaction(HAL_TX, fetcher({ "mempool.space": 404, "blockstream.info": 404 }), lookup);
    expect(r.status).toBe("unverified");
  });

  it("recognises a Patoshi coinbase txid itself without fetching it", async () => {
    const r = await checkTransaction(BLOCK9_CB, async () => {
      throw new Error("no fetch needed");
    }, lookup);
    expect(r.status).toBe("is-patoshi-coinbase");
    expect(r.coinbase?.height).toBe(9);
  });
});
