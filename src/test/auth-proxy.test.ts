import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthClientError,
  extractResetParamsFromUrl,
  getSession,
  requestPasswordReset,
  resetPassword,
  sendAdminVerificationCode,
  signInWithEmail,
  signOut,
  verifyAdminVerificationCode,
} from "@/lib/railkural/auth-client";
import {
  getAdminAllowedEmail,
  handleAuthProxyRequest,
  resetAuthRateLimiterForTests,
  sanitizeSetCookieHeader,
} from "@/lib/railkural/auth.server";

const TEST_NEON_BASE = "https://ep-test-auth.neonauth.example.test/neondb/auth";
const TEST_ORIGIN = "https://railkural.example.test";
const LOCAL_ORIGIN = "http://localhost:3000";

function assertNoStoreHeaders(response: Response): void {
  const cacheControl = response.headers.get("cache-control") ?? "";
  expect(cacheControl).toContain("no-store");
  expect(response.headers.get("pragma")).toBe("no-cache");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
}

function getSetCookies(response: Response): string[] {
  const headersWithGetSetCookie = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headersWithGetSetCookie.getSetCookie === "function") {
    return headersWithGetSetCookie.getSetCookie();
  }
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

describe("Neon Auth proxy (auth.server.ts)", () => {
  const originalBaseUrl = process.env["NEON_AUTH_BASE_URL"];
  const originalAdminEmail = process.env["ADMIN_ALLOWED_EMAIL"];
  const originalTrustProxy = process.env["RAILKURAL_TRUST_PROXY"];

  beforeEach(() => {
    process.env["NEON_AUTH_BASE_URL"] = TEST_NEON_BASE;
    process.env["ADMIN_ALLOWED_EMAIL"] = "  Admin@RailKural.Test ";
    delete process.env["RAILKURAL_TRUST_PROXY"];
    resetAuthRateLimiterForTests();
  });

  afterEach(() => {
    if (originalBaseUrl === undefined) {
      delete process.env["NEON_AUTH_BASE_URL"];
    } else {
      process.env["NEON_AUTH_BASE_URL"] = originalBaseUrl;
    }
    if (originalAdminEmail === undefined) {
      delete process.env["ADMIN_ALLOWED_EMAIL"];
    } else {
      process.env["ADMIN_ALLOWED_EMAIL"] = originalAdminEmail;
    }
    if (originalTrustProxy === undefined) {
      delete process.env["RAILKURAL_TRUST_PROXY"];
    } else {
      process.env["RAILKURAL_TRUST_PROXY"] = originalTrustProxy;
    }
    vi.restoreAllMocks();
  });

  it("normalizes ADMIN_ALLOWED_EMAIL and rejects invalid values", () => {
    expect(getAdminAllowedEmail()).toBe("admin@railkural.test");
    process.env["ADMIN_ALLOWED_EMAIL"] = "not-an-email";
    expect(getAdminAllowedEmail()).toBeNull();
    delete process.env["ADMIN_ALLOWED_EMAIL"];
    expect(getAdminAllowedEmail()).toBeNull();
  });

  it("proxies POST /sign-in/email, relays hardened host-only cookie, and strips session token", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          redirect: false,
          token: "secret-raw-session-token-123",
          url: "https://ep-test-auth.neonauth.example.test/should-not-leak",
          user: {
            id: "usr_01",
            name: "Station Admin",
            email: "admin@railkural.test",
            emailVerified: true,
            role: "admin",
            banned: false,
            createdAt: "2026-12-28T00:00:00.000Z",
          },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Set-Cookie":
              "__Secure-neon-auth.session_token=tok_abc.sig==; Domain=.neonauth.example.test; Path=/neondb/auth; HttpOnly; Secure; SameSite=None; Max-Age=604800; Expires=Mon, 04 Jan 2027 00:00:00 GMT",
          },
        },
      ),
    );

    const request = new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        Host: "railkural.example.test",
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify({
        email: "admin@railkural.test",
        password: "correct-horse-battery-staple",
        rememberMe: true,
      }),
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [upstreamUrl, upstreamInit] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe(`${TEST_NEON_BASE}/sign-in/email`);
    expect(upstreamInit?.method).toBe("POST");
    expect(upstreamInit?.redirect).toBe("manual");
    const outboundHeaders = new Headers(upstreamInit?.headers);
    expect(outboundHeaders.get("origin")).toBe(TEST_ORIGIN);
    expect(JSON.parse(String(upstreamInit?.body))).toEqual({
      email: "admin@railkural.test",
      password: "correct-horse-battery-staple",
      rememberMe: true,
    });

    const setCookies = getSetCookies(response);
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toBe(
      "__Secure-neon-auth.session_token=tok_abc.sig==; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800; Expires=Mon, 04 Jan 2027 00:00:00 GMT",
    );
    expect(setCookies[0]).not.toMatch(/;\s*Domain=/i);

    const bodyText = await response.text();
    expect(bodyText).not.toContain("secret-raw-session-token-123");
    expect(bodyText).not.toContain("should-not-leak");
    expect(bodyText).not.toContain("tok_abc.sig==");
    const body = JSON.parse(bodyText) as Record<string, unknown>;
    expect(body).toEqual({
      redirect: false,
      user: {
        id: "usr_01",
        name: "Station Admin",
        email: "admin@railkural.test",
        emailVerified: true,
        role: "admin",
        banned: false,
        createdAt: "2026-12-28T00:00:00.000Z",
      },
    });
  });

  it("forwards only Neon auth cookies on GET /get-session and strips session.token", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          session: {
            id: "sess_01",
            userId: "usr_01",
            expiresAt: "2027-01-04T00:00:00.000Z",
            token: "never-expose-session-token",
            ipAddress: "203.0.113.5",
            userAgent: "TestAgent/1.0",
          },
          user: {
            id: "usr_01",
            name: "Station Admin",
            email: "admin@railkural.test",
            emailVerified: true,
            role: "admin",
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    const request = new Request(`${TEST_ORIGIN}/api/auth/get-session?disableCookieCache=true`, {
      method: "GET",
      headers: {
        Cookie: "unrelated_pref=dark; __Secure-neon-auth.session_token=tok_live_999; other=1",
        "Sec-Fetch-Site": "same-origin",
      },
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);

    const [upstreamUrl, upstreamInit] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe(`${TEST_NEON_BASE}/get-session`);
    const forwardedHeaders = new Headers(upstreamInit?.headers);
    expect(forwardedHeaders.get("cookie")).toBe("__Secure-neon-auth.session_token=tok_live_999");

    const text = await response.text();
    expect(text).not.toContain("never-expose-session-token");
    expect(text).not.toContain("203.0.113.5");
    expect(text).not.toContain("TestAgent/1.0");
    expect(JSON.parse(text)).toEqual({
      session: {
        id: "sess_01",
        userId: "usr_01",
        expiresAt: "2027-01-04T00:00:00.000Z",
      },
      user: {
        id: "usr_01",
        name: "Station Admin",
        email: "admin@railkural.test",
        emailVerified: true,
        role: "admin",
      },
    });
  });

  it("returns null on unauthenticated GET /get-session", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("null", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const request = new Request(`${LOCAL_ORIGIN}/api/auth/get-session`, { method: "GET" });
    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(await response.json()).toBeNull();
  });

  it("forwards cookies on POST /sign-out and clears the browser cookie", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ success: true, url: "https://evil.example/redirect" }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie":
            "__Secure-neon-auth.session_token=stale_value; Domain=.neonauth.example.test; Path=/neondb/auth; HttpOnly; Secure; SameSite=None; Max-Age=0",
        },
      }),
    );

    const request = new Request(`${TEST_ORIGIN}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        Cookie: "__Secure-neon-auth.session_token=tok_active_1; unrelated=abc",
      },
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);

    const [upstreamUrl, upstreamInit] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe(`${TEST_NEON_BASE}/sign-out`);
    expect(new Headers(upstreamInit?.headers).get("cookie")).toBe(
      "__Secure-neon-auth.session_token=tok_active_1",
    );

    const setCookies = getSetCookies(response);
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toBe(
      "__Secure-neon-auth.session_token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    );
    expect(await response.json()).toEqual({ success: true });
  });

  it("clears incoming Neon auth cookie on POST /sign-out even if upstream omits Set-Cookie", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const request = new Request(`${TEST_ORIGIN}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        Cookie: "__Secure-neon-auth.session_token=tok_active_2",
      },
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(getSetCookies(response)).toEqual([
      "__Secure-neon-auth.session_token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    ]);
  });

  it("rejects all disallowed endpoints with 404 without calling upstream", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const blockedPaths = [
      "/api/auth/sign-up/email",
      "/api/auth/sign-in/social",
      "/api/auth/sign-in/email-otp",
      "/api/auth/token/anonymous",
      "/api/auth/token",
      "/api/auth/organization/create",
      "/api/auth/invitation/accept",
      "/api/auth/admin/list-users",
      "/api/auth/change-password",
      "/api/auth/open-api/generate-schema",
      "/api/auth/reset-password/tok_abc12345",
      "/api/auth/email-otp/request-password-reset",
      "/api/auth/forget-password/email-otp",
      "/api/auth/change-password",
      "/api/auth/verify-password",
      "/api/auth/admin/set-user-password",
      "/api/auth/sign-in/email/",
      "/api/auth/sign-in%2femail",
      "/api/auth/../api/tts",
    ];

    for (const blockedPath of blockedPaths) {
      const response = await handleAuthProxyRequest(
        new Request(`${TEST_ORIGIN}${blockedPath}`, {
          method: "POST",
          headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
          body: "{}",
        }),
        { fetchImpl: fetchMock },
      );
      expect(response.status, `Expected 404 for ${blockedPath}`).toBe(404);
      assertNoStoreHeaders(response);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects disallowed HTTP methods on allowed routes with 405", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const cases = [
      { path: "/api/auth/sign-in/email", method: "GET", allow: "POST" },
      { path: "/api/auth/sign-in/email", method: "PUT", allow: "POST" },
      { path: "/api/auth/sign-out", method: "GET", allow: "POST" },
      { path: "/api/auth/get-session", method: "POST", allow: "GET" },
      { path: "/api/auth/get-session", method: "DELETE", allow: "GET" },
      { path: "/api/auth/sign-in/email", method: "OPTIONS", allow: "POST" },
      { path: "/api/auth/email-otp/send-verification-otp", method: "GET", allow: "POST" },
      { path: "/api/auth/email-otp/verify-email", method: "GET", allow: "POST" },
    ];

    for (const c of cases) {
      const response = await handleAuthProxyRequest(
        new Request(`${TEST_ORIGIN}${c.path}`, {
          method: c.method,
          headers: { Origin: TEST_ORIGIN },
        }),
        { fetchImpl: fetchMock },
      );
      expect(response.status, `Expected 405 for ${c.method} ${c.path}`).toBe(405);
      expect(response.headers.get("allow")).toBe(c.allow);
      assertNoStoreHeaders(response);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects missing, cross-origin, null, and spoofed Origin requests with 403", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const invalidRequests = [
      // Missing Origin on POST
      new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com", password: "pw" }),
      }),
      // Cross-origin POST
      new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com", password: "pw" }),
      }),
      // Null Origin POST
      new Request(`${TEST_ORIGIN}/api/auth/sign-out`, {
        method: "POST",
        headers: { Origin: "null" },
      }),
      // Cross-site Sec-Fetch-Site on GET
      new Request(`${TEST_ORIGIN}/api/auth/get-session`, {
        method: "GET",
        headers: { "Sec-Fetch-Site": "cross-site" },
      }),
      // Cross-origin Origin on GET
      new Request(`${TEST_ORIGIN}/api/auth/get-session`, {
        method: "GET",
        headers: { Origin: "https://evil.example" },
      }),
      // Spoofed X-Forwarded-Host on non-loopback host without RAILKURAL_TRUST_PROXY
      new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          "X-Forwarded-Host": "evil.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: "a@b.com", password: "pw" }),
      }),
    ];

    for (const req of invalidRequests) {
      const response = await handleAuthProxyRequest(req, { fetchImpl: fetchMock });
      expect(response.status).toBe(403);
      assertNoStoreHeaders(response);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows matching Origin via X-Forwarded-Host behind loopback dev proxy", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const request = new Request(`${LOCAL_ORIGIN}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        Origin: "https://preview.railkural.app",
        "X-Forwarded-Host": "preview.railkural.app",
        "X-Forwarded-Proto": "https",
      },
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
  });

  it("validates Content-Type, body size, and strict sign-in schema", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const wrongContentType = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "text/plain" },
        body: JSON.stringify({ email: "a@b.com", password: "pw" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(wrongContentType.status).toBe(415);
    assertNoStoreHeaders(wrongContentType);

    const oversized = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com", password: "x".repeat(5000) }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(oversized.status).toBe(413);
    assertNoStoreHeaders(oversized);

    const extraField = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@railkural.test",
          password: "secret",
          callbackURL: "https://evil.example",
        }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(extraField.status).toBe(400);
    assertNoStoreHeaders(extraField);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed when NEON_AUTH_BASE_URL is missing or non-HTTPS", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    delete process.env["NEON_AUTH_BASE_URL"];

    const missing = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/get-session`, { method: "GET" }),
      { fetchImpl: fetchMock },
    );
    expect(missing.status).toBe(503);
    assertNoStoreHeaders(missing);

    process.env["NEON_AUTH_BASE_URL"] = "http://insecure.example.test/neondb/auth";
    const insecure = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/get-session`, { method: "GET" }),
      { fetchImpl: fetchMock },
    );
    expect(insecure.status).toBe(503);
    assertNoStoreHeaders(insecure);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops non-Neon cookies and normalizes negative Max-Age when sanitizing Set-Cookie", () => {
    expect(sanitizeSetCookieHeader("other_cookie=value; Path=/; HttpOnly")).toBeNull();
    expect(
      sanitizeSetCookieHeader(
        "__Secure-neon-auth.session_token=abc; Domain=neon.tech; Path=/custom; SameSite=None; Max-Age=-1",
      ),
    ).toBe(
      "__Secure-neon-auth.session_token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    );
  });
});

