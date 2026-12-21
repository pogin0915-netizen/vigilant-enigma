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
} as const;

export const MEDIA_SCHEME = "sonora-media";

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

/** Only these request headers are passed on, so the page cannot use the bridge to send arbitrary headers. */
export function safeHeaders(h: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!h || typeof h !== "object") return out;
  for (const [k, v] of Object.entries(h as Record<string, unknown>)) {
    if (typeof v === "string" && /^(lrclib-client|accept|user-agent)$/i.test(k) && v.length < 200) out[k] = v;
  }
  return out;
}
