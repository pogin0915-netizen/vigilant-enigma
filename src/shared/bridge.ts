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
