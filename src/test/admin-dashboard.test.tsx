import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminDashboard } from "@/components/railkural/admin/AdminDashboard";
import { StationScene } from "@/components/railkural/StationScene";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  EMPTY_ANALYTICS_METRICS,
} from "@/lib/railkural/admin-types";
import { PUBLIC_CONFIG_CACHE_KEY, PublicConfigProvider } from "@/lib/railkural/public-config";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...rest
  }: {
    to: string;
    children: React.ReactNode;
    className?: string;
    "aria-label"?: string;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));

const MOCK_USER = {
  id: "u1",
  name: "Admin",
  email: "railkural2027@gmail.com",
  emailVerified: true,
  role: "admin",
  banned: false,
};

const MOCK_SESSION = {
  id: "s1",
  userId: "u1",
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
};

describe("Admin Dashboard UI & Public Integration", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders all 9 navigation sections and shows DB setup banner when DATABASE_URL is absent", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes("/api/admin/overview")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              databaseConfigured: false,
              stats: {
                totalTrains: 0,
                publishedTrains: 0,
                draftTrains: 0,
                activeFeatures: 9,
                disabledFeatures: 0,
                activeAnnouncements: 0,
                totalAnnouncements: 0,
                totalAds: 0,
                enabledAds: 0,
                draftAds: 0,
                scheduledAds: 0,
                activeAds: 0,
                inactiveAds: 0,
              },
              recentActivity: [],
              analytics: EMPTY_ANALYTICS_METRICS,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    });

    render(<AdminDashboard user={MOCK_USER} session={MOCK_SESSION} />);

    const navLabels = [
      "Overview",
      "Train Management",
      "Website Controls",
      "Advertisement Manager",
      "Website Announcements",
      "Analytics",
      "General Settings",
      "Admin Account",
      "Logout",
    ];
    for (const label of navLabels) {
      expect(
        screen.getAllByRole("button", { name: new RegExp(label, "i") }).length,
      ).toBeGreaterThan(0);
    }

    expect(await screen.findByTestId("db-not-configured-banner")).toBeInTheDocument();

    // Switch to Advertisement Manager and confirm public ads disabled notice
    fireEvent.click(screen.getAllByRole("button", { name: /Advertisement Manager/i })[0]!);
    expect(screen.getByTestId("ads-public-disabled-notice")).toBeInTheDocument();

    // Switch to Analytics and confirm honest empty state
    fireEvent.click(screen.getAllByRole("button", { name: /^Analytics$/i })[0]!);
    expect(screen.getByTestId("analytics-not-enabled-banner")).toBeInTheDocument();
  });

  it("shows confirmation dialog before disabling critical public features", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.includes("/api/admin/overview")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              databaseConfigured: true,
              stats: {
                totalTrains: 0,
                publishedTrains: 0,
                draftTrains: 0,
                activeFeatures: 9,
                disabledFeatures: 0,
                activeAnnouncements: 0,
                totalAnnouncements: 0,
                totalAds: 0,
                enabledAds: 0,
                draftAds: 0,
                scheduledAds: 0,
                activeAds: 0,
                inactiveAds: 0,
              },
              recentActivity: [],
              analytics: EMPTY_ANALYTICS_METRICS,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (target.includes("/api/admin/settings")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              settings: {
                ...DEFAULT_PUBLIC_SETTINGS,
                features: { ...DEFAULT_FEATURE_FLAGS },
                updatedBy: MOCK_USER.email,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ trains: [], advertisements: [], announcements: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    render(<AdminDashboard user={MOCK_USER} session={MOCK_SESSION} initialSection="controls" />);
    const toggle = await screen.findByRole("switch", { name: /3D Station Simulation/i });
    fireEvent.click(toggle);
    expect(
      screen.getByRole("alertdialog", { name: /Confirm disable 3D Station Simulation/i }),
    ).toBeInTheDocument();
  });

  it("falls back cleanly to 2D view when admin disables 3D simulation", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          configured: true,
          adsEnabled: false,
          settings: {
            ...DEFAULT_PUBLIC_SETTINGS,
            features: { ...DEFAULT_FEATURE_FLAGS, station3dEnabled: false, station2dEnabled: true },
          },
          trains: [],
          announcements: [],
          fetchedAt: new Date().toISOString(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    // Seed existing user preference to confirm it is never touched.
    window.localStorage.setItem("railkural.history.v1", JSON.stringify([{ id: "keep-me" }]));

    render(
      <PublicConfigProvider>
        <StationScene form={DEFAULT_FORM} />
      </PublicConfigProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("station-scene-2d-fallback")).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("railkural.history.v1")).toContain("keep-me");
    expect(window.localStorage.getItem(PUBLIC_CONFIG_CACHE_KEY)).toBeTruthy();
  });

  it("excludes /admin, /admin/*, and /api/* from the service worker cache", () => {
    const sw = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('url.pathname === "/admin" || url.pathname.startsWith("/admin/")');
    expect(sw).toContain('cacheControl.includes("no-store")');
  });
});
