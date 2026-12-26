# Sonora for Windows (desktop): status

Last updated: 2026-12-22. Electron 33 shell + a React renderer (`src/app/`) that shares the pure-TypeScript core (`src/core/`) with the phone app. This file follows the "Master Product Development Specification" for the desktop app; each part is marked **Done**, **Partial** or **Not done**, and nothing is called verified unless it was actually run.

## Verification (what was and was not run)
- 413 unit tests pass (19 files): library scan, key vault (encrypt, mask, no plain text, survives restart, keeps key after an error), safe file saving with backup, window position safety, fetch allow-list (no local network), Spotify PKCE (RFC 7636 test vector, local listener accepts only the right state, token exchange and refresh), YouTube/Spotify/Deezer request building and answer parsing, playlists/favorites/history/session clean-up, equalizer model, spectrum math, queue operations.
- Root + Electron + phone type checks, ESLint, `vite build`: clean.
- The renderer was run in Chromium with a pretend bridge and a real 30-second test tone: playback works; the spectrum, waveform, circular and ambient displays draw from the **real audio** (the tone's 110 Hz, 1.2 kHz and 5 kHz peaks appear in the right bars); playlists and favorites survive a reload; menus, queue, command palette, search and settings render.
- **NOT verified:** Electron itself has never been launched (its binary cannot be downloaded in the dev container). So these are untested on a real PC: the window, the folder picker, real sound output, `safeStorage` encryption, the `sonora-media://` address serving audio *to the analyser* (the page asks for it with cross-origin permission and the app falls back to plain playback without a spectrum if that fails), Spotify sign-in in a real browser, the installer, the portable file, and **automatic updates** (see below). Frame rates on real hardware are unmeasured.

## Spec parts

| Part | State | Notes |
|---|---|---|
| 2 Design system / themes | Partial | 6 themes (Midnight, True black, Dusk, Forest, Ember, Paper), accent override with colour picker, accent from cover art (covers inside your files only), cover glow strength, reduced motion. Not done: Graphite/Warm variants, background intensity, blur/transparency/density sliders, live preview before applying. |
| 3 Shell and navigation | Partial | Sidebar (Home, Search, Library, Playlists, Now Playing, Lyrics, Settings), collapse to icons, Back/Forward, offline and update indicators, window size/position/maximised saved and checked against the screens on start. Native Windows title bar (a custom one was not attempted without a way to test it). Not done: separate Artists/Albums/Downloads/Recently-played sidebar entries (Artists and Albums are views inside Library; Favorites and Recently played are in Playlists). |
| 4 Now Playing | Partial | Cover + info + synced lyric lines + full-width **real** spectrum (bars, mirrored, waveform, circular, ambient glow), queue, favorites, sleep timer, copy info, open source page, right-click menu, click to enlarge cover. Not done: particle and minimal modes, lyric font/spacing options, playback speed, crossfade, gapless. |
| 5 Home | Partial | Recently played, favorites, suggestions from your own library (counting only, no online service), playlists. Not done: Recently added (the files' dates are not read yet), New releases, user-reorderable sections. |
| 6 Search | Done / partial | One search over your library, Deezer, YouTube and Spotify; debounce, cancel, cache, duplicate removal, source filter, sort, "playable only", recent searches, loading/empty/error states, per-source status. Only the first 25 results per online source (no paging). |
| 7 Providers | Partial | **Local**: full. **Deezer**: search + 30-second previews (no key). **YouTube**: Data API search with your key, links only. **Spotify**: PKCE sign-in with your client ID (no secret), catalogue search, links only. **SoundCloud, Apple Music**: not built. Capability table in Settings. |
| 8 Playback | Partial | One engine for local files and Deezer previews: play/pause/seek/next/previous/shuffle/repeat/volume, queue add/play next/reorder/remove/clear, last queue and position restored on start (not auto-played), history. Not done: gapless, crossfade, playback speed, error auto-skip. |
| 9 Saved API keys | Done (unverified on Windows) | Settings > Connections. Encrypted with Electron `safeStorage`, stored in the app data folder, never sent to the page (only the last 4 characters), kept until replaced or removed, kept after errors, loaded at every start. If encryption is unavailable nothing is saved (no plain-text fallback). Save, replace, remove, show/hide while typing, test, status, last success, last error, setup steps. |
| 10 Updates | Built, **unverified** | `electron-updater` reading `latest.yml` from the `pc-latest` release; every CI build gets a higher version (0.3.<run>); check at start and every 6 h, manual check, download progress, release notes (the commit title), restart to install, stable channel only (no beta published), settings for auto check / auto download. Cannot work in the portable file (it says so). Integrity is checked with the SHA-512 in `latest.yml`; the app is not code-signed. Do not rely on it until two real builds have been installed and the second one updated the first. |
| 11 Library | Partial | Songs/Albums/Artists views, sort, filter, virtualized list, multi-select (Ctrl/Shift), context menu, scan progress, folders. Not done: missing-file check, duplicate detection, tag editing, drag and drop. |
| 12 Playlists | Partial | Create, rename, describe, delete, add, remove, move up/down, import/export (Sonora JSON), copy list, favorites and recently played lists; stored on this PC and labelled as not synced to any service. Not done: drag reordering, playlist artwork, other formats (M3U). |
| 13 Audio studio | Partial | 5-band equalizer, balance, presets (Flat, Bass, Vocal, Acoustic, Electronic) and your own saved presets; applies to files from your folders only. Not done: ReplayGain, normalization, output device, crossfade, speed. |
| 14 UI features | Partial | Command palette (Ctrl+K), context menus, tooltips, toasts (can be turned off), empty/loading/error states, keyboard use, visible focus, reduced motion. Not done: full screen-reader audit, resizable panels. |
| 15 Premium | Not done | Tray, global shortcuts, mini-player, startup option, taskbar controls, screensaver. (Media keys work through the Windows media session.) |
| 16 Performance | Partial | Virtual lists, cover cache, spectrum only runs while visible; frame stats and quality governor for the constellation. No profiling on real hardware. |
| 17 Security | Done (reviewed in code, not penetration-tested) | Context isolation, sandbox, no Node in the page, all IPC checks the sender and its arguments, files only by id, fixed document names, fetch allow-list (https, public hosts, only lrclib.net / api.deezer.com / your one chosen lyrics server), local-network addresses refused, permission requests denied, navigation blocked, strict CSP (no remote scripts, no remote connections from the page). |
| 18 Testing | See Verification | |

## Honest limits
- The "beat" in the border light is the lyrics' word timing, not the sound. The new spectrum is the only part that reads the audio, and only for files from your own folders.
- Spotify audio is never played or used for visuals. YouTube cannot be played here. SoundCloud/YouTube visual sync stays off until their terms are checked. Deezer previews have no synced lyrics (a preview starts partway into the song).
- The installer and portable file are **not code-signed**: Windows SmartScreen shows "Windows protected your PC" (More info, then Run anyway).

## How to get it
Workflow `.github/workflows/windows.yml` builds on `windows-latest` and publishes to the release `pc-latest`: `Sonora-setup.exe` (installer, supports updates), `Sonora-portable.exe`, `latest.yml` + blockmap (update information) and `SHA256SUMS.txt`. The file names no longer contain the version, so the links stay the same after every build.

## Credentials: what you need to supply yourself
- **YouTube**: a Google Cloud API key with YouTube Data API v3 enabled.
- **Spotify**: a client ID from a Spotify developer app whose redirect address is exactly `http://127.0.0.1:53682/callback`.
- Never paste keys into chat or the repository; type them into Settings > Connections on the PC.


## YouTube Music on Windows (branch `feat/innertube-youtube-music`, 2026-12-26)
Ports the Android YouTube Music provider (adapted from InnerTune, GPL-3.0; `docs/INNERTUNE_ATTRIBUTION.md`) to the desktop app. **Nothing here has run in Electron or against real YouTube**: Electron cannot be launched and YouTube cannot be reached from the build environment.
- **How it works.** The main process (`electron/ytmusic.ts`) does the searching and asks YouTube for a stream; the page only sends the typed words or a video id over IPC (`ytSearch`, `ytSuggest`, `ytPrepare`). The `<audio>` element plays `sonora-yt://s/<videoId>`, which the main process serves from YouTube with the headers YouTube expects, one piece (2 MB) per request so seeking works, and asks for a fresh address once if YouTube revokes it.
- **Opt-in.** Settings > Integrations > "Use YouTube Music", off by default, with the Terms-of-Service warning next to it. No account, key or cookie. The YouTube Data API key is unrelated and still gives links only.
- **Works in the app (as far as unit tests show):** search results beside the other sources (YouTube's own ranking kept), suggestions chips, artwork, play / pause / seek / next / previous / queue through the normal engine, a clear reason when a song cannot be streamed.
- **Not verified:** all of the above in a real window; whether Chromium accepts the 2 MB partial answers while seeking; whether YouTube still hands out streams to this client (it increasingly requires tokens this app does not have; expect failures); the installer.
- **Limits.** No spectrum/equalizer for these songs (they play directly) and lyric visuals stay off (terms not verified). A song's length is taken from the search row, or from the stream if the row had none. Only songs (no artist/album pages). A search result is marked playable before YouTube has agreed; the check happens when you press play.
- **Build change.** `tsconfig.electron.json` now compiles `src/core` too (so the main process can use the shared client). The compiled entry point moved from `dist-electron/main.js` to `dist-electron/electron/main.js` (`package.json` "main" updated). The Windows workflow was not changed.
