# How this tool attributes blocks to the "Patoshi" miner

This page explains exactly how we decide whether an early Bitcoin block belongs to the Patoshi pattern, and how we check whether its coins have moved. Everything here is reproducible from public chain data with the code in this repository.

## What "Patoshi" means, and what it does not

In 2013 Sergio Demian Lerner found that a large share of Bitcoin's earliest blocks were mined by one entity whose mining software left two fingerprints in the block data. That entity is widely believed to be Satoshi Nakamoto. The evidence is strong, but it is circumstantial: the pattern identifies one miner, not a person.

So this tool never says "Satoshi moved coins". It says "a coinbase output from a Patoshi-pattern block was spent".

## Step 1: we do not trust the data source

Block data comes from public APIs (mempool.space, with raw blocks from mempool.space or Blockstream). None of it is taken on trust. For every block from 0 to the end of our range we:

1. Recompute the block hash from the raw 80-byte header.
2. Check that each block points to the previous one, back to the genesis block.
3. Check the difficulty target at every block, including each 2016-block retarget, and check the proof of work against it.
4. Check the chain against checkpoints hard-coded in Bitcoin Core (blocks 11,111 and 33,333), so a fabricated low-difficulty chain cannot pass.
5. Check the final block hash against a second, independent source (Blockstream).
6. Check each block's coinbase transaction against the header's merkle root. For single-transaction blocks we rebuild the coinbase transaction and hash it. For larger blocks we parse the raw block and recompute the whole merkle tree.

If any check fails, the build stops. Nothing is published from unverified data.

## Step 2: the two fingerprints

**Nonce.** The lowest byte of the header nonce (read little-endian) in Patoshi blocks falls in 0 to 9 or 19 to 58. Lerner showed these are five subranges ([0..9], [19..28], [29..38], [39..48], [49..58]) scanned in parallel. Other miners' nonces are spread evenly over all 256 values.

**ExtraNonce.** The coinbase of every early block carries a counter, the ExtraNonce. In Patoshi's software it never reset between blocks and climbed far faster than the miner's block count, resetting only when the software restarted. Plotted against time, Patoshi's counter forms steep, nearly straight runs that no other miner produced.

The nonce alone is not enough: about one in five blocks from other miners lands in the Patoshi nonce range by chance. The ExtraNonce runs are what separate the two.

## Step 3: the classifier

Lerner never published code or a block list, so we wrote our own and publish it here (`src/patoshi/classify.ts`).

1. **Tracking.** We link blocks whose nonce is in range into runs of increasing ExtraNonce. Each next value is predicted from the run's recent rate over time. Time works better than block height, because the counter advances with hashing time and early 2009 had very uneven gaps between blocks.
2. **Patoshi runs.** A run counts as Patoshi if it climbs at least 1.5 per block height and has at least 15 members, or at least 8 members filling at least half the heights it spans. Other miners' chance nonce matches cannot form such dense, steep runs.
3. **Other miners' lines.** We also trace other miners' slower counters over all their blocks. Where a Patoshi run crosses another miner's line, a block that sits on both is ambiguous, and we leave it unattributed.
4. **Subranges.** After about block 18,000, Patoshi switched off some of the five nonce subranges, ending with two. Lerner wrote that Patoshi "starts reducing his hashrate by removing parts of the nonce range scanned", and our data shows each step. A run's members must fall in the subranges that run actually uses. A second, looser pass recovers sparse later runs, but only from subranges active in that era.
5. **Gap-fill.** A block whose ExtraNonce falls exactly between two neighbouring members of a Patoshi run, within 8 blocks, is on that run.

## Tiers and confidence

| Label | Meaning | Counted as Patoshi? |
|---|---|---|
| High | Both fingerprints, same result in 20 of 20 classifier variants | Yes |
| Medium | Both fingerprints, same result in 19 of 20 variants | Yes |
| Borderline | Fewer than 19 of 20 variants agree, or only one fingerprint | No, shown only |
| None | Neither fingerprint | No |

**What the variants are.** We classify the whole chain under 20 parameter variants, nudging each setting up and down. The count says how often a block's attribution survives. It is not a probability by itself, so we measured the error rate of each level in two independent ways.

**Check 1: coins that were already spent.** Patoshi coins almost never moved; other early miners' coins mostly did (57% of the borderline blocks we watch are spent). So among blocks we attribute, a spent coin is a strong sign of a mistake. Dividing each level's spend rate by 0.57 estimates its share of other miners' blocks. This check is what set the cutoff: blocks agreeing in only 15 to 17 of 20 variants turned out to be 15 to 30 percent other miners, so they are borderline.

**Check 2: switched-off nonce subranges.** After block 18,000 Patoshi switched off nonce subranges one by one (49-58 first, then 39-48, then 29-38). A genuine Patoshi block cannot have its nonce in a switched-off subrange, so attributed blocks that do are known mistakes. This check only covers blocks after 18,400.

