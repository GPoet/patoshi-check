import { useEffect, useState } from "react";
import { RotateCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtInt } from "@/lib/format";
import { useClaimCheck, useSpendDetails } from "@/lib/resolve";
import { describeSpend } from "@core/check/spend-details";
import { rowAt } from "@/lib/data";
import { WhereItWent } from "./WhereItWent";
import { Body, Eyebrow, HashFact, VerdictLine } from "./shared";

export function TxVerdict({ txid, onPick, onHeights }: { txid: string; onPick: (h: number) => void; onHeights: (h: number[]) => void }) {
  const [nonce, setNonce] = useState(0);
  const live = useClaimCheck(txid, nonce);
  const r = live.state === "done" ? live.value : null;
  const first = r?.status === "spends-patoshi" ? r.patoshiInputs[0] : null;
  const details = useSpendDetails(first ? txid : null, first?.address ?? null);
  const [minedTime, setMinedTime] = useState<number | null>(null);
  useEffect(() => {
    if (first) void rowAt(first.height).then((row) => setMinedTime(row?.time ?? null));
  }, [first?.height]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = details.state === "done" && minedTime !== null ? describeSpend(details.value, minedTime) : null;

  // ring the Patoshi blocks this transaction spends on the plot
  const spentHeights = r?.status === "spends-patoshi" ? r.patoshiInputs.map((i) => i.height).join(",") : "";
  useEffect(() => {
    onHeights(spentHeights ? spentHeights.split(",").map(Number) : []);
  }, [spentHeights, onHeights]);

  let content: React.ReactNode = null;
  if (live.state === "error" || r?.status === "unverified") {
    content = (
      <>
        <VerdictLine state="unverified">Could not verify.</VerdictLine>
        <Body>
          {live.state === "error" || !r ? "Our data sources are busy right now. Please check back in a few minutes." : r.reason}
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
        <VerdictLine state={allAgree ? "moved" : "unverified"}>{allAgree ? (d ? `Moved Patoshi coins to ${d.to}.` : "Spends Patoshi coins.") : "Could not verify."}</VerdictLine>
        <Body>
          {r.inputCount === 1
            ? "Its only input spends the reward of a Patoshi block."
            : `${fmtInt(heights.length)} of its ${fmtInt(r.inputCount)} inputs spend rewards from Patoshi blocks.`}{" "}
          {allAgree
            ? d?.when
              ? `Moved on ${d.when}${heights.length === 1 ? `, ${d.after}` : ""}${confirmedAt ? `, in block ${fmtInt(confirmedAt)}` : ""}.`
              : confirmedAt
                ? `Confirmed in block ${fmtInt(confirmedAt)}.`
                : "Not yet confirmed in a block."
            : "Our data sources don't agree on this yet. Please check back in a few minutes."}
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
      {details.state === "done" && <WhereItWent details={details.value} />}
      <dl className="mt-6 border-t pt-2">
        <HashFact label="Transaction" value={txid} href={`https://mempool.space/tx/${txid}`} />
      </dl>
      {r?.source && <p className="t-small mt-2 text-muted-foreground">The transaction ID was recomputed in your browser from the raw transaction.</p>}
      <Button variant="outline" size="lg" className="mt-6" onClick={() => setNonce((n) => n + 1)}>
        <RotateCwIcon data-icon="inline-start" /> Check again
      </Button>
    </div>
  );
}
