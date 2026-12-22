import { describe, expect, it } from "vitest";
import { bassLevel, isSilent, smooth, toBars } from "../src/core/audio/spectrum";
import { DEFAULT_EQ, EQ_PRESETS, matchPreset, sanitizeCustomPresets, sanitizeEq } from "../src/core/audio/eq";
import { addToPlaylist, createPlaylist, deletePlaylist, exportPlaylist, importPlaylist, moveInPlaylist, playlistAsText, recordPlay, recentTracks, removeFromPlaylist, renamePlaylist, sanitizeHistory, sanitizePlaylists, sanitizeSession, sanitizeTrack, toggleFavorite, pushSearch, LIMITS } from "../src/core/library/collections";
import { deezerTracks, isPlayable, parseIsoDuration, spotifyTracks, youtubeTracks, decodeEntities } from "../src/core/providers/normalize";
import type { Track } from "../src/core/providers/types";

const local = (n: number): Track => ({ id: `local:abc${n}abc${n}abc${n}`, provider: "local", providerTrackId: `abc${n}abc${n}abc${n}`, title: `Song ${n}`, artists: ["Artist"], durationMs: 180000, uri: `sonora-media://t/abc${n}abc${n}abc${n}` });

describe("provider normalizers", () => {
  it("Deezer: a preview is playable and labelled 30 seconds; the full length is kept", () => {
    const [t] = deezerTracks({ data: [{ id: 3135556, title: "Harder", duration: 224, preview: "https://cdnt-preview.dzcdn.net/api/1/1/a.mp3", link: "https://www.deezer.com/track/3135556", explicit_lyrics: true, artist: { name: "Daft Punk" }, album: { title: "Discovery", cover_medium: "https://cdn-images.dzcdn.net/images/cover/x/250x250.jpg" } }] });
    expect(t).toMatchObject({ id: "deezer:3135556", provider: "deezer", durationMs: 30000, previewOnly: true, fullDurationMs: 224000, explicit: true, artists: ["Daft Punk"], album: "Discovery" });
    expect(isPlayable(t as Track)).toBe(true);
  });
  it("Deezer: rejects a preview address on another host and an odd id", () => {
    const r = deezerTracks({ data: [{ id: 1, title: "A", duration: 10, preview: "https://evil.example/a.mp3" }, { id: "x1", title: "B" }, { title: "no id" }, null, 5] });
    expect(r).toHaveLength(1);
    expect(r[0]?.uri).toBeUndefined();
    expect(isPlayable(r[0] as Track)).toBe(false);
    expect(r[0]?.durationMs).toBe(10000);
  });
  it("Spotify: catalogue only, never playable here", () => {
    const [t] = spotifyTracks({ tracks: { items: [{ id: "4uLU6hMCjMI75M1A2tKUQC", name: "Never Gonna Give You Up", duration_ms: 213000, explicit: false, artists: [{ name: "Rick Astley" }], album: { name: "Whenever", images: [{ url: "https://i.scdn.co/image/a" }, { url: "https://i.scdn.co/image/b" }] }, external_urls: { spotify: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }, preview_url: "https://p.scdn.co/x.mp3" }] } });
    expect(t).toMatchObject({ id: "spotify:4uLU6hMCjMI75M1A2tKUQC", durationMs: 213000, artworkUrl: "https://i.scdn.co/image/b" });
    expect(t?.uri).toBeUndefined();
    expect(isPlayable(t as Track)).toBe(false);
  });
  it("YouTube: joins durations, decodes entities, links to the watch page", () => {
    const [t] = youtubeTracks({ search: { items: [{ id: { videoId: "dQw4w9WgXcQ" }, snippet: { title: "Rock &amp; Roll &#39;n&#39; Soul", channelTitle: "Artist - Topic", thumbnails: { medium: { url: "https://i.ytimg.com/vi/x/mq.jpg" } } } }] }, videos: { items: [{ id: "dQw4w9WgXcQ", contentDetails: { duration: "PT3M32S" } }] } });
    expect(t).toMatchObject({ id: "youtube:dQw4w9WgXcQ", title: "Rock & Roll 'n' Soul", artists: ["Artist"], durationMs: 212000, externalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(isPlayable(t as Track)).toBe(false);
  });
  it("parses ISO durations and tolerates garbage", () => {
    expect(parseIsoDuration("PT1H2M3S")).toBe(3723000);
    expect(parseIsoDuration("P1DT1S")).toBe(86401000);
    expect(parseIsoDuration("PT")).toBeUndefined();
    expect(parseIsoDuration(5)).toBeUndefined();
    expect(decodeEntities("a &lt;b&gt; &#x41;")).toBe("a <b> A");
    expect(deezerTracks(null)).toEqual([]);
    expect(spotifyTracks({ tracks: "nope" })).toEqual([]);
    expect(youtubeTracks(undefined)).toEqual([]);
  });
});

describe("tracks from storage", () => {
  it("keeps good tracks and refuses bad addresses", () => {
    expect(sanitizeTrack(local(1))).toMatchObject({ id: local(1).id, uri: local(1).uri });
    expect(sanitizeTrack({ ...local(1), uri: "file:///C:/secret.mp3" })?.uri).toBeUndefined();
    expect(sanitizeTrack({ ...local(1), uri: "https://evil.example/a.mp3" })?.uri).toBeUndefined();
    expect(sanitizeTrack({ ...local(1), artworkUrl: "javascript:alert(1)" })?.artworkUrl).toBeUndefined();
    expect(sanitizeTrack({ provider: "nope", providerTrackId: "1", title: "x" })).toBeUndefined();
    expect(sanitizeTrack("x")).toBeUndefined();
  });
});

describe("playlists", () => {
  it("creates, renames, adds without duplicates, reorders, removes and deletes", () => {
    let list = createPlaylist([], "  Road   trip ", 1000)?.list ?? [];
    expect(list[0]?.name).toBe("Road trip");
    const id = list[0]?.id as string;
    const r = addToPlaylist(list, id, [local(1), local(2), local(1)], 2000);
    expect(r.added).toBe(2);
    list = r.list;
    expect(addToPlaylist(list, id, [local(2)]).added).toBe(0);
    list = moveInPlaylist(list, id, 0, 1, 3000);
    expect(list[0]?.tracks.map((t) => t.title)).toEqual(["Song 2", "Song 1"]);
    expect(moveInPlaylist(list, id, 0, 9)[0]?.tracks).toHaveLength(2);
    list = removeFromPlaylist(list, id, 0, 4000);
    expect(list[0]?.tracks).toHaveLength(1);
    list = renamePlaylist(list, id, "  ");
    expect(list[0]?.name).toBe("Road trip");
    list = renamePlaylist(list, id, "Drive", 5000);
    expect(list[0]).toMatchObject({ name: "Drive", updatedAt: 5000 });
    expect(deletePlaylist(list, id)).toEqual([]);
  });
  it("refuses an empty name and too many playlists", () => {
    expect(createPlaylist([], "   ")).toBeUndefined();
    const many = Array.from({ length: LIMITS.playlists }, (_, i) => ({ id: `p${i}`, name: "n", description: "", createdAt: 0, updatedAt: 0, tracks: [] }));
    expect(createPlaylist(many, "one more")).toBeUndefined();
  });
  it("exports and imports a playlist, dropping bad tracks and refusing other files", () => {
    const made = createPlaylist([], "Mix", 1)?.list ?? [];
    const id = made[0]?.id as string;
    const p = addToPlaylist(made, id, [local(1), local(2)]).list[0];
    const back = importPlaylist(exportPlaylist(p as never));
    expect(back).toMatchObject({ ok: true, name: "Mix", skipped: 0 });
    expect(back.ok && back.tracks).toHaveLength(2);
    const dirty = importPlaylist(JSON.stringify({ sonoraPlaylist: 1, name: "X", tracks: [local(1), { nope: true }] }));
    expect(dirty).toMatchObject({ ok: true, skipped: 1 });
    expect(importPlaylist("not json").ok).toBe(false);
    expect(importPlaylist("{}").ok).toBe(false);
    expect(playlistAsText(p as never)).toBe("Artist - Song 1\nArtist - Song 2");
  });
  it("cleans a damaged saved file: duplicate ids, nameless entries, bad tracks", () => {
    const out = sanitizePlaylists({ playlists: [{ id: "a", name: "A", tracks: [local(1), 5] }, { id: "a", name: "dup" }, { id: "b", name: "" }, null, { id: "c", name: "C" }] });
    expect(out.map((p) => p.id)).toEqual(["a", "c"]);
    expect(out[0]?.tracks).toHaveLength(1);
    expect(sanitizePlaylists("garbage")).toEqual([]);
  });
});

describe("favourites, history, session, searches", () => {
  it("toggles a favourite on and off", () => {
    const on = toggleFavorite([], local(1));
    expect(on).toHaveLength(1);
    expect(toggleFavorite(on, local(1))).toEqual([]);
  });
  it("records history newest first, ignoring an immediate repeat, and lists distinct recents", () => {
    let h = recordPlay([], local(1), 1000);
    h = recordPlay(h, local(1), 2000);
    expect(h).toHaveLength(1);
    h = recordPlay(h, local(2), 3000);
    h = recordPlay(h, local(1), 400000);
    expect(h.map((e) => e.track.title)).toEqual(["Song 1", "Song 2", "Song 1"]);
    expect(recentTracks(h, 5).map((t) => t.title)).toEqual(["Song 1", "Song 2"]);
    for (let i = 0; i < LIMITS.history + 20; i++) h = recordPlay(h, local(i % 7), 1_000_000 + i * 100_000);
    expect(h.length).toBe(LIMITS.history);
    expect(sanitizeHistory({ entries: [{ track: local(1), at: 5 }, { track: 3, at: 1 }, { track: local(2), at: "x" }] })).toHaveLength(1);
  });
  it("restores the last queue safely", () => {
    const s = sanitizeSession({ queue: [local(1), local(2), "bad"], index: 1, positionMs: 999999999, shuffle: true, repeat: "all" });
    expect(s).toMatchObject({ index: 1, positionMs: 180000, shuffle: true, repeat: "all" });
    expect(s?.queue).toHaveLength(2);
    expect(sanitizeSession({ queue: [local(1)], index: 7 })?.index).toBe(0);
    expect(sanitizeSession({ queue: [] })).toBeUndefined();
    expect(sanitizeSession(null)).toBeUndefined();
  });
  it("keeps recent searches tidy", () => {
    expect(pushSearch(["a", "b"], "  B  ")).toEqual(["B", "a"]);
    expect(pushSearch(["a"], "  ")).toEqual(["a"]);
    expect(pushSearch(Array.from({ length: 12 }, (_, i) => `q${i}`), "new")).toHaveLength(12);
  });
});

describe("equalizer model", () => {
  it("clamps and validates, and finds a matching preset", () => {
    expect(sanitizeEq({ enabled: true, gains: [99, -99, 1.26, 0, "x"], balance: 5 })).toMatchObject({ enabled: true, gains: [12, -12, 1.5, 0, 0], balance: 1 });
    expect(sanitizeEq({ gains: [1, 2] }).gains).toEqual(DEFAULT_EQ.gains);
    expect(sanitizeEq(null)).toEqual({ ...DEFAULT_EQ, presetId: "custom" });
    expect(matchPreset([6, 4, 0, -1, 0])).toBe("bass");
    expect(matchPreset([1, 1, 1, 1, 1])).toBe("custom");
    expect(EQ_PRESETS.every((p) => p.gains.length === 5)).toBe(true);
  });
  it("keeps valid custom presets only", () => {
    const c = sanitizeCustomPresets([{ name: "  Mine ", gains: [1, 2, 3, 4, 5] }, { name: "", gains: [0, 0, 0, 0, 0] }, { name: "short", gains: [1] }]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ name: "Mine", gains: [1, 2, 3, 4, 5], custom: true });
  });
});

describe("spectrum helpers", () => {
  it("maps real bins to log-spaced bars and puts a tone in the right bar", () => {
    const sr = 48000;
    const fft = 2048;
    const bins = new Uint8Array(fft / 2);
    const bin = Math.round(1000 / (sr / fft));
    bins[bin] = 255;
    const bars = toBars(bins, 32, sr, fft);
    expect(bars).toHaveLength(32);
    const peak = bars.indexOf(Math.max(...bars));
    // 1 kHz on a 40 Hz..16 kHz log scale sits about 58% of the way across
    expect(peak / 32).toBeGreaterThan(0.5);
    expect(peak / 32).toBeLessThan(0.68);
    expect(Math.max(...bars)).toBe(1);
    expect(toBars(new Uint8Array(0), 8, sr, fft)).toEqual(new Array(8).fill(0));
  });
  it("rises fast and falls slowly", () => {
    expect(smooth([0.2], [0.9])).toEqual([0.9]);
    const down = smooth([1], [0])[0] as number;
    expect(down).toBeGreaterThan(0.7);
    expect(down).toBeLessThan(1);
  });
  it("reads the bass and silence", () => {
    expect(bassLevel([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe(1);
    expect(isSilent(new Uint8Array(8))).toBe(true);
    expect(isSilent(Uint8Array.from([0, 1]))).toBe(false);
  });
});
