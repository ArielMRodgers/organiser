# Local Sharing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nearby people can send notes to each other over Wi-Fi and Bluetooth (phone and PC). Received notes wait in a review pile until approved. Import/Export follows the same model, and titles become unique. Released as v2.0.0.

**Architecture:**
- **Shared JS (`www/js`), tested with Node:** all decisions (titles, review pile, matching, approve planning, import routing, export selection, crypto, protocol, the share session engine).
- **Behind one transport interface (`platform.share`):**
  - Browser: BroadcastChannel, so two preview tabs act as two devices.
  - Electron: LAN (mDNS + TCP in the main process) and Web Bluetooth central.
  - Android: one Java Capacitor plugin with Nearby Connections, LAN (NSD + TCP), a BLE GATT peripheral, a foreground service and APK install.

**Tech Stack:**
- Plain ES modules and the Node test runner.
- WebCrypto (P-256 ECDH, HKDF, AES-GCM, SHA-256) in the WebView, Electron and Node.
- Capacitor 9: a local plugin in `android/app/src/main/java/nz/ariel/organiser/share/`, with `com.google.android.gms:play-services-nearby`.
- Electron 45: Node `net` and `dgram`, and Web Bluetooth.

**Spec:** `docs/superpowers/specs/2026-12-06-local-sharing-design.md` (approved). Read it before every task; section numbers below refer to it.

## Global Constraints

