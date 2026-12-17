import { formatMoney, formatPrice, normalizeVolume, roundPx } from "./math.ts";
import {
  interpolatePips,
  randomClosePips,
  randomTradeSide,
  randomWalkPips,
  simulatedPriceFromPips,
} from "./simulated-execution.ts";
import { getSymbol, pipSizeOf } from "./symbols.ts";
import type { LiveQuotesSnapshot } from "./live-quotes.server";
import type { SharedPaperAccount, VantexBotState } from "./shared-account.ts";
import type { HistoryDeal, JournalEntry, Position, Quote, Side } from "./types.ts";
import { accountMetrics, dealFrom, marginFor, marginMessage, profitAtClose } from "./trading.ts";

export const VANTEX_TICK_MS = 2_000;
export const VANTEX_CLOSE_DURATION_MS = 8_000;
export const VANTEX_WIN_TARGET = 10;
export const VANTEX_MAX_CLOSED_TRADES = 12;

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
  const price = getSymbol(deal.symbol);
  const closePrice = price ? formatPrice(deal.closePrice, price.digits) : String(deal.closePrice);
  const pips = price
    ? ((deal.closePrice - deal.openPrice) * (deal.side === "buy" ? 1 : -1)) / pipSizeOf(price)
    : null;
  const event = `${deal.profit > 0 ? "WIN" : "LOSS"} #${deal.ticket} · ${externallyClosed ? "closed in another app" : `simulated close ${closePrice}`} · ${pips?.toFixed(1) ?? "—"} pips · ${formatMoney(deal.profit)} net`;
  let nextBot = withEvent(
    {
      ...bot,
      wins,
      losses,
      closes,
      ticket: null,
      openedAt: null,
      stopAfterClose: false,
      simulation: null,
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

  if (wins >= VANTEX_WIN_TARGET) {
    nextBot = {
      ...nextBot,
      running: false,
      status: `Run goal reached: ${VANTEX_WIN_TARGET} profitable closes. Bot stopped.`,
    };
  } else if (closes >= VANTEX_MAX_CLOSED_TRADES) {
    nextBot = {
      ...nextBot,
      running: false,
      status: `Run limit reached after ${VANTEX_MAX_CLOSED_TRADES} closed trades.`,
    };
  } else if (bot.stopAfterClose) {
    nextBot = {
      ...nextBot,
      running: false,
      status: "Bot stopped after closing its active paper trade.",
    };
  } else {
    nextBot = {
      ...nextBot,
      status: `Closed trade ${closes}/${VANTEX_MAX_CLOSED_TRADES}. Waiting for the next app poll.`,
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
  let bot = { ...currentBot, lastTickAt: now };
  const vantexPositions = account.positions.filter((position) =>
    position.comment.startsWith("Vantex"),
  );
  if (vantexPositions.length > 1) {
    return stopRun(account, bot, "Bot paused: more than one Vantex position is open.", now);
  }

  let position =
    bot.ticket == null ? undefined : account.positions.find((item) => item.ticket === bot.ticket);
  if (!position && bot.ticket != null) {
    const closedDeal = account.history.find(
      (deal) => deal.ticket === bot.ticket && deal.comment.startsWith("Vantex"),
    );
    if (closedDeal) return recordClose(account, bot, closedDeal, now, true);
    return stopRun(account, bot, `Bot paused: active Vantex trade #${bot.ticket} is missing.`, now);
  }
  if (!position && bot.ticket == null && vantexPositions[0]) {
    position = vantexPositions[0];
    bot = withEvent(
      { ...bot, ticket: position.ticket, openedAt: position.openTime, simulation: null },
      `Resumed Vantex trade #${position.ticket}.`,
      now,
    );
  }

  if (position) {
    const spec = getSymbol(position.symbol);
    if (!spec)
      return stopRun(
        account,
        bot,
        `Bot paused: no symbol specification for ${position.symbol}.`,
        now,
      );

    let simulation = bot.simulation;
    if (simulation?.ticket !== position.ticket) {
      simulation = {
        ticket: position.ticket,
        startedAt: now,
        targetPips: randomClosePips(position, spec, VANTEX_CLOSE_DURATION_MS, random),
        randomWalk: position.symbol === "XAUUSD",
        currentPips: 0,
      };
    } else if (pausedDuration > 0) {
      simulation = { ...simulation, startedAt: simulation.startedAt + pausedDuration };
    }

    const progress = Math.min(
      1,
      Math.max(0, (now - simulation.startedAt) / VANTEX_CLOSE_DURATION_MS),
    );
    const currentPips = bot.stopAfterClose
      ? simulation.currentPips
      : simulation.randomWalk && progress < 1
        ? randomWalkPips(position, spec, simulation.currentPips, VANTEX_TICK_MS, random)
        : interpolatePips(simulation.targetPips, progress);
    const closePrice = simulatedPriceFromPips(position, spec, currentPips);
    const currentProfit = profitAtClose(position, closePrice, quotes);
    const markedPosition = {
      ...position,
      simulatedPips: currentPips,
      simulatedProfit: currentProfit,
    };
    const nextPositions = account.positions.map((item) =>
      item.ticket === position.ticket ? markedPosition : item,
    );
    bot = { ...bot, simulation: { ...simulation, currentPips } };
    let nextAccount: SharedPaperAccount = {
      ...account,
      positions: nextPositions,
      vantexBot: bot,
    };

    if (bot.stopAfterClose || progress >= 1) {
      const deal = {
        ...dealFrom(markedPosition, roundPx(closePrice, spec.digits), currentProfit, "close"),
        closeTime: now,
      };
      nextAccount = {
        ...nextAccount,
        positions: nextAccount.positions.filter((item) => item.ticket !== position.ticket),
        balance: nextAccount.balance + currentProfit,
        history: [deal, ...nextAccount.history].slice(0, 300),
      };
      return recordClose(nextAccount, bot, deal, now, false);
    }
    return nextAccount;
  }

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
      `Waiting for a fresh live Biquote quote for ${symbol}. Vantex will not use simulated quotes.`;
    return {
      ...account,
      vantexBot: { ...bot, status: reason },
    };
  }

  let side: Side | null;
  if (symbol === "XAUUSD") {
    side = randomTradeSide(random);
  } else if (
    typeof quote.dayChangePercent === "number" &&
    Number.isFinite(quote.dayChangePercent) &&
    quote.dayChangePercent !== 0
  ) {
    side = quote.dayChangePercent > 0 ? "buy" : "sell";
  } else {
    return {
      ...account,
      vantexBot: { ...bot, status: "Waiting for a directional daily price change." },
    };
  }

  const spec = getSymbol(symbol);
  const volume = normalizeVolume(bot.volume);
  if (!spec || volume === null) {
    return stopRun(account, bot, "Bot paused: symbol or lot size is invalid.", now);
  }
  const fill = side === "buy" ? quote.ask : quote.bid;
  const direction = side === "buy" ? 1 : -1;
  const metrics = accountMetrics(account.positions, quotes, account.balance, account.leverage);
  const need = marginFor(spec, volume, fill, account.leverage, quotes);
  if (need > metrics.free + 1e-6) {
    return stopRun(account, bot, `Bot paused: ${marginMessage(need, metrics.free)}`, now);
  }

  const ticket = account.ticketSeq;
  const positionToOpen: Position = {
    ticket,
    symbol,
    side,
    volume,
    openPrice: roundPx(fill, spec.digits),
    sl: roundPx(fill * (1 - direction * STOP_DISTANCE), spec.digits),
    tp: roundPx(fill * (1 + direction * TARGET_DISTANCE), spec.digits),
    openTime: now,
    comment: "Vantex paper bot",
    simulatedPips: 0,
    simulatedProfit: 0,
  };
  const simulation = {
    ticket,
    startedAt: now,
    targetPips: randomClosePips(positionToOpen, spec, VANTEX_CLOSE_DURATION_MS, random),
    randomWalk: symbol === "XAUUSD",
    currentPips: 0,
  };
  const text = `OPEN ${side.toUpperCase()} ${symbol} · ${volume.toFixed(2)} lots · random simulated close`;
  bot = withEvent(
    {
      ...bot,
      ticket,
      openedAt: now,
      simulation,
      status: `${side.toUpperCase()} ${symbol} opened on live quotes. Simulated exits can win or lose.`,
    },
    text,
    now,
  );
  return {
    ...account,
    ticketSeq: ticket + 1,
    positions: [...account.positions, positionToOpen],
    journal: withJournal(
      account,
      `#${ticket} ${side} ${volume.toFixed(2)} ${symbol} opened by Vantex.`,
      "trade",
      now,
    ),
    vantexBot: bot,
  };
}

export function startVantexBot(
  account: SharedPaperAccount,
  symbol: string,
  volume: number,
  now = Date.now(),
): SharedPaperAccount {
  if (account.vantexBot.running) return account;
  const activePosition = account.positions.find((position) =>
    position.comment.startsWith("Vantex"),
  );
  const bot: VantexBotState = {
    running: true,
    symbol,
    volume,
    status:
      "Bot runs while a connected app is active and pauses when the phone suspends or closes all apps.",
    wins: 0,
    losses: 0,
    closes: 0,
    ticket: activePosition?.ticket ?? null,
    openedAt: activePosition?.openTime ?? null,
    stopAfterClose: false,
    simulation: null,
    lastTickAt: 0,
    events: [{ time: now, text: `Bot started · live-quote paper cycles on ${symbol}.` }],
  };
  return { ...account, vantexBot: bot };
}

export function stopVantexBot(account: SharedPaperAccount, now = Date.now()): SharedPaperAccount {
  const bot = account.vantexBot;
  if (!bot.running) return account;
  const activePosition = account.positions.find((position) =>
    position.comment.startsWith("Vantex"),
  );
  const status = activePosition
    ? "Stop requested. Vantex will close the active trade at its current simulated P/L."
    : "Bot stopped. No Vantex trade was open.";
  return {
    ...account,
    vantexBot: withEvent(
      {
        ...bot,
        running: activePosition !== undefined,
        stopAfterClose: activePosition !== undefined,
        status,
      },
      status,
      now,
    ),
  };
}
