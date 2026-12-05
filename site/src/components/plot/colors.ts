import { useEffect, useState } from "react";

export interface PlotColors {
  patoshi: string;
  other: string;
  borderline: string;
  highlight: string;
  highlightInk: string;
  grid: string;
  hover: string;
  bandFill: string;
  brush: string;
  ringOutline: string | null;
  otherAlpha: number;
  patoshiAlpha: number;
  borderlineAlpha: number;
}

/** "#rrggbb" + alpha -> "rgba(...)"; canvas fillStyle support for color-mix() is uneven. */
function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function read(): PlotColors {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  const dark = document.documentElement.classList.contains("dark");
  const hl = v("--plot-highlight");
  return {
    patoshi: v("--plot-patoshi"),
    other: v("--plot-other"),
    borderline: v("--plot-borderline"),
    highlight: hl,
    highlightInk: v("--plot-highlight-ink"),
    grid: v("--plot-grid"),
    hover: v("--foreground"),
    bandFill: rgba(hl, dark ? 0.12 : 0.22),
    brush: rgba(v("--primary"), 0.12),
    // yellow on paper is 1.3:1, so light mode outlines the ring in ink
    ringOutline: dark ? null : v("--plot-highlight-ink"),
    // light mode: thin points on paper wash out, so ink is darker and opaque
    otherAlpha: 0.55,
    patoshiAlpha: dark ? 0.9 : 1,
    borderlineAlpha: dark ? 0.75 : 0.9,
  };
}

/** Plot colors from CSS variables, re-read whenever the theme class changes. */
export function usePlotColors(): PlotColors | null {
  const [colors, setColors] = useState<PlotColors | null>(null);
  useEffect(() => {
    setColors(read());
    const mo = new MutationObserver(() => setColors(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return colors;
}
