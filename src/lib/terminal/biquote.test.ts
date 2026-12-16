import assert from "node:assert/strict";
import test from "node:test";
import { SYMBOLS } from "./symbols.ts";
import { parseBiquoteLatest } from "./biquote.ts";

const now = Date.parse("2026-12-14T12:15:00Z");

function tick(symbol: string, values: Record<string, unknown> = {}) {
  return {
    symbol,
    bid: 1.07533,
    ask: 1.07538,
    timestamp: new Date(now - 1000).toISOString(),
    quoteAgeSeconds: 1,
    marketState: "open",
    stale: false,
    ...values,
  };
}

test("maps fresh Biquote bid/ask quotes and timestamps", () => {
  const result = parseBiquoteLatest(
    {
      EURUSD: tick("EURUSD"),
      XAUUSD: tick("XAUUSD", {
        bid: 3696.239,
        ask: 3696.379,
        dayDiffPercent: -0.9107,
        high: 3712.5,
        low: 3682.1,
      }),
    },
    now,
  );

  assert.deepEqual(result.quotes, {
    EURUSD: { bid: 1.07533, ask: 1.07538, time: now - 1000 },
    XAUUSD: {
      bid: 3696.239,
      ask: 3696.379,
      time: now - 1000,
      dayChangePercent: -0.9107,
      high: 3712.5,
      low: 3682.1,
    },
  });
  assert.deepEqual(
    result.unavailable,
    SYMBOLS.filter(({ id }) => !["EURUSD", "XAUUSD"].includes(id)).map(({ id }) => id),
  );
});

test("rejects stale, closed, malformed, crossed, and unsupported quotes", () => {
  const result = parseBiquoteLatest(
    {
      EURUSD: tick("EURUSD", { stale: true }),
      GBPUSD: tick("GBPUSD", { marketState: "closed" }),
      USDJPY: tick("USDJPY", { quoteAgeSeconds: 301 }),
      USDCHF: tick("USDCHF", { bid: 0.9, ask: 0.8 }),
      AUDUSD: tick("AUDUSD", { timestamp: "not-a-date" }),
      BTCUSD: tick("BTCUSD", { bid: 46758.97, ask: 46763.45 }),
      UNKNOWN: tick("UNKNOWN"),
    },
    now,
  );

  assert.deepEqual(result.quotes, {
    BTCUSD: { bid: 46758.97, ask: 46763.45, time: now - 1000 },
  });
  assert.equal(result.unavailable.includes("BTCUSD"), false);
  assert.equal(result.unavailable.includes("UNKNOWN"), false);
  assert.equal(result.unavailable.includes("EURUSD"), true);
});
