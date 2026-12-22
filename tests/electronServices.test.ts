import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isAllowedFetchUrl, isPrivateHost, lyricsServerHost } from "../electron/ipc";
import { challengeFor, deezerSearch, exchangeCode, newVerifier, refreshTokens, spotifyAuthUrl, spotifySearch, startCallbackServer, youtubeSearch, youtubeTest, type Fetcher } from "../electron/providers";
import { isDocName, readDoc, writeDoc } from "../electron/store";
import { notesText, sanitizePrefs } from "../electron/updater";
import { maskSecret, validateCredential, Vault, type Cipher } from "../electron/vault";
import { isReachable, sanitizeWindowState } from "../electron/window";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sonora-svc-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const fakeCipher = (available = true): Cipher => ({
  available: () => available,
  encrypt: (p) => Buffer.from(p, "utf8").reverse(),
  decrypt: (b) => Buffer.from(b).reverse().toString("utf8"),
});

describe("document store", () => {
  it("only accepts the fixed names", () => {
    expect(isDocName("playlists")).toBe(true);
    expect(isDocName("../vault")).toBe(false);
    expect(isDocName(5)).toBe(false);
  });
  it("saves, reads back, and keeps the previous copy as a backup", () => {
    const d = path.join(dir, "docs1");
    expect(writeDoc(d, "playlists", '{"a":1}')).toBe(true);
    expect(writeDoc(d, "playlists", '{"a":2}')).toBe(true);
    expect(readDoc(d, "playlists")).toBe('{"a":2}');
    expect(fs.readFileSync(path.join(d, "playlists.json.bak"), "utf8")).toBe('{"a":1}');
  });
  it("refuses text that is not JSON, and falls back to the backup when the main file is damaged", () => {
    const d = path.join(dir, "docs2");
    expect(writeDoc(d, "history", "not json")).toBe(false);
    writeDoc(d, "history", '{"ok":1}');
    writeDoc(d, "history", '{"ok":2}');
    fs.writeFileSync(path.join(d, "history.json"), "{broken");
    expect(readDoc(d, "history")).toBe('{"ok":1}');
    expect(readDoc(d, "session")).toBeNull();
  });
  it("refuses oversized documents", () => {
    expect(writeDoc(path.join(dir, "docs3"), "history", JSON.stringify("x".repeat(8_100_000)))).toBe(false);
  });
});

describe("window state", () => {
  const screens = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  it("keeps a visible position and size", () => {
    expect(sanitizeWindowState({ x: 100, y: 80, width: 1000, height: 700, maximized: true }, screens)).toEqual({ x: 100, y: 80, width: 1000, height: 700, maximized: true });
  });
  it("drops a position that is no longer on any screen (monitor unplugged)", () => {
    const s = sanitizeWindowState({ x: 4000, y: 100, width: 1000, height: 700 }, screens);
    expect(s.x).toBeUndefined();
    expect(s.width).toBe(1000);
  });
  it("rejects nonsense sizes and non-objects", () => {
    expect(sanitizeWindowState({ width: 10, height: 10 }, screens).width).toBe(1280);
    expect(sanitizeWindowState(null, screens).width).toBe(1280);
    expect(sanitizeWindowState({ width: "wide", height: 700 }, screens).width).toBe(1280);
  });
  it("needs the title area on a screen", () => {
    expect(isReachable({ x: 1900, y: 0, width: 1000, height: 700 }, screens)).toBe(false);
    expect(isReachable({ x: -500, y: 10, width: 1000, height: 700 }, screens)).toBe(true);
  });
});

