/**
 * Border light: a line of light that runs around the edge of the screen (a head with a fading tail, over a faint
 * ring). Pure geometry and timing, no drawing, so it is testable.
 *
 * "Beat" here means the lyrics' word onsets. Sonora does not analyse the audio (no microphone or FFT access, and
 * Spotify audio must not drive visuals), so the light reacts to when words are sung, never to the sound itself.
 *
 * Motion model: the head position is a pure function of (clock time, playback position), so scrubbing, pausing and
 * seeking stay consistent and nothing has to be integrated frame to frame:
 *   phase = time * speed / LAP_SECONDS  +  jump * (words started so far + ease(age of the latest word))
 * i.e. it drifts steadily and steps forward a little each time a word starts.
 */

export interface BorderSettings {
  /** How strongly the light reacts to word onsets (brightness, thickness, tail length). 0 = steady line. */
  intensity: number;
  /** Tail length as a share of the whole border. */
  tail: number;
  /** How far the head steps forward on each word, as a share of the whole border. */
  jump: number;
  /** Multiplier on the steady drift speed. 0 = no drift. */
  speed: number;
  /** Line thickness in dp at the head. */
  width: number;
}

export const DEFAULT_BORDER: BorderSettings = { intensity: 0.7, tail: 0.28, jump: 0.04, speed: 1, width: 3 };

const RANGES: { [K in keyof BorderSettings]: readonly [number, number] } = {
  intensity: [0, 1],
  tail: [0.05, 1],
  jump: [0, 0.2],
  speed: [0, 3],
  width: [1, 8],
};

/** Clamp every field into its range; anything not a finite number falls back to the default. */
export function clampBorder(raw: Partial<Record<keyof BorderSettings, unknown>> | undefined): BorderSettings {
  const out = { ...DEFAULT_BORDER };
  if (!raw) return out;
  for (const k of Object.keys(RANGES) as (keyof BorderSettings)[]) {
    const v = raw[k];
    const [lo, hi] = RANGES[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.min(hi, Math.max(lo, v));
  }
  return out;
}

export const BORDER_RANGES = RANGES;

/** Seconds for one full lap at speed 1 with no word steps. */
export const LAP_SECONDS = 9;
/** How long a word's forward step takes to settle, ms. */
export const STEP_MS = 320;

export interface BorderGeom {
  w: number;
  h: number;
  inset: number;
  radius: number;
  /** Straight run of the top/bottom edges and of the left/right edges. */
  sw: number;
  sh: number;
  arc: number;
  perimeter: number;
}

/** A rounded rectangle inset from the canvas edge. The path runs clockwise from the start of the top edge. */
export function makeBorderGeom(w: number, h: number, inset: number, radius: number): BorderGeom {
  const iw = Math.max(2, w - inset * 2);
  const ih = Math.max(2, h - inset * 2);
  const r = Math.max(0, Math.min(radius, iw / 2, ih / 2));
  const sw = iw - 2 * r;
  const sh = ih - 2 * r;
  const arc = (Math.PI / 2) * r;
  return { w, h, inset, radius: r, sw, sh, arc, perimeter: 2 * sw + 2 * sh + 4 * arc };
}

/** Point at distance `d` (any real number; wraps) along the border. Writes into `out` to avoid allocating per frame. */
export function pointAt(g: BorderGeom, d: number, out: { x: number; y: number }): void {
  let s = d % g.perimeter;
  if (s < 0) s += g.perimeter;
  const { inset, radius: r, sw, sh, arc, w, h } = g;
  const l = inset;
  const t = inset;
  const rt = w - inset;
  const b = h - inset;
  // top edge, left to right
  if (s < sw) return void ((out.x = l + r + s), (out.y = t));
  s -= sw;
  if (s < arc) return arcPoint(out, rt - r, t + r, r, -Math.PI / 2, s / (r || 1));
  s -= arc;
  // right edge, top to bottom
  if (s < sh) return void ((out.x = rt), (out.y = t + r + s));
  s -= sh;
  if (s < arc) return arcPoint(out, rt - r, b - r, r, 0, s / (r || 1));
  s -= arc;
  // bottom edge, right to left
  if (s < sw) return void ((out.x = rt - r - s), (out.y = b));
  s -= sw;
  if (s < arc) return arcPoint(out, l + r, b - r, r, Math.PI / 2, s / (r || 1));
  s -= arc;
  // left edge, bottom to top
  if (s < sh) return void ((out.x = l), (out.y = b - r - s));
  s -= sh;
  arcPoint(out, l + r, t + r, r, Math.PI, s / (r || 1));
}

function arcPoint(out: { x: number; y: number }, cx: number, cy: number, r: number, a0: number, da: number): void {
  const a = a0 + da;
  out.x = cx + Math.cos(a) * r;
  out.y = cy + Math.sin(a) * r;
}

/** Number of words that have started by `posMs` and how long ago the latest one started (ms; Infinity if none). */
export function onsetsSoFar(starts: readonly number[], posMs: number): { count: number; ageMs: number } {
  let lo = 0;
  let hi = starts.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((starts[mid] as number) <= posMs) {
      last = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return last < 0 ? { count: 0, ageMs: Infinity } : { count: last + 1, ageMs: posMs - (starts[last] as number) };
}

const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/** Head position as a fraction of the border, in [0, 1). `timeSec` is any steadily increasing clock (not playback time). */
export function headPhase(starts: readonly number[], posMs: number, timeSec: number, s: BorderSettings): number {
  const drift = (timeSec * s.speed) / LAP_SECONDS;
  const { count, ageMs } = onsetsSoFar(starts, posMs);
  // Words before the latest are fully settled; the latest eases in. Fractional part only, so the sum stays small.
  const steps = count === 0 ? 0 : count - 1 + (Number.isFinite(ageMs) ? easeOut(ageMs / STEP_MS) : 1);
  const p = (drift + s.jump * steps) % 1;
  return p < 0 ? p + 1 : p;
}

export interface BorderLook {
  /** Head brightness 0..1. */
  headAlpha: number;
  /** Line thickness at the head, dp. */
  width: number;
  /** Tail length in px. */
  tailPx: number;
  /** Faint base ring brightness 0..1. */
  ringAlpha: number;
}

/** How the line looks right now, from the onset pulse (0..1, see `onsetEnergy`). */
export function borderLook(g: BorderGeom, s: BorderSettings, pulse: number): BorderLook {
  const k = Math.min(1, Math.max(0, pulse)) * s.intensity;
  return {
    headAlpha: Math.min(1, 0.6 + 0.4 * k),
    width: s.width * (1 + 0.7 * k),
    tailPx: Math.min(g.perimeter * 0.98, g.perimeter * s.tail * (1 + 0.5 * k)),
    ringAlpha: 0.1 + 0.16 * k,
  };
}

/** Number of tail segments for a tail of `tailPx` at a given step, never more than `cap`. */
export function tailSegments(tailPx: number, stepPx: number, cap: number): number {
  return Math.max(2, Math.min(cap, Math.ceil(tailPx / Math.max(1, stepPx))));
}

/** Tail brightness at segment `j` of `n` (0 = head). Fades smoothly to nothing at the far end. */
export function tailAlpha(j: number, n: number, headAlpha: number): number {
  const u = 1 - j / n;
  return headAlpha * u * u * (0.35 + 0.65 * u);
}
