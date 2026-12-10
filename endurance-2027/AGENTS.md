# Endurance 2027

A mobile-first, static training planner for two endurance events. Serve this directory as a GitHub Pages subpath; no build or server required.

## Scope
- Home: season roadmap, event dates, summary.
- Training: week navigation, planned vs completed sessions, workout logs, strength routines.
- Fuel: session carbohydrate, fluid and tolerance notes.
- Recovery: optional perceived energy, fatigue, sleep.
- Progress: logged weekly minutes and workout history.
- Admin: profile, travel availability, gear checklist, JSON backup/import.
- Plan starts 2026-12-14, GFNY target 2027-05-16, El Cruce provisional December 2027. Race dates should be verified before changes.
- Travel substitutions and training volume are conservative illustrative rules, not individualized medical or coaching advice. No automatic adjustment from profile or health data yet.

## Development rules
- Scope changes to endurance-2027/ only. Do not change root workflows or other projects.
- Public repository: never commit personal profiles, travel dates, health data, workout exports, secrets, credentials, or identifiable configuration. Never ask users to commit backups.
- The shared Pages deployment is a local demo for synthetic data. Production uses a private Google spreadsheet through Google OAuth and a dedicated Pages origin. See DEPLOYMENT.md for setup, backups, and recovery.
- Keep OAuth access tokens in memory, preserve offline pending changes, and keep service-worker caching scoped to local assets. The browser uses Google Identity Services only for opt-in cloud authentication.
- Preserve the schema and support migrations, validate imports, avoid inserting untrusted text as HTML.
- Prioritize iPhone Safari, accessibility, offline-friendly design and robust error handling.
- Before merging: test a normal browser, mobile viewport, navigation, logging multiple sessions, date boundaries, trips, storage failures and backup round trip. Add automated tests as the app evolves.
- Future work: explicit planned vs actual charts, editable schedule and race dates, adjustable travel availability, safe re-entry after travel, configurable progression gates, PWA manifest/service worker/icons with scope limited to this folder, calendar export. Health/Garmin connections require separate authorization and actual integration; do not imply automatic sync.
- Training prescriptions should be reviewed by the athlete and qualified coach; prioritize consistency, recovery and a sustainable social/work schedule. Do not make aggressive load changes automatically or diagnose health issues.

## Usage
Open index.html via a normal web browser. For local testing, run a static HTTP server from the repository root (e.g. python -m http.server 8000) and visit /endurance-2027/. On GitHub Pages, use the same project subpath. Install on iOS from Safari’s Share → Add to Home Screen menu. Open it online once for offline use. Increment the cache version in sw.js whenever the app shell changes. Close all running app tabs or windows to let a downloaded update activate.

Profile and travel settings may be added manually or imported as a local JSON backup. Export regularly. Import replaces the current local records. The previous HTML prototype format is not automatically migrated.


## Regression tests

Run `node endurance-2027/smoke.cjs` with Playwright available to Node and a Chromium browser installed. Set `CHROMIUM_PATH` to use an existing system Chromium. The suite starts a loopback server and uses synthetic fixtures for iPhone 13 emulation and desktop Chromium. The static demo has no external runtime dependencies. For cloud sync and backup regression tests, see DEPLOYMENT.md.
