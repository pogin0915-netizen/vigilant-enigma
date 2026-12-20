import { describe, expect, it } from "vitest";
import { canRedo, canUndo, commit, newHistory, redo, undo } from "../src/core/composition/history";
import { alignNodes, applyLinks, clampView, copyNodes, distributeNodes, duplicateNodes, expandSelection, getXform, group, guidesFor, link, moveBy, panBy, pasteClip, pinnedPositions, removeNodes, resetAll, resetNodes, restoreNodes, rotateBy, scaleBy, screenToWorld, setGrid, setLocked, snapPoint, ungroup, unlink, worldToScreen, zoomAt } from "../src/core/composition/ops";
import { exportComposition, importComposition, sanitizeComposition } from "../src/core/composition/serialize";
import { emptyComposition, LIMITS } from "../src/core/composition/types";
import { DEFAULT_RECIPE, exportRecipe, generate, importRecipe, randomRecipe, relax, RULES, sanitizeRecipe, type Recipe, type RuleId } from "../src/core/composition/generators";

const pos = { a: { x: 0.2, y: 0.2 }, b: { x: 0.5, y: 0.4 }, c: { x: 0.8, y: 0.7 }, d: { x: 0.3, y: 0.9 } };

describe("moving", () => {
  it("pins moved nodes at their new position without touching the original", () => {
    const c0 = emptyComposition();
    const c1 = moveBy(c0, ["a"], { x: 0.1, y: -0.05 }, pos);
    expect(c1.nodes.a).toMatchObject({ x: 0.30000000000000004, y: 0.15000000000000002 });
    expect(c0.nodes.a).toBeUndefined();
    expect(pinnedPositions(c1).a).toBeDefined();
  });
  it("locked nodes do not move", () => {
    const c = setLocked(emptyComposition(), ["a"], true);
    expect(moveBy(c, ["a"], { x: 0.1, y: 0.1 }, pos)).toBe(c);
  });
  it("moving one member of a group moves the whole group by the same amount", () => {
    const c = group(emptyComposition(), ["a", "b"], "g1");
    const m = moveBy(c, ["a"], { x: 0.1, y: 0 }, pos);
    expect(m.nodes.a?.x).toBeCloseTo(0.3, 6);
    expect(m.nodes.b?.x).toBeCloseTo(0.6, 6);
    expect(expandSelection(c, ["b"]).sort()).toEqual(["a", "b"]);
    const u = ungroup(c, ["a"]);
    expect(expandSelection(u, ["a"])).toEqual(["a"]);
  });
  it("clamps positions to the allowed range", () => {
    const m = moveBy(emptyComposition(), ["a"], { x: 50, y: -50 }, pos);
    expect(m.nodes.a?.x).toBe(LIMITS.posMax);
    expect(m.nodes.a?.y).toBe(LIMITS.posMin);
  });
});

describe("grid snapping", () => {
  it("snaps to the grid only when enabled", () => {
    const g = { enabled: true, snap: true, size: 0.1 };
    expect(snapPoint({ x: 0.33, y: 0.58 }, g)).toEqual({ x: expect.closeTo(0.3, 6), y: expect.closeTo(0.6, 6) });
    expect(snapPoint({ x: 0.33, y: 0.58 }, { ...g, snap: false })).toEqual({ x: 0.33, y: 0.58 });
  });
  it("moveBy lands the anchor on a grid point and keeps the others' offsets", () => {
    const c = setGrid(emptyComposition(), { snap: true, size: 0.1 });
    const m = moveBy(c, ["a", "b"], { x: 0.07, y: 0.03 }, pos);
    expect(m.nodes.a?.x).toBeCloseTo(0.3, 6);
    expect(m.nodes.a?.y).toBeCloseTo(0.2, 6);
    expect((m.nodes.b?.x ?? 0) - (m.nodes.a?.x ?? 0)).toBeCloseTo(0.3, 6);
  });
  it("grid size is clamped", () => {
    expect(setGrid(emptyComposition(), { size: 5 }).grid.size).toBe(0.25);
    expect(setGrid(emptyComposition(), { size: 0 }).grid.size).toBe(0.02);
  });
});

