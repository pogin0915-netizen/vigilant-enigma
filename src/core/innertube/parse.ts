/*
 * Sonora: parsers for YouTube Music (Innertube) search, suggestion and album responses.
 *
 * Adapted from InnerTune (https://github.com/z-huang/InnerTune), innertube module:
 *   YouTube.kt (search, searchContinuation, searchSuggestions, album, albumSongs),
 *   pages/SearchPage.kt, pages/SearchSuggestionPage.kt, pages/AlbumPage.kt,
 *   models/MusicResponsiveListItemRenderer.kt, models/Runs.kt, models/ThumbnailRenderer.kt, utils/Utils.kt (parseTime)
 * Copyright (C) Zion Huang and InnerTune contributors, GNU GPL v3.0.
 * InnerTune notes that YouTube.kt is itself "Modified from ViMusic" (https://github.com/vfsfitvnm/ViMusic).
 *
 * Modified by Sonora on 2026-12-25:
 *  - translated from Kotlin (kotlinx.serialization data classes) to TypeScript functions over untyped JSON, so an
 *    unexpected field never throws: a result that cannot be read is skipped;
 *  - artist and album results no longer require the shuffle/radio/play endpoints (Sonora does not use them);
 *  - the search shelf is the last section that actually holds a music shelf, not blindly the last section;
 *  - the album page takes the album from the page header for every song, instead of dropping songs whose row has no album column;
 *  - video ids are checked (11 URL-safe characters) and only https image links are kept.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import type { AlbumInfo, Page, Suggestions, YtAlbum, YtAlbumRef, YtArtist, YtArtistRef, YtItem, YtSong } from "./types";

type Path = (string | number)[];

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** Safe deep read: `at(json, "a", 0, "b")` is undefined instead of throwing when any step is missing. */
export function at(x: unknown, ...path: Path): unknown {
  let cur = x;
  for (const k of path) {
    if (typeof k === "number") {
      if (!Array.isArray(cur)) return undefined;
      cur = cur[k];
    } else {
      if (!isObj(cur)) return undefined;
      cur = cur[k];
    }
  }
  return cur;
}

const str = (x: unknown): string | undefined => (typeof x === "string" && x !== "" ? x : undefined);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

export interface Run {
  text: string;
  browseId?: string | undefined;
  pageType?: string | undefined;
}

export function toRuns(x: unknown): Run[] {
  return arr(at(x, "runs")).flatMap((r) => {
    const text = at(r, "text");
    if (typeof text !== "string") return [];
    return [{ text, browseId: str(at(r, "navigationEndpoint", "browseEndpoint", "browseId")), pageType: str(at(r, "navigationEndpoint", "browseEndpoint", "browseEndpointContextSupportedConfigs", "browseEndpointContextMusicConfig", "pageType")) }];
  });
}

/** Port of Runs.kt `splitBySeparator`: groups of runs between " • " separators. */
export function splitBySeparator(runs: Run[]): Run[][] {
  const out: Run[][] = [];
  let cur: Run[] = [];
  for (const r of runs) {
    if (r.text === " • ") {
      out.push(cur);
      cur = [];
    } else cur.push(r);
  }
  out.push(cur);
  return out;
}

/** Port of Runs.kt `oddElements`: the 1st, 3rd, 5th... run (the names between "&" and "," separators). */
export const oddElements = (runs: Run[]): Run[] => runs.filter((_, i) => i % 2 === 0);

