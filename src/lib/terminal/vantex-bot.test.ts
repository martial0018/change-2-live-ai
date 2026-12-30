import assert from "node:assert/strict";
import test from "node:test";
import {
  createStoppedVantexBot,
  sharedPaperAccountSchema,
  type SharedPaperAccount,
} from "./shared-account.ts";
import {
  advanceVantexBotTick as advanceVantexBotTickImpl,
  projectVantexPositionMarks,
  startVantexBot,
  stopVantexBot,
  VANTEX_ENTRY_INTERVAL_MS,
  VANTEX_TICK_MS,
} from "./vantex-bot.ts";
import { MARKET_PRICE_TICK_INTERVAL_MS } from "./market-timing.ts";
import type { LiveQuotesSnapshot } from "./live-quotes.server.ts";
import { dealFrom, floatingOf, profitAtClose } from "./trading.ts";
import type { Position } from "./types.ts";

const account: SharedPaperAccount = {
  balance: 10_000,
  leverage: 100,
  paperFundsTransactions: [],
  ticketSeq: 100_001,
  positions: [],
  orders: [],
  history: [],
  journal: [],
  alerts: [],
  vantexBot: createStoppedVantexBot(),
};

function advanceVantexBotTick(
  account: SharedPaperAccount,
  quotes: LiveQuotesSnapshot,
  now: number,
  random: () => number = () => 0.5,
): SharedPaperAccount | null {
  return advanceVantexBotTickImpl(account, quotes, now, random);
}

function snapshot(
  time: number,
  mid = 1.08 + time * 0.00000002,
  dayChangePercent = 0.25,
): LiveQuotesSnapshot {
  return {
    source: "Biquote",
    connected: true,
    quotes: {
      EURUSD: {
        bid: mid - 0.00005,
        ask: mid + 0.00005,
        time,
        dayChangePercent,
      },
    },
    unavailable: [],
    error: null,
  };
}

test("inactive bot does not change the account", () => {
  assert.equal(advanceVantexBotTick(account, snapshot(2_000), 2_000), null);
});

test("BUY and SELL simulated price and P/L marks share the market tick cadence", () => {
  assert.equal(VANTEX_TICK_MS, MARKET_PRICE_TICK_INTERVAL_MS);

  const started = startVantexBot(account, "EURUSD", 0.01, 2, 10_000);
  const positions: Position[] = [
    { ticket: 1, side: "buy" as const, openPrice: 1.08 },
    { ticket: 2, side: "sell" as const, openPrice: 1.08 },
  ].map(({ ticket, side, openPrice }) => ({
    ticket,
    symbol: "EURUSD",
    side,
    volume: 0.01,
    openPrice,
    sl: null,
    tp: null,
    openTime: 10_000,
    comment: "Vantex AI bot",
    simulatedPips: 0,
    simulatedProfit: 0,
  }));
  const state: SharedPaperAccount = {
    ...started,
    positions,
    vantexBot: {
      ...started.vantexBot,
      activePositions: positions.map(({ ticket }) => ({
        ticket,
        startedAt: 10_000,
        targetPips: 1_000,
        simulatedMidOffset: null,
      })),
      lastEntryAt: 10_000,
      lastObservedMid: 1.08,
      simulatedMid: 1.08,
      lastTickAt: 10_000,
    },
  };
  const liveQuote = snapshot(10_001, 1.0801).quotes.EURUSD;
  assert.ok(liveQuote);
  const displayed = projectVantexPositionMarks(
    positions,
    state.vantexBot,
    { EURUSD: liveQuote },
    10_001,
  );
  assert.ok(displayed[0].simulatedPips! > 0);
  assert.ok(displayed[0].simulatedProfit! > 0);
  assert.ok(displayed[1].simulatedPips! < 0);
  assert.ok(displayed[1].simulatedProfit! < 0);

  const nextTickAt = 10_000 + MARKET_PRICE_TICK_INTERVAL_MS;
  assert.equal(
    advanceVantexBotTickImpl(
      state,
      snapshot(nextTickAt - 1, 1.0801),
      nextTickAt - 1,
      () => 0.5,
    ),
    null,
  );

  const updated = advanceVantexBotTickImpl(
    state,
    snapshot(nextTickAt, 1.0801),
    nextTickAt,
    () => 0.5,
  );
  assert.ok(updated);
  assert.equal(updated.positions.length, 2);
  assert.ok(updated.positions.every((position) => position.simulatedPips !== 0));
  assert.ok(updated.positions.every((position) => position.simulatedProfit !== 0));
});

