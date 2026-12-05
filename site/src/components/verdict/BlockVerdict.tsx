import { useState } from "react";
import { LinkIcon, RotateCwIcon, TableIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BlockRow } from "@/lib/data";
import { checksText, CONFIDENCE_LABEL, DEFAULT_CHECKS, PLOT_BORDERLINE, PLOT_OTHER, PLOT_PATOSHI } from "@/lib/data";
import { fmtBtc, fmtDate, fmtInt } from "@/lib/format";
import { useOutputCheck, useSpendDetails } from "@/lib/resolve";
import { describeSpend } from "@core/check/spend-details";
import { WhereItWent } from "./WhereItWent";
import { TierDot } from "@/components/plot/FingerprintPlot";
import { Body, Eyebrow, Fact, HashFact, Sources, VerdictLine } from "./shared";


interface Props {
  height: number;
  row: BlockRow | null;
  outOfRange: boolean;
  genesis: boolean;
  maxHeight: number;
  via?: "coinbase";
  checks?: number;
  onShowInTable: (h: number) => void;
}

export function BlockVerdict({ height, row, outOfRange, genesis, maxHeight, via, checks = DEFAULT_CHECKS, onShowInTable }: Props) {
  const [nonce, setNonce] = useState(0);
  const [copied, setCopied] = useState(false);
  const live = useOutputCheck(row, genesis, nonce);
  const confirmedSpend = live.state === "done" && live.value.status === "spent" ? live.value.spend!.txid : null;
  const details = useSpendDetails(confirmedSpend, row?.address || null);
  const eyebrow = via === "coinbase" ? `Coinbase of block ${fmtInt(height)}` : `Block ${fmtInt(height)}`;

  if (outOfRange) {
    return (
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <VerdictLine state="neutral">Outside the verified range.</VerdictLine>
        <Body>
          This site covers blocks 0 to {fmtInt(maxHeight)}. Block {fmtInt(height)} has not been classified.
        </Body>
      </div>
    );
  }

  if (genesis) {
    return (
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <VerdictLine state="unspendable">Cannot be moved.</VerdictLine>
        <Body>
          The block 0 reward is unspendable. It was never added to the set of spendable outputs, so no transaction can move it. Coins sent to the
          genesis address since then are new deposits, not movement.
        </Body>
      </div>
    );
  }

  if (!row) {
    return (
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <VerdictLine state="neutral">Not a Patoshi block.</VerdictLine>
        <Body>Block {fmtInt(height)} does not match the Patoshi mining pattern. What happens to its coins says nothing about Satoshi.</Body>
        <Actions onRecheck={null} onCopy={copyLink} copied={copied} onShow={() => onShowInTable(height)} />
      </div>
    );
  }

  const v = live.state === "done" ? live.value : null;
  const value = fmtBtc(row.valueSats);
  const spentAt = v?.spend?.blockHeight;

  let line: React.ReactNode = null;
  let state: Parameters<typeof VerdictLine>[0]["state"] = "neutral";
  let body: React.ReactNode = null;

  if (!row.attributed) {
    state = "borderline";
    line = "Attribution unconfirmed.";
    body = (
      <>
        Block {fmtInt(height)} sits close to the Patoshi pattern but does not match it cleanly. It is not counted in the totals.{" "}
        {v?.status === "unspent" && "Its reward has never been spent."}
        {v?.status === "spent" && spentAt && `Its reward was spent in block ${fmtInt(spentAt)}.`}
      </>
    );
  } else if (live.state === "error" || v?.status === "unverified") {
    state = "unverified";
    line = "Could not verify.";
    body = `${live.state === "error" ? "Our data sources are busy right now. Please check back in a few minutes." : v!.reason} Whether this is a Patoshi block comes from the verified dataset and is not affected.`;
  } else if (v?.status === "unspent") {
    state = "unspent";
    line = "Not moved.";
    body = `The ${value} BTC mined in block ${fmtInt(height)} has never been spent. Every responding source reports the output as unspent as of block ${fmtInt(v.tipHeight!)}.`;
  } else if (v?.status === "spent") {
    state = "moved";
    const d = details.state === "done" ? describeSpend(details.value, row.time) : null;
    line = d ? `Moved to ${d.to}.` : "Moved.";
    body = d?.when ? (
      <>
        The {value} BTC mined in block {fmtInt(height)} moved on {d.when}, {d.after}
        {spentAt ? `, in block ${fmtInt(spentAt)}` : ""}.
      </>
    ) : (
      <>
        The {value} BTC mined in block {fmtInt(height)} was spent
        {spentAt ? ` in block ${fmtInt(spentAt)}` : ", in a transaction not yet confirmed"}.
      </>
    );
  }

  function copyLink() {
    void navigator.clipboard.writeText(location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  }

  return (
    <div aria-live="polite" aria-busy={live.state === "loading"}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <VerdictLine state={state} loading={row.attributed && live.state === "loading"}>
        {line}
      </VerdictLine>
      {body && <Body>{body}</Body>}

      <dl className="mt-6 border-t pt-2">
        <Fact label="Tier">
          <TierDot tier={row.attributed ? PLOT_PATOSHI : PLOT_BORDERLINE} />
        </Fact>
        <Fact label="Confidence">
          <span className="t-data">
            {CONFIDENCE_LABEL[row.confidence]} · {checksText(row.stability, checks)}
          </span>
        </Fact>
        <Fact label="Reward">
          <span className="t-data">{value} BTC</span>
        </Fact>
        <Fact label="Mined">
          <span className="t-data">{fmtDate(row.time)}</span>
        </Fact>
        {row.address && <HashFact label="Address" value={row.address} />}
        <HashFact label="Coinbase" value={row.coinbaseTxid} href={`https://mempool.space/tx/${row.coinbaseTxid}`} />
        {v?.spend && <HashFact label="Spent by" value={v.spend.txid} href={`https://mempool.space/tx/${v.spend.txid}`} />}
      </dl>

      {details.state === "done" && <WhereItWent details={details.value} />}
      {v && <Sources verdict={v} />}
      <Actions onRecheck={() => setNonce((n) => n + 1)} onCopy={copyLink} copied={copied} onShow={() => onShowInTable(height)} />
    </div>
  );
}

function Actions({ onRecheck, onCopy, copied, onShow }: { onRecheck: (() => void) | null; onCopy: () => void; copied: boolean; onShow: () => void }) {
  return (
    <div className="mt-6 flex flex-wrap gap-2">
      {onRecheck && (
        <Button variant="outline" size="lg" onClick={onRecheck}>
          <RotateCwIcon data-icon="inline-start" /> Check again
        </Button>
      )}
      <Button variant="ghost" size="lg" onClick={onCopy}>
        <LinkIcon data-icon="inline-start" /> {copied ? "Link copied" : "Copy link"}
      </Button>
      <Button variant="ghost" size="lg" onClick={onShow}>
        <TableIcon data-icon="inline-start" /> Show in table
      </Button>
    </div>
  );
}

export { PLOT_OTHER };
