# Organiser: current state

**Updated:** 2026-12-06 (v2.3.1 committed on main)

## What it is
A tag-based notes organiser (first use: Kung Fu syllabus): an Android app (Capacitor 9) and a Windows app (Electron 45), both from the same plain HTML/CSS/JS in `www/`, no bundler.

## State
- **v1.0.0 released and installed** on the test phone (Android 15). The on-device checklist passed (2026-12-04): insets, import of 92 items, save-on-swipe-away, camera, gallery, back button, share export.
- Auto-save to app-private storage (`library.json`, plus tmp/bak copies). The APK is signed with the owner's own keystore (they hold the backup; the secrets are in the repo).
- Repo: github.com/ArielMRodgers/organiser (private). GitHub Actions builds the APK on every push and on `v*` tags; on `v*` tags (or a manual run) it also builds the Windows installer. Both files go into one Release.
- **Windows app (merged into main 2026-12-05; first release will be v1.2.0):** `desktop/` (own `package.json`; copies `www/` in at build time). Library in `Documents\Organiser` by default, changeable from File → Change data folder…; same tmp/bak safe write, with retries when a sync client locks a file. Export is a Save dialog. Verified locally (auto-save, save on close, import, text dialog, missing-folder prompt, packaged build). Not yet checked by hand: the Export Save dialog, Change data folder, the close-failure dialog.
- **v1.2.0 released 2026-12-06** (APK + Windows installer, not yet checked on the devices): tags as a thin row under the title, a pencil edit button, readable note text, a "Last edited by <name> · dd/mm/yyyy" line, a ☰ menu with Settings → Your name (a device setting in localStorage; the first save fills the name into notes without one, leaving dates alone), and a full-screen Read view (paragraph stepping, pictures, keeps the screen awake through `@capacitor-community/keep-awake` on Android and `navigator.wakeLock` elsewhere). Items gain an optional `editedBy` field.
- `prompt()` was replaced by an in-app text dialog on all platforms (Electron has no `prompt()`); Android gets it with the next APK.
- Interim rule until sync: edit on one device at a time; move data with Export, then Import → Replace (Merge would bring deleted notes back).

