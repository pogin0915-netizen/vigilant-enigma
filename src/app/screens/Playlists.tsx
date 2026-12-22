import { exportPlaylist, playlistAsText, recentTracks } from "@/core/library/collections";
import type { Track } from "@/core/providers/types";
import { useMemo, useRef } from "react";
import { addToNewPlaylist, playList } from "../actions";
import { favoritesStore, historyStore, playlists, playlistsStore, toast } from "../collections";
import { askText, type MenuItem } from "../menu";
import { go, navStore } from "../nav";
import { useStore } from "../store";
import { TrackTable } from "../TrackTable";
import { Icon } from "../ui";

const FAV = "@favorites";
const RECENT = "@recent";

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^\w .-]+/g, "_").slice(0, 80);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function PlaylistsScreen() {
  const lists = useStore(playlistsStore).playlists;
  const favs = useStore(favoritesStore).tracks;
  const hist = useStore(historyStore).entries;
  const { playlistId } = useStore(navStore);
  const file = useRef<HTMLInputElement>(null);
  const selected = playlistId ?? FAV;
  const pl = lists.find((p) => p.id === selected);
  const recent = useMemo(() => recentTracks(hist, 100), [hist]);
  const tracks: readonly Track[] = selected === FAV ? favs : selected === RECENT ? recent : (pl?.tracks ?? []);
  const title = selected === FAV ? "Favorites" : selected === RECENT ? "Recently played" : (pl?.name ?? "Playlist");

  const create = async () => {
    const name = await askText("Name the new playlist", "", "Create");
    if (!name) return;
    const p = playlists.create(name);
    if (p) go("playlists", { playlistId: p.id });
    else toast("Could not create the playlist.");
  };

  const importFile = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 8_000_000) return toast("That file is too large to be a playlist.");
    void f.text().then((t) => {
      const r = playlists.importText(t);
      if (!r.ok) return toast(r.error);
      toast(`Imported “${r.playlist.name}” (${r.playlist.tracks.length} songs${r.skipped ? `, ${r.skipped} skipped` : ""}).`);
      go("playlists", { playlistId: r.playlist.id });
    });
  };

  const rowMenu = (_t: Track, i: number): MenuItem[] =>
    pl
      ? [
          { label: "Move up", disabled: i === 0, onClick: () => playlists.move(pl.id, i, i - 1) },
          { label: "Move down", disabled: i >= pl.tracks.length - 1, onClick: () => playlists.move(pl.id, i, i + 1) },
          { label: "Remove from this playlist", danger: true, onClick: () => playlists.removeAt(pl.id, i) },
        ]
      : [];

  return (
    <div className="screen playlists">
      <div className="split">
        <aside className="pl-list" aria-label="Playlists">
          <div className="row-actions">
            <button type="button" className="btn small" onClick={() => void create()}><Icon name="plus" /> New</button>
            <button type="button" className="btn small ghost" onClick={() => file.current?.click()}>Import</button>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          {([[FAV, "Favorites", favs.length, "heart"], [RECENT, "Recently played", recent.length, "queue"]] as const).map(([id, label, n, icon]) => (
            <button key={id} type="button" className={`nav ${selected === id ? "active" : ""}`} onClick={() => go("playlists", { playlistId: id })}>
              <Icon name={icon} /> <span className="grow">{label}</span> <small>{n}</small>
            </button>
          ))}
          <hr />
          {lists.length === 0 ? <p className="note">No playlists yet. Make one, or add songs to a new playlist from any song's menu.</p> : null}
          {lists.map((p) => (
            <button key={p.id} type="button" className={`nav ${selected === p.id ? "active" : ""}`} onClick={() => go("playlists", { playlistId: p.id })}>
              <Icon name="playlist" /> <span className="grow">{p.name}</span> <small>{p.tracks.length}</small>
            </button>
          ))}
        </aside>
        <section className="pl-detail">
          <header className="screen-head">
            <div className="titles">
              <h1>{title}</h1>
              <small>
                {tracks.length} {tracks.length === 1 ? "song" : "songs"} · {pl ? "Local playlist (stored on this PC; not synced with any service)" : selected === FAV ? "Saved on this PC" : "From your listening on this PC"}
              </small>
              {pl?.description ? <small>{pl.description}</small> : null}
            </div>
            <span className="spacer" />
            <button type="button" className="btn small" disabled={tracks.length === 0} onClick={() => playList(tracks, 0)}><Icon name="play" /> Play</button>
            <button type="button" className="btn small ghost" disabled={tracks.length === 0} onClick={() => playList(tracks, Math.floor(Math.random() * tracks.length), true)}><Icon name="shuffle" /> Shuffle</button>
            {tracks.length > 0 && !pl ? <button type="button" className="btn small ghost" onClick={() => void addToNewPlaylist(tracks)}>Save as playlist</button> : null}
            {pl ? (
              <>
                <button type="button" className="btn small ghost" onClick={() => void askText("Rename playlist", pl.name).then((n) => n && playlists.rename(pl.id, n))}>Rename</button>
                <button type="button" className="btn small ghost" onClick={() => void askText("Describe this playlist", pl.description, "Save").then((n) => n !== null && playlists.describe(pl.id, n))}>Description</button>
                <button type="button" className="btn small ghost" disabled={tracks.length === 0} onClick={() => download(`${pl.name}.sonora-playlist.json`, exportPlaylist(pl), "application/json")}>Export</button>
                <button type="button" className="btn small ghost" disabled={tracks.length === 0} onClick={() => void navigator.clipboard.writeText(playlistAsText(pl)).then(() => toast("Copied the song list."))}>Copy list</button>
                <button type="button" className="btn small ghost danger" onClick={() => { playlists.remove(pl.id); go("playlists", { playlistId: FAV }); toast(`Deleted “${pl.name}”.`); }}>Delete</button>
              </>
            ) : null}
          </header>
          <TrackTable
            tracks={tracks}
            showProvider
            rowMenu={rowMenu}
            onPlay={(i) => playList(tracks, i)}
            empty={<div className="empty"><h2>{selected === FAV ? "No favorites yet" : "This list is empty"}</h2><p>{selected === FAV ? "Press the heart next to any song to keep it here." : "Right-click a song anywhere and choose Add to playlist."}</p></div>}
          />
        </section>
      </div>
    </div>
  );
}
