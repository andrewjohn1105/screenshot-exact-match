import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/tts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleTtsPostRequest } = await import("@/lib/railkural/sarvam.server");
        return handleTtsPostRequest(request);
      },
    },
  },
});
