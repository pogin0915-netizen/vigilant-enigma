import { BUILT_IN_THEMES, derivePalette, RADIUS_SCALE } from "@/core/theme/appTheme";
import { getBridge } from "@/shared/bridge";
import { useEffect, useState } from "react";
import { loadLibrary } from "./library";
import { PlayerBar } from "./PlayerBar";
import { engine, installMediaSession } from "./player";
import { LibraryScreen } from "./screens/Library";
import { LyricsScreen } from "./screens/Lyrics";
import { SettingsScreen } from "./screens/Settings";
import { settingsStore } from "./settings";
import { useStore } from "./store";
import { Icon } from "./ui";

type Tab = "library" | "lyrics" | "settings";

function useTheme(): void {
  const id = useStore(settingsStore).themeId;
  useEffect(() => {
    const t = BUILT_IN_THEMES.find((x) => x.id === id) ?? (BUILT_IN_THEMES[0] as (typeof BUILT_IN_THEMES)[number]);
    const p = derivePalette(t);
    const r = document.documentElement.style;
    r.setProperty("--bg", p.bg);
    r.setProperty("--surface", p.surface);
    r.setProperty("--surface-strong", p.surfaceStrong);
    r.setProperty("--border", p.border);
    r.setProperty("--text", p.text);
    r.setProperty("--text-dim", p.textDim);
    r.setProperty("--text-faint", p.textFaint);
    r.setProperty("--accent", p.accent);
    r.setProperty("--accent-soft", p.accentSoft);
    r.setProperty("--danger", p.danger);
    r.setProperty("--warn", p.warn);
    r.setProperty("--radius", `${Math.round(10 * RADIUS_SCALE[t.radius])}px`);
    r.colorScheme = t.id === "paper" ? "light" : "dark";
  }, [id]);
}

export function App() {
  const [tab, setTab] = useState<Tab>("library");
  const [focus, setFocus] = useState(false);
  useTheme();

  useEffect(() => {
    void loadLibrary();
    installMediaSession();
  }, []);

  const setFullFocus = (on: boolean) => {
    setFocus(on);
    if (on) setTab("lyrics");
    const b = getBridge();
    if (b) {
      // keep the window's real full-screen state in step with focus mode
      void b.toggleFullscreen().then((nowFull) => {
        if (nowFull !== on) void b.toggleFullscreen();
      });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA") && (el as HTMLInputElement).type !== "range";
      if (typing) return;
      if (e.key === " " && !(el && el.tagName === "BUTTON")) {
        e.preventDefault();
        void engine.toggle();
      } else if (e.key === "ArrowRight" && e.altKey) void engine.next();
      else if (e.key === "ArrowLeft" && e.altKey) void engine.previous();
      else if (e.key === "ArrowRight" && !(el && el.tagName === "INPUT")) engine.seek(engine.clock.getPositionMs() + 5000);
      else if (e.key === "ArrowLeft" && !(el && el.tagName === "INPUT")) engine.seek(engine.clock.getPositionMs() - 5000);
      else if (e.key === "F11") {
        e.preventDefault();
        setFullFocus(!focus);
      } else if (e.key === "Escape" && focus) setFullFocus(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className={`app ${focus ? "focus" : ""}`}>
      {!focus ? (
        <nav className="side" aria-label="Main">
          <div className="brand">Sonora</div>
          {(
            [
              ["library", "Library", "library"],
              ["lyrics", "Lyrics", "lyrics"],
              ["settings", "Settings", "settings"],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} type="button" className={`nav ${tab === id ? "active" : ""}`} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        </nav>
      ) : null}
      <main className="main">
        {tab === "library" && !focus ? <LibraryScreen onOpenLyrics={() => setTab("lyrics")} /> : null}
        {tab === "lyrics" || focus ? <LyricsScreen focus={focus} onFocus={setFullFocus} /> : null}
        {tab === "settings" && !focus ? <SettingsScreen /> : null}
      </main>
      {!focus ? <PlayerBar /> : null}
    </div>
  );
}