test("winning bot trades start negative, turn positive, and record the simulated close", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000);
  assert.ok(opened);
  assert.equal(opened.positions.length, 1);
  assert.equal(opened.positions[0].comment, "Vantex AI bot");
  assert.equal(opened.vantexBot.activePositions[0].ticket, opened.positions[0].ticket);
  const openedPosition = opened.positions[0];
  assert.ok(openedPosition.simulatedProfit !== undefined && openedPosition.simulatedProfit < 0);

  const beforeNextTick = 2_000 + VANTEX_TICK_MS - 1;
  assert.equal(
    advanceVantexBotTick(opened, snapshot(beforeNextTick), beforeNextTick),
    null,
  );

  const secondTickAt = 2_000 + VANTEX_TICK_MS;
  const secondTick = advanceVantexBotTick(
    opened,
    snapshot(secondTickAt),
    secondTickAt,
  );
  assert.ok(secondTick);
  let latest = secondTick;
  let turnedPositive = latest.positions.some(
    (position) => (position.simulatedProfit ?? 0) > 0,
  );
  for (
    let time = secondTickAt + VANTEX_TICK_MS;
    time < 10_000;
    time += VANTEX_TICK_MS
  ) {
    const next = advanceVantexBotTick(latest, snapshot(time), time);
    assert.ok(next);
    if (next.positions.some((position) => (position.simulatedProfit ?? 0) > 0)) {
      turnedPositive = true;
    }
    latest = next;
  }
  const closeAt = latest.vantexBot.lastTickAt + VANTEX_TICK_MS;
  const closeSnapshot = snapshot(closeAt);
  const closeQuote = closeSnapshot.quotes.EURUSD;
  assert.ok(closeQuote);
  const closed = advanceVantexBotTick(latest, closeSnapshot, closeAt);
  assert.ok(closed);
  assert.equal(closed.positions.length, 0);
  assert.equal(closed.history[0].reason, "close");
  assert.ok(turnedPositive);
  assert.ok(closed.history[0].profit > 0);
  const simulatedMid = closed.vantexBot.simulatedMid;
  assert.ok(simulatedMid);
  assert.equal(
    closed.history[0].closePrice,
    Math.round((simulatedMid - (closeQuote.ask - closeQuote.bid) / 2) * 100_000) / 100_000,
  );
  assert.equal(
    closed.history[0].profit,
    Math.round(
      profitAtClose(openedPosition, closed.history[0].closePrice, { EURUSD: closeQuote }) *
        100,
    ) / 100,
  );
  assert.equal(closed.vantexBot.closes, 1);
  assert.equal(closed.vantexBot.wins, 1);
  assert.equal(closed.vantexBot.running, true);
});

test("new simulated trades use a 300-pip profit target", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000);
  assert.ok(opened);

  const position = opened.positions[0];
  assert.ok(position);
  assert.ok(position.tp !== null);
  assert.equal(Math.round(Math.abs(position.tp - position.openPrice) / 0.0001), 300);
  assert.equal(opened.vantexBot.activePositions[0]?.targetPips, 300);
});

