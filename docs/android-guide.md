# Getting Organiser onto your phone

This takes you from the code on your PC to the app on your Redmi Note 14. Do steps 1–5 once; after that, updates are just step 9.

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
cd "D:\Personal stuff 2\Claude Projects\organiser"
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

Expected: a second build runs. When it's green, your repo's **Releases** page shows **v1.0.0** with `organiser-1.0.0.apk` attached.

## 6. Get the APK onto the phone

Pick one:

- **From GitHub:** on the phone, open github.com in your browser and sign in (the repo is private). Open your `organiser` repo, then **Releases**, and tap `organiser-1.0.0.apk`.
- **Through Dropbox:** on the PC, run `gh release download v1.0.0 --dir "T:\TV Dropbox\Storage 3\Ariels Phone Sync"`. When Dropbox has synced, open the APK from the Dropbox app on the phone.

## 7. Install it

1. Tap the APK. Android says the browser or Dropbox isn't allowed to install apps. Tap **Settings**, turn on **Allow from this source**, then go back. You only do this once per app.
2. HyperOS may run a **security scan** and show a warning. Google Play Protect may say the app is from an unknown developer. Tap **More details** and **Install anyway** (or the HyperOS equivalent). These warnings appear because the app isn't from the Play Store, not because anything's wrong with it.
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

Expected: the build runs, and the Releases page gets `organiser-1.0.1.apk`. Download it the same way as step 6 and tap **Install**. It installs over the old version, and your notes stay.

## Backups

Tap **Export** in the app and the Android share sheet opens. Send the file to Drive, email or Dropbox. It's the same format as before, so any backup can be imported again with **Import**.

## If something goes wrong

- **"App not installed" when updating:** the new APK was signed with a different key. Check the secrets (step 4) are still the original key. Don't uninstall the app until you've exported a backup.
- **Build fails with "Signing secrets not set":** step 4 is missing a secret. Run `gh secret list`.
- **Lost the key:** export a backup from the app, make a new key (step 2), update the secrets (step 4), uninstall the old app, install the new one, and import the backup.
