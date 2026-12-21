import { contextBridge, ipcRenderer } from "electron";

// Sandboxed preloads can only require "electron", so channel names are inlined.
// Keep in sync with electron/ipc.ts.
const CH = {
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

const api = {
  getVersion: (): Promise<string | null> => ipcRenderer.invoke(CH.appVersion),
  toggleFullscreen: (): Promise<boolean> => ipcRenderer.invoke(CH.toggleFullscreen),
  setAlwaysOnTop: (value: boolean): Promise<boolean> => ipcRenderer.invoke(CH.setAlwaysOnTop, value),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke(CH.openExternal, url),
  libraryLoad: (): Promise<unknown> => ipcRenderer.invoke(CH.libraryLoad),
  libraryAddFolder: (): Promise<unknown> => ipcRenderer.invoke(CH.libraryAddFolder),
  libraryRemoveFolder: (dir: string): Promise<unknown> => ipcRenderer.invoke(CH.libraryRemoveFolder, dir),
  libraryRescan: (): Promise<unknown> => ipcRenderer.invoke(CH.libraryRescan),
  onLibraryProgress: (fn: (p: { done: number; total: number }) => void): (() => void) => {
    const h = (_e: unknown, p: { done: number; total: number }) => fn(p);
    ipcRenderer.on(CH.libraryProgress, h);
    return () => ipcRenderer.removeListener(CH.libraryProgress, h);
  },
  coverFor: (id: string): Promise<string | null> => ipcRenderer.invoke(CH.coverFor, id),
  httpGet: (url: string, headers?: Record<string, string>): Promise<{ ok: boolean; status: number; text: string }> => ipcRenderer.invoke(CH.httpGet, url, headers),
};

contextBridge.exposeInMainWorld("sonora", api);
