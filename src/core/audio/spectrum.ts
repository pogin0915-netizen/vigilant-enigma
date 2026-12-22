/**
 * Helpers that turn the real frequency data from the player's analyser into what the visualizer draws. The numbers come from
 * the audio actually playing; nothing here generates motion on its own.
 */

/** Spread `bins` (0..255 magnitudes, lowest frequency first) over `count` bars on a logarithmic frequency scale. */
export function toBars(bins: ArrayLike<number>, count: number, sampleRate: number, fftSize: number, minHz = 40, maxHz = 16000): number[] {
  const out = new Array<number>(count).fill(0);
  if (bins.length === 0 || count <= 0) return out;
  const hzPerBin = sampleRate / fftSize;
  const top = Math.min(maxHz, sampleRate / 2);
  const ratio = top / minHz;
  for (let i = 0; i < count; i++) {
    const lo = minHz * ratio ** (i / count);
    const hi = minHz * ratio ** ((i + 1) / count);
    let a = Math.floor(lo / hzPerBin);
    let b = Math.max(a + 1, Math.ceil(hi / hzPerBin));
    a = Math.max(0, Math.min(bins.length - 1, a));
    b = Math.max(a + 1, Math.min(bins.length, b));
    let peak = 0;
    for (let k = a; k < b; k++) peak = Math.max(peak, bins[k] ?? 0);
    out[i] = peak / 255;
  }
  return out;
}

/** Fast rise, slow fall, so bars do not flicker. `fall` is the fraction kept per frame when dropping. */
export function smooth(prev: number[], next: readonly number[], fall = 0.82): number[] {
  return next.map((v, i) => {
    const p = prev[i] ?? 0;
    return v >= p ? v : p * fall + v * (1 - fall);
  });
}

/** Average level of the lowest bars, 0..1, used to make the ambient glow follow the bass. */
export function bassLevel(bars: readonly number[]): number {
  const n = Math.max(1, Math.floor(bars.length / 6));
  let s = 0;
  for (let i = 0; i < n; i++) s += bars[i] ?? 0;
  return s / n;
}

/** A silent signal reads as 0 on every bin; used to tell "no data yet" from "quiet music". */
export const isSilent = (bins: ArrayLike<number>): boolean => {
  for (let i = 0; i < bins.length; i++) if ((bins[i] ?? 0) > 0) return false;
  return true;
};
