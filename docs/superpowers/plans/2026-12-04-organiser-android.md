# Organiser Android App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the single-file organiser into an Android app (Capacitor) that saves automatically to app-private storage, built and signed by GitHub Actions, and sideloaded by Ariel.

**Architecture:** The existing HTML/CSS/JS moves into `www/` with the pure data logic in its own module, and the File System Access code is replaced by a small storage adapter: Capacitor Filesystem on Android, IndexedDB in a desktop browser (dev only). Saves are debounced, serialised, written safely (tmp, then rename), and flushed when the app goes to the background. GitHub Actions builds a release APK signed with one fixed keystore.

**Tech Stack:** Plain HTML/CSS/JS (ES modules, no bundler), Capacitor 8 (`@capacitor/core`, `@capacitor/android`, `@capacitor/filesystem`, `@capacitor/share`, `@capacitor/app`), Node built-in test runner, GitHub Actions (JDK 21, Node 22).

**Spec:** `docs/superpowers/specs/2026-12-04-organiser-android-design.md`

**Source app:** `T:\TV Dropbox\Storage 3\Ariels Phone Sync\Organiser - Kung Fu Library\organiser.html` (copy only, never modify).

## Global Constraints

- Data format unchanged: `{app:'organiser', version:1, title, items[], colors[], tagColors{}}`, items `{id, title, notes, tags[], images[], created, updated}`. Existing `normalize()` rules define what is accepted.
- UI and behaviour unchanged except where a task says otherwise. Pictures stay embedded as JPEG data URLs ≤150 KB.
- Target phone: Redmi Note 14, Android 15, HyperOS 2. Edge-to-edge must be handled.
- No prompt or manual step to save or to load the latest data. A one-time camera permission is fine.
- App ID: `nz.ariel.organiser`, app name `Organiser`. Never change the app ID after the first install.
- Never commit `*.json` data backups, `*.jks` / `*.keystore`, or passwords. Keystore lives only in GitHub secrets plus Ariel's own backup.
- Free tools only. No bundler, no framework.
- No comments that explain what code does; only non-obvious why.
- Ariel's steps (repo creation, keystore, secrets, push, install) are **his to run**: the plan gives him commands and expected output. Claude never pushes without his direction, and never types passwords.

## Review Focus

1. **App closed right after an edit** (swiped away within 400 ms): the edit must survive. Covered by `flush()` tests in Task 3 and the device check in Task 7.
2. **Fast edits while a save is still writing**: saves must not overlap or land out of order; the last data wins. Covered by the overlapping-saves test in Task 3.
3. **Damaged or half-written `library.json`**: the app opens with the newest readable copy, never empty. Covered by the fallback tests in Task 3.
4. **Importing the real backup from Dropbox or Downloads on Android**: the picker may label `.json` as `application/octet-stream` and grey it out. The import input must accept it. Covered by Task 5 Step 5 and the device check in Task 7.
5. **Back button with stacked dialogs** (colour picker opened from Manage tags): back closes only the top one. Covered by the browser check in Task 5 and the device check in Task 7.

---

### Task 1: Project scaffold with the app unchanged

**Files:**
- Create: `organiser/package.json`, `organiser/.gitignore`, `organiser/www/index.html`, `organiser/www/css/app.css`, `organiser/www/js/app.js`, `organiser/.claude/launch.json`

**Interfaces:**
- Produces: `www/index.html` loading `css/app.css` and `<script type="module" src="js/app.js">`. `npm test` runs `node --test tests/`.

