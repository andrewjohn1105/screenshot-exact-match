import { createFileRoute } from "@tanstack/react-router";

import { isClientAbortError } from "@/lib/error-capture";

async function dispatchAuthRequest(request: Request): Promise<Response> {
  if (request.signal?.aborted) {
    return new Response(null, {
      status: 499,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        Pragma: "no-cache",
      },
    });
  }
  try {
    const { handleAuthProxyRequest } = await import("@/lib/railkural/auth.server");
    return await handleAuthProxyRequest(request);
  } catch (error) {
    if (request.signal?.aborted || isClientAbortError(error)) {
      return new Response(null, {
        status: 499,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
          Pragma: "no-cache",
        },
      });
    }
    return Response.json(
      {
        error: "Authentication service is unavailable right now.",
        code: "AUTH_INTERNAL_ERROR",
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, private",
          Pragma: "no-cache",
          Expires: "0",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => dispatchAuthRequest(request),
      POST: ({ request }) => dispatchAuthRequest(request),
      PUT: ({ request }) => dispatchAuthRequest(request),
      PATCH: ({ request }) => dispatchAuthRequest(request),
      DELETE: ({ request }) => dispatchAuthRequest(request),
      OPTIONS: ({ request }) => dispatchAuthRequest(request),
      HEAD: ({ request }) => dispatchAuthRequest(request),
    },
  },
});
