export interface UpdateState {
  supported: boolean;
  reason?: string;
  status: "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  progressPercent?: number;
  lastCheckedAt?: number;
  error?: string;
  prefs: { autoCheck: boolean; autoDownload: boolean };
}

export interface VaultStatus {
  id: "youtube" | "spotify";
  configured: boolean;
  masked?: string;
  savedAt?: number;
  lastOkAt?: number;
  lastError?: string;
  lastErrorAt?: number;
  signedIn?: boolean;
  accountName?: string;
  encryptionAvailable: boolean;
}

import type { YtSong } from "../core/innertube";

export type ProviderResponse = { ok: true; data: unknown } | { ok: false; status: number; error: string };

export type YtSearchResult = { ok: true; songs: YtSong[] } | { ok: false; error: string };

/** Typed view of the API exposed by electron/preload.ts. */
export interface SonoraBridge {
  getVersion(): Promise<string | null>;
  toggleFullscreen(): Promise<boolean>;
  setAlwaysOnTop(value: boolean): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
  libraryLoad(): Promise<unknown>;
  libraryAddFolder(): Promise<unknown>;
  libraryRemoveFolder(dir: string): Promise<unknown>;
  libraryRescan(): Promise<unknown>;
  onLibraryProgress(fn: (p: { done: number; total: number }) => void): () => void;
  coverFor(id: string): Promise<string | null>;
  httpGet(url: string, headers?: Record<string, string>): Promise<{ ok: boolean; status: number; text: string }>;
  storeLoad(name: string): Promise<string | null>;
  storeSave(name: string, text: string): Promise<boolean>;
  setLyricsServer(url: string): Promise<boolean>;
  updateState(): Promise<UpdateState | null>;
  updateCheck(): Promise<UpdateState | null>;
  updateDownload(): Promise<UpdateState | null>;
  updateInstall(): Promise<boolean>;
  updatePrefs(prefs: { autoCheck?: boolean; autoDownload?: boolean }): Promise<UpdateState | null>;
  onUpdate(fn: (state: UpdateState) => void): () => void;
  vaultList(): Promise<VaultStatus[] | null>;
  vaultSave(id: "youtube" | "spotify", value: string): Promise<{ ok: boolean; error?: string; tested?: boolean; message?: string }>;
  vaultRemove(id: "youtube" | "spotify"): Promise<boolean>;
  vaultTest(id: "youtube" | "spotify"): Promise<{ ok: boolean; message: string }>;
  spotifyConnect(): Promise<{ ok: boolean; error?: string }>;
  spotifyDisconnect(): Promise<boolean>;
  providerSearch(provider: "deezer" | "youtube" | "spotify", query: string): Promise<ProviderResponse>;
  /** YouTube Music (unofficial interface). Everything is done by the app, never by the page. */
  ytSearch(query: string): Promise<YtSearchResult>;
  ytSuggest(query: string): Promise<{ ok: true; queries: string[] } | { ok: false; error: string }>;
  ytPrepare(videoId: string, fresh?: boolean): Promise<{ ok: true; durationMs?: number; expiresAt: number } | { ok: false; error: string }>;
}

declare global {
  interface Window {
    sonora?: SonoraBridge;
  }
}

/** The bridge is absent when running in a plain browser (e.g. vite dev without Electron). */
export function getBridge(): SonoraBridge | undefined {
  return typeof window === "undefined" ? undefined : window.sonora;
}
