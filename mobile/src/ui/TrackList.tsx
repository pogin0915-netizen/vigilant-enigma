import React, { useState } from "react";
import { FlatList, Modal, Pressable, Text, View } from "react-native";
import type { Track } from "@sonora/core/providers/types";
import { addToQueue, getPlayer, playNextInQueue, playTracks } from "../platform/player";
import { library, libraryStore } from "../state/library";
import { colors, radius, space, type, themed } from "../theme";
import { formatTime } from "../util/format";
import { useStore } from "../util/store";
import { Artwork, Button, Icon, IconButton } from "./kit";
import { Tap } from "./glass";

export function TrackRow({ track, active, onPress, onMore }: { track: Track; active?: boolean; onPress: () => void; onMore: () => void }) {
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${track.title} by ${track.artists.join(", ")}${active ? ", now playing" : ""}`}
      containerStyle={styles.rowOuter}
      style={[styles.row, active && styles.rowActive]}
      scale={0.98}
    >
      <Artwork seed={track.id} label={track.title} size={50} rounded={radius.md} uri={track.artworkUrl} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[type.body, { fontWeight: "600" }, active && { color: colors.accent }]}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={[type.small, { marginTop: 1 }]}>
          {track.artists.join(", ")}
          {track.album ? ` · ${track.album}` : ""}
          {track.provider === "ytmusic" ? " · YouTube Music" : ""}
        </Text>
      </View>
      {active ? <Icon name="musical-notes" size={16} color={colors.accent} /> : <Text style={type.tiny}>{formatTime(track.durationMs)}</Text>}
      <IconButton name="ellipsis-vertical" size={18} color={colors.textDim} label={`More actions for ${track.title}`} onPress={onMore} />
    </Tap>
  );
}

/** A scrolling list of tracks with the standard per-track action menu. Tapping plays the list from that track. */
export function TrackList({ tracks, header, empty }: { tracks: Track[]; header?: React.ReactElement; empty?: React.ReactElement }) {
  const [menu, setMenu] = useState<Track | undefined>();
  const current = useCurrentId();
  return (
    <>
      <FlatList
        data={tracks}
        keyExtractor={(t) => t.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingBottom: space.xl }}
        renderItem={({ item, index }) => <TrackRow track={item} active={item.id === current} onPress={() => playTracks(tracks, index)} onMore={() => setMenu(item)} />}
        initialNumToRender={14}
        windowSize={9}
      />
      <TrackMenu track={menu} onClose={() => setMenu(undefined)} />
    </>
  );
}

function useCurrentId(): string | undefined {
  const [id, setId] = useState<string | undefined>(undefined);
  React.useEffect(() => {
    const p = getPlayer();
    setId(p.getState().track?.id);
    return p.subscribe((s) => setId(s.track?.id));
  }, []);
  return id;
}

export function TrackMenu({ track, onClose }: { track: Track | undefined; onClose: () => void }) {
  const lib = useStore(libraryStore);
  const [picking, setPicking] = useState(false);
  if (!track) return null;
  const local = track.provider === "local";
  const fav = lib.favorites.includes(track.id);
  const done = (fn: () => void) => () => {
    fn();
    setPicking(false);
    onClose();
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close menu" />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <Text numberOfLines={1} style={[type.h2, { marginBottom: 2 }]}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={[type.small, { marginBottom: space.md }]}>
          {track.artists.join(", ")}
        </Text>
        {picking ? (
          <View style={{ gap: space.sm }}>
            {lib.playlists.length === 0 ? <Text style={type.small}>No playlists yet. Create one in Library.</Text> : null}
            {lib.playlists.map((p) => (
              <MenuItem key={p.id} icon="list" label={p.name} onPress={done(() => library.addToPlaylist(p.id, track.id))} />
            ))}
            <MenuItem icon="add" label="New playlist with this track" onPress={done(() => library.addToPlaylist(library.createPlaylist(track.title), track.id))} />
          </View>
        ) : (
          <View style={{ gap: space.xs }}>
            <MenuItem icon="play-skip-forward" label="Play next" onPress={done(() => playNextInQueue(track))} />
            <MenuItem icon="add-circle-outline" label="Add to queue" onPress={done(() => addToQueue(track))} />
            {local ? <MenuItem icon={fav ? "heart" : "heart-outline"} label={fav ? "Remove from favorites" : "Add to favorites"} onPress={done(() => library.toggleFavorite(track.id))} /> : null}
            {local ? <MenuItem icon="albums-outline" label="Add to playlist" onPress={() => setPicking(true)} /> : null}
          </View>
        )}
        <View style={{ marginTop: space.lg }}>
          <Button label="Close" kind="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function MenuItem({ icon, label, onPress }: { icon: React.ComponentProps<typeof Icon>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: colors.surface }]}>
      <Icon name={icon} size={20} color={colors.textDim} />
      <Text style={type.body}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() => ({
  rowOuter: { marginHorizontal: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.sm, paddingVertical: 7, borderRadius: radius.lg },
  rowActive: { backgroundColor: colors.accentSoft },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.2)", marginBottom: space.lg, marginTop: -space.md },
  scrim: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#11131b", borderTopLeftRadius: radius.lg + 8, borderTopRightRadius: radius.lg + 8, padding: space.xl, paddingBottom: space.xxl },
  menuItem: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12, paddingHorizontal: space.sm, borderRadius: radius.md },
}));
