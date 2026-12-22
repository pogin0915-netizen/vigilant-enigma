import { BUILT_IN_THEMES, derivePalette, normalizeHex, RADIUS_SCALE } from "@/core/theme/appTheme";
import { getBridge, type UpdateState } from "@/shared/bridge";
import { useEffect, useState } from "react";
import { loadCollections } from "./collections";
import { CommandPalette } from "./CommandPalette";
import { dominantColor, useCover } from "./cover";
import { loadLibrary } from "./library";
import { MenuHost, PromptHost, ToastHost } from "./menu";
import { back, forward, go, navStore, togglePalette, toggleQueue, type Tab } from "./nav";
import { PlayerBar } from "./PlayerBar";
import { engine, installMediaSession, usePlayback } from "./player";
import { refreshVault } from "./providers";
import { QueuePanel } from "./QueuePanel";
import { HomeScreen } from "./screens/Home";
import { LibraryScreen } from "./screens/Library";
import { LyricsScreen } from "./screens/Lyrics";
import { NowPlayingScreen } from "./screens/NowPlaying";
import { PlaylistsScreen } from "./screens/Playlists";
import { SearchScreen } from "./screens/Search";
import { SettingsScreen } from "./screens/Settings";
import { settings, settingsStore } from "./settings";
import { useStore } from "./store";
import { Icon } from "./ui";

function useTheme(): void {
  const s = useStore(settingsStore);
  const pb = usePlayback();
  const cover = useCover(s.dynamicAccent ? pb.track : undefined);
  const [dyn, setDyn] = useState<string | undefined>();
  useEffect(() => {
    let live = true;
    setDyn(undefined);
    if (s.dynamicAccent && cover) void dominantColor(cover).then((c) => live && setDyn(c));
    return () => {
      live = false;
    };
  }, [cover, s.dynamicAccent]);

  useEffect(() => {
    const t = BUILT_IN_THEMES.find((x) => x.id === s.themeId) ?? (BUILT_IN_THEMES[0] as (typeof BUILT_IN_THEMES)[number]);
    const p = derivePalette(t);
    const accent = (s.dynamicAccent ? normalizeHex(dyn) : undefined) ?? (s.accentOverride ? normalizeHex(s.accentOverride) : undefined) ?? p.accent;
    const r = document.documentElement.style;
    r.setProperty("--bg", p.bg);
    r.setProperty("--surface", p.surface);
    r.setProperty("--surface-strong", p.surfaceStrong);
    r.setProperty("--border", p.border);
    r.setProperty("--text", p.text);
    r.setProperty("--text-dim", p.textDim);
    r.setProperty("--text-faint", p.textFaint);
    r.setProperty("--accent", accent);
    r.setProperty("--accent-soft", accent === p.accent ? p.accentSoft : `color-mix(in srgb, ${accent} 18%, transparent)`);
    r.setProperty("--danger", p.danger);
    r.setProperty("--warn", p.warn);
    r.setProperty("--radius", `${Math.round(10 * RADIUS_SCALE[t.radius])}px`);
    r.colorScheme = t.id === "paper" ? "light" : "dark";
    document.documentElement.dataset.reduceMotion = s.reducedMotion ? "1" : "0";
  }, [s.themeId, s.accentOverride, s.dynamicAccent, s.reducedMotion, dyn]);
}

const TABS: readonly { id: Tab; label: string; icon: Parameters<typeof Icon>[0]["name"] }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "search", label: "Search", icon: "search" },
  { id: "library", label: "Library", icon: "library" },
  { id: "playlists", label: "Playlists", icon: "playlist" },
  { id: "nowplaying", label: "Now Playing", icon: "note" },
  { id: "lyrics", label: "Lyrics", icon: "lyrics" },
  { id: "settings", label: "Settings", icon: "settings" },
];

