import { getCapabilities } from "../providers/capabilities";
import type { ProviderId, Track } from "../providers/types";

/**
 * One search box over several sources. Each source reports honestly whether it can be searched; a source
 * that is not connected is listed as unavailable with the reason, never silently skipped and never faked.
 * A failure in one source never hides results from another. Nothing here scrapes a website.
 */
export interface ProviderStatus {
  available: boolean;
  /** Shown to the person when not available. */
  reason?: string;
}

export interface SearchProvider {
  readonly id: ProviderId;
  readonly name: string;
  status(): ProviderStatus;
  search(query: string, signal?: AbortSignal): Promise<Track[]>;
  /**
   * The source already ranks its results (a streaming catalogue). They are kept even when the words do not appear
   * in the title or artist (a corrected spelling, an alias), and keep the source's own order between ties.
   */
  readonly ranked?: boolean;
}

export interface SearchFilters {
  /** Limit to these sources; undefined or empty means all available. */
  providers?: readonly ProviderId[];
  minDurationMs?: number;
  maxDurationMs?: number;
  /** Case-insensitive "contains" on the first artist / album. */
  artist?: string;
  album?: string;
}

export interface ProviderResult {
  id: ProviderId;
  name: string;
  state: "ok" | "unavailable" | "error" | "skipped";
  /** Why it is unavailable, skipped or failed. */
  message?: string;
  tracks: Track[];
}

export interface SearchOutcome {
  query: string;
  results: ProviderResult[];
  /** All tracks from available sources, best match first, after filters. */
  merged: Track[];
  fromCache: boolean;
}

export const norm = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

/** Higher is better; 0 means no match. Title match counts most, then artist, then album. */
export function relevance(t: Track, query: string): number {
  const q = norm(query);
  if (q === "") return 0;
  const title = norm(t.title);
  const artist = norm(t.artists.join(" "));
  const album = norm(t.album ?? "");
  let s = 0;
  if (title === q) s += 100;
  else if (title.startsWith(q)) s += 70;
  else if (title.split(" ").some((w) => w.startsWith(q))) s += 50;
  else if (title.includes(q)) s += 35;
  if (artist === q) s += 60;
  else if (artist.includes(q)) s += 30;
  if (album.includes(q)) s += 12;
  if (s === 0) {
    // every word of the query appears somewhere
    const words = q.split(" ");
    const hay = `${title} ${artist} ${album}`;
    if (words.length > 1 && words.every((w) => hay.includes(w))) s += 20;
  }
  return s;
}

export function applyFilters(tracks: readonly Track[], f: SearchFilters): Track[] {
  const artist = f.artist ? norm(f.artist) : "";
  const album = f.album ? norm(f.album) : "";
  return tracks.filter((t) => {
    if (f.minDurationMs !== undefined && t.durationMs < f.minDurationMs) return false;
    if (f.maxDurationMs !== undefined && t.durationMs > f.maxDurationMs) return false;
    if (artist && !norm(t.artists[0] ?? "").includes(artist)) return false;
    if (album && !norm(t.album ?? "").includes(album)) return false;
    return true;
  });
}

export interface UnifiedOptions {
  cacheTtlMs?: number;
  cacheMax?: number;
  timeoutMs?: number;
  historyMax?: number;
  now?: () => number;
}

export class UnifiedSearch {
  private readonly cache = new Map<string, { at: number; results: ProviderResult[] }>();
  private historyList: string[] = [];
  private readonly ttl: number;
  private readonly max: number;
  private readonly timeout: number;
  private readonly histMax: number;
  private readonly now: () => number;

  constructor(
    private readonly providers: readonly SearchProvider[],
    opts: UnifiedOptions = {},
  ) {
    this.ttl = opts.cacheTtlMs ?? 60_000;
    this.max = opts.cacheMax ?? 40;
    this.timeout = opts.timeoutMs ?? 8000;
    this.histMax = opts.historyMax ?? 20;
    this.now = opts.now ?? Date.now;
  }

  /** What each source can do right now, for the settings/search screen. */
  statuses(): { id: ProviderId; name: string; status: ProviderStatus }[] {
    return this.providers.map((p) => ({ id: p.id, name: p.name, status: p.status() }));
  }

  history(): string[] {
    return [...this.historyList];
  }
  clearHistory(): void {
    this.historyList = [];
  }
  clearCache(): void {
    this.cache.clear();
  }
  cacheSize(): number {
    return this.cache.size;
  }
  restoreHistory(list: readonly string[]): void {
    this.historyList = list.filter((x) => typeof x === "string").slice(0, this.histMax);
  }

