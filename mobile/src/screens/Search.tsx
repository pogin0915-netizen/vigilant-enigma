import type { ProviderId, Track } from "@sonora/core/providers/types";
import type { SearchOutcome } from "@sonora/core/search/unified";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { playTracks } from "../platform/player";
import { loadSearchHistory, saveSearchHistory, unifiedSearch } from "../platform/search";
import { innertube } from "../platform/youtubeMusic";
import { libraryStore, type LibraryTrack } from "../state/library";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Artwork, Button, Chip, Empty, Icon } from "../ui/kit";
import { Aurora, Card, Tap, hueOf } from "../ui/glass";
import { TrackList } from "../ui/TrackList";

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

const DURATIONS = [
  { id: "any", label: "Any length", min: undefined, max: undefined },
  { id: "short", label: "Under 3 min", min: undefined, max: 180_000 },
  { id: "mid", label: "3 to 5 min", min: 180_000, max: 300_000 },
  { id: "long", label: "Over 5 min", min: 300_000, max: undefined },
] as const;

export function SearchScreen() {
  const lib = useStore(libraryStore);
  const ytOn = useStore(settingsStore).youtubeMusic;
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [dur, setDur] = useState<(typeof DURATIONS)[number]["id"]>("any");
  const [showFilters, setShowFilters] = useState(false);
  const [sources, setSources] = useState<ProviderId[]>([]);
  const [outcome, setOutcome] = useState<SearchOutcome | undefined>(undefined);
  const [history, setHistory] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [showWhy, setShowWhy] = useState(false);

  useEffect(() => {
    void loadSearchHistory().then(() => setHistory(unifiedSearch.history()));
  }, []);

  // Search a moment after typing stops. The library changing (a new scan) re-runs it.
  useEffect(() => {
    const query = q.trim();
    if (query === "") {
      setOutcome(undefined);
      return;
    }
    const ctl = new AbortController();
    const d = DURATIONS.find((x) => x.id === dur) ?? DURATIONS[0];
    const timer = setTimeout(() => {
      const filters = { artist, album, ...(d.min !== undefined ? { minDurationMs: d.min } : {}), ...(d.max !== undefined ? { maxDurationMs: d.max } : {}) };
      const remote = ytOn && (sources.length === 0 || sources.includes("ytmusic"));
      const done = (o: SearchOutcome) => !ctl.signal.aborted && setOutcome(o);
      // Phone songs appear at once; YouTube Music results are added when they arrive (or fail).
      if (remote) {
        setSearchingRemote(true);
        void unifiedSearch.run(query, { ...filters, providers: ["local"] }, ctl.signal, { recordHistory: false }).then(done);
      } else setSearchingRemote(false);
      void unifiedSearch
        .run(query, { ...filters, providers: sources }, ctl.signal, { recordHistory: false })
        .then(done)
        .finally(() => !ctl.signal.aborted && setSearchingRemote(false));
    }, 220);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q, artist, album, dur, sources, lib.tracks, ytOn]);

  // Typing suggestions from YouTube Music, only while it is switched on.
  useEffect(() => {
    const query = q.trim();
    if (!ytOn || query.length < 2 || !focused) {
      setSuggestions([]);
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      innertube
        .suggestions(query, { signal: ctl.signal })
        .then((r) => !ctl.signal.aborted && setSuggestions(r.queries.filter((x) => x.toLowerCase() !== query.toLowerCase()).slice(0, 6)))
        .catch(() => !ctl.signal.aborted && setSuggestions([]));
    }, 300);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q, ytOn, focused]);

  const commit = () => {
    if (q.trim()) {
      void unifiedSearch.run(q, {}, undefined, { recordHistory: true }).then(() => {
        setHistory(unifiedSearch.history());
        saveSearchHistory();
      });
    }
  };

  const songs = useMemo<Track[]>(() => (outcome?.merged ?? []).filter((t) => t.provider === "local" || t.provider === "ytmusic"), [outcome]);
  // Artist and album shortcuts group the songs on this phone only.
  const localSongs = useMemo(() => songs.filter((t): t is LibraryTrack => t.provider === "local"), [songs]);
  const { artists, albums } = useMemo(() => {
    const n = norm(q.trim());
    const group = (key: (t: LibraryTrack) => string | undefined) => {
      const m = new Map<string, LibraryTrack[]>();
      for (const t of localSongs) {
        const k = key(t);
        if (k) m.set(k, [...(m.get(k) ?? []), t]);
      }
      return [...m.entries()].filter(([k]) => n !== "" && norm(k).includes(n));
    };
    return { artists: group((t) => t.artists[0]), albums: group((t) => t.album) };
  }, [localSongs, q]);
  const topArtists = useMemo(() => {
    const m = new Map<string, { count: number; id: string }>();
    for (const t of lib.tracks) {
      const a = t.artists[0];
      if (!a) continue;
      const cur = m.get(a);
      m.set(a, { count: (cur?.count ?? 0) + 1, id: cur?.id ?? t.id });
    }
    return [...m.entries()].sort((x, y) => y[1].count - x[1].count).slice(0, 10);
  }, [lib.tracks]);
  const statuses = unifiedSearch.statuses();
  const unavailable = statuses.filter((s) => !s.status.available);
  const failed = outcome?.results.filter((r) => r.state === "error") ?? [];

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {failed.map((f) => (
        <Text key={f.id} style={[type.small, { paddingHorizontal: space.lg, color: colors.warn }]}>
          {f.name} could not be searched: {f.message}
        </Text>
      ))}
      {artists.length + albums.length > 0 ? (
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          {[...artists.slice(0, 3).map(([k, ts]) => ({ k, ts, kind: "Artist" })), ...albums.slice(0, 3).map(([k, ts]) => ({ k, ts, kind: "Album" }))].map((g) => (
            <Tap key={`${g.kind}:${g.k}`} onPress={() => playTracks(g.ts, 0)} accessibilityRole="button" accessibilityLabel={`Play ${g.kind} ${g.k}`} scale={0.98}>
              <Card hue={hueOf(g.ts[0]?.id)} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.sm, borderRadius: radius.lg }}>
                <Artwork seed={g.ts[0]?.id ?? g.k} label={g.k} size={52} rounded={g.kind === "Artist" ? 26 : radius.md} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[type.body, { fontWeight: "700" }]}>
                    {g.k}
                  </Text>
                  <Text style={type.small}>
                    {g.kind} · {g.ts.length} songs
                  </Text>
                </View>
                <Icon name="play-circle" size={30} color={colors.accent} />
              </Card>
            </Tap>
          ))}
        </View>
      ) : null}
      {searchingRemote ? <Text style={[type.tiny, { paddingHorizontal: space.lg }]}>Searching YouTube Music…</Text> : null}
      {songs.length > 0 ? <Text style={[type.tiny, { paddingHorizontal: space.lg }]}>SONGS</Text> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <Aurora hue={205} strength={0.8} />
      <View style={{ padding: space.lg, paddingTop: space.xxl, gap: space.md }}>
        <Text style={[type.title, { fontSize: 32, letterSpacing: -0.8 }]}>Search</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, backgroundColor: colors.surfaceStrong, borderRadius: radius.pill, paddingHorizontal: space.lg, borderWidth: 1.5, borderColor: focused ? colors.accent : colors.border }}>
          <Icon name="search" size={20} color={focused ? colors.accent : colors.textDim} />
          <TextInput value={q} onChangeText={setQ} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onSubmitEditing={commit} placeholder={ytOn ? "Songs, artists, albums, YouTube Music" : "Songs, artists, albums"} placeholderTextColor={colors.textFaint} style={{ flex: 1, color: colors.text, paddingVertical: 14, fontSize: 16 }} autoCorrect={false} accessibilityLabel="Search your music" returnKeyType="search" />
          {q ? (
            <Pressable onPress={() => setQ("")} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
              <Icon name="close-circle" size={18} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
          {statuses.map((s) => (
            <Chip key={s.id} label={s.name} active={s.status.available && (sources.length === 0 || sources.includes(s.id))} disabled={!s.status.available} onPress={s.status.available ? () => setSources((cur) => (cur.includes(s.id) ? cur.filter((x) => x !== s.id) : [...cur, s.id])) : undefined} />
          ))}
          <Chip label={showFilters ? "Hide filters" : "Filters"} active={showFilters || artist !== "" || album !== "" || dur !== "any"} onPress={() => setShowFilters((v) => !v)} />
        </View>
        {unavailable.length > 0 ? (
          <View style={{ gap: space.xs }}>
            <Pressable onPress={() => setShowWhy((v) => !v)} accessibilityRole="button" accessibilityLabel={showWhy ? "Hide why some sources are off" : "Show why some sources are off"} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name={showWhy ? "chevron-down" : "information-circle-outline"} size={16} color={colors.textDim} />
              <Text style={type.tiny}>
                {unavailable.map((u) => u.name).join(", ")} {unavailable.length === 1 ? "is" : "are"} {unavailable.every((u) => u.id === "ytmusic") ? "turned off" : "not connected"}. {showWhy ? "Hide" : "Why?"}
              </Text>
            </Pressable>
            {showWhy
              ? unavailable.map((u) => (
                  <View key={u.id} style={{ gap: space.sm }}>
                    <Text style={type.tiny}>
                      {u.name}: {u.status.reason}
                    </Text>
                    {u.id === "ytmusic" ? <Button label="Turn on YouTube Music" icon="logo-youtube" kind="ghost" onPress={() => settings.set({ youtubeMusic: true })} /> : null}
                  </View>
                ))
              : null}
          </View>
        ) : null}
        {suggestions.length > 0 ? (
          <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
            {suggestions.map((x) => (
              <Chip key={x} label={x} compact onPress={() => setQ(x)} />
            ))}
          </View>
        ) : null}
        {showFilters ? (
          <View style={{ gap: space.sm }}>
            <TextInput value={artist} onChangeText={setArtist} placeholder="Artist contains…" placeholderTextColor={colors.textFaint} autoCorrect={false} style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 8, borderWidth: 1, borderColor: colors.border }} accessibilityLabel="Filter by artist" />
            <TextInput value={album} onChangeText={setAlbum} placeholder="Album contains…" placeholderTextColor={colors.textFaint} autoCorrect={false} style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 8, borderWidth: 1, borderColor: colors.border }} accessibilityLabel="Filter by album" />
            <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
              {DURATIONS.map((d) => (
                <Chip key={d.id} label={d.label} active={dur === d.id} onPress={() => setDur(d.id)} />
              ))}
            </View>
          </View>
        ) : null}
      </View>
      {q.trim() === "" ? (
        <ScrollView contentContainerStyle={{ paddingBottom: space.xl }} keyboardShouldPersistTaps="handled">
          {history.length > 0 ? (
            <View style={{ paddingHorizontal: space.lg, gap: space.sm, marginBottom: space.xl }}>
              <Text style={[type.tiny, { letterSpacing: 1.2 }]}>RECENT SEARCHES</Text>
              <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                {history.slice(0, 10).map((h) => (
                  <Chip key={h} label={h} onPress={() => setQ(h)} />
                ))}
              </View>
            </View>
          ) : null}
          {topArtists.length > 0 ? (
            <View style={{ gap: space.md }}>
              <Text style={[type.tiny, { letterSpacing: 1.2, paddingHorizontal: space.lg }]}>ARTISTS IN YOUR LIBRARY</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
                {topArtists.map(([name, info]) => (
                  <Tap key={name} onPress={() => setQ(name)} accessibilityRole="button" accessibilityLabel={`Search for ${name}`} containerStyle={{ width: 84, alignItems: "center" }} style={{ alignItems: "center" }} scale={0.94}>
                    <Artwork seed={info.id} label={name} size={84} rounded={42} glow />
                    <Text numberOfLines={1} style={[type.small, { color: colors.text, fontWeight: "600", marginTop: space.md, width: 84, textAlign: "center" }]}>
                      {name}
                    </Text>
                  </Tap>
                ))}
              </ScrollView>
            </View>
          ) : (
            <Empty title="Find something to play" hint="Search by title, artist or album." />
          )}
        </ScrollView>
      ) : (
        <TrackList tracks={songs} header={header} empty={<Empty title="No matches" hint={searchingRemote ? "Still searching YouTube Music…" : `Nothing matches “${q}”.`} />} />
      )}
    </View>
  );
}
