# RailKural — Final Release Acceptance Report

**Report date:** 2027-01-02  
**Project:** RailKural — The Voice of Every Station  
**Production URL:** https://railkural.onrender.com  
**Repository:** andrewjohn1105/screenshot-exact-match  
**Production branch:** `phase-7-work`

## Executive summary

RailKural's tested core workflows have received positive manual acceptance from the user, including a final confirmation after the latest dependency release that everything works fine. The automated build, test, production-server smoke test, and CodeQL evidence for the latest production commit all passed. The user has confirmed natural-sounding Tamil, Hindi, and English announcement playback; real 3D train movement; all five camera views and automatic camera cycling; multilingual LED-board switching; Chrome PWA installation; installed-app offline playback; reconnection; and refreshed content after reopening the installed app.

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
- Latest production commit: `14d495499ebebcb8652d8b7a228c863048236be2` (PR #50).
- Latest Render deployment: `dep-dcrvgn67bikc73f5hnm0`; Render reports terminal status **live**, completed 2027-01-01T19:03:59Z (2027-01-02 00:33:59 IST).
- PR #50 was approved and squash-merged after its CI, Chromium browser-smoke, and CodeQL checks passed. It promoted validated dependency updates (Radix Switch 1.4.8, Radix Tooltip 1.5.3, Recharts 3.11.3, ESLint 10.17.0, Nitro 3.0.26122300) and added a production-server smoke test to CI. No application feature source, production secrets, database records, Render environment variables, or billing settings were changed.
- GitHub Actions post-merge CI run [53184825852](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184825852) completed successfully. Production build/route generation, production-server/service-worker/audio-range smoke test, full test suite, and ESLint all passed.
- GitHub Actions CodeQL run [53184825583](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184825583) completed successfully.
- Render service remains on `phase-7-work`, auto-deploy enabled, Free plan, and not suspended. The application startup log confirms it is listening on port 10000. A post-deployment error/fatal application-log query returned no entries; an empty request-log query is not treated as independent proof of public reachability. The user subsequently confirmed the live application works fine.
- No Sarvam provider requests were made during the recorded QA work; no provider usage was incurred.

## Release decision

The user has accepted the tested core workflows, and the latest production deployment is live with successful CI. Remaining real-world checks are explicitly documented above and in the browser QA checklist. Any future production change still requires the user's explicit approval because `phase-7-work` auto-deploys to production.

---
*Prepared from the repository's release QA record, GitHub Actions evidence, read-only Render deployment checks, and the user's explicit confirmations.*
