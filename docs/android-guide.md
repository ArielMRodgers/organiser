# Getting Organiser onto your phone

This takes you from the code on your PC to the app on your phone. Do steps 1–5 once; after that, updates are just step 9.

Run every command in **PowerShell**. Each step says what you should see.

---

## 1. Install Java (once)

You need Java only for one tool, `keytool`, which makes your signing key.

```powershell
winget install EclipseAdoptium.Temurin.21.JDK
```

Expected: `Successfully installed`. **Close PowerShell and open a new window** so it can find the new tool, then check:

```powershell
keytool -help
```

Expected: a list starting `Key and Certificate Management Tool`.

## 2. Make your signing key (once, and keep it safe)

**Why:** Android only installs an update over the existing app if both are signed with the same key. Lose the key and you can never update the installed app. You'd have to uninstall it, which deletes the notes on the phone (you'd re-import a backup).

Make the key in its own folder, **outside** the project folder, so it can never be uploaded to GitHub:

```powershell
mkdir $HOME\organiser-keys
cd $HOME\organiser-keys
keytool -genkeypair -v -keystore organiser-release.jks -alias organiser -keyalg RSA -keysize 2048 -validity 10000
```

It asks for a password twice. Choose a strong one and write it down. It then asks for your name, organisation and so on. You can press Enter through all of them and type `yes` at the end.

Expected: `[Storing organiser-release.jks]`.

**Back it up now.** Copy `organiser-release.jks` and the password to two safe places, for example a password manager and a USB stick. The password protects the key, so keep the file and the password apart if you can.

## 3. Put the code on GitHub (once)

```powershell
cd "<your organiser folder>"
gh auth status
```

Expected: `Logged in to github.com account ...`. If it says you're not logged in, run `gh auth login` and follow the prompts.

```powershell
gh repo create organiser --private --source . --push
```

Expected: a line `Created repository <you>/organiser on github.com`, then the upload. **Private** means only you can see it.

The upload starts a build straight away, and it **fails** with "Signing secrets not set". That's expected, because the key isn't there yet. Step 4 fixes that.

## 4. Give GitHub the key (once)

