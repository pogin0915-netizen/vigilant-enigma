import { buildScenes } from "@sonora/core/constellation/graph";
import { labelOffset, starRadius } from "@sonora/core/constellation/growth";
import { layoutScene, toNormalized, type LayoutInput } from "@sonora/core/constellation/layout";
import { generate } from "@sonora/core/composition/generators";
import { applyLinks, clampView, expandSelection, getXform, guidesFor, link as linkNodes, moveBy, panBy, pinnedPositions, snapPoint, zoomAt } from "@sonora/core/composition/ops";
import { borderLook, headPhase, makeBorderGeom, pointAt, tailAlpha, tailSegments, type BorderGeom, type BorderSettings } from "@sonora/core/motion/borderLight";
import { depthOf, depthTransform, sparkAt, speckAt, wobbleInto, wobblePhase, type DepthXform, type WobblePhase } from "@sonora/core/motion/depth";
import type { Pos, PosMap, ViewState } from "@sonora/core/composition/types";
import { hashSeed, mulberry32 } from "@sonora/core/constellation/rng";
import { DEFAULT_REVEAL, onsetEnergy, pickScene, revealEdge, revealNode, sceneTimes, type RevealNode, type RevealStyle } from "@sonora/core/constellation/reveal";
import type { EdgeKind, Insets, LayoutResult, PlacedNode } from "@sonora/core/constellation/types";
import { anticipationTimings } from "@sonora/core/lyrics/style";
import { describeTarget, frameIntervalMs, PROFILES, QualityGovernor, type FpsTarget, type PerfProfile } from "@sonora/core/perf/profiles";
import type { LyricsTimeline, TimedWord } from "@sonora/core/lyrics/timeline";
import type { Lyrics } from "@sonora/core/lyrics/types";
import type { Track } from "@sonora/core/providers/types";
import {
  BlurStyle,
  Canvas,
  ClipOp,
  matchFont,
  Picture,
  PaintStyle,
  Skia,
  StrokeCap,
  TileMode,
  type SkCanvas,
  type SkFont,
  type SkPaint,
  type SkPath,
  type SkPicture,
  type SkShader,
} from "@shopify/react-native-skia";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { frameStats, perfStore, publishPerf, stopPerf } from "../platform/perfMeter";
import { getPlayer } from "../platform/player";
import { compositionFor, editor, editorStore, sceneBridge } from "../state/editor";
import { settingsStore, type ConstellationSettings } from "../state/settings";
import { useStore } from "../util/store";

/**
 * The lyrics view. Words are NOT on screen until they are sung:
 *   - a dim dot appears and a line draws toward it just before the word starts;
 *   - the word pops big and bright while it is sung;
 *   - afterwards it shrinks to a small star with a label and stays until the phrase ends;
 *   - the next phrase starts again in the middle of the screen and grows outward.
 * Timing comes only from the lyrics (real, or estimated and labelled as such in the UI).
 * The edge glow pulses with word onsets, i.e. it is driven by the lyrics, not by the audio.
 */
