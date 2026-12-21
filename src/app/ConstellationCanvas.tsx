import { buildScenes } from "@/core/constellation/graph";
import { labelOffset, starRadius } from "@/core/constellation/growth";
import { layoutScene, type LayoutInput } from "@/core/constellation/layout";
import { hashSeed, mulberry32 } from "@/core/constellation/rng";
import { DEFAULT_REVEAL, onsetEnergy, pickScene, revealEdge, revealNode, sceneTimes, type RevealNode, type RevealStyle } from "@/core/constellation/reveal";
import type { EdgeKind, Insets, LayoutResult } from "@/core/constellation/types";
import { anticipationTimings } from "@/core/lyrics/style";
import type { LyricsTimeline, TimedWord } from "@/core/lyrics/timeline";
import type { Lyrics } from "@/core/lyrics/types";
import { borderLook, headPhase, makeBorderGeom, pointAt, tailAlpha, tailSegments, type BorderGeom, type BorderSettings } from "@/core/motion/borderLight";
import { depthOf, depthTransform, sparkAt, speckAt, wobbleInto, wobblePhase, type DepthXform, type WobblePhase } from "@/core/motion/depth";
import { frameIntervalMs, PROFILES, QualityGovernor } from "@/core/perf/profiles";
import type { PlaybackClock } from "@/core/playback/clock";
import type { Track } from "@/core/providers/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { frameStats, publishPerf, stopPerf } from "./perfMeter";
import { settingsStore } from "./settings";
import { useStore } from "./store";

/**
 * The constellation on a 2D canvas: each phrase starts in the middle of the screen and grows outward, one word at a
 * time as it is sung. Timing comes only from the lyrics (real, or estimated and labelled as such in the UI).
 * The border light and the edge pulse follow when words are sung; they never listen to the audio.
 */

const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
const EM_STEPS = 16;
const CROSSFADE_MS = 420;
const STAR_D = (() => {
  const k = (0.26 * Math.SQRT1_2).toFixed(4);
  return `M0 -1 L${k} -${k} L1 0 L${k} ${k} L0 1 L-${k} ${k} L-1 0 L-${k} -${k} Z`;
})();

type RGB = readonly [number, number, number];
const hexRgb = (hex: string): RGB => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1] as string, 16) : 0xe6d3a3;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
const css = (c: RGB, a = 1): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

interface NodeInfo {
  id: string;
  text: string;
  x: number;
  y: number;
  fs: number;
  word: TimedWord | undefined;
  prev: number | undefined;
  syl: string[] | undefined;
  z: number;
  wb: WobblePhase;
}
interface EdgeInfo {
  kind: EdgeKind;
  later: TimedWord | undefined;
  laterPrev: number | undefined;
  sx: number;
  sy: number;
  fx: number;
  fy: number;
  ai: number;
  bi: number;
}
interface Plan {
  nodes: NodeInfo[];
  edges: EdgeInfo[];
  xf: DepthXform[];
}

export interface ConstellationCanvasProps {
  track: Track;
  lyrics: Lyrics;
  timeline: LyricsTimeline;
  clock: PlaybackClock;
}

