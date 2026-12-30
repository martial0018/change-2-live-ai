import { gaussian, hashString, mulberry32 } from "@/lib/terminal/math";
import { simulatedPriceSeeds } from "@/lib/terminal/price-seed";
import { getSymbol, pointOf, SYMBOLS } from "@/lib/terminal/symbols";
import { createCoalescedNotifier } from "./coalesced-notifier.ts";
import { MARKET_PRICE_TICK_INTERVAL_MS } from "./market-timing.ts";
import {
  TF_SEC,
  TIMEFRAMES,
  timeframeBucketStart,
  type Bar,
  type Quote,
  type Position,
  type Timeframe,
} from "@/lib/terminal/types";

type Listener = () => void;
type AfterTick = (quotes: Record<string, Quote>) => void;

export type FeedStatus = {
  source: "simulated" | "Biquote" | "FBS MT5";
  connected: boolean;
  error: string | null;
  unavailable: string[];
  lastUpdate: number | null;
};

const BAR_COUNT = 480;
const BAR_CAP = 640;
const UI_UPDATE_INTERVAL_MS = 100;

function buildSeries(symbolId: string, tf: Timeframe, endMid: number): Bar[] {
  const spec = getSymbol(symbolId);
  if (!spec) return [];
  const step = TF_SEC[tf];
  const now = Math.floor(Date.now() / 1000);
  const endBucket = Math.floor(now / step) * step;
  const rng = mulberry32(hashString(`${spec.id}:${tf}:hist`));
  const barVol = spec.hourlyVol * Math.sqrt(step / 3600);
  const rets: number[] = [];
  const referenceWindowStart = BAR_COUNT - 42;
  for (let i = 0; i < BAR_COUNT; i++) {
    const demoWindow = symbolId === "BTCUSD" && tf === "M5" && i >= referenceWindowStart;
    const visibleIndex = i - referenceWindowStart;
    const volatility = demoWindow ? barVol * (visibleIndex >= 31 ? 0.18 : 0.28) : barVol;
    const drift = !demoWindow
      ? 0
      : visibleIndex < 13
        ? 0.00025
        : visibleIndex < 23
          ? -0.00105
          : visibleIndex < 27
            ? 0.0001
            : visibleIndex < 35
              ? -0.001
              : 0;
    rets.push(gaussian(rng) * volatility + drift);
  }
  if (symbolId === "BTCUSD" && tf === "M5") {
    const consolidationStart = BAR_COUNT - 11;
    const consolidation = rets.slice(consolidationStart);
    const returnCorrection =
      (-0.0015 - consolidation.reduce((sum, value) => sum + value, 0)) / consolidation.length;
    for (let i = consolidationStart; i < BAR_COUNT; i++) rets[i] += returnCorrection;
  }
  let start = endMid;
  for (let i = BAR_COUNT - 1; i >= 0; i--) start *= Math.exp(-rets[i]);
  const bars: Bar[] = [];
  let price = start;
  for (let i = 0; i < BAR_COUNT; i++) {
    const open = price;
    const close = price * Math.exp(rets[i]);
    const demoWindow = symbolId === "BTCUSD" && tf === "M5" && i >= referenceWindowStart;
    const wickVolatility = demoWindow ? barVol * 0.45 : barVol;
    const w1 = Math.abs(gaussian(rng)) * wickVolatility * price;
    const w2 = Math.abs(gaussian(rng)) * wickVolatility * price * 0.65;
    const high = Math.max(open, close) + w1;
    const low = Math.max(0.0000001, Math.min(open, close) - w2);
    const volume = 20 + Math.floor(rng() * 200);
    const time = endBucket - (BAR_COUNT - 1 - i) * step;
    bars.push({ time, open, high, low, close, volume });
    price = close;
  }
  const last = bars[bars.length - 1];
  if (last) {
    last.close = endMid;
    last.high = Math.max(last.high, endMid, last.open);
    last.low = Math.min(last.low, endMid, last.open);
  }
  return bars;
}

