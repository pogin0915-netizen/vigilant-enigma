/*
 * Sonora: YouTube Music (Innertube) client.
 *
 * Adapted from InnerTune (https://github.com/z-huang/InnerTune), innertube module:
 *   InnerTube.kt (request building: endpoints, headers, bodies), YouTube.kt (search, searchContinuation,
 *   searchSuggestions, album, albumSongs, player with its IOS -> TVHTML5 fallback; SearchFilter values)
 * Copyright (C) Zion Huang and InnerTune contributors, GNU GPL v3.0.
 * InnerTune notes that YouTube.kt is itself "Modified from ViMusic" (https://github.com/vfsfitvnm/ViMusic).
 *
 * Modified by Sonora on 2026-12-25:
 *  - translated from Kotlin (ktor) to TypeScript on top of an injectable `fetch`;
 *  - added request timeouts, cancellation, an in-memory search cache, and typed errors;
 *  - removed login/cookie support entirely (no cookie, SAPISID or Authorization header is ever sent);
 *  - removed the Piped fallback that InnerTune uses when YouTube refuses to play a song, because it would route
 *    Sonora's playback through a third-party server;
 *  - the web client's API key, client version and anonymous visitor id are read from music.youtube.com at run time
 *    instead of being hard-coded;
 *  - get_queue, transcript, home, artist pages, account menu and playlists were not ported.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { buildContext, DEFAULT_LOCALE, IOS, requestHeaders, TVHTML5, WEB_REMIX, type ClientProfile, type Locale } from "./clients";
import { InnertubeError } from "./errors";
import { parseJson, send, type FetchLike } from "./http";
import { isVideoId, parseAlbumHeader, parseAlbumSongs, parseAlbumSongsContinuation, parseSearchContinuation, parseSearchPage, parseSuggestions } from "./parse";
import { chooseAudioFormat, parsePlayerResponse } from "./player";
import { parseSession, type Session } from "./session";
import type { AlbumInfo, Page, ResolvedStream, SearchFilter, Suggestions, YtItem, YtSong } from "./types";

const BASE = "https://music.youtube.com/youtubei/v1/";
const PAGE = "https://music.youtube.com/";
/** For fetching the music.youtube.com page only; the API calls use the client profiles' own user agents. */
const BOOTSTRAP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** Search filter blobs, from YouTube.kt `SearchFilter`. */
const FILTER: Record<SearchFilter, string> = {
  songs: "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D",
  albums: "EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D",
  artists: "EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D",
};

export interface InnertubeOptions {
  fetch: FetchLike;
  now?: () => number;
  locale?: Locale;
  /** Per request. */
  timeoutMs?: number;
  searchCacheTtlMs?: number;
  searchCacheMax?: number;
  /** Optional diagnostics sink; never receives full URLs or response bodies. */
  log?: (message: string) => void;
}

export interface CallOptions {
  signal?: AbortSignal | undefined;
}

export type Quality = "high" | "low";

const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();
const encode = (s: string): string => encodeURIComponent(s);

export class Innertube {
  private readonly fetcher: FetchLike;
  private readonly now: () => number;
  private readonly locale: Locale;
  private readonly timeoutMs: number;
  private readonly ttl: number;
  private readonly max: number;
  private readonly log: (m: string) => void;
  private readonly searchCache = new Map<string, { at: number; page: Page<YtItem> }>();
  private sessionValue: { at: number; value: Session; ok: boolean } | undefined;

  constructor(opts: InnertubeOptions) {
    this.fetcher = opts.fetch;
    this.now = opts.now ?? Date.now;
    this.locale = opts.locale ?? DEFAULT_LOCALE;
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.ttl = opts.searchCacheTtlMs ?? 5 * 60_000;
    this.max = opts.searchCacheMax ?? 50;
    this.log = opts.log ?? (() => undefined);
  }

  clearCache(): void {
    this.searchCache.clear();
    this.sessionValue = undefined;
  }

  // ---- session -------------------------------------------------------------------------------------

