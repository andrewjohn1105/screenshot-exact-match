import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/admin/trains/$id")({
  server: {
    handlers: withAllowedMethods<{ request: Request; params: { id: string } }>({
      PATCH: async ({ request, params }) => {
        const { handleUpdateAdminTrain } = await import("@/lib/railkural/admin-api.server");
        return handleUpdateAdminTrain(request, params.id);
      },
      DELETE: async ({ request, params }) => {
        const { handleDeleteAdminTrain } = await import("@/lib/railkural/admin-api.server");
        return handleDeleteAdminTrain(request, params.id);
      },
    }),
  },
});
