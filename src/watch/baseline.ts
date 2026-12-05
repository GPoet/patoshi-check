/**
 * One-time baseline: which watched coinbase outputs were already spent before
 * the watcher started. Conservative merge of independent sources:
 *  - unspent:  mempool.space says unspent AND blockchain.com lists it unspent
 *  - spent:    mempool.space says spent AND the 2-of-3 live check confirms it
 *  - disputed: anything else (recorded, never guessed)
 */
export interface BaselineInput {
  watched: string[];
  /** coinbase txid -> spending txid, per mempool.space */
  mempoolSpent: Map<string, string>;
  /** coinbase txids blockchain.com lists as unspent */
  blockchainUnspent: Set<string>;
  /** coinbase txid -> spend confirmed by the 2-of-3 live check */
  confirmedSpent: Map<string, { txid: string; blockHeight: number | null }>;
}

export interface Baseline {
  unspent: string[];
  spent: { coinbaseTxid: string; spendTxid: string; spendHeight: number | null }[];
  disputed: string[];
}

export function mergeBaseline(i: BaselineInput): Baseline {
  const out: Baseline = { unspent: [], spent: [], disputed: [] };
  for (const t of i.watched) {
    const m = i.mempoolSpent.get(t);
    const c = i.confirmedSpent.get(t);
    if (!m && i.blockchainUnspent.has(t)) out.unspent.push(t);
    else if (m && c && c.txid === m) out.spent.push({ coinbaseTxid: t, spendTxid: c.txid, spendHeight: c.blockHeight });
    else out.disputed.push(t);
  }
  return out;
}
