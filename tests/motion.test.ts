import { describe, expect, it } from "vitest";
import { DEFAULT_MOTION, depthOf, depthTransform, sanitizeMotion, sparkAt, speckAt, wobbleInto, wobblePhase } from "../src/core/motion/depth";

const on = { ...DEFAULT_MOTION, mode: "depth" as const, intensity: 1 };

describe("motion settings", () => {
  it("clamps and repairs", () => {
    expect(sanitizeMotion(undefined)).toEqual(DEFAULT_MOTION);
    const m = sanitizeMotion({ mode: "x", intensity: 9, popSize: -3, particles: 1e9 });
    expect(m).toEqual({ mode: "flat", intensity: 1, popSize: 1, particles: 60, wobble: 0.35 });
    expect(sanitizeMotion({ mode: "depth", intensity: NaN }).intensity).toBe(DEFAULT_MOTION.intensity);
  });
});

describe("depth", () => {
  it("is stable and within range", () => {
    for (const id of ["a", "b", "w-12", "x"]) {
      const z = depthOf(id, 7);
      expect(z).toBe(depthOf(id, 7));
      expect(z).toBeGreaterThanOrEqual(-1);
      expect(z).toBeLessThanOrEqual(1);
    }
    expect(depthOf("a", 1)).not.toBe(depthOf("a", 2));
  });
  it("flat mode and zero intensity change nothing", () => {
    expect(depthTransform(1, 3, DEFAULT_MOTION, 1)).toEqual({ dx: 0, dy: 0, scale: 1, alpha: 1, rot: 0 });
    expect(depthTransform(1, 3, { ...on, intensity: 0 }, 1)).toEqual({ dx: 0, dy: 0, scale: 1, alpha: 1, rot: 0 });
  });
  it("near words are bigger and brighter than far words", () => {
    const near = depthTransform(1, 0, on, 1);
    const far = depthTransform(-1, 0, on, 1);
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.alpha).toBeGreaterThan(far.alpha);
    expect(near.alpha).toBe(1);
  });
  it("parallax moves near and far words in opposite directions and stops at speed 0", () => {
    let found = false;
    for (let t = 0.5; t < 20; t += 0.5) {
      const n = depthTransform(1, t, on, 1);
      const f = depthTransform(-1, t, on, 1);
      if (Math.abs(n.dx) > 1e-6) {
        expect(Math.sign(n.dx)).toBe(-Math.sign(f.dx));
        found = true;
      }
    }
    expect(found).toBe(true);
    const still = depthTransform(1, 9, on, 0);
    expect(still.dx).toBe(0);
    expect(still.dy).toBe(0);
    expect(still.scale).toBeGreaterThan(1);
  });
  it("is deterministic in time", () => {
    expect(depthTransform(0.4, 12.3, on, 1.5)).toEqual(depthTransform(0.4, 12.3, on, 1.5));
  });
  it("stays within sane bounds", () => {
    for (let t = 0; t < 60; t += 1.7) for (const z of [-1, 0, 1]) {
      const x = depthTransform(z, t, on, 2);
      expect(Math.abs(x.dx)).toBeLessThan(0.1);
      expect(Math.abs(x.dy)).toBeLessThan(0.1);
      expect(x.scale).toBeGreaterThan(0.7);
      expect(x.scale).toBeLessThan(1.3);
      expect(x.alpha).toBeGreaterThan(0.5);
    }
  });
});

describe("specks and sparks", () => {
  it("specks loop near home, deterministic, and freeze at speed 0", () => {
    const a = { ...speckAt(3, 5, 1, 1) };
    expect(a).toEqual(speckAt(3, 5, 1, 1));
    const s0 = { ...speckAt(3, 0, 1, 0) };
    expect(speckAt(3, 100, 1, 0)).toEqual(s0);
    expect(a.a).toBeGreaterThan(0);
    expect(a.a).toBeLessThan(0.5);
  });
  it("sparks fly out and fade, and are gone after their life", () => {
    const s0 = sparkAt(0, 0, 1);
    const s1 = sparkAt(0, 300, 1);
    expect(Math.hypot(s1.dx, s1.dy)).toBeGreaterThan(Math.hypot(s0.dx, s0.dy));
    expect(s1.a).toBeLessThan(s0.a);
    expect(sparkAt(0, 5000, 1).a).toBe(0);
    expect(sparkAt(0, -5, 1).a).toBe(0);
  });
});

describe("wobble", () => {
  const fresh = () => ({ dx: 0, dy: 0, scale: 1, alpha: 1, rot: 0 });
  const ph = wobblePhase("w1", 5);
  it("does nothing at amount 0 or speed 0", () => {
    expect(wobbleInto(fresh(), ph, 12, 0, 1)).toEqual(fresh());
    expect(wobbleInto(fresh(), ph, 12, 1, 0)).toEqual(fresh());
  });
  it("is deterministic, smooth, and bounded", () => {
    expect(wobbleInto(fresh(), ph, 7.7, 1, 1)).toEqual(wobbleInto(fresh(), ph, 7.7, 1, 1));
    let maxStep = 0;
    let prev = wobbleInto(fresh(), ph, 0, 1, 1);
    for (let t = 0.05; t < 120; t += 0.05) {
      const w = wobbleInto(fresh(), ph, t, 1, 1);
      expect(Math.abs(w.dx)).toBeLessThanOrEqual(0.012 + 1e-9);
      expect(Math.abs(w.dy)).toBeLessThanOrEqual(0.01 + 1e-9);
      expect(Math.abs(w.rot)).toBeLessThanOrEqual(4 + 1e-9);
      maxStep = Math.max(maxStep, Math.abs(w.dx - prev.dx), Math.abs(w.rot - prev.rot));
      prev = w;
    }
    expect(maxStep).toBeLessThan(0.3);
  });
  it("gives each word its own motion and scales with amount", () => {
    const other = wobblePhase("w2", 5);
    expect(wobbleInto(fresh(), ph, 3, 1, 1)).not.toEqual(wobbleInto(fresh(), other, 3, 1, 1));
    const full = wobbleInto(fresh(), ph, 3, 1, 1);
    const half = wobbleInto(fresh(), ph, 3, 0.5, 1);
    expect(half.rot).toBeCloseTo(full.rot / 2, 9);
  });
  it("adds to an existing depth shift instead of replacing it", () => {
    const base = { dx: 0.05, dy: 0, scale: 1, alpha: 1, rot: 1 };
    const w = wobbleInto({ ...base }, ph, 3, 1, 1);
    expect(w.dx).not.toBe(0.05);
    expect(w.scale).toBe(1);
  });
});
