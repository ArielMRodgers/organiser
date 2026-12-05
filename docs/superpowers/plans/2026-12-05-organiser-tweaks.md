# Organiser Reading and Layout Tweaks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thin tag row at the top of each card, a pencil edit button, readable notes with a full-screen Read view that keeps the screen awake, a "Last edited by" line, and a ☰ menu with a Settings dialog holding "Your name". All of it lives in the shared `www/` code, so both the phone and the PC get it.

**Architecture:** Pure logic (the `editedBy` field, backfill, date format, paragraph split, settings storage) goes in small tested modules. UI changes go in `www/js/app.js`, `www/index.html` and `www/css/app.css`. Keeping the screen awake is a new `platform.keepAwake(on)`: the Capacitor keep-awake plugin on Android, the Screen Wake Lock API elsewhere.

**Tech Stack:** Plain ES modules, Node test runner, Capacitor 9 plus `@capacitor-community/keep-awake@8.0.1`, Electron (no change on its side).

**Spec:** `docs/superpowers/specs/2026-12-05-organiser-tweaks-design.md`

## Global Constraints

- The data format stays `{app, version:1, title, items[], colors[], tagColors{}}`. The only addition is an optional `items[].editedBy` string. Old backups import unchanged.
- "Your name" is a device setting in `localStorage['organiser-settings']`, never in the library.
- The word "author" never appears in the UI. The line reads `Last edited by <name> · dd/mm/yyyy`, or `Last edited dd/mm/yyyy` when there's no name.
- The backfill never changes `updated` or any note's text.
- No new framework or bundler. The plugin is accessed via `window.Capacitor.Plugins.KeepAwake`.
- Comments only for a non-obvious why.
- Never push or tag without Ariel's direction.

## Review Focus

1. **Tapping a tag or the pencil must not also open the Read view.** Only the title and the note text open it. Covered by the browser check in Task 3.
2. **Lightbox opened from inside the Read view:** closing it (✕ or back) returns to Read at the same paragraph. Covered by the browser check in Task 4 (the lightbox must come after `readDlg` in the DOM).
3. **A note with no text or one paragraph:** Read still opens, and Next/Back are disabled at the ends. Covered by the `splitParagraphs` tests and the Task 4 check.
4. **The screen must not stay awake after Read closes**, whether closed by ✕, back, or the app going to the background. Covered by the Task 4 check that `keepAwake(false)` runs on the dialog's `close` event.
5. **Setting a name a second time** must not overwrite names already on notes. Covered by the backfill test in Task 1.

---

### Task 1: Pure logic with tests

**Files:**
- Modify: `www/js/data.js`
- Create: `www/js/text.js`, `www/js/settings.js`, `tests/text.test.js`, `tests/settings.test.js`
- Test: `tests/data.test.js`

**Interfaces:**
- Produces:
  - `data.js`: `normalize` keeps `editedBy` when it's a non-empty string, and otherwise omits the key. `backfillEditedBy(data, name): number` sets `editedBy = name` on items without one, leaves `updated` untouched, returns the count, and mutates `data`.
  - `text.js`: `formatDate(ms: number): string` returns `'dd/mm/yyyy'` in local time. `splitParagraphs(text: string): string[]` splits on lines that are blank or whitespace-only. If that gives one chunk and the text contains `\n`, it splits on `\n` instead. It trims each piece and drops empty ones.
  - `settings.js`: `loadSettings(store = localStorage): {name: string}` returns `{name:''}` when the key is missing or the JSON is damaged. `saveSettings(s, store = localStorage): void`.