const BG = "#000000";
const DEFAULT_SAFE: Insets = { top: 28, right: 18, bottom: 28, left: 18 };
const GROWTH_SAFE: Insets = { top: 44, right: 22, bottom: 44, left: 22 };
const EM_STEPS = 16;
const CROSSFADE_MS = 420;

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1] as string, 16) : 0xe6d3a3;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `#${[c(ar, br), c(ag, bg), c(ab, bb)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

type Rgba = ReturnType<typeof Skia.Color>;

interface Kit {
  fonts: Map<string, SkFont>;
  bg: Rgba;
  white: Rgba;
  accent: Rgba;
  lit: Rgba;
  /** Label/star colors from accent (index 0) to lit (index EM_STEPS), parsed once per accent change. */
  emColors: Rgba[];
  fill: SkPaint;
  stroke: SkPaint;
  glowSoft: SkPaint;
  glowWide: SkPaint;
  /** Border light: crisp line segments, and a blurred copy under the head. */
  line: SkPaint;
  lineGlow: SkPaint;
  edgeShaders: SkShader[];
  star: SkPath;
}

export interface ConstellationViewProps {
  track: Track;
  lyrics: Lyrics;
  timeline: LyricsTimeline;
  /** When true, dragging a word moves it and pins it (locked against automatic reflow). */
  editing: boolean;
  style?: StyleProp<ViewStyle>;
  safe?: Insets;
  /** Called when the active lyric line changes, so a caption/screen reader can follow along. */
  onActiveLine?: (text: string) => void;
}

function emptyPicture(): SkPicture {
  const r = Skia.PictureRecorder();
  r.beginRecording(Skia.XYWHRect(0, 0, 1, 1));
  return r.finishRecordingAsPicture();
}

/** Shown for every word of the phrase while editing (nothing is hidden, so words can be moved). */
const EDIT_NODE: RevealNode = { visible: true, arriving: false, opacity: 0.8, scale: 1, starScale: 1, emphasis: 0.25, labelOpacity: 1, ring: 0 };

interface NodeInfo {
  id: string;
  text: string;
  /** Star center. */
  x: number;
  y: number;
  /** Resting font size. */
  fs: number;
  word: TimedWord | undefined;
  /** Start of the previous timed word in the phrase (drives the dot-appears-early lead). */
  prev: number | undefined;
  syl: string[] | undefined;
  manual: boolean;
  /** Label box, for edit outlines. */
  box: PlacedNode;
  /** Degrees, about the star. */
  rot: number;
  /** A word the user added (copy/paste); it has no lyric timing and simply stays while its phrase is on screen. */
  extra: boolean;
  locked: boolean;
  grouped: boolean;
  /** Depth for the 3D-inspired mode, -1 far .. 1 near. */
  z: number;
  wb: WobblePhase;
}

/** A connection with its geometry already resolved (oriented earlier -> later, shortened by the star radii). */
interface EdgeInfo {
  kind: EdgeKind;
  later: TimedWord | undefined;
  laterPrev: number | undefined;
  sx: number;
  sy: number;
  fx: number;
  fy: number;
  /** Connects a word the user added: drawn fully, not revealed. */
  rest: boolean;
  from: string;
  to: string;
  /** Indices (in Plan.nodes) of the start and end words. */
  ai: number;
  bi: number;
}

/** Everything about a phrase that does not change from frame to frame. */
interface Plan {
  nodes: NodeInfo[];
  edges: EdgeInfo[];
  placed: PlacedNode[];
  /** Positions before any drag, normalized to the safe area, for the editor. */
  norm: PosMap;
  texts: Record<string, string>;
  hidden: number;
  /** Reused every frame by the depth mode. */
  xf: DepthXform[];
}

/** Live preview of moving the selection. Deltas are in layout pixels. */
interface DragState {
  ids: Set<string>;
  dx: number;
  dy: number;
  guideX: number[];
  guideY: number[];
}

const REST_NODE: RevealNode = { visible: true, arriving: false, opacity: 0.9, scale: 1, starScale: 1, emphasis: 0.12, labelOpacity: 1, ring: 0 };

const EDIT_EDGE = { progress: 1, opacity: 0.4, glow: 0 };

function ConstellationViewImpl({ track, lyrics, timeline, editing, style, safe, onActiveLine }: ConstellationViewProps) {
  const st = useStore(settingsStore);
  const ed = useStore(editorStore);
  const recipe = st.recipe;
  // A generative recipe always uses the Growth arrangement (it supplies the star positions).
  const cs = useMemo(() => (recipe && st.constellation.layout !== "growth" ? { ...st.constellation, layout: "growth" as const } : st.constellation), [st.constellation, recipe]);
  const comp = useMemo(() => compositionFor(st, track.id), [st.compositions, st.manualNodes, track.id]);
  const growth = cs.layout === "growth";
  const safeEff = safe ?? (growth ? GROWTH_SAFE : DEFAULT_SAFE);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const picture = useSharedValue<SkPicture>(useMemo(emptyPicture, []));

  const density = cs.layout === "neural" ? "dense" : cs.density;
  const scenes = useMemo(() => buildScenes(lyrics, growth ? { density, targetWords: 9, maxWords: 14 } : { density }), [lyrics, density, growth]);
  const wordMap = useMemo(() => new Map<string, TimedWord>(timeline.words.map((w) => [w.id, w])), [timeline]);
  const times = useMemo(() => scenes.map((s) => sceneTimes(s, wordMap)), [scenes, wordMap]);
  const starts = useMemo(() => timeline.words.map((w) => w.startMs).sort((a, b) => a - b), [timeline]);
  /** For each word, the start of the previous timed word in its phrase (drives the "dot appears early" lead). */
  const prevStart = useMemo(() => {
    const m = new Map<string, number | undefined>();
    for (const s of scenes) {
      let prev: number | undefined;
      for (const n of s.nodes) {
        m.set(n.id, prev);
        const w = wordMap.get(n.id);
        if (w) prev = w.startMs;
      }
    }
    return m;
  }, [scenes, wordMap]);
  const syllableText = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const line of lyrics.lines) for (const w of line.words) if (w.syllables) m.set(w.id, w.syllables.map((s) => s.text));
    return m;
  }, [lyrics]);

  /** Everything in the arrangement that changes where or how big words are (the camera is applied at draw time). */
  const compKey = useMemo(() => JSON.stringify([comp.nodes, comp.extras, comp.add, comp.remove]), [comp]);
  const recipeKey = useMemo(() => (recipe ? JSON.stringify(recipe) : ""), [recipe]);
  const perf = st.perf;
  const spec = PROFILES[perf.profile];
  const layoutKey = useMemo(
    () => `${cs.layout}|${cs.fontScale}|${cs.lineReach}|${density}|${size.w}x${size.h}|${compKey}|${recipeKey}|${safeEff.top}|${safeEff.bottom}|${safeEff.left}|${safeEff.right}`,
    [cs.layout, cs.fontScale, cs.lineReach, density, size.w, size.h, compKey, recipeKey, safeEff.top, safeEff.bottom, safeEff.left, safeEff.right],
  );

  // Everything the frame loop reads that changes without restarting the loop. `version` counts renders,
  // so the loop can tell "something may have changed" from "nothing changed, nothing is playing".
  const selection = useMemo(() => new Set(ed.selection), [ed.selection]);
  const live = useRef({ motion: st.motion, cs, comp, recipe, selection, linkFrom: ed.linkFrom, grid: comp.grid, editing, reduced: st.reducedMotion, safe: safeEff, onActiveLine, spec, target: perf.targetFps, profile: perf.profile, layoutKey, anticipationMs: st.sync.anticipationMs, version: 0 });
  live.current = { motion: st.motion, cs, comp, recipe, selection, linkFrom: ed.linkFrom, grid: comp.grid, editing, reduced: st.reducedMotion, safe: safeEff, onActiveLine, spec, target: perf.targetFps, profile: perf.profile, layoutKey, anticipationMs: st.sync.anticipationMs, version: live.current.version + 1 };
  const placedRef = useRef<{ nodes: PlacedNode[]; sceneIndex: number }>({ nodes: [], sceneIndex: 0 });
  /** Moving the selection: preview only; the edit is committed when the finger lifts. */
  const drag = useRef<DragState | undefined>(undefined);
  /** The camera. Follows the saved arrangement, except while the fingers are changing it. */
  const cam = useRef<ViewState>(comp.view);
  const camBusy = useRef(false);
  if (!camBusy.current) cam.current = comp.view;

  useEffect(() => {
    const { w, h } = size;
    if (w < 40 || h < 40) return;
    const player = getPlayer();
    const kit = makeKit(w, h, live.current.spec.edgeBand);
    const recorder = Skia.PictureRecorder();
    const rect = Skia.XYWHRect(0, 0, w, h);
    const stars = makeStars(hashSeed(track.id), w, h);
    const governor = new QualityGovernor(live.current.spec);
    frameStats.reset();

    let raf = 0;
    let lastVsyncT = 0;
    let lastDrawT = -1;
    let lastStatT = -1;
    let startT = -1;
    let lastPublishT = 0;
    let drawEma = 2;
    let lastScene = -1;
    let fading: { index: number; at: number } | undefined;
    let lastLine = -2;
    let seenVersion = -1;
    let lastPos = -1;
    let colorKey = "";
    let bandKey = 0;
    // Border light: geometry for the current canvas size, plus scratch values reused every frame.
    let bGeom: BorderGeom | undefined;
    const bs: BorderSettings = { intensity: 0, tail: 0, jump: 0, speed: 0, width: 0 };
    const bp0 = { x: 0, y: 0 };
    const bp1 = { x: 0, y: 0 };
    let accentHex = "#e6d3a3";
    let litHex = "#fff6dc";

    const fontFor = (fs: number, bold: boolean): SkFont => {
      const k = `${Math.round(fs * 2) / 2}${bold ? "b" : "n"}`;
      let f = kit.fonts.get(k);
      if (!f) {
        f = matchFont({ fontFamily: "sans-serif", fontSize: Math.round(fs * 2) / 2, fontWeight: bold ? "bold" : "normal" });
        kit.fonts.set(k, f);
      }
      return f;
    };

    // Layouts and draw plans are computed once per phrase and reused every frame. They are rebuilt only
    // when the layout inputs change (key) and, while a word is being dragged, on every frame.
    const cache: { key: string; layouts: Map<number, LayoutResult>; plans: Map<number, Plan> } = { key: "", layouts: new Map(), plans: new Map() };

    const layoutFor = (sceneIndex: number): LayoutResult | undefined => {
      const L = live.current;
      const scene = scenes[sceneIndex];
      if (!scene) return undefined;
      if (cache.key !== L.layoutKey) {
        cache.key = L.layoutKey;
        cache.layouts.clear();
        cache.plans.clear();
      }
      let r = cache.layouts.get(sceneIndex);
      if (!r) {
        const input: LayoutInput = {
          nodes: scene.nodes,
          edges: scene.edges,
          kind: L.cs.layout,
          width: w,
          height: h,
          seed: hashSeed(`${track.id}#${scene.index}`),
          safe: L.safe,
          fontScale: L.cs.fontScale,
          density,
          measure: (text, fs) => fontFor(fs, false).getTextWidth(text),
          maxFontSize: 34,
        };
        const pins = pinsFor(sceneIndex);
        if (pins) {
          input.manual = pins;
          input.locked = new Set(Object.keys(pins));
        }
        r = layoutScene(input);
        cache.layouts.set(sceneIndex, r);
      }
      return r;
    };

    /** Pinned star positions for a phrase: what the recipe generates, overridden by words the user moved. */
    const pinsFor = (index: number): PosMap | undefined => {
      const L = live.current;
      const scene = scenes[index];
      if (!scene) return undefined;
      let m: PosMap | undefined;
      if (L.recipe && L.cs.layout === "growth") {
        const rw = Math.max(1, w - L.safe.left - L.safe.right);
        const rh = Math.max(1, h - L.safe.top - L.safe.bottom);
        const pts = generate(L.recipe, scene.nodes.length, rw / rh);
        m = {};
        scene.nodes.forEach((n, i) => {
          const p = pts[i];
          if (p) (m as PosMap)[n.id] = p;
        });
      }
      const pinned = pinnedPositions(L.comp);
      for (const n of scene.nodes) {
        const p = pinned[n.id];
        if (p) (m ??= {})[n.id] = p;
      }
      return m;
    };

    const buildPlan = (index: number, dragged: DragState | undefined): Plan | undefined => {
      const scene = scenes[index];
      const layout = layoutFor(index);
      if (!scene || !layout) return undefined;
      const L = live.current;
      const isGrowth = L.cs.layout === "growth";
      const sw = Math.max(1, w - L.safe.left - L.safe.right);
      const sh = Math.max(1, h - L.safe.top - L.safe.bottom);
      const texts = new Map(scene.nodes.map((n) => [n.id, n.text] as const));
      const byId = new Map<string, NodeInfo>();
      const nodes: NodeInfo[] = [];
      const placed: PlacedNode[] = [];
      const seedNum = hashSeed(track.id);
      const norm: PosMap = {};
      const textOf: Record<string, string> = {};
      let hidden = 0;
      const pinned = pinnedPositions(L.comp);
      const grouped = (id: string) => getXform(L.comp, id).groupId !== undefined;
      for (const n of layout.nodes) {
        if (n.hidden) continue;
        const xf = getXform(L.comp, n.id);
        if (xf.hidden) {
          hidden++;
          continue;
        }
        const moved = dragged?.ids.has(n.id) === true;
        const p = moved && dragged ? { ...n, x: n.x + dragged.dx, y: n.y + dragged.dy } : n;
        placed.push(p);
        const baseFs = isGrowth ? n.fontSize : Math.max(10, n.fontSize / 1.7);
        const fs = baseFs * xf.scale;
        const word = wordMap.get(n.id);
        // the star stays where the layout put it; a bigger or smaller word grows around it
        const info: NodeInfo = { id: n.id, text: texts.get(n.id) ?? "", x: p.x, y: p.y - labelOffset(baseFs), fs, word, prev: prevStart.get(n.id), syl: syllableText.get(n.id), manual: pinned[n.id] !== undefined, box: p, rot: xf.rotation, extra: false, locked: xf.locked, grouped: grouped(n.id), z: depthOf(n.id, seedNum), wb: wobblePhase(n.id, seedNum) };
        byId.set(n.id, info);
        nodes.push(info);
        textOf[n.id] = info.text;
        norm[n.id] = toNormalized({ x: n.x, y: isGrowth ? n.y - labelOffset(n.fontSize) : n.y }, w, h, L.safe);
      }
      // keep the scene's own order (drives paint order); anything the layout dropped is simply absent
      const order = new Map(scene.nodes.map((n, i) => [n.id, i] as const));
      nodes.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

      // words the user added (copy / paste / duplicate) belong to one phrase
      const baseFs = layout.fontSize;
      for (const ex of Object.values(L.comp.extras)) {
        if (ex.scene !== index) continue;
        const moved = dragged?.ids.has(ex.id) === true;
        const sx = L.safe.left + ex.x * sw + (moved && dragged ? dragged.dx : 0);
        const sy = L.safe.top + ex.y * sh + (moved && dragged ? dragged.dy : 0);
        const fs = (isGrowth ? baseFs : Math.max(10, baseFs / 1.7)) * ex.scale;
        const wd = fontFor(fs, false).getTextWidth(ex.text);
        const lab = labelOffset(fs);
        const box: PlacedNode = { id: ex.id, x: sx, y: sy + lab, w: wd + fs * 0.8, h: fs * 2.3, fontSize: fs, hidden: false };
        placed.push(box);
        const info: NodeInfo = { id: ex.id, text: ex.text, x: sx, y: sy, fs, word: undefined, prev: undefined, syl: undefined, manual: true, box, rot: ex.rotation, extra: true, locked: ex.locked, grouped: ex.groupId !== undefined, z: depthOf(ex.id, seedNum), wb: wobblePhase(ex.id, seedNum) };
        byId.set(ex.id, info);
        nodes.push(info);
        textOf[ex.id] = ex.text;
        norm[ex.id] = { x: ex.x, y: ex.y };
      }

      // how far a connection may reach: 1 = no limit, smaller = only connections shorter than that share of the screen diagonal
      const maxLen = L.cs.lineReach >= 1 ? Infinity : L.cs.lineReach * Math.hypot(sw, sh);
      const ids = new Set(byId.keys());
      const indexOf = new Map(nodes.map((n, i) => [n.id, i] as const));
      const edges: EdgeInfo[] = [];
      for (const e of applyLinks(layout.edges, L.comp, ids)) {
        const a = byId.get(e.from);
        const b = byId.get(e.to);
        if (!a || !b) continue;
        let first = a;
        let second = b;
        let later = b.word;
        if (a.word && b.word && a.word.startMs > b.word.startMs) {
          first = b;
          second = a;
          later = a.word;
        } else if (!b.word && a.word) {
          later = undefined;
        }
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        const len = Math.hypot(dx, dy);
        const g0 = starRadius(first.fs) * 1.3 + 2;
        const g1 = starRadius(second.fs) * 1.3 + 2;
        if (len < g0 + g1 + 4 || len > maxLen) continue;
        const ux = dx / len;
        const uy = dy / len;
        edges.push({ kind: e.kind, later, laterPrev: later ? prevStart.get(later.id) : undefined, sx: first.x + ux * g0, sy: first.y + uy * g0, fx: second.x - ux * g1, fy: second.y - uy * g1, rest: a.extra || b.extra, from: e.from, to: e.to, ai: indexOf.get(first.id) ?? 0, bi: indexOf.get(second.id) ?? 0 });
      }
      return { nodes, edges, placed, norm, texts: textOf, hidden, xf: nodes.map(() => ({ dx: 0, dy: 0, scale: 1, alpha: 1, rot: 0 })) };
    };

    const planFor = (index: number): Plan | undefined => {
      const L = live.current;
      layoutFor(index); // also invalidates the cache when the key changed
      const d = drag.current;
      if (d && L.editing) return buildPlan(index, d); // live preview while dragging; not cached
      let p = cache.plans.get(index);
      if (!p) {
        p = buildPlan(index, undefined);
        if (p) cache.plans.set(index, p);
      }
      return p;
    };

    const styleFor = (L: typeof live.current): RevealStyle => {
      const isGrowth = L.cs.layout === "growth";
      const lead = anticipationTimings(L.anticipationMs);
      if (L.reduced) return { ...DEFAULT_REVEAL, ...lead, bigScale: isGrowth ? 1.8 : 1.3, popMs: 1, settleMs: 1 };
      return { ...DEFAULT_REVEAL, ...lead, bigScale: isGrowth ? L.motion.popSize : Math.min(1.7, L.motion.popSize), settleMs: L.cs.pastFadeMs };
    };

    /** Draw one phrase (edges first, then stars and labels). `q` is the quality step: 2 full, 1 flat glows, 0 no glows. */
    let curSec = 0;
    let curSpeed = 1;
    const seedNum = hashSeed(track.id);
    const drawScene = (canvas: SkCanvas, index: number, alpha: number, posMs: number, activeLine: number, L: typeof live.current, rs: RevealStyle, q: number): void => {
      if (alpha < 0.01) return;
      const plan = planFor(index);
      if (!plan) return;
      const staticMode = L.editing;
      const glowAmt = L.cs.glow;
      if (staticMode) {
        placedRef.current = { nodes: plan.placed, sceneIndex: index };
        sceneBridge.pos = plan.norm;
        sceneBridge.texts = plan.texts;
        sceneBridge.sceneIndex = index;
        sceneBridge.hiddenCount = plan.hidden;
      }

      // --- depth: where each word sits this frame (3D-inspired mode; off while arranging) ---------------
      const sw = Math.max(1, w - L.safe.left - L.safe.right);
      const sh = Math.max(1, h - L.safe.top - L.safe.bottom);
      const depthOn = !staticMode && L.motion.mode === "depth" && L.motion.intensity > 0;
      const wobbleOn = !staticMode && L.motion.wobble > 0 && curSpeed > 0;
      const shifted = depthOn || wobbleOn;
      if (shifted) {
        for (let i = 0; i < plan.nodes.length; i++) {
          const ni = plan.nodes[i] as NodeInfo;
          const x = plan.xf[i] as DepthXform;
          if (depthOn) depthTransform(ni.z, curSec, L.motion, curSpeed, x);
          else {
            x.dx = 0;
            x.dy = 0;
            x.scale = 1;
            x.alpha = 1;
            x.rot = 0;
          }
          if (wobbleOn) wobbleInto(x, ni.wb, curSec, L.motion.wobble, curSpeed);
        }
      }

      // --- connections ----------------------------------------------------------------------
      for (const e0 of plan.edges) {
        let e = e0;
        if (shifted) {
          const a = plan.xf[e0.ai];
          const b = plan.xf[e0.bi];
          if (a && b) e = { ...e0, sx: e0.sx + a.dx * sw, sy: e0.sy + a.dy * sh, fx: e0.fx + b.dx * sw, fy: e0.fy + b.dy * sh };
        }
        const re = staticMode || e.rest || !e.later ? EDIT_EDGE : revealEdge(e.later, e.laterPrev, e.kind, posMs, rs);
        if (!staticMode && !e.later && !e.rest) continue;
        const op = re.opacity * alpha;
        if (op < 0.02 || re.progress < 0.01) continue;
        const ex = e.sx + (e.fx - e.sx) * re.progress;
        const ey = e.sy + (e.fy - e.sy) * re.progress;
        if (q >= 2 && re.glow > 0.05) {
          kit.glowSoft.setColor(kit.accent);
          kit.glowSoft.setAlphaf(Math.min(1, re.glow * 0.4 * glowAmt) * alpha);
          canvas.drawLine(e.sx, e.sy, ex, ey, kit.glowSoft);
        }
        kit.stroke.setColor(re.progress < 1 ? kit.lit : kit.accent);
        kit.stroke.setAlphaf(Math.min(1, op));
        kit.stroke.setStrokeWidth(e.kind === "sequential" ? 1.1 : 0.8);
        canvas.drawLine(e.sx, e.sy, ex, ey, kit.stroke);
        if (re.progress < 1 && !staticMode && !e.rest) {
          kit.fill.setColor(kit.lit);
          kit.fill.setAlphaf(Math.min(1, op));
          canvas.drawCircle(ex, ey, 1.8, kit.fill);
        }
      }

      // --- stars and labels -----------------------------------------------------------------
      for (let k = 0; k < plan.nodes.length; k++) {
        const ni = plan.nodes[k] as NodeInfo;
        const xd = shifted ? plan.xf[k] : undefined;
        const nx = ni.x + (xd ? xd.dx * sw : 0);
        const ny = ni.y + (xd ? xd.dy * sh : 0);
        const nfs = ni.fs * (xd ? xd.scale : 1);
        const alpha2 = alpha * (xd ? xd.alpha : 1);
        const word = ni.word;
        if (!word && !staticMode && !ni.extra) continue;
        const rv: RevealNode = staticMode || !word ? (ni.extra && !staticMode ? REST_NODE : EDIT_NODE) : revealNode(word, ni.prev, posMs, rs);
        if (!rv.visible) continue;
        const rotTot = ni.rot + (xd ? xd.rot : 0);
        if (rotTot !== 0) {
          canvas.save();
          canvas.rotate(rotTot, nx, ny);
        }
        const op = Math.min(1, rv.opacity) * alpha2;
        const R = starRadius(nfs) * 1.3 * rv.starScale;
        const color = kit.emColors[Math.max(0, Math.min(EM_STEPS, Math.round(rv.emphasis * EM_STEPS)))] as Float32Array;

        if (rv.emphasis > 0.05 && !rv.arriving && q >= 1) {
          if (q >= 2) {
            kit.glowWide.setColor(kit.accent);
            kit.glowWide.setAlphaf(Math.min(0.75, rv.emphasis * 0.45 * glowAmt) * alpha2);
            canvas.drawCircle(nx, ny, R * 2.6, kit.glowWide);
          } else {
            // no blur at this step: two flat translucent discs read as a soft halo
            kit.fill.setColor(kit.accent);
            kit.fill.setAlphaf(Math.min(0.2, rv.emphasis * 0.12 * glowAmt) * alpha2);
            canvas.drawCircle(nx, ny, R * 2.4, kit.fill);
            kit.fill.setAlphaf(Math.min(0.3, rv.emphasis * 0.2 * glowAmt) * alpha2);
            canvas.drawCircle(nx, ny, R * 1.5, kit.fill);
          }
        }
        canvas.save();
        canvas.translate(nx, ny);
        canvas.scale(R, R);
        kit.fill.setColor(color);
        kit.fill.setAlphaf(op);
        canvas.drawPath(kit.star, kit.fill);
        canvas.restore();
        if (L.cs.particles && word && !staticMode && rv.emphasis > 0.6 && !rv.arriving && q >= 1) {
          const age = posMs - word.startMs;
          kit.fill.setColor(kit.lit);
          for (let i = 0; i < 7; i++) {
            const sp = sparkAt(i, age, seedNum);
            if (sp.a < 0.02) continue;
            kit.fill.setAlphaf(sp.a * 0.9 * alpha2);
            canvas.drawCircle(nx + sp.dx * R, ny + sp.dy * R, 1.2, kit.fill);
          }
        }
        if (rv.ring > 0.02) {
          kit.stroke.setColor(kit.accent);
          kit.stroke.setAlphaf(rv.ring * 0.8 * alpha2);
          kit.stroke.setStrokeWidth(1);
          canvas.drawCircle(nx, ny, R * 1.9, kit.stroke);
        }

        if (rv.labelOpacity > 0.01) {
          const fs = nfs * rv.scale;
          const font = fontFor(fs, rv.scale > 1.5);
          const width = font.getTextWidth(ni.text);
          const x0 = nx - width / 2;
          const base = ny + labelOffset(fs) + fs * 0.34;
          const state = word && ni.syl && rv.emphasis > 0.05 ? timeline.stateOf(word, posMs, activeLine) : undefined;
          const sylProgress = state?.syllableProgress;
          if (ni.syl && sylProgress && ni.syl.length === sylProgress.length) {
            // real syllable timing: the word fills in syllable by syllable
            kit.fill.setColor(kit.accent);
            kit.fill.setAlphaf(op * rv.labelOpacity * 0.7);
            canvas.drawText(ni.text, x0, base, kit.fill, font);
            let prefix = "";
            ni.syl.forEach((syl, i) => {
              const p = sylProgress[i] ?? 0;
              const left = x0 + font.getTextWidth(prefix);
              const segment = font.getTextWidth(prefix + syl) - (left - x0);
              prefix += syl;
              if (p > 0) drawLit(canvas, kit.fill, kit.lit, ni.text, x0, base, font, left, segment * p, fs, alpha2);
            });
          } else {
            kit.fill.setColor(color);
            kit.fill.setAlphaf(op * rv.labelOpacity);
            canvas.drawText(ni.text, x0, base, kit.fill, font);
          }
        }

        if (L.editing) {
          const p = ni.box;
          const picked = L.selection.has(ni.id);
          kit.stroke.setColor(picked ? kit.lit : ni.manual ? kit.accent : kit.white);
          kit.stroke.setAlphaf(picked ? 0.95 : ni.manual ? 0.5 : 0.16);
          kit.stroke.setStrokeWidth(picked ? 2 : 1);
          canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h), 6, 6), kit.stroke);
          if (ni.locked || ni.grouped || L.linkFrom === ni.id) {
            // small markers: filled square = locked, ring = in a group, big ring = connection starts here
            kit.fill.setColor(kit.white);
            kit.fill.setAlphaf(0.85);
            if (ni.locked) canvas.drawRect(Skia.XYWHRect(p.x - p.w / 2 + 2, p.y - p.h / 2 + 2, 6, 6), kit.fill);
            kit.stroke.setColor(kit.white);
            kit.stroke.setAlphaf(0.85);
            kit.stroke.setStrokeWidth(1.2);
            if (ni.grouped) canvas.drawCircle(p.x + p.w / 2 - 6, p.y - p.h / 2 + 6, 3.5, kit.stroke);
            if (L.linkFrom === ni.id) canvas.drawCircle(ni.x, ni.y, starRadius(ni.fs) * 1.3 + 8, kit.stroke);
          }
        }
        if (rotTot !== 0) canvas.restore();
      }
    };

    // Lay out the first phrases before the first frame, so playback never starts with a long frame.
    layoutFor(0);
    planFor(0);

    const speckBuf = { x: 0, y: 0, r: 0, a: 0 };
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (lastVsyncT > 0) frameStats.pushVsync(t - lastVsyncT);
      lastVsyncT = t;
      if (startT < 0) startT = t;

      const L = live.current;
      const reduced = L.reduced;
      const posMs = player.clock.getPositionMs();
      const running = player.clock.isRunning;
      const changed = L.version !== seenVersion || drag.current !== undefined || camBusy.current || L.editing;
      // Nothing to animate: paused, same position, same settings, no phrase dissolving.
      const settled = !running && posMs === lastPos && !changed && !fading;

      let minDt = frameIntervalMs(L.target, L.profile);
      if (settled) {
        // Only the faint edge-glow breathing is left; skip it entirely under reduced motion.
        if (reduced || !(L.cs.edgeGlow || L.motion.mode === "depth" || L.motion.particles > 0 || L.motion.wobble > 0)) return;
        minDt = Math.max(minDt, 1000 / L.spec.idleFps - 1.5);
      }
      if (lastDrawT >= 0 && t - lastDrawT < minDt) return;

      const d0 = performance.now();
      seenVersion = L.version;
      lastPos = posMs;

      const speed = reduced ? 0 : L.cs.animationSpeed;
      curSec = t / 1000;
      curSpeed = speed;
      const rs = styleFor(L);
      const pick = pickScene(times, posMs, rs);
      let index = pick.index;
      let alpha = pick.alpha;
      if (L.editing) {
        index = index >= 0 ? index : 0;
        alpha = 1;
      }

      if (index !== lastScene) {
        // keep drawing the phrase we just left for a moment, so the map dissolves rather than snaps
        if (lastScene >= 0 && index >= 0 && !L.editing && !reduced) fading = { index: lastScene, at: t };
        else fading = undefined;
        lastScene = index;
      }

      governor.setProfile(L.spec);
      const q = governor.level;

      const bandNow = Math.max(8, Math.round(L.spec.edgeBand * L.cs.edgeReach));
      if (L.cs.color !== colorKey || bandNow !== bandKey) {
        colorKey = L.cs.color;
        bandKey = bandNow;
        accentHex = colorKey;
        litHex = mixHex(colorKey, "#ffffff", 0.55);
        setKitColors(kit, accentHex, litHex);
        kit.edgeShaders = makeEdgeShaders(w, h, colorKey, bandKey);
      }

      const canvas = recorder.beginRecording(rect);
      canvas.drawColor(kit.bg);

      const activeLine = timeline.activeLineIndex(posMs);
      if (activeLine !== lastLine) {
        lastLine = activeLine;
        L.onActiveLine?.(lyrics.lines[activeLine]?.text ?? "");
      }

      // --- optional starfield (off by default) --------------------------------------------------
      if (L.cs.starfield && q >= 1) {
        kit.fill.setColor(kit.white);
        for (const s of stars) {
          const tw = speed > 0 ? 0.65 + 0.35 * Math.sin(t * 0.001 * speed * s.rate + s.phase) : 0.8;
          kit.fill.setAlphaf(s.alpha * tw);
          canvas.drawCircle(s.x, s.y, s.r, kit.fill);
        }
      }

      // --- floating specks (screen space, drawn behind the words) -------------------------------------
      if (L.motion.particles > 0 && q >= 1) {
        const n = q >= 2 ? L.motion.particles : Math.ceil(L.motion.particles / 2);
        kit.fill.setColor(kit.accent);
        for (let i = 0; i < n; i++) {
          const sp = speckAt(i, curSec, seedNum, speed, speckBuf);
          kit.fill.setAlphaf(sp.a);
          canvas.drawCircle(sp.x * w, sp.y * h, sp.r, kit.fill);
        }
      }

      // --- screen edge: a light running around the border (default) or the older soft glow ------------
      // Both are driven by the lyrics' word onsets, never by the audio.
      if (L.cs.edgeGlow) {
        const pulse = reduced ? 0 : onsetEnergy(starts, posMs);
        const present = index >= 0 ? 0.4 + 0.6 * alpha : 0.5;
        if (L.cs.edgeStyle === "line") {
          if (!bGeom || bGeom.w !== w || bGeom.h !== h) bGeom = makeBorderGeom(w, h, 3, 22);
          bs.intensity = L.cs.borderIntensity;
          bs.tail = L.cs.borderTail;
          bs.jump = L.cs.borderJump;
          bs.speed = L.cs.borderSpeed * speed; // 0 under reduced motion or animation speed 0
          bs.width = L.cs.borderWidth;
          const look = borderLook(bGeom, bs, pulse);
          const gain = present * Math.min(1.5, L.cs.glow);
          // faint ring: the border is always a continuous line, the light travels along it
          kit.line.setColor(kit.accent);
          kit.line.setAlphaf(Math.min(1, look.ringAlpha * gain));
          kit.line.setStrokeWidth(Math.max(1, bs.width * 0.4));
          const rr = Skia.XYWHRect(bGeom.inset, bGeom.inset, w - bGeom.inset * 2, h - bGeom.inset * 2);
          canvas.drawRRect(Skia.RRectXY(rr, bGeom.radius, bGeom.radius), kit.line);
          if (L.cs.glow > 0) {
            const headD = (reduced ? 0 : headPhase(starts, posMs, curSec, bs)) * bGeom.perimeter;
            const n = tailSegments(look.tailPx, q >= 2 ? 8 : q === 1 ? 16 : 28, q >= 2 ? 120 : 60);
            const stepPx = look.tailPx / n;
            const headA = Math.min(1, look.headAlpha * gain);
            const emN = kit.emColors.length - 1;
            pointAt(bGeom, headD, bp0);
            for (let j = 0; j < n; j++) {
              pointAt(bGeom, headD - (j + 1) * stepPx, bp1);
              const u = 1 - j / n;
              const a = tailAlpha(j, n, headA);
              if (a > 0.01) {
                // brighter and thicker near the head, thinning to the ring width at the far end
                kit.line.setColor(kit.emColors[Math.round(u * u * emN)] ?? kit.accent);
                kit.line.setAlphaf(a);
                kit.line.setStrokeWidth(bs.width * 0.4 + (look.width - bs.width * 0.4) * u);
                const dx = bp0.x - bp1.x;
                const dy = bp0.y - bp1.y;
                const len = Math.hypot(dx, dy) || 1;
                // end 0.5 px past the next point so neighbouring segments overlap and leave no seam
                canvas.drawLine(bp0.x + (dx / len) * 0.4, bp0.y + (dy / len) * 0.4, bp1.x - (dx / len) * 0.5, bp1.y - (dy / len) * 0.5, kit.line);
                if (q >= 2 && j < n * 0.35) {
                  kit.lineGlow.setColor(kit.accent);
                  kit.lineGlow.setAlphaf(a * 0.5);
                  kit.lineGlow.setStrokeWidth(look.width * 2.6);
                  canvas.drawLine(bp0.x, bp0.y, bp1.x, bp1.y, kit.lineGlow);
                }
              }
              bp0.x = bp1.x;
              bp0.y = bp1.y;
            }
            // the head itself: a small bright point with a soft halo
            pointAt(bGeom, headD, bp1);
            if (q >= 2) {
              kit.glowWide.setColor(kit.accent);
              kit.glowWide.setAlphaf(Math.min(0.8, headA * 0.55));
              canvas.drawCircle(bp1.x, bp1.y, look.width * 2.4, kit.glowWide);
            }
            kit.fill.setColor(kit.lit);
            kit.fill.setAlphaf(headA);
            canvas.drawCircle(bp1.x, bp1.y, look.width * 0.62, kit.fill);
          }
        } else {
          const band = bandKey;
          const base = index >= 0 ? 0.3 + 0.55 * pulse : 0.12;
          const breathe = speed > 0 ? 0.06 * Math.sin(t * 0.002 * speed) : 0;
          const intensity = Math.max(0, Math.min(1, base * (0.4 + 0.6 * (index >= 0 ? alpha : 1)) * Math.min(1.5, L.cs.glow) + breathe));
          const rects = [
            [0, 0, band, h],
            [w - band, 0, band, h],
            [0, 0, w, band],
            [0, h - band, w, band],
          ] as const;
          for (let i = 0; i < 4; i++) {
            const sh = kit.edgeShaders[i];
            const r = rects[i];
            if (!sh || !r) continue;
            kit.fill.setShader(sh);
            kit.fill.setAlphaf(intensity);
            canvas.drawRect(Skia.XYWHRect(r[0], r[1], r[2], r[3]), kit.fill);
          }
          kit.fill.setShader(null);
        }
      }

      // The camera (zoom and pan) applies to the words, not to the screen-edge glow.
      const view = cam.current;
      const moved = view.zoom !== 1 || view.panX !== 0 || view.panY !== 0;
      if (moved) {
        canvas.save();
        canvas.translate(w / 2 + view.panX * w, h / 2 + view.panY * h);
        canvas.scale(view.zoom, view.zoom);
        canvas.translate(-w / 2, -h / 2);
      }
      if (L.editing && L.grid.enabled) drawGrid(canvas, kit, w, h, L.safe, L.grid.size);
      if (fading) {
        const k = 1 - (t - fading.at) / CROSSFADE_MS;
        if (k > 0.01) drawScene(canvas, fading.index, k, posMs, activeLine, L, rs, q);
        else fading = undefined;
      }
      if (index >= 0) drawScene(canvas, index, alpha, posMs, activeLine, L, rs, q);
      const dg = drag.current;
      if (L.editing && dg) {
        const sw = Math.max(1, w - L.safe.left - L.safe.right);
        const sh = Math.max(1, h - L.safe.top - L.safe.bottom);
        kit.stroke.setColor(kit.lit);
        kit.stroke.setAlphaf(0.5);
        kit.stroke.setStrokeWidth(1);
        for (const gx of dg.guideX) canvas.drawLine(L.safe.left + gx * sw, 0, L.safe.left + gx * sw, h, kit.stroke);
        for (const gy of dg.guideY) canvas.drawLine(0, L.safe.top + gy * sh, w, L.safe.top + gy * sh, kit.stroke);
      }
      if (moved) canvas.restore();

      picture.value = recorder.finishRecordingAsPicture();

      const drawMs = performance.now() - d0;

      // Spend leftover time laying out the NEXT phrase now, one phrase per frame, never in the frame that needs it.
      if (!L.editing && index + 1 < scenes.length && drawMs < 4) planFor(index + 1);

      // --- measurement ----------------------------------------------------------------------------
      if (!settled) {
        if (lastStatT >= 0) frameStats.pushFrame(t - lastStatT, drawMs);
        lastStatT = t;
        drawEma = drawEma * 0.9 + drawMs * 0.1;
        const budget = Math.max(minDt + 1.5, frameStats.vsyncMs() || 16.7);
        governor.update(drawEma, budget, t);
      } else {
        lastStatT = -1; // the first frame after an idle stretch must not count as a long frame
      }
      lastDrawT = t;
      if (t - lastPublishT > 500) {
        lastPublishT = t;
        const expected = minDt > 0 ? minDt + 1.5 : 0;
        publishPerf(frameStats.snapshot(expected), governor.level, (t - startT) / 1000);
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      stopPerf();
      cache.layouts.clear();
      cache.plans.clear();
      kit.fonts.clear();
    };
  }, [size.w, size.h, scenes, times, starts, prevStart, timeline, wordMap, syllableText, lyrics, track.id, density, picture]);

  // ---- editing gestures ---------------------------------------------------------------------------
  // One finger on a word moves the selection (a drag is one undo step). One finger on empty space pans.
  // Two fingers zoom and pan. A tap selects; with "Several" on, a tap adds or removes a word.
  const gest = useRef<
    | { kind: "none" }
    | { kind: "node"; ids: string[]; hit: string; sx: number; sy: number; moved: boolean; nx: number; ny: number }
    | { kind: "pan"; lx: number; ly: number; moved: boolean }
    | { kind: "pinch"; dist: number; mx: number; my: number }
  >({ kind: "none" });

  const toWorld = (px: number, py: number): { x: number; y: number } => {
    const v = cam.current;
    return { x: size.w / 2 + (px - size.w / 2 - v.panX * size.w) / v.zoom, y: size.h / 2 + (py - size.h / 2 - v.panY * size.h) / v.zoom };
  };
  const hit = (x: number, y: number): PlacedNode | undefined => {
    let best: PlacedNode | undefined;
    let bestD = Infinity;
    const slack = 14 / cam.current.zoom;
    for (const n of placedRef.current.nodes) {
      const dx = Math.max(Math.abs(x - n.x) - n.w / 2, 0);
      const dy = Math.max(Math.abs(y - n.y) - n.h / 2, 0);
      const d = Math.hypot(dx, dy);
      if (d < slack && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };
  const safeSize = () => ({ sw: Math.max(1, size.w - live.current.safe.left - live.current.safe.right), sh: Math.max(1, size.h - live.current.safe.top - live.current.safe.bottom) });

  /** Turn a raw finger movement into the movement to preview: snapped to the grid or to alignment guides. */
  const previewDelta = (ids: string[], rawDx: number, rawDy: number): DragState => {
    const L = live.current;
    const { sw, sh } = safeSize();
    const pos = sceneBridge.pos;
    const movable = expandSelection(L.comp, ids).filter((id) => pos[id] && !getXform(L.comp, id).locked);
    let nx = rawDx / sw;
    let ny = rawDy / sh;
    const first = movable[0];
    let guideX: number[] = [];
    let guideY: number[] = [];
    if (first) {
      const a = pos[first] as Pos;
      if (L.comp.grid.snap) {
        const s = snapPoint({ x: a.x + nx, y: a.y + ny }, L.comp.grid);
        nx = s.x - a.x;
        ny = s.y - a.y;
      }
      const moving: PosMap = {};
      const others: PosMap = {};
      for (const [id, p] of Object.entries(pos)) {
        if (movable.includes(id)) moving[id] = { x: p.x + nx, y: p.y + ny };
        else others[id] = p;
      }
      const g = guidesFor(moving, others);
      if (!L.comp.grid.snap) {
        nx += g.snapDx;
        ny += g.snapDy;
      }
      guideX = g.xs;
      guideY = g.ys;
    }
    return { ids: new Set(movable), dx: nx * sw, dy: ny * sh, guideX, guideY };
  };

  const tapNode = (id: string) => {
    const L = live.current;
    const ed0 = editorStore.get();
    if (ed0.linkFrom) {
      if (ed0.linkFrom !== id) editor.apply(linkNodes(editor.current(), ed0.linkFrom, id));
      editor.setLinkFrom(undefined);
      return;
    }
    if (ed0.multi) editor.toggle(id);
    else editor.select(L.selection.has(id) && L.selection.size === 1 ? [] : [id]);
  };

  const onGrant = (e: GestureResponderEvent) => {
    const t = e.nativeEvent.touches;
    camBusy.current = false;
    if (t.length >= 2) {
      const a = t[0];
      const b = t[1];
      if (a && b) gest.current = { kind: "pinch", dist: Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY) || 1, mx: (a.locationX + b.locationX) / 2, my: (a.locationY + b.locationY) / 2 };
      camBusy.current = true;
      drag.current = undefined;
      return;
    }
    const px = e.nativeEvent.locationX;
    const py = e.nativeEvent.locationY;
    const wp = toWorld(px, py);
    const n = hit(wp.x, wp.y);
    if (n) {
      const sel = editorStore.get().selection;
      const ids = sel.includes(n.id) ? sel : editorStore.get().multi ? [...sel, n.id] : [n.id];
      gest.current = { kind: "node", ids, hit: n.id, sx: px, sy: py, moved: false, nx: 0, ny: 0 };
    } else {
      gest.current = { kind: "pan", lx: px, ly: py, moved: false };
    }
  };

  const onMove = (e: GestureResponderEvent) => {
    const t = e.nativeEvent.touches;
    const g = gest.current;
    if (t.length >= 2) {
      const a = t[0];
      const b = t[1];
      if (!a || !b) return;
      const dist = Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY) || 1;
      const mx = (a.locationX + b.locationX) / 2;
      const my = (a.locationY + b.locationY) / 2;
      let v = cam.current;
      if (g.kind === "pinch") {
        v = zoomAt(v, dist / g.dist, mx / size.w, my / size.h);
        v = panBy(v, (mx - g.mx) / size.w, (my - g.my) / size.h);
      }
      cam.current = v;
      camBusy.current = true;
      drag.current = undefined;
      gest.current = { kind: "pinch", dist, mx, my };
      return;
    }
    const px = e.nativeEvent.locationX;
    const py = e.nativeEvent.locationY;
    if (g.kind === "node") {
      const dx = (px - g.sx) / cam.current.zoom;
      const dy = (py - g.sy) / cam.current.zoom;
      if (!g.moved && Math.hypot(dx, dy) < 6) return;
      if (!g.moved && !editorStore.get().selection.includes(g.hit)) editor.select(g.ids);
      const d = previewDelta(g.ids, dx, dy);
      const { sw, sh } = safeSize();
      drag.current = d;
      gest.current = { ...g, moved: true, nx: d.dx / sw, ny: d.dy / sh };
    } else if (g.kind === "pan") {
      const dx = px - g.lx;
      const dy = py - g.ly;
      if (!g.moved && Math.hypot(dx, dy) < 6) return;
      cam.current = panBy(cam.current, dx / size.w, dy / size.h);
      camBusy.current = true;
      gest.current = { kind: "pan", lx: px, ly: py, moved: true };
    }
    // a pinch that is down to one finger waits until all fingers lift
  };

  const onRelease = () => {
    const g = gest.current;
    gest.current = { kind: "none" };
    drag.current = undefined;
    if (g.kind === "node") {
      if (g.moved) editor.apply(moveBy(editor.current(), g.ids, { x: g.nx, y: g.ny }, sceneBridge.pos));
      else tapNode(g.hit);
    } else if (g.kind === "pan") {
      if (g.moved) editor.setView(cam.current);
      else {
        editor.setLinkFrom(undefined);
        if (!editorStore.get().multi) editor.select([]);
      }
    } else if (g.kind === "pinch") {
      editor.setView(clampView(cam.current));
    }
    camBusy.current = false;
  };

  return (
    <View
      style={[{ flex: 1, backgroundColor: BG }, style]}
      onLayout={(e) => setSize({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}
      onStartShouldSetResponder={() => live.current.editing}
      onMoveShouldSetResponder={() => live.current.editing}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={() => {
        gest.current = { kind: "none" };
        drag.current = undefined;
        camBusy.current = false;
      }}
      accessibilityLabel="Constellation lyrics visualization. The current lyric is also shown as text."
    >
      <Canvas style={{ flex: 1 }} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
      {perf.overlay ? <PerfOverlay target={perf.targetFps} profile={perf.profile} /> : null}
    </View>
  );
}

/** Re-render only when the caption changes or a setting does; the view itself is otherwise redrawn by the frame loop. */
export const ConstellationView = React.memo(ConstellationViewImpl);

/** Live readout. Subscribes to the throttled meter (about 2 updates per second), never to frames. */
function PerfOverlay({ target, profile }: { target: FpsTarget; profile: PerfProfile }) {
  const r = useStore(perfStore);
  const s = r.snapshot;
  const d = describeTarget(target, profile, s.displayHz);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 8, top: 8, padding: 6, borderRadius: 6, backgroundColor: "rgba(0,0,0,0.6)" }}>
      <Text style={OVERLAY_TEXT}>{s.frames > 0 ? `${s.avgFps.toFixed(0)} fps drawn · 1% low ${s.lowFps.toFixed(0)}` : "measuring…"}</Text>
      <Text style={OVERLAY_TEXT}>{`display ≈ ${s.displayHz ?? "?"} Hz · target ${d.requested}`}</Text>
      <Text style={OVERLAY_TEXT}>{`draw ${s.drawAvgMs.toFixed(1)} ms (p95 ${s.drawP95Ms.toFixed(1)}) · dropped ${s.droppedPct.toFixed(1)}%`}</Text>
      <Text style={OVERLAY_TEXT}>{`quality step ${r.level}/2 · ${profile}`}</Text>
    </View>
  );
}
const OVERLAY_TEXT = { color: "#d8e0ff", fontSize: 10, fontVariant: ["tabular-nums" as const] };

