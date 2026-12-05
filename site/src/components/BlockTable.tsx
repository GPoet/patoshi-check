import { useEffect, useMemo, useRef, useState } from "react";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { checkOutput, type Verdict } from "@core/check/outspend";
import { CONFIDENCE_LABEL, DEFAULT_CHECKS, loadShard, PLOT_BORDERLINE, PLOT_OTHER, PLOT_PATOSHI, SHARD_SIZE, type BlockRow, type Plot } from "@/lib/data";
import { fmtBtc, fmtDate, fmtInt, middle } from "@/lib/format";
import { TierDot } from "@/components/plot/FingerprintPlot";
import { cn } from "@/lib/utils";

type Filter = "all" | "patoshi" | "borderline" | "other";
const FILTER_TIER: Record<Exclude<Filter, "all">, number> = { patoshi: PLOT_PATOSHI, borderline: PLOT_BORDERLINE, other: PLOT_OTHER };
const ROW = 40;
const COLS =
  "gap-3 grid-cols-[64px_minmax(0,1fr)_40px_92px] lg:gap-4 lg:grid-cols-[96px_128px_112px_104px_minmax(0,1.1fr)_minmax(0,1fr)_168px_120px]";

interface Props {
  plot: Plot;
  window: [number, number];
  onResetWindow: () => void;
  selected: number | null;
  /** Bumped when the user asks to see a block in the table; only then do we scroll. */
  scrollTo: { height: number; nonce: number } | null;
  onPick: (h: number) => void;
  onHover: (h: number | null) => void;
  stickyTop: number;
  checks?: number;
}

