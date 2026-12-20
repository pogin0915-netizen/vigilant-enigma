import AsyncStorage from "@react-native-async-storage/async-storage";
import { applyCorrections } from "@sonora/core/lyrics/corrections";
import { estimateWordTiming } from "@sonora/core/lyrics/estimate";
import type { TrackQuery } from "@sonora/core/lyrics/match";
import { parseLyricsText } from "@sonora/core/lyrics/parse";
import { LrclibProvider } from "@sonora/core/lyrics/providers/lrclib";
import { LyricsService, type CachedLyrics, type LyricsOutcome, type LyricsStore } from "@sonora/core/lyrics/service";
import { effectiveOffsetMs } from "@sonora/core/lyrics/style";
import { LyricsTimeline } from "@sonora/core/lyrics/timeline";
import type { Lyrics } from "@sonora/core/lyrics/types";
import type { Track } from "@sonora/core/providers/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { debugLog } from "./diag";
import { connectionValue } from "../state/connections";
import { settingsStore } from "../state/settings";
import { useStore } from "../util/store";

const PREFIX = "sonora.lyrics.";

/** Lyrics cache persisted on the device so previously fetched lyrics work offline. A small in-memory layer avoids re-parsing JSON when tracks repeat. */
class AsyncLyricsStore implements LyricsStore {
  private readonly hot = new Map<string, CachedLyrics>();
  private static readonly HOT_MAX = 40;

  private remember(key: string, value: CachedLyrics): void {
    this.hot.delete(key);
    this.hot.set(key, value);
    if (this.hot.size > AsyncLyricsStore.HOT_MAX) {
      const oldest = this.hot.keys().next().value;
      if (oldest !== undefined) this.hot.delete(oldest);
    }
  }

  async get(key: string): Promise<CachedLyrics | undefined> {
    const h = this.hot.get(key);
    if (h) {
      this.remember(key, h);
      return h;
    }
    try {
      const raw = await AsyncStorage.getItem(PREFIX + key);
      if (!raw) return undefined;
      const v = JSON.parse(raw) as CachedLyrics;
      this.remember(key, v);
      return v;
    } catch {
      return undefined;
    }
  }
  async put(key: string, value: CachedLyrics): Promise<void> {
    this.remember(key, value);
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
  }
  async delete(key: string): Promise<void> {
    this.hot.delete(key);
    await AsyncStorage.removeItem(PREFIX + key);
  }
  async clear(): Promise<void> {
    this.hot.clear();
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  }
  /** Number of cached songs and their stored size. Reads every entry, so call it only on request. */
  async info(): Promise<{ entries: number; bytes: number }> {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
    let bytes = 0;
    const pairs = keys.length > 0 ? await AsyncStorage.multiGet(keys) : [];
    for (const [, v] of pairs) bytes += v ? v.length : 0;
    return { entries: keys.length, bytes };
  }
}

const REQUEST_TIMEOUT_MS = 8000;

/** fetch that gives up after a while, so being offline (or on a dead connection) falls back to the cache quickly. */
function fetchWithTimeout(url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
  init?.signal?.addEventListener("abort", () => ctl.abort());
  return fetch(url, { ...(init?.headers ? { headers: init.headers } : {}), signal: ctl.signal }).finally(() => clearTimeout(timer));
}

const store = new AsyncLyricsStore();
export const lyricsService = new LyricsService([new LrclibProvider(fetchWithTimeout, undefined, () => connectionValue("lrclib-url"))], store);
export const lyricsCacheInfo = () => store.info();

export function queryFor(t: Track): TrackQuery {
  return { title: t.title, artist: t.artists[0] ?? "", durationMs: t.durationMs, ...(t.album ? { album: t.album } : {}), ...(t.isrc ? { isrc: t.isrc } : {}) };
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
  /** Lyrics after the user's timing offset and optional (labelled) estimation. */
  lyrics: Lyrics | undefined;
  timeline: LyricsTimeline | undefined;
  refresh(): void;
  choose(lyrics: Lyrics): void;
  setOwn(text: string): void;
  forget(): void;
}

export function useLyrics(track: Track | undefined): UseLyrics {
  const settings = useStore(settingsStore);
  const [load, setLoad] = useState<LyricsLoad>({ state: "idle" });
  const seq = useRef(0);

  const run = useCallback(
    (t: Track, refresh: boolean) => {
      const mine = ++seq.current;
      setLoad({ state: "loading" });
      lyricsService
        .find(queryFor(t), { refresh })
        .then((o) => {
          if (mine !== seq.current) return;
          debugLog.info("lyrics", `${t.title}: ${o.kind}${o.kind === "found" ? ` (${o.lyrics.syncLevel}, ${o.lyrics.source.provider}${o.fromCache ? ", cached" : ""})` : ""}`);
          if (o.kind === "found") setLoad({ state: "ready", lyrics: o.lyrics, confidence: o.confidence, fromCache: o.fromCache, manual: o.manual });
          else if (o.kind === "needs-selection") setLoad({ state: "choose", outcome: o });
          else if (o.kind === "instrumental") setLoad({ state: "instrumental" });
          else setLoad({ state: "none", errors: o.providerErrors });
        })
        .catch((e: unknown) => {
          debugLog.error("lyrics", `${t.title}: ${e instanceof Error ? e.message : String(e)}`);
          if (mine === seq.current) setLoad({ state: "none", errors: [e instanceof Error ? e.message : String(e)] });
        });
    },
    [],
  );

  useEffect(() => {
    if (!track) {
      seq.current++;
      setLoad({ state: "idle" });
      return;
    }
    run(track, false);
  }, [track?.id, run]);

  const offset = track ? effectiveOffsetMs(settings.timingOffsets[track.id], settings.sync) : 0;
  const base = load.state === "ready" ? load.lyrics : undefined;
  const lyrics = useMemo(() => {
    if (!base) return undefined;
    let l = offset !== 0 ? applyCorrections(base, { globalOffsetMs: offset }) : base;
    if (settings.estimateWordTiming && l.syncLevel === "line") l = estimateWordTiming(l, track ? { trackDurationMs: track.durationMs } : {});
    return l;
  }, [base, offset, settings.estimateWordTiming, track?.durationMs]);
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
