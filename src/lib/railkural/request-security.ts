export const ALL_HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export type HttpMethod = (typeof ALL_HTTP_METHODS)[number];

const SAFE_HOST_RE = /^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?$/;
const SAFE_IP_RE = /^[a-fA-F0-9.:]{3,45}$/;
const AI_STUDIO_PREVIEW_HOST_RE = /^ais-(?:dev|pre)-[a-z0-9.-]+\.run\.app$/i;

export const HSTS_HEADER_VALUE = "max-age=31536000; includeSubDomains";
export const PERMISSIONS_POLICY_VALUE =
  "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()";

export function firstHeaderValue(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first ? first : null;
}

export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower === "::1";
}

export function isAiStudioPreviewHostname(hostname: string): boolean {
  const bare = stripPortFromHost(hostname);
  return AI_STUDIO_PREVIEW_HOST_RE.test(bare);
}

export function stripPortFromHost(host: string): string {
  const trimmed = host.trim();
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    return closeIdx >= 0 ? trimmed.slice(0, closeIdx + 1).toLowerCase() : trimmed.toLowerCase();
  }
  const colonIdx = trimmed.indexOf(":");
  return (colonIdx >= 0 ? trimmed.slice(0, colonIdx) : trimmed).toLowerCase();
}

export function isTrustedProxyEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env["RAILKURAL_TRUST_PROXY"] === "1";
}

export function sanitizeIpHeader(raw: string | null): string | null {
  const first = firstHeaderValue(raw);
  if (!first) return null;
  const trimmed = first.slice(0, 64);
  if (!SAFE_IP_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function addNormalizedOrigin(origins: Set<string>, candidate: string): void {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      origins.add(parsed.origin);
    }
  } catch {
    // Ignore malformed candidate origin.
  }
}

export function getExpectedOrigins(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const origins = new Set<string>();
  let urlProtocol = "https";
  let urlHostname = "";

  try {
    const parsedUrl = new URL(request.url);
    urlProtocol = parsedUrl.protocol.replace(":", "").toLowerCase();
    urlHostname = parsedUrl.hostname;
    addNormalizedOrigin(origins, parsedUrl.origin);
  } catch {
    return origins;
  }

  const forwardedProtoRaw = firstHeaderValue(request.headers.get("x-forwarded-proto"));
  const forwardedProto =
    forwardedProtoRaw === "https" || forwardedProtoRaw === "http" ? forwardedProtoRaw : null;

  const host = firstHeaderValue(request.headers.get("host"));
  if (host && SAFE_HOST_RE.test(host)) {
    const proto = forwardedProto ?? urlProtocol;
    addNormalizedOrigin(origins, `${proto}://${host}`);
    if (!forwardedProto) {
      addNormalizedOrigin(origins, `${urlProtocol}://${host}`);
    }
  }

  const trustForwardedHost = isTrustedProxyEnabled(env) || isLoopbackHostname(urlHostname);
  if (trustForwardedHost) {
    const forwardedHost = firstHeaderValue(request.headers.get("x-forwarded-host"));
    if (forwardedHost && SAFE_HOST_RE.test(forwardedHost)) {
      const proto = forwardedProto ?? urlProtocol;
      addNormalizedOrigin(origins, `${proto}://${forwardedHost}`);
    }
  }

  return origins;
}

export function resolveValidatedOrigin(
  request: Request,
  method: string,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return null;
  }

  const rawOrigin = request.headers.get("origin");
  if (!rawOrigin) {
    if (method.toUpperCase() === "GET") {
      try {
        return new URL(request.url).origin;
      } catch {
        return null;
      }
    }
    return null;
  }

  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === "null") {
    return null;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") {
    return null;
  }

  const expectedOrigins = getExpectedOrigins(request, env);
  return expectedOrigins.has(parsedOrigin.origin) ? parsedOrigin.origin : null;
}

export function isStrictJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const mediaType = contentType.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

