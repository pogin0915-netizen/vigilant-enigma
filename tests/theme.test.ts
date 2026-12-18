import { describe, expect, it } from "vitest";
import { exportTheme, importTheme, sanitizeFields, THEME_DEFAULTS } from "../src/core/theme/theme";

describe("theme import/export", () => {
  it("round-trips", () => {
    const f = { ...THEME_DEFAULTS, color: "#ff00aa", bg: "#101020", bgTo: "#000010", glow: 1.5 };
    const r = importTheme(exportTheme("Neon night", f));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.theme.name).toBe("Neon night");
      expect(r.theme.fields).toEqual(f);
    }
  });
  it("clamps numbers and rejects bad colors", () => {
    const f = sanitizeFields({ color: "red", bg: "#12345", glow: 99, fontScale: -4, animationSpeed: NaN, pastFadeMs: 5 });
    expect(f.color).toBe(THEME_DEFAULTS.color);
    expect(f.bg).toBe(THEME_DEFAULTS.bg);
    expect(f.glow).toBe(2);
    expect(f.fontScale).toBe(0.6);
    expect(f.animationSpeed).toBe(THEME_DEFAULTS.animationSpeed);
    expect(f.pastFadeMs).toBe(100);
  });
  it("flat background when only bg is given", () => {
    expect(sanitizeFields({ bg: "#202020" }).bgTo).toBe("#202020");
  });
  it("drops unknown fields and survives hostile input", () => {
    const f = sanitizeFields({ color: "#aabbcc", evil: "x", __proto__: { polluted: true } });
    expect(Object.keys(f).sort()).toEqual(Object.keys(THEME_DEFAULTS).sort());
    expect(importTheme("not json").ok).toBe(false);
    expect(importTheme("{}").ok).toBe(false);
    expect(importTheme("null").ok).toBe(false);
    expect(importTheme("x".repeat(30000)).ok).toBe(false);
  });
  it("refuses themes from a newer version and truncates long names", () => {
    expect(importTheme(JSON.stringify({ sonoraTheme: { version: 99, name: "a", fields: {} } })).ok).toBe(false);
    const r = importTheme(JSON.stringify({ sonoraTheme: { name: "n".repeat(200), fields: {} } }));
    expect(r.ok && r.theme.name.length).toBe(40);
  });
});
