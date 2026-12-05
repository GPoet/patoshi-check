import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PLOT_BORDERLINE, PLOT_OTHER, PLOT_PATOSHI, type Plot } from "@/lib/data";
import { fmtInt } from "@/lib/format";
import { FingerprintPlot, type Highlight } from "./FingerprintPlot";
import { usePlotColors } from "./colors";
import { clampWindow } from "./geometry";

interface Props {
  plot: Plot;
  window: [number, number];
  onWindowChange: (w: [number, number]) => void;
  highlight: Highlight;
  visible: Set<number>;
  onVisibleChange: (v: Set<number>) => void;
  hoverHeight: number | null;
  onPick: (h: number) => void;
}

const LEGEND = [
  { tier: PLOT_PATOSHI, key: "patoshi", label: "Patoshi", dot: "bg-plot-patoshi" },
  { tier: PLOT_BORDERLINE, key: "borderline", label: "Borderline", dot: "bg-plot-borderline" },
  { tier: PLOT_OTHER, key: "other", label: "Other miners", dot: "bg-plot-other" },
];

export function PlotStage(p: Props) {
  const max = p.plot.t.length - 1;
  const isFull = p.window[0] <= 0 && p.window[1] >= max;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
        <ToggleGroup
          multiple
          value={LEGEND.filter((l) => p.visible.has(l.tier)).map((l) => l.key)}
          onValueChange={(keys: string[]) => keys.length && p.onVisibleChange(new Set(LEGEND.filter((l) => keys.includes(l.key)).map((l) => l.tier)))}
          variant="outline"
          size="sm"
          aria-label="Show tiers"
        >
          {LEGEND.map((l) => (
            <ToggleGroupItem key={l.key} value={l.key} className="gap-2 px-3">
              <span className={`size-2 rounded-full ${l.dot}`} aria-hidden />
              {l.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex items-center gap-3">
          <span className="t-small text-muted-foreground max-sm:hidden">
            {isFull ? "Drag to zoom. Double-click to reset." : `Blocks ${fmtInt(Math.round(p.window[0]))} to ${fmtInt(Math.round(p.window[1]))}`}
          </span>
          {!isFull && (
            <Button variant="outline" size="sm" onClick={() => p.onWindowChange([0, max])}>
              Reset view
            </Button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <FingerprintPlot
          plot={p.plot}
          window={p.window}
          onWindowChange={p.onWindowChange}
          highlight={p.highlight}
          visible={p.visible}
          hoverHeight={p.hoverHeight}
          onPick={p.onPick}
        />
      </div>
      <Overview plot={p.plot} window={p.window} onWindowChange={p.onWindowChange} />
    </div>
  );
}

/** Full-range Patoshi strip with a two-thumb window: the accessible way to brush. */
function Overview({ plot, window: win, onWindowChange }: { plot: Plot; window: [number, number]; onWindowChange: (w: [number, number]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const colors = usePlotColors();
  const max = plot.t.length - 1;

  useEffect(() => {
    const c = ref.current;
    if (!c || !colors) return;
    const draw = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = Math.min(3, devicePixelRatio || 1);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      const ctx = c.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = colors.patoshi;
      ctx.globalAlpha = 0.7;
      let yMax = 1;
      for (const v of plot.en) if (v !== null && v > yMax) yMax = v;
      const ly = Math.log10(yMax);
      for (let i = 0; i <= max; i++) {
        const en = plot.en[i];
        if (plot.t[i] !== PLOT_PATOSHI || en === null || en < 1) continue;
        ctx.fillRect(Math.round((i / max) * w * dpr) / dpr, h - 2 - (Math.log10(en) / ly) * (h - 4), 1, 1);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [plot, colors, max]);

  return (
    <div className="relative mt-3 h-10 shrink-0">
      <canvas ref={ref} className="absolute inset-0 h-full w-full rounded-md bg-muted/50" aria-hidden />
      <Slider
        className={[
          "absolute inset-0",
          "[&_[data-slot=slider-track]]:h-10! [&_[data-slot=slider-track]]:rounded-md [&_[data-slot=slider-track]]:bg-transparent",
          "[&_[data-slot=slider-range]]:bg-primary/10 [&_[data-slot=slider-range]]:shadow-[inset_0_0_0_1px_var(--ring)]",
          "[&_[data-slot=slider-thumb]]:h-6 [&_[data-slot=slider-thumb]]:w-1.5 [&_[data-slot=slider-thumb]]:rounded-full [&_[data-slot=slider-thumb]]:border-0 [&_[data-slot=slider-thumb]]:bg-primary",
        ].join(" ")}
        min={0}
        max={max}
        step={100}
        minStepsBetweenValues={1}
        value={[Math.round(win[0]), Math.round(win[1])]}
        onValueChange={(v: number | readonly number[]) => {
          const arr = v as readonly number[];
          onWindowChange(clampWindow(arr[0], arr[1], max));
        }}
        aria-label="Visible block range"
      />
    </div>
  );
}
