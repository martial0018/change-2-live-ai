import assert from "node:assert/strict";
import test from "node:test";
import type { Position } from "./types.ts";
import { simulatedPriceSeeds } from "./price-seed.ts";

function position(symbol: string, openPrice: number, volume: number): Position {
  return {
    ticket: 1,
    symbol,
    side: "buy",
    volume,
    openPrice,
    sl: null,
    tp: null,
    openTime: 1,
    comment: "",
  };
}

test("seeds simulated prices from the volume-weighted open prices", () => {
  const seeds = simulatedPriceSeeds([
    position("XAUUSD", 3700, 0.1),
    position("XAUUSD", 3800, 0.2),
    position("EURUSD", 1.08, 0.01),
  ]);

  assert.ok(Math.abs((seeds.get("XAUUSD") ?? 0) - (3700 * 0.1 + 3800 * 0.2) / 0.3) < 1e-10);
  assert.equal(seeds.get("EURUSD"), 1.08);
});

test("ignores invalid and unsupported persisted positions", () => {
  const seeds = simulatedPriceSeeds([
    position("XAUUSD", Number.NaN, 0.1),
    position("UNKNOWN", 3700, 0.1),
    position("EURUSD", 1.08, 0),
  ]);

  assert.equal(seeds.size, 0);
});
