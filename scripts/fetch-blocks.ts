/**
 * Pull block summaries (raw header + coinbase script + coinbase output script)
 * for heights 0..MAX_HEIGHT from mempool.space and append them to a JSONL cache.
 *
 * Nothing here is trusted: build-dataset re-verifies every header (PoW, chain
 * linkage back to genesis) and every coinbase (merkle root) before use.
 *
 * Resumable: re-running skips heights already in the cache.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const MAX_HEIGHT = Number(process.env.MAX_HEIGHT ?? 69_999);
const OUT = process.env.OUT ?? "data/raw/mempool-blocks.jsonl";
const BASE = "https://mempool.space/api";
const PAGE = 15; // /v1/blocks/:h returns h, h-1, ..., h-14
const USER_AGENT = "patoshi-check/0.1";

export interface RawBlockSummary {
  height: number;
  id: string;
  header: string;
  txCount: number;
  coinbaseScriptSig: string;
  coinbaseOutputAsm: string;
  reward: number;
}

function loadDoneHeights(path: string): Set<number> {
  if (!existsSync(path)) return new Set();
  const done = new Set<number>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (line.trim()) done.add((JSON.parse(line) as RawBlockSummary).height);
  }
  return done;
}

async function getJson(url: string, attempt = 0): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  } catch (e) {
    // dropped sockets, DNS blips: retry with the same backoff as 429/5xx
    if (attempt >= 8) throw e;
    const wait = Math.min(60_000, 1_000 * 2 ** attempt);
    console.warn(`  network error on ${url} (${(e as Error).message}), retry in ${wait}ms`);
    await new Promise((r) => setTimeout(r, wait));
    return getJson(url, attempt + 1);
  }
  if (res.status === 429 || res.status >= 500) {
    if (attempt >= 8) throw new Error(`${url} -> ${res.status} after ${attempt} retries`);
    const wait = Math.min(60_000, 1_000 * 2 ** attempt);
    console.warn(`  ${res.status} on ${url}, retry in ${wait}ms`);
    await new Promise((r) => setTimeout(r, wait));
    return getJson(url, attempt + 1);
  }
  if (!res.ok) throw new Error(`${url} -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

function toSummary(b: any): RawBlockSummary {
  const x = b.extras;
  if (!x?.header || typeof x.coinbaseRaw !== "string" || typeof x.coinbaseSignature !== "string") {
    throw new Error(`block ${b.height}: response missing header/coinbase fields`);
  }
  return {
    height: b.height,
    id: b.id,
    header: x.header,
    txCount: b.tx_count,
    coinbaseScriptSig: x.coinbaseRaw,
    coinbaseOutputAsm: x.coinbaseSignature,
    reward: x.reward,
  };
}

async function main() {
  mkdirSync(dirname(OUT), { recursive: true });
  const done = loadDoneHeights(OUT);
  console.log(`cache has ${done.size} blocks; target 0..${MAX_HEIGHT}`);
  for (let top = PAGE - 1; top - (PAGE - 1) <= MAX_HEIGHT; top += PAGE) {
    const wanted = Array.from({ length: PAGE }, (_, i) => top - i).filter((h) => h <= MAX_HEIGHT);
    if (wanted.every((h) => done.has(h))) continue;
    const blocks = (await getJson(`${BASE}/v1/blocks/${top}`)) as any[];
    const lines = blocks
      .filter((b) => b.height <= MAX_HEIGHT && !done.has(b.height))
      .map((b) => JSON.stringify(toSummary(b)));
    if (lines.length) appendFileSync(OUT, lines.join("\n") + "\n");
    for (const b of blocks) done.add(b.height);
    if (top % 1500 === 14) console.log(`  through height ${top} (${done.size} cached)`);
  }
  console.log(`done: ${done.size} blocks cached in ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
