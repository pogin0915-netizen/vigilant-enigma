# Sonora Mobile — Development Log

## Session 1 (continued) — 2026-12-17

### Context
Task received: convert Sonora to a real Android app. No Sonora project existed, so the shared core was built first.

### Work done
1. Extracted/wrote the shared pure-TS core: lyrics (parse, estimate, timeline, corrections, match, service, LRCLIB), constellation (types, rng, graph, layout, visual) and `nativeQueue.ts`. Added 134 tests (155 total).
2. Created `mobile/` with Expo 58 / RN 0.88. Versions were taken from `expo/bundledNativeModules.json` rather than guessed.
3. Built the app: state stores, local scanner, playlist adapter over `expo-audio`, lyrics hook, Skia constellation renderer and controls, all screens, navigation shell.
4. Ran `expo prebuild` and inspected the generated manifest. Added a runtime `POST_NOTIFICATIONS` request after noticing nothing asked for it.
5. Added `.github/workflows/android.yml` and `mobile/.gitignore`.

### Decisions
- **Player library**: `expo-audio` AudioPlaylist. `react-native-track-player` 4.1.2 is a legacy native module with no codegen, risky on RN 0.88. `@rntp/player` 5.x is free only for non-commercial use.
- **Queue ownership**: Sonora's `PlayQueue` owns order; the native playlist mirrors it with incremental edits. Lock-screen next and auto-advance come back as `trackChanged` events.
- **Scenes**: a phone cannot show a whole song legibly, so lyrics are split into scenes of roughly 28–40 words.
- **Timing honesty**: a word tag inside a word counts as syllable timing; evenly spread timing is marked `estimated` and only used when the user opts in.
- **Edge glow / sparks** react to lyric timing, not audio. Audio-reactive visuals were not attempted.
- **Spotify**: playback and visual sync are not implemented; policy forbids audio-driven visuals.
- Core has zero third-party imports so desktop and mobile share it. Mobile resolves it via Metro `extraNodeModules` and tsconfig `paths`.
- `android/` is generated (Expo continuous native generation) and git-ignored.

### Problems found and fixed
- TypeScript 7 removed `baseUrl`: removed from `mobile/tsconfig.json`.
- RN 0.88 has no `StyleSheet.absoluteFillObject`; list header/empty props reject `null`.
- `expo-media-library` root-level legacy functions throw in SDK 58; imported from `expo-media-library/legacy`.
- Importing the whole icon set bundled 19 fonts; now imports `@expo/vector-icons/Ionicons` only (bundle 3.8 MB to 3.5 MB).
- Matcher flaws caught by reading, before tests: a "with…" strip rule emptied "With or Without You", and bracket stripping would have merged "(Part 1)" and "(Part 2)".
- Missing runtime notification permission (found while reading the generated manifest).
- Removed a dead "high contrast" setting rather than ship a control that does nothing.

### Not possible here
No Android SDK; dl.google.com, maven.google.com, repo.maven.apache.org and services.gradle.org are blocked, so Gradle cannot resolve dependencies. No emulator or device.

## Growth lyrics view (redesign after the user's reference video)

The first constellation showed every word at once. The user supplied a screen recording of the behaviour they actually want, so the view was redesigned (product behaviour only; no code or assets from the reference product).

### Behaviour implemented
- Black background, warm gold (`#e6d3a3`) monochrome, no starfield by default.
- Words are never visible before they are sung. A dim dot appears (and a line starts drawing toward it) a short time before the word starts; the word then pops to about 3x size, bold and bright, with a focus ring; afterwards it settles to a small star with a label and stays until its phrase ends. Longer-held words rest a little larger and brighter.
- A phrase of about 9 to 14 words starts at the centre of the screen and grows outward (scattered placement, not a text layout). When the next phrase starts the old map dissolves.
- Thin lines connect consecutive words, plus a few extra links to earlier words (more with "Dense").
- The screen-edge glow pulses with word onsets. It is driven by the lyrics, not by the audio.

