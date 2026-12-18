import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { market } from "@/lib/terminal/engine";
import { isFreshLiveQuote } from "@/lib/terminal/live-execution";
import { formatMoney, formatPrice, normalizeVolume, roundPx } from "@/lib/terminal/math";
import { getSymbol } from "@/lib/terminal/symbols";
import { simulatedPriceFromPips, simulatedProfitOf } from "@/lib/terminal/simulated-execution";
import {
  accountMetrics,
  dealFrom,
  floatingOf,
  marginFor,
  marginMessage,
  profitAtClose,
  roundStops,
  stopsAroundPending,
  validatePendingPrice,
  validateStops,
} from "@/lib/terminal/trading";
import { createStoppedVantexBot, type VantexBotState } from "@/lib/terminal/shared-account";
import {
  START_BALANCE,
  START_TICKET,
  STOP_OUT_LEVEL,
  type ActionResult,
  type ChartCommand,
  type ChartType,
  type DialogState,
  type HLine,
  type HistoryDeal,
  type Indicators,
  type JournalEntry,
  type JournalLevel,
  type MobilePane,
  type PendingKind,
  type PendingOrder,
  type PaperFundsDirection,
  type PaperFundsTransaction,
  type Position,
  type PriceAlert,
  type Quote,
  type Side,
  type Timeframe,
  type Tool,
  type ToolboxTab,
} from "@/lib/terminal/types";

const marginWarned = new Set<number>();
export const TERMINAL_STORAGE_KEY = "meridian-terminal";

type MarketRequest = {
  symbol: string;
  side: Side;
  volume: number;
  sl: number | null;
  tp: number | null;
  comment: string;
  navigateToTrade?: boolean;
};

type PendingRequest = {
  symbol: string;
  kind: PendingKind;
  volume: number;
  price: number;
  sl: number | null;
  tp: number | null;
  comment: string;
};

type TerminalState = {
  hydrated: boolean;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  tool: Tool;
  indicators: Indicators;
  showWatch: boolean;
  showNav: boolean;
  showToolbox: boolean;
  oneClick: boolean;
  leverage: number;
  balance: number;
  paperFundsTransactions: PaperFundsTransaction[];
  ticketSeq: number;
  positions: Position[];
  orders: PendingOrder[];
  history: HistoryDeal[];
  journal: JournalEntry[];
  alerts: PriceAlert[];
  vantexBot: VantexBotState;
  hlines: HLine[];
  volumeBySymbol: Record<string, number>;
  toolboxTab: ToolboxTab;
  mobilePane: MobilePane;
  dialog: DialogState;
  toast: string | null;
  chartCommand: ChartCommand | null;
  lineSeq: number;

  markHydrated: () => void;
  selectSymbol: (id: string) => void;
  setTimeframe: (tf: Timeframe) => void;
  setChartType: (chartType: ChartType) => void;
  setTool: (tool: Tool) => void;
  toggleIndicator: (key: keyof Indicators) => void;
  togglePanel: (key: "showWatch" | "showNav" | "showToolbox") => void;
  setOneClick: (oneClick: boolean) => void;
  setLeverage: (leverage: number) => void;
  transactPaperFunds: (direction: PaperFundsDirection, amount: number) => ActionResult;
  setToolboxTab: (toolboxTab: ToolboxTab) => void;
  setMobilePane: (mobilePane: MobilePane) => void;
  setSymbolVolume: (symbol: string, volume: number) => void;
  openDialog: (dialog: DialogState) => void;
  closeDialog: () => void;
  dismissToast: () => void;
  requestChart: (chartCommand: ChartCommand) => void;
  clearChartCommand: () => void;
  resetAccount: () => void;
  placeMarket: (req: MarketRequest) => ActionResult;
  updateSimulatedPips: (ticket: number, pips: number) => ActionResult;
  placePending: (req: PendingRequest) => ActionResult;
  closePosition: (
    ticket: number,
    volume?: number,
    executionMode?: "live" | "simulated",
    simulatedPips?: number,
  ) => ActionResult;
  modifyPosition: (ticket: number, sl: number | null, tp: number | null) => ActionResult;
  modifyOrder: (
    ticket: number,
    price: number,
    sl: number | null,
    tp: number | null,
    volume: number,
  ) => ActionResult;
  cancelOrder: (ticket: number) => void;
  closeAll: (filter: "all" | "profit" | "loss") => void;
  addAlert: (symbol: string, price: number, direction: "above" | "below") => void;
  removeAlert: (id: string) => void;
  addHLine: (symbol: string, price: number) => void;
  removeHLine: (id: string) => void;
  onQuotes: (quotes: Record<string, Quote>) => void;
};

