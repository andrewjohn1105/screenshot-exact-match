import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isClientAbortError } from "@/lib/error-capture";
import {
  __resetAudioCacheForTests,
  computeTtsCacheKey,
  getCachedAudio,
  putCachedAudio,
  resolveCanonicalTtsSettings,
} from "@/lib/railkural/audio-cache";
import {
  __resetSarvamServerStateForTests,
  DEFAULT_RATE_LIMIT_BURST,
  getSarvamServerDiagnostics,
  handleTtsPostRequest,
  MAX_TTS_REQUEST_BYTES,
  sanitizeTtsText,
  SARVAM_AUDITION_MODEL,
} from "@/lib/railkural/sarvam.server";
import {
  __clearInFlightTtsRequestsForTests,
  fetchSarvamSpeech,
  SarvamClientError,
} from "@/lib/railkural/speech-engine";

function makeTtsRequest(
  body: unknown,
  options: { headers?: Record<string, string>; method?: string; signal?: AbortSignal } = {},
) {
  const init: RequestInit = {
    method: options.method ?? "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://localhost:3000",
      ...(options.headers ?? {}),
    },
    ...(options.signal ? { signal: options.signal } : {}),
  };
  if (init.method !== "GET" && init.method !== "HEAD" && body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return new Request("http://localhost:3000/api/tts", init);
}