- [ ] **Step 1:** `git init` in `D:\Personal stuff 2\Claude Projects\organiser` (the folder already holds `docs/`).
- [ ] **Step 2:** Copy the source app into `www/`: `<style>` body → `www/css/app.css`, `<script>` body → `www/js/app.js`, the rest → `www/index.html`. Change nothing else.
- [ ] **Step 3:** `package.json` with `"name":"organiser"`, `"version":"1.0.0"`, `"private":true`, `"type":"module"`, `"scripts":{"test":"node --test tests/"}`. `.gitignore`: `node_modules/`, `*.jks`, `*.keystore`, `organiser-data*.json`, `organiser-backup*.json`, `android/app/build/`, `android/.gradle/`, `android/local.properties`.
- [ ] **Step 4:** `.claude/launch.json` with a static server config: `npx http-server www -p 5173 -c-1`, port 5173.
- [ ] **Step 5: Verify:** `preview_start` the server. Add an item with a tag and a colour, reload: the item is still there (IndexedDB backup path), no console errors.
- [ ] **Step 6: Commit** `chore: move organiser web app into www/`.

### Task 2: Data module with tests

**Files:**
- Create: `www/js/data.js`, `tests/data.test.js`
- Modify: `www/js/app.js` (import from `data.js`, delete the moved code)

**Interfaces:**
- Produces (from `www/js/data.js`): `DEFAULT_COLORS`, `uid(): string`, `key(t: string): string`, `parseHex(str): [r,g,b]|null`, `rgbToHex(r,g,b): string`, `normalize(o): Data|null`, `parse(text: string): Data|null`, `mergeData(current: Data, incoming: Data): Data` (returns a new object; inputs not mutated).

- [ ] **Step 1: Write the failing tests** in `tests/data.test.js`:
  - `parse accepts the current format`: a two-item object with `colors` and `tagColors` round-trips; `result.items.length === 2`; `result.colors.length === 6` plus any custom colour.
  - `parse accepts a bare array` (oldest backups): `parse('[{"title":"A"}]').items[0].title === 'A'`, `.title === 'Organiser'`.
  - `parse rejects junk`: `parse('nope') === null`, `parse('{"x":1}') === null`.
  - `normalize dedupes tags case-insensitively`: tags `['Kick','kick',' Punch ']` → `['Kick','Punch']`.
  - `normalize drops non-image strings from images`: `['data:image/jpeg;base64,AA','http://x']` → only the first.
  - `mergeData: newer updated wins`: same id, incoming `updated` higher → incoming title; lower → current title.
  - `mergeData: adds new items, colours and missing tag colours, keeps existing tag colours`.
  - `mergeData does not mutate inputs`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL, cannot find `www/js/data.js`.
- [ ] **Step 3:** Move `DEFAULT_COLORS`, `uid`, `key`, `hex2`, `rgbToHex`, `parseHex`, `normColors`, `normalize`, `parse` into `data.js` unchanged. Write `mergeData` from the logic in the current `#impMerge` handler. Import them in `app.js`; `#impMerge` calls `mergeData`.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Browser check: Import a backup with Merge, then with Replace; both behave as before.
- [ ] **Step 6: Commit** `refactor: extract data logic into data.js with tests`.

### Task 3: Storage adapter and saver with tests

**Files:**
- Create: `www/js/storage.js`, `tests/storage.test.js`, `tests/memory-fs.js`

**Interfaces:**
- Consumes: `parse` from `data.js`.
- Produces (from `www/js/storage.js`):
  - FS interface (implemented per platform): `{read(name): Promise<string|null>, write(name, text): Promise<void>, rename(from, to): Promise<void>, remove(name): Promise<void>}`. `read` returns `null` for a missing file; `remove` of a missing file resolves.
  - `createFileStore(fs): {load(): Promise<{data: Data, source: 'main'|'tmp'|'bak'}|null>, save(text: string): Promise<void>}` using `library.json`, `library.tmp.json`, `library.bak.json`.
  - `createSaver(store, {delay = 400} = {}): {schedule(data): void, flush(): Promise<void>, onStatus(cb: (state: 'saving'|'saved'|'error', err?) => void): void}`.
- `tests/memory-fs.js` exports `memoryFs(initial = {})` returning the FS interface plus `files` (a plain object) and `failNext(op)` to make the next call to `op` reject.

