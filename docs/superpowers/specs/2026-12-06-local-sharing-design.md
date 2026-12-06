# Organiser: local sharing, review inbox, import/export (design)

Date: 2026-12-06
Status: draft (builder check done), for Ariel's approval
Applies to: the shared `www/` code plus new native pieces on Android (`android/`) and the PC (`desktop/`). Release: v2.0.0, everything in one release as Ariel decided (one tag builds the APK and the Windows installer, as now).

## Why

Ariel wants people who use the app to pass notes to each other **locally**, face to face: same room, same Wi-Fi, or Bluetooth, with no cloud account and no server. The ecosystem of notes may get broad (a club, a class), so whatever arrives must never silently change someone's library. Every received note is reviewed before it joins. A knowledge base with one thing defined several ways is a bad knowledge base, so titles become unique.

Phone-to-phone Bluetooth is expected to be a common way to share.

## Goals

- Two or more people running the app (Android or Windows) can find each other nearby and send notes: a single note, the notes matching a tag selection, or the whole library.
- One sender can send to several people at once.
- Received notes wait in a review pile and join the library only when the receiver approves them, one at a time or all at once.
- Import and Export follow the same model: Import can go into the library or into review, and Export builds a selection like sharing does.
- Titles are unique across a library.
- Devices on an older app version are offered the newer version during sharing.

## Non-goals

- Two-way sync or "keep in step". Sharing is send-only. Deletions are not tracked or propagated.
- Sharing over the internet or through any cloud service.
- PC-to-PC Bluetooth (impossible: the PC side can only start Bluetooth connections, never wait for one).
- Multiple libraries.

## Anti-goals (a failure even if it works)

- Anything a sender does changing the receiver's library without the receiver approving it.
- A note or its text being lost without the user choosing it. The only agreed exception: a waiting review note is replaced by a newer copy from the same sender, even if the receiver had edited it (decision 6).
- Sharing that stays on unnoticed in the background.
- Identity spoofing: someone appearing with another person's name **and** code.

## Approaches considered

- **A. One shared core over the app's own connection code everywhere.** Phone to phone Bluetooth would use Bluetooth Low Energy (slow).
- **B. Google Nearby Connections for phone to phone, with the app's own connection code for anything involving a PC.** *Chosen by Ariel.* Phone to phone becomes fast and reliable (Nearby uses Bluetooth and Wi-Fi together and picks the best). It needs Google Play services on both phones. Phones without them can still share with PCs over Wi-Fi, and can share with each other through the PC-style paths; see Transports.
- **C. Like A, but classic Bluetooth between phones.** Rejected: it means two Bluetooth stacks, and Nearby already covers phone to phone better.

## Words used here

- **Share mode:** the state after pressing Share. The device is visible to others and can send and receive.
- **Person:** another device in share mode, shown as `Name ABC`.
- **Code:** the 3 characters after a name. They come from that device's encryption key (see Security).
- **Review pile:** received notes waiting for review. They are stored in the library with a review flag.

## User-facing design

### 1. Share mode

