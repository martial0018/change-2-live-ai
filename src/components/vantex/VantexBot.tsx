import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Activity,
  BarChart3,
  Bot,
  CircleStop,
  ChevronDown,
  ExternalLink,
  Gauge,
  Radio,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { MarketRuntime } from "@/components/terminal/MarketRuntime";
import { CompanionPairingPanel } from "@/components/vantex/CompanionPairingPanel";
import { accountMetrics, floatingOf } from "@/lib/terminal/trading";
import { isFreshLiveQuote } from "@/lib/terminal/live-execution";
import { formatMoney, formatPrice, normalizeVolume } from "@/lib/terminal/math";
import { market } from "@/lib/terminal/engine";
import { SIMULATED_WIN_PROBABILITY } from "@/lib/terminal/simulated-execution";
import { getSymbol, SYMBOLS } from "@/lib/terminal/symbols";
import { cleanLegacyDisplayCopy } from "@/lib/terminal/display-copy";
import {
  DEFAULT_VANTEX_POSITION_LIMIT,
  MAX_VANTEX_POSITION_LIMIT,
} from "@/lib/terminal/shared-account";
import { startSharedVantexBot, stopSharedVantexBot } from "@/lib/terminal/shared-account.functions";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import type { Quote, Side } from "@/lib/terminal/types";

const DEFAULT_LOT_SIZE = "0.01";
const STOP_DISTANCE = 0.0035;
const TARGET_DISTANCE = 0.007;
const SIMULATED_WIN_PERCENT = `${Math.round(SIMULATED_WIN_PROBABILITY * 100)}%`;
const SIMULATED_LOSS_PERCENT = `${Math.round((1 - SIMULATED_WIN_PROBABILITY) * 100)}%`;

type Signal = { side: Side | null; reason: string };
type ActivityItem = { time: number; text: string };
type AiAnalysis = {
  direction: "buy" | "sell" | "wait";
  confidence: "low" | "medium" | "high";
  summary: string;
};

function momentumSignal(quote: Quote | undefined, previousMid: number | null): Signal {
  if (!quote || quote.time <= 0) {
    return { side: null, reason: "Waiting for a valid live price." };
  }
  const mid = (quote.bid + quote.ask) / 2;
  const movement = previousMid === null ? 0 : mid - previousMid;
  if (movement > 0) {
    return { side: "buy", reason: "Recent live price movement is up." };
  }
  if (movement < 0) {
    return { side: "sell", reason: "Recent live price movement is down." };
  }
  if (
    previousMid === null &&
    typeof quote.dayChangePercent === "number" &&
    Number.isFinite(quote.dayChangePercent) &&
    quote.dayChangePercent !== 0
  ) {
    return quote.dayChangePercent > 0
      ? { side: "buy", reason: "Initial direction follows the positive daily change." }
      : { side: "sell", reason: "Initial direction follows the negative daily change." };
  }
  return { side: null, reason: "Waiting for a short-term live price move." };
}

function hasFreshLiveQuote(symbol: string): boolean {
  return isFreshLiveQuote(symbol, market.quotes[symbol], market.feedStatus);
}

function liveQuoteWaitReason(symbol: string): string {
  const feed = market.feedStatus;
  if (feed.source === "simulated") {
    return feed.error
      ? `Live Biquote unavailable: ${feed.error} Vantex requires live prices.`
      : "Waiting for live Biquote prices. Only live quotes can be used.";
  }
  if (!feed.connected) return feed.error ?? "Live quote feed disconnected; waiting to reconnect.";
  if (feed.unavailable.includes(symbol)) return `No live ${feed.source} quote for ${symbol}.`;
  return `Waiting for a fresh live ${feed.source} quote for ${symbol}.`;
}

