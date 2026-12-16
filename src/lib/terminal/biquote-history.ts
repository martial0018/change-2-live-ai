import { timeframeBucketStart, type Bar, type Timeframe } from "./types.ts";

export const BIQUOTE_HISTORY_INTERVALS: Readonly<Record<Timeframe, string>> = {
  M1: "1m",
  M2: "1m",
  M3: "1m",
  M4: "1m",
  M5: "5m",
  M6: "1m",
  M10: "5m",
  M12: "1m",
  M15: "15m",
  M20: "5m",
  M30: "30m",
  H1: "1h",
  H2: "1h",
  H3: "1h",
  H4: "4h",
  H6: "1h",
  H8: "4h",
  H12: "4h",
  D1: "1d",
  W1: "1d",
  MN: "1d",
};

const TARGET_BAR_COUNT = 640;

export function parseBiquoteHistory(value: unknown, symbol: string, timeframe: Timeframe): Bar[] {
  const interval = BIQUOTE_HISTORY_INTERVALS[timeframe];
  if (!isRecord(value)) throw new Error("Biquote returned an invalid history response.");
  if (typeof value.message === "string") {
    throw new Error(`Biquote: ${value.message}`);
  }
  if (value.symbol !== symbol || value.interval !== interval || !Array.isArray(value.bars)) {
    throw new Error("Biquote returned an invalid historical-data response.");
  }

  const sourceBars = value.bars
    .map(parseBar)
    .filter((bar): bar is Bar => bar !== null)
    .sort((left, right) => left.time - right.time);
  if (sourceBars.length === 0) {
    throw new Error(`Biquote returned no historical candles for ${symbol}.`);
  }

  const bars: Bar[] = [];
  for (const source of sourceBars) {
    const time = timeframeBucketStart(source.time * 1000, timeframe) / 1000;
    const last = bars[bars.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, source.high);
      last.low = Math.min(last.low, source.low);
      last.close = source.close;
      last.volume += source.volume;
    } else {
      bars.push({ ...source, time });
    }
  }
  return bars.slice(-TARGET_BAR_COUNT);
}

function parseBar(value: unknown): Bar | null {
  if (!isRecord(value) || typeof value.openTime !== "string") return null;
  const timeMs = Date.parse(value.openTime);
  const open = value.open;
  const high = value.high;
  const low = value.low;
  const close = value.close;
  const volume = typeof value.tickVolume === "number" ? value.tickVolume : value.volume;
  if (
    !Number.isFinite(timeMs) ||
    typeof open !== "number" ||
    !Number.isFinite(open) ||
    typeof high !== "number" ||
    !Number.isFinite(high) ||
    typeof low !== "number" ||
    !Number.isFinite(low) ||
    typeof close !== "number" ||
    !Number.isFinite(close) ||
    typeof volume !== "number" ||
    !Number.isFinite(volume) ||
    open <= 0 ||
    high < Math.max(open, close, low) ||
    low > Math.min(open, close, high) ||
    close <= 0 ||
    volume < 0
  ) {
    return null;
  }
  return { time: Math.floor(timeMs / 1000), open, high, low, close, volume };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