/** Draw `text` in the lit color, visible only inside [clipLeft, clipLeft + clipWidth] so the fill sweeps across the word. */
function drawLit(canvas: SkCanvas, paint: SkPaint, lit: Rgba, text: string, textX: number, baseline: number, font: SkFont, clipLeft: number, clipWidth: number, fs: number, alpha: number): void {
  canvas.save();
  canvas.clipRect(Skia.XYWHRect(clipLeft, baseline - fs * 1.1, clipWidth, fs * 1.6), ClipOp.Intersect, true);
  paint.setColor(lit);
  paint.setAlphaf(Math.min(1, 0.98 * alpha));
  canvas.drawText(text, textX, baseline, paint, font);
  canvas.restore();
}

/** Faint grid over the safe area (cell = a fraction of the area), so words can be lined up by eye. */
function drawGrid(canvas: SkCanvas, kit: Kit, w: number, h: number, safe: Insets, cell: number): void {
  const x0 = safe.left;
  const y0 = safe.top;
  const sw = Math.max(1, w - safe.left - safe.right);
  const sh = Math.max(1, h - safe.top - safe.bottom);
  const step = Math.max(0.02, cell);
  kit.stroke.setColor(kit.white);
  kit.stroke.setAlphaf(0.1);
  kit.stroke.setStrokeWidth(1);
  for (let f = 0; f <= 1.0001; f += step) {
    canvas.drawLine(x0 + f * sw, y0, x0 + f * sw, y0 + sh, kit.stroke);
    canvas.drawLine(x0, y0 + f * sh, x0 + sw, y0 + f * sh, kit.stroke);
  }
}