- The data format stays `{app, version:1, title, items[], colors[], tagColors{}}`. The only additions are the optional `items[].review` (true), `from` (string), `sentUpdated` (number) and `reviewTagColors` (`{[tagKey]:{name,hex}}`).
- Review notes (`review === true`) never appear in the list, search, tag counts, the Tags page, sends or exports. The Settings backfill skips them.
- Title comparison: `titleKey(t) = t.trim().toLowerCase()`.
- Code alphabet: `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no 0/O, 1/I/L). A code is 3 characters taken from the first 15 bits of SHA-256(raw public key).
- The link preference order is: `nearby` with a Wi-Fi upgrade, `lan`, `nearby` without one, `ble`.
- A person is shown as `Name ABC` everywhere (name, a space, the code).
- Release: v2.0.0, a single release.
- Comments only for a non-obvious why. Never push or tag without the owner's direction. Work on branch `feature/local-sharing`.

## Review Focus

1. **A received note whose title matches a review note already in the pile, but from a different sender.** Expected: both stay, and Approve all stops and asks for them to be resolved one by one. Tested in Task 2 (`planApproveAll stops on duplicate titles inside the pile`).
2. **An app switch on the phone during a transfer.** Expected: the transfer finishes and share mode turns off. Tested in Task 5 (`session.stopSharing keeps running transfers`).
3. **A connection that drops partway through.** Expected: every note already received completely is kept, and both sides show "Stopped: n of N". Tested in Task 5 (`drop mid-transfer keeps complete notes`).
4. **A library that already has duplicate titles, where the user edits only the text of one.** Expected: it saves. Tested in Task 1 (`titleError allows unchanged duplicate title`).
5. **Import → Replace while the review pile has notes.** Expected: the pile is carried into the new library. Tested in Task 3 (`replace keeps current review notes`).

---

### Task 1: Unique titles, review fields, and hiding review notes

**Files:**
- Create: `www/js/titles.js`, `tests/titles.test.js`
- Modify:
  - `www/js/data.js` (`normalize`: keep the new fields)
  - `www/js/settings.js` (backfill skip)
  - `www/js/app.js` (`visible()`, `tagList()`, the save check in the edit form, the duplicates notice at startup)
- Test: `tests/data.test.js`, `tests/settings.test.js`

**Interfaces:**
- Produces:
  - `titleKey(title: string): string`
  - `findDuplicateTitles(items): string[][]`: groups of titles (as written), approved notes only.
  - `titleError(items, title: string, selfId: string|null): string|null`. Returns `"A note called 'X' already exists"` when another approved note has the same `titleKey`. Returns `null` when `selfId`'s existing title already has that key (an unchanged duplicate).
  - `liveItems(data): item[]`: the notes with `review !== true`.

- [ ] **Step 1: Write the failing tests** in `tests/titles.test.js`:
  - `titleKey trims and ignores case`: `'  Bow Stance '` gives `'bow stance'`.
  - `titleError blocks a clash with another note`: items `[{id:'a',title:'Bow stance'}]`, title `'bow stance'`, selfId `null` gives `"A note called 'Bow stance' already exists"`.
  - `titleError allows unchanged duplicate title`: items `[{id:'a',title:'X'},{id:'b',title:'x'}]`, title `'x'`, selfId `'b'` gives `null`.
  - `titleError ignores review notes`: items `[{id:'a',title:'X',review:true}]`, title `'X'` gives `null`.
  - `findDuplicateTitles`: `[{title:'A'},{title:'a '},{title:'B'},{title:'A',review:true}]` gives `[['A','a ']]`.

  In `tests/data.test.js`, add `normalize keeps review fields`:
  - `{review:true, from:'Sam QX4', sentUpdated:5, reviewTagColors:{kicks:{name:'Red',hex:'#d64040'}}}` round-trips.
  - `review:'yes'` is dropped, `sentUpdated:'x'` is dropped, and a bad hex in `reviewTagColors` drops that entry.

  In `tests/settings.test.js`, add `saveName backfill skips review notes`.
- [ ] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - `titles.js`: the functions above.
  - `data.js`: `normalize` keeps the four fields (`review` only if `=== true`; `from` if a non-empty string; `sentUpdated` if a finite number; `reviewTagColors` entries whose `hex` passes `parseHex`, stored through `rgbToHex`).
  - `backfillEditedBy`: skip notes with `review === true`.
  - `app.js`:
    - `visible()` and `tagList()` build on `liveItems(data)`.
    - The edit-form submit calls `titleError(data.items, title, editing ? editing.id : null)`; on an error, show it under the Title field and don't save.
    - At startup, if `findDuplicateTitles(data.items)` isn't empty, show a dismissible notice above the list: `Notes with the same title: "A" / "a "`, one line per group.
- [ ] **Step 4:** Run `npm test`. Expected: all pass. Browser check:
  - Create a note titled the same as an existing one: the error shows and nothing is saved.
  - Edit the text of an existing duplicate: it saves.
- [ ] **Step 5: Commit** `feat: unique titles, review fields, review notes hidden`.

### Task 2: The review pile logic

**Files:** Create `www/js/review.js`, `tests/review.test.js`

**Interfaces:**
- Consumes: `titleKey`, `liveItems` (Task 1); `uid`, `key` and `parseHex` (`data.js`).
- Produces:
  - `noteHash(item): Promise<string>`. Hex SHA-256 of JSON `[titleKey(title), notes, sorted lower-cased tags, images]`.
  - `addToPile(data, incoming: item[], {from: string, colors: {[tagKey]:{name,hex}}}): Promise<{added:number, replaced:number, identical:number}>`. It drops notes identical to a live note. It replaces a pile note with the same `id` and the same `from`. It sets `review:true`, `from`, `sentUpdated = item.updated`, `updated = Date.now()` and `reviewTagColors` (only for the note's own tags).
  - `matchFor(data, item): {target: item|null, clash: item|null, newer: boolean}`. `target` is the live note with the same id, otherwise the live note with the same title. `clash` is a different live note with the same title when `target` was matched by id. `newer` is `target.updated > item.sentUpdated`.
  - `planApproveAll(data): {overwrites: {title, newer}[], stop: string|null}`. `stop` is a message when two pile notes share a title, or when any pile note has a `clash`.
  - `approve(data, item, {mode: 'replace'|'new'|'rename', newTitle?: string, editorName: string, edited: boolean}): {newColours: {name,hex}[]}`.
    - `replace` overwrites the target's title, notes, tags and images, keeping `target.id`.
    - `rename` sets the title (it must pass `titleError`) and gives a new `uid()` if the id clashes.
    - `new` is used when nothing matches.
    - All modes remove `review` and `reviewTagColors`, and keep `from` and `sentUpdated`. `editedBy` becomes `editorName` when `edited`.
    - New tags: if the colour's hex already exists in `data.colors`, that id is reused; otherwise a colour `{id:'c_'+uid(), name, hex}` is added and returned in `newColours`. Known tags keep their colour.
  - `approveAll(data, editorName): {newColours}`. Applies `replace` or `new` to every pile note; call it only when `planApproveAll().stop` is null.
  - `renamePileTag(data, item, oldName, newName, all: boolean): void`. Renames the tag on `item`, or on every pile note when `all`. If `newName` matches a live tag key, the merged tag uses the live tag's colour (its `reviewTagColors` entry is removed).

- [ ] **Step 1: Write the failing tests** (`tests/review.test.js`):
  - `addToPile drops identical notes`
  - `addToPile replaces same id from same sender, keeps both from different senders`
  - `addToPile stamps from, sentUpdated, updated and review`
  - `matchFor by title, by id, and id-plus-other-title clash`
  - `matchFor newer flag uses sentUpdated`
  - `planApproveAll lists overwrites with newer marked`
  - `planApproveAll stops on duplicate titles inside the pile`
  - `planApproveAll stops on clash`
  - `approve replace keeps target id and editedBy unless edited`
  - `approve rename gives new id on id clash`
  - `approve reuses colour with same hex, adds and returns a new colour otherwise, known tag keeps colour`
  - `renamePileTag all renames across the pile and merges into a known tag`
  - `liveItems excludes pile`
- [ ] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [ ] **Step 3:** Implement `review.js`.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: review pile logic`.