test("new BTC trades use a 3000-pip target", () => {
  const started = startVantexBot(account, "BTCUSD", 0.01, 1, 1_000);
  const btcSnapshot: LiveQuotesSnapshot = {
    ...snapshot(2_000),
    quotes: {
      BTCUSD: {
        bid: 67_499.99,
        ask: 67_500.01,
        time: 2_000,
        dayChangePercent: 0.25,
      },
    },
  };
  const opened = advanceVantexBotTick(started, btcSnapshot, 2_000);
  assert.ok(opened);

  const position = opened.positions[0];
  assert.ok(position);
  assert.ok(position.tp !== null);
  assert.equal(Math.round(Math.abs(position.tp - position.openPrice) / 0.01), 3_000);
  assert.equal(opened.vantexBot.activePositions[0]?.targetPips, 3_000);
});

test("BUY and SELL entries use the live quote even when simulated price has drifted", () => {
  const btcSnapshot: LiveQuotesSnapshot = {
    ...snapshot(2_000),
    quotes: {
      BTCUSD: {
        bid: 67_499.99,
        ask: 67_500.01,
        time: 2_000,
        dayChangePercent: 0.25,
      },
    },
  };
  const btcQuote = btcSnapshot.quotes.BTCUSD;
  assert.ok(btcQuote);
  const cases = [
    { randomValue: 0, side: "buy" as const, expectedPrice: 67_500.01 },
    { randomValue: 0.99, side: "sell" as const, expectedPrice: 67_499.99 },
  ];

  for (const { randomValue, side, expectedPrice } of cases) {
    const started = startVantexBot(account, "BTCUSD", 0.01, 1, 1_000);
    const drifted = {
      ...started,
      vantexBot: {
        ...started.vantexBot,
        simulatedMid: 67_700,
        lastObservedMid: side === "buy" ? 67_499 : 67_501,
      },
    };
    const opened = advanceVantexBotTick(
      drifted,
      btcSnapshot,
      2_000,
      () => randomValue,
    );
    assert.ok(opened);
    assert.equal(opened.positions[0]?.side, side);
    assert.equal(opened.positions[0]?.openPrice, expectedPrice);
    const displayed = projectVantexPositionMarks(
      opened.positions,
      opened.vantexBot,
      { BTCUSD: btcQuote },
      2_000,
    );
    assert.equal(displayed[0]?.simulatedProfit, opened.positions[0]?.simulatedProfit);
  }
});

test("new bot trades immediately show the spread as a floating loss", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000);
  assert.ok(opened);

  const position = opened.positions[0];
  assert.ok(position);
  assert.ok(position.simulatedPips !== undefined && position.simulatedPips < 0);
  assert.ok(position.simulatedProfit !== undefined && position.simulatedProfit < 0);
  const quote = snapshot(2_000).quotes.EURUSD;
  assert.ok(quote);
  assert.equal(floatingOf(position, { EURUSD: quote }), position.simulatedProfit);
});

test("bot keeps cycling with its configured concurrent-position limit", () => {
  let state = startVantexBot(account, "EURUSD", 0.01, 1, 0);
  for (let now = VANTEX_TICK_MS; state.vantexBot.closes < 13; now += VANTEX_TICK_MS) {
    const next = advanceVantexBotTick(state, snapshot(now), now);
    assert.ok(next);
    state = next;
  }

  assert.ok(state.vantexBot.wins > 10);
  assert.ok(state.vantexBot.closes > 12);
  assert.equal(state.vantexBot.running, true);
});

