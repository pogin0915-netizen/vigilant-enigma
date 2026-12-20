import { clampBorder, DEFAULT_BORDER } from "@sonora/core/motion/borderLight";
import type { ConnectionDensity, LayoutKind } from "@sonora/core/constellation/types";
import { isFpsTarget, isProfile, type FpsTarget, type PerfProfile } from "@sonora/core/perf/profiles";
import { DEFAULT_LYRICS_STYLE, DEFAULT_SYNC, sanitizeLyricsStyle, sanitizeSync, type LyricsStyle, type SyncSettings } from "@sonora/core/lyrics/style";
import type { Composition } from "@sonora/core/composition/types";
import { sanitizeComposition } from "@sonora/core/composition/serialize";
import { sanitizeRecipe, type Recipe } from "@sonora/core/composition/generators";
import { DEFAULT_MOTION, sanitizeMotion, type MotionSettings } from "@sonora/core/motion/depth";
import { DEFAULT_THEME_ID, sanitizeTheme, type AppTheme } from "@sonora/core/theme/appTheme";
import { createStore, persistStore } from "../util/store";

export interface PerfSettings {
  profile: PerfProfile;
  /** A request, not a guarantee: the display decides what can actually be shown. */
  targetFps: FpsTarget;
  /** Show the live frame-time readout on top of the constellation. */
  overlay: boolean;
}

export const DEFAULT_PERF: PerfSettings = { profile: "balanced", targetFps: "auto", overlay: false };

export interface ConstellationSettings {
  layout: LayoutKind;
  density: ConnectionDensity;
  /** Accent color of lit words and connections. */
  color: string;
  glow: number; // 0..2
  /** Speed of ambient motion and light travel. 0 freezes decorative motion (lyric timing is unaffected). */
  animationSpeed: number; // 0..2
  fontScale: number; // 0.6..1.6
  starfield: boolean;
  particles: boolean;
  edgeGlow: boolean;
  /** "line" is a light that runs around the screen edge; "glow" is the older soft edge gradient. */
  edgeStyle: "line" | "glow";
  /** Border light (edgeStyle "line"); see core/motion/borderLight. Beat = lyric word onsets, not audio. */
  borderIntensity: number;
  borderTail: number;
  borderJump: number;
  borderSpeed: number;
  borderWidth: number;
  /** Time a sung word takes to shrink from big to its small resting size, ms. */
  pastFadeMs: number;
  /** How far the screen-edge glow reaches into the screen, as a multiple of the normal width (0.3..3). */
  edgeReach: number;
  /** How far a connection line may reach, as a share of the screen diagonal (0.15..1; 1 = no limit). */
  lineReach: number;
}

export interface Preset {
  id: string;
  name: string;
  settings: ConstellationSettings;
}

export interface SettingsState {
  constellation: ConstellationSettings;
  perf: PerfSettings;
  lyricsStyle: LyricsStyle;
  sync: SyncSettings;
  motion: MotionSettings;
  presets: Preset[];
  /** View used by the Lyrics tab. */
  lyricsView: "lines" | "constellation";
  /** Spread line-synced lyrics over words. Always labelled "estimated" in the UI. */
  estimateWordTiming: boolean;
  reducedMotion: boolean;
  /** Manually moved/locked nodes: trackId -> nodeId -> normalized position. */
  manualNodes: Record<string, Record<string, { x: number; y: number }>>;
  /** Personal timing nudge per track in ms (never replaces provider data). */
  timingOffsets: Record<string, number>;
  /** The hand-made arrangement of each song (positions, sizes, rotation, groups, links, camera). */
  compositions: Record<string, Composition>;
  /** Arrangements the user saved by name, usable on any song. */
  savedLayouts: Record<string, Composition>;
  /** Generative layout recipe applied to every song, or undefined. */
  /** Id of the theme in use: a built-in id or a key of customThemes. */
  /** Keep detailed (debug) lines in the diagnostics log. */
  verboseLogs: boolean;
  themeId: string;
  customThemes: Record<string, AppTheme>;
  recipe: Recipe | undefined;
  savedRecipes: Record<string, Recipe>;
}

export const DEFAULT_CONSTELLATION: ConstellationSettings = {
  layout: "growth",
  density: "normal",
  color: "#e6d3a3",
  glow: 1,
  animationSpeed: 1,
  fontScale: 1,
  starfield: false,
  particles: false,
  edgeGlow: true,
  edgeStyle: "line",
  borderIntensity: DEFAULT_BORDER.intensity,
  borderTail: DEFAULT_BORDER.tail,
  borderJump: DEFAULT_BORDER.jump,
  borderSpeed: DEFAULT_BORDER.speed,
  borderWidth: DEFAULT_BORDER.width,
  pastFadeMs: 700,
  edgeReach: 1,
  lineReach: 1,
};

