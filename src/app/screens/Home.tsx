import { recentTracks } from "@/core/library/collections";
import { recommend, type LibTrack } from "@/core/discovery/discovery";
import type { Track } from "@/core/providers/types";
import { useMemo } from "react";
import { playList } from "../actions";
import { favoritesStore, historyStore, playlistsStore } from "../collections";
import { libraryStore } from "../library";
import { go } from "../nav";
import { useStore } from "../store";
import { TrackCard } from "../TrackCard";
import { Icon } from "../ui";

function Shelf({ title, note, tracks, action }: { title: string; note?: string; tracks: readonly Track[]; action?: React.ReactNode }) {
  if (tracks.length === 0) return null;
  return (
    <section className="shelf">
      <div className="shelf-head">
        <h2>{title}</h2>
        {action}
      </div>
      {note ? <p className="note">{note}</p> : null}
      <div className="shelf-row">
        {tracks.map((t, i) => (
          <TrackCard key={`${t.id}-${i}`} track={t} onPlay={() => playList(tracks, i)} />
        ))}
      </div>
    </section>
  );
}

export function HomeScreen() {
  const lib = useStore(libraryStore);
  const hist = useStore(historyStore).entries;
  const favs = useStore(favoritesStore).tracks;
  const lists = useStore(playlistsStore).playlists;

  const recent = useMemo(() => recentTracks(hist, 14), [hist]);
  const suggestions = useMemo(() => {
    const local = new Map(lib.tracks.map((t) => [t.id, t] as const));
    const plays = hist.filter((h) => local.has(h.track.id)).map((h) => ({ trackId: h.track.id, playedAt: h.at }));
    const counts: Record<string, number> = {};
    for (const p of plays) counts[p.trackId] = (counts[p.trackId] ?? 0) + 1;
    return recommend({ tracks: lib.tracks as LibTrack[], history: plays, playCounts: counts, favorites: favs.map((f) => f.id) }, Date.now(), 14);
  }, [lib.tracks, hist, favs]);

  const nothing = lib.tracks.length === 0 && recent.length === 0 && favs.length === 0 && lists.length === 0;

  return (
    <div className="screen home">
      <header className="screen-head">
        <h1>Home</h1>
      </header>
      <div className="scroll">
        {nothing ? (
          <div className="empty">
            <h2>Welcome to Sonora</h2>
            <p>Add the folder where your music lives, or search Deezer for 30-second previews. What you play shows up here.</p>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => go("library")}><Icon name="folder" /> Open Library</button>
              <button type="button" className="btn ghost" onClick={() => go("search")}><Icon name="search" /> Search</button>
            </div>
          </div>
        ) : null}
        <Shelf title="Recently played" tracks={recent} />
        <Shelf title="Your favorites" tracks={favs.slice(0, 14)} action={favs.length > 14 ? <button type="button" className="btn small ghost" onClick={() => go("playlists", { playlistId: "@favorites" })}>See all {favs.length}</button> : undefined} />
        <Shelf title="Suggested from your library" note="Based only on what you played and saved on this PC. Each song says nothing more than that; there is no online recommendation service involved." tracks={suggestions.map((s) => s.track)} />
        {lists.length > 0 ? (
          <section className="shelf">
            <div className="shelf-head"><h2>Playlists</h2></div>
            <div className="shelf-row">
              {lists.slice(0, 10).map((p) => (
                <button key={p.id} type="button" className="card" onClick={() => go("playlists", { playlistId: p.id })}>
                  <span className="card-art"><Icon name="playlist" /></span>
                  <strong>{p.name}</strong>
                  <small>{p.tracks.length} {p.tracks.length === 1 ? "song" : "songs"}</small>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
