import React, { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors, radius, space, type, themed } from "../theme";
import { Chip, Slider } from "./kit";

/** A labelled row of mutually exclusive choices. */
export function ChipRow<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.small}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {options.map((o) => (
          <Chip key={String(o.id)} label={o.label} active={o.id === value} onPress={() => onChange(o.id)} />
        ))}
      </View>
    </View>
  );
}

/** A labelled slider over a real range. `format` shows the current value. */
export function SliderRow({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  const snap = (v01: number) => {
    const raw = min + v01 * (max - min);
    const stepped = Math.round(raw / step) * step;
    return Math.min(max, Math.max(min, Number(stepped.toFixed(4))));
  };
  return (
    <View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={type.small}>{label}</Text>
        <Text style={type.small}>{format ? format(value) : String(value)}</Text>
      </View>
      <Slider label={label} value={(value - min) / (max - min)} onChange={(v) => onChange(snap(v))} />
    </View>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Swatches plus a hex field. Only a valid #rrggbb is ever passed on. */
export function ColorField({ label, value, swatches, onChange }: { label: string; value: string; swatches: readonly string[]; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value);
  React.useEffect(() => setText(value), [value]);
  return (
    <View style={{ gap: space.xs }}>
      <Text style={type.small}>{label}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm, alignItems: "center" }}>
        {swatches.map((c) => (
          <Pressable key={c} onPress={() => onChange(c)} accessibilityRole="button" accessibilityLabel={`${label} ${c}`} accessibilityState={{ selected: c.toLowerCase() === value.toLowerCase() }} style={[styles.swatch, { backgroundColor: c }, c.toLowerCase() === value.toLowerCase() && styles.swatchOn]} />
        ))}
        <TextInput
          value={text}
          onChangeText={(t) => {
            setText(t);
            if (HEX.test(t.trim())) onChange(t.trim().toLowerCase());
          }}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          accessibilityLabel={`${label} hex value`}
          style={styles.hex}
          placeholderTextColor={colors.textFaint}
        />
      </View>
    </View>
  );
}

const styles = themed(() => ({
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" },
  swatchOn: { borderWidth: 3, borderColor: "#ffffff" },
  hex: { minWidth: 88, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 6, borderWidth: 1, borderColor: colors.border },
}));
