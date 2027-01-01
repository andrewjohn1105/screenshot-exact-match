# RailKural — Final Release Acceptance Report

**Report date:** 2027-01-01  
**Project:** RailKural — The Voice of Every Station  
**Production URL:** https://railkural.onrender.com  
**Repository:** andrewjohn1105/screenshot-exact-match  
**Production branch:** `phase-7-work`

## Executive summary

RailKural's tested core workflows have received positive manual acceptance from the user. The automated build, test, and browser-smoke evidence recorded in the release QA checklist is passing. The user has confirmed natural-sounding Tamil, Hindi, and English announcement playback; real 3D train movement; all five camera views and automatic camera cycling; multilingual LED-board switching; Chrome PWA installation; installed-app offline playback; reconnection; and refreshed content after reopening the installed app.

**Release status: core workflows accepted by the user and the latest production deployment verified live.** This is not a claim of exhaustive certification across every browser, device, GPU driver, or authenticated production-admin workflow.

## Confirmed working

- Tamil, Hindi, and English announcement playback; user reports that the voice sounds natural.
- Train visibly animates in real 3D on the user's device.
- All five manual camera views and automatic camera cycling.
- LED boards change language with Tamil, Hindi, and English selection.
- Chrome PWA installation and standalone launch.
- Installed-app offline playback of the intro chime and a previously generated announcement.
- Reconnection after offline playback.
- Installed-app update/reopen with refreshed content.
- User-reported acceptance of the announcement playback audit, admin security audit, and PWA/device-compatibility checks.
- Automated Chromium checks recorded in the QA checklist: public routes, preferences persistence, offline cached route/audio range response, PWA manifest/icons, synthetic authorization-denial cases, simulated WebGL context restoration, and 2.5D fallback.
- Automated CI evidence: production build, test suite, and ESLint passed on the cited candidate revisions and latest production commit.

## Evidence and limitations

See [release-browser-qa.md](release-browser-qa.md) for the detailed test history, workflow links, browser evidence artifact, and user confirmations.

The following distinctions remain important:

- Synthetic WebGL context-loss/restoration in Chromium passed; this is not the same as proving recovery from a real GPU-driver failure.
- Automated admin denial tests use synthetic sessions. The user has reported acceptance of the admin security audit, but automated checks did not use real production credentials or perform protected production mutations.
- Fine-grained LED text legibility and exact synchronization with spoken audio have not been independently measured.
- Exhaustive PWA update/rollback permutations and every browser/device combination have not been exhaustively tested.
- Automatic camera cycling is user-confirmed; the automated timing test is not represented as a passed wall-clock browser assertion.

## Production and change control

- Production is configured to auto-deploy from `phase-7-work`.
- Latest production commit: `c29c7cc8848c29c0a9f2d90f657fc8997643c36a` (PR #39).
- Latest Render deployment: `dep-dcrccsijnfac73990b00`; Render reports terminal status **live**, completed 2026-12-31T21:18:39Z.
- PR #39 was approved and squash-merged. It updated release documentation only; it did not change application runtime code, production configuration, secrets, database records, or billing settings.
- GitHub Actions production-commit CI run [53039792233](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53039792233) completed successfully. Its Build, test and lint job passed dependency installation, production build/route generation, tests, and ESLint.
- A recent Render error/fatal application-log query returned no entries. A separate recent request-log query returned no entries, so that query does not independently prove public HTTP reachability.
- No Sarvam provider requests were made during the recorded QA work; no provider usage was incurred.

## Release decision

The user has accepted the tested core workflows, and the latest production deployment is live with successful CI. Remaining real-world checks are explicitly documented above and in the browser QA checklist. Any future production change still requires the user's explicit approval because `phase-7-work` auto-deploys to production.

---
*Prepared from the repository's release QA record, GitHub Actions evidence, read-only Render deployment checks, and the user's explicit confirmations.*
