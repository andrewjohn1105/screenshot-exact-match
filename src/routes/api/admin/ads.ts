import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/ads")({
  server: {
    handlers: withAllowedMethods({
      GET: async ({ request }) => {
        const { handleListAdminAds } = await import("@/lib/railkural/admin-api.server");
        return handleListAdminAds(request);
      },
      POST: async ({ request }) => {
        const { handleCreateAdminAd } = await import("@/lib/railkural/admin-api.server");
        return handleCreateAdminAd(request);
      },
    }),
  },
});
