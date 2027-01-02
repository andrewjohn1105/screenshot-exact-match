# RailKural offline neural voice models

RailKural's local neural fallback uses Piper VITS ONNX models in the browser. Models are downloaded per language on first use and stored in the browser's Origin Private File System (OPFS). Generated WAV audio is separately cached in IndexedDB.

| Language | Model | Approx. download | Model-card dataset license | Attribution |
|---|---|---:|---|---|
| Tamil | `ta_IN-google-medium` | 76.8 MB | CC BY-SA 4.0 | OpenSLR 65; Hi-Fi TTS reader 92 base. Female speaker ID 0 (`taf_04125`). |
| Hindi | `hi_IN-rasa_female-medium` | 63.2 MB | CC BY 4.0 | AI4Bharat Rasa female speaker; Hi-Fi TTS reader 92 base. |
| English | `en_US-ljspeech-medium` | 63.5 MB | Public domain | LJ Speech Dataset; US English female voice. |

Upstream model cards are shipped in `public/tts-runtime/model-cards/` and describe source datasets, sample rates and training lineage.

- Models: https://huggingface.co/rhasspy/piper-voices
- Model cards: https://github.com/rhasspy/piper-samples
- Browser runtime: https://github.com/jtsage/piper-tts-web
- ONNX Runtime Web: https://github.com/microsoft/onnxruntime
- Piper phonemizer WASM: https://github.com/diffusionstudio/piper-wasm

## Offline behaviour

- Models are not precached on installation; each language downloads only when needed after Sarvam is unavailable.
- First-use downloads are approximately 63–77 MB per language and require a connection.
- Once a model is saved in OPFS, inference runs on-device without Sarvam or internet access.
- Generated WAV audio is also stored in the existing IndexedDB TTS cache.
- If OPFS, WebAssembly, model download, or inference is unavailable, RailKural falls back to browser SpeechSynthesis.
- Models can be cleared through browser site-data controls; per-language removal helpers are also exported for a future in-app storage manager.

## Privacy and cost

Neural inference runs in the user's browser. Model files are fetched directly from Hugging Face and runtime WASM files from jsDelivr on first use; announcement text is not sent to those hosts. Sarvam remains optional and is attempted only while configured and outside its quota/auth cooldown.