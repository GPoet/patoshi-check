import { describe, expect, it } from "vitest";
import { classify, inPatoshiNonceRange, type ClassifyInput } from "./classify.js";

describe("nonce LSB range", () => {
  it("matches [0..9] and [19..58] only", () => {
    const hits = Array.from({ length: 256 }, (_, i) => i).filter(inPatoshiNonceRange);
    expect(hits).toEqual([...Array.from({ length: 10 }, (_, i) => i), ...Array.from({ length: 40 }, (_, i) => 19 + i)]);
  });
});

/**
 * Synthetic chain: a Patoshi-like miner owns even heights with a steep
 * ExtraNonce counter (+8 per own block) and in-range nonces; a second miner
 * owns odd heights with a slow counter (+1 per own block) and nonces that
 * land in the Patoshi range ~20% of the time, as happens by chance.
 */
function synthetic(n = 600): ClassifyInput[] {
  const out: ClassifyInput[] = [];
  let fast = 5;
  let slow = 300;
  for (let h = 1; h <= n; h++) {
    if (h % 2 === 0) {
      fast += 8;
      out.push({ height: h, nonceLsb: 20 + (h % 39), extraNonce: fast });
    } else {
      slow += 1;
      out.push({ height: h, nonceLsb: h % 5 === 0 ? 30 : 120, extraNonce: slow });
    }
  }
  return out;
}