- [ ] **Step 1: Write the failing tests** in `tests/storage.test.js`:
  - `save then load returns the data from main`: `source === 'main'`.
  - `second save keeps the previous copy as bak`: after two saves, `files['library.bak.json']` parses to the first data, and no `library.tmp.json` is left.
  - `load falls back to tmp when main is missing` (crash between the two renames).
  - `load falls back to bak when main is truncated`: main = `'{"items":[{"ti'`, bak valid → `source === 'bak'`.
  - `load returns null when nothing exists`.
  - `save failure leaves the old main intact`: `failNext('write')` → `save` rejects, `load()` still returns the old data.
  - `saver debounces`: three `schedule` calls inside 400 ms → one write of the last data (use `t.mock.timers`).
  - `saver flush writes immediately` and resolves after the write.
  - `overlapping saves end with the latest data`: with a slow fake `write`, `schedule(A)`, flush, `schedule(B)` while A is writing, then `flush()` → final main is B, and writes never overlap (assert a counter of in-flight writes never exceeds 1).
  - `saver reports error then recovers`: failing write emits `'error'`; the next successful save emits `'saved'`.
- [ ] **Step 2:** Run `npm test`. Expected: storage tests FAIL.
- [ ] **Step 3:** Implement. Save order is: write tmp, remove bak, rename main→bak (ignore missing), rename tmp→main. Load tries main, tmp, bak in that order and returns the first that `parse`s. The saver keeps one in-flight save; a schedule during a save marks it dirty and runs once more after.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: safe file store and serialised saver`.

### Task 4: Wire the app to the adapter (browser backend)

**Files:**
- Create: `www/js/platform.js`
- Modify: `www/js/app.js`, `www/index.html`

**Interfaces:**
- Consumes: `createFileStore`, `createSaver` (Task 3), `parse` (Task 2).
- Produces (from `www/js/platform.js`): `initPlatform(): Promise<{native: boolean, store: {load, save}, exportBackup(data): Promise<void>, onPause(cb): void, onBack(cb: () => void): void}>`. In this task only the browser branch exists: `store = createFileStore(idbFs())`, where `idbFs()` implements the FS interface over the existing IndexedDB `kv` store (file name = key). Before first use it migrates the legacy `data` key, or `localStorage['organiser-data-v1']`, into `library.json` if `library.json` is missing. `exportBackup` is today's download, and `onPause` uses `visibilitychange` → hidden.

- [ ] **Step 1:** Delete from `app.js` and `index.html`: `FS`, `PICK`, `fileHandle`, `writeFile`, `loadFromHandle`, `restoreHandle`, the `#openFile`, `#newFile` and `#reconnect` buttons and handlers, `idbSet('handle', …)`.
- [ ] **Step 2:** `changed()` calls `saver.schedule(data)` then `render()`. Startup: `const p = await initPlatform(); const r = await p.store.load();` and use `r.data` if present. `p.onPause(() => saver.flush())`. `#exportBtn` calls `p.exportBackup(data)` with filename `organiser-backup-YYYY-MM-DD.json` (local date).
- [ ] **Step 3:** Status line from `saver.onStatus`: `saved` → dot ok, "All changes saved"; `saving` → leave the current text; `error` → dot warn, "Couldn't save: " + message. If `load` returned `source !== 'main'`, show "Opened from backup copy" once.
- [ ] **Step 4:** First run: when there is no saved data and `items` is empty, the empty state shows the text "Welcome. Bring in your existing notes to get started." and a primary button **Import existing data** that triggers `#importFile`.
- [ ] **Step 5: Verify in the browser preview:** the welcome shows on a fresh profile (clear site data). Import the sample backup with Replace, edit an item, reload: the edit is there and the status says "All changes saved". With only the legacy `data` key in IndexedDB (delete `library.json`, `library.bak.json` and `library.tmp.json`), reload: the data still loads.
- [ ] **Step 6:** Run `npm test`. Expected: all pass.
- [ ] **Step 7: Commit** `feat: auto-save through storage adapter, drop File System Access code`.

### Task 5: Capacitor Android platform

