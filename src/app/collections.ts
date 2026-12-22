import { addToPlaylist, createPlaylist, deletePlaylist, describePlaylist, importPlaylist, moveInPlaylist, pushSearch, recordPlay, removeFromPlaylist, renamePlaylist, sanitizeFavorites, sanitizeHistory, sanitizePlaylists, sanitizeSearches, sanitizeSession, toggleFavorite, type HistoryEntry, type Playlist, type SessionDoc } from "@/core/library/collections";
import { isPlayable } from "@/core/providers/normalize";
import type { Track } from "@/core/providers/types";
import { libraryStore } from "./library";
import { engine } from "./player";
import { createStore } from "./store";
import { persistDoc, readDoc, writeDoc } from "./userData";

export const playlistsStore = createStore<{ playlists: Playlist[] }>({ playlists: [] });
export const favoritesStore = createStore<{ tracks: Track[] }>({ tracks: [] });
export const historyStore = createStore<{ entries: HistoryEntry[] }>({ entries: [] });
export const searchesStore = createStore<{ list: string[] }>({ list: [] });
export const toastStore = createStore<{ text: string; id: number } | { text: ""; id: 0 }>({ text: "", id: 0 });

let toastSeq = 0;
export const toast = (text: string): void => toastStore.set({ text, id: ++toastSeq } as never);

export const playlists = {
  create(name: string): Playlist | undefined {
    const r = createPlaylist(playlistsStore.get().playlists, name);
    if (r) playlistsStore.set({ playlists: r.list });
    return r?.playlist;
  },
  rename: (id: string, name: string) => playlistsStore.set((s) => ({ playlists: renamePlaylist(s.playlists, id, name) })),
  describe: (id: string, text: string) => playlistsStore.set((s) => ({ playlists: describePlaylist(s.playlists, id, text) })),
  remove: (id: string) => playlistsStore.set((s) => ({ playlists: deletePlaylist(s.playlists, id) })),
  add(id: string, tracks: readonly Track[]): number {
    const r = addToPlaylist(playlistsStore.get().playlists, id, tracks);
    playlistsStore.set({ playlists: r.list });
    return r.added;
  },
  removeAt: (id: string, i: number) => playlistsStore.set((s) => ({ playlists: removeFromPlaylist(s.playlists, id, i) })),
  move: (id: string, from: number, to: number) => playlistsStore.set((s) => ({ playlists: moveInPlaylist(s.playlists, id, from, to) })),
  /** Creates a playlist from the text of an exported file. */
  importText(text: string): { ok: true; playlist: Playlist; skipped: number } | { ok: false; error: string } {
    const r = importPlaylist(text);
    if (!r.ok) return r;
    const made = playlists.create(r.name);
    if (!made) return { ok: false, error: "Could not create the playlist (name empty or too many playlists)." };
    playlists.add(made.id, r.tracks);
    return { ok: true, playlist: playlistsStore.get().playlists.find((p) => p.id === made.id) ?? made, skipped: r.skipped };
  },
};

export const favorites = {
  toggle: (t: Track) => favoritesStore.set((s) => ({ tracks: toggleFavorite(s.tracks, t) })),
  has: (list: readonly Track[], t: Track) => list.some((x) => x.id === t.id),
};

export const searches = {
  push: (q: string) => searchesStore.set((s) => ({ list: pushSearch(s.list, q) })),
  clear: () => searchesStore.set({ list: [] }),
};

// --- last session (queue and position) ------------------------------------------------------------------------------------

let pendingResume: { trackId: string; positionMs: number } | undefined;

function snapshotSession(): SessionDoc | undefined {
  const q = engine.getState().queue;
  if (q.items.length === 0) return undefined;
  return { queue: [...q.items], index: Math.max(0, q.currentIndex), positionMs: Math.round(engine.clock.getPositionMs()), shuffle: q.shuffle, repeat: q.repeat };
}

let sessionTimer: ReturnType<typeof setInterval> | undefined;

function installSessionSaver(): void {
  const save = () => {
    const s = snapshotSession();
    if (s) void writeDoc("session", s);
  };
  engine.subscribe((st) => {
    if (st.status === "paused" || st.status === "idle") save();
    if (pendingResume && st.status === "playing" && st.track?.id === pendingResume.trackId) {
      const at = pendingResume.positionMs;
      pendingResume = undefined;
      if (at > 1000) engine.seek(at);
    }
  });
  clearInterval(sessionTimer);
  sessionTimer = setInterval(() => {
    if (engine.getState().status === "playing") save();
  }, 5000);
  window.addEventListener("pagehide", save);
}

let installed = false;

/** Load everything the person saved, put the last queue back (without playing), and start saving changes. */
export async function loadCollections(): Promise<void> {
  if (installed) return;
  installed = true;
  await Promise.all([
    persistDoc(playlistsStore, "playlists", (r) => ({ playlists: sanitizePlaylists(r) }), (s) => ({ playlists: s.playlists })),
    persistDoc(favoritesStore, "favorites", (r) => ({ tracks: sanitizeFavorites(r) }), (s) => ({ tracks: s.tracks })),
    persistDoc(historyStore, "history", (r) => ({ entries: sanitizeHistory(r) }), (s) => ({ entries: s.entries })),
    persistDoc(searchesStore, "searches", (r) => ({ list: sanitizeSearches(r) }), (s) => s.list),
  ]);

  let lastRecorded = "";
  engine.subscribe((st) => {
    if (st.status === "playing" && st.track && st.track.id !== lastRecorded) {
      lastRecorded = st.track.id;
      historyStore.set((h) => ({ entries: recordPlay(h.entries, st.track as Track) }));
    }
  });

  const session = sanitizeSession(await readDoc("session"));
  if (session && engine.getState().queue.items.length === 0) {
    // Songs that were on this PC must still be in the library; previews and others are kept as they are.
    const have = new Set(libraryStore.get().tracks.map((t) => t.id));
    const noLibraryYet = libraryStore.get().tracks.length === 0;
    const queue = session.queue.filter((t) => isPlayable(t) && (t.provider !== "local" || noLibraryYet || have.has(t.id)));
    const cur = session.queue[session.index];
    const index = Math.max(0, queue.findIndex((t) => t.id === cur?.id));
    if (queue.length > 0) {
      engine.restoreQueue(queue, index, session.shuffle, session.repeat);
      const start = queue[index];
      if (start && start.id === cur?.id) pendingResume = { trackId: start.id, positionMs: session.positionMs };
    }
  }
  installSessionSaver();
}
