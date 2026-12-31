import { z } from "zod";

import {
  isStrictJsonContentType,
  isTrustedProxyEnabled,
  resolveValidatedOrigin,
  sanitizeIpHeader,
} from "./request-security";

export const AUTH_ROUTE_PREFIX = "/api/auth";
export const UPSTREAM_AUTH_TIMEOUT_MS = 10_000;
export const AUTH_REQUEST_BODY_TIMEOUT_MS = 10_000;
export const MAX_AUTH_REQUEST_BYTES = 4 * 1024;
export const SIGN_IN_RATE_LIMIT_BURST = 10;
export const SIGN_IN_RATE_LIMIT_PER_MINUTE = 20;
export const RESET_REQUEST_RATE_LIMIT_BURST = 3;
export const RESET_REQUEST_RATE_LIMIT_PER_WINDOW = 3;
export const RESET_REQUEST_WINDOW_MS = 15 * 60_000;
export const RESET_COMPLETE_RATE_LIMIT_BURST = 5;
export const RESET_COMPLETE_RATE_LIMIT_PER_WINDOW = 10;
export const RESET_COMPLETE_WINDOW_MS = 15 * 60_000;
export const OTP_SEND_RATE_LIMIT_BURST = 3;
export const OTP_SEND_RATE_LIMIT_PER_WINDOW = 3;
export const OTP_SEND_WINDOW_MS = 15 * 60_000;
export const OTP_VERIFY_RATE_LIMIT_BURST = 5;
export const OTP_VERIFY_RATE_LIMIT_PER_WINDOW = 10;
export const OTP_VERIFY_WINDOW_MS = 15 * 60_000;
const MAX_RATE_LIMIT_BUCKETS = 256;
const BUCKET_TTL_MS = 15 * 60_000;

const NEON_AUTH_COOKIE_NAME_RE = /^(?:__Secure-)?neon-auth\.[A-Za-z0-9_.-]+$/;
const SAFE_EXPIRES_RE = /^[A-Za-z]{3},\s\d{2}\s[A-Za-z]{3}\s\d{4}\s\d{2}:\d{2}:\d{2}\sGMT$/;
const INTEGER_RE = /^-?\d+$/;
const ENCODED_SEPARATOR_RE = /%2f|%5c|%00/i;
const RESET_TOKEN_RE = /^[A-Za-z0-9._-]+$/;
const OTP_CODE_RE = /^\d{6}$/;
const GENERIC_RESET_REQUEST_MESSAGE =
  "If this account is eligible, a password setup link has been sent to the email address.";
const OTP_SENT_MESSAGE =
  "A 6-digit verification code has been sent to your administrator email address.";

export type AllowedAuthPath =
  | "/sign-in/email"
  | "/sign-out"
  | "/get-session"
  | "/request-password-reset"
  | "/reset-password"
  | "/email-otp/send-verification-otp"
  | "/email-otp/verify-email";

const ALLOWED_ROUTE_METHODS = new Map<AllowedAuthPath, readonly string[]>([
  ["/sign-in/email", ["POST"]],
  ["/sign-out", ["POST"]],
  ["/get-session", ["GET"]],
  ["/request-password-reset", ["POST"]],
  ["/reset-password", ["POST"]],
  ["/email-otp/send-verification-otp", ["POST"]],
  ["/email-otp/verify-email", ["POST"]],
]);

const signInBodySchema = z
  .object({
    email: z.string().trim().min(1).max(254).email(),
    password: z.string().min(1).max(256),
    rememberMe: z.boolean().optional(),
  })
  .strict();

const signOutBodySchema = z.object({}).strict();

const requestPasswordResetBodySchema = z
  .object({
    email: z.string().trim().min(1).max(254).email(),
  })
  .strict();

const resetPasswordBodySchema = z
  .object({
    token: z.string().trim().min(8).max(512).regex(RESET_TOKEN_RE),
    newPassword: z.string().min(8).max(128),
  })
  .strict();

const sendVerificationOtpBodySchema = z
  .object({
    email: z.string().trim().min(1).max(254).email().optional(),
    type: z.literal("email-verification").optional(),
  })
  .strict();

const verifyEmailOtpBodySchema = z
  .object({
    email: z.string().trim().min(1).max(254).email().optional(),
    otp: z.string().trim().regex(OTP_CODE_RE, "Enter the 6-digit verification code."),
  })
  .strict();

export interface SanitizedAuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role?: string | null;
  banned?: boolean | null;
  image?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SanitizedAuthSession {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SanitizedSessionResponse {
  session: SanitizedAuthSession;
  user: SanitizedAuthUser;
}

export interface SanitizedSignInResponse {
  redirect: false;
  user: SanitizedAuthUser;
}

export interface SanitizedSignOutResponse {
  success: boolean;
}

export interface AuthProxyOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  requestBodyTimeoutMs?: number;
}

type RateBucket = {
  tokens: number;
  lastRefillMs: number;
  lastSeenMs: number;
};

export interface SanitizedPasswordResetRequestResponse {
  status: true;
  message: string;
}

export interface SanitizedPasswordResetResponse {
  status: true;
}

export interface SanitizedVerificationSendResponse {
  success: true;
  message: string;
}

export interface SanitizedVerificationVerifyResponse {
  status: true;
  user: SanitizedAuthUser;
}

const signInRateBuckets = new Map<string, RateBucket>();
const resetRequestRateBuckets = new Map<string, RateBucket>();
const resetCompleteRateBuckets = new Map<string, RateBucket>();
const otpSendRateBuckets = new Map<string, RateBucket>();
const otpVerifyRateBuckets = new Map<string, RateBucket>();

export function resetAuthRateLimiterForTests(): void {
  signInRateBuckets.clear();
  resetRequestRateBuckets.clear();
  resetCompleteRateBuckets.clear();
  otpSendRateBuckets.clear();
  otpVerifyRateBuckets.clear();
}

export function getAdminAllowedEmail(): string | null {
  const raw = process.env["ADMIN_ALLOWED_EMAIL"];
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized || !z.string().email().safeParse(normalized).success) {
    return null;
  }
  return normalized;
}

function getNeonAuthBaseUrl(): URL | null {
  const raw = process.env["NEON_AUTH_BASE_URL"]?.trim();
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = normalizedPath;
  return parsed;
}

function buildNoStoreHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Vary", "Cookie, Origin");
  return headers;
}