describe("what the page may ask the app to fetch", () => {
  it("allows the known https servers only", () => {
    expect(isAllowedFetchUrl("https://lrclib.net/api/get?x=1")).toBe(true);
    expect(isAllowedFetchUrl("https://api.deezer.com/search?q=a")).toBe(true);
    expect(isAllowedFetchUrl("http://lrclib.net/api")).toBe(false);
    expect(isAllowedFetchUrl("https://example.com/")).toBe(false);
    expect(isAllowedFetchUrl("https://user:pw@lrclib.net/")).toBe(false);
  });
  it("allows the one custom lyrics server the person chose, if it is public", () => {
    expect(isAllowedFetchUrl("https://my.lyrics.example/api", "my.lyrics.example")).toBe(true);
    expect(isAllowedFetchUrl("https://other.example/api", "my.lyrics.example")).toBe(false);
    expect(lyricsServerHost("https://my.lyrics.example/x")).toBe("my.lyrics.example");
    expect(lyricsServerHost("https://192.168.1.5/x")).toBeUndefined();
    expect(lyricsServerHost("")).toBeUndefined();
  });
  it("never reaches this computer or the local network", () => {
    for (const h of ["localhost", "127.0.0.1", "10.0.0.4", "192.168.0.1", "172.20.1.1", "169.254.169.254", "[::1]", "printer.local", "100.64.0.1"]) expect(isPrivateHost(h), h).toBe(true);
    for (const h of ["lrclib.net", "8.8.8.8", "172.32.0.1"]) expect(isPrivateHost(h), h).toBe(false);
    expect(isAllowedFetchUrl("https://localhost/", "localhost")).toBe(false);
  });
});

describe("credential vault", () => {
  const KEY = "AIzaSyA1234567890abcdefghijklmnopqrstu";
  it("validates the shape of each credential", () => {
    expect(validateCredential("youtube", KEY).ok).toBe(true);
    expect(validateCredential("youtube", "short").ok).toBe(false);
    expect(validateCredential("youtube", 5).ok).toBe(false);
    expect(validateCredential("spotify", "0123456789ABCDEF0123456789abcdef")).toEqual({ ok: true, value: "0123456789abcdef0123456789abcdef" });
    expect(validateCredential("spotify", "nope").ok).toBe(false);
  });
  it("shows only the last four characters", () => {
    expect(maskSecret(KEY)).toBe("••••••••rstu");
    expect(maskSecret("abc")).toBe("••••");
  });
  it("stores encrypted, never in plain text, and survives a restart", () => {
    const f = path.join(dir, "v1", "vault.json");
    const v = new Vault(f, fakeCipher());
    expect(v.set("youtube", { apiKey: KEY })).toEqual({ ok: true });
    const onDisk = fs.readFileSync(f, "utf8");
    expect(onDisk).not.toContain(KEY);
    expect(onDisk).not.toContain("AIzaSy");
    const again = new Vault(f, fakeCipher());
    expect(again.get<{ apiKey: string }>("youtube")?.apiKey).toBe(KEY);
    const st = again.status("youtube");
    expect(st.configured).toBe(true);
    expect(st.masked).toBe("••••••••rstu");
    expect(JSON.stringify(st)).not.toContain(KEY);
  });
  it("refuses to save when encryption is unavailable (no plain-text fallback)", () => {
    const f = path.join(dir, "v2", "vault.json");
    const v = new Vault(f, fakeCipher(false));
    const r = v.set("youtube", { apiKey: KEY });
    expect(r.ok).toBe(false);
    expect(fs.existsSync(f)).toBe(false);
  });
  it("keeps a credential after an error, and clears the error after a success", () => {
    const v = new Vault(path.join(dir, "v3", "vault.json"), fakeCipher());
    v.set("youtube", { apiKey: KEY });
    v.recordError("youtube", "quota");
    expect(v.status("youtube")).toMatchObject({ configured: true, lastError: "quota" });
    v.recordOk("youtube");
    const st = v.status("youtube");
    expect(st.lastError).toBeUndefined();
    expect(st.lastOkAt).toBeGreaterThan(0);
  });
  it("patches Spotify tokens without losing the client id, and reports signed-in", () => {
    const v = new Vault(path.join(dir, "v4", "vault.json"), fakeCipher());
    v.set("spotify", { clientId: "0123456789abcdef0123456789abcdef" });
    expect(v.status("spotify").signedIn).toBe(false);
    v.patch("spotify", { refreshToken: "r", accessToken: "a", expiresAt: 1, accountName: "Sam" });
    expect(v.status("spotify")).toMatchObject({ signedIn: true, accountName: "Sam" });
    expect(v.get<{ clientId: string }>("spotify")?.clientId).toBe("0123456789abcdef0123456789abcdef");
    expect(JSON.stringify(v.status("spotify"))).not.toContain("refreshToken");
  });
  it("reports an unreadable entry without deleting it", () => {
    const f = path.join(dir, "v5", "vault.json");
    new Vault(f, fakeCipher()).set("youtube", { apiKey: KEY });
    const broken: Cipher = { available: () => true, encrypt: (p) => Buffer.from(p), decrypt: () => { throw new Error("other user"); } };
    const v = new Vault(f, broken);
    expect(v.status("youtube")).toMatchObject({ configured: true });
    expect(v.status("youtube").lastError).toMatch(/Enter it again/);
    expect(new Vault(f, fakeCipher()).get<{ apiKey: string }>("youtube")?.apiKey).toBe(KEY);
  });
  it("removes a credential", () => {
    const v = new Vault(path.join(dir, "v6", "vault.json"), fakeCipher());
    v.set("youtube", { apiKey: KEY });
    v.remove("youtube");
    expect(v.status("youtube").configured).toBe(false);
  });
});

