/**
 * "youtube" is the desktop app's link-only YouTube Data API search. "ytmusic" is YouTube Music through the
 * unofficial Innertube interface (the Android app): it can search and, when YouTube allows it, stream full songs.
 */
export type ProviderId = "local" | "spotify" | "soundcloud" | "youtube" | "ytmusic" | "deezer";

/**
 * Whether a provider's terms allow driving synchronized lyric visuals
 * (and audio analysis) from its playback.
 *  - "allowed":    verified permitted
 *  - "prohibited": terms forbid it; feature must stay disabled
 *  - "unverified": not yet checked against current terms; treated as disabled
 */
export type PermissionStatus = "allowed" | "prohibited" | "unverified";

export interface ProviderCapabilities {
  canPlayAudio: boolean;
  canReadPosition: boolean;
  canSeek: boolean;
  canAccessPlaylists: boolean;
  canSearch: boolean;
  canProvideAudioAnalysis: boolean;
  lyricsVisualSync: PermissionStatus;
  /** Human-readable explanation shown in the UI when a feature is unavailable. */
  notes: string[];
}

export interface Track {
  /** Globally unique within Sonora: `${provider}:${providerTrackId}` */
  id: string;
  provider: ProviderId;
  providerTrackId: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs: number;
  isrc?: string;
  artworkUrl?: string;
  /** Link back to the original track (required for attribution on some providers). */
  externalUrl?: string;
  /** Playable location: a file:// or content:// URI for local files, or a short-lived stream URL for YouTube Music. */
  uri?: string;
  /** Headers the player must send when it fetches `uri` (set for YouTube Music streams). */
  uriHeaders?: Record<string, string>;
  /** Epoch ms after which a remote `uri` stops working and must be resolved again. */
  uriExpiresAt?: number;
  /** The playable audio is only a short preview (Deezer: 30 seconds), not the full song. */
  previewOnly?: boolean;
  /** Length of the full song when `durationMs` is only the preview. */
  fullDurationMs?: number;
  explicit?: boolean;
}

export function makeTrackId(provider: ProviderId, providerTrackId: string): string {
  return `${provider}:${providerTrackId}`;
}

/** Minimal contract every provider adapter implements. Optional methods map to capabilities. */
export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly capabilities: ProviderCapabilities;
  search?(query: string, signal?: AbortSignal): Promise<Track[]>;
}