describe("classify", () => {
  it("labels the steep in-range counter Patoshi (tier A)", () => {
    const res = classify(synthetic());
    const evens = res.filter((r) => r.height % 2 === 0);
    expect(evens.every((r) => r.tier === "A")).toBe(true);
  });

  it("does NOT label chance nonce matches from a slow miner as Patoshi", () => {
    const res = classify(synthetic());
    const slowInRange = res.filter((r) => r.height % 2 === 1 && r.height % 5 === 0);
    expect(slowInRange.length).toBeGreaterThan(0);
    expect(slowInRange.every((r) => r.tier === "nonce-only")).toBe(true);
  });

  it("labels slow out-of-range blocks as not Patoshi", () => {
    const res = classify(synthetic());
    expect(res.filter((r) => r.height % 2 === 1 && r.height % 5 !== 0).every((r) => r.tier === "none")).toBe(true);
  });

  it("follows a counter across a restart as a new track", () => {
    const blocks = synthetic(600).map((b) =>
      b.height % 2 === 0 && b.height > 300 ? { ...b, extraNonce: (b.extraNonce as number) - 1190 } : b,
    );
    const res = classify(blocks);
    expect(res.filter((r) => r.height % 2 === 0).every((r) => r.tier === "A")).toBe(true);
  });

  it("marks an out-of-range block sitting exactly on a Patoshi line as tier B (line-only)", () => {
    const blocks = synthetic().map((b) => (b.height === 200 ? { ...b, nonceLsb: 15 } : b));
    expect(classify(blocks).find((r) => r.height === 200)?.tier).toBe("B");
  });

  it("never classifies a block with no parsable ExtraNonce as tier A", () => {
    const blocks = synthetic().map((b) => (b.height === 200 ? { ...b, extraNonce: null } : b));
    expect(classify(blocks).find((r) => r.height === 200)?.tier).not.toBe("A");
  });

  it("keeps the fast track intact when decoy blocks sit just below it", () => {
    // Slow miner's chance matches form a dense-enough track crossing the fast one.
    const base = synthetic();
    const fastAt = (h: number) => base.find((b) => b.height === h)!.extraNonce as number;
    const blocks = base.map((b) => {
      // make the slow miner's in-range blocks sit just below the fast line near h=300
      if (b.height % 2 === 1 && b.height > 280 && b.height < 320) {
        return { ...b, nonceLsb: 30, extraNonce: fastAt(b.height + 1) - 3 };
      }
      return b;
    });
    const res = classify(blocks);
    expect(res.filter((r) => r.height % 2 === 0).every((r) => r.tier === "A")).toBe(true);
  });

  it("extends a track backwards over its steep first blocks", () => {
    const base = synthetic();
    // first 4 Patoshi blocks climb much faster than the rest
    const blocks = base.map((b) => (b.height % 2 === 0 && b.height <= 8 ? { ...b, extraNonce: b.height * 2 } : b));
    const res = classify(blocks);
    expect(res.filter((r) => r.height % 2 === 0).every((r) => r.tier === "A")).toBe(true);
  });

  it("attributes a short but dense counter run (early-2009 restarts every ~12 blocks)", () => {
    // 12 consecutive heights, steep counter, nonces in range; then a slow miner.
    const blocks: ClassifyInput[] = [];
    for (let h = 1; h <= 12; h++) blocks.push({ height: h, nonceLsb: 25, extraNonce: h * 5, time: h * 600 });
    for (let h = 13; h <= 200; h++) blocks.push({ height: h, nonceLsb: 200, extraNonce: 500 + h, time: h * 600 });
    const res = classify(blocks);
    expect(res.slice(0, 12).every((r) => r.tier === "A")).toBe(true);
  });

  it("does not attribute a short SPARSE steep run (chance matches spread out)", () => {
    const blocks: ClassifyInput[] = [];
    for (let h = 1; h <= 400; h++) {
      const sparseMatch = h % 10 === 0 && h <= 100; // 10 members over 100 heights
      blocks.push({ height: h, nonceLsb: sparseMatch ? 25 : 200, extraNonce: sparseMatch ? h * 3 : 1000 + h, time: h * 600 });
    }
    expect(classify(blocks).filter((r) => r.tier === "A")).toHaveLength(0);
  });

  it("does not extend a track backwards across a long gap", () => {
    const blocks: ClassifyInput[] = [{ height: 1, nonceLsb: 4, extraNonce: 1, time: 600 }];
    for (let h = 2; h <= 30; h++) blocks.push({ height: h, nonceLsb: 200, extraNonce: 900 + h, time: h * 600 });
    for (let h = 31; h <= 80; h++) blocks.push({ height: h, nonceLsb: 30, extraNonce: 2 + (h - 31) * 6, time: h * 600 });
    expect(classify(blocks)[0].tier).not.toBe("A");
  });

  it("drops a track member whose nonce subrange the track otherwise never uses", () => {
    // Patoshi with 2 active threads: nonces alternate between [0..9] and [19..28].
    const blocks: ClassifyInput[] = [];
    for (let h = 1; h <= 120; h++) {
      const lsb = h === 60 ? 50 : h % 2 ? 4 : 23;
      blocks.push({ height: h, nonceLsb: lsb, extraNonce: h * 6, time: h * 600 });
    }
    const res = classify(blocks);
    expect(res.find((r) => r.height === 60)?.tier).not.toBe("A");
    expect(res.filter((r) => r.height !== 60).every((r) => r.tier === "A")).toBe(true);
  });

  it("recovers a sparse track in a later era, using the era's active subranges", () => {
    const blocks: ClassifyInput[] = [];
    let en = 0;
    for (let h = 1; h <= 2000; h++) {
      // dense era establishing active subranges {0-9, 19-28}
      if (h <= 300) {
        en += 6;
        blocks.push({ height: h, nonceLsb: h % 2 ? 3 : 25, extraNonce: en, time: h * 600 });
      } else if (h >= 1000 && h % 80 === 0) {
        // sparse Patoshi: one block per 80 heights, counter still steep per height
        blocks.push({ height: h, nonceLsb: (h / 80) % 2 ? 3 : 25, extraNonce: 100 + (h - 1000) * 3, time: h * 600 });
      } else {
        blocks.push({ height: h, nonceLsb: 200, extraNonce: 5000 + h, time: h * 600 });
      }
    }
    const sparse = classify(blocks).filter((r) => r.height >= 1000 && r.height % 80 === 0);
    expect(sparse.length).toBeGreaterThanOrEqual(12);
    expect(sparse.every((r) => r.tier === "A")).toBe(true);
  });

  it("checks short tracks against the subranges active in their era", () => {
    const blocks: ClassifyInput[] = [];
    let en = 0;
    for (let h = 1; h <= 600; h++) {
      if (h <= 300) {
        // long dense track: era uses only [0..9] and [19..28]
        en += 6;
        blocks.push({ height: h, nonceLsb: h % 2 ? 3 : 25, extraNonce: en, time: h * 600 });
      } else if (h >= 400 && h < 412) {
        // short dense track (12 blocks); block 405 uses a switched-off subrange
        blocks.push({ height: h, nonceLsb: h === 405 ? 50 : h % 2 ? 3 : 25, extraNonce: 10 + (h - 400) * 6, time: h * 600 });
      } else {
        blocks.push({ height: h, nonceLsb: 200, extraNonce: 9000 + h, time: h * 600 });
      }
    }
    const res = classify(blocks);
    expect(res.find((r) => r.height === 405)?.tier).not.toBe("A");
    expect(res.filter((r) => r.height >= 400 && r.height < 412 && r.height !== 405).every((r) => r.tier === "A")).toBe(true);
  });

  it("keeps output aligned with input order and length", () => {
    const input = synthetic(100);
    expect(classify(input).map((r) => r.height)).toEqual(input.map((b) => b.height));
  });
});
