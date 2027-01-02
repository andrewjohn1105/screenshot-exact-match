# RailKural – The Voice of Every Station

RailKural is an independent Indian railway-style station announcement simulator. It lets you compose, preview, queue, export, and play multilingual station announcements alongside a synchronized 3D station simulation and LED information board.

> **Project Status:** Phase 7 is complete. Core workflows have been user-accepted, and the latest production deployment is live. See [`docs/release-final-report.md`](docs/release-final-report.md) for acceptance evidence and remaining limitations.

## Features

- **Multilingual Announcements:** Generate railway-style announcements in **Tamil, Hindi, and English** (in Tamil → Hindi → English playback order) across six announcement types: On Platform, Arriving, Departing, Running Late, Cancelled, and Coach Position. Spoken station pronunciation normalization is kept separate from official display text.
- **Hybrid Text-to-Speech:** Cached Sarvam audio first, optional Sarvam Bulbul synthesis, then local Ninada neural voices for Tamil, Hindi, and English, Ninada basic local synthesis, and browser `SpeechSynthesis` as the final fallback. Local model weights are cached on-device after first use; see [`docs/hybrid-tts.md`](docs/hybrid-tts.md). In the server configuration, the model constants are `SARVAM_TTS_MODEL` (`bulbul:v4-flash`) and `SARVAM_AUDITION_MODEL` (`bulbul:v3`). At runtime, when a request does not explicitly specify `model`, normal female voice requests default to `bulbul:v3` with `simran` as the default female speaker across Tamil (`ta-IN`), Hindi (`hi-IN`), and English (`en-IN`), while normal male voice requests default to `bulbul:v4-flash` with `shubh_en_recovery` (`ta-IN`), `rohan_en_recovery` (`en-IN`), and `shubh_hi_ecomm` (`hi-IN`). When a model is selected explicitly, `bulbul:v4-flash` also provides its own female speaker defaults—`simran_en_customer` for Tamil (`ta-IN`) and English (`en-IN`), and `aparna_hi_customer` for Hindi (`hi-IN`)—and `bulbul:v3` provides male speaker defaults `vijay` (`ta-IN`), `rohan` (`en-IN`), and `shubh` (`hi-IN`).
- **Intro Chime & Station PA Audio:** Plays the `TRAN.mp3` announcement intro chime with concurrent Tamil TTS preloading, Web Audio station PA processing and ambience controls, and persistent audio playback that continues smoothly across routes.
- **3D Station Simulation & LED Boards:** Built with Three.js featuring continuous train movement, five camera views with automatic cycling, an automatic 2.5D SVG fallback if WebGL is unavailable or lost, and synchronized multilingual LED display boards.
- **Operator Workflows:** Manage announcement queues, local-timezone scheduling, repeat intervals, multi-stage workflows, reusable saved templates, announcement history, custom trains, favourites, and recents (persisted locally in your browser).
- **Exports & Offline PWA:** Export announcements as **WAV** audio or UTF-8 **TXT** scripts, share announcement presets via URL, install RailKural as a Progressive Web App (PWA), and replay cached announcements offline using a bounded IndexedDB audio cache and Service Worker.

## Technology Stack

- **React** & **TypeScript**
- **Vite** & **TanStack Start** (SSR & routing)
- **Tailwind CSS**
- **Three.js** (3D station simulation)
- **Vitest** (automated test suite)

## Local Development

### Prerequisites

- **Node.js** and **npm** installed on your machine.

### Commands

```
# 1. Install dependencies
npm install

# 2. Start the local development server (port 3000)
npm run dev

# 3. Run the automated test suite
npm run test

# 4. Build the application for production
npm run build
```

## Environment Setup

Copy `.env.example` to a local `.env` file and configure your server-side variables:

- `SARVAM_API_KEY` (server-side only): Used strictly by the server route (`/api/tts`) to call Sarvam AI for text-to-speech synthesis. **Do not** prefix this variable with `VITE_`, as doing so would expose it to the browser.
- **Keep secrets out of Git:** Never paste a real API key into source code, documentation, or `.env.example`, and never commit a `.env` file containing real credentials.
- **Optional overrides:** `.env.example` also lists optional speaker persona override variables (`SARVAM_SPEAKER_TA_MALE`, `SARVAM_SPEAKER_TA_FEMALE`, `SARVAM_SPEAKER_EN_MALE`, `SARVAM_SPEAKER_EN_FEMALE`, `SARVAM_SPEAKER_HI_MALE`, `SARVAM_SPEAKER_HI_FEMALE`); default voice selections are preconfigured out of the box.
- **Service requirements:** Sarvam AI text-to-speech requires a valid server-side `SARVAM_API_KEY` and available Sarvam API quota. If Sarvam is unavailable, RailKural can synthesize locally with Ninada after the relevant language model has been downloaded once. Browser `SpeechSynthesis` remains the final fallback where supported.
- **Reverse-proxy rate limiting:** The admin authentication rate limiter uses `RAILKURAL_TRUST_PROXY=1` to read the client IP from trusted proxy headers (`X-Forwarded-For`, `X-Real-IP`, or `CF-Connecting-IP`). Leave this unset unless the hosting provider's reverse proxy is configured to overwrite or safely sanitize those headers before they reach the app; otherwise clients could spoof their rate-limit identity. When unset, requests use a shared per-process bucket rather than trusting client-supplied IP headers. These in-memory buckets are local to each running server process and are not a distributed rate limiter across multiple instances. This setting affects authentication rate-limit keying only; it does not enable or disable admin authentication.

## Production Runtime

The current production build is configured to use Nitro's `node-server` preset.

After running `npm run build`, start the production server with:

```
npm run start
```

This runs the compiled Node.js server bundle (`.output/server/index.mjs`) on port `3000` by default (bound to `0.0.0.0`). Make sure `SARVAM_API_KEY` is supplied in the server's runtime environment if you want Sarvam AI TTS enabled.

> **Hosting note:** Deployment compatibility depends on your target environment supporting a Node.js server runtime and server-side environment variables. Hosting-provider compatibility should be verified separately before deploying to production.

## Important Disclaimer

- **Independent Project:** RailKural is an independent simulator project. It is **not affiliated with, endorsed by, or operated by Indian Railways** or any government body.
- **Demonstration Data Only:** Train names, numbers, routes, timings, platforms, and coach orders included in this app are demonstration data and do **not** represent live or official railway information.
- **Travel Information:** Do not use RailKural to plan travel. Always check official Indian Railways sources for accurate, real-time train schedules and status.