/** A four-point sparkle of radius 1 centered on the origin. */
function makeStarPath(): SkPath {
  const k = (0.26 * Math.SQRT1_2).toFixed(4);
  const d = `M0 -1 L${k} -${k} L1 0 L${k} ${k} L0 1 L-${k} ${k} L-1 0 L-${k} -${k} Z`;
  const p = Skia.Path.MakeFromSVGString(d);
  if (!p) throw new Error("star path failed");
  return p;
}

function makeKit(w: number, h: number, band: number): Kit {
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setStyle(PaintStyle.Stroke);
  stroke.setStrokeWidth(1.1);
  const glowSoft = Skia.Paint();
  glowSoft.setAntiAlias(true);
  glowSoft.setStyle(PaintStyle.Stroke);
  glowSoft.setStrokeWidth(5);
  glowSoft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 5, true));
  const glowWide = Skia.Paint();
  glowWide.setAntiAlias(true);
  glowWide.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 10, true));
  const line = Skia.Paint();
  line.setAntiAlias(true);
  line.setStyle(PaintStyle.Stroke);
  line.setStrokeCap(StrokeCap.Butt);
  const lineGlow = Skia.Paint();
  lineGlow.setAntiAlias(true);
  lineGlow.setStyle(PaintStyle.Stroke);
  lineGlow.setStrokeCap(StrokeCap.Round);
  lineGlow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 6, true));
  const kit: Kit = {
    fonts: new Map(),
    bg: Skia.Color(BG),
    white: Skia.Color("#ffffff"),
    accent: Skia.Color("#e6d3a3"),
    lit: Skia.Color("#fff6dc"),
    emColors: [],
    fill,
    stroke,
    glowSoft,
    glowWide,
    line,
    lineGlow,
    edgeShaders: makeEdgeShaders(w, h, "#e6d3a3", band),
    star: makeStarPath(),
  };
  setKitColors(kit, "#e6d3a3", "#fff6dc");
  return kit;
}

