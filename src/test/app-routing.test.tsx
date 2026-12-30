import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { Route as AboutRoute } from "@/routes/about";
import { Route as ContactRoute } from "@/routes/contact";
import { Route as DisclaimerRoute } from "@/routes/disclaimer";
import { Route as HistoryRoute } from "@/routes/history";
import { Route as IndexRoute } from "@/routes/index";
import { Route as PreferencesRoute } from "@/routes/preferences";
import { Route as QueueRoute } from "@/routes/queue";
import { Route as QuickPicksRoute } from "@/routes/quick-picks";
import { Route as RequestsRoute } from "@/routes/requests";
import { Route as TemplatesRoute } from "@/routes/templates";
import { Route as TrainFinderRoute } from "@/routes/train-finder";

const PAGE_ROUTES = [
  { path: "/", route: IndexRoute, expectedTitle: /Announcement Console · RailKural/ },
  { path: "/queue", route: QueueRoute, expectedTitle: /Announcement Queue · RailKural/ },
  {
    path: "/train-finder",
    route: TrainFinderRoute,
    expectedTitle: /Train Finder & Database · RailKural/,
  },
  { path: "/quick-picks", route: QuickPicksRoute, expectedTitle: /Quick Picks · RailKural/ },
  { path: "/history", route: HistoryRoute, expectedTitle: /Announcement History · RailKural/ },
  { path: "/templates", route: TemplatesRoute, expectedTitle: /Saved Templates · RailKural/ },
  { path: "/requests", route: RequestsRoute, expectedTitle: /Requests · RailKural/ },
  { path: "/preferences", route: PreferencesRoute, expectedTitle: /Preferences · RailKural/ },
  { path: "/about", route: AboutRoute, expectedTitle: /About · RailKural/ },
  { path: "/contact", route: ContactRoute, expectedTitle: /Contact Us · RailKural/ },
  { path: "/disclaimer", route: DisclaimerRoute, expectedTitle: /Disclaimer · RailKural/ },
] as const;

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches every application route and resolves unknown paths to notFound", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    for (const { path } of PAGE_ROUTES) {
      const matches = router.matchRoutes(path);
      const leaf = matches.at(-1);
      expect(leaf?.routeId).toBe(path);
      expect(leaf?.status).not.toBe("notFound");
    }

    expect(router.matchRoutes("/api/tts").at(-1)?.routeId).toBe("/api/tts");
    expect(router.matchRoutes("/api/auth/get-session").at(-1)?.routeId).toBe("/api/auth/$");
    expect(router.matchRoutes("/api/public/config").at(-1)?.routeId).toBe("/api/public/config");
    expect(router.matchRoutes("/api/admin/overview").at(-1)?.routeId).toBe("/api/admin/overview");
    expect(router.matchRoutes("/api/admin/trains").at(-1)?.routeId).toBe("/api/admin/trains");
    expect(router.matchRoutes("/api/admin/settings").at(-1)?.routeId).toBe("/api/admin/settings");
    expect(router.matchRoutes("/api/admin/ads").at(-1)?.routeId).toBe("/api/admin/ads");
    expect(router.matchRoutes("/api/admin/announcements").at(-1)?.routeId).toBe(
      "/api/admin/announcements",
    );
    expect(router.matchRoutes("/admin").at(-1)?.routeId).toBe("/admin/");
    expect(router.matchRoutes("/admin/login").at(-1)?.routeId).toBe("/admin/login");

    const unknownMatches = router.matchRoutes("/does-not-exist-404");
    expect(unknownMatches.at(-1)?.routeId).toBe(rootRouteId);
  });

  it("configures unique pageHead title and description metadata on all 11 page routes", () => {
    const seenTitles = new Set<string>();
    for (const { route, expectedTitle } of PAGE_ROUTES) {
      const headFn = route.options.head as
        (() => { meta?: Array<Record<string, string>> }) | undefined;
      expect(headFn).toBeTypeOf("function");
      const result = headFn!();
      const titleEntry = result.meta?.find((m) => "title" in m);
      const descEntry = result.meta?.find((m) => m["name"] === "description");
      expect(titleEntry?.["title"]).toMatch(expectedTitle);
      expect((descEntry?.["content"] ?? "").length).toBeGreaterThan(15);
      seenTitles.add(titleEntry?.["title"] ?? "");
    }
    expect(seenTitles.size).toBe(PAGE_ROUTES.length);
  });
});
