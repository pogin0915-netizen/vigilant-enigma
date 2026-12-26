/*
 * Sonora (Windows): YouTube Music in the main process.
 * Uses the Innertube client in src/core/innertube, adapted from InnerTune (https://github.com/z-huang/InnerTune,
 * GNU GPL v3.0); see docs/INNERTUNE_ATTRIBUTION.md. This file is written for Sonora and is licensed under the
 * GNU GPL v3.0 (see LICENSE).
 *
 * The page never talks to YouTube. The main process searches, asks YouTube for a stream, and serves that stream to the
 * page's <audio> element through the sonora-yt:// scheme, adding the headers YouTube expects. The page can only name a
 * video id; it can never make this process fetch an arbitrary address.
 */
import { describeError, Innertube, type FetchLike, type YtSong } from "../src/core/innertube";
import { isVideoId } from "../src/core/innertube/parse";
import { StreamResolver } from "../src/core/playback/remotePlay";
import { YT_SCHEME } from "./ipc";

export { YT_SCHEME };
export { ytStreamUrl } from "../src/shared/ytAddress";

export function parseYtStreamUrl(raw: string): string | undefined {
  try {
    const u = new URL(raw);
    if (u.protocol !== `${YT_SCHEME}:` || u.hostname !== "s" || u.search !== "" || u.hash !== "") return undefined;
    const id = u.pathname.slice(1);
    return isVideoId(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

/** "en-US" -> { hl: "en", gl: "US" }; anything else keeps the client's default. */
export function localeFromTag(tag: string): { hl: string; gl: string } | undefined {
  const m = /^([a-z]{2,3})(?:-[A-Za-z]{4})?-([A-Z]{2})\b/.exec(tag);
  return m?.[1] && m[2] ? { hl: m[1], gl: m[2] } : undefined;
}

export type YtResult<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface YtService {
  search(query: string, signal?: AbortSignal): Promise<YtResult<{ songs: YtSong[] }>>;
  suggest(query: string, signal?: AbortSignal): Promise<YtResult<{ queries: string[] }>>;
  /** Asks YouTube for a stream (nothing is returned to the page except the length). */
  prepare(videoId: string, fresh?: boolean): Promise<YtResult<{ durationMs?: number; expiresAt: number }>>;
  readonly streams: Pick<StreamResolver, "get">;
}

export function createYtService(opts: { fetch: FetchLike; locale?: { hl: string; gl: string } | undefined; now?: () => number }): YtService {
  const innertube = new Innertube({ fetch: opts.fetch, ...(opts.locale ? { locale: opts.locale } : {}), ...(opts.now ? { now: opts.now } : {}) });
  const streams = new StreamResolver({ resolve: (id, signal) => innertube.resolveStream(id, signal ? { signal } : {}), ...(opts.now ? { now: opts.now } : {}) });
  const fail = (e: unknown) => ({ ok: false as const, error: describeError(e) });
  return {
    streams,
    async search(query, signal) {
      try {
        return { ok: true, songs: (await innertube.searchSongs(query, signal ? { signal } : {})).items };
      } catch (e) {
        return fail(e);
      }
    },
    async suggest(query, signal) {
      try {
        return { ok: true, queries: (await innertube.suggestions(query, signal ? { signal } : {})).queries.slice(0, 8) };
      } catch (e) {
        return fail(e);
      }
    },
    async prepare(videoId, fresh) {
      if (!isVideoId(videoId)) return { ok: false, error: "That is not a YouTube Music song id." };
      try {
        const s = await streams.get(videoId, fresh ? { fresh: true } : {});
        return { ok: true, ...(s.durationMs !== undefined ? { durationMs: s.durationMs } : {}), expiresAt: s.expiresAt };
      } catch (e) {
        return fail(e);
      }
    },
  };
}

// ---- serving the stream ----------------------------------------------------------------------------------

/** Largest piece asked of YouTube at once. YouTube slows down long open-ended downloads, so seeks and reads stay in pieces. */
export const STREAM_CHUNK_BYTES = 2 * 1024 * 1024;

/** "bytes=a-" and "bytes=a-b" are shortened to at most one piece; anything else is passed on unchanged. */
export function clampRange(header: string | null, chunk = STREAM_CHUNK_BYTES): string | undefined {
  if (!header) return undefined;
  const m = /^bytes=(\d+)-(\d*)$/.exec(header.trim());
  if (!m) return header;
  const start = Number(m[1]);
  const end = m[2] === "" ? Infinity : Number(m[2]);
  return `bytes=${start}-${Math.min(end, start + chunk - 1)}`;
}

export interface StreamDeps {
  streams: Pick<StreamResolver, "get">;
  /** The network. Must send the headers it is given unchanged (Node's fetch does; a browser fetch would not). */
  fetch: (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;
  chunkBytes?: number;
}

const text = (status: number, message: string): Response => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** Answers one request of the page's <audio> element for sonora-yt://s/<videoId>. */
export async function serveYtStream(requestUrl: string, rangeHeader: string | null, deps: StreamDeps, signal?: AbortSignal): Promise<Response> {
  const id = parseYtStreamUrl(requestUrl);
  if (!id) return text(404, "Not found");
  const range = clampRange(rangeHeader, deps.chunkBytes);
  let fresh = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let stream;
    try {
      stream = await deps.streams.get(id, { ...(fresh ? { fresh: true } : {}), ...(signal ? { signal } : {}) });
    } catch (e) {
      return text(502, describeError(e));
    }
    let up: Response;
    try {
      up = await deps.fetch(stream.url, { headers: { ...stream.headers, ...(range ? { Range: range } : {}) }, ...(signal ? { signal } : {}) });
    } catch {
      return text(502, "Could not reach YouTube Music.");
    }
    // The address may have expired or been revoked: ask once more for a new one.
    if ((up.status === 403 || up.status === 404 || up.status === 410) && !fresh) {
      fresh = true;
      continue;
    }
    if (up.status !== 200 && up.status !== 206) return text(up.status === 416 ? 416 : 502, `YouTube Music answered ${up.status}.`);
    const h: Record<string, string> = { "Content-Type": up.headers.get("content-type") ?? stream.mimeType, "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
    for (const k of ["content-length", "content-range"]) {
      const v = up.headers.get(k);
      if (v) h[k] = v;
    }
    return new Response(up.body, { status: up.status, headers: h });
  }
  return text(502, "YouTube Music did not give a working stream.");
}
