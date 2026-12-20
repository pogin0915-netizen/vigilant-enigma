/**
 * The keys and links a person can enter by hand in Settings. Pure description and validation; the values
 * themselves are kept in the phone's secure storage by the app and are never part of the repository,
 * the settings export, or the debug log.
 *
 * Only values that are safe in a phone app are accepted. A client SECRET must never live in a mobile app,
 * so there is deliberately no field for one.
 */
export type FieldKind = "url" | "clientId" | "apiKey";

export interface ConnectionField {
  id: string;
  service: string;
  label: string;
  kind: FieldKind;
  /** Where to get it. */
  helpUrl?: string;
  help: string;
  /** What the app does with it today. Never claims more than is built. */
  usage: "used" | "stored-only";
  usageNote: string;
}

export const CONNECTION_FIELDS: readonly ConnectionField[] = [
  {
    id: "lrclib-url",
    service: "Lyrics server",
    label: "LRCLIB-compatible server address",
    kind: "url",
    helpUrl: "https://lrclib.net/docs",
    help: "Leave empty to use the public LRCLIB (lrclib.net). Enter the https address of your own LRCLIB-compatible server to use it instead, for example https://lyrics.example.com/api",
    usage: "used",
    usageNote: "Used for every lyrics lookup once saved.",
  },
  {
    id: "spotify-client-id",
    service: "Spotify",
    label: "Spotify client ID",
    kind: "clientId",
    helpUrl: "https://developer.spotify.com/dashboard",
    help: "Create an app in the Spotify developer dashboard and copy its Client ID. Never enter the client secret anywhere in this app.",
    usage: "stored-only",
    usageNote: "Saved, but Spotify is not built into the app yet, so nothing uses it. Spotify audio will never drive the visuals.",
  },
  {
    id: "soundcloud-client-id",
    service: "SoundCloud",
    label: "SoundCloud client ID",
    kind: "clientId",
    helpUrl: "https://soundcloud.com/you/apps",
    help: "Register an app with SoundCloud and copy its Client ID. Never enter the client secret.",
    usage: "stored-only",
    usageNote: "Saved, but SoundCloud is not built into the app yet. Visual sync stays off until its terms are checked.",
  },
  {
    id: "youtube-api-key",
    service: "YouTube",
    label: "YouTube Data API key",
    kind: "apiKey",
    helpUrl: "https://console.cloud.google.com/apis/credentials",
    help: "Create an API key in Google Cloud Console and restrict it to the YouTube Data API (and to this Android app if you can).",
    usage: "stored-only",
    usageNote: "Saved, but YouTube is not built into the app yet, so nothing uses it.",
  },
];

export const fieldById = (id: string): ConnectionField | undefined => CONNECTION_FIELDS.find((f) => f.id === id);

export type Validation = { ok: true; value: string } | { ok: false; error: string };

const MAX = 300;

/** Trim and check a value for its kind. An empty value is valid and means "remove". */
export function validateField(kind: FieldKind, raw: string): Validation {
  const v = raw.trim();
  if (v === "") return { ok: true, value: "" };
  if (v.length > MAX) return { ok: false, error: "That is too long." };
  if (/\s/.test(v)) return { ok: false, error: "It must not contain spaces or line breaks." };
  if (kind === "url") {
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      return { ok: false, error: "That is not a web address. It should look like https://example.com/api" };
    }
    if (u.protocol !== "https:") return { ok: false, error: "Only https:// addresses are accepted." };
    if (u.username || u.password) return { ok: false, error: "Do not put a user name or password in the address." };
    if (u.search || u.hash) return { ok: false, error: "Leave out anything after ? or #." };
    return { ok: true, value: u.origin + u.pathname.replace(/\/+$/, "") };
  }
  if (!/^[A-Za-z0-9._~+\-]+$/.test(v)) return { ok: false, error: "It should only contain letters, digits and . _ ~ + -" };
  if (kind === "clientId" && v.length < 8) return { ok: false, error: "That looks too short for a client ID." };
  if (kind === "apiKey" && v.length < 16) return { ok: false, error: "That looks too short for an API key." };
  return { ok: true, value: v };
}

/** Show enough to recognise a saved secret without exposing it. */
export function mask(value: string): string {
  if (value.length === 0) return "";
  if (value.length <= 8) return "••••";
  return `${value.slice(0, 3)}••••••${value.slice(-2)}`;
}
