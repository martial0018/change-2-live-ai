import { createFileRoute } from "@tanstack/react-router";
import { SYMBOLS } from "@/lib/terminal/symbols";
import { getBiquoteHistory } from "@/lib/terminal/biquote-history.server";
import { TIMEFRAMES, type Timeframe } from "@/lib/terminal/types";

export const Route = createFileRoute("/api/history")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const symbol = url.searchParams.get("symbol") ?? "";
        const timeframe = url.searchParams.get("timeframe");
        if (!SYMBOLS.some((item) => item.id === symbol)) {
          return Response.json({ error: "Unknown symbol." }, { status: 400 });
        }
        if (!isTimeframe(timeframe)) {
          return Response.json({ error: "Unsupported timeframe." }, { status: 400 });
        }

        try {
          const bars = await getBiquoteHistory(symbol, timeframe);
          return Response.json(
            { source: "Biquote", symbol, timeframe, bars },
            { headers: { "Cache-Control": "private, max-age=60" } },
          );
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Unable to load historical market data.";
          return Response.json({ error: message }, { status: 503 });
        }
      },
    },
  },
});

function isTimeframe(value: string | null): value is Timeframe {
  return value !== null && TIMEFRAMES.some((timeframe) => timeframe === value);
}
