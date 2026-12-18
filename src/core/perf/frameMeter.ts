/**
 * Frame pacing and real FPS measurement. Pure TypeScript, no platform imports.
 *
 * The pacer decides whether a display callback should render a frame for a chosen target.
 * The meter reports the frame rate that was actually achieved, never the requested one.
 */

export const FPS_TARGETS = [30, 60, 120, 144, 165, 240] as const;
export type FpsTarget = (typeof FPS_TARGETS)[number] | 0; // 0 = every display refresh (uncapped)

export function isFpsTarget(v: unknown): v is FpsTarget {
  return v === 0 || (typeof v === "number" && (FPS_TARGETS as readonly number[]).includes(v));
}

/**
 * Schedule-based frame pacer. Comparing against the previous render time drops frames when display timestamps
 * jitter, so instead the next due time advances by exactly one interval per rendered frame and only resyncs
 * when it falls more than one interval behind (a real stall).
 */
export class FramePacer {
  private due = 0;
  constructor(public target: FpsTarget = 60) {}

  setTarget(target: FpsTarget): void {
    this.target = target;
    this.due = 0;
  }

  /** Returns true when a frame should be rendered at `nowMs`. */
  shouldRender(nowMs: number): boolean {
    if (this.target === 0) return true;
    const interval = 1000 / this.target;
    const slack = Math.min(2, interval * 0.15);
    if (this.due === 0 || nowMs - this.due > interval) {
      this.due = nowMs + interval; // first frame or recovering from a stall
      return true;
    }
    if (nowMs + slack < this.due) return false;
    this.due += interval;
    return true;
  }
}

export interface FrameStats {
  /** Frames rendered per second over the sampling window. */
  fps: number;
  /** Mean time between rendered frames, ms. */
  avgFrameMs: number;
  /** Slowest recent frame interval, ms. */
  worstFrameMs: number;
  /** Rendered frames whose interval was more than 1.5x the target interval (0 when uncapped). */
  droppedFrames: number;
  sampleCount: number;
}

export const EMPTY_STATS: FrameStats = { fps: 0, avgFrameMs: 0, worstFrameMs: 0, droppedFrames: 0, sampleCount: 0 };

/** Rolling-window meter over rendered-frame timestamps. */
export class FrameMeter {
  private readonly times: number[] = [];
  private dropped = 0;

  constructor(private readonly windowMs = 1000) {}

  reset(): void {
    this.times.length = 0;
    this.dropped = 0;
  }

  /** Record that a frame was rendered at `nowMs`. `expectedMs` is the target interval (0 when uncapped). */
  record(nowMs: number, expectedMs = 0): void {
    const prev = this.times[this.times.length - 1];
    if (prev !== undefined && nowMs <= prev) return; // ignore non-monotonic timestamps
    if (prev !== undefined && expectedMs > 0 && nowMs - prev > expectedMs * 1.5) this.dropped++;
    this.times.push(nowMs);
    const cutoff = nowMs - this.windowMs;
    let drop = 0;
    while (drop < this.times.length - 2 && (this.times[drop] as number) < cutoff) drop++;
    if (drop > 0) this.times.splice(0, drop);
  }

  stats(): FrameStats {
    const n = this.times.length;
    if (n < 2) return { ...EMPTY_STATS, sampleCount: n };
    const first = this.times[0] as number;
    const last = this.times[n - 1] as number;
    const span = last - first;
    let worst = 0;
    for (let i = 1; i < n; i++) worst = Math.max(worst, (this.times[i] as number) - (this.times[i - 1] as number));
    return {
      fps: span > 0 ? ((n - 1) * 1000) / span : 0,
      avgFrameMs: span / (n - 1),
      worstFrameMs: worst,
      droppedFrames: this.dropped,
      sampleCount: n,
    };
  }
}

/**
 * Adaptive quality: steps a quality level down when the achieved rate stays well under the target for a while
 * and back up when there is headroom. Quality 0 (lowest) .. 2 (full). Pure function over meter samples.
 */
export interface AdaptState {
  quality: 0 | 1 | 2;
  lowSamples: number;
  highSamples: number;
}

export function adaptQuality(state: AdaptState, achievedFps: number, targetFps: number, displayHz: number): AdaptState {
  const goal = targetFps === 0 ? displayHz : Math.min(targetFps, displayHz);
  if (goal <= 0 || achievedFps <= 0) return state;
  const ratio = achievedFps / goal;
  let { quality, lowSamples, highSamples } = state;
  if (ratio < 0.8) {
    lowSamples++;
    highSamples = 0;
  } else if (ratio > 0.95) {
    highSamples++;
    lowSamples = 0;
  } else {
    lowSamples = 0;
    highSamples = 0;
  }
  if (lowSamples >= 3 && quality > 0) {
    quality = (quality - 1) as 0 | 1 | 2;
    lowSamples = 0;
  } else if (highSamples >= 10 && quality < 2) {
    quality = (quality + 1) as 0 | 1 | 2;
    highSamples = 0;
  }
  return { quality, lowSamples, highSamples };
}