GitHub needs the key to sign each build. It's stored as encrypted **secrets**. Nobody can read them back, not even you, and they never appear in the code.

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\organiser-keys\organiser-release.jks")) | gh secret set KEYSTORE_BASE64
gh secret set KEY_ALIAS --body organiser
gh secret set KEYSTORE_PASSWORD
gh secret set KEY_PASSWORD
```

The last two ask you to paste a value. Both get **the same password** from step 2, because keytool uses one password for both.

Expected after each one: `✓ Set Actions secret ... for <you>/organiser`. Check with:

```powershell
gh secret list
```

Expected: four names (KEY_ALIAS, KEY_PASSWORD, KEYSTORE_BASE64, KEYSTORE_PASSWORD).

## 5. Build the first version

Setting secrets doesn't start a build, so start one by hand and watch it:

```powershell
gh workflow run "Android build"
gh run watch
```

Expected: the steps tick off over about 5–10 minutes, ending with `✓ Run Android build ... completed with 'success'`. You can also watch it on github.com, under your repo's **Actions** tab: a yellow dot means it's building, a green tick means it worked, and a red cross means it failed (send me the log).

Then make it an official release with a download page:

```powershell
git tag v1.0.0
git push origin v1.0.0
```

Expected: a second build runs. When it's green, your repo's **Releases** page shows **v1.0.0** with **Android installer** (`Organiser-Android-installer-1.0.0.apk`) attached.

## 6. Get the APK onto the phone

Pick one:

- **From GitHub:** on the phone, open github.com in your browser and sign in (the repo is private). Open your `organiser` repo, then **Releases**, and tap **Android installer**.
- **Through Dropbox:** on the PC, run `gh release download v1.0.0 --dir "<your Dropbox folder>"`. When Dropbox has synced, open the APK from the Dropbox app on the phone.

## 7. Install it

1. Tap the APK. Android says the browser or Dropbox isn't allowed to install apps. Tap **Settings**, turn on **Allow from this source**, then go back. You only do this once per app.
2. Some phones run a **security scan** and show a warning. Google Play Protect may say the app is from an unknown developer. Tap **More details** and **Install anyway** (or your phone's equivalent). These warnings appear because the app isn't from the Play Store, not because anything's wrong with it.
3. **Organiser** appears in your app drawer with a teal icon.

## 8. First open

The app shows **Welcome** and an **Import existing data** button. Tap it, pick your `organiser-data.json` (from Dropbox or Downloads), and choose **Replace**.

From now on every change saves by itself. The light at the top left stays green while everything is saved. If a save ever fails, the app gets a red border and says **Changes not saved** at the top (tap it for the reason).

The first time you tap **Take photo**, Android asks for camera permission, once.

## 9. Updating later

When there's a new version (I'll usually do the first two lines with you):

```powershell
npm version patch --no-git-tag-version
git commit -am "Release 1.0.1"
git tag v1.0.1
git push origin main v1.0.1
```

Expected: the build runs, and the Releases page gets a new **Android installer**. Download it the same way as step 6 and tap **Install**. It installs over the old version, and your notes stay.

## First open
Three short pages show how to add, organise and share notes (**Prev**, **Next**, **Skip all**). They show once per device; **☰ → Restart tutorial** shows them again.

## Share app link and Clear library
- **☰ → Share app link** opens the phone's share sheet (email, Messages, WhatsApp...) with a short message and the download link.
- **☰ → Clear library…** removes every note, the notes waiting for review and the tag colours; the library keeps its name. It offers **Export a backup first**. Right after clearing, **Undo** puts everything back. After that, the previous library is still in `library.bak.json` until the next change is saved: copy it somewhere safe and use Import → Replace to bring it back.

## Finding notes and tag colours
- Type two or more words in Filter (for example `front kick`) and the closest matches come first: the exact phrase in a title, then the phrase anywhere, then notes with all the words apart. Notes with only some of the words follow under "Other matches".
- Tags → Manage: tap a colour in the Colours list to change its name or shade (every tag using it changes too), or use Move earlier / Move later to change the order. Tags are listed in colour order. Built-in colours can be changed and moved but not removed.

## Sharing with someone nearby

Sharing sends notes straight to someone nearby: phone to phone, phone to PC, or PC to PC. Nothing goes through the internet, and everything is encrypted.

1. Both people press **Share** (top right). You need a name first: if you haven't set one, Settings opens.
2. A panel opens showing **You appear as Alex QX4**. The three letters are your code, so two people with the same name can tell each other apart. Read them out if you need to check you've got the right person.
3. Everyone nearby with Share on appears in the list. You don't need to pick anyone to receive: anyone can offer you notes, and you choose. Tap a person only to send to them. You can pick several.
4. Send:
   - **One note:** the arrow next to its pencil.
   - **What's on screen:** narrow the list with tags and Filter (or leave it, for everything), then **Share all N results** in the share panel.
5. The other person sees how many notes are coming, how big they are and how many they already have. They tap **Accept**, **Decline** or **Refuse…**. Refuse turns that person away for a year, a month or an hour: their offers are declined without asking you. Refused people are listed in the share panel with **Undo**.

The share panel sits at the top of the page and scrolls away with the notes. While sharing, the screen has a blue outline, and a small blue arrow under the header takes you back to the panel.

**Permissions.** The first Share asks for Nearby devices and location. Pick **Precise**: Nearby needs precise location to search for other phones (Android 15 included). The app never reads where you are. If you picked Approximate, the share panel tells you where to switch it: Settings → Apps → Organiser → Location → Use precise location.

**Invisible.** Tick **Invisible** in the share panel and nobody can find you (anyone already connected loses you too), but you can still see people and send to them. Phone to PC over Bluetooth doesn't work while invisible, because the PC finds the phone through the phone's announcement.
6. A progress bar shows at the bottom on both sides.
7. Press **Stop sharing** when you're done. A transfer that's already running still finishes.

**Links.** Each person shows the ways you can reach them (Nearby, Wi-Fi, Bluetooth). The fastest is used unless you tap another one. The estimate shows how long the whole library would take over the chosen link. Links that can't be used are listed under the people with the reason.

**Updates.** If one of you has a newer version, the older one is told. Phone to phone, the newer phone can send the app itself. Otherwise you get a link to the download page.

## Notes to review

Received notes never go straight into your library. They wait in **☰ → Notes to review** (the number shows how many).

- Notes that are exactly the same as one you have are skipped.
- If the same person sends a note again before you've reviewed it, the new copy replaces the waiting one.
- Open a note to **Approve**, **Edit** or **Delete** it. If it matches one of yours (same title, or it started as your note), you choose **Replace mine** or **Rename**. **View mine** shows your version with text you can copy. You're warned when yours is newer.
- Tap a new tag on a note to rename it, for that note or for all of them.
- Tags you already have keep your colours. New tags take the sender's colours.
- **Approve all** lists every note it will overwrite before it does anything. **Delete all** clears the pile.

**Import / Export** (☰ menu) also work with the review pile: **Import for review** puts a file's notes in the pile instead of your library, and title clashes from a Merge go there too. **Export** lets you build a selection and save just those notes.

**On the phone:**
- The first time, Android asks for **Nearby devices** (and on Android 17, **Local network**) and notifications. If you refuse one, sharing still works over the links that are left, and the panel says why the others are missing.
- If Bluetooth or Wi-Fi is off, the app asks you to turn it on. Nearby won't do it by itself.
- Leaving the app stops sharing, but a transfer that's already running carries on with a notification until it's done.
- Phone to phone uses Nearby (needs Google Play services). To a PC it uses Wi-Fi when you're both on the same network, otherwise Bluetooth (the PC connects to the phone).

## Backups

Tap **Export** in the app and the Android share sheet opens. Send the file to Drive, email or Dropbox. It's the same format as before, so any backup can be imported again with **Import**.

## If something goes wrong

- **"App not installed" when updating:** the new APK was signed with a different key. Check the secrets (step 4) are still the original key. Don't uninstall the app until you've exported a backup.
- **Build fails with "Signing secrets not set":** step 4 is missing a secret. Run `gh secret list`.
- **Lost the key:** export a backup from the app, make a new key (step 2), update the secrets (step 4), uninstall the old app, install the new one, and import the backup.
