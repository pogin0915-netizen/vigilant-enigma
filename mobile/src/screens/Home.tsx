import { GENRE_NOTE, recommend, relatedArtists, similarTracks, type LibTrack } from "@sonora/core/discovery/discovery";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { ensureNotificationPermission, getPlayer, playTracks, usePlayerState } from "../platform/player";
import { debugLog } from "../platform/diag";
import { scanDeviceAudio } from "../platform/scanner";
import { library, libraryStore, type LibraryTrack } from "../state/library";
import { nav } from "../state/nav";
import { colors, space, type } from "../theme";
import { useStore } from "../util/store";
import { Artwork, Button, Empty, Section } from "../ui/kit";

export function ScanButton({ label = "Scan this device for music" }: { label?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | undefined>();
  return (
    <View style={{ gap: space.sm }}>
      <Button
        label={busy ? "Scanning…" : label}
        icon="musical-notes"
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          setMsg(undefined);
          const r = await scanDeviceAudio();
          setBusy(false);
          debugLog.info("scan", r.ok ? `found ${r.tracks.length}, skipped ${r.skipped}` : `failed: ${r.message}`);
          if (r.ok) {
            library.setTracks(r.tracks);
            setMsg(`Found ${r.tracks.length} songs${r.skipped > 0 ? ` (${r.skipped} skipped: unsupported or zero length)` : ""}.`);
          } else setMsg(r.message);
        }}
      />
      {msg ? <Text style={type.small}>{msg}</Text> : null}
    </View>
  );
}

