/**
 * Shareable constellation themes. Pure TypeScript.
 * Import never trusts its input: every field is validated and clamped, unknown fields are dropped.
 */
export const THEME_VERSION = 1;

export interface ThemeFields {
  /** Accent (lit words and connections), #rrggbb. */
  color: string;
  /** Background top color, #rrggbb. */
  bg: string;
  /** Background bottom color for a vertical gradient; equal to `bg` for a flat background. */
  bgTo: string;
  glow: number; // 0..2
  animationSpeed: number; // 0..2
  fontScale: number; // 0.6..1.6
  starfield: boolean;
  edgeGlow: boolean;
  pastFadeMs: number; // 100..3000
}

export interface Theme {
  version: number;
  name: string;
  fields: ThemeFields;
}

export const THEME_DEFAULTS: ThemeFields = {
  color: "#e6d3a3",
  bg: "#000000",
  bgTo: "#000000",
  glow: 1,
  animationSpeed: 1,
  fontScale: 1,
  starfield: false,
  edgeGlow: true,
  pastFadeMs: 700,
};

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function hex(v: unknown, fallback: string): string {
  return typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : fallback;
}
function num(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

/** Validate an arbitrary object into theme fields. Missing or invalid values fall back to `base`. */
export function sanitizeFields(raw: unknown, base: ThemeFields = THEME_DEFAULTS): ThemeFields {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bg = hex(r.bg, base.bg);
  return {
    color: hex(r.color, base.color),
    bg,
    bgTo: hex(r.bgTo, r.bg === undefined ? base.bgTo : bg),
    glow: num(r.glow, 0, 2, base.glow),
    animationSpeed: num(r.animationSpeed, 0, 2, base.animationSpeed),
    fontScale: num(r.fontScale, 0.6, 1.6, base.fontScale),
    starfield: bool(r.starfield, base.starfield),
    edgeGlow: bool(r.edgeGlow, base.edgeGlow),
    pastFadeMs: Math.round(num(r.pastFadeMs, 100, 3000, base.pastFadeMs)),
  };
}

export function exportTheme(name: string, fields: ThemeFields): string {
  const theme: Theme = { version: THEME_VERSION, name: name.trim().slice(0, 40) || "My theme", fields: sanitizeFields(fields) };
  return JSON.stringify({ sonoraTheme: theme });
}

export type ImportResult = { ok: true; theme: Theme } | { ok: false; error: string };

export function importTheme(text: string): ImportResult {
  if (text.length > 20_000) return { ok: false, error: "That text is too long to be a theme." };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That is not valid theme text." };
  }
  const t = data && typeof data === "object" ? (data as Record<string, unknown>).sonoraTheme : undefined;
  if (!t || typeof t !== "object") return { ok: false, error: "No Sonora theme found in that text." };
  const o = t as Record<string, unknown>;
  if (typeof o.version === "number" && o.version > THEME_VERSION) return { ok: false, error: "This theme is from a newer version of Sonora." };
  const name = typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 40) : "Imported theme";
  return { ok: true, theme: { version: THEME_VERSION, name, fields: sanitizeFields(o.fields) } };
}
