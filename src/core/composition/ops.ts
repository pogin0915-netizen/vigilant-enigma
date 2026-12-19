import { DEFAULT_VIEW, DEFAULT_XFORM, emptyComposition, LIMITS, type Composition, type ExtraNode, type GridSettings, type NodeXform, type Pos, type PosMap, type ViewState } from "./types";

/**
 * Pure editing operations. Every function returns a NEW composition (the input is never changed), so
 * history is just a list of values. `pos` arguments are the CURRENT normalized star positions of the nodes
 * on screen: the renderer knows them, a composition only stores overrides.
 */
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clampPos = (p: Pos): Pos => ({ x: clamp(p.x, LIMITS.posMin, LIMITS.posMax), y: clamp(p.y, LIMITS.posMin, LIMITS.posMax) });
const normDeg = (d: number) => {
  const m = ((((d + 180) % 360) + 360) % 360) - 180;
  return m === -180 ? 180 : m;
};
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export const isExtra = (c: Composition, id: string): boolean => id in c.extras;

export function getXform(c: Composition, id: string): NodeXform {
  const e = c.extras[id];
  if (e) return { x: e.x, y: e.y, scale: e.scale, rotation: e.rotation, locked: e.locked, hidden: false, ...(e.groupId ? { groupId: e.groupId } : {}) };
  return { ...DEFAULT_XFORM, ...(c.nodes[id] ?? {}) };
}

export function patchXform(c: Composition, id: string, patch: Partial<NodeXform>): Composition {
  const e = c.extras[id];
  if (e) {
    const next: ExtraNode = { ...e };
    if (patch.x !== undefined) next.x = clamp(patch.x, LIMITS.posMin, LIMITS.posMax);
    if (patch.y !== undefined) next.y = clamp(patch.y, LIMITS.posMin, LIMITS.posMax);
    if (patch.scale !== undefined) next.scale = clamp(patch.scale, LIMITS.scaleMin, LIMITS.scaleMax);
    if (patch.rotation !== undefined) next.rotation = normDeg(patch.rotation);
    if (patch.locked !== undefined) next.locked = patch.locked;
    if ("groupId" in patch) {
      if (patch.groupId) next.groupId = patch.groupId;
      else delete next.groupId;
    }
    return { ...c, extras: { ...c.extras, [id]: next } };
  }
  const cur = getXform(c, id);
  const next: NodeXform = { ...cur, ...patch };
  next.scale = clamp(next.scale, LIMITS.scaleMin, LIMITS.scaleMax);
  next.rotation = normDeg(next.rotation);
  if (next.x !== undefined && next.y !== undefined) {
    next.x = clamp(next.x, LIMITS.posMin, LIMITS.posMax);
    next.y = clamp(next.y, LIMITS.posMin, LIMITS.posMax);
  }
  if ("groupId" in patch && !patch.groupId) delete next.groupId;
  return { ...c, nodes: { ...c.nodes, [id]: next } };
}

/** A node is "pinned" when it has its own position (extras always do). */
export function pinnedPositions(c: Composition): PosMap {
  const out: PosMap = {};
  for (const [id, n] of Object.entries(c.nodes)) if (n.x !== undefined && n.y !== undefined) out[id] = { x: n.x, y: n.y };
  return out;
}

/** Selecting one member of a group selects the whole group. */
export function expandSelection(c: Composition, ids: readonly string[]): string[] {
  const groups = new Set<string>();
  for (const id of ids) {
    const g = getXform(c, id).groupId;
    if (g) groups.add(g);
  }
  const out = new Set(ids);
  if (groups.size > 0) {
    for (const [id, n] of Object.entries(c.nodes)) if (n.groupId && groups.has(n.groupId)) out.add(id);
    for (const e of Object.values(c.extras)) if (e.groupId && groups.has(e.groupId)) out.add(e.id);
  }
  return [...out];
}

export function snapPoint(p: Pos, grid: GridSettings): Pos {
  if (!grid.snap || !(grid.size > 0)) return p;
  const s = grid.size;
  return { x: Math.round(p.x / s) * s, y: Math.round(p.y / s) * s };
}

/**
 * Move nodes by (dx, dy), pinning them where they land. Locked nodes stay put. The first moved node is
 * snapped to the grid (when snapping is on) and every other node keeps its offset from it.
 */
