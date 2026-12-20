import { describe, expect, it } from "vitest";
import { BUILT_IN_THEMES, checkContrast, contrastRatio, derivePalette, exportTheme, importTheme, isDarkTheme, newThemeId, normalizeHex, sanitizeTheme, type AppTheme } from "../src/core/theme/appTheme";

const mid = BUILT_IN_THEMES[0] as AppTheme;

describe("hex handling", () => {
  it("normalizes valid values and rejects the rest", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" #A1B2C3 ")).toBe("#a1b2c3");
    for (const bad of ["red", "#12", "#12345", "#gggggg", "", 5, null, undefined, "#1234567"]) expect(normalizeHex(bad)).toBeUndefined();
  });
});

describe("contrast", () => {
  it("matches known WCAG values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(contrastRatio("#123456", "#123456")).toBeCloseTo(1, 5);
  });
  it("built-in themes are all readable", () => {
    for (const t of BUILT_IN_THEMES) expect(checkContrast(t), t.name).toEqual([]);
  });
  it("flags unreadable themes", () => {
    const bad: AppTheme = { ...mid, colors: { ...mid.colors, text: "#222222" } };
    const w = checkContrast(bad);
    expect(w.length).toBeGreaterThan(0);
    expect(w[0]?.what).toMatch(/Text/);
  });
  it("tells dark from light", () => {
    expect(isDarkTheme(mid)).toBe(true);
    expect(isDarkTheme(BUILT_IN_THEMES.find((t) => t.id === "paper") as AppTheme)).toBe(false);
  });
});

describe("palette", () => {
  it("derives every color the app uses", () => {
    const p = derivePalette(mid);
    expect(Object.keys(p).sort()).toEqual(["accent", "accentSoft", "bg", "border", "danger", "surface", "surfaceStrong", "text", "textDim", "textFaint", "warn"]);
    expect(p.accentSoft).toBe("rgba(143,176,255,0.16)");
    expect(p.text).toBe(mid.colors.text);
  });
});

describe("sanitize, ids, import and export", () => {
  it("repairs garbage", () => {
    const t = sanitizeTheme({ id: "Bad Id!", name: "  ", colors: { bg: "nope", text: "#fff" }, radius: "huge", constellationColor: 3 });
    expect(t.id).toBe(mid.id);
    expect(t.name).toBe(mid.name);
    expect(t.colors.bg).toBe(mid.colors.bg);
    expect(t.colors.text).toBe("#ffffff");
    expect(t.radius).toBe("normal");
    expect(sanitizeTheme("x")).toEqual(mid);
  });
  it("truncates long names", () => {
    expect(sanitizeTheme({ name: "x".repeat(500) }).name).toHaveLength(40);
  });
  it("makes unique ids", () => {
    expect(newThemeId("My Theme!", [])).toBe("my-theme");
    expect(newThemeId("My Theme!", ["my-theme"])).toBe("my-theme-2");
    expect(newThemeId("%%%", [])).toBe("theme");
  });
  it("round-trips and never reuses a built-in id", () => {
    const t = sanitizeTheme({ ...mid, id: "midnight", name: "Midnight" });
    const r = importTheme(exportTheme(t));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.theme.id).not.toBe("midnight");
      expect(r.theme.colors).toEqual(t.colors);
    }
  });
  it("rejects bad input", () => {
    expect(importTheme("nope").ok).toBe(false);
    expect(importTheme('{"a":1}').ok).toBe(false);
    expect(importTheme("x".repeat(30_000)).ok).toBe(false);
    expect(importTheme('{"sonoraTheme":"x"}').ok).toBe(false);
  });
  it("ignores prototype tricks", () => {
    const r = importTheme('{"sonoraTheme":{"__proto__":{"polluted":1},"name":"A","colors":{"bg":"#101010"}}}');
    expect(r.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
