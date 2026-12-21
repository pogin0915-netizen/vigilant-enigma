/**
 * Local music library: finds audio files, reads their tags, and serves them with byte ranges.
 * Plain Node code with no Electron imports, so it is unit-tested directly.
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseFile } from "music-metadata";

/** Formats Chromium's media stack can play. (WMA is left out on purpose: it cannot be played here.) */
export const AUDIO_TYPES: Readonly<Record<string, string>> = {
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
};

export interface LibraryTrack {
  id: string;
  path: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs: number;
}

export interface LibraryFile {
  folders: string[];
  tracks: LibraryTrack[];
  scannedAt: number;
}

export const EMPTY_LIBRARY: LibraryFile = { folders: [], tracks: [], scannedAt: 0 };

const MAX_FILES = 50_000;
const MAX_DEPTH = 12;

export const isAudioFile = (p: string): boolean => path.extname(p).toLowerCase() in AUDIO_TYPES;
export const trackIdFor = (p: string): string => createHash("sha1").update(path.resolve(p).toLowerCase()).digest("hex").slice(0, 16);

/** All audio files under `root`, depth-first. Hidden folders and unreadable folders are skipped. */
export async function findAudioFiles(root: string, limit = MAX_FILES): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || out.length >= limit) return;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (out.length >= limit) return;
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (e.isFile() && isAudioFile(full)) out.push(full);
    }
  };
  await walk(root, 0);
  return out;
}

const cleanName = (file: string): string => path.basename(file, path.extname(file)).replace(/[_]+/g, " ").trim();

/** Read one file's tags. A file with unreadable tags still becomes a track, named after the file. */
export async function readTrack(file: string): Promise<LibraryTrack | undefined> {
  let title = "";
  let artists: string[] = [];
  let album: string | undefined;
  let durationMs = 0;
  try {
    const m = await parseFile(file, { duration: true, skipCovers: true });
    title = (m.common.title ?? "").trim();
    artists = (m.common.artists && m.common.artists.length > 0 ? m.common.artists : m.common.artist ? [m.common.artist] : []).map((a) => a.trim()).filter(Boolean);
    album = m.common.album?.trim() || undefined;
    durationMs = Math.round((m.format.duration ?? 0) * 1000);
  } catch {
    // keep the filename-based fallbacks
  }
  if (!title) {
    // "Artist - Title" is a common file name pattern, used only when the file has no title tag
    const name = cleanName(file);
    const m = /^(.+?)\s+-\s+(.+)$/.exec(name);
    if (m && artists.length === 0) {
      artists = [(m[1] as string).trim()];
      title = (m[2] as string).trim();
    } else title = name;
  }
  if (!(durationMs > 0)) return undefined; // not playable audio (or too short to read), so not listed
  return { id: trackIdFor(file), path: file, title, artists, ...(album ? { album } : {}), durationMs };
}

/** Scan folders with a few files read at a time. `onProgress` gets the count of files read so far. */
export async function scanFolders(folders: readonly string[], onProgress?: (done: number, total: number) => void, concurrency = 6): Promise<LibraryTrack[]> {
  const files = new Set<string>();
  for (const f of folders) for (const p of await findAudioFiles(f)) files.add(p);
  const list = [...files];
  const out: LibraryTrack[] = [];
  let next = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= list.length) return;
      const t = await readTrack(list[i] as string);
      if (t) out.push(t);
      done++;
      if (done % 25 === 0 || done === list.length) onProgress?.(done, list.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, list.length)) }, worker));
  out.sort((a, b) => (a.artists[0] ?? "").localeCompare(b.artists[0] ?? "") || (a.album ?? "").localeCompare(b.album ?? "") || a.title.localeCompare(b.title));
  return out;
}

/** Parse an HTTP Range header ("bytes=a-b", "bytes=a-", "bytes=-n") against a file size. */
export function parseRange(header: string | null | undefined, size: number): { start: number; end: number } | "invalid" | undefined {
  if (!header) return undefined;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  let start: number;
  let end: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return "invalid";
  return { start, end };
}

/** Embedded cover art as a data URL (small ones only), or undefined. */
export async function readCover(file: string): Promise<string | undefined> {
  try {
    const m = await parseFile(file, { skipCovers: false, duration: false });
    const pic = m.common.picture?.[0];
    if (!pic || pic.data.length > 3_000_000) return undefined;
    const type = /^image\/(png|jpeg|jpg|webp|gif)$/.test(pic.format) ? pic.format : "image/jpeg";
    return `data:${type};base64,${Buffer.from(pic.data).toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** Defensive read of the saved library file: anything malformed becomes an empty library. */
export function sanitizeLibrary(raw: unknown): LibraryFile {
  if (!raw || typeof raw !== "object") return { ...EMPTY_LIBRARY };
  const r = raw as Record<string, unknown>;
  const folders = Array.isArray(r.folders) ? r.folders.filter((f): f is string => typeof f === "string" && f.length > 0).slice(0, 100) : [];
  const tracks: LibraryTrack[] = [];
  if (Array.isArray(r.tracks)) {
    for (const t of r.tracks.slice(0, MAX_FILES)) {
      if (!t || typeof t !== "object") continue;
      const o = t as Record<string, unknown>;
      if (typeof o.path !== "string" || typeof o.title !== "string" || typeof o.durationMs !== "number" || !(o.durationMs > 0) || !isAudioFile(o.path)) continue;
      const artists = Array.isArray(o.artists) ? o.artists.filter((a): a is string => typeof a === "string") : [];
      tracks.push({ id: trackIdFor(o.path), path: o.path, title: o.title, artists, ...(typeof o.album === "string" && o.album ? { album: o.album } : {}), durationMs: o.durationMs });
    }
  }
  return { folders, tracks, scannedAt: typeof r.scannedAt === "number" ? r.scannedAt : 0 };
}
