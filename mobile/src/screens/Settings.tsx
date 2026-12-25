import { describeTarget, FPS_TARGETS, PERF_PROFILES, PROFILES } from "@sonora/core/perf/profiles";
import { PROVIDER_CAPABILITIES } from "@sonora/core/providers/capabilities";
import type { ProviderId } from "@sonora/core/providers/types";
import React, { useState } from "react";
import { Linking, ScrollView, Switch, Text, View } from "react-native";
import { lyricsService } from "../platform/lyrics";
import { perfStore } from "../platform/perfMeter";
import { getPlayer } from "../platform/player";
import { library, libraryStore } from "../state/library";
import { DEFAULT_PERF, settings, settingsStore } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Button, Chip, Section } from "../ui/kit";
import { LyricsAppearance } from "./LyricsAppearance";
import { Connections } from "./Connections";
import { Diagnostics } from "./Diagnostics";
import { ThemeStudio } from "./ThemeStudio";
import { ScanButton } from "./Home";

const PROVIDERS: { id: ProviderId; name: string; status: string }[] = [
  { id: "local", name: "This device", status: "Available" },
  { id: "spotify", name: "Spotify", status: "Not connected — integration not implemented yet" },
  { id: "soundcloud", name: "SoundCloud", status: "Not connected — integration not implemented yet" },
  { id: "ytmusic", name: "YouTube Music", status: "" },
];

export function SettingsScreen() {
  const lib = useStore(libraryStore);
  const st = useStore(settingsStore);
  const [msg, setMsg] = useState<string | undefined>();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: space.xl, paddingBottom: space.xl }}>
      <Text style={[type.title, { paddingHorizontal: space.lg, marginBottom: space.xl }]}>Settings</Text>

      <Section title="Music on this device">
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <Text style={type.small}>
            {lib.tracks.length} songs{lib.lastScanAt ? ` · scanned ${new Date(lib.lastScanAt).toLocaleString()}` : ""}. Sonora only reads your files; it never moves or edits them. Artist and album come from file names and folders because embedded tags are not read yet.
          </Text>
          <ScanButton label={lib.tracks.length > 0 ? "Rescan device" : "Scan this device for music"} />
        </View>
      </Section>

      <Section title="Sources">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          {PROVIDERS.map((p) => {
            const caps = PROVIDER_CAPABILITIES[p.id];
            return (
              <View key={p.id} style={{ padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, gap: 4 }}>
                <Text style={type.body}>{p.name}</Text>
                <Text style={type.small}>{p.id === "ytmusic" ? (st.youtubeMusic ? "On. Search and full-length playback through YouTube's unofficial interface." : "Off. Turn it on below to search it and play its songs.") : p.status}</Text>
                {caps.notes.map((n) => (
                  <Text key={n} style={type.tiny}>
                    {n}
                  </Text>
                ))}
              </View>
            );
          })}
          <Row
            label="Use YouTube Music"
            hint="Searches YouTube Music and streams its full songs. It uses YouTube's unofficial interface (no sign-in, no account), which may stop working at any time and may go against YouTube's Terms of Service. Turn it on only if you accept that. Not every song can be streamed."
            value={st.youtubeMusic}
            onChange={(v) => settings.set({ youtubeMusic: v })}
          />
        </View>
      </Section>

      <Section title="Lyrics">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          <Row label="Estimate word timing for line-synced lyrics" hint="Spreads each line over its words. Always labelled “estimated”; never mixed up with real word timing." value={st.estimateWordTiming} onChange={(v) => settings.set({ estimateWordTiming: v })} />
          <Button
            label="Clear lyrics cache"
            kind="ghost"
            onPress={async () => {
              await lyricsService.clearCache();
              setMsg("Lyrics cache cleared.");
            }}
          />
          <Text style={type.tiny}>Lyrics are looked up on LRCLIB (lrclib.net).</Text>
        </View>
      </Section>

      <Section title="API keys and links">
        <Connections />
      </Section>

      <Section title="Diagnostics and data">
        <Diagnostics />
      </Section>

      <Section title="Themes">
        <ThemeStudio />
      </Section>

      <Section title="Lyrics appearance and sync">
        <LyricsAppearance />
      </Section>

      <Section title="Performance">
        <PerformanceSettings />
      </Section>

      <Section title="Accessibility">
        <View style={{ paddingHorizontal: space.lg }}>
          <Row label="Reduce motion" hint="Stops sparks, pulsing and twinkling in the constellation and lowers its frame rate." value={st.reducedMotion} onChange={(v) => settings.set({ reducedMotion: v })} />
          <Text style={[type.small, { marginTop: space.sm }]}>The constellation is never the only way to read lyrics: switch to the plain lyrics view any time.</Text>
        </View>
      </Section>

      <Section title="About and licenses">
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <Text style={type.small}>Sonora is free software under the GNU General Public License v3.0. You may use, study, change and share it under that license; the full source code of this app is public.</Text>
          <Text style={type.small}>YouTube Music support is adapted from InnerTune by Zion Huang and InnerTune contributors (GPL-3.0), which in turn credits ViMusic. Sonora's changes are marked in each adapted file.</Text>
          <Button label="InnerTune on GitHub" kind="ghost" icon="logo-github" onPress={() => void Linking.openURL("https://github.com/z-huang/InnerTune")} />
          <Button label="Sonora source code" kind="ghost" icon="logo-github" onPress={() => void Linking.openURL("https://github.com/pogin0915-netizen/vigilant-enigma")} />
          <Button label="Read the GPL-3.0" kind="ghost" onPress={() => void Linking.openURL("https://www.gnu.org/licenses/gpl-3.0.html")} />
        </View>
      </Section>

      <Section title="Playback history">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          <Row label="Remember what I play" value={lib.historyEnabled} onChange={(v) => library.setHistoryEnabled(v)} />
          <Button
            label="Clear history and play counts"
            kind="ghost"
            onPress={() => {
              library.clearHistory();
              setMsg("History cleared.");
            }}
          />
        </View>
      </Section>

      <Section title="Playback">
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <Button label="Stop playback and clear queue" kind="ghost" onPress={() => getPlayer().stop()} />
        </View>
      </Section>

      {msg ? <Text style={[type.small, { paddingHorizontal: space.lg }]}>{msg}</Text> : null}
      <Text style={[type.tiny, { paddingHorizontal: space.lg, marginTop: space.lg }]}>Sonora 0.1.0</Text>
    </ScrollView>
  );
}