/** Parse colors once when the accent changes, so frames never parse color strings. */
function setKitColors(kit: Kit, accentHex: string, litHex: string): void {
  kit.accent = Skia.Color(accentHex);
  kit.lit = Skia.Color(litHex);
  kit.emColors = Array.from({ length: EM_STEPS + 1 }, (_, i) => Skia.Color(mixHex(accentHex, litHex, i / EM_STEPS)));
}

function makeEdgeShaders(w: number, h: number, hex: string, band: number): SkShader[] {
  const colors = [Skia.Color(hex), Skia.Color(mixHex(hex, BG, 0.72)), Skia.Color(BG)];
  const stops = [0, 0.25, 1];
  const g = (x0: number, y0: number, x1: number, y1: number) => Skia.Shader.MakeLinearGradient({ x: x0, y: y0 }, { x: x1, y: y1 }, colors, stops, TileMode.Clamp);
  return [g(0, 0, band, 0), g(w, 0, w - band, 0), g(0, 0, 0, band), g(0, h, 0, h - band)];
}

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
  rate: number;
}

function makeStars(seed: number, w: number, h: number): Star[] {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const count = Math.round(Math.min(110, (w * h) / 5200));
  return Array.from({ length: count }, () => ({
    x: rng() * w,
    y: rng() * h,
    r: 0.5 + rng() * 1.1,
    alpha: 0.12 + rng() * 0.32,
    phase: rng() * 6.28,
    rate: 0.6 + rng() * 1.6,
  }));
}

export type { ConstellationSettings };
