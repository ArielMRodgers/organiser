# Organiser: Android app (design)

Date: 2026-12-04
Status: ready for approval

## Intent

The owner keeps their Kung Fu syllabus notes in a tag-based organiser (`organiser.html` + `organiser-data.json`) and views them by belt or by technique type. Saving is painful today: Export, find the download, paste it over the old JSON, reopen. In Brave, the browser file-access route is limited or needs permission prompts.

The goal is a dedicated Android app that the owner installs themselves, with no app store, where **every change saves automatically, the app opens with the latest data, and there are no permission prompts**. Export and import remain, but only for backups and for moving data between devices.

The owner is learning app development and git. The GitHub steps (repo, Actions, finding the APK, sideloading) must be explained plainly as part of the work.

## Goals

- An Android APK that the owner sideloads, built by GitHub Actions.
- The existing UI and features, unchanged in behaviour: tags, colour groups, colour picker (palette, RGB, hex), picture gallery and lightbox, search, sort, "Save and add another", import with merge or replace, editable title.
- Automatic saves to app-private storage on every change, with no prompts.
- Export through the Android share sheet (Drive, email and so on).
- On first run with no data, offer to import his existing `organiser-data.json`.
- Updates install over the top of the previous version **without losing data**.

## Non-goals (this round)

- Windows/desktop app. That's the next round (Electron, same web code). Nothing here should block it.
- Multiple libraries (Kung Fu, recipes...). Wanted eventually, not now. Storage goes through one adapter and one file so a second library is an additive change later. No switcher UI.
- Syncing between phone and PC.
- Moving pictures out of the JSON. The owner expects few pictures, so they stay embedded as base64 data URLs (see Constraints).
- UI redesign.

## Anti-goals (failure even if it "works")

- **Any data loss**: from a crash mid-save, the app being closed right after an edit, an update that forces an uninstall, or a bad import.
- Any prompt or manual step needed to save or to load the latest data. (Ordinary one-time Android permissions, like the camera, are fine.)
- Old backups that no longer import.

## Constraints

- **Data format stays the same**: `{app:'organiser', version:1, title, items[], colors[], tagColors{}}`, items `{id, title, notes, tags[], images[], created, updated}`. The existing `normalize()` / `parse()` define what's accepted. Current data: 92 items, 6 colours, 2 pictures, ~295 KB.
- Pictures are embedded as JPEG data URLs, shrunk to ≤150 KB each (existing `shrink()`). The whole file is rewritten on each save. That's fine at a few dozen pictures but slows down in the hundreds. Accepted for now.
- **Target phone: Android 15.** Android 15 enforces edge-to-edge, so status/nav-bar insets must be handled (not optional). Some phones add their own install-time security scan for sideloaded APKs; the install guide must cover it. No need to support old Android versions beyond the Capacitor default minimum.
- No local Java or Android SDK on the owner's PC. All Android builds run in GitHub Actions. Node 24, git and gh are installed locally.
- Zero spend: free tools only. A private GitHub repo is fine within the free Actions minutes.
- **Signing**: GitHub runners generate a fresh debug key on each run, and Android refuses to update an app signed with a different key, so updating would mean uninstalling and wiping the data. The APK must therefore be signed with **one fixed keystore**, stored as GitHub repo secrets, with a copy kept safe by the owner. Losing the keystore means future versions can't update over the installed app.
- The Android application ID can't change after the first install without losing data. Choose it once.
- Personal data (`organiser-data.json`, the keystore) never gets committed to the repo.

## Approaches considered

1. **Capacitor wrapping the existing web code** (chosen). Near-zero UI change, real APK, native Filesystem and Share plugins, and the same web code goes into Electron later. The cost is an Android build step, handled by GitHub Actions.
2. **Installable web app (PWA)**. No APK and no build, but its storage belongs to the browser (Brave) and can be cleared. That defeats the main goal. Rejected.
3. **Tauri (mobile + desktop)**. Smaller binaries and one tool for both platforms, but it needs a Rust toolchain and its mobile support is less mature. More build fragility for no gain at this size. Rejected.

Storage format: **keep JSON** (decided with the owner). SQLite was considered and rejected: it isn't needed at this scale and makes backups opaque. Pictures as separate files plus a zip export were considered and deferred, since few pictures are expected.

## Design

### Project layout

A new `organiser` folder, a new private GitHub repo created by the owner with guidance.

- `www/`: the web app (Capacitor `webDir`). `organiser.html` becomes `index.html`, with the script split so the pure data logic (`normalize`, `parse`, merge) lives in its own module that tests can import without a DOM.
- `www/storage.js`: the storage adapter (below).
- `android/`: generated by Capacitor, committed.
- `.github/workflows/`: the Android build.
- No bundler or framework. Plain HTML/CSS/JS as today.

