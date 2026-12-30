export interface AuthUser {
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

export interface AuthSession {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthSessionResponse {
  session: AuthSession;
  user: AuthUser;
}

export interface AuthSignInInput {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface AuthSignInResult {
  redirect: false;
  user: AuthUser;
}

export interface AuthSignOutResult {
  success: boolean;
}

export class AuthClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "AuthClientError";
    this.status = status;
    this.code = code;
  }
}

const AUTH_API_BASE = "/api/auth";

async function parseErrorResponse(response: Response): Promise<AuthClientError> {
  try {
    const data = (await response.json()) as { error?: unknown; code?: unknown };
    const message =
      typeof data.error === "string" && data.error.trim().length > 0
        ? data.error
        : "Authentication request failed.";
    const code = typeof data.code === "string" ? data.code : "AUTH_REQUEST_FAILED";
    return new AuthClientError(message, response.status, code);
  } catch {
    return new AuthClientError(
      "Authentication request failed.",
      response.status,
      "AUTH_REQUEST_FAILED",
    );
  }
}

export async function signInWithEmail(
  input: AuthSignInInput,
  options?: { signal?: AbortSignal },
): Promise<AuthSignInResult> {
  const payload: { email: string; password: string; rememberMe?: boolean } = {
    email: input.email.trim(),
    password: input.password,
  };
  if (input.rememberMe !== undefined) {
    payload.rememberMe = input.rememberMe;
  }

  const init: RequestInit = {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/sign-in/email`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as AuthSignInResult;
}

export async function signOut(options?: { signal?: AbortSignal }): Promise<AuthSignOutResult> {
  const init: RequestInit = {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: "{}",
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/sign-out`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as AuthSignOutResult;
}

export async function getSession(options?: {
  signal?: AbortSignal;
}): Promise<AuthSessionResponse | null> {
  const init: RequestInit = {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
    },
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/get-session`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as AuthSessionResponse | null;
}

export interface PasswordResetRequestResult {
  status: boolean;
  message: string;
}

export interface PasswordResetResult {
  status: boolean;
}

export async function requestPasswordReset(
  input: { email: string },
  options?: { signal?: AbortSignal },
): Promise<PasswordResetRequestResult> {
  const init: RequestInit = {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: input.email.trim() }),
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/request-password-reset`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as PasswordResetRequestResult;
}

export async function resetPassword(
  input: { token: string; newPassword: string },
  options?: { signal?: AbortSignal },
): Promise<PasswordResetResult> {
  const init: RequestInit = {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ token: input.token.trim(), newPassword: input.newPassword }),
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/reset-password`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as PasswordResetResult;
}

export interface ResetCallbackParams {
  token: string | null;
  error: string | null;
  hasSensitiveParams: boolean;
}

export interface AdminVerificationSendResult {
  success: boolean;
  message: string;
}

export interface AdminVerificationVerifyResult {
  status: boolean;
  user: AuthUser;
}

export async function sendAdminVerificationCode(options?: {
  signal?: AbortSignal;
}): Promise<AdminVerificationSendResult> {
  const init: RequestInit = {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ type: "email-verification" }),
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/email-otp/send-verification-otp`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as AdminVerificationSendResult;
}

export async function verifyAdminVerificationCode(
  otp: string,
  options?: { signal?: AbortSignal },
): Promise<AdminVerificationVerifyResult> {
  const init: RequestInit = {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ otp: otp.trim() }),
  };
  if (options?.signal) {
    init.signal = options.signal;
  }

  const response = await fetch(`${AUTH_API_BASE}/email-otp/verify-email`, init);
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as AdminVerificationVerifyResult;
}

/**
 * Extracts Neon Managed Better Auth password-reset callback parameters (`?token=` or `?error=`)
 * from the browser URL so they can be captured in memory before history.replaceState strips them.
 */
export function extractResetParamsFromUrl(href: string): ResetCallbackParams {
  try {
    const url = new URL(href);
    const rawToken = url.searchParams.get("token");
    const rawError = url.searchParams.get("error");
    const token = rawToken ? rawToken.trim() : "";
    const error = rawError ? rawError.trim() : "";
    return {
      token: token.length > 0 ? token : null,
      error: error.length > 0 ? error : null,
      hasSensitiveParams: url.searchParams.has("token") || url.searchParams.has("error"),
    };
  } catch {
    return { token: null, error: null, hasSensitiveParams: false };
  }
}
