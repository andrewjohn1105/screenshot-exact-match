import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/ads/$id")({
  server: {
    handlers: withAllowedMethods<{ request: Request; params: { id: string } }>({
      PATCH: async ({ request, params }) => {
        const { handleUpdateAdminAd } = await import("@/lib/railkural/admin-api.server");
        return handleUpdateAdminAd(request, params.id);
      },
      DELETE: async ({ request, params }) => {
        const { handleDeleteAdminAd } = await import("@/lib/railkural/admin-api.server");
        return handleDeleteAdminAd(request, params.id);
      },
    }),
  },
});
