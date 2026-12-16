import assert from "node:assert/strict";
import test from "node:test";
import { BIQUOTE_HISTORY_INTERVALS, parseBiquoteHistory } from "./biquote-history.ts";

test("aggregates newest-first Biquote candles into the selected timeframe", () => {
  const bars = parseBiquoteHistory(
    {
      symbol: "EURUSD",
      interval: "5m",
      bars: [
        {
          openTime: "2026-12-13T10:05:00Z",
          open: 1.2,
          high: 1.25,
          low: 1.19,
          close: 1.22,
          volume: 0,
          tickVolume: 4,
          isOpen: true,
        },
        {
          openTime: "2026-12-13T10:00:00Z",
          open: 1.1,
          high: 1.22,
          low: 1.09,
          close: 1.2,
          volume: 0,
          tickVolume: 3,
          isOpen: false,
        },
      ],
    },
    "EURUSD",
    "M10",
  );

  assert.deepEqual(bars, [
    {
      time: Date.parse("2026-12-13T10:00:00Z") / 1000,
      open: 1.1,
      high: 1.25,
      low: 1.09,
      close: 1.22,
      volume: 7,
    },
  ]);
});

test("maps terminal timeframes to supported Biquote intervals", () => {
  assert.equal(BIQUOTE_HISTORY_INTERVALS.M15, "15m");
  assert.equal(BIQUOTE_HISTORY_INTERVALS.H3, "1h");
  assert.equal(BIQUOTE_HISTORY_INTERVALS.MN, "1d");
});

test("aggregates daily bars on UTC weekly and monthly boundaries", () => {
  const dailyBars = [
    {
      openTime: "2026-12-14T00:00:00Z",
      open: 1.2,
      high: 1.3,
      low: 1.1,
      close: 1.25,
      volume: 2,
    },
    {
      openTime: "2026-12-13T00:00:00Z",
      open: 1.1,
      high: 1.25,
      low: 1.05,
      close: 1.2,
      volume: 1,
    },
  ];

  const weekly = parseBiquoteHistory(
    { symbol: "EURUSD", interval: "1d", bars: dailyBars },
    "EURUSD",
    "W1",
  );
  const monthly = parseBiquoteHistory(
    { symbol: "EURUSD", interval: "1d", bars: dailyBars },
    "EURUSD",
    "MN",
  );

  assert.equal(weekly.length, 2);
  assert.equal(weekly[0]?.time, Date.parse("2026-12-07T00:00:00Z") / 1000);
  assert.equal(monthly.length, 1);
  assert.equal(monthly[0]?.time, Date.parse("2026-12-01T00:00:00Z") / 1000);
  assert.equal(monthly[0]?.volume, 3);
});

test("surfaces API errors and rejects empty or malformed history", () => {
  assert.throws(
    () => parseBiquoteHistory({ message: "No tick data available for 'NAS100'" }, "NAS100", "D1"),
    /Biquote: No tick data available/,
  );
  assert.throws(
    () => parseBiquoteHistory({ symbol: "EURUSD", interval: "1d", bars: [] }, "EURUSD", "D1"),
    /no historical candles/i,
  );
  assert.throws(
    () => parseBiquoteHistory({ symbol: "EURUSD", interval: "1h", bars: [] }, "EURUSD", "M5"),
    /invalid historical-data response/i,
  );
});
