import { getSymbol } from "./symbols.ts";
import type { Position } from "./types.ts";

export function simulatedPriceSeeds(positions: readonly Position[]): Map<string, number> {
  const totals = new Map<string, { notional: number; volume: number }>();

  for (const position of positions) {
    if (
      !getSymbol(position.symbol) ||
      !Number.isFinite(position.openPrice) ||
      position.openPrice <= 0 ||
      !Number.isFinite(position.volume) ||
      position.volume <= 0
    ) {
      continue;
    }

    const total = totals.get(position.symbol) ?? { notional: 0, volume: 0 };
    total.notional += position.openPrice * position.volume;
    total.volume += position.volume;
    totals.set(position.symbol, total);
  }

  return new Map([...totals].map(([symbol, total]) => [symbol, total.notional / total.volume]));
}