function Shelf({ tracks, onPlay }: { tracks: LibraryTrack[]; onPlay: (i: number) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }}>
      {tracks.map((t, i) => (
        <Pressable key={t.id} onPress={() => onPlay(i)} accessibilityRole="button" accessibilityLabel={`Play ${t.title} by ${t.artists.join(", ")}`} style={{ width: 128 }}>
          <Artwork seed={t.id} label={t.title} size={128} />
          <Text numberOfLines={1} style={[type.body, { marginTop: space.sm }]}>
            {t.title}
          </Text>
          <Text numberOfLines={1} style={type.small}>
            {t.artists.join(", ")}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function HomeScreen() {
  const lib = useStore(libraryStore);
  const player = usePlayerState();

  const byId = useMemo(() => new Map(lib.tracks.map((t) => [t.id, t])), [lib.tracks]);
  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: LibraryTrack[] = [];
    for (const h of lib.history) {
      const t = byId.get(h.trackId);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
      if (out.length >= 12) break;
    }
    return out;
  }, [lib.history, byId]);
  const favorites = useMemo(() => lib.favorites.map((id) => byId.get(id)).filter((t): t is LibraryTrack => !!t), [lib.favorites, byId]);
  const added = useMemo(() => [...lib.tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 12), [lib.tracks]);
  const mostPlayed = useMemo(
    () =>
      Object.entries(lib.playCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => byId.get(id))
        .filter((t): t is LibraryTrack => !!t)
        .slice(0, 12),
    [lib.playCounts, byId],
  );

  const signals = useMemo(() => ({ tracks: lib.tracks as LibTrack[], history: lib.history, playCounts: lib.playCounts, favorites: lib.favorites }), [lib.tracks, lib.history, lib.playCounts, lib.favorites]);
  const suggested = useMemo(() => recommend(signals, Date.now(), 6), [signals]);
  const likeCurrent = useMemo(() => (player.track ? similarTracks(player.track as LibTrack, signals, 8) : []), [player.track, signals]);
  const related = useMemo(() => (player.track?.artists[0] ? relatedArtists(player.track.artists[0], signals, 5) : []), [player.track, signals]);

  if (lib.tracks.length === 0) {
    return (
      <ScrollView contentContainerStyle={{ paddingTop: space.xl }}>
        <Text style={[type.title, { paddingHorizontal: space.lg }]}>Good to see you</Text>
        <Empty title="Your library is empty" hint="Sonora plays music stored on this device. Streaming services are not connected yet." action={<ScanButton />} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ paddingTop: space.xl, paddingBottom: space.xl }}>
      <Text style={[type.title, { paddingHorizontal: space.lg, marginBottom: space.xl }]}>Home</Text>

      {player.track ? (
        <Section title="Now playing">
          <Pressable onPress={nav.openPlayer} accessibilityRole="button" style={{ flexDirection: "row", gap: space.md, marginHorizontal: space.lg, padding: space.md, borderRadius: 16, backgroundColor: colors.surface, alignItems: "center" }}>
            <Artwork seed={player.track.id} label={player.track.title} size={56} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={type.body}>
                {player.track.title}
              </Text>
              <Text numberOfLines={1} style={type.small}>
                {player.track.artists.join(", ")}
              </Text>
            </View>
            <Button label="Lyrics" kind="ghost" onPress={() => nav.tab("lyrics")} />
          </Pressable>
        </Section>
      ) : null}

      {recent.length > 0 ? (
        <Section title="Recently played">
          <Shelf tracks={recent} onPlay={(i) => playTracks(recent, i)} />
        </Section>
      ) : null}
      {favorites.length > 0 ? (
        <Section title="Favorites">
          <Shelf tracks={favorites} onPlay={(i) => playTracks(favorites, i)} />
        </Section>
      ) : null}
      {mostPlayed.length > 0 ? (
        <Section title="Most played">
          <Shelf tracks={mostPlayed} onPlay={(i) => playTracks(mostPlayed, i)} />
        </Section>
      ) : null}
      {suggested.length > 0 ? (
        <Section title="Suggested for you">
          <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
            {suggested.map((x) => (
              <Pressable key={x.track.id} onPress={() => playTracks(suggested.map((y) => y.track as LibraryTrack), suggested.indexOf(x))} accessibilityRole="button" accessibilityLabel={`Play ${x.track.title}. ${x.reason}`} style={{ flexDirection: "row", gap: space.md, alignItems: "center" }}>
                <Artwork seed={x.track.id} label={x.track.title} size={44} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={type.body}>
                    {x.track.title}
                  </Text>
                  <Text numberOfLines={2} style={type.small}>
                    {x.reason}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        </Section>
      ) : null}
      {likeCurrent.length > 0 && player.track ? (
        <Section title={`Like “${player.track.title}”`}>
          <Shelf tracks={likeCurrent.map((x) => x.track as LibraryTrack)} onPlay={(i) => playTracks(likeCurrent.map((x) => x.track as LibraryTrack), i)} />
        </Section>
      ) : null}
      {related.length > 0 ? (
        <Section title={`You often play with ${player.track?.artists[0] ?? ""}`}>
          <View style={{ paddingHorizontal: space.lg, gap: 2 }}>
            {related.map((r) => (
              <Text key={r.artist} style={type.body}>
                {r.artist} <Text style={type.small}>· {r.sessions} listening {r.sessions === 1 ? "session" : "sessions"}</Text>
              </Text>
            ))}
            <Text style={type.tiny}>Based on your own listening history on this device.</Text>
          </View>
        </Section>
      ) : null}
      <Section title="Recently added">
        <Shelf tracks={added} onPlay={(i) => playTracks(added, i)} />
      </Section>
      {lib.playlists.length > 0 ? (
        <Section title="Playlists" right={<Button label="Open" kind="ghost" onPress={() => nav.tab("library")} />}>
          <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
            {lib.playlists.slice(0, 5).map((p) => (
              <Text key={p.id} style={type.body}>
                {p.name} <Text style={type.small}>· {p.trackIds.length} songs</Text>
              </Text>
            ))}
          </View>
        </Section>
      ) : null}
      <Text style={[type.tiny, { paddingHorizontal: space.lg, marginBottom: space.md }]}>{GENRE_NOTE}</Text>
      <View style={{ paddingHorizontal: space.lg }}>
        <Button label="Shuffle all songs" icon="shuffle" onPress={() => {
          void ensureNotificationPermission();
          const p = getPlayer();
          p.setShuffle(true);
          void p.playQueue(lib.tracks, Math.floor(Math.random() * lib.tracks.length));
        }} />
      </View>
    </ScrollView>
  );
}
