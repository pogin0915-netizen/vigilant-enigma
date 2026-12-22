import { makeTrackId, type ProviderId, type Track } from "../providers/types";

/**
 * The person's own collections: playlists, favourites, listening history and the last queue. Pure data operations plus
 * strict clean-up of whatever was read from disk. Tracks are stored as small snapshots so a playlist still shows its
 * songs when a source is offline. Nothing here invents data: a damaged entry is dropped, not repaired with guesses.
 */
export const LIMITS = { playlists: 200, playlistTracks: 5000, favorites: 10000, history: 500, queue: 5000, name: 80, description: 400, text: 300 } as const;

const PROVIDERS: readonly ProviderId[] = ["local", "spotify", "soundcloud", "youtube", "deezer"];
const text = (v: unknown, max: number = LIMITS.text): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : undefined);

function safeUri(v: unknown): string | undefined {
  const s = text(v, 600);
  if (!s) return undefined;
  if (/^sonora-media:\/\/t\/[0-9a-f]{8,64}$/.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password && u.hostname.endsWith("dzcdn.net") ? s : undefined;
  } catch {
    return undefined;
  }
}

function safeLink(v: unknown): string | undefined {
  const s = text(v, 600);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password ? s : undefined;
  } catch {
    return undefined;
  }
}

/** A track read from storage, or undefined if it is not a usable track. */
export function sanitizeTrack(raw: unknown): Track | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const provider = PROVIDERS.find((p) => p === r.provider);
  const pid = text(r.providerTrackId, 80);
  const title = text(r.title);
  if (!provider || !pid || !title) return undefined;
  const dur = typeof r.durationMs === "number" && Number.isFinite(r.durationMs) ? Math.max(0, Math.min(r.durationMs, 86_400_000)) : 0;
  const uri = safeUri(r.uri);
  const art = safeLink(r.artworkUrl);
  const link = safeLink(r.externalUrl);
  const full = typeof r.fullDurationMs === "number" && Number.isFinite(r.fullDurationMs) ? Math.max(0, Math.min(r.fullDurationMs, 86_400_000)) : undefined;
  return {
    id: makeTrackId(provider, pid),
    provider,
    providerTrackId: pid,
    title,
    artists: Array.isArray(r.artists) ? r.artists.map((a) => text(a)).filter((a): a is string => a !== undefined).slice(0, 10) : [],
    ...(text(r.album) ? { album: text(r.album) as string } : {}),
    durationMs: dur,
    ...(uri ? { uri } : {}),
    ...(art ? { artworkUrl: art } : {}),
    ...(link ? { externalUrl: link } : {}),
    ...(r.previewOnly === true ? { previewOnly: true } : {}),
    ...(full !== undefined ? { fullDurationMs: full } : {}),
    ...(r.explicit === true ? { explicit: true } : {}),
  };
}

export function sanitizeTracks(raw: unknown, max: number): Track[] {
  if (!Array.isArray(raw)) return [];
  const out: Track[] = [];
  for (const t of raw) {
    if (out.length >= max) break;
    const s = sanitizeTrack(t);
    if (s) out.push(s);
  }
  return out;
}

// --- playlists -----------------------------------------------------------------------------------------------------------------

export interface Playlist {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
}

export function newPlaylistId(taken: Iterable<string>, now: number = Date.now(), rnd: () => number = Math.random): string {
  const used = new Set(taken);
  for (;;) {
    const id = `pl-${now.toString(36)}-${Math.floor(rnd() * 36 ** 4).toString(36).padStart(4, "0")}`;
    if (!used.has(id)) return id;
    now++;
  }
}

export const cleanName = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, LIMITS.name) : "");

export function createPlaylist(list: readonly Playlist[], name: string, now: number = Date.now(), description = ""): { list: Playlist[]; playlist: Playlist } | undefined {
  const n = cleanName(name);
  if (n === "" || list.length >= LIMITS.playlists) return undefined;
  const playlist: Playlist = { id: newPlaylistId(list.map((p) => p.id), now), name: n, description: description.trim().slice(0, LIMITS.description), createdAt: now, updatedAt: now, tracks: [] };
  return { list: [...list, playlist], playlist };
}

