import { PROVIDER_CAPABILITIES } from "@sonora/core/providers/capabilities";
import type { ProviderId } from "@sonora/core/providers/types";
import React, { useState } from "react";
import { Pressable, ScrollView, Share, Switch, Text, TextInput, View } from "react-native";
import { exportTheme, importTheme } from "@sonora/core/theme/theme";
import { FPS_TARGETS, type FpsTarget } from "@sonora/core/perf/frameMeter";
import { perfStore } from "../state/perf";
import { lyricsCacheInfo, lyricsService } from "../platform/lyrics";
import { getPlayer } from "../platform/player";
import { library, libraryStore } from "../state/library";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Button, Section } from "../ui/kit";
import { ScanButton } from "./Home";

const PROVIDERS: { id: ProviderId; name: string; status: string }[] = [
  { id: "local", name: "This device", status: "Available" },
  { id: "spotify", name: "Spotify", status: "Not connected — integration not implemented yet" },
  { id: "soundcloud", name: "SoundCloud", status: "Not connected — integration not implemented yet" },
  { id: "youtube", name: "YouTube Music", status: "Not investigated yet" },
];

export function SettingsScreen() {
  const lib = useStore(libraryStore);
  const st = useStore(settingsStore);
  const [msg, setMsg] = useState<string | undefined>();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: space.xl, paddingBottom: 170 }}>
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
                <Text style={type.small}>{p.status}</Text>
                {caps.notes.map((n) => (
                  <Text key={n} style={type.tiny}>
                    {n}
                  </Text>
                ))}
              </View>
            );
          })}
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
          <Button
            label="Show lyrics cache size"
            kind="ghost"
            onPress={async () => {
              const i = await lyricsCacheInfo();
              setMsg(`Lyrics cache: ${i.entries} songs, ${(i.bytes / 1024).toFixed(0)} KB. Cached songs work offline.`);
            }}
          />
          <Text style={type.tiny}>Lyrics are looked up on LRCLIB (lrclib.net). Requests time out after 8 s and fall back to the cache.</Text>
        </View>
      </Section>

      <Section title="Accessibility">
        <View style={{ paddingHorizontal: space.lg }}>
          <Row label="Reduce motion" hint="Stops sparks, pulsing and twinkling in the constellation and lowers its frame rate." value={st.reducedMotion} onChange={(v) => settings.set({ reducedMotion: v })} />
          <Text style={[type.small, { marginTop: space.sm }]}>The constellation is never the only way to read lyrics: switch to the plain lyrics view any time.</Text>
        </View>
      </Section>

      <Section title="Theme">
        <ThemeBox onMessage={setMsg} />
      </Section>

      <Section title="Display and performance">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          <Text style={type.body}>Frame-rate target</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {([0, ...FPS_TARGETS] as FpsTarget[]).map((f) => (
              <Pressable
                key={f}
                accessibilityRole="button"
                accessibilityState={{ selected: st.fpsTarget === f }}
                onPress={() => settings.set({ fpsTarget: f })}
                style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: st.fpsTarget === f ? colors.accent : colors.surfaceStrong }}
              >
                <Text style={{ color: st.fpsTarget === f ? "#0a0d16" : colors.text }}>{f === 0 ? "Max" : f}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={type.tiny}>
            This is a cap, not a promise. Android and the display decide the real refresh rate, and many phones only run 60 Hz. Turn on the FPS monitor to see what is actually drawn.
          </Text>
          <Row label="Adaptive quality" hint="Turns off glow effects automatically if the frame rate stays well below the target, and restores them when there is headroom." value={st.adaptiveQuality} onChange={(v) => settings.set({ adaptiveQuality: v })} />
          <Row label="Show FPS monitor" hint="Overlay on the constellation: measured fps, observed display rate, slowest frame, drawing time." value={st.showFps} onChange={(v) => settings.set({ showFps: v })} />
          <LastMeasurement />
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

const BACKGROUNDS: { name: string; bg: string; bgTo: string }[] = [
  { name: "Black", bg: "#000000", bgTo: "#000000" },
  { name: "Midnight", bg: "#05060f", bgTo: "#101a3a" },
  { name: "Dusk", bg: "#120817", bgTo: "#3a1646" },
  { name: "Forest", bg: "#020805", bgTo: "#0c2a1c" },
  { name: "Ember", bg: "#0a0402", bgTo: "#3a1406" },
];

function ThemeBox({ onMessage }: { onMessage: (m: string) => void }) {
  const st = useStore(settingsStore);
  const [text, setText] = useState("");
  return (
    <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
      <Text style={type.body}>Background</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {BACKGROUNDS.map((b) => {
          const on = st.constellation.bg === b.bg && st.constellation.bgTo === b.bgTo;
          return (
            <Pressable key={b.name} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => settings.setConstellation({ bg: b.bg, bgTo: b.bgTo })} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: b.bgTo, borderWidth: 2, borderColor: on ? colors.accent : "rgba(255,255,255,0.18)" }}>
              <Text style={{ color: "#fff" }}>{b.name}</Text>
            </Pressable>
          );
        })}
      </View>
      <Button
        label="Share current theme as text"
        kind="ghost"
        onPress={() => {
          const c = st.constellation;
          void Share.share({ message: exportTheme("My theme", c) });
        }}
      />
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Paste theme text here"
        placeholderTextColor="rgba(255,255,255,0.4)"
        multiline
        style={{ color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md, minHeight: 64 }}
        accessibilityLabel="Theme text to import"
      />
      <Button
        label="Import theme"
        kind="ghost"
        onPress={() => {
          const r = importTheme(text);
          if (!r.ok) return onMessage(r.error);
          settings.applyTheme(r.theme.fields);
          setText("");
          onMessage(`Applied theme “${r.theme.name}”.`);
        }}
      />
    </View>
  );
}

function LastMeasurement() {
  const p = useStore(perfStore);
  if (p.render.sampleCount < 2) return <Text style={type.tiny}>No measurement yet. Enable the monitor and open the constellation.</Text>;
  return (
    <Text style={type.tiny}>
      Last measurement: {p.render.fps.toFixed(1)} fps drawn, display about {p.observedDisplayHz.toFixed(0)} Hz, worst frame {p.render.worstFrameMs.toFixed(0)} ms, quality {p.quality}/2.
    </Text>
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
