import { ExternalLinkIcon } from "lucide-react";
import type { SpendDetails } from "@core/check/spend-details";
import { fmtBtc, middle } from "@/lib/format";
import { CopyButton } from "./shared";

/** Each output of the spending transaction: amount, address, and who it is if publicly documented. */
export function WhereItWent({ details }: { details: SpendDetails }) {
  return (
    <section className="mt-6">
      <h3 className="t-label mb-1">Where it went</h3>
      <ul className="divide-y border-y">
        {details.outputs.map((o, i) => (
          <li key={i} className="py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="t-data">{fmtBtc(o.value)} BTC</span>
              <span className="t-small text-right">
                {o.knownAs ? (
                  <a href={o.knownAs.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline">
                    {o.knownAs.name} <ExternalLinkIcon className="size-3" aria-label={`Source: ${o.knownAs.sourceTitle}`} />
                  </a>
                ) : o.isChange ? (
                  <span className="text-muted-foreground">Back to the same address (change)</span>
                ) : (
                  <span className="text-muted-foreground">Unknown owner</span>
                )}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1">
              <span className="t-hash truncate text-muted-foreground">{o.address ? middle(o.address, 12, 8) : "No standard address"}</span>
              {o.address && <CopyButton value={o.address} label="address" />}
            </div>
            {o.knownAs && <p className="t-small mt-1 text-muted-foreground">{o.knownAs.note}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
