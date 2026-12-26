# InnerTune attribution and GPL-3.0 notice

Sonora's YouTube Music support is adapted from **InnerTune**, an open-source YouTube Music client for Android.

- Upstream project: https://github.com/z-huang/InnerTune
- Authors: **Zion Huang and InnerTune contributors** (contributor list: https://github.com/z-huang/InnerTune/graphs/contributors)
- Upstream license: **GNU General Public License v3.0** (the upstream `LICENSE` file is the standard GPL-3.0 text, and its README states GPL-3.0)
- Upstream revision read while porting: `bfba5ecb` (13 Nov 2025). Only the `innertube` module and the one format-choice function in `MusicService.kt` were consulted. No InnerTune app code, UI, strings or assets were copied.
- InnerTune's `YouTube.kt` states "Modified from ViMusic" (https://github.com/vfsfitvnm/ViMusic). ViMusic's license could not be checked from the build environment (GitHub's API was unreachable). Sonora credits it here and in the affected files; it does not claim anything about ViMusic's terms beyond what InnerTune states.
- The upstream Kotlin source files carry **no per-file copyright headers**. The copyright line in Sonora's adapted files therefore reads "Copyright (C) Zion Huang and InnerTune contributors", following the upstream README and license rather than an upstream per-file notice.

## What the license means for Sonora

Sonora is licensed under **GPL-3.0-only** (see [`LICENSE`](../LICENSE), the full GPL-3.0 text, identical to the copy in InnerTune and to the GNU text shipped with Debian, ignoring trailing whitespace). Attribution alone is not what makes this lawful; the GPL's conditions are:

1. **The combined work is GPL-3.0.** The Android app bundles the adapted code, so the whole app (all of `mobile/` and `src/core/`) is distributed under GPL-3.0. The root and `mobile/` `package.json` files declare `GPL-3.0-only`. Every adapted or new file for this feature carries a GPL header.
2. **Source must be available.** This repository is public and contains everything needed to build the app (`README.md`, `mobile/README.md`). A built APK's commit is recorded on the `apk` branch (`info.txt`). Anyone who is given an APK may ask for, and can find, the matching source here.
3. **Changes are marked** (GPL §5(a)). Each adapted file has a header saying what it was adapted from and "Modified by Sonora on 2026-12-25", with the list of changes.
4. **License notices are preserved** (GPL §4, §5). The full license text ships in the repository root and the app's Settings > About and licenses links to InnerTune, Sonora's source and the GPL.
5. **No additional restrictions** (GPL §10). Sonora adds none to the adapted code. Using YouTube's service is governed separately by YouTube's Terms of Service, which the GPL does not override; see "Terms of service" in `MOBILE_KNOWN_ISSUES.md`.

If you redistribute Sonora, you must keep the GPL-3.0, these notices and the file headers, and offer the corresponding source under the same license.

## Adapted files and where they come from

All adapted files are under `src/core/innertube/`. Kotlin to TypeScript translations; none are verbatim copies.

| Sonora file | InnerTune origin (`innertube` module unless noted) | What was kept | What Sonora changed |
|---|---|---|---|
| `client.ts` | `InnerTube.kt`, `YouTube.kt` (`search`, `searchContinuation`, `searchSuggestions`, `album`, `albumSongs`, `player`), search filter values | Endpoints (`search`, `player`, `browse`, `next`, `music/get_search_suggestions`), request bodies, the IOS then TVHTML5 player order, the song/album/artist search filter blobs, album fetching via the `VL<playlistId>` browse | Typed errors, timeouts, cancellation, search cache; login/cookie support removed; **Piped fallback removed**; API key, client version and visitor id read from the site at run time; get_queue, transcript, home, artist pages, account menu and playlists not ported |
| `clients.ts` | `models/YouTubeClient.kt`, `models/Context.kt` | Client names/versions/user agents for WEB_REMIX, IOS, TVHTML5 embedded; context layout | **Hard-coded API keys not copied**; ANDROID and WEB profiles dropped |
| `parse.ts` | `pages/SearchPage.kt`, `pages/SearchSuggestionPage.kt`, `pages/AlbumPage.kt`, `models/MusicResponsiveListItemRenderer.kt`, `models/Runs.kt`, `models/ThumbnailRenderer.kt`, `utils/Utils.kt` (`parseTime`) | Column layout of search rows (artists / album / duration), song/album/artist classification, `splitBySeparator`, `oddElements`, `parseTime` | Untyped defensive JSON reading (an unexpected field skips a row, never throws); album tracks take the album from the page header; ids validated; https-only artwork |
| `player.ts` | `models/response/PlayerResponse.kt`; `MusicService.kt` (audio format choice) | Fields read from a player response; format score = bitrate (sign by quality) + 10240 for webm | Only direct `https://*.googlevideo.com` URLs are accepted; signature-ciphered formats are reported unsupported (InnerTune relies on NewPipeExtractor for those; Sonora has no deciphering code) |
| `types.ts` | `models/SongItem.kt`, `AlbumItem.kt`, `ArtistItem.kt`, `pages/*` | Shape of song/album/artist items | Simplified; Sonora-specific `ResolvedStream` |

Files written for Sonora, **not** derived from InnerTune (they still carry the GPL header): `errors.ts`, `http.ts`, `session.ts`, `index.ts`, `src/core/providers/ytmusic.ts`, `src/core/playback/remotePlay.ts`, `mobile/src/platform/youtubeMusic.ts`, `electron/ytmusic.ts` (Windows: main-process service and the `sonora-yt://` stream server), `src/shared/ytAddress.ts`, and the UI/state changes in `mobile/src` and `src/app`.

The Windows app reuses the same `src/core/innertube/` code (compiled into the app by `tsconfig.electron.json`); nothing further was taken from InnerTune for it. The Windows installer ships `LICENSE`, `THIRD_PARTY_LICENSES.md` and this file (see `build.files` in `package.json`).

## Dependencies

No new runtime dependency was added for this feature (the client uses the platform `fetch`). The license of every production dependency in the Android and desktop trees is listed in [`THIRD_PARTY_LICENSES.md`](../THIRD_PARTY_LICENSES.md), generated by `tools/license-audit.mjs`. At the time of writing every declared license is on the GPL-3.0-compatible list (MIT, ISC, BSD, Apache-2.0, MPL-2.0, BlueOak-1.0.0, 0BSD, Unlicense, CC0, CC-BY-4.0 for a data package, Python-2.0). One package, `node-forge`, offers `BSD-3-Clause OR GPL-2.0`; Sonora uses it under BSD-3-Clause. The audit reads declared fields only; it does not read license files, and it does not cover native Android libraries or the Electron runtime.

## Still to do by a human

- Confirm ViMusic's license (https://github.com/vfsfitvnm/ViMusic) if you want the chain checked end to end.
- If you want per-file copyright lines naming individual InnerTune authors, take them from the upstream git history.
