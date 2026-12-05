import type { Summary } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import type { Example } from "@/components/SmartSearch";

export function SummaryFigures({ summary, compact = false }: { summary: Summary; compact?: boolean }) {
  const figures = [
    ["Verified range", `0 to ${fmtInt(summary.verifiedRange.to)}`],
    ["Patoshi blocks", fmtInt(summary.counts.attributed)],
    ["BTC attributed", fmtInt(Math.round(summary.btc.attributed))],
    ["Borderline blocks", fmtInt(summary.counts.borderline)],
  ];
  if (compact) {
    return (
      <p className="t-small text-muted-foreground">
        {fmtInt(summary.counts.attributed)} Patoshi blocks · {fmtInt(Math.round(summary.btc.attributed))} BTC · blocks 0 to {fmtInt(summary.verifiedRange.to)}
      </p>
    );
  }
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
      {figures.map(([label, value]) => (
        <div key={label}>
          <dt className="t-label">{label}</dt>
          <dd className="t-figure mt-1">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EmptyState({ summary, examples, onTry }: { summary: Summary; examples: Example[]; onTry: (v: string) => void }) {
  return (
    <div className="flex h-full flex-col">
      <h2 className="text-[28px] leading-[34px] font-semibold tracking-[-0.025em] text-balance max-md:sr-only">
        Check a block, a range, a transaction or an address.
      </h2>
      <p className="mt-3 max-w-[46ch] text-muted-foreground max-md:mt-0">
        Blocks 0 to {fmtInt(summary.verifiedRange.to)} are classified by mining pattern. Coin status is checked live against three independent sources, from
        your browser.
      </p>
      <div className="mt-6 grid grid-cols-2 gap-2">
        {examples.map((ex) => (
          <button
            key={ex.value}
            onClick={() => onTry(ex.value)}
            className="t-small truncate rounded-full border bg-card px-3.5 py-1.5 text-center transition-colors hover:border-ring hover:bg-accent"
          >
            {ex.label}
          </button>
        ))}
      </div>
      <div className="mt-auto pt-10 max-lg:pt-8">
        <SummaryFigures summary={summary} />
      </div>
    </div>
  );
}
