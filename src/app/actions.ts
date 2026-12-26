import { isPlayable } from "@/core/providers/normalize";
import type { Track } from "@/core/providers/types";
import { getBridge } from "@/shared/bridge";
import { favorites, favoritesStore, playlists, playlistsStore, toast } from "./collections";
import { go } from "./nav";
import { askText, type MenuItem } from "./menu";
import { engine } from "./player";

export const sourceLabel = (t: Track): string => (t.provider === "local" ? "On this PC" : t.provider === "deezer" ? "Deezer" : t.provider === "youtube" ? "YouTube" : t.provider === "ytmusic" ? "YouTube Music" : t.provider === "spotify" ? "Spotify" : "SoundCloud");

/** Why a result cannot be played inside Sonora, in words for the person. */
export const unplayableReason = (t: Track): string =>
  t.provider === "spotify" ? "Spotify audio cannot be played inside Sonora. Use Open to listen in Spotify." : t.provider === "youtube" ? "YouTube audio cannot be played inside Sonora. Use Open to watch it on YouTube." : "This result has no audio Sonora can play.";

export function playList(tracks: readonly Track[], index: number, shuffle = false): void {
  const playable = tracks.filter(isPlayable);
  if (playable.length === 0) return toast("None of these can be played inside Sonora.");
  const start = tracks[index];
  const i = Math.max(0, playable.findIndex((t) => t.id === start?.id));
  engine.setShuffle(shuffle);
  void engine.playQueue(playable, i);
}

export function queueTracks(tracks: readonly Track[], next: boolean): void {
  const playable = tracks.filter(isPlayable);
  if (playable.length === 0) return toast("None of these can be played inside Sonora.");
  if (next) for (const t of [...playable].reverse()) engine.enqueueNext(t);
  else for (const t of playable) engine.enqueue(t);
  toast(`${playable.length === 1 ? "1 song" : `${playable.length} songs`} ${next ? "will play next" : "added to the queue"}.`);
}

export async function addToNewPlaylist(tracks: readonly Track[]): Promise<void> {
  const name = await askText("Name the new playlist", "", "Create");
  if (!name) return;
  const p = playlists.create(name);
  if (!p) return toast("Could not create the playlist.");
  const n = playlists.add(p.id, tracks);
  toast(`Created “${p.name}” with ${n} ${n === 1 ? "song" : "songs"}.`);
}

export function addToPlaylistTracks(id: string, tracks: readonly Track[]): void {
  const name = playlistsStore.get().playlists.find((p) => p.id === id)?.name ?? "playlist";
  const n = playlists.add(id, tracks);
  toast(n === 0 ? `Already in “${name}”.` : `Added ${n} ${n === 1 ? "song" : "songs"} to “${name}”.`);
}

export function copyInfo(t: Track): void {
  const text = `${t.artists.join(", ") || "Unknown artist"} - ${t.title}${t.album ? ` (${t.album})` : ""}`;
  void navigator.clipboard.writeText(text).then(() => toast("Copied."), () => toast("Could not copy."));
}

export const openLink = (t: Track): void => {
  if (t.externalUrl) void getBridge()?.openExternal(t.externalUrl);
};

/** The context menu for one or more selected songs. */
export function trackMenu(tracks: Track[], extra: MenuItem[] = []): MenuItem[] {
  const one = tracks.length === 1 ? (tracks[0] as Track) : undefined;
  const playable = tracks.some(isPlayable);
  const favs = favoritesStore.get().tracks;
  const lists = playlistsStore.get().playlists;
  const items: MenuItem[] = [
    { label: playable ? (one ? "Play" : `Play ${tracks.length} songs`) : "Cannot be played here", disabled: !playable, onClick: () => playList(tracks, 0) },
    { label: "Play next", disabled: !playable, onClick: () => queueTracks(tracks, true) },
    { label: "Add to queue", disabled: !playable, onClick: () => queueTracks(tracks, false) },
    { separator: true, label: "" },
    one
      ? { label: favorites.has(favs, one) ? "Remove from favorites" : "Add to favorites", onClick: () => favorites.toggle(one) }
      : { label: "Add all to favorites", onClick: () => tracks.forEach((t) => !favorites.has(favoritesStore.get().tracks, t) && favorites.toggle(t)) },
    ...lists.slice(0, 8).map((p) => ({ label: `Add to “${p.name}”`, onClick: () => addToPlaylistTracks(p.id, tracks) })),
    { label: "Add to new playlist…", onClick: () => void addToNewPlaylist(tracks) },
  ];
  if (one) {
    items.push({ separator: true, label: "" });
    if (one.artists[0]) items.push({ label: `Search for ${one.artists[0]}`, onClick: () => go("search", { query: one.artists[0] as string }) });
    if (one.album) items.push({ label: `Search for album “${one.album}”`, onClick: () => go("search", { query: one.album as string }) });
    if (one.externalUrl) items.push({ label: `Open on ${sourceLabel(one).replace(" preview", "")}`, onClick: () => openLink(one) });
    items.push({ label: "Copy track info", onClick: () => copyInfo(one) });
  }
  return [...items.filter((i) => i.separator || i.label), ...(extra.length ? [{ separator: true, label: "" }, ...extra] : [])];
}
