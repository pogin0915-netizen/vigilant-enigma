import Ionicons from "@expo/vector-icons/Ionicons";
import { BlurView } from "expo-blur";
import { PROFILES } from "@sonora/core/perf/profiles";
import React, { useRef, useSyncExternalStore } from "react";
import { Image, PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { settingsStore } from "../state/settings";
import { colors, hueFor, radius, space, type, themed } from "../theme";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function Icon({ name, size = 22, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

/**
 * `box` gives the button a fixed square touch target (dp) with no overlapping hit slop. Leave it unset for the original
 * compact button used inside the mini-player and queue rows.
 */
export function IconButton({ name, onPress, size = 24, color, label, active, disabled, box }: { name: IconName; onPress: () => void; size?: number; color?: string; label: string; active?: boolean; disabled?: boolean; box?: number }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      hitSlop={box ? 0 : 8}
      style={({ pressed }) => [styles.iconBtn, box ? { width: box, height: box, padding: 0, borderRadius: box / 2 } : null, pressed && { opacity: 0.6 }, disabled && { opacity: 0.35 }]}
    >
      <Icon name={name} size={size} color={color ?? (active ? colors.accent : colors.text)} />
    </Pressable>
  );
}

const uiBlurOn = () => PROFILES[settingsStore.get().perf.profile].uiBlur;

/**
 * Translucent panel. A real-time blur behind a live canvas is re-computed every frame on many phones, so it is
 * only used in the Quality profile; otherwise the panel is a nearly opaque tint that costs nothing.
 */
export function Glass({ style, children, intensity = 40, tint }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode; intensity?: number; tint?: string }) {
  const blur = useSyncExternalStore(settingsStore.subscribe, uiBlurOn, uiBlurOn);
  return (
    <View style={[styles.glass, style]}>
      {blur ? <BlurView intensity={intensity} tint="dark" experimentalBlurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: blur ? "rgba(12,14,20,0.55)" : "rgba(14,16,24,0.96)" }]} />
      {tint ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} /> : null}
      {children}
    </View>
  );
}

/**
 * Cover. Local files have no extracted artwork yet, so a generated cover is drawn (colors from the song's id). A song from
 * YouTube Music passes `uri` (its https artwork), which is drawn over the generated cover and replaces it once loaded. `glow` adds a soft colored halo behind it (leave room around it, a parent that clips will cut it).
 */
