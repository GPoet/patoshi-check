/**
 * "Did this move?" for one coinbase output.
 *
 * Asks three independent APIs whether the output is spent. Answers only when at
 * least two respond and every responding source agrees; any disagreement, or
 * fewer than two answers, yields "unverified". A missing answer is never
 * reported as "not moved".
 *
 * Runs in the browser (user's own fresh query) and in Node (the block watcher).
 */

export const GENESIS_COINBASE_TXID = "4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b";

export const SOURCES = [
  { name: "mempool.space", base: "https://mempool.space/api", kind: "esplora" },
  { name: "blockstream.info", base: "https://blockstream.info/api", kind: "esplora" },
  { name: "blockchain.com", base: "https://blockchain.info", kind: "blockchain" },
] as const;
type Source = (typeof SOURCES)[number];

export const MIN_AGREEING = 2;

/** People see these; raw source errors stay in `detail` for debugging. */
export const MESSAGES = {
  busy: "Our data sources are busy right now. Please check back in a few minutes.",
  disagree: "Our data sources don't agree on this yet. Please check back in a few minutes.",
  pending: "A new transaction may be spending this output, but it isn't confirmed everywhere yet. Please check back in a few minutes.",
  unspent: "Every responding source reports this output unspent.",
  spent: "Every responding source reports the same spending transaction.",
} as const;

export type FetchLike = (
  url: string,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

/** Every source request gets a deadline: a hung source must become "unverified", never an endless spinner. */
export const SOURCE_TIMEOUT_MS = 12_000;
export const timedFetch = (url: string, ms: number = SOURCE_TIMEOUT_MS) => fetch(url, { signal: AbortSignal.timeout(ms) });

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
  /** Shown to people: always the generic "No answer". */
  error?: string;
  /** Raw detail for debugging; never displayed. */
  detail?: string;
}

export interface Verdict {
  output: OutputRef;
  status: "unspent" | "spent" | "unverified" | "unspendable";
  reason: string;
  spend?: Spend;
  /** Lowest tip height among answering sources: the answer holds at least as of this block. */
  tipHeight?: number;
  sources: SourceAnswer[];
  checkedAt: string;
}

const TXID_RE = /^[0-9a-f]{64}$/;
const isObj = (x: unknown): x is Record<string, any> => typeof x === "object" && x !== null;

async function get(fetchFn: FetchLike, url: string): Promise<{ json: () => Promise<unknown>; text: () => Promise<string> }> {
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(url);
  } catch (e) {
    const timedOut = e instanceof Error && e.name === "TimeoutError";
    throw new Error(`${url}: ${timedOut ? "timed out" : e instanceof Error ? e.message : String(e)}`);
  }
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

const getJson = async (f: FetchLike, url: string) => (await get(f, url)).json();

async function getTip(f: FetchLike, url: string): Promise<number> {
  const tip = Number(String(await (await get(f, url)).text()).trim());
  if (!Number.isInteger(tip) || tip <= 0) throw new Error(`${url}: malformed tip height`);
  return tip;
}

function spendOrThrow(txid: unknown, height: unknown): Spend {
  if (typeof txid !== "string" || !TXID_RE.test(txid)) throw new Error("spend without a valid txid");
  const blockHeight = Number.isInteger(height) && (height as number) > 0 ? (height as number) : null;
  return { txid, confirmed: blockHeight !== null, blockHeight };
}

async function askEsplora(src: Source, o: OutputRef, f: FetchLike) {
  const [b, tip] = await Promise.all([getJson(f, `${src.base}/tx/${o.txid}/outspend/${o.vout}`), getTip(f, `${src.base}/blocks/tip/height`)]);
  if (!isObj(b) || typeof b.spent !== "boolean") throw new Error("malformed outspend reply");
  if (!b.spent) return { spent: false, tipHeight: tip };
  const confirmed = b.status?.confirmed === true;
  if (confirmed && !Number.isInteger(b.status.block_height)) throw new Error("confirmed spend without a block height");
  return { spent: true, spend: spendOrThrow(b.txid, confirmed ? b.status.block_height : null), tipHeight: tip };
}

async function askBlockchain(src: Source, o: OutputRef, f: FetchLike) {
  const [tx, tip] = await Promise.all([getJson(f, `${src.base}/rawtx/${o.txid}?cors=true`), getTip(f, `${src.base}/q/getblockcount?cors=true`)]);
  if (!isObj(tx) || tx.hash !== o.txid || !Array.isArray(tx.out) || !isObj(tx.out[o.vout])) throw new Error("malformed rawtx reply");
  const out = tx.out[o.vout];
  if (typeof out.spent !== "boolean") throw new Error("malformed output");
  if (!out.spent) return { spent: false, tipHeight: tip };
  const idx = out.spending_outpoints?.[0]?.tx_index;
  if (idx === undefined) throw new Error("spent output without a spending outpoint");
  const spender = await getJson(f, `${src.base}/rawtx/${idx}?cors=true`);
  if (!isObj(spender)) throw new Error("malformed spender reply");
  return { spent: true, spend: spendOrThrow(spender.hash, spender.block_height), tipHeight: tip };
}

async function askSource(src: Source, o: OutputRef, f: FetchLike): Promise<SourceAnswer> {
  try {
    const a = src.kind === "esplora" ? await askEsplora(src, o, f) : await askBlockchain(src, o, f);
    return { source: src.name, ok: true, ...a };
  } catch (e) {
    return { source: src.name, ok: false, error: "No answer", detail: e instanceof Error ? e.message : String(e) };
  }
}

/** What a source claims, as one comparable key: "unspent" or the spending txid. */
const claim = (s: SourceAnswer) => (s.spent ? s.spend!.txid : "unspent");

export async function checkOutput(o: OutputRef, fetchFn: FetchLike = timedFetch): Promise<Verdict> {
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
  const answered = sources.filter((s) => s.ok);
  if (answered.length < MIN_AGREEING) return { ...base, status: "unverified", reason: MESSAGES.busy };

  const tipHeight = Math.min(...answered.map((s) => s.tipHeight!));
  const claims = new Set(answered.map(claim));

  if (claims.size > 1) {
    // One source seeing a fresh unconfirmed spend that others do not show yet.
    const unconfirmed = answered.find((s) => s.spent && !s.spend!.confirmed);
    const pending = unconfirmed && claims.size === 2 && claims.has("unspent");
    return { ...base, tipHeight, status: "unverified", spend: pending ? unconfirmed.spend : undefined, reason: pending ? MESSAGES.pending : MESSAGES.disagree };
  }
  if (claims.has("unspent")) return { ...base, tipHeight, status: "unspent", reason: MESSAGES.unspent };
  const spend = answered.find((s) => s.spend!.confirmed)?.spend ?? answered[0].spend!;
  return { ...base, tipHeight, status: "spent", spend, reason: MESSAGES.spent };
}