const edit = (list: readonly Playlist[], id: string, f: (p: Playlist) => Playlist, now: number): Playlist[] => list.map((p) => (p.id === id ? { ...f(p), updatedAt: now } : p));

export const renamePlaylist = (list: readonly Playlist[], id: string, name: string, now: number = Date.now()): Playlist[] => {
  const n = cleanName(name);
  return n === "" ? [...list] : edit(list, id, (p) => ({ ...p, name: n }), now);
};

export const describePlaylist = (list: readonly Playlist[], id: string, description: string, now: number = Date.now()): Playlist[] => edit(list, id, (p) => ({ ...p, description: description.trim().slice(0, LIMITS.description) }), now);

export const deletePlaylist = (list: readonly Playlist[], id: string): Playlist[] => list.filter((p) => p.id !== id);

/** Adds tracks that are not already in the playlist (by id), up to the limit. */
export function addToPlaylist(list: readonly Playlist[], id: string, tracks: readonly Track[], now: number = Date.now()): { list: Playlist[]; added: number } {
  let added = 0;
  const next = edit(
    list,
    id,
    (p) => {
      const have = new Set(p.tracks.map((t) => t.id));
      const fresh: Track[] = [];
      for (const t of tracks) {
        const s = sanitizeTrack(t);
        if (!s || have.has(s.id) || p.tracks.length + fresh.length >= LIMITS.playlistTracks) continue;
        have.add(s.id);
        fresh.push(s);
      }
      added = fresh.length;
      return { ...p, tracks: [...p.tracks, ...fresh] };
    },
    now,
  );
  return { list: next, added };
}

export const removeFromPlaylist = (list: readonly Playlist[], id: string, index: number, now: number = Date.now()): Playlist[] => edit(list, id, (p) => ({ ...p, tracks: p.tracks.filter((_, i) => i !== index) }), now);

export function moveInPlaylist(list: readonly Playlist[], id: string, from: number, to: number, now: number = Date.now()): Playlist[] {
  return edit(
    list,
    id,
    (p) => {
      if (from === to || from < 0 || to < 0 || from >= p.tracks.length || to >= p.tracks.length) return p;
      const t = [...p.tracks];
      const [m] = t.splice(from, 1);
      t.splice(to, 0, m as Track);
      return { ...p, tracks: t };
    },
    now,
  );
}

export function sanitizePlaylists(raw: unknown): Playlist[] {
  const src = raw && typeof raw === "object" && Array.isArray((raw as { playlists?: unknown }).playlists) ? (raw as { playlists: unknown[] }).playlists : Array.isArray(raw) ? raw : [];
  const out: Playlist[] = [];
  const ids = new Set<string>();
  for (const r of src) {
    if (out.length >= LIMITS.playlists || !r || typeof r !== "object") continue;
    const p = r as Record<string, unknown>;
    const name = cleanName(p.name);
    const id = text(p.id, 60);
    if (!name || !id || ids.has(id)) continue;
    ids.add(id);
    const created = typeof p.createdAt === "number" && Number.isFinite(p.createdAt) ? p.createdAt : 0;
    out.push({ id, name, description: text(p.description, LIMITS.description) ?? "", createdAt: created, updatedAt: typeof p.updatedAt === "number" && Number.isFinite(p.updatedAt) ? p.updatedAt : created, tracks: sanitizeTracks(p.tracks, LIMITS.playlistTracks) });
  }
  return out;
}

/** A playlist as a file the person can keep or share. Only what the playlist already holds. */
export function exportPlaylist(p: Playlist): string {
  return JSON.stringify({ sonoraPlaylist: 1, name: p.name, description: p.description, tracks: p.tracks }, null, 2);
}

export type ImportResult = { ok: true; name: string; description: string; tracks: Track[]; skipped: number } | { ok: false; error: string };

