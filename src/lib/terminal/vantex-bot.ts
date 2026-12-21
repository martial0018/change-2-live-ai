import { formatMoney, formatPrice, normalizeVolume, roundPx } from "./math.ts";
import {
  interpolatePips,
  randomClosePips,
  randomWalkPips,
  simulatedPriceFromPips,
} from "./simulated-execution.ts";
import { getSymbol, pipSizeOf } from "./symbols.ts";
import type { LiveQuotesSnapshot } from "./live-quotes.server";
import {
  DEFAULT_VANTEX_POSITION_LIMIT,
  MAX_HISTORY_DEALS,
} from "./shared-account.ts";
import type { SharedPaperAccount, VantexBotState } from "./shared-account.ts";
import type { HistoryDeal, JournalEntry, Position, Quote, Side } from "./types.ts";
import { accountMetrics, dealFrom, marginFor, marginMessage, profitAtClose } from "./trading.ts";

export const VANTEX_TICK_MS = 500;
export const VANTEX_CLOSE_DURATION_MS = 8_000;
export const VANTEX_ENTRY_INTERVAL_MS = 2_000;

const STOP_DISTANCE = 0.0035;
const TARGET_DISTANCE = 0.007;
const LIVE_QUOTE_MAX_AGE_MS = 15_000;

function withEvent(bot: VantexBotState, text: string, time: number): VantexBotState {
  return { ...bot, events: [{ time, text }, ...bot.events].slice(0, 6) };
}

function withJournal(
  account: SharedPaperAccount,
  text: string,
  level: JournalEntry["level"],
  time: number,
): JournalEntry[] {
  return [{ time, text, level }, ...account.journal].slice(0, 200);
}

function quoteBookFrom(snapshot: LiveQuotesSnapshot): Record<string, Quote> {
  const quotes: Record<string, Quote> = {};
  for (const [symbol, quote] of Object.entries(snapshot.quotes)) {
    if (quote) quotes[symbol] = quote;
  }
  return quotes;
}

function stopRun(
  account: SharedPaperAccount,
  bot: VantexBotState,
  status: string,
  time: number,
): SharedPaperAccount {
  const nextBot = withEvent(
    {
      ...bot,
      running: false,
      stopAfterClose: false,
      status,
      lastTickAt: time,
    },
    status,
    time,
  );
  return { ...account, vantexBot: nextBot };
}

function recordClose(
  account: SharedPaperAccount,
  bot: VantexBotState,
  deal: HistoryDeal,
  time: number,
  externallyClosed: boolean,
): SharedPaperAccount {
  const wins = bot.wins + (deal.profit > 0 ? 1 : 0);
  const losses = bot.losses + (deal.profit > 0 ? 0 : 1);
  const closes = bot.closes + 1;
  const activePositions = bot.activePositions.filter((position) => position.ticket !== deal.ticket);
  const stoppedAfterClose = bot.stopAfterClose && activePositions.length === 0;
  const price = getSymbol(deal.symbol);
  const closePrice = price ? formatPrice(deal.closePrice, price.digits) : String(deal.closePrice);
  const pips = price
    ? ((deal.closePrice - deal.openPrice) * (deal.side === "buy" ? 1 : -1)) / pipSizeOf(price)
    : null;
  const event = `${deal.profit > 0 ? "WIN" : "LOSS"} #${deal.ticket} · ${externallyClosed ? "closed in another app" : `close ${closePrice}`} · ${pips?.toFixed(1) ?? "—"} pips · ${formatMoney(deal.profit)} net`;
  let nextBot = withEvent(
    {
      ...bot,
      wins,
      losses,
      closes,
      activePositions,
      stopAfterClose: bot.stopAfterClose && !stoppedAfterClose,
    },
    event,
    time,
  );
  let nextAccount = {
    ...account,
    vantexBot: nextBot,
    journal: externallyClosed
      ? account.journal
      : withJournal(
          account,
          `#${deal.ticket} closed at ${closePrice} P/L ${formatMoney(deal.profit)}`,
          "trade",
          time,
        ),
  };

  if (stoppedAfterClose) {
    nextBot = {
      ...nextBot,
      running: false,
      stopAfterClose: false,
      status: "Bot stopped after closing its active positions.",
    };
  } else if (bot.stopAfterClose) {
    nextBot = {
      ...nextBot,
      status: `Stop requested. Closing ${activePositions.length} remaining Vantex position${activePositions.length === 1 ? "" : "s"}.`,
    };
  } else {
    nextBot = {
      ...nextBot,
      status: `Trade ${closes} closed. Bot is running; waiting for the next cycle.`,
    };
  }
  nextAccount = { ...nextAccount, vantexBot: nextBot };
  return nextAccount;
}

