import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Summary } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import { CopyButton } from "./verdict/shared";

const REPO_METHODOLOGY = "METHODOLOGY.md";

function H({ children }: { children: ReactNode }) {
  return <h3 className="t-heading mt-8 mb-2">{children}</h3>;
}
function P({ children }: { children: ReactNode }) {
  return <p className="mb-3 text-[15px] leading-6 text-foreground/90">{children}</p>;
}

export function Methodology({ open, onOpenChange, summary }: { open: boolean; onOpenChange: (o: boolean) => void; summary: Summary }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full p-0 shadow-sheet sm:max-w-[640px]">
        <ScrollArea className="h-full">
          <div className="px-8 py-8">
            <SheetHeader className="p-0">
              <SheetTitle className="t-title">How attribution works</SheetTitle>
              <SheetDescription>Everything here is reproducible from public chain data with the published code.</SheetDescription>
            </SheetHeader>

            <H>What the Patoshi pattern is</H>
            <P>
              In 2013 Sergio Demian Lerner found that a large share of Bitcoin's earliest blocks were mined by one entity whose mining software left two
              fingerprints in the block data. That entity is widely believed to be Satoshi Nakamoto. The evidence is strong but circumstantial: the pattern
              identifies one miner, not a person. So this site says a Patoshi block's reward was spent, never that Satoshi moved coins.
            </P>

            <H>The two fingerprints</H>
            <P>
              The lowest byte of the block nonce falls in 0 to 9 or 19 to 58, five ranges scanned in parallel. The coinbase ExtraNonce is a counter that never
              reset between blocks and climbed much faster than any other miner's. On the plot, Patoshi's counter draws the steep runs. Later, Patoshi switched off
              some of the five ranges; the classifier follows that.
            </P>

            <H>How blocks are tiered</H>
            <P>
              A block counts as Patoshi only when both fingerprints agree and the result holds up: we re-run the classifier under 20 slightly different
              settings. High means the same result in all 20; medium means 19. Anything less, or a block with only one fingerprint, is borderline. It is
              shown, but never counted.
            </P>

            <H>How reliable that is</H>
            <P>
              Satoshi's coins almost never moved, while other early miners' coins mostly did. So a spent coin among our attributed blocks is a sign of a
              mistake. Measured that way, high-confidence blocks are at most 0.3% wrong and medium about 1.4%. A second check, based on the parts of the nonce
              range Patoshi switched off after block 18,000, agrees. Borderline blocks are mostly other miners, which is why they are never counted.
            </P>

            <H>We do not trust the data source</H>
            <P>
              Every block header from 0 to {fmtInt(summary.verifiedRange.to)} was re-hashed, linked back to the genesis block, checked against its difficulty
              target and Bitcoin Core's checkpoints, and every coinbase was matched to its block's merkle root. The final block was confirmed by an independent
              source.
            </P>

            <H>How the live check works</H>
            <P>
              Your browser asks mempool.space, Blockstream and blockchain.com whether a block reward has been spent. The site answers only when at least two
              respond and none disagrees. Otherwise the answer is "could not verify", never "not moved". For a transaction, its raw bytes are downloaded and its ID recomputed in your
              browser, so a source cannot misreport what it spends.
            </P>

            <H>What counts as movement</H>
            <P>
              Explorers show early block rewards under a "1..." address. Anyone can send coins to that address, and people do, especially to the genesis
              address. Those are new deposits. Only a spend of the original block reward means the coins moved.
            </P>

            <H>Limits</H>
            <P>
              In January 2009 the software restarted every few dozen blocks, and after block 26,000 Patoshi mined about one block in ten. Some genuine Patoshi
              blocks in both periods are left as borderline. Both limits fail safe: they can only under-count.
            </P>

            <H>Dataset</H>
            <dl className="mt-2 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <dt className="t-label">Patoshi blocks</dt>
                <dd className="t-data">{fmtInt(summary.counts.attributed)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="t-label">BTC attributed</dt>
                <dd className="t-data">{fmtInt(Math.round(summary.btc.attributed))}</dd>
              </div>
              {summary.csvSha256 && (
                <div>
                  <dt className="t-label">Dataset SHA-256</dt>
                  <dd className="mt-1 flex items-center gap-1">
                    <span className="t-hash break-all">{summary.csvSha256}</span>
                    <CopyButton value={summary.csvSha256} label="dataset hash" />
                  </dd>
                </div>
              )}
            </dl>
            <p className="t-small mt-6 text-muted-foreground">
              The full method, with sources, is in {REPO_METHODOLOGY} alongside the code. Sergio Demian Lerner's original research is at{" "}
              <a className="underline underline-offset-4" href="https://bitslog.com/2019/04/16/the-return-of-the-deniers-and-the-revenge-of-patoshi/" target="_blank" rel="noreferrer">
                bitslog.com
              </a>
              .
            </p>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}
