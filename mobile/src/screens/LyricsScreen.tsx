import { canUseConstellation, getCapabilities } from "@sonora/core/providers/capabilities";
import type { Lyrics, SyncLevel } from "@sonora/core/lyrics/types";
import { checkVersion, EASING_BEZIER, fontFamilyFor, lineVisual, offsetToSync, type LyricsStyle } from "@sonora/core/lyrics/style";
import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, FlatList, Modal, Pressable, Text, TextInput, View } from "react-native";
import { ArrangeToolbar } from "../constellation/ArrangeToolbar";
import { editor } from "../state/editor";
import { ConstellationControls } from "../constellation/ConstellationControls";
import { ConstellationView } from "../constellation/ConstellationView";
import { useLyrics, type UseLyrics } from "../platform/lyrics";
import { getPlayer, useActiveLine, usePlayerState, usePosition } from "../platform/player";
import { nav } from "../state/nav";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type, themed } from "../theme";
import { useStore } from "../util/store";
import { Button, Chip, Empty, IconButton } from "../ui/kit";

/** Toolbar button touch target (dp). 44 is the common minimum for comfortable, unambiguous taps. */
const TOOL = 44;

const LEVEL_LABEL: Record<SyncLevel, string> = {
  none: "Not synced",
  line: "Line-synced",
  word: "Word-synced",
  syllable: "Syllable-synced",
};

export function LyricsScreen() {
  const player = usePlayerState();
  const track = player.track;
  const lyr = useLyrics(track);
  const st = useStore(settingsStore);
  const [controls, setControls] = useState(false);
  const [editing, setEditing] = useState(false);
  const [paste, setPaste] = useState(false);
  const [caption, setCaption] = useState("");
  const [syncing, setSyncing] = useState(false);

  if (!track) return <Empty title="Nothing is playing" hint="Play a song to see its lyrics and constellation." />;

  const constellationAllowed = canUseConstellation(track.provider);
  const synced = lyr.lyrics !== undefined && lyr.lyrics.syncLevel !== "none";
  const view = st.lyricsView === "constellation" && constellationAllowed && synced ? "constellation" : "lines";

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={type.h2}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={type.small}>
            {track.artists.join(", ")}
          </Text>
        </View>
        <IconButton box={TOOL} name="swap-horizontal" label="Switch between lyrics and constellation" active={view === "constellation"} onPress={() => settings.set({ lyricsView: view === "constellation" ? "lines" : "constellation" })} />
        {view === "constellation" ? <IconButton box={TOOL} name="color-wand-outline" label="Constellation settings" onPress={() => setControls(true)} /> : null}
        {view === "constellation" ? <IconButton box={TOOL} name="expand-outline" label="Fullscreen constellation" onPress={() => nav.fullscreen(true)} /> : null}
        <IconButton box={TOOL} name="create-outline" label="Add or paste your own lyrics" onPress={() => setPaste(true)} />
      </View>

      {!constellationAllowed ? (
        <Notice tone="warn" text={getCapabilities(track.provider).notes[0] ?? "Constellation is unavailable for this source."} />
      ) : null}

      <Status lyr={lyr} trackDurationMs={track.durationMs} />
      {syncing ? <Notice tone="info" text="Sync: listen, and the moment a line starts being sung, tap that line. The lyrics will shift to match. Tap Cancel to stop." /> : null}

      <View style={{ flex: 1 }}>
        {lyr.load.state === "loading" ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[type.small, { marginTop: space.md }]}>Finding lyrics…</Text>
          </View>
        ) : lyr.load.state === "choose" ? (
          <Chooser lyr={lyr} />
        ) : lyr.lyrics && lyr.timeline ? (
          view === "constellation" ? (
            <View style={{ flex: 1 }}>
              <View style={{ flex: 1 }}>
                <ConstellationView track={track} lyrics={lyr.lyrics} timeline={lyr.timeline} editing={editing} onActiveLine={setCaption} />
              </View>
              {editing ? <ArrangeToolbar onClose={() => setEditing(false)} /> : null}
              {/* Not shown (the view reveals words as they are sung), but kept for screen readers. */}
              <View pointerEvents="none" style={styles.caption}>
                <Text numberOfLines={2} accessibilityLiveRegion="polite" style={styles.captionText}>
                  {caption}
                </Text>
              </View>
            </View>
          ) : (
            <LinesView
              lyrics={lyr.lyrics}
              timeline={lyr.timeline}
              onPick={
                syncing
                  ? (line) => {
                      if (line.startMs === undefined) return;
                      const heard = getPlayer().clock.getPositionMs();
                      settings.setTimingOffset(track.id, offsetToSync(st.timingOffsets[track.id] ?? 0, line.startMs, heard));
                      setSyncing(false);
                    }
                  : undefined
              }
            />
          )
        ) : lyr.load.state === "instrumental" ? (
          <Empty title="Instrumental" hint="This track has no lyrics." />
        ) : lyr.load.state === "none" ? (
          <Empty
            title="No lyrics found"
            hint={lyr.load.errors.length > 0 ? `Lookup problem: ${lyr.load.errors[0]}` : "Nothing matched this track. You can paste your own lyrics."}
            action={
              <View style={{ gap: space.sm }}>
                <Button label="Try again" icon="refresh" onPress={lyr.refresh} />
                <Button label="Paste lyrics" icon="create-outline" kind="ghost" onPress={() => setPaste(true)} />
              </View>
            }
          />
        ) : null}
      </View>

      <TimingBar trackId={track.id} lyr={lyr} syncing={syncing} onSync={() => (syncing ? setSyncing(false) : (settings.set({ lyricsView: "lines" }), setSyncing(true)))} />
      <ConstellationControls visible={controls} onClose={() => setControls(false)} trackId={track.id} editing={editing} onToggleEditing={(v) => (v && editor.begin(track.id), setEditing(v))} />
      <PasteLyrics visible={paste} onClose={() => setPaste(false)} onSave={(t) => (lyr.setOwn(t), setPaste(false))} />
    </View>
  );
}

