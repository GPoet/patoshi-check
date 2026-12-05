/**
 * Verified blocks -> published dataset.
 *
 * In:  data/raw/mempool-blocks.jsonl, re-verified from scratch on every build
 * Out: dataset/patoshi-blocks.csv  attributed + borderline blocks, one row each
 *      dataset/summary.json        counts, totals, calibration, parameters
 *      dataset/SHA256SUMS          hashes of the two files above
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildDataset, SENSITIVITY_GRID, type DatasetRow } from "../src/patoshi/dataset.js";
import { PARAMS, classify } from "../src/patoshi/classify.js";
import { verifyBlocks, type VerifiedBlock } from "./verify-blocks.js";
import { writeSiteData } from "./site-data.js";

const OUT_DIR = process.env.OUT_DIR ?? "dataset";
const LERNER_BENCHMARK = { heightBelow: 13_200, patoshiBlocks: 10_025, source: "https://bitslog.com/2020/08/22/the-patoshi-mining-machine/" };
const CHANCE_IN_RANGE = 50 / 256;

const sats = (n: number) => (n / 1e8).toFixed(8);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function csv(rows: DatasetRow[]): string {
  const head = "height,block_hash,time_utc,tier,confidence,stability,attributed,track_id,nonce_lsb,extra_nonce,coinbase_txid,vout,value_btc,pubkey,display_address";
  const body = rows.map((r) =>
    [
      r.height,
      r.hash,
      new Date(r.time * 1000).toISOString(),
      r.tier,
      r.confidence,
      r.stability.toFixed(3),
      r.attributed,
      r.trackId ?? "",
      r.nonceLsb,
      r.extraNonce ?? "",
      r.coinbaseTxid,
      0,
      sats(r.valueSats),
      r.pubkey ?? "",
      r.displayAddress ?? "",
    ].join(","),
  );
  return [head, ...body].join("\n") + "\n";
}

/** Nonce-only blocks beyond what chance predicts: an estimate of missed Patoshi blocks. */
function chanceCalibration(blocks: VerifiedBlock[]) {
  const tiers = classify(blocks.filter((b) => b.height > 0));
  const none = tiers.filter((t) => t.tier === "none").length;
  const nonceOnly = tiers.filter((t) => t.tier === "nonce-only").length;
  const expected = (none * CHANCE_IN_RANGE) / (1 - CHANCE_IN_RANGE);
  return { nonceOnly, expectedByChance: Math.round(expected), excess: Math.round(nonceOnly - expected) };
}

async function main() {
  const blocks = await verifyBlocks(process.env.IN);
  blocks.forEach((b, i) => {
    if (b.height !== i) throw new Error(`input not contiguous at index ${i}`);
  });

  const rows = buildDataset(blocks);
  const attributed = rows.filter((r) => r.attributed);
  const by = (c: string) => rows.filter((r) => r.confidence === c);
  const btc = (rs: DatasetRow[]) => Number(sats(rs.reduce((s, r) => s + r.valueSats, 0)));
  const tip = blocks[blocks.length - 1];

  const csvText = csv(rows);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}/patoshi-blocks.csv`, csvText);

  const summary = {
    datasetVersion: 1,
    verifiedRange: { from: 0, to: tip.height, tipHash: tip.hash },
    verification:
      "Every header: genesis link, prev-hash linkage, difficulty retargets and proof of work recomputed locally. Every coinbase: txid matched to the header merkle root.",
    counts: {
      attributed: attributed.length,
      high: by("high").length,
      medium: by("medium").length,
      low: by("low").length,
      borderline: by("borderline").length,
    },
    btc: { attributed: btc(attributed), high: btc(by("high")) },
    lastAttributedHeight: Math.max(...attributed.map((r) => r.height)),
    benchmark: {
      ...LERNER_BENCHMARK,
      ours: attributed.filter((r) => r.height < LERNER_BENCHMARK.heightBelow).length,
    },
    chanceCalibration: chanceCalibration(blocks),
    params: PARAMS,
    sensitivityGrid: SENSITIVITY_GRID,
    csvSha256: sha256(csvText),
  };
  const summaryText = JSON.stringify(summary, null, 2) + "\n";
  writeFileSync(`${OUT_DIR}/summary.json`, summaryText);
  writeFileSync(
    `${OUT_DIR}/SHA256SUMS`,
    `${sha256(csvText)}  patoshi-blocks.csv\n${sha256(summaryText)}  summary.json\n`,
  );
  mkdirSync("data/derived", { recursive: true });
  writeFileSync("data/derived/blocks.jsonl", blocks.map((b) => JSON.stringify(b)).join("\n") + "\n");
  writeSiteData(process.env.SITE_DATA_DIR ?? "site/public/data", blocks, rows, summary, { dev: false });
  console.log(JSON.stringify({ ...summary, params: undefined, sensitivityGrid: undefined }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
