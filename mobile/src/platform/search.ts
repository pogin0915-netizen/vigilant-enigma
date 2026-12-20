import AsyncStorage from "@react-native-async-storage/async-storage";
import { localProvider, notConnectedReason, unavailableProvider, UnifiedSearch } from "@sonora/core/search/unified";
import { libraryStore } from "../state/library";

const HISTORY_KEY = "sonora.searchHistory.v1";

/**
 * The one search used by the app. Only "This device" can be searched in this build. The streaming sources are
 * listed as unavailable with the real reason; no provider is faked and nothing is scraped.
 */
export const unifiedSearch = new UnifiedSearch([
  localProvider(() => libraryStore.get().tracks),
  unavailableProvider("spotify", "Spotify", notConnectedReason("spotify")),
  unavailableProvider("soundcloud", "SoundCloud", notConnectedReason("soundcloud")),
  unavailableProvider("youtube", "YouTube Music", notConnectedReason("youtube")),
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