### Task 3: Import routing and export selection (logic plus the Import/Export dialog and export mode)

**Files:**
- Create: `www/js/transfer.js`, `tests/transfer.test.js`
- Modify: `www/index.html`, `www/js/app.js`, `www/css/app.css`

**Interfaces:**
- Consumes: `addToPile`, `titleKey`, `liveItems`; `mergeData` and `parse` (`data.js`).
- Produces:
  - `importInto(data, incoming, mode: 'replace'|'merge'): Promise<{data, toReview:number}>`.
    - `replace` result: the incoming data's notes, plus the current pile carried over.
    - `merge` result: the `mergeData` result.
    - In both modes, an incoming note whose title matches a live note with a different id goes to the pile, with `from = 'File: ' + fileName` (`fileName` is passed in through `incoming.fileName`). Incoming notes with `review:true` stay flagged.
  - `importForReview(data, incoming, fileName): Promise<{added, replaced, identical}>`: `addToPile` with `from: 'File: ' + fileName`.
  - `selectionBackup(data, ids: Set<string>): object`: the backup object with only those live notes, and with `colors`/`tagColors` limited to the tags used.
  - `taggedItems(data, sel: Set<string>, matchAll: boolean): item[]`: live notes matching the tag selection, ignoring the filter text. This is the same rule as `visible()`, so refactor `visible()` to call it.
- UI:
  - The ☰ menu's `Import` and `Export` become one item, `Import / Export` (`#menuIo`). It opens `#ioDlg` with three buttons: **Import into my library**, **Import for review** and **Export…**.
  - Import into my library: the current file pick, then Replace/Merge, then `importInto`. If `toReview > 0`, show `"N notes have titles you already use and went to Notes to review"`.
  - Export mode:
    - `#exportBar`, fixed at the bottom centre: `N notes selected · Add whole library · Cancel · Save`.
    - A toggle button `.pick` next to the pencil on each card (`aria-pressed`).
    - On the Tags page or panel, `#addShowing` reads `Add all showing (N)` and uses `taggedItems`.
    - Save calls `platform.exportBackup(selectionBackup(...))` and then leaves export mode.
    - Export mode and share mode are exclusive: a flag `mode = null|'export'|'share'`.

