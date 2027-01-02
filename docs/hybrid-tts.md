# RailKural hybrid TTS

## Playback order

1. **IndexedDB cache:** reuse a matching previously generated audio clip first. Cache hits do not contact Sarvam.
2. **Sarvam (optional):** if the cache misses and the device is online, call the existing server-only `/api/tts` route. The API key remains server-side.
3. **On-device browser speech:** if Sarvam is not configured, out of credits (HTTP 402), unavailable, or an uncached request is made offline, use only `SpeechSynthesisVoice.localService` voices. No remote browser voice is selected by this fallback. Tamil, Hindi, and English are spoken in the generated script's established Tamil → Hindi → English order, provided the device has each language installed.
4. **Graceful limitation:** if a local language voice is missing, that section cannot be synthesized by the device. RailKural reports the missing Tamil voice rather than silently speaking Tamil text with an English voice.

The intro chime, Web Audio PA effects, ambience, volume, pause/resume, stop, and route-independent playback controller remain shared by the existing playback flow.

The existing IndexedDB cache stores generated audio clips that RailKural receives as audio data (currently Sarvam output). The browser SpeechSynthesis API does not expose its rendered speech as an audio buffer, so those device-voice utterances cannot be added to that cache by this fallback. A future neural model adapter that returns WAV/PCM can be cached under its own provider/model version key.

## Offline neural model status

The application now has a safe on-device fallback path, but it does **not yet bundle a dedicated offline neural model**. Browser `localService` voices are local operating-system voices; browsers do not expose a reliable flag proving that a given installed voice is neural. Their quality and language availability depend on the user's OS/browser voice packs.

A model-backed neural engine must be treated as a separate, explicitly versioned asset with verified inference tests, language coverage, model/voice licenses, memory requirements, download progress, persistent caching, cancellation, and a no-network-after-download test. We did not add an unverified third-party wrapper or multi-hundred-megabyte model to the production bundle. In particular, the candidate browser libraries inspected did not provide a convincing automated inference test suite and/or impose substantial model/runtime download costs. Shipping one without validating its Tamil output would risk replacing a working announcement path with a fragile one.

## Cost and privacy

- No Sarvam request is made on a cache hit or when the browser is offline.
- Sarvam quota exhaustion is recoverable and does not stop playback from trying local voices.
- The local voice fallback does not send announcement text to another cloud TTS provider.
- A first-time neural model download, when a vetted model is selected in a future change, will require connectivity; inference after successful local caching must run without network access.
- No Sarvam credits were consumed while developing this change.

## Verification

Automated browser tests cover quota-exhaustion fallback, local-only voice selection, language sequencing, and the existing pause/resume/stop flow. Real voice quality and the presence of Tamil/Hindi/English voice packs still require a check on the target device.