function authJsonResponse(
  body: unknown,
  status: number,
  options?: { setCookies?: string[]; headers?: HeadersInit },
): Response {
  const headers = buildNoStoreHeaders(options?.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  if (options?.setCookies) {
    for (const cookie of options.setCookies) {
      headers.append("Set-Cookie", cookie);
    }
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function extractAuthSubpath(requestUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }
  const rawPath = parsed.pathname;
  if (ENCODED_SEPARATOR_RE.test(rawPath) || rawPath.includes("\\") || rawPath.includes("\0")) {
    return null;
  }
  if (!rawPath.startsWith(`${AUTH_ROUTE_PREFIX}/`)) {
    return null;
  }
  const subpath = rawPath.slice(AUTH_ROUTE_PREFIX.length);
  if (subpath.includes("..") || subpath.includes("//") || subpath.includes("/./")) {
    return null;
  }
  return subpath;
}

function matchAllowedRoute(
  subpath: string,
): { path: AllowedAuthPath; allowedMethods: readonly string[] } | null {
  const allowedMethods = ALLOWED_ROUTE_METHODS.get(subpath as AllowedAuthPath);
  if (!allowedMethods) return null;
  return { path: subpath as AllowedAuthPath, allowedMethods };
}

function filterForwardedCookieHeader(rawCookieHeader: string | null): string | null {
  if (!rawCookieHeader) return null;
  const kept: string[] = [];
  for (const part of rawCookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    if (!NEON_AUTH_COOKIE_NAME_RE.test(name)) continue;
    const value = trimmed.slice(eqIndex + 1).trim();
    kept.push(`${name}=${value}`);
  }
  return kept.length > 0 ? kept.join("; ") : null;
}

function getSetCookieList(headers: Headers): string[] {
  const maybeGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof maybeGetSetCookie.getSetCookie === "function") {
    return maybeGetSetCookie.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

export function sanitizeSetCookieHeader(
  rawCookie: string,
  options?: { forceClear?: boolean },
): string | null {
  const segments = rawCookie
    .split(";")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const firstSegment = segments[0];
  if (!firstSegment) return null;

  const eqIndex = firstSegment.indexOf("=");
  if (eqIndex <= 0) return null;

  const name = firstSegment.slice(0, eqIndex).trim();
  const value = firstSegment.slice(eqIndex + 1).trim();

  if (!NEON_AUTH_COOKIE_NAME_RE.test(name)) {
    return null;
  }
  if (/[\r\n]/.test(name) || /[\r\n]/.test(value)) {
    return null;
  }

  let maxAge: string | null = null;
  let expires: string | null = null;

  for (let i = 1; i < segments.length; i += 1) {
    const attr = segments[i];
    if (!attr) continue;
    const attrEq = attr.indexOf("=");
    const attrName = (attrEq >= 0 ? attr.slice(0, attrEq) : attr).trim().toLowerCase();
    const attrValue = attrEq >= 0 ? attr.slice(attrEq + 1).trim() : "";

    if (attrName === "max-age" && INTEGER_RE.test(attrValue)) {
      maxAge = attrValue;
    } else if (attrName === "expires" && SAFE_EXPIRES_RE.test(attrValue)) {
      expires = attrValue;
    }
    // Domain, Path, SameSite, Secure, HttpOnly, and unknown attributes are normalized below.
  }

  const isCleared = options?.forceClear || value === "" || (maxAge !== null && Number(maxAge) <= 0);
  const finalValue = isCleared ? "" : value;

  const normalizedParts: string[] = [
    `${name}=${finalValue}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ];

  if (isCleared) {
    normalizedParts.push("Max-Age=0");
    normalizedParts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  } else {
    if (maxAge !== null) {
      normalizedParts.push(`Max-Age=${maxAge}`);
    }
    if (expires !== null) {
      normalizedParts.push(`Expires=${expires}`);
    }
  }

  return normalizedParts.join("; ");
}

function relayAuthCookies(upstreamHeaders: Headers, options?: { forceClear?: boolean }): string[] {
  const relayed: string[] = [];
  for (const rawCookie of getSetCookieList(upstreamHeaders)) {
    const sanitized = sanitizeSetCookieHeader(rawCookie, options);
    if (sanitized) {
      relayed.push(sanitized);
    }
  }
  return relayed;
}

function buildCookieClearHeadersFromIncoming(rawCookieHeader: string | null): string[] {
  if (!rawCookieHeader) return [];
  const names = new Set<string>();
  for (const part of rawCookieHeader.split(";")) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = trimmed.slice(0, eqIndex).trim();
    if (NEON_AUTH_COOKIE_NAME_RE.test(name)) {
      names.add(name);
    }
  }
  return Array.from(names).map(
    (name) =>
      `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
  );
}

function getClientRateKey(request: Request): string {
  if (isTrustedProxyEnabled()) {
    const forwardedFor = sanitizeIpHeader(request.headers.get("x-forwarded-for"));
    if (forwardedFor) {
      return `ip:${forwardedFor}`;
    }
    const realIp = sanitizeIpHeader(request.headers.get("x-real-ip"));
    if (realIp) {
      return `ip:${realIp}`;
    }
    const cfIp = sanitizeIpHeader(request.headers.get("cf-connecting-ip"));
    if (cfIp) {
      return `ip:${cfIp}`;
    }
    return "proxy-unknown";
  }
  // Never trust client-supplied forwarding headers unless RAILKURAL_TRUST_PROXY === "1".
  return "direct-client";
}

function consumeRateLimit(
  buckets: Map<string, RateBucket>,
  burst: number,
  perWindow: number,
  windowMs: number,
  request: Request,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const key = getClientRateKey(request);

  if (buckets.size > MAX_RATE_LIMIT_BUCKETS) {
    for (const [bucketKey, bucket] of buckets) {
      if (nowMs - bucket.lastSeenMs > BUCKET_TTL_MS) {
        buckets.delete(bucketKey);
      }
    }
    while (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  const refillRatePerMs = perWindow / windowMs;
  let bucket = buckets.get(key);
  if (!bucket || nowMs - bucket.lastSeenMs > BUCKET_TTL_MS) {
    bucket = {
      tokens: burst,
      lastRefillMs: nowMs,
      lastSeenMs: nowMs,
    };
  } else {
    const elapsed = Math.max(0, nowMs - bucket.lastRefillMs);
    bucket.tokens = Math.min(burst, bucket.tokens + elapsed * refillRatePerMs);
    bucket.lastRefillMs = nowMs;
    bucket.lastSeenMs = nowMs;
  }

  if (bucket.tokens < 1) {
    buckets.set(key, bucket);
    const retryAfterSec = Math.max(1, Math.ceil((1 - bucket.tokens) / refillRatePerMs / 1000));
    return { allowed: false, retryAfterSec };
  }

  bucket.tokens -= 1;
  buckets.set(key, bucket);
  return { allowed: true };
}

function consumeSignInRateLimit(
  request: Request,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return consumeRateLimit(
    signInRateBuckets,
    SIGN_IN_RATE_LIMIT_BURST,
    SIGN_IN_RATE_LIMIT_PER_MINUTE,
    60_000,
    request,
    nowMs,
  );
}

function consumeResetRequestRateLimit(
  request: Request,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return consumeRateLimit(
    resetRequestRateBuckets,
    RESET_REQUEST_RATE_LIMIT_BURST,
    RESET_REQUEST_RATE_LIMIT_PER_WINDOW,
    RESET_REQUEST_WINDOW_MS,
    request,
    nowMs,
  );
}

function consumeResetCompleteRateLimit(
  request: Request,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return consumeRateLimit(
    resetCompleteRateBuckets,
    RESET_COMPLETE_RATE_LIMIT_BURST,
    RESET_COMPLETE_RATE_LIMIT_PER_WINDOW,
    RESET_COMPLETE_WINDOW_MS,
    request,
    nowMs,
  );
}

function consumeOtpSendRateLimit(
  request: Request,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return consumeRateLimit(
    otpSendRateBuckets,
    OTP_SEND_RATE_LIMIT_BURST,
    OTP_SEND_RATE_LIMIT_PER_WINDOW,
    OTP_SEND_WINDOW_MS,
    request,
    nowMs,
  );
}

function consumeOtpVerifyRateLimit(
  request: Request,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  return consumeRateLimit(
    otpVerifyRateBuckets,
    OTP_VERIFY_RATE_LIMIT_BURST,
    OTP_VERIFY_RATE_LIMIT_PER_WINDOW,
    OTP_VERIFY_WINDOW_MS,
    request,
    nowMs,
  );
}

async function fetchAllowlistedSessionForVerification(
  baseUrl: URL,
  allowedEmail: string,
  forwardedCookie: string | null,
  requestSignal: AbortSignal | undefined,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<{ ok: true; user: SanitizedAuthUser } | { ok: false; response: Response }> {
  if (!forwardedCookie) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator sign-in is required.", code: "AUTH_REQUIRED" },
        401,
      ),
    };
  }

  const sessionUrl = new URL(`${baseUrl.pathname}/get-session`, baseUrl.origin);
  let sessionResponse: Response;
  try {
    sessionResponse = await fetchUpstream(
      sessionUrl,
      {
        method: "GET",
        headers: new Headers({ Accept: "application/json", Cookie: forwardedCookie }),
      },
      requestSignal,
      fetchImpl,
    );
  } catch {
    if (requestSignal?.aborted) {
      return {
        ok: false,
        response: new Response(null, { status: 499, headers: buildNoStoreHeaders() }),
      };
    }
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      ),
    };
  }

  if (!sessionResponse.ok) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator sign-in is required.", code: "AUTH_REQUIRED" },
        401,
      ),
    };
  }

  const payload = asRecord(await safeReadJson(sessionResponse));
  const session = payload ? sanitizeSession(payload["session"]) : null;
  const user = payload ? sanitizeUser(payload["user"]) : null;
  if (!session || !user) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator sign-in is required.", code: "AUTH_REQUIRED" },
        401,
      ),
    };
  }

  const expiresMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Your session has expired. Please sign in again.", code: "AUTH_SESSION_EXPIRED" },
        401,
      ),
    };
  }

  if (user.banned === true || user.email.trim().toLowerCase() !== allowedEmail) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator access denied.", code: "AUTH_FORBIDDEN" },
        403,
      ),
    };
  }

  return { ok: true, user };
}

