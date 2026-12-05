/**
 * DEVELOPMENT ONLY: site data from an already-verified blocks JSONL, without
 * re-verifying. Output is flagged dev: true; never deploy it.
 *   npx tsx scripts/dev-site-data.ts <verified-blocks.jsonl>
 */
import { readFileSync } from "node:fs";
import { buildDataset } from "../src/patoshi/dataset.js";
import { writeSiteData } from "./site-data.js";
import type { VerifiedBlock } from "./verify-blocks.js";

const file = process.argv[2];
if (!file) throw new Error("usage: dev-site-data.ts <verified-blocks.jsonl>");
const blocks: VerifiedBlock[] = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const rows = buildDataset(blocks);
const attributed = rows.filter((r) => r.attributed);
writeSiteData("site/public/data", blocks, rows, {
  verifiedRange: { from: 0, to: blocks[blocks.length - 1].height },
  counts: { attributed: attributed.length, borderline: rows.length - attributed.length },
  btc: { attributed: attributed.reduce((s, r) => s + r.valueSats, 0) / 1e8 },
}, { dev: true });
console.log(`dev site data: ${rows.length} rows, ${attributed.length} attributed`);
