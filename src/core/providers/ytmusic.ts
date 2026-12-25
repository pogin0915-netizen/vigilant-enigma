/*
 * Sonora: YouTube Music provider adapter (search results to Sonora tracks).
 * Written for Sonora on top of the Innertube client in ../innertube, which is adapted from InnerTune
 * (https://github.com/z-huang/InnerTune, GNU GPL v3.0). This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { describeError, type Innertube, type ResolvedStream, type YtSong } from "../innertube";
import type { ProviderStatus, SearchProvider } from "../search/unified";
import { makeTrackId, type Track } from "./types";

export const YTMUSIC_OFF_REASON = "YouTube Music is turned off. Turn it on to search it and play its songs. It uses YouTube's unofficial interface, so it can stop working at any time.";

export function songToTrack(s: YtSong): Track {
  const t: Track = {
    id: makeTrackId("ytmusic", s.id),
    provider: "ytmusic",
    providerTrackId: s.id,
    title: s.title,
    artists: s.artists.map((a) => a.name),
    // Search rows usually show a length. When they do not, 0 is kept (never a guess) and the real length is
    // filled in from the stream answer when the song is played.
    durationMs: s.durationSec !== undefined ? s.durationSec * 1000 : 0,
    externalUrl: `https://music.youtube.com/watch?v=${s.id}`,
    explicit: s.explicit,
  };
  if (s.album) t.album = s.album.name;
  if (s.thumbnail) t.artworkUrl = s.thumbnail;
  return t;
}

/** A copy of the track that can be played now. The original (a search result) is left untouched. */
export function withStream(track: Track, stream: ResolvedStream): Track {
  return {
    ...track,
    uri: stream.url,
    uriHeaders: stream.headers,
    uriExpiresAt: stream.expiresAt,
    durationMs: stream.durationMs ?? track.durationMs,
  };
}

export function youtubeMusicProvider(deps: { client: Pick<Innertube, "searchSongs">; isEnabled: () => boolean }): SearchProvider {
  return {
    id: "ytmusic",
    name: "YouTube Music",
    ranked: true,
    status: (): ProviderStatus => (deps.isEnabled() ? { available: true } : { available: false, reason: YTMUSIC_OFF_REASON }),
    async search(query, signal) {
      try {
        const page = await deps.client.searchSongs(query, { signal });
        return page.items.map(songToTrack);
      } catch (e) {
        throw new Error(describeError(e));
      }
    },
  };
}
