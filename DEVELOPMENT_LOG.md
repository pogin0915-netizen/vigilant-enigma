# Development Log

## Session 1 — 2026-12-16/17
- Workspace was empty; no GitHub linked; user chose to start new.
- Reviewed Liner README (WebFetch). Key facts: Electron + TypeScript + Vite + Tailwind + pnpm, Feature-Sliced Design, official Liner API backend plus YouTube fallback, restrictive source-available license.
- Created project: package.json, tsconfig.json, tsconfig.electron.json, vite.config.ts, index.html (strict CSP), .env.example, .gitignore.
- Installed dependencies with `ELECTRON_SKIP_BINARY_DOWNLOAD=1` (react, vite, vitest, typescript, electron, electron-builder).
- Added electron/main.ts, preload.ts, ipc.ts; src/shared/bridge.ts.
- Added src/core/providers/{types,capabilities}.ts and src/core/playback/{queue,clock,engine}.ts.
- Added tests/helpers.ts and tests/playback.test.ts.

### Decisions
- Capabilities are declared statically and gate behavior: the engine refuses Spotify playback in-app; `canUseConstellation` is true only for local.
- Playback clock is separate from the engine so the timing engine and renderer can read it from requestAnimationFrame without UI timers.
- Sandboxed preload cannot import local modules, so channel names are duplicated in preload.ts and ipc.ts (comment says keep in sync).

### Problems
- One test expectation was wrong (`previous()` twice); fixed the test, engine was correct.
- Auto-mode classifier once refused to review a Bash call; the identical retry ran fine.

## Session 1 (continued) — Android port
Added the shared lyrics and constellation core (+134 tests, 155 total), the Expo app in `mobile/`, a GitHub Actions APK workflow and the MOBILE_* docs. Details and decisions are in `MOBILE_DEVELOPMENT_LOG.md`. No Android SDK was available, so no APK was built and nothing ran on a device.

## 2026-12-21: Windows app
Built the desktop renderer and filled in the Electron shell (library scan, `sonora-media://` file serving with ranges, lyrics HTTP through the main process). Moved constellation and performance settings into `src/core/settings/constellation.ts` so both apps share them (phone settings now re-export them; stored phone settings are validated strictly). Added `growthMaxFontSize` to the layout input (phones keep 20). Details and what is unverified: `DESKTOP_STATUS.md`.

## 2026-12-22: Desktop spec pass
Implemented the parts of the desktop spec that fit the existing app (see the table in `DESKTOP_STATUS.md`): encrypted key vault and Settings > Connections, Spotify PKCE sign-in, YouTube Data API and Deezer search adapters, unified search page, playlists/favorites/history/queue persistence in the app data folder (atomic writes with a backup), auto-update plumbing (electron-updater + CI version bump), real audio analyser and 5-band equalizer, Now Playing with five spectrum styles, command palette, context menus, queue panel, window position safety, a fetch allow-list and a stricter CSP. Added `deezer` to `ProviderId`, optional `previewOnly`/`fullDurationMs`/`explicit` to `Track`, and queue operations to `PlaybackEngine`. Release assets are now `Sonora-setup.exe` / `Sonora-portable.exe` (no version in the name) so links stay stable. 413 tests; Electron still never launched here.