function Notice({ text, tone }: { text: string; tone: "warn" | "info" }) {
  return (
    <View style={[styles.notice, tone === "warn" && { borderColor: "rgba(255,196,107,0.4)" }]}>
      <Text style={[type.small, { color: tone === "warn" ? colors.warn : colors.textDim }]}>{text}</Text>
    </View>
  );
}

/** Honest provenance: where the lyrics came from and how precisely they are timed. */
function Status({ lyr, trackDurationMs }: { lyr: UseLyrics; trackDurationMs: number }) {
  const l = lyr.lyrics;
  if (!l) return null;
  const v = l.syncLevel === "none" ? undefined : checkVersion(l.meta, trackDurationMs);
  return (
    <View>
      <View style={styles.status}>
        <View style={styles.chips}>
          <Chip compact label={LEVEL_LABEL[l.syncLevel]} active={l.syncLevel === "word" || l.syncLevel === "syllable"} />
          {l.estimated ? <Chip compact label="Word timing estimated" /> : null}
        </View>
        {/* Own line, allowed to wrap: the attribution is long and variable, so it must never share a no-wrap row with the chips. */}
        <Text style={type.tiny} numberOfLines={2}>
          {l.source.attribution ?? l.source.provider}
          {lyr.load.state === "ready" && lyr.load.fromCache ? " · saved" : ""}
          {lyr.load.state === "ready" && !lyr.load.manual && lyr.load.confidence < 1 ? ` · match ${(lyr.load.confidence * 100).toFixed(0)}%` : ""}
        </Text>
      </View>
    {v?.state === "different" ? (
      <Notice tone="warn" text={`These lyrics were timed for a recording ${Math.abs(Math.round(v.diffMs / 1000))} s ${v.diffMs > 0 ? "longer" : "shorter"} than your file (a different cut?), so lines may be early or late. Tap Sync below to fix it by ear.`} />
    ) : null}
    </View>
  );
}

function TimingBar({ trackId, lyr, syncing, onSync }: { trackId: string; lyr: UseLyrics; syncing: boolean; onSync: () => void }) {
  const st = useStore(settingsStore);
  const offset = st.timingOffsets[trackId] ?? 0;
  const l = lyr.lyrics;
  if (!l || l.syncLevel === "none") return null;
  const bump = (d: number) => settings.setTimingOffset(trackId, Math.max(-15000, Math.min(15000, offset + d)));
  const Step = ({ d, label }: { d: number; label: string }) => <Chip label={label} onPress={() => bump(d)} />;
  return (
    <View style={styles.timingBox}>
      {/* Each row is two groups that stay intact; on a narrow screen a whole group drops to the next line instead of one chip being orphaned. */}
      <View style={styles.timing}>
        <View style={styles.group}>
          <Text style={type.tiny}>YOUR TIMING</Text>
          <Text style={[type.small, { minWidth: 72, textAlign: "center" }]}>
            {offset > 0 ? "+" : ""}
            {offset} ms
          </Text>
          {offset !== 0 ? <Button label="Reset" kind="ghost" onPress={() => settings.setTimingOffset(trackId, 0)} /> : null}
        </View>
        <View style={styles.group}>
          <Chip label={syncing ? "Cancel" : "Sync by ear"} active={syncing} onPress={onSync} />
          {l.syncLevel === "line" ? <Chip label={st.estimateWordTiming ? "Estimating words" : "Estimate words"} active={st.estimateWordTiming} onPress={() => settings.set({ estimateWordTiming: !st.estimateWordTiming })} /> : null}
        </View>
      </View>
      <View style={styles.timing}>
        <View style={styles.group}>
          <Text style={type.tiny}>EARLIER</Text>
          <Step d={-1000} label="1 s" />
          <Step d={-250} label="250" />
          <Step d={-50} label="50" />
        </View>
        <View style={styles.group}>
          <Text style={type.tiny}>LATER</Text>
          <Step d={50} label="50" />
          <Step d={250} label="250" />
          <Step d={1000} label="1 s" />
        </View>
      </View>
    </View>
  );
}

