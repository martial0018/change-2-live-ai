import { SYMBOLS } from "./symbols.ts";
import type { Quote } from "./types";

const MAX_QUOTE_AGE_SECONDS = 5 * 60;
const MAX_FUTURE_SKEW_MS = 60_000;

export type ParsedBiquoteQuotes = {
  quotes: Partial<Record<string, Quote>>;
  unavailable: string[];
};

export type ParsedBiquoteTick = { symbol: string; quote: Quote };

export function parseBiquoteLatest(value: unknown, now = Date.now()): ParsedBiquoteQuotes {
  const quotes: Partial<Record<string, Quote>> = {};
  if (isRecord(value)) {
    for (const { id } of SYMBOLS) {
      const tick = value[id];
      if (!isRecord(tick) || tick.symbol !== id) continue;
      const quote = parseTickQuote(tick, now, true);
      if (quote) quotes[id] = quote;
    }
  }

  return {
    quotes,
    unavailable: SYMBOLS.filter(({ id }) => !quotes[id]).map(({ id }) => id),
  };
}

export function parseBiquoteStreamTick(value: unknown, now = Date.now()): ParsedBiquoteTick | null {
  if (!isRecord(value) || typeof value.symbol !== "string") return null;
  if (!SYMBOLS.some(({ id }) => id === value.symbol)) return null;
  const quote = parseTickQuote(value, now, false);
  return quote ? { symbol: value.symbol, quote } : null;
}

function parseTickQuote(
  tick: Record<string, unknown>,
  now: number,
  requireRestMetadata: boolean,
): Quote | null {
  const timestamp = tick.timestamp;
  const time =
    typeof timestamp === "string"
      ? Date.parse(timestamp)
      : typeof timestamp === "number" && Number.isFinite(timestamp)
        ? timestamp < 1_000_000_000_000
          ? timestamp * 1000
          : timestamp
        : Number.NaN;
  const age = tick.quoteAgeSeconds;
  const bid = tick.bid;
  const ask = tick.ask;
  const dayChangePercent = tick.dayDiffPercent;
  const high = tick.high;
  const low = tick.low;
  if (
    (requireRestMetadata &&
      (tick.stale !== false ||
        tick.marketState !== "open" ||
        typeof age !== "number" ||
        !Number.isFinite(age))) ||
    tick.stale === true ||
    (tick.marketState !== undefined && tick.marketState !== "open") ||
    (age !== undefined &&
      (typeof age !== "number" ||
        !Number.isFinite(age) ||
        age < 0 ||
        age > MAX_QUOTE_AGE_SECONDS)) ||
    !Number.isFinite(time) ||
    time <= 0 ||
    time > now + MAX_FUTURE_SKEW_MS ||
    now - time > MAX_QUOTE_AGE_SECONDS * 1000 ||
    typeof bid !== "number" ||
    !Number.isFinite(bid) ||
    bid <= 0 ||
    typeof ask !== "number" ||
    !Number.isFinite(ask) ||
    ask < bid
  ) {
    return null;
  }

  return {
    bid,
    ask,
    time,
    ...(typeof dayChangePercent === "number" &&
    Number.isFinite(dayChangePercent) &&
    dayChangePercent > -100
      ? { dayChangePercent }
      : {}),
    ...(typeof high === "number" &&
    Number.isFinite(high) &&
    typeof low === "number" &&
    Number.isFinite(low) &&
    high >= ask &&
    low <= bid &&
    low > 0
      ? { high, low }
      : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
