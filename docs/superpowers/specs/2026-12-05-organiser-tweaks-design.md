# Organiser: reading and layout tweaks (design)

Date: 2026-12-05
Status: approved 2026-12-05
Applies to: shared `www/` code, so both the phone (Android) and the PC (Windows) apps get it.

## Why

Found while using v1.0.0 on the phone to learn Kung Fu moves. Notes are mostly step-by-step descriptions of a move (a typical note is ~270 characters; the longest is ~3,200). Long paragraphs are hard to follow when you keep looking away from the screen to try the move. The cards also waste vertical space.

## Changes (each agreed with the owner)

1. **Tags at the top, as a thin line.** The tag chips move to directly under the title. They keep the same font size and colours, but most of their padding and height goes, so the row is about half as tall. They wrap if they don't fit. Tapping a tag still filters.
2. **Edit becomes a pencil icon.** It stays top-right, as an inline SVG pencil with `aria-label="Edit"`, and keeps a tap area of at least 40 px.
3. **Readable notes**, in two parts.
   - **A. Card text:** note text ~18 px, line-height ~1.65, a clear gap between paragraphs (blank lines in the text become paragraph gaps), and line length capped at ~65 characters on wide screens. The note text itself is never altered.
   - **B. Read view:** tapping a note card's body (title or text, but not a tag, the pencil or a picture) opens a full-screen Read view. It shows the title and the note split into paragraphs, with large text (~22 px). One paragraph at a time is highlighted and scrolled to the middle, and the others are dimmed but readable. Big **Back** / **Next** buttons sit at the bottom, a swipe left or right does the same, and a close button sits top-right. The phone's back button closes it. **The screen stays awake** while Read is open.
     - **Pictures:** the note's pictures appear as a horizontal strip under the title, larger than on the card. Tapping one opens the existing lightbox over the Read view, and closing the lightbox returns to the same paragraph.
     - Paragraph split: one or more blank lines. If a note has no blank lines but has line breaks, each line counts as a paragraph.
4. **Last-edited line.** A small, faint line at the bottom of each card: `Last edited by Alex · 12/11/2027` (day/month/year). With no name set, or for notes saved before this version with no name, it shows `Last edited 12/11/2027`. The word "author" is never used.
5. **☰ menu, with Settings.** A ☰ button at the right of the header opens a small menu. **Settings** is the first item; the menu is a list so later items can be added under it. Settings has one field so far: **Your name**.

## Data

- Items gain an optional `editedBy` string, set to the current name each time an item is created or saved. `updated` keeps its meaning. `normalize()` keeps `editedBy` when it's a string and drops it otherwise. Old backups import unchanged (no `editedBy`). The format otherwise stays `{app, version:1, title, items[], colors[], tagColors{}}`, so v1.0.0 can still read new backups (it ignores the extra field).
- **"Your name" is a device setting, not library data.** It's stored in `localStorage` (key `organiser-settings`), which survives restarts on Android, Windows and the browser. Why not in the library: the planned sharing round means several people may edit one library, each with their own name.
- **Backfill:** the first time a name is saved in Settings, every item with no `editedBy` gets that name, and `updated` is **not** changed. This is a one-time effect per item: notes that already have a name keep it. That's how the owner's existing 92 notes become "Alex" without being opened and resaved.
- Merge on import keeps its rule (newer `updated` wins). An imported item brings its own `editedBy` with it.

## Platform pieces

- **Keep screen awake:** a new `platform.keepAwake(on: boolean)`.
  - Android: the `@capacitor-community/keep-awake` plugin (v8.0.1, which supports Capacitor ≥ 8). It's free.
  - Windows and browser: the Screen Wake Lock API (`navigator.wakeLock`), which Chromium and Electron support. If it isn't available, Read still works but the screen may sleep.
- **Back button:** the Read view and the ☰ menu join the "close the topmost open thing" logic.

## Non-goals

- Text formatting such as bold, lists or numbered steps. The text stays plain.
- Moving Import and Export into the ☰ menu (not asked for).
- The deferred minor issues from v1.0.0.

## Anti-goals

- Changing any note's text or edit date as a side effect, beyond the agreed `editedBy` backfill.
- Making tags too small to tap reliably on the phone. If the thin row proves hard to tap, keep the height and trim only the padding.

## Testing

- Automated: `normalize` keeps or drops `editedBy`; the backfill fills only items without `editedBy` and leaves `updated` untouched; the paragraph split (blank lines, single lines, a single paragraph, empty text); the date format `dd/mm/yyyy`.
- Browser preview: card layout, the pencil, the menu and Settings, Read view navigation by buttons and keys, the last-edited line.
- On the phone (new APK): tag tap targets, the Read view with the screen staying awake, the back button closing Read and the menu, swipe in Read. On Windows: Read and the menu.

## Release

The next version covers both apps (v1.2.0), built from one tag as the Windows round set up.

## Left to the builder

- Exact sizes and spacing within the stated ranges; the icon artwork.
- The Read view's markup (a full-screen `<dialog>` fits the existing pattern).
- The Settings dialog layout.
