import { createHash, randomBytes } from "node:crypto";
import * as http from "node:http";

/** Minimal fetch shape, so these functions can be tested without a network. */
export type Fetcher = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export type ProviderResponse = { ok: true; data: unknown } | { ok: false; status: number; error: string };

const MAX_QUERY = 200;
export const cleanQuery = (q: unknown): string | undefined => (typeof q === "string" && q.trim() !== "" ? q.trim().slice(0, MAX_QUERY) : undefined);

async function getJson(f: Fetcher, url: string, headers: Record<string, string> = {}): Promise<{ ok: boolean; status: number; json: unknown }> {
  try {
    const res = await f(url, { headers: { accept: "application/json", ...headers } });
    const text = (await res.text()).slice(0, 4_000_000);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { ok: res.ok, status: res.status, json };
  } catch {
    return { ok: false, status: 0, json: undefined };
  }
}

const netError = (status: number): string => (status === 0 ? "Could not reach the service. Check your internet connection." : `The service answered with an error (${status}).`);

/** Deezer's public catalogue search: no key. Full songs are not available through it, only 30-second previews. */
export async function deezerSearch(query: string, f: Fetcher): Promise<ProviderResponse> {
  const r = await getJson(f, `https://api.deezer.com/search?limit=25&q=${encodeURIComponent(query)}`);
  if (!r.ok || !r.json) return { ok: false, status: r.status, error: netError(r.status) };
  const err = (r.json as { error?: { message?: string } }).error;
  if (err) return { ok: false, status: r.status, error: `Deezer said: ${String(err.message ?? "error").slice(0, 120)}` };
  return { ok: true, data: r.json };
}

/** YouTube Data API v3 search plus a second call for durations. Metadata only: the API does not allow playing the audio. */
export async function youtubeSearch(apiKey: string, query: string, f: Fetcher): Promise<ProviderResponse> {
  const h = { "x-goog-api-key": apiKey };
  const s = await getJson(f, `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=20&q=${encodeURIComponent(query)}`, h);
  if (!s.ok || !s.json) return { ok: false, status: s.status, error: youtubeError(s.status, s.json) };
  const items = ((s.json as { items?: { id?: { videoId?: string } }[] }).items ?? []).map((i) => i.id?.videoId).filter((v): v is string => typeof v === "string" && /^[\w-]{6,20}$/.test(v));
  if (items.length === 0) return { ok: true, data: { search: s.json, videos: { items: [] } } };
  const v = await getJson(f, `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${items.join(",")}`, h);
  return { ok: true, data: { search: s.json, videos: v.ok && v.json ? v.json : { items: [] } } };
}

/** One cheap call (1 quota unit) that answers "does YouTube accept this key?". */
export async function youtubeTest(apiKey: string, f: Fetcher): Promise<ProviderResponse> {
  const r = await getJson(f, "https://www.googleapis.com/youtube/v3/videos?part=id&id=dQw4w9WgXcQ", { "x-goog-api-key": apiKey });
  if (!r.ok) return { ok: false, status: r.status, error: youtubeError(r.status, r.json) };
  return { ok: true, data: r.json };
}

export function youtubeError(status: number, json: unknown): string {
  const reason = (json as { error?: { errors?: { reason?: string }[]; message?: string } } | undefined)?.error?.errors?.[0]?.reason;
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") return "The YouTube Data API daily quota for this key is used up. It resets once a day.";
  if (reason === "keyInvalid" || reason === "API_KEY_INVALID") return "YouTube rejected this API key. Check that it was copied completely.";
  if (reason === "accessNotConfigured" || reason === "forbidden" || status === 403) return "YouTube refused the request. Make sure the YouTube Data API v3 is enabled for this key's project.";
  return netError(status);
}

export async function spotifySearch(accessToken: string, query: string, f: Fetcher): Promise<ProviderResponse> {
  const r = await getJson(f, `https://api.spotify.com/v1/search?type=track&limit=25&q=${encodeURIComponent(query)}`, { authorization: `Bearer ${accessToken}` });
  if (r.status === 401) return { ok: false, status: 401, error: "Spotify says the login has expired or was revoked. Sign in again." };
  if (r.status === 429) return { ok: false, status: 429, error: "Spotify is rate-limiting this app. Try again in a minute." };
  if (!r.ok || !r.json) return { ok: false, status: r.status, error: netError(r.status) };
  return { ok: true, data: r.json };
}

// --- Spotify sign-in (authorization code with PKCE: no client secret exists in this app) ---------------------------------------

export const SPOTIFY_REDIRECT_PORT = 53682;
export const spotifyRedirectUri = (port: number = SPOTIFY_REDIRECT_PORT): string => `http://127.0.0.1:${port}/callback`;

