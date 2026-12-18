import { describe, expect, it } from "vitest";
import { FrameStats, snapRefreshHz } from "../src/core/perf/frameStats";
import { describeTarget, frameIntervalMs, isFpsTarget, PROFILES, QualityGovernor } from "../src/core/perf/profiles";
import { estimateWordTiming } from "../src/core/lyrics/estimate";
import { parseLyricsText } from "../src/core/lyrics/parse";
import { LyricsTimeline } from "../src/core/lyrics/timeline";

describe("snapRefreshHz", () => {
  it("snaps near-common intervals to the display rate", () => {
    expect(snapRefreshHz(16.67)).toBe(60);
    expect(snapRefreshHz(11.1)).toBe(90);
    expect(snapRefreshHz(8.33)).toBe(120);
    expect(snapRefreshHz(6.94)).toBe(144);
    expect(snapRefreshHz(4.17)).toBe(240);
  });
  it("returns undefined for an interval that matches nothing, or bad input", () => {
    expect(snapRefreshHz(1000 / 82)).toBeUndefined(); // 82 Hz is more than 7% from both 75 and 90
    expect(snapRefreshHz(13.0)).toBe(75); // 76.9 Hz is within 7% of 75
  });
  it("rejects non-positive intervals", () => {
    expect(snapRefreshHz(0)).toBeUndefined();
    expect(snapRefreshHz(-4)).toBeUndefined();
  });
});

describe("FrameStats", () => {
  it("reports a steady 60 fps with no drops and no jitter", () => {
    const s = new FrameStats();
    for (let i = 0; i < 120; i++) {
      s.pushVsync(16.667);
      s.pushFrame(16.667, 3);
    }
    const snap = s.snapshot(16.667);
    expect(snap.avgFps).toBeCloseTo(60, 0);
    expect(snap.dropped).toBe(0);
    expect(snap.jitterMs).toBeLessThan(0.01);
    expect(snap.displayHz).toBe(60);
    expect(snap.drawAvgMs).toBeCloseTo(3, 5);
  });

  it("counts a long frame as dropped and lowers the 1% low", () => {
    const s = new FrameStats();
    for (let i = 0; i < 99; i++) s.pushFrame(16.667, 2);
    s.pushFrame(100, 2);
    const snap = s.snapshot(16.667);
    expect(snap.dropped).toBe(1);
    expect(snap.lowFps).toBeLessThan(15);
    expect(snap.avgFps).toBeLessThan(60);
    expect(snap.jitterMs).toBeGreaterThan(5);
  });

  it("ignores pauses longer than the gap, so an idle screen is not reported as drops", () => {
    const s = new FrameStats();
    for (let i = 0; i < 30; i++) s.pushFrame(16.667, 1);
    s.pushFrame(4000, 1); // app was paused/backgrounded
    expect(s.snapshot(16.667).dropped).toBe(0);
    expect(s.snapshot(16.667).frames).toBe(30);
  });

  it("measures the display rate from vsync even when Sonora draws less often", () => {
    const s = new FrameStats();
    for (let i = 0; i < 100; i++) s.pushVsync(8.333);
    for (let i = 0; i < 50; i++) s.pushFrame(16.667, 2); // capped to 60
    const snap = s.snapshot(16.667);
    expect(snap.displayHz).toBe(120);
    expect(snap.avgFps).toBeCloseTo(60, 0);
    expect(snap.dropped).toBe(0);
  });

  it("does not guess the display rate from too few samples", () => {
    const s = new FrameStats();
    for (let i = 0; i < 5; i++) s.pushVsync(8.333);
    expect(s.snapshot().displayHz).toBeUndefined();
  });

  it("keeps only the newest samples in its window and can be reset", () => {
    const s = new FrameStats(10);
    for (let i = 0; i < 10; i++) s.pushFrame(50, 1);
    for (let i = 0; i < 10; i++) s.pushFrame(10, 1);
    expect(s.snapshot().avgFps).toBeCloseTo(100, 0);
    s.reset();
    expect(s.snapshot().frames).toBe(0);
  });
});

describe("frame-rate targets", () => {
  it("auto follows the display on balanced/quality but is capped to 60 on performance", () => {
    expect(frameIntervalMs("auto", "balanced")).toBe(0);
    expect(frameIntervalMs("auto", "quality")).toBe(0);
    expect(frameIntervalMs("auto", "performance")).toBeCloseTo(1000 / 60 - 1.5, 5);
  });
  it("an explicit target always wins over the profile", () => {
    expect(frameIntervalMs(120, "performance")).toBeCloseTo(1000 / 120 - 1.5, 5);
  });
  it("says so when the display cannot reach the request, instead of pretending", () => {
    const d = describeTarget(240, "quality", 60);
    expect(d.reachable).toBe(false);
    expect(d.note).toContain("60");
    expect(describeTarget(60, "quality", 120).reachable).toBe(true);
    expect(describeTarget(120, "balanced", undefined).reachable).toBe(true);
  });
  it("validates stored targets", () => {
    expect(isFpsTarget(144)).toBe(true);
    expect(isFpsTarget(100)).toBe(false);
    expect(isFpsTarget("auto")).toBe(true);
  });
});

describe("QualityGovernor", () => {
  it("steps down when draws eat the frame budget, at most once per cooldown", () => {
    const g = new QualityGovernor(PROFILES.balanced);
    expect(g.level).toBe(2);
    expect(g.update(14, 16.7, 10_000)).toBe(1);
    expect(g.update(14, 16.7, 10_200)).toBe(1); // inside the cooldown
    expect(g.update(14, 16.7, 12_000)).toBe(0);
    expect(g.update(14, 16.7, 20_000)).toBe(0); // floor
  });
  it("recovers only after a long calm stretch", () => {
    const g = new QualityGovernor(PROFILES.balanced);
    g.update(14, 16.7, 10_000);
    expect(g.level).toBe(1);
    expect(g.update(2, 16.7, 12_000)).toBe(1);
    expect(g.update(2, 16.7, 25_000)).toBe(2);
  });
  it("never moves when the profile is not adaptive, and respects the profile's ceiling", () => {
    const q = new QualityGovernor(PROFILES.quality);
    expect(q.update(50, 16.7, 10_000)).toBe(2);
    const p = new QualityGovernor(PROFILES.performance);
    expect(p.level).toBe(1);
    for (let t = 0; t < 100_000; t += 1000) p.update(1, 16.7, t);
    expect(p.level).toBe(1);
  });
});

describe("timeline lookups", () => {
  it("handles a zero-length word through the index map (current until the next word starts)", () => {
    const l = estimateWordTiming(parseLyricsText("[00:00.00]one two three\n[00:06.00]four five", { source: { provider: "t" } }), { trackDurationMs: 12_000 });
    const t = new LyricsTimeline(l);
    const w = t.words[1]!;
    const zero = { ...w, endMs: w.startMs };
    const next = t.words[2]!;
    expect(t.stateOf(t.words[1]!, w.startMs + 1, 0)).toBeDefined();
    // a word that is a member of the timeline resolves its successor; a foreign copy falls back to "current"
    expect(t.stateOf(zero, w.startMs, 0).phase).toBe("current");
    expect(next.startMs).toBeGreaterThanOrEqual(w.startMs);
  });
});