**Files:**
- Create: `capacitor.config.json`, `android/` (generated), `assets/icon.png` (1024×1024)
- Modify: `package.json`, `www/js/platform.js`, `www/js/app.js`, `www/index.html`, `www/css/app.css`, `android/app/src/main/AndroidManifest.xml`

**Interfaces:**
- Consumes: the FS interface (Task 3), the `initPlatform` shape (Task 4).
- Produces: the native branch of `initPlatform()`. It uses `window.Capacitor.Plugins.{Filesystem, Share, App}` (no bundler, so no npm imports in `www/`).

- [ ] **Step 1:** `npm i @capacitor/core @capacitor/android @capacitor/filesystem @capacitor/share @capacitor/app` and `npm i -D @capacitor/cli @capacitor/assets`. `capacitor.config.json`: `{"appId":"nz.ariel.organiser","appName":"Organiser","webDir":"www","plugins":{"SystemBars":{"insetsHandling":"css"}}}`. Run `npx cap add android` (needs no Android SDK locally).
- [ ] **Step 2:** Native FS implementation: `Directory.Data`, `encoding: 'utf8'`. `read` maps "file does not exist" to `null`. `rename` uses `Filesystem.rename` in the same directory.
- [ ] **Step 3:** `exportBackup` on native: `writeFile` the JSON to `Directory.Cache` under the dated filename, then `Share.share({title:'Organiser backup', files:[uri]})`. A user cancelling the share sheet is not an error.
- [ ] **Step 4:** `onPause` on native: `App.addListener('pause', cb)` plus `visibilitychange`. `onBack`: `App.addListener('backButton', …)`. In `app.js`, the back handler closes the last `dialog[open]` in document order (DOM order already puts colour picker after tag manager, and lightbox last); with none open it calls `App.exitApp()` after `await saver.flush()`.
- [ ] **Step 5:** Pictures and import. Next to **Add pictures**, add a **Take photo** button driving a second hidden input `accept="image/*" capture="environment"` that goes through the same `shrink` path. Add `<uses-permission android:name="android.permission.CAMERA"/>` to the manifest. Change `#importFile` `accept` to `.json,application/json,text/plain,application/octet-stream` so Android pickers don't grey out the backup.
- [ ] **Step 6:** Edge-to-edge. Add `viewport-fit=cover` to the viewport meta. Pad `header` top by `var(--safe-area-inset-top, env(safe-area-inset-top, 0px))` and `main` bottom by the matching bottom inset; the lightbox close button and count respect the same insets.
- [ ] **Step 7:** Icon: a 1024×1024 `assets/icon.png`, plain accent-colour (`#1f5f7a`) background with a white serif "O". Run `npx @capacitor/assets generate --android`.
- [ ] **Step 8:** `npx cap sync android`. Expected: "Sync finished", with the plugins `@capacitor/app`, `@capacitor/filesystem` and `@capacitor/share` listed.
- [ ] **Step 9: Browser regression:** the browser branch still works (Task 4 Step 5 checks). Open the colour picker from Manage tags and press Escape: only the picker closes (this is the same "top dialog" logic the back button uses).
- [ ] **Step 10:** Run `npm test`. Expected: all pass.
- [ ] **Step 11: Commit** `feat: Capacitor Android platform with native storage, share export, back button`.

### Task 6: Signed build on GitHub Actions

**Files:**
- Create: `.github/workflows/android.yml`
- Modify: `android/app/build.gradle`

