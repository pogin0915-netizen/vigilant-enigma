import { describe, expect, it } from "vitest";
import { DebugLog, redact } from "../src/core/diag/log";
import type { Track } from "../src/core/providers/types";
import { UnifiedSearch, applyFilters, localProvider, notConnectedReason, relevance, unavailableProvider, type SearchProvider } from "../src/core/search/unified";

const tr = (id: string, title: string, artist: string, album?: string, ms = 200000, provider: Track["provider"] = "local"): Track => ({ id: `${provider}:${id}`, provider, providerTrackId: id, title, artists: [artist], ...(album ? { album } : {}), durationMs: ms });
const lib = [tr("1", "Blue Moon", "Ana", "Night"), tr("2", "Moonlight", "Ben"), tr("3", "Red Sun", "Moon Band", undefined, 400000), tr("4", "Nothing", "Zed")];

describe("relevance", () => {
  it("ranks exact title above prefix above contains, and 0 for no match", () => {
    const exact = relevance(tr("a", "Moon", "x"), "moon");
    const prefix = relevance(tr("b", "Moonlight", "x"), "moon");
    const word = relevance(tr("c", "Blue Moon", "x"), "moon");
    const inside = relevance(tr("d", "Harmoonic", "x"), "moon");
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(0);
    expect(relevance(tr("e", "Zzz", "x"), "moon")).toBe(0);
    expect(relevance(tr("e", "Zzz", "x"), "  ")).toBe(0);
  });
  it("ignores accents and case, and matches multi-word queries across fields", () => {
    expect(relevance(tr("a", "Café", "x"), "CAFE")).toBeGreaterThan(0);
    expect(relevance(tr("b", "Night", "Ana"), "ana night")).toBeGreaterThan(0);
  });
});

describe("filters", () => {
  it("filters by artist, album and duration", () => {
    expect(applyFilters(lib, { artist: "ana" }).map((t) => t.title)).toEqual(["Blue Moon"]);
    expect(applyFilters(lib, { album: "night" })).toHaveLength(1);
    expect(applyFilters(lib, { minDurationMs: 300000 }).map((t) => t.title)).toEqual(["Red Sun"]);
    expect(applyFilters(lib, { maxDurationMs: 250000 })).toHaveLength(3);
  });
});

