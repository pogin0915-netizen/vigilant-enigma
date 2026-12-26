/** IPC channel names. Mirrored by the preload script; keep in sync. */
export const CHANNELS = {
  appVersion: "sonora:app:version",
  toggleFullscreen: "sonora:window:toggle-fullscreen",
  setAlwaysOnTop: "sonora:window:set-always-on-top",
  openExternal: "sonora:shell:open-external",
  libraryLoad: "sonora:library:load",
  libraryAddFolder: "sonora:library:add-folder",
  libraryRemoveFolder: "sonora:library:remove-folder",
  libraryRescan: "sonora:library:rescan",
  libraryProgress: "sonora:library:progress",
  coverFor: "sonora:library:cover",
  httpGet: "sonora:http:get",
  storeLoad: "sonora:store:load",
  storeSave: "sonora:store:save",
  updateState: "sonora:update:state",
  updateCheck: "sonora:update:check",
  updateDownload: "sonora:update:download",
  updateInstall: "sonora:update:install",
  updatePrefs: "sonora:update:prefs",
  updateEvent: "sonora:update:event",
  vaultList: "sonora:vault:list",
  vaultSave: "sonora:vault:save",
  vaultRemove: "sonora:vault:remove",
  vaultTest: "sonora:vault:test",
  spotifyConnect: "sonora:spotify:connect",
  spotifyDisconnect: "sonora:spotify:disconnect",
  providerSearch: "sonora:provider:search",
  setLyricsServer: "sonora:lyrics:set-server",
  ytSearch: "sonora:yt:search",
  ytSuggest: "sonora:yt:suggest",
  ytPrepare: "sonora:yt:prepare",
} as const;

export const MEDIA_SCHEME = "sonora-media";
/** Streams from YouTube Music, served by electron/ytmusic.ts. */
export const YT_SCHEME = "sonora-yt";

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:"]);

/** Only plain https links may be opened in the system browser. */
export function isSafeExternalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol) && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/** Network requests made for the app (lyrics lookups) must be plain https without embedded credentials. */
export function isSafeHttpUrl(raw: string): boolean {
  return isSafeExternalUrl(raw);
}

/** Servers the page may ask the app to contact. Anything else is refused, so the bridge is not an open proxy. */
export const ALLOWED_FETCH_HOSTS: readonly string[] = ["lrclib.net", "api.deezer.com"];

/** True for names and addresses that point at this computer or the local network (never reachable through the bridge). */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h.includes(":")) return h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80") || h.startsWith("::ffff:");
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** https, no credentials, a public host that is on the allow-list (or the one custom lyrics server the person chose). */
export function isAllowedFetchUrl(raw: string, extraHost?: string): boolean {
  if (!isSafeHttpUrl(raw)) return false;
  const host = new URL(raw).hostname.toLowerCase();
  if (isPrivateHost(host)) return false;
  return ALLOWED_FETCH_HOSTS.includes(host) || (extraHost !== undefined && host === extraHost.toLowerCase());
}

/** The host of a custom lyrics server address, or undefined if it is not an acceptable public https address. */
export function lyricsServerHost(raw: unknown): string | undefined {
  if (typeof raw !== "string" || raw === "" || !isSafeHttpUrl(raw)) return undefined;
  const host = new URL(raw).hostname.toLowerCase();
  return isPrivateHost(host) ? undefined : host;
}

/** Only these request headers are passed on, so the page cannot use the bridge to send arbitrary headers. */
export function safeHeaders(h: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h || typeof h !== "object") return out;
  for (const [k, v] of Object.entries(h as Record<string, unknown>)) {
    if (typeof v === "string" && /^(lrclib-client|accept|user-agent)$/i.test(k) && v.length < 200) out[k] = v;
  }
  return out;
}
