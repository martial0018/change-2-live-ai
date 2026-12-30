import { memo, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Activity,
  BarChart3,
  Bot,
  Building2,
  Check,
  CircleStop,
  ChevronDown,
  Gauge,
  Radio,
  Sparkles,
} from "lucide-react";
import * as Select from "@radix-ui/react-select";
import { MarketRuntime } from "@/components/terminal/MarketRuntime";
import { CompanionPairingPanel } from "@/components/vantex/CompanionPairingPanel";
import { accountMetrics, floatingOf } from "@/lib/terminal/trading";
import { isFreshLiveQuote } from "@/lib/terminal/live-execution";
import { formatMoney, formatPrice, normalizeVolume } from "@/lib/terminal/math";
import { market } from "@/lib/terminal/engine";
import { getSymbol, SYMBOLS } from "@/lib/terminal/symbols";
import { cleanLegacyDisplayCopy } from "@/lib/terminal/display-copy";
import {
  DEFAULT_VANTEX_POSITION_LIMIT,
  MAX_VANTEX_POSITION_LIMIT,
} from "@/lib/terminal/shared-account";
import type { VantexBotState } from "@/lib/terminal/shared-account";
import { projectVantexPositionMarks } from "@/lib/terminal/vantex-bot";
import { startSharedVantexBot, stopSharedVantexBot } from "@/lib/terminal/shared-account.functions";
import { requestVantexAnalysis } from "@/lib/terminal/vantex-analysis.functions";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import {
  BROKER_ICON_PATHS,
  BROKER_OPTIONS,
  BROKER_SERVER_PRESETS,
} from "@/lib/terminal/brokers";
import type { Position, Quote, Side } from "@/lib/terminal/types";

const DEFAULT_LOT_SIZE = "0.01";

type Signal = { side: Side | null; reason: string };
type ActivityItem = { time: number; text: string };
type DashboardSection = "overview" | "broker" | "strategy" | "positions";
type AiAnalysis = {
  direction: "buy" | "sell" | "wait";
  confidence: "low" | "medium" | "high";
  summary: string;
};

function getDashboardSection(hash: string): DashboardSection {
  switch (hash.slice(1)) {
    case "broker":
      return "broker";
    case "strategy":
      return "strategy";
    case "positions":
      return "positions";
    default:
      return "overview";
  }
}

