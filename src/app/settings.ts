import { DEFAULT_MOTION, sanitizeMotion, type MotionSettings } from "@/core/motion/depth";
import { DEFAULT_SYNC, sanitizeSync, type SyncSettings } from "@/core/lyrics/style";
import { DEFAULT_EQ, sanitizeCustomPresets, sanitizeEq, type CustomPreset, type EqSettings } from "@/core/audio/eq";
import { BUILT_IN_THEMES, DEFAULT_THEME_ID, normalizeHex } from "@/core/theme/appTheme";
import { DEFAULT_CONSTELLATION, DEFAULT_PERF, sanitizeConstellation, sanitizePerf, type ConstellationSettings, type PerfSettings } from "@/core/settings/constellation";
import { createStore, persist } from "./store";

export interface AppSettings {
  constellation: ConstellationSettings;
  perf: PerfSettings;
  motion: MotionSettings;
  sync: SyncSettings;
  /** Spread line-synced lyrics over words. Always labelled "estimated" in the UI. */
  estimateWordTiming: boolean;
  reducedMotion: boolean;
  /** Personal timing nudge per track, ms. Never replaces the provider's data. */
  timingOffsets: Record<string, number>;
  /** Address of an LRCLIB-compatible server, or empty for the public one. */
  lrclibUrl: string;
  volume: number;
  themeId: string;
  lyricsView: "constellation" | "lines";
  /** Read the playing audio for the spectrum display and equalizer. Local files only. */
  audioAnalysis: boolean;
  eq: EqSettings;
  customPresets: CustomPreset[];
  visualizer: { mode: VisualizerMode; bars: number; sensitivity: number };
  /** Accent colour chosen by the person, or "" to use the theme's. */
  accentOverride: string;
  /** Take the accent from the cover art of the song that is playing. */
  dynamicAccent: boolean;
  /** Strength of the soft cover-art glow behind the player, 0 to 1. */
  artworkGlow: number;
  sidebarCompact: boolean;
  notifications: boolean;
  /** Search and play YouTube Music through its unofficial interface. Off until the person turns it on. */
  youtubeMusic: boolean;
}

export type VisualizerMode = "bars" | "mirror" | "wave" | "circle" | "ambient";
export const VISUALIZER_MODES: readonly { id: VisualizerMode; label: string }[] = [
  { id: "bars", label: "Spectrum bars" },
  { id: "mirror", label: "Mirrored" },
  { id: "wave", label: "Waveform" },
  { id: "circle", label: "Circular" },
  { id: "ambient", label: "Ambient glow" },
];

export const DEFAULT_SETTINGS: AppSettings = {
  constellation: DEFAULT_CONSTELLATION,
  perf: DEFAULT_PERF,
  motion: DEFAULT_MOTION,
  sync: DEFAULT_SYNC,
  estimateWordTiming: true,
  reducedMotion: false,
  timingOffsets: {},
  lrclibUrl: "",
  volume: 0.8,
  themeId: DEFAULT_THEME_ID,
  lyricsView: "constellation",
  audioAnalysis: true,
  eq: DEFAULT_EQ,
  customPresets: [],
  visualizer: { mode: "bars", bars: 48, sensitivity: 1 },
  accentOverride: "",
  dynamicAccent: false,
  artworkGlow: 0.5,
  sidebarCompact: false,
  notifications: true,
  youtubeMusic: false,
};

