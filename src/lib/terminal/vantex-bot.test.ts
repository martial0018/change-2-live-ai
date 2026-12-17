import assert from "node:assert/strict";
import test from "node:test";
import { createStoppedVantexBot, type SharedPaperAccount } from "./shared-account.ts";
import {
  advanceVantexBotTick,
  startVantexBot,
  stopVantexBot,
  VANTEX_TICK_MS,
} from "./vantex-bot.ts";
import type { LiveQuotesSnapshot } from "./live-quotes.server.ts";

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

function snapshot(time: number): LiveQuotesSnapshot {
  return {
    source: "Biquote",
    connected: true,
    quotes: {
      EURUSD: { bid: 1.08, ask: 1.0801, time, dayChangePercent: 0.25 },
    },
    unavailable: [],
    error: null,
  };
}

test("inactive bot does not change the account", () => {
  assert.equal(advanceVantexBotTick(account, snapshot(2_000), 2_000), null);
});

test("server tick opens once, throttles duplicate polls, and closes a paper trade", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000, () => 0.2);
  assert.ok(opened);
  assert.equal(opened.positions.length, 1);
  assert.equal(opened.positions[0].comment, "Vantex paper bot");
  assert.equal(opened.vantexBot.ticket, opened.positions[0].ticket);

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
    () => 0.2,
  );
  assert.ok(secondTick);
  let latest = secondTick;
  for (let time = 3_000; time < 10_000; time += VANTEX_TICK_MS) {
    const next = advanceVantexBotTick(latest, snapshot(time), time, () => 0.2);
    assert.ok(next);
    latest = next;
  }
  const closed = advanceVantexBotTick(latest, snapshot(10_000), 10_000, () => 0.2);
  assert.ok(closed);
  assert.equal(closed.positions.length, 0);
  assert.equal(closed.history[0].reason, "close");
  assert.equal(closed.vantexBot.closes, 1);
  assert.equal(closed.vantexBot.wins, 1);
  assert.equal(closed.vantexBot.running, true);
});

test("bot keeps running beyond ten wins and twelve closed trades", () => {
  let state = startVantexBot(account, "EURUSD", 0.01, 0);
  for (let now = VANTEX_TICK_MS; state.vantexBot.closes < 13; now += VANTEX_TICK_MS) {
    const next = advanceVantexBotTick(state, snapshot(now), now, () => 0.2);
    assert.ok(next);
    state = next;
  }

  assert.ok(state.vantexBot.wins > 10);
  assert.ok(state.vantexBot.closes > 12);
  assert.equal(state.vantexBot.running, true);
});

test("simulation time pauses across gaps with no active app polling", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000, () => 0.2);
  assert.ok(opened);

  const resumed = advanceVantexBotTick(opened, snapshot(100_000), 100_000, () => 0.2);
  assert.ok(resumed);
  assert.equal(resumed.positions.length, 1);
  assert.equal(resumed.vantexBot.running, true);
});

test("stop request closes the active paper position and ends the run", () => {
  const started = startVantexBot(account, "EURUSD", 0.01, 1_000);
  const opened = advanceVantexBotTick(started, snapshot(2_000), 2_000, () => 0.2);
  assert.ok(opened);
  const stopping = stopVantexBot(opened, 2_100);
  assert.equal(stopping.vantexBot.running, true);
  assert.equal(stopping.vantexBot.stopAfterClose, true);

  const closed = advanceVantexBotTick(stopping, snapshot(4_000), 4_000, () => 0.2);
  assert.ok(closed);
  assert.equal(closed.positions.length, 0);
  assert.equal(closed.vantexBot.running, false);
  assert.equal(closed.vantexBot.status, "Bot stopped after closing its active paper trade.");
});