export function BlockTable({ plot, window: win, onResetWindow, selected, scrollTo, onPick, onHover, stickyTop, checks = DEFAULT_CHECKS }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [rows, setRows] = useState<Map<number, BlockRow>>(new Map());
  const [live, setLive] = useState<Map<number, Verdict | "loading">>(new Map());
  const listRef = useRef<HTMLDivElement>(null);
  const a = Math.max(0, Math.floor(win[0]));
  const b = Math.min(plot.t.length - 1, Math.ceil(win[1]));
  const isFull = a === 0 && b === plot.t.length - 1;

  const heights = useMemo(() => {
    const out: number[] = [];
    for (let h = a; h <= b; h++) if (filter === "all" || plot.t[h] === FILTER_TIER[filter]) out.push(h);
    return out;
  }, [a, b, filter, plot]);

  const v = useWindowVirtualizer({ count: heights.length, estimateSize: () => ROW, overscan: 12, scrollMargin: listRef.current?.offsetTop ?? 0 });
  const items = v.getVirtualItems();

  // load shards for visible Patoshi/borderline rows only
  const firstH = items.length ? heights[items[0].index] : null;
  const lastH = items.length ? heights[items[items.length - 1].index] : null;
  useEffect(() => {
    if (firstH === null || lastH === null) return;
    let alive = true;
    for (let k = Math.floor(firstH / SHARD_SIZE); k <= Math.floor(lastH / SHARD_SIZE); k++) {
      void loadShard(k).then((m) => {
        if (!alive || m.size === 0) return;
        setRows((prev) => {
          if (prev.has([...m.keys()][0])) return prev;
          const next = new Map(prev);
          m.forEach((r, h) => next.set(h, r));
          return next;
        });
      });
    }
    return () => {
      alive = false;
    };
  }, [firstH, lastH]);

  // scroll only when the user asked ("Show in table"), never on a plain search
  useEffect(() => {
    if (!scrollTo) return;
    const i = heights.indexOf(scrollTo.height);
    if (i >= 0) v.scrollToIndex(i, { align: "center" });
  }, [scrollTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const check = async (r: BlockRow) => {
    setLive((m) => new Map(m).set(r.height, "loading"));
    const verdict = await checkOutput({ txid: r.coinbaseTxid, vout: 0, height: r.height });
    setLive((m) => new Map(m).set(r.height, verdict));
  };

  return (
    <section aria-labelledby="table-title" className="border-t">
      <div className="sticky z-20 flex flex-wrap items-center justify-between gap-3 border-b bg-background/90 px-4 py-3 backdrop-blur md:px-8" style={{ top: stickyTop }}>
        <div className="flex items-baseline gap-3">
          <h2 id="table-title" className="t-heading">
            Blocks {fmtInt(a)} to {fmtInt(b)}
          </h2>
          <span className="t-small text-muted-foreground">{fmtInt(heights.length)} shown</span>
          {!isFull && (
            <Button variant="ghost" size="sm" onClick={onResetWindow}>
              Show all
            </Button>
          )}
        </div>
        <ToggleGroup value={[filter]} onValueChange={(val: string[]) => val[0] && setFilter(val[0] as Filter)} variant="outline" size="sm">
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="patoshi">Patoshi</ToggleGroupItem>
          <ToggleGroupItem value="borderline">Borderline</ToggleGroupItem>
          <ToggleGroupItem value="other">Other</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <div role="table" aria-label="Blocks" className="px-4 md:px-8">
        <div role="row" className={cn("sticky z-10 grid items-center border-b bg-background py-2 pl-3", COLS)} style={{ top: stickyTop + 57 }}>
          {["Height", "Tier", "Confidence", "BTC", "Address", "Coinbase", "Mined (UTC)", "Live status"].map((c, i) => (
            <span key={c} role="columnheader" className={cn("t-label", i === 3 && "text-right", [2, 4, 5, 6].includes(i) && "max-lg:hidden")}>
              {c}
            </span>
          ))}
        </div>
        {heights.length === 0 ? (
          <p className="t-small py-10 text-muted-foreground">
            No {filter} blocks between {fmtInt(a)} and {fmtInt(b)}.
          </p>
        ) : (
          <div ref={listRef} className="relative" style={{ height: v.getTotalSize() }}>
            {items.map((it) => {
              const h = heights[it.index];
              const tier = plot.t[h];
              const r = rows.get(h);
              const status = live.get(h);
              return (
                <div
                  key={h}
                  role="row"
                  tabIndex={0}
                  onClick={() => onPick(h)}
                  onKeyDown={(e) => e.key === "Enter" && onPick(h)}
                  onMouseEnter={() => onHover(h)}
                  onMouseLeave={() => onHover(null)}
                  className={cn(
                    "absolute inset-x-0 grid cursor-pointer items-center border-b border-border/60 pl-3 transition-colors hover:bg-accent focus-visible:bg-accent",
                    COLS,
                    selected === h && "shadow-[inset_2px_0_0_var(--plot-highlight)] bg-accent/60",
                  )}
                  style={{ height: ROW, transform: `translateY(${it.start - v.options.scrollMargin}px)` }}
                >
                  <span role="cell" className="t-data">{fmtInt(h)}</span>
                  <span role="cell">{h === 0 ? <span className="t-small text-muted-foreground">Genesis</span> : <TierDot tier={tier} />}</span>
                  <span role="cell" className="t-data max-lg:hidden">{r ? `${CONFIDENCE_LABEL[r.confidence]} · ${Math.round((r.stability / 100) * checks)}/${checks}` : <Muted />}</span>
                  <span role="cell" className="t-data text-right">{r ? fmtBtc(r.valueSats) : <Muted />}</span>
                  <span role="cell" className="t-hash truncate max-lg:hidden">{r?.address ? middle(r.address, 8, 6) : <Muted />}</span>
                  <span role="cell" className="t-hash truncate max-lg:hidden">{r ? middle(r.coinbaseTxid, 8, 6) : <Muted />}</span>
                  <span role="cell" className="t-data max-lg:hidden">{r ? fmtDate(r.time).replace(" UTC", "") : <Muted />}</span>
                  <span role="cell" onClick={(e) => e.stopPropagation()}>
                    {h === 0 ? (
                      <span className="t-small text-muted-foreground">Unspendable</span>
                    ) : tier === PLOT_OTHER ? (
                      <span className="t-small text-muted-foreground">Not applicable</span>
                    ) : status === "loading" ? (
                      <span className="t-small text-muted-foreground">Checking</span>
                    ) : status ? (
                      <StatusText v={status} />
                    ) : r ? (
                      <Button variant="ghost" size="sm" onClick={() => check(r)}>
                        Check
                      </Button>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

const Muted = () => <span className="text-muted-foreground/60">·</span>;

function StatusText({ v }: { v: Verdict }) {
  if (v.status === "unspent") return <span className="t-small font-medium text-unspent">Not moved</span>;
  if (v.status === "spent") return <span className="t-small font-medium text-moved">Moved</span>;
  return <span className="t-small font-medium text-unverified">Unverified</span>;
}
