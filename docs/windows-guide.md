# Organiser on Windows

This guide covers releasing the Windows app, installing it, and moving your library between the phone and the PC.

Run every command in **PowerShell**. Each step says what you should see.

---

## 1. Release a new version (APK and installer together)

The version number is in the root `package.json` (`"version": "1.1.0"`). Both the APK and the Windows installer use it.

**1a. Bring the work onto `main`** (only needed when the work was done on a separate branch, such as `feature/windows-app`):

```powershell
cd "D:\Personal stuff 2\Claude Projects\organiser"
git merge feature/windows-app
```

Expected: `Fast-forward` and a list of changed files. "Merge" means taking the commits from that branch onto `main`. "Fast-forward" means `main` simply moves ahead to include them, with no conflicts.

**1b. Upload `main` to GitHub:**

```powershell
git push
```

Expected: lines ending `main -> main`. GitHub then builds the APK (the **Android** job). The Windows job is skipped on ordinary pushes to save your free build minutes.

**1c. Tag the release:**

```powershell
git tag v1.1.0
git push origin v1.1.0
```

Expected: `* [new tag] v1.1.0 -> v1.1.0`. A **tag** is a permanent label on this exact version of the code. Pushing a tag that starts with `v` tells GitHub to build both the APK and the Windows installer.

**1d. Watch it build:**

```powershell
gh run watch
```

Expected: two jobs, **android** and **windows**, both ending with a green tick. The Windows job takes about 5–10 minutes.

**1e. Check the release:**

```powershell
gh release view v1.1.0
```

Expected: two files, `organiser-1.1.0.apk` and `Organiser-Setup-1.1.0.exe`. You can also open it in the browser:

```powershell
gh release view v1.1.0 --web
```

If one job failed, the release still has the other file. Fix the problem, then re-run the failed job from the run's page on GitHub ("Re-run failed jobs"). It adds its file to the same release.

You can also build the installer without tagging. On GitHub, go to **Actions → Build → Run workflow**. The `.exe` then appears under that run's **Artifacts** (zipped), not in Releases.

## 2. Install on Windows

1. Download `Organiser-Setup-1.1.0.exe` from the release page (you need to be signed in to GitHub, because the repo is private).
2. Run it. Windows shows **"Windows protected your PC"**. This is because the installer isn't code-signed, which costs money every year. Click **More info**, then **Run anyway**.
3. Click through the setup wizard. It installs for your user only, so no admin password is needed, and it adds Start menu and desktop shortcuts.

Expected: Organiser opens with a welcome screen and **Import existing data**.

**Updating:** run the newer installer the same way. It installs over the top, and your library stays where it is.

**Uninstalling** removes the app only. It never touches your data folder.

## 3. Where your library lives

- By default: `Documents\Organiser`, holding `library.json` and a spare copy, `library.bak.json`. (If Windows put your Documents inside OneDrive, this folder is inside OneDrive too.)
- **File → Show data folder** opens it in Explorer.
- **File → Change data folder…** moves to another folder, for example inside Google Drive or Dropbox for a cloud copy:
  - If the new folder is **empty**, your library is copied there. The old folder keeps a spare copy.
  - If the new folder **already has a library**, the app opens that one and leaves it unchanged.
- If the folder can't be found when the app starts (a cloud drive not ready yet, say), the app asks you to **Try again**, **Choose folder…** or **Quit**. It never starts an empty library in its place.

Every change saves by itself within about half a second, and again when you close the window. If a save fails (for example, a sync program has the file locked), closing the window warns you first and offers **Try again** or **Close anyway**.

## 4. Moving your library between phone and PC

Until sync exists, **edit on one device at a time**, and move the library across like this:

1. On the device you last edited: **Export**.
   - Phone: the share sheet opens. Send the file to Drive, email or Dropbox.
   - PC: a Save dialog opens in Documents.
2. Get the file onto the other device.
3. On the other device: **Import**, pick the file, then choose **Replace everything**.

**Why Replace, not Merge:** Merge doesn't know about deletions. A note you deleted on one device would come back from the other device's copy. Merge is safe only for adding notes from a file you know is newer in every way. The sync round will fix this properly.

## 5. What to back up

- Your library: copy `Documents\Organiser\library.json` (or use Export) somewhere safe now and then. A data folder inside Google Drive or Dropbox does this automatically.
- The Android signing key and its password (see `docs/android-guide.md`). The Windows app has no key to keep.

## 6. Running it from the code (optional, for development)

```powershell
cd "D:\Personal stuff 2\Claude Projects\organiser\desktop"
npm install
npm start
```

Expected: the first `npm start` downloads Electron (about 100 MB), then the Organiser window opens using your real data folder. `npm run dist` builds the installer into `desktop\dist`.