class MarketEngine {
  rev = 0;
  feedStatus: FeedStatus = {
    source: "simulated",
    connected: false,
    error: null,
    unavailable: [],
    lastUpdate: null,
  };
  readonly quotes: Record<string, Quote> = {};
  readonly sessionOpen: Record<string, number> = {};
  private readonly mids: Record<string, number> = {};
  private readonly rngs: Record<string, () => number> = {};
  private readonly series = new Map<string, Bar[]>();
  private readonly historicalSeries = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly notifyListeners = createCoalescedNotifier(() => {
    for (const listener of this.listeners) listener();
  }, UI_UPDATE_INTERVAL_MS);
  private afterTick: AfterTick | null = null;
  private readonly notifyAfterTick = createCoalescedNotifier(() => {
    this.afterTick?.(this.quotes);
  }, UI_UPDATE_INTERVAL_MS);

  constructor() {
    for (const spec of SYMBOLS) {
      const spr = spec.spreadPoints * pointOf(spec.digits);
      const day = mulberry32(hashString(`${spec.id}:session`));
      const drift = (day() - 0.48) * spec.hourlyVol * 4;
      this.mids[spec.id] = spec.basePrice;
      this.sessionOpen[spec.id] = spec.basePrice * Math.exp(-drift);
      this.rngs[spec.id] = mulberry32(hashString(`${spec.id}:tick`));
      this.quotes[spec.id] = {
        bid: spec.basePrice - spr / 2,
        ask: spec.basePrice + spr / 2,
        time: 0,
      };
    }
  }

  subscribe = (cb: Listener) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getRev = () => this.rev;

  setAfterTick(fn: AfterTick | null) {
    this.afterTick = fn;
  }

  seedFromOpenPositions(positions: readonly Position[]) {
    if (this.feedStatus.source !== "simulated" || this.feedStatus.lastUpdate !== null) return;

    for (const [symbol, mid] of simulatedPriceSeeds(positions)) {
      const spec = getSymbol(symbol);
      if (!spec) continue;
      const spread = spec.spreadPoints * pointOf(spec.digits);
      this.mids[symbol] = mid;
      this.sessionOpen[symbol] = mid;
      this.quotes[symbol] = {
        bid: mid - spread / 2,
        ask: mid + spread / 2,
        time: 0,
      };
    }
  }

  reportFeedError(error: string) {
    if (this.feedStatus.error === error && !this.feedStatus.connected) {
      return;
    }
    this.feedStatus = {
      ...this.feedStatus,
      connected: false,
      error,
    };
    this.bump();
  }

  applyFbsQuotes(quotes: Partial<Record<string, Quote>>, unavailable: string[] = []) {
    this.applyExternalQuotes("FBS MT5", quotes, unavailable);
  }

  applyBiquoteQuotes(
    quotes: Partial<Record<string, Quote>>,
    unavailable: string[] = [],
    detail: string | null = null,
  ) {
    this.applyExternalQuotes("Biquote", quotes, unavailable, detail);
  }

  private applyExternalQuotes(
    source: "Biquote" | "FBS MT5",
    quotes: Partial<Record<string, Quote>>,
    unavailable: string[],
    detail: string | null = null,
  ) {
    const now = Date.now();
    let updated = false;
    for (const [symbol, quote] of Object.entries(quotes)) {
      if (
        !getSymbol(symbol) ||
        !quote ||
        !Number.isFinite(quote.bid) ||
        !Number.isFinite(quote.ask) ||
        quote.bid <= 0 ||
        quote.ask < quote.bid ||
        !Number.isFinite(quote.time) ||
        quote.time <= 0
      ) {
        continue;
      }
      this.quotes[symbol] = quote;
      const mid = (quote.bid + quote.ask) / 2;
      this.mids[symbol] = mid;
      if (
        quote.dayChangePercent !== undefined &&
        Number.isFinite(quote.dayChangePercent) &&
        quote.dayChangePercent > -100
      ) {
        this.sessionOpen[symbol] = mid / (1 + quote.dayChangePercent / 100);
      }
      for (const tf of TIMEFRAMES) {
        const bars = this.series.get(`${symbol}|${tf}`);
        if (!bars || bars.length === 0) continue;
        this.applyQuoteToBars(bars, tf, quote);
      }
      updated = true;
    }
    if (!updated) {
      this.reportFeedError(`${source} returned no valid quotes.`);
      return;
    }

    this.feedStatus = {
      source,
      connected: true,
      error: detail ?? (unavailable.length ? `No live quote for: ${unavailable.join(", ")}` : null),
      unavailable,
      lastUpdate: now,
    };
    this.bump();
    this.notifyAfterTick();
  }