function isJsonContentType(contentType: string | null): boolean {
  return isStrictJsonContentType(contentType);
}

async function readBoundedText(
  request: Request,
  maxBytes: number,
  timeoutMs: number = AUTH_REQUEST_BODY_TIMEOUT_MS,
): Promise<
  { ok: true; text: string } | { ok: false; status: number; error: string; code: string }
> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Request body is too large.",
        code: "AUTH_PAYLOAD_TOO_LARGE",
      };
    }
  }

  if (!request.body) {
    return { ok: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let timedOut = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const readBody = async (): Promise<void> => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          throw new Error("AUTH_BODY_TOO_LARGE");
        }
        chunks.push(value);
      }
    };

    await Promise.race([
      readBody(),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(
          () => {
            timedOut = true;
            void reader.cancel().catch(() => undefined);
            reject(new Error("AUTH_BODY_TIMEOUT"));
          },
          Math.max(1, timeoutMs),
        );
      }),
    ]);
  } catch (error) {
    if (timedOut) {
      return {
        ok: false,
        status: 408,
        error: "Request body timed out.",
        code: "AUTH_REQUEST_TIMEOUT",
      };
    }
    if (error instanceof Error && error.message === "AUTH_BODY_TOO_LARGE") {
      return {
        ok: false,
        status: 413,
        error: "Request body is too large.",
        code: "AUTH_PAYLOAD_TOO_LARGE",
      };
    }
    return {
      ok: false,
      status: 400,
      error: "Unable to read request body.",
      code: "AUTH_INVALID_BODY",
    };
  } finally {
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    try {
      reader.releaseLock();
    } catch {
      // A cancelled pending read may still be settling; preserve the mapped response.
    }
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, text: new TextDecoder("utf-8", { fatal: false }).decode(merged) };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function sanitizeUser(raw: unknown): SanitizedAuthUser | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = typeof rec["id"] === "string" ? rec["id"] : null;
  const email = typeof rec["email"] === "string" ? rec["email"] : null;
  if (!id || !email) return null;

  const user: SanitizedAuthUser = {
    id,
    name: typeof rec["name"] === "string" ? rec["name"] : "",
    email,
    emailVerified: rec["emailVerified"] === true,
  };

  if (typeof rec["role"] === "string" || rec["role"] === null) {
    user.role = rec["role"];
  }
  if (typeof rec["banned"] === "boolean" || rec["banned"] === null) {
    user.banned = rec["banned"];
  }
  if (typeof rec["image"] === "string" || rec["image"] === null) {
    user.image = rec["image"];
  }
  if (typeof rec["createdAt"] === "string") {
    user.createdAt = rec["createdAt"];
  }
  if (typeof rec["updatedAt"] === "string") {
    user.updatedAt = rec["updatedAt"];
  }

  return user;
}

