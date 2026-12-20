import { describe, expect, it } from "vitest";
import { mostPlayed, recentlyPlayed, recommend, relatedArtists, similarTracks, similarity, SESSION_GAP_MS, type LibTrack, type Signals } from "../src/core/discovery/discovery";

const t = (id: string, artist: string, album?: string, folder?: string): LibTrack => ({ id: `local:${id}`, provider: "local", providerTrackId: id, title: `Song ${id}`, artists: [artist], ...(album ? { album } : {}), ...(folder ? { folder } : {}), durationMs: 200000 });
const A1 = t("a1", "Ana", "First", "/m/ana");
const A2 = t("a2", "Ana", "First", "/m/ana");
const A3 = t("a3", "ana", "Second");
const B1 = t("b1", "Ben", "Other", "/m/ben");
const C1 = t("c1", "Cy");
const tracks = [A1, A2, A3, B1, C1];
const sig = (over: Partial<Signals> = {}): Signals => ({ tracks, history: [], playCounts: {}, favorites: [], ...over });
const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

describe("lists", () => {
  it("recently played is newest first, deduplicated, and ignores deleted files", () => {
    const s = sig({ history: [{ trackId: A2.id, playedAt: 5 }, { trackId: "local:gone", playedAt: 4 }, { trackId: A1.id, playedAt: 3 }, { trackId: A2.id, playedAt: 2 }] });
    expect(recentlyPlayed(s).map((x) => x.id)).toEqual([A2.id, A1.id]);
    expect(recentlyPlayed(s, 1)).toHaveLength(1);
  });
  it("most played orders by count and is stable on ties", () => {
    const s = sig({ playCounts: { [B1.id]: 3, [A1.id]: 3, [C1.id]: 1, "local:gone": 99, [A2.id]: 0 } });
    expect(mostPlayed(s).map((x) => x.id)).toEqual([A1.id, B1.id, C1.id]);
  });
});

describe("similarity", () => {
  it("scores artist, album and folder, ignoring case", () => {
    expect(similarity(A1, A2)).toEqual({ score: 6, why: ["same artist", "same album", "same folder"] });
    expect(similarity(A1, A3).why).toEqual(["same artist"]);
    expect(similarity(A1, B1).score).toBe(0);
  });
  it("finds similar tracks without the track itself or unrelated ones", () => {
    const r = similarTracks(A1, sig());
    expect(r.map((x) => x.track.id)).toEqual([A2.id, A3.id]);
    expect(r[0]?.reason).toContain("same artist");
  });
});

describe("related artists", () => {
  it("counts artists played in the same session and separates sessions", () => {
    const at = (id: string, ms: number) => ({ trackId: id, playedAt: ms });
    const s = sig({ history: [at(A1.id, 1000), at(B1.id, 2000), at(A2.id, 3000 + SESSION_GAP_MS * 2), at(C1.id, 4000 + SESSION_GAP_MS * 2), at(B1.id, 5000 + SESSION_GAP_MS * 2), at(C1.id, 9000 + SESSION_GAP_MS * 5)] });
    const r = relatedArtists("Ana", s);
    expect(r).toEqual([{ artist: "Ben", sessions: 2 }, { artist: "Cy", sessions: 1 }].sort((a, b) => b.sessions - a.sessions));
  });
  it("is empty with no history", () => {
    expect(relatedArtists("Ana", sig())).toEqual([]);
  });
});

describe("recommend", () => {
  it("is empty for an empty library or no signals", () => {
    expect(recommend({ tracks: [], history: [], playCounts: {}, favorites: [] }, NOW)).toEqual([]);
    expect(recommend(sig(), NOW)).toEqual([]);
  });
  it("brings back a favorite not heard for a while, with a reason", () => {
    const s = sig({ favorites: [B1.id], playCounts: { [B1.id]: 4 }, history: [{ trackId: B1.id, playedAt: NOW - 40 * DAY }] });
    const r = recommend(s, NOW);
    expect(r[0]?.track.id).toBe(B1.id);
    expect(r[0]?.reason).toMatch(/favorite/);
    expect(r[0]?.reason).toMatch(/40 days/);
  });
  it("suggests songs that share an artist with what was just played, but not the song itself", () => {
    const s = sig({ history: [{ trackId: A1.id, playedAt: NOW - DAY }] });
    const r = recommend(s, NOW);
    const ids = r.map((x) => x.track.id);
    expect(ids).toContain(A2.id);
    expect(ids).not.toContain(B1.id);
    expect(r.find((x) => x.track.id === A2.id)?.reason).toContain("Song a1");
  });
  it("skips what was played in the last half hour", () => {
    const s = sig({ favorites: [A2.id], history: [{ trackId: A2.id, playedAt: NOW - 1000 }] });
    expect(recommend(s, NOW).map((x) => x.track.id)).not.toContain(A2.id);
  });
  it("is deterministic", () => {
    const s = sig({ favorites: [A2.id, B1.id], playCounts: { [A2.id]: 2, [B1.id]: 2 }, history: [{ trackId: A1.id, playedAt: NOW - 9 * DAY }] });
    expect(recommend(s, NOW)).toEqual(recommend(s, NOW));
  });
});
