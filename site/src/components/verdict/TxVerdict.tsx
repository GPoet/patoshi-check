import { useState } from "react";
import { RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtInt } from "@/lib/format";
import { useClaimCheck } from "@/lib/resolve";
import { Body, Eyebrow, HashFact, VerdictLine } from "./shared";

export function TxVerdict({ txid, onPick }: { txid: string; onPick: (h: number) => void }) {
  const [nonce, setNonce] = useState(0);
  const live = useClaimCheck(txid, nonce);
  const r = live.state === "done" ? live.value : null;

  let content: React.ReactNode = null;
  if (live.state === "error" || r?.status === "unverified") {
    content = (
      <>
        <VerdictLine state="unverified">Could not verify.</VerdictLine>
        <Body>
          {live.state === "error" ? live.message : "Transaction not found by either source. Check the ID, or try again if it was broadcast moments ago."}
        </Body>
      </>
    );
  } else if (r?.status === "no-patoshi-inputs") {
    content = (
      <>
        <VerdictLine state="neutral">No Patoshi coins in this transaction.</VerdictLine>
        <Body>
          None of its {fmtInt(r.inputCount)} input{r.inputCount === 1 ? "" : "s"} spends the reward of a Patoshi block. Whatever this transaction did, it did
          not move Satoshi's coins.
        </Body>
      </>
    );
  } else if (r?.status === "spends-patoshi") {
    const heights = r.patoshiInputs.map((i) => i.height);
    const confirmedAt = r.patoshiInputs.find((i) => i.verdict.spend?.txid === txid)?.verdict.spend?.blockHeight;
    const allAgree = r.patoshiInputs.every((i) => i.verdict.status === "spent" && i.verdict.spend?.txid === txid);
    content = (
      <>
        <VerdictLine state={allAgree ? "moved" : "unverified"}>{allAgree ? "This transaction spends Patoshi coins." : "Could not verify."}</VerdictLine>
        <Body>
          {fmtInt(heights.length)} of its {fmtInt(r.inputCount)} inputs spend rewards from Patoshi blocks.{" "}
          {allAgree
            ? confirmedAt
              ? `Confirmed in block ${fmtInt(confirmedAt)}.`
              : "Not yet confirmed in a block."
            : "The two sources do not yet agree on this spend. Treat it as unknown until both do."}
        </Body>
        <ul className="mt-4 divide-y border-y">
          {r.patoshiInputs.map((i) => (
            <li key={i.height}>
              <button className="t-data flex w-full items-center justify-between py-2 text-left hover:bg-accent" onClick={() => onPick(i.height)}>
                <span>Block {fmtInt(i.height)}</span>
                <span className="text-muted-foreground">{i.attributed ? "Patoshi" : "Borderline"}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <div aria-live="polite" aria-busy={live.state === "loading"}>
      <Eyebrow>Transaction</Eyebrow>
      {live.state === "loading" || live.state === "idle" ? <VerdictLine state="neutral" loading /> : content}
      <dl className="mt-6 border-t pt-2">
        <HashFact label="Transaction" value={txid} href={`https://mempool.space/tx/${txid}`} />
      </dl>
      {r?.source && <p className="t-small mt-2 text-muted-foreground">Transaction bytes from {r.source}, txid recomputed in your browser.</p>}
      <Button variant="outline" size="lg" className="mt-6" onClick={() => setNonce((n) => n + 1)}>
        <RotateCwIcon data-icon="inline-start" /> Check again
      </Button>
    </div>
  );
}
