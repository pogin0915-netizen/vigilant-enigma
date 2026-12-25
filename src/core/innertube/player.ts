/*
 * Sonora: player-response parsing and audio format choice for the YouTube Music (Innertube) client.
 *
 * Adapted from InnerTune (https://github.com/z-huang/InnerTune):
 *   innertube/.../models/response/PlayerResponse.kt (fields of PlayabilityStatus, StreamingData, Format, VideoDetails)
 *   app/.../playback/MusicService.kt (the format choice: highest bitrate, with a bonus for webm/opus)
 * Copyright (C) Zion Huang and InnerTune contributors, GNU GPL v3.0.
 * Modified by Sonora on 2026-12-25: translated from Kotlin to TypeScript; reads untyped JSON defensively; only
 * formats that carry a direct https URL on a googlevideo.com host are accepted. Formats protected by a signature
 * cipher are reported as unsupported (InnerTune relies on NewPipeExtractor for those; Sonora has no deciphering code).
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */
import { at } from "./parse";

export interface AudioFormat {
  itag: number;
  url?: string | undefined;
  /** The format is only reachable through a signature cipher, which Sonora does not implement. */
  ciphered: boolean;
  mimeType: string;
  bitrate: number;
  contentLength?: number | undefined;
  approxDurationMs?: number | undefined;
  loudnessDb?: number | undefined;
}

export interface PlayerInfo {
  /** "OK", "UNPLAYABLE", "LOGIN_REQUIRED", "ERROR", ... */
  status: string;
  reason?: string | undefined;
  videoId?: string | undefined;
  lengthSec?: number | undefined;
  expiresInSeconds: number;
  formats: AudioFormat[];
}

const num = (x: unknown): number | undefined => {
  const n = typeof x === "string" ? Number(x) : x;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
const text = (x: unknown): string | undefined => (typeof x === "string" && x !== "" ? x : undefined);

export function parsePlayerResponse(json: unknown): PlayerInfo | undefined {
  const status = text(at(json, "playabilityStatus", "status"));
  if (!status) return undefined;
  const raw = at(json, "streamingData", "adaptiveFormats");
  const formats: AudioFormat[] = (Array.isArray(raw) ? raw : []).flatMap((f): AudioFormat[] => {
    const mimeType = text(at(f, "mimeType"));
    const itag = num(at(f, "itag"));
    const bitrate = num(at(f, "bitrate"));
    if (!mimeType || itag === undefined || bitrate === undefined || !mimeType.startsWith("audio/")) return [];
    return [
      {
        itag,
        url: text(at(f, "url")),
        ciphered: text(at(f, "signatureCipher")) !== undefined || text(at(f, "cipher")) !== undefined,
        mimeType,
        bitrate,
        contentLength: num(at(f, "contentLength")),
        approxDurationMs: num(at(f, "approxDurationMs")),
        loudnessDb: num(at(f, "loudnessDb")),
      },
    ];
  });
  return {
    status,
    reason: text(at(json, "playabilityStatus", "reason")),
    videoId: text(at(json, "videoDetails", "videoId")),
    lengthSec: num(at(json, "videoDetails", "lengthSeconds")),
    expiresInSeconds: num(at(json, "streamingData", "expiresInSeconds")) ?? 0,
    formats,
  };
}

/** Streams must be https from Google's media hosts; anything else in an answer is ignored. */
export function isTrustedStreamUrl(u: string): boolean {
  const m = /^https:\/\/([^/?#:]+)(?::\d+)?\//.exec(u);
  const host = m?.[1]?.toLowerCase();
  return !!host && (host === "googlevideo.com" || host.endsWith(".googlevideo.com"));
}

/**
 * Choose the audio file to play. Port of MusicService.kt's choice: the highest bitrate (the lowest when
 * `quality` is "low"), with a bonus of 10240 for webm so opus is preferred. Only formats Sonora can fetch are considered.
 */
export function chooseAudioFormat(formats: readonly AudioFormat[], quality: "high" | "low" = "high"): AudioFormat | undefined {
  const sign = quality === "high" ? 1 : -1;
  let best: AudioFormat | undefined;
  let bestScore = -Infinity;
  for (const f of formats) {
    if (!f.url || !isTrustedStreamUrl(f.url)) continue;
    const score = f.bitrate * sign + (f.mimeType.startsWith("audio/webm") ? 10240 : 0);
    if (score > bestScore) {
      best = f;
      bestScore = score;
    }
  }
  return best;
}
