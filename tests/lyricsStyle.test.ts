import { describe, expect, it } from "vitest";
import { estimateWordTiming } from "../src/core/lyrics/estimate";
import { applyCorrections } from "../src/core/lyrics/corrections";
import { parseLyricsText } from "../src/core/lyrics/parse";
import { anticipationTimings, checkVersion, DURATION_META_KEY, LATENCY_PRESETS, offsetToSync, DEFAULT_LYRICS_STYLE, DEFAULT_SYNC, EASINGS, effectiveOffsetMs, ease, fontFamilyFor, lineVisual, sanitizeLyricsStyle, sanitizeSync } from "../src/core/lyrics/style";
import { LyricsTimeline } from "../src/core/lyrics/timeline";
import { DEFAULT_REVEAL, revealNode } from "../src/core/constellation/reveal";

describe("easing", () => {
  it("every curve starts at 0 and ends at 1", () => {
    for (const e of EASINGS) {
      expect(ease(e, 0)).toBeCloseTo(0, 3);
      expect(ease(e, 1)).toBeCloseTo(1, 3);
    }
  });
  it("easeIn is slow at the start and easeOut is fast at the start", () => {
    expect(ease("easeIn", 0.25)).toBeLessThan(0.25);
    expect(ease("easeOut", 0.25)).toBeGreaterThan(0.25);
  });
  it("overshoot goes past 1 before settling", () => {
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8, 0.9].map((t) => ease("overshoot", t)))).toBeGreaterThan(1);
  });
  it("clamps input outside 0..1", () => {
    expect(ease("easeInOut", -5)).toBeCloseTo(0, 3);
    expect(ease("easeInOut", 9)).toBeCloseTo(1, 3);
  });
});

describe("style validation", () => {
  it("clamps ranges and rejects unknown ids and bad colors", () => {
    const s = sanitizeLyricsStyle({ size: 999, lineSpacing: 0, wordSpacing: -3, animMs: 1e9, activeScale: 5, inactiveOpacity: 0, family: "comic", weight: 650, align: "justify", highlight: "rainbow", easing: "bounce", activeColor: "red", background: "#12345" });
    expect(s.size).toBe(44);
    expect(s.lineSpacing).toBe(1);
    expect(s.wordSpacing).toBe(0);
    expect(s.animMs).toBe(1500);
    expect(s.activeScale).toBe(1.4);
    expect(s.inactiveOpacity).toBe(0.1);
    expect(s.family).toBe(DEFAULT_LYRICS_STYLE.family);
    expect(s.weight).toBe(DEFAULT_LYRICS_STYLE.weight);
    expect(s.align).toBe(DEFAULT_LYRICS_STYLE.align);
    expect(s.highlight).toBe(DEFAULT_LYRICS_STYLE.highlight);
    expect(s.easing).toBe(DEFAULT_LYRICS_STYLE.easing);
    expect(s.activeColor).toBe(DEFAULT_LYRICS_STYLE.activeColor);
    expect(s.background).toBe(DEFAULT_LYRICS_STYLE.background);
  });
  it("keeps valid values and survives junk input", () => {
    const s = sanitizeLyricsStyle({ size: 30, family: "serif", weight: 800, align: "center", activeColor: "#AABBCC" });
    expect(s).toMatchObject({ size: 30, family: "serif", weight: 800, align: "center", activeColor: "#aabbcc" });
    expect(sanitizeLyricsStyle(null)).toEqual(DEFAULT_LYRICS_STYLE);
    expect(sanitizeLyricsStyle("x")).toEqual(DEFAULT_LYRICS_STYLE);
  });
  it("maps every family to a system font name", () => {
    expect(fontFamilyFor("system")).toBe("sans-serif");
    expect(fontFamilyFor("mono")).toBe("monospace");
    expect(fontFamilyFor("light")).toBe("sans-serif-light");
  });
  it("line visuals follow the style", () => {
    const st = { ...DEFAULT_LYRICS_STYLE, activeScale: 1.2, inactiveOpacity: 0.4 };
    expect(lineVisual("active", st)).toMatchObject({ scale: 1.2, opacity: 1, color: st.activeColor });
    expect(lineVisual("upcoming", st)).toMatchObject({ scale: 1, opacity: 0.4, color: st.inactiveColor });
    expect(lineVisual("past", st).color).toBe(st.pastColor);
  });
});

