export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

export const DEFAULT_WINDOW: WindowState = { width: 1280, height: 800, maximized: false };
const MIN_W = 800;
const MIN_H = 560;

/** True when at least a 120x60 piece of the window's top area is on one of the screens, so it can be grabbed and moved. */
export function isReachable(r: Rect, displays: readonly Rect[]): boolean {
  return displays.some((d) => {
    const w = Math.min(r.x + r.width, d.x + d.width) - Math.max(r.x, d.x);
    const top = Math.max(r.y, d.y);
    const h = Math.min(r.y + 80, d.y + d.height) - top;
    return w >= 120 && h >= 60;
  });
}

/** Turns whatever was saved into a safe window state: sane size, and a position only if it is still on a screen. */
export function sanitizeWindowState(raw: unknown, displays: readonly Rect[]): WindowState {
  if (!raw || typeof raw !== "object") return DEFAULT_WINDOW;
  const r = raw as Record<string, unknown>;
  const width = Number(r.width);
  const height = Number(r.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < MIN_W || height < MIN_H || width > 20000 || height > 20000) return DEFAULT_WINDOW;
  const state: WindowState = { width: Math.round(width), height: Math.round(height), maximized: r.maximized === true };
  const x = Number(r.x);
  const y = Number(r.y);
  if (typeof r.x === "number" && typeof r.y === "number" && Number.isFinite(x) && Number.isFinite(y) && isReachable({ x, y, width, height }, displays)) {
    state.x = Math.round(x);
    state.y = Math.round(y);
  }
  return state;
}
