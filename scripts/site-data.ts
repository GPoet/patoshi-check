import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { DatasetRow } from "../src/patoshi/dataset.js";
import { addressIndex, plotData, shardRows, txidIndex } from "../src/patoshi/site-export.js";
import type { VerifiedBlock } from "./verify-blocks.js";

/**
 * Writes the static files the website loads. `dev` marks data that was not
 * produced by a full verified build; the site shows a banner and the CI deploy
 * refuses it.
 */
export function writeSiteData(
  outDir: string,
  blocks: VerifiedBlock[],
  rows: DatasetRow[],
  summary: Record<string, unknown>,
  opts: { dev: boolean },
): void {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(`${outDir}/shards`, { recursive: true });
  const max = blocks[blocks.length - 1].height;
  writeFileSync(`${outDir}/plot.json`, JSON.stringify(plotData(max, (h) => blocks[h].extraNonce, rows)));
  for (const [k, shard] of shardRows(rows)) writeFileSync(`${outDir}/shards/${k}.json`, JSON.stringify(shard));
  writeFileSync(`${outDir}/addresses.json`, JSON.stringify(addressIndex(rows)));
  writeFileSync(`${outDir}/txids.json`, JSON.stringify(txidIndex(rows)));
  writeFileSync(`${outDir}/summary.json`, JSON.stringify({ ...summary, dev: opts.dev }, null, 2));
}
