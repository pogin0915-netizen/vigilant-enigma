/**
 * Frame-time statistics for the renderer, kept free of any platform import so it can be tested.
 *
 * Two things are measured and never confused:
 *   vsync cadence  the interval between animation callbacks. Its median is the refresh rate the display
 *                  is actually delivering to the app (it can be lower than the screen's maximum).
 *   drawn frames   the interval between frames Sonora actually drew, plus how long recording each took.
 * "Draw time" is JavaScript-side time spent recording a frame. It does not include GPU rasterization,
 * so it is a lower bound on the real cost of a frame.
 */
const COMMON_HZ = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240] as const;

/** Snap a measured refresh interval to a common display rate, or undefined when it matches none closely. */
export function snapRefreshHz(medianDtMs: number): number | undefined {
  if (!(medianDtMs > 0)) return undefined;
  const hz = 1000 / medianDtMs;
  let best: number | undefined;
  let bestErr = Infinity;
  for (const c of COMMON_HZ) {
    const err = Math.abs(hz - c) / c;
    if (err < bestErr) {
      bestErr = err;
      best = c;
    }
  }
  return bestErr <= 0.07 ? best : undefined;
}

class Ring {
  private readonly buf: Float64Array;
  private n = 0;
  private head = 0;
  constructor(readonly capacity: number) {
    this.buf = new Float64Array(capacity);
  }
  push(v: number): void {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.capacity;
    if (this.n < this.capacity) this.n++;
  }
  get size(): number {
    return this.n;
  }
  clear(): void {
    this.n = 0;
    this.head = 0;
  }
  values(): number[] {
    const out: number[] = [];
    const start = this.n < this.capacity ? 0 : this.head;
    for (let i = 0; i < this.n; i++) out.push(this.buf[(start + i) % this.capacity] as number);
    return out;
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i] as number;
}

export interface FrameSnapshot {
  /** Number of drawn frames in the window. */
  frames: number;
  /** Frames per second Sonora actually drew over the window. */
  avgFps: number;
  /** FPS equivalent of the average of the slowest 1% of drawn frames (at least one frame): the "1% low". */
  lowFps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  /** Standard deviation of drawn-frame intervals: frame-time consistency (lower is smoother). */
  jitterMs: number;
  /** Drawn frames that took more than 1.5x the expected interval. */
  dropped: number;
  droppedPct: number;
  /** Median vsync cadence snapped to a common refresh rate; undefined until enough samples exist or when it matches none. */
  displayHz: number | undefined;
  /** Raw median vsync interval, ms. */
  vsyncMs: number;
  drawAvgMs: number;
  drawP95Ms: number;
}

export const EMPTY_SNAPSHOT: FrameSnapshot = { frames: 0, avgFps: 0, lowFps: 0, avgFrameMs: 0, p95FrameMs: 0, jitterMs: 0, dropped: 0, droppedPct: 0, displayHz: undefined, vsyncMs: 0, drawAvgMs: 0, drawP95Ms: 0 };

export class FrameStats {
  private readonly vsync: Ring;
  private readonly frames: Ring;
  private readonly draws: Ring;
  /** Intervals longer than this are treated as a pause or a backgrounded app, not as a dropped frame. */
  readonly gapMs = 500;

  constructor(capacity = 240) {
    this.vsync = new Ring(capacity);
    this.frames = new Ring(capacity);
    this.draws = new Ring(capacity);
  }

  /** Call on every animation callback with the time since the previous one. */
  pushVsync(dtMs: number): void {
    if (dtMs > 0 && dtMs < this.gapMs) this.vsync.push(dtMs);
  }

  /** Call after drawing a frame: time since the previous drawn frame and time spent recording this one. */
  pushFrame(dtMs: number, drawMs: number): void {
    if (dtMs > 0 && dtMs < this.gapMs) this.frames.push(dtMs);
    if (drawMs >= 0) this.draws.push(drawMs);
  }

  /** Median interval between animation callbacks, ms (0 until measured). */
  vsyncMs(): number {
    const v = this.vsync.values().sort((a, b) => a - b);
    return percentile(v, 0.5);
  }

  reset(): void {
    this.vsync.clear();
    this.frames.clear();
    this.draws.clear();
  }

  /** `expectedMs` is the interval frames should arrive at (the FPS cap, or the vsync interval when uncapped). */
  snapshot(expectedMs?: number): FrameSnapshot {
    const f = this.frames.values();
    const v = this.vsync.values().sort((a, b) => a - b);
    const d = this.draws.values().sort((a, b) => a - b);
    const vsyncMs = percentile(v, 0.5);
    const displayHz = v.length >= 20 ? snapRefreshHz(vsyncMs) : undefined;
    if (f.length === 0) return { ...EMPTY_SNAPSHOT, displayHz, vsyncMs };
    const sum = f.reduce((a, b) => a + b, 0);
    const mean = sum / f.length;
    const variance = f.reduce((a, b) => a + (b - mean) * (b - mean), 0) / f.length;
    const sorted = [...f].sort((a, b) => a - b);
    const expected = Math.max(expectedMs ?? 0, vsyncMs, 1);
    const dropped = f.filter((x) => x > expected * 1.5).length;
    const worstN = Math.max(1, Math.ceil(sorted.length * 0.01));
    const worstAvg = sorted.slice(sorted.length - worstN).reduce((a, b) => a + b, 0) / worstN;
    const dSum = d.reduce((a, b) => a + b, 0);
    return {
      frames: f.length,
      avgFps: 1000 / mean,
      lowFps: worstAvg > 0 ? 1000 / worstAvg : 0,
      avgFrameMs: mean,
      p95FrameMs: percentile(sorted, 0.95),
      jitterMs: Math.sqrt(variance),
      dropped,
      droppedPct: (dropped / f.length) * 100,
      displayHz,
      vsyncMs,
      drawAvgMs: d.length > 0 ? dSum / d.length : 0,
      drawP95Ms: percentile(d, 0.95),
    };
  }
}
