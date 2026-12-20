import { effectiveOffsetMs } from "@sonora/core/lyrics/style";
import { PROFILES } from "@sonora/core/perf/profiles";
import React, { useEffect, useState } from "react";
import { Platform, Share, Text, TextInput, View } from "react-native";
import { debugLog, useDebugLogVersion } from "../platform/diag";
import { lyricsCacheInfo, lyricsService } from "../platform/lyrics";
import { perfStore } from "../platform/perfMeter";
import { usePlayerState, usePosition } from "../platform/player";
import { clearSearchHistory, unifiedSearch } from "../platform/search";
import { library, libraryStore } from "../state/library";
import { settings, settingsStore, validateSettings, type SettingsState } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { Button, Chip } from "../ui/kit";
import { useStore } from "../util/store";

const EXPORT_KEYS = ["constellation", "perf", "lyricsStyle", "sync", "motion", "presets", "lyricsView", "estimateWordTiming", "reducedMotion", "timingOffsets", "compositions", "savedLayouts", "recipe", "savedRecipes", "themeId", "customThemes", "verboseLogs"] as const;

const kb = (n: number) => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`);

/**
 * Tools for finding out what is going on: app and device facts, how the lyric timing is being applied right now,
 * measured frame times, caches, the debug log, and moving all settings in or out as text.
 * Nothing here is sent anywhere. The log and the export stay on the device until you share them yourself.
 */
export function Diagnostics() {
  const st = useStore(settingsStore);
  const lib = useStore(libraryStore);
  const player = usePlayerState();
  const pos = usePosition(500);
  const perf = useStore(perfStore);
  const logVersion = useDebugLogVersion();
  const [cache, setCache] = useState<{ entries: number; bytes: number } | undefined>(undefined);
  const [msg, setMsg] = useState("");
  const [text, setText] = useState("");
  const [showLog, setShowLog] = useState(false);

  const refreshCache = () => void lyricsCacheInfo().then(setCache).catch(() => setCache(undefined));
  useEffect(refreshCache, []);

  const track = player.track;
  const trackOffset = track ? st.timingOffsets[track.id] : undefined;
  const eff = track ? effectiveOffsetMs(trackOffset, st.sync) : st.sync.globalOffsetMs;
  const snap = perf.snapshot;
  const lines = debugLog.all().slice(-60).reverse();
  void logVersion;

  const facts: [string, string][] = [
    ["Platform", `${Platform.OS} ${String(Platform.Version)}`],
    ["JS engine", (globalThis as { HermesInternal?: unknown }).HermesInternal ? "Hermes" : "other"],
    ["Songs in library", String(lib.tracks.length)],
    ["Performance profile", `${st.perf.profile} (quality uses blur: ${PROFILES[st.perf.profile].uiBlur ? "yes" : "no"})`],
    ["Requested frame rate", st.perf.targetFps === "auto" ? "Auto" : `${st.perf.targetFps} fps`],
    ["Measured while the constellation is open", perf.live && snap.frames > 0 ? `${snap.avgFps.toFixed(0)} fps, 1% low ${snap.lowFps.toFixed(0)}, display about ${snap.displayHz ?? "?"} Hz` : "nothing measured yet (open the constellation)"],
  ];
  const sync: [string, string][] = [
    ["Playing", track ? `${track.title} (${player.status})` : "nothing"],
    ["Position", track ? `${(pos / 1000).toFixed(1)} s of ${(track.durationMs / 1000).toFixed(0)} s` : "-"],
    ["Offset for all songs", `${st.sync.globalOffsetMs} ms`],
    ["Offset for this song", trackOffset === undefined ? "none" : `${trackOffset} ms`],
    ["Offset in effect", `${eff} ms (positive shows lyrics later)`],
    ["Word anticipation", `${st.sync.anticipationMs} ms (how early a word's dot appears)`],
    ["Queue", `${player.queue.items.length} songs`],
  ];

  const exportAll = () => {
    const s = settingsStore.get();
    const out: Record<string, unknown> = {};
    for (const k of EXPORT_KEYS) out[k] = s[k as keyof SettingsState];
    return JSON.stringify({ sonoraSettings: 1, settings: out }, null, 1);
  };

  return (
    <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
      <Text style={type.tiny}>THIS APP</Text>
      <Table rows={facts} />
      <Text style={type.tiny}>LYRIC TIMING RIGHT NOW</Text>
      <Table rows={sync} />

      <Text style={type.tiny}>CACHES</Text>
      <Text style={type.small}>
        Lyrics saved on this device: {cache ? `${cache.entries} songs, ${kb(cache.bytes)}` : "reading…"}. Search history: {unifiedSearch.history().length} entries. Listening history: {lib.history.length} plays.
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Button
          label="Clear lyrics cache"
          kind="ghost"
          onPress={() => void lyricsService.clearCache().then(() => (refreshCache(), setMsg("Lyrics cache cleared. Lyrics are fetched again when needed."), debugLog.info("cache", "lyrics cache cleared")))}
        />
        <Button label="Clear search history" kind="ghost" onPress={() => (clearSearchHistory(), setMsg("Search history cleared."))} />
        <Button label="Clear listening history" kind="ghost" onPress={() => (library.clearHistory(), setMsg("Listening history cleared. Suggestions start over."))} />
      </View>

      <Text style={type.tiny}>DEBUG LOG</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Chip
          label={st.verboseLogs ? "Detailed logging: on" : "Detailed logging: off"}
          active={st.verboseLogs}
          onPress={() => {
            const v = !st.verboseLogs;
            settingsStore.set({ verboseLogs: v });
            debugLog.setMinLevel(v ? "debug" : "info");
          }}
        />
        <Chip label={showLog ? "Hide log" : `Show log (${debugLog.all().length})`} onPress={() => setShowLog((v) => !v)} />
      </View>
      {showLog ? (
        <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, padding: space.sm, gap: 2 }}>
          {lines.length === 0 ? <Text style={type.small}>Nothing logged yet.</Text> : null}
          {lines.map((l, i) => (
            <Text key={`${l.at}-${i}`} style={{ color: l.level === "error" ? colors.danger : l.level === "warn" ? colors.warn : colors.textDim, fontSize: 11, fontFamily: "monospace" }}>
              {new Date(l.at).toLocaleTimeString()} {l.tag}: {l.message}
            </Text>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button label="Share log" icon="share-outline" kind="ghost" onPress={() => Share.share({ message: debugLog.toText() || "(empty log)" }).catch(() => undefined)} />
        <Button label="Clear log" kind="ghost" onPress={() => debugLog.clear()} />
      </View>
      <Text style={type.tiny}>Secrets such as keys and tokens are removed from log lines before they are stored. Nothing is sent anywhere.</Text>

      <Text style={type.tiny}>MOVE SETTINGS</Text>
      <Text style={type.small}>Export copies your look, lyrics and arrangement settings as text. It does not include your music library or any account.</Text>
      <Button label="Share / export settings" icon="share-outline" kind="ghost" onPress={() => Share.share({ message: exportAll() }).catch(() => undefined)} />
      <TextInput value={text} onChangeText={setText} placeholder="Paste exported settings here" placeholderTextColor={colors.textFaint} multiline style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.border, minHeight: 44, maxHeight: 100 }} accessibilityLabel="Settings text to import" />
      <Button
        label="Import settings"
        kind="ghost"
        disabled={text.trim().length === 0}
        onPress={() => {
          try {
            if (text.length > 2_000_000) throw new Error("too long");
            const parsed = JSON.parse(text) as { sonoraSettings?: unknown; settings?: unknown };
            if (parsed.sonoraSettings !== 1 || !parsed.settings) throw new Error("not exported settings");
            const only: Record<string, unknown> = {};
            for (const k of EXPORT_KEYS) if (k in (parsed.settings as object)) only[k] = (parsed.settings as Record<string, unknown>)[k];
            const ok = validateSettings(only);
            if (!ok) throw new Error("nothing usable");
            settings.set(ok);
            setText("");
            setMsg("Settings imported.");
            debugLog.info("settings", "imported");
          } catch (e) {
            setMsg(`Could not import: ${e instanceof Error ? e.message : "invalid text"}.`);
          }
        }}
      />
      {msg ? <Text style={type.small}>{msg}</Text> : null}
    </View>
  );
}

function Table({ rows }: { rows: [string, string][] }) {
  return (
    <View style={{ gap: 4 }}>
      {rows.map(([k, v]) => (
        <View key={k} style={{ flexDirection: "row", gap: space.md }}>
          <Text style={[type.small, { width: 130 }]}>{k}</Text>
          <Text style={[type.body, { flex: 1, fontSize: 13 }]}>{v}</Text>
        </View>
      ))}
    </View>
  );
}