- [ ] **Step 1: Write failing tests.**
  - `normalize keeps editedBy`: `{title:'x', editedBy:'Ariel'}` gives `'Ariel'`; `editedBy: 5` gives `undefined`; `''` gives `undefined`.
  - `backfill fills only missing and keeps updated`: items `[{editedBy:'Sam', updated:5},{updated:7}]` with `'Ariel'` return `1`; the second item becomes `'Ariel'` with `updated` still `7`, and the first stays `'Sam'`.
  - `formatDate`: `new Date(2027, 10, 12).getTime()` gives `'12/11/2027'`; `new Date(2026, 0, 3)` gives `'03/01/2026'`.
  - `splitParagraphs`:
    - `'A\n\nB\n \n\nC'` gives `['A','B','C']`
    - `'one\ntwo'` gives `['one','two']`
    - `'single'` gives `['single']`
    - `''` gives `[]`
    - `'A\nstill A\n\nB'` gives `['A\nstill A','B']`
  - `settings`, with a fake store `{getItem, setItem}`: missing gives `{name:''}`; damaged `'{'` gives `{name:''}`; saving then loading round-trips `{name:'Ariel'}`.
- [ ] **Step 2:** `npm test`. Expected: the new tests fail (missing exports or modules).
- [ ] **Step 3:** Implement the code.
- [ ] **Step 4:** `npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: editedBy, backfill, date and paragraph helpers, device settings`.

### Task 2: Card layout: thin tags, pencil, readable notes, last-edited line

**Files:** Modify `www/js/app.js` (render cards; `saveEdit`), `www/css/app.css`

**Interfaces:** Consumes `formatDate`, `loadSettings` (Task 1).

- [ ] **Step 1:** Change the card order to:
  1. `h3`, holding the title and a pencil button: an inline SVG, `aria-label="Edit"`, class `btn icon`, at least 40×40.
  2. `.chips.thin`, the tags.
  3. The gallery.
  4. `.notes`.
  5. `.edited`, the last-edited line.

  Click handlers on the chips and the pencil call `e.stopPropagation()`.
- [ ] **Step 2:** CSS:
  - `.chips.thin .chip`: same font size, padding `0 8px`, `min-height:22px`, `line-height:22px`, chips gap `4px`, row margin `2px 0 8px`.
  - `.card .notes`: `font-size:1.125rem`, `line-height:1.65`, `max-width:65ch`.
  - Paragraph gaps: render notes as one `<p>` per `splitParagraphs` piece, `p{margin:0 0 .8em}`, keeping `white-space:pre-wrap` inside each `p` for single line breaks.
  - `.edited`: `font-size:.75rem`, `color:var(--muted)`, `margin-top:8px`.
- [ ] **Step 3:** `saveEdit` sets `editedBy = loadSettings().name || undefined` on create and edit. Omit the key when it's empty.
- [ ] **Step 4: Browser check** at a phone width (`resize_window` mobile): the tags sit under the title in one thin row, the pencil shows, paragraphs have gaps, the last-edited line reads `Last edited dd/mm/yyyy`, and tapping a tag still filters.
- [ ] **Step 5:** `npm test` passes. **Commit** `feat: thin tags under title, pencil edit, readable notes, last-edited line`.

### Task 3: ☰ menu and Settings

**Files:** Modify `www/index.html`, `www/js/app.js`, `www/css/app.css`

**Interfaces:** Consumes `loadSettings`, `saveSettings`, `backfillEditedBy` (Task 1).

- [ ] **Step 1:** Header: add `<button class="btn icon" id="menuBtn" aria-label="Menu" aria-haspopup="menu">☰</button>` as the last item in `.actions`. Add `<dialog id="menuDlg" class="menu">` holding a list with one item, **Settings** (`#menuSettings`). The dialog closes on backdrop click and is placed top-right under the header.
- [ ] **Step 2:** `<dialog id="settingsDlg">` with a form holding a **Your name** text input (`#setName`, `autocomplete="name"`), plus Cancel and Save. On Save: trim the name, save it with `saveSettings`. If it's non-empty, run `backfillEditedBy(data, name)`, and when that returns a count above 0, call `changed()`. Close the dialog.
- [ ] **Step 3:** DOM order for the back-button rule: `menuDlg`, `settingsDlg`, then (in Task 4) `readDlg`, then `lightbox` stays last.
- [ ] **Step 4: Browser check:**
  - ☰ opens the menu, and Settings opens the dialog.
  - Save "Ariel": every card shows `Last edited by Ariel · …`, and the dates don't change (compare before and after).
  - Change the name to "Sam": existing cards still say Ariel. Edit one card and it now says Sam.
  - Reload: the name stays.
  - Tap a tag and tap the pencil: neither opens Read (Read arrives in Task 4; recheck there).