function money(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value < 0 ? "-$" : "$"}${formatMoney(Math.abs(value))}`;
}

export function VantexBot() {
  useMarketRev();
  const hydrated = useTerminal((state) => state.hydrated);
  const balance = useTerminal((state) => state.balance);
  const leverage = useTerminal((state) => state.leverage);
  const positions = useTerminal((state) => state.positions);
  const bot = useTerminal((state) => state.vantexBot);
  const configuredPositionLimit =
    Number.isSafeInteger(bot.positionLimit) &&
    bot.positionLimit >= 1 &&
    bot.positionLimit <= MAX_VANTEX_POSITION_LIMIT
      ? bot.positionLimit
      : DEFAULT_VANTEX_POSITION_LIMIT;
  const [symbol, setSymbol] = useState(bot.symbol || "EURUSD");
  const [lotSize, setLotSize] = useState(String(bot.volume || Number(DEFAULT_LOT_SIZE)));
  const [positionLimit, setPositionLimit] = useState(String(configuredPositionLimit));
  const [actionPending, setActionPending] = useState(false);
  const [commandError, setCommandError] = useState("");
  const [uiEvents, setUiEvents] = useState<ActivityItem[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [quoteTrail, setQuoteTrail] = useState<{ symbol: string; values: number[] }>({
    symbol: "",
    values: [],
  });
  const running = bot.running;
  const status = cleanLegacyDisplayCopy(commandError || bot.status);
  const events = [...uiEvents, ...bot.events]
    .slice(0, 6)
    .map((event) => ({ ...event, text: cleanLegacyDisplayCopy(event.text) }));
  const runStats = {
    wins: bot.wins,
    losses: bot.losses,
    closes: bot.closes,
    winRate: bot.closes > 0 ? `${((bot.wins / bot.closes) * 100).toFixed(1)}%` : "—",
  };

  const quote = market.quotes[symbol];
  const quoteMid = quote ? (quote.bid + quote.ask) / 2 : null;
  const selectedSpec = getSymbol(symbol);
  const liveQuoteAvailable = hasFreshLiveQuote(symbol);
  const signal = liveQuoteAvailable
    ? momentumSignal(quote, bot.lastObservedMid)
    : { side: null, reason: liveQuoteWaitReason(symbol) };
  const orderVolume = normalizeVolume(Number(lotSize));
  const positionLimitValue = Number(positionLimit);
  const validPositionLimit =
    Number.isSafeInteger(positionLimitValue) &&
    positionLimitValue >= 1 &&
    positionLimitValue <= MAX_VANTEX_POSITION_LIMIT;
  const targetPositionCount = running
    ? configuredPositionLimit
    : validPositionLimit
      ? positionLimitValue
      : configuredPositionLimit;
  const metrics = accountMetrics(positions, market.quotes, balance, leverage);
  const botPositions = positions.filter((position) => position.comment.startsWith("Vantex"));
  const positionCapacityPercent = Math.min(
    100,
    Math.round((botPositions.length / Math.max(targetPositionCount, 1)) * 100),
  );
  const currentPrice =
    liveQuoteAvailable && quote && selectedSpec
      ? formatPrice((quote.bid + quote.ask) / 2, selectedSpec.digits)
      : "\u2014";

  useEffect(() => {
    if (!hydrated) return;
    setPositionLimit(String(configuredPositionLimit));
    if (bot.running) {
      setSymbol(bot.symbol);
      setLotSize(bot.volume.toFixed(2));
    }
  }, [hydrated, bot.running, bot.symbol, bot.volume, configuredPositionLimit]);

  useEffect(() => {
    setAiAnalysis(null);
    setAiError("");
  }, [symbol]);

  useEffect(() => {
    if (!liveQuoteAvailable || quoteMid === null) return;
    setQuoteTrail((current) => {
      const values = current.symbol === symbol ? current.values : [];
      if (values.at(-1) === quoteMid) return current;
      return { symbol, values: [...values, quoteMid].slice(-32) };
    });
  }, [liveQuoteAvailable, quoteMid, symbol]);

  const startBot = async () => {
    if (orderVolume === null) {
      setCommandError("Lot size must be between 0.01 and 100.00.");
      return;
    }
    if (!validPositionLimit) {
      setCommandError(`Enter a whole number of positions from 1 to ${MAX_VANTEX_POSITION_LIMIT}.`);
      return;
    }
    setActionPending(true);
    setCommandError("");
    try {
      const result = await startSharedVantexBot({
        data: { symbol, volume: orderVolume, positionLimit: positionLimitValue },
      });
      useTerminal.setState(result.account);
    } catch (error) {
      setCommandError(error instanceof Error ? error.message : "Unable to start the bot.");
    } finally {
      setActionPending(false);
    }
  };

  const stopBot = async () => {
    setActionPending(true);
    setCommandError("");
    try {
      const result = await stopSharedVantexBot();
      useTerminal.setState(result.account);
    } catch (error) {
      setCommandError(error instanceof Error ? error.message : "Unable to stop the bot.");
    } finally {
      setActionPending(false);
    }
  };

  const analyzeWithGrok = async () => {
    if (!quote || !liveQuoteAvailable) {
      setAiError(liveQuoteWaitReason(symbol));
      return;
    }
    setAiLoading(true);
    setAiError("");
    try {
      const response = await fetch("/api/vantex/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol,
          bid: quote.bid,
          ask: quote.ask,
          dayChangePercent: quote.dayChangePercent,
        }),
      });
      const payload = (await response.json()) as
        { ok: true; analysis: AiAnalysis } | { ok: false; error: string };
      if (!response.ok || !payload.ok) {
        setAiError(payload.ok ? "Grok analysis failed." : payload.error);
        setAiAnalysis(null);
        return;
      }
      setAiAnalysis(payload.analysis);
      setUiEvents((current) =>
        [
          {
            time: Date.now(),
            text: `Grok snapshot - ${payload.analysis.direction.toUpperCase()} - ${payload.analysis.summary}`,
          },
          ...current,
        ].slice(0, 6),
      );
    } catch {
      setAiError("Could not reach Grok analysis.");
      setAiAnalysis(null);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="mx-auto min-h-dvh max-w-[430px] bg-desk text-ink md:max-w-none">
      <MarketRuntime source="vantex" />
      <div className="mx-auto max-w-6xl px-3 pb-8 pt-3 sm:px-4 md:px-8 md:pt-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3 md:pb-4">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Bot className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-widest text-accent">VANTEX</p>
              <h1 className="text-lg font-semibold leading-6">Vantex AI Bot</h1>
            </div>
          </div>
          <nav
            aria-label="Connected apps"
            className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto"
          >
            <a
              className="flex min-h-11 items-center justify-center rounded-lg border border-line px-3 py-2 text-sm text-mute hover:bg-raised hover:text-ink"
              href="/"
            >
              Meridian
            </a>
            <a
              className="flex min-h-11 items-center justify-center rounded-lg border border-line px-3 py-2 text-sm text-mute hover:bg-raised hover:text-ink"
              href="/fbs"
            >
              FBS
            </a>
          </nav>
        </header>

        <nav aria-label="VANTEX dashboard sections" className="mt-3 overflow-x-auto scroll-thin sm:mt-4">
          <div className="grid grid-cols-4 gap-1 border-b border-line pb-2 sm:flex sm:min-w-max sm:gap-2 sm:pb-3">
            {[
              ["Overview", "#overview"],
              ["Strategy", "#strategy"],
              ["Positions", "#positions"],
              ["Activity", "#activity"],
            ].map(([label, href]) => (
              <a
                key={href}
                className="flex min-h-11 items-center justify-center rounded-lg px-1 text-center text-xs text-mute transition-colors hover:bg-raised hover:text-ink sm:px-3 sm:text-sm"
                href={href}
              >
                {label}
              </a>
            ))}
          </div>
        </nav>

        <main className="mt-3 space-y-3 sm:mt-5 sm:space-y-4">
          <section
            id="overview"
            className="relative overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/10 via-panel to-panel p-4 sm:p-5 md:p-7"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-accent/10 blur-3xl"
            />
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl">
                <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-accent">
                  <Bot className="size-4" aria-hidden="true" />
                  VANTEX INTELLIGENCE · SHARED ACCOUNT
                </p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">
                  VANTEX AI — Intelligent Scalper Trading Bot
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-mute">
                  <span className="mb-1 block font-medium text-ink">
                    Trade Smarter. Think Ahead.
                  </span>
                  {` VANTEX AI is an AI-assisted market analysis and strategy tool for fast-moving financial markets. It monitors available live quotes and price movements to surface potential opportunities, while trade outcomes are simulated with a ${SIMULATED_WIN_PERCENT} win probability. Grok analysis is available on demand and does not trigger trades.`}
                </p>
              </div>
              <div
                className={`relative flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm ${running ? "border-up/40 bg-up/10 text-up" : "border-line bg-raised text-mute"}`}
              >
                <span
                  className={`size-2 rounded-full ${running ? "animate-pulse bg-up" : "bg-mute"}`}
                />
                {running ? "Running cycles" : "Stopped"}
              </div>
            </div>

            <div className="relative mt-5 flex flex-col gap-3 rounded-xl border border-line bg-desk/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-medium">Strategy status</p>
                  <p className="mt-1 text-sm leading-5 text-mute">{status}</p>
                </div>
              </div>
              <button
                type="button"
                className={`flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg px-5 font-medium text-on-accent disabled:cursor-not-allowed disabled:opacity-50 ${running ? "bg-down" : "bg-accent"}`}
                disabled={!hydrated || actionPending || bot.stopAfterClose}
                onClick={running ? stopBot : startBot}
              >
                {running ? (
                  <CircleStop className="size-4" aria-hidden="true" />
                ) : (
                  <Sparkles className="size-4" aria-hidden="true" />
                )}
                {bot.stopAfterClose ? "Stopping..." : running ? "Stop bot" : "Start bot"}
              </button>
            </div>
            <p className="relative mt-3 text-xs leading-5 text-mute">
              The bot keeps up to {targetPositionCount} positions open at once and runs until you
              stop it, staging new entries about 2 seconds apart. Keep at least one app active. If
              all three apps close or suspend, it pauses and resumes when one is active again.
            </p>
          </section>

          <section
            aria-label="Shared account summary"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          >
            <Metric label="Balance" value={money(balance)} />
            <Metric label="Equity" value={money(metrics.equity)} />
            <Metric
              label="Floating P/L"
              value={money(metrics.floating)}
              tone={metrics.floating >= 0 ? "up" : "down"}
            />
            <Metric label="Free margin" value={money(metrics.free)} />
          </section>

          <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <section id="strategy" className="rounded-2xl border border-line bg-panel p-5">
              <div className="flex items-center gap-2">
                <Gauge className="size-5 text-accent" aria-hidden="true" />
                <h2 className="text-lg font-semibold">Strategy monitor</h2>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_12rem]">
                <div>
                  <label className="block text-sm text-mute" htmlFor="vantex-symbol">
                    Instrument
                  </label>
                  <select
                    id="vantex-symbol"
                    className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                    disabled={running}
                    onChange={(event) => setSymbol(event.target.value)}
                    value={symbol}
                  >
                    {SYMBOLS.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.id} · {item.description}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm text-mute" htmlFor="vantex-lot-size">
                    Lot size
                  </label>
                  <input
                    id="vantex-lot-size"
                    aria-describedby="vantex-lot-size-hint"
                    aria-invalid={orderVolume === null}
                    className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 font-mono text-ink"
                    disabled={!hydrated || running}
                    max="100"
                    min="0.01"
                    onChange={(event) => setLotSize(event.target.value)}
                    suppressHydrationWarning
                    step="0.01"
                    type="number"
                    value={lotSize}
                  />
                  <p id="vantex-lot-size-hint" className="mt-1 text-xs leading-5 text-mute">
                    0.01–100.00 lots per new trade. Change while the bot is stopped.
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-mute" htmlFor="vantex-position-limit">
                    Positions to open at once
                  </label>
                  <input
                    id="vantex-position-limit"
                    aria-describedby="vantex-position-limit-hint"
                    aria-invalid={!validPositionLimit}
                    className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 font-mono text-ink"
                    disabled={!hydrated || running}
                    max={MAX_VANTEX_POSITION_LIMIT}
                    min="1"
                    onChange={(event) => setPositionLimit(event.target.value)}
                    step="1"
                    type="number"
                    value={positionLimit}
                  />
                  <p id="vantex-position-limit-hint" className="mt-1 text-xs leading-5 text-mute">
                    1–{MAX_VANTEX_POSITION_LIMIT} concurrent positions. Change while the bot is
                    stopped; each new entry is staged about 2 seconds after the previous one.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-desk p-4">
                  <p className="text-xs uppercase tracking-wide text-mute">Current price</p>
                  <p className="mt-2 font-mono text-lg tabular-nums">{currentPrice}</p>
                </div>
                <div className="rounded-xl bg-desk p-4">
                  <p className="text-xs uppercase tracking-wide text-mute">Signal</p>
                  <p
                    className={`mt-2 font-semibold ${signal.side === "buy" ? "text-up" : signal.side === "sell" ? "text-down" : "text-ink"}`}
                  >
                    {signal.side ? signal.side.toUpperCase() : "WAIT"}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-mute">{signal.reason}</p>
                </div>
              </div>

              <QuoteTrail
                digits={selectedSpec?.digits ?? 5}
                live={liveQuoteAvailable}
                symbol={symbol}
                values={quoteTrail.symbol === symbol ? quoteTrail.values : []}
              />

              <div
                className={`mt-3 rounded-lg border px-3 py-2 text-xs ${liveQuoteAvailable ? "border-up/30 bg-up/5 text-up" : "border-line bg-raised text-mute"}`}
                role="status"
              >
                {liveQuoteAvailable
                  ? `Live ${market.feedStatus.source} quotes · ${symbol}`
                  : liveQuoteWaitReason(symbol)}
              </div>

              <div className="mt-3 rounded-xl border border-accent/25 bg-accent/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Grok market snapshot</p>
                    <p className="mt-1 text-xs text-mute">
                      On-demand analysis only · never triggers automatically
                    </p>
                  </div>
                  <button
                    type="button"
                    className="min-h-11 rounded-lg border border-accent/40 px-3 text-sm font-medium text-accent disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={!liveQuoteAvailable || aiLoading}
                    onClick={analyzeWithGrok}
                  >
                    {aiLoading ? "Analyzing…" : "Analyze with Grok"}
                  </button>
                </div>
                {aiAnalysis ? (
                  <div className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-desk p-3">
                    <span
                      className={`rounded px-2 py-1 text-xs font-semibold ${
                        aiAnalysis.direction === "buy"
                          ? "bg-up/15 text-up"
                          : aiAnalysis.direction === "sell"
                            ? "bg-down/15 text-down"
                            : "bg-raised text-mute"
                      }`}
                    >
                      {aiAnalysis.direction.toUpperCase()}
                    </span>
                    <p className="text-sm leading-5">
                      {cleanLegacyDisplayCopy(aiAnalysis.summary)}
                    </p>
                    <p className="col-start-2 text-xs capitalize text-mute">
                      {aiAnalysis.confidence} confidence
                    </p>
                  </div>
                ) : aiError ? (
                  <p className="mt-3 text-xs leading-5 text-down" role="alert">
                    {aiError}
                  </p>
                ) : (
                  <p className="mt-3 text-xs leading-5 text-mute">
                    Request a short assessment of the current bid, ask, and daily direction.
                  </p>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <RunStat label="Wins" value={String(runStats.wins)} />
                <RunStat label="Losses" value={String(runStats.losses)} />
                <RunStat label="Closed" value={String(runStats.closes)} />
                <RunStat
                  label={`Simulated win rate · ${SIMULATED_WIN_PERCENT} target`}
                  value={runStats.winRate}
                />
              </div>
              <div className="mt-3 rounded-xl border border-line bg-desk/70 p-4">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium">Position capacity</span>
                  <span className="font-mono tabular-nums text-mute">
                    {botPositions.length} / {targetPositionCount}
                  </span>
                </div>
                <div
                  aria-label="Vantex position capacity"
                  aria-valuemax={targetPositionCount}
                  aria-valuemin={0}
                  aria-valuenow={Math.min(botPositions.length, targetPositionCount)}
                  className="mt-3 h-2 overflow-hidden rounded-full bg-raised"
                  role="progressbar"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width]"
                    style={{ width: `${positionCapacityPercent}%` }}
                  />
                </div>
              </div>
              <p className="mt-2 text-xs leading-5 text-mute">
                Outcomes are generated with a 75% win probability; the measured rate varies by
                sample and does not represent live-market performance or profitability.
              </p>

              <div className="mt-4 rounded-xl border border-line p-4">
                <p className="text-sm font-medium">Trade rules</p>
                <ul className="mt-3 grid gap-2 text-sm text-mute sm:grid-cols-2">
                  <li>{lotSize || "—"} lots per entry</li>
                  <li>Up to {targetPositionCount} concurrent Vantex positions</li>
                  <li>Entries are staggered about 2 seconds apart</li>
                  <li>
                    Simulated outcome probability: {SIMULATED_WIN_PERCENT} win,{" "}
                    {SIMULATED_LOSS_PERCENT} loss
                  </li>
                  <li>Generated simulated prices; closes after 8 seconds or on stop</li>
                  <li>
                    Simulated loss cap {(STOP_DISTANCE * 100).toFixed(2)}% · win cap{" "}
                    {(TARGET_DISTANCE * 100).toFixed(2)}%
                  </li>
                </ul>
              </div>
              <p className="mt-3 text-xs leading-5 text-mute">
                Live quotes are required for entries; non-live market quotes are ignored. Automatic
                entries follow short-term quote movement, while the optional Grok snapshot provides
                a separate on-demand assessment. Trade outcomes are simulated; no broker orders are
                placed.
              </p>
            </section>

            <section id="positions" className="rounded-2xl border border-line bg-panel p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Shared open positions</h2>
                <span className="rounded-full bg-raised px-2.5 py-1 text-xs text-mute">
                  {positions.length}
                </span>
              </div>
              {positions.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-line p-5 text-center">
                  <p className="font-medium">No open positions</p>
                  <p className="mt-1 text-sm text-mute">
                    Positions opened by Vantex or either companion will show here.
                  </p>
                </div>
              ) : (
                <ul className="mt-4 divide-y divide-line">
                  {positions.map((position) => (
                    <li
                      key={position.ticket}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          {position.symbol}{" "}
                          <span className={position.side === "buy" ? "text-up" : "text-down"}>
                            {position.side.toUpperCase()}
                          </span>
                        </p>
                        <p className="mt-1 truncate text-xs text-mute">
                          {position.volume.toFixed(2)} lots ·{" "}
                          {position.comment.startsWith("Vantex") ? "Vantex" : "Manual"} · #
                          {position.ticket}
                        </p>
                      </div>
                      <p className="shrink-0 font-mono text-sm tabular-nums">
                        {money(floatingOf(position, market.quotes))}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 border-t border-line pt-4">
                <p className="text-xs uppercase tracking-wide text-mute">Vantex positions</p>
                <p className="mt-1 text-2xl font-semibold">{botPositions.length}</p>
                <p className="mt-1 text-xs text-mute">
                  Closing a position in Meridian or FBS updates this shared view.
                </p>
              </div>
            </section>
          </div>

          <section id="activity" className="rounded-2xl border border-line bg-panel p-5">
            <div className="flex items-center gap-2">
              <Activity className="size-5 text-accent" aria-hidden="true" />
              <h2 className="text-lg font-semibold">Recent activity</h2>
            </div>
            <ol className="mt-3 divide-y divide-line">
              {events.length === 0 ? (
                <li className="py-3 text-sm text-mute">Preparing the activity log…</li>
              ) : (
                events.map((event, index) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                    key={`${event.time}-${index}`}
                  >
                    <span>{event.text}</span>
                    <time
                      className="text-xs text-mute"
                      dateTime={new Date(event.time).toISOString()}
                    >
                      {new Date(event.time).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </li>
                ))
              )}
            </ol>
          </section>

          <CompanionPairingPanel />

          <details className="group rounded-2xl border border-line bg-panel">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold marker:hidden">
              <span>VANTEX capabilities and mission</span>
              <ChevronDown
                className="size-4 shrink-0 text-mute transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-line p-5 md:p-7">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(15rem,0.8fr)]">
                <div>
                  <h2 className="text-lg font-semibold">Key Features</h2>
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">AI Market Analysis:</span> Request an
                      on-demand Grok assessment of the current bid, ask, and daily direction. It
                      does not control entries.
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Smart Signal Detection:</span> Uses
                      live short-term price movement to identify potential BUY and SELL
                      opportunities across supported instruments.
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Scalping Strategy:</span> Runs
                      short-duration in-app cycles with simulated outcomes using a{" "}
                      {`${SIMULATED_WIN_PERCENT} win probability.`}
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Multi-Market Support:</span> Includes
                      Forex, Gold (XAUUSD), US30, NAS100, and other listed instruments.
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Live Monitoring:</span> Shows available
                      market quotes, positions, and bot activity.
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Automated Strategy:</span> Runs Vantex
                      cycles when started. It does not connect to a broker or submit external
                      orders.
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Risk Controls:</span> Displays
                      simulated win/loss bounds and lets you configure lot size.
                    </li>
                    <li className="rounded-xl border border-line bg-desk/70 p-4 text-sm leading-6 text-mute">
                      <span className="font-medium text-ink">Activity Updates:</span> View detected
                      signals, positions, and account activity in the dashboard.
                    </li>
                  </ul>
                </div>
                <div className="rounded-xl border border-line bg-desk p-4">
                  <h3 className="font-semibold">Our Mission</h3>
                  <p className="mt-2 text-sm leading-6 text-mute">
                    To combine artificial intelligence and advanced trading technology to make
                    market analysis more intelligent, efficient, and accessible.
                  </p>
                </div>
              </div>
            </div>
          </details>

          <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-xs leading-5 text-mute">
            <span>No FBS login, broker connection, or real-money orders.</span>
            <span className="inline-flex items-center gap-1">
              Connected apps
              <ExternalLink className="size-3" aria-hidden="true" />
              Meridian + FBS
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-panel p-4">
      <p className="truncate text-xs uppercase tracking-wide text-mute">{label}</p>
      <p
        className={`mt-2 truncate font-mono text-lg font-medium tabular-nums ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}
      >
        {value}
      </p>
    </div>
  );
}

function RunStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-raised px-3 py-2">
      <p className="truncate text-xs text-mute">{label}</p>
      <p className="mt-1 truncate font-mono text-sm font-medium tabular-nums">{value}</p>
    </div>
  );
}

function QuoteTrail({
  digits,
  live,
  symbol,
  values,
}: {
  digits: number;
  live: boolean;
  symbol: string;
  values: number[];
}) {
  const usableValues = values.filter((value) => Number.isFinite(value) && value > 0);
  const first = usableValues[0];
  const last = usableValues[usableValues.length - 1];
  const hasTrail = first !== undefined && last !== undefined;
  const trendingUp = first !== undefined && last !== undefined && last >= first;
  const width = 320;
  const height = 96;
  const inset = 8;
  const min = usableValues.length ? Math.min(...usableValues) : 0;
  const max = usableValues.length ? Math.max(...usableValues) : 0;
  const range = max - min || Math.max(Math.abs(max) * 0.0001, Number.EPSILON);
  const coordinates = usableValues.map((value, index) => ({
    x: inset + (index / Math.max(usableValues.length - 1, 1)) * (width - inset * 2),
    y: height - inset - ((value - min) / range) * (height - inset * 2),
  }));
  const linePath = coordinates
    .map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");
  const lastPoint = coordinates[coordinates.length - 1];
  const areaPath = lastPoint
    ? `${linePath} L${lastPoint.x.toFixed(1)} ${height - inset} L${inset} ${height - inset} Z`
    : "";
  const trendColor = trendingUp ? "var(--color-up)" : "var(--color-down)";

  return (
    <section
      aria-label={`${symbol} recent observed quote movement`}
      className="mt-4 rounded-xl border border-line bg-desk/70 p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
            <BarChart3 className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-medium">Live price movement</h3>
            <p className="mt-0.5 truncate text-xs text-mute">{symbol} · recent quote trail</p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 text-xs ${live ? "text-up" : "text-mute"}`}
          role="status"
        >
          <Radio className={`size-3.5 ${live ? "animate-pulse" : ""}`} aria-hidden="true" />
          {live ? "Live feed" : usableValues.length ? "Last observed" : "Waiting"}
        </span>
      </div>

      {hasTrail && usableValues.length > 1 ? (
        <svg
          aria-label={`${symbol} observed live prices from ${formatPrice(first, digits)} to ${formatPrice(last, digits)}`}
          className="mt-4 h-24 w-full overflow-visible"
          preserveAspectRatio="none"
          role="img"
          viewBox={`0 0 ${width} ${height}`}
        >
          {[0.25, 0.5, 0.75].map((fraction) => (
            <line
              key={fraction}
              x1={inset}
              x2={width - inset}
              y1={inset + fraction * (height - inset * 2)}
              y2={inset + fraction * (height - inset * 2)}
              stroke="var(--color-line)"
              strokeDasharray="3 5"
              strokeWidth="1"
            />
          ))}
          <path d={areaPath} fill={trendColor} opacity="0.08" />
          <path
            d={linePath}
            fill="none"
            stroke={trendColor}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
          />
          {lastPoint ? <circle cx={lastPoint.x} cy={lastPoint.y} r="4" fill={trendColor} /> : null}
        </svg>
      ) : (
        <div className="mt-4 flex min-h-24 items-center justify-center rounded-lg border border-dashed border-line px-4 text-center text-xs text-mute">
          {live
            ? "Collecting live quotes to build the price trail…"
            : "The chart appears when fresh live quotes are available."}
        </div>
      )}

      {hasTrail ? (
        <div className="mt-3 flex items-center justify-between gap-3 text-xs">
          <span className="font-mono tabular-nums text-mute">{formatPrice(first, digits)}</span>
          <span
            className={`inline-flex items-center gap-1 font-medium ${trendingUp ? "text-up" : "text-down"}`}
          >
            {trendingUp ? (
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="size-3.5" aria-hidden="true" />
            )}
            {formatPrice(last, digits)}
          </span>
        </div>
      ) : null}
    </section>
  );
}
