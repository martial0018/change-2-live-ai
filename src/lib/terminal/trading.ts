import { formatMoney, formatPrice, roundPx } from "./math.ts";
import { simulatedProfitOf } from "./simulated-execution.ts";
import { getSymbol, pipSizeOf, type QuoteCcy, type SymbolSpec } from "./symbols.ts";
import type { CloseReason, HistoryDeal, PendingKind, Position, Quote, Side } from "./types.ts";

export type QuoteBook = Record<string, Quote>;

export type Metrics = {
  floating: number;
  equity: number;
  margin: number;
  free: number;
  level: number;
};

function midOf(quotes: QuoteBook, id: string, fallback: number): number {
  const q = quotes[id];
  if (!q) return fallback;
  const m = (q.bid + q.ask) / 2;
  return m > 0 ? m : fallback;
}

export function toUsd(amountQuote: number, quote: QuoteCcy, quotes: QuoteBook): number {
  if (!Number.isFinite(amountQuote)) return 0;
  if (quote === "USD") return amountQuote;
  if (quote === "JPY") return amountQuote / midOf(quotes, "USDJPY", 151);
  if (quote === "CHF") return amountQuote / midOf(quotes, "USDCHF", 0.88);
  if (quote === "CAD") return amountQuote / midOf(quotes, "USDCAD", 1.39);
  return amountQuote * midOf(quotes, "GBPUSD", 1.27);
}

export function marginFor(
  spec: SymbolSpec,
  volume: number,
  price: number,
  leverage: number,
  quotes: QuoteBook,
): number {
  const notional = price * spec.contractSize * volume;
  return toUsd(notional, spec.quote, quotes) / Math.max(1, leverage);
}

export function profitAtClose(pos: Position, closePrice: number, quotes: QuoteBook): number {
  const spec = getSymbol(pos.symbol);
  if (!spec) return 0;
  const dir = pos.side === "buy" ? 1 : -1;
  const raw = (closePrice - pos.openPrice) * dir * pos.volume * spec.contractSize;
  return toUsd(raw, spec.quote, quotes);
}

export function markSimulatedPositionAtClose(
  pos: Position,
  closePrice: number,
  spec: SymbolSpec,
  quotes: QuoteBook,
): Position & { simulatedPips: number; simulatedProfit: number } {
  const direction = pos.side === "buy" ? 1 : -1;
  return {
    ...pos,
    simulatedPips: ((closePrice - pos.openPrice) * direction) / pipSizeOf(spec),
    simulatedProfit: Math.round(profitAtClose(pos, closePrice, quotes) * 100) / 100,
  };
}

export function floatingOf(pos: Position, quotes: QuoteBook): number {
  const simulatedProfit = simulatedProfitOf(pos);
  if (simulatedProfit !== undefined) return simulatedProfit;
  const q = quotes[pos.symbol];
  if (!q || q.time <= 0) return 0;
  const closePx = pos.side === "buy" ? q.bid : q.ask;
  return profitAtClose(pos, closePx, quotes);
}

export function accountMetrics(
  positions: Position[],
  quotes: QuoteBook,
  balance: number,
  leverage: number,
): Metrics {
  let floating = 0;
  let margin = 0;
  for (const pos of positions) {
    floating += floatingOf(pos, quotes);
    const spec = getSymbol(pos.symbol);
    if (!spec) continue;
    margin += marginFor(spec, pos.volume, pos.openPrice, leverage, quotes);
  }
  const equity = balance + floating;
  const free = equity - margin;
  const level = margin > 0 ? (equity / margin) * 100 : Number.POSITIVE_INFINITY;
  return { floating, equity, margin, free, level };
}

export function dealFrom(
  pos: Position,
  closePrice: number,
  profit: number,
  reason: CloseReason,
  volume = pos.volume,
): HistoryDeal {
  return {
    ticket: pos.ticket,
    symbol: pos.symbol,
    side: pos.side,
    volume,
    openPrice: pos.openPrice,
    closePrice,
    openTime: pos.openTime,
    closeTime: Date.now(),
    profit,
    reason,
    comment: pos.comment,
  };
}

export function validateStops(
  side: Side,
  refPrice: number,
  sl: number | null,
  tp: number | null,
): string | null {
  if (sl != null && tp != null && sl === tp) return "Stop loss and take profit cannot be equal.";
  if (side === "buy") {
    if (sl != null && sl >= refPrice) return "Stop loss must sit below the market.";
    if (tp != null && tp <= refPrice) return "Take profit must sit above the market.";
  } else {
    if (sl != null && sl <= refPrice) return "Stop loss must sit above the market.";
    if (tp != null && tp >= refPrice) return "Take profit must sit below the market.";
  }
  return null;
}

export function validatePendingPrice(kind: PendingKind, price: number, bid: number, ask: number): string | null {
  if (kind === "buy_limit" && !(price < ask)) return "Buy limit must be below the ask.";
  if (kind === "sell_limit" && !(price > bid)) return "Sell limit must be above the bid.";
  if (kind === "buy_stop" && !(price > ask)) return "Buy stop must be above the ask.";
  if (kind === "sell_stop" && !(price < bid)) return "Sell stop must be below the bid.";
  return null;
}

export function stopsAroundPending(kind: PendingKind, price: number, sl: number | null, tp: number | null): string | null {
  const side: Side = kind.startsWith("buy") ? "buy" : "sell";
  return validateStops(side, price, sl, tp);
}

export function describeFill(side: Side, volume: number, symbol: string, price: number, digits: number): string {
  return `${side === "buy" ? "Buy" : "Sell"} ${volume.toFixed(2)} ${symbol} at ${formatPrice(price, digits)}`;
}

export function marginMessage(need: number, free: number): string {
  return `Not enough free margin. Need ${formatMoney(need)}, free ${formatMoney(Math.max(0, free))}.`;
}

export function roundStops(
  sl: number | null,
  tp: number | null,
  digits: number,
): { sl: number | null; tp: number | null } {
  return {
    sl: sl == null ? null : roundPx(sl, digits),
    tp: tp == null ? null : roundPx(tp, digits),
  };
}
