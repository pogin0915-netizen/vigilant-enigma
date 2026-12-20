import { hashSeed, mulberry32 } from "../constellation/rng";

/**
 * "3D-inspired" motion for the 2D constellation. Nothing here is real 3D: each word gets a stable depth
 * (-1 far .. +1 near) and a slow camera sway shifts near words more than far ones (parallax), near words
 * are a little bigger and brighter, far words a little smaller and dimmer. All functions are pure and
 * deterministic: the same inputs always give the same result, so the motion never depends on frame rate.
 */
export type MotionMode = "flat" | "depth";

export interface MotionSettings {
  mode: MotionMode;
  /** How strong the depth effect is, 0..1. */
  intensity: number;
  /** Size of the pop a word makes when it is sung, 1 (none) .. 3 (the Growth layout reserves room for 3). */
  popSize: number;
  /** Ambient floating specks, 0..60. */
  particles: number;
}

export const DEFAULT_MOTION: MotionSettings = { mode: "flat", intensity: 0.6, popSize: 3, particles: 0 };

const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function sanitizeMotion(raw: unknown): MotionSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    mode: r.mode === "depth" ? "depth" : "flat",
    intensity: num(r.intensity, 0, 1, DEFAULT_MOTION.intensity),
    popSize: num(r.popSize, 1, 3, DEFAULT_MOTION.popSize),
    particles: Math.round(num(r.particles, 0, 60, DEFAULT_MOTION.particles)),
  };
}

/** A stable depth for a word, -1 (far) .. 1 (near). Words later in a phrase are nudged slightly nearer. */
export function depthOf(id: string, seed: number): number {
  const rng = mulberry32(hashSeed(`${seed}|${id}`));
  return rng() * 2 - 1;
}

export interface DepthXform {
  /** Shift as a fraction of the safe-area size. */
  dx: number;
  dy: number;
  /** Multiplier for size. */
  scale: number;
  /** Multiplier for opacity. */
  alpha: number;
}

/**
 * Where a word of depth `z` is at time `tSec`. `speed` scales the sway (0 freezes it, e.g. for reduced motion);
 * the static size/brightness difference between near and far words stays.
 */
export function depthTransform(z: number, tSec: number, m: MotionSettings, speed: number, out: DepthXform = { dx: 0, dy: 0, scale: 1, alpha: 1 }): DepthXform {
  if (m.mode !== "depth" || m.intensity <= 0) {
    out.dx = 0;
    out.dy = 0;
    out.scale = 1;
    out.alpha = 1;
    return out;
  }
  const k = m.intensity;
  const sx = speed > 0 ? Math.sin(tSec * 0.35 * speed) * 0.7 + Math.sin(tSec * 0.13 * speed + 2) * 0.3 : 0;
  const sy = speed > 0 ? Math.sin(tSec * 0.23 * speed + 1.3) * 0.5 : 0;
  out.dx = sx * z * 0.07 * k;
  out.dy = sy * z * 0.045 * k;
  out.scale = 1 + 0.22 * k * z;
  out.alpha = 1 - 0.4 * k * Math.max(0, -z);
  return out;
}

export interface Speck {
  /** Fractions of the screen, 0..1. */
  x: number;
  y: number;
  r: number;
  a: number;
}

/**
 * Floating speck `i`: a slow closed loop around its own home, so no per-speck state is kept between frames.
 * `speed` 0 holds every speck still.
 */
export function speckAt(i: number, tSec: number, seed: number, speed: number, out: Speck = { x: 0, y: 0, r: 0, a: 0 }): Speck {
  const rng = mulberry32(hashSeed(`${seed}|speck|${i}`));
  const hx = rng();
  const hy = rng();
  const amp = 0.02 + rng() * 0.05;
  const rate = 0.12 + rng() * 0.3;
  const phase = rng() * Math.PI * 2;
  const tw = rng();
  const t = tSec * speed;
  out.x = hx + Math.sin(t * rate + phase) * amp;
  out.y = hy + Math.cos(t * rate * 0.8 + phase) * amp;
  out.r = 0.6 + tw * 1.4;
  out.a = 0.1 + 0.25 * (0.5 + 0.5 * Math.sin(t * rate * 2 + phase * 1.7)) * (0.4 + tw * 0.6);
  return out;
}

/** A spark thrown from a word that is being sung: position relative to the star, in star radii, and its opacity. */
export function sparkAt(i: number, ageMs: number, seed: number): { dx: number; dy: number; a: number } {
  const rng = mulberry32(hashSeed(`${seed}|spark|${i}`));
  const ang = rng() * Math.PI * 2;
  const speed = 0.8 + rng() * 1.6;
  const life = 500 + rng() * 500;
  const t = ageMs / life;
  if (t < 0 || t > 1) return { dx: 0, dy: 0, a: 0 };
  const r = 1.4 + speed * t * 2.2;
  return { dx: Math.cos(ang) * r, dy: Math.sin(ang) * r, a: (1 - t) * (1 - t) };
}
