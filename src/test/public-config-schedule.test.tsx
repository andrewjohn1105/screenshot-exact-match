import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchPublicConfig } from "@/lib/railkural/admin-client";
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PUBLIC_SETTINGS,
  type PublicConfigResponse,
} from "@/lib/railkural/admin-types";
import { PublicConfigProvider, useOptionalPublicConfig } from "@/lib/railkural/public-config";

vi.mock("@/lib/railkural/admin-client", () => ({
  fetchPublicConfig: vi.fn(),
}));

function NoticeProbe() {
  const config = useOptionalPublicConfig();
  const noticeIds = config?.announcements.map((notice) => notice.id).join(",") ?? "";
  return <div data-testid="active-notices">{noticeIds}</div>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
  vi.clearAllMocks();
});

describe("PublicConfigProvider scheduled notices", () => {
  it("makes future notices visible and expires them while the page stays open", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-12-31T12:00:00.000Z");
    vi.setSystemTime(now);

    const response: PublicConfigResponse = {
      configured: true,
      adsEnabled: false,
      settings: {
        ...DEFAULT_PUBLIC_SETTINGS,
        features: { ...DEFAULT_FEATURE_FLAGS, pwaOfflineEnabled: false },
      },
      trains: [],
      announcements: [
        {
          id: "scheduled-notice",
          title: "Scheduled service update",
          content: "A service update is now active.",
          noticeType: "service_update",
          startsAt: new Date(now.getTime() + 15_000).toISOString(),
          endsAt: new Date(now.getTime() + 45_000).toISOString(),
          dismissible: true,
        },
      ],
      fetchedAt: now.toISOString(),
    };
    vi.mocked(fetchPublicConfig).mockResolvedValue(response);

    await act(async () => {
      render(
        <PublicConfigProvider>
          <NoticeProbe />
        </PublicConfigProvider>,
      );
    });
    expect(screen.getByTestId("active-notices").textContent).toBe("");

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByTestId("active-notices").textContent).toBe("scheduled-notice");

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByTestId("active-notices").textContent).toBe("");
  });
});