export function advanceVantexBotTick(
  account: SharedPaperAccount,
  snapshot: LiveQuotesSnapshot,
  now = Date.now(),
  random: () => number = Math.random,
): SharedPaperAccount | null {
  const currentBot = account.vantexBot;
  if (!currentBot.running || now - currentBot.lastTickAt < VANTEX_TICK_MS) return null;

  const quotes = quoteBookFrom(snapshot);
  const elapsedSinceTick = now - currentBot.lastTickAt;
  const pausedDuration = Math.max(0, elapsedSinceTick - VANTEX_TICK_MS);
  const entryQuote = quotes[currentBot.symbol];
  const hasFreshEntryQuote =
    snapshot.connected &&
    entryQuote !== undefined &&
    entryQuote.time > 0 &&
    Math.abs(now - entryQuote.time) <= LIVE_QUOTE_MAX_AGE_MS;
  const previousMid =
    now - currentBot.lastTickAt > LIVE_QUOTE_MAX_AGE_MS
      ? null
      : currentBot.lastObservedMid;
  let bot = {
    ...currentBot,
    lastTickAt: now,
    ...(hasFreshEntryQuote && entryQuote
      ? { lastObservedMid: (entryQuote.bid + entryQuote.ask) / 2 }
      : {}),
  };
  const vantexPositions = account.positions.filter((position) =>
    position.comment.startsWith("Vantex"),
  );
  if (vantexPositions.length > bot.positionLimit) {
    return stopRun(
      account,
      bot,
      `Bot paused: ${vantexPositions.length} Vantex positions are open, above its limit of ${bot.positionLimit}.`,
      now,
    );
  }

  let nextAccount = account;
  let externallyClosed = false;
  for (const trackedPosition of bot.activePositions) {
    if (account.positions.some((position) => position.ticket === trackedPosition.ticket)) continue;
    const closedDeal = account.history.find(
      (deal) => deal.ticket === trackedPosition.ticket && deal.comment.startsWith("Vantex"),
    );
    if (!closedDeal) {
      return stopRun(
        nextAccount,
        bot,
        `Bot paused: active Vantex trade #${trackedPosition.ticket} is missing.`,
        now,
      );
    }
    nextAccount = recordClose(nextAccount, bot, closedDeal, now, true);
    bot = nextAccount.vantexBot;
    externallyClosed = true;
  }
  if (externallyClosed || !bot.running) return nextAccount;

  const activePositions = nextAccount.positions.filter((position) =>
    position.comment.startsWith("Vantex"),
  );
  if (bot.stopAfterClose && activePositions.length === 0) {
    return stopRun(nextAccount, bot, "Bot stopped. No Vantex positions were open.", now);
  }

  const trackedPositions = activePositions.map((position) => {
    const tracked = bot.activePositions.find((item) => item.ticket === position.ticket);
    return tracked ?? { ticket: position.ticket, startedAt: null, targetPips: null };
  });
  const nextPositions = nextAccount.positions.filter(
    (position) => !position.comment.startsWith("Vantex"),
  );
  let nextBalance = nextAccount.balance;
  let nextHistory = nextAccount.history;
  const dealsToClose: HistoryDeal[] = [];
  const updatedTracks: VantexBotState["activePositions"] = [];

  for (const position of activePositions) {
    const spec = getSymbol(position.symbol);
    if (!spec)
      return stopRun(
        nextAccount,
        bot,
        `Bot paused: no symbol specification for ${position.symbol}.`,
        now,
      );

    const tracked = trackedPositions.find((item) => item.ticket === position.ticket);
    let startedAt = tracked ? (tracked.startedAt ?? now) : position.openTime;
    if (pausedDuration > 0) startedAt += pausedDuration;
    const targetPips =
      tracked?.targetPips ??
      randomClosePips(position, spec, VANTEX_CLOSE_DURATION_MS, random);
    const progress = Math.min(
      1,
      Math.max(0, (now - startedAt) / VANTEX_CLOSE_DURATION_MS),
    );
    let currentPips: number;
    if (bot.stopAfterClose && typeof position.simulatedPips === "number") {
      currentPips = position.simulatedPips;
    } else if (progress >= 1) {
      currentPips = targetPips;
    } else {
      const storedPips =
        typeof position.simulatedPips === "number" ? position.simulatedPips : 0;
      const walkedPips = randomWalkPips(
        position,
        spec,
        storedPips,
        elapsedSinceTick,
        random,
      );
      const guidedPips = interpolatePips(targetPips, progress);
      currentPips =
        Math.round((walkedPips + (guidedPips - walkedPips) * 0.12) * 10) / 10;
    }
    const closePrice = simulatedPriceFromPips(position, spec, currentPips);
    updatedTracks.push({ ticket: position.ticket, startedAt, targetPips });

    const quote = quotes[position.symbol];
    if (
      !snapshot.connected ||
      !quote ||
      quote.time <= 0 ||
      Math.abs(now - quote.time) > LIVE_QUOTE_MAX_AGE_MS
    ) {
      nextPositions.push(position);
      if (bot.stopAfterClose) {
        bot = {
          ...bot,
          status: "Stop requested; waiting for a fresh live quote to close active positions.",
        };
      }
      continue;
    }

    const currentProfit = profitAtClose(position, closePrice, quotes);
    const markedPosition = {
      ...position,
      simulatedPips: currentPips,
      simulatedProfit: currentProfit,
    };

    if (bot.stopAfterClose || progress >= 1) {
      const deal = {
        ...dealFrom(markedPosition, closePrice, currentProfit, "close"),
        closeTime: now,
      };
      nextBalance += currentProfit;
      nextHistory = [deal, ...nextHistory].slice(0, MAX_HISTORY_DEALS);
      dealsToClose.push(deal);
    } else {
      nextPositions.push(markedPosition);
    }
  }

  bot = { ...bot, activePositions: updatedTracks };
  nextAccount = {
    ...nextAccount,
    positions: nextPositions,
    balance: nextBalance,
    history: nextHistory,
    vantexBot: bot,
  };
  for (const deal of dealsToClose) {
    nextAccount = recordClose(nextAccount, nextAccount.vantexBot, deal, now, false);
  }
  if (dealsToClose.length > 0 || !nextAccount.vantexBot.running) return nextAccount;

  bot = nextAccount.vantexBot;

  const symbol = bot.symbol;
  const quote = quotes[symbol];
  if (
    !snapshot.connected ||
    !quote ||
    quote.time <= 0 ||
    Math.abs(now - quote.time) > LIVE_QUOTE_MAX_AGE_MS
  ) {
    const reason =
      snapshot.error ??
      `Waiting for a fresh live Biquote quote for ${symbol}. Vantex requires live quotes.`;
    return {
      ...nextAccount,
      vantexBot: { ...bot, status: reason },
    };
  }

  let side: Side | null = null;
  const mid = (quote.bid + quote.ask) / 2;
  const movement = previousMid === null ? 0 : mid - previousMid;
  if (movement > 0) {
    side = "buy";
  } else if (movement < 0) {
    side = "sell";
  } else if (
    previousMid === null &&
    typeof quote.dayChangePercent === "number" &&
    Number.isFinite(quote.dayChangePercent) &&
    quote.dayChangePercent !== 0
  ) {
    side = quote.dayChangePercent > 0 ? "buy" : "sell";
  }
  if (!side) {
    return {
      ...nextAccount,
      vantexBot: { ...bot, status: "Waiting for a short-term live price move." },
    };
  }

  const openSide = activePositions[0]?.side;
  if (openSide && side !== openSide) {
    return {
      ...nextAccount,
      vantexBot: {
        ...bot,
        status: `Waiting for a ${openSide.toUpperCase()} signal while Vantex positions remain open.`,
      },
    };
  }

  const spec = getSymbol(symbol);
  const volume = normalizeVolume(bot.volume);
  if (!spec || volume === null) {
    return stopRun(account, bot, "Bot paused: symbol or lot size is invalid.", now);
  }
  if (bot.activePositions.length >= bot.positionLimit) return nextAccount;
  const newestOpenTime = activePositions.reduce(
    (latest, position) => Math.max(latest, position.openTime),
    bot.lastEntryAt ?? 0,
  );
  if (
    bot.lastEntryAt !== null &&
    now - newestOpenTime < VANTEX_ENTRY_INTERVAL_MS
  ) {
    return {
      ...nextAccount,
      vantexBot: {
        ...bot,
        status: "Staging the next position; entries are spaced about 2 seconds apart.",
      },
    };
  }

  const fill = side === "buy" ? quote.ask : quote.bid;
  const direction = side === "buy" ? 1 : -1;
  const metrics = accountMetrics(
    nextAccount.positions,
    quotes,
    nextAccount.balance,
    nextAccount.leverage,
  );
  const need = marginFor(spec, volume, fill, nextAccount.leverage, quotes);
  if (need > metrics.free + 1e-6) {
    return {
      ...nextAccount,
      vantexBot: {
        ...bot,
        status: `Waiting for available margin: ${marginMessage(need, metrics.free)}`,
      },
    };
  }

  const ticket = nextAccount.ticketSeq;
  const positionToOpen: Position = {
    ticket,
    symbol,
    side,
    volume,
    openPrice: roundPx(fill, spec.digits),
    sl: roundPx(fill * (1 - direction * STOP_DISTANCE), spec.digits),
    tp: roundPx(fill * (1 + direction * TARGET_DISTANCE), spec.digits),
    openTime: now,
    comment: "Vantex AI bot",
    simulatedPips: 0,
    simulatedProfit: 0,
  };
  const targetPips = randomClosePips(
    positionToOpen,
    spec,
    VANTEX_CLOSE_DURATION_MS,
    random,
  );
  const activePosition = { ticket, startedAt: now, targetPips };
  const activePositionCount = bot.activePositions.length + 1;
  const text = `OPEN ${side.toUpperCase()} ${symbol} · ${volume.toFixed(2)} lots · Vantex position ${activePositionCount}/${bot.positionLimit}`;
  bot = withEvent(
    {
      ...bot,
      activePositions: [...bot.activePositions, activePosition],
      lastEntryAt: now,
      status: `${activePositionCount} of ${bot.positionLimit} Vantex positions open.`,
    },
    text,
    now,
  );
  nextAccount = {
    ...nextAccount,
    ticketSeq: ticket + 1,
    positions: [...nextAccount.positions, positionToOpen],
    journal: withJournal(
      nextAccount,
      `#${ticket} ${side} ${volume.toFixed(2)} ${symbol} opened by Vantex.`,
      "trade",
      now,
    ),
    vantexBot: bot,
  };
  return nextAccount;
}