- [ ] **Step 1: Write the failing tests:**
  - `replace keeps current review notes`
  - `merge sends title clashes with different id to review`
  - `import keeps incoming review flag`
  - `importForReview stamps from with file name`
  - `selectionBackup includes only selected live notes and their tag colours`
  - `taggedItems all vs any ignores filter text`
- [ ] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [ ] **Step 3:** Implement `transfer.js` and the UI.
- [ ] **Step 4:** Run `npm test`. Expected: all pass. Browser check at mobile and desktop widths:
  - the dialog;
  - export mode with a single note, tags and the whole library, then Save (Save downloads a file in the browser);
  - an import with a clash goes to review.
- [ ] **Step 5: Commit** `feat: import into library or review, export selection mode`.

### Task 4: Review screens

**Files:** Modify `www/index.html`, `www/js/app.js`, `www/css/app.css`

**Interfaces:** Consumes everything in Task 2, plus `openLightbox`, `splitParagraphs` and the Read view CSS.

- [ ] **Step 1:** Add the ☰ item `#menuReview`, reading `Notes to review (n)`. It's hidden when n = 0. Also add a small count badge on `#menuBtn` when n > 0.
- [ ] **Step 2:** Add `#reviewDlg`, a full-screen dialog in the Read style.
  - It holds a list of review cards: same card style; title, tags, the first paragraph, `From Sam QX4 · dd/mm/yyyy`, and, when matched, `You already have a note called "…"` (from `matchFor`, worked out when the dialog opens).
  - At the top: **Approve all** and **Delete all remaining**.
    - Approve all shows `planApproveAll`: either the `stop` message, or the overwrite list (titles, plus `yours is newer` marks) with **Overwrite and approve all** and **Cancel**.
    - Delete all asks for confirmation.
- [ ] **Step 3:** Tapping a review card opens `#reviewView`, reusing the Read layout and markup.
  - Its bottom bar: **Delete**, **Edit** and **Approve**.
  - When matched, it adds **Replace mine** and **Rename** in place of Approve, the `Yours is newer (edited dd/mm/yyyy)` line, and **View mine**.
  - View mine opens the library note read-only in `#mineDlg`, with `user-select:text` so the text can be copied.
  - Edit opens the existing edit dialog against the pile note. It marks `edited = true`, and the title check runs with the pile note excluded.
  - In the edit dialog for a pile note, tags not in the library show **Rename**, which asks "This note only / All notes to review" and calls `renamePileTag`.