test("bot keeps all open positions on the same side as the active cycle", () => {
  for (const side of ["buy", "sell"] as const) {
    const initialMid = 1.08;
    const started = startVantexBot(account, "EURUSD", 0.01, 2, 0);
    const first = advanceVantexBotTick(
      started,
      snapshot(VANTEX_TICK_MS, initialMid, side === "buy" ? 0.2 : -0.2),
      VANTEX_TICK_MS,
    );
    assert.ok(first);
    assert.equal(first.positions[0].side, side);

    const oppositeMid = side === "buy" ? 1.0799 : 1.0801;
    const oppositeSignalAt = VANTEX_TICK_MS + VANTEX_ENTRY_INTERVAL_MS;
    const blocked = advanceVantexBotTick(
      first,
      snapshot(oppositeSignalAt, oppositeMid),
      oppositeSignalAt,
    );
    assert.ok(blocked);
    assert.equal(blocked.positions.length, 1);
    assert.match(blocked.vantexBot.status, new RegExp(`Waiting for a ${side.toUpperCase()} signal`));

    const sameSideMid = side === "buy" ? 1.0801 : 1.0799;
    const sameSideSignalAt = oppositeSignalAt + VANTEX_ENTRY_INTERVAL_MS;
    const layered = advanceVantexBotTick(
      blocked,
      snapshot(sameSideSignalAt, sameSideMid),
      sameSideSignalAt,
    );
    assert.ok(layered);
    assert.deepEqual(layered.positions.map((position) => position.side), [side, side]);
    assert.deepEqual(layered.positions.map((position) => position.volume), [0.01, 0.01]);
    assert.equal(layered.vantexBot.activePositions.length, 2);
    assert.equal(layered.vantexBot.positionLimit, 2);
  }
});

test("same-side Vantex trades with the same lot gain and lose the same amount per price move", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 2, 500);
  const openPositions = [
    { ticket: 1, symbol: "EURUSD", side: "buy" as const, volume: 0.01, openPrice: 1.0782 },
    { ticket: 2, symbol: "EURUSD", side: "buy" as const, volume: 0.01, openPrice: 1.0762 },
  ].map((position) => ({
    sl: null,
    tp: null,
    openTime: 500,
    comment: "Vantex AI bot",
    simulatedPips: 0,
    simulatedProfit: 0,
    ...position,
  }));
  const before = snapshot(1_000, 1.0802);
  const beforeQuote = before.quotes.EURUSD;
  assert.ok(beforeQuote);
  const simulationState: SharedPaperAccount = {
    ...started,
    positions: openPositions.map((position, index) => ({
      ...position,
      simulatedPips: (index + 1) * 20,
      simulatedProfit: (index + 1) * 2,
    })),
    vantexBot: {
      ...started.vantexBot,
      activePositions: openPositions.map((position) => ({
        ticket: position.ticket,
        startedAt: 500,
        targetPips: 500,
        simulatedMidOffset: null,
      })),
      lastEntryAt: 1_000,
      lastObservedMid: 1.0802,
      simulatedMid: 1.08025,
      lastTickAt: 1_000,
    },
  };
  const beforeProfits = simulationState.positions.map((position) =>
    floatingOf(position, { EURUSD: beforeQuote }),
  );
  const after = snapshot(1_500, 1.0902);
  const afterQuote = after.quotes.EURUSD;
  assert.ok(afterQuote);
  const moved = advanceVantexBotTickImpl(
    simulationState,
    after,
    1_500,
    () => 0.5,
  );
  assert.ok(moved);
  const afterProfits = moved.positions.map((position) =>
    floatingOf(position, { EURUSD: afterQuote }),
  );

  assert.deepEqual(beforeProfits, [2, 4]);
  const profitDeltas = afterProfits.map((profit, index) => profit - beforeProfits[index]);
  assert.equal(profitDeltas[0], profitDeltas[1]);
  assert.ok(profitDeltas[0] >= 10);
  assert.equal(afterProfits[1] - afterProfits[0], 2);
});

test("losing Vantex positions close at the five-pip simulated stop", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1, 0);
  const position = {
    ticket: 1,
    symbol: "EURUSD",
    side: "buy" as const,
    volume: 0.01,
    openPrice: 1.08005,
    sl: 1.07955,
    tp: 1.08105,
    openTime: 500,
    comment: "Vantex AI bot",
    simulatedPips: -4.9,
    simulatedProfit: -0.49,
  };
  const state: SharedPaperAccount = {
    ...started,
    positions: [position],
    vantexBot: {
      ...started.vantexBot,
      activePositions: [
        { ticket: 1, startedAt: 500, targetPips: -5, simulatedMidOffset: null },
      ],
      lastEntryAt: 500,
      lastObservedMid: 1.0796,
      simulatedMid: 1.0796,
      lastTickAt: 1_000,
    },
  };
  const moved = advanceVantexBotTickImpl(
    state,
    snapshot(1_500, 1.0796, -0.1),
    1_500,
    () => 0.5,
  );

  assert.ok(moved);
  assert.equal(moved.positions.length, 0);
  assert.equal(moved.vantexBot.losses, 1);
  assert.ok(moved.history[0].profit < 0);
  assert.ok(moved.history[0].closePrice <= position.sl!);
});

