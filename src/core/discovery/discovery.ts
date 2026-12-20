import type { Track } from "../providers/types";

/**
 * Discovery from what is on this device and how it has been listened to. Nothing here talks to a server and
 * nothing is "AI": it is counting and simple matching on titles, artists, albums and folders, and every
 * suggestion says why it was made. Genre is not available because the app does not read tags from files.
 */
export interface LibTrack extends Track {
  folder?: string;
  addedAt?: number;
}
export interface Play {
  trackId: string;
  playedAt: number;
}
export interface Signals {
  tracks: readonly LibTrack[];
  /** Newest first. */
  history: readonly Play[];
  playCounts: Readonly<Record<string, number>>;
  favorites: readonly string[];
}
export interface Suggestion {
  track: LibTrack;
  score: number;
  reason: string;
}

export const GENRE_AVAILABLE = false;
export const GENRE_NOTE = "Genre needs tag data, which the app does not read from your files yet, so there are no genre lists.";

const norm = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim();
const primaryArtist = (t: Track): string => norm(t.artists[0] ?? "");

export function recentlyPlayed(s: Signals, n = 12): LibTrack[] {
  const byId = new Map(s.tracks.map((t) => [t.id, t] as const));
  const seen = new Set<string>();
  const out: LibTrack[] = [];
  for (const h of s.history) {
    const t = byId.get(h.trackId);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
    if (out.length >= n) break;
  }
  return out;
}

export function mostPlayed(s: Signals, n = 12): LibTrack[] {
  const byId = new Map(s.tracks.map((t) => [t.id, t] as const));
  return Object.entries(s.playCounts)
    .filter(([id, c]) => c > 0 && byId.has(id))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([id]) => byId.get(id) as LibTrack);
}

/** How alike two tracks look from the data we have. 0 means nothing in common. */
export function similarity(a: LibTrack, b: LibTrack): { score: number; why: string[] } {
  let score = 0;
  const why: string[] = [];
  const art = new Set(a.artists.map(norm));
  if (b.artists.some((x) => art.has(norm(x)))) {
    score += 3;
    why.push("same artist");
  }
  if (a.album && b.album && norm(a.album) === norm(b.album)) {
    score += 2;
    why.push("same album");
  }
  if (a.folder && b.folder && a.folder === b.folder) {
    score += 1;
    why.push("same folder");
  }
  return { score, why };
}

export function similarTracks(track: LibTrack, s: Signals, n = 10): Suggestion[] {
  const out: Suggestion[] = [];
  for (const t of s.tracks) {
    if (t.id === track.id) continue;
    const { score, why } = similarity(track, t);
    if (score <= 0) continue;
    const plays = Math.log1p(s.playCounts[t.id] ?? 0) * 0.1;
    out.push({ track: t, score: score + plays, reason: `Shares: ${why.join(", ")}` });
  }
  return out.sort((x, y) => y.score - x.score || x.track.id.localeCompare(y.track.id)).slice(0, n);
}

export interface RelatedArtist {
  artist: string;
  /** Number of listening sessions in which both were played. */
  sessions: number;
}

/** Plays further apart than this start a new listening session. */
export const SESSION_GAP_MS = 30 * 60 * 1000;

/**
 * Artists you tend to play in the same sitting as `artist`. This describes YOUR listening, not a general
 * similarity between artists, and it stays empty until there is enough history.
 */
export function relatedArtists(artist: string, s: Signals, n = 8): RelatedArtist[] {
  const byId = new Map(s.tracks.map((t) => [t.id, t] as const));
  const want = norm(artist);
  const plays = [...s.history].sort((a, b) => a.playedAt - b.playedAt);
  const sessions: Set<string>[] = [];
  let cur = new Set<string>();
  let last = -Infinity;
  for (const p of plays) {
    const t = byId.get(p.trackId);
    if (!t) continue;
    if (p.playedAt - last > SESSION_GAP_MS && cur.size > 0) {
      sessions.push(cur);
      cur = new Set();
    }
    last = p.playedAt;
    const a = primaryArtist(t);
    if (a) cur.add(a);
  }
  if (cur.size > 0) sessions.push(cur);
  const counts = new Map<string, number>();
  for (const ses of sessions) {
    if (!ses.has(want)) continue;
    for (const a of ses) if (a !== want) counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  const display = new Map<string, string>();
  for (const t of s.tracks) display.set(primaryArtist(t), t.artists[0] ?? "");
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([a, c]) => ({ artist: display.get(a) ?? a, sessions: c }));
}

/**
 * Suggestions for "what next": favorites and well-played songs you have not heard lately, plus songs that
 * share an artist or album with what you played recently. Deterministic for a given `now`.
 */
export function recommend(s: Signals, now: number, n = 12): Suggestion[] {
  if (s.tracks.length === 0) return [];
  const lastPlayed = new Map<string, number>();
  for (const h of s.history) if (!lastPlayed.has(h.trackId)) lastPlayed.set(h.trackId, h.playedAt);
  const recent = recentlyPlayed(s, 5);
  const fav = new Set(s.favorites);
  const out: Suggestion[] = [];
  for (const t of s.tracks) {
    let score = 0;
    const reasons: string[] = [];
    const lp = lastPlayed.get(t.id);
    const days = lp === undefined ? Infinity : (now - lp) / 86_400_000;
    if (fav.has(t.id)) {
      score += 2;
      reasons.push("a favorite");
    }
    const plays = s.playCounts[t.id] ?? 0;
    if (plays > 0) score += Math.min(2, Math.log1p(plays) * 0.7);
    if (days >= 7 && (fav.has(t.id) || plays >= 2)) {
      score += Math.min(2, days / 30 + 0.5);
      reasons.push(`not played for ${Math.floor(days)} days`);
    }
    let best = 0;
    let bestWhy = "";
    for (const r of recent) {
      if (r.id === t.id) continue;
      const sim = similarity(r, t);
      if (sim.score > best) {
        best = sim.score;
        bestWhy = `${sim.why.join(" and ")} as “${r.title}”`;
      }
    }
    if (best > 0) {
      score += best * 0.8;
      reasons.push(bestWhy);
    }
    // Do not suggest what is playing right now or was just played.
    if (days < 0.02) continue;
    if (score <= 0 || reasons.length === 0) continue;
    out.push({ track: t, score, reason: reasons.join(" · ") });
  }
  return out.sort((a, b) => b.score - a.score || a.track.id.localeCompare(b.track.id)).slice(0, n);
}
