import AsyncStorage from "@react-native-async-storage/async-storage";
import { localProvider, notConnectedReason, unavailableProvider, UnifiedSearch } from "@sonora/core/search/unified";
import { youtubeMusicProvider } from "@sonora/core/providers/ytmusic";
import { libraryStore } from "../state/library";
import { innertube, isYoutubeMusicEnabled } from "./youtubeMusic";

const HISTORY_KEY = "sonora.searchHistory.v1";

/**
 * The one search used by the app. "This device" always works; YouTube Music works once the person turns it on in
 * Settings. The other streaming sources are listed as unavailable with the real reason; no provider is faked.
 */
export const unifiedSearch = new UnifiedSearch([
  localProvider(() => libraryStore.get().tracks),
  unavailableProvider("spotify", "Spotify", notConnectedReason("spotify")),
  unavailableProvider("soundcloud", "SoundCloud", notConnectedReason("soundcloud")),
  youtubeMusicProvider({ client: innertube, isEnabled: isYoutubeMusicEnabled }),
]);

let loaded = false;
export async function loadSearchHistory(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) unifiedSearch.restoreHistory(parsed.filter((x): x is string => typeof x === "string"));
  } catch {
    // unreadable history is ignored
  }
}
export function saveSearchHistory(): void {
  AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(unifiedSearch.history())).catch(() => undefined);
}
export function clearSearchHistory(): void {
  unifiedSearch.clearHistory();
  saveSearchHistory();
}