test("entry spacing remains enforced after an active position closes early", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 2, 0);
  const opened = advanceVantexBotTick(started, snapshot(500), 500);
  assert.ok(opened);
  const position = opened.positions[0];
  const closeSnapshot = snapshot(1_000);
  const quote = closeSnapshot.quotes.EURUSD;
  assert.ok(quote);
  const externallyClosed = {
    ...opened,
    positions: [],
    history: [
      {
        ...dealFrom(
          position,
          quote.bid,
          profitAtClose(position, quote.bid, { EURUSD: quote }),
          "close",
        ),
        closeTime: 750,
      },
    ],
  };

  const synchronized = advanceVantexBotTick(externallyClosed, snapshot(1_000), 1_000);
  assert.ok(synchronized);
  assert.equal(synchronized.positions.length, 0);
  const tooSoon = advanceVantexBotTick(synchronized, snapshot(1_500), 1_500);
  assert.ok(tooSoon);
  assert.equal(tooSoon.positions.length, 0);

  const afterInterval = advanceVantexBotTick(tooSoon, snapshot(2_500), 2_500);
  assert.ok(afterInterval);
  assert.equal(afterInterval.positions.length, 1);
});

test("bot history keeps new closed trades after the former 300-deal cap", () => {
  const priorHistory = Array.from({ length: 300 }, (_, index) => ({
    ticket: index + 1,
    symbol: "EURUSD",
    side: "buy" as const,
    volume: 0.01,
    openPrice: 1.08,
    closePrice: 1.0801,
    openTime: index,
    closeTime: index + 1,
    profit: 1,
    reason: "close" as const,
    comment: "Earlier trade",
  }));
  let state = startVantexBot({ ...account, history: priorHistory }, "EURUSD", 0.01, 1, 0);

  for (let now = VANTEX_TICK_MS; now <= 10_000 && state.vantexBot.running; now += VANTEX_TICK_MS) {
    const next = advanceVantexBotTick(state, snapshot(now), now);
    assert.ok(next);
    state = next;
  }

  assert.equal(state.vantexBot.closes, 1);
  assert.equal(state.history.length, 301);
  assert.equal(state.history[0].comment, "Vantex AI bot");
  assert.equal(sharedPaperAccountSchema.safeParse(state).success, true);
});

test("simulation time pauses across gaps with no active app polling", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000);
  assert.ok(opened);

  const resumed = advanceVantexBotTick(opened, snapshot(100_000), 100_000);
  assert.ok(resumed);
  assert.equal(resumed.positions.length, 1);
  assert.equal(resumed.vantexBot.running, true);
});

test("stop request closes all active Vantex positions and ends the run", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 2, 1_000);
  const first = advanceVantexBotTick(started, snapshot(2_000), 2_000);
  assert.ok(first);
  const opened = advanceVantexBotTick(first, snapshot(4_000), 4_000);
  assert.ok(opened);
  assert.equal(opened.positions.length, 2);
  const stopping = stopVantexBot(opened, 4_100);
  assert.equal(stopping.vantexBot.running, true);
  assert.equal(stopping.vantexBot.stopAfterClose, true);

  const closed = advanceVantexBotTick(stopping, snapshot(4_500), 4_500);
  assert.ok(closed);
  assert.equal(closed.positions.length, 0);
  assert.equal(closed.vantexBot.running, false);
  assert.equal(closed.vantexBot.status, "Bot stopped after closing its active positions.");
  assert.equal(closed.vantexBot.closes, 2);
});
