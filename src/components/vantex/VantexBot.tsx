import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  CircleStop,
  ExternalLink,
  Gauge,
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
import { startSharedVantexBot, stopSharedVantexBot } from "@/lib/terminal/shared-account.functions";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import type { Quote, Side } from "@/lib/terminal/types";

const DEFAULT_LOT_SIZE = "0.01";
const WIN_TARGET = 10;
const MAX_CLOSED_TRADES = 12;
const STOP_DISTANCE = 0.0035;
const TARGET_DISTANCE = 0.007;

type Signal = { side: Side | null; reason: string };
type ActivityItem = { time: number; text: string };
type AiAnalysis = {
  direction: "buy" | "sell" | "wait";
  confidence: "low" | "medium" | "high";
  summary: string;
};

function momentumSignal(quote: Quote | undefined, symbol: string): Signal {
  const sessionOpen = market.sessionOpen[symbol];
  const mid = quote ? (quote.bid + quote.ask) / 2 : 0;
  const simulatedChange =
    market.feedStatus.source === "simulated" && quote && quote.time > 0 && sessionOpen > 0
      ? (mid / sessionOpen - 1) * 100
      : undefined;
  const change = quote?.dayChangePercent ?? simulatedChange;
  if (!quote || quote.time <= 0 || typeof change !== "number" || !Number.isFinite(change)) {
    return { side: null, reason: "Waiting for a valid daily price change." };
  }
  if (change > 0) {
    return { side: "buy", reason: `Daily momentum is up ${change.toFixed(2)}%.` };
  }
  if (change < 0) {
    return { side: "sell", reason: `Daily momentum is down ${Math.abs(change).toFixed(2)}%.` };
  }
  return { side: null, reason: "Waiting for a directional price move." };
}

function hasFreshLiveQuote(symbol: string): boolean {
  return isFreshLiveQuote(symbol, market.quotes[symbol], market.feedStatus);
}

