# Mobile overhaul: progress checkpoint

Directive: "Sonora: mobile-first performance and experience overhaul" (phases 0 to 15). **Mobile only; do not start desktop/PC work until the user says so.**
Rule for every phase: implement it, test it, label unverified device behaviour honestly, keep the build green.

| Phase | Status | Notes |
|---|---|---|
| 0 Audit and baseline | DONE | `MOBILE_BASELINE.md` |
| 1 Performance engine | PARTIAL | done: 30 fps cap removed, FPS target setting, measured fps/display rate/draw time/drops, profiles, adaptive quality, idle throttling, phrase pre-layout, draw-plan caching, blur gated by profile, render isolation. **Not done:** requesting a display mode from Android (needs a native module), startup profiling, memory/CPU numbers (not available to JS), on-device before/after numbers |
| 2 GPU/rendering | PARTIAL | flat-glow fallback, adaptive quality steps, fewer allocations. Not done: batching lines into one path, particle system |
| 3 Lyrics engine | NOT STARTED | (cache, offsets and estimated timing exist from earlier work) |
| 4 Infinite constellation / editor | NOT STARTED | (drag-to-pin exists) |
| 5 Animation system / 3D | NOT STARTED | |
| 6 Themes studio | NOT STARTED | |
| 7 Audio visualizer | NOT STARTED | needs an audio-analysis path; Spotify must never drive visuals |
| 8 Now Playing | NOT STARTED | |
| 9 Discovery | NOT STARTED | |
| 10 Universal search | NOT STARTED | |
| 11 Widgets | NOT STARTED | |
| 12 Audio engine | NOT STARTED | |
| 13 Power-user settings | PARTIAL | FPS target, profiles, live readout, reset. Cache management, debug log, config export not done |
| 14 Testing | PARTIAL | core tests 205 pass; **no linter configured**; no device testing |
| 15 Docs | PARTIAL | baseline + this file + status docs updated for Phase 0/1 |

Next session starts at: Phase 1 leftovers (native refresh-rate request, on-device numbers from the user), then Phase 3.
Hard dependency for any real "VERIFIED": the user running the APK and reporting numbers from Settings → Performance.
