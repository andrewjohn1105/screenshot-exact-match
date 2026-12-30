import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/announcements")({
  server: {
    handlers: withAllowedMethods({
      GET: async ({ request }) => {
        const { handleListAdminAnnouncements } = await import("@/lib/railkural/admin-api.server");
        return handleListAdminAnnouncements(request);
      },
      POST: async ({ request }) => {
        const { handleCreateAdminAnnouncement } = await import("@/lib/railkural/admin-api.server");
        return handleCreateAdminAnnouncement(request);
      },
    }),
  },
});
