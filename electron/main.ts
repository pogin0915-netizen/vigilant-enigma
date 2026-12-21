import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell, type IpcMainInvokeEvent } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { Readable } from "node:stream";
import { CHANNELS, isSafeExternalUrl, isSafeHttpUrl, MEDIA_SCHEME, safeHeaders } from "./ipc";
import { AUDIO_TYPES, EMPTY_LIBRARY, parseRange, readCover, sanitizeLibrary, scanFolders, type LibraryFile, type LibraryTrack } from "./library";

// Must run before the app is ready: lets the page play local files through sonora-media:// with seeking.
protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  maximized: boolean;
}

const DEFAULT_STATE: WindowState = { width: 1280, height: 800, maximized: false };
const statePath = () => path.join(app.getPath("userData"), "window-state.json");

function loadWindowState(): WindowState {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), "utf8")) as Partial<WindowState>;
    const width = Number(raw.width);
    const height = Number(raw.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 640 || height < 480) {
      return DEFAULT_STATE;
    }
    return {
      width,
      height,
      x: Number.isFinite(raw.x) ? raw.x : undefined,
      y: Number.isFinite(raw.y) ? raw.y : undefined,
      maximized: raw.maximized === true,
    };
  } catch {
    return DEFAULT_STATE;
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
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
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
    if (!isTrustedSender(e) || typeof url !== "string" || !isSafeHttpUrl(url)) return { ok: false, status: 0, text: "" };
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
    protocol.handle(MEDIA_SCHEME, serveMedia);
    registerIpc();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
