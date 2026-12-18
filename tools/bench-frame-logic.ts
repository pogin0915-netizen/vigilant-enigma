/**
 * Micro-benchmark of the pure per-frame logic (not the Skia drawing, which needs a device).
 * Runs on Node/V8, so absolute numbers are NOT Hermes-on-a-phone numbers; use it to compare
 * before/after of the same code path. Run: npx vite-node tools/bench-frame-logic.ts
 */
import { buildScenes } from "../src/core/constellation/graph";
import { layoutScene } from "../src/core/constellation/layout";
import { DEFAULT_REVEAL, pickScene, revealEdge, revealNode, sceneTimes } from "../src/core/constellation/reveal";
import { estimateWordTiming } from "../src/core/lyrics/estimate";
import { parseLyricsText } from "../src/core/lyrics/parse";
import { LyricsTimeline } from "../src/core/lyrics/timeline";

const lines: string[] = [];
for (let i = 0; i < 60; i++) lines.push(`[${String(Math.floor((i * 4) / 60)).padStart(2, "0")}:${String((i * 4) % 60).padStart(2, "0")}.00]this is lyric line number ${i} with some more words in it`);
const base = parseLyricsText(lines.join("\n"), { source: { provider: "bench" } });
const lyrics = estimateWordTiming(base, { trackDurationMs: 260_000 });
const timeline = new LyricsTimeline(lyrics);
const scenes = buildScenes(lyrics, { targetWords: 9, maxWords: 14 });
const wordMap = new Map(timeline.words.map((w) => [w.id, w]));
const times = scenes.map((s) => sceneTimes(s, wordMap));
const layout = layoutScene({ nodes: scenes[3]!.nodes, edges: scenes[3]!.edges, kind: "growth", width: 400, height: 800, seed: 7, safe: { top: 44, right: 22, bottom: 44, left: 22 }, fontScale: 1, measure: (t, fs) => t.length * fs * 0.55, maxFontSize: 34 });
const manual: Record<string, { x: number; y: number }> = {};
for (let i = 0; i < 14; i++) manual[`w${i}`] = { x: 0.5, y: 0.5 };

function time(label: string, n: number, f: (i: number) => void): void {
  for (let i = 0; i < 2000; i++) f(i);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) f(i);
  const per = ((performance.now() - t0) / n) * 1000;
  console.log(`${label.padEnd(58)} ${per.toFixed(2).padStart(9)} µs/call`);
}

const pos = (i: number) => 14_000 + (i % 3000);
time("OLD layout cache key (string + JSON.stringify(manual))", 200_000, () => `growth|1|normal|400x800|${JSON.stringify(manual)}|44|44`);
time("pickScene (60 scenes)", 200_000, (i) => pickScene(times, pos(i), DEFAULT_REVEAL));
time("revealNode x scene nodes", 200_000, (i) => { for (const n of scenes[3]!.nodes) { const w = wordMap.get(n.id); if (w) revealNode(w, undefined, pos(i), DEFAULT_REVEAL); } });
time("revealEdge x scene edges", 200_000, (i) => { for (const e of layout.edges) { const w = wordMap.get(e.to); if (w) revealEdge(w, undefined, e.kind, pos(i), DEFAULT_REVEAL); } });
const zero = timeline.words[timeline.words.length - 1]!;
time("timeline.stateOf (zero-length word; indexOf path)", 100_000, (i) => timeline.stateOf({ ...zero, endMs: zero.startMs }, zero.startMs + (i % 50), 59));
time("timeline.activeLineIndex", 500_000, (i) => timeline.activeLineIndex(pos(i)));
console.log(`words in timeline: ${timeline.words.length}, scenes: ${scenes.length}`);

// Cost of laying out one phrase (happens lazily on the first frame of each phrase in the old renderer).
{
  const sizes: [number, number][] = [[400, 800], [360, 640], [1080 / 2.6, 2400 / 2.6]];
  for (const [W, H] of sizes) {
    const times_: number[] = [];
    for (let k = 0; k < scenes.length; k++) {
      const sc = scenes[k]!;
      const t0 = performance.now();
      layoutScene({ nodes: sc.nodes, edges: sc.edges, kind: "growth", width: W, height: H, seed: k, safe: { top: 44, right: 22, bottom: 44, left: 22 }, fontScale: 1, measure: (t, fs) => t.length * fs * 0.55, maxFontSize: 34 });
      times_.push(performance.now() - t0);
    }
    times_.sort((a, b) => a - b);
    console.log(`layout one phrase ${W.toFixed(0)}x${H.toFixed(0)}: median ${times_[Math.floor(times_.length / 2)]!.toFixed(2)} ms, worst ${times_[times_.length - 1]!.toFixed(2)} ms (60 phrases, V8)`);
  }
}
