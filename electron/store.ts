import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Small JSON documents the page keeps in the app's data folder (playlists, favourites, history, the last queue).
 * Writes go to a temporary file first and are then moved into place, and the previous copy is kept as ".bak", so a crash
 * or power cut in the middle of a save cannot leave a half-written file behind. Names are a fixed list: the page cannot
 * choose a file name or path.
 */
export const DOC_NAMES = ["playlists", "favorites", "history", "session", "searches"] as const;
export type DocName = (typeof DOC_NAMES)[number];
export const MAX_DOC_BYTES = 8_000_000;

export function isDocName(v: unknown): v is DocName {
  return typeof v === "string" && (DOC_NAMES as readonly string[]).includes(v);
}

const file = (dir: string, name: string) => path.join(dir, `${name}.json`);

/** The saved text, or the backup if the main file is missing or damaged, or null. */
export function readDoc(dir: string, name: string): string | null {
  for (const f of [file(dir, name), `${file(dir, name)}.bak`]) {
    try {
      const text = fs.readFileSync(f, "utf8");
      JSON.parse(text);
      return text;
    } catch {
      // try the next copy
    }
  }
  return null;
}

/** Saves `text` (which must be valid JSON and not too large). Returns false if it could not be saved. */
export function writeDoc(dir: string, name: string, text: string): boolean {
  if (typeof text !== "string" || text.length > MAX_DOC_BYTES) return false;
  try {
    JSON.parse(text);
  } catch {
    return false;
  }
  const target = file(dir, name);
  const tmp = `${target}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, text, "utf8");
    if (fs.existsSync(target)) fs.copyFileSync(target, `${target}.bak`);
    fs.renameSync(tmp, target);
    return true;
  } catch {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // nothing more to do
    }
    return false;
  }
}