### Storage adapter

One interface, picked at startup:

- `load()` returns data or null
- `save(data)`
- `exportBackup(data)`
- `importFile()`, if it differs per platform; otherwise the existing `<input type=file>` stays

Implementations:

- **Android (Capacitor)**: `@capacitor/filesystem`, `Directory.Data`, file `library.json`. App-private, no permissions.
  - **Safe write**: write `library.tmp.json`, then rename over `library.json`, so a crash mid-write never leaves a half-written main file. Before overwriting, keep the previous good file as `library.bak.json`. `load()` falls back to the `.bak` file if the main file is missing or doesn't parse.
  - Save is debounced (~400 ms, as now), and also **flushed immediately when the app goes to the background** (Capacitor `App` `pause` / `visibilitychange`), so swiping the app away right after an edit doesn't lose it.
- **Browser fallback** (for development and testing in a desktop browser): IndexedDB, as the current backup copy does. No File System Access API.
- Electron comes next round and slots in as a third implementation.

Removed: the File System Access API code (Open data file, New data file, Reconnect, the file-handle restore) and the related status-line states. The status line simplifies to "Saved" / "Couldn't save: <reason>". Its exact wording is left to the builder.

### Export and import

- **Export** on Android: write `organiser-backup-YYYY-MM-DD.json` to the cache directory, then open the share sheet via `@capacitor/share`. In the browser it stays as a download.
- **Import**: unchanged flow (pick file, then a Merge / Replace / Cancel dialog), using the existing file input, which works in Capacitor's WebView.
- Until the desktop app exists, **the phone is the only place the owner edits**. Merge stays as it is (it doesn't track deletions; that only matters once two devices edit, which is the later sync round).
- Replace stays as it is today. The owner doesn't plan to use it, so there's no special undo for it; the rolling `library.bak.json` is the only safety copy.

### First run

If no saved data exists, the empty state shows a welcome with an **Import existing data** button that opens the import picker. Choosing Replace or Merge works as normal.

### Android behaviour details

- **Hardware back button** closes the topmost open dialog or the lightbox. With none open, it behaves as default (leaves the app).
- **Edge-to-edge / status bar**: content must not sit under the status bar or navigation bar on recent Android versions. Use safe-area insets or status-bar config, whichever works with the Capacitor version chosen.
- `alert` / `confirm` / `prompt` are used by the current code and work in Capacitor's WebView. Keep them.
- The picture picker offers **camera and gallery**. Taking a photo from inside the app needs the CAMERA permission, which Android asks for once. That's fine: the "no prompts" goal is about saving, not about every Android permission.
- App name "Organiser"; launcher icon simple and generic. The application ID is the builder's call but must be decided once (see Constraints).

### Build and release

- GitHub Actions workflow: checkout, Node, JDK, `npm ci`, `npx cap sync android`, Gradle release build **signed with the fixed keystore from repo secrets**, then upload the APK as a workflow artifact. On a version tag, also attach it to a GitHub Release, which gives the owner a stable download page.
- `versionCode` increases automatically on every build (for example from the run number), so each APK installs over the previous one.
- Creating the keystore needs `keytool` (part of a JDK), which isn't installed locally. Either install a free JDK (Temurin) once, or generate the keystore in a one-off workflow. Builder's call. Either way the owner must end up holding a backup copy and the passwords.

### Getting the APK onto the phone

The repo is private, so downloads need a GitHub login. Two supported routes, both documented for the owner:
- **Releases page** in the phone's browser while signed in to GitHub (primary).
- **Download on the PC**, drop the APK into his Dropbox phone-sync folder, and open it from the Dropbox app on the phone.

Actions run artifacts (zipped, they expire) are for testing only.

### Testing

- Automated (Node's built-in test runner, no new framework): `normalize`/`parse` accept the current data file and old shapes; merge rules (newer `updated` wins, colours and tag colours merged); the safe-write and fallback logic of the storage adapter against a fake filesystem.
- Manual in the desktop browser (browser fallback adapter): full UI regression of the existing features.
- Manual on the phone: install, import the real data file, edit, kill the app, reopen (data present), export via the share sheet, install a newer build over the top (data kept).

### Guidance for the owner (part of the deliverable)

Plain steps, with expected results, for: creating the GitHub repo and pushing; adding the keystore secrets; where the built APK appears (Actions run artifacts and Releases); allowing "install unknown apps" for his browser or file manager and sideloading; installing an update over the top.

## Left to the builder

- Capacitor version and plugin versions.
- Exact module split of the current script.
- Status-line wording; restore-from-backup UI (minimal).
- Application ID string, launcher icon.
- How the keystore is generated.
- Workflow details (caching, triggers beyond push and tag).
