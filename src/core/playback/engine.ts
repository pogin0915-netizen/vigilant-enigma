import { getCapabilities } from "../providers/capabilities";
import type { Track } from "../providers/types";
import { PlaybackClock, systemTime, type TimeSource } from "./clock";
import { PlayQueue, type QueueSnapshot, type RepeatMode } from "./queue";

export type BackendEvent =
  | { type: "ended" }
  | { type: "buffering"; buffering: boolean }
  | { type: "error"; message: string }
  | { type: "position"; positionMs: number };

/** A concrete way of producing audio for a track (e.g. HTMLAudioElement for local files). */
export interface PlaybackBackend {
  load(track: Track): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(positionMs: number): void;
  setVolume(volume: number): void;
  onEvent(listener: (event: BackendEvent) => void): () => void;
  dispose(): void;
}

export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "buffering" | "error";

export interface PlaybackState {
  status: PlaybackStatus;
  track: Track | undefined;
  volume: number;
  error: string | undefined;
  queue: QueueSnapshot;
}

export type BackendResolver = (track: Track) => PlaybackBackend | undefined;

/**
 * Single playback abstraction used by the UI. Providers differ in capability; the engine
 * refuses to start tracks whose provider cannot play audio inside Sonora instead of faking it.
 */
export class PlaybackEngine {
  readonly clock: PlaybackClock;
  readonly queue: PlayQueue;
  private backend: PlaybackBackend | undefined;
  private unsubscribeBackend: (() => void) | undefined;
  private listeners = new Set<(state: PlaybackState) => void>();
  private loadToken = 0;
  private status: PlaybackStatus = "idle";
  private volume = 1;
  private error: string | undefined;

  constructor(
    private readonly resolveBackend: BackendResolver,
    time: TimeSource = systemTime,
    queue: PlayQueue = new PlayQueue(),
  ) {
    this.clock = new PlaybackClock(time);
    this.queue = queue;
  }

  getState(): PlaybackState {
    return {
      status: this.status,
      track: this.queue.current,
      volume: this.volume,
      error: this.error,
      queue: this.queue.snapshot,
    };
  }

