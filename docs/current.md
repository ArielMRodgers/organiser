# Organiser: current state

**Updated:** 2026-12-05

## What it is
A tag-based notes organiser (first use: Kung Fu syllabus): an Android app (Capacitor 9) and a Windows app (Electron 45), both from the same plain HTML/CSS/JS in `www/`, no bundler.

## State
- **v1.0.0 released and installed** on the Redmi Note 14 (Android 15, HyperOS 2). The on-device checklist passed (2026-12-04): insets, import of 92 items, save-on-swipe-away, camera, gallery, back button, share export.
- Auto-save to app-private storage (`library.json`, plus tmp/bak copies). The APK is signed with Ariel's own keystore (he holds the backup; the secrets are in the repo).
- Repo: github.com/ArielMRodgers/organiser (private). GitHub Actions builds the APK on every push and on `v*` tags; on `v*` tags (or a manual run) it also builds the Windows installer. Both files go into one Release.
- **Windows app (v1.1.0, built, not yet released or installed):** `desktop/` (own `package.json`; copies `www/` in at build time). Library in `Documents\Organiser` by default, changeable from File → Change data folder…; same tmp/bak safe write, with retries when a sync client locks a file. Export is a Save dialog. Verified locally (auto-save, save on close, import, text dialog, missing-folder prompt, packaged build). Not yet checked by hand: the Export Save dialog, Change data folder, the close-failure dialog.
- `prompt()` was replaced by an in-app text dialog on all platforms (Electron has no `prompt()`); Android gets it with the next APK.
- Interim rule until sync: edit on one device at a time; move data with Export, then Import → Replace (Merge would bring deleted notes back).

## Known minor issues (deferred)
- On a narrow screen, the back button exits the app when the tag side panel is open.
- Camera photos leave full-size JPEGs in the app's Pictures folder.
- Failed saves retry only on the next edit or pause.

## How to work on it
- Tests: `npm test` (Node's built-in runner; covers data parsing/merge and safe saving).
- Browser preview: the `organiser` launch config serves `www/` on port 5190. The browser uses IndexedDB as storage.
- After changing `www/`: `npx cap sync android` (CI does this too).
- Desktop: `cd desktop`, `npm install`, `npm start` (uses your real data folder; set `ORGANISER_USER_DATA` to a scratch folder for a throwaway profile). `npm run dist` builds the installer.

## Next
1. Ariel: merge `feature/windows-app`, push, tag `v1.1.0` (`docs/windows-guide.md` §1), install on Windows and on the phone, and run the checklist in the Windows plan (Task 7).
2. Next round: phone–PC sync, then sharing the library with a few people (probably a JSON file on Google Drive). Needs deletion tracking in the data format.
3. Later: multiple libraries.

## Key files
- Design: `docs/superpowers/specs/2026-12-04-organiser-android-design.md`
- Plan: `docs/superpowers/plans/2026-12-04-organiser-android.md`
- Windows design: `docs/superpowers/specs/2026-12-04-organiser-windows-design.md`
- Windows plan: `docs/superpowers/plans/2026-12-04-organiser-windows.md`
- Guides: `docs/android-guide.md`, `docs/windows-guide.md`
