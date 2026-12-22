import type { Track } from "@/core/providers/types";
import { norm } from "@/core/search/unified";
import { useMemo, useState } from "react";
import { playList } from "../actions";
import { useCover } from "../cover";
import { library, libraryStore } from "../library";
import { useStore } from "../store";
import { TrackTable } from "../TrackTable";
import { Icon } from "../ui";

type View = "songs" | "albums" | "artists";
type Sort = "title" | "artist" | "album" | "length";

interface Group {
  key: string;
  name: string;
  sub: string;
  tracks: Track[];
}

function GroupCard({ g, onOpen }: { g: Group; onOpen: () => void }) {
  const src = useCover(g.tracks[0]);
  return (
    <button type="button" className="card" onClick={onOpen} title={g.name}>
      <span className="card-art">{src ? <img src={src} alt="" loading="lazy" /> : <Icon name="note" />}</span>
      <strong>{g.name}</strong>
      <small>{g.sub}</small>
    </button>
  );
}

function groupBy(tracks: readonly Track[], kind: "album" | "artist"): Group[] {
  const m = new Map<string, Group>();
  for (const t of tracks) {
    const name = kind === "album" ? (t.album ?? "Unknown album") : (t.artists[0] ?? "Unknown artist");
    const key = kind === "album" ? `${norm(name)}|${norm(t.artists[0] ?? "")}` : norm(name);
    const g = m.get(key) ?? { key, name, sub: "", tracks: [] };
    g.tracks.push(t);
    m.set(key, g);
  }
  return [...m.values()]
    .map((g) => ({ ...g, sub: kind === "album" ? `${g.tracks[0]?.artists[0] ?? "Unknown artist"} · ${g.tracks.length} songs` : `${g.tracks.length} songs` }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function LibraryScreen() {
  const lib = useStore(libraryStore);
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("songs");
  const [sort, setSort] = useState<Sort>("title");
  const [open, setOpen] = useState<Group | undefined>();

  const base = open ? open.tracks : lib.tracks;
  const shown = useMemo(() => {
    const n = norm(q);
    let t = n ? base.filter((x) => norm(`${x.title} ${x.artists.join(" ")} ${x.album ?? ""}`).includes(n)) : [...base];
    if (!open) {
      const key = (x: Track): string | number => (sort === "artist" ? (x.artists[0] ?? "") : sort === "album" ? (x.album ?? "") : sort === "length" ? x.durationMs : x.title);
      t = t.sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        return typeof ka === "number" && typeof kb === "number" ? kb - ka : String(ka).localeCompare(String(kb));
      });
    }
    return t;
  }, [base, q, sort, open]);
  const albums = useMemo(() => (view === "albums" ? groupBy(lib.tracks, "album") : []), [lib.tracks, view]);
  const artists = useMemo(() => (view === "artists" ? groupBy(lib.tracks, "artist") : []), [lib.tracks, view]);

  if (lib.noShell) {
    return (
      <div className="empty">
        <h2>Open this in the Sonora app</h2>
        <p>Your music folder can only be read by the desktop app. This page is running in a plain browser.</p>
      </div>
    );
  }

  const grid = view === "albums" ? albums : artists;
  const showGrid = view !== "songs" && !open;

  return (
    <div className="screen library">
      <header className="screen-head">
        <h1>{open ? open.name : "Library"}</h1>
        {open ? <button type="button" className="btn small ghost" onClick={() => setOpen(undefined)}>Back</button> : null}
        <input className="search" type="search" placeholder="Search your library" aria-label="Search your library" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => void library.addFolder()} disabled={lib.scanning}>
          <Icon name="folder" /> Add music folder
        </button>
        <button type="button" className="btn ghost" onClick={() => void library.rescan()} disabled={lib.scanning || lib.folders.length === 0} aria-label="Rescan folders">
          <Icon name="refresh" /> Rescan
        </button>
      </header>
      {lib.scanning ? (
        <div className="status" role="status">
          Reading your music… {lib.progress ? `${lib.progress.done} of ${lib.progress.total} files` : "looking for files"}
          {lib.progress && lib.progress.total > 0 ? <progress max={lib.progress.total} value={lib.progress.done} /> : null}
        </div>
      ) : null}
      {lib.error ? <div className="status error">{lib.error}</div> : null}
      {lib.tracks.length === 0 && !lib.scanning ? (
        <div className="empty">
          <h2>No music yet</h2>
          <p>Add a folder that holds your songs (MP3, FLAC, M4A, OGG, OPUS or WAV). Sonora only reads the folder you choose, and nothing is uploaded.</p>
        </div>
      ) : (
        <>
          <div className="toolbar">
            {!open ? (
              <div className="chips" role="group" aria-label="View">
                {(["songs", "albums", "artists"] as const).map((v) => (
                  <button key={v} type="button" className={`chip ${view === v ? "active" : ""}`} aria-pressed={view === v} onClick={() => setView(v)}>{v[0]?.toUpperCase() + v.slice(1)}</button>
                ))}
              </div>
            ) : null}
            <span>{showGrid ? `${grid.length} ${view}` : `${shown.length} ${shown.length === 1 ? "song" : "songs"}${q ? ` matching “${q}”` : ""}`}</span>
            {!showGrid && !open ? (
              <label className="inline">Sort <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="title">Title</option><option value="artist">Artist</option><option value="album">Album</option><option value="length">Longest first</option></select></label>
            ) : null}
            {!showGrid ? (
              <>
                <button type="button" className="btn small" disabled={shown.length === 0} onClick={() => playList(shown, 0)}><Icon name="play" /> Play all</button>
                <button type="button" className="btn small ghost" disabled={shown.length === 0} onClick={() => playList(shown, Math.floor(Math.random() * shown.length), true)}><Icon name="shuffle" /> Shuffle</button>
              </>
            ) : null}
          </div>
          {showGrid ? (
            <div className="grid-cards">
              {grid.filter((g) => !q || norm(g.name).includes(norm(q))).map((g) => (
                <GroupCard key={g.key} g={g} onOpen={() => { setOpen(g); setQ(""); }} />
              ))}
            </div>
          ) : (
            <TrackTable tracks={shown} onPlay={(i) => playList(shown, i)} empty={<div className="empty"><p>No songs match “{q}”.</p></div>} />
          )}
        </>
      )}
      {lib.folders.length > 0 ? (
        <div className="folders">
          {lib.folders.map((f) => (
            <span key={f} className="folder-chip" title={f}>
              {f}
              <button type="button" aria-label={`Remove ${f}`} onClick={() => void library.removeFolder(f)}>
                <Icon name="close" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