  /**
   * The web client's key, version and visitor id, read from the site once and kept for 6 hours. A failure is
   * remembered for a minute so a dead connection does not slow every search; requests then go out without them.
   */
  private async session(signal: AbortSignal | undefined): Promise<Session> {
    const cur = this.sessionValue;
    if (cur && this.now() - cur.at < (cur.ok ? 6 * 3_600_000 : 60_000)) return cur.value;
    try {
      const html = await send(this.fetcher, PAGE, { method: "GET", headers: { "User-Agent": BOOTSTRAP_UA, "Accept-Language": this.locale.hl } }, { timeoutMs: this.timeoutMs, signal });
      const value = parseSession(html);
      const ok = value.apiKey !== undefined;
      this.sessionValue = { at: this.now(), value, ok };
      if (!ok) this.log("session: the page did not contain the web client settings");
      return value;
    } catch (e) {
      if (e instanceof InnertubeError && e.kind === "aborted") throw e;
      this.log(`session: ${e instanceof Error ? e.message : "failed"}`);
      this.sessionValue = { at: this.now(), value: {}, ok: false };
      return {};
    }
  }

  private async post(path: string, profile: ClientProfile, body: Record<string, unknown>, opts: CallOptions, extra: { videoId?: string; query?: Record<string, string> } = {}): Promise<unknown> {
    const s = await this.session(opts.signal);
    const clientVersion = profile === WEB_REMIX ? s.clientVersion : undefined;
    const context = buildContext(profile, this.locale, { visitorData: s.visitorData, clientVersion, videoId: extra.videoId });
    const query: string[] = [];
    if (s.apiKey) query.push(`key=${encode(s.apiKey)}`);
    query.push("prettyPrint=false");
    for (const [k, v] of Object.entries(extra.query ?? {})) query.push(`${k}=${encode(v)}`);
    const headers = requestHeaders({ ...profile, clientVersion: clientVersion ?? profile.clientVersion });
    const text = await send(this.fetcher, `${BASE}${path}?${query.join("&")}`, { method: "POST", headers, body: JSON.stringify({ context, ...body }) }, { timeoutMs: this.timeoutMs, signal: opts.signal });
    return parseJson(text);
  }

  // ---- search --------------------------------------------------------------------------------------

  /** Search one kind of result. Cached for a few minutes per query and filter. */
  async search(query: string, filter: SearchFilter, opts: CallOptions = {}): Promise<Page<YtItem>> {
    const q = query.trim();
    if (q === "") return { items: [] };
    const key = `${filter}\u0000${norm(q)}`;
    const hit = this.searchCache.get(key);
    if (hit && this.now() - hit.at < this.ttl) return hit.page;
    const json = await this.post("search", WEB_REMIX, { query: q, params: FILTER[filter] }, opts);
    const page = parseSearchPage(json);
    // Only a readable answer is cached; an empty page from a changed interface would otherwise stick for minutes.
    if (page.items.length > 0) {
      this.searchCache.delete(key);
      this.searchCache.set(key, { at: this.now(), page });
      while (this.searchCache.size > this.max) {
        const oldest = this.searchCache.keys().next().value;
        if (oldest === undefined) break;
        this.searchCache.delete(oldest);
      }
    }
    return page;
  }

  async searchSongs(query: string, opts: CallOptions = {}): Promise<Page<YtSong>> {
    const page = await this.search(query, "songs", opts);
    return { items: page.items.filter((i): i is YtSong => i.kind === "song"), continuation: page.continuation };
  }

  /** The next page of a search, using the `continuation` of the previous one. */
  async searchMore(continuation: string, opts: CallOptions = {}): Promise<Page<YtItem>> {
    const json = await this.post("search", WEB_REMIX, {}, opts, { query: { continuation, ctoken: continuation } });
    return parseSearchContinuation(json);
  }

  async suggestions(query: string, opts: CallOptions = {}): Promise<Suggestions> {
    const q = query.trim();
    if (q === "") return { queries: [], items: [] };
    return parseSuggestions(await this.post("music/get_search_suggestions", WEB_REMIX, { input: q }, opts));
  }

