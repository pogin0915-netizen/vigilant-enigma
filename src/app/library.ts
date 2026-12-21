import type { Track } from "@/core/providers/types";
import { makeTrackId } from "@/core/providers/types";
import { getBridge } from "@/shared/bridge";
import { createStore } from "./store";

export interface LibraryState {
  folders: string[];
  tracks: Track[];
  scannedAt: number;
  scanning: boolean;
  progress: { done: number; total: number } | undefined;
  /** True when running without the desktop shell (plain browser), where there is no file access. */
  noShell: boolean;
  error: string | undefined;
}

export const libraryStore = createStore<LibraryState>({ folders: [], tracks: [], scannedAt: 0, scanning: false, progress: undefined, noShell: false, error: undefined });

interface PublicTrack {
  id: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs: number;
  uri: string;
}
interface PublicLibrary {
  folders: string[];
  scannedAt: number;
  tracks: PublicTrack[];
}

/** Check what came over the bridge instead of trusting its shape. */
export function parseLibrary(raw: unknown): { folders: string[]; scannedAt: number; tracks: Track[] } | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<PublicLibrary>;
  if (!Array.isArray(r.folders) || !Array.isArray(r.tracks)) return undefined;
  const tracks: Track[] = [];
  for (const t of r.tracks) {
    if (!t || typeof t.id !== "string" || typeof t.title !== "string" || typeof t.uri !== "string" || typeof t.durationMs !== "number") continue;
    tracks.push({
      id: makeTrackId("local", t.id),
      provider: "local",
      providerTrackId: t.id,
      title: t.title,
      artists: Array.isArray(t.artists) ? t.artists.filter((a): a is string => typeof a === "string") : [],
      ...(t.album ? { album: t.album } : {}),
      durationMs: t.durationMs,
      uri: t.uri,
    });
  }
  return { folders: r.folders.filter((f): f is string => typeof f === "string"), scannedAt: typeof r.scannedAt === "number" ? r.scannedAt : 0, tracks };
}

function apply(raw: unknown): void {
  const lib = parseLibrary(raw);
  if (lib) libraryStore.set({ ...lib, error: undefined });
}

export async function loadLibrary(): Promise<void> {
  const b = getBridge();
  if (!b) {
    libraryStore.set({ noShell: true });
    return;
  }
  b.onLibraryProgress((p) => libraryStore.set({ progress: p }));
  apply(await b.libraryLoad());
}

async function run(job: () => Promise<unknown>): Promise<void> {
  libraryStore.set({ scanning: true, progress: undefined, error: undefined });
  try {
    apply(await job());
  } catch (e) {
    libraryStore.set({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    libraryStore.set({ scanning: false, progress: undefined });
  }
}

export const library = {
  addFolder: () => run(() => (getBridge() as NonNullable<ReturnType<typeof getBridge>>).libraryAddFolder()),
  removeFolder: (dir: string) => run(() => (getBridge() as NonNullable<ReturnType<typeof getBridge>>).libraryRemoveFolder(dir)),
  rescan: () => run(() => (getBridge() as NonNullable<ReturnType<typeof getBridge>>).libraryRescan()),
};
