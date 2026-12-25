/*
 * Sonora: HTTP helper for the YouTube Music (Innertube) client.
 * Written for Sonora (InnerTube.kt uses ktor/OkHttp; this uses the platform fetch). It adds the timeouts and
 * cancellation that the upstream client leaves to ktor defaults.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { InnertubeError } from "./errors";

export interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}
export interface FetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}
/** The subset of `fetch` the client needs, so tests can pass a fake. */
export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponse>;

export interface RequestOptions {
  timeoutMs: number;
  signal?: AbortSignal | undefined;
}

/** Send one request. Always settles within `timeoutMs`; cancelling `signal` rejects with kind "aborted". */
export async function send(fetcher: FetchLike, url: string, init: Omit<FetchInit, "signal">, opts: RequestOptions): Promise<string> {
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, opts.timeoutMs);
  const onAbort = () => ctl.abort();
  if (opts.signal) {
    if (opts.signal.aborted) {
      clearTimeout(timer);
      throw new InnertubeError("aborted", "Cancelled.");
    }
    opts.signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const res = await fetcher(url, { ...init, signal: ctl.signal });
    if (!res.ok) {
      const blocked = res.status === 403 || res.status === 429;
      throw new InnertubeError("http", blocked ? `YouTube Music refused the request (${res.status}). It may be blocking this app or rate limiting it.` : `YouTube Music answered with an error (${res.status}).`, res.status);
    }
    return await res.text();
  } catch (e) {
    if (e instanceof InnertubeError) throw e;
    if (opts.signal?.aborted) throw new InnertubeError("aborted", "Cancelled.");
    if (timedOut) throw new InnertubeError("timeout", "YouTube Music took too long to answer.");
    throw new InnertubeError("network", "Could not reach YouTube Music. Check your connection.");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InnertubeError("parse", "YouTube Music sent an answer Sonora could not read.");
  }
}
