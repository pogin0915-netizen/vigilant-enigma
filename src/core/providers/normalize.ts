import { makeTrackId, type Track } from "./types";

/**
 * Turns what each service's API returned into Sonora tracks. Everything is checked: a field of the wrong type is ignored, never
 * trusted, and a track without the minimum (an id and a title) is dropped. Only tracks that really have playable audio get a `uri`.
 */
const str = (v: unknown, max = 300): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** An https address on one of the given host suffixes, or undefined. */
export function safeHttps(v: unknown, hostSuffixes: readonly string[]): string | undefined {
  const s = str(v, 600);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password) return undefined;
    const h = u.hostname.toLowerCase();
    return hostSuffixes.some((x) => h === x || h.endsWith(`.${x}`)) ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
    const l = e.toLowerCase();
    if (l === "amp") return "&";
    if (l === "lt") return "<";
    if (l === "gt") return ">";
    if (l === "quot") return '"';
    if (l === "apos") return "'";
    const code = l.startsWith("#x") ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });
}

/** "PT1H2M3S" -> milliseconds; undefined if it is not an ISO 8601 duration. */
export function parseIsoDuration(v: unknown): number | undefined {
  const m = typeof v === "string" ? /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(v) : null;
  if (!m || v === "P" || v === "PT") return undefined;
  return (((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 60 + Number(m[4] ?? 0)) * 1000;
}

const DEEZER_HOSTS = ["dzcdn.net", "deezer.com"];

export function deezerTracks(json: unknown): Track[] {
  const out: Track[] = [];
  for (const raw of arr(obj(json).data)) {
    const t = obj(raw);
    const id = typeof t.id === "number" || typeof t.id === "string" ? String(t.id).slice(0, 20) : undefined;
    const title = str(t.title);
    if (!id || !/^\d+$/.test(id) || !title) continue;
    const artist = str(obj(t.artist).name);
    const album = obj(t.album);
    const preview = safeHttps(t.preview, ["dzcdn.net"]);
    const full = (num(t.duration) ?? 0) * 1000;
    const link = safeHttps(t.link, DEEZER_HOSTS);
    const art = safeHttps(album.cover_medium ?? album.cover_big ?? album.cover, ["dzcdn.net"]);
    out.push({
      id: makeTrackId("deezer", id),
      provider: "deezer",
      providerTrackId: id,
      title,
      artists: artist ? [artist] : [],
      ...(str(album.title) ? { album: str(album.title) as string } : {}),
      durationMs: preview ? 30_000 : full,
      ...(preview ? { uri: preview, previewOnly: true, fullDurationMs: full } : {}),
      ...(art ? { artworkUrl: art } : {}),
      ...(link ? { externalUrl: link } : {}),
      ...(t.explicit_lyrics === true ? { explicit: true } : {}),
    });
  }
  return out;
}

export function spotifyTracks(json: unknown): Track[] {
  const out: Track[] = [];
  for (const raw of arr(obj(obj(json).tracks).items)) {
    const t = obj(raw);
    const id = str(t.id, 40);
    const title = str(t.name);
    if (!id || !/^[A-Za-z0-9]+$/.test(id) || !title) continue;
    const album = obj(t.album);
    const images = arr(album.images).map((i) => obj(i));
    const art = safeHttps((images[1] ?? images[0])?.url, ["scdn.co", "spotifycdn.com"]);
    const link = safeHttps(obj(t.external_urls).spotify, ["spotify.com"]);
    out.push({
      id: makeTrackId("spotify", id),
      provider: "spotify",
      providerTrackId: id,
      title,
      artists: arr(t.artists).map((a) => str(obj(a).name)).filter((a): a is string => a !== undefined).slice(0, 8),
      ...(str(album.name) ? { album: str(album.name) as string } : {}),
      durationMs: num(t.duration_ms) ?? 0,
      ...(art ? { artworkUrl: art } : {}),
      ...(link ? { externalUrl: link } : {}),
      ...(t.explicit === true ? { explicit: true } : {}),
    });
  }
  return out;
}

export function youtubeTracks(json: unknown): Track[] {
  const j = obj(json);
  const durations = new Map<string, number>();
  for (const v of arr(obj(j.videos).items)) {
    const id = str(obj(v).id, 20);
    const d = parseIsoDuration(obj(obj(v).contentDetails).duration);
    if (id && d !== undefined) durations.set(id, d);
  }
  const out: Track[] = [];
  for (const raw of arr(obj(j.search).items)) {
    const item = obj(raw);
    const id = str(obj(item.id).videoId, 20);
    const sn = obj(item.snippet);
    const title = str(sn.title);
    if (!id || !/^[\w-]{6,20}$/.test(id) || !title) continue;
    const channel = str(sn.channelTitle)?.replace(/\s*-\s*Topic$/i, "");
    const thumbs = obj(sn.thumbnails);
    const art = safeHttps(obj(thumbs.medium).url ?? obj(thumbs.default).url, ["ytimg.com"]);
    out.push({
      id: makeTrackId("youtube", id),
      provider: "youtube",
      providerTrackId: id,
      title: decodeEntities(title),
      artists: channel ? [decodeEntities(channel)] : [],
      durationMs: durations.get(id) ?? 0,
      ...(art ? { artworkUrl: art } : {}),
      externalUrl: `https://www.youtube.com/watch?v=${id}`,
    });
  }
  return out;
}

/**
 * Can Sonora play this track's audio itself? Local files, Deezer previews and YouTube Music songs yes; catalog-only
 * results no. A YouTube Music song is "playable" in the sense that it is tried when played: if YouTube will not stream
 * it, the player says why (see src/app/player.ts).
 */
export const isPlayable = (t: Track): boolean => t.uri !== undefined && (t.provider === "local" || t.provider === "deezer" || t.provider === "ytmusic");
