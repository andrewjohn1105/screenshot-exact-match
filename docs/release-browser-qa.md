# RailKural Release Browser QA Checklist

**Status:** Core release workflows are user-accepted and the latest dependency release (PR #50) is merged and deployed. The user confirmed after the latest production deployment: “all works fine.” Earlier unchecked items below identify exhaustive or separately instrumented edge cases that were not independently certified; they do not override the user's acceptance of the working application. Historical deployment entries are retained as a chronological audit trail. PR #35 was approved and squash-merged into `phase-7-work` as commit `2dfce58f9127da5fa7f20583cf3e03d772f4120f` on 2026-12-31. Post-merge CI run [52974040944](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52974040944) completed successfully, including production build/route generation, the test suite, and ESLint. Render deployment `dep-dcr5jrivcj2c73ddephg` for that exact commit is confirmed `live`. A recent Render error-level log query returned no entries. These checks do not establish authenticated admin workflows or every real-device behaviour. User-confirmed audible multilingual playback, visible GPU train animation, Chrome PWA installation, and installed-app offline playback are recorded in the PR #38 follow-up evidence below; the installed PWA update/reopen flow is now user-confirmed; exhaustive update and rollback scenarios remain unverified.

## Completed automated browser evidence

Latest detailed automated browser evidence is from PR #35 head commit `8483f8d015417989b187a44d60936fc08a6b3f08`. CI run [52973209126](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52973209126) passed (32 test files, 296 tests; production build passed; ESLint 0 errors and 10 warnings). Chromium run [52973209103](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52973209103) passed public-route, preference, camera, Train Finder, PWA offline-and-reconnect, simulated unauthenticated admin-boundary, and simulated WebGL-fallback checks. The same tested tree was squash-merged as `2dfce58f9127da5fa7f20583cf3e03d772f4120f`; post-merge CI also passed. A further Chromium smoke run on the documentation-only PR #37 head also passed: [run 52974951381](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52974951381), with [screenshots and diagnostics artifact 18334077483](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52974951381/artifacts/18334077483).

- [x] Latest browser smoke run for PR #35 tested the final candidate tree at `8483f8d015417989b187a44d60936fc08a6b3f08`.
- [x] Browser: Chromium installed by Playwright 1.58.2.
- [x] Runner: GitHub Actions Ubuntu 24.04 (Linux).
- [x] Production-mode bundle built and local production server started successfully in CI.
- [x] All 11 public routes returned HTTP 200: `/`, `/about`, `/contact`, `/disclaimer`, `/history`, `/preferences`, `/queue`, `/quick-picks`, `/requests`, `/templates`, and `/train-finder`.
- [x] Five Chromium screenshots captured: homepage desktop 1440×1000; homepage mobile 390×844; Contact, Train Finder, and Preferences mobile at 390×844.
- [x] Browser smoke verified all 11 routes render non-empty page content and return HTTP 200.
- [x] Browser smoke checked for uncaught page errors across all 11 routes; none were detected.
- [x] Desktop-width document overflow diagnostics ran across all 11 routes; no overflow warnings were emitted. This is not a substitute for manual visual review or full mobile layout inspection.
- [x] Preferences interaction: the Announcement Intro Sound switch changed state and retained the selected value after a reload (verified against browser storage after React hydration).
- [x] Station simulation controls: all five manual camera buttons selected their corresponding UI state.
- [x] Train Finder interaction: searching for sample train 12631 isolated the matching record; clearing the search restored the catalogue.
- [x] Five screenshots and the interactive smoke log uploaded as artifact: [Latest Chromium smoke run and evidence](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52973209103/artifacts/18333033891) (available for a limited retention period from 2026-12-31).
- [x] Manual visual inspection of all five screenshot captures (homepage desktop/mobile, Contact mobile, Train Finder mobile, and Preferences mobile); no obvious clipping or overlapping layout issue was observed in these captures.
- [ ] Manual inspection of remaining interactive controls.
- [x] PWA browser check: service worker registered and activated; cached Preferences loaded with networking disabled; the homepage loaded successfully after connectivity was restored.
- [x] Simulated admin boundary: an unauthenticated `/admin` visit reached `/admin/login`; sign-in form rendered with `no-store`, `noindex`, and `no-referrer` response headers. This uses a mocked signed-out session and does not verify real credentials or admin data access.
- [ ] Real GPU-driver WebGL context-loss recovery and authenticated admin workflows remain unverified. Chromium `WEBGL_lose_context` simulation now passes and verifies the application canvas remains active after the context is restored; this does not reproduce a real GPU-driver failure. PWA update/reopen is user-confirmed, while exhaustive update and rollback scenarios remain unverified. Manual confirmations for multilingual playback, visible GPU animation, all five camera views, LED-board language updates, PWA installation, and installed-app offline playback are recorded below.

## Test environment and evidence

- [x] Record the exact browser smoke script SHA tested (above); PR #35 candidate CI: [52973209126](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52973209126); browser smoke: [52973209103](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52973209103); post-merge production-branch CI: [52974040944](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52974040944).
- [x] Record browser version family, operating system, and viewport (above; exact Chromium build is in the workflow logs).
- [x] Record test environment: isolated GitHub Actions runner; production-mode server built from candidate, not the live production site.
- [x] Attach five screenshots plus the interactive smoke log as the workflow artifact linked above.
- [ ] Do not use real passenger information or treat demonstration train data as live railway information.
- [ ] Do not expose API keys, session cookies, passwords, or other secrets in evidence.

## Public application

- [x] Automated Chromium HTTP checks for all 11 public routes.
- [x] Automated Chromium navigation/render and screenshot capture of homepage at desktop and mobile sizes, Contact Us at mobile size, Train Finder at mobile size, and Preferences at mobile size.
- [x] Automated non-empty body checks and uncaught page-error checks on all 11 public routes.
- [x] Automated Preferences switch interaction and persistence check after a full page reload.
- [x] Automated selection-state checks for all five manual station camera controls.
- [x] Automated Train Finder number-search and clear-search interactions using the built-in demonstration catalogue.
- [x] Visually inspect the five desktop/mobile screenshot captures; no obvious layout-breaking clipping or overlap was observed.
- [ ] Manually inspect public routes and browser back/forward navigation.
- [ ] Confirm the independent-project and demonstration-data disclaimers are visible where intended.
- [ ] Inspect desktop and narrow/mobile layouts for clipped controls, overlapping content, and unusable scrolling.
- [ ] Review browser console for uncaught runtime errors and broken assets.

## Announcement composition and playback

- [ ] Create one announcement for each supported type: On Platform, Arriving, Departing, Running Late, Cancelled, and Coach Position.
- [ ] Verify Tamil, Hindi, and English text is generated/displayed in the intended order.
- [x] Manual user confirmation: Tamil, Hindi, and English announcement audio plays and sounds natural. This confirms audible multilingual playback; it does not certify every announcement type, overlap handling, retries, or all voice/fallback paths.
- [ ] Verify the intro chime can be enabled/disabled and volume changes take effect.
- [ ] Simulate a TTS network/upstream failure; confirm the browser speech fallback or a clear recoverable error is presented.
- [ ] Verify retry/backoff behaviour does not create duplicate playback or repeated queue entries.
- [ ] Confirm the persistent audio controls continue to work while navigating between routes.
- [ ] Export WAV and TXT where supported; verify the files open and the TXT uses UTF-8.

## Train simulation and accessibility fallback

- [x] Manual user confirmation: the train is visibly moving in real 3D rendering on the user's GPU-enabled browser/device. This confirms the animation is running; it does not verify all camera views, LED synchronization/legibility, or context-loss recovery.
- [x] Manual user confirmation: all five camera views work and change the train's viewing angle; the user has also confirmed that automatic camera cycling works.
- [x] Manual user confirmation: LED display boards update correctly when switching between Tamil, Hindi, and English. Visual legibility and exact timing/synchronization against spoken audio have not been separately verified.
- [ ] Test with WebGL deliberately lost in a real GPU-enabled browser; confirm recovery/fallback and page usability. This is distinct from the passing headless Chromium simulation.
- [x] CI-only simulated capability check: block WebGL context creation before page load and assert the 2.5D fallback becomes visible. Chromium run `52968891932` passed this assertion. This verifies fallback selection, not real GPU rendering or context-loss recovery.
- [ ] Check browser console on a real GPU-enabled browser for WebGL, font-loading, and unhandled runtime errors.

## Queue, persistence, and scheduling

- [ ] Add, reorder, play, and remove queue entries; verify state remains consistent after refresh.
- [ ] Save a template/favourite and verify it persists after refresh; verify recent-item limits behave as intended.
- [ ] Schedule an announcement using the local timezone; verify displayed and executed times around a timezone boundary.
- [ ] Exercise repeat intervals and multi-stage workflow controls without creating duplicate jobs.
- [ ] Test custom train creation, editing, duplicate/collision validation, and persistence; verify invalid timetable values are rejected.

## PWA and offline behaviour

- [x] Manual user confirmation: RailKural installs successfully through Chrome and opens as an installed app in its own window. The installed-app update/reopen flow is also confirmed below; exhaustive update and rollback scenarios remain unverified.
- [x] CI browser smoke confirms the service worker installs and activates; manual user confirmation: after refreshing RailKural in Chrome and reopening the installed app, refreshed content loaded normally. Exhaustive update and rollback scenarios remain unverified.
- [x] After a successful online load, switch to offline mode and confirm the cached `/preferences` route renders from the service-worker shell cache.
- [x] Restore browser connectivity and confirm the homepage returns HTTP 200 and renders.
- [x] Manual user confirmation: the installed app played the intro chime and a previously generated announcement while offline. Other uncached assets and offline-only edge cases are not exhaustively verified.
- [ ] Confirm uncached network-dependent features show a clear offline state rather than appearing to succeed.
- [x] Manual user confirmation: normal operation recovered after reconnecting from the installed-app offline playback test.

## Admin and public notices

- [ ] Sign in using the designated authorized admin account in the approved test environment.
- [x] CI-only unauthenticated-boundary check: a mocked signed-out session redirects `/admin` to `/admin/login`, where the sign-in form and private no-store/noindex/no-referrer headers are verified. This does not test real admin authentication or protected mutations.
- [x] Added isolated browser-smoke cases for mocked sessions with an unverified email, a non-admin role, and a banned account; each must be denied with the expected message. These are synthetic session tests only and do not access real credentials, account data, or admin mutations.
- [ ] Verify unauthorized users cannot access protected admin data or mutations.
- [ ] Create, edit, schedule, publish, and expire a notice using valid test data.
- [ ] Verify invalid dates, reversed date ranges, and malformed input are rejected with understandable messages.
- [ ] Exercise ad/settings mutations and confirm stale or concurrent updates do not silently overwrite newer values.
- [ ] Confirm audit/error states are visible when a mutation or persistence operation fails.
- [ ] Sign out and verify protected routes no longer expose the admin session.

## Release sign-off

- [ ] All applicable real-device and authenticated checks above have been executed; automated candidate and post-merge checks are complete.
- [ ] Any failures have linked issues and an explicit disposition; no critical/high-severity issue remains open.
- [x] Final deployed SHA `2dfce58f9127da5fa7f20583cf3e03d772f4120f` and successful post-merge CI run `52974040944` are recorded here.
- [x] PR #35 merge approval and the resulting Render production deployment are complete: merged commit `2dfce58f9127da5fa7f20583cf3e03d772f4120f`; Render deploy `dep-dcr5jrivcj2c73ddephg` is `live`.

**Production status:** Render service `railkural` (`https://railkural.onrender.com`) is configured to auto-deploy from `phase-7-work`. PR #38 was approved and squash-merged as `dabb46a7a75b323a2bec5d32575a41d3dd0c6a5c`; Render deployment `dep-dcra476c6qcc73ef5e60` is confirmed `live`. The service is not suspended and the latest error-level application-log query returned no entries. Further production changes, deployments, secret/configuration changes, or production-data mutations require the user's explicit approval. Remaining manual acceptance checks are not a reason to claim the app is fully production-verified.


## Production deployment verification record

- [x] Render workspace was explicitly confirmed by the user before read-only inspection.
- [x] Render service: `railkural` (`srv-dcql5g2vcj2c73a0n0u0`), Free web service in Singapore.
- [x] Source: `andrewjohn1105/screenshot-exact-match`, branch `phase-7-work`, automatic deploy on commit enabled.
- [x] Deployed commit: `2dfce58f9127da5fa7f20583cf3e03d772f4120f`; Render deploy `dep-dcr5jrivcj2c73ddephg` reached terminal status `live`.
- [x] Read-only recent error-level log query returned no entries.
- [ ] A recent request-log query for `/` returned no entries, so this check did not independently verify a successful HTTP request to the public host. The web inspection service also could not access the host. Treat Render's `live` deployment state as confirmed, but public end-to-end reachability as not independently verified here.
- [ ] Real-device and user-session acceptance checks remain open as listed above.

## Follow-up acceptance evidence — PR #38 (merged and deployed)

- [x] Extended Chromium smoke check verifies the service worker serves the cached `/audio/TRAN.mp3` intro chime while offline, including a valid HTTP 206 byte-range response for the requested 32 bytes.
- [x] Browser smoke run [52983157636](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52983157636) passed. Its log confirms cached Preferences offline, cached intro-chime byte-range playback offline, reconnection, and the simulated WebGL-unavailable 2.5D fallback. Evidence artifact: [18338000188](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52983157636/artifacts/18338000188).
- [x] CI run [52983164206](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52983164206) passed: 32 test files, 296 tests, production build passed, ESLint 0 errors and 10 warnings.
- [x] Manual user confirmation: Tamil, Hindi, and English announcement playback works; the Tamil voice sounds natural.

- [x] Chromium validated the PWA install manifest: standalone display, root start URL/scope, and all three declared PNG icons; fetched icon files decoded to their declared 192×192 and 512×512 dimensions. Browser smoke run [52984058975](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52984058975) passed, including offline Preferences, offline intro-chime byte ranges, reconnect, and simulated WebGL fallback.
- [x] CI run [52984066003](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52984066003) passed on the same revision (build, tests, lint).
- [x] Manual user confirmation: the train is visibly moving in real 3D rendering on the user's GPU-enabled browser/device. This confirms visible GPU-powered animation; it does not by itself verify all five camera views, LED-board synchronization/legibility, or WebGL context-loss recovery.
- [x] Manual user confirmation: PWA installation succeeded and the installed app opens in its own window.
- [x] Manual user confirmation: in the installed app, the intro chime and a previously generated announcement played while offline; normal operation recovered after reconnecting.
- [x] Latest PR #38 CI run [52998746928](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52998746928) passed build, tests, and lint.
- [x] Latest PR #38 Chromium browser smoke run [52998746946](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52998746946) passed all automated checks; evidence artifact [18342614623](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52998746946/artifacts/18342614623).
- [x] Manual user confirmation: all five manual camera views work and change the train's viewing angle; automatic camera cycling also works, as separately confirmed by the user.
- [x] Latest PR #38 CI run [52999226178](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52999226178) passed production build, test suite, and ESLint.
- [x] Latest PR #38 Chromium browser smoke run [52999225859](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/52999225859) passed all workflow steps, including public routes and interactive Preferences checks.
- [x] Latest PR #38 CI run [53000567728](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53000567728) passed production build, tests, and ESLint on commit `c043bbe1aceee131bd2bb4c563a74b26dd84b5e0`.
- [x] Latest PR #38 Chromium browser smoke run [53000567716](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53000567716) passed all workflow steps; [screenshots and diagnostics artifact 18345235624](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53000567716/artifacts/18345235624).
- [x] Manual user confirmation: station LED boards update when switching between Tamil, Hindi, and English. Fine-grained text legibility and exact timing against spoken audio remain unverified.
- [x] Manual user confirmation: after refreshing RailKural in Chrome and reopening the installed app, it loaded normally with the latest content. This confirms the tested PWA update/reopen flow; it does not exhaustively verify every future service-worker update or rollback scenario.
- [ ] Authenticated admin workflows remain unverified; no production credentials or admin data were accessed.
- [x] PR #38 was approved and squash-merged into `phase-7-work` as `dabb46a7a75b323a2bec5d32575a41d3dd0c6a5c`; Render deployment `dep-dcra476c6qcc73ef5e60` for that commit reached `live`. The PR contained test/documentation-only changes and did not alter application runtime code.

- [x] Manual user confirmation: station LED boards update when switching announcement languages (Tamil, Hindi, and English); fine-grained text legibility and audio-timing synchronization remain separate checks.

- [x] Manual user confirmation: PWA update/reopen check passed; refreshed content loaded normally in the installed app.

- [x] Latest PR #38 CI run [53001175876](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53001175876) passed production build, automated tests, and ESLint.
- [x] Latest PR #38 Chromium browser smoke run [53001176008](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53001176008) passed all workflow steps, including production-mode build, public-route responses, page rendering, Preferences interaction, and evidence upload.

- [x] Added synthetic admin authorization-denial coverage on commit `603644dfa5b4c593a2a6773a8e042e157d741fe8`: unverified, non-admin, and banned sessions are each expected to be blocked. Chromium run [53002783567](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53002783567) passed and its log confirms all three denial cases; CI run [53002783596](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53002783596) passed build, tests, and ESLint. No real credentials or protected data were used.
- [x] Chromium `WEBGL_lose_context` simulation passed on the updated viewport-aware test: browser run [53003198508](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53003198508) logged `PASS station simulation: WebGL context loss and restoration recovered in Chromium (simulated)`. The same run passed all five camera controls, PWA manifest/icon validation, offline Preferences navigation, cached intro-chime byte-range playback, reconnect, unauthenticated admin redirect, and synthetic unverified/non-admin/banned-session denial cases. All interactive Chromium smoke checks passed. Evidence artifact [18346070788](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53003198508/artifacts/18346070788). CI run [53003198531](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53003198531) passed production build, automated tests, and ESLint. The simulation does not verify recovery from a real GPU-driver failure.

- [x] Manual user confirmation (2026-12-31): automatic camera cycling works. The deterministic `evaluateAutoCameraSequence` logic is covered by Vitest, including repeated five-view cycles and resuming from manually selected angles. The Chromium smoke checks that Auto mode remains enabled with the 3D renderer mounted; it does not make a wall-clock camera-transition assertion, because that timing assertion proved unreliable in headless Chromium. This does not certify every camera transition under every browser/device condition.


## Additional user acceptance confirmation — 2026-12-31

- [x] User reports the announcement playback audit is working, including the tested announcement playback controls and related playback behaviour.
- [x] User reports the admin security audit is working. This is recorded as user acceptance; the automated synthetic signed-out/unverified/non-admin/banned-session checks remain the independently reproducible evidence. No production credentials or protected production mutations were used by the automated checks.
- [x] User reports the PWA and device-compatibility checks are working, in addition to the specific installation, offline playback, reconnect, update/reopen, and Chromium checks listed above.
- [x] Final consolidated release report completed: [`docs/release-final-report.md`](release-final-report.md).

- [x] Final PR #38 verification on commit `7e33a8c94d0217a3675fd7e5cc84c36415ee8980`: CI run [53007912514](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53007912514) passed production build, automated tests, and ESLint.
- [x] Final PR #38 Chromium run [53007912596](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53007912596) passed all interactive checks. Evidence artifact: [18347381938](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53007902884/artifacts/18347381938).
- [x] Final browser log confirms all 11 public routes returned HTTP 200; Preferences persistence; all five manual camera controls; Auto mode enabled with the 3D renderer mounted; Train Finder filtering; standalone PWA manifest and all three correctly sized icons; offline Preferences and cached intro-chime byte-range response; reconnect; unauthenticated, unverified-email, non-admin, and banned-session admin denials; simulated WebGL context restoration; and simulated 2.5D fallback. All interactive Chromium smoke checks passed.
- [x] Automatic camera sequence solver is covered by Vitest for repeated five-view cycles and resuming from manually selected angles. The headless Chromium check intentionally does not claim a real-time transition measurement; the user separately confirmed automatic camera cycling works on the actual app.



## Latest production deployment verification — PR #39 (2027-01-01)

- [x] PR #39 (documentation-only release-record correction) was approved and squash-merged into `phase-7-work` as commit `c29c7cc8848c29c0a9f2d90f657fc8997643c36a`.
- [x] Render deployment `dep-dcrccsijnfac73990b00` for commit `c29c7cc8848c29c0a9f2d90f657fc8997643c36a` reached terminal status `live` at 2026-12-31T21:18:39Z.
- [x] GitHub Actions production-commit CI run [53039792233](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53039792233) completed successfully. The Build, test and lint job passed dependency installation, production build/route generation, test suite, and ESLint.
- [x] Read-only Render error/fatal application-log query returned no entries.
- [ ] A recent request-log query returned no entries; it did not independently establish successful public HTTP reachability.
- [x] PR #39 changed release documentation only. No application runtime code, production configuration, secrets, database records, or billing settings were changed.
- [x] The final release report now identifies PR #39 and its actual live deployment as the latest production record. Earlier PR #35, #37, and #38 evidence remains in the historical sections above.


## Latest production acceptance and deployment — PR #50 (2027-01-02)

- [x] PR #50 was approved and squash-merged into `phase-7-work` as commit `14d495499ebebcb8652d8b7a228c863048236be2`.
- [x] PR checks passed before merge: CI [53184403342](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184403342), Chromium browser smoke [53184403260](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184403260), and CodeQL [53184403283](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184403283).
- [x] Post-merge production-branch CI [53184825852](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184825852) passed dependency installation, production build/route generation, production-server/service-worker/audio-range smoke test, test suite, and ESLint.
- [x] Post-merge CodeQL [53184825583](https://github.com/andrewjohn1105/screenshot-exact-match/actions/runs/53184825583) completed successfully.
- [x] Render deployment `dep-dcrvgn67bikc73f5hnm0` for commit `14d495499ebebcb8652d8b7a228c863048236be2` reached terminal status **live** at 2027-01-01T19:03:59Z.
- [x] Render application startup log confirmed the Node server listening on port 10000. Post-deployment error/fatal application-log query returned no entries.
- [x] User manually opened the updated production app and confirmed: “all works fine.”
- [x] Dependency promotion included Radix Switch 1.4.8, Radix Tooltip 1.5.3, Recharts 3.11.3, ESLint 10.17.0, and Nitro 3.0.26122300. No application feature source, production secrets, database records, Render environment variables, or billing settings were changed.
- [x] CI now includes a production-mode server smoke test covering public routes, service-worker response/cache headers, and intro-audio byte-range response.
- [ ] Exhaustive browser/device/GPU-driver combinations, every PWA rollback scenario, and all possible authenticated admin mutations remain outside the scope of the automated certification; see the limitations in the final report.