export function App() {
  const nav = useStore(navStore);
  const s = useStore(settingsStore);
  const [focus, setFocus] = useState(false);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  useTheme();

  useEffect(() => {
    void loadLibrary().then(() => loadCollections());
    void refreshVault();
    installMediaSession();
    const b = getBridge();
    if (b) {
      void b.updateState().then(setUpdate);
      const off = b.onUpdate(setUpdate);
      return off;
    }
  }, []);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const setFullFocus = (on: boolean) => {
    setFocus(on);
    if (on) go("lyrics");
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePalette();
        return;
      }
      if (navStore.get().paletteOpen) return;
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") && (el as HTMLInputElement).type !== "range";
      if (typing) return;
      if (e.altKey && e.key === "ArrowLeft") {
        void engine.previous();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        void engine.next();
        return;
      }
      if (e.key === " " && !(el && el.tagName === "BUTTON")) {
        e.preventDefault();
        void engine.toggle();
      } else if (e.key === "ArrowRight" && !(el && el.tagName === "INPUT")) engine.seek(engine.clock.getPositionMs() + 5000);
      else if (e.key === "ArrowLeft" && !(el && el.tagName === "INPUT")) engine.seek(engine.clock.getPositionMs() - 5000);
      else if (e.key === "ArrowUp" && !(el && (el.tagName === "INPUT" || el.getAttribute("role") === "row"))) {
        e.preventDefault();
        const v = Math.min(1, s.volume + 0.05);
        engine.setVolume(v);
        settings.set({ volume: v });
      } else if (e.key === "ArrowDown" && !(el && (el.tagName === "INPUT" || el.getAttribute("role") === "row"))) {
        e.preventDefault();
        const v = Math.max(0, s.volume - 0.05);
        engine.setVolume(v);
        settings.set({ volume: v });
      } else if (e.key === "F11") {
        e.preventDefault();
        setFullFocus(!focus);
      } else if (e.key === "Escape" && focus) setFullFocus(false);
      else if (e.key === "Escape" && navStore.get().queueOpen) navStore.set({ queueOpen: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const tab = focus ? "lyrics" : nav.tab;
  const compact = s.sidebarCompact;
  const updateReady = update?.status === "available" || update?.status === "downloaded";

  return (
    <div className={`app ${focus ? "focus" : ""} ${compact ? "compact" : ""}`}>
      {!focus ? (
        <nav className="side" aria-label="Main">
          <div className="brand">{compact ? "S" : "Sonora"}</div>
          {TABS.map((t) => (
            <button key={t.id} type="button" className={`nav ${tab === t.id ? "active" : ""}`} aria-current={tab === t.id ? "page" : undefined} title={t.label} onClick={() => go(t.id)}>
              <Icon name={t.icon} /> <span className="nav-label">{t.label}</span>
            </button>
          ))}
          <span className="spacer" />
          <button type="button" className="nav" title="Command palette (Ctrl+K)" onClick={togglePalette}>
            <Icon name="search" /> <span className="nav-label">Commands <kbd>Ctrl K</kbd></span>
          </button>
          <button type="button" className="nav" title={compact ? "Expand the sidebar" : "Collapse the sidebar"} aria-label={compact ? "Expand the sidebar" : "Collapse the sidebar"} onClick={() => settings.set({ sidebarCompact: !compact })}>
            <Icon name="sidebar" /> <span className="nav-label">Collapse</span>
          </button>
        </nav>
      ) : null}
      <main className="main">
        {!focus ? (
          <div className="topbar">
            <button type="button" className="icon sm" aria-label="Back" disabled={!nav.canBack} onClick={back}><Icon name="left" /></button>
            <button type="button" className="icon sm" aria-label="Forward" disabled={!nav.canForward} onClick={forward}><Icon name="right" /></button>
            <span className="grow" />
            {!online ? <span className="pill bad" title="Search, lyrics and updates need the internet. Your own music still plays.">Offline</span> : null}
            {updateReady ? <button type="button" className="pill good" onClick={() => go("settings")}>{update?.status === "downloaded" ? "Update ready: restart to install" : `Update ${update?.latestVersion ?? ""} available`}</button> : null}
            <button type="button" className={`icon sm ${nav.queueOpen ? "lit" : ""}`} aria-label="Queue" aria-pressed={nav.queueOpen} title="Queue" onClick={toggleQueue}><Icon name="queue" /></button>
          </div>
        ) : null}
        {tab === "home" ? <HomeScreen /> : null}
        {tab === "search" ? <SearchScreen /> : null}
        {tab === "library" ? <LibraryScreen /> : null}
        {tab === "playlists" ? <PlaylistsScreen /> : null}
        {tab === "nowplaying" ? <NowPlayingScreen /> : null}
        {tab === "lyrics" ? <LyricsScreen focus={focus} onFocus={setFullFocus} /> : null}
        {tab === "settings" ? <SettingsScreen /> : null}
      </main>
      {!focus && nav.queueOpen ? <QueuePanel /> : null}
      {!focus ? <PlayerBar /> : null}
      <CommandPalette onFocusMode={() => setFullFocus(true)} />
      <MenuHost />
      <PromptHost />
      {s.notifications ? <ToastHost /> : null}
    </div>
  );
}
