import { describe, expect, it } from "vitest";
import { buildDataset, confidenceOf, type DatasetBlock } from "./dataset.js";

function chain(n = 600): DatasetBlock[] {
  const out: DatasetBlock[] = [];
  let fast = 5;
  let slow = 300;
  for (let h = 0; h <= n; h++) {
    const fastMiner = h % 2 === 0;
    if (fastMiner) fast += 8;
    else slow += 1;
    out.push({
      height: h,
      nonceLsb: fastMiner ? 20 + (h % 39) : h % 5 === 0 ? 30 : 120,
      extraNonce: fastMiner ? fast : slow,
      hash: `h${h}`,
      time: 1231006505 + h * 600,
      coinbaseTxid: `tx${h}`,
      valueSats: 5_000_000_000,
      pubkey: null,
      displayAddress: null,
    });
  }
  return out;
}

describe("confidenceOf", () => {
  it("grades by tier and stability; low stability is never counted", () => {
    expect(confidenceOf("A", 1)).toBe("high");
    expect(confidenceOf("A", 0.95)).toBe("medium");
    expect(confidenceOf("A", 0.9)).toBe("borderline");
    expect(confidenceOf("A", 0.75)).toBe("borderline");
    expect(confidenceOf("B", 1)).toBe("borderline");
    expect(confidenceOf("nonce-only", 0.1)).toBe("borderline");
    expect(confidenceOf("none", 0)).toBeNull();
  });

  it("only attributes tier A blocks stable in at least 19 of 20 variants", () => {
    const rows = buildDataset(chain());
    expect(rows.every((r) => r.attributed === (r.tier === "A" && r.stability >= 0.95))).toBe(true);
    expect(rows.every((r) => r.attributed === (r.confidence === "high" || r.confidence === "medium"))).toBe(true);
  });
});

describe("buildDataset", () => {
  it("excludes genesis", () => {
    expect(buildDataset(chain()).some((r) => r.height === 0)).toBe(false);
  });

  it("attributes the clean fast miner, high confidence except at the line crossing", () => {
    const rows = buildDataset(chain());
    const fast = rows.filter((r) => r.height % 2 === 0);
    expect(fast).toHaveLength(300);
    expect(fast.every((r) => r.attributed)).toBe(true);
    // Near h=84 the slow miner's line crosses; a loose variant calls it ambiguous.
    expect(fast.filter((r) => r.confidence === "high").length).toBeGreaterThanOrEqual(294);
    expect(fast.every((r) => r.confidence === "high" || r.confidence === "medium")).toBe(true);
  });

  it("does not attribute the slow miner", () => {
    expect(buildDataset(chain()).filter((r) => r.height % 2 === 1 && r.attributed)).toHaveLength(0);
  });
});