function sanitizeSession(raw: unknown): SanitizedAuthSession | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = typeof rec["id"] === "string" ? rec["id"] : null;
  const userId = typeof rec["userId"] === "string" ? rec["userId"] : null;
  const expiresAt = typeof rec["expiresAt"] === "string" ? rec["expiresAt"] : null;
  if (!id || !userId || !expiresAt) return null;

  // Never include session.token, ipAddress, userAgent, or impersonatedBy in client payloads.
  const session: SanitizedAuthSession = {
    id,
    userId,
    expiresAt,
  };

  if (typeof rec["createdAt"] === "string") {
    session.createdAt = rec["createdAt"];
  }
  if (typeof rec["updatedAt"] === "string") {
    session.updatedAt = rec["updatedAt"];
  }

  return session;
}

async function fetchUpstream(
  targetUrl: URL,
  init: RequestInit,
  requestSignal: AbortSignal | undefined,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => {
    timeoutController.abort();
  }, UPSTREAM_AUTH_TIMEOUT_MS);

  const onRequestAbort = () => {
    timeoutController.abort();
  };
  if (requestSignal) {
    if (requestSignal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException("Aborted", "AbortError");
    }
    requestSignal.addEventListener("abort", onRequestAbort, { once: true });
  }

  try {
    return await fetchImpl(targetUrl.toString(), {
      ...init,
      redirect: "manual",
      signal: timeoutController.signal,
    });
  } finally {
    clearTimeout(timeoutId);
    if (requestSignal) {
      requestSignal.removeEventListener("abort", onRequestAbort);
    }
  }
}

async function safeReadJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type");
  if (!isJsonContentType(contentType)) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function mapUpstreamErrorStatus(status: number): number {
  if (status === 400 || status === 401 || status === 403 || status === 429) {
    return status;
  }
  return 502;
}

