# Sonora Mobile: Baseline Report (Phase 0)

Written at the start of the "Mobile-first performance and experience overhaul". It records what existed
and what was only *assumed* to work. Nothing here is marked VERIFIED unless it was run on a real device.

Rule for this overhaul: **mobile first, desktop later.** No Electron or PC work is done. The shared core
(`src/core/**`) stays platform-free so a desktop app can reuse it later.

## 1. Existing architecture

- **Shared core** `src/core/**`: pure TypeScript, no third-party imports. Imported on mobile as `@sonora/core/*`
  (Metro `extraNodeModules` + tsconfig `paths`).
  - `playback/` PlaybackClock (interpolated position, slewed toward native reports), PlayQueue, QueuePlayer (mirrors the queue to the native playlist).
  - `lyrics/` LRC and plain parsing, matching, LRCLIB provider, cache service, `LyricsTimeline` (active line/word lookup), estimated word timing (always labelled), corrections (offsets).
  - `constellation/` graph (phrases), 9 layouts incl. Growth, `reveal.ts` (when each word/line shows), seeded rng.
  - `providers/` capability table (Spotify audio may not drive visuals; SoundCloud/YouTube sync disabled).
- **Mobile app** `mobile/src/**` (Expo 58, React Native 0.88 new architecture, React 19):
  - `platform/` ExpoPlaylist (expo-audio `AudioPlaylist`, Media3 in a foreground service), player singleton + hooks, lyrics hook + AsyncStorage cache, MediaStore scanner.
  - `state/` three tiny stores (`createStore`, `useSyncExternalStore`): settings, library, nav. Settings and library persist to AsyncStorage (debounced 400 ms).
  - `constellation/` Skia renderer (`ConstellationView`) and its controls sheet.
  - `screens/` Home, Search, Library, Lyrics, Settings, Player sheet, Fullscreen lyrics.
- **Rendering**: each frame the view records a Skia `Picture` on the JS thread and writes it to a Reanimated shared value; `<Picture>` displays it. The shared `PlaybackClock` supplies the position (the renderer never subscribes to React state per frame).
- **CI**: `.github/workflows/android.yml` runs core tests, `tsc`, `expo prebuild`, Gradle debug+release (arm64 only); publishes the APK to branch `apk` and failure logs to `ci-logs`.

## 2. Existing features (implemented; device-verified only where stated)

| Feature | State |
|---|---|
| Local music scan (MediaStore), library, favorites, history | implemented; scan **not device-verified** |
| Queue, shuffle, repeat, background playback, lock-screen controls | implemented; the APK installs and opens (device-verified); playback itself **not yet confirmed by the user** |
| Lyrics lookup (LRCLIB), offline cache, manual paste, per-song timing offset | implemented, mock-tested only; live LRCLIB **not tested** |
| Estimated word timing, labelled "estimated" | implemented, unit-tested |
| Constellation: 9 layouts, Growth reveal (video-style), edge glow, presets, drag-to-pin | implemented, unit-tested (core); **rendering not seen on a device by me** |
| Spotify / SoundCloud / YouTube | **not implemented** (marked unavailable) |

## 3. Current limitations

- No embedded tag or artwork reading; artwork is generated.
- Single global equalizer/audio features: none yet.
- Lyrics view and constellation are fixed set of layouts; no freeform editor beyond dragging words.
- No theme system beyond one accent colour and the presets.
- No ESLint configuration: "linting" currently means `tsc --noEmit` only.
- Refresh-rate *requests* to Android are not implemented (needs a native module). The app can only measure the rate it gets.
- Skia drawing runs on the JS thread (Picture recording), so JS-thread load directly affects frame time.

## 4. Known bugs / risks (from reading the code, not from device reports)

1. **Per-phrase layout cost inside the frame** (old renderer): the first frame of each phrase ran the layout. Measured 1 to 3 ms on V8 for 14 words; Hermes on a phone is slower, so this plausibly caused a visible hitch at each phrase change. *Fixed in Phase 1 (pre-laid-out ahead of time); effect on device unmeasured.*
2. **Real-time blur over a live canvas**: mini-player and tab bar used `expo-blur` with the experimental Android blur method on top of the animating canvas. Likely a large GPU cost. *Now only enabled in the Quality profile; effect unmeasured.*
3. **Hard 30 fps cap** (15 fps in reduced motion) in the constellation loop. *Removed.*
4. **Per-frame allocations and string work** in the old loop: `JSON.stringify` of node overrides for a cache key, fresh Maps/arrays, colour-string parsing for every paint call. *Cached per phrase; colours parsed once.*
5. **Over-rendering**: `usePosition(150)` re-rendered the entire plain-lyrics list with an O(n) word lookup per word; the mini-player and player sheet re-rendered whole on every position tick. *Isolated into small components.*
6. `LyricsTimeline.stateOf` used `Array.indexOf` (O(n)) for zero-length words. *Now a map lookup.*
7. Queue reconcile after "Play next" may cause a spurious jump (from the first build; still **unverified on device**).
8. Settings saved by an older build could miss new fields. *`validateSettings` now merges over defaults.*

## 5. Performance concerns and what was measured

Measured here (Node/V8, `npx vite-node tools/bench-frame-logic.ts`; indicative only, not Hermes):

| Item | Cost |
|---|---|
| Pure reveal math per frame (pickScene + 14 nodes + ~20 edges) | about 1 µs |
| Old layout-cache key (`JSON.stringify` of 14 overrides) | 1.5 µs |
| `activeLineIndex` | 0.01 µs |
| Lay out one 14-word Growth phrase | median 0.2 to 1.3 ms, worst 2.7 ms |

Conclusion: the pure math is not the bottleneck. The cost is in Skia draw calls (many small JSI calls per frame),
GPU effects (blurred glows, blur panels) and React re-renders. **No device frame rate has been measured yet.** That is what the new
in-app readout (Settings → Performance, and the optional overlay) is for.

## 6. Test results at baseline

- `npx vitest run`: 188 tests passing (5 files) before the overhaul started. Now 205 (6 files).
- `tsc --noEmit` (root, electron config, mobile): clean.
- `expo export --platform android`: bundles (about 3.5 MB Hermes bytecode).
- Android APK: built by CI, installs and opens on the user's phone.

## 7. Needs physical-device verification

Scanning, playback (and background / lock screen / Bluetooth), seeking, queue operations, live lyrics lookup,
constellation look and timing against the reference video, real frame rate on each refresh rate, drag editing,
fullscreen and rotation, long sessions, battery, memory.
