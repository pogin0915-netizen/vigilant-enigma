import { bassLevel, smooth, toBars } from "@/core/audio/spectrum";
import { useEffect, useRef } from "react";
import { audioGraph, graphStore } from "./audioGraph";
import { settingsStore, type VisualizerMode } from "./settings";
import { useStore } from "./store";

/** Draws the real spectrum or waveform of the audio that is playing. When there is no audio to read, it says why instead of animating. */
export function Visualizer({ mode, className }: { mode: VisualizerMode; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const g = useStore(graphStore);
  const s = useStore(settingsStore);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !g.active) return;
    let raf = 0;
    let bars: number[] = [];
    const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#8fb0ff";
    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    };
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      const { w, h } = fit();
      ctx.clearRect(0, 0, w, h);
      const color = accent();
      const sens = s.visualizer.sensitivity;
      if (mode === "wave") {
        const wave = audioGraph.waveform();
        if (!wave) return;
        ctx.lineWidth = 2;
        ctx.strokeStyle = color;
        ctx.beginPath();
        const step = Math.max(1, Math.floor(wave.length / w));
        for (let x = 0; x < w; x++) {
          const v = ((wave[Math.min(wave.length - 1, x * step)] ?? 128) - 128) / 128;
          const y = h / 2 + v * (h / 2) * 0.9 * sens;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        return;
      }
      const f = audioGraph.frequency();
      if (!f) return;
      const n = mode === "circle" ? 72 : s.visualizer.bars;
      bars = smooth(bars, toBars(f.bins, n, f.sampleRate, f.fftSize).map((v) => Math.min(1, v * sens)));
      ctx.fillStyle = color;
      if (mode === "bars" || mode === "mirror") {
        const bw = w / n;
        for (let i = 0; i < n; i++) {
          const bh = Math.max(1, (bars[i] ?? 0) * h * (mode === "mirror" ? 0.5 : 0.95));
          const x = i * bw + bw * 0.15;
          if (mode === "bars") ctx.fillRect(x, h - bh, bw * 0.7, bh);
          else ctx.fillRect(x, h / 2 - bh, bw * 0.7, bh * 2);
        }
      } else if (mode === "circle") {
        const cx = w / 2;
        const cy = h / 2;
        const r0 = Math.min(w, h) * 0.22;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, (Math.PI * 2 * r0) / n / 1.6);
        ctx.lineCap = "round";
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const len = (bars[i] ?? 0) * Math.min(w, h) * 0.26;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          ctx.lineTo(cx + Math.cos(a) * (r0 + 2 + len), cy + Math.sin(a) * (r0 + 2 + len));
          ctx.stroke();
        }
      } else {
        const b = bassLevel(bars);
        const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * (0.25 + b * 0.35));
        grad.addColorStop(0, color + "cc");
        grad.addColorStop(1, color + "00");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mode, g.active, s.visualizer.bars, s.visualizer.sensitivity]);

  return (
    <div className={`viz ${className ?? ""}`}>
      <canvas ref={ref} aria-hidden="true" />
      {!g.active ? <p className="viz-note">{g.reason || "Play a song from your library to see its spectrum."}</p> : null}
    </div>
  );
}
