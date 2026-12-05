import { describe, expect, it } from "vitest";
import { clampWindow, heightAt, niceYMax, xOf, xTicks, yOf, type Frame } from "./geometry";

const f: Frame = { width: 1056, height: 500, left: 56, x0: 0, x1: 70000, yMax: 10000 };

describe("plot geometry", () => {
  it("maps heights to x and back", () => {
    expect(xOf(f, 0)).toBe(56);
    expect(xOf(f, 70000)).toBe(1040);
    expect(heightAt(f, xOf(f, 12345))).toBeCloseTo(12345, 6);
  });

  it("uses a log y axis with zero on its own row below 1", () => {
    expect(yOf(f, 10000)).toBe(16);
    expect(yOf(f, 1)).toBeGreaterThan(yOf(f, 10));
    expect(yOf(f, 0)).toBeGreaterThan(yOf(f, 1));
  });

  it("rounds y max up to the next 1-2-5 step above the data", () => {
    expect(niceYMax([3, null, 2500])).toBe(5000);
    expect(niceYMax([12000])).toBe(20000);
    expect(niceYMax([null])).toBe(2);
  });

  it("produces round x ticks within the window", () => {
    const t = xTicks(0, 70000);
    expect(t[0]).toBe(0);
    expect(t.every((v) => v % 10000 === 0)).toBe(true);
    expect(t.length).toBeGreaterThanOrEqual(6);
    expect(t.length).toBeLessThanOrEqual(9);
  });

  it("clamps windows to the data and a minimum width", () => {
    expect(clampWindow(10, 20, 70000)).toEqual([0, 50]);
    expect(clampWindow(69990, 70100, 69999)[1]).toBe(69999);
    expect(clampWindow(500, 100, 69999)).toEqual([100, 500]);
  });
});
