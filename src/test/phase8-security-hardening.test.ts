import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  handleAuthProxyRequest,
  resetAuthRateLimiterForTests,
  SIGN_IN_RATE_LIMIT_BURST,
} from "@/lib/railkural/auth.server";
import {
  ALL_HTTP_METHODS,
  buildSecurityHeaders,
  HSTS_HEADER_VALUE,
  isStrictJsonContentType,
  methodNotAllowedResponse,
  PERMISSIONS_POLICY_VALUE,
  resolveValidatedOrigin,
  withAllowedMethods,
} from "@/lib/railkural/request-security";
import {
  __resetSarvamServerStateForTests,
  DEFAULT_FALLBACK_AGGREGATE_BURST,
  DEFAULT_RATE_LIMIT_BURST,
  getSarvamServerDiagnostics,
  handleTtsPostRequest,
  TTS_FALLBACK_COOKIE_NAME,
} from "@/lib/railkural/sarvam.server";

const SAMPLE_WAV_BASE64 = Buffer.from(Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4])).toString(
  "base64",
);

function extractCookiePair(response: Response, cookieName: string): string | null {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return null;
  const firstSegment = setCookie.split(";")[0]?.trim() ?? "";
  return firstSegment.startsWith(`${cookieName}=`) ? firstSegment : null;
}

