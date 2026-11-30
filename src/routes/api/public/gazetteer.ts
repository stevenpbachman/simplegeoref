import { createFileRoute } from "@tanstack/react-router";
import { CORS_HEADERS } from "@/lib/georef-api";

export const Route = createFileRoute("/api/public/gazetteer")({
  server: { handlers: {
    OPTIONS: () => new Response(null, { status: 204, headers: CORS_HEADERS }),
    GET: async ({ request }) => { const { handleGeoref } = await import("@/lib/georef-api.server"); return handleGeoref(request, true); },
  } },
});