- A **Share** button appears in the header row 1, left of the save light. While share mode is on, the button is highlighted.
- Pressing it:
  1. Checks the prerequisites in order. These are: a name is set (if not, it opens Settings with a note "Set your name to share"); the permissions for this Android version (see Permissions); whether Bluetooth and Wi-Fi are on. If a radio is off, it asks the user to turn it on: Android shows its own Bluetooth prompt, and for Wi-Fi it opens the Wi-Fi settings panel. At least one radio must be on to continue.
  2. Expands the header (a "small expansion of the top window") into a **share panel**, which shows:
     - `You appear as Ariel K7Q` (the user's own name and code), so people can say their code out loud to check.
     - A **people list**: one row per person nearby, `Sam QX4`. Each row shows the available links with speed hints (Wi-Fi, Nearby, Bluetooth). The list updates live.
     - A **Stop sharing** button.
- Tapping a person **nominates** them, and the row stays highlighted. Several people can be nominated. Tapping again un-nominates.
- While share mode is on, the screen is kept awake (`platform.keepAwake(true)`, as in Read).
- Share mode switches itself off when the user presses Stop sharing, or (phone) when the app goes to the background. Turning it off clears nominations.
  - *Builder's call:* on the PC, minimising doesn't end share mode; only Stop sharing or closing the app does.
  - The app's own prompts (permissions, Bluetooth on, the APK installer) don't count as going to the background.
- **Transfers already running finish in the background** (Ariel, decision on review question 2). On Android this uses a foreground service with a notification such as "Organiser: sending to Sam QX4, 2 min left", and it stops once no transfer is running.
- **Same person, several links:** a person reachable by more than one link appears **once** (matched by their device key). For each nominated person, the sender may pick the link. The default is the fastest available. The row shows an estimated time for the current send (see Sending).

### 2. Sending (only in share mode, and only with at least one person nominated)

- **Single note:** a **share icon** appears next to the pencil on every card, only while share mode is on. Tapping it sends that note to the nominated people straight away.
- **By tags:** on the Tags page (or the PC tags side panel), a **Send N notes** button sends the notes matching the current tag selection, using the app's existing rules (all/any). *Builder's call made here:* the filter text is ignored, only the tags count, and the button shows the number it will send.
- **Whole library:** also on the Tags page or panel: **Send everything (N notes)**.
- Notes in the review pile are **never sent** in any of these.
- The user can keep sending until they stop sharing.
- **Before the transfer** the receiver gets an **accept prompt** (see Receiving). The sender sees "Waiting for Sam…" until then.
- **Progress:**
  - A progress bar sits at the **bottom centre on both devices**, showing the time left.
  - With several recipients, there is one bar per person, stacked, each named.
  - When finished, it shows a result such as "Sent 12 of 12 to Sam QX4" or "Sam QX4 declined".
  - It also shows how many notes were dropped as already identical on the receiver (see Receiving).
- **Time estimates:** shown per link before sending, and live during the transfer. They are based on the payload size and a per-link speed that is measured live. Until a measurement exists, defaults are used (left to the builder).

### 3. Receiving

- The receiver must be in share mode to be found. Nominating is not needed in order to receive.
- **Accept prompt** (a dialog) before any note data is transferred:
  - Wording: "**Sam QX4** wants to send you **340 notes (12 MB)**. 3 of them you already have (identical) and won't be added."
  - Buttons: **Accept** and **Decline**.
- After accepting, the notes are added to the **review pile**. Nothing enters the library.
- A note **identical** to one in the library is dropped and never reaches the pile. Identical means the same title (compared as for uniqueness), text, tags (as a set, case-insensitive) and pictures. Who edited it and when don't count.
- If the same note (same note ID) arrives from the same sender while an earlier copy is still in the pile, the newer copy **replaces** the waiting one, even if the receiver had edited it (decision 6).
- Each received note records:
  - `from`: the sender's name and code, for example "Sam QX4". This is **separate** from `editedBy`.
  - `updated`: set to the time it arrived ("how old it is for you").
  - `sentUpdated`: the sender's original `updated`. It is used only for the "Yours is newer" comparison, so that check means "your copy was edited more recently than the sender's". *Builder's call: without it the flag could almost never show, because `updated` is always the arrival time.*
  - The sender's colour for each of its tags, kept on the review note so it can be used for new tags on approval.

### 4. Review

- **☰ → Notes to review (n)** opens a review screen. The menu item is hidden when the pile is empty. When notes arrive, the save light area shows a small badge, or a short notice appears (left to the builder).
- The review screen is a **scrollable list styled like the normal note list**. At the top: **Approve all** and **Delete all remaining**.
- Tapping a note opens it full screen, like **Read** (same title, pictures and paragraph view), but with an **approval bar** in place of Back/Next:
  - **Delete:** removes it from the pile.
  - **Edit:** text and tags. See Tag editing in review.
  - **Approve:** adds it to the library, clears the flag, and keeps `editedBy` unless the receiver edited the note (then `editedBy` becomes the receiver).
- **Matching is worked out when the review screen is opened**, not when the note arrives (decision 5). It uses the library as it is then. A received note **matches** a library note when the titles are equal (unique-title comparison) **or** the note IDs are equal.
- *Builder's call:* if the ID matches library note X and the title matches a different note Y, **X is the match**. Replace mine is then only allowed once the incoming title no longer clashes with Y, so the user must rename it in Edit first. Approve all treats this case as stop-and-resolve.
- When a note matches, the card and the full-screen view say "**You already have a note called …**". Approve then offers:
  - **Replace mine:** overwrites the library note's title, text, tags and pictures, and keeps the library note's ID.
  - **Rename:** the user types a new, unique title, and the note is added as new. If its ID clashes with a library note, it gets a new ID.
  - **"Yours is newer (edited 3 Dec)"** is shown when the library note's `updated` is later than the received note's `sentUpdated`.
  - **View mine:** opens the library note read-only in a view where the text **can be selected and copied**, so the user can combine the two versions while editing the received note. If the user edits the received note, they become its `editedBy`.
- **Approve all:**
  - Before acting, it shows a **list of the library notes that will be overwritten**: every matched note, by title, with "yours is newer" marked. Buttons: **Overwrite and approve all** and **Cancel**.
  - It replaces every matched note, adds every unmatched one, and then empties the pile.
  - If two received notes in the pile have the same title as each other, Approve all stops and asks the user to resolve them one by one.
- **Tag editing in review:**
  - The user can add or remove tags.
  - A tag the receiver's library doesn't have is **new**. New tags can be **renamed**, with a choice of "rename this one" or "**rename all with this tag name**". "Rename all" applies to every note still in the review pile.
  - Renaming a new tag to the name of a tag the library already has merges it into that tag.
- **Tag colours on approval:**
  - A **known** tag (one already in the library) keeps the receiver's colour.
  - A **new** tag takes the sender's colour. If the receiver already has a colour with the same hex value, it is reused. Otherwise the sender's colour is added to the receiver's colour list, and a notice "**New colour added: Red (from Sam QX4)**" offers a link to Manage tags so the user can rename or merge it (decision 16).

### 5. Unique titles

- A title is unique across the library: compared after trimming and ignoring case. Review notes are excluded; they're resolved on approval.
- **Saving** a note whose title is already used shows an error in the edit dialog ("A note called 'Bow stance' already exists") and doesn't save. *Builder's call:* the check runs when a note is created or its title is changed. Editing only the text of a note that is already a duplicate still saves, so an imported library with duplicates stays usable while the notice nudges the user to fix them.
- **Existing duplicates:** when the app opens and finds duplicate titles in the library, it shows a dismissible notice listing them, so the user can rename them. Nothing is renamed automatically.

### 6. Import / Export

- **☰ → Import / Export** (replaces the separate Import and Export menu items) opens a small dialog:
  - **Import into my library:** the current flow (pick a file, then Replace or Merge). Any incoming note that **clashes** with a library title, but isn't the same note (different ID), goes to the review pile instead, where it must be renamed or replace the library note.
    - *Builder's call for Replace:*
      - Notes currently in the review pile are **kept**: they are carried over into the replacing library.
      - Review-flagged notes in the file stay flagged.
      - Duplicate titles inside the file are imported as they are, and then the duplicates notice shows.
  - **Import for review:** the file's notes go to the review pile, with `from` set to "File: <filename>". The identical-note rule applies.
  - **Export:** starts **export mode**.
- **Export mode** works like sharing for the sender, but builds a selection:
  - A bar at the bottom centre: "**N notes selected** · Add whole library · Cancel · **Save**".
  - An add/remove toggle appears next to the pencil on each card, in the same place as the share icon.
  - The Tags page or panel gets **Add all showing (N)**.
  - **Save** writes one backup file, in the same format as now, containing the selection (never review notes). It uses the existing `platform.exportBackup`. Then export mode ends.
  - Export mode and share mode can't be on at the same time.
- Backups may contain review-flagged notes (whole-library backups made by a future "backup everything" path, or files from another device). An import into the library treats a review-flagged note as a review note.

### 7. App updates during sharing

- Devices exchange app and protocol versions in the `hello` when they connect. *Builder's call:* a connection is made when a person is nominated or a send arrives, not with every device discovered, so connection limits and BLE aren't strained. Versions also go in the advertisement where they fit, so the people list can mark "needs update" early. **The older device** is offered the update:
  - **Android to Android**, when the newer phone can send its own APK: "Sam QX4 has a newer version (2.1.0). Get it now?" On yes, the APK is transferred and handed to Android's installer. The first time, Android asks the user to allow "Install unknown apps" for Organiser. Android rejects an update not signed with the same key.
  - **Any other pairing** (PC involved): "A newer version (2.1.0) is available", with a button that opens the GitHub Releases page (`https://github.com/ArielMRodgers/organiser/releases`).
  - The user may refuse. If the protocol versions are compatible, sharing continues. If not, those two can't share, and both see "Update needed to share with Sam QX4".
- The first install for a new person is out of scope for the app. Ariel sends the APK or the installer by other means. Note: the repo is private for now, so the Releases link only works for collaborators until it goes public.

### 8. Settings and other existing behaviour

- The Settings "Your name" backfill must skip review notes.
- The red "Changes not saved" state, auto-save and the back button apply as now. Back closes the topmost of: dialog, review full-screen view, Tags page, share panel. It closes the share panel without stopping share mode; Stop sharing is explicit.

## Data model changes (format stays `{app, version:1, …}`, all additions optional)

- `items[].review`: `true` while in the review pile. Absent otherwise.
- `items[].from`: a string, the sender's name and code, or "File: name".
- `items[].sentUpdated`: a number, the sender's `updated` at send time (review notes only; kept after approval for later comparisons).
- `items[].reviewTagColors`: `{ [tagKey]: {name, hex} }`, the sender's colour for each tag at send time. Removed on approval.
- `normalize()` keeps these fields when they're valid and drops them otherwise.
- **Older app versions ignore the flag** and show review notes as normal notes. Accepted.
- `mergeData` (Import into my library) must follow the title-clash rule in section 6.
- New device-local data in `localStorage`: the device key pair (see Security). It is not part of the library.

## Transports (approach B)

All transports carry the **same app protocol** (next section). The protocol, the encryption, the chunking and the UI live in shared `www/js` code. Each transport is a thin adapter that delivers framed byte messages between two devices.

| Pair | Wi-Fi | Bluetooth |
|---|---|---|
| Phone ↔ phone | Google Nearby Connections (does discovery itself; uses Bluetooth and Wi-Fi together and upgrades to Wi-Fi when it can) | Same Nearby connection |
| Phone ↔ PC | LAN: mDNS/DNS-SD discovery + TCP | BLE: phone advertises a GATT service (peripheral); PC connects with Electron Web Bluetooth (central) |
| PC ↔ PC | LAN: mDNS + TCP | Not possible |

- **Android native plugin** (one Capacitor plugin in the app project, Java):
  - Nearby Connections (`P2P_CLUSTER` strategy, which allows several connections at once).
  - LAN: `NsdManager` register and discover, plus a TCP server and client.
  - BLE GATT server and advertiser for PCs.
  - It reports events to JS: person found or lost, connection, message, progress.
- **Phones without Google Play services:** Nearby is unavailable. They still use LAN and BLE, like a PC would. Phone ↔ phone then works over the LAN, and over BLE only if one side runs as central (left to the builder: the Android plugin may also include a BLE central so two phones without Nearby can pair over BLE).
- **PC (Electron):**
  - LAN with Node's `net` plus mDNS. A small npm package or a minimal hand-rolled responder is left to the builder; prefer no dependency if it's simple.
  - BLE central through Web Bluetooth, with the `select-bluetooth-device` handler choosing the device the user tapped in the people list, so there's no Chromium chooser.
  - Windows Firewall will ask once, the first time the app listens.
- **Discovery identity:** every advertisement or announcement carries the protocol version, the device's public-key fingerprint (from which the code comes), the name and the platform. People are merged in the list by fingerprint.
- **Link choice:** defaults to the fastest. Nearby with a Wi-Fi upgrade, or LAN, comes before Nearby over Bluetooth only, which comes before BLE. The user can override it per person.

## Protocol and security

- **Device key:** a P-256 ECDH key pair generated once per device with WebCrypto and stored in `localStorage` (the private key as a non-extractable `CryptoKey` in IndexedDB if feasible; left to the builder).
- **Code:** the first 15 bits of SHA-256(public key), as 3 characters from an unambiguous alphabet (no 0/O, 1/I/L). It is shown everywhere after the name.
- **Session:** each connection does ECDH, and HKDF gives an AES-GCM key. Every message after the hello is encrypted. A changed key for a known name and code combination is impossible by construction, because the code comes from the key. The residual risk is a 3-character collision (1 in 32,768), which is acceptable for face-to-face use.
- **Messages** (JSON plus binary chunks; the exact framing is left to the builder):
  1. `hello {protocol, appVersion, name, platform, publicKey}`
  2. `offer {transferId, manifest:[{id, hash, size}], totalBytes}`. The hash covers title, text, tags and pictures, as in the identical rule.
  3. Receiver: `accept {transferId, skip:[ids identical]}` or `decline`.
  4. `note {transferId, item}`, one per note. Pictures may be chunked, but a note is only stored once it has been fully received (all or nothing per note).
  5. `progress` is implicit, from bytes received. The sender's bar uses bytes acknowledged.
  6. `done {transferId}` or `ack {transferId, received}`.
  7. Update: `update-offer {version, canSendApk}`, `update-request`, then the APK chunks.
- A dropped connection mid-transfer keeps every note already fully received, and both sides show "Stopped: 12 of 340 received".

## Permissions (any phone, Android 8 to 17; the app targets SDK 37)

The builder confirms this list against the Nearby Connections and Android docs at build time. Each permission is requested only when share mode starts, with a plain-language explanation first.

- **Bluetooth:** Android 12+: `BLUETOOTH_SCAN`, `BLUETOOTH_ADVERTISE`, `BLUETOOTH_CONNECT`. Android 8 to 11: `BLUETOOTH`, `BLUETOOTH_ADMIN` and `ACCESS_FINE_LOCATION`, and the Location setting must be on.
- **Wi-Fi and Nearby:** `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, and `NEARBY_WIFI_DEVICES` (Android 13+).
- **Local network:** `ACCESS_LOCAL_NETWORK` (Android 17+, required for NSD and LAN sockets when targeting 37).
- **Updates:** `REQUEST_INSTALL_PACKAGES`, plus a FileProvider for handing the received APK to the installer.
- **Background transfers:** `FOREGROUND_SERVICE`, plus the matching foreground service type permission (connected device), and `POST_NOTIFICATIONS` (Android 13+). The builder confirms which service type Android 14+ requires for Nearby, LAN and BLE transfers.
- **Refusals:** if a permission is refused, the transports that need it are skipped and the share panel says which links are unavailable and why. Sharing continues on whatever is left.

## Testing

- **Automated** (Node test runner, pure functions):
  - title uniqueness and comparison
  - the identical-note hash
  - match rules (title or ID)
  - Approve-all planning (the overwrite list, and stopping on duplicate titles in the pile)
  - the tag-colour rules on approval (known, new, same hex, new colour notice)
  - Import routing (title clash goes to review)
  - review-pile replacement by a newer same-sender copy
  - `normalize` with the new fields
  - the code from a public key
  - protocol message encode/decode and encryption round-trip (WebCrypto exists in Node)
  - the progress and time-estimate maths
- **Protocol over a fake transport:** two in-memory peers run a full offer, accept and transfer, plus decline, a mid-transfer drop, and the update offer.
- **Browser preview:** review list and review view, Import/Export dialog, export mode, share panel UI with a fake transport, accept prompt, progress bars.
- **Devices** (Ariel): phone ↔ phone over Nearby needs a second Android phone; phone ↔ PC over Wi-Fi and over BLE; PC ↔ PC over Wi-Fi if a second PC is available; permission prompts on the phone; the APK update offer between two phones.

## Left to the builder

- Exact UI sizing, icons, wording beyond what's quoted, and the arrival notice.
- Framing, chunk sizes and default speed figures for estimates.
- Whether to add a BLE central to the Android plugin for phones without Google Play services.
- The mDNS implementation on the PC, and whether the private key lives in IndexedDB.
- How the share panel lays out on the PC.
