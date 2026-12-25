# Sonora

A music player with a constellation lyrics view: every word is a glowing node, linked by animated lines.

- `mobile/`: Android app (Expo / React Native). See `mobile/README.md` and `MOBILE_STATUS.md`.
- `src/core/`: shared pure-TypeScript core (playback queue, lyrics parsing and matching, constellation layouts).
- `electron/`: desktop app foundation (no UI yet).

Status: Android app plus a large overhaul (performance engine, lyrics appearance, arrangement editor, themes, search, diagnostics). Written and unit-tested, but never run on a device. Some features are blocked by missing native modules and are listed honestly in `MOBILE_OVERHAUL_PROGRESS.md`. Read `MOBILE_STATUS.md` and `MOBILE_KNOWN_ISSUES.md` before relying on anything.

## License
Sonora is free software under the **GNU General Public License v3.0** (see `LICENSE`). YouTube Music support is adapted from [InnerTune](https://github.com/z-huang/InnerTune) by Zion Huang and InnerTune contributors (GPL-3.0); see `docs/INNERTUNE_ATTRIBUTION.md` for what was adapted, what was changed, and what the license requires. Dependency licenses: `THIRD_PARTY_LICENSES.md`.

## Get an APK
The "Android APK" workflow (`.github/workflows/android.yml`) builds on every push to `main`, or run it by hand from the Actions tab.
When it finishes, the APKs are in the run's **Artifacts** (`sonora-android-apks`) and on the `apk` branch.
If the build fails, the error log is written to the run Summary and to the `ci-logs` branch.
APKs are arm64-v8a only. The release APK is signed with a generated debug key: fine for sideloading, not for the Play Store.


## Windows app
The Windows version lives in `src/app/` and `electron/`. Status (what works, what is unverified) and how to download a build: `DESKTOP_STATUS.md`. Newest build: https://github.com/pogin0915-netizen/vigilant-enigma/releases/tag/pc-latest Build locally with `npm ci && npm run dist:win` on Windows.