export function startVantexBot(
  account: SharedPaperAccount,
  symbol: string,
  volume: number,
  positionLimit = DEFAULT_VANTEX_POSITION_LIMIT,
  now = Date.now(),
): SharedPaperAccount {
  if (account.vantexBot.running) return account;
  const activePositions = account.positions.filter((position) =>
    position.comment.startsWith("Vantex"),
  );
  const lastEntryAt = activePositions.reduce(
    (latest, position) => Math.max(latest, position.openTime),
    0,
  );
  const bot: VantexBotState = {
    outcomeModel: "simulated_75",
    running: true,
    symbol,
    volume,
    positionLimit,
    status:
      "Bot runs while a connected app is active and pauses when the phone suspends or closes all apps.",
    wins: 0,
    losses: 0,
    closes: 0,
    activePositions: activePositions.map((position) => ({
      ticket: position.ticket,
      startedAt: null,
      targetPips: null,
    })),
    lastEntryAt: activePositions.length > 0 ? lastEntryAt : null,
    lastObservedMid: null,
    stopAfterClose: false,
    lastTickAt: 0,
    events: [
      { time: now, text: `Bot started · up to ${positionLimit} positions on ${symbol}.` },
    ],
  };
  return { ...account, vantexBot: bot };
}

export function stopVantexBot(account: SharedPaperAccount, now = Date.now()): SharedPaperAccount {
  const bot = account.vantexBot;
  if (!bot.running) return account;
  const activePositions = account.positions.filter((position) =>
    position.comment.startsWith("Vantex"),
  );
  const status = activePositions.length > 0
    ? `Stop requested. Vantex will close ${activePositions.length} active position${activePositions.length === 1 ? "" : "s"} at current P/L.`
    : "Bot stopped. No Vantex trade was open.";
  return {
    ...account,
    vantexBot: withEvent(
      {
        ...bot,
        running: activePositions.length > 0,
        stopAfterClose: activePositions.length > 0,
        status,
      },
      status,
      now,
    ),
  };
}