function makeFakeWavBase64(bytes = [82, 73, 70, 70, 1, 2, 3, 4]): string {
  return Buffer.from(Uint8Array.from(bytes)).toString("base64");
}

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("Phase 7 Step 5 – API Protection & Server Security", () => {
  beforeEach(() => {
    __resetSarvamServerStateForTests();
    __clearInFlightTtsRequestsForTests();
    __resetAudioCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    __resetSarvamServerStateForTests();
    __clearInFlightTtsRequestsForTests();
    __resetAudioCacheForTests();
  });

  it("1. Rejects requests cleanly with 503 SARVAM_UNCONFIGURED when SARVAM_API_KEY is missing", async () => {
    const fetchMock = vi.fn();
    const res = await handleTtsPostRequest(
      makeTtsRequest({
        text: "பயணிகளின் கனிவான கவனத்திற்கு.",
        languageCode: "ta-IN",
        voice: "female",
      }),
      { env: {}, fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(res.status).toBe(503);
    const json = (await res.json()) as { code: string; error: string };
    expect(json.code).toBe("SARVAM_UNCONFIGURED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("2. Keeps SARVAM_API_KEY strictly server-side with zero VITE_ leakage or response exposure", async () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const clientFiles = walkSourceFiles(srcDir).filter((file) => {
      const normalized = file.replace(/\\/g, "/");
      return (
        !normalized.endsWith("/sarvam.server.ts") &&
        !normalized.includes("/routes/api/") &&
        !normalized.includes("/test/")
      );
    });

    for (const file of clientFiles) {
      const code = fs.readFileSync(file, "utf8");
      expect(code).not.toMatch(/VITE_SARVAM/i);
      expect(code).not.toMatch(/process\.env\s*\[\s*["']SARVAM_API_KEY["']\s*\]/);
      expect(code).not.toMatch(/process\.env\.SARVAM_API_KEY/);
      expect(code).not.toMatch(/api-subscription-key/i);
    }

    const secret = "sk-live-sarvam-topsecret-987654321";
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: {
            message: `Upstream failure referencing api-subscription-key=${secret} Bearer abc.def.ghi`,
          },
        }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const res = await handleTtsPostRequest(
      makeTtsRequest({
        text: "Train arriving soon.",
        languageCode: "en-IN",
        voice: "female",
      }),
      { env: { SARVAM_API_KEY: secret }, fetchImpl: fetchMock },
    );

    expect(res.status).toBe(502);
    const rawBody = await res.text();
    expect(rawBody).not.toContain(secret);
    expect(rawBody).not.toContain("abc.def.ghi");
    expect(rawBody).toContain("[REDACTED]");
  });

  it("3. Validates and sanitizes payloads, blocks non-POST / bad media types / untrusted overrides, and preserves Tamil, Hindi & English text", async () => {
    const fetchMock = vi.fn();

    const getRes = await handleTtsPostRequest(makeTtsRequest(undefined, { method: "GET" }), {
      env: { SARVAM_API_KEY: "secret-1" },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(getRes.status).toBe(405);

    const formRes = await handleTtsPostRequest(
      new Request("http://localhost:3000/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "http://localhost:3000",
        },
        body: "text=hello",
      }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(formRes.status).toBe(415);

    const arrayRes = await handleTtsPostRequest(makeTtsRequest(["not-an-object"]), {
      env: { SARVAM_API_KEY: "secret-1" },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(arrayRes.status).toBe(400);

    const untrustedRes = await handleTtsPostRequest(
      makeTtsRequest({
        text: "Hello",
        languageCode: "en-IN",
        voice: "female",
        endpoint: "http://169.254.169.254/latest",
      }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(untrustedRes.status).toBe(400);
    expect(((await untrustedRes.json()) as { code: string }).code).toBe("UNTRUSTED_PARAMETER");

    const controlOnlyRes = await handleTtsPostRequest(
      makeTtsRequest({
        text: "\u0000\u0007\u001b",
        languageCode: "en-IN",
        voice: "female",
      }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(controlOnlyRes.status).toBe(400);

    expect(fetchMock).not.toHaveBeenCalled();

    // Multilingual Tamil / Hindi / English sanitization preserves real scripts intact
    const tamil = "பயணிகளின் கனிவான கவனத்திற்கு. 12631.";
    const hindi = "यात्रीगण कृपया ध्यान दें। 12631।";
    const english = "May I have your attention please.";
    expect(sanitizeTtsText(` \u0000${tamil}\u0007 `)).toBe(tamil);
    expect(sanitizeTtsText(`${hindi}\u001f`)).toBe(hindi);
    expect(sanitizeTtsText(`${english}\u0008`)).toBe(english);
  });

  it("4. Rejects oversized raw request bodies (> 16 KB) with 413 and oversized text (> 2500 chars) with 400", async () => {
    const fetchMock = vi.fn();

    const oversizedBody = JSON.stringify({
      text: "A".repeat(MAX_TTS_REQUEST_BYTES + 512),
      languageCode: "en-IN",
      voice: "female",
    });
    const payloadTooLarge = await handleTtsPostRequest(makeTtsRequest(oversizedBody), {
      env: { SARVAM_API_KEY: "secret-1" },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(payloadTooLarge.status).toBe(413);
    expect(((await payloadTooLarge.json()) as { code: string }).code).toBe("PAYLOAD_TOO_LARGE");

    const overCharLimit = await handleTtsPostRequest(
      makeTtsRequest({
        text: "A".repeat(2501),
        languageCode: "en-IN",
        voice: "female",
      }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(overCharLimit.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("5. Rejects unsupported language/voice values and strictly ignores client model/speaker overrides", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ audios: [makeFakeWavBase64()] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const invalidCases = [
      { text: "Test", languageCode: "kn-IN", voice: "female" },
      { text: "Test", languageCode: "en-IN", voice: "neutral" },
    ];

    for (const payload of invalidCases) {
      const res = await handleTtsPostRequest(makeTtsRequest(payload), {
        env: { SARVAM_API_KEY: "secret-1" },
        fetchImpl: fetchMock,
      });
      expect(res.status).toBe(400);
    }

    expect(fetchMock).not.toHaveBeenCalled();

    const ignoredOverrideCases = [
      { text: "Test", languageCode: "en-IN", voice: "female", model: "bulbul:v99" },
      {
        text: "Test",
        languageCode: "en-IN",
        voice: "female",
        model: "bulbul:v4-flash",
        speaker: "arbitrary_fake_speaker",
      },
      {
        text: "Test",
        languageCode: "en-IN",
        voice: "male",
        model: "bulbul:v4-flash",
        speaker: "simran_en_customer",
      },
    ];

    for (const payload of ignoredOverrideCases) {
      const res = await handleTtsPostRequest(makeTtsRequest(payload), {
        env: { SARVAM_API_KEY: "secret-1" },
        fetchImpl: fetchMock,
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("X-TTS-Provider")).toBeNull();
      expect(res.headers.get("X-TTS-Speaker")).toBeNull();
    }

    for (const call of (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls) {
      const sent = JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
      expect(sent["model"]).toBe("bulbul:v3");
      expect(sent["speaker"]).toBe("simran");
      expect(sent["pace"]).toBe(0.9);
      expect(sent["temperature"]).toBe(0.4);
    }
  });

  it("6. Enforces 25-token rate limit with Retry-After and ignores spoofed forwarding headers unless trustedProxy is enabled", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ audios: [makeFakeWavBase64()] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    // Without trustProxy, changing X-Forwarded-For on every call must NOT bypass the 25-token limit
    for (let i = 0; i < DEFAULT_RATE_LIMIT_BURST; i++) {
      const okRes = await handleTtsPostRequest(
        makeTtsRequest(
          { text: `Announcement burst ${i}`, languageCode: "en-IN", voice: "female" },
          { headers: { "X-Forwarded-For": `203.0.113.${i + 1}` } },
        ),
        { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock },
      );
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await handleTtsPostRequest(
      makeTtsRequest(
        { text: "Announcement burst overflow", languageCode: "en-IN", voice: "female" },
        { headers: { "X-Forwarded-For": "203.0.113.250" } },
      ),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock },
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    const blockedJson = (await blockedRes.json()) as { code: string };
    expect(blockedJson.code).toBe("TTS_RATE_LIMITED");

    // When trustProxy IS enabled (behind trusted proxy), a separate real IP has its own bucket
    const trustedRes = await handleTtsPostRequest(
      makeTtsRequest(
        { text: "Legitimate trusted-proxy user", languageCode: "en-IN", voice: "female" },
        { headers: { "X-Forwarded-For": "198.51.100.42" } },
      ),
      {
        env: { SARVAM_API_KEY: "secret-1", RAILKURAL_TRUST_PROXY: "1" },
        fetchImpl: fetchMock,
      },
    );
    expect(trustedRes.status).toBe(200);
  });

  it("7. Permits legitimate Tamil -> Hindi -> English -> Ad Simran Bulbul v3 generation smoothly under default limits", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ audios: [makeFakeWavBase64()] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const sections = [
      { languageCode: "ta-IN", text: "பயணிகளின் கனிவான கவனத்திற்கு." },
      { languageCode: "hi-IN", text: "यात्रीगण कृपया ध्यान दें।" },
      { languageCode: "en-IN", text: "May I have your attention please." },
      { languageCode: "en-IN", text: "Visit IRCTC website for online ticket booking." },
    ] as const;

    for (const sec of sections) {
      const res = await handleTtsPostRequest(
        makeTtsRequest({
          text: sec.text,
          languageCode: sec.languageCode,
          voice: "female",
        }),
        { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock },
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("X-TTS-Provider")).toBeNull();
      expect(res.headers.get("X-TTS-Speaker")).toBeNull();
    }

    for (const call of (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls) {
      const sent = JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>;
      expect(sent["model"]).toBe(SARVAM_AUDITION_MODEL);
      expect(sent["speaker"]).toBe("simran");
      expect(sent["pace"]).toBe(0.9);
      expect(sent["temperature"]).toBe(0.4);
    }
  });

  it("8. Coalesces duplicate concurrent server requests, reuses cache on client, and handles 429 cleanly without auto-retry", async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 25));
      return new Response(JSON.stringify({ audios: [makeFakeWavBase64()] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const [resA, resB] = await Promise.all([
      handleTtsPostRequest(
        makeTtsRequest({ text: "Duplicate phrase", languageCode: "ta-IN", voice: "female" }),
        { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock },
      ),
      handleTtsPostRequest(
        makeTtsRequest({ text: "Duplicate phrase", languageCode: "ta-IN", voice: "female" }),
        { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: fetchMock },
      ),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getSarvamServerDiagnostics().deduplicatedRequests).toBe(1);

    // Client handles 429 once without triggering retry loops
    const clientFetch429 = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: "Rate limit hit. Wait 9s.", code: "TTS_RATE_LIMITED" }),
        { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "9" } },
      );
    }) as unknown as typeof fetch;

    await expect(
      fetchSarvamSpeech({
        text: "Rate limited phrase",
        languageCode: "en-IN",
        voice: "female",
        fetchImpl: clientFetch429,
        useCache: false,
      }),
    ).rejects.toMatchObject({
      status: 429,
      code: "TTS_RATE_LIMITED",
      retryAfterSeconds: 9,
    });
    expect(clientFetch429).toHaveBeenCalledTimes(1);

    // Verify client cache check prevents network calls on hit
    const storeMap = new Map<string, unknown>();
    const fakeIdb: IDBFactory = {
      cmp: (a: unknown, b: unknown) => (a === b ? 0 : String(a) < String(b) ? -1 : 1),
      databases: async () => [],
      deleteDatabase: vi.fn(),
      open: () => {
        const db = {
          objectStoreNames: { contains: () => true },
          close: vi.fn(),
          transaction: () => {
            const tx = {
              oncomplete: null as (() => void) | null,
              objectStore: () => ({
                indexNames: { contains: () => false },
                openCursor: () => {
                  const req = {
                    result: null,
                    onsuccess: null as (() => void) | null,
                    onerror: null,
                  };
                  queueMicrotask(() => req.onsuccess?.());
                  return req;
                },
                get: (k: string) => {
                  const req = {
                    result: undefined as unknown,
                    onsuccess: null as (() => void) | null,
                  };
                  queueMicrotask(() => {
                    req.result = storeMap.get(k);
                    req.onsuccess?.();
                  });
                  return req;
                },
                put: (v: { key: string }) => {
                  const req = { result: v.key, onsuccess: null as (() => void) | null };
                  queueMicrotask(() => {
                    storeMap.set(v.key, v);
                    req.onsuccess?.();
                  });
                  return req;
                },
              }),
            };
            setTimeout(() => tx.oncomplete?.(), 5);
            return tx as unknown as IDBTransaction;
          },
        };
        const req = {
          result: db,
          onsuccess: null as (() => void) | null,
          onupgradeneeded: null,
          onerror: null,
        };
        queueMicrotask(() => req.onsuccess?.());
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    (globalThis as { indexedDB?: IDBFactory }).indexedDB = fakeIdb;
    const settings = resolveCanonicalTtsSettings({
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
    });
    const cacheKey = await computeTtsCacheKey({ text: "Cached clip", settings });
    await putCachedAudio({
      key: cacheKey,
      language: "en",
      voicePersona: "simran",
      audioData: new ArrayBuffer(16),
      speaker: "simran",
      provider: "bulbul:v3",
      settings,
    });
    const cachedHit = await getCachedAudio(cacheKey);
    expect(cachedHit).not.toBeNull();

    const networkGuardMock = vi.fn();
    const offlineCachedRes = await fetchSarvamSpeech({
      text: "Cached clip",
      languageCode: "en-IN",
      voice: "female",
      model: "bulbul:v3",
      speaker: "simran",
      fetchImpl: networkGuardMock as unknown as typeof fetch,
    });
    expect(offlineCachedRes.cacheStatus).toBe("hit");
    expect(networkGuardMock).not.toHaveBeenCalled();
  });

  it("9. Maps upstream timeouts to 504 SARVAM_TIMEOUT and network failures to 502 SARVAM_NETWORK_ERROR safely", async () => {
    const slowFetch = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Timed out", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    const timeoutRes = await handleTtsPostRequest(
      makeTtsRequest({ text: "Timeout check", languageCode: "en-IN", voice: "female" }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: slowFetch, timeoutMs: 20 },
    );
    expect(timeoutRes.status).toBe(504);
    expect(((await timeoutRes.json()) as { code: string }).code).toBe("SARVAM_TIMEOUT");

    const networkFailFetch = vi.fn(async () => {
      throw new TypeError("fetch failed: ECONNREFUSED internal-host:8443");
    }) as unknown as typeof fetch;

    const netRes = await handleTtsPostRequest(
      makeTtsRequest({ text: "Network check", languageCode: "en-IN", voice: "female" }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: networkFailFetch },
    );
    expect(netRes.status).toBe(502);
    const netJson = (await netRes.json()) as { code: string; error: string };
    expect(netJson.code).toBe("SARVAM_NETWORK_ERROR");
    expect(netJson.error).not.toContain("ECONNREFUSED");
    expect(netJson.error).not.toContain("internal-host");
  });

  it("10. Maps upstream 401/403, 402 quota exhaustion, 429 rate-limit, and raw HTML safely without leaking upstream internals", async () => {
    const authFailFetch = vi.fn(
      async () => new Response("Unauthorized key sk-abc", { status: 401 }),
    );
    const authRes = await handleTtsPostRequest(
      makeTtsRequest({ text: "Auth check", languageCode: "en-IN", voice: "female" }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: authFailFetch as unknown as typeof fetch },
    );
    expect(authRes.status).toBe(502);
    expect(((await authRes.json()) as { code: string }).code).toBe("SARVAM_AUTH_ERROR");

    const quotaFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: "Insufficient credits remaining" } }), {
          status: 402,
          headers: { "Content-Type": "application/json" },
        }),
    );
    const quotaRes = await handleTtsPostRequest(
      makeTtsRequest({ text: "Quota check", languageCode: "en-IN", voice: "female" }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: quotaFetch as unknown as typeof fetch },
    );
    expect(quotaRes.status).toBe(402);
    expect(((await quotaRes.json()) as { code: string }).code).toBe("SARVAM_QUOTA_EXCEEDED");

    const upstream429Fetch = vi.fn(
      async () => new Response("", { status: 429, headers: { "Retry-After": "12" } }),
    );
    const r429 = await handleTtsPostRequest(
      makeTtsRequest({ text: "Upstream 429 check", languageCode: "en-IN", voice: "female" }),
      {
        env: { SARVAM_API_KEY: "secret-1" },
        fetchImpl: upstream429Fetch as unknown as typeof fetch,
      },
    );
    expect(r429.status).toBe(429);
    expect(r429.headers.get("Retry-After")).toBe("12");

    const htmlErrorFetch = vi.fn(
      async () =>
        new Response(
          "<html><body><h1>500 Stacktrace</h1><pre>at /srv/app/secret.ts:9</pre></body></html>",
          {
            status: 500,
            headers: { "Content-Type": "text/html" },
          },
        ),
    );
    const htmlRes = await handleTtsPostRequest(
      makeTtsRequest({ text: "HTML strip check", languageCode: "en-IN", voice: "female" }),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: htmlErrorFetch as unknown as typeof fetch },
    );
    expect(htmlRes.status).toBe(502);
    const htmlBody = await htmlRes.text();
    expect(htmlBody).not.toContain("/srv/app");
    expect(htmlBody).not.toContain("Stacktrace");
  });

  it("11. Handles independent multi-caller cancellation cleanly without aborting remaining callers, and aborts upstream only when all callers cancel", async () => {
    let capturedUpstreamSignal: AbortSignal | undefined;
    let resolveUpstream: ((res: Response) => void) | undefined;

    const slowFetch = vi.fn((_url: string, init?: RequestInit) => {
      capturedUpstreamSignal = init?.signal ?? undefined;
      return new Promise<Response>((resolve, reject) => {
        resolveUpstream = resolve;
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted upstream", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    const controllerA = new AbortController();
    const controllerB = new AbortController();

    const pA = handleTtsPostRequest(
      makeTtsRequest(
        { text: "Shared synthesis line", languageCode: "ta-IN", voice: "female" },
        { signal: controllerA.signal },
      ),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: slowFetch },
    );

    const pB = handleTtsPostRequest(
      makeTtsRequest(
        { text: "Shared synthesis line", languageCode: "ta-IN", voice: "female" },
        { signal: controllerB.signal },
      ),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: slowFetch },
    );

    await new Promise((r) => setTimeout(r, 15));
    expect(slowFetch).toHaveBeenCalledTimes(1);

    // Caller A cancels; Caller B still awaits -> upstream MUST remain active!
    controllerA.abort();
    const resA = await pA;
    expect(resA.status).toBe(499);
    expect(capturedUpstreamSignal?.aborted).toBe(false);

    // Now finish upstream for Caller B
    resolveUpstream!(
      new Response(JSON.stringify({ audios: [makeFakeWavBase64()] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const resB = await pB;
    expect(resB.status).toBe(200);

    // Next: all callers cancel -> upstream MUST abort cleanly
    let secondSignal: AbortSignal | undefined;
    const secondFetch = vi.fn((_url: string, init?: RequestInit) => {
      secondSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted upstream", "AbortError"));
        });
      });
    }) as unknown as typeof fetch;

    const c1 = new AbortController();
    const c2 = new AbortController();
    const req1 = handleTtsPostRequest(
      makeTtsRequest(
        { text: "Both cancel", languageCode: "en-IN", voice: "female" },
        { signal: c1.signal },
      ),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: secondFetch },
    );
    const req2 = handleTtsPostRequest(
      makeTtsRequest(
        { text: "Both cancel", languageCode: "en-IN", voice: "female" },
        { signal: c2.signal },
      ),
      { env: { SARVAM_API_KEY: "secret-1" }, fetchImpl: secondFetch },
    );

    await new Promise((r) => setTimeout(r, 15));
    c1.abort();
    expect(secondSignal?.aborted).toBe(false);
    c2.abort();
    await Promise.all([req1, req2]);
    expect(secondSignal?.aborted).toBe(true);
  });

  it("12. Emits aggregate diagnostics with zero secret or payload leakage", async () => {
    const diag = getSarvamServerDiagnostics();
    expect(typeof diag.rejectedRequests).toBe("number");
    expect(typeof diag.rateLimitedRequests).toBe("number");
    expect(typeof diag.upstreamTimeouts).toBe("number");
    expect(typeof diag.deduplicatedRequests).toBe("number");
    const serialized = JSON.stringify(diag);
    expect(serialized).not.toMatch(/sarvam_api_key|sk-|bearer|text|203\.0\.113/i);
  });

  it("13. Detects chained Error: aborted disconnects cleanly and handles stream-aborted POST bodies as 499 without hiding real errors", async () => {
    const inner = Object.assign(new Error("aborted"), { code: "ECONNRESET" });
    const outer = new Error("aborted", { cause: inner });

    expect(isClientAbortError(outer)).toBe(true);
    expect(isClientAbortError(new DOMException("Aborted", "AbortError"))).toBe(true);
    expect(isClientAbortError(new TypeError("Cannot read properties of undefined"))).toBe(false);
    expect(isClientAbortError(new Error("Upstream connection dropped"))).toBe(false);

    // Mid-stream POST body abort (Node IncomingMessage emitting Error("aborted"))
    const abortedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"text":"partial"'));
        controller.error(inner);
      },
    });
    const abortedReq = new Request("http://localhost:3000/api/tts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
      },
      body: abortedStream,
      duplex: "half",
    } as RequestInit);

    const beforeDiag = getSarvamServerDiagnostics();
    const res = await handleTtsPostRequest(abortedReq, { env: { SARVAM_API_KEY: "secret-1" } });
    const afterDiag = getSarvamServerDiagnostics();

    expect(res.status).toBe(499);
    expect(afterDiag.abortedRequests).toBe(beforeDiag.abortedRequests + 1);
    expect(afterDiag.rejectedRequests).toBe(beforeDiag.rejectedRequests);
  });
});
