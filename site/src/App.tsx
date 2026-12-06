import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpenIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { SmartSearch, type Example } from "@/components/SmartSearch";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Methodology } from "@/components/Methodology";
import { BlockTable } from "@/components/BlockTable";
import { PlotStage } from "@/components/plot/PlotStage";
import type { Highlight } from "@/components/plot/FingerprintPlot";
import { clampWindow } from "@/components/plot/geometry";
import { EmptyState } from "@/components/verdict/EmptyState";
import { BlockVerdict } from "@/components/verdict/BlockVerdict";
import { RangeVerdict } from "@/components/verdict/RangeVerdict";
import { TxVerdict } from "@/components/verdict/TxVerdict";
import { AddressVerdict } from "@/components/verdict/AddressVerdict";
import { Body, Eyebrow, VerdictLine } from "@/components/verdict/shared";
import { parseQuery } from "@core/check/query";
import { loadPlot, loadSummary, PLOT_BORDERLINE, PLOT_OTHER, PLOT_PATOSHI, type Plot, type Summary } from "@/lib/data";
import { resolveLocal, type Result } from "@/lib/resolve";
import { fmtInt, middle } from "@/lib/format";
import { minutesAgo, useWatcherStatus } from "@/lib/watcher";

const HEADER_H = 72;

const EXAMPLES: Example[] = [
  { label: "Block 9", value: "9" },
  { label: "Blocks 1 to 500", value: "1-500" },
  { label: "First transaction", value: "f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16" },
  { label: "Block 1's address", value: "12c6DSiU4Rq3P4ZxziKxzrL5LmMBrzjrJX" },
];

function readQ(): string {
  return new URLSearchParams(location.search).get("q") ?? "";
}

