import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminDashboard } from "@/components/railkural/admin/AdminDashboard";
import { AdminTrainsSection } from "@/components/railkural/admin/AdminTrainsSection";
import { StationScene } from "@/components/railkural/StationScene";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  EMPTY_ANALYTICS_METRICS,
  type ManagedTrainRecord,
} from "@/lib/railkural/admin-types";
import { PUBLIC_CONFIG_CACHE_KEY, PublicConfigProvider } from "@/lib/railkural/public-config";
import { DEFAULT_FORM } from "@/lib/railkural/sample-data";

const mockNavigate = vi.hoisted(() => vi.fn());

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
  useNavigate: () => mockNavigate,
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

  it("ignores an older dashboard refresh that resolves after a newer refresh", async () => {
    let resolveFirstOverview!: (response: Response) => void;
    let overviewCalls = 0;
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes("/api/admin/overview")) {
        overviewCalls += 1;
        if (overviewCalls === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirstOverview = resolve;
          });
        }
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

    render(
      <StrictMode>
        <AdminDashboard user={MOCK_USER} session={MOCK_SESSION} />
      </StrictMode>,
    );

    expect(await screen.findByTestId("db-not-configured-banner")).toBeInTheDocument();
    expect(overviewCalls).toBe(2);

    resolveFirstOverview(
      new Response(
        JSON.stringify({
          databaseConfigured: true,
          stats: {
            totalTrains: 1,
            publishedTrains: 1,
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

    await waitFor(() => {
      expect(screen.getByTestId("db-not-configured-banner")).toBeInTheDocument();
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps successful admin sections available when another data endpoint fails", async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      const target = String(url);
      if (target.includes("/api/admin/overview")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              databaseConfigured: true,
              stats: {
                totalTrains: 1,
                publishedTrains: 1,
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
      if (target.includes("/api/admin/trains")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              trains: [
                {
                  id: "11111111-1111-4111-8111-111111111111",
                  number: "12637",
                  name: "Pandian Express",
                  origin: "Chennai",
                  destination: "Madurai",
                  via: [],
                  departs: "20:10",
                  arrives: "05:00",
                  platform: 2,
                  coaches: ["S1"],
                  status: "published",
                  createdAt: "2026-12-01T00:00:00.000Z",
                  updatedAt: "2026-12-01T00:00:00.000Z",
                },
              ],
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
                version: 1,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (target.includes("/api/admin/ads")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: "Advertisement service temporarily unavailable.",
              code: "DATABASE_ERROR",
            }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (target.includes("/api/admin/announcements")) {
        return Promise.resolve(
          new Response(JSON.stringify({ announcements: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      return Promise.resolve(new Response("{}", { status: 404 }));
    });

    render(<AdminDashboard user={MOCK_USER} session={MOCK_SESSION} initialSection="trains" />);

    expect(await screen.findByTestId("admin-train-12637")).toBeInTheDocument();
    expect(
      await screen.findByText("Advertisement service temporarily unavailable."),
    ).toBeInTheDocument();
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
                version: 1,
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

describe("AdminTrainsSection Edit flow", () => {
  const originalFetch = globalThis.fetch;

  const SAMPLE_MANAGED_TRAINS: ManagedTrainRecord[] = [
    {
      id: "11111111-1111-4111-8111-111111111111",
      number: "12637",
      name: "Pandian Express",
      origin: "Chennai",
      destination: "Madurai",
      via: ["Villupuram", "Vriddhachalam", "Tiruchirappalli", "Dindigul"],
      departs: "--:--",
      arrives: "--:--",
      platform: null,
      coaches: [],
      status: "published",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      number: "12673",
      name: "Cheran Express",
      origin: "Chennai",
      destination: "Coimbatore",
      via: ["Arakkonam", "Katpadi", "Salem", "Erode"],
      departs: "22:00",
      arrives: "06:00",
      platform: 4,
      coaches: ["S1", "S2", "B1"],
      status: "published",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ];

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("opens the Edit dialog populated with the selected train and closes cleanly on Cancel without calling API", () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    render(
      <AdminTrainsSection
        trains={SAMPLE_MANAGED_TRAINS}
        databaseConfigured={true}
        isOffline={false}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit train 12673" }));

    const dialog = screen.getByRole("dialog", { name: "Edit Managed Train" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Train number/i)).toHaveValue("12673");
    expect(within(dialog).getByLabelText(/Train name/i)).toHaveValue("Cheran Express");
    expect(within(dialog).getByLabelText(/Origin station/i)).toHaveValue("Chennai");
    expect(within(dialog).getByLabelText(/Destination station/i)).toHaveValue("Coimbatore");
    expect(within(dialog).getByLabelText(/Departure/i)).toHaveValue("22:00");
    expect(within(dialog).getByLabelText(/Arrival/i)).toHaveValue("06:00");
    expect(within(dialog).getByLabelText(/Platform/i)).toHaveValue(4);
    expect(within(dialog).getByLabelText(/Coaches/i)).toHaveValue("S1, S2, B1");
    expect(within(dialog).getByLabelText(/Status/i)).toHaveValue("published");
    expect(within(dialog).getByText("Arakkonam")).toBeInTheDocument();
    expect(within(dialog).getByText("Erode")).toBeInTheDocument();

    // Mutate name in form, then cancel — must discard without saving.
    fireEvent.change(within(dialog).getByLabelText(/Train name/i), {
      target: { value: "Unsaved Name" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog", { name: "Edit Managed Train" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByText("Cheran Express")).toBeInTheDocument();
  });

  it("validates edits inline and updates only the selected train via PATCH /api/admin/trains/:id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          train: {
            ...SAMPLE_MANAGED_TRAINS[0],
            name: "Pandian Superfast Express",
            departs: "21:40",
            arrives: "06:10",
            platform: 5,
            coaches: ["S1", "B1"],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    globalThis.fetch = fetchMock;
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    render(
      <AdminTrainsSection
        trains={SAMPLE_MANAGED_TRAINS}
        databaseConfigured={true}
        isOffline={false}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit train 12637" }));
    const dialog = screen.getByRole("dialog", { name: "Edit Managed Train" });

    // Confirm unset "--:--" and null platform load as blank inputs.
    expect(within(dialog).getByLabelText(/Departure/i)).toHaveValue("");
    expect(within(dialog).getByLabelText(/Arrival/i)).toHaveValue("");
    expect(within(dialog).getByLabelText(/Platform/i)).toHaveValue(null);

    // Invalid departure time blocks save and shows inline error.
    fireEvent.change(within(dialog).getByLabelText(/Departure/i), {
      target: { value: "99:99" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Train Changes" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(/HH:MM/i);
    expect(fetchMock).not.toHaveBeenCalled();

    // Provide valid edits and submit.
    fireEvent.change(within(dialog).getByLabelText(/Train name/i), {
      target: { value: "Pandian Superfast Express" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Departure/i), {
      target: { value: "21:40" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Arrival/i), {
      target: { value: "06:10" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Platform/i), {
      target: { value: "5" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Coaches/i), {
      target: { value: "S1, B1" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Train Changes" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/admin/trains/${SAMPLE_MANAGED_TRAINS[0]!.id}`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({
      number: "12637",
      name: "Pandian Superfast Express",
      origin: "Chennai",
      destination: "Madurai",
      via: ["Villupuram", "Vriddhachalam", "Tiruchirappalli", "Dindigul"],
      departs: "21:40",
      arrives: "06:10",
      platform: 5,
      coaches: ["S1", "B1"],
      status: "published",
    });

    await waitFor(() => {
      expect(onRefresh).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole("dialog", { name: "Edit Managed Train" })).not.toBeInTheDocument();
  });

  it("switches cleanly when editing one train after cancelling another and handles missing array fields safely", () => {
    const malformed = {
      ...SAMPLE_MANAGED_TRAINS[0]!,
      via: undefined as unknown as string[],
      coaches: undefined as unknown as string[],
    };
    render(
      <AdminTrainsSection
        trains={[malformed, SAMPLE_MANAGED_TRAINS[1]!]}
        databaseConfigured={true}
        isOffline={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit train 12637" }));
    const firstDialog = screen.getByRole("dialog", { name: "Edit Managed Train" });
    expect(within(firstDialog).getByLabelText(/Train number/i)).toHaveValue("12637");
    expect(
      within(firstDialog).getByText("No intermediate stations added yet."),
    ).toBeInTheDocument();
    fireEvent.click(within(firstDialog).getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "Edit train 12673" }));
    const secondDialog = screen.getByRole("dialog", { name: "Edit Managed Train" });
    expect(within(secondDialog).getByLabelText(/Train number/i)).toHaveValue("12673");
    expect(within(secondDialog).getByLabelText(/Train name/i)).toHaveValue("Cheran Express");
  });
});
