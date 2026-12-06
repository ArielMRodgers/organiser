# Organiser Windows App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows installer for the Organiser, built from the same `www/` code with Electron, that auto-saves to a folder the owner chooses and swaps JSON backups with the phone.

**Architecture:** A self-contained `desktop/` package (Electron + electron-builder) copies `www/` in at build time and serves it over an `app://` protocol. A sandboxed preload exposes a narrow bridge, and `initPlatform()` gains a desktop branch that feeds the bridge's five file operations into the existing `createFileStore()`. GitHub Actions builds the NSIS installer on a Windows runner for `v*` tags, and each platform job uploads its own file to the same Release.

**Tech Stack:** Electron 45, electron-builder 26 (NSIS), plain ES modules, Node built-in test runner, GitHub Actions (checkout v7, setup-node v7, setup-java v6, upload-artifact v7).

**Spec:** `docs/superpowers/specs/2026-12-04-organiser-windows-design.md`

## Global Constraints

- Data format unchanged: `{app:'organiser', version:1, title, items[], colors[], tagColors{}}`. Files `library.json`, `library.tmp.json`, `library.bak.json`.
- The Android build must keep working and keep its triggers (push to `main`, `v*` tags, manual).
- Electron security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. The bridge accepts only the three library file names.
- The data folder setting lives in `app.getPath('userData')/settings.json`, never in the install folder. Default data folder `app.getPath('documents')/Organiser`.
- Never start an empty library over a missing data folder without asking.
- Windows app: `appId` `nz.ariel.organiser`, product name `Organiser`, installer `Organiser-Setup-<version>.exe`, per-user NSIS wizard, Start menu and desktop shortcuts, no publishing from electron-builder.
- Version comes from the root `package.json` (APK and `.exe` share it).
- Free tools only. No bundler. No comments explaining what code does; only non-obvious why.
- The owner runs every push and tag themselves. Claude never pushes.

## Review Focus

1. **Window closed within 400 ms of an edit**: the edit is on disk after close. Pinned by the flush-result tests (Task 1) and the manual close check (Task 4 Step 6).
2. **Cloud-sync client briefly locks `library.json`** (OneDrive/Google Drive/Dropbox): the save succeeds after retries, or reports an error and keeps the data dirty. Pinned by the retry tests in Task 3.
3. **Data folder missing at startup** (cloud folder not mounted yet, folder deleted): the app asks; it never creates a fresh empty library there. Pinned by the `resolveDataDir` tests in Task 3.
4. **Changing to a folder that already holds a library**: the app switches to it and never overwrites it with the current one. Pinned by the `prepareFolderSwitch` tests in Task 3.
5. **A page script asking for a file outside the whitelist** (`../settings.json`, `C:\…`): rejected in the main process. Pinned by the whitelist tests in Task 3.

---

### Task 1: Saver flush reports its result

**Files:**
- Modify: `www/js/storage.js` (`createSaver`)
- Test: `tests/storage.test.js`

**Interfaces:**
- Produces: `saver.flush(): Promise<{ok: true} | {ok: false, error: string}>`. `ok` is true when nothing is left unsaved. Existing callers that ignore the result keep working.

- [ ] **Step 1: Write the failing tests** in `tests/storage.test.js`:

```js
test('flush resolves ok after a successful save', async () => {
  const saver = createSaver(createFileStore(memoryFs()), { delay: 1000 });
  saver.schedule({ title: 'A', items: [] });
  assert.deepEqual(await saver.flush(), { ok: true });
});

test('flush resolves with the error when the save fails, and data stays dirty', async () => {
  const fs = memoryFs();
  const saver = createSaver(createFileStore(fs), { delay: 1000 });
  fs.failNext('write');
  saver.schedule({ title: 'A', items: [] });
  assert.deepEqual(await saver.flush(), { ok: false, error: 'write failed' });
  assert.deepEqual(await saver.flush(), { ok: true });
  assert.equal(JSON.parse(fs.files['library.json']).title, 'A');
});

test('flush with nothing pending resolves ok', async () => {
  const saver = createSaver(createFileStore(memoryFs()));
  assert.deepEqual(await saver.flush(), { ok: true });
});
```

- [ ] **Step 2: Run** `npm test`. Expected: the three new tests FAIL (flush resolves `undefined`).
- [ ] **Step 3: Implement.** `run()` remembers the last error message and returns `{ok: !dirty}` plus `error` when dirty. `flush()` returns that.
- [ ] **Step 4: Run** `npm test`. Expected: all tests pass.
- [ ] **Step 5: Commit** `feat: saver flush reports whether everything was saved`.

---

### Task 2: In-app text dialog replaces `prompt()`

