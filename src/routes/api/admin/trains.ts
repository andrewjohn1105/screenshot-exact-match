import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/trains")({
  server: {
    handlers: withAllowedMethods({
      GET: async ({ request }) => {
        const { handleListAdminTrains } = await import("@/lib/railkural/admin-api.server");
        return handleListAdminTrains(request);
      },
      POST: async ({ request }) => {
        const { handleCreateAdminTrain } = await import("@/lib/railkural/admin-api.server");
        return handleCreateAdminTrain(request);
      },
    }),
  },
});
