import { GENRE_NOTE, recommend, relatedArtists, similarTracks, type LibTrack } from "@sonora/core/discovery/discovery";
import React, { useMemo, useState } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { ensureNotificationPermission, getPlayer, playTracks, usePlayerState } from "../platform/player";
import { debugLog } from "../platform/diag";
import { scanDeviceAudio } from "../platform/scanner";
import { library, libraryStore, type LibraryTrack } from "../state/library";
import { nav } from "../state/nav";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Artwork, Button, Empty, Icon, Section } from "../ui/kit";
import { Aurora, Card, Mosaic, PlayDisc, Tap, hueOf } from "../ui/glass";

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

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Late night";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function Shelf({ tracks, onPlay }: { tracks: LibraryTrack[]; onPlay: (i: number) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.lg }}>
      {tracks.map((t, i) => (
        <Tap key={t.id} onPress={() => onPlay(i)} accessibilityRole="button" accessibilityLabel={`Play ${t.title} by ${t.artists.join(", ")}`} containerStyle={{ width: 144 }}>
          <Artwork seed={t.id} label={t.title} size={144} rounded={radius.lg} glow />
          <Text numberOfLines={1} style={[type.body, { marginTop: space.md, fontWeight: "700" }]}>
            {t.title}
          </Text>
          <Text numberOfLines={1} style={type.small}>
            {t.artists.join(", ")}
          </Text>
        </Tap>
      ))}
    </ScrollView>
  );
}

/** The big card at the top: what is playing now, or the last song you played. */
function Hero({ track, current, playing, onToggle }: { track: LibraryTrack; current: boolean; playing: boolean; onToggle: () => void }) {
  return (
    <Card hue={hueOf(track.id)} style={{ marginHorizontal: space.lg, padding: space.lg, marginBottom: space.xl }}>
      <Text style={[type.tiny, { letterSpacing: 1.2, marginBottom: space.md }]}>{current ? (playing ? "NOW PLAYING" : "PAUSED") : "PICK UP WHERE YOU LEFT OFF"}</Text>
      <View style={{ flexDirection: "row", gap: space.lg, alignItems: "center" }}>
        <Tap onPress={nav.openPlayer} accessibilityRole="button" accessibilityLabel="Open player" scale={0.95}>
          <Artwork seed={track.id} label={track.title} size={96} rounded={radius.lg} glow />
        </Tap>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={[type.h2, { fontSize: 21, fontWeight: "800", letterSpacing: -0.3 }]}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={[type.small, { marginTop: 2 }]}>
            {track.artists.join(", ")}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.lg }}>
        <Tap onPress={onToggle} accessibilityRole="button" accessibilityLabel={playing ? "Pause" : "Play"} scale={0.92}>
          <PlayDisc size={46} halo={false}>
            <Icon name={playing ? "pause" : "play"} size={24} color="#0a0d16" />
          </PlayDisc>
        </Tap>
        <Button label="Lyrics" icon="sparkles" kind="ghost" onPress={() => nav.tab("lyrics")} />
        {current ? <Button label="Open player" kind="ghost" onPress={nav.openPlayer} /> : null}
      </View>
    </Card>
  );
}

