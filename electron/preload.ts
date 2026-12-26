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
  storeLoad: "sonora:store:load",
  storeSave: "sonora:store:save",
  updateState: "sonora:update:state",
  updateCheck: "sonora:update:check",
  updateDownload: "sonora:update:download",
  updateInstall: "sonora:update:install",
  updatePrefs: "sonora:update:prefs",
  updateEvent: "sonora:update:event",
  vaultList: "sonora:vault:list",
  vaultSave: "sonora:vault:save",
  vaultRemove: "sonora:vault:remove",
  vaultTest: "sonora:vault:test",
  spotifyConnect: "sonora:spotify:connect",
  spotifyDisconnect: "sonora:spotify:disconnect",
  providerSearch: "sonora:provider:search",
  setLyricsServer: "sonora:lyrics:set-server",
  ytSearch: "sonora:yt:search",
  ytSuggest: "sonora:yt:suggest",
  ytPrepare: "sonora:yt:prepare",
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
  storeLoad: (name: string): Promise<string | null> => ipcRenderer.invoke(CH.storeLoad, name),
  storeSave: (name: string, text: string): Promise<boolean> => ipcRenderer.invoke(CH.storeSave, name, text),
  setLyricsServer: (url: string): Promise<boolean> => ipcRenderer.invoke(CH.setLyricsServer, url),
  updateState: (): Promise<unknown> => ipcRenderer.invoke(CH.updateState),
  updateCheck: (): Promise<unknown> => ipcRenderer.invoke(CH.updateCheck),
  updateDownload: (): Promise<unknown> => ipcRenderer.invoke(CH.updateDownload),
  updateInstall: (): Promise<boolean> => ipcRenderer.invoke(CH.updateInstall),
  updatePrefs: (prefs: { autoCheck?: boolean; autoDownload?: boolean }): Promise<unknown> => ipcRenderer.invoke(CH.updatePrefs, prefs),
  onUpdate: (fn: (state: unknown) => void): (() => void) => {
    const h = (_e: unknown, st: unknown) => fn(st);
    ipcRenderer.on(CH.updateEvent, h);
    return () => ipcRenderer.removeListener(CH.updateEvent, h);
  },
  vaultList: (): Promise<unknown> => ipcRenderer.invoke(CH.vaultList),
  vaultSave: (id: string, value: string): Promise<unknown> => ipcRenderer.invoke(CH.vaultSave, id, value),
  vaultRemove: (id: string): Promise<boolean> => ipcRenderer.invoke(CH.vaultRemove, id),
  vaultTest: (id: string): Promise<unknown> => ipcRenderer.invoke(CH.vaultTest, id),
  spotifyConnect: (): Promise<unknown> => ipcRenderer.invoke(CH.spotifyConnect),
  spotifyDisconnect: (): Promise<boolean> => ipcRenderer.invoke(CH.spotifyDisconnect),
  providerSearch: (provider: string, query: string): Promise<unknown> => ipcRenderer.invoke(CH.providerSearch, provider, query),
  ytSearch: (query: string): Promise<unknown> => ipcRenderer.invoke(CH.ytSearch, query),
  ytSuggest: (query: string): Promise<unknown> => ipcRenderer.invoke(CH.ytSuggest, query),
  ytPrepare: (videoId: string, fresh?: boolean): Promise<unknown> => ipcRenderer.invoke(CH.ytPrepare, videoId, fresh === true),
};

contextBridge.exposeInMainWorld("sonora", api);
