import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/settings")({
  server: {
    handlers: withAllowedMethods({
      GET: async ({ request }) => {
        const { handleGetAdminSettings } = await import("@/lib/railkural/admin-api.server");
        return handleGetAdminSettings(request);
      },
      PUT: async ({ request }) => {
        const { handleUpdateAdminSettings } = await import("@/lib/railkural/admin-api.server");
        return handleUpdateAdminSettings(request);
      },
    }),
  },
});
