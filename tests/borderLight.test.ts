import { describe, expect, it } from "vitest";
import { borderLook, clampBorder, DEFAULT_BORDER, headPhase, LAP_SECONDS, makeBorderGeom, onsetsSoFar, pointAt, STEP_MS, tailAlpha, tailSegments } from "../src/core/motion/borderLight";

const g = makeBorderGeom(360, 700, 3, 20);
const pt = () => ({ x: 0, y: 0 });

describe("border geometry", () => {
  it("perimeter matches a rounded rectangle", () => {
    const iw = 354;
    const ih = 694;
    expect(g.perimeter).toBeCloseTo(2 * (iw - 40) + 2 * (ih - 40) + 2 * Math.PI * 20, 6);
  });
  it("every point stays inside the inset rectangle and on the border", () => {
    const o = pt();
    for (let d = 0; d < g.perimeter; d += 3.7) {
      pointAt(g, d, o);
      expect(o.x).toBeGreaterThanOrEqual(3 - 1e-6);
      expect(o.x).toBeLessThanOrEqual(357 + 1e-6);
      expect(o.y).toBeGreaterThanOrEqual(3 - 1e-6);
      expect(o.y).toBeLessThanOrEqual(697 + 1e-6);
      const onEdge = Math.abs(o.x - 3) < 1e-6 || Math.abs(o.x - 357) < 1e-6 || Math.abs(o.y - 3) < 1e-6 || Math.abs(o.y - 697) < 1e-6;
      const inCorner = (o.x < 23 || o.x > 337) && (o.y < 23 || o.y > 677);
      expect(onEdge || inCorner).toBe(true);
    }
  });
  it("is continuous: neighbouring samples are never farther apart than the step", () => {
    const a = pt();
    const b = pt();
    for (let d = 0; d < g.perimeter; d += 2) {
      pointAt(g, d, a);
      pointAt(g, d + 2, b);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(2 + 1e-6);
    }
  });
  it("is a closed loop and wraps negative distances", () => {
    const a = pt();
    const b = pt();
    pointAt(g, 0, a);
    pointAt(g, g.perimeter, b);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.y).toBeCloseTo(a.y, 6);
    pointAt(g, -10, a);
    pointAt(g, g.perimeter - 10, b);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  });
  it("copes with a zero radius and a tiny canvas", () => {
    const sq = makeBorderGeom(100, 50, 2, 0);
    const o = pt();
    for (let d = 0; d < sq.perimeter; d += 5) {
      pointAt(sq, d, o);
      expect(Number.isFinite(o.x + o.y)).toBe(true);
    }
    const tiny = makeBorderGeom(1, 1, 5, 30);
    pointAt(tiny, 1, o);
    expect(Number.isFinite(o.x + o.y)).toBe(true);
  });
});

describe("border timing", () => {
  const starts = [1000, 2000, 3000];
  const s = { ...DEFAULT_BORDER, speed: 0, jump: 0.1 };
  it("counts words that have started", () => {
    expect(onsetsSoFar(starts, 500)).toEqual({ count: 0, ageMs: Infinity });
    expect(onsetsSoFar(starts, 2500)).toEqual({ count: 2, ageMs: 500 });
  });
  it("steps forward by `jump` per word and nothing else when speed is 0", () => {
    expect(headPhase(starts, 500, 5, s)).toBeCloseTo(0, 9);
    expect(headPhase(starts, 1000 + STEP_MS * 3, 5, s)).toBeCloseTo(0.1, 9);
    expect(headPhase(starts, 2000 + STEP_MS * 3, 5, s)).toBeCloseTo(0.2, 9);
    expect(headPhase(starts, 3500, 5, s)).toBeCloseTo(0.3, 9);
  });
  it("eases in during a step instead of jumping", () => {
    const mid = headPhase(starts, 1000 + STEP_MS / 2, 0, s);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.1);
  });
  it("drifts one lap per LAP_SECONDS at speed 1 and is frozen at speed 0", () => {
    const d = { ...DEFAULT_BORDER, jump: 0 };
    expect(headPhase([], 0, LAP_SECONDS / 4, d)).toBeCloseTo(0.25, 9);
    expect(headPhase([], 0, 12.3, { ...d, speed: 0 })).toBe(0);
  });
  it("depends only on (position, clock): seeking back gives the same result", () => {
    const a = headPhase(starts, 2600, 4, DEFAULT_BORDER);
    headPhase(starts, 9000, 7, DEFAULT_BORDER);
    expect(headPhase(starts, 2600, 4, DEFAULT_BORDER)).toBe(a);
  });
  it("stays in [0, 1) for large inputs", () => {
    const many = Array.from({ length: 5000 }, (_, i) => i * 100);
    const p = headPhase(many, 600000, 99999, DEFAULT_BORDER);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(1);
  });
});

describe("border look", () => {
  it("intensity 0 ignores the pulse; higher intensity reacts more", () => {
    const steady = { ...DEFAULT_BORDER, intensity: 0 };
    expect(borderLook(g, steady, 1)).toEqual(borderLook(g, steady, 0));
    const hi = { ...DEFAULT_BORDER, intensity: 1 };
    expect(borderLook(g, hi, 1).width).toBeGreaterThan(borderLook(g, hi, 0).width);
    expect(borderLook(g, hi, 1).tailPx).toBeGreaterThan(borderLook(g, hi, 0).tailPx);
    expect(borderLook(g, hi, 1).headAlpha).toBeGreaterThan(borderLook(g, hi, 0).headAlpha);
  });
  it("tail never exceeds the border", () => {
    expect(borderLook(g, { ...DEFAULT_BORDER, tail: 1, intensity: 1 }, 1).tailPx).toBeLessThan(g.perimeter);
  });
  it("tail fades from the head to nothing", () => {
    expect(tailAlpha(0, 10, 0.9)).toBeCloseTo(0.9, 9);
    expect(tailAlpha(5, 10, 0.9)).toBeLessThan(0.9);
    expect(tailAlpha(10, 10, 0.9)).toBe(0);
    expect(tailSegments(500, 8, 40)).toBe(40);
    expect(tailSegments(10, 8, 40)).toBe(2);
  });
});

describe("clampBorder", () => {
  it("clamps and defaults", () => {
    const c = clampBorder({ intensity: 9, tail: -1, jump: NaN, speed: "x", width: 100 });
    expect(c.intensity).toBe(1);
    expect(c.tail).toBe(0.05);
    expect(c.jump).toBe(DEFAULT_BORDER.jump);
    expect(c.speed).toBe(DEFAULT_BORDER.speed);
    expect(c.width).toBe(8);
    expect(clampBorder(undefined)).toEqual(DEFAULT_BORDER);
  });
});
