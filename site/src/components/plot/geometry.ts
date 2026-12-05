/** Pure layout math for the fingerprint plot, shared by drawing and hit-testing. */
export const MARGIN = { left: 56, right: 16, top: 16, bottom: 52 };
export const MARGIN_MOBILE_LEFT = 40;
export const ZERO_ROW_GAP = 18;
export const MIN_WINDOW = 50;

export interface Frame {
  width: number; // CSS px of the whole plot box
  height: number;
  left: number;
  x0: number; // visible height window
  x1: number;
  yMax: number; // power of ten
}

export const plotW = (f: Frame) => f.width - f.left - MARGIN.right;
export const plotH = (f: Frame) => f.height - MARGIN.top - MARGIN.bottom - ZERO_ROW_GAP;

export const xOf = (f: Frame, h: number) => f.left + ((h - f.x0) / (f.x1 - f.x0)) * plotW(f);
export const heightAt = (f: Frame, px: number) => f.x0 + ((px - f.left) / plotW(f)) * (f.x1 - f.x0);

/** log10 y; ExtraNonce 0 sits on its own row below the "1" gridline. */
export function yOf(f: Frame, en: number): number {
  if (en <= 0) return MARGIN.top + plotH(f) + ZERO_ROW_GAP;
  return MARGIN.top + (1 - Math.log10(en) / Math.log10(f.yMax)) * plotH(f);
}

/** Top of the y axis: just above the data maximum on a 1-2-5 step, so no band is left empty. */
export function niceYMax(values: (number | null)[]): number {
  let m = 1;
  for (const v of values) if (v !== null && v > m) m = v;
  const mag = 10 ** Math.floor(Math.log10(m));
  return ([1, 2, 5, 10].map((k) => k * mag).find((s) => s >= m * 1.05) ?? 10 * mag);
}

/** 6-8 round ticks across [x0, x1]. */
export function xTicks(x0: number, x1: number, target = 7): number[] {
  const span = x1 - x0;
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= target + 1) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) out.push(Math.round(v));
  return out;
}

export function clampWindow(x0: number, x1: number, max: number): [number, number] {
  let a = Math.min(x0, x1);
  let b = Math.max(x0, x1);
  if (b - a < MIN_WINDOW) {
    const mid = (a + b) / 2;
    a = mid - MIN_WINDOW / 2;
    b = mid + MIN_WINDOW / 2;
  }
  if (a < 0) [a, b] = [0, b - a];
  if (b > max) [a, b] = [Math.max(0, a - (b - max)), max];
  return [a, b];
}

/** Point size grows as the window narrows, so zoomed views stay legible. */
export function sizeScale(f: Frame): number {
  const span = f.x1 - f.x0;
  if (span < 1000) return 2;
  if (span < 5000) return 1.5;
  // very dense views (e.g. 70k blocks on a phone) overdraw into a solid mass
  return span / plotW(f) > 100 ? 0.6 : 1;
}
