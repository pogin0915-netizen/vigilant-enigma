import type { ProviderId } from "@sonora/core/providers/types";
import type { SearchOutcome } from "@sonora/core/search/unified";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { playTracks } from "../platform/player";
import { loadSearchHistory, saveSearchHistory, unifiedSearch } from "../platform/search";
import { libraryStore, type LibraryTrack } from "../state/library";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Chip, Empty, Icon } from "../ui/kit";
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
  const [q, setQ] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [dur, setDur] = useState<(typeof DURATIONS)[number]["id"]>("any");
  const [showFilters, setShowFilters] = useState(false);
  const [sources, setSources] = useState<ProviderId[]>([]);
  const [outcome, setOutcome] = useState<SearchOutcome | undefined>(undefined);
  const [history, setHistory] = useState<string[]>([]);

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
      void unifiedSearch
        .run(query, { providers: sources, artist, album, ...(d.min !== undefined ? { minDurationMs: d.min } : {}), ...(d.max !== undefined ? { maxDurationMs: d.max } : {}) }, ctl.signal, { recordHistory: false })
        .then((o) => !ctl.signal.aborted && setOutcome(o));
    }, 220);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q, artist, album, dur, sources, lib.tracks]);

  const commit = () => {
    if (q.trim()) {
      void unifiedSearch.run(q, {}, undefined, { recordHistory: true }).then(() => {
        setHistory(unifiedSearch.history());
        saveSearchHistory();
      });
    }
  };

  const songs = useMemo(() => (outcome?.merged ?? []).filter((t): t is LibraryTrack => t.provider === "local"), [outcome]);
  const { artists, albums } = useMemo(() => {
    const n = norm(q.trim());
    const group = (key: (t: LibraryTrack) => string | undefined) => {
      const m = new Map<string, LibraryTrack[]>();
      for (const t of songs) {
        const k = key(t);
        if (k) m.set(k, [...(m.get(k) ?? []), t]);
      }
      return [...m.entries()].filter(([k]) => n !== "" && norm(k).includes(n));
    };
    return { artists: group((t) => t.artists[0]), albums: group((t) => t.album) };
  }, [songs, q]);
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
            <Pressable key={`${g.kind}:${g.k}`} onPress={() => playTracks(g.ts, 0)} accessibilityRole="button" accessibilityLabel={`Play ${g.kind} ${g.k}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface }}>
              <Icon name={g.kind === "Artist" ? "person" : "disc"} size={20} color={colors.textDim} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={type.body}>
                  {g.k}
                </Text>
                <Text style={type.small}>
                  {g.kind} · {g.ts.length} songs
                </Text>
              </View>
              <Icon name="play" size={18} color={colors.accent} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {songs.length > 0 ? <Text style={[type.tiny, { paddingHorizontal: space.lg }]}>SONGS</Text> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <Text style={type.title}>Search</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: space.lg, borderWidth: 1, borderColor: colors.border }}>
          <Icon name="search" size={18} color={colors.textDim} />
          <TextInput value={q} onChangeText={setQ} onSubmitEditing={commit} placeholder="Songs, artists, albums" placeholderTextColor={colors.textFaint} style={{ flex: 1, color: colors.text, paddingVertical: 12 }} autoCorrect={false} accessibilityLabel="Search your music" returnKeyType="search" />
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
          <View style={{ gap: 2 }}>
            {unavailable.map((u) => (
              <Text key={u.id} style={type.tiny}>
                {u.name}: {u.status.reason}
              </Text>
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
        history.length > 0 ? (
          <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
            <Text style={type.tiny}>RECENT SEARCHES</Text>
            <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
              {history.slice(0, 10).map((h) => (
                <Chip key={h} label={h} onPress={() => setQ(h)} />
              ))}
            </View>
          </View>
        ) : (
          <Empty title="Find something to play" hint="Search by title, artist or album." />
        )
      ) : (
        <TrackList tracks={songs} header={header} empty={<Empty title="No matches" hint={`Nothing on this device matches “${q}”.`} />} />
      )}
    </View>
  );
}
