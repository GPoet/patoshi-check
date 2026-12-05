import type { WatchSource } from "./watch.js";

const TIMEOUT_MS = 30_000;
const UA = { "User-Agent": "patoshi-check-watcher/0.1" };

async function get(url: string, attempts = 5): Promise<Response> {
  let last = "";
  for (let a = 0; a < attempts; a++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) return res;
      last = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 2000 * 2 ** a));
  }
  throw new Error(`${url}: ${last}`);
}

/** Esplora API (mempool.space, blockstream.info). */
export function esplora(base: string): WatchSource {
  return {
    tipHeight: async () => Number((await (await get(`${base}/blocks/tip/height`)).text()).trim()),
    hashAt: async (h) => (await (await get(`${base}/block-height/${h}`)).text()).trim(),
    rawBlock: async (hash) => Buffer.from(await (await get(`${base}/block/${hash}/raw`)).arrayBuffer()).toString("hex"),
  };
}

/** blockchain.com: used as the independent second source. */
export const blockchainCom: WatchSource = {
  tipHeight: async () => Number((await (await get("https://blockchain.info/q/getblockcount")).text()).trim()),
  hashAt: async (h) => {
    const d = (await (await get(`https://blockchain.info/block-height/${h}?format=json`)).json()) as { blocks: { hash: string; main_chain: boolean }[] };
    const main = d.blocks.filter((b) => b.main_chain);
    if (main.length !== 1) throw new Error(`blockchain.com: ${main.length} main-chain blocks at ${h}`);
    return main[0].hash;
  },
  rawBlock: async (hash) => (await (await get(`https://blockchain.info/rawblock/${hash}?format=hex`)).text()).trim(),
};

export const MEMPOOL = "https://mempool.space/api";
export { get as fetchWithRetry };
