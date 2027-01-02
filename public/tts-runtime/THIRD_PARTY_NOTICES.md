# Third-party runtime notices

RailKural vendors the browser distribution files from **@jtsage/piper-tts-web 1.2.0**.
- Upstream: https://github.com/jtsage/piper-tts-web
- Declared license: MIT (see upstream package.json and repository).
- Local changes: ONNX Runtime Web is loaded from a version-pinned jsDelivr ESM URL, ONNX worker threads are capped at two, and a `dispose()` method releases the ONNX session between languages.

Runtime components loaded on demand:
- **ONNX Runtime Web 1.22.0**, MIT: https://github.com/microsoft/onnxruntime
- **Piper phonemizer WebAssembly 1.0.0**, MIT: https://github.com/diffusionstudio/piper-wasm

Runtime WASM assets are cached by the RailKural service worker after first use. Voice models are fetched from Hugging Face and stored in browser OPFS; announcement text is not sent to those hosts.