const reply = (body: unknown, status = 200): Awaited<ReturnType<Fetcher>> => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });

describe("provider requests", () => {
  it("Deezer: asks the public search and passes the answer through", async () => {
    let url = "";
    const r = await deezerSearch("daft punk", async (u) => ((url = u), reply({ data: [{ id: 1 }] })));
    expect(url).toBe("https://api.deezer.com/search?limit=25&q=daft%20punk");
    expect(r).toEqual({ ok: true, data: { data: [{ id: 1 }] } });
  });
  it("Deezer: reports an error body and a dead network honestly", async () => {
    expect((await deezerSearch("x", async () => reply({ error: { message: "Quota" } }))).ok).toBe(false);
    const down = await deezerSearch("x", async () => { throw new Error("offline"); });
    expect(down).toMatchObject({ ok: false, status: 0 });
  });
  it("YouTube: sends the key in a header (never in the address) and asks for durations", async () => {
    const calls: { url: string; key?: string }[] = [];
    const r = await youtubeSearch("K".repeat(30), "song", async (u, init) => {
      calls.push({ url: u, ...(init?.headers?.["x-goog-api-key"] ? { key: init.headers["x-goog-api-key"] } : {}) });
      return u.includes("/search?") ? reply({ items: [{ id: { videoId: "abcdefghijk" } }] }) : reply({ items: [{ id: "abcdefghijk", contentDetails: { duration: "PT3M5S" } }] });
    });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.key === "K".repeat(30) && !c.url.includes("K".repeat(30)))).toBe(true);
    expect(calls[1]?.url).toContain("id=abcdefghijk");
  });
  it("YouTube: explains quota, bad key and API-not-enabled errors", async () => {
    const quota = await youtubeSearch("k", "q", async () => reply({ error: { errors: [{ reason: "quotaExceeded" }] } }, 403));
    expect(quota).toMatchObject({ ok: false });
    expect((quota as { error: string }).error).toMatch(/quota/i);
    const bad = await youtubeTest("k", async () => reply({ error: { errors: [{ reason: "keyInvalid" }] } }, 400));
    expect((bad as { error: string }).error).toMatch(/rejected this API key/);
    const off = await youtubeTest("k", async () => reply({}, 403));
    expect((off as { error: string }).error).toMatch(/enabled/);
    expect((await youtubeTest("k", async () => reply({ items: [] }))).ok).toBe(true);
  });
  it("Spotify: sends the bearer token and maps 401 to a sign-in message", async () => {
    let auth = "";
    const ok = await spotifySearch("tok", "q", async (_u, init) => ((auth = init?.headers?.authorization ?? ""), reply({ tracks: { items: [] } })));
    expect(auth).toBe("Bearer tok");
    expect(ok.ok).toBe(true);
    const expired = await spotifySearch("tok", "q", async () => reply({}, 401));
    expect(expired).toMatchObject({ ok: false, status: 401 });
  });
});

