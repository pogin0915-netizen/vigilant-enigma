import * as path from "node:path";
import { readDoc, writeDoc } from "./store";

/**
 * Saved credentials. Every secret is encrypted with the operating system's protection (Electron safeStorage, which on Windows
 * ties it to the signed-in Windows user) before it touches the disk. If that protection is not available nothing is saved:
 * there is no plain-text fallback. The page only ever receives a status (set or not, last four characters, last result), never
 * the secret itself.
 */
export type VaultId = "youtube" | "spotify";
export const VAULT_IDS: readonly VaultId[] = ["youtube", "spotify"];
export const isVaultId = (v: unknown): v is VaultId => typeof v === "string" && (VAULT_IDS as readonly string[]).includes(v);

export interface Cipher {
  available(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

interface Entry {
  enc: string;
  savedAt: number;
  lastOkAt?: number;
  lastError?: string;
  lastErrorAt?: number;
}

export interface VaultStatus {
  id: VaultId;
  configured: boolean;
  /** Last four characters of the main credential, e.g. "••••••••a1b2". Never the full value. */
  masked?: string;
  savedAt?: number;
  lastOkAt?: number;
  lastError?: string;
  lastErrorAt?: number;
  /** Spotify only: signed in (a login token is stored). */
  signedIn?: boolean;
  /** Spotify only: the account name shown after sign-in. */
  accountName?: string;
  encryptionAvailable: boolean;
}

export interface YoutubeSecret {
  apiKey: string;
}
export interface SpotifySecret {
  clientId: string;
  accessToken?: string;
  refreshToken?: string;
  /** Epoch ms when the access token stops working. */
  expiresAt?: number;
  accountName?: string;
}

export function maskSecret(s: string): string {
  return s.length <= 8 ? "••••" : `••••••••${s.slice(-4)}`;
}

/** Checks the shape of what the person typed before it is stored or sent anywhere. */
export function validateCredential(id: VaultId, value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string") return { ok: false, error: "Enter the value as text." };
  const v = value.trim();
  if (id === "youtube") {
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(v)) return { ok: false, error: "That does not look like a YouTube Data API key (letters, digits, - and _, about 39 characters)." };
    return { ok: true, value: v };
  }
  if (!/^[A-Fa-f0-9]{32}$/.test(v)) return { ok: false, error: "A Spotify client ID is 32 letters and digits (0-9, a-f). Copy it from your app in the Spotify developer dashboard." };
  return { ok: true, value: v.toLowerCase() };
}

const mainSecret = (id: VaultId, s: unknown): string | undefined => {
  if (!s || typeof s !== "object") return undefined;
  const r = s as Record<string, unknown>;
  const v = id === "youtube" ? r.apiKey : r.clientId;
  return typeof v === "string" ? v : undefined;
};

export class Vault {
  private entries: Record<string, Entry> = {};
  private readonly dir: string;
  private readonly name: string;

  constructor(file: string, private readonly cipher: Cipher) {
    this.dir = path.dirname(file);
    this.name = path.basename(file, ".json");
    this.reload();
  }

  private reload(): void {
    this.entries = {};
    const text = readDoc(this.dir, this.name);
    if (!text) return;
    try {
      const raw = JSON.parse(text) as { entries?: Record<string, Partial<Entry>> };
      for (const id of VAULT_IDS) {
        const e = raw.entries?.[id];
        if (e && typeof e.enc === "string" && typeof e.savedAt === "number") {
          this.entries[id] = {
            enc: e.enc,
            savedAt: e.savedAt,
            ...(typeof e.lastOkAt === "number" ? { lastOkAt: e.lastOkAt } : {}),
            ...(typeof e.lastError === "string" ? { lastError: e.lastError.slice(0, 300) } : {}),
            ...(typeof e.lastErrorAt === "number" ? { lastErrorAt: e.lastErrorAt } : {}),
          };
        }
      }
    } catch {
      // a damaged file is treated as empty; the .bak copy was already tried by readDoc
    }
  }

  private save(): boolean {
    return writeDoc(this.dir, this.name, JSON.stringify({ v: 1, entries: this.entries }));
  }

  /** The decrypted secret, for use inside the main process only. */
  get<T extends object>(id: VaultId): T | undefined {
    const e = this.entries[id];
    if (!e || !this.cipher.available()) return undefined;
    try {
      return JSON.parse(this.cipher.decrypt(Buffer.from(e.enc, "base64"))) as T;
    } catch {
      return undefined;
    }
  }

  set(id: VaultId, secret: object): { ok: true } | { ok: false; error: string } {
    if (!this.cipher.available()) return { ok: false, error: "This computer cannot encrypt saved keys right now, so nothing was saved. Sonora never stores keys in plain text." };
    try {
      const enc = this.cipher.encrypt(JSON.stringify(secret)).toString("base64");
      const prev = this.entries[id];
      this.entries[id] = { enc, savedAt: Date.now(), ...(prev?.lastOkAt && this.sameMain(id, secret) ? { lastOkAt: prev.lastOkAt } : {}) };
    } catch {
      return { ok: false, error: "The key could not be encrypted, so nothing was saved." };
    }
    return this.save() ? { ok: true } : { ok: false, error: "The key could not be written to disk." };
  }

  private sameMain(id: VaultId, secret: object): boolean {
    const old = mainSecret(id, this.get(id));
    return old !== undefined && old === mainSecret(id, secret);
  }

  /** Update part of a stored secret (e.g. a refreshed login token) without touching the rest or the status fields. */
  patch<T extends object>(id: VaultId, change: Partial<T>): boolean {
    const cur = this.get<T>(id);
    const e = this.entries[id];
    if (!cur || !e || !this.cipher.available()) return false;
    try {
      e.enc = this.cipher.encrypt(JSON.stringify({ ...cur, ...change })).toString("base64");
    } catch {
      return false;
    }
    return this.save();
  }

  remove(id: VaultId): boolean {
    delete this.entries[id];
    return this.save();
  }

  recordOk(id: VaultId): void {
    const e = this.entries[id];
    if (!e) return;
    e.lastOkAt = Date.now();
    delete e.lastError;
    delete e.lastErrorAt;
    this.save();
  }

  /** Remembers the last failure. The stored credential is kept: a failure never deletes it. */
  recordError(id: VaultId, message: string): void {
    const e = this.entries[id];
    if (!e) return;
    e.lastError = message.slice(0, 300);
    e.lastErrorAt = Date.now();
    this.save();
  }

  status(id: VaultId): VaultStatus {
    const e = this.entries[id];
    const base: VaultStatus = { id, configured: e !== undefined, encryptionAvailable: this.cipher.available() };
    if (!e) return base;
    const secret = this.get<Record<string, unknown>>(id);
    const main = mainSecret(id, secret);
    const out: VaultStatus = {
      ...base,
      savedAt: e.savedAt,
      ...(main ? { masked: maskSecret(main) } : {}),
      ...(e.lastOkAt ? { lastOkAt: e.lastOkAt } : {}),
      ...(e.lastError ? { lastError: e.lastError } : {}),
      ...(e.lastErrorAt ? { lastErrorAt: e.lastErrorAt } : {}),
    };
    if (!main && this.cipher.available()) out.lastError = "The saved key could not be read on this Windows account. Enter it again to replace it.";
    if (id === "spotify" && secret) {
      out.signedIn = typeof secret.refreshToken === "string";
      if (typeof secret.accountName === "string") out.accountName = secret.accountName;
    }
    return out;
  }
}