export function sanitizeSettings(raw: unknown): Partial<AppSettings> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: Partial<AppSettings> = {};
  if (r.constellation) out.constellation = sanitizeConstellation(r.constellation);
  if (r.perf) out.perf = sanitizePerf(r.perf);
  if (r.motion) out.motion = sanitizeMotion(r.motion);
  if (r.sync) out.sync = sanitizeSync(r.sync);
  if (typeof r.estimateWordTiming === "boolean") out.estimateWordTiming = r.estimateWordTiming;
  if (typeof r.reducedMotion === "boolean") out.reducedMotion = r.reducedMotion;
  if (r.timingOffsets && typeof r.timingOffsets === "object") {
    const o: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.timingOffsets as Record<string, unknown>).slice(0, 20000)) if (typeof v === "number" && Number.isFinite(v)) o[k] = Math.max(-15000, Math.min(15000, Math.round(v)));
    out.timingOffsets = o;
  }
  if (typeof r.lrclibUrl === "string" && (r.lrclibUrl === "" || /^https:\/\/[^\s/]+[^\s]*$/.test(r.lrclibUrl))) out.lrclibUrl = r.lrclibUrl.replace(/\/+$/, "");
  if (typeof r.volume === "number" && Number.isFinite(r.volume)) out.volume = Math.max(0, Math.min(1, r.volume));
  if (typeof r.themeId === "string" && BUILT_IN_THEMES.some((t) => t.id === r.themeId)) out.themeId = r.themeId;
  if (r.lyricsView === "lines" || r.lyricsView === "constellation") out.lyricsView = r.lyricsView;
  if (typeof r.audioAnalysis === "boolean") out.audioAnalysis = r.audioAnalysis;
  if (r.eq) out.eq = sanitizeEq(r.eq);
  if (r.customPresets) out.customPresets = sanitizeCustomPresets(r.customPresets);
  if (r.visualizer && typeof r.visualizer === "object") {
    const v = r.visualizer as Record<string, unknown>;
    out.visualizer = {
      mode: VISUALIZER_MODES.some((m) => m.id === v.mode) ? (v.mode as VisualizerMode) : "bars",
      bars: typeof v.bars === "number" && Number.isFinite(v.bars) ? Math.max(16, Math.min(96, Math.round(v.bars))) : 48,
      sensitivity: typeof v.sensitivity === "number" && Number.isFinite(v.sensitivity) ? Math.max(0.5, Math.min(2, v.sensitivity)) : 1,
    };
  }
  if (r.accentOverride === "" || normalizeHex(r.accentOverride)) out.accentOverride = r.accentOverride === "" ? "" : (normalizeHex(r.accentOverride) as string);
  if (typeof r.dynamicAccent === "boolean") out.dynamicAccent = r.dynamicAccent;
  if (typeof r.artworkGlow === "number" && Number.isFinite(r.artworkGlow)) out.artworkGlow = Math.max(0, Math.min(1, r.artworkGlow));
  if (typeof r.sidebarCompact === "boolean") out.sidebarCompact = r.sidebarCompact;
  if (typeof r.notifications === "boolean") out.notifications = r.notifications;
  if (typeof r.youtubeMusic === "boolean") out.youtubeMusic = r.youtubeMusic;
  return out;
}

export const settingsStore = createStore<AppSettings>(DEFAULT_SETTINGS);
persist(settingsStore, "sonora.desktop.settings.v1", sanitizeSettings);

export const settings = {
  set: (p: Partial<AppSettings>) => settingsStore.set(p),
  setConstellation: (p: Partial<ConstellationSettings>) => settingsStore.set((s) => ({ ...s, constellation: { ...s.constellation, ...p } })),
  setPerf: (p: Partial<PerfSettings>) => settingsStore.set((s) => ({ ...s, perf: { ...s.perf, ...p } })),
  setMotion: (p: Partial<MotionSettings>) => settingsStore.set((s) => ({ ...s, motion: { ...s.motion, ...p } })),
  setSync: (p: Partial<SyncSettings>) => settingsStore.set((s) => ({ ...s, sync: { ...s.sync, ...p } })),
  setTimingOffset: (trackId: string, ms: number) =>
    settingsStore.set((s) => {
      const next = { ...s.timingOffsets };
      if (ms === 0) delete next[trackId];
      else next[trackId] = Math.max(-15000, Math.min(15000, Math.round(ms)));
      return { ...s, timingOffsets: next };
    }),
};