/** Port of Utils.kt `parseTime`: "3:45" or "1:02:03" to seconds. */
export function parseTime(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const parts = text.split(":").map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (parts.some(Number.isNaN)) return undefined;
  if (parts.length === 2) return (parts[0] as number) * 60 + (parts[1] as number);
  if (parts.length === 3) return (parts[0] as number) * 3600 + (parts[1] as number) * 60 + (parts[2] as number);
  return undefined;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const isVideoId = (s: unknown): s is string => typeof s === "string" && VIDEO_ID.test(s);

const httpsOnly = (u: string | undefined): string | undefined => (u && u.startsWith("https://") ? u : undefined);

function thumbnailOf(renderer: unknown): string | undefined {
  const t = at(renderer, "thumbnail");
  const list = at(t, "musicThumbnailRenderer", "thumbnail", "thumbnails") ?? at(t, "croppedSquareThumbnailRenderer", "thumbnail", "thumbnails");
  const last = arr(list).at(-1);
  return httpsOnly(str(at(last, "url")));
}

const isExplicit = (renderer: unknown): boolean => arr(at(renderer, "badges")).some((b) => at(b, "musicInlineBadgeRenderer", "icon", "iconType") === "MUSIC_EXPLICIT_BADGE");

function columnRuns(renderer: unknown, list: "flexColumns" | "fixedColumns", i: number): Run[] {
  const col = at(renderer, list, i);
  return toRuns(at(col, "musicResponsiveListItemFlexColumnRenderer", "text") ?? at(col, "musicResponsiveListItemFixedColumnRenderer", "text"));
}

const toArtist = (r: Run): YtArtistRef => ({ name: r.text, id: r.browseId });

// ---- item classification (MusicResponsiveListItemRenderer.kt) ------------------------------------------

function pageTypeOf(renderer: unknown): string | undefined {
  return str(at(renderer, "navigationEndpoint", "browseEndpoint", "browseEndpointContextSupportedConfigs", "browseEndpointContextMusicConfig", "pageType"));
}
function isSongRenderer(renderer: unknown): boolean {
  const nav = at(renderer, "navigationEndpoint");
  return nav === undefined || at(nav, "watchEndpoint") !== undefined || at(nav, "watchPlaylistEndpoint") !== undefined;
}
const isArtistRenderer = (r: unknown) => pageTypeOf(r) === "MUSIC_PAGE_TYPE_ARTIST";
const isAlbumRenderer = (r: unknown) => pageTypeOf(r) === "MUSIC_PAGE_TYPE_ALBUM" || pageTypeOf(r) === "MUSIC_PAGE_TYPE_AUDIOBOOK";

// ---- search results (SearchPage.kt toYTItem) ------------------------------------------------------------

/** One row of a filtered search result. Returns undefined for rows that are not a song, album or artist, or are incomplete. */
export function parseSearchItem(renderer: unknown): YtItem | undefined {
  const second = columnRuns(renderer, "flexColumns", 1);
  if (second.length === 0) return undefined;
  const secondary = splitBySeparator(second);
  const title = columnRuns(renderer, "flexColumns", 0)[0]?.text;
  if (!title) return undefined;

  if (isSongRenderer(renderer)) {
    const id = at(renderer, "playlistItemData", "videoId");
    if (!isVideoId(id)) return undefined;
    const first = secondary[0];
    if (!first) return undefined;
    const albumRun = secondary[1]?.[0];
    const album: YtAlbumRef | undefined = albumRun?.browseId ? { name: albumRun.text, id: albumRun.browseId } : undefined;
    return {
      kind: "song",
      id,
      title,
      artists: oddElements(first).map(toArtist),
      album,
      durationSec: parseTime(secondary.at(-1)?.[0]?.text),
      thumbnail: thumbnailOf(renderer),
      explicit: isExplicit(renderer),
    } satisfies YtSong;
  }
  if (isArtistRenderer(renderer)) {
    const id = str(at(renderer, "navigationEndpoint", "browseEndpoint", "browseId"));
    if (!id) return undefined;
    return { kind: "artist", id, name: title, thumbnail: thumbnailOf(renderer) } satisfies YtArtist;
  }
  if (isAlbumRenderer(renderer)) {
    const browseId = str(at(renderer, "navigationEndpoint", "browseEndpoint", "browseId"));
    if (!browseId) return undefined;
    const play = at(renderer, "overlay", "musicItemThumbnailOverlayRenderer", "content", "musicPlayButtonRenderer", "playNavigationEndpoint");
    return {
      kind: "album",
      browseId,
      playlistId: str(at(play, "watchEndpoint", "playlistId") ?? at(play, "watchPlaylistEndpoint", "playlistId")),
      title,
      artists: oddElements(secondary[1] ?? []).map(toArtist),
      year: yearOf(secondary.at(-1)?.[0]?.text),
      thumbnail: thumbnailOf(renderer),
      explicit: isExplicit(renderer),
    } satisfies YtAlbum;
  }
  return undefined;
}

const yearOf = (t: string | undefined): number | undefined => (t && /^\d{4}$/.test(t) ? Number(t) : undefined);

const continuationOf = (list: unknown): string | undefined => str(at(arr(list)[0], "nextContinuationData", "continuation") ?? at(arr(list)[0], "nextRadioContinuationData", "continuation"));

/** First page of a filtered search. Port of YouTube.search. */
export function parseSearchPage(json: unknown): Page<YtItem> {
  const sections = arr(at(json, "contents", "tabbedSearchResultsRenderer", "tabs", 0, "tabRenderer", "content", "sectionListRenderer", "contents"));
  const shelf = [...sections].reverse().map((s) => at(s, "musicShelfRenderer")).find((s) => s !== undefined);
  const items = arr(at(shelf, "contents")).flatMap((c) => {
    const item = parseSearchItem(at(c, "musicResponsiveListItemRenderer"));
    return item ? [item] : [];
  });
  return { items, continuation: continuationOf(at(shelf, "continuations")) };
}

/** Later pages of a search. Port of YouTube.searchContinuation. */
export function parseSearchContinuation(json: unknown): Page<YtItem> {
  const shelf = at(json, "continuationContents", "musicShelfContinuation");
  const items = arr(at(shelf, "contents")).flatMap((c) => {
    const item = parseSearchItem(at(c, "musicResponsiveListItemRenderer"));
    return item ? [item] : [];
  });
  return { items, continuation: continuationOf(at(shelf, "continuations")) };
}

// ---- suggestions (YouTube.searchSuggestions, SearchSuggestionPage.kt) ----------------------------------

function parseSuggestionItem(renderer: unknown): YtItem | undefined {
  const title = columnRuns(renderer, "flexColumns", 0)[0]?.text;
  if (!title) return undefined;
  if (isSongRenderer(renderer)) {
    const id = at(renderer, "playlistItemData", "videoId");
    if (!isVideoId(id)) return undefined;
    const artists = splitBySeparator(columnRuns(renderer, "flexColumns", 1))[1];
    if (!artists) return undefined;
    const albumRun = columnRuns(renderer, "flexColumns", 2)[0];
    return { kind: "song", id, title, artists: oddElements(artists).map(toArtist), album: albumRun?.browseId ? { name: albumRun.text, id: albumRun.browseId } : undefined, thumbnail: thumbnailOf(renderer), explicit: isExplicit(renderer) };
  }
  if (isArtistRenderer(renderer)) {
    const id = str(at(renderer, "navigationEndpoint", "browseEndpoint", "browseId"));
    return id ? { kind: "artist", id, name: title, thumbnail: thumbnailOf(renderer) } : undefined;
  }
  if (isAlbumRenderer(renderer)) {
    const browseId = str(at(renderer, "navigationEndpoint", "browseEndpoint", "browseId"));
    if (!browseId) return undefined;
    const secondary = splitBySeparator(columnRuns(renderer, "flexColumns", 1));
    return { kind: "album", browseId, title, artists: oddElements(secondary[1] ?? []).map(toArtist), year: yearOf(secondary.at(-1)?.[0]?.text), thumbnail: thumbnailOf(renderer), explicit: isExplicit(renderer) };
  }
  return undefined;
}

export function parseSuggestions(json: unknown): Suggestions {
  const contents = arr(at(json, "contents"));
  const queries = arr(at(contents[0], "searchSuggestionsSectionRenderer", "contents")).flatMap((c) => {
    const text = toRuns(at(c, "searchSuggestionRenderer", "suggestion")).map((r) => r.text).join("");
    return text ? [text] : [];
  });
  const items = arr(at(contents[1], "searchSuggestionsSectionRenderer", "contents")).flatMap((c) => {
    const item = parseSuggestionItem(at(c, "musicResponsiveListItemRenderer"));
    return item ? [item] : [];
  });
  return { queries, items };
}

// ---- album (YouTube.album / albumSongs, AlbumPage.kt) --------------------------------------------------

export function parseAlbumHeader(json: unknown, browseId: string): YtAlbum | undefined {
  const header = at(json, "contents", "twoColumnBrowseResultsRenderer", "tabs", 0, "tabRenderer", "content", "sectionListRenderer", "contents", 0, "musicResponsiveHeaderRenderer");
  const title = toRuns(at(header, "title"))[0]?.text;
  if (!title) return undefined;
  const canonical = str(at(json, "microformat", "microformatDataRenderer", "urlCanonical"));
  const thumbs = arr(at(header, "thumbnail", "musicThumbnailRenderer", "thumbnail", "thumbnails"));
  return {
    kind: "album",
    browseId,
    playlistId: canonical?.includes("=") ? canonical.slice(canonical.lastIndexOf("=") + 1) : undefined,
    title,
    artists: oddElements(toRuns(at(header, "straplineTextOne"))).map(toArtist),
    year: yearOf(toRuns(at(header, "subtitle")).at(-1)?.text),
    thumbnail: httpsOnly(str(at(thumbs.at(-1), "url"))),
    explicit: false,
  };
}

function parseAlbumSong(renderer: unknown, album: YtAlbum): YtSong | undefined {
  const id = at(renderer, "playlistItemData", "videoId");
  if (!isVideoId(id)) return undefined;
  const title = columnRuns(renderer, "flexColumns", 0)[0]?.text;
  const artistRuns = columnRuns(renderer, "flexColumns", 1);
  if (!title || artistRuns.length === 0) return undefined;
  return {
    kind: "song",
    id,
    title,
    artists: oddElements(artistRuns).map(toArtist),
    album: { name: album.title, id: album.browseId },
    durationSec: parseTime(columnRuns(renderer, "fixedColumns", 0)[0]?.text),
    thumbnail: thumbnailOf(renderer) ?? album.thumbnail,
    explicit: isExplicit(renderer),
  };
}

/** The songs on the first page of an album's track list (the `VL<playlistId>` browse). */
export function parseAlbumSongs(json: unknown, album: YtAlbum): Page<YtSong> {
  const shelf = at(json, "contents", "twoColumnBrowseResultsRenderer", "secondaryContents", "sectionListRenderer", "contents", 0, "musicPlaylistShelfRenderer");
  const items = arr(at(shelf, "contents")).flatMap((c) => {
    const s = parseAlbumSong(at(c, "musicResponsiveListItemRenderer"), album);
    return s ? [s] : [];
  });
  return { items, continuation: continuationOf(at(shelf, "continuations")) };
}

export function parseAlbumSongsContinuation(json: unknown, album: YtAlbum): Page<YtSong> {
  const shelf = at(json, "continuationContents", "musicPlaylistShelfContinuation");
  const items = arr(at(shelf, "contents")).flatMap((c) => {
    const s = parseAlbumSong(at(c, "musicResponsiveListItemRenderer"), album);
    return s ? [s] : [];
  });
  return { items, continuation: continuationOf(at(shelf, "continuations")) };
}

export type { AlbumInfo };