  peek(symbol: string, tf: Timeframe): Bar[] {
    return this.series.get(`${symbol}|${tf}`) ?? [];
  }

  ensure(symbol: string, tf: Timeframe): Bar[] {
    const key = `${symbol}|${tf}`;
    const existing = this.series.get(key);
    if (existing) return existing;
    const bars = buildSeries(symbol, tf, this.mids[symbol] ?? getSymbol(symbol)?.basePrice ?? 1);
    this.series.set(key, bars);
    this.bump();
    return bars;
  }

  replaceHistoricalBars(symbol: string, tf: Timeframe, bars: Bar[]) {
    if (!getSymbol(symbol) || bars.length === 0) return false;
    const key = `${symbol}|${tf}`;
    const history = bars
      .filter(
        (bar) =>
          Number.isFinite(bar.time) &&
          Number.isFinite(bar.open) &&
          Number.isFinite(bar.high) &&
          Number.isFinite(bar.low) &&
          Number.isFinite(bar.close) &&
          Number.isFinite(bar.volume),
      )
      .sort((left, right) => left.time - right.time)
      .slice(-BAR_CAP);
    if (history.length === 0) return false;

    this.series.set(key, history);
    this.historicalSeries.add(key);
    const quote = this.quotes[symbol];
    if (
      quote?.time &&
      this.feedStatus.source !== "simulated" &&
      this.feedStatus.connected &&
      !this.feedStatus.unavailable.includes(symbol)
    ) {
      this.applyQuoteToBars(history, tf, quote);
    }
    this.bump();
    return true;
  }

  start() {
    if (this.timer != null) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), MARKET_PRICE_TICK_INTERVAL_MS);
  }

  stop() {
    if (this.timer != null) clearInterval(this.timer);
    this.timer = null;
  }

  private bump() {
    this.rev += 1;
    this.notifyListeners();
  }

  private tick() {
    if (this.feedStatus.source !== "simulated") return;
    const now = Date.now();
    for (const spec of SYMBOLS) {
      const rng = this.rngs[spec.id];
      const tickVol = spec.hourlyVol * Math.sqrt(0.28 / 3600);
      let mid = this.mids[spec.id] ?? spec.basePrice;
      mid *= Math.exp(gaussian(rng) * tickVol);
      mid += (spec.basePrice - mid) * 0.00012;
      if (mid <= 0) mid = spec.basePrice;
      this.mids[spec.id] = mid;
      const spr = spec.spreadPoints * pointOf(spec.digits);
      this.quotes[spec.id] = { bid: mid - spr / 2, ask: mid + spr / 2, time: now };
      for (const tf of TIMEFRAMES) {
        const bars = this.series.get(`${spec.id}|${tf}`);
        if (!bars || bars.length === 0 || this.historicalSeries.has(`${spec.id}|${tf}`)) continue;
        const step = TF_SEC[tf];
        const bucket = Math.floor(now / 1000 / step) * step;
        const last = bars[bars.length - 1];
        if (last.time !== bucket) {
          bars.push({ time: bucket, open: mid, high: mid, low: mid, close: mid, volume: 1 });
          if (bars.length > BAR_CAP) bars.shift();
        } else {
          last.close = mid;
          last.high = Math.max(last.high, mid);
          last.low = Math.min(last.low, mid);
          last.volume += 1;
        }
      }
    }
    this.bump();
    this.notifyAfterTick();
  }

  private applyQuoteToBars(bars: Bar[], timeframe: Timeframe, quote: Quote) {
    const bucket = timeframeBucketStart(quote.time, timeframe) / 1000;
    const mid = (quote.bid + quote.ask) / 2;
    const last = bars[bars.length - 1];
    if (!last || last.time < bucket) {
      bars.push({ time: bucket, open: mid, high: mid, low: mid, close: mid, volume: 0 });
      if (bars.length > BAR_CAP) bars.shift();
    } else if (last.time === bucket && quote.time / 1000 >= last.time) {
      last.close = mid;
      last.high = Math.max(last.high, mid);
      last.low = Math.min(last.low, mid);
    }
  }
}

export const market = new MarketEngine();

export function hasUsableQuote(symbol: string): boolean {
  const quote = market.quotes[symbol];
  if (!quote || quote.time <= 0) return false;
  if (market.feedStatus.source === "simulated") return true;
  return market.feedStatus.connected && !market.feedStatus.unavailable.includes(symbol);
}