describe("scale and rotate", () => {
  it("scale multiplies and is clamped; rotation wraps into -180..180", () => {
    let c = scaleBy(emptyComposition(), ["a"], 2);
    expect(getXform(c, "a").scale).toBe(2);
    c = scaleBy(c, ["a"], 10);
    expect(getXform(c, "a").scale).toBe(LIMITS.scaleMax);
    c = scaleBy(c, ["a"], 0.001);
    expect(getXform(c, "a").scale).toBe(LIMITS.scaleMin);
    c = rotateBy(emptyComposition(), ["a"], 270);
    expect(getXform(c, "a").rotation).toBe(-90);
    c = rotateBy(c, ["a"], -100);
    expect(getXform(c, "a").rotation).toBe(170);
  });
  it("locked nodes ignore scale and rotation", () => {
    const c = setLocked(emptyComposition(), ["a"], true);
    expect(getXform(scaleBy(c, ["a"], 2), "a").scale).toBe(1);
    expect(getXform(rotateBy(c, ["a"], 45), "a").rotation).toBe(0);
  });
});

describe("align and distribute", () => {
  it("aligns to the common edge or center", () => {
    const l = alignNodes(emptyComposition(), ["a", "b", "c"], "left", pos);
    expect([l.nodes.a?.x, l.nodes.b?.x, l.nodes.c?.x]).toEqual([0.2, 0.2, 0.2]);
    const m = alignNodes(emptyComposition(), ["a", "c"], "middleV", pos);
    expect(m.nodes.a?.y).toBeCloseTo(0.45, 6);
    expect(alignNodes(emptyComposition(), ["a"], "left", pos).nodes.a).toBeUndefined(); // needs two
  });
  it("distributes evenly between the outermost nodes", () => {
    const d = distributeNodes(emptyComposition(), ["a", "b", "c"], "h", pos);
    expect(d.nodes.b?.x).toBeCloseTo(0.5, 6);
    const odd = distributeNodes(emptyComposition(), ["a", "b", "c"], "h", { ...pos, b: { x: 0.25, y: 0.4 } });
    expect(odd.nodes.b?.x).toBeCloseTo(0.5, 6);
  });
});

describe("guides", () => {
  it("reports lines where the moving node lines up with others or the center", () => {
    const g = guidesFor({ m: { x: 0.205, y: 0.6 } }, { a: pos.a, b: pos.b });
    expect(g.xs).toContain(0.2);
    expect(g.snapDx).toBeCloseTo(-0.005, 6);
    expect(guidesFor({ m: { x: 0.9, y: 0.95 } }, pos).xs).toEqual([]);
    expect(guidesFor({ m: { x: 0.499, y: 0.1 } }, {}).xs).toContain(0.5);
  });
});

describe("duplicate, copy, paste, delete, reset", () => {
  const texts = { a: "hello", b: "world" };
  it("duplicate creates new extra nodes with the same text, selected by id", () => {
    const { comp, ids } = duplicateNodes(emptyComposition(), ["a", "b"], pos, texts, 3);
    expect(ids).toHaveLength(2);
    expect(ids.map((i) => comp.extras[i]?.text)).toEqual(["hello", "world"]);
    expect(comp.extras[ids[0] as string]?.scene).toBe(3);
    // relative placement is kept
    expect((comp.extras[ids[1] as string]?.x ?? 0) - (comp.extras[ids[0] as string]?.x ?? 0)).toBeCloseTo(0.3, 6);
  });
  it("copy and paste at a chosen place", () => {
    const clip = copyNodes(emptyComposition(), ["a"], pos, texts);
    const { comp, ids } = pasteClip(emptyComposition(), clip, { x: 0.6, y: 0.6 }, 0);
    expect(comp.extras[ids[0] as string]).toMatchObject({ x: 0.6, y: 0.6, text: "hello" });
  });
  it("removing hides lyric words (reversible) and deletes extras with their links", () => {
    const { comp, ids } = duplicateNodes(emptyComposition(), ["a"], pos, texts, 0);
    const extraId = ids[0] as string;
    let c = link(comp, extraId, "b");
    c = removeNodes(c, [extraId, "b"]);
    expect(c.extras[extraId]).toBeUndefined();
    expect(c.nodes.b?.hidden).toBe(true);
    expect(c.add).toHaveLength(0);
    expect(restoreNodes(c, ["b"]).nodes.b?.hidden).toBe(false);
  });
  it("reset one node and reset everything", () => {
    let c = moveBy(emptyComposition(), ["a", "b"], { x: 0.1, y: 0 }, pos);
    c = resetNodes(c, ["a"]);
    expect(c.nodes.a).toBeUndefined();
    expect(c.nodes.b).toBeDefined();
    c = setGrid(link(c, "a", "b"), { snap: true });
    const r = resetAll({ ...c, name: "Keep me" });
    expect(r.nodes).toEqual({});
    expect(r.add).toEqual([]);
    expect(r.name).toBe("Keep me");
    expect(r.grid.snap).toBe(true);
  });
  it("respects the extras limit", () => {
    let c = emptyComposition();
    const clip = { items: Array.from({ length: LIMITS.maxExtras + 20 }, () => ({ text: "x", dx: 0, dy: 0, scale: 1, rotation: 0 })) };
    c = pasteClip(c, clip, { x: 0.5, y: 0.5 }, 0).comp;
    expect(Object.keys(c.extras)).toHaveLength(LIMITS.maxExtras);
  });
});

