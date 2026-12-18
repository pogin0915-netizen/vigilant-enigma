import { EMPTY_SNAPSHOT, FrameStats, type FrameSnapshot } from "@sonora/core/perf/frameStats";
import type { QualityLevel } from "@sonora/core/perf/profiles";
import { createStore } from "../util/store";

/** Collects frame timings from the renderer. The window is read ~2x per second, never per frame. */
export const frameStats = new FrameStats(240);

export interface PerfReading {
  snapshot: FrameSnapshot;
  /** Quality step the renderer is using right now (adaptive). */
  level: QualityLevel;
  /** True while the constellation is on screen and feeding this meter. */
  live: boolean;
  /** Seconds since the renderer started feeding the meter. */
  sinceStartS: number;
}

/** Published readings. Components subscribe to this store, so a reading re-renders only the readout. */
export const perfStore = createStore<PerfReading>({ snapshot: EMPTY_SNAPSHOT, level: 2, live: false, sinceStartS: 0 });

export function publishPerf(snapshot: FrameSnapshot, level: QualityLevel, sinceStartS: number): void {
  perfStore.set({ snapshot, level, live: true, sinceStartS });
}

export function stopPerf(): void {
  frameStats.reset();
  perfStore.set({ live: false });
}
