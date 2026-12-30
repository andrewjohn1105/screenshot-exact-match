import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, LogIn } from "lucide-react";
import { useEffect, useState } from "react";

import { AdminDashboard } from "@/components/railkural/admin/AdminDashboard";
import { Logo } from "@/components/railkural/Logo";
import { Button } from "@/components/ui/button";
import { getSession, type AuthSession, type AuthUser } from "@/lib/railkural/auth-client";
import { pageHead } from "@/lib/railkural/head";

export const Route = createFileRoute("/admin/")({
  head: () => {
    const base = pageHead("Admin Control Center", "Private administrator dashboard for RailKural.");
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
  component: AdminIndexRoute,
});

function AdminIndexRoute() {
  const navigate = useNavigate();
  const [state, setState] = useState<
    | { status: "checking" }
    | { status: "unauthenticated" }
    | { status: "forbidden"; message: string }
    | { status: "authorized"; user: AuthUser; session: AuthSession }
  >({ status: "checking" });

  useEffect(() => {
    const controller = new AbortController();
    void getSession({ signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data?.user || !data.session) {
          setState({ status: "unauthenticated" });
          void navigate({ to: "/admin/login" });
          return;
        }
        if (data.user.banned === true) {
          setState({
            status: "forbidden",
            message: "This account is not permitted to access the Admin Control Center.",
          });
          return;
        }
        if (data.user.emailVerified !== true) {
          setState({
            status: "forbidden",
            message: "Administrator email verification is required before accessing the dashboard.",
          });
          return;
        }
        if (data.user.role !== "admin") {
          setState({
            status: "forbidden",
            message: "Administrator role is required to access this control center.",
          });
          return;
        }
        setState({ status: "authorized", user: data.user, session: data.session });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ status: "unauthenticated" });
        }
      });
    return () => controller.abort();
  }, [navigate]);

  if (state.status === "checking") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black px-4 text-foreground">
        <Logo className="h-16 w-auto" />
        <p className="mt-4 font-mono text-xs text-muted-foreground">
          Verifying administrator session...
        </p>
      </div>
    );
  }

  if (state.status === "authorized") {
    return <AdminDashboard user={state.user} session={state.session} />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-black px-4 text-foreground">
      <div className="w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-6 text-center">
        <Logo className="mx-auto h-16 w-auto" />
        <div className="flex items-start justify-center gap-2 text-sm text-red-200">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <p>
            {state.status === "forbidden"
              ? state.message
              : "Please sign in with the authorized administrator account to continue."}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button asChild className="w-full">
            <Link to="/admin/login">
              <LogIn className="size-4" aria-hidden="true" />
              Go to Administrator Sign In
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link to="/">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Return to RailKural
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