### Where
- `src/core/constellation/growth.ts` (layout), `reveal.ts` (timing of dot / pop / settle / edge draw / phrase pick / onset energy), `graph.ts` (long lines split into phrases), `tests/reveal.test.ts` (25 tests).
- `mobile/src/constellation/ConstellationView.tsx` rewritten around the reveal model. Growth is the 9th layout and the default; the other layouts use the same reveal model.
- Settings: new defaults, storage key bumped to `sonora.settings.v2` (old saved looks are ignored), "Sung-word fade" became "Settle time", estimated word timing now defaults on (still labelled "estimated").
- The bottom caption is no longer visible (it is not in the reference), but is kept as a screen-reader live region.

### Verified
- `npx vitest run`: 188/188 pass. Root and mobile `tsc --noEmit` clean. `expo export --platform android` bundles.
### Not verified
- How it looks and performs on a real phone; whether the timing feels right against real songs (word timing is usually estimated from line-synced LRCLIB lyrics).

## CI notes
- `.github/workflows/android.yml` publishes the built APK to the `apk` branch (`sonora-release.apk`) and, on failure, the log tails to the `ci-logs` branch plus a run summary.

## Overhaul, Phases 0 and 1 (performance engine)

Audit first (`MOBILE_BASELINE.md`), then a micro-benchmark of the per-frame logic (`tools/bench-frame-logic.ts`): the pure math costs about a microsecond, so it was not rewritten. Changes target what the audit found:

- `src/core/perf/frameStats.ts`: frame-time statistics (drawn fps, 1% low, jitter, dropped frames, display rate measured from vsync cadence, record time). Separate from the *target*; tested.
- `src/core/perf/profiles.ts`: Performance / Balanced / Quality profiles, FPS targets (Auto, 60, 120, 144, 165, 240), an honest `describeTarget` (says when the display cannot reach a request), and `QualityGovernor` (steps visual detail down when frames run long). Tested.
- Renderer: no fixed 30 fps cap (draws at the display rate, or at the chosen cap); per-phrase draw plans cached; next phrase laid out ahead of time; parsed colours cached; redraws throttled while paused and settled; glows drop to flat discs, then off, under load; frame times recorded; live overlay optional.
- UI: `Glass` blur only in the Quality profile; position-driven parts (mini progress, seek bar, active lyric line) are isolated so the rest of the screen does not re-render every tick; plain-lyrics list rows are memoized.
- Settings: new `perf` block with validation/merging for older saved settings; Settings → Performance section.
- `LyricsTimeline.stateOf` no longer scans the word array.

Verified: 205/205 core tests, root and mobile `tsc`, Android bundle. **Not verified: any on-device frame rate or smoothness change.**

## Overhaul, Phases 3 to 13 (one long batch, all mobile)

- Phase 3: `core/lyrics/style.ts` (appearance, sync, easing, anticipation; tested), mobile wiring, `LyricsAppearance` panel. Adopted LRCLIB parallel lookup and a 30 minute negative cache for "not found" (never for network errors) from the parallel branch, after reading the code.
- Phase 4: `core/composition/` (types, ops, history, serialize, generators; 39 tests): immutable edit operations, 100-step undo, camera math, sanitized import/export, 12 layout rules. Renderer reads the composition (pins, scale, rotation, hidden, extras, links, camera), editor state in `state/editor.ts`, toolbar `ArrangeToolbar`, `RecipeBuilder`.
- Phase 5: `core/motion/depth.ts` (depth, parallax, specks, sparks; 9 tests) and renderer integration. The old "Sparks" toggle had no implementation until now.
- Phase 6: `core/theme/appTheme.ts` (12 tests). The live palette is one object updated in place; style sheets are built lazily by `themed()` (replaced all `StyleSheet.create` calls) and the shell remounts on a theme change.
- Phases 9, 10, 13: `core/discovery`, `core/search/unified`, `core/diag/log` (26 tests), Home sections, Search rewrite, Diagnostics screen.
- Tooling: ESLint with typescript-eslint (`npm run lint`), CI `concurrency` so a new push cancels a running build.
- Blocked items were not faked; see `MOBILE_OVERHAUL_PROGRESS.md`.