export async function handleAuthProxyRequest(
  request: Request,
  options?: AuthProxyOptions,
): Promise<Response> {
  const subpath = extractAuthSubpath(request.url);
  if (!subpath) {
    return authJsonResponse(
      { error: "Authentication endpoint not found.", code: "AUTH_ROUTE_NOT_FOUND" },
      404,
    );
  }

  const matched = matchAllowedRoute(subpath);
  if (!matched) {
    return authJsonResponse(
      { error: "Authentication endpoint not found.", code: "AUTH_ROUTE_NOT_FOUND" },
      404,
    );
  }

  const method = request.method.toUpperCase();
  if (!matched.allowedMethods.includes(method)) {
    return authJsonResponse(
      { error: "Method not allowed.", code: "AUTH_METHOD_NOT_ALLOWED" },
      405,
      { headers: { Allow: matched.allowedMethods.join(", ") } },
    );
  }

  const validatedOrigin = resolveValidatedOrigin(request, method);
  if (!validatedOrigin) {
    return authJsonResponse({ error: "Invalid request origin.", code: "AUTH_INVALID_ORIGIN" }, 403);
  }

  const baseUrl = getNeonAuthBaseUrl();
  if (!baseUrl) {
    return authJsonResponse(
      { error: "Authentication service is not configured.", code: "AUTH_NOT_CONFIGURED" },
      503,
    );
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const nowMs = (options?.now ?? Date.now)();
  const upstreamUrl = new URL(`${baseUrl.pathname}${matched.path}`, baseUrl.origin);

  const incomingCookieHeader = request.headers.get("cookie");
  const forwardedCookie = filterForwardedCookieHeader(incomingCookieHeader);

  if (matched.path === "/get-session") {
    const headers = new Headers({ Accept: "application/json" });
    if (forwardedCookie) {
      headers.set("Cookie", forwardedCookie);
    }

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchUpstream(
        upstreamUrl,
        { method: "GET", headers },
        request.signal,
        fetchImpl,
      );
    } catch {
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      );
    }

    const setCookies = relayAuthCookies(upstreamResponse.headers);
    if (!upstreamResponse.ok) {
      return authJsonResponse(
        { error: "Unable to verify session.", code: "AUTH_SESSION_ERROR" },
        mapUpstreamErrorStatus(upstreamResponse.status),
        { setCookies },
      );
    }

    const payload = await safeReadJson(upstreamResponse);
    if (payload === null) {
      return authJsonResponse(null, 200, { setCookies });
    }

    const record = asRecord(payload);
    const session = record ? sanitizeSession(record["session"]) : null;
    const user = record ? sanitizeUser(record["user"]) : null;
    if (!session || !user) {
      return authJsonResponse(null, 200, { setCookies });
    }

    const sanitized: SanitizedSessionResponse = { session, user };
    return authJsonResponse(sanitized, 200, { setCookies });
  }

  if (matched.path === "/sign-in/email") {
    const limit = consumeSignInRateLimit(request, nowMs);
    if (!limit.allowed) {
      return authJsonResponse(
        { error: "Too many sign-in attempts. Please wait and try again.", code: "AUTH_RATE_LIMIT" },
        429,
        { headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }

    const allowedEmail = getAdminAllowedEmail();
    if (!allowedEmail) {
      return authJsonResponse(
        { error: "Authentication service is not configured.", code: "AUTH_NOT_CONFIGURED" },
        503,
      );
    }

    if (!isJsonContentType(request.headers.get("content-type"))) {
      return authJsonResponse(
        { error: "Content-Type must be application/json.", code: "AUTH_UNSUPPORTED_MEDIA_TYPE" },
        415,
      );
    }

    const bodyResult = await readBoundedText(
      request,
      MAX_AUTH_REQUEST_BYTES,
      options?.requestBodyTimeoutMs,
    );
    if (!bodyResult.ok) {
      return authJsonResponse(
        { error: bodyResult.error, code: bodyResult.code },
        bodyResult.status,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyResult.text);
    } catch {
      return authJsonResponse({ error: "Invalid JSON payload.", code: "AUTH_INVALID_JSON" }, 400);
    }

    const validated = signInBodySchema.safeParse(parsedJson);
    if (!validated.success) {
      return authJsonResponse(
        { error: "Enter a valid email address and password.", code: "AUTH_INVALID_CREDENTIALS" },
        400,
      );
    }

    // Reject non-allowlisted emails before contacting Neon Auth using the exact same
    // generic error payload and status as invalid credentials to avoid account disclosure.
    if (validated.data.email.trim().toLowerCase() !== allowedEmail) {
      return authJsonResponse(
        { error: "Invalid email or password.", code: "AUTH_INVALID_CREDENTIALS" },
        401,
      );
    }

    const outboundPayload: { email: string; password: string; rememberMe?: boolean } = {
      email: allowedEmail,
      password: validated.data.password,
    };
    if (validated.data.rememberMe !== undefined) {
      outboundPayload.rememberMe = validated.data.rememberMe;
    }

    const headers = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: validatedOrigin,
    });

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchUpstream(
        upstreamUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify(outboundPayload),
        },
        request.signal,
        fetchImpl,
      );
    } catch {
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      );
    }

    const setCookies = relayAuthCookies(upstreamResponse.headers);
    if (!upstreamResponse.ok) {
      const status = mapUpstreamErrorStatus(upstreamResponse.status);
      const message =
        status === 401 || status === 400
          ? "Invalid email or password."
          : status === 429
            ? "Too many sign-in attempts. Please wait and try again."
            : status === 403
              ? "Sign-in request was rejected."
              : "Authentication service is unavailable.";
      const code =
        status === 401 || status === 400
          ? "AUTH_INVALID_CREDENTIALS"
          : status === 429
            ? "AUTH_RATE_LIMIT"
            : status === 403
              ? "AUTH_FORBIDDEN"
              : "AUTH_UPSTREAM_ERROR";
      return authJsonResponse({ error: message, code }, status, { setCookies });
    }

    const payload = asRecord(await safeReadJson(upstreamResponse));
    const user = payload ? sanitizeUser(payload["user"]) : null;
    if (!user) {
      return authJsonResponse(
        {
          error: "Authentication service returned an invalid response.",
          code: "AUTH_BAD_RESPONSE",
        },
        502,
      );
    }

    const sanitized: SanitizedSignInResponse = { redirect: false, user };
    return authJsonResponse(sanitized, 200, { setCookies });
  }

  if (matched.path === "/request-password-reset") {
    const limit = consumeResetRequestRateLimit(request, nowMs);
    if (!limit.allowed) {
      return authJsonResponse(
        {
          error: "Too many password reset requests. Please wait and try again.",
          code: "AUTH_RATE_LIMIT",
        },
        429,
        { headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }

    const allowedEmail = getAdminAllowedEmail();
    if (!allowedEmail) {
      return authJsonResponse(
        { error: "Authentication service is not configured.", code: "AUTH_NOT_CONFIGURED" },
        503,
      );
    }

    if (!isJsonContentType(request.headers.get("content-type"))) {
      return authJsonResponse(
        { error: "Content-Type must be application/json.", code: "AUTH_UNSUPPORTED_MEDIA_TYPE" },
        415,
      );
    }

    const bodyResult = await readBoundedText(
      request,
      MAX_AUTH_REQUEST_BYTES,
      options?.requestBodyTimeoutMs,
    );
    if (!bodyResult.ok) {
      return authJsonResponse(
        { error: bodyResult.error, code: bodyResult.code },
        bodyResult.status,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyResult.text);
    } catch {
      return authJsonResponse({ error: "Invalid JSON payload.", code: "AUTH_INVALID_JSON" }, 400);
    }

    const validated = requestPasswordResetBodySchema.safeParse(parsedJson);
    if (!validated.success) {
      return authJsonResponse(
        { error: "Enter a valid email address.", code: "AUTH_INVALID_EMAIL" },
        400,
      );
    }

    // Only the server-side allowlisted administrator email can trigger a reset email.
    // Non-matching addresses receive the same constant response to avoid account enumeration.
    if (validated.data.email.toLowerCase() !== allowedEmail) {
      const genericResponse: SanitizedPasswordResetRequestResponse = {
        status: true,
        message: GENERIC_RESET_REQUEST_MESSAGE,
      };
      return authJsonResponse(genericResponse, 200);
    }

    const redirectTo = `${validatedOrigin}/admin/login`;
    const headers = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: validatedOrigin,
    });

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchUpstream(
        upstreamUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ email: allowedEmail, redirectTo }),
        },
        request.signal,
        fetchImpl,
      );
    } catch {
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      );
    }

    if (!upstreamResponse.ok) {
      const status = mapUpstreamErrorStatus(upstreamResponse.status);
      const message =
        status === 429
          ? "Too many password reset requests. Please wait and try again."
          : status === 403
            ? "Password reset request was rejected by the authentication service."
            : status === 400
              ? "Password reset is not available right now."
              : "Authentication service is unavailable.";
      const code =
        status === 429
          ? "AUTH_RATE_LIMIT"
          : status === 403
            ? "AUTH_RESET_REJECTED"
            : status === 400
              ? "AUTH_RESET_UNAVAILABLE"
              : "AUTH_UPSTREAM_ERROR";
      return authJsonResponse({ error: message, code }, status);
    }

    const genericResponse: SanitizedPasswordResetRequestResponse = {
      status: true,
      message: GENERIC_RESET_REQUEST_MESSAGE,
    };
    return authJsonResponse(genericResponse, 200);
  }

  if (matched.path === "/reset-password") {
    const limit = consumeResetCompleteRateLimit(request, nowMs);
    if (!limit.allowed) {
      return authJsonResponse(
        {
          error: "Too many password reset attempts. Please wait and try again.",
          code: "AUTH_RATE_LIMIT",
        },
        429,
        { headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }

    try {
      if (new URL(request.url).searchParams.has("token")) {
        return authJsonResponse(
          {
            error: "Reset token must be submitted in the request body.",
            code: "AUTH_TOKEN_IN_QUERY_FORBIDDEN",
          },
          400,
        );
      }
    } catch {
      return authJsonResponse({ error: "Invalid request URL.", code: "AUTH_INVALID_URL" }, 400);
    }

    if (!isJsonContentType(request.headers.get("content-type"))) {
      return authJsonResponse(
        { error: "Content-Type must be application/json.", code: "AUTH_UNSUPPORTED_MEDIA_TYPE" },
        415,
      );
    }

    const bodyResult = await readBoundedText(
      request,
      MAX_AUTH_REQUEST_BYTES,
      options?.requestBodyTimeoutMs,
    );
    if (!bodyResult.ok) {
      return authJsonResponse(
        { error: bodyResult.error, code: bodyResult.code },
        bodyResult.status,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyResult.text);
    } catch {
      return authJsonResponse({ error: "Invalid JSON payload.", code: "AUTH_INVALID_JSON" }, 400);
    }

    const validated = resetPasswordBodySchema.safeParse(parsedJson);
    if (!validated.success) {
      const hasTokenIssue = validated.error.issues.some((issue) => issue.path[0] === "token");
      const hasPasswordIssue = validated.error.issues.some(
        (issue) => issue.path[0] === "newPassword",
      );
      if (hasTokenIssue) {
        return authJsonResponse(
          {
            error: "This password reset link is invalid or has expired. Request a new link.",
            code: "AUTH_INVALID_TOKEN",
          },
          400,
        );
      }
      if (hasPasswordIssue) {
        return authJsonResponse(
          {
            error: "Password must be between 8 and 128 characters.",
            code: "AUTH_WEAK_PASSWORD",
          },
          400,
        );
      }
      return authJsonResponse(
        { error: "Invalid password reset request.", code: "AUTH_INVALID_BODY" },
        400,
      );
    }

    const headers = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: validatedOrigin,
    });

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchUpstream(
        upstreamUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            token: validated.data.token,
            newPassword: validated.data.newPassword,
          }),
        },
        request.signal,
        fetchImpl,
      );
    } catch {
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      );
    }

    if (!upstreamResponse.ok) {
      const status = mapUpstreamErrorStatus(upstreamResponse.status);
      if (status === 429) {
        return authJsonResponse(
          {
            error: "Too many password reset attempts. Please wait and try again.",
            code: "AUTH_RATE_LIMIT",
          },
          429,
        );
      }
      const errBody = asRecord(await safeReadJson(upstreamResponse));
      const upstreamCode = typeof errBody?.["code"] === "string" ? errBody["code"] : "";
      const upstreamMsg = typeof errBody?.["message"] === "string" ? errBody["message"] : "";

      const isOriginError =
        upstreamCode === "MISSING_ORIGIN" ||
        upstreamCode === "MISSING_OR_NULL_ORIGIN" ||
        upstreamCode === "INVALID_ORIGIN" ||
        status === 403;
      if (isOriginError) {
        return authJsonResponse(
          {
            error: "Password reset request was rejected by the authentication service.",
            code: "AUTH_ORIGIN_REJECTED",
          },
          403,
        );
      }

      const isPasswordPolicyError =
        upstreamCode === "PASSWORD_TOO_SHORT" ||
        upstreamCode === "PASSWORD_TOO_LONG" ||
        upstreamCode === "INVALID_PASSWORD" ||
        /password\s+(is\s+)?too\s+(short|long)/i.test(upstreamMsg);

      if (status === 400 && isPasswordPolicyError) {
        return authJsonResponse(
          {
            error: "Choose a stronger password between 8 and 128 characters.",
            code: "AUTH_WEAK_PASSWORD",
          },
          400,
        );
      }

      const isInvalidTokenError =
        upstreamCode === "INVALID_TOKEN" ||
        upstreamCode === "USER_NOT_FOUND" ||
        /\b(invalid|expired)\s+token\b/i.test(upstreamMsg);
      if (isInvalidTokenError) {
        return authJsonResponse(
          {
            error: "This password reset link is invalid or has expired. Request a new link.",
            code: "AUTH_INVALID_TOKEN",
          },
          400,
        );
      }

      if (status === 400 || status === 401) {
        return authJsonResponse(
          {
            error: "Unable to update your password right now. Please try again.",
            code: "AUTH_RESET_FAILED",
          },
          status,
        );
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_ERROR" },
        502,
      );
    }

    const sanitized: SanitizedPasswordResetResponse = { status: true };
    return authJsonResponse(sanitized, 200);
  }

  if (matched.path === "/email-otp/send-verification-otp") {
    const limit = consumeOtpSendRateLimit(request, nowMs);
    if (!limit.allowed) {
      return authJsonResponse(
        {
          error: "Too many verification code requests. Please wait before trying again.",
          code: "AUTH_RATE_LIMIT",
        },
        429,
        { headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }

    const allowedEmail = getAdminAllowedEmail();
    if (!allowedEmail) {
      return authJsonResponse(
        { error: "Authentication service is not configured.", code: "AUTH_NOT_CONFIGURED" },
        503,
      );
    }

    if (!isJsonContentType(request.headers.get("content-type"))) {
      return authJsonResponse(
        { error: "Content-Type must be application/json.", code: "AUTH_UNSUPPORTED_MEDIA_TYPE" },
        415,
      );
    }

    const bodyResult = await readBoundedText(
      request,
      MAX_AUTH_REQUEST_BYTES,
      options?.requestBodyTimeoutMs,
    );
    if (!bodyResult.ok) {
      return authJsonResponse(
        { error: bodyResult.error, code: bodyResult.code },
        bodyResult.status,
      );
    }

    let parsedJson: unknown = {};
    if (bodyResult.text.trim().length > 0) {
      try {
        parsedJson = JSON.parse(bodyResult.text);
      } catch {
        return authJsonResponse({ error: "Invalid JSON payload.", code: "AUTH_INVALID_JSON" }, 400);
      }
    }

    const validated = sendVerificationOtpBodySchema.safeParse(parsedJson);
    if (!validated.success) {
      return authJsonResponse(
        { error: "Invalid email verification request.", code: "AUTH_INVALID_BODY" },
        400,
      );
    }

    // Never allow sending verification OTPs to any address other than ADMIN_ALLOWED_EMAIL.
    if (validated.data.email && validated.data.email.toLowerCase() !== allowedEmail) {
      return authJsonResponse(
        {
          error: "Verification is restricted to the administrator account.",
          code: "AUTH_FORBIDDEN",
        },
        403,
      );
    }

    const sessionCheck = await fetchAllowlistedSessionForVerification(
      baseUrl,
      allowedEmail,
      forwardedCookie,
      request.signal,
      fetchImpl,
      nowMs,
    );
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }

    if (sessionCheck.user.emailVerified === true) {
      return authJsonResponse(
        {
          success: true,
          message: "Your administrator email is already verified.",
        } satisfies SanitizedVerificationSendResponse,
        200,
      );
    }

    const headers = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: validatedOrigin,
    });
    if (forwardedCookie) {
      headers.set("Cookie", forwardedCookie);
    }

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchUpstream(
        upstreamUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            email: allowedEmail,
            type: "email-verification",
          }),
        },
        request.signal,
        fetchImpl,
      );
    } catch {
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      );
    }

    const setCookies = relayAuthCookies(upstreamResponse.headers);
    if (!upstreamResponse.ok) {
      const status = mapUpstreamErrorStatus(upstreamResponse.status);
      const message =
        status === 429
          ? "Too many verification code requests. Please wait before trying again."
          : status === 403
            ? "Verification code request was rejected by the authentication service."
            : status === 400
              ? "Unable to send verification code right now."
              : "Authentication service is unavailable.";
      const code =
        status === 429
          ? "AUTH_RATE_LIMIT"
          : status === 403
            ? "AUTH_ORIGIN_REJECTED"
            : status === 400
              ? "AUTH_OTP_SEND_FAILED"
              : "AUTH_UPSTREAM_ERROR";
      return authJsonResponse({ error: message, code }, status, { setCookies });
    }

    const responsePayload: SanitizedVerificationSendResponse = {
      success: true,
      message: OTP_SENT_MESSAGE,
    };
    return authJsonResponse(responsePayload, 200, { setCookies });
  }

  if (matched.path === "/email-otp/verify-email") {
    const limit = consumeOtpVerifyRateLimit(request, nowMs);
    if (!limit.allowed) {
      return authJsonResponse(
        {
          error: "Too many verification attempts. Please wait and try again.",
          code: "AUTH_RATE_LIMIT",
        },
        429,
        { headers: { "Retry-After": String(limit.retryAfterSec) } },
      );
    }

    const allowedEmail = getAdminAllowedEmail();
    if (!allowedEmail) {
      return authJsonResponse(
        { error: "Authentication service is not configured.", code: "AUTH_NOT_CONFIGURED" },
        503,
      );
    }

    if (!isJsonContentType(request.headers.get("content-type"))) {
      return authJsonResponse(
        { error: "Content-Type must be application/json.", code: "AUTH_UNSUPPORTED_MEDIA_TYPE" },
        415,
      );
    }

    const bodyResult = await readBoundedText(
      request,
      MAX_AUTH_REQUEST_BYTES,
      options?.requestBodyTimeoutMs,
    );
    if (!bodyResult.ok) {
      return authJsonResponse(
        { error: bodyResult.error, code: bodyResult.code },
        bodyResult.status,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyResult.text);
    } catch {
      return authJsonResponse({ error: "Invalid JSON payload.", code: "AUTH_INVALID_JSON" }, 400);
    }

    const validated = verifyEmailOtpBodySchema.safeParse(parsedJson);
    if (!validated.success) {
      const hasOtpIssue = validated.error.issues.some((issue) => issue.path[0] === "otp");
      return authJsonResponse(
        {
          error: hasOtpIssue
            ? "Enter the 6-digit verification code from your email."
            : "Invalid email verification request.",
          code: hasOtpIssue ? "AUTH_INVALID_OTP" : "AUTH_INVALID_BODY",
        },
        400,
      );
    }

    if (validated.data.email && validated.data.email.toLowerCase() !== allowedEmail) {
      return authJsonResponse(
        {
          error: "Verification is restricted to the administrator account.",
          code: "AUTH_FORBIDDEN",
        },
        403,
      );
    }

    const sessionCheck = await fetchAllowlistedSessionForVerification(
      baseUrl,
      allowedEmail,
      forwardedCookie,
      request.signal,
      fetchImpl,
      nowMs,
    );
    if (!sessionCheck.ok) {
      return sessionCheck.response;
    }

    const headers = new Headers({
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: validatedOrigin,
    });
    if (forwardedCookie) {
      headers.set("Cookie", forwardedCookie);
    }

    let upstreamResponse: Response;
    try {
      upstreamResponse = await fetchUpstream(
        upstreamUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            email: allowedEmail,
            otp: validated.data.otp,
          }),
        },
        request.signal,
        fetchImpl,
      );
    } catch {
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
      }
      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      );
    }

    const setCookies = relayAuthCookies(upstreamResponse.headers);
    if (!upstreamResponse.ok) {
      const status = mapUpstreamErrorStatus(upstreamResponse.status);
      if (status === 429) {
        return authJsonResponse(
          {
            error: "Too many verification attempts. Please wait before trying again.",
            code: "AUTH_RATE_LIMIT",
          },
          429,
          { setCookies },
        );
      }

      const errBody = asRecord(await safeReadJson(upstreamResponse));
      const upstreamCode = typeof errBody?.["code"] === "string" ? errBody["code"] : "";
      const upstreamMsg = typeof errBody?.["message"] === "string" ? errBody["message"] : "";

      if (upstreamCode === "OTP_EXPIRED" || /\bexpired\b/i.test(upstreamMsg)) {
        return authJsonResponse(
          {
            error: "This verification code has expired. Send a new code and try again.",
            code: "AUTH_OTP_EXPIRED",
          },
          400,
          { setCookies },
        );
      }

      if (upstreamCode === "TOO_MANY_ATTEMPTS" || /too many attempts/i.test(upstreamMsg)) {
        return authJsonResponse(
          {
            error: "Too many incorrect attempts. Please request a new verification code.",
            code: "AUTH_TOO_MANY_ATTEMPTS",
          },
          429,
          { setCookies },
        );
      }

      if (
        upstreamCode === "MISSING_ORIGIN" ||
        upstreamCode === "MISSING_OR_NULL_ORIGIN" ||
        upstreamCode === "INVALID_ORIGIN" ||
        status === 403
      ) {
        return authJsonResponse(
          {
            error: "Verification request was rejected by the authentication service.",
            code: "AUTH_ORIGIN_REJECTED",
          },
          403,
          { setCookies },
        );
      }

      if (upstreamCode === "INVALID_OTP" || status === 400 || status === 401) {
        return authJsonResponse(
          {
            error: "The verification code is invalid. Check the 6-digit code and try again.",
            code: "AUTH_INVALID_OTP",
          },
          400,
          { setCookies },
        );
      }

      return authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_ERROR" },
        502,
        { setCookies },
      );
    }

    const payload = asRecord(await safeReadJson(upstreamResponse));
    const user = payload ? sanitizeUser(payload["user"]) : null;
    if (!user) {
      return authJsonResponse(
        {
          error: "Authentication service returned an invalid response.",
          code: "AUTH_BAD_RESPONSE",
        },
        502,
        { setCookies },
      );
    }

    // Never expose raw token returned by Better Auth; rely strictly on HttpOnly session cookies.
    const sanitized: SanitizedVerificationVerifyResponse = { status: true, user };
    return authJsonResponse(sanitized, 200, { setCookies });
  }

  // matched.path === "/sign-out"
  const rawContentType = request.headers.get("content-type");
  const bodyResult = await readBoundedText(
    request,
    MAX_AUTH_REQUEST_BYTES,
    options?.requestBodyTimeoutMs,
  );
  if (!bodyResult.ok) {
    return authJsonResponse({ error: bodyResult.error, code: bodyResult.code }, bodyResult.status);
  }
  if (bodyResult.text.trim().length > 0) {
    if (!isJsonContentType(rawContentType)) {
      return authJsonResponse(
        { error: "Content-Type must be application/json.", code: "AUTH_UNSUPPORTED_MEDIA_TYPE" },
        415,
      );
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyResult.text);
    } catch {
      return authJsonResponse({ error: "Invalid JSON payload.", code: "AUTH_INVALID_JSON" }, 400);
    }
    if (!signOutBodySchema.safeParse(parsedJson).success) {
      return authJsonResponse(
        { error: "Invalid sign-out payload.", code: "AUTH_INVALID_BODY" },
        400,
      );
    }
  }

  const headers = new Headers({
    Accept: "application/json",
    "Content-Type": "application/json",
    Origin: validatedOrigin,
  });
  if (forwardedCookie) {
    headers.set("Cookie", forwardedCookie);
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchUpstream(
      upstreamUrl,
      {
        method: "POST",
        headers,
        body: "{}",
      },
      request.signal,
      fetchImpl,
    );
  } catch {
    if (request.signal?.aborted) {
      return new Response(null, { status: 499, headers: buildNoStoreHeaders() });
    }
    return authJsonResponse(
      { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
      502,
      { setCookies: buildCookieClearHeadersFromIncoming(forwardedCookie) },
    );
  }

  const relayedCookies = relayAuthCookies(upstreamResponse.headers, { forceClear: true });
  const setCookies =
    relayedCookies.length > 0
      ? relayedCookies
      : buildCookieClearHeadersFromIncoming(forwardedCookie);

  if (!upstreamResponse.ok) {
    return authJsonResponse(
      { error: "Unable to sign out.", code: "AUTH_SIGN_OUT_ERROR" },
      mapUpstreamErrorStatus(upstreamResponse.status),
      { setCookies },
    );
  }

  const sanitized: SanitizedSignOutResponse = { success: true };
  return authJsonResponse(sanitized, 200, { setCookies });
}

