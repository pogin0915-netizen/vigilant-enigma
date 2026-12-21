/**
 * Settings shared by the phone and desktop apps: how the constellation looks and moves, and the performance choices.
 * Pure data and validation, so both apps (and the tests) use one definition.
 */
import type { ConnectionDensity, LayoutKind } from "../constellation/types";
import { clampBorder, DEFAULT_BORDER } from "../motion/borderLight";
import { isFpsTarget, isProfile, type FpsTarget, type PerfProfile } from "../perf/profiles";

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


const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Merge stored constellation settings over the defaults, dropping wrong types and clamping every number. */
export function sanitizeConstellation(raw: unknown): ConstellationSettings {
  const D = DEFAULT_CONSTELLATION;
  if (!raw || typeof raw !== "object") return { ...D };
  const c = raw as Partial<Record<keyof ConstellationSettings, unknown>>;
  const b = clampBorder({ intensity: c.borderIntensity, tail: c.borderTail, jump: c.borderJump, speed: c.borderSpeed, width: c.borderWidth });
  const layouts: readonly string[] = ["growth", "classic", "galaxy", "neural", "orbital", "organic", "radial", "minimal", "freeform"];
  const densities: readonly string[] = ["sparse", "normal", "dense"];
  return {
    layout: (typeof c.layout === "string" && layouts.includes(c.layout) ? c.layout : D.layout) as LayoutKind,
    density: (typeof c.density === "string" && densities.includes(c.density) ? c.density : D.density) as ConnectionDensity,
    color: typeof c.color === "string" && /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : D.color,
    glow: num(c.glow, 0, 2, D.glow),
    animationSpeed: num(c.animationSpeed, 0, 2, D.animationSpeed),
    fontScale: num(c.fontScale, 0.6, 1.6, D.fontScale),
    starfield: typeof c.starfield === "boolean" ? c.starfield : D.starfield,
    particles: typeof c.particles === "boolean" ? c.particles : D.particles,
    edgeGlow: typeof c.edgeGlow === "boolean" ? c.edgeGlow : D.edgeGlow,
    edgeStyle: c.edgeStyle === "glow" ? "glow" : "line",
    borderIntensity: b.intensity,
    borderTail: b.tail,
    borderJump: b.jump,
    borderSpeed: b.speed,
    borderWidth: b.width,
    pastFadeMs: num(c.pastFadeMs, 100, 3000, D.pastFadeMs),
    edgeReach: num(c.edgeReach, 0.3, 3, D.edgeReach),
    lineReach: num(c.lineReach, 0.15, 1, D.lineReach),
  };
}

export function sanitizePerf(raw: unknown): PerfSettings {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<PerfSettings>;
  return {
    profile: isProfile(p.profile) ? p.profile : DEFAULT_PERF.profile,
    targetFps: isFpsTarget(p.targetFps) ? p.targetFps : DEFAULT_PERF.targetFps,
    overlay: typeof p.overlay === "boolean" ? p.overlay : DEFAULT_PERF.overlay,
  };
}
