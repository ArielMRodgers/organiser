# Organiser: Windows app (design)

Date: 2026-12-04
Status: approved 2026-12-04

## Intent

v1.0.0 of the Organiser runs on the owner's phone (Capacitor 9, plain ES modules in `www/`, auto-save to `library.json`). The owner wants a Windows app as **a second, full way to use and edit the same library**. It's the first step toward the real goal: syncing between phone and PC, and later sharing the library with a few people (probably via a JSON file on Google Drive or similar). Sync needs a second device, so the desktop app comes first.

The desktop app must behave like the phone: every change saves automatically, it opens with the latest data, and there are no save prompts. Export and import move the same JSON backups between phone and PC.

The owner is learning app development and git. GitHub steps (tags, releases, finding and installing the `.exe`) are explained plainly as part of the work.

## Goals

- A Windows installer `.exe`, built by GitHub Actions on `v*` tags and attached to the same GitHub Release as the APK.
- It installs and runs on Windows 11, auto-saves, and imports/exports the same JSON backups as the phone.
- The same `www/` code as Android. The desktop is a third branch in `initPlatform()` (`www/js/platform.js`) implementing the existing FS interface (`list/read/write/rename/remove`) used by `createFileStore()` in `www/js/storage.js`, so the tmp/bak safe-write and fallback loading are reused unchanged.
- The data lives in a folder the owner can see and choose: default `Documents\Organiser`, changeable from the app menu. Placing it in a Google Drive or Dropbox folder gives a cloud copy from day one.
- Bump the deprecated GitHub Actions (checkout, setup-node, setup-java, upload-artifact v4) to their current major versions.

## Non-goals (this round)

- Sync between devices and sharing with others. That's the next round, with its own design. It will probably need deletion tracking in the data format; that is deliberately not added now.
- Auto-update of the desktop app. The owner installs a new `.exe` from the Release by hand; it installs over the top.
- Code signing of the installer (it costs money).
- Mac or Linux builds.
- UI redesign.

## Anti-goals (failure even if it "works")

- **Any data loss**: crash mid-save, closing the window right after an edit, Windows shutting down, reinstalling or uninstalling the app, a cloud-sync client locking the file.
- Any prompt or manual step needed to save or load the latest data.
- A backup exported on one device that won't import on the other.
- Breaking or slowing the Android build.

## Constraints

- **Data format unchanged**: `{app:'organiser', version:1, title, items[], colors[], tagColors{}}`, as defined by `normalize()` / `parse()` in `www/js/data.js`. Files are `library.json`, `library.tmp.json`, `library.bak.json`.
- Zero spend, free tools only. No local Windows build tooling beyond Node 24, git and gh. The `.exe` is built in GitHub Actions on a Windows runner (local builds are allowed for testing but not required).
- The repo is private; Releases need a GitHub login to download (already the case for the APK).
- The installer is unsigned: Windows SmartScreen shows "Windows protected your PC". The install guide covers **More info → Run anyway**.
- **Documents may be inside OneDrive** on the owner's PC, and the folder may later be inside Google Drive or Dropbox. Sync clients can briefly lock files, so a `rename` can fail with `EBUSY`/`EPERM`. The desktop file operations must retry briefly before giving up.
- **Interim rule until sync exists** (agreed with the owner): edit on one device at a time, and move data between devices with Import → **Replace**, not Merge, because Merge doesn't track deletions (deleted notes would come back). The guide states this.
- Electron's renderer does not support `window.prompt()` (it is used twice in `app.js`: rename tag, rename organiser). `alert()` and `confirm()` do work.

## Approaches considered

How Electron sits in the repo (Electron itself was decided earlier: same web code, Tauri was rejected in the Android design):

