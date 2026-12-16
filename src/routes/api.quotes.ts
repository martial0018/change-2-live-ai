import { createFileRoute } from "@tanstack/react-router";
import { getLiveQuotesSnapshot } from "@/lib/terminal/live-quotes.server";

export const Route = createFileRoute("/api/quotes")({
  server: {
    handlers: {
      GET: async () => {
        const snapshot = await getLiveQuotesSnapshot();
        return Response.json(snapshot, {
          status: snapshot.connected ? 200 : 503,
          headers: { "Cache-Control": "no-store" },
        });
      },
    },
  },
});