type Line = Lyrics["lines"][number];
type Timeline = NonNullable<UseLyrics["timeline"]>;
type WordTimes = Map<string, { startMs: number }>;

function textStyleFor(st: LyricsStyle) {
  return { fontFamily: fontFamilyFor(st.family), fontWeight: String(st.weight) as "400", fontSize: st.size, lineHeight: Math.round(st.size * st.lineSpacing), textAlign: st.align } as const;
}

/** Extra spaces between words to approximate a word-spacing setting (React Native has no word-spacing style). */
function gapFor(st: LyricsStyle): string {
  return " ".repeat(1 + Math.round(st.wordSpacing / Math.max(1, st.size * 0.3)));
}

/** The words of the line being sung. The only part of the list that follows the playback position. */
function ActiveWords({ line, wordMap, st }: { line: Line; wordMap: WordTimes; st: LyricsStyle }) {
  const pos = usePosition(100);
  const gap = gapFor(st);
  return (
    <>
      {line.words.map((w, i) => {
        const tw = wordMap.get(w.id);
        const lit = tw ? pos >= tw.startMs : false;
        const litStyle =
          st.highlight === "bold"
            ? { color: st.activeColor, fontWeight: "800" as const }
            : st.highlight === "glow"
              ? { color: st.activeColor, textShadowColor: st.activeColor, textShadowRadius: 10, textShadowOffset: { width: 0, height: 0 } }
              : st.highlight === "underline"
                ? { color: st.activeColor, textDecorationLine: "underline" as const }
                : { color: st.activeColor };
        return (
          <Text key={w.id} style={lit ? litStyle : { color: st.inactiveColor }}>
            {w.text}
            {i < line.words.length - 1 ? gap : ""}
          </Text>
        );
      })}
    </>
  );
}

/**
 * One lyric line. Memoized: it re-renders only when its own state or the style changes. Moving between states
 * animates scale and opacity with the configured duration and easing (native driver, no JS work per frame).
 */
const LineRow = memo(function LineRow({ item, state, wordMap, st, onPick }: { item: Line; state: "active" | "past" | "upcoming"; wordMap: WordTimes; st: LyricsStyle; onPick?: ((line: Line) => void) | undefined }) {
  const target = lineVisual(state, st);
  const scale = useRef(new Animated.Value(target.scale)).current;
  const opacity = useRef(new Animated.Value(target.opacity)).current;
  useEffect(() => {
    const [a, b, c, d] = EASING_BEZIER[st.easing];
    const config = { duration: st.animMs, easing: Easing.bezier(a, b, c, d), useNativeDriver: true } as const;
    Animated.parallel([Animated.timing(scale, { toValue: target.scale, ...config }), Animated.timing(opacity, { toValue: target.opacity, ...config })]).start();
  }, [target.scale, target.opacity, st.animMs, st.easing]);

  const seekable = item.startMs !== undefined;
  const perWord = state === "active" && item.words.some((w) => w.timing !== "none");
  const origin = st.align === "left" ? "left center" : st.align === "right" ? "right center" : "center";
  return (
    <Pressable disabled={!seekable} onPress={() => (onPick ? onPick(item) : item.startMs !== undefined && getPlayer().seek(item.startMs))} accessibilityRole="button" accessibilityLabel={onPick ? `Sync here: ${item.text}` : `Lyric line: ${item.text}`}>
      <Animated.View style={{ opacity, transform: [{ scale }], transformOrigin: origin, marginBottom: space.lg }}>
        <Text style={[textStyleFor(st), { color: target.color }]}>{perWord ? <ActiveWords line={item} wordMap={wordMap} st={st} /> : st.wordSpacing > 0 ? item.text.replace(/ /g, gapFor(st)) : item.text}</Text>
      </Animated.View>
    </Pressable>
  );
});