export function moveBy(c: Composition, ids: readonly string[], d: Pos, pos: PosMap): Composition {
  const targets = expandSelection(c, ids).filter((id) => pos[id] && !getXform(c, id).locked);
  if (targets.length === 0) return c;
  const anchorId = targets[0] as string;
  const anchor = pos[anchorId] as Pos;
  const snapped = snapPoint({ x: anchor.x + d.x, y: anchor.y + d.y }, c.grid);
  const dx = snapped.x - anchor.x;
  const dy = snapped.y - anchor.y;
  let out = c;
  for (const id of targets) {
    const p = pos[id] as Pos;
    out = patchXform(out, id, { x: p.x + dx, y: p.y + dy });
  }
  return out;
}

export function scaleBy(c: Composition, ids: readonly string[], factor: number): Composition {
  let out = c;
  for (const id of expandSelection(c, ids)) if (!getXform(c, id).locked) out = patchXform(out, id, { scale: getXform(out, id).scale * factor });
  return out;
}

export function rotateBy(c: Composition, ids: readonly string[], deg: number): Composition {
  let out = c;
  for (const id of expandSelection(c, ids)) if (!getXform(c, id).locked) out = patchXform(out, id, { rotation: getXform(out, id).rotation + deg });
  return out;
}

export function setScale(c: Composition, ids: readonly string[], scale: number): Composition {
  let out = c;
  for (const id of expandSelection(c, ids)) if (!getXform(c, id).locked) out = patchXform(out, id, { scale });
  return out;
}

export function setRotation(c: Composition, ids: readonly string[], deg: number): Composition {
  let out = c;
  for (const id of expandSelection(c, ids)) if (!getXform(c, id).locked) out = patchXform(out, id, { rotation: deg });
  return out;
}

export type AlignMode = "left" | "centerH" | "right" | "top" | "middleV" | "bottom";

/** Align the selected nodes to their common edge or center. Needs two or more unlocked nodes. */
export function alignNodes(c: Composition, ids: readonly string[], mode: AlignMode, pos: PosMap): Composition {
  const list = ids.filter((id) => pos[id] && !getXform(c, id).locked);
  if (list.length < 2) return c;
  const xs = list.map((id) => (pos[id] as Pos).x);
  const ys = list.map((id) => (pos[id] as Pos).y);
  const target = mode === "left" ? Math.min(...xs) : mode === "right" ? Math.max(...xs) : mode === "centerH" ? (Math.min(...xs) + Math.max(...xs)) / 2 : mode === "top" ? Math.min(...ys) : mode === "bottom" ? Math.max(...ys) : (Math.min(...ys) + Math.max(...ys)) / 2;
  let out = c;
  for (const id of list) {
    const p = pos[id] as Pos;
    out = patchXform(out, id, mode === "left" || mode === "right" || mode === "centerH" ? { x: target, y: p.y } : { x: p.x, y: target });
  }
  return out;
}

/** Space the selected nodes evenly between the outermost two along an axis. Needs three or more unlocked nodes. */
export function distributeNodes(c: Composition, ids: readonly string[], axis: "h" | "v", pos: PosMap): Composition {
  const list = ids.filter((id) => pos[id] && !getXform(c, id).locked);
  if (list.length < 3) return c;
  const key = axis === "h" ? "x" : "y";
  const sorted = [...list].sort((a, b) => (pos[a] as Pos)[key] - (pos[b] as Pos)[key]);
  const lo = (pos[sorted[0] as string] as Pos)[key];
  const hi = (pos[sorted[sorted.length - 1] as string] as Pos)[key];
  let out = c;
  sorted.forEach((id, i) => {
    const p = pos[id] as Pos;
    const v = lo + ((hi - lo) * i) / (sorted.length - 1);
    out = patchXform(out, id, axis === "h" ? { x: v, y: p.y } : { x: p.x, y: v });
  });
  return out;
}

export interface Guides {
  /** x values (normalized) where a vertical guide line should be drawn. */
  xs: number[];
  ys: number[];
  /** Correction that would make the moving group's anchor land exactly on the nearest guide. */
  snapDx: number;
  snapDy: number;
}

/**
 * Alignment guides: where the moving nodes line up with the others (same x or y within `threshold`).
 * The other nodes' positions are candidates; the screen center lines (0.5) are always candidates too.
 */
export function guidesFor(moving: PosMap, others: PosMap, threshold = 0.012): Guides {
  const candX = [0.5, ...Object.values(others).map((p) => p.x)];
  const candY = [0.5, ...Object.values(others).map((p) => p.y)];
  const xs = new Set<number>();
  const ys = new Set<number>();
  let snapDx = 0;
  let snapDy = 0;
  let bestX = threshold;
  let bestY = threshold;
  for (const p of Object.values(moving)) {
    for (const cx of candX) {
      const d = Math.abs(p.x - cx);
      if (d <= threshold) {
        xs.add(cx);
        if (d < bestX) {
          bestX = d;
          snapDx = cx - p.x;
        }
      }
    }
    for (const cy of candY) {
      const d = Math.abs(p.y - cy);
      if (d <= threshold) {
        ys.add(cy);
        if (d < bestY) {
          bestY = d;
          snapDy = cy - p.y;
        }
      }
    }
  }
  return { xs: [...xs], ys: [...ys], snapDx, snapDy };
}

