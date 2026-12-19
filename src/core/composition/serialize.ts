import { COMPOSITION_VERSION, DEFAULT_GRID, DEFAULT_VIEW, LIMITS, emptyComposition, type Composition, type ExtraNode, type NodeXform } from "./types";

/**
 * Export/import of compositions as portable text. Import never trusts its input: every field is validated,
 * clamped, size-limited, and unknown fields are dropped (including `__proto__`-style keys).
 */
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const SAFE_ID = /^[A-Za-z0-9_.:#|-]{1,80}$/;
const str = (v: unknown, max: number, d: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : d);

function sanitizeNode(raw: unknown): NodeXform | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const out: NodeXform = {
    scale: isNum(r.scale) ? clamp(r.scale, LIMITS.scaleMin, LIMITS.scaleMax) : 1,
    rotation: isNum(r.rotation) ? clamp(r.rotation, -180, 180) : 0,
    locked: r.locked === true,
    hidden: r.hidden === true,
  };
  if (isNum(r.x) && isNum(r.y)) {
    out.x = clamp(r.x, LIMITS.posMin, LIMITS.posMax);
    out.y = clamp(r.y, LIMITS.posMin, LIMITS.posMax);
  }
  if (typeof r.groupId === "string" && SAFE_ID.test(r.groupId)) out.groupId = r.groupId;
  return out;
}

function sanitizeExtra(id: string, raw: unknown): ExtraNode | undefined {
  if (!raw || typeof raw !== "object" || !SAFE_ID.test(id)) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.text !== "string" || !r.text.trim() || !isNum(r.x) || !isNum(r.y)) return undefined;
  const e: ExtraNode = {
    id,
    text: r.text.slice(0, LIMITS.maxText),
    x: clamp(r.x, LIMITS.posMin, LIMITS.posMax),
    y: clamp(r.y, LIMITS.posMin, LIMITS.posMax),
    scale: isNum(r.scale) ? clamp(r.scale, LIMITS.scaleMin, LIMITS.scaleMax) : 1,
    rotation: isNum(r.rotation) ? clamp(r.rotation, -180, 180) : 0,
    scene: isNum(r.scene) ? Math.max(0, Math.min(100_000, Math.round(r.scene))) : 0,
    locked: r.locked === true,
  };
  if (typeof r.groupId === "string" && SAFE_ID.test(r.groupId)) e.groupId = r.groupId;
  return e;
}

function sanitizeLinks(raw: unknown): { a: string; b: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { a: string; b: string }[] = [];
  for (const l of raw.slice(0, LIMITS.maxLinks)) {
    if (l && typeof l === "object") {
      const { a, b } = l as Record<string, unknown>;
      if (typeof a === "string" && typeof b === "string" && SAFE_ID.test(a) && SAFE_ID.test(b) && a !== b) out.push({ a, b });
    }
  }
  return out;
}

export function sanitizeComposition(raw: unknown): Composition {
  const base = emptyComposition();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const nodes: Composition["nodes"] = Object.create(null) as Composition["nodes"];
  if (r.nodes && typeof r.nodes === "object") {
    for (const [id, v] of Object.entries(r.nodes as Record<string, unknown>).slice(0, LIMITS.maxNodes)) {
      if (!SAFE_ID.test(id)) continue;
      const n = sanitizeNode(v);
      if (n) nodes[id] = n;
    }
  }
  const extras: Composition["extras"] = Object.create(null) as Composition["extras"];
  if (r.extras && typeof r.extras === "object") {
    for (const [id, v] of Object.entries(r.extras as Record<string, unknown>).slice(0, LIMITS.maxExtras)) {
      const e = sanitizeExtra(id, v);
      if (e) extras[id] = e;
    }
  }
  const view = (r.view && typeof r.view === "object" ? r.view : {}) as Record<string, unknown>;
  const grid = (r.grid && typeof r.grid === "object" ? r.grid : {}) as Record<string, unknown>;
  return {
    version: COMPOSITION_VERSION,
    name: str(r.name, 40, base.name),
    nodes: { ...nodes },
    extras: { ...extras },
    add: sanitizeLinks(r.add),
    remove: sanitizeLinks(r.remove),
    view: {
      zoom: isNum(view.zoom) ? clamp(view.zoom, LIMITS.zoomMin, LIMITS.zoomMax) : DEFAULT_VIEW.zoom,
      panX: isNum(view.panX) ? clamp(view.panX, -1.5, 1.5) : 0,
      panY: isNum(view.panY) ? clamp(view.panY, -1.5, 1.5) : 0,
    },
    grid: {
      enabled: grid.enabled === true,
      snap: grid.snap === true,
      size: isNum(grid.size) ? clamp(grid.size, 0.02, 0.25) : DEFAULT_GRID.size,
    },
  };
}

export function exportComposition(c: Composition): string {
  return JSON.stringify({ sonoraComposition: sanitizeComposition(c) });
}

export type ImportCompositionResult = { ok: true; composition: Composition } | { ok: false; error: string };

export function importComposition(text: string): ImportCompositionResult {
  if (text.length > 400_000) return { ok: false, error: "That text is too long to be a layout." };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That is not valid layout text." };
  }
  const o = data && typeof data === "object" ? (data as Record<string, unknown>).sonoraComposition : undefined;
  if (!o || typeof o !== "object") return { ok: false, error: "No Sonora layout found in that text." };
  const v = (o as Record<string, unknown>).version;
  if (isNum(v) && v > COMPOSITION_VERSION) return { ok: false, error: "This layout is from a newer version of Sonora." };
  return { ok: true, composition: sanitizeComposition(o) };
}
