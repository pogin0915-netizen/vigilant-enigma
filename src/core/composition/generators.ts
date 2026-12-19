import { hashSeed, mulberry32 } from "../constellation/rng";
import type { Pos } from "./types";

/**
 * Generative layouts. A Recipe combines positioning RULES (circular, spiral, ...) with weights and
 * parameters. `generate` turns a recipe into normalized star positions (0..1 inside the safe area) for any
 * number of words, deterministically: the same recipe and word count always give the same arrangement.
 * Recipes are portable between songs because they never mention specific words.
 */
export type RuleId = "circular" | "radial" | "spiral" | "orbital" | "organic" | "asymmetrical" | "geometric" | "randomized" | "symmetrical" | "freeform" | "expanding" | "layered";

export const RULES: readonly RuleId[] = ["circular", "radial", "spiral", "orbital", "organic", "asymmetrical", "geometric", "randomized", "symmetrical", "freeform", "expanding", "layered"];

export interface RuleSpec {
  rule: RuleId;
  /** 0..1 */
  weight: number;
}

export type CombineMode = "blend" | "mix";

export interface Recipe {
  version: number;
  name: string;
  rules: RuleSpec[];
  /** blend: average the rules' positions by weight. mix: each word follows one rule, picked by weight. */
  mode: CombineMode;
  /** How much of the screen the arrangement fills (0.3..1). */
  spread: number;
  /** Random wobble added to each position (0..0.35). */
  jitter: number;
  /** Turn the whole arrangement, degrees. */
  rotation: number;
  /** Spiral turns. */
  turns: number;
  /** Radial arms. */
  arms: number;
  /** Orbital rings. */
  rings: number;
  /** Geometric polygon sides. */
  sides: number;
  /** Push overlapping words apart. */
  relax: boolean;
  seed: number;
}

export const RECIPE_VERSION = 1;

export const DEFAULT_RECIPE: Recipe = {
  version: RECIPE_VERSION,
  name: "My recipe",
  rules: [{ rule: "spiral", weight: 1 }],
  mode: "blend",
  spread: 0.9,
  jitter: 0.04,
  rotation: 0,
  turns: 2.2,
  arms: 5,
  rings: 3,
  sides: 5,
  relax: true,
  seed: 1,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : d);

export function sanitizeRecipe(raw: unknown): Recipe {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rules: RuleSpec[] = [];
  if (Array.isArray(r.rules)) {
    for (const x of r.rules.slice(0, RULES.length)) {
      if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        if ((RULES as readonly unknown[]).includes(o.rule) && !rules.some((q) => q.rule === o.rule)) rules.push({ rule: o.rule as RuleId, weight: num(o.weight, 0, 1, 1) });
      }
    }
  }
  if (rules.length === 0) rules.push(...DEFAULT_RECIPE.rules);
  return {
    version: RECIPE_VERSION,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 40) : DEFAULT_RECIPE.name,
    rules,
    mode: r.mode === "mix" ? "mix" : "blend",
    spread: num(r.spread, 0.3, 1, DEFAULT_RECIPE.spread),
    jitter: num(r.jitter, 0, 0.35, DEFAULT_RECIPE.jitter),
    rotation: num(r.rotation, -180, 180, 0),
    turns: num(r.turns, 0.5, 6, DEFAULT_RECIPE.turns),
    arms: Math.round(num(r.arms, 2, 8, DEFAULT_RECIPE.arms)),
    rings: Math.round(num(r.rings, 1, 6, DEFAULT_RECIPE.rings)),
    sides: Math.round(num(r.sides, 3, 8, DEFAULT_RECIPE.sides)),
    relax: r.relax !== false,
    seed: Math.round(num(r.seed, 0, 2_147_483_647, DEFAULT_RECIPE.seed)),
  };
}

export function exportRecipe(r: Recipe): string {
  return JSON.stringify({ sonoraRecipe: sanitizeRecipe(r) });
}

export type ImportRecipeResult = { ok: true; recipe: Recipe } | { ok: false; error: string };

