import { EMPTY_SNAPSHOT, FrameStats, type FrameSnapshot } from "@/core/perf/frameStats";
import type { QualityLevel } from "@/core/perf/profiles";
import { createStore } from "./store";

export const frameStats = new FrameStats();

export interface PerfReading {
  snapshot: FrameSnapshot;
  level: QualityLevel;
  live: boolean;
  sinceStartS: number;
}

export const perfStore = createStore<PerfReading>({ snapshot: EMPTY_SNAPSHOT, level: 2, live: false, sinceStartS: 0 });
export const publishPerf = (snapshot: FrameSnapshot, level: QualityLevel, sinceStartS: number): void => perfStore.set({ snapshot, level, live: true, sinceStartS });
export const stopPerf = (): void => {
  frameStats.reset();
  perfStore.set({ live: false });
};
