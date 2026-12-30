import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Logo } from "@/components/railkural/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  type AuthUser,
} from "@/lib/railkural/auth-client";
import { pageHead } from "@/lib/railkural/head";

type AuthViewMode = "sign-in" | "request-reset" | "set-password" | "verify-email" | "signed-in";

const INVALID_LINK_MESSAGE =
  "This password reset link is invalid or has expired. Request a new link.";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const OTP_CODE_LENGTH = 6;
const OTP_RESEND_COOLDOWN_SEC = 30;

export const Route = createFileRoute("/admin/login")({
  head: () => {
    const base = pageHead(
      "Administrator Sign In",
      "Private administrator sign-in and password setup for RailKural.",
    );
    return {
      meta: [
        ...base.meta,
        { name: "robots", content: "noindex, nofollow" },
        { name: "referrer", content: "no-referrer" },
      ],
    };
  },
  headers: () => ({
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
    Expires: "0",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  }),
  component: AdminLoginPage,
});

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthViewMode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [signedInUser, setSignedInUser] = useState<AuthUser | null>(null);
  const handledResetParamsRef = useRef(false);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [resendCooldownSec]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Under React StrictMode, this effect runs twice on mount.
    // Once we capture a token or error from the URL and strip it with replaceState,
    // skip the session check on the second pass so set-password mode is never overwritten.
    if (handledResetParamsRef.current) {
      setCheckingSession(false);
      return;
    }

    const {
      token: urlToken,
      error: urlError,
      hasSensitiveParams,
    } = extractResetParamsFromUrl(window.location.href);

    if (hasSensitiveParams) {
      handledResetParamsRef.current = true;
      // Remove the temporary reset token or error parameter from the URL bar and history immediately.
      window.history.replaceState({}, "", window.location.pathname);
    }

    if (urlToken) {
      setResetToken(urlToken);
      setMode("set-password");
      setErrorMessage(null);
      setStatusMessage("Create a new password for your administrator account.");
      setCheckingSession(false);
      return;
    }

    if (urlError) {
      setResetToken(null);
      setMode("request-reset");
      setErrorMessage(INVALID_LINK_MESSAGE);
      setCheckingSession(false);
      return;
    }

    const controller = new AbortController();
    void getSession({ signal: controller.signal })
      .then((sessionData) => {
        if (controller.signal.aborted) return;
        if (sessionData?.user) {
          setSignedInUser(sessionData.user);
          if (sessionData.user.emailVerified === true) {
            setMode("signed-in");
          } else {
            setMode("verify-email");
            setStatusMessage("Verify your administrator email address to continue to /admin.");
          }
        }
      })
      .catch(() => {
        // Ignore initial session lookup failures so the sign-in form remains usable.
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setCheckingSession(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  const clearFeedback = () => {
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleSwitchMode = (nextMode: AuthViewMode) => {
    clearFeedback();
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setOtpCode("");
    if (nextMode !== "verify-email") {
      setCodeSent(false);
      setResendCooldownSec(0);
    }
    if (nextMode !== "set-password") {
      setResetToken(null);
    }
    setMode(nextMode);
  };

  const handleSignInSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage("Enter both your email address and password.");
      return;
    }

    setBusy(true);
    try {
      const result = await signInWithEmail({ email: trimmedEmail, password });
      setPassword("");
      setSignedInUser(result.user);
      if (result.user.emailVerified === true) {
        setMode("signed-in");
        setStatusMessage("Signed in successfully.");
      } else {
        setOtpCode("");
        setCodeSent(false);
        setResendCooldownSec(0);
        setMode("verify-email");
        setStatusMessage(
          "Verify your administrator email address to access the Admin Control Center.",
        );
      }
    } catch (error) {
      setPassword("");
      setErrorMessage(
        error instanceof AuthClientError
          ? error.message
          : "Unable to sign in right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRequestResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage("Enter your administrator email address.");
      return;
    }

    setBusy(true);
    try {
      const result = await requestPasswordReset({ email: trimmedEmail });
      setStatusMessage(result.message);
    } catch (error) {
      setErrorMessage(
        error instanceof AuthClientError
          ? error.message
          : "Unable to send a password reset link right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSetPasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearFeedback();

    if (!resetToken) {
      setErrorMessage(INVALID_LINK_MESSAGE);
      setMode("request-reset");
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > MAX_PASSWORD_LENGTH) {
      setErrorMessage(
        `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      await resetPassword({ token: resetToken, newPassword });
      setResetToken(null);
      setNewPassword("");
      setConfirmPassword("");
      setMode("sign-in");
      setStatusMessage("Password updated. You can now sign in with your new password.");
    } catch (error) {
      setNewPassword("");
      setConfirmPassword("");
      if (error instanceof AuthClientError && error.code === "AUTH_INVALID_TOKEN") {
        setResetToken(null);
        setMode("request-reset");
      }
      setErrorMessage(
        error instanceof AuthClientError
          ? error.message
          : "Unable to update your password right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSendVerificationCode = async () => {
    if (sendingCode || verifyingCode || busy || resendCooldownSec > 0) return;
    clearFeedback();
    setSendingCode(true);
    try {
      const result = await sendAdminVerificationCode();
      setCodeSent(true);
      setResendCooldownSec(OTP_RESEND_COOLDOWN_SEC);
      setStatusMessage(result.message);
    } catch (error) {
      if (
        error instanceof AuthClientError &&
        (error.code === "AUTH_REQUIRED" || error.code === "AUTH_SESSION_EXPIRED")
      ) {
        setSignedInUser(null);
        setOtpCode("");
        setCodeSent(false);
        setResendCooldownSec(0);
        setMode("sign-in");
      }
      setErrorMessage(
        error instanceof AuthClientError
          ? error.message
          : "Unable to send a verification code right now. Please try again.",
      );
    } finally {
      setSendingCode(false);
    }
  };

  const handleVerifyEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (verifyingCode || sendingCode || busy) return;
    clearFeedback();

    const cleanedCode = otpCode.trim();
    if (!/^\d{6}$/.test(cleanedCode)) {
      setErrorMessage("Enter the 6-digit verification code from your email.");
      return;
    }

    setVerifyingCode(true);
    try {
      await verifyAdminVerificationCode(cleanedCode);
      setOtpCode("");

      const refreshedSession = await getSession();
      if (!refreshedSession?.user) {
        setSignedInUser(null);
        setCodeSent(false);
        setResendCooldownSec(0);
        setMode("sign-in");
        setErrorMessage("Your session could not be confirmed. Please sign in again.");
        return;
      }

      setSignedInUser(refreshedSession.user);
      if (refreshedSession.user.emailVerified !== true) {
        setMode("verify-email");
        setErrorMessage(
          "Your email verification has not been confirmed yet. Please try again or request a new code.",
        );
        return;
      }

      setCodeSent(false);
      setResendCooldownSec(0);
      setStatusMessage("Administrator email verified. Opening Admin Control Center...");
      await navigate({ to: "/admin" });
    } catch (error) {
      setOtpCode("");
      if (
        error instanceof AuthClientError &&
        (error.code === "AUTH_REQUIRED" || error.code === "AUTH_SESSION_EXPIRED")
      ) {
        setSignedInUser(null);
        setCodeSent(false);
        setResendCooldownSec(0);
        setMode("sign-in");
      }
      setErrorMessage(
        error instanceof AuthClientError
          ? error.message
          : "Unable to verify your email right now. Please try again.",
      );
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleSignOut = async () => {
    if (busy || sendingCode || verifyingCode) return;
    clearFeedback();
    setBusy(true);
    try {
      await signOut();
      setSignedInUser(null);
      setOtpCode("");
      setCodeSent(false);
      setResendCooldownSec(0);
      setMode("sign-in");
      setStatusMessage("You have been signed out.");
    } catch (error) {
      setErrorMessage(
        error instanceof AuthClientError
          ? error.message
          : "Unable to sign out right now. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-black px-4 py-12 text-foreground">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <Link
            to="/"
            aria-label="RailKural home"
            className="inline-block rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <Logo className="h-20 w-auto sm:h-24" />
          </Link>
          <p className="mt-3 font-mono text-[11px] font-medium tracking-[0.18em] text-primary uppercase">
            Administrator Access
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-white">
            {mode === "sign-in" && "Sign In"}
            {mode === "request-reset" && "Forgot Password / Set Password"}
            {mode === "set-password" && "Set New Password"}
            {mode === "verify-email" && "Verify Administrator Email"}
            {mode === "signed-in" && "Signed In"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {mode === "sign-in" && "Private sign-in for the RailKural administrator account."}
            {mode === "request-reset" &&
              "Request a secure email link to set your initial password or reset an existing password."}
            {mode === "set-password" &&
              "Choose a strong password to complete administrator account setup."}
            {mode === "verify-email" &&
              "Confirm your email with a one-time 6-digit code before opening the Admin Control Center."}
            {mode === "signed-in" && "Your administrator session is active."}
          </p>
        </div>

        <main
          id="main-content"
          className="rounded-xl border border-border bg-card p-6 shadow-none sm:p-7"
        >
          {errorMessage ? (
            <div
              role="alert"
              data-testid="auth-error-message"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-destructive/50 bg-destructive/10 px-3.5 py-3 text-sm text-red-200"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          {statusMessage ? (
            <div
              role="status"
              data-testid="auth-status-message"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-primary/40 bg-primary/10 px-3.5 py-3 text-sm text-amber-100"
            >
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          ) : null}

          {checkingSession ? (
            <p className="py-4 text-center font-mono text-xs text-muted-foreground">
              Checking session...
            </p>
          ) : null}

          {!checkingSession && mode === "sign-in" ? (
            <form onSubmit={(e) => void handleSignInSubmit(e)} className="space-y-4" noValidate>
              <div className="space-y-2">
                <Label htmlFor="admin-email" className="text-foreground">
                  Email address
                </Label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="admin-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="administrator@example.com"
                    className="bg-black pl-9 text-white"
                    disabled={busy}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="admin-password" className="text-foreground">
                  Password
                </Label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="admin-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="bg-black pr-10 pl-9 text-white"
                    disabled={busy}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <Button type="submit" className="w-full font-semibold" disabled={busy}>
                {busy ? "Signing in..." : "Sign In"}
              </Button>

              <div className="border-t border-border pt-4 text-center">
                <button
                  type="button"
                  onClick={() => handleSwitchMode("request-reset")}
                  className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  Forgot password / Set password
                </button>
              </div>
            </form>
          ) : null}

          {!checkingSession && mode === "request-reset" ? (
            <form
              onSubmit={(e) => void handleRequestResetSubmit(e)}
              className="space-y-4"
              noValidate
            >
              <div className="space-y-2">
                <Label htmlFor="reset-email" className="text-foreground">
                  Administrator email
                </Label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="reset-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="administrator@example.com"
                    className="bg-black pl-9 text-white"
                    disabled={busy}
                  />
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  A one-time setup link will be sent only to the configured administrator account.
                </p>
              </div>

              <Button type="submit" className="w-full font-semibold" disabled={busy}>
                {busy ? "Sending link..." : "Send Reset Link"}
              </Button>

              <div className="border-t border-border pt-4 text-center">
                <button
                  type="button"
                  onClick={() => handleSwitchMode("sign-in")}
                  className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                  Back to Sign In
                </button>
              </div>
            </form>
          ) : null}

          {!checkingSession && mode === "set-password" ? (
            <form
              onSubmit={(e) => void handleSetPasswordSubmit(e)}
              className="space-y-4"
              noValidate
            >
              <div className="space-y-2">
                <Label htmlFor="new-password" className="text-foreground">
                  New password
                </Label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="new-password"
                    name="newPassword"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={MAX_PASSWORD_LENGTH}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="bg-black pr-10 pl-9 text-white"
                    disabled={busy}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                  >
                    {showNewPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm-password" className="text-foreground">
                  Confirm new password
                </Label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={MAX_PASSWORD_LENGTH}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="bg-black pl-9 text-white"
                    disabled={busy}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full font-semibold" disabled={busy}>
                {busy ? "Updating password..." : "Set Password"}
              </Button>

              <div className="border-t border-border pt-4 text-center">
                <button
                  type="button"
                  onClick={() => handleSwitchMode("request-reset")}
                  className="rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                >
                  Request a new reset link
                </button>
              </div>
            </form>
          ) : null}

          {!checkingSession && mode === "verify-email" ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-border bg-black px-4 py-3 text-sm">
                <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  Registered administrator email
                </p>
                <p
                  data-testid="verify-admin-email"
                  className="mt-1 font-mono text-white select-all"
                >
                  {signedInUser?.email}
                </p>
              </div>

              <Button
                type="button"
                variant={codeSent ? "outline" : "default"}
                className="w-full font-semibold"
                disabled={sendingCode || verifyingCode || busy || resendCooldownSec > 0}
                onClick={() => void handleSendVerificationCode()}
              >
                <Mail className="size-4" aria-hidden="true" />
                {sendingCode
                  ? "Sending code..."
                  : resendCooldownSec > 0
                    ? `Resend code in ${resendCooldownSec}s`
                    : codeSent
                      ? "Resend Verification Code"
                      : "Send Verification Code"}
              </Button>

              <form
                onSubmit={(e) => void handleVerifyEmailSubmit(e)}
                className="space-y-4 border-t border-border pt-4"
                noValidate
              >
                <div className="space-y-2">
                  <Label htmlFor="admin-otp-code" className="text-foreground">
                    6-digit verification code
                  </Label>
                  <div className="relative">
                    <ShieldCheck
                      className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="admin-otp-code"
                      name="otp"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={OTP_CODE_LENGTH}
                      required
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(e.target.value.replace(/\D/g, "").slice(0, OTP_CODE_LENGTH))
                      }
                      placeholder="000000"
                      className="bg-black pl-9 font-mono text-base tracking-[0.28em] text-white"
                      disabled={verifyingCode || sendingCode || busy}
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Enter the one-time code sent to your administrator inbox. Codes are never stored
                    in your browser.
                  </p>
                </div>

                <Button
                  type="submit"
                  className="w-full font-semibold"
                  disabled={
                    verifyingCode || sendingCode || busy || otpCode.length !== OTP_CODE_LENGTH
                  }
                >
                  {verifyingCode ? "Verifying..." : "Verify Email"}
                </Button>
              </form>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={busy || sendingCode || verifyingCode}
                onClick={() => void handleSignOut()}
              >
                <LogOut className="size-4" aria-hidden="true" />
                {busy ? "Signing out..." : "Sign Out"}
              </Button>
            </div>
          ) : null}

          {!checkingSession && mode === "signed-in" ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-border bg-black px-4 py-3 text-sm">
                <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  Signed in account
                </p>
                <p className="mt-1 font-mono text-white">{signedInUser?.email}</p>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Your administrator session is verified and active.
              </p>
              <Button asChild className="w-full font-semibold">
                <Link to="/admin">Open Admin Control Center</Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={busy}
                onClick={() => void handleSignOut()}
              >
                <LogOut className="size-4" aria-hidden="true" />
                {busy ? "Signing out..." : "Sign Out"}
              </Button>
            </div>
          ) : null}
        </main>

        <div className="text-center text-xs text-muted-foreground">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Return to RailKural
          </Link>
        </div>
      </div>
    </div>
  );
}
