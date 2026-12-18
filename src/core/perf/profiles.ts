/**
 * Performance profiles and frame-rate targets.
 *
 * A target is a REQUEST. A JavaScript animation loop cannot raise the display's refresh rate; it can
 * only draw at most once per display refresh. `describeTarget` therefore compares the request with the
 * refresh rate that was actually measured and says so when the request cannot be met.
 */
export type PerfProfile = "performance" | "balanced" | "quality";
export type FpsTarget = "auto" | 60 | 120 | 144 | 165 | 240;

export const FPS_TARGETS: readonly FpsTarget[] = ["auto", 60, 120, 144, 165, 240];
export const PERF_PROFILES: readonly PerfProfile[] = ["performance", "balanced", "quality"];

/** Visual quality steps used by the renderer. 2 = full, 1 = no blurred glows, 0 = minimal (no glows, no sparks). */
export type QualityLevel = 0 | 1 | 2;

export interface ProfileSpec {
  id: PerfProfile;
  label: string;
  description: string;
  /** Blur the mini-player and tab bar (a real-time blur behind a live canvas is costly on many phones). */
  uiBlur: boolean;
  /** The renderer never goes above this level. */
  maxQuality: QualityLevel;
  /** The renderer may lower its level when frames take too long. */
  adaptive: boolean;
  /** Redraw rate while nothing is animating (paused, all words settled). */
  idleFps: number;
  /** Frame-rate cap applied when the target is "auto". 0 = follow the display. */
  autoCapFps: number;
  /** Width of the screen-edge glow in px. */
  edgeBand: number;
}

export const PROFILES: Record<PerfProfile, ProfileSpec> = {
  performance: {
    id: "performance",
    label: "Performance",
    description: "Smoothest and lightest: no UI blur, simple glows, 60 fps when on Auto.",
    uiBlur: false,
    maxQuality: 1,
    adaptive: true,
    idleFps: 4,
    autoCapFps: 60,
    edgeBand: 32,
  },
  balanced: {
    id: "balanced",
    label: "Balanced",
    description: "Full glows, no UI blur. Lowers detail by itself if frames run long.",
    uiBlur: false,
    maxQuality: 2,
    adaptive: true,
    idleFps: 8,
    autoCapFps: 0,
    edgeBand: 44,
  },
  quality: {
    id: "quality",
    label: "Quality",
    description: "Everything on, including UI blur. Needs a capable phone.",
    uiBlur: true,
    maxQuality: 2,
    adaptive: false,
    idleFps: 15,
    autoCapFps: 0,
    edgeBand: 52,
  },
};

export function isFpsTarget(x: unknown): x is FpsTarget {
  return (FPS_TARGETS as readonly unknown[]).includes(x);
}
export function isProfile(x: unknown): x is PerfProfile {
  return (PERF_PROFILES as readonly unknown[]).includes(x);
}

/** Minimum time between drawn frames for a target; 0 means "every display refresh". Slack absorbs timestamp jitter. */
export function frameIntervalMs(target: FpsTarget, profile: PerfProfile): number {
  const fps = target === "auto" ? PROFILES[profile].autoCapFps : target;
  if (fps <= 0) return 0;
  return Math.max(0, 1000 / fps - 1.5);
}

export interface TargetDescription {
  /** What the user asked for in fps, or "display" for Auto without a cap. */
  requested: string;
  /** True when the measured display refresh is high enough for the request (or nothing was measured yet). */
  reachable: boolean;
  note: string;
}

export function describeTarget(target: FpsTarget, profile: PerfProfile, displayHz: number | undefined): TargetDescription {
  const cap = target === "auto" ? PROFILES[profile].autoCapFps : target;
  if (cap <= 0) {
    return { requested: "display rate", reachable: true, note: displayHz ? `Drawing at up to the display rate (measured ${displayHz} Hz).` : "Drawing at up to the display rate (still measuring)." };
  }
  if (displayHz === undefined) return { requested: `${cap} fps`, reachable: true, note: "Display refresh is still being measured." };
  if (cap > displayHz * 1.05) {
    return { requested: `${cap} fps`, reachable: false, note: `Requested ${cap} fps, but the display is delivering about ${displayHz} Hz to the app, so ${displayHz} fps is the most it can show.` };
  }
  return { requested: `${cap} fps`, reachable: true, note: `Capped at ${cap} fps (display delivers about ${displayHz} Hz).` };
}

/**
 * Lowers the quality level when drawing is too slow and cautiously raises it again when there is
 * plenty of headroom. Pure: feed it the smoothed draw time and the frame budget.
 */
export class QualityGovernor {
  level: QualityLevel;
  private lastChangeAt = Number.NEGATIVE_INFINITY;
  private calmSince = Number.NaN;

  constructor(
    private spec: ProfileSpec,
    private readonly downAfterMs = 1500,
    private readonly upAfterMs = 8000,
  ) {
    this.level = spec.maxQuality;
  }

  setProfile(spec: ProfileSpec): void {
    this.spec = spec;
    if (this.level > spec.maxQuality) this.level = spec.maxQuality;
    if (!spec.adaptive) this.level = spec.maxQuality;
  }

  /** `drawMs` smoothed draw time, `budgetMs` time available per frame, `nowMs` monotonic time. */
  update(drawMs: number, budgetMs: number, nowMs: number): QualityLevel {
    if (!this.spec.adaptive) {
      this.level = this.spec.maxQuality;
      return this.level;
    }
    if (drawMs > budgetMs * 0.8 && this.level > 0 && nowMs - this.lastChangeAt > this.downAfterMs) {
      this.level = (this.level - 1) as QualityLevel;
      this.lastChangeAt = nowMs;
      this.calmSince = Number.NaN;
    } else if (drawMs < budgetMs * 0.35 && this.level < this.spec.maxQuality) {
      if (Number.isNaN(this.calmSince)) this.calmSince = nowMs;
      if (nowMs - this.calmSince > this.upAfterMs && nowMs - this.lastChangeAt > this.upAfterMs) {
        this.level = (this.level + 1) as QualityLevel;
        this.lastChangeAt = nowMs;
        this.calmSince = Number.NaN;
      }
    } else {
      this.calmSince = Number.NaN;
    }
    return this.level;
  }
}