Verified: 311/311 unit tests, ESLint, root and mobile `tsc`, Hermes bundle. **Not verified: anything on a device.**

## Follow-up: keys screen, wobble, reach, lyric timing

- Settings, "API keys and links": enter a custom LRCLIB-compatible server address (used for lyrics lookups) and client IDs / a YouTube key. Values go to secure storage only. Spotify, SoundCloud and YouTube fields are stored but unused because those integrations are not built; the screen says so. No client-secret field exists on purpose.
- Word movement: slow per-word drift and tilt (`wobbleInto`, bounded to about 1.2% of the safe area and 4 degrees), default 35%, zero under reduced motion or animation speed 0.
- Edge glow reach (30% to 300%) and connection reach (limit on line length). "Beam" was interpreted as these two; tell me if you meant something else.
- Lyric timing: lyrics now remember the length of the recording they were timed for and warn when it differs from the file by more than 2.5 s (different cut); "Sync by ear" (tap the line you hear now); finer nudge steps (50 ms to 1 s); Bluetooth presets for the global offset; estimated word timing no longer stretches a short line across a long gap.
- Honest limit: these tools fix a constant shift. Lyrics whose timing drifts through the song (different tempo or edit in the middle) cannot be fixed by one offset.
Verified: 326 unit tests, ESLint, tsc. Not verified on a device.

## Lyrics screen layout fixes (targeted bug-fix, no redesign)

Root causes, found by reading the layout hierarchy:

1. **Content behind the bottom navigation.** The dock (mini-player + tab bar) was `position: absolute` over a screen area that filled the whole window. Nothing reserved its height. Lists hid it with guessed `paddingBottom` numbers (160/170/200), but the Lyrics screen's fixed bottom parts (the timing bar, the constellation, the arrange toolbar) had no such padding and were drawn under the dock. Fix: the dock is now an ordinary child below the screen area in one column, so the screen is exactly the space above it, on any screen size or inset. The guessed paddings were replaced (`space.xl`).
2. **Mini-player and tab bar too close.** Gap was `space.xs` (4) while the tab bar's own margin is `space.sm` (8). Both now use `space.sm`; the bottom (gesture/3-button navigation) inset is added by the dock. Left and right insets (display cutout in landscape) are applied to the screen and dock column.
3. **"Lyrics from..." cut off.** The attribution was one `numberOfLines={1}` text sharing a no-wrap row with two chips. It now has its own line (up to two lines) under a wrapping chip row.
4. **Chip weight.** Added `Chip compact` (smaller padding and type) for the read-only status chips only. Tappable chips keep their size.
5. **Crowded toolbar.** The header buttons were 36 dp with overlapping 8 dp hit areas and a 2 dp gap. `IconButton` got an optional `box` prop; the Lyrics header uses `box={44}` with no hit slop and 4 dp gaps. The mini-player and queue buttons are unchanged.

Also: the timing bar's two rows could be wider than a narrow screen; each row now wraps as whole groups. The lyric list keeps scroll slack (60% of its own height) so the last lines can reach the reading position.

Checked: layout mock (CSS flexbox imitation of these styles, Chromium) at 320x640, 360x780, 393x852, 412x915, 800x1280 and 780x360 landscape with a 48 dp cutout: before, the timing bar was 134 to 182 px under the dock and the attribution was clipped at every phone width; after, 0 px overlap in portrait sizes. Also 326 unit tests, ESLint, tsc, Hermes bundle. **This is not a device or emulator test** (no Android SDK here).

## Border light (running line around the screen edge)

The old screen edge was four fading gradient strips whose brightness pulsed. It is now (default "Running line") a continuous faint ring around the screen with a bright head and a fading tail that travels along it, with real rounded corners.

