import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/announcements/$id")({
  server: {
    handlers: withAllowedMethods<{ request: Request; params: { id: string } }>({
      PATCH: async ({ request, params }) => {
        const { handleUpdateAdminAnnouncement } = await import("@/lib/railkural/admin-api.server");
        return handleUpdateAdminAnnouncement(request, params.id);
      },
      DELETE: async ({ request, params }) => {
        const { handleDeleteAdminAnnouncement } = await import("@/lib/railkural/admin-api.server");
        return handleDeleteAdminAnnouncement(request, params.id);
      },
    }),
  },
});
