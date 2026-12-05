# Did Satoshi's coins move?

Check for yourself whether coins from early Bitcoin blocks attributed to Satoshi Nakamoto (the "Patoshi" mining pattern) have moved.

- **Dataset:** `dataset/patoshi-blocks.csv` lists every attributed and borderline block from 0 to 69,999, built from chain data that is verified block by block. See `dataset/SHA256SUMS`.
- **Method:** [METHODOLOGY.md](METHODOLOGY.md) explains how blocks are attributed, how reliable each confidence level is, and the known limits.
- **Live check:** the website asks mempool.space, Blockstream and blockchain.com from your browser, and answers only when at least two agree and none disagrees.
- **Watcher:** a GitHub Action scans every new block for spends of Patoshi coins. Its state and a log of every run are on the `status` branch.

## Rebuild the dataset

```bash
npm ci
npx tsx scripts/fetch-blocks.ts        # block summaries 0..69,999 from mempool.space
npx tsx scripts/p2p-fetch-blocks.ts    # raw multi-transaction blocks from Bitcoin peers
npx tsx scripts/build-dataset.ts       # verify everything, classify, write dataset/
npm test
```

Nothing from the data sources is trusted: every header is re-hashed, linked to genesis, checked against its difficulty and Bitcoin Core's checkpoints, and every coinbase is matched to its merkle root.

## Credit

The Patoshi pattern was discovered by Sergio Demian Lerner. This project uses his two published fingerprints with its own, documented classifier.
