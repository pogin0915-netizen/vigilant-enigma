import { describe, expect, it } from "vitest";
import { growthFontSize } from "../src/core/constellation/growth";
import { DEFAULT_CONSTELLATION, DEFAULT_PERF, sanitizeConstellation, sanitizePerf } from "../src/core/settings/constellation";
import { parseLibrary } from "../src/app/library";
import { sanitizeSettings } from "../src/app/settings";

describe("shared constellation settings", () => {
  it("returns the defaults for anything that is not an object", () => {
    expect(sanitizeConstellation(undefined)).toEqual(DEFAULT_CONSTELLATION);
    expect(sanitizeConstellation("x")).toEqual(DEFAULT_CONSTELLATION);
  });
  it("keeps good values, clamps numbers and drops wrong types", () => {
    const c = sanitizeConstellation({ layout: "galaxy", density: "dense", color: "#ff0000", glow: 99, fontScale: -4, animationSpeed: "fast", starfield: "yes", edgeStyle: "glow", borderIntensity: 5, borderWidth: 0 });
    expect(c.layout).toBe("galaxy");
    expect(c.density).toBe("dense");
    expect(c.color).toBe("#ff0000");
    expect(c.glow).toBe(2);
    expect(c.fontScale).toBe(0.6);
    expect(c.animationSpeed).toBe(DEFAULT_CONSTELLATION.animationSpeed);
    expect(c.starfield).toBe(DEFAULT_CONSTELLATION.starfield);
    expect(c.edgeStyle).toBe("glow");
    expect(c.borderIntensity).toBe(1);
    expect(c.borderWidth).toBe(1);
  });
  it("rejects an unknown layout and a color that is not #rrggbb", () => {
    const c = sanitizeConstellation({ layout: "spiral", color: "red" });
    expect(c.layout).toBe(DEFAULT_CONSTELLATION.layout);
    expect(c.color).toBe(DEFAULT_CONSTELLATION.color);
  });
  it("is stable: sanitizing a sanitized value changes nothing", () => {
    const once = sanitizeConstellation({ glow: 1.3, borderTail: 0.5 });
    expect(sanitizeConstellation(once)).toEqual(once);
  });
  it("sanitizes performance settings", () => {
    expect(sanitizePerf({ profile: "quality", targetFps: 144, overlay: true })).toEqual({ profile: "quality", targetFps: 144, overlay: true });
    expect(sanitizePerf({ profile: "x", targetFps: 999, overlay: 1 })).toEqual(DEFAULT_PERF);
  });
});

describe("growth font size cap", () => {
  it("keeps the phone limit by default and allows more when asked", () => {
    expect(growthFontSize(1920, 1080, undefined, 1)).toBe(20);
    expect(growthFontSize(1920, 1080, undefined, 1.35, 40)).toBeGreaterThan(20);
    expect(growthFontSize(360, 700, undefined, 1)).toBeLessThan(20);
  });
});

describe("desktop settings", () => {
  it("accepts good values and ignores bad ones", () => {
    const s = sanitizeSettings({ volume: 5, themeId: "dusk", lrclibUrl: "https://example.org/api/", lyricsView: "lines", timingOffsets: { a: 99999, b: "x" }, reducedMotion: "no" });
    expect(s?.volume).toBe(1);
    expect(s?.themeId).toBe("dusk");
    expect(s?.lrclibUrl).toBe("https://example.org/api");
    expect(s?.lyricsView).toBe("lines");
    expect(s?.timingOffsets).toEqual({ a: 15000 });
    expect(s?.reducedMotion).toBeUndefined();
  });
  it("refuses a lyrics server that is not https, and unknown themes", () => {
    const s = sanitizeSettings({ lrclibUrl: "http://example.org", themeId: "nope" });
    expect(s?.lrclibUrl).toBeUndefined();
    expect(s?.themeId).toBeUndefined();
    expect(sanitizeSettings(null)).toBeUndefined();
    expect(sanitizeSettings({ youtubeMusic: true })?.youtubeMusic).toBe(true);
    expect(sanitizeSettings({ youtubeMusic: "yes" })?.youtubeMusic).toBeUndefined();
  });
});

describe("library from the desktop shell", () => {
  it("turns shell tracks into local tracks and skips malformed ones", () => {
    const lib = parseLibrary({
      folders: ["C:\\Music", 4],
      scannedAt: 5,
      tracks: [
        { id: "abc", title: "Song", artists: ["A", 1], album: "Al", durationMs: 1000, uri: "sonora-media://t/abc" },
        { id: "bad", title: "No uri", durationMs: 1000 },
        null,
      ],
    });
    expect(lib?.folders).toEqual(["C:\\Music"]);
    expect(lib?.tracks).toHaveLength(1);
    expect(lib?.tracks[0]).toMatchObject({ id: "local:abc", provider: "local", providerTrackId: "abc", title: "Song", artists: ["A"], album: "Al", uri: "sonora-media://t/abc" });
    expect(parseLibrary(5)).toBeUndefined();
  });
});