export type AdminAuthResult =
  | { ok: true; user: SanitizedAuthUser; session: SanitizedAuthSession }
  | { ok: false; response: Response };

export function verifyAdminMutationOrigin(request: Request): string | null {
  return resolveValidatedOrigin(request, request.method.toUpperCase());
}

/**
 * Verifies on the server that the incoming request belongs to the single allowlisted
 * administrator: active non-expired Neon session, exact ADMIN_ALLOWED_EMAIL match,
 * emailVerified === true, role === "admin", and not banned.
 */
export async function requireAdminSession(
  request: Request,
  options?: AuthProxyOptions,
): Promise<AdminAuthResult> {
  const baseUrl = getNeonAuthBaseUrl();
  const allowedEmail = getAdminAllowedEmail();
  if (!baseUrl || !allowedEmail) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Authentication service is not configured.", code: "AUTH_NOT_CONFIGURED" },
        503,
      ),
    };
  }

  const forwardedCookie = filterForwardedCookieHeader(request.headers.get("cookie"));
  if (!forwardedCookie) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator sign-in is required.", code: "AUTH_REQUIRED" },
        401,
      ),
    };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  const nowMs = (options?.now ?? Date.now)();
  const upstreamUrl = new URL(`${baseUrl.pathname}/get-session`, baseUrl.origin);

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchUpstream(
      upstreamUrl,
      {
        method: "GET",
        headers: new Headers({ Accept: "application/json", Cookie: forwardedCookie }),
      },
      request.signal,
      fetchImpl,
    );
  } catch {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Authentication service is unavailable.", code: "AUTH_UPSTREAM_UNAVAILABLE" },
        502,
      ),
    };
  }

  if (!upstreamResponse.ok) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator sign-in is required.", code: "AUTH_REQUIRED" },
        401,
      ),
    };
  }

  const payload = asRecord(await safeReadJson(upstreamResponse));
  const session = payload ? sanitizeSession(payload["session"]) : null;
  const user = payload ? sanitizeUser(payload["user"]) : null;
  if (!session || !user) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator sign-in is required.", code: "AUTH_REQUIRED" },
        401,
      ),
    };
  }

  const expiresMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Your session has expired. Please sign in again.", code: "AUTH_SESSION_EXPIRED" },
        401,
      ),
    };
  }

  if (user.banned === true) {
    return {
      ok: false,
      response: authJsonResponse(
        {
          error: "This account is not permitted to access admin controls.",
          code: "AUTH_FORBIDDEN",
        },
        403,
      ),
    };
  }

  if (user.email.trim().toLowerCase() !== allowedEmail) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator access denied.", code: "AUTH_FORBIDDEN" },
        403,
      ),
    };
  }

  if (user.emailVerified !== true) {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator email address must be verified.", code: "AUTH_EMAIL_UNVERIFIED" },
        403,
      ),
    };
  }

  if (user.role !== "admin") {
    return {
      ok: false,
      response: authJsonResponse(
        { error: "Administrator role is required.", code: "AUTH_ROLE_REQUIRED" },
        403,
      ),
    };
  }

  return { ok: true, user, session };
}