describe("sync settings", () => {
  it("adds the global offset to the per-song one", () => {
    expect(effectiveOffsetMs(150, { ...DEFAULT_SYNC, globalOffsetMs: -50 })).toBe(100);
    expect(effectiveOffsetMs(undefined, { ...DEFAULT_SYNC, globalOffsetMs: 200 })).toBe(200);
  });
  it("clamps offsets and anticipation", () => {
    expect(sanitizeSync({ globalOffsetMs: 99999, anticipationMs: -4 })).toEqual({ globalOffsetMs: 3000, anticipationMs: 0 });
    expect(sanitizeSync(undefined)).toEqual(DEFAULT_SYNC);
  });
  it("anticipation 0 means words appear exactly when sung", () => {
    const t = anticipationTimings(0);
    expect(t.dotLeadMaxMs).toBe(0);
    expect(t.firstDotLeadMs).toBe(0);
  });
  it("the default anticipation matches the reveal defaults", () => {
    const t = anticipationTimings(DEFAULT_SYNC.anticipationMs);
    expect(t.dotLeadMaxMs).toBe(DEFAULT_REVEAL.dotLeadMaxMs);
    expect(t.dotLeadMinMs).toBe(DEFAULT_REVEAL.dotLeadMinMs);
    expect(t.firstDotLeadMs).toBe(DEFAULT_REVEAL.firstDotLeadMs);
  });
  it("a longer anticipation shows a word's dot earlier, and 0 never shows it before the word starts", () => {
    const l = estimateWordTiming(parseLyricsText("[00:00.00]one two three four\n[00:08.00]five six", { source: { provider: "t" } }), { trackDurationMs: 16_000 });
    const w = new LyricsTimeline(l).words[2]!;
    const early = revealNode(w, w.startMs - 1000, w.startMs - 300, { ...DEFAULT_REVEAL, ...anticipationTimings(800) });
    const none = revealNode(w, w.startMs - 1000, w.startMs - 300, { ...DEFAULT_REVEAL, ...anticipationTimings(0) });
    expect(early.visible).toBe(true);
    expect(none.visible).toBe(false);
  });
});

describe("synchronization is a pure function of position (seek / pause / resume / track change)", () => {
  const lyrics = estimateWordTiming(parseLyricsText("[00:01.00]alpha beta\n[00:05.00]gamma delta\n[00:09.00]epsilon", { source: { provider: "t" } }), { trackDurationMs: 12_000 });
  const tl = new LyricsTimeline(lyrics);
  it("seeking backwards and forwards gives the same answer as playing straight through", () => {
    const at = (ms: number) => tl.active(ms);
    const straight = at(6000);
    at(10_000);
    at(0);
    expect(at(6000)).toEqual(straight);
  });
  it("a pause (same position repeatedly) never moves the active line", () => {
    const a = tl.activeLineIndex(5200);
    for (let i = 0; i < 50; i++) expect(tl.activeLineIndex(5200)).toBe(a);
  });
  it("a global/per-song offset shifts every line by exactly that much", () => {
    const shifted = new LyricsTimeline(applyCorrections(lyrics, { globalOffsetMs: 500 }));
    expect(shifted.words[0]!.startMs - tl.words[0]!.startMs).toBe(500);
    expect(shifted.activeLineIndex(1400)).toBe(-1);
    expect(shifted.activeLineIndex(1500)).toBe(0);
  });
  it("a new track gets a fresh timeline unaffected by the previous one", () => {
    const other = new LyricsTimeline(estimateWordTiming(parseLyricsText("[00:00.50]one", { source: { provider: "t" } }), { trackDurationMs: 3000 }));
    expect(other.activeLineIndex(600)).toBe(0);
    expect(tl.activeLineIndex(600)).toBe(-1);
  });
});

describe("version check and quick sync", () => {
  it("compares the recording length the lyrics were timed for with the file", () => {
    expect(checkVersion({ [DURATION_META_KEY]: "200000" }, 201_000)).toEqual({ state: "ok", diffMs: -1000 });
    expect(checkVersion({ [DURATION_META_KEY]: "230000" }, 200_000)).toEqual({ state: "different", diffMs: 30_000 });
    expect(checkVersion({ [DURATION_META_KEY]: "190000" }, 200_000).state).toBe("different");
    expect(checkVersion({}, 200_000).state).toBe("unknown");
    expect(checkVersion({ [DURATION_META_KEY]: "abc" }, 200_000).state).toBe("unknown");
    expect(checkVersion({ [DURATION_META_KEY]: "200000" }, 0).state).toBe("unknown");
  });
  it("computes the offset that makes a tapped line start when it was heard", () => {
    // line is shown at 30 s but you hear it at 31.2 s: lyrics must move 1.2 s later
    expect(offsetToSync(0, 30_000, 31_200)).toBe(1200);
    // already had +500: line shown at 30.5 s (offset included), heard at 30.1 s -> back to +100
    expect(offsetToSync(500, 30_500, 30_100)).toBe(100);
    expect(offsetToSync(0, 0, 999_999)).toBe(15_000);
    expect(offsetToSync(0, 999_999, 0)).toBe(-15_000);
  });
  it("has latency presets in ascending order starting at 0", () => {
    expect(LATENCY_PRESETS[0]?.offsetMs).toBe(0);
    const v = LATENCY_PRESETS.map((p) => p.offsetMs);
    expect([...v].sort((a, b) => a - b)).toEqual(v);
  });
});