**Files:**
- Modify: `www/index.html` (add `<dialog id="textDlg">` with a label `#textLabel`, an `<input id="textInput">`, buttons `#textOk` and `#textCancel`, in a `<form method="dialog">` so Enter means OK)
- Modify: `www/js/app.js` (the tag-rename handler at about line 381 and the `#title` handler at about line 464)
- Modify: `www/css/app.css` only if the dialog needs styling beyond the existing dialog styles

**Interfaces:**
- Produces: `askText(label: string, value: string): Promise<string | null>` in `app.js`. It resolves the trimmed text on OK, and `null` on Cancel, Escape or the back button (which closes the top dialog).

- [ ] **Step 1: Implement `askText`** and switch both call sites to `await askText(...)`. Behaviour is unchanged: empty text or `null` changes nothing.
- [ ] **Step 2: Browser check.** Start the `organiser` preview (port 5190). Rename a tag with OK: the tag changes. Rename with Cancel, and again with Escape: no change. Rename the organiser title with Enter: the title changes. No errors in the console.
- [ ] **Step 3: Run** `npm test`. Expected: all pass.
- [ ] **Step 4: Commit** `feat: in-app text dialog instead of prompt()`.

---

### Task 3: Desktop file operations and folder rules (pure Node, tested)

**Files:**
- Create: `desktop/files.js` (ES module, only `node:fs/promises` and `node:path`)
- Test: `tests/desktop-files.test.js` (runs under the root `npm test`; uses a fresh `fs.mkdtemp` folder per test)

**Interfaces:**
- Produces:
  - `LIBRARY_FILES = ['library.json', 'library.tmp.json', 'library.bak.json']`
  - `createFolderFs(dir: string, {ops = fsPromises, tries = 6, delayMs = 150} = {})` returns `{list(): Promise<string[]>, read(name): Promise<string>, write(name, text): Promise<void>, rename(from, to): Promise<void>, remove(name): Promise<void>}`. Any name not in `LIBRARY_FILES` rejects with `Error('Not a library file: ' + name)`. `list()` returns only library names present. `write` opens, writes UTF-8, `sync()`s and closes. `rename`, `remove` and `write` retry on `EBUSY`, `EPERM` and `EACCES` up to `tries` times, `delayMs` apart, then reject with the last error. `ops` is injectable so tests can simulate locks.
  - `resolveDataDir(saved: string | undefined, defaultDir: string, exists: (p) => Promise<boolean>)` returns `Promise<{dir: string, create: boolean} | {missing: string}>`. With no saved setting it returns `{dir: defaultDir, create: true}`. A saved folder that exists returns `{dir: saved, create: false}`. A saved folder that doesn't exist returns `{missing: saved}`.
  - `prepareFolderSwitch(fromDir: string, toDir: string)` returns `Promise<'switch' | 'copied'>`. If `toDir` has any library file, it touches nothing and returns `'switch'`. Otherwise it copies every library file present in `fromDir` into `toDir` and returns `'copied'`.

- [ ] **Step 1: Write the failing tests**:
  - `write then read round-trips UTF-8 text` (include `'Kūng Fu ✓'`)
  - `list returns only library files` (folder also holds `notes.txt` and `settings.json`; expect only the library names)
  - `rejects names outside the whitelist`: `read('../settings.json')`, `write('C:\\x.json', '')` and `remove('notes.txt')` each reject with `/Not a library file/`
  - `rename retries while the file is busy`: inject `ops` whose `rename` throws `{code:'EBUSY'}` twice then delegates; with `delayMs: 1` it resolves and the file is renamed
  - `rename gives up after tries and rejects with the last error`: always `EBUSY`, `tries: 3`, so it rejects with `code === 'EBUSY'` after exactly 3 calls
  - `non-lock errors are not retried`: `ENOENT` rejects after exactly 1 call
  - `resolveDataDir with no setting uses the default and creates it`
  - `resolveDataDir with a missing saved folder reports it and does not fall back`: expect `{missing: saved}`
  - `prepareFolderSwitch copies into an empty folder`: expect `'copied'`, and `library.json` in `toDir` equals the source
  - `prepareFolderSwitch never overwrites an existing library`: `toDir` has `library.bak.json` only, so expect `'switch'` and `toDir` unchanged
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL (module missing).
- [ ] **Step 3: Implement `desktop/files.js`** to the interfaces above.
- [ ] **Step 4: Run** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: desktop file operations with whitelist, lock retries and folder rules`.

---

### Task 4: Electron app and desktop platform branch

**Files:**
- Create: `desktop/package.json` (`"type": "module"`, `"main": "main.js"`, `"version": "0.0.0"`; scripts `start`: `node build.js --copy-only && electron .`, `dist`: `node build.js`; devDependencies `electron@^45.6.1` and `electron-builder@^26.18.0`; electron-builder config under `"build"`, as in Global Constraints, with `files: ["main.js", "preload.cjs", "files.js", "www/**/*"]`, `directories.output: "dist"`, `win.target: "nsis"`, `win.icon: "build/icon.png"`, `nsis: {oneClick: false, perMachine: false, createDesktopShortcut: true, createStartMenuShortcut: true}`, `publish: null`, `artifactName: "Organiser-Setup-${version}.${ext}"`)
- Create: `desktop/build.js`. It copies `../www` to `desktop/www` (clean first) and `../assets/icon-only.png` to `desktop/build/icon.png`. Unless `--copy-only` is passed, it then runs electron-builder's JS API `build({targets: Platform.WINDOWS.createTarget(), config: {extraMetadata: {version: <root package.json version>}}})`.
- Create: `desktop/main.js`, `desktop/preload.cjs` (sandboxed preloads must be CommonJS)
- Create: `desktop/.gitignore` (`node_modules/`, `www/`, `build/`, `dist/`)
- Modify: `www/js/platform.js` (desktop branch, checked first in `initPlatform()`)
- Modify: `www/js/app.js` (hide `#takePhoto` when `platform.desktop`; `onPause` callback returns `saver.flush()`)

