import { isPlayable } from "@/core/providers/normalize";
import type { Track } from "@/core/providers/types";
import { useEffect, useRef, useState } from "react";
import { sourceLabel, trackMenu, unplayableReason } from "./actions";
import { favorites, favoritesStore } from "./collections";
import { useCover } from "./cover";
import { openMenu, type MenuItem } from "./menu";
import { usePlayback } from "./player";
import { useStore } from "./store";
import { fmtTime, Icon } from "./ui";

const ROW_H = 52;

function Art({ track }: { track: Track }) {
  const src = useCover(track);
  return <span className="mini-art">{src ? <img src={src} alt="" loading="lazy" /> : <Icon name="note" />}</span>;
}

/**
 * A long list of songs. Only the rows on screen exist, so tens of thousands of songs stay smooth. Click selects (Ctrl and Shift
 * add to the selection), double-click or Enter plays, right-click or the ... button opens the menu for the selection.
 */
export function TrackTable({ tracks, onPlay, rowMenu, showProvider = false, empty }: { tracks: readonly Track[]; onPlay: (index: number) => void; rowMenu?: (t: Track, i: number) => MenuItem[]; showProvider?: boolean; empty?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState(-1);
  const pb = usePlayback();
  const favs = useStore(favoritesStore).tracks;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    setHeight(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setSel(new Set()), [tracks]);

  if (tracks.length === 0) return <>{empty}</>;
  const first = Math.max(0, Math.floor(top / ROW_H) - 6);
  const last = Math.min(tracks.length, Math.ceil((top + height) / ROW_H) + 6);

  const click = (e: React.MouseEvent, i: number, t: Track) => {
    if (e.shiftKey && anchor >= 0) {
      const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
      setSel(new Set(tracks.slice(a, b + 1).map((x) => x.id)));
    } else if (e.ctrlKey || e.metaKey) {
      setSel((s) => {
        const n = new Set(s);
        if (n.has(t.id)) n.delete(t.id);
        else n.add(t.id);
        return n;
      });
      setAnchor(i);
    } else {
      setSel(new Set([t.id]));
      setAnchor(i);
    }
  };
  const menuFor = (e: { clientX: number; clientY: number; preventDefault(): void }, t: Track, i: number) => {
    const chosen = sel.has(t.id) && sel.size > 1 ? tracks.filter((x) => sel.has(x.id)) : [t];
    if (!sel.has(t.id)) setSel(new Set([t.id]));
    openMenu(e, trackMenu([...chosen], chosen.length === 1 && rowMenu ? rowMenu(t, i) : []));
  };

  return (
    <div ref={box} className="list" onScroll={(e) => setTop(e.currentTarget.scrollTop)} role="grid" aria-rowcount={tracks.length}>
      <div style={{ height: tracks.length * ROW_H, position: "relative" }}>
        {tracks.slice(first, last).map((t, k) => {
          const i = first + k;
          const playable = isPlayable(t);
          const current = pb.track?.id === t.id;
          return (
            <div
              key={`${t.id}-${i}`}
              role="row"
              aria-selected={sel.has(t.id)}
              tabIndex={0}
              className={`trow ${current ? "current" : ""} ${sel.has(t.id) ? "selected" : ""}`}
              style={{ top: i * ROW_H, height: ROW_H }}
              onClick={(e) => click(e, i, t)}
              onDoubleClick={() => playable && onPlay(i)}
              onContextMenu={(e) => menuFor(e, t, i)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && playable) onPlay(i);
                if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
                  const r = e.currentTarget.getBoundingClientRect();
                  menuFor({ clientX: r.left + 40, clientY: r.bottom, preventDefault: () => e.preventDefault() }, t, i);
                }
              }}
            >
              <button type="button" className="play-btn" aria-label={playable ? `Play ${t.title}` : unplayableReason(t)} title={playable ? "Play" : unplayableReason(t)} disabled={!playable} onClick={(e) => { e.stopPropagation(); onPlay(i); }}>
                <Art track={t} />
                <span className="overlay"><Icon name="play" /></span>
              </button>
              <span className="cell-title">
                <strong title={t.title}>{t.title}{t.explicit ? <em className="badge">E</em> : null}</strong>
                <small title={t.artists.join(", ")}>{t.artists.join(", ") || "Unknown artist"}</small>
              </span>
              <span className="t-dim cell-album" title={t.album}>{t.album ?? ""}</span>
              {showProvider ? <span className={`pill ${playable ? "good" : ""}`} title={playable ? "" : unplayableReason(t)}>{playable ? (t.previewOnly ? "30 s preview" : sourceLabel(t)) : `${sourceLabel(t)} · link only`}</span> : null}
              <span className="num t-dim">{t.durationMs > 0 ? fmtTime(t.durationMs) : ""}</span>
              <button type="button" className={`icon sm ${favorites.has(favs, t) ? "lit" : ""}`} aria-label={favorites.has(favs, t) ? "Remove from favorites" : "Add to favorites"} aria-pressed={favorites.has(favs, t)} onClick={(e) => { e.stopPropagation(); favorites.toggle(t); }}>
                <Icon name={favorites.has(favs, t) ? "heart-on" : "heart"} />
              </button>
              <button type="button" className="icon sm" aria-label="More actions" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); menuFor({ clientX: r.left, clientY: r.bottom + 2, preventDefault: () => e.preventDefault() }, t, i); }}>
                <Icon name="dots" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
