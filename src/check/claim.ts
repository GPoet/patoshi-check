/**
 * Check a claim like "transaction X moved Satoshi's coins".
 *
 * The transaction's raw bytes are fetched and its txid recomputed locally, so a
 * source cannot misreport what it spends. Each input is matched against the
 * verified Patoshi set; each match then gets the two-source spent check.
 */
import { parseTx } from "../bitcoin/tx.js";
import { checkOutput, SOURCES, type FetchLike, type Verdict } from "./outspend.js";

export interface PatoshiRef {
  height: number;
  attributed: boolean;
  confidence: string;
  coinbaseTxid: string;
}

/** Resolves a coinbase txid to its row in the verified Patoshi dataset, or null. */
export type PatoshiLookup = (txid: string) => Promise<PatoshiRef | null>;

export interface ClaimResult {
  txid: string;
  status: "spends-patoshi" | "no-patoshi-inputs" | "is-patoshi-coinbase" | "unverified";
  reason: string;
  inputCount: number;
  patoshiInputs: (PatoshiRef & { vout: number; verdict: Verdict })[];
  coinbase?: PatoshiRef;
  source?: string;
}

async function fetchVerifiedTx(txid: string, fetchFn: FetchLike) {
  const errors: string[] = [];
  for (const src of SOURCES) {
    try {
      const res = await fetchFn(`${src.base}/tx/${txid}/hex`);
      if (!res.ok) {
        errors.push(`${src.name}: HTTP ${res.status}`);
        continue;
      }
      const tx = parseTx((await res.text()).trim());
      if (tx.txid !== txid) {
        errors.push(`${src.name}: returned bytes that do not hash to this txid`);
        continue;
      }
      return { tx, source: src.name };
    } catch (e) {
      errors.push(`${src.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { errors };
}

export async function checkTransaction(txid: string, fetchFn: FetchLike, lookup: PatoshiLookup): Promise<ClaimResult> {
  const base = { txid, inputCount: 0, patoshiInputs: [] };
  const own = await lookup(txid);
  if (own) {
    return { ...base, status: "is-patoshi-coinbase", coinbase: own, reason: `This is the coinbase of block ${own.height}.` };
  }

  const got = await fetchVerifiedTx(txid, fetchFn);
  if (!("tx" in got) || !got.tx) {
    return { ...base, status: "unverified", reason: `Could not load this transaction. ${got.errors.join("; ")}` };
  }
  const { tx, source } = got;
  // Early coinbases have exactly one output, so only vout 0 can be a Patoshi coin.
  const looked = await Promise.all(tx.inputs.map(async (i) => ({ i, ref: i.prevVout === 0 ? await lookup(i.prevTxid) : null })));
  const matches = looked.flatMap(({ i, ref }) => (ref ? [{ i, ref }] : []));

  if (!matches.length) {
    return {
      ...base,
      inputCount: tx.inputs.length,
      source,
      status: "no-patoshi-inputs",
      reason: `None of this transaction's ${tx.inputs.length} input${tx.inputs.length === 1 ? "" : "s"} is a Patoshi coinbase output.`,
    };
  }

  const patoshiInputs = await Promise.all(
    matches.map(async ({ i, ref }) => ({
      ...ref,
      vout: i.prevVout,
      verdict: await checkOutput({ txid: i.prevTxid, vout: i.prevVout, height: ref.height }, fetchFn),
    })),
  );
  return {
    ...base,
    inputCount: tx.inputs.length,
    source,
    patoshiInputs,
    status: "spends-patoshi",
    reason: `This transaction spends ${patoshiInputs.length} Patoshi coinbase output${patoshiInputs.length === 1 ? "" : "s"}.`,
  };
}