function BrokerMark({ broker }: { broker: string }) {
  const iconPath = BROKER_ICON_PATHS[broker];
  if (iconPath) {
    return (
      <img
        alt=""
        className="size-8 shrink-0 rounded-lg border border-line bg-white p-1 object-contain"
        src={iconPath}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-raised text-mute"
    >
      <Building2 className="size-4" />
    </span>
  );
}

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
  const activeSection = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("hashchange", onStoreChange);
      return () => window.removeEventListener("hashchange", onStoreChange);
    },
    () => getDashboardSection(window.location.hash),
    () => "overview",
  );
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
  const [selectedBroker, setSelectedBroker] = useState("");
  const [selectedServerChoice, setSelectedServerChoice] = useState("");
  const [brokerConnectionState, setBrokerConnectionState] = useState<
    "idle" | "connecting" | "connected"
  >("idle");
  const [brokerFieldsEntered, setBrokerFieldsEntered] = useState({
    name: false,
    login: false,
    password: false,
    server: false,
  });
  const [actionPending, setActionPending] = useState(false);
  const [commandError, setCommandError] = useState("");
  const [uiEvents, setUiEvents] = useState<ActivityItem[]>([]);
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

  const orderVolume = normalizeVolume(Number(lotSize));
  const positionLimitValue = Number(positionLimit);
  const validPositionLimit =
    Number.isSafeInteger(positionLimitValue) &&
    positionLimitValue >= 1 &&
    positionLimitValue <= MAX_VANTEX_POSITION_LIMIT;
  const brokerDetailsEntered =
    selectedBroker !== "" &&
    brokerFieldsEntered.login &&
    brokerFieldsEntered.password &&
    brokerFieldsEntered.server &&
    (selectedBroker !== "other" || brokerFieldsEntered.name);
  const serverPresets = BROKER_SERVER_PRESETS[selectedBroker] ?? [];
  const updateBrokerField = (field: keyof typeof brokerFieldsEntered, value: string) => {
    setBrokerConnectionState("idle");
    setBrokerFieldsEntered((current) => ({ ...current, [field]: value.trim().length > 0 }));
  };

  useEffect(() => {
    if (brokerConnectionState !== "connecting") return;
    const timeoutId = setTimeout(() => setBrokerConnectionState("connected"), 800);
    return () => clearTimeout(timeoutId);
  }, [brokerConnectionState]);

  useEffect(() => {
    if (!hydrated) return;
    setPositionLimit(String(configuredPositionLimit));
    if (bot.running) {
      setSymbol(bot.symbol);
      setLotSize(bot.volume.toFixed(2));
    }
  }, [hydrated, bot.running, bot.symbol, bot.volume, configuredPositionLimit]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeSection]);

  const recordAnalysis = useCallback((analysis: AiAnalysis) => {
    setUiEvents((current) =>
      [
        {
          time: Date.now(),
          text: `Grok snapshot - ${analysis.direction.toUpperCase()} - ${analysis.summary}`,
        },
        ...current,
      ].slice(0, 6),
    );
  }, []);

  const startBot = async () => {
    if (brokerConnectionState !== "connected") {
      setCommandError("Connect a broker first. The bot cannot start until the broker status is Connected.");
      return;
    }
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
      if (!result?.account) {
        throw new Error("The VANTEX server returned no account state. Sync and try again.");
      }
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
      if (!result?.account) {
        throw new Error("The VANTEX server returned no account state. Sync and try again.");
      }
      useTerminal.setState(result.account);
    } catch (error) {
      setCommandError(error instanceof Error ? error.message : "Unable to stop the bot.");
    } finally {
      setActionPending(false);
    }
  };

  const dashboardLinks = [
    { label: "Home", href: "#overview", Icon: Bot },
    { label: "Brokers", href: "#broker", Icon: Building2 },
    { label: "Strategy", href: "#strategy", Icon: Gauge },
    { label: "Positions", href: "#positions", Icon: BarChart3 },
  ];

  return (
    <div className="vantex-dashboard mx-auto min-h-dvh max-w-[430px] bg-desk text-ink md:max-w-none">
      <MarketRuntime source="vantex" />
      <div className="mx-auto max-w-6xl px-3 pb-24 pt-3 sm:px-4 md:px-8 md:pb-8 md:pt-6">
        <header className="vantex-header flex flex-wrap items-center justify-between gap-3 pb-3 md:pb-4">
          <div className="flex items-center gap-3">
            <span className="vantex-brand-mark flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl">
              <img alt="" aria-hidden="true" className="size-full object-cover" src="/vantex-ai-logo.png" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-widest text-accent">VANTEX</p>
              <h1 className="text-lg font-semibold leading-6">Vantex AI Bot</h1>
            </div>
          </div>
          <div className="vantex-system-chip" role="status">
            <span aria-hidden="true" />
            AI systems ready
          </div>
        </header>

        <nav
          aria-label="VANTEX dashboard sections"
          className="mt-3 hidden overflow-x-auto scroll-thin sm:mt-4 md:block"
        >
          <div className="grid grid-cols-4 gap-1 border-b border-line pb-2 sm:flex sm:min-w-max sm:gap-2 sm:pb-3">
            {dashboardLinks.map(({ label, href }) => (
              <a
                key={href}
                aria-current={activeSection === href.slice(1) ? "page" : undefined}
                className={`flex min-h-11 items-center justify-center rounded-lg px-1 text-center text-xs transition-colors hover:bg-raised sm:px-3 sm:text-sm ${
                  activeSection === href.slice(1)
                    ? "bg-raised text-ink"
                    : "text-mute hover:text-ink"
                }`}
                href={href}
              >
                {label}
              </a>
            ))}
          </div>
        </nav>

        <main className="mt-3 space-y-3 sm:mt-5 sm:space-y-4">
          <div hidden={activeSection !== "overview"}>
            <section
              id="overview"
              aria-labelledby="home-heading"
              className="vantex-overview rounded-2xl border border-line bg-panel p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="vantex-eyebrow">Trading command center</p>
                  <h2 id="home-heading" className="mt-1 text-2xl font-semibold tracking-tight">
                    Home
                  </h2>
                </div>
                <div
                  className={`vantex-status relative flex min-h-9 items-center gap-2 rounded-full border px-3 text-xs ${running ? "border-up/40 bg-up/10 text-up" : "border-line bg-raised text-mute"}`}
                  role="status"
                >
                  <span
                    className={`size-2 rounded-full ${running ? "animate-pulse bg-up" : "bg-mute"}`}
                  />
                  {running ? "Running cycles" : "Stopped"}
                </div>
              </div>

              <div
                className={`vantex-control mt-3 flex flex-col gap-3 rounded-xl border border-line bg-desk/80 p-3 sm:flex-row sm:items-center sm:justify-between ${
                  commandError ? "sm:flex-wrap" : ""
                }`}
              >
                {commandError || running || bot.stopAfterClose ? (
                  <p
                    className={`w-full min-w-0 text-sm leading-5 ${
                      commandError ? "sm:basis-full sm:flex-none" : "sm:flex-1"
                    } ${commandError ? "text-down" : "text-mute"}`}
                    role={commandError ? "alert" : "status"}
                  >
                    {status}
                  </p>
                ) : null}
                <button
                  type="button"
                  className={`vantex-primary-button flex w-full shrink-0 items-center gap-3 overflow-hidden rounded-2xl px-3.5 font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${running ? "is-running" : ""}`}
                  disabled={
                    !hydrated ||
                    actionPending ||
                    bot.stopAfterClose ||
                    (!running && brokerConnectionState !== "connected")
                  }
                  onClick={running ? stopBot : startBot}
                >
                  <span className="vantex-button-glow" aria-hidden="true" />
                  <span className="vantex-button-icon">
                    {running ? (
                      <CircleStop className="size-4" aria-hidden="true" />
                    ) : (
                      <Sparkles className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <span className="vantex-button-copy">
                    <span className="vantex-button-label">
                      {bot.stopAfterClose ? "Stopping..." : running ? "Stop bot" : "Start bot"}
                    </span>
                    <span className="vantex-button-detail">
                      {bot.stopAfterClose
                        ? "Closing active cycles"
                        : running
                          ? "Terminate active cycles"
                          : brokerConnectionState === "connected"
                            ? "Launch trading engine"
                            : "Connect broker first"}
                    </span>
                  </span>
                  <span className="vantex-button-arrow" aria-hidden="true">
                    <span />
                  </span>
                </button>
              </div>

              <p className="mt-2 text-xs text-mute">
                Runs until stopped. Keep an app open to let bot cycles continue.
              </p>
              <div className="vantex-market-card mt-4">
                <div className="vantex-market-head">
                  <div>
                    <p className="vantex-market-symbol">EUR / USD</p>
                    <p className="vantex-market-caption">FOREX MARKET VIEW</p>
                  </div>
                  <div className="vantex-market-live">
                    <span aria-hidden="true" />
                    Animated
                  </div>
                </div>
                <div className="vantex-candle-chart" aria-label="Advanced animated EUR USD market visualization">
                  <div className="vantex-chart-toolbar" aria-hidden="true">
                    <span>O 1.0848</span><span>H 1.0864</span><span>L 1.0839</span><span>C 1.0858</span>
                  </div>
                  <svg aria-hidden="true" className="vantex-terminal-chart" viewBox="0 0 330 150" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id="vantex-volume-up" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#3dd598" stopOpacity=".7" />
                        <stop offset="1" stopColor="#3dd598" stopOpacity=".12" />
                      </linearGradient>
                      <linearGradient id="vantex-volume-down" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#ff5d62" stopOpacity=".65" />
                        <stop offset="1" stopColor="#ff5d62" stopOpacity=".12" />
                      </linearGradient>
                      <filter id="vantex-candle-glow">
                        <feGaussianBlur stdDeviation="1.2" result="blur" />
                        <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                      </filter>
                    </defs>
                    {[18,39,60,81,102].map((y) => <line key={`h-${y}`} className="vantex-chart-grid-line" x1="0" x2="298" y1={y} y2={y} />)}
                    {[18,58,98,138,178,218,258,298].map((x) => <line key={`v-${x}`} className="vantex-chart-grid-line" x1={x} x2={x} y1="8" y2="138" />)}
                    <polyline className="vantex-sma-line" points="18,78 38,74 58,71 78,65 98,69 118,61 138,57 158,62 178,54 198,49 218,52 238,46 258,42 278,38" fill="none" />
                    {[
                      [18,78,64,88,71,8],[38,74,59,83,69,13],[58,69,55,79,63,17],[78,63,48,74,58,11],
                      [98,58,43,70,64,20],[118,64,50,73,56,15],[138,56,40,68,51,24],[158,51,36,65,57,18],
                      [178,57,42,69,49,13],[198,49,33,60,44,25],[218,44,29,55,50,20],[238,50,35,61,41,28],
                      [258,41,26,53,36,16],[278,36,21,48,31,22],
                    ].map(([x, open, high, low, close, volume], index) => {
                      const up = close <= open;
                      const bodyTop = Math.min(open, close);
                      const bodyHeight = Math.max(Math.abs(open - close), 3);
                      return (
                        <g className="vantex-candle-set" style={{ "--candle-index": index } as CSSProperties} key={x}>
                          <line className={up ? "vantex-wick-up" : "vantex-wick-down"} x1={x} x2={x} y1={high} y2={low} />
                          <rect className={up ? "vantex-body-up" : "vantex-body-down"} x={x - 4.5} y={bodyTop} width="9" height={bodyHeight} rx="1" filter="url(#vantex-candle-glow)" />
                          <rect className="vantex-volume-bar" x={x - 4.5} y={138 - volume * 0.28} width="9" height={volume * 0.28} fill={up ? "url(#vantex-volume-up)" : "url(#vantex-volume-down)"} />
                        </g>
                      );
                    })}
                    <line className="vantex-current-line" x1="0" x2="298" y1="31" y2="31" />
                    <rect className="vantex-price-tag" x="298" y="24" width="32" height="14" rx="2" />
                    <text className="vantex-price-text" x="301" y="34">1.0858</text>
                    <text className="vantex-axis-text" x="301" y="21">1.087</text>
                    <text className="vantex-axis-text" x="301" y="64">1.085</text>
                    <text className="vantex-axis-text" x="301" y="107">1.083</text>
                    <line className="vantex-crosshair-x" x1="198" x2="198" y1="8" y2="138" />
                    <line className="vantex-crosshair-y" x1="0" x2="298" y1="49" y2="49" />
                    <circle className="vantex-crosshair-point" cx="198" cy="49" r="2.5" />
                  </svg>
                  <span className="vantex-chart-sweep" aria-hidden="true" />
                </div>
                <div className="vantex-market-foot">
                  <span>1H</span>
                  <span>4H</span>
                  <span className="is-active">1D</span>
                  <span>1W</span>
                  <strong>Visualization only</strong>
                </div>
              </div>
              <div className="vantex-home-settings mt-4">
                <div className="vantex-home-settings-head">
                  <div>
                    <p>Trading setup</p>
                    <span>Configure before launch</span>
                  </div>
                  <span className={running ? "is-running" : ""}>{running ? "Locked" : "Editable"}</span>
                </div>
                <div className="vantex-home-settings-grid">
                  <div className="vantex-home-field vantex-home-field-wide">
                    <label htmlFor="vantex-home-symbol">Instrument</label>
                    <select
                      id="vantex-home-symbol"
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
                  <div className="vantex-home-field">
                    <label htmlFor="vantex-home-lot-size">Lot size</label>
                    <input
                      id="vantex-home-lot-size"
                      aria-invalid={orderVolume === null}
                      disabled={!hydrated || running}
                      max="100"
                      min="0.01"
                      onChange={(event) => setLotSize(event.target.value)}
                      step="0.01"
                      type="number"
                      value={lotSize}
                    />
                  </div>
                  <div className="vantex-home-field">
                    <label htmlFor="vantex-home-position-limit">Positions at once</label>
                    <input
                      id="vantex-home-position-limit"
                      aria-invalid={!validPositionLimit}
                      disabled={!hydrated || running}
                      max={MAX_VANTEX_POSITION_LIMIT}
                      min="1"
                      onChange={(event) => setPositionLimit(event.target.value)}
                      step="1"
                      type="number"
                      value={positionLimit}
                    />
                  </div>
                </div>
              </div>
              <div className="vantex-section-label mt-4">
                <span>Account overview</span>
                <span>Live</span>
              </div>
              <VantexAccountOverview
                balance={balance}
                bot={bot}
                leverage={leverage}
                positions={positions}
              />
            </section>
          </div>

          <div hidden={activeSection !== "broker"}>
            <section
              id="broker"
              aria-labelledby="broker-heading"
              className="vantex-section-panel rounded-2xl border border-line bg-panel p-4 sm:p-5"
            >
              <div>
                <h2 id="broker-heading" className="text-lg font-semibold">
                  Connect a broker
                </h2>
                <p className="mt-1 text-sm leading-5 text-mute">
                  Select your broker to enter its account login, password, and server.
                </p>
              </div>
              <div className="mt-4 max-w-xl">
                <label className="block text-sm text-mute" htmlFor="vantex-broker">
                  Broker
                </label>
                <Select.Root
                  onValueChange={(broker) => {
                    setSelectedBroker(broker);
                    setSelectedServerChoice("");
                    setBrokerConnectionState("idle");
                    setBrokerFieldsEntered({
                      name: false,
                      login: false,
                      password: false,
                      server: false,
                    });
                  }}
                  value={selectedBroker}
                >
                  <Select.Trigger
                    aria-label="Broker"
                    className="mt-2 flex min-h-12 w-full items-center justify-between rounded-lg border border-line bg-desk px-3 text-left text-ink outline-none focus-visible:border-up/50 focus-visible:ring-2 focus-visible:ring-up/20"
                    id="vantex-broker"
                  >
                    <Select.Value placeholder="Select a broker" />
                    <Select.Icon>
                      <ChevronDown aria-hidden="true" className="size-4 text-mute" />
                    </Select.Icon>
                  </Select.Trigger>
                  <Select.Portal>
                    <Select.Content
                      className="z-50 max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-line bg-panel p-1 text-ink shadow-xl"
                      position="popper"
                      sideOffset={6}
                    >
                      <Select.Viewport>
                        {BROKER_OPTIONS.map((broker) => (
                          <Select.Item
                            className="relative flex min-h-12 cursor-pointer select-none items-center rounded-lg px-3 py-2 pr-9 text-sm outline-none data-[highlighted]:bg-raised"
                            key={broker.value}
                            value={broker.value}
                          >
                            <Select.ItemText>
                              <span className="flex items-center gap-3">
                                <BrokerMark broker={broker.value} />
                                {broker.label}
                              </span>
                            </Select.ItemText>
                            <Select.ItemIndicator className="absolute right-3 text-up">
                              <Check aria-hidden="true" className="size-4" />
                            </Select.ItemIndicator>
                          </Select.Item>
                        ))}
                      </Select.Viewport>
                    </Select.Content>
                  </Select.Portal>
                </Select.Root>
              </div>
              {selectedBroker ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {selectedBroker === "other" ? (
                    <div>
                      <label className="block text-sm text-mute" htmlFor="vantex-broker-name">
                        Broker name
                      </label>
                      <input
                        id="vantex-broker-name"
                        autoComplete="off"
                        className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                        placeholder="Enter broker name"
                        onChange={(event) => updateBrokerField("name", event.target.value)}
                        type="text"
                      />
                    </div>
                  ) : null}
                  <div>
                    <label className="block text-sm text-mute" htmlFor="vantex-broker-login">
                      Login / account ID
                    </label>
                    <input
                      id="vantex-broker-login"
                      autoComplete="off"
                      className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                      placeholder="Enter your account login"
                      onChange={(event) => updateBrokerField("login", event.target.value)}
                      type="text"
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-mute" htmlFor="vantex-broker-password">
                      Password
                    </label>
                    <input
                      id="vantex-broker-password"
                      autoComplete="new-password"
                      className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                      placeholder="Enter your password"
                      onChange={(event) => updateBrokerField("password", event.target.value)}
                      type="password"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm text-mute" htmlFor="vantex-broker-server">
                      Server
                    </label>
                    {serverPresets.length > 0 ? (
                      <select
                        id="vantex-broker-server"
                        autoComplete="off"
                        className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                        onChange={(event) => {
                          const server = event.target.value;
                          setSelectedServerChoice(server);
                          setBrokerConnectionState("idle");
                          setBrokerFieldsEntered((current) => ({
                            ...current,
                            server: serverPresets.some((option) => option.value === server),
                          }));
                        }}
                        value={selectedServerChoice}
                      >
                        <option value="">Choose a server suggestion</option>
                        {serverPresets.map((server) => (
                          <option key={server.value} value={server.value}>
                            {server.label}
                          </option>
                        ))}
                        <option value="manual">Enter server manually</option>
                      </select>
                    ) : (
                      <input
                        id="vantex-broker-server"
                        autoComplete="off"
                        className="mt-2 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                        placeholder="Enter the exact server assigned to your account"
                        onChange={(event) => updateBrokerField("server", event.target.value)}
                        type="text"
                      />
                    )}
                    {serverPresets.length > 0 && selectedServerChoice === "manual" ? (
                      <input
                        id="vantex-broker-server-manual"
                        aria-label="Custom broker server"
                        autoComplete="off"
                        className="mt-3 min-h-12 w-full rounded-lg border border-line bg-desk px-3 text-ink"
                        placeholder="Enter the exact server assigned to your account"
                        onChange={(event) => updateBrokerField("server", event.target.value)}
                        type="text"
                      />
                    ) : null}
                    <p className="mt-2 text-xs leading-5 text-mute">
                      {serverPresets.length > 0
                        ? "Example server names only; server IDs vary by account and region. Confirm the exact name in your broker portal or email, or enter it manually."
                        : "Use the exact server name from your broker's welcome email, account portal, or MT5 server search."}
                    </p>
                  </div>
                </div>
              ) : null}
              {brokerDetailsEntered ? (
                <button
                  className={`vantex-broker-status mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-sm font-semibold ${
                    brokerConnectionState === "connected"
                      ? "is-connected border-up/35 bg-up/10 text-up"
                      : brokerConnectionState === "connecting"
                        ? "border-accent/35 bg-accent/10 text-accent"
                        : "border-line bg-raised text-mute"
                  }`}
                  aria-live="polite"
                  disabled={
                    brokerConnectionState === "connecting" || brokerConnectionState === "connected"
                  }
                  onClick={() => setBrokerConnectionState("connecting")}
                  type="button"
                >
                  {brokerConnectionState === "connecting" ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="inline-block size-3 animate-spin rounded-full border-2 border-current border-r-transparent"
                      />
                      Connecting...
                    </>
                  ) : brokerConnectionState === "connected" ? (
                    <>
                      <span className="vantex-broker-status-icon">
                        <Check className="size-3.5" aria-hidden="true" />
                      </span>
                      Connected
                    </>
                  ) : (
                    <>
                      <span className="vantex-broker-status-dot" aria-hidden="true" />
                      Connect
                    </>
                  )}
                </button>
              ) : selectedBroker ? (
                <p
                  className="mt-4 rounded-lg border border-line bg-raised px-3 py-2 text-sm text-mute"
                  role="status"
                >
                  {selectedBroker === "other"
                    ? "Enter broker name, login, password, and server to get ready to connect."
                    : "Enter login, password, and server to get ready to connect."}
                </p>
              ) : null}
            </section>
            <CompanionPairingPanel />
          </div>

          <div className="space-y-4">
            <div hidden={activeSection !== "strategy"}>
              <section id="strategy" className="vantex-section-panel rounded-2xl border border-line bg-panel p-5">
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

                <VantexStrategyLivePanel
                  lastObservedMid={bot.lastObservedMid}
                  onAnalysis={recordAnalysis}
                  symbol={symbol}
                />

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <RunStat label="Wins" value={String(runStats.wins)} />
                  <RunStat label="Losses" value={String(runStats.losses)} />
                  <RunStat label="Closed" value={String(runStats.closes)} />
                  <RunStat label="Simulated win rate" value={runStats.winRate} />
                </div>
              </section>
            </div>

            <div hidden={activeSection !== "positions"}>
              <section id="positions" className="vantex-section-panel rounded-2xl border border-line bg-panel p-5">
                <h2 className="text-lg font-semibold">Open positions</h2>
                <VantexOpenPositions bot={bot} positions={positions} />
              </section>
            </div>
          </div>

          <section
            id="activity"
            className="vantex-section-panel rounded-2xl border border-line bg-panel p-5"
            hidden={activeSection !== "positions"}
          >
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
        </main>
      </div>
      <nav
        aria-label="VANTEX bottom navigation"
        className="vantex-mobile-nav fixed inset-x-0 bottom-0 z-50 border-t border-line bg-panel/95 px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-[430px] grid-cols-4 gap-1">
          {dashboardLinks.map(({ label, href, Icon }) => (
            <a
              aria-current={activeSection === href.slice(1) ? "page" : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg text-[11px] transition-colors hover:bg-raised ${
                activeSection === href.slice(1) ? "bg-raised text-ink" : "text-mute hover:text-ink"
              }`}
              href={href}
              key={href}
            >
              <Icon aria-hidden="true" className="size-5" />
              <span>{label}</span>
            </a>
          ))}
        </div>
      </nav>
    </div>
  );
}

const VantexAccountOverview = memo(function VantexAccountOverview({
  balance,
  bot,
  leverage,
  positions,
}: {
  balance: number;
  bot: VantexBotState;
  leverage: number;
  positions: Position[];
}) {
  useMarketRev();
  const displayedPositions = hasFreshLiveQuote(bot.symbol)
    ? projectVantexPositionMarks(positions, bot, market.quotes)
    : positions;
  const metrics = accountMetrics(displayedPositions, market.quotes, balance, leverage);

  return (
    <div aria-label="Shared account summary" className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <Metric label="Balance" value={money(balance)} />
      <Metric label="Equity" value={money(metrics.equity)} />
      <Metric
        label="Floating P/L"
        value={money(metrics.floating)}
        tone={metrics.floating >= 0 ? "up" : "down"}
      />
      <Metric label="Free margin" value={money(metrics.free)} />
    </div>
  );
});

const VantexStrategyLivePanel = memo(function VantexStrategyLivePanel({
  lastObservedMid,
  onAnalysis,
  symbol,
}: {
  lastObservedMid: number | null;
  onAnalysis: (analysis: AiAnalysis) => void;
  symbol: string;
}) {
  useMarketRev();
  const [quoteTrail, setQuoteTrail] = useState<{ symbol: string; values: number[] }>({
    symbol: "",
    values: [],
  });
  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const quote = market.quotes[symbol];
  const quoteMid = quote ? (quote.bid + quote.ask) / 2 : null;
  const selectedSpec = getSymbol(symbol);
  const liveQuoteAvailable = hasFreshLiveQuote(symbol);
  const signal = liveQuoteAvailable
    ? momentumSignal(quote, lastObservedMid)
    : { side: null, reason: liveQuoteWaitReason(symbol) };
  const currentPrice =
    liveQuoteAvailable && quote && selectedSpec
      ? formatPrice((quote.bid + quote.ask) / 2, selectedSpec.digits)
      : "\u2014";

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

  const analyzeWithGrok = async () => {
    if (!quote || !liveQuoteAvailable) {
      setAiError(liveQuoteWaitReason(symbol));
      return;
    }
    setAiLoading(true);
    setAiError("");
    try {
      const analysis = await requestVantexAnalysis({
        data: {
          symbol,
          bid: quote.bid,
          ask: quote.ask,
          dayChangePercent: quote.dayChangePercent,
        },
      });
      setAiAnalysis(analysis);
      onAnalysis(analysis);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "Could not reach Grok analysis.");
      setAiAnalysis(null);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <>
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
            <p className="text-sm leading-5">{cleanLegacyDisplayCopy(aiAnalysis.summary)}</p>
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
    </>
  );
});

const VantexOpenPositions = memo(function VantexOpenPositions({
  bot,
  positions,
}: {
  bot: VantexBotState;
  positions: Position[];
}) {
  useMarketRev();
  const displayedPositions = hasFreshLiveQuote(bot.symbol)
    ? projectVantexPositionMarks(positions, bot, market.quotes)
    : positions;

  if (displayedPositions.length === 0) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-line p-5 text-center">
        <p className="font-medium">No open positions</p>
      </div>
    );
  }

  return (
    <ul className="mt-4 divide-y divide-line">
      {displayedPositions.map((position) => {
        const profit = floatingOf(position, market.quotes);
        return (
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
                {position.comment.startsWith("Vantex") ? "Vantex" : "Manual"} · #{position.ticket}
              </p>
            </div>
            <p
              className={`shrink-0 font-mono text-sm tabular-nums ${profit < 0 ? "text-down" : "text-accent"}`}
            >
              {money(profit)}
            </p>
          </li>
        );
      })}
    </ul>
  );
});

function Metric({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="vantex-metric min-w-0 rounded-xl border border-line bg-panel p-3.5">
      <span className="vantex-metric-signal" aria-hidden="true" />
      <p className="truncate text-xs uppercase tracking-wide text-mute">{label}</p>
      <p
        className={`mt-2 truncate font-mono text-base font-medium tabular-nums sm:text-lg ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-ink"}`}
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
