import { SYMBOLS } from "./symbols";
import type { Quote } from "./types";
import { parseBiquoteLatest } from "./biquote";

export type LiveQuotesSnapshot = {
  source: "Biquote";
  connected: boolean;
  quotes: Partial<Record<string, Quote>>;
  unavailable: string[];
  error: string | null;
};

const CACHE_DURATION_MS = 1_000;
let cachedSnapshot: LiveQuotesSnapshot | null = null;
let cacheExpiresAt = 0;
let inFlight: Promise<LiveQuotesSnapshot> | null = null;

export function getLiveQuotesSnapshot(): Promise<LiveQuotesSnapshot> {
  if (cachedSnapshot && Date.now() < cacheExpiresAt) return Promise.resolve(cachedSnapshot);
  if (inFlight) return inFlight;

  inFlight = loadSnapshot();
  return inFlight
    .then((snapshot) => {
      cachedSnapshot = snapshot;
      cacheExpiresAt = Date.now() + CACHE_DURATION_MS;
      return snapshot;
    })
    .finally(() => {
      inFlight = null;
    });
}

async function loadSnapshot(): Promise<LiveQuotesSnapshot> {
  const url = new URL("https://biquote.io/api/latest");
  for (const { id } of SYMBOLS) url.searchParams.append("symbols", id);

  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Network request failed.";
    return unavailableSnapshot(`Biquote request failed: ${reason}`);
  }

  if (!response.ok) {
    return unavailableSnapshot(`Biquote returned HTTP ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return unavailableSnapshot("Biquote returned invalid JSON.");
  }

  const parsed = parseBiquoteLatest(payload);
  return {
    source: "Biquote",
    connected: Object.keys(parsed.quotes).length > 0,
    quotes: parsed.quotes,
    unavailable: parsed.unavailable,
    error: parsed.unavailable.length
      ? `No fresh Biquote quote for: ${parsed.unavailable.join(", ")}`
      : null,
  };
}

function unavailableSnapshot(error: string): LiveQuotesSnapshot {
  return {
    source: "Biquote",
    connected: false,
    quotes: {},
    unavailable: SYMBOLS.map(({ id }) => id),
    error,
  };
}
