import { createFileRoute } from "@tanstack/react-router";
import { getSymbol } from "@/lib/terminal/symbols";

type AnalysisRequest = {
  symbol: string;
  bid: number;
  ask: number;
  dayChangePercent?: number;
};

type GrokAnalysis = {
  direction: "buy" | "sell" | "wait";
  confidence: "low" | "medium" | "high";
  summary: string;
};

export const Route = createFileRoute("/api/vantex/analyze")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env.XAI_API_KEY;
        if (!apiKey) {
          return Response.json(
            { ok: false, error: "Grok analysis is unavailable in this environment." },
            { status: 503 },
          );
        }

        let input: AnalysisRequest;
        try {
          input = (await request.json()) as AnalysisRequest;
        } catch {
          return Response.json({ ok: false, error: "Invalid analysis request." }, { status: 400 });
        }

        if (
          !getSymbol(input.symbol) ||
          !Number.isFinite(input.bid) ||
          !Number.isFinite(input.ask) ||
          input.bid <= 0 ||
          input.ask <= 0
        ) {
          return Response.json({ ok: false, error: "A valid live quote is required." }, { status: 400 });
        }

        const spec = getSymbol(input.symbol)!;
        const mid = (input.bid + input.ask) / 2;
        const change =
          typeof input.dayChangePercent === "number" && Number.isFinite(input.dayChangePercent)
            ? input.dayChangePercent
            : null;
        const prompt =
          `Analyze this paper-trading snapshot only. Symbol: ${input.symbol} (${spec.description}). ` +
          `Bid: ${input.bid}; ask: ${input.ask}; mid: ${mid}; daily change: ${change === null ? "unknown" : `${change.toFixed(3)}%`}. ` +
          `Return strict JSON with keys direction ("buy", "sell", or "wait"), confidence ("low", "medium", or "high"), ` +
          `and summary (one concise sentence under 180 characters). This is educational paper trading; do not claim certainty.`;

        try {
          const response = await fetch("https://api.x.ai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model: "grok-4.5",
              messages: [
                {
                  role: "system",
                  content:
                    "You assess a single live market snapshot for a paper-trading demo. Return only valid JSON.",
                },
                { role: "user", content: prompt },
              ],
              temperature: 0.2,
              max_tokens: 180,
            }),
          });

          if (!response.ok) {
            return Response.json(
              { ok: false, error: `Grok analysis failed (${response.status}).` },
              { status: 502 },
            );
          }

          const body = (await response.json()) as {
            choices?: { message?: { content?: string } }[];
          };
          const raw = body.choices?.[0]?.message?.content?.trim() ?? "";
          const jsonText = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
          const parsed = JSON.parse(jsonText) as Partial<GrokAnalysis>;
          if (
            (parsed.direction !== "buy" && parsed.direction !== "sell" && parsed.direction !== "wait") ||
            (parsed.confidence !== "low" &&
              parsed.confidence !== "medium" &&
              parsed.confidence !== "high") ||
            typeof parsed.summary !== "string"
          ) {
            throw new Error("Unexpected analysis shape");
          }

          return Response.json({
            ok: true,
            analysis: {
              direction: parsed.direction,
              confidence: parsed.confidence,
              summary: parsed.summary.slice(0, 180),
            } satisfies GrokAnalysis,
          });
        } catch {
          return Response.json(
            { ok: false, error: "Grok returned an unreadable result. Please try again." },
            { status: 502 },
          );
        }
      },
    },
  },
});
