/**
 * Pre-fetch raw blocks for every multi-tx block into data/raw/blocks/<height>.hex.
 *
 * The server is irrelevant to trust: verify-blocks checks each raw block's
 * header hash against the verified chain and its merkle root before use. So we
 * use whichever source is not rate-limiting us. Resumable.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { RawBlockSummary } from "./fetch-blocks.js";

const IN = "data/raw/mempool-blocks.jsonl";
const RAW_DIR = "data/raw/blocks";
const SOURCES = ["https://mempool.space/api", "https://blockstream.info/api"];
const PACE_MS = Number(process.env.PACE_MS ?? 250);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchRaw(hash: string): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    for (const base of SOURCES) {
      try {
        const res = await fetch(`${base}/block/${hash}/raw`, { headers: { "User-Agent": "patoshi-check/0.1" } });
        if (res.ok) return Buffer.from(await res.arrayBuffer()).toString("hex");
      } catch {
        // try the next source
      }
    }
    await sleep(Math.min(60_000, 2_000 * 2 ** attempt));
  }
  throw new Error(`raw block ${hash}: all sources failed after 10 rounds`);
}

async function main() {
  mkdirSync(RAW_DIR, { recursive: true });
  const todo = readFileSync(IN, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as RawBlockSummary)
    .filter((r) => r.txCount > 1 && !existsSync(`${RAW_DIR}/${r.height}.hex`))
    .sort((a, b) => a.height - b.height);
  console.log(`${todo.length} raw blocks to fetch`);
  for (const [k, r] of todo.entries()) {
    writeFileSync(`${RAW_DIR}/${r.height}.hex`, await fetchRaw(r.id));
    if (k % 250 === 0) console.log(`  ${k}/${todo.length} (height ${r.height})`);
    await sleep(PACE_MS);
  }
  console.log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
