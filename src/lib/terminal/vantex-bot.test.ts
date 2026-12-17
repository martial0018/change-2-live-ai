import assert from "node:assert/strict";
import test from "node:test";
import { createStoppedVantexBot, type SharedPaperAccount } from "./shared-account.ts";
import { advanceVantexBotTick, startVantexBot, stopVantexBot } from "./vantex-bot.ts";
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

  assert.equal(advanceVantexBotTick(opened, snapshot(3_000), 3_000), null);

  const secondTick = advanceVantexBotTick(opened, snapshot(4_000), 4_000, () => 0.2);
  assert.ok(secondTick);
  const thirdTick = advanceVantexBotTick(secondTick, snapshot(6_000), 6_000, () => 0.2);
  assert.ok(thirdTick);
  const fourthTick = advanceVantexBotTick(thirdTick, snapshot(8_000), 8_000, () => 0.2);
  assert.ok(fourthTick);
  const closed = advanceVantexBotTick(fourthTick, snapshot(10_000), 10_000, () => 0.2);
  assert.ok(closed);
  assert.equal(closed.positions.length, 0);
  assert.equal(closed.history[0].reason, "close");
  assert.equal(closed.vantexBot.closes, 1);
  assert.equal(closed.vantexBot.wins, 1);
  assert.equal(closed.vantexBot.running, true);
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