- [ ] **Step 5:** `npm test` passes. **Commit** `feat: menu with Settings and "Your name", one-time backfill`.

### Task 4: Read view and keep-awake

**Files:**
- Modify: `www/index.html`, `www/js/app.js`, `www/js/platform.js`, `www/css/app.css`, `package.json`
- Generated: `android/` (via sync)

**Interfaces:**
- Consumes: `splitParagraphs` (Task 1), `openLightbox(id, i)` (existing).
- Produces: `platform.keepAwake(on: boolean): Promise<void>` on every platform. Errors are swallowed, because a screen that sleeps isn't worth an error message.

- [ ] **Step 1:** `npm i @capacitor-community/keep-awake@8.0.1`.
  - Native: `on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()`.
  - Browser and desktop: hold a `navigator.wakeLock.request('screen')` sentinel and release it when off. Re-request on `visibilitychange` back to visible while still on, because the browser drops the lock when the page is hidden.
- [ ] **Step 2:** `<dialog id="readDlg" class="read">`, full screen like the lightbox, but using the panel colours. It holds:
  - a close ✕ (top-right, inside the safe area)
  - the title
  - a picture strip (the note's images, about 220 px tall, scrolling sideways; tapping one calls `openLightbox(it.id, i)`)
  - a paragraph list (`font-size:1.375rem`, `line-height:1.6`; the current paragraph at full opacity with an accent left border, the others at `opacity:.45`)
  - a bottom bar with large **Back** and **Next** buttons (at least 56 px tall), disabled at the ends.

  It sits in the DOM before `#lightbox`.
- [ ] **Step 3:** Behaviour:
  - Opening: clicking the card's `h3` text or `.notes` calls `openRead(it)`, which sets index 0, renders, `showModal()`, then `platform.keepAwake(true)`.
  - Moving: Next and Back change the index and `scrollIntoView({block:'center', behavior:'smooth'})` the current paragraph. Tapping a paragraph makes it current. ArrowRight, ArrowLeft and PageDown/PageUp move. A horizontal swipe over 50 px moves.
  - A note with no paragraphs shows "No text in this note." with both buttons disabled.
  - The dialog's `close` event calls `platform.keepAwake(false)`.
  - `platform.onPause` also releases the wake lock (re-acquired on resume only if Read is still open).
- [ ] **Step 4:** `npx cap sync android`. Expected: the plugins listed include `@capacitor-community/keep-awake@8.0.1`.
- [ ] **Step 5: Browser check:**
  - Open Read from a long note: the title, pictures and paragraphs show, the first paragraph is highlighted, Next and Back move, and the buttons are disabled at the ends.
  - Open a picture from Read, close the lightbox: back in Read at the same paragraph.
  - Tap a tag or the pencil on a card: Read does not open.
  - Close Read: `navigator.wakeLock` has been released (log it in the check).
  - A note with one paragraph or no text: no errors.
  - No console errors throughout.
- [ ] **Step 6:** `npm test` passes. **Commit** `feat: Read view with paragraph stepping, pictures and keep-awake`.

### Task 5: Version and docs

**Files:** Modify `package.json` (`version` to `1.2.0`), `docs/current.md`

- [ ] **Step 1:** Bump the version. `docs/current.md`: describe the v1.2.0 changes and the on-device checks still to run:
  - Tag tap targets.
  - In Read, the screen stays awake for longer than the phone's normal sleep timeout.
  - Back closes Read and the menu.
  - Swipe works in Read.
  - Settings backfills 92 notes as "Ariel".
  - On Windows: Read and the menu.
- [ ] **Step 2:** `npm test` passes. **Commit** `chore: v1.2.0`.
- [ ] **Step 3:** Hand over: Ariel decides when to push and tag `v1.2.0`. That builds both the APK and the Windows installer.
