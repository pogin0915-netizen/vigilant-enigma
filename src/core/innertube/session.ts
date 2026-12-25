/*
 * Sonora: reads the web client's API key, client version and anonymous visitor id from music.youtube.com.
 * Written for Sonora. InnerTune hard-codes these (YouTubeClient.kt api_key / clientVersion, InnerTube.kt visitorData,
 * and fetches visitorData from sw.js_data in YouTube.visitorData()). Reading them from the page means no key-like
 * string is committed to this repository and the client version follows the site.
 * This file is part of Sonora and is licensed under the GNU GPL v3.0 (see LICENSE).
 */

export interface Session {
  apiKey?: string | undefined;
  clientVersion?: string | undefined;
  visitorData?: string | undefined;
}

const KEY_RE = /"INNERTUBE_API_KEY"\s*:\s*"([A-Za-z0-9_-]{20,60})"/;
const VERSION_RE = /"INNERTUBE_CLIENT_VERSION"\s*:\s*"([0-9][0-9.]{2,30})"/;
const VISITOR_RE = /"VISITOR_DATA"\s*:\s*"([A-Za-z0-9%_=-]{10,200})"/;

/** Pull the three values out of the page's embedded `ytcfg`. Anything missing stays undefined. */
export function parseSession(html: string): Session {
  const s: Session = {};
  const k = KEY_RE.exec(html)?.[1];
  const v = VERSION_RE.exec(html)?.[1];
  const d = VISITOR_RE.exec(html)?.[1];
  if (k) s.apiKey = k;
  if (v) s.clientVersion = v;
  if (d) s.visitorData = d;
  return s;
}
