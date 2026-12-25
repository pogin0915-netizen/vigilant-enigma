/*
 * Sonora: models for the YouTube Music (Innertube) client.
 *
 * Adapted from InnerTune (https://github.com/z-huang/InnerTune), innertube module:
 *   models/YTItem.kt, pages/SearchPage.kt (SearchResult), models/response/PlayerResponse.kt
 * InnerTune is Copyright (C) Zion Huang and InnerTune contributors, licensed under the GNU GPL v3.0.
 * Modified by Sonora on 2026-12-25: translated from Kotlin to TypeScript; reduced to the fields Sonora uses;
 * playlists are not modelled. See docs/INNERTUNE_ATTRIBUTION.md.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */

export interface YtArtistRef {
  name: string;
  /** Browse id of the artist page, when the result links to one. */
  id?: string | undefined;
}

export interface YtAlbumRef {
  name: string;
  id: string;
}

export interface YtSong {
  kind: "song";
  /** The YouTube video id (11 characters). */
  id: string;
  title: string;
  artists: YtArtistRef[];
  album?: YtAlbumRef | undefined;
  /** Length in seconds when the result shows one. */
  durationSec?: number | undefined;
  thumbnail?: string | undefined;
  explicit: boolean;
}

export interface YtAlbum {
  kind: "album";
  browseId: string;
  playlistId?: string | undefined;
  title: string;
  artists: YtArtistRef[];
  year?: number | undefined;
  thumbnail?: string | undefined;
  explicit: boolean;
}

export interface YtArtist {
  kind: "artist";
  id: string;
  name: string;
  thumbnail?: string | undefined;
}

export type YtItem = YtSong | YtAlbum | YtArtist;

export type SearchFilter = "songs" | "albums" | "artists";

export interface Page<T> {
  items: T[];
  /** Pass to `searchMore` for the next page. */
  continuation?: string | undefined;
}

export interface Suggestions {
  queries: string[];
  items: YtItem[];
}

export interface AlbumInfo {
  album: YtAlbum;
  songs: YtSong[];
}

/** A streamable audio file chosen from a player response. */
export interface ResolvedStream {
  url: string;
  /** Headers the player must send with the stream request (the client's user agent). */
  headers: Record<string, string>;
  mimeType: string;
  itag: number;
  bitrate: number;
  /** Epoch ms after which the URL stops working. */
  expiresAt: number;
  durationMs?: number | undefined;
  loudnessDb?: number | undefined;
  /** Which client profile produced the answer. */
  client: string;
}
