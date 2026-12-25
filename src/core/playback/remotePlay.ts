/*
 * Sonora: playing streamed (YouTube Music) tracks through the existing queue player.
 * Written for Sonora (not derived from InnerTune). Licensed under the GNU GPL v3.0 (see LICENSE).
 *
 * A streamed track has no playable address until YouTube hands one out, and that address expires. So before a
 * track reaches the queue its stream is resolved here; a track that cannot be streamed is reported and never queued.
 */
import { describeError, InnertubeError, type ResolvedStream } from "../innertube";
import { withStream } from "../providers/ytmusic";
import type { Track } from "../providers/types";

export const isStreamed = (t: Track): boolean => t.provider === "ytmusic";

/** A queued streamed track must already carry the address it will be played from. */
export const hasPlayableUri = (t: Track): boolean => !isStreamed(t) || (typeof t.uri === "string" && t.uri !== "");

// ---- stream cache -----------------------------------------------------------------------------------------

export interface StreamResolverOptions {
  resolve: (videoId: string, signal?: AbortSignal) => Promise<ResolvedStream>;
  now?: () => number;
  /** A cached stream is reused until this long before it expires. */
  expiryMarginMs?: number;
  /** A song YouTube refused is not asked about again for this long. */
  refusalTtlMs?: number;
}

/**
 * Resolves and remembers streams. Concurrent requests for one song share a single request. Only YouTube's own
 * "cannot play this" answers are remembered; a dropped connection is retried on the next attempt.
 */
export class StreamResolver {
  private readonly ok = new Map<string, ResolvedStream>();
  private readonly refused = new Map<string, { at: number; error: InnertubeError }>();
  private readonly inflight = new Map<string, Promise<ResolvedStream>>();
  private readonly now: () => number;
  private readonly margin: number;
  private readonly refusalTtl: number;

  constructor(private readonly opts: StreamResolverOptions) {
    this.now = opts.now ?? Date.now;
    this.margin = opts.expiryMarginMs ?? 5 * 60_000;
    this.refusalTtl = opts.refusalTtlMs ?? 60_000;
  }

  /** A still-valid cached stream, without any request. */
  peek(videoId: string): ResolvedStream | undefined {
    const s = this.ok.get(videoId);
    return s && s.expiresAt - this.margin > this.now() ? s : undefined;
  }

