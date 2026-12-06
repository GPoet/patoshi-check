import { classify, PARAMS, type ClassifyInput, type Params, type Tier } from "./classify.js";

/**
 * Parameter variants used to score how robust each block's attribution is.
 * Each varies one knob in both directions around the default.
 */
export const SENSITIVITY_GRID: Partial<Params>[] = [
  {},
  { minTrackLength: 8 },
  { minTrackLength: 25 },
  { minRatePerHeight: 1.0 },
  { minRatePerHeight: 2.0 },
  { tolRel: 0.5 },
  { tolRel: 1.0 },
  { tolAbs: 6 },
  { tolAbs: 20 },
  { maxGapHeights: 30 },
  { maxGapHeights: 120 },
  { maxBracketSpan: 4 },
  { maxBracketSpan: 16 },
  { shortTrackMinDensity: 0.35 },
  { shortTrackMinDensity: 0.7 },
  { axis: "height" },
  { subrangeMinShare: 0.05 },
  { subrangeMinShare: 0.15 },
  { pass2MaxGapHeights: 120 },
  { pass2MaxGapHeights: 480 },
];

export type Confidence = "high" | "medium" | "borderline";

export interface DatasetBlock extends ClassifyInput {
  hash: string;
  time: number;
  coinbaseTxid: string;
  valueSats: number;
  pubkey: string | null;
  displayAddress: string | null;
}

export interface DatasetRow extends DatasetBlock {
  tier: Tier;
  trackId: number | null;
  /** Share of SENSITIVITY_GRID variants that attribute this block (tier A or B). */
  stability: number;
  attributed: boolean;
  confidence: Confidence;
}

/**
 * A tier A block must hold in at least this share of variants to be counted.
 * Calibrated on coins already spent (real Patoshi coins almost never move):
 * 19/20 keeps the estimated error near 1%; 15-17/20 was 15-30% other miners.
 */
export const MIN_STABILITY = 0.95;

/**
 * Attributed: tier A (both signals) AND stable in at least MIN_STABILITY of the
 * variants (19 of 20). Less stable blocks are published as borderline: shown,
 * never counted. Error rates per level are measured in METHODOLOGY.md.
 * Tier B (on a line, nonce outside the range) is always borderline.
 */
const isAttributed = (t: Tier, stability: number) => t === "A" && stability >= MIN_STABILITY;
const attributedTier = (t: Tier) => t === "A";

export function confidenceOf(tier: Tier, stability: number): Confidence | null {
  if (isAttributed(tier, stability)) return stability === 1 ? "high" : "medium";
  if (tier === "A" || tier === "B") return "borderline";
  return stability > 0 ? "borderline" : null;
}

/**
 * Classifies blocks 1..n (genesis excluded: its output is unspendable and it
 * predates any ExtraNonce pattern) and returns every block that is attributed
 * under the default parameters or under at least one variant.
 */
export function buildDataset(blocks: DatasetBlock[]): DatasetRow[] {
  const input = blocks.filter((b) => b.height > 0);
  const runs = SENSITIVITY_GRID.map((v) => classify(input, { ...PARAMS, ...v }));
  const base = runs[0];
  const rows: DatasetRow[] = [];
  input.forEach((b, i) => {
    const stability = runs.filter((r) => attributedTier(r[i].tier)).length / runs.length;
    const confidence = confidenceOf(base[i].tier, stability);
    if (confidence === null) return;
    rows.push({
      ...b,
      tier: base[i].tier,
      trackId: base[i].trackId,
      stability,
      attributed: isAttributed(base[i].tier, stability),
      confidence,
    });
  });
  return rows;
}
