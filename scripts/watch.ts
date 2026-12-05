/**
 * Block watcher, run by GitHub Actions.
 *
 *   npx tsx scripts/watch.ts baseline   one-time: which watched coins were already spent
 *   npx tsx scripts/watch.ts tick       scan new blocks since the last run
 *
 * Reads the published dataset; reads and writes $STATUS_DIR (the `status` branch):
 *   state.json     watcher position and every spend found since the baseline
 *   baseline.json  spent / unspent / disputed at the baseline height
 *   status.json    small summary the website reads
 *   log.jsonl      one line per run (public audit trail)
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { checkOutput } from "../src/check/outspend.js";
import { mergeBaseline } from "../src/watch/baseline.js";
import { blockchainCom, esplora, fetchWithRetry, MEMPOOL } from "../src/watch/sources.js";
import { step, type WatchState, type Watched } from "../src/watch/watch.js";

const DIR = process.env.STATUS_DIR ?? "status";
const DATASET = process.env.DATASET ?? "dataset/patoshi-blocks.csv";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Row {
  height: number;
  attributed: boolean;
  coinbaseTxid: string;
  address: string;
}

function loadDataset(): Row[] {
  const [head, ...lines] = readFileSync(DATASET, "utf8").trim().split("\n");
  const col = Object.fromEntries(head.split(",").map((c, i) => [c, i]));
  return lines.map((l) => {
    const c = l.split(",");
    return { height: Number(c[col.height]), attributed: c[col.attributed] === "true", coinbaseTxid: c[col.coinbase_txid], address: c[col.display_address] };
  });
}

const readJson = <T,>(name: string): T | null => (existsSync(`${DIR}/${name}`) ? (JSON.parse(readFileSync(`${DIR}/${name}`, "utf8")) as T) : null);
const writeJson = (name: string, v: unknown) => writeFileSync(`${DIR}/${name}`, JSON.stringify(v, null, 2) + "\n");
const log = (entry: Record<string, unknown>) => appendFileSync(`${DIR}/log.jsonl`, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");

async function baseline(rows: Row[]) {
  const txids = rows.map((r) => r.coinbaseTxid);

  // mempool.space: batched outspends
  const mempoolSpent = new Map<string, string>();
  for (let i = 0; i < txids.length; i += 25) {
    const batch = txids.slice(i, i + 25);
    const res = (await (await fetchWithRetry(`${MEMPOOL}/txs/outspends?txids=${batch.join(",")}`)).json()) as { spent: boolean; txid?: string }[][];
    batch.forEach((t, k) => res[k]?.[0]?.spent && mempoolSpent.set(t, res[k][0].txid!));
    if (i % 2500 === 0) console.log(`  mempool ${i}/${txids.length}`);
    await sleep(300);
  }

  // blockchain.com: unspent outputs by address (dust deposits make lists long, so small batches)
  const blockchainUnspent = new Set<string>();
  const byAddress = new Map<string, string[]>();
  rows.forEach((r) => r.address && byAddress.set(r.address, [...(byAddress.get(r.address) ?? []), r.coinbaseTxid]));
  const addresses = [...byAddress.keys()];
  const want = new Set(txids);
  for (let i = 0; i < addresses.length; i += 10) {
    const batch = addresses.slice(i, i + 10);
    const res = await fetchWithRetry(`https://blockchain.info/unspent?active=${batch.join("|")}&limit=1000`).catch(() => null);
    const d = res ? ((await res.json()) as { unspent_outputs?: { tx_hash_big_endian: string; tx_output_n: number }[] }) : { unspent_outputs: [] };
    for (const u of d.unspent_outputs ?? []) if (u.tx_output_n === 0 && want.has(u.tx_hash_big_endian)) blockchainUnspent.add(u.tx_hash_big_endian);
    if (i % 2500 === 0) console.log(`  blockchain.com ${i}/${addresses.length}`);
    await sleep(500);
  }

  // every claimed spend gets the full 2-of-3 live check
  const confirmedSpent = new Map<string, { txid: string; blockHeight: number | null }>();
  const heightOf = new Map(rows.map((r) => [r.coinbaseTxid, r.height]));
  for (const t of mempoolSpent.keys()) {
    const v = await checkOutput({ txid: t, vout: 0, height: heightOf.get(t)! });
    if (v.status === "spent") confirmedSpent.set(t, { txid: v.spend!.txid, blockHeight: v.spend!.blockHeight });
    await sleep(300);
  }

  const merged = mergeBaseline({ watched: txids, mempoolSpent, blockchainUnspent, confirmedSpent });
  const mp = esplora(MEMPOOL);
  const tip = await mp.tipHeight();
  const hash = await mp.hashAt(tip);
  if ((await blockchainCom.hashAt(tip)) !== hash) throw new Error("baseline tip: sources disagree, try again");

  writeJson("baseline.json", { asOfHeight: tip, asOfHash: hash, ...merged, createdAt: new Date().toISOString() });
  const state: WatchState = { height: tip, hash, events: [], updatedAt: new Date().toISOString() };
  writeJson("state.json", state);
  writeStatus(state, merged.spent.length, merged.disputed.length, tip);
  log({ mode: "baseline", height: tip, spent: merged.spent.length, unspent: merged.unspent.length, disputed: merged.disputed.length });
  console.log(`baseline at ${tip}: ${merged.spent.length} spent, ${merged.unspent.length} unspent, ${merged.disputed.length} disputed`);
}

function writeStatus(state: WatchState, spentAtBaseline: number, disputed: number, baselineHeight: number) {
  writeJson("status.json", {
    checkedHeight: state.height,
    checkedHash: state.hash,
    checkedAt: state.updatedAt,
    baselineHeight,
    spentAtBaseline,
    disputedAtBaseline: disputed,
    movedSinceBaseline: state.events,
  });
}

async function tick(rows: Row[]) {
  const state = readJson<WatchState>("state.json");
  const base = readJson<{ asOfHeight: number; spent: unknown[]; disputed: unknown[] }>("baseline.json");
  if (!state || !base) throw new Error("no baseline yet: run `watch.ts baseline` first");
  const watched: Watched = new Map(rows.map((r) => [r.coinbaseTxid, { height: r.height, attributed: r.attributed }]));
  const { state: next, newEvents, rolledBack } = await step(state, watched, esplora(MEMPOOL), blockchainCom);
  writeJson("state.json", next);
  writeStatus(next, base.spent.length, base.disputed.length, base.asOfHeight);
  log({ mode: "tick", from: state.height, to: next.height, newEvents: newEvents.length, rolledBack });
  console.log(`checked ${state.height + 1}..${next.height}: ${newEvents.length} new Patoshi spends${rolledBack ? " (reorg rollback)" : ""}`);
  for (const e of newEvents) console.log(`  MOVED: block ${e.patoshiHeight} coinbase spent in tx ${e.txid} (block ${e.blockHeight})`);
  if (newEvents.length && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `moved=${newEvents.length}\n`);
}

const mode = process.argv[2];
mkdirSync(DIR, { recursive: true });
const rows = loadDataset();
(mode === "baseline" ? baseline(rows) : mode === "tick" ? tick(rows) : Promise.reject(new Error("usage: watch.ts baseline|tick"))).catch((e) => {
  console.error(e);
  process.exit(1);
});