describe("UnifiedSearch", () => {
  const make = (extra: SearchProvider[] = [], opts = {}) => new UnifiedSearch([localProvider(() => lib), ...extra], opts);

  it("searches local, ranks results, and lists unavailable sources with reasons", async () => {
    const s = make([unavailableProvider("spotify", "Spotify", notConnectedReason("spotify")), unavailableProvider("youtube", "YouTube Music", notConnectedReason("youtube"))]);
    const out = await s.run("moon");
    expect(out.merged.map((t) => t.title)).toEqual(["Moonlight", "Blue Moon", "Red Sun"]);
    const sp = out.results.find((r) => r.id === "spotify");
    expect(sp?.state).toBe("unavailable");
    expect(sp?.message).toMatch(/client ID/);
    expect(out.results.find((r) => r.id === "youtube")?.message).toMatch(/No YouTube integration/);
    expect(out.results.find((r) => r.id === "local")?.state).toBe("ok");
  });

  it("isolates a failing source", async () => {
    const bad: SearchProvider = { id: "soundcloud", name: "SC", status: () => ({ available: true }), search: () => Promise.reject(new Error("boom")) };
    const out = await make([bad]).run("moon");
    expect(out.results.find((r) => r.id === "soundcloud")).toMatchObject({ state: "error", message: "boom" });
    expect(out.merged.length).toBe(3);
  });

  it("times out a slow source", async () => {
    const slow: SearchProvider = { id: "soundcloud", name: "SC", status: () => ({ available: true }), search: () => new Promise(() => undefined) };
    const out = await make([slow], { timeoutMs: 20 }).run("moon");
    expect(out.results.find((r) => r.id === "soundcloud")?.message).toBe("took too long");
    expect(out.merged.length).toBe(3);
  });

  it("caches complete answers for the TTL but never caches an error", async () => {
    let calls = 0;
    let now = 1000;
    let fail = true;
    const flaky: SearchProvider = { id: "soundcloud", name: "SC", status: () => ({ available: true }), search: () => (calls++, fail ? Promise.reject(new Error("x")) : Promise.resolve([])) };
    const s = make([flaky], { cacheTtlMs: 100, now: () => now });
    await s.run("moon");
    await s.run("moon");
    expect(calls).toBe(2);
    expect(s.cacheSize()).toBe(0);
    fail = false;
    await s.run("moon");
    const again = await s.run("moon");
    expect(calls).toBe(3);
    expect(again.fromCache).toBe(true);
    now += 500;
    const after = await s.run("moon");
    expect(after.fromCache).toBe(false);
    expect(calls).toBe(4);
  });

  it("bounds the cache", async () => {
    const s = make([], { cacheMax: 2 });
    for (const q of ["a", "b", "c", "d"]) await s.run(q);
    expect(s.cacheSize()).toBe(2);
  });

  it("applies source and field filters without refetching", async () => {
    const s = make([unavailableProvider("spotify", "Spotify", "no")]);
    const a = await s.run("moon", { artist: "ben" });
    expect(a.merged.map((t) => t.title)).toEqual(["Moonlight"]);
    const b = await s.run("moon", { providers: ["spotify"] });
    expect(b.merged).toEqual([]);
    expect(b.results.find((r) => r.id === "local")?.state).toBe("skipped");
  });

  it("keeps a deduplicated, bounded history that can be cleared and restored", async () => {
    const s = make([], { historyMax: 3 });
    for (const q of ["one", "two", "One", "three", "four"]) await s.run(q);
    expect(s.history()).toEqual(["four", "three", "One"]);
    await s.run("   ");
    expect(s.history()).toHaveLength(3);
    await s.run("quiet", {}, undefined, { recordHistory: false });
    expect(s.history()[0]).toBe("four");
    s.clearHistory();
    expect(s.history()).toEqual([]);
    s.restoreHistory(["x", 5 as unknown as string, "y"]);
    expect(s.history()).toEqual(["x", "y"]);
  });

  it("does not search for an empty query", async () => {
    const out = await make().run("  ");
    expect(out.results).toEqual([]);
  });
});

describe("debug log", () => {
  it("keeps only the newest lines and honours the level", () => {
    const l = new DebugLog(3, "info", () => 0);
    l.debug("t", "hidden");
    for (let i = 0; i < 5; i++) l.info("t", `m${i}`);
    expect(l.all().map((x) => x.message)).toEqual(["m2", "m3", "m4"]);
    l.setMinLevel("debug");
    l.debug("t", "now");
    expect(l.all().at(-1)?.message).toBe("now");
  });
  it("redacts secrets before storing", () => {
    expect(redact("Authorization: Bearer abcdef123456")).toContain("[hidden]");
    expect(redact("Authorization: Bearer abcdef123456")).not.toContain("abcdef123456");
    expect(redact("https://x/y?access_token=SECRETVALUE&a=1")).toBe("https://x/y?access_token=[hidden]&a=1");
    expect(redact('{"client_secret":"topsecret99"}')).not.toContain("topsecret99");
    expect(redact("plain message about a song")).toBe("plain message about a song");
  });
  it("notifies subscribers, clears, and exports text", () => {
    const l = new DebugLog(10, "info", () => 0);
    let n = 0;
    const off = l.subscribe(() => n++);
    l.warn("a", "hello");
    expect(n).toBe(1);
    expect(l.toText()).toBe("1970-01-01T00:00:00.000Z WARN  [a] hello");
    l.clear();
    expect(l.all()).toHaveLength(0);
    off();
    l.warn("a", "x");
    expect(n).toBe(2);
  });
  it("truncates long messages", () => {
    const l = new DebugLog(5, "info", () => 0);
    l.info("t", "x".repeat(2000));
    expect(l.all()[0]?.message).toHaveLength(500);
  });
});