const b64url = (b: Buffer): string => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const newVerifier = (): string => b64url(randomBytes(64));
export const newState = (): string => b64url(randomBytes(16));
export const challengeFor = (verifier: string): string => b64url(createHash("sha256").update(verifier).digest());

export function spotifyAuthUrl(clientId: string, challenge: string, state: string, redirectUri: string): string {
  const u = new URL("https://accounts.spotify.com/authorize");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("state", state);
  return u.toString();
}

export interface CallbackServer {
  port: number;
  /** Resolves with the authorization code, or rejects (wrong state, denied, timeout). */
  code: Promise<string>;
  close(): void;
}

/** Listens on 127.0.0.1 only, accepts exactly one valid callback, then shuts down. */
export function startCallbackServer(state: string, port: number = SPOTIFY_REDIRECT_PORT, timeoutMs = 180_000): Promise<CallbackServer> {
  return new Promise((resolveServer, rejectServer) => {
    let settle: { resolve(c: string): void; reject(e: Error): void } | undefined;
    const code = new Promise<string>((resolve, reject) => {
      settle = { resolve, reject };
    });
    code.catch(() => undefined);
    const page = (msg: string) => `<!doctype html><meta charset="utf-8"><title>Sonora</title><body style="font-family:system-ui;background:#07080c;color:#eee;padding:3rem"><h2>${msg}</h2><p>You can close this tab and go back to Sonora.</p>`;
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      if (u.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const ok = u.searchParams.get("state") === state && u.searchParams.get("code");
      res.writeHead(ok ? 200 : 400, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      if (ok) {
        res.end(page("Signed in to Spotify."));
        settle?.resolve(u.searchParams.get("code") as string);
      } else {
        res.end(page(u.searchParams.get("error") === "access_denied" ? "Sign-in was cancelled." : "Sign-in failed."));
        settle?.reject(new Error(u.searchParams.get("error") === "access_denied" ? "Sign-in was cancelled." : "Spotify did not return a valid sign-in code."));
      }
      setTimeout(() => server.close(), 200);
    });
    const timer = setTimeout(() => {
      settle?.reject(new Error("Sign-in timed out. Try again."));
      server.close();
    }, timeoutMs);
    server.on("close", () => clearTimeout(timer));
    server.once("error", (e: NodeJS.ErrnoException) => rejectServer(new Error(e.code === "EADDRINUSE" ? `Port ${port} is busy. Close whatever is using it and try again.` : "Could not start the local sign-in listener.")));
    server.listen(port, "127.0.0.1", () => resolveServer({ port: (server.address() as { port: number }).port, code, close: () => server.close() }));
  });
}

export interface SpotifyTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

async function tokenRequest(f: Fetcher, form: Record<string, string>, now: number): Promise<{ ok: true; tokens: SpotifyTokens } | { ok: false; error: string; revoked: boolean }> {
  try {
    const res = await f("https://accounts.spotify.com/api/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams(form).toString() });
    const json = JSON.parse((await res.text()).slice(0, 100_000)) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!res.ok || typeof json.access_token !== "string") {
      const revoked = json.error === "invalid_grant";
      return { ok: false, revoked, error: revoked ? "Spotify says this login is no longer valid. Sign in again." : `Spotify refused the request${json.error_description ? `: ${String(json.error_description).slice(0, 120)}` : "."}` };
    }
    return { ok: true, tokens: { accessToken: json.access_token, ...(typeof json.refresh_token === "string" ? { refreshToken: json.refresh_token } : {}), expiresAt: now + Math.max(60, Number(json.expires_in) || 3600) * 1000 } };
  } catch {
    return { ok: false, revoked: false, error: "Could not reach Spotify. Check your internet connection." };
  }
}

export const exchangeCode = (f: Fetcher, clientId: string, code: string, verifier: string, redirectUri: string, now = Date.now()) =>
  tokenRequest(f, { grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier }, now);

export const refreshTokens = (f: Fetcher, clientId: string, refreshToken: string, now = Date.now()) => tokenRequest(f, { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId }, now);

export async function spotifyProfileName(accessToken: string, f: Fetcher): Promise<string | undefined> {
  const r = await getJson(f, "https://api.spotify.com/v1/me", { authorization: `Bearer ${accessToken}` });
  const n = (r.json as { display_name?: unknown; id?: unknown } | undefined) ?? {};
  const name = typeof n.display_name === "string" && n.display_name ? n.display_name : typeof n.id === "string" ? n.id : undefined;
  return r.ok ? name?.slice(0, 80) : undefined;
}
