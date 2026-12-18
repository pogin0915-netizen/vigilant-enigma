import { describe, expect, it } from "vitest";
import { adaptQuality, FrameMeter, FramePacer, isFpsTarget, type AdaptState } from "../src/core/perf/frameMeter";

function simulate(target: 0 | 30 | 60 | 120 | 144 | 165 | 240, hz: number, jitter: number, frames = 600): number {
  const pacer = new FramePacer(target);
  let rendered = 0;
  for (let i = 1; i <= frames; i++) {
    const t = i * (1000 / hz) + (i % 2 ? jitter : -jitter);
    if (pacer.shouldRender(t)) rendered++;
  }
  return rendered;
}

describe("FramePacer", () => {
  it("renders every callback when uncapped", () => {
    expect(simulate(0, 60, 0)).toBe(600);
  });
  it("keeps 60 fps on a 60 Hz display despite +-1 ms jitter", () => {
    expect(simulate(60, 60, 1)).toBeGreaterThanOrEqual(595);
  });
  it("halves the rate when target is 30 on a 60 Hz display", () => {
    const n = simulate(30, 60, 0);
    expect(n).toBeGreaterThanOrEqual(298);
    expect(n).toBeLessThanOrEqual(302);
  });
  it("cannot exceed the display rate even with a higher target", () => {
    expect(simulate(120, 60, 0)).toBe(600);
  });
  it("paces 60 fps on a 120 Hz display", () => {
    const n = simulate(60, 120, 0.5, 1200);
    expect(n).toBeGreaterThanOrEqual(595);
    expect(n).toBeLessThanOrEqual(605);
  });
  it("resyncs after a stall instead of bursting", () => {
    const p = new FramePacer(60);
    p.shouldRender(0.1);
    expect(p.shouldRender(500)).toBe(true);
    expect(p.shouldRender(508)).toBe(false);
  });
  it("validates targets", () => {
    expect([0, 30, 60, 120, 144, 165, 240].every(isFpsTarget)).toBe(true);
    expect(isFpsTarget(90)).toBe(false);
  });
});

describe("FrameMeter", () => {
  it("reports measured fps, not requested", () => {
    const m = new FrameMeter();
    for (let i = 0; i < 100; i++) m.record(i * 16.667);
    expect(m.stats().fps).toBeGreaterThan(59);
    expect(m.stats().fps).toBeLessThan(61);
  });
  it("counts dropped frames and worst interval", () => {
    const m = new FrameMeter();
    m.record(0, 16.7);
    m.record(16.7, 16.7);
    m.record(100, 16.7);
    const s = m.stats();
    expect(s.droppedFrames).toBe(1);
    expect(s.worstFrameMs).toBeCloseTo(83.3, 1);
  });
  it("ignores non-monotonic timestamps and handles empty input", () => {
    const m = new FrameMeter();
    expect(m.stats().fps).toBe(0);
    m.record(10);
    m.record(5);
    expect(m.stats().sampleCount).toBe(1);
  });
  it("only keeps the rolling window", () => {
    const m = new FrameMeter(1000);
    for (let i = 0; i < 300; i++) m.record(i * 10);
    expect(m.stats().sampleCount).toBeLessThan(110);
  });
});

describe("adaptQuality", () => {
  const start: AdaptState = { quality: 2, lowSamples: 0, highSamples: 0 };
  it("steps down after sustained low fps", () => {
    let s = start;
    for (let i = 0; i < 3; i++) s = adaptQuality(s, 30, 60, 60);
    expect(s.quality).toBe(1);
  });
  it("does not step down on a single bad sample", () => {
    expect(adaptQuality(start, 20, 60, 60).quality).toBe(2);
  });
  it("steps back up after sustained headroom and never above 2 or below 0", () => {
    let s: AdaptState = { quality: 0, lowSamples: 0, highSamples: 0 };
    for (let i = 0; i < 25; i++) s = adaptQuality(s, 60, 60, 60);
    expect(s.quality).toBe(2);
    for (let i = 0; i < 30; i++) s = adaptQuality(s, 5, 60, 60);
    expect(s.quality).toBe(0);
  });
  it("judges against the display rate when the target is higher than the display", () => {
    let s = start;
    for (let i = 0; i < 20; i++) s = adaptQuality(s, 60, 240, 60);
    expect(s.quality).toBe(2);
  });
});
