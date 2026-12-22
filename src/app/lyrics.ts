import { applyCorrections } from "@/core/lyrics/corrections";
import { estimateWordTiming } from "@/core/lyrics/estimate";
import type { TrackQuery } from "@/core/lyrics/match";
import { parseLyricsText } from "@/core/lyrics/parse";
import { LrclibProvider, type FetchLike } from "@/core/lyrics/providers/lrclib";
import { LyricsService, type CachedLyrics, type LyricsOutcome, type LyricsStore } from "@/core/lyrics/service";
import { effectiveOffsetMs } from "@/core/lyrics/style";
import { LyricsTimeline } from "@/core/lyrics/timeline";
import type { Lyrics } from "@/core/lyrics/types";
import type { Track } from "@/core/providers/types";
import { getBridge } from "@/shared/bridge";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { settingsStore } from "./settings";
import { useStore } from "./store";

const PREFIX = "sonora.lyrics.";

/** Lyrics cache in localStorage, so lyrics found once work offline. */
class LocalLyricsStore implements LyricsStore {
  async get(key: string): Promise<CachedLyrics | undefined> {
    try {
      const raw = window.localStorage.getItem(PREFIX + key);
      return raw ? (JSON.parse(raw) as CachedLyrics) : undefined;
    } catch {
      return undefined;
    }
  }
  async put(key: string, value: CachedLyrics): Promise<void> {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // storage full: the lyrics still show this time
    }
  }
  async delete(key: string): Promise<void> {
    window.localStorage.removeItem(PREFIX + key);
  }
  async clear(): Promise<void> {
    for (const k of Object.keys(window.localStorage)) if (k.startsWith(PREFIX)) window.localStorage.removeItem(k);
  }
}

/** Requests go through the desktop shell (no cross-origin limits). In a plain browser they use fetch directly. */
const fetchLike: FetchLike = async (url, init) => {
  const bridge = getBridge();
  if (bridge) {
    const r = await bridge.httpGet(url, init?.headers);
    return { ok: r.ok, status: r.status, json: async () => JSON.parse(r.text) as unknown };
  }
  return fetch(url, { ...(init?.headers ? { headers: init.headers } : {}), ...(init?.signal ? { signal: init.signal } : {}) });
};

// The shell only contacts the public lyrics server, plus one custom server if the person set one here.
{
  const send = () => void getBridge()?.setLyricsServer(settingsStore.get().lrclibUrl);
  send();
  let last = settingsStore.get().lrclibUrl;
  settingsStore.subscribe(() => {
    if (settingsStore.get().lrclibUrl !== last) {
      last = settingsStore.get().lrclibUrl;
      send();
    }
  });
}

export const lyricsService = new LyricsService([new LrclibProvider(fetchLike, undefined, () => settingsStore.get().lrclibUrl || undefined)], new LocalLyricsStore());

export function queryFor(t: Track): TrackQuery {
  return { title: t.title, artist: t.artists[0] ?? "", durationMs: t.fullDurationMs ?? t.durationMs, ...(t.album ? { album: t.album } : {}) };
}

export type LyricsLoad =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; lyrics: Lyrics; confidence: number; fromCache: boolean; manual: boolean }
  | { state: "choose"; outcome: Extract<LyricsOutcome, { kind: "needs-selection" }> }
  | { state: "instrumental" }
  | { state: "none"; errors: string[] };

export interface UseLyrics {
  load: LyricsLoad;
  lyrics: Lyrics | undefined;
  timeline: LyricsTimeline | undefined;
  refresh(): void;
  choose(lyrics: Lyrics): void;
  setOwn(text: string): void;
  forget(): void;
}

export function useLyrics(track: Track | undefined): UseLyrics {
  const s = useStore(settingsStore);
  const [load, setLoad] = useState<LyricsLoad>({ state: "idle" });
  const seq = useRef(0);

  const run = useCallback((t: Track, refresh: boolean) => {
    const mine = ++seq.current;
    setLoad({ state: "loading" });
    lyricsService
      .find(queryFor(t), { refresh })
      .then((o) => {
        if (mine !== seq.current) return;
        if (o.kind === "found") setLoad({ state: "ready", lyrics: o.lyrics, confidence: o.confidence, fromCache: o.fromCache, manual: o.manual });
        else if (o.kind === "needs-selection") setLoad({ state: "choose", outcome: o });
        else if (o.kind === "instrumental") setLoad({ state: "instrumental" });
        else setLoad({ state: "none", errors: o.providerErrors });
      })
      .catch((e: unknown) => {
        if (mine === seq.current) setLoad({ state: "none", errors: [e instanceof Error ? e.message : String(e)] });
      });
  }, []);

  useEffect(() => {
    if (!track) {
      seq.current++;
      setLoad({ state: "idle" });
      return;
    }
    run(track, false);
  }, [track?.id, run]);

  const offset = track ? effectiveOffsetMs(s.timingOffsets[track.id], s.sync) : 0;
  const base = load.state === "ready" ? load.lyrics : undefined;
  const lyrics = useMemo(() => {
    if (!base) return undefined;
    let l = offset !== 0 ? applyCorrections(base, { globalOffsetMs: offset }) : base;
    if (s.estimateWordTiming && l.syncLevel === "line") l = estimateWordTiming(l, track ? { trackDurationMs: track.durationMs } : {});
    return l;
  }, [base, offset, s.estimateWordTiming, track?.durationMs]);
  const timeline = useMemo(() => (lyrics ? new LyricsTimeline(lyrics) : undefined), [lyrics]);

  return {
    load,
    lyrics,
    timeline,
    refresh: () => track && run(track, true),
    choose: (l) => {
      if (!track) return;
      void lyricsService.saveManual(queryFor(track), l).then(() => setLoad({ state: "ready", lyrics: l, confidence: 1, fromCache: false, manual: true }));
    },
    setOwn: (text) => {
      if (!track) return;
      const l = parseLyricsText(text, { source: { provider: "Added by you" } });
      void lyricsService.saveManual(queryFor(track), l).then(() => setLoad({ state: "ready", lyrics: l, confidence: 1, fromCache: false, manual: true }));
    },
    forget: () => {
      if (!track) return;
      void lyricsService.forget(queryFor(track)).then(() => run(track, true));
    },
  };
}
