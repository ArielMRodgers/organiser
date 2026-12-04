# Organiser: current state

**Updated:** 2026-12-04

## What it is
A tag-based notes organiser (first use: Kung Fu syllabus) built as an Android app with Capacitor 9. Plain HTML/CSS/JS in `www/`, no bundler.

## State
- **v1.0.0 released and installed** on the Redmi Note 14 (Android 15, HyperOS 2). The on-device checklist passed (2026-12-04): insets, import of 92 items, save-on-swipe-away, camera, gallery, back button, share export.
- Auto-save to app-private storage (`library.json`, plus tmp/bak copies). The APK is signed with Ariel's own keystore (he holds the backup; the secrets are in the repo).
- Repo: github.com/ArielMRodgers/organiser (private). GitHub Actions builds a release on every `v*` tag.

## Known minor issues (deferred)
- On a narrow screen, the back button exits the app when the tag side panel is open.
- Camera photos leave full-size JPEGs in the app's Pictures folder.
- Failed saves retry only on the next edit or pause.
- GitHub Actions warns that the v4 versions of checkout, setup-node, setup-java and upload-artifact are deprecated (they run on Node 20). Bump them.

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
