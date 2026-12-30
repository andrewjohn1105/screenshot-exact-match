import { Link } from "@tanstack/react-router";
import { KeyRound, ShieldCheck } from "lucide-react";

import type { AuthSession, AuthUser } from "@/lib/railkural/auth-client";

interface AdminAccountSectionProps {
  user: AuthUser;
  session: AuthSession;
}

export function AdminAccountSection({ user, session }: AdminAccountSectionProps) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">Admin Account</h2>
        <p className="text-xs text-muted-foreground">
          Single-administrator session protected by Neon Managed Better Auth and server-side email,
          verification, and role checks.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-go" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold text-white">Authorized Identity</h3>
          </div>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-2 border-b border-border pb-2">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="font-mono text-white">{user.email}</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-border pb-2">
              <dt className="text-muted-foreground">Email Verified</dt>
              <dd className="font-mono text-go">{user.emailVerified ? "Yes" : "No"}</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-border pb-2">
              <dt className="text-muted-foreground">Role</dt>
              <dd className="font-mono text-primary uppercase">{user.role ?? "none"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Session Expires</dt>
              <dd className="font-mono text-foreground">
                {new Date(session.expiresAt).toLocaleString()}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold text-white">Security Policy</h3>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <li>Public registration and account creation are disabled.</li>
            <li>
              Only the single allowlisted administrator account can access /admin and /api/admin/*.
            </li>
            <li>
              Admin pages and APIs send strict no-store headers and are excluded from offline
              caches.
            </li>
            <li>
              To reset your password, return to{" "}
              <Link
                to="/admin/login"
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Administrator Sign In
              </Link>
              .
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
