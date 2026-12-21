# Sonora for Windows (desktop): status

Last updated: 2026-12-21. Electron 33 shell + a React renderer (`src/app/`) that shares the pure-TypeScript core (`src/core/`) with the phone app.

## What it does (code written and checked as described below)
- **Library:** choose music folders; recursive scan (MP3, FLAC, M4A, AAC, OGG, OPUS, WAV), tags and duration read with `music-metadata` (MIT), file-name fallback ("Artist - Title"), search, play all / shuffle, a list that stays smooth with tens of thousands of songs (only visible rows are drawn). The library is saved and reloads instantly; Rescan updates it.
- **Playback:** the shared `PlaybackEngine` with an `<audio>` backend. Files are served to the page through a private `sonora-media://` address by track id only (the page can never ask for a path), with byte ranges so seeking works. Queue, shuffle, repeat, volume, media keys, Space / arrow keys.
- **Lyrics:** LRCLIB lookup (through the app's main process, https only), local cache, version warning when the lyrics were timed for a different cut, "Earlier / Later" nudges per song, global offset and output-delay presets, optional word-timing estimate (always labelled estimated), paste your own lyrics, lines view.
- **Constellation:** the same growth reveal as the phone (words appear as sung, pop, shrink to a star and label, phrases grow outward from the centre), all 9 arrangements, word movement, depth, specks, sparks, starfield, drawn on a 2D canvas at the display's refresh rate with a quality governor.
- **Border light:** a running line around the window edge with beat strength, beat jump, tail length, drift speed and thickness. The "beat" is the lyrics' word timing, not the audio.
- **Settings:** themes, looks, all constellation and motion sliders, lyrics timing, lyrics server address, performance profile and frame-rate limit with live numbers (fps, 1% low, frame time, jitter, late frames, detected display Hz).
- **Full screen:** F11 or the button; controls fade after 2.5 s without mouse movement; Esc leaves.

## Verification
- Unit tests (360 pass): library scan with real WAV files, range parsing, saved-library cleanup, bridge input checks, shared settings, desktop settings, border light.
- Root and Electron type checks, ESLint, `vite build`, `electron` compile: clean.
- The compiled main process was loaded with a stand-in for `electron` and its `sonora-media` handler answered full, partial (206), bad-range (416), unknown-id (404) and path-traversal (404) requests correctly.
- The renderer was run in Chromium with a pretend library and pretend lyrics: library, lyrics (constellation, border light), settings screens render; no script errors.
- **NOT DONE:** Electron itself was not launched (its binary can't be downloaded in the dev container), so the real window, the folder picker, real audio output, the installer and the portable .exe are **unverified**. Nothing has been run on Windows or a real display. Real audio devices, high-refresh monitors and the actual frame rate are unmeasured.

## How to get it
GitHub Actions workflow `.github/workflows/windows.yml` builds on `windows-latest` and publishes `Sonora-<version>-x64-setup.exe` (installer) and `Sonora-<version>-x64-portable.exe` to the release `pc-latest`. The app is not code-signed: Windows SmartScreen shows "Windows protected your PC" the first time (More info, then Run anyway).

## Not in the desktop app yet (the phone app has them)
Arrange-words editor, theme studio and custom themes, API keys and links screen, diagnostics log, home/discovery sections, saved layouts and recipes, per-song arrangement, sync-by-ear, cover-art colours, system tray, equaliser, tag editing, Spotify / SoundCloud / YouTube (not built anywhere; Spotify audio must never drive visuals, SoundCloud / YouTube visual sync stays off until their terms are checked).

## Known limits
- The tail of the border light is drawn as many short line pieces; faint seams are possible and the cost at 144 Hz and above is unmeasured.
- WMA files are not listed (Chromium cannot play them).
- Output latency (Bluetooth) is only corrected by the manual offset, never detected.
