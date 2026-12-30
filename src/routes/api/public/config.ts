import { createFileRoute } from "@tanstack/react-router";

import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/public/config")({
  server: {
    handlers: withAllowedMethods({
      GET: async ({ request }) => {
        const { handleGetPublicConfig } = await import("@/lib/railkural/admin-api.server");
        return handleGetPublicConfig(request);
      },
    }),
  },
});