describe("links", () => {
  const edges = [
    { id: "e1", from: "a", to: "b", kind: "sequential" as const },
    { id: "e2", from: "b", to: "c", kind: "sequential" as const },
  ];
  const ids = new Set(["a", "b", "c"]);
  it("adds and removes connections, in either direction", () => {
    let c = link(emptyComposition(), "a", "c");
    expect(applyLinks(edges, c, ids).map((e) => e.kind)).toEqual(["sequential", "sequential", "custom"]);
    c = unlink(c, "c", "a");
    expect(applyLinks(edges, c, ids)).toHaveLength(2);
    c = unlink(c, "b", "a"); // an automatic edge: recorded as removed
    expect(applyLinks(edges, c, ids).map((e) => e.id)).toEqual(["e2"]);
    c = link(c, "a", "b"); // linking again restores it
    expect(applyLinks(edges, c, ids)).toHaveLength(2);
  });
  it("ignores links to nodes that are not in the phrase and self links", () => {
    expect(applyLinks(edges, link(emptyComposition(), "a", "zzz"), ids)).toHaveLength(2);
    expect(link(emptyComposition(), "a", "a").add).toHaveLength(0);
  });
});

describe("camera", () => {
  it("zooming keeps the point under the fingers fixed", () => {
    const v0 = { zoom: 1, panX: 0.1, panY: -0.05 };
    const focus = { x: 0.3, y: 0.7 };
    const world = screenToWorld(focus, v0);
    const v1 = zoomAt(v0, 1.8, focus.x, focus.y);
    const back = worldToScreen(world, v1);
    expect(back.x).toBeCloseTo(focus.x, 6);
    expect(back.y).toBeCloseTo(focus.y, 6);
    expect(v1.zoom).toBeCloseTo(1.8, 6);
  });
  it("clamps zoom and pan; pan moves the view", () => {
    expect(zoomAt({ zoom: 1, panX: 0, panY: 0 }, 99, 0.5, 0.5).zoom).toBe(LIMITS.zoomMax);
    expect(zoomAt({ zoom: 1, panX: 0, panY: 0 }, 0.001, 0.5, 0.5).zoom).toBe(LIMITS.zoomMin);
    expect(clampView({ zoom: 1, panX: 99, panY: -99 })).toMatchObject({ panX: 1.5, panY: -1.5 });
    expect(panBy({ zoom: 1, panX: 0, panY: 0 }, 0.2, 0.1)).toEqual({ zoom: 1, panX: 0.2, panY: 0.1 });
  });
  it("screen and world conversions are inverses", () => {
    const v = { zoom: 2.2, panX: -0.3, panY: 0.12 };
    const p = { x: 0.37, y: 0.81 };
    const r = screenToWorld(worldToScreen(p, v), v);
    expect(r.x).toBeCloseTo(p.x, 9);
    expect(r.y).toBeCloseTo(p.y, 9);
  });
});

describe("history", () => {
  it("undo and redo walk through gestures; a new edit clears redo", () => {
    let h = newHistory(0);
    h = commit(h, 1);
    h = commit(h, 2);
    expect(canUndo(h)).toBe(true);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(2);
    h = undo(undo(h));
    expect(h.present).toBe(0);
    expect(undo(h)).toBe(h);
    h = commit(h, 9);
    expect(canRedo(h)).toBe(false);
  });
  it("does not record no-op edits and caps its size", () => {
    const h = newHistory({ a: 1 });
    const same = h.present;
    expect(commit(h, same)).toBe(h);
    let n = newHistory(0);
    for (let i = 1; i <= 150; i++) n = commit(n, i, 100);
    expect(n.past).toHaveLength(100);
  });
  it("works with compositions (immutable values)", () => {
    let h = newHistory(emptyComposition());
    h = commit(h, moveBy(h.present, ["a"], { x: 0.1, y: 0.1 }, pos));
    expect(h.present.nodes.a).toBeDefined();
    expect(undo(h).present.nodes.a).toBeUndefined();
  });
});

