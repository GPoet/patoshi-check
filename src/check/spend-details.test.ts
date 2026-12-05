import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { describeSpend, spendDetails, KNOWN_RECIPIENTS } from "./spend-details.js";
import type { FetchLike } from "./outspend.js";

const HAL_TX = "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16";
const halHex = readFileSync("test/fixtures/hal-tx.hex", "utf8").trim();
const BLOCK9_ADDR = "12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S";
const MINED_9 = 1231473279; // Jan 9, 2009 03:54:39 UTC
const BLOCK170_TIME = 1231731025; // Jan 12, 2009 03:30:25 UTC

const fetcher: FetchLike = async (url) => {
  if (url.endsWith("/hex")) return { ok: true, status: 200, json: async () => ({}), text: async () => halHex };
  if (url.endsWith("/status")) return { ok: true, status: 200, json: async () => ({ confirmed: true, block_height: 170, block_time: BLOCK170_TIME }), text: async () => "" };
  throw new Error(`unexpected ${url}`);
};

describe("spendDetails", () => {
  it("reads where block 9's coins went, from bytes verified against the txid", async () => {
    const d = await spendDetails(HAL_TX, BLOCK9_ADDR, fetcher);
    expect(d.blockTime).toBe(BLOCK170_TIME);
    expect(d.outputs).toHaveLength(2);
    expect(d.outputs[0]).toMatchObject({ value: 1_000_000_000, isChange: false, knownAs: { name: "Hal Finney" } });
    expect(d.outputs[1]).toMatchObject({ value: 4_000_000_000, address: BLOCK9_ADDR, isChange: true });
  });

  it("every named recipient cites a source", () => {
    for (const k of Object.values(KNOWN_RECIPIENTS)) expect(k.sourceUrl).toMatch(/^https:\/\//);
  });
});

describe("describeSpend", () => {
  it("names a documented recipient and says when, relative to mining", () => {
    const d = { txid: HAL_TX, blockTime: BLOCK170_TIME, outputs: [
      { address: "1Q2TWHE3GMdB6BZKafqwxXtWAWgFt5Jvm3", type: "p2pk" as const, value: 1e9, isChange: false, knownAs: KNOWN_RECIPIENTS[`${HAL_TX}:0`] },
      { address: BLOCK9_ADDR, type: "p2pk" as const, value: 4e9, isChange: true },
    ] };
    expect(describeSpend(d, MINED_9)).toEqual({ to: "Hal Finney", when: "Jan 12, 2009, 03:30 UTC", after: "3 days after it was mined" });
  });

  it("says 'an unknown address' when no recipient is documented", () => {
    const d = { txid: "ab".repeat(32), blockTime: MINED_9 + 86400 * 400, outputs: [{ address: "1abc", type: "p2pkh" as const, value: 5e9, isChange: false }] };
    expect(describeSpend(d, MINED_9)).toMatchObject({ to: "an unknown address", after: "1 year after it was mined" });
  });

  it("pluralises several unknown recipients, and handles an unknown time", () => {
    const d = { txid: "ab".repeat(32), blockTime: null, outputs: [
      { address: "1a", type: "p2pkh" as const, value: 1, isChange: false },
      { address: "1b", type: "p2pkh" as const, value: 1, isChange: false },
    ] };
    expect(describeSpend(d, MINED_9)).toEqual({ to: "unknown addresses", when: null, after: null });
  });

  it("says the coins went back to the same address when every output is change", () => {
    const d = { txid: "ab".repeat(32), blockTime: MINED_9 + 3600 * 5, outputs: [{ address: BLOCK9_ADDR, type: "p2pk" as const, value: 5e9, isChange: true }] };
    expect(describeSpend(d, MINED_9)).toMatchObject({ to: "the same address", after: "less than a day after it was mined" });
  });
});
