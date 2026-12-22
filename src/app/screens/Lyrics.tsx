import { checkVersion } from "@/core/lyrics/style";
import type { Lyrics } from "@/core/lyrics/types";
import { useEffect, useRef, useState } from "react";
import { ConstellationCanvas } from "../ConstellationCanvas";
import { useLyrics, type UseLyrics } from "../lyrics";
import { engine, usePlayback } from "../player";
import { perfStore } from "../perfMeter";
import { settings, settingsStore } from "../settings";
import { useStore } from "../store";
import { Icon } from "../ui";
import { canUseConstellation } from "@/core/providers/capabilities";

function PerfOverlay() {
  const p = useStore(perfStore);
  const sn = p.snapshot;
  if (!p.live) return null;
  return (
    <div className="perf-overlay" aria-hidden="true">
      {sn.avgFps.toFixed(0)} fps · 1% low {sn.lowFps.toFixed(0)} · {sn.avgFrameMs.toFixed(1)} ms · q{p.level}
      {sn.displayHz ? ` · ${sn.displayHz} Hz` : ""}
    </div>
  );
}

const LEVEL_LABEL = { none: "Not timed", line: "Line-synced", word: "Word-synced", syllable: "Syllable-synced" } as const;

export function Lines({ lyrics, timeline }: { lyrics: Lyrics; timeline: NonNullable<UseLyrics["timeline"]> }) {
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = -2;
    const tick = () => {
      const i = timeline.activeLineIndex(engine.clock.getPositionMs());
      if (i !== last) {
        last = i;
        setActive(i);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [timeline]);
  useEffect(() => {
    box.current?.querySelector(`[data-line="${active}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [active]);
  return (
    <div className="lines" ref={box}>
      {lyrics.lines.map((l, i) => (
        <p key={l.id} data-line={i} className={i === active ? "active" : i < active ? "past" : ""} onClick={() => l.startMs !== undefined && engine.seek(l.startMs)}>
          {l.text || "♪"}
        </p>
      ))}
    </div>
  );
}

function PasteOwn({ onSave }: { onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="paste">
      <label htmlFor="own-lyrics">Paste lyrics (plain text, or LRC with [mm:ss.xx] times)</label>
      <textarea id="own-lyrics" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="btn" disabled={!text.trim()} onClick={() => onSave(text)}>
        Use these lyrics
      </button>
    </div>
  );
}

export function LyricsScreen({ focus, onFocus }: { focus: boolean; onFocus: (v: boolean) => void }) {
  const pb = usePlayback();
  const s = useStore(settingsStore);
  const track = pb.track;
  const preview = track?.previewOnly === true;
  const ly = useLyrics(preview ? undefined : track);
  const offset = track ? (s.timingOffsets[track.id] ?? 0) : 0;
  const [showControls, setShowControls] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!focus) {
      setShowControls(true);
      return;
    }
    const wake = () => {
      setShowControls(true);
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setShowControls(false), 2500);
    };
    wake();
    window.addEventListener("mousemove", wake);
    return () => {
      window.removeEventListener("mousemove", wake);
      clearTimeout(hideTimer.current);
    };
  }, [focus]);

  if (!track) {
    return (
      <div className="empty">
        <h2>Play a song to see its lyrics</h2>
        <p>Pick a song in your library. Sonora finds synced lyrics online (LRCLIB) and draws them as a constellation.</p>
      </div>
    );
  }

  if (preview) {
    return (
      <div className="empty">
        <h2>Lyrics are not synced for previews</h2>
        <p>This is a 30-second preview, and previews start partway into the song, so the lyric timing would not line up. Play the song from your own library to see synced lyrics.</p>
      </div>
    );
  }

  const l = ly.lyrics;
  const allowed = canUseConstellation(track.provider);
  const version = ly.load.state === "ready" && l ? checkVersion(l.meta ?? {}, track.durationMs) : undefined;
  const isEst = l?.estimated === true;

  return (
    <div className={`screen lyrics ${focus ? "focus" : ""}`}>
      <header className={`screen-head ${focus && !showControls ? "hidden" : ""}`}>
        <div className="titles">
          <h1>{track.title}</h1>
          <small>{track.artists.join(", ")}</small>
        </div>
        {l ? (
          <div className="chips" aria-label="Lyrics details">
            <span className={`pill ${l.syncLevel === "word" || l.syncLevel === "syllable" ? "good" : ""}`}>{LEVEL_LABEL[l.syncLevel]}</span>
            {isEst ? <span className="pill">Word timing estimated</span> : null}
          </div>
        ) : null}
        <div className="spacer" />
        {l && l.syncLevel !== "none" ? (
          <div className="offset" role="group" aria-label="Lyrics timing">
            <button type="button" className="btn small ghost" onClick={() => settings.setTimingOffset(track.id, offset - 100)} title="Lyrics appear earlier">
              Earlier
            </button>
            <span className="value" aria-live="polite">
              {offset > 0 ? "+" : ""}
              {offset} ms
            </span>
            <button type="button" className="btn small ghost" onClick={() => settings.setTimingOffset(track.id, offset + 100)} title="Lyrics appear later">
              Later
            </button>
            {offset !== 0 ? (
              <button type="button" className="btn small ghost" onClick={() => settings.setTimingOffset(track.id, 0)}>
                Reset
              </button>
            ) : null}
          </div>
        ) : null}
        <button type="button" className="btn small ghost" onClick={() => settings.set({ lyricsView: s.lyricsView === "constellation" ? "lines" : "constellation" })}>
          {s.lyricsView === "constellation" ? "Show lines" : "Show constellation"}
        </button>
        <button type="button" className="icon" aria-label={focus ? "Leave full screen" : "Full screen"} onClick={() => onFocus(!focus)}>
          <Icon name="fullscreen" />
        </button>
      </header>

      {ly.load.state === "loading" ? <div className="status" role="status">Looking for lyrics…</div> : null}
      {version && version.state === "different" ? <div className="status warn">These lyrics were timed for a recording about {Math.round(Math.abs(version.diffMs) / 1000)} seconds {version.diffMs > 0 ? "longer" : "shorter"} than your file (a different cut?), so the timing may be off. Use Earlier / Later to adjust.</div> : null}
      {l ? <div className="attribution">{l.source.attribution ?? l.source.provider}{ly.load.state === "ready" && ly.load.fromCache ? " · saved" : ""}{ly.load.state === "ready" && !ly.load.manual && ly.load.confidence < 1 ? ` · match ${(ly.load.confidence * 100).toFixed(0)}%` : ""}</div> : null}

      <div className="stage">
        {ly.load.state === "ready" && l && ly.timeline ? (
          l.syncLevel === "none" || s.lyricsView === "lines" || !allowed ? (
            <Lines lyrics={l} timeline={ly.timeline} />
          ) : (
            <>
              <ConstellationCanvas track={track} lyrics={l} timeline={ly.timeline} clock={engine.clock} />
              {s.perf.overlay ? <PerfOverlay /> : null}
            </>
          )
        ) : null}
        {ly.load.state === "instrumental" ? <div className="empty"><h2>Instrumental</h2><p>This song has no lyrics.</p></div> : null}
        {ly.load.state === "choose" ? (
          <div className="choose">
            <h2>Which one is it?</h2>
            <p className="note">Several lyrics matched. Pick the best one.</p>
            {ly.load.outcome.options.map((o) => (
              <button key={o.candidate.providerId} type="button" className="choice" onClick={() => o.candidate.lyrics && ly.choose(o.candidate.lyrics)} disabled={!o.candidate.lyrics}>
                <strong>{o.candidate.title}</strong> · {o.candidate.artist}
                <small>
                  {o.candidate.lyrics ? LEVEL_LABEL[o.candidate.lyrics.syncLevel] : "Instrumental"} · match {(o.match.score * 100).toFixed(0)}%
                </small>
              </button>
            ))}
          </div>
        ) : null}
        {ly.load.state === "none" ? (
          <div className="none">
            <h2>No lyrics found</h2>
            <p className="note">{ly.load.errors.length > 0 ? `Could not reach the lyrics service (${ly.load.errors[0]}). Check your connection, or paste lyrics yourself.` : "Nothing matched this song. You can paste lyrics yourself."}</p>
            <div className="row-actions">
              <button type="button" className="btn" onClick={ly.refresh}>
                Try again
              </button>
            </div>
            <PasteOwn onSave={ly.setOwn} />
          </div>
        ) : null}
      </div>
      {l && !focus ? (
        <footer className="lyrics-foot">
          <button type="button" className="btn small ghost" onClick={ly.refresh}>
            Look again
          </button>
          <button type="button" className="btn small ghost" onClick={ly.forget}>
            Forget these lyrics
          </button>
        </footer>
      ) : null}
    </div>
  );
}
