import { z } from "zod";
import type {
  HistoryDeal,
  JournalEntry,
  PaperFundsTransaction,
  PendingOrder,
  Position,
  PriceAlert,
} from "./types";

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
  };
}