export function Artwork({ seed, label, size, rounded = radius.md, glow, uri }: { seed: string; label: string; size: number; rounded?: number; glow?: boolean; uri?: string | undefined }) {
  const hue = hueFor(seed);
  return (
    <View style={{ width: size, height: size }}>
      {glow
        ? Array.from({ length: 12 }, (_, i) => {
            const grow = (12 - i) * size * 0.013;
            return <View key={i} pointerEvents="none" style={{ position: "absolute", left: -grow, right: -grow, top: size * 0.05 - grow, bottom: -size * 0.03 - grow, borderRadius: rounded + grow, backgroundColor: `hsla(${hue},80%,58%,0.026)` }} />;
          })
        : null}
      <View style={{ width: size, height: size, borderRadius: rounded, backgroundColor: `hsl(${hue},44%,24%)`, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
        <View style={{ position: "absolute", width: size * 1.1, height: size * 1.1, borderRadius: size, backgroundColor: `hsla(${(hue + 40) % 360},70%,58%,0.3)`, top: -size * 0.35, right: -size * 0.3 }} />
        <View style={{ position: "absolute", width: size * 0.8, height: size * 0.8, borderRadius: size, backgroundColor: `hsla(${(hue + 300) % 360},70%,62%,0.2)`, bottom: -size * 0.25, left: -size * 0.2 }} />
        <View style={{ position: "absolute", width: size * 0.6, height: size * 0.34, borderRadius: size, backgroundColor: "rgba(255,255,255,0.07)", top: size * 0.06, left: size * 0.08, transform: [{ rotate: "-24deg" }] }} />
        <Text style={{ color: "rgba(255,255,255,0.88)", fontSize: size * 0.4, fontWeight: "800", textShadowColor: "rgba(0,0,0,0.25)", textShadowRadius: size * 0.05, textShadowOffset: { width: 0, height: 1 } }}>{(label.trim()[0] ?? "♪").toUpperCase()}</Text>
        {uri && uri.startsWith("https://") ? <Image source={{ uri }} accessibilityIgnoresInvertColors style={{ ...StyleSheet.absoluteFill, borderRadius: rounded }} resizeMode="cover" /> : null}
        <View pointerEvents="none" style={{ ...StyleSheet.absoluteFill, borderRadius: rounded, borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.14)" }} />
      </View>
    </View>
  );
}

/** `compact` is a lighter label chip for read-only status (no press handler); tappable chips keep the full size. */
export function Chip({ label, active, onPress, disabled, compact }: { label: string; active?: boolean; onPress?: () => void; disabled?: boolean; compact?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      style={[styles.chip, compact && styles.chipCompact, active && { backgroundColor: colors.accentSoft, borderColor: colors.accent }, disabled && { opacity: 0.4 }]}
    >
      <Text style={{ color: active ? colors.accent : colors.textDim, fontSize: compact ? 11.5 : 13, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

export function Button({ label, onPress, icon, kind = "primary", disabled }: { label: string; onPress: () => void; icon?: IconName; kind?: "primary" | "ghost" | "danger"; disabled?: boolean }) {
  const bg = kind === "primary" ? colors.accent : kind === "danger" ? "rgba(255,122,138,0.16)" : colors.surfaceStrong;
  const fg = kind === "primary" ? "#0a0d16" : kind === "danger" ? colors.danger : colors.text;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.btn, { backgroundColor: bg }, pressed && { opacity: 0.75 }, disabled && { opacity: 0.4 }]}>
      {icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: "600", fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Section({ title, children, right, hint }: { title: string; children: React.ReactNode; right?: React.ReactNode; hint?: string }) {
  return (
    <View style={{ marginBottom: space.xl }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md, paddingHorizontal: space.lg }}>
        <View style={{ flex: 1, paddingRight: space.md }}>
          <Text accessibilityRole="header" style={[type.h2, { fontSize: 20, fontWeight: "800", letterSpacing: -0.3 }]}>
            {title}
          </Text>
          {hint ? <Text style={[type.tiny, { marginTop: 2 }]}>{hint}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <View style={{ alignItems: "center", padding: space.xxl, gap: space.sm }}>
      <Text style={[type.h2, { textAlign: "center" }]}>{title}</Text>
      {hint ? <Text style={[type.small, { textAlign: "center" }]}>{hint}</Text> : null}
      {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
    </View>
  );
}

/** Horizontal slider with touch drag. `value` is 0..1. `onChange` fires continuously, `onCommit` on release. */
export function Slider({ value, onChange, onCommit, label, height = 36 }: { value: number; onChange?: (v: number) => void; onCommit?: (v: number) => void; label: string; height?: number }) {
  const width = useRef(1);
  const left = useRef(0);
  const cb = useRef({ onChange, onCommit });
  cb.current = { onChange, onCommit };
  const [drag, setDrag] = React.useState<number | undefined>(undefined);
  const dragRef = useRef<number | undefined>(undefined);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => update(e.nativeEvent.locationX),
      onPanResponderMove: (e) => update(e.nativeEvent.locationX),
      onPanResponderRelease: () => {
        const v = dragRef.current;
        dragRef.current = undefined;
        setDrag(undefined);
        if (v !== undefined) cb.current.onCommit?.(v);
      },
      onPanResponderTerminate: () => {
        dragRef.current = undefined;
        setDrag(undefined);
      },
    }),
  ).current;

  function update(x: number) {
    const v = Math.min(1, Math.max(0, x / width.current));
    dragRef.current = v;
    setDrag(v);
    cb.current.onChange?.(v);
  }
  const onLayout = (e: LayoutChangeEvent) => {
    width.current = Math.max(1, e.nativeEvent.layout.width);
    left.current = e.nativeEvent.layout.x;
  };
  const shown = Math.min(1, Math.max(0, drag ?? value));
  return (
    <View
      onLayout={onLayout}
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(shown * 100) }}
      style={{ height, justifyContent: "center" }}
    >
      <View style={{ height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.14)" }}>
        <View style={{ width: `${shown * 100}%`, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
      </View>
      <View style={{ position: "absolute", left: `${shown * 100}%`, marginLeft: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: colors.text }} />
      </View>
    </View>
  );
}

const styles = themed(() => ({
  iconBtn: { padding: 6, alignItems: "center", justifyContent: "center" },
  glass: { overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipCompact: { paddingHorizontal: 10, paddingVertical: 3 },
  btn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 11, borderRadius: radius.pill, alignSelf: "flex-start" },
}));
