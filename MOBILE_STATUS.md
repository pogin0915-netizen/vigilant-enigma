# Sonora Mobile — Status

Last updated: 2026-12-18 (branch `sonora-mobile-overhaul`)

## One-line summary
A complete Expo / React Native Android app exists in `mobile/` and passes typecheck, unit tests and a Hermes bundle.
**It has never been run on a device or emulator, and no APK has been built.** The build environment has no Android SDK and cannot reach Google's Maven or the Android SDK downloads.

## Origin
The task asked to convert an "existing Sonora project". No Sonora code existed (session 1 was greenfield, the user chose "Start new"), so the lyrics and constellation logic was written as a **shared pure-TypeScript core** (`src/core/**`, no third-party imports) used by the mobile app. The desktop Electron code in `electron/` and `src/` is untouched by the port.

## What was actually run
| Check | Result |
|---|---|
| `npx vitest run` (root, shared core) | 211/211 pass (23 added on the overhaul branch: pacer, meter, adaptive quality, LRCLIB parallel lookup, negative cache) |
| `tsc --noEmit` in `mobile/` | clean |
| `expo export --platform android` (Metro + Hermes) | succeeds, 3.5 MB `.hbc` bundle |
| `expo prebuild --platform android` | succeeds; manifest inspected (see below) |
| Gradle build / APK | **NOT RUN** (no Android SDK, Google Maven blocked) |
| Launch on emulator or device | **NOT RUN** |
| Real audio, background playback, lock screen, Bluetooth, audio focus | **NOT TESTED** |
| Skia rendering and frame rate | **NOT TESTED** |
| LRCLIB live API | **NOT TESTED** (mock HTTP only) |

## Stack
Expo 58, React Native 0.88 (new architecture), React 19, TypeScript 7, `@shopify/react-native-skia` 2.14, `react-native-reanimated` 4.7, `expo-audio` (MIT) for playback, `expo-media-library` for scanning, `expo-secure-store`, AsyncStorage.
`react-native-track-player` was rejected (legacy native module on RN 0.88). `@rntp/player` was rejected (non-commercial license).

## Generated Android manifest (inspected)
- Foreground service `expo.modules.audio.service.AudioControlsService`, type `mediaPlayback`, plus `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PLAYBACK`.
- Permissions: `INTERNET`, `READ_MEDIA_AUDIO`, `READ_EXTERNAL_STORAGE` (max SDK 32), `POST_NOTIFICATIONS` (requested at runtime on first playback), `MODIFY_AUDIO_SETTINGS`, `VIBRATE`.
- Removed: `RECORD_AUDIO`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`.
- `READ_MEDIA_VISUAL_USER_SELECTED` is added by a library even though the app only reads audio. It is unused; check whether it can be removed (see KNOWN_ISSUES).
- minSdk 26, package `app.sonora.mobile`, cleartext traffic disabled.

## Feature status (all "IMPLEMENTED" means: code exists, compiles, not run on a device)
See `MOBILE_ROADMAP.md` for the per-item list.

## Providers
- **Local music**: implemented (scan via MediaStore, play via `expo-audio`).
- **Spotify**: not implemented. Spotify audio must never drive synchronized visuals; the UI says so.
- **SoundCloud / YouTube**: not implemented, and visual sync stays disabled until terms are verified. Search shows disabled chips with an explanation.
- No credentials exist anywhere in the repo. `expo-secure-store` is installed but unused until a provider needs sign-in.

## How to get an APK
See `mobile/README.md`. Shortest route: push the repo to GitHub and run the "Android APK" workflow (`.github/workflows/android.yml`), which uploads debug and release APKs as an artifact.

## Overhaul branch: what changed (all UNVERIFIED on a device)
- **Frame rate**: the hard 30 fps cap is gone. Targets Max/30/60/120/144/165/240 (Settings > Display and performance). It is a cap only: Android and the panel decide the real rate. The optional FPS overlay shows *measured* drawn fps, the *observed* display callback rate, slowest frame and JS drawing time.
- **Adaptive quality**: when measured fps stays under 80 % of the goal, glow, then starfield/edge glow are switched off; restored after sustained headroom.
- **Idle battery**: constellation draws at 15 fps while playback is paused; the progress timer stops when the app is backgrounded or paused.
- **Per-frame waste removed**: Skia color objects cached; manual-position JSON key cached (it was stringified every frame per phrase); `LyricsTimeline.stateOf` no longer does an O(n) `indexOf`.
- **Lyrics**: LRCLIB exact lookup and search run in parallel; 8 s request timeout; in-memory cache over AsyncStorage; 30 min negative cache for genuine "not found" (network errors are never cached); cache size readout.
- Test environment limits unchanged: no Android SDK and Google Maven/dl.google.com blocked by the sandbox proxy, so **no Gradle build and no APK**. The Hermes bundle (`expo export --platform android`) succeeds.
- **Themes (first stage)**: background presets with vertical gradients, validated theme import/export as pasted text (`src/core/theme/theme.ts`, 5 tests), saved-settings migration so older saves never produce undefined fields. Not yet: typography, node appearance, blur/transparency, color pickers.
- Not implemented on this branch yet: visualizer, full themes studio, constellation editor upgrades (resize/rotate/3D/particles), EQ/crossfade/ReplayGain, widgets, universal search providers, Now Playing redesign. See MOBILE_NEXT_STEPS.md.