export const BUILT_IN_PRESETS: Preset[] = [
  { id: "gold", name: "Gold", settings: { ...DEFAULT_CONSTELLATION } },
  { id: "aurora", name: "Aurora", settings: { ...DEFAULT_CONSTELLATION, color: "#7fe3c4", glow: 1.2 } },
  { id: "ember", name: "Ember", settings: { ...DEFAULT_CONSTELLATION, color: "#ffb36b", density: "dense", glow: 1.3 } },
  { id: "mono", name: "Mono", settings: { ...DEFAULT_CONSTELLATION, color: "#ffffff", density: "sparse", edgeGlow: false, glow: 0.7 } },
  { id: "neon", name: "Neon", settings: { ...DEFAULT_CONSTELLATION, color: "#ff6bd6", density: "dense", glow: 1.6 } },
  { id: "night-sky", name: "Night sky", settings: { ...DEFAULT_CONSTELLATION, color: "#8fb0ff", layout: "classic", starfield: true, particles: true } },
];

export const settingsStore = createStore<SettingsState>({
  constellation: DEFAULT_CONSTELLATION,
  perf: DEFAULT_PERF,
  lyricsStyle: DEFAULT_LYRICS_STYLE,
  sync: DEFAULT_SYNC,
  motion: DEFAULT_MOTION,
  presets: [],
  lyricsView: "constellation",
  estimateWordTiming: true,
  reducedMotion: false,
  manualNodes: {},
  timingOffsets: {},
  compositions: {},
  savedLayouts: {},
  verboseLogs: false,
  themeId: DEFAULT_THEME_ID,
  customThemes: {},
  recipe: undefined,
  savedRecipes: {},
});

export const settings = {
  setLyricsStyle(patch: Partial<LyricsStyle>) {
    settingsStore.set((s) => ({ lyricsStyle: sanitizeLyricsStyle({ ...s.lyricsStyle, ...patch }) }));
  },
  resetLyricsStyle() {
    settingsStore.set({ lyricsStyle: DEFAULT_LYRICS_STYLE });
  },
  setMotion(patch: Partial<MotionSettings>) {
    settingsStore.set((s) => ({ motion: sanitizeMotion({ ...s.motion, ...patch }) }));
  },
  setSync(patch: Partial<SyncSettings>) {
    settingsStore.set((s) => ({ sync: sanitizeSync({ ...s.sync, ...patch }) }));
  },
  setPerf(patch: Partial<PerfSettings>) {
    settingsStore.set((s) => ({ perf: { ...s.perf, ...patch } }));
  },
  setConstellation(patch: Partial<ConstellationSettings>) {
    settingsStore.set((s) => ({ constellation: { ...s.constellation, ...patch } }));
  },
  savePreset(name: string) {
    const preset: Preset = { id: `p-${Date.now().toString(36)}`, name: name.trim() || "My preset", settings: settingsStore.get().constellation };
    settingsStore.set((s) => ({ presets: [...s.presets, preset] }));
  },
  deletePreset(id: string) {
    settingsStore.set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }));
  },
  applyPreset(p: Preset) {
    settingsStore.set({ constellation: { ...DEFAULT_CONSTELLATION, ...p.settings } });
  },
  resetConstellation() {
    settingsStore.set({ constellation: DEFAULT_CONSTELLATION });
  },
  setNode(trackId: string, nodeId: string, pos: { x: number; y: number }) {
    settingsStore.set((s) => ({ manualNodes: { ...s.manualNodes, [trackId]: { ...(s.manualNodes[trackId] ?? {}), [nodeId]: pos } } }));
  },
  clearNodes(trackId: string) {
    settingsStore.set((s) => {
      const { [trackId]: _removed, ...rest } = s.manualNodes;
      return { manualNodes: rest };
    });
  },
  setComposition(trackId: string, comp: Composition) {
    settingsStore.set((s) => ({ compositions: { ...s.compositions, [trackId]: comp } }));
  },
  clearComposition(trackId: string) {
    settingsStore.set((s) => {
      const { [trackId]: _c, ...rest } = s.compositions;
      const { [trackId]: _m, ...manual } = s.manualNodes;
      return { compositions: rest, manualNodes: manual };
    });
  },
  setThemeId(id: string) {
    settingsStore.set({ themeId: id });
  },
  saveTheme(theme: AppTheme) {
    settingsStore.set((s) => ({ customThemes: { ...s.customThemes, [theme.id]: theme } }));
  },
  deleteTheme(id: string) {
    settingsStore.set((s) => {
      const { [id]: _t, ...rest } = s.customThemes;
      return { customThemes: rest, themeId: s.themeId === id ? DEFAULT_THEME_ID : s.themeId };
    });
  },
  setRecipe(recipe: Recipe | undefined) {
    settingsStore.set({ recipe });
  },
  saveLayout(name: string, comp: Composition) {
    const key = name.trim().slice(0, 40) || "My layout";
    settingsStore.set((s) => ({ savedLayouts: { ...s.savedLayouts, [key]: { ...comp, name: key } } }));
  },
  deleteLayout(name: string) {
    settingsStore.set((s) => {
      const { [name]: _x, ...rest } = s.savedLayouts;
      return { savedLayouts: rest };
    });
  },
  saveRecipe(name: string, recipe: Recipe) {
    const key = name.trim().slice(0, 40) || "My recipe";
    settingsStore.set((s) => ({ savedRecipes: { ...s.savedRecipes, [key]: { ...recipe, name: key } } }));
  },
  deleteRecipe(name: string) {
    settingsStore.set((s) => {
      const { [name]: _x, ...rest } = s.savedRecipes;
      return { savedRecipes: rest };
    });
  },
  setTimingOffset(trackId: string, ms: number) {
    settingsStore.set((s) => ({ timingOffsets: { ...s.timingOffsets, [trackId]: ms } }));
  },
  set(patch: Partial<SettingsState>) {
    settingsStore.set(patch);
  },
};