  private remember(q: string): void {
    const n = q.trim();
    if (!n) return;
    this.historyList = [n, ...this.historyList.filter((h) => norm(h) !== norm(n))].slice(0, this.histMax);
  }

  async run(query: string, filters: SearchFilters = {}, signal?: AbortSignal, opts: { recordHistory?: boolean } = {}): Promise<SearchOutcome> {
    const q = query.trim();
    if (q === "") return { query: q, results: [], merged: [], fromCache: false };
    if (opts.recordHistory !== false) this.remember(q);
    const wanted = filters.providers && filters.providers.length > 0 ? new Set(filters.providers) : undefined;
    // A source the person left out is not asked at all (a slow streaming source must not delay a phone-only search).
    // The cache key records which sources were asked and which were switched on, so turning a source on takes effect at once.
    const asked = this.providers.filter((p) => !wanted || wanted.has(p.id));
    const key = `${norm(q)}\u0000${asked.map((p) => `${p.id}${p.status().available ? "+" : "-"}`).join(",")}`;
    const hit = this.cache.get(key);
    let results: ProviderResult[];
    let fromCache = false;
    if (hit && this.now() - hit.at < this.ttl) {
      results = hit.results;
      fromCache = true;
    } else {
      results = await Promise.all(this.providers.map((p) => (asked.includes(p) ? this.one(p, q, signal) : Promise.resolve({ id: p.id, name: p.name, tracks: [] as Track[], state: "skipped" as const, message: "Not selected in the filter." }))));
      // Only cache complete answers, so a temporary failure is retried on the next search.
      if (results.every((r) => r.state !== "error")) {
        this.cache.delete(key);
        this.cache.set(key, { at: this.now(), results });
        while (this.cache.size > this.max) {
          const oldest = this.cache.keys().next().value;
          if (oldest === undefined) break;
          this.cache.delete(oldest);
        }
      }
    }
    const shown = results.map((r) => {
      if (wanted && !wanted.has(r.id)) return { ...r, state: "skipped" as const, tracks: [], message: "Not selected in the filter." };
      return { ...r, tracks: applyFilters(r.tracks, filters) };
    });
    const seen = new Set<string>();
    const rankedIds = new Set(this.providers.filter((p) => p.ranked).map((p) => p.id));
    const merged = shown
      .flatMap((r) => r.tracks.map((t, rank) => ({ t, rank: rankedIds.has(r.id) ? rank : undefined })))
      .filter((x) => (seen.has(x.t.id) ? false : (seen.add(x.t.id), true)))
      .map((x) => ({ ...x, s: x.rank === undefined ? relevance(x.t, q) : Math.max(1, relevance(x.t, q)) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || (a.rank !== undefined && b.rank !== undefined ? a.rank - b.rank : a.t.title.localeCompare(b.t.title)))
      .map((x) => x.t);
    return { query: q, results: shown, merged, fromCache };
  }

  private async one(p: SearchProvider, q: string, signal?: AbortSignal): Promise<ProviderResult> {
    const base = { id: p.id, name: p.name, tracks: [] as Track[] };
    const st = p.status();
    if (!st.available) return { ...base, state: "unavailable", message: st.reason ?? "Not connected." };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error("took too long")), this.timeout);
      });
      const tracks = await Promise.race([p.search(q, signal), timeout]);
      return { ...base, state: "ok", tracks };
    } catch (e) {
      return { ...base, state: "error", message: e instanceof Error ? e.message : "failed" };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

/** A source that is not connected. Its status carries the real reason from the capability table. */
export function unavailableProvider(id: ProviderId, name: string, reason: string): SearchProvider {
  return { id, name, status: () => ({ available: false, reason }), search: () => Promise.resolve([]) };
}

/** Searches an in-memory list (the songs on this device). */
export function localProvider(getTracks: () => readonly Track[]): SearchProvider {
  return {
    id: "local",
    name: "This device",
    status: () => ({ available: true }),
    search: (q) => Promise.resolve(getTracks().filter((t) => relevance(t, q) > 0)),
  };
}

/** Reason text for streaming sources, taken from what the app has actually implemented and verified. */
export function notConnectedReason(id: Exclude<ProviderId, "local">): string {
  const c = getCapabilities(id);
  const base =
    id === "youtube"
      ? "No YouTube integration exists yet."
      : id === "ytmusic"
        ? "YouTube Music is turned off. Turn it on to search it and play its songs."
        : id === "deezer"
        ? "Deezer search is not connected in this build."
        : `${id === "spotify" ? "Spotify" : "SoundCloud"} search is not connected: it needs your own developer client ID, and none is configured in this build.`;
  return [base, ...c.notes].join(" ");
}
