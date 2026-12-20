import { describe, expect, it } from "vitest";
import { CONNECTION_FIELDS, fieldById, mask, validateField } from "../src/core/connections/fields";

describe("validateField", () => {
  it("treats empty as remove", () => {
    expect(validateField("url", "   ")).toEqual({ ok: true, value: "" });
  });
  it("accepts and normalizes https addresses", () => {
    expect(validateField("url", " https://lyrics.example.com/api/ ")).toEqual({ ok: true, value: "https://lyrics.example.com/api" });
    expect(validateField("url", "https://example.com")).toEqual({ ok: true, value: "https://example.com" });
  });
  it("rejects unsafe or malformed addresses", () => {
    for (const bad of ["http://example.com", "example.com", "ftp://x.com", "https://user:pw@x.com", "https://x.com/a?key=1", "https://x.com/#a", "javascript:alert(1)", "https://x .com"]) {
      expect(validateField("url", bad).ok, bad).toBe(false);
    }
  });
  it("checks ids and keys", () => {
    expect(validateField("clientId", "abcd1234efgh").ok).toBe(true);
    expect(validateField("clientId", "short").ok).toBe(false);
    expect(validateField("apiKey", "AIza-SyA_1234567890abcd").ok).toBe(true);
    expect(validateField("apiKey", "tooshort").ok).toBe(false);
    expect(validateField("apiKey", "has space in it 12345678").ok).toBe(false);
    expect(validateField("clientId", "abc$def!ghij").ok).toBe(false);
    expect(validateField("apiKey", "x".repeat(400)).ok).toBe(false);
  });
});

describe("mask", () => {
  it("never shows a whole value", () => {
    expect(mask("")).toBe("");
    expect(mask("abcdefgh")).toBe("••••");
    const m = mask("abcdef1234567890");
    expect(m).toBe("abc••••••90");
    expect(m).not.toContain("1234");
  });
});

describe("field table", () => {
  it("has unique ids, never offers a secret field, and only claims use where it is built", () => {
    const ids = CONNECTION_FIELDS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of CONNECTION_FIELDS) expect(f.label.toLowerCase()).not.toContain("secret");
    expect(CONNECTION_FIELDS.filter((f) => f.usage === "used").map((f) => f.id)).toEqual(["lrclib-url"]);
    expect(fieldById("spotify-client-id")?.usageNote).toMatch(/not built/);
    expect(fieldById("nope")).toBeUndefined();
  });
});

import { LrclibProvider } from "../src/core/lyrics/providers/lrclib";

describe("LRCLIB server address", () => {
  const run = async (custom?: string) => {
    const urls: string[] = [];
    const p = new LrclibProvider(
      (url) => {
        urls.push(url);
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) });
      },
      undefined,
      () => custom,
    );
    await p.search({ title: "a", artist: "b", durationMs: 200000 });
    return urls;
  };
  it("uses the public server by default and a custom one when set", async () => {
    expect((await run()).every((u) => u.startsWith("https://lrclib.net/api/"))).toBe(true);
    const custom = await run("https://lyrics.example.com/api");
    expect(custom.length).toBeGreaterThan(0);
    expect(custom.every((u) => u.startsWith("https://lyrics.example.com/api/"))).toBe(true);
  });
});
