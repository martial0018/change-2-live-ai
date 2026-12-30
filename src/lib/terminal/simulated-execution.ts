import { roundPx } from "./math.ts";
import { pipSizeOf, type SymbolSpec } from "./symbols.ts";
import type { Position, Side } from "./types.ts";

const SHORT_CLOSE_PIP_BOOST = 1.25;
const GOLD_PIP_BOOST = 1.2;
export const SIMULATED_WIN_PROBABILITY = 0.9;
export const SIMULATED_LOSS_CUT_PIPS = 5;
export const SIMULATED_PROFIT_TARGET_PIPS = 300;

export function profitTargetPipsFor(spec: SymbolSpec): number {
  return spec.id === "BTCUSD" ? 3_000 : SIMULATED_PROFIT_TARGET_PIPS;
}

function maxMarketMovePips(price: number, spec: SymbolSpec, durationMs: number): number {
  const goldBoost = spec.id === "XAUUSD" ? GOLD_PIP_BOOST : 1;
  return (
    ((price * spec.hourlyVol * Math.sqrt(durationMs / 3_600_000)) / pipSizeOf(spec)) *
    SHORT_CLOSE_PIP_BOOST *
    goldBoost
  );
}

export function randomMarketMovePips(
  price: number,
  spec: SymbolSpec,
  durationMs: number,
  random: () => number = Math.random,
  driftDirection: -1 | 1 | null = null,
): number {
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error("Market price must be a positive finite value.");
  }
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new Error("Trade duration must be a non-negative finite value.");
  }
  const maxMovePips = maxMarketMovePips(price, spec, durationMs);
  const noise = (random() * 2 - 1) * maxMovePips;
  const drift = driftDirection === null ? 0 : driftDirection * maxMovePips * 0.8;
  const step = noise + drift;
  return step === 0 ? 0 : Math.round(step * 10) / 10;
}

function clampTradePips(position: Position, pips: number, pipSize: number): number {
  const lossPips =
    position.sl == null ? 20 : Math.abs(position.openPrice - position.sl) / pipSize;
  const profitPips =
    position.tp == null ? 20 : Math.abs(position.tp - position.openPrice) / pipSize;
  return Math.max(-lossPips, Math.min(profitPips, pips));
}

export function randomClosePips(
  position: Position,
  spec: SymbolSpec,
  durationMs: number,
  random: () => number = Math.random,
): number {
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new Error("Trade duration must be a non-negative finite value.");
  }
  const pipSize = pipSizeOf(spec);
  // Market volatility accumulates with the square root of elapsed time.
  const maxMovePips = maxMarketMovePips(position.openPrice, spec, durationMs);
  const draw = random();
  const isWinningOutcome = draw < SIMULATED_WIN_PROBABILITY;
  const magnitudeDraw = isWinningOutcome
    ? draw / SIMULATED_WIN_PROBABILITY
    : (draw - SIMULATED_WIN_PROBABILITY) / (1 - SIMULATED_WIN_PROBABILITY);
  const minMovePips = maxMovePips > 0 ? Math.min(0.1, maxMovePips) : 0;
  const movePips = minMovePips + magnitudeDraw * (maxMovePips - minMovePips);
  const randomMovePips = isWinningOutcome ? movePips : -movePips;
  const roundedPips = randomMovePips === 0 ? 0 : Math.round(randomMovePips * 10) / 10;
  return Math.max(
    -SIMULATED_LOSS_CUT_PIPS,
    clampTradePips(position, roundedPips, pipSize),
  );
}

export function randomWalkPips(
  position: Position,
  spec: SymbolSpec,
  currentPips: number,
  durationMs: number,
  random: () => number = Math.random,
): number {
  if (!Number.isFinite(currentPips)) {
    throw new Error("Current pip value must be finite.");
  }
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new Error("Trade duration must be a non-negative finite value.");
  }
  const pipSize = pipSizeOf(spec);
  const step = (random() * 2 - 1) * maxMarketMovePips(position.openPrice, spec, durationMs);
  const roundedPips = Math.round((currentPips + step) * 10) / 10;
  return clampTradePips(position, roundedPips, pipSize);
}

export function randomTradeSide(random: () => number = Math.random): Side {
  return random() < 0.5 ? "buy" : "sell";
}

export function interpolatePips(targetPips: number, progress: number): number {
  if (!Number.isFinite(targetPips) || !Number.isFinite(progress)) {
    throw new Error("Pip value and progress must be finite.");
  }
  return targetPips * Math.min(1, Math.max(0, progress));
}

export function simulatedPriceFromPips(position: Position, spec: SymbolSpec, pips: number): number {
  if (!Number.isFinite(pips)) throw new Error("Close pip value must be finite.");
  const direction = position.side === "buy" ? 1 : -1;
  return roundPx(position.openPrice + direction * pips * pipSizeOf(spec), spec.digits);
}

export function simulatedProfitOf(position: Position): number | undefined {
  if (
    !position.comment.startsWith("Vantex") ||
    typeof position.simulatedPips !== "number" ||
    !Number.isFinite(position.simulatedPips) ||
    typeof position.simulatedProfit !== "number" ||
    !Number.isFinite(position.simulatedProfit)
  ) {
    return undefined;
  }
  return position.simulatedProfit;
}