export function methodNotAllowedResponse(allowedMethods: readonly string[]): Response {
  const normalized = Array.from(new Set(allowedMethods.map((m) => m.toUpperCase())));
  const allowHeader = normalized.join(", ");
  return new Response(
    JSON.stringify({
      error: allowHeader ? `Method not allowed. Allowed: ${allowHeader}.` : "Method not allowed.",
      code: "METHOD_NOT_ALLOWED",
    }),
    {
      status: 405,
      headers: {
        Allow: allowHeader,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        Pragma: "no-cache",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

type MethodHandler<TContext> = (context: TContext) => Response | Promise<Response>;

export function withAllowedMethods<
  TContext extends { request: Request } = { request: Request; params: Record<string, string> },
>(
  handlers: Partial<Record<HttpMethod, MethodHandler<TContext>>>,
): Record<HttpMethod, MethodHandler<TContext>> {
  const allowedMethods = ALL_HTTP_METHODS.filter(
    (method) => typeof handlers[method] === "function",
  );
  const reject: MethodHandler<TContext> = () => methodNotAllowedResponse(allowedMethods);

  const wrapped = {} as Record<HttpMethod, MethodHandler<TContext>>;
  for (const method of ALL_HTTP_METHODS) {
    const existing = handlers[method];
    wrapped[method] = typeof existing === "function" ? existing : reject;
  }
  return wrapped;
}

export interface SecurityHeaderOptions {
  pathname: string;
  urlProtocol: string;
  hostname: string;
  forwardedProto?: string | null | undefined;
  nodeEnv?: string | undefined;
}

export function buildSecurityHeaders(options: SecurityHeaderOptions): Record<string, string> {
  const pathname = options.pathname || "/";
  const bareHostname = stripPortFromHost(options.hostname);
  const isApiRoute = pathname === "/api" || pathname.startsWith("/api/");
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAuthApi = pathname === "/api/auth" || pathname.startsWith("/api/auth/");
  const isProd = (options.nodeEnv ?? process.env["NODE_ENV"]) === "production";
  const isLoopback = isLoopbackHostname(bareHostname);
  const isAiStudioPreview = isAiStudioPreviewHostname(bareHostname);
  const allowPreviewFraming = !isProd || isAiStudioPreview;

  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": isAdminPage || isAuthApi ? "no-referrer" : "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY_VALUE,
  };

  if (isApiRoute) {
    headers["Content-Security-Policy"] =
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    headers["X-Frame-Options"] = "DENY";
  } else {
    const frameAncestors = allowPreviewFraming
      ? "frame-ancestors 'self' https://aistudio.google.com"
      : isAdminPage
        ? "frame-ancestors 'none'"
        : "frame-ancestors 'self'";

    headers["Content-Security-Policy"] = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "media-src 'self' blob: data:",
      "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com https://cdn.jsdelivr.net https://huggingface.co https://cdn-lfs.huggingface.co https://cas-bridge.xethub.hf.co",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      frameAncestors,
    ].join("; ");

    if (!allowPreviewFraming) {
      headers["X-Frame-Options"] = isAdminPage ? "DENY" : "SAMEORIGIN";
    }
  }

  const forwardedProto = firstHeaderValue(options.forwardedProto ?? null)?.toLowerCase() ?? null;
  const isHttps =
    options.urlProtocol.toLowerCase() === "https:" || (forwardedProto === "https" && !isLoopback);

  if (isProd && !isLoopback && isHttps) {
    headers["Strict-Transport-Security"] = HSTS_HEADER_VALUE;
  }

  return headers;
}

export function extractSecurityHeaderOptions(
  url: string | URL,
  getHeader: (name: string) => string | null | undefined,
): SecurityHeaderOptions {
  let parsed: URL;
  try {
    parsed = url instanceof URL ? url : new URL(url, "http://localhost");
  } catch {
    parsed = new URL("http://localhost/");
  }

  const hostHeader = firstHeaderValue(getHeader("host") ?? null);
  const hostname =
    hostHeader && SAFE_HOST_RE.test(hostHeader) ? stripPortFromHost(hostHeader) : parsed.hostname;

  return {
    pathname: parsed.pathname,
    urlProtocol: parsed.protocol,
    hostname,
    forwardedProto: getHeader("x-forwarded-proto") ?? null,
    nodeEnv: process.env["NODE_ENV"],
  };
}