describe("Spotify sign-in (PKCE)", () => {
  it("builds a standard challenge: base64url of the SHA-256 of the verifier", () => {
    // RFC 7636 appendix B test vector
    expect(challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(newVerifier()).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(newVerifier()).not.toBe(newVerifier());
  });
  it("builds the authorize address with no client secret and no extra scopes", () => {
    const u = new URL(spotifyAuthUrl("cid", "chal", "st", "http://127.0.0.1:53682/callback"));
    expect(u.origin + u.pathname).toBe("https://accounts.spotify.com/authorize");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: "cid", response_type: "code", code_challenge_method: "S256", code_challenge: "chal", state: "st", redirect_uri: "http://127.0.0.1:53682/callback" });
    expect(u.searchParams.has("client_secret")).toBe(false);
    expect(u.searchParams.has("scope")).toBe(false);
  });
  const get = (port: number, q: string): Promise<number> =>
    new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/callback${q}`, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      }).on("error", reject);
    });
  it("the local listener accepts only the right state", async () => {
    const good = await startCallbackServer("S1", 0, 5000);
    expect(await get(good.port, "?code=abc&state=S1")).toBe(200);
    expect(await good.code).toBe("abc");
    const bad = await startCallbackServer("S2", 0, 5000);
    const p = bad.code.then(() => "code", (e: Error) => e.message);
    expect(await get(bad.port, "?code=abc&state=WRONG")).toBe(400);
    expect(await p).toMatch(/valid sign-in code/);
    const denied = await startCallbackServer("S3", 0, 5000);
    const p2 = denied.code.then(() => "code", (e: Error) => e.message);
    await get(denied.port, "?error=access_denied&state=S3");
    expect(await p2).toMatch(/cancelled/);
  });
  it("times out instead of waiting forever", async () => {
    const s = await startCallbackServer("S4", 0, 50);
    await expect(s.code).rejects.toThrow(/timed out/);
  });
  it("exchanges a code and refreshes a token, mapping a revoked login", async () => {
    let body = "";
    const f: Fetcher = async (_u, init) => ((body = init?.body ?? ""), reply({ access_token: "A", refresh_token: "R", expires_in: 3600 }));
    const t = await exchangeCode(f, "cid", "code", "ver", "http://127.0.0.1:1/callback", 1000);
    expect(t).toEqual({ ok: true, tokens: { accessToken: "A", refreshToken: "R", expiresAt: 1000 + 3600_000 } });
    expect(new URLSearchParams(body).get("code_verifier")).toBe("ver");
    expect(body).not.toContain("secret");
    const revoked = await refreshTokens(async () => reply({ error: "invalid_grant" }, 400), "cid", "R");
    expect(revoked).toMatchObject({ ok: false, revoked: true });
  });
});

describe("updater helpers", () => {
  it("keeps only valid preferences", () => {
    expect(sanitizePrefs(undefined)).toEqual({ autoCheck: true, autoDownload: false });
    expect(sanitizePrefs({ autoCheck: false, autoDownload: "yes" })).toEqual({ autoCheck: false, autoDownload: false });
  });
  it("turns release notes into plain text", () => {
    expect(notesText("<p>Fixed <b>lyrics</b></p>")).toBe("Fixed lyrics");
    expect(notesText([{ version: "1", note: "One" }, { version: "2", note: "Two" }])).toBe("One\nTwo");
    expect(notesText(undefined)).toBeUndefined();
  });
});