describe("Same-origin auth browser client (auth-client.ts)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls same-origin /api/auth/* with credentials: same-origin and cache: no-store", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            redirect: false,
            user: {
              id: "usr_01",
              name: "Admin",
              email: "admin@railkural.test",
              emailVerified: true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response("null", { status: 200, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Sign-out failed.", code: "AUTH_SIGN_OUT_ERROR" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const signInResult = await signInWithEmail({
      email: " admin@railkural.test ",
      password: "pw",
    });
    expect(signInResult.user.email).toBe("admin@railkural.test");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/auth/sign-in/email",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      }),
    );

    const sessionResult = await getSession();
    expect(sessionResult).toBeNull();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/get-session",
      expect.objectContaining({
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      }),
    );

    await expect(signOut()).rejects.toBeInstanceOf(AuthClientError);
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/auth/sign-out",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      }),
    );
  });

  it("never references server env vars, upstream URLs, or browser token storage", () => {
    const source = readFileSync(path.resolve("src/lib/railkural/auth-client.ts"), "utf8");
    expect(source).not.toContain("NEON_AUTH_BASE_URL");
    expect(source).not.toContain("ADMIN_ALLOWED_EMAIL");
    expect(source).not.toContain("neonauth");
    expect(source).not.toContain("process.env");
    expect(source).not.toContain("import.meta.env");
    expect(source).not.toContain("localStorage");
    expect(source).not.toContain("sessionStorage");
    expect(source).not.toContain("document.cookie");
  });

  it("calls requestPasswordReset and resetPassword on same-origin /api/auth/* with no-store", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: true, message: "Check your email for the setup link." }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const reqRes = await requestPasswordReset({ email: "  admin@railkural.test " });
    expect(reqRes.status).toBe(true);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/auth/request-password-reset",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ email: "admin@railkural.test" }),
      }),
    );

    const resetRes = await resetPassword({
      token: "  valid_reset_token_123 ",
      newPassword: "StrongPassword!123",
    });
    expect(resetRes).toEqual({ status: true });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/reset-password",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          token: "valid_reset_token_123",
          newPassword: "StrongPassword!123",
        }),
      }),
    );
  });

  it("calls sendAdminVerificationCode and verifyAdminVerificationCode on same-origin /api/auth/*", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, message: "Code sent." }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            user: {
              id: "usr_01",
              name: "Admin",
              email: "railkural2027@gmail.com",
              emailVerified: true,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const sendRes = await sendAdminVerificationCode();
    expect(sendRes).toEqual({ success: true, message: "Code sent." });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/auth/email-otp/send-verification-otp",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ type: "email-verification" }),
      }),
    );

    const verifyRes = await verifyAdminVerificationCode(" 123456 ");
    expect(verifyRes.status).toBe(true);
    expect(verifyRes.user.emailVerified).toBe(true);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/auth/email-otp/verify-email",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ otp: "123456" }),
      }),
    );
  });
});

