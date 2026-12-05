import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PLOT_BORDERLINE, PLOT_OTHER, PLOT_PATOSHI, type Plot } from "@/lib/data";
import { compactPow10, fmtInt } from "@/lib/format";
import { clampWindow, heightAt, MARGIN, MARGIN_MOBILE_LEFT, niceYMax, plotH, sizeScale, xOf, xTicks, yOf, type Frame } from "./geometry";
import { usePlotColors, type PlotColors } from "./colors";

export type Highlight = { kind: "none" } | { kind: "blocks"; heights: number[] } | { kind: "range"; from: number; to: number };

interface Props {
  plot: Plot;
  window: [number, number];
  onWindowChange: (w: [number, number]) => void;
  highlight: Highlight;
  visible: Set<number>;
  hoverHeight: number | null;
  onPick: (height: number) => void;
}

const TIER_NAME = { [PLOT_PATOSHI]: "Patoshi", [PLOT_BORDERLINE]: "Borderline", [PLOT_OTHER]: "Other miner" } as const;
const DRAW_ORDER = [PLOT_OTHER, PLOT_PATOSHI, PLOT_BORDERLINE];
const HIT_PX = 12;

function setupCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function drawBase(ctx: CanvasRenderingContext2D, f: Frame, plot: Plot, visible: Set<number>, col: PlotColors, dim: Highlight) {
  ctx.clearRect(0, 0, f.width, f.height);
  ctx.fillStyle = col.grid;
  for (let p = 1; p <= f.yMax; p *= 10) ctx.fillRect(f.left, Math.round(yOf(f, p)), f.width - f.left - MARGIN.right, 1 / (window.devicePixelRatio || 1));
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const s = sizeScale(f);
  const lo = Math.max(0, Math.floor(f.x0));
  const hi = Math.min(plot.t.length - 1, Math.ceil(f.x1));
  for (const tier of DRAW_ORDER) {
    if (!visible.has(tier)) continue;
    const size = (tier === PLOT_OTHER ? 1 : tier === PLOT_PATOSHI ? 1.5 : 1.5) * s;
    const alpha = tier === PLOT_OTHER ? col.otherAlpha : tier === PLOT_PATOSHI ? col.patoshiAlpha : col.borderlineAlpha;
    ctx.fillStyle = tier === PLOT_OTHER ? col.other : tier === PLOT_PATOSHI ? col.patoshi : col.borderline;
    for (let h = lo; h <= hi; h++) {
      if (plot.t[h] !== tier) continue;
      const en = plot.en[h];
      if (en === null) continue;
      const inBand = dim.kind !== "range" || (h >= dim.from && h <= dim.to);
      ctx.globalAlpha = inBand ? alpha : alpha * 0.35;
      // snap to device pixels so small squares never blur
      const x = Math.round((xOf(f, h) - size / 2) * dpr) / dpr;
      const y = Math.round((yOf(f, en) - size / 2) * dpr) / dpr;
      ctx.fillRect(x, y, size, size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  plot: Plot,
  col: PlotColors,
  hl: Highlight,
  hover: number | null,
  brush: [number, number] | null,
) {
  ctx.clearRect(0, 0, f.width, f.height);
  const bottom = MARGIN.top + plotH(f) + 8;
  if (hl.kind === "range") {
    const a = Math.max(f.left, xOf(f, hl.from));
    const b = Math.min(f.width - MARGIN.right, xOf(f, hl.to));
    if (b > a) {
      ctx.fillStyle = col.bandFill;
      ctx.fillRect(a, MARGIN.top, Math.max(1, b - a), bottom - MARGIN.top);
      ctx.fillStyle = col.highlight;
      ctx.fillRect(a, MARGIN.top, 1, bottom - MARGIN.top);
      ctx.fillRect(b, MARGIN.top, 1, bottom - MARGIN.top);
    }
  }
  const ring = (h: number, strong: boolean) => {
    const en = plot.en[h];
    if (en === null || h < f.x0 || h > f.x1) return;
    const x = xOf(f, h);
    const y = yOf(f, en);
    if (strong) {
      ctx.strokeStyle = col.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(f.left, y + 0.5);
      ctx.lineTo(x - 8, y + 0.5);
      ctx.moveTo(x + 0.5, y + 8);
      ctx.lineTo(x + 0.5, bottom);
      ctx.stroke();
    }
    ctx.lineWidth = strong ? 2 : 1.5;
    ctx.strokeStyle = strong ? col.highlight : col.hover;
    ctx.beginPath();
    ctx.arc(x, y, strong ? 6 : 5, 0, Math.PI * 2);
    ctx.stroke();
    if (strong && col.ringOutline) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = col.ringOutline;
      ctx.beginPath();
      ctx.arc(x, y, 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = col.highlightInk;
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  };
  if (hl.kind === "blocks") for (const h of hl.heights) ring(h, true);
  if (hover !== null) ring(hover, false);
  if (brush) {
    const [a, b] = [Math.min(...brush), Math.max(...brush)];
    ctx.fillStyle = col.brush;
    ctx.fillRect(a, MARGIN.top, b - a, bottom - MARGIN.top);
  }
}

function nearest(f: Frame, plot: Plot, visible: Set<number>, px: number, py: number): number | null {
  const per = (f.x1 - f.x0) / (f.width - f.left - MARGIN.right);
  const c = heightAt(f, px);
  const lo = Math.max(0, Math.floor(c - HIT_PX * per));
  const hi = Math.min(plot.t.length - 1, Math.ceil(c + HIT_PX * per));
  let best: number | null = null;
  let bestD = HIT_PX * HIT_PX;
  for (let h = lo; h <= hi; h++) {
    const en = plot.en[h];
    if (en === null || !visible.has(plot.t[h])) continue;
    const dx = xOf(f, h) - px;
    const dy = yOf(f, en) - py;
    const d = dx * dx + dy * dy;
    // prefer Patoshi/borderline over other miners at equal distance
    if (d < bestD || (d === bestD && plot.t[h] !== PLOT_OTHER)) {
      best = h;
      bestD = d;
    }
  }
  return best;
}

export function FingerprintPlot({ plot, window: win, onWindowChange, highlight, visible, hoverHeight, onPick }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ h: number; x: number; y: number } | null>(null);
  const [brush, setBrush] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const colors = usePlotColors();
  const max = plot.t.length - 1;
  const yMax = useMemo(() => niceYMax(plot.en), [plot]);

  useLayoutEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const frame: Frame | null = size.w > 0 && size.h > 0
    ? { width: size.w, height: size.h, left: size.w < 640 ? MARGIN_MOBILE_LEFT : MARGIN.left, x0: win[0], x1: win[1], yMax }
    : null;

  useEffect(() => {
    if (!frame || !colors) return;
    drawBase(setupCanvas(baseRef.current!, frame.width, frame.height), frame, plot, visible, colors, highlight);
  }, [frame?.width, frame?.height, win[0], win[1], plot, visible, colors, highlight]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!frame || !colors) return;
    const hov = hover?.h ?? cursor ?? hoverHeight;
    drawOverlay(setupCanvas(overRef.current!, frame.width, frame.height), frame, plot, colors, highlight, hov, brush);
  }, [frame?.width, frame?.height, win[0], win[1], plot, colors, highlight, hover, hoverHeight, brush, cursor]); // eslint-disable-line react-hooks/exhaustive-deps

  const local = (e: { clientX: number; clientY: number }) => {
    const r = overRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const zoomAround = useCallback(
    (centerH: number, factor: number) => {
      const a = centerH - (centerH - win[0]) * factor;
      const b = centerH + (win[1] - centerH) * factor;
      onWindowChange(clampWindow(a, b, max));
    },
    [win, max, onWindowChange],
  );

  // wheel must be non-passive to stop page zoom on ctrl+wheel
  useEffect(() => {
    const el = overRef.current;
    if (!el || !frame) return;
    const onWheel = (e: WheelEvent) => {
      const { x } = local(e);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAround(heightAt(frame, x), Math.exp(e.deltaY * 0.01));
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        const d = ((e.shiftKey ? e.deltaY : e.deltaX) / (frame.width - frame.left - MARGIN.right)) * (win[1] - win[0]);
        onWindowChange(clampWindow(win[0] + d, win[1] + d, max));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [frame, win, max, zoomAround, onWindowChange]);

  if (!frame) return <div ref={boxRef} className="h-full w-full" />;

  // about one label per 110px so grouped numbers never collide
  const ticks = xTicks(win[0], win[1], Math.max(3, Math.min(7, Math.floor((frame.width - frame.left) / 110))));
  const yTicks: number[] = [];
  for (let p = 1; p <= yMax; p *= 10) yTicks.push(p);
  const hovered = hover ? hover.h : null;

  return (
    <div ref={boxRef} className="relative h-full w-full select-none">
      <canvas ref={baseRef} className="absolute inset-0" aria-hidden />
      <canvas
        ref={overRef}
        className="absolute inset-0 cursor-crosshair touch-pan-y rounded-sm"
        role="img"
        tabIndex={0}
        aria-label={`Scatter plot of ExtraNonce against block height for blocks ${fmtInt(Math.round(win[0]))} to ${fmtInt(Math.round(win[1]))}. The block table below contains the same data.`}
        onPointerDown={(e) => {
          if (e.pointerType === "touch") return;
          drag.current = { x: local(e).x, moved: false };
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const { x, y } = local(e);
          if (drag.current) {
            if (Math.abs(x - drag.current.x) > 4) drag.current.moved = true;
            if (drag.current.moved) setBrush([drag.current.x, x]);
            return;
          }
          const h = nearest(frame, plot, visible, x, y);
          setHover(h === null ? null : { h, x, y });
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          setBrush(null);
          if (!d) return;
          const { x, y } = local(e);
          if (d.moved) {
            onWindowChange(clampWindow(heightAt(frame, d.x), heightAt(frame, x), max));
          } else {
            const h = nearest(frame, plot, visible, x, y);
            if (h !== null) onPick(h);
          }
        }}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={() => onWindowChange([0, max])}
        onKeyDown={(e) => {
          const c = cursor ?? Math.round((win[0] + win[1]) / 2);
          const step = e.shiftKey ? 100 : 1;
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            setCursor(Math.max(0, Math.min(max, c + (e.key === "ArrowRight" ? step : -step))));
          } else if (e.key === "+" || e.key === "=") zoomAround(c, 0.6);
          else if (e.key === "-") zoomAround(c, 1 / 0.6);
          else if (e.key === "0") onWindowChange([0, max]);
          else if (e.key === "Enter" && cursor !== null) onPick(cursor);
        }}
        onBlur={() => setCursor(null)}
      />
      {/* axes as DOM text so labels stay sharp and themeable */}
      {yTicks.map((p) => (
        <span key={p} className="t-data pointer-events-none absolute text-[11px] text-muted-foreground" style={{ right: frame.width - frame.left + 8, top: yOf(frame, p) - 10 }}>
          {compactPow10(p)}
        </span>
      ))}
      <span className="t-data pointer-events-none absolute text-[11px] text-muted-foreground" style={{ right: frame.width - frame.left + 8, top: yOf(frame, 0) - 10 }}>
        0
      </span>
      {ticks.map((t) => (
        <span key={t} className="t-data pointer-events-none absolute -translate-x-1/2 text-[11px] text-muted-foreground" style={{ left: xOf(frame, t), top: frame.height - MARGIN.bottom + 10 }}>
          {fmtInt(t)}
        </span>
      ))}
      <span className="t-label pointer-events-none absolute" style={{ left: frame.left, top: frame.height - 18 }}>
        Block height
      </span>
      <span className="t-label pointer-events-none absolute origin-top-left -rotate-90 max-sm:hidden" style={{ left: 2, top: MARGIN.top + plotH(frame) / 2 + 40 }}>
        ExtraNonce (log)
      </span>
      {hovered !== null && hover && <PlotTooltip plot={plot} h={hovered} x={hover.x} y={hover.y} frame={frame} />}
    </div>
  );
}

function PlotTooltip({ plot, h, x, y, frame }: { plot: Plot; h: number; x: number; y: number; frame: Frame }) {
  const flipX = x > frame.width - 220;
  const flipY = y > frame.height - 110;
  const tier = plot.t[h] as keyof typeof TIER_NAME;
  return (
    <div
      className="pointer-events-none absolute z-10 w-[200px] rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-float"
      style={{ left: flipX ? x - 212 : x + 12, top: flipY ? y - 92 : y + 12 }}
    >
      <div className="flex items-center justify-between">
        <span className="t-heading">Block {fmtInt(h)}</span>
        {h === 0 ? <span className="t-small text-muted-foreground">Genesis</span> : <TierDot tier={tier} />}
      </div>
      <div className="mt-1 flex justify-between">
        <span className="t-label">ExtraNonce</span>
        <span className="t-data">{plot.en[h] === null ? "n/a" : fmtInt(plot.en[h]!)}</span>
      </div>
      <div className="t-label mt-1">Click to check</div>
    </div>
  );
}

export function TierDot({ tier, label = true }: { tier: number; label?: boolean }) {
  const color = tier === PLOT_PATOSHI ? "bg-plot-patoshi" : tier === PLOT_BORDERLINE ? "bg-plot-borderline" : "bg-plot-other";
  return (
    <span className="t-small inline-flex items-center gap-1.5 text-muted-foreground">
      <span className={`size-1.5 rounded-full ${color}`} aria-hidden />
      {label && TIER_NAME[tier as keyof typeof TIER_NAME]}
    </span>
  );
}
