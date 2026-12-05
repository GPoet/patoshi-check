import { describe, expect, it } from "vitest";
import { checkOutput, SOURCES, type FetchLike } from "./outspend.js";

const TXID = "0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9";
const GENESIS_CB = "4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b";

type Reply = { status?: number; body?: unknown; throws?: boolean };

/** Fake fetch keyed by source host; each host answers outspend + tip. */
function fakeFetch(replies: Record<string, { outspend: Reply; tip?: Reply }>): FetchLike {
  return async (url: string) => {
    const host = new URL(url).host;
    const r = replies[host];
    if (!r) throw new Error(`unexpected host ${host}`);
    const reply = url.includes("/outspend/") ? r.outspend : (r.tip ?? { body: 900000 });
    if (reply.throws) throw new Error("network down");
    const status = reply.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => reply.body,
      text: async () => String(reply.body),
    };
  };
}

const unspent = { outspend: { body: { spent: false } } };
const spentIn = (txid: string, height: number | null) => ({
  outspend: {
    body: {
      spent: true,
      txid,
      vin: 0,
      status: height === null ? { confirmed: false } : { confirmed: true, block_height: height, block_hash: "bb" },
    },
  },
});
const [A, B] = SOURCES.map((s) => new URL(s.base).host);

describe("checkOutput", () => {
  it("reports UNSPENT only when both sources agree", async () => {
    const v = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: unspent, [B]: unspent }));
    expect(v.status).toBe("unspent");
    expect(v.sources).toHaveLength(2);
    expect(v.sources.every((s) => s.ok)).toBe(true);
    expect(v.tipHeight).toBe(900000);
  });

  it("reports SPENT with the spending tx when both sources agree", async () => {
    const r = spentIn("f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16", 170);
    const v = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: r, [B]: r }));
    expect(v.status).toBe("spent");
    expect(v.spend).toMatchObject({ txid: "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16", confirmed: true, blockHeight: 170 });
  });

  it("is UNVERIFIED when the sources disagree", async () => {
    const v = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: unspent, [B]: spentIn("aa".repeat(32), 1) }));
    expect(v.status).toBe("unverified");
    expect(v.reason).toMatch(/disagree/i);
  });

  it("flags an unconfirmed spend seen by only one source, without calling it moved", async () => {
    const v = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: spentIn("cc".repeat(32), null), [B]: unspent }));
    expect(v.status).toBe("unverified");
    expect(v.reason).toMatch(/unconfirmed spend/i);
  });

  it("is UNVERIFIED when one source errors (never falls back to a single source)", async () => {
    const v = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: unspent, [B]: { outspend: { throws: true } } }));
    expect(v.status).toBe("unverified");
    expect(v.sources.find((s) => !s.ok)?.error).toMatch(/network down/);
  });

  it("is UNVERIFIED on HTTP errors and malformed bodies", async () => {
    const v1 = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: unspent, [B]: { outspend: { status: 429, body: "slow down" } } }));
    expect(v1.status).toBe("unverified");
    const v2 = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: unspent, [B]: { outspend: { body: { nonsense: 1 } } } }));
    expect(v2.status).toBe("unverified");
  });

  it("answers genesis without any network call: its output is unspendable", async () => {
    const v = await checkOutput({ txid: GENESIS_CB, vout: 0, height: 0 }, async () => {
      throw new Error("must not fetch");
    });
    expect(v.status).toBe("unspendable");
  });

  it("rejects malformed txids before querying", async () => {
    await expect(checkOutput({ txid: "xyz", vout: 0, height: 5 }, fakeFetch({}))).rejects.toThrow(/txid/);
  });

  it("stamps every verdict with the check time", async () => {
    const v = await checkOutput({ txid: TXID, vout: 0, height: 9 }, fakeFetch({ [A]: unspent, [B]: unspent }));
    expect(Number.isNaN(Date.parse(v.checkedAt))).toBe(false);
  });
});
