# Sonora Mobile — Next Steps

## SESSION CHECKPOINT
- Phase: Android app code complete, device verification not started
- Last completed: typecheck clean, 155 tests pass, Hermes bundle OK (3.5 MB), prebuild OK and manifest inspected, notification permission added, CI workflow written
- Unfinished: building an APK and any on-device testing (blocked: no Android SDK or Google Maven access here)
- Files: `mobile/**`, `src/core/**`, `.github/workflows/android.yml`
- Errors: none known in what could be run

## Immediate: get an APK (pick one)
1. **GitHub Actions**: push the repo, open Actions, run "Android APK", download `sonora-android-apks`. Install `app-release.apk` (debug-signed, sideloadable).
2. **EAS Build**: `npm i -g eas-cli`, `cd mobile`, `eas build -p android --profile preview` (needs a free Expo account; add `eas.json` with `"preview": {"android": {"buildType": "apk"}}`).
3. **Locally** with Android Studio (SDK 35+) and JDK 17: `cd mobile && npm ci && npm run apk:debug`; APK at `mobile/android/app/build/outputs/apk/debug/`.

## Then: device test checklist (in this order)
1. App launches; no red screen. If it crashes, `adb logcat *:E` and read the first error.
2. Grant audio permission; scan finds songs; a song plays; seek works.
3. Lock the screen: audio continues, notification shows, lock-screen next/previous work.
4. Bluetooth/headset play-pause; incoming call or other app's audio pauses Sonora; unplugging headphones pauses.
5. While a song plays: Play next, Add to queue, remove from queue. Confirm no unexpected jump (see KNOWN_ISSUES).
6. Lyrics: song with LRCLIB match shows synced lines; offline (airplane mode) shows cached lyrics.
7. Constellation (Growth, the default): words appear one by one as sung, big then small, each phrase starts in the middle and grows outward, edge glow pulses. Compare against the reference video; check frame rate, drag-to-lock, fullscreen, rotation, and the other layouts.
8. Leave playing 30 minutes; watch memory and battery.
Record results and only then move statuses to VERIFIED.

## After verification
1. Fix whatever the checklist finds (expect some).
2. Read tags (ID3/Vorbis) for artist/album/artwork/duration; improves lyric matching most.
3. Verify SoundCloud and YouTube terms about synchronized visuals before building those providers.
4. Spotify: library/metadata only if allowed under current developer terms; never drive visuals from its audio. Store tokens in `expo-secure-store`.
5. Install `expo-navigation-bar` for true fullscreen; add drag reorder; per-track presets.
6. Real signing keystore and Play Store listing.

## After installing the overhaul build
Open Settings → Performance, pick a profile and target, play a song with the constellation view for 20 seconds, then read "Measured on this phone". Turn on the live readout to watch it on the constellation. Send those numbers (drawn fps, 1% low, display Hz, draw ms, dropped %).

## After installing the full overhaul build (new things to try)
1. Lyrics tab, constellation, wand icon: change pop size, floating specks, turn on Depth. Watch for stutter and report the numbers from Settings, Performance.
2. Same screen: turn on "Arrange words". Tap a word, drag it, use two fingers to zoom and pan. Try Bigger, Turn, Copy and Paste, Align, Grid and Snap, Undo.
3. Toolbar, Layouts: build a recipe, tap Surprise me, save it, restart the app and check it persisted.
4. Settings, Themes: pick Paper (light), make your own, export and re-import it.
5. Search: try the Filters; confirm Spotify, SoundCloud and YouTube show as unavailable with a reason.
6. Settings, Diagnostics and data: open the log, share it if anything looks wrong.
Report what broke; do not trust any "IMPLEMENTED" until you have seen it work.
