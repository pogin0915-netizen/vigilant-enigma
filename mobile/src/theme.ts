import { derivePalette, RADIUS_SCALE, type AppTheme } from "@sonora/core/theme/appTheme";
import { StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from "react-native";

type Styles = Record<string, ViewStyle | TextStyle | ImageStyle>;
import { useSyncExternalStore } from "react";

/**
 * The live palette. It is one object that is updated in place when the theme changes, so any code that reads
 * `colors.x` while rendering sees the current theme. Style sheets are built lazily with `themed` and rebuilt
 * after a theme change; `Shell` remounts on a theme change (key) so every screen re-renders with the new look.
 */
export const colors = {
  bg: "#07080c",
  surface: "rgba(255,255,255,0.05)",
  surfaceStrong: "rgba(255,255,255,0.09)",
  border: "rgba(255,255,255,0.08)",
  text: "#eef1f8",
  textDim: "rgba(238,241,248,0.62)",
  textFaint: "rgba(238,241,248,0.38)",
  accent: "#8fb0ff",
  accentSoft: "rgba(143,176,255,0.16)",
  danger: "#ff7a8a",
  warn: "#ffc46b",
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
const BASE_RADIUS = { sm: 8, md: 14, lg: 22 };
export const radius = { ...BASE_RADIUS, pill: 999 };

export const type = {
  title: { fontSize: 28, fontWeight: "700" as const, color: colors.text, letterSpacing: -0.4 },
  h2: { fontSize: 18, fontWeight: "600" as const, color: colors.text },
  body: { fontSize: 15, color: colors.text },
  small: { fontSize: 13, color: colors.textDim },
  tiny: { fontSize: 11, color: colors.textFaint, letterSpacing: 0.4 },
};

/** Stable accent hue from a string, used for generated artwork (no artwork is fabricated from the web). */
export function hueFor(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

// ---- theme switching ------------------------------------------------------------------------------------
let themeVersion = 0;
const themeListeners = new Set<() => void>();

/** Make `theme` the live theme. Callers that show the app should remount on `useThemeVersion()`. */
export function applyTheme(theme: AppTheme): void {
  Object.assign(colors, derivePalette(theme));
  const k = RADIUS_SCALE[theme.radius];
  radius.sm = Math.round(BASE_RADIUS.sm * k);
  radius.md = Math.round(BASE_RADIUS.md * k);
  radius.lg = Math.round(BASE_RADIUS.lg * k);
  type.title.color = colors.text;
  type.h2.color = colors.text;
  type.body.color = colors.text;
  type.small.color = colors.textDim;
  type.tiny.color = colors.textFaint;
  themeVersion++;
  themeListeners.forEach((l) => l());
}

export function useThemeVersion(): number {
  return useSyncExternalStore(
    (l) => {
      themeListeners.add(l);
      return () => themeListeners.delete(l);
    },
    () => themeVersion,
    () => themeVersion,
  );
}

/**
 * Like StyleSheet.create, but the factory runs again after the theme changes. Use it for every style sheet
 * that mentions `colors` or `radius`: a plain StyleSheet.create would keep the colors from app start.
 */
export function themed<S extends Styles>(factory: () => S & Styles): Readonly<S> {
  let cache: Readonly<S> | undefined;
  let built = -1;
  return new Proxy({} as Readonly<S>, {
    get(_t, key) {
      if (cache === undefined || built !== themeVersion) {
        cache = StyleSheet.create(factory());
        built = themeVersion;
      }
      return (cache as Record<string | symbol, unknown>)[key];
    },
  });
}
