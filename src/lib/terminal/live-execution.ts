import type { Quote } from "./types";

export type LiveQuoteStatus = {
  source: "simulated" | "Biquote" | "FBS MT5";
  connected: boolean;
  unavailable: string[];
  lastUpdate: number | null;
};

export const LIVE_QUOTE_MAX_AGE_MS = 15_000;

export function isFreshLiveQuote(
  symbol: string,
  quote: Quote | undefined,
  status: LiveQuoteStatus,
  now = Date.now(),
): boolean {
  return (
    status.source !== "simulated" &&
    status.connected &&
    !status.unavailable.includes(symbol) &&
    quote !== undefined &&
    quote.time > 0 &&
    Math.abs(now - quote.time) <= LIVE_QUOTE_MAX_AGE_MS &&
    status.lastUpdate !== null &&
    Math.abs(now - status.lastUpdate) <= LIVE_QUOTE_MAX_AGE_MS
  );
}