describe("Neon Auth proxy password-reset flow", () => {
  const originalBaseUrl = process.env["NEON_AUTH_BASE_URL"];
  const originalAdminEmail = process.env["ADMIN_ALLOWED_EMAIL"];

  beforeEach(() => {
    process.env["NEON_AUTH_BASE_URL"] = TEST_NEON_BASE;
    process.env["ADMIN_ALLOWED_EMAIL"] = "railkural2027@gmail.com";
    resetAuthRateLimiterForTests();
  });

  afterEach(() => {
    if (originalBaseUrl === undefined) {
      delete process.env["NEON_AUTH_BASE_URL"];
    } else {
      process.env["NEON_AUTH_BASE_URL"] = originalBaseUrl;
    }
    if (originalAdminEmail === undefined) {
      delete process.env["ADMIN_ALLOWED_EMAIL"];
    } else {
      process.env["ADMIN_ALLOWED_EMAIL"] = originalAdminEmail;
    }
    vi.restoreAllMocks();
  });

  it("proxies POST /request-password-reset for allowlisted email with server-derived redirectTo", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: true, message: "sent" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const request = new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        Host: "railkural.example.test",
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify({ email: "RailKural2027@gmail.com" }),
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [upstreamUrl, upstreamInit] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe(`${TEST_NEON_BASE}/request-password-reset`);
    expect(JSON.parse(String(upstreamInit?.body))).toEqual({
      email: "railkural2027@gmail.com",
      redirectTo: `${TEST_ORIGIN}/admin/login`,
    });
    expect(await response.json()).toEqual({
      status: true,
      message:
        "If this account is eligible, a password setup link has been sent to the email address.",
    });
  });

  it("returns identical generic 200 without calling upstream for non-allowlisted emails", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const request = new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
      method: "POST",
      headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "other-user@example.com" }),
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({
      status: true,
      message:
        "If this account is eligible, a password setup link has been sent to the email address.",
    });
  });

  it("rejects client-supplied redirectTo, missing Origin, and missing ADMIN_ALLOWED_EMAIL", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const withRedirectTo = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "railkural2027@gmail.com",
          redirectTo: "https://evil.example/steal",
        }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(withRedirectTo.status).toBe(400);
    assertNoStoreHeaders(withRedirectTo);

    const crossOrigin = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
        method: "POST",
        headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
        body: JSON.stringify({ email: "railkural2027@gmail.com" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(crossOrigin.status).toBe(403);
    assertNoStoreHeaders(crossOrigin);

    delete process.env["ADMIN_ALLOWED_EMAIL"];
    const missingAllowlist = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "railkural2027@gmail.com" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(missingAllowlist.status).toBe(503);
    assertNoStoreHeaders(missingAllowlist);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rate limits POST /request-password-reset and returns 429 with Retry-After", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const fixedNow = () => 1_800_000_000_000;
    for (let i = 0; i < 3; i += 1) {
      const res = await handleAuthProxyRequest(
        new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
          method: "POST",
          headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
          body: JSON.stringify({ email: "other@example.com" }),
        }),
        { fetchImpl: fetchMock, now: fixedNow },
      );
      expect(res.status).toBe(200);
    }

    const limited = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/request-password-reset`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email: "railkural2027@gmail.com" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    assertNoStoreHeaders(limited);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("proxies POST /reset-password and returns sanitized { status: true } with no-store", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: true, token: "should-not-echo" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const request = new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify({
        token: "ValidResetToken_12345678",
        newPassword: "StrongPassword!2026",
      }),
    });

    const response = await handleAuthProxyRequest(request, { fetchImpl: fetchMock });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [upstreamUrl, upstreamInit] = fetchMock.mock.calls[0]!;
    expect(upstreamUrl).toBe(`${TEST_NEON_BASE}/reset-password`);
    expect(new Headers(upstreamInit?.headers).get("origin")).toBe(TEST_ORIGIN);
    expect(JSON.parse(String(upstreamInit?.body))).toEqual({
      token: "ValidResetToken_12345678",
      newPassword: "StrongPassword!2026",
    });
    const text = await response.text();
    expect(text).not.toContain("should-not-echo");
    expect(text).not.toContain("ValidResetToken_12345678");
    expect(JSON.parse(text)).toEqual({ status: true });
  });

  it("maps upstream MISSING_ORIGIN/INVALID_ORIGIN to 403 AUTH_ORIGIN_REJECTED instead of AUTH_INVALID_TOKEN", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "MISSING_ORIGIN",
            message: "Origin header is required when callbackURL is not an absolute URL",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "INVALID_ORIGIN", message: "Invalid origin" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      );

    const missingOriginRes = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          token: "ValidResetToken_12345678",
          newPassword: "StrongPassword!2026",
        }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(missingOriginRes.status).toBe(403);
    assertNoStoreHeaders(missingOriginRes);
    expect(await missingOriginRes.json()).toEqual({
      error: "Password reset request was rejected by the authentication service.",
      code: "AUTH_ORIGIN_REJECTED",
    });

    const invalidOriginRes = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          token: "ValidResetToken_12345678",
          newPassword: "StrongPassword!2026",
        }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(invalidOriginRes.status).toBe(403);
    assertNoStoreHeaders(invalidOriginRes);
    expect(await invalidOriginRes.json()).toEqual({
      error: "Password reset request was rejected by the authentication service.",
      code: "AUTH_ORIGIN_REJECTED",
    });
  });

  it("extracts Neon Managed Better Auth ?token= and ?error= callback params accurately", () => {
    expect(
      extractResetParamsFromUrl(
        "https://ais-dev-lu7l6pkkczgkwig2ga32ar-1032699789801.asia-east1.run.app/admin/login?token=AbCdEfGhIjKlMnOpQrStUvWx",
      ),
    ).toEqual({
      token: "AbCdEfGhIjKlMnOpQrStUvWx",
      error: null,
      hasSensitiveParams: true,
    });

    expect(
      extractResetParamsFromUrl(
        "https://ais-dev-lu7l6pkkczgkwig2ga32ar-1032699789801.asia-east1.run.app/admin/login?error=INVALID_TOKEN",
      ),
    ).toEqual({
      token: null,
      error: "INVALID_TOKEN",
      hasSensitiveParams: true,
    });

    expect(extractResetParamsFromUrl("https://railkural.example.test/admin/login")).toEqual({
      token: null,
      error: null,
      hasSensitiveParams: false,
    });
  });

  it("rejects invalid tokens, query-string tokens, weak passwords, and cross-origin reset calls", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "INVALID_TOKEN", message: "Invalid token tok_secret" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    // Token in query string forbidden
    const queryToken = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password?token=leaked_token_123`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ token: "ValidToken_12345", newPassword: "StrongPassword!1" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(queryToken.status).toBe(400);
    assertNoStoreHeaders(queryToken);
    expect(fetchMock).not.toHaveBeenCalled();

    // Weak password rejected locally
    const weakPassword = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ token: "ValidToken_12345", newPassword: "short" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(weakPassword.status).toBe(400);
    assertNoStoreHeaders(weakPassword);
    expect(fetchMock).not.toHaveBeenCalled();

    // Cross-origin rejected
    const crossOrigin = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
        body: JSON.stringify({ token: "ValidToken_12345", newPassword: "StrongPassword!1" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(crossOrigin.status).toBe(403);
    assertNoStoreHeaders(crossOrigin);
    expect(fetchMock).not.toHaveBeenCalled();

    // Malformed token rejected locally
    const badFormat = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ token: "bad", newPassword: "StrongPassword!1" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(badFormat.status).toBe(400);
    assertNoStoreHeaders(badFormat);
    expect(fetchMock).not.toHaveBeenCalled();

    // Upstream invalid/expired token sanitized without echoing raw token
    const expired = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ token: "ExpiredToken_12345", newPassword: "StrongPassword!1" }),
      }),
      { fetchImpl: fetchMock },
    );
    expect(expired.status).toBe(400);
    assertNoStoreHeaders(expired);
    const expiredText = await expired.text();
    expect(expiredText).not.toContain("tok_secret");
    expect(expiredText).not.toContain("ExpiredToken_12345");
    expect(JSON.parse(expiredText)).toEqual({
      error: "This password reset link is invalid or has expired. Request a new link.",
      code: "AUTH_INVALID_TOKEN",
    });
  });

  it("rate limits POST /reset-password and returns 429 with Retry-After", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "INVALID_TOKEN" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const fixedNow = () => 1_800_000_000_000;
    for (let i = 0; i < 5; i += 1) {
      await handleAuthProxyRequest(
        new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
          method: "POST",
          headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
          body: JSON.stringify({ token: "AttemptToken_12345", newPassword: "StrongPassword!1" }),
        }),
        { fetchImpl: fetchMock, now: fixedNow },
      );
    }

    const limited = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ token: "AttemptToken_12345", newPassword: "StrongPassword!1" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    assertNoStoreHeaders(limited);
  });
});

