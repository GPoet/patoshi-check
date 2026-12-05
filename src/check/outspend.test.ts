import { describe, expect, it } from "vitest";
import { checkOutput, SOURCES, timedFetch, MESSAGES, type FetchLike } from "./outspend.js";

const TXID = "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9";
const HAL = "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16";
const GENESIS_CB = "4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b";
const TIP = 900000;

/** What one source says about the output: unspent, spent in a tx (height or null = unconfirmed), or failing. */
type Say = { unspent: true } | { spentIn: string; height: number | null } | { fail: number | "network" | "timeout" };

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => String(typeof body === "object" ? JSON.stringify(body) : body) });

/** Fake fetch for all three sources; each answers in its own API shape. */
function fake(say: Record<string, Say>): FetchLike {
  return async (url: string) => {
    const host = new URL(url).host;
    const s = say[host];
    if (!s) throw new Error(`unexpected host ${host}`);
    if ("fail" in s) {
      if (s.fail === "network") throw new Error("network down");
      if (s.fail === "timeout") throw Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
      return { ok: false, status: s.fail, json: async () => ({}), text: async () => "raw server detail" };
    }
    if (url.includes("/blocks/tip/height") || url.includes("getblockcount")) return ok(TIP);
    if (host === "blockchain.info") {
      if (url.includes(`/rawtx/${TXID}`)) {
        const out = "unspent" in s ? { spent: false, spending_outpoints: [] } : { spent: true, spending_outpoints: [{ tx_index: 777, n: 0 }] };
        return ok({ hash: TXID, out: [out] });
      }
      if (url.includes("/rawtx/777") && "spentIn" in s) return ok({ hash: s.spentIn, block_height: s.height ?? undefined });
      throw new Error(`unexpected url ${url}`);
    }
    // Esplora (mempool.space, blockstream.info)
    if ("unspent" in s) return ok({ spent: false });
    return ok({ spent: true, txid: s.spentIn, vin: 0, status: s.height === null ? { confirmed: false } : { confirmed: true, block_height: s.height } });
  };
}

const [M, B, C] = SOURCES.map((s) => new URL(s.base).host);
const ref = { txid: TXID, vout: 0, height: 9 };
const spent170: Say = { spentIn: HAL, height: 170 };
const unspent: Say = { unspent: true };

describe("checkOutput, two of three", () => {
  it("has three independent sources", () => {
    expect(SOURCES.map((s) => s.name)).toEqual(["mempool.space", "blockstream.info", "blockchain.com"]);
  });

  it("reports UNSPENT when all three agree", async () => {
    const v = await checkOutput(ref, fake({ [M]: unspent, [B]: unspent, [C]: unspent }));
    expect(v.status).toBe("unspent");
    expect(v.tipHeight).toBe(TIP);
  });

  it("reports SPENT with the spending tx when all three agree", async () => {
    const v = await checkOutput(ref, fake({ [M]: spent170, [B]: spent170, [C]: spent170 }));
    expect(v.status).toBe("spent");
    expect(v.spend).toMatchObject({ txid: HAL, confirmed: true, blockHeight: 170 });
  });

  it("answers when two agree and the third is down", async () => {
    const v = await checkOutput(ref, fake({ [M]: spent170, [B]: { fail: 429 }, [C]: spent170 }));
    expect(v.status).toBe("spent");
  });

  it("is UNVERIFIED when only one source answers", async () => {
    const v = await checkOutput(ref, fake({ [M]: unspent, [B]: { fail: 429 }, [C]: { fail: "network" } }));
    expect(v.status).toBe("unverified");
    expect(v.reason).toBe(MESSAGES.busy);
  });

  it("is UNVERIFIED when any two answering sources disagree, even if two agree", async () => {
    const v = await checkOutput(ref, fake({ [M]: unspent, [B]: unspent, [C]: { spentIn: "aa".repeat(32), height: 5 } }));
    expect(v.status).toBe("unverified");
    expect(v.reason).toBe(MESSAGES.disagree);
  });

  it("flags an unconfirmed spend seen by one source as pending, without calling it moved", async () => {
    const v = await checkOutput(ref, fake({ [M]: { spentIn: "cc".repeat(32), height: null }, [B]: unspent, [C]: unspent }));
    expect(v.status).toBe("unverified");
    expect(v.reason).toBe(MESSAGES.pending);
  });

  it("never shows raw source errors to people, but keeps them for debugging", async () => {
    const v = await checkOutput(ref, fake({ [M]: unspent, [B]: { fail: 429 }, [C]: { fail: "timeout" } }));
    const failed = v.sources.filter((s) => !s.ok);
    expect(failed.map((s) => s.error)).toEqual(["No answer", "No answer"]);
    expect(failed[0].detail).toMatch(/429/);
    expect(failed[1].detail).toMatch(/timed out/);
    expect(v.reason).not.toMatch(/blockstream|429|HTTP/i);
  });

  it("treats malformed replies as no answer", async () => {
    const bad: FetchLike = async (url) => (new URL(url).host === M ? ok({ nonsense: 1 }) : fake({ [B]: unspent, [C]: unspent })(url));
    const v = await checkOutput(ref, bad);
    expect(v.sources.find((s) => s.source === "mempool.space")?.ok).toBe(false);
    expect(v.status).toBe("unspent");
  });

  it("answers genesis without any network call: its output is unspendable", async () => {
    const v = await checkOutput({ txid: GENESIS_CB, vout: 0, height: 0 }, async () => {
      throw new Error("must not fetch");
    });
    expect(v.status).toBe("unspendable");
  });

  it("rejects malformed txids before querying", async () => {
    await expect(checkOutput({ txid: "xyz", vout: 0, height: 5 }, fake({}))).rejects.toThrow(/txid/);
  });

  it("stamps every verdict with the check time", async () => {
    const v = await checkOutput(ref, fake({ [M]: unspent, [B]: unspent, [C]: unspent }));
    expect(Number.isNaN(Date.parse(v.checkedAt))).toBe(false);
  });

  it("timedFetch aborts requests that take too long", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((_u: string, init?: RequestInit) =>
      new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
    try {
      await expect(timedFetch("https://example.invalid", 20)).rejects.toMatchObject({ name: "TimeoutError" });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