- **v1.3.0 (on main, not yet released):** decluttered header. Row 1: library name, then save light and ☰ at the far right. Row 2: a "Filter" box with a Tags button at its right (phone only). On the phone, Tags opens a full-screen tags page with a big ✓ at the bottom centre (back also closes it); on wide screens the tags stay as a side panel. The card edit pencil is now title-sized with no box (the tap area is still finger-sized). ☰ → Colours opens a small strip docked at the bottom (non-modal, so the app is a live preview behind it): pick Background, Cards, Text or Accent from 16 presets or Custom R/G/B sliders; the rest (faint text, lines, chips, button text) is mixed from those four (`www/js/theme.js`). Saved per device in localStorage `organiser-theme`, used day and night; Reset returns to automatic light/dark. Warns when text contrast drops below 4.5:1. The ☰ menu holds Settings, Import, Export and Sort. "All changes saved" text gone (the light's tooltip says it). A failed save (or an unreadable library) gives the whole app a red border and a "Changes not saved" bar at the top; tapping it shows the reason; it clears on the next successful save. Add item is a round + button bottom right. The item count shows only while searching or filtering; the note count and picture size moved into Settings.

- **v2.0.0 (branch `feature/local-sharing`, not merged or released):** local sharing. Share (header) shows "You appear as Name ABC" and the people nearby; pick people, then send one note (arrow by the pencil), by tags, or everything. The receiver accepts or declines (count, size, how many are identical); progress bars at the bottom on both sides. Links: phone to phone Nearby Connections; anything with a PC uses Wi-Fi (mDNS + TCP, `desktop/lan.js` and `LanLink.java`) or Bluetooth (phone is the GATT peripheral, PC the Web Bluetooth central). Encrypted end to end (ECDH P-256, AES-GCM, `www/js/share/`). Received notes go to **Notes to review** (same library, `review` flag): approve, edit, delete, replace mine / rename, approve all with an overwrite list. Titles are unique (case-insensitive). Import / Export menu: import into library (Replace/Merge, clashes to review), import for review, export a selection. Android plugin `LocalShare` in `android/app/src/main/java/nz/ariel/organiser/share/`; background transfers keep a notification via `ShareService`. Spec: `docs/superpowers/specs/2026-12-06-local-sharing-design.md`; plan: `docs/superpowers/plans/2026-12-06-local-sharing.md`.

- **v2.0.0 released 2026-12-06** (merged, tagged, CI built both files). The Windows installer crashed on start (`lan.js` missing from the packed files in `desktop/build.js`); fixed in v2.1.0.
- **v2.1.0 (committed on main, not pushed or tagged):**
  - The header (name, Filter, Tags) stays at the top while the notes scroll; the PC tags panel sits below it (`--headh`, measured live).
  - A black strip behind the phone's navigation buttons (main view, Read, review, lightbox, Colours strip); nav icons forced light in `MainActivity.java`.
  - Filter with 2+ words ranks results (`www/js/search.js`): phrase in title, phrase anywhere, all words, then "Other matches" (some words, more first). The chosen sort applies within each group.
  - Built-in White is now Off-white `#f2efe8`; saved pure-white built-ins migrate.
  - Manage tags: tap a colour to change it (name, shade) or move it earlier/later; order sets tag order.
  - Checked: tests 130/130, browser preview at phone size, Android build + lintVitalRelease, the packed Windows app starts. Not checked on the phone: the black strip height and light nav icons.

- **v2.1.0 released 2026-12-06.**
- **v2.2.0 (committed on main, not pushed or tagged):**
  - Receiving needs no pick: anyone can offer, you accept, decline or **Refuse…** (that person, by device key, for a year/month/hour; `www/js/refuse.js`, localStorage `organiser-refused`; undo list in the share panel).
  - **Share all N results** in the share panel sends exactly what the list shows (tags + Filter); the Tags panel send buttons are gone.
  - **Invisible** (share panel, localStorage `organiser-invisible`): links restart without adverts (PC mDNS answers, Android Nearby advertising, NSD registration, BLE advert); idle connections drop. Phone→PC Bluetooth can't work while invisible; a note says so.
  - Blue outline while sharing (red "not saved" wins). Share panel moved out of the sticky header to the top of the page; a tappable blue arrow under the header bumps while it's scrolled away.
  - Tutorial: 3 pages once per device (`www/js/tutorial.js`, localStorage `organiser-tutorial`), ☰ → Restart tutorial.
  - Release files: `Organiser-Android-installer-<v>.apk` / `Organiser-Windows-installer-<v>.exe`, labelled "Android installer" / "Windows installer"; Actions downloads `android-installer` / `windows-installer`.
  - Fix: on the PC, stopping Wi-Fi sharing waited for open connections to finish.
  - Checked: tests 144/144, two-tab browser check at phone size, Android build + lint. Not on devices yet.

- **v2.2.0 released 2026-12-06** (public repo). Phone-to-phone Bluetooth failed on the first device test: Nearby refused to search with `8034 MISSING_PERMISSION_ACCESS_COARSE_LOCATION` (read with adb from the phone's log), and the app ignored the failure.
- **v2.3.0 (committed on main, not pushed or tagged):**
  - Nearby fix: `ACCESS_COARSE_LOCATION` declared for all versions and requested on Android 13+ (alias `coarseLocation`); Nearby start failures are caught and shown in the share panel ("Nearby couldn't search (...)"), via a new `links` event.
  - ☰ → Share app link: Android share sheet; PC copies to the clipboard (main-process IPC `clipboard`); browser uses navigator.share or copies.
  - ☰ → Clear library…: `clearLibrary()` keeps only the name; Export a backup first; Undo toast; the previous library is in `library.bak.json`.
  - Checked: tests 145/145, browser (clear/undo, copy route), PC app copy, Android build + lint. Not yet on the phones.
- **adb on this PC:** the Android SDK installed from Claude's tools lives in the Claude app's private AppData: `C:\Users\God\AppData\Local\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\Android\Sdk` (a normal terminal can't see `AppData\Local\Android\Sdk`). The test phone is paired for wireless debugging.
- **v2.3.0 released 2026-12-06.** On the phone Nearby then failed with `MISSING_PERMISSION_ACCESS_FINE_LOCATION`: it wants precise location, not approximate.
- **v2.3.1:** `ACCESS_FINE_LOCATION` declared and requested on every Android version (no `maxSdkVersion`). If only approximate is granted, the share panel says how to switch on precise location.

## v2.3.0 on-device checks (not yet done)
- [ ] Phone ↔ phone with Wi-Fi off on one: the location prompt appears; both find each other; send and receive.
- [ ] If they still don't find each other, the panel now names the Nearby error.
- [ ] Share app link opens the share sheet; the link arrives in the message.
- [ ] Clear library and Undo on the phone.

## v2.2.0 on-device checks (not yet done)
- [ ] Phone ↔ PC: send from either without the receiver picking anyone; Refuse… then the sender gets "declined"; Undo.
- [ ] Invisible on the phone: the PC loses it; the phone can still send to the PC over Wi-Fi.
- [ ] Release page shows "Android installer" and "Windows installer".
- [ ] Tutorial shows once after updating; Restart tutorial works.

## v2.1.0 on-device checks (not yet done)
- [ ] Windows: the installer from the v2.1.0 release starts without the JavaScript error.
- [ ] Phone: the black strip sits behind the back/home buttons (or gesture bar) and the icons are light; also in Read and the picture viewer.
- [ ] Phone: scroll a long list; the header stays, the Tags page and dialogs still open over it.
- [ ] Filter `front kick`: Front kick first, "Other matches" divider before kicks without "front".
- [ ] Manage tags: change a colour, move one; tag order follows.

## v2.0.0 on-device checklist (not yet done)
- [ ] Phone ↔ phone over Nearby (needs a second phone with the app): find each other, send one note, tags, everything; accept and decline.
- [ ] Phone ↔ PC over Wi-Fi (same network): both directions, into the review pile.
- [ ] Phone ↔ PC over Bluetooth (PC with Bluetooth on; Wi-Fi off on one side to force it).
- [ ] Permission prompts on Android 15: Nearby devices, notifications; refuse one and check the panel names the missing link.
- [ ] Background transfer: send everything, switch apps; the notification shows time left and the transfer finishes.
- [ ] Update offer: an older APK on one phone is offered the newer one, installs from the received file.
- [ ] Windows Firewall prompt on first Share; allow Private networks.
- [ ] Review: Approve all overwrite list, Replace mine, Rename, View mine, new-tag colours notice.

## Known minor issues (deferred)
- v2.0.0 sharing (from the final review, deferred):
  - Changing your name reaches sharing only after restarting the app.
  - Opening the APK installer pauses the app and stops sharing.
  - One session key for both directions, with no sequence number (a man in the middle could replay messages).
  - The 3-letter code can be ground deliberately; a lookalike name plus code still fools a person.
  - An import finishing while a transfer arrives can drop the arriving notes (narrow window).
  - Unguarded `splice(indexOf)` in `app.js` (review delete) and `review.js` approve-replace.
  - A failed Wi-Fi start on the PC leaves it undiscoverable until restart.
  - The update prompt repeats on every new connection from a newer peer.
  - A merge import can bring in duplicate titles from inside the file (the duplicates notice shows them).
  - A copied advert can knock the real person's Wi-Fi link out of the list for that session (no notes reach the copier).
- Camera photos leave full-size JPEGs in the app's Pictures folder.
- Failed saves retry only on the next edit or pause.

## How to work on it
- Tests: `npm test` (Node's built-in runner; covers data parsing/merge and safe saving).
- Browser preview: the `organiser` launch config serves `www/` on port 5190. The browser uses IndexedDB as storage.
- After changing `www/`: `npx cap sync android` (CI does this too).
- Desktop: `cd desktop`, `npm install`, `npm start` (uses your real data folder; set `ORGANISER_USER_DATA` to a scratch folder for a throwaway profile). `npm run dist` builds the installer.

## Next
0. Install v2.3.1 on both phones (pick Precise at the location prompt), then the checklists above.
1. Next round: multiple libraries, v3.0.0 (start new library from the menu, swipe/arrows on the title to cycle, send a review note to another library). Each library is entirely its own thing: own tags, colours and review pile; one shown at a time; never merged.
1. The owner: install v1.2.0 (or v1.3.0 once tagged) on both, then check:
   - Phone: tags easy to tap; the screen stays awake in Read beyond the normal sleep time; back closes Read and the menu; swiping steps in Read; Settings → Your name fills all 92 notes.
   - v1.3.0 Colours: with a dark custom background, check the phone's status bar icons are still visible (they follow the system theme, not the app colours).
   - v1.3.0: the red border sits inside the phone's screen edges (safe area); the + button clears the gesture bar.
   - Windows: Read and the menu work; the screen stays awake in Read (not verifiable in the preview pane); plus the Windows checklist (Export Save dialog, Change data folder, close-failure dialog).
2. Next round: phone–PC sync, then sharing the library with a few people (probably a JSON file on Google Drive). Needs deletion tracking in the data format.
3. Later: multiple libraries.

## Key files
- Design: `docs/superpowers/specs/2026-12-04-organiser-android-design.md`
- Plan: `docs/superpowers/plans/2026-12-04-organiser-android.md`
- Windows design: `docs/superpowers/specs/2026-12-04-organiser-windows-design.md`
- Windows plan: `docs/superpowers/plans/2026-12-04-organiser-windows.md`
- Guides: `docs/android-guide.md`, `docs/windows-guide.md`
