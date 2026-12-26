import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, screen, session, shell, type IpcMainInvokeEvent } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { Readable } from "node:stream";
import { CHANNELS, isAllowedFetchUrl, isSafeExternalUrl, lyricsServerHost, MEDIA_SCHEME, safeHeaders, YT_SCHEME } from "./ipc";
import { createYtService, localeFromTag, serveYtStream, type YtService } from "./ytmusic";
import { challengeFor, cleanQuery, deezerSearch, exchangeCode, newState, newVerifier, refreshTokens, spotifyAuthUrl, spotifyProfileName, spotifyRedirectUri, spotifySearch, startCallbackServer, youtubeSearch, youtubeTest, type Fetcher, type ProviderResponse } from "./providers";
import { isDocName, readDoc, writeDoc } from "./store";
import { Updater } from "./updater";
import { isVaultId, validateCredential, Vault, type SpotifySecret, type YoutubeSecret } from "./vault";
import { DEFAULT_WINDOW, sanitizeWindowState, type WindowState } from "./window";
import { AUDIO_TYPES, EMPTY_LIBRARY, parseRange, readCover, sanitizeLibrary, scanFolders, type LibraryFile, type LibraryTrack } from "./library";

// Must run before the app is ready: lets the page play local files through sonora-media:// with seeking.
protocol.registerSchemesAsPrivileged([
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } },
  // YouTube Music streams (see electron/ytmusic.ts): played by the page's <audio> element, seekable.
  { scheme: YT_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

const statePath = () => path.join(app.getPath("userData"), "window-state.json");

function loadWindowState(): WindowState {
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  try {
    return sanitizeWindowState(JSON.parse(fs.readFileSync(statePath(), "utf8")), displays);
  } catch {
    return DEFAULT_WINDOW;
  }
}

function saveWindowState(win: BrowserWindow): void {
  try {
    const b = win.getNormalBounds();
    const state: WindowState = { ...b, maximized: win.isMaximized() };
    fs.writeFileSync(statePath(), JSON.stringify(state));
  } catch {
    // Persistence is best-effort; never crash on shutdown.
  }
}

let mainWindow: BrowserWindow | null = null;

// --- library -----------------------------------------------------------------------------------
const libraryPath = () => path.join(app.getPath("userData"), "library.json");
let library: LibraryFile = { ...EMPTY_LIBRARY };
/** Only files in the library can be played: the page asks for a track id, never for a path. */
const pathById = new Map<string, string>();

function indexLibrary(): void {
  pathById.clear();
  for (const t of library.tracks) pathById.set(t.id, t.path);
}

function loadLibrary(): void {
  try {
    library = sanitizeLibrary(JSON.parse(fs.readFileSync(libraryPath(), "utf8")));
  } catch {
    library = { ...EMPTY_LIBRARY };
  }
  indexLibrary();
}

function saveLibrary(): void {
  try {
    fs.writeFileSync(libraryPath(), JSON.stringify(library));
  } catch {
    // best effort
  }
}

/** What the page sees: tracks with a playable address, never file paths. */
function publicLibrary(): { folders: string[]; scannedAt: number; tracks: { id: string; title: string; artists: string[]; album?: string; durationMs: number; uri: string }[] } {
  return {
    folders: library.folders,
    scannedAt: library.scannedAt,
    tracks: library.tracks.map((t: LibraryTrack) => ({ id: t.id, title: t.title, artists: t.artists, ...(t.album ? { album: t.album } : {}), durationMs: t.durationMs, uri: `${MEDIA_SCHEME}://t/${t.id}` })),
  };
}

let scanning = false;
async function rescan(): Promise<void> {
  if (scanning) return;
  scanning = true;
  try {
    const tracks = await scanFolders(library.folders, (done, total) => mainWindow?.webContents.send(CHANNELS.libraryProgress, { done, total }));
    library = { ...library, tracks, scannedAt: Date.now() };
    indexLibrary();
    saveLibrary();
  } finally {
    scanning = false;
  }
}

async function serveMedia(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const id = url.pathname.replace(/^\//, "");
  const file = url.hostname === "t" ? pathById.get(id) : undefined;
  const type = file ? AUDIO_TYPES[path.extname(file).toLowerCase()] : undefined;
  if (!file || !type) return new Response("Not found", { status: 404 });
  let size: number;
  try {
    size = (await fs.promises.stat(file)).size;
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const range = parseRange(request.headers.get("range"), size);
  if (range === "invalid") return new Response("Bad range", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const [start, end] = range ? [range.start, range.end] : [0, size - 1];
  const body = Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream;
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      "Content-Type": type,
      // lets the player read the audio for the spectrum display (requested with crossorigin="anonymous")
      "Access-Control-Allow-Origin": "*",
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}

const stateDir = () => path.join(app.getPath("userData"), "state");
let vault: Vault;
let updater: Updater;
let yt: YtService;
/** The one custom lyrics server host the person chose in Settings, if any. */
let lyricsHost: string | undefined;

const netFetch: Fetcher = (url, init) => net.fetch(url, { ...init, signal: AbortSignal.timeout(10_000), redirect: "follow" });

/** A valid Spotify access token, refreshed when needed. Never leaves this process. */
async function spotifyToken(): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const secret = vault.get<SpotifySecret>("spotify");
  if (!secret?.clientId) return { ok: false, error: "Add your Spotify client ID in Settings first." };
  if (!secret.refreshToken) return { ok: false, error: "Sign in to Spotify in Settings first." };
  if (secret.accessToken && secret.expiresAt && secret.expiresAt > Date.now() + 30_000) return { ok: true, token: secret.accessToken };
  const r = await refreshTokens(netFetch, secret.clientId, secret.refreshToken);
  if (!r.ok) {
    vault.recordError("spotify", r.error);
    return { ok: false, error: r.error };
  }
  vault.patch<SpotifySecret>("spotify", { accessToken: r.tokens.accessToken, expiresAt: r.tokens.expiresAt, ...(r.tokens.refreshToken ? { refreshToken: r.tokens.refreshToken } : {}) });
  return { ok: true, token: r.tokens.accessToken };
}

let spotifyBusy = false;
async function spotifyConnect(): Promise<{ ok: boolean; error?: string }> {
  const secret = vault.get<SpotifySecret>("spotify");
  if (!secret?.clientId) return { ok: false, error: "Save your Spotify client ID first." };
  if (spotifyBusy) return { ok: false, error: "A sign-in is already in progress." };
  spotifyBusy = true;
  try {
    const state = newState();
    const verifier = newVerifier();
    const server = await startCallbackServer(state);
    try {
      await shell.openExternal(spotifyAuthUrl(secret.clientId, challengeFor(verifier), state, spotifyRedirectUri(server.port)));
      const code = await server.code;
      const t = await exchangeCode(netFetch, secret.clientId, code, verifier, spotifyRedirectUri(server.port));
      if (!t.ok) {
        vault.recordError("spotify", t.error);
        return { ok: false, error: t.error };
      }
      const name = await spotifyProfileName(t.tokens.accessToken, netFetch);
      vault.patch<SpotifySecret>("spotify", { accessToken: t.tokens.accessToken, expiresAt: t.tokens.expiresAt, ...(t.tokens.refreshToken ? { refreshToken: t.tokens.refreshToken } : {}), ...(name ? { accountName: name } : {}) });
      vault.recordOk("spotify");
      return { ok: true };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Sign-in failed.";
      vault.recordError("spotify", msg);
      return { ok: false, error: msg };
    } finally {
      server.close();
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Sign-in failed." };
  } finally {
    spotifyBusy = false;
  }
}

function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  return mainWindow !== null && event.sender === mainWindow.webContents;
}

function createWindow(): void {
  const state = loadWindowState();
  mainWindow = new BrowserWindow({
    ...state,
    minWidth: 800,
    minHeight: 560,
    backgroundColor: "#07080c",
    title: "Sonora",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  if (state.maximized) mainWindow.maximize();
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("close", () => mainWindow && saveWindowState(mainWindow));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Never allow the app window to navigate away or spawn new windows.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    event.preventDefault();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
}

function registerIpc(): void {
  ipcMain.handle(CHANNELS.libraryLoad, (e) => (isTrustedSender(e) ? publicLibrary() : null));

  ipcMain.handle(CHANNELS.libraryAddFolder, async (e) => {
    if (!isTrustedSender(e) || !mainWindow) return null;
    const r = await dialog.showOpenDialog(mainWindow, { title: "Choose a music folder", properties: ["openDirectory"] });
    const dir = r.filePaths[0];
    if (r.canceled || !dir) return publicLibrary();
    if (!library.folders.includes(dir)) library = { ...library, folders: [...library.folders, dir] };
    await rescan();
    return publicLibrary();
  });

  ipcMain.handle(CHANNELS.libraryRemoveFolder, async (e, dir: unknown) => {
    if (!isTrustedSender(e) || typeof dir !== "string") return null;
    library = { ...library, folders: library.folders.filter((f) => f !== dir) };
    await rescan();
    return publicLibrary();
  });

  ipcMain.handle(CHANNELS.libraryRescan, async (e) => {
    if (!isTrustedSender(e)) return null;
    await rescan();
    return publicLibrary();
  });

  const covers = new Map<string, string | null>();
  ipcMain.handle(CHANNELS.coverFor, async (e, id: unknown) => {
    if (!isTrustedSender(e) || typeof id !== "string") return null;
    const file = pathById.get(id);
    if (!file) return null;
    if (!covers.has(id)) {
      covers.set(id, (await readCover(file)) ?? null);
      if (covers.size > 60) covers.delete(covers.keys().next().value as string);
    }
    return covers.get(id) ?? null;
  });

  // Lyrics lookups go through here (no browser cross-origin limits). https only, small responses, a few headers.
  ipcMain.handle(CHANNELS.httpGet, async (e, url: unknown, headers: unknown) => {
    if (!isTrustedSender(e) || typeof url !== "string" || !isAllowedFetchUrl(url, lyricsHost)) return { ok: false, status: 0, text: "" };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await net.fetch(url, { headers: safeHeaders(headers), signal: ctl.signal, redirect: "follow" });
      const text = (await res.text()).slice(0, 5_000_000);
      return { ok: res.ok, status: res.status, text };
    } catch {
      return { ok: false, status: 0, text: "" };
    } finally {
      clearTimeout(timer);
    }
  });

  ipcMain.handle(CHANNELS.storeLoad, (e, name: unknown) => (isTrustedSender(e) && isDocName(name) ? readDoc(stateDir(), name) : null));
  ipcMain.handle(CHANNELS.storeSave, (e, name: unknown, text: unknown) => (isTrustedSender(e) && isDocName(name) && typeof text === "string" ? writeDoc(stateDir(), name, text) : false));

  ipcMain.handle(CHANNELS.setLyricsServer, (e, url: unknown) => {
    if (!isTrustedSender(e)) return false;
    lyricsHost = lyricsServerHost(url);
    return true;
  });

  ipcMain.handle(CHANNELS.updateState, (e) => (isTrustedSender(e) ? updater.getState() : null));
  ipcMain.handle(CHANNELS.updateCheck, (e) => (isTrustedSender(e) ? updater.check() : null));
  ipcMain.handle(CHANNELS.updateDownload, (e) => (isTrustedSender(e) ? updater.download() : null));
  ipcMain.handle(CHANNELS.updateInstall, (e) => (isTrustedSender(e) ? updater.install() : false));
  ipcMain.handle(CHANNELS.updatePrefs, (e, prefs: unknown) => (isTrustedSender(e) ? updater.setPrefs(prefs) : null));

  ipcMain.handle(CHANNELS.vaultList, (e) => (isTrustedSender(e) ? [vault.status("youtube"), vault.status("spotify")] : null));
  ipcMain.handle(CHANNELS.vaultSave, async (e, id: unknown, value: unknown) => {
    if (!isTrustedSender(e) || !isVaultId(id)) return { ok: false, error: "Not allowed." };
    const v = validateCredential(id, value);
    if (!v.ok) return v;
    const prev = id === "spotify" ? vault.get<SpotifySecret>("spotify") : undefined;
    // a new Spotify client ID invalidates the old login; the same one keeps it
    const secret = id === "youtube" ? ({ apiKey: v.value } satisfies YoutubeSecret) : prev && prev.clientId === v.value ? prev : ({ clientId: v.value } satisfies SpotifySecret);
    const saved = vault.set(id, secret);
    if (!saved.ok) return saved;
    if (id === "youtube") {
      const t = await youtubeTest(v.value, netFetch);
      if (t.ok) vault.recordOk("youtube");
      else vault.recordError("youtube", t.error);
      return { ok: true, tested: t.ok, message: t.ok ? "Saved and checked: YouTube accepted the key." : `Saved, but the check failed: ${t.error} The key is kept; fix the cause and press Test.` };
    }
    return { ok: true, tested: false, message: "Saved. Now press Sign in to connect your Spotify account." };
  });
  ipcMain.handle(CHANNELS.vaultRemove, (e, id: unknown) => (isTrustedSender(e) && isVaultId(id) ? vault.remove(id) : false));
  ipcMain.handle(CHANNELS.vaultTest, async (e, id: unknown) => {
    if (!isTrustedSender(e) || !isVaultId(id)) return { ok: false, message: "Not allowed." };
    if (id === "youtube") {
      const k = vault.get<YoutubeSecret>("youtube");
      if (!k) return { ok: false, message: "No key saved." };
      const t = await youtubeTest(k.apiKey, netFetch);
      if (t.ok) vault.recordOk("youtube");
      else vault.recordError("youtube", t.error);
      return { ok: t.ok, message: t.ok ? "YouTube accepted the key." : t.error };
    }
    const tok = await spotifyToken();
    if (!tok.ok) return { ok: false, message: tok.error };
    const name = await spotifyProfileName(tok.token, netFetch);
    if (!name) {
      vault.recordError("spotify", "Spotify did not answer the check.");
      return { ok: false, message: "Spotify did not answer the check." };
    }
    vault.patch<SpotifySecret>("spotify", { accountName: name });
    vault.recordOk("spotify");
    return { ok: true, message: `Connected as ${name}.` };
  });
  ipcMain.handle(CHANNELS.spotifyConnect, (e) => (isTrustedSender(e) ? spotifyConnect() : { ok: false, error: "Not allowed." }));
  ipcMain.handle(CHANNELS.spotifyDisconnect, (e) => {
    if (!isTrustedSender(e)) return false;
    const s = vault.get<SpotifySecret>("spotify");
    return s ? vault.set("spotify", { clientId: s.clientId }).ok : false;
  });

  // YouTube Music: search, suggestions and "get this song ready". Only a query or a video id comes from the page.
  ipcMain.handle(CHANNELS.ytSearch, async (e, query: unknown) => {
    const q = cleanQuery(query);
    if (!isTrustedSender(e) || !q) return { ok: false, error: "Type something to search for." };
    return yt.search(q);
  });
  ipcMain.handle(CHANNELS.ytSuggest, async (e, query: unknown) => {
    const q = cleanQuery(query);
    if (!isTrustedSender(e) || !q) return { ok: false, error: "Type something to search for." };
    return yt.suggest(q);
  });
  ipcMain.handle(CHANNELS.ytPrepare, async (e, videoId: unknown, fresh: unknown) => {
    if (!isTrustedSender(e) || typeof videoId !== "string") return { ok: false, error: "Not allowed." };
    return yt.prepare(videoId, fresh === true);
  });

  ipcMain.handle(CHANNELS.providerSearch, async (e, provider: unknown, query: unknown): Promise<ProviderResponse> => {
    const q = cleanQuery(query);
    if (!isTrustedSender(e) || !q) return { ok: false, status: 0, error: "Type something to search for." };
    if (provider === "deezer") return deezerSearch(q, netFetch);
    if (provider === "youtube") {
      const k = vault.get<YoutubeSecret>("youtube");
      if (!k) return { ok: false, status: 0, error: "Add a YouTube Data API key in Settings first." };
      const r = await youtubeSearch(k.apiKey, q, netFetch);
      if (r.ok) vault.recordOk("youtube");
      else vault.recordError("youtube", r.error);
      return r;
    }
    if (provider === "spotify") {
      const t = await spotifyToken();
      if (!t.ok) return { ok: false, status: 0, error: t.error };
      const r = await spotifySearch(t.token, q, netFetch);
      if (r.ok) vault.recordOk("spotify");
      else vault.recordError("spotify", r.error);
      return r;
    }
    return { ok: false, status: 0, error: "Unknown source." };
  });

  ipcMain.handle(CHANNELS.appVersion, (e) => (isTrustedSender(e) ? app.getVersion() : null));

  ipcMain.handle(CHANNELS.toggleFullscreen, (e) => {
    if (!isTrustedSender(e) || !mainWindow) return false;
    mainWindow.setFullScreen(!mainWindow.isFullScreen());
    return mainWindow.isFullScreen();
  });

  ipcMain.handle(CHANNELS.setAlwaysOnTop, (e, value: unknown) => {
    if (!isTrustedSender(e) || !mainWindow || typeof value !== "boolean") return false;
    mainWindow.setAlwaysOnTop(value);
    return mainWindow.isAlwaysOnTop();
  });

  ipcMain.handle(CHANNELS.openExternal, async (e, url: unknown) => {
    if (!isTrustedSender(e) || typeof url !== "string" || !isSafeExternalUrl(url)) return false;
    await shell.openExternal(url);
    return true;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  void app.whenReady().then(() => {
    loadLibrary();
    // The page never needs camera, microphone, notifications, etc.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    vault = new Vault(path.join(stateDir(), "vault.json"), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (p) => safeStorage.encryptString(p),
      decrypt: (b) => safeStorage.decryptString(b),
    });
    updater = new Updater(app.getPath("userData"), app.getVersion(), app.isPackaged, Boolean(process.env.PORTABLE_EXECUTABLE_FILE), (st) => mainWindow?.webContents.send(CHANNELS.updateEvent, st));
    protocol.handle(MEDIA_SCHEME, serveMedia);
    // Node's own fetch (not the browser stack) so that the User-Agent and Referer YouTube expects are sent as given.
    yt = createYtService({ fetch: (url, init) => fetch(url, init as RequestInit), locale: localeFromTag(app.getLocale()) });
    protocol.handle(YT_SCHEME, (request) => serveYtStream(request.url, request.headers.get("range"), { streams: yt.streams, fetch: (url, init) => fetch(url, init) }, request.signal));
    registerIpc();
    createWindow();
    updater.start();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
