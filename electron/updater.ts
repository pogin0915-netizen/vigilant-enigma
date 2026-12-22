import { autoUpdater, type ProgressInfo, type UpdateInfo } from "electron-updater";
import * as path from "node:path";
import { readDoc, writeDoc } from "./store";

/** Where new builds are published. The same address the installer's builds are uploaded to by the Windows workflow. */
export const UPDATE_FEED = "https://github.com/pogin0915-netizen/vigilant-enigma/releases/download/pc-latest";
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export interface UpdatePrefs {
  autoCheck: boolean;
  autoDownload: boolean;
}

export type UpdateStatus = "idle" | "checking" | "available" | "not-available" | "downloading" | "downloaded" | "error";

export interface UpdateState {
  supported: boolean;
  /** Why updating is not possible here (development run, portable copy). */
  reason?: string;
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  progressPercent?: number;
  lastCheckedAt?: number;
  error?: string;
  prefs: UpdatePrefs;
}

const DEFAULT_PREFS: UpdatePrefs = { autoCheck: true, autoDownload: false };

export function sanitizePrefs(raw: unknown): UpdatePrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { autoCheck: typeof r.autoCheck === "boolean" ? r.autoCheck : DEFAULT_PREFS.autoCheck, autoDownload: typeof r.autoDownload === "boolean" ? r.autoDownload : DEFAULT_PREFS.autoDownload };
}

/** Release notes can arrive as text or as a list; show plain text only. */
export function notesText(n: unknown): string | undefined {
  const raw = typeof n === "string" ? n : Array.isArray(n) ? n.map((x) => (x && typeof x === "object" && "note" in x ? String((x as { note: unknown }).note ?? "") : "")).join("\n") : "";
  const text = raw.replace(/<[^>]*>/g, "").replace(/\s+\n/g, "\n").trim();
  return text ? text.slice(0, 2000) : undefined;
}

export class Updater {
  private state: UpdateState;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly prefsDir: string;

  constructor(
    private readonly userData: string,
    private readonly version: string,
    private readonly packaged: boolean,
    private readonly portable: boolean,
    private readonly emit: (s: UpdateState) => void,
  ) {
    this.prefsDir = path.join(userData, "state");
    const stored = readDoc(this.prefsDir, "update-prefs");
    const prefs = sanitizePrefs(stored ? safeParse(stored) : undefined);
    const supported = packaged && !portable;
    this.state = {
      supported,
      ...(supported ? {} : { reason: portable ? "The portable copy cannot update itself. Download the newest portable file again, or use the installer for automatic updates." : "Updates only work in the installed app, not in a development run." }),
      status: "idle",
      currentVersion: version,
      prefs,
    };
  }

  getState(): UpdateState {
    return this.state;
  }

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.emit(this.state);
  }

  start(): void {
    if (!this.state.supported) return;
    autoUpdater.setFeedURL({ provider: "generic", url: UPDATE_FEED });
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.on("checking-for-update", () => this.set({ status: "checking", error: undefined }));
    autoUpdater.on("update-available", (i: UpdateInfo) => {
      this.set({ status: "available", latestVersion: i.version, ...(notesText(i.releaseNotes) ? { releaseNotes: notesText(i.releaseNotes) as string } : {}), lastCheckedAt: Date.now() });
      if (this.state.prefs.autoDownload) void this.download();
    });
    autoUpdater.on("update-not-available", (i: UpdateInfo) => this.set({ status: "not-available", latestVersion: i.version, lastCheckedAt: Date.now() }));
    autoUpdater.on("download-progress", (p: ProgressInfo) => this.set({ status: "downloading", progressPercent: Math.round(p.percent) }));
    autoUpdater.on("update-downloaded", (i: UpdateInfo) => this.set({ status: "downloaded", latestVersion: i.version, progressPercent: 100 }));
    autoUpdater.on("error", (e: Error) => this.set({ status: "error", error: friendly(e), lastCheckedAt: Date.now() }));
    if (this.state.prefs.autoCheck) setTimeout(() => void this.check(), 8000);
    this.timer = setInterval(() => {
      if (this.state.prefs.autoCheck && (this.state.status === "idle" || this.state.status === "not-available" || this.state.status === "error")) void this.check();
    }, CHECK_EVERY_MS);
  }

  async check(): Promise<UpdateState> {
    if (!this.state.supported || this.state.status === "checking" || this.state.status === "downloading") return this.state;
    try {
      await autoUpdater.checkForUpdates();
    } catch (e) {
      this.set({ status: "error", error: friendly(e), lastCheckedAt: Date.now() });
    }
    return this.state;
  }

  async download(): Promise<UpdateState> {
    if (!this.state.supported || this.state.status !== "available") return this.state;
    this.set({ status: "downloading", progressPercent: 0 });
    try {
      await autoUpdater.downloadUpdate();
    } catch (e) {
      this.set({ status: "error", error: friendly(e) });
    }
    return this.state;
  }

  install(): boolean {
    if (this.state.status !== "downloaded") return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  }

  setPrefs(raw: unknown): UpdateState {
    const prefs = sanitizePrefs({ ...this.state.prefs, ...(raw && typeof raw === "object" ? raw : {}) });
    writeDoc(this.prefsDir, "update-prefs", JSON.stringify(prefs));
    this.set({ prefs });
    return this.state;
  }

  dispose(): void {
    clearInterval(this.timer);
  }
}

const safeParse = (t: string): unknown => {
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};

function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ERR_INTERNET|ERR_NAME|net::/i.test(m)) return "Could not reach the update server. Check your internet connection.";
  if (/404|Cannot find latest/i.test(m)) return "No update information was found on the update server yet.";
  if (/sha512|checksum/i.test(m)) return "The downloaded update did not pass its integrity check and was discarded. Try again.";
  return m.replace(/\s+/g, " ").slice(0, 200);
}
