import { ALIGNS, EASINGS, FONT_FAMILIES, FONT_WEIGHTS, fontFamilyFor, HIGHLIGHTS, LATENCY_PRESETS } from "@sonora/core/lyrics/style";
import React from "react";
import { Text, View } from "react-native";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { ChipRow, ColorField, SliderRow } from "../ui/controls";
import { Button } from "../ui/kit";
import { useStore } from "../util/store";

const LIGHT = ["#f4f6ff", "#ffffff", "#e6d3a3", "#8fb0ff", "#7fe3c4", "#ffb36b", "#ff6bd6"] as const;
const DIM = ["#5b6280", "#8d95b5", "#6b6f7a", "#4a4f66", "#7a6a4a"] as const;
const BACKGROUNDS = ["#07080c", "#000000", "#10131c", "#1a1020", "#0c1a14"] as const;
const label = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Settings for how the plain lyrics view looks and for lyric synchronization. Everything persists. */
export function LyricsAppearance() {
  const st = useStore(settingsStore);
  const ly = st.lyricsStyle;
  const sync = st.sync;
  const set = settings.setLyricsStyle;
  return (
    <View style={{ paddingHorizontal: space.lg, gap: space.lg }}>
      <View style={{ padding: space.md, borderRadius: radius.md, backgroundColor: ly.background, borderWidth: 1, borderColor: colors.border }}>
        <Text style={{ fontFamily: fontFamilyFor(ly.family), fontWeight: String(ly.weight) as "400", fontSize: ly.size, lineHeight: Math.round(ly.size * ly.lineSpacing), textAlign: ly.align, color: ly.pastColor, opacity: ly.inactiveOpacity }}>A line that was sung</Text>
        <Text style={{ fontFamily: fontFamilyFor(ly.family), fontWeight: String(ly.weight) as "400", fontSize: ly.size * ly.activeScale, lineHeight: Math.round(ly.size * ly.lineSpacing), textAlign: ly.align, color: ly.activeColor }}>The line being sung now</Text>
        <Text style={{ fontFamily: fontFamilyFor(ly.family), fontWeight: String(ly.weight) as "400", fontSize: ly.size, lineHeight: Math.round(ly.size * ly.lineSpacing), textAlign: ly.align, color: ly.inactiveColor, opacity: ly.inactiveOpacity }}>A line still to come</Text>
      </View>

      <ChipRow label="Font" options={FONT_FAMILIES.map((id) => ({ id, label: id === "system" ? "Default" : label(id) }))} value={ly.family} onChange={(family) => set({ family })} />
      <Text style={type.tiny}>These are the fonts built into Android. Adding your own font files is not supported yet.</Text>
      <ChipRow label="Weight" options={FONT_WEIGHTS.map((id) => ({ id, label: String(id) }))} value={ly.weight} onChange={(weight) => set({ weight })} />
      <SliderRow label="Size" value={ly.size} min={14} max={44} step={1} onChange={(size) => set({ size })} format={(v) => `${v} px`} />
      <ChipRow label="Alignment" options={ALIGNS.map((id) => ({ id, label: label(id) }))} value={ly.align} onChange={(align) => set({ align })} />
      <SliderRow label="Line spacing" value={ly.lineSpacing} min={1} max={2.4} step={0.05} onChange={(lineSpacing) => set({ lineSpacing })} format={(v) => `${v.toFixed(2)}×`} />
      <SliderRow label="Word spacing" value={ly.wordSpacing} min={0} max={12} step={1} onChange={(wordSpacing) => set({ wordSpacing })} format={(v) => `${v} px`} />

      <ColorField label="Sung words / active line" value={ly.activeColor} swatches={LIGHT} onChange={(activeColor) => set({ activeColor })} />
      <ColorField label="Words still to come" value={ly.inactiveColor} swatches={DIM} onChange={(inactiveColor) => set({ inactiveColor })} />
      <ColorField label="Lines already sung" value={ly.pastColor} swatches={DIM} onChange={(pastColor) => set({ pastColor })} />
      <ColorField label="Background" value={ly.background} swatches={BACKGROUNDS} onChange={(background) => set({ background })} />

      <ChipRow label="Highlight style" options={HIGHLIGHTS.map((id) => ({ id, label: label(id) }))} value={ly.highlight} onChange={(highlight) => set({ highlight })} />
      <SliderRow label="Active line size" value={ly.activeScale} min={1} max={1.4} step={0.02} onChange={(activeScale) => set({ activeScale })} format={(v) => `${v.toFixed(2)}×`} />
      <SliderRow label="Other lines opacity" value={ly.inactiveOpacity} min={0.1} max={1} step={0.05} onChange={(inactiveOpacity) => set({ inactiveOpacity })} format={(v) => `${Math.round(v * 100)}%`} />
      <SliderRow label="Animation time" value={ly.animMs} min={0} max={1200} step={20} onChange={(animMs) => set({ animMs })} format={(v) => `${v} ms`} />
      <ChipRow label="Animation easing" options={EASINGS.map((id) => ({ id, label: id === "easeInOut" ? "Ease in-out" : id === "easeIn" ? "Ease in" : id === "easeOut" ? "Ease out" : label(id) }))} value={ly.easing} onChange={(easing) => set({ easing })} />
      <ChipRow label="Scrolling" options={[{ id: 0, label: "Instant" }, { id: 400, label: "Smooth" }]} value={ly.scrollMs === 0 ? 0 : 400} onChange={(scrollMs) => set({ scrollMs })} />
      <Button label="Reset lyrics appearance" kind="ghost" onPress={() => settings.resetLyricsStyle()} />

      <Text style={[type.body, { marginTop: space.sm }]}>Synchronization</Text>
      <ChipRow label="How are you listening? (a starting point for the offset)" options={LATENCY_PRESETS.map((p) => ({ id: p.id, label: p.label }))} value={LATENCY_PRESETS.find((p) => p.offsetMs === sync.globalOffsetMs)?.id ?? ""} onChange={(id) => settings.setSync({ globalOffsetMs: LATENCY_PRESETS.find((p) => p.id === id)?.offsetMs ?? 0 })} />
      <Text style={type.tiny}>Bluetooth headphones play the sound a little after the app's position, so lyrics look early. These are typical values; fine-tune by ear.</Text>
      <SliderRow label="Global timing offset" value={sync.globalOffsetMs} min={-3000} max={3000} step={25} onChange={(globalOffsetMs) => settings.setSync({ globalOffsetMs })} format={(v) => `${v > 0 ? "+" : ""}${v} ms`} />
      <Text style={type.tiny}>Added to every song, on top of each song's own timing buttons. Negative shows lyrics earlier. Useful for Bluetooth headphones that delay the sound.</Text>
      <SliderRow label="Constellation anticipation" value={sync.anticipationMs} min={0} max={1000} step={25} onChange={(anticipationMs) => settings.setSync({ anticipationMs })} format={(v) => `${v} ms`} />
      <Text style={type.tiny}>How long before a word is sung its dot and line start to appear. 0 shows each word exactly when it is sung. Word timing is real only when the lyrics provide it; otherwise it is estimated and labelled so.</Text>
      <Button label="Reset synchronization" kind="ghost" onPress={() => settings.setSync({ globalOffsetMs: 0, anticipationMs: 450 })} />
    </View>
  );
}