  subscribe(listener: (state: PlaybackState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async playQueue(tracks: Track[], startIndex = 0): Promise<void> {
    this.queue.setQueue(tracks, startIndex);
    await this.startCurrent();
  }

  /** Add to the end of the queue. If nothing is queued yet the track becomes current (but does not start by itself). */
  enqueue(track: Track): void {
    this.queue.add(track);
    this.emit();
  }

  /** Play this track right after the current one. */
  enqueueNext(track: Track): void {
    this.queue.playNext(track);
    this.emit();
  }

  /** Take an entry out of the queue. Removing the song that is playing moves on to the next one (or stops if there is none). */
  async removeFromQueue(index: number): Promise<void> {
    const wasCurrent = index === this.queue.currentIndex;
    const wasActive = this.status === "playing" || this.status === "buffering" || this.status === "loading";
    this.queue.remove(index);
    if (!wasCurrent) {
      this.emit();
      return;
    }
    if (this.queue.current && wasActive) await this.startCurrent();
    else {
      this.stop();
      this.emit();
    }
  }

  moveInQueue(from: number, to: number): void {
    this.queue.move(from, to);
    this.emit();
  }

  /** Remove everything after the current song. */
  clearUpcoming(): void {
    this.queue.clearUpcoming();
    this.emit();
  }

  /** Empty the queue and stop. */
  clearQueue(): void {
    this.stop();
    this.queue.clear();
    this.emit();
  }

  /** Put a saved queue back without starting it. The first play starts the current song from its beginning. */
  restoreQueue(tracks: Track[], index: number, shuffle: boolean, repeat: RepeatMode): void {
    this.queue.setShuffle(false);
    this.queue.setQueue(tracks, index);
    if (shuffle) this.queue.setShuffle(true);
    this.queue.setRepeat(repeat);
    this.emit();
  }

  async jumpTo(index: number): Promise<void> {
    if (this.queue.jumpTo(index)) await this.startCurrent();
  }

  async play(): Promise<void> {
    if (this.status === "paused" && this.backend) {
      await this.backend.play();
      this.clock.setPlaying(true);
      this.setStatus("playing");
    } else if (this.status === "idle" || this.status === "error") {
      await this.startCurrent();
    }
  }

  pause(): void {
    if (this.status !== "playing" && this.status !== "buffering") return;
    this.backend?.pause();
    this.clock.setPlaying(false);
    this.setStatus("paused");
  }

  async toggle(): Promise<void> {
    if (this.status === "playing" || this.status === "buffering") this.pause();
    else await this.play();
  }

  seek(positionMs: number): void {
    const track = this.queue.current;
    if (!track || !this.backend) return;
    const clamped = Math.min(Math.max(0, positionMs), track.durationMs);
    this.backend.seek(clamped);
    this.clock.seek(clamped);
    this.emit();
  }

  async next(): Promise<void> {
    if (this.queue.next(false)) await this.startCurrent();
    else this.stop();
  }

  async previous(restartThresholdMs = 3000): Promise<void> {
    // Conventional behavior: restart the track if it has already played a while.
    if (this.clock.getPositionMs() > restartThresholdMs) {
      this.seek(0);
      return;
    }
    if (this.queue.previous()) await this.startCurrent();
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.backend?.setVolume(this.volume);
    this.emit();
  }

  setShuffle(on: boolean): void {
    this.queue.setShuffle(on);
    this.emit();
  }

  setRepeat(mode: RepeatMode): void {
    this.queue.setRepeat(mode);
    this.emit();
  }

  stop(): void {
    this.loadToken++;
    this.teardownBackend();
    this.clock.reset(0, false);
    this.error = undefined;
    this.setStatus("idle");
  }

  dispose(): void {
    this.teardownBackend();
    this.listeners.clear();
  }

  private async startCurrent(): Promise<void> {
    const track = this.queue.current;
    const token = ++this.loadToken;
    this.teardownBackend();
    if (!track) {
      this.clock.reset(0, false);
      this.setStatus("idle");
      return;
    }
    this.error = undefined;

    if (!getCapabilities(track.provider).canPlayAudio) {
      this.fail(`${track.provider} tracks cannot be played inside Sonora.`);
      return;
    }
    const backend = this.resolveBackend(track);
    if (!backend) {
      this.fail(`No playback backend is available for ${track.provider}.`);
      return;
    }

    this.clock.reset(0, false);
    this.setStatus("loading");
    try {
      await backend.load(track);
      if (token !== this.loadToken) {
        backend.dispose(); // A newer request superseded this one.
        return;
      }
      this.backend = backend;
      this.unsubscribeBackend = backend.onEvent((e) => this.onBackendEvent(e, token));
      backend.setVolume(this.volume);
      await backend.play();
      if (token !== this.loadToken) return;
      this.clock.reset(0, true);
      this.setStatus("playing");
    } catch (err) {
      if (token !== this.loadToken) return;
      backend.dispose();
      this.fail(err instanceof Error ? err.message : "Playback failed.");
    }
  }

  private onBackendEvent(event: BackendEvent, token: number): void {
    if (token !== this.loadToken) return;
    switch (event.type) {
      case "position":
        this.clock.report(event.positionMs);
        break;
      case "buffering":
        this.clock.setBuffering(event.buffering);
        if (this.status === "playing" || this.status === "buffering") {
          this.setStatus(event.buffering ? "buffering" : "playing");
        }
        break;
      case "ended":
        if (this.queue.next(true)) void this.startCurrent();
        else this.stop();
        break;
      case "error":
        this.teardownBackend();
        this.fail(event.message);
        break;
    }
  }

  private fail(message: string): void {
    this.error = message;
    this.clock.setPlaying(false);
    this.setStatus("error");
  }

  private teardownBackend(): void {
    this.unsubscribeBackend?.();
    this.unsubscribeBackend = undefined;
    this.backend?.dispose();
    this.backend = undefined;
  }

  private setStatus(status: PlaybackStatus): void {
    this.status = status;
    this.emit();
  }

  private emit(): void {
    const state = this.getState();
    for (const l of this.listeners) l(state);
  }
}