export function importRecipe(text: string): ImportRecipeResult {
  if (text.length > 20_000) return { ok: false, error: "That text is too long to be a recipe." };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "That is not valid recipe text." };
  }
  const o = data && typeof data === "object" ? (data as Record<string, unknown>).sonoraRecipe : undefined;
  if (!o || typeof o !== "object") return { ok: false, error: "No Sonora recipe found in that text." };
  const v = (o as Record<string, unknown>).version;
  if (typeof v === "number" && v > RECIPE_VERSION) return { ok: false, error: "This recipe is from a newer version of Sonora." };
  return { ok: true, recipe: sanitizeRecipe(o) };
}

/** A fresh random combination of 2 to 3 rules, for the "Surprise me" button. Deterministic in `seed`. */
export function randomRecipe(seed: number): Recipe {
  const rng = mulberry32(seed ^ 0x2545f491);
  const pool = [...RULES];
  const count = 2 + (rng() < 0.4 ? 1 : 0);
  const rules: RuleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const k = Math.floor(rng() * pool.length);
    rules.push({ rule: pool.splice(k, 1)[0] as RuleId, weight: 0.3 + rng() * 0.7 });
  }
  return sanitizeRecipe({ ...DEFAULT_RECIPE, name: "Surprise", rules, mode: rng() < 0.5 ? "blend" : "mix", spread: 0.7 + rng() * 0.3, jitter: rng() * 0.12, rotation: Math.round(rng() * 360 - 180), turns: 1 + rng() * 3, arms: 3 + Math.floor(rng() * 4), rings: 2 + Math.floor(rng() * 3), sides: 3 + Math.floor(rng() * 5), seed });
}

type Rng = () => number;
interface Ctx {
  n: number;
  /** safe-area width / height */
  aspect: number;
  recipe: Recipe;
  rng: Rng;
}

/** Radii in normalized units so a "circle" looks round on a tall or wide screen. */
function radii(aspect: number, spread: number): { rx: number; ry: number } {
  const R = 0.5 * spread;
  return { rx: R * Math.min(1, 1 / aspect), ry: R * Math.min(1, aspect) };
}
const at = (cx: number, cy: number, rx: number, ry: number, ang: number, r: number): Pos => ({ x: cx + Math.cos(ang) * rx * r, y: cy + Math.sin(ang) * ry * r });

