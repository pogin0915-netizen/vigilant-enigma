import { QueuePlayer, type QueuePlayerState } from "@sonora/core/playback/nativeQueue";
import { enqueueResolving, isStreamed, playTracksResolving, recoverStreamedTrack, type RemotePlayDeps } from "@sonora/core/playback/remotePlay";
import type { LyricsTimeline } from "@sonora/core/lyrics/timeline";
import type { Track } from "@sonora/core/providers/types";
import { setAudioModeAsync } from "expo-audio";
import { useEffect, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import { library } from "../state/library";
import { showNotice } from "../state/playbackNotice";
import { ExpoPlaylist } from "./ExpoPlaylist";
import { streamResolver } from "./youtubeMusic";

let instance: QueuePlayer | undefined;
let lastRecordedId: string | undefined;
/** Streamed songs already retried after a failed load, so a song YouTube keeps refusing is not retried forever. */
const retried = new Set<string>();

/** The single app-wide player. Created lazily so importing this module never touches native code. */
export function getPlayer(): QueuePlayer {
  if (!instance) {
    // Background playback + audio focus: doNotMix makes Sonora request audio focus and pause on loss.
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMix",
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    }).catch(() => undefined);
    instance = new QueuePlayer(new ExpoPlaylist());
    instance.subscribe((s) => {
      const id = s.track?.id;
      if (id && s.status === "playing" && id !== lastRecordedId) {
        lastRecordedId = id;
        if (s.track?.provider === "local") library.recordPlay(id);
      }
      if (!id) lastRecordedId = undefined;
      // A streamed song that failed to load usually has an expired address: ask YouTube again, once.
      if (s.status === "error" && s.track && isStreamed(s.track) && !retried.has(s.track.id)) {
        retried.add(s.track.id);
        void recoverStreamedTrack(remoteDeps(), s.queue.items, s.queue.currentIndex);
      } else if (s.status === "error" && s.track && isStreamed(s.track)) {
        showNotice({ kind: "error", message: `Can't play “${s.track.title}”. YouTube Music did not give a working stream.` });
      }
      if (s.status === "playing" && s.track) retried.delete(s.track.id);
    });
  }
  return instance;
}

const EMPTY: QueuePlayerState = {
  status: "idle",
  track: undefined,
  volume: 1,
  error: undefined,
  queue: { items: [], currentIndex: -1, shuffle: false, repeat: "off" },
};

export function usePlayerState(): QueuePlayerState {
  const [state, setState] = useState<QueuePlayerState>(() => (instance ? instance.getState() : EMPTY));
  useEffect(() => {
    const p = getPlayer();
    setState(p.getState());
    return p.subscribe(setState);
  }, []);
  return state;
}

/** Playback position for progress UI. Display only: lyric/constellation sync reads the clock directly. */
export function usePosition(intervalMs = 250): number {
  const [pos, setPos] = useState(0);
  useEffect(() => {
    const p = getPlayer();
    const tick = () => setPos(p.clock.getPositionMs());
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return pos;
}

let notificationAsked = false;

/**
 * Android 13+ hides the media notification (and with it the lock-screen controls) unless the user grants
 * POST_NOTIFICATIONS. Asked once, on first playback, so the prompt has context. Playback works either way.
 */
export async function ensureNotificationPermission(): Promise<void> {
  if (notificationAsked || Platform.OS !== "android" || Number(Platform.Version) < 33) return;
  notificationAsked = true;
  try {
    await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS");
  } catch {
    /* non-fatal: audio still plays, only the notification may be hidden */
  }
}

function remoteDeps(): Omit<RemotePlayDeps, "onStarted"> {
  return { player: getPlayer(), streams: streamResolver, notify: showNotice };
}

let current: { cancel(): void } | undefined;

/**
 * Play a list from `index`. Phone songs start at once; YouTube Music songs are first asked for a stream, and a
 * song that cannot be streamed is reported instead of being queued.
 */
export function playTracks(tracks: Track[], index: number): void {
  void ensureNotificationPermission();
  current?.cancel();
  current = playTracksResolving(remoteDeps(), tracks, index);
}

export function addToQueue(track: Track): void {
  void enqueueResolving(remoteDeps(), track, "end");
}

export function playNextInQueue(track: Track): void {
  void enqueueResolving(remoteDeps(), track, "next");
}

/**
 * Index of the active lyric line. Unlike `usePosition`, the component only re-renders when the line CHANGES,
 * not on every tick, so a long lyrics list is not re-rendered 7 times a second.
 */
export function useActiveLine(timeline: LyricsTimeline | undefined, intervalMs = 100): number {
  const [line, setLine] = useState(-1);
  useEffect(() => {
    const p = getPlayer();
    const tick = () => setLine(timeline ? timeline.activeLineIndex(p.clock.getPositionMs()) : -1);
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [timeline, intervalMs]);
  return line;
}