**Interfaces:**
- Consumes: `createFolderFs`, `resolveDataDir`, `prepareFolderSwitch`, `LIBRARY_FILES` (Task 3); `saver.flush()` result (Task 1).
- Produces, in the preload, `window.organiserDesktop = {list(), read(name), write(name, text), rename(from, to), remove(name), exportBackup(text, defaultName): Promise<boolean>, onFlushRequest(handler: () => Promise<{ok, error?}>), exit()}` over `ipcRenderer.invoke` (one channel per operation, prefixed `fs:`, plus `export`, `exit`). The flush request goes main → page on `flush-request`, with the reply on `flush-done`.
- Produces, in the page, `desktopPlatform(bridge)`, which returns the usual platform object plus `desktop: true` and `native: true`. Its `exportBackup(data)` calls `bridge.exportBackup(JSON.stringify(data, null, 2), backupName())`. `onPause(cb)` registers on `visibilitychange` (hidden) and as the flush handler. `onBack` is a no-op and `exit()` calls `bridge.exit()`.

Main-process behaviour (the decisions; implement in `main.js`):
- `app.requestSingleInstanceLock()`. A second instance focuses the existing window.
- `protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true, supportFetchAPI: true}}])` before ready. `protocol.handle('app', …)` serves files from `path.join(__dirname, 'www')`, and rejects any resolved path outside that folder with 404. The window loads `app://organiser/index.html`.
- Block `will-navigate` to anything not `app://` and deny `setWindowOpenHandler`.
- At startup, `resolveDataDir(settings.dataDir, path.join(app.getPath('documents'), 'Organiser'), exists)`:
  - `create`: `mkdir` (recursive), then save the setting.
  - `missing`: show a message box "Your Organiser data folder can't be found: <path>" with buttons **Try again**, **Choose folder…** and **Quit**. Loop until it resolves or the user quits.
- Menu: **File → Change data folder…**, **File → Show data folder** (`shell.openPath`), separator, **Quit**. Add the standard `editMenu` and `viewMenu` roles (the view roles give reload and devtools for debugging).
- Change data folder: `showOpenDialog({properties: ['openDirectory', 'createDirectory']})`. If the chosen folder is the same, do nothing. Otherwise request a flush. If the flush fails, show the error and stop. Then run `prepareFolderSwitch`, save the setting, `webContents.reload()`, and show a message box saying the library is now in <path>, and whether it was copied or opened.
- Close: on `close`, unless the window is already allowed to close, `preventDefault`, send `flush-request`, and wait for `flush-done` up to 5 s. If the result is `{ok: true}`, allow the close and close. Otherwise show "Couldn't save your last change: <error or 'timed out'>" with **Try again** (repeat) and **Close anyway**.
- `query-session-end` / `session-end` (Windows shutdown): send `flush-request` and allow the close without a dialog.
- `export`: `showSaveDialog({defaultPath: path.join(app.getPath('documents'), defaultName), filters: [{name: 'JSON', extensions: ['json']}]})`. On cancel, return `false`. Otherwise write the file and return `true`.

