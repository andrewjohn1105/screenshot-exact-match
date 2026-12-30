import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/overview")({
  server: {
    handlers: withAllowedMethods({
      GET: async ({ request }) => {
        const { handleGetAdminOverview } = await import("@/lib/railkural/admin-api.server");
        return handleGetAdminOverview(request);
      },
    }),
  },
});
