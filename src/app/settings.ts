import { DEFAULT_MOTION, sanitizeMotion, type MotionSettings } from "@/core/motion/depth";
import { DEFAULT_SYNC, sanitizeSync, type SyncSettings } from "@/core/lyrics/style";
import { BUILT_IN_THEMES, DEFAULT_THEME_ID } from "@/core/theme/appTheme";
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
}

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
