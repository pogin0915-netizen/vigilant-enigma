# Known Issues

- Electron binary is not installed in the dev container (download skipped). Launch and `dist:win` are untested. A Windows installer can only be built on Windows (or with wine); the user will likely need to run `npm run dist:win` locally.
- `vite build` fails until `src/main.tsx` exists.
- Android issues and unverified areas: see `MOBILE_KNOWN_ISSUES.md`. No APK has been built and nothing has run on a device.
- Liner LICENSE was not read in full, only summarized from the README. Read it before any further Liner-referencing work.
- SoundCloud and YouTube terms about synchronized lyric visuals are UNVERIFIED; features stay disabled until checked against current official terms.
- Spotify: Spotify audio must never drive visuals; also confirm current Web API / playback-control access rules (they have changed over time) before implementing.
- No Spotify/SoundCloud credentials exist; integrations will need user-provided client IDs (see `.env.example`).
- Preload channel names are duplicated by necessity (sandboxed preload).
- Several `npm` deprecation warnings from electron-builder transitive deps; harmless.


## YouTube Music on Windows (2026-12-26)
Same caveats as the Android version (see `MOBILE_KNOWN_ISSUES.md`, "YouTube Music"): unofficial interface that may break or be blocked at any time, likely against YouTube's Terms of Service, opt-in, never run against real YouTube or inside Electron. Windows-specific: the 2 MB piece size and the `sonora-yt://` scheme are untested in Chromium; if a song starts and then stalls or cannot seek, that is the first suspect.