const RULE_FN: Record<RuleId, (i: number, c: Ctx) => Pos> = {
  circular: (i, { n, aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    return at(0.5, 0.5, rx, ry, (2 * Math.PI * i) / Math.max(1, n) - Math.PI / 2, 1);
  },
  radial: (i, { n, aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    if (i === 0) return { x: 0.5, y: 0.5 };
    const arms = recipe.arms;
    const arm = (i - 1) % arms;
    const depth = Math.floor((i - 1) / arms) + 1;
    const maxDepth = Math.max(1, Math.ceil((n - 1) / arms));
    return at(0.5, 0.5, rx, ry, (2 * Math.PI * arm) / arms - Math.PI / 2, depth / maxDepth);
  },
  spiral: (i, { n, aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    const t = n <= 1 ? 0 : i / (n - 1);
    return at(0.5, 0.5, rx, ry, recipe.turns * 2 * Math.PI * t - Math.PI / 2, t);
  },
  orbital: (i, { n, aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    if (i === 0) return { x: 0.5, y: 0.5 };
    const rings = Math.min(recipe.rings, Math.max(1, n - 1));
    const perRing = Math.ceil((n - 1) / rings);
    const ring = Math.min(rings - 1, Math.floor((i - 1) / perRing));
    const k = (i - 1) - ring * perRing;
    const inRing = Math.min(perRing, n - 1 - ring * perRing);
    return at(0.5, 0.5, rx, ry, (2 * Math.PI * k) / Math.max(1, inRing) + ring * 0.7 - Math.PI / 2, (ring + 1) / rings);
  },
  organic: (i, { n, aspect, recipe, rng }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    // sunflower (golden-angle) spread, wobbled: looks grown rather than drawn
    const r = Math.sqrt((i + 0.5) / Math.max(1, n));
    const p = at(0.5, 0.5, rx, ry, i * 2.399963, r);
    return { x: p.x + (rng() - 0.5) * 0.05, y: p.y + (rng() - 0.5) * 0.05 };
  },
  asymmetrical: (i, { aspect, recipe, rng }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    // weighted toward the left and the top, with a few outliers on the far side
    const far = rng() < 0.18;
    const ux = far ? 0.55 + rng() * 0.45 : Math.pow(rng(), 1.7) * 0.7;
    const uy = Math.pow(rng(), 1.3);
    return { x: 0.5 + (ux * 2 - 1) * rx, y: 0.5 + (uy * 2 - 1) * ry + (i % 2 === 0 ? -0.01 : 0.01) };
  },
  geometric: (i, { n, aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    const sides = recipe.sides;
    const t = (i / Math.max(1, n)) * sides;
    const s = Math.floor(t);
    const f = t - s;
    const a0 = (2 * Math.PI * s) / sides - Math.PI / 2;
    const a1 = (2 * Math.PI * (s + 1)) / sides - Math.PI / 2;
    const p0 = at(0.5, 0.5, rx, ry, a0, 1);
    const p1 = at(0.5, 0.5, rx, ry, a1, 1);
    return { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f };
  },
  randomized: (_i, { aspect, recipe, rng }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    return at(0.5, 0.5, rx, ry, rng() * Math.PI * 2, Math.sqrt(rng()));
  },
  symmetrical: (i, { n, aspect, recipe, rng, ...rest }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    // even i on the left, odd i on the right at the mirrored place; the first word sits on the axis
    if (i === 0) return { x: 0.5, y: 0.5 };
    const pair = Math.ceil(i / 2);
    const t = pair / Math.max(1, Math.ceil((n - 1) / 2));
    const y = 0.5 + (Math.sin(pair * 2.1) * 0.5 + (t - 0.5)) * ry;
    const x = 0.5 + (0.12 + 0.88 * Math.abs(Math.sin(pair * 1.3 + 0.4))) * rx * (i % 2 === 1 ? -1 : 1);
    void rest;
    void rng;
    return { x, y };
  },
  freeform: (i, { n, aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    const t = n <= 1 ? 0 : i / (n - 1);
    // a smooth Lissajous ribbon across the screen
    return { x: 0.5 + Math.sin(2 * Math.PI * (1.0 * t) + recipe.seed * 0.13) * rx, y: 0.5 + Math.sin(2 * Math.PI * (1.5 * t) + 0.8) * ry };
  },
  expanding: (i, { aspect, recipe }) => {
    const { rx, ry } = radii(aspect, recipe.spread);
    if (i === 0) return { x: 0.5, y: 0.5 };
    // concentric rings holding 6, 12, 18 ... words, growing outward
    let ring = 1;
    let start = 1;
    while (i >= start + 6 * ring) {
      start += 6 * ring;
      ring += 1;
    }
    const k = i - start;
    const rings = Math.max(1, Math.ceil(Math.sqrt(2 * (i + 1) / 6)) + 1);
    return at(0.5, 0.5, rx, ry, (2 * Math.PI * k) / (6 * ring) + ring * 0.4 - Math.PI / 2, Math.min(1, ring / rings));
  },
  layered: (i, { n, recipe }) => {
    const rows = Math.max(1, Math.round(Math.sqrt(n / 1.2)));
    const perRow = Math.ceil(n / rows);
    const row = Math.floor(i / perRow);
    const col = i - row * perRow;
    const inRow = Math.min(perRow, n - row * perRow);
    const spread = recipe.spread;
    const x = 0.5 + ((col + 0.5) / inRow - 0.5 + (row % 2 === 0 ? 0 : 0.5 / inRow)) * spread;
    const y = 0.5 + ((row + 0.5) / rows - 0.5) * spread;
    return { x, y };
  },
};

function pickRule(recipe: Recipe, rng: Rng): RuleId {
  const total = recipe.rules.reduce((a, r) => a + r.weight, 0);
  if (total <= 0) return recipe.rules[0]?.rule ?? "spiral";
  let t = rng() * total;
  for (const r of recipe.rules) {
    t -= r.weight;
    if (t <= 0) return r.rule;
  }
  return recipe.rules[recipe.rules.length - 1]?.rule ?? "spiral";
}

/**
 * Normalized star positions (0..1 in the safe area) for `n` words. `aspect` = safe-area width / height,
 * so circles come out round. Same inputs always give the same output.
 */
export function generate(recipeIn: Recipe, n: number, aspect = 0.5): Pos[] {
  const recipe = sanitizeRecipe(recipeIn);
  if (n <= 0) return [];
  const rng = mulberry32(hashSeed(`${recipe.seed}|${recipe.rules.map((r) => r.rule).join(",")}`));
  const ctx: Ctx = { n, aspect: Math.max(0.2, Math.min(5, aspect)), recipe, rng };
  const totalW = recipe.rules.reduce((a, r) => a + r.weight, 0) || 1;
  let pts: Pos[] = [];
  for (let i = 0; i < n; i++) {
    if (recipe.mode === "mix") {
      pts.push(RULE_FN[pickRule(recipe, rng)](i, ctx));
    } else {
      let x = 0;
      let y = 0;
      for (const r of recipe.rules) {
        const p = RULE_FN[r.rule](i, ctx);
        x += (p.x * r.weight) / totalW;
        y += (p.y * r.weight) / totalW;
      }
      pts.push({ x, y });
    }
  }
  // global rotation about the center
  if (recipe.rotation !== 0) {
    const a = (recipe.rotation * Math.PI) / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // rotate in pixel-like space so a rotation does not shear on a tall screen
    pts = pts.map((p) => {
      const dx = (p.x - 0.5) * ctx.aspect;
      const dy = p.y - 0.5;
      return { x: 0.5 + (dx * cos - dy * sin) / ctx.aspect, y: 0.5 + dx * sin + dy * cos };
    });
  }
  if (recipe.jitter > 0) pts = pts.map((p) => ({ x: p.x + (rng() - 0.5) * recipe.jitter, y: p.y + (rng() - 0.5) * recipe.jitter }));
  if (recipe.relax) pts = relax(pts, ctx.aspect);
  return pts.map((p) => ({ x: clamp(p.x, 0.02, 0.98), y: clamp(p.y, 0.02, 0.98) }));
}

/** Push words that are closer than a minimum distance apart. Distances use pixel-like units (x scaled by aspect). */
export function relax(points: Pos[], aspect: number, iterations = 30): Pos[] {
  const n = points.length;
  if (n < 2) return points;
  const minD = Math.min(0.2, 0.62 / Math.sqrt(n)) * Math.min(1, Math.max(aspect, 0.4) + 0.4);
  const p = points.map((q) => ({ ...q }));
  for (let it = 0; it < iterations; it++) {
    let moved = false;
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const pa = p[a] as Pos;
        const pb = p[b] as Pos;
        const dx = (pb.x - pa.x) * aspect;
        const dy = pb.y - pa.y;
        const d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        moved = true;
        // coincident points get a deterministic nudge so they can separate
        const ux = d > 1e-6 ? dx / d : Math.cos(a * 2.4 + b);
        const uy = d > 1e-6 ? dy / d : Math.sin(a * 2.4 + b);
        const push = (minD - d) / 2;
        pa.x -= (ux * push) / aspect;
        pa.y -= uy * push;
        pb.x += (ux * push) / aspect;
        pb.y += uy * push;
      }
    }
    for (const q of p) {
      q.x = clamp(q.x, 0.02, 0.98);
      q.y = clamp(q.y, 0.02, 0.98);
    }
    if (!moved) break;
  }
  return p;
}
