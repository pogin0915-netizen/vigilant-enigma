import type { BackendEvent, PlaybackBackend } from "@/core/playback/engine";
import { PlaybackEngine, type PlaybackState } from "@/core/playback/engine";
import type { Track } from "@/core/providers/types";
import { useSyncExternalStore } from "react";
import { audioGraph, graphStore } from "./audioGraph";
import { getBridge } from "@/shared/bridge";
import { settingsStore } from "./settings";

/** Plays a local file with a hidden <audio> element. The element reports its position; the clock extrapolates between reports. */
export class HtmlAudioBackend implements PlaybackBackend {
  private readonly audio = new Audio();
  private listeners = new Set<(e: BackendEvent) => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private volume = 1;
  private routed = false;

  constructor() {
    this.audio.preload = "auto";
    const emit = (e: BackendEvent) => this.listeners.forEach((l) => l(e));
    this.audio.addEventListener("ended", () => emit({ type: "ended" }));
    this.audio.addEventListener("waiting", () => emit({ type: "buffering", buffering: true }));
    for (const ev of ["playing", "canplay"]) this.audio.addEventListener(ev, () => emit({ type: "buffering", buffering: false }));
    this.audio.addEventListener("error", () => emit({ type: "error", message: this.describeError() }));
    // 10 reports a second keeps the clock within a few ms of the audio without any visible correction
    this.timer = setInterval(() => {
      if (!this.audio.paused && !this.audio.seeking) emit({ type: "position", positionMs: this.audio.currentTime * 1000 });
    }, 100);
  }

  private describeError(): string {
    switch (this.audio.error?.code) {
      case 3:
        return "This file could not be decoded.";
      case 4:
        return "This file could not be found or is not a supported format. (For YouTube Music: YouTube stopped sending the audio.)";
      default:
        return "Playback failed.";
    }
  }

  async load(track: Track): Promise<void> {
    if (!track.uri) throw new Error("This track has no file to play.");
    if (track.provider === "ytmusic") await this.prepareYoutubeMusic(track);
    // Files on this PC can pass through the analyser/equalizer (they are served with permission for that). Anything else plays directly.
    const wantAnalysis = track.provider === "local" && settingsStore.get().audioAnalysis;
    const reason = track.provider === "ytmusic" ? "YouTube Music songs play directly, so there is no spectrum for them." : track.previewOnly ? "Previews play directly, so there is no spectrum for them." : !settingsStore.get().audioAnalysis ? "Audio analysis is turned off in Settings." : "";
    try {
      await this.open(track.uri, wantAnalysis);
      if (wantAnalysis) {
        audioGraph.attach(this.audio, this);
        this.routed = true;
      } else graphStore.set({ active: false, reason });
    } catch (e) {
      if (!wantAnalysis) throw e;
      // opening it for analysis failed: play it plainly instead, and say so
      await this.open(track.uri, false);
      graphStore.set({ active: false, reason: "This file could not be opened for the spectrum, so it plays without it." });
    }
  }

  /**
   * A YouTube Music song has no file: the app asks YouTube for a stream first, so that "YouTube would not give it"
   * is reported with its real reason instead of as a broken file.
   */
  private async prepareYoutubeMusic(track: Track): Promise<void> {
    const b = getBridge();
    if (!b) throw new Error("YouTube Music needs the Sonora desktop app.");
    if (!settingsStore.get().youtubeMusic) throw new Error("YouTube Music is turned off in Settings.");
    const r = await b.ytPrepare(track.providerTrackId);
    if (!r.ok) throw new Error(r.error);
    // The search result may not have shown a length; the stream knows it.
    if (track.durationMs <= 0 && r.durationMs) track.durationMs = r.durationMs;
  }

  private async open(uri: string, analysis: boolean): Promise<void> {
    this.audio.crossOrigin = analysis ? "anonymous" : null;
    this.audio.src = uri;
    await new Promise<void>((resolve, reject) => {
      const ok = () => {
        cleanup();
        resolve();
      };
      const bad = () => {
        cleanup();
        reject(new Error(this.describeError()));
      };
      const cleanup = () => {
        this.audio.removeEventListener("loadedmetadata", ok);
        this.audio.removeEventListener("error", bad);
      };
      this.audio.addEventListener("loadedmetadata", ok);
      this.audio.addEventListener("error", bad);
      this.audio.load();
    });
  }
  async play(): Promise<void> {
    if (this.routed) await audioGraph.resume();
    await this.audio.play();
  }
  pause(): void {
    this.audio.pause();
  }
  seek(positionMs: number): void {
    this.audio.currentTime = positionMs / 1000;
  }
  setVolume(volume: number): void {
    this.volume = volume;
    this.audio.volume = volume;
  }
  onEvent(listener: (e: BackendEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  dispose(): void {
    if (this.routed) audioGraph.detach(this, "Nothing is playing.");
    clearInterval(this.timer);
    this.listeners.clear();
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
  }
}

export const engine = new PlaybackEngine((track) => (track.provider === "local" || ((track.provider === "deezer" || track.provider === "ytmusic") && track.uri) ? new HtmlAudioBackend() : undefined));
engine.setVolume(settingsStore.get().volume);
audioGraph.applyEq(settingsStore.get().eq);
settingsStore.subscribe(() => audioGraph.applyEq(settingsStore.get().eq));

export function usePlayback(): PlaybackState {
  // getState builds a new object each time, so cache by the last emitted state to keep useSyncExternalStore stable
  return useSyncExternalStore(
    (l) => engine.subscribe(l),
    () => cached,
  );
}
let cached: PlaybackState = engine.getState();
engine.subscribe((s) => {
  cached = s;
});

/** Media keys and the Windows volume/now-playing overlay. */
export function installMediaSession(): void {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => void engine.play());
  ms.setActionHandler("pause", () => engine.pause());
  ms.setActionHandler("nexttrack", () => void engine.next());
  ms.setActionHandler("previoustrack", () => void engine.previous());
  engine.subscribe((s) => {
    ms.playbackState = s.status === "playing" ? "playing" : s.status === "paused" ? "paused" : "none";
    if (s.track) ms.metadata = new MediaMetadata({ title: s.track.title, artist: s.track.artists.join(", "), album: s.track.album ?? "" });
  });
}
