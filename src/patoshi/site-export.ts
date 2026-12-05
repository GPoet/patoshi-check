import type { Tier } from "./classify.js";
import type { DatasetRow } from "./dataset.js";

/** Tier codes used in the compact site files. */
export const TIER_CODE: Record<Tier, number> = { none: 0, "nonce-only": 1, B: 2, A: 3 };
export const CONFIDENCE_CODES = ["high", "medium", "low", "borderline"] as const;

/** [height, tierCode, confidenceCode, stabilityPct, coinbaseTxid, valueSats, displayAddress, unixTime] */
export type SiteRow = [number, number, number, number, string, number, string, number];

export const SHARD_SIZE = 1000;

export interface PlotData {
  /** ExtraNonce per height (index = height); null when unparsable. */
  en: (number | null)[];
  /** Display category per height (index = height): 0 other miner, 1 borderline, 2 Patoshi (attributed). */
  t: number[];
}

export const PLOT_OTHER = 0;
export const PLOT_BORDERLINE = 1;
export const PLOT_PATOSHI = 2;

/** Plot categories come from the published dataset, so the plot never disagrees with the table. */
export function plotData(maxHeight: number, extraNonce: (h: number) => number | null, rows: DatasetRow[]): PlotData {
  const t = new Array<number>(maxHeight + 1).fill(PLOT_OTHER);
  for (const r of rows) t[r.height] = r.attributed ? PLOT_PATOSHI : PLOT_BORDERLINE;
  const en = Array.from({ length: maxHeight + 1 }, (_, h) => extraNonce(h));
  return { en, t };
}

export function toSiteRow(r: DatasetRow): SiteRow {
  return [
    r.height,
    TIER_CODE[r.tier],
    CONFIDENCE_CODES.indexOf(r.confidence),
    Math.round(r.stability * 100),
    r.coinbaseTxid,
    r.valueSats,
    r.displayAddress ?? "",
    r.time,
  ];
}

export function shardRows(rows: DatasetRow[]): Map<number, SiteRow[]> {
  const shards = new Map<number, SiteRow[]>();
  for (const r of rows) {
    const k = Math.floor(r.height / SHARD_SIZE);
    if (!shards.has(k)) shards.set(k, []);
    shards.get(k)!.push(toSiteRow(r));
  }
  return shards;
}

/** Display address -> heights. An address can map to several blocks. */
export function addressIndex(rows: DatasetRow[]): Record<string, number[]> {
  const idx: Record<string, number[]> = {};
  for (const r of rows) {
    if (!r.displayAddress) continue;
    (idx[r.displayAddress] ??= []).push(r.height);
  }
  return idx;
}

/** First 12 hex chars of each coinbase txid -> heights (prefix collisions are resolved against the shard). */
export const TXID_PREFIX = 12;
export function txidIndex(rows: DatasetRow[]): Record<string, number[]> {
  const idx: Record<string, number[]> = {};
  for (const r of rows) (idx[r.coinbaseTxid.slice(0, TXID_PREFIX)] ??= []).push(r.height);
  return idx;
}