function logEntry(text: string, level: JournalLevel): JournalEntry {
  return { time: Date.now(), text, level };
}

function commentOf(raw: string): string {
  return raw.trim().slice(0, 31);
}

const memoryStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const useTerminal = create<TerminalState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      symbol: "EURUSD",
      timeframe: "H1",
      chartType: "candle",
      tool: "cross",
      indicators: { sma: false, ema: false, bb: false, rsi: false, macd: false },
      showWatch: true,
      showNav: true,
      showToolbox: true,
      oneClick: false,
      leverage: 100,
      balance: START_BALANCE,
      paperFundsTransactions: [],
      ticketSeq: START_TICKET,
      positions: [],
      orders: [],
      history: [],
      journal: [],
      alerts: [],
      vantexBot: createStoppedVantexBot(),
      hlines: [],
      volumeBySymbol: {},
      toolboxTab: "trade",
      mobilePane: "quotes",
      dialog: { type: "none" },
      toast: null,
      chartCommand: null,
      lineSeq: 1,

      markHydrated: () => {
        if (get().hydrated) return;
        const entry = logEntry(
          "Paper server connected. Quotes are simulated — this desk is not a live brokerage.",
          "info",
        );
        set((s) => ({ hydrated: true, journal: [entry, ...s.journal].slice(0, 200) }));
      },

      selectSymbol: (symbol) => set({ symbol }),
      setTimeframe: (timeframe) => set({ timeframe }),
      setChartType: (chartType) => set({ chartType }),
      setTool: (tool) => set({ tool }),
      toggleIndicator: (key) =>
        set((s) => {
          const next = !s.indicators[key];
          const entry = logEntry(
            `${labelOfIndicator(key)} ${next ? "attached" : "removed"}.`,
            "info",
          );
          return {
            indicators: { ...s.indicators, [key]: next },
            journal: [entry, ...s.journal].slice(0, 200),
          };
        }),
      togglePanel: (key) => set((s) => ({ [key]: !s[key] })),
      setOneClick: (oneClick) =>
        set((s) => ({
          oneClick,
          toast: oneClick ? "One-click trading on" : "One-click trading off",
          journal: [
            logEntry(
              oneClick ? "One-click trading enabled." : "One-click trading disabled.",
              "info",
            ),
            ...s.journal,
          ].slice(0, 200),
        })),
      setLeverage: (leverage) => set({ leverage, toast: `Leverage set to 1:${leverage}` }),
      transactPaperFunds: (direction, amount) => {
        const cents = Math.round(amount * 100);
        if (!Number.isFinite(amount) || cents <= 0 || Math.abs(amount * 100 - cents) > 1e-7) {
          return { ok: false, error: "Enter an amount greater than zero with up to 2 decimals." };
        }

        const state = get();
        const amountInDollars = cents / 100;
        if (direction === "withdrawal") {
          const metrics = accountMetrics(
            state.positions,
            market.quotes,
            state.balance,
            state.leverage,
          );
          const available = Math.max(0, Math.min(state.balance, metrics.free));
          if (amountInDollars > available) {
            return {
              ok: false,
              error: `You can withdraw up to $${formatMoney(available)} from free margin.`,
            };
          }
        }

        const createdAt = Date.now();
        const transaction: PaperFundsTransaction = {
          id: `${createdAt}-${state.paperFundsTransactions.length}`,
          createdAt,
          direction,
          amount: amountInDollars,
        };
        const nextBalance =
          direction === "deposit"
            ? state.balance + amountInDollars
            : state.balance - amountInDollars;
        const actionLabel = direction === "deposit" ? "deposit" : "withdrawal";
        const entry = logEntry(
          `Paper ${actionLabel} of $${formatMoney(amountInDollars)} completed.`,
          "info",
        );

        set((current) => ({
          balance: nextBalance,
          paperFundsTransactions: [transaction, ...current.paperFundsTransactions].slice(0, 100),
          toast: `Paper ${actionLabel} completed`,
          journal: [entry, ...current.journal].slice(0, 200),
        }));
        return { ok: true };
      },
      setToolboxTab: (toolboxTab) => set({ toolboxTab }),
      setMobilePane: (mobilePane) => set({ mobilePane }),
      setSymbolVolume: (symbol, volume) =>
        set((s) => ({ volumeBySymbol: { ...s.volumeBySymbol, [symbol]: volume } })),
      openDialog: (dialog) => set({ dialog }),
      closeDialog: () => set({ dialog: { type: "none" } }),
      dismissToast: () => set({ toast: null }),
      requestChart: (chartCommand) => set({ chartCommand }),
      clearChartCommand: () => set({ chartCommand: null }),

      resetAccount: () =>
        set({
          balance: START_BALANCE,
          paperFundsTransactions: [],
          positions: [],
          orders: [],
          history: [],
          alerts: [],
          vantexBot: createStoppedVantexBot(),
          hlines: [],
          ticketSeq: START_TICKET,
          dialog: { type: "none" },
          toast: "Demo account reset",
          journal: [
            logEntry("Demo account reset. Balance 10,000.00 USD. Open trades cleared.", "info"),
          ],
        }),

      placeMarket: (req) => {
        const fail = (error: string): ActionResult => {
          set((s) => ({
            toast: error,
            journal: [logEntry(error, "error"), ...s.journal].slice(0, 200),
          }));
          return { ok: false, error };
        };
        const spec = getSymbol(req.symbol);
        const quote = market.quotes[req.symbol];
        if (!spec || !quote || quote.time <= 0) return fail("No live quote for that symbol yet.");
        const volume = normalizeVolume(req.volume);
        if (volume == null) return fail("Volume must be between 0.01 and 100.00.");
        const fill = req.side === "buy" ? quote.ask : quote.bid;
        const stops = roundStops(req.sl, req.tp, spec.digits);
        const stopError = validateStops(req.side, fill, stops.sl, stops.tp);
        if (stopError) return fail(stopError);
        const state = get();
        const metrics = accountMetrics(
          state.positions,
          market.quotes,
          state.balance,
          state.leverage,
        );
        const need = marginFor(spec, volume, fill, state.leverage, market.quotes);
        if (need > metrics.free + 1e-6) return fail(marginMessage(need, metrics.free));
        const ticket = state.ticketSeq;
        const position: Position = {
          ticket,
          symbol: req.symbol,
          side: req.side,
          volume,
          openPrice: roundPx(fill, spec.digits),
          sl: stops.sl,
          tp: stops.tp,
          openTime: Date.now(),
          comment: commentOf(req.comment),
        };
        const text = `#${ticket} ${req.side} ${volume.toFixed(2)} ${req.symbol} at ${formatPrice(position.openPrice, spec.digits)}`;
        set((s) => ({
          ticketSeq: s.ticketSeq + 1,
          positions: [...s.positions, position],
          volumeBySymbol: { ...s.volumeBySymbol, [req.symbol]: volume },
          toast: text,
          toolboxTab: "trade",
          mobilePane: req.navigateToTrade === false ? s.mobilePane : "trade",
          journal: [logEntry(text, "trade"), ...s.journal].slice(0, 200),
        }));
        return { ok: true };
      },

      updateSimulatedPips: (ticket, pips) => {
        const fail = (error: string): ActionResult => {
          set({ toast: error });
          return { ok: false, error };
        };
        if (!Number.isFinite(pips)) return fail("Simulated close pips are invalid.");
        const position = get().positions.find((item) => item.ticket === ticket);
        const spec = position ? getSymbol(position.symbol) : undefined;
        if (!position || !position.comment.startsWith("Vantex") || !spec) {
          return fail("Vantex position is not available to mark.");
        }
        const closePrice = simulatedPriceFromPips(position, spec, pips);
        const profit = profitAtClose(position, closePrice, market.quotes);
        set((state) => ({
          positions: state.positions.map((item) =>
            item.ticket === ticket
              ? { ...item, simulatedPips: pips, simulatedProfit: profit }
              : item,
          ),
        }));
        return { ok: true };
      },

      placePending: (req) => {
        const fail = (error: string): ActionResult => {
          set((s) => ({
            toast: error,
            journal: [logEntry(error, "error"), ...s.journal].slice(0, 200),
          }));
          return { ok: false, error };
        };
        const spec = getSymbol(req.symbol);
        const quote = market.quotes[req.symbol];
        if (!spec || !quote || quote.time <= 0) return fail("No live quote for that symbol yet.");
        const volume = normalizeVolume(req.volume);
        if (volume == null) return fail("Volume must be between 0.01 and 100.00.");
        const price = roundPx(req.price, spec.digits);
        if (!(price > 0)) return fail("Enter a pending price.");
        const priceError = validatePendingPrice(req.kind, price, quote.bid, quote.ask);
        if (priceError) return fail(priceError);
        const stops = roundStops(req.sl, req.tp, spec.digits);
        const stopError = stopsAroundPending(req.kind, price, stops.sl, stops.tp);
        if (stopError) return fail(stopError);
        const state = get();
        const ticket = state.ticketSeq;
        const order: PendingOrder = {
          ticket,
          symbol: req.symbol,
          kind: req.kind,
          volume,
          price,
          sl: stops.sl,
          tp: stops.tp,
          placedTime: Date.now(),
          comment: commentOf(req.comment),
        };
        const text = `#${ticket} ${req.kind.replaceAll("_", " ")} ${volume.toFixed(2)} ${req.symbol} at ${formatPrice(price, spec.digits)}`;
        set((s) => ({
          ticketSeq: s.ticketSeq + 1,
          orders: [...s.orders, order],
          volumeBySymbol: { ...s.volumeBySymbol, [req.symbol]: volume },
          toast: text,
          toolboxTab: "trade",
          journal: [logEntry(text, "trade"), ...s.journal].slice(0, 200),
        }));
        return { ok: true };
      },

      closePosition: (ticket, volume, executionMode, simulatedPips) => {
        const fail = (error: string): ActionResult => {
          set({ toast: error });
          return { ok: false, error };
        };
        const state = get();
        const pos = state.positions.find((p) => p.ticket === ticket);
        const spec = pos ? getSymbol(pos.symbol) : undefined;
        const quote = pos ? market.quotes[pos.symbol] : undefined;
        if (!pos || !spec) return fail("Position is not available to close.");
        const hasSimulatedMark =
          pos.comment.startsWith("Vantex") &&
          typeof pos.simulatedPips === "number" &&
          Number.isFinite(pos.simulatedPips) &&
          typeof pos.simulatedProfit === "number" &&
          Number.isFinite(pos.simulatedProfit);
        if (
          executionMode === "simulated" &&
          (typeof simulatedPips !== "number" || !Number.isFinite(simulatedPips))
        ) {
          return fail("Simulated close pips are invalid.");
        }
        if (executionMode !== "simulated" && !hasSimulatedMark && (!quote || quote.time <= 0)) {
          return fail("Position is not available to close.");
        }
        const requiresFreshQuote =
          executionMode === "live" || (pos.comment.startsWith("Vantex") && !hasSimulatedMark);
        if (requiresFreshQuote && !isFreshLiveQuote(pos.symbol, quote, market.feedStatus)) {
          return fail("A fresh live quote is required to close this Vantex position.");
        }
        const requested = volume == null ? pos.volume : normalizeVolume(volume);
        if (requested == null) return fail("Close volume is invalid.");
        if (requested - pos.volume > 0.001)
          return fail("Close volume is larger than the position.");
        const portion = Math.min(1, requested / pos.volume);
        const closePips =
          executionMode === "live"
            ? undefined
            : executionMode === "simulated"
              ? simulatedPips
              : hasSimulatedMark
                ? pos.simulatedPips
                : undefined;
        const closePx =
          typeof closePips === "number"
            ? simulatedPriceFromPips(pos, spec, closePips)
            : pos.side === "buy"
              ? quote!.bid
              : quote!.ask;
        const usesStoredSimulatedMark =
          executionMode !== "live" && hasSimulatedMark && closePips === pos.simulatedPips;
        const full = usesStoredSimulatedMark
          ? pos.simulatedProfit!
          : profitAtClose(pos, closePx, market.quotes);
        const profit = full * portion;
        const closedVol = portion > 0.999 ? pos.volume : requested;
        const deal = dealFrom(pos, roundPx(closePx, spec.digits), profit, "close", closedVol);
        const text = `#${pos.ticket} closed ${closedVol.toFixed(2)} ${pos.symbol} at ${formatPrice(deal.closePrice, spec.digits)} P/L ${formatMoney(profit)}`;
        set((s) => {
          const nextPositions =
            portion > 0.999
              ? s.positions.filter((p) => p.ticket !== ticket)
              : s.positions.map((p) =>
                  p.ticket === ticket
                    ? {
                        ...p,
                        volume: Math.round((p.volume - closedVol) * 100) / 100,
                        ...(hasSimulatedMark
                          ? { simulatedProfit: pos.simulatedProfit! * (1 - portion) }
                          : {}),
                      }
                    : p,
                );
          return {
            positions: nextPositions,
            balance: s.balance + profit,
            history: [deal, ...s.history].slice(0, 300),
            toast: text,
            journal: [logEntry(text, "trade"), ...s.journal].slice(0, 200),
          };
        });
        return { ok: true };
      },

      modifyPosition: (ticket, sl, tp) => {
        const fail = (error: string): ActionResult => {
          set({ toast: error });
          return { ok: false, error };
        };
        const pos = get().positions.find((p) => p.ticket === ticket);
        const spec = pos ? getSymbol(pos.symbol) : undefined;
        const quote = pos ? market.quotes[pos.symbol] : undefined;
        if (!pos || !spec || !quote || quote.time <= 0) return fail("Position not found.");
        const stops = roundStops(sl, tp, spec.digits);
        const ref = pos.side === "buy" ? quote.bid : quote.ask;
        const stopError = validateStops(pos.side, ref, stops.sl, stops.tp);
        if (stopError) return fail(stopError);
        const text = `#${ticket} stops updated`;
        set((s) => ({
          positions: s.positions.map((p) =>
            p.ticket === ticket ? { ...p, sl: stops.sl, tp: stops.tp } : p,
          ),
          toast: text,
          dialog: { type: "none" },
          journal: [logEntry(`${text} on ${pos.symbol}.`, "trade"), ...s.journal].slice(0, 200),
        }));
        return { ok: true };
      },

      modifyOrder: (ticket, price, sl, tp, volume) => {
        const fail = (error: string): ActionResult => {
          set({ toast: error });
          return { ok: false, error };
        };
        const order = get().orders.find((o) => o.ticket === ticket);
        const spec = order ? getSymbol(order.symbol) : undefined;
        const quote = order ? market.quotes[order.symbol] : undefined;
        if (!order || !spec || !quote || quote.time <= 0) return fail("Order not found.");
        const vol = normalizeVolume(volume);
        if (vol == null) return fail("Volume must be between 0.01 and 100.00.");
        const px = roundPx(price, spec.digits);
        const priceError = validatePendingPrice(order.kind, px, quote.bid, quote.ask);
        if (priceError) return fail(priceError);
        const stops = roundStops(sl, tp, spec.digits);
        const stopError = stopsAroundPending(order.kind, px, stops.sl, stops.tp);
        if (stopError) return fail(stopError);
        set((s) => ({
          orders: s.orders.map((o) =>
            o.ticket === ticket ? { ...o, price: px, sl: stops.sl, tp: stops.tp, volume: vol } : o,
          ),
          toast: `#${ticket} order modified`,
          dialog: { type: "none" },
          journal: [logEntry(`#${ticket} pending order modified.`, "trade"), ...s.journal].slice(
            0,
            200,
          ),
        }));
        return { ok: true };
      },

      cancelOrder: (ticket) => {
        marginWarned.delete(ticket);
        const order = get().orders.find((o) => o.ticket === ticket);
        set((s) => ({
          orders: s.orders.filter((o) => o.ticket !== ticket),
          toast: order ? `#${ticket} cancelled` : s.toast,
          dialog: s.dialog.type === "modify-order" ? { type: "none" } : s.dialog,
          journal: order
            ? [
                logEntry(`#${ticket} ${order.symbol} pending order cancelled.`, "trade"),
                ...s.journal,
              ].slice(0, 200)
            : s.journal,
        }));
      },

      closeAll: (filter) => {
        const state = get();
        const targets = state.positions.filter((p) => {
          if (filter === "all") return true;
          const pl = floatingOf(p, market.quotes);
          return filter === "profit" ? pl > 0 : pl < 0;
        });
        if (targets.length === 0) {
          set({ toast: "Nothing to close." });
          return;
        }
        let balance = state.balance;
        let history = state.history;
        const logs: JournalEntry[] = [];
        let skippedVantex = 0;
        const closing = new Set(targets.map((p) => p.ticket));
        for (const pos of targets) {
          const spec = getSymbol(pos.symbol);
          const quote = market.quotes[pos.symbol];
          if (!spec || !quote || quote.time <= 0) {
            closing.delete(pos.ticket);
            continue;
          }
          if (
            pos.comment.startsWith("Vantex") &&
            !isFreshLiveQuote(pos.symbol, quote, market.feedStatus)
          ) {
            closing.delete(pos.ticket);
            skippedVantex += 1;
            continue;
          }
          const closePx = pos.side === "buy" ? quote.bid : quote.ask;
          const profit = profitAtClose(pos, closePx, market.quotes);
          balance += profit;
          const deal = dealFrom(pos, roundPx(closePx, spec.digits), profit, "close");
          history = [deal, ...history].slice(0, 300);
          logs.push(
            logEntry(
              `#${pos.ticket} closed ${pos.symbol} at ${formatPrice(deal.closePrice, spec.digits)} P/L ${formatMoney(profit)}`,
              "trade",
            ),
          );
        }
        set((s) => ({
          positions: s.positions.filter((p) => !closing.has(p.ticket)),
          balance,
          history,
          toast: skippedVantex
            ? `Closed ${logs.length} position${logs.length === 1 ? "" : "s"}; ${skippedVantex} Vantex position${skippedVantex === 1 ? " was" : "s were"} left open because a fresh live quote is unavailable.`
            : `Closed ${logs.length} position${logs.length === 1 ? "" : "s"}`,
          journal: [...logs, ...s.journal].slice(0, 200),
        }));
      },

      addAlert: (symbol, price, direction) => {
        const spec = getSymbol(symbol);
        if (!spec || !(price > 0)) {
          set({ toast: "Alert price is invalid." });
          return;
        }
        const px = roundPx(price, spec.digits);
        const id = `a${Date.now().toString(36)}`;
        const alert: PriceAlert = {
          id,
          symbol,
          price: px,
          direction,
          fired: false,
          created: Date.now(),
        };
        const text = `Alert set: ${symbol} ${direction} ${formatPrice(px, spec.digits)}`;
        set((s) => ({
          alerts: [alert, ...s.alerts].slice(0, 40),
          toast: text,
          dialog: { type: "none" },
          toolboxTab: "alerts",
          journal: [logEntry(text, "info"), ...s.journal].slice(0, 200),
        }));
      },

      removeAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),

      addHLine: (symbol, price) => {
        const spec = getSymbol(symbol);
        if (!spec) return;
        const px = roundPx(price, spec.digits);
        set((s) => {
          const existing = s.hlines.filter((h) => h.symbol === symbol);
          if (existing.length >= 12) return { toast: "Remove a level before adding another." };
          return {
            lineSeq: s.lineSeq + 1,
            hlines: [...s.hlines, { id: `h${s.lineSeq}`, symbol, price: px }],
            toast: `Level ${formatPrice(px, spec.digits)} on ${symbol}`,
          };
        });
      },

      removeHLine: (id) => set((s) => ({ hlines: s.hlines.filter((h) => h.id !== id) })),

      onQuotes: (quotes) => {
        const state = get();
        if (!state.hydrated) return;
        const probe = quotes.EURUSD;
        if (!probe || probe.time <= 0) return;

        let positions = state.positions;
        let orders = state.orders;
        let balance = state.balance;
        let history = state.history;
        let alerts = state.alerts;
        const logs: JournalEntry[] = [];
        let toast: string | null = null;
        let changed = false;

        const nextAlerts = alerts.map((alert) => {
          if (alert.fired) return alert;
          const q = quotes[alert.symbol];
          const spec = getSymbol(alert.symbol);
          if (!q || !spec) return alert;
          const mid = (q.bid + q.ask) / 2;
          const hit = alert.direction === "above" ? mid >= alert.price : mid <= alert.price;
          if (!hit) return alert;
          changed = true;
          const text = `Alert: ${alert.symbol} traded ${alert.direction} ${formatPrice(alert.price, spec.digits)}`;
          logs.push(logEntry(text, "info"));
          toast = text;
          return { ...alert, fired: true };
        });
        if (changed) alerts = nextAlerts;

        const keptOrders: PendingOrder[] = [];
        const opened: Position[] = [];
        for (const order of orders) {
          const spec = getSymbol(order.symbol);
          const q = quotes[order.symbol];
          if (!spec || !q) {
            keptOrders.push(order);
            continue;
          }
          const trigger =
            (order.kind === "buy_limit" && q.ask <= order.price) ||
            (order.kind === "sell_limit" && q.bid >= order.price) ||
            (order.kind === "buy_stop" && q.ask >= order.price) ||
            (order.kind === "sell_stop" && q.bid <= order.price);
          if (!trigger) {
            keptOrders.push(order);
            continue;
          }
          const side: Side = order.kind.startsWith("buy") ? "buy" : "sell";
          const fill = side === "buy" ? q.ask : q.bid;
          const trial = [...positions, ...opened];
          const metrics = accountMetrics(trial, quotes, balance, state.leverage);
          const need = marginFor(spec, order.volume, fill, state.leverage, quotes);
          if (need > metrics.free + 1e-4) {
            keptOrders.push(order);
            if (!marginWarned.has(order.ticket)) {
              marginWarned.add(order.ticket);
              changed = true;
              const text = `#${order.ticket} not filled — ${marginMessage(need, metrics.free)}`;
              logs.push(logEntry(text, "error"));
              toast = text;
            }
            continue;
          }
          marginWarned.delete(order.ticket);
          opened.push({
            ticket: order.ticket,
            symbol: order.symbol,
            side,
            volume: order.volume,
            openPrice: roundPx(fill, spec.digits),
            sl: order.sl,
            tp: order.tp,
            openTime: Date.now(),
            comment: order.comment,
          });
          changed = true;
          const text = `#${order.ticket} ${order.kind.replaceAll("_", " ")} filled ${order.volume.toFixed(2)} ${order.symbol} at ${formatPrice(fill, spec.digits)}`;
          logs.push(logEntry(text, "trade"));
          toast = text;
        }
        if (opened.length) positions = [...positions, ...opened];
        if (keptOrders.length !== orders.length || opened.length) orders = keptOrders;

        const still: Position[] = [];
        for (const pos of positions) {
          const spec = getSymbol(pos.symbol);
          const q = quotes[pos.symbol];
          if (!spec || !q) {
            still.push(pos);
            continue;
          }
          if (simulatedProfitOf(pos) !== undefined) {
            still.push(pos);
            continue;
          }
          if (
            pos.comment.startsWith("Vantex") &&
            !isFreshLiveQuote(pos.symbol, q, market.feedStatus)
          ) {
            still.push(pos);
            continue;
          }
          let reason: "sl" | "tp" | null = null;
          let closePx = 0;
          if (pos.side === "buy") {
            if (pos.sl != null && q.bid <= pos.sl) {
              reason = "sl";
              closePx = q.bid;
            } else if (pos.tp != null && q.bid >= pos.tp) {
              reason = "tp";
              closePx = q.bid;
            }
          } else if (pos.sl != null && q.ask >= pos.sl) {
            reason = "sl";
            closePx = q.ask;
          } else if (pos.tp != null && q.ask <= pos.tp) {
            reason = "tp";
            closePx = q.ask;
          }
          if (!reason) {
            still.push(pos);
            continue;
          }
          const profit = profitAtClose(pos, closePx, quotes);
          balance += profit;
          history = [
            dealFrom(pos, roundPx(closePx, spec.digits), profit, reason),
            ...history,
          ].slice(0, 300);
          changed = true;
          const text = `#${pos.ticket} ${pos.symbol} closed by ${reason.toUpperCase()} at ${formatPrice(closePx, spec.digits)} P/L ${formatMoney(profit)}`;
          logs.push(logEntry(text, "trade"));
          toast = text;
        }
        positions = still;

        for (let n = 0; n < 20; n++) {
          const metrics = accountMetrics(positions, quotes, balance, state.leverage);
          if (!(metrics.margin > 0 && metrics.level < STOP_OUT_LEVEL)) break;
          let worstIndex = -1;
          let worst = Number.POSITIVE_INFINITY;
          positions.forEach((pos, index) => {
            const pl = floatingOf(pos, quotes);
            if (pl < worst) {
              worst = pl;
              worstIndex = index;
            }
          });
          if (worstIndex < 0) break;
          const pos = positions[worstIndex];
          const spec = getSymbol(pos.symbol);
          const q = quotes[pos.symbol];
          if (!spec || !q) break;
          const hasSimulatedMark =
            pos.comment.startsWith("Vantex") &&
            typeof pos.simulatedPips === "number" &&
            Number.isFinite(pos.simulatedPips) &&
            typeof pos.simulatedProfit === "number" &&
            Number.isFinite(pos.simulatedProfit);
          const closePx = hasSimulatedMark
            ? simulatedPriceFromPips(pos, spec, pos.simulatedPips!)
            : pos.side === "buy"
              ? q.bid
              : q.ask;
          const profit = hasSimulatedMark
            ? pos.simulatedProfit!
            : profitAtClose(pos, closePx, quotes);
          balance += profit;
          history = [
            dealFrom(pos, roundPx(closePx, spec.digits), profit, "stopout"),
            ...history,
          ].slice(0, 300);
          positions = positions.filter((_, index) => index !== worstIndex);
          changed = true;
          const text = `Stop out #${pos.ticket} ${pos.symbol} at ${formatPrice(closePx, spec.digits)} P/L ${formatMoney(profit)}`;
          logs.push(logEntry(text, "error"));
          toast = text;
        }

        if (!changed) return;
        set({
          positions,
          orders,
          balance,
          history,
          alerts,
          toast: toast ?? get().toast,
          journal: [...logs, ...get().journal].slice(0, 200),
        });
      },
    }),
    {
      name: TERMINAL_STORAGE_KEY,
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? memoryStorage : localStorage,
      ),
      partialize: (s) => ({
        symbol: s.symbol,
        timeframe: s.timeframe,
        chartType: s.chartType,
        tool: s.tool,
        indicators: s.indicators,
        showWatch: s.showWatch,
        showNav: s.showNav,
        showToolbox: s.showToolbox,
        oneClick: s.oneClick,
        leverage: s.leverage,
        balance: s.balance,
        paperFundsTransactions: s.paperFundsTransactions,
        ticketSeq: s.ticketSeq,
        positions: s.positions,
        orders: s.orders,
        history: s.history,
        journal: s.journal,
        alerts: s.alerts,
        vantexBot: s.vantexBot,
        hlines: s.hlines,
        volumeBySymbol: s.volumeBySymbol,
        toolboxTab: s.toolboxTab,
        lineSeq: s.lineSeq,
      }),
    },
  ),
);

function labelOfIndicator(key: keyof Indicators): string {
  if (key === "sma") return "SMA 20";
  if (key === "ema") return "EMA 50";
  if (key === "bb") return "Bollinger Bands";
  if (key === "rsi") return "RSI 14";
  return "MACD";
}

export function useMarketRev(): number {
  return useSyncExternalStore(market.subscribe, market.getRev, () => 0);
}