function LinesView({ lyrics, timeline, onPick }: { lyrics: Lyrics; timeline: Timeline; onPick?: ((line: Line) => void) | undefined }) {
  // The list ends above the dock (the dock is in the layout flow). This slack is only so the last lines can still be
  // scrolled up to the reading position (35% from the top); it scales with the list height, not with the screen.
  const [listH, setListH] = useState(0);
  const active = useActiveLine(timeline, 100);
  const st = useStore(settingsStore).lyricsStyle;
  const ref = useRef<FlatList<Line>>(null);
  const lines = useMemo(() => lyrics.lines.filter((l) => l.words.length > 0), [lyrics]);
  const wordMap = useMemo(() => new Map(timeline.words.map((w) => [w.id, w] as const)), [timeline]);

  useEffect(() => {
    if (active < 0 || !timeline.isTimed) return;
    const idx = lines.findIndex((l) => l.index === active);
    // React Native cannot set a scroll duration: 0 means jump, anything else is the platform's smooth scroll.
    if (idx >= 0) ref.current?.scrollToIndex({ index: idx, viewPosition: 0.35, animated: st.scrollMs > 0 });
  }, [active]);

  return (
    <FlatList
      ref={ref}
      style={{ backgroundColor: st.background }}
      onLayout={(e) => setListH(Math.round(e.nativeEvent.layout.height))}
      data={lines}
      extraData={`${active}|${onPick ? 1 : 0}|${JSON.stringify(st)}`}
      keyExtractor={(l) => l.id}
      initialNumToRender={14}
      windowSize={9}
      maxToRenderPerBatch={8}
      removeClippedSubviews
      contentContainerStyle={{ padding: space.xl, paddingBottom: space.xl + Math.round(listH * 0.6) }}
      onScrollToIndexFailed={(info) => ref.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: st.scrollMs > 0 })}
      renderItem={({ item }) => <LineRow item={item} wordMap={wordMap} st={st} onPick={onPick} state={timeline.isTimed && item.index === active ? "active" : timeline.isTimed && item.index < active ? "past" : "upcoming"} />}
    />
  );
}

function Chooser({ lyr }: { lyr: UseLyrics }) {
  if (lyr.load.state !== "choose") return null;
  const options = lyr.load.outcome.options;
  return (
    <View style={{ flex: 1, padding: space.lg }}>
      <Text style={type.h2}>Which lyrics are right?</Text>
      <Text style={[type.small, { marginVertical: space.sm }]}>No result matched this track with high confidence, so none was applied automatically.</Text>
      <FlatList
        data={options}
        keyExtractor={(o) => o.candidate.providerId}
        renderItem={({ item }) => (
          <Pressable
            disabled={!item.candidate.lyrics}
            onPress={() => item.candidate.lyrics && lyr.choose(item.candidate.lyrics)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surfaceStrong }]}
          >
            <Text numberOfLines={1} style={type.body}>
              {item.candidate.title} — {item.candidate.artist}
            </Text>
            <Text style={type.small}>
              {item.candidate.provider} · {item.candidate.lyrics ? LEVEL_LABEL[item.candidate.lyrics.syncLevel] : "No lyrics"} · match {(item.match.score * 100).toFixed(0)}%
            </Text>
            <Text style={type.tiny}>{item.match.reasons.join(" · ")}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

function PasteLyrics({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.pasteWrap}>
        <Text style={type.h2}>Your lyrics</Text>
        <Text style={[type.small, { marginVertical: space.sm }]}>Paste plain text, or LRC with [mm:ss.xx] time tags (enhanced LRC word tags are supported). Saved lyrics replace the lookup for this song.</Text>
        <TextInput value={text} onChangeText={setText} multiline placeholder="[00:12.00]First line…" placeholderTextColor={colors.textFaint} style={styles.pasteInput} accessibilityLabel="Lyrics text" />
        <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.md }}>
          <Button label="Save" disabled={text.trim() === ""} onPress={() => (onSave(text), setText(""))} />
          <Button label="Cancel" kind="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = themed(() => ({
  header: { flexDirection: "row", alignItems: "center", paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: space.xs, gap: space.xs },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  notice: { marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  status: { gap: space.xs, paddingHorizontal: space.lg, paddingBottom: space.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.xs },
  timing: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: space.md, rowGap: space.xs, paddingHorizontal: space.lg, paddingVertical: space.xs },
  group: { flexDirection: "row", alignItems: "center", gap: space.xs },
  timingBox: { paddingBottom: space.xs },
  caption: { position: "absolute", left: space.xl, right: space.xl, bottom: space.lg, alignItems: "center", opacity: 0 },
  captionText: { color: colors.text, fontSize: 16, textAlign: "center", textShadowColor: "#000", textShadowRadius: 8 },
  line: { fontSize: 24, lineHeight: 34, fontWeight: "700", color: colors.textFaint, marginBottom: space.lg },
  lineActive: { color: colors.text },
  linePast: { color: colors.textDim },
  option: { padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, marginBottom: space.sm, gap: 2 },
  pasteWrap: { flex: 1, backgroundColor: colors.bg, padding: space.xl, paddingTop: 56 },
  pasteInput: { flex: 1, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md, textAlignVertical: "top", borderWidth: 1, borderColor: colors.border },
}));
