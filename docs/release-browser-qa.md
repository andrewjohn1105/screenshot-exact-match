# RailKural Release Browser QA Checklist

**Status:** Not yet executed. This checklist records the browser-level release gates; automated CI passing does not mark these checks complete.

## Test environment and evidence

- [ ] Record the exact candidate commit SHA tested.
- [ ] Record browser name/version, operating system, device, and viewport.
- [ ] Record whether the test used a preview/staging environment or production.
- [ ] Attach screenshots or short recordings for failures and key results.
- [ ] Do not use real passenger information or treat demonstration train data as live railway information.
- [ ] Do not expose API keys, session cookies, passwords, or other secrets in evidence.

## Public application

- [ ] Open the landing page in a fresh browser session; confirm there are no uncaught runtime errors or broken assets.
- [ ] Navigate through the public routes, including Contact Us; confirm links and browser back/forward navigation work.
- [ ] Confirm the independent-project and demonstration-data disclaimers are visible where intended.
- [ ] Check desktop and narrow/mobile layouts for clipped controls, overlapping content, and unusable scrolling.

## Announcement composition and playback

- [ ] Create one announcement for each supported type: On Platform, Arriving, Departing, Running Late, Cancelled, and Coach Position.
- [ ] Verify Tamil, Hindi, and English text is generated/displayed in the intended order.
- [ ] With a valid server-side Sarvam configuration, play each language and confirm audio is audible, completes, and does not overlap.
- [ ] Verify the intro chime can be enabled/disabled and volume changes take effect.
- [ ] Simulate a TTS network/upstream failure; confirm the browser speech fallback or a clear recoverable error is presented.
- [ ] Verify retry/backoff behaviour does not create duplicate playback or repeated queue entries.
- [ ] Confirm the persistent audio controls continue to work while navigating between routes.
- [ ] Export WAV and TXT where supported; verify the files open and the TXT uses UTF-8.

## Train simulation and accessibility fallback

- [ ] Confirm the train animation starts and continues without freezing.
- [ ] Exercise all five camera views and automatic camera cycling.
- [ ] Confirm LED boards stay synchronized with the selected announcement and render Tamil, Hindi, and English legibly.
- [ ] Test with WebGL unavailable or deliberately lost; confirm the 2.5D fallback appears and the rest of the page remains usable.
- [ ] Check browser console for WebGL, font-loading, and unhandled runtime errors.

## Queue, persistence, and scheduling

- [ ] Add, reorder, play, and remove queue entries; verify state remains consistent after refresh.
- [ ] Save a template/favourite and verify it persists after refresh; verify recent-item limits behave as intended.
- [ ] Schedule an announcement using the local timezone; verify displayed and executed times around a timezone boundary.
- [ ] Exercise repeat intervals and multi-stage workflow controls without creating duplicate jobs.
- [ ] Test custom train creation, editing, duplicate/collision validation, and persistence; verify invalid timetable values are rejected.

## PWA and offline behaviour

- [ ] Verify the install prompt/install flow in a supported browser and that the installed app launches.
- [ ] Confirm the service worker installs and activates; verify an update is detected and applied without leaving stale UI indefinitely.
- [ ] After a successful online load, switch to offline mode and confirm the app shell and explicitly cached announcements behave as designed.
- [ ] Confirm uncached network-dependent features show a clear offline state rather than appearing to succeed.
- [ ] Restore connectivity and verify normal network features recover.

## Admin and public notices

- [ ] Sign in using the designated authorized admin account in the approved test environment.
- [ ] Verify unauthorized users cannot access protected admin data or mutations.
- [ ] Create, edit, schedule, publish, and expire a notice using valid test data.
- [ ] Verify invalid dates, reversed date ranges, and malformed input are rejected with understandable messages.
- [ ] Exercise ad/settings mutations and confirm stale or concurrent updates do not silently overwrite newer values.
- [ ] Confirm audit/error states are visible when a mutation or persistence operation fails.
- [ ] Sign out and verify protected routes no longer expose the admin session.

## Release sign-off

- [ ] All applicable checks above have been executed on the release candidate.
- [ ] Any failures have linked issues and an explicit disposition; no critical/high-severity issue remains open.
- [ ] The final candidate SHA and successful CI run are recorded in the release PR.
- [ ] The user has explicitly approved merging to `phase-7-work` and the resulting Render production deployment.

**Important:** The Render service currently auto-deploys from `phase-7-work`. Do not merge this release candidate or change production configuration until the user explicitly approves the resulting production deployment.
