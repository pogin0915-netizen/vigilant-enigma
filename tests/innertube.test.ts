/*
 * Tests for the YouTube Music (Innertube) client, parsers and Sonora adapter.
 *
 * IMPORTANT: every response below is a SYNTHETIC fixture. It follows the JSON structure that the InnerTune Kotlin
 * models (SearchPage.kt, AlbumPage.kt, PlayerResponse.kt, ...) read, but it was written by hand, not recorded from
 * YouTube: the build sandbox cannot reach music.youtube.com. These tests prove the code handles that structure,
 * the errors, the cache, cancellation and timeouts. They do NOT prove that YouTube still answers this way today.
 *
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { describe, expect, it } from "vitest";
import { Innertube, InnertubeError, chooseAudioFormat, isTrustedStreamUrl, parsePlayerResponse, type FetchLike, type FetchResponse } from "../src/core/innertube";
import { parseAlbumHeader, parseAlbumSongs, parseSearchPage, parseSuggestions, parseTime } from "../src/core/innertube/parse";
import { parseSession } from "../src/core/innertube/session";
import { songToTrack, withStream, youtubeMusicProvider } from "../src/core/providers/ytmusic";
import { UnifiedSearch, type SearchProvider } from "../src/core/search/unified";
import { getCapabilities } from "../src/core/providers/capabilities";
import type { Track } from "../src/core/providers/types";

// ---- synthetic fixture builders -------------------------------------------------------------------------

const run = (text: string, browseId?: string, pageType?: string) => ({
  text,
  ...(browseId ? { navigationEndpoint: { browseEndpoint: { browseId, ...(pageType ? { browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } : {}) } } } : {}),
});
const thumb = (url: string) => ({ musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: "https://small.example/s.jpg" }, { url }] } } });

function songRow(o: { id: string; title: string; artists: string[]; album?: string; time?: string; explicit?: boolean; art?: string }) {
  const artistRuns = o.artists.flatMap((a, i) => (i === 0 ? [run(a, `UC_${a}`)] : [run(" & "), run(a, `UC_${a}`)]));
  const second = [...artistRuns];
  if (o.album) second.push(run(" • "), run(o.album, "MPREb_" + o.album.replace(/\W/g, "")));
  if (o.time) second.push(run(" • "), run(o.time));
  return {
    musicResponsiveListItemRenderer: {
      playlistItemData: { videoId: o.id },
      thumbnail: thumb(o.art ?? "https://art.example/" + o.id + ".jpg"),
      badges: o.explicit ? [{ musicInlineBadgeRenderer: { icon: { iconType: "MUSIC_EXPLICIT_BADGE" } } }] : [],
      flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run(o.title)] } } }, { musicResponsiveListItemFlexColumnRenderer: { text: { runs: second } } }],
    },
  };
}
const artistRow = (id: string, name: string) => ({
  musicResponsiveListItemRenderer: {
    navigationEndpoint: { browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: "MUSIC_PAGE_TYPE_ARTIST" } } } },
    flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run(name)] } } }, { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("Artist")] } } }],
  },
});
const albumRow = (id: string, title: string, artist: string, year: string) => ({
  musicResponsiveListItemRenderer: {
    navigationEndpoint: { browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: "MUSIC_PAGE_TYPE_ALBUM" } } } },
    overlay: { musicItemThumbnailOverlayRenderer: { content: { musicPlayButtonRenderer: { playNavigationEndpoint: { watchEndpoint: { playlistId: "OLAK5uy_fake" } } } } } },
    flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run(title)] } } }, { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("Album"), run(" • "), run(artist, "UC_x"), run(" • "), run(year)] } } }],
  },
});
const searchResponse = (rows: unknown[], continuation?: string) => ({
  contents: {
    tabbedSearchResultsRenderer: {
      tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ musicShelfRenderer: { contents: rows, ...(continuation ? { continuations: [{ nextContinuationData: { continuation } }] } : {}) } }] } } } }],
    },
  },
});

const goodAudio = (over: Record<string, unknown> = {}) => ({ itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 130_000, url: "https://rr1---sn-abc.googlevideo.com/videoplayback?x=1", approxDurationMs: "200000", loudnessDb: -1.5, ...over });
const playerResponse = (videoId: string, o: { status?: string; reason?: string; formats?: unknown[]; len?: string; expires?: string } = {}) => ({
  playabilityStatus: { status: o.status ?? "OK", ...(o.reason ? { reason: o.reason } : {}) },
  videoDetails: { videoId, lengthSeconds: o.len ?? "215" },
  streamingData: { expiresInSeconds: o.expires ?? "21540", adaptiveFormats: o.formats ?? [goodAudio(), { itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128_000, url: "https://rr1---sn-abc.googlevideo.com/videoplayback?x=2" }, { itag: 137, mimeType: 'video/mp4; codecs="avc1"', bitrate: 4_000_000, url: "https://rr1---sn-abc.googlevideo.com/videoplayback?x=3" }] },
});

const FAKE_PAGE = '<script>ytcfg.set({"INNERTUBE_API_KEY":"FAKE_TEST_KEY_0123456789","INNERTUBE_CLIENT_VERSION":"1.20991231.00.00","VISITOR_DATA":"CgtGYWtlVmlzaXRvcg%3D%3D"});</script>';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: Record<string, any> | undefined;
}
function fake(handler: (c: Call, n: number) => FetchResponse | Promise<FetchResponse>) {
  const calls: Call[] = [];
  const fetcher: FetchLike = async (url, init) => {
    const c: Call = { url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(c);
    return handler(c, calls.length);
  };
  return { fetcher, calls };
}
const ok = (json: unknown): FetchResponse => ({ ok: true, status: 200, text: async () => (typeof json === "string" ? json : JSON.stringify(json)) });
const status = (n: number): FetchResponse => ({ ok: false, status: n, text: async () => "" });
const route = (map: { page?: FetchResponse; search?: unknown; suggest?: unknown; browse?: (c: Call) => unknown; player?: (c: Call) => FetchResponse }) => (c: Call): FetchResponse => {
  if (c.method === "GET") return map.page ?? ok(FAKE_PAGE);
  if (c.url.includes("/search")) return ok(map.search ?? {});
  if (c.url.includes("get_search_suggestions")) return ok(map.suggest ?? {});
  if (c.url.includes("/browse")) return ok(map.browse?.(c) ?? {});
  if (c.url.includes("/player")) return map.player?.(c) ?? status(500);
  return status(404);
};

// ---- pure helpers -----------------------------------------------------------------------------------------

describe("parseTime", () => {
  it("reads m:ss and h:mm:ss, and rejects anything else", () => {
    expect(parseTime("3:45")).toBe(225);
    expect(parseTime("1:02:03")).toBe(3723);
    expect(parseTime("Song")).toBeUndefined();
    expect(parseTime("12")).toBeUndefined();
    expect(parseTime(undefined)).toBeUndefined();
  });
});

describe("parseSession", () => {
  it("reads the three web-client values and ignores malformed ones", () => {
    expect(parseSession(FAKE_PAGE)).toEqual({ apiKey: "FAKE_TEST_KEY_0123456789", clientVersion: "1.20991231.00.00", visitorData: "CgtGYWtlVmlzaXRvcg%3D%3D" });
    expect(parseSession('"INNERTUBE_API_KEY":"short"')).toEqual({});
    expect(parseSession("<html>nothing</html>")).toEqual({});
  });
});

// ---- result normalization ----------------------------------------------------------------------------------

describe("search parsing (synthetic fixtures)", () => {
  const page = parseSearchPage(
    searchResponse(
      [
        songRow({ id: "AAAAAAAAAAA", title: "Alpha", artists: ["Ann", "Bob"], album: "First Album", time: "3:45", explicit: true }),
        songRow({ id: "BBBBBBBBBBB", title: "Beta", artists: ["Cy"], time: "1:02:03" }),
        songRow({ id: "bad id", title: "Broken id", artists: ["Z"], time: "1:00" }),
        songRow({ id: "CCCCCCCCCCC", title: "Insecure art", artists: ["Z"], time: "2:00", art: "http://insecure.example/a.jpg" }),
        artistRow("UC_artist", "Some Artist"),
        albumRow("MPREb_album", "Some Album", "Ann", "2019"),
        { musicResponsiveListItemRenderer: {} },
        { somethingNew: true },
      ],
      "TOKEN123",
    ),
  );

  it("normalizes songs, albums and artists and skips rows it cannot read", () => {
    expect(page.items.map((i) => i.kind)).toEqual(["song", "song", "song", "artist", "album"]);
    expect(page.continuation).toBe("TOKEN123");
  });
  it("keeps multiple artists, album, explicit flag, duration and artwork of a song", () => {
    expect(page.items[0]).toMatchObject({ kind: "song", id: "AAAAAAAAAAA", title: "Alpha", artists: [{ name: "Ann" }, { name: "Bob" }], album: { name: "First Album" }, durationSec: 225, explicit: true, thumbnail: "https://art.example/AAAAAAAAAAA.jpg" });
    expect(page.items[1]).toMatchObject({ id: "BBBBBBBBBBB", durationSec: 3723, explicit: false });
    expect((page.items[1] as { album?: unknown }).album).toBeUndefined();
  });
  it("drops non-https artwork instead of loading it", () => {
    expect((page.items[2] as { thumbnail?: string }).thumbnail).toBeUndefined();
  });
  it("reads albums and artists", () => {
    expect(page.items[3]).toMatchObject({ kind: "artist", id: "UC_artist", name: "Some Artist" });
    expect(page.items[4]).toMatchObject({ kind: "album", browseId: "MPREb_album", title: "Some Album", year: 2019, playlistId: "OLAK5uy_fake" });
  });
  it("returns an empty page, never a throw, for unreadable answers", () => {
    expect(parseSearchPage(null).items).toEqual([]);
    expect(parseSearchPage({ contents: "x" }).items).toEqual([]);
    expect(parseSearchPage([]).items).toEqual([]);
  });
});

describe("suggestions parsing (synthetic fixture)", () => {
  it("reads query suggestions and recommended songs", () => {
    // In suggestions the second column starts with the item type ("Song • Dee"), unlike filtered search rows.
    const row = songRow({ id: "DDDDDDDDDDD", title: "Daisy", artists: ["Dee"] }).musicResponsiveListItemRenderer;
    const suggestedSong = { musicResponsiveListItemRenderer: { ...row, flexColumns: [row.flexColumns[0], { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("Song"), run(" • "), run("Dee", "UC_Dee")] } } }] } };
    const json = {
      contents: [
        { searchSuggestionsSectionRenderer: { contents: [{ searchSuggestionRenderer: { suggestion: { runs: [{ text: "dai" }, { text: "sy bell" }] } } }, { searchSuggestionRenderer: { suggestion: { runs: [{ text: "daft punk" }] } } }] } },
        { searchSuggestionsSectionRenderer: { contents: [suggestedSong] } },
      ],
    };
    const s = parseSuggestions(json);
    expect(s.queries).toEqual(["daisy bell", "daft punk"]);
    expect(s.items[0]).toMatchObject({ kind: "song", id: "DDDDDDDDDDD", title: "Daisy", artists: [{ name: "Dee" }] });
    expect(parseSuggestions({})).toEqual({ queries: [], items: [] });
  });
});

describe("album parsing (synthetic fixture)", () => {
  const header = {
    microformat: { microformatDataRenderer: { urlCanonical: "https://music.youtube.com/playlist?list=OLAK5uy_fake" } },
    contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ musicResponsiveHeaderRenderer: { title: { runs: [{ text: "Some Album" }] }, straplineTextOne: { runs: [run("Ann", "UC_a"), run(" & "), run("Bob", "UC_b")] }, subtitle: { runs: [{ text: "Album" }, { text: " • " }, { text: "2019" }] }, thumbnail: thumb("https://art.example/album.jpg") } }] } } } }] } },
  };
  it("reads the album header and its tracks, taking the album from the header", () => {
    const album = parseAlbumHeader(header, "MPREb_album");
    expect(album).toMatchObject({ title: "Some Album", playlistId: "OLAK5uy_fake", year: 2019, artists: [{ name: "Ann" }, { name: "Bob" }], thumbnail: "https://art.example/album.jpg" });
    const row = { musicResponsiveListItemRenderer: { playlistItemData: { videoId: "EEEEEEEEEEE" }, flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("Track One")] } } }, { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("Ann", "UC_a")] } } }], fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [run("2:30")] } } }] } };
    const songs = parseAlbumSongs({ contents: { twoColumnBrowseResultsRenderer: { secondaryContents: { sectionListRenderer: { contents: [{ musicPlaylistShelfRenderer: { contents: [row, { junk: 1 }] } }] } } } } }, album!);
    expect(songs.items).toHaveLength(1);
    expect(songs.items[0]).toMatchObject({ id: "EEEEEEEEEEE", title: "Track One", durationSec: 150, album: { name: "Some Album", id: "MPREb_album" }, thumbnail: "https://art.example/album.jpg" });
  });
  it("returns undefined for an unreadable header", () => {
    expect(parseAlbumHeader({}, "MPREb_album")).toBeUndefined();
  });
});

// ---- stream choice -----------------------------------------------------------------------------------------

describe("player response and format choice (synthetic fixtures)", () => {
  it("accepts only googlevideo https hosts", () => {
    expect(isTrustedStreamUrl("https://rr1---sn-abc.googlevideo.com/videoplayback?a=1")).toBe(true);
    expect(isTrustedStreamUrl("https://googlevideo.com/x")).toBe(true);
    expect(isTrustedStreamUrl("http://rr1.googlevideo.com/x")).toBe(false);
    expect(isTrustedStreamUrl("https://evil.example/googlevideo.com/x")).toBe(false);
    expect(isTrustedStreamUrl("https://googlevideo.com.evil.example/x")).toBe(false);
  });
  it("prefers opus/webm when the bitrate is close, highest bitrate otherwise, lowest for low quality", () => {
    const info = parsePlayerResponse(playerResponse("AAAAAAAAAAA"))!;
    expect(info.formats.map((f) => f.itag)).toEqual([251, 140]); // the video format is not audio
    expect(chooseAudioFormat(info.formats, "high")?.itag).toBe(251);
    // "low" takes the smallest bitrate (opus keeps its webm bonus, exactly as upstream scores it)
    const two = [goodAudio({ itag: 251, bitrate: 130_000 }), goodAudio({ itag: 249, bitrate: 50_000 })].map((f) => parsePlayerResponse(playerResponse("AAAAAAAAAAA", { formats: [f] }))!.formats[0]!);
    expect(chooseAudioFormat(two, "low")?.itag).toBe(249);
    const hq = parsePlayerResponse(playerResponse("AAAAAAAAAAA", { formats: [goodAudio({ bitrate: 100_000 }), { itag: 140, mimeType: "audio/mp4", bitrate: 200_000, url: "https://a.googlevideo.com/x" }] }))!;
    expect(chooseAudioFormat(hq.formats)?.itag).toBe(140);
  });
  it("ignores formats without a trusted direct URL", () => {
    const info = parsePlayerResponse(playerResponse("AAAAAAAAAAA", { formats: [goodAudio({ url: "https://evil.example/x" }), goodAudio({ url: undefined, signatureCipher: "s=abc&url=x" })] }))!;
    expect(info.formats[1]!.ciphered).toBe(true);
    expect(chooseAudioFormat(info.formats)).toBeUndefined();
  });
  it("returns undefined for something that is not a player response", () => {
    expect(parsePlayerResponse({})).toBeUndefined();
  });
});

// ---- the client --------------------------------------------------------------------------------------------

describe("Innertube client (fake fetch)", () => {
  const rows = searchResponse([songRow({ id: "AAAAAAAAAAA", title: "Alpha", artists: ["Ann"], time: "3:45" })]);

  it("searches songs and sends the page's key, version and visitor id, with no cookies or credentials", async () => {
    const { fetcher, calls } = fake(route({ search: rows }));
    const yt = new Innertube({ fetch: fetcher });
    const page = await yt.searchSongs("alpha");
    expect(page.items).toHaveLength(1);
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toContain("key=FAKE_TEST_KEY_0123456789");
    expect(post.body!.query).toBe("alpha");
    expect(post.body!.params).toBe("EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D");
    expect(post.body!.context.client).toMatchObject({ clientName: "WEB_REMIX", clientVersion: "1.20991231.00.00", visitorData: "CgtGYWtlVmlzaXRvcg%3D%3D", gl: "US", hl: "en" });
    for (const c of calls) {
      const names = Object.keys(c.headers).map((h) => h.toLowerCase());
      expect(names).not.toContain("cookie");
      expect(names).not.toContain("authorization");
      expect(names.some((h) => h.startsWith("x-goog-authuser"))).toBe(false);
    }
  });

  it("does not need the page: it still searches (without a key) when the page cannot be read", async () => {
    const { fetcher, calls } = fake(route({ page: status(500), search: rows }));
    const page = await new Innertube({ fetch: fetcher }).searchSongs("alpha");
    expect(page.items).toHaveLength(1);
    expect(calls.find((c) => c.method === "POST")!.url).not.toContain("key=");
  });

  it("caches a readable search, ignores case and spacing, and expires it", async () => {
    let t = 1_000;
    const { fetcher, calls } = fake(route({ search: rows }));
    const yt = new Innertube({ fetch: fetcher, now: () => t, searchCacheTtlMs: 60_000 });
    await yt.searchSongs("Alpha  Beta");
    await yt.searchSongs("alpha beta");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    t += 61_000;
    await yt.searchSongs("alpha beta");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(2);
  });

  it("does not cache an empty or unreadable result", async () => {
    const { fetcher, calls } = fake(route({ search: { nothing: true } }));
    const yt = new Innertube({ fetch: fetcher });
    expect((await yt.searchSongs("x")).items).toEqual([]);
    await yt.searchSongs("x");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(2);
  });

  it("keeps the cache bounded", async () => {
    const { fetcher, calls } = fake(route({ search: rows }));
    const yt = new Innertube({ fetch: fetcher, searchCacheMax: 2 });
    for (const q of ["a", "b", "c"]) await yt.searchSongs(q);
    await yt.searchSongs("a"); // evicted: fetched again
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(4);
  });

  it("returns nothing for a blank query without a request", async () => {
    const { fetcher, calls } = fake(route({}));
    const yt = new Innertube({ fetch: fetcher });
    expect((await yt.searchSongs("   ")).items).toEqual([]);
    expect(await yt.suggestions(" ")).toEqual({ queries: [], items: [] });
    expect(calls).toHaveLength(0);
  });

  it("reads suggestions", async () => {
    const json = { contents: [{ searchSuggestionsSectionRenderer: { contents: [{ searchSuggestionRenderer: { suggestion: { runs: [{ text: "hello" }] } } }] } }] };
    const { fetcher, calls } = fake(route({ suggest: json }));
    expect((await new Innertube({ fetch: fetcher }).suggestions("hel")).queries).toEqual(["hello"]);
    expect(calls.find((c) => c.url.includes("get_search_suggestions"))!.body!.input).toBe("hel");
  });

  it("maps failures to plain errors: 403, 500, bad JSON, no network", async () => {
    const kinds = async (h: (c: Call) => FetchResponse | Promise<FetchResponse>) => {
      const { fetcher } = fake((c) => (c.method === "GET" ? ok(FAKE_PAGE) : h(c)));
      return new Innertube({ fetch: fetcher }).searchSongs("q").then(
        () => "none",
        (e: unknown) => (e instanceof InnertubeError ? `${e.kind}:${e.status ?? ""}` : "other"),
      );
    };
    expect(await kinds(() => status(403))).toBe("http:403");
    expect(await kinds(() => status(500))).toBe("http:500");
    expect(await kinds(() => ok("<html>not json"))).toBe("parse:");
    expect(await kinds(() => Promise.reject(new TypeError("Network request failed")))).toBe("network:");
  });

  it("times out a request that never answers", async () => {
    const { fetcher } = fake((c) => (c.method === "GET" ? ok(FAKE_PAGE) : new Promise<FetchResponse>(() => undefined)));
    const yt = new Innertube({ fetch: (u, i) => new Promise((res, rej) => { void fetcher(u, i).then(res, rej); i.signal?.addEventListener("abort", () => rej(new Error("aborted"))); }), timeoutMs: 30 });
    await expect(yt.searchSongs("slow")).rejects.toMatchObject({ kind: "timeout" });
  });

  it("cancels an in-flight request when the caller aborts, and refuses one that was already cancelled", async () => {
    const mk = () => fake((c) => (c.method === "GET" ? ok(FAKE_PAGE) : new Promise<FetchResponse>(() => undefined)));
    const { fetcher } = mk();
    const wired: FetchLike = (u, i) => new Promise((res, rej) => { void fetcher(u, i).then(res, rej); i.signal?.addEventListener("abort", () => rej(new Error("aborted"))); });
    const ctl = new AbortController();
    const p = new Innertube({ fetch: wired }).searchSongs("q", { signal: ctl.signal });
    setTimeout(() => ctl.abort(), 20);
    await expect(p).rejects.toMatchObject({ kind: "aborted" });
    const done = new AbortController();
    done.abort();
    await expect(new Innertube({ fetch: wired }).searchSongs("q2", { signal: done.signal })).rejects.toMatchObject({ kind: "aborted" });
  });

  it("loads an album with its tracks and rejects ids that are not albums", async () => {
    const header = {
      microformat: { microformatDataRenderer: { urlCanonical: "https://music.youtube.com/playlist?list=OLAK5uy_fake" } },
      contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ musicResponsiveHeaderRenderer: { title: { runs: [{ text: "Some Album" }] } } }] } } } }] } },
    };
    const list = { contents: { twoColumnBrowseResultsRenderer: { secondaryContents: { sectionListRenderer: { contents: [{ musicPlaylistShelfRenderer: { contents: [{ musicResponsiveListItemRenderer: { playlistItemData: { videoId: "EEEEEEEEEEE" }, flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("T1")] } } }, { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run("Ann")] } } }] } }] } }] } } } } };
    const { fetcher, calls } = fake(route({ browse: (c) => (c.body!.browseId === "MPREb_album" ? header : c.body!.browseId === "VLOLAK5uy_fake" ? list : {}) }));
    const yt = new Innertube({ fetch: fetcher });
    const info = await yt.album("MPREb_album");
    expect(info.songs.map((s) => s.title)).toEqual(["T1"]);
    expect(calls.filter((c) => c.url.includes("/browse"))).toHaveLength(2);
    await expect(yt.album("not-an-album")).rejects.toMatchObject({ kind: "parse" });
  });
});

describe("stream resolution (fake fetch, synthetic fixtures)", () => {
  const ID = "AAAAAAAAAAA";
  it("returns a full-length stream with headers, duration and an expiry", async () => {
    const { fetcher, calls } = fake(route({ player: () => ok(playerResponse(ID)) }));
    const yt = new Innertube({ fetch: fetcher, now: () => 1_000_000 });
    const s = await yt.resolveStream(ID);
    expect(s).toMatchObject({ itag: 251, mimeType: "audio/webm", durationMs: 215_000, expiresAt: 1_000_000 + 21_540_000, client: "IOS" });
    expect(s.url).toMatch(/^https:\/\/[^/]+\.googlevideo\.com\//);
    expect(s.headers["User-Agent"]).toMatch(/com\.google\.ios\.youtubemusic|iPhone/);
    const post = calls.find((c) => c.url.includes("/player"))!;
    expect(post.body!.videoId).toBe(ID);
    expect(Object.keys(post.headers).map((h) => h.toLowerCase())).not.toContain("cookie");
  });
  it("falls back to the TV client when the first says the song is unplayable", async () => {
    const { fetcher, calls } = fake(route({ player: (c) => ok(c.body!.context.client.clientName === "IOS" ? playerResponse(ID, { status: "LOGIN_REQUIRED", reason: "Sign in" }) : playerResponse(ID)) }));
    const s = await new Innertube({ fetch: fetcher }).resolveStream(ID);
    expect(s.client).toBe("TVHTML5_SIMPLY_EMBEDDED_PLAYER");
    expect(calls.filter((c) => c.url.includes("/player")).map((c) => c.body!.context.client.clientName)).toEqual(["IOS", "TVHTML5_SIMPLY_EMBEDDED_PLAYER"]);
  });
  it("reports YouTube's own reason when no client can play the song, and never invents a stream", async () => {
    const { fetcher } = fake(route({ player: () => ok(playerResponse(ID, { status: "UNPLAYABLE", reason: "This video is not available in your country" })) }));
    await expect(new Innertube({ fetch: fetcher }).resolveStream(ID)).rejects.toMatchObject({ kind: "unplayable", message: "This video is not available in your country" });
  });
  it("says so when the only audio is protected by a cipher", async () => {
    const { fetcher } = fake(route({ player: () => ok(playerResponse(ID, { formats: [goodAudio({ url: undefined, signatureCipher: "s=x&url=y" })] })) }));
    await expect(new Innertube({ fetch: fetcher }).resolveStream(ID)).rejects.toMatchObject({ kind: "unsupported" });
  });
  it("rejects an answer for another video, an untrusted host and a malformed id", async () => {
    const { fetcher } = fake(route({ player: () => ok(playerResponse("ZZZZZZZZZZZ")) }));
    await expect(new Innertube({ fetch: fetcher }).resolveStream(ID)).rejects.toMatchObject({ kind: "unplayable" });
    const { fetcher: f2 } = fake(route({ player: () => ok(playerResponse(ID, { formats: [goodAudio({ url: "https://evil.example/a.webm" })] })) }));
    await expect(new Innertube({ fetch: f2 }).resolveStream(ID)).rejects.toMatchObject({ kind: "unplayable" });
    await expect(new Innertube({ fetch: f2 }).resolveStream("../etc/passwd")).rejects.toMatchObject({ kind: "unplayable" });
  });
  it("does not retry another client when the network is down, and surfaces http errors after both clients fail", async () => {
    const down = fake(route({ player: () => Promise.reject(new TypeError("offline")) as unknown as FetchResponse }));
    await expect(new Innertube({ fetch: down.fetcher }).resolveStream(ID)).rejects.toMatchObject({ kind: "network" });
    expect(down.calls.filter((c) => c.url.includes("/player"))).toHaveLength(1);
    const blocked = fake(route({ player: () => status(403) }));
    await expect(new Innertube({ fetch: blocked.fetcher }).resolveStream(ID)).rejects.toMatchObject({ kind: "http", status: 403 });
    expect(blocked.calls.filter((c) => c.url.includes("/player"))).toHaveLength(2);
  });
});

// ---- Sonora adapter and unified search ----------------------------------------------------------------------

describe("ytmusic track mapping", () => {
  const song = { kind: "song" as const, id: "AAAAAAAAAAA", title: "Alpha", artists: [{ name: "Ann" }, { name: "Bob" }], album: { name: "First", id: "MPREb_first" }, durationSec: 225, thumbnail: "https://art.example/a.jpg", explicit: true };
  it("maps a song to a track that is NOT playable until a stream is attached", () => {
    const t = songToTrack(song);
    expect(t).toMatchObject({ id: "ytmusic:AAAAAAAAAAA", provider: "ytmusic", providerTrackId: "AAAAAAAAAAA", title: "Alpha", artists: ["Ann", "Bob"], album: "First", durationMs: 225_000, artworkUrl: "https://art.example/a.jpg", externalUrl: "https://music.youtube.com/watch?v=AAAAAAAAAAA", explicit: true });
    expect(t.uri).toBeUndefined();
    expect(songToTrack({ ...song, durationSec: undefined }).durationMs).toBe(0);
  });
  it("attaches a resolved stream to a copy", () => {
    const t = songToTrack(song);
    const p = withStream(t, { url: "https://a.googlevideo.com/x", headers: { "User-Agent": "UA" }, mimeType: "audio/webm", itag: 251, bitrate: 1, expiresAt: 99, durationMs: 230_000, client: "IOS" });
    expect(p).toMatchObject({ uri: "https://a.googlevideo.com/x", uriHeaders: { "User-Agent": "UA" }, uriExpiresAt: 99, durationMs: 230_000 });
    expect(t.uri).toBeUndefined();
  });
  it("is declared with full-length playback but no visual sync", () => {
    const c = getCapabilities("ytmusic");
    expect(c).toMatchObject({ canPlayAudio: true, canSeek: true, canReadPosition: true, canSearch: true, canProvideAudioAnalysis: false, lyricsVisualSync: "unverified" });
  });
});

describe("youtubeMusicProvider in the unified search", () => {
  const local = (title: string): Track => ({ id: "local:" + title, provider: "local", providerTrackId: title, title, artists: ["Me"], durationMs: 1000 });
  const localProv = (tracks: Track[]): SearchProvider => ({ id: "local", name: "On this phone", status: () => ({ available: true }), search: async () => tracks });
  const yt = (enabled: boolean, rowsFor: () => Promise<Awaited<ReturnType<Innertube["searchSongs"]>>>) =>
    youtubeMusicProvider({ isEnabled: () => enabled, client: { searchSongs: rowsFor } as unknown as Pick<Innertube, "searchSongs"> });
  const items = [
    { kind: "song" as const, id: "AAAAAAAAAAA", title: "Totally Unrelated Title", artists: [{ name: "Corrected Spelling" }], explicit: false },
    { kind: "song" as const, id: "BBBBBBBBBBB", title: "Also Unrelated", artists: [{ name: "X" }], explicit: false },
  ];

  it("is unavailable, with a reason, until the user turns it on, and never calls the network meanwhile", async () => {
    let called = 0;
    const u = new UnifiedSearch([localProv([]), yt(false, async () => (called++, { items: [] }))]);
    const r = await u.run("anything");
    const y = r.results.find((x) => x.id === "ytmusic")!;
    expect(y.state).toBe("unavailable");
    expect(y.message).toMatch(/turned off/i);
    expect(called).toBe(0);
  });
  it("returns YouTube Music results beside local ones, keeps the source's ranking, and does not drop spelling-corrected hits", async () => {
    const u = new UnifiedSearch([localProv([local("Second Local")]), yt(true, async () => ({ items }))]);
    const r = await u.run("second");
    const ids = r.merged.map((t) => t.id);
    expect(ids).toContain("ytmusic:AAAAAAAAAAA"); // zero text overlap, still kept: YouTube ranked it
    expect(ids.indexOf("ytmusic:AAAAAAAAAAA")).toBeLessThan(ids.indexOf("ytmusic:BBBBBBBBBBB"));
    expect(ids).toContain("local:Second Local");
  });
  it("still filters a non-ranked provider's irrelevant results", async () => {
    const u = new UnifiedSearch([localProv([local("Nothing"), local("Second Local")])]);
    expect((await u.run("second")).merged.map((t) => t.title)).toEqual(["Second Local"]);
  });
  it("turns a client failure into a readable provider error and keeps local results", async () => {
    const boom = yt(true, async () => {
      throw new InnertubeError("http", "YouTube Music refused the request (403). It may be blocking this app or rate limiting it.", 403);
    });
    const r = await new UnifiedSearch([localProv([local("Second Local")]), boom]).run("second");
    const y = r.results.find((x) => x.id === "ytmusic")!;
    expect(y.state).toBe("error");
    expect(y.message).toMatch(/refused/);
    expect(r.merged.map((t) => t.id)).toEqual(["local:Second Local"]);
  });
});

describe("unified search asks only the selected sources and notices when a source is switched on", () => {
  const local = (title: string): Track => ({ id: "local:" + title, provider: "local", providerTrackId: title, title, artists: ["Me"], durationMs: 1000 });
  it("does not call a source that was left out of the filter", async () => {
    let remoteCalls = 0;
    const remote: SearchProvider = { id: "ytmusic", name: "YouTube Music", ranked: true, status: () => ({ available: true }), search: async () => (remoteCalls++, []) };
    const localProv: SearchProvider = { id: "local", name: "On this phone", status: () => ({ available: true }), search: async () => [local("Hello")] };
    const u = new UnifiedSearch([localProv, remote]);
    const r = await u.run("hello", { providers: ["local"] });
    expect(remoteCalls).toBe(0);
    expect(r.results.find((x) => x.id === "ytmusic")!.state).toBe("skipped");
    expect(r.merged.map((t) => t.title)).toEqual(["Hello"]);
    await u.run("hello"); // a different question (all sources) must not reuse the local-only answer
    expect(remoteCalls).toBe(1);
  });
  it("does not serve a cached 'turned off' answer after YouTube Music is turned on", async () => {
    let on = false;
    const yt = youtubeMusicProvider({ isEnabled: () => on, client: { searchSongs: async () => ({ items: [{ kind: "song", id: "AAAAAAAAAAA", title: "Hello Again", artists: [{ name: "A" }], explicit: false }] }) } as unknown as Pick<Innertube, "searchSongs"> });
    const u = new UnifiedSearch([yt]);
    expect((await u.run("hello")).merged).toHaveLength(0);
    on = true;
    expect((await u.run("hello")).merged.map((t) => t.id)).toEqual(["ytmusic:AAAAAAAAAAA"]);
  });
});