export function HomeScreen() {
  const lib = useStore(libraryStore);
  const player = usePlayerState();
  const { width } = useWindowDimensions();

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
  // A small grid of things to jump into: your latest plays first, then favorites, then new files.
  const quick = useMemo(() => {
    const seen = new Set<string>();
    const out: LibraryTrack[] = [];
    for (const t of [...recent.slice(0, 4), ...favorites.slice(0, 4), ...added]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
      if (out.length >= 6) break;
    }
    return out;
  }, [recent, favorites, added]);

  const signals = useMemo(() => ({ tracks: lib.tracks as LibTrack[], history: lib.history, playCounts: lib.playCounts, favorites: lib.favorites }), [lib.tracks, lib.history, lib.playCounts, lib.favorites]);
  const suggested = useMemo(() => recommend(signals, Date.now(), 6), [signals]);
  const likeCurrent = useMemo(() => (player.track ? similarTracks(player.track as LibTrack, signals, 8) : []), [player.track, signals]);
  const related = useMemo(() => (player.track?.artists[0] ? relatedArtists(player.track.artists[0], signals, 5) : []), [player.track, signals]);

  const heroTrack = (player.track ? (byId.get(player.track.id) ?? (player.track as LibraryTrack)) : recent[0]) as LibraryTrack | undefined;
  const hue = hueOf(heroTrack?.id ?? lib.tracks[0]?.id);
  const playing = player.status === "playing" || player.status === "buffering" || player.status === "loading";
  const cell = (width - space.lg * 2 - space.sm) / 2;

  if (lib.tracks.length === 0) {
    return (
      <View style={{ flex: 1 }}>
        <Aurora hue={hue} />
        <ScrollView contentContainerStyle={{ paddingTop: space.xxl }}>
          <Text style={[type.title, { paddingHorizontal: space.lg, fontSize: 32 }]}>{greeting()}</Text>
          <Empty title="Your library is empty" hint="Sonora plays music stored on this device. Streaming services are not connected yet." action={<ScanButton />} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Aurora hue={hue} />
      <ScrollView contentContainerStyle={{ paddingTop: space.xxl, paddingBottom: space.xl }}>
        <View style={{ paddingHorizontal: space.lg, marginBottom: space.xl }}>
          <Text style={[type.title, { fontSize: 32, letterSpacing: -0.8 }]}>{greeting()}</Text>
          <Text style={[type.small, { marginTop: 2 }]}>{lib.tracks.length} songs on this device</Text>
        </View>

        {heroTrack ? <Hero track={heroTrack} current={!!player.track} playing={!!player.track && playing} onToggle={() => (player.track ? getPlayer().toggle() : playTracks(recent, 0))} /> : null}

        {quick.length > 0 ? (
          <Section title="Jump back in">
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingHorizontal: space.lg }}>
              {quick.map((t, i) => (
                <Tap key={t.id} onPress={() => playTracks(quick, i)} accessibilityRole="button" accessibilityLabel={`Play ${t.title} by ${t.artists.join(", ")}`} containerStyle={{ width: cell }} style={{ flexDirection: "row", alignItems: "center", gap: space.sm, padding: 6, paddingRight: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
                  <Artwork seed={t.id} label={t.title} size={46} rounded={radius.sm} />
                  <Text numberOfLines={2} style={[type.small, { flex: 1, color: colors.text, fontWeight: "600" }]}>
                    {t.title}
                  </Text>
                </Tap>
              ))}
            </View>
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
          <Section title="Suggested for you" hint="Picked from your own listening on this device">
            <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
              {suggested.map((x) => (
                <Tap key={x.track.id} onPress={() => playTracks(suggested.map((y) => y.track as LibraryTrack), suggested.indexOf(x))} accessibilityRole="button" accessibilityLabel={`Play ${x.track.title}. ${x.reason}`} scale={0.98}>
                  <Card hue={hueOf(x.track.id)} style={{ flexDirection: "row", gap: space.md, alignItems: "center", padding: space.sm, borderRadius: radius.lg }}>
                    <Artwork seed={x.track.id} label={x.track.title} size={52} rounded={radius.md} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[type.body, { fontWeight: "700" }]}>
                        {x.track.title}
                      </Text>
                      <Text numberOfLines={2} style={type.small}>
                        {x.reason}
                      </Text>
                    </View>
                    <Icon name="play-circle" size={30} color={colors.accent} />
                  </Card>
                </Tap>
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
            <Card style={{ marginHorizontal: space.lg, padding: space.lg, gap: 6 }}>
              {related.map((r) => (
                <View key={r.artist} style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
                  <Text numberOfLines={1} style={[type.body, { flex: 1, fontWeight: "600" }]}>
                    {r.artist}
                  </Text>
                  <Text style={type.small}>
                    {r.sessions} {r.sessions === 1 ? "session" : "sessions"}
                  </Text>
                </View>
              ))}
              <Text style={[type.tiny, { marginTop: 4 }]}>Based on your own listening history on this device.</Text>
            </Card>
          </Section>
        ) : null}
        <Section title="Recently added">
          <Shelf tracks={added} onPlay={(i) => playTracks(added, i)} />
        </Section>
        {lib.playlists.length > 0 ? (
          <Section title="Playlists" right={<Button label="Open" kind="ghost" onPress={() => nav.tab("library")} />}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.lg }}>
              {lib.playlists.slice(0, 8).map((p) => {
                const ts = p.trackIds.map((id) => byId.get(id)).filter((t): t is LibraryTrack => !!t);
                return (
                  <Tap key={p.id} onPress={() => nav.tab("library")} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.trackIds.length} songs. Opens Library`} containerStyle={{ width: 124 }}>
                    <Mosaic seeds={ts.map((t) => t.id)} labels={ts.map((t) => t.title)} size={124} rounded={radius.lg} />
                    <Text numberOfLines={1} style={[type.body, { marginTop: space.sm, fontWeight: "700" }]}>
                      {p.name}
                    </Text>
                    <Text style={type.small}>{p.trackIds.length} songs</Text>
                  </Tap>
                );
              })}
            </ScrollView>
          </Section>
        ) : null}
        <Text style={[type.tiny, { paddingHorizontal: space.lg, marginBottom: space.md }]}>{GENRE_NOTE}</Text>
        <View style={{ paddingHorizontal: space.lg }}>
          <Button
            label="Shuffle all songs"
            icon="shuffle"
            onPress={() => {
              void ensureNotificationPermission();
              const p = getPlayer();
              p.setShuffle(true);
              void p.playQueue(lib.tracks, Math.floor(Math.random() * lib.tracks.length));
            }}
          />
        </View>
      </ScrollView>
    </View>
  );
}
