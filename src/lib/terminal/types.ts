export type Side = "buy" | "sell";

export type Timeframe =
  | "M1"
  | "M2"
  | "M3"
  | "M4"
  | "M5"
  | "M6"
  | "M10"
  | "M12"
  | "M15"
  | "M20"
  | "M30"
  | "H1"
  | "H2"
  | "H3"
  | "H4"
  | "H6"
  | "H8"
  | "H12"
  | "D1"
  | "W1"
  | "MN";

export type ChartType = "candle" | "bar" | "line" | "ha";

export type Tool = "cross" | "hline";

export type ToolboxTab = "trade" | "exposure" | "history" | "journal" | "alerts";

export type MobilePane = "quotes" | "chart" | "trade" | "history" | "messages" | "watch";

export type OrderKind = "market" | "buy_limit" | "sell_limit" | "buy_stop" | "sell_stop";

export type PendingKind = Exclude<OrderKind, "market">;

export type CloseReason = "close" | "sl" | "tp" | "stopout";

export type Quote = {
  bid: number;
  ask: number;
  time: number;
  dayChangePercent?: number;
  high?: number;
  low?: number;
};

export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Indicators = {
  sma: boolean;
  ema: boolean;
  bb: boolean;
  rsi: boolean;
  macd: boolean;
};

export type Position = {
  ticket: number;
  symbol: string;
  side: Side;
  volume: number;
  openPrice: number;
  sl: number | null;
  tp: number | null;
  openTime: number;
  comment: string;
  simulatedPips?: number;
  simulatedProfit?: number;
};

export type PendingOrder = {
  ticket: number;
  symbol: string;
  kind: PendingKind;
  volume: number;
  price: number;
  sl: number | null;
  tp: number | null;
  placedTime: number;
  comment: string;
};

export type HistoryDeal = {
  ticket: number;
  symbol: string;
  side: Side;
  volume: number;
  openPrice: number;
  closePrice: number;
  openTime: number;
  closeTime: number;
  profit: number;
  reason: CloseReason;
  comment: string;
};

export type JournalLevel = "info" | "trade" | "error";

export type JournalEntry = {
  time: number;
  text: string;
  level: JournalLevel;
};

export type PaperFundsDirection = "deposit" | "withdrawal";

export type PaperFundsTransaction = {
  id: string;
  createdAt: number;
  direction: PaperFundsDirection;
  amount: number;
  detail?: string;
};

export type PriceAlert = {
  id: string;
  symbol: string;
  price: number;
  direction: "above" | "below";
  fired: boolean;
  created: number;
};

export type HLine = {
  id: string;
  symbol: string;
  price: number;
};

export type DialogState =
  | { type: "none" }
  | { type: "order"; symbol: string }
  | { type: "modify-position"; ticket: number }
  | { type: "modify-order"; ticket: number }
  | { type: "options" }
  | { type: "about" }
  | { type: "alert"; symbol: string; price: number }
  | { type: "reset" }
  | { type: "menu" };

export type ChartCommand = "in" | "out" | "fit";

export type ActionResult = { ok: true } | { ok: false; error: string };

export const TIMEFRAMES: Timeframe[] = [
  "M1",
  "M2",
  "M3",
  "M4",
  "M5",
  "M6",
  "M10",
  "M12",
  "M15",
  "M20",
  "M30",
  "H1",
  "H2",
  "H3",
  "H4",
  "H6",
  "H8",
  "H12",
  "D1",
  "W1",
  "MN",
];

export const TF_SEC: Record<Timeframe, number> = {
  M1: 60,
  M2: 120,
  M3: 180,
  M4: 240,
  M5: 300,
  M6: 360,
  M10: 600,
  M12: 720,
  M15: 900,
  M20: 1200,
  M30: 1800,
  H1: 3600,
  H2: 7200,
  H3: 10800,
  H4: 14400,
  H6: 21600,
  H8: 28800,
  H12: 43200,
  D1: 86400,
  W1: 604800,
  MN: 2592000,
};

export function timeframeBucketStart(timeMs: number, timeframe: Timeframe): number {
  const date = new Date(timeMs);
  if (timeframe === "MN") {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  }
  if (timeframe === "W1") {
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - daysSinceMonday);
    return date.getTime();
  }
  const durationMs = TF_SEC[timeframe] * 1000;
  return Math.floor(timeMs / durationMs) * durationMs;
}

export const ORDER_KIND_LABEL: Record<OrderKind, string> = {
  market: "Market execution",
  buy_limit: "Buy limit",
  sell_limit: "Sell limit",
  buy_stop: "Buy stop",
  sell_stop: "Sell stop",
};

export const START_BALANCE = 10_000;
export const START_TICKET = 84_021_001;
export const STOP_OUT_LEVEL = 50;
