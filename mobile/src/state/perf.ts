import type { FrameStats } from "@sonora/core/perf/frameMeter";
import { EMPTY_STATS } from "@sonora/core/perf/frameMeter";
import { createStore } from "../util/store";

/** Live render measurements published by the constellation view. Never persisted. */
export interface PerfState {
  /** Frames actually rendered per second (measured). */
  render: FrameStats;
  /** Rate of display callbacks (vsync) as observed; an estimate of the refresh rate the app really gets. */
  observedDisplayHz: number;
  /** 0 = lowest, 2 = full. Lowered automatically when adaptive quality is on and frames are too slow. */
  quality: 0 | 1 | 2;
  /** Mean time spent building one frame's drawing commands (JS side), ms. */
  frameCpuMs: number;
  active: boolean;
}

export const perfStore = createStore<PerfState>({ render: EMPTY_STATS, observedDisplayHz: 0, quality: 2, frameCpuMs: 0, active: false });
