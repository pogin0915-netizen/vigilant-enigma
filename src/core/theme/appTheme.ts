/**
 * App themes. A theme stores only a handful of base colors; every other color (dim text, borders, panels,
 * soft accent) is derived from them, so a theme can never end up half-defined. Pure and dependency-free.
 */
export type RadiusStyle = "sharp" | "normal" | "round";

export interface ThemeColors {
  /** Page background. */
  bg: string;
  /** Main text. */
  text: string;
  /** Highlight color for active controls. */
  accent: string;
  danger: string;
  warn: string;
}

export interface AppTheme {
  version: 1;
  id: string;
  name: string;
  colors: ThemeColors;
  radius: RadiusStyle;
  /** Accent for the constellation, applied when the theme is applied (can be turned off in the studio). */
  constellationColor: string;
}

/** The exact set of colors the app screens use. */
export interface Palette {
  bg: string;
  surface: string;
  surfaceStrong: string;
  border: string;
  text: string;
  textDim: string;
  textFaint: string;
  accent: string;
  accentSoft: string;
  danger: string;
  warn: string;
}

export const RADIUS_SCALE: Record<RadiusStyle, number> = { sharp: 0.45, normal: 1, round: 1.35 };

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX3 = /^#[0-9a-f]{3}$/i;

/** "#abc" or "#aabbcc" (any case) -> "#aabbcc", otherwise undefined. */
export function normalizeHex(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (HEX6.test(t)) return t.toLowerCase();
  if (HEX3.test(t)) return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase();
  return undefined;
}

function rgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
const rgba = (hex: string, a: number): string => {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio, 1..21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const isDarkTheme = (t: Pick<AppTheme, "colors">): boolean => luminance(t.colors.bg) < 0.4;

export function derivePalette(t: AppTheme): Palette {
  const c = t.colors;
  return {
    bg: c.bg,
    surface: rgba(c.text, 0.05),
    surfaceStrong: rgba(c.text, 0.09),
    border: rgba(c.text, 0.1),
    text: c.text,
    textDim: rgba(c.text, 0.66),
    textFaint: rgba(c.text, 0.42),
    accent: c.accent,
    accentSoft: rgba(c.accent, 0.16),
    danger: c.danger,
    warn: c.warn,
  };
}

export interface ContrastWarning {
  what: string;
  ratio: number;
  min: number;
}

/** Readability problems of a theme: text and accent on the background, using WCAG AA minimums. */
export function checkContrast(t: AppTheme): ContrastWarning[] {
  const out: ContrastWarning[] = [];
  const add = (what: string, fg: string, min: number) => {
    const ratio = Math.round(contrastRatio(fg, t.colors.bg) * 100) / 100;
    if (ratio < min) out.push({ what, ratio, min });
  };
  add("Text on the background", t.colors.text, 4.5);
  add("Accent on the background", t.colors.accent, 3);
  add("Warning color on the background", t.colors.warn, 3);
  add("Error color on the background", t.colors.danger, 3);
  return out;
}

export const BUILT_IN_THEMES: readonly AppTheme[] = [
  { version: 1, id: "midnight", name: "Midnight", colors: { bg: "#07080c", text: "#eef1f8", accent: "#8fb0ff", danger: "#ff7a8a", warn: "#ffc46b" }, radius: "normal", constellationColor: "#e6d3a3" },
  { version: 1, id: "amoled", name: "True black", colors: { bg: "#000000", text: "#f2f2f2", accent: "#e6d3a3", danger: "#ff7a8a", warn: "#ffc46b" }, radius: "normal", constellationColor: "#e6d3a3" },
  { version: 1, id: "dusk", name: "Dusk", colors: { bg: "#120d1f", text: "#f1eafc", accent: "#c4a1ff", danger: "#ff7a9a", warn: "#ffcf7a" }, radius: "round", constellationColor: "#c4a1ff" },
  { version: 1, id: "forest", name: "Forest", colors: { bg: "#08120d", text: "#e9f5ee", accent: "#7fe3c4", danger: "#ff8a8a", warn: "#ffd27a" }, radius: "normal", constellationColor: "#7fe3c4" },
  { version: 1, id: "ember", name: "Ember", colors: { bg: "#140b08", text: "#fbefe8", accent: "#ffb36b", danger: "#ff7a7a", warn: "#ffd27a" }, radius: "sharp", constellationColor: "#ffb36b" },
  { version: 1, id: "paper", name: "Paper (light)", colors: { bg: "#f5f3ee", text: "#1a1c22", accent: "#2b5bd7", danger: "#b3261e", warn: "#8a5a00" }, radius: "normal", constellationColor: "#e6d3a3" },
];

export const DEFAULT_THEME_ID = "midnight";
export const MAX_THEME_NAME = 40;

export function sanitizeTheme(raw: unknown, fallback: AppTheme = BUILT_IN_THEMES[0] as AppTheme): AppTheme {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const c = (r.colors && typeof r.colors === "object" ? r.colors : {}) as Record<string, unknown>;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, MAX_THEME_NAME) : fallback.name;
  const id = typeof r.id === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(r.id) ? r.id : fallback.id;
  return {
    version: 1,
    id,
    name,
    colors: {
      bg: normalizeHex(c.bg) ?? fallback.colors.bg,
      text: normalizeHex(c.text) ?? fallback.colors.text,
      accent: normalizeHex(c.accent) ?? fallback.colors.accent,
      danger: normalizeHex(c.danger) ?? fallback.colors.danger,
      warn: normalizeHex(c.warn) ?? fallback.colors.warn,
    },
    radius: r.radius === "sharp" || r.radius === "round" ? r.radius : "normal",
    constellationColor: normalizeHex(r.constellationColor) ?? fallback.constellationColor,
  };
}

/** Make an id from a name that does not collide with `taken`. */
export function newThemeId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "theme";
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  return id;
}

const MAX_IMPORT = 20_000;

export function exportTheme(t: AppTheme): string {
  return JSON.stringify({ sonoraTheme: t }, null, 1);
}

export type ImportThemeResult = { ok: true; theme: AppTheme } | { ok: false; error: string };

export function importTheme(text: string, taken: Iterable<string> = []): ImportThemeResult {
  if (text.length > MAX_IMPORT) return { ok: false, error: "That text is too long to be a theme." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "That is not valid theme text. Paste exactly what was exported." };
  }
  const inner = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).sonoraTheme : undefined;
  if (!inner || typeof inner !== "object") return { ok: false, error: "This text does not contain a Sonora theme." };
  const t = sanitizeTheme(inner);
  // Imported themes always get a fresh id, so an import can never overwrite a built-in or existing theme.
  return { ok: true, theme: { ...t, id: newThemeId(t.name, [...BUILT_IN_THEMES.map((b) => b.id), ...taken]) } };
}