- Geometry and timing are pure code in `src/core/motion/borderLight.ts` (15 tests). The head position is a function of the clock and the playback position: a steady drift plus a small step forward each time a word starts, so seeking and pausing stay consistent.
- "Beat" means the lyrics' word onsets. Sonora does not analyse audio (no FFT, no microphone, and Spotify audio must not drive visuals), so the line follows when words are sung, not the sound. It will not follow an instrumental section or a beat between words.
- Settings (Lyrics, constellation settings, "Screen-edge light"): style (Running line / Soft glow, the old one is kept), beat strength (brightness, thickness and tail growth per word; 0 = steady), beat jump (how far it steps per word), tail length, drift speed (0 = still), line thickness. Reduced motion shows only the still ring.
- Quality steps: full quality draws a glowing head and up to 120 tail segments, lower levels draw fewer segments and no blur.
- Rendering uses Skia `drawLine` segments with fading alpha and width. Checked only as a Chromium canvas preview of the same math; **not seen on a device**, so seams between segments, frame cost on your phone and the exact look are unverified.

## Glassy, colorful look for Home, Search, Library and the player (Dec 23)

The screens felt plain: flat rows, small squares, no color. The look was redone in Sonora's own code. Nothing was copied from another app (the Kernl/Liner build the user shared is compiled output with no license, so it was not used; only the general idea "richer, more colorful, rounder" was taken from the request).

- `src/ui/glass.tsx` (new): `Aurora` (soft colored light behind a screen, tinted from the song's generated-cover hue; drifts slowly on the native thread, off in the Performance profile and when the phone asks for less motion), `Tap` (press-scale spring), `Card`, `PlayDisc`, `Mosaic` (2x2 covers), `PillTabs`.
- `kit.tsx`: `Artwork` has a richer generated cover and an optional `glow`; `Glass` takes a `tint`; thicker `Slider`; bigger `Section` titles.
- Home: time-of-day greeting, a hero card (now playing, or the last song played) with play/pause, a "Jump back in" grid, glowing shelves, playlist mosaics.
- Search: focus ring, your library's artists as circles when the box is empty, the long "not connected" explanations folded behind a "Why?" line (the real reasons are still there).
- Library: pill tabs, 2-column album grid, 3-column round artist grid, playlist rows with mosaics, a detail header with a large cover and Play / Shuffle.
- Player: colored backdrop from the song, large glowing cover, round play button with a halo. Mini-player has a tinted glass bar and a filled play button; the tab bar highlights the active tab with a pill.
- Behaviour is unchanged (same stores, same player calls). "Shuffle" on a playlist/album/artist turns shuffle on; "Play" leaves the shuffle setting alone.
- Checked: tsc, ESLint, 413 unit tests, and a Chromium render of every screen with react-native-web and a fake library (layout and colors only). **Not seen on a phone**: react-native-web is not React Native, so spacing, the native-thread animation, text wrapping and frame rate on your phone are unverified. Aurora uses about 70 plain views per screen (no blur, no canvas).
- The covers are still generated from the song id (letter and colors). Reading real embedded cover art from files is not built yet; that would make this look much better.


## 2026-12-25: YouTube Music provider (branch feat/innertube-youtube-music)
- Read InnerTune's `innertube` module and ported search, suggestions, album pages, artwork, track ids and stream resolution to TypeScript in `src/core/innertube/` (no Kotlin module needed; plain `fetch`). Removed login/cookies and the Piped fallback; no API keys are committed (read from the site at run time).
- New provider id `ytmusic`, opt-in in Settings (off by default). `Track` gained `uriHeaders`/`uriExpiresAt`; `QueuePlayer` refuses a streamed track that has no stream address; `playTracks` resolves streams first, queues only what can be streamed, reports why otherwise, and retries an expired stream once.
- Unified search: `ranked` providers keep the source's own ranking; sources left out of a filter are no longer queried; the cache key includes which sources are on.
- UI: Settings toggle and credits, suggestion chips, "Turn on YouTube Music" in the search Why? area, real artwork, status banner above the mini-player.
- Licensing: GPL-3.0 `LICENSE`, `docs/INNERTUNE_ATTRIBUTION.md`, `THIRD_PARTY_LICENSES.md` + `tools/license-audit.mjs`, `license` fields, per-file headers.
- Not testable here: anything against real YouTube; see `MOBILE_KNOWN_ISSUES.md`.