  // ---- albums --------------------------------------------------------------------------------------

  /** An album's details and track list (up to 10 pages of tracks). */
  async album(browseId: string, opts: CallOptions = {}): Promise<AlbumInfo> {
    if (!/^MPRE[A-Za-z0-9_-]{4,40}$/.test(browseId)) throw new InnertubeError("parse", "That is not an album id.");
    const header = await this.post("browse", WEB_REMIX, { browseId }, opts);
    const album = parseAlbumHeader(header, browseId);
    if (!album?.playlistId) throw new InnertubeError("parse", "YouTube Music sent an album page Sonora could not read.");
    let page = parseAlbumSongs(await this.post("browse", WEB_REMIX, { browseId: `VL${album.playlistId}` }, opts), album);
    const songs = [...page.items];
    for (let i = 0; i < 9 && page.continuation; i++) {
      const json = await this.post("browse", WEB_REMIX, {}, opts, { query: { continuation: page.continuation, ctoken: page.continuation, type: "next" } });
      page = parseAlbumSongsContinuation(json, album);
      songs.push(...page.items);
    }
    return { album, songs };
  }

  // ---- playback ------------------------------------------------------------------------------------

  /**
   * Ask YouTube for a playable audio file for one video, trying the IOS client and then the embedded TV client
   * (InnerTune's order without its Piped last resort). Throws `InnertubeError`; it never returns a stream that
   * was not offered by YouTube, and never one outside googlevideo.com.
   */
  async resolveStream(videoId: string, opts: CallOptions & { quality?: Quality } = {}): Promise<ResolvedStream> {
    if (!isVideoId(videoId)) throw new InnertubeError("unplayable", "That is not a valid YouTube Music song id.");
    let reason: string | undefined;
    let ciphered = false;
    let lastHttp: InnertubeError | undefined;
    for (const profile of [IOS, TVHTML5]) {
      let json: unknown;
      try {
        json = await this.post("player", profile, { videoId, contentCheckOk: true }, opts, { videoId });
      } catch (e) {
        // No connection, a timeout or a cancel will not be fixed by trying another client.
        if (e instanceof InnertubeError && e.kind !== "http" && e.kind !== "parse") throw e;
        lastHttp = e instanceof InnertubeError ? e : undefined;
        continue;
      }
      const info = parsePlayerResponse(json);
      if (!info) {
        reason ??= "YouTube Music sent an answer Sonora could not read.";
        continue;
      }
      if (info.videoId !== undefined && info.videoId !== videoId) {
        reason ??= "YouTube Music answered for a different song.";
        continue;
      }
      if (info.status !== "OK") {
        reason = info.reason ?? `YouTube Music says it cannot play this (${info.status}).`;
        continue;
      }
      const f = chooseAudioFormat(info.formats, opts.quality ?? "high");
      if (!f?.url) {
        if (info.formats.some((x) => x.ciphered)) ciphered = true;
        else reason ??= "YouTube Music offered no audio Sonora can play.";
        continue;
      }
      const ttl = info.expiresInSeconds > 0 ? info.expiresInSeconds : 3600;
      const durationMs = info.lengthSec !== undefined ? info.lengthSec * 1000 : f.approxDurationMs;
      return {
        url: f.url,
        headers: { "User-Agent": profile.userAgent },
        mimeType: f.mimeType.split(";")[0] ?? f.mimeType,
        itag: f.itag,
        bitrate: f.bitrate,
        expiresAt: this.now() + ttl * 1000,
        durationMs,
        loudnessDb: f.loudnessDb,
        client: profile.clientName,
      };
    }
    if (ciphered && !reason) throw new InnertubeError("unsupported", "This song's audio is protected in a way Sonora cannot play yet.");
    if (reason) throw new InnertubeError("unplayable", reason);
    if (lastHttp) throw lastHttp;
    throw new InnertubeError("unplayable", "YouTube Music would not give a stream for this song.");
  }
}
