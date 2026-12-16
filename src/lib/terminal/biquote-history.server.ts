import type { Bar, Timeframe } from "./types";
import { BIQUOTE_HISTORY_INTERVALS, parseBiquoteHistory } from "./biquote-history";

const CACHE_DURATION_MS = 60_000;
const HISTORY_LIMIT = 1_000;
const historyCache = new Map<string, { expiresAt: number; bars: Bar[] }>();
const inFlight = new Map<string, Promise<Bar[]>>();

export async function getBiquoteHistory(symbol: string, timeframe: Timeframe): Promise<Bar[]> {
  const cacheKey = `${symbol}|${timeframe}`;
  const cached = historyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cloneBars(cached.bars);

  const existingRequest = inFlight.get(cacheKey);
  if (existingRequest) return existingRequest.then(cloneBars);

  const request = fetchHistory(symbol, timeframe);
  inFlight.set(cacheKey, request);
  try {
    const bars = await request;
    historyCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_DURATION_MS,
      bars,
    });
    return cloneBars(bars);
  } finally {
    inFlight.delete(cacheKey);
  }
}

async function fetchHistory(symbol: string, timeframe: Timeframe): Promise<Bar[]> {
  const interval = BIQUOTE_HISTORY_INTERVALS[timeframe];
  const url = new URL(`https://biquote.io/api/${encodeURIComponent(symbol)}/ohlc`);
  url.searchParams.set("interval", interval);
  url.searchParams.set("limit", String(HISTORY_LIMIT));

  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error("Biquote history request timed out.");
    }
    const reason = error instanceof Error ? error.message : "Network request failed.";
    throw new Error(`Biquote history request failed: ${reason}`);
  }
  if (!response.ok) {
    throw new Error(`Biquote history request failed (${response.status}).`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Biquote returned invalid historical-data JSON.");
  }
  return parseBiquoteHistory(payload, symbol, timeframe);
}

function cloneBars(bars: Bar[]): Bar[] {
  return bars.map((bar) => ({ ...bar }));
}
