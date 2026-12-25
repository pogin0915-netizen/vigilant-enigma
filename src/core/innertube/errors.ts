/*
 * Sonora: error type for the YouTube Music (Innertube) client.
 * Written for Sonora; the failure categories follow what InnerTune's MusicService maps to user messages
 * (no internet, timeout, unknown, no stream). This file is part of Sonora and is licensed under the GNU GPL v3.0.
 */

export type InnertubeErrorKind =
  /** The phone could not reach YouTube Music. */
  | "network"
  | "timeout"
  /** The caller cancelled the request. */
  | "aborted"
  /** YouTube answered with an error status (blocked, rate limited, or the interface changed). */
  | "http"
  /** The answer was not in the shape this client understands (the unofficial interface changed). */
  | "parse"
  /** YouTube says the item cannot be played (age, region, login, removed). */
  | "unplayable"
  /** The item is protected in a way this client does not support. */
  | "unsupported";

export class InnertubeError extends Error {
  constructor(
    readonly kind: InnertubeErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "InnertubeError";
  }
}

/** Plain-language text for the person, never a stack trace. */
export function describeError(e: unknown): string {
  if (e instanceof InnertubeError) return e.message;
  if (e instanceof Error) return e.message;
  return "Something went wrong talking to YouTube Music.";
}