export function importPlaylist(textIn: string): ImportResult {
  if (textIn.length > 8_000_000) return { ok: false, error: "That file is too large to be a playlist." };
  let raw: unknown;
  try {
    raw = JSON.parse(textIn);
  } catch {
    return { ok: false, error: "That is not a Sonora playlist file. Choose a file made with Export." };
  }
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (r.sonoraPlaylist !== 1 || !Array.isArray(r.tracks)) return { ok: false, error: "That is not a Sonora playlist file. Choose a file made with Export." };
  const tracks = sanitizeTracks(r.tracks, LIMITS.playlistTracks);
  return { ok: true, name: cleanName(r.name) || "Imported playlist", description: text(r.description, LIMITS.description) ?? "", tracks, skipped: r.tracks.length - tracks.length };
}

/** "Artist - Title" lines, for pasting somewhere else. */
export const playlistAsText = (p: Playlist): string => p.tracks.map((t) => `${t.artists.join(", ") || "Unknown artist"} - ${t.title}`).join("\n");

// --- favourites ----------------------------------------------------------------------------------------------------------------

export const sanitizeFavorites = (raw: unknown): Track[] => sanitizeTracks(raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { tracks?: unknown }).tracks : raw, LIMITS.favorites);

export function toggleFavorite(list: readonly Track[], track: Track): Track[] {
  if (list.some((t) => t.id === track.id)) return list.filter((t) => t.id !== track.id);
  const s = sanitizeTrack(track);
  return s && list.length < LIMITS.favorites ? [s, ...list] : [...list];
}

// --- history -------------------------------------------------------------------------------------------------------------------

export interface HistoryEntry {
  track: Track;
  at: number;
}

/** Newest first. The same song twice in a row counts once. */
export function recordPlay(history: readonly HistoryEntry[], track: Track, at: number = Date.now()): HistoryEntry[] {
  const s = sanitizeTrack(track);
  if (!s) return [...history];
  if (history[0]?.track.id === s.id && at - history[0].at < 60_000) return [...history];
  return [{ track: s, at }, ...history].slice(0, LIMITS.history);
}

export function sanitizeHistory(raw: unknown): HistoryEntry[] {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { entries?: unknown }).entries : raw;
  if (!Array.isArray(src)) return [];
  const out: HistoryEntry[] = [];
  for (const e of src) {
    if (out.length >= LIMITS.history || !e || typeof e !== "object") continue;
    const track = sanitizeTrack((e as { track?: unknown }).track);
    const at = (e as { at?: unknown }).at;
    if (track && typeof at === "number" && Number.isFinite(at)) out.push({ track, at });
  }
  return out;
}

/** Distinct recent songs, newest first. */
export function recentTracks(history: readonly HistoryEntry[], n: number): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const h of history) {
    if (seen.has(h.track.id)) continue;
    seen.add(h.track.id);
    out.push(h.track);
    if (out.length >= n) break;
  }
  return out;
}

// --- last session --------------------------------------------------------------------------------------------------------------

export interface SessionDoc {
  queue: Track[];
  index: number;
  positionMs: number;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
}

export function sanitizeSession(raw: unknown): SessionDoc | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const queue = sanitizeTracks(r.queue, LIMITS.queue);
  if (queue.length === 0) return undefined;
  const index = typeof r.index === "number" && Number.isInteger(r.index) && r.index >= 0 && r.index < queue.length ? r.index : 0;
  const cur = queue[index] as Track;
  const pos = typeof r.positionMs === "number" && Number.isFinite(r.positionMs) ? Math.max(0, Math.min(r.positionMs, cur.durationMs)) : 0;
  return { queue, index, positionMs: pos, shuffle: r.shuffle === true, repeat: r.repeat === "all" || r.repeat === "one" ? r.repeat : "off" };
}

/** Recent searches, newest first, without repeats. */
export function pushSearch(list: readonly string[], q: string, max = 12): string[] {
  const n = q.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!n) return [...list];
  return [n, ...list.filter((x) => x.toLowerCase() !== n.toLowerCase())].slice(0, max);
}

export const sanitizeSearches = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)).slice(0, 12) : []);
