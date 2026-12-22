import { BUILT_IN_THEMES } from "@/core/theme/appTheme";
import { norm } from "@/core/search/unified";
import { getBridge } from "@/shared/bridge";
import { useEffect, useMemo, useRef, useState } from "react";
import { playList } from "./actions";
import { library, libraryStore } from "./library";
import { go, navStore, toggleQueue, type Tab } from "./nav";
import { engine } from "./player";
import { settings, settingsStore } from "./settings";
import { sleep } from "./sleep";
import { useStore } from "./store";

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({ onFocusMode }: { onFocusMode: () => void }) {
  const open = useStore(navStore).paletteOpen;
  const lib = useStore(libraryStore);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  const cmds = useMemo<Cmd[]>(() => {
    const page = (tab: Tab, label: string): Cmd => ({ id: `go-${tab}`, label: `Go to ${label}`, run: () => go(tab) });
    const themes = BUILT_IN_THEMES;
    return [
      page("home", "Home"), page("search", "Search"), page("library", "Library"), page("playlists", "Playlists"), page("nowplaying", "Now Playing"), page("lyrics", "Lyrics"), page("settings", "Settings"),
      { id: "toggle", label: "Play or pause", hint: "Space", run: () => void engine.toggle() },
      { id: "next", label: "Next song", hint: "Alt+Right", run: () => void engine.next() },
      { id: "prev", label: "Previous song", hint: "Alt+Left", run: () => void engine.previous() },
      { id: "shuffle", label: "Toggle shuffle", run: () => engine.setShuffle(!engine.getState().queue.shuffle) },
      { id: "queue", label: "Show or hide the queue", run: toggleQueue },
      { id: "focus", label: "Full-screen lyrics", hint: "F11", run: onFocusMode },
      { id: "rescan", label: "Rescan music folders", run: () => void library.rescan() },
      { id: "theme", label: "Next theme", run: () => { const i = themes.findIndex((t) => t.id === settingsStore.get().themeId); settings.set({ themeId: (themes[(i + 1) % themes.length] ?? themes[0])!.id }); } },
      { id: "update", label: "Check for updates", run: () => { go("settings"); void getBridge()?.updateCheck(); } },
      ...[15, 30, 60].map((m) => ({ id: `sleep${m}`, label: `Sleep timer: ${m} minutes`, run: () => sleep.start(m) })),
      { id: "sleepoff", label: "Sleep timer: off", run: () => sleep.cancel() },
    ];
  }, [onFocusMode]);

  const n = norm(q);
  const matches = useMemo(() => cmds.filter((c) => !n || norm(c.label).includes(n)).slice(0, 12), [cmds, n]);
  const songs = useMemo(() => (n.length >= 2 ? lib.tracks.filter((t) => norm(`${t.title} ${t.artists.join(" ")}`).includes(n)).slice(0, 6) : []), [lib.tracks, n]);
  const rows: { key: string; label: string; hint?: string; run: () => void }[] = [
    ...matches.map((c) => ({ key: c.id, label: c.label, ...(c.hint ? { hint: c.hint } : {}), run: c.run })),
    ...songs.map((t, i) => ({ key: t.id, label: `Play: ${t.title} - ${t.artists.join(", ")}`, run: () => playList(songs, i) })),
    ...(n.length >= 2 ? [{ key: "search", label: `Search everywhere for “${q.trim()}”`, run: () => go("search", { query: q.trim() }) }] : []),
  ];

  useEffect(() => setSel(0), [q]);
  useEffect(() => list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" }), [sel]);

  if (!open) return null;
  const close = () => navStore.set({ paletteOpen: false });
  const run = (i: number) => {
    const r = rows[i];
    close();
    r?.run();
  };
  return (
    <div className="scrim top" onMouseDown={close}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          className="text"
          placeholder="Type a command or a song name"
          aria-label="Command"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            else if (e.key === "Enter") run(sel);
          }}
        />
        <div className="palette-list" ref={list} role="listbox">
          {rows.length === 0 ? <p className="note pad">Nothing matches.</p> : null}
          {rows.map((r, i) => (
            <button key={r.key} type="button" role="option" aria-selected={i === sel} data-i={i} className={i === sel ? "on" : ""} onMouseEnter={() => setSel(i)} onClick={() => run(i)}>
              <span>{r.label}</span>
              {r.hint ? <kbd>{r.hint}</kbd> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
