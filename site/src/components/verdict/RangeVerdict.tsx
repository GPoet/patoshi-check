import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlockRow } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import { checkRange, RANGE_LIVE_CAP, type RangeProgress } from "@/lib/resolve";
import { Body, Eyebrow, VerdictLine } from "./shared";

interface Props {
  from: number;
  to: number;
  rows: BlockRow[];
  maxHeight: number;
  onPick: (h: number) => void;
}

export function RangeVerdict({ from, to, rows, maxHeight, onPick }: Props) {
  const top = Math.min(to, maxHeight);
  const total = Math.max(0, top - from + 1);
  const patoshi = rows.filter((r) => r.attributed);
  const borderline = rows.length - patoshi.length;
  const other = total - rows.length;
  const [progress, setProgress] = useState<RangeProgress | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    abort.current?.abort();
    setProgress(null);
    return () => abort.current?.abort();
  }, [from, to]);

  const run = () => {
    const ac = new AbortController();
    abort.current = ac;
    setProgress({ done: 0, total: Math.min(patoshi.length, RANGE_LIVE_CAP), verdicts: new Map() });
    void checkRange(patoshi, (p) => !ac.signal.aborted && setProgress({ ...p, verdicts: new Map(p.verdicts) }), ac.signal);
  };

  const finished = progress && progress.done === progress.total;
  const moved = progress ? [...progress.verdicts.entries()].filter(([, v]) => v.status === "spent").map(([h]) => h).sort((a, b) => a - b) : [];
  const unverified = progress ? [...progress.verdicts.values()].filter((v) => v.status === "unverified").length : 0;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);

  return (
    <div aria-live="polite">
      <Eyebrow>
        Blocks {fmtInt(from)} to {fmtInt(to)}
      </Eyebrow>
      <VerdictLine state="neutral">
        {fmtInt(patoshi.length)} Patoshi block{patoshi.length === 1 ? "" : "s"} in this range.
      </VerdictLine>
      <Body>
        {fmtInt(borderline)} borderline, {fmtInt(other)} from other miners.
        {to > maxHeight && ` Blocks above ${fmtInt(maxHeight)} are outside the verified range and are not counted.`}
      </Body>

      {total > 0 && (
        <div className="mt-5">
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={`${patoshi.length} Patoshi, ${borderline} borderline, ${other} other`}>
            <span className="bg-plot-patoshi" style={{ width: `${pct(patoshi.length)}%` }} />
            <span className="bg-plot-borderline" style={{ width: `${pct(borderline)}%` }} />
            <span className="bg-plot-other/60" style={{ width: `${pct(other)}%` }} />
          </div>
        </div>
      )}

      {patoshi.length > 0 && !progress && (
        <div className="mt-6">
          {patoshi.length > RANGE_LIVE_CAP ? (
            <p className="t-small text-muted-foreground">
              Live checks run on up to {RANGE_LIVE_CAP} blocks at a time. Narrow the range to check every reward, or check the first {RANGE_LIVE_CAP}.
            </p>
          ) : null}
          <Button variant="outline" size="lg" className="mt-3" onClick={run}>
            Check {fmtInt(Math.min(patoshi.length, RANGE_LIVE_CAP))} rewards live
          </Button>
        </div>
      )}

      {progress && (
        <div className="mt-6">
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </div>
          <p className="t-small mt-2 text-muted-foreground">
            {finished ? "Done. " : ""}
            {fmtInt(progress.done)} of {fmtInt(progress.total)} checked against live sources.
          </p>
          {finished && (
            <p className="mt-3 text-[15px]">
              {moved.length === 0
                ? `None of the ${fmtInt(progress.total)} rewards has been spent.`
                : `${fmtInt(moved.length)} of ${fmtInt(progress.total)} rewards have been spent.`}
              {unverified > 0 && ` ${fmtInt(unverified)} could not be verified.`}
            </p>
          )}
          {moved.length > 0 && (
            <ul className="mt-3 divide-y border-y">
              {moved.map((h) => (
                <li key={h}>
                  <button className="t-data flex w-full items-center justify-between py-2 text-left text-moved hover:bg-accent" onClick={() => onPick(h)}>
                    <span>Block {fmtInt(h)}</span>
                    <span>Moved</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