function liveQuoteWaitReason(symbol: string): string {
  const feed = market.feedStatus;
  if (feed.source === "simulated") {
    return feed.error
      ? `Live Biquote unavailable: ${feed.error} Simulated prices are disabled for Vantex.`
      : "Waiting for live Biquote prices. Vantex will not trade simulated quotes.";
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
  const [symbol, setSymbol] = useState(bot.symbol || "EURUSD");
  const [lotSize, setLotSize] = useState(String(bot.volume || Number(DEFAULT_LOT_SIZE)));
  const [actionPending, setActionPending] = useState(false);
  const [commandError, setCommandError] = useState("");
  const [uiEvents, setUiEvents] = useState<ActivityItem[]>([]);
  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const running = bot.running;
  const status = commandError || bot.status;
  const events = [...uiEvents, ...bot.events].slice(0, 6);
  const runStats = { wins: bot.wins, losses: bot.losses, closes: bot.closes };

  const quote = market.quotes[symbol];
  const selectedSpec = getSymbol(symbol);
  const liveQuoteAvailable = hasFreshLiveQuote(symbol);
  const signal = liveQuoteAvailable
    ? symbol === "XAUUSD"
      ? { side: null, reason: "Gold picks a random buy or sell direction for every trade." }
      : momentumSignal(quote, symbol)
    : { side: null, reason: liveQuoteWaitReason(symbol) };
  const orderVolume = normalizeVolume(Number(lotSize));
  const metrics = accountMetrics(positions, market.quotes, balance, leverage);
  const currentPrice =
    liveQuoteAvailable && quote && selectedSpec
      ? formatPrice((quote.bid + quote.ask) / 2, selectedSpec.digits)
      : "\u2014";
  const botPositions = positions.filter((position) => position.comment.startsWith("Vantex"));

  useEffect(() => {
    if (!bot.running) return;
    setSymbol(bot.symbol);
    setLotSize(bot.volume.toFixed(2));
  }, [bot.running, bot.symbol, bot.volume]);

  useEffect(() => {
    setAiAnalysis(null);
    setAiError("");
  }, [symbol]);

  const startBot = async () => {
    if (orderVolume === null) {
      setCommandError("Lot size must be between 0.01 and 100.00.");
      return;
    }
    setActionPending(true);
    setCommandError("");
    try {
      const result = await startSharedVantexBot({ data: { symbol, volume: orderVolume } });
      useTerminal.setState(result.account);
    } catch (error) {
      setCommandError(error instanceof Error ? error.message : "Unable to start the paper bot.");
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
      setCommandError(error instanceof Error ? error.message : "Unable to stop the paper bot.");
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
    <div className="min-h-dvh bg-desk text-ink">
      <MarketRuntime source="vantex" />
      <div className="mx-auto max-w-6xl px-4 pb-8 pt-4 md:px-8 md:pt-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-accent/15 text-accent">
              <Bot className="size-6" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-widest text-accent">VANTEX</p>
              <h1 className="text-lg font-semibold leading-6">AI Paper Bot</h1>
            </div>
          </div>
          <nav aria-label="Connected apps" className="flex items-center gap-2">
            <a
              className="min-h-11 rounded-lg border border-line px-3 py-2 text-sm text-mute hover:bg-raised hover:text-ink"
              href="/"
            >
              Meridian
            </a>
            <a
              className="min-h-11 rounded-lg border border-line px-3 py-2 text-sm text-mute hover:bg-raised hover:text-ink"
              href="/fbs"
            >
              FBS
            </a>
          </nav>
        </header>

        <main className="mt-5 space-y-4">
          <section className="rounded-2xl border border-line bg-panel p-5 md:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-sm font-medium text-accent">THIRD APP · SHARED PAPER ACCOUNT</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">
                  Live-market paper trades, with randomized simulated exits.
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-mute">
                  Vantex uses fresh Biquote prices and follows momentum on most symbols. Gold picks
                  a random buy or sell direction, with simulated P/L that can swing both ways. No
                  simulated quotes are used for entries.
                </p>
              </div>
              <div
                className={`flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm ${running ? "border-up/40 bg-up/10 text-up" : "border-line bg-raised text-mute"}`}
              >
                <span className={`size-2 rounded-full ${running ? "bg-up" : "bg-mute"}`} />
                {running ? "Running paper cycles" : "Stopped"}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-3 rounded-xl border border-line bg-desk p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-medium">Paper mode only</p>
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
                {bot.stopAfterClose ? "Stopping..." : running ? "Stop bot" : "Start paper bot"}
              </button>
            </div>
            <p className="mt-2 text-xs leading-5 text-mute">
              No-cost mode: the bot advances while Vantex, FBS, or Meridian is active. It pauses if
              your phone closes or suspends all three apps, then resumes when one is active again.
            </p>
          </section>

          <CompanionPairingPanel />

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
            <section className="rounded-2xl border border-line bg-panel p-5">
              <div className="flex items-center gap-2">
                <Gauge className="size-5 text-accent" aria-hidden="true" />
                <h2 className="text-lg font-semibold">Strategy monitor</h2>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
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
                    {symbol === "XAUUSD" && liveQuoteAvailable
                      ? "RANDOM"
                      : signal.side
                        ? signal.side.toUpperCase()
                        : "WAIT"}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-mute">{signal.reason}</p>
                </div>
              </div>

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
                    <p className="text-sm leading-5">{aiAnalysis.summary}</p>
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

              <div className="mt-3 grid grid-cols-3 gap-2">
                <RunStat label="Wins" value={`${runStats.wins}/${WIN_TARGET}`} />
                <RunStat label="Losses" value={String(runStats.losses)} />
                <RunStat label="Closed" value={`${runStats.closes}/${MAX_CLOSED_TRADES}`} />
              </div>

              <div className="mt-4 rounded-xl border border-line p-4">
                <p className="text-sm font-medium">Run limits</p>
                <ul className="mt-3 grid gap-2 text-sm text-mute sm:grid-cols-2">
                  <li>{lotSize || "—"} lots per entry</li>
                  <li>One Vantex position at a time</li>
                  <li>
                    Random close over 8 seconds; pip range scales to market volatility and time
                  </li>
                  <li>
                    {(SIMULATED_WIN_PROBABILITY * 100).toFixed(0)}% simulated win chance per close;
                    actual results vary
                  </li>
                  <li>Goal: {WIN_TARGET} profitable closes</li>
                  <li>
                    Protective SL {(STOP_DISTANCE * 100).toFixed(2)}% · TP{" "}
                    {(TARGET_DISTANCE * 100).toFixed(2)}%
                  </li>
                </ul>
              </div>
              <p className="mt-3 text-xs leading-5 text-mute">
                Live quotes are required for entries; feed-simulated market quotes are ignored.
                Automatic entries use a simple momentum rule, while the optional Grok snapshot
                provides a separate on-demand assessment. Simulated exits may result in profit or
                loss, with short-duration pip movement scaled to instrument volatility and elapsed
                time. This remains paper-only.
              </p>
            </section>

            <section className="rounded-2xl border border-line bg-panel p-5">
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

          <section className="rounded-2xl border border-line bg-panel p-5">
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

          <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-xs leading-5 text-mute">
            <span>
              Simulated trading only. No FBS login, broker connection, or real-money orders.
            </span>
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
