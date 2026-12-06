# Organiser on Windows

This guide covers releasing the Windows app, installing it, and moving your library between the phone and the PC.

Run every command in **PowerShell**. Each step says what you should see.

---

## 1. Release a new version (APK and installer together)

The version number is in the root `package.json` (`"version": "1.1.0"`). Both the APK and the Windows installer use it.

**1a. Bring the work onto `main`** (only needed when the work was done on a separate branch, such as `feature/windows-app`):

```powershell
cd "<your organiser folder>"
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

Expected: two files, **Android installer** (`Organiser-Android-installer-1.1.0.apk`) and **Windows installer** (`Organiser-Windows-installer-1.1.0.exe`). You can also open it in the browser:

```powershell
gh release view v1.1.0 --web
```

If one job failed, the release still has the other file. Fix the problem, then re-run the failed job from the run's page on GitHub ("Re-run failed jobs"). It adds its file to the same release.

You can also build the installer without tagging. On GitHub, go to **Actions → Build → Run workflow**. The `.exe` then appears under that run's **Artifacts** (zipped), not in Releases.

## 2. Install on Windows

1. Download **Windows installer** (`Organiser-Windows-installer-1.1.0.exe`) from the release page (you need to be signed in to GitHub, because the repo is private).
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

## First open
Three short pages show how to add, organise and share notes (**Prev**, **Next**, **Skip all**). They show once per device; **☰ → Restart tutorial** shows them again.

## Share app link and Clear library
- **☰ → Share app link** copies a short message with the download link; paste it into an email or chat.
- **☰ → Clear library…** removes every note, the notes waiting for review and the tag colours; the library keeps its name. It offers **Export a backup first**. Right after clearing, **Undo** puts everything back. After that, the previous library is still in `library.bak.json` until the next change is saved: copy it somewhere safe and use Import → Replace to bring it back.

## Finding notes and tag colours
- Type two or more words in Filter (for example `front kick`) and the closest matches come first: the exact phrase in a title, then the phrase anywhere, then notes with all the words apart. Notes with only some of the words follow under "Other matches".
- Tags → Manage: tap a colour in the Colours list to change its name or shade (every tag using it changes too), or use Move earlier / Move later to change the order. Tags are listed in colour order. Built-in colours can be changed and moved but not removed.

## 4a. Sharing with someone nearby

Sharing sends notes straight to someone nearby: phone to phone, phone to PC, or PC to PC. Nothing goes through the internet, and everything is encrypted.

1. Both people press **Share** (top right). You need a name first: if you haven't set one, Settings opens.
2. A panel opens showing **You appear as Alex QX4**. The three letters are your code, so two people with the same name can tell each other apart. Read them out if you need to check you've got the right person.
3. Everyone nearby with Share on appears in the list. You don't need to pick anyone to receive: anyone can offer you notes, and you choose. Tap a person only to send to them. You can pick several.
4. Send:
   - **One note:** the arrow next to its pencil.
   - **What's on screen:** narrow the list with tags and Filter (or leave it, for everything), then **Share all N results** in the share panel.
5. The other person sees how many notes are coming, how big they are and how many they already have. They tap **Accept**, **Decline** or **Refuse…**. Refuse turns that person away for a year, a month or an hour: their offers are declined without asking you. Refused people are listed in the share panel with **Undo**.

The share panel sits at the top of the page and scrolls away with the notes. While sharing, the screen has a blue outline, and a small blue arrow under the header takes you back to the panel.

**Invisible.** Tick **Invisible** in the share panel and nobody can find you (anyone already connected loses you too), but you can still see people and send to them. Phone to PC over Bluetooth doesn't work while invisible, because the PC finds the phone through the phone's announcement.
6. A progress bar shows at the bottom on both sides.
7. Press **Stop sharing** when you're done. A transfer that's already running still finishes.

**Links.** Each person shows the ways you can reach them (Nearby, Wi-Fi, Bluetooth). The fastest is used unless you tap another one. The estimate shows how long the whole library would take over the chosen link. Links that can't be used are listed under the people with the reason.

**Updates.** If one of you has a newer version, the older one is told. Phone to phone, the newer phone can send the app itself. Otherwise you get a link to the download page.

### Notes to review

Received notes never go straight into your library. They wait in **☰ → Notes to review** (the number shows how many).

- Notes that are exactly the same as one you have are skipped.
- If the same person sends a note again before you've reviewed it, the new copy replaces the waiting one.
- Open a note to **Approve**, **Edit** or **Delete** it. If it matches one of yours (same title, or it started as your note), you choose **Replace mine** or **Rename**. **View mine** shows your version with text you can copy. You're warned when yours is newer.
- Tap a new tag on a note to rename it, for that note or for all of them.
- Tags you already have keep your colours. New tags take the sender's colours.
- **Approve all** lists every note it will overwrite before it does anything. **Delete all** clears the pile.

**Import / Export** (☰ menu) also work with the review pile: **Import for review** puts a file's notes in the pile instead of your library, and title clashes from a Merge go there too. **Export** lets you build a selection and save just those notes.

**On the PC:**
- The first time you press Share, **Windows Firewall** asks whether Organiser may use the network. Tick **Private networks** and click **Allow**. Without it, phones can't find the PC over Wi-Fi.
- Wi-Fi sharing needs both devices on the same network. Guest networks and some work networks block it.
- Bluetooth works only if the PC has Bluetooth and it's on. The PC looks for phones with Share on every 10 seconds.
- Minimising the app doesn't stop sharing.

## 5. What to back up

- Your library: copy `Documents\Organiser\library.json` (or use Export) somewhere safe now and then. A data folder inside Google Drive or Dropbox does this automatically.
- The Android signing key and its password (see `docs/android-guide.md`). The Windows app has no key to keep.

## 6. Running it from the code (optional, for development)

```powershell
cd "<your organiser folder>\desktop"
npm install
npm start
```

Expected: the first `npm start` downloads Electron (about 100 MB), then the Organiser window opens using your real data folder. `npm run dist` builds the installer into `desktop\dist`.
