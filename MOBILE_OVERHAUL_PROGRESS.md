# Mobile overhaul: progress checkpoint

Directive: "Sonora: mobile-first performance and experience overhaul" (phases 0 to 15). **Mobile only; do not start desktop/PC work until the user says so.**
Rule for every phase: implement it, test it, label unverified device behaviour honestly, keep the build green.

Legend: DONE = code exists, unit-tested where it is pure logic, typechecks, bundles. **Nothing is DEVICE-VERIFIED**: no phase has been run on a phone by the developer. BLOCKED = needs something this build does not have (native module, API, credentials); the supported part is done.

| Phase | Status | Notes |
|---|---|---|
| 0 Audit and baseline | DONE | `MOBILE_BASELINE.md` |
| 1 Performance engine | PARTIAL | done: 30 fps cap removed, FPS targets (Auto/60/120/144/165/240) as requests, measured fps / display Hz / draw time / drops shown separately, 3 profiles, adaptive quality, idle throttling, phrase pre-layout, plan caching, blur gated by profile, render isolation. **BLOCKED:** asking Android for a higher display mode (needs a native module). Memory/CPU/GPU are not readable from JS. On-device before/after numbers: not collected |
| 2 GPU/rendering | PARTIAL | flat-glow fallback, quality steps, fewer allocations, analytic particles (no per-particle state). Not done: batching lines into one path |
| 3 Lyrics engine | DONE | LRCLIB exact+search in parallel, negative cache, 40-entry hot cache over AsyncStorage, 8 s timeout, global and per-song offset, word anticipation (0 to 1500 ms), full appearance customization (font family from Android system fonts, weight, size, colors, alignment, line/word spacing, animation time and easing, highlight style, scroll mode, background), all persisted. Custom font files: not supported |
| 4 Infinite constellation / editor | DONE | per-song composition: move (drag, selection, groups), resize, rotate, lock, hide/restore, copy/paste/duplicate (extra words), connect/disconnect, align (6) and distribute (2), grid + snap + alignment guides, zoom 0.5x to 3x and pan (two fingers), undo/redo (100 steps), reset word/all, saved named arrangements, text import/export; generative recipes (12 rules, weights, blend/mix, params, Surprise me, save/import/export) |
| 5 Animation system / 3D | DONE (3D-inspired, not real 3D) | pop size, settle time, speed, depth mode (per-word depth, parallax sway, size/brightness by depth), ambient specks, sparks on the sung word, reduced-motion respected |
| 6 Themes studio | DONE | 6 built-in themes, create/edit/duplicate/delete/import/export, live preview card, contrast warnings, applies to the whole app and optionally the constellation color. Font files and per-component styling: not done |
| 7 Audio visualizer | BLOCKED | needs real audio analysis (FFT). `expo-audio` exposes none; `RECORD_AUDIO` is deliberately blocked in the manifest. Spotify audio must never drive visuals. The edge glow stays lyric-driven and is labelled so |
| 8 Now Playing | PARTIAL | existing player sheet kept. Playback speed: BLOCKED (the AudioPlaylist typings expose no rate). Sleep timer, A-B loop etc.: not done |
| 9 Discovery | DONE (local only) | recently played, most played, similar songs, "you often play with" (from your own sessions), reasoned suggestions; genre unavailable (no tag reading) and the UI says so |
| 10 Universal search | DONE (local only) | provider interface, error isolation, timeouts, TTL cache, ranking, filters (source, artist, album, length), history. Spotify / SoundCloud / YouTube listed as unavailable with the reason; nothing scraped |
| 11 Widgets | BLOCKED | needs a native Android AppWidget module |
| 12 Audio engine (EQ, crossfade, ReplayGain) | BLOCKED | no such API in `expo-audio` as installed |
| 13 Power-user settings | DONE | 3 profiles, FPS target, live overlay, diagnostics (app facts, lyric-timing state, measured frame stats), caches with sizes and clear buttons, debug log (redacted, shareable), settings export/import, detailed-logging flag |
| 14 Testing | PARTIAL | 311 unit tests pass; ESLint (typescript-eslint) clean; root and mobile `tsc` clean; Android Hermes bundle builds. Not done: device tests, UI tests |
| 15 Docs | DONE | this file, `MOBILE_STATUS`, `MOBILE_ROADMAP`, `MOBILE_KNOWN_ISSUES`, `MOBILE_DEVELOPMENT_LOG`, `MOBILE_NEXT_STEPS`, `ARCHITECTURE`, `README` |

Next session starts at: collect real device results (checklist in `MOBILE_NEXT_STEPS.md`), fix what they show, then the BLOCKED items that need native modules (display-mode request, widgets, visualizer, audio engine).
Hard dependency for any "DEVICE-VERIFIED": the user running the APK and reporting back.
Note: a parallel branch `sonora-mobile-overhaul` exists on GitHub (not from this line of work). From it were adopted only the LRCLIB parallel lookup and the negative cache; the rest was not merged.
