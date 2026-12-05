/**
 * "Did this move?" for one coinbase output.
 *
 * Asks two independent Esplora-compatible APIs whether the output is spent and
 * answers only when both agree. Any error, malformed reply or disagreement
 * yields "unverified": a missing answer is never reported as "not moved".
 *
 * Runs in the browser (user's own fresh query) and in Node (the block watcher).
 */

export const GENESIS_COINBASE_TXID = "4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b";

export const SOURCES = [
  { name: "mempool.space", base: "https://mempool.space/api" },
  { name: "blockstream.info", base: "https://blockstream.info/api" },
] as const;

export type FetchLike = (
  url: string,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

export interface OutputRef {
  txid: string;
  vout: number;
  height: number;
}

export interface Spend {
  txid: string;
  confirmed: boolean;
  blockHeight: number | null;
}

export interface SourceAnswer {
  source: string;
  ok: boolean;
  spent?: boolean;
  spend?: Spend;
  tipHeight?: number;
  error?: string;
}

export interface Verdict {
  output: OutputRef;
  status: "unspent" | "spent" | "unverified" | "unspendable";
  reason: string;
  spend?: Spend;
  /** Lowest tip height reported by the sources: the answer holds at least as of this block. */
  tipHeight?: number;
  sources: SourceAnswer[];
  checkedAt: string;
}

const TXID_RE = /^[0-9a-f]{64}$/;

function parseOutspend(body: unknown): { spent: boolean; spend?: Spend } {
  if (typeof body !== "object" || body === null || typeof (body as any).spent !== "boolean") {
    throw new Error("malformed outspend reply");
  }
  const b = body as any;
  if (!b.spent) return { spent: false };
  if (typeof b.txid !== "string" || !TXID_RE.test(b.txid)) throw new Error("spent reply without a valid txid");
  const confirmed = b.status?.confirmed === true;
  const blockHeight = confirmed && Number.isInteger(b.status.block_height) ? b.status.block_height : null;
  if (confirmed && blockHeight === null) throw new Error("confirmed spend without a block height");
  return { spent: true, spend: { txid: b.txid, confirmed, blockHeight } };
}

async function getJson(fetchFn: FetchLike, url: string): Promise<unknown> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}: ${(await res.text()).slice(0, 120)}`);
  return res.json();
}

async function askSource(src: (typeof SOURCES)[number], o: OutputRef, fetchFn: FetchLike): Promise<SourceAnswer> {
  try {
    const [outspend, tip] = await Promise.all([
      getJson(fetchFn, `${src.base}/tx/${o.txid}/outspend/${o.vout}`),
      getJson(fetchFn, `${src.base}/blocks/tip/height`),
    ]);
    if (!Number.isInteger(tip)) throw new Error("malformed tip height");
    return { source: src.name, ok: true, ...parseOutspend(outspend), tipHeight: tip as number };
  } catch (e) {
    return { source: src.name, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function checkOutput(o: OutputRef, fetchFn: FetchLike = fetch as unknown as FetchLike): Promise<Verdict> {
  if (!TXID_RE.test(o.txid)) throw new Error(`invalid txid: ${o.txid}`);
  if (!Number.isInteger(o.vout) || o.vout < 0) throw new Error(`invalid vout: ${o.vout}`);
  const checkedAt = new Date().toISOString();

  if (o.txid === GENESIS_COINBASE_TXID) {
    return {
      output: o,
      status: "unspendable",
      reason: "The genesis block's coinbase is not in the UTXO set; it can never be spent. Coins sent to its address are new deposits, not movement.",
      sources: [],
      checkedAt,
    };
  }

  const sources = await Promise.all(SOURCES.map((s) => askSource(s, o, fetchFn)));
  const base = { output: o, sources, checkedAt };
  const failed = sources.filter((s) => !s.ok);
  if (failed.length) {
    return { ...base, status: "unverified", reason: `Could not get an answer from ${failed.map((s) => s.source).join(" and ")}.` };
  }
  const tipHeight = Math.min(...sources.map((s) => s.tipHeight!));
  const [a, b] = sources;

  if (!a.spent && !b.spent) {
    return { ...base, tipHeight, status: "unspent", reason: "Both sources report this output unspent." };
  }
  if (a.spent && b.spent && a.spend!.txid === b.spend!.txid) {
    return { ...base, tipHeight, status: "spent", spend: a.spend!.confirmed ? a.spend : b.spend, reason: "Both sources report the same spending transaction." };
  }
  const unconfirmed = sources.find((s) => s.spent && !s.spend!.confirmed);
  if (unconfirmed && sources.some((s) => !s.spent)) {
    return {
      ...base,
      tipHeight,
      status: "unverified",
      spend: unconfirmed.spend,
      reason: `${unconfirmed.source} sees an unconfirmed spend that the other source does not yet show. Re-check in a few minutes.`,
    };
  }
  return { ...base, tipHeight, status: "unverified", reason: "The sources disagree about this output." };
}