describe("Phase 8 – Final Security Hardening", () => {
  const originalTrustProxy = process.env["RAILKURAL_TRUST_PROXY"];
  const originalNeonAuthBaseUrl = process.env["NEON_AUTH_BASE_URL"];
  const originalAdminAllowedEmail = process.env["ADMIN_ALLOWED_EMAIL"];

  beforeEach(() => {
    delete process.env["RAILKURAL_TRUST_PROXY"];
    process.env["NEON_AUTH_BASE_URL"] = "https://auth.example.neon.tech/neondb/auth";
    process.env["ADMIN_ALLOWED_EMAIL"] = "admin@example.com";
    resetAuthRateLimiterForTests();
    __resetSarvamServerStateForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalTrustProxy === undefined) {
      delete process.env["RAILKURAL_TRUST_PROXY"];
    } else {
      process.env["RAILKURAL_TRUST_PROXY"] = originalTrustProxy;
    }
    if (originalNeonAuthBaseUrl === undefined) {
      delete process.env["NEON_AUTH_BASE_URL"];
    } else {
      process.env["NEON_AUTH_BASE_URL"] = originalNeonAuthBaseUrl;
    }
    if (originalAdminAllowedEmail === undefined) {
      delete process.env["ADMIN_ALLOWED_EMAIL"];
    } else {
      process.env["ADMIN_ALLOWED_EMAIL"] = originalAdminAllowedEmail;
    }
    resetAuthRateLimiterForTests();
    __resetSarvamServerStateForTests();
  });

  it("1. Rejects cross-origin and Sec-Fetch-Site: cross-site POST /api/tts requests", async () => {
    const fetchMock = vi.fn();

    const crossOrigin = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example.net",
        },
        body: JSON.stringify({ text: "Hello", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(crossOrigin.status).toBe(403);
    expect(crossOrigin.headers.get("cache-control")).toContain("no-store");
    expect(((await crossOrigin.json()) as { code: string }).code).toBe("INVALID_ORIGIN");

    const crossSiteFetch = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "Sec-Fetch-Site": "cross-site",
        },
        body: JSON.stringify({ text: "Hello", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(crossSiteFetch.status).toBe(403);
    expect(((await crossSiteFetch.json()) as { code: string }).code).toBe("INVALID_ORIGIN");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("2. Rejects missing, null, or malformed Origin headers on POST /api/tts", async () => {
    const fetchMock = vi.fn();
    const cases: Array<Record<string, string>> = [
      { "Content-Type": "application/json" },
      { "Content-Type": "application/json", Origin: "null" },
      { "Content-Type": "application/json", Origin: "not-a-valid-url" },
      { "Content-Type": "application/json", Origin: "javascript:alert(1)" },
    ];

    for (const headers of cases) {
      const res = await handleTtsPostRequest(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers,
          body: JSON.stringify({ text: "Hello", languageCode: "en-IN" }),
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock as unknown as typeof fetch },
      );
      expect(res.status).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe("INVALID_ORIGIN");
    }

    expect(
      resolveValidatedOrigin(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers: {
            Origin: "https://spoofed.example.net",
            "X-Forwarded-Host": "spoofed.example.net",
          },
        }),
        "POST",
        {},
      ),
    ).toBeNull();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("3. Rejects text/plain, form submissions, and missing Content-Type on POST /api/tts", async () => {
    const fetchMock = vi.fn();
    const mediaTypes = [
      null,
      "text/plain",
      "text/plain; charset=utf-8",
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=----abc",
      "application/ld+json",
    ];

    for (const contentType of mediaTypes) {
      const headers: Record<string, string> = {
        Origin: "https://railkural.example.com",
      };
      if (contentType !== null) {
        headers["Content-Type"] = contentType;
      }

      const res = await handleTtsPostRequest(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers,
          body: JSON.stringify({ text: "Hello", languageCode: "en-IN" }),
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock as unknown as typeof fetch },
      );
      expect(res.status).toBe(415);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(((await res.json()) as { code: string }).code).toBe("UNSUPPORTED_MEDIA_TYPE");
    }

    expect(isStrictJsonContentType("application/json")).toBe(true);
    expect(isStrictJsonContentType("application/json; charset=utf-8")).toBe(true);
    expect(isStrictJsonContentType("text/plain")).toBe(false);
    expect(isStrictJsonContentType(null)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("4. Accepts legitimate same-origin application/json POST /api/tts requests", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ request_id: "req-ok", audios: [SAMPLE_WAV_BASE64] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const res = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Origin: "https://railkural.example.com",
          "Sec-Fetch-Site": "same-origin",
        },
        body: JSON.stringify({
          text: "Train number one two six three one.",
          languageCode: "en-IN",
        }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("audio/wav");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("5. Prevents spoofed x-real-ip and x-forwarded-for from bypassing auth rate limiting when proxy trust is disabled", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ code: "INVALID_CREDENTIALS" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    for (let i = 0; i < SIGN_IN_RATE_LIMIT_BURST; i += 1) {
      const res = await handleAuthProxyRequest(
        new Request("https://railkural.example.com/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
            "x-real-ip": `198.51.100.${i + 1}`,
            "x-forwarded-for": `203.0.113.${i + 1}`,
          },
          body: JSON.stringify({ email: "admin@example.com", password: "wrong-password" }),
        }),
        { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
      );
      expect(res.status).toBe(401);
    }

    const blocked = await handleAuthProxyRequest(
      new Request("https://railkural.example.com/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "x-real-ip": "198.51.100.250",
          "x-forwarded-for": "203.0.113.250",
        },
        body: JSON.stringify({ email: "admin@example.com", password: "wrong-password" }),
      }),
      { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
    );

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(((await blocked.json()) as { code: string }).code).toBe("AUTH_RATE_LIMIT");
  });

  it("6. Trusts forwarded client IP headers for auth rate limiting only when RAILKURAL_TRUST_PROXY === '1'", async () => {
    process.env["RAILKURAL_TRUST_PROXY"] = "1";

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ code: "INVALID_CREDENTIALS" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    for (let i = 0; i < SIGN_IN_RATE_LIMIT_BURST; i += 1) {
      const res = await handleAuthProxyRequest(
        new Request("https://railkural.example.com/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
            "x-real-ip": "198.51.100.10",
          },
          body: JSON.stringify({ email: "admin@example.com", password: "wrong-password" }),
        }),
        { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
      );
      expect(res.status).toBe(401);
    }

    const sameIpBlocked = await handleAuthProxyRequest(
      new Request("https://railkural.example.com/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "x-real-ip": "198.51.100.10",
        },
        body: JSON.stringify({ email: "admin@example.com", password: "wrong-password" }),
      }),
      { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
    );
    expect(sameIpBlocked.status).toBe(429);

    const otherIpAllowed = await handleAuthProxyRequest(
      new Request("https://railkural.example.com/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "x-real-ip": "198.51.100.20",
        },
        body: JSON.stringify({ email: "admin@example.com", password: "wrong-password" }),
      }),
      { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
    );
    expect(otherIpAllowed.status).toBe(401);
  });

  it("7. Returns 405 JSON with no-store and exact Allow header for all unsupported HTTP methods", async () => {
    const wrapped = withAllowedMethods<{ request: Request }>({
      GET: () => Response.json({ ok: true }),
      PUT: () => Response.json({ updated: true }),
    });

    for (const method of ALL_HTTP_METHODS) {
      const response = await wrapped[method]({
        request: new Request("https://railkural.example.com/api/admin/settings", { method }),
      });
      if (method === "GET" || method === "PUT") {
        expect(response.status).toBe(200);
      } else {
        expect(response.status).toBe(405);
        expect(response.headers.get("Allow")).toBe("GET, PUT");
        expect(response.headers.get("Cache-Control")).toContain("no-store");
        expect(response.headers.get("Content-Type")).toContain("application/json");
        expect(((await response.json()) as { code: string }).code).toBe("METHOD_NOT_ALLOWED");
      }
    }

    const postOnly = methodNotAllowedResponse(["post"]);
    expect(postOnly.status).toBe(405);
    expect(postOnly.headers.get("Allow")).toBe("POST");
  });

  it("8. Builds strict production security headers while preserving fonts, media, worker, and AI Studio preview compatibility", () => {
    const prodPublic = buildSecurityHeaders({
      pathname: "/",
      urlProtocol: "https:",
      hostname: "railkural.example.com",
      nodeEnv: "production",
    });
    expect(prodPublic["X-Content-Type-Options"]).toBe("nosniff");
    expect(prodPublic["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(prodPublic["Permissions-Policy"]).toBe(PERMISSIONS_POLICY_VALUE);
    expect(prodPublic["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(prodPublic["Strict-Transport-Security"]).toBe(HSTS_HEADER_VALUE);
    expect(prodPublic["Content-Security-Policy"]).toContain("script-src 'self' 'unsafe-inline'");
    expect(prodPublic["Content-Security-Policy"]).not.toContain("'unsafe-eval'");
    expect(prodPublic["Content-Security-Policy"]).toContain("https://fonts.googleapis.com");
    expect(prodPublic["Content-Security-Policy"]).toContain("https://fonts.gstatic.com");
    expect(prodPublic["Content-Security-Policy"]).toContain("https://cdn.jsdelivr.net");
    expect(prodPublic["Content-Security-Policy"]).toContain("https://huggingface.co");
    expect(prodPublic["Content-Security-Policy"]).toContain("'wasm-unsafe-eval'");
    expect(prodPublic["Content-Security-Policy"]).toContain("media-src 'self' blob: data:");
    expect(prodPublic["Content-Security-Policy"]).toContain("worker-src 'self' blob:");
    expect(prodPublic["Content-Security-Policy"]).toContain("frame-ancestors 'self'");

    const prodAdmin = buildSecurityHeaders({
      pathname: "/admin/login",
      urlProtocol: "https:",
      hostname: "railkural.example.com",
      nodeEnv: "production",
    });
    expect(prodAdmin["Referrer-Policy"]).toBe("no-referrer");
    expect(prodAdmin["X-Frame-Options"]).toBe("DENY");
    expect(prodAdmin["Content-Security-Policy"]).toContain("frame-ancestors 'none'");

    const prodApi = buildSecurityHeaders({
      pathname: "/api/public/config",
      urlProtocol: "https:",
      hostname: "railkural.example.com",
      nodeEnv: "production",
    });
    expect(prodApi["X-Frame-Options"]).toBe("DENY");
    expect(prodApi["Content-Security-Policy"]).toContain("default-src 'none'");
    expect(prodApi["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(prodApi["Strict-Transport-Security"]).toBe(HSTS_HEADER_VALUE);

    const authApi = buildSecurityHeaders({
      pathname: "/api/auth/get-session",
      urlProtocol: "https:",
      hostname: "railkural.example.com",
      nodeEnv: "production",
    });
    expect(authApi["Referrer-Policy"]).toBe("no-referrer");

    const httpLoopback = buildSecurityHeaders({
      pathname: "/",
      urlProtocol: "http:",
      hostname: "127.0.0.1",
      forwardedProto: "https",
      nodeEnv: "production",
    });
    expect(httpLoopback["Strict-Transport-Security"]).toBeUndefined();

    const aiStudioPreview = buildSecurityHeaders({
      pathname: "/",
      urlProtocol: "https:",
      hostname: "ais-dev-example123.asia-east1.run.app",
      nodeEnv: "production",
    });
    expect(aiStudioPreview["X-Frame-Options"]).toBeUndefined();
    expect(aiStudioPreview["Content-Security-Policy"]).toContain(
      "frame-ancestors 'self' https://aistudio.google.com",
    );
  });

  it("9. Rejects spoofed IP headers and forged cookies from creating separate TTS rate-limit identities", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ request_id: "req-rl", audios: [SAMPLE_WAV_BASE64] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    for (let i = 0; i < DEFAULT_RATE_LIMIT_BURST; i += 1) {
      const res = await handleTtsPostRequest(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
            "X-Forwarded-For": `203.0.113.${i + 1}`,
            "X-Real-IP": `198.51.100.${i + 1}`,
            "CF-Connecting-IP": `192.0.2.${i + 1}`,
            Cookie: `${TTS_FALLBACK_COOKIE_NAME}=forgedTokenId000000000${i}.invalidSignature00000000000000000000000000`,
          },
          body: JSON.stringify({ text: `Burst ${i}`, languageCode: "en-IN" }),
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
      );
      expect(res.status).toBe(200);
    }

    const blocked = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "X-Forwarded-For": "203.0.113.250",
          "X-Real-IP": "198.51.100.250",
          "CF-Connecting-IP": "192.0.2.250",
        },
        body: JSON.stringify({ text: "Overflow", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("set-cookie")).toBeNull();
    const blockedText = await blocked.text();
    expect(blockedText).not.toMatch(/203\.0\.113|198\.51\.100|192\.0\.2|fallback:|fb:/i);
    expect(JSON.stringify(getSarvamServerDiagnostics())).not.toMatch(
      /203\.0\.113|198\.51\.100|192\.0\.2|fallback:|fb:/i,
    );
  });

  it("10. Uses trusted proxy IP headers for TTS only when RAILKURAL_TRUST_PROXY === '1' and IP is valid", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ request_id: "req-tp", audios: [SAMPLE_WAV_BASE64] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    // Non-"1" values such as "true" or TRUST_PROXY="1" must NOT enable proxy trust
    for (let i = 0; i < DEFAULT_RATE_LIMIT_BURST; i += 1) {
      const res = await handleTtsPostRequest(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
            "X-Forwarded-For": `198.51.100.${i + 1}`,
          },
          body: JSON.stringify({ text: `Non-strict ${i}`, languageCode: "en-IN" }),
        }),
        {
          env: {
            SARVAM_API_KEY: "test-secret",
            RAILKURAL_TRUST_PROXY: "true",
            TRUST_PROXY: "1",
          },
          fetchImpl: fetchMock,
        },
      );
      expect(res.status).toBe(200);
    }

    const stillBlocked = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "X-Forwarded-For": "198.51.100.240",
        },
        body: JSON.stringify({ text: "Non-strict overflow", languageCode: "en-IN" }),
      }),
      {
        env: {
          SARVAM_API_KEY: "test-secret",
          RAILKURAL_TRUST_PROXY: "true",
          TRUST_PROXY: "1",
        },
        fetchImpl: fetchMock,
      },
    );
    expect(stillBlocked.status).toBe(429);

    // Malformed IP header under RAILKURAL_TRUST_PROXY === "1" must fall back safely (not create a bucket)
    const malformed = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "X-Forwarded-For": "not-a-valid-ip-address",
        },
        body: JSON.stringify({ text: "Malformed IP", languageCode: "en-IN" }),
      }),
      {
        env: { SARVAM_API_KEY: "test-secret", RAILKURAL_TRUST_PROXY: "1" },
        fetchImpl: fetchMock,
      },
    );
    expect(malformed.status).toBe(429);

    // Valid IP under RAILKURAL_TRUST_PROXY === "1" gets its own isolated bucket without setting a fallback cookie
    const validTrusted = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          "X-Real-IP": "198.51.100.77",
        },
        body: JSON.stringify({ text: "Trusted client", languageCode: "en-IN" }),
      }),
      {
        env: { SARVAM_API_KEY: "test-secret", RAILKURAL_TRUST_PROXY: "1" },
        fetchImpl: fetchMock,
      },
    );
    expect(validTrusted.status).toBe(200);
    expect(validTrusted.headers.get("set-cookie")).toBeNull();
  });

  it("11. Isolates legitimate visitors via server-signed opaque fallback cookies while enforcing a bounded aggregate ceiling", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ request_id: "req-fb", audios: [SAMPLE_WAV_BASE64] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const firstA = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
        },
        body: JSON.stringify({ text: "Visitor A first", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );
    expect(firstA.status).toBe(200);
    const setCookieA = firstA.headers.get("set-cookie") ?? "";
    expect(setCookieA).toContain("HttpOnly");
    expect(setCookieA).toContain("SameSite=Lax");
    expect(setCookieA).toContain("Path=/api/tts");
    expect(setCookieA).toContain("Secure");
    const cookieA = extractCookiePair(firstA, TTS_FALLBACK_COOKIE_NAME);
    expect(cookieA).toBeTruthy();

    const firstB = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
        },
        body: JSON.stringify({ text: "Visitor B first", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );
    expect(firstB.status).toBe(200);
    const cookieB = extractCookiePair(firstB, TTS_FALLBACK_COOKIE_NAME);
    expect(cookieB).toBeTruthy();
    expect(cookieB).not.toBe(cookieA);

    // Exhaust Visitor A's signed cookie bucket
    for (let i = 0; i < DEFAULT_RATE_LIMIT_BURST; i += 1) {
      await handleTtsPostRequest(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
            Cookie: cookieA!,
          },
          body: JSON.stringify({ text: `Visitor A ${i}`, languageCode: "en-IN" }),
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
      );
    }

    const blockedA = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          Cookie: cookieA!,
        },
        body: JSON.stringify({ text: "Visitor A overflow", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );
    expect(blockedA.status).toBe(429);

    // Visitor B remains unaffected with their own signed cookie bucket
    const allowedB = await handleTtsPostRequest(
      new Request("https://railkural.example.com/api/tts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
          Cookie: cookieB!,
        },
        body: JSON.stringify({ text: "Visitor B still allowed", languageCode: "en-IN" }),
      }),
      { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
    );
    expect(allowedB.status).toBe(200);

    // Aggregate fallback ceiling still stops unbounded abuse across multiple cookies
    __resetSarvamServerStateForTests();
    const cookies: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const r = await handleTtsPostRequest(
        new Request("https://railkural.example.com/api/tts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
          },
          body: JSON.stringify({ text: `Mint ${i}`, languageCode: "en-IN" }),
        }),
        { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
      );
      expect(r.status).toBe(200);
      cookies.push(extractCookiePair(r, TTS_FALLBACK_COOKIE_NAME)!);
    }

    let served = 6;
    let hitAggregate429 = false;
    for (let round = 0; round < 20 && !hitAggregate429; round += 1) {
      for (const cookie of cookies) {
        const r = await handleTtsPostRequest(
          new Request("https://railkural.example.com/api/tts", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "https://railkural.example.com",
              Cookie: cookie,
            },
            body: JSON.stringify({ text: `Agg ${round}`, languageCode: "en-IN" }),
          }),
          { env: { SARVAM_API_KEY: "test-secret" }, fetchImpl: fetchMock },
        );
        if (r.status === 429) {
          hitAggregate429 = true;
          break;
        }
        expect(r.status).toBe(200);
        served += 1;
      }
    }
    expect(hitAggregate429).toBe(true);
    expect(served).toBeLessThanOrEqual(DEFAULT_FALLBACK_AGGREGATE_BURST);
  });

  it("12. Rejects non-allowlisted sign-in emails with generic 401 before calling Neon Auth", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const disallowedEmails = [
      "intruder@example.com",
      "admin@example.org",
      "admin+tag@example.com",
      "other@railkural.test",
    ];

    for (const email of disallowedEmails) {
      const res = await handleAuthProxyRequest(
        new Request("https://railkural.example.com/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://railkural.example.com",
          },
          body: JSON.stringify({ email, password: "some-password-123" }),
        }),
        { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
      );

      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(res.headers.get("pragma")).toBe("no-cache");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await res.json()).toEqual({
        error: "Invalid email or password.",
        code: "AUTH_INVALID_CREDENTIALS",
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();

    // Missing ADMIN_ALLOWED_EMAIL fails closed before upstream
    delete process.env["ADMIN_ALLOWED_EMAIL"];
    const unconfigured = await handleAuthProxyRequest(
      new Request("https://railkural.example.com/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
        },
        body: JSON.stringify({ email: "admin@example.com", password: "some-password-123" }),
      }),
      { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
    );
    expect(unconfigured.status).toBe(503);
    expect(((await unconfigured.json()) as { code: string }).code).toBe("AUTH_NOT_CONFIGURED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("13. Forwards the permitted admin email (case-insensitive, trimmed) to Neon Auth sign-in", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          redirect: false,
          user: {
            id: "usr_admin",
            name: "Admin",
            email: "admin@example.com",
            emailVerified: true,
            role: "admin",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await handleAuthProxyRequest(
      new Request("https://railkural.example.com/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://railkural.example.com",
        },
        body: JSON.stringify({ email: "  AdMiN@Example.COM  ", password: "valid-password" }),
      }),
      { fetchImpl: fetchMock, now: () => 1_700_000_000_000 },
    );

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [upstreamUrl, init] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe("https://auth.example.neon.tech/neondb/auth/sign-in/email");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "admin@example.com",
      password: "valid-password",
    });
  });
});
