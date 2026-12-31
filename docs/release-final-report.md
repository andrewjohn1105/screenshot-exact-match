# RailKural — Final Release Acceptance Report

**Report date:** 2026-12-31  
**Project:** RailKural — The Voice of Every Station  
**Production URL:** https://railkural.onrender.com  
**Repository:** andrewjohn1105/screenshot-exact-match  
**Production branch:** `phase-7-work`

## Executive summary

RailKural's core user-facing experience has received positive manual acceptance from the user, and the automated build, test, and browser-smoke evidence recorded in the release QA checklist is passing. The user has confirmed that multilingual announcement playback sounds natural, the train animation and camera controls work, automatic camera cycling works, LED language switching works, and the PWA installation/offline playback/update-reopen flows work. The user has also confirmed that the announcement playback, admin security, and PWA/device-compatibility audit areas are working.

**Release status: functionally accepted by the user for the tested workflows; final deployment sign-off remains subject to the explicitly listed residual checks and merge approval.**

## Confirmed working

- Tamil, Hindi, and English announcement playback; natural-sounding voice.
- Train visibly animates in real 3D on the user's device.
- All five manual camera views.
- Automatic camera cycling (manual user confirmation).
- LED boards change language with Tamil, Hindi, and English selection.
- Chrome PWA installation and standalone launch.
- Installed-app offline playback of the intro chime and a previously generated announcement.
- Reconnection after offline playback.
- Installed-app update/reopen with refreshed content.
- User-reported acceptance of the announcement playback audit, admin security audit, and PWA/device-compatibility checks.
- Automated Chromium checks recorded in the QA checklist: public routes, preferences persistence, offline cached route/audio range response, PWA manifest/icons, synthetic authorization-denial cases, simulated WebGL context restoration, and 2.5D fallback.
- Automated CI evidence recorded in the QA checklist: production build, test suite, and ESLint passed on the cited candidate revisions.

## Evidence and limitations

See [release-browser-qa.md](release-browser-qa.md) for the detailed test history, workflow links, browser evidence artifact, and user confirmations.

The following distinctions remain important:
- Synthetic WebGL context-loss/restoration in Chromium passed; this is not the same as proving recovery from a real GPU-driver failure.
- Automated admin denial tests use synthetic sessions. The report records the user's acceptance of the admin security audit, but no real production credentials or protected production mutations were used in the automated checks.
- Fine-grained LED text legibility and exact synchronization with spoken audio have not been independently measured.
- Exhaustive PWA update/rollback permutations and every browser/device combination have not been exhaustively tested.
- The automatic camera-cycle manual confirmation is recorded; the automated timing test is not represented as passed unless a successful run is linked in the QA checklist.

## Production and change control

- Production is configured to auto-deploy from `phase-7-work`.
- The latest confirmed production deployment is commit `dabb46a7a75b323a2bec5d32575a41d3dd0c6a5c` (PR #38), deployed by Render as `dep-dcra476c6qcc73ef5e60`; Render reports the deployment `live`.
- PR #38 was approved, squash-merged into `phase-7-work`, and automatically deployed. Its changes are QA tests and documentation only; no application runtime code was changed.
- Post-deployment read-only checks confirm the service is not suspended and the latest error-level application-log query returned no entries.
- No production secrets, configuration, database records, or billing settings were changed. No Sarvam provider requests were made during the recorded QA work; no provider usage was incurred.

## Release decision

RailKural's tested core workflows are accepted by the user. PR #38 has now been explicitly approved, merged, and deployed. Further production changes still require the user's explicit approval because `phase-7-work` auto-deploys to production.

This report does not claim exhaustive certification across all browsers, devices, GPU drivers, or authenticated production-admin operations. Any future production change should follow the same approval boundary and receive a post-deployment health check.

---
*Prepared from the repository's release QA record and the user's explicit confirmations dated 2026-12-31.*
