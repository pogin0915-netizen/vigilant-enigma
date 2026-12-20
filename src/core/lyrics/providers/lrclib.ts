import type { TrackQuery } from "../match";
import { parseLrc, parsePlain } from "../parse";
import type { Lyrics } from "../types";

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface LyricsCandidate {
  provider: string;
  providerId: string;
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  instrumental: boolean;
  /** Parsed lyrics (null for instrumentals). */
  lyrics: Lyrics | null;
}

export interface LyricsProvider {
  readonly name: string;
  search(query: TrackQuery, signal?: AbortSignal): Promise<LyricsCandidate[]>;
}

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number; // seconds
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const BASE = "https://lrclib.net/api";
import { DURATION_META_KEY } from "../style";

export function toCandidate(r: LrclibRecord): LyricsCandidate | undefined {
  if (typeof r.id !== "number" || !r.trackName || !r.artistName) return undefined;
  const source = {
    provider: "LRCLIB",
    providerId: String(r.id),
    url: `https://lrclib.net/api/get/${r.id}`,
    attribution: "Lyrics from LRCLIB (lrclib.net)",
  };
  let lyrics: Lyrics | null = null;
  if (r.syncedLyrics && r.syncedLyrics.trim() !== "") lyrics = parseLrc(r.syncedLyrics, { source });
  else if (r.plainLyrics && r.plainLyrics.trim() !== "") lyrics = parsePlain(r.plainLyrics, { source });
  // Remember how long the track the lyrics were timed against is, so the app can warn about a different cut.
  if (lyrics && typeof r.duration === "number" && r.duration > 0) lyrics = { ...lyrics, meta: { ...lyrics.meta, [DURATION_META_KEY]: String(Math.round(r.duration * 1000)) } };
  const cand: LyricsCandidate = {
    provider: "LRCLIB",
    providerId: String(r.id),
    title: r.trackName,
    artist: r.artistName,
    instrumental: r.instrumental === true,
    lyrics,
  };
  if (r.albumName) cand.album = r.albumName;
  if (typeof r.duration === "number") cand.durationMs = Math.round(r.duration * 1000);
  return cand;
}

/**
 * LRCLIB client (public API, no key). Exact lookup first, then a search; the caller ranks the results.
 * Network access is injected so tests can run without a network.
 */
export class LrclibProvider implements LyricsProvider {
  readonly name = "LRCLIB";
  constructor(
    private readonly fetchFn: FetchLike,
    private readonly userAgent = "Sonora (https://github.com/sonora-app)",
    /** Address of an LRCLIB-compatible server chosen by the user; undefined means the public one. */
    private readonly customBase: () => string | undefined = () => undefined,
  ) {}

  private base(): string {
    return this.customBase() || BASE;
  }

  async search(query: TrackQuery, signal?: AbortSignal): Promise<LyricsCandidate[]> {
    const headers = { "Lrclib-Client": this.userAgent };
    const out = new Map<string, LyricsCandidate>();

    const exact = async (): Promise<void> => {
      if (query.durationMs === undefined) return;
      const p = new URLSearchParams({
        track_name: query.title,
        artist_name: query.artist,
        duration: String(Math.round(query.durationMs / 1000)),
      });
      if (query.album) p.set("album_name", query.album);
      const res = await this.fetchFn(`${this.base()}/get?${p}`, { headers, signal });
      if (res.ok) {
        const c = toCandidate((await res.json()) as LrclibRecord);
        if (c) out.set(c.providerId, c);
      } else if (res.status !== 404) {
        throw new Error(`LRCLIB responded ${res.status}`);
      }
    };
    const search = async (): Promise<void> => {
      const sp = new URLSearchParams({ track_name: query.title, artist_name: query.artist });
      const res = await this.fetchFn(`${this.base()}/search?${sp}`, { headers, signal });
      if (!res.ok) throw new Error(`LRCLIB responded ${res.status}`);
      const body = (await res.json()) as unknown;
      if (Array.isArray(body)) {
        for (const rec of body) {
          const c = toCandidate(rec as LrclibRecord);
          if (c && !out.has(c.providerId)) out.set(c.providerId, c);
        }
      }
    };

    // Both requests go out together (roughly halves the wait). Either one succeeding is enough;
    // an exact hit is kept first so ranking ties favour it.
    const [e, s] = await Promise.allSettled([exact(), search()]);
    if (out.size === 0) {
      const failure = [e, s].find((r): r is PromiseRejectedResult => r.status === "rejected");
      if (failure) throw failure.reason instanceof Error ? failure.reason : new Error(String(failure.reason));
    }
    return [...out.values()];
  }
}