describe("import / export", () => {
  it("round-trips", () => {
    let c = emptyComposition("Night");
    c = moveBy(c, ["a"], { x: 0.1, y: 0.1 }, pos);
    c = scaleBy(c, ["a"], 1.5);
    c = link(c, "a", "b");
    c = duplicateNodes(c, ["b"], pos, { b: "world" }, 2).comp;
    const r = importComposition(exportComposition(c));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.composition.name).toBe("Night");
      expect(r.composition.nodes.a).toEqual(c.nodes.a);
      expect(r.composition.add).toEqual(c.add);
      expect(Object.values(r.composition.extras)[0]?.text).toBe("world");
    }
  });
  it("rejects junk, oversize and newer-version text", () => {
    expect(importComposition("nope").ok).toBe(false);
    expect(importComposition("{}").ok).toBe(false);
    expect(importComposition("x".repeat(500_000)).ok).toBe(false);
    expect(importComposition(JSON.stringify({ sonoraComposition: { version: 99 } })).ok).toBe(false);
  });
  it("clamps and drops hostile values", () => {
    const c = sanitizeComposition({
      name: "n".repeat(200),
      nodes: { ok: { x: 9, y: -9, scale: 99, rotation: 9999, locked: "yes" }, "bad id!": { x: 0.5, y: 0.5 }, __proto__: { x: 1 }, half: { x: 0.4 } },
      extras: { good: { text: "hi", x: 0.5, y: 0.5, scene: -4 }, bad: { text: "", x: 0.5, y: 0.5 }, worse: { text: "x", x: "a", y: 1 } },
      add: [{ a: "ok", b: "ok" }, { a: "ok", b: "half" }, { a: 1, b: 2 }],
      view: { zoom: 100, panX: NaN },
      grid: { size: -1, snap: 1 },
    });
    expect(c.name).toHaveLength(40);
    expect(c.nodes.ok).toMatchObject({ x: LIMITS.posMax, y: LIMITS.posMin, scale: LIMITS.scaleMax, rotation: 180, locked: false });
    expect(c.nodes["bad id!"]).toBeUndefined();
    expect(c.nodes.half?.x).toBeUndefined();
    expect(Object.keys(c.extras)).toEqual(["good"]);
    expect(c.extras.good?.scene).toBe(0);
    expect(c.add).toEqual([{ a: "ok", b: "half" }]);
    expect(c.view).toEqual({ zoom: LIMITS.zoomMax, panX: 0, panY: 0 });
    expect(c.grid).toEqual({ enabled: false, snap: false, size: 0.02 });
    expect(({} as Record<string, unknown>).x).toBeUndefined(); // no prototype pollution
  });
});

