/*
 * Tests for the Windows side of YouTube Music: the main-process service and the sonora-yt:// stream server.
 * Responses from YouTube are SYNTHETIC (the build sandbox cannot reach YouTube) and Electron itself could not be
 * launched here, so the Electron glue (protocol registration, IPC) is not covered; the logic it calls is.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { describe, expect, it } from "vitest";
import { InnertubeError, type FetchResponse, type ResolvedStream } from "../src/core/innertube";
import { isPlayable } from "../src/core/providers/normalize";
import { clampRange, createYtService, localeFromTag, parseYtStreamUrl, serveYtStream, STREAM_CHUNK_BYTES } from "../electron/ytmusic";
import type { Track } from "../src/core/providers/types";

const ID = "dQw4w9WgXcQ";
const stream = (over: Partial<ResolvedStream> = {}): ResolvedStream => ({ url: "https://rr1---sn-x.googlevideo.com/videoplayback?a=1", headers: { "User-Agent": "UA-IOS" }, mimeType: "audio/webm", itag: 251, bitrate: 1, expiresAt: 9e12, durationMs: 212_000, client: "IOS", ...over });

describe("sonora-yt address", () => {
  it("accepts only sonora-yt://s/<video id>", () => {
    expect(parseYtStreamUrl(`sonora-yt://s/${ID}`)).toBe(ID);
    for (const bad of [`sonora-yt://x/${ID}`, `sonora-yt://s/${ID}?a=1`, `sonora-yt://s/${ID}#x`, "sonora-yt://s/short", "sonora-yt://s/../etc/passwd", `https://s/${ID}`, "nonsense", `sonora-yt://s/${ID}/extra`]) expect(parseYtStreamUrl(bad)).toBeUndefined();
  });
  it("keeps the case of the id", () => {
    expect(parseYtStreamUrl("sonora-yt://s/AbCdEfGhIjK")).toBe("AbCdEfGhIjK");
  });
});

describe("range clamping", () => {
  it("shortens open and long ranges to one piece and leaves other shapes alone", () => {
    expect(clampRange(null)).toBeUndefined();
    expect(clampRange("bytes=0-")).toBe(`bytes=0-${STREAM_CHUNK_BYTES - 1}`);
    expect(clampRange("bytes=1000-")).toBe(`bytes=1000-${1000 + STREAM_CHUNK_BYTES - 1}`);
    expect(clampRange("bytes=10-20")).toBe("bytes=10-20");
    expect(clampRange("bytes=0-99999999999")).toBe(`bytes=0-${STREAM_CHUNK_BYTES - 1}`);
    expect(clampRange("bytes=-500")).toBe("bytes=-500");
    expect(clampRange("bytes=0-1,5-9")).toBe("bytes=0-1,5-9");
  });
});

describe("locale", () => {
  it("reads language and region from a tag", () => {
    expect(localeFromTag("en-US")).toEqual({ hl: "en", gl: "US" });
    expect(localeFromTag("fil-PH")).toEqual({ hl: "fil", gl: "PH" });
    expect(localeFromTag("zh-Hant-TW")).toEqual({ hl: "zh", gl: "TW" });
    expect(localeFromTag("en")).toBeUndefined();
  });
});

describe("serveYtStream", () => {
  function setup(upstream: (url: string, init: { headers: Record<string, string> }, n: number) => Response, resolve?: (fresh: boolean) => Promise<ResolvedStream>) {
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const gets: { fresh: boolean }[] = [];
    const deps = {
      streams: { get: async (_id: string, o?: { fresh?: boolean }) => (gets.push({ fresh: o?.fresh === true }), resolve ? resolve(o?.fresh === true) : stream({ url: o?.fresh ? "https://rr2---sn-y.googlevideo.com/new" : "https://rr1---sn-x.googlevideo.com/old" })) },
      fetch: async (url: string, init: { headers: Record<string, string> }) => (calls.push({ url, headers: init.headers }), upstream(url, init, calls.length)),
    };
    return { deps, calls, gets };
  }
  const partial = (body = "abc") => new Response(body, { status: 206, headers: { "content-type": "audio/webm", "content-length": String(body.length), "content-range": `bytes 0-${body.length - 1}/1000` } });

  it("plays: forwards one range piece with YouTube's headers, no cookies, and relays the 206 answer", async () => {
    const s = setup(() => partial());
    const r = await serveYtStream(`sonora-yt://s/${ID}`, "bytes=0-", s.deps);
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 0-2/1000");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(r.headers.get("content-type")).toBe("audio/webm");
    expect(await r.text()).toBe("abc");
    expect(s.calls[0]!.headers).toMatchObject({ "User-Agent": "UA-IOS", Range: `bytes=0-${STREAM_CHUNK_BYTES - 1}` });
    expect(Object.keys(s.calls[0]!.headers).map((k) => k.toLowerCase())).not.toContain("cookie");
  });
  it("seeks: asks for the requested position", async () => {
    const s = setup(() => partial());
    await serveYtStream(`sonora-yt://s/${ID}`, "bytes=5000000-", s.deps);
    expect(s.calls[0]!.headers.Range).toBe(`bytes=5000000-${5000000 + STREAM_CHUNK_BYTES - 1}`);
  });
  it("asks YouTube again once when the address was revoked, then plays", async () => {
    const s = setup((url) => (url.endsWith("/old") ? new Response("no", { status: 403 }) : partial()));
    const r = await serveYtStream(`sonora-yt://s/${ID}`, "bytes=0-", s.deps);
    expect(r.status).toBe(206);
    expect(s.gets).toEqual([{ fresh: false }, { fresh: true }]);
    expect(s.calls.map((c) => c.url)).toEqual(["https://rr1---sn-x.googlevideo.com/old", "https://rr2---sn-y.googlevideo.com/new"]);
  });
  it("gives up after that and does not loop", async () => {
    const s = setup(() => new Response("no", { status: 403 }));
    const r = await serveYtStream(`sonora-yt://s/${ID}`, "bytes=0-", s.deps);
    expect(r.status).toBe(502);
    expect(s.calls).toHaveLength(2);
  });
  it("reports YouTube's reason when no stream can be had, and never calls the network", async () => {
    const s = setup(() => partial(), async () => { throw new InnertubeError("unplayable", "This video is private"); });
    const r = await serveYtStream(`sonora-yt://s/${ID}`, null, s.deps);
    expect(r.status).toBe(502);
    expect(await r.text()).toContain("private");
    expect(s.calls).toHaveLength(0);
  });
  it("refuses addresses that are not a video id", async () => {
    const s = setup(() => partial());
    expect((await serveYtStream("sonora-yt://s/not-an-id", null, s.deps)).status).toBe(404);
    expect(s.calls).toHaveLength(0);
  });
  it("tells the player about a range that is out of bounds", async () => {
    const s = setup(() => new Response("", { status: 416 }));
    expect((await serveYtStream(`sonora-yt://s/${ID}`, "bytes=9999999999-", s.deps)).status).toBe(416);
  });
  it("answers 502 instead of throwing when the network is down", async () => {
    const s = setup(() => { throw new TypeError("fetch failed"); });
    expect((await serveYtStream(`sonora-yt://s/${ID}`, "bytes=0-", s.deps)).status).toBe(502);
  });
});

describe("createYtService (fake fetch, synthetic fixtures)", () => {
  const ok = (json: unknown): FetchResponse => ({ ok: true, status: 200, text: async () => (typeof json === "string" ? json : JSON.stringify(json)) });
  const search = { contents: { tabbedSearchResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ musicShelfRenderer: { contents: [{ musicResponsiveListItemRenderer: { playlistItemData: { videoId: ID }, flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: "Never Gonna" }] } } }, { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: "Rick" }, { text: " • " }, { text: "3:33" }] } } }] } }] } }] } } } }] } } };
  const player = { playabilityStatus: { status: "OK" }, videoDetails: { videoId: ID, lengthSeconds: "213" }, streamingData: { expiresInSeconds: "21000", adaptiveFormats: [{ itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 130000, url: "https://rr1---sn-x.googlevideo.com/videoplayback?x=1", approxDurationMs: "213000" }] } };
  const mk = () => createYtService({ fetch: async (url, init) => (init.method === "GET" ? ok("<html></html>") : url.includes("/search") ? ok(search) : url.includes("/player") ? ok(player) : ok({})), locale: { hl: "en", gl: "US" } });

  it("searches and returns plain song objects", async () => {
    const r = await mk().search("rick");
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.songs[0]).toMatchObject({ id: ID, title: "Never Gonna", artists: [{ name: "Rick" }], durationSec: 213 });
  });
  it("prepares a stream and reports the length, and rejects a bad id", async () => {
    const svc = mk();
    expect(await svc.prepare(ID)).toMatchObject({ ok: true, durationMs: 213_000 });
    expect(await svc.prepare("bad id")).toMatchObject({ ok: false });
  });
  it("turns failures into readable messages, not exceptions", async () => {
    const svc = createYtService({ fetch: async (_u, init) => (init.method === "GET" ? ok("x") : { ok: false, status: 403, text: async () => "" }) });
    const r = await svc.search("rick");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/blocking|refused|rate/i);
    const p = await svc.prepare(ID);
    expect(p.ok).toBe(false);
  });
});

describe("desktop playability", () => {
  const t = (over: Partial<Track>): Track => ({ id: "ytmusic:x", provider: "ytmusic", providerTrackId: ID, title: "t", artists: ["a"], durationMs: 0, ...over });
  it("treats a YouTube Music song as playable only once it has its sonora-yt address", () => {
    expect(isPlayable(t({}))).toBe(false);
    expect(isPlayable(t({ uri: `sonora-yt://s/${ID}` }))).toBe(true);
    expect(isPlayable(t({ provider: "youtube", uri: "x" }))).toBe(false);
  });
});
