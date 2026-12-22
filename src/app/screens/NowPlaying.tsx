import type { Track } from "@/core/providers/types";
import { useState } from "react";
import { copyInfo, openLink, sourceLabel, trackMenu } from "../actions";
import { favorites, favoritesStore } from "../collections";
import { useCover } from "../cover";
import { useLyrics } from "../lyrics";
import { openMenu, openMenuAt } from "../menu";
import { go, toggleQueue } from "../nav";
import { usePlayback } from "../player";
import { settings, settingsStore, VISUALIZER_MODES } from "../settings";
import { sleep, sleepStore } from "../sleep";
import { useStore } from "../store";
import { fmtTime, Icon } from "../ui";
import { Visualizer } from "../Visualizer";
import { Lines } from "./Lyrics";

function details(t: Track): string {
  const parts = [sourceLabel(t)];
  if (t.previewOnly) parts.push(`30 s of ${fmtTime(t.fullDurationMs ?? 0)}`);
  else if (t.durationMs > 0) parts.push(fmtTime(t.durationMs));
  return parts.join(" · ");
}

export function NowPlayingScreen() {
  const pb = usePlayback();
  const s = useStore(settingsStore);
  const favs = useStore(favoritesStore).tracks;
  const sl = useStore(sleepStore);
  const t = pb.track;
  const cover = useCover(t);
  const ly = useLyrics(t && !t.previewOnly ? t : undefined);
  const [expanded, setExpanded] = useState(false);

  if (!t) {
    return (
      <div className="empty">
        <h2>Nothing is playing</h2>
        <p>Pick a song from your library or a search result. Its cover, lyrics and spectrum appear here.</p>
        <div className="row-actions">
          <button type="button" className="btn" onClick={() => go("library")}>Open Library</button>
          <button type="button" className="btn ghost" onClick={() => go("search")}>Search</button>
        </div>
      </div>
    );
  }

  const fav = favorites.has(favs, t);
  return (
    <div className="screen nowplaying" style={{ ["--glow" as string]: String(s.artworkGlow) }}>
      {cover && s.artworkGlow > 0 ? <div className="np-bg" style={{ backgroundImage: `url(${cover})`, opacity: s.artworkGlow * 0.5 }} aria-hidden="true" /> : null}
      <div className="np-main">
        <div className="np-left">
          <button type="button" className={`np-art ${expanded ? "big" : ""}`} onClick={() => setExpanded(!expanded)} onContextMenu={(e) => openMenu(e, trackMenu([t]))} aria-label={expanded ? "Shrink the cover" : "Enlarge the cover"} title="Click to enlarge. Right-click for actions.">
            {cover ? <img src={cover} alt={`Cover of ${t.album ?? t.title}`} /> : <Icon name="note" />}
          </button>
          <div className="np-info">
            <h1 title={t.title}>{t.title}</h1>
            <p className="np-artist">{t.artists.join(", ") || "Unknown artist"}</p>
            {t.album ? <p className="t-dim">{t.album}</p> : null}
            <p className="t-dim small">{details(t)}</p>
          </div>
          <div className="np-actions">
            <button type="button" className={`icon ${fav ? "lit" : ""}`} aria-label={fav ? "Remove from favorites" : "Add to favorites"} aria-pressed={fav} onClick={() => favorites.toggle(t)}><Icon name={fav ? "heart-on" : "heart"} /></button>
            <button type="button" className="icon" aria-label="More actions" onClick={(e) => openMenuAt(e.currentTarget, trackMenu([t]))}><Icon name="dots" /></button>
            <button type="button" className="icon" aria-label="Show the queue" onClick={toggleQueue}><Icon name="queue" /></button>
            {t.externalUrl ? <button type="button" className="icon" aria-label="Open the source page" title="Open the source page" onClick={() => openLink(t)}><Icon name="link" /></button> : null}
            <button type="button" className="btn small ghost" onClick={() => copyInfo(t)}>Copy info</button>
            <label className="inline sleep">
              Sleep timer
              <select value={sl.endsAt ? "on" : "off"} onChange={(e) => (e.target.value === "off" ? sleep.cancel() : sleep.start(Number(e.target.value)))} aria-label="Sleep timer">
                <option value="off">{sl.endsAt ? `Off (ends ${new Date(sl.endsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})` : "Off"}</option>
                {[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="np-right">
          {t.previewOnly ? (
            <div className="empty"><h2>Lyrics are not synced for previews</h2><p>Previews are 30 seconds taken from the middle of the song, so the timing cannot line up. Play it from your library for synced lyrics.</p></div>
          ) : ly.load.state === "ready" && ly.lyrics && ly.timeline ? (
            <Lines lyrics={ly.lyrics} timeline={ly.timeline} />
          ) : ly.load.state === "loading" ? (
            <div className="empty"><p>Looking for lyrics…</p></div>
          ) : (
            <div className="empty"><h2>{ly.load.state === "instrumental" ? "Instrumental" : "No lyrics yet"}</h2><p>{ly.load.state === "instrumental" ? "This song has no lyrics." : "Open the Lyrics page to retry or paste your own."}</p><button type="button" className="btn ghost" onClick={() => go("lyrics")}>Open Lyrics</button></div>
          )}
        </div>
      </div>
      <div className="np-viz">
        <div className="chips" role="group" aria-label="Visualizer style">
          {VISUALIZER_MODES.map((m) => (
            <button key={m.id} type="button" className={`chip ${s.visualizer.mode === m.id ? "active" : ""}`} aria-pressed={s.visualizer.mode === m.id} onClick={() => settings.set({ visualizer: { ...s.visualizer, mode: m.id } })}>{m.label}</button>
          ))}
        </div>
        <Visualizer mode={s.visualizer.mode} />
      </div>
    </div>
  );
}
