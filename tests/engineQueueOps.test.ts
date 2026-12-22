import { describe, expect, it } from "vitest";
import { PlaybackEngine, type BackendEvent, type PlaybackBackend } from "../src/core/playback/engine";
import type { Track } from "../src/core/providers/types";

const t = (n: number): Track => ({ id: `local:${n}`, provider: "local", providerTrackId: String(n), title: `T${n}`, artists: [], durationMs: 100000, uri: `sonora-media://t/${n}` });

function fake(): PlaybackBackend & { disposed: boolean } {
  const listeners = new Set<(e: BackendEvent) => void>();
  return { disposed: false, load: async () => undefined, play: async () => undefined, pause() {}, seek() {}, setVolume() {}, onEvent: (l) => (listeners.add(l), () => listeners.delete(l)), dispose() { this.disposed = true; } };
}

describe("queue operations on the engine", () => {
  it("adds, plays next, reorders and reports each change", async () => {
    const e = new PlaybackEngine(() => fake());
    let n = 0;
    e.subscribe(() => n++);
    await e.playQueue([t(1), t(2)], 0);
    n = 0;
    e.enqueue(t(3));
    e.enqueueNext(t(4));
    expect(e.getState().queue.items.map((x) => x.title)).toEqual(["T1", "T2", "T3", "T4"]);
    expect(e.queue.playOrder().map((x) => x.title)).toEqual(["T1", "T4", "T2", "T3"]);
    e.moveInQueue(0, 2);
    expect(e.getState().track?.title).toBe("T1");
    expect(n).toBe(3);
  });
  it("removing the playing song continues with the next; removing another keeps playing", async () => {
    const backends: ReturnType<typeof fake>[] = [];
    const e = new PlaybackEngine(() => {
      const b = fake();
      backends.push(b);
      return b;
    });
    await e.playQueue([t(1), t(2), t(3)], 0);
    await e.removeFromQueue(2);
    expect(e.getState().track?.title).toBe("T1");
    expect(backends).toHaveLength(1);
    await e.removeFromQueue(0);
    expect(e.getState().track?.title).toBe("T2");
    expect(e.getState().status).toBe("playing");
    expect(backends[0]?.disposed).toBe(true);
    await e.removeFromQueue(0);
    expect(e.getState().status).toBe("idle");
    expect(e.getState().queue.items).toHaveLength(0);
  });
  it("restores a saved queue without starting it, and clears", async () => {
    const e = new PlaybackEngine(() => fake());
    e.restoreQueue([t(1), t(2), t(3)], 1, false, "all");
    expect(e.getState()).toMatchObject({ status: "idle", track: { title: "T2" }, queue: { repeat: "all", shuffle: false } });
    await e.play();
    expect(e.getState().status).toBe("playing");
    e.clearUpcoming();
    expect(e.getState().queue.items).toHaveLength(1);
    e.clearQueue();
    expect(e.getState()).toMatchObject({ status: "idle", track: undefined });
  });
});