- [ ] **Step 1: Install.** Run `npm install --save-dev electron@^45.6.1 electron-builder@^26.18.0` in `desktop/`. Expected: `desktop/package-lock.json` is created, with no errors.
- [ ] **Step 2: Implement** `build.js`, `main.js`, `preload.cjs`, the platform branch and the `app.js` changes.
- [ ] **Step 3: Run** `npm test` at the root. Expected: all pass. The browser preview still loads (IndexedDB branch) with no console errors.
- [ ] **Step 4: Run** `npm start` in `desktop/`. Expected: the Organiser window opens, `Documents\Organiser` exists, the status line reads "Nothing saved yet", and the welcome screen shows. Take photo is hidden.
- [ ] **Step 5: Check saving.** Add an item. Expected: `library.json` appears in `Documents\Organiser` within about 1 s, and a second edit creates `library.bak.json`.
- [ ] **Step 6: Check close.** Edit, then close the window immediately. Reopen with `npm start`. Expected: the edit is there.
- [ ] **Step 7: Check export and import.** Export: the save dialog opens in Documents, and the written file parses and has the same item count. Import that file with Replace: the item count is unchanged.
- [ ] **Step 8: Check folder change.** Change to an empty scratch folder: the files are copied and the app works. Change back: the app opens the original folder unchanged.
- [ ] **Step 9: Run** `npm run dist` in `desktop/`. Expected: `desktop/dist/Organiser-Setup-<root version>.exe` exists.
- [ ] **Step 10: Commit** `feat: Electron desktop app with folder storage, save dialog export and safe close`. Commit `desktop/package-lock.json`, never `desktop/www`.

---

### Task 5: GitHub Actions builds the installer and shares one Release

**Files:**
- Modify: `.github/workflows/android.yml` (rename the workflow to `Build`; keep the file name so Actions history stays together)

**Interfaces:**
- Produces: the jobs `android` (existing steps) and `windows`. Each job publishes its own file to the Release for the tag.

- [ ] **Step 1: Bump the actions.** `actions/checkout@v7`, `actions/setup-node@v7`, `actions/setup-java@v6`, `actions/upload-artifact@v7`. Check each one's README for breaking input changes against the inputs used here (`node-version`, `cache`, `distribution`, `java-version`, `name`, `path`).
- [ ] **Step 2: Add the `windows` job.** It runs on `windows-latest`, with `if: startsWith(github.ref, 'refs/tags/v') || github.event_name == 'workflow_dispatch'`. Steps: checkout, then setup-node 24 with `cache: npm` and `cache-dependency-path: desktop/package-lock.json`, then `npm ci` in `desktop`, then `npm run dist` in `desktop`. Then upload `desktop/dist/*.exe` as the `organiser-windows` artifact, then the release step.
- [ ] **Step 3: Shared release step** (both jobs, `shell: bash`, only on tags, `GH_TOKEN: ${{ github.token }}`). `$FILES` is `out/*.apk` in the `android` job and `desktop/dist/*.exe` in the `windows` job:

```bash
gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1 \
  || gh release create "$GITHUB_REF_NAME" --generate-notes \
  || gh release view "$GITHUB_REF_NAME" >/dev/null
gh release upload "$GITHUB_REF_NAME" $FILES --clobber
```

  The third line covers the other job creating the Release between our `view` and our `create`.
- [ ] **Step 4: Validate.** Run `npx --yes @action-validator/cli .github/workflows/android.yml`, or if it isn't available, parse the file with `node -e` and check that both jobs and their `if` conditions are present. Expected: no errors.
- [ ] **Step 5: Commit** `ci: Windows installer job, one Release for both platforms, current action versions`.

---

### Task 6: Guide, version, current state

**Files:**
- Create: `docs/windows-guide.md`
- Modify: `package.json` (`"version": "1.1.0"`), `docs/current.md`, `.claude/launch.json` (no change unless useful)

- [ ] **Step 1: Write `docs/windows-guide.md`** with plain steps and expected results:
  - pushing and tagging `v1.1.0`, and what each git command does
  - where the Release is and that it holds both files
  - SmartScreen: **More info → Run anyway**
  - installing and updating over the top
  - where the data lives, and how to change or show the folder
  - moving data between phone and PC: Export, then Import → **Replace** (not Merge until sync exists, because deleted notes would come back)
  - what to back up
  - running it locally (optional): `cd desktop`, `npm install`, `npm start`
- [ ] **Step 2: Update `docs/current.md`**: the Windows app state, the key files and the next step (sync design round). Remove the deprecated-actions item from the known issues.
- [ ] **Step 3: Run** `npm test`. Expected: all pass.
- [ ] **Step 4: Commit** `docs: Windows guide, v1.1.0, current state`.

---

### Task 7: Release and on-PC check (the owner runs, Claude guides)

- [ ] **Step 1:** The owner pushes `main`. Expected: the Android job is green, and the Windows job does not run.
- [ ] **Step 2:** The owner tags and pushes `v1.1.0`. Expected: both jobs are green, and the Release `v1.1.0` holds `organiser-1.1.0.apk` and `Organiser-Setup-1.1.0.exe`.
- [ ] **Step 3:** On Windows 11, the owner works through the spec's manual list (Testing, items 1–7), using a fresh export from the phone.
- [ ] **Step 4:** On the phone, the owner installs the 1.1.0 APK over the top: the data is kept, and renaming a tag uses the new dialog.