- [ ] **Step 4:** After approving:
  - For each returned `newColours` entry, show a notice `New colour added: <name> (from <from>)` with a **Manage tags** button that opens `#tagsDlg`.
  - Call `changed()`.
  - The back button closes `#mineDlg`, then `#reviewView`, then `#reviewDlg`, in order (all are dialogs, so the existing rule works if they're in that DOM order before `#lightbox`).
- [ ] **Step 5:** Browser check with notes pushed into the pile through Import for review:
  - Approve, Replace, Rename, Delete, Approve all (overwrite list and stop case), Delete all, View mine with copy;
  - rename-all tags, the new colour notice;
  - the menu count and badge;
  - no console errors.

  Then run `npm test`. **Commit** `feat: review list, review view and approval flows`.

### Task 5: Device identity, encryption, protocol and share session engine

**Files:**
- Create:
  - `www/js/share/crypto.js`, `www/js/share/protocol.js`, `www/js/share/session.js`
  - `tests/share-crypto.test.js`, `tests/share-protocol.test.js`, `tests/share-session.test.js`, `tests/fake-transport.js`

**Interfaces:**
- **Transport** (what every platform's `platform.share` implements; also `tests/fake-transport.js`):
  ```
  share = {
    links(): Promise<{nearby:{ok,reason}, lan:{ok,reason}, ble:{ok,reason}}>,
    prepare(): Promise<void>,                       // permissions and radio prompts; never throws for a single refused link
    start(advert: {fp, name, code, proto, app, platform}): Promise<void>,
    stop(): Promise<void>,
    connect(peerId: string, link: 'nearby'|'lan'|'ble'): Promise<string /*connId*/>,
    send(connId: string, bytes: Uint8Array): Promise<void>,
    close(connId: string): Promise<void>,
    on(ev: 'found'|'lost'|'incoming'|'data'|'closed', cb): void,
      // found {peerId, link, advert, wifi?: boolean} · lost {peerId, link} · incoming {connId, link}
      // data {connId, bytes} · closed {connId}
    background(text: string|null): Promise<void>,   // Android foreground service; a no-op elsewhere
    ownApk(): Promise<Uint8Array|null>,             // Android only
    installApk(bytes: Uint8Array): Promise<void>     // Android only
  }
  ```
- **crypto.js:**
  - `deviceIdentity(store): Promise<{publicRaw: Uint8Array, fp: string, code: string, privateKey: CryptoKey}>`. Created once and stored (JWK in `localStorage['organiser-device-key']`).
  - `codeFromPublic(raw): Promise<string>`
  - `sessionKey(privateKey, peerPublicRaw): Promise<CryptoKey>`. ECDH, then HKDF-SHA256 with info `"organiser-share-v1"` and a salt of the two fingerprints sorted and concatenated.
  - `seal(key, bytes): Promise<Uint8Array>` (a 12-byte IV prefix) and `open(key, bytes): Promise<Uint8Array>`.
- **protocol.js:**
  - `PROTOCOL = 1`.
  - `encode(msg: object, binary?: Uint8Array): Uint8Array` and `decode(bytes): {msg, binary}`. Framing: a 4-byte big-endian JSON length, the JSON, then the binary.
  - Message types (spec section "Protocol and security"): `hello`, `offer`, `accept`, `decline`, `note`, `ack`, `done`, `update-offer`, `update-request`, `apk-chunk`.
  - Notes are sent whole (JSON, pictures included). The transport chunks underneath. The receiver acks each note.
- **session.js:**
  `createShareSession({transport, identity, name, appVersion, platform, onEvent, now = Date.now})` returns:
  - `start()` and `stopSharing()`. `stopSharing` stops discovery and advertising but **keeps running transfers** until they finish.
  - `people(): {fp, name, code, links:{link, wifi}[], best: link, nominated: boolean, needsUpdate: 'them'|'me'|null}[]`. Peers are merged by `fp`.
  - `nominate(fp, on)` and `chooseLink(fp, link)`.
  - `send(items: item[], colors: {[tagKey]:{name,hex}}): void`. Sends to every nominated person; each recipient gets its own transfer.
  - `respond(transferId, accept: boolean)`.
  - `estimate(fp, bytes): seconds`. Uses measured throughput per link, with defaults `nearby-wifi 2 MB/s`, `lan 4 MB/s`, `nearby 60 KB/s`, `ble 15 KB/s`.
  - `onEvent` payloads:
    - `{type:'offer', transferId, from:'Sam QX4', count, bytes, identical}`
    - `{type:'progress', transferId, fp, direction:'out'|'in', done, total, secondsLeft}`
    - `{type:'finished', transferId, fp, direction, received, total, declined?: true, stopped?: true}`
    - `{type:'received', items, from, colors}`
    - `{type:'update', fp, version, canSendApk}`
    - `{type:'people'}`
  - The receiver works out `identical` from `offer.manifest` hashes against its live notes using `noteHash` (Task 2), and lists them in `accept.skip`.
  - Version rule: compare `app` as semver. The older side gets `update`. A different `proto` blocks sending, and the person shows `needsUpdate`.
  - A connection is made when a person is nominated, or when an `incoming` arrives (spec, builder's call 2).
  - `background(text)` is called with `"Organiser: sending to Sam QX4, 2 min left"` (or "receiving from") while any transfer is running, and with `null` when none are.

- [ ] **Step 1: Write the failing tests:**
  - **Crypto:**
    - `code is 3 chars from the alphabet and stable for a key`
    - `seal/open round-trips and fails with another session key`
    - `both sides derive the same session key`
  - **Protocol:** `encode/decode round-trip with and without binary`
  - **Session, with two `createShareSession` instances over `fake-transport.js`** (an in-memory pair):
    - `people merge one peer seen on two links, best link by preference order`
    - `send → offer event with identical count → accept → received event with only non-identical notes → finished on both sides`
    - `decline → finished declined on sender`
    - `send to two nominated people → two transfers`
    - `drop mid-transfer keeps complete notes` (fake transport closes after 2 of 5 notes; the receiver got 2, both sides finished `stopped`)
    - `session.stopSharing keeps running transfers`
    - `older app version gets update event; different proto blocks send`
    - `background text set while transferring and cleared after`
- [ ] **Step 2:** Run `npm test`. Expected: the new tests fail.
- [ ] **Step 3:** Implement the three modules. They must run unchanged in Node 24, the WebView and Electron (`globalThis.crypto.subtle` only).
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: device identity, encrypted protocol and share session engine`.

### Task 6: Share UI, plus the browser transport for the preview

**Files:**
- Create: `www/js/share/browser-transport.js`
- Modify: `www/js/platform.js`, `www/index.html`, `www/js/app.js`, `www/css/app.css`

**Interfaces:**
- Consumes: `createShareSession`, `deviceIdentity` (Task 5), `addToPile` (Task 2), `taggedItems` and the mode flag (Task 3).
- Produces: `platform.share` on the browser platform. A BroadcastChannel `organiser-share` carries the adverts and messages; each tab is a device with link `lan`. Every other link reports `{ok:false, reason:'Not available in the browser'}`.

- [ ] **Step 1:** Header row 1 gets `#shareBtn` (Share), left of the light. On press:
  - With no name set, open Settings with the hint `Set your name to share`.
  - Otherwise call `transport.prepare()`, then `session.start()`, set the mode to `'share'`, call `platform.keepAwake(true)`, and open `#sharePanel`.
- [ ] **Step 2:** `#sharePanel` sits inside the header, under row 2. It shows:
  - `You appear as <name> <code>`.
  - The people list, one row per person: `Name ABC`, link chips with the best one marked, the estimate for the pending send, and `needs update` when it applies. Tapping a row nominates or un-nominates it.
  - The unavailable links with their reasons.
  - **Stop sharing**.

  Phone `onPause` and Stop sharing call `stopSharing()`, release keep-awake and clear the mode. The PC doesn't stop on minimise (the desktop platform's `onPause` only flushes). The back button closes the share panel (collapses it) without stopping share mode; add it to the `platform.onBack` order after dialogs and the Tags page.
- [ ] **Step 3:** While the mode is `'share'` and at least one person is nominated:
  - Show the `.shareit` icon next to the pencil; it sends that note.
  - The Tags page or panel shows **Send N notes** (`taggedItems`) and **Send everything (N notes)**.
- [ ] **Step 4:** Incoming `offer` opens `#acceptDlg` with the spec wording: `<from> wants to send you <count> notes (<size>). <identical> of them you already have (identical) and won't be added.` Buttons: **Accept**, **Decline**. A `received` event calls `addToPile`, then `changed()`, and updates the menu count.
- [ ] **Step 5:** Progress bars:
  - `#progressStack` sits fixed at the bottom centre above the + button: one bar per transfer, `Sending to Sam QX4 · 1:20 left` or `Receiving from …`.
  - On finish it shows the result text for 4 s (`Sent 12 of 12 to Sam QX4`, `Sam QX4 declined`, `Stopped: 12 of 340 received`, `3 were already there`), then removes it.
- [ ] **Step 6:** An `update` event shows the spec section 7 prompts:
  - With `canSendApk` on Android: an APK transfer, then `installApk`.
  - Otherwise: the `https://github.com/ArielMRodgers/organiser/releases` link through `window.open` (the desktop shell opens it externally).
- [ ] **Step 7:** Browser check with **two preview tabs**:
  - both share, find each other, nominate;
  - send a single note, tags and everything;
  - accept and decline;
  - progress bars, and the received notes in the review pile;
  - an identical note is skipped;
  - Stop sharing.

  Run `npm test`. **Commit** `feat: share mode, people list, sending, accept and progress`.

### Task 7: PC transports (Electron)

**Files:**
- Create: `desktop/lan.js`, `tests/desktop-lan.test.js`, `www/js/share/desktop-transport.js`
- Modify: `desktop/main.js`, `desktop/preload.cjs`, `www/js/platform.js`

**Interfaces:**
- **Consumes:** the Transport interface (Task 5).
- **`desktop/lan.js`** (main process, Node only):
  - `createLan({advert, port = 0}) → {start(), stop(), connect(peerId) → connId, send(connId, buf), close(connId), on(ev, cb)}`.
  - Discovery: DNS-SD service `_organiser._tcp.local`, with TXT keys `fp`, `name`, `code`, `proto`, `app`, `platform`. It uses a minimal mDNS responder and querier on `dgram` multicast `224.0.0.251:5353`, so there's no npm dependency. If that proves unworkable, `bonjour-service` is the fallback (MIT, pure JS); note the choice in the commit.
  - Framing on TCP: 4-byte length-prefixed messages.
- **Preload:** exposes `organiserDesktop.lan.*` over IPC.
- **`desktop-transport.js`:** combines LAN (through IPC) and BLE through `navigator.bluetooth.requestDevice({filters:[{services:[SHARE_SERVICE_UUID]}]})`.
  - Its `select-bluetooth-device` handler in `main.js` picks the device whose name contains the fingerprint prefix the renderer asked for. BLE devices are found during scanning through `requestDevice` being called with `acceptAllDevices:false`, and the main handler forwards the device list to the renderer as `found` events. A scan runs every 10 s while sharing.
  - The BLE GATT layout is shared with Task 8: service `SHARE_SERVICE_UUID = 'a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a10'`; characteristic `RX` (the PC writes with response, chunks ≤ 180 bytes) `…9a11`; characteristic `TX` (the phone notifies) `…9a12`; characteristic `INFO` (read: advert JSON) `…9a13`. Framing over the chunks: the same 4-byte length prefix.

- [ ] **Step 1: Write the failing test** `tests/desktop-lan.test.js`: two `createLan` instances on loopback discover each other within 3 s (TXT round-trips), connect, and exchange a 5 MB message intact.
- [ ] **Step 2:** Run `npm test`. Expected: it fails.
- [ ] **Step 3:** Implement `lan.js`, the IPC wiring and `desktop-transport.js`.
- [ ] **Step 4:** Run `npm test`. Expected: it passes. Then `cd desktop`, `npm start` with `ORGANISER_USER_DATA` set to a scratch folder, plus a second instance with another scratch folder: they find each other over LAN, and a send completes into the review pile.
- [ ] **Step 5: Commit** `feat: PC sharing over LAN and Bluetooth`.

### Task 8: Android plugin (Nearby, LAN, BLE peripheral, background service, APK)

**Prerequisite (ask the owner at the start of this task):** compiling needs the Android SDK. Either:
- install the free Android command-line tools locally (platform 37, build-tools, about 1.5 GB) and build with `cd android; .\gradlew assembleDebug`, or
- with the owner's OK, push the branch and let CI build.

**Files:**
- Create, under `android/app/src/main/java/nz/ariel/organiser/share/`: `SharePlugin.java`, `NearbyLink.java`, `LanLink.java`, `BleLink.java`, `ShareService.java`, `ApkTool.java`; and `www/js/share/native-transport.js`.
- Modify:
  - `android/app/build.gradle`: `implementation 'com.google.android.gms:play-services-nearby:<latest>'`.
  - `AndroidManifest.xml`: the permissions in the spec's Permissions section, with `android:maxSdkVersion`/`usesPermissionFlags="neverForLocation"` where appropriate; the `ShareService` with `foregroundServiceType="connectedDevice"`; and a `FileProvider`.
  - `MainActivity.java`: register the plugin.
  - `www/js/platform.js`.

**Interfaces:**
- **Consumes:** the Transport interface (Task 5) and the GATT layout (Task 7).
- **The plugin's JS-facing methods** mirror the Transport: `links`, `prepare`, `start`, `stop`, `connect`, `send` (base64 payload), `close`, `background`, `ownApk` (base64), `installApk`. Plus listeners: `found`, `lost`, `incoming`, `data`, `closed`.
- **Nearby:**
  - Strategy `P2P_CLUSTER`, service id `nz.ariel.organiser.share`.
  - The endpoint name is the advert JSON (compact).
  - Payloads are `BYTES`, falling back to `STREAM` above 32 KB.
  - `found.wifi` is true once a bandwidth upgrade to Wi-Fi has been reported.
  - `links().nearby.ok` is false with reason `Google Play services not available` when `GoogleApiAvailability` says so.
- **LAN:** `NsdManager` register/discover `_organiser._tcp`, with TXT matching Task 7, plus a TCP server/client and the same framing.
- **BLE:** a GATT server with the Task 7 layout. It advertises the service UUID plus the first 8 hex digits of `fp` in the service data.
- **`prepare()`:**
  - Requests the runtime permissions for the running SDK level (spec Permissions section, including `ACCESS_LOCAL_NETWORK` on 37+ and `POST_NOTIFICATIONS` on 33+).
  - Shows `BluetoothAdapter.ACTION_REQUEST_ENABLE` if Bluetooth is off, and `Settings.Panel.ACTION_WIFI` if Wi-Fi is off.
  - Resolves once the user returns. Refusals become `links()` reasons, for example `Bluetooth permission refused`.
- **`background(text)`:** starts or updates `ShareService` with an ongoing notification showing `text`; `null` stops it.
- **`ownApk()`:** reads `getApplicationInfo().sourceDir`. **`installApk(b64)`:** writes it to the cache, then `ACTION_VIEW` through FileProvider (asking for `REQUEST_INSTALL_PACKAGES` approval if needed).

- [ ] **Step 1:** Settle the prerequisite with the owner. Confirm against the current Nearby Connections and Android docs (Context7 or the web) for:
  - the permission list per SDK level;
  - the foreground service type for Android 14+;
  - the latest `play-services-nearby` version.

  Record any deviations from the spec in the commit message.
- [ ] **Step 2:** Implement the plugin and `native-transport.js`. Wire `platform.js` so native uses it.
- [ ] **Step 3:** Run `npx cap sync android`, then the build. Expected: BUILD SUCCESSFUL and no lint errors that block the release build. Run `npm test`. Expected: all pass.
- [ ] **Step 4: Commit** `feat: Android sharing over Nearby, LAN and Bluetooth`.

### Task 9: Version, docs, and the on-device checklist

**Files:** Modify `package.json` (`version` → `2.0.0`), `desktop/package.json` (same), `docs/current.md`, `docs/android-guide.md`, `docs/windows-guide.md`

- [ ] **Step 1:** Bump the versions. Write the guides' "Sharing" and "Notes to review" sections in plain language.
- [ ] **Step 2:** In `docs/current.md`, describe v2.0.0, plus the on-device checklist from the spec's Testing section:
  - phone ↔ phone over Nearby (needs a second phone);
  - phone ↔ PC over LAN and over BLE;
  - the permission prompts on Android 15;
  - a background transfer with the notification;
  - the APK update offer;
  - the Windows Firewall prompt.
- [ ] **Step 3:** Run `npm test`. Expected: all pass. **Commit** `chore: v2.0.0`.
- [ ] **Step 4:** Hand over to the owner: they decide on the merge to main, the push and the `v2.0.0` tag.
