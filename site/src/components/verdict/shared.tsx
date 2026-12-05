import { useState, type ReactNode } from "react";
import { ArrowUpRightIcon, CheckIcon, CircleIcon, CircleDashedIcon, CircleMinusIcon, CopyIcon, LockIcon, CircleDotDashedIcon, ExternalLinkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Verdict } from "@core/check/outspend";
import { fmtInt, fmtIsoTime, middle } from "@/lib/format";
import { cn } from "@/lib/utils";

export type VerdictState = "unspent" | "moved" | "unverified" | "borderline" | "neutral" | "unspendable";

const GLYPH = {
  unspent: CircleIcon,
  moved: ArrowUpRightIcon,
  unverified: CircleDashedIcon,
  borderline: CircleDotDashedIcon,
  neutral: CircleMinusIcon,
  unspendable: LockIcon,
} as const;

const COLOR: Record<VerdictState, string> = {
  unspent: "text-unspent",
  moved: "text-moved",
  unverified: "text-unverified",
  borderline: "text-borderline",
  neutral: "text-foreground",
  unspendable: "text-foreground",
};

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="t-label mb-2">{children}</p>;
}

export function VerdictLine({ state, children, loading }: { state: VerdictState; children?: ReactNode; loading?: boolean }) {
  if (loading) {
    return (
      <div className="flex h-12 items-center gap-3" aria-busy>
        <Skeleton className="size-4 rounded-full" />
        <span className="t-title text-muted-foreground">Checking live sources</span>
        <span className="sr-only">Checking mempool.space, Blockstream and blockchain.com</span>
      </div>
    );
  }
  const Glyph = GLYPH[state];
  return (
    <h2 className={cn("t-verdict flex items-center gap-3 animate-in fade-in-0 duration-150", COLOR[state])}>
      <Glyph className="size-7 shrink-0 stroke-[2.25]" aria-hidden />
      <span>{children}</span>
    </h2>
  );
}

export function Body({ children }: { children: ReactNode }) {
  return <p className="mt-3 max-w-[60ch] text-[15px] leading-6 text-foreground/90">{children}</p>;
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={`Copy ${label}`}
      onClick={() => {
        void navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      {done ? <CheckIcon className="text-unspent" /> : <CopyIcon />}
    </Button>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_1fr] items-center gap-3 py-1.5">
      <dt className="t-label">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1">{children}</dd>
    </div>
  );
}

export function HashFact({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <Fact label={label}>
      <Tooltip>
        <TooltipTrigger render={<span className="t-hash truncate" />}>{middle(value)}</TooltipTrigger>
        <TooltipContent className="t-hash max-w-none">{value}</TooltipContent>
      </Tooltip>
      <CopyButton value={value} label={label.toLowerCase()} />
      {href && (
        <Button variant="ghost" size="icon-xs" aria-label={`Open ${label.toLowerCase()} on mempool.space`} render={<a href={href} target="_blank" rel="noreferrer" />}>
          <ExternalLinkIcon />
        </Button>
      )}
    </Fact>
  );
}

const SOURCE_URL: Record<string, (txid: string) => string> = {
  "mempool.space": (t) => `https://mempool.space/tx/${t}`,
  "blockstream.info": (t) => `https://blockstream.info/tx/${t}`,
  "blockchain.com": (t) => `https://www.blockchain.com/explorer/transactions/btc/${t}`,
};
const SOURCE_NAME: Record<string, string> = { "blockstream.info": "Blockstream" };

export function Sources({ verdict }: { verdict: Verdict }) {
  if (verdict.status === "unspendable") return null;
  return (
    <section className="mt-6">
      <h3 className="t-label mb-1">Sources</h3>
      <ul className="divide-y border-y">
        {verdict.sources.map((s) => (
          <li key={s.source} className="flex items-center justify-between gap-3 py-2">
            <a href={SOURCE_URL[s.source]?.(verdict.output.txid)} target="_blank" rel="noreferrer" className="t-small underline-offset-4 hover:underline">
              {SOURCE_NAME[s.source] ?? s.source}
            </a>
            <span className={cn("t-small text-right", !s.ok && "text-muted-foreground")}>
              {!s.ok
                ? "No answer"
                : s.spent
                  ? s.spend?.confirmed
                    ? `Spent in block ${fmtInt(s.spend.blockHeight!)}`
                    : "Spent, unconfirmed"
                  : "Unspent"}
            </span>
          </li>
        ))}
      </ul>
      <p className="t-small mt-2 text-muted-foreground">
        {verdict.tipHeight !== undefined && <>Checked at block {fmtInt(verdict.tipHeight)} · </>}
        {fmtIsoTime(verdict.checkedAt)}
      </p>
    </section>
  );
}
