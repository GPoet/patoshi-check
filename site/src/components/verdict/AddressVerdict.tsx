import { InfoIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { BlockRow } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import { Body, Eyebrow, HashFact, VerdictLine } from "./shared";
import { BlockVerdict } from "./BlockVerdict";

interface Props {
  address: string;
  addrType: "p2pkh" | "p2sh" | "segwit";
  rows: BlockRow[];
  maxHeight: number;
  onPick: (h: number) => void;
}

export function DepositsAlert() {
  return (
    <Alert className="mt-6">
      <InfoIcon />
      <AlertTitle>Deposits are not movement</AlertTitle>
      <AlertDescription>
        Anyone can send coins to this address. That does not mean Satoshi did anything. Only a spend of the original block reward counts as movement.
      </AlertDescription>
    </Alert>
  );
}

export function AddressVerdict({ address, addrType, rows, maxHeight, onPick }: Props) {
  if (rows.length > 0) {
    const [first, ...rest] = rows;
    return (
      <div>
        <BlockVerdict height={first.height} row={first} outOfRange={false} genesis={false} maxHeight={maxHeight} onShowInTable={onPick} />
        {rest.length > 0 && (
          <p className="t-small mt-4 text-muted-foreground">
            This address also received the reward of block{rest.length > 1 ? "s" : ""}{" "}
            {rest.map((r, i) => (
              <button key={r.height} className="underline underline-offset-4" onClick={() => onPick(r.height)}>
                {fmtInt(r.height)}
                {i < rest.length - 1 ? ", " : ""}
              </button>
            ))}
            .
          </p>
        )}
        <DepositsAlert />
      </div>
    );
  }

  const tooNew = addrType !== "p2pkh";
  return (
    <div>
      <Eyebrow>Address</Eyebrow>
      <VerdictLine state="neutral">Not a Patoshi reward address.</VerdictLine>
      <Body>
        {tooNew
          ? `${addrType === "segwit" ? "SegWit" : "Pay-to-script-hash"} addresses did not exist in 2009 and 2010, so this address cannot hold a Patoshi block reward.`
          : `This address did not receive the reward of any Patoshi block from 0 to ${fmtInt(maxHeight)}.`}{" "}
        Coins arriving at or leaving it are not Satoshi's coins moving.
      </Body>
      <dl className="mt-6 border-t pt-2">
        <HashFact label="Address" value={address} href={`https://mempool.space/address/${address}`} />
      </dl>
    </div>
  );
}
