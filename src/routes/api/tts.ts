import { createFileRoute } from "@tanstack/react-router";

import { isClientAbortError } from "@/lib/error-capture";
import { withAllowedMethods } from "@/lib/railkural/request-security";

export const Route = createFileRoute("/api/tts")({
  server: {
    handlers: withAllowedMethods({
      POST: async ({ request }) => {
        if (request.signal?.aborted) {
          return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
        }
        try {
          const { handleTtsPostRequest } = await import("@/lib/railkural/sarvam.server");
          return await handleTtsPostRequest(request);
        } catch (error) {
          if (request.signal?.aborted || isClientAbortError(error)) {
            return new Response(null, { status: 499, headers: { "Cache-Control": "no-store" } });
          }
          return Response.json(
            {
              error: "Speech synthesis service is unavailable right now.",
              code: "TTS_INTERNAL_ERROR",
            },
            { status: 500, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    }),
  },
});