1. **`desktop/` folder with its own `package.json`** (chosen by the owner). Electron and electron-builder live there; `www/` is copied in at build time. The ~100 MB Electron download stays out of the Android build. Cost: two `npm install`s (root and `desktop/`).
2. **Everything in the root `package.json`**. One install, but every Android CI run downloads Electron unless told to skip, and the packager would try to bundle Capacitor packages into the `.exe` without careful excludes. Rejected as fragile.
3. **Electron Forge** (official tooling). Its default Windows installer (Squirrel) installs silently with no wizard and has uninstall quirks. electron-builder's NSIS installer gives a normal setup wizard and Start menu entry. Rejected.

## Design

### Layout

- `desktop/package.json`: its own dependencies (`electron`, `electron-builder`), scripts to run the app locally and to build the installer.
- `desktop/main.js`: Electron main process (window, menu, data folder, file operations, export dialog, close handling).
- `desktop/preload.js` (or `.cjs`): the narrow bridge exposed to the page.
- `www/` stays the single source of the UI. The desktop build copies or references it at build time; no second copy is committed.
- Version: the desktop build takes its version from the root `package.json`, so APK and `.exe` share a version number. How (copy at build time, or read in CI) is the builder's call.
- App name "Organiser"; reuse the existing launcher icon art for the Windows icon. The Windows app ID (`appId`) is chosen once, like the Android ID.

### Security of the bridge

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- The preload exposes one object (e.g. `window.organiserDesktop`) with only: the five file operations, `exportBackup(text)`, a way to register a flush handler for close, and `exit()`.
- The file operations accept only the three library file names (`library.json`, `library.tmp.json`, `library.bak.json`); anything else is rejected in the main process. `list()` returns only those names among what's in the folder.
- The page is served from a custom protocol (e.g. `app://`) rather than `file://`, because ES module scripts are blocked over `file://`. Navigation away from the app and new windows are blocked.

### Desktop platform branch (`www/js/platform.js`)

`initPlatform()` checks for the desktop bridge first, then Capacitor native, then the browser fallback.

- `native: true` (the desktop is a real app with real files; the builder checks what `native` gates in `app.js` and adjusts if a desktop/Android split is needed).
- `store: createFileStore(fs)`, with `fs` calling the bridge.
- `exportBackup(data)`: sends `JSON.stringify(data, null, 2)` to the main process, which opens a **Save dialog** defaulting to `Documents\organiser-backup-YYYY-MM-DD.json` (same `backupName()`). Cancel is silent, not an error.
- `onPause(cb)`: `visibilitychange` (fires on minimise), plus the close handshake below.
- `onBack()`: no-op. `exit()`: closes the window.
- Import: unchanged. The existing `<input type=file>` and Merge/Replace dialog work in Electron.

### Data folder

