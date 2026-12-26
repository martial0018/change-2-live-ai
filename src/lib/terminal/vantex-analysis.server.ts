import { z } from "zod";
import { getSymbol } from "./symbols";

const analysisSchema = z.object({
  direction: z.enum(["buy", "sell", "wait"]),
  confidence: z.enum(["low", "medium", "high"]),
  summary: z.string().max(180),
});

const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

export async function analyzeVantexSnapshot(input: {
  symbol: string;
  bid: number;
  ask: number;
  dayChangePercent?: number;
}) {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) throw new Error("Grok analysis is unavailable in this environment.");

  const spec = getSymbol(input.symbol);
  if (!spec || input.bid <= 0 || input.ask <= 0) {
    throw new Error("A valid live quote is required.");
  }

  const mid = (input.bid + input.ask) / 2;
  const change =
    typeof input.dayChangePercent === "number" && Number.isFinite(input.dayChangePercent)
      ? `${input.dayChangePercent.toFixed(3)}%`
      : "unknown";
  const prompt =
    `Analyze this market snapshot only. Symbol: ${input.symbol} (${spec.description}). ` +
    `Bid: ${input.bid}; ask: ${input.ask}; mid: ${mid}; daily change: ${change}. ` +
    `Return strict JSON with keys direction ("buy", "sell", or "wait"), confidence ("low", "medium", or "high"), ` +
    "and summary (one concise sentence under 180 characters). This is educational market analysis; do not claim certainty.";

  let response: Response;
  try {
    response = await fetch("https://api.x.ai/v1/chat/completions", {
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
              "You assess a single live market snapshot for a trading demo. Return only valid JSON.",
          },
          { role: "user", content: prompt },
        ],
        temperature: 0.2,
        max_tokens: 180,
      }),
    });
  } catch {
    throw new Error("Could not reach Grok analysis.");
  }

  if (!response.ok) throw new Error(`Grok analysis failed (${response.status}).`);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("Grok returned an unreadable result. Please try again.");
  }
  const parsedBody = responseSchema.safeParse(body);
  const raw = parsedBody.success ? parsedBody.data.choices?.[0]?.message?.content?.trim() : "";
  if (!raw) throw new Error("Grok returned an unreadable result. Please try again.");

  const jsonText = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let analysis: unknown;
  try {
    analysis = JSON.parse(jsonText);
  } catch {
    throw new Error("Grok returned an unreadable result. Please try again.");
  }
  const result = analysisSchema.safeParse(analysis);
  if (!result.success) throw new Error("Grok returned an unreadable result. Please try again.");
  return result.data;
}