export function setLocked(c: Composition, ids: readonly string[], locked: boolean): Composition {
  let out = c;
  for (const id of expandSelection(c, ids)) out = patchXform(out, id, { locked });
  return out;
}

export function group(c: Composition, ids: readonly string[], groupId: string): Composition {
  if (ids.length < 2) return c;
  let out = c;
  for (const id of ids) out = patchXform(out, id, { groupId });
  return out;
}

export function ungroup(c: Composition, ids: readonly string[]): Composition {
  let out = c;
  for (const id of expandSelection(c, ids)) out = patchXform(out, id, { groupId: undefined });
  return out;
}

/** Remove a node: lyric words are hidden (they come back on reset), extras are deleted, links to it are dropped. */
export function removeNodes(c: Composition, ids: readonly string[]): Composition {
  const gone = new Set(expandSelection(c, ids).filter((id) => !getXform(c, id).locked));
  if (gone.size === 0) return c;
  const nodes = { ...c.nodes };
  const extras = { ...c.extras };
  for (const id of gone) {
    if (id in extras) delete extras[id];
    else nodes[id] = { ...getXform(c, id), hidden: true };
  }
  const keep = (l: { a: string; b: string }) => !gone.has(l.a) && !gone.has(l.b);
  return { ...c, nodes, extras, add: c.add.filter(keep) };
}

export function restoreNodes(c: Composition, ids: readonly string[]): Composition {
  let out = c;
  for (const id of ids) if (c.nodes[id]?.hidden) out = patchXform(out, id, { hidden: false });
  return out;
}

/** Forget every override for these nodes: position, size, rotation, lock, group, hidden. Extras are removed. */
export function resetNodes(c: Composition, ids: readonly string[]): Composition {
  const nodes = { ...c.nodes };
  const extras = { ...c.extras };
  const gone = new Set<string>();
  for (const id of ids) {
    if (id in extras) {
      delete extras[id];
      gone.add(id);
    }
    delete nodes[id];
  }
  return { ...c, nodes, extras, add: c.add.filter((l) => !gone.has(l.a) && !gone.has(l.b)) };
}

export function resetAll(c: Composition): Composition {
  return { ...emptyComposition(c.name), grid: c.grid };
}

export interface Clip {
  items: { text: string; dx: number; dy: number; scale: number; rotation: number }[];
}

/** Copy the selected nodes (their text, size, rotation, and positions relative to the first). */
export function copyNodes(c: Composition, ids: readonly string[], pos: PosMap, texts: Record<string, string>): Clip {
  const list = ids.filter((id) => pos[id] && texts[id] !== undefined);
  if (list.length === 0) return { items: [] };
  const first = pos[list[0] as string] as Pos;
  return {
    items: list.map((id) => {
      const x = getXform(c, id);
      const p = pos[id] as Pos;
      return { text: texts[id] as string, dx: p.x - first.x, dy: p.y - first.y, scale: x.scale, rotation: x.rotation };
    }),
  };
}

let extraCounter = 0;
export function nextExtraId(c: Composition): string {
  let id: string;
  do {
    extraCounter += 1;
    id = `x${extraCounter.toString(36)}`;
  } while (id in c.extras);
  return id;
}

/** Paste a clip as new extra nodes around `at`, in phrase `scene`. Returns the new ids so they can be selected. */
export function pasteClip(c: Composition, clip: Clip, at: Pos, scene: number): { comp: Composition; ids: string[] } {
  const room = LIMITS.maxExtras - Object.keys(c.extras).length;
  const items = clip.items.slice(0, Math.max(0, room));
  const extras = { ...c.extras };
  const ids: string[] = [];
  let tmp: Composition = c;
  for (const it of items) {
    const id = nextExtraId(tmp);
    const p = clampPos({ x: at.x + it.dx, y: at.y + it.dy });
    extras[id] = { id, text: it.text.slice(0, LIMITS.maxText), x: p.x, y: p.y, scale: clamp(it.scale, LIMITS.scaleMin, LIMITS.scaleMax), rotation: normDeg(it.rotation), scene, locked: false };
    tmp = { ...tmp, extras: { ...extras } };
    ids.push(id);
  }
  return { comp: { ...c, extras }, ids };
}