- Stored as a setting in Electron's per-user app data folder (e.g. `%APPDATA%\Organiser\settings.json`), never in the install folder, so reinstalling or uninstalling keeps both the setting and the library.
- Default `Documents\Organiser` (Electron's `app.getPath('documents')`, which follows OneDrive redirection). Created on first run if missing.
- Menu: **File → Change data folder…** and **File → Show data folder** (opens it in Explorer). Also keep the standard Edit menu so copy/paste shortcuts work.
- Changing the folder:
  - If the chosen folder already has library files, the app switches to that library (flush the current one first, then reload the page).
  - If it doesn't, the app first flushes, copies the current library files into it, then switches. The old folder is left untouched as a spare copy.
- If the saved folder is missing at startup (e.g. a removed drive or an unsynced cloud folder), the app does **not** silently fall back to a new empty library in Documents. It tells the owner and offers to choose a folder. Exact UI is the builder's call; the rule is "never start an empty library over a missing one without asking".

### Writes on Windows

- `write` writes the file in full (and flushes it to disk) before resolving.
- `rename` and `remove` retry on `EBUSY`/`EPERM`/`EACCES` a few times with a short backoff (on the order of a second in total) before failing. The failure surfaces through the existing status line ("Couldn't save: …") and the saver keeps the data dirty for the next attempt.
- `createFileStore().save()` already removes `library.bak.json` before renaming, so renames never target an existing file. No change needed there.

### Closing the window and shutting down

- The main process intercepts the window `close` event, asks the page to flush (`saver.flush()`), waits for it, then closes.
- If the flush fails or times out (a few seconds), the window **stays open** and shows "Couldn't save your last change: <reason>" with **Try again** and **Close anyway**. (Designer's call: losing the last edit silently breaks the data-loss anti-goal; the explicit Close anyway keeps the window from being trapped.)
- Windows log-off/shutdown can't wait for an answer: best-effort flush (`query-session-end` / `session-end`), then let Windows close it. The tmp/bak safe-write means the worst case is losing the last edit, never a corrupt library.
- Single instance: a second launch focuses the existing window instead of opening another copy writing to the same files.

### Text prompts

Replace the two `prompt()` calls in `app.js` with a small in-page text dialog (a `<dialog>` with an input, OK and Cancel), used on **all** platforms so there's one code path. On Android this changes the look of those two prompts slightly; it ships with the next APK. Behaviour stays the same: empty or Cancel changes nothing.

### Camera button

The "Take photo" input uses `capture`, which desktops ignore (it just opens a file picker). Hide the Take photo button on desktop; the gallery picker stays.

### Build and release (GitHub Actions)

- The existing workflow file gets a second job, `windows`, on `windows-latest`: checkout, Node 24, install in `desktop/`, copy `www/`, build the NSIS installer with electron-builder, upload it as an artifact.
- The `windows` job runs **only on `v*` tags and manual runs**, not on every push to `main`. (Designer's call: the repo is private, free Actions minutes are limited and Windows minutes count double. Android keeps its current triggers.)
- Releases: on a `v*` tag, **one** Release holds both the APK and the `.exe`, but **each platform publishes independently**: each job creates the Release if it doesn't exist yet and uploads its own file (replacing an existing one of the same name). A failed Windows build never blocks the APK release, and re-running a failed job fills in its file. The create step must tolerate the other job having just created it. (Designer's call, from the "don't break Android" anti-goal.)
- `npm test` keeps running (once is enough).
- Installer file name like `Organiser-Setup-<version>.exe`.
- Bump `actions/checkout`, `actions/setup-node`, `actions/setup-java`, `actions/upload-artifact` (and add `download-artifact` if used) to their current major versions, checked against their release pages at build time.
- NSIS settings: per-user install (no admin prompt), Start menu and desktop shortcut, the uninstaller does **not** touch the data folder.

### Testing

- Automated (Node's built-in runner, existing `npm test`): the main-process file operations against a temporary folder, covering the name whitelist and the retry-on-busy behaviour (simulated). `createFileStore` is already tested against a fake FS.
- Manual on Windows 11 (from the CI-built installer):
  1. Download the `.exe` from the Release, get past SmartScreen, install.
  2. First run: welcome screen, import the phone's latest export with Replace. Item count matches the phone.
  3. Edit, close the window immediately, reopen: the edit is there.
  4. Rename a tag and the organiser title (new text dialog).
  5. Export: the save dialog appears; that file imports on the phone with Replace.
  6. Change data folder to an empty folder: the library is copied and keeps working. Change back: switches to the original.
  7. Install the same or a newer `.exe` over the top: data kept. Uninstall: the data folder is still there.
- Android regression after the `www/` changes (prompt dialog, platform branch): install the next APK over the top, rename a tag, check data kept.

### Guidance for the owner (part of the deliverable)

`docs/windows-guide.md`, plain steps with expected results: running the desktop app locally (optional), cutting a release with a tag, downloading the `.exe` from the Release, SmartScreen, installing and updating, where the data lives and how to change it, moving data between phone and PC with export + Import → Replace (and why not Merge yet), and what to back up.

## Left to the builder

- Electron and electron-builder versions (current stable).
- How `www/` and the version number get into the desktop build.
- Exact bridge API names, the IPC channel names, and the custom protocol details.
- Retry counts and timings; the close-flush time limit.
- UI for the missing-folder case and folder-change feedback (minimal).
- Windows `appId` string and icon conversion.
- Workflow structure (jobs, caching, how the Release is assembled).
