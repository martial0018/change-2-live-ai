import assert from "node:assert/strict";
import test from "node:test";
import {
  createStoppedVantexBot,
  sharedPaperAccountSchema,
  type SharedPaperAccount,
} from "./shared-account.ts";
import {
  advanceVantexBotTick as advanceVantexBotTickImpl,
  startVantexBot,
  stopVantexBot,
  VANTEX_ENTRY_INTERVAL_MS,
  VANTEX_TICK_MS,
} from "./vantex-bot.ts";
import type { LiveQuotesSnapshot } from "./live-quotes.server.ts";
import { getSymbol } from "./symbols.ts";
import { simulatedPriceFromPips } from "./simulated-execution.ts";
import { dealFrom, profitAtClose } from "./trading.ts";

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
  draw = 0.2,
): SharedPaperAccount | null {
  return advanceVantexBotTickImpl(account, quotes, now, () => draw);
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

test("server tick opens once and closes at its generated simulated outcome", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000);
  assert.ok(opened);
  assert.equal(opened.positions.length, 1);
  assert.equal(opened.positions[0].comment, "Vantex AI bot");
  assert.equal(opened.vantexBot.activePositions[0].ticket, opened.positions[0].ticket);
  const openedPosition = opened.positions[0];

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
  for (let time = 3_000; time < 10_000; time += VANTEX_TICK_MS) {
    const next = advanceVantexBotTick(latest, snapshot(time), time);
    assert.ok(next);
    latest = next;
  }
  const closeSnapshot = snapshot(10_000);
  const closeQuote = closeSnapshot.quotes.EURUSD;
  assert.ok(closeQuote);
  const closed = advanceVantexBotTick(latest, closeSnapshot, 10_000);
  assert.ok(closed);
  assert.equal(closed.positions.length, 0);
  assert.equal(closed.history[0].reason, "close");
  const spec = getSymbol("EURUSD");
  assert.ok(spec);
  const targetPips = opened.vantexBot.activePositions[0].targetPips;
  assert.ok(targetPips !== null);
  assert.equal(
    closed.history[0].closePrice,
    simulatedPriceFromPips(openedPosition, spec, targetPips),
  );
  assert.equal(
    closed.history[0].profit,
    profitAtClose(openedPosition, closed.history[0].closePrice, { EURUSD: closeQuote }),
  );
  assert.equal(closed.vantexBot.closes, 1);
  assert.equal(closed.vantexBot.wins, 1);
  assert.equal(closed.vantexBot.running, true);
});

test("simulated outcomes produce positive and negative results from injected draws", () => {
  function runToClose(draw: number): SharedPaperAccount {
    let state = startVantexBot(account, "EURUSD", 0.01, 1, 0);
    for (let now = VANTEX_TICK_MS; state.vantexBot.closes === 0; now += VANTEX_TICK_MS) {
      const next = advanceVantexBotTick(state, snapshot(now), now, draw);
      assert.ok(next);
      state = next;
    }
    return state;
  }

  assert.ok(runToClose(0.2).history[0].profit > 0);
  assert.ok(runToClose(0.9).history[0].profit < 0);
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
    assert.equal(layered.vantexBot.activePositions.length, 2);
    assert.equal(layered.vantexBot.positionLimit, 2);
  }
});

test("all open positions receive independent moving simulated marks", () => {
  let draws = [0.1, 0.35, 0.65, 0.9];
  const varyingRandom = () => draws.shift() ?? 0.5;
  let state = startVantexBot(account, "EURUSD", 0.01, 2, 0);

  const first = advanceVantexBotTickImpl(
    state,
    snapshot(VANTEX_TICK_MS),
    VANTEX_TICK_MS,
    varyingRandom,
  );
  assert.ok(first);

  const second = advanceVantexBotTickImpl(
    first,
    snapshot(VANTEX_TICK_MS + VANTEX_ENTRY_INTERVAL_MS),
    VANTEX_TICK_MS + VANTEX_ENTRY_INTERVAL_MS,
    varyingRandom,
  );
  assert.ok(second);
  assert.equal(second.positions.length, 2);

  const firstStartedPips = second.positions.map((position) => position.simulatedPips);
  const laterDraws = [0.15, 0.25, 0.75, 0.85];
  const laterRandom = () => laterDraws.shift() ?? 0.5;
  const moved = advanceVantexBotTickImpl(
    second,
    snapshot(VANTEX_TICK_MS + VANTEX_ENTRY_INTERVAL_MS + VANTEX_TICK_MS),
    VANTEX_TICK_MS + VANTEX_ENTRY_INTERVAL_MS + VANTEX_TICK_MS,
    laterRandom,
  );
  assert.ok(moved);
  assert.equal(moved.positions.length, 2);

  const laterPips = moved.positions.map((position) => position.simulatedPips);
  assert.ok(laterPips[0] !== firstStartedPips[0]);
  assert.ok(laterPips[1] !== firstStartedPips[1]);
  assert.ok(laterPips[0] !== laterPips[1]);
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
