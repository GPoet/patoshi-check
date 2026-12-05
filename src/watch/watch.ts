/**
 * Block watcher: scans each new block for transactions that spend a watched
 * Patoshi coinbase output.
 *
 * Nothing from the sources is trusted blindly: each block's bytes must hash to
 * the expected block hash, link to the previous block, carry valid proof of
 * work and match its merkle root. The last block of each run is cross-checked
 * against a second, independent source.
 */
import { parseFullBlock } from "../bitcoin/fullblock.js";
import { merkleRoot } from "../bitcoin/block.js";
import { checkProofOfWork } from "../bitcoin/header.js";

export interface WatchSource {
  tipHeight(): Promise<number>;
  hashAt(height: number): Promise<string>;
  rawBlock(hash: string): Promise<string>;
}

export interface WatchEvent {
  blockHeight: number;
  blockHash: string;
  /** The transaction that spent the Patoshi coinbase. */
  txid: string;
  patoshiHeight: number;
  attributed: boolean;
}

export interface WatchState {
  height: number;
  hash: string;
  events: WatchEvent[];
  updatedAt: string;
}

/** coinbase txid -> the Patoshi block it came from */
export type Watched = Map<string, { height: number; attributed: boolean }>;

export const REORG_ROLLBACK = 6;
export const MAX_BLOCKS_PER_RUN = 30;

export async function step(
  state: WatchState,
  watched: Watched,
  primary: WatchSource,
  second: WatchSource,
  maxBlocks = MAX_BLOCKS_PER_RUN,
): Promise<{ state: WatchState; newEvents: WatchEvent[]; rolledBack: boolean }> {
  const tip = await primary.tipHeight();
  const stop = Math.min(tip, state.height + maxBlocks);
  let { height, hash } = state;
  let events = [...state.events];
  const newEvents: WatchEvent[] = [];

  for (let h = height + 1; h <= stop; h++) {
    const expected = await primary.hashAt(h);
    const block = parseFullBlock(await primary.rawBlock(expected));
    if (block.header.hash !== expected) throw new Error(`block ${h}: bytes hash to ${block.header.hash}, expected ${expected}`);
    if (!checkProofOfWork(block.header)) throw new Error(`block ${h}: insufficient proof of work`);
    if (merkleRoot(block.txs.map((t) => t.txid)) !== block.header.merkleRoot) throw new Error(`block ${h}: merkle root mismatch`);

    if (block.header.prevHash !== hash) {
      // The chain we followed was reorganised. Step back and rescan from a
      // height both sources should agree on; drop events from orphaned blocks.
      const back = Math.max(0, height - REORG_ROLLBACK);
      const anchor = await second.hashAt(back);
      events = events.filter((e) => e.blockHeight <= back);
      return { state: { height: back, hash: anchor, events, updatedAt: new Date().toISOString() }, newEvents: [], rolledBack: true };
    }

    for (const tx of block.txs) {
      for (const input of tx.inputs) {
        const hit = input.prevVout === 0 ? watched.get(input.prevTxid) : undefined;
        if (hit) newEvents.push({ blockHeight: h, blockHash: expected, txid: tx.txid, patoshiHeight: hit.height, attributed: hit.attributed });
      }
    }
    height = h;
    hash = expected;
  }

  if (height > state.height) {
    const theirs = await second.hashAt(height);
    if (theirs !== hash) throw new Error(`block ${height}: second source reports ${theirs}, we have ${hash}; not advancing`);
  }
  events = [...events, ...newEvents];
  return { state: { height, hash, events, updatedAt: new Date().toISOString() }, newEvents, rolledBack: false };
}
