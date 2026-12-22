import React, { useMemo, useState } from "react";
import { FlatList, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { getPlayer, playTracks } from "../platform/player";
import { library, libraryStore, type LibraryTrack } from "../state/library";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Artwork, Button, Chip, Empty, Icon } from "../ui/kit";
import { Aurora, Mosaic, PillTabs, Tap, hueOf } from "../ui/glass";
import { TrackList } from "../ui/TrackList";
import { ScanButton } from "./Home";

type Mode = "songs" | "albums" | "artists" | "playlists" | "favorites";
const MODES: [Mode, string][] = [
  ["songs", "Songs"],
  ["albums", "Albums"],
  ["artists", "Artists"],
  ["playlists", "Playlists"],
  ["favorites", "Favorites"],
];

interface Group {
  key: string;
  title: string;
  subtitle: string;
  tracks: LibraryTrack[];
  playlistId?: string;
  kind: Mode;
}

export function LibraryScreen() {
  const lib = useStore(libraryStore);
  const [mode, setMode] = useState<Mode>("songs");
  const [sort, setSort] = useState<"title" | "recent">("title");
  const [open, setOpen] = useState<Group | undefined>();
  const [newName, setNewName] = useState("");
  const { width } = useWindowDimensions();

  const byId = useMemo(() => new Map(lib.tracks.map((t) => [t.id, t])), [lib.tracks]);
  const songs = useMemo(() => [...lib.tracks].sort((a, b) => (sort === "title" ? a.title.localeCompare(b.title) : b.addedAt - a.addedAt)), [lib.tracks, sort]);
  const favs = useMemo(() => lib.favorites.map((id) => byId.get(id)).filter((t): t is LibraryTrack => !!t), [lib.favorites, byId]);

  const groups = useMemo<Group[]>(() => {
    const build = (key: (t: LibraryTrack) => string | undefined, label: string): Group[] => {
      const m = new Map<string, LibraryTrack[]>();
      for (const t of lib.tracks) {
        const k = key(t);
        if (k) m.set(k, [...(m.get(k) ?? []), t]);
      }
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, ts]) => ({ key: `${label}:${k}`, title: k, subtitle: `${ts.length} songs`, tracks: ts, kind: mode }));
    };
    if (mode === "albums") return build((t) => t.album, "album");
    if (mode === "artists") return build((t) => t.artists[0], "artist");
    if (mode === "playlists") {
      return lib.playlists.map((p) => ({ key: p.id, title: p.name, subtitle: `${p.trackIds.length} songs`, tracks: p.trackIds.map((id) => byId.get(id)).filter((t): t is LibraryTrack => !!t), playlistId: p.id, kind: mode }));
    }
    return [];
  }, [mode, lib.tracks, lib.playlists, byId]);

  const header = (
    <View style={{ padding: space.lg, paddingTop: space.xxl, gap: space.lg }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <Text style={[type.title, { fontSize: 32, letterSpacing: -0.8 }]}>Library</Text>
        <Text style={type.small}>{lib.tracks.length} songs</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <PillTabs
          items={MODES}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setOpen(undefined);
          }}
        />
      </ScrollView>
    </View>
  );
  const aurora = <Aurora hue={open ? hueOf(open.tracks[0]?.id) : 262} height={340} strength={0.85} />;

  if (lib.tracks.length === 0) {
    return (
      <View style={{ flex: 1 }}>
        {aurora}
        {header}
        <Empty title="Nothing here yet" hint="Scan this device to add the music stored on it. Your files are never moved or changed." action={<ScanButton />} />
      </View>
    );
  }

  if (open) {
    const cover = open.tracks[0];
    const playAll = (shuffle: boolean) => {
      if (open.tracks.length === 0) return;
      if (shuffle) getPlayer().setShuffle(true);
      playTracks(open.tracks, shuffle ? Math.floor(Math.random() * open.tracks.length) : 0);
    };
    return (
      <View style={{ flex: 1 }}>
        {aurora}
        <TrackList
          tracks={open.tracks}
          header={
            <View style={{ padding: space.lg, paddingTop: space.xl, gap: space.md, alignItems: "center" }}>
              <View style={{ alignSelf: "flex-start" }}>
                <Chip label="‹ Back" onPress={() => setOpen(undefined)} />
              </View>
              <View style={{ marginTop: space.md, marginBottom: space.sm }}>
                {open.kind === "playlists" ? (
                  <Mosaic seeds={open.tracks.map((t) => t.id)} labels={open.tracks.map((t) => t.title)} size={190} rounded={radius.lg} />
                ) : (
                  <Artwork seed={cover?.id ?? open.key} label={open.title} size={190} rounded={open.kind === "artists" ? 95 : radius.lg} glow />
                )}
              </View>
              <Text numberOfLines={2} style={[type.title, { textAlign: "center", fontSize: 26 }]}>
                {open.title}
              </Text>
              <Text style={type.small}>{open.subtitle}</Text>
              <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap", justifyContent: "center" }}>
                <Button label="Play" icon="play" disabled={open.tracks.length === 0} onPress={() => playAll(false)} />
                <Button label="Shuffle" icon="shuffle" kind="ghost" disabled={open.tracks.length === 0} onPress={() => playAll(true)} />
                {open.playlistId ? (
                  <Button
                    label="Delete playlist"
                    kind="danger"
                    onPress={() => {
                      library.deletePlaylist(open.playlistId as string);
                      setOpen(undefined);
                    }}
                  />
                ) : null}
              </View>
            </View>
          }
          empty={<Empty title="Empty playlist" hint="Use “Add to playlist” in any song's menu." />}
        />
      </View>
    );
  }

  if (mode === "songs" || mode === "favorites") {
    return (
      <View style={{ flex: 1 }}>
        {aurora}
        <TrackList
          tracks={mode === "songs" ? songs : favs}
          header={
            <View>
              {header}
              {mode === "songs" ? (
                <View style={{ flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md }}>
                  <Chip label="A–Z" active={sort === "title"} onPress={() => setSort("title")} />
                  <Chip label="Recently added" active={sort === "recent"} onPress={() => setSort("recent")} />
                </View>
              ) : null}
            </View>
          }
          empty={<Empty title="No favorites yet" hint="Tap ⋮ on a song, then “Add to favorites”." />}
        />
      </View>
    );
  }

  const cols = mode === "albums" ? 2 : mode === "artists" ? 3 : 1;
  const gap = space.md;
  const cell = (width - space.lg * 2 - gap * (cols - 1)) / cols;
  const create =
    mode === "playlists" ? (
      <View style={{ flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md }}>
        <TextInput value={newName} onChangeText={setNewName} placeholder="New playlist name" placeholderTextColor={colors.textFaint} accessibilityLabel="New playlist name" style={{ flex: 1, color: colors.text, backgroundColor: colors.surfaceStrong, borderRadius: radius.pill, paddingHorizontal: space.lg, borderWidth: 1, borderColor: colors.border }} />
        <Button
          label="Create"
          disabled={newName.trim() === ""}
          onPress={() => {
            library.createPlaylist(newName);
            setNewName("");
          }}
        />
      </View>
    ) : null;

  return (
    <View style={{ flex: 1 }}>
      {aurora}
      <FlatList
        key={`grid-${cols}`}
        data={groups}
        numColumns={cols}
        keyExtractor={(g) => g.key}
        columnWrapperStyle={cols > 1 ? { gap, paddingHorizontal: space.lg, marginBottom: space.lg } : undefined}
        contentContainerStyle={{ paddingBottom: space.xl }}
        ListHeaderComponent={
          <View>
            {header}
            {create}
          </View>
        }
        ListEmptyComponent={<Empty title={mode === "playlists" ? "No playlists yet" : `No ${mode} found`} hint={mode === "albums" || mode === "artists" ? "Groups come from file names and folders. Embedded tags are not read yet." : undefined} />}
        initialNumToRender={12}
        windowSize={7}
        renderItem={({ item: g }) => {
          const seed = g.tracks[0]?.id ?? g.key;
          if (mode === "playlists") {
            return (
              <Tap onPress={() => setOpen(g)} accessibilityRole="button" accessibilityLabel={`${g.title}, ${g.subtitle}`} containerStyle={{ marginHorizontal: space.sm }} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.sm, borderRadius: radius.lg }} scale={0.98}>
                <Mosaic seeds={g.tracks.map((t) => t.id)} labels={g.tracks.map((t) => t.title)} size={64} rounded={radius.md} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[type.body, { fontWeight: "700" }]}>
                    {g.title}
                  </Text>
                  <Text style={type.small}>{g.subtitle}</Text>
                </View>
                <Icon name="chevron-forward" size={18} color={colors.textFaint} />
              </Tap>
            );
          }
          const round = mode === "artists";
          return (
            <Tap onPress={() => setOpen(g)} accessibilityRole="button" accessibilityLabel={`${g.title}, ${g.subtitle}`} containerStyle={{ width: cell }} style={{ alignItems: round ? "center" : "flex-start" }}>
              <Artwork seed={seed} label={g.title} size={cell} rounded={round ? cell / 2 : radius.lg} />
              <Text numberOfLines={1} style={[type.body, { marginTop: space.sm, fontWeight: "700", width: cell, textAlign: round ? "center" : "left" }]}>
                {g.title}
              </Text>
              <Text numberOfLines={1} style={[type.small, { width: cell, textAlign: round ? "center" : "left" }]}>
                {g.subtitle}
              </Text>
            </Tap>
          );
        }}
      />
    </View>
  );
}