export function ConstellationCanvas({ track, lyrics, timeline, clock }: ConstellationCanvasProps) {
  const st = useStore(settingsStore);
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const cs = st.constellation;
  const growth = cs.layout === "growth";
  const density = cs.layout === "neural" ? "dense" : cs.density;
  // Bigger windows get a bit more breathing room around the words
  const safe: Insets = useMemo(() => {
    const m = Math.round(Math.min(size.w, size.h) * 0.05);
    return growth ? { top: 44 + m, right: 22 + m, bottom: 44 + m, left: 22 + m } : { top: 28 + m, right: 18 + m, bottom: 28 + m, left: 18 + m };
  }, [growth, size.w, size.h]);

  const scenes = useMemo(() => buildScenes(lyrics, growth ? { density, targetWords: 9, maxWords: 14 } : { density }), [lyrics, density, growth]);
  const wordMap = useMemo(() => new Map<string, TimedWord>(timeline.words.map((w) => [w.id, w])), [timeline]);
  const times = useMemo(() => scenes.map((s) => sceneTimes(s, wordMap)), [scenes, wordMap]);
  const starts = useMemo(() => timeline.words.map((w) => w.startMs).sort((a, b) => a - b), [timeline]);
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

  // What the frame loop reads that can change without restarting it
  const live = useRef({ st, cs, safe, version: 0 });
  live.current = { st, cs, safe, version: live.current.version + 1 };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) }));
    ro.observe(el);
    setSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const { w, h } = size;
    const cv = canvas.current;
    if (!cv || w < 40 || h < 40) return;
    const ctx = cv.getContext("2d", { alpha: false });
    if (!ctx) return;
    const dprCap = live.current.st.perf.profile === "performance" ? 1.25 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const seedNum = hashSeed(track.id);
    const starPath = new Path2D(STAR_D);
    const governor = new QualityGovernor(PROFILES[live.current.st.perf.profile]);
    frameStats.reset();

    // field of faint stars (optional)
    const rng = mulberry32(seedNum ^ 0x9e3779b9);
    const stars = Array.from({ length: Math.round(Math.min(220, (w * h) / 7000)) }, () => ({ x: rng() * w, y: rng() * h, r: 0.5 + rng() * 1.1, a: 0.12 + rng() * 0.32, ph: rng() * 6.28, rate: 0.6 + rng() * 1.6 }));

    let accentKey = "";
    let accent: RGB = [230, 211, 163];
    let lit: RGB = [255, 246, 220];
    let emColors: string[] = [];
    const setColors = (hex: string) => {
      accentKey = hex;
      accent = hexRgb(hex);
      lit = mix(accent, [255, 255, 255], 0.55);
      emColors = Array.from({ length: EM_STEPS + 1 }, (_, i) => css(mix(accent, lit, i / EM_STEPS)));
    };
    setColors(live.current.cs.color);

    let raf = 0;
    let lastVsync = 0;
    let lastDraw = -1;
    let lastStat = -1;
    let startT = -1;
    let lastPublish = 0;
    let drawEma = 2;
    let lastScene = -1;
    let fading: { index: number; at: number } | undefined;
    let seenVersion = -1;
    let lastPos = -1;
    let bGeom: BorderGeom | undefined;
    const bs: BorderSettings = { intensity: 0, tail: 0, jump: 0, speed: 0, width: 0 };
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 0, y: 0 };
    const speck = { x: 0, y: 0, r: 0, a: 0 };

    const measureFor = (fs: number, bold: boolean) => {
      ctx.font = `${bold ? "700" : "400"} ${fs}px ${FONT}`;
    };

    const cache = { key: "", layouts: new Map<number, LayoutResult>(), plans: new Map<number, Plan>() };
    const layoutFor = (index: number): LayoutResult | undefined => {
      const L = live.current;
      const scene = scenes[index];
      if (!scene) return undefined;
      const key = `${L.cs.layout}|${L.cs.fontScale}|${L.cs.lineReach}|${density}|${w}x${h}|${L.safe.top}|${L.safe.left}`;
      if (cache.key !== key) {
        cache.key = key;
        cache.layouts.clear();
        cache.plans.clear();
      }
      let r = cache.layouts.get(index);
      if (!r) {
        const input: LayoutInput = {
          nodes: scene.nodes,
          edges: scene.edges,
          kind: L.cs.layout,
          width: w,
          height: h,
          seed: hashSeed(`${track.id}#${scene.index}`),
          safe: L.safe,
          // a desktop window is read from farther away than a phone, so words start a bit larger
          fontScale: L.cs.fontScale * 1.35,
          density,
          measure: (text, fs) => {
            measureFor(fs, false);
            return ctx.measureText(text).width;
          },
          maxFontSize: Math.round(Math.max(34, Math.min(w, h) * 0.07)),
          growthMaxFontSize: Math.round(Math.max(24, Math.min(w, h) * 0.05)),
        };
        r = layoutScene(input);
        cache.layouts.set(index, r);
      }
      return r;
    };

    const buildPlan = (index: number): Plan | undefined => {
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
      for (const n of layout.nodes) {
        if (n.hidden) continue;
        const baseFs = isGrowth ? n.fontSize : Math.max(10, n.fontSize / 1.7);
        const info: NodeInfo = { id: n.id, text: texts.get(n.id) ?? "", x: n.x, y: n.y - labelOffset(baseFs), fs: baseFs, word: wordMap.get(n.id), prev: prevStart.get(n.id), syl: syllableText.get(n.id), z: depthOf(n.id, seedNum), wb: wobblePhase(n.id, seedNum) };
        byId.set(n.id, info);
        nodes.push(info);
      }
      const order = new Map(scene.nodes.map((n, i) => [n.id, i] as const));
      nodes.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      const maxLen = L.cs.lineReach >= 1 ? Infinity : L.cs.lineReach * Math.hypot(sw, sh);
      const indexOf = new Map(nodes.map((n, i) => [n.id, i] as const));
      const edges: EdgeInfo[] = [];
      for (const e of layout.edges) {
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
        } else if (!b.word && a.word) later = undefined;
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        const len = Math.hypot(dx, dy);
        const g0 = starRadius(first.fs) * 1.3 + 2;
        const g1 = starRadius(second.fs) * 1.3 + 2;
        if (len < g0 + g1 + 4 || len > maxLen) continue;
        const ux = dx / len;
        const uy = dy / len;
        edges.push({ kind: e.kind, later, laterPrev: later ? prevStart.get(later.id) : undefined, sx: first.x + ux * g0, sy: first.y + uy * g0, fx: second.x - ux * g1, fy: second.y - uy * g1, ai: indexOf.get(first.id) ?? 0, bi: indexOf.get(second.id) ?? 0 });
      }
      return { nodes, edges, xf: nodes.map(() => ({ dx: 0, dy: 0, scale: 1, alpha: 1, rot: 0 })) };
    };
    const planFor = (index: number): Plan | undefined => {
      layoutFor(index);
      let p = cache.plans.get(index);
      if (!p) {
        p = buildPlan(index);
        if (p) cache.plans.set(index, p);
      }
      return p;
    };

    const styleFor = (): RevealStyle => {
      const L = live.current;
      const lead = anticipationTimings(L.st.sync.anticipationMs);
      const g = L.cs.layout === "growth";
      if (L.st.reducedMotion) return { ...DEFAULT_REVEAL, ...lead, bigScale: g ? 1.8 : 1.3, popMs: 1, settleMs: 1 };
      return { ...DEFAULT_REVEAL, ...lead, bigScale: g ? L.st.motion.popSize : Math.min(1.7, L.st.motion.popSize), settleMs: L.cs.pastFadeMs };
    };

    const halo = (x: number, y: number, r: number, a: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, css(accent, a));
      g.addColorStop(1, css(accent, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };

    let curSec = 0;
    let curSpeed = 1;

    const drawScene = (index: number, alpha: number, posMs: number, rs: RevealStyle, q: number): void => {
      if (alpha < 0.01) return;
      const plan = planFor(index);
      if (!plan) return;
      const L = live.current;
      const glowAmt = L.cs.glow;
      const sw = Math.max(1, w - L.safe.left - L.safe.right);
      const sh = Math.max(1, h - L.safe.top - L.safe.bottom);
      const depthOn = L.st.motion.mode === "depth" && L.st.motion.intensity > 0;
      const wobbleOn = L.st.motion.wobble > 0 && curSpeed > 0;
      const shifted = depthOn || wobbleOn;
      if (shifted) {
        for (let i = 0; i < plan.nodes.length; i++) {
          const ni = plan.nodes[i] as NodeInfo;
          const x = plan.xf[i] as DepthXform;
          if (depthOn) depthTransform(ni.z, curSec, L.st.motion, curSpeed, x);
          else {
            x.dx = 0;
            x.dy = 0;
            x.scale = 1;
            x.alpha = 1;
            x.rot = 0;
          }
          if (wobbleOn) wobbleInto(x, ni.wb, curSec, L.st.motion.wobble, curSpeed);
        }
      }

      // connections
      ctx.lineCap = "round";
      for (const e0 of plan.edges) {
        if (!e0.later) continue;
        let { sx, sy, fx, fy } = e0;
        if (shifted) {
          const a = plan.xf[e0.ai];
          const b = plan.xf[e0.bi];
          if (a && b) {
            sx += a.dx * sw;
            sy += a.dy * sh;
            fx += b.dx * sw;
            fy += b.dy * sh;
          }
        }
        const re = revealEdge(e0.later, e0.laterPrev, e0.kind, posMs, rs);
        const op = re.opacity * alpha;
        if (op < 0.02 || re.progress < 0.01) continue;
        const ex = sx + (fx - sx) * re.progress;
        const ey = sy + (fy - sy) * re.progress;
        if (q >= 2 && re.glow > 0.05) {
          ctx.strokeStyle = css(accent, Math.min(1, re.glow * 0.4 * glowAmt) * alpha);
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
        ctx.strokeStyle = css(re.progress < 1 ? lit : accent, Math.min(1, op));
        ctx.lineWidth = e0.kind === "sequential" ? 1.1 : 0.8;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        if (re.progress < 1) {
          ctx.fillStyle = css(lit, Math.min(1, op));
          ctx.beginPath();
          ctx.arc(ex, ey, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // stars and labels
      for (let k = 0; k < plan.nodes.length; k++) {
        const ni = plan.nodes[k] as NodeInfo;
        const xd = shifted ? plan.xf[k] : undefined;
        const word = ni.word;
        if (!word) continue;
        const nx = ni.x + (xd ? xd.dx * sw : 0);
        const ny = ni.y + (xd ? xd.dy * sh : 0);
        const nfs = ni.fs * (xd ? xd.scale : 1);
        const alpha2 = alpha * (xd ? xd.alpha : 1);
        const rv: RevealNode = revealNode(word, ni.prev, posMs, rs);
        if (!rv.visible) continue;
        const rot = xd ? xd.rot : 0;
        if (rot !== 0) {
          ctx.save();
          ctx.translate(nx, ny);
          ctx.rotate((rot * Math.PI) / 180);
          ctx.translate(-nx, -ny);
        }
        const op = Math.min(1, rv.opacity) * alpha2;
        const R = starRadius(nfs) * 1.3 * rv.starScale;
        const color = emColors[Math.max(0, Math.min(EM_STEPS, Math.round(rv.emphasis * EM_STEPS)))] as string;

        if (rv.emphasis > 0.05 && !rv.arriving && q >= 1) {
          if (q >= 2) halo(nx, ny, R * 2.6, Math.min(0.75, rv.emphasis * 0.45 * glowAmt) * alpha2);
          else {
            ctx.fillStyle = css(accent, Math.min(0.2, rv.emphasis * 0.12 * glowAmt) * alpha2);
            ctx.beginPath();
            ctx.arc(nx, ny, R * 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.save();
        ctx.translate(nx, ny);
        ctx.scale(R, R);
        ctx.globalAlpha = op;
        ctx.fillStyle = color;
        ctx.fill(starPath);
        ctx.restore();

        if (L.cs.particles && rv.emphasis > 0.6 && !rv.arriving && q >= 1) {
          const age = posMs - word.startMs;
          ctx.fillStyle = css(lit, 1);
          for (let i = 0; i < 7; i++) {
            const sp = sparkAt(i, age, seedNum);
            if (sp.a < 0.02) continue;
            ctx.globalAlpha = Math.min(1, sp.a * 0.9 * alpha2);
            ctx.beginPath();
            ctx.arc(nx + sp.dx * R, ny + sp.dy * R, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        if (rv.ring > 0.02) {
          ctx.strokeStyle = css(accent, rv.ring * 0.8 * alpha2);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(nx, ny, R * 1.9, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (rv.labelOpacity > 0.01) {
          const fs = nfs * rv.scale;
          const bold = rv.scale > 1.5;
          measureFor(fs, bold);
          const width = ctx.measureText(ni.text).width;
          const x0 = nx - width / 2;
          const base = ny + labelOffset(fs) + fs * 0.34;
          const state = ni.syl && rv.emphasis > 0.05 ? timeline.stateOf(word, posMs, -1) : undefined;
          const prog = state?.syllableProgress;
          ctx.textBaseline = "alphabetic";
          if (ni.syl && prog && ni.syl.length === prog.length) {
            ctx.fillStyle = css(accent, op * rv.labelOpacity * 0.7);
            ctx.fillText(ni.text, x0, base);
            let prefix = "";
            ni.syl.forEach((syl, i) => {
              const p = prog[i] ?? 0;
              const left = x0 + ctx.measureText(prefix).width;
              const seg = ctx.measureText(prefix + syl).width - (left - x0);
              prefix += syl;
              if (p > 0) {
                ctx.save();
                ctx.beginPath();
                ctx.rect(left, base - fs * 1.1, seg * p, fs * 1.6);
                ctx.clip();
                ctx.fillStyle = css(lit, op * rv.labelOpacity);
                ctx.fillText(ni.text, x0, base);
                ctx.restore();
              }
            });
          } else {
            ctx.globalAlpha = Math.min(1, op * rv.labelOpacity);
            ctx.fillStyle = color;
            ctx.fillText(ni.text, x0, base);
            ctx.globalAlpha = 1;
          }
        }
        if (rot !== 0) ctx.restore();
      }
    };

    layoutFor(0);
    planFor(0);

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (lastVsync > 0) frameStats.pushVsync(t - lastVsync);
      lastVsync = t;
      if (startT < 0) startT = t;

      const L = live.current;
      const reduced = L.st.reducedMotion;
      const spec = PROFILES[L.st.perf.profile];
      const posMs = clock.getPositionMs();
      const running = clock.isRunning;
      const changed = L.version !== seenVersion;
      const settled = !running && posMs === lastPos && !changed && !fading;

      let minDt = frameIntervalMs(L.st.perf.targetFps, L.st.perf.profile);
      if (settled) {
        if (reduced || !(L.cs.edgeGlow || L.st.motion.mode === "depth" || L.cs.particles || L.st.motion.wobble > 0)) return;
        minDt = Math.max(minDt, 1000 / spec.idleFps - 1.5);
      }
      if (lastDraw >= 0 && t - lastDraw < minDt) return;

      const d0 = performance.now();
      seenVersion = L.version;
      lastPos = posMs;
      const speed = reduced ? 0 : L.cs.animationSpeed;
      curSec = t / 1000;
      curSpeed = speed;
      const rs = styleFor();
      const pick = pickScene(times, posMs, rs);
      const index = pick.index;
      const alpha = pick.alpha;
      if (index !== lastScene) {
        if (lastScene >= 0 && index >= 0 && !reduced) fading = { index: lastScene, at: t };
        else fading = undefined;
        lastScene = index;
      }
      governor.setProfile(spec);
      const q = governor.level;
      if (L.cs.color !== accentKey) setColors(L.cs.color);

      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);

      if (L.cs.starfield && q >= 1) {
        ctx.fillStyle = "#fff";
        for (const s of stars) {
          const tw = speed > 0 ? 0.65 + 0.35 * Math.sin(t * 0.001 * speed * s.rate + s.ph) : 0.8;
          ctx.globalAlpha = s.a * tw;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (L.st.motion.particles > 0 && q >= 1) {
        const n = q >= 2 ? L.st.motion.particles : Math.ceil(L.st.motion.particles / 2);
        ctx.fillStyle = css(accent, 1);
        for (let i = 0; i < n; i++) {
          const sp = speckAt(i, curSec, seedNum, speed, speck);
          ctx.globalAlpha = sp.a;
          ctx.beginPath();
          ctx.arc(sp.x * w, sp.y * h, sp.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // screen edge: a light running around the border (or the older soft glow); driven by word onsets, not audio
      if (L.cs.edgeGlow) {
        const pulse = reduced ? 0 : onsetEnergy(starts, posMs);
        const present = index >= 0 ? 0.4 + 0.6 * alpha : 0.5;
        if (L.cs.edgeStyle === "line") {
          if (!bGeom || bGeom.w !== w || bGeom.h !== h) bGeom = makeBorderGeom(w, h, 3, 22);
          bs.intensity = L.cs.borderIntensity;
          bs.tail = L.cs.borderTail;
          bs.jump = L.cs.borderJump;
          bs.speed = L.cs.borderSpeed * speed;
          bs.width = L.cs.borderWidth;
          const look = borderLook(bGeom, bs, pulse);
          const gain = present * Math.min(1.5, L.cs.glow);
          const thin = Math.max(1, bs.width * 0.4);
          ctx.strokeStyle = css(accent, Math.min(1, look.ringAlpha * gain));
          ctx.lineWidth = thin;
          ctx.beginPath();
          ctx.roundRect(bGeom.inset, bGeom.inset, w - bGeom.inset * 2, h - bGeom.inset * 2, bGeom.radius);
          ctx.stroke();
          if (L.cs.glow > 0) {
            const headD = (reduced ? 0 : headPhase(starts, posMs, curSec, bs)) * bGeom.perimeter;
            const n = tailSegments(look.tailPx, q >= 2 ? 10 : q === 1 ? 18 : 30, q >= 2 ? 100 : 56);
            const step = look.tailPx / n;
            const headA = Math.min(1, look.headAlpha * gain);
            ctx.lineCap = "butt";
            pointAt(bGeom, headD, p0);
            for (let j = 0; j < n; j++) {
              pointAt(bGeom, headD - (j + 1) * step, p1);
              const u = 1 - j / n;
              const a = tailAlpha(j, n, headA);
              if (a > 0.01) {
                const dx = p0.x - p1.x;
                const dy = p0.y - p1.y;
                const len = Math.hypot(dx, dy) || 1;
                const wdt = thin + (look.width - thin) * u;
                if (q >= 2 && j < n * 0.35) {
                  ctx.strokeStyle = css(accent, a * 0.22);
                  ctx.lineWidth = look.width * 2.6;
                  ctx.lineCap = "round";
                  ctx.beginPath();
                  ctx.moveTo(p0.x, p0.y);
                  ctx.lineTo(p1.x, p1.y);
                  ctx.stroke();
                  ctx.lineCap = "butt";
                }
                ctx.strokeStyle = css(mix(accent, lit, u * u), a);
                ctx.lineWidth = wdt;
                ctx.beginPath();
                ctx.moveTo(p0.x + (dx / len) * 0.4, p0.y + (dy / len) * 0.4);
                ctx.lineTo(p1.x - (dx / len) * 0.5, p1.y - (dy / len) * 0.5);
                ctx.stroke();
              }
              p0.x = p1.x;
              p0.y = p1.y;
            }
            pointAt(bGeom, headD, p1);
            if (q >= 2) halo(p1.x, p1.y, look.width * 3.2, Math.min(0.8, headA * 0.55));
            ctx.fillStyle = css(lit, headA);
            ctx.beginPath();
            ctx.arc(p1.x, p1.y, look.width * 0.62, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          const band = Math.max(8, Math.round(spec.edgeBand * 1.6 * L.cs.edgeReach));
          const base = index >= 0 ? 0.3 + 0.55 * pulse : 0.12;
          const breathe = speed > 0 ? 0.06 * Math.sin(t * 0.002 * speed) : 0;
          const a = Math.max(0, Math.min(1, base * (0.4 + 0.6 * (index >= 0 ? alpha : 1)) * Math.min(1.5, L.cs.glow) + breathe));
          const strip = (x0: number, y0: number, x1: number, y1: number, gx0: number, gy0: number, gx1: number, gy1: number) => {
            const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
            g.addColorStop(0, css(accent, a));
            g.addColorStop(0.25, css(mix(accent, [0, 0, 0], 0.72), a * 0.5));
            g.addColorStop(1, css(accent, 0));
            ctx.fillStyle = g;
            ctx.fillRect(x0, y0, x1, y1);
          };
          strip(0, 0, band, h, 0, 0, band, 0);
          strip(w - band, 0, band, h, w, 0, w - band, 0);
          strip(0, 0, w, band, 0, 0, 0, band);
          strip(0, h - band, w, band, 0, h, 0, h - band);
        }
      }

      if (fading) {
        const k = 1 - (t - fading.at) / CROSSFADE_MS;
        if (k > 0.01) drawScene(fading.index, k, posMs, rs, q);
        else fading = undefined;
      }
      if (index >= 0) drawScene(index, alpha, posMs, rs, q);
      ctx.globalAlpha = 1;

      const drawMs = performance.now() - d0;
      if (index + 1 < scenes.length && drawMs < 4) planFor(index + 1);

      if (!settled) {
        if (lastStat >= 0) frameStats.pushFrame(t - lastStat, drawMs);
        lastStat = t;
        drawEma = drawEma * 0.9 + drawMs * 0.1;
        governor.update(drawEma, Math.max(minDt + 1.5, frameStats.vsyncMs() || 16.7), t);
      } else lastStat = -1;
      lastDraw = t;
      if (t - lastPublish > 500) {
        lastPublish = t;
        publishPerf(frameStats.snapshot(minDt > 0 ? minDt + 1.5 : 0), governor.level, (t - startT) / 1000);
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      stopPerf();
      cache.layouts.clear();
      cache.plans.clear();
    };
  }, [size.w, size.h, scenes, times, starts, prevStart, timeline, wordMap, syllableText, track.id, density, clock]);

  return (
    <div ref={host} className="constellation-host">
      <canvas ref={canvas} style={{ width: size.w, height: size.h, display: "block" }} />
    </div>
  );
}