| Level | Blocks | Already spent | Estimated error (check 1) | In a switched-off subrange (check 2) |
|---|---|---|---|---|
| High | 17,854 | 29 (0.16%) | 0.3% or less | 0 of 5,563 |
| Medium | 2,311 | 19 (0.82%) | about 1.4% | 1 of 1,237 |
| Borderline | 4,403 | 1,878 (43%) | mostly other miners | 561 of 3,597 |

The check 1 figure for High is an upper bound: a few genuine Patoshi coins did move, such as block 9's reward sent to Hal Finney. Borderline blocks still include genuine Patoshi blocks we could not confirm, which is why our total is below Lerner's estimate rather than above it.

## How we checked the classifier

- **Lerner's count.** Lerner re-mined the first 13,200 blocks and found 10,025 Patoshi blocks. We find 9,814. The difference is genuine Patoshi blocks we leave as borderline because they do not pass the 19 of 20 cutoff.
- **Lerner's totals.** Lerner estimates about 22,000 blocks and about 1.1 million BTC. We attribute 20,165 blocks and 1,008,252 BTC (17,854 blocks and 892,702 BTC at high confidence). The last attributed block is 54,042.
- **Known blocks.** Block 9 is attributed: its coinbase is the coin Satoshi sent to Hal Finney in block 170. Block 78, which Hal Finney said he mined himself, is not.
- **Chance check.** Blocks with an in-range nonce that no run confirms should match the number expected from other miners by chance. We measure that number from the switched-off subranges and from blocks outside the range.

## Results (dataset version 1)

| | |
|---|---|
| Blocks verified | 0 to 69,999 |
| Patoshi blocks attributed | 20,165 (high 17,854, medium 2,311) |
| BTC attributed | 1,008,252.27 |
| Borderline blocks (shown, not counted) | 4,403 |
| Last attributed block | 54,042 |

The full list is in `dataset/patoshi-blocks.csv`, with its SHA-256 in `dataset/SHA256SUMS`.

## Known limits

- **January 2009.** In the first few thousand blocks Satoshi restarted the software every few dozen blocks. Several short counters interleave, and some likely-Patoshi blocks stay borderline.
- **Later eras.** From about block 26,000 Patoshi mined roughly one block in ten, and runs are sparse. More genuine Patoshi blocks stay borderline here than earlier.
- **The 19 of 20 cutoff.** Raising the cutoff removed other miners' blocks from the count, and also left some genuine Patoshi blocks as borderline. This is why our total (20,165) is below Lerner's estimate of about 22,000.

Both limits fail in the safe direction: the tool says "nonce matches the Patoshi pattern, not confirmed", never "Satoshi's".

## Did it move?

For any coinbase output, the tool asks mempool.space, Blockstream and blockchain.com whether it has been spent. It answers only when at least two respond and none disagrees:

- **Unspent:** every responding source says so, as of the block height shown.
- **Spent:** every responding source names the same spending transaction.
- **Unverified:** fewer than two sources answered, or any two disagree. We never fall back to a single source.
- **Unspendable:** the genesis block's coinbase can never be spent.

**Coins sent to an address are not movement.** Explorers show early coinbase outputs (which pay a raw public key) under a derived "1..." address. Anyone can send coins to that address, and people do, especially to the genesis address. Those are new deposits. Only a spend of the original coinbase output means the early coins moved.

## Where moved coins went

When a Patoshi coin has been spent, the tool shows when it moved (the timestamp of the block that confirmed the spend), how long after it was mined, and every output of the spending transaction with its amount and address. Those outputs come from the transaction's raw bytes, checked against its ID in your browser.

Bitcoin addresses do not carry names. An output is named only when the recipient is publicly documented, with a link to the source. Today that is one transaction: block 9's reward, which Satoshi sent to Hal Finney on January 12, 2009 ([source](https://en.wikipedia.org/wiki/Hal_Finney_(computer_scientist))). Every other recipient is shown as an unknown address. Coins sent back to the address the block reward paid are marked as change.

## Sources

- Sergio Demian Lerner, [The Well Deserved Fortune of Satoshi Nakamoto](https://bitslog.com/2013/04/17/the-well-deserved-fortune-of-satoshi-nakamoto/) (2013)
- Sergio Demian Lerner, [Satoshi's Fortune: a more accurate figure](https://bitslog.com/2013/04/24/satoshi-s-fortune-a-more-accurate-figure/) (2013)
- Sergio Demian Lerner, [The Return of the Deniers and the Revenge of Patoshi](https://bitslog.com/2019/04/16/the-return-of-the-deniers-and-the-revenge-of-patoshi/) (2019)
- Sergio Demian Lerner, [The Patoshi Mining Machine](https://bitslog.com/2020/08/22/the-patoshi-mining-machine/) (2020)
