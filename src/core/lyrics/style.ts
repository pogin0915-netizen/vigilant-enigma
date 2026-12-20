/**
 * Lyrics appearance and sync preferences. Pure and validated: anything loaded from storage or imported
 * from a shared file goes through `sanitizeLyricsStyle`, so a bad value can never reach the renderer.
 */
export type EasingName = "linear" | "easeIn" | "easeOut" | "easeInOut" | "overshoot";
export type Align = "left" | "center" | "right";
export type HighlightStyle = "color" | "bold" | "glow" | "underline";
/**
 * Android's built-in font families. Loading arbitrary font files is NOT supported yet (it needs bundled
 * font assets); these ids map to system families that exist on every Android phone.
 */
export type FontFamilyId = "system" | "serif" | "mono" | "light" | "condensed" | "casual" | "cursive";

export const EASINGS: readonly EasingName[] = ["linear", "easeIn", "easeOut", "easeInOut", "overshoot"];
export const ALIGNS: readonly Align[] = ["left", "center", "right"];
export const HIGHLIGHTS: readonly HighlightStyle[] = ["color", "bold", "glow", "underline"];
export const FONT_FAMILIES: readonly FontFamilyId[] = ["system", "serif", "mono", "light", "condensed", "casual", "cursive"];
export const FONT_WEIGHTS = [400, 500, 600, 700, 800] as const;
export type FontWeightValue = (typeof FONT_WEIGHTS)[number];

export interface LyricsStyle {
  family: FontFamilyId;
  weight: FontWeightValue;
  /** Font size of a lyric line, px. */
  size: number;
  /** Color of words already sung in the current line, and of the active line. */
  activeColor: string;
  /** Color of words not yet sung. */
  inactiveColor: string;
  /** Color of lines already sung. */
  pastColor: string;
  align: Align;
  /** Line height as a multiple of the font size. */
  lineSpacing: number;
  /** Extra space between words, px. */
  wordSpacing: number;
  /** Duration of the line change animation, ms. */
  animMs: number;
  easing: EasingName;
  /** Scale of the active line relative to others. */
  activeScale: number;
  /** Opacity of lines that are not active. */
  inactiveOpacity: number;
  highlight: HighlightStyle;
  /** Duration of the automatic scroll to the active line, ms (lower = faster). */
  scrollMs: number;
  /** Solid background behind the plain lyrics view. */
  background: string;
}

export const DEFAULT_LYRICS_STYLE: LyricsStyle = {
  family: "system",
  weight: 700,
  size: 24,
  activeColor: "#f4f6ff",
  inactiveColor: "#5b6280",
  pastColor: "#8d95b5",
  align: "left",
  lineSpacing: 1.4,
  wordSpacing: 0,
  animMs: 260,
  easing: "easeOut",
  activeScale: 1,
  inactiveOpacity: 1,
  highlight: "color",
  scrollMs: 400,
  background: "#07080c",
};

/** cubic-bezier control points for each named easing (same convention as CSS). */
export const EASING_BEZIER: Record<EasingName, readonly [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
  overshoot: [0.34, 1.56, 0.64, 1],
};

/** Evaluate a named easing at t in 0..1 (solves the bezier by bisection; the result may exceed 1 for "overshoot"). */
export function ease(name: EasingName, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  const [x1, y1, x2, y2] = EASING_BEZIER[name];
  if (name === "linear") return x;
  const bez = (a: number, b: number, s: number) => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (bez(x1, x2, mid) < x) lo = mid;
    else hi = mid;
  }
  return bez(y1, y2, (lo + hi) / 2);
}

/** The React Native `fontFamily` string for a family id. */
export function fontFamilyFor(id: FontFamilyId): string {
  switch (id) {
    case "serif":
      return "serif";
    case "mono":
      return "monospace";
    case "light":
      return "sans-serif-light";
    case "condensed":
      return "sans-serif-condensed";
    case "casual":
      return "casual";
    case "cursive":
      return "cursive";
    default:
      return "sans-serif";
  }
}

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hex = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : d);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const oneOf = <T extends string | number>(v: unknown, list: readonly T[], d: T): T => ((list as readonly unknown[]).includes(v) ? (v as T) : d);

export function sanitizeLyricsStyle(raw: unknown, base: LyricsStyle = DEFAULT_LYRICS_STYLE): LyricsStyle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    family: oneOf(r.family, FONT_FAMILIES, base.family),
    weight: oneOf(r.weight, FONT_WEIGHTS, base.weight),
    size: Math.round(num(r.size, 14, 44, base.size)),
    activeColor: hex(r.activeColor, base.activeColor),
    inactiveColor: hex(r.inactiveColor, base.inactiveColor),
    pastColor: hex(r.pastColor, base.pastColor),
    align: oneOf(r.align, ALIGNS, base.align),
    lineSpacing: num(r.lineSpacing, 1, 2.4, base.lineSpacing),
    wordSpacing: num(r.wordSpacing, 0, 12, base.wordSpacing),
    animMs: Math.round(num(r.animMs, 0, 1500, base.animMs)),
    easing: oneOf(r.easing, EASINGS, base.easing),
    activeScale: num(r.activeScale, 1, 1.4, base.activeScale),
    inactiveOpacity: num(r.inactiveOpacity, 0.1, 1, base.inactiveOpacity),
    highlight: oneOf(r.highlight, HIGHLIGHTS, base.highlight),
    scrollMs: Math.round(num(r.scrollMs, 0, 1500, base.scrollMs)),
    background: hex(r.background, base.background),
  };
}

