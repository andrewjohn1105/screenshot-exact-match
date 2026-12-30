import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigateMock = vi.fn();

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => navigateMock,
    Link: ({
      to,
      children,
      ...rest
    }: {
      to: string;
      children: ReactNode;
      [key: string]: unknown;
    }) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});

import { AdminLoginPage, Route as AdminLoginRoute } from "@/routes/admin/login";

describe("/admin/login page", () => {
  beforeEach(() => {
    navigateMock.mockClear();
    window.history.replaceState({}, "", "/admin/login");
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("configures noindex, no-referrer, and no-store headers on /admin/login", () => {
    const headFn = AdminLoginRoute.options.head as
      (() => { meta?: Array<Record<string, string>> }) | undefined;
    expect(headFn).toBeTypeOf("function");
    const meta = headFn!().meta ?? [];
    expect(meta.find((m) => m["name"] === "robots")?.["content"]).toBe("noindex, nofollow");
    expect(meta.find((m) => m["name"] === "referrer")?.["content"]).toBe("no-referrer");

    const headersFn = AdminLoginRoute.options.headers as (() => Record<string, string>) | undefined;
    expect(headersFn).toBeTypeOf("function");
    const headers = headersFn!();
    expect(headers["Cache-Control"]).toContain("no-store");
    expect(headers["Pragma"]).toBe("no-cache");
    expect(headers["Referrer-Policy"]).toBe("no-referrer");
    expect(headers["X-Robots-Tag"]).toBe("noindex, nofollow");
  });

  it("renders sign-in and Forgot password / Set password with no signup or OAuth UI", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("null", { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    render(<AdminLoginPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    });

    expect(
      screen.getByRole("button", { name: /Forgot password \/ Set password/i }),
    ).toBeInTheDocument();

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).not.toMatch(/sign up|create account|register|google|magic link|invite/i);
  });

  it("submits password-reset email request through the same-origin proxy", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("null", { status: 200, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            message:
              "If this account is eligible, a password setup link has been sent to the email address.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(<AdminLoginPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Forgot password \/ Set password/i }));
    fireEvent.change(screen.getByLabelText("Administrator email"), {
      target: { value: "railkural2027@gmail.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Reset Link" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-status-message")).toHaveTextContent(
        "If this account is eligible, a password setup link has been sent to the email address.",
      );
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/auth/request-password-reset",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ email: "railkural2027@gmail.com" }),
      }),
    );
  });

  it("reads reset token from URL, strips it immediately, keeps it out of storage, and completes reset", async () => {
    window.history.replaceState({}, "", "/admin/login?token=TemporaryResetToken_987654");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ status: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(
      <StrictMode>
        <AdminLoginPage />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Set New Password" })).toBeInTheDocument();
    });

    // Token must be removed from URL immediately and never saved in web storage.
    expect(window.location.search).toBe("");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    // StrictMode second pass must not fall through to /api/auth/get-session.
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "StrongPass!2026" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "StrongPass!2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set Password" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-status-message")).toHaveTextContent(
        "Password updated. You can now sign in with your new password.",
      );
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/reset-password",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          token: "TemporaryResetToken_987654",
          newPassword: "StrongPass!2026",
        }),
      }),
    );
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
  });

  it("preserves set-password mode and token when server returns non-token error (AUTH_ORIGIN_REJECTED)", async () => {
    window.history.replaceState({}, "", "/admin/login?token=ValidResetToken_Preserved9");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "Password reset request was rejected by the authentication service.",
          code: "AUTH_ORIGIN_REJECTED",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <StrictMode>
        <AdminLoginPage />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Set New Password" })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "StrongPass!2026" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "StrongPass!2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set Password" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-error-message")).toHaveTextContent(
        "Password reset request was rejected by the authentication service.",
      );
    });

    // Must remain on Set New Password form instead of falsely reporting an expired link.
    expect(screen.getByRole("heading", { name: "Set New Password" })).toBeInTheDocument();
  });

  it("shows invalid/expired token error and strips query param on ?error=INVALID_TOKEN", async () => {
    window.history.replaceState({}, "", "/admin/login?error=INVALID_TOKEN");

    render(<AdminLoginPage />);

    await waitFor(() => {
      expect(screen.getByTestId("auth-error-message")).toHaveTextContent(
        "This password reset link is invalid or has expired. Request a new link.",
      );
    });

    expect(window.location.search).toBe("");
    expect(screen.getByRole("button", { name: "Send Reset Link" })).toBeInTheDocument();
  });

  it("excludes /admin routes and no-store/Set-Cookie responses in public/sw.js", () => {
    const swSource = readFileSync(path.resolve("public/sw.js"), "utf8");
    expect(swSource).toContain('const SW_VERSION = "v4"');
    expect(swSource).toContain('url.pathname === "/admin" || url.pathname.startsWith("/admin/")');
    expect(swSource).toContain('cacheControl.includes("no-store")');
    expect(swSource).toContain('response.headers.has("set-cookie")');
    expect(swSource).not.toMatch(/PRECACHE_ROUTES\s*=\s*\[[^\]]*\/admin/);
  });

  it("shows read-only email verification screen for unverified signed-in admin and sends code", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            session: {
              id: "sess_1",
              userId: "usr_admin",
              expiresAt: "2030-01-01T00:00:00.000Z",
            },
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: false,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            message:
              "A 6-digit verification code has been sent to your administrator email address.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(<AdminLoginPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Verify Administrator Email" }),
      ).toBeInTheDocument();
    });

    expect(screen.getByTestId("verify-admin-email")).toHaveTextContent("railkural2027@gmail.com");
    expect(screen.queryByLabelText(/email address/i)).not.toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-status-message")).toHaveTextContent(
        "A 6-digit verification code has been sent to your administrator email address.",
      );
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/auth/email-otp/send-verification-otp",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ type: "email-verification" }),
      }),
    );
    expect(screen.getByRole("button", { name: /Resend code in/i })).toBeDisabled();
  });

  it("redirects to /admin only after OTP verification and refreshed session confirm emailVerified", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("null", { status: 200, headers: { "Content-Type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            redirect: false,
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: false,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "The verification code is invalid. Check the 6-digit code and try again.",
            code: "AUTH_INVALID_OTP",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: true,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            session: {
              id: "sess_1",
              userId: "usr_admin",
              expiresAt: "2030-01-01T00:00:00.000Z",
            },
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: true,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(<AdminLoginPage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "railkural2027@gmail.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "StrongPass!2026" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Verify Administrator Email" }),
      ).toBeInTheDocument();
    });

    const otpInput = screen.getByLabelText("6-digit verification code");
    fireEvent.change(otpInput, { target: { value: "11a22b33" } });
    expect((otpInput as HTMLInputElement).value).toBe("112233");

    fireEvent.click(screen.getByRole("button", { name: "Verify Email" }));
    await waitFor(() => {
      expect(screen.getByTestId("auth-error-message")).toHaveTextContent(
        "The verification code is invalid.",
      );
    });
    expect(navigateMock).not.toHaveBeenCalled();
    expect((otpInput as HTMLInputElement).value).toBe("");

    fireEvent.change(otpInput, { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify Email" }));

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith({ to: "/admin" });
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/auth/email-otp/verify-email",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ otp: "654321" }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      "/api/auth/get-session",
      expect.objectContaining({
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      }),
    );
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    expect(window.location.search).toBe("");
  });

  it("stays on verification screen if refreshed session still reports emailVerified false", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            session: {
              id: "sess_1",
              userId: "usr_admin",
              expiresAt: "2030-01-01T00:00:00.000Z",
            },
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: false,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: true,
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: true,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            session: {
              id: "sess_1",
              userId: "usr_admin",
              expiresAt: "2030-01-01T00:00:00.000Z",
            },
            user: {
              id: "usr_admin",
              name: "RailKural Admin",
              email: "railkural2027@gmail.com",
              emailVerified: false,
              role: "admin",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(<AdminLoginPage />);
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Verify Administrator Email" }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("6-digit verification code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify Email" }));

    await waitFor(() => {
      expect(screen.getByTestId("auth-error-message")).toHaveTextContent(
        "Your email verification has not been confirmed yet.",
      );
    });
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Verify Administrator Email" })).toBeInTheDocument();
  });
});