/** Duplicate = copy + paste a little to the side. */
export function duplicateNodes(c: Composition, ids: readonly string[], pos: PosMap, texts: Record<string, string>, scene: number, offset: Pos = { x: 0.04, y: 0.04 }): { comp: Composition; ids: string[] } {
  const clip = copyNodes(c, ids, pos, texts);
  const first = ids.find((id) => pos[id]);
  if (!first || clip.items.length === 0) return { comp: c, ids: [] };
  const p = pos[first] as Pos;
  return pasteClip(c, clip, { x: p.x + offset.x, y: p.y + offset.y }, scene);
}

export function link(c: Composition, a: string, b: string): Composition {
  if (a === b) return c;
  const k = pairKey(a, b);
  if (c.remove.some((l) => pairKey(l.a, l.b) === k)) return { ...c, remove: c.remove.filter((l) => pairKey(l.a, l.b) !== k) };
  if (c.add.some((l) => pairKey(l.a, l.b) === k) || c.add.length >= LIMITS.maxLinks) return c;
  return { ...c, add: [...c.add, { a, b }] };
}

export function unlink(c: Composition, a: string, b: string): Composition {
  const k = pairKey(a, b);
  if (c.add.some((l) => pairKey(l.a, l.b) === k)) return { ...c, add: c.add.filter((l) => pairKey(l.a, l.b) !== k) };
  if (c.remove.some((l) => pairKey(l.a, l.b) === k) || c.remove.length >= LIMITS.maxLinks) return c;
  return { ...c, remove: [...c.remove, { a, b }] };
}

export interface EdgeLike {
  id: string;
  from: string;
  to: string;
  kind: "sequential" | "phrase" | "line" | "branch" | "custom";
}

/** Apply the user's link edits to the automatic edges of a phrase. Only links whose both ends are in `ids` are used. */
export function applyLinks<E extends EdgeLike>(edges: readonly E[], c: Composition, ids: ReadonlySet<string>): (E | EdgeLike)[] {
  const removed = new Set(c.remove.map((l) => pairKey(l.a, l.b)));
  const out: (E | EdgeLike)[] = edges.filter((e) => !removed.has(pairKey(e.from, e.to)));
  const have = new Set(out.map((e) => pairKey(e.from, e.to)));
  for (const l of c.add) {
    const k = pairKey(l.a, l.b);
    if (ids.has(l.a) && ids.has(l.b) && !have.has(k)) {
      out.push({ id: `custom-${k}`, from: l.a, to: l.b, kind: "custom" });
      have.add(k);
    }
  }
  return out;
}

// ---- camera ---------------------------------------------------------------------------------------------

export function clampView(v: ViewState): ViewState {
  const zoom = clamp(v.zoom, LIMITS.zoomMin, LIMITS.zoomMax);
  return { zoom, panX: clamp(v.panX, -1.5, 1.5), panY: clamp(v.panY, -1.5, 1.5) };
}

/** Zoom by `factor` keeping the screen point (cx, cy), in screen fractions 0..1, fixed under the fingers. */
export function zoomAt(v: ViewState, factor: number, cx: number, cy: number): ViewState {
  const zoom = clamp(v.zoom * factor, LIMITS.zoomMin, LIMITS.zoomMax);
  const k = zoom / v.zoom;
  // screen = 0.5 + pan + (world - 0.5) * zoom  =>  keep `screen` fixed for the world point under (cx, cy)
  const panX = cx - 0.5 - (cx - 0.5 - v.panX) * k;
  const panY = cy - 0.5 - (cy - 0.5 - v.panY) * k;
  return clampView({ zoom, panX, panY });
}

export function panBy(v: ViewState, dx: number, dy: number): ViewState {
  return clampView({ ...v, panX: v.panX + dx, panY: v.panY + dy });
}

export const resetView = (): ViewState => ({ ...DEFAULT_VIEW });

/** Screen fraction -> world (layout) fraction under a view. */
export function screenToWorld(p: Pos, v: ViewState): Pos {
  return { x: 0.5 + (p.x - 0.5 - v.panX) / v.zoom, y: 0.5 + (p.y - 0.5 - v.panY) / v.zoom };
}
export function worldToScreen(p: Pos, v: ViewState): Pos {
  return { x: 0.5 + v.panX + (p.x - 0.5) * v.zoom, y: 0.5 + v.panY + (p.y - 0.5) * v.zoom };
}

export function setGrid(c: Composition, patch: Partial<GridSettings>): Composition {
  const g = { ...c.grid, ...patch };
  g.size = clamp(g.size, 0.02, 0.25);
  return { ...c, grid: g };
}

export function rename(c: Composition, name: string): Composition {
  return { ...c, name: name.trim().slice(0, 40) || "My layout" };
}