**Interfaces:**
- Consumes: repo secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` (created by Ariel in Task 7).
- Produces: workflow artifact `organiser-apk`, and on tags `v*` a GitHub Release with `organiser-<version>.apk`.

- [ ] **Step 1:** `build.gradle`: a `release` signing config read from env `KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`, applied to `buildTypes.release`. `versionCode` = env `VERSION_CODE` as int (default 1). `versionName` = env `VERSION_NAME` (default `"1.0.0"`).
- [ ] **Step 2:** Workflow on `push` to `main`, tags `v*`, and `workflow_dispatch`, running on `ubuntu-latest`:
  1. checkout
  2. `actions/setup-node@v4` (node 22, npm cache)
  3. `actions/setup-java@v4` (temurin 21, gradle cache)
  4. `npm ci`
  5. `npm test`
  6. `npx cap sync android`
  7. decode `KEYSTORE_BASE64` to `$RUNNER_TEMP/release.jks`
  8. `./gradlew assembleRelease` with `VERSION_CODE=${{ github.run_number }}`, `VERSION_NAME` = the package.json version
  9. rename the APK to `organiser-<version>.apk`
  10. `actions/upload-artifact@v4`
  11. on tags only: `gh release create "$GITHUB_REF_NAME" <apk> --generate-notes` with `GH_TOKEN`, and `permissions: contents: write`

  If the secrets are missing, the job fails with "Signing secrets not set. See docs/android-guide.md". It never falls back to a debug key.
- [ ] **Step 3: Verify locally:** `npx cap sync android` is clean and the YAML is valid (`npx yaml-lint .github/workflows/android.yml` or an equivalent free check). The real run happens in Task 7.
- [ ] **Step 4: Commit** `ci: signed Android release build`.

### Task 7: Ariel's guide, first build, on-device check

**Files:**
- Create: `docs/android-guide.md`, `docs/current.md`

- [ ] **Step 1:** Write `docs/android-guide.md`, plain language, each step with expected output:
  1. Install Temurin JDK 21: `winget install EclipseAdoptium.Temurin.21.JDK`. This is only for `keytool`.
  2. Create the keystore: `keytool -genkeypair -v -keystore organiser-release.jks -alias organiser -keyalg RSA -keysize 2048 -validity 10000`, run **outside** the repo folder. He types the passwords himself. Back up the `.jks` and the passwords somewhere safe that isn't the repo, and say why.
  3. Create the private repo and push: `gh repo create organiser --private --source . --push`.
  4. Set the secrets with `gh secret set KEYSTORE_BASE64` (piping the base64 of the `.jks`, via a PowerShell one-liner), then `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD`, each typed at the prompt.
  5. Watch the build on the Actions tab, then make a release: `git tag v1.0.0` and `git push origin v1.0.0`.
  6. Get the APK onto the phone: from the Releases page while signed in, or via the Dropbox phone-sync folder.
  7. Install: allow unknown apps for the source app, get past the Play Protect and HyperOS security-scan warnings, and expect a one-time camera prompt on the first photo.
  8. First open: Import existing data, then Replace.
  9. Updates: bump `version` in `package.json`, commit, tag, push, then install over the top.
  10. If the keystore is ever lost: what happens, and why to keep the backup.
- [ ] **Step 2:** `docs/current.md`: state, how to run tests and the preview, next step (Windows/Electron round).
- [ ] **Step 3: Commit** `docs: Android install and release guide`.
- [ ] **Step 4: Hand over to Ariel** for guide steps 1 to 5 (keystore, repo, secrets, push, tag). Claude doesn't push. Expected: the Actions run is green and the release has `organiser-1.0.0.apk`.
- [ ] **Step 5: On-device checklist** (Ariel runs, reports back):
  - The app installs; header clear of the status bar; Add item button clear of the nav bar.
  - Import the real `organiser-data (3).json` from Dropbox (the picker doesn't grey it out) with Replace: 92 items, colours intact, 2 pictures visible in the lightbox.
  - Edit an item, then immediately swipe the app away from recents. Reopen: the edit is there.
  - Take a photo (one camera prompt), add a picture from the gallery, save.
  - Back button: closes the lightbox; closes the colour picker but leaves Manage tags open; with nothing open, exits.
  - Export: the share sheet opens; send it to Drive or email and the file arrives.
  - Bump to 1.0.1, tag, install over the top: data still there.
- [ ] **Step 6:** Fix anything the checklist finds (through systematic debugging) before calling it done.
