# Organiser: current state

**Updated:** 2026-12-04

## What it is
A tag-based notes organiser (first use: Kung Fu syllabus) built as an Android app with Capacitor 9. Plain HTML/CSS/JS in `www/`, no bundler.

## State
- The Android app is built in code on branch `feat/android`: auto-save to app-private storage (`library.json`, plus tmp/bak copies), share-sheet export, back button, camera, and edge-to-edge insets.
- The GitHub Actions workflow builds a signed release APK. **Not yet run:** it needs the repo and secrets (see `docs/android-guide.md`, steps 1–5).
- Not yet tested on the phone.

## How to work on it
- Tests: `npm test` (Node's built-in runner; covers data parsing/merge and safe saving).
- Browser preview: the `organiser` launch config serves `www/` on port 5190. The browser uses IndexedDB as storage.
- After changing `www/`: `npx cap sync android` (CI does this too).

## Next
1. Ariel: guide steps 1–5, then the on-device checklist in the plan (Task 7, Step 5).
2. Later: Windows app (Electron, same `www/` code, JSON file in Documents).
3. Later: multiple libraries, and phone–PC sync.

## Key files
- Design: `docs/superpowers/specs/2026-12-04-organiser-android-design.md`
- Plan: `docs/superpowers/plans/2026-12-04-organiser-android.md`