  async get(videoId: string, o: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<ResolvedStream> {
    if (o.fresh) {
      this.ok.delete(videoId);
      this.refused.delete(videoId);
    } else {
      const hit = this.peek(videoId);
      if (hit) return hit;
      const no = this.refused.get(videoId);
      if (no && this.now() - no.at < this.refusalTtl) throw no.error;
    }
    let p = this.inflight.get(videoId);
    if (!p) {
      p = this.opts
        .resolve(videoId, o.signal)
        .then((s) => {
          this.ok.set(videoId, s);
          return s;
        })
        .catch((e: unknown) => {
          if (e instanceof InnertubeError && (e.kind === "unplayable" || e.kind === "unsupported")) this.refused.set(videoId, { at: this.now(), error: e });
          throw e;
        })
        .finally(() => this.inflight.delete(videoId));
      this.inflight.set(videoId, p);
    }
    return p;
  }

  clear(): void {
    this.ok.clear();
    this.refused.clear();
  }
}

// ---- starting playback ---------------------------------------------------------------------------------------

export interface PlayerLike {
  playQueue(tracks: Track[], startIndex?: number): Promise<void>;
  add(track: Track): void;
  playNext(track: Track): void;
}

export interface Notice {
  kind: "info" | "error";
  message: string;
}

export interface RemotePlayDeps {
  player: PlayerLike;
  streams: Pick<StreamResolver, "get">;
  /** Shows or clears (undefined) a message to the person. */
  notify: (n: Notice | undefined) => void;
  /** Called once the first track is handed to the player. */
  onStarted?: () => void;
}

export interface PlayOptions {
  /** How many tracks after the chosen one are prepared in the background. */
  lookahead?: number;
  concurrency?: number;
}

const reasonText = (e: unknown): string => describeError(e);

/**
 * Play `tracks[index]` and the tracks after it. Local tracks go straight to the player. A streamed track is
 * resolved first: if the chosen track cannot be streamed nothing is queued and the reason is shown; later streamed
 * tracks that cannot be streamed are left out. Returns a handle: `cancel()` stops preparing the rest of the queue
 * (called when something else starts), and `done` resolves when the background work has finished.
 */
export function playTracksResolving(deps: RemotePlayDeps, tracks: Track[], index: number, opts: PlayOptions = {}): { cancel(): void; done: Promise<void> } {
  const lookahead = opts.lookahead ?? 10;
  const concurrency = Math.max(1, opts.concurrency ?? 3);
  const ctl = new AbortController();
  const start = tracks[index];
  if (!start) return { cancel: () => undefined, done: Promise.resolve() };

  // Nothing to stream: exactly the plain queue behaviour (the whole list, earlier songs included). Streamed songs
  // in a list that starts on a phone song are left out; tapping a phone song never makes requests to YouTube.
  if (!isStreamed(start)) {
    const keep = tracks.filter((t) => !isStreamed(t));
    deps.notify(undefined);
    const done = deps.player.playQueue(keep, keep.indexOf(start)).then(() => deps.onStarted?.());
    return { cancel: () => undefined, done: done.catch(() => undefined) };
  }

  const run = async (): Promise<void> => {
    // 1. The chosen track.
    let first = start;
    deps.notify({ kind: "info", message: `Getting “${start.title}” from YouTube Music…` });
    try {
      first = withStream(start, await deps.streams.get(start.providerTrackId, { signal: ctl.signal }));
    } catch (e) {
      if (ctl.signal.aborted) return;
      deps.notify({ kind: "error", message: `Can't play “${start.title}”: ${reasonText(e)}` });
      return;
    }
    if (ctl.signal.aborted) return;
    deps.notify(undefined);
    await deps.player.playQueue([first], 0);
    deps.onStarted?.();

    // 2. The tracks after it, in order: phone songs at once, streamed songs as their streams arrive.
    const rest = tracks.slice(index + 1, index + 1 + lookahead * 2);
    let streamed = 0;
    const wanted = rest.filter((t) => !isStreamed(t) || ++streamed <= lookahead);
    // Start every lookup (at most `concurrency` at a time) but add to the queue strictly in order.
    const pending = new Map<Track, Promise<Track | undefined>>();
    let started = 0;
    const launch = () => {
      while (started < wanted.length && [...pending.values()].length - done < concurrency) {
        const t = wanted[started++]!;
        pending.set(
          t,
          isStreamed(t)
            ? deps.streams.get(t.providerTrackId, { signal: ctl.signal }).then(
                (s) => withStream(t, s),
                () => undefined,
              )
            : Promise.resolve(t),
        );
      }
    };
    let done = 0;
    launch();
    for (const t of wanted) {
      const p = pending.get(t);
      if (!p) break;
      const ready = await p;
      done++;
      if (ctl.signal.aborted) return;
      if (ready) deps.player.add(ready);
      launch();
    }
  };

  return { cancel: () => ctl.abort(), done: run().catch(() => undefined) };
}

/** "Add to queue" / "Play next" for one track: streamed tracks are resolved first. */
export async function enqueueResolving(deps: Omit<RemotePlayDeps, "onStarted">, track: Track, where: "end" | "next"): Promise<boolean> {
  let t = track;
  if (isStreamed(track)) {
    try {
      t = withStream(track, await deps.streams.get(track.providerTrackId));
    } catch (e) {
      deps.notify({ kind: "error", message: `Can't add “${track.title}”: ${reasonText(e)}` });
      return false;
    }
  }
  if (where === "next") deps.player.playNext(t);
  else deps.player.add(t);
  return true;
}

/**
 * The current streamed track failed to load (typically an expired address). Ask YouTube again, once, and rebuild
 * the queue around the same position. Returns false when it could not be recovered.
 */
export async function recoverStreamedTrack(deps: Omit<RemotePlayDeps, "onStarted">, items: readonly Track[], currentIndex: number): Promise<boolean> {
  const cur = items[currentIndex];
  if (!cur || !isStreamed(cur)) return false;
  try {
    const fresh = withStream(cur, await deps.streams.get(cur.providerTrackId, { fresh: true }));
    const next = items.map((t, i) => (i === currentIndex ? fresh : t));
    await deps.player.playQueue(
      // Other streamed tracks keep their address if they still have one; the rest were resolved when queued.
      next.filter(hasPlayableUri),
      next.filter(hasPlayableUri).indexOf(fresh),
    );
    return true;
  } catch (e) {
    deps.notify({ kind: "error", message: `Can't play “${cur.title}”: ${reasonText(e)}` });
    return false;
  }
}