/**
 * Saved settings written by an older build lack newer fields. Merge over the defaults so a missing field
 * never becomes `undefined`, and drop values of the wrong type instead of crashing on them.
 */
export function validateSettings(raw: unknown): Partial<SettingsState> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<SettingsState> = {};
  if (r.constellation && typeof r.constellation === "object") {
    const c = r.constellation as Partial<ConstellationSettings>;
    const b = clampBorder({ intensity: c.borderIntensity, tail: c.borderTail, jump: c.borderJump, speed: c.borderSpeed, width: c.borderWidth });
    out.constellation = { ...DEFAULT_CONSTELLATION, ...c, edgeStyle: c.edgeStyle === "glow" ? "glow" : "line", borderIntensity: b.intensity, borderTail: b.tail, borderJump: b.jump, borderSpeed: b.speed, borderWidth: b.width };
  }
  if (r.perf && typeof r.perf === "object") {
    const p = r.perf as Partial<PerfSettings>;
    out.perf = {
      profile: isProfile(p.profile) ? p.profile : DEFAULT_PERF.profile,
      targetFps: isFpsTarget(p.targetFps) ? p.targetFps : DEFAULT_PERF.targetFps,
      overlay: typeof p.overlay === "boolean" ? p.overlay : DEFAULT_PERF.overlay,
    };
  }
  if (r.lyricsStyle) out.lyricsStyle = sanitizeLyricsStyle(r.lyricsStyle);
  if (r.sync) out.sync = sanitizeSync(r.sync);
  if (r.motion) out.motion = sanitizeMotion(r.motion);
  if (Array.isArray(r.presets)) out.presets = r.presets as Preset[];
  if (r.lyricsView === "lines" || r.lyricsView === "constellation") out.lyricsView = r.lyricsView;
  if (typeof r.estimateWordTiming === "boolean") out.estimateWordTiming = r.estimateWordTiming;
  if (typeof r.reducedMotion === "boolean") out.reducedMotion = r.reducedMotion;
  if (r.manualNodes && typeof r.manualNodes === "object") out.manualNodes = r.manualNodes as SettingsState["manualNodes"];
  if (r.timingOffsets && typeof r.timingOffsets === "object") out.timingOffsets = r.timingOffsets as SettingsState["timingOffsets"];
  if (r.compositions && typeof r.compositions === "object") out.compositions = sanitizeMap(r.compositions, sanitizeComposition);
  if (r.savedLayouts && typeof r.savedLayouts === "object") out.savedLayouts = sanitizeMap(r.savedLayouts, sanitizeComposition);
  if (typeof r.verboseLogs === "boolean") out.verboseLogs = r.verboseLogs;
  if (typeof r.themeId === "string") out.themeId = r.themeId;
  if (r.customThemes && typeof r.customThemes === "object") {
    const ct: Record<string, AppTheme> = {};
    for (const [k, v] of Object.entries(r.customThemes).slice(0, 50)) {
      const t = sanitizeTheme(v);
      if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(k)) ct[k] = { ...t, id: k };
    }
    out.customThemes = ct;
  }
  if (r.recipe && typeof r.recipe === "object") out.recipe = sanitizeRecipe(r.recipe);
  if (r.savedRecipes && typeof r.savedRecipes === "object") out.savedRecipes = sanitizeMap(r.savedRecipes, sanitizeRecipe);
  return out;
}

function sanitizeMap<T>(raw: object, fn: (v: unknown) => T): Record<string, T> {
  const out: Record<string, T> = Object.create(null) as Record<string, T>;
  let n = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (k === "__proto__" || n >= 200) continue;
    out[k] = fn(v);
    n++;
  }
  return { ...out };
}

export function hydrateSettings(): Promise<void> {
  return persistStore(settingsStore, "sonora.settings.v2", validateSettings);
}
