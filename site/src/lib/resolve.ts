import { useEffect, useState } from "react";
import type { Query } from "@core/check/query";
import { checkOutput, GENESIS_COINBASE_TXID, timedFetch, type Verdict } from "@core/check/outspend";
import { checkTransaction, type ClaimResult } from "@core/check/claim";
import { spendDetails, type SpendDetails } from "@core/check/spend-details";
import { rowAt, rowByCoinbaseTxid, rowsByAddress, rowsIn, type BlockRow, type Summary } from "./data";

export type Live<T> = { state: "idle" } | { state: "loading" } | { state: "done"; value: T } | { state: "error"; message: string };

export type Result =
  | { type: "none" }
  | { type: "invalid"; hint: string }
  | { type: "block"; height: number; row: BlockRow | null; outOfRange: boolean; genesis: boolean; via?: "coinbase" }
  | { type: "range"; from: number; to: number; rows: BlockRow[]; total: number; outOfRange: boolean }
  | { type: "tx"; txid: string }
  | { type: "address"; address: string; addrType: "p2pkh" | "p2sh" | "segwit"; rows: BlockRow[] }
  | { type: "blockhash"; hash: string; height: number | null };

/** Resolves the local, dataset-only part of a query. Network checks run separately. */
export async function resolveLocal(q: Query, summary: Summary): Promise<Result> {
  const max = summary.verifiedRange.to;
  switch (q.kind) {
    case "empty":
      return { type: "none" };
    case "invalid":
      return { type: "invalid", hint: q.hint };
    case "height":
      return {
        type: "block",
        height: q.height,
        row: q.height <= max ? await rowAt(q.height) : null,
        outOfRange: q.height > max,
        genesis: q.height === 0,
      };
    case "range": {
      const to = Math.min(q.to, max);
      return {
        type: "range",
        from: q.from,
        to: q.to,
        rows: q.from <= max ? await rowsIn(q.from, to) : [],
        total: q.to - q.from + 1,
        outOfRange: q.to > max,
      };
    }
    case "txid": {
      const row = await rowByCoinbaseTxid(q.txid);
      if (row) return { type: "block", height: row.height, row, outOfRange: false, genesis: false, via: "coinbase" };
      if (q.txid === GENESIS_COINBASE_TXID) return { type: "block", height: 0, row: null, outOfRange: false, genesis: true, via: "coinbase" };
      return { type: "tx", txid: q.txid };
    }
    case "address":
      return { type: "address", address: q.address, addrType: q.type, rows: q.type === "p2pkh" ? await rowsByAddress(q.address) : [] };
    case "blockhash": {
      // We do not trust an API to map a hash to a height; we only suggest it.
      let height: number | null = null;
      try {
        const res = await fetch(`https://mempool.space/api/block/${q.hash}`);
        if (res.ok) height = ((await res.json()) as { height: number }).height;
      } catch {
        height = null;
      }
      return { type: "blockhash", hash: q.hash, height };
    }
  }
}

/** Live two-source check for one coinbase output. `nonce` re-runs it. */
export function useOutputCheck(row: BlockRow | null, genesis: boolean, nonce: number): Live<Verdict> {
  const [live, setLive] = useState<Live<Verdict>>({ state: "idle" });
  const txid = genesis ? GENESIS_COINBASE_TXID : row?.coinbaseTxid;
  const height = genesis ? 0 : row?.height;
  useEffect(() => {
    if (!txid || height === undefined) return setLive({ state: "idle" });
    let alive = true;
    setLive({ state: "loading" });
    checkOutput({ txid, vout: 0, height })
      .then((value) => alive && setLive({ state: "done", value }))
      .catch((e: Error) => alive && setLive({ state: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [txid, height, nonce]);
  return live;
}

const lookup = async (txid: string) => {
  const r = await rowByCoinbaseTxid(txid);
  return r ? { height: r.height, attributed: r.attributed, confidence: r.confidence, coinbaseTxid: r.coinbaseTxid, address: r.address } : null;
};

export function useClaimCheck(txid: string | null, nonce: number): Live<ClaimResult> {
  const [live, setLive] = useState<Live<ClaimResult>>({ state: "idle" });
  useEffect(() => {
    if (!txid) return setLive({ state: "idle" });
    let alive = true;
    setLive({ state: "loading" });
    checkTransaction(txid, timedFetch, lookup)
      .then((value) => alive && setLive({ state: "done", value }))
      .catch((e: Error) => alive && setLive({ state: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [txid, nonce]);
  return live;
}

/** Where a spent coinbase went; runs only once a spend is confirmed by the live check. */
export function useSpendDetails(spendTxid: string | null, coinbaseAddress: string | null): Live<SpendDetails> {
  const [live, setLive] = useState<Live<SpendDetails>>({ state: "idle" });
  useEffect(() => {
    if (!spendTxid) return setLive({ state: "idle" });
    let alive = true;
    setLive({ state: "loading" });
    spendDetails(spendTxid, coinbaseAddress, timedFetch)
      .then((value) => alive && setLive({ state: "done", value }))
      .catch((e: Error) => alive && setLive({ state: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [spendTxid, coinbaseAddress]);
  return live;
}

export const RANGE_LIVE_CAP = 100;
const RANGE_CONCURRENCY = 4;

export interface RangeProgress {
  done: number;
  total: number;
  verdicts: Map<number, Verdict>;
}

/** Live-checks up to RANGE_LIVE_CAP coinbases, 4 at a time, reporting progress. */
export async function checkRange(rows: BlockRow[], onProgress: (p: RangeProgress) => void, signal: AbortSignal): Promise<RangeProgress> {
  const todo = rows.slice(0, RANGE_LIVE_CAP);
  const verdicts = new Map<number, Verdict>();
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < todo.length && !signal.aborted) {
      const r = todo[next++];
      verdicts.set(r.height, await checkOutput({ txid: r.coinbaseTxid, vout: 0, height: r.height }));
      done++;
      onProgress({ done, total: todo.length, verdicts });
    }
  };
  await Promise.all(Array.from({ length: RANGE_CONCURRENCY }, worker));
  return { done, total: todo.length, verdicts };
}
