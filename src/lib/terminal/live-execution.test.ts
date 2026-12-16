import assert from "node:assert/strict";
import test from "node:test";
import { isFreshLiveQuote, type LiveQuoteStatus } from "./live-execution.ts";
import type { Quote } from "./types.ts";

const now = 1_000_000;
const quote: Quote = { bid: 1.1, ask: 1.1002, time: now - 1_000 };
const connected: LiveQuoteStatus = {
  source: "Biquote",
  connected: true,
  unavailable: [],
  lastUpdate: now - 500,
};

test("accepts a current quote from a connected live feed", () => {
  assert.equal(isFreshLiveQuote("EURUSD", quote, connected, now), true);
});

test("rejects simulated, disconnected, unavailable, and stale quotes", () => {
  assert.equal(
    isFreshLiveQuote("EURUSD", quote, { ...connected, source: "simulated" }, now),
    false,
  );
  assert.equal(isFreshLiveQuote("EURUSD", quote, { ...connected, connected: false }, now), false);
  assert.equal(
    isFreshLiveQuote("EURUSD", quote, { ...connected, unavailable: ["EURUSD"] }, now),
    false,
  );
  assert.equal(isFreshLiveQuote("EURUSD", { ...quote, time: now - 15_001 }, connected, now), false);
  assert.equal(
    isFreshLiveQuote("EURUSD", quote, { ...connected, lastUpdate: now - 15_001 }, now),
    false,
  );
});

