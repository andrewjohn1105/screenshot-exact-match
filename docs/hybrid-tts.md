# RailKural hybrid text-to-speech

RailKural uses a provider fallback chain so a Sarvam quota or network problem does not immediately silence an announcement.

## Playback order

For each selected language section, RailKural tries the following in order:

1. **Cached announcement audio** — a previously generated clip in RailKural's bounded IndexedDB cache is always checked first.
2. **Sarvam Bulbul** — used when the server-side provider is configured and available.
3. **Ninada local neural voice** — female Tamil, Hindi, or English synthesis runs on the user's device through ONNX Runtime WebAssembly. No text is sent to a speech API.
4. **Ninada basic local synthesis** — the zero-dependency Klatt tier is used if the neural model cannot be loaded.
5. **Browser SpeechSynthesis** — final compatibility fallback, using voices supplied by the browser or operating system.

The announcement's existing Tamil → Hindi → English section order is preserved. The railway intro chime, Web Audio PA processing, ambience controls, and audio playback queue remain in the existing playback pipeline.

## First-use model downloads and offline behavior

Ninada is loaded lazily only when Sarvam is unavailable. Its model files are downloaded per language on first use and stored in CacheStorage:

- Desktop: approximately 27.9 MiB per language specialist.
- Mobile / low-memory devices: approximately 21.7 MiB per language specialist.
- Output: 24 kHz WAV.
- Languages enabled in RailKural: Tamil, Hindi, and English.
- Voice: female specialist for each language.

The runtime JavaScript and ONNX WebAssembly files are cached by the RailKural Service Worker. The Ninada model cache is explicitly retained during Service Worker upgrades. Once a language's model has been downloaded successfully, that language can synthesize new announcements locally while offline. If the model has not yet been downloaded, RailKural tries Ninada's basic local tier and then browser speech.

The model files are not bundled into the application build, so they do not increase the initial page download. The first local synthesis for each language requires an internet connection to fetch that language's model. Browser storage limits and user-cleared site data can remove local model caches.

## Sarvam quota and configuration handling

A Sarvam quota-exhausted response opens a six-hour client-side circuit breaker. Invalid credentials open a 30-minute breaker. Missing configuration is reported by the server and falls through without a cooldown. During the cooldown, RailKural skips repeated Sarvam requests and continues with the local fallback chain. Cached Sarvam clips remain playable because cache lookup happens before the circuit-breaker check.

The cooldown is local to the browser session and is not a replacement for fixing the Sarvam account balance or server configuration. No API key is stored in the browser, and the offline neural provider does not require a paid API key.

## Attribution and licenses

- **Ninada JavaScript runtime:** MIT License, © Hemanth HM. Source: https://github.com/hemanth/ninada
- **Ninada model weights:** CC BY 4.0. Model repository: https://huggingface.co/gnumanth/ninada
- **ONNX Runtime Web:** MIT License. Source: https://github.com/microsoft/onnxruntime
- **Research reference:** Hemanth HM, *Ninada: Sub-Clause Split-Graph VITS and Native-Script Speech Synthesis Across Twelve Scripts*, arXiv:2611.10035.

The Ninada model's published attribution and license notices are retained here for RailKural's local inference integration. The voice is a synthetic female model and is not intended to imitate a named real person.

## Verification notes

Automated tests cover provider routing, female-voice selection, supported language mapping, the basic local tier, abort handling, Sarvam quota circuit breaking, cache metadata, and Service Worker cache retention. Actual audio quality and offline behavior still require listening tests in the target browser after the first model download.
