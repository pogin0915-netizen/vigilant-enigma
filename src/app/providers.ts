import { deezerTracks, spotifyTracks, youtubeTracks } from "@/core/providers/normalize";
import type { ProviderId, Track } from "@/core/providers/types";
import { youtubeMusicProvider } from "@/core/providers/ytmusic";
import { ytStreamUrl } from "@/shared/ytAddress";
import { localProvider, UnifiedSearch, type SearchProvider } from "@/core/search/unified";
import { getBridge, type ProviderResponse, type VaultStatus } from "@/shared/bridge";
import { libraryStore } from "./library";
import { settingsStore } from "./settings";
import { createStore } from "./store";

/** What the Integrations screen and the search page know about the saved keys. Never contains a secret. */
export const vaultStore = createStore<{ loaded: boolean; items: VaultStatus[] }>({ loaded: false, items: [] });

export async function refreshVault(): Promise<void> {
  const b = getBridge();
  const items = b ? await b.vaultList().catch(() => null) : null;
  vaultStore.set({ loaded: true, items: items ?? [] });
}

const vault = (id: "youtube" | "spotify"): VaultStatus | undefined => vaultStore.get().items.find((x) => x.id === id);

async function remote(provider: "deezer" | "youtube" | "spotify", q: string, signal: AbortSignal | undefined, parse: (data: unknown) => Track[]): Promise<Track[]> {
  const b = getBridge();
  if (!b) throw new Error("Search needs the Sonora desktop app.");
  if (signal?.aborted) throw new Error("cancelled");
  const r: ProviderResponse = await b.providerSearch(provider, q);
  if (!r.ok) throw new Error(r.error);
  return parse(r.data);
}

function make(id: ProviderId, name: string, status: () => { available: boolean; reason?: string }, search: (q: string, s?: AbortSignal) => Promise<Track[]>): SearchProvider {
  return { id, name, status, search };
}

const noShell = () => getBridge() === undefined;

/** YouTube Music search runs in the app's main process; the page only sends the words typed. */
const ytClient = {
  async searchSongs(query: string) {
    const b = getBridge();
    if (!b) throw new Error("YouTube Music needs the Sonora desktop app.");
    const r = await b.ytSearch(query);
    if (!r.ok) throw new Error(r.error);
    return { items: r.songs };
  },
};
const baseYt = youtubeMusicProvider({ client: ytClient, isEnabled: () => !noShell() && settingsStore.get().youtubeMusic });
/** The desktop plays a YouTube Music song from sonora-yt://, which the app resolves when the song starts. */
const ytMusic: SearchProvider = { ...baseYt, search: async (q, s) => (await baseYt.search(q, s)).map((t) => ({ ...t, uri: ytStreamUrl(t.providerTrackId) })) };

export const searchProviders: SearchProvider[] = [
  localProvider(() => libraryStore.get().tracks),
  ytMusic,
  make("deezer", "Deezer (30-second previews)", () => (noShell() ? { available: false, reason: "Needs the desktop app." } : { available: true }), (q, s) => remote("deezer", q, s, deezerTracks)),
  make(
    "youtube",
    "YouTube (links only)",
    () => (vault("youtube")?.configured ? { available: true } : { available: false, reason: "Add a YouTube Data API key in Settings > Integrations." }),
    (q, s) => remote("youtube", q, s, youtubeTracks),
  ),
  make(
    "spotify",
    "Spotify (links only)",
    () => {
      const v = vault("spotify");
      if (!v?.configured) return { available: false, reason: "Add your Spotify client ID in Settings > Integrations." };
      if (!v.signedIn) return { available: false, reason: "Sign in to Spotify in Settings > Integrations." };
      return { available: true };
    },
    (q, s) => remote("spotify", q, s, spotifyTracks),
  ),
];

export const unified = new UnifiedSearch(searchProviders, { timeoutMs: 12000 });
