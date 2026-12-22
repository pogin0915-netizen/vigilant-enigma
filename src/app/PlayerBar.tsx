import { useEffect, useState } from "react";
import { favorites, favoritesStore } from "./collections";
import { useCover } from "./cover";
import { go, navStore, toggleQueue } from "./nav";
import { engine, usePlayback } from "./player";
import { settings, settingsStore } from "./settings";
import { useStore } from "./store";
import { fmtTime, Icon } from "./ui";

/** Cover art and a position readout that follows the playback clock. */
function useClockMs(): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    let raf = 0;
    let last = -1;
    const tick = () => {
      const p = Math.floor(engine.clock.getPositionMs() / 250) * 250;
      if (p !== last) {
        last = p;
        setMs(engine.clock.getPositionMs());
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return ms;
}

export function PlayerBar() {
  const pb = usePlayback();
  const s = useStore(settingsStore);
  const pos = useClockMs();
  const track = pb.track;
  const cover = useCover(track);
  const favs = useStore(favoritesStore).tracks;
  const queueOpen = useStore(navStore).queueOpen;
  const [scrub, setScrub] = useState<number | undefined>(undefined);

  const playing = pb.status === "playing" || pb.status === "buffering";
  const dur = track?.durationMs ?? 0;
  const shown = Math.min(dur, scrub ?? pos);
  const repeatNext = { off: "all", all: "one", one: "off" } as const;

  return (
    <footer className="player" aria-label="Player">
      <div className="now" role="button" tabIndex={0} title="Open Now Playing" onClick={() => track && go("nowplaying")} onKeyDown={(e) => e.key === "Enter" && track && go("nowplaying")}>
        <div className="cover">{cover ? <img src={cover} alt="" /> : <span>♪</span>}</div>
        <div className="now-text">
          <strong title={track?.title}>{track?.title ?? "Nothing playing"}</strong>
          <small title={track?.artists.join(", ")}>{pb.error ?? (track ? track.artists.join(", ") || "Unknown artist" : "Choose a song from your library")}</small>
        </div>
      </div>
      <div className="transport">
        <div className="buttons">
          <button type="button" className={`icon ${pb.queue.shuffle ? "lit" : ""}`} aria-label="Shuffle" aria-pressed={pb.queue.shuffle} onClick={() => engine.setShuffle(!pb.queue.shuffle)}>
            <Icon name="shuffle" />
          </button>
          <button type="button" className="icon" aria-label="Previous" disabled={!track} onClick={() => void engine.previous()}>
            <Icon name="prev" />
          </button>
          <button type="button" className="icon big" aria-label={playing ? "Pause" : "Play"} disabled={!track && pb.queue.items.length === 0} onClick={() => void engine.toggle()}>
            <Icon name={playing ? "pause" : "play"} />
          </button>
          <button type="button" className="icon" aria-label="Next" disabled={!track} onClick={() => void engine.next()}>
            <Icon name="next" />
          </button>
          <button type="button" className={`icon ${pb.queue.repeat !== "off" ? "lit" : ""}`} aria-label={`Repeat: ${pb.queue.repeat}`} onClick={() => engine.setRepeat(repeatNext[pb.queue.repeat])}>
            <Icon name={pb.queue.repeat === "one" ? "repeat-one" : "repeat"} />
          </button>
        </div>
        <div className="seek">
          <span className="time">{fmtTime(shown)}</span>
          <input
            type="range"
            aria-label="Seek"
            min={0}
            max={Math.max(1, dur)}
            step={250}
            value={shown}
            disabled={!track}
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={() => {
              if (scrub !== undefined) engine.seek(scrub);
              setScrub(undefined);
            }}
            onKeyUp={(e) => {
              if (scrub !== undefined && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
                engine.seek(scrub);
                setScrub(undefined);
              }
            }}
          />
          <span className="time">{fmtTime(dur)}</span>
        </div>
      </div>
      <div className="volume">
        {track ? (
          <button type="button" className={`icon sm ${favorites.has(favs, track) ? "lit" : ""}`} aria-label={favorites.has(favs, track) ? "Remove from favorites" : "Add to favorites"} aria-pressed={favorites.has(favs, track)} onClick={() => favorites.toggle(track)}>
            <Icon name={favorites.has(favs, track) ? "heart-on" : "heart"} />
          </button>
        ) : null}
        <button type="button" className={`icon sm ${queueOpen ? "lit" : ""}`} aria-label="Queue" aria-pressed={queueOpen} title="Queue" onClick={toggleQueue}>
          <Icon name="queue" />
        </button>
        <Icon name="volume" />
        <input
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.01}
          value={s.volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            engine.setVolume(v);
            settings.set({ volume: v });
          }}
        />
      </div>
    </footer>
  );
}
