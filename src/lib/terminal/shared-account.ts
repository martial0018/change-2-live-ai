import { z } from "zod";
import type {
  HistoryDeal,
  JournalEntry,
  PaperFundsTransaction,
  PendingOrder,
  Position,
  PriceAlert,
} from "./types";

const vantexBotEventSchema = z
  .object({
    time: z.number().int().nonnegative(),
    text: z.string().max(512),
  })
  .strict();

export const MAX_HISTORY_DEALS = 2000;
export const DEFAULT_VANTEX_POSITION_LIMIT = 1;
export const MAX_VANTEX_POSITION_LIMIT = 10;

const vantexBotStateSchema = z
  .object({
    outcomeModel: z.literal("simulated_90"),
    running: z.boolean(),
    symbol: z.string().min(1).max(32),
    volume: z.number().finite().min(0.01).max(100),
    positionLimit: z
      .number()
      .int()
      .min(1)
      .max(MAX_VANTEX_POSITION_LIMIT)
      .default(DEFAULT_VANTEX_POSITION_LIMIT),
    status: z.string().max(512),
    wins: z.number().int().nonnegative(),
    losses: z.number().int().nonnegative(),
    closes: z.number().int().nonnegative(),
    activePositions: z
      .array(
        z
          .object({
            ticket: z.number().int().positive(),
            startedAt: z.number().int().nonnegative().nullable(),
            targetPips: z.number().finite().nullable().default(null),
            simulatedMidOffset: z.number().finite().nullable().default(null),
          })
          .strict(),
      )
      .max(MAX_VANTEX_POSITION_LIMIT)
      .default([]),
    lastEntryAt: z.number().int().nonnegative().nullable().default(null),
    lastObservedMid: z.number().finite().positive().nullable().default(null),
    simulatedMid: z.number().finite().positive().nullable().default(null),
    stopAfterClose: z.boolean(),
    lastTickAt: z.number().int().nonnegative(),
    events: z.array(vantexBotEventSchema).max(6),
  })
  .strict();

export const vantexBotSchema = z.preprocess((value) => {
  if (!isRecord(value)) return value;
  const migrated = { ...value };
  const isSimulatedOutcomeModel = migrated.outcomeModel === "simulated_90";
  const legacyTradeLimit = migrated.tradeLimit;
  const legacyTicket = migrated.ticket;
  const legacySimulation = migrated.simulation;
  const legacyOpenedAt = migrated.openedAt;
  const legacyActivePositions = migrated.activePositions;
  for (const key of ["tradeLimit", "ticket", "openedAt", "simulation"]) {
    delete migrated[key];
  }
  if (!isSimulatedOutcomeModel) {
    migrated.wins = 0;
    migrated.losses = 0;
    migrated.closes = 0;
    migrated.events = [];
  }
  migrated.outcomeModel = "simulated_90";
  migrated.positionLimit ??=
    typeof legacyTradeLimit === "number" && Number.isSafeInteger(legacyTradeLimit)
      ? Math.min(MAX_VANTEX_POSITION_LIMIT, Math.max(1, legacyTradeLimit))
      : DEFAULT_VANTEX_POSITION_LIMIT;
  migrated.activePositions = Array.isArray(legacyActivePositions)
    ? legacyActivePositions.map((item) => {
        if (!isRecord(item)) return item;
        const simulation = isRecord(item.simulation) ? item.simulation : null;
        return {
          ticket: item.ticket,
          startedAt:
            typeof item.startedAt === "number"
              ? item.startedAt
              : typeof simulation?.startedAt === "number"
                ? simulation.startedAt
                : null,
          targetPips:
            typeof item.targetPips === "number"
              ? item.targetPips
              : typeof simulation?.targetPips === "number"
                ? simulation.targetPips
                : null,
          simulatedMidOffset:
            typeof item.simulatedMidOffset === "number" &&
            Number.isFinite(item.simulatedMidOffset)
              ? item.simulatedMidOffset
              : null,
        };
      })
    : typeof legacyTicket === "number"
      ? [
          {
            ticket: legacyTicket,
            startedAt:
              isRecord(legacySimulation) && typeof legacySimulation.startedAt === "number"
                ? legacySimulation.startedAt
                : typeof legacyOpenedAt === "number"
                  ? legacyOpenedAt
                  : null,
            targetPips:
              isRecord(legacySimulation) && typeof legacySimulation.targetPips === "number"
                ? legacySimulation.targetPips
                : null,
            simulatedMidOffset: null,
          },
        ]
      : [];
  if (!isSimulatedOutcomeModel && Array.isArray(migrated.activePositions)) {
    migrated.activePositions = migrated.activePositions.map((item) =>
      isRecord(item) ? { ...item, targetPips: null, simulatedMidOffset: null } : item,
    );
  }
  migrated.lastObservedMid ??= null;
  migrated.simulatedMid ??= null;
  migrated.lastEntryAt ??= null;
  return migrated;
}, vantexBotStateSchema);

export type VantexBotState = z.infer<typeof vantexBotSchema>;

export const DEFAULT_LEVERAGE = 2000;
export const MAX_LEVERAGE = 2000;
export const MAX_PAPER_ACCOUNT_BALANCE = 1_000_000_000;

export function createStoppedVantexBot(): VantexBotState {
  return {
    outcomeModel: "simulated_90",
    running: false,
    symbol: "EURUSD",
    volume: 0.01,
    positionLimit: DEFAULT_VANTEX_POSITION_LIMIT,
    status: "Bot stopped. Start it to run quote-guided strategy cycles.",
    wins: 0,
    losses: 0,
    closes: 0,
    activePositions: [],
    lastEntryAt: null,
    lastObservedMid: null,
    simulatedMid: null,
    stopAfterClose: false,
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
    detail: z.string().trim().min(1).max(80).optional(),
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
    balance: z.number().finite().min(-MAX_PAPER_ACCOUNT_BALANCE).max(MAX_PAPER_ACCOUNT_BALANCE),
    leverage: z.number().int().min(1).max(MAX_LEVERAGE),
    paperFundsTransactions: z.array(fundsTransactionSchema).max(500),
    ticketSeq: z.number().int().positive(),
    positions: z.array(positionSchema).max(500),
    orders: z.array(pendingOrderSchema).max(500),
    history: z.array(historyDealSchema).max(MAX_HISTORY_DEALS),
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
