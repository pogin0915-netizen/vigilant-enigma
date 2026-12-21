import { norm } from "@/core/search/unified";
import type { Track } from "@/core/providers/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { library, libraryStore } from "../library";
import { engine, usePlayback } from "../player";
import { useStore } from "../store";
import { fmtTime, Icon } from "../ui";

const ROW_H = 44;

/** Rows are drawn only for the part of the list that is on screen, so a library of tens of thousands of songs stays smooth. */
function VirtualList({ items, render }: { items: readonly Track[]; render: (t: Track, i: number) => React.ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    setHeight(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(top / ROW_H) - 6);
  const last = Math.min(items.length, Math.ceil((top + height) / ROW_H) + 6);
  return (
    <div
      ref={box}
      className="list"
      onScroll={(e) => setTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: items.length * ROW_H, position: "relative" }}>
        {items.slice(first, last).map((t, k) => (
          <div key={t.id} className="track-row" style={{ position: "absolute", top: (first + k) * ROW_H, height: ROW_H, left: 0, right: 0 }}>
            {render(t, first + k)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LibraryScreen({ onOpenLyrics }: { onOpenLyrics: () => void }) {
  const lib = useStore(libraryStore);
  const pb = usePlayback();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const n = norm(q);
    if (!n) return lib.tracks;
    return lib.tracks.filter((t) => norm(`${t.title} ${t.artists.join(" ")} ${t.album ?? ""}`).includes(n));
  }, [lib.tracks, q]);

  const play = (i: number, shuffle = false) => {
    engine.setShuffle(shuffle);
    void engine.playQueue([...shown], i);
  };

  if (lib.noShell) {
    return (
      <div className="empty">
        <h2>Open this in the Sonora app</h2>
        <p>Your music folder can only be read by the desktop app. This page is running in a plain browser.</p>
      </div>
    );
  }

  return (
    <div className="screen library">
      <header className="screen-head">
        <h1>Library</h1>
        <input className="search" type="search" placeholder="Search songs, artists, albums" aria-label="Search your library" value={q} onChange={(e) => setQ(e.target.value)} />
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
            <span>
              {shown.length} {shown.length === 1 ? "song" : "songs"}
              {q ? ` matching “${q}”` : ""}
            </span>
            <button type="button" className="btn small" disabled={shown.length === 0} onClick={() => play(0)}>
              <Icon name="play" /> Play all
            </button>
            <button type="button" className="btn small ghost" disabled={shown.length === 0} onClick={() => play(Math.floor(Math.random() * shown.length), true)}>
              <Icon name="shuffle" /> Shuffle
            </button>
          </div>
          <div className="track-head">
            <span>Title</span>
            <span>Artist</span>
            <span>Album</span>
            <span className="num">Time</span>
          </div>
          <VirtualList
            items={shown}
            render={(t, i) => (
              <button
                type="button"
                className={`track ${pb.track?.id === t.id ? "current" : ""}`}
                onClick={() => play(i)}
                onDoubleClick={onOpenLyrics}
                title="Click to play. Double-click to open the lyrics."
              >
                <span className="t-title">{t.title}</span>
                <span className="t-dim">{t.artists.join(", ") || "Unknown artist"}</span>
                <span className="t-dim">{t.album ?? ""}</span>
                <span className="num t-dim">{fmtTime(t.durationMs)}</span>
              </button>
            )}
          />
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
