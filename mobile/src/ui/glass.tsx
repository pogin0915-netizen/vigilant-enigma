import { PROFILES } from "@sonora/core/perf/profiles";
import { isDarkTheme } from "@sonora/core/theme/appTheme";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { settingsStore } from "../state/settings";
import { activeTheme } from "../state/themes";
import { colors, hueFor, radius, themed } from "../theme";
import { Artwork } from "./kit";

/** An hsla() string. Hue 0..360, saturation and lightness in percent, alpha 0..1. */
export const hsla = (h: number, s: number, l: number, a: number) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${a})`;

const isDark = () => isDarkTheme(activeTheme(settingsStore.get()));

/**
 * A soft round glow. There is no gradient library in the app, so a few stacked circles with a little
 * opacity each make a smooth fall-off. These are plain views: no blur, no canvas, no per-frame cost.
 */
function SoftBlob({ size, hue, sat, light, alpha, style }: { size: number; hue: number; sat: number; light: number; alpha: number; style: ViewStyle }) {
  // 24 very faint layers: each step is too small to see as a ring, together they read as a smooth fall-off.
  const N = 24;
  const each = alpha / (N * 0.62);
  const layers = Array.from({ length: N }, (_, i) => 1 - (i / (N - 1)) * 0.86);
  return (
    <View pointerEvents="none" style={[{ width: size, height: size, position: "absolute" }, style]}>
      {layers.map((s, i) => (
        <View
          key={i}
          style={{ position: "absolute", width: size * s, height: size * s, borderRadius: size, left: (size - size * s) / 2, top: (size - size * s) / 2, backgroundColor: hsla(hue, sat, light, each) }}
        />
      ))}
    </View>
  );
}

/** True when the phone asks for less motion (Android "remove animations"). */
function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => live && setOn(v));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setOn);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return on;
}

const driftOn = () => PROFILES[settingsStore.get().perf.profile].maxQuality === 2;

/**
 * Colored light behind a screen, tinted from a hue (for the player, the hue of the song's generated cover).
 * It drifts very slowly on the native thread unless the Performance profile is on or the phone asks for less motion.
 */
export function Aurora({ hue, strength = 1, height = 480 }: { hue: number; strength?: number; height?: number }) {
  const drift = useSyncExternalStore(settingsStore.subscribe, driftOn, driftOn);
  const reduce = useReduceMotion();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!drift || reduce) return;
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 18000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [drift, reduce, t]);

  const dark = isDark();
  const a = (dark ? 0.55 : 0.4) * strength;
  const l = dark ? 52 : 68;
  const x = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 34, 0] });
  const y = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -22, 0] });
  const x2 = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -30, 0] });
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, height: Math.max(height, 440), overflow: "hidden" }}>
      <Animated.View style={{ transform: [{ translateX: x }, { translateY: y }] }}>
        <SoftBlob size={420} hue={hue} sat={72} light={l} alpha={a} style={{ left: -120, top: -170 }} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x2 }] }}>
        <SoftBlob size={360} hue={hue + 55} sat={68} light={l} alpha={a * 0.8} style={{ right: -130, top: -90 }} />
      </Animated.View>
      <SoftBlob size={300} hue={hue - 50} sat={64} light={l} alpha={a * 0.55} style={{ left: 40, top: 130 }} />
    </View>
  );
}

type TapProps = Omit<PressableProps, "style" | "children"> & {
  children?: React.ReactNode;
  /** Style of the pressed surface (it shrinks a little under the finger). */
  style?: StyleProp<ViewStyle>;
  /** Style of the outer touch target, for size and flex in a row or grid. */
  containerStyle?: StyleProp<ViewStyle>;
  scale?: number;
};

/** A pressable that eases down under the finger. Runs on the native thread. */
export function Tap({ children, style, containerStyle, scale = 0.965, onPressIn, onPressOut, ...rest }: TapProps) {
  const v = useRef(new Animated.Value(1)).current;
  const to = (x: number) => Animated.spring(v, { toValue: x, useNativeDriver: true, speed: 40, bounciness: 5 }).start();
  return (
    <Pressable
      {...rest}
      style={containerStyle}
      onPressIn={(e) => {
        to(scale);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        to(1);
        onPressOut?.(e);
      }}
    >
      <Animated.View style={[style, { transform: [{ scale: v }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** A rounded translucent card. `hue` adds a faint tint of that color, so cards pick up the color of their song. */
export function Card({ children, style, hue }: { children?: React.ReactNode; style?: StyleProp<ViewStyle>; hue?: number }) {
  return (
    <View style={[styles.card, style]}>
      {hue !== undefined ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: hsla(hue, 70, 55, isDark() ? 0.13 : 0.1) }]} /> : null}
      {children}
    </View>
  );
}

/** A round button with a filled accent face and a soft halo. */
export function PlayDisc({ size = 48, children, halo = true }: { size?: number; children: React.ReactNode; halo?: boolean }) {
  const h = size * 1.32;
  return (
    <View style={{ width: h, height: h, alignItems: "center", justifyContent: "center" }}>
      {halo ? <View style={{ position: "absolute", width: h, height: h, borderRadius: h / 2, backgroundColor: colors.accentSoft }} /> : null}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>{children}</View>
    </View>
  );
}

/** Up to four covers in a 2 by 2 square, for playlists and albums with several songs. */
export function Mosaic({ seeds, labels, size, rounded = radius.md }: { seeds: string[]; labels: string[]; size: number; rounded?: number }) {
  if (seeds.length < 4) return <Artwork seed={seeds[0] ?? "empty"} label={labels[0] ?? "♪"} size={size} rounded={rounded} />;
  const h = size / 2;
  return (
    <View style={{ width: size, height: size, borderRadius: rounded, overflow: "hidden", flexDirection: "row", flexWrap: "wrap" }}>
      {seeds.slice(0, 4).map((s, i) => (
        <Artwork key={`${s}#${i}`} seed={s} label={labels[i] ?? "♪"} size={h} rounded={0} />
      ))}
    </View>
  );
}

/** Scrollable-looking row of pill tabs with a filled accent for the chosen one. */
export function PillTabs<T extends string>({ items, value, onChange }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      {items.map(([id, label]) => {
        const on = id === value;
        return (
          <Tap key={id} onPress={() => onChange(id)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label} style={[styles.pill, on && styles.pillOn]} scale={0.94}>
            <Text style={{ color: on ? colors.bg : colors.textDim, fontSize: 13.5, fontWeight: "700" }}>{label}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

/** Stable hue for a song or group id. */
export const hueOf = (seed: string | undefined) => hueFor(seed ?? "sonora");

const styles = themed(() => ({
  card: { overflow: "hidden", borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pill: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pillOn: { backgroundColor: colors.accent, borderColor: colors.accent },
}));
