import assert from "node:assert/strict";
import test from "node:test";
import { getSymbol, pipSizeOf } from "./symbols.ts";
import {
  interpolatePips,
  randomClosePips,
  randomMarketMovePips,
  randomTradeSide,
  randomWalkPips,
  profitTargetPipsFor,
  SIMULATED_WIN_PROBABILITY,
  simulatedPriceFromPips,
  simulatedProfitOf,
} from "./simulated-execution.ts";
import type { Position } from "./types.ts";

function position(overrides: Partial<Position> = {}): Position {
  return {
    ticket: 1,
    symbol: "EURUSD",
    side: "buy",
    volume: 0.01,
    openPrice: 1.08,
    sl: 1.07622,
    tp: 1.08756,
    openTime: 1,
    comment: "Vantex AI bot",
    ...overrides,
  };
}

test("short simulated closes scale pip movement to elapsed market volatility", () => {
  const trade = position();
  const spec = getSymbol(trade.symbol)!;

  const oneSecond = randomClosePips(trade, spec, 1_000, () => 0.5);
  const fourSeconds = randomClosePips(trade, spec, 4_000, () => 0.5);
  const eightSeconds = randomClosePips(trade, spec, 8_000, () => 0.5);

  assert.equal(oneSecond, 0.1);
  assert.equal(fourSeconds, 0.2);
  assert.equal(eightSeconds, 0.3);
  assert.equal(randomClosePips(trade, spec, 8_000, () => 0.95), -0.3);
  assert.equal(randomClosePips(trade, spec, 0, () => 1), 0);
  assert.throws(() => randomClosePips(trade, spec, -1), /duration/);

  const gold = getSymbol("XAUUSD")!;
  const goldTrade = position({
    symbol: "XAUUSD",
    openPrice: gold.basePrice,
    sl: gold.basePrice - 1,
    tp: gold.basePrice + 1,
  });
  assert.equal(randomClosePips(goldTrade, gold, 8_000, () => 0.899999), 59.1);

  const wideStops = position({ sl: 1, tp: 2 });
  assert.equal(randomClosePips(wideStops, spec, 3_600_000, () => 1), -5);
});

test("random simulated closes reach the requested win probability", () => {
  const trade = position();
  const spec = getSymbol(trade.symbol)!;
  let wins = 0;
  const samples = 1_000;

  for (let index = 0; index < samples; index += 1) {
    const draw = index / samples;
    if (randomClosePips(trade, spec, 8_000, () => draw) > 0) wins += 1;
  }

  assert.equal(wins / samples, SIMULATED_WIN_PROBABILITY);
});

test("gold random walk can swing between losing and profitable pips", () => {
  const gold = getSymbol("XAUUSD")!;
  const goldTrade = position({
    symbol: "XAUUSD",
    openPrice: gold.basePrice,
    sl: gold.basePrice - 1,
    tp: gold.basePrice + 1,
  });

  const profitablePips = randomWalkPips(goldTrade, gold, -5, 500, () => 1);
  const losingPips = randomWalkPips(goldTrade, gold, profitablePips, 500, () => 0);

  assert.ok(profitablePips > 0);
  assert.ok(losingPips < 0);
});

test("shared synthetic market moves are random but generated once for each price step", () => {
  const eurUsd = getSymbol("EURUSD")!;

  assert.equal(randomMarketMovePips(1.08, eurUsd, 500, () => 0.5), 0);
  assert.equal(randomMarketMovePips(1.08, eurUsd, 500, () => 1), 0.1);
  assert.equal(randomMarketMovePips(1.08, eurUsd, 500, () => 0), -0.1);
  assert.equal(randomMarketMovePips(1.08, eurUsd, 0, () => 1), 0);
  assert.throws(() => randomMarketMovePips(0, eurUsd, 500), /price/);
});

test("shared market drift follows the selected cycle outcome", () => {
  const eurUsd = getSymbol("EURUSD")!;

  assert.ok(randomMarketMovePips(1.08, eurUsd, 5_000, () => 0.5, 1) > 0);
  assert.ok(randomMarketMovePips(1.08, eurUsd, 5_000, () => 0.5, -1) < 0);
});

test("gold trade direction follows independent random outcomes", () => {
  assert.equal(randomTradeSide(() => 0), "buy");
  assert.equal(randomTradeSide(() => 0.99), "sell");
});

test("only BTC uses the 3000-pip simulated profit target", () => {
  assert.equal(profitTargetPipsFor(getSymbol("BTCUSD")!), 3_000);
  assert.equal(profitTargetPipsFor(getSymbol("XAUUSD")!), 300);
  assert.equal(profitTargetPipsFor(getSymbol("EURUSD")!), 300);
});

test("simulated price moves follow trade side and instrument pip size", () => {
  const eurUsd = getSymbol("EURUSD")!;
  const usdJpy = getSymbol("USDJPY")!;

  assert.equal(pipSizeOf(eurUsd), 0.0001);
  assert.equal(pipSizeOf(usdJpy), 0.01);
  assert.equal(simulatedPriceFromPips(position(), eurUsd, 10), 1.081);
  assert.equal(simulatedPriceFromPips(position(), eurUsd, -10), 1.079);
  assert.equal(
    simulatedPriceFromPips(
      position({ symbol: "EURUSD", side: "sell", openPrice: 1.08 }),
      eurUsd,
      10,
    ),
    1.079,
  );
});

test("simulated pips interpolate gradually and clamp progress", () => {
  assert.equal(interpolatePips(40, 0.5), 20);
  assert.equal(interpolatePips(-40, 0.5), -20);
  assert.equal(interpolatePips(40, 2), 40);
  assert.equal(interpolatePips(40, -1), 0);
});

test("Vantex positions use their stored synthetic profit mark", () => {
  assert.equal(simulatedProfitOf(position({ simulatedPips: 10, simulatedProfit: 12.34 })), 12.34);
  assert.equal(
    simulatedProfitOf(position({ comment: "Manual", simulatedProfit: 12.34 })),
    undefined,
  );
  assert.equal(simulatedProfitOf(position({ simulatedProfit: Number.NaN })), undefined);
});
