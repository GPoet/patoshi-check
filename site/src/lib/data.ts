/**
 * Loads the static dataset files produced by the verified build. Everything is
 * fetched lazily and cached; shards load only for the heights being viewed.
 */

/** Must match src/patoshi/site-export.ts. */
export const SHARD_SIZE = 1000;
export const TXID_PREFIX = 12;
export const PLOT_OTHER = 0;
export const PLOT_BORDERLINE = 1;
export const PLOT_PATOSHI = 2;

export type Confidence = "high" | "medium" | "low" | "borderline";

/** Number of classifier variants behind each stability score (from the build). */
export const DEFAULT_CHECKS = 20;

export const CONFIDENCE_LABEL: Record<Confidence, string> = { high: "High", medium: "Medium", low: "Unconfirmed", borderline: "Unconfirmed" };

/** "same result in 19 of 20 checks" */
export function checksText(stabilityPct: number, total: number): string {
  return `same result in ${Math.round((stabilityPct / 100) * total)} of ${total} checks`;
}
const CONFIDENCE: Confidence[] = ["high", "medium", "low", "borderline"];

export interface BlockRow {
  height: number;
  attributed: boolean;
  confidence: Confidence;
  stability: number; // 0..100
  coinbaseTxid: string;
  valueSats: number;
  address: string;
  time: number;
}

export interface Summary {
  verifiedRange: { from: number; to: number; tipHash?: string };
  counts: { attributed: number; borderline: number; high?: number; medium?: number; low?: number };
  btc: { attributed: number };
  csvSha256?: string;
  sensitivityGrid?: unknown[];
  builtAt?: string;
  dev: boolean;
}

export interface Plot {
  en: (number | null)[];
  t: number[];
}

export class DataError extends Error {
  path: string;
  status: number;
  constructor(path: string, status: number) {
    super(`Could not load ${path} (HTTP ${status})`);
    this.path = path;
    this.status = status;
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`/data/${path}`);
  if (!res.ok) throw new DataError(path, res.status);
  return res.json() as Promise<T>;
}

const once = <T,>(fn: () => Promise<T>) => {
  let p: Promise<T> | null = null;
  return () => (p ??= fn().catch((e) => ((p = null), Promise.reject(e))));
};

export const loadSummary = once(() => getJson<Summary>("summary.json"));
export const loadPlot = once(() => getJson<Plot>("plot.json"));
const loadAddresses = once(() => getJson<Record<string, number[]>>("addresses.json"));
const loadTxids = once(() => getJson<Record<string, number[]>>("txids.json"));

type RawRow = [number, number, number, number, string, number, string, number];
const toRow = (r: RawRow): BlockRow => ({
  height: r[0],
  attributed: r[1] === 3,
  confidence: CONFIDENCE[r[2]],
  stability: r[3],
  coinbaseTxid: r[4],
  valueSats: r[5],
  address: r[6],
  time: r[7],
});

const shards = new Map<number, Promise<Map<number, BlockRow>>>();
export function loadShard(k: number): Promise<Map<number, BlockRow>> {
  if (!shards.has(k)) {
    const p = getJson<RawRow[]>(`shards/${k}.json`)
      .then((rows) => new Map(rows.map((r) => [r[0], toRow(r)])))
      .catch((e) => {
        // a height range with no Patoshi or borderline rows has no shard file
        if (e instanceof DataError && e.status === 404) return new Map<number, BlockRow>();
        shards.delete(k);
        throw e;
      });
    shards.set(k, p);
  }
  return shards.get(k)!;
}

export async function rowAt(height: number): Promise<BlockRow | null> {
  return (await loadShard(Math.floor(height / SHARD_SIZE))).get(height) ?? null;
}

export async function rowsIn(from: number, to: number): Promise<BlockRow[]> {
  const ks: number[] = [];
  for (let k = Math.floor(from / SHARD_SIZE); k <= Math.floor(to / SHARD_SIZE); k++) ks.push(k);
  const maps = await Promise.all(ks.map(loadShard));
  return maps.flatMap((m) => [...m.values()]).filter((r) => r.height >= from && r.height <= to).sort((a, b) => a.height - b.height);
}

export async function rowByCoinbaseTxid(txid: string): Promise<BlockRow | null> {
  const heights = (await loadTxids())[txid.slice(0, TXID_PREFIX)] ?? [];
  for (const h of heights) {
    const r = await rowAt(h);
    if (r?.coinbaseTxid === txid) return r;
  }
  return null;
}

export async function rowsByAddress(address: string): Promise<BlockRow[]> {
  const heights = (await loadAddresses())[address] ?? [];
  return (await Promise.all(heights.map(rowAt))).filter((r): r is BlockRow => r !== null);
}
