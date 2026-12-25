/*
 * Tests for playing streamed (YouTube Music) tracks through the queue player. Streams here are synthetic
 * (a fake resolver), because the build sandbox cannot reach YouTube. These tests cover Sonora's own logic:
 * resolve-before-queue, never queueing an unplayable track, caching, ordering, seeking, next/previous and recovery.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { describe, expect, it } from "vitest";
import { InnertubeError, type ResolvedStream } from "../src/core/innertube";
import { QueuePlayer, canQueue, type NativeEvent, type NativeLoop, type NativePlaylist } from "../src/core/playback/nativeQueue";
import { StreamResolver, enqueueResolving, hasPlayableUri, playTracksResolving, recoverStreamedTrack, type Notice } from "../src/core/playback/remotePlay";
import type { Track } from "../src/core/providers/types";
import { FakeTime, track } from "./helpers";

const yt = (n: number): Track => ({ id: `ytmusic:vid${String(n).padStart(8, "0")}`, provider: "ytmusic", providerTrackId: `vid${String(n).padStart(8, "0")}`, title: `YT ${n}`, artists: ["A"], durationMs: 0 });
const loc = (n: number): Track => ({ ...track(n), uri: `file:///music/${n}.mp3` });
const stream = (id: string, expiresAt = 10_000_000): ResolvedStream => ({ url: `https://a.googlevideo.com/${id}`, headers: { "User-Agent": "UA" }, mimeType: "audio/webm", itag: 251, bitrate: 1, expiresAt, durationMs: 200_000, client: "IOS" });

class FakeNative implements NativePlaylist {
  list: Track[] = [];
  index = 0;
  playing = false;
  position = 0;
  private l: ((e: NativeEvent) => void) | undefined;
  add(t: Track) { if (!t.uri) throw new Error("native playlist needs a uri"); this.list.push(t); }
  insert(t: Track, i: number) { if (!t.uri) throw new Error("native playlist needs a uri"); this.list.splice(i, 0, t); }
  remove(i: number) { this.list.splice(i, 1); }
  clear() { this.list = []; this.index = 0; this.playing = false; }
  skipTo(i: number) { const c = i !== this.index; this.index = i; this.position = 0; if (c) this.l?.({ type: "trackChanged", currentIndex: i }); }
  play() { this.playing = true; }
  pause() { this.playing = false; }
  seekTo(ms: number) { this.position = ms; }
  setVolume() {}
  setLoop(_m: NativeLoop) {}
  setNowPlaying() {}
  subscribe(l: (e: NativeEvent) => void) { this.l = l; return () => { this.l = undefined; }; }
  dispose() {}
  status(o: Partial<Extract<NativeEvent, { type: "status" }>> = {}) { this.l?.({ type: "status", currentIndex: this.index, positionMs: this.position, durationMs: 200_000, playing: this.playing, buffering: false, loaded: true, didJustFinish: false, ...o }); }
  userNext() { if (this.index + 1 < this.list.length) { this.index++; this.l?.({ type: "trackChanged", currentIndex: this.index }); } }
}

function setup(resolve: (id: string) => Promise<ResolvedStream> = async (id) => stream(id), now = () => 1_000) {
  const native = new FakeNative();
  const player = new QueuePlayer(native, { time: new FakeTime() });
  const requests: string[] = [];
  const streams = new StreamResolver({ resolve: async (id) => (requests.push(id), resolve(id)), now });
  const notices: (Notice | undefined)[] = [];
  const deps = { player, streams, notify: (n: Notice | undefined) => void notices.push(n) };
  return { native, player, streams, requests, notices, deps };
}

describe("StreamResolver", () => {
  it("caches until just before expiry, shares in-flight requests, and refetches when fresh is asked", async () => {
    let t = 0;
    const s = setup(async (id) => stream(id, t + 600_000), () => t);
    const [a, b] = await Promise.all([s.streams.get("v1"), s.streams.get("v1")]);
    expect(a).toBe(b);
    expect(s.requests).toEqual(["v1"]);
    t = 200_000;
    await s.streams.get("v1");
    expect(s.requests).toHaveLength(1);
    t = 400_000; // within the 5 minute margin of expiry (600_000)
    await s.streams.get("v1");
    expect(s.requests).toHaveLength(2);
    await s.streams.get("v1", { fresh: true });
    expect(s.requests).toHaveLength(3);
  });
  it("remembers a refusal briefly but retries after a network failure", async () => {
    let t = 0;
    let mode: "refuse" | "net" = "refuse";
    const requests: string[] = [];
    const r = new StreamResolver({ now: () => t, resolve: async (id) => { requests.push(id); throw new InnertubeError(mode === "refuse" ? "unplayable" : "network", "x"); } });
    await expect(r.get("a")).rejects.toMatchObject({ kind: "unplayable" });
    await expect(r.get("a")).rejects.toMatchObject({ kind: "unplayable" });
    expect(requests).toHaveLength(1);
    t = 61_000;
    await expect(r.get("a")).rejects.toBeDefined();
    expect(requests).toHaveLength(2);
    mode = "net";
    await expect(r.get("b")).rejects.toMatchObject({ kind: "network" });
    await expect(r.get("b")).rejects.toMatchObject({ kind: "network" });
    expect(requests.filter((x) => x === "b")).toHaveLength(2);
  });
});

describe("queue guard", () => {
  it("never queues an unresolved streamed track", async () => {
    const { native, player } = setup();
    expect(canQueue(yt(1))).toBe(false);
    expect(canQueue({ ...yt(1), uri: "https://a.googlevideo.com/x" })).toBe(true);
    expect(canQueue(track(1))).toBe(true);
    await player.playQueue([yt(1)]);
    expect(player.getState().error).toMatch(/None of these tracks/);
    expect(native.list).toHaveLength(0);
    player.add(yt(2));
    player.playNext(yt(3));
    expect(native.list).toHaveLength(0);
    expect(hasPlayableUri(yt(1))).toBe(false);
  });
});

describe("playTracksResolving", () => {
  it("resolves the chosen song first, then queues the following songs in order, skipping ones YouTube refuses", async () => {
    const s = setup(async (id) => { if (id === "vid00000003") throw new InnertubeError("unplayable", "Not available in your country"); return stream(id); });
    const h = playTracksResolving(s.deps, [yt(1), yt(2), yt(3), yt(4), loc(9)], 1);
    await h.done;
    expect(s.native.list.map((t) => t.id)).toEqual(["ytmusic:vid00000002", "ytmusic:vid00000004", "local:9"]);
    expect(s.native.list[0]).toMatchObject({ uri: "https://a.googlevideo.com/vid00000002", uriHeaders: { "User-Agent": "UA" }, durationMs: 200_000 });
    expect(s.native.playing).toBe(true);
    expect(s.player.getState().track?.id).toBe("ytmusic:vid00000002");
    expect(s.notices.at(-1)).toBeUndefined(); // the "getting it" message was cleared
    expect(s.requests).not.toContain("vid00000001"); // earlier songs are not prepared
  });
  it("does not play anything, and says why, when the chosen song cannot be streamed", async () => {
    const s = setup(async () => { throw new InnertubeError("unplayable", "This video is private"); });
    await playTracksResolving(s.deps, [yt(1), yt(2)], 0).done;
    expect(s.native.list).toHaveLength(0);
    expect(s.player.getState().status).toBe("idle");
    expect(s.notices.at(-1)).toMatchObject({ kind: "error" });
    expect(s.notices.at(-1)!.message).toContain("YT 1");
    expect(s.notices.at(-1)!.message).toContain("private");
  });
  it("makes no YouTube request when a local song is chosen", async () => {
    const s = setup();
    await playTracksResolving(s.deps, [loc(1), yt(2), loc(3)], 0).done;
    expect(s.requests).toEqual([]);
    expect(s.native.list.map((t) => t.id)).toEqual(["local:1", "local:3"]);
  });
  it("limits how many following songs are prepared and keeps order when lookups finish out of order", async () => {
    const delays: Record<string, number> = { vid00000002: 30, vid00000003: 1 };
    const s = setup((id) => new Promise((res) => setTimeout(() => res(stream(id)), delays[id] ?? 0)));
    await playTracksResolving(s.deps, [yt(1), yt(2), yt(3), yt(4), yt(5)], 0, { lookahead: 3 }).done;
    expect(s.native.list.map((t) => t.id)).toEqual(["ytmusic:vid00000001", "ytmusic:vid00000002", "ytmusic:vid00000003", "ytmusic:vid00000004"]);
    expect(s.requests).not.toContain("vid00000005");
  });
  it("stops preparing when cancelled (another song was chosen)", async () => {
    const s = setup((id) => new Promise((res) => setTimeout(() => res(stream(id)), 20)));
    const h = playTracksResolving(s.deps, [yt(1), yt(2), yt(3)], 0);
    setTimeout(() => h.cancel(), 30);
    await h.done;
    expect(s.native.list.length).toBeLessThan(3);
  });
});

describe("playback of a streamed track (queue integration with a fake native player)", () => {
  async function playing() {
    const s = setup();
    await playTracksResolving(s.deps, [yt(1), yt(2), yt(3)], 0).done;
    s.native.status();
    return s;
  }
  it("pauses, resumes and seeks, and reports the stream's real duration", async () => {
    const s = await playing();
    expect(s.player.getState().status).toBe("playing");
    expect(s.player.getState().track?.durationMs).toBe(200_000);
    s.player.pause();
    expect(s.native.playing).toBe(false);
    s.player.play();
    expect(s.native.playing).toBe(true);
    s.player.seek(95_000);
    expect(s.native.position).toBe(95_000);
  });
  it("goes to the next and previous streamed track", async () => {
    const s = await playing();
    s.player.next();
    expect(s.player.getState().track?.id).toBe("ytmusic:vid00000002");
    s.player.next();
    expect(s.player.getState().track?.id).toBe("ytmusic:vid00000003");
    s.player.previous(0);
    expect(s.player.getState().track?.id).toBe("ytmusic:vid00000002");
  });
  it("adds to the queue and plays next after resolving, and refuses a song YouTube will not stream", async () => {
    const s = await playing();
    expect(await enqueueResolving(s.deps, yt(4), "end")).toBe(true);
    expect(await enqueueResolving(s.deps, yt(5), "next")).toBe(true);
    // "next" is placed right after the song that is playing; "end" goes last
    expect(s.native.list.map((t) => t.id)).toEqual(["ytmusic:vid00000001", "ytmusic:vid00000005", "ytmusic:vid00000002", "ytmusic:vid00000003", "ytmusic:vid00000004"]);
    const bad = setup(async () => { throw new InnertubeError("unplayable", "Blocked"); });
    expect(await enqueueResolving(bad.deps, yt(6), "end")).toBe(false);
    expect(bad.notices.at(-1)).toMatchObject({ kind: "error" });
    expect(bad.native.list).toHaveLength(0);
  });
  it("recovers an expired stream by asking again once and rebuilding the queue at the same song", async () => {
    const s = await playing();
    s.player.next();
    const before = s.requests.length;
    const snap = s.player.getState().queue;
    expect(await recoverStreamedTrack(s.deps, snap.items, snap.currentIndex)).toBe(true);
    expect(s.requests.length).toBe(before + 1);
    expect(s.player.getState().track?.id).toBe("ytmusic:vid00000002");
    expect(s.native.list.map((t) => t.id)).toEqual(["ytmusic:vid00000001", "ytmusic:vid00000002", "ytmusic:vid00000003"]);
  });
  it("explains a failed load of a streamed track in YouTube terms", async () => {
    const native = new FakeNative();
    const timers = { set: (fn: () => void) => { fn(); return 1; }, clear: () => undefined };
    const player = new QueuePlayer(native, { time: new FakeTime(), timers });
    await player.playQueue([{ ...yt(1), uri: "https://a.googlevideo.com/x" }]);
    expect(player.getState().error).toMatch(/YouTube Music did not send the audio/);
  });
});