describe("Neon Auth proxy email verification OTP flow", () => {
  const originalBaseUrl = process.env["NEON_AUTH_BASE_URL"];
  const originalAdminEmail = process.env["ADMIN_ALLOWED_EMAIL"];
  const futureExpiry = "2030-01-01T00:00:00.000Z";
  const fixedNow = () => Date.parse("2026-12-28T12:00:00.000Z");

  const makeSessionResponse = (overrides?: {
    email?: string;
    emailVerified?: boolean;
    role?: string;
    expiresAt?: string;
  }) =>
    new Response(
      JSON.stringify({
        session: {
          id: "sess_otp_1",
          userId: "usr_admin",
          expiresAt: overrides?.expiresAt ?? futureExpiry,
        },
        user: {
          id: "usr_admin",
          name: "RailKural Admin",
          email: overrides?.email ?? "railkural2027@gmail.com",
          emailVerified: overrides?.emailVerified ?? false,
          role: overrides?.role ?? "admin",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

  beforeEach(() => {
    process.env["NEON_AUTH_BASE_URL"] = TEST_NEON_BASE;
    process.env["ADMIN_ALLOWED_EMAIL"] = "railkural2027@gmail.com";
    resetAuthRateLimiterForTests();
  });

  afterEach(() => {
    if (originalBaseUrl === undefined) {
      delete process.env["NEON_AUTH_BASE_URL"];
    } else {
      process.env["NEON_AUTH_BASE_URL"] = originalBaseUrl;
    }
    if (originalAdminEmail === undefined) {
      delete process.env["ADMIN_ALLOWED_EMAIL"];
    } else {
      process.env["ADMIN_ALLOWED_EMAIL"] = originalAdminEmail;
    }
    vi.restoreAllMocks();
  });

  it("sends verification OTP for active allowlisted unverified admin session", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Set-Cookie":
              "__Secure-neon-auth.session_data=refreshed_cache; Domain=.neon.example; Path=/; HttpOnly; Secure; SameSite=None",
          },
        }),
      );

    const request = new Request(`${TEST_ORIGIN}/api/auth/email-otp/send-verification-otp`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        "Content-Type": "application/json",
        Cookie: "__Secure-neon-auth.session_token=tok_admin_1; unrelated=skip",
      },
      body: JSON.stringify({ type: "email-verification" }),
    });

    const response = await handleAuthProxyRequest(request, {
      fetchImpl: fetchMock,
      now: fixedNow,
    });
    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(await response.json()).toEqual({
      success: true,
      message: "A 6-digit verification code has been sent to your administrator email address.",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${TEST_NEON_BASE}/get-session`);
    const [sendUrl, sendInit] = fetchMock.mock.calls[1]!;
    expect(sendUrl).toBe(`${TEST_NEON_BASE}/email-otp/send-verification-otp`);
    const sendHeaders = new Headers(sendInit?.headers);
    expect(sendHeaders.get("origin")).toBe(TEST_ORIGIN);
    expect(sendHeaders.get("cookie")).toBe("__Secure-neon-auth.session_token=tok_admin_1");
    expect(JSON.parse(String(sendInit?.body))).toEqual({
      email: "railkural2027@gmail.com",
      type: "email-verification",
    });

    const setCookies = getSetCookies(response);
    expect(setCookies[0]).toContain("__Secure-neon-auth.session_data=refreshed_cache");
    expect(setCookies[0]).toContain("SameSite=Lax");
    expect(setCookies[0]).not.toMatch(/;\s*Domain=/i);
  });

  it("short-circuits send-verification-otp when admin email is already verified", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeSessionResponse({ emailVerified: true }));

    const response = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({}),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );

    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await response.json()).toEqual({
      success: true,
      message: "Your administrator email is already verified.",
    });
  });

  it("rejects missing session, non-admin email, non-admin session, and cross-origin OTP calls", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    // Missing session cookie
    const noCookie = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: { Origin: TEST_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(noCookie.status).toBe(401);
    assertNoStoreHeaders(noCookie);
    expect(fetchMock).not.toHaveBeenCalled();

    // Non-admin email in body
    const wrongEmailSend = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ email: "other@example.com" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(wrongEmailSend.status).toBe(403);
    assertNoStoreHeaders(wrongEmailSend);

    const wrongEmailVerify = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ email: "other@example.com", otp: "123456" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(wrongEmailVerify.status).toBe(403);
    assertNoStoreHeaders(wrongEmailVerify);

    // Cross-origin request
    const crossOrigin = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "123456" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(crossOrigin.status).toBe(403);
    assertNoStoreHeaders(crossOrigin);
    expect(fetchMock).not.toHaveBeenCalled();

    // Session belongs to non-admin email
    fetchMock.mockResolvedValueOnce(makeSessionResponse({ email: "intruder@example.com" }));
    const nonAdminSession = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_other",
        },
        body: JSON.stringify({ otp: "123456" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(nonAdminSession.status).toBe(403);
    assertNoStoreHeaders(nonAdminSession);
  });

  it("verifies OTP, forwards Cookie + Origin, strips raw token, and relays refreshed Set-Cookie", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            token: "raw_secret_token_must_strip",
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: true,
              role: "admin",
            },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Set-Cookie":
                "__Secure-neon-auth.session_data=verified_cookie; Domain=.neon.example; Path=/neondb/auth; HttpOnly; Secure; SameSite=None",
            },
          },
        ),
      );

    const response = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "654321" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );

    expect(response.status).toBe(200);
    assertNoStoreHeaders(response);
    const [verifyUrl, verifyInit] = fetchMock.mock.calls[1]!;
    expect(verifyUrl).toBe(`${TEST_NEON_BASE}/email-otp/verify-email`);
    expect(new Headers(verifyInit?.headers).get("origin")).toBe(TEST_ORIGIN);
    expect(new Headers(verifyInit?.headers).get("cookie")).toBe(
      "__Secure-neon-auth.session_token=tok_admin_1",
    );
    expect(JSON.parse(String(verifyInit?.body))).toEqual({
      email: "railkural2027@gmail.com",
      otp: "654321",
    });

    const text = await response.text();
    expect(text).not.toContain("raw_secret_token_must_strip");
    expect(JSON.parse(text)).toEqual({
      status: true,
      user: {
        id: "usr_admin",
        name: "RailKural Admin",
        email: "railkural2027@gmail.com",
        emailVerified: true,
        role: "admin",
      },
    });
    expect(getSetCookies(response)[0]).toContain(
      "__Secure-neon-auth.session_data=verified_cookie; Path=/; HttpOnly; Secure; SameSite=Lax",
    );
  });

  it("handles malformed, invalid, expired, too-many-attempts OTPs safely", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    // Malformed OTP format rejected locally
    const badFormat = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "12ab" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(badFormat.status).toBe(400);
    assertNoStoreHeaders(badFormat);
    expect(await badFormat.json()).toMatchObject({ code: "AUTH_INVALID_OTP" });
    expect(fetchMock).not.toHaveBeenCalled();

    // OTP_EXPIRED
    fetchMock
      .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "OTP_EXPIRED", message: "OTP expired" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const expired = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "111111" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(expired.status).toBe(400);
    assertNoStoreHeaders(expired);
    expect(await expired.json()).toMatchObject({ code: "AUTH_OTP_EXPIRED" });

    // INVALID_OTP
    fetchMock
      .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "INVALID_OTP", message: "Invalid OTP" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const invalid = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "222222" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(invalid.status).toBe(400);
    assertNoStoreHeaders(invalid);
    expect(await invalid.json()).toMatchObject({ code: "AUTH_INVALID_OTP" });

    // TOO_MANY_ATTEMPTS
    fetchMock
      .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "TOO_MANY_ATTEMPTS", message: "Too many attempts" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const tooMany = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "333333" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(tooMany.status).toBe(429);
    assertNoStoreHeaders(tooMany);
    expect(await tooMany.json()).toMatchObject({ code: "AUTH_TOO_MANY_ATTEMPTS" });
  });

  it("rate limits OTP send and verify endpoints with 429 and Retry-After", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    for (let i = 0; i < 3; i += 1) {
      fetchMock
        .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      const res = await handleAuthProxyRequest(
        new Request(`${TEST_ORIGIN}/api/auth/email-otp/send-verification-otp`, {
          method: "POST",
          headers: {
            Origin: TEST_ORIGIN,
            "Content-Type": "application/json",
            Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
          },
          body: JSON.stringify({}),
        }),
        { fetchImpl: fetchMock, now: fixedNow },
      );
      expect(res.status).toBe(200);
    }

    const sendLimited = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({}),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(sendLimited.status).toBe(429);
    expect(Number(sendLimited.headers.get("retry-after"))).toBeGreaterThan(0);
    assertNoStoreHeaders(sendLimited);

    for (let i = 0; i < 5; i += 1) {
      fetchMock
        .mockResolvedValueOnce(makeSessionResponse({ emailVerified: false }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "INVALID_OTP" }), {
            status: 400,
            headers: { "Content-Type": "application/json" },
          }),
        );
      await handleAuthProxyRequest(
        new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
          method: "POST",
          headers: {
            Origin: TEST_ORIGIN,
            "Content-Type": "application/json",
            Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
          },
          body: JSON.stringify({ otp: "999999" }),
        }),
        { fetchImpl: fetchMock, now: fixedNow },
      );
    }

    const verifyLimited = await handleAuthProxyRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email-otp/verify-email`, {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "Content-Type": "application/json",
          Cookie: "__Secure-neon-auth.session_token=tok_admin_1",
        },
        body: JSON.stringify({ otp: "999999" }),
      }),
      { fetchImpl: fetchMock, now: fixedNow },
    );
    expect(verifyLimited.status).toBe(429);
    expect(Number(verifyLimited.headers.get("retry-after"))).toBeGreaterThan(0);
    assertNoStoreHeaders(verifyLimited);
  });

  it("returns a controlled timeout when an auth request body stalls", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request(`${TEST_ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: {
        Origin: TEST_ORIGIN,
        "Content-Type": "application/json",
      },
      body,
      // Node's Request implementation requires duplex for streaming request bodies.
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const result = await handleAuthProxyRequest(request, {
      fetchImpl: vi.fn<typeof fetch>(),
      requestBodyTimeoutMs: 10,
    });
    expect(result.status).toBe(408);
    expect(await result.json()).toMatchObject({ code: "AUTH_REQUEST_TIMEOUT" });
    expect(cancelled).toBe(true);
  });

});
