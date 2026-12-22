/**
 * Equalizer model. Five bands and a stereo balance, applied by the player's Web Audio chain for files on this PC (Deezer
 * previews and other sources cannot pass through it, and the screen says so). Presets are fixed lists of gains; custom
 * presets are saved by the person.
 */
export const EQ_BANDS_HZ = [60, 230, 910, 3600, 14000] as const;
export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

export interface EqSettings {
  enabled: boolean;
  /** One gain per band, in decibels. */
  gains: number[];
  /** -1 = all left, 0 = centre, 1 = all right. */
  balance: number;
  presetId: string;
}

export interface EqPreset {
  id: string;
  name: string;
  gains: number[];
}

export const EQ_PRESETS: readonly EqPreset[] = [
  { id: "flat", name: "Flat", gains: [0, 0, 0, 0, 0] },
  { id: "bass", name: "Bass", gains: [6, 4, 0, -1, 0] },
  { id: "vocal", name: "Vocal", gains: [-2, -1, 3, 4, 1] },
  { id: "acoustic", name: "Acoustic", gains: [3, 2, 1, 2, 3] },
  { id: "electronic", name: "Electronic", gains: [5, 3, -1, 2, 5] },
];

export const DEFAULT_EQ: EqSettings = { enabled: false, gains: [0, 0, 0, 0, 0], balance: 0, presetId: "flat" };

const clampGain = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(v * 2) / 2)) : 0);

export function sanitizeEq(raw: unknown): EqSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const gains = Array.isArray(r.gains) && r.gains.length === EQ_BANDS_HZ.length ? r.gains.map(clampGain) : [...DEFAULT_EQ.gains];
  return {
    enabled: r.enabled === true,
    gains,
    balance: typeof r.balance === "number" && Number.isFinite(r.balance) ? Math.max(-1, Math.min(1, Math.round(r.balance * 20) / 20)) : 0,
    presetId: typeof r.presetId === "string" ? r.presetId.slice(0, 40) : "custom",
  };
}

export interface CustomPreset extends EqPreset {
  custom: true;
}

export function sanitizeCustomPresets(raw: unknown): CustomPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomPreset[] = [];
  for (const p of raw.slice(0, 30)) {
    const r = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.replace(/\s+/g, " ").trim().slice(0, 30) : "";
    if (!name || !Array.isArray(r.gains) || r.gains.length !== EQ_BANDS_HZ.length) continue;
    out.push({ id: `custom-${out.length + 1}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 20)}`, name, gains: r.gains.map(clampGain), custom: true });
  }
  return out;
}

/** The preset whose gains match exactly, or "custom". */
export function matchPreset(gains: readonly number[], presets: readonly EqPreset[] = EQ_PRESETS): string {
  return presets.find((p) => p.gains.every((g, i) => g === gains[i]))?.id ?? "custom";
}
