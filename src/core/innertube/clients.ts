/*
 * Sonora: client profiles and request context for the YouTube Music (Innertube) client.
 *
 * Adapted from InnerTune (https://github.com/z-huang/InnerTune), innertube module:
 *   models/YouTubeClient.kt, models/Context.kt
 * Copyright (C) Zion Huang and InnerTune contributors, GNU GPL v3.0.
 * Modified by Sonora on 2026-12-25: translated from Kotlin to TypeScript. The per-client API keys that InnerTune
 * hard-codes are NOT copied; Sonora reads the web client's key and version from music.youtube.com at run time
 * (see session.ts). The ANDROID and WEB profiles are not used and were dropped.
 * Client versions and user agents below are InnerTune's values and may be out of date.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */

export interface ClientProfile {
  clientName: string;
  clientVersion: string;
  userAgent: string;
  osVersion?: string;
  referer?: string;
  /** Third-party embed context (the TV embedded client needs it). */
  embed?: boolean;
}

const REFERER_YOUTUBE_MUSIC = "https://music.youtube.com/";
const USER_AGENT_WEB = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/74.0.3729.157 Safari/537.36";
const USER_AGENT_IOS = "com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)";

export const WEB_REMIX: ClientProfile = {
  clientName: "WEB_REMIX",
  clientVersion: "1.20220606.03.00",
  userAgent: USER_AGENT_WEB,
  referer: REFERER_YOUTUBE_MUSIC,
};

export const IOS: ClientProfile = {
  clientName: "IOS",
  clientVersion: "19.29.1",
  userAgent: USER_AGENT_IOS,
  osVersion: "17.5.1.21F90",
};

export const TVHTML5: ClientProfile = {
  clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
  clientVersion: "2.0",
  userAgent: "Mozilla/5.0 (PlayStation 4 5.55) AppleWebKit/601.2 (KHTML, like Gecko)",
  embed: true,
};

export interface Locale {
  gl: string;
  hl: string;
}

export const DEFAULT_LOCALE: Locale = { gl: "US", hl: "en" };

export interface InnertubeContext {
  client: {
    clientName: string;
    clientVersion: string;
    osVersion?: string;
    gl: string;
    hl: string;
    visitorData?: string;
  };
  thirdParty?: { embedUrl: string };
}

export function buildContext(profile: ClientProfile, locale: Locale, opts: { visitorData?: string | undefined; clientVersion?: string | undefined; videoId?: string | undefined }): InnertubeContext {
  const ctx: InnertubeContext = {
    client: {
      clientName: profile.clientName,
      clientVersion: opts.clientVersion ?? profile.clientVersion,
      gl: locale.gl,
      hl: locale.hl,
    },
  };
  if (profile.osVersion) ctx.client.osVersion = profile.osVersion;
  if (opts.visitorData) ctx.client.visitorData = opts.visitorData;
  if (profile.embed && opts.videoId) ctx.thirdParty = { embedUrl: `https://www.youtube.com/watch?v=${opts.videoId}` };
  return ctx;
}

/** Request headers for a profile. Adapted from InnerTube.kt `ytClient`. No cookies or login headers are ever sent. */
export function requestHeaders(profile: ClientProfile): Record<string, string> {
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Goog-Api-Format-Version": "1",
    "X-YouTube-Client-Name": profile.clientName,
    "X-YouTube-Client-Version": profile.clientVersion,
    "x-origin": "https://music.youtube.com",
    "User-Agent": profile.userAgent,
  };
  if (profile.referer) h["Referer"] = profile.referer;
  return h;
}