export default function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [plot, setPlot] = useState<Plot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState(readQ);
  const [result, setResult] = useState<Result>({ type: "none" });
  const [win, setWin] = useState<[number, number]>([0, 69999]);
  const [visible, setVisible] = useState(() => new Set([PLOT_PATOSHI, PLOT_BORDERLINE, PLOT_OTHER]));
  const [hover, setHover] = useState<number | null>(null);
  const [methodOpen, setMethodOpen] = useState(() => location.hash === "#methodology");
  const watcher = useWatcherStatus();
  const [txHeights, setTxHeights] = useState<number[]>([]);
  const [tableTarget, setTableTarget] = useState<{ height: number; nonce: number } | null>(null);
  const showInTable = useCallback((h: number) => setTableTarget((t) => ({ height: h, nonce: (t?.nonce ?? 0) + 1 })), []);

  useEffect(() => {
    Promise.all([loadSummary(), loadPlot()])
      .then(([s, p]) => {
        setSummary(s);
        setPlot(p);
        setWin([0, p.t.length - 1]);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  useEffect(() => {
    const onPop = () => setQ(readQ());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!summary) return;
    let alive = true;
    void resolveLocal(parseQuery(q), summary).then((r) => alive && setResult(r));
    return () => {
      alive = false;
    };
  }, [q, summary]);

  const submit = useCallback((value: string) => {
    const url = new URL(location.href);
    if (value) url.searchParams.set("q", value);
    else url.searchParams.delete("q");
    history.pushState(null, "", url);
    setQ(value);
  }, []);

  const pick = useCallback((h: number) => submit(String(h)), [submit]);
  const max = plot ? plot.t.length - 1 : 69999;

  const highlight: Highlight = useMemo(() => {
    if (result.type === "block") return { kind: "blocks", heights: [result.height] };
    if (result.type === "range") return { kind: "range", from: result.from, to: Math.min(result.to, max) };
    if (result.type === "address" && result.rows.length) return { kind: "blocks", heights: result.rows.map((r) => r.height) };
    if (result.type === "tx" && txHeights.length) return { kind: "blocks", heights: txHeights };
    return { kind: "none" };
  }, [result, max, txHeights]);

  // bring what was searched into view, without moving the plot if it already is
  useEffect(() => {
    if (highlight.kind === "range") {
      const pad = Math.max(50, (highlight.to - highlight.from) * 0.1);
      setWin(clampWindow(highlight.from - pad, highlight.to + pad, max));
    } else if (highlight.kind === "blocks" && highlight.heights.length) {
      const lo = Math.min(...highlight.heights);
      const hi = Math.max(...highlight.heights);
      // keep the view if the block is already visible at a readable zoom
      setWin((w) => (lo >= w[0] && hi <= w[1] && w[1] - w[0] <= 20000 ? w : clampWindow(lo - 1000, hi + 1000, max)));
    }
  }, [highlight, max]);

  if (loadError) {
    return (
      <main className="grid min-h-dvh place-items-center p-8">
        <div className="max-w-md">
          <VerdictLine state="unverified">The dataset could not be loaded.</VerdictLine>
          <Body>Reload the page. If this keeps happening, the site may be updating. ({loadError})</Body>
        </div>
      </main>
    );
  }

  return (
    <TooltipProvider delay={300}>
      {summary?.dev && (
        <div className="t-small bg-unverified px-4 py-1.5 text-center text-background">Development data from a partial build. Not for publication.</div>
      )}
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-xl" style={{ height: HEADER_H }}>
        <div className="flex h-full items-center gap-6 px-4 md:px-8">
          <a href="/" onClick={(e) => (e.preventDefault(), submit(""))} className="t-title shrink-0 whitespace-nowrap max-md:hidden">
            Did Satoshi's coins move?
          </a>
          <div className="mx-auto w-full max-w-[760px] min-w-0 flex-1">
            <SmartSearch value={q} onSubmit={submit} examples={EXAMPLES} maxHeight={max} error={result.type === "invalid" ? result.hint : null} />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-lg" aria-label="How attribution works" onClick={() => setMethodOpen(true)} />}>
                <BookOpenIcon />
              </TooltipTrigger>
              <TooltipContent>How attribution works</TooltipContent>
            </Tooltip>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main>
        <section
          className="grid lg:h-[calc(100dvh-72px-56px)] lg:min-h-[560px] lg:grid-cols-[400px_minmax(0,1fr)] xl:grid-cols-[440px_minmax(0,1fr)] 2xl:grid-cols-[480px_minmax(0,1fr)]"
        >
          <aside className="border-b lg:min-h-0 lg:border-r lg:border-b-0">
            <div className="flex h-full flex-col overflow-y-auto px-4 py-6 md:px-8 md:py-8">
                <h1 className="t-title mb-6 md:hidden">Did Satoshi's coins move?</h1>
                {summary && (
                  <Rail result={result} summary={summary} max={max} onPick={pick} onTry={submit} onShowInTable={showInTable} onTxHeights={setTxHeights} />
                )}
            </div>
          </aside>
          <div className="min-h-0 px-4 py-5 md:px-8 max-lg:h-auto max-sm:aspect-[4/5] sm:max-lg:aspect-[16/10]">
            {plot ? (
              <PlotStage
                plot={plot}
                window={win}
                onWindowChange={setWin}
                highlight={highlight}
                visible={visible}
                onVisibleChange={setVisible}
                hoverHeight={hover}
                onPick={pick}
              />
            ) : (
              <div className="t-small grid h-full place-items-center text-muted-foreground">Loading 70,000 blocks</div>
            )}
          </div>
        </section>

        {plot && (
          <BlockTable
            plot={plot}
            window={win}
            onResetWindow={() => setWin([0, max])}
            selected={result.type === "block" ? result.height : null}
            scrollTo={tableTarget}
            onPick={pick}
            onHover={setHover}
            stickyTop={HEADER_H}
            checks={summary?.sensitivityGrid?.length}
          />
        )}
      </main>

      {summary && (
        <footer className="t-small flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-4 py-6 text-muted-foreground md:px-8">
          {summary.csvSha256 && (
            <span>
              Dataset SHA-256 <span className="t-hash">{middle(summary.csvSha256, 8, 6)}</span>
            </span>
          )}
          <span>Blocks 0 to {fmtInt(summary.verifiedRange.to)}, verified</span>
          {watcher && (
            <a href="https://github.com/GPoet/patoshi-check/tree/status" target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
              Watching new blocks · last checked block {fmtInt(watcher.checkedHeight)}, {minutesAgo(watcher.checkedAt)}
            </a>
          )}
          <span>Live status from mempool.space, Blockstream and blockchain.com, queried from your browser</span>
          <button className="underline underline-offset-4" onClick={() => setMethodOpen(true)}>
            How attribution works
          </button>
        </footer>
      )}

      {summary && <Methodology open={methodOpen} onOpenChange={setMethodOpen} summary={summary} />}
    </TooltipProvider>
  );
}

function Rail({
  result,
  summary,
  max,
  onPick,
  onTry,
  onShowInTable,
  onTxHeights,
}: {
  result: Result;
  summary: Summary;
  max: number;
  onPick: (h: number) => void;
  onTry: (v: string) => void;
  onShowInTable: (h: number) => void;
  onTxHeights: (h: number[]) => void;
}) {
  switch (result.type) {
    case "none":
    case "invalid":
      return <EmptyState summary={summary} examples={EXAMPLES} onTry={onTry} />;
    case "block":
      return (
        <BlockVerdict
          key={result.height}
          height={result.height}
          row={result.row}
          outOfRange={result.outOfRange}
          genesis={result.genesis}
          maxHeight={max}
          via={result.via}
          checks={summary.sensitivityGrid?.length}
          onShowInTable={onShowInTable}
        />
      );
    case "range":
      return <RangeVerdict from={result.from} to={result.to} rows={result.rows} maxHeight={max} onPick={onPick} />;
    case "tx":
      return <TxVerdict key={result.txid} txid={result.txid} onPick={onPick} onHeights={onTxHeights} />;
    case "address":
      return <AddressVerdict address={result.address} addrType={result.addrType} rows={result.rows} maxHeight={max} onPick={onPick} />;
    case "blockhash":
      return (
        <div>
          <Eyebrow>Block hash</Eyebrow>
          <VerdictLine state="neutral">Search by height instead.</VerdictLine>
          <Body>
            {result.height !== null
              ? `mempool.space reports this as block ${fmtInt(result.height)}. Heights are checked against our verified dataset; hashes are not.`
              : "This hash was not found. Check it, or search by block height."}
          </Body>
          {result.height !== null && (
            <Button variant="outline" size="lg" className="mt-6" onClick={() => onPick(result.height!)}>
              Check block {fmtInt(result.height)}
            </Button>
          )}
        </div>
      );
  }
}