function PerformanceSettings() {
  const st = useStore(settingsStore);
  const r = useStore(perfStore);
  const perf = st.perf;
  const snap = r.snapshot;
  const target = describeTarget(perf.targetFps, perf.profile, snap.displayHz);
  const measured = snap.frames > 0;
  return (
    <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
      <Text style={type.small}>Profile</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {PERF_PROFILES.map((id) => (
          <Chip key={id} label={PROFILES[id].label} active={perf.profile === id} onPress={() => settings.setPerf({ profile: id })} />
        ))}
      </View>
      <Text style={type.tiny}>{PROFILES[perf.profile].description}</Text>

      <Text style={[type.small, { marginTop: space.sm }]}>Frame-rate target</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {FPS_TARGETS.map((f) => (
          <Chip key={String(f)} label={f === "auto" ? "Auto" : `${f}`} active={perf.targetFps === f} onPress={() => settings.setPerf({ targetFps: f })} />
        ))}
      </View>
      <Text style={type.tiny}>
        A target is a request, not a promise. Android and the screen decide the real refresh rate, and Sonora can only draw at most once per display refresh. {target.note}
      </Text>

      <Row label="Show live frame-rate readout" hint="Small overlay on the constellation: drawn fps, 1% low, draw time, dropped frames." value={perf.overlay} onChange={(v) => settings.setPerf({ overlay: v })} />

      <View style={{ padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, gap: 3 }}>
        <Text style={type.body}>Measured on this phone</Text>
        {measured ? (
          <>
            <Text style={type.small}>{`Drawn: ${snap.avgFps.toFixed(0)} fps (1% low ${snap.lowFps.toFixed(0)}) · frame time ${snap.avgFrameMs.toFixed(1)} ms, spread ±${snap.jitterMs.toFixed(1)} ms`}</Text>
            <Text style={type.small}>{`Display delivering to Sonora: ${snap.displayHz ? `about ${snap.displayHz} Hz` : "not determined"}`}</Text>
            <Text style={type.small}>{`Dropped frames: ${snap.droppedPct.toFixed(1)}% · time to record a frame ${snap.drawAvgMs.toFixed(1)} ms (p95 ${snap.drawP95Ms.toFixed(1)} ms)`}</Text>
            <Text style={type.tiny}>{`Quality step ${r.level} of 2${r.live ? " (live)" : " · last reading from when the constellation was last on screen"}`}</Text>
          </>
        ) : (
          <Text style={type.small}>Nothing yet. Open the Lyrics tab on a song with the constellation view for a few seconds, then come back.</Text>
        )}
        <Text style={type.tiny}>Frame-record time is JavaScript-side only; it does not include GPU work, so real cost is at least this. Memory and CPU are not available to JavaScript here: use `adb shell dumpsys meminfo app.sonora.mobile` or Android Studio's profiler.</Text>
      </View>

      <Button label="Reset performance settings" kind="ghost" onPress={() => settings.setPerf(DEFAULT_PERF)} />
    </View>
  );
}

function Row({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
      <View style={{ flex: 1 }}>
        <Text style={type.body}>{label}</Text>
        {hint ? <Text style={type.tiny}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: "rgba(255,255,255,0.18)" }} thumbColor="#fff" accessibilityLabel={label} />
    </View>
  );
}
