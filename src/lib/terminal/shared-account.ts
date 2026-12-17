import { z } from "zod";
import type {
  HistoryDeal,
  JournalEntry,
  PaperFundsTransaction,
  PendingOrder,
  Position,
  PriceAlert,
} from "./types";

const vantexBotSimulationSchema = z
  .object({
    ticket: z.number().int().positive(),
    startedAt: z.number().int().nonnegative(),
    targetPips: z.number().finite(),
    randomWalk: z.boolean(),
    currentPips: z.number().finite(),
  })
  .strict();

const vantexBotEventSchema = z
  .object({
    time: z.number().int().nonnegative(),
    text: z.string().max(512),
  })
  .strict();

export const vantexBotSchema = z
  .object({
    running: z.boolean(),
    symbol: z.string().min(1).max(32),
    volume: z.number().finite().min(0.01).max(100),
    status: z.string().max(512),
    wins: z.number().int().nonnegative(),
    losses: z.number().int().nonnegative(),
    closes: z.number().int().nonnegative(),
    ticket: z.number().int().positive().nullable(),
    openedAt: z.number().int().nonnegative().nullable(),
    stopAfterClose: z.boolean(),
    simulation: vantexBotSimulationSchema.nullable(),
    lastTickAt: z.number().int().nonnegative(),
    events: z.array(vantexBotEventSchema).max(6),
  })
  .strict();

export type VantexBotState = z.infer<typeof vantexBotSchema>;

export function createStoppedVantexBot(): VantexBotState {
  return {
    running: false,
    symbol: "EURUSD",
    volume: 0.01,
    status: "Bot stopped. Start it to run live-market paper trades.",
    wins: 0,
    losses: 0,
    closes: 0,
    ticket: null,
    openedAt: null,
    stopAfterClose: false,
    simulation: null,
    lastTickAt: 0,
    events: [],
  };
}

const positionSchema = z
  .object({
    ticket: z.number().int().positive(),
    symbol: z.string().min(1).max(32),
    side: z.enum(["buy", "sell"]),
    volume: z.number().finite().positive().max(1000),
    openPrice: z.number().finite().positive(),
    sl: z.number().finite().positive().nullable(),
    tp: z.number().finite().positive().nullable(),
    openTime: z.number().int().nonnegative(),
    comment: z.string().max(128),
    simulatedPips: z.number().finite().optional(),
    simulatedProfit: z.number().finite().optional(),
  })
  .strict();

const pendingOrderSchema = z
  .object({
    ticket: z.number().int().positive(),
    symbol: z.string().min(1).max(32),
    kind: z.enum(["buy_limit", "sell_limit", "buy_stop", "sell_stop"]),
    volume: z.number().finite().positive().max(1000),
    price: z.number().finite().positive(),
    sl: z.number().finite().positive().nullable(),
    tp: z.number().finite().positive().nullable(),
    placedTime: z.number().int().nonnegative(),
    comment: z.string().max(128),
  })
  .strict();

const historyDealSchema = z
  .object({
    ticket: z.number().int().positive(),
    symbol: z.string().min(1).max(32),
    side: z.enum(["buy", "sell"]),
    volume: z.number().finite().positive().max(1000),
    openPrice: z.number().finite().positive(),
    closePrice: z.number().finite().positive(),
    openTime: z.number().int().nonnegative(),
    closeTime: z.number().int().nonnegative(),
    profit: z.number().finite(),
    reason: z.enum(["close", "sl", "tp", "stopout"]),
    comment: z.string().max(128),
  })
  .strict();

const journalEntrySchema = z
  .object({
    time: z.number().int().nonnegative(),
    text: z.string().max(512),
    level: z.enum(["info", "trade", "error"]),
  })
  .strict();

const fundsTransactionSchema = z
  .object({
    id: z.string().min(1).max(128),
    createdAt: z.number().int().nonnegative(),
    direction: z.enum(["deposit", "withdrawal"]),
    amount: z.number().finite().positive(),
  })
  .strict();

const priceAlertSchema = z
  .object({
    id: z.string().min(1).max(128),
    symbol: z.string().min(1).max(32),
    price: z.number().finite().positive(),
    direction: z.enum(["above", "below"]),
    fired: z.boolean(),
    created: z.number().int().nonnegative(),
  })
  .strict();

export const sharedPaperAccountSchema = z
  .object({
    balance: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
    leverage: z.number().int().min(1).max(1000),
    paperFundsTransactions: z.array(fundsTransactionSchema).max(500),
    ticketSeq: z.number().int().positive(),
    positions: z.array(positionSchema).max(500),
    orders: z.array(pendingOrderSchema).max(500),
    history: z.array(historyDealSchema).max(300),
    journal: z.array(journalEntrySchema).max(200),
    alerts: z.array(priceAlertSchema).max(500),
    vantexBot: vantexBotSchema,
  })
  .strict();

export type SharedPaperAccount = {
  balance: number;
  leverage: number;
  paperFundsTransactions: PaperFundsTransaction[];
  ticketSeq: number;
  positions: Position[];
  orders: PendingOrder[];
  history: HistoryDeal[];
  journal: JournalEntry[];
  alerts: PriceAlert[];
  vantexBot: VantexBotState;
};

export function selectSharedPaperAccount(state: SharedPaperAccount): SharedPaperAccount {
  return {
    balance: state.balance,
    leverage: state.leverage,
    paperFundsTransactions: state.paperFundsTransactions,
    ticketSeq: state.ticketSeq,
    positions: state.positions,
    orders: state.orders,
    history: state.history,
    journal: state.journal,
    alerts: state.alerts,
    vantexBot: state.vantexBot,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSharedPaperAccount(value: unknown): SharedPaperAccount {
  const account = typeof value === "string" ? JSON.parse(value) : value;
  if (isRecord(account) && !Object.hasOwn(account, "vantexBot")) {
    return sharedPaperAccountSchema.parse({
      ...account,
      vantexBot: createStoppedVantexBot(),
    });
  }
  return sharedPaperAccountSchema.parse(account);
}
