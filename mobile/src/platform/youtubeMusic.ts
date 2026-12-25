/*
 * Sonora (Android): the YouTube Music client instance and its stream cache.
 * The client itself is src/core/innertube, adapted from InnerTune (GPL-3.0); see docs/INNERTUNE_ATTRIBUTION.md.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { Innertube, type FetchLike } from "@sonora/core/innertube";
import { StreamResolver } from "@sonora/core/playback/remotePlay";
import { settingsStore } from "../state/settings";

/** "en-US" -> { hl: "en", gl: "US" }; anything unreadable falls back to the client's default. */
function deviceLocale(): { hl: string; gl: string } | undefined {
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale;
    const m = /^([a-z]{2,3})(?:-[A-Za-z]{4})?(?:-([A-Z]{2}))?/.exec(tag);
    if (m?.[1] && m[2]) return { hl: m[1], gl: m[2] };
  } catch {
    /* no Intl: use the default */
  }
  return undefined;
}

const nativeFetch: FetchLike = (url, init) => fetch(url, init as RequestInit);

export const innertube = new Innertube({ fetch: nativeFetch, ...(deviceLocale() ? { locale: deviceLocale()! } : {}) });

export const streamResolver = new StreamResolver({ resolve: (videoId, signal) => innertube.resolveStream(videoId, { signal }) });

export const isYoutubeMusicEnabled = (): boolean => settingsStore.get().youtubeMusic;