/** Synchronization preferences, separate from appearance. */
export interface SyncSettings {
  /** Added to every song's own timing offset, ms (negative = lyrics earlier). */
  globalOffsetMs: number;
  /** How long before a word is sung its dot and line start to appear in the constellation, ms. */
  anticipationMs: number;
}

export const DEFAULT_SYNC: SyncSettings = { globalOffsetMs: 0, anticipationMs: 450 };

export function sanitizeSync(raw: unknown, base: SyncSettings = DEFAULT_SYNC): SyncSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    globalOffsetMs: Math.round(num(r.globalOffsetMs, -3000, 3000, base.globalOffsetMs)),
    anticipationMs: Math.round(num(r.anticipationMs, 0, 1000, base.anticipationMs)),
  };
}

/** The offset applied to a song: its own nudge plus the global one. */
export function effectiveOffsetMs(perTrackMs: number | undefined, sync: SyncSettings): number {
  return (perTrackMs ?? 0) + sync.globalOffsetMs;
}

/** Reveal timings derived from the anticipation setting (the "dot appears early" lead of the constellation). */
export function anticipationTimings(anticipationMs: number): { dotLeadMaxMs: number; dotLeadMinMs: number; firstDotLeadMs: number } {
  const a = Math.max(0, anticipationMs);
  return { dotLeadMaxMs: a, dotLeadMinMs: Math.min(120, a), firstDotLeadMs: Math.min(300, a) };
}

export type LineState = "active" | "past" | "upcoming";

/** Resting visual of a plain-lyrics line for a state (animations interpolate toward these). */
export function lineVisual(state: LineState, style: LyricsStyle): { scale: number; opacity: number; color: string } {
  if (state === "active") return { scale: style.activeScale, opacity: 1, color: style.activeColor };
  if (state === "past") return { scale: 1, opacity: style.inactiveOpacity, color: style.pastColor };
  return { scale: 1, opacity: style.inactiveOpacity, color: style.inactiveColor };
}

// ---- timing trust ---------------------------------------------------------------------------------------

/** Key in `Lyrics.meta` holding the length (ms) of the recording the lyrics were timed against. */
export const DURATION_META_KEY = "sonora:durationMs";

export interface VersionCheck {
  /** "ok" when the lengths agree, "unknown" when the lyrics do not say what they were timed for. */
  state: "ok" | "different" | "unknown";
  /** lyrics length minus file length, ms. Positive: the lyrics were timed for a LONGER recording. */
  diffMs: number;
}

/** Tolerance for rounding and for files whose reported length is slightly off. */
export const VERSION_TOLERANCE_MS = 2500;

/**
 * Do the lyrics belong to a recording of this length? Different cuts (radio edit, extended, live) often have
 * the same words with a different intro, so every line is early or late by about the same amount.
 */
export function checkVersion(meta: Readonly<Record<string, string>>, trackDurationMs: number): VersionCheck {
  const raw = meta[DURATION_META_KEY];
  const lyricsMs = raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(lyricsMs) || lyricsMs <= 0 || !(trackDurationMs > 0)) return { state: "unknown", diffMs: 0 };
  const diffMs = Math.round(lyricsMs - trackDurationMs);
  return { state: Math.abs(diffMs) > VERSION_TOLERANCE_MS ? "different" : "ok", diffMs };
}

export const MAX_TRACK_OFFSET_MS = 15000;

/**
 * Offset to store so that a line which starts at `lineStartMs` (as currently shown, offset already applied)
 * starts at `heardAtMs` instead. `current` is the per-song offset now. Result is clamped.
 */
export function offsetToSync(current: number, lineStartMs: number, heardAtMs: number): number {
  const next = current + (heardAtMs - lineStartMs);
  return Math.round(Math.max(-MAX_TRACK_OFFSET_MS, Math.min(MAX_TRACK_OFFSET_MS, next)));
}

/** Typical delays between "the app says this position" and "the sound reaches your ears". Starting points only. */
export const LATENCY_PRESETS: readonly { id: string; label: string; offsetMs: number }[] = [
  { id: "wired", label: "Speaker or wired", offsetMs: 0 },
  { id: "bt", label: "Bluetooth", offsetMs: 200 },
  { id: "bt-slow", label: "Bluetooth (slow)", offsetMs: 350 },
];
