import { toast } from "./collections";
import { engine } from "./player";
import { createStore } from "./store";

export const sleepStore = createStore<{ endsAt: number | undefined }>({ endsAt: undefined });
let timer: ReturnType<typeof setTimeout> | undefined;

export const sleep = {
  start(minutes: number): void {
    clearTimeout(timer);
    const ms = Math.max(1, Math.min(600, minutes)) * 60_000;
    sleepStore.set({ endsAt: Date.now() + ms });
    timer = setTimeout(() => {
      engine.pause();
      sleepStore.set({ endsAt: undefined });
      toast("Sleep timer: playback paused.");
    }, ms);
    toast(`Sleep timer set for ${minutes} minutes.`);
  },
  cancel(): void {
    clearTimeout(timer);
    sleepStore.set({ endsAt: undefined });
  },
};