describe("generative layouts", () => {
  const single = (rule: RuleId, over: Partial<Recipe> = {}): Recipe => sanitizeRecipe({ ...DEFAULT_RECIPE, rules: [{ rule, weight: 1 }], jitter: 0, relax: false, ...over });
  it("every rule gives n in-bounds, finite, deterministic points", () => {
    for (const rule of RULES) {
      for (const n of [1, 2, 9, 14, 40]) {
        const a = generate(single(rule), n, 0.5);
        const b = generate(single(rule), n, 0.5);
        expect(a).toHaveLength(n);
        expect(a).toEqual(b);
        for (const p of a) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
          expect(p.x).toBeGreaterThanOrEqual(0.02);
          expect(p.x).toBeLessThanOrEqual(0.98);
          expect(p.y).toBeGreaterThanOrEqual(0.02);
          expect(p.y).toBeLessThanOrEqual(0.98);
        }
      }
    }
  });
  it("the rules are genuinely different arrangements", () => {
    const sigs = new Set(RULES.map((r) => generate(single(r), 12, 0.5).map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join("|")));
    expect(sigs.size).toBe(RULES.length);
  });
  it("the seed changes random-ish rules, and zero words gives nothing", () => {
    expect(generate(single("randomized", { seed: 1 }), 10)).not.toEqual(generate(single("randomized", { seed: 2 }), 10));
    expect(generate(single("circular"), 0)).toEqual([]);
  });
  it("blending with all weight on one rule equals that rule", () => {
    const only = generate(single("spiral"), 12, 0.5);
    const blended = generate(sanitizeRecipe({ ...single("spiral"), rules: [{ rule: "spiral", weight: 1 }, { rule: "circular", weight: 0 }] }), 12, 0.5);
    blended.forEach((p, i) => {
      expect(p.x).toBeCloseTo((only[i] as { x: number }).x, 9);
      expect(p.y).toBeCloseTo((only[i] as { y: number }).y, 9);
    });
  });
  it("blending two rules lies between them, and mix uses each rule", () => {
    const a = generate(single("circular"), 8, 0.5);
    const b = generate(single("layered"), 8, 0.5);
    const mid = generate(sanitizeRecipe({ ...single("circular"), rules: [{ rule: "circular", weight: 1 }, { rule: "layered", weight: 1 }] }), 8, 0.5);
    mid.forEach((p, i) => {
      const lo = Math.min((a[i] as { x: number }).x, (b[i] as { x: number }).x);
      const hi = Math.max((a[i] as { x: number }).x, (b[i] as { x: number }).x);
      expect(p.x).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(p.x).toBeLessThanOrEqual(hi + 1e-9);
    });
    const mixed = generate(sanitizeRecipe({ ...single("circular"), mode: "mix", rules: [{ rule: "circular", weight: 1 }, { rule: "layered", weight: 1 }] }), 30, 0.5);
    expect(mixed).not.toEqual(generate(single("circular"), 30, 0.5));
    expect(mixed).not.toEqual(generate(single("layered"), 30, 0.5));
  });
  it("spread scales the arrangement and rotation moves it", () => {
    const wide = generate(single("circular", { spread: 1 }), 8, 1);
    const tight = generate(single("circular", { spread: 0.4 }), 8, 1);
    const extent = (ps: { x: number }[]) => Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
    expect(extent(wide)).toBeGreaterThan(extent(tight) * 1.5);
    expect(generate(single("circular", { rotation: 90 }), 8, 1)).not.toEqual(generate(single("circular"), 8, 1));
  });
  it("circles look round on a tall screen (aspect 0.5)", () => {
    const pts = generate(single("circular", { spread: 1 }), 16, 0.5);
    const rx = (Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))) / 2;
    const ry = (Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))) / 2;
    // in pixels: rx*W vs ry*H with W/H = 0.5
    expect(rx * 0.5).toBeCloseTo(ry, 1);
  });
  it("relax separates words that start on top of each other and never makes things worse", () => {
    const stacked = Array.from({ length: 9 }, () => ({ x: 0.5, y: 0.5 }));
    const out = relax(stacked, 0.5);
    const minD = (ps: { x: number; y: number }[]) => Math.min(...ps.flatMap((p, i) => ps.slice(i + 1).map((q) => Math.hypot((p.x - q.x) * 0.5, p.y - q.y))));
    expect(minD(out)).toBeGreaterThan(0.03);
    const spread = generate(single("circular"), 8, 0.5);
    expect(minD(relax(spread, 0.5))).toBeGreaterThanOrEqual(minD(spread) - 1e-9);
  });
  it("sanitize clamps parameters, dedupes rules, and falls back to a default rule", () => {
    const r = sanitizeRecipe({ rules: [{ rule: "spiral", weight: 9 }, { rule: "spiral", weight: 1 }, { rule: "nope", weight: 1 }], spread: 9, jitter: -1, arms: 99, rings: 0, sides: 1, turns: 100, seed: -5, name: "x".repeat(99) });
    expect(r.rules).toEqual([{ rule: "spiral", weight: 1 }]);
    expect(r).toMatchObject({ spread: 1, jitter: 0, arms: 8, rings: 1, sides: 3, turns: 6, seed: 0 });
    expect(r.name).toHaveLength(40);
    expect(sanitizeRecipe({ rules: [] }).rules).toEqual(DEFAULT_RECIPE.rules);
    expect(sanitizeRecipe(null)).toEqual(DEFAULT_RECIPE);
  });
  it("recipes round-trip as text and reject junk", () => {
    const r = randomRecipe(42);
    const back = importRecipe(exportRecipe(r));
    expect(back.ok && back.recipe).toEqual(r);
    expect(importRecipe("nope").ok).toBe(false);
    expect(importRecipe("{}").ok).toBe(false);
    expect(importRecipe(JSON.stringify({ sonoraRecipe: { version: 9 } })).ok).toBe(false);
  });
  it("random recipes are deterministic per seed and differ between seeds, and always generate valid layouts", () => {
    expect(randomRecipe(7)).toEqual(randomRecipe(7));
    const sigs = new Set([1, 2, 3, 4, 5, 6].map((s) => JSON.stringify(randomRecipe(s).rules)));
    expect(sigs.size).toBeGreaterThan(3);
    for (let s = 0; s < 30; s++) for (const p of generate(randomRecipe(s), 13, 0.46)) expect(Number.isFinite(p.x + p.y)).toBe(true);
  });
});
