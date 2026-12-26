import { isPlayable } from "@/core/providers/normalize";
import type { ProviderId, Track } from "@/core/providers/types";
import type { SearchOutcome } from "@/core/search/unified";
import { useEffect, useMemo, useRef, useState } from "react";
import { playList } from "../actions";
import { searches, searchesStore } from "../collections";
import { libraryStore } from "../library";
import { go, navStore } from "../nav";
import { refreshVault, unified, vaultStore } from "../providers";
import { getBridge } from "@/shared/bridge";
import { settings, settingsStore } from "../settings";
import { useStore } from "../store";
import { TrackTable } from "../TrackTable";

type Sort = "match" | "title" | "artist" | "length";

export function SearchScreen() {
  const nav = useStore(navStore);
  useStore(vaultStore);
  useStore(libraryStore);
  const ytOn = useStore(settingsStore).youtubeMusic;
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const recent = useStore(searchesStore).list;
  const [text, setText] = useState(nav.query);
  const [picked, setPicked] = useState<Set<ProviderId>>(new Set());
  const [playableOnly, setPlayableOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("match");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<SearchOutcome | undefined>();
  const ctl = useRef<AbortController | undefined>(undefined);

  useEffect(() => void refreshVault(), []);
  useEffect(() => setText(nav.query), [nav.query]);

  const statuses = unified.statuses();

  // Searching starts shortly after typing stops; a newer search cancels the one still running.
  useEffect(() => {
    const q = text.trim();
    ctl.current?.abort();
    if (q.length < 2) {
      setOut(undefined);
      setBusy(false);
      return;
    }
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    const h = setTimeout(() => {
      void unified.run(q, { providers: [...picked] }, c.signal, { recordHistory: false }).then((o) => {
        if (c.signal.aborted) return;
        setOut(o);
        setBusy(false);
      });
    }, 350);
    return () => {
      clearTimeout(h);
      c.abort();
    };
  }, [text, picked, vaultStore.get().items, ytOn]);

  // Typing suggestions from YouTube Music, only while it is switched on.
  useEffect(() => {
    const q = text.trim();
    const b = getBridge();
    if (!ytOn || !b || q.length < 2) {
      setSuggestions([]);
      return;
    }
    let live = true;
    const h = setTimeout(() => {
      void b.ytSuggest(q).then((r) => live && setSuggestions(r.ok ? r.queries.filter((x) => x.toLowerCase() !== q.toLowerCase()).slice(0, 6) : []));
    }, 300);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [text, ytOn]);

  const shown = useMemo(() => {
    let t: Track[] = out?.merged ?? [];
    if (playableOnly) t = t.filter(isPlayable);
    if (sort === "title") t = [...t].sort((a, b) => a.title.localeCompare(b.title));
    if (sort === "artist") t = [...t].sort((a, b) => (a.artists[0] ?? "").localeCompare(b.artists[0] ?? ""));
    if (sort === "length") t = [...t].sort((a, b) => b.durationMs - a.durationMs);
    return t;
  }, [out, playableOnly, sort]);

  const toggle = (id: ProviderId) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="screen search-screen">
      <header className="screen-head">
        <h1>Search</h1>
        <input className="search big" type="search" autoFocus placeholder="Songs, artists, albums" aria-label="Search" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && searches.push(text)} />
      </header>
      <div className="chips" role="group" aria-label="Where to search">
        {statuses.map((s) => (
          <button key={s.id} type="button" className={`chip ${picked.has(s.id) ? "active" : ""}`} disabled={!s.status.available} aria-pressed={picked.has(s.id)} title={s.status.available ? "Only search here" : s.status.reason} onClick={() => toggle(s.id)}>
            {s.name}{s.status.available ? "" : " · not connected"}
          </button>
        ))}
        <span className="spacer" />
        <label className="inline"><input type="checkbox" checked={playableOnly} onChange={(e) => setPlayableOnly(e.target.checked)} /> Playable here only</label>
        <label className="inline">Sort <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="match">Best match</option><option value="title">Title</option><option value="artist">Artist</option><option value="length">Longest</option></select></label>
      </div>
      {suggestions.length > 0 ? (
        <div className="chips" role="group" aria-label="Suggestions">
          {suggestions.map((x) => (
            <button key={x} type="button" className="chip" onClick={() => setText(x)}>{x}</button>
          ))}
        </div>
      ) : null}
      {!ytOn ? (
        <p className="note">YouTube Music is off. <button type="button" className="link" onClick={() => settings.set({ youtubeMusic: true })}>Turn it on</button> to search it and play its songs (it uses YouTube's unofficial interface; read the note in Settings first).</p>
      ) : null}
      {statuses.some((s) => !s.status.available && s.id !== "local" && s.id !== "ytmusic") ? (
        <p className="note">Some sources are not connected. <button type="button" className="link" onClick={() => go("settings")}>Connect them in Settings</button>. Deezer works without a key.</p>
      ) : null}

      {text.trim().length < 2 ? (
        <div className="empty">
          <h2>Search everything in one place</h2>
          <p>Your own library, Deezer previews, YouTube Music (when turned on), and (with your own keys) YouTube and Spotify links.</p>
          {recent.length > 0 ? (
            <div className="chips">
              {recent.map((r) => (
                <button key={r} type="button" className="chip" onClick={() => setText(r)}>{r}</button>
              ))}
              <button type="button" className="chip" onClick={searches.clear}>Clear recent</button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="statuses" role="status" aria-live="polite">
            {busy ? <span className="pill">Searching…</span> : null}
            {out?.results.filter((r) => r.state === "error" || r.state === "unavailable").map((r) => (
              <span key={r.id} className={`pill ${r.state === "error" ? "bad" : ""}`} title={r.message}>{r.name}: {r.state === "error" ? `failed - ${r.message}` : "not connected"}</span>
            ))}
            {out && !busy ? <span className="pill">{shown.length} {shown.length === 1 ? "result" : "results"}{out.fromCache ? " (saved a moment ago)" : ""}</span> : null}
          </div>
          {busy && !out ? (
            <div className="skeletons" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton" />)}</div>
          ) : (
            <TrackTable
              tracks={shown}
              showProvider
              onPlay={(i) => {
                searches.push(text);
                playList(shown, i);
              }}
              empty={<div className="empty"><h2>No results</h2><p>Nothing matched “{text.trim()}”. Check the spelling, try fewer words, or turn on more sources above. Only the first 25 results from each online source are shown.</p></div>}
            />
          )}
        </>
      )}
    </div>
  );
}
